import { Injectable } from 'injectkit';
import { AppConfig } from '@maroonedsoftware/appconfig';
import { Logger } from '@maroonedsoftware/logger';
import { CoverResolver } from '#modules/art/cover.resolver.js';
import { Heartbeat, HEARTBEATS } from '#modules/shared/heartbeat.js';
import { StationBus } from '#modules/shared/station.bus.js';
import {
    alignedStartFor,
    alignmentOutOf,
    annotateUri,
    blendOutOf,
    duckAnnotations,
    itemAnnotations,
    listenerArtist,
    listenerArtwork,
    listenerTitle,
    voiceAnnotations,
} from './annotate.js';
import { AudienceWatch } from './audience.watch.js';
import {
    DEFAULT_LEVELING_ENABLED,
    DUCK_DEEPEST_KEY,
    DUCK_SHALLOWEST_KEY,
    DUCK_UNDER_VOICE_KEY,
    LEVELING_ENABLED_KEY,
    SPEECH_TRIM_KEY,
    TARGET_LUFS_KEY,
    resolveDuck,
    resolveSpeechTrimDb,
    resolveTargetLufs,
    type DuckSettings,
} from './gain.js';
import { BEAT_ALIGN_SETTING_KEY, DEFAULT_BEAT_ALIGN, DEFAULT_HANDOVER, HANDOVER_SETTING_KEY } from './crossfade.js';
import { settingIsOn } from '#modules/shared/setting.flags.js';
import { cutToEndBy, earlyByMs, nextStartsAt } from './end.by.js';
import { heldBy, PLAYOUT_LEAD, PlayoutControlClient, type QueueStatus } from './liquidsoap.control.js';
import { Rundown, type RundownItem } from './rundown.js';
import { resolvePublicUrl, STREAM_DEFAULTS, STREAM_KEYS } from '#modules/stream/stream.settings.js';
import { errorText } from '#modules/shared/error.text.js';

/**
 * Drains the running order into Liquidsoap's request queue: the station's
 * transport.
 *
 * It RECONCILES rather than reacts. Every trigger takes a fresh reading of the
 * player and makes that the truth, instead of assuming what was pushed is still
 * there. That is what makes a Liquidsoap restart a non-event — the reading comes
 * back empty and the next pass re-pushes, with no app restart and no bookkeeping
 * to go stale — and it is why a dropped push is harmless.
 */

/**
 * How many items to keep queued BEYOND the one on air.
 *
 * Liquidsoap resolves (and, for an http uri, downloads) queued items while the
 * current one plays, so this is the lead the fetch needs and what keeps a
 * boundary gapless. Zero would mean pushing at the boundary itself, and any
 * hesitation there drops the mount for a moment.
 *
 * It has to match the queue's `prefetch`, which is why it comes from the shared
 * {@link PLAYOUT_LEAD}: handing over more than Liquidsoap will resolve leaves
 * items sitting unfetched, which is exactly the state a skip cannot land in.
 */
const LEAD = PLAYOUT_LEAD;

/**
 * How many items to hand over while the station is NOT on air. None.
 *
 * This looks like a missed optimisation and is not. An item pushed while the
 * gate is shut was supposed to sit there resolved, so the first listener heard
 * music instead of a fetch. **Liquidsoap does not work that way, measured on the
 * running stack:** with `driving` false the reading's `remainingMs` still falls
 * in lockstep with the wall clock, because a source inside the streaming graph
 * keeps being ticked by its clock whether or not the gate above it selects it.
 * The item plays out to nobody.
 *
 * Which turns a warm queue into precisely the thing this whole gate exists to
 * stop: the station works through its lineup, one provider fetch and one
 * download per track, for an empty mount. It also breaks resume-where-it-stopped,
 * because the running order advances while nobody is listening.
 *
 * So the queue stays empty until somebody is there, and the fetch happens in
 * front of the first listener. Freezing it instead would take a change in
 * `radio.liq` (a separate clock, or `source.dynamic`), not a constant here.
 * What `radio.liq` does instead is hold a lease taken from nothing on silence
 * until that first fetch is ready (its warm-up, reported as `warming`), so the
 * listener waits a few seconds for the record rather than hearing the bed in
 * front of it.
 */
const WARM_LEAD = 0;

/**
 * Safety net for anything that does not emit a change: a restart, a dropped push.
 *
 * Exported because it is also the yardstick for how long a gap in the running
 * order has to last before it means anything: anything shorter than one pass of
 * this loop is the queue being topped up, which is why `PlayoutService.noteStarve`
 * judges a gap against it rather than against a second number that could drift.
 */
export const RECONCILE_TICK_MS = 2000;

/**
 * How long a skip waits for the player to actually cross the boundary, and how
 * often it looks.
 *
 * `playout_queue.skip()` takes effect in Liquidsoap's streaming loop rather than
 * in the request that asked for it, so the reading that comes back with the skip
 * can still name the item that was cut. Without this the operator's own response
 * describes the track they just removed, and the console shows it until the
 * `aired` notify or the next reconcile tick corrects it — which is most of the
 * "the skip took a second to happen" the console appears to have.
 *
 * A budget rather than a wait: the answer goes out either way, describing the
 * best reading available. It is only ever spent on a human pressing a button,
 * never on the reconcile loop.
 */
