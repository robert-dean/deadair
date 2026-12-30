/**
 * Playlist import, end to end against a real database.
 *
 * Three things no unit test can say, because each is about the SQL and its cost. That `findTracks`
 * chooses, for a few thousand records over a library full of near misses, exactly what
 * `findTrackSource` then `findTrack` chooses one at a time. That a backup's playlist of several
 * thousand records comes back out with every one in its place. And what a backup of many playlists
 * costs, in time and in the longest the event loop is held, since the same process renews the lease
 * that keeps the station on air. `docs/internals/backup.md` § "Size and speed" quotes the figures.
 *
 * Everything it writes, the library included, is in one transaction it rolls back. Point it at a
 * scratch database all the same, since the library it invents is large. Run from `apps/api` with:
 *   DATABASE_NAME=... node --import @swc-node/register/esm-register ./scripts/playlist.import.smoke.ts
 */

import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { Kysely, sql } from 'kysely';
import type { JobBroker } from '@maroonedsoftware/jobbroker';
import { EmptyUpdateRewriteDialect, KyselyDefaultPlugins, KyselyPgTypeOverrides, KyselyPool } from '@maroonedsoftware/kysely';
import type { Logger } from '@maroonedsoftware/logger';

import { CatalogResolverRepository, type TrackLookup } from '../src/modules/catalog/ingest/catalog.resolver.repository.js';
import type { DB } from '../src/modules/data/db.js';
import { entriesOfFile, PLAYLIST_FILE_FORMAT } from '../src/modules/playlists/playlist.file.js';
import { PlaylistImportPlanner } from '../src/modules/playlists/playlist.import.planner.js';
import { PlaylistImportService } from '../src/modules/playlists/playlist.import.service.js';
import type { PlaylistsService } from '../src/modules/playlists/playlists.service.js';
import { StationPlaylistsRepository } from '../src/modules/playlists/station.playlists.repository.js';
import type { PlaylistFile, PlaylistFileTrack } from '../src/modules/playlists/types/station.playlists.types.js';
import type { PluginRegistry } from '../src/modules/plugins/plugin.registry.js';

const ARTISTS = 3_000;
const TRACKS = 60_000;
/** The backup measured: this many playlists of this many records, and one long one beside them. */
const PLAYLISTS = 100;
const RECORDS = 500;
const LONG = 20_000;
/** How many of those records are also asked about one at a time, which is the slow half of the script. */
const COMPARED = 10_000;

const quiet = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as unknown as Logger;
const say = (line: string) => process.stdout.write(`${line}\n`);

function check(holds: boolean, claim: string): void {
    say(`${holds ? 'ok  ' : 'FAIL'} ${claim}`);
    if (!holds) process.exitCode = 1;
}

/** Runs work, and says how long it took and the longest it held the event loop. */
async function timed<T>(label: string, work: () => Promise<T>): Promise<T> {
    const delay = monitorEventLoopDelay({ resolution: 1 });
    delay.enable();
    const started = performance.now();
    const answer = await work();
    const took = performance.now() - started;
    // One more turn, so a stall at the very end is counted.
    await new Promise(resolve => setTimeout(resolve, 5));
    delay.disable();
    say(`     ${label}: ${(took / 1000).toFixed(2)}s, longest stall ${(delay.max / 1e6).toFixed(0)}ms`);
    return answer;
}

/** Record `n` of the invented library as a file names it: a third with no isrc, a tenth not held here at all. */
function recordAt(n: number): PlaylistFileTrack {
    const track = (n * 7_919) % TRACKS;
    const held = n % 10 !== 0;
    return {
        title: held ? `Song Number ${track % 9_000}` : `Missing Song ${n}`,
        artists: [`Ártist ${track % ARTISTS}`],
        durationMs: 180_000 + (track % 40) * 1_000,
        ...(n % 3 === 0 ? {} : { isrc: held ? `ISRC${track % 50_000}` : `NONE${n}` }),
        ...(n % 5 === 0 ? { origin: { pluginId: 'deadair.smoke', externalId: `copy-${held ? track : `none-${n}`}` } } : {}),
    };
}

const playlist = (name: string, from: number, records: number): PlaylistFile => ({
    format: PLAYLIST_FILE_FORMAT,
    takenAt: new Date().toISOString(),
    name,
    tracks: Array.from({ length: records }, (_, n) => recordAt(from + n)),
});

