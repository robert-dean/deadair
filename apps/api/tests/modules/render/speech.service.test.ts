// One property, and it is the one nothing downstream can check: the engine is handed the TRANSPOSED
// script and the caller is told what that was. Everything about which plugin speaks and how the bytes
// reach disk is covered by the paths that use it; these cases exist because the words that go out
// stopped being the words on the row, and a caller that recorded the row's words instead would be
// recording something that was never said.

import { describe, expect, it, vi } from 'vitest';
import type { SpeechCue, SpeechDelivery, SpeechRequest } from '@deadair/plugin-sdk';
import type { AppConfig } from '@maroonedsoftware/appconfig';
import { MetricsRecorder } from '@maroonedsoftware/telemetry';

import { DEFAULT_SPEECH_MAX_CHARACTERS, SpeechService } from '../../../src/modules/render/speech.service.js';
import type { SpeechPlugin } from '../../../src/modules/plugins/plugin.capabilities.js';
import type { PluginInvoker } from '../../../src/modules/plugins/plugin.invoker.js';
import type { PluginRegistry } from '../../../src/modules/plugins/plugin.registry.js';
import type { Pronunciation } from '../../../src/modules/render/pronunciation.lexicon.js';
import type { PronunciationRepository } from '../../../src/modules/render/pronunciation.repository.js';
import type { SegmentStore } from '../../../src/modules/render/segment.store.js';
import type { SpeechGate } from '../../../src/modules/render/speech.gate.js';
import type { VoiceSampleStore } from '../../../src/modules/render/voice.sample.store.js';
import { METRICS } from '../../../src/modules/metrics/metric.names.js';
import { USAGE_PRICE_KEYS } from '../../../src/modules/metrics/usage.prices.js';

/**
 * An engine that answers with a byte of audio and remembers what it was asked to say.
 *
 * `cues` is what this engine CLAIMS it can perform; absent means it does not implement the method at
 * all, which is most plugins and is the shape that has to keep working untouched. `deliveries` is the
 * same, one field over.
 */
function harness(
    entries: readonly Pronunciation[] = [],
    cues?: readonly SpeechCue[],
    deliveries?: readonly SpeechDelivery[] | 'throws',
    limits?: { maxCharacters?: number } | 'throws',
) {
    const asked: SpeechRequest[] = [];

    const speak = vi.fn(async (request: SpeechRequest) => {
        asked.push(request);
        return { mime: 'audio/mpeg', audio: new ReadableStream<Uint8Array>({ start: controller => controller.close() }) };
    });

    const listDeliveries = vi.fn(async () => {
        if (deliveries === 'throws') throw new Error('engine unreachable');
        return deliveries ?? [];
    });
    const listLimits = vi.fn(async () => {
        if (limits === 'throws') throw new Error('engine unreachable');
        return limits ?? {};
    });
    const instance = {
        speak,
        ...(cues === undefined ? {} : { listCues: vi.fn(async () => cues) }),
        ...(deliveries === undefined ? {} : { listDeliveries }),
        ...(limits === undefined ? {} : { listLimits }),
    };
    const plugin = {
        record: { id: 'deadair.kokoro' },
        instance,
        listsVoices: false,
        listsCues: cues !== undefined,
        listsDeliveries: deliveries !== undefined,
        listsLimits: limits !== undefined,
    } as unknown as SpeechPlugin;

    const registry = { list: vi.fn(() => []) } as unknown as PluginRegistry;
    const invoker = { invoke: vi.fn(async (_id: string, _name: string, run: () => Promise<unknown>) => await run()) } as unknown as PluginInvoker;
    const store = { writeStream: vi.fn(async () => 'checksum-1') } as unknown as SegmentStore;
    const gate = { hold: vi.fn(async (run: () => Promise<unknown>) => await run()) } as unknown as SpeechGate;
    const config = { get: vi.fn((_key: string, fallback: string) => fallback) } as unknown as AppConfig;
    const lexicon = { active: vi.fn(async () => entries) } as unknown as PronunciationRepository;
    const logger = { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() };

    const metrics = new MetricsRecorder();
    const service = new SpeechService(registry, invoker, config, store, gate, lexicon, logger as never, metrics);

    return { service, plugin, asked, lexicon, logger, listDeliveries, listLimits, config, metrics, speak, store };
}

