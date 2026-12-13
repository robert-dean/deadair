import { Injectable } from 'injectkit';
import { AppConfig } from '@maroonedsoftware/appconfig';
import { Logger } from '@maroonedsoftware/logger';
import { stationPromptSettings } from './prompt.settings.js';
import { LlmService } from '#modules/llm/llm.service.js';
import type { BreakPromptShape } from './break.prompt.js';
import { timeClaimFor } from './clock.words.js';
import { BreakWriter, type BreakWriteRequest, type WriteDetail, type WrittenBreak } from './break.writer.js';
import { writeWithModel } from './model.break.write.js';
import { MODEL_WRITER } from './model.talk.break.writer.js';
import { unshownGuard } from './unshown.records.js';
import { NEWS_KIND } from './news.break.writer.js';

/**
 * A model reading the headlines, with the station's own bulletin underneath it.
 *
 * Registered ahead of `NewsBreakWriter` rather than instead of it, for the reason every model
 * binding here is: a plugin that is down, a host answering at two tokens a second, an answer that
 * broke character — all of it falls through the registry to a bulletin that reads the headlines
 * correctly. **A slow model costs a better-read bulletin, never a silent slot.**
 *
 * How it is bounded is `ModelTalkBreakWriter`'s, imported rather than restated so the two cannot
 * drift, and it shares `llm.breakWriter` with the other two bindings for the same reason they share
 * it: an operator turning the model on is saying the station may use one to talk.
 *
 * ## What is its own is the risk
 *
 * Every other break a model writes is about music, where the worst failure is an awkward sentence.
 * This one states things as fact to somebody who cannot check them, so it is the one kind where the
 * floor underneath is not merely a safety net but arguably the better product — reading a published
 * headline is a thing that cannot be wrong. The model earns its place by making three headlines
 * sound like a bulletin rather than a list, and everything in {@link NEWS_SHAPE} and in the stories
 * rule in `break.prompt.ts` exists to stop it earning it by inventing.
 *
 * It declines outright when there is nothing to report, exactly as the floor does. Asking a model
 * to fill a bulletin slot with no stories in it is asking for a fabricated bulletin, and it would
 * get one.
 */

/**
 * How long a bulletin may run, in words.
 *
 * Raised from 120 when the stories arrived, and from 170 after that. 120 was three stories'
 * HEADLINES plus the words around them, and it was the right size for exactly as long as a headline
 * was all a writer had; a bulletin now has the article under each one and is asked for a sentence of
 * what happened, which is three sentences this did not previously have room for. 170 turned out to
 * still be inside that ask rather than outside it: the first bulletin this station ever captured came
 * back at 203 words, correctly reported, and lost the slot for being eleven words a story too
 * generous.
 *
 * Raising a ceiling is otherwise the wrong move here and the persona work argues it at length — a
 * ceiling permits, it does not ask, and 2 of 137 captured breaks ever reached one. The difference is
 * that this ceiling was measurably in the way of something the prompt now explicitly asks for, which
 * is the one condition under which raising one is not just permitting slop. So it is set clear of the
 * ask rather than just above the last answer, because a bulletin refused for one story running long
 * is the same failure again a fortnight later. What bounds a bulletin's length is the prompt asking
 * for a sentence a story, and this is only the backstop under it.
 *
 * Past it, `readAnswer` cuts at the last whole sentence that fits, which for a bulletin means the
 * last complete STORY rather than a hard stop in the middle of one — and a bulletin that reported two
 * stories and did not hand back is worth more than the floor's, which reports headlines only. What
 * still loses the slot is a single sentence longer than this, which cannot be cut anywhere.
 */
export const NEWS_MAX_WORDS = 300;

/**
 * What the model is told a bulletin IS.
 *
 * `showsPrevious: false` for `WELCOME_SHAPE`'s reason, sharpened: a model shown the record that has
 * just finished will open the news by back-announcing it, which is a presenter who has not decided
 * what this break is. The record COMING UP is deliberately still shown, because handing back to the
 * music is the one piece of continuity a bulletin owes the hour.
 */
