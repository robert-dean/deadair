// The model binding, tested against a stub model. Everything that matters here is a way of NOT
// producing words: turned off, no plugin, a ramble, an empty answer, a thrown error. Each one has
// to end as this writer declining, because the registry then falls through to the station's own
// phrasings — and a slow model must cost a better sentence, never a silent station.

import { describe, expect, it, vi } from 'vitest';

import type { AppConfig } from '@maroonedsoftware/appconfig';
import type { Logger } from '@maroonedsoftware/logger';
import type { LlmService } from '../../../src/modules/llm/llm.service.js';
import {
    breakGeneration,
    BUDGET_MS,
    DEFAULT_BREAK_REASONING,
    MAX_OUTPUT_TOKENS,
    MODEL_WRITER,
    MODEL_WRITER_KEYS,
    ModelTalkBreakWriter,
} from '../../../src/modules/director/model.talk.break.writer.js';
import { TALK_BREAK_KIND } from '../../../src/modules/director/talk.break.writer.js';
import { SaidLog } from '../../../src/modules/director/almanac.source.js';
import { DEFAULT_MAX_WORDS } from '../../../src/modules/director/break.prompt.js';
import { patienceFor, WAIT } from '../../../src/modules/director/break.writer.js';
import type { SpokenWeather } from '../../../src/modules/weather/weather.words.js';
import { WEATHER_KEYS } from '../../../src/modules/weather/weather.keys.js';

const previous = { title: 'Solid Air', artist: 'John Martyn' };
const next = { title: 'Pink Moon', artist: 'Nick Drake' };

interface Options {
    /** Settings, over a default that has the model turned ON so most cases are about the model. */
    values?: Record<string, unknown>;
    /** What the model answers, or a thrower. */
    answer?: string | (() => never);
    usage?: Record<string, number>;
    finishReason?: 'stop' | 'length';
    canGenerate?: boolean;
}

function build(options: Options = {}) {
    const values: Record<string, unknown> = { [MODEL_WRITER_KEYS.enabled]: true, ...options.values };

    // The model is ECHOED from the request rather than fixed, which is what the real service does:
    // `LlmConversation.model` is the host's resolution of what was asked for, and a request naming
    // nothing resolves to whatever the plugin marked default. A double that answered a constant
    // would pass whether or not the writer forwarded the operator's setting at all.
    const converse = vi.fn(async (request: { model?: string }) => {
        if (typeof options.answer === 'function') options.answer();
        return {
            text: options.answer ?? 'That was Solid Air. Coming up, Pink Moon.',
            toolCalls: [],
            model: request.model === undefined || request.model.length === 0 ? 'a-plugin-default' : request.model,
            finishReason: options.finishReason ?? ('stop' as const),
            ...(options.usage === undefined ? {} : { usage: options.usage }),
        };
    });

    const llm = {
        canGenerate: () => options.canGenerate ?? true,
        explainGenerator: () => 'no active plugin can produce words',
        converse,
    } as unknown as LlmService;

    const config = { get: (key: string, fallback: unknown) => (key in values ? values[key] : fallback) } as unknown as AppConfig;
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as unknown as Logger;

    // The log a link spends an entry into. A real one rather than a double: it is a set and a date,
    // and what the tests about the date care about is what ends up in it.
    const said = new SaidLog();

    return { writer: new ModelTalkBreakWriter(llm, said, config, logger), converse, logger, said };
}

