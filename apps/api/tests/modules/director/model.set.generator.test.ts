// Everything here is a way the model can be unhelpful without being broken: off, absent, silent,
// repetitive, or answering confidently without ever having looked at the library. None of them may
// cost the station a running order, because the chain tops up from a draw that cannot fail -- so
// what is actually under test is that each one produces FEWER picks rather than an exception.

import type { AnalysisRepository } from '../../../src/modules/analysis/analysis.repository.js';
import { RefillEnergy } from '../../../src/modules/shared/refill.energy.js';
import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '@maroonedsoftware/appconfig';
import type { Logger } from '@maroonedsoftware/logger';

import { writeCapture } from '../../../src/modules/llm/llm.capture.js';
import type { ListeningProfileService } from '../../../src/modules/catalog/listening.profile.service.js';
import type { StationTaste, TasteRepository } from '../../../src/modules/catalog/taste.repository.js';
import type { TracksRepository } from '../../../src/modules/catalog/tracks.repository.js';
import type { LlmConversation, LlmService } from '../../../src/modules/llm/llm.service.js';
import {
    DEFAULT_MAX_OUTPUT_TOKENS,
    DEFAULT_SET_REASONING,
    MAX_TOOL_STEPS,
    MODEL_GENERATOR_KEYS,
    ModelSetGenerator,
    SHORTLIST_TOOL_STEPS,
    STYLES_SHOWN,
    maxOutputTokens,
    setReasoning,
} from '../../../src/modules/director/model.set.generator.js';
import { RefillPreemption } from '../../../src/modules/director/refill.preemption.js';
import { QueuedRecords } from '../../../src/modules/shared/queued.records.js';
import { SearchedRecords } from '../../../src/modules/shared/searched.records.js';
import type { BriefArtist } from '../../../src/modules/director/brief.artists.js';
import type { BriefActs } from '../../../src/modules/director/brief.acts.js';
import type { Shortlist, ShortlistEntry } from '../../../src/modules/director/shortlist.js';
import { AiredRecords } from '../../../src/modules/shared/aired.records.js';
import { StationIdentity } from '../../../src/modules/shared/station.identity.js';
import type { PlayHistoryRepository } from '../../../src/modules/director/play.history.repository.js';
import { PLAY_HISTORY_RETENTION_DAYS } from '../../../src/modules/director/play.history.repository.js';
import { SMART_SHUFFLE_KEYS } from '../../../src/modules/director/smart.shuffle.js';
import { DateTime } from 'luxon';
import type { Festival } from '../../../src/modules/schedule/festival.rules.js';
import { DEFAULT_RULES } from '../../../src/modules/director/rotation.rules.js';
import type { SetInputs } from '../../../src/modules/director/set.generator.js';

// Mocked, because what it writes is a file and this is about WHETHER it is asked to.
vi.mock('../../../src/modules/llm/llm.capture.js', () => ({ writeCapture: vi.fn(async () => '/logs/captures/set-x.json') }));

const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as unknown as Logger;

interface Options {
    /** Whether `llm.setGenerator` is on. Off is the default, as it is in the registry. */
    enabled?: boolean;
    /** Whether a plugin can produce words at all. */
    canGenerate?: boolean;
    /** What the model answers with. */
    text?: string;
    /** How many tool calls the loop ran. */
    toolCallsMade?: number;
    /** A model that throws instead of answering. */
    fails?: boolean;
    /** Why the model stopped. `length` is a run that used all its room before finishing. */
    finishReason?: LlmConversation['finishReason'];
    settings?: Record<string, string>;
    /** What the operator has rated. Absent is a station nobody has said anything about. */
    taste?: Partial<StationTaste>;
    listening?: { artists: string[]; genres: string[] };
    listeningFails?: boolean;
    recent?: string[];
    recentFails?: boolean;
    /** Artists `withoutDisliked` removes. */
    dislikedElsewhere?: string[];
    /** A catalog that cannot answer what the operator likes. */
    tasteFails?: boolean;
    /** The styles the library answers to, commonest first. Absent is a catalog nothing enriched. */
    styles?: { style: string; records: number }[];
    /** A catalog that cannot answer which styles it holds. */
    stylesFail?: boolean;
    /** What the model was shown, for the capture switch. */
    transcript?: LlmConversation['transcript'];
    /** What the search tool handed the model, which a failed run falls back to. A row matches its search unless it says not. */
    searched?: { title: string; artist: string; matches?: boolean }[];
    /** When each song last aired, as the history answers inside the smart shuffle's horizon. */
    lastAired?: Map<string, DateTime>;
    /** A history that cannot be read. */
    historyFails?: boolean;
    /** The artist keys aired inside the cooldown. None unless a case says so. */
    aired?: string[];
    /** The acts the brief names, longest off air first. */
    namedArtists?: BriefArtist[];
    festivals?: Record<string, Festival>;
    /** The screened list the model is handed. Absent is a brief the list cannot serve. */
    shortlist?: ShortlistEntry[];
}

/** An empty side of the operator's taste: nothing said, and nothing hidden behind a limit. */
const nothing = <T>(): { shown: T[]; total: number } => ({ shown: [], total: 0 });

