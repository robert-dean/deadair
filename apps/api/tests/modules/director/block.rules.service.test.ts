// The console's door onto never-play rules. What is pinned: a half-written scope is refused with a
// sentence rather than reaching the table's pair checks as a 500, each rule says whether it holds
// right now for what is on air, and a lean is trimmed, de-duplicated and refused when it names nothing.

import { describe, expect, it, vi } from 'vitest';
import { DateTime } from 'luxon';

import { BlockRulesService } from '../../../src/modules/director/block.rules.service.js';
import type { BlockRule } from '../../../src/modules/director/block.rules.js';

function build(options: { rules?: BlockRule[]; mode?: 'rotation' | 'setlist' | 'feature'; slotId?: string; chartId?: string } = {}) {
    const rules = {
        list: vi.fn(async () => options.rules ?? []),
        add: vi.fn(async () => undefined),
        change: vi.fn(async (id: string) => (options.rules?.some(rule => rule.id === id) ? options.rules[0] : undefined)),
        remove: vi.fn(async (id: string) => options.rules?.some(rule => rule.id === id) ?? false),
        steer: vi.fn(async () => undefined),
        setSteer: vi.fn(async (genres: string[]) => ({ genres, endsAt: '2026-10-04T15:00:00.000Z' })),
        clearSteer: vi.fn(async () => undefined),
    };
    const director = {
        order: vi.fn(() => (options.mode === undefined ? undefined : { mode: options.mode, sourceChartId: options.chartId })),
        status: vi.fn(() => ({ active: true, ...(options.slotId === undefined ? {} : { slotId: options.slotId }) })),
    };
    const config = { get: vi.fn((key: string, fallback: unknown) => (key === 'station.timezone' ? 'UTC' : fallback)) };

    return { service: new BlockRulesService(rules as never, director as never, config as never), rules };
}

const statusOf = async (call: Promise<unknown>): Promise<number | undefined> =>
    call.then(
        () => undefined,
        (error: { statusCode?: number }) => error.statusCode,
    );

describe('BlockRulesService', () => {
    it('refuses half a season or half a window of hours with a sentence, before the table can', async () => {
        const { service, rules } = build();

        expect(await statusOf(service.add({ field: 'genre', value: 'Christmas', seasonFrom: '12-01' }))).toBe(400);
        expect(await statusOf(service.add({ field: 'genre', value: 'Christmas', seasonFrom: '13-01', seasonTo: '12-31' }))).toBe(400);
        expect(await statusOf(service.add({ field: 'genre', value: 'Metal', fromHour: 6 }))).toBe(400);
        expect(await statusOf(service.add({ field: 'genre', value: '   ' }))).toBe(400);
        expect(await statusOf(service.add({ field: 'version', value: 'acoustic' }))).toBe(400);
        expect(await statusOf(service.add({ field: 'holiday', value: 'easter' }))).toBe(400);
        expect(rules.add).not.toHaveBeenCalled();
    });

    it('stores a version rule as the version, folded to lower case', async () => {
        const { service, rules } = build();

        await service.add({ field: 'version', value: ' Live ' });

        expect(rules.add).toHaveBeenCalledWith({ field: 'version', value: 'live' });

        await service.add({ field: 'holiday', value: ' Christmas ' });
        expect(rules.add).toHaveBeenLastCalledWith({ field: 'holiday', value: 'christmas' });
    });

    it('stores a rule trimmed, with its expiry in UTC', async () => {
        const { service, rules } = build();

        await service.add({ field: 'genre', value: ' Country ', endsAt: DateTime.fromISO('2026-10-04T18:00:00+01:00') });

        expect(rules.add).toHaveBeenCalledWith({ field: 'genre', value: 'Country', endsAt: '2026-10-04T17:00:00.000Z' });
    });

    it('says which rules hold right now, for the mode on air', async () => {
        const { service } = build({
            mode: 'feature',
            rules: [
                { id: 'a', field: 'genre', value: 'Country' },
                { id: 'b', field: 'genre', value: 'Metal', modes: ['rotation'] },
                { id: 'c', field: 'tag', value: 'live', endsAt: '2000-01-01T00:00:00.000Z' },
            ],
        });

        const { rules } = await service.list();

        expect(rules.map(rule => [rule.id, rule.inForce])).toEqual([
            ['a', true],
            ['b', false],
            ['c', false],
        ]);
    });

    it('says a rule that leaves charts alone is not holding while a chart is on', async () => {
        const rules: BlockRule[] = [{ id: 'a', field: 'genre', value: 'christmas', exceptCharts: true }];

        const onChart = await build({ mode: 'setlist', chartId: 'deadair.billboard:hot-100', rules }).service.list();
        const onRotation = await build({ mode: 'rotation', rules }).service.list();

        expect(onChart.rules[0]).toMatchObject({ exceptCharts: true, inForce: false });
        expect(onRotation.rules[0]).toMatchObject({ exceptCharts: true, inForce: true });
    });

    it('stores leaving charts alone only when it is asked for', async () => {
        const { service, rules } = build();

        await service.add({ field: 'genre', value: 'christmas', exceptCharts: true });
        expect(rules.add).toHaveBeenLastCalledWith({ field: 'genre', value: 'christmas', exceptCharts: true });

        await service.add({ field: 'genre', value: 'christmas', exceptCharts: false });
        expect(rules.add).toHaveBeenLastCalledWith({ field: 'genre', value: 'christmas' });
    });

    it('answers a rule this station does not have with a 404', async () => {
        const { service } = build();

        expect(await statusOf(service.remove('missing'))).toBe(404);
        expect(await statusOf(service.change('missing', { field: 'genre', value: 'Jazz' }))).toBe(404);
    });

    it('leans toward the genres named once each, and refuses a lean that names none', async () => {
        const { service, rules } = build();

        const reading = await service.steer({ genres: [' Soul ', 'Soul', 'Funk'], hours: 3 });

        expect(rules.setSteer).toHaveBeenCalledWith(['Soul', 'Funk'], 3);
        expect(reading.steer?.genres).toEqual(['Soul', 'Funk']);
        expect(await statusOf(service.steer({ genres: ['  '], hours: 3 }))).toBe(400);
    });
});

