// The one switch for soft decay. Pinned: a fresh install reads as off, a stored string is read the way
// the station reads it (so 'false' is off, not truthy), and flipping it sends exactly its own key.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StationSettings } from '@deadair/sdk';

import { NoteDecayPanel } from '../../../src/components/personas/note.decay.panel';
import { render, screen, setupUser, waitFor } from '../../utils/render';

const getSettings = vi.fn();
const updateSettings = vi.fn();

vi.mock('../../../src/api/client', () => ({
    sdk: {
        settings: {
            getSettings: () => getSettings(),
            updateSettings: (...args: unknown[]) => updateSettings(...args),
        },
    },
}));

afterEach(() => {
    getSettings.mockReset();
    updateSettings.mockReset();
});

const settingsOf = (values: Record<string, unknown>): StationSettings => ({
    descriptors: [{ group: 'personas', key: 'personas.noteDecay', label: 'Let characters stop using notes', type: 'boolean', default: false }],
    values,
    configured: {},
    derived: {},
});

const theSwitch = async () => await screen.findByRole('switch', { name: /Let characters stop using notes that are not landing/ });

describe('NoteDecayPanel', () => {
    it('reads as off on a fresh install', async () => {
        getSettings.mockResolvedValue(settingsOf({}));

        render(<NoteDecayPanel />);

        await waitFor(async () => expect(await theSwitch()).not.toBeDisabled());
        expect(await theSwitch()).not.toBeChecked();
    });

    it('reads the string false as off and the string true as on', async () => {
        getSettings.mockResolvedValue(settingsOf({ 'personas.noteDecay': 'false' }));
        const { unmount } = render(<NoteDecayPanel />);
        await waitFor(async () => expect(await theSwitch()).not.toBeDisabled());
        expect(await theSwitch()).not.toBeChecked();
        unmount();

        getSettings.mockResolvedValue(settingsOf({ 'personas.noteDecay': 'true' }));
        render(<NoteDecayPanel />);
        await waitFor(async () => expect(await theSwitch()).toBeChecked());
    });

    it('saves its own key, and only that, when flipped', async () => {
        getSettings.mockResolvedValue(settingsOf({}));
        updateSettings.mockResolvedValue(settingsOf({ 'personas.noteDecay': 'true' }));
        const user = setupUser();

        render(<NoteDecayPanel />);
        await waitFor(async () => expect(await theSwitch()).not.toBeDisabled());
        await user.click(await theSwitch());

        await waitFor(() => expect(updateSettings).toHaveBeenCalledWith({ values: { 'personas.noteDecay': true } }));
    });
});
