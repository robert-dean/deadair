import { Container, Injectable } from 'injectkit';
import { JobContext } from '@maroonedsoftware/jobbroker';
import { Logger } from '@maroonedsoftware/logger';
import { PlainJob } from '#modules/jobs/plain.job.js';
import { withRunBudget } from '#modules/jobs/run.budget.js';
import { errorText } from '#modules/shared/error.text.js';
import { PersonaDistilService } from './persona.distil.service.js';
import { PersonaNoteDecayService } from './persona.note.decay.service.js';

/**
 * How long a run may keep reading before it stops.
 *
 * Sized for a station with a full roster: nineteen characters at two generations each against one
 * self-hosted model slot is minutes rather than seconds. Whatever is left is picked up tomorrow —
 * each character moves its own watermark, so stopping is always legal and never loses a window
 * already read.
 */
export const RUN_BUDGET_MS = 10 * 60 * 1000;

/**
 * The nightly pass that reads each character's own breaks back to it, and rests the notes its
 * ratings say are not landing (`PersonaNoteDecayService`).
 *
 * A plain `Job` rather than a `TransactionalJob`, following `FactExtractionJob`: this is a walk over
 * several characters and each settles on its own, so wrapping the pass would hold one snapshot open
 * for its whole length and undo every character read before a failure on the last.
 *
 * **It must run before `render.prune_script_history`**, which is the one scheduling fact here that is
 * not a preference: the sweep deletes the material this reads, so a pass ordered after it on a
 * station with a short retention would find a window that had already been thrown away. See the
 * crons in `job.mappings.ts`, which state both times.
 */
@Injectable()
export class PersonaDistilJob extends PlainJob {
    constructor(
        private readonly distil: PersonaDistilService,
        private readonly decay: PersonaNoteDecayService,
        context: JobContext,
        container: Container,
        logger: Logger,
    ) {
        super(context, container, logger);
    }

    protected async execute(_payload?: object, signal?: AbortSignal): Promise<void> {
        // The decay pass first, and in this job for the distil pass's own reason: it reads ratings,
        // which `render.prune_script_history` sweeps with their attempts. Before the distil pass, so
        // a slow model cannot spend the run budget it needs. Best-effort: a failure here costs one
        // night's decay and never the pass that follows.
        await this.decay
            .run()
            .catch(error => this.logger.warn(`personas: could not rest notes the ratings say are not landing (${errorText(error)})`));

        const { result, outOfTime } = await withRunBudget(RUN_BUDGET_MS, signal, async stop => await this.distil.run(stop));

        // Quiet when there was nothing to do, which is every run on a station with the setting off,
        // no model, or nothing new said since yesterday. A line per night saying "read nothing" is a
        // log nobody reads.
        if (result.read > 0 || result.failed > 0) {
            this.logger.info('persona notes pass', { job: this.context.id, ...result, outOfTime });
        }
    }
}
