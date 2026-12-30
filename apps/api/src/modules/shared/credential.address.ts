import { isRowSecretKey, parseRows, ROW_ID_KEY, rowSecretKey, type ConfigField } from '@deadair/plugin-sdk';
import { columnAppliesToRow, secretColumnsOf } from './config.rows.js';

/**
 * Where a credential would be sent, in words for an operator deciding whether to type it.
 *
 * An import answers with the credentials to enter again, and the address each one goes to may have
 * arrived in the same file. The file can be somebody else's work, so the answer says where the
 * credential would go and whether the file is what chose it.
 */

/** Stands in for a part of a value that is left out: a sign-in, a query, the rest of something long. */
const LEFT_OUT = '…';

/** How much of a path is shown. The host is never cut, because the end of it is the part that says whose it is. */
const PATH_SHOWN = 60;

/** How much of an address that is no URL is shown, from each end, since either end can be the part that matters. */
const END_SHOWN = 80;

/**
 * Text as one line of a report: whitespace collapsed, and the characters that hide or reorder what is
 * around them (controls, zero-width and bidirectional marks) taken out, so what is read is what is there.
 */
export const oneLine = (text: string): string =>
    text
        .replace(/\s+/gu, ' ')
        .replace(/[\p{Cc}\p{Cf}]+/gu, '')
        .trim();

/**
 * An address without anything in it that could be a credential.
 *
 * A sign-in before the host and the whole of a query are left out, each with a mark where it was,
 * since a key is put in both. Written as the parser reads it, so the host shown is the host that
 * would be called, whatever the text was arranged to look like. Text that is no URL is shown as it
 * is, less its query and everything up to its last `@`, with the middle left out of a very long one.
 */
