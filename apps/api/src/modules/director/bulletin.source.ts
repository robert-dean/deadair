import { Injectable } from 'injectkit';
import { AppConfig } from '@maroonedsoftware/appconfig';
import { Logger } from '@maroonedsoftware/logger';
import { truncateSentences, type NewsItem } from '@deadair/plugin-sdk';
import { ActivityRecorder } from '#modules/activity/activity.recorder.js';
import { categoriesOf, newsTopicRules, type NewsTopicRules } from '#modules/news/news.classify.js';
import { NewsService } from '#modules/news/news.service.js';
import { feedRoster } from '#modules/news/news.settings.js';
import { TopicRepository } from '#modules/topics/topic.repository.js';
import { errorText } from '#modules/shared/error.text.js';
import type { BreakContext } from './break.request.js';
import type { BreakStory, BreakSubject } from './break.writer.js';
import { ReadLogStore } from './bulletin.read.store.js';
import { NEWS_KIND } from './news.break.writer.js';
import { numberInRange } from '#modules/shared/setting.numbers.js';
import { stationLanguage } from '#modules/stream/stream.settings.js';
import { settingIsOn } from '#modules/shared/setting.flags.js';
import { readsNames, sameStory, signatureOf, StoryRarity, updateOn, type SameStoryEvidence, type StorySignature } from './story.signature.js';

/**
 * The stories a bulletin is written from, fetched once and handed to whichever writer takes it.
 *
 * This is the `EnrichmentReadService.factsForTracks` of the news: everything that has to be decided
 * ONCE — which feeds, how many stories, how old is too old, and what a headline looks like when it
 * is read out loud — is decided here, so the model binding and the floor underneath it see exactly
 * the same substrate. A writer that fetched its own would make the floor do network I/O, which is
 * the one thing a floor must not do.
 *
 * ## Only for a kind that reports
 *
 * `storiesFor` answers `undefined` for every other kind, which is what keeps `WriteBreakJob` free
 * of a branch about news. It is a real answer rather than politeness: reading a feed costs a
 * request, and a talk break has no use for one.
 *
 * ## What it is ABOUT is decided here too
 *
 * A band on the format clock may ask for a bulletin about one of the operator's categories, which
 * arrives as `context.topic` on the segment. Resolving that key, classifying the page and cutting it
 * to the category all happen HERE for the same reason the freshness window does: both writers see
 * one substrate, and the model binding and the floor cannot disagree about what a technology
 * bulletin is.
 *
 * A category that matches nothing DECLINES the slot rather than falling back to general news, unless
 * the operator has said otherwise. That is the `clean-only` advisory posture — demand a positive
 * match, say so where an operator will see it, and never air the wrong thing under the right name —
 * and it is the same trade the freshness window and the read log already make: silence is a state
 * somebody can act on, and a general bulletin read under a category's name is not.
 *
 * `rotation.newsCategoryFallback` is that "otherwise", asked for by a station whose bands name
 * categories its forty feeds often leave empty, and which would rather hear the news than nothing.
 * What it falls back to is a GENERAL bulletin, with the subject dropped, which is what keeps the
 * posture intact: both writers say plain "News" when a bulletin carries no subject, so the harbour
 * story is never introduced as the technology news. The empty category is still reported, worded
 * for what the station did instead.
 *
 * ## Nothing here throws
 *
 * A publisher that is down, no plugin installed, nothing published since breakfast: all of them
 * answer with no stories, and the writer for the kind then declines. That is a slot the station
 * passes over, which is exactly what a segment that is not `ready` already costs it. The one thing
 * this must never do is put a bulletin on air that announces itself and then says nothing.
 */

/** The `deadair.settings` keys. In the `bulletins` group; the `rotation.` prefix is from when they sat under Rotation. */
export const BULLETIN_KEYS = {
    storiesMin: 'rotation.newsStoriesMin',
    storiesMax: 'rotation.newsStoriesMax',
    maxAgeHours: 'rotation.newsMaxAgeHours',
    /** What a bulletin about a category does when the category has nothing unread. See {@link CATEGORY_FALLBACKS}. */
    categoryFallback: 'rotation.newsCategoryFallback',
    /** What a bulletin does when every fresh story has been read. See {@link REPEAT_WHEN_READ}. */
    repeatWhenRead: 'rotation.newsRepeatWhenRead',
    /** Whether a story that has moved since it was read is read again, as an update. See `updateOn`. */
    readUpdates: 'rotation.newsReadUpdates',
} as const;

/**
 * On: an update ("Death toll climbs to 104" after "At least 24 dead") is the day's most important
 * news, and skipping it as a story already read is the station being wrong in silence. The switch is
 * there because the rule can mistake a late newsroom's own figures for the story moving, and the
 * operator who hears that should be able to stop it.
 */
export const DEFAULT_READ_UPDATES = true;

/**
 * What a category bulletin does when its category has nothing unread: pass over the slot, or read
 * the general news instead, introduced as the news and not as the category.
 */
export const CATEGORY_FALLBACKS = ['skip', 'general'] as const;
export type CategoryFallback = (typeof CATEGORY_FALLBACKS)[number];

/** Skip, which is what the station did before there was a choice. */
export const DEFAULT_CATEGORY_FALLBACK: CategoryFallback = 'skip';

/**
 * What a bulletin does when every story in the freshness window has already been read: pass over
 * the slot, or read again the ones read longest ago, presented as a recap.
 */
export const REPEAT_WHEN_READ = ['skip', 'repeat'] as const;
export type RepeatWhenRead = (typeof REPEAT_WHEN_READ)[number];

/** Skip, which is what the station did before there was a choice. */
export const DEFAULT_REPEAT_WHEN_READ: RepeatWhenRead = 'skip';

/** The stored choice, on {@link categoryFallback}'s rule. */
export function repeatWhenRead(config: AppConfig): RepeatWhenRead {
    const value = String(config.get(BULLETIN_KEYS.repeatWhenRead, DEFAULT_REPEAT_WHEN_READ)).trim().toLowerCase();
    return REPEAT_WHEN_READ.find(candidate => candidate === value) ?? DEFAULT_REPEAT_WHEN_READ;
}

/**
 * The stored fallback, with anything unrecognised read as the default. A setting is a string, and a
 * value nobody can parse is a setting nobody set.
 */
export function categoryFallback(config: AppConfig): CategoryFallback {
    const value = String(config.get(BULLETIN_KEYS.categoryFallback, DEFAULT_CATEGORY_FALLBACK)).trim().toLowerCase();
    return CATEGORY_FALLBACKS.find(candidate => candidate === value) ?? DEFAULT_CATEGORY_FALLBACK;
}

/**
 * How many stories a bulletin reads when the operator has not said, as the ends of a RANGE.
 *
 * Three is a headline round rather than a programme: at the length a voice reads, three headlines
 * and the words around them is most of a minute, and a station that stops for two minutes of news
 * every half hour is a news station that plays records. Two and four are that, either side.
 *
 * A range because the story COUNT is a bulletin's structural length, in the way `targetMs` is a
 * production's — the word ceiling is not, being a limit almost nothing reaches. A fixed count is a
 * station whose every news bulletin is the same shape, which is the thing a listener notices without
 * being able to say why.
 */
export const DEFAULT_STORY_COUNT_MIN = 2;
export const DEFAULT_STORY_COUNT_MAX = 4;

/**
 * How old a story may be and still be read as news, in hours.
 *
 * Twelve, because the failure is specific and bad: a feed that has not moved since yesterday
 * afternoon otherwise has the station reading last night's headlines as if they had just happened,
 * and a listener cannot tell that from the station being wrong. Silence on that boundary is better,
 * which is the same trade `segments.claims_item_id` makes about a forward promise.
 */
