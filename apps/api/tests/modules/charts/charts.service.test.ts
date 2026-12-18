// The menu: every installed chart plugin asked what it offers, under ids that
// say which plugin offered them, with a failing plugin costing its own rows and
// nothing else. No HTTP here — `ChartsService` takes an id and answers with
// entries, which is the same path the tool, the generator and the route drive.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Logger } from '@maroonedsoftware/logger';
import { PluginError, type ChartDescriptor, type ChartEntry, type PluginManifest } from '@deadair/plugin-sdk';

import { ChartsService, MAX_CHART_ENTRIES } from '../../../src/modules/charts/charts.service.js';
import { CHARTS_KEYS } from '../../../src/modules/charts/charts.keys.js';
import { qualifyChartId, splitChartId } from '../../../src/modules/charts/chart.ids.js';
import { settingsConfig } from '../../utils/settings.config.js';
import { PluginInvoker } from '../../../src/modules/plugins/plugin.invoker.js';
import { PluginRegistry } from '../../../src/modules/plugins/plugin.registry.js';
import type { PluginRecord } from '../../../src/modules/plugins/types/plugin.record.js';
import { stubPluginLog } from '../../utils/plugin.log.fixture.js';
import type { StationChartSource } from '../../../src/modules/charts/station.chart.source.js';

const LASTFM = 'deadair.lastfm';
const APPLE = 'deadair.apple';

const stubLogger = (): Logger => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), trace: vi.fn() }) as unknown as Logger;

function manifest(id: string, overrides: Partial<PluginManifest> = {}): PluginManifest {
    return {
        id,
        name: id,
        version: '1.0.0',
        capabilities: ['charts'],
        apiVersion: '^1.0.0',
        permissions: { network: [], storage: false, oauth: false },
        configFields: [],
        configSchema: { parse: () => ({}), safeParse: () => ({ success: true, data: {} }) } as unknown as PluginManifest['configSchema'],
        ...overrides,
    };
}

const entry = (rank: number, title: string, artist: string): ChartEntry => ({ rank, title, artist });

interface InstanceOptions {
    listCharts?: unknown;
    fetchChart?: unknown;
    styleChartId?: unknown;
}

function instance(options: InstanceOptions = {}) {
    const built: Record<string, unknown> = {
        init: vi.fn(),
        listCharts: options.listCharts ?? vi.fn(async (): Promise<ChartDescriptor[]> => [{ id: 'top-100', name: 'Top 100' }]),
        fetchChart: options.fetchChart ?? vi.fn(async (): Promise<ChartEntry[]> => [entry(1, 'Glory Box', 'Portishead')]),
        // Optional on the capability, and left off by default here for the same reason: most of
        // this file's fixtures are testing a plugin that predates the method entirely, and it must
        // keep working with none.
        ...(options.styleChartId === undefined ? {} : { styleChartId: options.styleChartId }),
    };
    return built;
}

function record(id: string, overrides: Partial<PluginRecord> = {}, options: InstanceOptions = {}): PluginRecord {
    return {
        id,
        dir: `/plugins/${id}`,
        origin: 'bundled',
        status: 'active',
        manifest: manifest(id),
        instance: instance(options) as never,
        ...overrides,
    };
}

/**
 * The station's own charts, stubbed: none on the menu unless a test asks, so every plugin case here
 * reads the menu exactly as it did before the station had charts of its own.
 */
const stationSource = (
    charts: ReturnType<StationChartSource['charts']> = [],
    fetch = vi.fn(async (): Promise<ChartEntry[]> => []),
): StationChartSource => ({ charts: () => charts, fetch }) as unknown as StationChartSource;

const build = (
    records: PluginRecord[],
    rows: Record<string, string> = {},
    station: StationChartSource = stationSource(),
    logger: Logger = stubLogger(),
): ChartsService => {
    const registry = new PluginRegistry();
    registry.setAll(records);
    return new ChartsService(registry, new PluginInvoker(registry, stubPluginLog().log), settingsConfig(rows).config, logger, station);
};

beforeEach(() => {
    vi.clearAllMocks();
});

