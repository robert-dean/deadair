// Questions waiting on a person, against a small pool of connections, over a real socket: the real
// route, dispatcher and SDK transport, inside the real transaction middleware. Only the database is a
// stand-in, a pool that counts. It is here rather than in `call.api.tool.test.ts` because what frees a
// connection is the response ending, and that is the transport's doing: a hang-up and a cancelled call
// each leave it open in their own way.

import { AddressInfo } from 'node:net';
import { Server } from 'node:http';
import Koa from 'koa';
import { Kysely } from 'kysely';
import { DateTime } from 'luxon';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticationSession } from '@maroonedsoftware/authentication';
import { PgBossConnectionProvider } from '@maroonedsoftware/jobbroker/pgboss';
import {
    errorMiddleware,
    JsonParser,
    JsonParserOptions,
    ServerKitBodyParser,
    ServerKitContext,
    ServerKitParserMappings,
} from '@maroonedsoftware/koa';
import type { Logger } from '@maroonedsoftware/logger';
import {
    McpDispatcher,
    McpPromptHandlerMap,
    McpResourceHandlerMap,
    McpServerFactory,
    McpSessionRegistry,
    McpToolHandlerMap,
    type McpConfig,
} from '@maroonedsoftware/mcp';
import { PolicyService } from '@maroonedsoftware/policies';

import { CALL_API_TOOL, CallApiTool } from '../../src/mcp/call.api.tool.js';
import { McpRouter } from '../../src/mcp/mcp.router.js';
import { McpToolCatalog, registerMcpCatalog } from '../../src/mcp/mcp.tools.js';
import { confirmationLimit, PendingConfirmations } from '../../src/mcp/pending.confirmations.js';
import { AfterCommit } from '../../src/modules/data/after.commit.js';
import { AuthorizationContext } from '../../src/modules/permissions/authorization.context.js';
import { auditContextMiddleware } from '../../src/server/middleware/audit.context.middleware.js';

const POOL_MAX = 4;
const LIMIT = 2;

/** `POOL_MAX` connections, each held by a transaction until it ends; a request past that waits its turn. */
class CountingPool {
    held = 0;
    private readonly waiting: Array<() => void> = [];

    transaction() {
        return {
            execute: async (work: (trx: unknown) => Promise<void>) => {
                if (this.held >= POOL_MAX) await new Promise<void>(resolve => this.waiting.push(resolve));
                this.held++;
                try {
                    await work({ getExecutor: () => executor });
                } finally {
                    this.held--;
                    this.waiting.shift()?.();
                }
            },
        };
    }
}

const executor = {
    executeQuery: async () => ({ rows: [] }),
    compileQuery: () => ({ sql: '', parameters: [], query: {} }),
    transformQuery: (node: unknown) => node,
    adapter: { supportsReturning: true },
    plugins: [],
};

const logger = { debug() {}, info() {}, warn() {}, error() {} } as unknown as Logger;
const session = {
    sessionToken: 's',
    subject: 'u-1',
    issuedAt: DateTime.utc(),
    expiresAt: DateTime.utc().plus({ hours: 1 }),
    lastAccessedAt: DateTime.utc(),
    factors: [],
    claims: { oauth: { clientId: 'dyn_1', resource: 'r', scope: ['mcp'], grantId: 'g-1' } },
} as unknown as AuthenticationSession;

let server: Server | undefined;
afterEach(async () => {
    server?.closeAllConnections();
    await new Promise<void>(resolve => (server ? server.close(() => resolve()) : resolve()));
    server = undefined;
});

async function serve(limit: number) {
    const pool = new CountingPool();
    const pending = new PendingConfirmations(limit);
    const removeOrderItem = vi.fn(async (itemId: string) => ({ items: [], removed: itemId }));
    const catalog = new McpToolCatalog();
    for (const [name, handler] of registerMcpCatalog({ get: (Tool: new () => unknown) => new Tool() } as never)) catalog.set(name, handler);

    const config: McpConfig = { serverName: 'deadair', version: 'test', sessionMode: 'stateful' };
    const tools = new McpToolHandlerMap([[CALL_API_TOOL, new CallApiTool(catalog, pending)]]);
    const factory = new McpServerFactory(tools, new McpResourceHandlerMap(), new McpPromptHandlerMap(), config, logger);
    const dispatcher = new McpDispatcher(factory, new McpSessionRegistry(factory, logger), config, logger);
    const mappings = new ServerKitParserMappings();
    mappings.set('json', new JsonParser(new JsonParserOptions()));
    const actor = { kind: 'user', platformRoles: new Set(['admin']), grant: { id: 'g-1', clientId: 'dyn_1', grants: new Set(['view', 'manage']) } };

    const app = new Koa();
    app.use(errorMiddleware() as unknown as Koa.Middleware);
    app.use(async (ctx, next) => {
        const scoped = new Map<unknown, unknown>([
            [ServerKitContext, ctx],
            [ServerKitBodyParser, new ServerKitBodyParser(mappings)],
            [McpDispatcher, dispatcher],
            [PolicyService, { assert: async () => {} }],
            [AuthorizationContext, { requireUser: () => actor }],
            [AfterCommit, new AfterCommit()],
            [Kysely, pool],
            [PgBossConnectionProvider, {}],
        ]);
        const container = {
            get: (token: { name?: string }) => scoped.get(token) ?? (token.name === 'DirectorConsoleService' ? { removeOrderItem } : undefined),
            override: (token: unknown, value: unknown) => scoped.set(token, value),
        };
        Object.assign(ctx, { authenticationSession: session, logger, requestId: 'req', ipAddress: '127.0.0.1', container });
        await next();
    });
    app.use(auditContextMiddleware() as unknown as Koa.Middleware);
    app.use(McpRouter.routes() as unknown as Koa.Middleware);
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>(resolve => server!.once('listening', () => resolve()));
    return { url: `http://127.0.0.1:${(server!.address() as AddressInfo).port}/mcp`, pool, pending, removeOrderItem };
}

