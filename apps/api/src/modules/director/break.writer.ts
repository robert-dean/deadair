/**
 * Deciding what the station SAYS, as one DI seam.
 *
 * The sibling of {@link SetGenerator}, which decides what the station plays, and shaped on the same
 * principle: a writer answers with plain words, so a language model becomes a second binding rather
 * than a reshape of everything downstream. What comes back here is a script and a label, both
 * strings, and nothing in the render path can tell which writer produced them.
 *
 * ## Keyed by KIND, not one writer
 *
 * There is no single `BreakWriter` token, and that is deliberate. The previous station did not have
 * one generator, it had five: a talk break, a sign-on, a news bulletin, a DJ set and a two-voice
 * dialogue. Every one of them read the same substrate and produced a script, and a seam shaped as
 * "the previous track and the next track" fits exactly the first of them. So the seam is a registry
 * over `segments.kind`, and a fifth kind is a fifth writer rather than a fourth parameter. See
 * [dj-voice](https://github.com/robert-dean/deadair/discussions/13).
 *
 * ## Answering with nothing is an answer
 *
 * `write` may return `undefined`, and it is an ordinary outcome: a back-announce with no record
 * behind it and no record in front of it has nothing true to say, and saying something anyway is how
 * a station ends up announcing a song it did not play. The caller records that as a segment nobody
 * will hear rather than as a fault, and the director skips it like any other segment that is not
 * ready.
 *
 * Declared as an abstract class so injectkit can use it as a token, and kept free of any
 * implementation's imports, exactly like {@link SetGenerator}.
 */

import type { BreakFestival, BreakFestivalSlot } from './break.festival.js';
import type { PadUseNote } from '#modules/render/pad.cues.js';
import type { LyricMood } from '#modules/lyrics/lyric.moods.js';
import type { SpeechCue, SpeechDelivery } from '@deadair/plugin-sdk';

import type { GatePriority } from '#modules/shared/gate.priority.js';
import type { Persona } from '#modules/personas/persona.js';
import type { PersonaNotesForPrompt } from '#modules/personas/persona.note.js';
import type { PersonaStoryForPrompt } from '#modules/personas/persona.story.js';
import type { SpokenWeather } from '#modules/weather/weather.words.js';
import type { OutlookNote } from '#modules/weather/weather.outlook.js';
import type { StationAlmanac } from '#modules/almanac/almanac.service.js';
import type { TriviaFact } from './trivia.source.js';
import type { BreakContext } from './break.request.js';
import type { BreakRetry } from './break.retry.js';
import type { WriteFault } from './break.answer.guard.js';
import type { RoughTime } from './clock.words.js';
import type { ChartPlacing } from '#modules/playout/rundown.js';

/** A record, as a writer sees one. */
/** A show a break may mention, in the words it may say it in. */
export interface BreakConcert {
    venue: string;
    city?: string;
    /** As it is said: `Saturday, November 14`. */
    date: string;
}

export interface BreakTrack {
    title: string;
    /** The credit as it should be READ, which is why it is one string and not the artists array. */
    artist: string;
    /**
     * The catalog track this is, when the catalog holds it.
     *
     * Everything a writer might want to be interesting ABOUT — the enrichment tables, the album,
     * the artist, what the analyzer measured — hangs off this one id. {@link facts} is the first
     * of that to arrive; the rest still has somewhere to arrive at. Absent for a record the catalog
     * does not hold.
     */
    trackId?: string;
    /**
     * The year, the album and the length, where the running order knows them.
     *
     * The three came from `RundownItem`, which has carried all of them all along: this builder kept
     * the title, the artist and the id and dropped the rest on the floor. That is measurable in what
     * the station said. A writer told a title and a name has nothing specific to be specific ABOUT,
     * so it reaches for whatever it half-remembers — "recorded in twenty-four eighty-two" for a
     * Norah Jones single, and a 1980 AC/DC record dated to the year the band formed, both aired.
     * Handing over the three things the order already holds is the cheapest way to make the
     * difference between a fact and a guess available to the writer rather than to nobody.
     *
     * Optional individually and absent rather than blank when unknown, which is
     * {@link describe}'s rule and the weather describer's before it: a model shown an empty field
     * fills it in.
     *
     * `durationMs` is integer milliseconds like every other duration here. It is rendered as
     * minutes and seconds at the prompt, because it is something to talk about rather than a
     * measurement to read out.
     */
    year?: number;
    album?: string;
    durationMs?: number;
    /**
     * What this record is about, in one sentence a model wrote from its lyric (`lyrics/lyric.subject.ts`).
     *
     * Present only with `breaks.aboutTheRecord` on, and for a record one has been written for. It is
     * the station's own words, checked against the lyric before it was stored, and it is what a
     * writer is shown INSTEAD of the lyric: a line it was never shown is one it cannot quote. The
     * floor writers have nowhere to put it and ignore it.
     */
    about?: string;
    /**
     * Short true things about this record, already chosen for this break.
     *
     * Fetched by the CALLER and never by a writer reaching into a repository, which is what keeps a
     * writer a pure function of what it was told: that is what makes it testable, and what lets
     * every binding see the same substrate rather than each one deciding for itself what it is
     * allowed to know.
     *
     * Already whole sentences, already capped in number and length, already rotated so a record
     * played twice in an evening does not produce the same line — all of that is
     * `EnrichmentReadService.factsForTracks`, because it is one decision and no writer should be
     * making it again. Absent, or empty, is the ordinary case: on a station that has enriched
     * nothing, every break is this.
     */
    facts?: readonly string[];
    /**
     * Present when this neighbour is not a record at all but an episode of somebody else's
     * programme, which the station carries whole. {@link title} is then the episode and {@link artist}
     * the show, so every phrasing that names a record ("coming up, X from Y") names the programme in a
     * way a presenter would, and the check that a talk break named what it was shown still applies.
     *
     * What differs is how a model is SHOWN it: as a programme to introduce or come out of, never as
     * a song. `summary` is the publisher's own line about the episode, plain text, which is the one
     * thing a presenter reaches for when introducing a show they did not make.
     */
    programme?: { summary?: string };
    /**
     * Where a published chart placed this record, when a chart is why it is in the order.
     *
     * Copied off the running order's item, where `PickResolver` left it, and only when the show on
     * air says its chart positions out loud: an operator who airs a chart and does not want a
     * countdown read out turns it off on the show, and this is then absent exactly as it is for a
     * record no chart named. A model is shown it as material, behind the same flag as the year;
     * the floor can say it through `{{next.chart.rank}}`.
     */
    chart?: ChartPlacing;
    /**
     * This artist's next show near the station, on a show that asked for it and on one record of a
     * break at most. Set by `WriteBreakJob`, and it stays true between the writing and the slot for
     * the reason `concertWindow` gives, so it needs no claim of its own.
     */
    concert?: BreakConcert;
    /**
     * This record's artist's place on the bill of the festival the show is built around, on a festival
     * show's talk break while the festival is still to come or on. Set by `WriteBreakJob` from the
     * stored bill, so it carries no claim window beyond {@link BreakWriteRequest.festival}'s.
     */
    festival?: BreakFestivalSlot;
    /** An album track the station has not aired in months, drawn because of it. Shown as material like {@link chart}. */
    deepCut?: true;
    /**
     * How this record connects to the one before it, on a route between two artists. Only on the
     * record coming up, and only while the record before it is the one the route planned it after.
     */
    link?: string;
}

