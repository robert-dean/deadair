/**
 * What the station asks a model to programme, and what it will accept back.
 *
 * Two pure functions and no I/O, so the interesting decisions — which are all about what the model
 * must NOT do — are testable without a model. The binding that uses them is
 * `model.set.generator.ts`. The sibling of `break.prompt.ts`, which does the same job for words.
 *
 * ## The failure this is shaped around
 *
 * [station-intelligence](https://github.com/robert-dean/deadair/discussions/37) §1: **the seed is not a pick.** Any prompt that puts a real,
 * well-formed record in the model's context which no tool returned invites the model to echo it
 * back as a choice. That is not hypothetical and it is not laziness on the model's part — an
 * example in a prompt reads as a demonstration of the answer format, and a well-formed one reads as
 * a correct answer.
 *
 * This prompt has exactly one such hazard: the list of records already in the running order, which
 * has to be shown so they are not chosen twice. It is the one thing here that is a real track and
 * did not come from a tool. So {@link NEVER_ECHO} states the rule, and it is stated where the list
 * is rather than only among the standing rules, because a rule fifteen lines above the thing it
 * governs is a rule about something else.
 *
 * The doc is also explicit about how NOT to word it: "never invent an id" is satisfied by echoing
 * something real, so the rule has to be about provenance rather than about invention.
 */

import type { EnergyThird } from '#modules/analysis/energy.rank.js';
import { energySentence } from './energy.words.js';
import type { LlmMessage } from '@deadair/plugin-sdk';
import { jsonObjects, withoutThinking } from '#modules/shared/json.objects.js';
import type { TrackPick } from './set.generator.js';
import { pickReason } from './pick.reason.js';

/**
 * The rule that keeps a record shown as context from being read as a record offered.
 *
 * One constant, used wherever a real track appears in a prompt that the model did not find itself.
 * Worded about where a record CAME FROM, not about invention: a model that echoes a track from the
 * avoid list has invented nothing at all and would satisfy any rule phrased that way.
 */
export const NEVER_ECHO =
    'The records listed here are shown ONLY so you avoid them. They are not suggestions and not examples of good answers. Never choose one of them.';

/**
 * How many already-queued records are shown, at most.
 *
 * **Cut from forty**, on the same argument the style vocabulary is one line for: this is context to
 * check an answer against rather than a list to work through, and every entry is room the model
 * then does not have to think in. Forty was chosen when the list was the only thing standing
 * between a refill and a duplicate; it is not, and never was — `readPicks` and `PickResolver` drop
 * a repeat whatever the prompt said, so the list is an optimization that saves the model wasting
 * picks, and an optimization is not worth a third of the user turn.
 *
 * The number is a judgement rather than a measurement. What was measured is the correlation it
 * comes from: five captured refills, and the only one that answered was the one with an empty
 * avoid list. Four with fifteen entries each finished on `length` having made no tool call at all.
 * That is a small sample and the mechanism is unproven — see the reasoning figures now on the log
 * line, which are what will actually settle it.
 */
const MAX_AVOID_SHOWN = 12;

/** How many of the operator's likes or dislikes are shown per kind. */
const MAX_TASTE_SHOWN = 20;

/** What the operator has said about one artist or one record, as a line of the prompt. */
export interface TastePrompt {
    /** Artists to lean toward, and artists never to choose. Names only. */
    likedArtists?: readonly string[];
    dislikedArtists?: readonly string[];
    /** Songs, as `"Title" by Artist`. */
    likedTracks?: readonly string[];
    dislikedTracks?: readonly string[];
    /** Who the operator played at their music providers in the last few days. Above the ranking below it, and still below a rating. */
    recentArtists?: readonly string[];
    /** Who the operator plays at their music providers. Weaker than a rating: nobody said anything. */
    listeningArtists?: readonly string[];
    /** The styles those artists come under, in the provider's words. */
    listeningStyles?: readonly string[];
}

