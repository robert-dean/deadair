import { DateTime } from 'luxon';
// A pick names a work; an item has to name a COPY, because that is what the
// player is handed. Everything worth testing here is a way of failing to make
// that step: a work no provider still serves, a name the catalog has never seen,
// a pick that resolves but whose metadata is missing. Each one has to cost one
// track and not a gap on the mount.

import { describe, expect, it, vi } from 'vitest';
import type { MixJudgeRepository } from '../../../src/modules/director/mix.judge.repository.js';
import { judgeKey } from '../../../src/modules/director/mix.flow.js';
import type { MixFlow } from '../../../src/modules/schedule/types/mix.types.js';
import type { AppConfig } from '@maroonedsoftware/appconfig';
import type { Logger } from '@maroonedsoftware/logger';
import type { ActivityRecorder } from '../../../src/modules/activity/activity.recorder.js';

import type { BlockRule } from '../../../src/modules/director/block.rules.js';
import type { LyricLabelsRepository } from '../../../src/modules/lyrics/lyric.labels.repository.js';
import { NeverPlay } from '../../../src/modules/director/never.play.js';
import { ADVISORY_KEY } from '../../../src/modules/director/advisory.policy.js';
import { discoveryCap, DISCOVER_KEY, MAX_DISCOVERIES, MIN_DISCOVERIES, PickResolver } from '../../../src/modules/director/pick.resolver.js';
import { TEMPO_FLOW_KEY } from '../../../src/modules/director/tempo.flow.js';
import type { ProviderTrackLookup } from '../../../src/modules/director/provider.track.lookup.js';
import type { CatalogResolverService } from '../../../src/modules/catalog/ingest/catalog.resolver.service.js';
import type { CandidatesRepository, TrackBinding } from '../../../src/modules/director/candidates.repository.js';
import type { PlayHistoryRepository } from '../../../src/modules/director/play.history.repository.js';
import { artistKey, spacingKeys } from '../../../src/modules/director/rotation.keys.js';
import { DEFAULT_RULES, NO_RULES, type ResolvedRules } from '../../../src/modules/director/rotation.rules.js';
import type { TrackPick } from '../../../src/modules/director/set.generator.js';
import { TRACK_LENGTH_KEYS } from '../../../src/modules/director/track.length.js';
import type { TracksRepository } from '../../../src/modules/catalog/tracks.repository.js';
import type { AnalysisRepository, StoredAnalysis } from '../../../src/modules/analysis/analysis.repository.js';
import { StationIdentity } from '../../../src/modules/shared/station.identity.js';
import type { RundownTrack } from '../../../src/modules/playout/rundown.js';
import type { PluginRegistry } from '../../../src/modules/plugins/plugin.registry.js';
import type { RepeatWatch } from '../../../src/modules/director/repeat.watch.js';

const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as unknown as Logger;

/** The feed's write side. A discovery is the one thing here that reaches it; see its own case below. */
const activity = { record: vi.fn(async () => undefined) } as unknown as ActivityRecorder;

/**
 * Rules that suppress nothing, which is what every test about RESOLUTION wants.
 *
 * The resolver now judges as well as resolves, so a test asking "does this pick become a copy" has
 * to say it is not also asking "may this pick air". The rule tests below pass their own.
 */
const OPEN_RULES: ResolvedRules = { ...DEFAULT_RULES, repeatWindowDays: 0, artistCooldownMinutes: 0, maxPerArtist: 0 };

/** `resolve` with the rules filled in, so the resolution tests read as they did before it took them. */
const resolve = (resolver: PickResolver, picks: readonly TrackPick[], preference?: readonly string[]) =>
    resolver.resolve(picks, OPEN_RULES, { preference });

interface Options {
    /** Each record's energy percentile against the library, by track id, for a split by energy. */
    energies?: Record<string, number>;
    /** The station's never-play rules, as the repository answers them. None unless a case says so. */
    blockRules?: BlockRule[];
    /** What each track is about, as `subjectsForTracks` answers it. */
    subjects?: Map<string, string>;
    /** Each track's genres, as `tagsFor` answers them. */
    tags?: Record<string, string[]>;
    bindings?: Record<string, TrackBinding>;
    /**
     * Plugin ids the registry should report as able to deliver audio.
     *
     * Absent leaves the registry empty, which `streamCapableIds` answers as `undefined` — "do not
     * filter" — so every other test here is about the ranking rather than the capability.
     */
    streamCapable?: string[];
    metadata?: Record<string, { title: string; credit: string; album?: string; year?: number; artworkUrl?: string }>;
    /**
     * What the catalog answers for a name, keyed `Artist — Title`.
     *
     * A bare string is the id, and the row is taken to be spelled exactly as it was searched
     * for. An object is a row whose own title or lead artist DIFFER from the pick that found
     * it, which is the case the keys have to come off.
     */
    byName?: Record<string, string | { trackId: string; title: string; artist: string }>;
    /** What the station thinks of each track: -1 disliked, 0 unrated, 1 liked. Absent means unrated. */
    ratings?: Record<string, number>;
    /** Track ids with a suspension in force. */
    suspended?: string[];
    /** Song keys inside the repeat window, as `play_history` would answer them. */
    recentSongs?: string[];
    /** The acts the library knows as acts of their own, as `knownActs` answers. */
    knownActs?: string[];
    /** When each recent song last aired, in hours ago, for the repeat window giving way. */
    recentAges?: Record<string, number>;
    /** Artist keys inside the cooldown. */
    recentArtists?: string[];
    /**
     * The trusted `data` blob per track id. The repository has already dropped anything
     * not worth acting on, so what arrives here is a measurement the station believes.
     *
     * Typed loosely on purpose: it is jsonb a plugin wrote, and the resolver is the first
     * thing that looks inside it, so the tests below have to be able to put the wrong
     * shape in it.
     */
    analysis?: Record<string, Record<string, unknown>>;
    /** What a provider has, keyed the way `byName` is: `Artist — Title`. */
    atProvider?: Record<string, { pluginId: string; track: { id: string; title: string; artists: string[] } }>;
    /** Whether `rotation.discover` is on. On is the default, as it is in the registry. */
    discover?: boolean;
    /** Anything else in `deadair.settings`, for a test about a setting rather than about resolution. */
    settings?: Record<string, unknown>;
    /** Whether any plugin can be searched at all. */
    canLookUp?: boolean;
    /** An ingest that refuses the item, as one with no credited artist does. */
    ingestSkips?: boolean;
    /** The canonical id an ingest answers with. */
    ingestsAs?: string;
    /** Whether the ingest attached the copy to a work the catalog already held, rather than creating one. */
    ingestsOntoExisting?: boolean;
    /** Each catalog row's own title and lead artist, as `findById` answers them. */
    byId?: Record<string, { title: string; artist: string }>;
    /** The release year the catalog knows per track id. A track absent from this has none. */
    years?: Record<string, number>;
    /** Artist keys `dislikedArtistKeys` answers with, for a record the library does not hold. */
    dislikedArtists?: string[];
    /** The model's stored answers per track id, by question key. */
    answers?: Record<string, Record<string, boolean>>;
    /** The schema version every stored analysis carries; 2 is the first with a pulse. */
    analysisVersion?: number;
}

const binding = (trackId: string, pluginId = 'deadair.spotify', durationMs?: number): TrackBinding => ({
    trackId,
    pluginId,
    externalId: `ext-${trackId}`,
    ...(durationMs === undefined ? {} : { durationMs }),
});

function build(options: Options = {}) {
    const judgements = {
        answersFor: vi.fn(
            async (trackIds: readonly string[]) =>
                new Map(trackIds.flatMap(id => (options.answers?.[id] === undefined ? [] : [[id, new Map(Object.entries(options.answers[id]!))]]))),
        ),
        askLater: vi.fn(async () => {}),
    } as unknown as MixJudgeRepository & { askLater: ReturnType<typeof vi.fn> };
    const blockRules = { list: vi.fn(async () => options.blockRules ?? []) } as never;
    const candidates = {
        knownActs: vi.fn(async (acts: readonly string[]) => new Set(acts.filter(act => (options.knownActs ?? []).includes(act)))),
        namesFor: vi.fn(async () => new Map<string, { title: string; album?: string }>()),
        tagsFor: vi.fn(async (trackIds: readonly string[]) => new Map(trackIds.flatMap(id => (options.tags?.[id] ? [[id, options.tags[id]!]] : [])))),
        // The first of a track's tags stands in for its band's main genre.
        mainGenresFor: vi.fn(
            async (trackIds: readonly string[]) => new Map(trackIds.flatMap(id => (options.tags?.[id]?.[0] ? [[id, options.tags[id]![0]!]] : []))),
        ),
        bindingsFor: vi.fn(async (trackIds: readonly string[]) => {
            const found = new Map<string, TrackBinding>();
            for (const id of trackIds) {
                const match = options.bindings?.[id];
                if (match) found.set(id, match);
            }
            return found;
        }),
        findByName: vi.fn(async (title: string, artist: string) => {
            const found = options.byName?.[`${artist} — ${title}`];
            if (found === undefined) return undefined;
            return typeof found === 'string' ? { trackId: found, title, artist } : found;
        }),
        findById: vi.fn(async (trackId: string) => {
            const row = options.byId?.[trackId];
            return row === undefined ? undefined : { trackId, ...row };
        }),
        standingsFor: vi.fn(async (trackIds: readonly string[]) => {
            const found = new Map<string, { rating: number; suspended: boolean }>();
            for (const id of trackIds) {
                const rating = options.ratings?.[id];
                const suspended = options.suspended?.includes(id) === true;
                if (rating !== undefined || suspended) found.set(id, { rating: rating ?? 0, suspended });
            }
            return found;
        }),
        yearsFor: vi.fn(async (trackIds: readonly string[]) => {
            const found = new Map<string, number>();
            for (const id of trackIds) {
                const year = options.years?.[id];
                if (year !== undefined) found.set(id, year);
            }
            return found;
        }),
    } as unknown as CandidatesRepository;

    const history = {
        songKeysSince: vi.fn(async (days: number) => new Set(days > 0 ? (options.recentSongs ?? []) : [])),
        artistKeysSince: vi.fn(async (minutes: number) => new Set(minutes > 0 ? (options.recentArtists ?? []) : [])),
        lastAiredSince: vi.fn(
            async (days: number) =>
                new Map(days > 0 ? Object.entries(options.recentAges ?? {}).map(([key, hours]) => [key, DateTime.utc().minus({ hours })]) : []),
        ),
    } as unknown as PlayHistoryRepository;

    const tracks = {
        dislikedArtistKeys: vi.fn(async (names: readonly string[]) => {
            const keys = names.map(name => name.toLowerCase());
            return new Set((options.dislikedArtists ?? []).filter(key => keys.includes(key)));
        }),
        findByIds: vi.fn(async (trackIds: readonly string[]) => {
            const found = new Map<string, NonNullable<Options['metadata']>[string]>();
            for (const id of trackIds) {
                const match = options.metadata?.[id];
                if (match) found.set(id, match);
            }
            return found;
        }),
    } as unknown as TracksRepository;

    const analysis = {
        trustedAnalysisFor: vi.fn(async (ids: readonly string[]) => {
            const found = new Map<string, StoredAnalysis>();
            for (const id of ids) {
                const measured = options.analysis?.[id];
                if (measured) found.set(id, { trackId: id, schemaVersion: options.analysisVersion ?? 1, data: measured } as StoredAnalysis);
            }
            return found;
        }),
        energiesFor: vi.fn(
            async (ids: readonly string[]) =>
                new Map(
                    ids.flatMap(id =>
                        options.energies?.[id] === undefined
                            ? []
                            : [[id, { percentile: options.energies[id]!, from: 'loudnessAndBrightness' as const }] as const],
                    ),
                ),
        ),
    } as unknown as AnalysisRepository;

    // The rung under the catalog: a provider that has the record under that exact name, and the
    // ingest that turns it into a row. Both silent by default -- no provider carries anything --
    // so every test above this one behaves as it did before the rung existed.
    const find = vi.fn(async (title: string, artist: string) => options.atProvider?.[`${artist} — ${title}`]);
    const lookup = {
        canLookUp: () => options.canLookUp ?? true,
        find,
    } as unknown as ProviderTrackLookup;

    const ingestTrack = vi.fn(async (pluginId: string, track: { id: string }, origin: string) => {
        if (options.ingestSkips) return { status: 'skipped' as const, reason: 'no-artist' as const };
        ingested.push({ pluginId, externalId: track.id, origin });
        return { status: 'ingested' as const, trackId: options.ingestsAs ?? `cat-${track.id}`, created: !options.ingestsOntoExisting };
    });
    const ingested: { pluginId: string; externalId: string; origin: string }[] = [];
    const ingest = { ingestTrack } as unknown as CatalogResolverService;

    const values: Record<string, unknown> = { [DISCOVER_KEY]: options.discover ?? true, ...options.settings };
    const config = { get: (key: string, fallback: unknown) => values[key] ?? fallback } as unknown as AppConfig;

    // `list()` empty means `streamCapableIds` answers undefined, so bindings are not filtered and every
    // assertion below is about the ranking rather than about the capability. The filtering itself is
    // tested in candidates.repository.test.ts, where the rows are.
    // Only `list()` is reached, and only to ask which plugins can be asked for audio. The records are
    // shaped just enough for `asStreamPlugin` to say yes: active, a manifest declaring `stream`, and a
    // `resolveStreamUrl` to call.
    const plugins = {
        list: () =>
            (options.streamCapable ?? []).map(id => ({
                status: 'active',
                manifest: { id, capabilities: ['catalog', 'stream'] },
                instance: { resolveStreamUrl: async () => undefined },
            })),
    } as unknown as PluginRegistry;

    const labels = { subjectsForTracks: vi.fn(async () => options.subjects ?? new Map<string, string>()) } as unknown as LyricLabelsRepository;

    const repeatWatch = { gaveWay: vi.fn(), clear: vi.fn() } as unknown as RepeatWatch;

    return {
        resolver: new PickResolver(
            candidates,
            new NeverPlay(blockRules, candidates, config, labels, logger),
            tracks,
            analysis,
            history,
            lookup,
            ingest,
            plugins,
            activity,
            repeatWatch,
            new StationIdentity(),
            judgements,
            config,
            logger,
        ),
        judgements,
        repeatWatch,
        candidates,
        tracks,
        analysis,
        history,
        find,
        ingestTrack,
        ingested: () => ingested,
    };
}

