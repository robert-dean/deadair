// The list a model chooses from. Pinned: the library's records and what the store holds are gathered
// per artist and deduplicated by song, each artist's freshest first; the resolver's screen decides
// what may be listed; the list spreads one record per artist per turn, acts before neighbours and up
// to each one's turns; and a list too short for the batch, or a read that fails, offers nothing.

import type { AnalysisRepository } from '../../../src/modules/analysis/analysis.repository.js';
import { describe, expect, it, vi } from 'vitest';
import { DateTime } from 'luxon';
import type { Logger } from '@maroonedsoftware/logger';
import type { AppConfig } from '@maroonedsoftware/appconfig';

import { drawFromShortlist, PER_ACT, PER_NEIGHBOUR, Shortlist, SHORTLIST_MAX, type ShortlistEntry } from '../../../src/modules/director/shortlist.js';
import type { BriefReach } from '../../../src/modules/director/brief.acts.js';
import {
    namedRecordKey,
    type CandidateTrack,
    type CandidatesRepository,
    type NamedMatch,
} from '../../../src/modules/director/candidates.repository.js';
import type { PickResolver } from '../../../src/modules/director/pick.resolver.js';
import type { SetInputs } from '../../../src/modules/director/set.generator.js';
import type { SimilarityStoreRepository, StoredRecord } from '../../../src/modules/similarity/similarity.store.repository.js';
import { AiredRecords } from '../../../src/modules/shared/aired.records.js';
import { DEFAULT_RULES } from '../../../src/modules/director/rotation.rules.js';

const stubLogger = (): Logger => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), trace: vi.fn() }) as unknown as Logger;
const config = { get: (_key: string, fallback: unknown) => fallback } as unknown as AppConfig;

const owned = (title: string, artist: string, trackId: string): CandidateTrack => ({ trackId, title, artist, credit: artist, rating: 0 });
const named = (title: string, artist: string): StoredRecord => ({ title, artist, source: 'deadair.lastfm' });

const REACH: BriefReach = {
    acts: [
        { name: 'Mayhem', artistKey: 'mayhem', inLibrary: false },
        { name: 'Slayer', artistKey: 'slayer', inLibrary: true },
    ],
    neighbours: [{ name: 'Watain', artistKey: 'watain', of: 'mayhem' }],
};

interface Options {
    library?: CandidateTrack[];
    stored?: Record<string, StoredRecord[]>;
    /** Titles the screen refuses. */
    refused?: string[];
    aired?: Record<string, number>;
    failing?: boolean;
    /** What the catalog holds for a source's records, by `artist: title`. */
    held?: Record<string, { trackId: string; title: string; artist: string; year?: number }>;
    /** The catalog lookup for a source's records fails. */
    heldFails?: boolean;
    /** Each record's measured energy against the library, by track id. */
    energies?: Record<string, number>;
}

function build(options: Options = {}) {
    const candidates = {
        byArtists: vi.fn(async () => {
            if (options.failing) throw new Error('the database is down');
            return options.library ?? [owned('Raining Blood', 'Slayer', 't1'), owned('South of Heaven', 'Slayer', 't2')];
        }),
        findManyByName: vi.fn(async (records: readonly { title: string; artist: string }[]) => {
            if (options.heldFails) throw new Error('the database is down');
            const found = new Map<string, NamedMatch>();
            for (const record of records) {
                const row = options.held?.[`${record.artist}: ${record.title}`];
                if (row !== undefined) found.set(namedRecordKey(record.title, record.artist), row);
            }
            return found;
        }),
    };
    const store = {
        recordsFor: vi.fn(
            async () =>
                new Map(
                    Object.entries(
                        options.stored ?? {
                            mayhem: [named('Freezing Moon', 'Mayhem'), named('Deathcrush', 'Mayhem')],
                            slayer: [named('Raining Blood', 'Slayer'), named('Angel of Death', 'Slayer')],
                            watain: [named('Malfeitor', 'Watain')],
                        },
                    ),
                ),
        ),
    };
    const screen = vi.fn(async (offered: ShortlistEntry[]) => offered.filter(entry => !(options.refused ?? []).includes(entry.title)));
    const aired = new AiredRecords();
    const now = DateTime.utc();
    aired.remember(new Map(Object.entries(options.aired ?? {}).map(([key, days]) => [key, now.minus({ days, hours: 1 })])), now);

    return {
        shortlist: new Shortlist(
            candidates as unknown as CandidatesRepository,
            store as unknown as SimilarityStoreRepository,
            { screen } as unknown as PickResolver,
            aired,
            config,
            stubLogger(),
            {
                energiesFor: vi.fn(
                    async (ids: readonly string[]) =>
                        new Map(
                            ids.flatMap(id =>
                                options.energies?.[id] === undefined ? [] : [[id, { percentile: options.energies[id]!, from: 'loudness' }] as const],
                            ),
                        ),
                ),
            } as unknown as AnalysisRepository,
        ),
        screen,
        candidates,
    };
}