function build(options: Options = {}) {
    const converse = vi.fn(async (): Promise<LlmConversation> => {
        if (options.fails) throw new Error('the model host is down');
        return {
            text: options.text ?? '[]',
            toolCalls: [],
            // Resolved by the host rather than echoed from the request, which is what a real
            // conversation answers with even when nothing named a model. See `LlmConversation.model`.
            model: 'a-model',
            toolCallsMade: options.toolCallsMade ?? 1,
            finishReason: options.finishReason ?? 'stop',
            usage: { totalTokens: 500 },
            transcript: options.transcript ?? [],
        };
    });

    const llm = {
        converse,
        canGenerate: () => options.canGenerate ?? true,
        explainGenerator: () => 'no active plugin can produce words',
    } as unknown as LlmService;

    const values: Record<string, string> = {
        [MODEL_GENERATOR_KEYS.enabled]: options.enabled ? 'true' : 'false',
        ...options.settings,
    };
    // Hands back the RAW string, because that is what `AppConfigSourcePostgres` puts in the
    // snapshot. This double used to coerce a boolean itself — `value !== 'false'` — which made it
    // strictly more capable than the thing it stood for and hid a real bug for as long as it
    // existed: production read `'false'` as truthy, so `llm.setGenerator` could not be switched
    // off, and every test here passed because the fake quietly fixed it.
    const config = {
        get: (key: string, fallback: unknown) => (key in values ? values[key] : fallback),
        has: (key: string) => values[key] !== undefined,
    } as unknown as AppConfig;

    const taste = {
        taste: vi.fn(async (): Promise<StationTaste> => {
            if (options.tasteFails) throw new Error('the pool is gone');
            return {
                likedArtists: nothing(),
                dislikedArtists: nothing(),
                likedAlbums: nothing(),
                dislikedAlbums: nothing(),
                likedTracks: nothing(),
                dislikedTracks: nothing(),
                ...options.taste,
            };
        }),
        withoutDisliked: vi.fn(async (names: string[]) => names.filter(name => !(options.dislikedElsewhere ?? []).includes(name))),
    } as unknown as TasteRepository;
    const listening = {
        read: vi.fn(async () => {
            if (options.listeningFails) throw new Error('the provider went away');
            return options.listening;
        }),
        recent: vi.fn(async () => {
            if (options.recentFails) throw new Error('the history went away');
            return options.recent ?? [];
        }),
    };

    const styleVocabulary = vi.fn(async (): Promise<{ style: string; records: number }[]> => {
        if (options.stylesFail) throw new Error('the pool is gone');
        return options.styles ?? [];
    });
    const tracks = { styleVocabulary } as unknown as TracksRepository;
    const preemption = new RefillPreemption();

    const queued = new QueuedRecords();
    // What the search tool would have written during the conversation. Seeded directly here: this
    // suite drives `converse` through a double, so no tool ever runs.
    const searched = new SearchedRecords();
    if (options.searched !== undefined) searched.remember(options.searched.map(row => ({ matches: true, ...row })));

    // Read for smart shuffle and handed to the search through `aired`. Nothing aired lately unless a
    // case says otherwise.
    const lastAiredSince = vi.fn(async (days: number) => {
        if (options.historyFails) throw new Error('the database went away');
        return days > 0 ? (options.lastAired ?? new Map<string, DateTime>()) : new Map<string, DateTime>();
    });
    const artistKeysSince = vi.fn(async (minutes: number) => {
        if (options.historyFails) throw new Error('the database went away');
        return new Set(minutes > 0 ? (options.aired ?? []) : []);
    });
    const history = { lastAiredSince, artistKeysSince } as unknown as PlayHistoryRepository;
    const aired = new AiredRecords();

    // The brief names nobody unless a case says otherwise.
    // No list unless a case hands one over, which is a brief naming no acts.
    const shortlist = { build: vi.fn(async () => options.shortlist) };

    const briefActs = {
        reach: vi.fn(async () => ({ acts: (options.namedArtists ?? []).map(artist => ({ ...artist, inLibrary: true })), neighbours: [] })),
    };

    // The refill's energy stage reaches the search through this, and the measurements behind it here.
    const refillEnergy = new RefillEnergy();
    const analysis = { energiesFor: vi.fn(async () => new Map()) };

    // No steer unless a case sets one, which is every station until an operator leans it.
    const rules = { steer: vi.fn(async () => undefined as { genres: string[]; endsAt: string } | undefined) };

    return {
        generator: new ModelSetGenerator(
            llm,
            taste,
            tracks,
            preemption,
            queued,
            searched,
            rules as never,
            config,
            logger,
            history,
            new StationIdentity(),
            aired,
            briefActs as unknown as BriefActs,
            shortlist as unknown as Shortlist,
            listening as unknown as ListeningProfileService,
            { canNameTagged: () => false } as never,
            { of: vi.fn(async (id: string | undefined) => (id === undefined ? undefined : options.festivals?.[id])) } as never,
            refillEnergy,
            analysis as unknown as AnalysisRepository,
        ),
        refillEnergy,
        analysis,
        rules,
        converse,
        taste,
        styleVocabulary,
        preemption,
        queued,
        searched,
        lastAiredSince,
        aired,
        briefActs,
        shortlist,
    };
}

const inputs = (count: number, overrides: Partial<SetInputs> = {}): SetInputs => ({ count, rules: DEFAULT_RULES, ...overrides });

const picks = (...pairs: [string, string][]) => JSON.stringify(pairs.map(([title, artist]) => ({ title, artist })));

