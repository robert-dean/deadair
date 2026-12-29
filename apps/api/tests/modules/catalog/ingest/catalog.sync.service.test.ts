// `CatalogSyncService` is the walk: which plugins it will talk to, how it pages
// them, and — the part with teeth — when it is and is not entitled to mark a
// plugin's bindings missing. A sweep run against a partial walk turns one failed
// HTTP page into a catalog-wide outage, so most of what follows is about the
// conditions under which the sweep must NOT happen.
//
// The resolver is faked at its own interface: its SQL is covered against a real
// database, and re-implementing resolution here would only test the fake.

import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '@maroonedsoftware/appconfig';
import type { Logger } from '@maroonedsoftware/logger';
import type { PluginManifest, ProviderPlaylist, ProviderTrack } from '@deadair/plugin-sdk';
import { PluginError } from '@deadair/plugin-sdk';

import { CatalogSyncService } from '../../../../src/modules/catalog/ingest/catalog.sync.service.js';
import { hiddenPlaylistKey, type HiddenPlaylistsRepository } from '../../../../src/modules/catalog/hidden.playlists.repository.js';
import type { ProviderPlaylistRead, ProviderPlaylistsRepository } from '../../../../src/modules/catalog/provider.playlists.repository.js';
import type { CatalogResolverService, IngestResult } from '../../../../src/modules/catalog/ingest/catalog.resolver.service.js';
import { DEFAULT_SWEEP_MAX_PERCENT, SWEEP_MAX_PERCENT_KEY, type SweepOutcome } from '../../../../src/modules/catalog/ingest/catalog.sweep.guard.js';
import type { JobBroker } from '@maroonedsoftware/jobbroker';
import { PluginInvoker } from '../../../../src/modules/plugins/plugin.invoker.js';
import { PluginRegistry } from '../../../../src/modules/plugins/plugin.registry.js';
import type { PluginRecord } from '../../../../src/modules/plugins/types/plugin.record.js';
import { stubPluginLog } from '../../../utils/plugin.log.fixture.js';

const SPOTIFY_ID = 'deadair.spotify';
const OTHER_ID = 'deadair.other';
const PAGE_SIZE = 50;

const stubLogger = (): Logger => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    trace: vi.fn(),
});

function manifest(overrides: Partial<PluginManifest> = {}): PluginManifest {
    return {
        id: SPOTIFY_ID,
        name: 'Spotify',
        version: '1.0.0',
        capabilities: ['catalog'],
        apiVersion: '^1.0.0',
        permissions: { network: [], storage: false, oauth: false },
        configFields: [],
        configSchema: { parse: () => ({}), safeParse: () => ({ success: true, data: {} }) } as unknown as PluginManifest['configSchema'],
        ...overrides,
    };
}

const track = (id: string, overrides: Partial<ProviderTrack> = {}): ProviderTrack => ({
    id,
    title: `Track ${id}`,
    artists: ['Artist'],
    ...overrides,
});

const playlist = (id: string, overrides: Partial<ProviderPlaylist> = {}): ProviderPlaylist => ({ id, name: `Playlist ${id}`, ...overrides });

/**
 * A provider whose two catalog methods serve fixed pages. Records every
 * (method, offset) asked for, so pagination can be asserted on the calls rather
 * than inferred from the results.
 */
function fakeProvider(config: { playlists?: ProviderPlaylist[]; tracks?: Record<string, ProviderTrack[]>; failOn?: 'playlists' | 'tracks' } = {}) {
    const playlists = config.playlists ?? [playlist('p1')];
    const tracks = config.tracks ?? { p1: [track('t1')] };
    const calls: string[] = [];

    const page = <T>(items: T[], offset = 0): T[] => items.slice(offset, offset + PAGE_SIZE);

    return {
        calls,
        instance: {
            listPlaylists: vi.fn(async (options?: { offset?: number }) => {
                calls.push(`listPlaylists:${options?.offset ?? 0}`);
                if (config.failOn === 'playlists') throw new PluginError('upstream is down').withCode('unavailable');
                return page(playlists, options?.offset);
            }),
            getPlaylistTracks: vi.fn(async (playlistId: string, options?: { offset?: number }) => {
                calls.push(`getPlaylistTracks:${playlistId}:${options?.offset ?? 0}`);
                if (config.failOn === 'tracks') throw new PluginError('upstream is down').withCode('unavailable');
                return page(tracks[playlistId] ?? [], options?.offset);
            }),
        },
    };
}

function record(id: string, overrides: Partial<PluginRecord> = {}): PluginRecord {
    return {
        id,
        dir: `/plugins/${id}`,
        origin: 'bundled',
        status: 'active',
        manifest: manifest({ id }),
        instance: fakeProvider().instance as never,
        ...overrides,
    };
}

/**
 * Records what ingest was asked to do, and lets a test dictate the answers.
 *
 * `markMissing` records the percentage as well as the ids, because the walk is
 * the only thing that resolves it and passing the wrong one would be invisible
 * from the sweep's side: every number in range still sweeps most of the time.
 */
function fakeResolver(
    results: (track: ProviderTrack) => IngestResult = () => ({ status: 'ingested', trackId: 'track-1', created: true }),
    outcome: (seen: readonly string[]) => SweepOutcome = seen => ({ kind: 'swept', swept: seen.length }),
) {
    const ingested: string[] = [];
    const swept: { pluginId: string; seen: string[]; maxPercent: number }[] = [];
    return {
        ingested,
        swept,
        resolver: {
            ingestTrack: vi.fn(async (_pluginId: string, providerTrack: ProviderTrack) => {
                ingested.push(providerTrack.id);
                return results(providerTrack);
            }),
            markMissing: vi.fn(async (pluginId: string, seen: readonly string[], maxPercent: number) => {
                swept.push({ pluginId, seen: [...seen], maxPercent });
                return outcome(seen);
            }),
            resightTracks: vi.fn(async () => true),
        } as unknown as CatalogResolverService,
    };
}

