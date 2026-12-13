/**
 * The time, as a thing a station can say out loud.
 *
 * A break is written minutes before it airs and rendered into audio that cannot be re-cut, so a
 * segment naming an exact time is a segment that will be wrong by the time anybody hears it. The
 * station therefore says "just after nine" rather than "it's nine oh one", which is what a presenter
 * says anyway.
 *
 * ## The phrasing and its expiry are one object
 *
 * {@link roughTime} answers with the words AND the window they stay true in, because how long a
 * wording lasts is a fact about the wording: "just after nine" is good for a few minutes and
 * "coming up to half past" stops being true the moment it is half past. Deriving the window
 * somewhere else would be a second thing that can disagree with the first, and the disagreement
 * would only ever show up on air.
 *
 * The window is what `segments.claims_time_from` / `claims_time_until` are stamped from, and the
 * director checks it at hand-over exactly as it checks `claims_item_id`: a break whose words have
 * expired is dropped rather than aired. Silence on one boundary beats a wrong fact.
 *
 * ## Station-local, not UTC and not the server's
 *
 * A station is a place and its listeners are in it, so the zone is the operator's
 * ({@link CLOCK_KEYS.timezone}) and the host's is only the fallback. See
 * [station-moment](https://github.com/robert-dean/deadair/discussions/38), which makes the same argument for everything else that will
 * eventually want to know what time it is.
 */

import type { AppConfig } from '@maroonedsoftware/appconfig';

/** The `deadair.settings` keys. In the `station` group, beside its name and its presenter's. */
export const CLOCK_KEYS = {
    timezone: 'station.timezone',
    namesTheTime: 'station.namesTheTime',
} as const;

/**
 * Whether the station may name the HOUR, as opposed to the half of the day.
 *
 * ## Why an operator can switch off a phrasing that reads perfectly well
 *
 * The words are not the problem. {@link roughTime} answers with a window it stays true in, the
 * window is stamped onto the row, and the hand-over refuses a break that reaches its slot outside
 * it — a chain that is correct at every link and that depends entirely on one thing being true:
 * that `air.clock.ts` projects a LOWER bound, so a break lands at or after the moment it was told.
 *
 * On the live station it does not. Measured 2026-08-30 over the afternoon's breaks: every one that
 * carried an hour phrasing reached its slot 8 to 11 minutes BEFORE the window it named, which is
 * the direction `air.clock.ts` calls the unsurvivable one, and eight of the nine breaks in one
 * broadcast were dropped for it. The two that aired were a welcome, whose claim is a six-hour
 * daypart, and one talk break that landed inside its window by 52 seconds.
 *
 * So the projection is wrong by more than the narrowest phrasing tolerates, and until it is right
 * the hour is a promise the station cannot keep. The daypart is: it claims hours rather than
 * minutes, and it survived every boundary the hour phrasings died on.
 *
 * **Off by default, and this is a stop-gap rather than a preference.** It is a setting rather than
 * a deletion because the phrasing is worth having back the moment the projection earns it, and a
 * row is how an operator turns it back on to check. Nothing else about the break changes: a writer
 * handed no clock already says nothing about the hour, which is the same shape as a break whose
 * `airs_at` was never stamped.
 */
export const NAMES_THE_TIME_DEFAULT = false;

/**
 * Whether some words carry a given phrasing of the time.
 *
 * Case-insensitive, and that is not politeness: a model told to use these words verbatim will still
 * capitalise them at the start of a sentence, and a station whose break said "Coming up to three"
 * had its claim silently dropped for the capital C. Measured on the running station, where every
 * timed break the model wrote went to air unguarded.
 */
export const saysTime = (script: string, time: RoughTime): boolean => script.toLowerCase().includes(time.words.toLowerCase());

/**
 * The window a script's own words hold it to, out of everything it was offered, or `undefined`.
 *
 * A break can be told the time two ways — the hour as {@link roughTime} and the half of the day as
 * {@link dayPart} — and may use either, both or neither. Each is a claim with its own lifetime, so
 * the answer is the INTERSECTION of the ones it actually made: a break saying both "just after half
 * past eleven" and "this morning" is stale the moment the first expires, and one saying only "this
 * morning" is good until noon.
 *
 * Undefined when the script made no time claim at all, which is the ordinary case and is what keeps
 * a break that never mentioned the hour from being dropped for a promise it did not make. Absent
 * offers are skipped, so a caller can hand over whatever the moment happened to have.
 */
export function timeClaimIn(script: string, ...offered: readonly (RoughTime | undefined)[]): { from: number; until: number } | undefined {
    return claimOf(offered.filter((time): time is RoughTime => time !== undefined && saysTime(script, time)));
}

/**
 * A claim narrowed to the day a model break was told it is, or that day alone when the break claimed nothing.
 *
 * Unconditional where {@link timeClaimIn} searches the script, because there is nothing to search for:
 * told it is Christmas Day, a model says "Merry Christmas", which contains none of the words it was
 * given, and that line is untrue the moment the break slides past midnight. Stamping a break that never
 * mentioned the day is the safe direction, for {@link timeClaimFor}'s reason: it is rewritten rather than
 * aired wrong, and only if it runs late across midnight.
 */
export function heldToOccasion(
    claim: { from: number; until: number } | undefined,
    occasion: RoughTime | undefined,
): { from: number; until: number } | undefined {
    if (occasion === undefined) return claim;
    return {
        from: Math.max(claim?.from ?? occasion.validFrom, occasion.validFrom),
        until: Math.min(claim?.until ?? occasion.validUntil, occasion.validUntil),
    };
}

/**
 * How much sooner than its window a break may air when nobody could read whether it named the time.
 *
 * Fifteen minutes, to clear the 8 to 11 minutes early that {@link NAMES_THE_TIME_DEFAULT} measured on
 * the live station, and short enough that a break which did say the hour is still only a little ahead.
 * Not measured on a station outside English: it is a margin over the one number there is.
 */
