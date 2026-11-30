// This middleware IS the policy on the three audio routes, which are `security: none` in the
// contract because a headerless fetch has no session for a policy to read. A hole here is a
// full-length record served to whoever asks for it.
//
// The list of paths is as load-bearing as the check, in both directions: a route on the list is
// gated, and a `security: none` audio route that is NOT on the list is open. The last describe reads
// the contracts and holds the two together.

import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import Koa from 'koa';
import { ServerKitRouter, errorMiddleware } from '@maroonedsoftware/koa';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { invalidAuthenticationSession } from '@maroonedsoftware/authentication';
import { PolicyService } from '@maroonedsoftware/policies';

import { SIGNED_AUDIO_PATHS, isSignedAudioPath, signedAudioMiddleware } from '../../../src/server/middleware/signed.audio.middleware.js';
import { LiquidsoapEndpoint } from '../../../src/modules/playout/liquidsoap.endpoint.js';
import { signAudioPath } from '../../../src/modules/playout/playout.audio.token.js';
import { BRIDGE_PATH_PREFIX } from '../../../src/server/middleware/bridge.secret.middleware.js';

const SECRET = 'bridge-secret';
const SEGMENT = '/segments/8c1c9f2e-3b6a-4d1e-9c1a-2f3b4c5d6e7f/audio';
const STORED = `/audio/${'ab'.repeat(32)}/mp3`;
const TRACK = '/playout/audio/8c1c9f2e-3b6a-4d1e-9c1a-2f3b4c5d6e7f';

// Explicitly, for the reason `art.router.test.ts` gives: `listen(0)` on the wildcard is flaky under a
// sandbox that has no route to every interface it binds.
const LOOPBACK = '127.0.0.1';

/** A policy service whose only policy is the read floor, granted to whoever the test says. */
const policies = (granted: boolean) => ({
    assert: vi.fn(async (policy: string) => {
        if (policy !== 'platform.view') throw new Error(`unexpected policy ${policy}`);
        if (!granted) throw Object.assign(new Error('platform_view_required'), { status: 403 });
    }),
});

/**
 * A request as Koa presents it, with the parts this middleware touches: the path, the query, the
 * session the authentication middleware left, and the scoped container.
 */
const request = (path: string, options: { query?: Record<string, string>; session?: 'user' | 'none'; granted?: boolean; secret?: string } = {}) => {
    const service = policies(options.granted ?? true);
    return {
        path,
        query: options.query ?? {},
        authenticationSession: options.session === 'user' ? { sessionToken: 's', claims: { actorType: 'user' } } : invalidAuthenticationSession,
        container: {
            get: (token: unknown) => {
                if (token === LiquidsoapEndpoint) return { secret: () => options.secret ?? SECRET };
                if (token === PolicyService) return service;
                return undefined;
            },
        },
        service,
    };
};

async function run(ctx: ReturnType<typeof request>): Promise<{ passed: boolean; status?: number }> {
    const next = vi.fn(async () => {});
    try {
        await signedAudioMiddleware()(ctx as never, next);
        return { passed: next.mock.calls.length > 0 };
    } catch (error) {
        return { passed: false, status: (error as { status?: number; statusCode?: number }).status ?? (error as { statusCode?: number }).statusCode };
    }
}

