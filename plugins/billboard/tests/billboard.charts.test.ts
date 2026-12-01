import { describe, expect, it } from 'vitest';

import { BILLBOARD_CHARTS, chartSeason } from '../src/billboard.charts.js';

describe('seasons', () => {
    it('gives the Holiday 100 a season and every other chart none', () => {
        expect(chartSeason('hot-holiday-songs')).toBe('from late November into early January');
        for (const chart of BILLBOARD_CHARTS.filter(chart => chart.id !== 'hot-holiday-songs')) {
            expect(chartSeason(chart.id)).toBeUndefined();
        }
    });
});