export const UNREAD_CLAIM_EARLY_MS = 15 * 60_000;

/**
 * {@link timeClaimIn} for a station in any language: the same answer in English, and outside it
 * every phrasing the break was offered, as though it had used them all.
 *
 * The phrasings are English and the script is not, so there is nothing to search for. Taking every
 * offer as said is the safe direction for the reason the claim exists at all: a break stamped with a
 * claim it did not make is dropped or rewritten when it runs late, where a break that stated the time
 * and was stamped with nothing airs it wrong.
 *
 * **That argument holds for running late and not for arriving early**, which is why the window opens
 * {@link UNREAD_CLAIM_EARLY_MS} sooner here. A late break is written again, so the claim costs it the
 * words. An early one cannot be (`BreakPlanner.staleClaims` refuses it, since a rewrite would derive
 * the same phrasing), so it is dropped, and a bulletin that never mentioned the time cost the station
 * the bulletin (discussion 868). What this costs is a break that did say the time airing up to
 * fifteen minutes ahead of it.
 */
export function timeClaimFor(
    script: string,
    language: string | undefined,
    ...offered: readonly (RoughTime | undefined)[]
): { from: number; until: number } | undefined {
    if (language === undefined) return timeClaimIn(script, ...offered);

    const claim = claimOf(offered.filter((time): time is RoughTime => time !== undefined));
    return claim === undefined ? undefined : { from: claim.from - UNREAD_CLAIM_EARLY_MS, until: claim.until };
}

/** The window every one of `said` holds true in, or `undefined` for none. */
function claimOf(said: readonly RoughTime[]): { from: number; until: number } | undefined {
    if (said.length === 0) return undefined;

    return {
        from: Math.max(...said.map(time => time.validFrom)),
        until: Math.min(...said.map(time => time.validUntil)),
    };
}

/**
 * The daypart a script names that cannot be true, given the one it was told, or `undefined`.
 *
 * ## Why this is not an equality check
 *
 * The prompt already asks, in as many words, and a model still does not always comply: of the nine
 * scripts this station wrote that named a daypart while having been told one, three agreed and six
 * did not — and every one of the six had reached for "tonight". So asking is necessary and is
 * demonstrably not sufficient.
 *
 * But refusing everything that is not the exact word told would refuse half of those six for
 * nothing. Three of them were told "this evening" and said "tonight", which is not an error: a
 * presenter at nine in the evening may call it either, and {@link DAYPARTS_ROUND_THE_CLOCK} draws
 * the line at ten only because a table has to draw it somewhere. The other three were told "this
 * morning" or "this afternoon" and still said "tonight", which is the failure a listener actually
 * hears.
 *
 * So what is compared is not the words but which STRETCH they name, and evening and tonight are the
 * one pair that names the same stretch. Everything else has to match: morning and afternoon are not
 * interchangeable with each other or with anything, being six hours apart and equally audible when
 * wrong. A first attempt grouped this as light-out against dark-out, which permitted "this morning"
 * being called "this afternoon" — coarse enough to miss a whole failure for the sake of one pair.
 *
 * ## What it does not catch, deliberately
 *
 * A script that names no daypart at all, which is the ordinary case and the one the station has no
 * opinion about; and a script that hedges by naming both, which comes back as the first crossing
 * found rather than as a separate verdict, because the answer is the same either way.
 */
export function contradictsDayPart(script: string, part: RoughTime | undefined): string | undefined {
    if (part === undefined) return undefined;

    const told = stretchOf(part.words);
    if (told === undefined) return undefined;

    // Every daypart naming a different stretch, and the WORDS the script used for it. Matched
    // case-insensitively, which exists because a model capitalises the first word of a sentence and
    // a station whose break said "Tonight" had its claim silently dropped for the capital T. See
    // `DAYPART_CLAIMS` for why this is not `saysTime`.
    for (const words of DAYPART_WORDS) {
        if (stretchOf(words) === told) continue;

        const said = claimedDayPartIn(script, words);
        if (said !== undefined) return said;
    }

    return undefined;
}

/** The seven names a day of the week can be called by, lower-case for a lower-cased script. */
const WEEKDAY_NAMES = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;

/**
 * The wordings that call TODAY a day of the week, with `DAY` where the day's name goes.
 *
 * ## A day's name is not a claim about today
 *
 * A persona sheet is full of other days, and they stay true: Satan sees his therapist on Tuesdays, the
 * staff meeting is on Monday, his date went quiet on Thursday. A break saying "Dr. Linda on Tuesday
 * told me I have a type" on a Sunday says nothing wrong. So, unlike {@link contradictsDayPart}, the
 * name alone never refuses; only a phrase that can mean nothing BUT today does. The measured one is
 * "a bit much for a Tuesday afternoon", aired on Sunday 13 December.
 *
 * Replayed over the 3000 model scripts the live station wrote between 30 October and 13 December: 177
 * name a day, and this refuses 6, every one a "bit much for a Tuesday" (or "heavy for a Tuesday
 * morning", or "much to deal with on a Tuesday") on a Sunday or a Monday, from two characters. What
 * it passes is the news's dates ("on Friday", "ahead of a Friday deadline"), titles, idioms ("most
 * people would call that a Tuesday", "the mall on a Saturday") and the characters' own other days.
 *
 * ## Left out, on purpose
 *
 * "this Tuesday", with or without a part of the day after it, because on a Sunday it is the coming
 * Tuesday and a host with a Tuesday appointment says exactly that. "on a Tuesday", which is as often a
 * story ("I met him on a Tuesday"). Both are false negatives, on the bargain `withoutRecordNames` in
 * `break.answer.guard.ts` spells out: a break wrongly passed costs one wrong word, and a break wrongly
 * refused costs a sentence the station wanted.
 */
