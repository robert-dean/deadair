// Who else belongs on a list: whoever the most of its artists lead to, never somebody already on it or
// somebody the operator ruled out, and the sources asked only about artists nobody has asked about.

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ArtistsRepository, KnownArtist } from '../../../src/modules/catalog/artists.repository.js';
import { normalizeKey } from '../../../src/modules/catalog/catalog.keys.js';
import { ArtistListSuggester, ASKING_MS, MAX_SUGGESTIONS } from '../../../src/modules/schedule/artist.list.suggestions.js';
import type { SimilarityService } from '../../../src/modules/similarity/similarity.service.js';
import type { SimilarityStoreRepository } from '../../../src/modules/similarity/similarity.store.repository.js';

interface Station {
    /** What the store holds, by the artist asked about. */
    stored?: Record<string, string[]>;
    /** What a source would answer about an artist nobody has asked about. */
    sources?: Record<string, string[]>;
    known?: Record<string, Partial<KnownArtist>>;
    /** Artists no source can be reached about. */
    unreachable?: string[];
    /** Artists whose answer the store fails to keep. */
    unsaved?: string[];
    hasPlugin?: boolean;
    onAsk?: () => void;
}

function build({ stored = {}, sources = {}, known = {}, unreachable = [], unsaved = [], hasPlugin = true, onAsk }: Station) {
    const answers = new Map(Object.entries(stored).map(([name, found]) => [normalizeKey(name), found]));
    const similarTo = vi.fn(async ({ name }: { name: string }) => {
        onAsk?.();
        if (unreachable.includes(name)) return [];
        const found = sources[name] ?? [];
        if (!unsaved.includes(name)) answers.set(normalizeKey(name), found);
        return found.map(neighbour => ({ name: neighbour, source: 'x' }));
    });
    const store = {
        askedWithin: async (_kind: string, keys: readonly string[]) => new Set(keys.filter(key => answers.has(key))),
        neighboursFor: async (keys: readonly string[]) =>
            new Map(keys.flatMap(key => (answers.has(key) ? [[key, answers.get(key)!.map(name => ({ name, source: 'x' }))]] : []))),
    };
    const artists = {
        byNames: async () =>
            new Map(
                Object.entries(known).map(([name, artist]) => [
                    normalizeKey(name),
                    { name, artistKey: normalizeKey(name), held: true, barred: false, ...artist },
                ]),
            ),
    };
    const suggester = new ArtistListSuggester(
        { similarTo, hasSimilarity: () => hasPlugin } as unknown as SimilarityService,
        store as unknown as SimilarityStoreRepository,
        artists as unknown as ArtistsRepository,
    );
    return { suggester, similarTo };
}

afterEach(() => {
    vi.useRealTimers();
});

describe('ArtistListSuggester', () => {
    it('puts whoever the most of the list leads to first, then whoever is named sooner, and says who led there', async () => {
        const { suggester, similarTo } = build({
            stored: { Kreator: ['Destruction', 'Exodus', 'Tankard'], Sodom: ['Destruction', 'Exodus'], Slayer: ['Exodus'] },
            known: { Exodus: {} },
        });

        expect(await suggester.suggest({ artists: ['Kreator', 'Sodom', 'Slayer'] })).toEqual({
            suggestions: [
                { name: 'Exodus', held: true, like: ['Kreator', 'Sodom', 'Slayer'] },
                { name: 'Destruction', held: false, like: ['Kreator', 'Sodom'] },
                { name: 'Tankard', held: false, like: ['Kreator'] },
            ],
            unasked: 0,
            canAsk: true,
        });
        expect(similarTo).not.toHaveBeenCalled();
    });

    it('leaves out who is on the list and who the operator ruled out, whatever the spelling or another name', async () => {
        const { suggester } = build({
            stored: { Tool: ['TOOL', 'GOJIRA', 'Burzum', 'The Ozzman', 'Opeth'] },
            known: {
                Burzum: { barred: true },
                // Merged into an artist who is on the list.
                'The Ozzman': { name: 'Ozzy Osbourne', artistKey: normalizeKey('Ozzy Osbourne') },
            },
        });

        const { suggestions } = await suggester.suggest({ artists: ['Tool', 'gojira', 'Ozzy Osbourne'] });
        expect(suggestions.map(suggestion => suggestion.name)).toEqual(['Opeth']);
    });

    it("counts an artist two names of whom one act leads to once, under the library's own spelling", async () => {
        const { suggester } = build({
            stored: { Dio: ['Motorhead', 'Lemmys Motorhead'] },
            known: {
                Motorhead: { name: 'Motörhead', artistKey: 'motorhead' },
                'Lemmys Motorhead': { name: 'Motörhead', artistKey: 'motorhead' },
            },
        });
        expect((await suggester.suggest({ artists: ['Dio'] })).suggestions).toEqual([{ name: 'Motörhead', held: true, like: ['Dio'] }]);
    });

    it('asks the sources only about artists nobody has asked about', async () => {
        const { suggester, similarTo } = build({ stored: { Kreator: ['Exodus'] }, sources: { Sodom: ['Destruction'] } });
        const { suggestions } = await suggester.suggest({ artists: ['Kreator', 'Sodom', 'SODOM'] });

        expect(similarTo.mock.calls.map(([ref]) => ref.name)).toEqual(['Sodom']);
        expect(suggestions.map(suggestion => suggestion.name).sort()).toEqual(['Destruction', 'Exodus']);
    });

    it('stops asking when the time is up and says how many are left, so asking again can carry on', async () => {
        vi.useFakeTimers();
        const artists = Array.from({ length: 10 }, (_, index) => `Act ${index}`);
        const { suggester } = build({ onAsk: () => vi.advanceTimersByTime(ASKING_MS / 2) });

        const first = await suggester.suggest({ artists });
        expect(first.unasked).toBeGreaterThan(0);
        expect(first.unasked).toBeLessThan(10);
        expect((await suggester.suggest({ artists })).unasked).toBeLessThan(first.unasked);
    });

    it('counts an artist no source could be reached about as not looked up, rather than as one nobody sounds like', async () => {
        const { suggester } = build({ unreachable: ['Sodom'], sources: { Kreator: ['Exodus'] } });
        expect(await suggester.suggest({ artists: ['Kreator', 'Sodom'] })).toMatchObject({ suggestions: [{ name: 'Exodus' }], unasked: 1 });
    });

    it('uses an answer the store could not keep', async () => {
        const { suggester } = build({ unsaved: ['Kreator'], sources: { Kreator: ['Exodus'] } });
        expect(await suggester.suggest({ artists: ['Kreator'] })).toMatchObject({ suggestions: [{ name: 'Exodus' }], unasked: 0 });
    });

    it('answers from what was said before when no plugin is on', async () => {
        const { suggester, similarTo } = build({ stored: { Kreator: ['Exodus'] }, hasPlugin: false });
        expect(await suggester.suggest({ artists: ['Kreator', 'Sodom'] })).toMatchObject({
            suggestions: [{ name: 'Exodus' }],
            unasked: 1,
            canAsk: false,
        });
        expect(similarTo).not.toHaveBeenCalled();
    });

    it('stops at a screenful', async () => {
        const { suggester } = build({ stored: { Dio: Array.from({ length: MAX_SUGGESTIONS + 5 }, (_, index) => `Act ${index}`) } });
        expect((await suggester.suggest({ artists: ['Dio'] })).suggestions).toHaveLength(MAX_SUGGESTIONS);
    });
});
