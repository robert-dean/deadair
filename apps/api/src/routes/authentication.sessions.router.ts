import { z } from 'zod';
import { ServerKitRouter, bodyParserMiddleware, requirePolicy } from '@maroonedsoftware/koa';
import { SessionsService } from '#src/modules/authentication/sessions.service.js';
import { AuthSession, RevokeRefreshTokenRequest, SessionList, SessionsEnded } from '../modules/authentication/types/authentication.types.js';
import { parseAndValidate } from '@maroonedsoftware/zod';

/**
 * generated from [authentication.sessions.ck](../../data/contracts/authentication/authentication.sessions.ck)
 */
export const AuthenticationSessionsRouter = ServerKitRouter();

/**
 * revoke the caller's current session (self sign-out). Deliberately carries no policy gate: signing out must always clear the browser's httpOnly refresh cookie, including for a caller whose access token has already expired. A 401 here would leave a 30-day refresh cookie behind that silently signs the user back in on the next page load. SessionsService revokes the session only when the caller is actually authenticated; an anonymous caller still gets 204 and a cleared cookie.
 * from [authentication.sessions.ck](../../data/contracts/authentication/authentication.sessions.ck) `POST /auth/logout`
 * anonymous access, no security required
 */
AuthenticationSessionsRouter.post('/auth/logout', async ctx => {
    const service = ctx.container.get(SessionsService);
    await service.revokeCurrentSession();

    ctx.status = 204;
});

/**
 * End the session a refresh token belongs to, and every session refreshed from it. For an app that holds its own refresh token: call it when signing out, alongside /auth/logout. Needs no bearer, since the app's may have expired, and answers 204 whatever the token was, because a token that ends nothing (expired, already revoked, not the station's) is a sign-out that already happened.
 * from [authentication.sessions.ck](../../data/contracts/authentication/authentication.sessions.ck) `POST /auth/revoke`
 * anonymous access, no security required
 */
AuthenticationSessionsRouter.post('/auth/revoke', bodyParserMiddleware(['json']), async ctx => {
    const body = await parseAndValidate(ctx.parsedBody, RevokeRefreshTokenRequest);

    const service = ctx.container.get(SessionsService);
    await service.revokeRefreshToken(body);

    ctx.status = 204;
});

/**
 * Who the caller is and which platform roles they hold
 * from [authentication.sessions.ck](../../data/contracts/authentication/authentication.sessions.ck) `GET /auth/session`
 */
AuthenticationSessionsRouter.get('/auth/session', requirePolicy({ policy: 'platform.view' }), async ctx => {
    const service = ctx.container.get(SessionsService);
    const result: AuthSession = await service.readCurrentSession();

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Every device the caller is signed in on, newest first. The one making this request is marked `isCurrent`
 * from [authentication.sessions.ck](../../data/contracts/authentication/authentication.sessions.ck) `GET /auth/sessions`
 */
AuthenticationSessionsRouter.get('/auth/sessions', requirePolicy({ policy: 'platform.view' }), async ctx => {
    const service = ctx.container.get(SessionsService);
    const result: SessionList = await service.listForCurrentUser();

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Sign out every device the caller is signed in on except this one
 * from [authentication.sessions.ck](../../data/contracts/authentication/authentication.sessions.ck) `POST /auth/sessions/sign-out-others`
 */
AuthenticationSessionsRouter.post('/auth/sessions/sign-out-others', requirePolicy({ policy: 'platform.view' }), async ctx => {
    const service = ctx.container.get(SessionsService);
    const result: SessionsEnded = await service.revokeMyOtherSessions();

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Sign out one of the caller's own devices. A session that is not the caller's answers 404, as one that does not exist does
 * from [authentication.sessions.ck](../../data/contracts/authentication/authentication.sessions.ck) `DELETE /auth/sessions/{sessionToken}`
 */
AuthenticationSessionsRouter.delete('/auth/sessions/:sessionToken', requirePolicy({ policy: 'platform.view' }), async ctx => {
    const { sessionToken } = await parseAndValidate(
        ctx.params,
        z.strictObject({
            sessionToken: z.string().max(255),
        }),
    );

    const service = ctx.container.get(SessionsService);
    await service.revokeMine(sessionToken);

    ctx.status = 204;
});
