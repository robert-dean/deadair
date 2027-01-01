import { httpError } from '@maroonedsoftware/errors';
import { normalizeKey } from '#modules/catalog/catalog.keys.js';

/** A list of artists as the station reads it. */
export interface ArtistList {
    id: string;
    name: string;
    /** In the operator's order, spelled as they wrote them. */
    artists: string[];
}

/** A list as it is written. Its id is the repository's to mint. */
export type ArtistListDraft = Omit<ArtistList, 'id'>;

/**
 * A list as it will be stored, or a 400 saying what is wrong with it.
 *
 * A name twice is kept once, at its first place, and compared as the catalog compares artists, so "TOOL"
 * and "Tool" are one act. Blanks are dropped. Both are what pasting a list leaves behind, and refusing
 * the paste for them would hand the tidying back to the operator. A name with no letter or digit in it
 * ("!!!") has no key to compare by, so it is kept as written and matched on its own text.
 */
export function artistListDraftOf(body: { name: string; artists: readonly string[] }): ArtistListDraft {
    const name = body.name.trim();
    if (name.length === 0) throw httpError(400).withDetails({ message: 'an artist list needs a name' });

    return { name, artists: distinctArtists(body.artists) };
}

/** Each artist once, trimmed, in the order first named, by the catalog's own idea of the same artist. */
export function distinctArtists(names: readonly string[]): string[] {
    const kept = new Map<string, string>();
    for (const raw of names) {
        const artist = raw.trim();
        if (artist.length === 0) continue;
        const key = normalizeKey(artist) || artist;
        if (!kept.has(key)) kept.set(key, artist);
    }
    return [...kept.values()];
}
