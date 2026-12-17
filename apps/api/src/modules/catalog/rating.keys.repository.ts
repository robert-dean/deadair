import { Injectable } from 'injectkit';
import { DataRepository } from '#modules/data/data.repository.js';

/** A rated row, named the way a ratings file names it. */
export interface NamedRating {
    artist: string;
    /** The album's name or the song's title. Absent for an artist. */
    name?: string;
    rating: number;
}

/** A row found by its match keys, with the opinion it holds now. */
export interface KeyedRow {
    id: string;
    artistKey: string;
    /** `name_key` for an album, `title_key` for a song. Absent for an artist. */
    key?: string;
    name: string;
    rating: number;
}

/** How many keys go into one `in` list. */
const CHUNK = 1000;

/**
 * The catalog's opinions by name, for a ratings file.
 *
 * Reads by the resolver's own match keys (`artists.artist_key`, `albums.name_key`,
 * `tracks.title_key`) and nothing else, because those are what decide which row a name IS here: a
 * second matcher could disagree with the one deciding what airs. A merged row is never read, since
 * its opinions belong to the row it was merged into.
 */
@Injectable()
export class RatingKeysRepository extends DataRepository {
    /** Every artist with an opinion. */
    async ratedArtists(): Promise<NamedRating[]> {
        return await this.db
            .selectFrom('deadair.artists')
            .select(['name as artist', 'rating'])
            .where('rating', '!=', 0)
            .where('mergedIntoId', 'is', null)
            .orderBy('artistKey')
            .execute();
    }

    /** Every album with an opinion, with its artist's name. */
    async ratedAlbums(): Promise<NamedRating[]> {
        return await this.db
            .selectFrom('deadair.albums')
            .innerJoin('deadair.artists', 'deadair.artists.id', 'deadair.albums.artistId')
            .select(['deadair.artists.name as artist', 'deadair.albums.name as name', 'deadair.albums.rating as rating'])
            .where('deadair.albums.rating', '!=', 0)
            .where('deadair.albums.mergedIntoId', 'is', null)
            .orderBy('deadair.artists.artistKey')
            .orderBy('deadair.albums.nameKey')
            .execute();
    }

    /** Every song with an opinion, with its artist's name. */
    async ratedTracks(): Promise<NamedRating[]> {
        return await this.db
            .selectFrom('deadair.tracks')
            .innerJoin('deadair.artists', 'deadair.artists.id', 'deadair.tracks.artistId')
            .select(['deadair.artists.name as artist', 'deadair.tracks.title as name', 'deadair.tracks.rating as rating'])
            .where('deadair.tracks.rating', '!=', 0)
            .where('deadair.tracks.mergedIntoId', 'is', null)
            .orderBy('deadair.artists.artistKey')
            .orderBy('deadair.tracks.titleKey')
            .execute();
    }

    /** The artists under these keys. */
    async artists(artistKeys: readonly string[]): Promise<KeyedRow[]> {
        const rows: KeyedRow[] = [];
        for (const chunk of chunks(artistKeys)) {
            rows.push(
                ...(await this.db
                    .selectFrom('deadair.artists')
                    .select(['id', 'artistKey', 'name', 'rating'])
                    .where('artistKey', 'in', chunk)
                    .where('mergedIntoId', 'is', null)
                    .execute()),
            );
        }
        return rows;
    }

    /** Every album by an artist under these keys. */
    async albums(artistKeys: readonly string[]): Promise<KeyedRow[]> {
        const rows: KeyedRow[] = [];
        for (const chunk of chunks(artistKeys)) {
            rows.push(
                ...(await this.db
                    .selectFrom('deadair.albums')
                    .innerJoin('deadair.artists', 'deadair.artists.id', 'deadair.albums.artistId')
                    .select([
                        'deadair.albums.id as id',
                        'deadair.artists.artistKey as artistKey',
                        'deadair.albums.nameKey as key',
                        'deadair.albums.name as name',
                        'deadair.albums.rating as rating',
                    ])
                    .where('deadair.artists.artistKey', 'in', chunk)
                    .where('deadair.albums.mergedIntoId', 'is', null)
                    .execute()),
            );
        }
        return rows;
    }

    /** Every song by an artist under these keys. */
    async tracks(artistKeys: readonly string[]): Promise<KeyedRow[]> {
        const rows: KeyedRow[] = [];
        for (const chunk of chunks(artistKeys)) {
            rows.push(
                ...(await this.db
                    .selectFrom('deadair.tracks')
                    .innerJoin('deadair.artists', 'deadair.artists.id', 'deadair.tracks.artistId')
                    .select([
                        'deadair.tracks.id as id',
                        'deadair.artists.artistKey as artistKey',
                        'deadair.tracks.titleKey as key',
                        'deadair.tracks.title as name',
                        'deadair.tracks.rating as rating',
                    ])
                    .where('deadair.artists.artistKey', 'in', chunk)
                    .where('deadair.tracks.mergedIntoId', 'is', null)
                    .execute()),
            );
        }
        return rows;
    }
}

function* chunks(keys: readonly string[]): Generator<string[]> {
    const unique = [...new Set(keys)];
    for (let start = 0; start < unique.length; start += CHUNK) yield unique.slice(start, start + CHUNK);
}