const SKIP_CONFIRM_BUDGET_MS = 1000;
const SKIP_CONFIRM_INTERVAL_MS = 100;

@Injectable()
export class PlayoutPusher {
    private timer?: NodeJS.Timeout;
    private readonly unsubscribes: (() => void)[] = [];
    /**
     * The pass that holds the transport right now, or nothing.
     *
     * One pass at a time: `next()` emits a change, which would otherwise re-enter {@link reconcile}.
     * A timer's pass that finds one running simply goes round again next tick. An operator's skip
     * WAITS for it instead, and then holds the same guard for its whole length — the skip takes
     * readings every 100ms while it waits for the boundary, and each of those reconciles the
     * running order, which was exactly the wrong thing to do underneath a pass that was halfway
     * through handing an item over.
     */
    private inFlight?: Promise<void>;
    /**
     * What the last pass threw, cleared by the next one that does not.
     *
     * Deliberately here rather than in {@link Heartbeat}: a loop that threw and came
     * round again is still ALIVE, which is all the heartbeat measures, and folding the
     * two together would leave a reader unable to tell a loop that stopped from one
     * that is failing every pass. Those are two faults with two different fixes.
     */
    private lastFailure?: { at: number; message: string };
    /**
     * The blend stamped on the LAST boundary handed over, so the next item can carry
     * the same number as its start buffer.
     *
     * Held here rather than derived, because by the time the incoming item is handed
     * over the running order may have moved and a second computation would not agree
     * with the first. Zero after a reset: whatever the player was holding is gone, so
     * the next item begins a boundary with nothing on the other side of it.
     */
    private previousBlendMs = 0;
    /**
     * Where the next item starts, when the boundary into it was lined up on the beat: the item that
     * boundary was lined up against, and its downbeat. The other half of the same fact as
     * {@link previousBlendMs}, held for the same reason and cleared with it. See `alignedStartFor`.
     */
    private alignedInto?: { id: string; cueInMs: number };
    /**
     * The foreign on-air item this loop has already taken the player back from.
     *
     * Held so the reclaim happens once per stranger rather than every pass; see {@link reclaim}
     * for why flushing again would drop this station's own top-up.
     */
    private reclaimedFor?: string;

    /**
     * The record whose cue radio.liq is holding, by item id. Absent when this process has armed nothing
     * that is still waiting to be spoken.
     */
    private armedCue?: string;

    /**
     * Cues for records already handed over, waiting for the slot, in hand-over order.
     *
     * radio.liq holds ONE cue and an arm replaces it, so a cue is armed only once the one before it is
     * spent. With a lead of one, the record after a talked-up one is pushed the moment the talked-up
     * one starts, which is before its cue is due: arming at push overwrote it, and the first back-to-back
     * talk-ups the station decided lost the first of the pair without a word.
     */
    private waitingCues: { carrierId: string; uri: string; atMs: number; duckFadeMs?: number }[] = [];

    /**
     * What {@link wantsAir} answered on the last pass that told anybody, so `air.wanted` is
     * published on the change and not on every tick. Absent until the first pass, which always
     * publishes: a subscriber starts from "off", and a station that wakes up wanting air would
     * otherwise never say so.
     */
    private announcedWant?: boolean;

    constructor(
        private readonly rundown: Rundown,
        private readonly control: PlayoutControlClient,
        private readonly audience: AudienceWatch,
        private readonly config: AppConfig,
        private readonly heartbeat: Heartbeat,
        private readonly logger: Logger,
        // Where a record committed before its cover was cached finds the station's copy. Optional
        // only so a test that is not about artwork need not build one: absent leaves such a record
        // under the logo, which is what it wore before this existed.
        private readonly covers?: CoverResolver,
        // Where `air.wanted` is said. Optional for the same reason as `covers`: a test about the
        // transport need not build one, and nothing on the transport waits on who hears it.
        private readonly bus?: StationBus,
    ) {}

    /**
     * Whether this loop is still going round, and what it last complained about.
     *
     * Read by the silence diagnosis, and the reason it can be: `PlayoutControlClient`
     * sets `isUp` and `isOnAir` from the calls made in here, so a loop that has stopped
     * leaves both frozen at whatever they last said and every other reading looks fine
     * while the mount lease expires.
     */
    health(now = Date.now()): { stalledForMs?: number; failure?: { at: number; message: string } } {
        const stalledForMs = this.heartbeat.stalledFor(HEARTBEATS.playoutReconcile, now);
        return {
            ...(stalledForMs === undefined ? {} : { stalledForMs }),
            ...(this.lastFailure === undefined ? {} : { failure: this.lastFailure }),
        };
    }

    /**
     * The station's target level, as the setting currently stands.
     *
     * Read per hand-over rather than held, exactly as {@link AudienceWatch} reads
     * the air mode: `AppConfig` is a live view over `deadair.settings`, so a
     * target an operator changes takes effect on the next record handed to the
     * player without anything having to be told about it.
     */
    private targetLufs(): number {
        return resolveTargetLufs(this.config.get(TARGET_LUFS_KEY, ''));
    }

    /** How far under that a break is aimed, as the setting currently stands. Read per hand-over, like the target. */
    private speechTrimDb(): number {
        return resolveSpeechTrimDb(this.config.get(SPEECH_TRIM_KEY, ''));
    }

