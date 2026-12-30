// The planner decides the preview and the import alike, so what is tested here is both: which of the
// three outcomes each record gets, what row it would become, and that nothing is ever searched for or
// created while deciding.

import { describe, expect, it, vi } from 'vitest';
import type { CatalogResolverRepository, TrackLookup } from '../../../src/modules/catalog/ingest/catalog.resolver.repository.js';
import {
    MAX_IMPORT_ENTRIES,
    PlaylistImportPlanner,
    type PlaylistImportEntryInput,
    type PlaylistImportEntrySource,
} from '../../../src/modules/playlists/playlist.import.planner.js';

interface Library {
    /** `<pluginId>:<externalId>` → track id. */
    bindings?: Record<string, string>;
    /** Title → track id, as `findTrack` would answer by identity. */
    byIdentity?: Record<string, string>;
}

function build(library: Library = {}) {
    const resolver = {
        findTracks: vi.fn(async (wanted: TrackLookup[]) =>
            wanted.map(
                ({ identity, origin }) =>
                    (origin && library.bindings?.[`${origin.pluginId}:${origin.externalId}`]) ?? library.byIdentity?.[identity.title],
            ),
        ),
        ingestTrack: vi.fn(async () => {
            throw new Error('planning an import must never create a track');
        }),
    } as unknown as CatalogResolverRepository;
    return { planner: new PlaylistImportPlanner(resolver), resolver };
}

const source = (entries: PlaylistImportEntryInput[], overrides: Partial<PlaylistImportEntrySource> = {}): PlaylistImportEntrySource => ({
    name: 'Late night',
    prompt: '',
    entries,
    skipped: 0,
    notices: [],
    ...overrides,
});

const held: PlaylistImportEntryInput = { title: 'Teardrop', artists: ['Massive Attack'] };
const copy: PlaylistImportEntryInput = { title: 'Roads', artists: ['Portishead'], origin: { pluginId: 'deadair.spotify', externalId: 'sp-1' } };
const named: PlaylistImportEntryInput = { title: 'Unfinished Sympathy', artists: ['Massive Attack'], durationMs: 308_000 };

describe('PlaylistImportPlanner.plan', () => {
    it('sorts each record into matched, toAdd or toLookUp, in the order the source gave them', async () => {
        const { planner } = build({ byIdentity: { Teardrop: 'track-1' } });

        const { plan, rows } = await planner.plan(source([held, copy, named]));

        expect(plan.entries.map(entry => [entry.position, entry.outcome])).toEqual([
            [0, 'matched'],
            [1, 'toAdd'],
            [2, 'toLookUp'],
        ]);
        expect(plan).toMatchObject({ name: 'Late night', matched: 1, toAdd: 1, toLookUp: 1, skipped: 0 });
        expect(plan.entries[0]!.trackId).toBe('track-1');
        expect(rows).toEqual([
            { trackId: 'track-1' },
            { snapshot: { title: 'Roads', artists: ['Portishead'] }, origin: { pluginId: 'deadair.spotify', externalId: 'sp-1' } },
            { snapshot: { title: 'Unfinished Sympathy', artists: ['Massive Attack'], durationMs: 308_000 } },
        ]);
    });

    it('asks about the whole list at once, naming the provider copy where the source does', async () => {
        const { planner, resolver } = build({ bindings: { 'deadair.spotify:sp-1': 'track-9' } });

        const { plan } = await planner.plan(source([copy, named]));

        expect(plan.entries.map(entry => entry.trackId)).toEqual(['track-9', undefined]);
        expect(resolver.findTracks).toHaveBeenCalledTimes(1);
        expect(resolver.findTracks).toHaveBeenCalledWith([
            { identity: { title: 'Roads', artists: ['Portishead'] }, origin: copy.origin },
            { identity: { title: 'Unfinished Sympathy', artists: ['Massive Attack'], durationMs: 308_000 } },
        ]);
    });

    it('keeps the name the operator chose over the one the source gives', async () => {
        const { planner } = build();

        const { plan } = await planner.plan(source([held]), { name: 'Mine now' });

        expect(plan.name).toBe('Mine now');
    });

    it('cuts a source past the ceiling rather than refusing it, and says so', async () => {
        const { planner } = build();
        const many = Array.from({ length: MAX_IMPORT_ENTRIES + 5 }, (_, n) => ({ title: `Record ${n}`, artists: ['Somebody'] }));

        const { plan, rows } = await planner.plan(source(many));

        expect(rows).toHaveLength(MAX_IMPORT_ENTRIES);
        expect(plan.notices).toEqual([expect.stringContaining(`first ${MAX_IMPORT_ENTRIES}`)]);
    });

    it('takes every record in its place, with no notice, when asked for the source whole', async () => {
        const { planner } = build({ byIdentity: { 'Record 0': 'first', 'Record 6999': 'last' } });
        const many = Array.from({ length: 7_000 }, (_, n) => ({ title: `Record ${n}`, artists: ['Somebody'] }));

        const { plan, rows } = await planner.plan(source(many), { whole: true });

        expect(plan.notices).toEqual([]);
        expect(plan).toMatchObject({ matched: 2, toLookUp: 6_998 });
        expect(plan.entries.map(entry => entry.position)).toEqual(many.map((_, position) => position));
        expect(rows[0]).toEqual({ trackId: 'first' });
        expect(rows[4_321]).toEqual({ snapshot: { title: 'Record 4321', artists: ['Somebody'] } });
        expect(rows[6_999]).toEqual({ trackId: 'last' });
    });

    it('gives the event loop a turn while it works through a long source', async () => {
        const { planner } = build();
        const many = Array.from({ length: 12_000 }, (_, n) => ({ title: `Record ${n}`, artists: ['Somebody'] }));
        let turns = 0;
        const count = () => {
            turns++;
            waiting = setImmediate(count);
        };
        let waiting = setImmediate(count);

        await planner.plan(source(many), { whole: true });
        clearImmediate(waiting);

        expect(turns).toBeGreaterThanOrEqual(2);
    });

    it('says when a source names nothing at all', async () => {
        const { planner } = build();

        const { plan } = await planner.plan(source([], { skipped: 3 }));

        expect(plan).toMatchObject({ matched: 0, toAdd: 0, toLookUp: 0, skipped: 3 });
        expect(plan.notices).toEqual([expect.stringContaining('empty')]);
    });

    it('carries the source notices through', async () => {
        const { planner } = build();

        const { plan } = await planner.plan(source([held], { notices: ['two lines were not records'] }));

        expect(plan.notices).toEqual(['two lines were not records']);
    });
});
