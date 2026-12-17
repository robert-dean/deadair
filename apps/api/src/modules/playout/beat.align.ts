/**
 * A blend that starts on a downbeat of both records, so the two pulses meet rather than flam.
 *
 * The rung above the plain fade in [crossfades](https://github.com/robert-dean/deadair/discussions/11)
 * was designed as a beat MATCH: line the grids up, then nudge one record's tempo through the overlap
 * with a time-stretch that keeps the pitch. That cannot be built on the pinned Liquidsoap. Its stretch
 * runs on a clock of its own, which a transition's sources will not unify with, and the output stops at
 * the boundary. `stream/beatmatch.check.liq` records the refusal.
 *
 * What is left needs no engine at all, only cue points. The player already starts the overlap where
 * the outgoing record has `blend` left before its `cue_out`, and plays the incoming record from its
 * `cue_in`. So this moves the one to put a downbeat at the start of the overlap, the other to start the
 * incoming record on its own downbeat, and sizes the overlap in whole bars. Measured in the pinned image
 * (`stream/beatmatch.check.py`), two grids lined up that way land within one frame of each other,
 * -6 to +20 ms, wherever the boundary falls.
 *
 * **With no stretch, a tempo gap is drift, and it is the gate.** Two records 0.5% apart drift 35 ms over
 * eight seconds, which is a flam anybody hears. So the blend is never longer than the gap allows for
 * {@link ALIGN_DRIFT_MS} of drift, and a pair whose gap leaves less than {@link ALIGN_MIN_BLEND_MS} is
 * not aligned at all. In practice that is a gap under about two thirds of a percent.
 *
 * **Every refusal is `undefined`, and `undefined` is the plain blend.** Missing or doubtful evidence
 * degrades to the boundary the station already makes; it is never guessed at. A tempo from a tag or a
 * provider is not evidence here, because {@link MeasuredBeats} is only ever filled from the sidecar's
 * measurement.
 *
 * Pure and unit-tested for the reason `crossfade.ts` beside it is: what this returns rides an annotation
 * into a player that will not complain about it.
 */

import { MAX_BLEND_MS, blendFor, type BlendRules, type MeasuredCuePoints } from './crossfade.js';

/**
 * A record's pulse as the sidecar measured it. The same three fields as the plugin SDK's `TrackBeats`,
 * kept narrow so a test can ask a question about a grid without building a rundown item.
 */
export interface MeasuredBeats {
    /** Beats a minute. Octave-ambiguous: a 63 and a 126 can be the same pulse. */
    bpm?: number;
    /** How far to trust {@link bpm}, from 0 to 1. */
    beatConfidence?: number;
    /** Where each bar starts, in integer milliseconds into the file, as the cue points are. */
    downbeats?: readonly number[];
}

/** One side of a boundary, as this file needs it. */
export type AlignableRecord = MeasuredCuePoints & MeasuredBeats;

/** What lining a boundary up changes, all in milliseconds. */
export interface BeatAlignment {
    /** The overlap, a whole number of the outgoing record's bars. */
    blendMs: number;
    /** Where the outgoing record now stops, a downbeat plus {@link blendMs}. */
    outgoingCueOutMs: number;
    /** Where the incoming record now starts: its first downbeat at or after its measured cue in. */
    incomingCueInMs: number;
}

/**
 * The confidence both records need before their beats are acted on.
 *
 * Set from the live library on 2026-12-17, against two proxies for a true tempo: 118 records whose
 * Wikipedia article gives one, and whether each record's downbeats make a regular bar of 3 or 4 beats.
 * The band from 0.55 to 0.7 held the real misses (a record measured at 185 that is 52, one at 216 that
 * is 184) and a regular bar on 80% of records against 87 to 93% above it. #11's own starting point was
 * 0.55.
 */
export const ALIGN_MIN_CONFIDENCE = 0.7;

/** A tempo outside this the sidecar does not report, and nothing here would trust if it did. */
export const ALIGN_MIN_BPM = 40;
export const ALIGN_MAX_BPM = 220;

/**
 * The most the two grids may drift apart over the overlap, from the tempo gap alone.
 *
 * On top of up to a frame (20 ms) of offset at the start that the app cannot control. A flam between two
 * kicks is heard from somewhere around 20 to 30 ms, so this keeps the worst case near that.
 */
