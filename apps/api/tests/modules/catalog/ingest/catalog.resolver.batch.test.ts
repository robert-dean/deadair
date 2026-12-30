// `findTracks` answers a whole list at once, and must choose for every entry the track that
// `findTrackSource` then `findTrack` would choose for it alone. So both are run over one library here
// and compared, with the statements they really send answered by a small evaluator: it reads the WHERE
// and ORDER BY out of the SQL, throws on a condition it does not know, and hands rows back newest
// first when no order was asked for, so a lookup that leans on luck fails.
//
// `scripts/playlist.import.smoke.ts` makes the same comparison against a real Postgres.

import { describe, expect, it, vi } from 'vitest';
import { DummyDriver, Kysely, PostgresDialect } from 'kysely';
import type { DatabaseConnection, Dialect, Driver, QueryResult } from 'kysely';
import { KyselyDefaultPlugins } from '@maroonedsoftware/kysely';
import type { Logger } from '@maroonedsoftware/logger';
import { normalizeKey } from '../../../../src/modules/catalog/catalog.keys.js';
import { CatalogResolverRepository, type TrackLookup } from '../../../../src/modules/catalog/ingest/catalog.resolver.repository.js';
import type { DB } from '../../../../src/modules/data/db.js';

interface Library {
    artists: { id: string; artist_key: string; merged_into_id?: string }[];
    tracks: { id: string; artist_id: string; title_key: string; created_at: number; duration_ms?: number; merged_into_id?: string }[];
    sources: { track_id: string; plugin_id: string; external_id: string; isrc?: string }[];
}

type Row = Record<string, unknown>;

/** The rows of a library a statement asks for. */
function answer(library: Library, sql: string, parameters: readonly unknown[]): Row[] {
    const text = sql.replaceAll('"', '').replace(/\s+/g, ' ').replaceAll('deadair.', '');
    const from = /from (\w+)/.exec(text)![1];
    const rows: Row[] =
        from === 'track_sources'
            ? library.sources.flatMap(source => library.tracks.filter(track => track.id === source.track_id).map(track => ({ ...source, ...track })))
            : from === 'tracks'
              ? library.tracks.map(row => ({ ...row }))
              : library.artists.map(row => ({ ...row }));

    const where = / where (.*?)(?: order by (.*?))?(?: limit .*)?$/.exec(text)!;
    const bound = (position: string) => parameters[Number(position) - 1];
    const tests = where[1]!.split(/ and /).map((condition): ((row: Row) => boolean) => {
        const pairs = /^\(artist_id, title_key\) in \( ?select \* from unnest\(\$(\d+)::uuid\[\], \$(\d+)::text\[\]\) ?\)$/.exec(condition);
        if (pairs) {
            const [artistIds, titleKeys] = [bound(pairs[1]!) as string[], bound(pairs[2]!) as string[]];
            return row => artistIds.some((artistId, index) => row.artist_id === artistId && row.title_key === titleKeys[index]);
        }
        const any = /^(?:\w+\.)?(\w+) = any\(\$(\d+)::text\[\]\)$/.exec(condition);
        if (any) return row => (bound(any[2]!) as unknown[]).includes(row[any[1]!]);
        const equal = /^(?:\w+\.)?(\w+) = \$(\d+)$/.exec(condition);
        if (equal) return row => row[equal[1]!] === bound(equal[2]!);
        const blank = /^(?:\w+\.)?(\w+) is null$/.exec(condition);
        if (blank) return row => row[blank[1]!] === undefined;
        throw new Error(`the evaluator does not know the condition "${condition}"`);
    });

    const matching = rows.filter(row => tests.every(test => test(row)));
    if (where[2] === undefined) matching.reverse();
    else {
        const columns = where[2].split(', ').map(column => /^(?:\w+\.)?(\w+)(?: asc)?$/.exec(column)![1]!);
        matching.sort((left, right) => {
            const column = columns.find(name => left[name] !== right[name]);
            return column === undefined ? 0 : (left[column] as string) < (right[column] as string) ? -1 : 1;
        });
    }
    const keyed = /(\w+) as key/.exec(text)?.[1];
    return matching.map(row => (keyed === undefined ? row : { ...row, key: row[keyed] }));
}

function repositoryOver(library: Library) {
    const statements: string[] = [];
    const postgres = new PostgresDialect({ pool: {} as never });
    const connection: DatabaseConnection = {
        executeQuery: async compiled => {
            statements.push(compiled.sql);
            return { rows: answer(library, compiled.sql, compiled.parameters) } as QueryResult<never>;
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
    const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), trace: vi.fn() } as unknown as Logger;
    const repository = new CatalogResolverRepository(new Kysely<DB>({ dialect, plugins: [...KyselyDefaultPlugins] }), logger);
    return { repository, statements };
}