const inputs = (count: number, overrides: Partial<SetInputs> = {}): SetInputs => ({ count, rules: DEFAULT_RULES, ...overrides });

describe('Shortlist', () => {
    it('spreads one record per artist per turn, acts first, the library before what only a source named', async () => {
        const { shortlist } = build();

        const list = await shortlist.build(inputs(3), REACH, () => 0);

        expect(list?.map(entry => `${entry.artist}: ${entry.title}`)).toEqual([
            'Mayhem: Freezing Moon',
            'Slayer: Raining Blood',
            'Watain: Malfeitor',
            'Mayhem: Deathcrush',
            'Slayer: South of Heaven',
            'Slayer: Angel of Death',
        ]);
        // The library's copy of a song a source also named is the one listed, with its catalog id.
        expect(list?.find(entry => entry.title === 'Raining Blood')?.trackId).toBe('t1');
        expect(list?.find(entry => entry.artist === 'Watain')?.like).toBe('Mayhem');
    });

    it('lists only what the screen lets through, and hands it the refill’s own windows', async () => {
        const { shortlist, screen } = build({ refused: ['Freezing Moon', 'Raining Blood'] });
        const avoidSongKeys = new Set(['ghost:ritual']);

        const list = await shortlist.build(inputs(2, { avoidSongKeys }), REACH);

        expect(list?.map(entry => entry.title)).toEqual(['Deathcrush', 'South of Heaven', 'Malfeitor', 'Angel of Death']);
        expect(screen).toHaveBeenCalledWith(expect.any(Array), DEFAULT_RULES, expect.objectContaining({ want: 2, avoidSongKeys }));
    });

    it('puts an artist’s never-aired records first, then the longest off air', async () => {
        const { shortlist } = build({ aired: { 'slayer:raining blood': 1, 'slayer:south of heaven': 20 } });

        const list = await shortlist.build(inputs(1), { acts: [REACH.acts[1]!], neighbours: [] });

        expect(list?.map(entry => [entry.title, entry.airedDaysAgo])).toEqual([
            ['Angel of Death', undefined],
            ['South of Heaven', 20],
            ['Raining Blood', 1],
        ]);
    });

    it('leads with what never aired, but leaves turns for records the library holds', async () => {
        const source = Array.from({ length: 6 }, (_, index) => named(`New ${index}`, 'Slayer'));
        const { shortlist } = build({ stored: { slayer: source }, aired: { 'slayer:raining blood': 30, 'slayer:south of heaven': 60 } });

        const list = await shortlist.build(inputs(1), { acts: [REACH.acts[1]!], neighbours: [] }, () => 0);

        expect(list?.map(entry => entry.title)).toEqual(['New 0', 'New 1', 'South of Heaven', 'Raining Blood']);
    });

    it('does not lead with the same unheld record every time, since one no provider carries would never leave', async () => {
        const { shortlist } = build({ library: [], stored: { slayer: [named('Unfindable', 'Slayer'), named('Findable', 'Slayer')] } });
        const first = async (random: () => number) =>
            (await shortlist.build(inputs(1), { acts: [REACH.acts[1]!], neighbours: [] }, random))?.[0]?.title;

        expect(await first(() => 0)).toBe('Unfindable');
        expect(await first(() => 0.9)).toBe('Findable');
    });

    it('gives an act and a neighbour their own number of turns, and stops at the most it shows', async () => {
        const many = (artist: string, count: number) => Array.from({ length: count }, (_, index) => named(`${artist} ${index}`, artist));
        const acts = Array.from({ length: 20 }, (_, index) => ({ name: `Act ${index}`, artistKey: `act ${index}`, inLibrary: false }));
        const stored = Object.fromEntries([...acts.map(act => [act.artistKey, many(act.name, 10)]), ['near', many('Near', 10)]]);
        const { shortlist } = build({ library: [], stored });

        const few = await shortlist.build(inputs(1), { acts: acts.slice(0, 1), neighbours: [{ name: 'Near', artistKey: 'near', of: 'act 0' }] });
        const lots = await shortlist.build(inputs(1), { acts, neighbours: [] });

        expect(few?.filter(entry => entry.artist === 'Act 0')).toHaveLength(PER_ACT);
        expect(few?.filter(entry => entry.artist === 'Near')).toHaveLength(PER_NEIGHBOUR);
        expect(lots).toHaveLength(SHORTLIST_MAX);
    });

    it('offers nothing when the list would be shorter than the batch', async () => {
        const { shortlist } = build();

        expect(await shortlist.build(inputs(7), REACH)).toBeUndefined();
    });

    it('offers nothing for a brief that reaches nobody, without reading anything', async () => {
        const { shortlist, candidates } = build();

        expect(await shortlist.build(inputs(1), { acts: [], neighbours: [] })).toBeUndefined();
        expect(candidates.byArtists).not.toHaveBeenCalled();
    });

    it('offers nothing when a read fails, so the model searches as before', async () => {
        const { shortlist } = build({ failing: true });

        expect(await shortlist.build(inputs(1), REACH)).toBeUndefined();
    });
});

