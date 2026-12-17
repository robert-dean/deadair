import { describe, expect, it } from 'vitest';

import { flowByTempo } from '../../../src/modules/director/tempo.flow.js';

type Rec = { id: string; artistKey: string; songKey: string; bpm?: number; beatConfidence?: number };

const rec = (id: string, bpm: number | undefined, artistKey = id, beatConfidence = 0.9): Rec => ({
    id,
    artistKey,
    songKey: `${id}-song`,
    ...(bpm === undefined ? {} : { bpm, beatConfidence }),
});
const ids = (batch: readonly Rec[]): string[] => batch.map(entry => entry.id);

describe('flowByTempo', () => {
    it('walks from the first record to the closest tempo each time', () => {
        const batch = [rec('a', 120), rec('b', 90), rec('c', 121), rec('d', 92), rec('e', 124)];
        expect(ids(flowByTempo(batch))).toEqual(['a', 'c', 'e', 'd', 'b']);
    });

    it('counts half and double time as the same pulse', () => {
        const batch = [rec('a', 120), rec('b', 100), rec('c', 60.5)];
        expect(ids(flowByTempo(batch))).toEqual(['a', 'c', 'b']);
    });

    it('keeps a record with no trusted tempo where it was, and walks each side of it alone', () => {
        const batch = [rec('a', 120), rec('b', 90), rec('c', 121), rec('x', undefined), rec('d', 100), rec('e', 80), rec('f', 99)];
        expect(ids(flowByTempo(batch))).toEqual(['a', 'c', 'b', 'x', 'd', 'f', 'e']);
    });

    it('reads a low-confidence tempo as no opinion', () => {
        const batch = [rec('a', 120), rec('b', 90), rec('c', 121, 'c', 0.5), rec('d', 119)];
        expect(ids(flowByTempo(batch))).toEqual(['a', 'b', 'c', 'd']);
    });

    it('never puts an act beside itself', () => {
        // c is closest to a, but it is a's artist again; d is the next closest.
        const batch = [rec('a', 120, 'one'), rec('b', 90, 'two'), rec('c', 120.5, 'one'), rec('d', 118, 'three')];
        expect(ids(flowByTempo(batch))).toEqual(['a', 'd', 'c', 'b']);
    });

    it('leaves a run alone when walking it would end beside the same act as the record after it', () => {
        const batch = [rec('a', 120, 'one'), rec('b', 121, 'two'), rec('c', 90, 'three'), rec('x', undefined, 'three')];
        expect(ids(flowByTempo(batch))).toEqual(['a', 'b', 'c', 'x']);
    });

    it('leaves a run of two, and a batch with nothing measured, exactly as it came', () => {
        expect(ids(flowByTempo([rec('a', 120), rec('b', 90)]))).toEqual(['a', 'b']);
        expect(ids(flowByTempo([rec('a', undefined), rec('b', undefined), rec('c', undefined)]))).toEqual(['a', 'b', 'c']);
    });
});
