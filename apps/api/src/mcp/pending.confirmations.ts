/**
 * How many confirmations may wait on a person at once, for a pool of `poolMax` connections: a third of
 * it, so the answers (each a request needing a connection of its own) and the rest of the station keep
 * the larger part. At least one, except on a pool of one, where the question would hold the only
 * connection its own answer could arrive on.
 */
export const confirmationLimit = (poolMax: number): number => (poolMax < 2 ? 0 : Math.max(1, Math.floor(poolMax / 3)));

/**
 * The questions `call_api` has open with people, counted so they cannot use up the database pool.
 *
 * Each one holds its request's transaction, and so a pooled connection, until the person answers. The
 * answer is another request, which needs a connection too: with every connection held by a question,
 * no answer could get in and the station would stall until the questions timed out. In memory because
 * the pool it protects is this process's own.
 */
export class PendingConfirmations {
    private open = 0;

    constructor(readonly limit: number) {}

    /** How many questions are open now. */
    get size(): number {
        return this.open;
    }

    /** Takes a place and answers what gives it back (once, however often it is called), or `undefined` when none is free. */
    take(): (() => void) | undefined {
        if (this.open >= this.limit) return undefined;
        this.open++;
        let held = true;
        return () => {
            if (!held) return;
            held = false;
            this.open--;
        };
    }
}