/** What the planner did before it asked about a list at once, and what a fill still does. */
async function oneAtATime(repository: CatalogResolverRepository, wanted: readonly TrackLookup[]): Promise<(string | undefined)[]> {
    const found: (string | undefined)[] = [];
    for (const { identity, origin } of wanted) {
        const bound = origin && (await repository.findTrackSource(origin.pluginId, origin.externalId));
        found.push(bound ?? (await repository.findTrack(identity)));
    }
    return found;
}

const artist = (id: string, name: string, merged_into_id?: string) => ({
    id,
    artist_key: normalizeKey(name),
    ...(merged_into_id && { merged_into_id }),
});
const track = (id: string, artist_id: string, title: string, created_at: number, rest: { duration_ms?: number; merged_into_id?: string } = {}) => ({
    id,
    artist_id,
    title_key: normalizeKey(title),
    created_at,
    ...rest,
});

const library: Library = {
    artists: [artist('a1', 'Beyoncé'), artist('a2', 'Prince'), artist('a3', 'The Artist', 'a4'), artist('a4', 'Symbol', 'a2')],
    tracks: [
        track('edit', 'a1', 'Halo', 2, { duration_ms: 180_000 }),
        track('album', 'a1', 'Halo', 1, { duration_ms: 261_000 }),
        track('unmeasured', 'a1', 'Halo', 0),
        // One transaction, one `created_at`.
        track('twin-b', 'a2', 'Kiss', 5),
        track('twin-a', 'a2', 'Kiss', 5),
        track('away', 'a2', 'Cream', 1, { merged_into_id: 'middle' }),
        track('middle', 'a2', 'Cream (Single)', 2, { merged_into_id: 'kept' }),
        track('kept', 'a2', 'Cream', 3),
        track('untitled', 'a2', '!!!', 1),
        track('loop-1', 'a2', 'Loop', 1, { merged_into_id: 'loop-2' }),
        track('loop-2', 'a2', 'Loop', 2, { merged_into_id: 'loop-1' }),
        track('dangling', 'a2', 'Gone', 1, { merged_into_id: 'nowhere' }),
    ],
    sources: [
        { track_id: 'edit', plugin_id: 'spotify', external_id: 'x1', isrc: 'SHARED' },
        { track_id: 'album', plugin_id: 'jellyfin', external_id: 'x1', isrc: 'SHARED' },
        { track_id: 'away', plugin_id: 'spotify', external_id: 'x2', isrc: 'MERGED' },
        { track_id: 'loop-1', plugin_id: 'spotify', external_id: 'x3' },
        { track_id: 'dangling', plugin_id: 'spotify', external_id: 'x4' },
    ],
};

/** Each entry, with the track it has to come out as. */
const cases: [string, TrackLookup, string | undefined][] = [
    [
        'a provider copy, over an isrc naming another',
        { identity: { title: 'Kiss', artists: ['Prince'], isrc: 'SHARED' }, origin: { pluginId: 'spotify', externalId: 'x2' } },
        'kept',
    ],
    ['the same id at another provider', { identity: { title: 'Nope', artists: [] }, origin: { pluginId: 'jellyfin', externalId: 'x1' } }, 'album'],
    [
        'a copy not bound here, by its isrc',
        { identity: { title: 'Nope', artists: [], isrc: 'MERGED' }, origin: { pluginId: 'spotify', externalId: 'x9' } },
        'kept',
    ],
    ['an isrc two tracks claim, the oldest', { identity: { title: 'Kiss', artists: ['Prince'], isrc: 'SHARED' } }, 'album'],
    ['an isrc nothing claims, by its keys', { identity: { title: 'halo', artists: ['Beyonce'], isrc: 'OTHER', durationMs: 181_000 } }, 'edit'],
    ['an empty isrc', { identity: { title: 'Halo', artists: ['BEYONCÉ'], isrc: '', durationMs: 262_000 } }, 'album'],
    ['no duration near enough, the oldest', { identity: { title: 'Halo', artists: ['Beyoncé'], durationMs: 1 } }, 'unmeasured'],
    ['no duration at all, the oldest', { identity: { title: 'Halo', artists: ['Beyoncé', 'Prince'] } }, 'unmeasured'],
    ['two of one age, always the same one', { identity: { title: 'Kiss', artists: ['Prince'] } }, 'twin-a'],
    ['an artist merged twice over', { identity: { title: 'Kiss', artists: ['The Artist'] } }, 'twin-a'],
    ['a title only merged rows and one kept row hold', { identity: { title: 'Cream', artists: ['Prince'] } }, 'kept'],
    ['a title of nothing but punctuation', { identity: { title: '???', artists: ['Prince'] } }, undefined],
    ['no artist', { identity: { title: 'Kiss', artists: [] } }, undefined],
    ['an artist not held', { identity: { title: 'Kiss', artists: ['Tom Jones'] } }, undefined],
    ['the second artist only', { identity: { title: 'Kiss', artists: ['Tom Jones', 'Prince'] } }, undefined],
    ['a merge that goes round', { identity: { title: 'x', artists: [] }, origin: { pluginId: 'spotify', externalId: 'x3' } }, 'loop-1'],
    ['a merge into nothing', { identity: { title: 'x', artists: [] }, origin: { pluginId: 'spotify', externalId: 'x4' } }, 'dangling'],
];