/**
 * One published story, as a writer sees one.
 *
 * The news equivalent of {@link BreakTrack.facts}, and it follows the same rule for the same
 * reason: the CALLER fetches it, and what arrives here is already speakable. The headline has had
 * the publisher's furniture taken off it ("Bridge reopens — BBC News" is a real shape and is not a
 * sentence anybody says out loud), the count is already capped, and the staleness has already been
 * judged. A writer that had to decide any of that would be deciding it differently from the writer
 * beside it, and the floor would be doing network I/O.
 */
export interface BreakStory {
    /** The headline, ready to be read aloud. */
    headline: string;
    /** The publisher's own teaser, as plain text. Raw material for a model, never read verbatim. */
    summary?: string;
    /**
     * The STORY, as the publisher's own paragraphs, when one could be read.
     *
     * The substrate a bulletin is actually written from, and separate from {@link summary} because
     * they are two different things a publisher wrote. Measured against the station's own feed: a
     * teaser is one sentence restating the headline, so a break written from headline and teaser
     * alone says the same thing twice and calls it news. This is what lets a writer say what
     * HAPPENED.
     *
     * Absent is ordinary and is not a failure — an audio piece, a page nothing could read, a plugin
     * with no budget left. Every writer's fallback is the headline, which is a real answer.
     */
    body?: string;
    /** Which feed carried it, for a bulletin that attributes. Absent when there is nothing to say. */
    source?: string;
    /** ISO-8601, when the publisher gave one. For a writer that wants to say how fresh this is. */
    publishedAt?: string;
    /**
     * Which of the STATION's own categories this story belongs to, strongest match first.
     *
     * The operator's vocabulary rather than the publisher's labels — those are one of the three
     * things a category is judged on, and are deliberately not passed through: what a writer might
     * act on is "this is one of ours and it is technology", never "the wire filed it under Gadgets".
     *
     * Empty is ordinary: a station that has named no categories, or a story none of them claims.
     * Nothing is dropped for being uncategorised.
     */
    categories?: readonly string[];
    /**
     * The story the station has already read that this one MOVES ON, when it is an update rather
     * than news in its own right: "Death toll from Texas floods climbs to 104" after "At least 24
     * dead in Texas floods". Set by `BulletinSource` on `updateOn`'s rule, and absent for everything
     * else.
     *
     * A writer says it is an update, so a listener hears the story has moved rather than the station
     * repeating itself. `readAt` is ISO-8601, when the earlier headline was chosen for a bulletin.
     */
    follows?: { headline: string; readAt: string };
}

/**
 * What a break is about, as a writer sees it.
 *
 * The station's own vocabulary — `deadair.topics` — narrowed to the two fields a writer needs. It is
 * a resolved ROW rather than the key on the segment's context, because a key is a reference and a
 * writer needs the words: "Now the technology news" is the label, spelled the way the operator
 * spelled it.
 */
export interface BreakSubject {
    key: string;
    label: string;
}

/**
 * The two programmes either side of a scheduled changeover, as a writer is shown them.
 *
 * Resolved by `ChangeoverSource` out of what the request carried, so the model binding and the floor
 * are handed the same answer. Every field is optional because every one of them is an ordinary
 * absence: a block that ends into the sustaining source has no show coming, a programme an operator
 * put on by hand is not a show anybody would name, and a host carrying on into their own next show
 * has nobody to thank.
 */
export interface BreakChangeover {
    /**
     * Who presented the programme that has just ended, and ONLY when that was somebody other than
     * whoever is presenting now. Absent for the same host carrying on, which is the one case a
     * writer must not thank anybody in: thanking yourself on air is the mistake this shape rules out.
     */
    outgoing?: Persona;
    /**
     * Who presented the programme that has just ended BESIDE {@link outgoing}'s host, less anybody
     * presenting now, in the order the show named them. Present even when {@link outgoing} is not: a
     * lead who carries on into their next show still thanks the co-host who is leaving.
     */
    outgoingCoHosts?: readonly Persona[];
    /** The name of the show that has just ended, when it was a block of the timetable. */
    outgoingShow?: string;
    /** The name of the show starting now, and absent when the station has moved to its sustaining source. */
    incomingShow?: string;
}

/** What a writer is told before it writes. */
/**
 * How long a model writer may queue for the model, given when its break is due.
 *
 * **Derived from the lead rather than fixed**, and the fixed number it replaces was wrong at both
 * ends. It was 10 seconds for everything, chosen when the only thing a break could be queued behind
 * was a three-minute refill — where waiting was hopeless and giving up quickly was the whole point.
 *
 * Two things have changed since. A production drafts a beat in about 25 seconds, so a break behind
 * one gave up at 10 and fell to its floor every time, having waited long enough to be annoying and
 * not long enough to be useful. And a planted break is ripened `WRITE_AHEAD` items ahead of its slot
 * — twenty-five minutes at an ordinary track length — so it had minutes of headroom and was throwing
 * it away.
 *
 * The other end matters just as much and is easy to miss: an `interrupt` request has a **20 second**
 * lead. It cannot wait 25 seconds for anything, and a longer patience would have it miss its slot
 * entirely rather than be late. Falling through to the deterministic floor is the RIGHT answer
 * there, and deriving the wait is what makes that principled rather than a lucky constant.
 *
 * So: however long is left before it airs, less what still has to happen afterwards.
 */