describe('ModelSetGenerator', () => {
    it('names itself so the log can say which binding chose', () => {
        expect(build().generator.name).toBe('model');
    });

    it('declines without touching the plugin while the setting is off', async () => {
        // Off by default, and this is the state every fresh install is in.
        const { generator, converse } = build({ enabled: false });

        expect(await generator.generate(inputs(10))).toEqual([]);
        expect(converse).not.toHaveBeenCalled();
    });

    it('declines when nothing can produce words, which is an ordinary state', async () => {
        const { generator, converse } = build({ enabled: true, canGenerate: false });

        expect(await generator.generate(inputs(10))).toEqual([]);
        expect(converse).not.toHaveBeenCalled();
    });

    it('asks nobody for nothing', async () => {
        const { generator, converse } = build({ enabled: true });

        expect(await generator.generate(inputs(0))).toEqual([]);
        expect(converse).not.toHaveBeenCalled();
    });

    it('turns the model’s answer into picks', async () => {
        const { generator } = build({ enabled: true, text: picks(['Windowlicker', 'Aphex Twin'], ['Teardrop', 'Massive Attack']) });

        expect(await generator.generate(inputs(10))).toEqual([
            { title: 'Windowlicker', artist: 'Aphex Twin' },
            { title: 'Teardrop', artist: 'Massive Attack' },
        ]);
    });

    it('hands back fewer than asked rather than padding', async () => {
        // A partial answer is a good answer here: the chain keeps these and asks the floor for the
        // rest, which is the whole reason a set is not a break.
        const { generator } = build({ enabled: true, text: picks(['A', 'One'], ['B', 'Two']) });

        expect(await generator.generate(inputs(15))).toHaveLength(2);
    });

    it('never hands back more than asked', async () => {
        const { generator } = build({ enabled: true, text: picks(['A', 'One'], ['B', 'Two'], ['C', 'Three']) });

        expect(await generator.generate(inputs(2))).toHaveLength(2);
    });

    it('re-picks rather than drops when the model put one artist on its own heels', async () => {
        // A reorder and never a drop: the model chose these records, and losing one over its
        // neighbour's sake costs the station a track for something a swap fixes.
        const { generator } = build({
            enabled: true,
            text: picks(['A', 'One'], ['B', 'One'], ['C', 'Two']),
        });

        const chosen = await generator.generate(inputs(10));

        expect(chosen).toHaveLength(3);
        expect(chosen.map(pick => pick.artist)).toEqual(['One', 'Two', 'One']);
    });

    it('leaves an all-one-artist answer alone rather than stalling over it', async () => {
        const { generator } = build({ enabled: true, text: picks(['A', 'One'], ['B', 'One']) });

        expect(await generator.generate(inputs(10))).toHaveLength(2);
    });

    // A refill pg-boss has given up on used to keep the model for the rest of its budget, with the
    // next refill queued behind it. The gate withdraws a waiter and cuts a holder off for the signal.
    it("hands the job's stop to the model, so a stopped refill lets it go", async () => {
        const { generator, converse } = build({ enabled: true });
        const stop = new AbortController();

        await generator.generate(inputs(5, { signal: stop.signal }));

        const [, options] = converse.mock.calls[0] as unknown as [unknown, { signal?: AbortSignal }];
        expect(options.signal).toBe(stop.signal);
    });

    it('shows the model what the lineup already holds, as prose rather than as keys', async () => {
        const { generator, converse } = build({ enabled: true });

        await generator.generate(inputs(5, { avoidSongKeys: new Set(['aphex twin:windowlicker']) }));

        const [request] = converse.mock.calls[0] as unknown as [{ messages: { role: string; content: string }[] }];
        const user = request.messages.find(message => message.role === 'user')?.content ?? '';
        expect(user).toMatch(/"windowlicker" by aphex twin/);
    });

    it('names the artists the rules will refuse, so it does not spend picks on them', async () => {
        const { generator, converse } = build({ enabled: true, aired: ['portishead'] });

        await generator.generate(
            inputs(5, { queuedArtistKeys: new Set(['tricky']), avoidArtistKeys: new Set(['yusuf cat stevens', 'yusuf / cat stevens', 'tricky']) }),
        );

        const [request] = converse.mock.calls[0] as unknown as [{ messages: { role: string; content: string }[] }];
        const user = request.messages.find(message => message.role === 'user')?.content ?? '';
        expect(user).toContain('choose someone else unless nothing else fits: portishead; tricky; yusuf / cat stevens');
    });

    it('names nobody when nothing is held', async () => {
        const { generator, converse } = build({ enabled: true });

        await generator.generate(inputs(5));

        const [request] = converse.mock.calls[0] as unknown as [{ messages: { role: string; content: string }[] }];
        const user = request.messages.find(message => message.role === 'user')?.content ?? '';
        expect(user).not.toContain('choose someone else');
    });

    it("hands the model the brief's own acts, longest off air first, with how long ago each aired", async () => {
        const { generator, converse, briefActs } = build({
            enabled: true,
            namedArtists: [
                { name: 'Kreator', artistKey: 'kreator' },
                { name: 'Metallica', artistKey: 'metallica', lastAiredAt: DateTime.utc().minus({ days: 2, hours: 1 }) },
            ],
        });

        await generator.generate(inputs(5, { brief: 'Thrash: Metallica, Kreator' }));

        expect(briefActs.reach).toHaveBeenCalledWith(expect.objectContaining({ brief: 'Thrash: Metallica, Kreator' }), undefined);
        const [request] = converse.mock.calls[0] as unknown as [{ messages: { role: string; content: string }[] }];
        const user = request.messages.find(message => message.role === 'user')?.content ?? '';
        expect(user).toContain('Kreator (not played lately); Metallica (played 2 days ago)');
    });

    it("names the festival a show is built around and its bill, in the bill's order", async () => {
        const festival: Festival = {
            id: 'f1',
            name: 'Shaky Knees',
            startsOn: '2027-05-07',
            endsOn: '2027-05-09',
            acts: [
                { artist: 'Foo Fighters', headliner: true },
                { artist: 'Wet Leg', headliner: false },
            ],
        };
        const { generator, converse } = build({ enabled: true, festivals: { f1: festival } });

        await generator.generate(inputs(5, { festivalId: 'f1' }));

        const [request] = converse.mock.calls[0] as unknown as [{ messages: { role: string; content: string }[] }];
        const user = request.messages.find(message => message.role === 'user')?.content ?? '';
        expect(user).toContain('This show is built around Shaky Knees.');
        expect(user).toContain('Foo Fighters; Wet Leg');
    });

    it("hands the search the refill's energy stage, reading each record's band against the library", async () => {
        const { generator, refillEnergy, analysis } = build({ enabled: true });
        analysis.energiesFor.mockResolvedValue(
            new Map([
                ['calm', { percentile: 12, from: 'loudness' }],
                ['loud', { percentile: 88, from: 'loudnessAndBrightness' }],
            ]),
        );

        await generator.generate(inputs(5, { energy: 'high' }));

        expect(refillEnergy.stage).toBe('high');
        expect(Object.fromEntries(await refillEnergy.bandsFor(['calm', 'loud']))).toEqual({ calm: 'low', loud: 'high' });
    });

    it('hands the search no stage for a show with none', async () => {
        const { generator, refillEnergy } = build({ enabled: true });

        await generator.generate(inputs(5));

        expect(refillEnergy.stage).toBeUndefined();
    });

    it('says nothing about a festival when the show names none, or names one that is gone', async () => {
        const { generator, converse } = build({ enabled: true });

        await generator.generate(inputs(5, { festivalId: 'gone' }));

        const [request] = converse.mock.calls[0] as unknown as [{ messages: { role: string; content: string }[] }];
        expect(request.messages.find(message => message.role === 'user')?.content ?? '').not.toContain('built around');
    });

    it('skips an avoid key it cannot split rather than showing it mangled', async () => {
        // It would still be a real record in the model's context that no tool returned, which is
        // the one thing the prompt is shaped to avoid.
        const { generator, converse } = build({ enabled: true });

        await generator.generate(inputs(5, { avoidSongKeys: new Set(['nocolonhere', ':leadingcolon', 'trailing:']) }));

        const [request] = converse.mock.calls[0] as unknown as [{ messages: { role: string; content: string }[] }];
        const user = request.messages.find(message => message.role === 'user')?.content ?? '';
        expect(user).not.toMatch(/nocolonhere/);
        expect(user).not.toMatch(/leadingcolon/);
        expect(user).not.toMatch(/trailing/);
    });

    it('carries the operator’s brief into the turn about this refill', async () => {
        const { generator, converse } = build({ enabled: true });

        await generator.generate(inputs(5, { brief: 'heavy metal hits' }));

        const [request] = converse.mock.calls[0] as unknown as [{ messages: { role: string; content: string }[] }];
        expect(request.messages.find(message => message.role === 'user')?.content ?? '').toMatch(/heavy metal hits/);
    });

    it('shows the model what the operator likes and dislikes', async () => {
        const { generator, converse } = build({
            enabled: true,
            taste: {
                likedArtists: { shown: [{ name: 'Sleep' }], total: 1 },
                dislikedArtists: { shown: [{ name: 'Nickelback' }], total: 1 },
                dislikedTracks: { shown: [{ title: 'Photograph', artist: 'Nickelback' }], total: 1 },
            },
        });

        await generator.generate(inputs(5));

        const [request] = converse.mock.calls[0] as unknown as [{ messages: { role: string; content: string }[] }];
        const system = request.messages.find(message => message.role === 'system')?.content ?? '';
        expect(system).toMatch(/Sleep/);
        expect(system).toMatch(/Nickelback/);
        expect(system).toMatch(/Photograph/);
    });

    describe('what the operator plays elsewhere', () => {
        const systemOfRun = async (built: ReturnType<typeof build>): Promise<string> => {
            await built.generator.generate(inputs(5));
            const [request] = built.converse.mock.calls[0] as unknown as [{ messages: { role: string; content: string }[] }];
            return request.messages.find(message => message.role === 'system')?.content ?? '';
        };

        it('leans on it, less anybody disliked and anybody already liked', async () => {
            const system = await systemOfRun(
                build({
                    enabled: true,
                    text: '[{"title":"One","artist":"A"}]',
                    taste: { likedArtists: { shown: [{ name: 'Sleep' }], total: 1 } },
                    listening: { artists: ['Kyuss', 'sleep', 'Nickelback'], genres: ['stoner rock'] },
                    dislikedElsewhere: ['Nickelback'],
                }),
            );

            expect(system).toContain('- Kyuss');
            expect(system).toContain('- stoner rock');
            expect(system).not.toContain('- sleep');
            expect(system).not.toContain('Nickelback');
        });

        it('programmes without it rather than failing when the read throws', async () => {
            const built = build({ enabled: true, listeningFails: true, text: '[{"title":"One","artist":"A"}]' });

            expect(await systemOfRun(built)).not.toContain('listening to these');
        });

        it('puts who was played lately above the ranking, each artist once, less anybody liked or disliked', async () => {
            const system = await systemOfRun(
                build({
                    enabled: true,
                    text: '[{"title":"One","artist":"A"}]',
                    taste: { likedArtists: { shown: [{ name: 'Sleep' }], total: 1 } },
                    listening: { artists: ['Kyuss', 'Fu Manchu'], genres: ['stoner rock'] },
                    recent: ['kyuss', 'Sleep', 'Nickelback'],
                    dislikedElsewhere: ['Nickelback'],
                }),
            );

            expect(system).toMatch(/in the last few days[^\n]*\n- kyuss\n\n/);
            expect(system).toMatch(/listening to these artists elsewhere[^\n]*\n- Fu Manchu\n/);
            expect(system).not.toContain('- Kyuss');
            expect(system).not.toContain('Nickelback');
            expect(system.indexOf('in the last few days')).toBeLessThan(system.indexOf('listening to these artists'));
        });

        it('keeps the ranking when the recent read throws', async () => {
            const system = await systemOfRun(
                build({ enabled: true, text: '[{"title":"One","artist":"A"}]', listening: { artists: ['Kyuss'], genres: [] }, recentFails: true }),
            );

            expect(system).toContain('- Kyuss');
            expect(system).not.toContain('in the last few days');
        });
    });

    it('reads the taste on every refill, so an opinion counts on the next hour', async () => {
        // Read rather than held, like every setting here. An operator who likes a record now does
        // not expect to restart the station for it to matter.
        const { generator, taste } = build({ enabled: true });

        await generator.generate(inputs(5));
        await generator.generate(inputs(5));

        expect(taste.taste).toHaveBeenCalledTimes(2);
    });

    it('programmes without the taste rather than failing when the catalog cannot answer', async () => {
        // Steering only. The dislikes are enforced at resolution from the ratings as they stand, so
        // losing this list costs a duller set and can never air something the operator forbade.
        const { generator } = build({ enabled: true, tasteFails: true, text: '[{"title":"One","artist":"A"}]' });

        expect(await generator.generate(inputs(5))).toHaveLength(1);
    });

    it('shows the model which styles the library actually answers to', async () => {
        // The failure this closes: told a brief is a style rather than a search term, and never told
        // which style words exist, the model searched the operator's own four words. `heavy metal
        // hits` matched nothing over a library holding 240 metal records, and the empty answer read
        // as an empty library.
        const { generator, converse } = build({
            enabled: true,
            styles: [
                { style: 'heavy metal', records: 240 },
                { style: 'thrash metal', records: 95 },
            ],
        });

        await generator.generate(inputs(5));

        const [request] = converse.mock.calls[0] as unknown as [{ messages: { role: string; content: string }[] }];
        const system = request.messages.find(message => message.role === 'system')?.content ?? '';
        expect(system).toMatch(/heavy metal \(240\), thrash metal \(95\)/);
        expect(system).toMatch(/The commonest styles this library holds are listed at the end/);
    });

    it('does not accuse the model of idling when the station took the model off it', async () => {
        // A `classic banjo` refill was preempted 4.6 seconds in and reported as `finish=length
        // searches=0`, over which this binding printed "the model chose nothing and never searched
        // the library; it is not using its tools". The model had ASKED to search and been cut off:
        // the abort branch is only reachable from a step that produced tool calls, so 0 searches
        // there is the station's doing. Yielding to a break is what this binding is FOR.
        const { generator } = build({ enabled: true, toolCallsMade: 0, finishReason: 'preempted', text: '' });

        expect(await generator.generate(inputs(5))).toEqual([]);
        expect(logger.warn).not.toHaveBeenCalledWith(expect.stringContaining('not using its tools'));
        expect(logger.info).toHaveBeenCalledWith(expect.stringContaining('a break took the model back'), expect.anything());
    });

    it('does not tell the operator to raise the ceiling when the station took the model off it', async () => {
        // The other half of the same correction. This used to need a guard, because a preempted
        // call reported `length` — from the provider's side, being cut off and running out of
        // allowance are one thing — so this fired "the model ran out of room ... limit=12000
        // setting=llm.setMaxTokens" over a refill nowhere near the ceiling, 18ms before the line
        // saying a break had taken the model. Measured on 19 August, where the run had used about
        // 290 of the 12,000 tokens it was accused of exhausting. The guard is gone now and the test
        // is not: `'length'` means the ceiling because nothing else answers it any more, and this
        // is what would notice if something started to again.
        vi.mocked(logger.warn).mockClear();
        const { generator } = build({ enabled: true, toolCallsMade: 0, finishReason: 'preempted', text: '' });

        await generator.generate(inputs(5));

        expect(logger.warn).not.toHaveBeenCalledWith(expect.stringMatching(/ran out of room/), expect.anything());
        expect(logger.info).toHaveBeenCalledWith(expect.stringContaining('a break took the model back'), expect.anything());
    });

    it('asks for another go when a break took the model back', async () => {
        // The signal the job reads to plan again. It travels beside the picks rather than in them
        // because every generator in the chain answers the same shape and only this one can be
        // preempted -- see `RefillPreemption`.
        const { generator, preemption } = build({ enabled: true, toolCallsMade: 0, finishReason: 'preempted', text: '' });

        await generator.generate(inputs(5));

        expect(preemption.took()).toBe(true);
    });

    it('does not ask for another go when the refill ran out of its own budget', async () => {
        // The gate aborts the same signal for a preemption and for a spent budget, and when both
        // read as `'preempted'` a refill that had used its whole three minutes was planned again
        // for another three, logged as a break taking the model back when none was waiting.
        vi.mocked(logger.info).mockClear();
        vi.mocked(logger.warn).mockClear();
        const { generator, preemption } = build({ enabled: true, toolCallsMade: 4, finishReason: 'budget', text: '' });

        expect(await generator.generate(inputs(5))).toEqual([]);
        expect(preemption.took()).toBe(false);
        expect(logger.info).not.toHaveBeenCalledWith(expect.stringContaining('a break took the model back'), expect.anything());
        expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('ran out of time'), expect.objectContaining({ searches: 4 }));
        expect(logger.warn).not.toHaveBeenCalledWith(expect.stringContaining('not using its tools'));
    });

    it('asks for nothing when the model simply had nothing to say', async () => {
        // The distinction the retry rests on: a model that searched and found nothing has ANSWERED,
        // and asking it again would produce the same answer at twice the cost.
        const { generator, preemption } = build({ enabled: true, toolCallsMade: 3, text: '[]' });

        await generator.generate(inputs(5));

        expect(preemption.took()).toBe(false);
    });

    it('still names an idle model when nothing preempted it', async () => {
        // The other side of the same line: a model that had the whole budget, never searched and
        // answered anyway IS failing to drive what it was given, and it will do it again.
        const { generator } = build({ enabled: true, toolCallsMade: 0, text: '' });

        await generator.generate(inputs(5));

        expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('not using its tools'));
    });

    it('shows a style the brief asked for however rare it is, and puts it first', async () => {
        // The whole argument, from one live refill. Shown the commonest forty with no jazz among
        // them, a model briefed `jazz club bangers` answered "No style listed. Probably none in
        // library. So cannot find", named nothing and made no tool call -- over a library holding
        // 30 jazz records under a style ranked 49th of 762. Popularity says what the station plays
        // most; the brief says what it is being asked for tonight, and only the second is the
        // question this list exists to answer.
        const styles = [
            ...Array.from({ length: STYLES_SHOWN }, (_, index) => ({ style: `common-${index}`, records: 500 - index })),
            { style: 'jazz', records: 23 },
        ];
        const { generator, converse } = build({ enabled: true, styles });

        await generator.generate(inputs(5, { brief: 'jazz club bangers' }));

        const [request] = converse.mock.calls[0] as unknown as [{ messages: { role: string; content: string }[] }];
        const system = request.messages.find(message => message.role === 'system')?.content ?? '';
        expect(system).toMatch(/jazz \(23\)/);
        // In front of the common ones: the last place a rare style the operator asked for should sit
        // is at the end of a list of forty, where a model reading for the gist will not reach it.
        expect(system.indexOf('jazz (23)')).toBeLessThan(system.indexOf('common-0'));
    });

    it('counts the whole vocabulary rather than the part it showed', async () => {
        // The prompt's claim is about the LIBRARY, so the remainder has to come off everything the
        // library holds. A list truncated without saying so is what cost the refill above.
        const styles = Array.from({ length: STYLES_SHOWN + 12 }, (_, index) => ({ style: `s-${index}`, records: 100 - index }));
        const { generator, converse } = build({ enabled: true, styles });

        await generator.generate(inputs(5));

        const [request] = converse.mock.calls[0] as unknown as [{ messages: { role: string; content: string }[] }];
        const system = request.messages.find(message => message.role === 'system')?.content ?? '';
        expect(system).toMatch(/The library holds 12 more styles than these/);
    });

    it('does not show a style twice when the brief names a common one', async () => {
        const { generator, converse } = build({ enabled: true, styles: [{ style: 'heavy metal', records: 240 }] });

        await generator.generate(inputs(5, { brief: 'heavy metal hits' }));

        const [request] = converse.mock.calls[0] as unknown as [{ messages: { role: string; content: string }[] }];
        const system = request.messages.find(message => message.role === 'system')?.content ?? '';
        expect(system.match(/heavy metal \(240\)/g)).toHaveLength(1);
    });

    it('says nothing about styles when nothing has enriched the catalog', async () => {
        // An ordinary state rather than a fault, and pointing at a list that is not there is worse
        // than saying nothing: the rule promises a vocabulary the prompt would not be carrying.
        const { generator, converse } = build({ enabled: true, styles: [] });

        await generator.generate(inputs(5));

        const [request] = converse.mock.calls[0] as unknown as [{ messages: { role: string; content: string }[] }];
        const system = request.messages.find(message => message.role === 'system')?.content ?? '';
        expect(system).not.toMatch(/The library answers to these styles/);
        expect(system).not.toMatch(/listed at the end of this message/);
    });

    it('reads the styles on every refill, so a newly enriched record can be programmed', async () => {
        // The vocabulary moves as the enrichment pass reaches records, which is a stronger version
        // of the argument for reading the taste per refill.
        const { generator, styleVocabulary } = build({ enabled: true });

        await generator.generate(inputs(5));
        await generator.generate(inputs(5));

        expect(styleVocabulary).toHaveBeenCalledTimes(2);
    });

    it('programmes without the styles rather than failing when the catalog cannot answer', async () => {
        // Same trade as the taste: this makes a search better and enforces nothing, so a read that
        // threw costs the steering and never the set.
        const { generator } = build({ enabled: true, stylesFail: true, text: '[{"title":"One","artist":"A"}]' });

        expect(await generator.generate(inputs(5))).toHaveLength(1);
    });

    it('bounds both the wait and the generation, so a refill cannot starve the breaks', async () => {
        const { generator, converse } = build({ enabled: true });

        await generator.generate(inputs(5));

        const [, options] = converse.mock.calls[0] as unknown as [unknown, { budgetMs: number; maxWaitMs: number; maxToolSteps: number }];
        expect(options.budgetMs).toBe(180_000);
        expect(options.maxWaitMs).toBe(60_000);
        expect(options.maxToolSteps).toBe(5);
    });

    it('passes the operator’s chosen model through, and omits it when there is none', async () => {
        const chosen = build({ enabled: true, settings: { [MODEL_GENERATOR_KEYS.model]: 'big-model' } });
        await chosen.generator.generate(inputs(5));
        expect((chosen.converse.mock.calls[0] as unknown as [{ model?: string }])[0].model).toBe('big-model');

        const bare = build({ enabled: true });
        await bare.generator.generate(inputs(5));
        expect((bare.converse.mock.calls[0] as unknown as [{ model?: string }])[0]).not.toHaveProperty('model');
    });

    it('tells a model that never searched apart from one that searched and came back empty', async () => {
        // The breaker distinction, and the two need different fixes: "not using its tools" is the
        // model failing, while an empty answer after real searching is a thin library or an answer
        // arriving in a shape nothing could read. One warning covering both would hide whichever
        // was actually happening.
        vi.mocked(logger.warn).mockClear();
        const lazy = build({ enabled: true, text: '[]', toolCallsMade: 0 });
        await lazy.generator.generate(inputs(5));
        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/never searched/));

        vi.mocked(logger.warn).mockClear();
        const searched = build({ enabled: true, text: '[]', toolCallsMade: 3 });
        await searched.generator.generate(inputs(5));
        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/named no records/), expect.anything());
        expect(logger.warn).not.toHaveBeenCalledWith(expect.stringMatching(/never searched/));
    });

    it('quotes what it could not read, because an empty answer is otherwise undiagnosable', async () => {
        // A model that found nothing, one that answered in prose and one that spent its whole
        // allowance thinking are the same empty list from here. This live-diagnosed the difference
        // between the first two on the station's own host.
        vi.mocked(logger.warn).mockClear();
        const { generator } = build({ enabled: true, text: 'I had a really good think about this.', toolCallsMade: 2 });

        await generator.generate(inputs(5));

        expect(logger.warn).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ said: 'I had a really good think about this.' }));
    });

    it('says nothing at all when the model actually chose records', async () => {
        vi.mocked(logger.warn).mockClear();
        const { generator } = build({ enabled: true, text: picks(['A', 'One']), toolCallsMade: 2 });

        await generator.generate(inputs(5));

        expect(logger.warn).not.toHaveBeenCalled();
    });

    it('says so when the model ran out of room before it finished answering', async () => {
        // The one failure here that looks exactly like a model with nothing to say. It cost a live
        // run eleven jazz records and was diagnosable only by noticing that the two it did name were
        // spelled like fragments of JSON.
        vi.mocked(logger.warn).mockClear();
        const { generator } = build({ enabled: true, text: picks(['A', 'One']), toolCallsMade: 2, finishReason: 'length' });

        await generator.generate(inputs(5));

        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/ran out of room/), expect.objectContaining({ named: 1 }));
    });

    it('keeps what the model was shown and what it said while capture is on', async () => {
        // The gap this closes. A model that searched three times, was handed thirty-six records and
        // then answered `[]` left a 400-character log line behind it, and "it found nothing", "it
        // answered in prose" and "its answer went somewhere this does not read" are three different
        // fixes that look identical from there.
        const { generator } = build({
            enabled: true,
            settings: { 'llm.captureWrites': 'true' },
            text: '[]',
            toolCallsMade: 3,
            transcript: [
                { role: 'user', content: 'Choose 5 records.' },
                { role: 'tool', toolCallId: 'call_1', content: '[{"title":"Atrophy"}]' },
            ],
        });

        await generator.generate(inputs(5));

        expect(writeCapture).toHaveBeenCalledWith(
            expect.anything(),
            expect.anything(),
            expect.objectContaining({
                kind: 'set',
                answer: '[]',
                transcript: expect.arrayContaining([expect.objectContaining({ content: expect.stringContaining('Atrophy') })]),
                context: expect.objectContaining({ named: 0, searches: 3 }),
            }),
            expect.any(Number),
        );
    });

    it('writes a preempted run into the capture as preempted, not as length', async () => {
        // The whole point of the reason carrying it. `writeCapture` records `finish` and nothing
        // beside it, so for as long as a preemption reported `length` the on-disk record of one was
        // indistinguishable from a model that ran out of room — and the capture is where a
        // zero-pick run is actually read. Measured 2026-08-28: all ten empty captures on this
        // install say `length`, both that could still be traced to a log line were preemptions, and
        // `DEFAULT_MAX_OUTPUT_TOKENS` had been doubled twice arguing from that shape.
        vi.mocked(writeCapture).mockClear();
        const { generator } = build({
            enabled: true,
            settings: { 'llm.captureWrites': 'true' },
            text: '',
            toolCallsMade: 0,
            finishReason: 'preempted',
        });

        await generator.generate(inputs(5));

        expect(writeCapture).toHaveBeenCalledWith(
            expect.anything(),
            expect.anything(),
            expect.objectContaining({ context: expect.objectContaining({ finish: 'preempted', named: 0 }) }),
            expect.any(Number),
        );
    });

    it('keeps nothing while the switch is off, which is every ordinary night', async () => {
        vi.mocked(writeCapture).mockClear();
        const { generator } = build({ enabled: true, text: picks(['A', 'One']) });

        await generator.generate(inputs(5));

        expect(writeCapture).not.toHaveBeenCalled();
    });

    it('lets a model failure reach the chain, which is what absorbs it', async () => {
        // Not caught here. `SetGeneratorChain.ask` flattens every way of failing to "it named
        // nothing" in one place, so a second generator does not reimplement the same catch.
        const { generator } = build({ enabled: true, fails: true });

        await expect(generator.generate(inputs(5))).rejects.toThrow(/model host is down/);
    });
});

