// Most of this engine behaves like the station's other speech plugin, and those cases are covered
// there. What is tested here is what differs: a model that has to be put on the GPU before anything
// can be said, and taken off it afterwards when the operator asked for that.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakePluginHost, type FakePluginHost, type RecordedFetchCall } from '@deadair/plugin-sdk/testing';

import { ChatterboxPlugin } from '../src/chatterbox.plugin.js';

const BASE_URL = 'http://gpu.test:8004/v1';

/** Voice rows as the host stores a `list` field: a JSON array of objects, in a string. */
const voiceRows = (...entries: Record<string, string>[]): string => JSON.stringify(entries);

/** Enough bytes to clear the "this is not audio" floor. */
const audioChunk = (size = 4096): Uint8Array => new Uint8Array(size).fill(7);

const streamOf = (chunks: Uint8Array[]): ReadableStream<Uint8Array> =>
    new ReadableStream<Uint8Array>({
        start(controller) {
            for (const chunk of chunks) controller.enqueue(chunk);
            controller.close();
        },
    });

interface FakeHostOptions {
    config?: Record<string, unknown>;
    chunks?: Uint8Array[];
    speakStatus?: number;
    /** What `/api/model-info` reports, one per call; the last repeats. */
    loaded?: boolean[];
    /** The rest of the model readout, for the connection message. */
    modelInfo?: Record<string, unknown>;
    /** What the predefined-voice list answers with. */
    predefined?: unknown;
    predefinedStatus?: number;
    /** Status for the OpenAI-shaped voice list, which is the fallback behind the named one. */
    voicesStatus?: number;
    /** What the server's schema declares `output_format` accepts. */
    formats?: string[];
    /** Status for `/openapi.json`. 404 is a server built with its schema switched off. */
    openapiStatus?: number;
    /** What the server's UI bootstrap reports as `config.generation_defaults`. Absent answers 404. */
    generationDefaults?: Record<string, unknown>;
    /** Whether the station is on air when the plugin loads. Off, as a real station is before it first decides. */
    onAir?: boolean;
    /** Status for `/restart_server`, the load. 200 unless a test means the load to fail. */
    loadStatus?: number;
    /** What `/upload_predefined_voice` answers. Absent reports every file it was sent as uploaded. */
    upload?: { status?: number; body?: unknown };
}

/**
 * As much of a FastAPI schema document as the plugin reads, with the accepted formats in it.
 *
 * The `anyOf` around the enum is the real shape and not padding: `output_format` is optional on the
 * native endpoint, so it generates as a union with `null` where the OpenAI arm's `response_format`
 * was a bare enum. A reader that only understands the bare form answers nothing here and the form
 * silently falls back to the manifest's superset, which is a save the server then refuses.
 */
const openApiDocument = (formats: string[]): unknown => ({
    paths: {
        '/tts': {
            post: { requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/CustomTTSRequest' } } } } },
        },
    },
    components: { schemas: { CustomTTSRequest: { properties: { output_format: { anyOf: [{ enum: formats }, { type: 'null' }] } } } } },
});

function fakeHost(options: FakeHostOptions = {}) {
    const loadedAnswers = [...(options.loaded ?? [true])];
    const next = <T>(queue: T[]): T => (queue.length > 1 ? queue.shift()! : queue[0]!);

    const host: FakePluginHost = createFakePluginHost();

    host.setFetchImpl(async (url: string): Promise<Response> => {
        if (url.endsWith('/tts')) {
            const status = options.speakStatus ?? 200;
            const ok = status >= 200 && status < 300;
            return new Response(ok ? streamOf(options.chunks ?? [audioChunk()]) : streamOf([Buffer.from('{"detail":"nope"}')]), { status });
        }
        if (url.endsWith('/api/model-info')) {
            return new Response(JSON.stringify({ ...options.modelInfo, loaded: next(loadedAnswers) }), { status: 200 });
        }
        if (url.endsWith('/openapi.json')) {
            const status = options.openapiStatus ?? 200;
            return new Response(status === 200 ? JSON.stringify(openApiDocument(options.formats ?? ['wav', 'opus', 'mp3'])) : '{}', { status });
        }
        if (url.endsWith('/api/ui/initial-data')) {
            return options.generationDefaults === undefined
                ? new Response('{}', { status: 404 })
                : new Response(JSON.stringify({ config: { generation_defaults: options.generationDefaults } }), { status: 200 });
        }
        if (url.endsWith('/restart_server')) return new Response('{}', { status: options.loadStatus ?? 200 });
        if (url.endsWith('/api/unload')) return new Response('{}', { status: 200 });
        if (url.endsWith('/get_predefined_voices')) {
            return new Response(JSON.stringify(options.predefined ?? [{ filename: 'Olivia.wav', display_name: 'Olivia' }]), {
                status: options.predefinedStatus ?? 200,
            });
        }
        if (url.endsWith('/audio/voices')) {
            return new Response(JSON.stringify({ voices: ['Michael.wav'] }), { status: options.voicesStatus ?? 200 });
        }
        if (url.endsWith('/upload_predefined_voice')) {
            const sent = host.calls.at(-1)?.body ?? '';
            const filename = /filename="([^"]+)"/.exec(sent)?.[1];
            const body = options.upload?.body ?? { uploaded_files: filename === undefined ? [] : [filename], errors: [] };
            return new Response(JSON.stringify(body), { status: options.upload?.status ?? 200 });
        }

        throw new Error(`unexpected url ${url}`);
    });

    host.seedConfig({ baseUrl: BASE_URL, ...options.config });
    if (options.onAir === true) host.setOnAir(true);

    return { host, calls: host.calls };
}

async function started(options: FakeHostOptions = {}) {
    const fake = fakeHost(options);
    const plugin = new ChatterboxPlugin();
    await plugin.init(fake.host);
    return { ...fake, plugin };
}

/** Every url this plugin reached, in order, as a short name. */
const reached = (calls: RecordedFetchCall[]): string[] =>
    calls.map(call => {
        if (call.url.endsWith('/tts')) return 'speak';
        if (call.url.endsWith('/api/model-info')) return 'info';
        if (call.url.endsWith('/restart_server')) return 'load';
        if (call.url.endsWith('/api/unload')) return 'unload';
        return call.url;
    });

const speechRequest = (calls: RecordedFetchCall[]): Record<string, unknown> => {
    const call = calls.find(candidate => candidate.url.endsWith('/tts'));
    return JSON.parse(call?.body ?? '{}') as Record<string, unknown>;
};

