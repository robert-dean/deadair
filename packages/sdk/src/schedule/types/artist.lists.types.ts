/**
 * A schedule slot that plays from an artist list
 * generated from [ArtistListShow](../../../../../apps/api/data/contracts/schedule/artist.lists.types.ck)
 */
export interface ArtistListShow {
    /** The slot's id */
    id: string;
    /** What the show is called. Empty for one nobody named */
    label: string;
}

/**
 * The artist lists as one file, as a station backup carries them. Which shows use each one is in the schedule's own file, by name
 * generated from [ArtistListPack](../../../../../apps/api/data/contracts/schedule/artist.lists.types.ck)
 */
export interface ArtistListPack {
    /** Says the file holds artist lists */
    format: 'deadair.artist-lists';
    /** The version of the document's shape. This station reads version 1 */
    version: number;
    /** What the file is, as whoever made it would describe it */
    name: string;
    /** Each with a `name` and its `artists`. One that cannot be read is left out and reported, and the rest are taken */
    lists: Record<string, unknown>[];
}

/**
 * Who to suggest artists like
 * generated from [ArtistListSuggestionsInput](../../../../../apps/api/data/contracts/schedule/artist.lists.types.ck)
 */
export interface ArtistListSuggestionsInput {
    /** Who is on the list so far, saved or not */
    artists: string[];
}

/**
 * An artist who sounds like some of the ones given
 * generated from [ArtistListSuggestion](../../../../../apps/api/data/contracts/schedule/artist.lists.types.ck)
 */
export interface ArtistListSuggestion {
    name: string;
    /** Whether the library holds a record by them. One it does not plays only while the station may play records it does not own yet */
    held: boolean;
    /** Which of the artists given led to them */
    like: string[];
}

/**
 * A named list of artists a show can play from, beside its brief or in place of one. Shared: one list can be used by any number of shows, and a change to it reaches them all
 * generated from [ArtistList](../../../../../apps/api/data/contracts/schedule/artist.lists.types.ck)
 */
export interface ArtistList {
    id: string;
    /** What the list is called, such as `Thrash`. For the operator, and never said on air. No two lists share a name */
    name: string;
    /** Who is on it, in the order they should be listed. A name given twice is kept once, whatever its capitals or accents */
    artists: string[];
    /** The schedule slots that play from it, by when they start */
    shows: ArtistListShow[];
    /** Which of them the library holds no record by. Their records come from the music providers, so one the providers do not know either never airs */
    notHeld: string[];
}

export interface ArtistListInput {
    /** What the list is called, such as `Thrash`. For the operator, and never said on air. No two lists share a name */
    name: string;
    /** Who is on it, in the order they should be listed. A name given twice is kept once, whatever its capitals or accents */
    artists: string[];
}

/**
 * Artists who sound like the ones given. Whoever the most of them lead to comes first. Nobody already given is among them, and nobody the operator disliked or suspended
 * generated from [ArtistListSuggestions](../../../../../apps/api/data/contracts/schedule/artist.lists.types.ck)
 */
export interface ArtistListSuggestions {
    suggestions: ArtistListSuggestion[];
    /** How many of the artists given nobody has looked up yet, because there was not time, no similarity source could be reached, or no plugin is on. Asking again carries on with them */
    unasked: number;
    /** Whether a similarity plugin is on. Without one, suggestions come only from what one said before */
    canAsk: boolean;
}

/**
 * Every artist list on the station, by name
 * generated from [ArtistLists](../../../../../apps/api/data/contracts/schedule/artist.lists.types.ck)
 */
export interface ArtistLists {
    lists: ArtistList[];
}

export interface ArtistListsInput {
    lists: ArtistListInput[];
}
