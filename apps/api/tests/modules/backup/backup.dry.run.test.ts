// The dry run is the one thing keeping a backup preview off the station: its rows go back with the
// savepoint, and the follow-ups its writes registered (a settings reload, a plugin reinit, a dislike
// sent to the director) are dropped with them. Held here against a real Kysely over a driver that
// records the statements, and a real AfterCommit.

import { describe, expect, it } from 'vitest';
import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely';
import { BackupDryRun } from '../../../src/modules/backup/backup.dry.run.js';
import { AfterCommit } from '../../../src/modules/data/after.commit.js';
import type { DB } from '../../../src/modules/data/db.js';

function harness() {
    const statements: string[] = [];
    const db = new Kysely<DB>({
        dialect: {
            createAdapter: () => new PostgresAdapter(),
            createDriver: () => new DummyDriver(),
            createIntrospector: inner => new PostgresIntrospector(inner),
            createQueryCompiler: () => new PostgresQueryCompiler(),
        },
        log: event => void statements.push(event.query.sql),
    });
    const afterCommit = new AfterCommit();
    const ran: string[] = [];
    afterCommit.add(async () => void ran.push('before the preview'));
    return { dryRun: new BackupDryRun(db, afterCommit), afterCommit, statements, ran };
}

const SAVEPOINT = ['savepoint backup_preview', 'rollback to savepoint backup_preview', 'release savepoint backup_preview'];

describe('BackupDryRun', () => {
    it('answers what the work answered, rolls its rows back, and drops what it registered to run after the commit', async () => {
        const { dryRun, afterCommit, statements, ran } = harness();

        const answer = await dryRun.run(async () => {
            statements.push('the import');
            afterCommit.add(async () => void ran.push('reload settings'));
            return 'report';
        });
        await afterCommit.run();

        expect(answer).toBe('report');
        expect(statements).toEqual([SAVEPOINT[0], 'the import', SAVEPOINT[1], SAVEPOINT[2]]);
        expect(ran).toEqual(['before the preview']);
    });

    it('does the same when the work throws, and passes the throw on', async () => {
        const { dryRun, afterCommit, statements, ran } = harness();

        await expect(
            dryRun.run(async () => {
                afterCommit.add(async () => void ran.push('reinit a plugin'));
                throw new Error('refused');
            }),
        ).rejects.toThrow('refused');
        await afterCommit.run();

        expect(statements).toEqual(SAVEPOINT);
        expect(ran).toEqual(['before the preview']);
    });
});
