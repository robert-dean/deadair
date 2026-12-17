// What a bulletin is written from. The decisions worth pinning are the ones that only exist here:
// that no other kind of break pays for a fetch, that a stale feed produces no bulletin rather than
// yesterday's, and that a headline arrives speakable so neither writer has to make it so.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '@maroonedsoftware/appconfig';
import type { Logger } from '@maroonedsoftware/logger';
import type { NewsItem } from '@deadair/plugin-sdk';

import {
    BULLETIN_KEYS,
    BulletinSource,
    CategoryWatch,
    DEFAULT_STORY_COUNT_MAX,
    DEFAULT_STORY_COUNT_MIN,
    editionHeadlines,
    MAX_STORY_COUNT,
    ReadLog,
    RecapWatch,
} from '../../../src/modules/director/bulletin.source.js';
import type { ReadLogStore } from '../../../src/modules/director/bulletin.read.store.js';
import type { StorySignature } from '../../../src/modules/director/story.signature.js';
import { NEWS_KIND } from '../../../src/modules/director/news.break.writer.js';
import type { NewsService } from '../../../src/modules/news/news.service.js';
import { NEWS_FEEDS_KEY } from '../../../src/modules/news/news.settings.js';
import type { Topic } from '../../../src/modules/topics/topic.js';
import type { TopicRepository } from '../../../src/modules/topics/topic.repository.js';
import type { ActivityRecorder } from '../../../src/modules/activity/activity.recorder.js';

const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as unknown as Logger;

const config = (values: Record<string, unknown> = {}): AppConfig =>
    ({ get: vi.fn((key: string, fallback: unknown) => values[key] ?? fallback) }) as unknown as AppConfig;

const NOW = Date.parse('2026-08-15T12:00:00.000Z');

const item = (title: string, overrides: Partial<NewsItem> = {}): NewsItem => ({
    id: `id-${title}`,
    feedId: 'deadair.rss:world',
    feedName: 'World news',
    title,
    publishedAt: '2026-08-15T11:00:00.000Z',
    ...overrides,
});

/**
 * The store a log writes through to, held in memory so a test can hand one to a second log.
 *
 * A second {@link ReadLog} over the same store is a restart: a new process, the same Redis.
 */
class MemoryStore {
    readonly read = new Map<string, number>();
    readonly about = new Map<string, StorySignature>();
    load = vi.fn(async () => ({ read: new Map(this.read), about: new Map(this.about) }));
    save = vi.fn(async (entries: readonly { key: string; signature?: StorySignature }[], at: number) => {
        for (const entry of entries) {
            this.read.set(entry.key, at);
            if (entry.signature !== undefined) this.about.set(entry.key, entry.signature);
        }
    });
    prune = vi.fn(async (before: number) => {
        for (const [key, at] of this.read) {
            if (at < before) {
                this.read.delete(key);
                this.about.delete(key);
            }
        }
    });
}

const readLog = (store: MemoryStore = new MemoryStore()): ReadLog => new ReadLog(store as unknown as ReadLogStore, logger);

interface Options {
    hasNews?: boolean;
    items?: NewsItem[];
    throws?: boolean;
    /**
     * The log to read against, when a test needs one to outlive the source.
     *
     * Defaults to a fresh one, which is a source that has never read anything. Pass a shared one to
     * model what the container actually builds: `BulletinSource` is `asScoped()` and `ReadLog` is a
     * singleton, so every bulletin gets a NEW source and the SAME log.
     */
    read?: ReadLog;
    /**
     * The station's own categories.
     *
     * Defaults to none, which is what every station had before they existed and is the case most of
     * these tests are about: nothing is classified, nothing is cut, and the page is read in order.
     */
    topics?: Topic[];
    /** The edge tracker. Shared where a test needs a second bulletin to see what the first reported. */
    watch?: CategoryWatch;
    /** The repeat edge tracker, shared for the same reason. */
    recaps?: RecapWatch;
    /**
     * What each feed says it IS, keyed by qualified feed id.
     *
     * Defaults to none, which is a station whose feeds are all uncategorised: every story is judged
     * on what it says, which is what most of these tests are about.
     */
    feedCategories?: Record<string, string>;
    /**
     * What each feed answers, for the cases about the station's own order.
     *
     * Only consulted when a feed was named, which is what a roster does: without one the source asks
     * for everything at once and {@link Options.items} is the whole page.
     */
    byFeed?: Record<string, NewsItem[]>;
}

/** One of the operator's categories, as the classifier will read it. */
const category = (key: string, config: Record<string, unknown>): Topic => ({
    id: `topic-${key}`,
    kind: NEWS_KIND,
    key,
    label: key === 'technology' ? 'Technology' : key,
    config,
    position: 0,
});

const activity = { record: vi.fn(async () => {}) } as unknown as ActivityRecorder;

/** The station's own feed list, as the settings row holds it: a JSON array of one-column rows. */
const roster = (...feedIds: string[]): Record<string, unknown> => ({
    [NEWS_FEEDS_KEY]: JSON.stringify(feedIds.map(feed => ({ feed }))),
});

function build(options: Options = {}, values: Record<string, unknown> = {}) {
    const fetchItems = vi.fn(async (query: { feedId?: string; limit: number; since?: string }): Promise<NewsItem[]> => {
        if (options.throws) throw new Error('the news module is gone');
        // A roster asks feed by feed, so a test about ordering has to be able to answer each one
        // differently. Everything else is one page whichever feed asked for it.
        if (query.feedId !== undefined && options.byFeed !== undefined) return options.byFeed[query.feedId] ?? [];
        return options.items ?? [item('Bridge reopens after four years')];
    });
    const feedCategories = vi.fn(async () => new Map(Object.entries(options.feedCategories ?? {})));
    const news = { hasNews: () => options.hasNews ?? true, fetchItems, feedCategories } as unknown as NewsService;

    const topics = { list: vi.fn(async () => options.topics ?? []) } as unknown as TopicRepository;
    const watch = options.watch ?? new CategoryWatch(activity, logger);

    // The count is a RANGE now and almost every case below is about something else, so it is pinned
    // to a fixed three unless the case sets its own ends. A test left to roll would pass or fail on
    // the dice rather than on what it is checking.
    const pinned = { [BULLETIN_KEYS.storiesMin]: 3, [BULLETIN_KEYS.storiesMax]: 3, ...values };

    const recaps = options.recaps ?? new RecapWatch(activity, logger);

    return { source: new BulletinSource(news, options.read ?? readLog(), topics, watch, recaps, config(pinned), logger), fetchItems, watch };
}

beforeEach(() => vi.clearAllMocks());

describe('which breaks get stories at all', () => {
    it('answers undefined for a kind that does not report, without asking anything', async () => {
        const { source, fetchItems } = build();

        expect(await source.storiesFor('talkbreak', undefined, NOW)).toBeUndefined();
        expect(await source.storiesFor('welcome', undefined, NOW)).toBeUndefined();
        expect(fetchItems).not.toHaveBeenCalled();
    });

    it('answers with no stories, rather than undefined, when the station has no news plugin', async () => {
        // The difference matters to the writer: `undefined` means "not that sort of break" and an
        // empty list means "that sort of break, and nothing to say", which is a decline.
        const { source, fetchItems } = build({ hasNews: false });

        expect(await source.storiesFor(NEWS_KIND, undefined, NOW)).toEqual({ stories: [] });
        expect(fetchItems).not.toHaveBeenCalled();
    });

    it('absorbs a failure into an empty bulletin rather than failing the break', async () => {
        const { source } = build({ throws: true });

        expect(await source.storiesFor(NEWS_KIND, undefined, NOW)).toEqual({ stories: [] });
    });
});