export const WAIT = {
    /**
     * What must still fit after the words exist: speaking them, and the margin around that.
     *
     * A break is short — the median is 28 words — so this is speech plus slack rather than a real
     * measurement of either.
     */
    reserveMs: 15_000,
    /**
     * The longest any writer queues, however much room it has.
     *
     * A cap rather than a bound on the work: a break planted half an hour ahead does not benefit
     * from a job worker sitting on the queue for half an hour, and the floor underneath is a correct
     * sentence rather than a failure.
     */
    maxMs: 60_000,
    /**
     * What to wait when nothing said when this airs.
     *
     * Ordinary planted breaks reach here, since only a clock band and a request stamp `airsAt`. They
     * are the ones with the most headroom in practice, so this is generous — and comfortably past a
     * beat, which is the contention this exists for.
     */
    defaultMs: 30_000,
} as const;

/**
 * How long this break can afford to wait for the model.
 *
 * Answers `0` for a break that is already too close to its slot to queue at all, which the gate
 * reads as "admit me if the model is free, otherwise do not wait" — exactly right for something
 * whose alternative is missing its moment.
 */
export function patienceFor(airsAt: number | undefined, now = Date.now()): number {
    if (airsAt === undefined) return WAIT.defaultMs;

    const room = airsAt - now - WAIT.reserveMs;
    return Math.max(0, Math.min(WAIT.maxMs, room));
}

/** One record this broadcast has already aired, as a writer is shown it. */
export interface PlayedRecord {
    title: string;
    /** The lead credit alone. See {@link BreakWriteRequest.played}. */
    artist: string;
}