/** How the operator wants the station programmed. */
export interface SetPromptSettings {
    /** What the station calls itself, from `stream.title`. */
    station?: string;
    /**
     * Whether `search_music` takes a style as `tags`, which it does only when a similarity source can
     * name records by tag. Absent, the prompt never mentions the parameter.
     */
    tagSearch?: boolean;
    /**
     * What the operator has liked and disliked, for steering.
     *
     * In the SYSTEM turn, unlike the brief: this is a standing fact about the station rather than
     * about tonight, and it is the same on every refill. It is advice — the dislikes are enforced in
     * `PickResolver` whatever the model does, so a model that ignores this list cannot air a
     * forbidden record, it can only waste the picks it spent on one.
     */
    taste?: TastePrompt;
    /**
     * The styles the library actually answers to, commonest first, as `style (n records)`.
     *
     * The words, not the records. A style search was a blind guess at a string for as long as one
     * was possible: the model reached for the operator's own phrasing, the library search matched it
     * as one substring, and an empty answer read as an empty library. It reached for "heavy metal
     * hits" over a library holding 240 metal records.
     *
     * Nothing here is a hazard of the {@link NEVER_ECHO} kind, and it is worth saying why, because
     * this IS content in the prompt that no tool returned. A style is not a record. There is nothing
     * to echo back as a pick: the only thing that can be done with one of these words is put it in a
     * search, which is the whole point.
     *
     * In the SYSTEM turn beside {@link taste}, on the same argument — it is a standing fact about
     * this library rather than about tonight, and it is the same on every refill.
     *
     * **`total` is load-bearing and was learned the hard way.** The first version of this was a bare
     * list of the commonest forty, and a model briefed `jazz club bangers` read it as the whole
     * vocabulary: it answered "No style listed. Probably none in library. So cannot find", named
     * nothing and made no tool call at all. The library holds 30 jazz records under a style ranked
     * 49th of 762. A truncated list that does not say it is truncated is not a hint, it is a false
     * statement about what the station owns — so the count travels with it, exactly as
     * {@link tasteLines} says how many likes it did not show.
     */
    styles?: {
        /** The commonest, already formatted as `style (n records)`. */
        shown: readonly string[];
        /** How many the library has in all, so a truncated list cannot read as a complete one. */
        total: number;
    };
    /**
     * How many records by one artist this batch will actually use, from `rules.maxPerArtist`.
     *
     * A rule the station enforces whatever the model does (`capPerArtist`), sent so the model does
     * not spend picks that will be thrown away. That is the whole value of it: the cap is not a
     * question, it is arithmetic the model can do for itself once it knows the number, and the
     * alternative is a brief served correctly and then diluted by the rotation that filled in for
     * the dropped picks.
     *
     * Absent or zero sends nothing, because zero is how `capPerArtist` spells "no cap" and a
     * sentence saying at most 0 records may be used would be false in the most damaging direction.
     */
    maxPerArtist?: number;
    /**
     * The show's mix flow's limits and blocks as rule lines (`mixBudgetSentences`), for `maxPerArtist`'s
     * reason: the resolver holds them whatever the model names. Absent or empty sends nothing.
     */
    mixRules?: readonly string[];

    /**
     * Whether the station may play only records positively marked clean.
     *
     * Named for the RECORDS rather than for the language, unlike `PromptSettings.cleanLanguage` on
     * the break side. The two are genuinely different questions asked of two different jobs: a break
     * writer chooses words and this chooses records, and a rule about profanity would mean nothing
     * to a model naming titles.
     *
     * Advice, exactly like {@link taste}'s dislikes, and for the same reason: the policy is enforced
     * in `PickResolver` whatever the model does, so a model that ignores this cannot air a forbidden
     * record — it can only waste the picks it spent on one. `search_music` narrows its own library
     * half to clean copies, but a provider does not mark most of what it carries, so without this
     * line a briefed refill can spend half its answer on records that will be dropped.
     *
     * Only under `clean-only`. A preference has nothing to say here: it is settled when the COPY is
     * chosen, long after the model named the work, and the work is playable either way.
     */
    cleanOnly?: boolean;
    /** Ask for a short reason beside each record (`llm.setReasons`). Absent asks for records alone, exactly as before. */
    reasons?: boolean;
}

/** What the model is being asked to choose between. */
export interface SetPromptRequest {
    /** How many records to name. */
    count: number;
    /** Titles already in the running order, as `"Title" by Artist`, which must not be chosen again. */
    avoid: readonly string[];
    /**
     * Artists the rotation rules will refuse right now: aired inside the cooldown, queued near this
     * batch, or in the order's tail. Absent or empty says nothing.
     *
     * Told rather than left to be found out, because a pick by one of them is dropped by
     * `PickResolver` whatever the prompt said, and every such pick is a place in the batch the model
     * spent on nothing. The resolver stays the enforcement: this only saves the model the wasted picks.
     */
    heldArtists?: readonly string[];
    /**
     * What the operator asked this broadcast to play, in their own words.
     *
     * In the USER turn rather than among the standing rules, because it is what this refill is for
     * and the system turn is the standing job. It is an instruction and not a record, so it carries
     * none of the {@link NEVER_ECHO} hazard the avoid list does.
     */
    brief?: string;
    /**
     * The PERIOD this broadcast plays, inclusive, as four-digit years.
     *
     * In the USER turn beside {@link brief}, because it is the same instruction's exact half and
     * belongs where the model reads what this refill is for. Both ends are optional and either may
     * stand alone.
     *
     * **Sent whether or not there is also a prose brief**, which is the one thing here that departs
     * from how a persona's `music` line used to be handled. That was withheld from a briefed refill
     * because two prose descriptions of the music made a local model split the difference; a range
     * and a style are not competing claims — "power ballads, 1980 to 1989" is one instruction — and
     * a number cannot be split the difference on.
     *
     * It is ADVICE here, exactly like {@link SetPromptSettings.taste}'s dislikes: `PickResolver`
     * drops an out-of-period pick whatever the model does, so a model that ignores this cannot air
     * the wrong decade. It can only waste the picks it spent on one.
     */
    era?: { from?: number; to?: number };
    /**
     * Genres the station is leaning toward for now, from a genre steer.
     *
     * Beside the period in the user turn, and put as a lean rather than as a requirement, because it
     * is one: the station still plays anything else, and a model told "only" would refuse to fill
     * the hour from a genre the library barely holds.
     */
    lean?: readonly string[];
    /**
     * The energy stage this batch airs in, when the show names energy stages. Told beside the genre lean
     * and as a lean for its reason: the search rows carry each owned record's band, and the model is
     * asked to prefer the stage's between records that fit equally, never to refuse the rest. See
     * `energy.lean.ts`.
     */
    energy?: EnergyThird;
    /**
     * The acts the show is for, longest off air first, from `BriefActs`, with how many whole days
     * ago each last aired (absent for none inside the history's retention).
     *
     * A model works down a brief in the order it was written, and a slow one runs out of time near
     * the top: measured on the live station, 2026-10-11, three refills of a brief naming twenty-four
     * acts searched the first five, the first five, and the first seventeen. This is the same list in
     * the order the station needs it searched. Advice, like everything else here: the resolver still
     * judges every record named.
     */
    namedArtists?: readonly { name: string; daysAgo?: number }[];
    /** Whether the show uses artist lists, so {@link namedArtists} are not all in the brief and are not said to be. */
    fromLists?: boolean;
    /**
     * The festival this show is built around, and the acts on its bill in the operator's order.
     *
     * `FestivalSetGenerator` has already taken its share from the bill by then, so this is for the
     * rest of the hour: the model is told what the show is for, and the resolver still judges every
     * record named. Only the plain prompt carries it; a shortlist is built from the brief's acts.
     */
    festival?: { name: string; acts: readonly string[] };
}

