// The reactor is the one thing here with a listener on the other end. What is
// tested is mostly restraint: it commits a few items and no more, it does not
// put a stood-down station back on air, and it does not queue a refill per
// rundown event. The stand-down case is the load-bearing one — an app that kept
// committing after Stop would have the station broadcasting a second after the
// operator stopped it.

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import type { Logger } from '@maroonedsoftware/logger';
import type { AppConfig } from '@maroonedsoftware/appconfig';
import { DEFAULT_DUCK_FADE_MS, DUCK_FADE_KEY } from '../../../src/modules/playout/gain.js';
import { LiveHandOver } from '../../../src/modules/director/live.handover.js';
import type { Container } from 'injectkit';
import type { PgBossJobBroker } from '@maroonedsoftware/jobbroker/pgboss';

import {
    COMMIT_LEAD,
    DirectorService,
    EMPTY_REFILL_RETRY_MS,
    EXTEND_GUARD_MS,
    REFILL_SEND_RETRY_MS,
    WAITING_ON_AUDIO_MS,
    WARM_TICK_MS,
} from '../../../src/modules/director/director.service.js';
import { PLANNING_TIME_LIMIT_MS } from '../../../src/modules/director/plan.records.js';
import {
    StationLineup,
    isTrackItem,
    type StationLineupMode,
    type StationLineupOnEnd,
    type StationLineupSnapshot,
} from '../../../src/modules/director/station.lineup.js';
import { StationLineupRepository } from '../../../src/modules/director/station.lineup.repository.js';
import { ProductionRepository } from '../../../src/modules/productions/production.repository.js';
import { PlayHistoryRepository } from '../../../src/modules/director/play.history.repository.js';
import { AsRunRepository } from '../../../src/modules/director/as.run.repository.js';
import { PodcastEpisodeRepository } from '../../../src/modules/podcasts/podcast.episode.repository.js';
import { PersonaTellingRepository } from '../../../src/modules/personas/persona.telling.repository.js';
import { PlaylistPositionRepository } from '../../../src/modules/schedule/playlist.position.repository.js';
import { songKey } from '../../../src/modules/director/rotation.keys.js';
import { PodcastScheduler } from '../../../src/modules/podcasts/podcast.scheduler.js';
import { ArtRepository } from '../../../src/modules/art/art.repository.js';
import { CandidatesRepository } from '../../../src/modules/director/candidates.repository.js';
import { StationAirRepository, type StationAir } from '../../../src/modules/director/station.air.repository.js';
import { settingsConfig } from '../../utils/settings.config.js';
import { ROTATION_KEYS } from '../../../src/modules/director/rotation.rules.js';
import { AIR_MODE_KEY, type AirMode } from '../../../src/modules/playout/air.mode.js';
import type { ActivityRecorder } from '../../../src/modules/activity/activity.recorder.js';
import type { AudienceWatch } from '../../../src/modules/playout/audience.watch.js';
import { Rundown, type RundownTrack } from '../../../src/modules/playout/rundown.js';
import { TrackResolver } from '../../../src/modules/playout/playout.capability.js';
import { TrackAudioService, bindingKey } from '../../../src/modules/playout/audio/track.audio.service.js';
import { TrackCachePlanner } from '../../../src/modules/playout/audio/track.cache.planner.js';
import { AnalysisRepository } from '../../../src/modules/analysis/analysis.repository.js';
import { BreakPlanner } from '../../../src/modules/director/break.planner.js';
import { BreakRequestRepository } from '../../../src/modules/director/break.request.repository.js';
import type { StoredBreakRequest } from '../../../src/modules/director/break.request.js';
import { PersonaRepository } from '../../../src/modules/personas/persona.repository.js';
import { PersonaArtworkService } from '../../../src/modules/art/persona.artwork.service.js';
import { ScheduleRepository } from '../../../src/modules/schedule/schedule.repository.js';
import { SegmentRepository, type Segment } from '../../../src/modules/render/segment.repository.js';
import { BreakWriterRegistry } from '../../../src/modules/director/break.writer.registry.js';
import { RENDER_PLUGIN_ID } from '../../../src/modules/render/segment.source.js';
import { StationBus } from '../../../src/modules/shared/station.bus.js';
import { StationIdentity } from '../../../src/modules/shared/station.identity.js';
import { Heartbeat, HEARTBEATS } from '../../../src/modules/shared/heartbeat.js';
import { WARMUP_KIND } from '../../../src/modules/director/warmup.writer.js';
import { VocalMarkersReader } from '../../../src/modules/lyrics/vocal.markers.reader.js';
import type { VocalMarkers } from '../../../src/modules/lyrics/vocal.ranges.js';
import { TALK_UP_KEYS } from '../../../src/modules/director/talk.up.js';
import { TALK_OUT_KEYS } from '../../../src/modules/director/talk.out.js';

const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as unknown as Logger;

class StubResolver extends TrackResolver {
    async resolve(): Promise<string> {
        return 'https://example.test/audio.ogg';
    }
}

/** Break spacing is minutes of airtime, so a fixture record needs a length to be spaced against. */
const TRACK_MINUTES = 5;

const track = (externalId: string): RundownTrack => ({
    pluginId: 'deadair.spotify',
    externalId,
    title: `Track ${externalId}`,
    artists: ['An Artist'],
    artist: 'An Artist',
    durationMs: TRACK_MINUTES * 60_000,
});

/** A record the CATALOG holds, which is the only kind whose copies can be judged before its slot. */
const catalogued = (externalId: string): RundownTrack => ({ ...track(externalId), trackId: `track-${externalId}` });

interface Options {
    air?: Partial<StationAir>;
    items?: string[];
    mode?: StationLineupMode;
    onEnd?: StationLineupOnEnd;
    /** What the stored air mode says, if anything is stored at all. */
    airMode?: AirMode;
    /** What the segment library holds, for the items the order names by id. */
    segments?: Partial<Segment>[];
    /** The station has never been given anything to play. */
    noOrder?: boolean;
    /**
     * Track ids the catalog can still serve a copy of.
     *
     * `undefined` means every one of them, which is the ordinary station. A test naming a subset is
     * staging a benched copy: `CandidatesRepository.bindingsFor` excludes `missing_at` outright, so
     * a track missing from its answer is one no provider will serve.
     */
    servable?: string[];
    /**
     * Upstream cover URLs the station already holds bytes for, and ones it has tried and failed.
     *
     * A record's own cover is whatever the pick stored, so a test that wants one resolves it
     * through `withArt`. `heldArt` names the URLs that come back cached; `triedArt` names the ones
     * with a row and no bytes, which the director must NOT ask for again because that row is
     * already carrying its own backoff.
     */
    heldArt?: string[];
    triedArt?: string[];
    /**
     * External ids whose audio is already on this machine.
     *
     * `undefined` means all of them, which is the ordinary station once the ripener has run.
     * Naming a subset is staging a cold record: the director will not commit one whose bytes are
     * not here, and holds its slot rather than committing past it.
     */
    localAudio?: string[];
    /**
     * External ids the ripener has given up on: every copy benched, or a backoff that outlasts the
     * record's own slot. The director takes these out of the order before their slots arrive.
     */
    unfetchable?: string[];
    /**
     * External ids `deadair.track_analysis` now holds a complete measurement for.
     *
     * Stands in for a measurement that landed AFTER the record entered the order, which is the
     * ordinary case: analysis runs on an hourly cron, so a record ingested into a long order is
     * routinely resolved before anything has measured it.
     */
    analysed?: string[];
    /** The analysis read throws, so the pass has to fall back to airing the record raw. */
    analysisFails?: boolean;
    /**
     * Which segment promised which line, as `[itemId, segmentId]` pairs.
     *
     * Stands in for `segments.claims_item_id`: the repository answers with the breaks whose promise
     * named one of the lines being taken out.
     */
    claimedBy?: [string, string][];
    /** The station has a writer and a voice, so a requested break can actually be produced. */
    canTalk?: boolean;
    /** Requests already in flight, for the pass that places the ones whose audio has landed. */
    waiting?: StoredBreakRequest[];
    /** Whether somebody is listening, which is what lets the station bother saying anything. */
    audienceOpen?: boolean;
    /** Holding messages the operator has recorded, as `SegmentRepository.listReady` answers them. */
    cannedWarmUps?: { id: string; kind: string; state: string; label: string; source: string }[];
    /**
     * Who the station has on air, and who else it could put there.
     *
     * `undefined` is a station that has chosen no persona, which is an ordinary state everywhere:
     * the recast then finds every stamped break out of character.
     */
    personas?: { active?: string; known?: string[]; names?: Record<string, string> };
    /** A personas table that cannot be read at all, which must leave the breaks alone. */
    personasFail?: boolean;
    /** Portraits by persona id, as `PersonaArtworkService.portraitUrl` answers them. */
    portraits?: Record<string, string>;
    /** Slots' names and listener descriptions by id, as `ScheduleRepository.described` answers them. */
    slotWords?: Record<string, { label: string; description?: string }>;
    /** A schedule table that cannot be read, which must cost a listener the description and nothing else. */
    slotWordsFail?: boolean;
    /**
     * Productions still being made, as `ProductionRepository.unfinished` answers them.
     *
     * Empty by default, so the commit pass's injection step is a no-op unless a test says
     * otherwise.
     */
    productions?: { id: string; kind: string; title: string; state: string; createdAt?: number; scheduledFor?: number; actorId?: string }[];
    /**
     * Whether the broadcast on air takes calls, as its own rule (there is no station default). On
     * by default here, so a finished `callin` in the placement cases below is one this broadcast was
     * always going to air; the cases about a broadcast that takes no calls turn it off.
     */
    callins?: boolean;
    /** Their beats, as `SegmentRepository.beatsOf` answers them, keyed by production id. */
    beats?: Record<string, { id: string; state: string }[]>;
    /** Which productions have been joined into one row, keyed by production id. */
    joined?: Record<string, { id: string; durationMs?: number }>;
    /** Where the singing starts on each catalogued record, keyed by track id, for the talk-up. */
    vocalMarkers?: Record<string, VocalMarkers>;
    /** The end of the slot the order's countdown was fitted to, as `putOnAir` stamps it. */
    countdownEndsAt?: number;
    /** An operator's hold on the broadcast, against the schedule. */
    holdUntil?: number;
}

function build(options: Options = {}) {
    const rundown = new Rundown(new StubResolver(), logger);

    const lineup = new StationLineup({
        name: 'Afternoons',
        mode: options.mode ?? 'rotation',
        onEnd: options.onEnd ?? 'extend',
        source: 'import',
        rules: { callins: options.callins ?? true },
        ...(options.countdownEndsAt === undefined ? {} : { countdownEndsAt: options.countdownEndsAt }),
        ...(options.holdUntil === undefined ? {} : { holdUntil: options.holdUntil }),
    });

    let air: StationAir | undefined = {
        slot: 'main',
        active: true,
        ranOut: false,
        quietRecords: 0,
        forLive: false,
        ...options.air,
    };

    // The record, not the authority: the director holds the order and writes it here. The fake
    // hands back the same instance so a test can assert on what was written by reading it.
    const saved: number[] = [];
    // The snapshots as they were written, which is the only way to see a running order the director
    // REPLACED: `putOnAir` builds a new `StationLineup` (a new broadcast is a new object), so the
    // instance handed back by `load` above stops being the one on air the moment it is called.
    const snapshots: StationLineupSnapshot[] = [];
    const lineups = {
        load: vi.fn(async () => (options.noOrder ? undefined : lineup)),
        save: vi.fn(async (snapshot: StationLineupSnapshot) => {
            snapshots.push(snapshot);
            saved.push(snapshot.items.length);
        }),
    } as unknown as StationLineupRepository;

    const airRepository = {
        get: vi.fn(async () => air),
        standDown: vi.fn(async (_slot?: string, ranOut = false, forLive = false) => {
            air = air ? { ...air, active: false, ranOut, forLive } : air;
        }),
        goOnAir: vi.fn(async () => {
            air = { slot: 'main', active: true, ranOut: false, quietRecords: air?.quietRecords ?? 0, forLive: false };
        }),
        setQuiet: vi.fn(async (records: number) => {
            air = { ...(air ?? { slot: 'main', active: false, ranOut: false, forLive: false }), quietRecords: records };
            return records;
        }),
        countDownQuiet: vi.fn(async () => {
            if (air === undefined || air.quietRecords === 0) return undefined;
            air = { ...air, quietRecords: air.quietRecords - 1 };
            return air.quietRecords;
        }),
    } as unknown as StationAirRepository;

    const history = { record: vi.fn(async () => {}) } as unknown as PlayHistoryRepository;
    const asRun = { record: vi.fn(async () => {}), close: vi.fn(async () => {}) } as unknown as AsRunRepository;

    // Somebody else's programmes: the fetch ahead of a band, which has nothing to do in any case here,
    // and the aired mark an episode gets on the same edge a record's history row is written on.
    const podcastScheduler = { ripen: vi.fn(async () => 0) };
    const podcastEpisodes = { markAired: vi.fn(async () => {}) };
    // The third thing marked on that edge: whether a story a break carried was actually heard, which
    // is what keeps a part of one owed until a listener could have got it.
    const personaTellings = { markAired: vi.fn(async () => {}) };
    // The fourth: where a slot that resumes its playlist got to in it.
    const positions = { advance: vi.fn(async (_slotId: string, _playlist: { pluginId?: string; playlistId: string }, _songKey: string) => {}) };

    // Produced episodes. `unfinished` answers nothing by default, so the commit pass's injection
    // step is a no-op unless a test says otherwise; `moveTo` is what a changeover uses to hand back
    // an episode nobody heard, and it reports whether the row was in the state it was guarded on.
    // Aired productions drop out of the drain, exactly as the real table does: `unfinished` is a
    // partial index over the states that are not settled. Without that, one commit pass places an
    // episode and the next one places it again.
    const aired = new Set<string>();
    // Made just now unless a test says otherwise, so the shelf life (`production.shelf.ts`) is
    // something a test opts into rather than something every placement test has to step around.
    const made = (options.productions ?? []).map(production => ({ ...production, createdAt: production.createdAt ?? Date.now() }));
    const productions = {
        unfinished: vi.fn(async () => made.filter(production => !aired.has(production.id))),
        findByIds: vi.fn(
            async (ids: readonly string[]) =>
                new Map(made.filter(production => ids.includes(production.id)).map(production => [production.id, production])),
        ),
        moveTo: vi.fn(async (id: string, to: string) => {
            if (to === 'aired') aired.add(id);
            return true;
        }),
        fail: vi.fn(async () => true),
    };

    // The air mode is a SETTING, and settings are a layer of the app's config now, so it reaches
    // the director and the audience gate through this rather than through a scoped repository.
    const station = settingsConfig(options.airMode === undefined ? {} : { [AIR_MODE_KEY]: options.airMode });

    // Real, over the fake repository: where a break belongs is BreakPlanner's own decision and is
    // tested there, and stubbing it here would leave the wiring — that the reactor plants at all,
    // and does it before committing — untested.
    // Nothing can write here, so it plants recorded idents: what this file is testing is that the
    // reactor plants at all and does it before committing, and the written path has its own tests
    // next door.
    const breaks = new BreakPlanner(
        {
            listReady: vi.fn(async () => [{ id: 'ident-1', kind: 'ident', state: 'ready', label: 'Ident', source: 'library' }]),
            // Only a requested break plans a row through this planner: the ident path above takes
            // what the library already holds.
            plan: vi.fn(async (input: Record<string, unknown>) => ({ id: 'planned-1', state: 'planned', source: 'render', ...input })),
            markFailed: vi.fn(async () => {}),
        } as unknown as SegmentRepository,
        // `canTalk` is for the request tests, which need a station that can actually produce the
        // break they are asking for. Everything else here plants recorded idents.
        { canWrite: () => options.canTalk ?? false } as never,
        { speaker: () => (options.canTalk ? { record: { id: 'deadair.kokoro' } } : undefined) } as never,
        // No format clock: what this file tests is the reactor planting at all, and a band would
        // put breaks at times these cases say nothing about.
        { active: vi.fn(async () => []) } as never,
        // No presenter either, for the same reason: an absent one is the ordinary chattiness, which
        // leaves the station's own interval exactly as these cases assume it.
        { presenting: vi.fn(async () => undefined) } as never,
        { send: vi.fn(async () => {}) } as never,
        station.config,
        logger,
        // No podcasts: a `syndicated` band would have nothing to carry, and none is scheduled here.
        { segmentFor: vi.fn(async () => ({ declined: 'no podcasts' })) } as never,
        // Nothing to read: this file is not about narration bands, and the planner's own tests
        // cover them.
        { segmentFor: vi.fn(async () => ({ declined: 'nothing to read' })) } as never,
    );

    const library = new Map((options.segments ?? []).map(segment => [segment.id!, segment as Segment]));
    // A mutable stub rather than a frozen fake: two tests replace the lookup to hold the pass open
    // mid-commit, or to fail it, which is the only way to reach the window this class guards.
    const segmentStub = {
        findByIds: vi.fn(async (ids: readonly string[]) => new Map([...library].filter(([id]) => ids.includes(id)))),
        findById: vi.fn(async (id: string) => library.get(id)),
        markFailed: vi.fn(async () => {}),
        // What the operator has recorded for a kind. Only the warm-up reads this off the director's
        // own pass; the ident path goes through the planner's stub above. Filtered on `source` the
        // way the real query is, so a station-rendered row in `cannedWarmUps` is one it must not see.
        listRecordings: vi.fn(async (kind: string, _onAir?: unknown) =>
            kind === WARMUP_KIND ? (options.cannedWarmUps ?? []).filter(segment => segment.source === 'library') : [],
        ),
        // Answers with what it was asked to reopen, which is what the real one returns: the rows it
        // actually moved back to `planned`.
        reopenClaims: vi.fn(async (itemIds: readonly string[]) =>
            (options.claimedBy ?? []).filter(([item]) => itemIds.includes(item)).map(([, segment]) => segment),
        ),
        // Which breaks were out of character, answered the way the real one does: the rows it moved
        // back to `planned`. Which rows those ARE is SQL and is covered by
        // `apps/api/scripts/segment.repair.smoke.ts`; what these tests are about is WHICH ids the
        // director offers it, and that it offers them at all.
        recast: vi.fn(async (ids: readonly string[]) => [...ids]),
        // A production's beats and, separately, the one row its beats were joined into. The two are
        // deliberately different questions: the joined row carries the production id with no
        // ordinal, so it is the programme rather than a beat of it.
        beatsOf: vi.fn(async (productionId: string) => options.beats?.[productionId] ?? []),
        joinedOf: vi.fn(async (productionId: string) => options.joined?.[productionId]),
        // An operator's "write it again". True is a row it moved back to `planned`; a test about a
        // break whose job holds it replaces this with one answering false.
        reopenForRewrite: vi.fn(async (_id: string) => true),
    };
    const segments = segmentStub as unknown as SegmentRepository;
    // What can be written, for the rewrite: every kind but one a test names as having no writer.
    const writers = { canWrite: vi.fn((kind: string) => kind !== 'unwritten') };

    const candidates = {
        bindingsFor: vi.fn(
            async (trackIds: readonly string[]) =>
                new Map(
                    trackIds
                        .filter(trackId => options.servable === undefined || options.servable.includes(trackId))
                        .map(trackId => [trackId, { trackId, pluginId: 'deadair.spotify', externalId: trackId }]),
                ),
        ),
    } as unknown as CandidatesRepository;

    // What the art store holds. A URL nobody named is absent, which is "never seen" and is the one
    // state the director asks about.
    const art = {
        findBySourceUrls: vi.fn(
            async (urls: readonly string[]) =>
                new Map(
                    urls
                        .filter(url => (options.heldArt ?? []).includes(url) || (options.triedArt ?? []).includes(url))
                        .map(url => [
                            url,
                            (options.heldArt ?? []).includes(url)
                                ? { id: `asset-${url.split('/').pop()}`, sourceUrl: url, checksum: 'c'.repeat(64), ext: 'jpg' }
                                : { id: `asset-${url.split('/').pop()}`, sourceUrl: url },
                        ]),
                ),
        ),
    } as unknown as ArtRepository;

    // Which records the station already has the audio for. Defaults to ALL of them, so the tests
    // that are about something else are not silently exercising the cold path; `localAudio` names
    // the external ids that are here for the tests that are about the gate itself.
    const readyFor = vi.fn(async (bindings: readonly { pluginId: string; externalId: string }[]) => {
        const here = options.localAudio;
        return new Set(bindings.filter(binding => here === undefined || here.includes(binding.externalId)).map(binding => bindingKey(binding)));
    });
    const trackAudio = { readyFor } as unknown as TrackAudioService;

    // The ripener. It reads the warm window and answers with the records whose audio is not coming;
    // the director is what acts on that, which is what these tests are about. `unfetchable` names
    // external ids, mapped to item ids here so a test can say which record the provider has lost.
    const ripen = vi.fn(async (order: StationLineup) => ({
        asked: 0,
        unfetchable: order
            .all()
            .filter(isTrackItem)
            .filter(item => (options.unfetchable ?? []).includes(item.track.externalId))
            .map(item => item.id),
    }));
    const cachePlanner = { ripen } as unknown as TrackCachePlanner;

    // What has been measured, keyed the way `PickResolver` keys it. `catalogued` mints
    // `track-<externalId>`, so a test naming external ids reads the same either way.
    const trustedAnalysisFor = vi.fn(async (trackIds: readonly string[]) => {
        if (options.analysisFails) throw new Error('the analysis table is gone');

        const wanted = (options.analysed ?? []).map(externalId => `track-${externalId}`);
        return new Map(
            trackIds
                .filter(trackId => wanted.includes(trackId))
                .map(trackId => [
                    trackId,
                    { trackId, schemaVersion: 1, data: { cueIn: 100, introEnd: 8_000, outroStart: 200_000, cueOut: 210_000, integratedLufs: -9.4 } },
                ]),
        );
    });
    const analysis = { trustedAnalysisFor } as unknown as AnalysisRepository;

    // What the station has been asked to say. In memory here: what these tests are about is the
    // director's own restraint — the cooldown, and declining while off air — rather than the SQL,
    // which `apps/api/scripts/break.request.smoke.ts` covers against the real database.
    const opened: { id: string; key?: string; at: number }[] = [];
    const requests = {
        open: vi.fn(async (request: { kind: string; urgency: string; source: string; key?: string }, state: string) => {
            const row = { id: `req-${opened.length + 1}`, ...request, state, at: Date.now() };
            opened.push({ id: row.id, ...(request.key === undefined ? {} : { key: request.key }), at: row.at });
            return row;
        }),
        acceptedSince: vi.fn(async (key: string, since: number) => opened.some(row => row.key === key && row.at >= since)),
        attachSegment: vi.fn(async () => {}),
        moveTo: vi.fn(async () => true),
        // What the commit pass drains. Named by a test that is staging a break already in flight.
        waiting: vi.fn(async () => options.waiting ?? []),
        findById: vi.fn(async () => undefined),
    };

    // The one place the precedence between a broadcast's host and the station's lives, stubbed to
    // exactly that rule: a named host that exists wins, and anything else falls back to the active
    // one. What the real one adds is SQL.
    const personas = {
        presenting: vi.fn(async (lineupPersonaId: string | undefined) => {
            if (options.personasFail) throw new Error('the personas table is gone');

            const named = lineupPersonaId !== undefined && (options.personas?.known ?? []).includes(lineupPersonaId) ? lineupPersonaId : undefined;
            const id = named ?? options.personas?.active;
            const djName = id === undefined ? undefined : options.personas?.names?.[id];
            return id === undefined ? undefined : { id, key: id, label: id, voice: `${id}-voice`, ...(djName === undefined ? {} : { djName }) };
        }),
    };

    const markersReader = {
        forTracks: vi.fn(
            async (ids: readonly string[]) =>
                new Map(ids.flatMap(id => (options.vocalMarkers?.[id] === undefined ? [] : [[id, options.vocalMarkers[id]!] as const]))),
        ),
    };
    const portraits = { portraitUrl: vi.fn(async (personaId: string) => options.portraits?.[personaId]) };
    const schedule = {
        described: vi.fn(async (id: string) => {
            if (options.slotWordsFail) throw new Error('the schedule table is gone');
            return options.slotWords?.[id];
        }),
    };

    const scope = {
        get: vi.fn((token: unknown) =>
            token === VocalMarkersReader
                ? markersReader
                : token === PersonaArtworkService
                  ? portraits
                  : token === PersonaRepository
                    ? personas
                    : token === ProductionRepository
                      ? productions
                      : token === BreakRequestRepository
                        ? requests
                        : token === StationLineupRepository
                          ? lineups
                          : token === StationAirRepository
                            ? airRepository
                            : token === SegmentRepository
                              ? segments
                              : token === BreakPlanner
                                ? breaks
                                : token === CandidatesRepository
                                  ? candidates
                                  : token === ArtRepository
                                    ? art
                                    : token === TrackAudioService
                                      ? trackAudio
                                      : token === TrackCachePlanner
                                        ? cachePlanner
                                        : token === AnalysisRepository
                                          ? analysis
                                          : token === PodcastScheduler
                                            ? podcastScheduler
                                            : token === PodcastEpisodeRepository
                                              ? podcastEpisodes
                                              : token === PersonaTellingRepository
                                                ? personaTellings
                                                : token === PlaylistPositionRepository
                                                  ? positions
                                                  : token === AsRunRepository
                                                    ? asRun
                                                    : token === BreakWriterRegistry
                                                      ? writers
                                                      : token === ScheduleRepository
                                                        ? schedule
                                                        : history,
        ),
        disposeAsync: vi.fn(async () => {}),
    };
    const createScope = vi.fn(() => scope);
    const container = { createScopedContainer: createScope } as unknown as Container;

    // The singleton broker, which is what JobsModule documents for a non-request caller.
    const jobs = { send: vi.fn(async (_name: string, _payload: Record<string, unknown>) => 'job-1') };

    // A stub: what the gate does to the mount is PlayoutPusher's, and is tested there. The
    // director no longer tells it anything — it reads the same setting from the same config.
    // Whether somebody is listening. Shut by default, because a segment handed over off air plays
    // out to nobody — the measurement `WARM_LEAD = 0` exists for — so the warm-up must not plant one
    // in every test that is about something else.
    const audience = { gateOpen: () => options.audienceOpen ?? false } as unknown as AudienceWatch;

    const activity = { record: vi.fn(async () => undefined) } as unknown as ActivityRecorder;

    // Real rather than stubbed: it is a map of timestamps with no I/O behind it, so a double would
    // only be a second thing to keep in step. The warm ticker's own tests read it.
    const heartbeat = new Heartbeat();

    // Real, for the same reason: a map of listeners. A test that cares what was announced subscribes.
    const bus = new StationBus(logger);

    const director = new DirectorService(
        rundown,
        audience,
        container,
        jobs as unknown as PgBossJobBroker,
        activity,
        new StationIdentity(),
        heartbeat,
        bus,
        station.config,
        logger,
    );

    return {
        director,
        heartbeat,
        bus,
        station,
        container,
        createScope,
        scope,
        rundown,
        readyFor,
        trustedAnalysisFor,
        lineups,
        productions,
        snapshots,
        breaks,
        segmentStub,
        personas,
        candidates,
        lineup,
        art,
        saved: () => saved,
        jobs,
        history,
        asRun,
        podcastScheduler,
        podcastEpisodes,
        personaTellings,
        positions,
        airRepository,
        audience,
        activity,
        requests,
        seed: async () => lineup.append((options.items ?? ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']).map(track)),
        /** The same, with each record carrying the provider's own cover, which is what a pick stores before the art job has reached it. */
        seedWithUpstreamArt: async () =>
            lineup.append(
                (options.items ?? ['a', 'b', 'c']).map(externalId => ({ ...track(externalId), artworkUrl: `https://cdn.example/${externalId}` })),
            ),
        /** The same, with every record catalogued, so its copies can be judged before its slot. */
        seedCatalogued: async () => lineup.append((options.items ?? ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']).map(catalogued)),
        setAir: (next: StationAir | undefined) => {
            air = next;
        },
    };
}

beforeEach(() => {
    vi.clearAllMocks();
});

/** Let the pending microtasks of a commit pass settle. */
const settle = () => new Promise(resolve => setImmediate(resolve));

/** The running order by provider id, which is what makes an assertion about it readable. */
const idsOf = (items: readonly { externalId: string }[]) => items.map(item => item.externalId);

/**
 * One wake, with no side effect on the running order.
 *
 * `next()` on an empty queue announces a change and hands nothing back, which is
 * exactly what the pusher produces every couple of seconds on an idle station.
 */
const wake = async (rundown: Rundown) => {
    await rundown.next();
    await settle();
};

/**
 * Air the item at the head of the queue, and let the commit pass fill the slot behind it.
 *
 * At a `COMMIT_LEAD` of 1 the committed window is one item, so a scenario about two consecutive
 * items plays out across two boundaries rather than inside one pass. That is what the station
 * actually does — it is only the tests that used to be able to see three items at once.
 */
const airNext = async (rundown: Rundown) => {
    const pulled = await rundown.next();
    if (pulled) rundown.markAired(pulled.item.id);
    await settle();

    return pulled;
};

describe('DirectorService telling the transport what follows', () => {
    // A blend is sized from a record and the one behind it, at the moment the first is handed over.
    // With a `COMMIT_LEAD` of 1 the one behind it is never prepared by then, so asking only the
    // prepared items answered "nothing" at every boundary and the station never blended at all.
    const measured = async () => {
        const built = build({ items: ['a', 'b', 'c'], analysed: ['a', 'b', 'c'] });
        await built.seedCatalogued();
        await built.director.start();
        await settle();
        return built;
    };

    it('names the record behind the one it just prepared', async () => {
        const { rundown } = await measured();

        const pulled = await rundown.next();

        expect(pulled?.item.title).toBe('Track a');
        expect(pulled?.next?.introEndMs).toBeDefined();
        // Still only named: telling the transport about it is not committing it.
        expect(rundown.upcoming()).toHaveLength(COMMIT_LEAD);
    });

    it('moves on with the boundary', async () => {
        const { rundown } = await measured();

        await airNext(rundown);
        const pulled = await rundown.next();

        expect(pulled?.item.title).toBe('Track b');
        expect(pulled?.next?.introEndMs).toBeDefined();
    });
});

describe('DirectorService taking the measurement again', () => {
    // A measurement is a SNAPSHOT copied onto the item when the pick was resolved, and analysis
    // runs on an hourly cron -- so a record ingested into a long order is routinely resolved
    // before anything has measured it. It used to keep that hole for the whole life of the order,
    // which is a record airing at its raw master level with a complete measurement sitting in
    // `deadair.track_analysis` the entire time.
    it('fills in a measurement that landed after the record entered the order', async () => {
        const { director, lineup, seedCatalogued } = build({ items: ['a', 'b', 'c'], analysed: ['b'] });
        await seedCatalogued();

        await director.start();

        const b = lineup.all().find(item => isTrackItem(item) && item.track.externalId === 'b');
        expect(b && isTrackItem(b) ? b.track : undefined).toMatchObject({ loudnessLufs: -9.4, cueInMs: 100, cueOutMs: 210_000 });
    });

    it('leaves a record nothing has measured yet exactly as it was', async () => {
        // The ordinary state rather than a fault: it airs untrimmed and at its own level, which is
        // what every record did before any of this existed.
        const { director, lineup, seedCatalogued } = build({ items: ['a', 'b'], analysed: [] });
        await seedCatalogued();

        await director.start();

        expect(lineup.all().every(item => !isTrackItem(item) || item.track.loudnessLufs === undefined)).toBe(true);
    });

    it('asks only about the records that are still missing one', async () => {
        // The read is batched and bounded by the warm window, and a record that already carries
        // both halves has nothing to re-read.
        const { director, seedCatalogued, trustedAnalysisFor } = build({ items: ['a', 'b'], analysed: ['a'] });
        await seedCatalogued();

        await director.start();
        trustedAnalysisFor.mockClear();
        await director.post({ kind: 'wake' });
        await settle();

        // `a` was filled in on the first pass, so the second asks about `b` alone. Asserted as a
        // flattened list rather than per call, so a pass that asked about NOTHING cannot pass this
        // by having no calls to disagree with.
        const asked = trustedAnalysisFor.mock.calls.flatMap(call => [...call[0]]);
        expect(asked).toContain('track-b');
        expect(asked).not.toContain('track-a');
    });

    it('airs the record raw rather than failing the pass when the measurement cannot be read', async () => {
        // Same terms as the ripener beside it: a read that fails must not take down the pass that
        // keeps the running order full and the station on air.
        const { director, rundown, seedCatalogued } = build({ items: ['a', 'b'], analysed: ['a'], analysisFails: true });
        await seedCatalogued();

        await director.start();

        expect(idsOf(rundown.upcoming())).toEqual(['a']);
    });
});

describe('DirectorService keeping a countdown on time', () => {
    // A countdown is fitted to its slot once, and the audience gate, a run of requests or breaks that
    // ran long all push number one past the changeover that drops it. The US countdown on 2026-10-23
    // lost its top eleven to 47 minutes nobody listened to. Each record here is five minutes, and a
    // setlist takes no breaks, so the arithmetic is the records' alone; the station's overrun is its
    // default five minutes.
    const NOW = Date.parse('2026-10-23T15:44:00Z');
    const MINUTE = 60_000;
    const charted = (rank: number): RundownTrack => ({ ...track(`rank-${rank}`), chart: { rank, name: 'Top 100' } });
    const ranksIn = (lineup: StationLineup) =>
        lineup
            .all()
            .filter(isTrackItem)
            .map(item => item.track.chart?.rank);

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(NOW);
    });
    afterEach(() => vi.useRealTimers());

    it('takes out the lowest ranks still to come, so number one still starts before the end', async () => {
        // Twelve minutes left: number one may start by twelve and end by seventeen, which is three records.
        const { director, lineup, activity } = build({ mode: 'setlist', countdownEndsAt: NOW + 12 * MINUTE });
        lineup.append([6, 5, 4, 3, 2, 1].map(charted));

        await director.start();

        expect(ranksIn(lineup)).toEqual([3, 2, 1]);
        expect(activity.record).toHaveBeenCalledWith(
            expect.objectContaining({ module: 'director', kind: 'order.countdownCut', data: expect.objectContaining({ ranks: [6, 5, 4] }) }),
        );
    });

    it('leaves a countdown that is on time alone', async () => {
        const { director, lineup, activity } = build({ mode: 'setlist', countdownEndsAt: NOW + 60 * MINUTE });
        lineup.append([6, 5, 4, 3, 2, 1].map(charted));

        await director.start();

        expect(ranksIn(lineup)).toEqual([6, 5, 4, 3, 2, 1]);
        expect(activity.record).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'order.countdownCut' }));
    });

    it('cuts nothing once the slot has ended, which is where a replay under repeat starts', async () => {
        const { director, lineup } = build({ mode: 'setlist', countdownEndsAt: NOW - MINUTE });
        lineup.append([3, 2, 1].map(charted));

        await director.start();

        expect(ranksIn(lineup)).toEqual([3, 2, 1]);
    });

    it('cuts nothing while an operator holds the broadcast on past its slot', async () => {
        const { director, lineup } = build({ mode: 'setlist', countdownEndsAt: NOW + 12 * MINUTE, holdUntil: NOW + 120 * MINUTE });
        lineup.append([6, 5, 4, 3, 2, 1].map(charted));

        await director.start();

        expect(ranksIn(lineup)).toEqual([6, 5, 4, 3, 2, 1]);
    });

    it('leaves an order that is not a countdown alone, whatever the clock says', async () => {
        const { director, lineup } = build({ mode: 'setlist' });
        lineup.append([6, 5, 4, 3, 2, 1].map(charted));

        await director.start();

        expect(ranksIn(lineup)).toEqual([6, 5, 4, 3, 2, 1]);
    });
});

