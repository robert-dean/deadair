/**
 * What the station asks a model for when it is making a production, and what it will accept back.
 *
 * Two prompts, and the split between them is the whole design. The OUTLINE decides content and shape
 * once; each BEAT is then written on its own, knowing what it owes and nothing about the future.
 *
 * ## A beat is never shown the beats after it
 *
 * The obvious design hands each beat the whole outline and lets it work out where it is. This does
 * not, for two reasons that both cost something real. Context: on a host whose window spilling VRAM
 * drops it to a couple of tokens a second, sending the whole programme with every beat is the
 * difference between a production and an evening. And drift: the moment one beat is re-drafted,
 * every later beat has been told something that is no longer true.
 *
 * So a beat gets a MAP — the beat list as titles, with its own marked and the ones behind it marked
 * written — plus the verbatim tail of the beat before it, plus what it was told to plant and land.
 * That is enough to be part of a shape, and it is a fixed cost per beat rather than a growing one.
 *
 * ## The hand-off is verbatim, and that is what makes it sound continuous
 *
 * Not a summary of the previous beat: its actual last words. A model handed "the previous beat
 * discussed the price of the machine" writes an introduction to a topic; one handed the sentence that
 * ended the last beat carries on from it. This is v1's `tailTurns`, and with one voice it is
 * continuity where with a cast it is a hand-off — the same mechanism either way, which is why the
 * shape does not change when the cast grows.
 *
 * ## Timing is stated and never asked for
 *
 * Every beat is told about how many words it has, because that number is arithmetic
 * (`production.plan.ts`) and a model asked to decide it produces one beat per item — which is how
 * one story in a ten-minute show came to be asked for 1300 spoken words.
 */

import { padOffer, type PadUseNote } from '#modules/render/pad.cues.js';
import type { LlmMessage, SpeechCue } from '@deadair/plugin-sdk';
import type { Persona } from '#modules/personas/persona.js';
import { latitudeOf, personaLines, sheetFor } from '#modules/personas/persona.sheet.js';
import type { PersonaNotesForPrompt } from '#modules/personas/persona.note.js';
import type { PersonaStoryForPrompt } from '#modules/personas/persona.story.js';
import { isVisitor, type CallSubject, type CastMember, type ShowRecord } from './production.cast.js';
import type { OutlineBeat, ProductionOutline } from './production.js';
import { languageName, languageRule } from '#modules/shared/language.name.js';
import { homeRule } from '#modules/shared/station.home.js';
import { directionNote } from '#modules/director/talk.direction.words.js';

/** How many words of the previous beat are handed over as the run-in. */
export const TAIL_WORDS = 40;

/**
 * The sentence a programme with notes is grounded by, said the way `recordsLine` says it for the
 * records a phone-in is about and for the same reason: the notes are what the station was told, and
 * a programme that went beyond them would be the model's memory going out on the radio as fact.
 */
export const NOTES_ARE_EVERYTHING =
    'These notes are everything the station knows about this. Say nothing else about it as fact: no names, dates, places, figures or ' +
    'quotes the notes do not give. What anybody thinks of it is theirs to say.';

/** How the outline is asked to use the notes: every one somewhere, by index, and no beat that needs a fact they lack. */
export const NOTES_FOR_THE_OUTLINE =
    'Give every beat the notes it covers in "itemIndexes", and use every note somewhere. Plan no beat that needs a fact the notes do not give.';

/** What a beat of a grounded programme that covers no notes is told instead. */
export const NOTES_ELSEWHERE =
    "This beat covers none of the programme's notes, so state no facts in it: introduce, connect, react or reflect. " +
    'Everything the station knows is in the beats that carry the notes.';

/**
 * What every beat is told about the records around it, which is that there are none it knows.
 *
 * A production is written minutes before anybody knows where it airs: the director places it once it
 * is ready, so the record before it and the record after it are not facts at writing time, and no
 * beat is handed either. Nothing said so, and a persona sheet written for breaks says the opposite:
 * Garth's tells him to "name the record and who made it" and to air-drum along to it. Measured on
 * the live station on 2026-10-20: three of his four turns in one banter announced "Blue Monday by
 * New Order" as "this next song", a record nothing on the station had mentioned, between two others.
 * So the rule names the swap and the sheet's request both, for the reason `groundingRules` names
 * its specifics: a model told only to be careful reaches for the thing its character asked for.
 *
 * Both directions are spelled out in the words a presenter uses, because "back-announce" is trade
 * jargon and a model that does not recognise "that was X" as one will write it: the next record is
 * the one Garth invented, and the last one is the same invention pointed the other way.
 */
export const NO_RECORD_PLAYING =
    '- Nothing plays under this, and you have not been told what played before it or what comes after it. ' +
    'Do not introduce a record ("here\'s", "this next song"), back-announce one ("that was", "you just heard", "that\'s been"), ' +
    'or react to one as if it were playing.';

/** What a speaker with a sheet is told about the sheet's own record rules, beside {@link NO_RECORD_PLAYING}. */
export const SHEET_RECORDS_ARE_FOR_BREAKS =
    'Where your character description asks you to name the record or react to the one playing, that is for the breaks between records, and this is not one.';

/** What the outline pass is working from. */
export interface OutlineRequest {
    kind: string;
    /**
     * What the programme is called on air. Absent when nobody named it: `titleFor`'s label is for the
     * console's list, and handed over as the programme's name it was read out as the host's opening
     * line ("So it's Callin, Thu 24 Sept, 17:26"). See `spokenTitle`.
     */
    title?: string;
    /** What the operator asked for, in their own words. */
    brief?: string;
    /** What the programme is about, for one with no brief. See `callSubjectOf`. */
    subject?: CallSubject;
    /** How many beats the arithmetic decided on. The model fills them; it does not choose how many. */
    beats: number;
    /** About how many words each beat gets, for the model's sense of pace. */
    wordsPerBeat: number;
    /**
     * The production's notes, in order: everything it may state as fact. Indexes into this are what a
     * beat names, and handing them over replaces the "no source material" block, since a production
     * with notes has some.
     */
    items?: readonly string[];
    station?: string;
    /**
     * What half of the day this will go out in, as the words a presenter would use.
     *
     * The outline gets it so that it does not PLAN a night-time programme for the afternoon — a
     * throughline about winding down at the end of a long day is a beat brief every beat then
     * obeys, and no rule in the beat prompt can undo one.
     */
    dayPart?: string;
    /**
     * Who is on the programme and which of them has each beat, already decided.
     *
     * Stated rather than asked for, exactly as the beat count is. The outline's job is to plan
     * CONTENT that fits the person who has to say it — a caller's beat is something a listener would
     * ring in about, and the host's is a question or an answer to one — and it cannot do that
     * without being told. What it must not do is choose, which is why there is no `lead` in the
     * shape it answers with any more.
     */
    speakers?: readonly { ordinal: number; who: CastMember }[];
    /**
     * Whether this station is broadcast-clean.
     *
     * Read off `speaksClean(advisoryPolicy(...))` at every call site, exactly as every break writer
     * already does. Absent from a production before this existed, which is how a crude persona sheet
     * ended up reined in on breaks and free on a phone-in it presented.
     */
    cleanLanguage?: boolean;
    /** The station's language when it is not English. See `PromptSettings.language` in `break.prompt.ts`. */
    language?: string;
}