// A bulletin's structural length is how many stories it reads, in the way a production's is its
// `target_ms` — the word ceiling is not, being a limit almost nothing reaches. Fixed, the station's
// news is the same shape every half hour.
describe('how many stories one bulletin reads', () => {
    const rolls = (value: number) => () => value;
    const headlines = Array.from({ length: 12 }, (_, at) => item(`Story ${at}`));

    it('reads the station default range, both ends', async () => {
        const fewest = build(
            { items: headlines },
            { [BULLETIN_KEYS.storiesMin]: DEFAULT_STORY_COUNT_MIN, [BULLETIN_KEYS.storiesMax]: DEFAULT_STORY_COUNT_MAX },
        );
        const most = build(
            { items: headlines },
            { [BULLETIN_KEYS.storiesMin]: DEFAULT_STORY_COUNT_MIN, [BULLETIN_KEYS.storiesMax]: DEFAULT_STORY_COUNT_MAX },
        );

        expect((await fewest.source.storiesFor(NEWS_KIND, undefined, NOW, rolls(0)))?.stories).toHaveLength(DEFAULT_STORY_COUNT_MIN);
        expect((await most.source.storiesFor(NEWS_KIND, undefined, NOW, rolls(0.999)))?.stories).toHaveLength(DEFAULT_STORY_COUNT_MAX);
    });

    it('reads one length when both ends agree, which is how an operator asks for a fixed bulletin', async () => {
        const { source } = build({ items: headlines }, { [BULLETIN_KEYS.storiesMin]: 3, [BULLETIN_KEYS.storiesMax]: 3 });

        expect((await source.storiesFor(NEWS_KIND, undefined, NOW, rolls(0.999)))?.stories).toHaveLength(3);
    });

    it('reads the two ends as a pair however they were typed, rather than refusing them', async () => {
        // The resolver rule: a row already stored costs the station its preference, never its
        // ability to read the news. The console refuses the pair where somebody types it.
        const { source } = build({ items: headlines }, { [BULLETIN_KEYS.storiesMin]: 5, [BULLETIN_KEYS.storiesMax]: 2 });

        expect((await source.storiesFor(NEWS_KIND, undefined, NOW, rolls(0)))?.stories).toHaveLength(2);
    });

    it('clamps an end past the ceiling, so a typo cannot produce a ten-minute bulletin', async () => {
        const many = Array.from({ length: 40 }, (_, at) => item(`Story ${at}`));
        const { source } = build({ items: many }, { [BULLETIN_KEYS.storiesMin]: 900, [BULLETIN_KEYS.storiesMax]: 900 });

        expect((await source.storiesFor(NEWS_KIND, undefined, NOW, rolls(0)))?.stories).toHaveLength(MAX_STORY_COUNT);
    });

    it('reaches down the page for the count it actually rolled, not for the fixed one', async () => {
        // `OVERSAMPLE` multiplies whatever was asked for. A roll that reaches past the ask and an
        // ask that reaches past the page are the same failure one step apart.
        const { source, fetchItems } = build({ items: headlines }, { [BULLETIN_KEYS.storiesMin]: 2, [BULLETIN_KEYS.storiesMax]: 4 });

        await source.storiesFor(NEWS_KIND, undefined, NOW, rolls(0.999));

        expect(fetchItems).toHaveBeenCalledWith(expect.objectContaining({ limit: 4 * 4 }));
    });
});

describe('what it asks for', () => {
    it('asks only for stories fresh enough to read as news', async () => {
        const { source, fetchItems } = build({}, { [BULLETIN_KEYS.maxAgeHours]: 6 });

        await source.storiesFor(NEWS_KIND, undefined, NOW);

        expect(fetchItems).toHaveBeenCalledWith(expect.objectContaining({ since: '2026-08-15T06:00:00.000Z' }));
    });

    it('measures that window from when the bulletin AIRS, not from now', async () => {
        const { source, fetchItems } = build({}, { [BULLETIN_KEYS.maxAgeHours]: 1 });

        await source.storiesFor(NEWS_KIND, undefined, NOW + 900_000);

        expect(fetchItems).toHaveBeenCalledWith(expect.objectContaining({ since: '2026-08-15T11:15:00.000Z' }));
    });

    it('reaches further down the page than it will read, so a dropped story does not shorten the bulletin', async () => {
        // Four times rather than twice, because the ask now has to reach past everything the station
        // has already said as well as past anything with no usable headline.
        const { source, fetchItems } = build();

        await source.storiesFor(NEWS_KIND, undefined, NOW);

        expect(fetchItems).toHaveBeenCalledWith(expect.objectContaining({ limit: 3 * 4 }));
    });

    it('reads across every feed when the station has listed none', async () => {
        const { source, fetchItems } = build();

        await source.storiesFor(NEWS_KIND, undefined, NOW);

        expect(fetchItems.mock.calls[0]?.[0]).not.toHaveProperty('feedId');
    });

    // Feed by feed rather than as one merged page, which is what makes the station's order
    // expressible at all: the service merges newest first, so one prolific publisher would
    // otherwise take every slot.
    it('asks each feed the station listed, by name', async () => {
        const { source, fetchItems } = build({}, roster('deadair.rss:world', 'deadair.rss:sport'));

        await source.storiesFor(NEWS_KIND, undefined, NOW);

        expect(fetchItems).toHaveBeenCalledWith(expect.objectContaining({ feedId: 'deadair.rss:world' }));
        expect(fetchItems).toHaveBeenCalledWith(expect.objectContaining({ feedId: 'deadair.rss:sport' }));
        expect(fetchItems).toHaveBeenCalledTimes(2);
    });

    it('reads a feed the station listed twice only once', async () => {
        const { source, fetchItems } = build({}, roster('deadair.rss:world', 'deadair.rss:world'));

        await source.storiesFor(NEWS_KIND, undefined, NOW);

        expect(fetchItems).toHaveBeenCalledTimes(1);
    });

    it('holds a mistyped count inside its bounds instead of reading a ten-minute bulletin', async () => {
        const { source } = build(
            { items: Array.from({ length: 40 }, (_, at) => item(`Story ${at}`)) },
            { [BULLETIN_KEYS.storiesMin]: 500, [BULLETIN_KEYS.storiesMax]: 500 },
        );

        expect((await source.storiesFor(NEWS_KIND, undefined, NOW))?.stories.length).toBeLessThanOrEqual(8);
    });
});