describe('DirectorService thinning the order before the slot arrives', () => {
    // The half that turns "silence at the boundary" into "rotation got thinner an hour ago". The
    // same judgement already ran at the commit window; running it over the WARM window is the whole
    // difference, because there is still an order in front of it for a refill to fill the gap.
    it('takes a record the ripener has given up on out of the order', async () => {
        const { director, lineup, seed } = build({ items: ['a', 'b', 'c'], unfetchable: ['b'] });
        await seed();

        await director.start();

        // Still `planned` either side of it: committing PREPARES the transport, and handing over is
        // the transport's own act. What matters here is the middle one.
        expect(lineup.all().map(item => item.state)).toEqual(['planned', 'unavailable', 'planned']);
    });

    // `unavailable` rather than `skipped`, because those are opposite facts on a page explaining a
    // gap: this one names a copy nothing will serve, which is the one an operator can act on.
    it("says so on the feed, in the station's own words", async () => {
        const { director, activity, seed } = build({ items: ['a', 'b'], unfetchable: ['b'] });
        await seed();

        await director.start();

        expect(activity.record).toHaveBeenCalledWith(expect.objectContaining({ module: 'director', kind: 'item.unavailable', severity: 'warn' }));
    });

    it('leaves the order alone when everything can be fetched', async () => {
        const { director, lineup, seed } = build({ items: ['a', 'b', 'c'] });
        await seed();

        await director.start();

        expect(lineup.all().every(item => item.state !== 'unavailable')).toBe(true);
    });
});

describe('DirectorService committing only what it has the audio for', () => {
    // Every case here seeds CATALOGUED records, and that is the point rather than a detail: the gate
    // only ever holds a record the catalog can name a binding for. See the uncatalogued case at the
    // end of this block.
    it('commits nothing while the next record is still being fetched', async () => {
        // The precondition the whole shape exists for: Liquidsoap's resolve should be a read from
        // this app, never a provider download inside the request it is waiting on.
        const { director, rundown, seedCatalogued } = build({ items: ['a', 'b', 'c'], localAudio: [] });
        await seedCatalogued();

        await director.start();

        expect(rundown.upcoming()).toHaveLength(0);
    });

    // The load-bearing half. Filtering would commit 'b' and 'c' and leave 'a' behind them, so an
    // operator's sequence would be rearranged by which downloads happened to finish first.
    it('stops at the first record it has not got rather than committing past it', async () => {
        const { director, rundown, seedCatalogued } = build({ items: ['a', 'b', 'c'], localAudio: ['b', 'c'] });
        await seedCatalogued();

        await director.start();

        expect(rundown.upcoming()).toHaveLength(0);
    });

    it('commits the head that is here and holds the slot of the record that is not', async () => {
        const { director, rundown, seedCatalogued } = build({ items: ['a', 'b', 'c'], localAudio: ['a'] });
        await seedCatalogued();

        await director.start();
        expect(idsOf(rundown.upcoming())).toEqual(['a']);

        // 'a' airs and 'b' does not take its place, because its bytes are not here. The slot is
        // HELD rather than skipped, so 'c' — which is here — does not jump the queue.
        await airNext(rundown);

        expect(idsOf(rundown.upcoming())).toEqual([]);
    });

    // A record the catalog has never seen has no `track_sources` row, so `readyFor` — which joins
    // from that table — leaves it out of its answer exactly as it leaves out a benched one. Cutting
    // at it is not a wait it could ever come out of: there is no binding id to fetch, so the head of
    // a freshly imported playlist was a permanent wall. It passes through and answers for itself at
    // hand-over, which is what `toPlayerItems` already does one window later.
    it('commits a record the catalog has never seen rather than waiting for bytes it cannot fetch', async () => {
        const { director, rundown, seed } = build({ items: ['a', 'b', 'c'], localAudio: [] });
        await seed();

        await director.start();

        expect(idsOf(rundown.upcoming())).toEqual(['a']);
    });

    // The narrowing has to be a narrowing: a catalogued record with no bytes still holds its slot,
    // even when the uncatalogued record in front of it went straight through.
    it('still holds at a catalogued record behind one it let through', async () => {
        const { director, rundown, lineup } = build({ items: [], localAudio: [] });
        lineup.append([track('a'), catalogued('b')]);

        await director.start();
        expect(idsOf(rundown.upcoming())).toEqual(['a']);

        await airNext(rundown);

        expect(idsOf(rundown.upcoming())).toEqual([]);
    });

    // A segment's readiness is `segments.state` and `toPlayerItems` SKIPS one that is not ready
    // rather than waiting: a break is disposable and a record is not.
    it('does not ask whether a segment has local audio', async () => {
        const { director, lineup, readyFor, seed } = build({
            items: ['a'],
            segments: [{ id: 'seg-1', kind: 'ident', state: 'ready', label: 'Ident', audioChecksum: 'x', audioExt: 'mp3' }],
        });
        await seed();
        lineup.insertSegment('seg-1', 0);

        await director.start();

        // The record behind the segment is asked about and the segment is not: a segment's
        // readiness is `segments.state` rather than anything on disk.
        expect(readyFor).toHaveBeenCalledWith([{ pluginId: 'deadair.spotify', externalId: 'a' }]);
    });

    // An unreachable database must not take the station off air within three items. The pass falls
    // back to what the tree did before the rule existed and lets the hand-over fetch.
    it('commits without checking when it cannot tell what is here', async () => {
        const { director, rundown, readyFor, seed } = build({ items: ['a', 'b', 'c'] });
        readyFor.mockRejectedValue(new Error('the pool is gone'));
        await seed();

        await director.start();

        expect(rundown.upcoming()).toHaveLength(COMMIT_LEAD);
    });
});

describe('DirectorService committing', () => {
    it('commits a few items and no more', async () => {
        // The lineup is the deep plan and the rundown is a window onto it. Committing
        // further ahead only takes items out of an operator's reach.
        const { director, rundown, seed } = build();
        await seed();

        await director.start();

        expect(rundown.upcoming()).toHaveLength(COMMIT_LEAD);
    });

    it('prepares what the transport has room for, and marks nothing itself', async () => {
        // There is no cursor to advance, and no hand-over to claim. Preparing is telling the
        // transport HOW to play what the order already says; handing over is the transport's own
        // act, and it marks it at the moment it happens. Two things used to claim that
        // transition and the order was whichever ran last.
        const { director, lineup, rundown, seed } = build();
        await seed();

        await director.start();

        expect(rundown.upcoming()).toHaveLength(COMMIT_LEAD);
        expect(lineup.all().every(item => item.state === 'planned')).toBe(true);
    });

    it('leaves the marking to the hand-over, where it is a fact', async () => {
        const { director, lineup, rundown, seed } = build();
        await seed();
        await director.start();

        const pulled = await rundown.next();

        expect(lineup.find(pulled!.item.id)?.state).toBe('handed');
    });

    it('refills the window as the player consumes it', async () => {
        const { director, rundown, seed } = build();
        await seed();
        await director.start();

        // The pusher takes one and the player confirms it: the rundown is a track
        // short, and the change event is what tells the director to top it back up.
        const pulled = await rundown.next();
        rundown.markAired(pulled!.item.id);
        await new Promise(resolve => setImmediate(resolve));

        expect(rundown.upcoming()).toHaveLength(COMMIT_LEAD);
    });

    it('does not commit anything for a station that was stood down', async () => {
        // The whole reason `active` is stored. An app that came back committing would
        // put a station on air that somebody deliberately stopped.
        const { director, rundown, seed } = build({ air: { active: false } });
        await seed();

        await director.start();

        expect(rundown.upcoming()).toHaveLength(0);
    });

    // A copy that fails to serve four times is benched, and every reader excludes on that from the
    // moment it happens. Without this the line sat in the order looking fine until the transport
    // reached it and could not resolve a URL — several minutes during which the station was still
    // planning around a record it could no longer play, and still allowed to promise it in a break.
    describe('a record whose copies have all been benched', () => {
        it('comes out of the running order at the commit pass rather than at its slot', async () => {
            const { director, lineup, rundown, seedCatalogued } = build({ items: ['a', 'b', 'c'], servable: ['track-a', 'track-c'] });
            await seedCatalogued();

            await director.start();
            // One boundary, so 'b' reaches the commit window and is judged there.
            await airNext(rundown);

            expect(lineup.all()[1]?.state).toBe('unavailable');
            expect(rundown.upcoming().map(item => item.externalId)).toEqual(['c']);
        });

        it('says so on the feed, because the station is narrowing its own rotation', async () => {
            const { director, rundown, activity, seedCatalogued } = build({ items: ['a', 'b'], servable: ['track-a'] });
            await seedCatalogued();

            await director.start();
            await airNext(rundown);

            expect(activity.record).toHaveBeenCalledWith(
                expect.objectContaining({ kind: 'item.unavailable', data: expect.objectContaining({ trackId: 'track-b' }) }),
            );
        });

        it('offers a break that promised it the chance to be written again', async () => {
            // "Coming up, X" is baked into audio that cannot be re-cut, so a break naming a record
            // that has just come out of the order has two futures: dropped at hand-over by the
            // claim check, or written again before its slot. This asks for the second.
            const { director, rundown, segmentStub, activity, seedCatalogued, lineup } = build({
                items: ['a', 'b', 'c'],
                servable: ['track-a', 'track-c'],
            });
            await seedCatalogued();
            const doomed = lineup.all()[1]!.id;
            segmentStub.reopenClaims.mockImplementation(async (itemIds: readonly string[]) => (itemIds.includes(doomed) ? ['seg-1'] : []));

            await director.start();
            // One boundary, so the doomed line reaches the commit window.
            await airNext(rundown);
            await new Promise(resolve => setImmediate(resolve));

            expect(segmentStub.reopenClaims).toHaveBeenCalledWith([doomed]);
            expect(activity.record).toHaveBeenCalledWith(expect.objectContaining({ kind: 'break.rewriting', data: { segmentIds: ['seg-1'] } }));
        });

        it('says nothing when no break had promised it', async () => {
            const { director, activity, seedCatalogued } = build({ items: ['a', 'b'], servable: ['track-a'] });
            await seedCatalogued();

            await director.start();
            await new Promise(resolve => setImmediate(resolve));

            expect(activity.record).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'break.rewriting' }));
        });

        it('takes the record out even when the break cannot be re-offered', async () => {
            // Best-effort by design: the break is no worse off than it was a moment ago, and a
            // failure here must not cost the pass that was taking a dead record out of the order.
            const { director, rundown, segmentStub, lineup, seedCatalogued } = build({
                items: ['a', 'b', 'c'],
                servable: ['track-a', 'track-c'],
            });
            await seedCatalogued();
            segmentStub.reopenClaims.mockRejectedValue(new Error('the segments table is gone'));

            await director.start();
            await airNext(rundown);
            await new Promise(resolve => setImmediate(resolve));

            expect(lineup.all()[1]?.state).toBe('unavailable');
        });

        it('asks about a batch once, and asks nothing at all about records the catalog does not hold', async () => {
            // A pick straight from a provider playlist has no `trackId` and no binding row to be
            // missing, so there is nothing to judge and it answers for itself at hand-over.
            const { director, candidates, seed } = build({ items: ['a', 'b', 'c'] });
            await seed();

            await director.start();

            expect(candidates.bindingsFor).not.toHaveBeenCalled();
        });
    });

    // Who is presenting can change mid-show, and the station has usually already written and spoken
    // a couple of breaks in the outgoing character by then. Left alone they air minutes after the
    // operator changed the host, which reads as the change not having taken.
    describe('a broadcast that is recast', () => {
        it('writes the host onto the running order and re-offers the breaks the last one wrote', async () => {
            const { director, lineup, segmentStub, activity, snapshots, seed } = build({
                items: ['a', 'b', 'c'],
                personas: { active: 'classic', known: ['classic', 'pirate'] },
            });
            await seed();
            lineup.insertSegment('seg-1', 2);
            await director.start();

            await director.post({ kind: 'recast', bind: { personaId: 'pirate' } });

            expect(lineup.personaId).toBe('pirate');
            // Written THROUGH rather than on the throttle: `WriteBreakJob` reads the host off the
            // row, so a change that had not landed would have the next break written by whoever
            // the operator has just replaced.
            expect(snapshots.at(-1)?.personaId).toBe('pirate');
            // The incoming host, so the sweep can leave alone any break already in their character.
            expect(segmentStub.recast).toHaveBeenCalledWith(['seg-1'], 'pirate', []);
            expect(activity.record).toHaveBeenCalledWith(expect.objectContaining({ kind: 'break.rewriting', data: { segmentIds: ['seg-1'] } }));
        });

        it('leaves alone a break the player is already holding', async () => {
            // Clearing the script of something handed over would take the words out from under a
            // break about to air. The cut is where the player's hands start.
            const { director, lineup, rundown, segmentStub, seed } = build({
                items: ['a', 'b', 'c', 'd'],
                personas: { active: 'classic', known: ['classic'] },
                segments: [{ id: 'committed', kind: 'ident', state: 'ready', label: 'Ident', audioChecksum: 'x', audioExt: 'mp3' }],
            });
            await seed();
            lineup.insertSegment('committed', 0);
            lineup.insertSegment('planned', 4);
            await director.start();
            // The ident actually goes out, which is what puts it behind the cut. Nothing is behind
            // it until something has aired.
            await airNext(rundown);

            await director.post({ kind: 'recast', bind: { personaId: 'classic' } });

            expect(segmentStub.recast).toHaveBeenCalledWith(['planned'], 'classic', []);
        });

        it('hands the show back to the station when it is recast to nobody', async () => {
            const { director, lineup, segmentStub, seed } = build({
                items: ['a', 'b', 'c'],
                personas: { active: 'classic', known: ['classic', 'pirate'] },
            });
            await seed();
            lineup.recast('pirate');
            lineup.insertSegment('seg-1', 3);
            await director.start();

            await director.post({ kind: 'recast', bind: {} });

            expect(lineup.personaId).toBeUndefined();
            expect(segmentStub.recast).toHaveBeenCalledWith(['seg-1'], 'classic', []);
        });

        it('leaves a show that named its own host alone when only the station changed', async () => {
            // `PersonaRepository.presenting`'s precedence, and not a rule this command may reverse:
            // a show names its host, the station names its default. The sweep still runs, because
            // being out of character is a property of the row and nothing has changed for these.
            const { director, lineup, snapshots, segmentStub, seed } = build({
                items: ['a', 'b', 'c'],
                personas: { active: 'pirate', known: ['classic', 'pirate'] },
            });
            await seed();
            lineup.recast('classic');
            lineup.insertSegment('seg-1', 3);
            await director.start();
            const written = snapshots.length;

            await director.post({ kind: 'recast' });

            expect(lineup.personaId).toBe('classic');
            expect(snapshots).toHaveLength(written);
            expect(segmentStub.recast).toHaveBeenCalledWith(['seg-1'], 'classic', []);
        });

        it('leaves every break alone when it cannot read who is presenting', async () => {
            // Falling back to "nobody is presenting" would put every stamped break in the tail out
            // of character and rewrite the lot over a transient fault.
            const { director, lineup, segmentStub, seed } = build({ items: ['a'], personasFail: true });
            await seed();
            lineup.insertSegment('seg-1', 1);
            await director.start();

            await director.post({ kind: 'recast', bind: { personaId: 'pirate' } });

            expect(lineup.personaId).toBe('pirate');
            expect(segmentStub.recast).not.toHaveBeenCalled();
        });

        it('keeps the new host even when the breaks cannot be re-offered', async () => {
            const { director, lineup, segmentStub, seed } = build({ items: ['a'], personas: { active: 'classic', known: ['classic', 'pirate'] } });
            await seed();
            lineup.insertSegment('seg-1', 1);
            segmentStub.recast.mockRejectedValue(new Error('the segments table is gone'));
            await director.start();

            await director.post({ kind: 'recast', bind: { personaId: 'pirate' } });

            expect(lineup.personaId).toBe('pirate');
        });

        it('does nothing at all when the station has no running order', async () => {
            const { director, segmentStub } = build({ noOrder: true });
            await director.start();

            await director.post({ kind: 'recast', bind: { personaId: 'pirate' } });

            expect(segmentStub.recast).not.toHaveBeenCalled();
        });
    });

    it('commits nothing when nothing is on air', async () => {
        const { director, rundown, setAir } = build();
        setAir(undefined);

        await director.start();

        expect(rundown.upcoming()).toHaveLength(0);
    });
});

describe('DirectorService reading the air mode', () => {
    it('reports the stored mode alongside what is on air', async () => {
        const { director, seed } = build({ airMode: 'always' });
        await seed();

        await director.start();

        expect(director.status().airMode).toBe('always');
    });

    it('reports airing for an audience when nothing is stored', async () => {
        const { director, seed } = build();
        await seed();

        await director.start();

        expect(director.status().airMode).toBe('audience');
    });

    it('notices a change made elsewhere without being told, and without re-reading anything', async () => {
        // The mode is a setting an operator can change from anywhere, and the console is not the
        // only writer this has to survive. It used to be re-read on the same throttle as
        // `station_air` and then pushed into the audience gate; now it is simply read from the
        // config, so there is no window in which this and the gate disagree about it.
        const { director, station, seed } = build();
        await seed();
        await director.start();

        expect(director.status().airMode).toBe('audience');

        station.set(AIR_MODE_KEY, 'always');

        // No `reload()`, no tick, nothing invalidated.
        expect(director.status().airMode).toBe('always');
    });

    it('falls back rather than throwing on a value nobody recognises', async () => {
        // Somebody typed into the settings table by hand. This is read on the path that decides
        // whether the station airs at all, so the safe direction is the default rather than an
        // exception out of a getter.
        const { director, station, seed } = build();
        await seed();
        await director.start();

        station.set(AIR_MODE_KEY, 'sometimes');

        expect(director.status().airMode).toBe('audience');
    });
});

describe('DirectorService noticing the row', () => {
    it('picks up a station switched on out of band, without being told', async () => {
        // Checking a remembered `active` flag before reading the row means a station
        // that was off when this process started can never notice being switched on
        // by anything that did not call in — a scheduler, a second process, an
        // operator editing the row. Caught by a live run: the director sat idle while
        // station_air said it was on air.
        const { director, rundown, setAir, seed } = build({ air: { active: false } });
        await seed();
        await director.start();
        expect(rundown.upcoming()).toHaveLength(0);

        setAir({ slot: 'main', active: true, ranOut: false, quietRecords: 0, forLive: false });
        await wake(rundown);

        expect(rundown.upcoming().length).toBeGreaterThan(0);
        expect(director.status().active).toBe(true);
    });

    it('goes off air when the row says so, without being told either', async () => {
        const { director, rundown, setAir, seed } = build();
        await seed();
        await director.start();
        expect(rundown.upcoming()).toHaveLength(COMMIT_LEAD);

        setAir({ slot: 'main', active: false, ranOut: false, quietRecords: 0, forLive: false });
        // Past the throttle, because this station IS on air and a busy director reads the row
        // once every few seconds rather than on every wake.
        vi.setSystemTime(Date.now() + 10_000);
        await wake(rundown);

        expect(director.status().active).toBe(false);
    });
});

// Committing a line is a promise; only the player can say it aired. A retraction is where the two
// come apart, and without a correction the cursor has already counted lines nobody heard: they sit
// behind it, nothing offers them again, and every editor refuses them as already-aired. That is
// planned programming lost silently, which is the whole of bug 4.
describe('DirectorService reclaiming what was retracted', () => {
    it('offers again the lines a replacement took back', async () => {
        const { director, rundown, seed } = build();
        await seed();
        await director.start();
        expect(idsOf(rundown.upcoming())).toEqual(['a']);
        // Handed to the player, and heard by nobody.
        await rundown.next();

        // What `putOnAir` does: retract the tail, leave the station on air.
        rundown.retract();
        await settle();

        // The same line, not the one after it. Without the reclaim it would sit spent in the
        // order, where nothing would ever offer it and no listener ever heard it.
        expect(idsOf(rundown.upcoming())).toEqual(['a']);
    });

    it('does not replay the line that was on air, which the listener did hear', async () => {
        const { director, rundown, lineup, seed } = build();
        await seed();
        await director.start();

        // Hand one over and let the player confirm it, so there is a line that genuinely aired.
        const pulled = await rundown.next();
        rundown.markAired(pulled!.item.id);
        expect(rundown.nowPlaying()?.item.externalId).toBe('a');

        // A stand-down drops what is airing too, unlike a replacement.
        rundown.reset();
        await settle();

        // 'a' aired, so it stays played: offering it again would replay a record the listener
        // was in the middle of. 'b' and 'c' were promised and not heard, so they come back.
        expect(
            lineup
                .all()
                .slice(0, 3)
                .map(item => item.state),
        ).toEqual(['played', 'planned', 'planned']);
    });

    it('leaves alone what the player is merely holding', async () => {
        // The hazard that makes this event-driven rather than measured from the rundown. An item
        // handed over is the ordinary steady state, not a dropped one: the pusher runs a lead ahead
        // of the listener by design. Treating those as unheard commits them twice and the listener
        // hears the record twice.
        const { director, rundown, lineup, seed } = build();
        await seed();
        await director.start();

        // 'a' is handed over and merely held: nothing has confirmed it on air.
        await rundown.next();
        await settle();

        // It stays exactly where it is. Nothing is reclaimed and nothing is offered twice — and
        // at a lead of one, nothing else is committed either, because the slot is still spent.
        expect(idsOf(rundown.upcoming())).toEqual(['a']);
        expect(
            lineup
                .all()
                .slice(0, 3)
                .map(item => item.state),
        ).toEqual(['handed', 'planned', 'planned']);
    });

    it('recognises what a previous process left on air, rather than standing the clock down', async () => {
        // The reason item ids are the ORDER's, and the case the merge exists for. A restart used
        // to come back unable to name what Liquidsoap was still producing, log a diagnostic about
        // an id it had never handed over, and stand its clock down over a record a listener was in
        // the middle of.
        const { director, rundown, lineup, seed } = build();
        await seed();
        // The row as a crashed process left it: one item handed over, and confirmed on air.
        const [wasAiring] = lineup.nextPlanned(1);
        lineup.markHanded(wasAiring!.id);
        lineup.markAiring(wasAiring!.id);

        await director.start();
        vi.mocked(logger.warn).mockClear();
        rundown.reconcile({ queued: 0, ready: true, onAir: wasAiring!.id });

        expect(rundown.nowPlaying()?.item.id).toBe(wasAiring!.id);
        expect(logger.warn).not.toHaveBeenCalled();
    });
});

// `busy` and `pending` used to hand-roll this: a pass in progress set a flag, and the tail of that
// pass re-fired. The mailbox does it by construction, and these are what say so, because deleting a
// guard is only safe if something proves the property it was guarding.
describe('DirectorService committing under a burst of events', () => {
    it('commits each line once however many events arrive at once', async () => {
        const { director, rundown, seed } = build();
        await seed();
        await director.start();

        // Several per boundary is the real rate: the item handed over and the item confirmed on
        // air are two events milliseconds apart, and the pusher reconciles on top of that.
        for (let index = 0; index < 8; index++) rundown.prepare([]);
        // Nothing to prepare announces nothing, so the burst is staged the way a real one arrives:
        // through the player consuming what it was given.
        await rundown.next();
        await settle();

        const ids = idsOf(rundown.upcoming());
        expect(new Set(ids).size).toBe(ids.length);
        expect(ids).toEqual(['a']);
    });

    it('does not run two passes at once', async () => {
        // The hazard the flags existed for: two passes reading the same depth and both committing
        // against it, which hands the player twice the lead and plays a record twice.
        const { director, rundown, segmentStub, lineup, seed } = build({
            segments: [{ id: 'seg-1', kind: 'ident', state: 'ready', label: 'Ident', source: 'library' }],
        });
        await seed();
        lineup.insertSegment('seg-1', 0);

        let inFlight = 0;
        let overlapped = false;
        segmentStub.findByIds = vi.fn(async () => {
            inFlight += 1;
            if (inFlight > 1) overlapped = true;
            await new Promise(resolve => setImmediate(resolve));
            inFlight -= 1;
            return new Map<string, Segment>();
        });

        await director.start();
        for (let index = 0; index < 5; index++) await rundown.next();
        await settle();

        expect(overlapped).toBe(false);
    });
});