describe('chart ids', () => {
    it('round-trips a plugin id and a chart id', () => {
        expect(splitChartId(qualifyChartId(LASTFM, 'top-100'))).toEqual({ pluginId: LASTFM, chartId: 'top-100' });
    });

    it('splits at the FIRST colon, so a chart id may contain one', () => {
        expect(splitChartId(qualifyChartId(LASTFM, 'geo:gb'))).toEqual({ pluginId: LASTFM, chartId: 'geo:gb' });
    });

    it.each(['top-100', '', ':top-100', `${LASTFM}:`])('declines "%s", which names no plugin', qualified => {
        expect(splitChartId(qualified)).toBeUndefined();
    });
});

describe('listing what is on offer', () => {
    it('qualifies every id with the plugin that named it', async () => {
        const service = build([record(LASTFM)]);
        expect(await service.listCharts()).toEqual([{ id: `${LASTFM}:top-100`, pluginId: LASTFM, name: 'Top 100' }]);
    });

    it('keeps two plugins that both call a chart "top-100" apart', async () => {
        const service = build([record(LASTFM), record(APPLE)]);
        const ids = (await service.listCharts()).map(chart => chart.id);
        expect(ids).toEqual([`${APPLE}:top-100`, `${LASTFM}:top-100`]);
    });

    it("keeps the plugin's own order within a plugin, because that order is a decision", async () => {
        const listCharts = vi.fn(async (): Promise<ChartDescriptor[]> => [
            { id: 'z-global', name: 'Global' },
            { id: 'a-uk', name: 'United Kingdom' },
        ]);
        const service = build([record(LASTFM, {}, { listCharts })]);
        expect((await service.listCharts()).map(chart => chart.id)).toEqual([`${LASTFM}:z-global`, `${LASTFM}:a-uk`]);
    });

    it('loses one plugin to a failure and keeps the other', async () => {
        const listCharts = vi.fn(async () => {
            throw new PluginError('upstream is down').withCode('upstream');
        });
        const service = build([record(LASTFM, {}, { listCharts }), record(APPLE)]);
        expect((await service.listCharts()).map(chart => chart.pluginId)).toEqual([APPLE]);
    });

    it('ignores a plugin that is not running', async () => {
        const service = build([record(LASTFM, { status: 'failed', error: 'boom' })]);
        expect(await service.listCharts()).toEqual([]);
        expect(service.hasCharts()).toBe(false);
    });

    it('ignores a plugin that declares charts and only half implements them', async () => {
        const half = record(LASTFM);
        half.instance = { init: vi.fn(), fetchChart: vi.fn() } as never;
        const service = build([half]);
        expect(await service.listCharts()).toEqual([]);
    });

    it('drops a descriptor with no id or no name rather than offering one nothing can ask for', async () => {
        const listCharts = vi.fn(async () => [
            { id: '', name: 'Nameless' },
            { id: 'ok', name: '' },
            { id: 'fine', name: 'Fine' },
        ]);
        const service = build([record(LASTFM, {}, { listCharts })]);
        expect((await service.listCharts()).map(chart => chart.id)).toEqual([`${LASTFM}:fine`]);
    });
});