describe('Shortlist, for a refill leaning to an energy stage', () => {
    it("marks each listed record with its third of the list, whatever the list's place in the library", async () => {
        // Eight records, four from each act, every one of them low in the library (5 to 12 of 100).
        const library = [
            ...Array.from({ length: 4 }, (_, index) => owned(`Slayer ${index}`, 'Slayer', `s${index}`)),
            ...Array.from({ length: 4 }, (_, index) => owned(`Mayhem ${index}`, 'Mayhem', `m${index}`)),
        ];
        const energies = Object.fromEntries(library.map((track, index) => [track.trackId, 5 + index]));
        const { shortlist } = build({ library, stored: {}, energies });
        const reach: BriefReach = {
            acts: [
                { name: 'Slayer', artistKey: 'slayer', inLibrary: true },
                { name: 'Mayhem', artistKey: 'mayhem', inLibrary: true },
            ],
            neighbours: [],
        };

        const list = await shortlist.build(inputs(2, { energy: 'high' }), reach);
        const third = (trackId: string) => list?.find(entry => entry.trackId === trackId)?.energy;

        expect(list).toHaveLength(8);
        expect(third('s0')).toBe('low');
        expect(third('m3')).toBe('high');
        expect(new Set(list?.map(entry => entry.energy))).toEqual(new Set(['low', 'medium', 'high']));
    });

    it('marks nothing and reads no energy for a refill with no stage', async () => {
        const { shortlist } = build({ energies: { t1: 90, t2: 10 } });

        const list = await shortlist.build(inputs(3), REACH, () => 0);

        expect(list?.some(entry => entry.energy !== undefined)).toBe(false);
    });
});

