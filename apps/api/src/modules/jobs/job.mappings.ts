import { JobNames } from '#src/modules/shared/job.names.js';
import { Constructor } from 'injectkit';
import { Duration } from 'luxon';
import { Job } from '@maroonedsoftware/jobbroker';
import type { PgBossJobRegistration } from '@maroonedsoftware/jobbroker/pgboss';
import { CatalogPlaceholderJob } from '#modules/catalog/ingest/catalog.placeholder.job.js';
import { CatalogSyncJob } from '#modules/catalog/ingest/catalog.sync.job.js';
import { PlaylistFillJob } from '#modules/playlists/playlist.fill.job.js';
import { EnrichmentJob } from '#modules/enrichment/enrichment.job.js';
import { LyricsJob } from '#modules/lyrics/lyrics.job.js';
import { LyricMoodsJob } from '#modules/lyrics/lyric.moods.job.js';
import { ArtistGenreJob } from '#modules/director/artist.genre.job.js';
import { SimilarityFillJob } from '#modules/similarity/similarity.fill.job.js';
import { MixJudgeJob } from '#modules/director/mix.judge.job.js';
import { LyricSubjectsJob } from '#modules/lyrics/lyric.subjects.job.js';
import { FactExtractionJob } from '#modules/enrichment/fact.extraction.job.js';
import { ArtCacheJob } from '#modules/art/art.cache.job.js';
import { AnalysisJob } from '#modules/analysis/analysis.job.js';
import { AnalyseTrackJob } from '#modules/analysis/analyse.track.job.js';
import { CacheTrackJob } from '#modules/playout/audio/cache.track.job.js';
import { ReportPlaybackJob } from '#modules/playout/providers/report.playback.job.js';
import { FETCH_PER_PASS } from '#modules/playout/audio/track.cache.planner.js';
import { AirChartJob } from '#modules/director/air.chart.job.js';
import { ExtendLineupJob } from '#modules/director/extend.lineup.job.js';
import { ReplanLineupJob } from '#modules/director/replan.lineup.job.js';
import { PLANNING_TIME_LIMIT_MS } from '#modules/director/plan.records.js';
import { MixInSimilarJob } from '#modules/director/mix.in.similar.job.js';
import { FollowRequestJob } from '#modules/director/follow.request.job.js';
import { ProduceProductionJob } from '#modules/productions/produce.production.job.js';
import { StitchProductionJob } from '#modules/productions/stitch.production.job.js';
import { ScheduleTickJob } from '#modules/schedule/schedule.tick.job.js';
import { PrepareSlotJob } from '#modules/schedule/prepare.slot.job.js';
import { WriteBreakJob } from '#modules/director/write.break.job.js';
import { RenderSegmentJob } from '#modules/render/render.segment.job.js';
import { PruneScriptHistoryJob } from '#modules/render/prune.script.history.job.js';
import { PruneShareCopiesJob } from '#modules/render/prune.share.copies.job.js';
import { PruneArchiveJob } from '#modules/stream/prune.archive.job.js';
import { PersonaAuditionJob } from '#modules/personas/persona.audition.job.js';
import { PersonaDistilJob } from '#modules/personas/persona.distil.job.js';
import { PersonaStoryPassJob } from '#modules/personas/persona.story.pass.job.js';
import { PruneActivityJob } from '#modules/activity/prune.activity.job.js';
import { PruneMetricsJob } from '#modules/metrics/prune.metrics.job.js';
import { RollupMetricsJob } from '#modules/metrics/rollup.metrics.job.js';
import { ExpireOAuthClientsJob } from '#modules/oauth/expire.oauth.clients.job.js';
import { CheckReleasesJob } from '#modules/station/check.releases.job.js';
import { SweepTrackCacheJob } from '#modules/playout/audio/sweep.track.cache.job.js';
import { SweepOrphansJob } from '#modules/storage/sweep.orphans.job.js';
import { ScrobbleFlushJob } from '#modules/scrobble/scrobble.flush.job.js';
import { MessagingAnnounceJob } from '#modules/messaging/messaging.announce.job.js';
import { EventsDeliverJob } from '#modules/events/events.deliver.job.js';
import { DELIVER_RETRY_LIMIT } from '#modules/events/event.deliverer.js';
import { RequestsTickJob } from '#modules/requests/requests.tick.job.js';
import { RefreshNarrationsJob } from '#modules/narrations/refresh.narrations.job.js';
import { RenderPieceJob } from '#modules/narrations/render.piece.job.js';
import { RefreshPodcastsJob } from '#modules/podcasts/refresh.podcasts.job.js';
import { FetchEpisodeJob } from '#modules/podcasts/fetch.episode.job.js';

/**
 * What a job name maps to. The bare constructor is the short form for an
 * on-demand job with no policy; the object form is what anything real needs,
 * because a cron schedule and a retry/dead-letter policy are declared where the
 * job is mapped rather than per `send` (see {@link PgBossJobRegistration}).
 */
export type JobMapping = Constructor<Job> | PgBossJobRegistration;

/** The job class behind a mapping, in either form. */
export const jobClassOf = (mapping: JobMapping): Constructor<Job> => (typeof mapping === 'function' ? mapping : mapping.job) as Constructor<Job>;

