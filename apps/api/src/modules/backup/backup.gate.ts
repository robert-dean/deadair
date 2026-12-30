import type { IncomingMessage } from 'node:http';
import { Injectable } from 'injectkit';
import { httpError } from '@maroonedsoftware/errors';

/** What a refusal carries as `details.kind`, so the console can tell it from any other conflict and say it in its own words. */
export const BACKUP_BUSY = 'backup_busy';

/**
 * One backup import or preview at a time, for the whole station.
 *
 * A preview is the whole import, so each run is up to a 64 MB body parsed into this process's heap and
 * a transaction holding row locks until it ends. A few at once can exhaust the memory of the process
 * that renews the station's lease, and the record playing is cut. So a second one is refused rather
 * than queued: a queue would hold every body it was making wait.
 *
 * Held in memory rather than as a Postgres advisory lock. What is being protected is this process's
 * heap and event loop, and a station is one API process by construction, so the database would only be
 * told what the process already knows. An advisory lock taken in the request's transaction would also
 * let go at the commit, before the reloads that follow it.
 *
 * The holder is the request itself, which is what makes letting go safe to do for every request: one
 * that was refused, or never asked, holds nothing and releases nothing. The parser claims, because it is
 * the first thing to run after the route's policy and the last before the body is read; the middleware
 * (`backup.gate.middleware.ts`) releases, because only it sees the end of the request.
 *
 * A singleton, or there would be nothing to contend for.
 */
@Injectable()
export class BackupGate {
    private holder?: IncomingMessage;

    /** Takes the turn for this request. @throws 409 while another request has it. */
    claim(request: IncomingMessage): void {
        if (this.holder !== undefined && this.holder !== request) {
            throw httpError(409).withDetails({
                kind: BACKUP_BUSY,
                message: 'this station is already working through a backup: wait for that import or preview to finish, then try again',
            });
        }
        this.holder = request;
    }

    /** Gives the turn up, if this request is the one that has it. */
    release(request: IncomingMessage): void {
        if (this.holder === request) this.holder = undefined;
    }
}
