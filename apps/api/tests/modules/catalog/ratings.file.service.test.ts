// Opinions travel by name, because a library synced on another install gives every record a new id.
// What these pin is the matching: by the resolver's own keys, every copy of a song, a miss reported
// by name, and only what differs written.

import { describe, expect, it, vi } from 'vitest';

import type { AlbumsRepository } from '../../../src/modules/catalog/albums.repository.js';
import type { ArtistsRepository } from '../../../src/modules/catalog/artists.repository.js';
import type { RatingAnnouncer } from '../../../src/modules/catalog/rating.announce.js';
import type { KeyedRow, NamedRecordsRepository } from '../../../src/modules/catalog/named.records.repository.js';
import { normalizeKey as k } from '../../../src/modules/catalog/catalog.keys.js';
import { RatingsFileService } from '../../../src/modules/catalog/ratings.file.service.js';
import type { TracksRepository } from '../../../src/modules/catalog/tracks.repository.js';
import type { RatingsFile } from '../../../src/modules/catalog/types/catalog.types.js';

function harness(held: { artists?: KeyedRow[]; albums?: KeyedRow[]; tracks?: KeyedRow[] }) {
    const setArtist = vi.fn(async () => true);
    const setAlbum = vi.fn(async () => true);
    const setTrack = vi.fn(async () => true);
    const announce = vi.fn();
    const keys = {
        artists: async () => held.artists ?? [],
        albums: async () => held.albums ?? [],
        tracks: async () => held.tracks ?? [],
        ratedArtists: async () => [{ artist: 'Sigur Rós', rating: 1 }],
        ratedAlbums: async () => [{ artist: 'Sigur Rós', name: 'Ágætis byrjun', rating: -1 }],
        ratedTracks: async () => [],
    };
    const service = new RatingsFileService(
        keys as unknown as NamedRecordsRepository,
        { setRating: setArtist } as unknown as ArtistsRepository,
        { setRating: setAlbum } as unknown as AlbumsRepository,
        { setRating: setTrack } as unknown as TracksRepository,
        { announce } as unknown as RatingAnnouncer,
    );
    return { service, setArtist, setAlbum, setTrack, announce };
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
        const { service, setArtist } = harness({ artists: [{ id: 'a1', artistKey: k('Sigur Ros'), name: 'Sigur Ros', rating: 0 }] });
        const reading = await service.importFile(file({ artists: [{ artist: 'Sigur Rós', rating: 'liked' }] }));
        expect(setArtist).toHaveBeenCalledWith('a1', 1);
        expect(reading.adding).toEqual(['Sigur Rós']);
    });

    it('rates every copy of a song, skips what already agrees, and reports a miss by name', async () => {
        const { service, setTrack, announce } = harness({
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
        expect(setTrack).toHaveBeenCalledTimes(1);
        expect(setTrack).toHaveBeenCalledWith('t1', -1);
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

    it('says an opinion it replaces is a change', async () => {
        const { service } = harness({ albums: [{ id: 'b1', artistKey: k('Low'), key: k('Cest'), name: 'Cest', rating: 1 }] });
        const reading = await service.importFile(file({ albums: [{ artist: 'Low', album: "C'est", rating: 'disliked' }] }));
        expect(reading.changing).toEqual(["C'est (album) by Low"]);
    });

    it('refuses a version it cannot read', async () => {
        const { service } = harness({});
        await expect(service.importFile({ ...file({}), version: 2 })).rejects.toMatchObject({ statusCode: 400 });
    });
});
