import { Injectable } from 'injectkit';
import { Kysely, sql } from 'kysely';
import { AfterCommit } from '#modules/data/after.commit.js';
import type { DB } from '#modules/data/db.js';

/**
 * Runs work inside the request's transaction and then takes it back.
 *
 * This is what makes the backup preview the import itself rather than a second reading of the file.
 * The parts of a backup depend on each other: a show names its host by key, and the host may be a
 * character the same file creates. A preview built from each part's own planner reads every part
 * against the station as it stands, so it would report that host missing while the import found it.
 * Running the import and rolling back to a savepoint answers with exactly what the import would do,
 * because it is the same code on the same rows.
 *
 * Two things go back with the savepoint. The rows, which Postgres takes care of, and the work those
 * writes registered on {@link AfterCommit}, which nothing else would: a settings reload or a plugin
 * reinit over writes that were never kept.
 *
 * A savepoint needs a transaction around it, which every request here has (`audit.context.middleware`).
 */
@Injectable()
export class BackupDryRun {
    constructor(
        private readonly db: Kysely<DB>,
        private readonly afterCommit: AfterCommit,
    ) {}

    /** Answers what `work` answered, having kept none of what it wrote. A throw is passed on, also with nothing kept. */
    async run<T>(work: () => Promise<T>): Promise<T> {
        const mark = this.afterCommit.checkpoint();
        await sql`savepoint backup_preview`.execute(this.db);
        try {
            return await work();
        } finally {
            await sql`rollback to savepoint backup_preview`.execute(this.db);
            await sql`release savepoint backup_preview`.execute(this.db);
            this.afterCommit.discardSince(mark);
        }
    }
}
