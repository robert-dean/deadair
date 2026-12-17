// The slow half of planting a break. Every failure here has to end as a row the director skips,
// never as an exception and never as a segment stuck `planned` forever: a break that cannot be
// written must cost the station that break and nothing else.

import type { Festival } from '../../../src/modules/schedule/festival.rules.js';
import { describe, expect, it, vi } from 'vitest';
import type { SpeechCue, SpeechDelivery } from '@deadair/plugin-sdk';

import type { StoredBreakRequest } from '../../../src/modules/director/break.request.js';
import type { BreakChangeover, BreakStory, BreakWriteRequest } from '../../../src/modules/director/break.writer.js';
import { StationLineup } from '../../../src/modules/director/station.lineup.js';
import { WriteBreakJob } from '../../../src/modules/director/write.break.job.js';
import { BreakRequestBuilder } from '../../../src/modules/director/break.request.builder.js';
import type { RundownTrack } from '../../../src/modules/playout/rundown.js';
import type { Persona } from '../../../src/modules/personas/persona.js';
import type { PersonaStoryForPrompt } from '../../../src/modules/personas/persona.story.js';
import type { Segment } from '../../../src/modules/render/segment.repository.js';
import type { StationAlmanac } from '../../../src/modules/almanac/almanac.service.js';
import type { TriviaFact } from '../../../src/modules/director/trivia.source.js';
import type { SpokenWeather } from '../../../src/modules/weather/weather.words.js';
import type { OutlookSaid } from '../../../src/modules/weather/weather.outlook.js';
import type { ScriptWrite } from '../../../src/modules/render/script.history.repository.js';
import type { VocalMarkers } from '../../../src/modules/lyrics/vocal.ranges.js';
import { TALK_UP_KEYS } from '../../../src/modules/director/talk.up.js';
import { TALK_OUT_KEYS } from '../../../src/modules/director/talk.out.js';
import { WRITER_ORDER_KEY } from '../../../src/modules/director/writer.order.js';
import { ABOUT_THE_RECORD_KEYS } from '../../../src/modules/director/about.the.record.js';
import { songKey } from '../../../src/modules/director/rotation.keys.js';
import { drawOf } from '../../../src/modules/shared/rotation.js';
import { SOMETIMES_FACT_ODDS } from '../../../src/modules/personas/persona.sheet.js';

vi.mock('../../../src/modules/jobs/job.authorization.js', () => ({ overrideJobActor: vi.fn() }));

const track = (title: string, artist: string, trackId?: string): RundownTrack => ({
    pluginId: 'deadair.spotify',
    externalId: title,
    title,
    artists: [artist],
    artist,
    ...(trackId === undefined ? {} : { trackId }),
});

const planned = (overrides: Partial<Segment> = {}): Segment =>
    ({ id: 'seg-1', kind: 'talkbreak', state: 'writing', label: 'Talk break', source: 'render', ...overrides }) as Segment;

/** A rotation with a break planted between the second and third record. */
const lineupWithBreak = async (segmentId = 'seg-1'): Promise<StationLineup> => {
    const lineup = new StationLineup({ name: 'Afternoons', mode: 'rotation', onEnd: 'extend', source: 'import' });
    lineup.append([track('Solid Air', 'John Martyn'), track('Pink Moon', 'Nick Drake')]);
    lineup.insertSegments([{ segmentId, atIndex: 1 }]);
    return lineup;
};

function harness(
    options: {
        segment?: Segment;
        lineup?: StationLineup;
        /** The next show the concert service knows of, by artist. */
        concerts?: Record<string, { artist: string; venue: string; city?: string; startsOn: string }>;
        /** The festivals the station holds, by id. */
        festivals?: Record<string, Festival>;
        written?: unknown;
        wrote?: boolean;
        historyThrows?: boolean;
        /** What the station knows about the records either side, keyed by track id. */
        facts?: Map<string, string[]>;
        factsThrow?: boolean;
        /** What `factForBreak` answers, for a presenter at `always`. */
        fact?: { trackId: string; fact: string };
        /** The album `name_key`s the catalog holds under several artists, or a throw for a failed read. */
        spanning?: string[] | 'throws';
        /** The persona on air, for the one test about handing it to the writers. */
        persona?: Persona;
        /** The regular host a guest sits in for, for the tests about saying whose show it is. */
        regular?: Persona;
        /** Tonight's co-hosts, as the roster reads them, for the tests about who speaks. */
        coHosts?: Persona[];
        /** When each persona was last heard, for the rotation. */
        heard?: Map<string, number>;
        /** What that character has accumulated, for the tests about carrying and resting it. */
        notebook?: { trait: readonly string[]; said: readonly string[] };
        /** One of that character's own stories, for the tests about the rung and the rest. */
        story?: PersonaStoryForPrompt;
        /** The operator's talk direction, held until `endsAt`, for the tests about who hears it and when. */
        direction?: { words: string; endsAt: string };
        /** The request this break was made for, for the one test about handing its context over. */
        request?: StoredBreakRequest;
        /** What a bulletin has to report, for the one test about handing the stories over. */
        stories?: readonly BreakStory[];
        /** What the bulletin is ABOUT, once the source has resolved the band's category. */
        subject?: { key: string; label: string };
        /** What it is like outside, for the one test about handing a reading over. */
        weather?: SpokenWeather;
        /** What `WeatherSource` says the break is to stamp of the next few hours. */
        outlookSaid?: OutlookSaid;
        /** What the day is where the station is, for the tests about telling a presenter and holding the break to it. */
        occasion?: { words: string; validFrom: number; validUntil: number; mood?: string };
        /** What happened on the date, for the one test about handing the day over. */
        almanac?: StationAlmanac;
        trivia?: TriviaFact[];
        /** The programmes either side of a changeover, for the one test about handing them over. */
        changeover?: BreakChangeover;
        /** What this broadcast has played, for the tests about the writer's memory of the show. */
        played?: readonly { title: string; artist: string }[];
        /** What the installed engine can perform, for the tests about handing that to the writers. */
        cues?: readonly SpeechCue[];
        /** The readings the installed engine can perform, for the tests about offering one. */
        deliveries?: readonly SpeechDelivery[];
        /** What the station has already said this broadcast. */
        said?: readonly string[];
        /**
         * The same, as the history table holds it: one written attempt per segment, newest first. Read
         * in place of {@link said} when given, and filtered as the query is, for the tests about which
         * break's words are left out.
         */
        attempts?: readonly { segmentId?: string; script: string }[];
        /** What the station said in the last hour OUTSIDE this broadcast, for the carry-over across a boundary. */
        saidBefore?: readonly string[];
        /** Present and `undefined` for the off-air case, which falls back to the per-kind read. */
        broadcastId?: string;
        /** For the one test that proves a broken history read still produces a break. */
        spokenThrows?: boolean;
        /** What the presenting character said in the last hour, in breaks of this kind. */
        saidByMe?: readonly string[] | Error;
        /** The records the last hour's breaks were written around, or a throw for a failed read. */
        recordsAround?: readonly { title: string; artist: string }[] | Error;
        /** What is on the presenting character's soundboard. Empty for every test that is not about one. */
        pads?: { name: string }[];
        /** How long since the station last made a noise, which is what the floor's spacing reads. */
        breaksSincePad?: number;
        /** Whether one of the last few talk breaks hit a pad, which is what withholds the rack from the model. */
        padInLastBreaks?: boolean | Error;
        /** Which writer produced the words, since the floor's pad applies only to the station's own. */
        writer?: string;
        /** Settings as the STRINGS a config layer actually holds. See the off-case assertions. */
        settings?: Record<string, string>;
        /** Episodes of somebody else's programme the order holds, as their segment rows. */
        programmes?: Segment[];
        /** Where the singing starts on each record, keyed by track id, for the talk-up budget. */
        vocalMarkers?: Record<string, VocalMarkers>;
        /** What each record is about, keyed by track id. */
        subjects?: Map<string, string>;
        /** Each record's lyric, keyed by track id, for the guard. */
        lyricTexts?: Map<string, string>;
        /** Whether a talk break already introduced the record just finished by name. */
        introduced?: boolean;
    } = {},
) {
    const segments = {
        claimForWrite: vi.fn(async () => ('segment' in options ? options.segment : planned())),
        // Read only for a segment the order does not hold, which is how the job tells a break that
        // is early from one that is deliberately waiting for its audio before it takes a slot.
        findById: vi.fn(async () => ('segment' in options ? options.segment : planned())),
        recentScripts: vi.fn(async () => []),
        writeScript: vi.fn(async () => options.wrote ?? true),
        breaksSincePad: vi.fn(async () => options.breaksSincePad ?? 0),
        padInLastBreaks: vi.fn(async (_kind: string, _count: number) => {
            if (options.padInLastBreaks instanceof Error) throw options.padInLastBreaks;
            return options.padInLastBreaks ?? false;
        }),
        lastSpokenBy: vi.fn(async () => options.heard ?? new Map<string, number>()),
        introduced: vi.fn(async (_kind: string, _itemId: string) => options.introduced ?? false),
        markFailed: vi.fn(async () => {}),
        // Read only for an order that carries a programme, which none of these do unless a test says.
        findByIds: vi.fn(
            async (ids: readonly string[]) => new Map((options.programmes ?? []).filter(row => ids.includes(row.id)).map(row => [row.id, row])),
        ),
    };
    const lineups = { load: vi.fn(async () => options.lineup) };
    // What a break was asked for, for one that came from a request. Read only when the segment names
    // one, so an ordinary planted break never reaches this.
    const requests = { findById: vi.fn(async () => options.request) };
    const history = {
        recordAll: vi.fn(async (_writes: readonly ScriptWrite[]) => options.historyThrows && Promise.reject(new Error('the history table is gone'))),
        spokenDuring: vi.fn(async (_broadcastId: string, _limit: number, excludingSegment?: string) =>
            options.spokenThrows === true
                ? Promise.reject(new Error('the history table is gone'))
                : options.attempts !== undefined
                  ? options.attempts
                        .filter(attempt => attempt.segmentId === undefined || attempt.segmentId !== excludingSegment)
                        .map(attempt => attempt.script)
                  : (options.said ?? []),
        ),
        // Empty unless a test says, which is the state every assertion above this file's memory tests
        // was written against: a list topped up from nowhere is the list it was.
        spokenSince: vi.fn(async (_withinMs: number, _limit: number, _excluding?: string, _excludingSegment?: string) => options.saidBefore ?? []),
        // Empty unless a test says, and never asked for a station presenting as nobody.
        recordsAround: vi.fn(async (_withinMs: number, _limit: number) =>
            options.recordsAround instanceof Error ? Promise.reject(options.recordsAround) : (options.recordsAround ?? []),
        ),
        spokenBy: vi.fn(async (_personaKey: string, _withinMs: number, _limit: number, _options?: { kind?: string; excludingSegment?: string }) =>
            options.saidByMe instanceof Error ? Promise.reject(options.saidByMe) : (options.saidByMe ?? []),
        ),
    };
    const wrote = (script: string, label: string, writer: string) => ({
        written: { script, label },
        writer,
        attempts: [{ writer, outcome: 'written', written: { script, label }, durationMs: 1 }],
    });
    const writers = {
        write: vi.fn(async () => options.written ?? wrote('talking', 'Talk break: one into two', options.writer ?? 'deterministic')),
        writersFor: vi.fn(() => ['model', 'deterministic']),
    };
    const enrichment = {
        // The test's facts are plain sentences; a sentence that names its claim (`claim:<id>:<text>`)
        // comes back as that stored claim, so a test about the break's evidence can say which it was handed.
        offeredFactsForTracks: vi.fn(async (_ids: readonly string[], _rotate?: number) =>
            options.factsThrow
                ? Promise.reject(new Error('the enrichment tables are gone'))
                : new Map([...(options.facts ?? new Map<string, string[]>())].map(([id, lines]) => [id, lines.map(offered)])),
        ),
        factForBreak: vi.fn(async (_previous: string | undefined, _next: string | undefined, _rotate?: number) =>
            options.factsThrow ? Promise.reject(new Error('the enrichment tables are gone')) : options.fact,
        ),
    };
    // Who the station is right now. `undefined` unless a test asks otherwise, because a station
    // that has chosen no persona is the state every assertion below was written against.
    const personas = {
        presentingFor: vi.fn(async () => options.persona),
        find: vi.fn(async (id: string) => (options.regular?.id === id ? options.regular : options.coHosts?.find(host => host.id === id))),
    };
    // A rack with nothing on it, which is what every persona in these tests has: `pads` answers `{}`
    // for an empty set, so the request is byte-identical to one built before soundboards existed.
    const pads = {
        onSet: vi.fn(async () => options.pads ?? []),
        named: vi.fn(async (_setKey: string, name: string) => (options.pads ?? []).find(pad => pad.name === name)),
        markUsed: vi.fn(async (_id: string) => {}),
    };
    // What that character has accumulated. Empty unless a test asks otherwise, and never read at all
    // for a station presenting as nobody — which is what the `personaKey === undefined` guard buys
    // and what most assertions here were written against.
    const notes = {
        forPrompt: vi.fn(async () => ({ notes: options.notebook ?? { trait: [], said: [] }, ids: options.notebook === undefined ? [] : ['n1'] })),
        markUsed: vi.fn(async () => {}),
    };
    // The character's own history. Named for the table rather than `stories`, which in this file
    // already means the headlines a bulletin reads. Nothing by default, which is every station until
    // somebody writes one down and the state every other assertion here was written against.
    const personaStories = {
        forPrompt: vi.fn(async () => (options.story === undefined ? undefined : { id: 's1', story: options.story })),
    };
    // The ledger behind that stamp (migration 0034), written on the same line while the two columns
    // are still the authority. Real enough to assert against, because "a carry is a row" is the
    // property this store exists for.
    const tellings = {
        replaceForSegment: vi.fn(async (_segmentId: string, _write: unknown) => {}),
        record: vi.fn(async (_write: unknown) => {}),
        markAired: vi.fn(async (_segmentId: string, _at: number) => {}),
    };
    // Which stored claims each break was handed (migration 0124), replaced on every write.
    const sources = { replaceForSegment: vi.fn(async (_segmentId: string, _handed: readonly unknown[]) => {}) };
    const jobs = { send: vi.fn(async () => {}) };
    const config = { get: vi.fn((key: string, fallback: string) => options.settings?.[key] ?? fallback) };
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
    // The feed's write side. Only a break that fell through to a second writer reaches it.
    const activity = { record: vi.fn(async (_event: Record<string, unknown>) => undefined) };
    // What a bulletin is written from. `undefined` for every kind that does not report, which is
    // every kind these assertions are about.
    const bulletin = {
        storiesFor: vi.fn(async (_kind: string, _context?: unknown, _now?: number) =>
            options.stories === undefined
                ? undefined
                : { stories: options.stories, ...(options.subject === undefined ? {} : { subject: options.subject }) },
        ),
    };
    // The bulletin's opposite number, for the kind that reports a place. `undefined` for every kind
    // these assertions are about, exactly as the bulletin is.
    const weather = {
        readingFor: vi.fn(async (_kind: string, _context?: unknown) =>
            options.weather === undefined
                ? undefined
                : {
                      reading: options.weather,
                      ...(options.subject === undefined ? {} : { subject: options.subject }),
                      ...(options.outlookSaid === undefined ? {} : { outlookSaid: options.outlookSaid }),
                  },
        ),
    };
    // The third source, for the kind that reads the date out. `undefined` for every kind these
    // assertions are about, exactly as the two above are.
    const trivia = {
        factsFor: vi.fn(async (kind: string) => (kind !== 'trivia' || options.trivia === undefined ? undefined : { trivia: options.trivia })),
    };
    const almanac = {
        entriesFor: vi.fn(async (_kind: string, _airsAt?: number) => (options.almanac === undefined ? undefined : { almanac: options.almanac })),
    };
    // The two programmes either side of a changeover. Answers nothing unless a test hands one over,
    // which is every break that is not a changeover.
    const changeovers = {
        changeoverFor: vi.fn(async (_kind: string, _context?: unknown, _persona?: unknown) => options.changeover),
    };
    // What this broadcast has played, for the writer's memory of the show it is presenting. Empty
    // unless a test asks otherwise, which is the state every other assertion here was written
    // against.
    const plays = { duringBroadcast: vi.fn(async () => options.played ?? []) };
    const lyricLabels = { subjectsForTracks: vi.fn(async () => options.subjects ?? new Map<string, string>()) };
    const lyricTexts = { textForDerivation: vi.fn(async () => options.lyricTexts ?? new Map<string, string>()) };
    const schedule = { inForce: vi.fn(async () => undefined) };
    const occasions = { on: vi.fn(async (_at: number) => options.occasion) };
    const vocalMarkers = {
        forTracks: vi.fn(
            async (ids: readonly string[]) =>
                new Map(ids.flatMap(id => (options.vocalMarkers?.[id] === undefined ? [] : [[id, options.vocalMarkers[id]!] as const]))),
        ),
    };
    // Whether a broadcast is on at all. Present by default, because a break being written is
    // overwhelmingly a break on a station that is airing — the `undefined` case has its own test.
    const identity = { current: vi.fn(() => ('broadcastId' in options ? options.broadcastId : 'broadcast-1')) };
    // What the installed engine can perform beyond reading. Nothing by default, which is the state of
    // every station whose speech plugin only reads words and the one every other assertion here was
    // written against.
    const speech = { cues: vi.fn(async () => options.cues ?? []), deliveries: vi.fn(async () => options.deliveries ?? []) };

    const floorWatch = { observe: vi.fn() };

    // The table's own rule: a direction is read against an instant and holds while it ends after it.
    const directions = {
        direction: vi.fn(async (at?: string) =>
            options.direction !== undefined && (at === undefined || Date.parse(options.direction.endsAt) > Date.parse(at))
                ? options.direction
                : undefined,
        ),
    };

    // The real builder over the same doubles, so every assertion about what a writer is handed
    // still goes through the code that hands it.
    const builder = new BreakRequestBuilder(
        segments as never,
        history as never,
        enrichment as never,
        bulletin as never,
        weather as never,
        almanac as never,
        trivia as never,
        changeovers as never,
        personas as never,
        pads as never,
        notes as never,
        personaStories as never,
        plays as never,
        vocalMarkers as never,
        lyricLabels as never,
        lyricTexts as never,
        schedule as never,
        occasions as never,
        identity as never,
        speech as never,
        config as never,
        logger as never,
        directions as never,
    );

    const concerts = { nextDate: vi.fn(async (artist: string) => options.concerts?.[artist]) };
    const festivals = { of: vi.fn(async (id: string | undefined) => (id === undefined ? undefined : options.festivals?.[id])) };
    const candidates = {
        albumTitlesAcrossArtists: vi.fn(async () => {
            if (options.spanning === 'throws') throw new Error('the catalog is away');
            return new Set(options.spanning ?? []);
        }),
    };

    const job = new WriteBreakJob(
        lineups as never,
        segments as never,
        requests as never,
        history as never,
        writers as never,
        builder,
        personas as never,
        pads as never,
        tellings as never,
        sources as never,
        candidates as never,
        concerts as never,
        festivals as never,
        activity as never,
        floorWatch as never,
        jobs as never,
        config as never,
        { id: 'job-1' } as never,
        {} as never,
        logger as never,
    );

    return {
        job,
        candidates,
        concerts,
        festivals,
        floorWatch,
        segments,
        pads,
        lineups,
        requests,
        history,
        writers,
        enrichment,
        personas,
        notes,
        personaStories,
        tellings,
        sources,
        jobs,
        logger,
        activity,
        bulletin,
        weather,
        changeovers,
        plays,
        identity,
        speech,
        lyricLabels,
        directions,
    };
}

