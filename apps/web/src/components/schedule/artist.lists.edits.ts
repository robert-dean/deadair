import type { ArtistList, ArtistListInput } from '@deadair/sdk';

/** What the form holds: the artists as one box of text, one per line, because a list is pasted more often than built. */
export interface ArtistListDraft {
    name: string;
    artists: string;
}

export const BLANK_ARTIST_LIST: ArtistListDraft = { name: '', artists: '' };

/** The most artists one list holds, and the most lists one show uses. The station refuses more. */
export const MAX_LIST_ARTISTS = 300;
export const MAX_SHOW_LISTS = 8;

/** A box of lines as names: blank lines dropped, and one written twice kept once whatever its capitals. */
export function artistsOfLines(text: string): string[] {
    const names = new Map<string, string>();
    for (const line of text.split(/\r?\n/)) {
        const name = line.trim();
        if (name !== '' && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
    }
    return [...names.values()];
}

/** A saved list as the form holds it. */
export const draftOfArtistList = (list: ArtistList): ArtistListDraft => ({ name: list.name, artists: list.artists.join('\n') });

/** What the form sends. */
export const inputOfArtistListDraft = (draft: ArtistListDraft): ArtistListInput => ({
    name: draft.name.trim(),
    artists: artistsOfLines(draft.artists),
});

/** Whether the form holds enough to save, and no more than one list may. */
export function canSaveArtistList(draft: ArtistListDraft): boolean {
    const count = artistsOfLines(draft.artists).length;
    return draft.name.trim() !== '' && count > 0 && count <= MAX_LIST_ARTISTS;
}

/** The box with these artists added on lines of their own, after what is there. */
export function withArtists(text: string, names: readonly string[]): string {
    return [text.trimEnd(), ...names].filter(line => line !== '').join('\n');
}

/** Whether an artist is in the box already, whatever the capitals. */
export const isListed = (text: string, name: string): boolean =>
    artistsOfLines(text).some(listed => listed.toLowerCase() === name.trim().toLowerCase());