/** What one beat is written from. */
export interface BeatRequest {
    kind: string;
    /** What the programme is called on air, or absent when nobody named it. See {@link OutlineRequest.title}. */
    title?: string;
    brief?: string;
    /** What the programme is about, for one with no brief. Every turn is told, as every turn is told the brief. */
    subject?: CallSubject;
    /** Where this beat comes, from 0. */
    ordinal: number;
    /** About how many spoken words it should be. */
    words: number;
    /** The whole outline, for the map. A beat sees titles, never the text of what is coming. */
    outline?: ProductionOutline;
    /** This beat's own assignment out of that outline. */
    beat?: OutlineBeat;
    /** The last few words of the beat before, verbatim. Absent for the first beat. */
    runIn?: string;
    /** The notes this beat covers, already resolved from its indexes. */
    items?: readonly string[];
    /**
     * Whether the production was given notes at all. A beat of a grounded programme that covers none
     * of them (an opening, a link, a close) is told to state no facts, rather than left to the general
     * rules, which would let it reach for the very specifics the notes were there to supply.
     */
    grounded?: boolean;
    /** The speaker's own sheet, which is whoever this turn belongs to rather than whoever presents. */
    persona?: Persona;
    /**
     * Who is speaking this turn.
     *
     * Absent for a production with no cast, which is every one the station made before callers: the
     * presenter says all of it and none of the conversation rules below are sent.
     */
    speaker?: CastMember;
    /** Who said the run-in, when it was somebody else. What turns a continuation into an answer. */
    previousSpeaker?: CastMember;
    /**
     * What this speaker has on their mind for this programme, off `CastMember.preoccupation`.
     *
     * Carried on the request rather than read off {@link BeatRequest.speaker} here, so the one guard
     * that withholds character material from a bulletin stays in the one place that already holds it
     * (`PLAIN_KINDS`). The same subject reaches every beat this character writes, which is the whole
     * point of it being decided when the cast was.
     */
    preoccupation?: string;
    /**
     * What half of the day this will go out in, as the words a presenter would use.
     *
     * Every beat gets it rather than only the first, because a beat is written in its own model call
     * and knows nothing the prompt does not tell it. Measured before this existed: a call-in written
     * at five to one in the afternoon said "tonight" six times in seven turns.
     *
     * The daypart and NOT the hour. `roughTime`'s windows are seven or eight minutes wide, and a
     * production takes minutes to write and more to render, so an hour phrasing would be stale
     * before anybody heard it. A daypart's window is hours.
     */
    dayPart?: string;
    /**
     * This is the first the listener has heard of this speaker.
     *
     * A caller's first turn is where they are put on air, which is NOT the programme's opening beat
     * — they arrive in the middle of it. It is the one place in a production where a greeting is
     * right, because it is what somebody who has just been put through actually says.
     */
    firstTurn?: boolean;
    /**
     * This is the last thing anybody says before the programme hands back.
     *
     * The sibling of {@link firstTurn} and a fact about the BEAT rather than about the speaker,
     * because a programme has one ending however many people were on it. `speakerOrder` already
     * guarantees the host has this turn — that is what the odd turn count is for — so this is the
     * one place a sign-off belongs.
     *
     * Without it the last turn fell through to the ordinary middle-of-the-programme rule, which
     * says carry on from where the last beat left off. Measured live: a seven-turn phone-in whose
     * host closed the SHOW and never took the caller off the line, on every run.
     */
    lastTurn?: boolean;
    /**
     * Somebody else is on this programme, for the host turns that have to acknowledge it.
     *
     * Not the same question as {@link previousSpeaker}, which is who spoke LAST — the opening beat
     * has nobody before it and is exactly the turn that needs to know a caller is holding. Without
     * it the host opened with a plain music-hype monologue and the caller simply appeared in turn
     * two, unintroduced and unnamed, which is what a phone-in sounds like when nobody put anybody
     * on air.
     *
     * Absent for a monologue, and deliberately absent on a CALLER's own turns: what a caller needs
     * to know about the other person is that they are presenting, which `previousSpeaker` already
     * says.
     */
    guest?: CastMember;
    /**
     * The presenters beside the lead on a banter, in cast order. Absent on every other programme,
     * which keeps their prompts byte-identical to the ones built before co-hosts existed.
     */
    coHosts?: readonly CastMember[];
    station?: string;
    /** What was wrong with the previous attempt, for the one re-draft a beat gets. */
    correction?: string;
    /**
     * The things this speaker can do that are not words, out of what the engine performs.
     *
     * Resolved by the caller from the render side, exactly as `break.prompt.ts` resolves its own:
     * one answer per turn, so the rule the model is shown and the strip its answer goes through
     * cannot disagree about what was on offer. Empty asks for nothing, which is the state of every
     * station whose engine only reads words.
     */
    reactions?: readonly SpeechCue[];
    /**
     * The soundboard this speaker can reach for, by name, or absent for one who cannot.
     *
     * Absent for a CALLER always, and that is a fact about the fiction rather than a limitation. The
     * board is the station's, in the studio, in front of the presenter; somebody on a telephone is
     * somewhere else. A sound on their turn would mean either that they keep a soundboard at home —
     * a specific comedic premise rather than a default — or that the station played it over the
     * call, which is the HOST's action happening inside a beat the host does not own. There is no
     * row for that, so there is no offer.
     *
     * Also absent once the programme has spent its ceiling, which is how the budget is kept: a beat
     * is written in its own model call and cannot see what the other beats did, so telling it "one
     * of two remaining" would be a number it has no way to honour. Withdrawing the offer is the
     * enforcement. See `MAX_PRODUCTION_PADS`.
     */
    pads?: readonly string[];
    /**
     * Where each of those pads may land and when to reach for it, for the ones not at the default.
     * Said beside the name, as the talk break says it; a beat that puts one elsewhere has it dropped
     * when the hits are resolved, and airs as words.
     */
    padUse?: Readonly<Record<string, PadUseNote>>;
    /**
     * What this character has accumulated: what it has settled into, and what it has said before.
     *
     * The same two halves the break prompt carries and in the same two turns — a trait beside the
     * sheet, because it is who this person IS, and a saying beside the show's memory, because it is
     * what they DID. Resolved and RESTED by the caller, so a turn nobody airs does not spend the
     * next one's lines.
     */
    notebook?: PersonaNotesForPrompt;
    /**
     * One thing that happened to this character, offered rather than requested.
     *
     * A caller's own past, which is the whole reason a phone-in with a roster is worth more than one
     * with a random name each time. Fenced exactly as the break prompt fences one: it happened to
     * YOU, and it is never a fact about a record.
     */
    story?: PersonaStoryForPrompt;
    /**
     * Signature phrases this production has already used, so this beat does not use them again.
     *
     * **The half of the sheet a beat could never see, and the single worst thing measured on the
     * first live run**: "I said what I said" appeared in 23 of 24 beats, and the presenter's
     * background in 6. The cause is structural rather than a bad model — the persona sheet goes into
     * EVERY beat's system turn, catchphrases and all, and each beat dutifully used one because
     * nothing told it the last twenty had.
     *
     * It is the same mechanism `break.prompt.ts` already runs between breaks, applied inside one
     * programme, and it works the same way: name what is spent and invite a new one, because a model
     * told only what it may not say reaches for the nearest other thing the sheet gave it.
     *
     * Spent by the speaker's last hour outside the programme too (`SPENT_ACROSS_MS`), because a banter
     * is commissioned every thirty minutes and each one used to start with nothing spent.
     */
    spent?: readonly string[];
    /** Whether this station is broadcast-clean. See {@link OutlineRequest.cleanLanguage}. */
    cleanLanguage?: boolean;
    /**
     * The operator's talk direction, when one holds at the slot this programme airs in. A BANTER
     * only: the job sets it for a cast of presenters with no visitor, and the prompt renders it only
     * there too, so a phone-in or a guest never hears it whatever the caller sends. A lean, worded by
     * `directionNote` as the break prompt words it, and checked by `directionFaults`.
     */
    direction?: string;
    /** The station's language when it is not English. See `PromptSettings.language` in `break.prompt.ts`. */
    language?: string;
    /**
     * Where the station broadcasts from, or absent when none is set. See `PromptSettings.location` in
     * `break.prompt.ts`: the same answer to "where is here", and the same rule when there is none.
     */
    location?: string;
}