describe('what a writer is handed', () => {
    it('puts a full stop on a headline so three do not run into one sentence', async () => {
        const { source } = build({ items: [item('Bridge reopens after four years')] });

        expect((await source.storiesFor(NEWS_KIND, undefined, NOW))?.stories).toEqual([
            expect.objectContaining({ headline: 'Bridge reopens after four years.', source: 'World news' }),
        ]);
    });

    it("takes the publisher's own name off the end, which is furniture rather than a sentence", async () => {
        const { source } = build({ items: [item('Bridge reopens after four years - BBC News'), item('Council votes | Sky News')] });

        expect((await source.storiesFor(NEWS_KIND, undefined, NOW))?.stories.map(one => one.headline)).toEqual([
            'Bridge reopens after four years.',
            'Council votes.',
        ]);
    });

    it('leaves a dash that is part of the headline alone', async () => {
        const { source } = build({ items: [item('Council votes — and then adjourns for the summer recess after four hours')] });

        expect((await source.storiesFor(NEWS_KIND, undefined, NOW))?.stories[0]?.headline).toBe(
            'Council votes — and then adjourns for the summer recess after four hours.',
        );
    });

    it('keeps the order the news came in, and cuts to the number asked for', async () => {
        const { source } = build(
            { items: [item('First'), item('Second'), item('Third')] },
            { [BULLETIN_KEYS.storiesMin]: 2, [BULLETIN_KEYS.storiesMax]: 2 },
        );

        expect((await source.storiesFor(NEWS_KIND, undefined, NOW))?.stories.map(one => one.headline)).toEqual(['First.', 'Second.']);
    });

    it('drops a story with no headline rather than reading a pause', async () => {
        const { source } = build({ items: [item('   '), item('Real')] });

        expect((await source.storiesFor(NEWS_KIND, undefined, NOW))?.stories.map(one => one.headline)).toEqual(['Real.']);
    });

    it('carries the teaser as background, bounded on a whole sentence', async () => {
        const { source } = build({ items: [item('Bridge reopens', { summary: 'It reopened today. '.repeat(30) })] });

        const [story] = (await source.storiesFor(NEWS_KIND, undefined, NOW))?.stories ?? [];
        expect(story?.summary?.length).toBeLessThanOrEqual(240);
        expect(story?.summary).toMatch(/today\.$/);
    });

    it('carries no teaser at all rather than one cut mid-word', async () => {
        const { source } = build({ items: [item('Bridge reopens', { summary: 'x'.repeat(400) })] });

        expect((await source.storiesFor(NEWS_KIND, undefined, NOW))?.stories[0]?.summary).toBeUndefined();
    });

    // The substrate a bulletin is actually written from. A teaser is one sentence restating the
    // headline, so a break written from headline and teaser alone says the same thing twice.
    it('carries the story itself, beside the teaser rather than instead of it', async () => {
        const { source } = build({
            items: [item('Bridge reopens', { summary: 'A teaser.', content: 'The council voted to reopen the crossing this morning.' })],
        });

        const [story] = (await source.storiesFor(NEWS_KIND, undefined, NOW))?.stories ?? [];
        expect(story).toMatchObject({
            headline: 'Bridge reopens.',
            summary: 'A teaser.',
            body: 'The council voted to reopen the crossing this morning.',
        });
    });

    // A story that stops mid-clause is something a model finishes out of its own head, and a
    // bulletin is the one break where inventing the end of a sentence states something false.
    it('cuts a long story on a sentence rather than mid-clause', async () => {
        const sentence = 'The inquiry heard from a further eleven witnesses during the afternoon session. ';
        const { source } = build({ items: [item('Inquiry continues', { content: sentence.repeat(20) })] });

        const [story] = (await source.storiesFor(NEWS_KIND, undefined, NOW))?.stories ?? [];
        expect(story?.body?.length).toBeLessThanOrEqual(700);
        expect(story?.body?.endsWith('session.')).toBe(true);
    });

    it('leaves the story off entirely when the page carried none', async () => {
        const { source } = build({ items: [item('Bridge reopens', { summary: 'A teaser.' })] });

        const [story] = (await source.storiesFor(NEWS_KIND, undefined, NOW))?.stories ?? [];
        expect(story?.body).toBeUndefined();
        expect(story?.summary).toBe('A teaser.');
    });

    // Measured on this station on 2026-10-01: a teaser the feed had cut short closed a bulletin with
    // "…set off a firestorm of protests around the …". See `wholeSentences`.
    describe('text a feed cut short', () => {
        const stories = async (overrides: Partial<NewsItem>) => {
            const { source } = build({ items: [item('Family files lawsuits over shooting', overrides)] });
            return (await source.storiesFor(NEWS_KIND, undefined, NOW))?.stories[0];
        };

        it('keeps the sentences a truncated teaser finished, and drops the fragment after them', async () => {
            expect(
                (await stories({ summary: 'The family sued on Monday. The shooting set off a firestorm of protests around the …' }))?.summary,
            ).toBe('The family sued on Monday.');
        });

        it('drops a truncated teaser that never finished a sentence', async () => {
            const story = await stories({ summary: 'The fatal shooting set off a firestorm of protests around the …' });
            expect(story?.summary).toBeUndefined();
            expect(story?.headline).toBe('Family files lawsuits over shooting.');
        });

        it('knows the other ways a feed marks a cut: three dots, and either in brackets', async () => {
            for (const mark of ['...', '[…]', '[...]', ' [ … ]']) {
                expect((await stories({ summary: `It was filed on Monday. It said the city${mark}` }))?.summary).toBe('It was filed on Monday.');
            }
        });

        it('keeps a complete sentence a feed marked as cut anyway', async () => {
            expect((await stories({ summary: 'The family sued on Monday. …' }))?.summary).toBe('The family sued on Monday.');
        });

        it('cuts a long teaser on a sentence rather than mid-word', async () => {
            const long = `The family sued on Monday. ${'The city council met again and again to discuss it. '.repeat(6)}`;
            const summary = (await stories({ summary: long }))?.summary;
            expect(summary?.length).toBeLessThanOrEqual(240);
            expect(summary).toMatch(/\.$/);
        });

        it('never hands a writer a body that ends in an ellipsis of its own', async () => {
            // One sentence longer than the body's room: the old word cut appended "…" to it.
            const body = `${'word '.repeat(200)}ends here.`;
            expect((await stories({ content: body }))?.body).toBeUndefined();
        });

        it('leaves an ordinary teaser exactly as it was', async () => {
            expect((await stories({ summary: 'The family sued on Monday.' }))?.summary).toBe('The family sued on Monday.');
        });
    });

    // Measured on this station: 21 of the 34 stories in its captured prompts had a body that opened
    // with its own headline word for word, so the writer was shown one sentence under two labels and
    // reported it twice. See `withoutEchoedHeadline`.
    describe('a story that opens by repeating its own headline', () => {
        it('takes the headline off the front of the body', async () => {
            const { source } = build({
                items: [item('Bridge reopens after four years', { content: 'Bridge reopens after four years The council voted at dawn.' })],
            });

            const [story] = (await source.storiesFor(NEWS_KIND, undefined, NOW))?.stories ?? [];
            expect(story?.body).toBe('The council voted at dawn.');
        });

        it('takes it off the teaser too, which is the same failure one label along', async () => {
            const { source } = build({ items: [item('Bridge reopens', { summary: 'Bridge reopens — a teaser.' })] });

            expect((await source.storiesFor(NEWS_KIND, undefined, NOW))?.stories[0]?.summary).toBe('a teaser.');
        });

        // The raw title is what a body echoes; `speakable`'s is what the writer is shown. They are
        // different strings whenever a publisher signed its own headline.
        it('matches the raw title, tail and all, not only the headline as read', async () => {
            const { source } = build({
                items: [item('Bridge reopens - BBC News', { content: 'Bridge reopens - BBC News The council voted at dawn.' })],
            });

            const [story] = (await source.storiesFor(NEWS_KIND, undefined, NOW))?.stories ?? [];
            expect(story).toMatchObject({ headline: 'Bridge reopens.', body: 'The council voted at dawn.' });
        });

        it('matches across whitespace the feed laid out differently', async () => {
            const { source } = build({
                items: [item('Bridge reopens after four years', { content: 'Bridge   reopens\n after  four years\n\nThe council voted at dawn.' })],
            });

            expect((await source.storiesFor(NEWS_KIND, undefined, NOW))?.stories[0]?.body).toBe('The council voted at dawn.');
        });

        // Only a prefix and only the whole headline, because anything looser starts cutting the lead
        // sentence off real reporting.
        it('leaves a headline quoted mid-article alone, which is prose rather than an echo', async () => {
            const body = 'The council met at dawn. Bridge reopens after four years, the notice said.';
            const { source } = build({ items: [item('Bridge reopens after four years', { content: body })] });

            expect((await source.storiesFor(NEWS_KIND, undefined, NOW))?.stories[0]?.body).toBe(body);
        });

        it('leaves a body that merely starts with the same few words alone', async () => {
            const body = 'Bridge reopening plans were approved by the council at dawn.';
            const { source } = build({ items: [item('Bridge reopens after four years', { content: body })] });

            expect((await source.storiesFor(NEWS_KIND, undefined, NOW))?.stories[0]?.body).toBe(body);
        });

        // What is left is nothing, which is the "page carried none" branch rather than an empty
        // string the writer would be shown as a story.
        it('leaves no story at all where the body was the headline and nothing else', async () => {
            const { source } = build({ items: [item('Bridge reopens', { content: 'Bridge reopens' })] });

            expect((await source.storiesFor(NEWS_KIND, undefined, NOW))?.stories[0]?.body).toBeUndefined();
        });

        // The cut is what the writer's ceiling is spent on, so the echo has to go first or a story
        // loses its last sentence to a headline it was already shown.
        it('strips before the story is cut, so the ceiling is spent on the story', async () => {
            const headline = 'Inquiry continues into the collapse of the eastern span';
            const sentence = 'The inquiry heard from a further eleven witnesses during the afternoon session. ';
            const { source } = build({ items: [item(headline, { content: `${headline} ${sentence.repeat(20)}` })] });

            const [story] = (await source.storiesFor(NEWS_KIND, undefined, NOW))?.stories ?? [];
            expect(story?.body?.startsWith('The inquiry heard')).toBe(true);
            expect(story?.body?.endsWith('session.')).toBe(true);
        });
    });
});