export const DEFAULT_MAX_AGE_HOURS = 12;

/** Ceilings, so a typo in a settings box cannot produce a ten-minute bulletin. */
export const MAX_STORY_COUNT = 8;
const MAX_AGE_HOURS = 168;

/**
 * How much further down the page to reach than will be read.
 *
 * Four times, where it was two. The two was sized for dropping entries with no usable headline; this
 * has to cover that AND everything the station has already read, which on a slow feed is most of the
 * front page. A publisher who posts three stories a morning and is asked for three every half hour
 * gives the same three back all day unless the ask reaches past them — see {@link ReadLog}.
 *
 * Bounded by `MAX_NEWS_ITEMS` inside `NewsService` either way, because this number reaches somebody
 * else's server.
 */
const OVERSAMPLE = 4;

/**
 * How much of a teaser a writer is shown.
 *
 * Sized to a sentence or two, which is all a teaser ever is: the publisher wrote it to be skimmed
 * next to a headline. It is the FALLBACK now rather than the substrate — see {@link MAX_BODY_CHARS}
 * — and is left short deliberately, because a story that could not be read is not made better by
 * being quoted at greater length.
 */
const MAX_SUMMARY_CHARS = 240;

/**
 * How much of the STORY a writer is shown.
 *
 * Three times the teaser, because this is the part a bulletin is written from and one paragraph is
 * not enough to say what happened in three separate stories. Not much more than three times, because
 * the same prompt carries the persona sheet, the content rules and the recent scripts, and a model
 * given two thousand words of newspaper writes like a newspaper.
 *
 * Cut on a SENTENCE rather than on a word, which is the load-bearing half: a story that stops
 * mid-clause is something a model finishes out of its own head, and a bulletin is the one kind of
 * break where inventing the end of a sentence is a station stating something false as fact.
 */
const MAX_BODY_CHARS = 700;

/**
 * What the station has already read out, so it does not read it again.
 *
 * ## The failure
 *
 * `fetchItems` answers newest-first and this took the top three, every bulletin, with nothing
 * remembering the last one. Measured on this station: the same three stories — a soap box derby, a
 * piece about graduates and AI, and a paused construction project — went out in twenty-seven
 * consecutive bulletins across seven hours, because that is what the feed had and the freshness
 * window is twelve hours. A listener hears a station with nothing to say pretending to have news.
 *
 * ## Memory is the authority, and {@link ReadLogStore} carries it across a restart
 *
 * This is a WORKING SET, not a record. What was reported is already durable in
 * `deadair.script_history`, one row per bulletin, which is where "what did the station say last
 * Tuesday" is answered. What this holds is only "may I say it again", a question with a twelve-hour
 * half-life, so `has` answers from memory and never waits on anything.
 *
 * It was memory ONLY for a long time, on the argument that a restart costs one repeated bulletin.
 * That was wrong twice over. A restart forgets every story in the window, so it costs a repeat of
 * each one still on the feed, spread over the bulletins that follow; and this station restarts on
 * every release, six or seven times on a busy day. Measured on air on 21 October: the same Russian
 * prisoner release and the same PHP vulnerability each read in three bulletins, with releases
 * between them, and on 20 October one headline read word for word at 13:07 and again at 14:32
 * across a 13:23 release.
 *
 * So what is kept is written through to the store, and read back on the first `keep` or `forget`
 * after boot. Both of those are awaited before any `has`, which is the order `storiesFor` already
 * asks in. A store that fails is logged and costs what memory alone always cost: a restart repeats
 * the window. It never costs a bulletin, because nothing here throws.
 *
 * ## Keyed on the HEADLINE rather than on the item id
 *
 * An id is per publisher, so one story carried by two newsrooms is two ids and one thing a listener
 * hears twice. The headline is what actually gets read out, which makes it the honest key.
 *
 * ## And beside it, what the story was ABOUT
 *
 * Two publishers wording one story differently are two keys, so each entry also holds the story's
 * {@link StorySignature} where the caller had one, and {@link coveredBy} answers for a story read
 * under ANOTHER headline as well as this one. Kept in a second set in the store, so the first still
 * answers exactly what it always did. See `story.signature.ts` for the rule and what it was set
 * against.
 *
 * ## Marked at SELECTION, not at air
 *
 * A bulletin that is chosen and then never airs — its render failed, its slot was cut — has still
 * spent its stories. That inaccuracy is bought deliberately, exactly as `chooseFacts` buys it for a
 * break's facts: the alternative is a read-log that has to be told what happened to a segment much
 * later, which is a second writer of the same fact and a way for the two to disagree.
 *
 * ## A SINGLETON, injected into a scoped {@link BulletinSource}
 *
 * This is the whole of why the log exists at all, and it was a field on `BulletinSource` for as long
 * as it had been written — which meant it never remembered anything. `BulletinSource` is `asScoped()`
 * because `NewsService` is, and the job runner opens a scope per execution, so every `WriteBreakJob`
 * built a fresh source with a fresh empty log, marked three headlines and dropped them. Measured on
 * air on 19 August: ten consecutive bulletins across thirty-three minutes read the same three
 * stories — the exact failure described above, with the fix for it in the tree and inert.
 *
 * So the STATE is lifted out and registered on its own, exactly as `AdvisoryWatch` is among the
 * scoped generators and for exactly that reason: a fact of the form "the station already said this"
 * has to outlive the scope that discovered it. Making `BulletinSource` itself a singleton is the
 * wrong half of the same idea, because it would capture a scoped `NewsService` at the root.
 *
 * The unit test could not see any of this: it held one `BulletinSource` and called `storiesFor`
 * twice, which is a lifetime the container never produces. A test for a thing that must outlive a
 * scope has to build a new source per bulletin, which is what the ones below now do.
 */
@Injectable()
export class ReadLog {
    private readonly readAt = new Map<string, number>();
    /** What each headline in {@link readAt} was about, where whoever kept it knew. */
    private readonly about = new Map<string, StorySignature>();
    /** The one read of the store this process makes, once it has succeeded. A failed one is tried again. */
    private restored?: Promise<void>;

    constructor(
        private readonly store: ReadLogStore,
        private readonly logger: Logger,
    ) {}

    /**
     * Wait until what an earlier process read has been merged in, so {@link has} can be believed.
     *
     * For a caller that only asks, the breaking-news watch: `keep` and `forget` both do this first,
     * and the watch has nothing to keep and no window of its own to prune against.
     */
    async ready(): Promise<void> {
        await this.restore();
    }

    /** Whether this headline has already gone out inside the window. Valid once `ready`, `keep` or `forget` has been awaited. */
    has(headline: string): boolean {
        return this.readAt.has(key(headline));
    }

    /**
     * When a story was read, under this headline or as one story with another (`sameStory`), or
     * `undefined` when it has not been inside the window.
     *
     * `rarity` is the window the caller is judging in, which is what makes a token evidence. The
     * latest of several matches is the one answered, so a story read twice rests from the second.
     * A match under another headline answers with that headline's KEY (as {@link key} folds it) and
     * `known`, every token of EVERY read it matches, which is what `updateOn` compares against. Valid when {@link has} is.
     */
    coveredBy(
        headline: string,
        signature: StorySignature | undefined,
        rarity: StoryRarity,
    ): { at: number; headline?: string; evidence?: SameStoryEvidence; known?: string[] } | undefined {
        const exact = this.readAt.get(key(headline));
        if (exact !== undefined || signature === undefined) return exact === undefined ? undefined : { at: exact };

        let found: { at: number; headline: string; evidence: SameStoryEvidence } | undefined;
        const known = new Set<string>();
        for (const [heard, theirs] of this.about) {
            const at = this.readAt.get(heard);
            if (at === undefined) continue;
            const evidence = sameStory(signature, theirs, rarity);
            if (evidence === undefined) continue;
            for (const token of theirs.tokens) known.add(token);
            if (found === undefined || at > found.at) found = { at, headline: heard, evidence };
        }
        return found === undefined ? undefined : { ...found, known: [...known] };
    }