/**
 * Ask for the shape of a production.
 *
 * The beat COUNT is stated rather than requested, which is the load-bearing half. Everything else
 * here is content: what each beat is about, what it plants, and what it lands.
 *
 * ## The presenter is deliberately NOT here
 *
 * The outline decides what the programme is about; the beats decide who is saying it. That split is
 * the same one the personas design already draws when it says a character's `music` line is the only
 * part that reaches what the station PLAYS — what a presenter sounds like has nothing to do with
 * what the programme is about.
 *
 * It is also measured. Handed the sheet, the outline pass planned the presenter's tics as structure:
 * it came back with runners of "recurring self-humorous firing anecdotes" and "the 'Oh wow, Yikes!'
 * dramatic lead-in before each explanation", and a beat whose payoff was "I keep this joke running
 * until I say 'I said what I said' later". That is the catchphrase repetition of the previous run
 * promoted from an accident to a plan — and it would have fought the spent-phrase rule in every beat
 * below, because one of them was telling the model to repeat itself and the other was telling it not
 * to.
 */
export function outlinePrompt(request: OutlineRequest): LlmMessage[] {
    const system = [
        `You plan a ${request.kind} for a radio station. You decide what it is about; you do not decide how long it is.`,
        '',
        'Rules:',
        `- Plan exactly ${request.beats} beats. Not more, not fewer. Each one runs about ${request.wordsPerBeat} spoken words.`,
        '- A beat is a single movement of the programme: one idea, developed. It is not a heading and not a bullet point.',
        '- Give the whole thing a throughline: the one thing it is really about.',
        // Setup and payoff are what make this a programme rather than a sequence, and they are the
        // only way a beat can know about a beat it will never see.
        '- Where it helps, plant something in one beat for a later one to land. Say what is planted and which beat lands it.',
        // Named narrowly on purpose. Asked for "threads", a model offers the presenter's verbal tics —
        // a catchphrase to repeat, a stock exclamation before every explanation — which is a plan to
        // be repetitive rather than a plan for a programme.
        '- Runners are threads of SUBJECT that come back through the programme: an idea, a question, a running argument. Two or three at most. They are never a phrase to repeat, a catchphrase, or a way of speaking.',
        '- Do not write any of the script. This is a plan.',
        // A beat is told the same thing (`NO_RECORD_PLAYING`), and a plan with a turn that cues the
        // next record would be a beat brief that rule then has to fight.
        '- Nothing plays under this programme and nobody knows what comes before or after it, so plan no beat that introduces a record or says what just played.',
        ...(dialogueRules(request.speakers) ?? []),
        // The break prompt's own sentence, word for word: two prompts stating the same station
        // policy in different words is how the two drift.
        ...(request.cleanLanguage
            ? ['- This station is broadcast-clean. No profanity or crude language, and do not quote an explicit lyric or title word for word.']
            : []),
        // The plan is never read out, so it is not held to the language rule the beats are. What it
        // needs is to be a programme for that audience, which is a different thing from being in it.
        ...(request.language === undefined ? [] : [`- The programme goes out in ${languageName(request.language)}. Plan it for that audience.`]),
        '',
        'Answer with JSON only, in this shape:',
        '{"throughline": "...", "runners": ["..."], "beats": [{"title": "...", "angle": "...", "itemIndexes": [0], "setup": "...", "payoff": "..."}]}',
        'Every field except "title" is optional. Use "itemIndexes" only for items you were actually given.',
        // Said in as many words, because a model handed a cast and a JSON shape will add a field to
        // the shape to hold it. Who speaks is already decided and a beat that named somebody else
        // would be drafted as one character and spoken in another's voice.
        ...(request.speakers === undefined || request.speakers.length === 0 ? [] : ['Do not add a field for who speaks. That is already decided.']),
    ].join('\n');

    const user = [
        ...(request.title === undefined ? [] : [`The programme is called "${request.title}".`]),
        ...(request.brief === undefined ? [] : ['', `What was asked for: ${request.brief}`]),
        ...(request.brief !== undefined || request.subject === undefined
            ? []
            : ['', `Nobody asked for anything in particular. ${subjectLine(request.subject)} Plan every beat around that.`]),
        ...(request.station === undefined ? [] : ['', `It goes out on ${request.station}.`]),
        ...(request.dayPart === undefined ? [] : ['', `It goes out ${request.dayPart}, so do not plan it around any other part of the day.`]),
        ...speakerLines(request.speakers),
        ...(request.items === undefined || request.items.length === 0
            ? request.brief === undefined && (request.subject?.records?.length ?? 0) > 0
                ? // The records ARE the source material, and the subject passage carries their own
                  // grounding sentence. See `recordsLine`.
                  []
                : [
                      '',
                      'You have been given no source material, so the content is yours to invent.',
                      // The break prompt's own "unknown" sentence, word for word: a production with
                      // nothing behind it is exactly the no-material case that block already covers, and
                      // a second, differently-worded rule here is how the two drift apart.
                      'The station knows nothing about any record, release, credit, session or chart placing you might mention. ' +
                          'Say nothing else about it as fact — no dates, no labels, no pressings or catalogue numbers, no studios, no sessions, ' +
                          'no chart placings, no connection to any other record. What you think of it is yours to say. What happened to it is not, ' +
                          'unless you were told.',
                  ]
            : [
                  '',
                  'The notes, by index:',
                  ...request.items.map((item, index) => `${index}. ${item}`),
                  '',
                  NOTES_FOR_THE_OUTLINE,
                  NOTES_ARE_EVERYTHING,
              ]),
    ]
        .join('\n')
        // Every block after the title opens with its own blank line, and an untitled programme has
        // no title for the first of them to follow.
        .trimStart();

    return [
        { role: 'system', content: system },
        { role: 'user', content: user },
    ];
}