export const ALIGN_DRIFT_MS = 20;

/**
 * The shortest overlap worth lining up. The filtered handover's own floor, for the same reason: a
 * shorter blend is over before anybody hears two records in time.
 */
export const ALIGN_MIN_BLEND_MS = 3_000;

/** How far either side of a point the downbeats that describe its bars are read from. */
export const GRID_WINDOW_MS = 16_000;

/** The fewest downbeats a local grid is fitted to. Fewer is a guess at a bar, not a measurement of one. */
export const GRID_MIN_POINTS = 4;

/**
 * How far the downbeats may sit from their fitted grid, as a root mean square.
 *
 * The tracker answers in 20 ms frames, so a perfectly steady record scatters about 6 ms. A record whose
 * bars wander further than this has no grid to line up, whatever its confidence says.
 */
export const GRID_MAX_SCATTER_MS = 15;

/** How far a bar may be from a whole 3 or 4 beats, as a fraction of a beat. */
const BAR_TOLERANCE = 0.15;

/** A run of bars near one point in a record: downbeat `k` falls at `phaseMs + k * barMs`. */
export interface BarGrid {
    barMs: number;
    phaseMs: number;
}

/**
 * The overlap and cue points that line up the boundary between two records, or `undefined` for the
 * plain blend.
 *
 * Refuses, in order of what is cheapest to know: a boundary that would not blend anyway (an album, an
 * unmeasured side, a pair too short; see {@link blendFor}), a side whose tempo is unmeasured, doubtful or
 * out of range, a side whose bars near the boundary do not make a regular grid, and a pair whose tempo
 * gap leaves less than {@link ALIGN_MIN_BLEND_MS} for {@link ALIGN_DRIFT_MS} of drift.
 *
 * Never longer than the plain blend's own ceiling, `min(outro, intro)`, so lining a boundary up can never
 * eat a cold opening either, and never starting before the plain blend would have: the overlap only ever
 * moves inside the one the station would have made. The outgoing record stops up to a bar earlier than it would have, inside its
 * measured outro, and the incoming one starts up to a bar later, inside its measured intro.
 */
export function alignBlend(outgoing: AlignableRecord, incoming: AlignableRecord, rules: BlendRules): BeatAlignment | undefined {
    const plainMs = blendFor(outgoing, incoming, rules);
    if (plainMs === 0) return undefined;

    const outTempo = trustedBpm(outgoing);
    const inTempo = trustedBpm(incoming);
    if (outTempo === undefined || inTempo === undefined) return undefined;

    // `blendFor` answered, so all four points are present on both sides.
    const { outroStartMs, cueOutMs } = outgoing as Required<MeasuredCuePoints>;
    const { cueInMs, introEndMs } = incoming as Required<MeasuredCuePoints>;

    const inGrid = gridNear(incoming.downbeats, cueInMs, inTempo);
    const outGrid = gridNear(outgoing.downbeats, cueOutMs, outTempo);
    if (inGrid === undefined || outGrid === undefined) return undefined;

    const incomingCueInMs = downbeatAtOrAfter(inGrid, cueInMs);
    if (incomingCueInMs >= introEndMs) return undefined;

    const gap = tempoGap(outTempo, inTempo);
    const driftLimit = gap === 0 ? Infinity : ALIGN_DRIFT_MS / gap;
    const ceiling = Math.min(cueOutMs - outroStartMs, introEndMs - incomingCueInMs, MAX_BLEND_MS, driftLimit);

    // The latest downbeat with a whole number of bars after it before the measured cue out, trying fewer
    // bars when the start would fall before the outro does, or before the plain blend would have begun: a
    // talk-up on the next record was timed from that hand-over, and starting earlier would put its voice
    // over the end of this one's singing.
    for (let bars = Math.floor(ceiling / outGrid.barMs); bars >= 1; bars--) {
        const blendMs = bars * outGrid.barMs;
        if (blendMs < ALIGN_MIN_BLEND_MS) return undefined;
        const start = downbeatAtOrBefore(outGrid, cueOutMs - blendMs);
        if (start < outroStartMs || start < cueOutMs - plainMs) continue;
        return { blendMs: Math.round(blendMs), outgoingCueOutMs: Math.round(start + blendMs), incomingCueInMs: Math.round(incomingCueInMs) };
    }
    return undefined;
}

