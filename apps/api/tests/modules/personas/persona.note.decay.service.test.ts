// The decay pass's own half: whether it runs, and what it tells the operator. Which notes the rule
// picks is a statement over two tables, proven against a real database when it was written and
// pinned clause by clause in `persona.notes.repository.test.ts`.

import { describe, expect, it, vi } from 'vitest';

import type { AppConfig } from '@maroonedsoftware/appconfig';
import type { Logger } from '@maroonedsoftware/logger';
import type { ActivityRecorder } from '../../../src/modules/activity/activity.recorder.js';
import type { PersonaNotesRepository, RestedNote } from '../../../src/modules/personas/persona.notes.repository.js';
import {
    PERSONA_NOTE_DECAY_KEY,
    PERSONA_NOTE_DECAY_MIN_DISLIKES,
    PersonaNoteDecayService,
} from '../../../src/modules/personas/persona.note.decay.service.js';

function build(values: Record<string, string>, rested: RestedNote[] = []) {
    const notes = { restDisliked: vi.fn(async (_min: number) => rested) };
    const activity = { record: vi.fn(async (_row: Record<string, unknown>) => undefined) };
    const config = { get: (key: string, fallback: unknown) => (key in values ? values[key] : fallback) } as unknown as AppConfig;
    const logger = { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() } as unknown as Logger;
    const service = new PersonaNoteDecayService(notes as unknown as PersonaNotesRepository, activity as unknown as ActivityRecorder, config, logger);
    return { service, notes, activity };
}

const note = (id: string, personaKey: string): RestedNote => ({ id, personaKey, kind: 'trait', disliked: 2, liked: 0 });

describe('PersonaNoteDecayService', () => {
    it('rests nothing on a fresh install, where the setting has never been written', async () => {
        const { service, notes } = build({});

        expect(await service.run()).toEqual([]);
        expect(notes.restDisliked).not.toHaveBeenCalled();
    });

    it('rests nothing with the setting stored as the string false', async () => {
        const { service, notes } = build({ [PERSONA_NOTE_DECAY_KEY]: 'false' });

        await service.run();

        expect(notes.restDisliked).not.toHaveBeenCalled();
    });

    it('asks for the notes the ratings say are not landing, at the two-dislike floor', async () => {
        const { service, notes } = build({ [PERSONA_NOTE_DECAY_KEY]: 'true' }, [note('n1', 'pirate')]);

        expect(await service.run()).toEqual([note('n1', 'pirate')]);
        expect(notes.restDisliked).toHaveBeenCalledWith(PERSONA_NOTE_DECAY_MIN_DISLIKES);
        expect(PERSONA_NOTE_DECAY_MIN_DISLIKES).toBe(2);
    });

    it('tells the feed once, with a count, when a character stopped using something', async () => {
        const { service, activity } = build({ [PERSONA_NOTE_DECAY_KEY]: 'on' }, [note('n1', 'pirate'), note('n2', 'pirate'), note('n3', 'owl')]);

        await service.run();

        expect(activity.record).toHaveBeenCalledOnce();
        expect(activity.record.mock.calls[0]![0]).toMatchObject({ kind: 'persona.notesRested', data: { rested: 3, characters: 2 } });
    });

    it('says nothing to the feed on a night nothing was rested', async () => {
        const { service, activity } = build({ [PERSONA_NOTE_DECAY_KEY]: 'true' });

        await service.run();

        expect(activity.record).not.toHaveBeenCalled();
    });
});
