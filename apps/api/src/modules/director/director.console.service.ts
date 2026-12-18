import { mixFlowProblems } from '#modules/schedule/mix.flow.validate.js';
import { Injectable } from 'injectkit';
import { avoidMoodsField, moodsField } from '#modules/lyrics/lyric.moods.js';
import { energyStagesField } from './energy.stage.js';
import { stationCover } from '#modules/art/art.source.token.js';
import type { HostChartEntry } from '#modules/charts/station.chart.source.js';
import { AppConfig } from '@maroonedsoftware/appconfig';
import { httpError, IsHttpError } from '@maroonedsoftware/errors';
import { JobBroker } from '@maroonedsoftware/jobbroker';
import { Logger } from '@maroonedsoftware/logger';
import { ActivityRecorder } from '#modules/activity/activity.recorder.js';
import { ArtRepository } from '#modules/art/art.repository.js';
import { breakPicture, breakPictureKeys, breakPicturesFrom, type BreakPictures } from './break.picture.js';
import { TracksRepository } from '#modules/catalog/tracks.repository.js';
import { ChartsService, MAX_CHART_ENTRIES } from '#modules/charts/charts.service.js';
import { splitChartId, STATION_CHART_QUALIFIER } from '#modules/charts/chart.ids.js';
import { AuthorizationContext } from '#modules/permissions/authorization.context.js';
import { PluginRegistry } from '#modules/plugins/plugin.registry.js';
import { PlaylistsService } from '#modules/playlists/playlists.service.js';
import { StationPlaylistsRepository } from '#modules/playlists/station.playlists.repository.js';
import type { CatalogTrack } from '#modules/playlists/types/playlists.types.js';
import { AIR_MODE_KEY } from '#modules/playout/air.mode.js';
import { PlayoutPusher } from '#modules/playout/playout.pusher.js';
import { Rundown, type RundownTrack } from '#modules/playout/rundown.js';
import { cannotPresent } from '#modules/personas/persona.js';
import { PersonaRepository } from '#modules/personas/persona.repository.js';
import { TrackAudioService } from '#modules/playout/audio/track.audio.service.js';
import { ScriptHistoryRepository } from '#modules/render/script.history.repository.js';
import { BED_KIND, SegmentRepository, type Segment } from '#modules/render/segment.repository.js';
import { ratingFromColumn } from '#modules/catalog/rating.js';
import { isPlaylistSource, isStationPlaylistSource, minutesLeftInSlot, type ScheduleSlot } from './schedule.js';
import { resumeAfter, resumeIndex, shuffledOrder } from './playlist.resume.js';
import { PlaylistPositionRepository } from '#modules/schedule/playlist.position.repository.js';
import { fitAirtime, lookupsFor, recordBudget } from './chart.airtime.js';
import { DEFAULT_OVERRUN_MINUTES, OVERRUN_MINUTES_KEY, resolveOverrunMinutes } from '#modules/schedule/changeover.overrun.js';
import { stationZone } from './clock.words.js';
import { nameFromBrief } from './broadcast.name.js';
import { ScheduleService } from '#modules/schedule/schedule.service.js';
import { RouteService } from './route.service.js';
import type { RouteLink } from './route.planner.js';
import { SettingsService } from '#modules/settings/settings.service.js';
import type { OrderEdit } from './director.mailbox.js';
import { DirectorService } from './director.service.js';
import { bindsAnything, CandidatesRepository, type EraWindow } from './candidates.repository.js';
import { chartPicks, DEFAULT_CHART_ORDER } from './chart.picks.js';
import { DISCOVER_DEFAULT, DISCOVER_KEY, PickResolver, type PickBroadcast } from './pick.resolver.js';
import { songKey } from './rotation.keys.js';
import { advisoryPolicy } from './advisory.policy.js';
import { CHANGEOVER_KIND } from './changeover.writer.js';
import { changeoverContext } from './changeover.source.js';
import { NO_RULES, resolveRules, stationAutoExtends, stationRules } from './rotation.rules.js';
import { followOnFor } from './request.show.js';
import { PlayHistoryRepository } from './play.history.repository.js';
import { resolveSmartShuffle } from './smart.shuffle.js';
import { StationAirRepository } from './station.air.repository.js';
import type {
    EditResult,
    StationLineupBinding,
    StationLineupMode,
    StationLineupRules,
    StationLineupSegmentItem,
    StationLineupSnapshot,
} from './station.lineup.js';
import type {
    AirSource,
    AddStationSegmentInput,
    AddStationTrackInput,
    HoldStationInput,
    QuietStationInput,
    ExtendStationInput,
    MoveStationItemInput,
    PutOnAirInput,
    ReplanStationInput,
    RequestStationBreakInput,
    SetStationAirInput,
    SetStationHostInput,
    StationAir,
    StationBreakRequest,
    StationMode,
    StationOnEnd,
    StationOrder,
    StationOrderItem,
} from './types/director.types.js';
import { errorText } from '#modules/shared/error.text.js';
import { StationIdentity } from '#modules/shared/station.identity.js';
import { settingIsOn } from '#modules/shared/setting.flags.js';

/** The dedupe key a changeover is asked for under. One station, one change of programme at a time. */
const CHANGEOVER_REQUEST_KEY = 'changeover';

/**
 * How long one changeover holds off another.
 *
 * Shorter than any block anybody schedules and longer than the minute the tick takes to notice a
 * boundary, so it only ever absorbs the same change of programme being asked twice.
 */
const CHANGEOVER_COOLDOWN_MS = 10 * 60_000;

/**
 * How long an operator's request for a break holds off the same request.
 *
 * A minute: long enough to absorb a button pressed twice or a chat command resent, short enough that
 * somebody who genuinely wants the weather again is not told no for long.
 */
const OPERATOR_BREAK_COOLDOWN_MS = 60_000;

/** The dedupe key an operator's request goes in under: one per kind and topic, so two different asks never absorb each other. */
const operatorBreakKey = (kind: string, topic: string | undefined): string => `operator:${kind}${topic === undefined ? '' : `:${topic}`}`;

/**
 * The operator's side of the director: everything a request does to the
 * station's programming.
 *
 * Scoped. The reactor is a singleton with no actor and no request scope; this is
 * where a person's decisions arrive, which is why the permission narrowing and the
 * plugin reads live here.
 *
 * **It does not write the running order, and nothing on the request path does.**
 * Every change to what is on air is a command posted to the director, which owns
 * it. That call is in-process and cheap — they are the same object graph — and the
 * caller waits for its own change to have happened rather than being told it will
 * happen shortly.
 */
/** A break on air and the record it announced that has not started yet. See {@link DirectorConsoleService.promiseOnAir}. */
export interface PromiseOnAir {
    breakItemId: string;
    /** When the transport saw the break go on air, epoch millis. */
    startedAt: number;
    /** The break's length, when the transport knows it. */
    durationMs?: number;
    record: { itemId: string; title: string; artist: string };
}

@Injectable()
export class DirectorConsoleService {
    constructor(
        private readonly air: StationAirRepository,
        private readonly director: DirectorService,
        private readonly playlists: PlaylistsService,
        // Read-only, and beside the playlists for the same reason: a chart is the other thing a
        // broadcast can be built from, and it is read through the service rather than the plugin so
        // the same narrowing applies as when the console lists one.
        private readonly charts: ChartsService,
        private readonly tracks: TracksRepository,
        // Read-only from here. A lineup names a segment and the library owns it, so the console's
        // programming surface never writes one; that is the render module's business.
        private readonly segments: SegmentRepository,
        // Read-only too, and for the same reason: a running order names its host and the personas
        // page owns it.
        private readonly personas: PersonaRepository,
        // Read-only, and for a third instance of the same reason: a broadcast records which slot of
        // the day it belongs to, and the schedule page owns the slots. Resolved at request time, so
        // ScheduleModule sitting above this one in `modules.ts` is a dependency order rather than a
        // resolution one.
        private readonly schedule: ScheduleService,
        private readonly settings: SettingsService,
        // For one question only: what a new broadcast's `onEnd` should be when the operator did not
        // say. See {@link stationAutoExtends}, and note the settings table is a layer of this, so
        // this reads what the operator has stored rather than only what the process booted with.
        private readonly config: AppConfig,
        // Scoped, so a send commits with the request's own transaction rather than
        // ahead of it. See JobsModule for why the request path takes this one.
        private readonly jobs: JobBroker,
        // Who is asking. This is the one surface where the station's own decisions and a person's
        // are told apart, which is what `station_events.actor_id` is for.
        private readonly context: AuthorizationContext,
        private readonly activity: ActivityRecorder,
        private readonly logger: Logger,
        // The put-on-air veto: the one instruction no lineup may switch off, applied to a playlist
        // the same way `resolve` applies it to a generated set. See `sourceTracks`.
        private readonly resolver: PickResolver,
        // The two halves of turning a bare catalog id into something the running order can hold: a
        // playable binding (`addTrackToOrder`) and whether its audio is actually here yet.
        private readonly candidates: CandidatesRepository,
        private readonly trackAudio: TrackAudioService,
        // Read-only, for the smart shuffle alone: which songs aired lately, read HERE and carried on
        // the command so the director's edit pass stays synchronous and reads nothing.
        private readonly history: PlayHistoryRepository,
        private readonly identity: StationIdentity,
        // The transport's half of a skip to one record: whether anything is on air, and cutting it.
        // Nothing here reaches the order through these; that is still a command to the director.
        private readonly rundown: Rundown,
        private readonly pusher: PlayoutPusher,
        // Read-only, and for one question: what picture a kind of break wears. See
        // {@link DirectorConsoleService.breakArtwork}.
        private readonly art: ArtRepository,
        // Read-only: a playlist the station owns is the third thing a broadcast can be built from,
        // and the playlists module owns its rows. See {@link stationPlaylistTracks}.
        private readonly stationPlaylists: StationPlaylistsRepository,
        // Read-only, and for one label: what a plugin calls itself when a broadcast is named after
        // it. See {@link nameFor}.
        private readonly plugins: PluginRegistry,
        // A route from one artist to another as a source. See {@link routeTracks}.
        private readonly routes: RouteService,
        // Read-only here: where a slot that resumes its playlist got to in it. Written on the aired edge
        // by the director, never from the console. See {@link nextOnSlotPlaylist}.
        private readonly positions: PlaylistPositionRepository,
        // Read-only: which attempt a break on the order would air and what the operator thought of
        // it, so it can be rated from the desk. The rating itself is written through the render routes.
        private readonly scripts: ScriptHistoryRepository,
    ) {}

    /**
     * The actor to stamp on an event, when there is one.
     *
     * A user id or nothing. Every route here is behind `platform.manage`, so in practice there is
     * always a user; the `undefined` arm is for a system actor reaching the same method, which is
     * how a job would look if one ever called it.
     */
    private actor(): string | undefined {
        return this.context.actor.kind === 'user' ? this.context.actor.actorId : undefined;
    }

    /**
     * What is on air right now.
     *
     * Answered entirely from the director, which is where the running order lives.
     * No query at all, and no chance of the console being shown a row the reactor has
     * not acted on: those were the same thing and both were bugs.
     */
    async getAir(): Promise<StationAir> {
        const status = this.director.status();
        const hold = this.director.holdUntil();
        return {
            active: status.active,
            airMode: status.airMode,
            ...(status.name === undefined ? {} : { name: status.name }),
            ...(status.source === undefined ? {} : { source: status.source }),
            ...(status.slotId === undefined ? {} : { slotId: status.slotId }),
            airSource: airSourceOf(status),
            // Two fields because `Infinity` is not JSON. `held` is the fact a console acts on and
            // `holdUntil` is when it lapses; absent while held is the hold that never does.
            held: hold !== undefined && hold > Date.now(),
            ...(hold === undefined || hold === Infinity ? {} : { holdUntil: new Date(hold).toISOString() }),
            ...(this.director.quietFor() > 0 ? { quietRecords: this.director.quietFor() } : {}),
            remaining: status.remaining,
        };
    }

    /**
     * Keep the station's own breaks off the air for the next so many records.
     *
     * A command through the mailbox rather than a write to the row, because it changes what airs:
     * the breaks already planned across the quiet come out of the order, and that is the director's
     * to do in turn with the commit pass. An operator action, so it is on the feed with the actor.
     */
    async keepQuiet(input: QuietStationInput): Promise<StationAir> {
        await this.director.post({ kind: 'quiet', records: input.records });

        void this.activity.record({
            module: 'director',
            kind: 'air.quiet',
            detail: `An operator asked the station to keep quiet for the next ${input.records} ${input.records === 1 ? 'record' : 'records'}.`,
            data: { records: input.records },
            ...(this.actor() === undefined ? {} : { actorId: this.actor() }),
        });
        return await this.getAir();
    }

    /** End a quiet spell now. A station that is not quiet is answered as it stands, with no feed line. */
    async endQuiet(): Promise<StationAir> {
        if (this.director.quietFor() === 0) return await this.getAir();

        await this.director.post({ kind: 'quiet', records: 0 });
        void this.activity.record({
            module: 'director',
            kind: 'air.quietEnded',
            detail: 'An operator ended the quiet spell, so the station talks again at its next break.',
            ...(this.actor() === undefined ? {} : { actorId: this.actor() }),
        });
        return await this.getAir();
    }

    /**
     * When the director last found a running order it could not commit anything from for want of
     * the audio, or `undefined` when that is not what is happening.
     *
     * A passthrough, and it earns its line here for the reason {@link getAir} does: the reactor is
     * the only thing that knows, and the silence diagnosis is the only thing that asks. Without it
     * that diagnosis cannot tell a running order that RAN OUT from one whose records are still
     * being fetched, and it reported the first for both.
     */
    audioWaitSince(): number | undefined {
        return this.director.audioWaitSince();
    }

