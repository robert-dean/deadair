import { hasMixFlow } from './mix.flow.shape.js';
import { Container, Injectable } from 'injectkit';
import { JobContext } from '@maroonedsoftware/jobbroker';
import { Logger } from '@maroonedsoftware/logger';
import { AppConfig } from '@maroonedsoftware/appconfig';
import { ActivityRecorder } from '#modules/activity/activity.recorder.js';
import { PickResolver } from '#modules/director/pick.resolver.js';
import { DEFAULT_COUNT, planRecords, ranOutOfTime, songKeysOf } from '#modules/director/plan.records.js';
import { resolveRules, stationRules } from '#modules/director/rotation.rules.js';
import { SetGenerator } from '#modules/director/set.generator.js';
import { StationLineupRepository } from '#modules/director/station.lineup.repository.js';
import { PlainJob } from '#modules/jobs/plain.job.js';
import { TrackCachePlanner } from '#modules/playout/audio/track.cache.planner.js';
import type { RundownTrack } from '#modules/playout/rundown.js';
import { errorText } from '#modules/shared/error.text.js';
import { PreparedSetRepository } from './prepared.set.repository.js';
import { ScheduleRepository } from './schedule.repository.js';

/**
 * Optional in the type and required in practice, like every other job payload here: a registration is
 * typed against a payload the broker may deliver as `{}`. The run guards on both.
 */
export interface PrepareSlotPayload {
    slotId?: string;
    /** The date the night being prepared for begins on, `YYYY-MM-DD`, as `ScheduleService.nightOf` answers it. */
    occurrence?: string;
}

/**
 * Choose the first records of a show before it starts.
 *
 * A slot that is only a brief went on air with an empty running order and was silent until a model
 * refill and a download came back: two to three minutes a show on the live station. The tick sends
 * this {@link PREPARE_AHEAD_MS} before such a slot begins, and the changeover airs what it chose.
 * See `PreparedSetRepository`.
 *
 * **It writes nothing that airs.** The set is prepared material: the changeover hands it to
 * `putOnAir`, which posts it to the director like any playlist, and the ordinary refill takes over
 * from there. So the schedule is still a timer rather than an actor, and the director is still the
 * only writer of the running order. The argument in full, with the fixes refused for it, is in
 * `docs/internals/director.md` § "Who owns the running order".
 *
 * The same call `ExtendLineupJob` makes, under the rules the show will air with: the slot's mode
 * resolved against the station's rules, and the slot as its broadcast, so a never-play rule scoped to
 * it holds. A slot's own overrides are all about talk (breaks, call-ins, mixing in, chart positions),
 * so nothing about choosing records is lost by leaving them out.
 *
 * Every way it declines is ordinary, and each one leaves the show to open as it did before this
 * existed: the slot is gone or has a source now, a set is already there, the night has already
 * started, or the mode generates nothing.
 */
@Injectable()
export class PrepareSlotJob extends PlainJob<PrepareSlotPayload> {
    constructor(
        private readonly slots: ScheduleRepository,
        private readonly prepared: PreparedSetRepository,
        // Read for the songs it holds, never written: see `ExtendLineupJob`, which reads it the same way.
        private readonly order: StationLineupRepository,
        private readonly generator: SetGenerator,
        private readonly resolver: PickResolver,
        // For the opening records' audio, which the commit gate waits on: see {@link warm}.
        private readonly cache: TrackCachePlanner,
        private readonly activity: ActivityRecorder,
        private readonly config: AppConfig,
        context: JobContext,
        container: Container,
        logger: Logger,
    ) {
        super(context, container, logger);
    }

