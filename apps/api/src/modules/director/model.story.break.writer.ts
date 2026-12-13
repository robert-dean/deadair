import { Injectable } from 'injectkit';
import { AppConfig } from '@maroonedsoftware/appconfig';
import { Logger } from '@maroonedsoftware/logger';
import { stationPromptSettings } from './prompt.settings.js';
import { LlmService } from '#modules/llm/llm.service.js';
import { type PromptSettings } from './break.prompt.js';
import { permittedYears, shownWithoutRecent } from './break.answer.guard.js';
import { resolveStoryWords } from './break.words.js';
import { timeClaimFor } from './clock.words.js';
import { BreakWriter, type BreakWriteRequest, type WriteDetail, type WrittenBreak } from './break.writer.js';
import { writeWithModel } from './model.break.write.js';
import { MODEL_WRITER } from './model.talk.break.writer.js';
import { STORY_KIND, STORY_SHAPE } from './story.break.writer.js';

/**
 * A model TELLING one of the presenter's stories, with the story itself underneath it.
 *
 * Registered ahead of `StoryBreakWriter` for the reason every model binding here is, but what it
 * earns is unusual and worth stating: the floor beneath this one is not a template, it is the
 * operator's own prose. So a station with no model still tells the story — it just reads it the same
 * way every time, in the words it was written in.
 *
 * What the model adds is the TELLING. The same night sounds different when it is nine in the
 * morning, when the record coming up is one the character has an opinion about, and when a regular
 * listener has heard it twice already; all three of those are in the prompt and none of them can be
 * in a stored sentence. That is why this binding exists and why its bar for declining is the
 * ordinary one rather than the bulletin's.
 *
 * How it is bounded is `ModelTalkBreakWriter`'s, imported rather than restated so the two cannot
 * drift, and it shares `llm.breakWriter` with the other bindings because an operator turning the
 * model on is saying the station may use one to talk.
 *
 * It declines outright when there is no story, exactly as the floor does: a model asked to fill a
 * story slot with nothing in it would invent a past for the character, which is the one thing this
 * kind must never do unattended.
 */
@Injectable()
export class ModelStoryBreakWriter extends BreakWriter {
    readonly kind = STORY_KIND;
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

        // Before the model is asked anything, and for the bulletin's reason exactly: having no
        // substrate is a reason to say nothing rather than a reason to make something up. A model
        // asked for a story with none in the prompt writes the character a past nobody approved.
        if (request.story === undefined) return undefined;

        // The station's own ceiling for this kind, read once and used twice: what the model is told
        // and what `readAnswer` cuts at have to be the same number, or a story is asked for at a
        // hundred and twenty words and refused at forty in silence.
        //
        // Both numbers now come off `maxWordsFor` rather than off this one, because `STORY_SHAPE`
        // offers a latitude: at the default ceiling the rung raises nothing, and on a station that
        // pulled `rotation.storyWords` down it does. Held in a `settings` object for that reason,
        // exactly as the talk break holds one.
        const settings: PromptSettings = {
            ...stationPromptSettings(this.config, request),
            maxWords: resolveStoryWords(this.config),
            ...(request.persona === undefined ? {} : { persona: request.persona }),
            ...(request.notebook === undefined ? {} : { notebook: request.notebook }),
            ...(request.reactions === undefined ? {} : { reactions: request.reactions }),
            story: request.story,
        };

        // The dialect is REQUIRED here, unlike a bulletin's: a story is the character talking about
        // its own life, so a script that came back in flat announcer English is not a plainer version
        // of this break, it is a different break. The floor under it is the operator's own prose,
        // which cannot fail the check.
        const outcome = await writeWithModel(
            { llm: this.llm, config: this.config, logger: this.logger },
            {
                request,
                settings,
                shape: STORY_SHAPE,
                guard: messages => ({
                    // The one record this kind is shown, so a script that says it has already played is
                    // refused rather than aired: "Lovefool just slid into the mix" ahead of Lovefool. See
                    // `misCuedIn`.
                    ...(request.next === undefined ? {} : { cues: { next: request.next } }),
                    // The talk break's own guard, carried over: `STORY_SHAPE` never shows a previous record
                    // (`showsPrevious: false`), so the only one a story is ever handed is `request.next`, and
                    // `recent` is stripped out of the prompt before it reaches `shown` for `permittedYears`'
                    // own reason: a year another writer invented is quoted back into this prompt's "You said
                    // these recently" block too. See `ModelTalkBreakWriter.write`.
                    years: permittedYears([request.next], request.moment, shownWithoutRecent(messages, request.recent)),
                }),
                purpose: { noModel: 'tell a story with', nothing: 'tell as a story' },
                context: { story: request.story.title },
            },
        );
        this.lastDetail = outcome.detail;
        if (outcome.written === undefined) return undefined;
        const { script, guard } = outcome.written;
        const claimsTime = timeClaimFor(script, guard.language, request.clock, request.dayPart, request.weekday);

        return {
            script,
            // The story's own handle, as the floor uses. Never the first words of the script: a
            // running order reading "You saw three lights over the desert…" tells an operator what
            // was said and not which story it was.
            label: request.story.title,
            // The deterministic story writer's reason exactly: the title is the story's own.
            listenerLabel: request.story.title,
            // The floor's reason too: this whole shape exists to TELL the story, `stories: 'told'`
            // rather than `offered`, so a break that got this far told it. No read-back, because
            // there was never an option to leave it alone.
            toldStory: true,
            // Told what plays next means allowed to name it, so assume it did — over-stamping costs
            // a break the order drifted under, which is the safe direction. Unlike the floor, which
            // says nothing about the record at all.
            claimsNext: request.next !== undefined,
            ...(claimsTime === undefined ? {} : { claimsTime }),
        };
    }
}