describe('ModelTalkBreakWriter', () => {
    it('is the model binding for a talk break', () => {
        const { writer } = build();

        expect(writer.kind).toBe(TALK_BREAK_KIND);
        expect(writer.name).toBe(MODEL_WRITER);
    });

    it('writes what the model said', async () => {
        const { writer } = build();

        const written = await writer.write({ kind: TALK_BREAK_KIND, previous, next });

        expect(written?.script).toBe('That was Solid Air. Coming up, Pink Moon.');
    });

    it('names the break itself rather than paying a model to', async () => {
        // A label is for the console and the mount. No listener hears one.
        const { writer } = build();

        const written = await writer.write({ kind: TALK_BREAK_KIND, previous, next });

        expect(written?.label).toBe('Talk break: Solid Air into Pink Moon');
    });

    describe('declines without asking the model at all', () => {
        it('when the operator has not turned it on', async () => {
            const { writer, converse } = build({ values: { [MODEL_WRITER_KEYS.enabled]: false } });

            await expect(writer.write({ kind: TALK_BREAK_KIND, previous, next })).resolves.toBeUndefined();
            expect(converse).not.toHaveBeenCalled();
        });

        it('when the setting holds the STRING a settings row stores, which is what production reads', async () => {
            // The case above passes whether or not the coercion is there, because it hands over a
            // real boolean. `deadair.settings` stores text, and `'false'` is truthy — so this is the
            // reading that was actually broken: the writer ran on every break with the switch off.
            const { writer, converse } = build({ values: { [MODEL_WRITER_KEYS.enabled]: 'false' } });

            await expect(writer.write({ kind: TALK_BREAK_KIND, previous, next })).resolves.toBeUndefined();
            expect(converse).not.toHaveBeenCalled();
        });

        it('when no plugin can produce words, which is every fresh install', async () => {
            const { writer, converse, logger } = build({ canGenerate: false });

            await expect(writer.write({ kind: TALK_BREAK_KIND, previous, next })).resolves.toBeUndefined();
            expect(converse).not.toHaveBeenCalled();
            // Debug, not warn: a station with no model would otherwise say so every fourth record.
            expect(logger.warn).not.toHaveBeenCalled();
        });
    });

    // The one number that lives in two places: what the prompt asks for and what the guard refuses
    // at. This binding builds both from one `maxWordsFor` call over one settings object, and these
    // cases are what stops them drifting apart — a character asked for seventy words and judged at
    // forty has every break declined for doing as it was told, with the floor writing the lot.
    describe('a persona given room', () => {
        const shockJock = {
            id: 'p1',
            key: 'shockjock',
            kind: 'host' as const,
            kinds: ['host' as const],
            label: 'The shock jock',
            style: 'a shock jock',
            latitude: 'loose' as const,
            defaultHost: true,
        };
        // Sixty words, naming a record, in nobody's particular dialect: past the station's ceiling
        // and inside the rung's, and nothing else in the guard has an opinion about it.
        const long = ['Solid', 'Air', ...Array.from({ length: 58 }, () => 'word')].join(' ');

        it('refuses it at the station’s ceiling for a character with no room', async () => {
            const { writer } = build({ answer: long });

            await expect(writer.write({ kind: TALK_BREAK_KIND, previous, next })).resolves.toBeUndefined();
        });

        it('keeps it for a character that was given some', async () => {
            const { writer } = build({ answer: long });

            const written = await writer.write({ kind: TALK_BREAK_KIND, previous, next, persona: shockJock });

            expect(written?.script).toBe(long);
        });

        it('asked the model for that length rather than judging it against one it never heard', async () => {
            const { writer, converse } = build({ answer: long });

            await writer.write({ kind: TALK_BREAK_KIND, previous, next, persona: shockJock });

            expect(converse).toHaveBeenCalledWith(
                expect.objectContaining({
                    messages: expect.arrayContaining([
                        expect.objectContaining({
                            role: 'system',
                            content: expect.stringContaining('under 70 words'),
                        }),
                    ]),
                }),
                expect.anything(),
            );
        });
    });

    // A cut is an EDIT the station made to something a listener then heard, and one that exists only
    // in a log line is one nobody will ever count. `raw` answers this too, but only while
    // `llm.captureWrites` is on, which is an evening of prompt tuning rather than the ordinary state.
    describe('an answer it cut rather than refused', () => {
        const padded = [
            'That was Solid Air, from John Martyn.',
            `Sentence two ${Array.from({ length: 17 }, () => 'word').join(' ')} here.`,
            `Sentence three ${Array.from({ length: 17 }, () => 'word').join(' ')} here.`,
        ].join(' ');

        it('airs the whole sentences that fit', async () => {
            const { writer } = build({ answer: padded });

            const written = await writer.write({ kind: TALK_BREAK_KIND, previous, next });

            expect(written?.script).toBe(padded.split(' Sentence three')[0]);
        });

        it('says on the row what it took off, so a trim can be counted rather than found', async () => {
            const { writer } = build({ answer: padded });

            await writer.write({ kind: TALK_BREAK_KIND, previous, next });

            expect(writer.detailOfLastWrite()?.reason).toMatch(/past the word ceiling/i);
        });

        it('says nothing at all about an answer that needed no cutting', async () => {
            const { writer } = build();

            await writer.write({ kind: TALK_BREAK_KIND, previous, next });

            expect(writer.detailOfLastWrite()?.reason).toBeUndefined();
        });
    });

    describe('declines rather than airing what came back', () => {
        it('when the model rambled past the ceiling', async () => {
            const { writer } = build({ answer: Array.from({ length: 80 }, () => 'word').join(' ') });

            await expect(writer.write({ kind: TALK_BREAK_KIND, previous, next })).resolves.toBeUndefined();
        });

        it('when the model said nothing at all', async () => {
            const { writer } = build({ answer: '   ' });

            await expect(writer.write({ kind: TALK_BREAK_KIND, previous, next })).resolves.toBeUndefined();
        });

        it('and says so plainly when a reasoning model spent the whole ceiling thinking', async () => {
            // Measured, not imagined: at 160 tokens gpt-oss at low effort returned `outputTokens:
            // 160` and an answer of "". Every break went to the floor, which from the row looks
            // exactly like a model nobody turned on. The two need different fixes — a number to
            // raise versus a prompt to tighten — so the log has to tell them apart.
            const { writer, logger } = build({ answer: '', finishReason: 'length', usage: { outputTokens: MAX_OUTPUT_TOKENS } });

            await expect(writer.write({ kind: TALK_BREAK_KIND, previous, next })).resolves.toBeUndefined();

            expect(vi.mocked(logger.info).mock.calls[0]?.[0]).toContain('thinking');
        });

        it('sends the effort and the room the operator set, as the strings a setting arrives as', async () => {
            // A setting is a string, so the number arrives as "2400" and has to be parsed. The
            // effort is what gemma4 needed: at `low` it ran out of room thinking about a link.
            const { writer, converse } = build({ values: { [MODEL_WRITER_KEYS.reasoning]: 'none', [MODEL_WRITER_KEYS.maxTokens]: '2400' } });

            await writer.write({ kind: TALK_BREAK_KIND, previous, next });

            expect(converse.mock.calls[0]?.[0]).toMatchObject({ reasoningEffort: 'none', maxOutputTokens: 2400 });
        });

        it('keeps what every break asked for before these were settings, when nothing is set', async () => {
            const { writer, converse } = build();

            await writer.write({ kind: TALK_BREAK_KIND, previous, next });

            expect(converse.mock.calls[0]?.[0]).toMatchObject({ reasoningEffort: 'low', maxOutputTokens: MAX_OUTPUT_TOKENS });
        });

        it('falls back to the defaults on a value nobody could have meant', () => {
            const config = (values: Record<string, unknown>) =>
                ({ get: (key: string, fallback: unknown) => (key in values ? values[key] : fallback) }) as unknown as AppConfig;

            expect(breakGeneration(config({ [MODEL_WRITER_KEYS.reasoning]: 'loads', [MODEL_WRITER_KEYS.maxTokens]: '0' }))).toEqual({
                reasoningEffort: DEFAULT_BREAK_REASONING,
                maxOutputTokens: MAX_OUTPUT_TOKENS,
            });
            expect(breakGeneration(config({ [MODEL_WRITER_KEYS.maxTokens]: 'lots' })).maxOutputTokens).toBe(MAX_OUTPUT_TOKENS);
            expect(breakGeneration(config({ [MODEL_WRITER_KEYS.reasoning]: ' high ' })).reasoningEffort).toBe('high');
        });

        it('leaves a reasoning model room to think AND speak', async () => {
            // The bound this is really about. Forty words is about sixty tokens; the rest is
            // headroom for the thinking that happens first. A ceiling that only fits the answer is
            // a model that is on and permanently silent.
            expect(MAX_OUTPUT_TOKENS).toBeGreaterThan(DEFAULT_MAX_WORDS * 4);
        });
    });

    it('lets a thrown error out, for the registry to turn into a reason', async () => {
        // Deliberately NOT caught here. The registry flattens every way of failing into one
        // fall-through, so catching it here would be a second place that has to be right.
        const { writer } = build({
            answer: () => {
                throw new Error('the model went away');
            },
        });

        await expect(writer.write({ kind: TALK_BREAK_KIND, previous, next })).rejects.toThrow('the model went away');
    });

    it('asks with the bounds a break is worth and no tools', async () => {
        const { writer, converse } = build();

        await writer.write({ kind: TALK_BREAK_KIND, previous, next });

        expect(converse).toHaveBeenCalledWith(
            expect.objectContaining({ reasoningEffort: 'low', maxOutputTokens: expect.any(Number) }),
            // The wait is DERIVED from when the break is due rather than a constant — see
            // `patienceFor`. This one said nothing about when it airs, so it gets the default.
            expect.objectContaining({ tools: false, budgetMs: BUDGET_MS, maxWaitMs: WAIT.defaultMs }),
        );
    });

    // The whole point of deriving it. A break with its slot minutes away can afford to queue behind
    // a production beat; one whose lead is twenty seconds cannot, and would miss its moment rather
    // than merely be late.
    it('queues longer for a break with room and barely at all for one nearly due', async () => {
        const roomy = build();
        await roomy.writer.write({ kind: TALK_BREAK_KIND, previous, next, airsAt: Date.now() + 10 * 60_000 });

        const urgent = build();
        await urgent.writer.write({ kind: TALK_BREAK_KIND, previous, next, airsAt: Date.now() + 20_000 });

        // Asserted through `toHaveBeenCalledWith` rather than by indexing the calls, because the
        // stub takes no declared parameters and TypeScript types its call tuple as empty.
        expect(roomy.converse).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ maxWaitMs: WAIT.maxMs }));

        // An interrupt's whole lead is twenty seconds. Waiting ten of them for a model busy with a
        // twenty-five second beat leaves nothing to be written and spoken in.
        const urgentWait = patienceFor(Date.now() + 20_000);
        expect(urgentWait).toBeLessThan(10_000);
        expect(urgent.converse).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ maxWaitMs: expect.any(Number) }));
    });

    // The default is what every break on air relies on: `LlmGate` reads an absent priority as
    // `station`, so a writer that invented one would be claiming a rank nobody gave it.
    it('claims no priority for a break that is going on air, and passes one that was given', async () => {
        const air = build();
        await air.writer.write({ kind: TALK_BREAK_KIND, previous, next });
        expect(air.converse).toHaveBeenCalledWith(expect.anything(), expect.not.objectContaining({ priority: expect.anything() }));

        const rehearsal = build();
        await rehearsal.writer.write({ kind: TALK_BREAK_KIND, previous, next, priority: 'preview' });
        expect(rehearsal.converse).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ priority: 'preview' }));
    });

    it('sends the model an operator asked for, and the plugin default otherwise', async () => {
        const named = build({ values: { [MODEL_WRITER_KEYS.model]: 'gpt-oss-radio' } });
        await named.writer.write({ kind: TALK_BREAK_KIND, previous });
        expect(named.converse).toHaveBeenCalledWith(expect.objectContaining({ model: 'gpt-oss-radio' }), expect.anything());

        const unnamed = build();
        await unnamed.writer.write({ kind: TALK_BREAK_KIND, previous });
        expect(unnamed.converse).toHaveBeenCalledWith(expect.not.objectContaining({ model: expect.anything() }), expect.anything());
    });

    it('hands over every model on the list, in the order the operator put them', async () => {
        const listed = build({ values: { [MODEL_WRITER_KEYS.model]: '[{"model":"local:qwen"},{"model":"cloud:sonnet"}]' } });
        await listed.writer.write({ kind: TALK_BREAK_KIND, previous });

        expect(listed.converse).toHaveBeenCalledWith(
            expect.objectContaining({ model: 'local:qwen' }),
            expect.objectContaining({ models: ['local:qwen', 'cloud:sonnet'] }),
        );
    });

    describe('the forward claim', () => {
        it('claims the next record when it was given one', async () => {
            // Told what plays next means allowed to name it, so assume it did: over-stamping costs a
            // break the order drifted under, and under-stamping airs a promise nobody checked.
            const { writer } = build();

            const written = await writer.write({ kind: TALK_BREAK_KIND, previous, next });

            expect(written?.claimsNext).toBe(true);
        });

        it('claims nothing when it was given nothing to claim', async () => {
            const { writer } = build();

            const written = await writer.write({ kind: TALK_BREAK_KIND, previous });

            expect(written?.claimsNext).toBe(false);
        });
    });

    describe('what it leaves for the record', () => {
        it('keeps the model and what it cost', async () => {
            const { writer } = build({ values: { [MODEL_WRITER_KEYS.model]: 'gpt-oss-radio' }, usage: { outputTokens: 31 } });

            await writer.write({ kind: TALK_BREAK_KIND, previous, next });

            expect(writer.detailOfLastWrite()).toMatchObject({ model: 'gpt-oss-radio', usage: { outputTokens: 31 } });
        });

        it('records the model the host resolved when the operator pinned none', async () => {
            // The case that made this worth changing. This used to record the SETTING, which is
            // empty on a station that never pinned one — so the row said "the plugin default" and a
            // week of `script_history` could not answer which model wrote anything.
            const { writer } = build();

            await writer.write({ kind: TALK_BREAK_KIND, previous, next });

            expect(writer.detailOfLastWrite()?.model).toBe('a-plugin-default');
        });

        it('keeps them even when the answer was unusable', async () => {
            // The case the numbers are most wanted for: a model that spent forty seconds producing
            // nothing looks, from the segment row alone, exactly like one that was never asked.
            const { writer } = build({ answer: '   ', usage: { outputTokens: 400 } });

            await writer.write({ kind: TALK_BREAK_KIND, previous, next });

            expect(writer.detailOfLastWrite()).toMatchObject({ usage: { outputTokens: 400 } });
        });

        it('keeps the prompt and the raw answer only when the operator asked', async () => {
            const off = build();
            await off.writer.write({ kind: TALK_BREAK_KIND, previous });
            expect(off.writer.detailOfLastWrite()?.prompt).toBeUndefined();
            expect(off.writer.detailOfLastWrite()?.raw).toBeUndefined();

            const on = build({ values: { 'llm.captureWrites': true }, answer: '"That was Solid Air."' });
            await on.writer.write({ kind: TALK_BREAK_KIND, previous });
            expect(on.writer.detailOfLastWrite()?.prompt).toBeDefined();
            // The RAW answer, before the station unwrapped it: what tuning a prompt needs to see.
            expect(on.writer.detailOfLastWrite()?.raw).toBe('"That was Solid Air."');
        });

        it('keeps the answer it refused, beside why, whether or not the operator asked for the raw one', async () => {
            // An audition reads declines, and "it named neither record" is only half of one without
            // the words. Captured with the switch OFF, which is the ordinary state.
            const refused = 'Tonight the groove lands. Friend, a cue rises.';
            const { writer } = build({ answer: refused });

            expect(await writer.write({ kind: TALK_BREAK_KIND, previous, next })).toBeUndefined();

            expect(writer.detailOfLastWrite()?.refused).toBe(refused);
            expect(writer.detailOfLastWrite()?.reason).toBeDefined();
            expect(writer.detailOfLastWrite()?.raw).toBeUndefined();
        });

        it('keeps nothing as refused when the answer aired', async () => {
            const { writer } = build();

            await writer.write({ kind: TALK_BREAK_KIND, previous });

            expect(writer.detailOfLastWrite()?.refused).toBeUndefined();
        });

        it('forgets the last write before starting the next one', async () => {
            const { writer } = build({ values: { [MODEL_WRITER_KEYS.enabled]: false } });

            await writer.write({ kind: TALK_BREAK_KIND, previous });

            expect(writer.detailOfLastWrite()).toBeUndefined();
        });
    });
});