// The failure measured on air: twenty-seven consecutive bulletins across seven hours read the same
// three stories, because the feed had not moved and the freshness window is twelve hours. Nothing
// remembered the previous bulletin, so "newest first, take three" gave the same three every time.
describe('what the station has already read', () => {
    const three = [item('Bridge reopens after four years'), item('Council votes on the harbour'), item('Ferry service resumes')];

    it('reads a story once and then reaches past it', async () => {
        const { source } = build({ items: [...three, item('Library extends its hours')] });

        const first = await source.storiesFor(NEWS_KIND, undefined, NOW);
        expect(first?.stories.map(story => story.headline)).toContain('Bridge reopens after four years.');

        const second = await source.storiesFor(NEWS_KIND, undefined, NOW);
        expect(second?.stories.map(story => story.headline)).toEqual(['Library extends its hours.']);
    });

    // The lifetime the container actually builds, and the one the tests above cannot see: the source
    // is `asScoped()` and the job runner opens a scope per execution, so a bulletin is written by a
    // source that has never written one before. The log has to be what carries across, which is why
    // it is registered on its own as a singleton.
    //
    // Held as a field on the source, this read the same three stories for ten consecutive bulletins
    // on air while every test above passed.
    it('reaches past what an EARLIER SOURCE read, because each bulletin gets a new one', async () => {
        const read = readLog();
        const items = [...three, item('Library extends its hours')];

        const first = build({ items, read });
        expect((await first.source.storiesFor(NEWS_KIND, undefined, NOW))?.stories.map(story => story.headline)).toEqual([
            'Bridge reopens after four years.',
            'Council votes on the harbour.',
            'Ferry service resumes.',
        ]);

        const second = build({ items, read });
        expect((await second.source.storiesFor(NEWS_KIND, undefined, NOW))?.stories.map(story => story.headline)).toEqual([
            'Library extends its hours.',
        ]);

        const third = build({ items, read });
        expect(await third.source.storiesFor(NEWS_KIND, undefined, NOW)).toEqual({ stories: [] });
    });

    // `repeats` was `offered - using`, which is everything past the cut as well as everything already
    // heard — so it read the same number on a page of fresh stories as on a page of stale ones, and
    // sat at 9 through the ten repeated bulletins that should have been what gave the fault away.
    it('reports how many stories the log turned away, not how many went unused', async () => {
        const read = readLog();
        const items = [...three, item('Library extends its hours')];

        await build({ items, read }).source.storiesFor(NEWS_KIND, undefined, NOW);
        vi.clearAllMocks();

        await build({ items, read }).source.storiesFor(NEWS_KIND, undefined, NOW);

        expect(logger.debug).toHaveBeenCalledWith(
            'director: read the news for a bulletin',
            expect.objectContaining({ offered: 4, using: 1, repeats: 3 }),
        );
    });

    // A release restarts the station, and a log held only in memory handed the whole window back: on
    // 21 October one story went out in three bulletins with releases between them.
    it('reaches past what was read BEFORE A RESTART, because the log is written through to its store', async () => {
        const store = new MemoryStore();
        const items = [...three, item('Library extends its hours')];

        await build({ items, read: readLog(store) }).source.storiesFor(NEWS_KIND, undefined, NOW);

        const afterRestart = await build({ items, read: readLog(store) }).source.storiesFor(NEWS_KIND, undefined, NOW);
        expect(afterRestart?.stories.map(story => story.headline)).toEqual(['Library extends its hours.']);
        expect(store.load).toHaveBeenCalledTimes(2);
    });

    it('lets a story read before a restart be read again once it ages out of the window', async () => {
        const store = new MemoryStore();
        await readLog(store).keep(['Bridge reopens after four years.'], NOW - 13 * 3_600_000);

        const bulletin = await build({ items: three, read: readLog(store) }).source.storiesFor(NEWS_KIND, undefined, NOW);

        expect(bulletin?.stories.map(story => story.headline)).toContain('Bridge reopens after four years.');
        expect(store.read.size).toBe(3);
    });

    // The store is a convenience over memory, never a condition of the news: a Redis that is down costs
    // a repeat after the next restart and nothing else.
    it('still reads the news when the store cannot be read, and tries it again next bulletin', async () => {
        const store = new MemoryStore();
        store.load.mockRejectedValueOnce(new Error('connection refused'));
        const read = readLog(store);
        const items = [...three, item('Library extends its hours')];

        const first = await build({ items, read }).source.storiesFor(NEWS_KIND, undefined, NOW);
        expect(first?.stories).toHaveLength(3);
        expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('could not be restored'));

        const second = await build({ items, read }).source.storiesFor(NEWS_KIND, undefined, NOW);
        expect(second?.stories.map(story => story.headline)).toEqual(['Library extends its hours.']);
        expect(store.load).toHaveBeenCalledTimes(2);
    });

    it('still reads the news, and still remembers it, when the store cannot be written', async () => {
        const store = new MemoryStore();
        store.save.mockRejectedValue(new Error('READONLY'));
        const read = readLog(store);
        const items = [...three, item('Library extends its hours')];

        expect((await build({ items, read }).source.storiesFor(NEWS_KIND, undefined, NOW))?.stories).toHaveLength(3);
        expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('could not keep'));

        const second = await build({ items, read }).source.storiesFor(NEWS_KIND, undefined, NOW);
        expect(second?.stories.map(story => story.headline)).toEqual(['Library extends its hours.']);
    });

    // One story carried by two feeds. The log only stops a LATER bulletin repeating it, so both copies
    // went into one bulletin and the floor read the same story twice in a row.
    it('reads a story two feeds both carried once, and still fills the count', async () => {
        const { source } = build({
            items: [
                item('Kennedy Center names new artistic director', { id: 'npr-1' }),
                item('Kennedy Center names new artistic director', { id: 'npr-2', feedId: 'deadair.rss:arts' }),
                ...three,
            ],
        });

        expect((await source.storiesFor(NEWS_KIND, undefined, NOW))?.stories.map(story => story.headline)).toEqual([
            'Kennedy Center names new artistic director.',
            'Bridge reopens after four years.',
            'Council votes on the harbour.',
        ]);
    });

    it('reads it once when the station took turns between the two feeds that carried it', async () => {
        const shared = 'Kennedy Center names new artistic director';
        const { source } = build(
            {
                byFeed: {
                    'deadair.rss:world': [item(shared), item('Bridge reopens after four years')],
                    'deadair.rss:arts': [
                        item(shared, { id: 'arts-1', feedId: 'deadair.rss:arts' }),
                        item('Gallery opens a new wing', { feedId: 'deadair.rss:arts' }),
                    ],
                },
            },
            roster('deadair.rss:world', 'deadair.rss:arts'),
        );

        expect((await source.storiesFor(NEWS_KIND, undefined, NOW))?.stories.map(story => story.headline)).toEqual([
            'Kennedy Center names new artistic director.',
            'Bridge reopens after four years.',
            'Gallery opens a new wing.',
        ]);
    });

    // Two newsrooms on one event almost never agree on a headline, so the key above never matched them.
    // Modelled on a pair the station's own roster carried on 2026-11-07, teasers reworded.
    describe('one event, headlined differently by two newsrooms', () => {
        const bbc = item("Cornell faculty pass no-confidence vote over leadership's handling of Jane Doe allegations", {
            summary:
                'The resolution passed by the academic staff is largely symbolic, as the faculty have no power to remove the leadership of the university.',
        });
        const pbs = item("Cornell faculty vote 'no confidence' in university leadership after alleged fraternity gang rape", {
            id: 'pbs-1',
            feedId: 'deadair.rss:us',
            summary:
                "The faculty body has no power over the university's leaders, but the resolution was meant to be more than symbolic, its backers at Cornell said.",
        });
        const twoFeeds = (values: Record<string, unknown> = {}) =>
            build(
                {
                    byFeed: {
                        'deadair.rss:world': [bbc, item('Bridge reopens after four years')],
                        'deadair.rss:us': [pbs, item('Gallery opens a new wing', { feedId: 'deadair.rss:us' })],
                    },
                },
                { ...roster('deadair.rss:world', 'deadair.rss:us'), ...values },
            );

        it('reads the one the roster reached first, and still fills the count', async () => {
            const bulletin = await twoFeeds().source.storiesFor(NEWS_KIND, undefined, NOW);

            expect(bulletin?.stories.map(story => story.headline)).toEqual([
                "Cornell faculty pass no-confidence vote over leadership's handling of Jane Doe allegations.",
                'Bridge reopens after four years.',
                'Gallery opens a new wing.',
            ]);
        });

        it('says which two it joined and on what, so a wrong join can be found', async () => {
            await twoFeeds().source.storiesFor(NEWS_KIND, undefined, NOW);

            expect(logger.debug).toHaveBeenCalledWith(
                expect.stringContaining('are one story'),
                expect.objectContaining({ dropped: expect.stringContaining("'no confidence'"), names: ['cornell'] }),
            );
        });

        it('passes over it in a LATER bulletin, read under the other headline', async () => {
            const read = readLog();
            await build({ items: [bbc, item('Bridge reopens after four years'), item('Council votes on the harbour')], read }).source.storiesFor(
                NEWS_KIND,
                undefined,
                NOW,
            );

            const later = await build({ items: [pbs, item('Gallery opens a new wing')], read }).source.storiesFor(NEWS_KIND, undefined, NOW);

            expect(later?.stories.map(story => story.headline)).toEqual(['Gallery opens a new wing.']);
            expect(logger.debug).toHaveBeenCalledWith(
                expect.stringContaining('under another headline'),
                expect.objectContaining({ read: expect.stringContaining('cornell faculty pass'), names: ['cornell'] }),
            );
        });

        // The signature is written through with the headline, so a release between the two bulletins
        // forgets nothing: the restart case `ReadLog` was given a store for, one level up.
        it('passes over it after a RESTART as well', async () => {
            const store = new MemoryStore();
            await build({ items: [bbc], read: readLog(store) }).source.storiesFor(NEWS_KIND, undefined, NOW);

            const afterRestart = await build({ items: [pbs, item('Gallery opens a new wing')], read: readLog(store) }).source.storiesFor(
                NEWS_KIND,
                undefined,
                NOW,
            );

            expect(afterRestart?.stories.map(story => story.headline)).toEqual(['Gallery opens a new wing.']);
        });

        it('declines a breaking bulletin about it once an ordinary bulletin has read the other wording', async () => {
            const read = readLog();
            await build({ items: [bbc], read }).source.storiesFor(NEWS_KIND, undefined, NOW);

            const breaking = { headline: pbs.title, feedId: 'deadair.rss:us', itemId: 'pbs-1' };
            const bulletin = await build({ items: [pbs], read }).source.storiesFor(NEWS_KIND, breaking, NOW);

            expect(bulletin).toEqual({ stories: [] });
            expect(logger.info).toHaveBeenCalledWith(expect.stringContaining('under another headline'), expect.anything());
        });

        it('reads both on a station whose language capitalises every noun, where a capital is not a name', async () => {
            const bulletin = await twoFeeds({ 'stream.language': 'de' }).source.storiesFor(NEWS_KIND, undefined, NOW);

            expect(bulletin?.stories.map(story => story.headline)).toHaveLength(3);
            expect(bulletin?.stories.map(story => story.headline)).toContain(
                "Cornell faculty vote 'no confidence' in university leadership after alleged fraternity gang rape.",
            );
        });
    });

    // One story to `sameStory`, and the second the story having MOVED. Modelled on the Texas Hill
    // Country floods of July 2025, teasers reworded.
    describe('a story that has moved since it was read', () => {
        const LATER = NOW + 3 * 3_600_000;
        const first = item('At least 24 dead after flash floods in the Texas Hill Country', {
            summary: 'The Guadalupe River rose 26 feet before dawn, and girls from Camp Mystic in Kerr County are missing.',
        });
        const update = (publishedAt: string): NewsItem =>
            item('Death toll from Texas floods climbs to 104', {
                id: 'ap-104',
                feedId: 'deadair.rss:us',
                publishedAt,
                summary: 'Searchers in Kerr County are still looking for girls missing from Camp Mystic along the Guadalupe River.',
            });
        const gallery = item('Gallery opens a new wing');

        const twice = async (later: NewsItem, values: Record<string, unknown> = {}) => {
            const read = readLog();
            await build({ items: [first], read }, values).source.storiesFor(NEWS_KIND, undefined, NOW);
            return { read, bulletin: await build({ items: [first, later, gallery], read }, values).source.storiesFor(NEWS_KIND, undefined, LATER) };
        };

        it('reads it as an update, saying which story it follows and when that was read', async () => {
            const { bulletin } = await twice(update('2026-08-15T14:00:00.000Z'));

            expect(bulletin?.stories).toEqual([
                expect.objectContaining({
                    headline: 'Death toll from Texas floods climbs to 104.',
                    follows: { headline: 'At least 24 dead after flash floods in the Texas Hill Country.', readAt: new Date(NOW).toISOString() },
                }),
                expect.not.objectContaining({ follows: expect.anything() }),
            ]);
            expect(bulletin?.recap).toBeUndefined();
            expect(logger.debug).toHaveBeenCalledWith(expect.stringContaining('read as an update'), expect.objectContaining({ figures: ['104'] }));
        });

        it('passes over a wording that was already published when the first was read, whatever its figures', async () => {
            const { bulletin } = await twice(update('2026-08-15T11:30:00.000Z'));

            expect(bulletin?.stories.map(story => story.headline)).toEqual(['Gallery opens a new wing.']);
        });

        it('passes over it when the operator has turned updates off', async () => {
            const { bulletin } = await twice(update('2026-08-15T14:00:00.000Z'), { [BULLETIN_KEYS.readUpdates]: 'false' });

            expect(bulletin?.stories.map(story => story.headline)).toEqual(['Gallery opens a new wing.']);
        });

        // Judged against everything read about the story, not only the latest read: a late copy that
        // brings back the FIRST report's figure is old news after the update.
        it('passes over a later copy that brings back a figure from an earlier read, after the update', async () => {
            const later = update('2026-08-15T14:00:00.000Z');
            const { read } = await twice(later);
            const echo = item('Texas floods: 24 dead in first hours, Kerr County says', {
                id: 'echo-24',
                feedId: 'deadair.rss:local',
                publishedAt: '2026-08-15T15:30:00.000Z',
                summary: 'Searchers in Kerr County are still looking for girls missing from Camp Mystic along the Guadalupe River.',
            });

            const next = await build({ items: [first, later, echo, gallery], read }).source.storiesFor(NEWS_KIND, undefined, LATER + 1_800_000);

            expect(next).toEqual({ stories: [] });
        });

        it('passes over one dated later than the bulletin being written', async () => {
            const { bulletin } = await twice(update('2026-08-15T18:00:00.000Z'));

            expect(bulletin?.stories.map(story => story.headline)).toEqual(['Gallery opens a new wing.']);
        });

        it('spends the update, so the bulletin after it does not read it again', async () => {
            const later = update('2026-08-15T14:00:00.000Z');
            const { read } = await twice(later);

            const next = await build({ items: [first, later, gallery], read }).source.storiesFor(NEWS_KIND, undefined, LATER + 1_800_000);

            expect(next).toEqual({ stories: [] });
        });
    });

    it('declines the slot when everything in the window has been read', async () => {
        // Silence rather than a repeat, on the same argument the freshness window is on: a listener
        // cannot tell a station reading this morning's headlines again from one that is simply wrong.
        const { source } = build({ items: three });

        await source.storiesFor(NEWS_KIND, undefined, NOW);

        expect(await source.storiesFor(NEWS_KIND, undefined, NOW)).toEqual({ stories: [] });
    });

    it('says so, at a level an operator will see', async () => {
        // The one line here worth attention: a station whose clock asks for news every half hour and
        // whose publisher posts three stories a day is silent at most bulletins, and only this says
        // why. A `debug` line would leave that looking like the news feature being broken.
        const { source } = build({ items: three });

        await source.storiesFor(NEWS_KIND, undefined, NOW);
        await source.storiesFor(NEWS_KIND, undefined, NOW);

        expect(logger.info).toHaveBeenCalledWith(expect.stringMatching(/already been read/i));
    });

    it('treats one story under two spellings as one story', async () => {
        // Two newsrooms carrying one headline is two ids and one thing a listener hears twice, which
        // is why the log is keyed on the words rather than on the publisher's id.
        const { source } = build({ items: [item('Bridge reopens after four years')] });
        await source.storiesFor(NEWS_KIND, undefined, NOW);

        const { source: same } = build();
        expect((await same.storiesFor(NEWS_KIND, undefined, NOW))?.stories).toHaveLength(1);

        const again = build({ items: [item('BRIDGE REOPENS, after four years!', { id: 'a-different-publisher' })] }, {});
        await again.source.storiesFor(NEWS_KIND, undefined, NOW);
        expect(await again.source.storiesFor(NEWS_KIND, undefined, NOW)).toEqual({ stories: [] });
    });

    it('forgets a story once it is older than the window it could be offered in', async () => {
        // The log is pruned against the same window the fetch uses, so it can never hold a story
        // that could still come back — which is what keeps it bounded without a sweep of its own.
        const { source } = build({ items: [item('Bridge reopens after four years')] }, { [BULLETIN_KEYS.maxAgeHours]: 12 });

        await source.storiesFor(NEWS_KIND, undefined, NOW);
        expect(await source.storiesFor(NEWS_KIND, undefined, NOW)).toEqual({ stories: [] });

        // A day later the entry is past the window, so the same headline is offerable again.
        const later = NOW + 25 * 3_600_000;
        expect((await source.storiesFor(NEWS_KIND, undefined, later))?.stories).toHaveLength(1);
    });
});

