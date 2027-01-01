// One answer to "whose show is this", for every binding that programmes by it.

import { describe, expect, it, vi } from 'vitest';

import type { BriefArtists } from '../../../src/modules/director/brief.artists.js';
import { ShowActs } from '../../../src/modules/director/show.acts.js';

describe('ShowActs', () => {
    it("answers the brief's acts in the order the brief's reader gives, each held by the library", async () => {
        const named = vi.fn(async () => [
            { name: 'Kreator', artistKey: 'kreator' },
            { name: 'Sodom', artistKey: 'sodom' },
        ]);

        expect(await new ShowActs({ named } as unknown as BriefArtists).of({ brief: 'Thrash: Sodom, Kreator' })).toEqual([
            { name: 'Kreator', artistKey: 'kreator', inLibrary: true },
            { name: 'Sodom', artistKey: 'sodom', inLibrary: true },
        ]);
        expect(named).toHaveBeenCalledWith('Thrash: Sodom, Kreator');
    });
});
