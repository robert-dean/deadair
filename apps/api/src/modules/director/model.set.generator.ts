import { budgetLeft, mixBudgetSentences } from './mix.flow.js';
import { Injectable } from 'injectkit';
import { AppConfig } from '@maroonedsoftware/appconfig';
import { Logger } from '@maroonedsoftware/logger';
import type { LlmReasoningEffort, LlmUsage } from '@deadair/plugin-sdk';
import { SimilarityService } from '#modules/similarity/similarity.service.js';
import { ListeningProfileService } from '#modules/catalog/listening.profile.service.js';
import { TasteRepository, type StationTaste } from '#modules/catalog/taste.repository.js';
import { TracksRepository } from '#modules/catalog/tracks.repository.js';
import { RefillPreemption } from './refill.preemption.js';
import { QueuedRecords } from '#modules/shared/queued.records.js';
import { SearchedRecords } from '#modules/shared/searched.records.js';
import { ANALYSIS_READABLE_SINCE_VERSION } from '@deadair/plugin-sdk';
import { AnalysisRepository } from '#modules/analysis/analysis.repository.js';
import { libraryThird, type EnergyThird } from '#modules/analysis/energy.rank.js';
import { AiredRecords } from '#modules/shared/aired.records.js';
import { RefillEnergy } from '#modules/shared/refill.energy.js';
import { StationIdentity } from '#modules/shared/station.identity.js';
import { DateTime } from 'luxon';
import { PlayHistoryRepository } from './play.history.repository.js';
import { rankingDaysFor, resolveSmartShuffle } from './smart.shuffle.js';
import { writeCapture } from '#modules/llm/llm.capture.js';
import { LlmService } from '#modules/llm/llm.service.js';
import { captureWrites } from '#modules/render/script.history.settings.js';
import { STREAM_DEFAULTS, STREAM_KEYS } from '#modules/stream/stream.settings.js';
import { advisoryPolicy, demandsClean } from './advisory.policy.js';
import { ACT_SEPARATOR, artistKey, creditKey, sameAct } from './rotation.keys.js';
import { SteerInForce } from './steer.in.force.js';
import { FestivalBill } from './festival.bill.js';
import { SetGenerator, type SetInputs, type TrackPick } from './set.generator.js';
import { readPicks, setPrompt, type TastePrompt } from './set.prompt.js';
import { BriefActs } from './brief.acts.js';
import { Shortlist, drawFromShortlist, type ShortlistEntry } from './shortlist.js';
import { readChoices, shortlistPrompt } from './shortlist.prompt.js';
import { SEARCH_MUSIC_TOOL } from '#modules/llm/music.search.tool.js';
import { errorText } from '#modules/shared/error.text.js';
import { settingIsOn } from '#modules/shared/setting.flags.js';
import { modelList } from '#modules/llm/model.list.js';
import { numberFrom } from '#modules/shared/setting.numbers.js';
import { BREAK_REASONING_EFFORTS } from './model.talk.break.writer.js';

/**
 * A model choosing what the station plays, with the catalog draw underneath it.
 *
 * Registered AHEAD of `CatalogSetGenerator` in `SetGeneratorChain` rather than instead of it, so
 * everything that can go wrong here — no plugin, a plugin that is down, a model that names records
 * the library has never heard of, a host answering at two tokens a second — is topped up by a draw
 * that cannot fail. That is not belt and braces, it is the design: **a slow model must cost a
 * duller hour, never a silent station.**
 *
 * Note what "topped up" means and how it differs from the break writer this is shaped on. A writer
 * either produced a sentence or it did not. This can produce SIX of fifteen and have done most of
 * the job, so the chain keeps those six and asks the floor for nine. A partial answer is a good
 * answer here.
 *
 * ## It does nothing at all until an operator asks
 *
 * `llm.setGenerator` is off by default. With it off this declines before it has done anything, and
 * so does a station with no model plugin, because {@link LlmService.canGenerate} is an ordinary
 * question with an ordinary "no".
 *
 * ## The brief is this binding's whole reason to exist
 *
 * {@link SetInputs.brief} is what the operator asked this broadcast to play, and acting on it is
 * something only a model can do — the floor draws from a weighted sample and has nowhere to put a
 * sentence. So a briefed station whose model is off, or slow, or naming records nothing can find,
 * still gets an hour of programming; it just gets the station's ordinary hour rather than the one
 * that was asked for. That is the same trade every other model binding here makes, and it is why
 * the brief is passed rather than enforced.
 *
 * ## Variety is a re-pick, not a tool filter
 *
 * [station-intelligence](https://github.com/robert-dean/deadair/discussions/37) §1 is explicit and counter-intuitive here: a model given
 * tools that already filter out the on-air artist returns a WORSE pool on a small library, so the
 * tools stay open and the answer is re-picked when it repeats. The window that is checked is
 * neighbouring slots rather than the current track alone — an exclusion remembering only the track
 * just played keeps returning to whoever ranks next highest, which is the same artist every *other*
 * slot rather than every slot.
 *
 * The window arrives free: {@link SetInputs.avoidSongKeys} is what the lineup already holds, and the
 * chain grows it as each generator answers.
 *
 * ## The breaker counts the right failure
 *
 * A run that searched honestly and came back with nothing is a fact about a thin library, and
 * counting it would let a small catalogue disable the model and advise changing it. What IS counted
 * is a run that made no tool call at all, which is a model failing to drive what it was given. That
 * distinction is why `LlmService.converse` reports `toolCallsMade`.
 *
 * ## Why it yields rather than competing
 *
 * `LlmGate` holds one generation at a time, and `ModelTalkBreakWriter` gives up on the queue after
 * ten seconds and lets the floor write. A refill is a background job nobody is waiting on, and a
 * break is a slot in a running order that will be handed over whether or not the words arrive — so
 * when the two want the model at once, this is the one that should lose.
 *
 * It says so now, as `background` on the call below, and that is a change from how this used to
 * work. The yielding was expressed only by bounding {@link BUDGET_MS}, which was never sufficient:
 * a bound of three minutes is still three minutes in front of a writer that waits ten seconds, and
 * 17 of the 24 `failed` script rows on 2026-08-16 were exactly that. A tier lets a break take the
 * model BACK rather than merely be ahead in a queue it never reaches the front of.
 *
 * **Do not widen `LlmGate` to a pool to avoid that trade.** It is a small change (`busy` becomes a
 * counter) and it is the wrong one: the model is one process with one set of weights on one GPU, so
 * a second app-side slot moves the queue to the server, where there is no `maxWaitMs` — and that
 * timeout is the entire mechanism by which a break falls through to a correct sentence. Widening
 * the gate would remove the thing that keeps a slow model from costing a silent station, while
 * looking like it was helping.
 */

/** What `SetGenerator.name` reports for anything chosen here. */
export const MODEL_GENERATOR = 'model';