// The records were found, filtered and handed over; the only thing missing was the sentence naming
// which of them to play, and that sentence is the least reliable part of the exchange. A station
// asked for "Artists like Mitch murder" opened with thirteen thrash records with ten synthwave ones
// sitting in the conversation that had just failed.
describe('when the model goes quiet, what its searches found', () => {
    const found = [
        { title: 'Miami Nights', artist: 'Mitch Murder' },
        { title: 'Accelerated', artist: 'Lost Years' },
        { title: 'Nightcall', artist: 'Kavinsky' },
    ];

    it('fills the hour when the conversation throws', async () => {
        const { generator } = build({ enabled: true, fails: true, searched: found });

        await expect(generator.generate(inputs(5))).resolves.toEqual([
            { title: 'Miami Nights', artist: 'Mitch Murder' },
            { title: 'Accelerated', artist: 'Lost Years' },
            { title: 'Nightcall', artist: 'Kavinsky' },
        ]);
    });

    it('fills the hour when the model answers with nothing this can read', async () => {
        const { generator } = build({ enabled: true, text: '', toolCallsMade: 4, finishReason: 'stop', searched: found });

        const picked = await generator.generate(inputs(5));

        expect(picked.map(pick => pick.artist)).toEqual(['Mitch Murder', 'Lost Years', 'Kavinsky']);
    });

    // Measured on the live station, 2026-10-11: briefed for heavy metal, the search for `Dio` answered
    // by containment with "Radio Edit" and "Diopter", and the rescue gave every artist a turn, so the
    // Boneyard aired Culture Beat. The model reading the answer skips a stray; the rescue cannot.
    it('plays only the rows its searches were for, never a stray a search dragged in', async () => {
        const { generator } = build({
            enabled: true,
            text: '',
            toolCallsMade: 1,
            finishReason: 'budget',
            searched: [
                { title: 'Holy Diver', artist: 'Dio' },
                { title: 'Mr. Vain - Original Radio Edit', artist: 'Culture Beat', matches: false },
                { title: 'Diopter (Hior Remix)', artist: 'Rosa Anschütz', matches: false },
                { title: 'Rainbow in the Dark', artist: 'Dio' },
            ],
        });

        const picked = await generator.generate(inputs(5));

        expect(picked.map(pick => pick.title)).toEqual(['Holy Diver', 'Rainbow in the Dark']);
    });

    it('names nothing when no row matched what was searched for, rather than airing the strays', async () => {
        const { generator } = build({
            enabled: true,
            text: '',
            toolCallsMade: 1,
            finishReason: 'budget',
            searched: [{ title: 'Mr. Vain - Original Radio Edit', artist: 'Culture Beat', matches: false }],
        });

        await expect(generator.generate(inputs(5))).resolves.toEqual([]);
    });

    it('never names more than it was asked for', async () => {
        const { generator } = build({ enabled: true, text: '', toolCallsMade: 4, finishReason: 'stop', searched: found });

        expect(await generator.generate(inputs(2))).toHaveLength(2);
    });

    // A search answers with around twenty rows, oldest search first. Taken from the top, a run that
    // searched fifteen acts rescues its first two and the per-artist cap then keeps four records.
    const threeSearches = [
        { title: 'Maybellene', artist: 'Chuck Berry' },
        { title: 'Johnny B. Goode', artist: 'Chuck Berry' },
        { title: 'Roll Over Beethoven', artist: 'Chuck Berry' },
        { title: 'Tutti Frutti', artist: 'Little Richard' },
        { title: 'Lucille', artist: 'Little Richard' },
        { title: 'Long Tall Sally', artist: 'Little Richard' },
        { title: 'Everlong', artist: 'Foo Fighters' },
        { title: 'My Hero', artist: 'Foo Fighters' },
    ];

    it('takes one record from each artist searched in turn, rather than the first search’s rows', async () => {
        const { generator } = build({ enabled: true, text: '', toolCallsMade: 3, finishReason: 'stop', searched: threeSearches });

        const picked = await generator.generate(inputs(4));

        expect(picked.map(pick => pick.title)).toEqual(['Maybellene', 'Tutti Frutti', 'Everlong', 'Johnny B. Goode']);
    });

    it('takes no more of one artist than the resolver would keep', async () => {
        const { generator } = build({ enabled: true, text: '', toolCallsMade: 3, finishReason: 'stop', searched: threeSearches });

        const picked = await generator.generate(inputs(20, { rules: { ...DEFAULT_RULES, maxPerArtist: 2 } }));

        expect(picked.map(pick => pick.title)).toEqual(['Maybellene', 'Tutti Frutti', 'Everlong', 'Johnny B. Goode', 'Lucille', 'My Hero']);
    });

    it('keeps taking turns while an artist has rows left when the cap is off', async () => {
        const { generator } = build({ enabled: true, text: '', toolCallsMade: 3, finishReason: 'stop', searched: threeSearches });

        const picked = await generator.generate(inputs(20, { rules: { ...DEFAULT_RULES, maxPerArtist: 0 } }));

        expect(picked.map(pick => pick.artist)).toEqual([
            'Chuck Berry',
            'Little Richard',
            'Foo Fighters',
            'Chuck Berry',
            'Little Richard',
            'Foo Fighters',
            'Chuck Berry',
            'Little Richard',
        ]);
    });

    it('fills a PREEMPTED refill from its searches, and still asks for the retry', async () => {
        // The retry is `planRecords`' and is owed whatever this returns, so a rescued first attempt
        // is thrown away and costs nothing. The last attempt has no retry behind it, and there the
        // choice is these or the floor's neighbours of what already aired. A replan briefed for
        // modern rock was preempted twice after twenty searches and aired the morning's classic rock.
        const { generator, preemption } = build({
            enabled: true,
            text: '',
            toolCallsMade: 2,
            finishReason: 'preempted',
            searched: found,
        });

        const picked = await generator.generate(inputs(5));

        expect(picked.map(pick => pick.artist)).toEqual(['Mitch Murder', 'Lost Years', 'Kavinsky']);
        expect(preemption.took()).toBe(true);
    });

    it('fills a refill that ran out of budget from its searches, without a retry', async () => {
        const { generator, preemption } = build({ enabled: true, text: '', toolCallsMade: 2, finishReason: 'budget', searched: found });

        const picked = await generator.generate(inputs(5));

        expect(picked.map(pick => pick.artist)).toEqual(['Mitch Murder', 'Lost Years', 'Kavinsky']);
        expect(preemption.took()).toBe(false);
    });

    it('leaves a PREEMPTED refill that never searched for the chain to fill', async () => {
        const { generator, preemption } = build({ enabled: true, text: '', toolCallsMade: 0, finishReason: 'preempted' });

        expect(await generator.generate(inputs(5))).toEqual([]);
        expect(preemption.took()).toBe(true);
    });

    it('still lets a failure through when nothing was searched', async () => {
        // A refill that died before its first search has nothing to rescue, and the chain's own
        // reporting is the right thing to reach.
        const { generator } = build({ enabled: true, fails: true });

        await expect(generator.generate(inputs(5))).rejects.toThrow(/model host is down/);
    });
});

