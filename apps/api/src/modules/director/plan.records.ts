/**
 * Choosing a batch of records for a running order: the slow half, in one place.
 *
 * Shared by the two jobs that programme a rotation, which want exactly the same work and differ
 * only in what they do with the answer: `ExtendLineupJob` puts it on the end and
 * `ReplanLineupJob` puts it where the tail used to be. Neither of them writes the running order —
 * both post a command — so what belongs here is everything between "the order says this" and "here
 * are the records", and nothing either side of that.
 */

import type { MixInForce } from './mix.flow.js';
import type { LyricMood } from '#modules/lyrics/lyric.moods.js';
import type { EnergyThird } from '#modules/analysis/energy.rank.js';
import type { RundownTrack } from '#modules/playout/rundown.js';
import type { PickBroadcast, PickResolver } from './pick.resolver.js';
import { estimateStartOffsets } from './air.estimate.js';
import { songKey, spacingKeys } from './rotation.keys.js';
import type { ResolvedRules } from './rotation.rules.js';
import type { SetGenerator, TrackPick } from './set.generator.js';
import { isTrackItem, type StationLineupItem } from './station.lineup.js';

/** How many tracks a batch holds when nobody says. Roughly an hour of programming. */
export const DEFAULT_COUNT = 15;

/**
 * Ask for more names than the lineup needs.
 *
 * Between the repeat window, the artist cooldown, the per-artist cap and picks
 * that resolve to nothing, a meaningful share of any batch is discarded. Without
 * the headroom the lineup comes back short, runs dry sooner, and the director
 * simply asks again — which costs another sample and another pass over the
 * history for the same reason it did the first time.
 */
const OVERSAMPLE = 1.6;

/** What a caller knows about the order it is programming for. */
export interface PlanRequest {
    /** How many records are wanted. What comes back is capped at this, never padded up to it. */
    count: number;
    rules: ResolvedRules;
    /** What the operator asked for, read off the running order rather than carried in a payload. */
    brief?: string;
    /** The period it plays, read off the running order beside the brief and for the same reason. */
    era?: { from?: number; to?: number };
    /** The mood the broadcast leans into, read off the running order beside the period. */
    mood?: LyricMood;
    /** The moods the broadcast steers away from, read off the running order beside its mood. */
    avoidMoods?: readonly LyricMood[];
    /** The energy stage the batch airs in, read off the order's rules. See `SetInputs.energy`. */
    energy?: EnergyThird;
    /** The festival the broadcast is built around, read off the order's rules. See `SetInputs.festivalId`. */
    festivalId?: string;
    /** The artist lists the broadcast plays from, read off the order's rules. See `SetInputs.artistListIds`. */
    artistListIds?: readonly string[];
    /** The show's mix flow and its counts so far. See `SetInputs.mix`. */
    mix?: MixInForce;
    /** Songs not to choose again: what the order already holds, or what it is about to stop holding. */
    avoidSongKeys: ReadonlySet<string>;
    /**
     * Artists not to choose, over a narrow window: who is at the tail of the order right now.
     *
     * Deliberately not the whole-order exclusion {@link avoidSongKeys}'s own doc argues against —
     * this is scoped by the caller to a `maxPerArtist + 1` window rather than to everything the
     * lineup holds, which is what keeps it out of the same starvation trap.
     */
    avoidArtistKeys?: ReadonlySet<string>;
    /**
     * Artists queued close enough to where this batch begins that choosing them again would break
     * the cooldown: see {@link artistsQueuedWithin}. Held like aired history, and unlike
     * {@link avoidArtistKeys} let back in when holding them would leave the batch short; see
     * `applyRulesHoldingQueue`.
     */
    queuedArtistKeys?: ReadonlySet<string>;
    /**
     * The artist already at the tail of the order, so a refill's batch does not reopen with them.
     *
     * Not a candidate to avoid choosing — {@link avoidArtistKeys} is that — but the one thing
     * {@link spaceArtists} compares its first placement against.
     */
    seedArtistKey?: string;
    /** The broadcast this is for, so a mode- or slot-scoped never-play rule holds. See `PickBroadcast`. */
    broadcast?: PickBroadcast;
    /** For a show that has not started yet. See `SetInputs.ahead`. */
    ahead?: true;
    /**
     * The calling job's signal. Handed to the generators, and read between the steps here: a run that
     * has been stopped is given no second attempt and resolves nothing, because resolving takes
     * records into the catalog from a provider and every one of them would be for a plan that is
     * thrown away. See `SetInputs.signal`.
     */
    signal?: AbortSignal;
}

