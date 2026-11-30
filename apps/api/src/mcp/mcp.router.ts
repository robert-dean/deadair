import { isInitializeRequest, type JSONRPCMessage } from '@modelcontextprotocol/sdk/types.js';
import { ServerKitRouter, bodyParserMiddleware, requirePolicy, type ServerKitContext } from '@maroonedsoftware/koa';
import { McpDispatcher, createMcpRequestContext } from '@maroonedsoftware/mcp';

/**
 * The MCP endpoint, `POST /api/mcp`, over Streamable HTTP.
 *
 * A client that sends `initialize` gets a SESSION (`Mcp-Session-Id`), and every request naming it is
 * served by that session's server, which is what lets `call_api` stop mid call and ask the person
 * through the client (MCP elicitation) before a destructive operation. A request naming no session and
 * not opening one is served statelessly, as every request was before sessions existed: it can read
 * and make ordinary changes, and a destructive one is refused because nobody can be asked. Sessions
 * live in this process's memory, belong to the user who opened them and close after half an hour
 * idle; after a restart a client is answered 404 for its old session and initializes again, as the
 * protocol has it. The answer to a question arrives as a POST of its own naming the session, and goes
 * through the same grant check as any other.
 *
 * A session's tool call answers as an event stream on its own response, written by the SDK
 * transport straight to the socket (`ctx.respond = false`). nginx passes `/api/` through unbuffered
 * with an hour's read timeout, so a question waiting on the person is not cut off on the way.
 *
 * Hand-written, and it stays so: ContractKit's `mcp` output generates the tools beside it
 * (`emitRouter: false` in `contractkit.config.json`), not this route. The generated one would guard
 * the mount with a bare session check, and the one thing this route must keep is its own guard:
 * `oauth.grant`, a session an app was granted through OAuth for this resource. Without a token the
 * policy throws a 401, and `oauth.challenge.middleware` adds the `resource_metadata` an MCP client
 * needs to find out how to get one.
 *
 * It hands the request's scoped container to the tools, which is what lets a tool built once at
 * boot act as whoever called it: each one resolves its service and `PolicyService` from
 * `context.container` per call (`resolve: "perCall"`), and so reads this request's actor rather than
 * the startup one.
 */
export const McpRouter = ServerKitRouter();

const requestContext = (ctx: ServerKitContext) =>
    createMcpRequestContext({
        requestId: ctx.requestId,
        logger: ctx.logger,
        authenticationSession: ctx.authenticationSession,
        container: ctx.container,
    });

/** The session a request names, from `Mcp-Session-Id`, or `undefined` when it names none. */
const sessionOf = (ctx: ServerKitContext): string | undefined => ctx.get('mcp-session-id') || undefined;

McpRouter.post('/mcp', requirePolicy({ policy: 'oauth.grant' }), bodyParserMiddleware(['json']), async ctx => {
    const dispatcher = ctx.container.get(McpDispatcher);
    const context = requestContext(ctx);
    const sessionId = sessionOf(ctx);
    if (sessionId !== undefined || isInitializeRequest(ctx.parsedBody)) {
        // The transport writes the answer itself, an event stream included, and returns only once the
        // call has answered, so the request's transaction still spans the tool's work.
        ctx.respond = false;
        await dispatcher.dispatchStateful({ req: ctx.req, res: ctx.res, body: ctx.parsedBody, sessionId }, context);
        return;
    }
    const response = await dispatcher.dispatch(ctx.parsedBody as JSONRPCMessage, context);
    if (response === undefined) {
        // A notification: nothing to answer, as the transport says. An empty body set explicitly,
        // because Koa otherwise writes the status text, and `null` would turn this into a 204.
        ctx.status = 202;
        ctx.body = '';
        return;
    }
    ctx.type = 'application/json';
    ctx.body = response;
});

// A client ending its session. The session's own transport answers it, and refuses (404) a session
// that is not this caller's.
McpRouter.delete('/mcp', requirePolicy({ policy: 'oauth.grant' }), async ctx => {
    ctx.respond = false;
    await ctx.container
        .get(McpDispatcher)
        .dispatchStateful({ req: ctx.req, res: ctx.res, body: undefined, sessionId: sessionOf(ctx) }, requestContext(ctx));
});

// No stream for a client to listen on outside a call: the station sends nothing unprompted, and every
// question it asks rides the response of the call that asks it. Streamable HTTP answers that with 405.
McpRouter.get('/mcp', async ctx => {
    ctx.set('Allow', 'POST');
    ctx.status = 405;
});