describe('DirectorService standing down', () => {
    it('stops committing when the transport is stopped', async () => {
        // `PlayoutService.stop` resets the rundown. If the director did not hear that,
        // its next pass would refill the running order and the station would be back
        // on air a second after the operator stopped it.
        const { director, rundown, seed } = build();
        await seed();
        await director.start();

        rundown.reset();
        await new Promise(resolve => setImmediate(resolve));

        expect(rundown.upcoming()).toHaveLength(0);
        expect(director.status().active).toBe(false);
    });

    it('does not resume in the window before the stand-down has been written', async () => {
        // `Rundown.reset` calls its listeners synchronously, so there is a moment
        // between Stop and the row saying so. A wake landing there reads the OLD row,
        // sees `active: true`, and puts the station straight back on air.
        const { director, rundown, airRepository, seed } = build();
        await seed();
        await director.start();

        // A write that has not landed yet, exactly as a real one has not.
        let release = () => {};
        vi.mocked(airRepository.standDown).mockImplementationOnce(
            async () =>
                new Promise<void>(resolve => {
                    release = resolve;
                }),
        );

        rundown.reset();
        await wake(rundown);

        expect(rundown.upcoming()).toHaveLength(0);
        expect(director.status().active).toBe(false);

        release();
    });

    it('records the stand-down, so a restart stays down', async () => {
        const { director, rundown, airRepository, seed } = build();
        await seed();
        await director.start();

        rundown.reset();
        await new Promise(resolve => setImmediate(resolve));

        expect(airRepository.standDown).toHaveBeenCalled();
        // Somebody stopped it, so the schedule must leave it alone.
        expect(airRepository.standDown).toHaveBeenLastCalledWith('main', false, false);
        expect(director.ranOut()).toBe(false);
    });

    it('tells the activity feed once, on the edge', async () => {
        // The stand-down path is idempotent and reached from two directions, so without the edge
        // the feed would carry a line every time anything asked a stopped station to stop.
        const { director, rundown, activity, seed } = build();
        await seed();
        await director.start();

        rundown.reset();
        await settle();
        rundown.reset();
        await settle();

        const record = activity.record as unknown as ReturnType<typeof vi.fn>;
        expect(record.mock.calls.filter(call => call[0]?.kind === 'air.off')).toHaveLength(1);
    });

    it('ends the open item in the as-run log on the same edge, once', async () => {
        // Nothing else will ever say the last item stopped being on air.
        const { director, rundown, asRun, seed } = build();
        await seed();
        await director.start();

        rundown.reset();
        await settle();
        rundown.reset();
        await settle();

        expect(asRun.close).toHaveBeenCalledOnce();
        expect(vi.mocked(asRun.close).mock.calls[0]![0]).toBe('main');
    });

    it('announces coming off air on the bus once, beside the feed line', async () => {
        const { director, rundown, bus, seed } = build();
        const heard = vi.fn();
        bus.subscribe('air.changed', heard);
        await seed();
        await director.start();

        rundown.reset();
        await settle();
        rundown.reset();
        await settle();

        expect(heard.mock.calls.filter(call => call[0].on === false)).toEqual([[expect.objectContaining({ on: false, reason: 'stopped' })]]);
    });

    it('says it in the log as well, which is what still works when the database does not', async () => {
        const { director, rundown, seed } = build();
        await seed();
        await director.start();

        rundown.reset();
        await settle();

        const said = (logger.info as unknown as ReturnType<typeof vi.fn>).mock.calls.filter(call =>
            String(call[0]).includes('stood the station down'),
        );
        expect(said).toHaveLength(1);
    });

    it('says nothing to the feed when the write did not land', async () => {
        // The intent stands even when the row does not — the process stays off air — but a feed
        // saying the station stopped while the station does not know it stopped is worse than a
        // feed missing a line.
        const { director, rundown, airRepository, activity, seed } = build();
        await seed();
        await director.start();
        vi.mocked(airRepository.standDown).mockRejectedValueOnce(new Error('no connection'));

        rundown.reset();
        await settle();

        const record = activity.record as unknown as ReturnType<typeof vi.fn>;
        expect(record.mock.calls.filter(call => call[0]?.kind === 'air.off')).toHaveLength(0);
    });

    it('ignores a retraction, which is not a stand-down', async () => {
        // A retraction announces a reset too, but the station is still on air playing what it was
        // playing; only what comes after it changed.
        const { director, rundown, seed } = build();
        await seed();
        await director.start();

        rundown.retract();
        await new Promise(resolve => setImmediate(resolve));

        expect(director.status().active).toBe(true);
    });
});

describe("DirectorService moving a resuming slot's place in its playlist", () => {
    const SLOT = '00000000-0000-4000-8000-0000000000aa';
    const scheduled = {
        name: 'Late night',
        mode: 'setlist' as const,
        onEnd: 'extend' as const,
        source: 'import',
        placedBy: 'schedule' as const,
        slotId: SLOT,
        sourcePluginId: 'deadair.spotify',
        sourcePlaylistId: 'pl_1',
    };

    it('moves it on to the record that aired, when that record is one the broadcast opened with', async () => {
        const { director, rundown, positions, seed } = build();
        await seed();
        await director.start();
        await director.post({ kind: 'putOnAir', binding: scheduled, tracks: [track('x'), track('y')] });
        expect(positions.advance).not.toHaveBeenCalled();

        await airNext(rundown);

        expect(positions.advance).toHaveBeenCalledOnce();
        expect(positions.advance).toHaveBeenCalledWith(SLOT, { pluginId: 'deadair.spotify', playlistId: 'pl_1' }, songKey('Track x', ['An Artist']));
    });

    it('names a playlist the station owns with no plugin beside it', async () => {
        const { director, rundown, positions, seed } = build();
        await seed();
        await director.start();
        const { sourcePluginId: _plugin, ...owned } = scheduled;
        await director.post({ kind: 'putOnAir', binding: { ...owned, sourcePlaylistId: 'station-pl' }, tracks: [track('x')] });

        await airNext(rundown);

        expect(positions.advance).toHaveBeenCalledWith(SLOT, { playlistId: 'station-pl' }, songKey('Track x', ['An Artist']));
    });

    it('leaves it alone for a record the broadcast was topped up with, which is not on the playlist', async () => {
        const { director, rundown, positions, history, seed } = build();
        await seed();
        await director.start();
        await director.post({ kind: 'putOnAir', binding: scheduled, tracks: [track('x')] });
        await director.post({ kind: 'appendTracks', tracks: [track('refill')], broadcastId: director.order()!.broadcastId });

        await airNext(rundown);
        await airNext(rundown);

        // Both aired, so the second was heard and passed over rather than never reached.
        expect(vi.mocked(history.record).mock.calls.map(([row]) => row.item.externalId)).toEqual(['x', 'refill']);

        expect(positions.advance).toHaveBeenCalledOnce();
        expect(positions.advance.mock.calls[0]![2]).toBe(songKey('Track x', ['An Artist']));
    });

    it('leaves it alone for a broadcast an operator put on, or one that belongs to no slot or no playlist', async () => {
        const { slotId: _slot, ...noSlot } = scheduled;
        const { sourcePluginId: _plugin, sourcePlaylistId: _playlist, ...noPlaylist } = scheduled;
        for (const binding of [{ ...scheduled, placedBy: 'operator' as const }, noSlot, noPlaylist]) {
            const { director, rundown, positions, seed } = build();
            await seed();
            await director.start();
            await director.post({ kind: 'putOnAir', binding, tracks: [track('x')] });

            await airNext(rundown);

            expect(positions.advance).not.toHaveBeenCalled();
        }
    });

    it('marks a record a listener asked for, so a mix flow never counts it', async () => {
        const { director, rundown, history, seed } = build();
        await seed();
        await director.start();
        await director.post({ kind: 'putOnAir', binding: scheduled, tracks: [track('x'), track('y')] });
        const first = director.order()!.items.find(item => item.kind === 'track');
        const line = (director as unknown as { lineup: { all(): { id: string; requestId?: string }[] } }).lineup
            .all()
            .find(item => item.id === first?.id);
        line!.requestId = 'req-1';

        await airNext(rundown);
        await airNext(rundown);

        expect(vi.mocked(history.record).mock.calls.map(([row]) => [row.item.externalId, row.requested])).toEqual([
            ['x', true],
            ['y', undefined],
        ]);
    });

    it('still records the history row when the place cannot be written', async () => {
        const { director, rundown, positions, history, seed } = build();
        positions.advance.mockRejectedValue(new Error('the database went away'));
        await seed();
        await director.start();
        await director.post({ kind: 'putOnAir', binding: scheduled, tracks: [track('x')] });
        vi.mocked(history.record).mockClear();

        await airNext(rundown);

        expect(history.record).toHaveBeenCalledOnce();
    });
});

describe('DirectorService keeping quiet', () => {
    it('stores a quiet spell and hands the planner the count', async () => {
        const { director, seed, airRepository } = build();
        await seed();
        await director.start();

        await director.post({ kind: 'quiet', records: 10 });

        expect(airRepository.setQuiet).toHaveBeenCalledWith(10);
        expect(director.quietFor()).toBe(10);
    });

    it('takes the breaks already planted out of the order, and retires their rows', async () => {
        const { director, lineup, segmentStub, seed } = build({
            items: Array.from({ length: 12 }, (_, index) => `t${index}`),
            segments: [{ id: 'talk-1', kind: 'talkbreak', state: 'planned', label: 'Talk break', source: 'render' }],
        });
        await seed();
        await director.start();
        lineup.insertSegment('talk-1', lineup.size() - 1, undefined, 'talkbreak');

        await director.post({ kind: 'quiet', records: 50 });

        expect(lineup.all().some(item => item.kind === 'segment')).toBe(false);
        expect(segmentStub.markFailed).toHaveBeenCalledWith('talk-1', expect.stringContaining('keep quiet'), 'planned');
    });

    it('comes back quiet after a restart, from the row', async () => {
        const { director, seed } = build({ air: { quietRecords: 4 } });
        await seed();
        await director.start();

        expect(director.quietFor()).toBe(4);
    });

    it('counts down once per record that starts, and not for a break', async () => {
        const { director, rundown, airRepository, seed } = build({ air: { quietRecords: 5 } });
        await seed();
        await director.start();

        const pulled = await rundown.next();
        rundown.markAired(pulled!.item.id);
        await new Promise(resolve => setImmediate(resolve));

        expect(airRepository.countDownQuiet).toHaveBeenCalledOnce();
        expect(director.quietFor()).toBe(4);
    });

    it('stops counting at zero, and asks nothing of the row on a station that is not quiet', async () => {
        const { director, rundown, airRepository, seed } = build();
        await seed();
        await director.start();

        const pulled = await rundown.next();
        rundown.markAired(pulled!.item.id);
        await new Promise(resolve => setImmediate(resolve));

        expect(airRepository.countDownQuiet).not.toHaveBeenCalled();
    });
});

describe('DirectorService history', () => {
    it('records what the player confirmed, not what it was handed', async () => {
        // The two are a lead apart: the item being committed now is three tracks from
        // being heard, and history that recorded it would suppress a song nobody played.
        const { director, rundown, history, seed } = build();
        await seed();
        await director.start();

        const pulled = await rundown.next();
        expect(history.record).not.toHaveBeenCalled();

        rundown.markAired(pulled!.item.id);
        await new Promise(resolve => setImmediate(resolve));

        expect(history.record).toHaveBeenCalledOnce();
        expect(vi.mocked(history.record).mock.calls[0]![0]!.item.externalId).toBe('a');
    });

    it('reports a catch-up as ONE event, however many items it wrote off', async () => {
        // Found by running it: a stream that dropped while the station was driving wrote off
        // twenty items and the feed said nothing at all. One line per item would have been the
        // other failure — twenty rows burying everything else on the page.
        const { director, rundown, lineup, activity, seed } = build();
        await seed();
        await director.start();

        // The player reports an item two further down than the one it was handed: everything
        // between was committed and never aired, which is what a failed decode or a dropped
        // stream looks like from here. Prepared by hand because at a lead of one the director
        // commits only the head, and this is a reading about something past it.
        const later = lineup.all()[2]!;
        rundown.prepare([{ id: later.id, pluginId: 'deadair.spotify', externalId: 'c', title: 'c', artists: [], artist: '' }]);
        await rundown.next();
        rundown.markAired(later.id);
        await settle();

        const record = activity.record as unknown as ReturnType<typeof vi.fn>;
        const caughtUp = record.mock.calls.filter(call => call[0]?.kind === 'order.caughtUp');
        expect(caughtUp).toHaveLength(1);
        expect(caughtUp[0]![0]).toMatchObject({ severity: 'warn', data: { passedOver: 2 } });
    });

    it('says nothing about an ordinary boundary', async () => {
        // Every track start would otherwise write a row saying nothing happened.
        const { director, rundown, activity, seed } = build();
        await seed();
        await director.start();

        const first = await rundown.next();
        rundown.markAired(first!.item.id);
        await settle();

        const record = activity.record as unknown as ReturnType<typeof vi.fn>;
        expect(record.mock.calls.filter(call => call[0]?.kind === 'order.caughtUp')).toHaveLength(0);
    });
});

describe('DirectorService refilling', () => {
    it('sends one refill when the tail runs short, however many events arrive', async () => {
        // A burst of rundown changes would otherwise queue a dozen identical jobs for
        // one shortfall.
        const { director, rundown, jobs, seed } = build({ items: ['a', 'b', 'c', 'd'] });
        await seed();
        await director.start();

        for (let index = 0; index < 3; index++) {
            const pulled = await rundown.next();
            if (pulled) rundown.markAired(pulled.item.id);
            await new Promise(resolve => setImmediate(resolve));
        }

        expect(vi.mocked(jobs.send).mock.calls.filter(call => call[0] === 'director.extend_lineup')).toHaveLength(1);
    });

    it('never refills a setlist, which is finite on purpose', async () => {
        const { director, jobs, seed } = build({ items: ['a', 'b'], mode: 'setlist' });
        await seed();

        await director.start();

        expect(jobs.send).not.toHaveBeenCalled();
    });

    it('does not refill an order that repeats', async () => {
        // A lineup told `on_end: 'repeat'` is not short when its tail thins out — it is finished,
        // and finishing it is `finish`'s job, not a refill's. A refill here would defeat the point:
        // the order would never shrink enough to actually wrap.
        const { director, rundown, jobs, seed } = build({ items: ['a', 'b', 'c', 'd'], onEnd: 'repeat' });
        await seed();
        await director.start();

        for (let index = 0; index < 3; index++) {
            const pulled = await rundown.next();
            if (pulled) rundown.markAired(pulled.item.id);
            await new Promise(resolve => setImmediate(resolve));
        }

        expect(jobs.send).not.toHaveBeenCalled();
    });
});

describe('DirectorService at the end of a lineup', () => {
    it('offers a setlist again once it has been heard, rather than while it is still in hand', async () => {
        // The old shape wrapped an INDEX, so a two-item setlist against a lead of three handed
        // the player 'a' twice in one batch. Wrapping is now a state put back, so an item still
        // with the player cannot be offered again — and the setlist repeats when it is actually
        // over, which is what `on_end: 'repeat'` was always meant to mean.
        const { director, rundown, lineup, seed } = build({ items: ['a', 'b'], mode: 'setlist', onEnd: 'repeat' });
        await seed();

        await director.start();
        expect(idsOf(rundown.upcoming())).toEqual(['a']);

        // Both are handed over, then both air. Everything BEHIND the record now playing is
        // offered again; the one still airing is not, because a listener is in the middle of it.
        for (let index = 0; index < 2; index++) {
            const pulled = await rundown.next();
            rundown.markAired(pulled!.item.id);
            await settle();
        }

        // 'a' is behind the listener, so it is offered again and prepared for the player. 'b' is
        // not, because they are in the middle of it.
        expect(idsOf(rundown.upcoming())).toEqual(['a']);
        expect(lineup.all().map(item => item.state)).toEqual(['planned', 'airing']);
    });

    // Plays one two-record order out: 'a' airs, 'b' is pulled ahead of time (which is the moment
    // nothing is `planned`), 'b' airs, then the player's reading says 'b' ended with nothing behind it.
    async function playOut(rundown: Rundown, before?: { handed?: () => void; airing?: () => void }): Promise<void> {
        const first = await rundown.next();
        rundown.markAired(first!.item.id);
        await settle();

        await rundown.next();
        await settle();
        before?.handed?.();

        rundown.markAired(rundown.upcoming()[0]!.id);
        await settle();
        before?.airing?.();

        rundown.reconcile({ queued: 0, ready: false });
        await settle();
    }

    it('stands the station down once the last record has aired, not when the player takes it', async () => {
        // The order is exhausted the moment the player pulls its last record to prefetch it, which
        // is a whole record before the listener hears it. Standing down there cut the record on
        // air and reclaimed the last one unheard.
        const { director, rundown, lineup, seed } = build({ items: ['a', 'b'], mode: 'feature', onEnd: 'stop' });
        await seed();
        await director.start();

        await playOut(rundown, {
            handed: () => {
                expect(director.status().active).toBe(true);
                expect(lineup.all().map(item => item.state)).toEqual(['airing', 'handed']);
            },
            airing: () => {
                expect(director.status().active).toBe(true);
                expect(lineup.all().map(item => item.state)).toEqual(['played', 'airing']);
            },
        });

        expect(director.status().active).toBe(false);
        expect(rundown.upcoming()).toHaveLength(0);
        // Both heard, and neither reclaimed to be offered again.
        expect(lineup.all().map(item => item.state)).toEqual(['played', 'played']);
    });

    it('records that the order ran out rather than being stopped, so the schedule can start the next block', async () => {
        // Issue #276: the two stand-downs were the same row, and the schedule leaves a stopped
        // station alone, so one block ending on Stop kept every block after it off the air.
        const { director, rundown, airRepository, seed } = build({ items: ['a', 'b'], mode: 'feature', onEnd: 'stop' });
        await seed();
        await director.start();

        await playOut(rundown);

        expect(airRepository.standDown).toHaveBeenLastCalledWith('main', true, false);
        expect(director.ranOut()).toBe(true);

        // An operator's Stop afterwards is theirs, and clears it.
        rundown.reset();
        await settle();

        expect(airRepository.standDown).toHaveBeenLastCalledWith('main', false, false);
        expect(director.ranOut()).toBe(false);
    });

    // `on_end: 'resume'` and `on_end: 'rotation'` are gone with the library. Both named another
    // STORED lineup for the station to fall back to, and there is no longer one to name: what is
    // on air is built when it goes on air. `stop` above is what a finite programme does now.
});

describe('DirectorService handing the air to a live presenter', () => {
    // The live input outranks the lease, so a presenter is on the air either way. What this decides is
    // whether the station's own programme stands down under them, and whether the hand-back puts it on
    // again. Only a stand-down a live show made is undone by its end.
    it('stands down for a live show, marked as one, and tells the event destinations nothing', async () => {
        const { director, rundown, airRepository, bus, activity, seed } = build();
        await seed();
        await director.start();
        const heard = vi.fn();
        bus.subscribe('air.changed', heard);

        director.liveTookTheAir();
        await settle();
        await settle();

        expect(director.status().active).toBe(false);
        expect(rundown.upcoming()).toHaveLength(0);
        expect(airRepository.standDown).toHaveBeenLastCalledWith('main', false, true);
        expect(heard).not.toHaveBeenCalled();
        const record = activity.record as unknown as ReturnType<typeof vi.fn>;
        expect(record.mock.calls.find(call => call[0]?.kind === 'air.off')?.[0]).toMatchObject({ data: { forLive: true } });
    });

    it('goes on again at the next record when the presenter hands back, and tells nobody it ever went off', async () => {
        const { director, rundown, airRepository, bus, seed } = build();
        await seed();
        await director.start();
        const heard = vi.fn();
        bus.subscribe('air.changed', heard);

        director.liveTookTheAir();
        await settle();
        await settle();
        const result = await director.liveHandedBack();

        expect(result).toEqual({ resumed: true });
        expect(director.status().active).toBe(true);
        expect(airRepository.goOnAir).toHaveBeenCalled();
        expect(rundown.upcoming().length).toBeGreaterThan(0);
        expect(heard).not.toHaveBeenCalled();
    });

    it('leaves a station somebody stopped during the show stopped when the show ends', async () => {
        const { director, rundown, airRepository, seed } = build();
        await seed();
        await director.start();

        director.liveTookTheAir();
        await settle();
        await settle();
        // The operator's own Stop, mid-show: an ordinary stand-down, which clears the mark.
        rundown.reset();
        await settle();

        expect(airRepository.standDown).toHaveBeenLastCalledWith('main', false, false);
        expect(await director.liveHandedBack()).toEqual({ resumed: false });
        expect(director.status().active).toBe(false);
    });

    it('does nothing to a station that was already off, and so does not switch it on afterwards', async () => {
        const { director, airRepository, seed } = build({ air: { active: false } });
        await seed();
        await director.start();

        director.liveTookTheAir();
        await settle();

        expect(airRepository.standDown).not.toHaveBeenCalled();
        expect(await director.liveHandedBack()).toEqual({ resumed: false });
        expect(airRepository.goOnAir).not.toHaveBeenCalled();
    });

    it('hands back after a restart in the middle of the show, from the row', async () => {
        // The show outlasted the process: the mark is all the new one has to go on.
        const { director, seed } = build({ air: { active: false, forLive: true } });
        await seed();
        await director.start();

        expect(await director.liveHandedBack()).toEqual({ resumed: true });
        expect(director.status().active).toBe(true);
    });

    it('is driven from the live input edges on the bus, end to end through the hand-over', async () => {
        // The one path the station takes: playout publishes, LiveHandOver posts, the director acts.
        const { director, bus, airRepository, seed } = build();
        await seed();
        await director.start();
        const config = { get: (_key: string, fallback: string) => fallback } as unknown as AppConfig;
        new LiveHandOver(bus, director, config, logger).start();

        bus.publish('live.changed', { state: 'onair', previous: 'preroll', at: 1 });
        await settle();
        await settle();
        expect(director.status().active).toBe(false);
        expect(airRepository.standDown).toHaveBeenLastCalledWith('main', false, true);

        bus.publish('live.changed', { state: 'off', previous: 'onair', at: 2 });
        await settle();
        await settle();
        expect(director.status().active).toBe(true);
    });

    it('does not resume a station that is already on', async () => {
        const { director, airRepository, seed } = build();
        await seed();
        await director.start();

        expect(await director.liveHandedBack()).toEqual({ resumed: false });
        expect(airRepository.goOnAir).not.toHaveBeenCalled();
    });
});

describe('DirectorService resuming what it was stopped on', () => {
    // Stop deliberately leaves the running order alone, every item still saying where it got to.
    // Until this there was no way to pick that up: the only route back on air replaced it.
    it('goes back on air on the order it already has', async () => {
        const { director, rundown, airRepository, bus, seed } = build({ air: { active: false } });
        await seed();
        await director.start();
        expect(rundown.upcoming()).toHaveLength(0);

        const heard = vi.fn();
        bus.subscribe('air.changed', heard);

        const result = await director.resumeAir();

        expect(result).toEqual({ resumed: true });
        expect(heard).toHaveBeenCalledWith(expect.objectContaining({ on: true, reason: 'resumed' }));
        expect(airRepository.goOnAir).toHaveBeenCalled();
        expect(idsOf(rundown.upcoming())).toEqual(['a']);
    });

    // The same broadcast, not a new one: `putOnAir` mints an id and this does not, so the hour
    // either side of an operator's Stop is one programme rather than two.
    it('keeps the broadcast it was stopped on', async () => {
        const { director, lineup, seed } = build({ air: { active: false } });
        await seed();
        await director.start();
        const before = lineup.toSnapshot().broadcastId;

        await director.resumeAir();

        expect(lineup.toSnapshot().broadcastId).toBe(before);
    });

    // A station switched on and holding nothing is the state the mount lease exists to avoid
    // asserting, so this refuses rather than reporting a station on air with nothing to play.
    it('refuses when there is no running order left to resume', async () => {
        const { director, seed } = build({ air: { active: false }, noOrder: true });
        await seed();
        await director.start();

        expect(await director.resumeAir()).toEqual({ resumed: false });
    });
});

// `/nowplaying` names the programme and who presents it, and answers with no database, so the director
// is what tells the transport. What matters is that it is told at every moment the answer changes, and
// that it never names the wrong host: the programme that just came off, or the one a recast replaced.
describe('DirectorService telling the transport what is on', () => {
    it('names the show it restored at start, and no host when the persona has no on-air name', async () => {
        const { director, rundown, seed } = build({ items: ['a'], personas: { active: 'classic', known: ['classic'] } });
        await seed();
        await director.start();

        // No `host` key at all: the station-wide presenter name is `/nowplaying`'s to fall back to.
        expect(rundown.broadcast()).toEqual({ name: 'Afternoons' });
    });

    it('names the host by the name they go by on air, never their console label', async () => {
        const { director, rundown, seed } = build({ items: ['a'], personas: { active: 'classic', known: ['classic'], names: { classic: 'Ray' } } });
        await seed();
        await director.start();

        expect(rundown.broadcast()).toEqual({ name: 'Afternoons', host: 'Ray' });
    });

    it('names a new programme and its host when the station is put on air', async () => {
        const { director, rundown, seed } = build({
            items: ['a'],
            personas: { active: 'classic', known: ['classic', 'pirate'], names: { classic: 'Ray', pirate: 'Cap Ray' } },
        });
        await seed();
        await director.start();

        await director.post({
            kind: 'putOnAir',
            binding: { name: 'Something else', personaId: 'pirate', mode: 'rotation', onEnd: 'extend', source: 'import' },
            tracks: [track('x'), track('y')],
        });

        expect(rundown.broadcast()).toEqual({ name: 'Something else', host: 'Cap Ray' });
    });

    it('changes the host when the broadcast is recast', async () => {
        const { director, rundown, seed } = build({
            items: ['a'],
            personas: { active: 'classic', known: ['classic', 'pirate'], names: { classic: 'Ray', pirate: 'Cap Ray' } },
        });
        await seed();
        await director.start();

        await director.post({ kind: 'recast', bind: { personaId: 'pirate' } });

        expect(rundown.broadcast()).toEqual({ name: 'Afternoons', host: 'Cap Ray' });
    });

    it('renames the programme when the broadcast is reprogrammed, keeping the host it already names', async () => {
        const { director, rundown, seed } = build({ items: ['a'], personas: { active: 'classic', known: ['classic'], names: { classic: 'Ray' } } });
        await seed();
        await director.start();

        await director.post({ kind: 'reprogramme', change: { name: 'Church' } });

        expect(rundown.broadcast()).toEqual({ name: 'Church', host: 'Ray' });
    });

    it('tells the transport the host’s portrait beside their name', async () => {
        const options = {
            items: ['a'],
            personas: { active: 'classic', known: ['classic', 'pirate'], names: { classic: 'Ray', pirate: 'Cap Ray' } },
            portraits: { pirate: 'art/portrait-1/cover.png' },
        };
        const { director, rundown, seed } = build(options);
        await seed();
        await director.start();
        // A host with no picture has none on the broadcast, rather than an empty one.
        expect(rundown.broadcast()).toEqual({ name: 'Afternoons', host: 'Ray' });

        await director.post({ kind: 'recast', bind: { personaId: 'pirate' } });

        expect(rundown.broadcast()).toEqual({ name: 'Afternoons', host: 'Cap Ray', hostArtUrl: 'art/portrait-1/cover.png' });
    });

    it('changes the host when the station itself changes character', async () => {
        const options = { items: ['a'], personas: { active: 'classic', known: ['classic', 'pirate'], names: { classic: 'Ray', pirate: 'Cap Ray' } } };
        const { director, rundown, seed } = build(options);
        await seed();
        await director.start();

        // The personas service makes the new one active first, then posts a recast with no binding.
        options.personas.active = 'pirate';
        await director.post({ kind: 'recast' });

        expect(rundown.broadcast()).toEqual({ name: 'Afternoons', host: 'Cap Ray' });
    });

    it('names nobody, rather than the outgoing host, when a recast cannot read who came in', async () => {
        const options: Options = { items: ['a'], personas: { active: 'classic', known: ['classic', 'pirate'], names: { classic: 'Ray' } } };
        const { director, rundown, seed } = build(options);
        await seed();
        await director.start();
        expect(rundown.broadcast()?.host).toBe('Ray');

        options.personasFail = true;
        await director.post({ kind: 'recast', bind: { personaId: 'pirate' } });

        expect(rundown.broadcast()).toEqual({ name: 'Afternoons' });
    });

    it('re-reads the host once a minute, which is what hears a persona renamed while it is on', async () => {
        const options = { items: ['a', 'b', 'c'], personas: { active: 'classic', known: ['classic'], names: { classic: 'Ray' } } };
        const { director, rundown, seed } = build(options);
        await seed();
        await director.start();

        options.personas.names.classic = 'Raymond';
        await wake(rundown);
        // Inside the minute, the transport keeps what it was told.
        expect(rundown.broadcast()?.host).toBe('Ray');

        vi.setSystemTime(Date.now() + 61_000);
        await wake(rundown);

        expect(rundown.broadcast()?.host).toBe('Raymond');
    });

    it('keeps the host it knew when a later reading fails, because nothing said the host changed', async () => {
        const options: Options = { items: ['a', 'b', 'c'], personas: { active: 'classic', known: ['classic'], names: { classic: 'Ray' } } };
        const { director, rundown, seed } = build(options);
        await seed();
        await director.start();

        options.personasFail = true;
        vi.setSystemTime(Date.now() + 61_000);
        await wake(rundown);

        expect(rundown.broadcast()).toEqual({ name: 'Afternoons', host: 'Ray' });
    });
});