/** How many of the show's acts are listed. More than any brief names, and less than an artist list may: the order rotates. */
const MAX_NAMED_ARTISTS = 40;

/**
 * The conversation, oldest first.
 *
 * One system turn and one user turn, split the same way `breakPrompt` splits them: the system turn
 * is the standing job and its rules, the user turn is this particular refill.
 */
export function setPrompt(request: SetPromptRequest, settings: SetPromptSettings = {}): LlmMessage[] {
    // The system turn does not change shape with the refill any more, and that is the point of what
    // was removed. It used to be told whether this one was BRIEFED, so that a persona's own
    // description of the station's music could be withheld when the operator had said something
    // else — a local model handed "long, strange and deliberate deep cuts" AND "80s synthpop" splits
    // the difference, and the cheapest fix was not to hand it both.
    //
    // A persona no longer describes what the station plays at all. It is who the station IS when it
    // opens its mouth, and what it plays is the brief's job, at whichever of the three layers set
    // one. So there is nothing left to weigh against the brief and nothing left to withhold.
    return [
        { role: 'system', content: systemPrompt(settings) },
        { role: 'user', content: userPrompt(request) },
    ];
}

function systemPrompt(settings: SetPromptSettings): string {
    const station = settings.station?.trim();

    const lines = [
        `You are programming the music for a radio station${station ? ` called ${station}` : ''}.`,
        'You choose which records play next, in the order they will play.',
        '',
        'Rules:',
        // The grounding rule, and what it forbids has narrowed to what it was always FOR.
        //
        // It read "never name a record from your own knowledge", which was right while a pick that
        // matched no catalog row was silently dropped. `PickResolver` looks a missing record up at a
        // provider and ingests it now, so a remembered record is no longer unplayable — and the
        // absolute version was costing real hours: told a style could not be searched for, and
        // forbidden to name what it knew, a model handed a brief it could not turn into a search
        // answered with nothing at all and the deterministic floor filled a briefed hour.
        //
        // What survives is the half that keeps the station honest. A search RESULT is a fact about
        // what a provider carries, spelled the way the lookup will look it up; a memory is a
        // starting point. So knowledge may name, and may never overrule: where the two disagree,
        // the provider is right, because it is the one that has to find the record afterwards.
        '- Use the search_music tool to find records. What a search returns is what the station can definitely play.',
        '- You may also name a record you know of that no search returned. The station will try to find it, and will quietly drop it if it cannot, so prefer what the searches gave you.',
        '- Never correct a search result from memory. If a search returned a record, its spelling of the title and the artist is the right one.',
        // What used to be an ORDER between two tools, now that there is one. The preference survives
        // and the decision does not: the host reads the library and the providers together and says
        // which is which on the row, so all that is left to state is what the field means.
        //
        // This is the rule the merge exists to delete. Told to search the library first and reach
        // past it when it could not fill the ask, a model briefed for a style the library does not
        // hold searched the library for one artist after another that it had ALREADY been told the
        // station does not have, and ran out of steps before it answered. It was following the rule.
        '- Each record says whether the station already owns it. An owned record is ready to play and one it does not own is fetched when you choose it, so both are safe to name — lean toward owned where the brief is served either way.',
        // The rule that decides whether a brief is served at all, and the one thing here the model's
        // own knowledge is FOR. A search is text against titles and artist names, so the operator's
        // words go in and records with those words in the title come out: "jazz club hits" returned
        // five obscure records literally titled "Jazz Club" and nothing a jazz club has ever played.
        // The grounding rule is untouched by this and worth being explicit about — knowing that a
        // brief implies Bill Evans is knowledge, naming a record because a search returned it is
        // provenance, and only the second one is what may be answered with.
        '- A brief describes a STYLE, not a search term. Searching for the operator’s own words finds records with those words in the title, which is almost never what they meant.',
        // The other half of that rule, and the half that was missing. Telling a model its words are
        // wrong without telling it which words are right leaves it guessing at a string, which is
        // what "heavy metal hits" was: two words the library knows with two it does not.
        //
        // Conditional because the sentence has to be false-proof. A station whose catalog nothing
        // has enriched has no vocabulary, and pointing at a list that is not there is worse than
        // saying nothing.
        ...(usableStyles(settings.styles).length > 0
            ? [
                  '- The commonest styles this library holds are listed at the end of this message, with how many records each has. Searching one of those words is the surest way to fill a brief.',
                  // The rule the first version of this was missing, and the one the failure turned
                  // on. A model shown forty styles and briefed `jazz club bangers` decided the
                  // library had no jazz and stopped -- no search, no answer, nothing. The list is
                  // forty of 762 and the library holds 30 jazz records.
                  //
                  // Stated as two facts rather than as encouragement, because "you may still search"
                  // reads as permission to a model that has already concluded there is no point.
                  '- That list is the commonest few, NOT all of them. A style missing from it is not a style the station lacks: search the word anyway, because the library holds hundreds of styles too small to list.',
                  '- And a search reaches records the station does not own at all, so a brief its own library genuinely cannot fill is still one you can programme. There is no brief for which the answer is nothing.',
              ]
            : []),
        '- Work out for yourself which artists fit the brief, then search for THEM by name, one at a time. That is what the searches are good at.',
        // The station had four tools and used to be told about two, so a briefed refill had exactly
        // one way to get from a style to a set of artists: whatever the model happened to remember.
        // Measured on the run that prompted this, a `heavy metal hits` refill named Lamb of God,
        // Megadeth and Metallica — which are the first three entries of the operator's OWN likes
        // list further down this prompt, not a fact about metal. Across four refills there was not
        // one call to either tool below.
        //
        // Both are stated as what they are FOR rather than as an inventory. A model reads a rule
        // saying "these tools exist" as a description and a rule saying "this is how you get from
        // one act to a dozen" as a method, and only the second changes what it does.
        '- similar_artists turns ONE artist into a dozen more that genuinely resemble them, with some of their records. Use it as soon as you have one act that fits the brief: it knows an artist’s neighbours better than you remember them, and every name it gives you is somewhere new to search.',
        // Two calls, and it is worth the words: a model that guesses a chart NAME where an id is
        // wanted gets nothing back and reads that as the station having no charts. The tool's own
        // description says this too; it is repeated here because this is where the model is deciding
        // how to spend a step, and steps are the scarce thing.
        '- browse_charts is what a word like "hits" or "popular" actually means. Call it once with no chartId to see which charts there are, then again with the one you want. A chart position is a published fact rather than a memory.',
        // The other reason to reach for it, and it is a STYLE question rather than a POPULARITY
        // one, which is why it sits beside browse_charts rather than folded into the "styles this
        // library knows" rule above: that rule is about what the STATION owns and this is about
        // what the WORLD is playing, and a brief the library cannot fill is exactly the case where
        // the second is the only honest answer.
        '- browse_charts also takes a style directly ({"style": "jazz"}), which reads the world\'s chart for that style rather than one it has to be named for. Use this for a brief the search comes up short on.',
        // The filter that used to be advertised here is gone. It was sent to the provider and did
        // not narrow anything: beside an artist's name it returned nothing at all, and on its own
        // it returned the same obscure records whatever else came with it. See `MusicSearchTool`,
        // which no longer offers it — this line went with it rather than being left to recommend a
        // parameter that is not there.
        '- search_music also takes yearFrom and yearTo. Use those for a period, never words like "80s" in the query text.',
        // The same rule for a style, and only where the search can keep it: `tags` is offered only
        // when a similarity source can name records by tag. A style in `query` reaches the providers
        // as a title, so "synthwave" found songs CALLED Synthwave; in `tags` it finds the genre.
        ...(settings.tagSearch === true
            ? [
                  '- search_music also takes tags. To find records in a style, pass the genre word as tags (["synthwave"]) rather than in the query: in tags it reaches records the station does not own, and in the query it only finds titles.',
              ]
            : []),
        // Two live runs pulled this rule in opposite directions and it now states the condition
        // rather than a number of searches, which is what satisfies both.
        //
        // A flat "search several times" with no ceiling had the model spend every round it was given
        // searching and never answer: the tool loop ran out, the final turn was asked with no tools,
        // and what came back was the model still saying it wanted to search. "Three or four times,
        // then ANSWER" fixed that and introduced the opposite failure — asked for two dozen records
        // off a library holding two of the style, it searched twice, had twelve records in front of
        // it, and padded the answer to length by naming eleven of them more than once. Half a
        // briefed hour was then filled by the deterministic floor, which is the one binding that
        // cannot act on a brief at all.
        //
        // So the bound is what it is FOR — enough distinct records to choose from — and the guard
        // against the first failure is that the condition is reachable and stated as a stopping
        // rule. `ModelSetGenerator.MAX_TOOL_STEPS` is the structural ceiling underneath it, and the
        // floor still covers a run that answers short.
        '- Keep searching until you have found at least as many DIFFERENT records as you were asked to name.',
        '- Vary the searches: different artists, styles or eras. The same query returns the same records again.',
        '- As soon as you have enough to choose from, ANSWER. Do not keep searching for more.',
        // The failure this prevents is invisible from the answer, which looks complete: a repeated
        // record is discarded downstream and the station fills the gap from ordinary rotation, so a
        // model padding to length silently costs the operator the thing they asked for.
        '- Name each record ONCE. Repeating one does not fill the request; the record is discarded and the station chooses something else in its place.',
        '- If you cannot find enough, name fewer. A short answer is better than a repeated one.',
        // The rule the other stopping rules leave a hole between, and a `classic banjo` refill fell
        // straight into it. The library had no banjo, two provider searches found real records, and
        // with 12 of the 24 asked for the model was caught between "keep searching until you have as
        // many DIFFERENT records as you were asked to name" and "name fewer" — and resolved it by
        // doing neither, replying "Use more searches with other decades." That is a plan, `readPicks`
        // cannot read it, and the whole refill was lost with the records already found.
        //
        // So the shape of a reply is stated outright rather than implied by the format section
        // below, which a model reads as being about the answer it has decided to give.
        '- Every reply must be either a tool call or the final JSON array. A reply saying what you intend to search next is neither: the conversation ends there and everything you found is thrown away.',
        '- So if you have run out of searches worth trying, ANSWER with what you have. Twelve records you found is twelve the station plays; a plan to find more is nothing.',
        // The floor under that permission, and it needs one. A model briefed for a style it did not
        // recognise answered `[]` in two seconds without calling a single tool, reasoning that it
        // could "name fewer" and that fewer could be none. Naming nothing is not a short answer, it
        // is no answer -- and it is the one outcome that cannot be told apart from a broken binding.
        '- Never answer with an empty list before you have searched. Deciding the station has nothing without looking is the one mistake you can make here that costs the whole request.',
        '- Do not put two records by the same artist next to each other.',
        // The cap the station is going to apply either way, stated as what will HAPPEN — the same
        // shape as the clean rule below and the dislikes further down, and for the same reason.
        //
        // It was missing, and the adjacency rule above was the only thing in the room that sounded
        // like it covered this. Measured on a briefed refill that worked: the model named 22 records
        // and spent twelve of them on ONE artist, `capPerArtist` kept two, and the ten it dropped
        // were filled by ordinary rotation — so a brief that was served perfectly well by the model
        // still came out as a half-rotation hour. The model had a dozen other acts in hand from
        // `similar_artists` at the time, which is why this points at them rather than just refusing.
        ...(settings.maxPerArtist !== undefined && settings.maxPerArtist > 0
            ? [
                  `- At most ${settings.maxPerArtist} record${settings.maxPerArtist === 1 ? '' : 's'} by any one artist will be used. Name more and the extra ones are dropped and ordinary rotation plays instead, so a thirteenth track by your favourite act costs you a slot — spend it on another artist. similar_artists is how you find one.`,
              ]
            : []),
        ...(settings.mixRules ?? []),
        '- Order them so the set flows: think about what follows what.',
        // Same shape as the dislikes below: stated as a fact about what will happen rather than as
        // a prohibition, because a model told a rule is advisory spends picks testing it.
        ...(settings.cleanOnly
            ? [
                  '- This station only plays records that have a clean version. A record that has none will be dropped and something else played instead, so naming one costs you a slot.',
              ]
            : []),
        '',
        // The reason costs output tokens on every refill, which is why it is the operator's choice.
        ...(settings.reasons
            ? [
                  'For each record, say in "why" why it belongs in this set: one short sentence a listener could follow, about the record and what was asked for.',
                  'Answer with a JSON array and nothing else, like this:',
                  '[{"title": "...", "artist": "...", "why": "..."}, {"title": "...", "artist": "...", "why": "..."}]',
              ]
            : ['Answer with a JSON array and nothing else, like this:', '[{"title": "...", "artist": "..."}, {"title": "...", "artist": "..."}]']),
        // Exactly, and it matters more since a search result can be a record the station does not
        // own: the lookup that fetches it matches on the normalized title and lead artist, so a
        // tidied-up title finds nothing where the tool's own spelling finds the record. The same
        // reason makes a remembered record worth spelling plainly — it is looked up the same way.
        'Copy each title and artist exactly as the search gave them to you. For a record you named from memory, use the plainest spelling of its title and its main artist.',
    ];

    lines.push(...styleLines(settings.styles));
    lines.push(...tasteLines(settings.taste));

    return lines.join('\n');
}