describe('BlockRulesService seasons', () => {
    const christmas = {
        id: '6f1d3a3e-0000-4000-8000-000000000001',
        name: 'Christmas',
        genres: ['christmas'],
        seasonFrom: '12-01',
        seasonTo: '12-26',
        enabled: true,
    };

    function seasonal(options: { seasons?: (typeof christmas & { slotIds?: string[] })[]; slotId?: string } = {}) {
        const rules = {
            seasons: vi.fn(async () => options.seasons ?? []),
            addSeason: vi.fn(async () => undefined),
            changeSeason: vi.fn(async (id: string) => options.seasons?.find(season => season.id === id)),
            removeSeason: vi.fn(async (id: string) => options.seasons?.some(season => season.id === id) ?? false),
        };
        const director = {
            order: vi.fn(() => undefined),
            status: vi.fn(() => ({ active: true, ...(options.slotId === undefined ? {} : { slotId: options.slotId }) })),
        };
        const config = { get: vi.fn((key: string, fallback: unknown) => (key === 'station.timezone' ? 'UTC' : fallback)) };
        return { service: new BlockRulesService(rules as never, director as never, config as never), rules };
    }

    it('says which seasons lean the station today, for the show on air', async () => {
        vi.useFakeTimers({ now: Date.parse('2026-12-10T12:00:00Z') });
        try {
            const { service } = seasonal({
                seasons: [christmas, { ...christmas, id: 'b', name: 'Breakfast', slotIds: ['breakfast'] }, { ...christmas, id: 'c', enabled: false }],
                slotId: 'drive',
            });
            const { seasons } = await service.listSeasons();
            expect(seasons.map(season => season.inForce)).toEqual([true, false, false]);
        } finally {
            vi.useRealTimers();
        }
    });

    it('trims and de-duplicates what it stores, and stores no show list when it names none', async () => {
        const { service, rules } = seasonal();
        await service.addSeason({
            name: ' Christmas ',
            genres: [' christmas ', 'christmas', ''],
            seasonFrom: '12-01',
            seasonTo: '12-26',
            slotIds: [],
            enabled: true,
        });
        expect(rules.addSeason).toHaveBeenCalledWith({
            name: 'Christmas',
            genres: ['christmas'],
            seasonFrom: '12-01',
            seasonTo: '12-26',
            enabled: true,
        });
    });

    it('refuses a season with no genre, no name or a day that is not MM-DD, with a sentence', async () => {
        const { service, rules } = seasonal();
        expect(await statusOf(service.addSeason({ ...christmas, genres: [' '] }))).toBe(400);
        expect(await statusOf(service.addSeason({ ...christmas, name: ' ' }))).toBe(400);
        expect(await statusOf(service.addSeason({ ...christmas, seasonTo: '13-01' }))).toBe(400);
        expect(rules.addSeason).not.toHaveBeenCalled();
    });

    it('answers 404 for a season this station does not have', async () => {
        const { service } = seasonal({ seasons: [christmas] });
        expect(await statusOf(service.changeSeason('missing', christmas))).toBe(404);
        expect(await statusOf(service.removeSeason('missing'))).toBe(404);
        expect(await statusOf(service.removeSeason(christmas.id))).toBeUndefined();
    });
});