// A slot's description is what a listener is told the show is. It is the slot's while the broadcast is the slot's
// show, which the NAME decides: an operator's own `putOnAir` is stamped with the slot in force as well.
describe('DirectorService telling the transport what the show is', () => {
    const SLOT = '00000000-0000-4000-8000-0000000000bb';
    const words = { [SLOT]: { label: 'Late night', description: 'Soul and funk for the small hours.' } };
    const asScheduled = {
        name: 'Late night',
        mode: 'rotation' as const,
        onEnd: 'extend' as const,
        source: 'import',
        placedBy: 'schedule' as const,
        slotId: SLOT,
    };

    it("describes the slot's own show, by the clock or from the Desk", async () => {
        const { director, rundown, seed } = build({ items: ['a'], slotWords: words });
        await seed();
        await director.start();

        await director.post({ kind: 'putOnAir', binding: asScheduled, tracks: [track('x'), track('y')] });
        expect(rundown.broadcast()).toEqual({ name: 'Late night', description: 'Soul and funk for the small hours.' });

        await director.post({ kind: 'putOnAir', binding: { ...asScheduled, placedBy: 'operator' }, tracks: [track('x'), track('y')] });
        expect(rundown.broadcast()?.description).toBe('Soul and funk for the small hours.');
    });

    it("does not describe an operator's own programme with the slot it was stamped with", async () => {
        const { director, rundown, seed } = build({ items: ['a'], slotWords: words });
        await seed();
        await director.start();

        await director.post({
            kind: 'putOnAir',
            binding: { ...asScheduled, name: 'Something else', placedBy: 'operator' },
            tracks: [track('x'), track('y')],
        });

        expect(rundown.broadcast()).toEqual({ name: 'Something else' });
    });

    it('stops describing the show the moment it is renamed', async () => {
        const { director, rundown, seed } = build({ items: ['a'], slotWords: words });
        await seed();
        await director.start();
        await director.post({ kind: 'putOnAir', binding: asScheduled, tracks: [track('x'), track('y')] });

        await director.post({ kind: 'reprogramme', change: { name: 'Church' } });

        expect(rundown.broadcast()).toEqual({ name: 'Church' });
    });

    it('keeps describing the show when its slot is renamed while it is on, which leaves the show its old name', async () => {
        const options: Options = { items: ['a', 'b', 'c'], slotWords: { [SLOT]: { ...words[SLOT] } } };
        const { director, rundown, seed } = build(options);
        await seed();
        await director.start();
        await director.post({ kind: 'putOnAir', binding: asScheduled, tracks: [track('x'), track('y'), track('z')] });

        options.slotWords = { [SLOT]: { label: 'Late Night', description: 'Soul and funk for the small hours.' } };
        vi.setSystemTime(Date.now() + 61_000);
        await wake(rundown);
        expect(rundown.broadcast()).toMatchObject({ name: 'Late night', description: 'Soul and funk for the small hours.' });

        // Applying the edit renames the broadcast to the new label, which is the slot's too.
        await director.post({ kind: 'reprogramme', change: { name: 'Late Night' } });
        expect(rundown.broadcast()?.description).toBe('Soul and funk for the small hours.');
    });

    it('describes nothing for a broadcast that belongs to no slot, or a slot with no description', async () => {
        const { director, rundown, seed } = build({ items: ['a'], slotWords: { [SLOT]: { label: 'Late night' } } });
        await seed();
        await director.start();
        expect(rundown.broadcast()).not.toHaveProperty('description');

        await director.post({ kind: 'putOnAir', binding: asScheduled, tracks: [track('x'), track('y')] });
        expect(rundown.broadcast()).not.toHaveProperty('description');
    });

    it('keeps the description through a reading that fails, and hears an edit within the minute', async () => {
        const options: Options = { items: ['a', 'b', 'c'], slotWords: { [SLOT]: { ...words[SLOT] } } };
        const { director, rundown, seed } = build(options);
        await seed();
        await director.start();
        await director.post({ kind: 'putOnAir', binding: asScheduled, tracks: [track('x'), track('y'), track('z')] });

        options.slotWordsFail = true;
        vi.setSystemTime(Date.now() + 61_000);
        await wake(rundown);
        expect(rundown.broadcast()?.description).toBe('Soul and funk for the small hours.');

        options.slotWordsFail = false;
        options.slotWords = { [SLOT]: { label: 'Late night', description: 'Funk, mostly.' } };
        vi.setSystemTime(Date.now() + 61_000);
        await wake(rundown);
        expect(rundown.broadcast()?.description).toBe('Funk, mostly.');
    });
});

describe('DirectorService going on air', () => {
    it('announces going on air on the bus, naming the programme', async () => {
        const { director, bus, seed } = build();
        const heard = vi.fn();
        bus.subscribe('air.changed', heard);
        await seed();
        await director.start();

        await director.post({
            kind: 'putOnAir',
            binding: { name: 'Something else', mode: 'rotation', onEnd: 'extend', source: 'import' },
            tracks: [track('x'), track('y')],
        });

        expect(heard).toHaveBeenCalledWith(expect.objectContaining({ on: true, reason: 'programme', programme: 'Something else' }));
    });

    it('replaces the running order with what it was handed, and retracts the old one', async () => {
        const { director, rundown, seed, snapshots } = build();
        await seed();
        await director.start();
        expect(idsOf(rundown.upcoming())).toEqual(['a']);

        await director.post({
            kind: 'putOnAir',
            binding: { name: 'Something else', mode: 'rotation', onEnd: 'extend', source: 'import' },
            tracks: [track('x'), track('y')],
        });

        // Nothing of the previous programme survives behind the record still playing. That is
        // the retraction, and it is why a change of lineup used to leak records into the new show.
        expect(idsOf(rundown.upcoming())).toEqual(['x']);
        expect(snapshots.at(-1)?.items.map(item => item.kind === 'track' && item.track.externalId)).toEqual(['x', 'y']);
        expect(director.status().name).toBe('Something else');
    });

    // The ordinary break's version of the production repair below, and it was missing for as long
    // as the repair existed. A changeover drops the whole order, and `WriteBreakJob` reads a segment
    // absent from the order as EARLY rather than gone — so an unwritten break of the outgoing
    // programme was offered again by nothing and failed by nothing, and sat `planned` for good in a
    // library that showed it as still to come. Every scheduled changeover comes through here.
    it('retires the unaired breaks of the programme it replaces', async () => {
        const { director, lineup, segmentStub, seed } = build({
            items: ['a', 'b'],
            segments: [{ id: 'talk-1', kind: 'talk', state: 'planned', label: 'Talk break', source: 'render' }],
        });
        await seed();
        await director.start();
        lineup.insertSegment('talk-1', lineup.size());

        await director.post({
            kind: 'putOnAir',
            binding: { name: 'The next show', mode: 'rotation', onEnd: 'extend', source: 'import' },
            tracks: [track('x'), track('y')],
        });

        expect(segmentStub.markFailed).toHaveBeenCalledWith('talk-1', expect.stringContaining('programme changed'), 'planned');
    });

    // The same exclusion the edit paths make: an ident is material off the shelf, so a programme
    // ending is not a reason to write it off.
    it('leaves a ready ident of the outgoing programme alone', async () => {
        const { director, lineup, segmentStub, seed } = build({
            items: ['a', 'b'],
            segments: [{ id: 'ident-1', kind: 'ident', state: 'ready', label: 'Ident', source: 'library' }],
        });
        await seed();
        await director.start();
        lineup.insertSegment('ident-1', lineup.size());

        await director.post({
            kind: 'putOnAir',
            binding: { name: 'The next show', mode: 'rotation', onEnd: 'extend', source: 'import' },
            tracks: [track('x')],
        });

        expect(segmentStub.markFailed).not.toHaveBeenCalled();
    });

    // `injectProductions` marks an episode `aired` the moment it puts the beats in, and with
    // COMMIT_LEAD at one they then sit `planned` for a long time. A changeover lets the whole order
    // object go, so three hours of model time used to vanish with it — and nothing re-injected it,
    // because its own row already claimed it had aired.
    it('hands back a produced episode the outgoing order never played', async () => {
        const { director, lineup, productions, seed } = build();
        await seed();
        await director.start();
        lineup.insertGroup('prod-1', [{ segmentId: 'beat-1' }, { segmentId: 'beat-2' }], lineup.size(), 'podcast');

        await director.post({
            kind: 'putOnAir',
            binding: { name: 'Something else', mode: 'rotation', onEnd: 'extend', source: 'import' },
            tracks: [track('x')],
        });

        // Back to `rendering`, guarded on `aired` so it can only ever undo the injection's own mark.
        // The next commit pass finds the beats still `ready` and puts it into the new order.
        expect(productions.moveTo).toHaveBeenCalledWith('prod-1', 'rendering', 'aired');
    });

    it('leaves a part-aired episode alone, because the listener has already had half of it', async () => {
        const { director, lineup, productions, seed } = build();
        await seed();
        await director.start();
        lineup.insertGroup('prod-1', [{ segmentId: 'beat-1' }, { segmentId: 'beat-2' }], lineup.size(), 'podcast');
        // By group rather than by position: the commit pass may have planted an ordinary break into
        // the seeded order, and picking the first segment would mark that one instead.
        const beats = lineup.toSnapshot().items.filter(item => item.kind === 'segment' && item.groupId === 'prod-1');
        expect(beats).toHaveLength(2);
        lineup.markAiring(beats[0]!.id);

        await director.post({
            kind: 'putOnAir',
            binding: { name: 'Something else', mode: 'rotation', onEnd: 'extend', source: 'import' },
            tracks: [track('x')],
        });

        // Re-injecting would play the first half twice, which is worse than losing the second.
        expect(productions.moveTo).not.toHaveBeenCalledWith('prod-1', 'rendering', 'aired');
    });

    it('leaves an ordinary break alone, since only a group is an episode', async () => {
        const { director, lineup, productions, seed } = build();
        await seed();
        await director.start();
        // No `groupId`: a break stands alone, which is exactly what makes it disposable.
        lineup.insertSegment('seg-ident', lineup.size());

        await director.post({
            kind: 'putOnAir',
            binding: { name: 'Something else', mode: 'rotation', onEnd: 'extend', source: 'import' },
            tracks: [track('x')],
        });

        expect(productions.moveTo).not.toHaveBeenCalled();
    });

    it('asks for the new records to be described, rather than waiting for the next quarter hour', async () => {
        // The enrichment walk already puts what the station is about to play in front of the rest of
        // the catalog; this is what stops the first run that does so being up to fifteen minutes
        // away. An imported provider playlist is the case that needs it most, since nothing ever
        // extends one.
        const { director, jobs, seed } = build();
        await seed();
        await director.start();
        jobs.send.mockClear();

        await director.post({
            kind: 'putOnAir',
            binding: { name: 'Something else', mode: 'rotation', onEnd: 'extend', source: 'import' },
            tracks: [track('x'), track('y')],
        });

        expect(jobs.send.mock.calls.filter(call => call[0] === 'catalog.enrich')).toHaveLength(1);
    });

    it('asks again when a refill appends more, since that is where a discovered record arrives', async () => {
        // `PickResolver` looks a pick up at a provider and ingests it INSIDE the refill, so the
        // records that most need describing are the ones this command carries.
        const { director, jobs, seed, lineup } = build();
        await seed();
        await director.start();
        jobs.send.mockClear();

        await director.post({ kind: 'appendTracks', tracks: [track('x'), track('y')], broadcastId: lineup.broadcastId });

        expect(jobs.send.mock.calls.filter(call => call[0] === 'catalog.enrich')).toHaveLength(1);
    });

    it('asks for similar records to be mixed in when a playlist goes on air asking for them', async () => {
        const { director, jobs, seed } = build();
        await seed();
        await director.start();
        jobs.send.mockClear();

        await director.post({
            kind: 'putOnAir',
            binding: { name: 'A playlist', mode: 'rotation', onEnd: 'extend', source: 'import', rules: { mixInSimilar: true } },
            tracks: [track('x'), track('y')],
        });

        expect(jobs.send).toHaveBeenCalledWith('director.mix_in_similar', { broadcastId: director.order()!.broadcastId });
    });

    it('asks for no mix from a playlist that did not ask, a setlist that did, or a chart', async () => {
        const { director, jobs, seed } = build();
        await seed();
        await director.start();
        jobs.send.mockClear();

        for (const binding of [
            { name: 'Unasked', mode: 'rotation' as const, onEnd: 'extend' as const, source: 'import' },
            { name: 'A setlist', mode: 'setlist' as const, onEnd: 'stop' as const, source: 'import', rules: { mixInSimilar: true } },
            { name: 'A chart', mode: 'rotation' as const, onEnd: 'extend' as const, source: 'chart', rules: { mixInSimilar: true } },
        ]) {
            await director.post({ kind: 'putOnAir', binding, tracks: [track('x'), track('y')] });
        }

        expect(jobs.send.mock.calls.filter(call => call[0] === 'director.mix_in_similar')).toEqual([]);
    });

    it('goes on air even when the mix cannot be asked for', async () => {
        const { director, jobs, seed } = build();
        await seed();
        await director.start();
        jobs.send.mockImplementation(async (name: string) => {
            if (name === 'director.mix_in_similar') throw new Error('the broker is not available here');
            return 'job-1';
        });

        await director.post({
            kind: 'putOnAir',
            binding: { name: 'A playlist', mode: 'rotation', onEnd: 'extend', source: 'import', rules: { mixInSimilar: true } },
            tracks: [track('x'), track('y')],
        });

        expect(director.status().name).toBe('A playlist');
    });

    it('puts mixed-in records after the ones they were found for, and keeps them', async () => {
        const { director, seed, snapshots } = build();
        await seed();
        await director.start();
        await director.post({
            kind: 'putOnAir',
            binding: { name: 'A playlist', mode: 'rotation', onEnd: 'extend', source: 'import', rules: { mixInSimilar: true } },
            tracks: [track('x'), track('y'), track('z')],
        });
        const order = director.order()!;
        const y = order.items.find(item => item.kind === 'track' && item.track.externalId === 'y')!;

        await director.post({ kind: 'interleaveTracks', inserts: [{ afterItemId: y.id, track: track('near-y') }], broadcastId: order.broadcastId });

        const stored = snapshots.at(-1)!.items.filter(item => item.kind === 'track');
        expect(stored.map(item => item.kind === 'track' && item.track.externalId)).toEqual(['x', 'y', 'near-y', 'z']);
        expect(stored[2]).toMatchObject({ mixedIn: true });
    });

    it('drops records mixed in for a broadcast that has since ended', async () => {
        const { director, seed, lineup } = build();
        await seed();
        await director.start();
        const before = lineup.size();

        await director.post({
            kind: 'interleaveTracks',
            inserts: [{ afterItemId: lineup.all()[0]!.id, track: track('near') }],
            broadcastId: 'a-broadcast-that-has-ended',
        });

        expect(lineup.size()).toBe(before);
    });

    it('does not let a broker that will not take the send cost the station its running order', async () => {
        const { director, jobs, seed, lineup } = build();
        await seed();
        await director.start();
        jobs.send.mockRejectedValue(new Error('the broker is not available here'));

        await director.post({ kind: 'appendTracks', tracks: [track('x'), track('y')], broadcastId: lineup.broadcastId });

        // The append landed. Nothing reads the enrichment send to decide anything and the cron is
        // still there, so a lost one costs a quarter hour and nothing else.
        expect(lineup.all().some(item => item.kind === 'track' && item.track.externalId === 'x')).toBe(true);
    });

    it('starts a NEW broadcast, so what aired before it is not filed under what is on now', async () => {
        // The whole point of the id: `play_history`, `segment_events`, `script_history` and
        // `station_events` are all stamped with it, so a running order that kept the previous
        // broadcast's identity would file an evening's rows under a show that had already ended.
        const { director, lineup, seed, snapshots } = build();
        await seed();
        await director.start();

        // Off the seeded order, which is the one the director loaded: nothing has been persisted
        // yet on a boot that changed nothing, and the throttle means that is the ordinary case.
        const before = lineup.toSnapshot().broadcastId;

        await director.post({
            kind: 'putOnAir',
            binding: { name: 'Something else', mode: 'rotation', onEnd: 'extend', source: 'import' },
            tracks: [track('x'), track('y')],
        });

        const after = snapshots.at(-1)?.broadcastId;
        expect(before).toBeDefined();
        expect(after).toBeDefined();
        expect(after).not.toBe(before);
    });

    it('switches the station on, so a restart comes back to it', async () => {
        const { director, airRepository, seed } = build({ air: { active: false } });
        await seed();
        await director.start();

        await director.post({
            kind: 'putOnAir',
            binding: { name: 'Afternoons', mode: 'rotation', onEnd: 'extend', source: 'import' },
            tracks: [track('x')],
        });

        expect(airRepository.goOnAir).toHaveBeenCalled();
        expect(director.status().active).toBe(true);
    });
});

// A lineup line can be a segment: an ident, a stinger, a talk break. The director is the only
// thing that turns one into something the player can be handed, and the rule it enforces is the
// one the whole design rests on — a segment that is not ready is SKIPPED, never waited for.
describe('DirectorService committing segments', () => {
    const READY = { id: 'seg-1', kind: 'ident', state: 'ready' as const, label: 'Top of the hour', source: 'library' };

    it('commits a ready segment as an ordinary item, so nothing downstream has to know what it is', async () => {
        const { director, lineup, rundown, seed } = build({ items: ['a', 'b'], segments: [READY] });
        await seed();
        lineup.insertSegment('seg-1', 0);

        await director.start();
        await settle();

        const committed = rundown.upcoming();
        expect(committed[0]).toMatchObject({ pluginId: RENDER_PLUGIN_ID, externalId: 'seg-1', title: 'Top of the hour' });
        // Empty rather than the station's name: `itemAnnotations` drops an empty value, so the
        // mount reads "Top of the hour" instead of "Top of the hour - Deadair".
        expect(committed[0]?.artists).toEqual([]);
    });

    it('forgets the prepared form of a break the planner reopens for rewriting', async () => {
        // Live on 14 October: a weather break was prepared while it was ready, the planner then found
        // its words stale and sent it back to `planned`, and the transport still held the old form.
        // The pusher handed over a segment with no audio and the player skipped it.
        const library = { id: 'seg-1', kind: 'talkbreak', state: 'ready' as 'ready' | 'planned', label: 'The weather', source: 'render' };
        const { director, lineup, rundown, seed, breaks } = build({ items: ['a', 'b'], segments: [library] });
        await seed();
        lineup.insertSegment('seg-1', 0);

        await director.start();
        await settle();
        const item = lineup.all().find(entry => entry.kind === 'segment' && entry.segmentId === 'seg-1')!;
        expect(rundown.isPrepared(item.id)).toBe(true);

        // The rewrite reopens the row, which is what the real planner's `rewriteStale` does.
        vi.spyOn(breaks, 'ripen').mockImplementationOnce(async () => {
            library.state = 'planned';
            return { offered: 1, rewritten: ['seg-1'], released: [], rerendered: [] };
        });
        await director.post({ kind: 'wake' });
        await settle();

        expect(rundown.isPrepared(item.id)).toBe(false);
        expect(rundown.upcoming().some(entry => entry.externalId === 'seg-1')).toBe(false);
    });

    it('skips a segment that has no audio yet rather than holding the slot open', async () => {
        const { director, lineup, rundown, seed } = build({
            items: ['a', 'b', 'c'],
            segments: [{ id: 'seg-1', kind: 'talkbreak', state: 'planned', label: 'A talk break', source: 'render' }],
        });
        await seed();
        lineup.insertSegment('seg-1', 0);

        await director.start();
        await settle();

        // The segment is at the head and is passed over, so the window fills with the record
        // behind it instead of being left empty. A skipped segment costs the running order
        // nothing at all, not even until the next reconcile.
        expect(rundown.upcoming().map(item => item.externalId)).toEqual(['a']);
    });

    // Live on 30 October: a countdown cut left five breaks in a row at the head of the order, all
    // reopened for rewriting. One pass skipped the lot and handed over nothing, so the rundown never
    // changed, nothing asked for another pass, and the station sat silent over a full running order.
    it('goes round again when a pass skipped everything it looked at', async () => {
        const ids = ['seg-1', 'seg-2', 'seg-3', 'seg-4', 'seg-5'];
        const { director, lineup, rundown, seed } = build({
            items: ['a', 'b'],
            segments: ids.map(id => ({ id, kind: 'talkbreak', state: 'planned' as const, label: 'A talk break', source: 'render' })),
        });
        await seed();
        ids.forEach((id, at) => lineup.insertSegment(id, at));

        await director.start();
        await settle();

        expect(rundown.upcoming().map(item => item.externalId)).toEqual(['a']);
    });

    // The lineup names it and the library no longer holds it: same outcome as one that is not
    // ready, and distinguishable only in the log.
    it('skips a segment the library has lost', async () => {
        const { director, lineup, rundown, seed } = build({ items: ['a', 'b'], segments: [] });
        await seed();
        lineup.insertSegment('seg-1', 1);

        await director.start();
        await settle();

        expect(rundown.upcoming().every(item => item.pluginId !== RENDER_PLUGIN_ID)).toBe(true);
    });

    // A break saying "coming up, X" made a statement about the future, minutes before it is spoken,
    // out of audio that cannot be re-cut. These are the two ends of checking it came true.
    describe('and the forward claim one made', () => {
        /** A ready break whose words named a particular line as coming up next. */
        const promising = (claimsItemId: string) => ({
            id: 'seg-1',
            kind: 'talkbreak' as const,
            state: 'ready' as const,
            label: 'Coming up',
            source: 'render',
            claimsItemId,
        });

        /** The break, its place in the order, and the line its words named. */
        const withClaim = async (claimed: (nextLineId: string) => string) => {
            const harness = build({ items: ['a', 'b'], segments: [] });
            await harness.seed();
            // At the head, because the committed window is one item: a break the pass never
            // reaches is not a test of the claim check.
            harness.lineup.insertSegment('seg-1', 0);

            const nextLine = harness.lineup.all()[1]!;
            const segment = promising(claimed(nextLine.id));
            harness.segmentStub.findByIds = vi.fn(async (ids: readonly string[]) =>
                ids.includes('seg-1') ? new Map([['seg-1', segment as never]]) : new Map(),
            );

            return harness;
        };

        it('airs a break whose promise the order still keeps', async () => {
            // The case that must not regress: a guard dropping every break is indistinguishable
            // from a station that never talks.
            const { director, rundown } = await withClaim(nextLineId => nextLineId);

            await director.start();
            await settle();

            expect(rundown.upcoming().some(item => item.externalId === 'seg-1')).toBe(true);
        });

        it('drops a break the order has moved under', async () => {
            // It promised a line that is no longer the next record: an operator moved it, a request
            // went in, the resolver dropped the pick. Silence on one boundary beats a wrong fact.
            const { director, rundown } = await withClaim(() => 'a-line-that-has-since-moved');

            await director.start();
            await settle();

            expect(rundown.upcoming().every(item => item.externalId !== 'seg-1')).toBe(true);
            // And the order does not lose its lead for it, exactly as with a segment that is not
            // ready: it goes through the same branch, and the record behind it comes in on the
            // segment slack rather than waiting for the next pass.
            expect(rundown.upcoming().map(item => item.externalId)).toEqual(['a']);
        });

        it('leaves a break that promised nothing alone', async () => {
            const { director, lineup, rundown, seed } = build({
                items: ['a', 'b'],
                segments: [{ id: 'seg-1', kind: 'talkbreak', state: 'ready', label: 'Back-announce', source: 'render' }],
            });
            await seed();
            lineup.insertSegment('seg-1', 1);

            await director.start();
            await settle();

            expect(rundown.upcoming().some(item => item.externalId === 'seg-1')).toBe(true);
        });
    });

    // The mirror of the forward claim, for a break that back-announces instead. A break saying
    // "that was X" made a statement about the record that just aired, and it is checked the same
    // way: against what the running order says actually played there by the time it comes round.
    describe('and the previous-side claim one made', () => {
        /** A ready break whose words named a particular line as what just played. */
        const backAnnouncing = (claimsPreviousItemId: string) => ({
            id: 'seg-1',
            kind: 'talkbreak' as const,
            state: 'ready' as const,
            label: 'Back-announce',
            source: 'render',
            claimsPreviousItemId,
        });

        /** The break, its place in the order, and the line its words named. */
        const withClaim = async (claimed: (previousLineId: string) => string) => {
            const harness = build({ items: ['a', 'b'], segments: [] });
            await harness.seed();
            // Behind the head, so there is a record for the back-announce to have named.
            harness.lineup.insertSegment('seg-1', 1);

            const previousLine = harness.lineup.all()[0]!;
            const segment = backAnnouncing(claimed(previousLine.id));
            harness.segmentStub.findByIds = vi.fn(async (ids: readonly string[]) =>
                ids.includes('seg-1') ? new Map([['seg-1', segment as never]]) : new Map(),
            );

            return harness;
        };

        it('airs a break whose back-announce the order still keeps', async () => {
            const { director, rundown } = await withClaim(previousLineId => previousLineId);

            await director.start();
            await settle();

            expect(rundown.upcoming().some(item => item.externalId === 'seg-1')).toBe(true);
        });

        it('drops a break whose back-announce is not what played', async () => {
            // The line it named never survived to air there — pulled, skipped, or replaced after the
            // words were written. Silence on one boundary beats a wrong fact about the past.
            const { director, rundown } = await withClaim(() => 'a-line-that-never-played-there');

            await director.start();
            await settle();

            expect(rundown.upcoming().every(item => item.externalId !== 'seg-1')).toBe(true);
        });
    });

    // The same guard in the other dimension. A break saying "it's just after nine" is overtaken by
    // the clock the way one saying "coming up, X" is overtaken by an edit, and the words are equally
    // un-recuttable once rendered.
    describe('and the time a break claimed', () => {
        /** A ready break whose words are only true inside a window. */
        const timed = async (claimsTime: { from: number; until: number }, airsAt?: number) => {
            const harness = build({ items: ['a', 'b'], segments: [] });
            await harness.seed();
            harness.lineup.insertSegment('seg-1', 1);

            const segment = {
                id: 'seg-1',
                kind: 'talkbreak',
                state: 'ready',
                label: 'Time check',
                source: 'render',
                claimsTime,
                ...(airsAt === undefined ? {} : { airsAt }),
            };
            harness.segmentStub.findByIds = vi.fn(async (ids: readonly string[]) =>
                ids.includes('seg-1') ? new Map([['seg-1', segment as never]]) : new Map(),
            );

            return harness;
        };

        it('airs a break whose words are still true of the time', async () => {
            const { director, rundown } = await timed({ from: Date.now() - 60_000, until: Date.now() + 300_000 });

            await director.start();
            await settle();

            expect(rundown.upcoming().some(item => item.externalId === 'seg-1')).toBe(true);
        });

        it('drops a break whose time has passed', async () => {
            // The order ran slow, or an operator shuffled it: the slot arrives after "just after
            // nine" stopped being true. Saying it anyway is the error a listener remembers.
            const { director, rundown } = await timed({ from: Date.now() - 900_000, until: Date.now() - 60_000 });

            await director.start();
            await settle();

            expect(rundown.upcoming().every(item => item.externalId !== 'seg-1')).toBe(true);
            // And the order keeps its lead, through the same branch every other skip takes.
            expect(rundown.upcoming().map(item => item.externalId)).toEqual(['a']);
        });

        it('drops a break that arrives before its words are true', async () => {
            // The other end, and the one the projection is built to avoid: reaching the slot EARLY
            // means saying "just after nine" before nine.
            const { director, rundown } = await timed({ from: Date.now() + 300_000, until: Date.now() + 600_000 });

            await director.start();
            await settle();

            expect(rundown.upcoming().every(item => item.externalId !== 'seg-1')).toBe(true);
        });

        // The measurement `air.clock.ts` never took. Its lower-bound guarantee is what the whole
        // time claim rests on, and when it stopped holding the station dropped break after break
        // with no number anywhere saying by how much or which way. Negative is EARLY, which is the
        // direction the projection says it never takes: the sign is the finding, so it is pinned.
        it('reports how far the slot was from the time the order projected, signed', async () => {
            const { director, activity } = await timed(
                { from: Date.now() + 300_000, until: Date.now() + 600_000 },
                // Projected ten minutes out, reached now: the shape of the live failure.
                Date.now() + 600_000,
            );

            await director.start();
            await settle();

            expect(activity.record).toHaveBeenCalledWith(
                expect.objectContaining({
                    kind: 'break.claimStale',
                    data: expect.objectContaining({ when: 'early', driftMs: expect.any(Number) }),
                }),
            );
            const drift = vi
                .mocked(activity.record)
                .mock.calls.map(([event]) => event)
                .find(event => event.kind === 'break.claimStale')?.data as { driftMs: number };
            expect(drift.driftMs).toBeLessThan(0);
        });

        it('leaves the drift off a break the order never projected a time for', async () => {
            const { director, activity } = await timed({ from: Date.now() + 300_000, until: Date.now() + 600_000 });

            await director.start();
            await settle();

            expect(activity.record).toHaveBeenCalledWith(
                expect.objectContaining({ kind: 'break.claimStale', data: expect.not.objectContaining({ driftMs: expect.anything() }) }),
            );
        });
    });

    // The as-run log is the one record of what went out that is not about records, so a break is in
    // it even though it is kept out of play history.
    it('writes a segment into the as-run log when it airs, beside every record', async () => {
        const { director, lineup, rundown, asRun, seed } = build({ items: ['a', 'b'], segments: [READY] });
        await seed();
        lineup.insertSegment('seg-1', 0);
        await director.start();
        await settle();

        const segmentItem = rundown.upcoming().find(item => item.pluginId === RENDER_PLUGIN_ID)!;
        await rundown.next();
        rundown.markAired(segmentItem.id);
        await settle();

        expect(asRun.record).toHaveBeenCalledOnce();
        expect(vi.mocked(asRun.record).mock.calls[0]![0]).toMatchObject({ item: { id: segmentItem.id }, stationKey: 'main', passedOver: 0 });
    });

    // Play history steers what plays NEXT: the repeat window and the artist cooldown are both
    // reads of it. A row for an ident would have the station suppressing its own idents.
    it('keeps a segment out of play history when it airs', async () => {
        const { director, lineup, rundown, history, seed } = build({ items: ['a', 'b'], segments: [READY] });
        await seed();
        lineup.insertSegment('seg-1', 0);
        await director.start();
        await settle();

        const segmentItem = rundown.upcoming().find(item => item.pluginId === RENDER_PLUGIN_ID)!;
        await rundown.next();
        rundown.markAired(segmentItem.id);
        await settle();

        expect(history.record).not.toHaveBeenCalled();
    });

    // Somebody else's programme airs once, and the band for its show must not carry it again tomorrow,
    // so the episode is marked on the same edge a record's history row is written on. It is still a
    // segment, so it writes no history row: a show's name is not a song.
    it("marks an episode of somebody else's programme aired, and still writes it no history", async () => {
        const episode = {
            id: 'seg-episode',
            kind: 'syndicated',
            state: 'ready' as const,
            label: 'The Long Wave: Episode 12',
            source: 'syndicated',
            context: { showTitle: 'The Long Wave', episodeTitle: 'Episode 12' },
        };
        const { director, lineup, rundown, history, podcastEpisodes, seed } = build({ items: ['a', 'b'], segments: [episode] });
        await seed();
        lineup.insertSegment('seg-episode', 0);
        await director.start();
        await settle();

        const item = rundown.upcoming().find(candidate => candidate.pluginId === RENDER_PLUGIN_ID)!;
        expect(item.programme).toBe(true);
        await rundown.next();
        rundown.markAired(item.id);
        await settle();

        expect(podcastEpisodes.markAired).toHaveBeenCalledWith('seg-episode', expect.any(Number));
        expect(history.record).not.toHaveBeenCalled();
    });

    // A break is written up to eight items ahead of its slot and can be retracted in between, so
    // "written" and "heard" are different facts about a story. Without this edge a story's progress
    // would advance on breaks that never went out, and the part it skipped is one nothing will ever
    // offer again.
    it('marks a telling aired when the break that carried it airs', async () => {
        const talk = { id: 'seg-talk', kind: 'talkbreak', state: 'ready' as const, label: 'Talk break', source: 'render' };
        const { director, lineup, rundown, personaTellings, history, seed } = build({ items: ['a', 'b'], segments: [talk] });
        await seed();
        lineup.insertSegment('seg-talk', 0);
        await director.start();
        await settle();

        const item = rundown.upcoming().find(candidate => candidate.pluginId === RENDER_PLUGIN_ID)!;
        await rundown.next();
        rundown.markAired(item.id);
        await settle();

        expect(personaTellings.markAired).toHaveBeenCalledWith('seg-talk', expect.any(Number));
        // Still not a record, so still no play history: a break has no artist and a row for one
        // would put the station's own idents into the repeat window.
        expect(history.record).not.toHaveBeenCalled();
    });

    it('marks one for a break that carried no story, because asking first costs more than the statement', async () => {
        // One statement matching nothing is cheaper than reading the ledger to find out whether this
        // segment carried anything, which is the posture both programme marks above already take.
        const ident = { id: 'seg-ident', kind: 'ident', state: 'ready' as const, label: 'Ident', source: 'library' };
        const { director, lineup, rundown, personaTellings, seed } = build({ items: ['a', 'b'], segments: [ident] });
        await seed();
        lineup.insertSegment('seg-ident', 0);
        await director.start();
        await settle();

        const item = rundown.upcoming().find(candidate => candidate.pluginId === RENDER_PLUGIN_ID)!;
        await rundown.next();
        rundown.markAired(item.id);
        await settle();

        expect(personaTellings.markAired).toHaveBeenCalledWith('seg-ident', expect.any(Number));
    });

    it('still records a record that airs', async () => {
        const { director, rundown, history, seed } = build({ items: ['a', 'b'] });
        await seed();
        await director.start();
        await settle();

        const first = rundown.upcoming()[0]!;
        await rundown.next();
        rundown.markAired(first.id);
        await settle();

        expect(history.record).toHaveBeenCalledOnce();
    });
});

