// Making a voice from the console: the card offers only what the plugins say they can make, sends
// what the contract takes, and hands back the engine voice's name with the way to put it on the air.

import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VoiceMaking } from '@deadair/sdk';

import { placesOf, VoiceMakingCard } from '../../../src/components/voices/voice.making.card';
import { render, screen, setupUser, waitFor } from '../../utils/render';

const listVoiceMaking = vi.fn();
const uploadVoiceClip = vi.fn();
const blendVoices = vi.fn();

vi.mock('../../../src/api/client', () => ({
    sdk: {
        render: {
            listVoiceMaking: (...args: unknown[]) => listVoiceMaking(...args),
            uploadVoiceClip: (...args: unknown[]) => uploadVoiceClip(...args),
            blendVoices: (...args: unknown[]) => blendVoices(...args),
        },
    },
}));

// The plugin link is a router Link, and this card is drawn here without a router.
vi.mock('@tanstack/react-router', () => ({
    Link: ({ to, params, children, ...props }: { to?: string; params?: { id: string }; children?: ReactNode }) => (
        <a href={to?.replace('$id', params?.id ?? '')} {...props}>
            {children}
        </a>
    ),
}));

afterEach(() => {
    for (const mock of [listVoiceMaking, uploadVoiceClip, blendVoices]) mock.mockReset();
});

const KOKORO: VoiceMaking = {
    plugins: [
        {
            pluginId: 'kokoro',
            name: 'Kokoro',
            speaking: true,
            engines: [{ label: 'Kokoro', blends: { voices: ['af_bella', 'af_sky'], named: false } }],
        },
    ],
};

const CHATTERBOX: VoiceMaking = {
    plugins: [{ pluginId: 'chatterbox', name: 'Chatterbox', speaking: true, engines: [{ label: 'Chatterbox', clips: { formats: ['wav', 'mp3'] } }] }],
};

describe('placesOf', () => {
    it('lists the speaking plugin first, and names the plugin only when there is more than one', () => {
        const places = placesOf([
            { pluginId: 'b', name: 'Bee', speaking: false, engines: [{ label: 'one', clips: { formats: ['wav'] } }] },
            { pluginId: 'a', name: 'Ay', speaking: true, engines: [{ engine: 'x', label: 'X', clips: { formats: ['wav'] } }] },
        ]);

        expect(places.map(place => place.label)).toEqual(['Ay: X', 'Bee: one']);
        expect(places[0]!.key).toBe('a/x');
    });

    it('leaves out an engine that can make nothing', () => {
        expect(placesOf([{ pluginId: 'a', name: 'Ay', speaking: true, engines: [{ label: 'X' }] }])).toEqual([]);
    });
});

describe('VoiceMakingCard', () => {
    it('draws nothing when no plugin can make a voice', async () => {
        listVoiceMaking.mockResolvedValue({ plugins: [] });
        render(<VoiceMakingCard />);

        await waitFor(() => expect(listVoiceMaking).toHaveBeenCalled());
        expect(screen.queryByText('Make a voice')).not.toBeInTheDocument();
    });

    it('sends a blend of the voices picked, and says the result is a recipe for the voice table', async () => {
        listVoiceMaking.mockResolvedValue(KOKORO);
        blendVoices.mockResolvedValue({ pluginId: 'kokoro', voice: { voice: 'af_bella(2)+af_sky(1)' } });
        const user = setupUser();
        render(<VoiceMakingCard />);

        expect(await screen.findByText('Make a voice')).toBeInTheDocument();
        expect(screen.getByText(/the voice table holds it as written/)).toBeInTheDocument();

        await user.type(screen.getByLabelText(/^Name/), 'warm');
        await user.click(screen.getAllByLabelText('Voice 1 of the blend')[0]!);
        await user.click(await screen.findByRole('option', { name: 'af_bella' }));
        const weight = screen.getByLabelText('Weight of voice 1');
        await user.clear(weight);
        await user.type(weight, '2');
        await user.click(screen.getAllByLabelText('Voice 2 of the blend')[0]!);
        await user.click(await screen.findByRole('option', { name: 'af_sky' }));
        await user.click(screen.getByRole('button', { name: 'Make it' }));

        await waitFor(() =>
            expect(blendVoices).toHaveBeenCalledWith({
                pluginId: 'kokoro',
                name: 'warm',
                parts: [
                    { voice: 'af_bella', weight: 2 },
                    { voice: 'af_sky', weight: 1 },
                ],
            }),
        );
        expect(await screen.findByText('af_bella(2)+af_sky(1)')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: "Kokoro's voice table" })).toHaveAttribute('href', '/plugins/kokoro');
    });

    it('refuses a name the server would refuse, before sending it', async () => {
        listVoiceMaking.mockResolvedValue(CHATTERBOX);
        const user = setupUser();
        render(<VoiceMakingCard />);

        await user.type(await screen.findByLabelText(/^Name/), 'two words');

        expect(screen.getByText(/Start with a letter or digit/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Make it' })).toBeDisabled();
    });

    it('offers the formats the engine takes', async () => {
        listVoiceMaking.mockResolvedValue(CHATTERBOX);
        render(<VoiceMakingCard />);

        expect(await screen.findByText(/Takes wav, mp3, up to 25 MB/)).toBeInTheDocument();
        expect(screen.queryByText('A blend')).not.toBeInTheDocument();
    });
});