    /** How the bed sits under a talk-over, as the settings currently stand. Read per hand-over, like the target. */
    private duck(): DuckSettings {
        return resolveDuck(
            this.config.get(DUCK_UNDER_VOICE_KEY, ''),
            this.config.get(DUCK_DEEPEST_KEY, ''),
            this.config.get(DUCK_SHALLOWEST_KEY, ''),
        );
    }

    /** Whether a record gets the static per-item correction, as the setting currently stands. Read per hand-over, like the target. */
    private levelingEnabled(): boolean {
        return settingIsOn(this.config, LEVELING_ENABLED_KEY, DEFAULT_LEVELING_ENABLED);
    }

    /** What the station calls itself, as the setting currently stands. Read per hand-over, like the target. See `listenerTitle`. */
    private stationName(): string {
        return this.config.get(STREAM_KEYS.title, STREAM_DEFAULTS.title);
    }

    /** Where listeners reach the station, as the setting and the environment currently stand. Read per hand-over, like the name. See `listenerArtwork`. */
    private publicUrl(): string {
        return resolvePublicUrl(this.config);
    }

    /** Begin draining the running order. Idempotent. */
    start(): void {
        if (this.timer) return;

        this.unsubscribes.push(this.rundown.onChange(() => this.tick()));
        // A reset is the station standing down or loading a different order, so what
        // was already handed over is no longer the running order: take back whatever
        // has not aired.
        //
        // Standing down goes further and hands the mount back, which ends the
        // broadcast at once rather than at the end of an item nobody asked for. A
        // REPLACEMENT does not: the station is still on air, and swapping the running
        // order is not a reason to cut the listener off mid-track.
        this.unsubscribes.push(
            this.rundown.onReset(standingDown => {
                const handed = standingDown ? this.control.releaseOnAir() : this.control.flush();
                void handed.catch(() => undefined);
                // Whatever the player was holding is going away, so the next item handed over
                // is not the far side of any boundary. Left alone it would stamp a start
                // buffer against a record that no longer precedes it.
                this.previousBlendMs = 0;
                this.alignedInto = undefined;
                // An armed cue belongs to a record that is no longer going to air, either way.
                // `/control/offair` clears it too, but a replacement does not go through that, and
                // a cue left armed would fire over the first record of the NEW running order.
                void this.control.clearVoice().catch(() => undefined);
                this.forgetCues();
            }),
        );

        // The one moment the station can honestly say what a listener is hearing.
        // Announced rather than left to the annotation on the pushed uri, which rides a
        // track boundary the output cannot always see: see `PlayoutControlClient.announce`.
        this.unsubscribes.push(this.rundown.onAired(item => this.announce(item)));

        // The audience gate. Only the opening edge needs a nudge, to bring the reconcile
        // forward so the first listener is not waiting out a tick before anything is
        // even handed over. Closing is handled by the reconcile itself, which is the one
        // place that knows what the player is actually holding: see `handBack`.
        //
        // Opening also re-announces what is airing. Coming back on air mid-track is
        // precisely the case with no boundary left to carry a label, so the first
        // listener would otherwise be told about whatever the mount last heard of.
        this.unsubscribes.push(
            this.audience.onChange(open => {
                if (!open) return;

                this.tick();
                const airing = this.rundown.nowPlaying()?.item;
                if (airing) this.announce(airing);
            }),
        );

        this.heartbeat.register(HEARTBEATS.playoutReconcile);
        this.timer = setInterval(() => this.tick(), RECONCILE_TICK_MS);
        this.timer.unref?.();
        this.logger.info(`playout: pushing the rundown to liquidsoap (lead ${LEAD}, reconciling every ${RECONCILE_TICK_MS}ms)`);
    }

    /** Stop draining. The player keeps playing whatever it already holds. */
    stop(): void {
        if (this.timer) clearInterval(this.timer);
        this.timer = undefined;
        // Stopped on purpose, so it should not be reported as a loop that died. A
        // shutdown is the only caller.
        this.heartbeat.forget(HEARTBEATS.playoutReconcile);
        for (const unsubscribe of this.unsubscribes.splice(0)) unsubscribe();
    }

