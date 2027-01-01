import { artistListDraftOf, type ArtistList, type ArtistListDraft } from './artist.list.rules.js';
import { ArtistListInput, type ArtistListPack } from './types/artist.lists.types.js';

/** What says, in the file itself, what this is. The contract refuses anything else before this is reached. */
export const ARTIST_LIST_PACK_FORMAT = 'deadair.artist-lists';

/** The version of the document's shape. It moves only when the shape does, never with the station. */
export const ARTIST_LIST_PACK_VERSION = 1;

/** What a file would do to a station that holds what it holds. */
export interface ArtistListPackReading {
    adding: ArtistListDraft[];
    /** The names of the lists the station already has. */
    skipped: string[];
    dropped: { entry: number; words?: string; reason: string }[];
}

/** The artist lists as one file: a name and its artists, and nothing of which shows use it, which the schedule's own file says. */
export function packOfArtistLists(lists: readonly ArtistList[]): ArtistListPack {
    return {
        format: ARTIST_LIST_PACK_FORMAT,
        version: ARTIST_LIST_PACK_VERSION,
        name: 'Artist lists',
        lists: lists.map(({ name, artists }) => ({ name, artists: [...artists] })),
    };
}

/**
 * Reads a file against what the station already has, and writes nothing.
 *
 * One entry at a time, so one bad list costs itself and not the file. A list is the same as one held when
 * the names match whatever their capitals, which is what the table's index calls the same, and the one
 * held is left alone: a match is not consent to change who a show plays. Nothing here needs an off switch,
 * because a list airs nothing until a show uses it.
 */
export function planArtistListPack(pack: ArtistListPack, held: readonly Pick<ArtistList, 'name'>[]): ArtistListPackReading {
    const seen = new Set(held.map(list => artistListNameKey(list.name)));
    const reading: ArtistListPackReading = { adding: [], skipped: [], dropped: [] };

    pack.lists.forEach((entry, index) => {
        const words = typeof entry.name === 'string' ? entry.name.trim().slice(0, 80) : '';
        const drop = (reason: string) => reading.dropped.push({ entry: index + 1, ...(words === '' ? {} : { words }), reason });

        const row = ArtistListInput.safeParse(entry);
        if (!row.success) {
            const issue = row.error.issues[0];
            drop(issue === undefined ? 'it could not be read' : `${issue.path.join('.') || 'the entry'}: ${issue.message}`);
            return;
        }
        if (words === '') {
            drop('it has no name');
            return;
        }

        const draft = artistListDraftOf(row.data);
        const key = artistListNameKey(draft.name);
        if (seen.has(key)) {
            reading.skipped.push(draft.name);
            return;
        }
        seen.add(key);
        reading.adding.push(draft);
    });

    return reading;
}

/** What makes two names one list's: everything but the capitals and the space around it. */
export const artistListNameKey = (name: string): string => name.trim().toLowerCase();
