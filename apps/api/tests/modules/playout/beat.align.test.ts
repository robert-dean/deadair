// What every case here is really testing: a boundary is lined up only on evidence, and every doubt
// answers `undefined`, which is the plain blend the station already makes. When it does answer, both
// records start on a bar line, the overlap is whole bars, and it never grows past the plain blend's
// own ceiling or past what the tempo gap allows to drift.

import { describe, expect, it } from 'vitest';

import {
    ALIGN_DRIFT_MS,
    ALIGN_MIN_BLEND_MS,
    alignBlend,
    downbeatAtOrAfter,
    downbeatAtOrBefore,
    gridNear,
    tempoGap,
    type AlignableRecord,
} from '../../../src/modules/playout/beat.align.js';
import { blendFor } from '../../../src/modules/playout/crossfade.js';

const BLENDING = { crossfade: true };

/** Every bar line of a steady record of `bpm` in 4/4 whose first bar starts at `firstMs`, to `untilMs`. */
function bars(bpm: number, firstMs: number, untilMs: number, beatsPerBar = 4): number[] {
    const barMs = (60_000 / bpm) * beatsPerBar;
    const out: number[] = [];
    for (let t = firstMs; t <= untilMs; t += barMs) out.push(Math.round(t));
    return out;
}

/** An outgoing record of 200 seconds whose outro is its last `outroMs`. */
function outgoing(bpm: number, outroMs = 12_000, extra: Partial<AlignableRecord> = {}): AlignableRecord {
    return {
        cueInMs: 0,
        introEndMs: 10_000,
        outroStartMs: 200_000 - outroMs,
        cueOutMs: 200_000,
        bpm,
        beatConfidence: 0.95,
        downbeats: bars(bpm, 250, 200_000),
        ...extra,
    };
}

/** An incoming record whose sound starts at 300 ms, with an intro of `introMs`, its first bar at 520 ms. */
function incoming(bpm: number, introMs = 12_000, extra: Partial<AlignableRecord> = {}): AlignableRecord {
    return {
        cueInMs: 300,
        introEndMs: 300 + introMs,
        outroStartMs: 180_000,
        cueOutMs: 190_000,
        bpm,
        beatConfidence: 0.95,
        downbeats: bars(bpm, 520, 190_000),
        ...extra,
    };
}

/** Whether `ms` is within a millisecond of one of `downbeats`' fitted bar lines. */
function onABar(ms: number, bpm: number, firstMs: number): boolean {
    const barMs = (60_000 / bpm) * 4;
    const k = Math.round((ms - firstMs) / barMs);
    return Math.abs(firstMs + k * barMs - ms) <= 1;
}

