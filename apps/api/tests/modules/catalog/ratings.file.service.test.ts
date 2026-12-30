// Opinions travel by name, because a library synced on another install gives every record a new id.
// What these pin is the matching: by the resolver's own keys, every copy of a song, a miss reported
// by name, and only what differs written.

import { describe, expect, it, vi } from 'vitest';

import type { RatingAnnouncer } from '../../../src/modules/catalog/rating.announce.js';
import { NamedRecordsRepository, type KeyedRow } from '../../../src/modules/catalog/named.records.repository.js';
import { normalizeKey as k } from '../../../src/modules/catalog/catalog.keys.js';
import { RatingsFileService } from '../../../src/modules/catalog/ratings.file.service.js';
import type { RatingsFile } from '../../../src/modules/catalog/types/catalog.types.js';
import { recordingDb } from '../../utils/recording.db.js';

function harness(held: { artists?: KeyedRow[]; albums?: KeyedRow[]; tracks?: KeyedRow[] }) {
    const rate = vi.fn(async (_level: string, _ids: readonly string[], _rating: number) => undefined);
    const announce = vi.fn();
    // Every copy of a song somebody rated, the unrated ones with it, as the repository's own read answers.
    const songOf = (row: KeyedRow) => `${row.artistKey}/${row.key}`;
    const ratedSongs = new Set((held.tracks ?? []).filter(row => row.rating !== 0).map(songOf));
    const keys = {
        rate,
        artists: async () => held.artists ?? [],
        albums: async () => held.albums ?? [],
        tracks: async () => held.tracks ?? [],
        ratedArtists: async () => [{ artist: 'Sigur Rós', rating: 1 }],
        ratedAlbums: async () => [{ artist: 'Sigur Rós', name: 'Ágætis byrjun', rating: -1 }],
        ratedTracks: async () =>
            (held.tracks ?? [])
                .filter(row => ratedSongs.has(songOf(row)))
                .map(row => ({ artist: 'Low', name: row.name, rating: row.rating, artistKey: row.artistKey, key: row.key! })),
    };
    const service = new RatingsFileService(keys as unknown as NamedRecordsRepository, { announce } as unknown as RatingAnnouncer);
    return { service, rate, announce };
}

const file = (partial: Partial<RatingsFile>): RatingsFile => ({
    format: 'deadair.ratings',
    version: 1,
    artists: [],
    albums: [],
    tracks: [],
    ...partial,
});

