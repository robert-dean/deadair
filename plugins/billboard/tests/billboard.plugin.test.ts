import { describe, expect, it } from 'vitest';

import { PluginError } from '@deadair/plugin-sdk';
import { createFakePluginHost, type FakePluginHost } from '@deadair/plugin-sdk/testing';

import { BillboardPlugin } from '../src/billboard.plugin.js';
import { chartPage, type PageRow } from './billboard.page.js';

const ROWS: PageRow[] = [
    { rank: 1, title: 'Lantern Song', credit: 'Mara Quill', lastWeek: 1, peak: 1, weeks: 12 },
    { rank: 2, title: 'Northbound', credit: 'Nell Arden Featuring <a href="/artist/otto-kray/">Otto Kray</a>', lastWeek: 4, peak: 2, weeks: 3 },
    { rank: 3, title: 'First Light', credit: 'Harlan Voss', peak: 3, weeks: 1, badge: 'NEW' },
];

async function loaded(): Promise<{ plugin: BillboardPlugin; host: FakePluginHost }> {
    const host = createFakePluginHost();
    const plugin = new BillboardPlugin();
    await plugin.init(host);
    return { plugin, host };
}

describe('the menu', () => {
    it('offers the Hot 100 first, as a US chart', async () => {
        const { plugin } = await loaded();
        const [first] = await plugin.listCharts();
        expect(first).toMatchObject({ id: 'hot-100', name: 'Billboard Hot 100', country: 'US' });
    });
});

describe('reading a chart', () => {
    it("reads the chart's page and answers its rows, at most as many as asked for", async () => {
        const { plugin, host } = await loaded();
        host.queueResponse({ body: chartPage(ROWS) });

        const entries = await plugin.fetchChart({ chartId: 'hot-100', limit: 2 });

        expect(host.calls[0]?.url).toBe('https://www.billboard.com/charts/hot-100/');
        expect(entries).toEqual([
            { rank: 1, title: 'Lantern Song', artist: 'Mara Quill', peak: 1, weeksOn: 12, lastWeek: 1 },
            { rank: 2, title: 'Northbound', artist: 'Nell Arden', featuring: ['Otto Kray'], peak: 2, weeksOn: 3, lastWeek: 4 },
        ]);
    });

    it('answers a second ask from the edition it already read', async () => {
        const { plugin, host } = await loaded();
        host.queueResponse({ body: chartPage(ROWS) });

        await plugin.fetchChart({ chartId: 'hot-100', limit: 10 });
        const again = await plugin.fetchChart({ chartId: 'hot-100', limit: 10 });

        expect(again).toHaveLength(3);
        expect(host.calls).toHaveLength(1);
    });

    it('answers nothing, and asks nothing, for a chart it never offered', async () => {
        const { plugin, host } = await loaded();
        expect(await plugin.fetchChart({ chartId: 'billboard-200', limit: 10 })).toEqual([]);
        expect(host.calls).toHaveLength(0);
    });

    it('throws when the page has no rows, because a real chart always has some', async () => {
        const { plugin, host } = await loaded();
        host.queueResponse({ body: '<html><body>A redesigned page</body></html>' });

        const failure = await plugin.fetchChart({ chartId: 'hot-100', limit: 10 }).catch((error: unknown) => error);
        expect(failure).toBeInstanceOf(PluginError);
        expect((failure as PluginError).code).toBe('upstream');
    });

    it('throws with the status when the site refuses', async () => {
        const { plugin, host } = await loaded();
        host.queueResponse({ status: 503, body: 'busy' });

        const failure = await plugin.fetchChart({ chartId: 'hot-100', limit: 10 }).catch((error: unknown) => error);
        expect(failure).toBeInstanceOf(PluginError);
        expect((failure as PluginError).upstreamStatus).toBe(503);
    });
});

describe('testing the connection', () => {
    it('says how many records it read', async () => {
        const { plugin, host } = await loaded();
        host.queueResponse({ body: chartPage(ROWS) });

        const result = await plugin.testConnection();
        expect(result.ok).toBe(true);
        expect(result.message).toContain('3 records');
    });

    it('says what went wrong when it could not read the chart', async () => {
        const { plugin, host } = await loaded();
        host.queueResponse({ status: 500, body: '' });

        const result = await plugin.testConnection();
        expect(result.ok).toBe(false);
        expect(result.message).toContain('500');
    });
});