const WEEKDAY_CLAIMS: readonly string[] = [
    // A greeting is about now: "happy Tuesday", "good Tuesday morning". Never "good Friday", which is
    // a holiday and an agreement before it is a greeting, and a bulletin gets no second ask.
    'happy\\s+DAY',
    'good\\s+(?!friday)DAY',
    // Saying what today is, outright. Not after "till", "until", "when" or "before", which is a day to
    // come, nor "thank god it's Friday", which is an idiom, nor with "tomorrow" after it.
    "(?<!(?:god|till|until|when|before)\\s)(?:it's|it’s|it is|today is|today's|today’s)\\s+(?:a\\s+)?DAY(?!\\s+tomorrow)",
    // A measure taken against today: "a bit much for a Tuesday afternoon".
    'for\\s+a\\s+DAY',
    // The same measure with "on a", which alone is as often a story: only after "much" within a few
    // words, as in "a bit much to deal with on a Tuesday", the one the replay below missed without it.
    "much\\s+(?:[a-z'’]+\\s+){0,4}on\\s+a\\s+DAY",
    'on\\s+this\\s+DAY',
    'rest\\s+of\\s+(?:your|the|this)\\s+DAY',
];

/** {@link WEEKDAY_CLAIMS} for each day, bounded on letters for {@link wholeWord}'s reason and built once. */
const WEEKDAY_CLAIM_PATTERNS: ReadonlyMap<string, RegExp> = new Map(
    WEEKDAY_NAMES.map(day => [day, new RegExp(`(?<![a-z])(?:${WEEKDAY_CLAIMS.map(claim => claim.replace('DAY', day)).join('|')})(?![a-z])`)]),
);

/**
 * The wording a script used to call today a day it is not, given the day it was told, or `undefined`.
 *
 * Answers the words it found, for `claimedDayPartIn`'s reason: an operator reading the row wants the
 * phrase the model wrote. A break told no day is asked nothing, on the bargain every check here keeps:
 * the prompt has to have said so before a script is refused for contradicting it. The caller takes
 * the record names out first, so a title like `Ruby Tuesday` is not read as a claim.
 */
export function namesWrongWeekday(script: string, told: RoughTime | undefined): string | undefined {
    if (told === undefined) return undefined;

    const today = told.words.toLowerCase();
    const lower = script.toLowerCase();
    for (const day of WEEKDAY_NAMES) {
        if (day === today) continue;

        const said = WEEKDAY_CLAIM_PATTERNS.get(day)?.exec(lower)?.[0];
        if (said !== undefined) return said;
    }

    return undefined;
}

/**
 * A time of day the script named that the clock says it cannot be, or `undefined`.
 *
 * ## Why this is not more rows in the daypart table
 *
 * {@link contradictsDayPart} compares which STRETCH two phrasings name, and there are words a stretch
 * cannot describe. "Midday" is the one that was measured: a bulletin opened "welcome to your midday
 * news blast" at half past four in the afternoon, and no version of the stretch question catches it —
 * midday and half past four are both `afternoon`, so an equality check passes it, and giving midday a
 * stretch of its own would then refuse a perfectly good "coming up to midday" at ten past twelve.
 * What is wrong with the live one is not which half of the day it named but how far from noon it was,
 * and that is a WINDOW, which is the shape the rest of this file already uses for everything.
 *
 * ## The table is read and never offered
 *
 * {@link DAYPARTS_ROUND_THE_CLOCK} is both what a writer is TOLD and what the check reads back, which
 * is why a row there has to declare its stretch. {@link TIMES_OF_DAY} is only ever read: nothing
 * hands these words to a model, and adding a row changes no sentence the station will ever say. That
 * is the whole reason it is a second table rather than more rows in the first — the two have opposite
 * obligations, and one list serving both would mean either the station starts saying "teatime" or the
 * check keeps declining to judge it.
 *
 * ## A comparison is not a claim
 *
 * The word used to be enough, and for `midnight` it was not. Replayed on 2026-09-14 over the 89 model
 * scripts on the live station that carry an air time and say one of these words: the old check
 * refused 45 for `midnight`, and 15 of them were saying what a RECORD was like and not what time it
 * was, across four characters. "The riffs hit like an unmarked car at midnight", "smooth as a
 * midnight train", "louder than any midnight whisper", "like midnight traffic". The sky check beside
 * this one was written to let exactly that shape through ("like moonlight over a blistered lawn"),
 * and this one refused it for the word. Those 15 are what now pass; the other 30 and all four
 * `midday` refusals are refused as before, and nothing is refused that was not.
 *
 * So an occurrence inside a comparison is passed over, and a comparison is what
 * {@link inComparison} says it is: `like`, `than`, or `as a` earlier in the same clause. `as` needs
 * its article, because "as midnight falls" is the script saying it is falling now. Every other
 * occurrence is still a claim, so a script that compares once and claims once is refused for the
 * claim, and every opening in that corpus ("Midnight settles over the house where I sit", "Midnight
 * on Deadair, my listeners") is refused exactly as before. So are "I'm here alone at midnight" and
 * "anchoring your midnight rumble", which are the host describing his own show.
 *
 * It applies to every word in {@link TIMES_OF_DAY} and not to `midnight` alone, because the argument
 * is about grammar and holds for all of them ("like a teatime rush"). Only `midnight` was measured:
 * no comparison around any of the others has been refused on the live station yet.
 *
 * Left refused on purpose, because a looser rule would have to guess: "it reminds me of a midnight
 * raid", "picture a midnight rehearsal", and the host's own "that midnight in nineteen ninety-seven".
 * Each appears once in that corpus, and each costs one sentence to the floor.
 *
 * What it costs is the model hiding a claim inside one ("feels like midnight on Deadair"), which now
 * passes. That is a false NEGATIVE, on the bargain {@link withoutRecordNames} in `break.answer.guard.ts`
 * spells out: a break wrongly passed costs one wrong word, and a break wrongly refused costs the
 * station a sentence it wanted.
 *
 * Answers `undefined` when the slot instant or the zone is missing, on {@link contradictsDayPart}'s
 * own bargain: a break that was never told when it airs is not refused for guessing.
 */