describe('PickResolver', () => {
    it('turns a pick into the copy a provider will actually serve', async () => {
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1', 'deadair.navidrome', 240_000) },
            metadata: { 'track-1': { title: 'Windowlicker', credit: 'Aphex Twin', album: 'Windowlicker', year: 1999, artworkUrl: 'art/1' } },
        });

        const resolved = await resolve(resolver, [{ title: 'Windowlicker', artist: 'Aphex Twin', trackId: 'track-1' }]);

        expect(resolved).toEqual([
            {
                pluginId: 'deadair.navidrome',
                externalId: 'ext-track-1',
                title: 'Windowlicker',
                artists: ['Aphex Twin'],
                artist: 'Aphex Twin',
                durationMs: 240_000,
                album: 'Windowlicker',
                year: 1999,
                artworkUrl: 'art/1',
                trackId: 'track-1',
            },
        ]);
    });

    it('carries where a chart placed the record onto the record it resolves to', async () => {
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1') },
            metadata: { 'track-1': { title: 'Windowlicker', credit: 'Aphex Twin' } },
        });

        const [resolved] = await resolve(resolver, [
            { title: 'Windowlicker', artist: 'Aphex Twin', trackId: 'track-1', chart: { rank: 7, name: 'Top 100', peak: 3 } },
        ]);

        expect(resolved?.chart).toEqual({ rank: 7, name: 'Top 100', peak: 3 });
    });

    it('carries a deep cut onto the record it resolves to, and nothing onto one that is not', async () => {
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1'), 'track-2': binding('track-2') },
            metadata: { 'track-1': { title: 'Windowlicker', credit: 'Aphex Twin' }, 'track-2': { title: 'Xtal', credit: 'Aphex Twin' } },
        });

        const resolved = await resolve(resolver, [
            { title: 'Windowlicker', artist: 'Aphex Twin', trackId: 'track-1', deepCut: true },
            { title: 'Xtal', artist: 'Aphex Twin', trackId: 'track-2' },
        ]);

        expect(resolved.find(track => track.trackId === 'track-1')?.deepCut).toBe(true);
        expect(resolved.find(track => track.trackId === 'track-2')).not.toHaveProperty('deepCut');
    });

    it('carries why the model picked a record onto it, and nothing onto one it gave no reason for', async () => {
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1'), 'track-2': binding('track-2') },
            metadata: { 'track-1': { title: 'Windowlicker', credit: 'Aphex Twin' }, 'track-2': { title: 'Xtal', credit: 'Aphex Twin' } },
        });

        const resolved = await resolve(resolver, [
            { title: 'Windowlicker', artist: 'Aphex Twin', trackId: 'track-1', pickedBecause: 'The brief asked for something jagged.' },
            { title: 'Xtal', artist: 'Aphex Twin', trackId: 'track-2' },
        ]);

        expect(resolved.find(track => track.trackId === 'track-1')?.pickedBecause).toBe('The brief asked for something jagged.');
        expect(resolved.find(track => track.trackId === 'track-2')).not.toHaveProperty('pickedBecause');
    });

    it('shows the credit as written on the release, not the identity it was chosen by', async () => {
        // The pick's artist is the lead, which is what a cooldown counts. A listener
        // should see what the record says.
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1') },
            metadata: { 'track-1': { title: 'Windowlicker', credit: 'Aphex Twin feat. Someone' } },
        });

        const [resolved] = await resolve(resolver, [{ title: 'Windowlicker', artist: 'Aphex Twin', trackId: 'track-1' }]);

        expect(resolved?.artists).toEqual(['Aphex Twin feat. Someone']);
    });

    it('skips a work no provider still serves, rather than airing a gap', async () => {
        // The catalog remembers it; every binding is marked missing. An item that
        // cannot resolve is silence on the mount for the length of a track.
        const { resolver } = build({ bindings: {}, metadata: {} });

        const resolved = await resolve(resolver, [{ title: 'Gone', artist: 'Nobody', trackId: 'track-1' }]);

        expect(resolved).toEqual([]);
        expect(logger.warn).toHaveBeenCalled();
    });

    it('keeps the rest of the batch when one pick cannot be played', async () => {
        const { resolver } = build({
            bindings: { 'track-2': binding('track-2') },
            metadata: { 'track-2': { title: 'B', credit: 'Two' } },
        });

        const resolved = await resolve(resolver, [
            { title: 'A', artist: 'One', trackId: 'track-1' },
            { title: 'B', artist: 'Two', trackId: 'track-2' },
        ]);

        expect(resolved.map(track => track.trackId)).toEqual(['track-2']);
    });

    it('matches a pick that arrived without an id, which is what a model will send', async () => {
        const { resolver, candidates } = build({
            byName: { 'Aphex Twin — Windowlicker': 'track-1' },
            bindings: { 'track-1': binding('track-1') },
            metadata: { 'track-1': { title: 'Windowlicker', credit: 'Aphex Twin' } },
        });

        const resolved = await resolve(resolver, [{ title: 'Windowlicker', artist: 'Aphex Twin' }]);

        expect(resolved).toHaveLength(1);
        expect(candidates.findByName).toHaveBeenCalledWith('Windowlicker', 'Aphex Twin');
    });

    it('drops a name neither the catalog nor any provider has, rather than guessing', async () => {
        // A near-miss airs the wrong record instead of failing visibly, so nothing here is
        // approximate: the lookup refuses anything that is not an exact normalized match.
        const { resolver } = build({ byName: {}, atProvider: {} });

        expect(await resolve(resolver, [{ title: 'Invented', artist: 'Hallucinated' }])).toEqual([]);
    });

    it('takes an id at its word rather than looking it up again', async () => {
        const { resolver, candidates } = build({
            bindings: { 'track-1': binding('track-1') },
            metadata: { 'track-1': { title: 'A', credit: 'One' } },
        });

        await resolve(resolver, [{ title: 'A', artist: 'One', trackId: 'track-1' }]);

        expect(candidates.findByName).not.toHaveBeenCalled();
    });

    it('falls back to the pick when the catalog has nothing to add', async () => {
        const { resolver } = build({ bindings: { 'track-1': binding('track-1') }, metadata: {} });

        const [resolved] = await resolve(resolver, [{ title: 'A', artist: 'One', trackId: 'track-1' }]);

        expect(resolved).toMatchObject({ title: 'A', artists: ['One'] });
    });

    it('asks for the bindings and the metadata once for the whole batch', async () => {
        // A refill of fifteen tracks has to cost the same two queries as one.
        const { resolver, candidates, tracks } = build({
            bindings: { 'track-1': binding('track-1'), 'track-2': binding('track-2') },
            metadata: {},
        });

        await resolve(resolver, [
            { title: 'A', artist: 'One', trackId: 'track-1' },
            { title: 'B', artist: 'Two', trackId: 'track-2' },
        ]);

        expect(candidates.bindingsFor).toHaveBeenCalledOnce();
        expect(tracks.findByIds).toHaveBeenCalledOnce();
    });

    it('passes the operator source preference down to the binding choice', async () => {
        const { resolver, candidates } = build({ bindings: { 'track-1': binding('track-1') }, metadata: {} });

        await resolve(resolver, [{ title: 'A', artist: 'One', trackId: 'track-1' }], ['deadair.navidrome']);

        // The advisory policy rides alongside it, because the copy a work resolves to is decided by
        // both: the policy chooses the VERSION and the preference chooses where it comes from.
        // The fourth argument is which providers can actually deliver audio; `undefined` here because
        // this build's registry is empty, which deliberately means "do not filter" rather than "nothing
        // can play" — see `streamCapableIds`.
        expect(candidates.bindingsFor).toHaveBeenCalledWith(['track-1'], ['deadair.navidrome'], 'prefer-explicit', undefined);
    });

    it('hands the station advisory policy to the binding choice', async () => {
        const { resolver, candidates } = build({
            bindings: { 'track-1': binding('track-1') },
            metadata: {},
            settings: { [ADVISORY_KEY]: 'prefer-clean' },
        });

        await resolve(resolver, [{ title: 'A', artist: 'One', trackId: 'track-1' }]);

        expect(candidates.bindingsFor).toHaveBeenCalledWith(['track-1'], [], 'prefer-clean', undefined);
    });

    it('tells the binding choice which providers can deliver audio', async () => {
        // The reason this argument exists: a provider can be in the catalog and unable to hand over a
        // record (Apple Music before its player container is wired, any catalog-only source), and
        // choosing it to deliver means the item is skipped on air instead of resolved to the copy that
        // would have played.
        const { resolver, candidates } = build({
            bindings: { 'track-1': binding('track-1') },
            metadata: {},
            streamCapable: ['deadair.navidrome'],
        });

        await resolve(resolver, [{ title: 'A', artist: 'One', trackId: 'track-1' }]);

        expect(candidates.bindingsFor).toHaveBeenCalledWith(['track-1'], [], 'prefer-explicit', new Set(['deadair.navidrome']));
    });

    it('answers an empty batch without touching the database', async () => {
        const { resolver, candidates } = build();

        expect(await resolve(resolver, [])).toEqual([]);
        expect(candidates.bindingsFor).not.toHaveBeenCalled();
    });
});

