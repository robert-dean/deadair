// The walk from one artist to records by the artists who sound like them. Two callers share it:
// the similar binding, seeding from what aired, and a playlist mixing in its neighbours, seeding from
// its own records. So what is asserted here is only what is true whatever the seed was.

import { describe, expect, it, vi } from 'vitest';
import type { ArtistTrack, SimilarArtist } from '@deadair/plugin-sdk';

import { SimilarPicker, type NeighbourWalk } from '../../../src/modules/director/similar.picker.js';
import type { SimilarityService } from '../../../src/modules/similarity/similarity.service.js';
import { artistKey, songKey } from '../../../src/modules/director/rotation.keys.js';
import type { TrackPick } from '../../../src/modules/director/set.generator.js';
import { namedRecordKey, type CandidatesRepository, type NamedMatch } from '../../../src/modules/director/candidates.repository.js';

interface Options {
    /** Records like one record. Absent is a plugin that answers about artists only. */
    like?: ArtistTrack[];
    similar?: SimilarArtist[];
    /** Records per neighbour, by neighbour name. A neighbour missing here names one record of its own. */
    tracks?: Record<string, ArtistTrack[]>;
    /** The catalog's year for a record, by `artist: title`. Absent is no catalog handed over at all. */
    catalogYears?: Record<string, number | undefined>;
}

function build(options: Options = {}) {
    const similarTo = vi.fn(async (_ref: { name: string }, _limit: number): Promise<SimilarArtist[]> => options.similar ?? [{ name: 'Tricky' }]);
    const topTracks = vi.fn(
        async (ref: { name: string }, _limit: number): Promise<ArtistTrack[]> =>
            options.tracks?.[ref.name] ?? [{ title: `${ref.name} Song`, artist: ref.name }],
    );
    const similarTracks = vi.fn(async (_ref: { artist: string; title: string }, _limit: number) => options.like ?? []);
    const similarity = {
        similarTo,
        topTracks,
        similarTracks,
        canNameSimilarTracks: () => options.like !== undefined,
    } as unknown as SimilarityService;
    const findManyByName = vi.fn(async (records: readonly { title: string; artist: string }[]) => {
        const found = new Map<string, NamedMatch>();
        for (const record of records) {
            const label = `${record.artist}: ${record.title}`;
            if (!(label in (options.catalogYears ?? {}))) continue;
            const year = options.catalogYears![label];
            found.set(namedRecordKey(record.title, record.artist), {
                trackId: label,
                title: record.title,
                artist: record.artist,
                ...(year === undefined ? {} : { year }),
            });
        }
        return found;
    });
    const catalog = options.catalogYears === undefined ? undefined : ({ findManyByName } as unknown as CandidatesRepository);
    return { picker: new SimilarPicker(similarity, catalog), similarTo, topTracks, similarTracks, findManyByName };
}

const walk = (overrides: Partial<NeighbourWalk> = {}): NeighbourWalk => ({
    takenSongs: new Set<string>(),
    takenArtists: new Set<string>(),
    freshness: () => 1,
    ...overrides,
});