// The clock reached the model writer later than the template one, and only because running the
// station showed the feature was inert: `llm.breakWriter` is on, the model wins the registry, and a
// top-of-the-hour break was coming out with no time in it and no claim on it.
describe('ModelTalkBreakWriter and the time', () => {
    const clock = { words: 'just after nine', validFrom: 1_000, validUntil: 500_000 };

    it('claims the window when the answer carries the words it was given', async () => {
        const { writer } = build({ answer: "It's just after nine, and that was Solid Air." });

        const written = await writer.write({ kind: TALK_BREAK_KIND, previous, next, clock });

        expect(written?.claimsTime).toEqual({ from: 1_000, until: 500_000 });
    });

    it('claims nothing when the model said the time its own way', async () => {
        // The opposite posture to `claimsNext`, which assumes. An invented phrasing has a lifetime
        // this station cannot know, so there is no window it can honestly promise.
        const { writer } = build({ answer: "It's a couple of minutes past nine, and that was Solid Air." });

        const written = await writer.write({ kind: TALK_BREAK_KIND, previous, next, clock });

        expect(written?.script).toContain('past nine');
        expect(written?.claimsTime).toBeUndefined();
    });

    it('claims the window even when the model capitalised the phrase', async () => {
        // Found on air, not in a test. Every timed break the model wrote went out unguarded because
        // it began a sentence with "Coming up to three" and the check was case-sensitive.
        const { writer } = build({ answer: 'Coming up to three, and here is Pink Moon.' });

        const written = await writer.write({
            kind: TALK_BREAK_KIND,
            previous,
            next,
            clock: { words: 'coming up to three', validFrom: 1_000, validUntil: 500_000 },
        });

        expect(written?.claimsTime).toEqual({ from: 1_000, until: 500_000 });
    });

    it('claims nothing for a break that was never given a time', async () => {
        const { writer } = build({ answer: 'That was Solid Air, and here comes another.' });

        const written = await writer.write({ kind: TALK_BREAK_KIND, previous, next });

        expect(written?.claimsTime).toBeUndefined();
    });

    it('claims the day when the answer names the day it was told', async () => {
        // Told the day now, so a break that says it is held to it: "Sunday" written at ten to midnight
        // and aired at five past is rewritten rather than aired a day out.
        const { writer } = build({ answer: 'A lovely Sunday afternoon, and that was Solid Air.' });

        const written = await writer.write({
            kind: TALK_BREAK_KIND,
            previous,
            next,
            weekday: { words: 'Sunday', validFrom: 2_000, validUntil: 90_000 },
        });

        expect(written?.claimsTime).toEqual({ from: 2_000, until: 90_000 });
    });

    it('claims nothing when told the day and the answer never said it', async () => {
        const { writer } = build({ answer: 'That was Solid Air, and here comes another.' });

        const written = await writer.write({
            kind: TALK_BREAK_KIND,
            previous,
            next,
            weekday: { words: 'Sunday', validFrom: 2_000, validUntil: 90_000 },
        });

        expect(written?.claimsTime).toBeUndefined();
    });
});