describe('naming a style chart', () => {
    it('qualifies the id the plugin names, exactly like an ordinary chart id', async () => {
        const styleChartId = vi.fn((style: string) => `tag:${style}`);
        const service = build([record(LASTFM, {}, { styleChartId })]);

        expect(await service.styleChart('heavy metal')).toBe(`${LASTFM}:tag:heavy metal`);
        expect(styleChartId).toHaveBeenCalledWith('heavy metal');
    });

    it('answers with nothing when no plugin implements it, which is ordinary', async () => {
        // Every fixture elsewhere in this file is a plugin that predates the method. That has to
        // keep working: `styleChartId` is optional on the capability.
        const service = build([record(LASTFM)]);
        expect(await service.styleChart('jazz')).toBeUndefined();
    });

    it('takes the FIRST plugin that names one, by plugin id order', async () => {
        // `plugins()` sorts by id, exactly as `listCharts` does, so `deadair.apple` is asked before
        // `deadair.lastfm` whatever order they were registered in.
        const appleNamesNothing = vi.fn(() => undefined);
        const lastfmNames = vi.fn((style: string) => `tag:${style}`);
        const service = build([record(LASTFM, {}, { styleChartId: lastfmNames }), record(APPLE, {}, { styleChartId: appleNamesNothing })]);

        expect(await service.styleChart('jazz')).toBe(`${LASTFM}:tag:jazz`);
        expect(appleNamesNothing).toHaveBeenCalled();
    });

    it('does not ask a plugin that answered already, once one has named a chart', async () => {
        const appleNames = vi.fn((style: string) => `tag:${style}`);
        const lastfmNames = vi.fn((style: string) => `tag:${style}`);
        const service = build([record(LASTFM, {}, { styleChartId: lastfmNames }), record(APPLE, {}, { styleChartId: appleNames })]);

        await service.styleChart('jazz');

        expect(lastfmNames).not.toHaveBeenCalled();
    });

    it('answers with nothing for a blank style, asking no plugin', async () => {
        const styleChartId = vi.fn(() => 'tag:blank');
        const service = build([record(LASTFM, {}, { styleChartId })]);

        expect(await service.styleChart('   ')).toBeUndefined();
        expect(styleChartId).not.toHaveBeenCalled();
    });

    it('moves on to the next plugin when one throws, rather than losing the whole lookup', async () => {
        const broken = vi.fn(() => {
            throw new PluginError('upstream is down').withCode('upstream');
        });
        const working = vi.fn((style: string) => `tag:${style}`);
        const service = build([record(LASTFM, {}, { styleChartId: broken }), record(APPLE, {}, { styleChartId: working })]);

        expect(await service.styleChart('jazz')).toBe(`${APPLE}:tag:jazz`);
    });
});

describe('the order services are asked in', () => {
    /** The value the console writes: a JSON array of one-column rows. */
    const order = (...ids: string[]): string => JSON.stringify(ids.map(source => ({ source })));

    it('names a style chart from the service the operator put first', async () => {
        // Which is the half of the order that decides something outright: `styleChart` stops at
        // the first service publishing a chart for the genre.
        const appleNames = vi.fn((style: string) => `tag:${style}`);
        const lastfmNames = vi.fn((style: string) => `tag:${style}`);
        const service = build([record(LASTFM, {}, { styleChartId: lastfmNames }), record(APPLE, {}, { styleChartId: appleNames })], {
            [CHARTS_KEYS.providerOrder]: order(LASTFM),
        });

        expect(await service.styleChart('jazz')).toBe(`${LASTFM}:tag:jazz`);
        expect(appleNames).not.toHaveBeenCalled();
    });

    it('falls through to an unlisted service when the listed one publishes none', async () => {
        const lastfmNames = vi.fn(() => undefined);
        const appleNames = vi.fn((style: string) => `tag:${style}`);
        const service = build([record(LASTFM, {}, { styleChartId: lastfmNames }), record(APPLE, {}, { styleChartId: appleNames })], {
            [CHARTS_KEYS.providerOrder]: order(LASTFM),
        });

        expect(await service.styleChart('jazz')).toBe(`${APPLE}:tag:jazz`);
    });

    it('puts the operator’s service first on the menu, and still lists the rest', async () => {
        // Unlike the style lookup, the menu keeps everything: two top forties are two published
        // documents rather than two opinions about one.
        const service = build([record(APPLE), record(LASTFM)], { [CHARTS_KEYS.providerOrder]: order(LASTFM) });

        expect((await service.listCharts()).map(chart => chart.id)).toEqual([`${LASTFM}:top-100`, `${APPLE}:top-100`]);
    });

    it('lists them alphabetically when no order is set', async () => {
        const service = build([record(LASTFM), record(APPLE)]);

        expect((await service.listCharts()).map(chart => chart.id)).toEqual([`${APPLE}:top-100`, `${LASTFM}:top-100`]);
    });
});