describe('alignBlend', () => {
    it('starts both records on a bar line, and overlaps by whole bars', () => {
        const aligned = alignBlend(outgoing(120), incoming(120), BLENDING);
        expect(aligned).toBeDefined();
        const { blendMs, outgoingCueOutMs, incomingCueInMs } = aligned!;

        // 120 BPM in 4/4 is a two second bar. The incoming record starts on its first bar at 520 ms
        // rather than at its 300 ms cue in, which leaves 11.78 seconds of intro: five bars.
        expect(blendMs).toBe(10_000);
        expect(onABar(outgoingCueOutMs - blendMs, 120, 250)).toBe(true);
        expect(onABar(incomingCueInMs, 120, 520)).toBe(true);
    });

    it('moves the outgoing stop earlier and the incoming start later, never the other way', () => {
        // Later than the measured cue out would play past the end of the record; earlier than the
        // measured cue in would start in the silence the trim took off.
        const out = outgoing(120);
        const inc = incoming(120);
        const { outgoingCueOutMs, incomingCueInMs } = alignBlend(out, inc, BLENDING)!;
        expect(outgoingCueOutMs).toBeLessThanOrEqual(out.cueOutMs!);
        expect(incomingCueInMs).toBeGreaterThanOrEqual(inc.cueInMs!);
        expect(incomingCueInMs - inc.cueInMs!).toBeLessThan(2_000);
    });

    it('is never longer than the plain blend', () => {
        // The plain blend's whole rule, kept: lining a boundary up cannot eat a cold opening.
        for (const [outro, intro] of [
            [12_000, 6_000],
            [6_000, 12_000],
            [12_000, 12_000],
        ] as const) {
            const out = outgoing(120, outro);
            const inc = incoming(120, intro);
            const aligned = alignBlend(out, inc, BLENDING);
            expect(aligned).toBeDefined();
            expect(aligned!.blendMs).toBeLessThanOrEqual(blendFor(out, inc, BLENDING));
        }
    });

    it('never starts the overlap before the plain blend would have begun', () => {
        // A talk-up on the next record is timed from the plain hand-over, 195s here. Two bars would have
        // to start on the downbeat at 194.25s, so it is refused rather than talked over.
        const out = outgoing(120, 12_000);
        const inc = incoming(120, 5_000);
        expect(blendFor(out, inc, BLENDING)).toBe(5_000);
        expect(alignBlend(out, inc, BLENDING)).toBeUndefined();

        for (const intro of [6_000, 7_300, 9_900, 12_000]) {
            const wider = incoming(120, intro);
            const aligned = alignBlend(out, wider, BLENDING)!;
            expect(aligned.outgoingCueOutMs - aligned.blendMs).toBeGreaterThanOrEqual(out.cueOutMs! - blendFor(out, wider, BLENDING));
        }
    });

    it('keeps the overlap short enough that a tempo gap cannot drift past the limit', () => {
        // 120 against 120.5 is 0.42% apart, which drifts 20 ms in 4.8 seconds: two bars, not six.
        const aligned = alignBlend(outgoing(120), incoming(120.5), BLENDING)!;
        expect(aligned.blendMs).toBe(4_000);
        expect(aligned.blendMs * tempoGap(120, 120.5)).toBeLessThanOrEqual(ALIGN_DRIFT_MS);
    });

    it('leaves a pair too far apart to the plain blend', () => {
        // One percent drifts 20 ms in two seconds, less than the shortest overlap worth lining up.
        expect(alignBlend(outgoing(120), incoming(121.2), BLENDING)).toBeUndefined();
    });

    it('counts a half-time record as the same pulse', () => {
        // 60 against 120 is the same grid counted twice as slowly, which a naive ratio calls a mismatch.
        const aligned = alignBlend(outgoing(120), incoming(60), BLENDING);
        expect(aligned).toBeDefined();
        expect(onABar(aligned!.incomingCueInMs, 60, 520)).toBe(true);
        expect(tempoGap(120, 60)).toBe(0);
        expect(tempoGap(126, 63.5)).toBeCloseTo(tempoGap(126, 127), 10);
    });

    it('leaves a doubtful tempo to the plain blend, on either side', () => {
        expect(alignBlend(outgoing(120, 12_000, { beatConfidence: 0.69 }), incoming(120), BLENDING)).toBeUndefined();
        expect(alignBlend(outgoing(120), incoming(120, 12_000, { beatConfidence: 0.5 }), BLENDING)).toBeUndefined();
    });

    it('leaves an unmeasured pulse to the plain blend', () => {
        // A record the tracker gave no answer for: spoken, free time, or past 220.
        const { bpm: _bpm, beatConfidence: _c, downbeats: _d, ...cues } = incoming(120);
        expect(alignBlend(outgoing(120), cues, BLENDING)).toBeUndefined();
        expect(alignBlend(outgoing(120, 12_000, { downbeats: undefined }), incoming(120), BLENDING)).toBeUndefined();
    });

    it('leaves a tempo outside 40 to 220 to the plain blend', () => {
        expect(alignBlend(outgoing(230, 12_000, { downbeats: bars(230, 250, 200_000) }), incoming(230), BLENDING)).toBeUndefined();
    });

    it('lines nothing up on a boundary that would not blend at all', () => {
        expect(alignBlend(outgoing(120), incoming(120), { crossfade: false })).toBeUndefined();
        // A cold opening: there is no intro to start the overlap in.
        expect(alignBlend(outgoing(120), incoming(120, 0), BLENDING)).toBeUndefined();
    });

    it('refuses an overlap shorter than the shortest worth lining up', () => {
        // Three seconds of intro at 120 is one two-second bar.
        expect(alignBlend(outgoing(120), incoming(120, ALIGN_MIN_BLEND_MS), BLENDING)).toBeUndefined();
    });

    it('refuses a record whose bars near the boundary wander', () => {
        // Every other downbeat 60 ms late: a confident tempo with no steady bar to land on.
        const wandering = bars(120, 250, 200_000).map((t, i) => (i % 2 === 0 ? t : t + 60));
        expect(alignBlend(outgoing(120, 12_000, { downbeats: wandering }), incoming(120), BLENDING)).toBeUndefined();
    });
});

describe('gridNear', () => {
    it('fits through downbeats quantised to the tracker frames', () => {
        // Each bar line rounded to a 20 ms frame, as the sidecar reports them: the fitted line is far
        // closer to the true grid than any one downbeat is.
        const truth = bars(123, 1_000, 60_000);
        const framed = truth.map(t => Math.round(t / 20) * 20);
        const grid = gridNear(framed, 30_000, 123)!;
        expect(grid).toBeDefined();
        expect(grid.barMs).toBeCloseTo((60_000 / 123) * 4, 0);
        const at = downbeatAtOrAfter(grid, 30_000);
        const nearest = truth.reduce((best, t) => (Math.abs(t - at) < Math.abs(best - at) ? t : best));
        expect(Math.abs(at - nearest)).toBeLessThan(5);
    });

    it('tolerates a missed downbeat', () => {
        const missing = bars(120, 0, 40_000).filter((_, i) => i !== 5);
        expect(gridNear(missing, 20_000, 120)?.barMs).toBeCloseTo(2_000, 3);
    });

    it('accepts a bar of three beats', () => {
        expect(gridNear(bars(120, 0, 40_000, 3), 20_000, 120)?.barMs).toBeCloseTo(1_500, 3);
    });

    it('refuses a bar that is not three or four of the beats', () => {
        // Downbeats on every second beat: the half bar, or a tempo read at double.
        expect(gridNear(bars(120, 0, 40_000, 2), 20_000, 120)).toBeUndefined();
    });

    it('refuses too few downbeats to fit', () => {
        expect(gridNear([0, 2_000, 4_000], 2_000, 120)).toBeUndefined();
        expect(gridNear(undefined, 2_000, 120)).toBeUndefined();
    });
});

describe('downbeatAtOrAfter and downbeatAtOrBefore', () => {
    const grid = { barMs: 2_000, phaseMs: 500 };

    it('keep a point already on a bar line where it is', () => {
        expect(downbeatAtOrAfter(grid, 4_500)).toBe(4_500);
        expect(downbeatAtOrBefore(grid, 4_500)).toBe(4_500);
    });

    it('move a point between bar lines to the next and the previous one', () => {
        expect(downbeatAtOrAfter(grid, 4_600)).toBe(6_500);
        expect(downbeatAtOrBefore(grid, 4_600)).toBe(4_500);
    });
});
