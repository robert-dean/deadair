import { Injectable } from 'injectkit';
import { ArtistsRepository, type KnownArtist } from '#modules/catalog/artists.repository.js';
import { normalizeKey } from '#modules/catalog/catalog.keys.js';
import { FILL_NEIGHBOURS } from '#modules/similarity/similarity.fill.js';
import { SimilarityService, type Neighbour } from '#modules/similarity/similarity.service.js';
import { SimilarityStoreRepository } from '#modules/similarity/similarity.store.repository.js';
import { distinctArtists } from './artist.list.rules.js';
import type { ArtistListSuggestion, ArtistListSuggestions } from './types/artist.lists.types.js';

/** How many artists one answer suggests. A screenful to choose from, and the list grows by asking again. */
export const MAX_SUGGESTIONS = 40;

/** How long the sources are asked for before the answer is made from what there is. No ask starts after it. */
export const ASKING_MS = 10_000;

/** How many artists are asked about at once. */
const ASKED_AT_ONCE = 4;

/** An answer this old still counts as asked: who resembles whom moves over years, and a suggestion is checked by a person. */
const ASKED_WITHIN_MS = 365 * 24 * 60 * 60 * 1000;

/**
 * Who else belongs on a list, from who is on it already.
 *
 * It suggests and never adds. Every name a list gains brings neighbours of its own, so a list that grew by
 * itself would drift from the style it was made for, and somebody choosing is what stops that.
 *
 * Read from what the similarity sources have already said, which for a library artist is usually there
 * (`SimilarityFill`), and the sources are asked only about artists nobody has asked about. That is bounded
 * by time rather than by count, and what each ask learns is kept, so asking again carries on from there.
 */
@Injectable()
export class ArtistListSuggester {
    constructor(
        private readonly similarity: SimilarityService,
        private readonly store: SimilarityStoreRepository,
        private readonly artists: ArtistsRepository,
    ) {}

    /** `POST /artist-lists/suggestions`. Changes no list: the names come from the form, saved or not. */
    async suggest(body: { artists: readonly string[] }): Promise<ArtistListSuggestions> {
        const listed = new Map(
            distinctArtists(body.artists)
                .map(name => [normalizeKey(name), name] as const)
                .filter(([key]) => key !== ''),
        );
        const { answered, unasked } = await this.askAbout(listed);

        const neighbours = new Map<string, readonly string[]>(answered);
        for (const [key, found] of await this.store.neighboursFor([...listed.keys()])) {
            neighbours.set(
                key,
                found.map(neighbour => neighbour.name),
            );
        }

        const known = await this.artists.byNames([...listed.values(), ...[...neighbours.values()].flat()]);
        return { suggestions: suggestionsFrom(listed, neighbours, known), unasked, canAsk: this.similarity.hasSimilarity() };
    }

    /**
     * Asks about everybody listed whom nobody has asked about, until the time is up, and says how many are
     * still without an answer: the ones there was no time for, and the ones no source could be reached about.
     */
    private async askAbout(listed: ReadonlyMap<string, string>): Promise<{ answered: Map<string, string[]>; unasked: number }> {
        const asked = await this.store.askedWithin('artists', [...listed.keys()], ASKED_WITHIN_MS, FILL_NEIGHBOURS);
        const owed = [...listed].filter(([key]) => !asked.has(key));
        // Kept beside the store, which may have failed to save one.
        const answered = new Map<string, string[]>();
        if (owed.length === 0 || !this.similarity.hasSimilarity()) return { answered, unasked: owed.length };

        const waiting = [...owed];
        const until = Date.now() + ASKING_MS;
        const worker = async (): Promise<void> => {
            while (Date.now() < until) {
                const next = waiting.shift();
                if (next === undefined) return;
                const [key, name] = next;
                const found: Neighbour[] = await this.similarity.similarTo({ name }, FILL_NEIGHBOURS);
                if (found.length > 0)
                    answered.set(
                        key,
                        found.map(neighbour => neighbour.name),
                    );
            }
        };
        // Waited for rather than abandoned at the deadline: an ask writes what it learned on this request's transaction.
        await Promise.all(Array.from({ length: ASKED_AT_ONCE }, worker));

        const now = await this.store.askedWithin(
            'artists',
            owed.map(([key]) => key),
            ASKED_WITHIN_MS,
            FILL_NEIGHBOURS,
        );
        return { answered, unasked: owed.filter(([key]) => !now.has(key) && !answered.has(key)).length };
    }
}

/**
 * The neighbours of everybody listed, as suggestions: whoever the most of them lead to first, and among
 * equals whoever they name sooner.
 *
 * Counted rather than scored, since two sources' scores share no scale. An artist already on the list, or
 * one the operator disliked or suspended, is not suggested, under whichever of their names a source used.
 */
export function suggestionsFrom(
    listed: ReadonlyMap<string, string>,
    neighbours: ReadonlyMap<string, readonly string[]>,
    known: ReadonlyMap<string, KnownArtist>,
): ArtistListSuggestion[] {
    const identity = (key: string): string => known.get(key)?.artistKey ?? key;
    const onList = new Set([...listed.keys()].map(identity));
    const found = new Map<string, ArtistListSuggestion & { places: number }>();

    for (const [key, name] of listed) {
        const counted = new Set<string>();
        (neighbours.get(key) ?? []).forEach((neighbour, place) => {
            const neighbourKey = normalizeKey(neighbour);
            const held = known.get(neighbourKey);
            const id = identity(neighbourKey);
            if (id === '' || onList.has(id) || held?.barred === true || counted.has(id)) return;
            counted.add(id);

            const suggestion = found.get(id) ?? { name: held?.name ?? neighbour, held: held?.held === true, like: [], places: 0 };
            suggestion.like.push(name);
            suggestion.places += place;
            found.set(id, suggestion);
        });
    }

    return [...found.values()]
        .sort(
            (left, right) =>
                right.like.length - left.like.length ||
                left.places / left.like.length - right.places / right.like.length ||
                left.name.localeCompare(right.name),
        )
        .slice(0, MAX_SUGGESTIONS)
        .map(({ places: _places, ...suggestion }) => suggestion);
}