/**
 * Ask for one beat.
 *
 * The user turn is this beat's moment; the system turn is the standing job, which is the same split
 * `break.prompt.ts` uses and for the same reason.
 */
export function beatPrompt(request: BeatRequest): LlmMessage[] {
    const opening = request.ordinal === 0;
    // Anybody but the presenter: a caller on the line or a guest in the studio. Most of what follows
    // is about that, and `inStudio` is the one thing that differs, which is where they are.
    const caller = isVisitor(request.speaker);
    const inStudio = request.speaker?.role === 'guest';
    // A banter: the lead and the co-hosts trading lines, every one of them a presenter.
    const coHosting = request.speaker?.role === 'cohost';
    const banter = (request.coHosts?.length ?? 0) > 0;
    // A caller's FIRST turn is the one where they are put on air, which is not the same question as
    // the programme's first beat: they arrive in the middle of it and they do greet, because that is
    // what somebody who has just been put through actually says.
    const answering = request.previousSpeaker !== undefined && request.previousSpeaker.role !== request.speaker?.role;
    const arriving = caller && answering && request.firstTurn === true;
    // Whose programme this is, for the two turns that have to acknowledge somebody else being on it.
    // Absent for a monologue, which is what keeps its prompt byte-identical to the one built before
    // callers existed.
    const guest = caller ? undefined : request.guest;
    // The host seeing a caller off, which is the one turn where the conversation rules below are
    // wrong: told to leave the caller something to come back on, the last turn of every live call
    // asked another question and left them on the line.
    const closing = guest !== undefined && request.lastTurn === true;

    const system = [
        coHosting
            ? `You co-present a ${request.kind} on a radio station, and you are on the air now. You write your next turn in the conversation, and it is read aloud exactly as you write it.`
            : inStudio
              ? `You are a guest who has dropped by the studio of a radio station, sitting with the presenter, and you are on the air now. You write your next turn in the conversation, and it is read aloud exactly as you write it.`
              : caller
                ? `You are a listener who has phoned in to a ${request.kind} on a radio station, and you are on the air now. You write your next turn on the call, and it is read aloud exactly as you write it.`
                : `You write one beat of a ${request.kind} for a radio station. It is read aloud exactly as you write it.`,
        '',
        ...(request.persona === undefined
            ? []
            : [
                  // The speaker's own preoccupation, decided at cast time and the same on every beat
                  // this character writes, which is the point of it being on the cast rather than
                  // chosen here. See `CastMember.preoccupation`. Rendered wherever the caller sends
                  // one: the kinds that may not have one are refused at that end, where the guard
                  // that already withholds a notebook from a bulletin lives.
                  // Only what describes the character where its sheet is in another language. See `sheetFor`.
                  ...personaLines(
                      sheetFor(request.persona, request.language),
                      request.preoccupation === undefined ? {} : { preoccupation: request.preoccupation },
                  ),
                  '',
                  // The single most important line in this prompt, and it took a live 24-beat run to
                  // find. A persona sheet is written in units of BREAKS — "about once a break",
                  // "roughly every twenty minutes" — because that is what a station normally asks it
                  // for. A beat is not a break: it is one movement of a programme with twenty-odd of
                  // them. Read per beat, "once a break" becomes twenty-four times, which is exactly
                  // what happened — the presenter's catchphrase appeared in 23 of 24 beats and their
                  // own history in 6.
                  ...traitLines(request.notebook),
                  'One more thing about the character above. What follows is ONE programme, not one break: you are already part way through it and you will be speaking for a while yet. ' +
                      'Where that description rations something — a signature phrase, an admission about yourself, a piece of your own history — the ration is for the WHOLE programme rather than for this beat. ' +
                      'Assume the other beats have used most of it already.',
                  '',
              ]),
        'Rules:',
        `- Write about ${request.words} spoken words. This one number is not yours to change.`,
        '- Continuous spoken prose. No headings, no bullet points, no stage directions, no speaker labels, no markdown.',
        // The failure this catches is a production that sounds like several short programmes played
        // back to back, and it is the single most common thing a beat gets wrong.
        ...(banter
            ? banterRule({
                  opening,
                  coHosting,
                  firstTurn: request.firstTurn === true && answering,
                  lastTurn: request.lastTurn === true,
                  coHosts: request.coHosts ?? [],
              })
            : openingRule({ opening, caller, inStudio, arriving, lastTurn: request.lastTurn === true, guest })),
        // The other half of the repetition problem. Spent catchphrases are handled per beat in the
        // user turn; this covers the BACKGROUND, which is not a phrase and so cannot be detected as
        // one — a presenter who has been fired from three stations mentioned it in six of
        // twenty-four beats, because the sheet offers it every time and only the first beat has any
        // reason to use it.
        ...(opening || arriving
            ? []
            : [
                  '- You have already introduced yourself. Do not say your own name, your history or your credentials again; this audience has been listening for a while.',
              ]),
        ...(closing
            ? ['- Answer what was just said to you in a sentence, then wind the call up. Do not ask them anything: nobody comes back after this.']
            : answering
              ? // The failure a conversation has that a monologue cannot: two people taking turns to
                // read out prepared statements. What makes it a call is that each turn is about the
                // last one.
                [
                    '- Answer what was just said to you before you say anything else. Make one point, and leave the other person something to come back on.',
                ]
              : // Nothing for the host putting a caller on, whose turn is told to hand over and stop:
                // "develop one thing" straight after that is the host keeping the floor.
                opening && guest !== undefined
                ? []
                : ['- Make the beat about one thing and develop it. Covering less, properly, beats covering more.']),
        // The general version of this rule ("do not invent names, dates, figures") was in place for
        // the first live runs and did not hold: one came back with a lab in the wrong city, a decade
        // that had not happened yet, a part count off the assembly line and a spec that does not
        // exist. A model reaches for a specific because a specific sounds like knowledge, so the
        // rule has to name the swap and give it somewhere to go instead.
        ...groundingRules(request, caller, answering),
        ...recordRules(request),
        ...reactionRules(request.reactions, request.speaker?.role ?? 'host'),
        // Beside the reactions, because they are the same KIND of instruction — the only two things
        // a beat may carry that are not words — and a model reading them together reads one idea.
        ...padRules(request.pads, request.padUse),
        // Stated as a fact about the moment rather than as words to use, which is exactly how
        // `break.prompt.ts` states it and for the same reason: this is context, and whoever is
        // speaking says it in whatever words they have for it. The negative half is spelled out
        // because the negative half is what it is guarding.
        ...(request.dayPart === undefined
            ? []
            : [
                  `- It is ${request.dayPart} where your listener is. Everything you say has to fit that: do not call it any other part of the day, ` +
                      'and do not reach for the hour, the light or the weather to set a scene you have not been told about.',
              ]),
        // The break prompt's own sentence, word for word, and for its own reason: a station that has
        // said it is broadcast-clean is not talked out of that by whoever is presenting.
        ...(request.cleanLanguage
            ? ['- This station is broadcast-clean. No profanity or crude language, and do not quote an explicit lyric or title word for word.']
            : []),
        // Where "here" is, in the break prompt's own sentence, for everybody who is AT the station: the
        // presenters and a guest in the studio. Not for a caller, who rang in from somewhere else and
        // whose "here" is their own kitchen; that is fiction about a caller, not the station's dateline.
        ...(caller && !inStudio ? [] : [`- ${homeRule(request.location)}`]),
        '- Do not end by summarising what you just said.',
        // Last, for the reason `break.prompt.ts` puts it last: it is the instruction every other one
        // is subject to, and the end of the system turn is where a model weighs most.
        ...(request.language === undefined ? [] : ['', languageRule(request.language)]),
    ].join('\n');

    const parts: string[] = request.title === undefined ? [] : [`The programme is called "${request.title}".`];
    // Who the other person is, which the host in particular cannot do without: putting somebody on
    // air means saying their name, and a presenter who was never told it says "our caller" for a
    // whole programme.
    if (request.previousSpeaker !== undefined && answering) {
        parts.push(
            coHosting || request.previousSpeaker.role === 'cohost'
                ? `${nameOf(request.previousSpeaker)} is presenting this with you, in the studio. Use their name.`
                : caller
                  ? `You are talking to ${nameOf(request.previousSpeaker)}, who is presenting.`
                  : request.previousSpeaker.role === 'guest'
                    ? `${nameOf(request.previousSpeaker)} is here in the studio with you. Use their name.`
                    : `${nameOf(request.previousSpeaker)} is on the line. Use their name.`,
        );
    }
    if (request.brief !== undefined) parts.push(`What was asked for: ${request.brief}`);
    if (request.brief === undefined && request.subject !== undefined) parts.push(subjectLine(request.subject));
    if (request.outline?.throughline !== undefined) parts.push(`What it is really about: ${request.outline.throughline}`);

    // The map: every beat as a title, with this one marked. Titles only — a beat that could read the
    // text of the beats after it would be writing against a plan that changes under it.
    if (request.outline !== undefined && request.outline.beats.length > 0) {
        parts.push(
            ['The whole programme, beat by beat:', ...request.outline.beats.map((beat, index) => mapLine(beat, index, request.ordinal))].join('\n'),
        );
    }

    if (request.outline !== undefined && request.outline.runners.length > 0) {
        parts.push(['Threads that run through the programme, if one fits here:', ...request.outline.runners.map(runner => `- ${runner}`)].join('\n'));
    }

    if (request.beat !== undefined) {
        const brief = beatBrief(request.beat);
        if (brief.length > 0) parts.push(brief.join('\n'));
    }

    if (request.items !== undefined && request.items.length > 0) {
        parts.push(['What this beat covers:', ...request.items.map(item => `- ${item}`), NOTES_ARE_EVERYTHING].join('\n'));
    } else if (request.grounded === true) {
        parts.push(NOTES_ELSEWHERE);
    }

    // What this character has said on this station before tonight, which is the half of a memory
    // that outlives one programme. Offered rather than requested, in the words the break prompt uses
    // and for the reason measured there: handed a list, a model gets through the list.
    const said = (request.notebook?.said ?? []).filter(note => note.trim().length > 0);
    if (said.length > 0) {
        parts.push(
            [
                'Things you have said on this station before, which a regular listener may remember:',
                ...said.map(note => `- ${note}`),
                'These are yours to build on, not a list to get through. Pick one up only if this moment gives you a reason to. You do not have to mention any of them.',
            ].join('\n'),
        );
    }

    if (request.story !== undefined) parts.push(storyLines(request.story));

    // The operator's direction, for presenters trading lines and nobody else: a caller or a guest is
    // somebody from outside the studio, and a note the station gave its presenters is not theirs.
    const direction = request.direction?.trim() ?? '';
    if (banter && !caller && direction.length > 0) parts.push(directionNote(direction));

    // Verbatim, and last before the instruction, so it is the freshest thing in the model's context
    // when it starts writing. A summary here produces an introduction; the actual words produce a
    // continuation.
    if (request.runIn !== undefined && request.runIn.trim().length > 0) {
        parts.push(
            [
                // The same words either way, and a different thing to do with them. Between two
                // beats of one voice the run-in is a POSITION to carry on from; across a change of
                // speaker it is something that was said TO you, which is the whole difference
                // between a programme continuing and a conversation happening.
                answering ? `${nameOf(request.previousSpeaker)} has just said this to you:` : 'The programme has just said this:',
                `"...${request.runIn.trim()}"`,
                // Measured: without this, beats opened by reciting the run-in word for word before
                // saying anything of their own. Handed a quotation, a model treats it as something
                // to pick up and read rather than as a position to start from.
                answering
                    ? 'Those words have already been said out loud. Do NOT repeat them, quote them back, or rephrase them. Answer them.'
                    : 'Those words have already been spoken. Do NOT repeat them, quote them, or rephrase them. Start the next sentence after them.',
            ].join('\n'),
        );
    }

    // Named, and a new one invited rather than only forbidden. Told only what it may not say, a
    // model reaches for the nearest other thing the sheet gave it — which is the failure one rule
    // over, and is exactly how the same block in `break.prompt.ts` is worded.
    if (request.spent !== undefined && request.spent.length > 0) {
        parts.push(
            `You have already said ${request.spent.map(phrase => `"${phrase}"`).join(' and ')} recently, in this programme or just before it. ` +
                `Do not use ${request.spent.length === 1 ? 'it' : 'any of them'} again. Say it a different way, or make up a new line of your own.`,
        );
    }

    parts.push(`Write beat ${request.ordinal + 1}${request.beat === undefined ? '' : `, "${request.beat.title}"`}, in about ${request.words} words.`);
    // Again at the very end, where a model weighs most, because the outline's angle for this beat is
    // usually one more thing to ask and the system turn's rule lost to it on every live call.
    if (closing) parts.push(`This is where the call ends: thank ${nameOf(guest)}, say goodbye to them, and hand back to the music.`);

    if (request.correction !== undefined) parts.push(request.correction);

    return [
        { role: 'system', content: system },
        { role: 'user', content: parts.join('\n\n') },
    ];
}