/** A library with duplicate titles, shared isrcs, merged rows and rows of one age, so every rung and every tie is reached. */
async function invent(db: Kysely<DB>): Promise<void> {
    await sql`insert into deadair.artists (artist_key, name) select 'artist ' || n, 'Artist ' || n from generate_series(0, ${sql.lit(ARTISTS - 1)}) n`.execute(
        db,
    );
    await sql`
        insert into deadair.tracks (artist_id, title, artists, title_key, duration_ms, created_at, updated_at)
        select a.id, 'Song Number ' || n % 9000, a.name, 'song number ' || n % 9000,
               case when n % 7 = 0 then null else 180000 + (n % 40) * 1000 end,
               timestamptz '2020-01-01' + (n % 500) * interval '1 hour', now()
        from generate_series(0, ${sql.lit(TRACKS - 1)}) n join deadair.artists a on a.artist_key = 'artist ' || n % ${sql.lit(ARTISTS)}`.execute(db);
    await sql`
        insert into deadair.track_sources (track_id, plugin_id, external_id, isrc)
        select id, 'deadair.smoke', 'copy-' || n, case when n % 4 = 0 then null else 'ISRC' || n % 50000 end
        from (select id, row_number() over (order by title_key, id) - 1 as n from deadair.tracks) numbered`.execute(db);
    await sql`
        update deadair.tracks t set merged_into_id = kept.id
        from deadair.tracks kept
        where kept.artist_id = t.artist_id and kept.title_key = t.title_key and kept.created_at < t.created_at and right(t.id::text, 1) = 'a'`.execute(
        db,
    );
    await sql`analyze deadair.artists, deadair.tracks, deadair.track_sources`.execute(db);
}

async function drive(db: Kysely<DB>): Promise<void> {
    await timed('inventing the library', () => invent(db));

    const resolver = new CatalogResolverRepository(db, quiet);
    const playlists = new StationPlaylistsRepository(db);
    const unused = {} as never;
    const service = new PlaylistImportService(
        new PlaylistImportPlanner(resolver),
        playlists,
        unused as PlaylistsService,
        unused as PluginRegistry,
        { send: async () => 'job' } as unknown as JobBroker,
        quiet,
    );
    const files = Array.from({ length: PLAYLISTS }, (_, n) => playlist(`Smoke ${n}`, n * RECORDS, RECORDS));
    // A first import costs the connection its catalog lookups and the code its compiling, which would
    // otherwise be charged to whichever side ran first.
    await service.import({ file: playlist('Warm', 0, RECORDS) });

    const wanted = files
        .flatMap(file => entriesOfFile(file).entries)
        .slice(0, COMPARED)
        .map(({ origin, ...identity }): TrackLookup => ({ identity, ...(origin === undefined ? {} : { origin }) }));
    const alone = await timed(`${COMPARED} records looked up one at a time`, async () => {
        const found: (string | undefined)[] = [];
        for (const { identity, origin } of wanted) {
            const bound = origin && (await resolver.findTrackSource(origin.pluginId, origin.externalId));
            found.push(bound ?? (await resolver.findTrack(identity)));
        }
        return found;
    });
    const together = await timed(`${COMPARED} records looked up together`, () => resolver.findTracks(wanted));
    check(
        together.length === alone.length && together.every((id, n) => id === alone[n]),
        `both find the same track for every record (${new Set(alone).size - 1} tracks, ${alone.filter(id => id === undefined).length} not held)`,
    );

    await timed(`a backup of ${PLAYLISTS} playlists of ${RECORDS} records imported`, async () => {
        for (const file of files) await service.import({ file }, { whole: true });
    });

    const long = playlist('Smoke long', 0, LONG);
    const { plan, playlist: made } = await timed(`one playlist of ${LONG} records imported`, () => service.import({ file: long }, { whole: true }));
    check(plan.notices.length === 0 && made.trackCount === LONG, 'the long playlist is taken whole, with no notice of a cut');
    const back = await timed('and read back out', () => playlists.tracks(made.id));
    // A record the library holds reads back under the library's own title, so only its place is checked.
    check(back.length === LONG && back.every((row, n) => row.position === n), 'every record is in its place');
    check(
        back.every((row, n) => row.trackId !== undefined || row.title === long.tracks[n]!.title),
        'every record the library does not hold kept its own words',
    );
}

const pool = new KyselyPool({
    host: process.env.DATABASE_HOST ?? 'localhost',
    port: Number(process.env.DATABASE_PORT ?? '55432'),
    user: process.env.DATABASE_USER ?? 'postgres',
    password: process.env.DATABASE_PASSWORD ?? 'postgres',
    database: process.env.DATABASE_NAME ?? 'deadair',
    types: KyselyPgTypeOverrides,
});
const db = new Kysely<DB>({ dialect: new EmptyUpdateRewriteDialect({ pool }, quiet), plugins: [...KyselyDefaultPlugins] });

const undo = new Error('rolled back');
try {
    await db.transaction().execute(async trx => {
        await drive(trx);
        throw undo;
    });
} catch (error) {
    if (error !== undo) throw error;
} finally {
    await db.destroy();
}
