// What soft decay changed about the notebook's reads and writes. The rule itself is one statement and
// was proven against a migrated database when it was written (a model note with two dislikes rests;
// one liked as often, an operator's own, one disliked before its last edit, and one with a single
// dislike do not). What is pinned here is each clause that decides that, so a later edit to the
// statement that drops one fails here rather than on air.

import { Kysely, PostgresDialect, DummyDriver } from 'kysely';
import type { DatabaseConnection, Dialect, Driver, QueryResult } from 'kysely';
import { KyselyDefaultPlugins } from '@maroonedsoftware/kysely';
import { describe, expect, it } from 'vitest';

import { PersonaNotesRepository } from '../../../src/modules/personas/persona.notes.repository.js';
import type { DB } from '../../../src/modules/data/db.js';
import type { StationIdentity } from '../../../src/modules/shared/station.identity.js';

const STATION = 'a-station';

interface Captured {
    statements: { sql: string; parameters: readonly unknown[] }[];
}

/** A database that compiles for real and answers with rows somebody chose, per statement. */
function fakeDb(answers: unknown[][], captured: Captured): Kysely<DB> {
    const postgres = new PostgresDialect({ pool: {} as never });
    let at = 0;

    const connection: DatabaseConnection = {
        executeQuery: async compiled => {
            captured.statements.push({ sql: compiled.sql, parameters: compiled.parameters });
            return { rows: answers[at++] ?? [], numAffectedRows: 1n } as QueryResult<never>;
        },
        streamQuery: () => {
            throw new Error('nothing here streams');
        },
    };

    const driver: Driver = Object.assign(new DummyDriver(), { acquireConnection: async () => connection });
    const dialect: Dialect = {
        createAdapter: () => postgres.createAdapter(),
        createIntrospector: db => postgres.createIntrospector(db),
        createQueryCompiler: () => postgres.createQueryCompiler(),
        createDriver: () => driver,
    };

    return new Kysely<DB>({ dialect, plugins: [...KyselyDefaultPlugins] });
}

const over = (answers: unknown[][] = []) => {
    const captured: Captured = { statements: [] };
    const identity = { stationKey: STATION, current: () => undefined } as unknown as StationIdentity;
    return { repository: new PersonaNotesRepository(fakeDb(answers, captured), identity), captured };
};

const flat = (sql: string) => sql.replace(/\s+/g, ' ');

describe('PersonaNotesRepository and soft decay', () => {
    it('reads no rested note into a prompt, of either kind', async () => {
        const { repository, captured } = over();

        await repository.forPrompt('pirate');

        expect(captured.statements).toHaveLength(2);
        for (const read of captured.statements) expect(read.sql).toContain('"rested_at" is null');
    });

    it('wakes a rested note when the operator sets its state or edits its words', async () => {
        const { repository, captured } = over();

        await repository.setState('n1', 'active');
        await repository.update('n1', 'calls the listener a shipmate');

        for (const write of captured.statements) {
            expect(write.sql).toContain('"rested_at" = $');
            expect(write.parameters).toContain(null);
            // Moving `updated_at` is what restarts the count: only breaks after this are held against it.
            expect(write.sql).toContain('"updated_at" = now()');
        }
    });

    it('un-rests what a rollback reaches back past', async () => {
        const { repository, captured } = over();

        await repository.rollbackAfter('pirate', '2026-12-01 00:00:00+00');

        expect(
            captured.statements.some(statement => flat(statement.sql).includes('set "rested_at" = $') && statement.sql.includes('rested_at >')),
        ).toBe(true);
    });

    describe('restDisliked', () => {
        it('rests only a model note in use, disliked often enough and more than it was liked', async () => {
            const { repository, captured } = over([[{ id: 'n1', personaKey: 'pirate', kind: 'trait', disliked: '2', liked: '0' }]]);

            const rested = await repository.restDisliked(2);

            expect(rested).toEqual([{ id: 'n1', personaKey: 'pirate', kind: 'trait', disliked: 2, liked: 0 }]);
            const sql = flat(captured.statements[0]!.sql);
            expect(sql).toContain("note.origin = 'model'");
            expect(sql).toContain("note.state = 'active'");
            expect(sql).toContain('note.rested_at is null');
            expect(sql).toContain('judged.disliked > judged.liked');
            expect(sql).toMatch(/judged\.disliked >= \$\d+/);
            expect(captured.statements[0]!.parameters).toContain(2);
        });

        it('counts only breaks written after the note was last touched, and only this station’s', async () => {
            const { repository, captured } = over([[]]);

            await repository.restDisliked(2);

            const { sql, parameters } = captured.statements[0]!;
            expect(flat(sql)).toContain('said.created_at > note.updated_at');
            expect(parameters.filter(value => value === STATION).length).toBeGreaterThanOrEqual(3);
        });
    });
});
