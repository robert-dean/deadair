import { AppConfig } from '@maroonedsoftware/appconfig';
import { IsOAuthError, OAuthAuthorizationServer } from '@maroonedsoftware/authentication';
import { httpError } from '@maroonedsoftware/errors';
import { ServerKitRouter, bodyParserMiddleware, type ServerKitContext, type ServerKitRouterMiddleware } from '@maroonedsoftware/koa';
import { DateTime } from 'luxon';
import { RateLimiterMemory } from 'rate-limiter-flexible';
import { DeadairOAuthClientRepository } from '#modules/oauth/repositories/oauth.client.repository.js';
import { MCP_PATH, OAuthOptions } from '#modules/oauth/oauth.options.js';
import { oauthIsEnabled } from '#modules/oauth/oauth.settings.js';
import { rateLimitMiddleware } from '#src/server/middleware/rate.limit.middleware.js';
import { OAUTH_CLIENT_AUTHORIZATION } from '#src/server/middleware/oauth.client.credential.middleware.js';

/**
 * The station's OAuth endpoints that the RFCs fix the shape of: the two discovery documents, dynamic
 * client registration, and the token endpoint.
 *
 * **The one router in this folder that is not generated, and why.** ContractKit pins one success
 * status per operation and ServerKit renders a thrown error as `{ statusCode, message, details }`,
 * where RFC 6749 wants `{ error, error_description }` from the token endpoint and RFC 7591 a 201 with
 * its own error body from registration. A generated route could produce neither. What the console
 * calls (consent, clients, grants) IS generated, from `data/contracts/oauth`.
 *
 * The flow is the library's (`OAuthAuthorizationServer`); every handler here is a line or two. While
 * OAuth is switched off, or on a station with no public address to be an issuer at, every one answers
 * 404 and resolves nothing, so a station that never turned it on looks exactly as it did.
 *
 * The discovery documents are at the ORIGIN (see `OAuthOptions`), which every edge forwards here
 * with the path kept; the two POSTs are under `/api` like everything else.
 */
export const OAuthProtocolRouter = ServerKitRouter();

/** The authorization server, or a 404 when there is none to answer for. */
function serverFor(ctx: ServerKitContext): OAuthAuthorizationServer {
    const config = ctx.container.get(AppConfig);
    if (!oauthIsEnabled(config) || OAuthOptions.fromConfig(config) === undefined) throw httpError(404);
    return ctx.container.get(OAuthAuthorizationServer);
}

/** An `OAuthError` as RFC 6749 §5.2 renders it; anything else is the error middleware's. */
function renderOAuthError(ctx: ServerKitContext, error: unknown): void {
    if (!IsOAuthError(error)) throw error;
    ctx.status = error.statusCode;
    for (const [name, value] of Object.entries(error.headers ?? {})) ctx.set(name, value);
    ctx.type = 'application/json';
    ctx.body = error.toBody();
}

/**
 * Says why the token endpoint refused, which is otherwise visible only to the client: RFC 6749 wants a
 * 400 rendered here rather than thrown, so the error middleware never logs one. A refused refresh is
 * what a connector that has lost its session does, and it shows the operator nothing but a connector
 * with no tools. Names the request's public fields and never a token, code or secret.
 */
function logRefusedToken(ctx: ServerKitContext, error: unknown): void {
    if (!IsOAuthError(error)) return;
    const body = (ctx.parsedBody ?? {}) as Record<string, unknown>;
    ctx.logger.warn('oauth: token refused', {
        error: error.code,
        description: error.description,
        grantType: body.grant_type,
        clientId: body.client_id,
    });
}

/**
 * Tighter than the station-wide limit, per caller: registration writes a row per call, and the token
 * endpoint is where a guessed code or a stolen refresh token is tried. Claude registers once per
 * connection and refreshes at most every few minutes, so twenty a minute is far above any honest
 * use. In memory, because the station is one process.
 */
const oauthLimiter = new RateLimiterMemory({ points: 20, duration: 60 });
const limitOAuth: ServerKitRouterMiddleware = async (ctx, next) => {
    await rateLimitMiddleware(oauthLimiter, ctx.container.get(AppConfig))(ctx, next);
};