describe('CatalogResolverRepository.findTracks', () => {
    it.each(cases)('finds %s, as the one-at-a-time lookup does', async (_, wanted, expected) => {
        const { repository } = repositoryOver(library);

        expect(await repository.findTracks([wanted])).toEqual([expected]);
        expect(await oneAtATime(repository, [wanted])).toEqual([expected]);
    });

    it('answers a whole list in the order asked, repeats included', async () => {
        const twice = [...cases, ...[...cases].reverse()];
        const { repository } = repositoryOver(library);
        const wanted = twice.map(([, lookup]) => lookup);

        const found = await repository.findTracks(wanted);

        expect(found).toEqual(twice.map(([, , expected]) => expected));
        expect(found).toEqual(await oneAtATime(repository, wanted));
    });

    it('agrees with it over a library of near misses, whatever mix of evidence an entry carries', async () => {
        // Seeded, so a failure is the same failure on the next run.
        let seed = 7;
        const roll = (sides: number) => (seed = (seed * 48_271) % 2_147_483_647) % sides;
        const some = <T>(value: T): T | undefined => (roll(2) === 0 ? value : undefined);
        const mixed: Library = {
            artists: Array.from({ length: 8 }, (_, n) => artist(`a${n}`, `Artist ${n}`, n > 5 ? `a${n - 6}` : undefined)),
            tracks: Array.from({ length: 120 }, (_, n) =>
                track(`t${String(n).padStart(3, '0')}`, `a${roll(8)}`, `Song ${roll(6)}`, roll(10), {
                    duration_ms: some(180_000 + roll(8) * 1_000),
                    merged_into_id: n > 0 && roll(5) === 0 ? `t${String(roll(n)).padStart(3, '0')}` : undefined,
                }),
            ),
            sources: Array.from({ length: 150 }, (_, n) => ({
                track_id: `t${String(roll(120)).padStart(3, '0')}`,
                plugin_id: `p${n % 2}`,
                external_id: `x${n}`,
                isrc: some(`I${roll(60)}`),
            })),
        };
        const wanted = Array.from({ length: 600 }, (): TrackLookup => {
            const [isrc, durationMs] = [some(`I${roll(90)}`), some(180_000 + roll(12) * 1_000)];
            return {
                identity: { title: `song ${roll(8)}`, artists: [`ARTIST ${roll(10)}`], ...(isrc && { isrc }), ...(durationMs && { durationMs }) },
                ...(roll(4) === 0 && { origin: { pluginId: `p${roll(2)}`, externalId: `x${roll(200)}` } }),
            };
        });
        const { repository } = repositoryOver(mixed);

        const found = await repository.findTracks(wanted);

        expect(found).toEqual(await oneAtATime(repository, wanted));
        expect(found.filter(id => id === undefined).length).toBeGreaterThan(20);
        expect(new Set(found).size).toBeGreaterThan(20);
    });

    it('asks many to a statement, so a long list is a handful of reads', async () => {
        const { repository, statements } = repositoryOver(library);
        const wanted = Array.from({ length: 2_500 }, (_, n) => ({
            identity: { title: `Song ${n}`, artists: ['Prince'], isrc: `I${n}` },
            origin: { pluginId: 'spotify', externalId: `y${n}` },
        }));

        await repository.findTracks(wanted);

        // Three statements a rung for the copies, the isrcs and the titles, and one for the artist.
        expect(statements).toHaveLength(10);
    });

    it('asks nothing about an empty list', async () => {
        const { repository, statements } = repositoryOver(library);

        expect(await repository.findTracks([])).toEqual([]);
        expect(statements).toHaveLength(0);
    });
});