describe('maxOutputTokens', () => {
    const config = (rows: Record<string, unknown>): AppConfig =>
        ({ get: (key: string, fallback: unknown) => rows[key] ?? fallback }) as unknown as AppConfig;

    it('reads the operator’s ceiling as the string the settings table stores', () => {
        // The whole point of the knob: read as a number this arrives as `"24000"` and every value
        // the operator ever typed falls silently back to the default.
        expect(maxOutputTokens(config({ 'llm.setMaxTokens': '24000' }))).toBe(24_000);
        expect(maxOutputTokens(config({ 'llm.setMaxTokens': 24_000 }))).toBe(24_000);
    });

    it('falls back rather than sending a provider something it will reject', () => {
        // Clamped rather than rejected, on `resolveAnalysisConcurrency`'s argument: a setting that
        // refuses to load stops the refill entirely, which is worse than an unexpected ceiling.
        expect(maxOutputTokens(config({ 'llm.setMaxTokens': 'lots' }))).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
        expect(maxOutputTokens(config({ 'llm.setMaxTokens': '0' }))).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
        expect(maxOutputTokens(config({ 'llm.setMaxTokens': '-5' }))).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
    });

    it('uses its own default when the operator has said nothing', () => {
        expect(maxOutputTokens(config({}))).toBe(DEFAULT_MAX_OUTPUT_TOKENS);
    });
});

