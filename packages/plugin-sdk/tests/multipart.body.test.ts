// A hand-built form, read back by the platform's own parser: if undici reads it, a server will.

import { describe, expect, it } from 'vitest';

import { isMultipartContentType, multipartBody } from '../src/multipart.body.js';

const readBack = async (parts: Parameters<typeof multipartBody>[0]): Promise<FormData> => {
    const { contentType, body } = multipartBody(parts);
    return await new Request('http://form.test/', { method: 'POST', headers: { 'content-type': contentType }, body }).formData();
};

describe('multipartBody', () => {
    it('carries fields and a file, bytes intact', async () => {
        const bytes = new Uint8Array([0, 1, 2, 254, 255, 13, 10, 45, 45]);
        const form = await readBack([
            { name: 'id', value: 'narrator_03' },
            { name: 'transcript', value: 'Hello — there.' },
            { name: 'reference', filename: 'clip.wav', bytes, contentType: 'audio/wav' },
        ]);

        expect(form.get('id')).toBe('narrator_03');
        expect(form.get('transcript')).toBe('Hello — there.');
        const file = form.get('reference') as File;
        expect(file.name).toBe('clip.wav');
        expect(file.type).toBe('audio/wav');
        expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes);
    });

    it('refuses a name that would break the header rather than guessing how a server unescapes it', () => {
        expect(() => multipartBody([{ name: 'files', filename: 'a"b.wav', bytes: new Uint8Array(1) }])).toThrow(/quote or a line break/);
        expect(() => multipartBody([{ name: 'x\r\ny', value: 'v' }])).toThrow(/quote or a line break/);
    });

    it.each(['audio/wav\r\nX-Extra: 1', 'audio/wav\r\n\r\nbody', 'audio/wav\n', 'audio/wav\r', 'audio/\0wav', 'audio/wav\x7f'])(
        'refuses a content type carrying a control character: %j',
        contentType => {
            expect(isMultipartContentType(contentType)).toBe(false);
            expect(() => multipartBody([{ name: 'files', filename: 'a.wav', bytes: new Uint8Array(1), contentType }])).toThrow(
                /content type cannot carry a line break/,
            );
        },
    );

    it.each(['audio/wav', 'audio/ogg; codecs="opus"'])('writes a content type as given, quoted parameters included: %s', contentType => {
        const { body } = multipartBody([{ name: 'files', filename: 'a.ogg', bytes: new Uint8Array(1), contentType }]);

        expect(new TextDecoder().decode(body)).toContain(`\r\nContent-Type: ${contentType}\r\n\r\n`);
    });

    it('calls a file with no content type application/octet-stream', () => {
        const { body } = multipartBody([{ name: 'files', filename: 'a.bin', bytes: new Uint8Array(1) }]);

        expect(new TextDecoder().decode(body)).toContain('\r\nContent-Type: application/octet-stream\r\n\r\n');
    });
});