describe('RatingsFileService', () => {
    it('exports each opinion by name, in the words the contract spells them', async () => {
        const { service } = harness({});
        expect(await service.exportFile()).toEqual(
            file({
                artists: [{ artist: 'Sigur Rós', rating: 'liked' }],
                albums: [{ artist: 'Sigur Rós', album: 'Ágætis byrjun', rating: 'disliked' }],
            }),
        );
    });

    it('finds a record by its match keys, so another spelling of the same name lands', async () => {
        const { service, rate } = harness({ artists: [{ id: 'a1', artistKey: k('Sigur Ros'), name: 'Sigur Ros', rating: 0 }] });
        const reading = await service.importFile(file({ artists: [{ artist: 'Sigur Rós', rating: 'liked' }] }));
        expect(rate.mock.calls).toEqual([['artist', ['a1'], 1]]);
        expect(reading.adding).toEqual(['Sigur Rós']);
    });

    it('rates every copy of a song, skips what already agrees, and reports a miss by name', async () => {
        const { service, rate, announce } = harness({
            tracks: [
                { id: 't1', artistKey: k('Low'), key: k('Words'), name: 'Words', rating: 0 },
                { id: 't2', artistKey: k('Low'), key: k('Words'), name: 'Words', rating: -1 },
                { id: 't3', artistKey: k('Low'), key: k('Sunflower'), name: 'Sunflower', rating: -1 },
            ],
        });
        const reading = await service.importFile(
            file({
                tracks: [
                    { artist: 'Low', title: 'Words', rating: 'disliked' },
                    { artist: 'Low', title: 'Sunflower', rating: 'disliked' },
                    { artist: 'Low', title: 'Lullaby', rating: 'liked' },
                ],
            }),
        );
        expect(rate.mock.calls).toEqual([['track', ['t1'], -1]]);
        expect(announce).toHaveBeenCalledWith('track', 't1', 'Words', 'disliked');
        expect(reading.adding).toEqual(['Words by Low']);
        expect(reading.skipped).toEqual(['Sunflower by Low']);
        expect(reading.dropped).toEqual(['Lullaby by Low: not in this library']);
    });

    it('announces the dislikes once for the whole file, and a like not at all', async () => {
        const { service, announce } = harness({
            artists: [{ id: 'a1', artistKey: k('Low'), name: 'Low', rating: 0 }],
            tracks: [
                { id: 't1', artistKey: k('Low'), key: k('Words'), name: 'Words', rating: 0 },
                { id: 't2', artistKey: k('Low'), key: k('Sunflower'), name: 'Sunflower', rating: 0 },
            ],
        });
        await service.importFile(
            file({
                artists: [{ artist: 'Low', rating: 'liked' }],
                tracks: [
                    { artist: 'Low', title: 'Words', rating: 'disliked' },
                    { artist: 'Low', title: 'Sunflower', rating: 'disliked' },
                ],
            }),
        );
        expect(announce).toHaveBeenCalledTimes(1);
        expect(announce).toHaveBeenCalledWith('track', 't1', 'Words', 'disliked');
    });

    it('gives the event loop turns while it works through a big file, so the station stays on air', async () => {
        const { service } = harness({});
        let turns = 0;
        let running = true;
        const count = () => {
            turns++;
            if (running) setImmediate(count);
        };
        setImmediate(count);
        const tracks = Array.from({ length: 20_000 }, (_, index) => ({
            artist: `Artist ${index}`,
            title: `Song ${index}`,
            rating: 'liked' as const,
        }));
        const reading = await service.importFile(file({ tracks }));
        running = false;
        // Three turns while the keys are made and three while the opinions are matched.
        expect(turns).toBeGreaterThanOrEqual(6);
        expect(reading.dropped).toHaveLength(20_000);
        expect(reading.dropped.at(-1)).toBe('Song 19999 by Artist 19999: not in this library');
    });

    it('says an opinion it replaces is a change', async () => {
        const { service } = harness({ albums: [{ id: 'b1', artistKey: k('Low'), key: k('Cest'), name: 'Cest', rating: 1 }] });
        const reading = await service.importFile(file({ albums: [{ artist: 'Low', album: "C'est", rating: 'disliked' }] }));
        expect(reading.changing).toEqual(["C'est (album) by Low"]);
    });

    it('settles a record named twice on its last opinion, and lists each entry under what happened to its record in the end', async () => {
        const { service, rate, announce } = harness({
            tracks: [
                { id: 't1', artistKey: k('Low'), key: k('Words'), name: 'Words', rating: 0 },
                { id: 't2', artistKey: k('Low'), key: k('Sunflower'), name: 'Sunflower', rating: 1 },
                { id: 't3', artistKey: k('Low'), key: k('Lullaby'), name: 'Lullaby', rating: 1 },
            ],
        });
        const reading = await service.importFile(
            file({
                tracks: [
                    { artist: 'Low', title: 'Words', rating: 'disliked' },
                    { artist: 'LOW', title: 'words', rating: 'liked' },
                    { artist: 'Low', title: 'Sunflower', rating: 'disliked' },
                    { artist: 'Low', title: 'Sunflower', rating: 'liked' },
                    { artist: 'Low', title: 'Lullaby', rating: 'liked' },
                    { artist: 'Low', title: 'Lullaby', rating: 'disliked' },
                ],
            }),
        );
        expect(rate.mock.calls).toEqual([
            ['track', ['t1'], 1],
            ['track', ['t3'], -1],
        ]);
        expect(reading.adding).toEqual(['Words by Low', 'words by LOW']);
        expect(reading.changing).toEqual(['Lullaby by Low', 'Lullaby by Low']);
        expect(reading.skipped).toEqual(['Sunflower by Low', 'Sunflower by Low']);
        expect(announce.mock.calls).toEqual([['track', 't3', 'Lullaby', 'disliked']]);
    });

    it('writes and announces nothing when the last word on a record is what the station already held', async () => {
        const { service, rate, announce } = harness({
            tracks: [{ id: 't1', artistKey: k('Low'), key: k('Words'), name: 'Words', rating: 1 }],
        });
        await service.importFile(
            file({
                tracks: [
                    { artist: 'Low', title: 'Words', rating: 'disliked' },
                    { artist: 'Low', title: 'Words', rating: 'liked' },
                ],
            }),
        );
        expect(rate).not.toHaveBeenCalled();
        expect(announce).not.toHaveBeenCalled();
    });

    it.each([
        { copies: 'liked and disliked', ratings: [1, -1] },
        { copies: 'liked and unrated', ratings: [1, 0] },
        { copies: 'unrated and disliked', ratings: [0, -1] },
        { copies: 'all liked', ratings: [1, 1, 1] },
    ])('changes nothing when a station takes its own export back, with copies of one song $copies', async ({ ratings }) => {
        const { service, rate, announce } = harness({
            tracks: [
                ...ratings.map((rating, i) => ({ id: `t${i}`, artistKey: k('Low'), key: k('Words'), name: 'Words', rating })),
                { id: 'other', artistKey: k('Low'), key: k('Sunflower'), name: 'Sunflower', rating: -1 },
            ],
        });
        const reading = await service.importFile(await service.exportFile());
        expect(rate).not.toHaveBeenCalled();
        expect(announce).not.toHaveBeenCalled();
        expect(reading.adding).toEqual([]);
        expect(reading.changing).toEqual([]);
        expect(reading.skipped).toContain('Sunflower by Low');
    });

    it('exports a song once when its copies agree, and leaves it out when they do not', async () => {
        const copy = (id: string, name: string, rating: number) => ({ id, artistKey: k('Low'), key: k(name), name, rating });
        const { service } = harness({
            tracks: [
                copy('t1', 'Lullaby', 1),
                copy('t2', 'Lullaby', 1),
                copy('t3', 'Sunflower', 1),
                copy('t4', 'Sunflower', 0),
                copy('t5', 'Words', -1),
            ],
        });
        expect((await service.exportFile()).tracks).toEqual([
            { artist: 'Low', title: 'Lullaby', rating: 'liked' },
            { artist: 'Low', title: 'Words', rating: 'disliked' },
        ]);
    });

    it('writes thousands of opinions in one call per level and opinion, past what is already held', async () => {
        const count = 2500;
        const { service, rate } = harness({
            tracks: Array.from({ length: count }, (_, i) => ({
                id: `t${i}`,
                artistKey: k('Low'),
                key: k(`Song ${i}`),
                name: `Song ${i}`,
                rating: i < 100 ? 1 : 0,
            })),
        });
        const tracks = Array.from({ length: count }, (_, i) => ({ artist: 'Low', title: `Song ${i}`, rating: 'liked' as const }));
        const reading = await service.importFile(file({ tracks: [...tracks, tracks[2400]!] }));

        expect(rate).toHaveBeenCalledTimes(1);
        expect(rate.mock.calls[0]![1]).toEqual(tracks.slice(100).map((_, i) => `t${i + 100}`));
        expect(reading.skipped).toHaveLength(100);
        expect(reading.adding).toHaveLength(2401);
    });

    it('refuses a version it cannot read', async () => {
        const { service } = harness({});
        await expect(service.importFile({ ...file({}), version: 2 })).rejects.toMatchObject({ statusCode: 400 });
    });
});