/**
 * How far apart two tempos are, as a fraction, counted the way a DJ counts them: a 63 against a 126 is
 * the same pulse, and a naive ratio would call it double.
 */
export function tempoGap(a: number, b: number): number {
    let ratio = b / a;
    while (ratio > Math.SQRT2) ratio /= 2;
    while (ratio < Math.SQRT1_2) ratio *= 2;
    return Math.abs(ratio - 1);
}

/**
 * The regular run of bars around `atMs`, fitted to the downbeats near it, or `undefined` when there is
 * none to trust.
 *
 * Fitted rather than read off one downbeat because one downbeat is up to half a 20 ms frame off, and a
 * least-squares line through a dozen of them is not. Refuses a bar that is not 3 or 4 of the record's
 * beats, which is how a downbeat track that has fallen onto the half bar, or an octave error in the
 * tempo, shows itself.
 */
export function gridNear(downbeats: readonly number[] | undefined, atMs: number, bpm: number): BarGrid | undefined {
    if (downbeats === undefined) return undefined;
    const near = downbeats.filter(t => Number.isFinite(t) && Math.abs(t - atMs) <= GRID_WINDOW_MS).sort((x, y) => x - y);
    if (near.length < GRID_MIN_POINTS) return undefined;

    const gaps = near.slice(1).map((t, i) => t - near[i]!);
    const guess = median(gaps);
    if (!(guess > 0)) return undefined;

    const beatMs = 60_000 / bpm;
    const beats = guess / beatMs;
    const whole = Math.round(beats);
    if ((whole !== 3 && whole !== 4) || Math.abs(beats - whole) > BAR_TOLERANCE) return undefined;

    // Number each downbeat by its bar from the first, so a missed one is a gap in the numbering rather
    // than a bar twice as long.
    const first = near[0]!;
    const indices = near.map(t => Math.round((t - first) / guess));
    if (new Set(indices).size !== indices.length) return undefined;

    const n = near.length;
    const meanK = indices.reduce((sum, k) => sum + k, 0) / n;
    const meanT = near.reduce((sum, t) => sum + t, 0) / n;
    let covariance = 0;
    let variance = 0;
    for (let i = 0; i < n; i++) {
        covariance += (indices[i]! - meanK) * (near[i]! - meanT);
        variance += (indices[i]! - meanK) ** 2;
    }
    if (variance === 0) return undefined;
    const barMs = covariance / variance;
    const phaseMs = meanT - barMs * meanK;

    const scatter = Math.sqrt(near.reduce((sum, t, i) => sum + (t - (phaseMs + barMs * indices[i]!)) ** 2, 0) / n);
    if (scatter > GRID_MAX_SCATTER_MS) return undefined;

    return { barMs, phaseMs };
}

/** The first bar line of the grid at or after `ms`. */
export function downbeatAtOrAfter({ barMs, phaseMs }: BarGrid, ms: number): number {
    return phaseMs + Math.ceil((ms - phaseMs) / barMs - 1e-9) * barMs;
}

/** The last bar line of the grid at or before `ms`. */
export function downbeatAtOrBefore({ barMs, phaseMs }: BarGrid, ms: number): number {
    return phaseMs + Math.floor((ms - phaseMs) / barMs + 1e-9) * barMs;
}

/** The record's tempo when it may be acted on, and nothing otherwise. */
export function trustedBpm({ bpm, beatConfidence }: MeasuredBeats): number | undefined {
    if (bpm === undefined || beatConfidence === undefined || !Number.isFinite(bpm) || !Number.isFinite(beatConfidence)) return undefined;
    if (beatConfidence < ALIGN_MIN_CONFIDENCE) return undefined;
    if (bpm < ALIGN_MIN_BPM || bpm > ALIGN_MAX_BPM) return undefined;
    return bpm;
}

function median(values: readonly number[]): number {
    const sorted = [...values].sort((x, y) => x - y);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}