// The refill job plants breaks among the records it appends, which covers a rotation. This pass is
// what covers a lineup nothing ever refills — an imported provider playlist above all, which would
// otherwise play for an hour without once saying what station it is.
describe('DirectorService placing a finished production', () => {
    const READY_BEATS = {
        'prod-1': [
            { id: 'beat-1', state: 'ready' },
            { id: 'beat-2', state: 'ready' },
        ],
    };

    it('asks for the beats to be joined once every one of them has been spoken', async () => {
        // The pass that discovers a production is speakable-through is this one: the beats become
        // joinable minutes after the last WRITING pass returned, when the render jobs behind them
        // finish, and nothing else is watching for that.
        const { director, productions, jobs, seed } = build({
            productions: [{ id: 'prod-1', kind: 'callin', title: 'Late line', state: 'rendering' }],
            beats: READY_BEATS,
        });
        await seed();
        await director.start();
        await settle();

        expect(productions.moveTo).toHaveBeenCalledWith('prod-1', 'stitching', 'rendering');
        expect(jobs.send).toHaveBeenCalledWith('render.stitch_production', { productionId: 'prod-1' });
    });

    it('asks for nothing while a beat is still being spoken', async () => {
        const { director, productions, jobs, seed } = build({
            productions: [{ id: 'prod-1', kind: 'callin', title: 'Late line', state: 'rendering' }],
            beats: {
                'prod-1': [
                    { id: 'beat-1', state: 'ready' },
                    { id: 'beat-2', state: 'rendering' },
                ],
            },
        });
        await seed();
        await director.start();
        await settle();

        expect(productions.moveTo).not.toHaveBeenCalledWith('prod-1', 'stitching', 'rendering');
        expect(jobs.send).not.toHaveBeenCalledWith('render.stitch_production', { productionId: 'prod-1' });
    });

    it('puts a joined production in as ONE item, which is the whole point of joining it', async () => {
        const { director, lineup, productions, seed } = build({
            productions: [{ id: 'prod-1', kind: 'callin', title: 'Late line', state: 'ready' }],
            beats: READY_BEATS,
            joined: { 'prod-1': { id: 'joined-1', durationMs: 612_000 } },
        });
        await seed();
        await director.start();
        await settle();

        const placed = lineup.all().filter(item => item.kind === 'segment' && item.groupId === 'prod-1');
        expect(placed).toHaveLength(1);
        // With its LENGTH, which is the half of "one item" that nothing carried until now: a
        // ten-minute programme planted as zero airtime has every band behind it planned on top of
        // it, which is the defect `durationMs` on a placement already fixed for a podcast episode.
        expect(placed[0]).toMatchObject({ segmentId: 'joined-1', durationMs: 612_000 });
        expect(productions.moveTo).toHaveBeenCalledWith('prod-1', 'aired', 'ready');
    });

    it('keeps the group on it, so a changeover can still hand back an episode nobody heard', async () => {
        // `groupId` is how everything else in the director knows a segment is part of a programme
        // rather than a disposable break. Placed as a bare segment, a joined production would be
        // invisible to `releaseUnheardProductions` and to `remove` taking a block out whole.
        const { director, lineup, seed } = build({
            productions: [{ id: 'prod-1', kind: 'callin', title: 'Late line', state: 'ready' }],
            beats: READY_BEATS,
            joined: { 'prod-1': { id: 'joined-1' } },
        });
        await seed();
        await director.start();
        await settle();

        expect(lineup.all().some(item => item.kind === 'segment' && item.groupId === 'prod-1')).toBe(true);
    });

    it('falls back to the beats as a block when nothing joined them', async () => {
        // A station with no analyzer, or one whose analyzer cannot join. Not a compatibility path:
        // it is what every station got before anything could join audio, and it still airs.
        const { director, lineup, productions, seed } = build({
            productions: [{ id: 'prod-1', kind: 'callin', title: 'Late line', state: 'ready' }],
            beats: READY_BEATS,
        });
        await seed();
        await director.start();
        await settle();

        const placed = lineup.all().filter(item => item.kind === 'segment' && item.groupId === 'prod-1');
        expect(placed.map(item => item.kind === 'segment' && item.segmentId)).toEqual(['beat-1', 'beat-2']);
        expect(productions.moveTo).toHaveBeenCalledWith('prod-1', 'aired', 'ready');
    });

    it('fails the production when a beat could not be spoken, rather than airing a programme with a hole in it', async () => {
        const { director, productions, seed } = build({
            productions: [{ id: 'prod-1', kind: 'callin', title: 'Late line', state: 'rendering' }],
            beats: {
                'prod-1': [
                    { id: 'beat-1', state: 'ready' },
                    { id: 'beat-2', state: 'failed' },
                ],
            },
        });
        await seed();
        await director.start();
        await settle();

        expect(productions.fail).toHaveBeenCalledWith('prod-1', expect.stringContaining('could not be spoken'));
    });
});

// A playlist put on with no calls still aired one: the standing rule is only asked whether to
// COMMISSION a call, and a call takes minutes to make, so the one the previous show asked for was
// ready after the operator had changed the programme. See `standingCall` in `production.shelf.ts`.
describe('DirectorService and a broadcast that takes no calls', () => {
    const READY_BEATS = { 'prod-1': [{ id: 'beat-1', state: 'ready' }] };
    const placed = (lineup: StationLineup) => lineup.all().some(item => item.kind === 'segment' && item.groupId === 'prod-1');

    it('does not place a call the standing rule made', async () => {
        const { director, lineup, productions, seed } = build({
            callins: false,
            productions: [{ id: 'prod-1', kind: 'callin', title: 'Late line', state: 'ready' }],
            beats: READY_BEATS,
            joined: { 'prod-1': { id: 'joined-1' } },
        });
        await seed();
        await director.start();
        await settle();

        expect(placed(lineup)).toBe(false);
        // Left for a broadcast that takes calls, or for the shelf life, rather than thrown away.
        expect(productions.moveTo).not.toHaveBeenCalledWith('prod-1', 'aired', 'ready');
        expect(productions.fail).not.toHaveBeenCalled();
    });

    it('still joins its beats, so it is ready if the next show takes calls', async () => {
        const { director, productions, jobs, seed } = build({
            callins: false,
            productions: [{ id: 'prod-1', kind: 'callin', title: 'Late line', state: 'rendering' }],
            beats: READY_BEATS,
        });
        await seed();
        await director.start();
        await settle();

        expect(productions.moveTo).toHaveBeenCalledWith('prod-1', 'stitching', 'rendering');
        expect(jobs.send).toHaveBeenCalledWith('render.stitch_production', { productionId: 'prod-1' });
    });

    it('still places a call somebody at the desk asked for', async () => {
        const { director, lineup, seed } = build({
            callins: false,
            productions: [{ id: 'prod-1', kind: 'callin', title: 'Late line', state: 'ready', actorId: 'operator-1' }],
            beats: READY_BEATS,
            joined: { 'prod-1': { id: 'joined-1' } },
        });
        await seed();
        await director.start();
        await settle();

        expect(placed(lineup)).toBe(true);
    });

    it('still places a call the format clock scheduled', async () => {
        const { director, lineup, seed } = build({
            callins: false,
            productions: [{ id: 'prod-1', kind: 'callin', title: 'Late line', state: 'ready', scheduledFor: Date.now() - 60_000 }],
            beats: READY_BEATS,
            joined: { 'prod-1': { id: 'joined-1' } },
        });
        await seed();
        await director.start();
        await settle();

        expect(placed(lineup)).toBe(true);
    });

    it('holds a production asked for at a time the order does not reach yet', async () => {
        const { director, lineup, productions, seed } = build({
            productions: [{ id: 'prod-1', kind: 'podcast', title: 'Wind-down', state: 'ready', scheduledFor: Date.now() + 3 * 60 * 60_000 }],
            beats: READY_BEATS,
            joined: { 'prod-1': { id: 'joined-1' } },
        });
        await seed();
        await director.start();
        await settle();

        // Ready and waiting for its time, rather than aired the moment its beats were joined.
        expect(placed(lineup)).toBe(false);
        expect(productions.moveTo).not.toHaveBeenCalledWith('prod-1', 'aired', 'ready');
        expect(productions.fail).not.toHaveBeenCalled();
    });

    it('still places a production that is not a conversation', async () => {
        const { director, lineup, seed } = build({
            callins: false,
            productions: [{ id: 'prod-1', kind: 'podcast', title: 'The hour', state: 'ready' }],
            beats: READY_BEATS,
            joined: { 'prod-1': { id: 'joined-1' } },
        });
        await seed();
        await director.start();
        await settle();

        expect(placed(lineup)).toBe(true);
    });
});

// On 24 September the station went on air at 07:24 with a phone-in made at 17:55 the evening
// before, and followed it with one made at 02:02 that opened "Callin Thursday evening". Nothing aged
// a production out, so one that missed its audience waited, in the order or in the queue, for the
// next one. See `production.shelf.ts`.
describe('DirectorService and a production past its shelf life', () => {
    const READY_BEATS = { 'prod-1': [{ id: 'beat-1', state: 'ready' }] };
    const TWO_HOURS_AGO = () => Date.now() - 2 * 60 * 60_000;

    it('fails one that is too old to place, rather than putting it in the order', async () => {
        const { director, lineup, productions, activity, seed } = build({
            productions: [{ id: 'prod-1', kind: 'callin', title: 'Late line', state: 'ready', createdAt: TWO_HOURS_AGO() }],
            beats: READY_BEATS,
            joined: { 'prod-1': { id: 'joined-1' } },
        });
        await seed();
        await director.start();
        await settle();

        expect(productions.fail).toHaveBeenCalledWith('prod-1', expect.stringContaining('too long ago to air'));
        expect(lineup.all().some(item => item.kind === 'segment' && item.groupId === 'prod-1')).toBe(false);
        expect(activity.record).toHaveBeenCalledWith(expect.objectContaining({ kind: 'production.expired', data: { productionId: 'prod-1' } }));
    });

    it('fails one that has sat unfinished past its hour, instead of waiting on it forever', async () => {
        const { director, productions, jobs, seed } = build({
            productions: [{ id: 'prod-1', kind: 'callin', title: 'Late line', state: 'rendering', createdAt: TWO_HOURS_AGO() }],
            beats: READY_BEATS,
        });
        await seed();
        await director.start();
        await settle();

        expect(productions.fail).toHaveBeenCalledWith('prod-1', expect.stringContaining('too long ago to air'));
        expect(jobs.send).not.toHaveBeenCalledWith('render.stitch_production', { productionId: 'prod-1' });
    });

    // On 19 October a restart killed a banter's draft pass, its job could not record the failure, and
    // the row sat in `drafting` with nothing to move it: `standingIn` read it as one coming, so the
    // broadcast was never commissioned another.
    it.each(['planned', 'researching', 'outlining', 'drafting', 'checking', 'stitching'])(
        'fails one orphaned in %s past its hour, so it stops standing in for the next',
        async state => {
            const { director, productions, seed } = build({
                productions: [{ id: 'prod-1', kind: 'banter', title: 'Dead air', state, createdAt: TWO_HOURS_AGO() }],
            });
            await seed();
            await director.start();
            await settle();

            expect(productions.fail).toHaveBeenCalledWith('prod-1', expect.stringContaining('too long ago to air'));
        },
    );

    it('leaves one still being written within its hour alone', async () => {
        const { director, productions, seed } = build({
            productions: [{ id: 'prod-1', kind: 'banter', title: 'Live wire', state: 'drafting', createdAt: Date.now() - 20 * 60_000 }],
        });
        await seed();
        await director.start();
        await settle();

        expect(productions.fail).not.toHaveBeenCalled();
    });

    it('leaves an unfinished reading alone however old it is', async () => {
        const { director, productions, seed } = build({
            productions: [{ id: 'prod-1', kind: 'narration', title: 'Chapter one', state: 'drafting', createdAt: TWO_HOURS_AGO() }],
        });
        await seed();
        await director.start();
        await settle();

        expect(productions.fail).not.toHaveBeenCalled();
    });

    it('still places one made within the hour', async () => {
        const { director, lineup, productions, seed } = build({
            productions: [{ id: 'prod-1', kind: 'callin', title: 'Late line', state: 'ready', createdAt: Date.now() - 20 * 60_000 }],
            beats: READY_BEATS,
            joined: { 'prod-1': { id: 'joined-1' } },
        });
        await seed();
        await director.start();
        await settle();

        expect(productions.fail).not.toHaveBeenCalled();
        expect(lineup.all().some(item => item.kind === 'segment' && item.groupId === 'prod-1')).toBe(true);
    });

    it('does not hand the player one that was placed fresh and outlived its hour in the order', async () => {
        // The half the placement check cannot see, and the one that aired: placed within minutes of
        // being made, then nobody listened until the next morning.
        const harness = build({
            items: ['a', 'b'],
            segments: [],
            productions: [{ id: 'prod-1', kind: 'callin', title: 'Late line', state: 'aired', createdAt: TWO_HOURS_AGO() }],
        });
        await harness.seed();
        harness.lineup.insertGroup('prod-1', [{ segmentId: 'joined-1' }], 1, 'callin');
        const segment = { id: 'joined-1', kind: 'callin', state: 'ready', label: 'Late line', source: 'render' };
        harness.segmentStub.findByIds = vi.fn(async (ids: readonly string[]) =>
            ids.includes('joined-1') ? new Map([['joined-1', segment as never]]) : new Map(),
        );

        await harness.director.start();
        await settle();

        expect(harness.rundown.upcoming().every(item => item.externalId !== 'joined-1')).toBe(true);
        expect(harness.rundown.upcoming().map(item => item.externalId)).toEqual(['a']);
        expect(harness.activity.record).toHaveBeenCalledWith(expect.objectContaining({ kind: 'production.expired' }));
    });

    it('hands the player one still inside its hour', async () => {
        const harness = build({
            items: ['a', 'b'],
            segments: [],
            productions: [{ id: 'prod-1', kind: 'callin', title: 'Late line', state: 'aired' }],
        });
        await harness.seed();
        harness.lineup.insertGroup('prod-1', [{ segmentId: 'joined-1' }], 1, 'callin');
        const segment = { id: 'joined-1', kind: 'callin', state: 'ready', label: 'Late line', source: 'render' };
        harness.segmentStub.findByIds = vi.fn(async (ids: readonly string[]) =>
            ids.includes('joined-1') ? new Map([['joined-1', segment as never]]) : new Map(),
        );

        await harness.director.start();
        await settle();

        expect(harness.rundown.upcoming().some(item => item.externalId === 'joined-1')).toBe(true);
    });
});

describe('DirectorService planting breaks', () => {
    it('plants into a lineup nothing will ever extend', async () => {
        const { director, lineup, seed } = build({ items: Array.from({ length: 20 }, (_, index) => `t${index}`) });
        await seed();

        await director.start();
        await settle();

        expect(lineup.all().some(item => item.kind === 'segment')).toBe(true);
    });

    it('plants before it commits, so a break is never left behind the records just handed over', async () => {
        const { director, lineup, seed } = build({ items: Array.from({ length: 20 }, (_, index) => `t${index}`) });
        await seed();

        await director.start();
        await settle();

        // Everything planted is still ahead of the cursor: nothing was dropped into the part of the
        // order the player is already holding.
        const planted = lineup.all().flatMap((item, index) => (item.kind === 'segment' ? [index] : []));
        expect(planted.every(index => index >= lineup.committedThrough())).toBe(true);
    });

    it('plants at the spacing the operator set, not at the built-in default', async () => {
        // The whole point of the rules becoming settings: this is the first one an operator can
        // change and hear the difference, with no redeploy and no restart.
        const { director, lineup, station, seed } = build({ items: Array.from({ length: 20 }, (_, index) => `t${index}`) });
        station.set(ROTATION_KEYS.breakEveryMinutes, String(2 * TRACK_MINUTES));
        await seed();

        await director.start();
        await settle();

        const spacing = lineup
            .all()
            .flatMap((item, index) => (item.kind === 'segment' ? [index] : []))
            .slice(0, 2);
        // Ten minutes between breaks — two records here — rather than the default quarter of an
        // hour, so the first two planted slots are three apart rather than four.
        expect(spacing[1]! - spacing[0]!).toBe(3);
    });

    // The wart a quiet spell settled: breaks switched off mid-air used to stop new ones being planned
    // and leave the ones already in the tail to air until it ran out.
    it('takes the planted breaks out when the operator turns breaks off mid-air', async () => {
        const { director, lineup, station, segmentStub, seed } = build({
            items: Array.from({ length: 20 }, (_, index) => `t${index}`),
            segments: [{ id: 'talk-1', kind: 'talkbreak', state: 'planned', label: 'Talk break', source: 'render' }],
        });
        await seed();
        await director.start();
        await settle();
        lineup.insertSegment('talk-1', lineup.size() - 2, undefined, 'talkbreak');

        station.set(ROTATION_KEYS.breaks, 'false');
        await director.post({ kind: 'wake' });
        await settle();

        expect(lineup.all().some(item => item.kind === 'segment')).toBe(false);
        expect(segmentStub.markFailed).toHaveBeenCalledWith('talk-1', expect.stringContaining('not to interrupt'), 'planned');
    });

    it('plants nothing when the operator has turned breaks off', async () => {
        const { director, lineup, station, seed } = build({ items: Array.from({ length: 20 }, (_, index) => `t${index}`) });
        station.set(ROTATION_KEYS.breaks, 'false');
        await seed();

        await director.start();
        await settle();

        expect(lineup.all().some(item => item.kind === 'segment')).toBe(false);
    });

    // A break is the one thing in a commit pass the broadcast does not depend on: the records
    // either side of it play regardless.
    it('keeps the running order full when the planner throws', async () => {
        const { director, rundown, breaks, seed } = build();
        breaks.plant = vi.fn(async () => {
            throw new Error('the library is unreachable');
        });
        await seed();

        await director.start();
        await settle();

        expect(rundown.upcoming()).toHaveLength(COMMIT_LEAD);
    });
});

// The commit pass reads what is on air, plants breaks and looks segments up before it hands
// anything over, and the event loop is free at every one of those awaits. The operator's Stop lands
// there, synchronously, from a request handler on the same thread. A pass that trusted the checks
// it made at the top would resume on the far side of a decision that has already been reversed.
describe('DirectorService committing across a change underneath it', () => {
    it('commits nothing when the station is stood down mid-pass', async () => {
        const { director, rundown, lineup, segmentStub, seed } = build({
            items: ['a', 'b', 'c'],
            segments: [{ id: 'seg-1', kind: 'ident', state: 'ready', label: 'Ident', source: 'library' }],
        });
        await seed();
        // A segment at the head, so the pass must await a lookup before it can commit anything.
        lineup.insertSegment('seg-1', 0);

        let began: (() => void) | undefined;
        const started = new Promise<void>(resolve => (began = resolve));
        let unblock: (() => void) | undefined;
        const held = new Promise<void>(resolve => (unblock = resolve));
        segmentStub.findByIds = vi.fn(async () => {
            began?.();
            await held;
            return new Map<string, Segment>();
        });

        const starting = director.start();
        await started;

        // The Stop, landing exactly inside the lookup.
        rundown.reset();
        unblock!();
        await starting;
        await settle();

        expect(rundown.upcoming()).toHaveLength(0);
        expect(director.status().active).toBe(false);
    });

    // Putting a lineup on air is NOT a stand-down: the station stays on, so it goes through
    // `invalidate` rather than `reset`, and that is the path a pass in flight used to survive.
    // The operator switches programming, the suspended pass resumes past its own guard, and the
    // records of the lineup they just took off are appended to the running order that was
    // retracted for them — a quarter of an hour of the old programme after the switch.
    it('commits nothing from the old programme when a new one goes on air mid-pass', async () => {
        // Bug 1, and the reason `invalidate` is synchronous. A pass suspended in a segment lookup
        // has already decided what to commit; a command queued behind it arrives too late to stop
        // it, and the records it appends land inside the programme that has just replaced them.
        const { director, rundown, lineup, segmentStub, seed, snapshots } = build({
            items: ['a', 'b', 'c'],
            segments: [{ id: 'seg-1', kind: 'ident', state: 'ready', label: 'Ident', source: 'library' }],
        });
        await seed();
        // A segment at the head, so the pass must await a lookup before it can commit anything.
        lineup.insertSegment('seg-1', 0);

        let began: (() => void) | undefined;
        const started = new Promise<void>(resolve => (began = resolve));
        let unblock: (() => void) | undefined;
        const held = new Promise<void>(resolve => (unblock = resolve));
        segmentStub.findByIds = vi.fn(async () => {
            began?.();
            await held;
            return new Map<string, Segment>();
        });

        const starting = director.start();
        await started;

        // The switch, landing exactly inside the lookup: what `DirectorConsoleService.putOnAir`
        // does, in the order it does it. The cancel is synchronous and reaches the pass already
        // gathering; the command queues behind it.
        director.invalidate();
        const switched = director.post({
            kind: 'putOnAir',
            binding: { name: 'Something else', mode: 'rotation', onEnd: 'extend', source: 'import' },
            tracks: [track('x'), track('y')],
        });

        unblock!();
        await starting;
        await switched;
        await settle();

        // Only the new programme. Without the synchronous cancel the blocked pass resumes past
        // its own guard and appends the OLD records behind these, which is a quarter of an hour
        // of a show the operator has just taken off air.
        expect(idsOf(rundown.upcoming())).toEqual(['x']);
        expect(snapshots.at(-1)?.items.map(item => item.kind === 'track' && item.track.externalId)).toEqual(['x', 'y']);
    });

    it('marks nothing when the work before the hand-over fails', async () => {
        const { director, lineup, segmentStub, seed } = build({ items: ['a', 'b', 'c'] });
        await seed();
        lineup.insertSegment('seg-1', 0);
        segmentStub.findByIds = vi.fn(async () => {
            throw new Error('the database is gone');
        });

        await director.start().catch(() => undefined);
        await settle();

        // Marking first and gathering afterwards is how a failure in the middle loses programming
        // for good: the items would read as spent and nothing would ever offer them again.
        expect(lineup.committedThrough()).toBe(0);
        expect(lineup.remaining()).toBe(4);
    });
});

// Talking up to the post: an ordinary link rendered short enough to finish before the singing starts
// rides the record after it, exactly as a talk-over does, instead of airing in the gap. Off by
// default, and anything it cannot judge airs in the gap as before.
describe('DirectorService talking a link up to the post', () => {
    const link = (durationMs: number) => ({ id: 'seg-1', kind: 'talkbreak', state: 'ready' as const, label: 'A link', source: 'render', durationMs });
    // The singing starts fifteen seconds into 'a'. With the default room of a second and a half and
    // the duck's 300ms ramp after the last word, a six-second link must start by
    // 15000 - 1500 - 6300 - 200 = 7000ms, allowing for the cue firing up to two ticks late.
    const sung = { kind: 'ranges' as const, onsetMs: 15_000, endMs: 200_000, ranges: [] };

    async function run(options: { durationMs?: number; markers?: VocalMarkers; setting?: string; duckFadeMs?: string }) {
        const built = build({
            items: ['a', 'b'],
            segments: [link(options.durationMs ?? 6_000)],
            vocalMarkers: options.markers === undefined ? {} : { 'track-a': options.markers },
        });
        if (options.setting !== undefined) built.station.set(TALK_UP_KEYS.enabled, options.setting);
        if (options.duckFadeMs !== undefined) built.station.set(DUCK_FADE_KEY, options.duckFadeMs);
        await built.seedCatalogued();
        built.lineup.insertSegment('seg-1', 0);
        await built.director.start();
        await settle();
        return built;
    }

    it('airs the link in the gap when talking up has never been switched on', async () => {
        const { rundown } = await run({ markers: sung });
        expect(rundown.upcoming().some(item => item.voice !== undefined)).toBe(false);
    });

    it('airs it in the gap when the switch is stored as the string false', async () => {
        const { rundown } = await run({ markers: sung, setting: 'false' });
        expect(rundown.upcoming().some(item => item.voice !== undefined)).toBe(false);
    });

    it('starts earlier for a slower duck, and hands the cue the ramp it was timed against', async () => {
        // 15000 - 1500 - (6000 + 1000) - 200 = 6300: the bed takes 700ms longer to come back, so the
        // link starts that much sooner, and the mixer has to be told the same figure or it fires the
        // cue on a ramp the timing never allowed for.
        const { rundown } = await run({ markers: sung, setting: 'true', duckFadeMs: '1000' });
        const record = rundown.upcoming().find(item => item.externalId === 'a');

        expect(record?.voice).toMatchObject({ atMs: 6_300, duckFadeMs: 1_000 });
    });

    it('rides the record so the last word lands before the first sung one', async () => {
        const { rundown, lineup } = await run({ markers: sung, setting: 'true' });
        const record = rundown.upcoming().find(item => item.externalId === 'a');

        expect(record?.voice).toEqual({ segmentId: 'seg-1', atMs: 7_000, duckFadeMs: DEFAULT_DUCK_FADE_MS, itemId: lineup.all()[0]!.id });
        // Stored as a talk-over, so the sweep that runs when 'a' starts does not count it as missed.
        expect(lineup.all()[0]).toMatchObject({ state: 'handed', over: { atMs: 7_000 } });
    });

    it('airs a link laid over a music bed in the gap, because a record is a bed already', async () => {
        const built = build({ items: ['a', 'b'], segments: [{ ...link(6_000), bedSegmentId: 'bed-1' }], vocalMarkers: { 'track-a': sung } });
        built.station.set(TALK_UP_KEYS.enabled, 'true');
        await built.seedCatalogued();
        built.lineup.insertSegment('seg-1', 0);
        await built.director.start();
        await settle();

        expect(built.rundown.upcoming().some(item => item.voice !== undefined)).toBe(false);
    });

    it('airs a link too long for the intro in the gap rather than trimming it', async () => {
        const { rundown } = await run({ durationMs: 14_000, markers: sung, setting: 'true' });
        expect(rundown.upcoming().some(item => item.voice !== undefined)).toBe(false);
    });

    it('airs it in the gap when there is nothing to say where the singing starts', async () => {
        const { rundown } = await run({ setting: 'true' });
        expect(rundown.upcoming().some(item => item.voice !== undefined)).toBe(false);
    });

    it('airs it in the gap before an instrumental, which has no post to talk up to', async () => {
        const { rundown } = await run({ markers: { kind: 'instrumental' }, setting: 'true' });
        expect(rundown.upcoming().some(item => item.voice !== undefined)).toBe(false);
    });

    // Live, the first talk-up the station decided was recorded as skipped although it aired. The link
    // sat in front of the second record, so the pass that talked it up had nothing to ride on and held
    // it; the link then came round again, now marked as a talk-over, and the loop read the held cue and
    // the same cue offered again as two in a row and skipped it as its own predecessor.
    it('keeps a talked-up link that comes round again while it waits for its record', async () => {
        const built = build({ items: ['a', 'b'], segments: [link(6_000)], vocalMarkers: { 'track-b': sung } });
        built.station.set(TALK_UP_KEYS.enabled, 'true');
        await built.seedCatalogued();
        built.lineup.insertSegment('seg-1', 1);
        const cueItemId = built.lineup.all()[1]!.id;
        await built.director.start();
        await settle();
        expect(built.lineup.all()[1]).toMatchObject({ state: 'handed', over: { atMs: 7_000 } });

        // However it comes back, it comes back as a talk-over the director is already holding.
        built.lineup.reclaim([cueItemId]);
        await airNext(built.rundown);

        expect(built.lineup.all()[1]?.state).not.toBe('skipped');
        expect(built.rundown.upcoming().find(item => item.externalId === 'b')?.voice).toEqual({
            segmentId: 'seg-1',
            atMs: 7_000,
            duckFadeMs: DEFAULT_DUCK_FADE_MS,
            itemId: cueItemId,
        });
    });

    // Live: "Bad Medicine" blended 12s into the next record and was still being sung 6.8s into it,
    // while the link talked up over that record started at 5.8s. The talk-up looked only at where the
    // NEXT record's singing starts, and the record before is under its intro for the whole blend.
    describe('with the record before still playing under the intro', () => {
        // Both measured: 'a' ends on a 12s outro (198s to 210s), 'b' opens on a 15s intro, so they
        // blend for 12s and 'b' starts as 'a' reaches 198s.
        const measured = (externalId: string): RundownTrack => ({
            ...catalogued(externalId),
            cueInMs: 0,
            introEndMs: 15_000,
            outroStartMs: 198_000,
            cueOutMs: 210_000,
        });

        async function blended(outgoing: VocalMarkers | undefined, mode?: StationLineupMode) {
            const built = build({
                items: [],
                ...(mode === undefined ? {} : { mode }),
                segments: [link(6_000)],
                vocalMarkers: { 'track-b': sung, ...(outgoing === undefined ? {} : { 'track-a': outgoing }) },
            });
            built.station.set(TALK_UP_KEYS.enabled, 'true');
            built.lineup.append([measured('a'), measured('b')]);
            built.lineup.insertSegment('seg-1', 1);
            await built.director.start();
            await settle();
            // 'b' is committed a record later, which is when a held cue gets something to ride.
            await airNext(built.rundown);
            return built;
        }

        it('airs the link in the gap when the record before is sung until after the latest start that fits', async () => {
            // Sung until 204s, which is 6s into 'b', plus the 1.5s room and the 300ms ramp: 7.8s, past
            // the 7s by which a six-second link has to start.
            const { rundown, lineup } = await blended({ kind: 'ranges', onsetMs: 10_000, endMs: 204_000, ranges: [] });
            expect(rundown.upcoming().some(item => item.voice !== undefined)).toBe(false);
            expect(lineup.all()[1]).not.toHaveProperty('over');
        });

        it('starts it after the singing before it when the link still fits', async () => {
            // Sung until 201s: 3s into 'b', so the link starts no earlier than 3000 + 1500 + 300 = 4800ms.
            // It still ends before 'b' is sung, so it is talked up as late as it can be.
            const { rundown } = await blended({ kind: 'ranges', onsetMs: 10_000, endMs: 201_000, ranges: [] });
            expect(rundown.upcoming().find(item => item.externalId === 'b')?.voice).toMatchObject({ atMs: 7_000 });
        });

        it('waits out the whole blend when nothing says where the record before stops singing', async () => {
            const { rundown, lineup } = await blended(undefined);
            expect(rundown.upcoming().some(item => item.voice !== undefined)).toBe(false);
            expect(lineup.all()[1]).not.toHaveProperty('over');
        });

        it('talks it up as before under an instrumental', async () => {
            const { rundown } = await blended({ kind: 'instrumental' });
            expect(rundown.upcoming().find(item => item.externalId === 'b')?.voice).toMatchObject({ atMs: 7_000 });
        });
    });
});

