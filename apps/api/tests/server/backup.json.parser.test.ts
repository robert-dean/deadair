// A backup larger than any other request, over a real socket and through the generated router: the two
// import routes take it, every other route still refuses it, and one past the limit is refused in words.

import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { request, type Server } from 'node:http';
import Koa from 'koa';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    bodyParserMiddleware,
    errorMiddleware,
    JsonParserOptions,
    ServerKitBodyParser,
    ServerKitParserMappings,
    ServerKitRouter,
} from '@maroonedsoftware/koa';
import { bigIntReviver } from '@maroonedsoftware/utilities';
import { PolicyService } from '@maroonedsoftware/policies';

import { BackupGate } from '../../src/modules/backup/backup.gate.js';
import { BackupService } from '../../src/modules/backup/backup.service.js';
import type { StationBackup } from '../../src/modules/backup/types/backup.types.js';
import { BackupRouter } from '../../src/routes/backup.router.js';
import { backupGateMiddleware } from '../../src/server/middleware/backup.gate.middleware.js';
import { BACKUP_BODY_LIMIT_MB, BackupJsonParser } from '../../src/server/backup.json.parser.js';

const MB = 1024 * 1024;
let server: Server | undefined;

afterEach(async () => {
    server?.closeAllConnections();
    await new Promise<void>(resolve => (server ? server.close(() => resolve()) : resolve()));
    server = undefined;
});

async function serve() {
    const answer = async (file: StationBackup) => ({ written: false, takenAt: file.takenAt, sections: [] });
    const previewImport = vi.fn(answer);
    const importBackup = vi.fn(answer);
    const mappings = new ServerKitParserMappings();
    const gate = new BackupGate();
    mappings.set('json', new BackupJsonParser(Object.assign(new JsonParserOptions(), { limit: '16mb', reviver: bigIntReviver }), gate));
    const scoped = new Map<unknown, unknown>([
        [ServerKitBodyParser, new ServerKitBodyParser(mappings)],
        [PolicyService, { assert: async () => undefined }],
        [BackupService, { previewImport, importBackup }],
    ]);
    const other = ServerKitRouter();
    other.post('/personas/import', bodyParserMiddleware(['json']), async ctx => {
        ctx.body = {};
    });

    const app = new Koa();
    app.silent = true;
    app.use(errorMiddleware() as unknown as Koa.Middleware);
    app.use(backupGateMiddleware(gate) as unknown as Koa.Middleware);
    app.use(async (ctx, next) => {
        Object.assign(ctx, { container: { get: (token: unknown) => scoped.get(token) } });
        await next();
    });
    for (const router of [BackupRouter, other]) app.use(router.routes() as unknown as Koa.Middleware);
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>(resolve => server!.once('listening', () => resolve()));
    return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, previewImport, importBackup };
}

/** Posts a body, or only announces one of `claimed` bytes, which is enough for the station to refuse it. */
function post(url: string, body: Buffer, claimed = body.byteLength) {
    return new Promise<{ status: number; body: string }>((resolve, reject) => {
        const req = request(url, { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': String(claimed) } }, response => {
            const chunks: Buffer[] = [];
            response.on('data', chunk => chunks.push(chunk as Buffer));
            response.on('end', () => {
                resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString() });
                req.destroy();
            });
        });
        req.on('error', reject);
        if (claimed === body.byteLength) req.end(body);
        else req.write(body);
    });
}

/** A backup of ratings, over the 16 MB every other route stops at. */
const TRACKS = 150_000;
const LARGE = Buffer.from(
    JSON.stringify({
        format: 'deadair.backup',
        version: 1,
        takenAt: '2026-12-22T12:00:00.000Z',
        ratings: {
            format: 'deadair.ratings',
            version: 1,
            artists: [],
            albums: [],
            tracks: Array.from({ length: TRACKS }, (_, index) => ({
                artist: `An artist with a name of some length ${index}`,
                title: `A song with a title of a fair length too ${index}`,
                rating: 'liked',
            })),
        },
    }),
);

describe('BackupJsonParser', () => {
    it('takes a backup over the ordinary limit on both import routes, a query and all', async () => {
        expect(LARGE.byteLength).toBeGreaterThan(16 * MB);
        const { url, previewImport, importBackup } = await serve();

        expect((await post(`${url}/backup/import/preview?include=ratings`, LARGE)).status).toBe(200);
        expect((await post(`${url}/Backup/import/`, LARGE)).status).toBe(200);

        expect(previewImport.mock.calls[0]![0].ratings?.tracks).toHaveLength(TRACKS);
        expect(importBackup.mock.calls[0]![0].ratings?.tracks).toHaveLength(TRACKS);
    });

    it('leaves the ordinary limit on every other route', async () => {
        const { url } = await serve();
        expect((await post(`${url}/personas/import`, Buffer.from('{}'), LARGE.byteLength)).status).toBe(422);
        expect((await post(`${url}/personas/import`, Buffer.from('{}'))).status).toBe(200);
    });

    it('refuses a backup past its own limit with a 413 that says so', async () => {
        const { url, previewImport } = await serve();
        const refused = await post(`${url}/backup/import/preview`, Buffer.from('{'), BACKUP_BODY_LIMIT_MB * MB + 1);
        expect(refused.status).toBe(413);
        expect(JSON.parse(refused.body).details.message).toMatch(/too large to import: a station takes at most 64 MB/);
        expect(previewImport).not.toHaveBeenCalled();
    });

    it('takes a name that looks like a bigint as the name it is', async () => {
        const { url, importBackup } = await serve();
        const tracks = [{ artist: '10n', title: '99n', rating: 'liked' }];
        const body = {
            format: 'deadair.backup',
            version: 1,
            takenAt: '2026-12-22T12:00:00.000Z',
            ratings: { format: 'deadair.ratings', version: 1, artists: [], albums: [], tracks },
        };
        expect((await post(`${url}/backup/import`, Buffer.from(JSON.stringify(body)))).status).toBe(200);
        expect(importBackup.mock.calls[0]![0].ratings?.tracks).toEqual(tracks);
    });

    it('still says what is wrong with a backup that is not JSON', async () => {
        const { url } = await serve();
        expect((await post(`${url}/backup/import`, Buffer.from('{"format":'))).status).toBe(400);
    });

    it.each(['nginx/nginx.dev.conf', 'nginx/nginx.prod.conf', 'docker/nginx.conf'])('holds the limit %s lets through', conf => {
        const text = readFileSync(new URL(`../../../../${conf}`, import.meta.url), 'utf8');
        expect(text).toContain(`client_max_body_size ${BACKUP_BODY_LIMIT_MB}m;`);
    });

    // Read as text, like the configs above: the console cannot import from the API, nor the API from it.
    it('holds the limit the console refuses a file at', () => {
        const text = readFileSync(new URL('../../../web/src/api/backup.queries.ts', import.meta.url), 'utf8');
        expect(text).toContain(`export const MAX_BACKUP_BYTES = ${BACKUP_BODY_LIMIT_MB} * 1024 * 1024;`);
    });
});