/** Records what the sync asked to enqueue, and can be told to refuse. */
function fakeJobBroker(options: { failing?: boolean } = {}) {
    const sent: { name: string; payload: object }[] = [];
    return {
        sent,
        broker: {
            send: vi.fn(async (name: string, payload: object) => {
                if (options.failing) throw new Error('the queue is unreachable');
                sent.push({ name, payload });
                return 'job-1';
            }),
        } as unknown as JobBroker,
    };
}

/** Settings as they actually arrive: strings, whatever the value looks like. */
const stubConfig = (settings: Record<string, string> = {}): AppConfig =>
    ({ get: (key: string, fallback?: unknown) => settings[key] ?? fallback }) as unknown as AppConfig;

/** The playlists an operator hid, as the repository answers them. Nothing, unless a case says so. */
const hiddenPlaylists = (keys: string[] = []) => ({ keys: vi.fn(async () => new Set(keys)) }) as unknown as HiddenPlaylistsRepository;

/** Records every listing the walk kept, and can be told to refuse. */
function fakeListings(options: { failing?: boolean; reads?: Record<string, ProviderPlaylistRead> } = {}) {
    const kept: { pluginId: string; playlists: string[] }[] = [];
    const reads = new Map(Object.entries(options.reads ?? {}));
    return {
        kept,
        reads,
        listings: {
            reads: vi.fn(async () => {
                if (options.failing) throw new Error('the database is unreachable');
                return new Map(reads);
            }),
            putRead: vi.fn(async (_pluginId: string, playlistId: string, read: ProviderPlaylistRead) => {
                if (options.failing) throw new Error('the database is unreachable');
                reads.set(playlistId, read);
            }),
            pruneReads: vi.fn(async (_pluginId: string, listed: readonly string[]) => {
                for (const id of [...reads.keys()]) if (!listed.includes(id)) reads.delete(id);
            }),
            put: vi.fn(async (pluginId: string, playlists: readonly ProviderPlaylist[]) => {
                if (options.failing) throw new Error('the database is unreachable');
                kept.push({ pluginId, playlists: playlists.map(one => one.id) });
            }),
        } as unknown as ProviderPlaylistsRepository,
    };
}

function build(
    records: PluginRecord[],
    resolver: CatalogResolverService,
    broker: JobBroker = fakeJobBroker().broker,
    config: AppConfig = stubConfig(),
    hidden: HiddenPlaylistsRepository = hiddenPlaylists(),
    listings: ProviderPlaylistsRepository = fakeListings().listings,
) {
    const registry = new PluginRegistry();
    registry.setAll(records);
    const invoker = new PluginInvoker(registry, stubPluginLog().log);
    const logger = stubLogger();
    return { service: new CatalogSyncService(registry, invoker, resolver, hidden, listings, broker, config, logger), registry, logger };
}