/** Read a handle's audio to the end, which is what the host does. */
const drain = async (audio: ReadableStream<Uint8Array>): Promise<number> => {
    const reader = audio.getReader();
    let bytes = 0;
    for (;;) {
        const next = await reader.read();
        if (next.done) return bytes;
        bytes += next.value.byteLength;
    }
};

describe('ChatterboxPlugin.speak', () => {
    it('makes sure there is a model before asking for audio', async () => {
        // This engine does not reload itself, so a previous render's unload leaves the server
        // answering 503 until something asks for a model back.
        const { plugin, calls } = await started({ loaded: [false, true] });

        const handle = await plugin.speak({ text: 'hello' });
        await drain(handle.audio);

        expect(reached(calls).slice(0, 3)).toEqual(['info', 'load', 'info']);
        expect(reached(calls)).toContain('speak');
    });

    it('costs one question when a model is already resident', async () => {
        const { plugin, calls } = await started({ loaded: [true] });

        const handle = await plugin.speak({ text: 'hello' });
        await drain(handle.audio);

        expect(reached(calls)).toEqual(['info', 'speak']);
    });

    it('maps a station voice name to the clip the operator chose, and sends its speed', async () => {
        const { plugin, calls } = await started({
            config: { voices: voiceRows({ name: 'newsreader', engine: 'Michael.wav', speed: '0.9' }) },
        });

        const handle = await plugin.speak({ text: 'hello', voice: 'newsreader' });
        await drain(handle.audio);

        expect(speechRequest(calls).predefined_voice_id).toBe('Michael.wav');
        expect(speechRequest(calls).speed_factor).toBe(0.9);
    });

    // The server's multilingual build is the only one that reads a language, and it lists which it
    // speaks in the model readout. Measured against the upstream server's own `engine.py`: the other
    // two builds report English alone.
    describe('the station language', () => {
        const multilingual = { type: 'multilingual', supported_languages: { en: 'English', de: 'German', fr: 'French' } };

        it('sends a language the multilingual build lists, matching a region to its language', async () => {
            const { plugin, calls } = await started({ modelInfo: multilingual });

            const handle = await plugin.speak({ text: 'Guten Abend.', language: 'de-at' });
            await drain(handle.audio);

            expect(speechRequest(calls).language).toBe('de');
        });

        it('sends none to a build that does not read it', async () => {
            const { plugin, calls } = await started({ modelInfo: { type: 'turbo', supported_languages: { en: 'English' } } });

            const handle = await plugin.speak({ text: 'Guten Abend.', language: 'de' });
            await drain(handle.audio);

            expect(speechRequest(calls)).not.toHaveProperty('language');
        });

        it('sends none the multilingual build does not list, rather than have the line refused', async () => {
            const { plugin, calls } = await started({ modelInfo: multilingual });

            const handle = await plugin.speak({ text: 'Goedenavond.', language: 'nl' });
            await drain(handle.audio);

            expect(speechRequest(calls)).not.toHaveProperty('language');
        });

        it('lists what the resident build speaks', async () => {
            expect(await (await started({ modelInfo: multilingual })).plugin.listLanguages()).toEqual(['en', 'de', 'fr']);
            expect(await (await started({ modelInfo: { type: 'turbo', supported_languages: { en: 'English' } } })).plugin.listLanguages()).toEqual([
                'en',
            ]);
            expect(await (await started()).plugin.listLanguages()).toEqual([]);
        });
    });

    // The dials are a voice's own, and whether they are worth sending is a fact about the model that
    // is resident. The turbo build discards both and logs that it did, and the other two read them.
    // What these pin is that the plugin asks the readout it already has rather than guessing.
    describe('the expressiveness dials', () => {
        const intense = voiceRows({ name: 'conspiracy', engine: 'Jeremiah.wav', exaggeration: '0.8', cfgWeight: '0.3' });

        it("sends a voice's own dials to a model that reads them", async () => {
            const { plugin, calls } = await started({ config: { voices: intense }, modelInfo: { type: 'original', class_name: 'ChatterboxTTS' } });

            const handle = await plugin.speak({ text: 'hello', voice: 'conspiracy' });
            await drain(handle.audio);

            expect(speechRequest(calls)).toMatchObject({ exaggeration: 0.8, cfg_weight: 0.3 });
        });

        it('withholds them from the turbo model, which would discard them', async () => {
            // The live station's own readout, verbatim. Sending there costs a warning in the server's
            // log and changes nothing, and it is the build a stock server loads.
            const { plugin, host, calls } = await started({
                config: { voices: intense },
                modelInfo: { type: 'turbo', class_name: 'ChatterboxTurboTTS' },
            });

            const handle = await plugin.speak({ text: 'hello', voice: 'conspiracy' });
            await drain(handle.audio);

            expect(speechRequest(calls)).not.toHaveProperty('exaggeration');
            expect(speechRequest(calls)).not.toHaveProperty('cfg_weight');
            expect(host.logger.debug).toHaveBeenCalledWith(expect.stringContaining('withheld'), expect.anything());
        });

        it('withholds them from a model that will not say what it is', async () => {
            // The allowlist, rather than "anything but turbo": an unknown build gets today's request.
            const { plugin, calls } = await started({ config: { voices: intense } });

            const handle = await plugin.speak({ text: 'hello', voice: 'conspiracy' });
            await drain(handle.audio);

            expect(speechRequest(calls)).not.toHaveProperty('exaggeration');
        });

        it('sends nothing for a voice that set none, so the server keeps its own default', async () => {
            // A blank cell is not neutral on this engine: the server's `generation_defaults` apply, and
            // those are the operator's to choose.
            const { plugin, calls } = await started({
                config: { voices: voiceRows({ name: 'host', engine: 'Olivia.wav' }) },
                modelInfo: { type: 'original' },
            });

            const handle = await plugin.speak({ text: 'hello', voice: 'host' });
            await drain(handle.audio);

            expect(speechRequest(calls)).not.toHaveProperty('exaggeration');
            expect(speechRequest(calls)).not.toHaveProperty('cfg_weight');
        });

        it('sends only the dial a voice set', async () => {
            const { plugin, calls } = await started({
                config: { voices: voiceRows({ name: 'host', engine: 'Olivia.wav', exaggeration: '0' }) },
                modelInfo: { type: 'multilingual' },
            });

            const handle = await plugin.speak({ text: 'hello', voice: 'host' });
            await drain(handle.audio);

            expect(speechRequest(calls).exaggeration).toBe(0);
            expect(speechRequest(calls)).not.toHaveProperty('cfg_weight');
        });

        it("reads a delivery as a move from the voice's own dials, and sends both", async () => {
            const { plugin, calls } = await started({ config: { voices: intense }, modelInfo: { type: 'original' } });

            const handle = await plugin.speak({ text: 'hello', voice: 'conspiracy', delivery: 'frantic' });
            await drain(handle.audio);

            expect(speechRequest(calls)).toMatchObject({ exaggeration: 1.2, cfg_weight: 0.3 });
            // Both dials were set on the row, so the server's defaults were never needed.
            expect(calls.some(call => call.url.endsWith('/api/ui/initial-data'))).toBe(false);
        });

        it("works a blank dial out from the server's own default, and asks for it once", async () => {
            const { plugin, calls } = await started({
                config: { voices: voiceRows({ name: 'host', engine: 'Olivia.wav' }) },
                modelInfo: { type: 'original' },
                generationDefaults: { exaggeration: 1.3, cfg_weight: 0.5, temperature: 0.8 },
            });

            for (const text of ['one', 'two']) {
                const handle = await plugin.speak({ text, voice: 'host', delivery: 'hushed' });
                await drain(handle.audio);
            }

            const requests = calls.filter(call => call.url.endsWith('/tts')).map(call => JSON.parse(call.body ?? '{}') as Record<string, unknown>);
            expect(requests.map(body => [body.exaggeration, body.cfg_weight])).toEqual([
                [1.05, 0.3],
                [1.05, 0.3],
            ]);
            expect(calls.filter(call => call.url.endsWith('/api/ui/initial-data'))).toHaveLength(1);
        });

        it('falls back to the neutral reading when the server will not say what its defaults are', async () => {
            const { plugin, calls } = await started({
                config: { voices: voiceRows({ name: 'host', engine: 'Olivia.wav' }) },
                modelInfo: { type: 'original' },
            });

            const handle = await plugin.speak({ text: 'hello', voice: 'host', delivery: 'frantic' });
            await drain(handle.audio);

            expect(speechRequest(calls)).toMatchObject({ exaggeration: 0.9, cfg_weight: 0.5 });
        });

        it('does not act on a delivery the turbo model would ignore', async () => {
            // The host drops a delivery this plugin did not claim, and on turbo it claims none. This is
            // the case where the model changed between writing the break and speaking it.
            const { plugin, calls } = await started({ config: { voices: intense }, modelInfo: { type: 'turbo' } });

            const handle = await plugin.speak({ text: 'hello', voice: 'conspiracy', delivery: 'hushed' });
            await drain(handle.audio);

            expect(speechRequest(calls)).not.toHaveProperty('exaggeration');
            expect(speechRequest(calls)).not.toHaveProperty('cfg_weight');
        });

        it('never sends temperature or a seed, which are not a reading', async () => {
            const { plugin, calls } = await started({ config: { voices: intense }, modelInfo: { type: 'original' } });

            const handle = await plugin.speak({ text: 'hello', voice: 'conspiracy' });
            await drain(handle.audio);

            expect(speechRequest(calls)).not.toHaveProperty('temperature');
            expect(speechRequest(calls)).not.toHaveProperty('seed');
        });
    });

    // A predefined clip, never an uploaded reference. `clone` is a second way to name a voice and
    // belongs beside the clip in the mapping table if it is ever wanted.
    it('asks for a predefined clip rather than a cloned reference', async () => {
        const { plugin, calls } = await started();

        const handle = await plugin.speak({ text: 'hello' });
        await drain(handle.audio);

        expect(speechRequest(calls).voice_mode).toBe('predefined');
        expect(speechRequest(calls)).not.toHaveProperty('reference_audio_filename');
    });

    // The streaming arm always answers WAV whatever `output_format` said, and the body is handed
    // back as a stream either way, so asking for it would trade the operator's format for nothing.
    it('does not ask the server to stream, so the chosen format survives', async () => {
        const { plugin, calls } = await started({ config: { format: 'opus' } });

        const handle = await plugin.speak({ text: 'hello' });
        await drain(handle.audio);

        expect(speechRequest(calls).stream).toBe(false);
        expect(speechRequest(calls).output_format).toBe('opus');
    });

    it('falls back to the default clip for a name it has no mapping for, and says so', async () => {
        const { plugin, host, calls } = await started({ config: { defaultVoice: 'Olivia.wav' } });

        const handle = await plugin.speak({ text: 'hello', voice: 'renamed-persona' });
        await drain(handle.audio);

        expect(speechRequest(calls).predefined_voice_id).toBe('Olivia.wav');
        expect(host.logger.warn).toHaveBeenCalled();
    });

    it('reads the shipped map when the config maps nothing, however it says so', async () => {
        // Measured on the live station, which is why this is here rather than only next door: the
        // stored row held `"voices":"[]"` and every character fell to a `defaultVoice` of `Axel` —
        // a bare name where the clips are filenames, so the server answered 404 and every break
        // went to the floor. An empty table is an unfilled one, not an instruction.
        for (const voices of [undefined, '[]', '   ', 'not json at all']) {
            const { plugin, calls } = await started({ config: voices === undefined ? {} : { voices } });

            const handle = await plugin.speak({ text: 'hello', voice: 'newsreader' });
            await drain(handle.audio);

            expect(speechRequest(calls).predefined_voice_id).toBe('Abigail.wav');
        }
    });

    it('keeps the operator to their own map once they have filled one in', async () => {
        const { plugin, calls } = await started({
            config: { voices: voiceRows({ name: 'host', engine: 'Olivia.wav' }), defaultVoice: 'Miles.wav' },
        });

        const handle = await plugin.speak({ text: 'hello', voice: 'newsreader' });
        await drain(handle.audio);

        expect(speechRequest(calls).predefined_voice_id).toBe('Miles.wav');
    });
});