export function namesWrongTimeOfDay(script: string, at: number | undefined, zone: string | undefined): string | undefined {
    if (at === undefined || zone === undefined) return undefined;

    const { hour } = wallClock(at, zone);

    for (const claim of TIMES_OF_DAY) {
        if (holdsAt(hour, claim)) continue;

        const said = claim.words.find(word => claimsTimeOfDay(script, word));
        if (said !== undefined) return said;
    }

    return undefined;
}

/**
 * Whether a script says a time-of-day word anywhere other than inside a comparison.
 *
 * Bounded on letters for {@link wholeWord}'s reason, and case-insensitive for {@link saysTime}'s.
 * Every occurrence is asked, not the first, so one comparison cannot excuse a claim later in the
 * script.
 */
const claimsTimeOfDay = (script: string, word: string): boolean => {
    const text = script.toLowerCase();

    for (const match of text.matchAll(wholeWord(word))) {
        if (!inComparison(text, match.index)) return true;
    }

    return false;
};

/**
 * The words that open a comparison. `as` only with its article; see {@link namesWrongTimeOfDay}.
 * Bounded on letters so `unlike`, `likely` and `thank` are none of them.
 */
const COMPARES = /(?<![a-z])(?:like|than|as\s+an?)(?![a-z])/;

/**
 * Where a clause ends: a stop, a colon, a semicolon, a comma, a dash, an ellipsis or a line break.
 *
 * The comma is what keeps "feels like a dream, midnight on Deadair" a claim: the comparison is over
 * by the time the word arrives. The dashes are there for the reason {@link opens} gives: this model
 * puts them between sentences constantly.
 */
const CLAUSE_ENDS = /[.!?;:,—–…\n]/;

/** Whether the text in front of `at` opens a comparison in the same clause. */
const inComparison = (text: string, at: number): boolean => COMPARES.test(text.slice(0, at).split(CLAUSE_ENDS).at(-1) ?? '');

/**
 * Words for a time of day, and the hours each one is true in.
 *
 * Deliberately short, and every entry earns its place by being something a model has said or would
 * plainly say. These are not synonyms for the dayparts: each names a POINT in the day with an hour or
 * two either side of it, which is exactly what a stretch cannot express and why they are here.
 *
 * `untilHour` is exclusive and may be smaller than `fromHour`, which is how "midnight" spans the turn
 * of the day; see {@link holdsAt}. The windows are generous on purpose — the cost of one being too
 * narrow is a good break refused, and the failure being caught is a break naming a time of day four
 * hours from the one it airs in.
 */
const TIMES_OF_DAY: readonly { words: readonly string[]; fromHour: number; untilHour: number }[] = [
    { words: ['midday', 'noon', 'lunchtime'], fromHour: 11, untilHour: 14 },
    { words: ['midnight'], fromHour: 23, untilHour: 1 },
    { words: ['breakfast'], fromHour: 5, untilHour: 10 },
    { words: ['teatime'], fromHour: 16, untilHour: 19 },
];

/** Whether an hour falls in a window that may wrap around midnight. */
const holdsAt = (hour: number, window: { fromHour: number; untilHour: number }): boolean =>
    window.fromHour <= window.untilHour ? hour >= window.fromHour && hour < window.untilHour : hour >= window.fromHour || hour < window.untilHour;

/**
 * The sky a script described as happening NOW that the clock says is not, or `undefined`.
 *
 * ## The failure it exists for
 *
 * The other two checks look for a WORD that names the time. A model told "this afternoon" can also
 * say what the sky is doing, and neither of them reads that. Measured on a `conspiracy` audition
 * run at 15:48 in New York on 2026-09-11: "Night falls, my listeners" and "Sunrise bleeds, my
 * listeners" both passed, in the same run that correctly refused "tonight" twice and "midnight" once.
 * The live station's 1302 model-written scripts have the same shape: "Night settles over Deadair" at
 * nine in the morning and "Sunrise cracks over the horizon" at eleven. This character opens a break
 * on "<noun> <verb>s, my listeners" as a habit, so whenever the noun is a time of day the opening
 * says what time it is.
 *
 * ## Why it is phrases in the present tense and not the words
 *
 * The same 1302 scripts say `night` 262 times with `moon`, `dark`, `dawn` and `sunset` beside it, and
 * almost none of those are claims about now. Some are the host's own story, told in the past tense
 * with a determiner: "that night they took me", "the night was black", "the night of the
 * abduction". Some are similes: "like moonlight over a blistered lawn", "a sunrise on a skateboard
 * ramp". Some are titles, or said in passing: "Bark at the Moon", "Rainbow in the Dark", "a
 * late-night drive". A check on the word would refuse all of them. What separates the claims from
 * the rest is GRAMMAR: the sky is the subject of a present-tense verb ("night falls", "the sun is
 * coming up"), or a bare time noun opens a sentence with a present-tense verb after it ("Sunrise
 * bleeds"). {@link SKY_NOW} holds those shapes and nothing looser.
 *
 * ## What it does not catch, deliberately
 *
 * - **"Under the moon", "moonlight".** The moon is up in the daytime on about half the days of a
 *   month, so "the moon drifts over" is not wrong at four in the afternoon. Every daytime
 *   `moonlight` in the corpus is a simile ("lingers like ash under moonlight").
 * - **"In the dark".** It describes the room and not the hour ("shiver in the dark"). This
 *   character's own welcome describes his studio as black, and every other daytime use in the corpus
 *   is an idiom or a title ("dancing in the dark", "Shot in the Dark").
 * - **"Into the night", "all night long", "through the night".** These are said as hype and mood.
 *   They are loose enough that refusing them would cost more good breaks than wrong ones.
 * - **Sunset and dusk.** Sunset falls in the afternoon half of the year and in the evening the other
 *   half, so no one daypart could judge it, and nothing in the corpus claimed it as now.
 * - **A present tense after `until`, `before`, `after`, `when` or `once`** ("humming till night
 *   falls", "long after the night falls"). That is about a later time or a habit, not about now.
 *
 * ## What it costs
 *
 * A story told in the historic present ("Nineteen ninety-seven. Night falls. Then the lights.") is
 * refused, because in its own sentence it reads exactly like a claim. So is an opening like "Night
 * owls, this one is for you", where the heuristic takes a plural noun for a verb, and a record
 * called "Night Moves" named at the start of a sentence when it is not one of the records the break
 * was shown. Each of these costs one sentence to the floor. Against that, the station stops telling
 * a listener at a quarter to four that night is falling. That is the same trade
 * {@link DAYPART_LEADS} makes for "the morning after".
 *
 * Read by the break guard and not by `checkBeat`. A phone-in's callers tell their stories in the
 * historic present as a matter of course, and on a production a false refusal costs a rewrite of a
 * beat that has a caller in it.
 *
 * Answers `undefined` without the slot instant or the zone, on {@link namesWrongTimeOfDay}'s bargain.
 */
