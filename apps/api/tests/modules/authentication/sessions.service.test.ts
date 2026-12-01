// The one read that tells a client which platform roles it holds. Everything it answers is
// already on the actor the authorization middleware built, so what is pinned here is the shape a
// phone reads — sorted roles, the actor id, and a refusal for anything that is not a person —
// rather than any resolution of roles, which is the middleware's and is tested there.

import { describe, expect, it, vi } from 'vitest';
import { IsHttpError } from '@maroonedsoftware/errors';

import { SessionsService } from '../../../src/modules/authentication/sessions.service.js';
import { AuthorizationContext } from '../../../src/modules/permissions/authorization.context.js';
import type { SystemActor, UserActor } from '../../../src/modules/permissions/authorization.context.js';
import type { SessionActivityService } from '../../../src/modules/authentication/session.activity.service.js';
import type { ResponseCookieJar } from '../../../src/modules/authentication/response.cookie.jar.js';
import { RequestCookieJar } from '../../../src/modules/authentication/request.cookie.jar.js';

/** A request that presented the given refresh cookie, or none. */
const presenting = (refreshToken?: string): RequestCookieJar => {
    const jar = new RequestCookieJar();
    if (refreshToken !== undefined) jar.setRefreshToken(refreshToken);
    return jar;
};

const userActor = (actorId: string, roles: ReadonlyArray<'admin' | 'listener'> = []): UserActor => ({
    kind: 'user',
    sessionToken: 'test-session',
    actorId,
    factors: [],
    platformRoles: new Set(roles),
});

const systemActor: SystemActor = { kind: 'system', sessionToken: '', source: 'test' };

/** Neither collaborator is reached by the read under test; they exist so the constructor is honest. */
const serviceFor = (actor: UserActor | SystemActor) =>
    new SessionsService({} as SessionActivityService, new AuthorizationContext(actor), {} as ResponseCookieJar, presenting());

describe('SessionsService.readCurrentSession', () => {
    it('names the operator as an admin', async () => {
        await expect(serviceFor(userActor('u-1', ['admin'])).readCurrentSession()).resolves.toEqual({ actorId: 'u-1', roles: ['admin'] });
    });

    it('names a listener as one', async () => {
        await expect(serviceFor(userActor('u-2', ['listener'])).readCurrentSession()).resolves.toEqual({ actorId: 'u-2', roles: ['listener'] });
    });

    it('answers the roles sorted, whatever order the store handed them over in', async () => {
        const { roles } = await serviceFor(userActor('u-3', ['listener', 'admin'])).readCurrentSession();

        expect(roles).toEqual(['admin', 'listener']);
    });

    it('answers no roles for an account nobody has granted one', async () => {
        // Which today is any account that did not come in through onboarding. The route's
        // `platform.view` gate refuses such a session before this runs; the service still has to
        // be honest about the shape if it is ever reached another way.
        await expect(serviceFor(userActor('u-4')).readCurrentSession()).resolves.toEqual({ actorId: 'u-4', roles: [] });
    });

    it('refuses anything that is not a person', async () => {
        await expect(serviceFor(systemActor).readCurrentSession()).rejects.toSatisfy(IsHttpError);
    });
});

describe('SessionsService.revokeCurrentSession', () => {
    it('ends nothing for a request made with an API key, and still clears the cookie', async () => {
        // The session ServerKit minted for a key is unpersisted, so it is never in the owner's list;
        // looked up there, it would read as somebody else's session and answer 403.
        const activity = { listSessionsForActor: vi.fn(), revokeSession: vi.fn() };
        const cookies = { clearRefreshToken: vi.fn() };
        const keyActor: UserActor = { ...userActor('u-5', ['admin']), apiKey: { id: 'k-1', name: 'doorbell', grants: new Set(['view']) } };
        const service = new SessionsService(
            activity as unknown as SessionActivityService,
            new AuthorizationContext(keyActor),
            cookies as unknown as ResponseCookieJar,
            presenting(),
        );

        await expect(service.revokeCurrentSession()).resolves.toBeUndefined();
        expect(cookies.clearRefreshToken).toHaveBeenCalledOnce();
        expect(activity.listSessionsForActor).not.toHaveBeenCalled();
        expect(activity.revokeSession).not.toHaveBeenCalled();
    });

    // An hour-long bearer has usually expired by the time somebody signs out, so the request arrives
    // anonymous. The refresh cookie still names the session, and that is what ends it on the station.
    it('ends the session behind the refresh cookie when the bearer has expired', async () => {
        const activity = { listSessionsForActor: vi.fn(), revokeSession: vi.fn(), revokeByRefreshToken: vi.fn(async () => true) };
        const cookies = { clearRefreshToken: vi.fn() };
        const service = new SessionsService(
            activity as unknown as SessionActivityService,
            new AuthorizationContext(systemActor),
            cookies as unknown as ResponseCookieJar,
            presenting('rt-1'),
        );

        await expect(service.revokeCurrentSession()).resolves.toBeUndefined();
        expect(activity.revokeByRefreshToken).toHaveBeenCalledWith('rt-1');
        expect(cookies.clearRefreshToken).toHaveBeenCalledOnce();
        expect(activity.listSessionsForActor).not.toHaveBeenCalled();
    });

    it('does not refuse a live bearer whose session the cookie just ended', async () => {
        // The cookie and the bearer name the same session, so it is already off the caller's list by
        // the time the bearer is checked; that is a finished sign-out, not somebody else's session.
        const activity = { listSessionsForActor: vi.fn(async () => []), revokeSession: vi.fn(), revokeByRefreshToken: vi.fn(async () => true) };
        const service = new SessionsService(
            activity as unknown as SessionActivityService,
            new AuthorizationContext(userActor('u-6', ['listener'])),
            { clearRefreshToken: vi.fn() } as unknown as ResponseCookieJar,
            presenting('rt-2'),
        );

        await expect(service.revokeCurrentSession()).resolves.toBeUndefined();
        expect(activity.revokeSession).not.toHaveBeenCalled();
    });

    it('still ends the bearer session when no cookie came with the request', async () => {
        // An installed app signing out with a live bearer: exactly what logout did before.
        const activity = {
            listSessionsForActor: vi.fn(async () => [{ sessionToken: 'test-session' }]),
            revokeSession: vi.fn(async () => undefined),
            revokeByRefreshToken: vi.fn(),
        };
        const service = new SessionsService(
            activity as unknown as SessionActivityService,
            new AuthorizationContext(userActor('u-7', ['listener'])),
            { clearRefreshToken: vi.fn() } as unknown as ResponseCookieJar,
            presenting(),
        );

        await service.revokeCurrentSession();
        expect(activity.revokeByRefreshToken).not.toHaveBeenCalled();
        expect(activity.revokeSession).toHaveBeenCalledWith('test-session');
    });
});