    /**
     * Cut the item on air and let the queue advance — the operator skip. It lands
     * at once because the station owns the decoder: there is no external player
     * holding audio we would have to wait out.
     *
     * Tops the queue up FIRST. Skipping into an empty queue is legal but leaves
     * the playout source unavailable for a moment, and the mount audibly drops to
     * the local bed before the next push lands.
     *
     * Then waits, briefly, for the boundary it just asked for — see
     * {@link SKIP_CONFIRM_BUDGET_MS}. The caller is a request whose response is
     * built from the rundown, so returning before the player has crossed over
     * means answering with the track that was cut.
     *
     * **Aimed at one item, when the caller names it.** The cut goes out after the guard is free and a
     * top-up pass has run, and the pass resolves and pushes, the slowest awaits in playout. A record
     * that ends on its own inside that wait leaves the NEXT one on air, and an untargeted cut then takes
     * off a record nobody asked to lose: the operator's Skip lands on the track after the one they
     * saw, and an overrun cut lands on the new programme's first record. So the id is checked against
     * what the pass just read, and a record that has already gone is not cut at all. The id also goes
     * to the player, which makes the same check where no boundary can overtake it.
     *
     * `itemId` is optional only for the operator's Skip with nothing known on air, where the old
     * behaviour, cut whatever is playing, is still the right answer: an item from a previous process
     * is airing and the rundown cannot name it.
     *
     * @returns whether the item is off air: the stream took the cut, or the item had already ended
     *   and there was nothing left to cut. `false` only for a skip the stream did not take, which
     *   should not be reported as one that happened.
     */
    async skipCurrent(itemId?: string, options: { fadeMs?: number } = {}): Promise<boolean> {
        const took = await this.exclusively(async () => {
            await this.pass();

            const before = this.rundown.nowPlaying()?.item.id;
            if (itemId !== undefined && before !== itemId) return true;

            // Aimed at the player too, which closes the round trip this check cannot: the item may
            // still end between here and the handler. A cut the player declined answers with a
            // reading that names some other item, and there is no boundary of ours to wait for.
            const reading = await this.control.skip(itemId, options);
            if (!reading) return false;

            this.rundown.reconcile(reading);
            if (itemId !== undefined && reading.onAir !== itemId) return true;
            // A faded cut lands when the ramp reaches the bottom, seconds from now. Waiting for it here
            // would hold the transport for the whole fade, so the next tick's reading confirms it
            // instead, as it confirms every other boundary.
            if (itemId !== undefined && (options.fadeMs ?? 0) > 0) return true;
            await this.confirmBoundary(before);
            return true;
        });

        // The skip consumed the lead, so refill it now rather than waiting out the tick.
        if (took) this.tick();
        return took;
    }

    /**
     * Top the player's queue up to the lead. Safe to call at any time and from
     * any trigger: it no-ops unless the stream is reachable and the queue is
     * actually short.
     */
    async reconcile(): Promise<void> {
        if (this.inFlight !== undefined) return;
        await this.exclusively(() => this.pass());
    }

    /**
     * Run `work` as the one thing touching the transport.
     *
     * Waits for whatever holds the guard rather than declining, which is the difference between
     * this and {@link reconcile}'s own early return: a tick that finds a pass running loses nothing
     * by going round again, while a skip that ran beside one hands the same record over twice.
     * The guard is released by the `finally`, so a pass that throws cannot wedge it.
     */
    private async exclusively<T>(work: () => Promise<T>): Promise<T> {
        while (this.inFlight !== undefined) await this.inFlight;
        const run = work();
        // Settled either way, so a waiter is woken by a failure as surely as by a success.
        this.inFlight = run.then(
            () => undefined,
            () => undefined,
        );
        try {
            return await run;
        } finally {
            this.inFlight = undefined;
        }
    }