    /** What every story read inside the window was about, for a caller with no window of its own to measure rarity in. */
    signatures(): StorySignature[] {
        return [...this.about.values()];
    }

    /**
     * Mark everything this bulletin is about to read.
     *
     * A bare headline is kept by its words alone; one with its signature can also be recognised under
     * another headline later, which is what every bulletin and breaking story now keeps.
     */
    async keep(stories: readonly (string | { headline: string; signature?: StorySignature })[], now: number): Promise<void> {
        await this.restore();
        const entries = stories.map(story =>
            typeof story === 'string'
                ? { key: key(story) }
                : { key: key(story.headline), ...(story.signature === undefined ? {} : { signature: story.signature }) },
        );
        for (const entry of entries) {
            this.readAt.set(entry.key, now);
            if (entry.signature !== undefined) this.about.set(entry.key, entry.signature);
        }
        await this.persist('keep', () => this.store.save(entries, now));
    }

    /**
     * Drop anything older than the window it could still be offered in.
     *
     * Called on the way IN rather than when a bulletin is kept, which is the whole of the fix it
     * replaces: pruning inside {@link keep} ran only when stories were selected, so the one station
     * that needs it most — a feed so slow that every bulletin declines — was the one station whose
     * log never aged out and never let a story become sayable again.
     *
     * Pruned against the same window the fetch uses, so the log can never hold a story that could
     * still be offered, which is what keeps it bounded without a sweep of its own.
     */
    async forget(before: number): Promise<void> {
        await this.restore();
        for (const [seen, at] of this.readAt) {
            if (at < before) {
                this.readAt.delete(seen);
                this.about.delete(seen);
            }
        }
        await this.persist('prune', () => this.store.prune(before));
    }

    /**
     * What an earlier process read, merged under what this one has.
     *
     * Merged rather than assigned, keeping the later instant of the two, so a read that lands after
     * this process has already kept something cannot hand a story back.
     */
    private restore(): Promise<void> {
        this.restored ??= this.store.load().then(
            saved => {
                for (const [heard, at] of saved.read) {
                    if (at > (this.readAt.get(heard) ?? Number.NEGATIVE_INFINITY)) this.readAt.set(heard, at);
                }
                // What this process kept since boot is newer than anything saved before it.
                for (const [heard, signature] of saved.about) if (!this.about.has(heard)) this.about.set(heard, signature);
                if (saved.read.size > 0)
                    this.logger.debug('director: the read log was restored', { headlines: saved.read.size, signatures: saved.about.size });
            },
            (error: unknown) => {
                this.restored = undefined;
                this.logger.warn(
                    `director: the read log could not be restored, so a story read before the restart may be read again (${errorText(error)})`,
                );
            },
        );
        return this.restored;
    }

    private async persist(what: string, write: () => Promise<void>): Promise<void> {
        try {
            await write();
        } catch (error) {
            this.logger.warn(`director: the read log could not ${what} in its store (${errorText(error)})`);
        }
    }
}

/**
 * The headlines an episode of one of the station's own shows read from the news, for {@link ReadLog}.
 *
 * A news show's edition goes over its stories at length, so a bulletin half an hour later reading the
 * same headlines is the station repeating itself in a shorter voice. Marked when the edition is placed
 * in the running order rather than when it is commissioned: an edition is made up to three hours
 * ahead, and marking then would starve every bulletin in between of the very stories it has not yet
 * covered. Placement is minutes before air, which is `ReadLog`'s "marked at selection" argument again.
 *
 * Only a source with an address: what a news show reads is a feed's stories, each with its link, and
 * pasted text has no headline a bulletin could read. Nothing for a production that is not a show's.
 */
export function editionHeadlines(production: { showId?: string; sources?: readonly { title: string; url?: string }[] }): string[] {
    if (production.showId === undefined) return [];
    return (production.sources ?? []).filter(source => source.url !== undefined).map(source => source.title);
}