/**
 * The run-in handed to the next beat: the last words of this one, verbatim.
 *
 * Taken from the END rather than the start, and whole words rather than characters, so the next beat
 * is never handed half a word to continue from.
 */
export function runInFrom(script: string, words = TAIL_WORDS): string {
    const all = script.trim().split(/\s+/).filter(Boolean);
    return all.slice(Math.max(0, all.length - words)).join(' ');
}

/**
 * The one thing a speaker can do that is not words, or nothing at all when they cannot.
 *
 * Nothing rather than a rule saying "you may not cough", which would spend a line telling a model
 * about a facility it was never given — the same bargain the break prompt keeps. What differs here
 * is only the invitation: a presenter's cue is a reaction and a caller's is what makes a phone call
 * sound like one, so the sentence asking for it says so.
 */
function reactionRules(reactions: readonly SpeechCue[] | undefined, role: CastMember['role']): string[] {
    if (reactions === undefined || reactions.length === 0) return [];

    const written = reactions.map(cue => `[${cue}]`).join(', ');
    return [
        `- You can do one thing that is not words: ${written}. Write it in square brackets exactly like that, at the point it happens, and it is performed rather than read out. ` +
            (role === 'caller'
                ? 'At most one in a turn, and only where you would actually have done it. You are on a telephone, not in a studio.'
                : role === 'guest'
                  ? 'At most one in a turn, and only where you would actually have done it. You are a guest, not the entertainment.'
                  : 'At most one in a turn, and only where you would actually have done it. A presenter who laughs at everything is not funny.'),
    ];
}

