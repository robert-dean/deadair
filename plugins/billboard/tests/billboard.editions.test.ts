import { describe, expect, it, vi } from 'vitest';

import type { ChartEntry } from '@deadair/plugin-sdk';

import { EditionCache, MAX_EDITIONS } from '../src/billboard.editions.js';

const edition = (title: string): ChartEntry[] => [{ rank: 1, title, artist: 'Mara Quill' }];

describe('the edition cache', () => {
    it('reads once and answers from memory until the edition expires', async () => {
        const cache = new EditionCache();
        const read = vi.fn(async () => edition('Lantern Song'));

        await cache.get('hot-100', read, 1_000, 0);
        await cache.get('hot-100', read, 1_000, 999);
        expect(read).toHaveBeenCalledTimes(1);

        await cache.get('hot-100', read, 1_000, 1_000);
        expect(read).toHaveBeenCalledTimes(2);
    });

    it('keeps an edition with no lifetime for good', async () => {
        const cache = new EditionCache();
        const read = vi.fn(async () => edition('Lantern Song'));

        await cache.get('hot-100@1994-07-09', read, undefined, 0);
        await cache.get('hot-100@1994-07-09', read, undefined, Number.MAX_SAFE_INTEGER);
        expect(read).toHaveBeenCalledTimes(1);
    });

    it('makes one read for two callers asking at once', async () => {
        const cache = new EditionCache();
        let finish: (entries: ChartEntry[]) => void = () => {};
        const read = vi.fn(async () => await new Promise<ChartEntry[]>(resolve => (finish = resolve)));

        const first = cache.get('hot-100', read, 1_000, 0);
        const second = cache.get('hot-100', read, 1_000, 0);
        finish(edition('Lantern Song'));

        expect(await first).toEqual(await second);
        expect(read).toHaveBeenCalledTimes(1);
    });

    it('keeps nothing from a read that failed, so the next caller tries again', async () => {
        const cache = new EditionCache();
        const read = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(edition('Lantern Song'));

        await expect(cache.get('hot-100', read, 1_000, 0)).rejects.toThrow('down');
        await expect(cache.get('hot-100', read, 1_000, 0)).resolves.toEqual(edition('Lantern Song'));
    });

    it('lets the least recently used edition go once it holds as many as it may', async () => {
        const cache = new EditionCache();
        for (let index = 0; index < MAX_EDITIONS; index++) await cache.get(`e${index}`, async () => edition(`e${index}`), undefined, 0);

        // Touch the oldest, so the second oldest is the one to go.
        await cache.get('e0', async () => edition('reread'), undefined, 0);
        await cache.get('one more', async () => edition('one more'), undefined, 0);

        const reread = vi.fn(async () => edition('reread'));
        await cache.get('e0', reread, undefined, 0);
        expect(reread).not.toHaveBeenCalled();
        await cache.get('e1', reread, undefined, 0);
        expect(reread).toHaveBeenCalledTimes(1);
    });
});
