// Making a voice on a speech server from the console.
//
// The plugin is a fake: what these pin is the host's half, which is that a plugin is only ever asked
// for something it offered a moment ago, that a refusal becomes an answer the console can show, and
// that an audition is rendered fresh and kept nowhere.

import { describe, expect, it, vi } from 'vitest';
import { PluginError, type SpeechVoiceMaking } from '@deadair/plugin-sdk';

import { VoiceMakingService } from '../../../src/modules/render/voice.making.service.js';

const OFFERS: SpeechVoiceMaking[] = [
    { engine: 'chatterbox', label: 'Chatterbox', clips: { formats: ['wav', 'mp3'] } },
    { engine: 'kokoro', label: 'Kokoro', clips: { formats: ['pt'] }, blends: { voices: ['af_bella', 'af_sky'], named: true } },
];

const plugin = (id: string) => ({ record: { id }, manifest: { name: `${id} plugin` }, instance: {} });

const body = (parts: { fields?: Record<string, string>; file?: { filename: string; bytes: Buffer; mimeType?: string } }) =>
    ({
        parse: async (handler: (field: string, stream: unknown, filename: string, encoding: string, mimeType: string) => Promise<void>) => {
            if (parts.file !== undefined) {
                await handler('file', [parts.file.bytes], parts.file.filename, '7bit', parts.file.mimeType ?? 'application/octet-stream');
            }
            return new Map(
                Object.entries(parts.fields ?? {}).map(([key, value]) => [
                    key,
                    { value, nameTruncated: false, valueTruncated: false, encoding: '7bit', mimeType: 'text/plain' },
                ]),
            );
        },
    }) as never;

const setup = (options: { makeVoice?: ReturnType<typeof vi.fn>; speakAs?: ReturnType<typeof vi.fn> } = {}) => {
    const maker = plugin('deadair.rhapsode');
    const makeVoice =
        options.makeVoice ??
        vi.fn(async (_plugin: unknown, draft: { engine?: string; name: string }) => ({ voice: { engine: draft.engine, voice: draft.name } }));
    const stored = new Map<string, Buffer>();
    const speakAs =
        options.speakAs ??
        vi.fn(async (_plugin: unknown, key: string) => {
            stored.set(key, Buffer.from('audio'));
            return 'mp3';
        });
    const speech = {
        speaker: vi.fn(() => maker),
        speakers: vi.fn(() => [maker, plugin('deadair.kokoro')]),
        voiceMakers: vi.fn(() => [maker]),
        voiceMaking: vi.fn(async () => OFFERS),
        makeVoice,
        speakAs,
    };
    const samples = {
        keyFor: vi.fn((pluginId: string, voiceId: string) => `${pluginId}|${voiceId}`),
        read: vi.fn(async (key: string) => stored.get(key)),
        remove: vi.fn(async (key: string) => stored.delete(key)),
    };
    const logger = { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() };
    const service = new VoiceMakingService(speech as never, samples as never, logger as never);
    return { service, speech, samples, makeVoice, speakAs, stored };
};

const status = async (promise: Promise<unknown>): Promise<number | undefined> =>
    await promise.then(
        () => undefined,
        (error: { statusCode?: number }) => error.statusCode,
    );

describe('VoiceMakingService.list', () => {
    it('reports each plugin that can make a voice, which one is speaking, and its offers', async () => {
        const { service } = setup();

        await expect(service.list()).resolves.toEqual({
            plugins: [
                {
                    pluginId: 'deadair.rhapsode',
                    name: 'deadair.rhapsode plugin',
                    speaking: true,
                    engines: [
                        { engine: 'chatterbox', label: 'Chatterbox', clips: { formats: ['wav', 'mp3'] } },
                        { engine: 'kokoro', label: 'Kokoro', clips: { formats: ['pt'] }, blends: { voices: ['af_bella', 'af_sky'], named: true } },
                    ],
                },
            ],
        });
    });
});