/** A test's fact line as the enrichment read hands it over. See the `offeredFactsForTracks` double. */
function offered(line: string): { text: string; factId?: string } {
    const claim = /^claim:([^:]+):(.*)$/.exec(line);
    return claim === null ? { text: line } : { text: claim[2]!, factId: claim[1]! };
}

describe('WriteBreakJob', () => {
    it('writes the script and sends the render', async () => {
        const { job, segments, jobs } = harness({ lineup: await lineupWithBreak() });

        await job.run({ segmentId: 'seg-1' });

        expect(segments.writeScript).toHaveBeenCalledWith('seg-1', {
            script: 'talking',
            label: 'Talk break: one into two',
            writer: 'deterministic',
            // Always written, and empty for a break that hit nothing. It clears on a rewrite for
            // `claimsItemId`'s reason: a hit describes the words it was written beside.
            pads: [],
        });
        expect(jobs.send).toHaveBeenCalledWith('render.segment', { segmentId: 'seg-1' });
    });

    it('stamps what a weather break was given of the next few hours with its words', async () => {
        const outlookSaid: OutlookSaid = {
            place: 'Atlanta',
            notes: [{ kind: 'precipitation', word: 'rain', band: 'likely', onset: '2026-11-07T20:00:00.000Z' }],
        };
        const weather: SpokenWeather = {
            place: 'Atlanta',
            observedAt: '2026-11-07T19:00:00Z',
            units: 'metric',
            current: { condition: 'cloudy', words: 'cloudy' },
        };
        const { job, segments } = harness({ lineup: await lineupWithBreak(), segment: planned({ kind: 'weather' }), weather, outlookSaid });

        await job.run({ segmentId: 'seg-1' });

        expect(segments.writeScript).toHaveBeenCalledWith('seg-1', expect.objectContaining({ outlookSaid }));
    });

    it('tells the floor watch who wrote the break and which writers its kind has', async () => {
        const { job, floorWatch, writers } = harness({ lineup: await lineupWithBreak() });

        await job.run({ segmentId: 'seg-1' });

        expect(writers.writersFor).toHaveBeenCalledWith('talkbreak', 'model');
        expect(floorWatch.observe).toHaveBeenCalledWith(expect.objectContaining({ writer: 'deterministic' }), ['model', 'deterministic']);
    });

    it('asks the writers in the order the operator chose, and reads the floor watch’s list in that order', async () => {
        const { job, writers } = harness({ lineup: await lineupWithBreak(), settings: { [WRITER_ORDER_KEY]: 'station' } });

        await job.run({ segmentId: 'seg-1' });

        expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ kind: 'talkbreak' }), 'station');
        expect(writers.writersFor).toHaveBeenCalledWith('talkbreak', 'station');
    });

    it('hands the writers whoever is on air, and nothing when nobody is', async () => {
        // Read here rather than by any writer, for the reason the facts are: the character the
        // station is in is a property of the moment, and each binding uses a different half of it.
        const persona = { id: 'p-1', key: 'pirate', label: 'Pirate captain', style: 'a pirate captain', defaultHost: true } as Persona;
        const { job, writers } = harness({ lineup: await lineupWithBreak(), persona });

        await job.run({ segmentId: 'seg-1' });

        expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ persona }), 'model');

        const bare = harness({ lineup: await lineupWithBreak() });
        await bare.job.run({ segmentId: 'seg-1' });

        expect(bare.writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ persona: expect.anything() }), 'model');
    });

    describe('what the day is', () => {
        const AIRS = 1_700_000_000_000;
        const halloween = { words: 'Halloween', validFrom: AIRS - 1_000, validUntil: AIRS + 1_000 };

        it('tells the writers the day the break airs on, and not the mood, which is for the stretch to resolve', async () => {
            const { job, writers } = harness({
                lineup: await lineupWithBreak(),
                segment: planned({ airsAt: AIRS }),
                occasion: { ...halloween, mood: 'fear' },
            });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ occasion: halloween }), 'model');
        });

        it('tells them nothing on an ordinary day', async () => {
            const { job, writers } = harness({ lineup: await lineupWithBreak(), segment: planned({ airsAt: AIRS }) });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ occasion: expect.anything() }), 'model');
        });

        it('tells them nothing when the break does not yet know when it airs', async () => {
            const { job, writers } = harness({ lineup: await lineupWithBreak(), occasion: halloween });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ occasion: expect.anything() }), 'model');
        });

        it('holds a model break to the day, whatever its words said', async () => {
            const { job, segments } = harness({
                lineup: await lineupWithBreak(),
                segment: planned({ airsAt: AIRS }),
                occasion: halloween,
                writer: 'model',
            });

            await job.run({ segmentId: 'seg-1' });

            expect(segments.writeScript).toHaveBeenCalledWith(
                'seg-1',
                expect.objectContaining({ claimsTime: { from: halloween.validFrom, until: halloween.validUntil } }),
            );
        });

        it("leaves a break from the station's own words to say what it said", async () => {
            const { job, segments, writers } = harness({ lineup: await lineupWithBreak(), segment: planned({ airsAt: AIRS }), occasion: halloween });
            const written = { script: 'That one still holds up.', label: 'Talk' };
            writers.write.mockResolvedValueOnce({
                written,
                writer: 'deterministic',
                attempts: [{ writer: 'deterministic', outcome: 'written', written, durationMs: 1 }],
            });

            await job.run({ segmentId: 'seg-1' });

            expect((segments.writeScript.mock.calls as unknown as unknown[][])[0]![1]).not.toHaveProperty('claimsTime');
        });
    });

    it('hands the writers what a requested break is about, and asks nothing for a planted one', async () => {
        // Read off the row rather than carried in the payload, for the reason the neighbours are: a
        // job re-sent after a restart has to be able to find out what it is writing about.
        const context = { headline: 'the bridge is shut' };
        const { job, writers, requests } = harness({
            lineup: await lineupWithBreak(),
            segment: planned({ requestId: 'req-1' }),
            request: { id: 'req-1', kind: 'news', urgency: 'interrupt', source: 'operator', state: 'pending', context },
        });

        await job.run({ segmentId: 'seg-1' });

        expect(requests.findById).toHaveBeenCalledWith('req-1');
        expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ context }), 'model');

        // The station's own planted break, which is most of them: no request, so no read at all.
        const planted = harness({ lineup: await lineupWithBreak() });
        await planted.job.run({ segmentId: 'seg-1' });

        expect(planted.requests.findById).not.toHaveBeenCalled();
        expect(planted.writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ context: expect.anything() }), 'model');
    });

    describe('what the records are about', () => {
        const withTrackIds = async () => {
            const lineup = new StationLineup({ name: 'Afternoons', mode: 'rotation', onEnd: 'extend', source: 'import' });
            lineup.append([track('Solid Air', 'John Martyn', 't-solid'), track('Pink Moon', 'Nick Drake', 't-pink')]);
            lineup.insertSegments([{ segmentId: 'seg-1', atIndex: 1 }]);
            return lineup;
        };
        const on = { [ABOUT_THE_RECORD_KEYS.enabled]: 'true' };

        it('shows the writer each subject and hands the guard the words, never the prompt', async () => {
            const { job, writers } = harness({
                lineup: await withTrackIds(),
                subjects: new Map([['t-pink', 'Watching the night sky arrive for everyone.']]),
                lyricTexts: new Map([['t-pink', 'Pink, pink, pink, pink moon\nSaw it written and I saw it say']]),
                settings: on,
            });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(
                expect.objectContaining({
                    next: expect.objectContaining({ about: 'Watching the night sky arrive for everyone.' }),
                    lyricLines: ['Pink, pink, pink, pink moon', 'Saw it written and I saw it say'],
                }),
                'model',
            );
        });

        it('withholds the subject of a record with an explicit copy on a station that speaks clean', async () => {
            const { job, lyricLabels } = harness({ lineup: await withTrackIds(), settings: { ...on, 'rotation.advisory': 'prefer-clean' } });

            await job.run({ segmentId: 'seg-1' });

            expect(lyricLabels.subjectsForTracks).toHaveBeenCalledWith(['t-solid', 't-pink'], { withholdExplicit: true });
        });

        it('shows every subject on a station that plays the explicit copy, which is the default', async () => {
            const { job, lyricLabels } = harness({ lineup: await withTrackIds(), settings: on });

            await job.run({ segmentId: 'seg-1' });

            expect(lyricLabels.subjectsForTracks).toHaveBeenCalledWith(['t-solid', 't-pink'], { withholdExplicit: false });
        });

        // On 2026-11-11 the break into a record and the break out of it both said what it was about,
        // nine minutes apart and in different words, which the repeat guard cannot see.
        it('does not show the record just finished its subject again once a break introduced it', async () => {
            const lineup = await withTrackIds();
            const { job, writers, segments } = harness({
                lineup,
                subjects: new Map([
                    ['t-solid', 'Holding on to somebody through anything.'],
                    ['t-pink', 'Watching the night sky arrive for everyone.'],
                ]),
                introduced: true,
                settings: on,
            });

            await job.run({ segmentId: 'seg-1' });

            expect(segments.introduced).toHaveBeenCalledWith('talkbreak', lineup.all()[0]!.id);
            expect(writers.write).toHaveBeenCalledWith(
                expect.objectContaining({
                    previous: expect.not.objectContaining({ about: expect.anything() }),
                    next: expect.objectContaining({ about: 'Watching the night sky arrive for everyone.' }),
                }),
                'model',
            );
        });

        it('shows the record just finished its subject when nothing introduced it', async () => {
            const { job, writers } = harness({
                lineup: await withTrackIds(),
                subjects: new Map([['t-solid', 'Holding on to somebody through anything.']]),
                settings: on,
            });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(
                expect.objectContaining({ previous: expect.objectContaining({ about: 'Holding on to somebody through anything.' }) }),
                'model',
            );
        });

        it('shows nothing with the switch stored as the string false', async () => {
            const { job, writers } = harness({
                lineup: await withTrackIds(),
                subjects: new Map([['t-pink', 'About the moon.']]),
                settings: { [ABOUT_THE_RECORD_KEYS.enabled]: 'false' },
            });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ lyricLines: expect.anything() }), 'model');
            expect(writers.write).toHaveBeenCalledWith(
                expect.objectContaining({ next: expect.not.objectContaining({ about: expect.anything() }) }),
                'model',
            );
        });
    });

    describe('the end of the record just finished', () => {
        // The singing on 'Solid Air' stops at 190s and the record is measured to end at 200s, so with
        // the default room, the duck's ramp and the cue's lag, 20 words fit over its ending.
        const sung: VocalMarkers = { kind: 'ranges', onsetMs: 15_000, endMs: 190_000, ranges: [] };
        const measuredLineup = () => {
            const lineup = new StationLineup({ name: 'Afternoons', mode: 'rotation', onEnd: 'extend', source: 'import' });
            lineup.append([
                { ...track('Solid Air', 'John Martyn', 't-solid'), cueInMs: 0, cueOutMs: 200_000 },
                track('Pink Moon', 'Nick Drake', 't-pink'),
            ]);
            lineup.insertSegments([{ segmentId: 'seg-1', atIndex: 1 }]);
            return lineup;
        };

        it('tells a talk link how many words fit over it, when talking over an end is on', async () => {
            const { job, writers } = harness({
                lineup: measuredLineup(),
                vocalMarkers: { 't-solid': sung },
                settings: { [TALK_OUT_KEYS.enabled]: 'true' },
            });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ talkOut: { tailMs: 10_000, words: 20 } }), 'model');
        });

        it('says nothing with it off, stored as the string false', async () => {
            const { job, writers } = harness({
                lineup: measuredLineup(),
                vocalMarkers: { 't-solid': sung },
                settings: { [TALK_OUT_KEYS.enabled]: 'false' },
            });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ talkOut: expect.anything() }), 'model');
        });

        it('says nothing after a record nobody measured', async () => {
            const lineup = new StationLineup({ name: 'Afternoons', mode: 'rotation', onEnd: 'extend', source: 'import' });
            lineup.append([track('Solid Air', 'John Martyn', 't-solid'), track('Pink Moon', 'Nick Drake', 't-pink')]);
            lineup.insertSegments([{ segmentId: 'seg-1', atIndex: 1 }]);
            const { job, writers } = harness({ lineup, vocalMarkers: { 't-solid': sung }, settings: { [TALK_OUT_KEYS.enabled]: 'true' } });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ talkOut: expect.anything() }), 'model');
        });
    });

    describe('the intro of the record coming up', () => {
        // The singing on 'Pink Moon' starts fifteen seconds in. With the default room of a second
        // and a half, the duck's ramp and the cue clock's lag, 33 words fit in front of it.
        const sung: VocalMarkers = { kind: 'ranges', onsetMs: 15_000, endMs: 120_000, ranges: [] };
        const withTrackIds = async () => {
            const lineup = new StationLineup({ name: 'Afternoons', mode: 'rotation', onEnd: 'extend', source: 'import' });
            lineup.append([track('Solid Air', 'John Martyn', 't-solid'), track('Pink Moon', 'Nick Drake', 't-pink')]);
            lineup.insertSegments([{ segmentId: 'seg-1', atIndex: 1 }]);
            return lineup;
        };

        it('tells a talk link how many words fit over it, when talking up is on', async () => {
            const { job, writers } = harness({
                lineup: await withTrackIds(),
                vocalMarkers: { 't-pink': sung },
                settings: { [TALK_UP_KEYS.enabled]: 'true' },
            });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ talkUp: { runwayMs: 15_000, words: 33 } }), 'model');
        });

        it('says nothing with talking up off, stored as the string false', async () => {
            const { job, writers } = harness({
                lineup: await withTrackIds(),
                vocalMarkers: { 't-pink': sung },
                settings: { [TALK_UP_KEYS.enabled]: 'false' },
            });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ talkUp: expect.anything() }), 'model');
        });

        it('says nothing to a break that is not a link', async () => {
            const { job, writers } = harness({
                lineup: await withTrackIds(),
                segment: planned({ kind: 'news' }),
                vocalMarkers: { 't-pink': sung },
                settings: { [TALK_UP_KEYS.enabled]: 'true' },
            });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ talkUp: expect.anything() }), 'model');
        });

        it('says nothing to a link laid over a music bed, which never airs over a record', async () => {
            const { job, writers } = harness({
                lineup: await withTrackIds(),
                segment: planned({ bedSegmentId: 'bed-1' }),
                vocalMarkers: { 't-pink': sung },
                settings: { [TALK_UP_KEYS.enabled]: 'true' },
            });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ talkUp: expect.anything() }), 'model');
        });

        it('says nothing before a record whose singing it cannot place', async () => {
            const { job, writers } = harness({ lineup: await withTrackIds(), settings: { [TALK_UP_KEYS.enabled]: 'true' } });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ talkUp: expect.anything() }), 'model');
        });
    });

    // What a bulletin, a weather break or a welcome is refused for naming. Reported on a German
    // station whose every bulletin ended on ABBA, a record that had left the order, ahead of AC/DC.
    describe('the records recent breaks were about', () => {
        const order = (): StationLineup => {
            const lineup = new StationLineup({ name: 'Afternoons', mode: 'rotation', onEnd: 'extend', source: 'import' });
            lineup.append([track('Rock Me Amadeus', 'Falco'), track('Hells Bells', 'AC/DC')]);
            lineup.insertSegments([{ segmentId: 'seg-1', atIndex: 1 }]);
            return lineup;
        };
        const lately = [
            { title: 'Gimme! Gimme! Gimme!', artist: 'ABBA' },
            { title: 'Back In Black', artist: 'AC/DC' },
            { title: 'Rock Me Amadeus', artist: 'Falco' },
            { title: 'Jeanny', artist: 'Falco' },
            { title: 'Enjoy the Silence', artist: 'Depeche Mode' },
        ];

        it("hands a bulletin every one it was not given, leaving out its own records and their artists'", async () => {
            const { job, writers, history } = harness({ lineup: order(), segment: planned({ kind: 'news' }), recordsAround: lately });

            await job.run({ segmentId: 'seg-1' });

            expect(history.recordsAround).toHaveBeenCalledWith(60 * 60 * 1000, expect.any(Number));
            const [request] = writers.write.mock.calls[0] as unknown as [BreakWriteRequest];
            expect(request.next?.title).toBe('Hells Bells');
            expect(request.lately).toEqual([
                { title: 'Gimme! Gimme! Gimme!', artist: 'ABBA' },
                { title: 'Enjoy the Silence', artist: 'Depeche Mode' },
            ]);
        });

        it('reads them for a weather break as well', async () => {
            const { job, writers } = harness({ lineup: order(), segment: planned({ kind: 'weather' }), recordsAround: lately });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(
                expect.objectContaining({ lately: expect.arrayContaining([expect.objectContaining({ artist: 'ABBA' })]) }),
                'model',
            );
        });

        // A talk break is shown what the show played and may refer back to it.
        it('never reads them for a talk break', async () => {
            const { job, writers, history } = harness({ lineup: order(), recordsAround: lately });

            await job.run({ segmentId: 'seg-1' });

            expect(history.recordsAround).not.toHaveBeenCalled();
            expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ lately: expect.anything() }), 'model');
        });

        it('leaves them off when there is nothing to refuse, or the read fails', async () => {
            for (const recordsAround of [[{ title: 'Back In Black', artist: 'AC/DC' }], new Error('the history table is gone')]) {
                const { job, writers } = harness({ lineup: order(), segment: planned({ kind: 'news' }), recordsAround });

                await job.run({ segmentId: 'seg-1' });

                expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ lately: expect.anything() }), 'model');
            }
        });
    });

    it('hands over what the format clock asked a planted break to be about', async () => {
        // The other producer of a context, and it is a different fact rather than a fallback: a
        // request says why something asked for this break, and a band says what the station's own
        // clock wanted this one to cover. It rides the ROW because the words are asked for several
        // passes after the band claimed the slot.
        const { job, writers } = harness({
            lineup: await lineupWithBreak(),
            segment: planned({ kind: 'news', context: { topic: 'technology' } }),
        });

        await job.run({ segmentId: 'seg-1' });

        expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ context: { topic: 'technology' } }), 'model');
    });

    it('lets what asked for a break outrank what the clock planted it for', async () => {
        // Both, which happens when an operator asks for a bulletin at a slot a band already claimed.
        // The request is on top: a break that exists because something happened is described by that
        // thing first.
        const { job, writers } = harness({
            lineup: await lineupWithBreak(),
            segment: planned({ kind: 'news', requestId: 'req-1', context: { topic: 'technology' } }),
            request: {
                id: 'req-1',
                kind: 'news',
                urgency: 'next',
                source: 'operator',
                state: 'pending',
                context: { topic: 'world', headline: 'the bridge is shut' },
            },
        });

        await job.run({ segmentId: 'seg-1' });

        expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ context: { topic: 'world', headline: 'the bridge is shut' } }), 'model');
    });

    it('hands a bulletin the stories, against the moment it will actually air', async () => {
        const stories = [{ headline: 'Bridge reopens after four years.' }];
        const { job, writers, bulletin } = harness({
            lineup: await lineupWithBreak(),
            segment: planned({ kind: 'news', airsAt: 1_700_000_000_000 }),
            stories,
        });

        await job.run({ segmentId: 'seg-1' });

        // The slot's own time rather than now: a bulletin written a quarter of an hour early is
        // judged fresh against when it is heard, not against when it was written.
        expect(bulletin.storiesFor).toHaveBeenCalledWith('news', undefined, 1_700_000_000_000);
        expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ stories }), 'model');
    });

    it('says the half of the day but not the hour, which is what the setting defaults to', async () => {
        // The daypart survives a projection that runs early and the hour does not: one claims hours
        // and the other claims minutes. See `NAMES_THE_TIME_DEFAULT` for the measurement.
        const { job, writers } = harness({
            lineup: await lineupWithBreak(),
            segment: planned({ airsAt: 1_700_000_000_000 }),
        });

        await job.run({ segmentId: 'seg-1' });

        expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ clock: expect.anything() }), 'model');
        expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ dayPart: expect.anything() }), 'model');
    });

    it('hands the writer the mood stage the break airs in, and nothing for a broadcast with none', async () => {
        const moody = new StationLineup({ name: 'Evenings', mode: 'rotation', onEnd: 'extend', source: 'import', moods: ['comfort'] });
        moody.append([track('Solid Air', 'John Martyn'), track('Pink Moon', 'Nick Drake')]);
        moody.insertSegments([{ segmentId: 'seg-1', atIndex: 1 }]);
        const leaning = harness({ lineup: moody, segment: planned({ airsAt: 1_700_000_000_000 }) });

        await leaning.job.run({ segmentId: 'seg-1' });
        expect(leaning.writers.write).toHaveBeenCalledWith(expect.objectContaining({ mood: 'comfort' }), 'model');

        const plain = harness({ lineup: await lineupWithBreak(), segment: planned({ airsAt: 1_700_000_000_000 }) });
        await plain.job.run({ segmentId: 'seg-1' });
        expect(plain.writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ mood: expect.anything() }), 'model');
    });

    it('names the hour once an operator switches it back on', async () => {
        const { job, writers } = harness({
            lineup: await lineupWithBreak(),
            segment: planned({ airsAt: 1_700_000_000_000 }),
            settings: { 'station.namesTheTime': 'true' },
        });

        await job.run({ segmentId: 'seg-1' });

        expect(writers.write).toHaveBeenCalledWith(
            expect.objectContaining({ clock: expect.objectContaining({ words: expect.any(String) }) }),
            'model',
        );
    });

    it('reads the switch as the STRING a config layer actually holds', async () => {
        // `config.get(key, false)` answers `'false'`, which is truthy. Handing a real boolean here
        // would pass either way and prove nothing.
        const { job, writers } = harness({
            lineup: await lineupWithBreak(),
            segment: planned({ airsAt: 1_700_000_000_000 }),
            settings: { 'station.namesTheTime': 'false' },
        });

        await job.run({ segmentId: 'seg-1' });

        expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ clock: expect.anything() }), 'model');
    });

    it('hands over what the bulletin turned out to be about, resolved rather than as a key', async () => {
        // The writers are handed a SUBJECT and never the raw context: the label is what a bulletin
        // says out loud, and resolving it in one place is what keeps the model binding and the floor
        // from resolving it differently.
        const { job, writers } = harness({
            lineup: await lineupWithBreak(),
            segment: planned({ kind: 'news', context: { topic: 'technology' } }),
            stories: [{ headline: 'Chip plant reopens.' }],
            subject: { key: 'technology', label: 'Technology' },
        });

        await job.run({ segmentId: 'seg-1' });

        expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ subject: { key: 'technology', label: 'Technology' } }), 'model');
    });

    it('hands a changeover the two programmes, compared against the host it will be written under', async () => {
        const changeover: BreakChangeover = { outgoingShow: 'Breakfast', incomingShow: 'Afternoons' };
        const { job, writers, changeovers } = harness({
            lineup: await lineupWithBreak(),
            segment: planned({ kind: 'changeover', context: { outgoingShow: 'Breakfast', incomingShow: 'Afternoons' } }),
            changeover,
        });

        await job.run({ segmentId: 'seg-1' });

        // The context off the row, and the presenter the job already resolved: whether the outgoing
        // host is somebody else is a comparison against the character this break is written under.
        expect(changeovers.changeoverFor).toHaveBeenCalledWith('changeover', { outgoingShow: 'Breakfast', incomingShow: 'Afternoons' }, undefined);
        expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ changeover }), 'model');
    });

    it('hands no stories at all to a kind that does not report', async () => {
        // `undefined` from the source is what keeps the branch about news inside a file about news.
        const { job, writers } = harness({ lineup: await lineupWithBreak() });

        await job.run({ segmentId: 'seg-1' });

        expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ stories: expect.anything() }), 'model');
    });

    it('asks who is presenting THIS broadcast, not who the station is', async () => {
        // A show names its host and the station names its default. Resolving that in one place is
        // what stops the break writer and the record chooser disagreeing about who is on.
        const lineup = new StationLineup({ name: 'Tonight', mode: 'rotation', onEnd: 'extend', source: 'import', personaId: 'p-tonight' });
        lineup.append([track('Solid Air', 'John Martyn'), track('Pink Moon', 'Nick Drake')]);
        lineup.insertSegments([{ segmentId: 'seg-1', atIndex: 1 }]);
        const { job, personas } = harness({ lineup });

        await job.run({ segmentId: 'seg-1' });

        expect(personas.presentingFor).toHaveBeenCalledWith('talkbreak', 'p-tonight');
    });

    describe('a show with co-hosts', () => {
        const ozzy = { id: 'ozzy', key: 'ozzysghost', label: "Ozzy's Ghost", djName: "Ozzy's Ghost", kinds: ['host' as const] } as Persona;
        const lemmy = {
            id: 'lemmy',
            key: 'lemmy',
            label: "Lemmy's Ghost",
            djName: "Lemmy's Ghost",
            kinds: ['host' as const],
            voice: 'lemmy',
        } as Persona;
        const show = (): StationLineup => {
            const lineup = new StationLineup({
                name: 'The Boneyard',
                mode: 'rotation',
                onEnd: 'extend',
                source: 'import',
                personaId: 'ozzy',
                coHostPersonaIds: ['lemmy'],
            });
            lineup.append([track('Iron Man', 'Black Sabbath'), track('Ace of Spades', 'Motörhead')]);
            lineup.insertSegments([{ segmentId: 'seg-1', atIndex: 1 }]);
            return lineup;
        };

        it('gives a talk break to whoever was heard least recently, and tells them who else is on', async () => {
            const { job, writers } = harness({
                lineup: show(),
                persona: ozzy,
                coHosts: [lemmy],
                heard: new Map([
                    ['ozzy', 200],
                    ['lemmy', 100],
                ]),
            });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ persona: lemmy, coPresenters: ["Ozzy's Ghost"] }), 'model');
        });

        it('keeps a talk break with the lead when nobody has been heard yet', async () => {
            const { job, writers } = harness({ lineup: show(), persona: ozzy, coHosts: [lemmy] });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ persona: ozzy, coPresenters: ["Lemmy's Ghost"] }), 'model');
        });

        it('leaves every other kind of break with the lead, who still knows who is beside them', async () => {
            const { job, writers } = harness({
                lineup: show(),
                persona: ozzy,
                coHosts: [lemmy],
                heard: new Map([
                    ['ozzy', 200],
                    ['lemmy', 100],
                ]),
                segment: planned({ kind: 'welcome' }),
            });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ persona: ozzy, coPresenters: ["Lemmy's Ghost"] }), 'model');
        });

        // The newsreader may present as well. Whether a break is shared round is a question about the
        // BREAK: their bulletin is theirs alone, and their talk breaks pass round like anybody's.
        describe('led by a host who also reads the news', () => {
            const anchor = { ...ozzy, kinds: ['host' as const, 'newsreader' as const] } as Persona;

            it('shares their talk breaks with the co-hosts', async () => {
                const { job, writers } = harness({
                    lineup: show(),
                    persona: anchor,
                    coHosts: [lemmy],
                    heard: new Map([
                        ['ozzy', 200],
                        ['lemmy', 100],
                    ]),
                });

                await job.run({ segmentId: 'seg-1' });

                expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ persona: lemmy, coPresenters: ["Ozzy's Ghost"] }), 'model');
            });

            it('reads their bulletin alone, with nobody beside them', async () => {
                const { job, writers } = harness({ lineup: show(), persona: anchor, coHosts: [lemmy], segment: planned({ kind: 'news' }) });

                await job.run({ segmentId: 'seg-1' });

                const asked = (writers.write as unknown as { mock: { calls: [{ persona?: Persona; coPresenters?: string[] }][] } }).mock
                    .calls[0]?.[0];
                expect(asked?.persona).toBe(anchor);
                expect(asked?.coPresenters ?? []).toEqual([]);
            });
        });
    });

    describe('a guest host sitting in', () => {
        const guestNight = (): StationLineup => {
            const lineup = new StationLineup({
                name: 'The Boneyard',
                mode: 'rotation',
                onEnd: 'extend',
                source: 'import',
                placedBy: 'schedule',
                personaId: 'rockzo',
                regularPersonaId: 'ozzy',
            });
            lineup.append([track('Iron Man', 'Black Sabbath'), track('Ace of Spades', 'Motörhead')]);
            lineup.insertSegments([{ segmentId: 'seg-1', atIndex: 1 }]);
            return lineup;
        };
        const rockzo = { id: 'rockzo', key: 'rockzo', label: 'Dr. Rockzo', kinds: ['host' as const] } as Persona;
        const ozzy = { id: 'ozzy', key: 'ozzysghost', label: "Ozzy's Ghost", djName: "Ozzy's Ghost", kinds: ['host' as const] } as Persona;

        it('tells the writers whose show it is, by on-air name', async () => {
            const { job, writers } = harness({ lineup: guestNight(), persona: rockzo, regular: ozzy });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(
                expect.objectContaining({ sittingInFor: { name: "Ozzy's Ghost", show: 'The Boneyard' } }),
                'model',
            );
        });

        it('says nothing of it for a bulletin the newsreader reads', async () => {
            const reader = { id: 'reader', key: 'newsreader', label: 'Newsreader', kinds: ['newsreader' as const] } as Persona;
            const { job, writers } = harness({ lineup: guestNight(), persona: reader, regular: ozzy });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ sittingInFor: expect.anything() }), 'model');
        });
    });

    it("hands the writers this character's notebook, and rests what it took", async () => {
        // Rested HERE rather than inside a writer, so the rotation belongs to the moment: a model
        // that declined and a floor that could not read a note either way have between them still
        // used this character's turn, which is the only reading that makes the cooldown mean
        // anything.
        const persona = { id: 'p-1', key: 'pirate', label: 'Pirate captain', style: 'a pirate captain', defaultHost: true } as Persona;
        const notebook = { trait: ['has taken to calling the listener a shipmate'], said: ['called Booker T. the tightest band alive'] };
        const { job, writers, notes } = harness({ lineup: await lineupWithBreak(), persona, notebook });

        await job.run({ segmentId: 'seg-1' });

        expect(notes.forPrompt).toHaveBeenCalledWith('pirate');
        expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ notebook }), 'model');
        expect(notes.markUsed).toHaveBeenCalledWith(['n1']);
    });

    it('reads no notebook at all for a station presenting as nobody', async () => {
        // The state every fresh install is in, and the one every other assertion here was written
        // against: no persona means no key to look one up by, so the read never happens.
        const { job, writers, notes } = harness({ lineup: await lineupWithBreak() });

        await job.run({ segmentId: 'seg-1' });

        expect(notes.forPrompt).not.toHaveBeenCalled();
        expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ notebook: expect.anything() }), 'model');
    });

    it('writes the break anyway when the notebook cannot be read', async () => {
        // Best-effort, exactly like the facts and the broadcast's memory beside it. Nothing about a
        // notebook is worth a silent slot.
        const persona = { id: 'p-1', key: 'pirate', label: 'Pirate captain', style: 'a pirate captain', defaultHost: true } as Persona;
        const { job, segments, notes, logger } = harness({ lineup: await lineupWithBreak(), persona });
        notes.forPrompt.mockRejectedValueOnce(new Error('the database is away'));

        await job.run({ segmentId: 'seg-1' });

        expect(segments.writeScript).toHaveBeenCalled();
        expect(logger.warn).toHaveBeenCalled();
    });

    // The character's own history, which is the one piece of material here whose ROTATION and whose
    // gate are the same decision: reading a story is what spends it, so a rung consulted anywhere
    // else would leave the store reporting tellings nobody heard.
    describe("one of the character's own stories", () => {
        const persona = (storytelling?: 'never' | 'occasionally' | 'often') =>
            ({
                id: 'p-1',
                key: 'conspiracy',
                kinds: ['host'],
                label: 'Overnight host',
                style: 'an overnight host',
                defaultHost: true,
                ...(storytelling === undefined ? {} : { storytelling }),
            }) as Persona;
        const story: PersonaStoryForPrompt = {
            title: 'The Barstow lights',
            story: 'You saw three lights over the desert.',
            details: [],
            timesTold: 0,
        };
        /** The same rotation with both records catalogued, so there is something to know about them. */
        const catalogued = (): StationLineup => {
            const lineup = new StationLineup({ name: 'Afternoons', mode: 'rotation', onEnd: 'extend', source: 'import' });
            lineup.append([track('Solid Air', 'John Martyn', 'track-a'), track('Pink Moon', 'Nick Drake', 'track-b')]);
            lineup.insertSegments([{ segmentId: 'seg-1', atIndex: 1 }]);
            return lineup;
        };

        const knownRecords = new Map([
            ['track-a', ['John Martyn was born in New Malden in 1948.']],
            ['track-b', ['Recorded over two nights.']],
        ]);

        it('hands one over on a talk break, and spends it in the ledger', async () => {
            const { job, writers, personaStories, tellings } = harness({ lineup: await lineupWithBreak(), persona: persona('often'), story });

            await job.run({ segmentId: 'seg-1' });

            // The gap rides along because which story is ELIGIBLE now depends on when this one was
            // last carried, which the store cannot know on its own. See `nextThread`.
            expect(personaStories.forPrompt).toHaveBeenCalledWith('conspiracy', { now: expect.any(Number), gapMs: expect.any(Number) });
            expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ story }), 'model');
            // The ledger IS the spend now: `markTold` and the two columns behind it are gone, so
            // there is one writer of this fact rather than two that could disagree.
            expect(tellings.replaceForSegment).toHaveBeenCalledWith('seg-1', expect.objectContaining({ storyId: 's1' }));
        });

        // A story is spent by being TOLD, not by being read. What is pinned here is the ordering:
        // the row is written only once a script has won, it carries the writer's own read-back, and
        // a break that never became this segment's script spends nothing at all.
        it('records the carry in the ledger, keyed on the segment that carried it', async () => {
            const { job, tellings } = harness({ lineup: await lineupWithBreak(), persona: persona('often'), story });

            await job.run({ segmentId: 'seg-1' });

            expect(tellings.replaceForSegment).toHaveBeenCalledWith(
                'seg-1',
                expect.objectContaining({ personaKey: 'conspiracy', storyId: 's1', source: 'break', mode: 'offered' }),
            );
        });

        it('takes the writer’s word for whether the story went out, and keeps what it said', async () => {
            const { job, tellings, writers } = harness({ lineup: await lineupWithBreak(), persona: persona('often'), story });
            writers.write.mockResolvedValueOnce({
                written: { script: 'Three lights over the desert, and nobody believed me.', label: 'Talk break', toldStory: true },
                writer: 'model',
                attempts: [],
            });

            await job.run({ segmentId: 'seg-1' });

            expect(tellings.replaceForSegment).toHaveBeenCalledWith(
                'seg-1',
                expect.objectContaining({ told: true, said: 'Three lights over the desert, and nobody believed me.' }),
            );
        });

        it('records a carry the writer ignored as untold, and keeps none of its words', async () => {
            // The ordinary outcome of an OFFER, and the reason the rotation and a story's progress
            // are two different reads of this table.
            const { job, tellings, writers } = harness({ lineup: await lineupWithBreak(), persona: persona('often'), story });
            writers.write.mockResolvedValueOnce({
                written: { script: 'Something else entirely.', label: 'Talk break' },
                writer: 'template',
                attempts: [],
            });

            await job.run({ segmentId: 'seg-1' });

            const written = tellings.replaceForSegment.mock.calls[0]?.[1] as { told: boolean; said?: string };
            expect(written.told).toBe(false);
            expect(written.said).toBeUndefined();
        });

        it('spends nothing when something else claimed the segment first', async () => {
            // The break was written and then lost the row. The story it chose is still owed to
            // whatever does air there, which is exactly what spending at selection got wrong.
            const { job, tellings, personaStories, segments } = harness({ lineup: await lineupWithBreak(), persona: persona('often'), story });
            segments.writeScript.mockResolvedValueOnce(false);

            await job.run({ segmentId: 'seg-1' });

            expect(tellings.replaceForSegment).not.toHaveBeenCalled();
            expect(tellings.replaceForSegment).not.toHaveBeenCalled();
        });

        it('spends nothing when no writer produced anything', async () => {
            const { job, tellings, personaStories, writers } = harness({ lineup: await lineupWithBreak(), persona: persona('often'), story });
            // What the registry answers when every writer declined: attempts, and no words.
            writers.write.mockResolvedValueOnce({ attempts: [{ writer: 'model', reason: 'declined' }], reason: 'nothing wrote this talkbreak' });

            await job.run({ segmentId: 'seg-1' });

            expect(tellings.replaceForSegment).not.toHaveBeenCalled();
            expect(tellings.replaceForSegment).not.toHaveBeenCalled();
        });

        it('writes the break anyway when the ledger cannot be written', async () => {
            const { job, segments, tellings, logger } = harness({ lineup: await lineupWithBreak(), persona: persona('often'), story });
            tellings.replaceForSegment.mockRejectedValueOnce(new Error('the database is away'));

            await job.run({ segmentId: 'seg-1' });

            expect(segments.writeScript).toHaveBeenCalled();
            expect(logger.warn).toHaveBeenCalled();
        });

        it('clears the segment rather than leaving a stale telling on it', async () => {
            const { job, tellings } = harness({ lineup: await lineupWithBreak(), persona: persona('never'), story });

            await job.run({ segmentId: 'seg-1' });

            // Not "writes nothing": a break REWRITTEN into one that carries no story has to take the
            // previous attempt's row with it, or the aired edge stamps a telling that never went out.
            // That is the case an upsert cannot express, and the reason this call is unconditional.
            expect(tellings.replaceForSegment).toHaveBeenCalledWith('seg-1', undefined);
        });

        it('reads none at all at "never", so nothing is spent', async () => {
            const { job, writers, personaStories, tellings } = harness({ lineup: await lineupWithBreak(), persona: persona('never'), story });

            await job.run({ segmentId: 'seg-1' });

            expect(personaStories.forPrompt).not.toHaveBeenCalled();
            // Cleared rather than untouched: this break won its segment carrying no story, and a
            // rewrite has to take the previous attempt's row with it.
            expect(tellings.replaceForSegment).toHaveBeenCalledWith('seg-1', undefined);
            expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ story: expect.anything() }), 'model');
        });

        // The default rung, and the moment it fires in is the one the prompt would otherwise answer
        // with a prohibition and nothing else — which is where the invented pressing plants came
        // from when it was measured.
        it('offers one by default only where the station knows nothing about the records', async () => {
            const silent = harness({ lineup: await lineupWithBreak(), persona: persona(), story });
            const known = harness({ lineup: catalogued(), persona: persona(), story, facts: knownRecords });

            await silent.job.run({ segmentId: 'seg-1' });
            await known.job.run({ segmentId: 'seg-1' });

            expect(silent.writers.write).toHaveBeenCalledWith(expect.objectContaining({ story }), 'model');
            expect(known.writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ story: expect.anything() }), 'model');
            // And nothing was spent on the break that never carried one, which is the whole reason
            // this rung is read here rather than where the prompt is built.
            expect(known.tellings.replaceForSegment).toHaveBeenCalledWith('seg-1', undefined);
        });

        it('offers none by default to a presenter never handed the notes, when the station knew something', async () => {
            // The notes are withheld from the prompt, and that must not read as the station knowing
            // nothing: a story would then fill every link the presenter was kept from the facts on.
            const { job, writers } = harness({
                lineup: catalogued(),
                persona: { ...persona(), trivia: 'never' } as Persona,
                story,
                facts: knownRecords,
            });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ story: expect.anything() }), 'model');
        });

        it('offers one at "often" even where both records carry notes', async () => {
            const { job, writers } = harness({ lineup: catalogued(), persona: persona('often'), story, facts: knownRecords });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ story }), 'model');
        });

        it('reads none for a station presenting as nobody', async () => {
            const { job, personaStories } = harness({ lineup: await lineupWithBreak(), story });

            await job.run({ segmentId: 'seg-1' });

            expect(personaStories.forPrompt).not.toHaveBeenCalled();
        });

        it('spends nothing for a character that has written none', async () => {
            const { job, writers, tellings } = harness({ lineup: await lineupWithBreak(), persona: persona('often') });

            await job.run({ segmentId: 'seg-1' });

            expect(tellings.replaceForSegment).toHaveBeenCalledWith('seg-1', undefined);
            expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ story: expect.anything() }), 'model');
        });

        it('writes the break anyway when the stories cannot be read', async () => {
            // Best-effort, exactly like the notebook and the facts beside it.
            const { job, segments, personaStories, logger } = harness({ lineup: await lineupWithBreak(), persona: persona('often'), story });
            personaStories.forPrompt.mockRejectedValueOnce(new Error('the database is away'));

            await job.run({ segmentId: 'seg-1' });

            expect(segments.writeScript).toHaveBeenCalled();
            expect(logger.warn).toHaveBeenCalled();
        });

        // A bulletin is the argued exclusion: a model asked to report the news and handed material
        // reads the material out. Excluded HERE as well as at render, so it cannot spend one either.
        it('is never read for a kind whose shape carries no story', async () => {
            const { job, personaStories } = harness({
                lineup: await lineupWithBreak(),
                segment: planned({ kind: 'news' }),
                persona: persona('often'),
                story,
                stories: [{ headline: 'A thing happened' }],
            });

            await job.run({ segmentId: 'seg-1' });

            expect(personaStories.forPrompt).not.toHaveBeenCalled();
        });
    });

    describe('what the character has on its mind', () => {
        const withSubjects = (preoccupations: string[]) =>
            ({
                id: 'p-1',
                key: 'conspiracy',
                label: 'Overnight host',
                style: 'an overnight host',
                kinds: ['host'],
                defaultHost: true,
                preoccupations,
            }) as Persona;

        /** One break's request, for whatever segment id the order was built around. */
        const wrote = async (segmentId: string, preoccupations: string[]) => {
            const { job, writers } = harness({
                lineup: await lineupWithBreak(segmentId),
                segment: planned({ id: segmentId }),
                persona: withSubjects(preoccupations),
            });
            await job.run({ segmentId });

            // The request as it was actually handed over. `write` is a bare `vi.fn`, so its recorded
            // arguments are untyped and the shape has to be named here.
            const [request] = writers.write.mock.calls[0] as unknown as [BreakWriteRequest];
            return request.preoccupation;
        };

        const subjects = ['the pressing plant', 'the sky over the transmitter', 'the running order'];

        // Which is the whole feature: consecutive breaks are about different things without anything
        // having to remember the last one.
        it('is spread over the segment id, so two breaks in a row are rarely the same', async () => {
            const spread = new Set(await Promise.all(['seg-1', 'seg-2', 'seg-3', 'seg-4', 'seg-5'].map(id => wrote(id, subjects))));

            expect(spread.size).toBeGreaterThan(1);
        });

        // The reason it is the id and not a counter: a break re-offered after a lost job has to be
        // written from the same material, or the retry is a second opinion.
        it('is the same one when the same break is written again', async () => {
            expect(await wrote('seg-9', subjects)).toBe(await wrote('seg-9', subjects));
        });

        it('is absent for a character with none, which is every seed the station shipped with', async () => {
            expect(await wrote('seg-1', [])).toBeUndefined();
        });
    });

    describe('a quirk the character does now and then', () => {
        const ghost = {
            id: 'p-1',
            key: 'ozzysghost',
            label: "Ozzy's Ghost",
            style: 'a ghost',
            kinds: ['host'],
            defaultHost: true,
            quirks: [{ text: 'Call your show the Boneyard' }, { text: 'Yell for Sharon', cadence: 'often' }],
        } as Persona;

        const wrote = async (segmentId: string, persona: Persona = ghost) => {
            const { job, writers } = harness({ lineup: await lineupWithBreak(segmentId), segment: planned({ id: segmentId }), persona });
            await job.run({ segmentId });

            const [request] = writers.write.mock.calls[0] as unknown as [BreakWriteRequest];
            return request.occasionalQuirk;
        };

        it('is handed over on some breaks and not others', async () => {
            const handed = await Promise.all(Array.from({ length: 16 }, (_, index) => wrote(`seg-${index}`)));

            expect(handed).toContain('Yell for Sharon');
            expect(handed).toContain(undefined);
        });

        it('is the same when the same break is written again', async () => {
            for (const id of ['seg-1', 'seg-2', 'seg-3']) expect(await wrote(id)).toBe(await wrote(id));
        });

        it('is absent for a character whose quirks are all rules', async () => {
            const rules = { ...ghost, quirks: [{ text: 'Call your show the Boneyard' }] } as Persona;

            expect(await wrote('seg-1', rules)).toBeUndefined();
        });
    });

    it('hands the writers what the installed engine can perform', async () => {
        // Read here rather than by any writer, so every binding asked for this break agrees about
        // what was on offer — and so a station that changed engine between two breaks writes for the
        // one that is actually going to speak.
        const { job, writers } = harness({ lineup: await lineupWithBreak(), cues: ['laugh', 'sigh'] });

        await job.run({ segmentId: 'seg-1' });

        expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ reactions: ['laugh', 'sigh'] }), 'model');
    });

    it('offers the writers the readings the engine performs, and nothing for one that performs none', async () => {
        const reading = harness({ lineup: await lineupWithBreak(), deliveries: ['hushed', 'frantic'] });
        await reading.job.run({ segmentId: 'seg-1' });
        expect(reading.writers.write).toHaveBeenCalledWith(expect.objectContaining({ deliveries: ['hushed', 'frantic'] }), 'model');

        const plain = harness({ lineup: await lineupWithBreak() });
        await plain.job.run({ segmentId: 'seg-1' });
        expect(plain.writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ deliveries: expect.anything() }), 'model');
    });

    it('writes the reading the model chose onto the row and into the record', async () => {
        const chosen = { script: 'Something is out there.', label: 'Talk break: one into two', delivery: 'hushed' as const };
        const { job, segments, history } = harness({
            lineup: await lineupWithBreak(),
            deliveries: ['hushed', 'frantic'],
            written: {
                written: chosen,
                writer: 'a-model',
                attempts: [{ writer: 'a-model', outcome: 'written', written: chosen, durationMs: 1 }],
            },
        });

        await job.run({ segmentId: 'seg-1' });

        expect(segments.writeScript).toHaveBeenCalledWith('seg-1', expect.objectContaining({ delivery: 'hushed' }));
        expect(history.recordAll.mock.calls[0]?.[0]?.[0]).toMatchObject({ delivery: 'hushed' });
    });

    it('hands the row no reading for a line from the floor, so none is left from the model it replaced', async () => {
        // `writeScript` writes the column every time and clears it when this is absent. The floor
        // never chooses a reading, so a declined model's choice cannot survive into the floor's words.
        const { job, segments } = harness({ lineup: await lineupWithBreak(), deliveries: ['hushed', 'frantic'] });

        await job.run({ segmentId: 'seg-1' });

        expect(segments.writeScript).toHaveBeenCalledWith('seg-1', expect.not.objectContaining({ delivery: expect.anything() }));
    });

    it('writes the break anyway when the engine cannot be asked how it reads', async () => {
        const { job, segments, speech } = harness({ lineup: await lineupWithBreak() });
        speech.deliveries.mockRejectedValueOnce(new Error('the engine is away'));

        await job.run({ segmentId: 'seg-1' });

        expect(segments.writeScript).toHaveBeenCalled();
    });

    it('says nothing about reactions for an engine that only reads words', async () => {
        // Most stations, and the state every other assertion here was written against. The prompt is
        // then byte-identical to one built before any of this existed.
        const { job, writers } = harness({ lineup: await lineupWithBreak() });

        await job.run({ segmentId: 'seg-1' });

        expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ reactions: expect.anything() }), 'model');
    });

    it('writes the break anyway when the engine cannot be asked', async () => {
        // Best-effort like the notebook above it. A flourish is never worth a silent slot, and the
        // render path strips an unperformable reaction on its own regardless.
        const { job, segments, speech } = harness({ lineup: await lineupWithBreak() });
        speech.cues.mockRejectedValueOnce(new Error('the engine is away'));

        await job.run({ segmentId: 'seg-1' });

        expect(segments.writeScript).toHaveBeenCalled();
    });

    it("speaks a planted break in the persona's voice, and leaves a hand-planned one alone", async () => {
        // Written with the words rather than at render time, so a persona swapped in between cannot
        // have this sentence read out by a different character.
        const persona = { id: 'p-1', key: 'pirate', label: 'Pirate captain', style: 'a pirate captain', voice: 'salt', defaultHost: true } as Persona;
        const { job, segments } = harness({ lineup: await lineupWithBreak(), persona });

        await job.run({ segmentId: 'seg-1' });

        expect(segments.writeScript).toHaveBeenCalledWith('seg-1', expect.objectContaining({ voice: 'salt', personaId: 'p-1' }));

        // A voice already on the row came from an operator through `POST /segments`, which is an
        // instruction rather than a default.
        const byHand = harness({ lineup: await lineupWithBreak(), persona, segment: planned({ voice: 'newsreader' }) });
        await byHand.job.run({ segmentId: 'seg-1' });

        expect(byHand.segments.writeScript).toHaveBeenCalledWith('seg-1', expect.objectContaining({ voice: 'newsreader' }));
    });

    it('offers no voice at all when no persona is on air', async () => {
        // Absent means leave the column alone, which is what keeps the speech plugin's own default
        // the answer for a station that has chosen nothing.
        const { job, segments } = harness({ lineup: await lineupWithBreak() });

        await job.run({ segmentId: 'seg-1' });

        expect(segments.writeScript).toHaveBeenCalledWith('seg-1', expect.not.objectContaining({ voice: expect.anything() }));
    });

    it('records whichever writer actually spoke, rather than assuming', async () => {
        // The job cannot know: once a kind has more than one writer, the answer that came back has
        // been through however many declined before it. A constant here is the bug where every
        // break claims to be deterministic and a model quietly stops being visible.
        const { job, segments } = harness({
            lineup: await lineupWithBreak(),
            written: {
                written: { script: 'talking', label: 'Talk break: one into two' },
                writer: 'a-model',
                attempts: [
                    { writer: 'a-model', outcome: 'written', written: { script: 'talking', label: 'Talk break: one into two' }, durationMs: 1 },
                ],
            },
        });

        await job.run({ segmentId: 'seg-1' });

        expect(segments.writeScript).toHaveBeenCalledWith('seg-1', expect.objectContaining({ writer: 'a-model' }));
    });

    // Somebody else's programme beside a break is what a presenter hands over to, or comes out of.
    // It is shown as a neighbour the way a record is, so every phrasing and the claim guard apply, and
    // marked as a programme so a model does not introduce an hour of a show as a song.
    describe('a programme beside the break', () => {
        const episode: Segment = {
            id: 'seg-episode',
            kind: 'syndicated',
            state: 'ready',
            label: 'The Long Wave: Episode 12',
            source: 'syndicated',
            durationMs: 3_723_000,
            pads: [],
            context: { showTitle: 'The Long Wave', episodeTitle: 'Episode 12', summary: 'Who is awake at 3am, and why they listen.' },
        } as Segment;

        const lineupAround = async (where: 'before' | 'after'): Promise<StationLineup> => {
            const lineup = new StationLineup({ name: 'Afternoons', mode: 'rotation', onEnd: 'extend', source: 'import' });
            lineup.append([track('Solid Air', 'John Martyn'), track('Pink Moon', 'Nick Drake')]);
            // The break at 1, the programme straight after it or straight before it.
            if (where === 'before')
                lineup.insertSegments([
                    { segmentId: 'seg-episode', atIndex: 1, segmentKind: 'syndicated', durationMs: 3_723_000 },
                    { segmentId: 'seg-1', atIndex: 1 },
                ]);
            else
                lineup.insertSegments([
                    { segmentId: 'seg-1', atIndex: 1 },
                    { segmentId: 'seg-episode', atIndex: 1, segmentKind: 'syndicated', durationMs: 3_723_000 },
                ]);
            return lineup;
        };

        it('shows a break in front of a programme the programme as what is coming up', async () => {
            const lineup = await lineupAround('before');
            const { job, writers } = harness({ lineup, programmes: [episode] });

            await job.run({ segmentId: 'seg-1' });

            const request = (writers.write.mock.calls[0] as unknown as [BreakWriteRequest])[0];
            expect(request.previous?.title).toBe('Solid Air');
            expect(request.next).toEqual({
                title: 'Episode 12',
                artist: 'The Long Wave',
                durationMs: 3_723_000,
                programme: { summary: 'Who is awake at 3am, and why they listen.' },
            });
        });

        it("stamps the claim on the programme's line when the words promised it, so the break goes if the programme does", async () => {
            const lineup = await lineupAround('before');
            const programmeLine = lineup.all().find(item => item.kind === 'segment' && item.segmentId === 'seg-episode')!.id;
            const { job, segments } = harness({
                lineup,
                programmes: [episode],
                written: {
                    written: { script: 'Coming up, The Long Wave.', label: 'Into The Long Wave', claimsNext: true },
                    writer: 'deterministic',
                    attempts: [{ writer: 'deterministic', outcome: 'written', written: { script: 'x', label: 'y' }, durationMs: 1 }],
                },
            });

            await job.run({ segmentId: 'seg-1' });

            expect(segments.writeScript).toHaveBeenCalledWith('seg-1', expect.objectContaining({ claimsItemId: programmeLine }));
        });

        it('shows a break after a programme the programme as what just finished', async () => {
            const lineup = await lineupAround('after');
            const { job, writers } = harness({ lineup, programmes: [episode] });

            await job.run({ segmentId: 'seg-1' });

            const request = (writers.write.mock.calls[0] as unknown as [BreakWriteRequest])[0];
            expect(request.previous).toMatchObject({ title: 'Episode 12', artist: 'The Long Wave', programme: {} });
            expect(request.next?.title).toBe('Pink Moon');
        });

        it('reads no segment at all for an order that carries no programme', async () => {
            const { job, segments } = harness({ lineup: await lineupWithBreak() });

            await job.run({ segmentId: 'seg-1' });

            expect(segments.findByIds).not.toHaveBeenCalled();
        });
    });

    describe('the record of what it wrote', () => {
        /** A model that threw, and the floor that covered for it. */
        const degraded = {
            written: { script: 'That was Solid Air.', label: 'Back-announce' },
            writer: 'deterministic',
            attempts: [
                { writer: 'a-model', outcome: 'failed', reason: 'out of budget', durationMs: 41 },
                { writer: 'deterministic', outcome: 'written', written: { script: 'That was Solid Air.', label: 'Back-announce' }, durationMs: 1 },
            ],
        };

        it('keeps every attempt, not only the one that produced words', async () => {
            // The floor's row on its own reads as a station that never had a model configured, which
            // is the wrong thing for an operator to conclude at the exact moment their model broke.
            const { job, history } = harness({ lineup: await lineupWithBreak(), written: degraded });

            await job.run({ segmentId: 'seg-1' });

            const written = history.recordAll.mock.calls[0]![0];
            expect(written).toHaveLength(2);
            expect(written[0]).toMatchObject({ writer: 'a-model', outcome: 'failed', reason: 'out of budget', durationMs: 41 });
            expect(written[1]).toMatchObject({ writer: 'deterministic', outcome: 'written', script: 'That was Solid Air.' });
        });

        it('marks the notes a break carried on the attempt that showed them, and on no other', async () => {
            // The decay pass counts a rating against exactly these, so the floor's attempt beside a
            // model's must not carry them: a dislike of a template break says nothing about a note.
            const persona = { id: 'p-1', key: 'pirate', label: 'Pirate captain', style: 'a pirate captain', defaultHost: true } as Persona;
            const notebook = { trait: ['has taken to calling the listener a shipmate'], said: [] };
            const shown = {
                written: { script: 'Ahoy, shipmates.', label: 'Link' },
                writer: 'a-model',
                attempts: [
                    { writer: 'a-model', outcome: 'declined', reason: 'rambled', durationMs: 30, detail: { model: 'm', notebook: true } },
                    {
                        writer: 'a-model',
                        outcome: 'written',
                        written: { script: 'Ahoy, shipmates.', label: 'Link' },
                        durationMs: 40,
                        detail: { model: 'm' },
                    },
                    { writer: 'deterministic', outcome: 'declined', durationMs: 1 },
                ],
            };
            const { job, history } = harness({ lineup: await lineupWithBreak(), persona, notebook, written: shown });

            await job.run({ segmentId: 'seg-1' });

            const written = history.recordAll.mock.calls[0]![0];
            expect(written[0]).toMatchObject({ notebookNoteIds: ['n1'] });
            expect(written[1]).not.toHaveProperty('notebookNoteIds');
            expect(written[2]).not.toHaveProperty('notebookNoteIds');
        });

        it('tells the feed a break degraded, and says nothing when one did not', async () => {
            // The two facts the registry answers with every attempt for: that a writer was asked and
            // declined, and that the floor covered. `segments.writer` records who won and cannot say
            // who was asked, so this is not derivable from the row afterwards.
            const fell = harness({ lineup: await lineupWithBreak(), written: degraded });
            await fell.job.run({ segmentId: 'seg-1' });

            expect(fell.activity.record).toHaveBeenCalledOnce();
            expect(fell.activity.record.mock.calls[0]![0]).toMatchObject({
                module: 'render',
                kind: 'break.degraded',
                data: { wrote: 'deterministic' },
            });

            // The ordinary case. A line per break would bury everything else in the feed.
            const clean = harness({ lineup: await lineupWithBreak() });
            await clean.job.run({ segmentId: 'seg-1' });

            expect(clean.activity.record).not.toHaveBeenCalled();
        });

        it('keeps the records the break was written against', async () => {
            // A script that names the wrong record is only diagnosable next to what it was told.
            const { job, history } = harness({ lineup: await lineupWithBreak() });

            await job.run({ segmentId: 'seg-1' });

            expect(history.recordAll.mock.calls[0]?.[0]).toEqual([
                expect.objectContaining({
                    segmentId: 'seg-1',
                    kind: 'talkbreak',
                    previous: { title: 'Solid Air', artist: 'John Martyn' },
                    next: { title: 'Pink Moon', artist: 'Nick Drake' },
                }),
            ]);
        });

        it('keeps the attempt even when nothing could be written', async () => {
            const { job, history } = harness({
                lineup: await lineupWithBreak(),
                written: {
                    attempts: [{ writer: 'deterministic', outcome: 'declined', reason: 'nothing to say', durationMs: 1 }],
                    reason: 'nothing to say',
                },
            });

            await job.run({ segmentId: 'seg-1' });

            expect(history.recordAll.mock.calls[0]?.[0]).toEqual([
                expect.objectContaining({ writer: 'deterministic', outcome: 'declined', reason: 'nothing to say' }),
            ]);
        });

        it('still writes the break when the record of it cannot be kept', async () => {
            // The whole point of it being best-effort: nothing reads this table to decide anything,
            // so losing a row must cost a row and never the break it was describing.
            const { job, segments, jobs } = harness({ lineup: await lineupWithBreak(), historyThrows: true });

            await job.run({ segmentId: 'seg-1' });

            expect(segments.writeScript).toHaveBeenCalled();
            expect(jobs.send).toHaveBeenCalledWith('render.segment', { segmentId: 'seg-1' });
        });
    });

    it('derives the neighbours from the order as it stands now', async () => {
        // Not from the payload: between planting and writing, an operator can move a line and the
        // director can commit. A stale snapshot is how a station back-announces a record it never
        // played, which is the one mistake a listener can catch it out in.
        const { job, writers } = harness({ lineup: await lineupWithBreak() });

        await job.run({ segmentId: 'seg-1' });

        expect(writers.write).toHaveBeenCalledWith(
            expect.objectContaining({
                kind: 'talkbreak',
                previous: { title: 'Solid Air', artist: 'John Martyn' },
                next: { title: 'Pink Moon', artist: 'Nick Drake' },
            }),
            'model',
        );
    });

    describe('an album that is a collection', () => {
        const onAlbum = (album: string, artist = 'Nick Drake'): RundownTrack => ({ ...track('Pink Moon', artist), album });
        const before = async (record: RundownTrack): Promise<StationLineup> => {
            const lineup = new StationLineup({ name: 'Afternoons', mode: 'rotation', onEnd: 'extend', source: 'import' });
            lineup.append([record, track('Solid Air', 'John Martyn')]);
            lineup.insertSegment('seg-1', 1);
            return lineup;
        };
        const handed = (writers: { write: ReturnType<typeof vi.fn> }) => (writers.write.mock.calls[0]![0] as BreakWriteRequest).previous;

        it('hands over a real album as it stands', async () => {
            const { job, writers } = harness({ lineup: await before(onAlbum('Pink Moon')) });
            await job.run({ segmentId: 'seg-1' });
            expect(handed(writers)).toEqual({ title: 'Pink Moon', artist: 'Nick Drake', album: 'Pink Moon' });
        });

        it('takes off one whose title says so, without asking the catalog', async () => {
            const { job, writers, candidates } = harness({ lineup: await before(onAlbum('The Very Best of Nick Drake')) });
            await job.run({ segmentId: 'seg-1' });
            expect(handed(writers)).toEqual({ title: 'Pink Moon', artist: 'Nick Drake' });
            expect(candidates.albumTitlesAcrossArtists).toHaveBeenCalledWith([], 3);
        });

        it('takes off one credited to various artists', async () => {
            const { job, writers } = harness({ lineup: await before(onAlbum('Sounds of the Season', 'Various Artists')) });
            await job.run({ segmentId: 'seg-1' });
            expect(handed(writers)).not.toHaveProperty('album');
        });

        it('takes off one the catalog holds under several artists', async () => {
            const { job, writers, candidates } = harness({ lineup: await before(onAlbum('Pure Moods')), spanning: ['pure moods'] });
            await job.run({ segmentId: 'seg-1' });
            expect(candidates.albumTitlesAcrossArtists).toHaveBeenCalledWith(['Pure Moods'], 3);
            expect(handed(writers)).not.toHaveProperty('album');
        });

        // The check is worth less than the break it sits in front of.
        it('keeps the album and still writes when the catalog cannot be read', async () => {
            const { job, writers } = harness({ lineup: await before(onAlbum('Pure Moods')), spanning: 'throws' });
            await job.run({ segmentId: 'seg-1' });
            expect(handed(writers)).toEqual({ title: 'Pink Moon', artist: 'Nick Drake', album: 'Pure Moods' });
        });
    });

    // `artists` is the credit as written, for display, and everything a generator resolves carries
    // that whole line in ONE element — so `artists[0]` was the lead only by luck, and this is the
    // shape where the luck runs out. The listener heard "USHER, Lil Jon, Ludacris" read as if it
    // were one artist's name, while the same record arriving from a playlist lost its features
    // instead: the same words spoken differently depending on where the item came from.
    it('names the lead artist, not the credit line a resolved collaboration carries', async () => {
        const lineup = new StationLineup({ name: 'Afternoons', mode: 'rotation', onEnd: 'extend', source: 'import' });
        lineup.append([
            { pluginId: 'deadair.spotify', externalId: 'yeah', title: 'Yeah!', artists: ['USHER, Lil Jon, Ludacris'], artist: 'USHER' },
            track('Pink Moon', 'Nick Drake'),
        ]);
        lineup.insertSegment('seg-1', 1);
        const { job, writers } = harness({ lineup });

        await job.run({ segmentId: 'seg-1' });

        expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ previous: { title: 'Yeah!', artist: 'USHER' } }), 'model');
    });

    describe('an upcoming show', () => {
        const SHOW = { artist: 'Nick Drake', venue: 'Tabernacle', city: 'Atlanta', startsOn: '2026-11-14' };

        const onShow = (rules: { concerts?: boolean }, kind = 'talkbreak'): StationLineup => {
            const lineup = new StationLineup({ name: 'Afternoons', mode: 'rotation', onEnd: 'extend', source: 'import', rules });
            lineup.append([track('Solid Air', 'John Martyn'), track('Pink Moon', 'Nick Drake')]);
            lineup.insertSegment('seg-1', 1, undefined, kind);
            return lineup;
        };

        it('hands the writer the next date of the record coming up, on a show that asked', async () => {
            const { job, writers } = harness({ lineup: onShow({ concerts: true }), concerts: { 'Nick Drake': SHOW } });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(
                expect.objectContaining({
                    next: expect.objectContaining({ concert: { venue: 'Tabernacle', city: 'Atlanta', date: 'Saturday, November 14' } }),
                }),
                'model',
            );
        });

        it('asks nothing on a show that did not', async () => {
            const { job, writers, concerts } = harness({ lineup: onShow({}), concerts: { 'Nick Drake': SHOW } });

            await job.run({ segmentId: 'seg-1' });

            expect(concerts.nextDate).not.toHaveBeenCalled();
            expect(writers.write).toHaveBeenCalledWith(
                expect.objectContaining({ next: expect.not.objectContaining({ concert: expect.anything() }) }),
                'model',
            );
        });

        it('puts one show on a break, the record coming up first', async () => {
            const { job, writers } = harness({
                lineup: onShow({ concerts: true }),
                concerts: { 'Nick Drake': SHOW, 'John Martyn': { ...SHOW, artist: 'John Martyn' } },
            });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(
                expect.objectContaining({ previous: expect.not.objectContaining({ concert: expect.anything() }) }),
                'model',
            );
        });

        it('leaves a kind that is not a talk break alone', async () => {
            const { job, concerts } = harness({ lineup: onShow({ concerts: true }, 'news'), concerts: { 'Nick Drake': SHOW } });

            await job.run({ segmentId: 'seg-1' });

            expect(concerts.nextDate).not.toHaveBeenCalled();
        });
    });

    describe('a festival show', () => {
        const festival = (over: Partial<Festival> = {}): Festival => ({
            id: 'f1',
            name: 'Shaky Knees',
            startsOn: '2999-05-07',
            endsOn: '2999-05-09',
            place: 'Piedmont Park, Atlanta',
            acts: [
                { artist: 'Foo Fighters', headliner: true },
                { artist: 'Nick Drake', day: '2999-05-08', headliner: false },
            ],
            ...over,
        });

        const onFestival = (kind = 'talkbreak'): StationLineup => {
            const lineup = new StationLineup({
                name: 'Festival weekend',
                mode: 'rotation',
                onEnd: 'extend',
                source: 'director',
                rules: { festivalId: 'f1' },
            });
            lineup.append([track('Solid Air', 'John Martyn'), track('Pink Moon', 'Nick Drake')]);
            lineup.insertSegment('seg-1', 1, undefined, kind);
            return lineup;
        };

        it('hands the writer the festival from its row, and marks the record whose artist is on the bill', async () => {
            const { job, writers } = harness({ lineup: onFestival(), festivals: { f1: festival() } });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(
                expect.objectContaining({
                    festival: expect.objectContaining({
                        name: 'Shaky Knees',
                        dates: 'Tuesday, May 7 to Thursday, May 9',
                        place: 'Piedmont Park, Atlanta',
                        on: false,
                        headliners: ['Foo Fighters'],
                    }),
                    next: expect.objectContaining({ festival: { day: 'Wednesday, May 8' } }),
                    previous: expect.not.objectContaining({ festival: expect.anything() }),
                }),
                'model',
            );
        });

        it('hands nothing once the festival is over', async () => {
            const { job, writers } = harness({ lineup: onFestival(), festivals: { f1: festival({ startsOn: '2001-05-07', endsOn: '2001-05-09' }) } });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ festival: expect.anything() }), 'model');
        });

        it('leaves a kind that is not a talk break alone', async () => {
            const { job, festivals } = harness({ lineup: onFestival('news'), segment: planned({ kind: 'news' }), festivals: { f1: festival() } });

            await job.run({ segmentId: 'seg-1' });

            expect(festivals.of).not.toHaveBeenCalled();
        });
    });

    it('tells the writer where a chart placed the record coming up', async () => {
        const lineup = new StationLineup({ name: 'Top 100', mode: 'rotation', onEnd: 'extend', source: 'chart' });
        lineup.append([track('Solid Air', 'John Martyn'), { ...track('Pink Moon', 'Nick Drake'), chart: { rank: 7, name: 'Top 100' } }]);
        lineup.insertSegment('seg-1', 1);
        const { job, writers } = harness({ lineup });

        await job.run({ segmentId: 'seg-1' });

        expect(writers.write).toHaveBeenCalledWith(
            expect.objectContaining({ next: { title: 'Pink Moon', artist: 'Nick Drake', chart: { rank: 7, name: 'Top 100' } } }),
            'model',
        );
    });

    it('tells the writer the record coming up is a deep cut', async () => {
        const lineup = new StationLineup({ name: 'Rotation', mode: 'rotation', onEnd: 'extend', source: 'director' });
        lineup.append([track('Solid Air', 'John Martyn'), { ...track('Pink Moon', 'Nick Drake'), deepCut: true }]);
        lineup.insertSegment('seg-1', 1);
        const { job, writers } = harness({ lineup });

        await job.run({ segmentId: 'seg-1' });

        expect(writers.write).toHaveBeenCalledWith(
            expect.objectContaining({ next: { title: 'Pink Moon', artist: 'Nick Drake', deepCut: true } }),
            'model',
        );
    });

    it('tells the writer how a route connects the record coming up to the one before it', async () => {
        const lineup = new StationLineup({ name: 'A to B', mode: 'setlist', onEnd: 'stop', source: 'route' });
        const link = {
            fromSongKey: songKey('Solid Air', ['John Martyn']),
            reason: 'John Martyn and Nick Drake are both credited on "A Record" by John Martyn',
        };
        lineup.append([track('Solid Air', 'John Martyn'), { ...track('Pink Moon', 'Nick Drake'), link }]);
        lineup.insertSegment('seg-1', 1);
        const { job, writers } = harness({ lineup });

        await job.run({ segmentId: 'seg-1' });

        expect(writers.write).toHaveBeenCalledWith(
            expect.objectContaining({ next: { title: 'Pink Moon', artist: 'Nick Drake', link: link.reason } }),
            'model',
        );
    });

    it('says nothing about a route link once the record before is not the one it was planned after', async () => {
        const lineup = new StationLineup({ name: 'A to B', mode: 'setlist', onEnd: 'stop', source: 'route' });
        const link = { fromSongKey: songKey('Something Else', ['Somebody']), reason: 'a link that no longer holds' };
        lineup.append([track('Solid Air', 'John Martyn'), { ...track('Pink Moon', 'Nick Drake'), link }]);
        lineup.insertSegment('seg-1', 1);
        const { job, writers } = harness({ lineup });

        await job.run({ segmentId: 'seg-1' });

        expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ next: { title: 'Pink Moon', artist: 'Nick Drake' } }), 'model');
    });

    it('asks the writers in the show’s order over the station’s', async () => {
        const lineup = new StationLineup({
            name: 'Phrasings',
            mode: 'rotation',
            onEnd: 'extend',
            source: 'import',
            rules: { writerOrder: 'station' },
        });
        lineup.append([track('Solid Air', 'John Martyn'), track('Pink Moon', 'Nick Drake')]);
        lineup.insertSegment('seg-1', 1);
        const { job, writers } = harness({ lineup, settings: { [WRITER_ORDER_KEY]: 'model' } });

        await job.run({ segmentId: 'seg-1' });

        expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ kind: 'talkbreak' }), 'station');
    });

    it('keeps the position from the writer on a show that does not say them', async () => {
        const lineup = new StationLineup({ name: 'Top 100', mode: 'rotation', onEnd: 'extend', source: 'chart', rules: { chartPositions: false } });
        lineup.append([track('Solid Air', 'John Martyn'), { ...track('Pink Moon', 'Nick Drake'), chart: { rank: 7, name: 'Top 100' } }]);
        lineup.insertSegment('seg-1', 1);
        const { job, writers } = harness({ lineup });

        await job.run({ segmentId: 'seg-1' });

        expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ next: { title: 'Pink Moon', artist: 'Nick Drake' } }), 'model');
    });

    describe('a break the running order does not hold', () => {
        /** The same two records, and no break planted between them. */
        const withoutBreak = (): StationLineup => {
            const lineup = new StationLineup({ name: 'Afternoons', mode: 'rotation', onEnd: 'extend', source: 'import' });
            lineup.append([track('Solid Air', 'John Martyn'), track('Pink Moon', 'Nick Drake')]);
            return lineup;
        };

        const request = (urgency: StoredBreakRequest['urgency']): StoredBreakRequest => ({
            id: 'req-1',
            kind: 'welcome',
            urgency,
            source: 'audience',
            state: 'pending',
        });

        it('writes one that is waiting for its audio before it has a slot', async () => {
            // `interrupt` and `next` are rendered BEFORE they are injected, so having no position is
            // the whole design rather than a race. Deferring one is fatal and silent: nothing ever
            // re-offers a segment the order does not hold, so it sits `planned` until it expires.
            const { job, segments, writers, jobs } = harness({
                lineup: withoutBreak(),
                segment: planned({ kind: 'welcome', requestId: 'req-1' }),
                request: request('next'),
                written: {
                    written: { script: "You're listening to deadair.", label: 'Welcome' },
                    writer: 'deterministic',
                    attempts: [{ writer: 'deterministic', outcome: 'written', durationMs: 1 }],
                },
            });

            await job.run({ segmentId: 'seg-1' });

            // No neighbours at all, which is a shape the writers already answer for.
            expect(writers.write).toHaveBeenCalledWith(
                expect.not.objectContaining({ previous: expect.anything(), next: expect.anything() }),
                'model',
            );
            expect(segments.writeScript).toHaveBeenCalledWith('seg-1', {
                script: "You're listening to deadair.",
                label: 'Welcome',
                writer: 'deterministic',
                pads: [],
            });
            expect(jobs.send).toHaveBeenCalledWith('render.segment', { segmentId: 'seg-1' });
        });

        it('reads the request once, not once for the guard and again for the context', async () => {
            const { job, requests } = harness({
                lineup: withoutBreak(),
                segment: planned({ kind: 'welcome', requestId: 'req-1' }),
                request: request('next'),
            });

            await job.run({ segmentId: 'seg-1' });

            expect(requests.findById).toHaveBeenCalledTimes(1);
        });

        it('still defers one whose urgency takes an ordinary slot', async () => {
            // A `soon` or `whenever` request is planted like any other break and written through
            // before its job is sent, so absence from the order really is being early.
            const { job, segments, writers } = harness({
                lineup: withoutBreak(),
                segment: planned({ requestId: 'req-1' }),
                request: request('whenever'),
            });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).not.toHaveBeenCalled();
            expect(segments.claimForWrite).not.toHaveBeenCalled();
        });

        it('still defers a planted break the write-through has not landed for', async () => {
            // The race the guard was built for: the order is persisted through a throttle, so a
            // break can be planted, offered and picked up here before the row anybody can read
            // holds it. Claiming now would write a break that knows neither of its neighbours.
            const { job, segments, writers } = harness({ lineup: withoutBreak() });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).not.toHaveBeenCalled();
            expect(segments.claimForWrite).not.toHaveBeenCalled();
        });
    });

    describe('what the station knows about the records', () => {
        /** The same rotation, with both records catalogued, so there is something to look up. */
        const withIds = (segmentId = 'seg-1'): StationLineup => {
            const lineup = new StationLineup({ name: 'Afternoons', mode: 'rotation', onEnd: 'extend', source: 'import' });
            lineup.append([track('Solid Air', 'John Martyn', 'track-a'), track('Pink Moon', 'Nick Drake', 'track-b')]);
            lineup.insertSegments([{ segmentId, atIndex: 1 }]);
            return lineup;
        };

        it('puts the facts on both records before anything is asked to write', async () => {
            const { job, writers, enrichment } = harness({
                lineup: withIds(),
                facts: new Map([
                    ['track-a', ['John Martyn was born in New Malden in 1948.']],
                    ['track-b', ['Nick Drake: English singer-songwriter.']],
                ]),
            });

            await job.run({ segmentId: 'seg-1' });

            // No options on an ordinary break: the read is exactly the one the station always made.
            expect(enrichment.offeredFactsForTracks).toHaveBeenCalledWith(['track-a', 'track-b'], expect.any(Number), {});
            expect(writers.write).toHaveBeenCalledWith(
                expect.objectContaining({
                    previous: {
                        title: 'Solid Air',
                        artist: 'John Martyn',
                        trackId: 'track-a',
                        facts: ['John Martyn was born in New Malden in 1948.'],
                    },
                    next: { title: 'Pink Moon', artist: 'Nick Drake', trackId: 'track-b', facts: ['Nick Drake: English singer-songwriter.'] },
                }),
                'model',
            );
        });

        it('leaves a record the read had nothing for exactly as it was', async () => {
            const { job, writers } = harness({ lineup: withIds(), facts: new Map([['track-a', ['Born in New Malden in 1948.']]]) });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(
                expect.objectContaining({ next: { title: 'Pink Moon', artist: 'Nick Drake', trackId: 'track-b' } }),
                'model',
            );
        });

        it('asks nothing about records the catalog does not hold', async () => {
            // Every record on a station playing straight from a provider's playlist, before
            // anything has been ingested. Two neighbours with no ids is not a query worth making.
            const { job, enrichment } = harness({ lineup: await lineupWithBreak() });

            await job.run({ segmentId: 'seg-1' });

            expect(enrichment.offeredFactsForTracks).not.toHaveBeenCalled();
        });

        it('writes the break anyway when the facts cannot be read', async () => {
            // A fact makes a break better and never makes it possible. The floor writer never
            // wanted them, and the model has the two records either way.
            const { job, segments, jobs, writers, logger } = harness({ lineup: withIds(), factsThrow: true });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(
                expect.not.objectContaining({ previous: expect.objectContaining({ facts: expect.anything() }) }),
                'model',
            );
            expect(segments.writeScript).toHaveBeenCalled();
            expect(jobs.send).toHaveBeenCalledWith('render.segment', { segmentId: 'seg-1' });
            expect(logger.warn).toHaveBeenCalledOnce();
        });

        it('records nothing about a fact being said where none was asked for', async () => {
            const { job, history } = harness({ lineup: withIds(), facts: new Map([['track-a', ['Born in New Malden in 1948.']]]) });

            await job.run({ segmentId: 'seg-1' });

            expect(history.recordAll.mock.calls[0]?.[0]?.[0]).not.toHaveProperty('factUsed');
        });

        it('keeps the facts a writer was shown on the record of the write', async () => {
            // A break that said nothing interesting and a break that was TOLD nothing interesting
            // read identically from the script, and the tables cannot answer it afterwards.
            const { job, history } = harness({ lineup: withIds(), facts: new Map([['track-a', ['Born in New Malden in 1948.']]]) });

            await job.run({ segmentId: 'seg-1' });

            expect(history.recordAll.mock.calls[0]?.[0]?.[0]).toMatchObject({
                previous: { title: 'Solid Air', facts: ['Born in New Malden in 1948.'] },
            });
        });

        // The keen presenter's whole bargain starts here: more of what the station knows, and a note
        // about the album and the artist as well as the take.
        describe('under a presenter keen on the story behind the record', () => {
            const keen = {
                id: 'p-1',
                key: 'countdown',
                label: 'Countdown host',
                style: 'a countdown host',
                defaultHost: true,
                trivia: 'keen',
            } as Persona;

            it('asks for the wider read, spread across what is known', async () => {
                const { job, enrichment } = harness({ lineup: withIds(), persona: keen });

                await job.run({ segmentId: 'seg-1' });

                expect(enrichment.offeredFactsForTracks).toHaveBeenCalledWith(['track-a', 'track-b'], expect.any(Number), {
                    budget: { limit: 4, spread: true },
                });
            });

            it('reads the ordinary budget for a kind of break that does not offer the rung', async () => {
                // A story break keeps its notes paragraph's "never more than one", so four notes in
                // front of it would be four invitations to break that.
                const { job, enrichment } = harness({ lineup: withIds(), persona: keen, segment: planned({ kind: 'story' }) });

                await job.run({ segmentId: 'seg-1' });

                expect(enrichment.offeredFactsForTracks).toHaveBeenCalledWith(['track-a', 'track-b'], expect.any(Number), {});
            });

            it('reads the ordinary budget for a presenter with a rung nobody recognises', async () => {
                const { job, enrichment } = harness({ lineup: withIds(), persona: { ...keen, trivia: 'obsessive' } as unknown as Persona });

                await job.run({ segmentId: 'seg-1' });

                expect(enrichment.offeredFactsForTracks).toHaveBeenCalledWith(['track-a', 'track-b'], expect.any(Number), {});
            });
        });

        // The other end of the same field: a presenter whose job is a reaction, and who is better
        // without the notes than with an invitation to use them.
        describe('under a presenter never handed the notes', () => {
            const never = { id: 'p-1', key: 'shockjock', label: 'Shock jock', style: 'a shock jock', defaultHost: true, trivia: 'never' } as Persona;
            const known = new Map([
                ['track-a', ['John Martyn was born in New Malden in 1948.']],
                ['track-b', ['Nick Drake: English singer-songwriter.']],
            ]);

            it('reads the ordinary budget without resting any of it', async () => {
                const { job, enrichment } = harness({ lineup: withIds(), persona: never, facts: known });

                await job.run({ segmentId: 'seg-1' });

                expect(enrichment.offeredFactsForTracks).toHaveBeenCalledWith(['track-a', 'track-b'], expect.any(Number), { stamp: false });
            });

            it('shows the writer neither record’s notes, and records none against the write', async () => {
                const { job, writers, history } = harness({ lineup: withIds(), persona: never, facts: known });

                await job.run({ segmentId: 'seg-1' });

                expect(writers.write).toHaveBeenCalledWith(
                    expect.objectContaining({
                        previous: { title: 'Solid Air', artist: 'John Martyn', trackId: 'track-a' },
                        next: { title: 'Pink Moon', artist: 'Nick Drake', trackId: 'track-b' },
                    }),
                    'model',
                );
                expect(history.recordAll.mock.calls[0]?.[0]?.[0]?.previous).not.toHaveProperty('facts');
            });

            it('reads and shows as ordinary for a kind of break that does not offer the rung', async () => {
                const { job, enrichment } = harness({ lineup: withIds(), persona: never, segment: planned({ kind: 'story' }), facts: known });

                await job.run({ segmentId: 'seg-1' });

                expect(enrichment.offeredFactsForTracks).toHaveBeenCalledWith(['track-a', 'track-b'], expect.any(Number), {});
            });
        });

        // Between the two: code chooses the one fact the break carries, and the model only says it.
        describe('under a presenter handed one fact for every link', () => {
            const always = {
                id: 'p-1',
                key: 'classic',
                label: 'Classic host',
                style: 'a classic host',
                defaultHost: true,
                trivia: 'always',
            } as Persona;

            it('asks for the one fact rather than a list, and puts it on the record it is about', async () => {
                const { job, writers, enrichment } = harness({
                    lineup: withIds(),
                    persona: always,
                    fact: { trackId: 'track-b', fact: 'Pink Moon was recorded in two late-night sessions.' },
                });

                await job.run({ segmentId: 'seg-1' });

                expect(enrichment.offeredFactsForTracks).not.toHaveBeenCalled();
                expect(enrichment.factForBreak).toHaveBeenCalledWith('track-a', 'track-b', expect.any(Number));
                expect(writers.write).toHaveBeenCalledWith(
                    expect.objectContaining({
                        previous: { title: 'Solid Air', artist: 'John Martyn', trackId: 'track-a' },
                        next: {
                            title: 'Pink Moon',
                            artist: 'Nick Drake',
                            trackId: 'track-b',
                            facts: ['Pink Moon was recorded in two late-night sessions.'],
                        },
                    }),
                    'model',
                );
            });

            it('records whether the script said the fact it was asked for', async () => {
                const fact = { trackId: 'track-b', fact: 'Pink Moon was recorded with John Wood at Sound Techniques.' };
                // What the registry hands back when the model wrote these words.
                const spoke = (script: string) => ({
                    written: { script, label: 'talking' },
                    writer: 'model',
                    attempts: [{ writer: 'model', outcome: 'written' as const, written: { script, label: 'talking' }, durationMs: 1 }],
                });
                const said = harness({ lineup: withIds(), persona: always, fact, written: spoke('Cut with John Wood, this one. Pink Moon.') });
                const skipped = harness({ lineup: withIds(), persona: always, fact, written: spoke('Here is Pink Moon.') });

                await said.job.run({ segmentId: 'seg-1' });
                await skipped.job.run({ segmentId: 'seg-1' });

                expect(said.history.recordAll.mock.calls[0]?.[0]?.[0]).toMatchObject({ factUsed: true });
                expect(skipped.history.recordAll.mock.calls[0]?.[0]?.[0]).toMatchObject({ factUsed: false });
            });

            it('shows neither record a note when the station had nothing to say', async () => {
                const { job, writers } = harness({ lineup: withIds(), persona: always });

                await job.run({ segmentId: 'seg-1' });

                expect(writers.write).toHaveBeenCalledWith(
                    expect.objectContaining({ previous: { title: 'Solid Air', artist: 'John Martyn', trackId: 'track-a' } }),
                    'model',
                );
            });

            it('asks for the same fact on a retry', async () => {
                const first = harness({ lineup: withIds(), persona: always });
                await first.job.run({ segmentId: 'seg-1' });
                const second = harness({ lineup: withIds(), persona: always });
                await second.job.run({ segmentId: 'seg-1' });

                expect(second.enrichment.factForBreak.mock.calls[0]![2]).toBe(first.enrichment.factForBreak.mock.calls[0]![2]);
            });

            it('writes the break anyway when the fact cannot be read', async () => {
                const { job, segments, logger } = harness({ lineup: withIds(), persona: always, factsThrow: true });

                await job.run({ segmentId: 'seg-1' });

                expect(segments.writeScript).toHaveBeenCalled();
                expect(logger.warn).toHaveBeenCalledOnce();
            });
        });

        // A share of links drawn per segment, each treated exactly as one of the two rungs either side.
        describe('under a presenter handed one fact on some links', () => {
            const sometimes = {
                id: 'p-1',
                key: 'classic',
                label: 'Classic host',
                style: 'a classic host',
                defaultHost: true,
                trivia: 'sometimes',
            } as Persona;
            const ids = Array.from({ length: 50 }, (_, i) => `seg-${i}`);
            const hit = ids.find(id => drawOf(`${id}:fact`) < SOMETIMES_FACT_ODDS)!;
            const miss = ids.find(id => drawOf(`${id}:fact`) >= SOMETIMES_FACT_ODDS)!;
            const known = new Map([['track-a', ['John Martyn was born in New Malden in 1948.']]]);

            it('asks for the one fact on a link that drew one', async () => {
                const { job, writers, enrichment } = harness({
                    lineup: withIds(hit),
                    segment: planned({ id: hit }),
                    persona: sometimes,
                    fact: { trackId: 'track-a', fact: 'John Martyn was born in New Malden in 1948.' },
                });

                await job.run({ segmentId: hit });

                expect(enrichment.factForBreak).toHaveBeenCalled();
                expect(writers.write).toHaveBeenCalledWith(
                    expect.objectContaining({ previous: expect.objectContaining({ facts: ['John Martyn was born in New Malden in 1948.'] }) }),
                    'model',
                );
            });

            it('shows nothing and rests nothing on a link that did not', async () => {
                const { job, writers, enrichment } = harness({
                    lineup: withIds(miss),
                    segment: planned({ id: miss }),
                    persona: sometimes,
                    facts: known,
                });

                await job.run({ segmentId: miss });

                expect(enrichment.factForBreak).not.toHaveBeenCalled();
                expect(enrichment.offeredFactsForTracks).toHaveBeenCalledWith(['track-a', 'track-b'], expect.any(Number), { stamp: false });
                expect(writers.write).toHaveBeenCalledWith(
                    expect.objectContaining({ previous: { title: 'Solid Air', artist: 'John Martyn', trackId: 'track-a' } }),
                    'model',
                );
            });
        });

        it('asks for the same facts on a retry, so a re-offered break is written from the same notes', async () => {
            const first = harness({ lineup: withIds() });
            await first.job.run({ segmentId: 'seg-1' });
            const second = harness({ lineup: withIds() });
            await second.job.run({ segmentId: 'seg-1' });
            const other = harness({ lineup: withIds('seg-2'), segment: planned({ id: 'seg-2' }) });
            await other.job.run({ segmentId: 'seg-2' });

            const rotation = (call: typeof first) => call.enrichment.offeredFactsForTracks.mock.calls[0]![1];
            expect(rotation(second)).toBe(rotation(first));
            expect(rotation(other)).not.toBe(rotation(first));
        });
    });

    it('records the reason on the row when the writer has nothing to say', async () => {
        const { job, segments, jobs } = harness({
            lineup: await lineupWithBreak(),
            written: {
                attempts: [{ writer: 'deterministic', outcome: 'declined', reason: 'nothing to say', durationMs: 1 }],
                reason: 'nothing to say',
            },
        });

        await job.run({ segmentId: 'seg-1' });

        expect(segments.markFailed).toHaveBeenCalledWith('seg-1', 'nothing to say', 'writing');
        expect(jobs.send).not.toHaveBeenCalled();
    });

    // Where the host got what it said: the stored claims a break was handed, and which it said, kept
    // against the segment once its words have won.
    describe('the sources a written break keeps', () => {
        const withIds = (): StationLineup => {
            const lineup = new StationLineup({ name: 'Afternoons', mode: 'rotation', onEnd: 'extend', source: 'import' });
            lineup.append([track('Solid Air', 'John Martyn', 'track-a'), track('Pink Moon', 'Nick Drake', 'track-b')]);
            lineup.insertSegments([{ segmentId: 'seg-1', atIndex: 1 }]);
            return lineup;
        };
        const known = new Map([
            ['track-a', ['claim:fact-a:John Martyn was born in New Malden in 1948.']],
            ['track-b', ['claim:fact-b:Pink Moon was recorded in Sound Techniques.', 'Nick Drake: English singer-songwriter.']],
        ]);
        const byModel = (script: string) => ({
            written: { script, label: 'Talk break' },
            writer: 'model',
            attempts: [{ writer: 'model', outcome: 'written', written: { script, label: 'Talk break' }, durationMs: 1 }],
        });
        const never = { id: 'p-1', key: 'shockjock', label: 'Shock jock', style: 'a shock jock', defaultHost: true, trivia: 'never' } as Persona;

        it('keeps every claim it was handed, said or not, and no provider line', async () => {
            const { job, sources } = harness({
                lineup: withIds(),
                facts: known,
                written: byModel('That was John Martyn, born in New Malden. Here is Nick Drake.'),
            });

            await job.run({ segmentId: 'seg-1' });

            expect(sources.replaceForSegment).toHaveBeenCalledWith('seg-1', [
                { factId: 'fact-a', claim: 'John Martyn was born in New Malden in 1948.', told: true },
                { factId: 'fact-b', claim: 'Pink Moon was recorded in Sound Techniques.', told: false },
            ]);
        });

        it('keeps nothing for a break the floor wrote, and still clears the last write’s', async () => {
            const { job, sources } = harness({ lineup: withIds(), facts: known });

            await job.run({ segmentId: 'seg-1' });

            expect(sources.replaceForSegment).toHaveBeenCalledWith('seg-1', []);
        });

        it('keeps nothing for a presenter who was never shown the notes', async () => {
            const { job, sources } = harness({
                lineup: withIds(),
                persona: never,
                facts: known,
                written: byModel('John Martyn, born in New Malden.'),
            });

            await job.run({ segmentId: 'seg-1' });

            expect(sources.replaceForSegment).toHaveBeenCalledWith('seg-1', []);
        });

        it('keeps a trivia break’s claims as its evidence, even under a presenter who declines notes', async () => {
            // The claims are the break rather than notes on it, so `never` withholds the neighbours'
            // facts and not these.
            const { job, sources, writers } = harness({
                lineup: withIds(),
                persona: never,
                segment: planned({ kind: 'trivia' }),
                trivia: [
                    { factId: 'fact-t', claim: 'Dummy was recorded in Bath over ten months.', about: 'Dummy, by Portishead' },
                    { factId: 'fact-u', claim: 'Massive Attack formed in Bristol in 1988.', about: 'Massive Attack' },
                ],
                written: byModel('Dummy took Portishead ten months in Bath. Here is Nick Drake.'),
            });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ kind: 'trivia', trivia: expect.any(Array) }), expect.anything());
            expect(sources.replaceForSegment).toHaveBeenCalledWith('seg-1', [
                { factId: 'fact-t', claim: 'Dummy was recorded in Bath over ten months.', told: true },
                { factId: 'fact-u', claim: 'Massive Attack formed in Bristol in 1988.', told: false },
            ]);
        });

        it('keeps the claim a trivia floor read out, which is the one break the floor writes from a claim', async () => {
            const { job, sources } = harness({
                lineup: withIds(),
                segment: planned({ kind: 'trivia' }),
                trivia: [{ factId: 'fact-t', claim: 'Dummy was recorded in Bath over ten months.', about: 'Dummy, by Portishead' }],
                written: {
                    written: { script: 'Did you know? Dummy was recorded in Bath over ten months.', label: 'Trivia: Dummy, by Portishead' },
                    writer: 'deterministic',
                    attempts: [],
                },
            });

            await job.run({ segmentId: 'seg-1' });

            expect(sources.replaceForSegment).toHaveBeenCalledWith('seg-1', [
                { factId: 'fact-t', claim: 'Dummy was recorded in Bath over ten months.', told: true },
            ]);
        });

        it('keeps nothing when the words were lost to another writer', async () => {
            const { job, segments, sources } = harness({ lineup: withIds(), facts: known, written: byModel('New Malden.') });
            segments.writeScript.mockResolvedValueOnce(false);

            await job.run({ segmentId: 'seg-1' });

            expect(sources.replaceForSegment).not.toHaveBeenCalled();
        });

        it('costs the break nothing when the record cannot be written', async () => {
            const { job, sources, jobs } = harness({ lineup: withIds(), facts: known, written: byModel('New Malden.') });
            sources.replaceForSegment.mockRejectedValueOnce(new Error('the table is gone'));

            await job.run({ segmentId: 'seg-1' });

            expect(jobs.send).toHaveBeenCalledWith('render.segment', { segmentId: 'seg-1' });
        });
    });

    describe('the forward claim', () => {
        it('stamps the line the words actually named', async () => {
            const lineup = await lineupWithBreak();
            const nextItem = lineup.all()[2]!;
            const { job, segments } = harness({
                lineup,
                written: {
                    written: { script: 'Coming up, Pink Moon.', label: 'Talk break', claimsNext: true },
                    writer: 'deterministic',
                    attempts: [
                        { writer: 'deterministic', outcome: 'written', written: { script: 'Coming up, Pink Moon.', label: 'x' }, durationMs: 1 },
                    ],
                },
            });

            await job.run({ segmentId: 'seg-1' });

            expect(segments.writeScript).toHaveBeenCalledWith('seg-1', expect.objectContaining({ claimsItemId: nextItem.id }));
        });

        it('stamps nothing when the words promised nothing', async () => {
            // A phrasing whose intro was an optional chunk that got dropped made no promise, and a
            // break that promised nothing must not be thrown away later for one it never made.
            const { job, segments } = harness({ lineup: await lineupWithBreak() });

            await job.run({ segmentId: 'seg-1' });

            expect(segments.writeScript).toHaveBeenCalledWith('seg-1', expect.not.objectContaining({ claimsItemId: expect.anything() }));
        });

        it('does not promise a record that has been taken out of the order', async () => {
            // The rewrite case, and the reason this job is re-offered at all: the break is being
            // written again precisely because the record it promised will not air, so reading that
            // line anyway would have it promise the same dead record a second time.
            const lineup = new StationLineup({ name: 'Afternoons', mode: 'rotation', onEnd: 'extend', source: 'import' });
            lineup.append([track('Solid Air', 'John Martyn'), track('Pink Moon', 'Nick Drake')]);
            lineup.insertSegments([{ segmentId: 'seg-1', atIndex: 1 }]);
            lineup.markUnavailable(lineup.all()[2]!.id);
            const { job, writers } = harness({ lineup });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ next: expect.anything() }), 'model');
            expect(writers.write).toHaveBeenCalledWith(
                expect.objectContaining({ previous: expect.objectContaining({ title: 'Solid Air' }) }),
                'model',
            );
        });

        it('back-announces past a record that never played, to the one that did', async () => {
            const lineup = new StationLineup({ name: 'Afternoons', mode: 'rotation', onEnd: 'extend', source: 'import' });
            lineup.append([track('Solid Air', 'John Martyn'), track('Pink Moon', 'Nick Drake'), track('River Man', 'Nick Drake')]);
            lineup.insertSegments([{ segmentId: 'seg-1', atIndex: 2 }]);
            lineup.markUnavailable(lineup.all()[1]!.id);
            const { job, writers } = harness({ lineup });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(
                expect.objectContaining({ previous: expect.objectContaining({ title: 'Solid Air' }) }),
                'model',
            );
        });

        it('does not offer the next record across another segment', async () => {
            // The least trustworthy promise there is: an intervening segment is the region an
            // operator is most likely to edit, and it may itself air or be skipped. Withholding the
            // record is withholding the claim, and the writers already have phrasings for it.
            const lineup = new StationLineup({ name: 'Afternoons', mode: 'rotation', onEnd: 'extend', source: 'import' });
            lineup.append([track('Solid Air', 'John Martyn'), track('Pink Moon', 'Nick Drake')]);
            lineup.insertSegments([{ segmentId: 'seg-1', atIndex: 1 }]);
            lineup.insertSegments([{ segmentId: 'seg-2', atIndex: 2 }]);
            const { job, writers } = harness({ lineup });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(
                expect.objectContaining({ previous: expect.objectContaining({ title: 'Solid Air' }) }),
                'model',
            );
            expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ next: expect.anything() }), 'model');
        });

        it('still back-announces across another segment, because what played is a fact', async () => {
            const lineup = new StationLineup({ name: 'Afternoons', mode: 'rotation', onEnd: 'extend', source: 'import' });
            lineup.append([track('Solid Air', 'John Martyn'), track('Pink Moon', 'Nick Drake')]);
            lineup.insertSegments([{ segmentId: 'seg-2', atIndex: 1 }]);
            lineup.insertSegments([{ segmentId: 'seg-1', atIndex: 2 }]);
            const { job, writers } = harness({ lineup });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(
                expect.objectContaining({ previous: expect.objectContaining({ title: 'Solid Air' }) }),
                'model',
            );
        });
    });

    describe('the backward claim', () => {
        it('stamps the line the words actually named', async () => {
            const lineup = await lineupWithBreak();
            const previousItem = lineup.all()[0]!;
            const { job, segments } = harness({
                lineup,
                written: {
                    written: { script: 'That was Solid Air.', label: 'Talk break', claimsPrevious: true },
                    writer: 'deterministic',
                    attempts: [
                        { writer: 'deterministic', outcome: 'written', written: { script: 'That was Solid Air.', label: 'x' }, durationMs: 1 },
                    ],
                },
            });

            await job.run({ segmentId: 'seg-1' });

            expect(segments.writeScript).toHaveBeenCalledWith('seg-1', expect.objectContaining({ claimsPreviousItemId: previousItem.id }));
        });

        it('stamps nothing when the words promised nothing', async () => {
            // The mirror of the forward claim's own case: an outro chunk that got dropped named
            // nothing behind the break, and a break that promised nothing must not be thrown away
            // later for one it never made.
            const { job, segments } = harness({ lineup: await lineupWithBreak() });

            await job.run({ segmentId: 'seg-1' });

            expect(segments.writeScript).toHaveBeenCalledWith('seg-1', expect.not.objectContaining({ claimsPreviousItemId: expect.anything() }));
        });
    });

    it('waits rather than writing a break the order does not hold yet', async () => {
        // Measured on the running station: the director writes the order through a throttle, so a
        // break can be planted, offered and picked up here before the row anybody can read holds
        // it. Claiming and writing anyway produced a break that knew neither of its neighbours and,
        // having consumed the claim, was never offered again — which is a station whose every talk
        // break is reduced to saying its own name.
        const { job, segments, writers, jobs } = harness({ lineup: await lineupWithBreak('some-other-break') });

        await job.run({ segmentId: 'seg-1' });

        expect(segments.claimForWrite).not.toHaveBeenCalled();
        expect(writers.write).not.toHaveBeenCalled();
        expect(segments.markFailed).not.toHaveBeenCalled();
        expect(jobs.send).not.toHaveBeenCalled();
    });

    it('fails the segment when its running order has gone', async () => {
        const { job, segments } = harness({ lineup: undefined });

        await job.run({ segmentId: 'seg-1' });

        expect(segments.markFailed).toHaveBeenCalledWith('seg-1', expect.stringContaining('gone'), 'writing');
    });

    it('does nothing when the claim was lost', async () => {
        // Another run got there first, or the segment was deleted, or it has already been written.
        // All ordinary races, and all the same answer: the claim is what says whose it is.
        const { job, segments, jobs } = harness({ segment: undefined });

        await job.run({ segmentId: 'seg-1' });

        expect(segments.writeScript).not.toHaveBeenCalled();
        expect(segments.markFailed).not.toHaveBeenCalled();
        expect(jobs.send).not.toHaveBeenCalled();
    });

    it('does not render when the row was claimed between the write and the save', async () => {
        const { job, jobs } = harness({ lineup: await lineupWithBreak(), wrote: false });

        await job.run({ segmentId: 'seg-1' });

        expect(jobs.send).not.toHaveBeenCalled();
    });

    it('warns and stops on a payload with nothing to write', async () => {
        const { job, segments, logger } = harness();

        await job.run({});
        await job.run();

        expect(segments.claimForWrite).not.toHaveBeenCalled();
        expect(logger.warn).toHaveBeenCalledTimes(2);
    });

    // What the station remembers of the show it is in the middle of. Every read here is keyed by the
    // BROADCAST rather than by a time window, because "what have we played tonight" is a question
    // about a programme: a window answers it with the tail of the previous show whenever one has
    // just started.
    describe('the memory of this broadcast', () => {
        it('hands the writers what this broadcast played and said, rather than the last few of this kind', async () => {
            const { job, writers, segments, plays, history } = harness({
                lineup: await lineupWithBreak(),
                played: [{ title: 'Yeah!', artist: 'USHER' }],
                said: ['that was the one before'],
            });

            await job.run({ segmentId: 'seg-1' });

            expect(plays.duringBroadcast).toHaveBeenCalledWith('broadcast-1', expect.any(Number));
            expect(history.spokenDuring).toHaveBeenCalledWith('broadcast-1', expect.any(Number), 'seg-1');
            // The per-kind read is what this REPLACES, so it must not also happen: two sources of
            // "what did I say" is two lists that can disagree.
            expect(segments.recentScripts).not.toHaveBeenCalled();

            expect(writers.write).toHaveBeenCalledWith(
                expect.objectContaining({ played: [{ title: 'Yeah!', artist: 'USHER' }], recent: ['that was the one before'] }),
                'model',
            );
        });

        // Reported on a German station: every bulletin ended by naming ABBA's "Gimme! Gimme! Gimme!"
        // ahead of AC/DC, and a rewrite from the console said it again. The rewrite's own superseded
        // attempt was the newest line it was shown as "you said these recently", so the one record
        // name in its memory was the one it had just been rewritten to stop saying.
        it('never shows a break its own earlier words, so a rewrite cannot copy the record they named', async () => {
            const lineup = new StationLineup({ name: 'Afternoons', mode: 'rotation', onEnd: 'extend', source: 'import' });
            lineup.append([track('Rock Me Amadeus', 'Falco'), track('Hells Bells', 'AC/DC')]);
            lineup.insertSegments([{ segmentId: 'seg-1', atIndex: 1 }]);
            const { job, writers, history } = harness({
                lineup,
                attempts: [
                    {
                        segmentId: 'seg-1',
                        script: 'Hier sind die Nachrichten. In Graz wurde eine Brücke eröffnet. Und jetzt: ABBA mit Gimme! Gimme! Gimme!',
                    },
                    { segmentId: 'seg-0', script: 'Das war Falco mit Rock Me Amadeus.' },
                ],
            });

            await job.run({ segmentId: 'seg-1' });

            expect(history.spokenDuring).toHaveBeenCalledWith('broadcast-1', expect.any(Number), 'seg-1');
            const [request] = writers.write.mock.calls[0] as unknown as [BreakWriteRequest];
            expect(request.next?.title).toBe('Hells Bells');
            expect(request.recent).toEqual(['Das war Falco mit Rock Me Amadeus.']);
            expect(JSON.stringify(request)).not.toMatch(/ABBA|Gimme/);
        });

        // A broadcast boundary is not an audience boundary. A stand-down or a restart opens a new
        // broadcast while the people who heard the last one are still listening, so a new show that
        // has said nothing yet still must not open on the line the last one just closed on.
        it('tops a fresh broadcast up with what the station said within the last hour before it', async () => {
            const { job, writers, history } = harness({
                lineup: await lineupWithBreak(),
                said: ['the first thing this show said'],
                saidBefore: ['the last show signing off', 'the last show before that'],
            });

            await job.run({ segmentId: 'seg-1' });

            // Within an hour, and never this broadcast's own words a second time.
            expect(history.spokenSince).toHaveBeenCalledWith(60 * 60 * 1000, expect.any(Number), 'broadcast-1', 'seg-1');
            // This broadcast's own words first, then the carried ones, newest first throughout.
            expect(writers.write).toHaveBeenCalledWith(
                expect.objectContaining({ recent: ['the first thing this show said', 'the last show signing off', 'the last show before that'] }),
                'model',
            );
        });

        it('carries a line said either side of the boundary once', async () => {
            const { job, writers } = harness({
                lineup: await lineupWithBreak(),
                said: ['good evening'],
                saidBefore: ['good evening', 'that was the one before'],
            });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ recent: ['good evening', 'that was the one before'] }), 'model');
        });

        // The window is the bound: an empty answer from it, which is what a station back after a quiet
        // night gets since everything it said is older than the hour, leaves the list as it was.
        it('inherits nothing when the station said nothing within the hour', async () => {
            const { job, writers, history } = harness({ lineup: await lineupWithBreak(), said: [], saidBefore: [] });

            await job.run({ segmentId: 'seg-1' });

            expect(history.spokenSince).toHaveBeenCalled();
            expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ recent: [] }), 'model');
        });

        it('does not look past a broadcast that has already said enough', async () => {
            const said = ['one', 'two', 'three', 'four', 'five', 'six'];
            const { job, writers, history } = harness({ lineup: await lineupWithBreak(), said, saidBefore: ['seven'] });

            await job.run({ segmentId: 'seg-1' });

            expect(history.spokenSince).not.toHaveBeenCalled();
            expect(writers.write).toHaveBeenCalledWith(expect.objectContaining({ recent: said }), 'model');
        });

        // What was SAID is an avoid-list and carries across; what was PLAYED is material a writer
        // may refer back to, and a record the last show played is one this audience may never have
        // heard.
        it('never carries the played list across the boundary', async () => {
            const { job, writers, plays } = harness({ lineup: await lineupWithBreak(), played: [], saidBefore: ['the last show signing off'] });

            await job.run({ segmentId: 'seg-1' });

            expect(plays.duringBroadcast).toHaveBeenCalledWith('broadcast-1', expect.any(Number));
            expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ played: expect.anything() }), 'model');
        });

        it('leaves the played list off entirely when the broadcast has aired nothing yet', async () => {
            const { job, writers } = harness({ lineup: await lineupWithBreak(), played: [] });

            await job.run({ segmentId: 'seg-1' });

            // Absent rather than empty, which is the rule everywhere in this tree: a prompt renders
            // the block on what the moment HOLDS, and an empty heading is a heading with nothing
            // under it.
            expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ played: expect.anything() }), 'model');
        });

        // The station's list is whoever spoke last, and on a show with co-hosts one banter fills it:
        // Garth's newest talk break was handed four banter beats and one of his own breaks, so his
        // own habits never reached the check that names a worn word.
        describe("the presenter's own memory", () => {
            const garth = { id: 'p-garth', key: 'garth', label: 'Garth', style: 'a shy drummer', defaultHost: true } as Persona;

            it('hands the writers what this presenter said in the last hour, in breaks of this kind', async () => {
                const { job, writers, history } = harness({
                    lineup: await lineupWithBreak(),
                    persona: garth,
                    said: ['a banter beat of Wayne'],
                    saidByMe: ['I hid in the basement.', 'The basement again.'],
                });

                await job.run({ segmentId: 'seg-1' });

                expect(history.spokenBy).toHaveBeenCalledWith('garth', 60 * 60 * 1000, expect.any(Number), {
                    kind: 'talkbreak',
                    excludingSegment: 'seg-1',
                });
                expect(writers.write).toHaveBeenCalledWith(
                    expect.objectContaining({ recent: ['a banter beat of Wayne'], own: ['I hid in the basement.', 'The basement again.'] }),
                    'model',
                );
            });

            it('rests the reactions while one of this presenter’s last two breaks had one', async () => {
                // Nine presenters in twelve used one in more than half their breaks in the week to
                // 2026-11-06, most back to back. See `reaction.rest.ts`.
                const sighed = harness({
                    lineup: await lineupWithBreak(),
                    persona: garth,
                    cues: ['laugh', 'sigh'],
                    saidByMe: ['Plain words.', 'That one was a lot. [sigh] Here is the next.'],
                });
                await sighed.job.run({ segmentId: 'seg-1' });
                expect(sighed.writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ reactions: expect.anything() }), 'model');

                const rested = harness({
                    lineup: await lineupWithBreak(),
                    persona: garth,
                    cues: ['laugh', 'sigh'],
                    saidByMe: ['Plain words.', 'More plain words.', 'An old one. [laugh]'],
                });
                await rested.job.run({ segmentId: 'seg-1' });
                expect(rested.writers.write).toHaveBeenCalledWith(expect.objectContaining({ reactions: ['laugh', 'sigh'] }), 'model');
            });

            it('asks nothing for a station presenting as nobody', async () => {
                const { job, writers, history } = harness({ lineup: await lineupWithBreak() });

                await job.run({ segmentId: 'seg-1' });

                expect(history.spokenBy).not.toHaveBeenCalled();
                expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ own: expect.anything() }), 'model');
            });

            // Absent rather than empty, so the prompt falls back to the station's list rather than
            // judging a habit from nothing.
            it('leaves it off when the presenter has said nothing in the hour', async () => {
                const { job, writers } = harness({ lineup: await lineupWithBreak(), persona: garth, saidByMe: [] });

                await job.run({ segmentId: 'seg-1' });

                expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ own: expect.anything() }), 'model');
            });

            it('still writes the break when the read fails', async () => {
                const { job, writers, logger } = harness({
                    lineup: await lineupWithBreak(),
                    persona: garth,
                    saidByMe: new Error('the history table is gone'),
                });

                await job.run({ segmentId: 'seg-1' });

                expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ own: expect.anything() }), 'model');
                expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('could not read what garth has said lately'));
            });
        });

        // The fallback is not a nicety: handing an empty `recent` would quietly disarm the
        // spent-signature rule, and a writer repeating a catchphrase because nothing told it not to
        // is the failure `characterFault` exists for.
        it('falls back to the per-kind scripts when no broadcast is on', async () => {
            const { job, writers, segments, plays, history } = harness({
                lineup: await lineupWithBreak(),
                broadcastId: undefined,
            });

            await job.run({ segmentId: 'seg-1' });

            expect(segments.recentScripts).toHaveBeenCalledWith('talkbreak', expect.any(Number));
            expect(plays.duringBroadcast).not.toHaveBeenCalled();
            expect(history.spokenDuring).not.toHaveBeenCalled();
            expect(history.spokenSince).not.toHaveBeenCalled();

            expect(writers.write).toHaveBeenCalledWith(expect.not.objectContaining({ played: expect.anything() }), 'model');
        });

        // Memory makes a break better and never makes it possible, which is the same trade the facts
        // one file over already make.
        it('still writes the break, on the per-kind scripts, when the history read fails', async () => {
            const { job, writers, segments, logger } = harness({ lineup: await lineupWithBreak(), spokenThrows: true });

            await job.run({ segmentId: 'seg-1' });

            expect(writers.write).toHaveBeenCalled();
            expect(segments.recentScripts).toHaveBeenCalledWith('talkbreak', expect.any(Number));
            expect(logger.warn).toHaveBeenCalled();
        });
    });
});