export function namesWrongSky(script: string, at: number | undefined, zone: string | undefined): string | undefined {
    if (at === undefined || zone === undefined) return undefined;

    // Lower-cased for `saysTime`'s reason, and the curly apostrophes folded so "the sun’s coming up"
    // reads like the straight one.
    const text = script.toLowerCase().replace(/[‘’ʼ′]/g, "'");

    for (const sky of SKY_NOW) {
        if (sky.holds(at, zone)) continue;

        for (const claim of sky.claims) {
            const said = claim.exec(text)?.[1];
            if (said !== undefined) return said.replace(/\s+/g, ' ');
        }
    }

    return undefined;
}

/**
 * The words in front of a present tense that make it about later or about a habit, not about now.
 *
 * A lookbehind to go in front of a claim, so "till night falls" and "long after the night falls"
 * are not read as the script saying night is falling now. `as` is left out: "as night falls" is
 * the script saying it is falling now.
 */
const NOT_NOW = String.raw`(?<!\b(?:until|till|til|before|after|once|when|whenever)\s+(?:the\s+)?)`;

/**
 * A bare time noun opening a sentence, followed by a present-tense verb.
 *
 * "Sunrise bleeds", "Night settles over Deadair", "Night stretches." There is no tagger, so the
 * present tense is approximated by a word ending in `s`. That keeps it open to whatever verb the
 * model picks, and those are never the same twice ("bleeds", "hums", "cracks"). `was` is the one
 * such word that turns this into the past. The noun must be BARE: the host tells his story with a
 * determiner ("the night aliens took me", "that night"), and "the" is the word that would let a
 * plural noun after it be read as a verb.
 *
 * A sentence starts at the top of the script or after a stop, a colon, a semicolon or a dash. The
 * dash is there because this model uses it between sentences constantly.
 */
const opens = (nouns: string): RegExp => new RegExp(String.raw`(?:^|[.!?;:—–…\n])\s*["“”(]*((?:${nouns})\s+(?!was(?![a-z]))[a-z]+s)(?![a-z'])`);

/**
 * Shapes that state the time by the sky, and when each one is true.
 *
 * Night is judged by the DAYPART rather than by an hour window. "Night falls" makes the same claim as
 * "tonight", so it is refused whenever "tonight" is, which is whenever the prompt said the morning or
 * the afternoon. That is also what the model was told: the check reads {@link dayPart} for the same
 * instant. An hour window of its own would put a second line between afternoon and evening, and the
 * two lines would disagree.
 *
 * Sunrise is a POINT in the day, so it takes an hour window as {@link TIMES_OF_DAY} does. The window
 * is four to ten because sunrise falls between about four and half past nine across the year
 * anywhere up to sixty degrees north. The station knows its zone but not its latitude, so the window
 * has to hold for every station.
 *
 * Every shape is in the corpus, or is what this model plainly says next to one that is. `dawn` and
 * `sunset` are not openers: Dawn is a caller's name and the Sunset Strip is on-topic for a rock
 * station, and both would take a verb after them.
 */
const SKY_NOW: readonly { claims: readonly RegExp[]; holds: (at: number, zone: string) => boolean }[] = [
    {
        claims: [
            new RegExp(
                String.raw`${NOT_NOW}(?<![a-z])((?:the\s+)?night(?:\s+(?:falls|settles|descends)|(?:\s+is|'s)\s+(?:falling|settling|descending)|(?:\s+has|'s)\s+(?:fallen|settled|descended)))(?![a-z])`,
            ),
            /(?<![a-z])(this\s+night)(?![a-z])/,
            opens('night|nightfall'),
        ],
        holds: (at, zone) => stretchOf(dayPart(at, zone).words) === 'night',
    },
    {
        claims: [
            new RegExp(String.raw`${NOT_NOW}(?<![a-z])(the\s+sun(?:\s+(?:rises|comes\s+up)|(?:\s+is|'s)\s+(?:rising|coming\s+up)))(?![a-z])`),
            new RegExp(String.raw`${NOT_NOW}(?<![a-z])(dawn(?:\s+breaks|(?:\s+is|'s)\s+breaking)|day(?:\s+is|'s)\s+breaking)(?![a-z])`),
            opens('sunrise'),
        ],
        holds: (at, zone) => holdsAt(wallClock(at, zone).hour, { fromHour: 4, untilHour: 10 }),
    },
];

/**
 * Every place a word sits in lower-cased text, as a word.
 *
 * **{@link saysTime} cannot be used for this and the reason is concrete**: it is `includes`, and
 * `noon` is a substring of `afternoon`. Reusing it would have the station's own daypart phrasing
 * trigger the check against itself on every afternoon break — a guard that refuses the exact words it
 * told the model to use.
 *
 * `matchesDictionMarker` in `personas/persona.sheet.ts` is the same problem solved once already and
 * is worth reading for the boundary it uses. Not imported: a personas helper reaching into the
 * director is the wrong direction, and that one also carries inflections, which a fixed word for a
 * time of day has no use for.
 *
 * The caller lower-cases, for {@link saysTime}'s reason — a model capitalises the first word of a
 * sentence. Global, because {@link claimsTimeOfDay} asks about every occurrence and not the first.
 */