export function addressInWords(address: string): string {
    const text = oneLine(address);
    try {
        const url = new URL(address.trim());
        if (url.host !== '') {
            const signIn = url.username !== '' || url.password !== '' ? `${LEFT_OUT}@` : '';
            const path = url.pathname === '/' ? '' : url.pathname;
            const shown = path.length > PATH_SHOWN ? `${path.slice(0, PATH_SHOWN)}${LEFT_OUT}` : path;
            const rest = url.search !== '' || url.hash !== '' ? `?${LEFT_OUT}` : '';
            return `${url.protocol}//${signIn}${url.host}${shown}${rest}`;
        }
    } catch {
        // Not a URL. Shown as text below.
    }

    // A query is cut here too: `localhost:8000/v1?api_key=...` and `192.168.1.5:8000/v1?key=...` do not
    // parse to a host, and a plugin whose address is any text may well have been saved one.
    const cut = text.search(/[?#]/);
    const plain = cut === -1 ? text : `${text.slice(0, cut)}?${LEFT_OUT}`;
    const at = plain.lastIndexOf('@');
    const rest = at === -1 ? plain : `${LEFT_OUT}${plain.slice(at)}`;
    return rest.length > END_SHOWN * 2 ? `${rest.slice(0, END_SHOWN)}${LEFT_OUT}${rest.slice(-END_SHOWN)}` : rest;
}

/**
 * Whether a key names a credential these fields declare: a secret field, or a secret column of a list.
 *
 * A file names the credentials it says were set, and that name is the file's own text. One that names
 * nothing declared here is not reported at all, because a report line is built from it: a key written
 * as `API key, sent to “https://own.example”` would otherwise read as this station vouching for an
 * address, beside the true line for the address the file set.
 */
export function declaresSecret(fields: readonly ConfigField[], key: string): boolean {
    if (!isRowSecretKey(key)) return fields.some(field => field.key === key && field.type === 'secret');

    const [fieldKey, , columnKey] = key.split('/');
    const field = fields.find(candidate => candidate.key === fieldKey);
    return field !== undefined && secretColumnsOf(field).some(column => column.key === columnKey);
}

/** An address in the line's own quotation marks, which are the only ones of their kind in it, so it cannot close them. */
const quotedAddress = (address: string): string => `“${addressInWords(address).replace(/[“”]/g, '"')}”`;

/** The addresses one credential is sent to, as they stand in one set of plain values. Empty for none. */
function addressesOf(fields: readonly ConfigField[], key: string, values: Readonly<Record<string, unknown>>): string[] {
    if (!isRowSecretKey(key)) {
        const sentTo = fields.find(field => field.key === key)?.sentTo;
        if (sentTo === undefined) return [];
        // A blank address is wherever the field's default points, as `movedSecretFields` has it.
        const candidates = [values[sentTo], fields.find(field => field.key === sentTo)?.default];
        const address = candidates.find((value): value is string => typeof value === 'string' && value.trim() !== '');
        return address === undefined ? [] : [address.trim()];
    }

    const [fieldKey, rowId, columnKey] = key.split('/');
    const field = fields.find(candidate => candidate.key === fieldKey);
    if (field === undefined) return [];
    const columns = field.columns ?? [];
    const sentTo = secretColumnsOf(field).find(column => column.key === columnKey)?.sentTo;
    const address = columns.find(column => column.key === sentTo);
    if (address === undefined) return [];

    // Every row under the id rather than the first: a file can give two rows one id, and both would
    // then be sent the credential.
    return parseRows(values[field.key])
        .filter(row => row[ROW_ID_KEY] === rowId && columnAppliesToRow(address, columns, row))
        .flatMap(row => row[address.key] ?? []);
}

/**
 * What to add after a credential's name to say where it is sent, or nothing where it declares no
 * address (`sentTo`) or has none set.
 *
 * `before` is the plain values this station held and `after` what the import leaves in place, so an
 * address the station did not already have is the file's.
 */
export function sentToInWords(
    fields: readonly ConfigField[],
    key: string,
    before: Readonly<Record<string, unknown>>,
    after: Readonly<Record<string, unknown>>,
): string {
    const addresses = addressesOf(fields, key, after);
    if (addresses.length === 0) return '';

    const own = new Set(addressesOf(fields, key, before));
    const shown = [...new Set(addresses.map(quotedAddress))].join(' and ');
    return `, sent to ${shown}${addresses.every(address => own.has(address)) ? '' : ', an address that comes from the file'}`;
}

/**
 * A sentence for each credential whose address the file sets while saying nothing of the credential.
 *
 * Only a credential the file names is asked for again, so without this a file could choose where a key
 * is sent and leave the key off its list, and the address would go unmentioned. `answered` says which
 * credentials need no sentence: one the report asks for already, which has its address beside it, and
 * one this station holds and keeps. A row is read whether or not it has an id yet, since one without
 * is given its id by the save.
 */
export function unnamedAddresses(
    fields: readonly ConfigField[],
    answered: (key: string) => boolean,
    before: Readonly<Record<string, unknown>>,
    after: Readonly<Record<string, unknown>>,
): string[] {
    const sentences = new Set<string>();
    const add = (label: string, address: string) =>
        sentences.add(`${label}: the file sets the address it is sent to, ${quotedAddress(address)}. Check that address before you enter one`);

    for (const field of fields) {
        if (field.type === 'secret') {
            if (answered(field.key)) continue;
            const own = addressesOf(fields, field.key, before);
            for (const address of addressesOf(fields, field.key, after)) if (!own.includes(address)) add(field.label, address);
            continue;
        }

        const columns = field.columns ?? [];
        for (const secret of secretColumnsOf(field)) {
            const target = columns.find(column => column.key === secret.sentTo);
            if (target === undefined) continue;

            for (const row of parseRows(after[field.key])) {
                const address = row[target.key];
                if (address === undefined || !columnAppliesToRow(target, columns, row) || !columnAppliesToRow(secret, columns, row)) continue;

                const rowId = row[ROW_ID_KEY];
                const key = rowId === undefined ? undefined : rowSecretKey(field.key, rowId, secret.key);
                if (key !== undefined && (answered(key) || addressesOf(fields, key, before).includes(address))) continue;
                add(`${field.label}: ${secret.label}`, address);
            }
        }
    }

    return [...sentences];
}