/**
 * The soundboard rule, or nothing at all when this speaker has no board to reach for.
 *
 * `break.prompt.ts`'s own rule with one sentence removed and one added. Removed: "most breaks want
 * none", which is advice about a forty-word link and is wrong about a programme, where the offer is
 * withdrawn by the JOB once the ceiling is spent rather than left to the model's restraint. Added:
 * that the sound is the studio's, because a beat is one voice in a conversation and the thing that
 * makes a drop land is somebody in a room hitting a button.
 *
 * There is no `caller` parameter, unlike {@link reactionRules} beside it, and that is the point: a
 * caller is never given one, so this is never called with anything to say to them. The decision is
 * made where the board is resolved rather than re-litigated here.
 */
function padRules(pads: readonly string[] | undefined, padUse?: Readonly<Record<string, PadUseNote>>): string[] {
    if (pads === undefined || pads.length === 0) return [];

    const written = pads.map(name => padOffer(name, padUse?.[name.toLowerCase()])).join(', ');
    const noted = pads.some(name => padUse?.[name.toLowerCase()] !== undefined);
    return [
        `- There is a soundboard in front of you: ${written}. Write one exactly like that, on its own, at the moment you hit it, and the sound is ` +
            'PLAYED — do not describe it or say its name as words. At most one in this turn, and only where you would actually have reached for it.' +
            (noted ? ' Where a sound has a note in brackets, keep to it: a sound put anywhere else is not played.' : ''),
    ];
}

/**
 * What this speaker may state as true, which is the one rule a caller does not share with the host.
 *
 * ## The station stands behind its presenter and not behind its callers
 *
 * The grounding block underneath every beat exists because a production goes out as FACT: nobody
 * listening can check it and nothing later can take it back. That is exactly right for the station's
 * own voice, and it is the wrong rule for somebody who rang in — a phone-in is somebody's opinion,
 * aired because it is somebody's opinion, and a caller who may only say what they can prove is a
 * caller with no reason to have rung.
 *
 * So a caller whose sheet carries a `latitude` gets a licence instead. It is narrow and says so: it
 * covers what THEY think, and it does not cover a real person, a real event, or anything a listener
 * would take as the station reporting something.
 *
 * ## The other half is on the host, and it is what makes the licence safe
 *
 * A claim nobody answers is a claim the station made. So a host turn that follows a caller is told
 * to move it along rather than confirm it — which is a rule about the HOST's own words and needs no
 * enforcement anywhere else.
 *
 * A caller with no latitude gets the ordinary rules, unchanged. The rung is what asks for the
 * licence; a sheet that never asked for one is a person on the phone who talks like everybody else.
 */
function groundingRules(request: BeatRequest, caller: boolean, answering: boolean): string[] {
    const licensed = caller && latitudeOf(request.persona) !== undefined;

    if (licensed) {
        return [
            `- You may say what you THINK. Your opinions, your theory, what you reckon: that is what you ${request.speaker?.role === 'guest' ? 'came in to talk about' : 'rang up with'} and the station is not claiming any of it is true.`,
            '- It stays yours. Say "I reckon", "I read somewhere", "you ask me" — never state it as something everybody knows.',
            "- Never say a real, named person did something. Never describe a real event as though you were reporting it. Never put words in anybody's mouth.",
            '- Where a detail would make it sound like news rather than like you, leave the detail out.',
        ];
    }

    return [
        '- Where you are not certain of a detail, say the general thing instead of inventing a specific one. "A factory in Japan" is better than the wrong city; "not many" is better than a number you made up. A vague sentence that is true is worth more than a precise one that is not.',
        "- Never invent a place, a date, a price, a quantity, a chart position, a technical specification, or words in somebody's mouth. If a sentence only works with one of those in it, write a different sentence.",
        ...(answering && !caller && (isVisitor(request.previousSpeaker) || request.guest !== undefined)
            ? // The host's half of the licence above. A claim nobody answers is a claim the station
              // made, and the presenter is the only person on the programme who can say so.
              [
                  `- ${(request.guest ?? request.previousSpeaker)?.role === 'guest' ? 'Your guest' : 'Your caller'} may say things you cannot check. Do not confirm one, do not repeat it as fact, and do not argue it down either. Take it as theirs — "that's you, that is", "well, there you go" — and move the programme on.`,
              ]
            : []),
        '- This goes out on the radio as fact. Nobody listening can check it, and nothing later can take it back.',
    ];
}

/**
 * What a beat may say about records: that none is playing, and which ones it may name at all.
 *
 * A programme handed records (a countdown host's call), notes or a brief may name what it was
 * handed, since those are the subject; one handed none, which is every banter, may name none, since
 * any record it names is one the model chose. See {@link NO_RECORD_PLAYING}.
 */
function recordRules(request: BeatRequest): string[] {
    const handed = request.brief !== undefined || (request.items?.length ?? 0) > 0 || (request.subject?.records?.length ?? 0) > 0;

    return [
        NO_RECORD_PLAYING +
            (handed ? ' Name no record, song or artist you were not given here.' : ' Name no record, song or artist at all.') +
            (request.persona === undefined ? '' : ` ${SHEET_RECORDS_ARE_FOR_BREAKS}`),
    ];
}

/**
 * Where this speaker is in the programme, which is not the same question as where the BEAT is.
 *
 * A caller arriving is in the middle of a programme and at the start of their own part in it, and
 * those two facts want opposite instructions. Getting it wrong in either direction is audible: a
 * caller told not to greet anybody is put on air and starts mid-sentence, and one told to open the
 * programme introduces the show they just rang.
 *
 * ## A conversation needs an opening and an ending, and had neither
 *
 * The first version of this knew about three positions — arriving, opening, middle — which is the
 * whole of a monologue and two thirds of a phone-in. What it left out was the two turns where the
 * host has to acknowledge that somebody else is there. The opening beat was told to set the
 * programme up, said nothing about anybody being on the line, and produced a plain music-hype
 * monologue with the caller simply appearing in turn two; the last beat matched no case at all and
 * fell through to "carry on from where the last beat left off", so the host closed the SHOW and
 * left the caller on the line. Both were true of every phone-in the station made.
 */
/**
 * Where a presenter is in a banter, which has no visitor to put on or see off: the lead opens by
 * bringing the co-hosts in by name, a co-host's first turn answers being brought in without welcoming
 * anybody to a show that has already been opened, and the lead closes it and hands back to the music.
 */
