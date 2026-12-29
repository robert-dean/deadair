// The real Spotify plugin read through the host's own paging, because the bug this covers lived in
// neither alone: the plugin leaves out rows it cannot use, the host read the shorter page as the end
// of the list, and each was right by its own tests.

import { describe, expect, it, vi } from 'vitest';
import type { Logger } from '@maroonedsoftware/logger';
import { SpotifyPlugin } from '@deadair/plugin-spotify';
import { createFakePluginHost, fakeHostFetchResponse } from '@deadair/plugin-sdk/testing';

import { PLUGIN_PAGE_SIZE, pluginPages } from '../../../src/modules/plugins/plugin.paging.js';
import { PluginInvoker } from '../../../src/modules/plugins/plugin.invoker.js';
import { PluginRegistry } from '../../../src/modules/plugins/plugin.registry.js';
import { stubPluginLog } from '../../utils/plugin.log.fixture.js';

const PLUGIN_ID = 'deadair.spotify';

const track = (index: number) => ({ id: `t${index}`, name: `Song ${index}`, artists: [{ name: 'Artist' }] });

/** Spotify's paged envelope over `rows`, answering the slice the request asked for. */
function pageOf(rows: readonly unknown[], url: string) {
    const query = new URL(url).searchParams;
    const limit = Number(query.get('limit') ?? 20);
    const offset = Number(query.get('offset') ?? 0);
    const next = offset + limit < rows.length ? 'https://api.spotify.com/v1/next' : null;
    return fakeHostFetchResponse({
        url,
        body: JSON.stringify({ items: rows.slice(offset, offset + limit), limit, offset, total: rows.length, next }),
    });
}

async function build(rows: readonly unknown[]) {
    const host = createFakePluginHost();
    host.seedConfig({ clientId: 'client-abc', redirectUri: 'https://example.test/callback' });
    host.seedTokens({ accessToken: 'access-1', refreshToken: 'refresh-1', expiresAt: String(Date.now() + 3_600_000) });
    const reads: string[] = [];
    vi.mocked(host.fetch).mockImplementation(async input => {
        const url = String(input);
        if (new URL(url).pathname === '/v1/me') return fakeHostFetchResponse({ url, body: JSON.stringify({ id: 'user-1' }) });
        reads.push(url);
        return pageOf(rows, url);
    });

    const plugin = new SpotifyPlugin();
    await plugin.init(host);

    const registry = new PluginRegistry();
    registry.upsert({ id: PLUGIN_ID, dir: '/plugins/spotify', origin: 'bundled', status: 'active' });
    const logger: Logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), trace: vi.fn() };
    const invoker = new PluginInvoker(registry, stubPluginLog().log);
    const onTruncated = vi.fn();

    const walk = async (op: string, fetch: Parameters<typeof pluginPages<{ id: string }>>[3]): Promise<string[]> => {
        const ids: string[] = [];
        const request = { pluginId: PLUGIN_ID, op, incomplete: 'this list', onTruncated, keyOf: (item: { id: string }) => item.id };
        for await (const item of pluginPages(invoker, logger, request, fetch)) ids.push(item.id);
        return ids;
    };
    return { plugin, reads, walk, onTruncated };
}

describe('a Spotify list read through the host paging', () => {
    it.each([
        ['a playlist', 'pl-1', (row: unknown) => ({ item: row })],
        ['the saved tracks', 'saved', (row: unknown) => ({ track: row })],
    ])('reads %s to its end past a removed track and a local file on page one', async (_name, id, wrap) => {
        const rows = Array.from({ length: 120 }, (_, i) => wrap(i === 3 ? null : i === 7 ? { id: null, name: 'A local file' } : track(i)));
        const { plugin, reads, walk, onTruncated } = await build(rows);

        const ids = await walk('catalog.getPlaylistTracks', offset => plugin.getPlaylistTracks(id, { limit: PLUGIN_PAGE_SIZE, offset }));

        expect(ids).toEqual(Array.from({ length: 120 }, (_, i) => `t${i}`).filter(each => each !== 't3' && each !== 't7'));
        expect(reads).toHaveLength(3);
        expect(onTruncated).not.toHaveBeenCalled();
    });

    it('carries on past a page with nothing on it the station can use', async () => {
        const rows = Array.from({ length: 160 }, (_, i) => ({ item: i < 100 ? null : track(i) }));
        const { plugin, walk, onTruncated } = await build(rows);

        const ids = await walk('catalog.getPlaylistTracks', offset => plugin.getPlaylistTracks('pl-1', { limit: PLUGIN_PAGE_SIZE, offset }));

        expect(ids).toHaveLength(60);
        expect(onTruncated).not.toHaveBeenCalled();
    });

    it('spends no request finding out that a playlist ended on a full page', async () => {
        const { plugin, reads, walk } = await build(Array.from({ length: 100 }, (_, i) => ({ item: track(i) })));

        await expect(
            walk('catalog.getPlaylistTracks', offset => plugin.getPlaylistTracks('pl-1', { limit: PLUGIN_PAGE_SIZE, offset })),
        ).resolves.toHaveLength(100);
        expect(reads).toHaveLength(2);
    });

    it('lists every playlist past one Spotify answered as null on a later page', async () => {
        const rows = Array.from({ length: 130 }, (_, i) => (i === 60 ? null : { id: `p${i}`, name: `List ${i}` }));
        const { plugin, reads, walk } = await build(rows);

        const ids = await walk('catalog.listPlaylists', offset => plugin.listPlaylists({ limit: PLUGIN_PAGE_SIZE, offset }));

        expect(ids.filter(id => /^p\d+$/.test(id))).toHaveLength(129);
        expect(ids).toContain('p129');
        expect(reads).toHaveLength(3);
    });
});
