// The walk's queue is one query, and the defect this pins was a state that query never named: a
// measurement the analyzer marked incomplete is a SUCCESSFUL row (`analyzed_at` set, `failed_at`
// null), so neither the stale-schema branch nor the failure branch picked it up, and since the
// trusted read ignores it too, the record aired forever with no levelling and no cue points. Only
// the SQL matters here, so it is compiled for real against a dummy driver and inspected.

import { Kysely, PostgresDialect, DummyDriver } from 'kysely';
import type { DatabaseConnection, Dialect, Driver, QueryResult } from 'kysely';
import { KyselyDefaultPlugins } from '@maroonedsoftware/kysely';
import { describe, expect, it, vi } from 'vitest';

import { ANALYSIS_REFETCH_AFTER_MS, ANALYSIS_RETRY_AFTER_MS, AnalysisRepository } from '../../../src/modules/analysis/analysis.repository.js';
import type { DB } from '../../../src/modules/data/db.js';

interface Captured {
    statements: { sql: string; parameters: readonly unknown[] }[];
}

/** A database that compiles the statement for real and answers with no rows, since only the SQL matters here. */
function fakeDb(captured: Captured, rows: unknown[] = []): Kysely<DB> {
    const postgres = new PostgresDialect({ pool: {} as never });

    const connection: DatabaseConnection = {
        executeQuery: async compiled => {
            captured.statements.push({ sql: compiled.sql, parameters: compiled.parameters });
            return { rows } as QueryResult<never>;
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

/** The walk's statement with its whitespace folded, so an assertion is about the SQL rather than its layout. */
async function walkStatement(): Promise<{ sql: string; parameters: readonly unknown[] }> {
    const captured: Captured = { statements: [] };
    await new AnalysisRepository(fakeDb(captured)).listTracksNeedingAnalysis(1, 50);

    const [statement] = captured.statements;
    if (statement === undefined) throw new Error('the walk sent no statement');
    return { sql: statement.sql.replace(/\s+/g, ' '), parameters: statement.parameters };
}

describe('AnalysisRepository.listTracksNeedingAnalysis', () => {
    it('queues a measurement of part of a file, not only a failure', async () => {
        const { sql } = await walkStatement();

        expect(sql).toContain('a.analyzed_at is not null and not a.complete');
    });

    it('waits at least the refetch interval before measuring an incomplete row again', async () => {
        const { sql, parameters } = await walkStatement();

        // The floor is the same hour a `truncated` failure waits, which is usually the same cut transfer.
        expect(sql).toMatch(/not a\.complete and a\.analyzed_at < now\(\) - least\(greatest\(make_interval\(secs => \$\d+::double precision\)/);
        expect(parameters).toContain(ANALYSIS_REFETCH_AFTER_MS / 1000);
    });

    it('doubles the wait from the row age and caps it at the long retry, so a short-forever record is bounded', async () => {
        const { sql, parameters } = await walkStatement();

        // Doubling: each retry waits as long as the row has existed, since the table keeps no attempt count.
        expect(sql).toContain('a.analyzed_at - a.created_at');
        // Capped at the day an undecodable file waits, so a provider whose length claim is permanently
        // wrong costs one attempt a day rather than one an hour, and an old row's first retry is not months away.
        expect(sql).toMatch(/a\.analyzed_at - a\.created_at\), make_interval\(secs => \$\d+::double precision\)\)\)/);
        expect(parameters).toContain(ANALYSIS_RETRY_AFTER_MS / 1000);
    });

    it('keeps the stale-schema and failure branches, and the local-first order', async () => {
        const { sql } = await walkStatement();

        expect(sql).toContain('a.track_id is null');
        expect(sql).toContain('a.schema_version <');
        expect(sql).toContain("a.failure_code in ('unfetchable', 'truncated')");
        expect(sql).toContain('src.is_local desc, t.created_at asc');
    });
});

describe('AnalysisRepository.trackNeedingAnalysisFor', () => {
    async function oneStatement(rows: unknown[] = []) {
        const captured: Captured = { statements: [] };
        const track = await new AnalysisRepository(fakeDb(captured, rows)).trackNeedingAnalysisFor('source-9', 1);
        const [statement] = captured.statements;
        if (statement === undefined) throw new Error('the lookup sent no statement');
        return { track, sql: statement.sql.replace(/\s+/g, ' '), parameters: statement.parameters };
    }

    // The point of sharing the statement: the per-track job is due exactly when the walk would be.
    it("asks the walk's own question, held to the track behind the binding", async () => {
        const { sql, parameters } = await oneStatement();
        const walk = await walkStatement();

        expect(sql).toMatch(/and t\.id = \(select own\.track_id from deadair\.track_sources own where own\.id = \$1\)/);
        expect(parameters[0]).toBe('source-9');
        expect(sql.replace(/and t\.id = \(select own\.track_id from deadair\.track_sources own where own\.id = \$1\) /, '')).toBe(
            walk.sql.replace(/\$(\d+)/g, (_, n: string) => `$${Number(n) + 1}`),
        );
    });

    it('answers nothing when the track is not due, which is a measured one', async () => {
        const { track } = await oneStatement([]);

        expect(track).toBeUndefined();
    });

    it('answers the track and the binding the walk would measure', async () => {
        const { track } = await oneStatement([
            {
                trackId: 'track-9',
                title: 'A Record',
                artistName: 'An Artist',
                pluginId: 'deadair.navidrome',
                externalId: 'nd-9',
                durationMs: 200_000,
            },
        ]);

        expect(track).toEqual({
            trackId: 'track-9',
            title: 'A Record',
            artistName: 'An Artist',
            pluginId: 'deadair.navidrome',
            externalId: 'nd-9',
            durationMs: 200_000,
        });
    });
});

describe('a re-measure', () => {
    it('leaves a stale row out of the queue for a day after a failed try', async () => {
        const { sql, parameters } = await walkStatement();

        expect(sql).toMatch(/a\.schema_version < \$\d+ and \(a\.remeasure_failed_at is null or a\.remeasure_failed_at < now\(\) - make_interval/);
        expect(parameters).toContain(ANALYSIS_RETRY_AFTER_MS / 1000);
    });

    it('puts a record with no whole measurement ahead of every record that has one', async () => {
        const { sql } = await walkStatement();

        expect(sql).toContain('order by coalesce(a.analyzed_at is not null and a.complete, false) asc, src.is_local desc');
    });

    /** Statements sent, with the update answering as a row that does or does not hold a whole measurement. */
    async function writing(holdsWhole: boolean, write: (repository: AnalysisRepository) => Promise<void>): Promise<string[]> {
        const captured: Captured = { statements: [] };
        const db = fakeDb(captured);
        const repository = new AnalysisRepository(db);
        vi.spyOn(db.getExecutor(), 'executeQuery').mockImplementation(async compiled => {
            captured.statements.push({ sql: compiled.sql, parameters: compiled.parameters });
            const updating = compiled.sql.startsWith('update');
            return { rows: [], numAffectedRows: updating && holdsWhole ? 1n : 0n } as never;
        });
        await write(repository);
        return captured.statements.map(statement => statement.sql.split(' ').slice(0, 2).join(' '));
    }

    const whole = { schemaVersion: 2, complete: true, data: { cueIn: 0, introEnd: 1, outroStart: 2, cueOut: 3 } };

    it('keeps a whole measurement when a failure comes back', async () => {
        const sent = await writing(true, repository => repository.recordFailure('t', 'p', 'the fetch failed', 'unfetchable'));

        expect(sent).toEqual(['update "deadair"."track_analysis"']);
    });

    it('keeps a whole measurement when only part of the file comes back', async () => {
        const sent = await writing(true, repository => repository.recordAnalysis('t', 'p', { ...whole, complete: false }));

        expect(sent).toEqual(['update "deadair"."track_analysis"']);
    });

    it('records the failure of a record with nothing to keep', async () => {
        const sent = await writing(false, repository => repository.recordFailure('t', 'p', 'the fetch failed', 'unfetchable'));

        expect(sent).toEqual(['update "deadair"."track_analysis"', 'insert into']);
    });

    it('writes a whole answer without asking', async () => {
        const sent = await writing(true, repository => repository.recordAnalysis('t', 'p', whole));

        expect(sent).toEqual(['insert into']);
    });
});

describe('AnalysisRepository.stateFor', () => {
    const stateFor = (row: Record<string, unknown>) => new AnalysisRepository(fakeDb({ statements: [] }, [row])).stateFor('t-1');

    it('carries the tempo where the row has one, and leaves it out where it has not', async () => {
        const measured = await stateFor({ schemaVersion: 1, complete: true, analyzedAt: new Date(), bpm: 117.1, beatConfidence: 0.99 });
        const older = await stateFor({ schemaVersion: 1, complete: true, analyzedAt: new Date(), bpm: null, beatConfidence: null });

        expect(measured).toMatchObject({ bpm: 117.1, beatConfidence: 0.99 });
        expect(older).not.toHaveProperty('bpm');
        expect(older).not.toHaveProperty('beatConfidence');
    });

    it('carries the brightness where the row has one, and leaves it out where it has not', async () => {
        const measured = await stateFor({ schemaVersion: 1, complete: true, analyzedAt: new Date(), brightnessHz: 812.4 });
        const older = await stateFor({ schemaVersion: 1, complete: true, analyzedAt: new Date(), brightnessHz: null });

        expect(measured).toMatchObject({ brightnessHz: 812.4 });
        expect(older).not.toHaveProperty('brightnessHz');
    });

    it('reports the kind of a failure the walk stored', async () => {
        const state = await stateFor({ schemaVersion: 1, complete: false, failedAt: '2026-10-23T03:12:00Z', failureCode: 'unfetchable' });

        expect(state).toMatchObject({ failureCode: 'unfetchable' });
    });

    it('reads a failure stored before the kind was kept as undecodable, the clock it is retried on', async () => {
        const state = await stateFor({ schemaVersion: 1, complete: false, failedAt: '2026-10-23T03:12:00Z', failureCode: undefined });

        expect(state).toMatchObject({ failureCode: 'undecodable' });
    });

    it('carries no kind at all for a measurement that worked', async () => {
        const state = await stateFor({ schemaVersion: 1, complete: true, analyzedAt: '2026-10-23T03:12:00Z', failureCode: undefined });

        expect(state).not.toHaveProperty('failureCode');
    });
});

describe('AnalysisRepository energy reads', () => {
    const even = (from: number, to: number): number[] => Array.from({ length: 101 }, (_, index) => from + ((to - from) * index) / 100);

    it('ranks the library by the trusted rows only, and skips a row without the figure', async () => {
        const captured: Captured = { statements: [] };
        await new AnalysisRepository(fakeDb(captured, [{}])).energyDistributions(1);

        const sql = captured.statements[0]!.sql.replace(/\s+/g, ' ');
        expect(sql).toContain('where analyzed_at is not null and complete and schema_version >=');
        expect(sql).toMatch(
            /percentile_cont\(\$\d+::double precision\[\]\) within group \(order by \(data ->> 'integratedLufs'\)::double precision\)/,
        );
        expect(sql).toMatch(/count\(\(data ->> 'brightnessHz'\)::double precision\)/);
        // The cut points: the minimum, every percentile, the maximum.
        expect(captured.statements[0]!.parameters[0]).toEqual(Array.from({ length: 101 }, (_, index) => index / 100));
    });

    it('answers each distribution only once enough of the library has the figure', async () => {
        const row = { loudnessCount: '7234', loudness: even(-20, -5), brightnessCount: '40', brightness: even(130, 1500) };

        const distributions = await new AnalysisRepository(fakeDb({ statements: [] }, [row])).energyDistributions(1);

        expect(distributions.loudness).toHaveLength(101);
        expect(distributions).not.toHaveProperty('brightness');
    });

    it('answers nothing for a library with no measured rows', async () => {
        const row = { loudnessCount: '0', loudness: null, brightnessCount: '0', brightness: null };

        expect(await new AnalysisRepository(fakeDb({ statements: [] }, [row])).energyDistributions(1)).toEqual({});
    });

    it('reads each record its figures, dropping an absent one rather than passing a null on', async () => {
        const rows = [
            { trackId: 't-1', loudnessLufs: -8.4, brightnessHz: 812.4 },
            { trackId: 't-2', loudnessLufs: -11.2, brightnessHz: undefined },
            { trackId: 't-3', loudnessLufs: undefined, brightnessHz: undefined },
        ];

        const parts = await new AnalysisRepository(fakeDb({ statements: [] }, rows)).energyPartsFor(['t-1', 't-2', 't-3'], 1);

        expect(parts.get('t-1')).toEqual({ loudnessLufs: -8.4, brightnessHz: 812.4 });
        expect(parts.get('t-2')).toEqual({ loudnessLufs: -11.2 });
        expect(parts.has('t-3')).toBe(false);
    });

    it('asks nothing for no records', async () => {
        const captured: Captured = { statements: [] };

        expect((await new AnalysisRepository(fakeDb(captured)).energiesFor([], 1)).size).toBe(0);
        expect(captured.statements).toHaveLength(0);
    });

    it("turns the two reads into each record's energy, leaving out a record it cannot judge", async () => {
        const repository = new AnalysisRepository(fakeDb({ statements: [] }));
        vi.spyOn(repository, 'energyDistributions').mockResolvedValue({ loudness: even(-20, -5), brightness: even(100, 1600) });
        vi.spyOn(repository, 'energyPartsFor').mockResolvedValue(
            new Map([
                ['loud', { loudnessLufs: -8, brightnessHz: 400 }],
                ['old', { loudnessLufs: -8 }],
                ['silent', { brightnessHz: 400 }],
            ]),
        );

        const energies = await repository.energiesFor(['loud', 'old', 'silent'], 1);

        expect(energies.get('loud')).toEqual({ percentile: expect.closeTo(50, 6), from: 'loudnessAndBrightness' });
        expect(energies.get('old')).toEqual({ percentile: expect.closeTo(80, 6), from: 'loudness' });
        expect(energies.has('silent')).toBe(false);
    });
});

describe('the loudness curve', () => {
    /** The parameters of the one insert a whole answer sends, keyed by column. */
    async function inserted(result: Parameters<AnalysisRepository['recordAnalysis']>[2]): Promise<Record<string, unknown>> {
        const captured: Captured = { statements: [] };
        await new AnalysisRepository(fakeDb(captured)).recordAnalysis('t', 'p', result);
        const [insert] = captured.statements;
        if (insert === undefined) throw new Error('nothing was written');
        const columns =
            /\(([^)]*)\) values/
                .exec(insert.sql)?.[1]
                ?.split(', ')
                .map(column => column.replaceAll('"', '')) ?? [];
        return Object.fromEntries(columns.map((column, index) => [column, insert.parameters[index]]));
    }

    const points = { cueIn: 180, introEnd: 12_400, outroStart: 198_200, cueOut: 213_600 };

    it('is stored in its own columns with its span, and not in `data`', async () => {
        const row = await inserted({ schemaVersion: 2, complete: true, durationMs: 213_880, data: { ...points, loudnessCurve: [-60, -14, -9] } });

        expect(row.loudness_curve).toEqual([-60, -14, -9]);
        expect(row.loudness_curve_span_ms).toBe(213_880);
        expect(JSON.parse(String(row.data))).toEqual(points);
    });

    it('is cleared by an answer that carries none, so an old curve never sits under new cue points', async () => {
        const row = await inserted({ schemaVersion: 2, complete: true, durationMs: 213_880, data: points });

        expect(row.loudness_curve).toBeNull();
        expect(row.loudness_curve_span_ms).toBeNull();
    });

    it('reads the four points and the curve from a trusted row only', async () => {
        const captured: Captured = { statements: [] };
        const row = { ...points, loudnessCurve: [-20, -9], loudnessCurveSpanMs: 213_880 };

        const waveform = await new AnalysisRepository(fakeDb(captured, [row])).waveformFor('t', 1);

        expect(waveform).toEqual({ cuePoints: points, curve: { loudnessCurve: [-20, -9], loudnessCurveSpanMs: 213_880 } });
        const [statement] = captured.statements;
        expect(statement?.sql).toContain('"analyzed_at" is not null');
        expect(statement?.sql).toContain('"complete" = $');
        expect(statement?.sql).not.toMatch(/select[^,]*"data",/);
    });

    it('answers the cue points alone for a row measured before there was a curve', async () => {
        const waveform = await new AnalysisRepository(fakeDb({ statements: [] }, [{ ...points }])).waveformFor('t', 1);

        expect(waveform).toEqual({ cuePoints: points });
    });

    it('answers nothing for a record with no trusted measurement', async () => {
        expect(await new AnalysisRepository(fakeDb({ statements: [] })).waveformFor('t', 1)).toBeUndefined();
    });
});