// The rung that makes "the provider's whole catalog" mean anything: the library is filled by
// walking playlists, so a perfectly good pick outside them matched nothing and was dropped. What is
// worth testing is that the record becomes a real catalog row (the player fetches through
// `track_sources`, so nothing else can air), that it is marked so the sync's sweep cannot bench it,
// and that every way this can fail costs one track rather than the batch.
describe('PickResolver discovering a record at a provider', () => {
    const missing = {
        byName: {},
        atProvider: {
            'Sleep — Dopesmoker': { pluginId: 'deadair.spotify', track: { id: 'sp_1', title: 'Dopesmoker', artists: ['Sleep'] } },
        },
        bindings: { 'cat-sp_1': binding('cat-sp_1') },
        metadata: { 'cat-sp_1': { title: 'Dopesmoker', credit: 'Sleep' } },
    };

    const pick = [{ title: 'Dopesmoker', artist: 'Sleep' }];

    it('takes a record the catalog has never seen into the catalog and airs it', async () => {
        const { resolver } = build(missing);

        const resolved = await resolve(resolver, pick);

        expect(resolved).toHaveLength(1);
        expect(resolved[0]).toMatchObject({ trackId: 'cat-sp_1', pluginId: 'deadair.spotify' });
    });

    it('carries the provider’s lead artist as identity and its credit line only for display', async () => {
        // Two different jobs, and the item used to do both with one field. A discovered record
        // shows the whole credit and is IDENTIFIED by the lead, so the keys it airs under are the
        // ones a repeat window and an artist cooldown are written with.
        const { resolver } = build({
            byName: {},
            atProvider: {
                'Drake — One Dance': {
                    pluginId: 'deadair.spotify',
                    track: { id: 'sp_2', title: 'One Dance', artists: ['Drake', 'Wizkid', 'Kyla'] },
                },
            },
            bindings: { 'cat-sp_2': binding('cat-sp_2') },
            metadata: { 'cat-sp_2': { title: 'One Dance', credit: 'Drake, Wizkid, Kyla' } },
        });

        const [resolved] = await resolve(resolver, [{ title: 'One Dance', artist: 'Drake' }]);

        expect(resolved).toMatchObject({ artist: 'Drake', artists: ['Drake, Wizkid, Kyla'] });
    });

    it('judges a discovered record by the row it became, not by the words that found it', async () => {
        // The provider spells the title with its guests in it and the pick did not. Keying the
        // pick meant the rules asked about a song the station would never write to
        // `play_history`, so a record inside the repeat window resolved cleanly and aired twice.
        const { resolver } = build({
            byName: {},
            atProvider: {
                'Usher — Yeah!': {
                    pluginId: 'deadair.spotify',
                    track: { id: 'sp_3', title: 'Yeah! (feat. Lil Jon & Ludacris)', artists: ['USHER', 'Lil Jon', 'Ludacris'] },
                },
            },
            bindings: { 'cat-sp_3': binding('cat-sp_3') },
            metadata: { 'cat-sp_3': { title: 'Yeah! (feat. Lil Jon & Ludacris)', credit: 'USHER, Lil Jon, Ludacris' } },
            recentSongs: ['usher:yeah feat lil jon ludacris'],
        });

        const withWindow: ResolvedRules = { ...OPEN_RULES, repeatWindowDays: 3 };
        expect(await resolver.resolve([{ title: 'Yeah!', artist: 'Usher' }], withWindow)).toEqual([]);
    });

    it('judges a copy attached to a work the catalog already held by that work’s own title', async () => {
        // 2026-10-20, live. The model named "Detroit Rock City (Edit)", which the strict name match
        // missed against the album cut the library has held since August; the provider answered
        // "Detroit Rock City - Edit" and the ingest attached that copy to the existing row. Keyed by
        // the provider's spelling, the pick asked the window about a song `play_history` never
        // writes (it writes the row's title), so the record aired at 10:30 and again at 14:08.
        const { resolver, candidates } = build({
            byName: {},
            atProvider: {
                'Kiss — Detroit Rock City (Edit)': {
                    pluginId: 'deadair.spotify',
                    track: { id: 'sp_edit', title: 'Detroit Rock City - Edit', artists: ['KISS'] },
                },
            },
            ingestsAs: 'track-drc',
            ingestsOntoExisting: true,
            byId: { 'track-drc': { title: 'Detroit Rock City', artist: 'KISS' } },
            bindings: { 'track-drc': binding('track-drc') },
            metadata: { 'track-drc': { title: 'Detroit Rock City', credit: 'KISS' } },
            recentSongs: ['kiss:detroit rock city'],
        });

        const withWindow: ResolvedRules = { ...OPEN_RULES, repeatWindowDays: 2 };
        expect(await resolver.resolve([{ title: 'Detroit Rock City (Edit)', artist: 'Kiss' }], withWindow)).toEqual([]);
        expect(candidates.findById).toHaveBeenCalledWith('track-drc');
    });

    it('does not read the row back for a record the ingest has just created', async () => {
        // A new row holds exactly the provider's strings, so the read would answer what is in hand.
        const { resolver, candidates } = build(missing);

        await resolve(resolver, pick);

        expect(candidates.findById).not.toHaveBeenCalled();
    });

    it('falls back to the provider’s strings when the existing row cannot be read', async () => {
        const { resolver } = build({ ...missing, ingestsOntoExisting: true });

        const [resolved] = await resolve(resolver, pick);

        expect(resolved).toMatchObject({ trackId: 'cat-sp_1', artist: 'Sleep' });
    });

    it('marks the copy as discovered, so the sync sweep cannot bench it', async () => {
        // It is in no playlist and a walk will never see it, so the sweep would mark it missing
        // within the hour of the station finding it.
        const { resolver, ingested } = build(missing);

        await resolve(resolver, pick);

        expect(ingested()).toEqual([{ pluginId: 'deadair.spotify', externalId: 'sp_1', origin: 'discovered' }]);
    });

    it('does not look anything up while the operator has that turned off', async () => {
        const { resolver, find } = build({ ...missing, discover: false });

        expect(await resolve(resolver, pick)).toEqual([]);
        expect(find).not.toHaveBeenCalled();
    });

    it('does not look anything up when the setting holds the STRING a settings row stores', async () => {
        // The case above hands over a real `false`, which passes whether or not anything coerces.
        // `deadair.settings` stores text and `'false'` is truthy, so an operator who switched
        // discovery off was still having records looked up and ingested.
        const { resolver, find } = build({ ...missing, settings: { [DISCOVER_KEY]: 'false' } });

        expect(await resolve(resolver, pick)).toEqual([]);
        expect(find).not.toHaveBeenCalled();
    });

    it('does not look anything up when no provider can be searched', async () => {
        const { resolver, find } = build({ ...missing, canLookUp: false });

        await resolve(resolver, pick);

        expect(find).not.toHaveBeenCalled();
    });

    it('never looks up a pick the catalog already holds', async () => {
        const { resolver, find } = build({
            byName: { 'Sleep — Dopesmoker': 'track-1' },
            bindings: { 'track-1': binding('track-1') },
            metadata: { 'track-1': { title: 'Dopesmoker', credit: 'Sleep' } },
        });

        await resolve(resolver, pick);

        expect(find).not.toHaveBeenCalled();
    });

    it('bounds how many records one refill may look up', async () => {
        // Every miss is a search across every provider. An unlucky batch would otherwise spend a
        // provider's whole rate budget on one refill.
        const { resolver, find } = build({ byName: {}, atProvider: {} });

        await resolve(
            resolver,
            Array.from({ length: MAX_DISCOVERIES + 5 }, (_, index) => ({ title: `T${index}`, artist: `A${index}` })),
        );

        expect(find).toHaveBeenCalledTimes(MAX_DISCOVERIES);
    });

    it('gives a whole batch a lookup each, rather than a fixed few', async () => {
        // The bound used to be a flat eight, sized for discovery as a garnish on an hour the library
        // could mostly fill — which is the one case this path does not exist for. A station briefed
        // on a style its playlists never covered needs a lookup for EVERY pick, so a twenty-four
        // pick refill spent its allowance a third of the way in and the rest were dropped without a
        // provider ever being asked about them.
        const { resolver, find } = build({ byName: {}, atProvider: {} });
        const batch = Array.from({ length: 24 }, (_, index) => ({ title: `T${index}`, artist: `A${index}` }));

        await resolve(resolver, batch);

        expect(find).toHaveBeenCalledTimes(batch.length);
    });

    it('lets a caller name its own lookup budget, for a batch that is not a refill', async () => {
        // An operator airing a published chart is the caller: 100 entries the library almost
        // certainly does not hold, against a refill cap of 32. There is no next refill here whose
        // rate budget the cap would be protecting, so held to it a chart lost two thirds of the
        // document somebody chose and reported it only at `info`.
        const { resolver, find } = build({ byName: {}, atProvider: {} });
        const chart = Array.from({ length: MAX_DISCOVERIES * 3 }, (_, index) => ({ title: `T${index}`, artist: `A${index}` }));

        await resolver.resolve(chart, OPEN_RULES, { discoveries: chart.length });

        expect(find).toHaveBeenCalledTimes(chart.length);
    });

    it('takes a caller’s budget of zero as none, rather than falling back to the refill cap', async () => {
        // `discoveries` is a budget and not a hint, so 0 has to mean 0. Reading it as absent would
        // make an explicit "look nothing up" quietly perform 32 provider searches.
        const { resolver, find } = build({ byName: {}, atProvider: {} });

        await resolver.resolve([{ title: 'T', artist: 'A' }], OPEN_RULES, { discoveries: 0 });

        expect(find).not.toHaveBeenCalled();
    });

    it('still gives a small batch room to discover more than it named', async () => {
        // The floor is the other half: a two-pick batch is not held to two lookups, because the
        // ordinary case is a station that owns most of what it names and misses one or two.
        expect(discoveryCap(2)).toBe(MIN_DISCOVERIES);
        expect(discoveryCap(MAX_DISCOVERIES * 2)).toBe(MAX_DISCOVERIES);
    });

    it('drops one track rather than the batch when the lookup throws', async () => {
        const { resolver, find } = build({
            byName: {},
            bindings: { 'track-1': binding('track-1') },
            metadata: { 'track-1': { title: 'A', credit: 'One' } },
        });
        find.mockRejectedValueOnce(new Error('the provider is down'));

        const resolved = await resolve(resolver, [
            { title: 'Dopesmoker', artist: 'Sleep' },
            { title: 'A', artist: 'One', trackId: 'track-1' },
        ]);

        expect(resolved.map(track => track.trackId)).toEqual(['track-1']);
    });

    it('drops the pick when the record cannot become a catalog row', async () => {
        // An item the provider credits to nobody. `tracks.artist_id` is NOT NULL, so there is no
        // row to attach it to and the ingest refuses it rather than inventing an artist.
        const { resolver } = build({ ...missing, ingestSkips: true });

        expect(await resolve(resolver, pick)).toEqual([]);
    });

    it('judges a newly ingested record against what the operator already thinks of its artist', async () => {
        // The ordering that makes this safe: ingest, then judge. A record by a disliked act is
        // dropped at the lookup's expense rather than aired because nothing had an opinion yet.
        const { resolver } = build({ ...missing, ratings: { 'cat-sp_1': -1 } });

        expect(await resolve(resolver, pick)).toEqual([]);
    });
});

