// A hand-built form, read back by the platform's own parser: if undici reads it, a server will.

import { describe, expect, it } from 'vitest';

import { multipartBody } from '../src/multipart.body.js';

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
});