describe('fetching one', () => {
    it('asks the plugin the id names, with the chart id it knows itself', async () => {
        const fetchChart = vi.fn(async () => [entry(1, 'Glory Box', 'Portishead')]);
        const service = build([record(LASTFM, {}, { fetchChart }), record(APPLE)]);

        const entries = await service.fetchChart(`${LASTFM}:geo:gb`, 10, '1994-11-05');

        expect(fetchChart).toHaveBeenCalledWith({ chartId: 'geo:gb', limit: 10, date: '1994-11-05' });
        expect(entries).toEqual([entry(1, 'Glory Box', 'Portishead')]);
    });

    it('leaves `date` off entirely when none was asked for', async () => {
        const fetchChart = vi.fn(async () => []);
        const service = build([record(LASTFM, {}, { fetchChart })]);

        await service.fetchChart(`${LASTFM}:top-100`, 10);

        expect(fetchChart).toHaveBeenCalledWith({ chartId: 'top-100', limit: 10 });
    });

    it.each([
        ['an unqualified id', 'top-100'],
        ['a plugin that is not installed', 'deadair.nobody:top-100'],
    ])('answers with nothing for %s', async (_case, id) => {
        const service = build([record(LASTFM)]);
        expect(await service.fetchChart(id, 10)).toEqual([]);
    });

    it('answers with nothing when the plugin fails, rather than throwing at a refill', async () => {
        const fetchChart = vi.fn(async () => {
            throw new PluginError('upstream is down').withCode('upstream');
        });
        const service = build([record(LASTFM, {}, { fetchChart })]);
        expect(await service.fetchChart(`${LASTFM}:top-100`, 10)).toEqual([]);
    });

    it('drops an entry with no title or no artist, which nothing downstream could name', async () => {
        const fetchChart = vi.fn(async () => [entry(1, 'Glory Box', ' '), entry(2, '', 'Portishead'), entry(3, 'Roads', 'Portishead')]);
        const service = build([record(LASTFM, {}, { fetchChart })]);
        expect(await service.fetchChart(`${LASTFM}:top-100`, 10)).toEqual([entry(3, 'Roads', 'Portishead')]);
    });

    it("clamps the limit before it reaches somebody else's API", async () => {
        const fetchChart = vi.fn(async () => []);
        const service = build([record(LASTFM, {}, { fetchChart })]);

        await service.fetchChart(`${LASTFM}:top-100`, 5_000);

        expect(fetchChart).toHaveBeenCalledWith({ chartId: 'top-100', limit: MAX_CHART_ENTRIES });
    });

    it('trims a plugin that returned more than it was asked for', async () => {
        const fetchChart = vi.fn(async () => [entry(1, 'One', 'A'), entry(2, 'Two', 'B'), entry(3, 'Three', 'C')]);
        const service = build([record(LASTFM, {}, { fetchChart })]);
        expect(await service.fetchChart(`${LASTFM}:top-100`, 2)).toHaveLength(2);
    });
});

describe('reading one, and saying why there was nothing', () => {
    // `fetchChart` flattens all of these to `[]`. Airing a chart needs them apart: a chart read and
    // found empty keeps what is on, a chart nothing could read starts the block from its brief.
    it('answers a chart read with nothing on it as read', async () => {
        const service = build([record(LASTFM, {}, { fetchChart: vi.fn(async () => []) })]);
        expect(await service.fetchChartOrReason(`${LASTFM}:top-100`, 10)).toEqual({ read: true, entries: [] });
    });

    it.each([
        ['an unqualified id', 'top-100', 'notAChart'],
        ['a plugin that is not installed or not active', 'deadair.nobody:top-100', 'noPlugin'],
    ])('answers %s as unread', async (_case, id, why) => {
        const service = build([record(LASTFM)]);
        expect(await service.fetchChartOrReason(id, 10)).toEqual({ read: false, why });
    });

    it('answers a plugin that throws as unread', async () => {
        const fetchChart = vi.fn(async () => {
            throw new PluginError('Pro Required').withCode('upstream');
        });
        const service = build([record(LASTFM, {}, { fetchChart })]);
        expect(await service.fetchChartOrReason(`${LASTFM}:top-100`, 10)).toEqual({ read: false, why: 'failed' });
    });
});