// What a band asks for, and what the station does when it cannot have it. The failure both halves
// are shaped against is the same one: a listener cannot tell a technology bulletin that is really
// the day's headlines from a station that has got it wrong.
// When the operator would rather the slot were filled than skipped. What has to hold is that a repeat
// is always the story read longest ago, that it is still inside the window, that the writer is told it
// is a repeat, and that a station repeating all afternoon says so once rather than every half hour.
describe('repeating, when everything fresh has been read', () => {
    const repeat = { [BULLETIN_KEYS.repeatWhenRead]: 'repeat', [BULLETIN_KEYS.storiesMin]: 1, [BULLETIN_KEYS.storiesMax]: 1 };
    const two = [item('Bridge reopens after four years'), item('Council votes on the harbour')];

    it('reads again the story read longest ago, and says it is a recap', async () => {
        const read = readLog();
        await read.keep(['Council votes on the harbour.'], NOW - 3 * 3_600_000);
        await read.keep(['Bridge reopens after four years.'], NOW - 3_600_000);

        const bulletin = await build({ items: two, read }, repeat).source.storiesFor(NEWS_KIND, undefined, NOW);

        expect(bulletin?.stories.map(story => story.headline)).toEqual(['Council votes on the harbour.']);
        expect(bulletin?.recap).toBe(true);
    });

    it('starts the story’s rest again, so the next recap reaches for a different one', async () => {
        const read = readLog();
        await read.keep(['Council votes on the harbour.'], NOW - 3 * 3_600_000);
        await read.keep(['Bridge reopens after four years.'], NOW - 3_600_000);

        await build({ items: two, read }, repeat).source.storiesFor(NEWS_KIND, undefined, NOW);
        const next = await build({ items: two, read }, repeat).source.storiesFor(NEWS_KIND, undefined, NOW + 1_800_000);

        expect(next?.stories.map(story => story.headline)).toEqual(['Bridge reopens after four years.']);
    });

    it('reads fresh news first, and is no recap when there is any', async () => {
        const read = readLog();
        await read.keep(['Council votes on the harbour.'], NOW - 3 * 3_600_000);

        const bulletin = await build({ items: two, read }, repeat).source.storiesFor(NEWS_KIND, undefined, NOW);

        expect(bulletin?.stories.map(story => story.headline)).toEqual(['Bridge reopens after four years.']);
        expect(bulletin?.recap).toBeUndefined();
    });

    it('still skips by default, and for anything but the one word, read as the string it is stored as', async () => {
        for (const value of [undefined, 'skip', '', 'true', 'yes']) {
            const read = readLog();
            await read.keep(['Council votes on the harbour.', 'Bridge reopens after four years.'], NOW - 3_600_000);
            const bulletin = await build({ items: two, read }, { [BULLETIN_KEYS.repeatWhenRead]: value }).source.storiesFor(
                NEWS_KIND,
                undefined,
                NOW,
            );
            expect(bulletin, String(value)).toEqual({ stories: [] });
        }
    });

    it('repeats a category’s own stories under its name before reaching for anything else', async () => {
        const technology = category('technology', { labels: ['Technology'], words: ['semiconductor'] });
        const read = readLog();
        await read.keep(['Semiconductor plant reopens.', 'Council votes on the harbour.'], NOW - 3_600_000);
        const page = [item('Council votes on the harbour'), item('Semiconductor plant reopens')];

        const bulletin = await build(
            { items: page, read, topics: [technology] },
            { ...repeat, [BULLETIN_KEYS.categoryFallback]: 'general' },
        ).source.storiesFor(NEWS_KIND, { topic: 'technology' }, NOW);

        expect(bulletin?.stories.map(story => story.headline)).toEqual(['Semiconductor plant reopens.']);
        expect(bulletin?.subject).toEqual({ key: 'technology', label: 'Technology' });
        expect(bulletin?.recap).toBe(true);
        // Its own stories were read, so it has not run dry.
        expect(activity.record).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'news.categoryEmpty' }));
    });

    it('repeats the general news for an empty category only where the operator chose the general news', async () => {
        const technology = category('technology', { labels: ['Technology'], words: ['semiconductor'] });
        const page = [item('Council votes on the harbour')];

        const skip = readLog();
        await skip.keep(['Council votes on the harbour.'], NOW - 3_600_000);
        const declined = await build({ items: page, read: skip, topics: [technology] }, repeat).source.storiesFor(
            NEWS_KIND,
            { topic: 'technology' },
            NOW,
        );
        expect(declined?.stories).toEqual([]);

        const general = readLog();
        await general.keep(['Council votes on the harbour.'], NOW - 3_600_000);
        const filled = await build(
            { items: page, read: general, topics: [technology] },
            { ...repeat, [BULLETIN_KEYS.categoryFallback]: 'general' },
        ).source.storiesFor(NEWS_KIND, { topic: 'technology' }, NOW);
        expect(filled?.stories.map(story => story.headline)).toEqual(['Council votes on the harbour.']);
        expect(filled?.subject).toBeUndefined();
        expect(filled?.recap).toBe(true);
    });

    it('says it is repeating once, and again only after a bulletin had fresh news', async () => {
        const recaps = new RecapWatch(activity, logger);
        const read = readLog();
        await read.keep(['Council votes on the harbour.', 'Bridge reopens after four years.'], NOW - 3_600_000);
        const repeating = () =>
            (activity.record as ReturnType<typeof vi.fn>).mock.calls.filter(([event]) => (event as { kind: string }).kind === 'news.repeating');

        await build({ items: two, read, recaps }, repeat).source.storiesFor(NEWS_KIND, undefined, NOW);
        await build({ items: two, read, recaps }, repeat).source.storiesFor(NEWS_KIND, undefined, NOW + 60_000);
        expect(repeating()).toHaveLength(1);

        await build({ items: [...two, item('Library extends its hours')], read, recaps }, repeat).source.storiesFor(
            NEWS_KIND,
            undefined,
            NOW + 120_000,
        );
        await build({ items: [...two, item('Library extends its hours')], read, recaps }, repeat).source.storiesFor(
            NEWS_KIND,
            undefined,
            NOW + 180_000,
        );
        expect(repeating()).toHaveLength(2);
    });

    it('never repeats a story older than the window, however long ago it was read', async () => {
        const read = readLog();
        await read.keep(['Council votes on the harbour.'], NOW - 3_600_000);
        // Only what the feed still offers inside the window is ever a candidate, and this feed offers
        // nothing fresh enough.
        const stale = [item('Council votes on the harbour', { publishedAt: '2026-08-14T08:00:00.000Z' })];
        const { source, fetchItems } = build({ items: stale, read }, repeat);

        await source.storiesFor(NEWS_KIND, undefined, NOW);

        expect(fetchItems).toHaveBeenCalledWith(expect.objectContaining({ since: new Date(NOW - 12 * 3_600_000).toISOString() }));
    });

    it('leaves a breaking bulletin alone: one already read is still declined', async () => {
        const read = readLog();
        await read.keep(['Bridge reopens after four years'], NOW - 60_000);

        const bulletin = await build({ items: two, read }, repeat).source.storiesFor(NEWS_KIND, { headline: 'Bridge reopens after four years' }, NOW);

        expect(bulletin).toEqual({ stories: [] });
    });
});

