import type { IncomingMessage } from 'node:http';
import { Injectable } from 'injectkit';
import { httpError } from '@maroonedsoftware/errors';
import { JsonParser, JsonParserOptions } from '@maroonedsoftware/koa';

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
 */
@Injectable()
export class BackupJsonParser extends JsonParser {
    private readonly backup: JsonParser;

    constructor(options: JsonParserOptions) {
        super(options);
        this.backup = new JsonParser(Object.assign(new JsonParserOptions(), options, { limit: `${BACKUP_BODY_LIMIT_MB}mb`, reviver: undefined }));
    }

    override async parse(req: IncomingMessage): ReturnType<JsonParser['parse']> {
        if (!BACKUP_IMPORT.test((req.url ?? '').split('?', 1)[0]!)) return await super.parse(req);

        try {
            return await this.backup.parse(req);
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