describe('freeing the GPU between breaks', () => {
    it('holds the model by default, because the trade only pays on a contended card', async () => {
        // An unload reclaims roughly 70% of what the model held and costs a load before the next
        // break, so it is offered rather than assumed.
        const { plugin, calls } = await started();

        const handle = await plugin.speak({ text: 'hello' });
        await drain(handle.audio);

        expect(reached(calls)).not.toContain('unload');
    });

    it('drops the model once the host has finished reading, not when speak returns', async () => {
        // `speak` comes back long before the audio does, so unloading there would pull the model out
        // from under the synthesis it just started. Only the stream knows when the reading stopped.
        const { plugin, calls } = await started({ config: { unloadAfterRender: true } });

        const handle = await plugin.speak({ text: 'hello' });
        expect(reached(calls)).not.toContain('unload');

        await drain(handle.audio);
        expect(reached(calls)).toContain('unload');
    });

    it('drops the model when the host cancels the body instead of reading it', async () => {
        // A card held after an abandoned render is held for exactly as long as one held after a
        // successful render.
        const { plugin, calls } = await started({ config: { unloadAfterRender: true } });

        const handle = await plugin.speak({ text: 'hello' });
        await handle.audio.cancel();

        expect(reached(calls)).toContain('unload');
    });

    it('drops the model when what came back was not audio', async () => {
        // The failure is about the bytes, not about whether the GPU should still be held.
        const { plugin, calls } = await started({ config: { unloadAfterRender: true }, chunks: [new Uint8Array(8)] });

        const handle = await plugin.speak({ text: 'hello' });
        await expect(drain(handle.audio)).rejects.toThrow();

        expect(reached(calls)).toContain('unload');
    });

    it('drops it exactly once, however the stream ends', async () => {
        // A cancel following an error would otherwise unload twice, and the second one races the
        // next break's load.
        const { plugin, calls } = await started({ config: { unloadAfterRender: true }, chunks: [new Uint8Array(8)] });

        const handle = await plugin.speak({ text: 'hello' });
        await expect(drain(handle.audio)).rejects.toThrow();
        await handle.audio.cancel().catch(() => {});

        expect(reached(calls).filter(call => call === 'unload')).toHaveLength(1);
    });

    it('reads a hand-edited "false" as off, not as a truthy string', async () => {
        // Plugin config is jsonb so a checkbox arrives as a real boolean, but a row edited in psql
        // is the trap that cost six of the station's own settings before `settingIsOn` existed.
        const { plugin, calls } = await started({ config: { unloadAfterRender: 'false' } });

        const handle = await plugin.speak({ text: 'hello' });
        await drain(handle.audio);

        expect(reached(calls)).not.toContain('unload');
    });
});