describe('setReasoning', () => {
    const config = (rows: Record<string, unknown>): AppConfig =>
        ({ get: (key: string, fallback: unknown) => rows[key] ?? fallback }) as unknown as AppConfig;

    it('defaults to none, because thinking spent the whole budget on a list already screened', () => {
        expect(DEFAULT_SET_REASONING).toBe('none');
        expect(setReasoning(config({}))).toBe('none');
    });

    it('reads the operator’s effort, padded as a stored row may be', () => {
        expect(setReasoning(config({ [MODEL_GENERATOR_KEYS.reasoning]: 'medium' }))).toBe('medium');
        expect(setReasoning(config({ [MODEL_GENERATOR_KEYS.reasoning]: ' high ' }))).toBe('high');
    });

    it('takes the default rather than sending an effort no provider knows', () => {
        expect(setReasoning(config({ [MODEL_GENERATOR_KEYS.reasoning]: 'loads' }))).toBe(DEFAULT_SET_REASONING);
        expect(setReasoning(config({ [MODEL_GENERATOR_KEYS.reasoning]: '' }))).toBe(DEFAULT_SET_REASONING);
    });

    it('is what the refill asks the model for', async () => {
        const asked = async (settings: Record<string, string>): Promise<unknown> => {
            const { generator, converse } = build({ enabled: true, text: picks(['Windowlicker', 'Aphex Twin']), settings });
            await generator.generate(inputs(10));
            const [request] = converse.mock.calls[0] as unknown as [unknown];
            return request;
        };

        expect(await asked({})).toMatchObject({ reasoningEffort: 'none' });
        expect(await asked({ [MODEL_GENERATOR_KEYS.reasoning]: 'low' })).toMatchObject({ reasoningEffort: 'low' });
    });
});