function banterRule(where: {
    opening: boolean;
    coHosting: boolean;
    firstTurn: boolean;
    lastTurn: boolean;
    coHosts: readonly CastMember[];
}): string[] {
    const names = listOf(where.coHosts.map(nameOf));

    if (where.opening) {
        return [
            `- This is the OPENING beat. You are presenting with ${names}. Say hello and bring them in by name, the way presenters on a shared show do.`,
            '- Then hand over to them, and stop. Do not read out the date, the time or the name of the programme.',
            // A banter is never the start of the SHOW: the changeover opens it, and the first banter
            // airs after it. "The opening beat" read as the top of the show, so every one of the four
            // banters on 2026-10-21 opened with the chant Wayne's sheet keeps for exactly that moment.
            '- The show itself has been on the air for a while: this is a chat partway through it, not the start of it. ' +
                'Anything your character description keeps for the very start of the show is not for this.',
        ];
    }

    if (where.coHosting && where.firstTurn) {
        return [
            '- You have just been brought in by name. Answer in a few words and get into it. Do not welcome the listener: the show has already been opened.',
        ];
    }

    if (where.lastTurn && !where.coHosting) {
        return ['- This is the LAST beat. Wrap the chat up in a sentence or two and hand back to the music. Do not summarise what was said.'];
    }

    return ['- This is the MIDDLE of the programme. Do not greet anybody or introduce anything. Carry on from what was just said.'];
}

/** Names as a sentence lists them: "A", "A and B", "A, B and C". */
const listOf = (names: readonly string[]): string =>
    names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

function openingRule(where: {
    opening: boolean;
    caller: boolean;
    inStudio?: boolean;
    arriving: boolean;
    lastTurn: boolean;
    guest?: CastMember;
}): string[] {
    if (where.arriving && where.inStudio === true) {
        // The studio guest's version: brought on by the presenter in the room, so "thanks for having
        // me" is theirs to say, and welcoming the listener to the show is not.
        return [
            '- The presenter has just welcomed you on air. You are in the studio with them, as their guest.',
            '- Say hello in a few words, the way a guest does, then get to what you came in to talk about. Do not welcome the listener to the show: it is not yours.',
        ];
    }

    if (where.arriving) {
        return [
            // "Thanks for calling" is the PRESENTER's line and a model reaches for it anyway, because
            // it is the most common sentence in the room. Measured on the first live call-in, where
            // the caller opened with it. Saying which way round the call went is what stops it.
            '- You have just been put on air. YOU rang THEM: you have been holding on the line and the presenter has just picked you up.',
            '- Say hello in a few words, the way somebody who has been holding actually does, then get straight to what you rang about. Do not thank them for calling you.',
        ];
    }

    if (where.opening) {
        // Named, because the alternative is what happened: a host who was never told who was waiting
        // says "our caller" or, worse, nothing at all, and somebody the listener has not been
        // introduced to starts talking.
        //
        // Told to "set the programme up" first, the host spent its twenty-odd words on the title and
        // the time and put the caller on in three: "Dale, hit us up". A phone-in's set-up IS the
        // caller, so the turn is the introduction and nothing else.
        if (where.guest?.role === 'guest') {
            return [
                `- This is the OPENING beat, and ${nameOf(where.guest)} has dropped by the studio and is sitting with you.`,
                `- Introduce them: tell the listener who has come in and welcome them on the way a presenter does ("joining me in the studio is ${nameOf(where.guest)}").`,
                '- Then invite them to say what brings them in, and stop. Do not answer it yourself, and do not read out the date, the time or the name of the programme.',
            ];
        }

        if (where.guest !== undefined) {
            return [
                `- This is the OPENING beat, and ${nameOf(where.guest)} is holding on the line waiting to come on.`,
                `- Introduce the call: tell the listener you have somebody on the line, say who it is, and put ${nameOf(where.guest)} on air the way a presenter does ("${nameOf(where.guest)}, you're on the air").`,
                '- Then invite them to say what they rang about, and stop. Do not answer it yourself, and do not read out the date, the time or the name of the programme.',
            ];
        }

        return ['- This is the OPENING beat. Set the programme up and get into it.'];
    }

    // The ending. Ahead of the middle case rather than inside it, because a last turn is in the
    // middle of the programme by every other measure and would match that rule first.
    if (where.lastTurn && !where.caller) {
        return where.guest === undefined
            ? ['- This is the LAST beat. Bring the programme to an end and hand back to the music. Do not summarise what you covered.']
            : [
                  where.guest.role === 'guest'
                      ? `- This is the LAST beat, and it is where the visit ENDS. Thank ${nameOf(where.guest)} for dropping by, say goodbye so the listener hears them go, and hand back to the music.`
                      : `- This is the LAST beat, and it is where the call ENDS. Thank ${nameOf(where.guest)}, say goodbye to them so the listener hears them go, and hand back to the music.`,
                  '- Keep it short. A sign-off is a few sentences, not a summary of what was said.',
              ];
    }

    return [
        where.caller
            ? `- You are already ${where.inStudio === true ? 'in the conversation' : 'on the call'}. Do not say hello again and do not say who you are again. Carry on from what was just said to you.`
            : '- This beat is in the MIDDLE of the programme. Do not greet anybody, do not introduce the programme, and do not re-state what it is about. Carry on from where the last beat left off.',
    ];
}

/**
 * The extra rules a conversation needs, or nothing at all for one voice.
 *
 * Nothing rather than a paragraph explaining that there is nobody on the phone, which is the same
 * bargain every prompt in this tree keeps: a model is told about the facility it has, and a
 * monologue's outline prompt stays byte-identical to the one built before callers existed.
 */
function dialogueRules(speakers: OutlineRequest['speakers']): string[] | undefined {
    if (speakers === undefined || speakers.length === 0) return undefined;

    if (speakers.some(({ who }) => who.role === 'cohost')) {
        return [
            '- This is a conversation between presenters, not a talk. Each beat is one TURN by the person named against it below.',
            '- They are peers trading lines on their own show: reacting, disagreeing, building on each other. Nobody interviews anybody.',
            "- The lead's FIRST beat brings the others in by name and hands over. The lead's LAST beat wraps it up and hands back to the music. Plan nothing new for it.",
            '- Plan the turns so each one has something to react to. A turn that could have been said first is a turn nobody is listening to.',
        ];
    }

    if (speakers.some(({ who }) => who.role === 'guest')) {
        return [
            '- This is a conversation, not a talk. Each beat is one TURN by the person named against it below.',
            "- The guest has dropped by the studio. A guest's turn is what they came in to talk about: their own work, their own experience, their own opinion.",
            "- The host's turns are the ones that welcome them, ask them something, and answer what they said.",
            "- The host's FIRST beat welcomes the guest on air and nothing more. The host's LAST beat is where the visit ends: they thank the guest and say goodbye. Plan nothing new for it.",
            '- Plan the turns so each one has something to react to. A turn that could have been said first is a turn nobody is listening to.',
        ];
    }

    return [
        '- This is a conversation, not a talk. Each beat is one TURN by the person named against it below.',
        "- A caller's turn is what somebody who rang the station would actually say: their own experience, their own opinion, their own question.",
        "- The host's turns are the ones that introduce them, ask them something, and answer what they said.",
        // Stated here as well as on the two turns, because a beat is handed this plan's angle for it
        // and an angle of one more question beat the beat prompt's sign-off on every live call.
        "- The host's FIRST beat puts the caller on air and nothing more. The host's LAST beat is where the call ends: they thank the caller and say goodbye. Plan nothing new for it.",
        '- Plan the turns so each one has something to react to. A turn that could have been said first is a turn nobody is listening to.',
    ];
}