describe('freeing the GPU after a while off air', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('holds the model before the idle window has passed', async () => {
        vi.useFakeTimers();
        const { plugin, calls } = await started();

        const handle = await plugin.speak({ text: 'hello' });
        await drain(handle.audio);
        vi.advanceTimersByTime(15 * 60_000 - 1);

        expect(reached(calls)).not.toContain('unload');
    });

    it('lets the model go once the idle window has passed', async () => {
        vi.useFakeTimers();
        const { plugin, calls } = await started();

        const handle = await plugin.speak({ text: 'hello' });
        await drain(handle.audio);
        vi.advanceTimersByTime(15 * 60_000);

        expect(reached(calls)).toContain('unload');
    });

    it('restarts the idle window on a second synthesis inside it', async () => {
        vi.useFakeTimers();
        const { plugin, calls } = await started({ loaded: [true] });

        const first = await plugin.speak({ text: 'hello' });
        await drain(first.audio);
        vi.advanceTimersByTime(10 * 60_000);

        const second = await plugin.speak({ text: 'hello again' });
        await drain(second.audio);
        vi.advanceTimersByTime(10 * 60_000);

        // 20 minutes have passed since the first render, but only 10 since the second, so the
        // window the second one restarted has not run out yet.
        expect(reached(calls)).not.toContain('unload');

        vi.advanceTimersByTime(5 * 60_000);
        expect(reached(calls)).toContain('unload');
    });

    it('clears the idle timer the moment a new synthesis starts', async () => {
        vi.useFakeTimers();
        const { plugin, calls } = await started({ loaded: [true] });

        const first = await plugin.speak({ text: 'hello' });
        await drain(first.audio);
        vi.advanceTimersByTime(14 * 60_000);

        await plugin.speak({ text: 'hello again' });
        vi.advanceTimersByTime(2 * 60_000);

        // 16 minutes have passed since the first render, but the second speak() cleared that timer
        // before its own synthesis even reached the server.
        expect(reached(calls)).not.toContain('unload');
    });

    it('never unloads on idle when set to 0', async () => {
        vi.useFakeTimers();
        const { plugin, calls } = await started({ config: { unloadAfterIdleMinutes: 0 } });

        const handle = await plugin.speak({ text: 'hello' });
        await drain(handle.audio);
        vi.advanceTimersByTime(60 * 60_000);

        expect(reached(calls)).not.toContain('unload');
    });

    it('falls back to the 15-minute default when the field was cleared to an empty string, rather than reading it as 0', async () => {
        // Number('') is 0, so a cleared field would otherwise be indistinguishable from the explicit
        // "never" above and the model would never be let go.
        vi.useFakeTimers();
        const { plugin, calls } = await started({ config: { unloadAfterIdleMinutes: '' } });

        const handle = await plugin.speak({ text: 'hello' });
        await drain(handle.audio);
        vi.advanceTimersByTime(15 * 60_000);

        expect(reached(calls)).toContain('unload');
    });

    it('does not arm the idle timer on top of dropping the model after every render', async () => {
        vi.useFakeTimers();
        const { plugin, calls } = await started({ config: { unloadAfterRender: true } });

        const handle = await plugin.speak({ text: 'hello' });
        await drain(handle.audio);
        calls.length = 0; // The render's own unload already happened; only the idle timer matters from here.
        vi.advanceTimersByTime(60 * 60_000);

        expect(reached(calls)).not.toContain('unload');
    });

    it('reloads the model on the next speak after an idle unload', async () => {
        vi.useFakeTimers();
        const { plugin, calls } = await started({ loaded: [true, false, true] });

        const first = await plugin.speak({ text: 'hello' });
        await drain(first.audio);
        vi.advanceTimersByTime(15 * 60_000);
        expect(reached(calls)).toContain('unload');

        const second = await plugin.speak({ text: 'hello again' });
        await drain(second.audio);

        expect(reached(calls).filter(call => call === 'load')).toHaveLength(1);
    });

    it('clears the idle timer on dispose so a torn-down plugin cannot still unload a reloaded one', async () => {
        vi.useFakeTimers();
        const { plugin, calls } = await started();

        const handle = await plugin.speak({ text: 'hello' });
        await drain(handle.audio);
        await plugin.dispose();
        calls.length = 0;
        vi.advanceTimersByTime(60 * 60_000);

        expect(reached(calls)).not.toContain('unload');
    });
});