describe('VoiceMakingService.uploadClip', () => {
    const clip = { filename: 'Narrator Three.WAV', bytes: Buffer.from('RIFF....WAVE'), mimeType: 'audio/wav' };

    it('hands the plugin the file, the name, the label and the transcript', async () => {
        const { service, makeVoice } = setup();

        const made = await service.uploadClip(
            body({
                file: clip,
                fields: { pluginId: 'deadair.rhapsode', engine: 'chatterbox', name: 'narrator_03', label: 'Narrator', transcript: 'Hello there.' },
            }),
        );

        expect(made).toEqual({ pluginId: 'deadair.rhapsode', voice: { engine: 'chatterbox', voice: 'narrator_03' } });
        const draft = makeVoice.mock.calls[0]![1];
        expect(draft).toMatchObject({ engine: 'chatterbox', name: 'narrator_03', label: 'Narrator', transcript: 'Hello there.' });
        expect(Buffer.from(draft.clip.bytes).toString()).toBe('RIFF....WAVE');
        expect(draft.clip.filename).toBe('Narrator Three.WAV');
    });

    it('refuses a file type the engine did not offer, before the plugin is asked', async () => {
        const { service, makeVoice } = setup();

        const answer = service.uploadClip(
            body({ file: { ...clip, filename: 'voice.pt' }, fields: { pluginId: 'deadair.rhapsode', engine: 'chatterbox', name: 'x' } }),
        );

        expect(await status(answer)).toBe(415);
        expect(makeVoice).not.toHaveBeenCalled();
    });

    it('refuses a content type that would break the form it is sent on in, saying so, before the plugin is asked', async () => {
        const { service, makeVoice } = setup();
        const fields = { pluginId: 'deadair.rhapsode', engine: 'chatterbox', name: 'x' };

        await expect(service.uploadClip(body({ file: { ...clip, mimeType: 'audio/wav\r\nX-Extra: 1' }, fields }))).rejects.toMatchObject({
            statusCode: 400,
            details: { message: expect.stringContaining('content type') },
        });
        expect(makeVoice).not.toHaveBeenCalled();

        await service.uploadClip(body({ file: { ...clip, mimeType: 'audio/wav; codecs="1"' }, fields }));
        expect(makeVoice.mock.calls[0]![1].clip.mime).toBe('audio/wav; codecs="1"');
    });

    it('refuses a name that could be a path, an engine nobody offered, and a plugin that cannot make one', async () => {
        const { service, makeVoice } = setup();

        expect(
            await status(service.uploadClip(body({ file: clip, fields: { pluginId: 'deadair.rhapsode', engine: 'chatterbox', name: '../x' } }))),
        ).toBe(400);
        expect(await status(service.uploadClip(body({ file: clip, fields: { pluginId: 'deadair.rhapsode', engine: 'dia', name: 'x' } })))).toBe(404);
        expect(await status(service.uploadClip(body({ file: clip, fields: { pluginId: 'deadair.kokoro', name: 'x' } })))).toBe(404);
        expect(await status(service.uploadClip(body({ fields: { pluginId: 'deadair.rhapsode', engine: 'chatterbox', name: 'x' } })))).toBe(400);
        expect(makeVoice).not.toHaveBeenCalled();
    });

    it("answers the server's refusal of the file as a 400 with its own sentence, and a dead server as a 502", async () => {
        const refusing = vi.fn(async () => {
            throw new PluginError('the management token is not set').withCode('config');
        });
        const refused = setup({ makeVoice: refusing }).service.uploadClip(
            body({ file: clip, fields: { pluginId: 'deadair.rhapsode', engine: 'chatterbox', name: 'x' } }),
        );
        await expect(refused).rejects.toMatchObject({ statusCode: 400, details: { message: expect.stringContaining('management token') } });

        const down = vi.fn(async () => {
            throw new PluginError('connection refused').withCode('upstream');
        });
        expect(
            await status(
                setup({ makeVoice: down }).service.uploadClip(
                    body({ file: clip, fields: { pluginId: 'deadair.rhapsode', engine: 'chatterbox', name: 'x' } }),
                ),
            ),
        ).toBe(502);
    });
});

