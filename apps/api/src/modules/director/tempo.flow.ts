import { trustedBpm, tempoGap, type MeasuredBeats } from '#modules/playout/beat.align.js';
import type { RotationCandidate } from './rotation.rules.js';
import { sameAct } from './rotation.keys.js';

/**
 * Whether a batch is put in an order that walks between close tempos, inside the freedom the rotation
 * rules leave. Off by default; read through `settingIsOn` at each resolve. See {@link flowByTempo}.
 */
export const TEMPO_FLOW_KEY = 'rotation.tempoFlow';
export const DEFAULT_TEMPO_FLOW = false;

/**
 * The batch reordered so each record is followed by the one closest to it in tempo, where both are
 * measured and trusted.
 *
 * A greedy walk, and it does not need to be better than that: what it avoids is the jarring pair rather
 * than the imperfect one. Distance is `tempoGap`, so half and double time count as the same pulse, which
 * is how the beat-aligned blend (`playout/beat.align.ts`) reads it too: a pair this brings together is a
 * pair that blend can line up.
 *
 * **A record with no trusted tempo keeps its place, and splits the walk there.** Sorting it on a default
 * would let one confident number drag an unmeasured record across the hour, and a low-confidence reading
 * is no opinion rather than a value. So only runs of measured records between two such fixed points are
 * reordered, and the first of each run stays where it was.
 *
 * **Taste never beats a rule.** It runs on an order `spaceArtists` has already made, and it never puts an
 * act next to itself: a run it cannot walk without doing so, at either end, is left exactly as it came.
 * The artist cooldown and the show's mix flow are judged after it, on the order it hands back.
 */
export function flowByTempo<T extends RotationCandidate & MeasuredBeats>(batch: readonly T[]): T[] {
    const out: T[] = [];
    let index = 0;
    while (index < batch.length) {
        if (trustedBpm(batch[index]!) === undefined) {
            out.push(batch[index]!);
            index++;
            continue;
        }
        let end = index;
        while (end < batch.length && trustedBpm(batch[end]!) !== undefined) end++;
        out.push(...walkRun(batch.slice(index, end), batch[end]));
        index = end;
    }
    return out;
}

/** One run of measured records, its head kept in place; `after` is the fixed record that follows it, if any. */
function walkRun<T extends RotationCandidate & MeasuredBeats>(run: readonly T[], after: T | undefined): readonly T[] {
    if (run.length < 3) return run;
    const pending = run.slice(1);
    const walked: T[] = [run[0]!];
    while (pending.length > 0) {
        const previous = walked[walked.length - 1]!;
        const last = pending.length === 1;
        let pick = -1;
        let best = Infinity;
        pending.forEach((candidate, position) => {
            if (sameAct(candidate, previous)) return;
            if (last && after !== undefined && sameAct(candidate, after)) return;
            const gap = tempoGap(trustedBpm(previous)!, trustedBpm(candidate)!);
            if (gap < best) {
                best = gap;
                pick = position;
            }
        });
        // Nothing left can follow without an act meeting itself: the rules' order stands.
        if (pick < 0) return run;
        walked.push(pending.splice(pick, 1)[0]!);
    }
    return walked;
}