describe('holding the model while the station is on air', () => {
    // The idle window used to be the only clock, and a quiet spell of several records outlasted it:
    // the break after paid for a cold start mid-programme. On air is the host's fact, not a guess.
    afterEach(() => {
        vi.useRealTimers();
    });

    it('keeps the model past the idle window while the station is on air', async () => {
        vi.useFakeTimers();
        const { plugin, calls } = await started({ onAir: true });

        const handle = await plugin.speak({ text: 'hello' });
        await drain(handle.audio);
        vi.advanceTimersByTime(60 * 60_000);

        expect(reached(calls)).not.toContain('unload');
    });

    it('starts the countdown when the station stands down, not when it last spoke', async () => {
        vi.useFakeTimers();
        const { plugin, calls, host } = await started({ onAir: true });

        const handle = await plugin.speak({ text: 'hello' });
        await drain(handle.audio);
        vi.advanceTimersByTime(40 * 60_000);
        host.setOnAir(false);

        vi.advanceTimersByTime(15 * 60_000 - 1);
        expect(reached(calls)).not.toContain('unload');

        vi.advanceTimersByTime(1);
        expect(reached(calls)).toContain('unload');
    });

    it('stops the countdown when the station comes back on', async () => {
        vi.useFakeTimers();
        const { plugin, calls, host } = await started();

        const handle = await plugin.speak({ text: 'hello' });
        await drain(handle.audio);
        vi.advanceTimersByTime(10 * 60_000);
        host.setOnAir(true);
        vi.advanceTimersByTime(60 * 60_000);

        expect(reached(calls)).not.toContain('unload');
    });

    it('never unloads a model it did not load when the station stands down', async () => {
        // The server may have one resident from its own startup, or from another instance. Standing
        // down is a reason to put back what this plugin took, not to empty somebody else's card.
        vi.useFakeTimers();
        const { calls, host } = await started({ onAir: true });

        host.setOnAir(false);
        vi.advanceTimersByTime(60 * 60_000);

        expect(reached(calls)).not.toContain('unload');
    });

    it('does not count down again after an idle unload until it loads once more', async () => {
        vi.useFakeTimers();
        const { plugin, calls, host } = await started();

        const handle = await plugin.speak({ text: 'hello' });
        await drain(handle.audio);
        vi.advanceTimersByTime(15 * 60_000);
        expect(reached(calls).filter(call => call === 'unload')).toHaveLength(1);

        host.setOnAir(true);
        host.setOnAir(false);
        vi.advanceTimersByTime(60 * 60_000);

        expect(reached(calls).filter(call => call === 'unload')).toHaveLength(1);
    });

    it('adds no unload of its own when the model is already dropped after every break', async () => {
        vi.useFakeTimers();
        const { plugin, calls, host } = await started({ onAir: true, config: { unloadAfterRender: 'true' } });

        const handle = await plugin.speak({ text: 'hello' });
        await drain(handle.audio);
        calls.length = 0; // The render's own unload already happened.
        host.setOnAir(false);
        vi.advanceTimersByTime(60 * 60_000);

        expect(reached(calls)).not.toContain('unload');
    });

    it('reads a stored "0" as never, on the stand-down edge too', async () => {
        vi.useFakeTimers();
        const { plugin, calls, host } = await started({ onAir: true, config: { unloadAfterIdleMinutes: '0' } });

        const handle = await plugin.speak({ text: 'hello' });
        await drain(handle.audio);
        host.setOnAir(false);
        vi.advanceTimersByTime(60 * 60_000);

        expect(reached(calls)).not.toContain('unload');
    });

    it('counts a stored "5" as five minutes from standing down', async () => {
        vi.useFakeTimers();
        const { plugin, calls, host } = await started({ onAir: true, config: { unloadAfterIdleMinutes: '5' } });

        const handle = await plugin.speak({ text: 'hello' });
        await drain(handle.audio);
        host.setOnAir(false);
        vi.advanceTimersByTime(5 * 60_000);

        expect(reached(calls)).toContain('unload');
    });

    it('stops listening for the air once disposed', async () => {
        const { plugin, host } = await started();
        expect(host.airListenerCount()).toBe(1);

        await plugin.dispose();

        expect(host.airListenerCount()).toBe(0);
    });
});

describe('loading the model when the station comes on air', () => {
    // The break after a listener arrives is usually the welcome, and it should not be the one that
    // waits out the load.
    afterEach(() => {
        vi.useRealTimers();
    });

    const loads = (calls: RecordedFetchCall[]) => reached(calls).filter(call => call === 'load');

    it('loads the model as the station comes on air, before anything is spoken', async () => {
        vi.useFakeTimers();
        const { calls, host } = await started({ loaded: [false, true] });

        host.setOnAir(true);
        await vi.advanceTimersByTimeAsync(0);

        expect(loads(calls)).toHaveLength(1);
        expect(reached(calls)).not.toContain('speak');
    });

    it('asks only whether one is resident when the server already holds it', async () => {
        vi.useFakeTimers();
        const { calls, host } = await started({ loaded: [true] });

        host.setOnAir(true);
        await vi.advanceTimersByTimeAsync(0);

        expect(reached(calls)).toEqual(['info']);
    });

    it('shares one load with a break that starts while it is under way', async () => {
        // A second `/restart_server` hot-swaps the engine under the first, mid-synthesis.
        vi.useFakeTimers();
        const { plugin, calls, host } = await started({ loaded: [false, false, true] });

        // Two "no" answers, so a break that asked for itself rather than joining would see an empty
        // server too and load again. The poll inside the load sleeps, hence the clock.
        host.setOnAir(true);
        const speaking = plugin.speak({ text: 'welcome' });
        await vi.advanceTimersByTimeAsync(30_000);
        const handle = await speaking;
        await drain(handle.audio);

        expect(loads(calls)).toHaveLength(1);
        expect(reached(calls)).toContain('speak');
    });

    it('loads nothing ahead when the model is dropped after every break', async () => {
        vi.useFakeTimers();
        const { calls, host } = await started({ loaded: [false, true], config: { unloadAfterRender: 'true' } });

        host.setOnAir(true);
        await vi.advanceTimersByTimeAsync(0);

        expect(calls).toHaveLength(0);
    });

    it('counts down over the model it loaded once the station stands down', async () => {
        vi.useFakeTimers();
        const { calls, host } = await started({ loaded: [false, true] });

        host.setOnAir(true);
        await vi.advanceTimersByTimeAsync(0);
        host.setOnAir(false);
        await vi.advanceTimersByTimeAsync(15 * 60_000);

        expect(reached(calls)).toContain('unload');
    });

    it('starts the countdown itself when the station stood down while the model was loading', async () => {
        vi.useFakeTimers();
        const { calls, host } = await started({ loaded: [false, true] });

        host.setOnAir(true);
        host.setOnAir(false);
        await vi.advanceTimersByTimeAsync(15 * 60_000 - 1);
        expect(reached(calls)).not.toContain('unload');

        await vi.advanceTimersByTimeAsync(1);
        expect(reached(calls)).toContain('unload');
    });

    it('arms nothing when it finishes loading after the plugin was disposed', async () => {
        vi.useFakeTimers();
        const { plugin, calls, host } = await started({ loaded: [false, true] });

        host.setOnAir(true);
        host.setOnAir(false);
        await plugin.dispose();
        await vi.advanceTimersByTimeAsync(60 * 60_000);

        expect(reached(calls)).not.toContain('unload');
    });

    it('logs a load that fails and leaves the first break to try again', async () => {
        vi.useFakeTimers();
        const { calls, host } = await started({ loaded: [false], loadStatus: 500 });

        host.setOnAir(true);
        await vi.advanceTimersByTimeAsync(0);

        expect(loads(calls).length).toBeGreaterThan(0);
        expect(host.logger.warn).toHaveBeenCalledWith(expect.stringContaining('ahead of the first break'), expect.anything());
    });
});