/**
 * How long to wait for the model's SLOT before giving up.
 *
 * Generous where the break writer's is not, and the asymmetry is the point: nobody is waiting on a
 * refill, so queueing behind a break is free. It is bounded at all only so a wedged gate cannot
 * leave a job running until the process restarts.
 */
export const MAX_WAIT_MS = 60_000;

/**
 * How long the whole conversation may take once it has the slot.
 *
 * This used to be the number that decided how long a talk break could be degraded to the
 * deterministic writer, because a break arriving mid-refill waited ten seconds and gave up. **It is
 * no longer that number**: a break now preempts this, so the worst a refill costs one is however
 * long the model takes to notice its signal and stop.
 *
 * What the bound is still for is this job's own sake — a wedged generation must not run until the
 * process restarts — and as the ceiling on how long a refill may spend before the chain gives up on
 * it. Three minutes is roughly one refill's worth of searching and answering on the station's own
 * remote host.
 */
export const BUDGET_MS = 180_000;

/**
 * How many rounds of searching the model gets before it must answer.
 *
 * Higher than `LlmService.MAX_TOOL_STEPS` because a break writer needs no tools at all, while one
 * search is not enough to programme an hour. The last step is asked without tools, so this is
 * rounds of searching plus one to answer.
 *
 * **Lowered from eight after the first live run**, which used every one of them. Each round leaves
 * its whole result set in the conversation, so the eighth search is reasoned about with seven
 * searches' worth of library listing in front of it — and on a host whose context spills VRAM that
 * is what pushed the answer itself past the token ceiling. Fewer, larger searches beat more,
 * smaller ones here.
 */
export const MAX_TOOL_STEPS = 5;

/**
 * How many rounds of searching a model handed a shortlist gets before it must answer.
 *
 * Two, because the list is the work and a search is only for what the list cannot hold: a record the
 * brief names by title, or a style it asks for in passing. Measured on the live station, the five
 * searches {@link MAX_TOOL_STEPS} allows took about twenty seconds and were not the cost; but each one
 * leaves its rows in the conversation, and the answer is reasoned over all of them.
 */
export const SHORTLIST_TOOL_STEPS = 2;

/**
 * A ceiling on the answer, in tokens. Two dozen records of JSON is small; the headroom is reasoning.
 *
 * **Raised from 2,000 once the searches started returning enough to programme from**, which is the
 * ordering worth remembering: the ceiling was comfortable while a search answered ten rows and a
 * model had little to weigh, and started truncating answers as soon as it had thirty and a brief it
 * could act on. It bit hardest on the best runs. A truncated answer is no longer catastrophic —
 * `readPicks` reads complete objects one at a time — but it still costs whatever the model had left
 * to say, and the records it names last are the ones it thought hardest about.
 *
 * **Raised again from 6,000, and this time it is the DEFAULT rather than the number.** Four
 * consecutive briefed refills finished on `length` with zero tool calls and an empty answer: the
 * model used the whole allowance thinking and never emitted a word, which is the same failure this
 * constant already carries a note about at 2,000. That it recurred at 6,000 is the argument for the
 * setting beside it — how much room a model needs before it will commit to an answer is a fact
 * about the operator's model and host, not about this code, and the two stations that would want
 * 4,000 and 24,000 cannot both be served by editing a constant.
 */
export const DEFAULT_MAX_OUTPUT_TOKENS = 12_000;

/**
 * The answer ceiling this refill may use, from the operator's setting.
 *
 * Floored at 1 rather than validated: `AppConfig` hands back whatever the row holds, and a station
 * whose operator typed a zero should get a slow answer rather than a provider error on every
 * refill. Nothing here caps the top, because the ceiling that matters is the model's own context
 * and only the operator knows what that is.
 *
 * PARSED rather than read, and that is not defensive coding: `AppConfigSourcePostgres` puts the
 * `deadair.settings` row into the snapshot as the raw string it stored, so a `number` field arrives
 * here as `"12000"`. Reading it as a number would make every value an operator ever typed fall
 * silently back to the default, which is the one failure a knob must not have. The same reason
 * `resolveAnalysisConcurrency` and `captureWrites` each coerce.
 */
export function maxOutputTokens(config: AppConfig): number {
    const raw = config.get(MODEL_GENERATOR_KEYS.maxTokens, DEFAULT_MAX_OUTPUT_TOKENS);
    const parsed = numberFrom(raw, DEFAULT_MAX_OUTPUT_TOKENS);

    return parsed >= 1 ? Math.floor(parsed) : DEFAULT_MAX_OUTPUT_TOKENS;
}

/**
 * `none`. Measured on the live station on 2026-10-25 and 26 against gemma4: at the `low` this call
 * used to hard-code, a refill handed a sixty-line shortlist spent 8,000 to 20,000 characters
 * reasoning, finished one run in seven inside {@link BUDGET_MS}, and took 158 seconds over the one it
 * did finish. The answer is a list of numbers; the choosing the reasoning was for is the screening the
 * shortlist has already done.
 */
export const DEFAULT_SET_REASONING: LlmReasoningEffort = 'none';

/**
 * How hard the refill model thinks, from the operator's setting.
 *
 * The break model's vocabulary and the break model's rule (`breakGeneration`): a value nobody can
 * parse takes the default rather than being sent, because a provider refusing an effort it does not
 * know is a refill lost to a typo. Its own setting rather than the break model's, because the two
 * calls are sized differently and may run on different models (`llm.setModel`, `llm.breakModel`).
 */
export function setReasoning(config: AppConfig): LlmReasoningEffort {
    const effort = String(config.get(MODEL_GENERATOR_KEYS.reasoning, DEFAULT_SET_REASONING) ?? '').trim();

    return (BREAK_REASONING_EFFORTS as readonly string[]).includes(effort) ? (effort as LlmReasoningEffort) : DEFAULT_SET_REASONING;
}

/**
 * How many of the operator's likes and dislikes, per kind, are read for the prompt.
 *
 * Small on purpose. Every line of these lists is context the model then has less room to think in,
 * on a host where that is the difference between an answer and a run that finishes on `length`, and
 * a taste block longer than the search results it is meant to steer would be steering nothing. A
 * station with more opinions than this is not shown the rest, and `station_taste` is how a model
 * that wants the whole list asks for it.
 */
export const TASTE_SHOWN = 15;

/**
 * How many of the library's styles are shown.
 *
 * Sized against the reader's context rather than against completeness, exactly like
 * {@link TASTE_SHOWN}. The live library carries around 350 distinct tags and the tail of that is
 * styles two records happen to have been given; forty covers everything anyone would programme an
 * hour from, on one line, and the model can always search a word that is not on the list.
 */
export const STYLES_SHOWN = 40;