/**
 * The words the library answers to, as lines of the system turn.
 *
 * One line rather than a bullet each: forty styles as forty bullets is forty lines of a prompt whose
 * scarcest resource is room to think, and this is a vocabulary rather than a list to work through.
 * The counts ride along because they are what makes it judgeable — a model can see that a style is
 * the spine of the library or a tag two records carry, and choose whether to spend an hour on it.
 *
 * Absent entirely when there is nothing to say, which is an ordinary state: a station whose catalog
 * nothing has enriched has no vocabulary, and an empty heading is a worse answer than no heading.
 */
function styleLines(styles: SetPromptSettings['styles']): string[] {
    const shown = usableStyles(styles);
    if (shown.length === 0) return [];

    const lines = ['', 'The commonest styles in the library, with how many records each has:', shown.join(', ')];

    // The sentence the failure was made of. A model that cannot see the list is truncated treats it
    // as the library's whole vocabulary and gives up on anything missing from it, so the remainder
    // is stated as a number and as an instruction — a count alone reads as trivia.
    const rest = (styles?.total ?? 0) - shown.length;
    if (rest > 0) {
        lines.push(`The library holds ${rest} more styles than these, too small to list. If the brief is not above, search for it anyway.`);
    }
    return lines;
}

/**
 * The styles worth showing, which is the ONE test of whether there is a vocabulary at all.
 *
 * Shared by the rule that points at the list and the list itself, rather than each deciding for
 * itself, because the two disagreeing is the exact failure the conditional exists to prevent: a
 * caller that passed blanks got a rule promising a vocabulary at the end of a message that carried
 * none. Trimming here rather than at the caller keeps the prompt's contract "hand me your styles"
 * instead of "hand me your styles, tidied".
 */