describe('smart shuffle, as the model sees it', () => {
    // A model names records, so nothing can weight its answer the way the catalog draw is weighted.
    // What the station can do is tell it, on the rows its search returns, which records it heard
    // lately. These pin that the refill hands the history to the search, and only when it should.
    const yesterday = () => DateTime.utc().minus({ days: 1, hours: 2 });

    it('hands the search what aired lately before the model is asked anything', async () => {
        const { generator, aired, lastAiredSince } = build({
            enabled: true,
            lastAired: new Map([['metallica:master of puppets', yesterday()]]),
        });

        await generator.generate(inputs(5));

        // All the rotation reads, not the fortnight's horizon: the rows are ranked by it, not weighted.
        expect(lastAiredSince).toHaveBeenCalledWith(PLAY_HISTORY_RETENTION_DAYS, 'main');
        expect(aired.daysAgo('metallica:master of puppets')).toBe(1);
    });

    it('hands over nothing, and reads nothing, with smart shuffle off in the row', async () => {
        const { generator, aired, lastAiredSince } = build({
            enabled: true,
            lastAired: new Map([['metallica:master of puppets', yesterday()]]),
            settings: { [SMART_SHUFFLE_KEYS.enabled]: 'false' },
        });

        await generator.generate(inputs(5));

        expect(lastAiredSince).not.toHaveBeenCalled();
        expect(aired.size).toBe(0);
    });

    it('still asks the model when the history cannot be read', async () => {
        const { generator, converse } = build({ enabled: true, historyFails: true });

        await generator.generate(inputs(5));

        expect(converse).toHaveBeenCalledOnce();
    });

    it('reads nothing for a model that is switched off', async () => {
        const { generator, lastAiredSince } = build({ enabled: false });

        await generator.generate(inputs(5));

        expect(lastAiredSince).not.toHaveBeenCalled();
    });
});