describe('ChatterboxPlugin.suggestConfigOptions', () => {
    it('offers the clip as the value and its name as the label', async () => {
        // The filename is what the request needs; the name is what a person is choosing between.
        const { plugin } = await started();

        const suggested = await plugin.suggestConfigOptions();

        expect(suggested['voices.engine']).toEqual([{ value: 'Olivia.wav', label: 'Olivia' }]);
        expect(suggested.defaultVoice).toEqual(suggested['voices.engine']);
    });

    it('falls back to the plainer list for a build that does not serve the named one', async () => {
        const { plugin } = await started({ predefinedStatus: 404 });

        expect((await plugin.suggestConfigOptions())['voices.engine']).toEqual([{ value: 'Michael.wav', label: 'Michael.wav' }]);
    });

    it('answers nothing rather than throwing when the server cannot be reached', async () => {
        const { plugin, host } = await started();
        host.setFetchImpl(async () => {
            throw new Error('connection refused');
        });

        await expect(plugin.suggestConfigOptions()).resolves.toEqual({});
    });

    it('offers the formats the server says it accepts, not the ones this plugin knows about', async () => {
        // No endpoint answers this; the accepted values are written down in the server's own
        // schema and nowhere else. Offering the manifest's list instead is how `flac` sat in the
        // dropdown answering 422 to every break rendered under it.
        const { plugin } = await started({ formats: ['wav', 'mp3'] });

        expect((await plugin.suggestConfigOptions()).format).toEqual([
            { value: 'wav', label: 'wav' },
            { value: 'mp3', label: 'mp3' },
        ]);
    });

    it('drops a format it has no mime type for, because the station could not store one', async () => {
        // The MIME is the half the server never reports, and `configSchema` would refuse the save
        // anyway — so offering it would be offering a choice that cannot be kept.
        const { plugin } = await started({ formats: ['mp3', 'aac'] });

        expect((await plugin.suggestConfigOptions()).format).toEqual([{ value: 'mp3', label: 'mp3' }]);
    });

    it('leaves the format alone when the server publishes no schema', async () => {
        // The manifest's own list stands, which is why it is kept honest rather than generous.
        const { plugin } = await started({ openapiStatus: 404 });

        const suggested = await plugin.suggestConfigOptions();

        expect(suggested.format).toBeUndefined();
        expect(suggested['voices.engine']).toHaveLength(1);
    });

    it('still offers the formats when neither voice list can be read', async () => {
        // Two different endpoints, gathered independently: one failing must not cost the form the
        // other, because a build serving one and not the other is an ordinary state.
        const { plugin } = await started({ predefinedStatus: 500, voicesStatus: 500 });

        const suggested = await plugin.suggestConfigOptions();

        expect(suggested.format).toHaveLength(3);
        expect(suggested['voices.engine']).toBeUndefined();
    });
});

describe('ChatterboxPlugin.listVoices', () => {
    it('lists the station names and always offers the fallback', async () => {
        const { plugin } = await started({
            config: { voices: voiceRows({ name: 'host', engine: 'Olivia.wav' }), defaultVoice: 'Michael.wav' },
        });

        const voices = await plugin.listVoices();

        expect(voices.map(voice => voice.id)).toEqual(['', 'host']);
        expect(voices[0]!.description).toContain('Michael.wav');
    });

    it('publishes a spec that changes with the mapping, which is what keys a cached preview', async () => {
        const specFor = async (row: Record<string, string>): Promise<string | undefined> => {
            const { plugin } = await started({ config: { voices: voiceRows(row) } });
            return (await plugin.listVoices()).find(voice => voice.id === 'host')?.spec;
        };

        const plain = await specFor({ name: 'host', engine: 'Olivia.wav' });

        expect(plain).not.toBe(await specFor({ name: 'host', engine: 'Michael.wav' }));
        expect(plain).not.toBe(await specFor({ name: 'host', engine: 'Olivia.wav', speed: '1.2' }));
        expect(plain).not.toBe(await specFor({ name: 'host', engine: 'Olivia.wav', exaggeration: '0.8' }));
        expect(plain).not.toBe(await specFor({ name: 'host', engine: 'Olivia.wav', cfgWeight: '0.3' }));
    });

    it('keys a voice with no tuning exactly as it did before the dials existed', async () => {
        // Every preview already cached on a station is keyed on these strings, and a remap that did
        // not happen must not mint new ones.
        const { plugin } = await started({
            config: { voices: voiceRows({ name: 'host', engine: 'Olivia.wav' }, { name: 'fast', engine: 'Olivia.wav', speed: '1.2' }) },
        });

        const specs = Object.fromEntries((await plugin.listVoices()).map(voice => [voice.id, voice.spec]));

        expect(specs.host).toBe('Olivia.wav');
        expect(specs.fast).toBe('Olivia.wav@1.2');
    });

    it('says what a voice is set to, and only what was set', async () => {
        const { plugin } = await started({
            config: { voices: voiceRows({ name: 'host', engine: 'Olivia.wav', exaggeration: '0.8', cfgWeight: '0.3' }) },
        });

        const host = (await plugin.listVoices()).find(voice => voice.id === 'host');

        expect(host?.description).toBe('Olivia.wav on this server, exaggeration 0.8, CFG weight 0.3');
    });
});

