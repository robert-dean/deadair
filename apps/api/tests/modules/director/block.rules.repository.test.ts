// The seasons' storage. What is pinned is that every statement is held to this station, that a season
// reads back with an empty show list dropped rather than passed through, and that a change or a removal
// of a season this station does not have says so.

import { Kysely, PostgresDialect, DummyDriver } from 'kysely';
import type { DatabaseConnection, Dialect, Driver, QueryResult } from 'kysely';
import { KyselyDefaultPlugins } from '@maroonedsoftware/kysely';
import { describe, expect, it } from 'vitest';

import { BlockRulesRepository } from '../../../src/modules/director/block.rules.repository.js';
import type { DB } from '../../../src/modules/data/db.js';
import type { StationIdentity } from '../../../src/modules/shared/station.identity.js';

interface Captured {
    sql: string;
    parameters: readonly unknown[];
}

function fakeDb(captured: Captured[], rows: Record<string, unknown>[] = [], affected = 0n): Kysely<DB> {
    const postgres = new PostgresDialect({ pool: {} as never });
    const connection: DatabaseConnection = {
        executeQuery: async compiled => {
            captured.push({ sql: compiled.sql, parameters: compiled.parameters });
            return { rows, numAffectedRows: affected } as QueryResult<never>;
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

const station = { stationKey: 'main' } as StationIdentity;
const row = { id: 's1', name: 'Christmas', genres: ['christmas'], season_from: '12-01', season_to: '12-26', slot_ids: [], enabled: true };
const draft = { name: ' Christmas ', genres: ['christmas'], seasonFrom: '12-01', seasonTo: '12-26', enabled: true };

describe('BlockRulesRepository seasons', () => {
    it("reads this station's seasons oldest first, an empty show list dropped", async () => {
        const captured: Captured[] = [];
        const seasons = await new BlockRulesRepository(fakeDb(captured, [row]), station).seasons();

        expect(captured[0]!.sql).toContain('from "deadair"."genre_seasons"');
        expect(captured[0]!.sql).toContain('order by "created_at" asc');
        expect(captured[0]!.parameters).toEqual(['main']);
        expect(seasons).toEqual([{ id: 's1', name: 'Christmas', genres: ['christmas'], seasonFrom: '12-01', seasonTo: '12-26', enabled: true }]);
    });

    it('keeps a show list that names shows', async () => {
        const seasons = await new BlockRulesRepository(fakeDb([], [{ ...row, slot_ids: ['breakfast'] }]), station).seasons();
        expect(seasons[0]!.slotIds).toEqual(['breakfast']);
    });

    it('writes a season for this station with its name trimmed and no shows as an empty list', async () => {
        const captured: Captured[] = [];
        await new BlockRulesRepository(fakeDb(captured, [row]), station).addSeason(draft);

        expect(captured[0]!.sql).toContain('insert into "deadair"."genre_seasons"');
        expect(captured[0]!.parameters).toContain('main');
        expect(captured[0]!.parameters).toContain('Christmas');
        expect(captured[0]!.parameters).toContainEqual([]);
    });

    it('answers undefined for a change to a season this station does not have', async () => {
        const captured: Captured[] = [];
        expect(await new BlockRulesRepository(fakeDb(captured), station).changeSeason('s9', draft)).toBeUndefined();
        expect(captured[0]!.sql).toContain('update "deadair"."genre_seasons"');
        expect(captured[0]!.sql).toContain('"station_key" = $');
    });

    it('says whether there was a season to remove', async () => {
        expect(await new BlockRulesRepository(fakeDb([], [], 1n), station).removeSeason('s1')).toBe(true);
        expect(await new BlockRulesRepository(fakeDb([], [], 0n), station).removeSeason('s9')).toBe(false);
    });
});

describe('BlockRulesRepository rules', () => {
    const stored = { id: 'r1', field: 'genre', value: 'christmas', modes: [], slot_ids: [], except_charts: false };

    it('reads back leaving charts alone only when the rule says so', async () => {
        const rows = [stored, { ...stored, id: 'r2', except_charts: true }];
        const rules = await new BlockRulesRepository(fakeDb([], rows), station).list();

        expect(rules).toEqual([
            { id: 'r1', field: 'genre', value: 'christmas' },
            { id: 'r2', field: 'genre', value: 'christmas', exceptCharts: true },
        ]);
    });

    it('writes the column either way, so a change can switch it back off', async () => {
        const captured: Captured[] = [];
        await new BlockRulesRepository(fakeDb(captured, [stored]), station).change('r1', { field: 'genre', value: 'christmas' });

        expect(captured[0]!.sql).toContain('"except_charts" = $');
        expect(captured[0]!.parameters).toContain(false);
    });
});
