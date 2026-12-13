/**
 * The second ask: which refusals are worth putting back to the model, and what to say to it.
 *
 * ## Why there is a second ask at all, when the tree said there was not
 *
 * `readAnswer` declines rather than re-drafting, and the note on it says why: "the floor underneath
 * speaks in the same character, so the station gets an in-character line at once instead of paying
 * for a second generation to maybe get one". That rests on the floor being an equal substitute, and
 * it stopped being one. Measured on the live station over two days: a quarter of every talk break
 * written went to the floor (videoage 20%, wisecrack 27%, conspiracy 24%), and a persona's floor is
 * six phrasings, so a character whose model keeps being refused starts repeating inside one hour.
 *
 * The other half of that argument was cost, and the numbers are against it there too. A break is
 * written MINUTES before it airs (`break.claims.ts`), the planner pays for the words about fifteen
 * minutes ahead, and a generation on this station takes about five seconds. There is room for one
 * more.
 *
 * ## Only the faults the model can act on, which is the whole of the rule
 *
 * Of 67 refusals in those two days, 39 were mechanical: a rule the model was given and broke, where
 * the fix is to say which one. The rest were about the SUBSTRATE — a break about neither record, a
 * record announced on the wrong side — and those are not retried, deliberately. A model that wrote
 * about neither of the records it was shown has misunderstood what it was handed, and asking again
 * invites it to invent something that fits; the floor is the right answer to that and always was.
 *
 * `ran-long` is mechanical and is also not here, because the trim already answers it: a script past
 * the ceiling is cut to its last whole sentence and aired, so there is nothing to ask for.
 *
 * A year, a figure or a run of lyric the model was not given USED to sit with the substrate faults,
 * and they are not the same kind of mistake. A model that wrote about neither record misread the
 * whole of what it was handed; one that dated a record to 1987 wrote a sound break and added one
 * claim to it, which is `unoffered-weather`'s mistake about a different subject, and that one was
 * always retried. Told which year (`BreakRetry.said`) and asked for the same break without it, the
 * fix is a deletion. The second answer goes through the same checks as the first, so a model that
 * invents another year reaches the floor exactly as it did before, one generation later.
 *
 * **One retry, never two.** The registry passes {@link BreakRetry} on the second ask and refuses to
 * build a third, so a model that fails the same way twice reaches the floor exactly as it does now,
 * one generation later.
 *
 * ## It cannot make the station late, and that is a property rather than a hope
 *
 * The second ask goes through the same `patienceFor(request.airsAt)` as the first, which is the room
 * left before the break is due minus a reserve. A retry with minutes in hand waits like any other
 * generation; a retry with nothing in hand is given zero, the gate turns it down, and the floor
 * writes the break — which is exactly what would have happened without the second ask, one refusal
 * later. Nothing here needs to know how long the first attempt took.
 */

import type { WriteFault } from './break.answer.guard.js';

/**
 * What the second ask carries: what was refused, and why.
 *
 * `refused` is the answer itself, and it is sent back to the model rather than described. A model
 * told "that did not sound like you" and shown nothing rewrites from the prompt and lands in the
 * same place; shown its own sentence, it edits.
 */
export interface BreakRetry {
    fault: WriteFault;
    /** The sentence `writeDecline` produced, which for some faults names the wording that caused it. */
    reason: string;
    /**
     * The wording the check caught, where it names one: the daypart word, the year, the figure, the
     * sky, the two subjects. Shown to the model as its own line, because the nudge names the RULE
     * and the refused answer is a paragraph, and between them a model still has to guess which of
     * its words broke it.
     */
    said?: string;
    /** What the model actually said, where it said anything at all. */
    refused?: string;
}

/**
 * The faults a second ask can fix.
 *
 * Every one is a rule the prompt already stated and the answer already broke, so the nudge is a
 * reminder rather than new information. Nothing here is about what the model was TOLD about the
 * records, which is the line this set is drawn on.
 */
export const RETRYABLE_FAULTS: ReadonlySet<WriteFault> = new Set<WriteFault>([
    'out-of-character',
    'character-trimmed',
    'avoided-wording',
    'mixed-subjects',
    'spent-catchphrase',
    'quoted-sample',
    'retold-verbatim',
    'repeated-itself',
    'wrong-daypart',
    // The same mistake about the day rather than the half of it: a reminder of what day it is mends it.
    'wrong-weekday',
    // A scene the prompt said not to set, which is `wrong-daypart`'s kind of mistake rather than
    // `invented-figure`'s: the model was not wrong about something it was given, it reached for
    // something it was not, and a reminder is what that wants.
    'unoffered-weather',
    // A claim the model reached for rather than one it got wrong about what it was given, on the
    // argument at the top of this file. `quoted-lyric` is the same rule about a different source.
    'invented-year',
    'invented-figure',
    'quoted-lyric',
    // The operator's direction read out, the lyric's mistake about a different text: the break was
    // fine to lean on it, and the fix is to say it in the presenter's own words.
    'read-out-direction',
    // One claim added to a sound break, the year's kind of mistake about a different subject: told
    // which phrase, the fix is a deletion.
    'invented-home',
    // The same kind of mistake about a show: told which sentence, the fix is a deletion.
    'invented-concert',
    // And about the show's festival, on the same terms.
    'invented-festival',
    // A sound break with one phrase the wrong way round. Not the substrate kind of mistake, though it
    // is about the records: the model named the right record on the right side and joined its two
    // halves backwards, so told which words (`BreakRetry.said`) the fix is to turn them round.
    'swapped-credit',
    // One sentence said to the station rather than about it, and told which (`BreakRetry.said`) the
    // fix is to drop it: the rest of the break was fine.
    'station-sign-off',
    // A record reached for out of an earlier break rather than one got wrong: told which, the fix is
    // to name the record it was given, or none.
    'unshown-record',
    'nothing-said',
    // The same empty hand as `nothing-said`, and worth the same second ask: most of what stops short
    // is a model that thought too long, and that varies from one answer to the next.
    'cut-off',
]);