// The rules used to live inside `CatalogSetGenerator`, which was correct exactly as long as it was
// the only generator. A pick is a NAME, so a second binding hands over titles nothing has judged.
// These are about the guarantee that judging happens HERE instead, whatever named the track.
describe('PickResolver rules', () => {
    const rules = (overrides: Partial<ResolvedRules> = {}): ResolvedRules => ({ ...OPEN_RULES, ...overrides });

    const twoTracks = {
        bindings: { 'track-1': binding('track-1'), 'track-2': binding('track-2') },
        metadata: { 'track-1': { title: 'A', credit: 'One' }, 'track-2': { title: 'B', credit: 'Two' } },
    };

    it('refuses a disliked track even when every other rule is off', async () => {
        // The case the whole phase exists for. A `setlist` resolves to NO_RULES, so nothing else
        // here suppresses anything -- and a dislike still has to hold, because it is an
        // instruction about what the station may play rather than a preference about how often.
        const { resolver } = build({ ...twoTracks, ratings: { 'track-1': -1 } });

        const resolved = await resolver.resolve(
            [
                { title: 'A', artist: 'One', trackId: 'track-1' },
                { title: 'B', artist: 'Two', trackId: 'track-2' },
            ],
            rules(),
        );

        expect(resolved.map(track => track.trackId)).toEqual(['track-2']);
    });

    it('refuses a suspended track whatever the rules, and keeps the liked rating it carries', async () => {
        // A suspension is the dislike's instruction with an end date, so it holds through a setlist's
        // NO_RULES for the same reason. It is judged beside the rating, never folded into it.
        const { resolver } = build({ ...twoTracks, ratings: { 'track-1': 1 }, suspended: ['track-1'] });

        const resolved = await resolver.resolve(
            [
                { title: 'A', artist: 'One', trackId: 'track-1' },
                { title: 'B', artist: 'Two', trackId: 'track-2' },
            ],
            rules(),
        );

        expect(resolved.map(track => track.trackId)).toEqual(['track-2']);
    });

    it('refuses "Y feat. X" when X, a guest rather than the lead, is disliked', async () => {
        // The veto reads through `deadair.track_artists` inside `CandidatesRepository.standingsFor`
        // (see `candidates.repository.test.ts` for the SQL itself), so from here it looks exactly
        // like an ordinary dislike: the fake answers -1 for the record because SOME credited
        // artist is disliked, whether or not it is the one the pick names as lead.
        const { resolver } = build({ ...twoTracks, ratings: { 'track-1': -1 } });

        const resolved = await resolver.resolve([{ title: 'A', artist: 'One', trackId: 'track-1' }], rules());

        expect(resolved).toEqual([]);
    });

    it('refuses a disliked track a generator named without an id', async () => {
        // The actual attack surface: a model returns a title and an artist, so nothing upstream
        // of here has ever seen the rating.
        const { resolver } = build({
            byName: { 'One — A': 'track-1' },
            bindings: { 'track-1': binding('track-1') },
            metadata: { 'track-1': { title: 'A', credit: 'One' } },
            ratings: { 'track-1': -1 },
        });

        expect(await resolver.resolve([{ title: 'A', artist: 'One' }], rules())).toEqual([]);
    });

    it('keeps a track the catalog has no rating row for', async () => {
        // `identify` already established the track exists, so a missing rating is a join that
        // found no album -- not a record nobody has an opinion about.
        const { resolver } = build({ ...twoTracks, ratings: {} });

        const resolved = await resolver.resolve([{ title: 'A', artist: 'One', trackId: 'track-1' }], rules());

        expect(resolved).toHaveLength(1);
    });

    it('drops a track inside the repeat window', async () => {
        const { resolver } = build({ ...twoTracks, recentSongs: ['one:a'] });

        const resolved = await resolver.resolve(
            [
                { title: 'A', artist: 'One', trackId: 'track-1' },
                { title: 'B', artist: 'Two', trackId: 'track-2' },
            ],
            rules({ repeatWindowDays: 3 }),
        );

        expect(resolved.map(track => track.trackId)).toEqual(['track-2']);
    });

    it('says which rule dropped a track, beside the counts', async () => {
        // "Offered twenty, kept one" was the whole line, which could not tell a spent repeat window
        // from a crowded cooldown. See `dropReasons`.
        const { resolver } = build({ ...twoTracks, recentSongs: ['one:a'] });

        await resolver.resolve(
            [
                { title: 'A', artist: 'One', trackId: 'track-1' },
                { title: 'B', artist: 'Two', trackId: 'track-2' },
            ],
            rules({ repeatWindowDays: 3 }),
        );

        expect(logger.debug).toHaveBeenCalledWith(expect.stringContaining('rotation rules dropped'), { offered: 2, kept: 1, repeatWindow: 1 });
    });

    it('lets the longest off air back in when the window would leave the batch empty, and says so', async () => {
        // The floor gives way the same way, so a repeat it let back in has to survive here too.
        const { resolver, repeatWatch } = build({ ...twoTracks, recentSongs: ['one:a', 'two:b'], recentAges: { 'one:a': 2, 'two:b': 48 } });

        const resolved = await resolver.resolve(
            [
                { title: 'A', artist: 'One', trackId: 'track-1' },
                { title: 'B', artist: 'Two', trackId: 'track-2' },
            ],
            rules({ repeatWindowDays: 3 }),
            { want: 1 },
        );

        expect(resolved.map(track => track.trackId)).toEqual(['track-2']);
        expect(repeatWatch.gaveWay).toHaveBeenCalledWith(1, 3);
    });

    it('lets nothing back in when anything else survived, however short the batch', async () => {
        // 2026-10-20, live: a refill wanted fifteen, the rules kept fourteen, and "Pride and Joy" was
        // let back in to make up the number an hour after it aired, with records still queued. A batch
        // that brings anything keeps the order growing; only an empty one leaves it running dry.
        const { resolver, history, repeatWatch } = build({ ...twoTracks, recentSongs: ['one:a'], recentAges: { 'one:a': 1 } });

        const resolved = await resolver.resolve(
            [
                { title: 'A', artist: 'One', trackId: 'track-1' },
                { title: 'B', artist: 'Two', trackId: 'track-2' },
            ],
            rules({ repeatWindowDays: 2 }),
            { want: 2 },
        );

        expect(resolved.map(track => track.trackId)).toEqual(['track-2']);
        expect(history.lastAiredSince).not.toHaveBeenCalled();
        expect(repeatWatch.gaveWay).not.toHaveBeenCalled();
        expect(repeatWatch.clear).toHaveBeenCalled();
    });

    it('neither gives way nor speaks for a caller that asked for no number', async () => {
        // A request or a mixed-in record: an empty answer there is one record refused, not a station
        // running dry, and it says nothing about whether a refill would have given way.
        const { resolver, repeatWatch } = build({ ...twoTracks, recentSongs: ['one:a'], recentAges: { 'one:a': 1 } });

        expect(await resolver.resolve([{ title: 'A', artist: 'One', trackId: 'track-1' }], rules({ repeatWindowDays: 2 }))).toEqual([]);
        expect(repeatWatch.gaveWay).not.toHaveBeenCalled();
        expect(repeatWatch.clear).not.toHaveBeenCalled();
    });

    it('drops a credit naming a known act that aired inside the cooldown in another position', async () => {
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1'), 'track-2': binding('track-2') },
            metadata: { 'track-1': { title: 'A', credit: 'Mira Stone & Theo Park' }, 'track-2': { title: 'B', credit: 'Two' } },
            recentArtists: spacingKeys('Ada Vale & Mira Stone'),
            knownActs: ['mira stone'],
        });

        const resolved = await resolver.resolve(
            [
                { title: 'A', artist: 'Mira Stone & Theo Park', trackId: 'track-1' },
                { title: 'B', artist: 'Two', trackId: 'track-2' },
            ],
            rules({ artistCooldownMinutes: 40 }),
        );

        expect(resolved.map(track => track.trackId)).toEqual(['track-2']);
    });

    it('drops an artist inside the cooldown', async () => {
        const { resolver } = build({ ...twoTracks, recentArtists: ['one'] });

        const resolved = await resolver.resolve(
            [
                { title: 'A', artist: 'One', trackId: 'track-1' },
                { title: 'B', artist: 'Two', trackId: 'track-2' },
            ],
            rules({ artistCooldownMinutes: 40 }),
        );

        expect(resolved.map(track => track.trackId)).toEqual(['track-2']);
    });

    it('reads neither window when its rule is off, which is what makes a disabled rule free', async () => {
        const { resolver, history } = build(twoTracks);

        await resolver.resolve([{ title: 'A', artist: 'One', trackId: 'track-1' }], rules());

        expect(history.songKeysSince).toHaveBeenCalledWith(0, 'main');
        expect(history.artistKeysSince).toHaveBeenCalledWith(0, 'main');
    });

    it('caps how many of one artist a batch may carry', async () => {
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1'), 'track-2': binding('track-2'), 'track-3': binding('track-3') },
            metadata: {},
        });

        const resolved = await resolver.resolve(
            [
                { title: 'A', artist: 'One', trackId: 'track-1' },
                { title: 'B', artist: 'One', trackId: 'track-2' },
                { title: 'C', artist: 'One', trackId: 'track-3' },
            ],
            rules({ maxPerArtist: 2 }),
        );

        expect(resolved).toHaveLength(2);
    });

    it('spaces one artist off its own heels', async () => {
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1'), 'track-2': binding('track-2'), 'track-3': binding('track-3') },
            metadata: {},
        });

        const resolved = await resolver.resolve(
            [
                { title: 'A', artist: 'One', trackId: 'track-1' },
                { title: 'B', artist: 'One', trackId: 'track-2' },
                { title: 'C', artist: 'Two', trackId: 'track-3' },
            ],
            rules(),
        );

        expect(resolved.map(track => track.artists[0])).toEqual(['One', 'Two', 'One']);
    });

    it('spaces AFTER the unplayable ones are dropped, not before', async () => {
        // The ordering trap. Spacing first gives [One, Two, One]; then track-2 turns out to have
        // no binding and the gap closes back up, leaving the two One records adjacent -- which is
        // the exact thing spacing exists to prevent.
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1'), 'track-3': binding('track-3'), 'track-4': binding('track-4') },
            metadata: {},
        });

        const resolved = await resolver.resolve(
            [
                { title: 'A', artist: 'One', trackId: 'track-1' },
                { title: 'B', artist: 'Two', trackId: 'track-2' },
                { title: 'C', artist: 'One', trackId: 'track-3' },
                { title: 'D', artist: 'Three', trackId: 'track-4' },
            ],
            rules(),
        );

        expect(resolved.map(track => track.artists[0])).toEqual(['One', 'Three', 'One']);
    });

    it('keeps a countdown in exactly its input order under keepOrder, unlike the respacing above', async () => {
        // A countdown where one act holds #7 and #3: ordinary spacing would pull it forward and
        // reorder the document, which is the one thing a chart's order may not have happen to it.
        const { resolver } = build({
            bindings: {
                'track-1': binding('track-1'),
                'track-2': binding('track-2'),
                'track-3': binding('track-3'),
                'track-4': binding('track-4'),
                'track-5': binding('track-5'),
                'track-6': binding('track-6'),
                'track-7': binding('track-7'),
            },
            metadata: {},
        });

        const countdown = [
            { title: 'G', artist: 'Other', trackId: 'track-1' },
            { title: 'F', artist: 'Other', trackId: 'track-2' },
            { title: 'E', artist: 'Repeat', trackId: 'track-3' },
            { title: 'D', artist: 'Other', trackId: 'track-4' },
            { title: 'C', artist: 'Other', trackId: 'track-5' },
            { title: 'B', artist: 'Other', trackId: 'track-6' },
            { title: 'A', artist: 'Repeat', trackId: 'track-7' },
        ];

        const kept = await resolver.resolve(countdown, rules(), { keepOrder: true });
        expect(kept.map(track => track.trackId)).toEqual(['track-1', 'track-2', 'track-3', 'track-4', 'track-5', 'track-6', 'track-7']);

        // Control: without it, the existing respacing still applies and moves the repeated act.
        const respaced = await resolver.resolve(countdown, rules());
        expect(respaced.map(track => track.trackId)).not.toEqual(['track-1', 'track-2', 'track-3', 'track-4', 'track-5', 'track-6', 'track-7']);
    });

    it('drops an artist the caller says is at the tail, even with every other rule open', async () => {
        // The batch seam: a caller scopes this to a narrow window, but `judge` itself just unions
        // it into the cooldown set. A dislike-free, cooldown-free artist still has to go if the
        // caller flags it, or a refill could still open with whoever the tail just closed on.
        const { resolver } = build({ ...twoTracks });

        const resolved = await resolver.resolve(
            [
                { title: 'A', artist: 'One', trackId: 'track-1' },
                { title: 'B', artist: 'Two', trackId: 'track-2' },
            ],
            rules(),
            { avoidArtistKeys: new Set([artistKey(['One'])]) },
        );

        expect(resolved.map(track => track.trackId)).toEqual(['track-2']);
    });

    it('leaves no rotation bookkeeping on the item it hands over', async () => {
        // The keys are a rotation concern; a rundown item has no business carrying them.
        const { resolver } = build({ bindings: { 'track-1': binding('track-1') }, metadata: {} });

        const [resolved] = await resolver.resolve([{ title: 'A', artist: 'One', trackId: 'track-1' }], rules());

        expect(resolved).not.toHaveProperty('songKey');
        expect(resolved).not.toHaveProperty('artistKey');
        expect(resolved).not.toHaveProperty('rating');
    });
});

