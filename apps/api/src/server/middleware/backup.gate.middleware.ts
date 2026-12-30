import type { ServerKitMiddleware } from '@maroonedsoftware/koa';
import type { BackupGate } from '#modules/backup/backup.gate.js';

/**
 * Ends a backup import's turn when its request does, however it does.
 *
 * It only releases. `BackupJsonParser` claims, after the route's policy, so a caller who may not import
 * can neither take the turn nor learn that somebody has it. See {@link BackupGate}.
 *
 * Mounted OUTSIDE `audit.context.middleware`, so the turn lasts until the transaction has committed or
 * rolled back, its row locks with it, and the work deferred to `AfterCommit` has run.
 *
 * Handed the gate rather than resolving it from `ctx.container`: a client that hangs up disposes that
 * scope while the import is still running, and the release is owed all the same. For that reason too it
 * waits for the work and not for the response to close, since the import carries on without its caller.
 */
export const backupGateMiddleware: (gate: BackupGate) => ServerKitMiddleware = gate => {
    return async (ctx, next) => {
        try {
            await next();
        } finally {
            gate.release(ctx.req);
        }
    };
};
