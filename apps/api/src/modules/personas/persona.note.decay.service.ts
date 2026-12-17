import { Injectable } from 'injectkit';
import { AppConfig } from '@maroonedsoftware/appconfig';
import { Logger } from '@maroonedsoftware/logger';
import { ActivityRecorder } from '#modules/activity/activity.recorder.js';
import { settingIsOn } from '#modules/shared/setting.flags.js';
import { PersonaNotesRepository, type RestedNote } from './persona.notes.repository.js';

/** The switch. Under `personas`, because it needs no model: it reads ratings and nothing else. */
export const PERSONA_NOTE_DECAY_KEY = 'personas.noteDecay';

/**
 * OFF, and the reason is the product rather than caution: a character changing on its own is
 * something an operator opts into, not the behaviour of a fresh install. The rule is inert on a
 * station that has never rated anything as well, so this is the second of two locks.
 */
export const PERSONA_NOTE_DECAY_DEFAULT = false;

/**
 * How many disliked breaks it takes before a note can rest.
 *
 * Two, because one is an operator disliking a break for some reason that had nothing to do with the
 * note in it, and a break carries up to ten notes. The other half of the rule (more dislikes than
 * likes) is what lets a note that lands most of the time survive a bad night.
 */
export const PERSONA_NOTE_DECAY_MIN_DISLIKES = 2;

/**
 * Soft decay for a character's notebook: the notes the operator's ratings say are not landing stop
 * being read into breaks.
 *
 * ## Why this shape, of the three #25 named
 *
 * A half-life on `last_used_at` decays nothing useful here: `forPrompt` hands out the least recently
 * used notes first, so every note comes round and a note's age since use says how big the pool is,
 * not whether the note is any good. Re-deriving the whole set every night turns an append into a
 * diff and has to protect every operator mark from it. The third shape, eviction on what did not
 * land, is the one that reads an opinion rather than a proxy, and the opinion already exists: break
 * ratings, joined to the notes each rated attempt carried.
 *
 * ## What it is not
 *
 * Not a delete: a rested note is still in the notebook, still `active` to the console, the unique
 * index and a rollback, and an operator can wake it. Not a rejection either, which is the operator's
 * verdict. And not an "already said, do not repeat" line: nothing is added to a prompt, a rested note
 * is simply not read into one, so the model is never told what it may not say.
 */
@Injectable()
export class PersonaNoteDecayService {
    constructor(
        private readonly notes: PersonaNotesRepository,
        private readonly activity: ActivityRecorder,
        private readonly config: AppConfig,
        private readonly logger: Logger,
    ) {}

    /** One pass over every character's notebook. Answers what it rested, empty with the setting off. */
    async run(): Promise<RestedNote[]> {
        // Read per pass rather than held, so an operator turning it on gets it on the next run.
        if (!settingIsOn(this.config, PERSONA_NOTE_DECAY_KEY, PERSONA_NOTE_DECAY_DEFAULT)) return [];

        const rested = await this.notes.restDisliked(PERSONA_NOTE_DECAY_MIN_DISLIKES);
        if (rested.length === 0) return rested;

        const characters = new Set(rested.map(note => note.personaKey)).size;
        this.logger.info('personas: rested notes the ratings say are not landing', {
            rested: rested.length,
            characters,
            notes: rested.map(note => ({ id: note.id, persona: note.personaKey, disliked: note.disliked, liked: note.liked })),
        });

        // One row with a count, on the distil pass's rule beside it: the feed is where an operator
        // learns a character changed without them, and that is news every time it happens.
        void this.activity.record({
            module: 'director',
            kind: 'persona.notesRested',
            detail:
                rested.length === 1
                    ? 'The station stopped using one note in a character’s notebook, because the breaks it was in were disliked. It is still there to wake.'
                    : `The station stopped using ${rested.length} notes in its characters’ notebooks, because the breaks they were in were disliked. They are still there to wake.`,
            data: { rested: rested.length, characters },
        });

        return rested;
    }
}
