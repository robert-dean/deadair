// Which lean a refill draws with. What is pinned: a steer set by hand wins outright and the seasons
// are not even read; with none, the seasons in force for the station's date and the show add up; a
// season limited to a show leans only that show; and nothing in force answers undefined.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SteerInForce } from '../../../src/modules/director/steer.in.force.js';
import type { GenreSeason } from '../../../src/modules/director/genre.steer.js';

const christmas: GenreSeason = {
    id: 's1',
    name: 'Christmas',
    genres: ['christmas', 'holiday'],
    seasonFrom: '12-01',
    seasonTo: '12-26',
    enabled: true,
};

function build(options: { steer?: string[]; seasons?: GenreSeason[]; seasonsFail?: boolean } = {}) {
    const rules = {
        steer: vi.fn(async () => (options.steer === undefined ? undefined : { genres: options.steer, endsAt: '2099-01-01T00:00:00.000Z' })),
        seasons: vi.fn(async () => {
            if (options.seasonsFail) throw new Error('the seasons table is gone');
            return options.seasons ?? [];
        }),
    };
    const config = { get: vi.fn((key: string, fallback: unknown) => (key === 'station.timezone' ? 'UTC' : fallback)) };
    const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    return { steers: new SteerInForce(rules as never, config as never, logger as never), rules };
}

describe('SteerInForce', () => {
    beforeEach(() => vi.useFakeTimers({ now: Date.parse('2026-12-10T12:00:00Z') }));
    afterEach(() => vi.useRealTimers());

    it('answers the steer set by hand and never reads the seasons', async () => {
        const { steers, rules } = build({ steer: ['soul'], seasons: [christmas] });
        expect(await steers.steer()).toEqual({ genres: ['soul'] });
        expect(rules.seasons).not.toHaveBeenCalled();
    });

    it('answers the seasons in force when nobody steered by hand', async () => {
        const { steers } = build({ seasons: [christmas, { ...christmas, id: 's2', genres: ['folk'], seasonFrom: '06-01', seasonTo: '08-31' }] });
        expect(await steers.steer()).toEqual({ genres: ['christmas', 'holiday'] });
    });

    it('leans a show-limited season only for that show', async () => {
        const { steers } = build({ seasons: [{ ...christmas, slotIds: ['breakfast'] }] });
        expect(await steers.steer({ slotId: 'breakfast' })).toEqual({ genres: ['christmas', 'holiday'] });
        expect(await steers.steer({ slotId: 'drive' })).toBeUndefined();
        expect(await steers.steer()).toBeUndefined();
    });

    it('answers no lean rather than failing when the seasons cannot be read', async () => {
        expect(await build({ seasonsFail: true }).steers.steer()).toBeUndefined();
    });

    it('answers undefined outside every season', async () => {
        vi.setSystemTime(Date.parse('2026-07-04T12:00:00Z'));
        expect(await build({ seasons: [christmas] }).steers.steer()).toBeUndefined();
    });
});
