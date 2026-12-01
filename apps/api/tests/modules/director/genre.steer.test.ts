// Seasons, judged. What is pinned is when a season leans the station (its days, across the year end
// too; its shows; switched off) and that seasons in force together add their genres once each, capped
// at the steer's own limit, rather than the first one winning.

import { describe, expect, it } from 'vitest';

import { MAX_STEER_GENRES, seasonActive, seasonalGenres, type GenreSeason, type SeasonContext } from '../../../src/modules/director/genre.steer.js';
import type { StationClock } from '../../../src/modules/director/clock.bands.js';

const clock = (month: number, day: number): StationClock => ({ year: 2026, month, day, hour: 12, minute: 0, second: 0, weekday: 1 });
const at = (month: number, day: number, slotId?: string): SeasonContext => ({
    clock: clock(month, day),
    ...(slotId === undefined ? {} : { slotId }),
});
const season = (over: Partial<GenreSeason> = {}): GenreSeason => ({
    id: 's1',
    name: 'Christmas',
    genres: ['christmas'],
    seasonFrom: '12-01',
    seasonTo: '12-26',
    enabled: true,
    ...over,
});

describe('seasonActive', () => {
    it('leans on its days, both ends included, and not outside them', () => {
        expect(seasonActive(season(), at(12, 1))).toBe(true);
        expect(seasonActive(season(), at(12, 26))).toBe(true);
        expect(seasonActive(season(), at(11, 30))).toBe(false);
        expect(seasonActive(season(), at(12, 27))).toBe(false);
    });

    it('wraps the year end when it starts after it finishes', () => {
        const winter = season({ seasonFrom: '12-15', seasonTo: '01-06' });
        expect(seasonActive(winter, at(12, 31))).toBe(true);
        expect(seasonActive(winter, at(1, 6))).toBe(true);
        expect(seasonActive(winter, at(1, 7))).toBe(false);
    });

    it('leans nothing while it is switched off', () => {
        expect(seasonActive(season({ enabled: false }), at(12, 10))).toBe(false);
    });

    it('leans only the shows it names, and leaves a broadcast whose show is unknown alone', () => {
        const breakfast = season({ slotIds: ['breakfast'] });
        expect(seasonActive(breakfast, at(12, 10, 'breakfast'))).toBe(true);
        expect(seasonActive(breakfast, at(12, 10, 'drive'))).toBe(false);
        expect(seasonActive(breakfast, at(12, 10))).toBe(false);
        expect(seasonActive(season({ slotIds: [] }), at(12, 10))).toBe(true);
    });
});

describe('seasonalGenres', () => {
    it('is empty when no season is in force', () => {
        expect(seasonalGenres([season()], at(7, 4))).toEqual([]);
        expect(seasonalGenres([], at(12, 10))).toEqual([]);
    });

    it('adds the seasons in force together, each genre once whatever its case', () => {
        const seasons = [
            season({ genres: ['christmas', 'holiday'] }),
            season({ id: 's2', name: 'Winter', genres: ['Christmas', ' folk '], seasonFrom: '12-01', seasonTo: '02-28' }),
            season({ id: 's3', name: 'Summer', genres: ['surf'], seasonFrom: '06-01', seasonTo: '08-31' }),
        ];
        expect(seasonalGenres(seasons, at(12, 10))).toEqual(['christmas', 'holiday', 'folk']);
        expect(seasonalGenres(seasons, at(1, 10))).toEqual(['Christmas', 'folk']);
    });

    it("stops at the steer's own limit", () => {
        const many = (prefix: string) => Array.from({ length: 15 }, (_, index) => `${prefix}${index}`);
        const genres = seasonalGenres([season({ genres: many('a') }), season({ id: 's2', genres: many('b') })], at(12, 10));
        expect(genres).toHaveLength(MAX_STEER_GENRES);
        expect(genres.slice(-1)).toEqual(['b4']);
    });
});