/**
 * How much of the vocabulary is READ, as against how much is shown.
 *
 * Two different numbers because the whole list is needed to answer two questions the shown forty
 * cannot: how many styles the library has in all (a truncated list that does not say it is truncated
 * is a false statement about the catalogue, which cost one refill entirely) and whether the brief
 * names one of them. Generous rather than exact — this library has 762 and the query costs about
 * 130ms — because the failure mode of it being too small is the one it is here to prevent.
 */
export const VOCABULARY_READ = 2_000;

/** How much of an unreadable answer is logged. Enough to see the shape, not enough to flood a line. */
const ANSWER_LOG_CHARS = 400;

/**
 * The `deadair.settings` keys this binding reads.
 *
 * There is no key here for what the station plays, and there is no persona either. It was a free
 * text setting, then a persona's `music` line handed over on the inputs, and it is now the BRIEF —
 * which an operator writes on the running order, on a schedule slot, or as the station's standing
 * sustaining service. A persona is who the station is when it opens its mouth and says nothing at
 * all about what it programmes, so this binding never learns which character is on air.
 */
export const MODEL_GENERATOR_KEYS = {
    enabled: 'llm.setGenerator',
    model: 'llm.setModel',
    maxTokens: 'llm.setMaxTokens',
    reasoning: 'llm.setReasoning',
    shortlist: 'llm.setShortlist',
    /** Ask the model to say why it picked each record. See `pick.reason.ts`. */
    reasons: 'llm.setReasons',
} as const;

/**
 * OFF: a reason is output tokens on every refill, on the slowest call the station makes, so an
 * operator turns it on and reads the cost off the refill's log line before leaving it on.
 */
export const MODEL_REASONS_DEFAULT = false;

/** ON: a brief that names its acts is programmed from a screened list rather than from searches. See `Shortlist`. */
export const MODEL_SHORTLIST_DEFAULT = true;

/** OFF, so the station programmes itself from the catalog draw until an operator asks for more. */
export const MODEL_GENERATOR_DEFAULT = false;

@Injectable()
export class ModelSetGenerator extends SetGenerator {
    readonly name = MODEL_GENERATOR;

    constructor(
        private readonly llm: LlmService,
        private readonly taste: TasteRepository,
        private readonly tracks: TracksRepository,
        // Where a preemption is reported to, rather than through the return value: every generator
        // in the chain answers the same shape and only this one can be preempted. See
        // `RefillPreemption`.
        private readonly preemption: RefillPreemption,
        // Where the running order's own records are put so the SEARCH can mark them, rather than
        // being left to the avoid list alone — which is capped, and whose remainder the model is
        // told only the size of. See `QueuedRecords`.
        private readonly queued: QueuedRecords,
        // What the search tool handed the model, for the runs where the model then says nothing
        // this can read. See `SearchedRecords` and {@link ModelSetGenerator.rescue}.
        private readonly searched: SearchedRecords,
        // The genre steer or the seasons, so a lean the operator set reaches the model too. See `genre.steer.ts`.
        private readonly steers: SteerInForce,
        private readonly config: AppConfig,
        private readonly logger: Logger,
        // For smart shuffle: when each song last aired, read here and handed to the search through
        // `AiredRecords`, so the rows the model chooses from say which records it heard lately.
        private readonly history: PlayHistoryRepository,
        private readonly identity: StationIdentity,
        private readonly aired: AiredRecords,
        // The acts the brief names, longest off air first, so a model that runs out of time does so
        // having searched the neglected ones rather than the top of the list, including the ones only
        // a similarity source knows. See `BriefActs`.
        private readonly briefActs: BriefActs,
        // The screened, numbered list the model chooses from when the brief names its acts. See `Shortlist`.
        private readonly shortlist: Shortlist,
        // What the operator plays elsewhere, for a lean weaker than what they rated. See `tasteLines`.
        private readonly listening: ListeningProfileService,
        // Whether the search can take a style as tags, so the prompt says so only when it can. See
        // `MusicSearchTool.tagsParameter`, which asks the same question.
        private readonly similarity: SimilarityService,
        // The festival the show is built around, read once per refill. See `FestivalBill`.
        private readonly festivals: FestivalBill,
        // The refill's energy stage, handed to the search with how to read a record's band. See `RefillEnergy`.
        private readonly refillEnergy: RefillEnergy,
        private readonly analysis: AnalysisRepository,
    ) {
        super();
    }