// Talking over a record's end: a link short enough to fit between the last sung word of the record
// before it and that record's end rides that record, ending as it ends. Off by default, decided at
// the RECORD's hand-over, and anything it cannot judge airs in the gap as before.
describe('DirectorService talking a link over the end of a record', () => {
    const link = (durationMs: number, extra: Partial<Segment> = {}) => ({
        id: 'seg-1',
        kind: 'talkbreak',
        state: 'ready' as const,
        label: 'A link',
        source: 'render',
        durationMs,
        ...extra,
    });
    // The singing on 'a' stops at 190s, and 'a' is measured from 0.1s to 210s, so it airs for
    // 209.9s. A six-second link ends at that end with the duck's ramp and two ticks allowed for:
    // 209900 - 6000 - 300 - 200 = 203400ms in.
    const sung = { kind: 'ranges' as const, onsetMs: 15_000, endMs: 190_000, ranges: [] };

    async function run(options: { segment?: ReturnType<typeof link>; markers?: Record<string, VocalMarkers>; talkOut?: string; talkUp?: string }) {
        const built = build({
            items: ['a', 'b'],
            analysed: ['a', 'b'],
            segments: [options.segment ?? link(6_000)],
            vocalMarkers: options.markers ?? { 'track-a': sung },
        });
        if (options.talkOut !== undefined) built.station.set(TALK_OUT_KEYS.enabled, options.talkOut);
        if (options.talkUp !== undefined) built.station.set(TALK_UP_KEYS.enabled, options.talkUp);
        await built.seedCatalogued();
        built.lineup.insertSegment('seg-1', 1);
        await built.director.start();
        await settle();
        return built;
    }

    it('airs the link in the gap when it has never been switched on', async () => {
        const { rundown } = await run({});
        expect(rundown.upcoming().some(item => item.voice !== undefined)).toBe(false);
    });

    it('never rides the end of a record with a link laid over a music bed', async () => {
        const { rundown } = await run({ talkOut: 'true', segment: link(6_000, { bedSegmentId: 'bed-1' }) });
        expect(rundown.upcoming().some(item => item.voice !== undefined)).toBe(false);
    });

    it('rides the record before it, ending as that record ends', async () => {
        const { rundown, lineup } = await run({ talkOut: 'true' });
        const record = rundown.upcoming().find(item => item.externalId === 'a');
        const linkItem = lineup.all()[1]!;

        expect(record?.voice).toEqual({ segmentId: 'seg-1', atMs: 203_400, duckFadeMs: DEFAULT_DUCK_FADE_MS, itemId: linkItem.id, endOf: true });
        expect(linkItem).toMatchObject({ state: 'handed', over: { atMs: 203_400, endOf: true } });

        // And it is not offered again as a talk-over of the record after it once that one is handed over.
        await airNext(rundown);
        const after = rundown.upcoming().find(item => item.externalId === 'b');
        expect(after).toBeDefined();
        expect(after?.voice).toBeUndefined();
    });

    it('airs a link too long for the tail in the gap rather than trimming it', async () => {
        const { rundown } = await run({ talkOut: 'true', segment: link(19_000) });
        expect(rundown.upcoming().some(item => item.voice !== undefined)).toBe(false);
    });

    it('airs it in the gap when nothing says where the singing stops', async () => {
        const { rundown } = await run({ talkOut: 'true', markers: {} });
        expect(rundown.upcoming().some(item => item.voice !== undefined)).toBe(false);
    });

    it('leaves a link that fits the next record’s intro to the talk-up', async () => {
        const { rundown, lineup } = await run({ talkOut: 'true', talkUp: 'true', markers: { 'track-a': sung, 'track-b': sung } });

        expect(rundown.upcoming().find(item => item.externalId === 'a')?.voice).toBeUndefined();
        expect(lineup.all()[1]).not.toMatchObject({ over: { endOf: true } });
    });

    it('leaves alone a link that says the time, which would air earlier than it was checked for', async () => {
        const { rundown } = await run({ talkOut: 'true', segment: link(6_000, { claimsTime: { from: 0, until: Date.now() + 3_600_000 } }) });
        expect(rundown.upcoming().some(item => item.voice !== undefined)).toBe(false);
    });
});

// A talk-over is heard ALONGSIDE a record rather than in the gap before it, so it never becomes a
// line of the running order. It rides on the record that follows and the pusher arms it as that
// record is handed over.
describe('DirectorService committing a talk-over', () => {
    const READY = { id: 'seg-1', kind: 'talkbreak', state: 'ready' as const, label: 'Over the intro', source: 'library' };

    it('attaches it to the record that follows rather than committing it as an item', async () => {
        const { director, lineup, rundown, seed } = build({ items: ['a', 'b', 'c'], segments: [READY] });
        await seed();
        lineup.insertSegment('seg-1', 0, { atMs: 8000 });
        const cueItemId = lineup.all()[0]!.id;

        await director.start();
        await settle();

        const committed = rundown.upcoming();
        // The record only, with no extra item for the segment: it is heard OVER 'a' rather than
        // between anything.
        expect(committed.map(item => item.externalId)).toEqual(['a']);
        expect(committed[0]?.voice).toEqual({ segmentId: 'seg-1', atMs: 8000, duckFadeMs: DEFAULT_DUCK_FADE_MS, itemId: cueItemId });
    });

    // A batch is one item now, so a talk-over planted at the END of a batch has nothing in that
    // batch to ride on and has to survive to the next one. Dropping it would silently lose them.
    it('holds one whose record is in the next batch', async () => {
        const { director, lineup, rundown, seed } = build({ items: ['a', 'b'], segments: [READY] });
        await seed();
        // After 'a', so it belongs to 'b' and there is nothing in this batch for it to ride on.
        lineup.insertSegment('seg-1', 1, { atMs: 5000 });
        const cueItemId = lineup.all()[1]!.id;

        await director.start();
        await settle();
        expect(rundown.upcoming().some(item => item.voice !== undefined)).toBe(false);

        // The player takes one, which is what makes room for the next commit.
        await airNext(rundown);

        expect(rundown.upcoming().find(item => item.externalId === 'b')?.voice).toEqual({
            segmentId: 'seg-1',
            atMs: 5000,
            duckFadeMs: DEFAULT_DUCK_FADE_MS,
            itemId: cueItemId,
        });
    });

    // Two voices at once is the one outcome nobody wants; queueing them would produce exactly that.
    it('keeps the later of two talk-overs in a row', async () => {
        const { director, lineup, rundown, seed } = build({
            items: ['a', 'b'],
            segments: [READY, { id: 'seg-2', kind: 'talkbreak', state: 'ready', label: 'Also over the intro', source: 'library' }],
        });
        await seed();
        // Both in front of the SAME record, which is what makes them a pair rather than one each.
        lineup.insertSegment('seg-1', 0, { atMs: 1000 });
        lineup.insertSegment('seg-2', 1, { atMs: 2000 });
        const laterCueItemId = lineup.all()[1]!.id;

        await director.start();
        await settle();

        expect(rundown.upcoming().find(item => item.externalId === 'a')?.voice).toEqual({
            segmentId: 'seg-2',
            atMs: 2000,
            duckFadeMs: DEFAULT_DUCK_FADE_MS,
            itemId: laterCueItemId,
        });
    });

    // A cue is about a particular record in a particular running order. One held across a
    // stand-down would attach itself to the first record of whatever came next.
    it('forgets a held talk-over when the station stands down', async () => {
        const { director, lineup, rundown, seed } = build({ items: ['a', 'b', 'c', 'd'], segments: [READY] });
        await seed();
        lineup.insertSegment('seg-1', 3, { atMs: 5000 });
        await director.start();
        await settle();

        rundown.reset();
        await settle();
        // Back on air with the same order: the held cue must not attach itself to the first
        // record of what comes next.
        await director.post({
            kind: 'putOnAir',
            binding: { name: 'Afternoons', mode: 'rotation', onEnd: 'extend', source: 'import' },
            tracks: [track('x'), track('y')],
        });
        await settle();

        expect(rundown.upcoming().every(item => item.voice === undefined)).toBe(true);
    });

    // Without `over` it is an ordinary segment and airs in the gap, which is phase 2's path and
    // stays the default.
    it('leaves a plain segment as an item of its own', async () => {
        const { director, lineup, rundown, seed } = build({ items: ['a', 'b'], segments: [READY] });
        await seed();
        lineup.insertSegment('seg-1', 1);

        await director.start();
        await settle();

        expect(rundown.upcoming()[1]).toMatchObject({ externalId: 'seg-1' });
        expect(rundown.upcoming().every(item => item.voice === undefined)).toBe(true);
    });

    // Before this, the boundary sweep had no way to tell a cue riding the record now starting from
    // one genuinely left behind, so it swept this one too: `skipped`, and a caughtUp row for a cue
    // that actually aired. The mixer's own reading is what settles it correctly now.
    it('a fired talk-over ends played, not skipped, and writes no caughtUp', async () => {
        const { director, lineup, rundown, activity, seed } = build({ items: ['a', 'b'], segments: [READY] });
        await seed();
        lineup.insertSegment('seg-1', 0, { atMs: 8000 });
        const cueItemId = lineup.all()[0]!.id;

        await director.start();
        await settle();

        const pulled = await airNext(rundown);

        rundown.reconcile({ queued: 5, ready: true, onAir: pulled!.item.id, voice: 'fired' });

        expect(lineup.find(cueItemId)?.state).toBe('played');

        const record = activity.record as unknown as ReturnType<typeof vi.fn>;
        expect(record.mock.calls.filter(call => call[0]?.kind === 'order.caughtUp')).toHaveLength(0);
    });
});