describe('SpeechService.speakWith', () => {
    it('hands the engine the transposed script and answers with what it said', async () => {
        const { service, plugin, asked } = harness();

        const audio = await service.speakWith(plugin, { text: 'That was Simon & Garfunkel, from 1968.' });

        expect(asked[0]?.text).toBe('That was Simon and Garfunkel, from nineteen sixty-eight.');
        expect(audio).toEqual({
            checksum: 'checksum-1',
            ext: 'mp3',
            pluginId: 'deadair.kokoro',
            spokenText: 'That was Simon and Garfunkel, from nineteen sixty-eight.',
        });
    });

    it('says a name the way the operator’s list says to', async () => {
        const { service, plugin, asked } = harness([{ written: 'Sade', spoken: 'Shar-day' }]);

        await service.speakWith(plugin, { text: 'Here is Sade.' });

        expect(asked[0]?.text).toBe('Here is Shar-day.');
    });

    it('keeps the voice the caller asked for', async () => {
        const { service, plugin, asked } = harness();

        await service.speakWith(plugin, { text: 'The news at 9:00.', voice: 'newsreader' });

        expect(asked[0]).toMatchObject({ voice: 'newsreader', text: "The news at nine o'clock." });
    });

    it('hands a non-English script over without English words, and without the mined respellings', async () => {
        const { service, plugin, asked, lexicon, config } = harness();
        vi.mocked(config.get).mockImplementation(((key: string, fallback: string) => (key === 'stream.language' ? 'de' : fallback)) as never);

        await service.speakWith(plugin, { text: 'Das war Simon & Garfunkel, von 1968.' });

        expect(asked[0]?.text).toBe('Das war Simon & Garfunkel, von 1968.');
        expect(asked[0]?.language).toBe('de');
        expect(lexicon.active).toHaveBeenCalledWith(['operator']);
    });

    it('sends no language on an English station', async () => {
        const { service, plugin, asked } = harness();

        await service.speakWith(plugin, { text: 'Good evening.' });

        expect(asked[0]).not.toHaveProperty('language');
    });

    it('warns once, and still speaks, when the engine lists languages and the station language is not one', async () => {
        const { service, plugin, asked, config, logger } = harness();
        vi.mocked(config.get).mockImplementation(((key: string, fallback: string) => (key === 'stream.language' ? 'nl' : fallback)) as never);
        const listLanguages = vi.fn(async () => ['en', 'de']);
        Object.assign(plugin, { listsLanguages: true });
        Object.assign(plugin.instance, { listLanguages });

        await service.speakWith(plugin, { text: 'Goedenavond.' });
        await service.speakWith(plugin, { text: 'Nog een keer.' });

        expect(asked.map(request => request.language)).toEqual(['nl', 'nl']);
        expect(logger.warn).toHaveBeenCalledTimes(1);
        expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('does not list it'), expect.objectContaining({ language: 'nl' }));
        expect(listLanguages).toHaveBeenCalledTimes(1);
    });

    it('says nothing when the engine speaks the language through its primary tag', async () => {
        const { service, plugin, config, logger } = harness();
        vi.mocked(config.get).mockImplementation(((key: string, fallback: string) => (key === 'stream.language' ? 'pt-br' : fallback)) as never);
        Object.assign(plugin, { listsLanguages: true });
        Object.assign(plugin.instance, { listLanguages: vi.fn(async () => ['pt']) });

        await service.speakWith(plugin, { text: 'Boa noite.' });

        expect(logger.warn).not.toHaveBeenCalled();
    });

    it('reads the lexicon on every render, so an edit is heard on the next break', async () => {
        const { service, plugin, lexicon } = harness([{ written: 'Sade', spoken: 'Shar-day' }]);

        await service.speakWith(plugin, { text: 'Here is Sade.' });
        await service.speakWith(plugin, { text: 'Here is Sade again.' });

        expect(lexicon.active).toHaveBeenCalledTimes(2);
    });
});