    async generate(inputs: SetInputs): Promise<TrackPick[]> {
        if (inputs.count <= 0) return [];

        // Both cheap, both silent, and both an ordinary state rather than a fault. Read per refill
        // rather than held, so an operator turning the model on gets it on the next one.
        if (!settingIsOn(this.config, MODEL_GENERATOR_KEYS.enabled, MODEL_GENERATOR_DEFAULT)) return [];
        if (!this.llm.canGenerate()) {
            this.logger.debug(`director: no model to programme with (${this.llm.explainGenerator()})`);
            return [];
        }

        // Before the prompt is built, because the SEARCH reads this and the model's first call can
        // come back before anything else here has run. The avoid list in the user turn says the same
        // thing and cannot say all of it: it is capped, and the remainder reaches the model as a
        // count of records it will never see the names of.
        this.queued.remember(inputs.avoidSongKeys ?? []);
        // Before the prompt for the same reason, and only with smart shuffle on: off, nothing is read
        // and no row is marked, which is the search as it was.
        await this.rememberAired();
        this.rememberEnergy(inputs.energy);

        const steer = await this.steers.steer(inputs.broadcast);
        // Before the conversation, because it may ask the providers (a few, capped) and the model's
        // budget is for the model.
        const reach = await this.briefActs.reach(inputs, inputs.signal);
        const festival = await this.festivals.of(inputs.festivalId);
        // In the operator's order; the first is what the request names, and the rest are who to ask
        // when it fails before answering. See `modelList`.
        const models = modelList(this.config, MODEL_GENERATOR_KEYS.model);
        const model = models[0] ?? '';
        // Read per refill like the two above it, so an operator raising the ceiling after a run of
        // `length` finishes gets the new one on the next refill rather than at the next restart.
        const answerCeiling = maxOutputTokens(this.config);
        // Before the prompt, and after `rememberAired`, whose marks it orders each artist's records by.
        // Off, or a brief it cannot serve yet, and the model searches exactly as it did before.
        // Read per refill like the rest. Off, the prompt is word for word what it was before reasons.
        const reasons = settingIsOn(this.config, MODEL_GENERATOR_KEYS.reasons, MODEL_REASONS_DEFAULT);
        // The show's mix flow's limits, told to the model for the per-artist cap's reason: see `mixBudgetSentences`.
        const mixRules = inputs.mix === undefined ? [] : mixBudgetSentences(budgetLeft(inputs.mix.flow, inputs.mix.ctx));
        const list = settingIsOn(this.config, MODEL_GENERATOR_KEYS.shortlist, MODEL_SHORTLIST_DEFAULT)
            ? await this.shortlist.build(inputs, reach)
            : undefined;
        const messages =
            list === undefined
                ? setPrompt(
                      {
                          count: inputs.count,
                          avoid: describeAvoided(inputs),
                          heldArtists: await this.heldArtists(inputs),
                          ...(inputs.brief === undefined ? {} : { brief: inputs.brief }),
                          // Sent whether or not there is also a prose brief, unlike the persona's `music` line
                          // that used to be here: a range and a style are not competing claims, so there is
                          // nothing for a model to split the difference between. It is advice either way —
                          // `PickResolver` drops an out-of-period pick whatever comes back.
                          ...(inputs.era === undefined ? {} : { era: inputs.era }),
                          // The genre steer, read per refill like everything above. Advice to the model and a
                          // weight in the catalog draw, never a filter: see `genre.steer.ts`.
                          ...(steer === undefined ? {} : { lean: steer.genres }),
                          // The stage in words, beside the genre lean and as a lean: the rows say each record's band.
                          ...(inputs.energy === undefined ? {} : { energy: inputs.energy }),
                          namedArtists: reach.acts.map(artist => ({
                              name: artist.name,
                              ...(artist.lastAiredAt === undefined
                                  ? {}
                                  : { daysAgo: Math.max(0, Math.floor(-artist.lastAiredAt.diffNow('days').days)) }),
                          })),
                          ...((inputs.artistListIds ?? []).length === 0 ? {} : { fromLists: true }),
                          ...(festival === undefined ? {} : { festival: { name: festival.name, acts: festival.acts.map(act => act.artist) } }),
                      },
                      {
                          station: this.config.get(STREAM_KEYS.title, STREAM_DEFAULTS.title),
                          taste: await this.describeTaste(),
                          styles: await this.describeStyles(inputs.brief),
                          // The two rules the model is told about, and both for one reason: `PickResolver`
                          // enforces them whatever it does, so a refill that does not know them spends picks
                          // on records that will be dropped and lets ordinary rotation fill in for them. The
                          // rest of `rules` stays out — a repeat window is not something a model can reason
                          // about without the history to check it against, and it is judged at the resolver.
                          cleanOnly: demandsClean(advisoryPolicy(this.config)),
                          maxPerArtist: inputs.rules.maxPerArtist,
                          ...(mixRules.length === 0 ? {} : { mixRules }),
                          ...(reasons ? { reasons } : {}),
                          ...(this.similarity.canNameTagged() ? { tagSearch: true } : {}),
                      },
                  )
                : shortlistPrompt(
                      {
                          count: inputs.count,
                          list,
                          ...(inputs.brief === undefined ? {} : { brief: inputs.brief }),
                          ...(inputs.era === undefined ? {} : { era: inputs.era }),
                          ...(steer === undefined ? {} : { lean: steer.genres }),
                          ...(inputs.energy === undefined ? {} : { energy: inputs.energy }),
                          ...(await this.listeningOnAList()),
                      },
                      {
                          station: this.config.get(STREAM_KEYS.title, STREAM_DEFAULTS.title),
                          maxPerArtist: inputs.rules.maxPerArtist,
                          ...(mixRules.length === 0 ? {} : { mixRules }),
                          ...(reasons ? { reasons } : {}),
                      },
                  );
        // What the answer IS, which depends on what the model was asked: numbers off the list, or records.
        const read = (text: string): TrackPick[] => (list === undefined ? readPicks(text, inputs.count) : readChoices(text, list, inputs.count));

        const started = Date.now();
        let result;
        try {
            result = await this.llm.converse(
                {
                    messages,
                    ...(model.length === 0 ? {} : { model }),
                    maxOutputTokens: answerCeiling,
                    // A setting, as the break model's is, and `none` by default for a MEASURED reason:
                    // choosing records looks far more like a reasoning problem than writing a link does.
                    //
                    // It is not, and the first live run proved it. At `high` this searched eight times,
                    // spent 14,377 tokens over 85 seconds, finished on `length` and emitted an empty
                    // answer -- the model used its entire visible allowance thinking and never said a
                    // word. That is the identical failure recorded on `MAX_OUTPUT_TOKENS` in the break
                    // writer. `low` was the answer to that, and on a shortlist it still spent the whole
                    // budget thinking: see `DEFAULT_SET_REASONING`. The work here is recall and
                    // filtering, which the tool and the shortlist do; what is left for the model is
                    // choosing between rows it has been handed.
                    reasoningEffort: setReasoning(this.config),
                },
                // `background` is what makes this yield rather than compete: nobody is waiting on a
                // refill, so it queues behind every break AND is told to stop when one arrives while it
                // holds the model. Losing a refill mid-answer costs nothing that lasts — the chain asks
                // the next pass for whatever is still missing, and `CatalogSetGenerator` is underneath
                // it either way.
                {
                    models,
                    budgetMs: BUDGET_MS,
                    maxWaitMs: MAX_WAIT_MS,
                    // With a list, a couple of searches for what it cannot hold, and nothing but the search.
                    ...(list === undefined
                        ? { maxToolSteps: MAX_TOOL_STEPS }
                        : { maxToolSteps: SHORTLIST_TOOL_STEPS, onlyTools: [SEARCH_MUSIC_TOOL] }),
                    priority: 'background',
                    // The job's own stop, beside the break that may preempt it: a refill pg-boss has
                    // given up on otherwise kept the model for the rest of its budget while the next
                    // one queued behind it. The gate withdraws a waiter and cuts a holder off for it.
                    ...(inputs.signal === undefined ? {} : { signal: inputs.signal }),
                    // What an answer IS, here, which the loop cannot know: a JSON array of records. Two
                    // measured runs ended with several good searches and then a final message the loop
                    // read as an answer and this could not read at all — one empty, one a plan in prose
                    // (`Need more. Let's fetch Lost Years.`). Both cost the whole refill with the records
                    // already found. Saying so buys one more step, once, with the searches kept.
                    //
                    // Deliberately the same reader the answer is parsed with rather than a looser test,
                    // or the loop would accept something this then drops, which is the failure one rung
                    // down wearing a different hat.
                    answersWith: (text: string) => read(text).length > 0,
                },
            );
        } catch (error) {
            // A conversation that throws has no result and therefore no picks, and until this
            // existed it also discarded every record the searches had already found. `No output
            // generated. Check the stream for errors.` is what that looked like on air: the model
            // had asked for Mitch Murder's neighbours, been handed ten records for Miami Nights
            // 1984, and died before naming any of them.
            //
            // Rethrown when there is nothing to rescue, so a refill that failed before its first
            // search still reaches `SetGeneratorChain`'s own reporting unchanged.
            const rescued = this.rescue(inputs, `the model failed: ${errorText(error)}`, list);
            if (rescued.length > 0) return rescued;
            throw error;
        }

        // A reason the model volunteered unasked is not kept: whether the station says why is the
        // operator's choice, and the as-run log must not carry reasons on some refills and not others
        // depending on a model's mood.
        const named = read(result.text).map(pick => (reasons ? pick : withoutReason(pick)));
        const picks = spaceOwnArtists(named);

        // Logged whichever way it went, and with the numbers rather than a verdict. "The model got
        // slower" and "the model stopped searching" are questions that can only be asked of figures
        // gathered before anybody suspected they mattered — the same argument `WriteAttempt`
        // records a duration for every writer rather than only a slow one.
        this.logger.info('director: a model programmed part of the running order', {
            // What it was told to programme, where the numbers are. "Why did it choose these" is
            // otherwise a question about a prompt nothing kept.
            ...(inputs.brief === undefined ? {} : { brief: inputs.brief }),
            asked: inputs.count,
            named: picks.length,
            // How many lines it chose from, when it was handed a list; absent when it searched.
            ...(list === undefined ? {} : { listed: list.length }),
            searches: result.toolCallsMade,
            // Whether this refill was asked for reasons, and how many it got, beside the tokens and
            // the time: the cost of `llm.setReasons` is read off these lines, on and off.
            ...(reasons ? { reasons: picks.filter(pick => pick.pickedBecause !== undefined).length } : {}),
            durationMs: Date.now() - started,
            finish: result.finishReason,
            ...(result.usage === undefined ? {} : { tokens: result.usage.totalTokens ?? result.usage.outputTokens }),
            // Beside the total rather than folded into it, because the total alone cannot answer
            // the question a zero-pick run raises. A refill that finished on `length` having named
            // nothing has either written a long answer nobody could parse or spent the whole
            // allowance thinking and said nothing, and those want opposite fixes: one is a parser
            // or a ceiling, the other is a prompt. Diagnosing it took a capture file and a guess.
            ...reasoningFields(result.usage),
        });

        // Said whether or not anything came back, because a run that answered SHORT because it ran
        // out of room is the one failure here that looks exactly like a model with nothing to say.
        // It cost a live run eleven jazz records and was diagnosable only by noticing that the two
        // it did name were spelled like fragments of JSON.
        //
        // A preempted run is no longer one of these, and no longer has to be excluded by hand: the
        // gate taking the model away answers `'preempted'` rather than the `'length'` the provider
        // would have reported, so `'length'` here means the ceiling and only the ceiling. It used to
        // mean both, and ungated that put a warning naming `llm.setMaxTokens` in front of an
        // operator whose refill was nowhere near it. Measured on 19 August: a briefed refill was
        // preempted at step 0 by a news break after 9.3 seconds, and this fired `limit=12000` beside
        // it, 18ms before the line that says what actually happened. This host runs at 22 to 31
        // output tokens a second, so 12,000 of them is over six minutes and the run had bought
        // about 290.
        //
        // A preemption that cost the refill everything is reported on its own below, where it is
        // not a fault. One that still named some records says so on the line above, which carries
        // `finish` and `named` either way, and needs nothing further: a partial answer is KEPT
        // here, the chain asks the next pass for what is missing, and none of that wants a warning.
        // Only a run that genuinely reached the ceiling can want the ceiling raised.
        if (result.finishReason === 'length') {
            this.logger.warn('director: the model ran out of room before it finished answering; some of its choices were lost', {
                asked: inputs.count,
                named: picks.length,
                limit: answerCeiling,
                // The setting to raise, named in the line that reports the failure it fixes. This
                // is the one warning an operator can act on directly and the key is not guessable
                // from the sentence.
                setting: MODEL_GENERATOR_KEYS.maxTokens,
                ...reasoningFields(result.usage),
            });
        }

        // Everything the model saw and everything it said, while the operator has the switch on.
        //
        // The same switch the break writers fill `script_history`'s two capture columns from, and
        // for the same evening: this is prompt tuning, not a record.
        //
        // To a FILE, and that is the second attempt. It was one log line with the transcript in a
        // field, which the log store truncated at 512 characters — so the first capture of the
        // failure it was written for arrived as two rules of the system prompt and an ellipsis.
        // What stays here is the pointer, which is all a log line should have been carrying.
        //
        // A zero-pick run is what this was added for and it deliberately captures every run anyway:
        // the useful comparison when a refill declines is against the one before it that worked,
        // and a capture that starts once something has already gone wrong never has that.
        if (captureWrites(this.config)) {
            const path = await writeCapture(
                this.config,
                this.logger,
                {
                    kind: 'set',
                    context: {
                        asked: inputs.count,
                        named: picks.length,
                        searches: result.toolCallsMade,
                        ...(list === undefined ? {} : { listed: list.length }),
                        // The capture is where a zero-pick run is actually read, so the figure that
                        // explains one belongs in the file rather than only in a log line that has
                        // to be correlated back to it by timestamp.
                        ...reasoningFields(result.usage),
                        finish: result.finishReason,
                        ...(inputs.brief === undefined ? {} : { brief: inputs.brief }),
                        ...(model.length === 0 ? {} : { model }),
                    },
                    transcript: result.transcript,
                    // The transcript stops before the answer, so the two are kept side by side.
                    answer: result.text,
                },
                Date.now(),
            );
            if (path !== undefined) this.logger.info('director: kept what the model was shown', { file: path, named: picks.length });
        }

        if (picks.length === 0) {
            if (result.finishReason === 'preempted') {
                // Ask for another go. The break ahead of this finishes in seconds and nobody is
                // waiting on a refill, so the retry costs the station nothing it notices — where
                // NOT retrying costs the operator the brief they asked for, filled from a floor
                // that cannot read one.
                this.preemption.mark();
                // Not the model's failure and not a fault at all: a break wanted the model and this
                // is the binding that is supposed to lose. Said at info, and named, because from the
                // COUNTS alone it is indistinguishable from the two failures below — a `classic
                // banjo` refill preempted 4.6 seconds in read as `searches=0` and was accused of not
                // using its tools, when it had asked to search and been cut off. The finish reason
                // now says so on its own, which is what makes the capture beside this readable
                // without the log line; this branch stays because a sentence is not a token. What
                // filled the batch is said by whichever line follows: the rescue's own, or the chain's.
                this.logger.info('director: a break took the model back before the refill could programme', {
                    ...(inputs.brief === undefined ? {} : { brief: inputs.brief }),
                    searches: result.toolCallsMade,
                });
            } else if (result.finishReason === 'budget') {
                // NOT marked, and that is the whole difference from the branch above. A preemption
                // says nothing about this refill and the retry gets the model back in seconds; a
                // refill that used all of {@link BUDGET_MS} will use all of it again, so a retry is
                // three more minutes for the same answer. On 2026-10-10 the two were one finish
                // reason and this was exactly what happened, under a line blaming a break that never
                // came. A warning rather than info: unlike a preemption this is the model being
                // too slow for the job, which an operator can do something about.
                this.logger.warn('director: the refill ran out of time before the model named any records', {
                    ...(inputs.brief === undefined ? {} : { brief: inputs.brief }),
                    budgetMs: BUDGET_MS,
                    searches: result.toolCallsMade,
                });
            } else if (list === undefined && result.toolCallsMade === 0) {
                // The one failure worth naming as the model's own. Not with a list, which needs no search. A run that searched and found
                // nothing is a thin library and is not this; a run that never searched and answered
                // anyway is a model not driving what it was given, and it will do it again.
                this.logger.warn('director: the model chose nothing and never searched the library; it is not using its tools');
            } else {
                // It searched and still produced nothing this could read. Without the answer itself
                // that is undiagnosable — a model that found nothing, one that answered in prose and
                // one that spent its whole allowance thinking are the same empty list from here, and
                // they need three different fixes. Truncated because the destination is a log line.
                this.logger.warn('director: the model searched but named no records this could read', {
                    finish: result.finishReason,
                    said: result.text.trim().slice(0, ANSWER_LOG_CHARS),
                });
            }

            // Every empty answer, a preemption included.
            //
            // A preemption used to be left out, on the argument that it is owed a retry and a retry is
            // better than the leftovers of a search. The first half is still true and this does not
            // touch it: `planRecords` retries on the mark above whatever this returns, and throws a
            // preempted attempt's picks away, so rescuing the first attempt costs nothing. What the
            // exclusion cost was the LAST attempt, which has no retry behind it — there the choice was
            // never this or a retry but this or the floor, and the floor seeds from what has already
            // aired. Measured on the live station: a replan briefed for classic, hard and modern rock
            // was preempted twice, the second time after twenty searches between the two attempts,
            // Foo Fighters, the White Stripes and Arctic Monkeys among them, and the hour came from the
            // morning's classic rock with not one modern record in it. `SearchedRecords` is per scope
            // and never cleared, so the last attempt's rescue draws on both attempts' searches.
            const rescued = this.rescue(inputs, `the model named nothing (${result.finishReason})`, list);
            if (rescued.length > 0) return rescued;
        }

        return picks;
    }

