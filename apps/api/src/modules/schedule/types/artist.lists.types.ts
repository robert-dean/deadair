import { z } from 'zod';

/**
 * A schedule slot that plays from an artist list
 * generated from [ArtistListShow](../../../../data/contracts/schedule/artist.lists.types.ck)
 */
export const ArtistListShow = z.strictObject({
    id: z.string().describe("The slot's id"),
    label: z.string().describe('What the show is called. Empty for one nobody named'),
});
export type ArtistListShow = z.infer<typeof ArtistListShow>;

/**
 * The artist lists as one file, as a station backup carries them. Which shows use each one is in the schedule's own file, by name
 * generated from [ArtistListPack](../../../../data/contracts/schedule/artist.lists.types.ck)
 */
export const ArtistListPack = z.strictObject({
    format: z.literal('deadair.artist-lists').describe('Says the file holds artist lists'),
    version: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1))
        .describe("The version of the document's shape. This station reads version 1"),
    name: z.string().min(1).max(100).describe('What the file is, as whoever made it would describe it'),
    lists: z
        .array(z.record(z.string(), z.unknown()))
        .max(1000)
        .describe('Each with a `name` and its `artists`. One that cannot be read is left out and reported, and the rest are taken'),
});
export type ArtistListPack = z.infer<typeof ArtistListPack>;

/**
 * Who to suggest artists like
 * generated from [ArtistListSuggestionsInput](../../../../data/contracts/schedule/artist.lists.types.ck)
 */
export const ArtistListSuggestionsInput = z.strictObject({
    artists: z.array(z.string().min(1).max(200)).min(1).max(300).describe('Who is on the list so far, saved or not'),
});
export type ArtistListSuggestionsInput = z.infer<typeof ArtistListSuggestionsInput>;

/**
 * An artist who sounds like some of the ones given
 * generated from [ArtistListSuggestion](../../../../data/contracts/schedule/artist.lists.types.ck)
 */
export const ArtistListSuggestion = z.strictObject({
    name: z.string(),
    held: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .describe('Whether the library holds a record by them. One it does not plays only while the station may play records it does not own yet'),
    like: z.array(z.string()).describe('Which of the artists given led to them'),
});
export type ArtistListSuggestion = z.infer<typeof ArtistListSuggestion>;

/**
 * A named list of artists a show can play from, beside its brief or in place of one. Shared: one list can be used by any number of shows, and a change to it reaches them all
 * generated from [ArtistList](../../../../data/contracts/schedule/artist.lists.types.ck)
 */
export const ArtistList = z.strictObject({
    id: z.uuid(),
    name: z
        .string()
        .min(1)
        .max(120)
        .describe('What the list is called, such as `Thrash`. For the operator, and never said on air. No two lists share a name'),
    artists: z
        .array(z.string().min(1).max(200))
        .max(300)
        .describe('Who is on it, in the order they should be listed. A name given twice is kept once, whatever its capitals or accents'),
    shows: z.array(ArtistListShow).describe('The schedule slots that play from it, by when they start'),
    notHeld: z
        .array(z.string())
        .describe(
            'Which of them the library holds no record by. Their records come from the music providers, so one the providers do not know either never airs',
        ),
});
export type ArtistList = z.infer<typeof ArtistList>;

export const ArtistListInput = z.strictObject({
    name: z
        .string()
        .min(1)
        .max(120)
        .describe('What the list is called, such as `Thrash`. For the operator, and never said on air. No two lists share a name'),
    artists: z
        .array(z.string().min(1).max(200))
        .max(300)
        .describe('Who is on it, in the order they should be listed. A name given twice is kept once, whatever its capitals or accents'),
});
export type ArtistListInput = z.infer<typeof ArtistListInput>;

/**
 * Artists who sound like the ones given. Whoever the most of them lead to comes first. Nobody already given is among them, and nobody the operator disliked or suspended
 * generated from [ArtistListSuggestions](../../../../data/contracts/schedule/artist.lists.types.ck)
 */
export const ArtistListSuggestions = z.strictObject({
    suggestions: z.array(ArtistListSuggestion),
    unasked: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe(
            'How many of the artists given nobody has looked up yet, because there was not time, no similarity source could be reached, or no plugin is on. Asking again carries on with them',
        ),
    canAsk: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .describe('Whether a similarity plugin is on. Without one, suggestions come only from what one said before'),
});
export type ArtistListSuggestions = z.infer<typeof ArtistListSuggestions>;

/**
 * Every artist list on the station, by name
 * generated from [ArtistLists](../../../../data/contracts/schedule/artist.lists.types.ck)
 */
export const ArtistLists = z.strictObject({
    lists: z.array(ArtistList),
});
export type ArtistLists = z.infer<typeof ArtistLists>;

export const ArtistListsInput = z.strictObject({
    lists: z.array(ArtistListInput),
});
export type ArtistListsInput = z.infer<typeof ArtistListsInput>;
