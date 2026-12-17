import { Injectable } from 'injectkit';
import { httpError } from '@maroonedsoftware/errors';
import { AlbumsRepository } from './albums.repository.js';
import { ArtistsRepository } from './artists.repository.js';
import { normalizeKey } from './catalog.keys.js';
import { RatingAnnouncer } from './rating.announce.js';
import { NamedRecordsRepository, type KeyedRow, type NamedRating } from './named.records.repository.js';
import { ratingFromColumn, ratingToColumn } from './rating.js';
import { TracksRepository } from './tracks.repository.js';
import type { Rating, RatingsFile } from './types/catalog.types.js';

/** What says, in the file itself, what this is. The contract refuses anything else before this is reached. */
export const RATINGS_FILE_FORMAT = 'deadair.ratings';

/** The version of the document's shape. It moves only when the shape does, never with the station. */
export const RATINGS_FILE_VERSION = 1;

/** What a ratings file did to this station, by each record's name. */
export interface RatingsFileReading {
    adding: string[];
    changing: string[];
    skipped: string[];
    dropped: string[];
    notices: string[];
}

/** One opinion in a file, matched against what this library holds under its keys. */
interface Planned {
    level: 'artist' | 'album' | 'track';
    label: string;
    rating: Rating;
    rows: KeyedRow[];
}

/**
 * The operator's opinions as a file, and that file back in.
 *
 * The hardest entry in the design's table, because an opinion is three columns on rows that are
 * REGENERABLE: a library synced on another install gives every record a new id, so a rating exported
 * by id lands on nothing, silently. So a file names each record by artist and title, and the import
 * finds it here by the resolver's own match keys, computed by this build's `normalizeKey`. A name that
 * finds nothing is reported by name, never a reason to refuse the file, because a library that does
 * not hold everything another one does is the ordinary case.
 *
 * A dislike written here is announced exactly as one made on the library page is, so the running order
 * loses what it now holds that the file says not to play.
 */
@Injectable()
export class RatingsFileService {
    constructor(
        private readonly keys: NamedRecordsRepository,
        private readonly artists: ArtistsRepository,
        private readonly albums: AlbumsRepository,
        private readonly tracks: TracksRepository,
        private readonly announcer: RatingAnnouncer,
    ) {}

    /** Every opinion this station holds, named rather than numbered. */
    async exportFile(): Promise<RatingsFile> {
        const [artists, albums, tracks] = await Promise.all([this.keys.ratedArtists(), this.keys.ratedAlbums(), this.keys.ratedTracks()]);
        const rating = (row: NamedRating) => ratingFromColumn(row.rating);

        return {
            format: RATINGS_FILE_FORMAT,
            version: RATINGS_FILE_VERSION,
            artists: artists.map(row => ({ artist: row.artist, rating: rating(row) })),
            albums: albums.map(row => ({ artist: row.artist, album: row.name ?? '', rating: rating(row) })),
            tracks: tracks.map(row => ({ artist: row.artist, title: row.name ?? '', rating: rating(row) })),
        };
    }

    /**
     * Writes every opinion the file holds onto the records this library has under its names.
     *
     * The file's opinion replaces this station's where the two differ, which is what a merge means for
     * a column: the file is the operator saying it. A song title matches every copy of that song this
     * library has under that artist, since the key is the same for each.
     */
    async importFile(file: RatingsFile): Promise<RatingsFileReading> {
        if (file.version > RATINGS_FILE_VERSION) {
            throw httpError(400).withDetails({
                message: `this station reads version ${RATINGS_FILE_VERSION} of a ratings file, and this file is version ${file.version}`,
            });
        }

        const artistKeys = [...file.artists, ...file.albums, ...file.tracks].map(entry => normalizeKey(entry.artist));
        const [artists, albums, tracks] = await Promise.all([
            this.keys.artists(artistKeys),
            this.keys.albums(artistKeys),
            this.keys.tracks(artistKeys),
        ]);
        const reading: RatingsFileReading = { adding: [], changing: [], skipped: [], dropped: [], notices: [] };

        const planned = planRatings(file, { artists, albums, tracks });
        // The first dislike written, announced once after the loop. The director's veto re-reads the
        // whole running order against every stored rating whatever was named, so one announcement
        // covers the import; one per row would send the director a burst of identical edits, each
        // with its own feed line, for a file that can hold thousands of dislikes.
        let disliked: { level: Planned['level']; id: string; name: string } | undefined;
        for (const entry of planned) {
            if (entry.rows.length === 0) {
                reading.dropped.push(`${entry.label}: not in this library`);
                continue;
            }

            const column = ratingToColumn(entry.rating);
            const changed = entry.rows.filter(row => row.rating !== column);
            if (changed.length === 0) {
                reading.skipped.push(entry.label);
                continue;
            }
            (changed.every(row => row.rating === 0) ? reading.adding : reading.changing).push(entry.label);

            for (const row of changed) {
                await this.write(entry.level, row.id, column);
                if (entry.rating === 'disliked') disliked ??= { level: entry.level, id: row.id, name: row.name };
            }
        }
        if (disliked !== undefined) this.announcer.announce(disliked.level, disliked.id, disliked.name, 'disliked');

        return reading;
    }

    private async write(level: Planned['level'], id: string, column: number): Promise<void> {
        if (level === 'artist') await this.artists.setRating(id, column);
        else if (level === 'album') await this.albums.setRating(id, column);
        else await this.tracks.setRating(id, column);
    }
}

/**
 * Each opinion in a file with the rows it names here. Exported for its test: the matching is the whole
 * of what can go wrong, and it needs no database to check.
 */
export function planRatings(file: RatingsFile, held: { artists: KeyedRow[]; albums: KeyedRow[]; tracks: KeyedRow[] }): Planned[] {
    const byArtist = (rows: KeyedRow[]) => {
        const map = new Map<string, KeyedRow[]>();
        for (const row of rows) map.set(pairKey(row.artistKey, row.key), [...(map.get(pairKey(row.artistKey, row.key)) ?? []), row]);
        return map;
    };
    const artists = byArtist(held.artists);
    const albums = byArtist(held.albums);
    const tracks = byArtist(held.tracks);

    return [
        ...file.artists.map(entry => ({
            level: 'artist' as const,
            label: entry.artist,
            rating: entry.rating,
            rows: artists.get(pairKey(normalizeKey(entry.artist))) ?? [],
        })),
        ...file.albums.map(entry => ({
            level: 'album' as const,
            label: `${entry.album} (album) by ${entry.artist}`,
            rating: entry.rating,
            rows: albums.get(pairKey(normalizeKey(entry.artist), normalizeKey(entry.album))) ?? [],
        })),
        ...file.tracks.map(entry => ({
            level: 'track' as const,
            label: `${entry.title} by ${entry.artist}`,
            rating: entry.rating,
            rows: tracks.get(pairKey(normalizeKey(entry.artist), normalizeKey(entry.title))) ?? [],
        })),
    ];
}

const pairKey = (artistKey: string, key?: string): string => `${artistKey}\u0000${key ?? ''}`;