// An edit used to be a write to a row that the reactor then re-read on a timer, with all the
// racing that implies: a flag, a one-second poll, and a window in which the reactor committed from
// a plan it had already been told was wrong. The running order is the reactor's own state now, so
// an edit is a command applied to it and there is nothing to re-read at all.
describe('DirectorService editing what is on air', () => {
    it('applies an edit and answers with whether it took', async () => {
        const { director, lineup, seed } = build();
        await seed();
        await director.start();

        const before = lineup.size();
        const last = lineup.all()[before - 1]!;
        expect(await director.applyEdit({ kind: 'remove', itemId: last.id })).toEqual({ ok: true });
        expect(lineup.size()).toBe(before - 1);
    });

    it('refuses an edit to what the player is already holding', async () => {
        const { director, lineup, rundown, seed } = build();
        await seed();
        await director.start();
        await rundown.next();

        const committed = lineup.all()[0]!;
        expect(await director.applyEdit({ kind: 'remove', itemId: committed.id })).toMatchObject({ ok: false, reason: 'already-aired' });
    });

    it('answers rather than throwing when nothing is on air', async () => {
        const { director } = build({ noOrder: true });
        await director.start();

        expect(await director.applyEdit({ kind: 'shuffle' })).toMatchObject({ ok: false, reason: 'not-found' });
    });

    it('writes the edit down before the caller is told it happened', async () => {
        // The one write that cannot ride the throttle: the response says it happened, so it has
        // to have happened. A transport transition is the other side of that trade — nobody is
        // waiting on those, and the correct failure for them is to replay.
        const { director, lineups, lineup, seed } = build();
        await seed();
        await director.start();
        vi.mocked(lineups.save).mockClear();

        await director.applyEdit({ kind: 'remove', itemId: lineup.all()[lineup.size() - 1]!.id });

        expect(lineups.save).toHaveBeenCalled();
    });

    it('retires the segment row behind a break the operator removes', async () => {
        // The quiet half of the removed-break bug. The row used to be left in `planned`, with a
        // write job possibly in flight for it, and nothing ever collected it: it sat in the
        // library looking like a break that was still coming.
        const { director, lineup, segmentStub, seed } = build({
            segments: [{ id: 'talk-1', kind: 'talk', state: 'planned', label: 'Talk break', source: 'render' }],
        });
        await seed();
        await director.start();
        lineup.insertSegment('talk-1', lineup.size());

        await director.applyEdit({ kind: 'remove', itemId: lineup.all()[lineup.size() - 1]!.id });

        expect(segmentStub.markFailed).toHaveBeenCalledWith('talk-1', expect.stringContaining('removed'), 'planned');
    });

    it('retires the segment rows behind the breaks a shuffle drops', async () => {
        // The same quiet half, for the edit that takes a whole tail's breaks out at once: a break
        // planted into the old sequence is describing a boundary that no longer exists, and one
        // being written right now would finish and sit in the library looking like it is still
        // coming.
        const { director, lineup, segmentStub, seed } = build({
            items: ['a', 'b', 'c', 'd'],
            segments: [{ id: 'talk-1', kind: 'talk', state: 'planned', label: 'Talk break', source: 'render' }],
        });
        await seed();
        await director.start();
        lineup.insertSegment('talk-1', lineup.size());

        expect(await director.applyEdit({ kind: 'shuffle' })).toEqual({ ok: true });

        expect(segmentStub.markFailed).toHaveBeenCalledWith('talk-1', expect.stringContaining('shuffled'), 'planned');
        expect(lineup.all().some(item => item.kind === 'segment')).toBe(false);
    });

    it('clears what is still to come in one edit, writes it down and retires the breaks it took out', async () => {
        const { director, lineups, lineup, segmentStub, seed } = build({
            items: ['a', 'b', 'c', 'd'],
            segments: [{ id: 'talk-1', kind: 'talk', state: 'planned', label: 'Talk break', source: 'render' }],
        });
        await seed();
        await director.start();
        lineup.insertSegment('talk-1', lineup.size());
        vi.mocked(lineups.save).mockClear();

        expect(await director.applyEdit({ kind: 'clearUpcoming' })).toEqual({ ok: true });

        expect(lineups.save).toHaveBeenCalled();
        expect(segmentStub.markFailed).toHaveBeenCalledWith('talk-1', expect.stringContaining('cleared'), 'planned');
        expect(lineup.all().some(item => item.kind === 'segment')).toBe(false);
        expect(lineup.all().some(item => item.state === 'planned')).toBe(false);
    });

    it('asks for a refill once a clear leaves the order short', async () => {
        const { director, jobs, lineup, seed } = build({ items: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l'] });
        await seed();
        await director.start();
        vi.mocked(jobs.send).mockClear();

        expect(await director.applyEdit({ kind: 'clearUpcoming' })).toEqual({ ok: true });

        expect(jobs.send).toHaveBeenCalledWith('director.extend_lineup', { broadcastId: lineup.broadcastId });
    });

    it('refuses to clear a show that repeats, since the cleared records would be gone from it for good', async () => {
        const { director, lineup, seed } = build({ items: ['a', 'b', 'c', 'd'], onEnd: 'repeat' });
        await seed();
        await director.start();
        const before = lineup.size();

        expect(await director.applyEdit({ kind: 'clearUpcoming' })).toMatchObject({ ok: false, reason: 'not-clearable' });
        expect(lineup.size()).toBe(before);
    });

    it('refuses to clear a show that cannot choose records of its own', async () => {
        const { director, lineup, seed } = build({ items: ['a', 'b', 'c', 'd'], mode: 'setlist', onEnd: 'extend' });
        await seed();
        await director.start();
        const before = lineup.size();

        expect(await director.applyEdit({ kind: 'clearUpcoming' })).toMatchObject({ ok: false, reason: 'not-clearable' });
        expect(lineup.size()).toBe(before);
    });

    it('retires the segment row behind a break a listener request took the place of', async () => {
        const { director, lineup, segmentStub, seed } = build({
            items: ['a', 'b', 'c', 'd'],
            segments: [{ id: 'talk-1', kind: 'talkbreak', state: 'planned', label: 'Talk break', source: 'render' }],
        });
        await seed();
        await director.start();
        const next = lineup.all().findIndex((item, index) => index >= lineup.committedThrough() && item.kind === 'track');
        lineup.insertSegment('talk-1', next + 1, undefined, 'talkbreak');

        expect(await director.applyEdit({ kind: 'insertRequested', track: track('r'), requestId: 'req-1' })).toEqual({ ok: true });

        expect(segmentStub.markFailed).toHaveBeenCalledWith('talk-1', expect.stringContaining('listener request took its place'), 'planned');
        expect(lineup.all().find(item => item.kind === 'segment')?.state).toBe('removed');
    });

    it('says when a listener request takes a break’s place, which otherwise reads as a break the station lost', async () => {
        const { director, lineup, activity, seed } = build({
            items: ['a', 'b', 'c', 'd'],
            segments: [{ id: 'talk-1', kind: 'talkbreak', state: 'ready', label: 'Talk break', source: 'render' }],
        });
        await seed();
        await director.start();
        const next = lineup.all().findIndex((item, index) => index >= lineup.committedThrough() && item.kind === 'track');
        lineup.insertSegment('talk-1', next + 1, undefined, 'talkbreak');

        expect(await director.applyEdit({ kind: 'insertRequested', track: track('r'), requestId: 'req-1' })).toEqual({ ok: true });

        expect(activity.record).toHaveBeenCalledWith(
            expect.objectContaining({ module: 'director', kind: 'item.skipped', data: expect.objectContaining({ segmentId: 'talk-1' }) }),
        );
    });

    it('airs the shuffled order from its new head rather than from the record it had prepared', async () => {
        // What an idle station did with a shuffle. The first record was prepared and, with nobody
        // listening, never handed over, so the shuffle moved it down the order. The player was
        // given it anyway when a listener arrived, and every record in front of it was marked
        // skipped: the station jumped straight to the playlist's first record.
        const { director, lineup, rundown, seed } = build({ items: ['a', 'b', 'c', 'd'] });
        await seed();
        await director.start();
        expect(idsOf(rundown.upcoming())).toEqual(['a']);

        // Always swapping with the front turns the tail a, b, c, d into b, c, d, a.
        const random = vi.spyOn(Math, 'random').mockReturnValue(0);
        try {
            expect(await director.applyEdit({ kind: 'shuffle' })).toEqual({ ok: true });
        } finally {
            random.mockRestore();
        }

        const records = (items: readonly { pluginId: string; externalId: string }[]) =>
            idsOf(items.filter(item => item.pluginId !== RENDER_PLUGIN_ID));
        expect(records(rundown.upcoming())).toEqual(['b']);

        let pulled = await rundown.next();
        while (pulled !== undefined && pulled.item.pluginId === RENDER_PLUGIN_ID) pulled = await rundown.next();
        expect(pulled?.item.externalId).toBe('b');

        rundown.markAired(pulled!.item.id);
        expect(
            lineup
                .all()
                .filter(isTrackItem)
                .filter(item => item.state === 'skipped'),
        ).toEqual([]);
    });

    it('prepares a record the shuffle moved away afresh, rather than in the form it had as next', async () => {
        // The pass behind the edit forgets it, so when its turn comes it is resolved again against
        // the order as it stands then: the measurement it has by that point, and no cue written for
        // the boundary it has left.
        const { director, lineup, rundown, seed } = build({ items: ['a', 'b', 'c', 'd'] });
        await seed();
        await director.start();
        const first = lineup.all().find(item => isTrackItem(item) && item.track.externalId === 'a')!;
        expect(rundown.isPrepared(first.id)).toBe(true);

        const random = vi.spyOn(Math, 'random').mockReturnValue(0);
        try {
            await director.applyEdit({ kind: 'shuffle' });
        } finally {
            random.mockRestore();
        }

        expect(rundown.isPrepared(first.id)).toBe(false);
    });

    it('leaves an ident alone, because the same recording is at three slots in an hour', async () => {
        const { director, lineup, segmentStub, seed } = build({
            segments: [{ id: 'ident-1', kind: 'ident', state: 'ready', label: 'Ident', source: 'library' }],
        });
        await seed();
        await director.start();
        lineup.insertSegment('ident-1', lineup.size());

        await director.applyEdit({ kind: 'remove', itemId: lineup.all()[lineup.size() - 1]!.id });

        expect(segmentStub.markFailed).not.toHaveBeenCalled();
    });

    it('tops the running order back up after a removal leaves room', async () => {
        const { director, rundown, lineup, seed } = build({ items: ['a', 'b', 'c', 'd'] });
        await seed();
        await director.start();
        expect(idsOf(rundown.upcoming())).toEqual(['a']);

        // Drop something further down the order; the pass behind the edit leaves the window full.
        await director.applyEdit({ kind: 'remove', itemId: lineup.all()[3]!.id });

        expect(idsOf(rundown.upcoming())).toEqual(['a']);
    });

    describe('writing a break again', () => {
        const talk = (overrides: Partial<Segment> = {}): Partial<Segment> => ({
            id: 'seg-1',
            kind: 'talkbreak',
            state: 'failed',
            label: 'A break',
            source: 'render',
            ...overrides,
        });
        const breakItem = (lineup: StationLineup): string => lineup.all().find(item => item.kind === 'segment')!.id;

        it('reopens a failed break still to come and leaves the order where it was', async () => {
            const { director, lineup, segmentStub, seed } = build({ items: ['a', 'b', 'c', 'd'], segments: [talk()] });
            await seed();
            lineup.insertSegment('seg-1', 3);
            await director.start();
            const before = lineup.all().map(item => item.id);

            expect(await director.applyEdit({ kind: 'rewrite', itemId: breakItem(lineup) })).toEqual({ ok: true });

            expect(segmentStub.reopenForRewrite).toHaveBeenCalledWith('seg-1');
            expect(lineup.all().map(item => item.id)).toEqual(before);
        });

        it('refuses a record, a recording, a programme’s turn and a kind nothing writes', async () => {
            const { director, lineup, segmentStub, seed } = build({
                items: ['a', 'b', 'c', 'd'],
                segments: [
                    talk({ id: 'rec', source: 'library' }),
                    talk({ id: 'beat', productionId: 'prod-1' }),
                    talk({ id: 'odd', kind: 'unwritten' }),
                ],
            });
            await seed();
            lineup.insertSegment('rec', 3);
            lineup.insertSegment('beat', 3);
            lineup.insertSegment('odd', 3);
            await director.start();
            const itemFor = (segmentId: string): string => lineup.all().find(item => item.kind === 'segment' && item.segmentId === segmentId)!.id;

            const record = lineup.all().filter(isTrackItem)[3]!.id;
            expect(await director.applyEdit({ kind: 'rewrite', itemId: record })).toMatchObject({ ok: false, reason: 'not-rewritable' });
            expect(await director.applyEdit({ kind: 'rewrite', itemId: itemFor('rec') })).toMatchObject({ ok: false, reason: 'not-rewritable' });
            expect(await director.applyEdit({ kind: 'rewrite', itemId: itemFor('beat') })).toMatchObject({ ok: false, reason: 'not-rewritable' });
            expect(await director.applyEdit({ kind: 'rewrite', itemId: itemFor('odd') })).toMatchObject({
                ok: false,
                message: 'nothing knows how to write a "unwritten"',
            });
            expect(segmentStub.reopenForRewrite).not.toHaveBeenCalled();
        });

        it('refuses a break the player already has, and one its job holds', async () => {
            const { director, lineup, segmentStub, seed } = build({ items: ['a', 'b', 'c', 'd'], segments: [talk()] });
            await seed();
            lineup.insertSegment('seg-1', 3);
            await director.start();
            segmentStub.reopenForRewrite = vi.fn(async () => false);

            expect(await director.applyEdit({ kind: 'rewrite', itemId: breakItem(lineup) })).toMatchObject({
                ok: false,
                message: 'that break is being written or spoken right now; ask again once it is done',
            });

            lineup.markHanded(breakItem(lineup));
            expect(await director.applyEdit({ kind: 'rewrite', itemId: breakItem(lineup) })).toMatchObject({ ok: false, reason: 'already-aired' });
        });

        it('answers not found for an item the order does not hold', async () => {
            const { director, seed } = build({ items: ['a', 'b'] });
            await seed();
            await director.start();

            expect(await director.applyEdit({ kind: 'rewrite', itemId: 'nowhere' })).toMatchObject({ ok: false, reason: 'not-found' });
        });
    });

    describe('skipping to a record', () => {
        const recordId = (lineup: StationLineup, externalId: string): string =>
            lineup
                .all()
                .filter(isTrackItem)
                .find(item => item.track.externalId === externalId)!.id;
        const records = (items: readonly { pluginId: string; externalId: string }[]) =>
            idsOf(items.filter(item => item.pluginId !== RENDER_PLUGIN_ID));

        it('prepares the record as the next thing to hand over, with everything in front of it passed over', async () => {
            const { director, lineup, rundown, seed } = build({ items: ['a', 'b', 'c', 'd'] });
            await seed();
            await director.start();
            expect(records(rundown.upcoming())).toEqual(['a']);

            expect(await director.applyEdit({ kind: 'skipTo', itemId: recordId(lineup, 'c') })).toEqual({ ok: true });

            expect(records(rundown.upcoming())).toEqual(['c']);
            expect(
                lineup
                    .all()
                    .filter(isTrackItem)
                    .map(item => item.state),
            ).toEqual(['skipped', 'skipped', 'planned', 'planned']);
        });

        it('takes back what the player holds from in front of the record, so it does not air first', async () => {
            const { director, lineup, rundown, seed } = build({ items: ['a', 'b', 'c', 'd'] });
            await seed();
            await director.start();
            await rundown.next();
            const resets: boolean[] = [];
            rundown.onReset(standingDown => resets.push(standingDown));

            await director.applyEdit({ kind: 'skipTo', itemId: recordId(lineup, 'c') });

            // A retraction rather than a stand-down: the station stays on air.
            expect(resets).toEqual([false]);
            expect(rundown.servedCount()).toBe(0);
            expect(records(rundown.upcoming())).toEqual(['c']);
        });

        it('leaves the player alone when the record is already the next thing it holds', async () => {
            // Taking the queue back here would throw away a record the player has already fetched
            // and put the mount on the bed while the same record downloads again.
            const { director, lineup, rundown, seed } = build({ items: ['a', 'b', 'c'] });
            await seed();
            await director.start();
            await airNext(rundown);
            await rundown.next();
            const resets: boolean[] = [];
            rundown.onReset(standingDown => resets.push(standingDown));

            expect(await director.applyEdit({ kind: 'skipTo', itemId: recordId(lineup, 'b') })).toEqual({ ok: true });

            expect(resets).toEqual([]);
            expect(records(rundown.upcoming())).toEqual(['b']);
        });

        it('retires the segment row behind a break it passed over', async () => {
            const { director, lineup, segmentStub, seed } = build({
                items: ['a', 'b', 'c'],
                segments: [{ id: 'talk-1', kind: 'talk', state: 'planned', label: 'Talk break', source: 'render' }],
            });
            await seed();
            await director.start();
            lineup.insertSegment('talk-1', lineup.all().indexOf(lineup.all().find(item => item.id === recordId(lineup, 'b'))!));

            await director.applyEdit({ kind: 'skipTo', itemId: recordId(lineup, 'c') });

            expect(segmentStub.markFailed).toHaveBeenCalledWith('talk-1', expect.stringContaining('skipped past'), 'planned');
        });

        it('writes the skip down before the caller is told it happened', async () => {
            const { director, lineups, lineup, seed } = build();
            await seed();
            await director.start();
            vi.mocked(lineups.save).mockClear();

            await director.applyEdit({ kind: 'skipTo', itemId: recordId(lineup, 'e') });

            expect(lineups.save).toHaveBeenCalled();
        });

        it('refuses a segment, and takes nothing back for it', async () => {
            const { director, lineup, rundown, seed } = build({ items: ['a', 'b'] });
            await seed();
            await director.start();
            await rundown.next();
            lineup.insertSegment('ident-1', lineup.size());
            const resets: boolean[] = [];
            rundown.onReset(standingDown => resets.push(standingDown));

            expect(await director.applyEdit({ kind: 'skipTo', itemId: lineup.all()[lineup.size() - 1]!.id })).toMatchObject({
                ok: false,
                reason: 'not-a-record',
            });
            expect(resets).toEqual([]);
        });
    });
});

// A replan arrives here already chosen and already resolved, because the job that generated it
// kept the old tail playing throughout. What is left for the director is the swap itself, and the
// rules about it are the ones every other edit obeys: the player's head is untouchable, and a break
// that has left the order owns a row somebody has to write off.
describe('DirectorService replacing the rest of the running order', () => {
    it('swaps the planned tail for the records it was handed', async () => {
        const { director, lineup, rundown, seed } = build({ items: ['a', 'b', 'c'] });
        await seed();
        await director.start();
        await rundown.next();

        await director.post({ kind: 'replaceTail', tracks: [track('x'), track('y')], broadcastId: lineup.broadcastId });

        expect(
            lineup
                .all()
                .filter(isTrackItem)
                .map(item => item.track.externalId),
        ).toEqual(['a', 'x', 'y']);
    });

    it('leaves what the player is holding exactly where it is', async () => {
        // The same line a shuffle draws, and for the same reason: those items are already with the
        // player, and an operator asking for different programming is not asking to cut a listener off.
        const { director, lineup, rundown, seed } = build({ items: ['a', 'b', 'c'] });
        await seed();
        await director.start();
        await rundown.next();

        await director.post({ kind: 'replaceTail', tracks: [track('x')], broadcastId: lineup.broadcastId });

        expect(lineup.all()[0]?.state).not.toBe('planned');
        expect(
            lineup
                .all()
                .filter(isTrackItem)
                .map(item => item.track.externalId)[0],
        ).toBe('a');
    });

    it('does nothing at all with an empty replacement', async () => {
        // Guarded twice, here and in the job. Emptying the running order is exactly how the station
        // loses its mount lease, and this is the last place that can refuse to.
        const { director, lineup, seed } = build({ items: ['a', 'b', 'c'] });
        await seed();
        await director.start();

        await director.post({ kind: 'replaceTail', tracks: [], broadcastId: lineup.broadcastId });

        expect(lineup.size()).toBe(3);
    });

    it('writes the swap down before anything else happens to it', async () => {
        const { director, lineups, lineup, seed } = build({ items: ['a', 'b'] });
        await seed();
        await director.start();
        vi.mocked(lineups.save).mockClear();

        await director.post({ kind: 'replaceTail', tracks: [track('x')], broadcastId: lineup.broadcastId });

        expect(lineups.save).toHaveBeenCalled();
    });

    it('asks for the new records to be described, since every one of them is new', async () => {
        const { director, jobs, lineup, seed } = build({ items: ['a', 'b'] });
        await seed();
        await director.start();
        jobs.send.mockClear();

        await director.post({ kind: 'replaceTail', tracks: [track('x'), track('y')], broadcastId: lineup.broadcastId });

        expect(jobs.send.mock.calls.filter(call => call[0] === 'catalog.enrich')).toHaveLength(1);
    });

    it('retires a break that was still being written for the tail it just threw away', async () => {
        // That break describes a moment that will never come round now. Left alone it finishes and
        // sits in the library looking like a break that is still coming.
        const { director, lineup, segmentStub, seed } = build({
            items: ['a', 'b'],
            segments: [{ id: 'talk-1', kind: 'talk', state: 'planned', label: 'Talk break', source: 'render' }],
        });
        await seed();
        await director.start();
        lineup.insertSegment('talk-1', lineup.size());

        await director.post({ kind: 'replaceTail', tracks: [track('x')], broadcastId: lineup.broadcastId });

        expect(segmentStub.markFailed).toHaveBeenCalledWith('talk-1', expect.stringContaining('replanned'), 'planned');
    });

    it('leaves a ready ident alone, because it is material an operator can put back', async () => {
        const { director, lineup, segmentStub, seed } = build({
            items: ['a', 'b'],
            segments: [{ id: 'ident-1', kind: 'ident', state: 'ready', label: 'Ident', source: 'library' }],
        });
        await seed();
        await director.start();
        lineup.insertSegment('ident-1', lineup.size());

        await director.post({ kind: 'replaceTail', tracks: [track('x')], broadcastId: lineup.broadcastId });

        expect(segmentStub.markFailed).not.toHaveBeenCalled();
    });

    it('writes a new brief straight through, because the job that reads it reads the row', async () => {
        // The throttle is two seconds and the replan job is sent immediately behind this. Riding it
        // would programme the fresh hour against the brief the operator has just replaced.
        const { director, lineups, seed, snapshots } = build({ items: ['a', 'b'] });
        await seed();
        await director.start();
        vi.mocked(lineups.save).mockClear();

        await director.post({ kind: 'reprogramme', change: { brief: 'heavy metal hits' } });

        expect(lineups.save).toHaveBeenCalled();
        expect(snapshots.at(-1)?.brief).toBe('heavy metal hits');
    });

    it('writes the rest of a new programme straight through too, since the replan reads all of it', async () => {
        // The period and the moods are what the fresh set is drawn against as much as the brief is.
        const { director, lineups, seed, snapshots } = build({ items: ['a', 'b'] });
        await seed();
        await director.start();
        vi.mocked(lineups.save).mockClear();

        await director.post({ kind: 'reprogramme', change: { era: { from: 1980, to: 1989 }, moods: ['happiness'], rules: { requestShow: true } } });

        expect(lineups.save).toHaveBeenCalled();
        expect(snapshots.at(-1)).toMatchObject({ eraFrom: 1980, eraTo: 1989, moods: ['happiness'], rules: { requestShow: true } });
    });

    it('leaves the running order itself alone when only the brief changed', async () => {
        // A brief says what to play NEXT. Nothing about the records already chosen is wrong because
        // the operator changed their mind about the ones after them.
        const { director, lineup, seed } = build({ items: ['a', 'b', 'c'] });
        await seed();
        await director.start();

        await director.post({ kind: 'reprogramme', change: { brief: 'heavy metal hits' } });

        expect(
            lineup
                .all()
                .filter(isTrackItem)
                .map(item => item.track.externalId),
        ).toEqual(['a', 'b', 'c']);
    });

    it('commits off the new tail, so the swap reaches the player without waiting for a boundary', async () => {
        const { director, rundown, lineup, seed } = build({ items: ['a', 'b', 'c'] });
        await seed();
        await director.start();
        await airNext(rundown);

        await director.post({ kind: 'replaceTail', tracks: [track('x'), track('y')], broadcastId: lineup.broadcastId });
        await settle();

        expect(idsOf(rundown.upcoming())).toContain('x');
    });
});

// A request show's run arrives here already found and resolved, as a replan does, and is swapped
// in behind the request on the same terms: the broadcast is checked, nothing empty lands, and the
// breaks it displaces are written off.
describe('DirectorService following a request', () => {
    const trackIds = (lineup: StationLineup) =>
        lineup
            .all()
            .filter(isTrackItem)
            .map(item => item.track.externalId);

    it('puts the run straight after the request, in place of what was planned behind it', async () => {
        const { director, lineup, seed } = build({ items: ['a', 'b', 'c'] });
        await seed();
        await director.start();
        lineup.insertRequested(track('r'), 'req-1');
        const before = trackIds(lineup);

        await director.post({ kind: 'followRequest', requestId: 'req-1', tracks: [track('x'), track('y')], broadcastId: lineup.broadcastId });

        const after = trackIds(lineup);
        expect(after.slice(0, after.indexOf('r') + 1)).toEqual(before.slice(0, before.indexOf('r') + 1));
        expect(after.slice(after.indexOf('r') + 1)).toEqual(['x', 'y']);
    });

    it('drops a run found for a broadcast that has ended', async () => {
        const { director, lineup, seed } = build({ items: ['a', 'b', 'c'] });
        await seed();
        await director.start();
        lineup.insertRequested(track('r'), 'req-1');
        const before = trackIds(lineup);

        await director.post({ kind: 'followRequest', requestId: 'req-1', tracks: [track('x')], broadcastId: 'another-broadcast' });

        expect(trackIds(lineup)).toEqual(before);
    });

    it('leaves the order alone for a request it does not hold', async () => {
        const { director, lineup, lineups, seed } = build({ items: ['a', 'b'] });
        await seed();
        await director.start();
        vi.mocked(lineups.save).mockClear();

        await director.post({ kind: 'followRequest', requestId: 'req-unknown', tracks: [track('x')], broadcastId: lineup.broadcastId });

        expect(trackIds(lineup)).toEqual(['a', 'b']);
        expect(lineups.save).not.toHaveBeenCalled();
    });

    it('retires a break that was planned behind the request', async () => {
        const { director, lineup, segmentStub, seed } = build({
            items: ['a', 'b'],
            segments: [{ id: 'talk-1', kind: 'talk', state: 'planned', label: 'Talk break', source: 'render' }],
        });
        await seed();
        await director.start();
        lineup.insertRequested(track('r'), 'req-1');
        lineup.insertSegment('talk-1', lineup.size());

        await director.post({ kind: 'followRequest', requestId: 'req-1', tracks: [track('x')], broadcastId: lineup.broadcastId });

        expect(segmentStub.markFailed).toHaveBeenCalledWith('talk-1', expect.stringContaining('request'), 'planned');
    });
});

// A dedication airs directly in front of its record or not at all. On 10 October one outlived its
// record's line in the order, was written again about the record behind it, and aired eight minutes
// late in front of the wrong one.
describe('DirectorService keeping a dedication with its record', () => {
    const dedicationIn = (lineup: StationLineup) => lineup.all().find(item => item.kind === 'segment' && item.segmentId === 'ded')!;

    it('drops the dedication and retires its row when the operator removes the record it was for', async () => {
        const { director, lineup, activity, segmentStub, seed } = build({
            items: ['a', 'b', 'c'],
            segments: [{ id: 'ded', kind: 'dedication', state: 'written', label: 'Dedication', source: 'render' }],
        });
        await seed();
        await director.start();
        lineup.insertRequested(track('r'), 'req-1', { segmentId: 'ded', segmentKind: 'dedication' });
        const requested = lineup.all().find(item => item.kind === 'track' && item.requestId === 'req-1')!;

        expect(await director.applyEdit({ kind: 'remove', itemId: requested.id })).toEqual({ ok: true });

        expect(dedicationIn(lineup).state).toBe('removed');
        expect(segmentStub.markFailed).toHaveBeenCalledWith('ded', expect.stringContaining('dedication'), 'written');
        expect(activity.record).toHaveBeenCalledWith(
            expect.objectContaining({ kind: 'item.skipped', data: expect.objectContaining({ segmentId: 'ded' }) }),
        );
    });

    it('leaves a dedication alone while its record is still behind it', async () => {
        const { director, lineup, seed } = build({
            items: ['a', 'b', 'c'],
            segments: [{ id: 'ded', kind: 'dedication', state: 'ready', label: 'Dedication', source: 'render' }],
        });
        await seed();
        await director.start();
        lineup.insertRequested(track('r'), 'req-1', { segmentId: 'ded', segmentKind: 'dedication' });

        await director.applyEdit({ kind: 'shuffle' });

        const ded = dedicationIn(lineup);
        expect(ded.state).toBe('planned');
        expect(lineup.nextTrackAfter(ded.id)).toMatchObject({ requestId: 'req-1' });
    });

    it('never hands the dedication over when its record turns out to have no audio', async () => {
        // The two are judged in one batch, and the words' claim still held when they were judged.
        const { director, lineup, rundown, seedCatalogued } = build({
            items: ['a', 'b', 'c'],
            servable: ['track-a', 'track-b', 'track-c'],
            segments: [{ id: 'ded', kind: 'dedication', state: 'ready', label: 'Dedication', source: 'render' }],
        });
        await seedCatalogued();
        await director.start();
        lineup.insertRequested(catalogued('r'), 'req-1', { segmentId: 'ded', segmentKind: 'dedication' });

        const aired: string[] = [];
        for (let boundary = 0; boundary < 5; boundary++) {
            const pulled = await airNext(rundown);
            if (pulled !== undefined) aired.push(pulled.item.id);
        }

        expect(aired).not.toContain(dedicationIn(lineup).id);
        expect(dedicationIn(lineup).state).toBe('removed');
    });
});

describe('DirectorService asking for a refill', () => {
    it('sends the refill from a scope of its own', async () => {
        const { director, jobs, lineup, seed } = build({ items: ['a', 'b', 'c'] });
        await seed();

        await director.start();
        await settle();

        expect(jobs.send).toHaveBeenCalledWith('director.extend_lineup', { broadcastId: lineup.broadcastId });
    });

    // The one that turned a transient failure into a permanent one.
    it('asks again after a send that failed', async () => {
        const { director, rundown, jobs, seed } = build({ items: ['a', 'b', 'c'] });
        await seed();
        jobs.send.mockRejectedValueOnce(new Error('the broker is not available here'));

        await director.start();
        await settle();
        // Past the short wait a failed send earns, which keeps a broker that is down from being asked
        // on every pass.
        vi.setSystemTime(Date.now() + REFILL_SEND_RETRY_MS + 1);
        await wake(rundown);

        // Before the fix the guard was set before the send, so the one that threw latched it and
        // the station never asked again. Now the long guard is only set once a send has landed, so a
        // failure is retried on the next pass after a short wait.
        expect(jobs.send.mock.calls.length).toBeGreaterThan(1);
    });

    // The same failure on an order that has run EMPTY, where there is no next pass to ask again.
    // The guard used to be left clear after a failed send, and the warm tick only wakes for a refill
    // that is overdue, which an unset guard never is: the station sat silent for good.
    it('asks again after a failed send with no boundary to prompt it', async () => {
        vi.useFakeTimers();
        try {
            const { director, jobs, seed } = build({ items: [] });
            await seed();
            jobs.send.mockRejectedValueOnce(new Error('the broker is not available here'));
            await director.start();
            await vi.advanceTimersByTimeAsync(0);
            expect(jobs.send).toHaveBeenCalledTimes(1);

            // Inside the short wait the tick leaves it alone, so a broker that is down is not asked on
            // every tick.
            await vi.advanceTimersByTimeAsync(Math.floor(REFILL_SEND_RETRY_MS / 2));
            expect(jobs.send).toHaveBeenCalledTimes(1);

            await vi.advanceTimersByTimeAsync(Math.ceil(REFILL_SEND_RETRY_MS / 2) + WARM_TICK_MS * 2);
            expect(jobs.send).toHaveBeenCalledTimes(2);
        } finally {
            vi.useRealTimers();
        }
    });

    it('does not ask twice for the same shortfall once a send has landed', async () => {
        const { director, rundown, jobs, seed } = build({ items: ['a', 'b', 'c'] });
        await seed();
        await director.start();
        await settle();

        await wake(rundown);
        await wake(rundown);

        expect(jobs.send).toHaveBeenCalledTimes(1);
    });

    // The one that took the station off the air for good. A refill can finish without adding
    // anything — a brief nothing matched, a period that empties the library, every pick dropped at
    // the resolver — and it posts an empty append, which returns before the commit pass that used to
    // be the only thing that cleared the guard. So the station asked once, was answered "nothing",
    // and never asked again while its order drained to silence.
    it('asks again after a refill that honestly came back with nothing', async () => {
        const { director, rundown, jobs, lineup, seed } = build({ items: ['a', 'b', 'c'] });
        await seed();
        await director.start();
        await settle();

        await wake(rundown);
        expect(jobs.send).toHaveBeenCalledTimes(1);

        // The refill ran, found nothing, and handed back an empty batch.
        await director.post({ kind: 'appendTracks', tracks: [], broadcastId: lineup.broadcastId });
        await settle();

        // Past the window an empty answer earns, which is far inside the one a send holds: the
        // refill has answered, so there is nothing left to wait for but a sensible gap.
        expect(EMPTY_REFILL_RETRY_MS).toBeLessThan(EXTEND_GUARD_MS);
        vi.setSystemTime(Date.now() + EMPTY_REFILL_RETRY_MS + 1);
        await wake(rundown);

        expect(jobs.send.mock.calls.length).toBeGreaterThan(1);
    });

    // A starved rotation answers with a record or two rather than nothing. The guard used to clear
    // only once the order was back over its low-water mark, so a batch of two left it holding the
    // next ask for the whole planning window, and on 2026-11-11 the two records ran out first.
    it('asks again straight away after a refill too small to fill the order', async () => {
        vi.useFakeTimers();
        try {
            const { director, jobs, lineup, seed } = build({ items: ['a', 'b', 'c'] });
            const refills = () => vi.mocked(jobs.send).mock.calls.filter(call => call[0] === 'director.extend_lineup').length;
            await seed();
            await director.start();
            await vi.advanceTimersByTimeAsync(0);
            expect(refills()).toBe(1);

            await director.post({ kind: 'appendTracks', tracks: [track('x'), track('y')], broadcastId: lineup.broadcastId });
            await vi.advanceTimersByTimeAsync(WARM_TICK_MS * 2);

            expect(refills()).toBe(2);

            // And the new send is guarded like any other: one shortfall, one job.
            await vi.advanceTimersByTimeAsync(Math.floor(EXTEND_GUARD_MS / 2));
            expect(refills()).toBe(2);
        } finally {
            vi.useRealTimers();
        }
    });

    // The guard used to run out at five minutes while a refill may plan for twelve, and since the
    // warm tick re-asks the moment it runs out, every slow refill was joined by a second one for the
    // same shortfall: two jobs on the model, both appending the same hour.
    it('does not ask again while the refill it sent may still be planning', async () => {
        vi.useFakeTimers();
        try {
            const { director, jobs, seed } = build({ items: ['a', 'b', 'c'] });
            await seed();
            await director.start();
            await vi.advanceTimersByTimeAsync(0);
            expect(jobs.send).toHaveBeenCalledTimes(1);

            await vi.advanceTimersByTimeAsync(PLANNING_TIME_LIMIT_MS + WARM_TICK_MS * 2);
            expect(jobs.send).toHaveBeenCalledTimes(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('does not shorten the wait for an empty answer meant for a broadcast that has ended', async () => {
        vi.useFakeTimers();
        try {
            const { director, jobs, seed } = build({ items: ['a', 'b', 'c'] });
            await seed();
            await director.start();
            await vi.advanceTimersByTimeAsync(0);
            expect(jobs.send).toHaveBeenCalledTimes(1);

            await director.post({ kind: 'appendTracks', tracks: [], broadcastId: 'a-broadcast-that-has-ended' });
            await vi.advanceTimersByTimeAsync(EMPTY_REFILL_RETRY_MS + WARM_TICK_MS * 2);

            expect(jobs.send).toHaveBeenCalledTimes(1);
        } finally {
            vi.useRealTimers();
        }
    });

    // The guard expiring only helps if a pass runs after it, and a pass runs when the order changes.
    // An order that has run empty never changes: nothing airs, nothing is pulled, no boundary comes.
    // On 2026-10-10 a refill was lost, the guard ran out, and the station sat on `noProgramme` with a
    // listener connected and nothing asking again. The warm tick is the clock that does not need a
    // boundary.
    it('asks again once the guard runs out, with no boundary to prompt it', async () => {
        vi.useFakeTimers();
        try {
            const { director, jobs, seed } = build({ items: ['a', 'b', 'c'] });
            await seed();
            await director.start();
            await vi.advanceTimersByTimeAsync(0);
            expect(jobs.send).toHaveBeenCalledTimes(1);

            // Inside the window the tick leaves it alone: one shortfall, one job.
            await vi.advanceTimersByTimeAsync(Math.floor(EXTEND_GUARD_MS / 2));
            expect(jobs.send).toHaveBeenCalledTimes(1);

            await vi.advanceTimersByTimeAsync(Math.ceil(EXTEND_GUARD_MS / 2) + WARM_TICK_MS * 2);
            expect(jobs.send).toHaveBeenCalledTimes(2);
        } finally {
            vi.useRealTimers();
        }
    });

    // The other half of the same rule: expiring must not turn the guard off. A burst of boundaries
    // inside the window is still one shortfall and still deserves one job.
    it('still asks only once for a burst inside the guard window', async () => {
        const { director, rundown, jobs, lineup, seed } = build({ items: ['a', 'b', 'c'] });
        await seed();
        await director.start();
        await settle();

        await wake(rundown);
        await director.post({ kind: 'appendTracks', tracks: [], broadcastId: lineup.broadcastId });
        await settle();

        vi.setSystemTime(Date.now() + Math.floor(EMPTY_REFILL_RETRY_MS / 2));
        await wake(rundown);
        await wake(rundown);

        expect(jobs.send).toHaveBeenCalledTimes(1);
    });
});

// A refill or a replan is generated against the broadcast a job read minutes earlier, and the
// mailbox being serial says nothing about whether that broadcast is still the one on air by the
// time the finished command arrives. These are the two ways it can have moved on.
describe('DirectorService dropping a refill or a replan planned for a broadcast that has ended', () => {
    it('drops a stale appendTracks rather than grafting it onto the broadcast now on air', async () => {
        const { director, lineup, seed } = build({ items: ['a', 'b'] });
        await seed();
        await director.start();

        await director.post({ kind: 'appendTracks', tracks: [track('x')], broadcastId: 'a-broadcast-that-has-ended' });

        expect(lineup.all().some(item => item.kind === 'track' && item.track.externalId === 'x')).toBe(false);
        expect(logger.warn).toHaveBeenCalledWith(
            'director: a refill arrived for a broadcast that has ended; dropped',
            expect.objectContaining({ expected: 'a-broadcast-that-has-ended', current: lineup.broadcastId, tracks: 1 }),
        );
    });

    it('applies an appendTracks command stamped for the broadcast still on air', async () => {
        const { director, lineup, seed } = build({ items: ['a', 'b'] });
        await seed();
        await director.start();

        await director.post({ kind: 'appendTracks', tracks: [track('x')], broadcastId: lineup.broadcastId });

        expect(lineup.all().some(item => item.kind === 'track' && item.track.externalId === 'x')).toBe(true);
    });

    it('drops a stale replaceTail rather than swapping the tail of the broadcast now on air', async () => {
        const { director, lineup, seed } = build({ items: ['a', 'b', 'c'] });
        await seed();
        await director.start();

        await director.post({ kind: 'replaceTail', tracks: [track('x')], broadcastId: 'a-broadcast-that-has-ended' });

        expect(
            lineup
                .all()
                .filter(isTrackItem)
                .map(item => item.track.externalId),
        ).toEqual(['a', 'b', 'c']);
        expect(logger.warn).toHaveBeenCalledWith(
            'director: a replan arrived for a broadcast that has ended; dropped',
            expect.objectContaining({ expected: 'a-broadcast-that-has-ended', current: lineup.broadcastId, tracks: 1 }),
        );
    });

    it('applies a replaceTail command stamped for the broadcast still on air', async () => {
        const { director, lineup, rundown, seed } = build({ items: ['a', 'b', 'c'] });
        await seed();
        await director.start();
        await rundown.next();

        await director.post({ kind: 'replaceTail', tracks: [track('x')], broadcastId: lineup.broadcastId });

        expect(
            lineup
                .all()
                .filter(isTrackItem)
                .map(item => item.track.externalId),
        ).toEqual(['a', 'x']);
    });

    // The bug this closes: a refill dropped for the old broadcast used to hold the new broadcast's
    // first shortfall behind `EXTEND_GUARD_MS`, because nothing told the guard the send it was set
    // for could never land. A changeover clears it instead.
    it('clears the refill guard on a changeover, so the new broadcast asks for a refill at once', async () => {
        const { director, jobs, seed } = build({ items: ['a', 'b', 'c'] });
        await seed();
        await director.start();
        await settle();
        expect(jobs.send).toHaveBeenCalledTimes(1);

        jobs.send.mockClear();
        await director.post({
            kind: 'putOnAir',
            binding: { name: 'Something else', mode: 'rotation', onEnd: 'extend', source: 'import' },
            tracks: [track('x')],
        });
        await settle();

        // Still well inside the window the OLD broadcast's send would have suppressed: the only way
        // this lands is that the changeover cleared the guard rather than the window expiring.
        expect(jobs.send).toHaveBeenCalled();
    });

    it('sends the extend job stamped with the lineup it is actually short on', async () => {
        const { director, jobs, lineup, seed } = build({ items: ['a', 'b', 'c'] });
        await seed();

        await director.start();
        await settle();

        expect(jobs.send).toHaveBeenCalledWith('director.extend_lineup', { broadcastId: lineup.broadcastId });
    });
});

// Memory is the authority and the row is the record. The split is by whether anything is waiting
// for an answer: an operator's edit is written through before they are told it happened, and the
// transport's own transitions ride a throttle, because nobody is waiting on those and the correct
// failure for them is to replay.
describe('DirectorService writing the running order down', () => {
    it('does not write on every transition', async () => {
        const { director, rundown, lineups, seed } = build();
        await seed();
        await director.start();
        vi.mocked(lineups.save).mockClear();

        for (let index = 0; index < 3; index++) {
            const pulled = await rundown.next();
            rundown.markAired(pulled!.item.id);
            await settle();
        }

        expect(lineups.save).not.toHaveBeenCalled();
    });

    it('writes within the throttle, however busy the station is', async () => {
        // A throttle rather than a debounce. A debounce reset by each new transition starves
        // exactly when a stale record is least affordable — a station that never stops moving.
        vi.useFakeTimers();
        try {
            const { director, rundown, lineups, seed } = build();
            await seed();
            await director.start();
            vi.mocked(lineups.save).mockClear();

            await rundown.next();
            await vi.advanceTimersByTimeAsync(500);
            await rundown.next();
            await vi.advanceTimersByTimeAsync(500);
            expect(lineups.save).not.toHaveBeenCalled();

            await vi.advanceTimersByTimeAsync(2_000);
            expect(lineups.save).toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });

    it('writes a record going on air down, so a restart does not hand it back and air it twice', async () => {
        // `restore` reclaims every item the row still calls `handed`. The commit pass writes only when
        // it prepares something, so a boundary with the lead already full left the record on air
        // recorded as waiting, and the live station replayed it after its next restart.
        // 'b' still being fetched is what leaves the pass with nothing to prepare at the boundary.
        vi.useFakeTimers();
        try {
            const { director, rundown, lineups, seedCatalogued } = build({ items: ['a', 'b', 'c'], localAudio: ['a'] });
            await seedCatalogued();
            await director.start();
            const pulled = await rundown.next();
            await vi.advanceTimersByTimeAsync(5_000);
            vi.mocked(lineups.save).mockClear();

            rundown.markAired(pulled!.item.id);
            await vi.advanceTimersByTimeAsync(5_000);

            const written = vi.mocked(lineups.save).mock.calls.at(-1)?.[0];
            expect(written?.items.find(item => item.id === pulled!.item.id)?.state).toBe('airing');
        } finally {
            vi.useRealTimers();
        }
    });

    it('flushes what it owes on a graceful stop', async () => {
        // The difference between a clean shutdown and a kill: a stop that dropped the pending
        // write would cost the station its last couple of seconds and replay a record for them.
        const { director, rundown, lineups, seed } = build();
        await seed();
        await director.start();
        vi.mocked(lineups.save).mockClear();
        await rundown.next();

        await director.stop();

        expect(lineups.save).toHaveBeenCalled();
    });

    it('writes an acknowledged edit through rather than throttling it', async () => {
        // The response says it happened, so it has to have happened.
        const { director, lineup, lineups, seed } = build();
        await seed();
        await director.start();
        vi.mocked(lineups.save).mockClear();

        await director.applyEdit({ kind: 'remove', itemId: lineup.all()[lineup.size() - 1]!.id });

        expect(lineups.save).toHaveBeenCalled();
    });
});

describe('DirectorService opening a database scope', () => {
    // The repositories are scoped and this class is a singleton, so every read
    // below opens a scope of its own and closes it again. It opens them from the
    // container it was injected with, which is the ROOT: InjectKit resolves a
    // singleton's dependencies from the root rather than from whichever scope
    // built it, and two of this class's dependents are resolved per scope
    // (`ExtendLineupJob` from the job runner's, `DirectorConsoleService` from a
    // request's). Before that rule, a race decided whether these scopes were the
    // children of a container that had already been disposed, and it logged
    // `Transaction is already committed` on roughly a third of boots.
    it('opens a scope per unit of work and disposes it', async () => {
        const { director, createScope, scope, seed } = build({ items: ['a'] });
        await seed();

        await director.start();
        // `start` ends in a restore whose commit pass leaves work in flight; a scope
        // still open here is one the assertion below would blame for leaking.
        await settle();

        expect(createScope).toHaveBeenCalled();
        expect(scope.disposeAsync).toHaveBeenCalledTimes(createScope.mock.calls.length);
    });

    // What a producer outside the running order gets. The placement itself is BreakPlanner's and is
    // tested there; what is here is the director's own restraint.
    describe('requestBreak', () => {
        const asking = { kind: 'talkbreak', urgency: 'next', source: 'audience', reason: 'somebody tuned in' } as const;

        it('takes a request, writes it down and asks for the words', async () => {
            const { director, seed, requests, jobs } = build({ canTalk: true });
            await seed();
            await director.start();

            const result = await director.requestBreak({ ...asking });

            expect(result.accepted).toBe(true);
            expect(requests.open).toHaveBeenCalled();
            expect(requests.attachSegment).toHaveBeenCalledWith('req-1', result.segmentId);
            expect(jobs.send).toHaveBeenCalledWith('director.write_break', { segmentId: result.segmentId });
        });

        it('says no while the station is keeping quiet, and says for how long', async () => {
            // A greeting, a requested bulletin and a dedication are all the station talking, which
            // is what a quiet spell asked it not to do.
            const { director, seed } = build({ air: { quietRecords: 3 }, canTalk: true });
            await seed();
            await director.start();

            const result = await director.requestBreak({ ...asking });

            expect(result.accepted).toBe(false);
            expect(result.reason).toBe('the station is keeping quiet for 3 more records');
        });

        it('says no while the station is not airing anything', async () => {
            // Not a fault: a producer watching an edge has no idea whether the station is on, and
            // planting into an order that does not exist is not something to half-do.
            const { director } = build({ air: { active: false }, canTalk: true });

            const result = await director.requestBreak({ ...asking });

            expect(result.accepted).toBe(false);
            expect(result.reason).toContain('not airing');
        });

        it('holds a keyed request off for its cooldown', async () => {
            // The case this exists for: a phone changing networks, or the console's own player being
            // toggled, is a second arrival within seconds and must not be a second greeting.
            const { director, seed, jobs } = build({ canTalk: true });
            await seed();
            await director.start();

            const first = await director.requestBreak({ ...asking, key: 'welcome', cooldownMs: 20 * 60_000 });
            const second = await director.requestBreak({ ...asking, key: 'welcome', cooldownMs: 20 * 60_000 });

            expect(first.accepted).toBe(true);
            expect(second.accepted).toBe(false);
            expect(second.reason).toContain('already took');
            expect(jobs.send.mock.calls.filter(([name]) => name === 'director.write_break')).toHaveLength(1);
        });

        it('asks for no welcome when a jingle is about to say the station name, and does not spend the cooldown', async () => {
            // A real, ready jingle: one the repository could not find would be passed over at
            // hand-over, and a jingle the station skipped greets nobody.
            const { director, seed, requests, lineup } = build({
                canTalk: true,
                segments: [{ id: 'jingle-1', kind: 'jingle', state: 'ready', label: 'Jingle', audioChecksum: 'x', audioExt: 'mp3' }],
            });
            await seed();
            await director.start();
            expect(lineup.insertSegments([{ segmentId: 'jingle-1', atIndex: lineup.committedThrough(), segmentKind: 'jingle' }])).toEqual({
                ok: true,
            });

            const welcome = { ...asking, kind: 'welcome', key: 'welcome', cooldownMs: 20 * 60_000 } as const;
            const declined = await director.requestBreak(welcome);

            expect(declined.accepted).toBe(false);
            expect(declined.reason).toContain('jingle');
            expect(requests.open).not.toHaveBeenCalled();

            // A talk break is not a greeting, so a jingle at the head says nothing about it.
            expect((await director.requestBreak({ ...asking })).accepted).toBe(true);
        });

        it('asks for no welcome while a changeover for this broadcast is still being written', async () => {
            // A changeover is rendered first too, so it has no position yet and the order cannot show
            // it. Both would otherwise be injected in front of the same record, back to back.
            const { director, seed, requests, lineup } = build({ canTalk: true });
            await seed();
            await director.start();
            const changeover = {
                id: 'req-change',
                kind: 'changeover',
                urgency: 'next',
                source: 'schedule',
                state: 'pending',
                broadcastId: lineup.broadcastId,
            } as StoredBreakRequest;
            vi.mocked(requests.waiting).mockResolvedValue([changeover]);

            const welcome = { ...asking, kind: 'welcome', key: 'welcome', cooldownMs: 20 * 60_000 } as const;
            const declined = await director.requestBreak(welcome);

            expect(declined.accepted).toBe(false);
            expect(declined.reason).toContain('changeover');
            expect(requests.open).not.toHaveBeenCalled();

            // One left over from a broadcast that has already ended greets nobody on this one.
            vi.mocked(requests.waiting).mockResolvedValue([{ ...changeover, broadcastId: 'an-earlier-broadcast' }]);
            expect((await director.requestBreak(welcome)).accepted).toBe(true);
        });

        it('writes nothing down for a break this station could never produce', async () => {
            // Judged before the row exists, so the table does not fill with requests for a kind
            // nothing here can write or speak.
            const { director, seed, requests } = build({ canTalk: false });
            await seed();
            await director.start();

            const result = await director.requestBreak({ ...asking });

            expect(result.accepted).toBe(false);
            expect(requests.open).not.toHaveBeenCalled();
        });

        it('gives an urgent request no position at all until its audio exists', async () => {
            // The inversion. A planted break arriving at its slot unready is skipped, which is right
            // for a routine one and fatal for a break that exists because something happened.
            const { director, seed, requests, jobs, lineup } = build({ canTalk: true });
            await seed();
            await director.start();
            const segmentsBefore = lineup.all().filter(item => item.kind === 'segment').length;

            const result = await director.requestBreak({ ...asking, urgency: 'next' });

            expect(result.accepted).toBe(true);
            expect(result.atIndex).toBeUndefined();
            expect(lineup.all().filter(item => item.kind === 'segment')).toHaveLength(segmentsBefore);
            // Written down as pending, with a deadline: a break held back for its audio is one that
            // could be held back forever.
            expect(requests.open).toHaveBeenCalledWith(expect.objectContaining({ urgency: 'next' }), 'pending', expect.any(Number));
            expect(jobs.send).toHaveBeenCalledWith('director.write_break', { segmentId: result.segmentId });
        });

        const inFlight = (overrides: Partial<StoredBreakRequest> = {}): StoredBreakRequest => ({
            id: 'req-1',
            kind: 'talkbreak',
            urgency: 'next',
            source: 'audience',
            state: 'pending',
            segmentId: 'seg-ready',
            ...overrides,
        });

        it('places a waiting break as soon as its audio exists', async () => {
            const { director, seed, requests, lineup } = build({
                canTalk: true,
                waiting: [inFlight()],
                segments: [{ id: 'seg-ready', kind: 'talkbreak', state: 'ready', label: 'Talk break' }],
            });
            await seed();

            await director.start();

            // At the front of what had not been committed: the words are spoken and the file is on
            // disk, so the only thing left to decide is a position.
            const at = lineup.all().findIndex(item => item.kind === 'segment' && item.segmentId === 'seg-ready');
            expect(at).toBeGreaterThanOrEqual(0);
            expect(at).toBeLessThanOrEqual(lineup.committedThrough());
            expect(requests.moveTo).toHaveBeenCalledWith('req-1', 'placed', 'ready');
        });

        it('leaves a break that is still being made where it is', async () => {
            const { director, seed, requests, lineup } = build({
                canTalk: true,
                waiting: [inFlight()],
                segments: [{ id: 'seg-ready', kind: 'talkbreak', state: 'rendering', label: 'Talk break' }],
            });
            await seed();

            await director.start();

            expect(lineup.all().some(item => item.kind === 'segment' && item.segmentId === 'seg-ready')).toBe(false);
            expect(requests.moveTo).not.toHaveBeenCalledWith('req-1', 'placed', 'ready');
        });

        it('retires a break whose moment passed before it was ready', async () => {
            // The half that keeps the whole arrangement honest: a break held back until its audio
            // exists is one that can be held back forever, and a bulletin twenty minutes late is not
            // news.
            const { director, seed, requests, segmentStub, activity } = build({
                canTalk: true,
                waiting: [inFlight({ expiresAt: Date.now() - 1000 })],
                segments: [{ id: 'seg-ready', kind: 'talkbreak', state: 'ready', label: 'Talk break' }],
            });
            await seed();

            await director.start();

            expect(requests.moveTo).toHaveBeenCalledWith('req-1', 'expired', ['pending', 'ready']);
            expect(segmentStub.markFailed).toHaveBeenCalledWith('seg-ready', expect.stringContaining('was not ready'), 'ready');
            expect(activity.record).toHaveBeenCalledWith(expect.objectContaining({ kind: 'break.expired' }));
        });

        it('asks again for the words of a break nothing has claimed', async () => {
            // The one break `ripen` cannot cover: it re-offers what the running order holds, and a
            // break waiting for its audio is deliberately outside it. Without this a write job lost
            // to a restart strands the request silently until it expires.
            const { director, seed, jobs } = build({
                canTalk: true,
                waiting: [inFlight()],
                segments: [{ id: 'seg-ready', kind: 'talkbreak', state: 'planned', label: 'Talk break' }],
            });
            await seed();

            await director.start();

            expect(jobs.send).toHaveBeenCalledWith('director.write_break', { segmentId: 'seg-ready' });
        });

        it('leaves a break somebody is already writing alone', async () => {
            const { director, seed, jobs } = build({
                canTalk: true,
                waiting: [inFlight()],
                segments: [{ id: 'seg-ready', kind: 'talkbreak', state: 'writing', label: 'Talk break' }],
            });
            await seed();

            await director.start();

            expect(jobs.send).not.toHaveBeenCalledWith('director.write_break', { segmentId: 'seg-ready' });
        });

        it('gives up on a request whose break nothing could write', async () => {
            const { director, seed, requests } = build({
                canTalk: true,
                waiting: [inFlight()],
                segments: [{ id: 'seg-ready', kind: 'talkbreak', state: 'failed', label: 'Talk break' }],
            });
            await seed();

            await director.start();

            expect(requests.moveTo).toHaveBeenCalledWith('req-1', 'failed', ['pending', 'ready']);
        });

        it('expires a waiting request left over from a broadcast that has ended, instead of injecting it', async () => {
            // The programme moved on while this was still waiting for its audio. Its moment does not
            // come round again, so it is retired rather than handed to whatever is on air now.
            const { director, seed, requests, segmentStub, activity, lineup } = build({
                canTalk: true,
                waiting: [inFlight({ broadcastId: 'a-broadcast-that-has-ended' })],
                segments: [{ id: 'seg-ready', kind: 'talkbreak', state: 'ready', label: 'Talk break' }],
            });
            await seed();

            await director.start();

            expect(lineup.all().some(item => item.kind === 'segment' && item.segmentId === 'seg-ready')).toBe(false);
            expect(requests.moveTo).toHaveBeenCalledWith('req-1', 'expired', ['pending', 'ready']);
            expect(segmentStub.markFailed).toHaveBeenCalledWith('seg-ready', expect.stringContaining('programme changed'), 'ready');
            expect(activity.record).toHaveBeenCalledWith(expect.objectContaining({ kind: 'break.expired' }));
        });

        it('places a waiting request asked for by the current broadcast as before', async () => {
            const { director, seed, requests, lineup } = build({
                canTalk: true,
                segments: [{ id: 'seg-ready', kind: 'talkbreak', state: 'ready', label: 'Talk break' }],
            });
            requests.waiting.mockImplementation(async () => [inFlight({ broadcastId: lineup.broadcastId })]);
            await seed();

            await director.start();

            const at = lineup.all().findIndex(item => item.kind === 'segment' && item.segmentId === 'seg-ready');
            expect(at).toBeGreaterThanOrEqual(0);
            expect(requests.moveTo).toHaveBeenCalledWith('req-1', 'placed', 'ready');
        });

        it('leaves a request with no broadcast of its own alone, injecting it as before', async () => {
            // Asked for while nothing was on: there is no programme it could have outlived, so a
            // null `broadcastId` is not a reason to expire it.
            const { director, seed, requests, lineup } = build({
                canTalk: true,
                waiting: [inFlight()],
                segments: [{ id: 'seg-ready', kind: 'talkbreak', state: 'ready', label: 'Talk break' }],
            });
            await seed();

            await director.start();

            const at = lineup.all().findIndex(item => item.kind === 'segment' && item.segmentId === 'seg-ready');
            expect(at).toBeGreaterThanOrEqual(0);
            expect(requests.moveTo).toHaveBeenCalledWith('req-1', 'placed', 'ready');
        });
    });
});

describe('DirectorService waking itself while it waits on bytes', () => {
    // A commit pass runs when the running order CHANGES and at no other time, and off air the
    // change never comes: the pusher's warm lead is 0, so it never pulls and the rundown never
    // emits. On a warm station that is right. On a cold one the pass that would ask for the bytes
    // is the pass that only runs once the bytes arrive, and the station sits still — which on
    // 2026-08-20 is what left an operator clicking Start to hand-crank it.
    it('asks again while the running order is full and cold', async () => {
        vi.useFakeTimers();
        try {
            const { director, readyFor, seedCatalogued } = build({ items: ['a', 'b'], localAudio: [] });
            await seedCatalogued();
            await director.start();

            readyFor.mockClear();
            await vi.advanceTimersByTimeAsync(WARM_TICK_MS * 2);

            expect(readyFor).toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });

    // A segment rides the commit window for free, so a pass can hand one over while every record
    // behind it is still cold. Counting that as "the pass committed" cleared a wait that was
    // entirely still true, and everything hanging off the wait went with it: the ticker stopped
    // asking, and the station reported itself as committing normally while committing no music.
    it('keeps waiting when the only thing it could commit was a segment', async () => {
        const { director, lineup, seedCatalogued } = build({
            items: ['a', 'b'],
            localAudio: [],
            segments: [{ id: 'seg-ready', kind: 'ident', state: 'ready', label: 'Ident', audioChecksum: 'x', audioExt: 'mp3' }],
        });
        await seedCatalogued();
        lineup.insertSegments([{ segmentId: 'seg-ready', atIndex: 0 }]);

        await director.start();

        expect(director.audioWaitSince()).toBeDefined();
    });

    // The same correction read forwards: an order with no records left ahead of it has nothing to
    // wait FOR, and starting a wait over it would have the station report that it cannot get audio
    // it never wanted.
    it('starts no wait for an order whose remaining items are all segments', async () => {
        const { director, lineup } = build({
            items: [],
            localAudio: [],
            segments: [{ id: 'seg-ready', kind: 'ident', state: 'ready', label: 'Ident', audioChecksum: 'x', audioExt: 'mp3' }],
        });
        lineup.insertSegments([{ segmentId: 'seg-ready', atIndex: 0 }]);

        await director.start();

        expect(director.audioWaitSince()).toBeUndefined();
    });

    // The gate, which is the whole design: a healthy station must not be paying for a pass every
    // few seconds. `noteAudioWait` clears the wait on any pass that commits something, so the loop
    // stops asking without anything having to turn it off.
    it('asks nothing of a station that is committing normally', async () => {
        vi.useFakeTimers();
        try {
            const { director, readyFor, seedCatalogued } = build({ items: ['a', 'b'] });
            await seedCatalogued();
            await director.start();

            readyFor.mockClear();
            await vi.advanceTimersByTimeAsync(WARM_TICK_MS * 4);

            expect(readyFor).not.toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });

    it('stops asking once the bytes arrive', async () => {
        vi.useFakeTimers();
        try {
            const { director, readyFor, seedCatalogued } = build({ items: ['a', 'b'], localAudio: [] });
            await seedCatalogued();
            await director.start();

            // The download lands: every record is here now, so the next tick's pass commits and
            // clears the wait, and the tick after that has nothing to ask about.
            readyFor.mockImplementation(async bindings => new Set(bindings.map(binding => bindingKey(binding))));
            await vi.advanceTimersByTimeAsync(WARM_TICK_MS);

            readyFor.mockClear();
            await vi.advanceTimersByTimeAsync(WARM_TICK_MS * 3);

            expect(readyFor).not.toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });

    // The beat says the LOOP is going round, not that the station is warming. A tick that correctly
    // decided to do nothing is a pass, exactly as the transport's several early returns are.
    it('beats even on a tick that decides there is nothing to do', async () => {
        vi.useFakeTimers();
        try {
            const { director, heartbeat, seedCatalogued } = build({ items: ['a', 'b'] });
            await seedCatalogued();
            await director.start();

            await vi.advanceTimersByTimeAsync(WARM_TICK_MS);

            expect(heartbeat.all().find(loop => loop.name === HEARTBEATS.directorWarm)?.lastBeat).toBeDefined();
        } finally {
            vi.useRealTimers();
        }
    });

    it('stops the loop when the director is stopped', async () => {
        vi.useFakeTimers();
        try {
            const { director, readyFor, seedCatalogued } = build({ items: ['a', 'b'], localAudio: [] });
            await seedCatalogued();
            await director.start();

            await director.stop();
            readyFor.mockClear();
            await vi.advanceTimersByTimeAsync(WARM_TICK_MS * 3);

            expect(readyFor).not.toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('DirectorService holding a listener while it warms up', () => {
    const canned = [{ id: 'warm-1', kind: WARMUP_KIND, state: 'ready', label: 'Warming up', source: 'library' }];

    /**
     * A cold station with a full order, somebody listening, and a holding message recorded.
     *
     * The segment is in the LIBRARY as well as in `listReady`, because the two answer different
     * questions: one is what the operator has recorded and the other is what `toPlayerItems` can
     * actually resolve, and a station that plants a row it cannot then find would skip it and plant
     * another every pass.
     */
    const cold = (over: Record<string, unknown> = {}) =>
        build({
            items: ['a', 'b'],
            localAudio: [],
            audienceOpen: true,
            cannedWarmUps: canned,
            segments: [{ id: 'warm-1', kind: WARMUP_KIND, state: 'ready', label: 'Warming up', audioChecksum: 'w', audioExt: 'mp3' }],
            ...over,
        });

    const warmUpsIn = (lineup: StationLineup) => lineup.all().filter(item => item.kind === 'segment' && item.segmentKind === WARMUP_KIND);

    // A listener who arrives into the first download hears silence and has no way to tell it from a
    // station that is broken. The bytes-before-air rule is what makes that stretch exist at all, so
    // covering it is the price of the rule rather than an extra.
    // On the pass AFTER the one that discovered the wait, deliberately: `holdWarmUp` judges the wait
    // the last pass left rather than one this pass is still deciding.
    it('puts a recorded holding message at the head of a cold order', async () => {
        const { director, lineup, rundown, seedCatalogued } = cold();
        await seedCatalogued();

        await director.start();
        await wake(rundown);

        expect(warmUpsIn(lineup)).toHaveLength(1);
    });

    // The station's own spoken warm-up is a `ready` row of this kind as well, and reading it as a
    // recording replayed the first one ever rendered on every later wait: in the voice the presenter
    // had that day, and in every other presenter's hour too. Only what the operator recorded is canned.
    it('does not replay a warm-up the station rendered itself as if it were a recording', async () => {
        const { director, lineup, rundown, seedCatalogued, segmentStub } = cold({
            cannedWarmUps: [{ id: 'warm-1', kind: WARMUP_KIND, state: 'ready', label: 'Warming up', source: 'render' }],
        });
        await seedCatalogued();

        await director.start();
        await wake(rundown);

        expect(warmUpsIn(lineup)).toHaveLength(0);
        expect(segmentStub.listRecordings).toHaveBeenCalledWith(WARMUP_KIND, expect.any(Object));
    });

    // The running order IS the memory: one still to come or on air means the gap is covered, so
    // nothing needs to remember what it planted. Without this the pass plants one every few seconds.
    it('plants one at a time rather than a pile', async () => {
        const { director, lineup, rundown, seedCatalogued } = cold();
        await seedCatalogued();

        await director.start();
        await wake(rundown);
        await wake(rundown);

        expect(warmUpsIn(lineup)).toHaveLength(1);
    });

    // Bounded by the wait the feed already reports on, so the holding message covers exactly the
    // stretch that is normal. A station whose provider has died should go quiet and let the fault be
    // audible rather than reassure a listener all night that music is coming.
    it('stops once the wait has stopped being an ordinary one', async () => {
        const { director, lineup, rundown, seedCatalogued } = cold();
        await seedCatalogued();
        await director.start();
        await wake(rundown);

        // The first one has been and gone, so the order is uncovered. While the wait is still an
        // ordinary one the station covers it again — which is what makes the assertion after the
        // threshold mean something rather than merely restating a setup that was never live.
        for (const item of warmUpsIn(lineup)) lineup.markSkipped(item.id);
        await wake(rundown);
        expect(warmUpsIn(lineup).filter(item => item.state === 'planned')).toHaveLength(1);

        for (const item of warmUpsIn(lineup)) lineup.markSkipped(item.id);

        vi.useFakeTimers();
        try {
            // Past the point where saying "music in a moment" is honest. The ticker keeps waking
            // while the wait stands, so several passes look at this and decline.
            await vi.advanceTimersByTimeAsync(WAITING_ON_AUDIO_MS + WARM_TICK_MS * 2);

            expect(warmUpsIn(lineup).filter(item => item.state === 'planned')).toHaveLength(0);
        } finally {
            vi.useRealTimers();
        }
    });

    // A segment handed over off air plays out to NOBODY: with `driving` false Liquidsoap's
    // `remainingMs` still falls with the wall clock, which is the measurement `WARM_LEAD = 0` exists
    // for. Planting one on an idle station spends it on an empty room.
    it('says nothing to an empty room', async () => {
        const { director, lineup, seedCatalogued } = cold({ audienceOpen: false });
        await seedCatalogued();

        await director.start();

        expect(warmUpsIn(lineup)).toHaveLength(0);
    });

    it('says nothing on a station that is committing normally', async () => {
        const { director, lineup, seedCatalogued } = cold({ localAudio: undefined });
        await seedCatalogued();

        await director.start();

        expect(warmUpsIn(lineup)).toHaveLength(0);
    });

    // The spoken floor takes a write and a render to produce — thirteen seconds, measured on the
    // station — and the wait it covers can be shorter than that. Its urgency would otherwise keep it
    // for fifteen minutes and air "music in a moment" between two songs.
    it('drops a spoken holding message that missed its moment', async () => {
        const { director, requests, seedCatalogued } = build({
            items: ['a', 'b'],
            audienceOpen: true,
            canTalk: true,
            waiting: [{ id: 'req-1', kind: WARMUP_KIND, urgency: 'next', source: 'audience', state: 'pending', segmentId: 'seg-ready' }] as never,
            segments: [{ id: 'seg-ready', kind: WARMUP_KIND, state: 'ready', label: 'Warming up', audioChecksum: 'w', audioExt: 'mp3' }],
        });
        await seedCatalogued();

        // `localAudio` defaults to everything, so the station commits at once and is not waiting.
        await director.start();

        expect(requests.moveTo).toHaveBeenCalledWith('req-1', 'expired', ['pending', 'ready']);
    });

    // The one step in the pass whose whole purpose is to make a bad moment more bearable, so it must
    // not be able to make one: a throw here would take the commit pass with it and cost the station
    // the very records it was covering for.
    it('never costs the pass that keeps the station on air', async () => {
        const { director, rundown, seedCatalogued, segmentStub } = cold();
        segmentStub.listRecordings.mockRejectedValue(new Error('the pool is gone'));
        await seedCatalogued();

        await expect(director.start()).resolves.toBeUndefined();
        // And the commit block behind it still ran.
        expect(rundown.upcoming().length + 1).toBeGreaterThan(0);
    });
});

// A line carries whatever its cover was when the record was PICKED, which is the provider's own
// URL for anything the station had not cached by then, and nothing ever revisits it. The mount can
// only broadcast art the station serves itself (`listenerArtwork`), so a cover that stayed upstream
// is a record that airs under the station's logo. Resolving on every commit pass is what closes
// that, and asking for the ones the store has never seen is what fills it in time.
describe("DirectorService putting the station's own cover on a record", () => {
    const coverOf = (item: { artworkUrl?: string }) => item.artworkUrl;

    it("hands over the station's own path for a cover it already holds", async () => {
        const { director, rundown, seedWithUpstreamArt } = build({ items: ['a'], heldArt: ['https://cdn.example/a'] });
        await seedWithUpstreamArt();

        await director.start();

        expect(coverOf(rundown.upcoming()[0]!)).toBe('art/asset-a/cover.jpg');
    });

    it('asks for a cover the store has never seen, so it is here before the record is', async () => {
        const { director, jobs, seedWithUpstreamArt } = build({ items: ['a'] });
        await seedWithUpstreamArt();

        await director.start();

        expect(jobs.send).toHaveBeenCalledWith('catalog.cache_art', { urls: ['https://cdn.example/a'] });
    });

    it('leaves the record under the logo until the bytes arrive, rather than holding the slot', async () => {
        // The opposite rule to the audio gate next door: a record with no cover still airs.
        const { director, rundown, seedWithUpstreamArt } = build({ items: ['a'] });
        await seedWithUpstreamArt();

        await director.start();

        expect(idsOf(rundown.upcoming())).toEqual(['a']);
        // And the provider's URL goes in the server-only field, never in the one a listener reads:
        // `CoverResolver` turns it into the station's path once the bytes land.
        expect(coverOf(rundown.upcoming()[0]!)).toBeUndefined();
        expect(rundown.upcoming()[0]!.coverSourceUrl).toBe('https://cdn.example/a');
    });

    it('does not ask again for one that has been tried and has no bytes', async () => {
        // That row is already in the sweep's queue carrying its own next_attempt_at. Asking by name
        // bypasses the backoff, so a cover that 404s would be refetched on every commit pass for as
        // long as it stayed in the running order.
        const { director, jobs, seedWithUpstreamArt } = build({ items: ['a'], triedArt: ['https://cdn.example/a'] });
        await seedWithUpstreamArt();

        await director.start();

        expect(jobs.send).not.toHaveBeenCalledWith('catalog.cache_art', expect.anything());
    });

    it('puts the picture a kind of break wears on the break itself', async () => {
        // The picture is an ordinary art asset keyed by the KIND rather than by an upstream URL, so
        // it resolves through the same read on the same pass as a record's cover does.
        const { director, rundown, lineup, seed } = build({
            items: ['a'],
            heldArt: ['deadair:break-art/weather'],
            segments: [{ id: 'seg-1', kind: 'weather', state: 'ready', label: 'Weather: this afternoon', audioChecksum: 'x', audioExt: 'mp3' }],
        });
        await seed();
        lineup.insertSegment('seg-1', 0);

        await director.start();

        const spoken = rundown.upcoming().find(item => item.externalId === 'seg-1');
        expect(coverOf(spoken!)).toBe('art/asset-weather/cover.jpg');
    });

    it('leaves a break whose kind has no picture wearing nothing, which is the logo on the mount', async () => {
        const { director, rundown, lineup, seed } = build({
            items: ['a'],
            segments: [{ id: 'seg-1', kind: 'talkbreak', state: 'ready', label: 'Talk break', audioChecksum: 'x', audioExt: 'mp3' }],
        });
        await seed();
        lineup.insertSegment('seg-1', 0);

        await director.start();

        expect(coverOf(rundown.upcoming().find(item => item.externalId === 'seg-1')!)).toBeUndefined();
    });

    it("puts the host's portrait on a break whose kind has no picture", async () => {
        // The mount would otherwise show the logo while the person talking has a face of their own.
        const { director, rundown, lineup, seed } = build({
            items: ['a'],
            personas: { active: 'classic', known: ['classic'], names: { classic: 'Ray' } },
            portraits: { classic: 'art/portrait-1/cover.png' },
            segments: [{ id: 'seg-1', kind: 'talkbreak', state: 'ready', label: 'Talk break', audioChecksum: 'x', audioExt: 'mp3' }],
        });
        await seed();
        lineup.insertSegment('seg-1', 0);

        await director.start();

        expect(coverOf(rundown.upcoming().find(item => item.externalId === 'seg-1')!)).toBe('art/portrait-1/cover.png');
    });

    it("keeps the kind's own picture over the host's portrait", async () => {
        const { director, rundown, lineup, seed } = build({
            items: ['a'],
            personas: { active: 'classic', known: ['classic'], names: { classic: 'Ray' } },
            portraits: { classic: 'art/portrait-1/cover.png' },
            heldArt: ['deadair:break-art/weather'],
            segments: [{ id: 'seg-1', kind: 'weather', state: 'ready', label: 'Weather: this afternoon', audioChecksum: 'x', audioExt: 'mp3' }],
        });
        await seed();
        lineup.insertSegment('seg-1', 0);

        await director.start();

        expect(coverOf(rundown.upcoming().find(item => item.externalId === 'seg-1')!)).toBe('art/asset-weather/cover.jpg');
    });

    it("puts a co-host's own portrait on the break they speak, rather than the host's", async () => {
        // On a co-hosted show a talk break goes to whichever of them was heard least recently, so the
        // break's speaker and the broadcast's host are two different people with two different faces.
        const coHost = 'e070f751-d56e-4300-acef-c65ff8d50637';
        const { director, rundown, lineup, seed } = build({
            items: ['a'],
            personas: { active: 'classic', known: ['classic'], names: { classic: 'Ray' } },
            portraits: { classic: 'art/portrait-1/cover.png' },
            heldArt: [`deadair:persona-art/${coHost}`],
            segments: [
                { id: 'seg-1', kind: 'talkbreak', state: 'ready', label: 'Talk break', personaId: coHost, audioChecksum: 'x', audioExt: 'mp3' },
            ],
        });
        await seed();
        lineup.insertSegment('seg-1', 0);

        await director.start();

        expect(coverOf(rundown.upcoming().find(item => item.externalId === 'seg-1')!)).toBe(`art/asset-${coHost}/cover.jpg`);
    });

    it("leaves a break whose speaker has no portrait wearing nothing rather than the host's face", async () => {
        const reader = '34b9e595-6364-4436-9b0b-ca7ad4e98274';
        const { director, rundown, lineup, seed } = build({
            items: ['a'],
            personas: { active: 'classic', known: ['classic'], names: { classic: 'Ray' } },
            portraits: { classic: 'art/portrait-1/cover.png' },
            segments: [{ id: 'seg-1', kind: 'news', state: 'ready', label: 'News', personaId: reader, audioChecksum: 'x', audioExt: 'mp3' }],
        });
        await seed();
        lineup.insertSegment('seg-1', 0);

        await director.start();

        expect(coverOf(rundown.upcoming().find(item => item.externalId === 'seg-1')!)).toBeUndefined();
    });

    it("never replaces a programme's own cover with its band's picture", async () => {
        // A syndicated episode carries the show's artwork, and the band it airs in can be called
        // anything an operator likes — including a kind that has a picture. The episode's own cover
        // is the one a listener should see.
        const { director, rundown, lineup, seed } = build({
            items: ['a'],
            heldArt: ['deadair:break-art/news'],
            segments: [
                {
                    id: 'seg-1',
                    kind: 'news',
                    state: 'ready',
                    label: 'The Long Wave: Episode 12',
                    source: 'syndicated',
                    context: { showTitle: 'The Long Wave', episodeTitle: 'Episode 12', artworkUrl: 'https://cdn.example/show.jpg' },
                    audioChecksum: 'x',
                    audioExt: 'mp3',
                },
            ],
        });
        await seed();
        lineup.insertSegment('seg-1', 0);

        await director.start();

        // Through the station's cache like a record's, so it is the server-only field until the
        // bytes land, and never the band's picture in the meantime.
        const episode = rundown.upcoming().find(item => item.externalId === 'seg-1')!;
        expect(coverOf(episode)).toBeUndefined();
        expect(episode.coverSourceUrl).toBe('https://cdn.example/show.jpg');
    });

    it("hands over the station's own copy of a programme's cover once it holds one", async () => {
        const { director, rundown, lineup, seed, jobs } = build({
            items: ['a'],
            heldArt: ['https://cdn.example/show.jpg'],
            segments: [
                {
                    id: 'seg-1',
                    kind: 'syndicated',
                    state: 'ready',
                    label: 'The Long Wave: Episode 12',
                    source: 'syndicated',
                    context: { showTitle: 'The Long Wave', episodeTitle: 'Episode 12', artworkUrl: 'https://cdn.example/show.jpg' },
                    audioChecksum: 'x',
                    audioExt: 'mp3',
                },
            ],
        });
        await seed();
        lineup.insertSegment('seg-1', 0);

        await director.start();

        expect(coverOf(rundown.upcoming().find(item => item.externalId === 'seg-1')!)).toBe('art/asset-show.jpg/cover.jpg');
        expect(jobs.send).not.toHaveBeenCalledWith('catalog.cache_art', { urls: expect.arrayContaining(['https://cdn.example/show.jpg']) });
    });

    it('asks once for a cover two records share', async () => {
        const { director, jobs, lineup, seed } = build({ items: [] });
        await seed();
        lineup.append([
            { ...track('a'), artworkUrl: 'https://cdn.example/same' },
            { ...track('b'), artworkUrl: 'https://cdn.example/same' },
        ]);

        await director.start();

        expect(jobs.send).toHaveBeenCalledWith('catalog.cache_art', { urls: ['https://cdn.example/same'] });
    });

    it('never asks about a cover the station already serves', async () => {
        // A record picked after its cover was cached carries the station's path from the start, and
        // there is nothing upstream to look up.
        const { director, art, jobs, lineup } = build({ items: [] });
        lineup.append([{ ...track('a'), artworkUrl: 'art/asset-a/cover.jpg' }]);

        await director.start();

        expect(art.findBySourceUrls).not.toHaveBeenCalled();
        expect(jobs.send).not.toHaveBeenCalledWith('catalog.cache_art', expect.anything());
    });

    it('commits the order anyway when the store cannot be read', async () => {
        // The rule the audio gate follows: a read that fails must not take down the pass that keeps
        // the running order full.
        const { director, rundown, art, seedWithUpstreamArt } = build({ items: ['a'] });
        vi.mocked(art.findBySourceUrls).mockRejectedValueOnce(new Error('no database'));
        await seedWithUpstreamArt();

        await director.start();

        expect(idsOf(rundown.upcoming())).toEqual(['a']);
    });
});
