import { describe, expect, it } from 'vitest';

import { BROADCAST_NAME_MAX, nameFromBrief } from '../../../src/modules/director/broadcast.name.js';

describe('nameFromBrief', () => {
    it('keeps a brief that already fits, whitespace tidied', () => {
        expect(nameFromBrief('  heavy   metal\nhits ')).toBe('heavy metal hits');
    });

    it('cuts a long brief at a word, with an ellipsis, inside the ceiling', () => {
        const brief = 'late night jazz with a lot of saxophone and nothing too busy, '.repeat(8);
        const name = nameFromBrief(brief);

        expect(name.length).toBeLessThanOrEqual(BROADCAST_NAME_MAX);
        expect(name.endsWith('…')).toBe(true);
        // Ends on a whole word from the brief, with no trailing comma before the ellipsis.
        expect(brief.startsWith(name.slice(0, -1))).toBe(true);
        expect(name).not.toMatch(/[\s,]…$/);
    });

    it('never leaves half of a two-unit character at a hard cut', () => {
        // 198 units, then emoji: the cut at 199 would otherwise land inside the first one.
        const name = nameFromBrief(`${'x'.repeat(198)}${'🎷'.repeat(20)}`);
        expect(name.length).toBeLessThanOrEqual(BROADCAST_NAME_MAX);
        expect(name).toBe(`${'x'.repeat(198)}…`);
        expect(name).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
    });

    it('cuts a brief with no space to cut at where it must', () => {
        const name = nameFromBrief('x'.repeat(400));
        expect(name).toHaveLength(BROADCAST_NAME_MAX);
        expect(name.endsWith('…')).toBe(true);
    });
});