/** The records, and enough of the arithmetic for a caller's log line to be worth reading. */
export interface PlannedRecords {
    tracks: RundownTrack[];
    /** How many the generators named, before the rules and the resolver had their say. */
    named: number;
    /** How many survived resolution, which is what the oversample is spent on. */
    resolved: number;
}

/**
 * How many times a batch is planned before its answer is kept, at most.
 *
 * Two: one ordinary attempt and one more if a break took the model off the first. Not a general
 * retry — a generator that failed, declined or found nothing is not tried again, because those are
 * answers and asking twice would produce the same one at twice the cost.
 *
 * The bound is what keeps a busy hour from starving a refill entirely. A station taking a break
 * every few records can preempt the retry too, and the fix for a model that oversubscribed is not
 * more attempts. What the last attempt answers with then is what both attempts' searches found,
 * spread across the artists they were for, and the floor only where those came up short: see
 * `ModelSetGenerator.rescue`.
 *
 * Exported because it is half of how long a planning job may run: every queue that plans holds an
 * `expiresIn` above this many model conversations, and `job.mappings.test.ts` reads it to say so.
 */
export const MAX_PLANNING_ATTEMPTS = 2;

/**
 * How long a job that plans through {@link planRecords} may run before pg-boss stops it: the refill,
 * the replan and the prepare-ahead.
 *
 * Twelve minutes, and it has to be above `MAX_PLANNING_ATTEMPTS` model conversations, each of them a
 * `MAX_WAIT_MS` queue and a `BUDGET_MS` budget (eight minutes at today's numbers), plus the resolver's
 * provider lookups after them. `job.mappings.test.ts` holds it there.
 *
 * Here rather than beside the queue policies because two things read it. The queues take it as their
 * `expiresIn`, and the director's refill guard has to outlast it: a guard that runs out while the
 * refill it was set for is still planning sends a second refill for the same shortfall, and the two
 * plan the same hour. See `EXTEND_GUARD_MS`.
 */
export const PLANNING_TIME_LIMIT_MS = 12 * 60_000;

/**
 * How close to its limit a stopped job has to be for the stop to read as the limit. pg-boss starts
 * its clock when it hands the job over, a moment before the job's own `execute` starts, so a run
 * stopped for time always reads as a little under it.
 */
const TIME_LIMIT_SLACK_MS = 5_000;

/**
 * Whether a planning job that was stopped ran out of TIME, as against being stopped by a shutdown or
 * a cancel.
 *
 * pg-boss aborts the same signal for both and gives no reason, and the two want different words. A
 * run past its limit is a fault: the work was done and thrown away, and the operator should hear so.
 * A shutdown is every deploy: the order is put back at boot and the refill asked for again, and a
 * warning on the feed each time teaches whoever reads it to skip the one that matters. So it is told
 * apart by the clock. `limitMs` is the job context's `expiresIn`; a backend that reports none set no
 * limit to run out of.
 */
export const ranOutOfTime = (limitMs: number | undefined, startedAt: number, now: number = Date.now()): boolean =>
    limitMs !== undefined && now - startedAt >= limitMs - TIME_LIMIT_SLACK_MS;