describe('SessionsService.revokeRefreshToken', () => {
    it('ends the session the token belongs to, with no bearer at all', async () => {
        const activity = { revokeByRefreshToken: vi.fn(async () => true) };
        const service = new SessionsService(
            activity as unknown as SessionActivityService,
            new AuthorizationContext(systemActor),
            {} as ResponseCookieJar,
            presenting(),
        );

        await expect(service.revokeRefreshToken({ refreshToken: 'rt-3' })).resolves.toBeUndefined();
        expect(activity.revokeByRefreshToken).toHaveBeenCalledWith('rt-3');
    });

    it('answers the same for a token that ended nothing', async () => {
        // Expired, already revoked or not the station's: the sign-out has already happened, and a
        // different answer would tell a caller which tokens are live.
        const activity = { revokeByRefreshToken: vi.fn(async () => false) };
        const service = new SessionsService(
            activity as unknown as SessionActivityService,
            new AuthorizationContext(systemActor),
            {} as ResponseCookieJar,
            presenting(),
        );

        await expect(service.revokeRefreshToken({ refreshToken: 'stale' })).resolves.toBeUndefined();
    });
});

describe('SessionsService, the caller’s own devices', () => {
    const listed = (sessionToken: string, issuedAt: string) => ({
        sessionToken,
        actorId: '6f1c1b1e-9d1a-4c43-9f3e-2a7c1f0b5d10',
        issuedAt,
        expiresAt: '2026-12-30T00:00:00.000Z',
        lastAccessedAt: issuedAt,
        factors: [],
        ip: null,
        userAgent: null,
        isCurrent: sessionToken === 'test-session',
    });

    const activityWith = (...sessions: ReturnType<typeof listed>[]) => ({
        listSessionsForActor: vi.fn(async () => sessions),
        revokeSession: vi.fn(async () => undefined),
        revokeAllOtherSessions: vi.fn(async () => sessions.length - 1),
    });

    const serviceOver = (activity: ReturnType<typeof activityWith>, actor: UserActor = userActor('u-1', ['listener'])) =>
        new SessionsService(activity as unknown as SessionActivityService, new AuthorizationContext(actor), {} as ResponseCookieJar, presenting());

    it('lists them newest first, with the one asking marked', async () => {
        const activity = activityWith(listed('older', '2026-11-01T00:00:00.000Z'), listed('test-session', '2026-11-20T00:00:00.000Z'));

        const { sessions } = await serviceOver(activity).listForCurrentUser();

        expect(sessions.map(s => s.sessionToken)).toEqual(['test-session', 'older']);
        expect(sessions[0]?.isCurrent).toBe(true);
        expect(activity.listSessionsForActor).toHaveBeenCalledWith('u-1', 'test-session');
    });

    it('ends one of the caller’s own sessions', async () => {
        const activity = activityWith(listed('test-session', '2026-11-20T00:00:00.000Z'), listed('phone', '2026-11-01T00:00:00.000Z'));

        await serviceOver(activity).revokeMine('phone');

        expect(activity.revokeSession).toHaveBeenCalledWith('phone');
    });

    it('never ends somebody else’s session, however well its token is known', async () => {
        // The caller's list is the only place a token is looked up, so a token from anybody
        // else's account is simply not found: 404, the same as one that never existed.
        const activity = activityWith(listed('test-session', '2026-11-20T00:00:00.000Z'));

        await expect(serviceOver(activity).revokeMine('somebody-elses')).rejects.toMatchObject({ statusCode: 404 });
        expect(activity.revokeSession).not.toHaveBeenCalled();
        expect(activity.listSessionsForActor).toHaveBeenCalledWith('u-1');
    });

    it('signs out every other device and says how many', async () => {
        const activity = activityWith(
            listed('test-session', '2026-11-20T00:00:00.000Z'),
            listed('a', '2026-11-02T00:00:00.000Z'),
            listed('b', '2026-11-01T00:00:00.000Z'),
        );

        await expect(serviceOver(activity).revokeMyOtherSessions()).resolves.toEqual({ ended: 2 });
        expect(activity.revokeAllOtherSessions).toHaveBeenCalledWith('u-1', 'test-session');
    });

    it('refuses a request made with an API key', async () => {
        const activity = activityWith(listed('test-session', '2026-11-20T00:00:00.000Z'));
        const keyed: UserActor = { ...userActor('u-1', ['listener']), apiKey: {} } as unknown as UserActor;

        await expect(serviceOver(activity, keyed).revokeMine('test-session')).rejects.toSatisfy(IsHttpError);
        expect(activity.revokeSession).not.toHaveBeenCalled();
    });
});