    /** One pass of {@link reconcile}, with the guard already held by the caller. */
    private async pass(): Promise<void> {
        // Whether this pass got all the way round, which is not the same as it having
        // done anything: the several early returns below are completed passes, and the
        // only exit that is not is a throw. Beating in the `finally` without this would
        // report a loop that fails instantly on every tick as a healthy one.
        let threw = false;
        try {
            // Renewing the lease IS the reading: `radio.liq` answers /control/onair
            // with the same reading as /control/status, so holding the station on air
            // costs nothing beyond the poll this loop was already making.
            //
            // Asserted only while there is a programme AND somebody to hear it.
            //
            // The first half is the dead-man switch: an app that is merely running must
            // not hold a mount it has nothing to put on, which is precisely the state a
            // restart leaves behind, with the rundown empty and Liquidsoap still holding
            // an item from a process that no longer exists.
            //
            // The second is the audience gate. Producing audio costs a provider fetch
            // and a download per track, and an empty mount is the one case where nobody
            // benefits from spending them. `always` mode opens the gate permanently and
            // gets exactly the behaviour this loop had before the gate existed.
            const onAir = this.wantsAir();
            // Before the reading, deliberately: this is what the station INTENDS, which a Liquidsoap
            // that is not up yet does not change, and the early return below would otherwise keep a
            // station whose stream is down from ever saying it wants the air.
            this.announceWant(onAir);
            const reading = onAir ? await this.renewAndRead() : await this.control.status();
            // Stream not up, or not yet reachable. Try again next tick.
            if (!reading) return;

            // Make the reading the truth BEFORE deciding what to hand over: it settles
            // what is on air, retires an item the player has stopped producing, and
            // takes back anything the player turns out not to be holding — so the
            // top-up below pushes against the player's real depth rather than our
            // memory of it.
            this.rundown.reconcile(reading);

            // Off air with the player still holding something: take it back. Every pass
            // rather than only on the falling edge, because the state has causes that
            // are not edges — an app restarting in front of a Liquidsoap that outlived
            // it, a release that did not land, a mode changed while nothing was running.
            if (!onAir && (await this.handBack(reading))) return;

            // On air and airing somebody else's plan: take the player back before deciding what
            // to hand it, since the depth below is counted off a queue that would otherwise be
            // holding an hour of it.
            const current = (onAir ? await this.reclaim(reading) : undefined) ?? reading;

            // Before anything is handed over, so a cue spent since the last pass makes room for the
            // next one ahead of whatever this pass pushes behind it.
            this.releaseSpentCue(current);
            this.armWaitingCue();

            // Whichever of the two says the player is holding MORE.
            //
            // `heldBy` counts pending requests, the ones the prefetch has resolved, and
            // (from a script that reports it) the one it is downloading. An older script
            // leaves the download out, so its reading under-reports for the length of a
            // fetch and topping up against it alone would hand over an extra item every
            // pass until the fetch completes. `served` is the app's own count of what it
            // handed over, which covers the in-flight item but knows nothing about
            // requests this process never pushed: a Liquidsoap that outlived an app
            // restart is still holding those, and pushing on top of them would stack the
            // queue deeper than the lead.
            const held = Math.max(this.rundown.servedCount(), heldBy(current));
            // How deep to hand over: the player's full lead while the station is on air,
            // and one warm item while it is not.
            const target = onAir ? LEAD : WARM_LEAD;
            for (let depth = held; depth < target; depth++) {
                // Asked again on every iteration, not once before the loop. Each pass through here
                // spans two awaits — resolving the item and pushing it — and both of the things
                // this answer is made of can change inside either: the operator can stop the
                // station, and the last listener can leave.
                //
                // The audience case is the one that bites. A Stop empties the running order, so the
                // loop runs out of items on its own; a gate that shuts leaves the order intact, and
                // a loop trusting the reading it started with keeps filling the player's lead for a
                // mount nobody is hearing. That is exactly what WARM_LEAD exists to prevent, paid
                // for in a provider fetch and a download per track.
                if (!this.wantsAir()) return;

                const pulled = await this.rundown.next();
                // Nothing left, or the running order was replaced while this item was being
                // resolved: the player drains, the mount falls back to the local bed, and loading
                // a new order will wake us through onChange.
                if (!pulled) return;

                // The successor comes off the pull rather than being looked up here: the
                // rundown is the thing that knows the order, and a blend is sized from the
                // pair rather than from either record. It is absent at the tail of what has
                // been planned, which `blendFor` answers as a hard join.
                //
                // `previousBlendMs` is the other half of the same fact. A boundary has to be
                // stamped on BOTH records that form it — the outgoing one's end buffer and the
                // incoming one's start buffer — or `cross` takes the shorter of two numbers
                // that were never about the same boundary. See `crossAnnotations`.
                const context = {
                    targetLufs: this.targetLufs(),
                    speechTrimDb: this.speechTrimDb(),
                    levelingEnabled: this.levelingEnabled(),
                    crossfade: this.rundown.crossfade(),
                    handover: settingIsOn(this.config, HANDOVER_SETTING_KEY, DEFAULT_HANDOVER),
                    beatAlign: settingIsOn(this.config, BEAT_ALIGN_SETTING_KEY, DEFAULT_BEAT_ALIGN),
                    stationName: this.stationName(),
                    publicUrl: this.publicUrl(),
                    ...(this.covers === undefined ? {} : { covers: this.covers }),
                    previousBlendMs: this.previousBlendMs,
                    ...(pulled.next === undefined ? {} : { next: pulled.next }),
                };
                // A record in front of a hard marker is cut here, against what is on air now, so it
                // ends on the marker's time. See `end.by.ts`.
                const onAirNow = this.rundown.nowPlaying();
                // The boundary into this record was lined up on the beat, so it starts on its downbeat. Moved
                // before the cut is worked out, so a cut is measured from where the record really starts.
                const alignedStart = alignedStartFor(pulled.item, this.alignedInto);
                const started = alignedStart === undefined ? pulled.item : { ...pulled.item, cueInMs: alignedStart };
                const cut = cutToEndBy(started, onAirNow, this.previousBlendMs, Date.now());
                // And the boundary out of it, lined up against what follows. It moves this record's own
                // cue out, so the blend stamped is the lined-up one carried on the context.
                const alignment = alignmentOutOf(cut, context);
                const item = alignment === undefined ? cut : { ...cut, cueOutMs: alignment.outgoingCueOutMs };
                const stamped = alignment === undefined ? context : { ...context, alignment };
                // The order arrived earlier than the planner sized this for, and nothing here can make
                // it longer: the hard marker behind it will air early. Said where an operator looks.
                const early = earlyByMs(item, nextStartsAt(onAirNow, this.previousBlendMs, Date.now()));
                if (early !== undefined) {
                    this.logger.warn('playout: a hard marker will air early, because the order reached it sooner than it was planned for', {
                        item: item.id,
                        title: item.title,
                        earlyBySeconds: Math.round(early / 1000),
                        endBy: new Date(item.endBy!).toISOString(),
                    });
                }
                const landed = await this.control.push(annotateUri(itemAnnotations(item, stamped), pulled.url));
                if (landed && (alignedStart !== undefined || alignment !== undefined)) {
                    this.rundown.noteCues(item.id, {
                        ...(alignedStart === undefined ? {} : { cueInMs: alignedStart }),
                        ...(alignment === undefined ? {} : { cueOutMs: alignment.outgoingCueOutMs }),
                    });
                    this.logger.debug('playout: a blend lined up on the beat', {
                        item: item.id,
                        title: item.title,
                        ...(alignedStart === undefined ? {} : { startsOnMs: alignedStart }),
                        ...(alignment === undefined ? {} : { blendMs: alignment.blendMs, stopsOnMs: alignment.outgoingCueOutMs }),
                    });
                }
                if (landed && item.cutAtMs !== undefined) {
                    this.rundown.noteCut(item.id, item.cutAtMs);
                    this.logger.info('playout: cutting a record short so the hard marker after it airs on time', {
                        item: item.id,
                        title: item.title,
                        cutAtMs: item.cutAtMs,
                        endBy: new Date(item.endBy!).toISOString(),
                    });
                }

                // Remembered AFTER the push, so a push that did not land does not leave the
                // next item claiming to blend into a record the player never got.
                this.previousBlendMs = landed ? blendOutOf(item, stamped) : 0;
                this.alignedInto =
                    landed && alignment !== undefined && pulled.next?.id !== undefined
                        ? { id: pulled.next.id, cueInMs: alignment.incomingCueInMs }
                        : undefined;

                // Armed as the record is handed over, which is the earliest honest moment: the id
                // exists, the item is committed, and the script waits for that record to actually
                // start before it counts anything. Arming earlier would be arming against an item
                // that might still be retracted; later there would be no "later" — the next thing
                // this loop does is hand over the record after it.
                //
                // Fire and forget, deliberately, and after the push rather than before it. A cue
                // is the one part of a hand-over the broadcast does not depend on: the record airs
                // whether or not the DJ talks over it, and holding the push up for a cue would
                // trade the thing that matters for the thing that does not.
                if (landed && pulled.voice) {
                    // Annotated for its level, exactly as the item above is. A talk-over goes to
                    // the mic chain rather than to the playout queue, so `itemAnnotations` never
                    // sees it and this is the only place its gain can be stamped.
                    //
                    // Against the segment's own measurement where it has one, and the assumed speech
                    // level where it does not; `voiceAnnotations` is what both routes agree through.
                    // And with the level the bed ducks to under it and the bounds on getting there,
                    // which only a talk-over needs.
                    const measured = pulled.voice.loudnessLufs;
                    const uri = annotateUri(
                        {
                            ...voiceAnnotations(measured === undefined ? {} : { loudnessLufs: measured }, this.targetLufs(), this.speechTrimDb()),
                            ...duckAnnotations(this.targetLufs(), this.speechTrimDb(), this.duck()),
                        },
                        pulled.voice.url,
                    );
                    // Queued rather than armed outright: armed now only if nothing is holding the
                    // slot. See `waitingCues`. A record handed over again replaces its old entry.
                    this.waitingCues = this.waitingCues.filter(cue => cue.carrierId !== pulled.item.id);
                    this.waitingCues.push({
                        carrierId: pulled.item.id,
                        uri,
                        atMs: pulled.voice.atMs,
                        ...(pulled.voice.duckFadeMs === undefined ? {} : { duckFadeMs: pulled.voice.duckFadeMs }),
                    });
                    this.armWaitingCue();
                }

                if (!landed) {
                    // Already popped, so put it back at the head rather than losing it:
                    // nothing aired, and the next pass should offer the same thing again.
                    this.rundown.unserve(pulled.item.id);
                    return;
                }
            }
        } catch (error) {
            threw = true;
            this.lastFailure = { at: Date.now(), message: errorText(error) };
            throw error;
        } finally {
            if (!threw) {
                this.heartbeat.beat(HEARTBEATS.playoutReconcile);
                // Cleared by a pass that worked, so what a reader sees is always the
                // failure the loop is CURRENTLY suffering rather than the last one it ever hit.
                this.lastFailure = undefined;
            }
        }
    }

