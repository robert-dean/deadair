import { setImmediate as nextTurn } from 'node:timers/promises';
import { Injectable } from 'injectkit';
import { httpError } from '@maroonedsoftware/errors';
import { normalizeKey } from './catalog.keys.js';
import { RatingAnnouncer } from './rating.announce.js';
import { NamedRecordsRepository, type KeyedRow, type NamedRating } from './named.records.repository.js';
import { ratingFromColumn, ratingToColumn } from './rating.js';
import type { Rating, RatingsFile } from './types/catalog.types.js';

/** What says, in the file itself, what this is. The contract refuses anything else before this is reached. */
export const RATINGS_FILE_FORMAT = 'deadair.ratings';

/** The version of the document's shape. It moves only when the shape does, never with the station. */
export const RATINGS_FILE_VERSION = 1;

/**
 * How many opinions are worked through before the event loop gets a turn.
 *
 * A file can hold six hundred thousand, over a second of matching on a fast machine, and the process doing it
 * also renews the lease that keeps the station on air (`CONTROL_TTL_S`). Held up past that lease, the
 * record playing would be cut.
 */
const ENTRIES_A_TURN = 5_000;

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

        const artistKeys: string[] = [];
        for (const entries of [file.artists, file.albums, file.tracks]) {
            for await (const entry of inTurns(entries)) artistKeys.push(normalizeKey(entry.artist));
        }
        const [artists, albums, tracks] = await Promise.all([
            this.keys.artists(artistKeys),
            this.keys.albums(artistKeys),
            this.keys.tracks(artistKeys),
        ]);
        const reading: RatingsFileReading = { adding: [], changing: [], skipped: [], dropped: [], notices: [] };

        const held = { artists: await byKeys(artists), albums: await byKeys(albums), tracks: await byKeys(tracks) };
        // The first dislike written, announced once after the loop. The director's veto re-reads the
        // whole running order against every stored rating whatever was named, so one announcement
        // covers the import; one per row would send the director a burst of identical edits, each
        // with its own feed line, for a file that can hold thousands of dislikes.
        let disliked: { level: Planned['level']; id: string; name: string } | undefined;
        // What each row ends up as, written once the whole file is read: a file can hold hundreds of
        // thousands of opinions, and a statement each held the request open for minutes. A record
        // named twice keeps the later opinion, as it would written in turn.
        const writes = { artist: new Map<string, number>(), album: new Map<string, number>(), track: new Map<string, number>() };
        for await (const entry of plannedRatings(file, held)) {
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
                writes[entry.level].set(row.id, column);
                if (entry.rating === 'disliked') disliked ??= { level: entry.level, id: row.id, name: row.name };
            }
        }
        for (const level of ['artist', 'album', 'track'] as const) {
            for (const [column, ids] of byColumn(writes[level])) await this.keys.rate(level, ids, column);
        }
        if (disliked !== undefined) this.announcer.announce(disliked.level, disliked.id, disliked.name, 'disliked');

        return reading;
    }
}

/** Each of these in order, giving the event loop a turn after every {@link ENTRIES_A_TURN}. */
async function* inTurns<T>(items: readonly T[]): AsyncGenerator<T> {
    for (let index = 0; index < items.length; index++) {
        if (index > 0 && index % ENTRIES_A_TURN === 0) await nextTurn();
        yield items[index]!;
    }
}

/** The rows held under each pair of match keys. */
async function byKeys(rows: readonly KeyedRow[]): Promise<Map<string, KeyedRow[]>> {
    const map = new Map<string, KeyedRow[]>();
    for await (const row of inTurns(rows)) {
        const key = pairKey(row.artistKey, row.key);
        const same = map.get(key);
        if (same === undefined) map.set(key, [row]);
        else same.push(row);
    }
    return map;
}

/** Each opinion in a file, artists then albums then songs, with the rows it names here. */
async function* plannedRatings(
    file: RatingsFile,
    held: { artists: Map<string, KeyedRow[]>; albums: Map<string, KeyedRow[]>; tracks: Map<string, KeyedRow[]> },
): AsyncGenerator<Planned> {
    for await (const { artist, rating } of inTurns(file.artists)) {
        yield { level: 'artist', label: artist, rating, rows: held.artists.get(pairKey(normalizeKey(artist))) ?? [] };
    }
    for await (const { artist, album, rating } of inTurns(file.albums)) {
        const rows = held.albums.get(pairKey(normalizeKey(artist), normalizeKey(album))) ?? [];
        yield { level: 'album', label: `${album} (album) by ${artist}`, rating, rows };
    }
    for await (const { artist, title, rating } of inTurns(file.tracks)) {
        const rows = held.tracks.get(pairKey(normalizeKey(artist), normalizeKey(title))) ?? [];
        yield { level: 'track', label: `${title} by ${artist}`, rating, rows };
    }
}

/** The rows to write, gathered under the opinion each is given, so one statement can carry many. */
function byColumn(writes: ReadonlyMap<string, number>): Map<number, string[]> {
    const gathered = new Map<number, string[]>();
    for (const [id, column] of writes) {
        const ids = gathered.get(column);
        if (ids === undefined) gathered.set(column, [id]);
        else ids.push(id);
    }
    return gathered;
}

const pairKey = (artistKey: string, key?: string): string => `${artistKey}\u0000${key ?? ''}`;