const wholeWord = (word: string): RegExp => new RegExp(`(?<![a-z])${word}(?![a-z])`, 'g');

/**
 * The stretch of the day a phrasing names, as against the phrasing itself.
 *
 * Two words share one of these only where a presenter could honestly use either, which is `night`
 * alone. See {@link contradictsDayPart} for why the question is asked about the stretch rather than
 * about the words.
 */
type DayStretch = 'morning' | 'afternoon' | 'night';

/** The time, said the way a presenter says it, and how long that stays true. */
export interface RoughTime {
    /** The words, with no leading capital and no trailing stop: a template decides the sentence. */
    words: string;
    /** Epoch millis this phrasing becomes true. */
    validFrom: number;
    /** Epoch millis it stops being true, exclusive. */
    validUntil: number;
}

/**
 * The operator's zone, or the host's.
 *
 * Not validated here. An IANA name the platform does not know makes `Intl.DateTimeFormat` throw,
 * and {@link roughTime} lets it: a station told it is in `Europe/Lundon` should say so loudly at the
 * first break rather than quietly report the server's idea of the hour for a month.
 */
export function stationZone(config: AppConfig): string {
    const set = config.get(CLOCK_KEYS.timezone, '').trim();
    return set.length > 0 ? set : hostZone();
}

/**
 * The zone this machine is set to, which is what a station that named none reads its clock in.
 *
 * Its own function so the settings read can ask it without going through {@link stationZone}, which
 * would answer with the operator's own setting where one is stored. The console shows this as what
 * an empty box works out to, and that has to be the fallback rather than whatever is in force.
 */