describe('signedAudioMiddleware', () => {
    it('lets a URL signed over its path through, with no session at all', async () => {
        const t = signAudioPath(SECRET, SEGMENT, Date.now() + 60_000);

        expect(await run(request(SEGMENT, { query: { t } }))).toEqual({ passed: true });
    });

    it.each([SEGMENT, STORED, TRACK])('gates %s', async path => {
        const t = signAudioPath(SECRET, path, Date.now() + 60_000);

        expect(await run(request(path, { query: { t } }))).toEqual({ passed: true });
        expect((await run(request(path))).status).toBe(401);
    });

    it('takes the spent token off the query, so a route validating its query strictly never sees it', async () => {
        const t = signAudioPath(SECRET, SEGMENT, Date.now() + 60_000);
        const ctx = request(SEGMENT, { query: { t, rendition: 'share' } });

        expect(await run(ctx)).toEqual({ passed: true });
        expect(ctx.query).toEqual({ rendition: 'share' });
    });

    it('refuses a token cut for another path', async () => {
        const t = signAudioPath(SECRET, STORED, Date.now() + 60_000);

        expect((await run(request(SEGMENT, { query: { t } }))).status).toBe(401);
    });

    it('refuses an expired token', async () => {
        const t = signAudioPath(SECRET, SEGMENT, Date.now() - 1_000);

        expect((await run(request(SEGMENT, { query: { t } }))).status).toBe(401);
    });

    it('refuses every token while the secret is unseeded', async () => {
        const t = signAudioPath('', SEGMENT, Date.now() + 60_000);

        expect((await run(request(SEGMENT, { query: { t }, secret: '' }))).status).toBe(401);
    });

    it('does not let a session rescue a bad token', async () => {
        // A caller presenting a token is the player; a wrong one is a wrong one.
        expect((await run(request(SEGMENT, { query: { t: 'nonsense' }, session: 'user' }))).status).toBe(401);
    });

    it('holds a call with no token to the read floor, exactly as the generated route would', async () => {
        const ctx = request(SEGMENT, { session: 'user', granted: true });

        expect(await run(ctx)).toEqual({ passed: true });
        expect(ctx.service.assert).toHaveBeenCalledWith('platform.view', expect.anything());
    });

    it('refuses a session that does not hold the floor', async () => {
        expect((await run(request(SEGMENT, { session: 'user', granted: false }))).status).toBe(403);
    });

    it('refuses no session and no token with a 401', async () => {
        expect((await run(request(SEGMENT))).status).toBe(401);
    });

    // `@koa/router` is case-insensitive and serves a path with a trailing slash as the path without
    // one, so each of these reaches an audio route, and each must meet the gate.
    it.each([
        SEGMENT.toUpperCase(),
        `${SEGMENT}/`,
        STORED.toUpperCase(),
        `${STORED}/`,
        TRACK.toUpperCase(),
        `${TRACK}/`,
        '/Playout/Audio/8C1C9F2E-3B6A-4D1E-9C1A-2F3B4C5D6E7F',
    ])('gates %s, a spelling the router serves', async path => {
        expect((await run(request(path))).status).toBe(401);
    });

    it('accepts a signed URL with a trailing slash the router ignores', async () => {
        const t = signAudioPath(SECRET, TRACK, Date.now() + 60_000);

        expect(await run(request(`${TRACK}/`, { query: { t } }))).toEqual({ passed: true });
    });

    it('refuses a signed URL whose path was re-cased, rather than serving it', async () => {
        // The token signs the path the station minted. A re-cased copy is not that path, and failing
        // closed is the right way to be wrong.
        const t = signAudioPath(SECRET, TRACK, Date.now() + 60_000);

        expect((await run(request(TRACK.toUpperCase(), { query: { t } }))).status).toBe(401);
    });

    it('leaves every other path alone', async () => {
        for (const path of [
            '/segments',
            '/segments/not-a-uuid/audio',
            '/audio/short/mp3',
            '/playout/status',
            `${BRIDGE_PATH_PREFIX}aired`,
            '/pads/8c1c9f2e-3b6a-4d1e-9c1a-2f3b4c5d6e7f/audio',
        ]) {
            expect(await run(request(path)), path).toEqual({ passed: true });
        }
    });
});

/**
 * The contracts and the list, held together. Every `security: none` operation in the two areas that
 * serve audio is either under the bridge prefix, where the bridge gate covers it, or matched by this
 * middleware; and every pattern on the list matches a route that exists.
 */
describe('the audio routes the contracts leave to this middleware', () => {
    const contracts = join(import.meta.dirname, '../../../data/contracts');
    const areas = ['render/render.ck', 'playout/playout.ck', 'stream/stream.archive.ck'];

    /** Each operation's path and whether any of its methods is `security: none`. */
    const anonymousOperations = (file: string): string[] => {
        const text = readFileSync(join(contracts, file), 'utf8');
        const found: string[] = [];
        const blocks = text.split(/^operation(?:\([^)]*\))?\s+/m).slice(1);
        for (const block of blocks) {
            const path = block.split(':')[0]!.trim();
            if (/^\s*security:\s*none\s*$/m.test(block)) found.push(path);
        }
        return found;
    };

    /** A concrete path for a template, so the patterns can be asked about it. */
    const exampleOf = (template: string): string =>
        template
            // A recording is named by when it began rather than by a uuid.
            .replace(/^(\/archive\/recordings\/)\{id\}/, '$12026-10-27T21-03-12-live')
            .replace(/\{(id|sourceId)\}/g, '8c1c9f2e-3b6a-4d1e-9c1a-2f3b4c5d6e7f')
            .replace(/\{checksum\}/g, 'ab'.repeat(32))
            .replace(/\{ext\}/g, 'mp3');

    it('gates every anonymous audio route, and leaves the bridge to its own gate', () => {
        const anonymous = areas.flatMap(anonymousOperations);
        expect(anonymous.length).toBeGreaterThan(0);

        for (const template of anonymous) {
            const example = exampleOf(template);
            const covered = example.startsWith(BRIDGE_PATH_PREFIX) || isSignedAudioPath(example);
            expect(covered, `${template} is security: none and nothing gates it`).toBe(true);
        }
    });

    it('names no route the contracts do not serve', () => {
        const examples = areas.flatMap(anonymousOperations).map(exampleOf);

        for (const pattern of SIGNED_AUDIO_PATHS) {
            expect(
                examples.some(example => pattern.test(example)),
                `${pattern} matches no contract route`,
            ).toBe(true);
        }
    });

    it('no longer leaves the pad route open', () => {
        expect(anonymousOperations('render/render.ck')).not.toContain('/pads/{id}/audio');
    });
});

