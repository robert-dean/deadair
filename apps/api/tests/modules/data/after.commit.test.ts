// What a request registers to run once it commits, and the seam that takes back what a rolled-back
// savepoint registered.

import { describe, expect, it } from 'vitest';
import { AfterCommit } from '../../../src/modules/data/after.commit.js';

describe('AfterCommit', () => {
    it('forgets what was registered after a checkpoint and keeps what came before it', async () => {
        const afterCommit = new AfterCommit();
        const ran: string[] = [];
        afterCommit.add(async () => void ran.push('kept'));
        const mark = afterCommit.checkpoint();
        afterCommit.add(async () => void ran.push('rolled back'));
        afterCommit.discardSince(mark);
        afterCommit.add(async () => void ran.push('after'));

        await afterCommit.run();
        expect(ran).toEqual(['kept', 'after']);
    });
});