function usableStyles(styles: SetPromptSettings['styles']): string[] {
    return (styles?.shown ?? []).map(style => style.trim()).filter(style => style.length > 0);
}

/**
 * What the operator likes and dislikes, as lines of the system turn.
 *
 * Four lists, each truncated with its own count so a long one does not read as a short one, and
 * each phrased as steering rather than as a rule the model is enforcing. The dislikes carry the
 * sentence that they are enforced anyway, which is there for the model's benefit rather than for a
 * reader's: a model told a list is advisory spends picks testing it, and one told the station will
 * drop those picks does not.
 *
 * Nothing here is a hazard of the {@link NEVER_ECHO} kind, which is worth being explicit about
 * because these ARE real, well-formed records that no tool returned. The liked ones are the same
 * shape as the avoid list and would be echoed just as readily — so they are worded as *artists and
 * records to look for with the tool*, never as records to name, and the grounding rule above still
 * says only a search result may be named. A liked record that is not in the library is a record the
 * model cannot find, which is the correct outcome.
 */
function tasteLines(taste: TastePrompt | undefined): string[] {
    if (!taste) return [];

    const lines: string[] = [];
    const section = (heading: string, entries: readonly string[] | undefined): void => {
        const shown = (entries ?? []).filter(entry => entry.trim().length > 0).slice(0, MAX_TASTE_SHOWN);
        if (shown.length === 0) return;

        lines.push('', heading, ...shown.map(entry => `- ${entry}`));
        if ((entries?.length ?? 0) > shown.length) lines.push(`(and ${entries!.length - shown.length} more)`);
    };

    section('The operator LIKES these artists. Search for them and lean toward them:', taste.likedArtists);
    section('The operator LIKES these records. Search for them and lean toward them:', taste.likedTracks);
    // Below what they rated and worded as less than it: playing something is not an opinion of it, and
    // a brief asking for something else has to win.
    // What was on in the last few days ahead of the weeks-long ranking: it is what the operator wants
    // now. Still under the ratings, for the same reason the ranking is.
    section(
        'The operator has played these artists elsewhere in the last few days. Where they suit the brief, search for them and lean toward them:',
        taste.recentArtists,
    );
    section(
        'The operator has been listening to these artists elsewhere. Where they suit the brief, search for them and lean toward them:',
        taste.listeningArtists,
    );
    section('The operator has been listening to these styles elsewhere. Where they suit the brief, lean toward them:', taste.listeningStyles);
    section('The operator DISLIKES these artists. Never choose them; the station drops them anyway:', taste.dislikedArtists);
    section('The operator DISLIKES these records. Never choose them; the station drops them anyway:', taste.dislikedTracks);

    return lines;
}

