import type { TrackAnalysis } from '@deadair/plugin-sdk';

/** The bottom and top of a curve, in dBFS. The analyzer's own floor is the one its cue points call silence. */
export const LOUDNESS_CURVE_FLOOR_DB = -60;
export const LOUDNESS_CURVE_CEILING_DB = 0;

/**
 * The most slices a stored curve may have. The analyzer sends a few hundred; this is the bound past
 * which an answer is not a curve for a console but something else, and is not kept.
 */
export const LOUDNESS_CURVE_MAX_SLICES = 2000;

/** A curve as `deadair.track_analysis` keeps it: the slices, and the decoded duration they divide. */
export interface StoredLoudnessCurve {
    loudnessCurve: number[];
    loudnessCurveSpanMs: number;
}

/**
 * Take the loudness curve out of an analysis, for its own columns, and the rest of `data` without it.
 *
 * Out of `data` because the readers that select `data` whole (the director, the crossfade, the
 * running order) have no use for it; see `0151_track_analysis_loudness_curve.sql`.
 *
 * **A curve that is not one is dropped, never the measurement.** It comes from a plugin, nothing on
 * air reads it, and the cue points beside it are what the station needs, so a malformed curve costs
 * the curve. It is malformed when it is not a list of whole numbers, or is empty or longer than
 * {@link LOUDNESS_CURVE_MAX_SLICES}, or when the analysis reports no duration to place it on. A
 * level outside -60 to 0 is clamped rather than refused, since a decibel past either end draws the
 * same bar.
 */
export function splitLoudnessCurve(result: Pick<TrackAnalysis, 'data' | 'durationMs'>): {
    data: Record<string, unknown>;
    curve?: StoredLoudnessCurve;
} {
    const { loudnessCurve, ...data } = result.data;
    const span = result.durationMs;

    if (!Array.isArray(loudnessCurve) || loudnessCurve.length === 0 || loudnessCurve.length > LOUDNESS_CURVE_MAX_SLICES) return { data };
    if (span === undefined || !Number.isInteger(span) || span <= 0) return { data };
    if (!loudnessCurve.every(level => Number.isInteger(level))) return { data };

    const levels = (loudnessCurve as number[]).map(level => Math.min(LOUDNESS_CURVE_CEILING_DB, Math.max(LOUDNESS_CURVE_FLOOR_DB, level)));
    return { data, curve: { loudnessCurve: levels, loudnessCurveSpanMs: span } };
}
