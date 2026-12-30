// One backup import or preview at a time, over a real socket and through the generated router: a second
// is refused before its body is read, and the turn always comes back, including from a client that hangs
// up. A turn that did not would refuse every import until the station restarted.

import type { AddressInfo } from 'node:net';
import { request, type ClientRequest, type Server } from 'node:http';
import { gzipSync } from 'node:zlib';
import Koa from 'koa';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { httpError } from '@maroonedsoftware/errors';
import { errorMiddleware, JsonParserOptions, ServerKitBodyParser, ServerKitParserMappings } from '@maroonedsoftware/koa';
import { PolicyService } from '@maroonedsoftware/policies';

import { BACKUP_BUSY, BackupGate } from '../../../src/modules/backup/backup.gate.js';
import { BackupService } from '../../../src/modules/backup/backup.service.js';
import { BackupRouter } from '../../../src/routes/backup.router.js';
import { BackupJsonParser } from '../../../src/server/backup.json.parser.js';
import { backupGateMiddleware } from '../../../src/server/middleware/backup.gate.middleware.js';

const FILE = Buffer.from(JSON.stringify({ format: 'deadair.backup', version: 1, takenAt: '2026-12-30T12:00:00.000Z' }));
const REPORT = { written: false, takenAt: '2026-12-30T12:00:00.000Z', sections: [] };

let server: Server | undefined;

afterEach(async () => {
    server?.closeAllConnections();
    await new Promise<void>(resolve => (server ? server.close(() => resolve()) : resolve()));
    server = undefined;
});

/** A promise settled from outside, to hold an import open for as long as a test needs. */
function held() {
    let finish!: () => void;
    const until = new Promise<void>(resolve => (finish = resolve));
    return { until, finish };
}

async function serve() {
    const previewImport = vi.fn(async (): Promise<typeof REPORT> => REPORT);
    const importBackup = vi.fn(async (): Promise<typeof REPORT> => REPORT);
    const assert = vi.fn(async (): Promise<void> => undefined);
    const gate = new BackupGate();
    const claim = vi.spyOn(gate, 'claim');
    const release = vi.spyOn(gate, 'release');
    const mappings = new ServerKitParserMappings();
    mappings.set('json', new BackupJsonParser(new JsonParserOptions(), gate));
    const scoped = new Map<unknown, unknown>([
        [ServerKitBodyParser, new ServerKitBodyParser(mappings)],
        [PolicyService, { assert }],
        [BackupService, { previewImport, importBackup }],
    ]);

    const app = new Koa();
    app.silent = true;
    app.use(errorMiddleware() as unknown as Koa.Middleware);
    app.use(async (ctx, next) => {
        Object.assign(ctx, { container: { get: (token: unknown) => scoped.get(token) } });
        await next();
    });
    app.use(backupGateMiddleware(gate) as unknown as Koa.Middleware);
    app.use(BackupRouter.routes() as unknown as Koa.Middleware);
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>(resolve => server!.once('listening', () => resolve()));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/backup/import`;
    return { url, previewImport, importBackup, assert, claim, release };
}

/** Starts a request without ending it, claiming `length` bytes. */
function open(url: string, length: number, headers: Record<string, string> = {}): ClientRequest {
    const req = request(url, { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': String(length), ...headers } });
    req.on('error', () => undefined);
    return req;
}

/** The answer to a request, sent whole unless `partial`, which leaves the rest of its body owing. */
function post(url: string, { partial = false } = {}) {
    return new Promise<{ status: number; body: string }>((resolve, reject) => {
        const req = open(url, partial ? FILE.byteLength + 1000 : FILE.byteLength);
        req.on('response', response => {
            const chunks: Buffer[] = [];
            response.on('data', chunk => chunks.push(chunk as Buffer));
            response.on('end', () => {
                resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString() });
                req.destroy();
            });
        });
        req.on('error', reject);
        if (partial) req.write(FILE);
        else req.end(FILE);
    });
}

describe('one backup at a time', () => {
    it('refuses a second import or preview while one runs, without waiting for its body, and takes the next once it is done', async () => {
        const { url, previewImport, importBackup } = await serve();
        const running = held();
        previewImport.mockImplementationOnce(async () => {
            await running.until;
            return REPORT;
        });

        const first = post(`${url}/preview`);
        await vi.waitFor(() => expect(previewImport).toHaveBeenCalledTimes(1));

        // Answered with its body still owing, so the body is not what the refusal waited for.
        for (const second of [await post(url, { partial: true }), await post(`${url}/preview`, { partial: true })]) {
            expect(second.status).toBe(409);
            expect(JSON.parse(second.body).details).toEqual({
                kind: BACKUP_BUSY,
                message: expect.stringMatching(/already working through a backup/),
            });
        }
        expect(importBackup).not.toHaveBeenCalled();

        running.finish();
        expect((await first).status).toBe(200);
        expect((await post(url)).status).toBe(200);
    });

    it('lets go after an import that throws', async () => {
        const { url, importBackup } = await serve();
        importBackup.mockRejectedValueOnce(httpError(400));
        expect((await post(url)).status).toBe(400);
        expect((await post(url)).status).toBe(200);
    });

    it('lets go after a body it refuses', async () => {
        const { url } = await serve();
        const refused = await new Promise<number>(resolve => {
            const req = open(url, 5);
            req.on('response', response => resolve(response.resume().statusCode ?? 0));
            req.end('{"a":');
        });
        expect(refused).toBe(400);
        expect((await post(url)).status).toBe(200);
    });

    // Compressed as well as plain: the decompressor never hears that the socket behind it closed.
    it.each([
        ['plain', FILE, {}],
        ['compressed', gzipSync(FILE), { 'content-encoding': 'gzip' }],
    ])('lets go when the client hangs up part-way through a %s body', async (_, body, headers) => {
        const { url, claim, release } = await serve();
        const req = open(url, body.byteLength + 1000, headers);
        req.write(body.subarray(0, 20));
        await vi.waitFor(() => expect(claim).toHaveBeenCalledTimes(1));

        req.destroy();

        await vi.waitFor(() => expect(release).toHaveBeenCalledTimes(1));
        expect((await post(url)).status).toBe(200);
    });

    // The import carries on without its caller, still holding its memory and its row locks.
    it('keeps the turn of a client that hung up until its import has ended', async () => {
        const { url, importBackup, release } = await serve();
        const running = held();
        importBackup.mockImplementationOnce(async () => {
            await running.until;
            return REPORT;
        });
        const closed = new Promise<void>(resolve => server!.once('connection', socket => socket.once('close', () => resolve())));
        const req = open(url, FILE.byteLength);
        req.end(FILE);
        await vi.waitFor(() => expect(importBackup).toHaveBeenCalledTimes(1));
        req.destroy();
        await closed;

        expect((await post(url)).status).toBe(409);

        release.mockClear();
        running.finish();
        await vi.waitFor(() => expect(release).toHaveBeenCalledTimes(1));
        expect((await post(url)).status).toBe(200);
    });

    it('is neither taken by nor shown to a caller who may not import', async () => {
        const { url, previewImport, assert, claim } = await serve();
        const running = held();
        previewImport.mockImplementationOnce(async () => {
            await running.until;
            return REPORT;
        });
        const first = post(`${url}/preview`);
        await vi.waitFor(() => expect(previewImport).toHaveBeenCalledTimes(1));

        assert.mockRejectedValueOnce(httpError(403));
        expect((await post(url)).status).toBe(403);
        expect(claim).toHaveBeenCalledTimes(1);

        running.finish();
        await first;
    });
});