/**
 * The period as one sentence of the user turn, or `undefined` for a broadcast with no bounds.
 *
 * Three shapes rather than one with an open end left dangling, because "between 1970 and " is a
 * sentence a model has to guess the end of, and the two open forms are ordinary requests: a station
 * that plays nothing before 1990 has said something complete.
 */
function periodLine(era: { from?: number; to?: number } | undefined): string | undefined {
    const from = era?.from;
    const to = era?.to;
    if (from === undefined && to === undefined) return undefined;

    const window =
        from !== undefined && to !== undefined
            ? `first released between ${from} and ${to}`
            : from !== undefined
              ? `first released in ${from} or later`
              : `first released in ${to} or earlier`;

    // The last clause is the one that stops a model refusing to answer. A search narrowed to a
    // period returns records the catalogue has no year for as well as the ones inside it, so a model
    // told "only records from the seventies" and handed an undated row would either drop it or
    // announce that the library has nothing — and the station has already decided an unknown year is
    // eligible, so the prompt has to agree with the search rather than contradict it.
    return (
        `Every record must be ${window}. Pass yearFrom and yearTo to search_music on every search so it only returns those, ` +
        'and never put the years in the query text. A record the search returns with no year at all is fine to choose.'
    );
}

/**
 * The brief's own acts in the order to search them, or nothing.
 *
 * One line, `; `-separated, for `styleLines`' reason: it is a list to work through in order, and the
 * order is the instruction. Each act says when it last aired so the order explains itself; a model
 * told only "search these first" with no reason reorders them back into the brief's.
 */