// The floor's own half of the soundboard. A station with no model still has a rack, and this is what
// reaches it — a sting after a phrasing an operator typed, every few breaks.
//
// The line it must not cross is the one the whole prompt is built around: a model shown the rack and
// choosing not to reach for it has made a judgement about its own sentence, and appending a sound to
// words somebody else shaped is two rules that disagree.
describe('WriteBreakJob putting a pad in by itself', () => {
    const withBoard = {
        key: 'wisecrack',
        id: 'p-1',
        label: 'Wisecrack',
        kinds: ['host' as const],
        style: 'dry',
        defaultHost: true,
        soundboard: 'wisecrack',
    };
    const rack = [
        {
            id: 'pad-1',
            board: 'wisecrack',
            name: 'rimshot',
            label: 'Rimshot',
            audioChecksum: 'sum',
            audioExt: 'mp3',
            source: 'library',
            state: 'active',
            placements: ['start', 'middle', 'end'],
        },
    ];
    const guitar = { ...rack[0]!, id: 'pad-2', name: 'guitarriff', label: 'Guitar riff', placements: ['middle'] };
    const punchline = { ...rack[0]!, id: 'pad-3', name: 'drumroll', label: 'Drum roll', cue: 'right after a punchline' };
    /** A model's answer, shaped as the writers hand one back. */
    const modelWrote = (script: string) => ({
        written: { script, label: 'Talk break: one into two' },
        writer: 'a-model',
        attempts: [{ writer: 'a-model', outcome: 'written', written: { script, label: 'Talk break: one into two' }, durationMs: 1 }],
    });

    it('adds a sting to a break the floor wrote, once one is due', async () => {
        const { job, segments } = harness({ lineup: await lineupWithBreak(), persona: withBoard as never, pads: rack as never, breaksSincePad: 4 });

        await job.run({ segmentId: 'seg-1' });

        // At the end, because a phrasing is a sentence an operator typed and nothing here knows where
        // its beat falls. After the words is a sting; inside them is guessing at comic timing.
        expect(segments.writeScript).toHaveBeenCalledWith('seg-1', expect.objectContaining({ script: 'talking [sfx:rimshot]' }));
    });

    it('resolves and rests what it added, so the rotation counts it like any other hit', async () => {
        const { job, segments, pads } = harness({
            lineup: await lineupWithBreak(),
            persona: withBoard as never,
            pads: rack as never,
            breaksSincePad: 4,
        });

        await job.run({ segmentId: 'seg-1' });

        expect(pads.markUsed).toHaveBeenCalledWith('pad-1');
        expect(segments.writeScript).toHaveBeenCalledWith('seg-1', expect.objectContaining({ pads: [{ name: 'rimshot', padId: 'pad-1' }] }));
    });

    it('never closes on a sound held to the middle, or one waiting for its cue', async () => {
        // Both are least recently hit, so the rotation alone would have put them first. A guitar
        // after the last word sounds like the next record starting, and a template line was never
        // the punchline a cue names.
        const { job, segments, pads } = harness({
            lineup: await lineupWithBreak(),
            persona: withBoard as never,
            pads: [guitar, punchline, rack[0]!] as never,
            breaksSincePad: 4,
        });

        await job.run({ segmentId: 'seg-1' });

        expect(segments.writeScript).toHaveBeenCalledWith('seg-1', expect.objectContaining({ script: 'talking [sfx:rimshot]' }));
        expect(pads.markUsed).toHaveBeenCalledWith('pad-1');
    });

    it('adds nothing when no sound on the rack may close a break, however overdue', async () => {
        const { job, segments } = harness({
            lineup: await lineupWithBreak(),
            persona: withBoard as never,
            pads: [guitar, punchline] as never,
            breaksSincePad: 40,
        });

        await job.run({ segmentId: 'seg-1' });

        expect(segments.writeScript).toHaveBeenCalledWith('seg-1', expect.objectContaining({ script: 'talking', pads: [] }));
    });

    it('offers the writers the whole rack, and the closing sounds apart', async () => {
        const { job, writers } = harness({
            lineup: await lineupWithBreak(),
            persona: withBoard as never,
            pads: [guitar, punchline, rack[0]!] as never,
        });

        await job.run({ segmentId: 'seg-1' });

        expect(writers.write).toHaveBeenCalledWith(
            expect.objectContaining({ pads: ['guitarriff', 'drumroll', 'rimshot'], stings: ['rimshot'] }),
            'model',
        );
    });

    it('drops a hit the model put where the pad may not land, from the row and from the words, and does not rest it', async () => {
        // A guitar before the first word sounds like the tail of the record that just ended. The
        // words are fine; they air without the sound, on the bargain a pad that has gone already keeps.
        const { job, segments, pads } = harness({
            lineup: await lineupWithBreak(),
            persona: withBoard as never,
            pads: [guitar, rack[0]!] as never,
            written: modelWrote('[sfx:guitarriff] Here we go, baby!'),
        });

        await job.run({ segmentId: 'seg-1' });

        expect(segments.writeScript).toHaveBeenCalledWith('seg-1', expect.objectContaining({ script: 'Here we go, baby!', pads: [] }));
        expect(pads.markUsed).not.toHaveBeenCalled();
    });

    it('keeps the same pad where it is allowed', async () => {
        const { job, segments, pads } = harness({
            lineup: await lineupWithBreak(),
            persona: withBoard as never,
            pads: [guitar, rack[0]!] as never,
            written: modelWrote('Here we go [sfx:guitarriff] and there it was.'),
        });

        await job.run({ segmentId: 'seg-1' });

        expect(segments.writeScript).toHaveBeenCalledWith(
            'seg-1',
            expect.objectContaining({ script: 'Here we go [sfx:guitarriff] and there it was.', pads: [{ name: 'guitarriff', padId: 'pad-2' }] }),
        );
        expect(pads.markUsed).toHaveBeenCalledWith('pad-2');
    });

    it('tells the writers where each set-up pad may go and when, and nothing about the rest', async () => {
        const { job, writers } = harness({
            lineup: await lineupWithBreak(),
            persona: withBoard as never,
            pads: [guitar, punchline, rack[0]!] as never,
        });

        await job.run({ segmentId: 'seg-1' });

        expect(writers.write).toHaveBeenCalledWith(
            expect.objectContaining({
                padUse: {
                    guitarriff: { placements: ['middle'] },
                    drumroll: { placements: ['start', 'middle', 'end'], cue: 'right after a punchline' },
                },
            }),
            'model',
        );
    });

    it('waits when the last one was too recent', async () => {
        const { job, segments } = harness({ lineup: await lineupWithBreak(), persona: withBoard as never, pads: rack as never, breaksSincePad: 2 });

        await job.run({ segmentId: 'seg-1' });

        expect(segments.writeScript).toHaveBeenCalledWith('seg-1', expect.objectContaining({ script: 'talking', pads: [] }));
    });

    it('leaves a break the MODEL wrote exactly as the model wrote it', async () => {
        // The line. A character that was shown the rack and said nothing has decided; the station
        // does not get to append a punchline to somebody else's sentence.
        const { job, segments } = harness({
            lineup: await lineupWithBreak(),
            persona: withBoard as never,
            pads: rack as never,
            breaksSincePad: 40,
            writer: 'a-model',
        });

        await job.run({ segmentId: 'seg-1' });

        expect(segments.writeScript).toHaveBeenCalledWith('seg-1', expect.objectContaining({ script: 'talking', pads: [] }));
    });

    it('never puts one in a BULLETIN, whatever the character has to hand', async () => {
        // The veto `NEWS_SHAPE.allowsPads: false` puts on the model's offer, re-expressed for the
        // floor — which makes no offer and would otherwise just append. It shipped without this and
        // a bulletin went out ending "Then, UFO. [sfx:rimshot]", twice, which is the exact failure
        // that flag exists to prevent arriving through the one door it does not cover.
        const { job, segments } = harness({
            lineup: await lineupWithBreak(),
            segment: { id: 'seg-1', kind: 'news', state: 'planned', label: 'News', source: 'render', pads: [] } as never,
            persona: withBoard as never,
            pads: rack as never,
            breaksSincePad: 40,
        });

        await job.run({ segmentId: 'seg-1' });

        expect(segments.writeScript).toHaveBeenCalledWith('seg-1', expect.objectContaining({ script: 'talking', pads: [] }));
    });

    it('says nothing for a character with no board, however overdue it is', async () => {
        const { job, segments } = harness({ lineup: await lineupWithBreak(), pads: rack as never, breaksSincePad: 40 });

        await job.run({ segmentId: 'seg-1' });

        expect(segments.writeScript).toHaveBeenCalledWith('seg-1', expect.objectContaining({ script: 'talking' }));
    });

    it('is switched off by the setting, and reads it as the STRING a config layer actually holds', async () => {
        // `config.get(key, false)` answers `'false'`, which is truthy: a switch written that way can
        // be turned on and never back off, in silence. Handing a real boolean here would pass either
        // way and prove nothing.
        const { job, segments } = harness({
            lineup: await lineupWithBreak(),
            persona: withBoard as never,
            pads: rack as never,
            breaksSincePad: 40,
            settings: { 'render.pads': 'false' },
        });

        await job.run({ segmentId: 'seg-1' });

        expect(segments.writeScript).toHaveBeenCalledWith('seg-1', expect.objectContaining({ script: 'talking' }));
    });

    it('is switched off by a spacing of zero, which leaves a model free to reach for one', async () => {
        const { job, segments } = harness({
            lineup: await lineupWithBreak(),
            persona: withBoard as never,
            pads: rack as never,
            breaksSincePad: 40,
            settings: { 'render.padEveryBreaks': '0' },
        });

        await job.run({ segmentId: 'seg-1' });

        expect(segments.writeScript).toHaveBeenCalledWith('seg-1', expect.objectContaining({ script: 'talking' }));
    });
});

