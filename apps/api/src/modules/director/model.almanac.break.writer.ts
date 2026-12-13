import { Injectable } from 'injectkit';
import { AppConfig } from '@maroonedsoftware/appconfig';
import { Logger } from '@maroonedsoftware/logger';
import type { AlmanacEntry } from '@deadair/plugin-sdk';
import { stationPromptSettings } from './prompt.settings.js';
import { LlmService } from '#modules/llm/llm.service.js';
import { ALMANAC_KIND } from '#modules/almanac/almanac.kind.js';
import { SaidLog } from './almanac.source.js';
import { type BreakPromptShape } from './break.prompt.js';
import { permittedYears, shownWithoutRecent, yearsIn } from './break.answer.guard.js';
import { timeClaimFor } from './clock.words.js';
import { BreakWriter, type BreakWriteRequest, type WriteDetail, type WrittenBreak } from './break.writer.js';
import { writeWithModel } from './model.break.write.js';
import { MODEL_WRITER } from './model.talk.break.writer.js';

/**
 * A model reading the date out, with the station's own framing underneath it.
 *
 * Registered ahead of `AlmanacBreakWriter` rather than instead of it, for the reason every model
 * binding here is: a plugin that is down, a host answering at two tokens a second, an answer that
 * invented a year — all of it falls through the registry to a frame around the source's own
 * sentence. **A slow model costs a better-said anniversary, never a silent slot.**
 *
 * How it is bounded is `ModelTalkBreakWriter`'s, imported rather than restated so the two cannot
 * drift, and it shares `llm.breakWriter` with the other bindings for the same reason they share it.
 *
 * ## What it earns, and the one thing it must not do
 *
 * The floor can say "Born on this day in 1966: Nuno Bettencourt, Portuguese guitarist." and nothing
 * else, because that is all the entry says. A presenter says "Nuno Bettencourt turns sixty today" —
 * which is arithmetic on two numbers the station HAS — or picks the one of six entries that suits a
 * music station and hands back to the record. That is the whole of what the model is for here.
 *
 * What it must not do is the thing it is best at: filling in what it knows. The station was given a
 * sentence and a year, and everything else a model can remember about that person, that record or
 * that year is unsourced — which on this kind is indistinguishable from the sourced part, because
 * both are delivered in the voice the station uses for things it looked up.
 *
 * ## The risk here is `ModelWeatherBreakWriter`'s, with the edge on a different number
 *
 * A plausible temperature is easy to write, and so is a plausible year: a model asked about a record
 * released in 1977 will happily say 1976, and nothing about the sentence gives it away. The guard for
 * it already exists and is not written here — `AnswerGuard.years`, filled by `permittedYears` from
 * the prompt this writer just built, so a script naming a year the station was never shown is refused
 * as `invented-year` in both `readAnswer` and `writeDecline`, reaches `script_history.reason` and can
 * be counted. That is where `inventedFigure` ended up for the same reason: a second copy of one
 * question is two answers to it.
 *
 * It declines outright when there is nothing to read out, exactly as the floor does. Asking a model
 * to fill this slot with no entries in it is asking for invented history, and it would get it.
 */

/**
 * How long a break about the date may run, in words.
 *
 * Seventy, a shade above the weather's sixty and a long way under a bulletin's three hundred. One
 * anniversary, said the way a presenter says one, plus the hand back to the music — a model that has
 * gone past this is telling the story rather than mentioning it, and the story is the part nothing
 * can check.
 *
 * A ceiling permits rather than asks, so this is a backstop and not the shape: what keeps it short
 * is the prompt asking for one entry, and `readAnswer` cutting at the last whole sentence that fits.
 */
export const ALMANAC_MAX_WORDS = 70;

/**
 * What the model is told a break about the date IS.
 *
 * `showsPrevious: false` for `WEATHER_SHAPE`'s reason, and `showsFacts: false` for a sharper version
 * of `NEWS_SHAPE`'s: a note about the record coming up is a second sourced claim in a break whose
 * whole value is that every claim in it came from one place, and the two would be indistinguishable
 * on air. `showsNotebook: false` with them — the character's accumulated sayings are not trying to
 * be true about 1966.
 */
export const ALMANAC_SHAPE: BreakPromptShape = {
    job: 'You mention one thing that happened on this date in another year. It is read aloud exactly as you write it.',
    showsPrevious: false,
    showsFacts: false,
    showsNotebook: false,
    // The entry IS this break, which is the stricter of the two terms and the one the rules below
    // are written for. See `BreakPromptShape.almanac`.
    almanac: 'read',
    opening: () =>
        'Pick ONE of the entries below — the one a music station would want — and say it in a sentence or two, then hand back to the music in a ' +
        'line. Say the year it happened. You are passing on something somebody looked up, not telling a story about it.',
    // Three rules this kind owes and a talk break does not. Each is a shape a model reaches for when
    // it is handed a name and a year, and each produces a sentence nothing can check against a
    // source — in the voice the station uses for the things it looked up.
    rules: [
        'Everything you say about the entry has to be in the entry. Do not add what somebody is famous for, which band they were in, what else ' +
            'came out that year, or how it was received: the station was not told any of that, and what you remember about it sounds exactly ' +
            'like what it was given.',
        'Use the year as it is written. Do not round it to a decade, do not work out an era from it, and do not name a year that is not there.',
        'Do not tell anyone what it means. No "and the rest is history", no "they do not make them like that any more" — say what happened and ' +
            'hand back.',
    ],
};