function namedArtistsLine(named: SetPromptRequest['namedArtists'], listed: boolean): string | undefined {
    if (named === undefined || named.length === 0) return undefined;

    const when = (daysAgo: number | undefined): string =>
        daysAgo === undefined
            ? 'not played lately'
            : daysAgo === 0
              ? 'played today'
              : daysAgo === 1
                ? 'played yesterday'
                : `played ${daysAgo} days ago`;

    return (
        (listed
            ? 'These are the artists this show is for. They are listed with the ones the station has neglected longest first: search ' +
              'for them in THIS order, and spread the records across as many of them as you can.\n'
            : 'The brief names these artists. They are listed with the ones the station has neglected longest first: search for them ' +
              'in THIS order, not the order the brief gives, and spread the records across as many of them as you can.\n') +
        named
            .slice(0, MAX_NAMED_ARTISTS)
            .map(artist => `${artist.name} (${when(artist.daysAgo)})`)
            .join('; ')
    );
}

/** How many of a festival's acts are listed. A bound on a long bill rather than a budget. */
const MAX_FESTIVAL_ACTS = 60;

/**
 * The festival a show is built around, as one line naming it and its bill. The bill in the operator's
 * order, because the festival's own binding has already worked through it by neglect, and what the model
 * needs is what the show is for rather than which act is owed a turn.
 */
export function festivalLine(festival: SetPromptRequest['festival']): string | undefined {
    if (festival === undefined || festival.acts.length === 0) return undefined;
    return (
        `This show is built around ${festival.name}. These acts are on its bill, and records by them are what the show is for: ` +
        'choose them first, spread across as many of them as you can, and fill the rest with records that sit well beside them.\n' +
        festival.acts.slice(0, MAX_FESTIVAL_ACTS).join('; ')
    );
}

function userPrompt(request: SetPromptRequest): string {
    const lines = [`Choose ${request.count} records for the station to play next.`];

    const brief = request.brief?.trim();
    if (brief) {
        lines.push('', 'The operator has asked for this, and it is what these records are for:', brief);
    }

    // Beside the brief and stated as NUMBERS, because that is the whole reason it is a field rather
    // than words in the brief: the model is told elsewhere never to write "80s" in a query and to
    // pass `yearFrom`/`yearTo` instead, and this is what it passes. The tool call is named so the
    // instruction is actionable rather than a fact about the station to be borne in mind.
    const period = periodLine(request.era);
    if (period !== undefined) lines.push('', period);

    const named = namedArtistsLine(request.namedArtists, request.fromLists === true);
    if (named !== undefined) lines.push('', named);

    const festival = festivalLine(request.festival);
    if (festival !== undefined) lines.push('', festival);

    if (request.lean !== undefined && request.lean.length > 0) {
        lines.push(
            '',
            `For now the station is leaning toward ${request.lean.join(', ')}. Choose mostly from those, and still choose ` +
                'something else wherever the library has too little of them to fill the hour well.',
        );
    }

    if (request.energy !== undefined) lines.push('', energySentence(request.energy, 'search'));

    if (request.avoid.length > 0) {
        const shown = request.avoid.slice(0, MAX_AVOID_SHOWN);
        const rest = request.avoid.length - shown.length;

        lines.push(
            '',
            // The rule travels with the list rather than living only in the standing rules above.
            `Already in the running order — do NOT choose these again. ${NEVER_ECHO}`,
            // One line rather than a bullet each, exactly as `styleLines` does it and for the same
            // reason: a bullet list reads as a set of items to work through, and this is a set to
            // check against. The separator is `; ` because every entry already contains a comma's
            // worth of structure in `"Title" by Artist`.
            shown.join('; '),
        );
        if (rest > 0) {
            // Stated so the list cannot be read as the whole running order, which would invite the
            // model to fill gaps that are not there. The same failure `styleLines` names.
            lines.push(`(and ${rest} more already queued, not listed)`);
        }
    }

    const held = heldArtistsLine(request.heldArtists);
    if (held !== undefined) lines.push('', held);

    return lines.join('\n');
}

/**
 * The artists the rules will refuse, as one line, or nothing.
 *
 * Capped like the avoid list and for its reason: context to check an answer against, not a list to
 * work through. Artists rather than records, so it carries none of the {@link NEVER_ECHO} hazard:
 * naming an act the model should pass over offers it no record to echo.
 */