// A9: two settings bound how long a record may be, agreeing across the draw's SQL, `resolve`'s
// binding loop and `vet`. Only the resolver half lives here: see `candidates.repository.test.ts`
// for the SQL and `track.length.test.ts` for the predicate itself.
describe('PickResolver track length', () => {
    it('drops a chosen track longer than the station will play, when a max is set', async () => {
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1', 'deadair.spotify', 1_000_000) },
            metadata: { 'track-1': { title: 'A', credit: 'One' } },
            settings: { [TRACK_LENGTH_KEYS.maxTrackSeconds]: '900' },
        });

        const resolved = await resolve(resolver, [{ title: 'A', artist: 'One', trackId: 'track-1' }]);

        expect(resolved).toEqual([]);
        expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('length bounds'), expect.anything());
    });

    it('keeps the same track when the bound is off', async () => {
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1', 'deadair.spotify', 1_000_000) },
            metadata: { 'track-1': { title: 'A', credit: 'One' } },
        });

        const resolved = await resolve(resolver, [{ title: 'A', artist: 'One', trackId: 'track-1' }]);

        expect(resolved).toHaveLength(1);
    });
});

describe('PickResolver tempo flow', () => {
    const steady = (bpm: number) => ({
        cueIn: 0,
        introEnd: 8_000,
        outroStart: 190_000,
        cueOut: 200_000,
        bpm,
        beatConfidence: 0.9,
        downbeats: [0, 2_000, 4_000],
    });
    const ids = ['t1', 't2', 't3'];
    const options = (stored: string) => ({
        analysisVersion: 2,
        settings: { [TEMPO_FLOW_KEY]: stored },
        bindings: Object.fromEntries(ids.map(id => [id, binding(id)])),
        metadata: Object.fromEntries(ids.map(id => [id, { title: id, credit: `artist-${id}` }])),
        analysis: { t1: steady(120), t2: steady(90), t3: steady(121) },
    });
    const picks = ids.map(id => ({ title: id, artist: `artist-${id}`, trackId: id }));

    it('walks the batch between close tempos when the setting is on', async () => {
        const { resolver } = build(options('true'));
        expect((await resolve(resolver, picks)).map(track => track.trackId)).toEqual(['t1', 't3', 't2']);
    });

    it('walks only the records the caller keeps, so the walk never chooses which air', async () => {
        // Walked over all three, t3 (121) would be pulled up beside t1 (120) and t2 pushed past a cut at two.
        const { resolver } = build(options('true'));
        const resolved = await resolver.resolve(picks, OPEN_RULES, { want: 2 });
        expect(resolved.map(track => track.trackId)).toEqual(['t1', 't2', 't3']);
    });

    it.each([['false'], ['']])('leaves the order the rules made when the setting reads %j', async stored => {
        const { resolver } = build(options(stored));
        expect((await resolve(resolver, picks)).map(track => track.trackId)).toEqual(['t1', 't2', 't3']);
    });
});

describe('PickResolver cue points', () => {
    it('snapshots all four measured cue points onto the item', async () => {
        // Four rather than two: the outer pair trims the record and the inner pair is
        // what a blend between two records is sized from. See `crossfade.ts`.
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1') },
            metadata: { 'track-1': { title: 'A', credit: 'One' } },
            analysis: { 'track-1': { cueIn: 180, introEnd: 12_400, outroStart: 198_000, cueOut: 213_600 } },
        });

        const [resolved] = await resolve(resolver, [{ title: 'A', artist: 'One', trackId: 'track-1' }]);

        expect(resolved).toMatchObject({ cueInMs: 180, introEndMs: 12_400, outroStartMs: 198_000, cueOutMs: 213_600 });
    });

    it('leaves an unmeasured track alone rather than inventing a span', async () => {
        // The ordinary state, and it has to stay ordinary: an unmeasured track plays.
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1') },
            metadata: { 'track-1': { title: 'A', credit: 'One' } },
        });

        const [resolved] = await resolve(resolver, [{ title: 'A', artist: 'One', trackId: 'track-1' }]);

        expect(resolved).not.toHaveProperty('cueInMs');
        expect(resolved).not.toHaveProperty('cueOutMs');
    });

    it('takes all four or none, so a half-measured blob does not trim', async () => {
        // Stricter than the trim needs, deliberately. The four points describe one
        // shape, and a measurement that cannot say where the record is underway is not
        // one to trust about where it stops either.
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1') },
            metadata: { 'track-1': { title: 'A', credit: 'One' } },
            analysis: { 'track-1': { cueIn: 180, cueOut: 213_600 } },
        });

        const [resolved] = await resolve(resolver, [{ title: 'A', artist: 'One', trackId: 'track-1' }]);

        expect(resolved).not.toHaveProperty('cueInMs');
        expect(resolved).not.toHaveProperty('cueOutMs');
    });

    it('refuses points that are out of order among themselves', async () => {
        // `measure.py` clamps its output into this order before it answers, so a blob
        // arriving out of order is not an imprecise detector: it came from something else.
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1') },
            metadata: { 'track-1': { title: 'A', credit: 'One' } },
            analysis: { 'track-1': { cueIn: 180, introEnd: 198_000, outroStart: 12_400, cueOut: 213_600 } },
        });

        const [resolved] = await resolve(resolver, [{ title: 'A', artist: 'One', trackId: 'track-1' }]);

        expect(resolved).not.toHaveProperty('introEndMs');
    });

    it('accepts a record with no intro and no outro to speak of', async () => {
        // The inner comparisons are non-strict on purpose. A record that is underway
        // from its first sample, or one that ends the instant its outro begins, is a
        // real record rather than a bad blob — it simply gets no blend.
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1') },
            metadata: { 'track-1': { title: 'A', credit: 'One' } },
            analysis: { 'track-1': { cueIn: 0, introEnd: 0, outroStart: 180_000, cueOut: 180_000 } },
        });

        const [resolved] = await resolve(resolver, [{ title: 'A', artist: 'One', trackId: 'track-1' }]);

        expect(resolved).toMatchObject({ cueInMs: 0, introEndMs: 0, outroStartMs: 180_000, cueOutMs: 180_000 });
    });

    it('asks for measurements once for the whole batch', async () => {
        // Three round trips for a refill of fifteen, not three per track.
        const { resolver, analysis } = build({
            bindings: { 'track-1': binding('track-1'), 'track-2': binding('track-2') },
            metadata: { 'track-1': { title: 'A', credit: 'One' }, 'track-2': { title: 'B', credit: 'Two' } },
        });

        await resolve(resolver, [
            { title: 'A', artist: 'One', trackId: 'track-1' },
            { title: 'B', artist: 'Two', trackId: 'track-2' },
        ]);

        expect(analysis.trustedAnalysisFor).toHaveBeenCalledTimes(1);
    });

    it('refuses a span that runs backwards, which would air as silence', async () => {
        // `data` is a jsonb blob a plugin wrote and the host stores unread, so this is
        // the first place anything looks inside it. A cue_out at or before cue_in makes
        // the player produce nothing at all.
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1') },
            metadata: { 'track-1': { title: 'A', credit: 'One' } },
            analysis: { 'track-1': { cueIn: 9_000, introEnd: 9_000, outroStart: 9_000, cueOut: 9_000 } },
        });

        const [resolved] = await resolve(resolver, [{ title: 'A', artist: 'One', trackId: 'track-1' }]);

        expect(resolved).not.toHaveProperty('cueInMs');
    });

    it('refuses values that are not finite numbers', async () => {
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1') },
            metadata: { 'track-1': { title: 'A', credit: 'One' } },
            analysis: { 'track-1': { cueIn: 0, introEnd: 5_000, outroStart: 60_000, cueOut: Number.POSITIVE_INFINITY } },
        });

        const [resolved] = await resolve(resolver, [{ title: 'A', artist: 'One', trackId: 'track-1' }]);

        expect(resolved).not.toHaveProperty('cueOutMs');
    });
});

