/**
 * A `multipart/form-data` body built by hand, for `host.fetch`.
 *
 * `host.fetch` takes an already-serialised body rather than a `FormData`, because the host follows
 * redirects itself and a body it can hold is a body it can resend. So a plugin uploading a file builds
 * the bytes here and sends them with the `contentType` this answers, which carries the boundary.
 *
 * The boundary is random and checked against every part, so a file that happened to contain it could
 * not end the form early. A field name or filename with a quote or a line break in it is refused
 * rather than escaped: there is no escaping every server agrees on, and the names a plugin sends are
 * its own.
 */

/** One part of a form: a plain field, or a file. */
export type MultipartPart = { name: string; value: string } | { name: string; filename: string; bytes: Uint8Array; contentType?: string };

/** A form ready to send: the bytes, and the content type that names their boundary. */
export interface MultipartForm {
    contentType: string;
    body: Uint8Array<ArrayBuffer>;
}

/**
 * The form, as bytes and a content type.
 *
 * @throws Error when a name or filename carries a quote or a line break.
 */
export function multipartBody(parts: readonly MultipartPart[]): MultipartForm {
    const encoder = new TextEncoder();
    const boundary = boundaryFor(parts);
    const chunks: Uint8Array[] = [];

    for (const part of parts) {
        const name = headerSafe(part.name);
        let head = `--${boundary}\r\nContent-Disposition: form-data; name="${name}"`;
        if ('filename' in part) {
            head += `; filename="${headerSafe(part.filename)}"\r\nContent-Type: ${part.contentType ?? 'application/octet-stream'}`;
        }
        chunks.push(encoder.encode(`${head}\r\n\r\n`));
        chunks.push('filename' in part ? part.bytes : encoder.encode(part.value));
        chunks.push(encoder.encode('\r\n'));
    }
    chunks.push(encoder.encode(`--${boundary}--\r\n`));

    const body = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
    let offset = 0;
    for (const chunk of chunks) {
        body.set(chunk, offset);
        offset += chunk.length;
    }

    return { contentType: `multipart/form-data; boundary=${boundary}`, body };
}

/** A boundary that appears in no part. Random, so a collision is a retry rather than a failure. */
function boundaryFor(parts: readonly MultipartPart[]): string {
    for (;;) {
        const boundary = `----deadair${crypto.randomUUID().replaceAll('-', '')}`;
        const needle = new TextEncoder().encode(boundary);
        const clashes = parts.some(part => contains('filename' in part ? part.bytes : new TextEncoder().encode(part.value), needle));
        if (!clashes) return boundary;
    }
}

function contains(haystack: Uint8Array, needle: Uint8Array): boolean {
    outer: for (let start = 0; start + needle.length <= haystack.length; start++) {
        for (let index = 0; index < needle.length; index++) {
            if (haystack[start + index] !== needle[index]) continue outer;
        }
        return true;
    }
    return false;
}

function headerSafe(value: string): string {
    if (/["\r\n]/.test(value)) throw new Error(`a multipart name cannot carry a quote or a line break: ${JSON.stringify(value)}`);
    return value;
}