    /**
     * The artists the rotation rules will refuse for this batch: aired inside the cooldown, queued
     * near it, or in the order's tail. See `SetPromptRequest.heldArtists`.
     *
     * A failed read of the cooldown costs those names and nothing else, like the marks below.
     */
    private async heldArtists(inputs: SetInputs): Promise<string[]> {
        const aired = await this.history.artistKeysSince(inputs.rules.artistCooldownMinutes, this.identity.stationKey).catch((error: unknown) => {
            this.logger.debug(
                `director: the model will not be told who aired inside the cooldown, because the history could not be read (${errorText(error)})`,
            );
            return new Set<string>();
        });
        return describeHeldArtists([...aired, ...(inputs.queuedArtistKeys ?? []), ...(inputs.avoidArtistKeys ?? [])]);
    }

    /**
     * Tell the search which records aired lately, so its rows can say so. See `AiredRecords`.
     *
     * A failed read costs the marks and nothing else: the refill goes ahead with the search as it was
     * before smart shuffle, which is a fine answer, where letting the throw through would cost the
     * model its whole turn over a lean.
     */
    /**
     * Hand the search this refill's energy stage, and how to read a record's band against the library,
     * so the rows the model chooses from say how energetic each owned record is. Nothing with no stage,
     * which leaves every row as it was.
     */
    private rememberEnergy(stage: EnergyThird | undefined): void {
        if (stage === undefined) return;
        this.refillEnergy.set(stage, async trackIds => {
            const energies = await this.analysis.energiesFor(trackIds, ANALYSIS_READABLE_SINCE_VERSION);
            return new Map([...energies].map(([trackId, energy]) => [trackId, libraryThird(energy.percentile)]));
        });
    }