    /**
     * How many records in front of the station have their bytes on the way.
     *
     * The passthrough beside {@link audioWaitSince}, for the same reason and read on the same poll.
     * It is what splits that one wait in two: a station downloading its first records is working and
     * wants no operator, and the same wait with nothing in flight is a station that has stopped
     * making progress.
     */
    warmingRecords(): number {
        return this.director.warmingRecords();
    }

    /**
     * Whether what the player is holding is a holding message and nothing else.
     *
     * The third passthrough on this poll, and the one that keeps the other two honest: a warm-up
     * segment on its way to the mount is programme as far as the transport can tell, so without this
     * the station reports itself as airing its show while it loops "give us a moment".
     */
    holdingWarmUp(): boolean {
        return this.director.holdingWarmUp();
    }

    /**
     * The live running order, item by item.
     *
     * A segment is filled in from `deadair.segments` rather than from anything stored
     * in the order, which is why this has a query in it. The order holds an id and the
     * library holds the truth, so an operator renaming a segment sees the new name
     * against what is on air, and one that has lost its audio is drawn as something the
     * station will skip instead of as an item that looks fine.
     */
    async getOrder(): Promise<StationOrder> {
        const order = this.director.order();
        if (!order) {
            // Nothing on air is an ordinary state, not a 404: the console draws an empty
            // running order and the operator puts something on.
            return { name: '', mode: 'rotation', onEnd: 'extend', source: 'director', items: [] };
        }
        return await this.toOrder(order);
    }

    /**
     * Change what puts the station on air.
     *
     * Stored rather than held, so a restart comes back on the same terms the
     * operator chose. Nothing has to be told: the mode is a setting, the settings
     * table is a layer of the app's config, and `PlayoutPusher` asks
     * `AudienceWatch.gateOpen()` on every reconcile — so the change is acted on
     * within a tick rather than at the end of somebody's cache.
     *
     * The answer carries the mode that was just WRITTEN rather than the one the
     * config currently reports, and the difference is real for exactly the length
     * of this request. The config refreshes after the transaction commits (see
     * `SettingsService.set`), which is necessarily after this method has built its
     * return value, so reading it back here would answer with the mode the
     * operator has just replaced and leave the console showing the old one.
     */
    async setAirMode(input: SetStationAirInput): Promise<StationAir> {
        await this.settings.set(AIR_MODE_KEY, input.airMode);

        this.logger.info('director: changed what puts the station on air', { airMode: input.airMode });
        void this.activity.record({
            module: 'director',
            kind: 'airMode.set',
            detail:
                input.airMode === 'audience'
                    ? 'The station was set to air only while somebody is listening.'
                    : 'The station was set to air whether or not anybody is listening.',
            data: { airMode: input.airMode },
            ...(this.actor() === undefined ? {} : { actorId: this.actor() as string }),
        });
        return { ...(await this.getAir()), airMode: input.airMode };
    }

    /**
     * Put the station back on air with the running order it already has.
     *
     * Deliberately thin, and deliberately NOT beside {@link putOnAir}'s cancel-then-post: there is
     * no programme coming off to cancel. A resume happens when the station is stopped, so nothing is
     * in flight for an epoch bump to reach.
     */
    async resumeAir(): Promise<{ resumed: boolean }> {
        const result = await this.director.resumeAir();
        if (result.resumed) this.logger.info('director: an operator started the station again');

        return result;
    }

    /**
     * Keep the schedule off the running order for a while, or until somebody says otherwise.
     *
     * ## What this fixes, which is a silence rather than a bug
     *
     * A manual `putOnAir` is stamped with whichever slot is in force, so a takeover HOLDS until that
     * block ends and is then replaced. That is the right behaviour and it is invisible: an operator
     * who briefs the station at half past two gets no warning that three o'clock will take it back.
     * The stamp cannot also carry a duration, because its whole job is to expire at the boundary.
     *
     * So the duration is a thing the operator says. Absent `minutes` is `Infinity` — until released —
     * which is the honest answer for somebody who does not know yet, and the contract caps a stated
     * one at a day because a hold nobody remembers setting is worse than one that lapses.
     *
     * ## It lives on the running order, and that is not an implementation detail
     *
     * The tick READS this and declines; it does not own it. A hold held beside the schedule would be
     * a second stateful owner of what airs, which is the thing the ownership rule
     * (`docs/internals/director.md` § "Who owns the running order") exists to prevent. `putOnAir`
     * clears it by construction, because a new broadcast is a new decision and its binding is built
     * fresh.
     */
    async holdAgainstSchedule(input: HoldStationInput): Promise<StationAir> {
        const until = input.minutes === undefined ? Infinity : Date.now() + input.minutes * 60_000;
        await this.director.holdAgainstSchedule(until);

        this.logger.info('director: the station is held against the schedule', { minutes: input.minutes });
        void this.activity.record({
            module: 'director',
            kind: 'air.held',
            detail:
                input.minutes === undefined
                    ? 'An operator held the station against the schedule until they release it.'
                    : `An operator held the station against the schedule for ${input.minutes} minutes.`,
            ...(this.actor() === undefined ? {} : { actorId: this.actor() }),
        });

        return await this.getAir();
    }

    /**
     * Ask the station to say something now: the news, the weather, a word from the host.
     *
     * A door onto {@link DirectorService.requestBreak} and nothing more. Where the break goes, whether
     * the station has a writer and a voice for it, and whether breaks are allowed at all are the
     * director's questions, answered against the running order it owns, so this neither checks them
     * first nor second-guesses the answer.
     *
     * A decline comes back as an answer rather than an error, because it is an ordinary outcome and
     * the person who pressed the button needs its reason: a 4xx would read as "you asked wrongly"
     * when the truth is "breaks are off" or "one went in a moment ago".
     *
     * Keyed per kind and topic with a short cooldown, so a button pressed twice (a Stream Deck key,
     * a chat command sent again because the first reply was slow) asks once. A different topic is a
     * different request, since sports news and the weather in another city are both things somebody
     * may want back to back.
     *
     * Accepted is not aired. A bulletin is written later, and one with no story left unread in the
     * window is passed over then, exactly as a clock band's would be.
     */
    async requestBreak(input: RequestStationBreakInput): Promise<StationBreakRequest> {
        const result = await this.director.requestBreak({
            kind: input.kind,
            urgency: input.urgency,
            source: 'operator',
            reason: 'an operator asked for one',
            ...(input.topic === undefined ? {} : { context: { topic: input.topic } }),
            key: operatorBreakKey(input.kind, input.topic),
            cooldownMs: OPERATOR_BREAK_COOLDOWN_MS,
        });

        if (result.accepted)
            this.logger.info('director: an operator asked for a break', { kind: input.kind, urgency: input.urgency, topic: input.topic });
        else this.logger.info(`director: an operator's request for a ${input.kind} was declined (${result.reason ?? 'the station said nothing'})`);

        return {
            accepted: result.accepted,
            ...(result.requestId === undefined ? {} : { requestId: result.requestId }),
            ...(result.segmentId === undefined ? {} : { segmentId: result.segmentId }),
            ...(result.atIndex === undefined ? {} : { atIndex: result.atIndex }),
            ...(result.reason === undefined ? {} : { reason: result.reason }),
        };
    }

    /**
     * Hand the station back to the schedule.
     *
     * A station with no hold is answered rather than refused: releasing something that is already
     * released is what the operator wanted either way, and a 404 here would be the console arguing
     * about state it can see.
     */
    async releaseToSchedule(): Promise<StationAir> {
        await this.director.holdAgainstSchedule(undefined);

        this.logger.info('director: the station was released to the schedule');
        void this.activity.record({
            module: 'director',
            kind: 'air.released',
            detail: 'An operator handed the station back to the schedule.',
            ...(this.actor() === undefined ? {} : { actorId: this.actor() }),
        });

        return await this.getAir();
    }

    /**
     * Put the station on air, building the running order from a playlist.
     *
     * What is playing finishes: changing the programming is not a reason to cut a
     * listener off mid-track. What was committed behind it is retracted, because it
     * belongs to a programme the station is no longer airing.
     *
     * **The playlist is READ, not copied.** That is the whole difference stage 2
     * makes, and it closes two things at once: an imported list went stale the moment
     * it was imported and was never re-read, and the break planner wrote the station's
     * own idents into it, so an operator's playlist was permanently altered by having
     * been aired. Neither is expressible now.
     *
     * A source is optional. Naming none starts the station with an empty order and
     * lets the generator fill it, which is what a rotation with no playlist behind it
     * is.
     *
     * `onSlot` is the tick handing back the slot it already resolved, and `bySchedule` is the tick
     * filling a GAP, which has no slot to hand back. Both mean the clock chose this; the route
     * passes neither, so a person reaching here is recorded as one even inside a scheduled block.
     * That is a third thing the slot stamp cannot say on its own — see `placedBy` on the binding.
     *
     * `night` is the tick saying WHICH night of `onSlot` this is, and whether a guest host is sitting
     * in on it. It is what lets the tick tell one night of a slot from the next, and what lets the
     * guest say whose show it is.
     *
     * @throws 422 when the playlist has nothing to play.
     */
    async putOnAir(input: PutOnAirInput, onSlot?: ScheduleSlot, bySchedule = false, night?: ScheduledNight): Promise<StationAir> {
        const mode = input.mode ?? 'rotation';

        // A flow sent by hand is judged as a saved one is, so the walk's "assumed valid" holds on this
        // path too. A slot's own flow was checked when it was saved.
        const flowProblems = mixFlowProblems(input.mixFlow);
        if (flowProblems.length > 0) {
            throw httpError(400).withDetails({ message: `the mix flow cannot run as drawn: ${flowProblems.join('; ')}`, problems: flowProblems });
        }

        // Which slot of the day this lands in, stamped even though the operator chose the source
        // themselves. That is what makes a manual takeover hold until the NEXT slot begins: the
        // tick compares ids, so they match until the boundary moves and then they do not. Stamping
        // nothing would leave the schedule free to change the station over a minute later, and
        // "leave it unset to mean a human did this" needs a second rule and a timestamp to say when
        // the human did it.
        //
        // `onSlot` is the schedule's own tick handing back the slot it already resolved, which is
        // not an optimization: resolving a second time here would open a window across a boundary
        // where the order is built from one slot's source and stamped with the next one's id, and
        // nothing afterwards could tell that from a station already airing the right thing.
        //
        // Never fatal. A schedule that could not be read is a station with no schedule, which is
        // what every station had before this existed, and refusing to go on air over it would be
        // the console declining to broadcast because a page nobody opened would not load.
        const slot =
            onSlot ??
            (await this.schedule.inForce().catch(error => {
                this.logger.warn(`director: could not read the schedule while going on air (${errorText(error)})`);
                return undefined;
            }));

        // Read after the slot rather than before it, because a chart is cut to the time the slot has
        // left: see `chart.airtime.ts`. Only a chart, and only inside a slot; a station with no
        // schedule airs the whole document, as it always did.
        //
        // Then turned round to start where the slot left off, when it is a slot that resumes its
        // playlist. See {@link resumedOpening}.
        // One reading of the clock for the fit and for the deadline the order keeps, so the two agree.
        const fittedAt = Date.now();
        const opening = await this.openingTracks(input, night, slot === undefined ? undefined : this.airtimeLeft(slot, input, mode, fittedAt));
        const tracks = this.shufflesPlaylist(onSlot, input) ? shuffledOrder(opening) : await this.resumedOpening(onSlot, input, opening);

        const binding: StationLineupBinding = {
            name: input.name ?? (await this.nameFor(input)),
            // Kept as the operator wrote it, whitespace aside. It is read by a model rather than
            // matched against anything, so there is nothing here to normalize and a station briefed
            // with only spaces asked for nothing.
            ...(input.brief?.trim() ? { brief: input.brief.trim() } : {}),
            // The brief's exact half. Bounds-checked by the contract, so anything that arrives here
            // is already a four-digit year, and either end may stand alone.
            ...(input.eraFrom === undefined ? {} : { eraFrom: input.eraFrom }),
            ...(input.eraTo === undefined ? {} : { eraTo: input.eraTo }),
            // The mood the broadcast leans into, beside the period. A lean on the draw, never a filter.
            ...moodsField(input.moods),
            // And the moods it steers away from: the same lean the other way up, never a refusal.
            ...avoidMoodsField(input.avoidMoods),
            // Not validated against the persona table here, and deliberately: the resolver behind
            // it already falls back to the station's own host for an id that names nothing, which
            // is the same answer a persona deleted mid-broadcast gets. Refusing to go on air over a
            // stale id would be the station declining to broadcast over a question about its DJ.
            ...(input.personaId?.trim() ? { personaId: input.personaId.trim() } : {}),
            // Per-broadcast rules rather than fields of their own, which is where every other
            // switch about what a broadcast DOES lives. Absent leaves the station's own setting
            // standing, and a `setlist` or a `feature` takes no calls and has nothing mixed in
            // whatever these say, because `NO_RULES` is what those modes resolve from.
            ...rulesAskedFor(input),
            ...(slot === undefined ? {} : { slotId: slot.id }),
            ...(night === undefined ? {} : { slotOccurrence: night.date }),
            ...(await this.regularHostFor(night, input.personaId)),
            // Tonight's co-hosts, never the lead among them.
            ...coHostsOn(night, input.personaId),
            // Who chose this, which the slot stamp above cannot answer. `onSlot` is the tick handing
            // back what it resolved, and `sustaining` is the tick filling a gap; everything else
            // reaching here is a person, including a person who happens to be inside a scheduled
            // block. That is what makes a takeover read as a takeover from the moment it starts
            // rather than from the next boundary.
            placedBy: onSlot !== undefined || bySchedule ? 'schedule' : 'operator',
            mode,
            onEnd: runsOut(mode, input.onEnd, stationAutoExtends(this.config)),
            source: sourceOf(input),
            // The plugin behind a chart is split back out of its qualified id rather than asked for
            // separately, so the console passes one string and the desk still gets the badge it
            // draws for a playlist.
            ...(pluginOf(input) === undefined ? {} : { sourcePluginId: pluginOf(input) }),
            ...(playlistOf(input) === undefined ? {} : { sourcePlaylistId: playlistOf(input) }),
            ...(input.chartId === undefined ? {} : { sourceChartId: input.chartId }),
            // The end of the slot a countdown was just cut to, so the director can cut it again when
            // the show falls behind. See `StationLineupBinding.countdownEndsAt`.
            ...(slot !== undefined && input.chartId !== undefined && (input.chartOrder ?? DEFAULT_CHART_ORDER) === 'countdown'
                ? { countdownEndsAt: this.slotEndsAt(slot, fittedAt) }
                : {}),
        };

        // Read BEFORE the command replaces it, because the order coming off is the only record of who
        // presented it and what it was called. Only for a change the timetable made: an operator
        // putting something on by hand has chosen to, and the station announcing their choice back
        // to them would be the console talking over the person at it.
        const outgoing = onSlot !== undefined || bySchedule ? this.director.order() : undefined;

        // Synchronously, then the command: a commit pass may already be gathering against the
        // programme coming off, and only the epoch can reach it. See {@link announceAirChange}.
        this.director.invalidate();
        await this.director.post({ kind: 'putOnAir', binding, tracks });
        if (outgoing !== undefined) await this.markChangeover(outgoing, onSlot);

        this.logger.info('director: put the station on air', {
            plugin: pluginOf(input),
            ...(input.playlistId === undefined ? {} : { playlist: input.playlistId }),
            ...(input.stationPlaylistId === undefined ? {} : { stationPlaylist: input.stationPlaylistId }),
            ...(input.chartId === undefined ? {} : { chart: input.chartId }),
            tracks: tracks.length,
        });
        return await this.getAir();
    }