export interface BreakWriteRequest {
    /** Which sort of break this is. The same string as `segments.kind`. */
    kind: string;
    /**
     * The refusal this ask is a second attempt at, when it is one.
     *
     * Set by the registry alone, on exactly one re-ask, and only for a fault the model can act on —
     * see `break.retry.ts` for which those are and why the substrate faults are not among them. A
     * writer that ignores this field behaves as it always did, which is what every deterministic
     * writer does: the floor has no model to ask again.
     */
    retry?: BreakRetry;
    /**
     * The record this break follows, when it follows one.
     *
     * Absent at the top of a running order, which is the sign-on case rather than a missing value.
     */
    previous?: BreakTrack;
    /** The record this break leads into, when it leads into one. Absent at the end of an order. */
    next?: BreakTrack;
    /**
     * How long the intro of {@link next} runs before its singing, and how many words would fit over it.
     *
     * Present only for a talk break, with talking up switched on, before a record whose timed lyrics
     * say where the singing starts. Advice to a writer that can use it; the floor ignores it, and the
     * decision is taken at hand-over on the rendered length either way. See `talk.up.ts`.
     */
    talkUp?: { runwayMs: number; words: number };
    /**
     * How long {@link previous} runs on after its last sung word, and how many words would fit over it.
     *
     * {@link talkUp}'s mirror: present only for a talk break, with talking over a record's end
     * switched on, after a record whose timed lyrics say where the singing stops and whose end was
     * measured. Advice to a writer that can use it; the hand-over decides. See `talk.out.ts`.
     */
    talkOut?: { tailMs: number; words: number };
    /**
     * The lyric lines of the records either side, for the GUARD and never for the prompt.
     *
     * Read by `AnswerGuard.lyrics` to refuse a script that quotes one: a model shown only what a
     * record is about may still know its chorus by heart. Present only with `breaks.aboutTheRecord`
     * on. Nothing renders it, a capture never sees it (captures are of the prompt), and it is
     * classified `not-spoken` in `break.freshness.ts`.
     */
    lyricLines?: readonly string[];
    /** What the station calls itself, from `stream.title`. Absent when the operator has not said. */
    station?: string;
    /**
     * Who the station is right now.
     *
     * Read by the caller and handed over whole, like {@link BreakTrack.facts} and for the same
     * reason: a writer stays a pure function of what it was told, and every binding sees the same
     * character rather than each deciding for itself what it may know. Absent for a station that has
     * chosen no persona, which is an ordinary state and not a fault.
     *
     * Every binding uses a different half of it — a model reads the sheet, the templates reader
     * reads its phrasings and its on-air name — which is why the whole record travels rather than a
     * per-writer projection of it.
     */
    persona?: Persona;
    /**
     * Whose show this is while {@link persona} is a guest host sitting in for them, and the show's
     * name. Absent on every ordinary night, and for a bulletin, which is the newsreader's whoever
     * presents the show around it.
     */
    sittingInFor?: SittingIn;
    /**
     * Everybody else presenting this show tonight, by on-air name: the lead and the co-hosts, less
     * whoever is writing this break. Absent on a show with one voice.
     */
    coPresenters?: readonly string[];
    /**
     * What this character has accumulated beyond its sheet, already capped and rotated.
     *
     * Read by the caller and handed over whole for {@link BreakWriteRequest.persona}'s reason: a
     * writer stays a pure function of what it was told, and which notes came round this time is a
     * property of the moment rather than something each binding should decide for itself. The caller
     * also RESTS what it took, so a writer that fetched its own would spend the rotation twice.
     *
     * A notebook rather than "notes", because in `break.prompt.ts` the notes are a record's
     * enrichment facts and have been since the facts arrived.
     *
     * Absent for a character with an empty notebook, and unread by every deterministic writer, which
     * is not an oversight: a template has nowhere to put a sentence like this. So a station with no
     * model keeps its notebook and never says anything out of it, exactly as the floor keeps its
     * phrasings and never reads a fact.
     */
    notebook?: PersonaNotesForPrompt;
    /**
     * Which notes {@link notebook} holds, by id, for the record of what this break carried.
     *
     * Never read by a writer: the words are what a prompt needs, and these are what the attempt's
     * history row needs so a rating of it can be counted against the notes it showed. Present exactly
     * when {@link notebook} is.
     */
    notebookIds?: readonly string[];
    /**
     * The one story of this character's that this break may draw on, already chosen and rested.
     *
     * Read by the caller for {@link BreakWriteRequest.notebook}'s reason and rested by it for the
     * sharper half of that reason: the rotation belongs to whatever is actually going on air, so a
     * model that declined and a floor that covered for it have between them still used this
     * character's turn.
     *
     * ONE rather than the list, which is the shape of the whole feature and not a convenience — see
     * `PromptSettings.story`. Which one is the store's business, least recently told first.
     *
     * Unlike the notebook, this IS read by a deterministic writer: `StoryBreakWriter` speaks it as it
     * stands, because a story is already speakable prose somebody wrote. That is the one place in
     * the station where the floor needs no phrasing pool.
     */
    story?: PersonaStoryForPrompt;
    /**
     * The things the presenter can do that are not words, as the engine that will speak this allows.
     *
     * Read by the caller for {@link BreakWriteRequest.notebook}'s reason exactly: which engine is
     * installed is a property of the moment, and a writer that asked the render side itself would be
     * a pure function of something it went and fetched. It also keeps every binding in one hour
     * agreeing about what was on offer.
     *
     * Called REACTIONS rather than cues throughout the director, because a cue in a radio station is
     * the record either side of a break. See `PromptSettings.reactions`.
     *
     * Empty or absent for a station whose engine only reads words, which is most of them, and unread
     * by every deterministic writer: a template is a phrasing an operator typed, and putting a laugh
     * in one would be the station performing on a schedule.
     */
    reactions?: readonly SpeechCue[];
    /**
     * The readings the station's engine can perform right now, or absent for one with none.
     *
     * {@link BreakWriteRequest.reactions}' twin, read by the caller for its reason and unread by every
     * deterministic writer for its reason too: a template reading itself hushed on a schedule would
     * be the station performing a mood nobody chose.
     */
    deliveries?: readonly SpeechDelivery[];
    /**
     * The pads on this presenter's soundboard, by name, or absent for one with no rack.
     *
     * {@link BreakWriteRequest.reactions}' neighbour and read by the caller for its reason, with the
     * two halves of "what is on offer" answered from opposite places: a reaction is a property of the
     * ENGINE, and a pad is a property of this CHARACTER — `personas.soundboard` names a board, and
     * the board holds what an operator dropped in a directory.
     *
     * Unread by every deterministic writer but one, exactly as reactions are, and the same sentence
     * explains it: a template is a phrasing an operator typed, and a station that hits an air horn on
     * a schedule is a station with a fault rather than a house style. What gives the floor a pad is
     * the spacing rule, which is a decision about the BREAK rather than about the words.
     *
     * The exception is `JingleWriter`, which ends every jingle on a sound — the first of
     * {@link BreakWriteRequest.stings}, not of these. That sentence is about a presenter talking, and
     * imaging is the one place a station makes the same noise on purpose.
     */
    pads?: readonly string[];
    /**
     * The pads a writer may close a break on unprompted, by name, least recently hit first, or absent
     * where there are none.
     *
     * The subset of {@link BreakWriteRequest.pads} that `padCanSting` allows: a sound placed at the
     * `end`, with no cue. A model is offered the whole rack with each pad's placements and cue and
     * judges for itself; a writer that APPENDS a sound to a template line cannot judge either, so it
     * takes from this list or from nothing. Absent rather than empty, as `pads` is.
     */
    stings?: readonly string[];
    /**
     * Where each pad on the rack may land and when to reach for it, by name, for the pads that are
     * not at the default (every placement, no cue), or absent when none are.
     *
     * Read by the model binding's prompt and by nothing deterministic: a template writer only ever
     * appends from {@link BreakWriteRequest.stings}, which is this same information already applied.
     */
    padUse?: Readonly<Record<string, PadUseNote>>;
    /**
     * The one thing this character has had on its mind, from `PersonaSheet.preoccupations`.
     *
     * Chosen by the caller for {@link BreakWriteRequest.persona}'s reason — which subject came round
     * this time is a property of the moment rather than something each binding should decide for
     * itself, and two bindings deciding it differently would make the floor and the model two
     * characters.
     *
     * Unread by every deterministic writer, and this one is structural rather than a policy like the
     * pads above it: a phrasing is a sentence an operator typed, with nowhere to put a subject. So a
     * station with no model keeps its preoccupations and never says anything out of them, which is
     * exactly where the notebook already sits.
     */
    preoccupation?: string;
    /**
     * The operator's talk direction, when one holds at the moment this break AIRS: a line such as
     * "it's Sam's birthday tonight" that leans what the presenter talks about.
     *
     * A lean and never evidence. The prompt offers it to a shape with `hearsDirection` and tells the
     * model not to read it out, add to it or state it as fact; the guard refuses a script that copies
     * a run of it (`read-out-direction`). Read by the caller against `airsAt` rather than now, so a
     * break written before a direction ends but airing after it does not hear it. Unread by every
     * deterministic writer, for {@link BreakWriteRequest.preoccupation}'s reason: a phrasing has
     * nowhere to put a subject. Absent when no direction holds, and on every kind that never hears one.
     */
    direction?: string;
    /**
     * The one quirk with a cadence that came up for this break, from `PersonaSheet.quirks`, chosen by
     * the caller for {@link BreakWriteRequest.preoccupation}'s reason and unread by every
     * deterministic writer for the same one: a phrasing has nowhere to put an act.
     */
    occasionalQuirk?: string;
    /**
     * The last few things the station said, newest first.
     *
     * Not history for its own sake: a writer with a pool of phrasings needs to know which ones are
     * still ringing in a listener's ears, and a station that says the same sentence every fourth
     * record stops sounding like a person within an hour. A model binding later reads the same field
     * to avoid repeating a signature line, which is why it is scripts and not template names.
     *
     * **This is the broadcast's own memory, reaching back an hour across its start**, where it used
     * to be the last few scripts of this KIND across all time. Both halves of that changed. A phrase
     * is spent if a listener could still be hearing it ring, and that is a question of time rather
     * than of programme: a stand-down or a restart opens a new broadcast while the people who heard
     * the last one are still there, so a broadcast that has said fewer than a full list is topped up
     * with what the station said in the hour before it, after its own and newest first. Bounded,
     * because a station back on air after a quiet night has nobody who heard last night's lines and
     * honestly has nothing spent, rather than inheriting a ban from a programme nobody heard. And a
     * talk break repeating what the bulletin before it just said is the same failure as one repeating
     * another talk break, which only a kind-agnostic list can catch. {@link played} below stays the
     * broadcast's alone: it is material to refer back to, and the last show's records are not this
     * audience's.
     */
    recent?: readonly string[];
    /**
     * Records the station's recent breaks were written around, that this break was NOT given.
     *
     * Not material and never shown: it is what a guard refuses. A model handed no record, or one
     * record, still finds others in {@link recent}, and a bulletin on a German station ended on a
     * record that had left the order, ahead of a different one, every hour and through a rewrite.
     * The forward claim cannot catch that, because a model writer stamps the line it was SHOWN. So a
     * kind that names only what it is handed is refused for naming one of these instead. Read for
     * news, weather and the welcome only (`BreakRequestBuilder.lately`), with this break's own
     * neighbours, and any record sharing an artist with them, already taken out. Absent when there is
     * nothing to refuse.
     */
    lately?: readonly BreakTrack[];
    /**
     * What the presenter saying this break said in the last hour, newest first, in breaks of this kind.
     *
     * The speaker's own memory beside the station's. {@link recent} is the last few lines anybody
     * said, which is right for the opening ("do not start where the last break started") and wrong for
     * a habit: on a show with co-hosts one banter fills it, so a character's own habits across their
     * own breaks never reach the check that names a worn word. This is what that check reads when it
     * is here, and the spent-signature rule reads both lists. Absent for a station presenting as
     * nobody, and for a presenter with nothing said in the window.
     */
    own?: readonly string[];
    /**
     * What this broadcast has played, newest first, as title and LEAD artist.
     *
     * The other half of a presenter's memory, and the half the station could never answer before: a
     * writer saw the record either side of it and nothing else, so it could not refer back to
     * anything and could not tell an hour it had presented from one it had just walked into.
     *
     * Lead artist rather than the credit line, by the rule the search tools already follow — a break
     * naming "USHER, Lil Jon, Ludacris" as an artist puts a name on air that nothing else in the
     * station agrees exists.
     *
     * **Offered, never requested.** It is material a writer MAY reach back into, and every prompt
     * that carries it says so, because the measured failure of handing a model a list is that the
     * model reads it out: the notes rule was rewritten for exactly this after "work at most one of
     * them in" turned out to read as an instruction to work one in.
     */
    played?: readonly PlayedRecord[];
    /**
     * When this break is expected to air, as epoch millis.
     *
     * Read by the model bindings to work out how long they can afford to queue — see
     * {@link patienceFor} — and ignored by the deterministic ones, which ask nothing of the model and
     * have no queue to be ordered in.
     *
     * Absent for an ordinary planted break, which is most of them: only a clock band and a request
     * stamp the row. That is an ordinary state rather than a gap, and `patienceFor` answers it with
     * the station's default.
     */
    airsAt?: number;
    /**
     * What this break is ABOUT, when something asked for it and said.
     *
     * Present only for a break that came from a `BreakRequest`, and absent even then unless the
     * producer had something to hand over: a welcome needs nothing but the fact that it is a welcome,
     * and the station's own planted breaks have no request at all.
     *
     * Read by the writer for the kind and nobody else. A writer knows what its own kind's context
     * looks like, reads what it expects and ignores the rest, which is what lets this be one field
     * rather than a union that grows with every kind.
     */
    context?: BreakContext;
    /**
     * What the station has to REPORT, for a kind of break that reports.
     *
     * Present only for a bulletin, and the same shape whichever writer takes it. Absent means there
     * is nothing to read — a station with no news plugin, a publisher that is down, or nothing
     * published since the last bulletin — and a writer for a reporting kind must then DECLINE
     * rather than fill the slot, because a bulletin with no stories in it is a presenter saying
     * "and now the news" to silence.
     *
     * Separate from {@link context} even though a requested bulletin could carry stories there:
     * this arrives the same way for a break the station clock planted and one something asked for,
     * and a writer having to read its own substrate out of two places is how the two drift.
     */
    stories?: readonly BreakStory[];
    /**
     * Every one of {@link stories} has been read before, because nothing fresh was left and the
     * operator would rather the slot were filled (`rotation.newsRepeatWhenRead`). A writer presents
     * them as a round-up of the day's headlines rather than as news just in.
     */
    recap?: true;
    /**
     * What it is like outside, for a kind of break that says so.
     *
     * {@link stories}'s opposite number, arriving the same way and for the same reasons: fetched by
     * the CALLER, already in this station's units, and the same substrate whichever writer takes it.
     * Absent means there is nothing to report — no weather plugin, nowhere named, or a service that
     * is down — and a writer for the kind must then DECLINE rather than fill the slot.
     *
     * Which of those three it was is NOT here, deliberately. `WeatherSource` says it in the log
     * because it is the only thing that can tell them apart, and a writer given the reason would
     * only be able to repeat it.
     */
    weather?: SpokenWeather;
    /**
     * When {@link weather} stops being worth saying, as epoch millis.
     *
     * Beside the reading rather than on it, because `SpokenWeather` is a units conversion and this
     * is a policy: how long an observation stays true is the station's judgement, and
     * `weather.words.ts` is deliberately arithmetic with no settings in it.
     *
     * Present whenever {@link weather} is, and decided ONCE in `WeatherSource` — the same reason the
     * reading itself is fetched once. Two writers computing an expiry from the same `observedAt` is
     * two writers that can disagree about how long one break's own words last.
     *
     * A writer that uses the reading passes it through to {@link WrittenBreak.claimsReadingUntil}.
     */
    weatherFreshUntil?: number;
    /**
     * What the next few hours hold, as sentences already measured from when this break airs.
     *
     * Beside {@link weather} for {@link weatherFreshUntil}'s reason: the reading is a conversion and
     * this is a judgement about which rows are worth a sentence, made once in `WeatherSource` so the
     * floor and the model say the same thing. Only a weather break is given one.
     */
    weatherOutlook?: OutlookNote[];
    /**
     * What happened on the date this break airs on, and how long it is still that date.
     *
     * The day, its entries in the order this station reaches for them, and the window they may be
     * called "today" inside. Absent means there is nothing to read out — no almanac plugin, a source
     * that is down, or a day whose entries have all been on air already — and a writer for the kind
     * must then DECLINE rather than fill the slot.
     *
     * One field where the weather is two, and the difference is real: a reading and its expiry are a
     * measurement and a policy computed from it, while a day and its entries are one answer from one
     * source. The window comes from `almanac.day.ts` and a writer that uses an entry passes it
     * through to {@link WrittenBreak.claimsTime}.
     *
     * Which of the three empty states it was is NOT here, deliberately. `AlmanacSource` says it in
     * the log, on `weather`'s rule: it is the only thing that can tell them apart, and a writer given
     * the reason could only repeat it.
     */
    almanac?: StationAlmanac;
    /**
     * Sourced claims about the music this station plays, for a break whose whole subject is one of them.
     *
     * {@link almanac}'s shape and its rule: in the order the station reaches for them, each with what it
     * is about, and absent when there is nothing to say, in which case a writer for the kind must
     * DECLINE rather than fill the slot. Only a `trivia` break is given any. See `TriviaSource`.
     */
    trivia?: TriviaFact[];
    /**
     * The programme that has just ended and the one starting, for a break marking the change.
     *
     * Present only for the `changeover` kind, and absent for it too when the request carried nothing
     * to resolve. Fixed at the moment the clock changed the station over, which is why it needs no
     * expiry of its own: both shows and both hosts are facts about a moment that has already
     * happened. See `BreakChangeover`.
     */
    changeover?: BreakChangeover;
    /**
     * What this break is ABOUT, when something asked it to be about one thing.
     *
     * A `deadair.topics` row for this break's kind, resolved by the CALLER out of the context the
     * format clock stamped — a news category, or a weather location. The
     * label is the operator's own word for it and is what a writer says out loud; the key is what a
     * log line names.
     *
     * Absent is the ordinary case and means the break covers whatever it finds. A writer that wants
     * to say what this one is about reads it here rather than out of {@link context}, for the reason
     * {@link stories} is separate: the substrate a writer is handed should already be resolved, so
     * that the model binding and the floor cannot resolve it differently.
     */
    subject?: BreakSubject;
    /**
     * What time this break was placed for, as words and as the window they stay true in.
     *
     * Present only for a break a rule on the station clock put down. A writer is free to ignore it
     * — most breaks have nothing to do with the hour — but one that USES it must say so through
     * {@link WrittenBreak.claimsTime}, or the words will outlive their own truth.
     */
    clock?: RoughTime;
    /**
     * How the station would greet somebody at the moment this airs, and how long that stays true.
     *
     * A {@link RoughTime} like {@link clock} and stamped the same way: a writer that USES it must say
     * so through {@link WrittenBreak.claimsTime}, or a "good morning" written at ten to twelve is
     * spoken at five past.
     *
     * Present for any break whose row knows when it will air. Whether a greeting is APPROPRIATE is
     * the writer's own business — a talk break between two records has no business saying good
     * evening — which is why this is offered rather than applied.
     */
    greeting?: RoughTime;
    /**
     * When of the day this break airs, as words a presenter would use.
     *
     * Beside {@link greeting} rather than derived from it, because the two answer different
     * questions and the difference is the whole point: a greeting is something to SAY to somebody
     * and has a deliberate hole in the small hours, whereas this is something to KNOW and covers the
     * whole clock. See {@link dayPart}.
     *
     * Read by the model bindings, which need it because {@link clock} is twelve-hour with no am or
     * pm — correct for a listener who is awake at the time and useless to a model, which will say
     * "tonight" over a breakfast show and be within every rule it was given. The deterministic
     * writers fill `{{clock.daypart}}` from it, and stamp its window when a phrasing says it.
     */
    dayPart?: RoughTime;
    /**
     * Which day of the week this break airs on, where the station is, and the day that stays true for.
     *
     * Offered to the deterministic writers for `{{clock.weekday}}`, and told to the model bindings
     * beside {@link dayPart}. It used to be withheld from models on the belief that a model is short of
     * the half of the day rather than the day, and a model told neither fills the gap from the persona
     * sheet: on Sunday 13 December Satan, whose sheet sees a therapist on Tuesdays, called the afternoon
     * "a Tuesday afternoon". A writer whose script SAYS the day stamps it through
     * {@link WrittenBreak.claimsTime}, so "Friday" written before midnight and re-projected past it is
     * rewritten rather than aired.
     */
    weekday?: RoughTime;
    /**
     * What this day is where the station is, when it is anything: "Halloween", and the day that stays
     * true for. Absent on an ordinary day. See `schedule/occasion.service.ts`.
     *
     * Told to the model bindings, beside {@link weekday}, because knowing it is Christmas is something
     * a presenter cannot work out. A model break told it is held to its window whether or not the script
     * says these words, since "Merry Christmas" does not contain "Christmas Day": see
     * `heldToOccasion`. The floor fills `{{occasion}}` from it and stamps the window when a phrasing says it.
     */
    occasion?: RoughTime;
    /**
     * The festival the show is built around, on a talk break while it is still to come or on at the
     * instant the break is heard. Every word of it is the stored row's. See `break.festival.ts`.
     */
    festival?: BreakFestival;
    /**
     * The mood stage of the stretch this break airs in, off the running order's stages. Absent for a
     * broadcast that leans into none.
     *
     * The STRETCH's mood and never the record's: the draw only leans toward it, so the record either
     * side may not be in it at all, and a writer told otherwise would say so over a record that is
     * not. Read by the model bindings only. The floor never says it, because a phrasing an operator
     * typed has no mood of its own.
     */
    mood?: LyricMood;
    /**
     * The instant this break airs and the station's zone, for the guard rather than for the prompt.
     *
     * Nothing is TOLD this — {@link clock}, {@link greeting} and {@link dayPart} are how the moment
     * reaches a model, and they are words. This is the same moment as a number, which is what lets a
     * script be judged for naming a point in the day rather than a half of one: "midday" is the
     * afternoon at ten past twelve and the afternoon at half past four, so no comparison of dayparts
     * separates them and only the clock can. See `namesWrongTimeOfDay`.
     *
     * Off the same `airs_at` as the three above, in the same place, so a break that was told the time
     * is a break that can be held to it.
     */
    moment?: { at: number; zone: string };
    /**
     * Whether this break is going on air, or is being auditioned by somebody at the desk.
     *
     * Absent means `station`, which is every break the director plants or a request asks for. The
     * only caller that says otherwise is `PersonaRehearsalService`, and it has to: a rehearsal
     * reaches the model down this same path, so without a way to say so it contends for the one
     * model slot on equal terms with a break that is actually about to air — which is exactly what
     * [personas](https://github.com/robert-dean/deadair/discussions/25) §4 said a rehearsal must never do.
     *
     * **It is on the REQUEST rather than read from anywhere**, because a writer is a pure function
     * of what it was told and this is the last thing that could reasonably be inferred: the words
     * are identical either way, so nothing about the script says which one it is. Only the caller
     * knows, and it is the caller that made the promise.
     *
     * Read by the model bindings and ignored by the deterministic ones, which is not an oversight:
     * the floor asks nothing of the model and has no queue to be ordered in.
     */
    priority?: GatePriority;
}