// The list is only as wide as the paths the ROUTER would serve. So this mounts a real router with the
// three audio routes behind the real middleware and asks for every spelling of them somebody might
// try with no session and no token: each is either refused by the gate or unknown to the router, and
// none of them reaches a handler.
describe('signedAudioMiddleware against the router it guards', () => {
    let server: Server | undefined;

    afterEach(async () => {
        await new Promise<void>(resolve => (server ? server.close(() => resolve()) : resolve()));
        server = undefined;
    });

    const serve = async () => {
        const handled = vi.fn();
        const router = ServerKitRouter();
        for (const template of ['/segments/:id/audio', '/audio/:checksum/:ext', '/playout/audio/:sourceId']) {
            router.get(template, async ctx => {
                handled(ctx.path);
                ctx.status = 200;
                ctx.body = 'audio';
            });
        }

        const app = new Koa();
        app.use(errorMiddleware() as unknown as Koa.Middleware);
        app.use(async (ctx, next) => {
            const stub = request(ctx.path);
            (ctx as unknown as { container: unknown }).container = stub.container;
            (ctx as unknown as { authenticationSession: unknown }).authenticationSession = stub.authenticationSession;
            await next();
        });
        app.use(signedAudioMiddleware() as unknown as Koa.Middleware);
        app.use(router.routes() as unknown as Koa.Middleware);

        server = app.listen(0, LOOPBACK);
        await new Promise<void>(resolve => server!.once('listening', () => resolve()));
        return { base: `http://${LOOPBACK}:${(server!.address() as AddressInfo).port}`, handled };
    };

    const get = (url: string): Promise<number> =>
        new Promise((resolve, reject) => {
            const req = httpRequest(url, { method: 'GET' }, response => {
                response.resume();
                response.on('end', () => resolve(response.statusCode ?? 0));
            });
            req.on('error', reject);
            req.end();
        });

    it('serves a signed URL, so the harness is real', async () => {
        const { base, handled } = await serve();
        const t = signAudioPath(SECRET, TRACK, Date.now() + 60_000);

        expect(await get(`${base}${TRACK}?t=${encodeURIComponent(t)}`)).toBe(200);
        expect(handled).toHaveBeenCalledOnce();
    });

    it.each([
        SEGMENT,
        SEGMENT.toUpperCase(),
        `${SEGMENT}/`,
        '/Segments/8c1c9f2e-3b6a-4d1e-9c1a-2f3b4c5d6e7f/Audio',
        STORED,
        STORED.toUpperCase(),
        `${STORED}/`,
        TRACK,
        TRACK.toUpperCase(),
        `${TRACK}/`,
        '/PLAYOUT/audio/8c1c9f2e-3b6a-4d1e-9c1a-2f3b4c5d6e7f/',
        '/playout/%61udio/8c1c9f2e-3b6a-4d1e-9c1a-2f3b4c5d6e7f',
        '//playout/audio/8c1c9f2e-3b6a-4d1e-9c1a-2f3b4c5d6e7f',
        // The router decodes a PARAM before the route sees it, so one encoded character of an id
        // used to miss every pattern and still arrive as a valid id.
        '/playout/audio/%38c1c9f2e-3b6a-4d1e-9c1a-2f3b4c5d6e7f',
        '/playout/audio/8c1c9f2e%2D3b6a-4d1e-9c1a-2f3b4c5d6e7f/',
        '/segments/8c1c9f2e-3b6a-4d1e-9c1a-2f3b4c5d6e7%66/audio',
        `/audio/%61b${'ab'.repeat(31)}/mp3`,
        `/audio/${'ab'.repeat(32)}/%6Dp3`,
    ])('never serves %s without a token or a session', async path => {
        const { base, handled } = await serve();

        const status = await get(`${base}${path}`);

        expect([401, 404]).toContain(status);
        expect(handled).not.toHaveBeenCalled();
    });
});