describe('CatalogSyncService.syncAll', () => {
    describe('which plugins it will talk to', () => {
        it('walks an active, catalog-capable plugin', async () => {
            const { resolver, ingested } = fakeResolver();
            const { service } = build([record(SPOTIFY_ID)], resolver);

            const summaries = await service.syncAll();

            expect(summaries).toHaveLength(1);
            expect(summaries[0]).toMatchObject({ pluginId: SPOTIFY_ID, playlists: 1, items: 1, bound: 1, created: 1 });
            expect(ingested).toEqual(['t1']);
        });

        it('skips a plugin that is installed but not running', async () => {
            // Status is part of the question: a disabled or quarantined plugin
            // has no instance to call, and asking anyway is a TypeError.
            const { resolver, ingested } = fakeResolver();
            const { service } = build([record(SPOTIFY_ID, { status: 'disabled', instance: undefined })], resolver);

            await expect(service.syncAll()).resolves.toEqual([]);
            expect(ingested).toEqual([]);
        });

        it('skips a plugin whose manifest does not declare the catalog capability', async () => {
            const { resolver, ingested } = fakeResolver();
            const { service } = build([record(SPOTIFY_ID, { manifest: manifest({ capabilities: ['steer'] }) })], resolver);

            await expect(service.syncAll()).resolves.toEqual([]);
            expect(ingested).toEqual([]);
        });

        it('skips a plugin that declares a catalog but did not implement all of it', async () => {
            // The manifest is a promise, not evidence.
            const { resolver, ingested } = fakeResolver();
            const instance = { listPlaylists: vi.fn() } as never;
            const { service } = build([record(SPOTIFY_ID, { instance })], resolver);

            await expect(service.syncAll()).resolves.toEqual([]);
            expect(ingested).toEqual([]);
        });

        it('narrows to one plugin when the payload names one', async () => {
            const { resolver } = fakeResolver();
            const { service } = build([record(SPOTIFY_ID), record(OTHER_ID)], resolver);

            const summaries = await service.syncAll(OTHER_ID);

            expect(summaries.map(s => s.pluginId)).toEqual([OTHER_ID]);
        });

        it('returns nothing rather than throwing when the named plugin is not installed', async () => {
            const { resolver } = fakeResolver();
            const { service } = build([record(SPOTIFY_ID)], resolver);

            await expect(service.syncAll('deadair.nonexistent')).resolves.toEqual([]);
        });

        it('returns nothing when no plugins are active yet', async () => {
            // The routine case on an early run: the job runner starts before
            // PluginsModule.ready has initialized anything.
            const { resolver } = fakeResolver();
            const { service } = build([], resolver);

            await expect(service.syncAll()).resolves.toEqual([]);
        });
    });

    describe('paging', () => {
        it('keeps asking until a short page comes back', async () => {
            const playlists = [playlist('p1')];
            const tracks = { p1: Array.from({ length: PAGE_SIZE + 3 }, (_, i) => track(`t${i}`)) };
            const provider = fakeProvider({ playlists, tracks });
            const { resolver, ingested } = fakeResolver();
            const { service } = build([record(SPOTIFY_ID, { instance: provider.instance as never })], resolver);

            const summaries = await service.syncAll();

            expect(provider.calls).toContain('getPlaylistTracks:p1:0');
            expect(provider.calls).toContain(`getPlaylistTracks:p1:${PAGE_SIZE}`);
            expect(ingested).toHaveLength(PAGE_SIZE + 3);
            expect(summaries[0]!.items).toBe(PAGE_SIZE + 3);
        });

        it('stops after one page when the first page is already short', async () => {
            const provider = fakeProvider();
            const { resolver } = fakeResolver();
            const { service } = build([record(SPOTIFY_ID, { instance: provider.instance as never })], resolver);

            await service.syncAll();

            expect(provider.calls).toEqual(['listPlaylists:0', 'getPlaylistTracks:p1:0']);
        });

        it('ingests one track once even when it appears in several playlists', async () => {
            // A shared track is three provider items and one recording; ingesting
            // it three times is three transactions to reach the same row.
            const provider = fakeProvider({
                playlists: [playlist('p1'), playlist('p2')],
                tracks: { p1: [track('t1'), track('t2')], p2: [track('t1')] },
            });
            const { resolver, ingested } = fakeResolver();
            const { service } = build([record(SPOTIFY_ID, { instance: provider.instance as never })], resolver);

            const summaries = await service.syncAll();

            expect(ingested).toEqual(['t1', 't2']);
            expect(summaries[0]).toMatchObject({ items: 3, bound: 2 });
        });
    });

    describe('playlists it will not read', () => {
        it('does not ask for tracks when the provider says the account may not read them', async () => {
            const provider = fakeProvider({ playlists: [playlist('p1', { permissions: ['edit'] })], tracks: { p1: [track('t1')] } });
            const { resolver, ingested } = fakeResolver();
            const { service } = build([record(SPOTIFY_ID, { instance: provider.instance as never })], resolver);

            await service.syncAll();

            expect(provider.calls).toEqual(['listPlaylists:0']);
            expect(ingested).toEqual([]);
        });

        it('reads a playlist whose provider reported no permissions at all', async () => {
            // Absent means "did not say", which most providers do not. Treating
            // it as a refusal would skip every playlist on all of them.
            const provider = fakeProvider({ playlists: [playlist('p1', { permissions: undefined })], tracks: { p1: [track('t1')] } });
            const { resolver, ingested } = fakeResolver();
            const { service } = build([record(SPOTIFY_ID, { instance: provider.instance as never })], resolver);

            await service.syncAll();

            expect(ingested).toEqual(['t1']);
        });

        it('skips a playlist the provider was asked about and permits nothing on', async () => {
            const provider = fakeProvider({ playlists: [playlist('p1', { permissions: [] })], tracks: { p1: [track('t1')] } });
            const { resolver, ingested } = fakeResolver();
            const { service } = build([record(SPOTIFY_ID, { instance: provider.instance as never })], resolver);

            await service.syncAll();

            expect(ingested).toEqual([]);
        });
    });

    describe('playlists an operator hid', () => {
        it('never asks for the tracks of a hidden playlist, and still counts it as listed', async () => {
            const provider = fakeProvider({
                playlists: [playlist('p1'), playlist('p2')],
                tracks: { p1: [track('t1')], p2: [track('t2')] },
            });
            const { resolver, ingested } = fakeResolver();
            const hidden = hiddenPlaylists([hiddenPlaylistKey(SPOTIFY_ID, 'p1')]);
            const { service } = build([record(SPOTIFY_ID, { instance: provider.instance as never })], resolver, undefined, undefined, hidden);

            const summaries = await service.syncAll();

            expect(provider.calls).not.toContain('getPlaylistTracks:p1:0');
            expect(ingested).toEqual(['t2']);
            expect(summaries[0]).toMatchObject({ playlists: 2 });
        });

        it('hides a playlist on its own plugin only', async () => {
            const provider = fakeProvider({ playlists: [playlist('p1')], tracks: { p1: [track('t1')] } });
            const { resolver, ingested } = fakeResolver();
            const hidden = hiddenPlaylists([hiddenPlaylistKey('deadair.navidrome', 'p1')]);
            const { service } = build([record(SPOTIFY_ID, { instance: provider.instance as never })], resolver, undefined, undefined, hidden);

            await service.syncAll();

            expect(ingested).toEqual(['t1']);
        });

        // Hiding says the playlist is not part of the library, so a record only it held is swept the
        // way a record in a deleted playlist would be. One also in a shown playlist is seen there.
        it('leaves out of the sweep what only a hidden playlist held', async () => {
            const provider = fakeProvider({
                playlists: [playlist('p1'), playlist('p2')],
                tracks: { p1: [track('only-hidden'), track('both')], p2: [track('both')] },
            });
            const { resolver, swept } = fakeResolver();
            const hidden = hiddenPlaylists([hiddenPlaylistKey(SPOTIFY_ID, 'p1')]);
            const { service } = build([record(SPOTIFY_ID, { instance: provider.instance as never })], resolver, undefined, undefined, hidden);

            await service.syncAll();

            expect(swept[0]?.seen).toEqual(['both']);
        });

        it('fails the walk, and sweeps nothing, when it cannot tell which playlists were hidden', async () => {
            const provider = fakeProvider({ playlists: [playlist('p1')], tracks: { p1: [track('t1')] } });
            const { resolver, ingested, swept } = fakeResolver();
            const hidden = { keys: vi.fn(async () => Promise.reject(new Error('connection terminated'))) } as unknown as HiddenPlaylistsRepository;
            const { service } = build([record(SPOTIFY_ID, { instance: provider.instance as never })], resolver, undefined, undefined, hidden);

            const summaries = await service.syncAll();

            expect(summaries[0]?.error).toContain('connection terminated');
            expect(ingested).toEqual([]);
            expect(swept).toEqual([]);
        });
    });

    describe('the missing sweep', () => {
        it('sweeps with everything it saw after a clean walk', async () => {
            const provider = fakeProvider({ playlists: [playlist('p1')], tracks: { p1: [track('t1'), track('t2')] } });
            const { resolver, swept } = fakeResolver();
            const { service } = build([record(SPOTIFY_ID, { instance: provider.instance as never })], resolver);

            const summaries = await service.syncAll();

            expect(swept).toEqual([{ pluginId: SPOTIFY_ID, seen: ['t1', 't2'], maxPercent: DEFAULT_SWEEP_MAX_PERCENT }]);
            expect(summaries[0]!.sweep).toEqual({ kind: 'swept', swept: 2 });
        });

        it('does not sweep a plugin whose walk threw', async () => {
            // The walk saw an unknown fraction of the library; sweeping would
            // mark the rest missing on the strength of one failed request.
            const provider = fakeProvider({ failOn: 'tracks' });
            const { resolver, swept } = fakeResolver();
            const { service } = build([record(SPOTIFY_ID, { instance: provider.instance as never })], resolver);

            const summaries = await service.syncAll();

            expect(swept).toEqual([]);
            expect(summaries[0]!.sweep).toBeUndefined();
            expect(summaries[0]!.error).toContain('upstream is down');
        });

        it('does not sweep when the walk was cancelled', async () => {
            const controller = new AbortController();
            const provider = fakeProvider({ playlists: [playlist('p1')], tracks: { p1: [track('t1')] } });
            provider.instance.listPlaylists.mockImplementation(async () => {
                controller.abort();
                return [playlist('p1')];
            });
            const { resolver, swept } = fakeResolver();
            const { service } = build([record(SPOTIFY_ID, { instance: provider.instance as never })], resolver);

            const summaries = await service.syncAll(undefined, controller.signal);

            expect(swept).toEqual([]);
            expect(summaries[0]!.error).toBe('cancelled');
        });

        it('reads a library longer than 10,000 tracks to its end, and sweeps it', async () => {
            // A terabyte library used to stop at the shared cap of 10,000, which a
            // Subsonic server fills with the start of the alphabet. The walk has a
            // cap of its own now, so the whole library is ingested and the walk
            // counts as complete.
            const library = Array.from({ length: 10_050 }, (_, i) => track(`t${i}`));
            const provider = fakeProvider({ playlists: [playlist('all')], tracks: { all: library } });
            const { resolver, ingested, swept } = fakeResolver();
            const { service } = build([record(SPOTIFY_ID, { instance: provider.instance as never })], resolver);

            const summaries = await service.syncAll();

            expect(ingested).toHaveLength(library.length);
            expect(summaries[0]!.error).toBeUndefined();
            expect(swept).toHaveLength(1);
        });

        it('does not sweep when the walk stopped at the page cap', async () => {
            // The third partial walk, and the only one that used to look complete
            // from here: `pluginPages` yields its last item and returns normally,
            // so nothing threw and nothing was cancelled. A provider that ignores
            // `offset` produces this, and so would a library past the cap;
            // either way the ids this run saw are not the library.
            //
            // Every playlist is unreadable, so the repeated page is reached on the
            // playlist walk alone and no track pages are fetched for it.
            const unreadable = Array.from({ length: PAGE_SIZE }, (_, i) => playlist(`p${i}`, { permissions: ['edit'] }));
            const instance = {
                listPlaylists: vi.fn(async () => unreadable),
                getPlaylistTracks: vi.fn(async () => []),
            } as never;
            const { resolver, swept } = fakeResolver();
            const { service } = build([record(SPOTIFY_ID, { instance })], resolver);

            const summaries = await service.syncAll();

            expect(swept).toEqual([]);
            expect(summaries[0]!.sweep).toBeUndefined();
            expect(summaries[0]!.error).toBe('truncated');
        });

        it('carries a refusal back on the summary, and says so at warn', async () => {
            // A refusal is not an error: the walk was fine and the sweep declined.
            // Nothing else in the run mentions it, so the line is the only trace.
            const provider = fakeProvider({ playlists: [playlist('p1')], tracks: { p1: [track('t1')] } });
            const { resolver } = fakeResolver(undefined, () => ({ kind: 'refused', reason: 'too-many', known: 800, unseen: 800 }));
            const { service, logger } = build([record(SPOTIFY_ID, { instance: provider.instance as never })], resolver);

            const summaries = await service.syncAll();

            expect(summaries[0]!.sweep).toEqual({ kind: 'refused', reason: 'too-many', known: 800, unseen: 800 });
            expect(summaries[0]!.error).toBeUndefined();
            expect(logger.warn).toHaveBeenCalledWith(
                expect.stringContaining('too little of a library'),
                expect.objectContaining({ plugin: SPOTIFY_ID, known: 800, unseen: 800 }),
            );
        });

        it('resolves the threshold once for the whole run, from the stored text', async () => {
            // A set value arrives as a string however numeric it looks, and every
            // plugin in one run is judged by the same number: `AppConfig` is a
            // live view, so reading it per plugin would let an edit mid-run judge
            // two providers by two rules.
            const spotify = fakeProvider({ playlists: [playlist('p1')], tracks: { p1: [track('s1')] } });
            const other = fakeProvider({ playlists: [playlist('p9')], tracks: { p9: [track('o1')] } });
            const { resolver, swept } = fakeResolver();
            const { service } = build(
                [record(SPOTIFY_ID, { instance: spotify.instance as never }), record(OTHER_ID, { instance: other.instance as never })],
                resolver,
                undefined,
                stubConfig({ [SWEEP_MAX_PERCENT_KEY]: '90' }),
            );

            await service.syncAll();

            expect(swept.map(s => s.maxPercent)).toEqual([90, 90]);
        });

        it('falls back to the default when the setting is nonsense', async () => {
            const provider = fakeProvider({ playlists: [playlist('p1')], tracks: { p1: [track('t1')] } });
            const { resolver, swept } = fakeResolver();
            const { service } = build(
                [record(SPOTIFY_ID, { instance: provider.instance as never })],
                resolver,
                undefined,
                stubConfig({ [SWEEP_MAX_PERCENT_KEY]: 'most of it' }),
            );

            await service.syncAll();

            expect(swept[0]!.maxPercent).toBe(DEFAULT_SWEEP_MAX_PERCENT);
        });

        it('sweeps each plugin with only its own ids', async () => {
            const spotify = fakeProvider({ playlists: [playlist('p1')], tracks: { p1: [track('spotify-1')] } });
            const other = fakeProvider({ playlists: [playlist('p9')], tracks: { p9: [track('other-1')] } });
            const { resolver, swept } = fakeResolver();
            const { service } = build(
                [record(SPOTIFY_ID, { instance: spotify.instance as never }), record(OTHER_ID, { instance: other.instance as never })],
                resolver,
            );

            await service.syncAll();

            expect(swept).toEqual([
                { pluginId: SPOTIFY_ID, seen: ['spotify-1'], maxPercent: DEFAULT_SWEEP_MAX_PERCENT },
                { pluginId: OTHER_ID, seen: ['other-1'], maxPercent: DEFAULT_SWEEP_MAX_PERCENT },
            ]);
        });
    });

    describe('keeping the list of playlists', () => {
        // The Library page answers from what is kept here, and the list is replaced whole, so the
        // rule with teeth is the sweep's: only a list read to the end may be kept.
        it('keeps the whole list, hidden and unreadable playlists included, before reading any tracks', async () => {
            const provider = fakeProvider({
                playlists: [playlist('p1'), playlist('p2', { permissions: ['edit'] }), playlist('p3')],
                tracks: { p1: [track('t1')], p3: [track('t3')] },
            });
            const { resolver } = fakeResolver();
            const { kept, listings } = fakeListings();
            let keptBeforeTracks = false;
            provider.instance.getPlaylistTracks.mockImplementation(async (id: string) => {
                keptBeforeTracks ||= kept.length === 1;
                return id === 'p1' ? [track('t1')] : [track('t3')];
            });
            const hidden = hiddenPlaylists([hiddenPlaylistKey(SPOTIFY_ID, 'p3')]);
            const { service } = build(
                [record(SPOTIFY_ID, { instance: provider.instance as never })],
                resolver,
                undefined,
                undefined,
                hidden,
                listings,
            );

            await service.syncAll();

            // Hiding is applied when the list is read, so the kept list is the provider's whole answer.
            expect(kept).toEqual([{ pluginId: SPOTIFY_ID, playlists: ['p1', 'p2', 'p3'] }]);
            expect(keptBeforeTracks).toBe(true);
        });

        it("keeps the list even when a playlist's tracks then fail to read", async () => {
            const provider = fakeProvider({ playlists: [playlist('p1')], failOn: 'tracks' });
            const { resolver } = fakeResolver();
            const { kept, listings } = fakeListings();
            const { service } = build(
                [record(SPOTIFY_ID, { instance: provider.instance as never })],
                resolver,
                undefined,
                undefined,
                undefined,
                listings,
            );

            const summaries = await service.syncAll();

            expect(summaries[0]!.error).toBeDefined();
            expect(kept).toEqual([{ pluginId: SPOTIFY_ID, playlists: ['p1'] }]);
        });

        it('keeps nothing when the list itself could not be read', async () => {
            const provider = fakeProvider({ failOn: 'playlists' });
            const { resolver } = fakeResolver();
            const { kept, listings } = fakeListings();
            const { service } = build(
                [record(SPOTIFY_ID, { instance: provider.instance as never })],
                resolver,
                undefined,
                undefined,
                undefined,
                listings,
            );

            await service.syncAll();

            expect(kept).toEqual([]);
        });

        it('keeps nothing when the list stopped at the page cap', async () => {
            const endless = Array.from({ length: PAGE_SIZE }, (_, i) => playlist(`p${i}`, { permissions: ['edit'] }));
            const instance = { listPlaylists: vi.fn(async () => endless), getPlaylistTracks: vi.fn(async () => []) } as never;
            const { resolver } = fakeResolver();
            const { kept, listings } = fakeListings();
            const { service } = build([record(SPOTIFY_ID, { instance })], resolver, undefined, undefined, undefined, listings);

            await service.syncAll();

            expect(kept).toEqual([]);
        });

        it('keeps nothing when the walk was cancelled while listing', async () => {
            const controller = new AbortController();
            const provider = fakeProvider({ playlists: [playlist('p1')], tracks: { p1: [track('t1')] } });
            provider.instance.listPlaylists.mockImplementation(async () => {
                controller.abort();
                return [playlist('p1')];
            });
            const { resolver } = fakeResolver();
            const { kept, listings } = fakeListings();
            const { service } = build(
                [record(SPOTIFY_ID, { instance: provider.instance as never })],
                resolver,
                undefined,
                undefined,
                undefined,
                listings,
            );

            await service.syncAll(undefined, controller.signal);

            expect(kept).toEqual([]);
        });

        it('walks the library anyway when the list cannot be kept', async () => {
            const provider = fakeProvider({ playlists: [playlist('p1')], tracks: { p1: [track('t1')] } });
            const { resolver, ingested, swept } = fakeResolver();
            const { listings } = fakeListings({ failing: true });
            const { service, logger } = build(
                [record(SPOTIFY_ID, { instance: provider.instance as never })],
                resolver,
                undefined,
                undefined,
                undefined,
                listings,
            );

            const summaries = await service.syncAll();

            expect(summaries[0]!.error).toBeUndefined();
            expect(ingested).toEqual(['t1']);
            expect(swept).toHaveLength(1);
            expect(logger.warn).toHaveBeenCalledWith(
                'could not keep the playlist listing a walk read',
                expect.objectContaining({ plugin: SPOTIFY_ID }),
            );
        });
    });

    describe('failure and cancellation', () => {
        it('reports a failed plugin and keeps walking the next one', async () => {
            const broken = fakeProvider({ failOn: 'playlists' });
            const working = fakeProvider({ playlists: [playlist('p9')], tracks: { p9: [track('t9')] } });
            const { resolver, ingested } = fakeResolver();
            const { service } = build(
                [record(SPOTIFY_ID, { instance: broken.instance as never }), record(OTHER_ID, { instance: working.instance as never })],
                resolver,
            );

            const summaries = await service.syncAll();

            expect(summaries[0]).toMatchObject({ pluginId: SPOTIFY_ID, error: expect.stringContaining('upstream is down') });
            expect(summaries[1]).toMatchObject({ pluginId: OTHER_ID, bound: 1 });
            expect(ingested).toEqual(['t9']);
        });

        it('stops before the next plugin once cancelled', async () => {
            const controller = new AbortController();
            const first = fakeProvider({ playlists: [playlist('p1')], tracks: { p1: [track('t1')] } });
            const second = fakeProvider();
            first.instance.getPlaylistTracks.mockImplementation(async () => {
                controller.abort();
                return [track('t1')];
            });
            const { resolver } = fakeResolver();
            const { service } = build(
                [record(SPOTIFY_ID, { instance: first.instance as never }), record(OTHER_ID, { instance: second.instance as never })],
                resolver,
            );

            const summaries = await service.syncAll(undefined, controller.signal);

            expect(summaries.map(s => s.pluginId)).toEqual([SPOTIFY_ID]);
            expect(second.calls).toEqual([]);
        });

        it('counts an item that cannot become a catalog row without failing the walk', async () => {
            const provider = fakeProvider({ playlists: [playlist('p1')], tracks: { p1: [track('t1', { artists: [] }), track('t2')] } });
            const { resolver } = fakeResolver(providerTrack =>
                providerTrack.artists.length === 0
                    ? { status: 'skipped', reason: 'no-artist' }
                    : { status: 'ingested', trackId: 'x', created: false },
            );
            const { service } = build([record(SPOTIFY_ID, { instance: provider.instance as never })], resolver);

            const summaries = await service.syncAll();

            expect(summaries[0]).toMatchObject({ items: 2, bound: 1, created: 0, skipped: 1 });
        });
    });

    describe('handing off to the follow-up passes', () => {
        it('queues them when the run created canonical tracks', async () => {
            const { resolver } = fakeResolver(() => ({ status: 'ingested', trackId: 't', created: true }));
            const jobs = fakeJobBroker();
            const { service } = build([record(SPOTIFY_ID)], resolver, jobs.broker);

            await service.syncAll();

            // All three follow-ups have the same trigger: a track the library did
            // not have before is what gives any of them new work.
            expect(jobs.sent).toEqual([
                { name: 'catalog.resolve_placeholders', payload: {} },
                { name: 'catalog.enrich', payload: {} },
                { name: 'catalog.cache_art', payload: {} },
            ]);
        });

        it('does not queue it when everything was already in the library', async () => {
            // Placeholders can only start resolving when the library gains
            // something it did not have; re-reading the same rows to the same
            // conclusion is pure cost.
            const { resolver } = fakeResolver(() => ({ status: 'ingested', trackId: 't', created: false }));
            const jobs = fakeJobBroker();
            const { service } = build([record(SPOTIFY_ID)], resolver, jobs.broker);

            await service.syncAll();

            expect(jobs.sent).toEqual([]);
        });

        it('does not queue it when there were no plugins to walk', async () => {
            const { resolver } = fakeResolver();
            const jobs = fakeJobBroker();
            const { service } = build([], resolver, jobs.broker);

            await service.syncAll();

            expect(jobs.sent).toEqual([]);
        });

        it('queues them on the strength of one plugin even if another failed', async () => {
            const broken = fakeProvider({ failOn: 'playlists' });
            const working = fakeProvider({ playlists: [playlist('p9')], tracks: { p9: [track('t9')] } });
            const { resolver } = fakeResolver();
            const jobs = fakeJobBroker();
            const { service } = build(
                [record(SPOTIFY_ID, { instance: broken.instance as never }), record(OTHER_ID, { instance: working.instance as never })],
                resolver,
                jobs.broker,
            );

            await service.syncAll();

            expect(jobs.sent.map(sent => sent.name)).toEqual(['catalog.resolve_placeholders', 'catalog.enrich', 'catalog.cache_art']);
        });

        it('reports a sync that succeeded even when the enqueue failed', async () => {
            // The sync's own work is committed and correct; failing it over a
            // hint that the next run will send again would be a worse answer.
            const { resolver } = fakeResolver();
            const jobs = fakeJobBroker({ failing: true });
            const { service, logger } = build([record(SPOTIFY_ID)], resolver, jobs.broker);

            const summaries = await service.syncAll();

            expect(summaries[0]).toMatchObject({ created: 1 });
            expect(summaries[0]!.error).toBeUndefined();
            expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('placeholder pass'), expect.objectContaining({ created: 1 }));
        });
    });

    it('never writes anything about the playlists it walked', async () => {
        // deadair.playlists is for playlists deadair owns; a provider's own are
        // read live and pass through. The resolver has no playlist surface at
        // all, so this asserts the only thing that could regress: that the walk
        // asks for nothing beyond track ingest and the sweep.
        const { resolver } = fakeResolver();
        const { service } = build([record(SPOTIFY_ID)], resolver);

        await service.syncAll();

        expect(Object.keys(resolver)).toEqual(['ingestTrack', 'markMissing', 'resightTracks']);
    });
});

