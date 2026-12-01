import { afterEach, describe, expect, it, vi } from 'vitest';

import { PluginError } from '@deadair/plugin-sdk';
import { createFakePluginHost, type FakePluginHost } from '@deadair/plugin-sdk/testing';

import { BillboardPlugin, editionDate } from '../src/billboard.plugin.js';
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

    it('offers song charts only, each under its own id', async () => {
        const { plugin } = await loaded();
        const ids = (await plugin.listCharts()).map(chart => chart.id);

        expect(new Set(ids).size).toBe(ids.length);
        expect(ids).toContain('billboard-global-200');
        expect(ids).toContain('country-songs');
        // Album and artist charts rank things the station cannot play as a record.
        expect(ids).not.toContain('billboard-200');
        expect(ids).not.toContain('artist-100');
    });

    it('leaves the Global 200 without a country, since it is not national', async () => {
        const { plugin } = await loaded();
        const global = (await plugin.listCharts()).find(chart => chart.id === 'billboard-global-200');
        expect(global).not.toHaveProperty('country');
    });

    it('reads any chart on the menu from its own page', async () => {
        const { plugin, host } = await loaded();
        host.queueResponse({ body: chartPage(ROWS) });

        await plugin.fetchChart({ chartId: 'country-songs', limit: 10 });

        expect(host.calls[0]?.url).toBe('https://www.billboard.com/charts/country-songs/');
    });
});

describe('reading an edition from the past', () => {
    it('reads the dated page for the week the date falls in', async () => {
        const { plugin, host } = await loaded();
        host.queueResponse({ body: chartPage(ROWS) });

        const entries = await plugin.fetchChart({ chartId: 'hot-100', limit: 10, date: '1994-07-06' });

        expect(host.calls[0]?.url).toBe('https://www.billboard.com/charts/hot-100/1994-07-06/');
        expect(entries).toHaveLength(3);
    });

    it('keeps a dated edition apart from the current one', async () => {
        const { plugin, host } = await loaded();
        host.queueResponse({ body: chartPage(ROWS) });
        host.queueResponse({ body: chartPage(ROWS.slice(0, 1)) });

        await plugin.fetchChart({ chartId: 'hot-100', limit: 10, date: '1994-07-06' });
        const current = await plugin.fetchChart({ chartId: 'hot-100', limit: 10 });

        expect(host.calls).toHaveLength(2);
        expect(current).toHaveLength(1);
    });

    it('answers the current edition when a dated page holds no rows, a week not yet published', async () => {
        const { plugin, host } = await loaded();
        const lastWeek = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
        host.queueResponse({ body: chartPage([]) });
        host.queueResponse({ body: chartPage(ROWS) });

        const entries = await plugin.fetchChart({ chartId: 'hot-100', limit: 10, date: lastWeek });

        expect(host.calls.map(call => call.url)).toEqual([
            `https://www.billboard.com/charts/hot-100/${lastWeek}/`,
            'https://www.billboard.com/charts/hot-100/',
        ]);
        expect(entries).toHaveLength(3);
    });

    it('throws, rather than answering this week, when an old dated page holds no rows', async () => {
        // An old edition always has rows, so none means the layout moved. Falling back here would
        // cache this week's chart under 1994's key for good.
        const { plugin, host } = await loaded();
        host.queueResponse({ body: chartPage([]) });

        const failure = await plugin.fetchChart({ chartId: 'hot-100', limit: 10, date: '1994-07-06' }).catch((error: unknown) => error);

        expect(failure).toBeInstanceOf(PluginError);
        expect(host.calls).toHaveLength(1);
    });

    it('reads the current edition, and nothing dated, for a future date or one that is not a date', async () => {
        const { plugin, host } = await loaded();
        host.queueResponse({ body: chartPage(ROWS) });

        await plugin.fetchChart({ chartId: 'hot-100', limit: 10, date: '2999-01-01' });
        await plugin.fetchChart({ chartId: 'hot-100', limit: 10, date: 'last week' });

        expect(host.calls.map(call => call.url)).toEqual(['https://www.billboard.com/charts/hot-100/']);
    });
});