/** Who has which beat, as the user turn states it. */
function speakerLines(speakers: OutlineRequest['speakers']): string[] {
    if (speakers === undefined || speakers.length === 0) return [];

    return ['', 'Who speaks each beat, which is already decided:', ...speakers.map(({ ordinal, who }) => `${ordinal + 1}. ${describe(who)}`)];
}

/** One cast member as the prompt names them: what they are, and what they are called. */
function describe(who: CastMember): string {
    const role =
        who.role === 'caller'
            ? 'a listener who has phoned in'
            : who.role === 'guest'
              ? 'a guest in the studio'
              : who.role === 'cohost'
                ? 'co-presenting'
                : 'the presenter';
    return who.name === undefined ? role : `${who.name}, ${role}`;
}

/**
 * Who this character has become, in the system turn beside the sheet.
 *
 * `break.prompt.ts`' own block, in its own register: named as things the character HAS DONE rather
 * than as instructions, because the sheet above it is already a list of rules and a second
 * imperative list competes with the first.
 */
function traitLines(notes: PersonaNotesForPrompt | undefined): string[] {
    const traits = (notes?.trait ?? []).map(trait => trait.trim()).filter(trait => trait.length > 0);
    if (traits.length === 0) return [];

    return [`Things you have settled into on this station: ${traits.join(' ')}`, ''];
}

/**
 * One thing that happened to this character, as the user turn offers it.
 *
 * The break prompt's fence, kept word for word where it matters: it happened to YOU, it is not a
 * fact about a record, and it is never something the station knows. A caller's anecdote is fiction
 * about somebody the station stands behind none of, which makes the fence more load-bearing here
 * rather than less.
 */
function storyLines(story: PersonaStoryForPrompt): string {
    const lines = [
        'Something that happened to you, which you could bring up if this moment gives you a reason to:',
        story.story,
        ...(story.details.length === 0 ? [] : ['You also remember:', ...story.details.map(detail => `- ${detail}`)]),
    ];

    if (story.timesTold > 0) {
        lines.push(
            'You have told this on air before, so a regular listener may know it. Tell it the way somebody tells a story twice: shorter, ' +
                'or from a different end of it, or for the one detail that is new.',
        );
    }

    lines.push(
        'You do not have to mention it. If you do, it happened to YOU — it is not a fact about any record, so do not attach it to one, ' +
            'do not present it as something the station knows, and never let it become a claim about anybody real.',
    );

    return lines.join('\n');
}

/** What to call somebody in a prompt: their on-air name, or what they are. */
const nameOf = (who: CastMember | undefined): string =>
    who?.name ??
    (who?.role === 'caller' ? 'Your caller' : who?.role === 'guest' ? 'Your guest' : who?.role === 'cohost' ? 'Your co-host' : 'The presenter');

/** One line of the beat map: what it is, and whether it is done, current, or still to come. */
function mapLine(beat: OutlineBeat, index: number, current: number): string {
    const marker = index === current ? '>>' : '  ';
    const when = index < current ? ' (already written)' : index === current ? ' (WRITE THIS ONE)' : '';
    return `${marker} ${index + 1}. ${beat.title}${when}`;
}

/** What this beat owes: its angle, and any setup or payoff the outline gave it. */
export function beatBrief(beat: OutlineBeat): string[] {
    const lines: string[] = [];
    if (beat.angle !== undefined) lines.push(`The angle for this beat: ${beat.angle}`);
    if (beat.payoff !== undefined) lines.push(`Land this callback to something set up earlier: ${beat.payoff}`);
    // "Drop it in naturally" is doing real work: told to plant something, a model announces that it
    // is planting something.
    if (beat.setup !== undefined) lines.push(`Plant this here for a later beat to pay off, without underlining it: ${beat.setup}`);
    return lines;
}

/**
 * What the call is about, as one passage both prompts share, so the outline and the turns cannot
 * describe it differently.
 *
 * The host's subject comes first and is the programme's; the caller's is framed as their way INTO
 * it, because two subjects stated side by side are a call where each person talks about their own
 * thing and nobody answers the other. A banter has no caller, and its subject names none: told why
 * "the caller" rang, the outline planned every banter around one.
 */
function subjectLine(subject: CallSubject): string {
    if (subject.records !== undefined && subject.records.length > 0) return recordsLine(subject, subject.records);
    // How the other person came to be on it, which is the only word that differs for a studio guest.
    const came = subject.visit === true ? 'dropped by' : 'rang';
    const what = subject.visit === true ? 'the visit' : 'the call';
    if (subject.show === undefined) return `The programme is about why ${subject.caller} ${came}: ${subject.about}.`;

    const show = `This is ${subject.host}'s show, and the programme is about what ${subject.host} keeps coming back to: ${subject.show}.`;
    // Nobody rang and nobody dropped by. Said as a call, every banter was planned around a caller.
    if (subject.banter === true) return `${show} It is what the presenters talk about from start to finish.`;
    if (subject.about === undefined) {
        return `${show} That is why ${subject.visit === true ? 'the guest' : 'the caller'} ${came}, and it is what ${what} is about from start to finish.`;
    }

    return (
        `${show} That is why ${subject.caller} ${came}, and it is what ${what} is about from start to finish. ` +
        `${subject.caller} comes at it through their own thing, which is ${subject.about}. That is their angle on the subject, not a change of subject.`
    );
}

/**
 * {@link subjectLine} for a host whose show is the records: the call is about what it just played.
 *
 * The notes under each record are the whole of what anybody on the call may state about it, and the
 * sentence saying so is the outline's own "unknown" rule, which this replaces there: a call handed
 * records and then told the station knows nothing about any record is two rules that disagree.
 * The host's preoccupation stays, as something they may bring to the records rather than a second
 * subject. Worded as their own thing rather than as what they think about records, because a banter
 * hands records to any host, and "what Wayne keeps coming back to about records is the car that will
 * not start" is a link the outline then has to force.
 */
function recordsLine(subject: CallSubject, records: readonly ShowRecord[]): string {
    const host = subject.host ?? 'the host';
    const caller = subject.caller ?? 'the caller';

    return [
        `This is ${host}'s show, and the programme is about the records it has just played, newest first:`,
        ...records.flatMap(record => [`- "${record.title}" by ${record.artist}`, ...(record.facts ?? []).map(fact => `    - ${fact}`)]),
        (subject.banter === true
            ? 'Those records are what the presenters talk about from start to finish.'
            : `${caller} rang about one of those records, and it is what the call is about from start to finish.`) +
            (subject.about === undefined
                ? ''
                : ` ${caller} comes at it through their own thing, which is ${subject.about}. That is their angle on the record, not a change of subject.`) +
            (subject.show === undefined ? '' : ` ${host}'s own thing at the moment is ${subject.show}, which they may bring to the records.`),
        'The notes under a record are everything the station knows about it. Say nothing else about any of them as fact: no dates, no labels, ' +
            'no sessions, no chart placings, no connection to any other record. What anybody thinks of a record is theirs to say.',
    ].join('\n');
}