// A reading of the whole break, which the model chooses by opening its answer with a mark. What is
// pinned is the bargain: offered means lifted and returned, not offered means stripped and ignored,
// and either way the words that air never carry the mark.
describe('ModelTalkBreakWriter and a delivery', () => {
    it('lifts a reading it offered off the answer, and returns it beside the words', async () => {
        const { writer, converse } = build({ answer: '[hushed] That was Solid Air. Coming up, Pink Moon.' });

        const written = await writer.write({ kind: TALK_BREAK_KIND, previous, next, deliveries: ['hushed', 'frantic'] });

        expect(written?.script).toBe('That was Solid Air. Coming up, Pink Moon.');
        expect(written?.delivery).toBe('hushed');
        // And the model was told it could.
        const system = (converse.mock.calls[0]?.[0] as unknown as { messages: { role: string; content: string }[] }).messages[0]?.content;
        expect(system).toMatch(/\[hushed\] or \[frantic\]/);
    });

    it('strips a reading it never offered, and returns none', async () => {
        const { writer } = build({ answer: '[frantic] That was Solid Air. Coming up, Pink Moon.' });

        const written = await writer.write({ kind: TALK_BREAK_KIND, previous, next });

        expect(written?.script).toBe('That was Solid Air. Coming up, Pink Moon.');
        expect(written).not.toHaveProperty('delivery');
    });

    it('returns none for an ordinary answer, which is nearly every break', async () => {
        const { writer } = build();

        const written = await writer.write({ kind: TALK_BREAK_KIND, previous, next, deliveries: ['hushed', 'frantic'] });

        expect(written).not.toHaveProperty('delivery');
    });

    it('keeps the answer as it came in the record, mark and all', async () => {
        const { writer } = build({ values: { 'llm.captureWrites': true }, answer: '[hushed] That was Solid Air. Coming up, Pink Moon.' });

        await writer.write({ kind: TALK_BREAK_KIND, previous, next, deliveries: ['hushed'] });

        expect(writer.detailOfLastWrite()?.raw).toBe('[hushed] That was Solid Air. Coming up, Pink Moon.');
    });

    it('does not let the mark spend one of the break’s words', async () => {
        // The lift happens before the ceiling is applied, so a break written exactly to the ceiling
        // is not cut for a mark that was never going to be spoken.
        // Nine words and thirty-one more is the default ceiling of forty exactly, so a mark counted
        // as a word would tip it over and the last sentence would be cut.
        const atTheCeiling = `That was Solid Air, and next is Pink Moon. ${Array.from({ length: 31 }, (_unused, index) => `word${index}`).join(' ')}.`;

        const { writer } = build({ answer: `[frantic] ${atTheCeiling}` });

        const written = await writer.write({ kind: TALK_BREAK_KIND, previous, next, deliveries: ['frantic'] });

        expect(written?.script).toBe(atTheCeiling);
        expect(written?.delivery).toBe('frantic');
    });
});