    /**
     * Whose show it usually is, on a night a guest host sits in.
     *
     * The slot's own host when it names one, and otherwise the station's default host, since that is
     * who presents a slot that names nobody. Nothing when the answer is the guest themselves, which
     * would have somebody sitting in for themselves. Never fatal: a station whose roster cannot be
     * read loses the line, not the broadcast.
     */
    private async regularHostFor(night: ScheduledNight | undefined, guestId: string | undefined): Promise<{ regularPersonaId?: string }> {
        if (night?.guest !== true) return {};

        const regular =
            night.regularPersonaId ??
            (
                await this.personas.defaultHost().catch(error => {
                    this.logger.warn(`director: could not read the station's host for a guest night (${errorText(error)})`);
                    return undefined;
                })
            )?.id;

        return regular === undefined || regular === guestId ? {} : { regularPersonaId: regular };
    }

    /**
     * Ask the station to say that the programme has changed, now that it has.
     *
     * AFTER the new order is in place rather than before, and that ordering is the design: the
     * request is opened against the broadcast that just began, so it is written under whoever
     * presents it, placed in front of its first record, and survives every sweep the changeover
     * itself runs over the programme coming off. See `ChangeoverWriter` for where that puts it on air.
     *
     * Never throws. A changeover the station could not mark is still a changeover, and the tick that
     * made it must not report a failure over the words around it. A decline is ordinary (breaks off,
     * a setlist opening, no voice) and is logged at debug for the welcome's reason.
     *
     * @param onSlot - The block starting, or `undefined` for the tick handing the station to its
     *   sustaining source, which is not a show and must not be welcomed as one.
     */
    private async markChangeover(outgoing: StationLineupSnapshot, onSlot: ScheduleSlot | undefined): Promise<void> {
        // A block's name is a show's name. A programme an operator put on by hand is called whatever
        // `nameFor` made of its source, which is a label for the desk and not a thing to say on air.
        const outgoingShow = outgoing.placedBy === 'schedule' && outgoing.slotId !== undefined ? outgoing.name : undefined;
        const incomingShow = onSlot?.label;

        try {
            const result = await this.director.requestBreak({
                kind: CHANGEOVER_KIND,
                // `next` rather than `interrupt`: it belongs between the record that was on when the
                // clock changed over and the first of the new show, and talking over that record to
                // say the show has changed would be interrupting the old show to open the new one.
                urgency: 'next',
                source: 'schedule',
                reason: incomingShow === undefined ? 'the timetable ran out' : `the timetable moved on to ${incomingShow}`,
                context: changeoverContext({
                    ...(outgoing.personaId === undefined ? {} : { outgoingPersonaId: outgoing.personaId }),
                    // Everybody who presented it is thanked, not only its lead. See `ChangeoverSource`.
                    ...(outgoing.coHostPersonaIds === undefined || outgoing.coHostPersonaIds.length === 0
                        ? {}
                        : { outgoingCoHostPersonaIds: outgoing.coHostPersonaIds }),
                    ...(outgoingShow === undefined ? {} : { outgoingShow }),
                    ...(incomingShow === undefined ? {} : { incomingShow }),
                }),
                // One at a time. The tick changes over at most once a minute, and a slot whose source
                // refuses is declined rather than retried, so this is belt and braces against a
                // schedule edited back and forth across a boundary.
                key: CHANGEOVER_REQUEST_KEY,
                cooldownMs: CHANGEOVER_COOLDOWN_MS,
            });

            if (result.accepted) this.logger.info('director: asked the station to mark the change of programme', { show: incomingShow });
            else this.logger.debug(`director: no changeover for this change of programme (${result.reason ?? 'the station said nothing'})`);
        } catch (error) {
            this.logger.warn(`director: could not ask the station to mark the change of programme (${errorText(error)})`);
        }
    }

    /**
     * What a broadcast opens with: its source's records, or for a show that has none, the set the
     * schedule prepared for tonight.
     *
     * A prepared set goes through the same veto as a playlist, because it was chosen minutes before
     * the boundary and a dislike or a policy change since then still has to hold. One the veto
     * empties is simply not used: the show opens empty and refills, which is what it did before
     * anything was prepared, rather than a 422 that would leave the last show on air.
     */
    private async openingTracks(input: PutOnAirInput, night: ScheduledNight | undefined, airtimeMs?: number): Promise<RundownTrack[]> {
        const tracks = await this.sourceTracks(input, airtimeMs);
        if (tracks.length > 0 || night?.prepared === undefined || night.prepared.length === 0) return tracks;

        return await this.resolver.vet(night.prepared, { era: this.era(input), broadcast: broadcastOf(input) });
    }

    /**
     * A playlist slot's opening, started just after the last record from its playlist that aired.
     *
     * Only for the schedule's own changeover onto a slot that resumes, and only when the opening was
     * actually read from that slot's playlist: a block started without its source (the read failed),
     * or anything an operator put on by hand, opens as it always did. That covers both ways a block
     * opens, the clock reaching its start and an operator's takeover ending inside it, because the tick
     * puts the slot back on air through here either way, and the second is exactly the one that used to
     * start the playlist over part-way through the show.
     *
     * Rotated after the veto rather than before, so the place is looked for among the records the
     * station will actually play: one it now passes over starts the playlist from the top, as a record
     * taken off the playlist does. The whole list is kept, turned round, so a block that reaches the end
     * carries on into the beginning. `onEnd: 'repeat'` replays this order as it stands, and a chart is
     * never a playlist, so neither changes.
     *
     * Never fatal: a place that cannot be read is a playlist that starts from the top, which is what
     * every playlist slot did before this existed.
     */
    /**
     * Whether this opening is a playlist slot that shuffles its playlist, so its records are drawn in a
     * fresh order rather than read in the playlist's own (`shufflePlaylist`, migration 0137).
     *
     * The same gate as {@link resumedOpening}: only the schedule's own opening of a playlist the slot
     * names. A manual takeover of the same playlist plays it as listed, as it always has.
     */
    private shufflesPlaylist(onSlot: ScheduleSlot | undefined, input: PutOnAirInput): boolean {
        return onSlot?.shufflePlaylist === true && namesSlotPlaylist(input, onSlot);
    }

    private async resumedOpening(onSlot: ScheduleSlot | undefined, input: PutOnAirInput, tracks: RundownTrack[]): Promise<RundownTrack[]> {
        if (onSlot?.resumePlaylist !== true || tracks.length === 0 || !namesSlotPlaylist(input, onSlot)) return tracks;

        const lastKey = await this.positions.lastSongKey(onSlot.id).catch(error => {
            this.logger.warn(`director: could not read where the slot got to in its playlist, so it starts from the top (${errorText(error)})`);
            return undefined;
        });
        const resumed = resumeAfter(tracks, lastKey);
        if (resumed[0] !== tracks[0]) {
            this.logger.info('director: the slot picks its playlist up where it left off', { slot: onSlot.id, opensOn: resumed[0]?.title });
        }
        return resumed;
    }

    /**
     * The record a slot that resumes its playlist will open on next time, or `undefined` when it would
     * start from the top: it does not resume, has no playlist, has aired nothing from it yet, or the
     * record it aired last is no longer among what the station would play from it.
     *
     * Read through {@link sourceTracks}, the very list an opening is built from, so the answer is the
     * record the opening would choose rather than a guess at it, with the station's rules applied as of
     * now. A playlist the station refuses outright (nothing on it, nothing it may play) has no record
     * to open on, so that is nothing rather than an error; any other failure to read it is the
     * caller's to hear about.
     */
    async nextOnSlotPlaylist(slot: ScheduleSlot): Promise<RundownTrack | undefined> {
        if (slot.resumePlaylist !== true || slot.shufflePlaylist === true || !isPlaylistSource(slot.source)) return undefined;

        const lastKey = await this.positions.lastSongKey(slot.id);
        if (lastKey === undefined) return undefined;

        const tracks = await this.sourceTracks(playlistInputOf(slot)).catch(error => {
            if (IsHttpError(error) && error.statusCode === 422) return [];
            throw error;
        });
        const from = resumeIndex(tracks, lastKey);
        return from === 0 ? undefined : tracks[from];
    }

    /**
     * The records a broadcast starts from.
     *
     * Read through {@link PlaylistsService} rather than by calling the plugin directly,
     * so the same narrowing applies as when the console lists them: an actor who cannot
     * see the plugin gets the same 403 whether or not it is installed, and a plugin that
     * is not catalog-capable answers 501 rather than failing halfway through.
     *
     * Run through {@link PickResolver.vet} before it reaches the running order: a playlist is a
     * generator this station never asked its rules about, and a dislike, a period, and the advisory
     * policy are instructions rather than preferences a source gets to route around.
     */
    private async sourceTracks(input: PutOnAirInput, airtimeMs?: number): Promise<RundownTrack[]> {
        if (input.routeFrom !== undefined || input.routeTo !== undefined) return await this.routeTracks(input, this.era(input), broadcastOf(input));
        if (input.chartId !== undefined)
            return await this.chartTracks(input.chartId, input.chartOrder, this.era(input), broadcastOf(input), airtimeMs);
        if (input.stationPlaylistId !== undefined)
            return await this.stationPlaylistTracks(input.stationPlaylistId, this.era(input), broadcastOf(input));
        if (input.albumId !== undefined) return await this.albumTracks(input.albumId, this.era(input), broadcastOf(input));
        if (input.pluginId === undefined || input.playlistId === undefined) return [];

        const { tracks } = await this.playlists.getPlaylistTracks(input.pluginId, input.playlistId);
        if (tracks.length === 0) {
            // A running order that plays nothing would report success and then air silence.
            throw httpError(422).withDetails({ message: 'that playlist has no tracks to play' });
        }

        const { tracks: rundown, catalogRead } = await this.toRundownTracks(input.pluginId, tracks);
        const vetted = await this.resolver.vet(rundown, {
            era: this.era(input),
            broadcast: broadcastOf(input),
            preference: [input.pluginId],
        });
        if (vetted.length === 0) {
            // The same refusal as an empty playlist, and it has to be checked AFTER the veto rather
            // than only before it: a playlist with records on it that the station may not play is
            // empty for this purpose too, and letting it through reports success and then airs
            // either silence (a setlist) or the station's own rotation in place of the playlist the
            // operator chose (a rotation, refilled) — with nothing anywhere saying the choice was
            // overruled. The wording names the veto rather than the playlist, because the playlist
            // is fine and the station's own rules are what emptied it.
            throw httpError(422).withDetails({
                message: 'every record on that playlist is one this station will not play: a dislike, the period, the advisory policy, or its length',
            });
        }
        if (catalogRead && !vetted.some(track => track.trackId !== undefined)) {
            // The third way a running order can report success and then play nothing, and the one the
            // two refusals above could not see, because the playlist has records and the veto keeps
            // them. A record the catalog has never seen has no `track_sources` binding, and a binding
            // is the only thing the audio path serves: `TrackAudioResolver` looks one up, the cache
            // planner and the commit gate both guard on `trackId`, and there is deliberately no link
            // that asks a provider directly (see `playout.module.ts`). So an order made of nothing but
            // such records goes on air, is consumed without a byte fetched, and the mount falls
            // through to the bed. Measured on 2026-09-19 with a YouTube Music playlist its provider
            // did not list, which is the case the sync never reaches: it catalogues by walking
            // `listPlaylists`, and this can open a playlist that walk does not return.
            //
            // Refused rather than ingested here, because the sync is the one path into the catalog
            // and a binding written from this side would not be `origin = 'sync'`. `markMissingTrackSources`
            // would then never bench it when the provider dropped the record.
            //
            // Only when the catalog was actually READ. `catalogMetadata` treats a failed read as
            // decoration it can go without, and every record then comes back without a `trackId`
            // for a reason that has nothing to do with the playlist. Refusing on that would take a
            // station's playlists off the air over a transient database fault, which is the failure
            // the commit gate fails OPEN to avoid.
            //
            // The one case this costs: on a fresh install, a playlist aired before its plugin's first
            // sync finishes would once have started playing as the sync caught up. It is asked to try
            // again instead, which the message says, rather than airing the bed first.
            throw httpError(422).withDetails({
                message:
                    'none of the records on that playlist are in the library yet, so there is nothing the station can fetch: a playlist is catalogued when its plugin syncs, and this one is either not among the playlists the provider lists or has been added since the last sync',
            });
        }
        return vetted;
    }