/** What a writer produces. */
export interface WrittenBreak {
    /** The words to say. */
    script: string;
    /** What the console, the logs and `script_history` call it. Never the script. */
    label: string;
    /**
     * The same thing said for a LISTENER, where this writer is willing to have it read out loud.
     *
     * Absent is the default and the safe answer: the mount then carries the station's name, which is
     * what every break carried before this existed, and a kind whose writer has never thought about
     * it is unchanged. Setting one is a promise that these words can be shown to somebody who is not
     * running the station.
     *
     * The distinction is real rather than pedantic. `Weather: Brooklyn` and `Sport news` are lines a
     * listener understands; `Talk break: Straight Tequila Night into My Boo` is this station's
     * paperwork, and it was measured on a hardware player's screen reading exactly like that. Only
     * the writer knows which of the two its own label is, which is why this is declared here and not
     * derived from `kind` by whatever draws the line.
     */
    listenerLabel?: string;
    /**
     * Whether these words NAME the record coming up.
     *
     * A statement about the future, made minutes before it is spoken, out of audio rendered in
     * between. The caller stamps the line it named onto the row so the director can check at
     * hand-over that the order has not moved under it; see `segments.claims_item_id`.
     *
     * Answered by the writer because only the writer knows what it actually said: a template with
     * an optional intro that got dropped promised nothing, and a break that promised nothing must
     * not be thrown away later for a promise it never made.
     */
    claimsNext?: boolean;
    /**
     * Whether these words NAME the record that just played.
     *
     * {@link claimsNext}'s mirror, for a break that back-announces rather than looks ahead. The
     * caller stamps the line it named onto the row so the director can check at hand-over that the
     * record it back-announced is still the one that actually aired there; see
     * `segments.claims_previous_item_id`.
     *
     * Answered by the writer for the same reason `claimsNext` is: only the writer knows what it
     * actually said, and a break that promised nothing must not be dropped later for a promise it
     * never made.
     */
    claimsPrevious?: boolean;
    /**
     * The window these words stay true in, for a writer that said what time it was.
     *
     * The sibling of {@link claimsNext} and answered for the same reason: only the writer knows
     * what it actually said. A phrasing that mentioned no time makes no claim about when it airs,
     * and stamping one anyway would have the director drop a break for a promise it never made.
     *
     * Taken straight from {@link BreakWriteRequest.clock} rather than recomputed, so the words and
     * their expiry cannot drift apart. The director checks it at hand-over; see
     * `segments.claims_time_from`.
     */
    claimsTime?: { from: number; until: number };
    /**
     * When what these words REPORTED stops being true, for a writer that stated a measurement.
     *
     * The third claim, and unlike the two above it this one is not conditional on the wording. A
     * break naming the next record may or may not have named it, and a phrasing may or may not have
     * said the time — but there is no version of a weather break that does not report the weather,
     * since every phrasing carries `{{weather.report}}` outside its optional parts and the model
     * shape's whole job is to state the reading. So a writer handed a reading and using it stamps
     * this, always.
     *
     * Taken straight from {@link BreakWriteRequest.weatherFreshUntil} rather than recomputed, for
     * {@link claimsTime}'s reason: the substrate and its expiry are decided in one place, so the
     * floor and the model binding above it cannot disagree about how long the same reading lasts.
     */
    claimsReadingUntil?: number;
    /**
     * How the whole break is to be read, when the writer chose a reading at all.
     *
     * Answered by a model binding only, and only out of {@link BreakWriteRequest.deliveries}: the
     * floor never sets one, because a phrasing an operator typed has no mood of its own and one
     * chosen for it would be the station deciding something nobody decided. The caller writes it
     * onto the row with the words, and clears it when this is absent.
     */
    delivery?: SpeechDelivery;
    /**
     * Whether these words actually TOLD the story the writer was handed.
     *
     * The fourth thing only the writer can answer, and the reason is {@link claimsNext}'s exactly: a
     * story on a talk break is OFFERED and most breaks will leave it alone, so being in the prompt
     * says nothing about whether a listener heard it. The caller writes the difference into the
     * ledger, where the rotation reads every carry and a story's own progress reads only this.
     *
     * Never asked of the model. See `mentionsStory`, and `weather.figures.ts` for the rule it
     * inherits: a model asked to report what it just did is a check that approves its own work.
     *
     * Absent means no — which is what the deterministic floor always answers, because a phrasing
     * pool has no way to say a story and a break that fell through to one said nothing of it.
     */
    toldStory?: boolean;
}