// The fourth dimension of a claim, arriving at the kind that may IGNORE its substrate.
//
// A weather break stamps `claimsReadingUntil` always, because `WEATHER_SHAPE` exists to make the
// model state the reading. Here the reading is offered, the prompt says most breaks are better
// without it, and the stamp has to follow what the answer actually did — which is `claimsTime`'s
// posture rather than `claimsNext`'s.
describe('ModelTalkBreakWriter and a reading it was offered', () => {
    const weather: SpokenWeather = {
        place: 'Atlanta',
        observedAt: '2026-08-29T09:00:00-04:00',
        units: 'metric',
        current: { condition: 'clear', words: 'clear', temperature: 26 },
    };

    const freshUntil = 1_800_000;

    it('stamps the expiry when the break actually reported the sky', async () => {
        const { writer } = build({ answer: "It's sunny today. Get out there and tan to this one, Pink Moon." });

        const written = await writer.write({ kind: TALK_BREAK_KIND, previous, next, weather, weatherFreshUntil: freshUntil });

        expect(written?.claimsReadingUntil).toBe(freshUntil);
    });

    it('stamps nothing when the break ignored the offer, which is most of them', async () => {
        // The direction that matters. A stamp here would have `brokenClaim` reopen the break — and
        // eventually drop it at hand-over — over a claim about the weather it never made.
        const { writer } = build({ answer: 'That was Solid Air, and this one has been stuck in my head all week. Pink Moon.' });

        const written = await writer.write({ kind: TALK_BREAK_KIND, previous, next, weather, weatherFreshUntil: freshUntil });

        expect(written?.script).toContain('Pink Moon');
        expect(written?.claimsReadingUntil).toBeUndefined();
    });

    it('stamps nothing when no reading was offered at all, which is every station with this off', async () => {
        const { writer } = build({ answer: "It's sunny today. Coming up, Pink Moon." });

        const written = await writer.write({ kind: TALK_BREAK_KIND, previous, next });

        expect(written?.claimsReadingUntil).toBeUndefined();
    });

    it('declines a break that said a figure the station was never given', async () => {
        // `inventedFigure`'s doctrine reaching the music path. The reading says 26 and the model
        // said 31, which sounds exactly like a number the service measured.
        const { writer } = build({ answer: "It's 31 degrees out there. Pink Moon to cool you down." });

        const written = await writer.write({ kind: TALK_BREAK_KIND, previous, next, weather, weatherFreshUntil: freshUntil });

        expect(written).toBeUndefined();
    });

    it('permits the figure it was given', async () => {
        const { writer } = build({ answer: '26 degrees and not a cloud. Pink Moon, and I am not moving.' });

        const written = await writer.write({ kind: TALK_BREAK_KIND, previous, next, weather, weatherFreshUntil: freshUntil });

        expect(written?.script).toContain('26');
        expect(written?.claimsReadingUntil).toBe(freshUntil);
    });

    it('does not read a number in a record it was shown as a temperature', async () => {
        // The record names come out before the figures are read, which is `inventedYearIn`'s own
        // reason one substrate along: a title full of digits is not a claim about the sky.
        const { writer } = build({ answer: 'Here is Summer 68, and it is sunny enough for it.' });

        const written = await writer.write({
            kind: TALK_BREAK_KIND,
            previous,
            next: { title: 'Summer 68', artist: 'Pink Floyd' },
            weather,
            weatherFreshUntil: freshUntil,
        });

        expect(written?.script).toContain('Summer 68');
    });

    it('does not read the chart position it was asked to say as a temperature', async () => {
        // The US countdown on 2026-10-23: asked for "at number 43", every model break was refused
        // for saying 43, and all six aired from the floor.
        const charted = { ...next, chart: { rank: 43, name: 'Top 100', weeksOn: 11 } };
        const { writer } = build({ answer: 'At number 43, eleven weeks in and still climbing, here is Pink Moon by Nick Drake.' });

        const written = await writer.write({ kind: TALK_BREAK_KIND, previous, next: charted, weather, weatherFreshUntil: freshUntil });

        expect(written?.script).toContain('At number 43');
    });

    it('does not read a figure from a fact it was shown as a temperature', async () => {
        // The '80s show on 2026-10-28: refused twice for "24" from the very fact that said it, and the
        // break aired from the floor.
        const told = { ...next, facts: ['The Purple Rain album spent 24 consecutive weeks at number one on the U.S. Billboard 200.'] };
        const { writer } = build({ answer: 'Purple Rain spent 24 weeks at number one. Here is Pink Moon.' });

        const written = await writer.write({ kind: TALK_BREAK_KIND, previous, next: told, weather, weatherFreshUntil: freshUntil });

        expect(written?.script).toContain('24 weeks');
    });

    it('does not read the day of a date in a fact as a temperature', async () => {
        const told = { ...next, facts: ['It was released on July 2, 1984, via Portrait Records.'] };
        const { writer } = build({ answer: 'This came out on July 2, 1984. Here is Pink Moon.' });

        const written = await writer.write({ kind: TALK_BREAK_KIND, previous, next: told, weather, weatherFreshUntil: freshUntil });

        expect(written?.script).toContain('July 2');
    });

    it('still declines an invented reading beside a fact with a figure in it', async () => {
        const told = { ...next, facts: ['It spent 24 weeks at number one.'] };
        const { writer } = build({ answer: "It's 31 degrees out there. 24 weeks at number one, and here is Pink Moon." });

        const written = await writer.write({ kind: TALK_BREAK_KIND, previous, next: told, weather, weatherFreshUntil: freshUntil });

        expect(written).toBeUndefined();
    });

    it('still declines an invented reading beside a chart position', async () => {
        const charted = { ...next, chart: { rank: 43, name: 'Top 100' } };
        const { writer } = build({ answer: "It's 31 degrees out there. At number 43, Pink Moon to cool you down." });

        const written = await writer.write({ kind: TALK_BREAK_KIND, previous, next: charted, weather, weatherFreshUntil: freshUntil });

        expect(written).toBeUndefined();
    });
});