describe('PickResolver loudness', () => {
    it('snapshots the measured loudness onto the item', async () => {
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1') },
            metadata: { 'track-1': { title: 'A', credit: 'One' } },
            analysis: { 'track-1': { cueIn: 0, cueOut: 1_000, integratedLufs: -19.4, truePeakDb: -0.8, samplePeakDb: -1.2 } },
        });

        const [resolved] = await resolve(resolver, [{ title: 'A', artist: 'One', trackId: 'track-1' }]);

        // `integratedLufs` on the way in, `loudnessLufs` on the item.
        expect(resolved).toMatchObject({ loudnessLufs: -19.4, truePeakDb: -0.8, samplePeakDb: -1.2 });
    });

    it('takes each field on its own, unlike the cue points', async () => {
        // An analyzer that reports a loudness and no peak is a valid analyzer, and
        // `gainFor` has a defined answer for it: cuts yes, boosts no.
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1') },
            metadata: { 'track-1': { title: 'A', credit: 'One' } },
            analysis: { 'track-1': { cueIn: 0, cueOut: 1_000, integratedLufs: -11 } },
        });

        const [resolved] = await resolve(resolver, [{ title: 'A', artist: 'One', trackId: 'track-1' }]);

        expect(resolved).toMatchObject({ loudnessLufs: -11 });
        expect(resolved).not.toHaveProperty('truePeakDb');
        expect(resolved).not.toHaveProperty('samplePeakDb');
    });

    it('carries loudness for a track whose cue points were rejected', async () => {
        // The two are measured together and validated apart. A backwards span says
        // nothing about how loud the record is.
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1') },
            metadata: { 'track-1': { title: 'A', credit: 'One' } },
            analysis: { 'track-1': { cueIn: 9_000, cueOut: 9_000, integratedLufs: -14, truePeakDb: -0.3 } },
        });

        const [resolved] = await resolve(resolver, [{ title: 'A', artist: 'One', trackId: 'track-1' }]);

        expect(resolved).not.toHaveProperty('cueInMs');
        expect(resolved).toMatchObject({ loudnessLufs: -14, truePeakDb: -0.3 });
    });

    it('leaves an unmeasured track alone', async () => {
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1') },
            metadata: { 'track-1': { title: 'A', credit: 'One' } },
        });

        const [resolved] = await resolve(resolver, [{ title: 'A', artist: 'One', trackId: 'track-1' }]);

        expect(resolved).not.toHaveProperty('loudnessLufs');
        expect(resolved).not.toHaveProperty('truePeakDb');
    });

    it('prefers what the file says over what the analyzer measured', async () => {
        // A -18 LUFS reference asking for -6 dB describes a record at -12, whatever
        // this station's own decode thought. The tag is what the mastering engineer
        // decided; the measurement is a guess.
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1') },
            metadata: { 'track-1': { title: 'A', credit: 'One' } },
            analysis: { 'track-1': { cueIn: 0, cueOut: 1_000, integratedLufs: -9.5, tagGainDb: -6, tagReferenceLufs: -18, truePeakDb: -0.4 } },
        });

        const [resolved] = await resolve(resolver, [{ title: 'A', artist: 'One', trackId: 'track-1' }]);

        expect(resolved).toMatchObject({ loudnessLufs: -12, truePeakDb: -0.4 });
    });

    it('reads an R128 tag against its own reference', async () => {
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1') },
            metadata: { 'track-1': { title: 'A', credit: 'One' } },
            analysis: { 'track-1': { cueIn: 0, cueOut: 1_000, tagGainDb: -6, tagReferenceLufs: -23 } },
        });

        const [resolved] = await resolve(resolver, [{ title: 'A', artist: 'One', trackId: 'track-1' }]);

        expect(resolved).toMatchObject({ loudnessLufs: -17 });
    });

    it('falls back to the measurement when the tag is half a claim', async () => {
        // A gain with no reference is not a weaker claim, it is none: the two
        // conventions in the wild are five decibels apart.
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1') },
            metadata: { 'track-1': { title: 'A', credit: 'One' } },
            analysis: { 'track-1': { cueIn: 0, cueOut: 1_000, integratedLufs: -9.5, tagGainDb: -6 } },
        });

        const [resolved] = await resolve(resolver, [{ title: 'A', artist: 'One', trackId: 'track-1' }]);

        expect(resolved).toMatchObject({ loudnessLufs: -9.5 });
    });

    it('never prefers the tagged peak, which is a sample peak by definition', async () => {
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1') },
            metadata: { 'track-1': { title: 'A', credit: 'One' } },
            analysis: { 'track-1': { cueIn: 0, cueOut: 1_000, integratedLufs: -14, truePeakDb: 0.6, tagPeakDb: -0.2 } },
        });

        const [resolved] = await resolve(resolver, [{ title: 'A', artist: 'One', trackId: 'track-1' }]);

        expect(resolved).toMatchObject({ truePeakDb: 0.6 });
        expect(resolved).not.toHaveProperty('tagPeakDb');
    });

    it('refuses anything in the blob that is not a finite number', async () => {
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1') },
            metadata: { 'track-1': { title: 'A', credit: 'One' } },
            analysis: { 'track-1': { cueIn: 0, cueOut: 1_000, integratedLufs: '-14', truePeakDb: null, samplePeakDb: Number.NaN } },
        });

        const [resolved] = await resolve(resolver, [{ title: 'A', artist: 'One', trackId: 'track-1' }]);

        expect(resolved).not.toHaveProperty('loudnessLufs');
        expect(resolved).not.toHaveProperty('truePeakDb');
        expect(resolved).not.toHaveProperty('samplePeakDb');
    });
});

// The put-on-air path: a playlist read straight off a provider, never through a `SetGenerator`.
// `vet` is the narrower method that applies for it -- the instruction, not the rules, and never a
// rewrite of the operator's own order or strings.
describe('PickResolver.vet', () => {
    const track = (overrides: Partial<RundownTrack> = {}): RundownTrack => ({
        pluginId: 'deadair.spotify',
        externalId: 'ext-1',
        title: 'A Track',
        artists: ['An Artist'],
        artist: 'An Artist',
        trackId: 'track-1',
        ...overrides,
    });

    it("keeps the playlist's order and strings", async () => {
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1'), 'track-2': binding('track-2') },
        });

        const tracks = [
            track({ externalId: 'ext-2', title: 'Second', artists: ['Two'], artist: 'Two', trackId: 'track-2' }),
            track({ externalId: 'ext-1', title: 'First', artists: ['One'], artist: 'One', trackId: 'track-1' }),
        ];

        const vetted = await resolver.vet(tracks, {});

        expect(vetted).toEqual(tracks);
    });

    it('holds a track the catalog has not taken in to the rules its title and album can answer', async () => {
        const { resolver } = build({
            blockRules: [
                { id: 'no-christmas', field: 'holiday', value: 'christmas' },
                { id: 'no-country', field: 'genre', value: 'Country' },
            ],
        });
        const uncatalogued = (title: string, album: string) => ({ ...track({ externalId: title, title, album }), trackId: undefined });

        const vetted = await resolver.vet(
            [uncatalogued('Merry Christmas', 'Singles'), uncatalogued('Silent Night', 'A Bluegrass Christmas'), uncatalogued('Roads', 'Dummy')],
            {},
        );

        expect(vetted.map(t => t.title)).toEqual(['Roads']);
    });

    it('drops a suspended record from a playlist put on air', async () => {
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1'), 'track-2': binding('track-2') },
            suspended: ['track-1'],
        });

        const tracks = [track({ trackId: 'track-1' }), track({ externalId: 'ext-2', trackId: 'track-2' })];

        expect((await resolver.vet(tracks, {})).map(t => t.trackId)).toEqual(['track-2']);
    });

    it('drops a disliked record', async () => {
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1'), 'track-2': binding('track-2') },
            ratings: { 'track-1': -1 },
        });

        const tracks = [track({ trackId: 'track-1' }), track({ externalId: 'ext-2', trackId: 'track-2' })];

        const vetted = await resolver.vet(tracks, {});

        expect(vetted.map(t => t.trackId)).toEqual(['track-2']);
    });

    it('drops "Y feat. X" from a playlist when X, a guest, is disliked', async () => {
        // Same veto as `resolve`'s case above, reached through `vet` instead: an operator's own
        // playlist is not exempt from an instruction about what the station may play.
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1'), 'track-2': binding('track-2') },
            ratings: { 'track-1': -1 },
        });

        const tracks = [track({ trackId: 'track-1' }), track({ externalId: 'ext-2', trackId: 'track-2' })];

        const vetted = await resolver.vet(tracks, {});

        expect(vetted.map(t => t.trackId)).toEqual(['track-2']);
    });

    it('drops a record outside the period', async () => {
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1'), 'track-2': binding('track-2') },
            years: { 'track-1': 1975, 'track-2': 1994 },
        });

        const tracks = [track({ trackId: 'track-1' }), track({ externalId: 'ext-2', trackId: 'track-2' })];

        const vetted = await resolver.vet(tracks, { era: { from: 1990 } });

        expect(vetted.map(t => t.trackId)).toEqual(['track-2']);
    });

    it('drops a playlist track shorter than the station will play, when a min is set', async () => {
        const { resolver } = build({
            bindings: { 'track-1': binding('track-1', 'deadair.spotify', 30_000), 'track-2': binding('track-2') },
            settings: { [TRACK_LENGTH_KEYS.minTrackSeconds]: '60' },
        });

        const tracks = [track({ trackId: 'track-1' }), track({ externalId: 'ext-2', trackId: 'track-2' })];

        const vetted = await resolver.vet(tracks, {});

        expect(vetted.map(t => t.trackId)).toEqual(['track-2']);
        expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('length bounds'), expect.anything());
    });

    it('drops a record with no clean copy under clean-only', async () => {
        const { resolver } = build({
            bindings: {},
            settings: { [ADVISORY_KEY]: 'clean-only' },
        });

        const vetted = await resolver.vet([track({ trackId: 'track-1' })], {});

        expect(vetted).toEqual([]);
        expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('no clean copy'), expect.anything());
    });

    it('drops an uncatalogued track under clean-only, since silence is not consent', async () => {
        const { resolver } = build({ settings: { [ADVISORY_KEY]: 'clean-only' } });

        const vetted = await resolver.vet([track({ trackId: undefined })], {});

        expect(vetted).toEqual([]);
    });

    it('passes an uncatalogued track through under any other policy', async () => {
        const { resolver } = build();

        const uncatalogued = track({ trackId: undefined });
        const vetted = await resolver.vet([uncatalogued], {});

        expect(vetted).toEqual([uncatalogued]);
    });

    it('tells the binding choice which providers can deliver audio', async () => {
        // The reason this argument exists: a provider can be in the catalog and unable to hand over a
        // record (Apple Music before its player container is wired, any catalog-only source), and
        // choosing it to deliver means the item is skipped on air instead of resolved to the copy that
        // would have played.
        const { resolver, candidates } = build({
            bindings: { 'track-1': binding('track-1') },
            metadata: {},
            streamCapable: ['deadair.navidrome'],
        });

        await resolve(resolver, [{ title: 'A', artist: 'One', trackId: 'track-1' }]);

        expect(candidates.bindingsFor).toHaveBeenCalledWith(['track-1'], [], 'prefer-explicit', new Set(['deadair.navidrome']));
    });

    it('answers an empty batch without touching the database', async () => {
        const { resolver, candidates } = build();

        expect(await resolver.vet([], {})).toEqual([]);
        expect(candidates.bindingsFor).not.toHaveBeenCalled();
    });
});