    private async rememberAired(): Promise<void> {
        const smartShuffle = resolveSmartShuffle(this.config);
        if (!smartShuffle.enabled) return;

        try {
            this.aired.remember(await this.history.lastAiredSince(rankingDaysFor(smartShuffle), this.identity.stationKey), DateTime.utc());
        } catch (error) {
            this.logger.debug(
                `director: the model's search will not say what aired lately, because the history could not be read (${errorText(error)})`,
            );
        }
    }

    /**
     * What the searches found, when the model would not say which of it to play.
     *
     * Not a set the model programmed and not pretending to be one: these are search results in the
     * order the tool answered, owned rows first, and the ONLY claim being made for them is that
     * every one came back from a query the model wrote out of the brief. That is a far stronger
     * claim than the floor beneath this can make, which seeds from what has already aired and so
     * answers a brief-switch with the previous programme's taste.
     *
     * It stays inside the chain's ordinary contract by naming records and deciding nothing:
     * `PickResolver` runs the dislike veto, the repeat window, the artist cooldown and the
     * per-artist cap over these exactly as over a chosen set, and looks up anything the library has
     * never held. So a duplicate or a banned record costs a slot and cannot reach the air, which is
     * the same bargain `SimilarSetGenerator` already makes and the reason nothing is filtered here.
     *
     * Spread across the artists searched for rather than taken from the top, and that is not tidiness.
     * The tool answers a search with around twenty rows, so a run that searched fifteen acts holds
     * three hundred, oldest search first, and the first `count` of them are the first two acts the
     * model looked up. A rock-and-roll replan on the live station searched fifteen acts in that order,
     * and rescued from the top it would have named twenty-four records by Chuck Berry and Little
     * Richard, of which the per-artist cap at the resolver keeps four. Nothing tops the batch back up after that, because the chain
     * counts names rather than survivors. So each artist gives one record in turn, at most the cap's
     * worth, and the searches the model made last count as much as the ones it made first.
     *
     * **Only the rows a search was FOR**, which is {@link SearchedRecords.matching}. Every artist in an
     * answer gets a turn here, so a stray in one answer is as good as a record the model searched for,
     * where the model itself would have skipped it. Measured on the live station, 2026-10-11: briefed
     * for heavy metal, the search for `Dio` answered by containment with "Radio Edit", "Audio Remix",
     * "Diopter" and "Dior", and the rescued hour aired Culture Beat, Pop Smoke and a run of house
     * remixes. Nothing matching is an empty answer, and the chain carries on as it would have.
     *
     * **A refill that handed the model a list draws from the list first** (`drawFromShortlist`). Every
     * line of it may air and none of it needed a search, so it is a better hour than the rows of the
     * two searches a listed refill is allowed; those are the fallback only when the draw is empty.
     */
    private rescue(inputs: SetInputs, why: string, list: readonly ShortlistEntry[] | undefined): TrackPick[] {
        if (list !== undefined) {
            const drawn = drawFromShortlist(list, inputs.count, inputs.rules.maxPerArtist, Math.random, inputs.energy);
            if (drawn.length > 0) {
                // Info for the reason the search rescue below says so: the failure was reported upstream.
                this.logger.info('director: the model went quiet, so the hour is drawn from the list it was handed', {
                    ...(inputs.brief === undefined ? {} : { brief: inputs.brief }),
                    why,
                    listed: list.length,
                    using: drawn.length,
                });
                return drawn;
            }
        }

        const matching = this.searched.matching();
        if (matching.length === 0) return [];

        const picks = spreadAcrossArtists(matching, inputs.count, inputs.rules.maxPerArtist);
        if (picks.length === 0) return [];

        // Info rather than warn: something went wrong upstream and it has already been reported
        // there, at the severity it deserved. This line is the recovery, and an operator reading it
        // wants to know the hour is on-brief rather than to be told twice that the model failed.
        this.logger.info('director: the model went quiet, so the hour is filled from what its own searches found', {
            ...(inputs.brief === undefined ? {} : { brief: inputs.brief }),
            why,
            shown: this.searched.size,
            matching: matching.length,
            using: picks.length,
        });

        return picks;
    }