/**
 * How many apps may be registered by themselves at once. Registration is open to anybody who can reach
 * the station while OAuth is on, so the rate limit above bounds how fast rows arrive and this bounds how
 * many there can be. Claude registers once per connection and a client lapses ninety days after it was
 * last used, so a station with a few operators holds a handful; this is far above any honest count. A
 * pre-registered client is not counted and cannot be refused by it.
 */
export const MAX_LIVE_DYNAMIC_CLIENTS = 500;

/**
 * Refuses a registration once the station holds {@link MAX_LIVE_DYNAMIC_CLIENTS}, with RFC 6749's
 * `temporarily_unavailable` (RFC 7591 defines no error for it) and a warning, since an operator who
 * hits this has either a flood to look at or a nightly sweep that is not running.
 */
const capDynamicClients: ServerKitRouterMiddleware = async (ctx, next) => {
    const live = await ctx.container.get(DeadairOAuthClientRepository).countLiveDynamic(DateTime.utc());
    if (live < MAX_LIVE_DYNAMIC_CLIENTS) {
        await next();
        return;
    }
    ctx.logger.warn('oauth: registration refused, the station holds as many self-registered apps as it allows', {
        live,
        limit: MAX_LIVE_DYNAMIC_CLIENTS,
    });
    ctx.status = 503;
    ctx.set('retry-after', '3600');
    ctx.type = 'application/json';
    ctx.body = {
        error: 'temporarily_unavailable',
        error_description: 'This station is not registering new apps right now. Ask its operator to create a client for this app.',
    };
};

const authorizationServerMetadata: ServerKitRouterMiddleware = async ctx => {
    ctx.type = 'application/json';
    ctx.body = serverFor(ctx).metadata();
};

const protectedResourceMetadata: ServerKitRouterMiddleware = async ctx => {
    const server = serverFor(ctx);
    const oauth = OAuthOptions.fromConfig(ctx.container.get(AppConfig));
    const metadata = oauth === undefined ? undefined : server.resourceMetadata(oauth.resource);
    if (metadata === undefined) throw httpError(404);
    ctx.type = 'application/json';
    ctx.body = metadata;
};

// RFC 8414 §3: the issuer is the origin, so this is its metadata's only address.
OAuthProtocolRouter.get('/.well-known/oauth-authorization-server', authorizationServerMetadata);

// RFC 9728 §3: the path-inserted form is what the MCP endpoint's 401 names; the root form is what a
// client tries when it has no challenge to read. One resource, so both answer the same document.
OAuthProtocolRouter.get(`/.well-known/oauth-protected-resource/api${MCP_PATH}`, protectedResourceMetadata);
OAuthProtocolRouter.get('/.well-known/oauth-protected-resource', protectedResourceMetadata);

// RFC 7591: an app registering itself. JSON only, as the RFC says; 201 with the registration.
OAuthProtocolRouter.post('/auth/oauth/register', limitOAuth, capDynamicClients, bodyParserMiddleware(['json']), async ctx => {
    const server = serverFor(ctx);
    try {
        const { response } = await server.register(ctx.parsedBody);
        ctx.status = 201;
        ctx.type = 'application/json';
        ctx.body = response;
    } catch (error) {
        renderOAuthError(ctx, error);
    }
});

// RFC 6749 §3.2: form-encoded is the standard, and what Claude sends; JSON is accepted as well.
// Never cached, per §5.1.
OAuthProtocolRouter.post('/auth/oauth/token', limitOAuth, bodyParserMiddleware(['urlencoded', 'json']), async ctx => {
    const server = serverFor(ctx);
    ctx.set('Cache-Control', 'no-store');
    ctx.set('Pragma', 'no-cache');
    try {
        const body = (ctx.parsedBody ?? {}) as Record<string, unknown>;
        ctx.type = 'application/json';
        // The authentication middleware has deleted `Authorization` by now; a Basic credential was
        // set aside for this route before it did (oauth.client.credential.middleware).
        const authorization = (ctx.state as Record<string, unknown>)[OAUTH_CLIENT_AUTHORIZATION];
        ctx.body = await server.token(body, typeof authorization === 'string' ? { authorization } : {});
    } catch (error) {
        logRefusedToken(ctx, error);
        renderOAuthError(ctx, error);
    }
});