// The property that makes a performance cue safe to write into a script at all: the RENDER path
// decides whether one survives, not the writer. A break written while Chatterbox was the speaker and
// rendered after the operator switched to Kokoro has to lose its cue, because written and rendered
// are different moments and only one of them knows which engine is about to be handed the words.
describe('SpeechService.speakWith: performance cues', () => {
    it('takes a cue out for an engine that does not claim it', async () => {
        const { service, plugin, asked } = harness([], []);

        await service.speakWith(plugin, { text: 'That was Nick Drake. [laugh] No idea what follows.' });

        expect(asked[0]?.text).toBe('That was Nick Drake. No idea what follows.');
    });

    it('takes a cue out for an engine that does not implement the method at all', async () => {
        // Absent means none, which is what lets every existing speech plugin stay untouched.
        const { service, plugin, asked } = harness();

        await service.speakWith(plugin, { text: 'That was Nick Drake. [laugh] No idea what follows.' });

        expect(asked[0]?.text).toBe('That was Nick Drake. No idea what follows.');
    });

    it('leaves a cue in for an engine that claims it', async () => {
        const { service, plugin, asked } = harness([], ['laugh']);

        await service.speakWith(plugin, { text: 'That was Nick Drake. [laugh] No idea what follows.' });

        expect(asked[0]?.text).toBe('That was Nick Drake. [laugh] No idea what follows.');
    });

    it('keeps only the cues that engine claimed, not all of them', async () => {
        const { service, plugin, asked } = harness([], ['laugh']);

        await service.speakWith(plugin, { text: '[sigh] Well. [laugh] Anyway.' });

        expect(asked[0]?.text).toBe('Well. [laugh] Anyway.');
    });

    it('records the cue in what it says was spoken, because that is what went out', async () => {
        const { service, plugin } = harness([], ['laugh']);

        const audio = await service.speakWith(plugin, { text: '[laugh] Right then.' });

        expect(audio.spokenText).toBe('[laugh] Right then.');
    });

    it('does not let a plugin that throws cost the render', async () => {
        // A cue is a flourish. An engine that could not be asked whether it does them should cost a
        // plainer break rather than the break.
        const { service, plugin, asked } = harness([], []);
        (plugin.instance as { listCues: unknown }).listCues = vi.fn(async () => {
            throw new Error('connection refused');
        });

        await service.speakWith(plugin, { text: '[laugh] Still fine.' });

        expect(asked[0]?.text).toBe('Still fine.');
    });
});

describe('SpeechService.speakAs', () => {
    it('transposes a preview too, so it is what the station would actually say', async () => {
        const { service, plugin, asked } = harness();
        const samples = { writeStreamAs: vi.fn(async () => {}) } as unknown as VoiceSampleStore;

        await service.speakAs(plugin, 'sample-key', samples, { text: 'Live on FM, 24/7.' });

        expect(asked[0]?.text).toBe('Live on F M, twenty-four seven.');
    });

    it("says a caller's own entry in place of the station's for the same word", async () => {
        const { service, plugin, asked } = harness([{ written: 'Sade', spoken: 'Sayd' }]);
        const samples = { writeStreamAs: vi.fn(async () => {}) } as unknown as VoiceSampleStore;

        await service.speakAs(plugin, 'sample-key', samples, { text: 'Sade' }, {}, [{ written: 'sade', spoken: 'Shar-day' }]);

        expect(asked[0]?.text).toBe('Shar-day');
    });

    it("holds a caller's entry out of the later passes, as the station's own are", async () => {
        // The reason the sample route exists rather than previewing the spoken form as text: a
        // stressed syllable in capitals would otherwise be read as an initialism.
        const { service, plugin, asked } = harness();
        const samples = { writeStreamAs: vi.fn(async () => {}) } as unknown as VoiceSampleStore;

        await service.speakAs(plugin, 'sample-key', samples, { text: 'Unger' }, {}, [{ written: 'Unger', spoken: 'UN-guhr' }]);

        expect(asked[0]?.text).toBe('UN-guhr');
    });

    it('keeps an audition out of the breaker when asked to, and every other speak in it', async () => {
        const { service, plugin } = harness();
        const samples = { writeStreamAs: vi.fn(async () => {}) } as unknown as VoiceSampleStore;
        const invoke = (service as unknown as { pluginInvoker: { invoke: ReturnType<typeof vi.fn> } }).pluginInvoker.invoke;
        const gate = (service as unknown as { gate: { hold: ReturnType<typeof vi.fn> } }).gate.hold;

        await service.speakAs(plugin, 'audition-key', samples, { text: 'Hello.' }, { priority: 'preview', unaccounted: true });
        await service.speakAs(plugin, 'sample-key', samples, { text: 'Hello.' });
        await service.speakWith(plugin, { text: 'Hello.' });

        const speaks = invoke.mock.calls.filter(call => call[1] === 'speech.speak').map(call => call[3]?.unaccounted);
        expect(speaks).toEqual([true, undefined, undefined]);
        // The flag is the invoker's, not the queue's.
        expect(gate.mock.calls[0]![1]).not.toHaveProperty('unaccounted');
    });
});