    /**
     * The words the library answers to, as prompt lines, or nothing.
     *
     * Read per refill rather than held, on the same argument as {@link describeTaste} and with more
     * force: the vocabulary moves as the enrichment pass reaches records, so a station that just
     * catalogued an artist should be able to programme them on the next hour.
     *
     * The count rides in the text (`heavy metal (240)`) rather than being formatted in the prompt,
     * because the prompt half is a pure function and giving it a shape to render would make it own a
     * decision this side already made.
     *
     * `cleanOnly` is passed for the same reason `SetPromptSettings.cleanOnly` exists: a station that
     * may only play positively-clean copies must not be handed a style it cannot fill.
     *
     * ## The brief's own styles are shown however rare they are
     *
     * The commonest forty is the wrong list on its own, and one live refill is the whole argument:
     * briefed `jazz club bangers`, the model was shown forty styles with no jazz among them, decided
     * the library had none and answered with nothing at all — no search, no records, in two seconds.
     * The library holds 30 jazz records under a style ranked 49th of 762. Nine places.
     *
     * So the whole vocabulary is read and the brief picks out of it: a style whose name appears in
     * what the operator asked for is shown no matter where it ranks. That is the ONE question this
     * list exists to answer, and ranking is a poor proxy for it — popularity says what the station
     * plays most and the brief says what it is being asked for tonight.
     *
     * The match is deliberately the cheap direction: does the brief CONTAIN this style's name. It is
     * a closed set of genre words tested against one sentence, not a search, so the tokenizing
     * hazard that keeps `searchPlayable` on whole phrases does not arise — the worst case is that
     * "popular songs" surfaces `pop`, which is a style the library does hold.
     */
    private async describeStyles(brief: string | undefined): Promise<{ shown: string[]; total: number } | undefined> {
        let vocabulary: { style: string; records: number }[];
        try {
            vocabulary = await this.tracks.styleVocabulary(VOCABULARY_READ, demandsClean(advisoryPolicy(this.config)));
        } catch (error) {
            // Same trade as {@link describeTaste}: this makes a search better and enforces nothing,
            // so a read that failed costs the steering and never the set. The model falls back to
            // guessing a style word, which is what it did before this existed.
            this.logger.warn(`director: could not read the library's styles; programming without them (${errorText(error)})`);
            return undefined;
        }

        // The commonest, plus anything the brief actually named. `asked` goes in FRONT: a rare style
        // the operator asked for is the most useful line here and the last place it should be is at
        // the end of a list of forty, where a model reading for the gist will not reach it.
        const wanted = (brief ?? '').toLowerCase();
        const asked = wanted.length === 0 ? [] : vocabulary.filter(entry => wanted.includes(entry.style));
        const common = vocabulary.slice(0, STYLES_SHOWN).filter(entry => !asked.includes(entry));

        return {
            shown: [...asked, ...common].map(entry => `${entry.style} (${entry.records})`),
            // Everything the library has, not everything that was read: `VOCABULARY_READ` is a
            // ceiling on a query and the prompt's claim is about the LIBRARY. They are the same
            // number in practice and the distinction is what stops it quietly becoming a lie on a
            // station with a bigger catalogue than this one.
            total: vocabulary.length,
        };
    }

    /**
     * The operator's taste, as prompt lines, or nothing.
     *
     * Read per refill rather than held, like every other setting here: an operator who likes a
     * record now expects it to count on the next hour, not after a restart.
     *
     * A read that fails costs the steering and not the set. This is advice — the dislikes are
     * enforced in `PickResolver` from the ratings as they stand at resolution — so a station whose
     * catalog read threw still cannot air a forbidden record. Losing the whole refill over a list
     * that only makes it better would be the wrong trade.
     */
    private async describeTaste(): Promise<TastePrompt | undefined> {
        let taste: StationTaste;
        try {
            taste = await this.taste.taste(TASTE_SHOWN);
        } catch (error) {
            this.logger.warn(`director: could not read what the operator likes; programming without it (${errorText(error)})`);
            return undefined;
        }

        const named = (set: StationTaste['likedTracks']): string[] => set.shown.map(entry => `"${entry.title}" by ${entry.artist}`);
        return {
            likedArtists: taste.likedArtists.shown.map(entry => entry.name),
            dislikedArtists: taste.dislikedArtists.shown.map(entry => entry.name),
            likedTracks: named(taste.likedTracks),
            dislikedTracks: named(taste.dislikedTracks),
            ...(await this.describeListening(new Set(taste.likedArtists.shown.map(entry => entry.name.toLowerCase())))),
        };
    }

    /**
     * Who the operator plays at their providers, for marking the lines of a shortlist.
     *
     * Not filtered as {@link describeListening} is: `Shortlist` has already taken out anybody they
     * dislike, so a name it would remove matches no line. A read that fails costs the marks.
     */
    private async listeningOnAList(): Promise<{ listening: readonly string[]; recent: readonly string[] }> {
        const [listening, recent] = await Promise.all([
            this.listening.read().then(
                profile => profile?.artists ?? [],
                (error: unknown) => {
                    this.logger.warn(`director: could not read what the operator listens to; programming without it (${errorText(error)})`);
                    return [];
                },
            ),
            this.recentListening(),
        ]);
        return { listening, recent };
    }

    /** Who the operator played in the last few days. A read that fails costs this lean and nothing else. */
    private async recentListening(): Promise<string[]> {
        try {
            return await this.listening.recent();
        } catch (error) {
            this.logger.warn(`director: could not read what the operator played recently; programming without it (${errorText(error)})`);
            return [];
        }
    }