/**
 * What a writer wants kept about HOW it produced (or failed to produce) some words.
 *
 * For the record only. Nothing here reaches the listener, nothing downstream branches on it, and a
 * writer that has none of it is the ordinary case — the station's own phrasings cost nothing and
 * are their own explanation.
 */
export interface WriteDetail {
    /** Which model said it, for a writer that used one. */
    model?: string;
    /**
     * What happened to this writer's answer, in its own words.
     *
     * The registry writes a reason for every decline, but it can only say WHICH writer declined —
     * it has no way to know that this one refused a script for quoting the persona's own sample
     * line rather than for rambling. So a writer that knows something more specific says it here
     * and the registry prefers it, which is what puts the answer on `script_history.reason` where
     * it can be counted rather than in a log line where it has to be found.
     *
     * Set on a writer that DID produce a script too, and only for something the station did to it:
     * a break cut back to its last whole sentence aired words the model did not write in that order,
     * and an edit nothing records reads afterwards as a model that writes to length. The row already
     * holds what was said, so nothing here repeats it. See `writeTrim`.
     */
    reason?: string;
    /** What the line was rendered FROM, for a writer working from something an operator can edit. */
    source?: string;
    /**
     * Which fault refused this write, beside the sentence that describes it.
     *
     * The sentence is for a person and this is for the registry, which has to decide whether the
     * refusal is one a second ask could fix and cannot do that by matching prose. It also makes
     * "how often, and for what" a group-by rather than a `like`.
     */
    fault?: WriteFault;
    /** The provider's own token counts, when it reported any. */
    usage?: Record<string, number>;
    /**
     * Set when the prompt this writer sent carried the presenter's notebook.
     *
     * The caller knows which notes it handed over ({@link BreakWriteRequest.notebookIds}) and only the
     * writer knows whether its shape let them reach the model, so this is the half the caller cannot
     * work out. Absent on every deterministic writer and on a shape that withholds the notebook, so
     * the rating of a template break or a bulletin is never counted against a note it did not use.
     */
    notebook?: true;
    /** The messages as sent. Only when the operator asked for them to be kept. */
    prompt?: unknown;
    /** The answer before the station tidied it. Only when the operator asked for it to be kept. */
    raw?: string;
    /**
     * The answer the station REFUSED, as the writer was given it, on a write that declined.
     *
     * Kept whatever `llm.captureWrites` says, unlike {@link raw}: that setting is for an evening and
     * carries the whole prompt, while this is one break's worth of words and is the only evidence
     * for the {@link reason} beside it. An audition exists to read declines, and one whose declined
     * text depended on a debugging switch could say "it read a sample line back" and never which.
     */
    refused?: string;
}