export function hostZone(): string {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/**
 * How the station reads each hour.
 *
 * Words rather than digits because these are spoken: a speech engine handed "9" may say "nine" and
 * may say "September", and which one is not worth finding out on air.
 */
const HOURS: readonly string[] = ['midnight', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'midday'];

/** Milliseconds in an hour, used to pick which of a band's wordings an hour gets. */
const HOUR_MS = 3_600_000;

/**
 * The phrasings, in minutes past the hour, each running until the next one starts.
 *
 * Two shapes alternating: `just after` a quarter that has passed, and `coming up to` one that has
 * not. That is the whole vocabulary, and it is deliberately small: every wording in a band has to
 * be true for the band's entire window, so a wording that pins the minute more tightly would buy
 * precision the projection cannot deliver and would expire before the audio finished rendering.
 *
 * Each band carries more than one wording rather than one, because a station that says exactly the
 * same sentence every time it names the hour sounds like a station that has never once listened to
 * itself. {@link roughTime} rotates the pick by the hour: consecutive breaks naming the same band
 * do not repeat its phrase, and asking twice inside one hour gets the same words both times, because
 * the rewrite path re-derives them from the same instant and has to agree with what already went out.
 *
 * Windows are seven or eight minutes. The projection they are checked against is exact over records
 * (every track in the catalog carries a duration) and loses only the unmeasured seconds of the
 * segments in between, so a minute of drift is the realistic worst case and this has room for
 * several. `next` marks the phrasings that name the hour AHEAD, which is what makes "coming up to
 * ten" arrive at ten to nine rather than ten to ten.
 */
const PHRASINGS: readonly { from: number; wordings: readonly ((hour: string, next: string) => string)[] }[] = [
    { from: 0, wordings: [hour => `just after ${hour}`, hour => `a little after ${hour}`, hour => `not long after ${hour}`] },
    { from: 7, wordings: [hour => `coming up to quarter past ${hour}`, hour => `getting on for quarter past ${hour}`] },
    { from: 15, wordings: [hour => `just after quarter past ${hour}`, hour => `a little after quarter past ${hour}`] },
    { from: 22, wordings: [hour => `coming up to half past ${hour}`, hour => `getting on for half past ${hour}`] },
    { from: 30, wordings: [hour => `just after half past ${hour}`, hour => `a little after half past ${hour}`] },
    { from: 37, wordings: [(_hour, next) => `coming up to quarter to ${next}`, (_hour, next) => `getting on for quarter to ${next}`] },
    { from: 45, wordings: [(_hour, next) => `just after quarter to ${next}`, (_hour, next) => `a little after quarter to ${next}`] },
    { from: 52, wordings: [(_hour, next) => `coming up to ${next}`, (_hour, next) => `getting on for ${next}`] },
];

/**
 * What the station would say the time is, and for how long that holds.
 *
 * `at` is the instant the words are ABOUT — the slot a break was placed for — rather than the
 * instant they are being written, which is a quarter of an hour earlier and would produce a
 * phrasing that was stale before it was spoken.
 */
export function roughTime(at: number, zone: string): RoughTime {
    const { hour, minute } = wallClock(at, zone);

    // Seconds and milliseconds are read off the instant rather than out of the formatter, because
    // every zone offset there is is a whole number of minutes, so the two agree by construction and
    // one of them needs no parsing.
    const instant = new Date(at);
    const intoHour = (minute * 60 + instant.getUTCSeconds()) * 1000 + instant.getUTCMilliseconds();
    const hourStart = at - intoHour;

    // Walked forward rather than searched from the back: the list is short, sorted and never empty,
    // so this lands on the last phrasing whose window has opened and needs no bounds check.
    let index = 0;
    while (index + 1 < PHRASINGS.length && minute >= PHRASINGS[index + 1]!.from) index++;

    const phrasing = PHRASINGS[index]!;
    const ends = PHRASINGS[index + 1]?.from ?? 60;

    // Rotates by the hour rather than the minute, so the rewrite path (which re-derives these words
    // from the same `at`) always lands on the wording already stamped onto the row.
    const wording = phrasing.wordings[Math.floor(at / HOUR_MS) % phrasing.wordings.length]!;

    return {
        words: wording(spoken(hour), spoken(hour + 1)),
        validFrom: hourStart + phrasing.from * 60_000,
        validUntil: hourStart + ends * 60_000,
    };
}

/**
 * The parts of the day the station greets somebody in, and the hours each one covers.
 *
 * Three, and the gap is the point: there is deliberately nothing for the small hours. "Good night"
 * to somebody who has just tuned in is a goodbye, "good morning" at two is wrong, and a greeting is
 * the one part of a welcome the station can simply leave out — {@link dayGreeting} answers
 * `undefined` and the phrasing drops its optional chunk.
 */
const DAYPARTS: readonly { from: number; until: number; words: string }[] = [
    { from: 5, until: 12, words: 'good morning' },
    { from: 12, until: 18, words: 'good afternoon' },
    { from: 18, until: 22, words: 'good evening' },
];

/**
 * How the station greets somebody at this hour, and how long that stays true.
 *
 * A {@link RoughTime} rather than a string, and reusing it is the whole point: the words and the
 * window they hold in are one object because how long a wording lasts is a fact about the wording.
 * A daypart is that same idea with coarser bounds — "good morning" is good for hours where "just
 * after nine" is good for minutes — and the machinery either side of it is already built for the
 * pair. A break written at 11:56 and spoken at 12:02 has its claim checked at hand-over and is
 * dropped, exactly as one that named the time is.
 *
 * `at` is when the words will be SPOKEN, not when they are written; see {@link roughTime}, which
 * takes the same instant for the same reason.
 *
 * `undefined` in the small hours, which is an ordinary answer rather than a failure: see
 * {@link DAYPARTS}.
 */
export function dayGreeting(at: number, zone: string): RoughTime | undefined {
    const { hour, minute } = wallClock(at, zone);

    const part = DAYPARTS.find(daypart => hour >= daypart.from && hour < daypart.until);
    if (part === undefined) return undefined;

    return spanning(at, hour, minute, part);
}

/**
 * When of the day it is, for a writer that has to know without being asked to greet anybody.
 *
 * The sibling of {@link dayGreeting} and deliberately NOT the same list. A greeting has a hole in it
 * on purpose — there is nothing to say to somebody at two in the morning, so `dayGreeting` answers
 * `undefined` and the phrasing drops its chunk — and that hole is exactly the hour a presenter is
 * most likely to want the word "tonight". So this covers all twenty-four, and the small hours get a
 * name of their own rather than an absence.
 *
 * ## The failure it exists for
 *
 * A model was told the time as {@link roughTime} words and nothing else, and those are twelve-hour
 * with no am or pm by design — "just after half past seven" is what a presenter says, and a listener
 * awake at the time already knows which seven it is. A model does not. Measured on this station over
 * one morning: twelve of thirty-nine talk breaks opened on "Tonight", written between seven and ten
 * in the MORNING, and two breaks apart from a welcome that correctly said "good morning". The
 * persona in force listed `tonight` as a diction marker, so the character check was actively
 * rewarding the wrong word.
 *
 * A {@link RoughTime} for {@link dayGreeting}'s reason: the words and how long they hold are one
 * fact, so a break written at ten to noon saying "this morning" can be dropped at hand-over by the
 * machinery that already drops a stale "coming up to three".
 */
export function dayPart(at: number, zone: string): RoughTime {
    const { hour, minute } = wallClock(at, zone);

    // Never undefined: the list below covers the whole clock. Found rather than indexed so the
    // bounds stay written once, in the table.
    const part = DAYPARTS_ROUND_THE_CLOCK.find(daypart => hour >= daypart.from && hour < daypart.until) ?? DAYPARTS_ROUND_THE_CLOCK[0]!;

    return spanning(at, hour, minute, part);
}

/**
 * Which day of the week it is where the station is, and the station-local day it stays true for.
 *
 * A {@link RoughTime} for {@link dayPart}'s reason: a phrasing saying "Friday" written at ten to
 * midnight and aired at five past is the same failure as a stale "this morning", and the claim
 * machinery that catches one catches the other once the window is the day.
 *
 * English and capitalised, because a day's name always is. A station in another language never gets
 * it, as it never gets the greeting.
 */
export function weekday(at: number, zone: string): RoughTime {
    const words = new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'long' }).format(new Date(at));
    const validFrom = midnightBefore(at, zone);
    // Twenty-six hours on rather than twenty-four, so a day an hour longer for a clock change still
    // lands inside tomorrow, and then back to tomorrow's midnight.
    return { words, validFrom, validUntil: midnightBefore(validFrom + 26 * 3_600_000, zone) };
}

/**
 * The station-local midnight at or before `at`.
 *
 * The wall clock's hours and minutes taken off the instant, and then corrected by however far from
 * midnight THAT lands: on a day the clocks change, the hours since midnight on the wall are not the
 * hours that passed, and the correction is exactly the difference.
 */
function midnightBefore(at: number, zone: string): number {
    const { hour, minute } = wallClock(at, zone);
    const instant = new Date(at);
    const guess = at - ((hour * 60 + minute) * 60 + instant.getUTCSeconds()) * 1000 - instant.getUTCMilliseconds();

    const landed = wallClock(guess, zone);
    const drift = (landed.hour >= 12 ? landed.hour - 24 : landed.hour) * 60 + landed.minute;
    return guess - drift * 60_000;
}

/**
 * Every hour of the day, named.
 *
 * The three greeting dayparts with their own wording, plus the gap they leave. "Late at night" runs
 * from ten in the evening to five in the morning as ONE part rather than splitting at midnight,
 * because that is how the hour is spoken about — somebody up at two is having a late night, not an
 * early morning, and a presenter saying "this morning" to them is the same wrongness in the other
 * direction.
 *
 * Phrased as the adverbial a break would actually contain ("this morning", "tonight") rather than as
 * a label ("morning"), because these words are handed to a model to USE and are searched for in what
 * comes back. A label would be told to it and never said.
 *
 * `stretch` is what {@link contradictsDayPart} judges by, and it is on the row rather than in a
 * second list so a part added here cannot be left out of that question. It differs from the words in
 * exactly one place: "this evening" and "tonight" both name `night`, because a presenter at nine may
 * honestly say either and the boundary between them at ten only exists because a table has to put it
 * somewhere.
 */