export const NEWS_SHAPE: BreakPromptShape = {
    job: 'You read a short news bulletin. It is read aloud exactly as you write it.',
    showsPrevious: false,
    // The record coming up is still shown, and its NOTES are not. A bulletin needs the title and the
    // artist to hand back to the music in a line, and a note there is pure risk in the one kind of
    // break where being wrong is worst. Both of the false discography claims this station has put on
    // air arrived exactly that way; see `BreakPromptShape.showsFacts`.
    showsFacts: false,
    // The same call one source further out, and for the same reason: a model reporting the news and
    // handed a list of the character's own past sayings will read one out, and it is worse than a
    // discography note because nothing about it is even trying to be true today. The sheet still
    // goes, so this still sounds like the station's presenter; what is withheld is the accumulation.
    showsNotebook: false,
    // The character as a lean: no signatures offered, its words allowed rather than required, and
    // no closing reminder to speak "every sentence" in it. The prompt half of `dialect: 'optional'`
    // below, which the guard had applied alone. See `BreakPromptShape.voice`.
    voice: 'lean',
    opening: (request, settings) =>
        // What it is ABOUT, when a band asked for one. Said in the opening rather than as a rule
        // because it changes what the bulletin IS rather than constraining how it is written — and
        // it is only a description: the stories below have already been cut to the category, so a
        // model that ignored this sentence would still be reading the right ones.
        (request.subject === undefined ? 'This is the news.' : `This is the ${request.subject.label} news, so say so as you introduce it.`) +
        // A repeat, when every fresh story had been read and the operator chose to fill the slot.
        // Said in the opening for the subject's reason: it changes what the bulletin IS. Without it
        // a model reads three-hour-old headlines as though they had just come in.
        (request.recap === true
            ? " You have read these stories on air earlier today, so present them as a round-up of the day's headlines, not as news just in."
            : '') +
        // Who is reading it, said in the introduction the way a newsreader does ("This is Walter,
        // here's the news"). The role sentence already gives the name, and knowing it was never the
        // same as saying it: bulletins went out anonymous. Only when there IS a name, because a
        // model asked to introduce itself with none will make one up.
        (settings.dj?.trim() ? ' Say who you are, by name, as you introduce it.' : '') +
        ' Introduce it in a sentence, report the stories below in the order they are given, and then hand back to the music. ' +
        'You are an anchor reading a bulletin, not a page of headlines being read out: tell each story in your own spoken sentences, ' +
        'from the text you are given and nowhere else. ' +
        'You are reporting, not commenting: no jokes about the stories, no opinions, and nothing about how they make anyone feel.',
    // Three rules a bulletin owes and a talk break does not, all of them measured failures rather
    // than tidiness.
    //
    // The first is padding, and it comes from a story whose text is thin: told to give each story a
    // sentence of what happened and handed two lines about a soap box derby, a model reaches for
    // something it knows instead. "Gravity is an inescapable force. It's why Earth has its
    // atmosphere and orbits the sun" went out as news, twice, along with "Gravity can bring us to
    // our knees" and "gravity powers the cars and also keeps Earth alive". Every one of those is
    // true, none of them is news, and all three are the model filling a hole rather than leaving it.
    //
    // The second is where a bulletin STOPS. One captured bulletin reported its three stories
    // correctly and then wrote twelve more sentences of atmosphere — "the needle slides into
    // rhythm", "feel the echo of a pattern within the hiss" — at 214 words against a ceiling of 300.
    // The ceiling is a backstop and was never going to catch it. Nothing had said the bulletin ends.
    //
    // The third is the one this shape used to ASK for. Told that each story gets "its headline and a
    // sentence of what happened", a model does exactly that, and 42 of the 104 bulletins this
    // station has aired read a headline and then said it again: "Man convicted in murder-for-hire
    // killing of Microsoft manager on Florida road. A man was convicted in the murder-for-hire
    // killing of a Microsoft manager on a Florida road." A listener hears the story twice and learns
    // it once. The fix is in the opening above — an anchor rather than a page being read out — and
    // this is the half of it that has to be said as a prohibition, because the restatement is what
    // the model reaches for whenever the headline is already a whole sentence.
    rules: [
        'Never explain a word from a story. If a story mentions gravity, a court or a currency, your listener knows what those are — ' +
            'reaching for a definition is filling a gap the story left, and a gap in the news is better left open.',
        'Never read a headline out and then say the same thing again in your own words. A headline is written to be seen, not heard: ' +
            'it drops the words a person would say and packs the story into a line. Find out what happened from it, say that once, and move on.',
        // The one exception is the reader's own sign-off, which the sheet carries and this rule used to
        // forbid by omission: a newsreader whose quirk is "closes with 'And that's the way it is'" was
        // told in the same prompt that the handover was the last thing it said, and the rule won. A
        // sign-off is one fixed line that closes the bulletin, not the twelve sentences of atmosphere
        // above, so it is allowed by name and bounded to a line.
        //
        // "Hand back to the music" and not "to the record coming up". The rules are the same for every
        // bulletin, and a bulletin with a segment rather than a record behind it is shown no record and
        // told not to name one: asking it here for "the record coming up" made it find one, and the only
        // records left in its prompt were in the earlier breaks it was shown. When there is a record
        // coming up, the prompt shows it under that heading, which is all the naming it needs.
        'Stop when the stories stop. After the last story you may give your own sign-off, if your character has one, in one short line; ' +
            'then hand back to the music, in one line, and you are done. ' +
            'Nothing else: no remarks about the night, no scene-setting, nothing about the sound of the station.',
    ],
};

