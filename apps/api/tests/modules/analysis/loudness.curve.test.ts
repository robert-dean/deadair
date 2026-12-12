// The curve arrives from a plugin and nothing on air reads it, so the rule this pins is that a bad one
// costs the curve and never the measurement beside it.

import { describe, expect, it } from 'vitest';

import { LOUDNESS_CURVE_MAX_SLICES, splitLoudnessCurve } from '../../../src/modules/analysis/loudness.curve.js';

const points = { cueIn: 0, introEnd: 1, outroStart: 2, cueOut: 3 };

describe('splitLoudnessCurve', () => {
    it('takes the curve out of the data and keeps the duration it divides', () => {
        const { data, curve } = splitLoudnessCurve({ durationMs: 30_000, data: { ...points, bpm: 120, loudnessCurve: [-60, -12, 0] } });

        expect(data).toEqual({ ...points, bpm: 120 });
        expect(curve).toEqual({ loudnessCurve: [-60, -12, 0], loudnessCurveSpanMs: 30_000 });
    });

    it('clamps a level past either end rather than refusing it', () => {
        expect(splitLoudnessCurve({ durationMs: 1000, data: { ...points, loudnessCurve: [-90, 3] } }).curve?.loudnessCurve).toEqual([-60, 0]);
    });

    it.each([
        ['no duration to place it on', { data: { ...points, loudnessCurve: [-9] } }],
        ['a duration of zero', { durationMs: 0, data: { ...points, loudnessCurve: [-9] } }],
        ['an empty list', { durationMs: 1000, data: { ...points, loudnessCurve: [] } }],
        ['a fraction of a decibel', { durationMs: 1000, data: { ...points, loudnessCurve: [-9.5] } }],
        ['something other than numbers', { durationMs: 1000, data: { ...points, loudnessCurve: ['-9'] } }],
        ['not a list', { durationMs: 1000, data: { ...points, loudnessCurve: -9 } }],
        ['too many slices', { durationMs: 1000, data: { ...points, loudnessCurve: new Array(LOUDNESS_CURVE_MAX_SLICES + 1).fill(-9) } }],
    ])('drops a curve with %s and keeps the rest', (_, result) => {
        const { data, curve } = splitLoudnessCurve(result as never);

        expect(curve).toBeUndefined();
        expect(data).toEqual(points);
    });
});