    /**
     * The records a playlist the station owns starts a broadcast from.
     *
     * Unlike a provider's playlist, whose copies are fixed by whoever listed them, a row here names a
     * RECORD, so which copy airs is the station's choice: `bindingsFor` under the advisory policy,
     * which is the choice `addTrackToOrder` makes for one record and every generator makes for a
     * batch. A placeholder is left out, because the library does not hold it and there is nothing
     * the player could fetch.
     *
     * The same three refusals a provider's playlist gets, for the same reason: each is a way a running
     * order could report success and then air silence, or air the station's own rotation in place of
     * the playlist the operator chose.
     *
     * @throws 404 for a playlist this station does not hold, 422 when nothing on it can air.
     */
    private async stationPlaylistTracks(id: string, era: EraWindow, broadcast: PickBroadcast): Promise<RundownTrack[]> {
        if ((await this.stationPlaylists.find(id)) === undefined) {
            throw httpError(404).withDetails({ message: `station playlist "${id}" does not exist` });
        }

        const rows = await this.stationPlaylists.tracks(id);
        if (rows.length === 0) throw httpError(422).withDetails({ message: 'that playlist has no tracks to play' });

        // Folded by song key into the first occurrence, as a provider's playlist is in
        // `toRundownTracks`, and for the same reason: a reprise is a repeat rather than a second record.
        const seen = new Set<string>();
        const held = rows.filter((row): row is typeof row & { trackId: string } => {
            if (row.trackId === undefined) return false;
            const key = songKey(row.title, [row.artists[0] ?? '']);
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
        if (held.length === 0) {
            throw httpError(422).withDetails({
                message:
                    'none of the records on that playlist are in the library yet, so there is nothing the station can fetch. They are kept as placeholders and match as the library gains them',
            });
        }

        return await this.libraryTracks(held, era, 'that playlist', broadcast);
    }

    /**
     * An album the library holds, in the order it was made, on {@link stationPlaylistTracks}' terms:
     * the same library rows, the same bindings, and the same veto, read off the album rather than off
     * a playlist. A record the station will not play is left out of the album rather than refusing
     * all of it, exactly as a playlist's would be.
     */
    /**
     * A route from one artist to another as a running order: one record per stop, in order.
     *
     * Planned here rather than in a job, unlike a chart: the console previews a route before it airs,
     * and that preview fills the day-long similarity cache the plan reads, so this is a walk over
     * answers already held. Vetted like an album, so a dislike, the period and the advisory policy
     * still hold for every stop; a stop that fails them closes the route up around it.
     */
    private async routeTracks(input: PutOnAirInput, era: EraWindow, broadcast: PickBroadcast): Promise<RundownTrack[]> {
        if (input.routeFrom === undefined || input.routeTo === undefined) {
            throw httpError(400).withDetails({ message: 'a route needs both routeFrom and routeTo' });
        }
        if (input.chartId !== undefined || input.albumId !== undefined || input.stationPlaylistId !== undefined || input.pluginId !== undefined) {
            throw httpError(400).withDetails({ message: 'a route is a source of its own: send it without a playlist, a chart or an album' });
        }

        const stops = await this.routes.plan(input.routeFrom, input.routeTo);
        if (stops === undefined) {
            throw httpError(422).withDetails({
                message: `there is no route from ${input.routeFrom} to ${input.routeTo} through artists the library holds a record by`,
            });
        }

        const chosen = await this.routes.records(stops);
        const vetted = await this.libraryTracks(
            chosen.map(({ stop, record }) => ({
                trackId: record.trackId,
                title: record.title,
                artists: [stop.name],
                ...(record.album === undefined ? {} : { album: record.album }),
            })),
            era,
            'that route',
            broadcast,
        );
        return this.linkRoute(vetted, chosen);
    }

    /**
     * Each record on a route, with how it connects to the record before it, for a break to say.
     *
     * Only between two records that are still neighbouring stops after the vetting: a stop it closed
     * up around leaves the two either side of it with no planned link, and saying one would be the
     * station inventing it. A similarity source is named by what it calls itself, as a broadcast is.
     */
    private linkRoute(
        tracks: readonly RundownTrack[],
        chosen: readonly { stop: { name: string; link?: RouteLink }; record: { trackId: string } }[],
    ): RundownTrack[] {
        const stopOf = new Map(chosen.map(({ record }, index) => [record.trackId, index]));

        return tracks.map((track, index) => {
            const before = tracks[index - 1];
            const at = track.trackId === undefined ? undefined : stopOf.get(track.trackId);
            const was = before?.trackId === undefined ? undefined : stopOf.get(before.trackId);
            if (before === undefined || at === undefined || was === undefined || at !== was + 1) return track;

            const from = chosen[was]!.stop.name;
            const to = chosen[at]!.stop;
            const link = to.link;
            if (link === undefined) return track;
            const reason =
                link.kind === 'credit'
                    ? `${from} and ${to.name} are both credited on "${link.title}" by ${link.lead}`
                    : `${this.plugins.get(link.source)?.manifest?.name ?? 'a similarity source'} lists ${to.name} among the artists most like ${from}`;
            return { ...track, link: { fromSongKey: songKey(before.title, [before.artist]), reason } };
        });
    }

    private async albumTracks(albumId: string, era: EraWindow, broadcast: PickBroadcast): Promise<RundownTrack[]> {
        const { name, tracks } = await this.tracks.inAlbumOrder(albumId);
        if (name === undefined) throw httpError(404).withDetails({ message: `album "${albumId}" does not exist` });
        if (tracks.length === 0) throw httpError(422).withDetails({ message: 'that album has no records in the library to play' });

        return await this.libraryTracks(tracks, era, 'that album', broadcast);
    }

    /**
     * Library records as a running order: each from whichever provider serves a copy, with the
     * catalog's art and year, and run through the veto. Shared by a station playlist and an album,
     * which differ only in where the list of records comes from. `source` names it in a refusal.
     */
    private async libraryTracks(
        held: readonly { trackId: string; title: string; artists: string[]; album?: string; durationMs?: number }[],
        era: EraWindow,
        source: string,
        broadcast: PickBroadcast,
    ): Promise<RundownTrack[]> {
        const trackIds = held.map(row => row.trackId);
        const [bindings, catalog] = await Promise.all([
            this.candidates.bindingsFor(trackIds, [], advisoryPolicy(this.config)),
            this.tracks.findByIds(trackIds),
        ]);

        const tracks = held.flatMap((row): RundownTrack[] => {
            const binding = bindings.get(row.trackId);
            if (binding === undefined) return [];
            const known = catalog.get(row.trackId);
            const durationMs = row.durationMs ?? binding.durationMs;
            return [
                {
                    pluginId: binding.pluginId,
                    externalId: binding.externalId,
                    title: row.title,
                    artists: row.artists,
                    // The lead, as every other producer's identity is. See `addTrackToOrder`.
                    artist: row.artists[0] ?? '',
                    trackId: row.trackId,
                    ...(durationMs === undefined ? {} : { durationMs }),
                    ...(row.album === undefined ? {} : { album: row.album }),
                    ...(known?.artworkUrl === undefined ? {} : { artworkUrl: known.artworkUrl }),
                    ...(known?.year === undefined ? {} : { year: known.year }),
                },
            ];
        });
        if (tracks.length === 0) {
            throw httpError(422).withDetails({ message: `no provider currently serves a copy of any record on ${source}` });
        }

        const vetted = await this.resolver.vet(tracks, { era, broadcast });
        if (vetted.length === 0) {
            throw httpError(422).withDetails({
                message: `every record on ${source} is one this station will not play: a dislike, the period, the advisory policy, or its length`,
            });
        }
        return vetted;
    }

    /**
     * What to call a broadcast nobody named.
     *
     * A chart gets the chart's OWN name, which costs one call to a menu that is built without a
     * request on every plugin that offers one, because "Top 100 Songs" is what the operator clicked
     * and `From deadair.lastfm` is the name of the software they clicked it in. Falling back to the
     * plugin keeps a chart whose descriptor has since gone from being nameless.
     *
     * The plugin is named by what it calls ITSELF, "From Last.fm", as the playlist importer names
     * one. Its id is an address for the software, and it reached listeners: the broadcast's name
     * is the show line every listener app draws over the record, and a provider playlist aired
     * without a name read "From deadair.spotify" there. The id stays only for a plugin the station
     * no longer has, which has no other name to give.
     */
    private async nameFor(input: PutOnAirInput): Promise<string> {
        // "Portishead to Daft Punk": the two ends are what the operator chose and what a listener's app shows.
        if (input.routeFrom !== undefined && input.routeTo !== undefined) return `${input.routeFrom} to ${input.routeTo}`;
        // The station's own playlist has a name it chose, read again here rather than carried out of
        // `sourceTracks` because it is one row by primary key and a label rather than a decision.
        if (input.stationPlaylistId !== undefined && input.chartId === undefined) {
            return (await this.stationPlaylists.find(input.stationPlaylistId))?.name ?? 'A station playlist';
        }
        // "Dummy by Portishead", read again here for the playlist's reason: one row, and a label.
        if (input.albumId !== undefined && input.chartId === undefined) {
            return (await this.tracks.inAlbumOrder(input.albumId)).name ?? 'An album';
        }

        if (input.chartId !== undefined) {
            // Never fatal: this is a label. A menu that could not be read is a broadcast named after
            // its plugin, which is what every imported one is already called. Asked before the plugin,
            // because the station's own charts have no plugin and are still named on the menu.
            const named = await this.charts.nameOf(input.chartId);
            if (named !== undefined) return named;
        }

        const plugin = pluginOf(input);
        if (plugin === undefined) {
            // "Heavy metal hits": a broadcast built from words is named for them, cut to fit the
            // label, so a console need not send the brief twice and fail on the shorter copy.
            const brief = input.brief?.trim();
            return brief ? nameFromBrief(brief) : 'The station';
        }

        return `From ${this.plugins.get(plugin)?.manifest?.name ?? plugin}`;
    }

    /** The period a broadcast was asked for, in the shape everything downstream of here reads it. */
    private era(input: PutOnAirInput): EraWindow {
        return { from: input.eraFrom, to: input.eraTo };
    }

    /**
     * The records a broadcast built from a published chart starts from.
     *
     * ## A chart names records where a playlist names copies
     *
     * That one difference is the whole of why this is not the branch above with a different fetch.
     * A `CatalogTrack` carries the provider id the player is eventually handed, so a playlist only
     * has to be VETTED. A `ChartEntry` carries a title and an artist and nothing else, on purpose
     * — a chart is an opinion about records rather than a source of them — so every entry has to be
     * matched against the catalog, looked up at a provider and ingested before it can air. That is
     * {@link PickResolver.resolve}, which is the one step every pick from every source passes
     * through, and going round it would be a second idea of what may play.
     *
     * ## Seeded under {@link NO_RULES}, which is not a relaxation invented here
     *
     * A chart is a document the operator chose, so the repeat window, the artist cooldown and the
     * per-artist cap have nothing to apply to it — running today's top forty under a three-day
     * window would suppress the very records it exists to play, which is the argument `resolveRules`
     * already makes for a setlist and {@link PickResolver.vet} already makes for a playlist. What
     * stays on is the veto: `resolve` applies the dislike, the period and the advisory policy
     * whatever rules it is handed, and those are instructions rather than preferences. `keepOrder`
     * relaxes one more thing NO_RULES does not touch on its own: a countdown's order is its content,
     * and the respacing `resolve` otherwise ends with would pull the most frequent act to the front.
     *
     * Everything AFTER the seeding is an ordinary rotation. A chart is forty records and an evening
     * is more than forty, so the broadcast is topped up by the generators like any other — the
     * chart is read once and never again, which is why `sourceChartId` is provenance rather than a
     * binding.
     *
     * @throws 422 when the chart could not be read, or when nothing on it can air.
     */
    private async chartTracks(
        chartId: string,
        order: PutOnAirInput['chartOrder'],
        era: EraWindow,
        broadcast: PickBroadcast,
        airtimeMs?: number,
    ): Promise<RundownTrack[]> {
        const { address, entries } = await this.readChart(chartId);

        const chartName = await this.charts.nameOf(chartId);
        // Resolved in RANK order whichever way round it will play, and turned round only at the end.
        // A countdown cut to its slot has to keep the top of the chart, so the cut is made on the
        // ranked list: cutting a list already reversed would keep ranks 100 down to whatever fit.
        const picks = chartPicks(entries, {
            order: 'ranked',
            ...(airtimeMs === undefined ? {} : { want: lookupsFor(airtimeMs) }),
            ...(bindsAnything(era) ? { era } : {}),
            ...(chartName === undefined ? {} : { chartName }),
        });
        // A lookup for every entry, rather than the refill's cap. That cap protects a provider's
        // rate budget from one background refill starving the next, and there is no next refill
        // here: this is an operator asking for one document, once, already bounded at
        // `MAX_CHART_ENTRIES`. Held to it, a hundred-record chart got 32 lookups and aired the
        // remainder as "not in the catalog" without a provider ever being asked about them, which
        // reads from the console exactly like a chart service that carried nothing.
        const tracks = await this.resolver.resolve(picks, NO_RULES, {
            era,
            // The station's own chart names no provider, so the ordinary provider order chooses.
            preference: address.pluginId === STATION_CHART_QUALIFIER ? [] : [address.pluginId],
            discoveries: picks.length,
            keepOrder: true,
            broadcast,
        });
        if (tracks.length === 0) {
            // Said in the operator's terms rather than the resolver's, and the two cases are named
            // apart because they want opposite fixes. With discovery off this is not a fault at all
            // — it is a setting doing exactly what it says — but a chart pick is almost never
            // already in the library, so it empties the whole document and reads from the console
            // as a broken plugin. That is the "decline loudly" rule [chart-discovery](https://github.com/robert-dean/deadair/blob/71e431d4/docs/todo/chart-discovery.md) asks for,
            // and this is the surface where somebody is standing at the desk to read it.
            throw httpError(422).withDetails({
                message: settingIsOn(this.config, DISCOVER_KEY, DISCOVER_DEFAULT)
                    ? "nothing on that chart can be played: no provider serves these records, or the period and the station's own vetoes rule them all out"
                    : 'nothing on that chart is in the library, and "rotation.discover" is off, so the station may not look these records up',
            });
        }

        const countdown = (order ?? DEFAULT_CHART_ORDER) === 'countdown';
        const fitted =
            airtimeMs === undefined
                ? tracks
                : fitAirtime(tracks, airtimeMs, {
                      overrunMs: resolveOverrunMinutes(this.config.get(OVERRUN_MINUTES_KEY, DEFAULT_OVERRUN_MINUTES)) * 60_000,
                      lastAirs: countdown ? 'top' : 'bottom',
                  });
        if (fitted.length < tracks.length) {
            this.logger.info('director: cut a chart to the time its slot has left', {
                chartId,
                kept: fitted.length,
                resolved: tracks.length,
                minutes: Math.round((airtimeMs ?? 0) / 60_000),
            });
        }
        return countdown ? fitted.reverse() : fitted;
    }

    /**
     * How much airtime a chart's records may have in `slot`: what is left of it, less talk.
     *
     * Talk is judged from the rules the broadcast will run under, so a `setlist`, which takes no
     * breaks, gets the whole of the time and a rotation holds `CHART_TALK_SHARE` back.
     */
    private airtimeLeft(slot: ScheduleSlot, input: PutOnAirInput, mode: StationLineupMode, now: number): number {
        const minutes = minutesLeftInSlot(slot, now, stationZone(this.config));
        const talks = resolveRules(mode, rulesAskedFor(input).rules, stationRules(this.config)).breaks;
        return recordBudget(minutes * 60_000, talks);
    }

    /**
     * When `slot` ends, as epoch milliseconds, read at `now`.
     *
     * From the top of the current minute, because {@link minutesLeftInSlot} counts whole minutes on
     * the station's clock: at 09:00:16 a block ending at 13:00 has 240 left, and 13:00 is 09:00 plus
     * those, not 09:00:16 plus them. Every zone the station can be set to is a whole number of minutes
     * from UTC, so the top of the minute is the same instant on its clock and on this one.
     */
    private slotEndsAt(slot: ScheduleSlot, now: number): number {
        return now - (now % 60_000) + minutesLeftInSlot(slot, now, stationZone(this.config)) * 60_000;
    }

    /**
     * A chart id resolved to a plugin and the entries it currently serves, or a refusal.
     *
     * Both of the ways airing a chart can fail before a single provider is asked, in one place
     * because two callers need exactly them: {@link airChart} at the door, so an operator hears
     * about a chart nothing can read while they are still looking at the button, and
     * {@link chartTracks} in the job, which does the work.
     *
     * **Deliberately read twice, once per caller**, rather than the door handing its entries to the
     * job. That follows `ExtendLineupJob` and `ReplanLineupJob`, both of which re-read everything at
     * run time so an attempt is judged against the station as it stands: a chart is a live document,
     * and passing a snapshot through a queue would air whatever it said when the button was pressed.
     * It also keeps the payload to an id. The cost is one extra plugin call per airing, against the
     * hundred provider searches behind it.
     *
     * @throws 422 when the id names no chart, when nothing could read one (naming its plugin, so the
     * schedule falls back rather than declining), or when it was read and has nothing on it.
     */
    private async readChart(chartId: string): Promise<{ address: { pluginId: string }; entries: HostChartEntry[] }> {
        const address = splitChartId(chartId);
        if (address === undefined) {
            throw httpError(422).withDetails({ message: 'that is not a chart id; it names a plugin and one of its charts, as `plugin:chart`' });
        }

        const read = await this.charts.fetchChartOrReason(chartId, MAX_CHART_ENTRIES);
        if (!read.read) {
            // Named with its plugin, because that is how the schedule tick tells a source it could
            // not READ from one it read and found empty (`refusedItsSource`): the first starts the
            // block from its brief, the second keeps what is on. Left unnamed, a chart plugin that
            // was quarantined or switched off read as an empty chart, and the schedule held the
            // previous show on air for the countdown's whole block, every week, refusing it once a
            // minute.
            throw httpError(422).withDetails({ message: 'that chart could not be read, so there is nothing to play', plugin: address.pluginId });
        }
        if (read.entries.length === 0) {
            // Read, and nothing on it: a seasonal chart out of its season, or the station's own
            // chart in a week nothing aired. That is the source's verdict rather than a failure, and
            // reporting success would put the station on an empty running order.
            throw httpError(422).withDetails({ message: 'that chart has nothing on it right now, so there is nothing to play' });
        }

        return { address, entries: read.entries };
    }

    /**
     * Ask the station to go on air with a published chart.
     *
     * Queued, like {@link replanOrder}, and for a reason neither the playlist changeover beside it
     * nor any other console action has: a chart names RECORDS where a playlist names copies, so
     * every entry has to be looked up at a provider and ingested — up to `MAX_CHART_ENTRIES` of
     * them, each a search across every searchable provider. Done inline that is minutes of network
     * holding a pooled connection and the operator's request open, which is the shape
     * `transaction.exemptions.ts` records as having taken the pool down once already.
     *
     * **What is answered here is the ASK**, on `extendOrder`'s rule. The three failures an operator
     * can act on are still raised at the door, because {@link readChart} runs before anything is
     * enqueued and all three are cheap to know: an id that names no chart, a chart nothing could
     * read, and a chart read with nothing on it. The fourth (records on it, none of them playable)
     * needs the lookups to know at all, so it lands on the activity feed minutes later rather than
     * on the button.
     *
     * @throws 422 when the id names no chart, when nothing could read one, or when it has nothing on it.
     */
    async airChart(input: { chartId: string; chartOrder?: PutOnAirInput['chartOrder']; callins?: boolean; chartPositions?: boolean }): Promise<void> {
        // Read and discarded. The job reads it again for the reason `readChart` gives; what this
        // call is for is refusing at the door rather than accepting an ask that cannot land.
        await this.readChart(input.chartId);

        // Stamped with the broadcast that is on air right now, if any, so the job can tell whether
        // the one on air when it finally runs is still the one this press was about: see
        // `AirChartJob.execute`.
        const broadcastId = this.director.order()?.broadcastId;
        await this.jobs.send('director.air_chart', {
            chartId: input.chartId,
            ...(input.chartOrder === undefined ? {} : { chartOrder: input.chartOrder }),
            ...(input.callins === undefined ? {} : { callins: input.callins }),
            ...(input.chartPositions === undefined ? {} : { chartPositions: input.chartPositions }),
            ...(broadcastId === undefined ? {} : { broadcastId }),
        });

        void this.activity.record({
            module: 'director',
            kind: 'air.chartRequested',
            detail: 'An operator asked the station to go on air with a published chart.',
            data: { chartId: input.chartId, ...(input.chartOrder === undefined ? {} : { chartOrder: input.chartOrder }) },
            ...(this.actor() === undefined ? {} : { actorId: this.actor() as string }),
        });
    }

    // ── the live running order ─────────────────────────────────────────────────
    //
    // Every one of these posts a command and none of them writes the order, which is the
    // rule the whole decision rests on. They read as thin because they are: the work is
    // the director's, and what is left here is turning a refusal into a status code.

    /** Add tracks to what is on air now, rather than waiting for it to run short. */
    async extendOrder(input: ExtendStationInput): Promise<void> {
        // Stamped with the broadcast that is on air right now, if any, so the job can tell whether
        // the one it loads when it finally runs is still the one this ask was about: see
        // `ExtendLineupJob.execute`.
        const broadcastId = this.director.order()?.broadcastId;
        await this.jobs.send('director.extend_lineup', {
            ...(input.count === undefined ? {} : { count: input.count }),
            ...(broadcastId === undefined ? {} : { broadcastId }),
        });

        // The ASK, not the outcome. What the refill actually found is the chain's own event, minutes
        // later and with no actor on it, so recording both is what tells "nobody asked for more
        // records" apart from "somebody did and the generators came up short".
        void this.activity.record({
            module: 'director',
            kind: 'order.extended',
            detail: 'An operator asked for more records.',
            ...(input.count === undefined ? {} : { data: { count: input.count } }),
            ...(this.actor() === undefined ? {} : { actorId: this.actor() as string }),
        });
    }

    /**
     * Throw away what the station had planned and have it programme that stretch again.
     *
     * Queued, like {@link extendOrder} and more so: this one waits on the same generators AND is
     * what keeps the station from going quiet while they run. `ReplanLineupJob` chooses a whole
     * fresh set before anything is dropped, so the tail an operator is tired of keeps playing until
     * there is something to put in its place. Nothing is answered here but the ASK.
     *
     * A new brief is written FIRST and awaited, because the job reads it off the row: sending both
     * at once would programme the fresh hour against the instruction being replaced. It is also the
     * durable half — the brief steers every refill for the rest of the broadcast — so it stands
     * whether or not the replan behind it finds anything.
     */
    async replanOrder(input: ReplanStationInput): Promise<void> {
        if (input.brief !== undefined) await this.director.post({ kind: 'reprogramme', change: { brief: input.brief } });
        // Stamped with the broadcast this ask is about, on `extendOrder`'s rule: see
        // `ReplanLineupJob.execute`.
        const broadcastId = this.director.order()?.broadcastId;
        await this.jobs.send('director.replan_lineup', {
            ...(input.count === undefined ? {} : { count: input.count }),
            ...(broadcastId === undefined ? {} : { broadcastId }),
        });

        void this.activity.record({
            module: 'director',
            kind: 'order.replanned',
            // The brief is quoted because it is the operator's own words about their own station,
            // which is the one kind of text this feed may carry: see `ActivityRecorder`.
            detail: input.brief
                ? `An operator threw out the rest of the running order and asked the station for ${input.brief}.`
                : 'An operator threw out the rest of the running order and asked the station to programme it again.',
            ...(input.count === undefined && input.brief === undefined
                ? {}
                : {
                      data: {
                          ...(input.count === undefined ? {} : { count: input.count }),
                          ...(input.brief === undefined ? {} : { brief: input.brief }),
                      },
                  }),
            ...(this.actor() === undefined ? {} : { actorId: this.actor() as string }),
        });
    }

    /**
     * Change who is presenting the broadcast that is on air.
     *
     * The one way a show's host changes without a new broadcast. A persona put on air from the
     * personas page is the STATION's, and `PersonaRepository.presenting` deliberately lets a show
     * that named its own host keep it — so this is how you take that show off the host it named,
     * and naming nobody here hands it back to the station's.
     *
     * **Validated at the door**, unlike {@link putOnAir}, which takes a persona id on trust because
     * refusing to go on air over a stale one would be the station declining to broadcast. Nothing
     * is at stake here but the request itself, and an operator picking from a list they were just
     * shown should be told when it is gone rather than watching the show carry on unchanged.
     *
     * Awaited, so the order answered with is the one the recast produced — the rewrite sweep behind
     * it is best-effort and its own event on the feed. What it costs is stated by the console:
     * breaks already written for this show in the outgoing character are written again, and one
     * that is not ready when its slot comes round is skipped rather than waited for.
     *
     * **A caller is refused here for the same reason `PersonasService.setDefaultHost` refuses one**:
     * a caller phones IN to a production and is cast per beat, so putting one on air is a question
     * with no sensible answer rather than an unusual choice. The console had offered the whole
     * roster in this menu and this path took any persona that existed, so a caller picked from it
     * presented the show and every break in the tail was rewritten in its character. The console
     * lists hosts only now; this is the half that holds when the request does not come from it.
     *
     * @throws 404 when there is no such persona, 400 when it is a caller.
     */
    async recast(input: SetStationHostInput): Promise<StationOrder> {
        const personaId = input.personaId?.trim();
        const host = personaId === undefined ? undefined : await this.personas.find(personaId);
        if (personaId !== undefined && host === undefined) throw httpError(404).withDetails({ message: 'no such persona' });
        const refusal = host === undefined ? undefined : cannotPresent(host);
        if (refusal !== undefined) throw httpError(400).withDetails({ message: refusal });

        await this.director.post({ kind: 'recast', bind: { ...(personaId === undefined ? {} : { personaId }) } });

        void this.activity.record({
            module: 'director',
            kind: 'air.recast',
            // The persona's own label, which is the station's own text about its own character —
            // the one kind this feed may quote. See `ActivityRecorder`.
            detail:
                host === undefined ? 'An operator handed the broadcast back to the station’s host.' : `An operator put ${host.label} on the show.`,
            ...(personaId === undefined ? {} : { data: { personaId } }),
            ...(this.actor() === undefined ? {} : { actorId: this.actor() as string }),
        });
        return await this.getOrder();
    }

    /**
     * Shuffle the records on air that have not been handed to the player.
     *
     * The breaks among them are dropped rather than carried to a random new position, and the
     * planner plants the shuffled tail again on the pass that follows: see
     * `StationLineup.shuffleRemaining`.
     *
     * With smart shuffle on (`rotation.smartShuffle`, the default) the songs aired inside its horizon
     * are read first and ride the command, so the shuffled tail puts them behind everything else and
     * keeps one artist off its own heels. Off, it is the plain shuffle and reads nothing.
     */
    async shuffleOrder(): Promise<StationOrder> {
        const smart = resolveSmartShuffle(this.config);
        if (!smart.enabled) return await this.editOrder({ kind: 'shuffle' });

        const recent = await this.history.songKeysSince(smart.horizonDays, this.identity.stationKey);
        return await this.editOrder({ kind: 'shuffle', smart: { recentSongKeys: [...recent] } });
    }

    /** Move an item within the running order. */
    async moveOrderItem(itemId: string, input: MoveStationItemInput): Promise<StationOrder> {
        return await this.editOrder({ kind: 'move', itemId, toIndex: input.toIndex });
    }

    /** Drop an item that has not been handed to the player yet. */
    async removeOrderItem(itemId: string): Promise<StationOrder> {
        return await this.editOrder({ kind: 'remove', itemId });
    }

    /**
     * Take out everything still to come that the player has not been handed, in one edit.
     * A listener's request, a production and a record a held break announced stay. See
     * `StationLineup.clearUpcoming`.
     *
     * @throws 422 when there is nothing that could be cleared, and 404 when nothing is on air.
     */
    async clearUpcoming(): Promise<StationOrder> {
        return await this.editOrder({ kind: 'clearUpcoming' });
    }

    /**
     * Write a break still to come again from nothing, a failed one included. See `DirectorService.rewrite`.
     *
     * @throws 404 when the order does not hold the item, and 422 when it is not a break the station
     *   can write again, or has already been handed over.
     */
    async rewriteOrderItem(itemId: string): Promise<StationOrder> {
        return await this.editOrder({ kind: 'rewrite', itemId });
    }

    /**
     * Make a record further down the order the next thing heard.
     *
     * Two halves, in this order. The director passes over everything in front of the record and
     * takes back whatever the player was holding from there, and prepares the record to be handed
     * over; then the item on air is cut, which is the operator's Skip and goes through the same
     * transport call. The order has to move first, or the cut lands on whatever was queued next.
     *
     * The cut is skipped when nothing is on air, because there is nothing to cut: a station stood
     * down, or one whose audience gate is shut, will start from the record when it next airs. And a
     * cut the stream did not take is logged rather than thrown, unlike `/playout/skip`, because the
     * edit has already happened and been written down: the record is next either way, and a 409
     * would report a skip that stuck as one that failed. The order this answers with says so.
     *
     * @throws 404 when the order does not hold the item, and 422 when it is not a record still to come.
     */
    async skipToOrderItem(itemId: string): Promise<StationOrder> {
        // The record to cut is the one airing when the operator asked, read before the edit waits on
        // the mailbox. If it ends on its own before the cut goes out, the record now airing may be the
        // very one being skipped to, and cutting that would pass over the operator's own choice.
        const airing = this.rundown.nowPlaying()?.item.id;
        await this.applyOrderEdit({ kind: 'skipTo', itemId });

        if (airing !== undefined && !(await this.pusher.skipCurrent(airing))) {
            this.logger.warn('director: skipped the running order ahead, but the stream did not take the cut; the record plays when this one ends');
        }
        return await this.getOrder();
    }

    /**
     * Take everything the station has just been forbidden out of the running order.
     *
     * What `DislikeVeto` calls when an operator rates something `disliked` in the catalog. It is
     * here rather than in that class for `WelcomeAnnouncer`'s reason: the subscriber's job is to
     * know that something happened, and what the station DOES about it belongs to the surface that
     * already owns every other edit — the one funnel that cancels the reactor, writes the feed row
     * and turns a refusal into a status code.
     *
     * **It re-judges the whole order rather than the thing that was rated.** `standingsFor` is the
     * same expression the draw and `PickResolver` use, and it collapses track, record, lead artist
     * and every credited artist into one number — so a disliked artist GUESTING on a record is
     * caught here exactly as it is caught at the draw. Asking instead "which lines are by this
     * artist" would have to match on `RundownItem.artist`, which is the lead and only the lead, and
     * would let the guest case straight through. It also means this needs no catalog read keyed on
     * what was rated, and stays correct for a rating written by anything else.
     *
     * A line the catalog has never heard of is KEPT, which is `PickResolver.vet`'s own answer at the
     * same fork: `trackId` is optional because a station can air a record it has not ingested, and
     * "the catalog has no opinion" is not "the catalog forbids it".
     *
     * **The record on air is cut where it stands**, rather than being allowed to finish. A dislike
     * is an instruction, and a station that keeps playing the record an operator has just forbidden
     * for another three minutes has not followed it. That is the same two halves in the same fixed
     * order a skip to a record takes — the order moves inside the mailbox, the transport cuts
     * outside it — and the same treatment of a refusal.
     *
     * Silent about everything. Nothing is waiting on this — the operator's rating has already been
     * answered — so an order with nothing forbidden in it does no work and writes no feed row.
     */
    async vetoDisliked(forbidden: string): Promise<void> {
        const order = this.director.order();
        if (order === undefined) return;

        // Only what is still to come, plus what is on air. Judging the past would spend a query on
        // records that have already been heard, and nothing can be done about those.
        const live = order.items.filter(item => item.state === 'planned' || item.state === 'handed' || item.state === 'airing');
        const trackIds = live.flatMap(item => (item.kind === 'track' && item.track.trackId !== undefined ? [item.track.trackId] : []));
        if (trackIds.length === 0) return;

        // The rating alone, deliberately: a dislike reaches into the running order and a suspension
        // does not. A commit already made stands, and the operator has the remove button for the two
        // or three records in front of them, which is the right scale for "not this week".
        const standings = await this.candidates.standingsFor(trackIds);
        const vetoed = live.filter(
            item => item.kind === 'track' && item.track.trackId !== undefined && standings.get(item.track.trackId)?.rating === -1,
        );
        if (vetoed.length === 0) return;

        // Read BEFORE the edit, because the edit is what takes these lines out of the order: after
        // it, there is nothing left to ask whether the record on air was one of them.
        const airingVetoed = vetoed.find(item => item.state === 'airing')?.id;
        const cutAiring = airingVetoed !== undefined;

        await this.applyOrderEdit({ kind: 'vetoDisliked', itemIds: vetoed.map(item => item.id), forbidden });
        this.logger.info('director: took records out of the running order that the station has been told not to play', {
            forbidden,
            items: vetoed.length,
            cutAiring,
        });

        // The transport's half, and AFTER the order has moved, on {@link skipToOrderItem}'s
        // argument: the cut advances the player to whatever is queued next, so a cut that landed
        // first could advance it onto another record the same instruction has just forbidden.
        //
        // Outside the mailbox, because it waits out a boundary. A cut the stream refuses is logged
        // rather than raised: the record has already been taken out of the order everywhere the
        // order could take it out, nobody is waiting on this, and the alternative is an operator's
        // rating reporting failure after it succeeded.
        //
        // Aimed at the forbidden record by id. The ratings query and the edit both wait, and a record
        // that ends on its own inside them leaves one nobody objected to on air.
        if (airingVetoed !== undefined && this.rundown.nowPlaying() !== undefined && !(await this.pusher.skipCurrent(airingVetoed))) {
            this.logger.warn('director: the record on air is one the station has been told not to play, but the stream did not take the cut');
        }
    }

    /**
     * The record still on air from a programme the SCHEDULE has already replaced, or nothing.
     *
     * What a clock-fired changeover leaves behind on purpose: `putOnAir` retracts what the player was
     * holding and lets the record on air finish, so for a while the station is airing something that
     * is in no running order at all. That is the state this recognises, and it is recognised by
     * membership rather than by remembering the changeover: the item ids ARE the running order's, so
     * an airing id the order does not hold belongs to whatever came before it.
     *
     * Only for a broadcast the schedule placed. An operator's own takeover is a person choosing to
     * let the record finish, and nothing here overrules that.
     */
    overrunning(): { itemId: string; startedAt: number; title: string } | undefined {
        const order = this.director.order();
        if (order === undefined || order.placedBy !== 'schedule') return undefined;

        const playing = this.rundown.nowPlaying();
        if (playing === undefined) return undefined;
        if (order.items.some(item => item.id === playing.item.id)) return undefined;

        return { itemId: playing.item.id, startedAt: playing.startedAt, title: playing.item.title };
    }

    /**
     * The break on air, when it has announced a record that has not started yet, or nothing.
     *
     * What a changeover would break if it landed now. `putOnAir` retracts everything the player
     * holds and lets only the item on air finish, so a bulletin that ends "here is X" goes on to
     * finish in front of the next programme's first record instead. Measured on the live station:
     * four of the fifty-five changeovers between 2026-09-23 and 2026-10-23 did it, a bulletin naming
     * Gunship at 09:00 on 10-23 among them. The edit paths already keep that record put
     * (`StationLineup.staysPut`); a changeover replaces the order rather than editing it, so the
     * only thing that can keep the promise is not changing over yet.
     *
     * Only a break that is AIRING: one merely handed is retracted with the record it named, so
     * nothing it said ever reaches a listener. `startedAt` and `durationMs` are the transport's, so
     * the caller can bound how long it believes this.
     */
    promiseOnAir(): PromiseOnAir | undefined {
        const playing = this.rundown.nowPlaying();
        if (playing === undefined) return undefined;

        const record = this.director.promisedBy(playing.item.id);
        if (record === undefined) return undefined;

        return {
            breakItemId: playing.item.id,
            startedAt: playing.startedAt,
            ...(playing.item.durationMs === undefined ? {} : { durationMs: playing.item.durationMs }),
            record,
        };
    }

    /**
     * Cut the record {@link overrunning} named, through the operator's own Skip.
     *
     * The id is checked again right before the cut, because the record may have ended on its own
     * since it was named, and a cut then would take the new programme's FIRST record off air instead.
     * Nothing moves in the running order: the record being cut is in none, so this is the transport's
     * half alone, outside the mailbox for {@link skipToOrderItem}'s reason.
     *
     * @param fadeMs - Fade the record out over this long and cut at the bottom, rather than cutting at
     *   once. See `LiquidsoapControl.skip`.
     * @returns whether the stream took the cut. Nothing to cut is `false` too, and the caller only
     *   ever asks the next minute either way.
     */
    async cutOverrun(itemId: string, fadeMs: number = 0): Promise<boolean> {
        if (this.rundown.nowPlaying()?.item.id !== itemId) return false;

        // The check above is only the cheap early answer. `skipCurrent` waits for the transport and
        // runs a top-up pass before it cuts, so the id goes with it and is checked again there.
        return await this.pusher.skipCurrent(itemId, fadeMs > 0 ? { fadeMs } : {});
    }

    /**
     * Put a segment into the running order at a position.
     *
     * @throws 404 when the segment does not exist, and 422 when it has no audio, when it is a music
     *   bed, or when a break laid over a bed is asked to ride a record.
     *   Refused at the door rather than planted and skipped when it comes round: an
     *   operator who asks for a specific ident should be told it cannot play, not
     *   watch the order accept it and the station quietly pass over it.
     */
    async addSegmentToOrder(input: AddStationSegmentInput): Promise<StationOrder> {
        const segment = await this.segments.findById(input.segmentId);
        if (segment === undefined) throw httpError(404).withDetails({ message: 'no such segment' });
        if (segment.state !== 'ready') {
            throw httpError(422).withDetails({ message: `that segment is ${segment.state} and has no audio to play yet` });
        }
        // A bed runs under a break and never airs on its own: put in by hand it would play its whole
        // length at its own master between two records. See `BED_KIND`.
        if (segment.kind === BED_KIND) {
            throw httpError(422).withDetails({ message: 'a music bed runs under a break and never airs on its own' });
        }
        // And a break already laid over one never rides a record, which is music over music. See
        // `Segment.bedSegmentId`.
        if (input.overAtMs !== undefined && segment.bedSegmentId !== undefined) {
            throw httpError(422).withDetails({ message: 'a break laid over a music bed airs between records, never over one' });
        }

        return await this.editOrder({
            kind: 'insertSegment',
            segmentId: segment.id,
            // The row is already loaded, so the order gets what sort of break this is for free.
            // Without it an operator dropping a bulletin in by hand would be counted against the
            // station's own spacing and would push the next ident back for no reason.
            segmentKind: segment.kind,
            ...(input.atIndex === undefined ? {} : { atIndex: input.atIndex }),
            ...(input.overAtMs === undefined ? {} : { overAtMs: input.overAtMs }),
        });
    }

    /**
     * Put a catalog record into the running order at a position.
     *
     * The other half of undo: dropping a SEGMENT only ever marks it `removed`
     * (`StationLineup.remove`), because a break planted again into the same slot a minute later is
     * the fault that mark exists to prevent. A TRACK is spliced out entirely — there is no slot for
     * a record to be planted back into on its own — so nothing could put one back until this
     * existed. It is also simply "add this record", useful anywhere the library names a track the
     * running order does not currently hold.
     *
     * @throws 404 when the catalog has no such record, or no provider can currently serve it at
     *   all. @throws 422 when a provider CAN serve it but the audio is not on this machine yet — the
     *   same distinction {@link addSegmentToOrder} draws, and the same reason: an operator asking
     *   for a specific record should be told why it cannot play yet, not watch the order accept it
     *   and the commit gate quietly hold the slot open behind it. See `bytes-before-air.md`. @throws
     *   422 when {@link PickResolver.vet} drops the record: a dislike, outside the broadcast's
     *   period, no copy the advisory policy allows, or a length outside the station's bounds. An
     *   operator picking one record by hand gets
     *   the same veto a playlist put on air does (see {@link sourceTracks}) because a person at
     *   the console is not an instruction the station's own rules get to be routed around.
     */
    async addTrackToOrder(input: AddStationTrackInput): Promise<StationOrder> {
        const row = await this.tracks.findTrack(input.trackId);
        if (row === undefined) throw httpError(404).withDetails({ message: 'no such record' });

        const bindings = await this.candidates.bindingsFor([input.trackId]);
        const binding = bindings.get(input.trackId);
        if (binding === undefined) throw httpError(404).withDetails({ message: 'no provider currently lists a copy of this record' });

        if (!(await this.trackAudio.has(binding))) {
            throw httpError(422).withDetails({ message: 'the station does not have this record’s audio locally yet' });
        }

        // Identity is the LEAD artist, exactly as every generator-produced item's is, so history
        // and the artist cooldown key on the lead rather than the whole credit line.
        const track: RundownTrack = {
            pluginId: binding.pluginId,
            externalId: binding.externalId,
            title: row.title,
            artists: [row.artistName],
            artist: row.artistName,
            trackId: row.id,
            ...(binding.durationMs === undefined ? {} : { durationMs: binding.durationMs }),
            // `== null` rather than `=== undefined`: a SQL NULL reads back as `undefined` at
            // runtime, but Kysely's generated type still says `T | null`, on `db.ts`'s own rule.
            ...(row.albumName == null ? {} : { album: row.albumName }),
            ...(row.albumImageUrl == null ? {} : { artworkUrl: row.albumImageUrl }),
            ...(row.year == null ? {} : { year: row.year }),
        };

        const order = this.director.order();
        const vetted = await this.resolver.vet([track], {
            era: { from: order?.eraFrom, to: order?.eraTo },
            preference: [binding.pluginId],
            ...(order === undefined ? {} : { broadcast: { mode: order.mode, ...(order.slotId === undefined ? {} : { slotId: order.slotId }) } }),
        });
        if (vetted.length === 0) {
            throw httpError(422).withDetails({
                message: 'this station will not play that record: a dislike, the period, the advisory policy, or its length',
            });
        }

        return await this.editOrder({
            kind: 'insertTrack',
            track,
            ...(input.atIndex === undefined ? {} : { atIndex: input.atIndex }),
        });
    }

    /**
     * Hand one edit to the director and answer with the order it produced.
     *
     * Cancel-then-post, like {@link putOnAir}, because an edit changes what the pass
     * currently gathering was going to commit. The order is read back from the director
     * rather than rebuilt here, because the director is the only thing that has it.
     */
    private async editOrder(edit: OrderEdit): Promise<StationOrder> {
        await this.applyOrderEdit(edit);
        return await this.getOrder();
    }

    /** {@link editOrder} without the answer, for a caller with more to do before it reads the order. */
    private async applyOrderEdit(edit: OrderEdit): Promise<void> {
        this.director.invalidate();
        this.require(await this.director.applyEdit(edit));

        // After {@link require}, so a refused edit writes nothing: the feed says what happened to
        // the station and a 422 did not happen to it. One place for all four edits, because they
        // arrive through one funnel and a per-method call would drift the moment a fifth is added.
        void this.activity.record({
            module: 'director',
            kind: `order.${edit.kind}`,
            detail: describeEdit(edit),
            data: eventDataOf(edit),
            ...(this.actor() === undefined ? {} : { actorId: this.actor() as string }),
        });
    }

    /** Turn an edit refusal into the status code that says the same thing. */
    private require(result: EditResult): void {
        if (result.ok) return;

        // No 409 left to answer: there is no revision to be stale against, because there is no
        // second copy of the order for a console to have drawn from.
        const status = result.reason === 'not-found' ? 404 : 422;
        throw httpError(status).withDetails({ message: result.message });
    }

    /**
     * One provider's playlist as running-order tracks, with whatever the catalog can add.
     *
     * The provider stays authoritative for the copy that will play — title,
     * artists, duration — while the catalog answers for the work: its canonical
     * id, its year, and a cover the station may already have cached. Cover art
     * prefers the catalog's, which has resolved to the local copy where there is
     * one rather than hotlinking a provider CDN on every poll.
     *
     * Never fails the import. Metadata is decoration and airing is the job, so a
     * catalog read that throws costs the covers and nothing else.
     *
     * Folds two rips of one song into the first occurrence, by the same {@link songKey} the rotation
     * itself matches by. A playlist an operator built by hand is exactly where a compilation and the
     * album it draws from both turn up, and the second copy is a repeat rather than a second record.
     */
    /**
     * `catalogRead` is false when the catalog could not be read at all, which is what lets
     * {@link sourceTracks} tell "no record here is catalogued" from "the catalog did not answer".
     */
    private async toRundownTracks(pluginId: string, tracks: readonly CatalogTrack[]): Promise<{ tracks: RundownTrack[]; catalogRead: boolean }> {
        const seen = new Set<string>();
        const deduped = tracks.filter(track => {
            const key = songKey(track.title, [track.artists[0] ?? '']);
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });

        const read = await this.catalogMetadata(pluginId, deduped);
        const known = read ?? new Map();

        const rundown = deduped.map((track): RundownTrack => {
            const row = known.get(track.id);
            const album = track.album ?? row?.albumName ?? undefined;
            const artworkUrl = row?.albumImageUrl ?? track.artworkUrl;
            return {
                pluginId,
                externalId: track.id,
                title: track.title,
                artists: track.artists,
                // A provider's array, so the lead really is its first entry here — which is not
                // true of every producer, and is why identity is carried rather than inferred.
                artist: track.artists[0] ?? '',
                ...(track.durationMs === undefined ? {} : { durationMs: track.durationMs }),
                ...(album === undefined ? {} : { album }),
                ...(artworkUrl == null ? {} : { artworkUrl }),
                ...(row?.year == null ? {} : { year: row.year }),
                ...(row?.trackId === undefined ? {} : { trackId: row.trackId }),
            };
        });
        return { tracks: rundown, catalogRead: read !== undefined };
    }

    /** The catalog's rows for these bindings, by provider id. Empty when it cannot answer. */
    private async catalogMetadata(pluginId: string, tracks: readonly CatalogTrack[]) {
        try {
            const rows = await this.tracks.findByBindings(
                pluginId,
                tracks.map(track => track.id),
            );
            return new Map(rows.map(row => [row.externalId, row]));
        } catch (error) {
            this.logger.warn('director: could not read catalog metadata for an import; taking the playlist as it came', {
                plugin: pluginId,
                error: errorText(error),
            });
            // `undefined` rather than an empty map, which would read as "the catalog knows none of
            // these". That is a claim the refusal in `sourceTracks` acts on.
            return undefined;
        }
    }

    /**
     * The picture each kind of break in this order wears, keyed by kind.
     *
     * `breakArtwork` in `director.artwork.ts` asks the same question of the same rows on the commit pass, so
     * that the mount and the listener's player get the picture. This is the operator's half: without
     * it the running order draws a weather forecast as a microphone while the phone showing the same
     * forecast draws the sky, which reads as one of the two being wrong.
     *
     * The two are deliberately separate reads rather than one shared resolver. They run at different
     * moments against different sets — that one over the three items being committed, this one over
     * every item the console can see — and the console's is a request-scoped repository call while
     * the director's has to open a scope of its own. What they must agree on is the KEY, and they do,
     * because `breakArtKey` is the only place it is spelled.
     *
     * The same read answers the portrait of each break's speaker, as the commit pass's does; see
     * `break.picture.ts`.
     *
     * Undefined on any failure, which costs the row its picture and the operator nothing else: a break
     * with no picture is the ordinary case anyway, and a running order that would not draw because
     * the art table was unreachable is a desk somebody is standing at with nothing on it. Nothing
     * here fetches, unlike the cover half: a break picture has no upstream, so a kind with no row is
     * a kind nobody has given a picture to. See `art/break.art.ts`.
     */
    private async breakArtwork(segments: ReadonlyMap<string, Segment>): Promise<BreakPictures | undefined> {
        const keys = breakPictureKeys(segments.values());
        if (keys.length === 0) return undefined;

        const held = await this.art.findBySourceUrls(keys).catch((error: unknown) => {
            this.logger.warn(`director: could not tell which pictures the station holds for a kind of break (${errorText(error)})`);
            return undefined;
        });
        return held === undefined ? undefined : breakPicturesFrom(segments.values(), held);
    }

    /**
     * The running order as the console reads it.
     *
     * One query for the whole order, not one per item.
     */
    private async toOrder(order: StationLineupSnapshot): Promise<StationOrder> {
        const segmentIds = order.items.flatMap(item => (item.kind === 'segment' ? [item.segmentId] : []));
        const segments = await this.segments.findByIds(segmentIds);
        const written = await this.scripts.newestWrittenFor(segmentIds);
        // Only when this broadcast named one. A show running on the station's own host draws no
        // name here, because the personas page is where that is already answered and repeating it
        // would read as an override that was never set.
        const host = order.personaId === undefined ? undefined : await this.personas.find(order.personaId);
        // Read here rather than stored on the lineup, for the reason a segment's label is: the
        // document holds an id and the catalog holds the opinion, so an operator who rates a record
        // sees it against what is on air instead of against what it was when the order was built.
        // The same row carries the artist and album this record belongs to, which is what lets a
        // console reach either page from the running order.
        const known = await this.tracks.catalogRowsByTrackId(
            order.items.flatMap(item => (item.kind === 'track' && item.track.trackId !== undefined ? [item.track.trackId] : [])),
        );
        // And read here for the same reason again: the picture a kind of break wears is the
        // station's to change, so an operator who replaces it sees the forecast already in the
        // order wearing the new one rather than the one it was built with.
        const pictures = await this.breakArtwork(segments);
        // And the presenter's portrait for a break that names no speaker, read from the broadcast the
        // transport holds exactly as the commit pass reads it, so the desk and the mount agree.
        const hostArtwork = this.rundown.broadcast()?.hostArtUrl;
        const followOn = followOnFor(order.rules);

        return {
            name: order.name,
            ...(order.brief === undefined ? {} : { brief: order.brief }),
            ...(order.personaId === undefined ? {} : { personaId: order.personaId }),
            // Resolved as the order is read rather than stored beside the id, for the reason a
            // segment's label and a track's rating are: the document holds an id and the persona
            // table holds the name, so an operator who renames their host sees the new name on the
            // show that is already running.
            ...(host?.label === undefined ? {} : { personaLabel: host.label }),
            ...(order.coHostPersonaIds === undefined || order.coHostPersonaIds.length === 0 ? {} : { coHostPersonaIds: [...order.coHostPersonaIds] }),
            mode: order.mode,
            onEnd: order.onEnd,
            source: order.source,
            ...(order.sourcePluginId === undefined ? {} : { sourcePluginId: order.sourcePluginId }),
            ...(order.sourcePlaylistId === undefined ? {} : { sourcePlaylistId: order.sourcePlaylistId }),
            ...(order.sourceChartId === undefined ? {} : { sourceChartId: order.sourceChartId }),
            ...(followOn === 0 ? {} : { requestShow: true, requestFollowOn: followOn }),
            items: order.items.map(item => {
                if (item.kind === 'segment') {
                    const segment = segments.get(item.segmentId);
                    return toOrderSegment(
                        item,
                        segment,
                        segment === undefined ? undefined : breakPicture(segment, pictures, hostArtwork),
                        written.get(item.segmentId),
                    );
                }

                // One lookup for the opinion and both links: absent means the catalog has never
                // seen this record, which is a station airing something it never ingested rather
                // than a fault, and the console draws its row as words instead of links.
                const row = item.track.trackId === undefined ? undefined : known.get(item.track.trackId);
                return {
                    id: item.id,
                    kind: 'track' as const,
                    state: item.state,
                    pluginId: item.track.pluginId,
                    externalId: item.track.externalId,
                    title: item.track.title,
                    artists: item.track.artists,
                    ...(item.track.durationMs === undefined ? {} : { durationMs: item.track.durationMs }),
                    ...(item.track.album === undefined ? {} : { album: item.track.album }),
                    // The line holds the cover it was PICKED with, which can be a provider's URL; the
                    // console is told the station's path or its proxy for it, never that URL.
                    ...(stationCover(item.track.artworkUrl) === undefined ? {} : { artworkUrl: stationCover(item.track.artworkUrl)! }),
                    ...(item.track.year === undefined ? {} : { year: item.track.year }),
                    ...(item.track.trackId === undefined ? {} : { trackId: item.track.trackId }),
                    // Absent for a record the catalog has never seen, which has nothing to rate.
                    ...(row === undefined ? {} : { rating: row.rating, artistId: row.artistId }),
                    // One more reason for this one to be absent: a single ingested outside any
                    // release has no album to reach.
                    ...(row?.albumId === undefined ? {} : { albumId: row.albumId }),
                    ...(item.mixedIn === true ? { mixedIn: true } : {}),
                    ...(item.followsRequestId === undefined ? {} : { followsRequest: true }),
                };
            }),
        };
    }
}

/**
 * A segment of the running order, as drawn from the library row it points at.
 *
 * One whose segment is gone still draws, as itself: the order does hold it, the station
 * will pass over it, and hiding it would leave an operator wondering why what they can
 * see does not match what they hear.
 *
 * `artworkUrl` is the picture its KIND wears rather than anything the segment itself holds —
 * every weather forecast wears the same sky — which is why it is resolved once for the order
 * and handed in. The presenter's portrait for a kind nobody has given a picture to, nothing when
 * they have none either, and nothing for a segment the library has lost, which has no kind left
 * to look one up by.
 */
const toOrderSegment = (
    item: StationLineupSegmentItem,
    segment: Segment | undefined,
    artworkUrl: string | undefined,
    written: { id: string; rating?: number } | undefined,
): StationOrderItem => ({
    id: item.id,
    kind: 'segment' as const,
    state: item.state,
    segmentId: item.segmentId,
    title: segment?.label ?? 'a segment the library no longer holds',
    // Empty, and not the station's name. A segment has no artist, and inventing one would put it
    // in front of a listener as though it were a record by somebody.
    artists: [],
    ...(artworkUrl === undefined ? {} : { artworkUrl }),
    segmentState: segment?.state ?? 'gone',
    playable: segment?.state === 'ready',
    // The reason, where the operator is already looking. Without it a break that could not be
    // written and a DJ that simply talks less are the same observation, and the difference is a
    // sentence the row has been carrying all along.
    ...(segment?.error === undefined ? {} : { segmentError: segment.error }),
    ...(segment?.writer === undefined ? {} : { segmentWriter: segment.writer }),
    ...(written === undefined ? {} : { scriptId: written.id }),
    ...(written?.rating === undefined ? {} : { scriptRating: ratingFromColumn(written.rating) }),
    ...(item.over === undefined ? {} : { overAtMs: item.over.atMs, ...(item.over.endOf === true ? { overEndOf: true } : {}) }),
    ...(segment?.durationMs === undefined ? {} : { durationMs: segment.durationMs }),
});

/**
 * What an edit's `station_events` row carries: the edit itself, less anything that is not about the
 * edit. A smart shuffle's song keys are a read of the history, as long as the history is, and a row
 * about one press of a button is no place for them; that it was smart is the fact.
 */
function eventDataOf(edit: OrderEdit): Record<string, unknown> {
    if (edit.kind === 'shuffle') return edit.smart === undefined ? { kind: edit.kind } : { kind: edit.kind, smart: true };
    // A veto's ids are as long as the order is, on a smart shuffle's argument: how many records the
    // instruction reached is the fact, and the lines themselves are in the running order already.
    if (edit.kind === 'vetoDisliked') return { kind: edit.kind, forbidden: edit.forbidden, items: edit.itemIds.length };
    return { ...edit };
}

/**
 * One edit, in the words an operator would use for it.
 *
 * Deliberately says what it did to the STATION rather than to a list, which is the same rule the
 * `/onair` page's copy follows: a shuffle here is heard by every listener within a few records.
 *
 * `vetoDisliked` names what was rated rather than the records it took out, and it is the operator's
 * own text — a catalog row's name, which is the one exception to `ActivityRecorder`'s "the station's
 * own sentences, never a third party's" rule that this file already relies on everywhere it quotes a
 * title. It arrived from a provider rather than from an upstream error body, and the feed is where
 * an operator goes to find out why a record stopped playing.
 */
function describeEdit(edit: OrderEdit): string {
    switch (edit.kind) {
        case 'shuffle':
            return edit.smart === undefined
                ? 'An operator shuffled the records the player is not already holding, and the breaks were planted again around them.'
                : 'An operator shuffled the records the player is not already holding, with anything aired lately moved toward the back and no artist on its own heels, and the breaks were planted again around them.';
        case 'move':
            return 'An operator moved an item in the running order.';
        case 'remove':
            return 'An operator dropped an item before it could play.';
        case 'clearUpcoming':
            return 'An operator cleared the running order of everything the player was not already holding, keeping listener requests, productions and the breaks somebody asked for.';
        case 'insertSegment':
            return 'An operator put a break into the running order.';
        case 'insertTrack':
            return 'An operator put a record into the running order.';
        case 'insertRequested':
            return 'A record a listener asked for went into the running order.';
        case 'skipTo':
            return 'An operator skipped the station ahead to a record further down the running order, passing over everything in front of it.';
        case 'vetoDisliked':
            return `An operator told the station not to play ${edit.forbidden}, so the records that are now forbidden were taken out of the running order.`;
        case 'rewrite':
            return 'An operator asked for a break still to come to be written again.';
    }
}

/**
 * What a broadcast does when it reaches the end of its running order.
 *
 * The operator's answer wins whenever they gave one, with a single exception: a `setlist` and a
 * `feature` cannot be extended, because {@link ResolvedRules.mayGenerate} is false for both and
 * nothing may programme into them. `extend` there is not a preference the station declines to
 * honour, it is a state with no behaviour — the order simply ends and sits exhausted, which is what
 * `stop` already says out loud. Storing the word that matches keeps the console honest: `onEnd` is
 * what `whatHappensThen` reads to promise "it tops itself up before then", and that promise has to
 * be true of every row that can hold it.
 *
 * An absent answer is the station's own default, which is what `rotation.autoExtend` decides. Read
 * ONCE, here, rather than consulted again later — see {@link stationAutoExtends} for why a station
 * default must not be able to overrule a broadcast that is already running.
 */
/**
 * Who built a running order, for the one column that records it.
 *
 * A chart is its own value rather than a second kind of `import`, because the two answer a
 * different question when something goes wrong later: an import is a list somebody synced and a
 * chart is a document somebody else publishes, and only one of them can be re-read to find out what
 * the station was told.
 */
function sourceOf(input: PutOnAirInput): string {
    // Somebody's journey rather than somebody's list: never mixed into, as a chart is not.
    if (input.routeFrom !== undefined) return 'route';
    if (input.chartId !== undefined) return 'chart';
    // A playlist the station owns is an import too: a list somebody made and the station cloned,
    // which is what the mix-in keys on (`DirectorService.mixInIfAsked`).
    if (input.stationPlaylistId !== undefined) return 'import';
    // An album is a list somebody made too, read off the library rather than a provider.
    if (input.albumId !== undefined) return 'import';
    return input.pluginId === undefined ? 'director' : 'import';
}

/**
 * The per-broadcast rules an operator asked for, as the binding's `rules`, or nothing when they asked
 * for none. Only what was actually sent: an absent switch leaves the station's setting in force.
 */
export function rulesAskedFor(input: PutOnAirInput): { rules?: StationLineupRules } {
    const rules: StationLineupRules = {
        ...(input.breaks === undefined ? {} : { breaks: input.breaks }),
        ...(input.callins === undefined ? {} : { callins: input.callins }),
        ...(input.mixInSimilar === undefined ? {} : { mixInSimilar: input.mixInSimilar }),
        ...(input.chartPositions === undefined ? {} : { chartPositions: input.chartPositions }),
        ...(input.concerts === undefined ? {} : { concerts: input.concerts }),
        ...(input.beds === undefined ? {} : { beds: input.beds }),
        ...(input.festivalId === undefined ? {} : { festivalId: input.festivalId }),
        ...(input.mixFlow === undefined || input.mixFlow.nodes.length === 0 ? {} : { mixFlow: input.mixFlow }),
        ...energyStagesField(input.energyStages),
        ...(input.requestShow === undefined ? {} : { requestShow: input.requestShow }),
        ...(input.requestFollowOn === undefined ? {} : { requestFollowOn: input.requestFollowOn }),
        ...(input.requestCooldownMinutes === undefined ? {} : { requestCooldownMinutes: input.requestCooldownMinutes }),
        ...(input.requestMaxOpen === undefined ? {} : { requestMaxOpen: input.requestMaxOpen }),
        ...(input.repeatWindowDays === undefined ? {} : { repeatWindowDays: input.repeatWindowDays }),
        ...(input.artistCooldownMinutes === undefined ? {} : { artistCooldownMinutes: input.artistCooldownMinutes }),
        ...(input.maxPerArtist === undefined ? {} : { maxPerArtist: input.maxPerArtist }),
        ...(input.writerOrder === undefined ? {} : { writerOrder: input.writerOrder }),
    };
    return Object.keys(rules).length === 0 ? {} : { rules };
}

/**
 * The broadcast a put-on-air builds, for a mode-scoped never-play rule. The mode it will have is the
 * one asked for or `rotation`, which is what `putOnAir` itself defaults to. No slot: an operator's
 * own broadcast is in none, and a scheduled one is put on air by the schedule with its slot stamped
 * afterwards.
 */
const broadcastOf = (input: PutOnAirInput): PickBroadcast => ({ mode: input.mode ?? 'rotation' });

/**
 * The plugin a chart id names, or `undefined` for the station's own charts, which no plugin serves.
 * The `station` qualifier sits where a plugin id would, and read as one it stamped a broadcast with a
 * `sourcePluginId` nothing installed has, and asked the resolver to prefer a provider that is not one.
 */
const chartPluginOf = (chartId: string): string | undefined => {
    const pluginId = splitChartId(chartId)?.pluginId;
    return pluginId === STATION_CHART_QUALIFIER ? undefined : pluginId;
};

/** The plugin behind whichever source was named, or `undefined` for a broadcast the station fills itself. */
function pluginOf(input: PutOnAirInput): string | undefined {
    if (input.chartId !== undefined) return chartPluginOf(input.chartId);
    // No one plugin: each of its records airs from whichever provider serves a copy.
    if (input.stationPlaylistId !== undefined || input.albumId !== undefined) return undefined;
    return input.pluginId;
}

/**
 * The playlist a broadcast was built from, for the binding's provenance. A station playlist's id
 * stands there with no plugin beside it, which is how the contract says to tell the two apart.
 */
function playlistOf(input: PutOnAirInput): string | undefined {
    if (input.chartId !== undefined) return undefined;
    return input.stationPlaylistId ?? input.playlistId;
}

/**
 * The half of a put-on-air a playlist slot's opening reads its records with: the playlist, and the
 * period and mode the veto judges them by. The same fields the schedule's tick sends for the slot.
 */
function playlistInputOf(slot: ScheduleSlot): PutOnAirInput {
    return {
        ...(isStationPlaylistSource(slot.source)
            ? { stationPlaylistId: slot.source.stationPlaylistId }
            : isPlaylistSource(slot.source)
              ? { pluginId: slot.source.pluginId, playlistId: slot.source.playlistId }
              : {}),
        ...(slot.era?.from === undefined ? {} : { eraFrom: slot.era.from }),
        ...(slot.era?.to === undefined ? {} : { eraTo: slot.era.to }),
        mode: slot.mode,
    };
}

/** Whether a put-on-air reads its records from the playlist the slot names, of either kind. */
function namesSlotPlaylist(input: PutOnAirInput, slot: ScheduleSlot): boolean {
    if (isStationPlaylistSource(slot.source)) return input.stationPlaylistId === slot.source.stationPlaylistId;
    if (!isPlaylistSource(slot.source)) return false;

    return input.stationPlaylistId === undefined && input.pluginId === slot.source.pluginId && input.playlistId === slot.source.playlistId;
}

function runsOut(mode: StationMode, asked: StationOnEnd | undefined, autoExtends: boolean): StationOnEnd {
    if (mode !== 'rotation') return asked === undefined || asked === 'extend' ? 'stop' : asked;

    return asked ?? (autoExtends ? 'extend' : 'stop');
}

/**
 * Who is driving the station, in the one word a console can put above the record.
 *
 * Derived rather than stored, because three of the four states are already facts the director
 * holds — and a second stored opinion about programming is the bug `on-air-ownership.md` exists to
 * close. The one thing that could NOT be derived is `placedBy`, and that is on the running order
 * itself for the same reason everything else about a broadcast is.
 *
 * The split between `schedule` and `sustaining` is the slot stamp: a block the clock changed over
 * to carries one, and the thing it plays in the hours no block claims carries none. Both are the
 * clock driving, and they are told apart because "Afternoon Drive" and "whatever fills the gap" are
 * different answers to an operator wondering why this is on.
 */
function airSourceOf(status: { active: boolean; slotId?: string; placedBy?: 'operator' | 'schedule' }): AirSource {
    if (!status.active) return 'off';
    if (status.placedBy !== 'schedule') return 'operator';

    return status.slotId === undefined ? 'sustaining' : 'schedule';
}

/**
 * Which night of a slot the schedule is putting on, as `putOnAir` takes it from the tick.
 *
 * `date` is the date the night began on, `YYYY-MM-DD`. `guest` is whether a guest host is sitting
 * in, and `regularPersonaId` the slot's own host when it names one.
 */
export interface ScheduledNight {
    date: string;
    guest: boolean;
    regularPersonaId?: string;
    /** Who presents beside the host tonight, in order. Absent or empty is one voice. */
    coHostIds?: readonly string[];
    /**
     * The records prepared for tonight, for a slot with no source of its own. Ignored when the input
     * names a source, which always wins. See `PreparedSetRepository`.
     */
    prepared?: readonly RundownTrack[];
}

/** A night's co-hosts as the binding holds them: never the lead, never empty. */
function coHostsOn(night: ScheduledNight | undefined, leadId: string | undefined): { coHostPersonaIds?: string[] } {
    const coHosts = (night?.coHostIds ?? []).filter(id => id !== leadId?.trim());
    return coHosts.length === 0 ? {} : { coHostPersonaIds: coHosts };
}