// The two settings together, on one page: a Technology bulletin whose only technology story has been
// read, beside a general story that has not. The order they compose in is the point: unread news of
// any kind beats a repeat, and a repeat of the category's own story keeps its name.
describe('the two fallbacks together', () => {
    const technology = category('technology', { labels: ['Technology'], words: ['semiconductor'] });
    const page = [item('Council votes on the harbour'), item('Semiconductor plant reopens')];
    const one = { [BULLETIN_KEYS.storiesMin]: 1, [BULLETIN_KEYS.storiesMax]: 1 };

    it.each([
        { category: 'skip', repeat: 'skip', reads: [], subject: 'technology', recap: undefined },
        { category: 'general', repeat: 'skip', reads: ['Council votes on the harbour.'], subject: undefined, recap: undefined },
        { category: 'skip', repeat: 'repeat', reads: ['Semiconductor plant reopens.'], subject: 'technology', recap: true },
        { category: 'general', repeat: 'repeat', reads: ['Council votes on the harbour.'], subject: undefined, recap: undefined },
    ])('category $category, repeat $repeat', async ({ category: fallback, repeat, reads, subject, recap }) => {
        const read = readLog();
        await read.keep(['Semiconductor plant reopens.'], NOW - 2 * 3_600_000);

        const bulletin = await build(
            { items: page, read, topics: [technology] },
            { ...one, [BULLETIN_KEYS.categoryFallback]: fallback, [BULLETIN_KEYS.repeatWhenRead]: repeat },
        ).source.storiesFor(NEWS_KIND, { topic: 'technology' }, NOW);

        expect(bulletin?.stories.map(story => story.headline)).toEqual(reads);
        expect(bulletin?.subject?.key).toBe(subject);
        expect(bulletin?.recap).toBe(recap);
    });
});