describe("ChartsService and the station's own charts", () => {
    const own = [{ id: 'station:top-40', pluginId: 'station', name: 'deadair Top 40' }];

    it('lists them after every plugin, so the first chart on the menu is the one it always was', async () => {
        const service = build([record(LASTFM)], {}, stationSource(own));

        const ids = (await service.listCharts()).map(chart => chart.id);

        expect(ids).toEqual([qualifyChartId(LASTFM, 'top-100'), 'station:top-40']);
    });

    it('does not count them as something that can answer, so the tool and the chart share stay off with no plugin', () => {
        expect(build([], {}, stationSource(own)).hasCharts()).toBe(false);
    });

    it('reads a station chart from the station, with the edition date and a clamped limit, and asks no plugin', async () => {
        const fetch = vi.fn(async (): Promise<ChartEntry[]> => [entry(1, 'Glory Box', 'Portishead')]);
        const plugin = record(LASTFM);
        const service = build([plugin], {}, stationSource(own, fetch));

        const entries = await service.fetchChart('station:top-40', 1000, '2026-11-02');

        expect(entries).toEqual([entry(1, 'Glory Box', 'Portishead')]);
        expect(fetch).toHaveBeenCalledWith('top-40', MAX_CHART_ENTRIES, '2026-11-02');
        expect((plugin.instance as unknown as { fetchChart: ReturnType<typeof vi.fn> }).fetchChart).not.toHaveBeenCalled();
    });

    it('answers nothing, and says why, when the station cannot read its own history', async () => {
        const logger = stubLogger();
        const fetch = vi.fn(async (): Promise<ChartEntry[]> => {
            throw new Error('connection refused');
        });
        const service = build([], {}, stationSource(own, fetch), logger);

        expect(await service.fetchChart('station:top-40', 40)).toEqual([]);
        expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('connection refused'));
    });
});

describe("a plugin cannot speak for the station's own history", () => {
    it('takes a station record off anything a plugin answers', async () => {
        const fetchChart = vi.fn(async () => [{ ...entry(1, 'Glory Box', 'Portishead'), station: { plays: 99, requests: 99, liked: true } }]);
        const service = build([record(LASTFM, {}, { fetchChart })]);

        expect(await service.fetchChart(qualifyChartId(LASTFM, 'top-100'), 10)).toEqual([entry(1, 'Glory Box', 'Portishead')]);
    });

    it("keeps the station's own record on the station's own chart", async () => {
        const own = { ...entry(1, 'Glory Box', 'Portishead'), station: { plays: 9, requests: 2, liked: true } };
        const service = build(
            [],
            {},
            stationSource(
                [],
                vi.fn(async () => [own]),
            ),
        );

        expect(await service.fetchChart('station:top-40', 40)).toEqual([own]);
    });
});

describe('ChartsService.readChart', () => {
    it("carries last week's position onto the page, where the source gave one", async () => {
        const fetchChart = vi.fn(async (): Promise<ChartEntry[]> => [
            { ...entry(1, 'Glory Box', 'Portishead'), lastWeek: 4 },
            entry(2, 'Roads', 'Portishead'),
        ]);
        const service = build([record(LASTFM, {}, { fetchChart })]);

        const page = await service.readChart(qualifyChartId(LASTFM, 'top-100'), {});

        expect(page.records).toEqual([
            { rank: 1, title: 'Glory Box', artist: 'Portishead', lastWeek: 4 },
            { rank: 2, title: 'Roads', artist: 'Portishead' },
        ]);
    });
});

describe('what a plugin cannot spoil', () => {
    it("leaves a plugin called station off the menu, so the station's own ids answer only for the station", async () => {
        const service = build(
            [record('station'), record(LASTFM)],
            {},
            stationSource([{ id: 'station:top-40', pluginId: 'station', name: 'deadair Top 40' }]),
        );

        expect((await service.listCharts()).map(chart => chart.id)).toEqual([qualifyChartId(LASTFM, 'top-100'), 'station:top-40']);
    });

    it('passes on a peak, a run and last week only where each is a positive whole number', async () => {
        const fetchChart = vi.fn(async (): Promise<ChartEntry[]> => [{ ...entry(1, 'Glory Box', 'Portishead'), peak: 2.5, weeksOn: 3, lastWeek: 0 }]);
        const service = build([record(LASTFM, {}, { fetchChart })]);

        const page = await service.readChart(qualifyChartId(LASTFM, 'top-100'), {});

        expect(page.records).toEqual([{ rank: 1, title: 'Glory Box', artist: 'Portishead', weeksOn: 3 }]);
    });
});