/** Whether a refusal is worth putting back to the model. */
export const worthRetrying = (fault: WriteFault | undefined): boolean => fault !== undefined && RETRYABLE_FAULTS.has(fault);

/**
 * What to say on the second ask, per fault.
 *
 * Each names the rule and asks for the SAME break again, because a model told only what it did
 * wrong writes a different break: the records move, the aside goes, and the second answer is
 * refused for something new. "Say it again, fixing this" is the instruction that keeps the two
 * answers the same shape.
 *
 * They do not restate the sheet. Everything these reference is already in the system prompt, and
 * this file's own measurement is that a word put in front of a model comes back out of it — see the
 * note on `not the worst` in `persona.defaults.ts`, where naming a phrase four times made it half
 * the character's output.
 */
const NUDGES: Record<string, string> = {
    'out-of-character':
        'That did not sound like you. Say the same break again in your own voice, working at least one of your own words into a sentence rather than adding it on the end.',
    'character-trimmed':
        'That was you, but it ran past the length you have, so what would have aired carried none of it. Say the same break again, shorter, with the part that sounds like you at the front.',
    'avoided-wording': 'That used wording you do not use. Say the same break again without it.',
    'mixed-subjects':
        'That brought up more than one of the subjects you only ever take one at a time. Say the same break again about just one of them.',
    'spent-catchphrase': 'That reached for a signature this station has just used. Say the same break again, with a different one or none at all.',
    'quoted-sample':
        'That read one of your own example lines back. Those show the grammar, never the sentence. Say the same break again in words you have not been given.',
    'retold-verbatim':
        'That said again what you said the last time you came back to this. Coming back to it only works if it has moved. Say the same break again, taking it somewhere it has not been.',
    'repeated-itself':
        'That said again, word for word, something you said on air a few breaks ago, and a listener heard it the first time. Say the same break again in words you have not used today.',
    'wrong-daypart':
        'That named the wrong part of the day. Say the same break again, fitting the time you were told, or saying nothing about the time at all.',
    'wrong-weekday':
        'That called today a different day of the week. Say the same break again, calling today only the day you were told, or not saying what day it is at all.',
    'unoffered-weather':
        'That described the weather, and you have not been told what it is doing outside. Say the same break again without saying anything about the weather.',
    'invented-year':
        'That stated a year you were not given, and a listener cannot tell it from one the station knows. Say the same break again without the year.',
    'invented-figure':
        'That gave a figure you were not given, and it sounds exactly like one somebody measured. Say the same break again using only the figures you were told, or none.',
    'quoted-lyric': 'That quoted the words of a record, which the station never says on air. Say the same break again in your own words.',
    'read-out-direction':
        'That read out the note the station gave you for tonight, which was meant for you and not for the listener. Say the same break again, touching on it only in your own words, or not at all.',
    'invented-home':
        'That called somewhere here that is not where the station is. Say the same break again without it: the only place that is here is the one you were told, and if you were told none, do not say where you are.',
    'invented-concert':
        'That announced a show or a date you were not given. Say the same break again without it, or with only the venue and date you were told.',
    'invented-festival':
        'That gave the festival a date you were not given, or put somebody on its bill who is not on it. Say the same break again with only the dates and the acts you were told, or without the festival.',
    'swapped-credit':
        'That said a record the wrong way round, naming the artist as the song. Say the same break again with the title first and the artist after it: the title "by" the artist.',
    'station-sign-off':
        'That said a line to the station by name, as though the station were listening. Say the same break again without that line. Name the station only as the station you are on, or not at all.',
    'unshown-record':
        'That named a record you were not given, one from an earlier break. Say the same break again, naming only the record you were told is coming up, or no record at all.',
    'nothing-said': 'That answered with nothing the station could read aloud. Write the break.',
    'cut-off': 'That ran out of room before it finished. Write the break again, straight away and shorter.',
};

/**
 * The second ask as one user turn, or nothing where the fault has no nudge.
 *
 * The refused answer is quoted back under a label rather than pasted bare, so a model that reads it
 * as the next thing to continue has something to disagree with instead. The caught wording comes
 * before it, short and on its own line, so the correction is read before the paragraph it corrects.
 */
export function retryNudge(retry: BreakRetry): string | undefined {
    const nudge = NUDGES[retry.fault];
    if (nudge === undefined) return undefined;

    const said = retry.said?.trim() ?? '';
    const caught = said.length === 0 ? nudge : `${nudge}\n\nThe words that caused it: "${said}"`;

    // Not for a lyric: the refused answer IS the quotation, and putting it back in front of the
    // model is the surest way to have it said again. Asked without it, the model writes the break
    // fresh from the prompt, which for this fault is the fix rather than the risk.
    const refused = retry.fault === 'quoted-lyric' ? '' : (retry.refused?.trim() ?? '');
    return refused.length === 0 ? caught : `${caught}\n\nWhat you said, which the station refused:\n"${refused}"`;
}