describe('what the bulletin is about', () => {
    const technology = category('technology', { labels: ['Technology'], words: ['semiconductor'] });
    const sport = category('sport', { labels: ['Sport'] });

    const page = [
        item('Council votes on the harbour'),
        item('Semiconductor plant reopens'),
        item('United win at the death', { categories: ['Sport'] }),
    ];

    it('reads only what belongs to the category the clock asked for', async () => {
        const { source } = build({ items: page, topics: [technology, sport] });

        const bulletin = await source.storiesFor(NEWS_KIND, { topic: 'technology' }, NOW);

        expect(bulletin?.stories.map(story => story.headline)).toEqual(['Semiconductor plant reopens.']);
        expect(bulletin?.subject).toEqual({ key: 'technology', label: 'Technology' });
    });

    it('reads a story because of the FEED it came from, whatever the story itself says', async () => {
        // The strongest of the three signals, and the only one that does not travel with a story:
        // the operator said this feed IS sport, on the feed, and nothing in the headline says so.
        const { source } = build({
            items: [item('Late drama at the death', { feedId: 'deadair.rss:back-pages' })],
            topics: [technology, sport],
            feedCategories: { 'deadair.rss:back-pages': 'sport' },
        });

        const bulletin = await source.storiesFor(NEWS_KIND, { topic: 'sport' }, NOW);

        expect(bulletin?.stories.map(story => story.headline)).toEqual(['Late drama at the death.']);
    });

    it('DECLINES a category with nothing in it rather than reading general news under its name', async () => {
        // The `clean-only` posture: demand a positive match, and pass over the slot when there is
        // none. Reading the harbour story out as a technology bulletin is the one outcome a listener
        // cannot tell from the station being broken.
        const { source } = build({ items: [item('Council votes on the harbour')], topics: [technology] });

        const bulletin = await source.storiesFor(NEWS_KIND, { topic: 'technology' }, NOW);

        expect(bulletin?.stories).toEqual([]);
        // The subject still travels, so the writer's decline and the row both say which category it
        // was: a slot passed over with no reason attached is what this whole feature is avoiding.
        expect(bulletin?.subject).toEqual({ key: 'technology', label: 'Technology' });
    });

    describe('when the operator would rather hear the general news', () => {
        const general = { [BULLETIN_KEYS.categoryFallback]: 'general' };

        it('reads the general news in place of an empty category, introduced as the news', async () => {
            const { source } = build({ items: [item('Council votes on the harbour')], topics: [technology] }, general);

            const bulletin = await source.storiesFor(NEWS_KIND, { topic: 'technology' }, NOW);

            expect(bulletin?.stories.map(story => story.headline)).toEqual(['Council votes on the harbour.']);
            // Dropped, which is the whole safeguard: with no subject both writers say plain "News",
            // so the harbour story is never introduced as the technology news.
            expect(bulletin?.subject).toBeUndefined();
        });

        it('still reads the category when the category has something', async () => {
            const { source } = build({ items: page, topics: [technology, sport] }, general);

            const bulletin = await source.storiesFor(NEWS_KIND, { topic: 'technology' }, NOW);

            expect(bulletin?.stories.map(story => story.headline)).toEqual(['Semiconductor plant reopens.']);
            expect(bulletin?.subject).toEqual({ key: 'technology', label: 'Technology' });
        });

        it('still passes over the slot when there is no general news either', async () => {
            const read = readLog();
            await read.keep(['Council votes on the harbour.'], NOW - 60_000);
            const { source } = build({ items: [item('Council votes on the harbour')], topics: [technology], read }, general);

            const bulletin = await source.storiesFor(NEWS_KIND, { topic: 'technology' }, NOW);

            expect(bulletin?.stories).toEqual([]);
            expect(bulletin?.subject).toEqual({ key: 'technology', label: 'Technology' });
        });

        it('still says the category ran dry, worded for what the station did instead', async () => {
            const { source } = build({ items: [item('Council votes on the harbour')], topics: [technology] }, general);

            await source.storiesFor(NEWS_KIND, { topic: 'technology' }, NOW);

            expect(activity.record).toHaveBeenCalledWith(
                expect.objectContaining({
                    kind: 'news.categoryEmpty',
                    detail: expect.stringContaining('reading the general news in that slot instead'),
                    data: expect.objectContaining({ fellBack: true }),
                }),
            );
        });

        it('keeps the general news it read out of the next bulletin, like any other', async () => {
            const read = readLog();
            const dry = { items: [item('Council votes on the harbour'), item('Ferry timetable changes')], topics: [technology], read };

            await build(dry, { ...general, [BULLETIN_KEYS.storiesMin]: 1, [BULLETIN_KEYS.storiesMax]: 1 }).source.storiesFor(
                NEWS_KIND,
                { topic: 'technology' },
                NOW,
            );
            const next = await build(dry, { [BULLETIN_KEYS.storiesMin]: 1, [BULLETIN_KEYS.storiesMax]: 1 }).source.storiesFor(
                NEWS_KIND,
                undefined,
                NOW + 60_000,
            );

            expect(next?.stories.map(story => story.headline)).toEqual(['Ferry timetable changes.']);
        });

        it('reads the stored text, and skips for anything it does not recognise', async () => {
            // A setting is a string. Only the one word turns the fallback on.
            for (const value of ['skip', '', 'true', 'General news', undefined]) {
                const { source } = build(
                    { items: [item('Council votes on the harbour')], topics: [technology] },
                    { [BULLETIN_KEYS.categoryFallback]: value },
                );
                expect((await source.storiesFor(NEWS_KIND, { topic: 'technology' }, NOW))?.stories, String(value)).toEqual([]);
            }
            const { source } = build(
                { items: [item('Council votes on the harbour')], topics: [technology] },
                { [BULLETIN_KEYS.categoryFallback]: ' General ' },
            );
            expect((await source.storiesFor(NEWS_KIND, { topic: 'technology' }, NOW))?.stories).toHaveLength(1);
        });
    });

    it('says an empty category out loud once, and again only after it has filled', async () => {
        // A producer writes on EDGES: a row per bulletin would make the activity feed a log file
        // with a primary key, and the station asks for one of these every half hour.
        const watch = new CategoryWatch(activity, logger);
        const dry = { items: [item('Council votes on the harbour')], topics: [technology], watch };

        await build(dry).source.storiesFor(NEWS_KIND, { topic: 'technology' }, NOW);
        await build(dry).source.storiesFor(NEWS_KIND, { topic: 'technology' }, NOW + 1_800_000);

        expect(activity.record).toHaveBeenCalledTimes(1);
        expect(activity.record).toHaveBeenCalledWith(expect.objectContaining({ kind: 'news.categoryEmpty' }));

        // It filled, and then ran dry again: two facts, two rows.
        await build({ items: page, topics: [technology], watch }).source.storiesFor(NEWS_KIND, { topic: 'technology' }, NOW + 3_600_000);
        await build(dry).source.storiesFor(NEWS_KIND, { topic: 'technology' }, NOW + 5_400_000);

        expect(activity.record).toHaveBeenCalledTimes(2);
    });

    it('covers whatever it finds when the band asked for nothing', async () => {
        const { source } = build({ items: page, topics: [technology, sport] });

        const bulletin = await source.storiesFor(NEWS_KIND, undefined, NOW);

        expect(bulletin?.stories).toHaveLength(3);
        expect(bulletin?.subject).toBeUndefined();
    });

    it('covers whatever it finds when the band names a category the station no longer holds', async () => {
        // Unreachable through the console, since deleting a category takes its bands with it. A row
        // edited by hand gets a general bulletin rather than a slot that can never be filled.
        const { source } = build({ items: page, topics: [technology] });

        const bulletin = await source.storiesFor(NEWS_KIND, { topic: 'gardening' }, NOW);

        expect(bulletin?.stories).toHaveLength(3);
        expect(bulletin?.subject).toBeUndefined();
    });

    it('spreads an unbriefed bulletin across categories rather than reading three of one', async () => {
        // A wire is newest-first, so three sport stories land together at teatime and the station
        // reads a sports bulletin it never announced as one.
        const sporty = [
            item('United win at the death', { categories: ['Sport'] }),
            item('City drop two points', { categories: ['Sport'] }),
            item('Rovers appoint a manager', { categories: ['Sport'] }),
            item('Semiconductor plant reopens'),
        ];
        const { source } = build({ items: sporty, topics: [technology, sport] });

        const bulletin = await source.storiesFor(NEWS_KIND, undefined, NOW);

        expect(bulletin?.stories.map(story => story.headline)).toEqual([
            'United win at the death.',
            'Semiconductor plant reopens.',
            'City drop two points.',
        ]);
    });

    it('keeps a story no category claims, and takes it in its turn', async () => {
        // Most stations will have categories covering a fraction of what their feeds carry, so
        // dropping the rest would silently narrow every bulletin to whatever happened to be
        // classified.
        const { source } = build({ items: page, topics: [technology] });

        const bulletin = await source.storiesFor(NEWS_KIND, undefined, NOW);

        expect(bulletin?.stories.map(story => story.headline)).toContain('Council votes on the harbour.');
    });

    it('tells a writer which of the station’s own categories a story belongs to', async () => {
        // The station's vocabulary, not the publisher's labels: what a writer might act on is "this
        // is one of ours and it is technology", never "the wire filed it under Gadgets".
        const { source } = build({ items: [item('Semiconductor plant reopens', { categories: ['Gadgets'] })], topics: [technology] });

        const bulletin = await source.storiesFor(NEWS_KIND, undefined, NOW);

        expect(bulletin?.stories[0]?.categories).toEqual(['technology']);
    });
});

/**
 * The station's refusal to read something is enforced in `NewsService`, before a story reaches here
 * at all, which is why there is no test of a withheld story below. What this checks is the half that
 * IS this file's: an off-air category is a rule rather than a subject, so nothing here ever hands a
 * writer one, gives one a turn in the spread, or lets a band be filled by one.
 */
describe('a category the station keeps off the air', () => {
    const shopping = category('shopping', { offAir: true, labels: ['Deals'], words: ['discount code'] });

    it('is never stamped on a story, however well it matches', async () => {
        const { source } = build({
            topics: [shopping],
            items: [item('Save on tents with this discount code', { categories: ['Deals'] })],
        });

        const bulletin = await source.storiesFor(NEWS_KIND, undefined, NOW);

        // The story is here only because this test stubs the service that would have withheld it.
        // What matters is that it arrives uncategorised: a writer is never told it is one of ours.
        expect(bulletin?.stories[0]?.categories).toEqual([]);
    });

    it('cannot be what a bulletin was asked for, so a band pointed at one reads generally', async () => {
        const { source } = build({
            topics: [shopping],
            items: [item('Council reopens the bridge')],
        });

        const bulletin = await source.storiesFor(NEWS_KIND, { topic: 'shopping' }, NOW);

        expect(bulletin?.subject).toBeUndefined();
        expect(bulletin?.stories.map(story => story.headline)).toEqual(['Council reopens the bridge.']);
    });
});

/**
 * What the operator's list actually buys, and the failure it answers is measured rather than
 * imagined: merged newest first, a publisher posting twenty times a day holds every top slot, and
 * this station read a technology feed's afternoon out as the day's news.
 */
