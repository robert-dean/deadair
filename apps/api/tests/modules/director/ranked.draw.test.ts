import { describe, expect, it } from 'vitest';

import { drawRanked } from '../../../src/modules/director/ranked.draw.js';

describe('drawRanked', () => {
    it('answers nothing from an empty list', () => {
        expect(drawRanked(0, () => 0)).toBeUndefined();
    });

    it('takes the first at zero and can reach the last', () => {
        expect(drawRanked(25, () => 0)).toBe(0);
        expect(drawRanked(25, () => 0.9999)).toBe(24);
    });

    it('leans to the front without always taking it', () => {
        const draws = Array.from({ length: 1000 }, (_, step) => drawRanked(25, () => step / 1000)!);
        const first = draws.filter(index => index === 0).length;

        expect(first).toBeGreaterThan(200);
        expect(first).toBeLessThan(350);
        expect(new Set(draws).size).toBe(25);
    });
});