    /**
     * What the operator plays at their providers, less anybody they rated either way.
     *
     * Someone they disliked is dropped because a model told to lean toward them only wastes the pick
     * `PickResolver` will refuse, and someone they liked is already said more strongly. On the same
     * trade as {@link describeTaste}: a read that fails costs this lean and never the set.
     */
    private async describeListening(
        liked: ReadonlySet<string>,
    ): Promise<Pick<TastePrompt, 'recentArtists' | 'listeningArtists' | 'listeningStyles'>> {
        try {
            const [profile, recentNames] = await Promise.all([this.listening.read(), this.recentListening()]);

            // Each artist once, in the strongest list that holds them: liked, then lately, then the ranking.
            const recent = await this.taste.withoutDisliked(recentNames.filter(name => !liked.has(name.toLowerCase())));
            const shownLately = new Set([...liked, ...recent.map(name => name.toLowerCase())]);
            const artists = profile ? await this.taste.withoutDisliked(profile.artists.filter(name => !shownLately.has(name.toLowerCase()))) : [];

            return {
                ...(recent.length === 0 ? {} : { recentArtists: recent.slice(0, TASTE_SHOWN) }),
                ...(profile ? { listeningArtists: artists.slice(0, TASTE_SHOWN), listeningStyles: profile.genres } : {}),
            };
        } catch (error) {
            this.logger.warn(`director: could not read what the operator listens to; programming without it (${errorText(error)})`);
            return {};
        }
    }
}

/**
 * Where the answer's allowance went, for a log line or a capture.
 *
 * Both figures or neither, and both are optional at the source: a provider that counts reasoning
 * tokens reports them, one that only streams the reasoning gives characters, and one that does
 * neither leaves this empty rather than claiming a zero. A zero would be a lie of exactly the wrong
 * kind here — "the model did no thinking" is the reading that would send somebody looking at the
 * parser.
 */
function reasoningFields(usage: LlmUsage | undefined): Record<string, number> {
    if (usage === undefined) return {};

    return {
        ...(usage.reasoningTokens === undefined ? {} : { reasoningTokens: usage.reasoningTokens }),
        ...(usage.reasoningChars === undefined ? {} : { reasoningChars: usage.reasoningChars }),
    };
}

/**
 * The records the lineup already holds, as something a model can read.
 *
 * The keys are normalized for comparison and unreadable as prose, so what goes in the prompt is a
 * reconstruction rather than the key itself: `artist:title` is what `songKey` builds, and splitting
 * it back is exact because `normalizeKey` leaves the separator alone.
 *
 * A key that does not split is skipped rather than shown raw. It would still be a real record in
 * the model's context that no tool returned, which is the one thing this prompt is shaped to avoid,
 * and showing it mangled buys nothing.
 */
function describeAvoided(inputs: SetInputs): string[] {
    const described: string[] = [];

    for (const key of inputs.avoidSongKeys ?? []) {
        const separator = key.indexOf(':');
        if (separator <= 0 || separator === key.length - 1) continue;

        described.push(`"${key.slice(separator + 1)}" by ${key.slice(0, separator)}`);
    }
    return described;
}

/**
 * The artists a spacing set holds, as the prompt shows them: each key once, a joined credit in its
 * joined form ("yusuf / cat stevens") rather than also as the flattened key beside it.
 *
 * Keys rather than display names, as {@link describeAvoided} shows records: they are what the sets
 * carry, and a model reads "aphex twin" as Aphex Twin.
 */
export function describeHeldArtists(keys: Iterable<string>): string[] {
    const all = [...new Set(keys)].filter(key => key.length > 0);
    const flattened = new Set(all.filter(key => key.includes(ACT_SEPARATOR)).map(key => key.split(ACT_SEPARATOR).join(' ')));
    return all.filter(key => !flattened.has(key));
}

/**
 * Re-pick when the model put one artist on its own heels.
 *
 * The §1 rule, applied to the answer rather than to the tools. It is a REORDER and never a drop:
 * the model chose these records and dropping one for its neighbour's sake would cost the station a
 * track over something that a swap fixes.
 *
 * The same shape as `spaceArtists` in `rotation.rules.ts` and deliberately not that function, which
 * takes candidates carrying keys and a rating. Here there is nothing but a name yet — resolution
 * has not happened — so this works on the picks themselves. `PickResolver` spaces again afterwards
 * on what actually survived, which is the pass that has the final word.
 */
/** A pick's artist as the spacing rules compare it. */
const actOf = (pick: TrackPick): { artistKey: string; creditKey: string } => ({
    artistKey: artistKey([pick.artist]),
    creditKey: creditKey(pick.artist),
});

/** A pick with no reason, for a refill that was not asked for one. */
function withoutReason(pick: TrackPick): TrackPick {
    if (pick.pickedBecause === undefined) return pick;
    const { pickedBecause: _dropped, ...rest } = pick;
    return rest;
}

function spaceOwnArtists(picks: readonly TrackPick[]): TrackPick[] {
    const pending = [...picks];
    const spaced: TrackPick[] = [];
    let previous: { artistKey: string; creditKey: string } | undefined;

    while (pending.length > 0) {
        // The first pick by anyone other than whoever was just placed; the head when every
        // remaining record is by them, because nothing can be done about that and stalling is
        // worse. "Whoever" by `sameAct`, so an act inside a joined credit is the same somebody.
        const index = pending.findIndex(pick => previous === undefined || !sameAct(actOf(pick), previous));
        const [next] = pending.splice(index < 0 ? 0 : index, 1);

        spaced.push(next!);
        previous = actOf(next!);
    }
    return spaced;
}

/**
 * Up to `count` records, one per artist in turn, in the order the artists were first seen.
 *
 * Round-robin rather than {@link spaceOwnArtists}, because that function reorders a list it keeps
 * whole and this one CHOOSES: given more rows than it may hand back, which ones it keeps is the whole
 * question, and taking from the top keeps whoever was searched first. Each artist's own rows stay in
 * the order the search answered them, owned copies first, so an artist's first turn is the record the
 * library is likeliest to play.
 *
 * `maxPerArtist` is the resolver's cap, applied here so the slots go to records that will survive it
 * rather than being spent on ones it is certain to drop. Zero means the cap is off, as it does in
 * `ResolvedRules`, and then an artist with rows left keeps taking turns.
 *
 * Spaced as a side effect: consecutive picks are by different artists until only one has rows left.
 */
function spreadAcrossArtists(rows: readonly TrackPick[], count: number, maxPerArtist: number): TrackPick[] {
    const byArtist = new Map<string, TrackPick[]>();
    for (const row of rows) {
        const key = artistKey([row.artist]);
        const own = byArtist.get(key);
        if (own === undefined) byArtist.set(key, [row]);
        else own.push(row);
    }

    const spread: TrackPick[] = [];
    for (let turn = 0; maxPerArtist <= 0 || turn < maxPerArtist; turn++) {
        let took = false;
        for (const own of byArtist.values()) {
            if (spread.length >= count) return spread;
            const row = own[turn];
            if (row === undefined) continue;
            spread.push(row);
            took = true;
        }
        if (!took) break;
    }
    return spread;
}