describe('drawFromShortlist', () => {
    const LIST: ShortlistEntry[] = [
        { title: 'One', artist: 'Slayer', trackId: 't1', airedDaysAgo: 1 },
        { title: 'Two', artist: 'Slayer', trackId: 't2' },
        { title: 'Three', artist: 'Slayer' },
        { title: 'Four', artist: 'Mayhem' },
        { title: 'Five', artist: 'Watain', like: 'Mayhem' },
    ];

    it('draws each record once, carrying the catalog id, and no more by one artist than the cap', () => {
        const drawn = drawFromShortlist(LIST, 5, 2, () => 0);

        expect(drawn).toHaveLength(4);
        expect(drawn.filter(pick => pick.artist === 'Slayer')).toHaveLength(2);
        expect(drawn[0]).toEqual({ title: 'One', artist: 'Slayer', trackId: 't1' });
        expect(new Set(drawn.map(pick => pick.title)).size).toBe(4);
    });

    it("draws a record in the refill's energy stage at twice the weight, and leaves the rest as they were", () => {
        const marked: ShortlistEntry[] = [
            { title: 'Calm', artist: 'A', trackId: 'c', energy: 'low' },
            { title: 'Loud', artist: 'B', trackId: 'l', energy: 'high' },
        ];
        // Weights 1 and 2 under a high stage: anything past a third of the total lands on Loud.
        expect(drawFromShortlist(marked, 1, 0, () => 0.34, 'high')[0]?.title).toBe('Loud');
        expect(drawFromShortlist(marked, 1, 0, () => 0.34)[0]?.title).toBe('Calm');
    });

    it('draws everything with no cap', () => {
        expect(drawFromShortlist(LIST, 10, 0, () => 0.5)).toHaveLength(5);
    });

    it('weighs a record aired lately and a neighbour below a fresh act', () => {
        // Weights: One 0.25 (aired a day ago, floored), Two 1, Three 1, Four 1, Five 0.5. Total 3.75.
        // A draw just under 0.25 of the total lands on One; just past it, on Two.
        expect(drawFromShortlist(LIST, 1, 0, () => 0.24 / 3.75)[0]?.title).toBe('One');
        expect(drawFromShortlist(LIST, 1, 0, () => 0.26 / 3.75)[0]?.title).toBe('Two');
        expect(drawFromShortlist(LIST, 1, 0, () => 3.3 / 3.75)[0]?.title).toBe('Five');
    });
});

// A source names records without a year more often than not, and an undated record passed every
// check before the resolver. When the catalog holds the song under a row the library read left out
// (outside the period, say), the model chose it from the list and the resolver dropped it: on
// 2026-11-11 that was most of an '80s refill.
describe('Shortlist listing what a source named', () => {
    it('lists a record the catalog holds as that catalog row, so the screen judges its year', async () => {
        const { shortlist, screen } = build({
            library: [],
            stored: { mayhem: [named('Freezing Moon', 'Mayhem'), named('Deathcrush', 'Mayhem')] },
            held: { 'Mayhem: Freezing Moon': { trackId: 't9', title: 'Freezing Moon', artist: 'Mayhem', year: 1994 } },
        });

        await shortlist.build(inputs(1), { acts: [REACH.acts[0]!], neighbours: [] });

        const offered = screen.mock.calls[0]![0];
        expect(offered.find(entry => entry.title === 'Freezing Moon')).toEqual(
            expect.objectContaining({ trackId: 't9', title: 'Freezing Moon', artist: 'Mayhem', year: 1994 }),
        );
        // What the catalog does not hold is still offered by name, as before.
        expect(offered.find(entry => entry.title === 'Deathcrush')?.trackId).toBeUndefined();
    });

    it('takes the catalog row’s own strings, since a pick carrying an id is taken on trust as that row', async () => {
        const { shortlist, screen } = build({
            library: [],
            stored: { mayhem: [named('freezing moon', 'MAYHEM')] },
            held: { 'MAYHEM: freezing moon': { trackId: 't9', title: 'Freezing Moon', artist: 'Mayhem' } },
        });

        await shortlist.build(inputs(1), { acts: [REACH.acts[0]!], neighbours: [] });

        expect(screen.mock.calls[0]![0]).toEqual([expect.objectContaining({ trackId: 't9', title: 'Freezing Moon', artist: 'Mayhem' })]);
    });

    it('still lists by name when the catalog cannot be read', async () => {
        const { shortlist } = build({ heldFails: true });

        const list = await shortlist.build(inputs(3), REACH, () => 0);

        expect(list?.map(entry => entry.title)).toContain('Freezing Moon');
    });
});
