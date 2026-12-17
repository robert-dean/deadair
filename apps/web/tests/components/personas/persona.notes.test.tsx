// The notebook panel's one decay-shaped promise: a note the station rested is drawn apart from the
// notes in use, says why it is there, and has one way back that wakes it.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PersonaNote } from '@deadair/sdk';

import { PersonaNotesPanel } from '../../../src/components/personas/persona.notes';
import { render, screen, setupUser, waitFor } from '../../utils/render';

const listPersonaNotes = vi.fn();
const setPersonaNoteState = vi.fn();

vi.mock('../../../src/api/client', () => ({
    sdk: {
        personas: {
            listPersonaNotes: (...args: unknown[]) => listPersonaNotes(...args),
            setPersonaNoteState: (...args: unknown[]) => setPersonaNoteState(...args),
            writePersonaNote: vi.fn(),
            updatePersonaNote: vi.fn(),
            deletePersonaNote: vi.fn(),
        },
    },
}));

afterEach(() => {
    listPersonaNotes.mockReset();
    setPersonaNoteState.mockReset();
});

const note = (over: Partial<PersonaNote> = {}): PersonaNote => ({
    id: 'n1',
    kind: 'trait',
    note: 'calls the listener a shipmate',
    state: 'active',
    origin: 'model',
    sourceQuote: 'Ahoy, shipmates.',
    createdAt: '2026-12-01T00:00:00Z',
    ...over,
});

describe('the notebook panel', () => {
    it('keeps a rested note out of the notes in use, under its own heading with the reason', async () => {
        listPersonaNotes.mockResolvedValue({
            personaId: 'p1',
            notes: [
                note({ id: 'n1', note: 'says ahoy' }),
                note({ id: 'n2', note: 'calls the listener a shipmate', restedAt: '2026-12-16T03:41:00Z' }),
            ],
        });

        render(<PersonaNotesPanel personaId="p1" />);

        expect(await screen.findByText('Resting')).toBeInTheDocument();
        expect(screen.getByText(/disliked more of the breaks they were in/)).toBeInTheDocument();
        expect(screen.getByText('says ahoy')).toBeInTheDocument();
        expect(screen.getAllByRole('button', { name: 'Use again' })).toHaveLength(1);
    });

    it('wakes a rested note by setting it active again', async () => {
        listPersonaNotes.mockResolvedValue({ personaId: 'p1', notes: [note({ restedAt: '2026-12-16T03:41:00Z' })] });
        setPersonaNoteState.mockResolvedValue({ personaId: 'p1', notes: [note()] });
        const user = setupUser();

        render(<PersonaNotesPanel personaId="p1" />);
        await user.click(await screen.findByRole('button', { name: 'Use again' }));

        await waitFor(() => expect(setPersonaNoteState).toHaveBeenCalledWith('p1', 'n1', { state: 'active' }));
    });

    it('draws no resting section while nothing is resting', async () => {
        listPersonaNotes.mockResolvedValue({ personaId: 'p1', notes: [note()] });

        render(<PersonaNotesPanel personaId="p1" />);

        expect(await screen.findByText('calls the listener a shipmate')).toBeInTheDocument();
        expect(screen.queryByText('Resting')).not.toBeInTheDocument();
    });
});