    /**
     * Free the slot once the cue in it can no longer be waiting: the mixer has spoken it or given up
     * on it, or the record it rides is over or gone. A script too old to report the cue's state frees
     * it only when the record is done, which never overwrites a cue and at worst arms the next late.
     */
    private releaseSpentCue(reading: QueueStatus): void {
        if (this.armedCue === undefined) return;
        const spoken = reading.voice !== undefined && reading.voice !== 'armed';
        if (spoken || !this.rundown.isUnfinished(this.armedCue)) this.armedCue = undefined;
    }

    /** Arm the first waiting cue whose record can still air, when nothing is holding the slot. */
    private armWaitingCue(): void {
        if (this.armedCue !== undefined) return;
        while (this.waitingCues.length > 0 && !this.rundown.isUnfinished(this.waitingCues[0]!.carrierId)) this.waitingCues.shift();
        const next = this.waitingCues.shift();
        if (next === undefined) return;

        this.armedCue = next.carrierId;
        void this.control.armVoice(next.uri, next.carrierId, next.atMs, next.duckFadeMs).catch(() => undefined);
    }

    /** Whatever was armed or waiting is gone with the running order it belonged to. */
    private forgetCues(): void {
        this.armedCue = undefined;
        this.waitingCues = [];
    }

    /**
     * Tell the mount what is on it.
     *
     * Fire and forget, deliberately. This runs on a track boundary, with the next
     * item being fetched behind it, and a label is not worth holding that up or
     * failing it: the audio is right whether or not the caption lands, and the
     * next boundary carries another one.
     */
    private announce(item: RundownItem): void {
        // The same line Icecast composes for itself out of the `annotate:` pair, so a
        // label that arrives this way is indistinguishable from one that rode the
        // boundary. See `itemAnnotations`.
        //
        // Through `listenerTitle` for the same reason: this path and the annotation
        // path are two ways to say one thing, and a break that rode the boundary as
        // the station's name and was re-announced as `Talk break: …` would put the
        // producer's copy back on the mount at the first mid-track re-label. The
        // artwork rides along through `listenerArtwork` on the same argument, and
        // because Icecast keeps a tag a relabel does not mention: a caption sent
        // without its cover would leave the previous record's up. It is also the second chance for a
        // record whose cover was cached after it was pushed: the hand-over a few minutes ago asked
        // the resolver and got nothing, and this asks again at air.
        const artist = listenerArtist(item, this.stationName());
        const title = listenerTitle(item, this.stationName());
        void this.control
            .announce(artist ? `${artist} - ${title}` : title, listenerArtwork(item, this.publicUrl(), this.covers))
            .catch(() => undefined);
    }