describe('SimilarPicker.pickFromNeighbours', () => {
    it('names one record per neighbour, best neighbour first, up to what was asked for', async () => {
        const { picker } = build({ similar: [{ name: 'Tricky' }, { name: 'Morcheeba' }, { name: 'Lamb' }] });

        const picks = await picker.pickFromNeighbours('Portishead', 2, walk());

        expect(picks).toEqual([
            { title: 'Tricky Song', artist: 'Tricky' },
            { title: 'Morcheeba Song', artist: 'Morcheeba' },
        ]);
    });

    it('stops asking upstream once it has what it wanted', async () => {
        const { picker, topTracks } = build({ similar: [{ name: 'Tricky' }, { name: 'Morcheeba' }, { name: 'Lamb' }] });

        await picker.pickFromNeighbours('Portishead', 1, walk());

        expect(topTracks).toHaveBeenCalledOnce();
    });

    it('asks nothing at all when it wants nothing', async () => {
        const { picker, similarTo } = build();

        expect(await picker.pickFromNeighbours('Portishead', 0, walk())).toEqual([]);
        expect(similarTo).not.toHaveBeenCalled();
    });

    it('carries what it took across seeds, so a second seed does not name the same neighbour again', async () => {
        // Both seeds have Tricky as their best neighbour. One walk shared between them is the
        // whole reason `NeighbourWalk` is mutated rather than returned.
        const { picker } = build({ similar: [{ name: 'Tricky' }, { name: 'Lamb' }] });
        const shared = walk();

        const first = await picker.pickFromNeighbours('Portishead', 1, shared);
        const second = await picker.pickFromNeighbours('Massive Attack', 1, shared);

        expect(first.map(pick => pick.artist)).toEqual(['Tricky']);
        expect(second.map(pick => pick.artist)).toEqual(['Lamb']);
        expect(shared.takenArtists.has(artistKey(['Tricky']))).toBe(true);
        expect(shared.takenSongs.has(songKey('Tricky Song', ['Tricky']))).toBe(true);
    });

    it('passes over a neighbour the caller has already given a record', async () => {
        const { picker, topTracks } = build({ similar: [{ name: 'Tricky' }, { name: 'Lamb' }] });

        const picks = await picker.pickFromNeighbours('Portishead', 1, walk({ takenArtists: new Set([artistKey(['Tricky'])]) }));

        expect(picks.map(pick => pick.artist)).toEqual(['Lamb']);
        expect(topTracks).toHaveBeenCalledOnce();
    });

    it('skips a song already taken and takes the next the source ranked', async () => {
        const { picker } = build({
            tracks: {
                Tricky: [
                    { title: 'Overcome', artist: 'Tricky' },
                    { title: 'Aftermath', artist: 'Tricky' },
                ],
            },
        });

        const picks = await picker.pickFromNeighbours('Portishead', 1, walk({ takenSongs: new Set([songKey('Overcome', ['Tricky'])]) }));

        expect(picks).toEqual([{ title: 'Aftermath', artist: 'Tricky' }]);
    });

    it("takes the freshest of a neighbour's records, ties going to the source's own order", async () => {
        const tracks = {
            Tricky: [
                { title: 'Karmacoma', artist: 'Tricky' },
                { title: 'Aftermath', artist: 'Tricky' },
                { title: 'Overcome', artist: 'Tricky' },
            ],
        };
        const stale = new Set([songKey('Karmacoma', ['Tricky'])]);

        const { picker } = build({ tracks });
        const leaned = await picker.pickFromNeighbours('Portishead', 1, walk({ freshness: song => (stale.has(song) ? 0.1 : 1) }));
        const level = await build({ tracks }).picker.pickFromNeighbours('Portishead', 1, walk());

        expect(leaned).toEqual([{ title: 'Aftermath', artist: 'Tricky' }]);
        expect(level).toEqual([{ title: 'Karmacoma', artist: 'Tricky' }]);
    });

    it('names only what falls inside the period, keeping a record with no year', async () => {
        const { picker } = build({
            similar: [{ name: 'Tricky' }, { name: 'Lamb' }],
            tracks: {
                Tricky: [{ title: 'Late', artist: 'Tricky', year: 1998 }],
                Lamb: [{ title: 'Undated', artist: 'Lamb' }],
            },
        });

        const picks = await picker.pickFromNeighbours('Portishead', 2, walk({ era: { from: 1970, to: 1979 } }));

        expect(picks).toEqual([{ title: 'Undated', artist: 'Lamb' }]);
    });

    it("appends to the caller's list as it goes, so a throw part way keeps what was found", async () => {
        const { picker, topTracks } = build({ similar: [{ name: 'Tricky' }, { name: 'Lamb' }] });
        topTracks.mockResolvedValueOnce([{ title: 'Overcome', artist: 'Tricky' }]).mockRejectedValueOnce(new Error('upstream went away'));
        const into: TrackPick[] = [];

        await expect(picker.pickFromNeighbours('Portishead', 2, walk(), into)).rejects.toThrow('upstream went away');
        expect(into).toEqual([{ title: 'Overcome', artist: 'Tricky' }]);
    });
});