// The same dimension arriving through the other offer, and the same posture for the same reason: a
// link that mentioned an anniversary has claimed the DAY, and a link that ignored the entries has
// claimed nothing. What differs from the weather is how the question is answered — an entry is
// identified by the year the script named, which `AnswerGuard.years` has already held it to, so
// there is no vocabulary to match and nothing to lean toward.
describe('ModelTalkBreakWriter and a date it was offered', () => {
    const day = {
        year: 2026,
        month: 9,
        day: 20,
        date: '09-20',
        from: new Date('2026-09-20T00:00:00Z').getTime(),
        until: new Date('2026-09-21T00:00:00Z').getTime(),
    };

    const entries = [
        { kind: 'birth' as const, year: 1966, text: 'Nuno Bettencourt, Portuguese guitarist' },
        { kind: 'event' as const, year: 2011, text: 'Something else happened.' },
    ];

    const almanac = { day, entries };

    it('claims the day when the break actually mentioned one of the entries', async () => {
        const { writer } = build({ answer: 'Nuno Bettencourt turns sixty today, born in 1966. Here is Pink Moon.' });

        const written = await writer.write({ kind: TALK_BREAK_KIND, previous, next, almanac });

        expect(written?.claimsTime).toEqual({ from: day.from, until: day.until });
    });

    it('claims nothing when the break ignored the offer, which is most of them', async () => {
        // The direction that matters, exactly as it does for the reading: a day stamped on a break
        // that never mentioned the date would have it reopened and eventually dropped.
        const { writer } = build({ answer: 'That was Solid Air, and this one has been stuck in my head all week. Pink Moon.' });

        const written = await writer.write({ kind: TALK_BREAK_KIND, previous, next, almanac });

        expect(written?.claimsTime).toBeUndefined();
    });

    it('spends the entry it used, so the band at twenty past says something else', async () => {
        const { writer, said } = build({ answer: 'Born on this day in 1966, Nuno Bettencourt. Here is Pink Moon.' });

        await writer.write({ kind: TALK_BREAK_KIND, previous, next, almanac });

        expect(said.has(entries[0]!)).toBe(true);
        expect(said.has(entries[1]!)).toBe(false);
    });

    it('spends nothing when it ignored the offer', async () => {
        const { writer, said } = build({ answer: 'That was Solid Air. Pink Moon next.' });

        await writer.write({ kind: TALK_BREAK_KIND, previous, next, almanac });

        expect(said.has(entries[0]!)).toBe(false);
    });

    it('declines a break that said a year the station was never given', async () => {
        const { writer } = build({ answer: 'Nuno Bettencourt was born on this day in 1977. Pink Moon.' });

        expect(await writer.write({ kind: TALK_BREAK_KIND, previous, next, almanac })).toBeUndefined();
    });

    it('keeps the clock inside the day when a break claimed both', async () => {
        // A rough time is minutes wide and sits inside the day it was read in, so the intersection
        // is the clock's whenever there is one.
        const clock = { words: 'just after nine', validFrom: day.from + 1_000, validUntil: day.from + 600_000 };
        const { writer } = build({ answer: 'Just after nine, and Nuno Bettencourt turns sixty today, born in 1966. Pink Moon.' });

        const written = await writer.write({ kind: TALK_BREAK_KIND, previous, next, almanac, clock });

        expect(written?.claimsTime).toEqual({ from: clock.validFrom, until: clock.validUntil });
    });
});