/** An app connected in a session, able to be asked. */
async function connect(url: string) {
    let headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
    const post = (body: unknown, signal?: AbortSignal) => fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal });
    const opened = await post({
        jsonrpc: '2.0',
        id: 'init',
        method: 'initialize',
        params: { protocolVersion: '2025-06-18', capabilities: { elicitation: {} }, clientInfo: { name: 'test', version: '1' } },
    });
    await opened.text();
    headers = { ...headers, 'mcp-session-id': opened.headers.get('mcp-session-id')!, 'mcp-protocol-version': '2025-06-18' };

    /** Calls the destructive operation, and reads messages off its event stream one at a time. */
    const remove = async (id: number) => {
        const hangUp = new AbortController();
        const response = await post(
            {
                jsonrpc: '2.0',
                id,
                method: 'tools/call',
                params: { name: CALL_API_TOOL, arguments: { name: 'remove_a_running_order_item', arguments: { itemId: `item-${id}` } } },
            },
            hangUp.signal,
        );
        const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = '';
        const next = async (): Promise<Record<string, any> | undefined> => {
            for (;;) {
                const end = buffer.indexOf('\n\n');
                if (end >= 0) {
                    const data = buffer
                        .slice(0, end)
                        .split('\n')
                        .find(line => line.startsWith('data: '));
                    buffer = buffer.slice(end + 2);
                    if (data !== undefined) return JSON.parse(data.slice('data: '.length));
                    continue;
                }
                const { done, value } = await reader.read();
                if (done) return undefined;
                buffer += value;
            }
        };
        return { next, hangUp: () => hangUp.abort() };
    };
    const answer = async (question: Record<string, any>, action: string) =>
        (await post({ jsonrpc: '2.0', id: question.id, result: action === 'accept' ? { action, content: {} } : { action } })).status;
    const cancel = async (id: number) => (await post({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: id } })).status;
    return { remove, answer, cancel };
}

describe('confirmations waiting on a person', () => {
    it('leave connections for the answers, however many calls want to ask', async () => {
        expect(confirmationLimit(10)).toBeLessThan(10 / 2);
        const { url, pool, pending, removeOrderItem } = await serve(LIMIT);
        const app = await connect(url);

        const asked = [await app.remove(1), await app.remove(2)];
        const questions = [await asked[0]!.next(), await asked[1]!.next()];
        expect(questions.map(question => question?.method)).toEqual(['elicitation/create', 'elicitation/create']);

        // As many more as the pool has connections: before the cap, these took what was left of it.
        for (let id = 3; id < 3 + POOL_MAX; id++) {
            const refused = await (await app.remove(id)).next();
            expect(refused?.result).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('already waiting') }] });
        }
        await vi.waitFor(() => expect(pool.held).toBe(LIMIT));

        expect(await app.answer(questions[0]!, 'accept')).toBe(202);
        expect((await asked[0]!.next())?.result.isError).toBeUndefined();
        expect(await app.answer(questions[1]!, 'decline')).toBe(202);
        expect((await asked[1]!.next())?.result.isError).toBe(true);

        expect(removeOrderItem.mock.calls).toEqual([['item-1']]);
        await vi.waitFor(() => expect([pool.held, pending.size]).toEqual([0, 0]));
    });

    it('would otherwise shut the answers out: the stall the limit is for', async () => {
        const { url, pool } = await serve(Infinity);
        const app = await connect(url);
        const calls = await Promise.all(Array.from({ length: POOL_MAX }, (_, n) => app.remove(n + 1)));
        const questions = await Promise.all(calls.map(call => call.next()));
        expect(pool.held).toBe(POOL_MAX);

        const answered = app.answer(questions[0]!, 'decline');
        expect(await Promise.race([answered, new Promise(resolve => setTimeout(resolve, 200, 'stalled'))])).toBe('stalled');

        calls[1]!.hangUp();
        expect(await answered).toBe(202);
    });

    it('let go of the place and the connection when the app hangs up', async () => {
        const { url, pool, pending, removeOrderItem } = await serve(LIMIT);
        const app = await connect(url);
        const call = await app.remove(1);
        const question = await call.next();
        expect([pool.held, pending.size]).toEqual([1, 1]);

        call.hangUp();

        await vi.waitFor(() => expect([pool.held, pending.size]).toEqual([0, 0]));
        await app.answer(question!, 'accept');
        expect(removeOrderItem).not.toHaveBeenCalled();
    });

    it('let go of both when the app cancels the call and keeps its stream open', async () => {
        const { url, pool, pending, removeOrderItem } = await serve(LIMIT);
        const app = await connect(url);
        const call = await app.remove(1);
        await call.next();

        expect(await app.cancel(1)).toBe(202);

        await vi.waitFor(() => expect([pool.held, pending.size]).toEqual([0, 0]));
        expect(removeOrderItem).not.toHaveBeenCalled();
    });
});