// The model's half of the spacing. The prompt says "most breaks want none" and a host shown a board was
// measured hitting it in most breaks anyway, so for a few talk breaks after a hit the rack is not
// offered at all. Counted from the rows, which the double below stands in for.
describe('WriteBreakJob resting the soundboard after a hit', () => {
    const withBoard = {
        key: 'wisecrack',
        id: 'p-1',
        label: 'Wisecrack',
        kinds: ['host' as const],
        style: 'dry',
        defaultHost: true,
        soundboard: 'wisecrack',
    };
    const rimshot = {
        id: 'pad-1',
        board: 'wisecrack',
        name: 'rimshot',
        label: 'Rimshot',
        audioChecksum: 'sum',
        audioExt: 'mp3',
        source: 'library',
        state: 'active',
        placements: ['start', 'middle', 'end'],
    };
    const cued = { ...rimshot, id: 'pad-2', name: 'drumroll', cue: 'right after a punchline' };

    /** What the writers were handed, as a plain record so a test can ask which keys it carries. */
    const handed = (writers: { write: { mock: { calls: unknown[][] } } }) => (writers.write.mock.calls[0]?.[0] ?? {}) as Record<string, unknown>;

    it('withdraws the whole offer on a talk break inside the window, and asks over talk breaks with the default of four', async () => {
        const { job, writers, segments } = harness({
            lineup: await lineupWithBreak(),
            persona: withBoard as never,
            pads: [rimshot, cued] as never,
            padInLastBreaks: true,
        });

        await job.run({ segmentId: 'seg-1' });

        expect(segments.padInLastBreaks).toHaveBeenCalledWith('talkbreak', 4);
        expect(Object.keys(handed(writers))).not.toContain('pads');
        expect(Object.keys(handed(writers))).not.toContain('stings');
        expect(Object.keys(handed(writers))).not.toContain('padUse');
    });

    it('offers the rack once the last few talk breaks hit nothing, which is also a fresh station', async () => {
        const { job, writers } = harness({ lineup: await lineupWithBreak(), persona: withBoard as never, pads: [rimshot, cued] as never });

        await job.run({ segmentId: 'seg-1' });

        expect(handed(writers)).toMatchObject({ pads: ['rimshot', 'drumroll'], stings: ['rimshot'] });
    });

    it('reads the window as the STRING a config layer holds', async () => {
        const { job, segments } = harness({
            lineup: await lineupWithBreak(),
            persona: withBoard as never,
            pads: [rimshot] as never,
            settings: { 'render.padOfferEveryBreaks': '9' },
        });

        await job.run({ segmentId: 'seg-1' });

        expect(segments.padInLastBreaks).toHaveBeenCalledWith('talkbreak', 9);
    });

    it('offers the rack on every talk break when the window is zero, without asking', async () => {
        const { job, writers, segments } = harness({
            lineup: await lineupWithBreak(),
            persona: withBoard as never,
            pads: [rimshot] as never,
            padInLastBreaks: true,
            settings: { 'render.padOfferEveryBreaks': '0' },
        });

        await job.run({ segmentId: 'seg-1' });

        expect(segments.padInLastBreaks).not.toHaveBeenCalled();
        expect(handed(writers)).toMatchObject({ pads: ['rimshot'] });
    });

    it('leaves a jingle its sting, since imaging makes the same noise on purpose', async () => {
        const { job, writers, segments } = harness({
            lineup: await lineupWithBreak(),
            segment: planned({ kind: 'jingle' }),
            persona: withBoard as never,
            pads: [rimshot] as never,
            padInLastBreaks: true,
        });

        await job.run({ segmentId: 'seg-1' });

        expect(segments.padInLastBreaks).not.toHaveBeenCalled();
        expect(handed(writers)).toMatchObject({ stings: ['rimshot'] });
    });

    it('withholds the rack when the window cannot be read, and still writes the break', async () => {
        const { job, writers, segments } = harness({
            lineup: await lineupWithBreak(),
            persona: withBoard as never,
            pads: [rimshot] as never,
            padInLastBreaks: new Error('connection reset'),
        });

        await job.run({ segmentId: 'seg-1' });

        expect(Object.keys(handed(writers))).not.toContain('pads');
        expect(segments.writeScript).toHaveBeenCalled();
    });

    it('leaves the floor on its own spacing: a template break that is due still gets its sting', async () => {
        const { job, segments } = harness({
            lineup: await lineupWithBreak(),
            persona: withBoard as never,
            pads: [rimshot] as never,
            breaksSincePad: 4,
            padInLastBreaks: true,
        });

        await job.run({ segmentId: 'seg-1' });

        expect(segments.writeScript).toHaveBeenCalledWith('seg-1', expect.objectContaining({ script: 'talking [sfx:rimshot]' }));
    });
});