describe('SimilarPicker.pickLike', () => {
    const teardrop = { title: 'Teardrop', artist: 'Massive Attack' };

    it('asks about the record itself first, and takes the freshest by an artist not yet given one', async () => {
        const stale = new Set([songKey('Overcome', ['Tricky'])]);
        const { picker, similarTracks, similarTo } = build({
            like: [
                { title: 'Angel', artist: 'Massive Attack' },
                { title: 'Overcome', artist: 'Tricky' },
                { title: 'Glory Box', artist: 'Portishead' },
            ],
        });

        const picks = await picker.pickLike(
            teardrop,
            walk({ takenArtists: new Set([artistKey(['Massive Attack'])]), freshness: song => (stale.has(song) ? 0.1 : 1) }),
        );

        expect(similarTracks).toHaveBeenCalledWith({ artist: 'Massive Attack', title: 'Teardrop' }, expect.any(Number));
        expect(picks).toEqual([{ title: 'Glory Box', artist: 'Portishead' }]);
        expect(similarTo).not.toHaveBeenCalled();
    });

    it('walks the artist instead when nothing it offered is usable', async () => {
        const { picker, similarTo } = build({ like: [{ title: 'Late', artist: 'Tricky', year: 1998 }] });

        const picks = await picker.pickLike(teardrop, walk({ era: { from: 1970, to: 1979 } }));

        expect(similarTo).toHaveBeenCalledWith({ name: 'Massive Attack' }, expect.any(Number));
        expect(picks).toEqual([{ title: 'Tricky Song', artist: 'Tricky' }]);
    });

    it('walks the artist without asking when no plugin can answer about a record', async () => {
        const { picker, similarTracks } = build();

        expect(await picker.pickLike(teardrop, walk())).toEqual([{ title: 'Tricky Song', artist: 'Tricky' }]);
        expect(similarTracks).not.toHaveBeenCalled();
    });
});

describe('SimilarPicker.pickSeveralLike', () => {
    const teardrop = { title: 'Teardrop', artist: 'Massive Attack' };

    it('draws a run from one answer about the record, freshest first and one per artist', async () => {
        const stale = new Set([songKey('Overcome', ['Tricky'])]);
        const { picker, similarTracks } = build({
            like: [
                { title: 'Overcome', artist: 'Tricky' },
                { title: 'Glory Box', artist: 'Portishead' },
                { title: 'Sour Times', artist: 'Portishead' },
                { title: 'Roads', artist: 'Portishead' },
            ],
        });

        const picks = await picker.pickSeveralLike(teardrop, 2, walk({ freshness: song => (stale.has(song) ? 0.1 : 1) }));

        expect(similarTracks).toHaveBeenCalledTimes(1);
        expect(picks).toEqual([
            { title: 'Glory Box', artist: 'Portishead' },
            { title: 'Overcome', artist: 'Tricky' },
        ]);
    });

    it("walks the artist's neighbours for whatever the record-level answer could not fill", async () => {
        const { picker, similarTo } = build({
            like: [{ title: 'Glory Box', artist: 'Portishead' }],
            similar: [{ name: 'Tricky' }, { name: 'Morcheeba' }],
        });

        const picks = await picker.pickSeveralLike(teardrop, 3, walk());

        expect(similarTo).toHaveBeenCalledWith({ name: 'Massive Attack' }, expect.any(Number));
        expect(picks).toEqual([
            { title: 'Glory Box', artist: 'Portishead' },
            { title: 'Tricky Song', artist: 'Tricky' },
            { title: 'Morcheeba Song', artist: 'Morcheeba' },
        ]);
    });

    it('asks nothing for a run of none', async () => {
        const { picker, similarTracks, similarTo } = build({ like: [] });

        expect(await picker.pickSeveralLike(teardrop, 0, walk())).toEqual([]);
        expect(similarTracks).not.toHaveBeenCalled();
        expect(similarTo).not.toHaveBeenCalled();
    });
});