    /**
     * Take back everything the player is holding, because nobody is listening.
     *
     * The counterpart to not pushing while the gate is shut, and just as
     * necessary: Liquidsoap consumes its queue whether or not `driving()` selects
     * it (see {@link WARM_LEAD}), so anything left there plays out to an empty
     * mount at a download per track. Not pushing only stops the station getting
     * any deeper into that.
     *
     * `releaseOnAir` rather than `flush`, because the item the player calls
     * current is being consumed too, and flush leaves it alone. Nobody hears the
     * cut: that is what the gate being shut means.
     *
     * Nothing is lost from the running order. The reading this answers with is
     * reconciled, which retires the part-played item, and everything handed over
     * is then taken back directly with `Rundown.takeBackHanded`, so the station
     * resumes where it stopped. Directly, and not by leaving the reconcile to find
     * them missing: that called them lost a few seconds later and counted each one
     * against the ceiling on hand-overs, so a few gate cycles skipped good records.
     *
     * @returns whether it took anything back, in which case the caller should
     *   stop: the depth it was about to push against no longer exists.
     */
    private async handBack(reading: QueueStatus): Promise<boolean> {
        // Nothing held, nothing to do. Checked rather than released blindly, or this
        // would fire a command at Liquidsoap every couple of seconds forever.
        if (reading.queued === 0 && reading.onAir === undefined && reading.ready !== true) return false;

        const released = await this.control.releaseOnAir();
        if (!released) return false;

        this.rundown.reconcile(released);
        this.rundown.takeBackHanded();
        this.logger.info('playout: nobody is listening; taking back what the player was holding');
        return true;
    }

    /**
     * Drop a queue this process never pushed, once, when the player is airing somebody else's plan.
     *
     * Liquidsoap outlives the app. An API that dies without standing down leaves its pushes in the
     * player's queue, they still resolve, and Liquidsoap airs them in turn — so the mount plays an
     * hour-old running order while the console shows the current one and the two never converge.
     * Measured exactly that way: the mount announcing a talk break and a record from a plan that
     * ended forty minutes earlier, against a lineup row that had not moved since the restart.
     *
     * Nothing already in the loop could correct it, and both of the reasons are deliberate. The
     * top-up counts the player's real depth (see the `held` line) precisely so it does not stack on
     * top of a queue it did not push, so a deep stale one means it pushes nothing at all; and
     * `Rundown.reconcile` stands its own clock down over an item it cannot speak for, so the
     * position stops advancing. Each is right on its own and together they wait out the backlog.
     *
     * ## Two signals, because the earliest moment does not look foreign
     *
     * A stranger ON AIR is the obvious one. The other is the player holding more requests than this
     * process handed it, which is what a restart actually looks like from the first pass: the item
     * on air is usually still in the persisted order, so it is adopted quite correctly, and the dead
     * plan is the part waiting BEHIND it. Without the second signal the reclaim waits for the
     * backlog to reach the air, which is several records of the wrong station.
     *
     * ## Once per foreign item, which is what stops it eating its own work
     *
     * `flush` drops what is QUEUED and leaves what is on air alone, so the stranger keeps playing
     * and is still the reason to reclaim on the next pass — by which time the queue behind it is
     * this station's own top-up. Flushing again there would drop the running order every two
     * seconds and starve the player. So the id is remembered, and it is forgotten the moment the
     * player names something this order holds, which leaves a second orphan later free to be
     * reclaimed in its turn.
     *
     * The stranger is not cut. A `skip` would end it mid-record, and what a listener hears then is
     * a record chopped off for an operator's convenience, whereas what they hear this way is one
     * record that was not planned, followed by the station. The armed cue goes with the queue: it
     * belongs to a boundary in the dead plan and would otherwise fire over the first record of this
     * one, which is the same reasoning `onReset` clears it under.
     *
     * @returns the reading the flush answered with, so the caller counts the depth it produced
     *   rather than the one it replaced. `undefined` when nothing was reclaimed.
     */
    private async reclaim(reading: QueueStatus): Promise<QueueStatus | undefined> {
        const foreign = this.rundown.foreignOnAir();
        // The player holding MORE than this process handed it. The second signal, and the one that
        // catches the incident earliest: at boot the item on air is usually one the persisted order
        // still holds, so it is adopted and nothing looks foreign at all, while the queue BEHIND it
        // is a dead plan waiting its turn. There is no id to compare — the reading counts requests
        // and does not name them — so the count is the whole of the evidence, and it is enough: the
        // only way the player holds more than it was handed is that somebody else handed it.
        //
        // Counted through `heldBy`, both sides including what is downloading, because the
        // two sides have to count the same things. The rundown used to call a record lost
        // while Liquidsoap was still downloading it and push it again; the download then
        // landed beside the second push, the player held two where the rundown counted
        // one, and this flushed the station's own records. Measured on the live station
        // three times on 2026-10-02, once with a 15-second gap at air start.
        const excess = heldBy(reading) > this.rundown.servedCount();

        if (foreign === undefined && !excess) {
            this.reclaimedFor = undefined;
            return undefined;
        }
        // Nothing queued to take back. A stranger on air with an empty queue behind it is one
        // record, and it ends on its own.
        if (reading.queued === 0) return undefined;
        // Already taken back for this stranger, and nothing has arrived since that this process did
        // not push. Flushing again here is what would eat its own top-up, every two seconds.
        if (foreign !== undefined && this.reclaimedFor === foreign && !excess) return undefined;

        const flushed = await this.control.flush();
        if (!flushed) return undefined;

        this.reclaimedFor = foreign;
        void this.control.clearVoice().catch(() => undefined);
        this.forgetCues();
        // Reconciled again, because the flush is what makes the running order's memory of what it
        // handed over wrong: every item that was queued behind the stranger is back to be offered.
        this.rundown.reconcile(flushed);
        this.logger.warn(
            foreign === undefined
                ? `playout: the player was holding ${reading.queued} requests this process did not hand it, so they were dropped`
                : `playout: the player was airing item ${foreign}, which this running order does not hold, so ${reading.queued} queued behind it were dropped`,
        );
        return flushed;
    }