describe('the period a broadcast plays', () => {
    // Judged HERE for the reason everything else is: a pick is a NAME, so a generator that never
    // read the catalog can hand over a record from the wrong decade and mean no harm by it. A model
    // is told the period in its prompt and this is what makes it true.
    const period = (years: Record<string, number>) =>
        build({
            bindings: { 'track-1': binding('track-1'), 'track-2': binding('track-2') },
            metadata: { 'track-1': { title: 'A', credit: 'One' }, 'track-2': { title: 'B', credit: 'Two' } },
            years,
        });

    const picks = [
        { title: 'A', artist: 'One', trackId: 'track-1' },
        { title: 'B', artist: 'Two', trackId: 'track-2' },
    ];

    it('drops a pick from outside it, whatever named the record', async () => {
        const { resolver } = period({ 'track-1': 1975, 'track-2': 1994 });

        const resolved = await resolver.resolve(picks, OPEN_RULES, { era: { from: 1970, to: 1979 } });

        expect(resolved.map(track => track.title)).toEqual(['A']);
    });

    it('keeps a record the catalog has no year for, rather than demanding one', async () => {
        // The decision the whole feature rests on, and the opposite call to `clean-only`: an
        // advisory is a content policy where silence must not read as consent, and a period is
        // programming, where dropping a record the station owns for want of a tag costs the hour.
        const { resolver } = period({ 'track-2': 1994 });

        const resolved = await resolver.resolve(picks, OPEN_RULES, { era: { from: 1970, to: 1979 } });

        expect(resolved.map(track => track.title)).toEqual(['A']);
    });

    it('takes either end of the period alone', async () => {
        const { resolver: onwards } = period({ 'track-1': 1975, 'track-2': 1994 });
        expect((await onwards.resolve(picks, OPEN_RULES, { era: { from: 1990 } })).map(track => track.title)).toEqual(['B']);

        const { resolver: earlier } = period({ 'track-1': 1975, 'track-2': 1994 });
        expect((await earlier.resolve(picks, OPEN_RULES, { era: { to: 1979 } })).map(track => track.title)).toEqual(['A']);
    });

    it('asks the catalog for no years at all when the broadcast named no period', async () => {
        // An unbriefed broadcast pays no round trip for a question nobody asked, which is the shape
        // the two history window reads beside it already take when their rules are off.
        const { resolver, candidates } = period({ 'track-1': 1975 });

        await resolver.resolve(picks, OPEN_RULES);

        expect(candidates.yearsFor).not.toHaveBeenCalled();
    });

    it('reads an empty window as no period, rather than as bounds nothing can satisfy', async () => {
        const { resolver, candidates } = period({ 'track-1': 1975, 'track-2': 1994 });

        const resolved = await resolver.resolve(picks, OPEN_RULES, { era: {} });

        expect(resolved.map(track => track.title)).toEqual(['A', 'B']);
        expect(candidates.yearsFor).not.toHaveBeenCalled();
    });
});

describe('never-play rules', () => {
    const country: BlockRule = { id: 'no-country', field: 'genre', value: 'Country' };

    it('drop a generator’s pick tagged with the genre, or a kind of it, and keep the rest', async () => {
        const { resolver } = build({
            blockRules: [country],
            tags: { 'track-1': ['Country Pop'], 'track-2': ['Countrypolitan'], 'track-3': [] },
            bindings: { 'track-1': binding('track-1'), 'track-2': binding('track-2'), 'track-3': binding('track-3') },
        });

        const resolved = await resolve(resolver, [
            { title: 'One', artist: 'A', trackId: 'track-1' },
            { title: 'Two', artist: 'B', trackId: 'track-2' },
            { title: 'Three', artist: 'C', trackId: 'track-3' },
        ]);

        expect(resolved.map(track => track.trackId)).toEqual(['track-2', 'track-3']);
    });

    it('refuse a holiday’s record nobody tagged, by what its lyric is about', async () => {
        // The live station on 2026-12-27: tagged heavy metal, so a genre rule against christmas let it air.
        const christmas: BlockRule = { id: 'no-christmas', field: 'holiday', value: 'christmas' };
        const { resolver } = build({
            blockRules: [christmas],
            tags: { 'track-1': ['heavy metal'], 'track-2': ['heavy metal'] },
            subjects: new Map([
                ['track-1', 'Santa Claus fulfills wishes for vengeance and violence instead of traditional holiday gifts.'],
                ['track-2', 'A drummer keeps time for the damned.'],
            ]),
            bindings: { 'track-1': binding('track-1'), 'track-2': binding('track-2') },
        });

        const resolved = await resolve(resolver, [
            { title: 'Merry Blah Blah Blah', artist: 'Lordi', trackId: 'track-1' },
            { title: 'Two', artist: 'B', trackId: 'track-2' },
        ]);

        expect(resolved.map(track => track.trackId)).toEqual(['track-2']);
    });

    it('hold over a playlist exactly as a dislike does', async () => {
        const { resolver } = build({
            blockRules: [country],
            tags: { 'track-1': ['Country'] },
            bindings: { 'track-1': binding('track-1'), 'track-2': binding('track-2') },
        });
        const one = { pluginId: 'deadair.spotify', externalId: 'e1', title: 'One', artists: ['A'], artist: 'A', trackId: 'track-1' };
        const two = { ...one, externalId: 'e2', title: 'Two', trackId: 'track-2' };

        expect((await resolver.vet([one, two], {})).map(track => track.trackId)).toEqual(['track-2']);
    });

    it('judge a mode-scoped rule against the broadcast it is for', async () => {
        const { resolver } = build({
            blockRules: [{ ...country, modes: ['rotation'] }],
            tags: { 'track-1': ['Country'] },
            bindings: { 'track-1': binding('track-1') },
        });
        const one = { pluginId: 'deadair.spotify', externalId: 'e1', title: 'One', artists: ['A'], artist: 'A', trackId: 'track-1' };

        expect(await resolver.vet([one], { broadcast: { mode: 'rotation' } })).toEqual([]);
        expect(await resolver.vet([one], { broadcast: { mode: 'feature' } })).toHaveLength(1);
    });

    it('ask nothing about tags when no rule holds', async () => {
        const { resolver, candidates } = build({ bindings: { 'track-1': binding('track-1') } });

        await resolve(resolver, [{ title: 'One', artist: 'A', trackId: 'track-1' }]);

        expect(candidates.tagsFor).not.toHaveBeenCalled();
    });
});

describe('PickResolver overruled by a listener', () => {
    // A listener who insists on a record the station turned down outvotes the station's own taste:
    // how often, a dislike, the period and the length. Three things they cannot outvote: a never-play
    // rule, a clean-only station with no clean copy, and a record nothing will serve.
    const one = { title: 'A', artist: 'One', trackId: 'track-1' };
    const overruled = (resolver: PickResolver) => resolver.resolve([one], DEFAULT_RULES, { overrule: true, era: { from: 1970, to: 1979 } });
    const served = {
        bindings: { 'track-1': binding('track-1', 'deadair.spotify', 1_000_000) },
        metadata: { 'track-1': { title: 'A', credit: 'One' } },
    };

    it('airs a record the station would have dropped for its rules, its taste, its period and its length all at once', async () => {
        const { resolver } = build({
            ...served,
            recentSongs: ['one:a'],
            recentArtists: ['one'],
            ratings: { 'track-1': -1 },
            years: { 'track-1': 1994 },
            settings: { [TRACK_LENGTH_KEYS.maxTrackSeconds]: '900' },
        });

        expect(
            await resolver.resolve([one], { ...DEFAULT_RULES, repeatWindowDays: 3, artistCooldownMinutes: 40 }, { era: { from: 1970, to: 1979 } }),
        ).toEqual([]);
        expect((await overruled(resolver)).map(track => track.trackId)).toEqual(['track-1']);
    });

    it('reads no ratings, windows or years, since none of them could drop it', async () => {
        const { resolver, candidates, history } = build(served);

        await overruled(resolver);

        expect(candidates.standingsFor).not.toHaveBeenCalled();
        expect(candidates.yearsFor).not.toHaveBeenCalled();
        expect(history.songKeysSince).not.toHaveBeenCalled();
        expect(history.artistKeysSince).not.toHaveBeenCalled();
    });

    it('still never plays what a never-play rule forbids', async () => {
        const { resolver } = build({
            ...served,
            blockRules: [{ id: 'no-country', field: 'genre', value: 'Country' }],
            tags: { 'track-1': ['Country'] },
        });

        expect(await overruled(resolver)).toEqual([]);
    });

    it('still holds a clean-only station to a clean copy', async () => {
        const { resolver, candidates } = build({ bindings: {}, settings: { [ADVISORY_KEY]: 'clean-only' } });

        expect(await overruled(resolver)).toEqual([]);
        expect(candidates.bindingsFor).toHaveBeenCalledWith(['track-1'], [], 'clean-only', undefined);
    });

    it('takes the same answer from NO_RULES as from the station rules, since it reads neither', async () => {
        const { resolver } = build({ ...served, recentSongs: ['one:a'] });

        expect(await resolver.resolve([one], NO_RULES, { overrule: true })).toHaveLength(1);
    });
});

describe('PickResolver holding the artist cooldown inside a batch', () => {
    // Four-minute records, six artists, X offered twice: the shape the per-artist cap lets through
    // and spacing alone leaves eight minutes apart.
    const artists = ['A', 'X', 'X', 'B', 'C', 'D'];
    const ids = artists.map((artist, index) => `${artist.toLowerCase()}-${index}`);
    const library = {
        bindings: Object.fromEntries(ids.map(id => [id, binding(id, 'deadair.spotify', 240_000)])),
        metadata: Object.fromEntries(ids.map((id, index) => [id, { title: id, credit: artists[index]! }])),
    };
    const picks: TrackPick[] = ids.map((id, index) => ({ title: id, artist: artists[index]!, trackId: id }));
    const cooled = (minutes: number): ResolvedRules => ({ ...OPEN_RULES, maxPerArtist: 2, artistCooldownMinutes: minutes });
    const xs = (tracks: readonly RundownTrack[]) => tracks.filter(track => track.artist === 'X');

    it('drops the second X rather than airing it eight minutes after the first', async () => {
        const { resolver } = build(library);

        const resolved = await resolver.resolve(picks, cooled(40));

        expect(xs(resolved)).toHaveLength(1);
        expect(resolved).toHaveLength(5);
    });

    it('keeps both with the cooldown off, spaced but no further apart, as it always did', async () => {
        const { resolver } = build(library);

        const resolved = await resolver.resolve(picks, cooled(0));

        expect(xs(resolved)).toHaveLength(2);
        expect(resolved.map(track => track.artist).slice(0, 3)).toEqual(['X', 'A', 'X']);
    });

    it('keeps the second X when dropping it would leave fewer records than the caller needs', async () => {
        const { resolver } = build(library);

        const resolved = await resolver.resolve(picks, cooled(40), { want: 6 });

        expect(resolved).toHaveLength(6);
    });

    it('leaves a batch whose order is kept alone, as a request or a countdown is', async () => {
        const { resolver } = build(library);

        const resolved = await resolver.resolve(picks, cooled(40), { keepOrder: true });

        expect(resolved.map(track => track.artist)).toEqual(artists);
    });

    it('holds an artist queued inside the cooldown, and lets them back in only when it must', async () => {
        const { resolver } = build(library);
        const queuedArtistKeys = new Set([artistKey(['A'])]);

        const held = await resolver.resolve(picks, cooled(0), { queuedArtistKeys, want: 5 });
        expect(held.map(track => track.artist)).not.toContain('A');

        const short = await resolver.resolve(picks, cooled(0), { queuedArtistKeys, want: 6 });
        expect(short.map(track => track.artist)).toContain('A');
    });
});