describe("reading the station's feeds in turn", () => {
    const WORLD = 'deadair.rss:world';
    const SPORT = 'deadair.rss:sport';
    const TECH = 'deadair.rss:tech';

    /** A feed's own page, newest first, as `NewsService` answers one. */
    const page = (feedId: string, ...titles: string[]): NewsItem[] => titles.map(title => item(title, { feedId }));

    it('takes one story from each feed before going round again', async () => {
        const { source } = build(
            {
                byFeed: {
                    [WORLD]: page(WORLD, 'World one', 'World two', 'World three'),
                    [SPORT]: page(SPORT, 'Sport one', 'Sport two'),
                },
            },
            { ...roster(WORLD, SPORT), [BULLETIN_KEYS.storiesMin]: 4, [BULLETIN_KEYS.storiesMax]: 4 },
        );

        const bulletin = await source.storiesFor(NEWS_KIND, undefined, NOW);

        expect(bulletin?.stories.map(story => story.headline)).toEqual(['World one.', 'Sport one.', 'World two.', 'Sport two.']);
    });

    it("reads them in the station's order rather than the plugin's", async () => {
        const byFeed = { [WORLD]: page(WORLD, 'World one'), [SPORT]: page(SPORT, 'Sport one') };

        const worldFirst = await build({ byFeed }, roster(WORLD, SPORT)).source.storiesFor(NEWS_KIND, undefined, NOW);
        const sportFirst = await build({ byFeed }, roster(SPORT, WORLD)).source.storiesFor(NEWS_KIND, undefined, NOW);

        expect(worldFirst?.stories[0]?.headline).toBe('World one.');
        expect(sportFirst?.stories[0]?.headline).toBe('Sport one.');
    });

    // A quiet publisher costs the bulletin nothing: it stops taking turns rather than holding a
    // place, which is the whole reason a roster is safe to write.
    it('skips a feed with nothing to say and lets the next one fill', async () => {
        const { source } = build({ byFeed: { [WORLD]: page(WORLD, 'World one', 'World two'), [SPORT]: [] } }, roster(WORLD, SPORT));

        const bulletin = await source.storiesFor(NEWS_KIND, undefined, NOW);

        expect(bulletin?.stories.map(story => story.headline)).toEqual(['World one.', 'World two.']);
    });

    it('does not read a feed the station left off the list', async () => {
        const { source, fetchItems } = build({ byFeed: { [WORLD]: page(WORLD, 'World one'), [TECH]: page(TECH, 'Save on tents') } }, roster(WORLD));

        const bulletin = await source.storiesFor(NEWS_KIND, undefined, NOW);

        expect(fetchItems).toHaveBeenCalledTimes(1);
        expect(bulletin?.stories.map(story => story.headline)).toEqual(['World one.']);
    });

    it('still gives each feed its own share to reach into, so a quiet feed is not cut by a loud one', async () => {
        const { source, fetchItems } = build(
            { byFeed: { [WORLD]: page(WORLD, 'World one'), [SPORT]: page(SPORT, 'Sport one') } },
            roster(WORLD, SPORT),
        );

        await source.storiesFor(NEWS_KIND, undefined, NOW);

        // The oversample is per feed rather than shared out between them.
        for (const call of fetchItems.mock.calls) expect(call[0]).toEqual(expect.objectContaining({ limit: 3 * 4 }));
    });

    // A briefed bulletin has had its variety decided for it, so the turn-taking runs over what is
    // left after the category cut rather than instead of it.
    it('takes turns only among the stories a briefed bulletin may read', async () => {
        const { source } = build(
            {
                topics: [category('technology', { labels: ['Technology'] })],
                byFeed: {
                    [WORLD]: page(WORLD, 'A council meeting'),
                    [SPORT]: [item('Semiconductor plant opens', { feedId: SPORT, categories: ['Technology'] })],
                },
            },
            roster(WORLD, SPORT),
        );

        const bulletin = await source.storiesFor(NEWS_KIND, { topic: 'technology' }, NOW);

        expect(bulletin?.stories.map(story => story.headline)).toEqual(['Semiconductor plant opens.']);
    });

    /**
     * Reported from a station with forty-three feeds on its roster: asking every one at once had
     * bulletins come back empty from feeds that answer in under a second one at a time, because each
     * call also reads story pages and every page in the plugin queues on one bucket.
     */
    describe('a long roster', () => {
        const feeds = (count: number): string[] => Array.from({ length: count }, (_, index) => `deadair.rss:feed${index + 1}`);
        const later = async (ms: number): Promise<void> => await new Promise(resolve => setTimeout(resolve, ms));

        it('asks a few feeds at a time rather than all of them at once', async () => {
            const ids = feeds(12);
            // Nothing until the last feed, so every feed has to be asked.
            const byFeed = Object.fromEntries(ids.map((id, index) => [id, index === 11 ? page(id, 'At last') : []]));
            const { source, fetchItems } = build({ byFeed }, roster(...ids));
            let inFlight = 0;
            let most = 0;
            fetchItems.mockImplementation(async query => {
                inFlight += 1;
                most = Math.max(most, inFlight);
                await later(1);
                inFlight -= 1;
                return byFeed[query.feedId ?? ''] ?? [];
            });

            const bulletin = await source.storiesFor(NEWS_KIND, undefined, NOW);

            expect(fetchItems).toHaveBeenCalledTimes(12);
            expect(most).toBeGreaterThan(1);
            expect(most).toBeLessThanOrEqual(4);
            expect(bulletin?.stories.map(story => story.headline)).toEqual(['At last.']);
        });

        // Taking turns means the first round is one story from each feed in order, so once enough
        // feeds from the top have something, nothing further down can take a place.
        it('stops asking once the feeds at the top have settled the bulletin', async () => {
            const ids = feeds(20);
            const byFeed = Object.fromEntries(ids.map((id, index) => [id, page(id, `Story ${index + 1}`)]));
            const { source, fetchItems } = build({ byFeed }, roster(...ids));

            const bulletin = await source.storiesFor(NEWS_KIND, undefined, NOW);

            expect(bulletin?.stories.map(story => story.headline)).toEqual(['Story 1.', 'Story 2.', 'Story 3.']);
            expect(fetchItems.mock.calls.length).toBeLessThan(ids.length);
            expect(fetchItems.mock.calls.map(call => call[0].feedId)).toEqual(ids.slice(0, fetchItems.mock.calls.length));
        });

        it('keeps asking past feeds with nothing the station has not already said', async () => {
            const ids = feeds(8);
            const read = readLog();
            await read.keep(['Old one', 'Old two', 'Old three'], NOW);
            const byFeed = Object.fromEntries(
                ids.map((id, index) => [
                    id,
                    index < 3 ? page(id, ['Old one', 'Old two', 'Old three'][index] as string) : page(id, `New ${index + 1}`),
                ]),
            );
            const { source } = build({ byFeed, read }, roster(...ids));

            const bulletin = await source.storiesFor(NEWS_KIND, undefined, NOW);

            expect(bulletin?.stories.map(story => story.headline)).toEqual(['New 4.', 'New 5.', 'New 6.']);
        });

        // A feed further down answering first says nothing about the ones above it, so it cannot be
        // what ends the asking or what takes the first place.
        it('does not let a quick feed further down jump the one above it', async () => {
            const ids = feeds(6);
            const byFeed = Object.fromEntries(ids.map((id, index) => [id, page(id, `Story ${index + 1}`)]));
            const { source, fetchItems } = build({ byFeed }, roster(...ids));
            fetchItems.mockImplementation(async query => {
                if (query.feedId === ids[0]) await later(5);
                return byFeed[query.feedId ?? ''] ?? [];
            });

            const bulletin = await source.storiesFor(NEWS_KIND, undefined, NOW);

            expect(bulletin?.stories.map(story => story.headline)).toEqual(['Story 1.', 'Story 2.', 'Story 3.']);
        });
    });
});

// A news show's edition goes over its stories at length; a bulletin half an hour later reading the same
// headlines is the station repeating itself in a shorter voice.
describe('after a news edition', () => {
    const edition = {
        showId: 'show-1',
        sources: [{ title: 'Bridge reopens after four years', url: 'https://example.com/bridge' }, { title: 'Pasted text' }],
    };

    it("names the edition's linked stories, and nothing for a production that is not a show's", () => {
        expect(editionHeadlines(edition)).toEqual(['Bridge reopens after four years']);
        expect(editionHeadlines({ sources: edition.sources })).toEqual([]);
        expect(editionHeadlines({ showId: 'show-1' })).toEqual([]);
    });

    it('a bulletin passes over what the edition covered', async () => {
        const read = readLog();
        await read.keep(editionHeadlines(edition), NOW - 10 * 60_000);

        const { source } = build({ items: [item('Bridge reopens after four years'), item('Ferry service resumes')], read });
        const bulletin = await source.storiesFor(NEWS_KIND, undefined, NOW);

        expect(bulletin?.stories.map(story => story.headline)).toEqual(['Ferry service resumes.']);
    });
});

// A breaking bulletin is asked for about one story by `BreakingNewsWatch`, and reads that story
// rather than taking turns over the roster.
describe('a breaking bulletin', () => {
    const breaking = { headline: 'Dam gives way upstream', feedId: 'deadair.rss:alerts', itemId: 'id-dam' };
    const dam = item('Dam gives way upstream', { id: 'id-dam', feedId: 'deadair.rss:alerts', summary: 'Water reached the town at noon.' });

    it('reads only the story it was asked for, with its words, found again on its feed', async () => {
        const { source, fetchItems } = build({ items: [item('Something else'), dam] });

        const bulletin = await source.storiesFor(NEWS_KIND, breaking, NOW);

        expect(bulletin?.stories.map(story => story.headline)).toEqual(['Dam gives way upstream.']);
        expect(bulletin?.stories[0]?.summary).toBe('Water reached the town at noon.');
        expect(fetchItems).toHaveBeenCalledWith(expect.objectContaining({ feedId: 'deadair.rss:alerts' }));
    });

    it('reads the headline alone when the story has gone from its feed', async () => {
        const { source } = build({ items: [] });

        const bulletin = await source.storiesFor(NEWS_KIND, breaking, NOW);

        expect(bulletin?.stories).toEqual([expect.objectContaining({ headline: 'Dam gives way upstream.' })]);
        expect(bulletin?.stories[0]?.summary).toBeUndefined();
    });

    it('declines a story an ordinary bulletin has already read, and keeps the one it reads', async () => {
        const read = readLog();
        await read.keep(['Dam gives way upstream.'], NOW - 60_000);

        expect(await build({ items: [dam], read }).source.storiesFor(NEWS_KIND, breaking, NOW)).toEqual({ stories: [] });

        const fresh = readLog();
        await build({ items: [dam], read: fresh }).source.storiesFor(NEWS_KIND, breaking, NOW);
        expect(fresh.has('Dam gives way upstream.')).toBe(true);
    });
});