@Injectable()
export class ModelAlmanacBreakWriter extends BreakWriter {
    readonly kind = ALMANAC_KIND;
    readonly name = MODEL_WRITER;

    private lastDetail?: WriteDetail;

    constructor(
        private readonly llm: LlmService,
        private readonly said: SaidLog,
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

        // Before the model is asked anything. Nothing to read out is the floor's branch as well, and
        // both of them decline: this is a break where having no substrate is a reason to say nothing
        // rather than a reason to say something general.
        const almanac = request.almanac;
        if (almanac === undefined || almanac.entries.length === 0) return undefined;

        const outcome = await writeWithModel(
            { llm: this.llm, config: this.config, logger: this.logger },
            {
                request,
                // `ALMANAC_SHAPE` offers no latitude, so `maxWordsFor` reads this ceiling back exactly.
                settings: {
                    ...stationPromptSettings(this.config, request),
                    maxWords: ALMANAC_MAX_WORDS,
                    ...(request.persona === undefined ? {} : { persona: request.persona }),
                },
                shape: ALMANAC_SHAPE,
                // `dialect: 'optional'` for `ModelWeatherBreakWriter`'s measured reason: a kind that earns
                // its keep by being correct must not be refused for not being sufficiently in voice. The
                // three prohibitions in `characterFault` stay.
                dialect: 'optional',
                guard: messages => ({
                    // The one record this kind is shown, so a script that says it has already played is
                    // refused rather than aired: "Lovefool just slid into the mix" ahead of Lovefool. See
                    // `misCuedIn`.
                    ...(request.next === undefined ? {} : { cues: { next: request.next } }),
                    // The check this kind lives or dies by, and it is the guard's own `invented-year` rather
                    // than anything written here: a historical claim's checkable part IS its year, the
                    // entries are in the prompt, and `permittedYears` reads every year it was SHOWN. A
                    // bespoke check beside it would be two answers to one question — the mistake
                    // `inventedFigure` made until it moved onto this guard — and it would miss what this one
                    // catches, since `yearsIn` reads "nineteen sixty-six" as well as 1966.
                    years: permittedYears([request.next], request.moment, shownWithoutRecent(messages, request.recent)),
                }),
                purpose: { noModel: 'read the date out with', nothing: 'read as a piece of history' },
                context: { date: almanac.day.date },
            },
        );
        this.lastDetail = outcome.detail;
        if (outcome.written === undefined) return undefined;
        const { script, guard } = outcome.written;
        // Spent here, where the entry has actually reached a script, exactly as the floor spends it.
        // Which entry the model used is read back out of the script rather than assumed — see
        // {@link entriesUsed}.
        for (const entry of entriesUsed(script, almanac.entries)) this.said.keep(entry, almanac.day.date);

        const claimsTime = timeClaimFor(script, guard.language, request.clock, request.dayPart, request.weekday);

        return {
            script,
            // Named for the day it is about, as the floor beneath it is. See `AlmanacBreakWriter`.
            label: `This day: ${almanac.day.date}`,
            listenerLabel: 'This day in history',
            // Told what plays next means allowed to name it, so assume it did: over-stamping costs a
            // break the order drifted under, which is the safe direction.
            claimsNext: request.next !== undefined,
            // The clock's window where the script really named the time, and the station's own day
            // otherwise. Never neither, which is where this differs from every other binding: a
            // break of this kind says "on this day" by construction, and the one thing that makes
            // that false is the date turning over underneath it.
            //
            // The clock's window WINS where there is one, and it is always the narrower of the two:
            // a rough time is minutes wide, it is stamped as absolute instants, and every one of
            // those instants is inside the day it was read in. So the narrower claim implies the
            // wider and nothing is lost by taking it.
            claimsTime: claimsTime ?? { from: almanac.day.from, until: almanac.day.until },
        };
    }
}

/**
 * The entries a script actually used, judged by the years it named.
 *
 * The floor knows which entry it framed; this does not, and guessing would be the expensive kind of
 * wrong in both directions — marking all six spends a day's material on one break, and marking the
 * first spends an entry the model may not have mentioned, which is the same anniversary read twice
 * this afternoon.
 *
 * So it reads the script back, through the same `yearsIn` the guard uses — which reads "nineteen
 * sixty-six" as well as 1966. The `invented-year` check has already refused anything naming a year
 * the station was not shown, so every year left in the script was given to it.
 *
 * A script that named NO year spends nothing, and that is the honest answer rather than a gap: an
 * observance carries no year to name, and a model that mentioned one without saying when is a model
 * whose choice cannot be recovered. The cost is that entry coming round again later today, which is
 * the same inaccuracy `ReadLog` buys from the other side.
 */
export function entriesUsed(script: string, entries: readonly AlmanacEntry[]): AlmanacEntry[] {
    const named = new Set(yearsIn(script));
    if (named.size === 0) return [];

    return entries.filter(entry => entry.year !== undefined && named.has(Math.abs(Math.trunc(entry.year))));
}
