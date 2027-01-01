// The console's door onto the artist lists: every write answers every list, a pasted list is tidied
// rather than refused, and each list says whose records the library does not hold.

import { describe, expect, it, vi } from 'vitest';

import type { ArtistsRepository, KnownArtist } from '../../../src/modules/catalog/artists.repository.js';
import type { ArtistListRepository } from '../../../src/modules/schedule/artist.list.repository.js';
import { artistListDraftOf, type ArtistList, type ArtistListDraft } from '../../../src/modules/schedule/artist.list.rules.js';
import { ArtistListService } from '../../../src/modules/schedule/artist.list.service.js';

function build(initial: ArtistList[] = [], known: Record<string, Partial<KnownArtist>> = {}) {
    const rows = new Map(initial.map(list => [list.id, list]));
    let next = 0;
    const repository = {
        list: async () => [...rows.values()],
        shows: async () => new Map([['thrash', [{ id: 's1', label: 'Loud' }]]]),
        add: async (draft: ArtistListDraft) => {
            const id = `l${++next}`;
            rows.set(id, { id, ...draft });
            return id;
        },
        change: async (id: string, draft: ArtistListDraft) => {
            if (!rows.has(id)) return false;
            rows.set(id, { id, ...draft });
            return true;
        },
        remove: async (id: string) => rows.delete(id),
    };
    const byNames = vi.fn(
        async () => new Map(Object.entries(known).map(([key, artist]) => [key, { name: key, artistKey: key, held: true, barred: false, ...artist }])),
    );
    return new ArtistListService(repository as unknown as ArtistListRepository, { byNames } as unknown as ArtistsRepository);
}

const thrash: ArtistList = { id: 'thrash', name: 'Thrash', artists: ['Kreator', 'Sodom'] };

describe('artistListDraftOf', () => {
    it('trims, drops blanks, and keeps an artist once whatever the capitals or accents', () => {
        expect(artistListDraftOf({ name: ' Prog ', artists: [' Tool', '', 'TOOL', 'Queensrÿche', 'Queensryche', 'Opeth '] })).toEqual({
            name: 'Prog',
            artists: ['Tool', 'Queensrÿche', 'Opeth'],
        });
    });

    it('keeps a name with no letters in it, and two different ones apart', () => {
        expect(artistListDraftOf({ name: 'Odd', artists: ['!!!', '+/-', '!!!'] }).artists).toEqual(['!!!', '+/-']);
    });

    it('refuses a name that is only spaces', () => {
        expect(() => artistListDraftOf({ name: '  ', artists: [] })).toThrow(expect.objectContaining({ statusCode: 400 }));
    });
});

describe('ArtistListService', () => {
    it('says which shows use a list, and which artists the library holds nothing by, a guest credit alone included', async () => {
        const service = build([{ ...thrash, artists: ['KREATOR', 'Sodom', 'Opeth'] }], { kreator: {}, sodom: { held: false } });

        expect((await service.list()).lists).toEqual([
            {
                id: 'thrash',
                name: 'Thrash',
                artists: ['KREATOR', 'Sodom', 'Opeth'],
                shows: [{ id: 's1', label: 'Loud' }],
                notHeld: ['Sodom', 'Opeth'],
            },
        ]);
    });

    it('answers every list after a write', async () => {
        const answer = await build([thrash]).add({ name: 'Doom', artists: ['Candlemass'] });
        expect(answer.lists.map(list => list.name)).toEqual(['Thrash', 'Doom']);
    });

    it('refuses a name another list has, and lets a list keep its own', async () => {
        const service = build([thrash]);
        await expect(service.add({ name: 'thrash', artists: [] })).rejects.toMatchObject({ statusCode: 409 });
        await expect(service.change('thrash', { name: 'THRASH', artists: [] })).resolves.toMatchObject({ lists: [{ name: 'THRASH' }] });
    });

    it('answers a list that is not there with a 404', async () => {
        const service = build();
        await expect(service.change('gone', { name: 'X', artists: [] })).rejects.toMatchObject({ statusCode: 404 });
        await expect(service.remove('gone')).rejects.toMatchObject({ statusCode: 404 });
    });
});
