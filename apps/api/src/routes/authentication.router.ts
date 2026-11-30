import { ServerKitRouter, bodyParserMiddleware } from '@maroonedsoftware/koa';
import { AuthenticationRegistrationService } from '#src/modules/authentication/authentication.registration.service.js';
import { AuthenticationService } from '#src/modules/authentication/authentication.service.js';
import {
    AuthenticationLoginStart,
    AuthenticationLoginStartResponse,
    AuthenticationRegistration,
    AuthenticationRegistrationInput,
    AuthenticationRegistrationVerification,
    AuthenticationRequest,
    AuthenticationTokenOutput,
    AuthenticationTokenResponseOutput,
    OidcLoginCallback,
    OidcProviderSummary,
} from '../modules/authentication/types/authentication.types.js';
import { parseAndValidate } from '@maroonedsoftware/zod';

/**
 * generated from [authentication.ck](../../data/contracts/authentication/authentication.ck)
 */
export const AuthenticationRouter = ServerKitRouter();

/**
 * Request authenticated token
 * from [authentication.ck](../../data/contracts/authentication/authentication.ck) `POST /auth/token`
 * anonymous access, no security required
 */
AuthenticationRouter.post('/auth/token', bodyParserMiddleware(['urlencoded', 'json']), async ctx => {
    const body = await parseAndValidate(ctx.parsedBody, AuthenticationRequest);

    const service = ctx.container.get(AuthenticationService);
    const result: AuthenticationTokenResponseOutput = await service.requestToken(body);

    ctx.status = 201;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Register a new login
 * from [authentication.ck](../../data/contracts/authentication/authentication.ck) `POST /auth/login/register`
 * anonymous access, no security required
 */
AuthenticationRouter.post('/auth/login/register', bodyParserMiddleware(['json']), async ctx => {
    const body = await parseAndValidate(ctx.parsedBody, AuthenticationRegistrationInput);

    const service = ctx.container.get(AuthenticationRegistrationService);
    const result: AuthenticationRegistration = await service.registerLogin(body);

    ctx.status = 201;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Verify a login registration
 * from [authentication.ck](../../data/contracts/authentication/authentication.ck) `POST /auth/login/verify`
 * anonymous access, no security required
 */
AuthenticationRouter.post('/auth/login/verify', bodyParserMiddleware(['json']), async ctx => {
    const body = await parseAndValidate(ctx.parsedBody, AuthenticationRegistrationVerification);

    const service = ctx.container.get(AuthenticationRegistrationService);
    const result: AuthenticationTokenOutput = await service.verifyLoginRegistration(body);

    ctx.status = 201;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Start a password-less login process
 * from [authentication.ck](../../data/contracts/authentication/authentication.ck) `POST /auth/login/start`
 * anonymous access, no security required
 */
AuthenticationRouter.post('/auth/login/start', bodyParserMiddleware(['json']), async ctx => {
    const body = await parseAndValidate(ctx.parsedBody, AuthenticationLoginStart);

    const service = ctx.container.get(AuthenticationService);
    const result: AuthenticationLoginStartResponse = await service.startLogin(body);

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * The identity providers the sign-in page offers beside a password, in the order the operator listed them. Empty when none is set up
 * from [authentication.ck](../../data/contracts/authentication/authentication.ck) `GET /auth/login/oidc/providers`
 * anonymous access, no security required
 */
AuthenticationRouter.get('/auth/login/oidc/providers', async ctx => {
    const service = ctx.container.get(AuthenticationService);
    const result: OidcProviderSummary[] = await service.listOidcProviders();

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * OIDC callback endpoint. The IdP redirects the user-agent here with `code` and `state`. Server completes the authorization, issues a session, and returns an HTML page that hands the token back to the SPA.
 * from [authentication.ck](../../data/contracts/authentication/authentication.ck) `GET /auth/login/oidc/callback`
 * anonymous access, no security required
 * @internal
 */
AuthenticationRouter.get('/auth/login/oidc/callback', async ctx => {
    const query = await parseAndValidate(ctx.query, OidcLoginCallback.strict());

    const service = ctx.container.get(AuthenticationService);
    const result: { body: string; headers: { contentSecurityPolicy: string } } = await service.handleOidcCallback(query);

    ctx.status = 200;
    ctx.set('content-security-policy', String(result.headers['contentSecurityPolicy']));
    ctx.type = 'text/html';
    ctx.body = result.body;
});