// The scenario the location rule exists for, end to end through the writer: the prompt says where
// the station is, and an answer that calls somewhere else here is refused with a fault the registry
// can put back to the model once.
describe('where the station is', () => {
    const glaswegian = {
        id: 'p1',
        key: 'nightowl',
        kind: 'host' as const,
        kinds: ['host' as const],
        label: 'Night owl',
        style: 'a Glaswegian night owl',
        defaultHost: true,
    } as never;

    it('tells the model the station location and refuses a presenter calling Glasgow here', async () => {
        const { writer, converse } = build({
            values: { [WEATHER_KEYS.location]: 'Atlanta, GA' },
            answer: 'Here in Glasgow tonight, that was Solid Air. Coming up, Pink Moon.',
        });

        await expect(writer.write({ kind: TALK_BREAK_KIND, previous, next, persona: glaswegian })).resolves.toBeUndefined();

        const asked = converse.mock.calls[0]?.[0] as unknown as { messages: { content: string }[] };
        const system = asked.messages[0]?.content ?? '';
        expect(system).toContain('The station broadcasts from Atlanta, GA, and that is the only place you may call here');
        expect(writer.detailOfLastWrite()?.fault).toBe('invented-home');
    });

    it('keeps a presenter saying where the station really is', async () => {
        const { writer } = build({
            values: { [WEATHER_KEYS.location]: 'Atlanta, GA' },
            answer: 'Here in Atlanta tonight, that was Solid Air. Coming up, Pink Moon.',
        });

        const written = await writer.write({ kind: TALK_BREAK_KIND, previous, next, persona: glaswegian });

        expect(written?.script).toBe('Here in Atlanta tonight, that was Solid Air. Coming up, Pink Moon.');
    });
});