// A delivery is the cue rule one field over: the RENDER path decides whether it survives, because
// only this moment knows which engine is about to be handed the line. What these pin is the safe
// direction, which is that an engine never sees a delivery it did not claim.
describe('SpeechService.speakWith: deliveries', () => {
    it('drops a delivery for an engine that does not implement the method at all', async () => {
        // Kokoro today, and every speech plugin written before deliveries existed.
        const { service, plugin, asked } = harness();

        await service.speakWith(plugin, { text: 'Something is out there.', delivery: 'hushed' });

        expect(asked[0]).not.toHaveProperty('delivery');
        expect(asked[0]?.text).toBe('Something is out there.');
    });

    it('drops a delivery the engine does not claim, and keeps one it does', async () => {
        const { service, plugin, asked } = harness([], undefined, ['hushed']);

        await service.speakWith(plugin, { text: 'Go.', delivery: 'frantic' });
        await service.speakWith(plugin, { text: 'Quiet now.', delivery: 'hushed' });

        expect(asked[0]).not.toHaveProperty('delivery');
        expect(asked[1]?.delivery).toBe('hushed');
    });

    it('does not ask the engine anything for an ordinary line', async () => {
        // Nearly every line carries no delivery, and asking would be a round trip per break for nothing.
        const { service, plugin, listDeliveries } = harness([], undefined, ['hushed', 'frantic']);

        await service.speakWith(plugin, { text: 'That was Nick Drake.' });

        expect(listDeliveries).not.toHaveBeenCalled();
    });

    it('costs an ordinary reading rather than the render when the engine cannot be asked', async () => {
        const { service, plugin, asked } = harness([], undefined, 'throws');

        await service.speakWith(plugin, { text: 'Go.', delivery: 'frantic' });

        expect(asked[0]).not.toHaveProperty('delivery');
    });

    it('keeps the voice and the transposition alongside a delivery', async () => {
        const { service, plugin, asked } = harness([], undefined, ['frantic']);

        await service.speakWith(plugin, { text: 'The news at 9:00.', voice: 'newsreader', delivery: 'frantic' });

        expect(asked[0]).toEqual({ text: "The news at nine o'clock.", voice: 'newsreader', delivery: 'frantic' });
    });
});

// The number a caller CHUNKS against, so the default matters more than it looks: it is applied to
// every engine that has never heard of `listLimits`, which is both bundled speech plugins today.
describe('SpeechService.maxCharactersOf', () => {
    it('takes the ceiling the engine declares', async () => {
        const { service, plugin } = harness([], undefined, undefined, { maxCharacters: 4_000 });

        expect(await service.maxCharactersOf(plugin)).toBe(4_000);
    });

    it('falls back to the default for an engine that does not implement the method', async () => {
        // Not "no limit": assuming none where there is one is a request the engine REFUSES, which
        // arrives as an upstream failure and quarantines a healthy plugin after three of them.
        const { service, plugin } = harness();

        expect(await service.maxCharactersOf(plugin)).toBe(DEFAULT_SPEECH_MAX_CHARACTERS);
    });

    it('falls back when the engine implements the method and declares no ceiling', async () => {
        const { service, plugin } = harness([], undefined, undefined, {});

        expect(await service.maxCharactersOf(plugin)).toBe(DEFAULT_SPEECH_MAX_CHARACTERS);
    });

    it('falls back rather than throwing when the engine cannot be asked', async () => {
        // A cue that could not be asked about costs a plainer break; a ceiling that could not be
        // asked about must cost a smaller chunk rather than the render.
        const { service, plugin, logger } = harness([], undefined, undefined, 'throws');

        expect(await service.maxCharactersOf(plugin)).toBe(DEFAULT_SPEECH_MAX_CHARACTERS);
        expect(logger.debug).toHaveBeenCalled();
    });

    it('refuses a nonsense ceiling rather than packing nothing', async () => {
        for (const maxCharacters of [0, -100, 12.5]) {
            const { service, plugin } = harness([], undefined, undefined, { maxCharacters });
            expect(await service.maxCharactersOf(plugin)).toBe(DEFAULT_SPEECH_MAX_CHARACTERS);
        }
    });

    it('answers the default for a station with nothing to speak with', async () => {
        // The caller is chunking for whatever gets installed later, so there is no sensible "no
        // answer" here: a reading packed into one enormous call would fail on every engine.
        const { service } = harness();

        expect(await service.maxCharacters()).toBe(DEFAULT_SPEECH_MAX_CHARACTERS);
    });
});