    /**
     * Whether the station should be holding the mount at this instant.
     *
     * Both conditions, in one place, because they are asked together everywhere:
     * something to air, and somebody to hear it. Neither is remembered. The
     * rundown and the audience watch are each the only thing that knows its own
     * half, and a copy kept here would be the thing that goes stale.
     *
     * Public for the audio chain watchdog, which judges a starve only while the station wants the
     * mount and must ask the same question this loop does rather than a copy of it.
     */
    wantsAir(): boolean {
        return this.rundown.hasProgramme() && this.audience.gateOpen();
    }

    /** Say `air.wanted` when {@link wantsAir} has moved since it was last said. See {@link announcedWant}. */
    private announceWant(on: boolean): void {
        if (on === this.announcedWant) return;
        this.announcedWant = on;
        this.bus?.publish('air.wanted', { on, at: Date.now() });
    }

    /**
     * Renew the lease and take the reading, and do not let one failure cost both.
     *
     * `radio.liq` answers `/control/onair` with the same reading as `/control/status`, which is
     * why the loop holds the station on air for no extra request, and that stays the happy path.
     * What it also meant is that ONE slow call lost two different things: the lease, so the mount
     * fell through to the local bed, and the reading, so `Rundown.airing` froze at whatever the
     * player last said. The second is silent and outlives the first — nothing clears an airing item
     * except a reading that contradicts it — so the console went on naming a record that had
     * finished several tracks ago, confidently, while the station played something else.
     *
     * The second call is on the FAILURE path only, so a healthy station makes exactly the requests
     * it always did. It costs a slow tick slightly more when the stream is already struggling, and
     * that is the right way round: the reading is what tells this loop the station has stopped, and
     * giving up on it is how a transport stall becomes invisible.
     */
    private async renewAndRead(): Promise<QueueStatus | undefined> {
        const renewed = await this.control.assertOnAir();
        if (renewed) return renewed;

        return this.control.status();
    }

    /**
     * Re-read the player until something OTHER than `before` is on air, or the
     * budget runs out.
     *
     * "Nothing on air" is not the answer being waited for, even though it is a
     * change: the item behind the skip is resolving (for an http uri, still
     * downloading) and the mount has fallen to the local bed for a moment. Coming
     * back with that would report the station as idle a beat before it names the
     * track it actually started.
     *
     * Deliberately not part of {@link reconcile}: that runs on a timer every
     * couple of seconds and has to stay a single cheap pass. This is the operator
     * path only, and it is bounded so a player that never crosses the boundary —
     * a skip into an empty queue, a stream that went away mid-command — costs a
     * second and then answers with what it does know.
     *
     * Each reading is reconciled on the way past, so the wait is not idle: it is
     * the same pull the loop does, just sooner and more often.
     */
    private async confirmBoundary(before: string | undefined): Promise<void> {
        if (before === undefined) return;

        const deadline = Date.now() + SKIP_CONFIRM_BUDGET_MS;
        while (Date.now() < deadline) {
            await sleep(SKIP_CONFIRM_INTERVAL_MS);

            const reading = await this.control.status();
            // The stream went away. The next tick will re-probe; there is nothing
            // left here to confirm against.
            if (!reading) return;

            this.rundown.reconcile(reading);
            const onAir = this.rundown.nowPlaying()?.item.id;
            if (onAir !== undefined && onAir !== before) return;
        }

        // Not a failure: the player took the command (it answered), it simply has
        // not started anything this process handed it — most likely because the
        // queue behind the skip was empty and the mount has fallen to the bed.
        this.logger.info('playout: the skip landed but no new item was on air within the confirm budget');
    }

    /**
     * Fire a reconcile from a listener or the interval, swallowing anything it
     * throws. A failure here must never become an unhandled rejection: it runs
     * off a timer with nobody to await it, and the next pass is a tick away
     * regardless.
     */
    private tick(): void {
        // The busy flag is released by reconcile's own finally, so a throw cannot wedge it.
        this.reconcile().catch(error => this.logger.warn(`playout: reconcile failed (${errorText(error)})`));
    }
}

const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