describe('which edition a date names', () => {
    const now = Date.parse('2026-12-01T12:00:00Z');

    it('keeps a real past date as it was written', () => {
        expect(editionDate('1994-07-06', now)).toBe('1994-07-06');
        expect(editionDate(' 2026-11-30 ', now)).toBe('2026-11-30');
    });

    it('answers the current edition for a future date, an impossible date, or none', () => {
        expect(editionDate('2026-12-08', now)).toBeUndefined();
        expect(editionDate('1994-02-30', now)).toBeUndefined();
        expect(editionDate('1994-7-6', now)).toBeUndefined();
        expect(editionDate(undefined, now)).toBeUndefined();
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

describe('the Holiday 100', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    /** Pins the clock without faking timers, so the host's own timeouts still run. */
    function today(date: string): void {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(Date.parse(`${date}T12:00:00Z`));
    }

    it('is on the menu under its billboard.com slug, as a US Christmas chart', async () => {
        const { plugin } = await loaded();
        const holiday = (await plugin.listCharts()).find(chart => chart.id === 'hot-holiday-songs');
        expect(holiday).toMatchObject({ name: 'Billboard Holiday 100', country: 'US', genre: 'christmas' });
    });

    it('reads its own page like any other chart', async () => {
        const { plugin, host } = await loaded();
        host.queueResponse({ body: chartPage(ROWS) });

        const entries = await plugin.fetchChart({ chartId: 'hot-holiday-songs', limit: 100 });

        expect(host.calls[0]?.url).toBe('https://www.billboard.com/charts/hot-holiday-songs/');
        expect(entries).toHaveLength(3);
    });

    it('passes on whatever edition billboard.com answers an off-season week with', async () => {
        // The site answers a week with no edition with the nearest one (the next season's first), so
        // a July date is an ordinary read, not an error.
        today('2026-12-01');
        const { plugin, host } = await loaded();
        host.queueResponse({ body: chartPage(ROWS) });

        const entries = await plugin.fetchChart({ chartId: 'hot-holiday-songs', limit: 10, date: '2025-07-05' });

        expect(host.calls[0]?.url).toBe('https://www.billboard.com/charts/hot-holiday-songs/2025-07-05/');
        expect(entries).toHaveLength(3);
    });

    it('reports an empty page as a fault even out of season, and says the chart is seasonal', async () => {
        // billboard.com answers an off-season week with its nearest edition, never an empty page, so
        // no rows is the layout moving. Calling it "not published" would hide that for ten months.
        today('2026-07-01');
        const { plugin, host } = await loaded();
        host.queueResponse({ body: chartPage([]) });

        const failure = await plugin.fetchChart({ chartId: 'hot-holiday-songs', limit: 10 }).catch((error: unknown) => error);

        expect(failure).toBeInstanceOf(PluginError);
        expect((failure as PluginError).code).toBe('upstream');
        expect((failure as PluginError).message).toContain('late November into early January');
    });

    it('falls back to the current edition for a recent empty week, as any chart does', async () => {
        today('2026-07-01');
        const { plugin, host } = await loaded();
        host.queueResponse({ body: chartPage([]) });
        host.queueResponse({ body: chartPage(ROWS) });

        const entries = await plugin.fetchChart({ chartId: 'hot-holiday-songs', limit: 10, date: '2026-06-27' });

        expect(host.calls.map(call => call.url)).toEqual([
            'https://www.billboard.com/charts/hot-holiday-songs/2026-06-27/',
            'https://www.billboard.com/charts/hot-holiday-songs/',
        ]);
        expect(entries).toHaveLength(3);
    });

    it('adds no season to the error for a chart published all year', async () => {
        const { plugin, host } = await loaded();
        host.queueResponse({ body: chartPage([]) });

        const failure = await plugin.fetchChart({ chartId: 'hot-100', limit: 10 }).catch((error: unknown) => error);

        expect((failure as PluginError).code).toBe('upstream');
        expect((failure as PluginError).message).not.toContain('publishes this chart only');
    });
});