/**
 * Name a batch of records and turn them into ones the station can actually play.
 *
 * The rules go WITH the picks. `PickResolver` judges every one of them against these, whatever
 * generator named them, which is what stops a second binding routing around a dislike.
 *
 * ## A preempted refill is planned again
 *
 * `ModelSetGenerator` runs as `background` so a break can take the model back mid-conversation, and
 * that is the design working — a break is a slot in a running order and a refill is not. But the
 * cost was being paid in the wrong place: the model was cut off, the chain topped the batch up from
 * the floor, and the operator got an hour of ordinary rotation with nothing left to say the brief
 * had ever been read. Measured on a `classic banjo` refill preempted 4.6 seconds in.
 *
 * Nobody is waiting on this, so the answer is simply to ask again. The retry needs no delay and no
 * second job: `LlmGate` queues it, the break ahead of it finishes in seconds, and if the gate times
 * out the chain absorbs it exactly as it absorbs every other way a generator can fail.
 *
 * **A refill that ran out of its own budget is NOT planned again.** The gate stops a conversation
 * the same way for both, and until the loop told them apart (`'budget'` beside `'preempted'`) a
 * refill that had used all three minutes was retried for three more with no break waiting, on
 * 2026-10-10. Too slow once is too slow twice; the chain fills that batch.
 *
 * **Planned again from scratch rather than topped up**, because the floor's picks were chosen to
 * fill a hole the model was going to fill properly, and keeping them would leave the batch shaped by
 * the interruption. **And resolution happens once, after the last attempt** — a discarded batch must
 * not spend `PickResolver`'s discovery budget or ingest records nothing will play.
 *
 * @param preemption - The scoped signal `ModelSetGenerator` marks. Absent means no retry, which is
 *   what a caller with no model binding in its chain wants.
 */
export const planRecords = async (
    generator: SetGenerator,
    resolver: PickResolver,
    request: PlanRequest,
    preemption?: { took(): boolean; onRetry?: (attempt: number) => void },
): Promise<PlannedRecords> => {
    let picks: TrackPick[] = [];

    for (let attempt = 1; attempt <= MAX_PLANNING_ATTEMPTS; attempt++) {
        picks = await generator.generate({
            count: Math.ceil(request.count * OVERSAMPLE),
            rules: request.rules,
            ...(request.brief ? { brief: request.brief } : {}),
            ...(request.era === undefined ? {} : { era: request.era }),
            ...(request.mood === undefined ? {} : { mood: request.mood }),
            ...(request.avoidMoods === undefined || request.avoidMoods.length === 0 ? {} : { avoidMoods: request.avoidMoods }),
            ...(request.energy === undefined ? {} : { energy: request.energy }),
            ...(request.festivalId === undefined ? {} : { festivalId: request.festivalId }),
            ...(request.artistListIds === undefined ? {} : { artistListIds: request.artistListIds }),
            ...(request.mix === undefined ? {} : { mix: request.mix }),
            avoidSongKeys: request.avoidSongKeys,
            ...(request.avoidArtistKeys === undefined ? {} : { avoidArtistKeys: request.avoidArtistKeys }),
            ...(request.queuedArtistKeys === undefined ? {} : { queuedArtistKeys: request.queuedArtistKeys }),
            ...(request.broadcast === undefined ? {} : { broadcast: request.broadcast }),
            ...(request.ahead ? { ahead: true as const } : {}),
            ...(request.signal === undefined ? {} : { signal: request.signal }),
        });

        // Asked AFTER every attempt and not only the retried one, because it clears as it answers:
        // leaving a mark standing would make the next refill in this scope read as preempted. And
        // asked before the stop below for the same reason, so a stopped run leaves no mark behind.
        const wasPreempted = preemption?.took() ?? false;
        // A run that has been stopped is not owed a second attempt whatever the generator said: its
        // answer is going nowhere, and the model it would hold is wanted by whatever runs next.
        if (request.signal?.aborted === true) break;
        if (!wasPreempted || attempt === MAX_PLANNING_ATTEMPTS) break;

        preemption?.onRetry?.(attempt);
    }

    // Stopped: say what was named and resolve none of it. See `PlanRequest.signal`.
    if (request.signal?.aborted === true) return { tracks: [], named: picks.length, resolved: 0 };

    const resolved = await resolver.resolve(picks, request.rules, {
        ...(request.era === undefined ? {} : { era: request.era }),
        ...(request.avoidArtistKeys === undefined ? {} : { avoidArtistKeys: request.avoidArtistKeys }),
        ...(request.queuedArtistKeys === undefined ? {} : { queuedArtistKeys: request.queuedArtistKeys }),
        ...(request.seedArtistKey === undefined ? {} : { seedArtistKey: request.seedArtistKey }),
        ...(request.broadcast === undefined ? {} : { broadcast: request.broadcast }),
        ...(request.mix === undefined ? {} : { mix: request.mix }),
        // What the cooldown gives way to: the batch this was asked for, not the oversample. See
        // `applyRulesHoldingQueue` and `holdArtistCooldown`.
        want: request.count,
    });

    return {
        // Back down to what was asked for. The oversample is headroom against what the rules and
        // the resolver discard, not a licence to hand back half an hour more programming than the
        // station wanted.
        tracks: resolved.slice(0, request.count),
        named: picks.length,
        resolved: resolved.length,
    };
};