describe('ModelSetGenerator with a shortlist', () => {
    describe('what the operator plays elsewhere', () => {
        const entries: ShortlistEntry[] = [
            { title: 'One', artist: 'Kyuss', trackId: 'track-1' },
            { title: 'Two', artist: 'Sleep', trackId: 'track-2' },
        ];
        const userOfRun = async (built: ReturnType<typeof build>): Promise<string> => {
            await built.generator.generate(inputs(1));
            const [request] = built.converse.mock.calls[0] as unknown as [{ messages: { role: string; content: string }[] }];
            return request.messages.find(message => message.role === 'user')?.content ?? '';
        };

        it('marks the lines of the artists they play', async () => {
            const user = await userOfRun(
                build({ enabled: true, shortlist: entries, text: '[1]', listening: { artists: ['Kyuss'], genres: ['stoner rock'] } }),
            );

            expect(user).toMatch(/Kyuss - "One" \(operator plays them/);
            expect(user).not.toMatch(/Sleep[^\n]*operator plays them/);
        });

        it('marks who was played lately more strongly, and keeps the ranking mark when the recent read throws', async () => {
            const lately = await userOfRun(
                build({ enabled: true, shortlist: entries, text: '[1]', listening: { artists: ['Kyuss'], genres: [] }, recent: ['Sleep'] }),
            );
            expect(lately).toMatch(/Sleep - "Two" \(operator played them lately/);
            expect(lately).toMatch(/Kyuss - "One" \(operator plays them/);

            const failed = await userOfRun(
                build({ enabled: true, shortlist: entries, text: '[1]', listening: { artists: ['Kyuss'], genres: [] }, recentFails: true }),
            );
            expect(failed).toMatch(/Kyuss - "One" \(operator plays them/);
            expect(failed).not.toContain('played them lately');
        });

        it('programmes from the list without the marks when the read throws', async () => {
            const user = await userOfRun(build({ enabled: true, shortlist: entries, text: '[1]', listeningFails: true }));

            expect(user).toContain('Kyuss - "One"');
            expect(user).not.toContain('operator plays them');
        });
    });

    const list: ShortlistEntry[] = [
        { title: 'South of Heaven', artist: 'Slayer', trackId: 'track-1' },
        { title: 'Freezing Moon', artist: 'Mayhem', year: 1994 },
        { title: 'A Fine Day to Die', artist: 'Bathory', trackId: 'track-3', airedDaysAgo: 9 },
    ];
    const userTurn = (converse: ReturnType<typeof build>['converse']): string => {
        const [request] = converse.mock.calls[0] as unknown as [{ messages: { role: string; content: string }[] }];
        return request.messages.find(message => message.role === 'user')?.content ?? '';
    };

    describe('saying why', () => {
        const systemTurn = (converse: ReturnType<typeof build>['converse']): string => {
            const [request] = converse.mock.calls[0] as unknown as [{ messages: { role: string; content: string }[] }];
            return request.messages.find(message => message.role === 'system')?.content ?? '';
        };
        const answer = '[{"n": 3, "why": "Opens on the darkest of them."}, {"n": 2, "why": "Then the coldest."}]';

        it('asks for a reason and keeps it on the pick when the operator turned it on', async () => {
            const { generator, converse } = build({
                enabled: true,
                shortlist: list,
                text: answer,
                settings: { [MODEL_GENERATOR_KEYS.reasons]: 'true' },
            });

            const picks = await generator.generate(inputs(2));

            expect(systemTurn(converse)).toContain('"why"');
            expect(picks.map(pick => pick.pickedBecause)).toEqual(['Opens on the darkest of them.', 'Then the coldest.']);
        });

        it('neither asks nor keeps one when it is off, read as the string a settings row holds', async () => {
            for (const value of [undefined, 'false', '', 'maybe']) {
                const { generator, converse } = build({
                    enabled: true,
                    shortlist: list,
                    text: answer,
                    ...(value === undefined ? {} : { settings: { [MODEL_GENERATOR_KEYS.reasons]: value } }),
                });

                const picks = await generator.generate(inputs(2));

                expect(systemTurn(converse), String(value)).not.toContain('"why"');
                // Read and then dropped: a volunteered reason is not the operator's choice.
                expect(
                    picks.map(pick => pick.title),
                    String(value),
                ).toEqual(['A Fine Day to Die', 'Freezing Moon']);
                expect(
                    picks.every(pick => pick.pickedBecause === undefined),
                    String(value),
                ).toBe(true);
            }
        });
    });

    it('hands the model the numbered list and reads its answer as numbers', async () => {
        const { generator, converse } = build({ enabled: true, shortlist: list, text: '[3, 2]', toolCallsMade: 0 });

        const picks = await generator.generate(inputs(2, { brief: 'Black metal: Mayhem, Bathory' }));

        expect(picks).toEqual([
            { title: 'A Fine Day to Die', artist: 'Bathory', trackId: 'track-3' },
            { title: 'Freezing Moon', artist: 'Mayhem' },
        ]);
        expect(userTurn(converse)).toContain('1. Slayer - "South of Heaven" (not played lately)');
        expect(userTurn(converse)).toContain('3. Bathory - "A Fine Day to Die" (played 9d ago)');
    });

    it('offers only the search, for a couple of rounds, beside a list', async () => {
        const { generator, converse } = build({ enabled: true, shortlist: list, text: '[1]' });

        await generator.generate(inputs(1));

        const [, options] = converse.mock.calls[0] as unknown as [unknown, { maxToolSteps: number; onlyTools?: string[] }];
        expect(options.maxToolSteps).toBe(SHORTLIST_TOOL_STEPS);
        expect(options.onlyTools).toEqual(['search_music']);
    });

    it('keeps a record the model searched for beside the numbers', async () => {
        const { generator } = build({ enabled: true, shortlist: list, text: '[1, {"title": "Thriller", "artist": "Michael Jackson"}]' });

        expect(await generator.generate(inputs(2))).toEqual([
            { title: 'South of Heaven', artist: 'Slayer', trackId: 'track-1' },
            { title: 'Thriller', artist: 'Michael Jackson' },
        ]);
    });

    it('draws from the list when the model names nothing', async () => {
        const { generator } = build({ enabled: true, shortlist: list, text: 'Let me think about this.', finishReason: 'budget' });

        const picks = await generator.generate(inputs(2));

        expect(picks).toHaveLength(2);
        for (const pick of picks) expect(list.map(entry => entry.title)).toContain(pick.title);
    });

    it('draws from the list when the model fails, rather than throwing', async () => {
        const { generator } = build({ enabled: true, shortlist: list, fails: true });

        expect(await generator.generate(inputs(3))).toHaveLength(3);
    });

    it('searches as before when the setting is off', async () => {
        const { generator, converse, shortlist } = build({
            enabled: true,
            shortlist: list,
            settings: { [MODEL_GENERATOR_KEYS.shortlist]: 'false' },
            text: picks(['A', 'One']),
        });

        expect(await generator.generate(inputs(1))).toEqual([{ title: 'A', artist: 'One' }]);
        expect(shortlist.build).not.toHaveBeenCalled();
        expect(userTurn(converse)).not.toContain('The records you can choose from');
    });

    it('searches as before when there is no list to offer', async () => {
        const { generator, converse } = build({ enabled: true, text: picks(['A', 'One']) });

        await generator.generate(inputs(1));

        const [, options] = converse.mock.calls[0] as unknown as [unknown, { maxToolSteps: number; onlyTools?: string[] }];
        expect(options.maxToolSteps).toBe(MAX_TOOL_STEPS);
        expect(options.onlyTools).toBeUndefined();
    });
});
