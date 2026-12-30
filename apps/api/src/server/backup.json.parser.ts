import type { IncomingMessage } from 'node:http';
import { Injectable } from 'injectkit';
import { httpError } from '@maroonedsoftware/errors';
import { JsonParser, JsonParserOptions } from '@maroonedsoftware/koa';
import { BackupGate } from '#modules/backup/backup.gate.js';

/**
 * The most a backup being taken in may weigh, in MB.
 *
 * What nginx lets through under `/api/` (`client_max_body_size 64m`, in all three of its configs), so
 * the two answer alike; moving one means moving the others, and the console's own copy
 * (`MAX_BACKUP_BYTES` in `apps/web/src/api/backup.queries.ts`), which this one's test holds them all to. A file at the contract's limits, two
 * hundred thousand opinions at each of three levels, comes to 40 to 64 MB with names of ordinary length.
 */
export const BACKUP_BODY_LIMIT_MB = 64;

/** The two routes that take a whole station in, matched as the router does: any case, a trailing slash or not. */
const BACKUP_IMPORT = /^\/backup\/import(\/preview)?\/?$/i;

/**
 * The JSON parser, with room for a backup on the two routes that take one.
 *
 * Every other route keeps the limit it is built with. A parser is picked by content type and handed
 * only the request, and ContractKit has no body size to declare, so the address is what tells one
 * route from another here. It runs after the route's policy, so only somebody who may manage the
 * station can have it read a body this size.
 *
 * A backup is also read without the bigint reviver the other routes carry. No field of one is a bigint,
 * so all the reviver could do is turn a song called `99n` into a number and have the file refused. It is
 * most of the parse's cost too, and the parse holds up everything else this process does.
 *
 * It is also where a second import is refused while one runs ({@link BackupGate}), because this is the
 * last moment before the body is read into memory and the first after the policy.
 */
@Injectable()
export class BackupJsonParser extends JsonParser {
    private readonly backup: JsonParser;

    constructor(
        options: JsonParserOptions,
        private readonly gate: BackupGate,
    ) {
        super(options);
        this.backup = new JsonParser(Object.assign(new JsonParserOptions(), options, { limit: `${BACKUP_BODY_LIMIT_MB}mb`, reviver: undefined }));
    }

    override async parse(req: IncomingMessage): ReturnType<JsonParser['parse']> {
        if (!BACKUP_IMPORT.test((req.url ?? '').split('?', 1)[0]!)) return await super.parse(req);

        this.gate.claim(req);
        try {
            return await unlessHungUp(req, this.backup.parse(req));
        } catch (error) {
            // Left alone, this reaches the operator as "Invalid request body format", which sends
            // them looking for something wrong with the file.
            if ((error as { type?: unknown }).type === 'entity.too.large') {
                throw httpError(413)
                    .withCause(error as Error)
                    .withDetails({ message: `this backup is too large to import: a station takes at most ${BACKUP_BODY_LIMIT_MB} MB at once` });
            }
            throw error;
        }
    }
}

/**
 * The read, or a failure as soon as the client is gone with the body unfinished.
 *
 * Reading a compressed body listens to the decompressor, which never hears that the socket behind it
 * closed, so the read would never settle. That request holds the station's one turn at a backup, so
 * every import after it would be refused until a restart.
 */
async function unlessHungUp<T>(req: IncomingMessage, read: Promise<T>): Promise<T> {
    let onClose: (() => void) | undefined;
    const hungUp = new Promise<never>((_, reject) => {
        onClose = () => {
            // A body read to its end closes too, and may still be being decompressed.
            if (!req.readableEnded) reject(httpError(400).withDetails({ message: 'the connection closed before the whole backup arrived' }));
        };
        if (req.destroyed) onClose();
        else req.once('close', onClose);
    });
    try {
        return await Promise.race([read, hungUp]);
    } finally {
        if (onClose !== undefined) req.off('close', onClose);
    }
}