describe('PickResolver.screen', () => {
    const windows = (overrides: Partial<ResolvedRules> = {}): ResolvedRules => ({
        ...OPEN_RULES,
        repeatWindowDays: 2,
        artistCooldownMinutes: 40,
        ...overrides,
    });

    it('keeps what may air, owned or only named, in the order offered', async () => {
        const { resolver } = build({
            recentSongs: ['slayer:raining blood', 'mayhem:freezing moon'],
            recentArtists: ['kiss'],
            ratings: { 'track-3': -1 },
            dislikedArtists: ['burzum'],
        });

        const kept = await resolver.screen(
            [
                { title: 'Raining Blood', artist: 'Slayer', trackId: 'track-1' },
                { title: 'South of Heaven', artist: 'Slayer', trackId: 'track-2' },
                { title: 'Disliked', artist: 'Dio', trackId: 'track-3' },
                { title: 'Freezing Moon', artist: 'Mayhem' },
                { title: 'Deathcrush', artist: 'Mayhem' },
                { title: 'Detroit Rock City', artist: 'KISS', trackId: 'track-4' },
                { title: 'Dunkelheit', artist: 'Burzum' },
                { title: 'Already Queued', artist: 'Ghost', trackId: 'track-5' },
            ],
            windows(),
            { avoidSongKeys: new Set(['ghost:already queued']), want: 1 },
        );

        expect(kept.map(record => record.title)).toEqual(['South of Heaven', 'Deathcrush']);
    });

    it('leaves out a named record whose title a never-play rule can judge', async () => {
        const { resolver } = build({ blockRules: [{ id: 'no-christmas', field: 'holiday', value: 'christmas' }] });

        const kept = await resolver.screen(
            [
                { title: 'Christmas for Everyone', artist: 'Rob Halford' },
                { title: 'Deathcrush', artist: 'Mayhem' },
            ],
            windows(),
            { want: 1 },
        );

        expect(kept.map(record => record.title)).toEqual(['Deathcrush']);
    });

    it("caps nothing, since which of an act's records make the batch is the model's choice", async () => {
        const { resolver } = build();

        const kept = await resolver.screen(
            [
                { title: 'One', artist: 'Slayer', trackId: 'track-1' },
                { title: 'Two', artist: 'Slayer', trackId: 'track-2' },
                { title: 'Three', artist: 'Slayer' },
            ],
            windows({ maxPerArtist: 1, maxPerAlbum: 1 }),
            { want: 3 },
        );

        expect(kept).toHaveLength(3);
    });

    it('judges a named record by the year its source gave, and keeps one with no year', async () => {
        const { resolver } = build({ years: { 'track-1': 1975 } });

        const kept = await resolver.screen(
            [
                { title: 'Old', artist: 'Sabbath', trackId: 'track-1' },
                { title: 'Eighties', artist: 'Mayhem', year: 1987 },
                { title: 'Nineties', artist: 'Emperor', year: 1994 },
                { title: 'Unknown', artist: 'Darkthrone' },
            ],
            windows(),
            { era: { from: 1980, to: 1989 }, want: 3 },
        );

        expect(kept.map(record => record.title)).toEqual(['Eighties', 'Unknown']);
    });

    it('lets the queued artists back in rather than come back short', async () => {
        const { resolver } = build();

        const kept = await resolver.screen(
            [
                { title: 'Queued', artist: 'Slayer' },
                { title: 'Free', artist: 'Mayhem' },
            ],
            windows(),
            { queuedArtistKeys: new Set(['slayer']), want: 2 },
        );

        expect(kept.map(record => record.title)).toEqual(['Queued', 'Free']);
    });

    it('lets the repeat window give way when nothing else survives, without telling the watch', async () => {
        const { resolver, repeatWatch } = build({ recentSongs: ['slayer:a', 'mayhem:b'], recentAges: { 'slayer:a': 2, 'mayhem:b': 30 } });

        const kept = await resolver.screen(
            [
                { title: 'A', artist: 'Slayer' },
                { title: 'B', artist: 'Mayhem' },
            ],
            windows(),
            { want: 1 },
        );

        expect(kept.map(record => record.title)).toEqual(['B']);
        expect(repeatWatch.gaveWay).not.toHaveBeenCalled();
        expect(repeatWatch.clear).not.toHaveBeenCalled();
    });

    it('asks nothing of the catalog for an empty list', async () => {
        const { resolver, history } = build();

        expect(await resolver.screen([], windows(), { want: 5 })).toEqual([]);
        expect(history.songKeysSince).not.toHaveBeenCalled();
    });
});

describe("PickResolver with a show's mix flow", () => {
    const flow: MixFlow = {
        version: 1,
        nodes: [
            { id: 'picks', kind: 'picks' },
            { id: 'block', kind: 'block', bands: ['Burzum'] },
            { id: 'split', kind: 'split', splitBy: 'genre', branches: [{ values: ['black metal'] }] },
            { id: 'count', kind: 'limitCount', count: 1, per: 'show' },
            { id: 'merge', kind: 'merge' },
            { id: 'air', kind: 'onAir' },
        ],
        links: [
            { from: 'picks', out: 0, to: 'block', in: 0 },
            { from: 'block', out: 0, to: 'split', in: 0 },
            { from: 'split', out: 0, to: 'count', in: 0 },
            { from: 'count', out: 0, to: 'merge', in: 0 },
            { from: 'split', out: 1, to: 'merge', in: 1 },
            { from: 'merge', out: 0, to: 'air', in: 0 },
        ],
    };
    const ids = ['bm-1', 'heavy', 'bm-2', 'burzum'];
    const built = () =>
        build({
            bindings: Object.fromEntries(ids.map(id => [id, binding(id)])),
            metadata: {
                'bm-1': { title: 'Freezing Moon', credit: 'Mayhem' },
                heavy: { title: 'Holy Diver', credit: 'Dio' },
                'bm-2': { title: 'I Am the Black Wizards', credit: 'Emperor' },
                burzum: { title: 'Dunkelheit', credit: 'Burzum' },
            },
            tags: { 'bm-1': ['black metal'], heavy: ['heavy metal'], 'bm-2': ['Norwegian black metal'], burzum: ['black metal'] },
        });
    const picks: TrackPick[] = [
        { title: 'Freezing Moon', artist: 'Mayhem', trackId: 'bm-1' },
        { title: 'Holy Diver', artist: 'Dio', trackId: 'heavy' },
        { title: 'I Am the Black Wizards', artist: 'Emperor', trackId: 'bm-2' },
        { title: 'Dunkelheit', artist: 'Burzum', trackId: 'burzum' },
    ];

    it("holds by a record's measured energy, a third of the library, and asks for energy only for a flow that splits by it", async () => {
        const byEnergy = {
            version: 1,
            nodes: [
                { id: 'picks', kind: 'picks' as const },
                { id: 'energy', kind: 'split' as const, splitBy: 'energy' as const, branches: [{ values: ['high'] }] },
                { id: 'one', kind: 'limitCount' as const, count: 1 },
                { id: 'merge', kind: 'merge' as const },
                { id: 'air', kind: 'onAir' as const },
            ],
            links: [
                { from: 'picks', out: 0, to: 'energy', in: 0 },
                { from: 'energy', out: 0, to: 'one', in: 0 },
                { from: 'one', out: 0, to: 'merge', in: 0 },
                { from: 'energy', out: 1, to: 'merge', in: 1 },
                { from: 'merge', out: 0, to: 'air', in: 0 },
            ],
        };
        const { resolver, analysis } = build({
            bindings: Object.fromEntries(ids.map(id => [id, binding(id)])),
            metadata: {
                'bm-1': { title: 'Freezing Moon', credit: 'Mayhem' },
                heavy: { title: 'Holy Diver', credit: 'Dio' },
                'bm-2': { title: 'I Am the Black Wizards', credit: 'Emperor' },
                burzum: { title: 'Dunkelheit', credit: 'Burzum' },
            },
            // Three in the library's top third, one unmeasured.
            energies: { 'bm-1': 90, heavy: 80, 'bm-2': 95 },
        });

        const resolved = await resolver.resolve(picks, OPEN_RULES, { mix: { flow: byEnergy, ctx: { hour: 20, showProgress: 0, counted: [] } } });

        // One energetic record through the limit, and the unmeasured one down "everything else".
        expect(resolved.map(track => track.trackId).sort()).toEqual(['bm-1', 'burzum']);
        expect(analysis.energiesFor).toHaveBeenCalled();

        const { resolver: plain, analysis: untouched } = built();
        await plain.resolve(picks, OPEN_RULES, { mix: { flow, ctx: { hour: 20, showProgress: 0, counted: [] } } });
        expect(untouched.energiesFor).not.toHaveBeenCalled();
    });

    it('leaves out what the flow holds, counting the batch as it goes', async () => {
        const { resolver } = built();
        const resolved = await resolver.resolve(picks, OPEN_RULES, { mix: { flow, ctx: { hour: 20, showProgress: 0, counted: [] } } });
        expect(resolved.map(track => track.trackId).sort()).toEqual(['bm-1', 'heavy']);
    });

    it("walks a required record from its own node, so wired into Merge it skips the flow's limit", async () => {
        const { resolver } = built();
        const required = {
            ...flow,
            nodes: [...flow.nodes, { id: 'need', kind: 'require' as const, requireGenres: ['black metal'] }],
            links: [...flow.links, { from: 'need', out: 0, to: 'merge', in: 2 }],
        };
        const resolved = await resolver.resolve([picks[0]!, { ...picks[2]!, mixEntry: 'need' }], OPEN_RULES, {
            mix: { flow: required, ctx: { hour: 20, showProgress: 0, counted: [] } },
        });
        expect(resolved.map(track => track.trackId).sort()).toEqual(['bm-1', 'bm-2']);
        expect(resolved.every(track => !('mixEntry' in track))).toBe(true);
    });

    it('judges nothing by it when the caller keeps the order, as a request does', async () => {
        const { resolver } = built();
        const resolved = await resolver.resolve(picks, OPEN_RULES, { keepOrder: true });
        expect(resolved).toHaveLength(4);
    });
});

describe("PickResolver with a show's judge split", () => {
    const question = 'a sinful pop hit?';
    const flow: MixFlow = {
        version: 1,
        nodes: [
            { id: 'picks', kind: 'picks' },
            { id: 'judge', kind: 'split', splitBy: 'judged', question, branches: [{ values: ['yes'] }] },
            { id: 'block', kind: 'block', bands: ['Nobody'] },
            { id: 'merge', kind: 'merge' },
            { id: 'air', kind: 'onAir' },
        ],
        links: [
            { from: 'picks', out: 0, to: 'judge', in: 0 },
            { from: 'judge', out: 0, to: 'merge', in: 0 },
            { from: 'judge', out: 1, to: 'block', in: 0 },
            { from: 'block', out: 0, to: 'merge', in: 1 },
            { from: 'merge', out: 0, to: 'air', in: 0 },
        ],
    };

    it('airs an answered record, holds an unanswered one and asks about it for next time', async () => {
        const { resolver, judgements } = build({
            bindings: { thriller: binding('thriller'), unknown: binding('unknown') },
            metadata: { thriller: { title: 'Thriller', credit: 'Michael Jackson' }, unknown: { title: 'Perfect', credit: 'Ed Sheeran' } },
            answers: { thriller: { [judgeKey(question)]: true } },
        });
        const resolved = await resolver.resolve(
            [
                { title: 'Thriller', artist: 'Michael Jackson', trackId: 'thriller' },
                { title: 'Perfect', artist: 'Ed Sheeran', trackId: 'unknown' },
            ],
            OPEN_RULES,
            { mix: { flow, ctx: { hour: 20, showProgress: 0, counted: [] } } },
        );
        expect(resolved.map(track => track.trackId)).toEqual(['thriller']);
        expect(judgements.askLater).toHaveBeenCalledWith(judgeKey(question), question, ['unknown']);
    });
});