export abstract class BreakWriter {
    /** Which `segments.kind` this writes. Several writers may claim one kind; see the registry. */
    abstract readonly kind: string;

    /**
     * Which binding this is, for `segments.writer` and for the record of what was tried.
     *
     * On the writer rather than on what it returns, because a writer that DECLINES has to be
     * nameable too: "the model was slow" and "there was nothing true to say" are the same silence
     * to a listener and completely different problems to an operator. It is also the reason the
     * caller does not name it — once a kind has more than one writer, a script arriving from the
     * registry has been through however many declined before it, and "whichever one the caller
     * assumed" is the answer that goes quietly wrong the day a model stops answering.
     */
    abstract readonly name: string;

    /**
     * Whether a RECORDING of this kind should be drawn in preference to anything written.
     *
     * Absent for almost every writer, which is the planner's ordinary order: write the break, and
     * reach for the shelf only when nothing can. That order is right for a talk break, whose shelf is
     * every break the station ever rendered, and wrong for a kind an operator records on purpose,
     * where writing one anyway would silence every file they dropped in. `JingleWriter` is that kind.
     */
    readonly yieldsToRecordings?: boolean;

    /**
     * Write one break, or answer `undefined` when there is nothing worth saying.
     *
     * Must not throw for an ordinary empty request. A writer that cannot work without a model is
     * free to fail, but the deterministic ones underneath it are the floor the station falls back
     * to, and a floor that throws is not one.
     */
    abstract write(request: BreakWriteRequest): Promise<WrittenBreak | undefined>;