describe('NamedRecordsRepository.rate', () => {
    it('splits the rows over statements Postgres can bind, each row once, and never a merged one', async () => {
        const { db, statements } = recordingDb();
        const ids = Array.from({ length: 2500 }, (_, i) => `t${i}`);
        await new NamedRecordsRepository(db).rate('track', [...ids, 't0'], -1);

        expect(statements.map(({ parameters }) => parameters.length)).toEqual([1001, 1001, 501]);
        expect(statements.flatMap(({ parameters }) => parameters.slice(1))).toEqual(ids);
        for (const { sql, parameters } of statements) {
            expect(sql).toMatch(/^update "deadair"."tracks" set "rating" = \$1 where .*"mergedIntoId" is null$/);
            expect(parameters[0]).toBe(-1);
        }
    });
});

describe('NamedRecordsRepository.ratedTracks', () => {
    it('reads the unrated copies of a rated song too, with copies of one song side by side', async () => {
        const { db, statements } = recordingDb();
        await new NamedRecordsRepository(db).ratedTracks();

        const { sql } = statements[0]!;
        expect(sql).toMatch(/exists \(select .* from "deadair"."tracks" as "rated" where .*"rated"."titleKey" = .*"rated"."rating" != \$1/);
        expect(sql.match(/"rating" !=/g)).toHaveLength(1);
        expect(sql).toMatch(/order by "deadair"."artists"."artistKey", "deadair"."tracks"."titleKey", "deadair"."tracks"."id"$/);
    });
});
