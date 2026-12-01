// Enrolling a factor on a signed-in session is a privilege change, so it has to end that session
// and bind the factor to a new one, the way a step-up does. Adding it to the session the request
// came in on would let a token stolen before the enrolment pass the MFA and strong-factor gates
// afterwards. This runs the library's real session service over an in-memory cache, because what
// is being proved is that the OLD token stops resolving, which a double would only assert.
//
// Built off the prototype with only the collaborators on this path, the way the other
// authentication tests are.

import { describe, expect, it, vi } from 'vitest';
import { DateTime, Duration } from 'luxon';
import { AuthenticationSessionService, AuthenticationSessionServiceOptions } from '@maroonedsoftware/authentication';
import type { AuthenticationSessionFactor, JwtProvider } from '@maroonedsoftware/authentication';
import type { CacheProvider } from '@maroonedsoftware/cache';
import { IsHttpError } from '@maroonedsoftware/errors';

import { AuthenticationRegistrationService } from '../../../src/modules/authentication/authentication.registration.service.js';

const ACTOR_ID = '11111111-1111-4111-8111-111111111111';

/** Enough of a Redis for the session service: strings, sets, and an atomic take. */
const memoryCache = () => {
    const values = new Map<string, string>();
    const sets = new Map<string, Set<string>>();
    return {
        get: async (key: string) => values.get(key) ?? null,
        set: async (key: string, value: string) => void values.set(key, value),
        add: async (key: string, value: string) => (values.has(key) ? false : (values.set(key, value), true)),
        update: async (key: string, value: string) => void values.set(key, value),
        delete: async (key: string) => {
            const value = values.get(key) ?? null;
            values.delete(key);
            return value;
        },
        take: async (key: string) => {
            const value = values.get(key) ?? null;
            values.delete(key);
            return value;
        },
        setAdd: async (key: string, member: string) => {
            const set = sets.get(key) ?? new Set<string>();
            sets.set(key, set);
            const added = !set.has(member);
            set.add(member);
            return added;
        },
        setRemove: async (key: string, member: string) => sets.get(key)?.delete(member) ?? false,
        setMembers: async (key: string) => [...(sets.get(key) ?? [])],
    } as unknown as CacheProvider;
};

const factor = (method: string, methodId: string, kind: string): AuthenticationSessionFactor =>
    ({
        method,
        methodId,
        kind,
        issuedAt: DateTime.utc().startOf('second'),
        authenticatedAt: DateTime.utc().startOf('second'),
    }) as AuthenticationSessionFactor;

const build = async (options: { sessionEnded?: boolean } = {}) => {
    const jwtProvider = {
        create: vi.fn(() => ({ token: 'jwt', decoded: { exp: Math.floor(Date.now() / 1000) + 3600 } })),
        decode: vi.fn(),
    } as unknown as JwtProvider;
    const sessionService = new AuthenticationSessionService(
        new AuthenticationSessionServiceOptions('https://station.example', 'https://station.example', Duration.fromObject({ days: 30 })),
        memoryCache(),
        jwtProvider,
    );
    const old = await sessionService.createSession(ACTOR_ID, { actorType: 'user' }, factor('password', 'pw-1', 'knowledge'));
    if (options.sessionEnded) await sessionService.deleteSession(old.sessionToken);

    const enrolled = factor('authenticator', 'totp-1', 'possession');
    const handler = { verifyFactorRegistration: vi.fn().mockResolvedValue(enrolled) };
    const service = Object.create(AuthenticationRegistrationService.prototype) as AuthenticationRegistrationService;
    Object.assign(service, {
        authorizationContext: {
            requireAuthentication: () => ({ actorId: ACTOR_ID, sessionToken: old.sessionToken }),
            actor: { kind: 'user' },
        },
        factorHandlerMap: new Map([['authenticator', handler]]),
        sessionService,
    });

    const verify = () => service.verifyFactorRegistration({ method: 'authenticator', registrationId: 'r-1', code: '123456' } as never);
    return { verify, sessionService, old };
};

describe('verifying a factor registration', () => {
    it('ends the session the request came in on and binds the new factor to a new one', async () => {
        const h = await build();

        const token = await h.verify();

        expect(token).toMatchObject({ refresh_token: expect.any(String) });
        // The pre-enrolment session is gone, so a token stolen before the enrolment resolves to nothing.
        expect(await h.sessionService.getSession(h.old.sessionToken)).toBeUndefined();

        const live = await h.sessionService.getSessionsForSubject(ACTOR_ID);
        expect(live).toHaveLength(1);
        const [session] = live;
        expect(session!.sessionToken).not.toBe(h.old.sessionToken);
        expect(session!.familyId).toBe(h.old.familyId);
        expect(session!.factors.map(f => f.methodId)).toEqual(['pw-1', 'totp-1']);
    });

    it('refuses a session that has already ended rather than signing the caller in afresh', async () => {
        const h = await build({ sessionEnded: true });

        const error = await h.verify().catch((e: unknown) => e);

        expect(IsHttpError(error) && error.statusCode).toBe(401);
        expect(await h.sessionService.getSessionsForSubject(ACTOR_ID)).toHaveLength(0);
    });
});
