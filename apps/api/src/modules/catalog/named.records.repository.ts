import { Injectable } from 'injectkit';
import { DataRepository } from '#modules/data/data.repository.js';

/** A rated row, named the way a ratings file names it. */
export interface NamedRating {
    artist: string;
    /** The album's name or the song's title. Absent for an artist. */
    name?: string;
    rating: number;
}

/** One copy of a song somebody has rated, with the keys that say which copies are the same song. */
export interface NamedCopy extends NamedRating {
    name: string;
    artistKey: string;
    key: string;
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

/** How many keys go into one `in` list. Each is a bind parameter, and Postgres takes 65,535 in a statement. */
const CHUNK = 1000;

/**
 * Records by name rather than by id, for the files a station exports: the operator's opinions, and
 * the record a lexicon entry was noticed on. Another install's library gives every record its own
 * ids, so a name is the only thing about one that travels.
 *
 * Reads by the resolver's own match keys (`artists.artist_key`, `albums.name_key`,
 * `tracks.title_key`) and nothing else, because those are what decide which row a name IS here: a
 * second matcher could disagree with the one deciding what airs. A merged row is never read, since
 * its opinions belong to the row it was merged into.
 */
@Injectable()
export class NamedRecordsRepository extends DataRepository {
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

    /**
     * Every copy of every song with an opinion, with its artist's name. A copy nobody rated is here
     * beside the one somebody did, because a name means all of them and only the caller can say
     * whether they agree. Copies of one song are next to each other.
     */
    async ratedTracks(): Promise<NamedCopy[]> {
        return await this.db
            .selectFrom('deadair.tracks')
            .innerJoin('deadair.artists', 'deadair.artists.id', 'deadair.tracks.artistId')
            .select([
                'deadair.artists.name as artist',
                'deadair.artists.artistKey as artistKey',
                'deadair.tracks.title as name',
                'deadair.tracks.titleKey as key',
                'deadair.tracks.rating as rating',
            ])
            .where('deadair.tracks.mergedIntoId', 'is', null)
            .where(eb =>
                eb.exists(
                    eb
                        .selectFrom('deadair.tracks as rated')
                        .select('rated.id')
                        .whereRef('rated.artistId', '=', 'deadair.tracks.artistId')
                        .whereRef('rated.titleKey', '=', 'deadair.tracks.titleKey')
                        .where('rated.rating', '!=', 0)
                        .where('rated.mergedIntoId', 'is', null),
                ),
            )
            .orderBy('deadair.artists.artistKey')
            .orderBy('deadair.tracks.titleKey')
            .orderBy('deadair.tracks.id')
            .execute();
    }

    /**
     * The names of these records, for a file to carry instead of their ids: an artist's name, or an
     * album's or a song's with its artist's. An id this library does not hold, or holds merged into
     * another, is absent from the answer.
     */
    async namesOf(kind: 'artist' | 'album' | 'track', ids: readonly string[]): Promise<Map<string, { artist: string; name?: string }>> {
        const names = new Map<string, { artist: string; name?: string }>();
        for (const chunk of chunks(ids)) {
            if (kind === 'artist') {
                const rows = await this.db
                    .selectFrom('deadair.artists')
                    .select(['id', 'name'])
                    .where('id', 'in', chunk)
                    .where('mergedIntoId', 'is', null)
                    .execute();
                for (const row of rows) names.set(row.id, { artist: row.name });
            } else if (kind === 'album') {
                const rows = await this.db
                    .selectFrom('deadair.albums')
                    .innerJoin('deadair.artists', 'deadair.artists.id', 'deadair.albums.artistId')
                    .select(['deadair.albums.id as id', 'deadair.artists.name as artist', 'deadair.albums.name as name'])
                    .where('deadair.albums.id', 'in', chunk)
                    .where('deadair.albums.mergedIntoId', 'is', null)
                    .execute();
                for (const row of rows) names.set(row.id, { artist: row.artist, name: row.name });
            } else {
                const rows = await this.db
                    .selectFrom('deadair.tracks')
                    .innerJoin('deadair.artists', 'deadair.artists.id', 'deadair.tracks.artistId')
                    .select(['deadair.tracks.id as id', 'deadair.artists.name as artist', 'deadair.tracks.title as name'])
                    .where('deadair.tracks.id', 'in', chunk)
                    .where('deadair.tracks.mergedIntoId', 'is', null)
                    .execute();
                for (const row of rows) names.set(row.id, { artist: row.artist, name: row.name });
            }
        }
        return names;
    }

    /**
     * Gives every one of these rows the same opinion, a chunk to a statement. A merged row is left
     * alone, for the reason `ArtistsRepository.setRating` gives.
     */
    async rate(level: 'artist' | 'album' | 'track', ids: readonly string[], rating: number): Promise<void> {
        const table = ({ artist: 'deadair.artists', album: 'deadair.albums', track: 'deadair.tracks' } as const)[level];
        for (const chunk of chunks(ids)) {
            await this.db.updateTable(table).set({ rating }).where('id', 'in', chunk).where('mergedIntoId', 'is', null).execute();
        }
    }

    // The three reads below append row by row rather than with `push(...rows)`: a spread passes each
    // row as an argument, and a thousand artists' songs can be more arguments than the stack holds.

    /** The artists under these keys. */
    async artists(artistKeys: readonly string[]): Promise<KeyedRow[]> {
        const rows: KeyedRow[] = [];
        for (const chunk of chunks(artistKeys)) {
            const found = await this.db
                .selectFrom('deadair.artists')
                .select(['id', 'artistKey', 'name', 'rating'])
                .where('artistKey', 'in', chunk)
                .where('mergedIntoId', 'is', null)
                .execute();
            for (const row of found) rows.push(row);
        }
        return rows;
    }

    /** Every album by an artist under these keys. */
    async albums(artistKeys: readonly string[]): Promise<KeyedRow[]> {
        const rows: KeyedRow[] = [];
        for (const chunk of chunks(artistKeys)) {
            const found = await this.db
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
                .execute();
            for (const row of found) rows.push(row);
        }
        return rows;
    }

    /** Every song by an artist under these keys. */
    async tracks(artistKeys: readonly string[]): Promise<KeyedRow[]> {
        const rows: KeyedRow[] = [];
        for (const chunk of chunks(artistKeys)) {
            const found = await this.db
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
                .execute();
            for (const row of found) rows.push(row);
        }
        return rows;
    }
}

function* chunks(keys: readonly string[]): Generator<string[]> {
    const unique = [...new Set(keys)];
    for (let start = 0; start < unique.length; start += CHUNK) yield unique.slice(start, start + CHUNK);
}