describe('VoiceMakingService.blend', () => {
    it('hands the plugin the parts as given, trimmed', async () => {
        const { service, makeVoice } = setup();

        await service.blend({
            pluginId: 'deadair.rhapsode',
            engine: 'kokoro',
            name: 'host_blend',
            parts: [
                { voice: ' af_bella ', weight: 2 },
                { voice: 'af_sky', weight: 1 },
            ],
        });

        expect(makeVoice.mock.calls[0]![1]).toEqual({
            engine: 'kokoro',
            name: 'host_blend',
            blend: [
                { voice: 'af_bella', weight: 2 },
                { voice: 'af_sky', weight: 1 },
            ],
        });
    });

    it('refuses a voice the engine does not have, and an engine that cannot blend', async () => {
        const { service, makeVoice } = setup();

        expect(
            await status(service.blend({ pluginId: 'deadair.rhapsode', engine: 'kokoro', name: 'x', parts: [{ voice: 'af_nobody', weight: 1 }] })),
        ).toBe(400);
        expect(
            await status(service.blend({ pluginId: 'deadair.rhapsode', engine: 'chatterbox', name: 'x', parts: [{ voice: 'af_sky', weight: 1 }] })),
        ).toBe(404);
        expect(makeVoice).not.toHaveBeenCalled();
    });
});

describe('VoiceMakingService.audition', () => {
    it('speaks in the engine voice, answers the audio, and keeps nothing', async () => {
        const { service, speakAs, stored } = setup();

        const audio = await service.audition({ pluginId: 'deadair.rhapsode', voice: { voice: 'af_bella(2)+af_sky(1)' }, text: 'Testing.' });

        expect(audio).toEqual({ contentType: 'audio/mpeg', body: Buffer.from('audio') });
        expect(speakAs.mock.calls[0]![3]).toEqual({ text: 'Testing.', engineVoice: { voice: 'af_bella(2)+af_sky(1)' } });
        expect(stored.size).toBe(0);
    });

    it('keeps the speak out of the breaker, so a mistyped voice cannot take the speaking plugin off the air', async () => {
        const { service, speakAs } = setup();

        await service.audition({ pluginId: 'deadair.rhapsode', voice: { engine: 'chatterbox', voice: 'narrator_03' } });

        expect(speakAs.mock.calls[0]![4]).toMatchObject({ unaccounted: true, priority: 'preview' });
    });

    it('asks only a plugin that makes voices, since any other would speak its default and pass it off as the voice asked for', async () => {
        const { service, speakAs } = setup();

        expect(await status(service.audition({ pluginId: 'deadair.kokoro', voice: { voice: 'af_bella' } }))).toBe(404);
        expect(speakAs).not.toHaveBeenCalled();
    });

    it('renders under a new key every time, so a re-made voice is never played back from a cache', async () => {
        const { service, speakAs } = setup();

        await service.audition({ pluginId: 'deadair.rhapsode', voice: { engine: 'chatterbox', voice: 'narrator_03' } });
        await service.audition({ pluginId: 'deadair.rhapsode', voice: { engine: 'chatterbox', voice: 'narrator_03' } });

        expect(speakAs.mock.calls[0]![1]).not.toBe(speakAs.mock.calls[1]![1]);
    });

    it('answers 503 when the engine is busy, 400 when it refused the voice, 502 when its server failed, and 404 for a plugin that is not running', async () => {
        const busy = vi.fn(async () => {
            throw new PluginError('the engine is busy').withCode('unavailable');
        });
        expect(await status(setup({ speakAs: busy }).service.audition({ pluginId: 'deadair.rhapsode', voice: { voice: 'x' } }))).toBe(503);

        const refused = vi.fn(async () => {
            throw new PluginError('unknown voice').withCode('config');
        });
        expect(await status(setup({ speakAs: refused }).service.audition({ pluginId: 'deadair.rhapsode', voice: { voice: 'x' } }))).toBe(400);

        const failing = vi.fn(async () => {
            throw new PluginError('the server fell over').withCode('upstream');
        });
        expect(await status(setup({ speakAs: failing }).service.audition({ pluginId: 'deadair.rhapsode', voice: { voice: 'x' } }))).toBe(502);

        expect(await status(setup().service.audition({ pluginId: 'deadair.nobody', voice: { voice: 'x' } }))).toBe(404);
    });
});