describe('CatalogSyncService.syncPlaylist', () => {
    const twoPlaylists = () =>
        fakeProvider({
            playlists: [playlist('p1'), playlist('p2')],
            tracks: { p1: [track('t1'), track('t2'), track('t1')], p2: [track('t3')] },
        });

    it('reads only the playlist it was asked for', async () => {
        const provider = twoPlaylists();
        const { resolver, ingested } = fakeResolver();
        const { service } = build([record(SPOTIFY_ID, { instance: provider.instance as never })], resolver);

        const summaries = await service.syncPlaylist(SPOTIFY_ID, 'p1');

        expect(provider.calls).toEqual(['getPlaylistTracks:p1:0']);
        expect(ingested).toEqual(['t1', 't2']);
        expect(summaries).toEqual([{ pluginId: SPOTIFY_ID, playlists: 1, unchanged: 0, items: 3, created: 2, bound: 2, skipped: 0 }]);
    });

    it('never sweeps, because one playlist is not evidence about the rest of the library', async () => {
        // Swept against `p1` alone, `t3` would read as gone from this provider.
        const provider = twoPlaylists();
        const { resolver, swept } = fakeResolver();
        const { service } = build([record(SPOTIFY_ID, { instance: provider.instance as never })], resolver);

        const [summary] = await service.syncPlaylist(SPOTIFY_ID, 'p1');

        expect(swept).toEqual([]);
        expect(summary?.sweep).toBeUndefined();
    });

    it('refuses a playlist the operator hid, without reading it', async () => {
        const provider = twoPlaylists();
        const { resolver, ingested } = fakeResolver();
        const hidden = hiddenPlaylists([hiddenPlaylistKey(SPOTIFY_ID, 'p1')]);
        const { service } = build([record(SPOTIFY_ID, { instance: provider.instance as never })], resolver, undefined, undefined, hidden);

        const [summary] = await service.syncPlaylist(SPOTIFY_ID, 'p1');

        expect(summary?.error).toBe('hidden');
        expect(provider.calls).toEqual([]);
        expect(ingested).toEqual([]);
    });

    it('answers nothing for a plugin that is not a running catalog', async () => {
        const { resolver } = fakeResolver();
        const { service } = build([record(SPOTIFY_ID, { status: 'disabled', instance: undefined })], resolver);

        await expect(service.syncPlaylist(SPOTIFY_ID, 'p1')).resolves.toEqual([]);
        await expect(service.syncPlaylist('deadair.nobody', 'p1')).resolves.toEqual([]);
    });

    it('reports a provider failure in the summary rather than throwing', async () => {
        const provider = fakeProvider({ failOn: 'tracks' });
        const { resolver } = fakeResolver();
        const { service } = build([record(SPOTIFY_ID, { instance: provider.instance as never })], resolver);

        const [summary] = await service.syncPlaylist(SPOTIFY_ID, 'p1');

        expect(summary?.error).toContain('upstream is down');
    });

    it('hands on to the follow-up passes only when it created something', async () => {
        const created = fakeJobBroker();
        const nothingNew = fakeJobBroker();
        const provider = twoPlaylists();

        await build([record(SPOTIFY_ID, { instance: provider.instance as never })], fakeResolver().resolver, created.broker).service.syncPlaylist(
            SPOTIFY_ID,
            'p1',
        );
        await build(
            [record(SPOTIFY_ID, { instance: provider.instance as never })],
            fakeResolver(() => ({ status: 'ingested', trackId: 'track-1', created: false })).resolver,
            nothingNew.broker,
        ).service.syncPlaylist(SPOTIFY_ID, 'p1');

        expect(created.sent.map(job => job.name)).toEqual(['catalog.resolve_placeholders', 'catalog.enrich', 'catalog.cache_art']);
        expect(nothingNew.sent).toEqual([]);
    });
});