describe('ChatterboxPlugin.testConnection', () => {
    it('says whether a model is resident, which is the thing an operator cannot see', async () => {
        expect((await (await started({ loaded: [true] })).plugin.testConnection()).message).toContain('A model is loaded');
        expect((await (await started({ loaded: [false] })).plugin.testConnection()).message).toContain('No model is loaded');
    });

    it('answers rather than throws when the server is not there, so the test button cannot quarantine it', async () => {
        // The host records a rejection from a probe as a failed call, so letting this one out meant
        // three presses of Test connection against a server that is off tripped the breaker -- and
        // a quarantined speech plugin is one the render path stops considering, which is the station
        // losing its voice because somebody asked whether it had one. This engine is where it hurt
        // most: the model sits on a graphics card, so being switched off is its ordinary state.
        const { plugin, host } = await started();
        host.setFetchImpl(async () => {
            throw new Error('fetch failed: connect ECONNREFUSED 10.0.0.4:8004 (ECONNREFUSED)');
        });

        const result = await plugin.testConnection();

        expect(result.ok).toBe(false);
        expect(result.message).toContain(BASE_URL);
        expect(result.message).toContain('ECONNREFUSED');
    });

    it('names the model and the device, because there is nowhere else that can', async () => {
        // The settings form is drawn from a static manifest, so the note where the model field
        // used to be cannot carry this. This message is the whole of the live readout.
        const { plugin } = await started({ loaded: [true], modelInfo: { class_name: 'ChatterboxTurboTTS', type: 'turbo', device: 'cuda' } });

        expect((await plugin.testConnection()).message).toContain('Loaded: ChatterboxTurboTTS on cuda.');
    });

    it('falls back to the type when the server names no class', async () => {
        const { plugin } = await started({ loaded: [true], modelInfo: { type: 'turbo', device: 'cpu' } });

        expect((await plugin.testConnection()).message).toContain('Loaded: turbo on cpu.');
    });

    // The only place an operator can learn that a dial they set is doing nothing. Each branch uses the
    // same rule the code that acts on it uses, so the sentence cannot disagree with the behaviour.
    it('says the turbo model performs cues and ignores the dials', async () => {
        const { plugin } = await started({
            loaded: [true],
            modelInfo: {
                type: 'turbo',
                class_name: 'ChatterboxTurboTTS',
                supports_paralinguistic_tags: true,
                available_paralinguistic_tags: ['laugh'],
            },
        });

        expect((await plugin.testConnection()).message).toContain('performs laughs and sighs and ignores the exaggeration and CFG weight dials');
    });

    it('says the original model reads the dials and performs no cues', async () => {
        const { plugin } = await started({ loaded: [true], modelInfo: { type: 'original', class_name: 'ChatterboxTTS' } });

        expect((await plugin.testConnection()).message).toContain('reads the exaggeration and CFG weight dials and performs no laughs or sighs');
    });

    it('says neither about a model that reports neither', async () => {
        const { plugin } = await started({ loaded: [true], modelInfo: { class_name: 'SomethingNew' } });

        const { message } = await plugin.testConnection();

        expect(message).toContain('Loaded: SomethingNew.');
        expect(message).not.toContain('dials');
    });

    // Which cues this engine performs belongs to the LOADED MODEL, not to the server or the plugin,
    // which is the whole reason this is a live query rather than a manifest flag. Every case here is
    // about answering NOTHING when the claim would be unsafe: a cue the station believes in and the
    // engine cannot do is the word "laugh" read out on air.
    describe('the cues it can perform', () => {
        const turbo = {
            supports_paralinguistic_tags: true,
            available_paralinguistic_tags: ['laugh', 'chuckle', 'sigh', 'gasp', 'cough', 'clear throat', 'sniff', 'groan', 'shush'],
        };

        it('narrows the engine vocabulary to the station one', async () => {
            // The engine offers more than the station names — `shush` among them, which is aimed AT
            // somebody in the room and is business rather than delivery. The intersection is what
            // may be asked for. Note that the station's list is wider than this plugin's four ever
            // were: a caller in a production clears their throat, and WHO may use which is decided
            // host-side rather than here.
            const { plugin } = await started({ loaded: [true], modelInfo: turbo });

            expect(await plugin.listCues()).toEqual(['laugh', 'chuckle', 'sigh', 'gasp', 'cough', 'clear throat', 'sniff', 'groan']);
        });

        it('answers nothing for a model that does not do them', async () => {
            const { plugin } = await started({ loaded: [true], modelInfo: { supports_paralinguistic_tags: false, class_name: 'ChatterboxTTS' } });

            expect(await plugin.listCues()).toEqual([]);
        });

        it('answers nothing for a build that claims them and names none', async () => {
            // The flag and the list are not redundant. A build that says yes and lists nothing
            // performs nothing, so the two are intersected rather than either one trusted alone.
            const { plugin } = await started({
                loaded: [true],
                modelInfo: { supports_paralinguistic_tags: true, available_paralinguistic_tags: [] },
            });

            expect(await plugin.listCues()).toEqual([]);
        });

        it('answers nothing when the server could not be asked', async () => {
            // Asked on the path that WRITES a break. An unreachable engine should cost the station a
            // plain script rather than the script.
            const { plugin, host } = await started();
            host.setFetchImpl(async () => {
                throw new Error('connection refused');
            });

            expect(await plugin.listCues()).toEqual([]);
        });

        it('claims no delivery on the model that performs cues', async () => {
            const { plugin } = await started({ loaded: [true], modelInfo: { ...turbo, type: 'turbo' } });

            expect(await plugin.listDeliveries()).toEqual([]);
        });

        it('reads a tag the server spelled in another case', async () => {
            const { plugin } = await started({
                loaded: [true],
                modelInfo: { supports_paralinguistic_tags: true, available_paralinguistic_tags: ['Laugh', 'SIGH'] },
            });

            expect(await plugin.listCues()).toEqual(['laugh', 'sigh']);
        });
    });

    // The mirror image of the cues, on this engine literally: the dials that carry a delivery belong to
    // the two models that perform no cues.
    describe('the deliveries it can perform', () => {
        it('claims both on a model that reads the dials', async () => {
            for (const type of ['original', 'multilingual']) {
                const { plugin } = await started({ loaded: [true], modelInfo: { type } });
                expect(await plugin.listDeliveries(), type).toEqual(['hushed', 'frantic']);
            }
        });

        it('claims none on a model that will not say what it is', async () => {
            const { plugin } = await started({ loaded: [true], modelInfo: { class_name: 'SomethingNew' } });

            expect(await plugin.listDeliveries()).toEqual([]);
        });

        it('answers nothing when the server could not be asked', async () => {
            const { plugin, host } = await started();
            host.setFetchImpl(async () => {
                throw new Error('connection refused');
            });

            expect(await plugin.listDeliveries()).toEqual([]);
        });
    });

    it('does not claim there is no model when the server would not say', async () => {
        // A readout that never came back is not a server holding nothing, and "no model is loaded"
        // is a confident sentence about the one thing the operator opened this to find out.
        const { plugin, host } = await started();
        host.setFetchImpl(async (url: string) => {
            if (url.endsWith('/api/model-info')) throw new Error('connection refused');
            return new Response(JSON.stringify({ voices: ['Michael.wav'] }), { status: 200 });
        });

        const { message } = await plugin.testConnection();

        expect(message).toContain('would not say');
        expect(message).not.toContain('No model is loaded');
    });

    it('refuses without a server URL rather than guessing one', async () => {
        const fake = fakeHost();
        fake.host.seedConfig({ baseUrl: '' });
        const plugin = new ChatterboxPlugin();
        await plugin.init(fake.host);

        await expect(plugin.testConnection()).resolves.toMatchObject({ ok: false });
    });
});

