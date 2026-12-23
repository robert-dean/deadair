import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely';
import type { DB } from '../../src/modules/data/db.js';

/** A real Kysely over no database: every statement is compiled and kept, and every read answers nothing. */
export function recordingDb() {
    const statements: { sql: string; parameters: readonly unknown[] }[] = [];
    const db = new Kysely<DB>({
        dialect: {
            createAdapter: () => new PostgresAdapter(),
            createDriver: () => new DummyDriver(),
            createIntrospector: inner => new PostgresIntrospector(inner),
            createQueryCompiler: () => new PostgresQueryCompiler(),
        },
        log: event => void statements.push({ sql: event.query.sql, parameters: event.query.parameters }),
    });
    return { db, statements };
}