function heldArtistsLine(held: readonly string[] | undefined): string | undefined {
    const names = [...new Set(held ?? [])];
    if (names.length === 0) return undefined;

    const shown = names.slice(0, MAX_AVOID_SHOWN);
    const rest = names.length - shown.length;
    return (
        'Artists just played or already queued, so choose someone else unless nothing else fits: ' +
        shown.join('; ') +
        (rest > 0 ? ` (and ${rest} more)` : '')
    );
}

/**
 * The picks in a model's answer, or nothing.
 *
 * Deliberately forgiving about SHAPE and unforgiving about content. A parse failure costs the
 * station nothing — the chain tops up from the deterministic floor — so there is no reason to be
 * strict about whether the model wrapped its array in prose. But an entry missing a title or an
 * artist is dropped rather than repaired, because a half-named record resolves to the wrong one or
 * to nothing, and both are worse than a shorter set.
 *
 * Two formats are read, and the second is not politeness. A local model told to answer in JSON
 * frequently answers in a numbered list instead, and on a self-hosted station that is the
 * difference between a binding that works and one that declines every time.
 *
 * @param max - Never return more than this, whatever the model sent.
 */
export function readPicks(text: string, max: number): TrackPick[] {
    // A reasoning model that was told to answer with an array and thought out loud first. Same
    // treatment `readAnswer` gives a script: take what follows the last close tag.
    const answer = withoutThinking(text);

    const picks = fromJson(answer) ?? fromLines(answer);
    return picks.slice(0, max);
}

/**
 * Every complete JSON object in the answer, read one at a time.
 *
 * **Object by object rather than as one array, because the array is frequently unfinished.** This
 * used to `JSON.parse` the span from the first `[` to the last `]`, which is correct for a whole
 * answer and catastrophic for a truncated one: a model that hits its output ceiling mid-array leaves
 * no closing bracket, the parse throws, and the caller fell through to {@link fromLines} — which
 * applied a `Title - Artist` regex to raw JSON and split a title on the hyphen inside it. One live
 * run answered with a dozen real records and was read as two, spelled
 * `Single Version","artist":"Louis Armstrong"}, — {"title":"A Kiss To Build A Dream On`. The model
 * had done the job; the parser destroyed it, and then spent a provider lookup on each piece of
 * wreckage.
 *
 * Reading the objects independently makes truncation cost exactly the one record it interrupted.
 * That matters more than it looks, because the ceiling is hit precisely on the good runs: a model
 * that searched well has more to reason about and more to say.
 *
 * `undefined` only when there is no object at all, so the caller can tell "this is not JSON" from
 * "this is JSON holding nothing usable" and falls through to the line reader for the first alone.
 * Handing JSON to that reader is what produced the wreckage above.
 */
function fromJson(answer: string): TrackPick[] | undefined {
    const objects = jsonObjects(answer);
    // A brace with no complete object behind it is still JSON — an answer truncated before its first
    // record closes — and the line reader must not be let near it. `{` rather than `[` is the test
    // on purpose: a numbered list mentioning `[remix]` is an ordinary answer this must still read,
    // and one containing a brace is not.
    if (objects.length === 0) return answer.includes('{') ? [] : undefined;

    const picks: TrackPick[] = [];
    for (const span of objects) {
        let entry: unknown;
        try {
            entry = JSON.parse(span);
        } catch {
            // One malformed object costs itself and nothing after it, which is the whole point of
            // parsing them separately.
            continue;
        }
        if (typeof entry !== 'object' || entry === null) continue;

        const { title, artist, why } = entry as { title?: unknown; artist?: unknown; why?: unknown };
        if (typeof title !== 'string' || typeof artist !== 'string') continue;
        if (title.trim().length === 0 || artist.trim().length === 0) continue;

        // Read whenever it is there; whether to keep it is the generator's call, on `llm.setReasons`.
        const reason = pickReason(why);
        picks.push({ title: title.trim(), artist: artist.trim(), ...(reason === undefined ? {} : { pickedBecause: reason }) });
    }
    return picks;
}

/**
 * A numbered or bulleted list of `Title — Artist`, which is what a model answers with when it
 * ignores the format instruction.
 *
 * Both dash characters, because a model writing about music uses whichever one it feels like, and
 * `by` as a separator because that is how the request itself is phrased. The list marker is
 * stripped first so `1. "Windowlicker" by Aphex Twin` reads the same as `- Windowlicker - Aphex Twin`.
 */
function fromLines(answer: string): TrackPick[] {
    const picks: TrackPick[] = [];

    for (const raw of answer.split('\n')) {
        const line = raw
            .trim()
            .replace(/^[-*•]\s*/, '')
            .replace(/^\d+[.)]\s*/, '');
        if (line.length === 0) continue;

        const match = /^(.+?)\s+(?:[—–-]|by)\s+(.+)$/.exec(line);
        if (!match) continue;

        const title = unquote(match[1]!);
        const artist = unquote(match[2]!);
        if (title.length === 0 || artist.length === 0) continue;

        picks.push({ title, artist });
    }
    return picks;
}

/** Strip the quotes a model puts round a title, of any of the four kinds it might reach for. */
const unquote = (value: string): string =>
    value
        .trim()
        .replace(/^["'“‘]|["'”’]$/g, '')
        .trim();