describe('teardown', () => {
    it('puts the model back on unload when the operator asked for that', async () => {
        // An operator reloading the plugin, or the API shutting down mid-hour, is exactly when a
        // held card is least excusable.
        const { plugin, calls } = await started({ config: { unloadAfterRender: true } });

        await plugin.dispose();

        expect(reached(calls)).toContain('unload');
    });

    it('leaves the model alone on unload when it was never asked to drop it', async () => {
        const { plugin, calls } = await started();

        await plugin.dispose();

        expect(reached(calls)).not.toContain('unload');
    });
});

// A guard rather than a test of behaviour: the manifest is what the console renders and what the
// host validates against, so a field that stops matching what `onLoad` reads is a silent misread.
describe('the manifest and the plugin agree', () => {
    it('declares every config key the plugin reads', async () => {
        const { chatterboxManifest } = await import('../src/chatterbox.manifest.js');
        const declared = new Set(chatterboxManifest.configFields?.map(field => field.key));

        for (const key of ['baseUrl', 'apiKey', 'format', 'defaultVoice', 'voices', 'unloadAfterRender', 'unloadAfterIdleMinutes']) {
            expect(declared.has(key), `${key} is read but not declared`).toBe(true);
        }
    });

    it('asks for no model, because there is nothing to ask', async () => {
        // One model at a time, named by the server's own config, with no endpoint listing any
        // others. A field here would be a box that looks like a choice and changes nothing.
        const { chatterboxManifest } = await import('../src/chatterbox.manifest.js');
        const declared = chatterboxManifest.configFields ?? [];

        expect(declared.find(field => field.key === 'model')).toBeUndefined();
        expect(declared.find(field => field.key === 'modelNote')?.type).toBe('note');
    });

    it('offers no format it could not store', async () => {
        // The static list is what a form drawn against an unreachable server shows, so it has to
        // be the honest one: `flac` was in it and answered 422 on the engine's own schema.
        const { chatterboxManifest, RESPONSE_FORMATS } = await import('../src/chatterbox.manifest.js');
        const offered = chatterboxManifest.configFields?.find(field => field.key === 'format')?.options ?? [];

        expect(offered.map(option => option.value)).toEqual(Object.keys(RESPONSE_FORMATS));
        expect(offered.map(option => option.value)).not.toContain('flac');
    });
});

describe('ChatterboxPlugin making a voice', () => {
    const clip = { filename: 'Ray.MP3', mime: 'audio/mpeg', bytes: new Uint8Array([73, 68, 51, 4, 0, 255]) };

    it('offers clips of the two types the upload route takes', async () => {
        const { plugin } = await started();

        await expect(plugin.listVoiceMaking()).resolves.toEqual([{ label: 'Chatterbox', clips: { formats: ['wav', 'mp3'] } }]);
    });

    it('uploads the clip under the name it was given, as the server root route, bytes intact', async () => {
        const { plugin, calls } = await started();

        const made = await plugin.makeVoice({ name: 'latenight', clip });

        expect(made).toEqual({ voice: { voice: 'latenight.mp3' } });
        const upload = calls.find(call => call.url.endsWith('/upload_predefined_voice'))!;
        expect(upload.url).toBe('http://gpu.test:8004/upload_predefined_voice');
        expect(upload.method).toBe('POST');
        const form = await new Request('http://x/', {
            method: 'POST',
            headers: { 'content-type': upload.headers!['content-type']! },
            body: upload.bytes!,
        }).formData();
        const file = form.get('files') as File;
        expect(file.name).toBe('latenight.mp3');
        expect(new Uint8Array(await file.arrayBuffer())).toEqual(clip.bytes);
    });

    it('refuses a name the server already holds, since it would keep the old clip and still say uploaded', async () => {
        const { plugin, calls } = await started({ predefined: [{ filename: 'Latenight.mp3', display_name: 'Ray' }] });

        await expect(plugin.makeVoice({ name: 'latenight', clip })).rejects.toMatchObject({
            code: 'forbidden',
            message: expect.stringContaining('already has'),
        });
        expect(calls.some(call => call.url.endsWith('/upload_predefined_voice'))).toBe(false);
    });

    it('still uploads when the voice list cannot be read, and says the name could not be checked', async () => {
        const { plugin } = await started();
        // The network failing outright, which is the case the list answers by throwing rather than empty.
        Object.assign(plugin, { fetchEngineVoices: vi.fn(async () => Promise.reject(new Error('connection reset'))) });

        const made = await plugin.makeVoice({ name: 'latenight', clip });

        expect(made.voice).toEqual({ voice: 'latenight.mp3' });
        expect(made.note).toContain('could not be read');
    });

    it("passes on the server's own reason for refusing a file, as a refusal of that file", async () => {
        const { plugin } = await started({
            upload: { status: 400, body: { uploaded_files: [], errors: [{ filename: 'x.wav', error: 'Audio too short' }] } },
        });

        await expect(plugin.makeVoice({ name: 'x', clip: { ...clip, filename: 'x.wav' } })).rejects.toMatchObject({
            code: 'forbidden',
            message: expect.stringContaining('Audio too short'),
        });
    });

    it('refuses a blend and a type the route would not take, before sending anything', async () => {
        const { plugin, calls } = await started();
        const before = calls.length;

        await expect(plugin.makeVoice({ name: 'x', blend: [{ voice: 'a', weight: 1 }] })).rejects.toMatchObject({ code: 'unsupported' });
        await expect(plugin.makeVoice({ name: 'x', clip: { ...clip, filename: 'x.flac' } })).rejects.toMatchObject({ code: 'unsupported' });
        expect(calls.length).toBe(before);
    });

    it('speaks an audition in the clip it names rather than the station voice', async () => {
        const { plugin, calls } = await started({ config: { voices: voiceRows({ name: 'host', engine: 'Olivia.wav' }) } });

        const handle = await plugin.speak({ text: 'Testing.', voice: 'host', engineVoice: { voice: 'latenight.mp3' } });
        await drain(handle.audio);

        expect(speechRequest(calls).predefined_voice_id).toBe('latenight.mp3');
    });
});