// For a caller that already knows which acts it wants: the brief's own, longest off air first.
describe('SimilarPicker.pickFromArtists', () => {
    it('names one record by each artist itself, in the order given, up to what was asked for', async () => {
        const { picker, similarTo } = build();

        const picks = await picker.pickFromArtists(['Kreator', 'Sodom', 'Behemoth'], 2, walk());

        expect(picks).toEqual([
            { title: 'Kreator Song', artist: 'Kreator' },
            { title: 'Sodom Song', artist: 'Sodom' },
        ]);
        expect(similarTo).not.toHaveBeenCalled();
    });

    it('takes the freshest of an artist’s top tracks, and skips an artist the walk already gave a record', async () => {
        const { picker } = build({
            tracks: {
                Kreator: [
                    { title: 'Pleasure to Kill', artist: 'Kreator' },
                    { title: 'Phobia', artist: 'Kreator' },
                ],
            },
        });
        const taken = walk({
            takenArtists: new Set([artistKey(['Sodom'])]),
            freshness: song => (song === songKey('Pleasure to Kill', ['Kreator']) ? 0.1 : 1),
        });

        const picks = await picker.pickFromArtists(['Sodom', 'Kreator'], 5, taken);

        expect(picks).toEqual([{ title: 'Phobia', artist: 'Kreator' }]);
    });

    it('looks past the best known few, to the depth the store holds for a brief’s act', async () => {
        const songs = Array.from({ length: 25 }, (_, index) => ({ title: `Song ${index + 1}`, artist: 'Kreator' }));
        const { picker, topTracks } = build({ tracks: { Kreator: songs } });
        const fresh = songKey('Song 20', ['Kreator']);

        const picks = await picker.pickFromArtists(['Kreator'], 1, walk({ freshness: song => (song === fresh ? 1 : 0.5) }));

        expect(topTracks).toHaveBeenCalledWith({ name: 'Kreator' }, 25);
        expect(picks).toEqual([{ title: 'Song 20', artist: 'Kreator' }]);
    });

    it('leads with the freshest when it draws, and can still reach a playable record once only unplayable ones are fresh', async () => {
        const tracks = {
            Kreator: [
                { title: 'Unfindable', artist: 'Kreator' },
                { title: 'Phobia', artist: 'Kreator' },
                { title: 'Aired', artist: 'Kreator' },
            ],
        };
        const freshness = (song: string): number => (song === songKey('Aired', ['Kreator']) ? 0.5 : 1);
        const pick = async (random: (() => number) | undefined) =>
            (await build({ tracks }).picker.pickFromArtists(['Kreator'], 1, walk({ freshness, ...(random === undefined ? {} : { random }) })))[0]
                ?.title;

        expect(await pick(undefined)).toBe('Unfindable');
        expect(await pick(() => 0)).toBe('Unfindable');
        expect(await pick(() => 0.7)).toBe('Phobia');
        expect(await pick(() => 0.999)).toBe('Aired');
    });

    it('applies the period, and moves on from an artist with nothing in it', async () => {
        const { picker } = build({
            tracks: {
                Mastodon: [{ title: 'Blood and Thunder', artist: 'Mastodon', year: 2004 }],
                Kreator: [{ title: 'Pleasure to Kill', artist: 'Kreator', year: 1986 }],
            },
        });

        const picks = await picker.pickFromArtists(['Mastodon', 'Kreator'], 2, walk({ era: { to: 1999 } }));

        expect(picks).toEqual([{ title: 'Pleasure to Kill', artist: 'Kreator' }]);
    });
});

// Deezer's top tracks carry no year, so every one passed the period as undated and the resolver then
// dropped the ones the catalog dates outside it. Judged here by the catalog's year, the walk names
// something else instead: on 2026-11-11 an '80s refill named twenty-four and kept three.
describe('SimilarPicker dating records by the catalog', () => {
    const EIGHTIES = { from: 1979, to: 1989 };

    it('skips a record the catalog dates outside the period, and names the next', async () => {
        const { picker } = build({
            tracks: {
                'Duran Duran': [
                    { title: 'Ordinary World', artist: 'Duran Duran' },
                    { title: 'Rio', artist: 'Duran Duran' },
                ],
            },
            catalogYears: { 'Duran Duran: Ordinary World': 1993, 'Duran Duran: Rio': 1982 },
        });

        const picks = await picker.pickFromArtists(['Duran Duran'], 1, walk({ era: EIGHTIES }));

        expect(picks).toEqual([{ title: 'Rio', artist: 'Duran Duran' }]);
    });

    it('takes the catalog’s year over the source’s, since the catalog’s is the one the resolver drops by', async () => {
        const { picker } = build({
            tracks: { 'Michael Jackson': [{ title: 'Billie Jean', artist: 'Michael Jackson', year: 1982 }] },
            catalogYears: { 'Michael Jackson: Billie Jean': 2008 },
        });

        expect(await picker.pickFromArtists(['Michael Jackson'], 1, walk({ era: EIGHTIES }))).toEqual([]);
    });

    it('leaves a record the catalog does not hold, or holds undated, to the source’s year', async () => {
        const { picker } = build({
            tracks: {
                Prince: [
                    { title: 'Kiss', artist: 'Prince' },
                    { title: 'Cream', artist: 'Prince', year: 1991 },
                ],
                Madonna: [{ title: 'Holiday', artist: 'Madonna' }],
            },
            catalogYears: { 'Prince: Kiss': undefined },
        });

        const picks = await picker.pickFromArtists(['Prince', 'Madonna'], 2, walk({ era: EIGHTIES }));

        expect(picks).toEqual([
            { title: 'Kiss', artist: 'Prince' },
            { title: 'Holiday', artist: 'Madonna' },
        ]);
    });

    it('does not ask the catalog when the broadcast has no period', async () => {
        const { picker, findManyByName } = build({ catalogYears: {} });

        await picker.pickFromArtists(['Prince'], 1, walk());

        expect(findManyByName).not.toHaveBeenCalled();
    });
});