describe('CatalogSyncService and playlists that have not changed', () => {
    const run = (
        provider: ReturnType<typeof fakeProvider>,
        listings: ReturnType<typeof fakeListings>,
        resolver: CatalogResolverService = fakeResolver().resolver,
    ) => build([record(SPOTIFY_ID, { instance: provider.instance as never })], resolver, undefined, undefined, undefined, listings.listings).service;

    it('asks for no tracks the second time, and still counts the records as seen', async () => {
        const provider = fakeProvider({
            playlists: [playlist('p1', { revision: 'a' }), playlist('p2', { revision: 'b' })],
            tracks: { p1: [track('t1'), track('t2')], p2: [track('t2'), track('t3')] },
        });
        const listings = fakeListings();
        const { resolver, swept, ingested } = fakeResolver();
        const service = run(provider, listings, resolver);

        await service.syncAll();
        provider.calls.length = 0;
        const [summary] = await service.syncAll();

        expect(provider.calls).toEqual(['listPlaylists:0']);
        expect(summary).toMatchObject({ playlists: 2, unchanged: 2, items: 0 });
        expect(ingested).toEqual(['t1', 't2', 't3']);
        // The half with teeth: a skipped playlist missing from this would have its records retired.
        expect(swept[1]?.seen).toEqual(['t1', 't2', 't3']);
        // `t2` was ingested from p1, and p2 still has to list it once p1 is gone.
        expect(listings.reads.get('p2')).toEqual({ revision: 'b', externalIds: ['t2', 't3'] });
    });

    // A read is trusted while the revision stands, so one kept from a page that only LOOKED like the last
    // would hide the rest of the playlist for as long as nobody edits it.
    it('keeps the whole of a playlist whose first page had rows the provider left out', async () => {
        const provider = fakeProvider({ playlists: [playlist('p1', { revision: 'a' })] });
        const rows = Array.from({ length: 70 }, (_, i) => (i === 3 ? undefined : track(`t${i}`)));
        provider.instance.getPlaylistTracks.mockImplementation((async (playlistId: string, options?: { offset?: number }) => {
            const offset = options?.offset ?? 0;
            provider.calls.push(`getPlaylistTracks:${playlistId}:${offset}`);
            return {
                items: rows.slice(offset, offset + PAGE_SIZE).filter(row => row !== undefined),
                hasMore: offset + PAGE_SIZE < rows.length,
            };
        }) as never);
        const listings = fakeListings();
        const { resolver, swept } = fakeResolver();
        const service = run(provider, listings, resolver);
        const whole = rows.flatMap(row => row?.id ?? []);

        await service.syncAll();
        expect(listings.reads.get('p1')).toEqual({ revision: 'a', externalIds: whole });

        provider.calls.length = 0;
        const [summary] = await service.syncAll();

        expect(provider.calls).toEqual(['listPlaylists:0']);
        expect(summary).toMatchObject({ unchanged: 1, items: 0 });
        expect(swept[1]?.seen).toEqual(whole);
    });

    it('reads a playlist whose revision moved', async () => {
        const provider = fakeProvider({ playlists: [playlist('p1', { revision: 'new' })], tracks: { p1: [track('t9')] } });
        const listings = fakeListings({ reads: { p1: { revision: 'old', externalIds: ['t1'] } } });

        await run(provider, listings).syncAll();

        expect(provider.calls).toContain('getPlaylistTracks:p1:0');
        expect(listings.reads.get('p1')).toEqual({ revision: 'new', externalIds: ['t9'] });
    });

    it('reads a playlist with no revision every time, and keeps nothing for it', async () => {
        const provider = fakeProvider();
        const listings = fakeListings();
        const service = run(provider, listings);

        await service.syncAll();
        await service.syncAll();

        expect(provider.calls.filter(call => call.startsWith('getPlaylistTracks'))).toHaveLength(2);
        expect(listings.reads.size).toBe(0);
    });

    it('reads an unchanged playlist when an operator asked for a refresh', async () => {
        const provider = fakeProvider({ playlists: [playlist('p1', { revision: 'a' })] });
        const listings = fakeListings({ reads: { p1: { revision: 'a', externalIds: ['t1'] } } });

        await run(provider, listings).syncAll(undefined, undefined, { reread: true });

        expect(provider.calls).toContain('getPlaylistTracks:p1:0');
    });

    it('reads an unchanged playlist when the station has lost one of its records', async () => {
        const provider = fakeProvider({ playlists: [playlist('p1', { revision: 'a' })] });
        const listings = fakeListings({ reads: { p1: { revision: 'a', externalIds: ['t1'] } } });
        const { resolver, ingested } = fakeResolver();
        vi.mocked(resolver.resightTracks).mockResolvedValue(false);

        await run(provider, listings, resolver).syncAll();

        expect(ingested).toEqual(['t1']);
    });

    // A provider's bad minute can hand a bound record back with no artist. Kept without it, the read
    // would leave it out of every later walk's evidence and the sweep would retire it.
    it('does not keep a read holding an item that could not be bound, in any playlist it is on', async () => {
        const provider = fakeProvider({
            playlists: [playlist('p1', { revision: 'a' }), playlist('p2', { revision: 'b' })],
            tracks: { p1: [track('t1'), track('bad')], p2: [track('bad')] },
        });
        const listings = fakeListings();
        const { resolver, swept } = fakeResolver(one =>
            one.id === 'bad' ? { status: 'skipped', reason: 'no-artist' } : { status: 'ingested', trackId: 'track-1', created: true },
        );
        const service = run(provider, listings, resolver);

        await service.syncAll();
        await service.syncAll();

        expect(listings.reads.size).toBe(0);
        expect(swept[1]?.seen).toContain('bad');
    });

    it('reads the playlists it can keep before the ones it has to read every time', async () => {
        const provider = fakeProvider({
            playlists: [playlist('saved'), playlist('p1', { revision: 'a' }), playlist('p2', { revision: 'b' })],
            tracks: {},
        });

        await run(provider, fakeListings()).syncAll();

        expect(provider.calls.slice(1)).toEqual(['getPlaylistTracks:p1:0', 'getPlaylistTracks:p2:0', 'getPlaylistTracks:saved:0']);
    });

    // A walk that spends the allowance half way has to leave the next one less to do.
    it('keeps what it read before a failure, and nothing for the playlist that failed', async () => {
        const provider = fakeProvider({
            playlists: [playlist('p1', { revision: 'a' }), playlist('p2', { revision: 'b' })],
            tracks: { p1: [track('t1')], p2: Array.from({ length: PAGE_SIZE + 1 }, (_, index) => track(`x${index}`)) },
        });
        const serve = provider.instance.getPlaylistTracks.getMockImplementation()!;
        provider.instance.getPlaylistTracks.mockImplementation(async (id, options) => {
            if (id === 'p2' && options?.offset) throw new PluginError('quota exhausted').withCode('rate_limited');
            return serve(id, options);
        });
        const listings = fakeListings();
        const { resolver, swept } = fakeResolver();

        const [summary] = await run(provider, listings, resolver).syncAll();

        expect(summary?.error).toContain('quota exhausted');
        expect([...listings.reads.keys()]).toEqual(['p1']);
        expect(swept).toEqual([]);
    });

    it('keeps nothing for a playlist it was cancelled in the middle of', async () => {
        const provider = fakeProvider({
            playlists: [playlist('p1', { revision: 'a' })],
            tracks: { p1: Array.from({ length: PAGE_SIZE + 1 }, (_, index) => track(`x${index}`)) },
        });
        const abort = new AbortController();
        const serve = provider.instance.getPlaylistTracks.getMockImplementation()!;
        provider.instance.getPlaylistTracks.mockImplementation(async (id, options) => {
            abort.abort();
            return serve(id, options);
        });
        const listings = fakeListings();

        await run(provider, listings).syncAll(undefined, abort.signal);

        expect(listings.reads.size).toBe(0);
    });

    it('reads everything when what it kept cannot be looked up', async () => {
        const provider = fakeProvider({ playlists: [playlist('p1', { revision: 'a' })] });

        const [summary] = await run(provider, fakeListings({ failing: true })).syncAll();

        expect(summary).toMatchObject({ items: 1, unchanged: 0 });
        expect(summary?.error).toBeUndefined();
    });
});