/**
 * How long a job that plans records through `planRecords` may run: the refill, the replan and the
 * prepare-ahead. The figure and why it is twelve minutes live on {@link PLANNING_TIME_LIMIT_MS}, which
 * the director's refill guard reads too.
 *
 * The refill's was three minutes, chosen when a run was "a sample, two history reads and one write"
 * and never raised when the model became the generator. On 2026-10-10 a brief-only show opened empty,
 * its refill's first attempt finished planning 178 seconds in, pg-boss aborted it at 180 while it was
 * still resolving, and the retry spent its whole budget too: fifteen records taken into the catalog
 * and none put on air, with the station silent behind it.
 *
 * pg-boss aborts the handler's signal at this point and fails the job, which every planning job
 * reads as "throw the plan away". So a ceiling below the work does not bound the work: it discards it.
 */
const PLANNING_EXPIRES_IN = Duration.fromMillis(PLANNING_TIME_LIMIT_MS);

export const JobMappings: Record<JobNames, JobMapping> = {
    // Hourly. A provider's library changes on human timescales, and the walk
    // costs one rate-limited request per 50 items, so there is nothing to gain
    // from asking more often and a rate-limit ban to lose.
    //
    // The policy is sized for the failure this actually has: a flaky upstream.
    // Two retries with backoff outlast a blip; beyond that the next hourly run
    // is the retry, so nothing is lost by giving up and letting the dead-letter
    // queue keep the evidence. `expiresIn` is the ceiling on one walk, generous
    // enough for a large library and short enough that a wedged run is
    // reclaimed rather than blocking the queue until someone notices.
    //
    // Four minutes past rather than on the hour. The hour is when a show changes and the
    // director builds a new order, which wants the provider for itself; a full library walk
    // landing on the same minute is what makes a slow server time out. Anywhere in the hour
    // satisfies `scheduledSyncIsDue`, which judges by the hour rather than the minute.
    'catalog.sync': {
        job: CatalogSyncJob,
        cron: '4 * * * *',
        policy: {
            retryLimit: 2,
            retryDelay: Duration.fromObject({ minutes: 1 }),
            retryBackoff: true,
            expiresIn: Duration.fromObject({ minutes: 30 }),
            deadLetter: 'catalog.sync.dead',
        },
    },

    // No cron: the sync sends this when it has actually grown the library, which
    // is the only event that can change any of these answers. A schedule would
    // re-read the same rows to the same conclusion all day.
    //
    // No dead-letter queue either, for the same reason. A batch that fails is
    // simply retried by the next sync that adds anything, and the rows it would
    // have resolved are still sitting there unresolved — the work is its own
    // record, so there is nothing a dead-letter row would preserve.
    'catalog.resolve_placeholders': {
        job: CatalogPlaceholderJob,
        policy: { retryLimit: 2, expiresIn: Duration.fromObject({ minutes: 10 }) },
    },

    // No cron: sent after an import that left placeholders, and when an operator asks. One retry,
    // because a run that failed outright is almost always a database blip, and anything a provider
    // refused is a miss the operator can ask about again rather than something to hammer.
    'playlists.fill': {
        job: PlaylistFillJob,
        policy: { retryLimit: 1, retryDelay: Duration.fromObject({ minutes: 1 }), expiresIn: Duration.fromObject({ minutes: 30 }) },
    },

    // Every quarter hour, and also sent by the sync whenever it added tracks, so
    // a new arrival is described in minutes rather than waiting for a slow
    // sweep. Throughput comes from the batch filling the interval rather than
    // from running more often: an enrichment source paced at a request per
    // second cannot be hurried, and a second run inside the same window would
    // only queue behind the first on the same limiter.
    //
    // One run walks tracks, then artists, then albums, because the later passes
    // match on ids the track pass promotes.
    //
    // One retry, no dead-letter queue. A track that failed still has no fresh
    // enrichment row, so it is still outstanding and the next pass picks it up —
    // the work is its own record, and there is nothing a dead-letter row would
    // preserve. `expiresIn` sits above a full run and below the interval, so a
    // wedged run is reclaimed before the next one starts: the walk stops asking
    // for work at `RUN_BUDGET_MS` (11 minutes) and can overshoot by at most the
    // batch call already in flight, so thirteen clears it either way.
    //
    // Two minutes past each quarter, so neither the hour's changeover nor the art pass below
    // starts on the same minute.
    'catalog.enrich': {
        job: EnrichmentJob,
        cron: '2-59/15 * * * *',
        policy: { retryLimit: 1, expiresIn: Duration.fromObject({ minutes: 13 }) },
    },

    // Every quarter hour, offset from the walk above so it reads what that one
    // has just stored rather than racing it. The offset is the only relationship
    // between them: a document read a quarter of an hour late costs nothing,
    // because nothing is waiting on a fact.
    //
    // Its queue is documents with no extraction row, which is why it needs no
    // trigger from the walk the way `catalog.cache_art` does — an article that
    // arrived a minute ago is simply outstanding, exactly like one that arrived
    // last week.
    //
    // One retry, no dead-letter queue, for the reason every walk here gives: a
    // document that failed keeps no mark, so it is still outstanding and the
    // next pass picks it up. `expiresIn` sits above a full run
    // (`RUN_BUDGET_MS`, 4 minutes) and below the interval, so a wedged run is
    // reclaimed before the next one starts.
    'catalog.extract_facts': {
        job: FactExtractionJob,
        cron: '7-59/15 * * * *',
        policy: { retryLimit: 1, expiresIn: Duration.fromObject({ minutes: 6 }) },
    },

    // Every quarter hour, and off both the hour and the two walks above (`:00` and `:07`), so three
    // paced walks never start on the same minute. It asks nothing while `lyrics.fetch` is off, which
    // is the default, so on most stations a run is one settings read. One retry and no dead-letter
    // queue, on the enrichment walk's reason: a record not reached is simply still outstanding.
    'catalog.fetch_lyrics': {
        job: LyricsJob,
        cron: '11-59/15 * * * *',
        policy: { retryLimit: 1, expiresIn: Duration.fromObject({ minutes: 13 }) },
    },

    // Every quarter hour, off the minutes the three walks above start on. It asks nothing while
    // `lyrics.moods` is off, and when it is on it holds the model only at the lowest priority, so a
    // break or a refill always gets in first and a pass that cannot get in simply stops.
    'catalog.label_moods': {
        job: LyricMoodsJob,
        cron: '13-59/15 * * * *',
        policy: { retryLimit: 1, expiresIn: Duration.fromObject({ minutes: 13 }) },
    },

    // The genre walk for a show's mix flow, on the mood walk's terms and off its minutes. Asks nothing
    // while `mixFlow.artistGenres` is off.
    'catalog.name_artist_genres': {
        job: ArtistGenreJob,
        cron: '8-59/15 * * * *',
        policy: { retryLimit: 1, expiresIn: Duration.fromObject({ minutes: 13 }) },
    },

    // The library's similarity fill: asks once who resembles each library artist the store has never
    // asked about, so what a source said survives it ceasing to answer. Idle (one query) once the
    // library is filled. The enrichment walk's budget and policy, on its own minutes.
    'similarity.fill_library': {
        job: SimilarityFillJob,
        cron: '6-59/15 * * * *',
        policy: { retryLimit: 1, expiresIn: Duration.fromObject({ minutes: 13 }) },
    },

    // A show's judge split: answers what the picker left pending. Every five minutes, since a record
    // waits a refill for its answer; with nothing pending it is one query.
    'catalog.judge_mix': {
        job: MixJudgeJob,
        cron: '2-59/5 * * * *',
        policy: { retryLimit: 1, expiresIn: Duration.fromObject({ minutes: 5 }) },
    },

    // The mood walk's twin, a few minutes behind it so the two do not queue on the model together.
    'catalog.label_subjects': {
        job: LyricSubjectsJob,
        cron: '4-59/15 * * * *',
        policy: { retryLimit: 1, expiresIn: Duration.fromObject({ minutes: 13 }) },
    },

    // Every ten minutes, and also sent by the sync whenever it added tracks, so a new arrival's
    // cover is local rather than hotlinked within minutes. Its queue is the catalog's own
    // `image_url` columns, so it picks up art from ingest and from the enrichment walk alike
    // without either of them knowing it exists.
    //
    // One retry, no dead-letter queue, for the reason the enrichment pass gives: a URL that failed
    // still has no bytes, so it is still outstanding and the next pass picks it up under its own
    // backoff. The work is its own record. `expiresIn` sits above a full batch of timeouts and
    // below the interval, so a wedged run is reclaimed before the next one starts.
    //
    // Five past each ten minutes, off the hour for the reason the sync gives.
    'catalog.cache_art': {
        job: ArtCacheJob,
        cron: '5-59/10 * * * *',
        policy: { retryLimit: 1, expiresIn: Duration.fromObject({ minutes: 5 }) },
    },

    // Hourly, at most fifteen downloads a run, and a pause between tracks. All three
    // are the same precaution rather than three separate ones.
    //
    // **Measuring a track the station does not hold is a full audio download through
    // the provider credential the station plays on.** At */30 with a batch of 50 that
    // is a hundred full tracks an hour of background traffic against a station
    // playing about fifteen, which is six times the foreground load for work nobody
    // is waiting on. A track whose copy is already here costs only decode time, so a
    // run looks much further into the queue than it downloads.
    //
    // So the schedule is not tuned for throughput here, unlike every other walk in
    // this file. It is tuned to stay underneath whatever headroom the station is
    // not using. A library gets measured over days, which is the right trade: an
    // unmeasured track plays perfectly well, and a station that cannot fetch audio
    // plays nothing at all. Raising any of the three without knowing the provider's
    // limits is how this regresses. See `PROVIDER_BATCH_SIZE` and `SCAN_BATCH_SIZE`
    // in `analysis.job.ts` for both numbers, and for what the download ceiling was
    // mistakenly blamed for, so nobody re-investigates it.
    //
    // Deliberately NOT sent by the catalog sync the way enrichment is. A newly
    // arrived track wants describing within minutes because the station may talk
    // about it tonight; it does not want measuring within minutes, because an
    // unmeasured track plays perfectly well and a sync that added two thousand
    // tracks would otherwise queue two thousand decodes at once.
    //
    // One retry, no dead-letter queue, for the reason the enrichment pass gives: a
    // track that failed carries its own `failed_at`, so it is excluded for a day
    // and then rejoins the queue on its own. The work is its own record.
    // `expiresIn` sits above a full run and below the interval, so a wedged run is
    // reclaimed before the next one starts.
    'catalog.analyze': {
        job: AnalysisJob,
        cron: '7 * * * *',
        policy: { retryLimit: 1, expiresIn: Duration.fromObject({ minutes: 50 }) },
    },

    // No cron: `playout.cache_track` sends this once it has a record's audio in hand, so a record
    // fetched ahead of its slot is measured in minutes rather than by the hourly walk above, which can
    // land after it aired. The walk stays as the backfill for everything this does not reach.
    //
    // NOT the catalog sync's arrival, for the reason the walk gives above: a sync can add thousands
    // of tracks, and this is sent for the few an hour the station is about to play.
    //
    // ONE worker, the default, so no worker policy, and that is what collapses a duplicate. Each run first asks whether its track is
    // still due, with the walk's own predicate, so a second job for a record the first has measured
    // finds nothing and stops; two at once would both find it due and decode it twice. It also means
    // this queue adds at most one measurement beside the walk, and `AnalysisSlots` then holds the two
    // together to `analysis.concurrency`.
    //
    // NO retry: the service never throws, a failed measurement is a row with its own retry wait, and
    // the walk is the retry. `expiresIn` covers waiting out one of the walk's measurements for a slot
    // and then making one of its own, each bounded by `ANALYZE_INVOKE_TIMEOUT_MS`.
    'catalog.analyze_track': {
        job: AnalyseTrackJob,
        policy: { retryLimit: 0, expiresIn: Duration.fromObject({ minutes: 15 }) },
    },

    // No cron: a record is worth a local copy because the station played it, so the
    // resolver sends this on a miss and there is nothing to find by walking. A
    // schedule would download the parts of the catalogue that never air, which is
    // the fill shape that was deliberately not chosen.
    //
    // ONE retry, and it is nearly free: the job does not rethrow, so the retry is
    // only ever spent on a fault outside the fetch itself, and the real retry is the
    // next play of the same record. No dead-letter queue for the same reason — the
    // row carries `last_error` and `next_attempt_at`, so the work is its own record.
    //
    // `expiresIn` sits above the fetch timeout plus the claim it holds, so a wedged
    // run is reclaimed rather than blocking the queue, and well below anything an
    // operator would call stuck.
    //
    // The ONE worker policy in this file, and it is a correction rather than a tuning. The ripener
    // sends `FETCH_PER_PASS` records per pass and has always described that as two downloads at a
    // time; a queue consumes one job at a time unless told otherwise, so the second fetch actually
    // began when the first one ended and a cold running order filled at half the intended rate —
    // which is the thing the constant was raised from one to escape. Matching the two numbers is
    // what makes the comment true, and reading the constant rather than restating it is what keeps
    // them from drifting apart again.
    //
    // It is safe to widen exactly here and nowhere else in this file. `TrackAudioService`
    // de-duplicates by source id in memory, so a wider queue cannot start a second download of the
    // same record, and the ceiling stays the ripener's own per-pass cap rather than becoming a new
    // one. The queues either side of it are the opposite case: `render.segment` and
    // `director.write_break` serialize on `SpeechGate` and `LlmGate`, so a second worker there would
    // hold a claimed job against its `expiresIn` while waiting for a resource it cannot have.
    'playout.cache_track': {
        job: CacheTrackJob,
        policy: { retryLimit: 1, expiresIn: Duration.fromObject({ minutes: 15 }) },
        worker: { concurrency: FETCH_PER_PASS },
    },

    // The other end of the job above: what the station keeps, bounded. Every fifteen
    // minutes, on a minute nothing else uses, because the cache grows only when a
    // record is fetched — a few an hour on an airing station — so this bounds the
    // overshoot at a few records' worth of bytes. Rarer lets a discovery burst run
    // away between passes; denser polls a number that has usually not moved.
    //
    // A CRON here is not the "evicting on a schedule" that [track-cache-eviction](https://github.com/robert-dean/deadair/discussions/46)
    // refuses. That argues against evicting on AGE. The cap is the trigger and age is
    // only the order, so an under-cap run reads one aggregate and stops, and a station
    // with no cap set does not get that far.
    //
    // NO retry, like the two prune jobs below and for the same reason: a sweep that
    // did not run leaves a cache that will be swept in fifteen minutes and nothing is
    // waiting on it, so the cron IS the retry. `expiresIn` sits above a full run —
    // several rounds of a batched delete plus the unlinks — and below the interval.
    'playout.sweep_track_cache': {
        job: SweepTrackCacheJob,
        cron: '3-59/15 * * * *',
        policy: { retryLimit: 0, expiresIn: Duration.fromObject({ minutes: 10 }) },
    },

    // Telling a provider that one of its copies aired or came off, off the rundown's aired edge. Twice,
    // a few seconds apart and backing off, because the plugin rethrows only what it calls retryable
    // and a report is worth something only while it is still roughly true. A minute covers one
    // request to somebody else's API.
    'playout.report_playback': {
        job: ReportPlaybackJob,
        policy: {
            retryLimit: 2,
            retryDelay: Duration.fromObject({ seconds: 10 }),
            retryBackoff: true,
            expiresIn: Duration.fromObject({ minutes: 1 }),
        },
    },

    // No cron: the director sends this when a lineup it is airing runs short, which
    // is the only event that means anything here. A schedule would top up lineups
    // nobody is listening to and leave the one on air to the same trigger anyway.
    //
    // NO retry and no dead-letter queue. A lineup that failed to grow is still short, and the
    // director asks again once its own guard runs out, ticking for it when the order is empty and
    // nothing else would. That ask IS the retry, and a second one here would be two refills planning
    // the same hour: pg-boss starts its retry the moment it gives up on a run, while the run it gave
    // up on is still holding the model. `expiresIn` is {@link PLANNING_EXPIRES_IN}, which is where
    // the reason it is not short lives, and `EXTEND_GUARD_MS` is held above it.
    'director.extend_lineup': {
        job: ExtendLineupJob,
        policy: { retryLimit: 0, expiresIn: PLANNING_EXPIRES_IN },
    },

    // No cron, for the reason the replan gives: this is an operator choosing a document to air.
    //
    // NO retry, which is where it parts company with the other two. They are additive or replace a
    // tail; this ends the broadcast that is on and starts another, so a second attempt minutes later
    // would change a station the operator has since put somewhere else on the strength of a press
    // they have forgotten making. A chart that failed to air is a button to press again.
    //
    // `expiresIn` is the longest here and has to be: a chart is up to `MAX_CHART_ENTRIES` records
    // and the operator's path now asks for a lookup PER entry, each a search across every searchable
    // provider, with an ingest behind every hit.
    'director.air_chart': {
        job: AirChartJob,
        policy: { retryLimit: 0, expiresIn: Duration.fromObject({ minutes: 15 }) },
    },

    // No cron, and there could not be one: this is an operator saying they do not like what is
    // coming. Nothing about a running order makes a replan due.
    //
    // One retry, like the refill, and it is genuinely safe to take: the job changes nothing until
    // it posts, so an attempt that failed left the old tail exactly where it was. `expiresIn` is
    // the refill's, because both wait on a model before they do anything, and a run reclaimed
    // halfway is a run whose generation is thrown away.
    'director.replan_lineup': {
        job: ReplanLineupJob,
        policy: { retryLimit: 1, expiresIn: PLANNING_EXPIRES_IN },
    },

    // No cron: the director sends this once, when a playlist goes on air asking for its neighbours
    // to be mixed in. There is nothing about a running order that makes a mix due later.
    //
    // NO retry. The work is additive and not idempotent: an attempt that failed after posting would
    // be retried into a second set of records among the first. A mix that did not happen leaves the
    // playlist playing exactly as the operator chose it, which is a fine thing to fall back to.
    // `expiresIn` is the replan's, because a run is one similarity walk and one lookup per anchor.
    'director.mix_in_similar': {
        job: MixInSimilarJob,
        policy: { retryLimit: 0, expiresIn: Duration.fromObject({ minutes: 10 }) },
    },

    // No cron: the request desk sends this once, when a request on a request show is placed in the
    // order. NO retry, for the mix's reason: the swap is not idempotent once posted, and a request
    // that nothing followed is still a request that aired, in front of the catalog the station had
    // planned anyway. One walk and one resolve, so the mix's `expiresIn`.
    'director.follow_request': {
        job: FollowRequestJob,
        policy: { retryLimit: 0, expiresIn: Duration.fromObject({ minutes: 10 }) },
    },

    // No cron: a break is written because the planner put one in a running order, and there is
    // nothing to find by walking. A segment left script-less by a run that never happened is
    // skipped by the director like any other segment that is not ready.
    //
    // One retry. The usual failure is a writer with nothing to say, which the job records on the row
    // rather than throwing, so the retry is only ever spent on a fault outside the writing itself.
    // `expiresIn` is short today, because the deterministic writer is a string built in memory, and
    // it is the one number here that a model binding will have to raise.
    'director.write_break': {
        job: WriteBreakJob,
        policy: { retryLimit: 1, expiresIn: Duration.fromObject({ minutes: 3 }) },
    },

    // No cron: a pass runs because the pass before it finished, or because something commissioned a
    // production. Walking the table on a timer would re-attempt every production whose model is down
    // on every tick.
    //
    // NO retry, which is the one policy here that differs from its neighbours, and the row is why: a
    // pass that threw has already recorded the reason on the production and moved it to `failed`, so
    // a retry finds a settled row, claims nothing and does nothing. Worse, a pass that got half way
    // through drafting and then threw would, on a retry, re-claim and write its beats a second time.
    // Resuming is a decision an operator makes against a row they can see, not something a broker
    // does silently.
    //
    // `expiresIn` covers the longest pass: drafting is one model call per beat, sequentially, on a
    // host that is slow by design. Generous rather than tight, because the cost of a run being
    // reclaimed underneath a production that was nearly finished is the whole production.
    'director.produce': {
        job: ProduceProductionJob,
        policy: { retryLimit: 0, expiresIn: Duration.fromObject({ hours: 2 }) },
    },

    // No cron: a production is joined because the director noticed its last beat was spoken, and
    // walking the table on a timer would re-attempt a join whose analyzer is down on every tick.
    //
    // NO retry, for `director.produce`'s reason one entry up: the row is the checkpoint. A run that
    // failed has already left the production `ready` with no joined row, which is the state that
    // airs it as beats — so a retry would find nothing in `stitching` to claim and do nothing.
    // `expiresIn` sits above a decode of every beat of a feature-length programme, and well below
    // anything an operator would call stuck.
    'render.stitch_production': {
        job: StitchProductionJob,
        policy: { retryLimit: 0, expiresIn: Duration.fromObject({ minutes: 15 }) },
    },

    // EVERY MINUTE, and it must not be made coarser. A station zone can sit at a :30 or :45 offset
    // from this host's, so an hourly tick would land in the middle of every slot on the station's
    // clock rather than at its edges. A minute covers every minute of both clocks.
    //
    // Cheap enough to run that often: one small query and, on all but a handful of runs a day, a
    // comparison of two ids that matches and returns. The changeover itself is the only run that
    // reads a playlist.
    //
    // NO retry, and nothing is lost by that. The resolver is a pure function of the instant, so the
    // run a minute later asks the same question and acts on the same answer — the cron IS the retry,
    // and a retry a few seconds behind a failed changeover would only race the next tick. `expiresIn`
    // sits above a slow provider read, because a wedged run holding the queue is worse than a slot
    // that arrives late.
    'schedule.tick': {
        job: ScheduleTickJob,
        cron: '* * * * *',
        policy: { retryLimit: 0, expiresIn: Duration.fromObject({ minutes: 5 }) },
    },

    // No cron: the tick sends this when a show that is only a brief is about to start.
    //
    // NO retry, for the tick's own reason: the tick sends it again every minute until a set is
    // there, so the cron behind the tick IS the retry. One worker, the default, and that is what
    // makes those repeat sends cheap: a run queued behind the one that prepared the set finds it and
    // returns. `expiresIn` is the refill's, since this is the refill's own `planRecords` call.
    'schedule.prepare_slot': {
        job: PrepareSlotJob,
        policy: { retryLimit: 0, expiresIn: PLANNING_EXPIRES_IN },
    },

    // No cron: a segment is rendered because something planned one, and walking
    // the table on a timer would re-attempt every segment whose engine is down
    // on every tick.
    //
    // One retry, because the usual failure is a TTS server that is not there and
    // the second attempt will find it just as absent — but the job does not
    // rethrow, so that retry is only ever spent on a fault outside the render
    // itself. `expiresIn` sits above a slow synthesis on CPU plus the draining
    // that follows it, and well below anything an operator would call stuck.
    'render.segment': {
        job: RenderSegmentJob,
        policy: { retryLimit: 1, expiresIn: Duration.fromObject({ minutes: 10 }) },
    },

    // Nightly, in the small hours, because it is housekeeping over a table nothing reads to make a
    // decision. It is one delete against an indexed timestamp, so the hour is chosen to stay out of
    // the way rather than because the work is heavy.
    //
    // Nightly, and BEFORE the script-history sweep below, which is the one thing about this
    // schedule that is not a preference: 03:41 reads the material that 04:23 deletes, and a station
    // with a short `render.scriptHistoryDays` would otherwise find the window already thrown away.
    // Forty minutes of headroom because a full roster against one self-hosted model slot is minutes
    // rather than seconds — see `RUN_BUDGET_MS`, which is ten of them.
    //
    // The same run rests the notes the operator's ratings say are not landing
    // (`PersonaNoteDecayService`, `personas.noteDecay`), first and whether or not the distil pass is
    // on, for the same ordering reason: the ratings it reads are swept with their attempts at 04:23.
    //
    // Nightly rather than hourly because what it is looking for is a HABIT: a character develops
    // over days, and a pass every hour would read four breaks at a time and see nothing in them.
    // `MIN_SCRIPTS` is the same argument stated as a floor.
    //
    // One retry. Unlike the sweeps below, a run that failed left its watermarks where they were and
    // has real work outstanding — but only one, because the next night is never far away and the
    // usual reason this fails is the model host being down, which a retry ten minutes later does not
    // fix. `expiresIn` sits above a full run and well below the interval.
    'personas.distil_notes': {
        job: PersonaDistilJob,
        cron: '41 3 * * *',
        policy: { retryLimit: 1, expiresIn: Duration.fromObject({ minutes: 15 }) },
    },

    // Nightly, half an hour after the notebook pass, and the gap is the whole of the schedule: both
    // want the one model slot for minutes at a time, and two passes queued against `LlmGate` at the
    // same minute means the second one spends its `maxWaitMs` waiting and writes nothing.
    //
    // It runs SECOND on purpose. The notebook pass has a deadline — it reads scripts that
    // `render.prune_script_history` deletes at 04:23 — and this one has none at all: what it reads
    // is the station's own library, which is still there tomorrow.
    //
    // One retry, on the distil pass's argument: a failed run has real work outstanding, and the
    // usual reason it failed is the model host being down, which a retry ten minutes later does not
    // fix.
    'personas.write_stories': {
        job: PersonaStoryPassJob,
        cron: '11 4 * * *',
        policy: { retryLimit: 1, expiresIn: Duration.fromObject({ minutes: 15 }) },
    },

    // No cron: an operator asks for an audition, and each transition sends the next. The chain IS
    // the schedule, which is what keeps the station's one model slot free between transitions
    // instead of held for a whole run.
    //
    // NO retry, unlike the two passes above, and for the opposite reason to the sweeps below: a
    // retry here would be a second generation spent on a transition whose row may already hold one.
    // The claim makes a redelivery free rather than harmful, but a RETRY is delivery after a
    // failure, and the failure this actually has is the model host being down — which is the state
    // the run should be reporting to the operator watching it, not silently paying for twice.
    // `expiresIn` sits above one transition's whole wait plus its generation (`patienceFor`'s
    // 30-second default queue, then `BUDGET_MS`) and well below a run.
    'personas.audition': {
        job: PersonaAuditionJob,
        policy: { retryLimit: 0, expiresIn: Duration.fromObject({ minutes: 5 }) },
    },

    // NO retry, unlike everything else here, and the reason is which way the failure falls: a sweep
    // that did not run leaves rows that will be swept tomorrow, and the only thing a retry can buy
    // is a second chance to delete something. Nothing is waiting on it and nothing degrades without
    // it, so the cron IS the retry.
    //
    // Note the pass above reads what this deletes, and runs first. That ordering is load-bearing.
    'render.prune_script_history': {
        job: PruneScriptHistoryJob,
        cron: '23 4 * * *',
        policy: { retryLimit: 0, expiresIn: Duration.fromObject({ minutes: 10 }) },
    },

    // The same sweep over a different table, and everything above about the retry applies
    // unchanged. Half an hour later rather than at the same minute: the two are independent, and
    // two deletes racing each other at 04:23 for no reason is the kind of thing that is only ever
    // noticed as a mysterious spike.
    // Nightly and LAST, at 05:17: after both persona passes, after
    // `render.prune_script_history` at 04:23 and after `activity.prune_events` below, so whatever
    // those free is swept the same night rather than sitting for a day. Tidiness rather than a
    // correctness rule — nothing here races anything there.
    //
    // Nightly rather than the quarter-hour the cache sweep runs at, because the two bound different
    // things. That one holds a cache under a CAP and overshoot between passes is its cost. Nothing
    // is bounded here: orphans accrue at a handful a day and each one is already unreachable, so the
    // hour this runs changes nothing anyone can observe but when the disk figure moves.
    //
    // NO retry, like both prune jobs and the cache sweep: a sweep that did not run leaves files that
    // will be swept tomorrow, nothing waits on it, and a retry only ever buys a second chance to
    // delete something. `expiresIn` sits above a full run — three directory walks and the unlinks —
    // and far below the interval.
    'storage.sweep_orphans': {
        job: SweepOrphansJob,
        cron: '17 5 * * *',
        policy: { retryLimit: 0, expiresIn: Duration.fromObject({ minutes: 20 }) },
    },

    // The copies listeners share, removed once nobody has asked for one in `render.shareCopyDays`.
    // Nightly and NO retry on the prune jobs' argument: a copy left until tomorrow costs a few
    // hundred kilobytes, and a retry only buys a second try at deleting something. Its own minute,
    // after the orphan sweep, because the two walk different directories and need not share one.
    'render.prune_share_copies': {
        job: PruneShareCopiesJob,
        cron: '29 5 * * *',
        policy: { retryLimit: 0, expiresIn: Duration.fromObject({ minutes: 10 }) },
    },

    // Recordings that ended more than `stream.archiveDays` ago. Nightly and NO retry on the prune
    // jobs' argument: a recording left until tomorrow costs disk, and a retry only buys a second try
    // at deleting something. Its own minute, after the share copies, for no reason but that.
    'stream.prune_archive': {
        job: PruneArchiveJob,
        cron: '41 5 * * *',
        policy: { retryLimit: 0, expiresIn: Duration.fromObject({ minutes: 10 }) },
    },

    'activity.prune_events': {
        job: PruneActivityJob,
        cron: '53 4 * * *',
        policy: { retryLimit: 0, expiresIn: Duration.fromObject({ minutes: 10 }) },
    },

    // Hourly, at :09, folding the last three complete hours of minute samples into hour rows. Three
    // rather than one because the fold is idempotent and going back is cheap: a minute the flusher
    // wrote after the hour turned is picked up, and an hour missed during a deploy is folded rather
    // than lost when its minutes are swept. NO retry: the next run covers this one's hours anyway.
    'metrics.rollup': {
        job: RollupMetricsJob,
        cron: '9 * * * *',
        policy: { retryLimit: 0, expiresIn: Duration.fromObject({ minutes: 10 }) },
    },

    // Nightly and NO retry, on the prune jobs' argument. Before the activity sweep at 04:53 for no
    // reason but its own minute; the two touch different tables.
    'metrics.prune': {
        job: PruneMetricsJob,
        cron: '47 4 * * *',
        policy: { retryLimit: 0, expiresIn: Duration.fromObject({ minutes: 10 }) },
    },

    // Nightly, and NO retry, like the prune jobs: an app that lapsed today is as harmless deleted
    // tomorrow, and a retry only buys a second try at deleting something. One statement.
    'oauth.expire_clients': {
        job: ExpireOAuthClientsJob,
        cron: '41 4 * * *',
        policy: { retryLimit: 0, expiresIn: Duration.fromObject({ minutes: 5 }) },
    },

    // Hourly, though GitHub is asked at most every six hours: the watch answers a run inside that
    // window from memory. The hour is how soon a switch turned back on, or a check that failed, gets
    // its next chance, and a run that asks nothing costs nothing.
    //
    // NO retry, for the reason the prune jobs give: the next hourly run IS the retry, and the watch
    // swallows every failure anyway, so a job-level retry would never fire.
    'station.check_releases': {
        job: CheckReleasesJob,
        cron: '41 * * * *',
        policy: { retryLimit: 0, expiresIn: Duration.fromObject({ minutes: 2 }) },
    },

    // Every two minutes, which is a latency choice rather than a throughput one: a scrobble is a
    // record of something that already happened, and nobody is waiting on it. Frequent enough that
    // an evening's listening appears on the service while the operator is still listening, rare
    // enough that a station airing fifteen records an hour is not making a request per record.
    //
    // NO retry, like the two prune jobs above and for the same reason read from the other side: a
    // run that failed leaves every row where it was with its own backoff, so the cron IS the retry.
    // A job-level retry would put a second schedule on top of the row-level one and make the
    // backoff mean less than it says.
    //
    // `expiresIn` sits above a full run (`RUN_BUDGET_MS`) plus the batch that could be in flight
    // when it ends, and below the interval, so a wedged run is reclaimed before the next one starts.
    'scrobble.flush': {
        job: ScrobbleFlushJob,
        cron: '*/2 * * * *',
        policy: { retryLimit: 0, expiresIn: Duration.fromObject({ minutes: 5 }) },
    },

    // Every half hour, off the hour so it does not land on the catalog sync. A show publishes daily at
    // most, so a half hour is the most an episode can sit unseen, and the station fetches the audio
    // hours ahead of the slot it airs in, so nothing is waiting on this.
    //
    // No retry: a refresh that failed leaves the episodes it did not reach exactly as unknown as they
    // were, so the next run IS the retry, and the console can ask for one sooner. `expiresIn` sits
    // under the interval so a wedged run is reclaimed before the next starts; a refresh reading a few
    // dozen feeds of a few megabytes each finishes well inside it.
    'podcasts.refresh': {
        job: RefreshPodcastsJob,
        cron: '17,47 * * * *',
        policy: { retryLimit: 0, expiresIn: Duration.fromObject({ minutes: 20 }) },
    },

    // No cron: sent when an episode's audio is wanted, by the scheduler as its slot approaches or by
    // an operator. No retry either: every failure is written on the episode, and whatever asks next is
    // the retry, which the episode's own `fetch_requested_at` keeps from being asked twice at once.
    // `expiresIn` clears the fetch's own deadline (`EPISODE_FETCH_TIMEOUT_MS`, fifteen minutes), so a
    // wedged download is reclaimed rather than holding a worker.
    'podcasts.fetch': {
        job: FetchEpisodeJob,
        policy: { retryLimit: 0, expiresIn: Duration.fromObject({ minutes: 20 }) },
    },

    // `podcasts.refresh`'s terms exactly, on a cron offset from it so the two are not asking every
    // upstream on the list in the same second.
    'narrations.refresh': {
        job: RefreshNarrationsJob,
        cron: '23,53 * * * *',
        policy: { retryLimit: 0, expiresIn: Duration.fromObject({ minutes: 20 }) },
    },

    // No cron: sent when a piece is wanted, by the scheduler as its slot approaches or by an operator.
    // No retry either, on `podcasts.fetch`'s terms: every failure is written on the piece, and
    // whatever asks next is the retry, which the piece's own `render_requested_at` keeps from being
    // asked twice at once. `expiresIn` covers reading the words and planting the beats, which is a
    // plugin fetch and a handful of inserts; the SPEAKING happens in `render.segment` jobs afterwards
    // and is bounded by its own.
    'narrations.render': {
        job: RenderPieceJob,
        policy: { retryLimit: 0, expiresIn: Duration.fromObject({ minutes: 5 }) },
    },

    // No cron: sent once per chat as a record goes to air. Retried by the broker rather than a table,
    // three times from fifteen seconds with backoff, which spends about two minutes: inside most
    // records, and the job drops the announcement itself once its record has finished, so a retry
    // can never post a false "now playing". `expiresIn` is one send with room to spare.
    'messaging.announce': {
        job: MessagingAnnounceJob,
        policy: {
            retryLimit: 3,
            retryDelay: Duration.fromObject({ seconds: 15 }),
            retryBackoff: true,
            expiresIn: Duration.fromObject({ minutes: 1 }),
        },
    },

    // No cron: sent once per event destination as something goes to air. Retried by the broker, as
    // `messaging.announce` is and for its reason, and the job itself drops an event once it has stopped
    // being true, so a retry can never turn a light on for a record that has finished. Only the last
    // attempt at an event counts toward switching a destination off; see `EventDeliverer`.
    'events.deliver': {
        job: EventsDeliverJob,
        policy: {
            retryLimit: DELIVER_RETRY_LIMIT,
            retryDelay: Duration.fromObject({ seconds: 15 }),
            retryBackoff: true,
            expiresIn: Duration.fromObject({ minutes: 1 }),
        },
    },

    // Every minute: a request waiting on a quiet place near the head of the order is waiting on
    // something measured in minutes, and this is its retry. One waiting on its audio is offered again
    // the moment the audio lands (`RequestAudioWatch`), so for that this is the fallback. It is also
    // what lets go of a request that waited too long. No job-level retry, for the prune jobs' reason:
    // the next minute is the retry. `expiresIn` sits under the interval.
    'requests.tick': {
        job: RequestsTickJob,
        cron: '* * * * *',
        policy: { retryLimit: 0, expiresIn: Duration.fromObject({ seconds: 50 }) },
    },
};