    protected async execute(payload?: PrepareSlotPayload, signal?: AbortSignal): Promise<void> {
        // Read against the context's `expiresIn` if the run is stopped: see `ranOutOfTime`.
        const startedAt = Date.now();
        const slotId = payload?.slotId;
        const occurrence = payload?.occurrence;
        if (slotId === undefined || occurrence === undefined) return;

        // Read now rather than carried in the payload, so an edit made since the tick sent this is what
        // the set is chosen against.
        const slot = (await this.slots.list()).find(candidate => candidate.id === slotId);
        if (slot === undefined || slot.off === true || slot.source !== undefined) return;

        // The tick sends this every minute until a set is there, and the queue runs one at a time, so
        // a run behind the one that prepared it finds it here and stops.
        if ((await this.prepared.forNight(slotId, occurrence)) !== undefined) return;

        const lineup = await this.order.load();
        // Too late: the night has started and opened without one. A set saved now would be for a night
        // that is already on air, and nothing would ever read it.
        if (airsNight(lineup, slotId, occurrence)) return;

        const rules = resolveRules(slot.mode, undefined, stationRules(this.config));
        // A setlist or a feature: nothing generates into those, so there is nothing to prepare.
        if (!rules.mayGenerate) return;

        const planned = await planRecords(this.generator, this.resolver, {
            count: DEFAULT_COUNT,
            rules,
            ...(slot.brief ? { brief: slot.brief } : {}),
            ...(slot.era === undefined ? {} : { era: slot.era }),
            ...(slot.moods === undefined ? {} : { mood: slot.moods[0]! }),
            // The opening airs in the first stretch of the slot, so its first energy stage.
            ...(slot.energyStages === undefined ? {} : { energy: slot.energyStages[0]! }),
            ...(slot.festivalId === undefined ? {} : { festivalId: slot.festivalId }),
            ...(slot.artistListIds === undefined ? {} : { artistListIds: slot.artistListIds }),
            // The show's mix flow with nothing counted yet: its opening is its start, in its first hour.
            ...(hasMixFlow(slot.mixFlow)
                ? { mix: { flow: slot.mixFlow, ctx: { hour: Math.floor(slot.startsAtMinutes / 60), showProgress: 0, counted: [] } } }
                : {}),
            broadcast: { mode: slot.mode, slotId },
            // The show has not started, so the broadcast on air is the last one and nothing in it is
            // this show's to seed from. See `SimilarSetGenerator.seeds`.
            ahead: true,
            // Whatever the station is airing now, so the next show does not open on a record the last
            // one is about to play. What has already aired is the repeat window's business.
            avoidSongKeys: songKeysOf(lineup?.all() ?? []),
            // So a run pg-boss has stopped lets go of the model and resolves nothing.
            ...(signal === undefined ? {} : { signal }),
        });
        if (signal?.aborted) {
            // Logged rather than put on the feed, for the reason an empty answer below is: the refill
            // at the boundary says so if the show opens short. But logged, because this return used
            // to be silent, and a show that opened empty gave no hint its opening had been chosen and
            // thrown away. As a fault only when it was one: see `ranOutOfTime`.
            const fields = { slot: slotId, occurrence, named: planned.named };
            if (ranOutOfTime(this.context.expiresIn?.as('milliseconds'), startedAt)) {
                this.logger.warn('schedule: preparing the next show ran past its time limit, so it opens without a prepared set', fields);
            } else {
                this.logger.info('schedule: preparing the next show was stopped by a shutdown', fields);
            }
            return;
        }

        if (planned.tracks.length === 0) {
            // Nothing written, so the show opens and refills as it always did. Logged rather than put on
            // the feed: the refill at the boundary will say so if it comes back empty too.
            this.logger.info('schedule: prepared nothing for the next show', {
                slot: slotId,
                occurrence,
                named: planned.named,
                resolved: planned.resolved,
            });
            return;
        }

        await this.prepared.save(slotId, occurrence, planned.tracks);
        // The audio as well as the choice: the commit gate holds a record until its bytes are here, so a
        // set chosen early whose first record downloads at the boundary is still a silence.
        const fetching = await this.warm(planned.tracks);

        this.logger.info('schedule: prepared the next show', { slot: slotId, occurrence, records: planned.tracks.length, fetching });
        void this.activity.record({
            module: 'director',
            kind: 'schedule.prepared',
            detail: `The station chose the first ${planned.tracks.length} ${planned.tracks.length === 1 ? 'record' : 'records'} of ${named(slot.label)} before it starts.`,
            data: { slot: slotId, occurrence, records: planned.tracks.length },
        });
    }

    /**
     * Ask for the opening records' audio, and answer how many were asked for. Never throws: the set is
     * already saved, and a fetch that could not be asked for now is asked for at the boundary as
     * before.
     */
    private async warm(tracks: readonly RundownTrack[]): Promise<number> {
        try {
            return await this.cache.warm(tracks);
        } catch (error) {
            this.logger.warn(`schedule: could not fetch the opening of the next show ahead of time (${errorText(error)})`);
            return 0;
        }
    }
}

/**
 * How long before a slot starts it is prepared.
 *
 * Long enough for a model refill and a retry with room to spare (a refill takes a minute or two on the
 * live station), and short enough that what the station is airing now is still a fair guide to which
 * songs to keep out of the opening.
 */
export const PREPARE_AHEAD_MS = 10 * 60_000;

/**
 * Whether the order on air is already this night of this slot, so there is nothing left to prepare.
 *
 * Read by the tick before it asks and by the job before it plans, which is why it is one function:
 * the two disagreeing is a run planned for a night that has started.
 *
 * An order stamped with the slot and NO night counts too. That is a person putting the show on air
 * by hand inside its own block, which stamps the slot so the takeover holds to the next boundary
 * but stamps no night, on purpose: the tick reads a missing night as "placed by a person, leave it
 * alone" and never changes it over at the start of the slot's next night. So for as long as that
 * order is on, no night of this slot opens on a prepared set, and preparing one plans an hour
 * nothing will read. On 2026-10-10 a show put back on air by hand was prepared again every minute,
 * each run queueing behind the show's own refill for the model and giving up after a minute.
 */
export const airsNight = (order: { slotId?: string; slotOccurrence?: string } | undefined, slotId: string, occurrence: string): boolean =>
    order?.slotId === slotId && (order.slotOccurrence === undefined || order.slotOccurrence === occurrence);

const named = (label: string): string => (label.trim().length > 0 ? `"${label.trim()}"` : 'the next show');