/** A headline as the thing a listener would hear, so two spellings of one story are one story. */
const key = (headline: string): string =>
    headline
        .toLowerCase()
        .normalize('NFD')
        .replace(/\p{Diacritic}/gu, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();

/** The first of each headline, in order, keyed exactly as {@link ReadLog} keys them. */
const distinct = (stories: readonly BreakStory[]): BreakStory[] => {
    const seen = new Set<string>();
    return stories.filter(story => {
        const heard = key(story.headline);
        if (seen.has(heard)) return false;
        seen.add(heard);
        return true;
    });
};

/**
 * Says out loud when a category the clock asks for has nothing in it.
 *
 * `AdvisoryWatch`'s shape and its argument, one kind of break over: a bulletin that declines because
 * its category matched nothing is CORRECT and must not be silent about it — a station whose
 * technology band has been passing over its slot all afternoon and a station whose feeds are down
 * produce the same quiet half-hours and want opposite fixes.
 *
 * Its own singleton for `AdvisoryWatch`'s reason as well: `BulletinSource` is scoped, so an edge flag
 * on it would reset before it could suppress anything and the feed would take a row every bulletin.
 * Keyed by category, because two categories running dry are two facts.
 */
@Injectable()
export class CategoryWatch {
    private readonly reported = new Set<string>();

    constructor(
        private readonly activity: ActivityRecorder,
        private readonly logger: Logger,
    ) {}

    /**
     * The rising edge: this category had nothing in the window the bulletin could read.
     *
     * `fellBack` says whether the station read the general news in its place, which is the same fact
     * with a different outcome: the operator still needs to see that the category ran dry, or a band
     * that has quietly been general news all week looks like one that is working.
     */
    empty(subject: BreakSubject, offered: number, fellBack = false): void {
        if (this.reported.has(subject.key)) return;
        this.reported.add(subject.key);

        this.logger.info(
            fellBack
                ? 'director: a bulletin asked for a category with nothing in it, so the station read the general news instead'
                : 'director: a bulletin asked for a category with nothing in it, so the station passed over the slot',
            { topic: subject.key, offered },
        );
        void this.activity.record({
            module: 'director',
            kind: 'news.categoryEmpty',
            detail:
                `The clock asks for a ${subject.label} bulletin, and none of the ${offered} stories the station could read belongs to that ` +
                (fellBack
                    ? 'category, so it is reading the general news in that slot instead, introduced as the news rather than as the category. ' +
                      'It will until something in the category does, or until the category is pointed at a feed that carries it.'
                    : 'category. It will pass over that slot until something does, or until the category is pointed at a feed that carries it.'),
            data: { topic: subject.key, offered, fellBack },
        });
    }

    /** The falling edge, so a category that fills up again is reported the next time it runs dry. */
    filled(subject: BreakSubject): void {
        if (!this.reported.delete(subject.key)) return;
        this.logger.info('director: a category the station had nothing for has stories again', { topic: subject.key });
    }
}

/**
 * The `context` keys a breaking bulletin's request carries: the one story it was asked for.
 *
 * Written by `BreakingNewsWatch` and read by {@link BulletinSource.storiesFor}, and nothing else
 * reads them. All three are strings, so the request row stays JSON-safe.
 */
export const BREAKING_CONTEXT = { headline: 'headline', feedId: 'feedId', itemId: 'itemId' } as const;

/** The story a breaking bulletin was asked to read, out of its request's context. */
export interface BreakingStory {
    headline: string;
    feedId?: string;
    itemId?: string;
}

/** The story a request named, or `undefined` for an ordinary bulletin. */
export function breakingStoryOf(context: BreakContext | undefined): BreakingStory | undefined {
    const text = (key: string): string | undefined => {
        const value = context?.[key];
        return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
    };

    const headline = text(BREAKING_CONTEXT.headline);
    if (headline === undefined) return undefined;

    const feedId = text(BREAKING_CONTEXT.feedId);
    const itemId = text(BREAKING_CONTEXT.itemId);
    return { headline, ...(feedId === undefined ? {} : { feedId }), ...(itemId === undefined ? {} : { itemId }) };
}

/**
 * How far down its feed a breaking story is looked for when the bulletin is written.
 *
 * The watch saw it near the top minutes ago, so ten is generous; a story that has fallen further
 * than that in the time it took to write the break is read from its headline alone.
 */
const BREAKING_LOOKUP_LIMIT = 10;

/** What a bulletin was given to read, and what it is about. */
export interface Bulletin {
    stories: readonly BreakStory[];
    /** The category the format clock asked for, when it asked for one. */
    subject?: BreakSubject;
    /** Every story here was read before, so the bulletin is a round-up rather than news just in. See {@link repeatWhenRead}. */
    recap?: true;
}

/**
 * Says out loud when bulletins start repeating, and quietly when they stop.
 *
 * {@link CategoryWatch}'s shape: a station repeating all afternoon is one fact, so it is one row on
 * the activity feed, written on the rising edge, rather than a row every half hour.
 */
@Injectable()
export class RecapWatch {
    private repeatingNow = false;

    constructor(
        private readonly activity: ActivityRecorder,
        private readonly logger: Logger,
    ) {}

    /** The rising edge: this bulletin read only stories it had read before. */
    repeating(count: number): void {
        if (this.repeatingNow) return;
        this.repeatingNow = true;

        this.logger.info('director: every fresh story has been read, so bulletins are repeating the ones read longest ago as a recap', { count });
        void this.activity.record({
            module: 'director',
            kind: 'news.repeating',
            detail:
                'Every story in the news window has already been read, so bulletins are reading again the ones read longest ago, as a ' +
                'round-up. They go back to new stories as soon as the feeds carry some.',
            data: { count },
        });
    }

    /** The falling edge, so the next spell of repeats is reported too. */
    fresh(): void {
        if (!this.repeatingNow) return;
        this.repeatingNow = false;
        this.logger.info('director: bulletins have fresh stories to read again');
    }
}

@Injectable()
export class BulletinSource {
    constructor(
        private readonly news: NewsService,
        /** See {@link ReadLog}. A singleton beside this scoped class, written through to Redis. */
        private readonly read: ReadLog,
        private readonly topics: TopicRepository,
        /** See {@link CategoryWatch}. A singleton for the same reason the read log is. */
        private readonly watch: CategoryWatch,
        /** See {@link RecapWatch}. A singleton for the same reason. */
        private readonly recaps: RecapWatch,
        private readonly config: AppConfig,
        private readonly logger: Logger,
    ) {}

    /**
     * What this break has to report, or `undefined` when it is not that sort of break.
     *
     * `now` is a parameter rather than a call to the clock so the staleness window is testable, and
     * because the caller already has the instant it is writing for. `random` is one for the same
     * reason: a test that cannot pin the roll is a test of nothing.
     */
    async storiesFor(
        kind: string,
        context: BreakContext | undefined,
        now: number = Date.now(),
        random: () => number = Math.random,
    ): Promise<Bulletin | undefined> {
        if (kind !== NEWS_KIND) return undefined;

        // Asked before anything else, so a station with no news plugin costs nothing and says
        // nothing: `BreakPlanner` would not have planted this break if nothing could write the kind,
        // but a plugin can be uninstalled between planting and writing.
        if (!this.news.hasNews()) return { stories: [] };

        // A bulletin somebody asked for about ONE story reads that story and nothing else, rather
        // than taking turns over the roster: it exists because that story arrived. See
        // `BreakingNewsWatch`.
        const breaking = breakingStoryOf(context);
        if (breaking !== undefined) return await this.breakingStory(breaking, now);

        // Picked per bulletin rather than fixed, so the station's news is not the same shape every
        // half hour. Spent immediately: `wanted` reaches both the ask below and `ReadLog`, so a
        // bulletin that asked for four has rested four whether or not it airs — the inaccuracy
        // `chooseFacts` documents, unchanged in kind by there being a range.
        const wanted = this.howManyStories(random);
        const maxAgeHours = numberInRange(
            this.config.get(BULLETIN_KEYS.maxAgeHours, DEFAULT_MAX_AGE_HOURS),
            DEFAULT_MAX_AGE_HOURS,
            { min: 1, max: MAX_AGE_HOURS },
            Math.floor,
        );
        const roster = feedRoster(this.config);

        // Every category this station holds, read once: the one this bulletin was asked for cuts the
        // page down, and the rest are what a general bulletin spreads across.
        const rules = await this.categories();
        const asked = subjectOf(context, rules);

        try {
            const windowMs = maxAgeHours * 3_600_000;
            // Asked for beside the stories rather than folded into them: what a feed IS is the
            // operator's word about the feed, and a `NewsItem` is the publisher's own entry. A
            // plugin that could not answer contributes nothing, which is a bulletin classified on
            // what its stories say — the state every station was in before feeds carried a category.
            const declared = await this.feedCategories();
            // Asked for more than will be read, because the cut below drops anything without a
            // usable headline and anything the station has already said, and a bulletin that came up
            // two short of what the operator asked for is a worse read than one that reached a
            // little further down the page. See `OVERSAMPLE`.
            const limit = wanted * OVERSAMPLE;
            const since = new Date(now - windowMs).toISOString();

            // Before the filter, and before the fetch now that the fetch consults it, so a story that
            // has aged past the window is sayable again even on a station whose every recent
            // bulletin declined. See `ReadLog.forget`.
            await this.read.forget(now - windowMs);

            const offer = (page: readonly NewsItem[]): BreakStory[] => page.flatMap(item => toStory(item, rules, declared.get(item.feedId)) ?? []);
            // `about` has no default: an explicit `undefined` is the general pass, and a default would
            // quietly turn it back into the category.
            //
            // `read` defaults to the headline alone, which is all the roster's settling can ask: it
            // runs while pages are still arriving, and rarity is measured over the whole window. Once
            // every page is in, the cut asks by what each story is ABOUT as well (`readAt` below). A
            // roster that settled on a story that turns out to have been read under another headline
            // reaches further down the pages it already holds, so the cost is the occasional bulletin
            // a story short, never a repeat.
            const eligibleIn = (
                page: readonly BreakStory[],
                about: BreakSubject | undefined,
                read: (story: BreakStory) => boolean = story => this.read.has(story.headline),
            ): BreakStory[] => {
                const unread = page.filter(story => !read(story));
                // Cut to what this bulletin is about, when it was asked for one.
                return about === undefined ? unread : unread.filter(story => (story.categories ?? []).includes(about.key));
            };

            // A roster is asked feed by feed and kept feed by feed, which is what makes the station's
            // order mean anything: `NewsService` merges newest first, so a publisher posting twenty
            // times a day took every slot from one posting three times whatever order they were
            // written in. Each feed also gets its own `limit`, so a quiet feed is never cut short by
            // a loud one, and its own share of the article budget the plugin spends. A feed the
            // station no longer offers answers nothing and drops out, which `NewsService` logs by
            // name.
            //
            // In the roster's order and a few at a time, and it stops once the answer is settled.
            // See `inRosterOrder`.
            const pages =
                roster.length === 0
                    ? [await this.news.fetchItems({ limit, since })]
                    : await inRosterOrder(
                          roster,
                          async feedId => await this.news.fetchItems({ feedId, limit, since }),
                          read => read.filter(page => eligibleIn(offer(page), asked).length > 0).length >= wanted,
                      );

            // Each feed's page carried the whole way down, so the round below has something to take
            // turns over. Flattened only where a COUNT is wanted.
            const offeredBy = pages.map(offer);
            const offered = offeredBy.flat();

            // What each story is ABOUT, for the cut below. Rarity is measured over one copy of each
            // headline, or a story two feeds carried word for word would count its own tokens twice.
            // See `story.signature.ts`.
            const names = readsNames(stationLanguage(this.config));
            const signatures = new Map<BreakStory, StorySignature>(offered.map(story => [story, signatureOf(story, { names })]));
            const rarity = new StoryRarity(distinct(offered).map(story => signatures.get(story) as StorySignature));

            // When each offered story was read, under its own headline or as one story with another.
            // A story read under ANOTHER headline is said at debug, with what joined them, because
            // that is the line a wrong join would be found by.
            //
            // Unless it is an UPDATE on what was read (`updateOn`): published after the station read
            // the earlier one, with a figure in its headline the earlier one never had. That is the
            // story having moved, which is news, so it stays unread and carries what it follows for
            // the writer. Never for a headline read word for word, which is the same news again.
            const readUpdates = settingIsOn(this.config, BULLETIN_KEYS.readUpdates, DEFAULT_READ_UPDATES);
            const readAt = new Map<BreakStory, number>();
            const follows = new Map<BreakStory, NonNullable<BreakStory['follows']>>();
            for (const story of offered) {
                const covered = this.read.coveredBy(story.headline, signatures.get(story), rarity);
                if (covered === undefined) continue;
                const update =
                    readUpdates && covered.headline !== undefined && covered.known !== undefined
                        ? updateOn(story, { known: covered.known, readAt: covered.at }, now)
                        : undefined;
                if (update !== undefined && covered.headline !== undefined) {
                    // The earlier story's own words where it is still on offer, and the folded key
                    // the log holds where it has slid off every page.
                    const earlier = offered.find(other => key(other.headline) === covered.headline)?.headline ?? covered.headline;
                    follows.set(story, { headline: earlier, readAt: new Date(covered.at).toISOString() });
                    this.logger.debug('director: a story in the news window moves on one already read, so it is read as an update', {
                        story: story.headline,
                        read: earlier,
                        ...update,
                    });
                    continue;
                }
                readAt.set(story, covered.at);
                if (covered.headline !== undefined) {
                    this.logger.debug('director: a story in the news window was read earlier under another headline, so it is passed over', {
                        story: story.headline,
                        read: covered.headline,
                        ...covered.evidence,
                    });
                }
            }
            const isRead = (story: BreakStory): boolean => readAt.has(story);
            const unread = offered.filter(story => !isRead(story));

            // The stories one bulletin about `about` (or about anything) would read off these pages.
            //
            // Two ways of ordering one page, and which applies is decided by whether the operator
            // wrote a running order. With a roster the station's own turn-taking is the answer and
            // `spread` would fight it; without one there is a single merged page and `spread` is
            // what stops one category taking all of it. A briefed bulletin has had its variety
            // decided for it either way.
            //
            // One story carried by two feeds is two items with one headline, and `ReadLog` only
            // stops it airing in a LATER bulletin. Both copies went into one on 10 October, and the
            // floor read the same story twice in a row. Before the cut, so the count is still met.
            //
            // Two newsrooms headlining one event differently is the same fault under two keys, so the
            // first story of each EVENT is kept too, which is the one the roster's order reached first.
            const choose = (about: BreakSubject | undefined): BreakStory[] => {
                const eligibleBy = offeredBy.map(page => eligibleIn(page, about, isRead));
                const eligible =
                    roster.length === 0 ? (about === undefined ? spread(eligibleBy[0] ?? []) : (eligibleBy[0] ?? [])) : inTurn(eligibleBy);
                return this.oneOfEach(distinct(eligible), signatures, rarity).slice(0, wanted);
            };

            const fallback = categoryFallback(this.config);
            let stories = choose(asked);
            let subject = asked;
            let recap = false;

            // The category is empty. DECLINED rather than filled with general news, which is the
            // whole point of asking for one: a listener cannot tell a technology bulletin that is
            // really the day's headlines from a station that has got it wrong.
            //
            // Unless the operator chose the general news instead, in which case the bulletin is read
            // with its subject DROPPED, so neither writer calls it the category. The pages are the
            // ones already fetched: a roster asked for a category that turned out empty never
            // settled, so it was read all the way down and nothing further is worth asking.
            if (asked !== undefined && stories.length === 0 && fallback === 'general') {
                const general = choose(undefined);
                if (general.length > 0) {
                    stories = general;
                    subject = undefined;
                }
            }

            // Nothing the station has not already said. DECLINED rather than repeated, on the same
            // argument the freshness window is on: a feed that has not moved and a station reading
            // this morning's headlines again at teatime are the same wrongness, and a listener
            // cannot tell either from the station simply being wrong. Passing over the slot is
            // something the station is built to absorb.
            //
            // Unless the operator would rather the slot were filled, in which case the stories read
            // LONGEST AGO are read again, and the bulletin says it is a recap so the writer presents
            // them as a round-up rather than as news just in. Still only what is inside the window,
            // so this never reaches back past what the freshness rule allows. The category's own
            // stories first, keeping its subject; then, where the operator chose the general news
            // over an empty category, anything.
            if (stories.length === 0 && repeatWhenRead(this.config) === 'repeat') {
                const pools = asked === undefined ? [undefined] : fallback === 'general' ? [asked, undefined] : [asked];
                for (const about of pools) {
                    const again = this.longestAgo(offered, about, wanted, readAt, signatures, rarity);
                    if (again.length === 0) continue;
                    stories = again;
                    subject = about;
                    recap = true;
                    break;
                }
            }

            // Said on the EDGE and on the activity feed, because a slot passed over every half hour
            // all afternoon is otherwise invisible. Reported once the outcome is known, so the
            // sentence can say what the station did instead: a category whose own stories were read
            // again as a recap has not run dry, and one replaced by the general news has.
            if (asked !== undefined) {
                if (subject !== undefined && stories.length > 0) this.watch.filled(asked);
                else this.watch.empty(asked, offered.length, stories.length > 0);
            }

            if (stories.length === 0) {
                if (asked !== undefined) return { stories: [], subject: asked };
                // Said at info rather than debug, and it is the one line here worth an operator's
                // attention: a station whose clock asks for news every half hour and whose publisher
                // posts three stories a day is silent at most bulletins, and this is what says so.
                if (offered.length > 0)
                    this.logger.info('director: every story in the news window has already been read, so the bulletin was skipped');
                return { stories: [] };
            }

            // Kept whether fresh or repeated: a story read again starts its rest again, which is what
            // makes the next recap reach for a different one.
            await this.read.keep(
                stories.map(story => ({ headline: story.headline, signature: signatures.get(story) as StorySignature })),
                now,
            );
            if (recap) this.recaps.repeating(stories.length);
            else this.recaps.fresh();

            // At debug, because this runs on every bulletin and the interesting version of it is
            // the one where a bulletin turned out to be short.
            //
            // `repeats` counts what the log actually turned away. It was `offered - using`, which is
            // everything past the `wanted` cut as well — so on a full page it read `repeats=9` on
            // every bulletin whether or not one story had been heard before, and stayed pinned at 9
            // through the ten repeated bulletins above. A number that cannot move is a number that
            // cannot report the fault it is there to report.
            this.logger.debug('director: read the news for a bulletin', {
                offered: offered.length,
                using: stories.length,
                repeats: offered.length - unread.length,
                feeds: roster.length === 0 ? 'all' : roster.length,
                topic: asked?.key ?? 'anything',
                ...(asked !== undefined && subject === undefined ? { fellBack: 'general' } : {}),
                ...(recap ? { recap: true } : {}),
                ...(follows.size === 0 ? {} : { updates: stories.filter(story => follows.has(story)).length }),
            });
            // What each update follows, put on last: everything above keys on the stories as offered.
            const told = stories.map(story => {
                const earlier = follows.get(story);
                return earlier === undefined ? story : { ...story, follows: earlier };
            });
            return { stories: told, ...(subject === undefined ? {} : { subject }), ...(recap ? { recap: true as const } : {}) };
        } catch (error) {
            // `NewsService` already absorbs a failing plugin, so reaching here means something
            // further in broke. Still not a fault worth failing the break over: the writer declines,
            // the station passes over the slot, and the next bulletin tries again.
            this.logger.info(`director: the news could not be read for a bulletin (${errorText(error)})`);
            return { stories: [] };
        }
    }

    /**
     * The one story a breaking bulletin was asked for, found again on its feed so the writer has its
     * words as well as its headline.
     *
     * Looked up rather than carried, because a request row is the wrong place for seven hundred
     * characters of somebody else's article, and the watch asked for headlines only. A story that
     * cannot be found again (the feed is down, the publisher pulled it, it slid off the page) is read
     * from its headline alone, which is what the floor reads anyway.
     *
     * Declined when the station has already read it, which is the case of an ordinary bulletin
     * taking the story between the watch asking and this being written: the station would otherwise
     * break into its programme to say what it said five minutes ago. Kept in the read log on the way
     * out, so the next ordinary bulletin does not read it again either.
     */
    private async breakingStory(asked: BreakingStory, now: number): Promise<Bulletin> {
        try {
            await this.read.ready();
            if (this.read.has(asked.headline)) {
                this.logger.info('director: a breaking story was read in a bulletin before its own could air, so it was skipped');
                return { stories: [] };
            }

            const rules = await this.categories();
            const found =
                asked.feedId === undefined || asked.itemId === undefined
                    ? undefined
                    : (await this.news.fetchItems({ feedId: asked.feedId, limit: BREAKING_LOOKUP_LIMIT })).find(item => item.id === asked.itemId);
            const story = toStory(found ?? { title: asked.headline }, rules, undefined);
            if (story === undefined) return { stories: [] };

            // Judged against what the station has read, which is the only window this path has: it
            // asked one feed for one story. A breaking story an ordinary bulletin read under another
            // newsroom's headline is the station breaking in to say what it said five minutes ago.
            const signature = signatureOf(story, { names: readsNames(stationLanguage(this.config)) });
            const covered = this.read.coveredBy(story.headline, signature, new StoryRarity([...this.read.signatures(), signature]));
            if (covered !== undefined) {
                if (covered.headline !== undefined) {
                    this.logger.info('director: a breaking story was read in a bulletin under another headline, so it was skipped', {
                        read: covered.headline,
                    });
                }
                return { stories: [] };
            }

            await this.read.keep([{ headline: story.headline, signature }], now);
            this.logger.debug('director: read a breaking story for its bulletin', { found: found !== undefined });
            return { stories: [story] };
        } catch (error) {
            // `storiesFor`'s rule: the writer declines and the station passes over the slot.
            this.logger.info(`director: a breaking story could not be read for its bulletin (${errorText(error)})`);
            return { stories: [] };
        }
    }

    /**
     * The first of each EVENT among these stories, in order, where `distinct` keeps the first of each
     * headline.
     *
     * A later story is dropped when it is one story with one already KEPT (`sameStory`), never with
     * one already dropped: a chain of three where only neighbours match would otherwise drop the
     * third on evidence it does not share with anything read. Each drop is logged at debug with what
     * joined them, so a wrong one can be found.
     */
    private oneOfEach(stories: readonly BreakStory[], signatures: ReadonlyMap<BreakStory, StorySignature>, rarity: StoryRarity): BreakStory[] {
        const kept: BreakStory[] = [];
        for (const story of stories) {
            const signature = signatures.get(story);
            const twin =
                signature === undefined
                    ? undefined
                    : kept.flatMap(other => {
                          const theirs = signatures.get(other);
                          const evidence = theirs === undefined ? undefined : sameStory(signature, theirs, rarity);
                          return evidence === undefined ? [] : [{ other, evidence }];
                      })[0];
            if (twin === undefined) {
                kept.push(story);
                continue;
            }
            this.logger.debug('director: two headlines in the news window are one story, so a bulletin reads only the first', {
                kept: twin.other.headline,
                dropped: story.headline,
                ...twin.evidence,
            });
        }
        return kept;
    }

    /**
     * The stories read longest ago, about `about` or about anything, for a bulletin that repeats.
     *
     * Only what is still offered, so only what the freshness window allows, and only what has been
     * read (everything here has, or a fresh bulletin would have taken it). Oldest-read first; a sort
     * is stable, so stories read in the same bulletin keep the order the feeds gave them. One of
     * each event, for the reason a fresh bulletin keeps one: a recap reading two wordings of one story
     * is the repeat this file exists to stop, twice over.
     */
    private longestAgo(
        offered: readonly BreakStory[],
        about: BreakSubject | undefined,
        wanted: number,
        readAt: ReadonlyMap<BreakStory, number>,
        signatures: ReadonlyMap<BreakStory, StorySignature>,
        rarity: StoryRarity,
    ): BreakStory[] {
        const pool = distinct(offered.filter(story => readAt.has(story) && (about === undefined || (story.categories ?? []).includes(about.key))));
        const oldestFirst = [...pool].sort((a, b) => (readAt.get(a) ?? 0) - (readAt.get(b) ?? 0));
        return this.oneOfEach(oldestFirst, signatures, rarity).slice(0, wanted);
    }

    /**
     * How many stories THIS bulletin reads, out of the station's range.
     *
     * The two ends are read as an unordered pair rather than refused, on the resolver rule this
     * whole file follows: a row that is already stored must cost the station its preference, never
     * its ability to read the news. The console refuses the pair where somebody types it.
     *
     */
    private howManyStories(random: () => number): number {
        const low = numberInRange(
            this.config.get(BULLETIN_KEYS.storiesMin, DEFAULT_STORY_COUNT_MIN),
            DEFAULT_STORY_COUNT_MIN,
            { min: 1, max: MAX_STORY_COUNT },
            Math.floor,
        );
        const high = numberInRange(
            this.config.get(BULLETIN_KEYS.storiesMax, DEFAULT_STORY_COUNT_MAX),
            DEFAULT_STORY_COUNT_MAX,
            { min: 1, max: MAX_STORY_COUNT },
            Math.floor,
        );

        const from = Math.min(low, high);
        const to = Math.max(low, high);

        // Inclusive at both ends, or a range of 2 to 4 never reads four and the setting says
        // something it does not mean.
        return from + Math.min(to - from, Math.floor(random() * (to - from + 1)));
    }

    /**
     * The station's own categories, as rules.
     *
     * Read per bulletin rather than held, for the reason the planner reads its bands per pass: an
     * operator who has just pointed a category at a feed should hear it on the next bulletin rather
     * than after a restart. A station that has named none answers `[]`, which classifies nothing and
     * is exactly what every station did before categories existed.
     */
    private async feedCategories(): Promise<Map<string, string>> {
        try {
            return await this.news.feedCategories();
        } catch (error) {
            // The categories() rule, one signal down: a menu that could not be read is a bulletin
            // judged on the words alone, never a slot lost.
            this.logger.info(`director: the feeds could not be asked what they are (${errorText(error)})`);
            return new Map();
        }
    }

    private async categories(): Promise<NewsTopicRules[]> {
        try {
            return (await this.topics.list(NEWS_KIND)).map(newsTopicRules);
        } catch (error) {
            // A read that failed is a station with no categories for this bulletin, which is a
            // general bulletin — never a reason to lose the slot. A band that asked for a category
            // then finds nothing carrying it and declines, which is the honest outcome.
            this.logger.info(`director: the news categories could not be read (${errorText(error)})`);
            return [];
        }
    }
}

/**
 * Which category this bulletin was asked for, out of the context its band stamped.
 *
 * A key naming a category the station no longer holds answers `undefined`, so the bulletin covers
 * whatever it finds. That cannot happen through the console — deleting a category takes its bands
 * with it — so reaching here means somebody edited a row by hand, and a general bulletin is a better
 * answer than a slot that can never be filled again.
 *
 * A category marked OFF AIR is treated exactly the same way, and it is the case that can actually
 * arrive: a band written before the switch was turned on still points at it. Such a category is a
 * rule about what the station will not say rather than a subject, `categoriesOf` never stamps one on
 * a story, and a subject resolved here would therefore claim the slot and then decline it on every
 * pass, forever, reporting an empty category each time. Answering `undefined` turns that into an
 * ordinary general bulletin.
 */
function subjectOf(context: BreakContext | undefined, rules: readonly NewsTopicRules[]): BreakSubject | undefined {
    const key = typeof context?.topic === 'string' ? context.topic.trim() : '';
    if (key.length === 0) return undefined;

    const held = rules.find(rule => rule.key === key && !rule.offAir);
    return held === undefined ? undefined : { key: held.key, label: held.label };
}

/**
 * Feeds a roster bulletin asks at once.
 *
 * It asked every feed on the roster at once, and a reported station with forty-three on it had
 * bulletins come back empty from feeds that answer in under a second one at a time. Every one of
 * those calls reads its feed and then up to four story pages, and the pages share one bucket at one
 * a second across every publisher (`ARTICLE_RATE_PER_SECOND` in the RSS plugin): forty-three calls
 * at once is a queue of a hundred and seventy pages behind eight-second deadlines, in no particular
 * order, so the feeds whose stories were actually read out had no better claim on it than the
 * fortieth. Four is the figure that station settled on.
 */
const ROSTER_CONCURRENCY = 4;

/**
 * Each feed on the roster read, in order, no more than {@link ROSTER_CONCURRENCY} at a time, until
 * `enough` says the feeds read so far have settled the bulletin.
 *
 * Stopping early is exact rather than a shortcut, and `inTurn` is why: its first round takes one
 * story from each feed in the station's order, so once an unbroken run of feeds from the top of the
 * roster has as many feeds with something to say as the bulletin wants, nothing further down can
 * take a place. A station with forty feeds and a bulletin of four stories reads about four of them,
 * rather than forty to throw thirty-six away.
 *
 * `enough` is only asked about that unbroken run from the top, never about whatever happened to
 * answer first, because a feed further down finishing early says nothing about the ones above it.
 * Feeds already in flight when it says yes are waited for and kept; they come after the run, so
 * they cannot change what is taken.
 */
async function inRosterOrder<T>(
    roster: readonly string[],
    read: (feedId: string) => Promise<T>,
    enough: (pages: readonly T[]) => boolean,
): Promise<T[]> {
    const pages: T[] = [];
    const done: boolean[] = [];
    let next = 0;

    const fromTheTop = (): T[] => {
        const run: T[] = [];
        for (let index = 0; index < next && done[index] === true; index += 1) run.push(pages[index] as T);
        return run;
    };

    const worker = async (): Promise<void> => {
        while (next < roster.length && !enough(fromTheTop())) {
            const index = next;
            next += 1;
            pages[index] = await read(roster[index] as string);
            done[index] = true;
        }
    };

    await Promise.all(Array.from({ length: Math.min(ROSTER_CONCURRENCY, roster.length) }, worker));
    return pages.slice(0, next);
}

/**
 * One story from each feed in turn, in the station's order, then round again.
 *
 * What the operator's list actually buys. The alternative every version of this had before was one
 * page merged newest first, which sounds fair and is not: a publisher posting twenty times a day
 * holds every one of the top slots, so a station following a wire, a local paper and a technology
 * site read the technology site. Measured on this station's own bulletins, where a technology
 * feed's afternoon output went out as the day's news.
 *
 * A feed with nothing left simply stops taking turns rather than holding a place, so a quiet
 * publisher costs the bulletin nothing and the next feed fills. Within a feed the order is whatever
 * that feed answered with, which is newest first — the station decides between feeds and the
 * publisher decides inside one.
 *
 * Everything is kept and only the ORDER changes, exactly as in {@link spread}: a bulletin whose
 * first feed is the only one with anything unread still gets its full count, from that feed.
 */
function inTurn(pages: readonly (readonly BreakStory[])[]): BreakStory[] {
    const taken: BreakStory[] = [];
    const deepest = Math.max(0, ...pages.map(page => page.length));

    for (let round = 0; round < deepest; round += 1) {
        for (const page of pages) {
            const story = page[round];
            if (story !== undefined) taken.push(story);
        }
    }

    return taken;
}

/**
 * The page, ordered so one category cannot take the whole bulletin while others go unread.
 *
 * A round over the categories represented, newest first within each, then everything that follows.
 * The failure it fixes is ordinary rather than exotic: a wire is newest-first, three sport stories
 * land together at teatime, and the station reads a sports bulletin it never announced as one.
 *
 * A story with no category is kept and takes its turn, because most stations will have categories
 * that cover a fraction of what their feeds carry — dropping the rest would silently narrow every
 * bulletin to whatever happened to be classified.
 */
function spread(stories: readonly BreakStory[]): readonly BreakStory[] {
    const first: BreakStory[] = [];
    const rest: BreakStory[] = [];
    const used = new Set<string>();

    for (const story of stories) {
        // The strongest match, which `categoriesOf` already sorted to the front: what a listener
        // would call this story is the category that claimed it most confidently.
        const category = story.categories?.[0];
        if (category === undefined || !used.has(category)) {
            if (category !== undefined) used.add(category);
            first.push(story);
            continue;
        }

        rest.push(story);
    }

    // Everything is kept and only the ORDER changes, so a bulletin on a page where one category
    // holds every story still gets its full count: the second and third sport stories are behind
    // everything else rather than dropped.
    return [...first, ...rest];
}

/** One story, or nothing when there is no headline worth reading. */
function toStory(
    item: { title: string; summary?: string; content?: string; feedName?: string; feedId?: string; publishedAt?: string; categories?: string[] },
    rules: readonly NewsTopicRules[],
    /** What the feed this came from says it is, which outranks anything the story says about itself. */
    feedCategory: string | undefined,
): BreakStory | undefined {
    const headline = speakable(item.title);
    if (headline === undefined) return undefined;

    // Both stripped of the headline where they open with it, and stripped before either is cut, so
    // the cut spends its characters on the story rather than on a sentence the writer is shown
    // twice. See {@link withoutEchoedHeadline}.
    const summary = withoutEchoedHeadline(item.summary?.trim(), item.title, headline);
    const body = withoutEchoedHeadline(item.content?.trim(), item.title, headline);

    const shownSummary = wholeSentences(summary, MAX_SUMMARY_CHARS);
    const shownBody = wholeSentences(body, MAX_BODY_CHARS);

    return {
        headline,
        ...(shownSummary === undefined ? {} : { summary: shownSummary }),
        ...(shownBody === undefined ? {} : { body: shownBody }),
        ...(item.feedName === undefined ? {} : { source: item.feedName }),
        ...(item.publishedAt === undefined ? {} : { publishedAt: item.publishedAt }),
        // The station's OWN categories, strongest match first — not the publisher's labels, which
        // are one of the three things those are judged on. Classified here so both writers and the
        // cut below read one answer.
        categories: categoriesOf({ ...item, ...(feedCategory === undefined ? {} : { feedCategory }) }, rules).map(match => match.key),
    };
}

/**
 * A feed's own mark that it cut its text short: an ellipsis, three dots, or either in brackets, at
 * the very end. `[…]` is what WordPress puts on an excerpt.
 */
const TRUNCATION_MARK = /\s*(?:…|\.{3}|\[\s*(?:…|\.{3})\s*\])\s*$/u;

/**
 * Whole sentences of a story's text within `maxChars`, or nothing.
 *
 * ## Why a fragment never reaches a writer
 *
 * A feed's teaser is often the opening of the article cut off at a length, and marked with an
 * ellipsis. Both writers read it as the story: the floor took it as the "opening sentence" because a
 * fragment has no sentence boundary to stop at, and read it aloud ellipsis and all. Measured on the
 * live station on 2026-10-01: "…set off a firestorm of protests around the …" closed a bulletin.
 * A model shown the same fragment finishes the sentence out of its own head, which in a bulletin is
 * the station stating something false as fact (see {@link MAX_BODY_CHARS}).
 *
 * So a feed-truncated text keeps only the sentences it completed before the cut, and a text with
 * none is dropped. The same rule replaces the teaser's raw character slice, which cut mid-word, and
 * the body's fallback to a word cut, which appended an ellipsis of its own: either way, half a
 * sentence is worse than the headline alone, and the headline is what a story with no text gets.
 */
function wholeSentences(text: string | undefined, maxChars: number): string | undefined {
    let value = text?.trim();
    if (value === undefined || value.length === 0) return undefined;

    const cutByFeed = TRUNCATION_MARK.test(value);
    if (cutByFeed) value = value.replace(TRUNCATION_MARK, '').trimEnd();
    if (value.length === 0) return undefined;

    // A feed sometimes marks a cut right after a full stop, which leaves a complete sentence.
    const complete = !cutByFeed || /[.!?]["'”’)\]]*$/u.test(value);
    if (complete && value.length <= maxChars) return value;

    // Strictly shorter than the fragment, so the cut has to land on a sentence the text finished.
    const cut = truncateSentences(value, Math.min(maxChars, value.length - 1));
    // `truncateSentences` falls back to a word cut ending in "…" when no sentence fits.
    return /[.!?]["'”’)\]]*$/u.test(cut) ? cut : undefined;
}

/**
 * A story's text with the headline taken off the front, where it opened with it.
 *
 * ## Why this is here
 *
 * The writer is shown a headline and, underneath it, the story — two labels which the prompt leans
 * on hard, because one is the published sentence and the other is what happened. **21 of the 34
 * stories in this station's captured prompts had a body that BEGAN with its own headline, word for
 * word**, so what the writer actually saw under two labels was one sentence twice. Asked to report
 * what the text says, a model reports it: that is most of the headline-then-restatement the aired
 * bulletins are full of, and no amount of prompt is going to talk a writer out of reading something
 * it was shown.
 *
 * It comes from an aggregator. A feed whose links point at the aggregator rather than at the
 * publisher gives the article fetcher the aggregator's own page, whose prose is the headline
 * followed by other outlets' headlines. But nothing here detects that, deliberately — the echo is
 * worth removing wherever it comes from, and a publisher who opens an article with its own title is
 * just as well served.
 *
 * ## What it will not do
 *
 * Only a PREFIX, and only the whole headline. A headline quoted in the middle of an article is the
 * article referring to itself and is prose; a body that merely shares its first few words with the
 * headline is the ordinary case of a story that starts where its title does. Both are left alone,
 * because the failure this removes is exact duplication and anything looser starts cutting the lead
 * sentence off real reporting.
 *
 * Both forms of the title are tried, since they differ: the RAW one is what a body echoes, and
 * {@link speakable}'s is what the writer is shown after the publisher's tail comes off.
 */
function withoutEchoedHeadline(text: string | undefined, title: string, headline: string): string | undefined {
    if (text === undefined || text.length === 0) return text;

    const flat = (value: string) => value.replace(/\s+/g, ' ').trim().toLowerCase();
    const subject = flat(text);

    for (const candidate of [title, headline.replace(/[.!?]$/, '')]) {
        const prefix = flat(candidate);
        if (prefix.length === 0 || !subject.startsWith(prefix)) continue;

        // Counted on the FLATTENED text and then cut from the original, so the characters the
        // flattening collapsed are not left behind: a body indented under its own headline has
        // several spaces where the comparison saw one. Walking the original until it has spent the
        // prefix's worth of non-space characters is what keeps the two in step.
        return spendPrefix(text, prefix.length).replace(/^[\s\p{Pd}:;,.·|—–]+/u, '');
    }

    return text;
}

/** The original text past a prefix measured on its whitespace-collapsed form. See {@link withoutEchoedHeadline}. */
function spendPrefix(text: string, length: number): string {
    let spent = 0;
    let index = 0;
    let wasSpace = false;

    while (index < text.length && spent < length) {
        const isSpace = /\s/.test(text[index] as string);
        // A run of whitespace is one character to the comparison, so only the first of it is spent.
        if (!isSpace || !wasSpace) spent += 1;
        wasSpace = isSpace;
        index += 1;
    }

    return text.slice(index);
}

/**
 * How long a trailing "— Publisher" tail may be before it is taken to be part of the headline.
 *
 * Publishers append their own name to a headline for a browser tab, and it is read out as part of
 * the sentence by anything that does not take it off. Bounded rather than greedy because a dash is
 * ordinary punctuation in a headline — "Council votes — and adjourns" is a sentence, not a byline —
 * and the difference between the two is length.
 */
const MAX_PUBLISHER_TAIL = 30;

/** A separator followed by a short tail, at the very end. Built from the bound so the two agree. */
const PUBLISHER_TAIL = new RegExp(`\\s+[-–—|]\\s+[^-–—|]{1,${MAX_PUBLISHER_TAIL}}$`, 'u');

/**
 * A headline as something a voice can read.
 *
 * Whitespace collapsed, the publisher's own furniture taken off the end, and a full stop put on it
 * so three headlines in a row do not run into one sentence. Done here rather than in either writer,
 * so the model and the floor are reading the same words.
 */
function speakable(title: string): string | undefined {
    let text = title.replace(/\s+/g, ' ').trim();
    if (text.length === 0) return undefined;

    // A trailing separator plus a short tail: " - BBC News", " | Sky News", " — The Guardian".
    text = text.replace(PUBLISHER_TAIL, '').trim();
    if (text.length === 0) return undefined;

    return /[.!?]$/.test(text) ? text : `${text}.`;
}