describe('the talk direction', () => {
    const AIRS = Date.parse('2026-11-07T21:20:00.000Z');
    const direction = { words: "It's Sam's birthday tonight", endsAt: '2026-11-07T22:00:00.000Z' };
    const asked = (writers: { write: { mock: { calls: unknown[][] } } }) => writers.write.mock.calls[0]![0] as BreakWriteRequest;

    it('is handed to a talk break that airs while it holds, read against the air time rather than now', async () => {
        const { job, writers, directions } = harness({ lineup: await lineupWithBreak(), segment: planned({ airsAt: AIRS }), direction });

        await job.run({ segmentId: 'seg-1' });

        expect(directions.direction).toHaveBeenCalledWith('2026-11-07T21:20:00.000Z');
        expect(asked(writers).direction).toBe("It's Sam's birthday tonight");
    });

    it('is not handed to a talk break that airs after it has ended, even while it holds now', async () => {
        const later = Date.parse('2026-11-07T22:05:00.000Z');
        const { job, writers } = harness({ lineup: await lineupWithBreak(), segment: planned({ airsAt: later }), direction });

        await job.run({ segmentId: 'seg-1' });

        expect(asked(writers).direction).toBeUndefined();
    });

    it('is handed to a changeover', async () => {
        const { job, writers } = harness({ lineup: await lineupWithBreak(), segment: planned({ kind: 'changeover', airsAt: AIRS }), direction });

        await job.run({ segmentId: 'seg-1' });

        expect(asked(writers).direction).toBe("It's Sam's birthday tonight");
    });

    it('is never read for news, the weather, the date, a welcome, a story or a dedication', async () => {
        for (const kind of ['news', 'weather', 'almanac', 'welcome', 'story', 'dedication']) {
            const { job, writers, directions } = harness({ lineup: await lineupWithBreak(), segment: planned({ kind, airsAt: AIRS }), direction });

            await job.run({ segmentId: 'seg-1' });

            expect(asked(writers).direction, kind).toBeUndefined();
            expect(directions.direction, kind).not.toHaveBeenCalled();
        }
    });

    it('costs a break nothing but its lean when the table cannot be read', async () => {
        const { job, writers, directions } = harness({ lineup: await lineupWithBreak(), segment: planned({ airsAt: AIRS }), direction });
        directions.direction.mockRejectedValueOnce(new Error('the table is gone'));

        await job.run({ segmentId: 'seg-1' });

        expect(asked(writers).direction).toBeUndefined();
    });
});