/**
 * The songs a running order holds, as keys the generator can avoid choosing again.
 *
 * Records only. The order's segments are not songs and have no artists, so feeding their labels
 * into the key space would have the generator avoiding a track it has never chosen.
 *
 * What the two callers mean by it differs, and both are right. A refill is saying "not these
 * again, they are already queued"; a replan is saying "not these again, I have just thrown them
 * out" — and that second one is what makes a replan produce a different hour rather than a
 * reshuffle with extra steps, since `play_history` only knows what actually aired.
 */
export const songKeysOf = (items: readonly StationLineupItem[]): Set<string> =>
    // `artist` and not `artists`: the same key `play_history` is written from, and the same one
    // `PickResolver` judges a pick by. These three have to agree byte for byte or the avoid list
    // silently stops matching anything credited to more than one act.
    new Set(items.filter(isTrackItem).map(item => songKey(item.track.title, [item.track.artist])));

/**
 * The artists a window of the running order holds, as keys a refill can be told not to open with.
 *
 * `artist`, the lead credit, for the same reason {@link songKeysOf} reads it rather than `artists`:
 * it is the key a cooldown, a cap and `play_history` all agree on. Callers pass a WINDOW here rather
 * than the whole order — see {@link PlanRequest.avoidArtistKeys} for why the whole order is the
 * wrong scope for an artist exclusion.
 *
 * Each lead's `spacingKeys`, so a joined credit ("Yusuf / Cat Stevens") holds the acts inside it as
 * well; the rules ask the set through `isArtistHeld`.
 */
export const artistKeysOf = (items: readonly StationLineupItem[]): Set<string> =>
    new Set(items.filter(isTrackItem).flatMap(item => spacingKeys(item.track.artist)));

/**
 * The artists queued to start inside the cooldown of where the next batch begins.
 *
 * `items` is what is still to come and will stay in the order, in airing order: `upcoming()` for a
 * refill, the handed records for a replan. Each item's start is estimated with `estimateStartOffsets`,
 * and an artist counts when the batch would begin less than the cooldown after one of their records
 * starts: start to start, which is how `play_history` measures the same rule against what aired.
 *
 * Measured back from the batch's own start, so how long is left of the record playing now cancels
 * out and nothing here needs to ask the player. An unmeasured record counts as an average one; a
 * segment counts as nothing, which errs toward holding an artist a few seconds longer than needed.
 *
 * Empty when the cooldown is off, which is what keeps `0` meaning exactly what it did.
 */
export const artistsQueuedWithin = (items: readonly StationLineupItem[], cooldownMinutes: number): Set<string> => {
    const cooldownMs = cooldownMinutes * 60_000;
    if (!(cooldownMs > 0)) return new Set();

    const offsets = estimateStartOffsets(items);
    const batchStartsAt = offsets[items.length]!;
    const queued = new Set<string>();
    items.forEach((item, index) => {
        if (isTrackItem(item) && batchStartsAt - offsets[index]! < cooldownMs) for (const key of spacingKeys(item.track.artist)) queued.add(key);
    });
    return queued;
};