    /**
     * Anything worth keeping about the write that just happened.
     *
     * Read by the registry immediately after {@link write}, and by nothing else ever. It exists
     * because the interesting detail is needed on BOTH branches — a model that produced a script and
     * a model that produced forty seconds of nothing are equally worth the token count and the
     * prompt — and `write` answering `undefined` has nowhere to put it.
     *
     * Optional, and most writers have none. A writer that implements it may assume it is called
     * once, immediately, on the same instance: writers are resolved per job, and the registry does
     * not interleave.
     */
    detailOfLastWrite?(): WriteDetail | undefined;
}

/**
 * Writers for kinds of break nobody knew when the station was built: the ones an operator writes.
 *
 * A {@link BreakWriter} says its kind once, in code, which is right for every kind the station ships
 * and is exactly what an operator-written kind cannot do: it arrives as a row, long after the module
 * list handed the registry its writers. So a claimant answers the question the other way round. It
 * says which kinds it writes at this moment, and hands back a writer for one of them, whose `kind` is
 * that kind like any other writer's.
 *
 * {@link kindsNow} is synchronous because the planner asks `canWrite` on every pass and cannot wait on
 * a read for it, so a claimant answers from memory and keeps that memory current itself. A kind the
 * station already writes is never a claimant's: the registry's own writers for it win, and the claim
 * is ignored rather than ranked beside them, so no row can take over a talk break or a bulletin.
 */
export interface BreakKindClaimant {
    /** The kinds this writes right now. Read on every question the registry is asked, so answer from memory. */
    kindsNow(): readonly string[];
    /** A writer for one of {@link kindsNow}. Its `kind` must be `kind`. */
    writerFor(kind: string): BreakWriter;
}

/** A guest host's regular presenter, by on-air name, and the show they usually present. JSON-safe. */
export interface SittingIn {
    name: string;
    show?: string;
}