describe('SpeechService, counting what was spoken', () => {
    const drained = (metrics: MetricsRecorder) => Object.fromEntries(metrics.drain().map(b => [`${b.name} ${b.labelsKey}`, b.aggregate.sum]));
    /** The money and the characters, without the clock. */
    const counted = (metrics: MetricsRecorder) =>
        Object.fromEntries(Object.entries(drained(metrics)).filter(([key]) => !key.startsWith(METRICS.speechMs)));

    it('counts the characters the engine was handed, after the respellings, by engine', async () => {
        const { service, plugin, metrics } = harness();

        await service.speakWith(plugin, { text: 'Simon & Garfunkel.' });

        expect(counted(metrics)).toEqual({ [`${METRICS.speechCharacters} {"plugin":"deadair.kokoro"}`]: 'Simon and Garfunkel.'.length });
    });

    it('prices them at the engine’s own price per million characters', async () => {
        const { service, plugin, metrics, config } = harness();
        vi.mocked(config.get).mockImplementation(((key: string, fallback: string) =>
            key === USAGE_PRICE_KEYS.speech ? JSON.stringify([{ engine: 'deadair.kokoro', characters: '200' }]) : fallback) as never);

        await service.speakWith(plugin, { text: 'Fifty characters exactly, counted out one by one..' });

        expect(drained(metrics)[`${METRICS.speechCost} {"plugin":"deadair.kokoro"}`]).toBeCloseTo(0.01);
    });

    it('counts nothing for a request the engine refused', async () => {
        const { service, plugin, metrics, speak } = harness();
        speak.mockRejectedValueOnce(new Error('quota exceeded'));

        await expect(service.speakWith(plugin, { text: 'Hello.' })).rejects.toThrow('quota exceeded');

        expect(counted(metrics)).toEqual({});
    });

    const timings = (metrics: MetricsRecorder) => metrics.drain().filter(bucket => bucket.name === METRICS.speechMs);

    it('times a speak until its audio is stored, not until the engine accepts it', async () => {
        vi.useFakeTimers();
        try {
            const { service, plugin, metrics, store } = harness();
            vi.mocked(store.writeStream).mockImplementationOnce(async () => {
                vi.advanceTimersByTime(4000);
                return 'checksum';
            });

            await service.speakWith(plugin, { text: 'Hello.' });

            const [timing] = timings(metrics);
            expect(timing?.labelsKey).toBe('{"outcome":"ok","plugin":"deadair.kokoro"}');
            expect(timing?.aggregate.sum).toBe(4000);
        } finally {
            vi.useRealTimers();
        }
    });

    it('counts a refused speak and a store that failed part way as failures, by engine', async () => {
        const { service, plugin, metrics, speak, store } = harness();
        speak.mockRejectedValueOnce(new Error('quota exceeded'));
        await expect(service.speakWith(plugin, { text: 'Hello.' })).rejects.toThrow('quota exceeded');
        vi.mocked(store.writeStream).mockRejectedValueOnce(new Error('disk full'));
        await expect(service.speakWith(plugin, { text: 'Hello.' })).rejects.toThrow('disk full');

        const [timing] = timings(metrics);
        expect(timing?.labelsKey).toBe('{"outcome":"failed","plugin":"deadair.kokoro"}');
        expect(timing?.aggregate.count).toBe(2);
    });
});

describe('SpeechService making a voice', () => {
    it('keeps the engine voice of an audition on the request the engine is handed', async () => {
        const { service, plugin, asked } = harness();

        await service.speakWith(plugin, { text: 'Testing.', engineVoice: { engine: 'kokoro', voice: 'af_bella(2)+af_sky(1)' } });

        expect(asked[0]?.engineVoice).toEqual({ engine: 'kokoro', voice: 'af_bella(2)+af_sky(1)' });
    });

    it('asks the plugin unaccounted, so a refused file cannot quarantine the station voice', async () => {
        const { service, plugin } = harness();
        const makeVoice = vi.fn(async () => ({ voice: { voice: 'narrator_03' } }));
        Object.assign(plugin.instance, { makeVoice, listVoiceMaking: vi.fn(async () => []) });
        const invoke = (service as unknown as { pluginInvoker: { invoke: ReturnType<typeof vi.fn> } }).pluginInvoker.invoke;

        await expect(service.makeVoice(plugin, { name: 'narrator_03', blend: [{ voice: 'a', weight: 1 }] })).resolves.toEqual({
            voice: { voice: 'narrator_03' },
        });
        await service.voiceMaking(plugin);

        expect(invoke.mock.calls.map(call => [call[1], call[3]?.unaccounted])).toEqual([
            ['speech.makeVoice', true],
            ['speech.listVoiceMaking', true],
        ]);
    });

    it('answers nothing it can make when the server cannot be asked, rather than failing the page', async () => {
        const { service, plugin } = harness();
        Object.assign(plugin.instance, {
            listVoiceMaking: vi.fn(async () => {
                throw new Error('unreachable');
            }),
        });

        await expect(service.voiceMaking(plugin)).resolves.toEqual([]);
    });
});