@Injectable()
export class ModelNewsBreakWriter extends BreakWriter {
    readonly kind = NEWS_KIND;
    readonly name = MODEL_WRITER;

    private lastDetail?: WriteDetail;

    constructor(
        private readonly llm: LlmService,
        private readonly config: AppConfig,
        private readonly logger: Logger,
    ) {
        super();
    }

    detailOfLastWrite(): WriteDetail | undefined {
        return this.lastDetail;
    }

    async write(request: BreakWriteRequest): Promise<WrittenBreak | undefined> {
        this.lastDetail = undefined;

        // Before the model is asked anything. Nothing to report is the floor's branch as well, and
        // both of them decline: a bulletin is the one break where having no substrate is a reason
        // to say nothing rather than a reason to say something general.
        if ((request.stories?.length ?? 0) === 0) return undefined;

        const outcome = await writeWithModel(
            { llm: this.llm, config: this.config, logger: this.logger },
            {
                request,
                // `NEWS_SHAPE` offers no latitude, so `maxWordsFor` reads this ceiling back exactly.
                settings: {
                    ...stationPromptSettings(this.config, request),
                    maxWords: NEWS_MAX_WORDS,
                    ...(request.persona === undefined ? {} : { persona: request.persona }),
                },
                shape: NEWS_SHAPE,
                // The prompt tells the model who it is (`persona` above, into `breakPrompt`) — a bulletin
                // is free to sound like this station's presenter — and the guard holds it to three
                // quarters of that. **The character is a LEAN here and not a requirement**, which is
                // `dialect: 'optional'` and is the whole of what makes this kind different.
                //
                // The measurement it rests on: every News break under `wisecrack` this station wrote fell
                // through to the deterministic floor as `out-of-character`, because "no jokes, no
                // opinions" in `NEWS_SHAPE.opening` and "sound like nobody else" in the check are not
                // simultaneously satisfiable. A talk break earns its persona by being about nothing but
                // voice; a bulletin earns its keep by being correct.
                //
                // What this kind used to do about that was omit `persona` from the guard ENTIRELY, and
                // that was broader than the measurement. `characterFault` is four checks and only ONE of
                // them asks for anything: the other three forbid echoing a sample line, using wording the
                // sheet bans, and reusing a signature the station just spent, none of which is in tension
                // with reporting neutrally. Dropping all four re-permitted the exact failure
                // `persona.sheet.ts` was built for and names at the top — `I said what I said` closing a
                // talk break, a welcome AND a news bulletin. So the prohibitions are back and only the
                // dialect is excused, which cannot cost a bulletin: all three are things a script must
                // not DO, and the floor underneath is the operator's own news phrasings, which chain no
                // persona templates and cannot trip them.
                dialect: 'optional',
                // The one record this kind is shown, so a script that says it has already played is
                // refused rather than aired: "Lovefool just slid into the mix" ahead of Lovefool. See
                // `misCuedIn`. No `years`: a bulletin's years belong to its stories rather than to a
                // record, and that substrate has no guard of its own yet.
                guard: () => ({
                    ...(request.next === undefined ? {} : { cues: { next: request.next } }),
                    // A record an earlier break named and this one was not given. See `unshownGuard`.
                    ...unshownGuard(request),
                }),
                purpose: { noModel: 'read the news with', nothing: 'read as news' },
                context: { stories: request.stories?.length },
            },
        );
        this.lastDetail = outcome.detail;
        if (outcome.written === undefined) return undefined;
        const { script, guard } = outcome.written;
        // The greeting is not offered to a bulletin, and a model opens with one anyway ("Good morning.
        // Here is the news."), so it is searched for like the two that are. Unstamped, a bulletin
        // written at twenty to twelve and re-projected past noon aired its "Good morning" in the
        // afternoon, because nothing it claimed had gone stale.
        const claimsTime = timeClaimFor(script, guard.language, request.clock, request.dayPart, request.greeting, request.weekday);

        return {
            script,
            // Named for what it covers, as the floor beneath it is. See `NewsBreakWriter`.
            label: request.subject === undefined ? 'News' : `${request.subject.label} news`,
            // As the deterministic news writer does: already a line a listener understands.
            listenerLabel: request.subject === undefined ? 'News' : `${request.subject.label} news`,
            // Told what plays next means allowed to name it, so assume it did: over-stamping costs a
            // bulletin the order drifted under, which is the safe direction.
            claimsNext: request.next !== undefined,
            // Stamped only when the answer really carries the time, which is the opposite posture and
            // deliberately so: a model that paraphrased "just after nine" into its own words made a
            // claim with a lifetime this station cannot check. Every offer this break had rather
            // than the clock alone, since a bulletin that opened "this morning" has dated itself
            // just as firmly as one that named the hour. See `timeClaimIn`.
            ...(claimsTime === undefined ? {} : { claimsTime }),
        };
    }
}