const DAYPARTS_ROUND_THE_CLOCK: readonly { from: number; until: number; words: string; stretch: DayStretch }[] = [
    // Leads, so the `?? [0]` above lands on the part that actually covers midnight.
    { from: 0, until: 5, words: 'tonight', stretch: 'night' },
    { from: 5, until: 12, words: 'this morning', stretch: 'morning' },
    { from: 12, until: 18, words: 'this afternoon', stretch: 'afternoon' },
    { from: 18, until: 22, words: 'this evening', stretch: 'night' },
    { from: 22, until: 24, words: 'tonight', stretch: 'night' },
];

/**
 * Which stretch a phrasing names, or `undefined` for a word the table does not carry.
 *
 * Read out of {@link DAYPARTS_ROUND_THE_CLOCK} rather than listed again, so a part added to that
 * table has to declare its stretch and cannot quietly fall outside this question. A word belonging
 * to none is one {@link contradictsDayPart} declines to judge — the safe direction, but not one to
 * arrive at by accident.
 *
 * Below the table rather than beside its caller: both of these read it as the module loads, and a
 * `const` above it is in the temporal dead zone when it does.
 */
const stretchOf = (words: string): DayStretch | undefined => DAYPARTS_ROUND_THE_CLOCK.find(daypart => daypart.words === words)?.stretch;

/** Every daypart the station has a word for, once each. */
const DAYPART_WORDS: readonly string[] = [...new Set(DAYPARTS_ROUND_THE_CLOCK.map(daypart => daypart.words))];

/**
 * What may stand in front of a daypart noun and still be the script saying what time it is now.
 *
 * A determiner or a greeting, which is how a presenter states the moment: "this morning", "the
 * morning air", "good evening". What is deliberately NOT here is the article a passing mention takes
 * — "recorded in one morning", "every evening that summer" — because those say nothing about when
 * the break is airing and refusing them would cost a good script for a word it did not mean.
 *
 * The line is not perfectly drawn and cannot be: "the morning after" is a passing mention wearing a
 * determiner, and it is refused. That is the survivable direction, being one sentence lost to the
 * floor rather than a listener told it is the wrong half of the day.
 */
const DAYPART_LEADS = ['this', 'that', 'the', 'good'] as const;

/**
 * How each daypart is recognised in a script, as opposed to how it is offered to a writer.
 *
 * {@link saysTime} is `includes` of the whole phrasing, which is right for {@link timeClaimIn} —
 * a script is held to the window of the words it actually used — and was measurably too narrow here.
 * A bulletin opened **"Breaking the morning air"** at half past five in the afternoon and passed both
 * checks: the table carries "this morning", the script said "the morning", and no `includes` of the
 * one finds the other. {@link TIMES_OF_DAY} did not cover it either, being points in the day rather
 * than the stretches.
 *
 * So the noun is what is matched, with {@link DAYPART_LEADS} in front of it. "Tonight" has no
 * determiner and keeps matching bare, exactly as it did.
 *
 * Bounded on letters for {@link wholeWord}'s reason and built once rather than per call, since
 * the four are fixed at module load.
 */
const DAYPART_CLAIMS: ReadonlyMap<string, RegExp> = new Map(
    DAYPART_WORDS.map(words => {
        const noun = words.replace(/^this\s+/, '');
        const lead = noun === words ? '' : `(?:${DAYPART_LEADS.join('|')})\\s+`;

        return [words, new RegExp(`(?<![a-z])${lead}${noun}(?![a-z])`)];
    }),
);

/**
 * The wording a script used to claim one daypart, or `undefined` when it did not claim it.
 *
 * Answers the words it FOUND rather than the table's phrasing, because the two are no longer the
 * same string and the found one is the useful one: "it said \"the morning\"" tells an operator what
 * to go and read, where the table's "this morning" would send them looking for a phrase the model
 * never wrote. Lower-case because the script is matched that way, for {@link saysTime}'s reason.
 */
const claimedDayPartIn = (script: string, words: string): string | undefined => DAYPART_CLAIMS.get(words)?.exec(script.toLowerCase())?.[0];

/**
 * A daypart as words with the window they hold in, given the hour it was found at.
 *
 * Shared by the two above so the arithmetic exists once. It is the same arithmetic {@link roughTime}
 * uses and for the same reason: every zone offset there is is a whole number of minutes, so the wall
 * clock and the instant agree by construction and neither needs parsing.
 */
function spanning(at: number, hour: number, minute: number, part: { from: number; until: number; words: string }): RoughTime {
    const instant = new Date(at);
    const intoHour = (minute * 60 + instant.getUTCSeconds()) * 1000 + instant.getUTCMilliseconds();
    const hourStart = at - intoHour;

    return {
        words: part.words,
        validFrom: hourStart - (hour - part.from) * 3_600_000,
        validUntil: hourStart + (part.until - hour) * 3_600_000,
    };
}

/**
 * An hour of the day as the station reads it.
 *
 * Twelve-hour and without am or pm, because that is how a presenter says it and because the
 * listener already knows: somebody hearing this is awake at the time it describes.
 */
function spoken(hour: number): string {
    const wrapped = ((hour % 24) + 24) % 24;
    return HOURS[wrapped > 12 ? wrapped - 12 : wrapped]!;
}

/** The hour and minute an instant falls on where the station is. */
function wallClock(at: number, zone: string): { hour: number; minute: number } {
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: zone,
        hourCycle: 'h23',
        hour: '2-digit',
        minute: '2-digit',
    }).formatToParts(new Date(at));

    const value = (type: string): number => Number(parts.find(part => part.type === type)?.value ?? '0');
    return { hour: value('hour'), minute: value('minute') };
}
