// The settings page is the first surface for keys that were psql-only, so what matters is that it
// is honest about two things: a secret is never displayed, and a save sends only the section the
// operator actually touched. The second is what keeps one card's button from clearing another
// card's settings, and neither is visible from the API side alone.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { SdkError } from '@deadair/sdk';
import type { StationSettings } from '@deadair/sdk';

import { SettingsGroupPage, SettingsSectionPage } from '../../../src/components/settings/settings.page';
import { SETTINGS_SECTIONS } from '../../../src/components/settings/settings.shell';
import { render, screen, setupUser, waitFor } from '../../utils/render';

const getSettings = vi.fn();
const updateSettings = vi.fn();
// The page also draws the disk card, which is a read of its own. Stubbed to nothing here rather
// than left undefined, so this file's failures are about settings and not about a card it happens
// to contain — `storage.card.test.tsx` is where that one is pinned.
const readStorage = vi.fn(async () => ({ readAt: '2026-08-16T13:43:48.367Z', totalFiles: 0, totalBytes: 0, stores: [] }));

// Only the blocker is stubbed; the rest of the router stays real, because the page imports `Link`
// through the section list without rendering it. `useBlocker` is the one hook that reaches for a
// router instance, and there is none under this render.
const useBlocker = vi.fn((_options: unknown) => ({ status: 'idle' as const }));

vi.mock('@tanstack/react-router', async importOriginal => ({
    ...(await importOriginal<typeof import('@tanstack/react-router')>()),
    useBlocker: (options: unknown) => useBlocker(options),
}));

/** What the guard was last told, which is the page's answer to "is anything unsaved here". */
const guarding = (): boolean => {
    const options = useBlocker.mock.calls.at(-1)?.[0] as { disabled?: boolean } | undefined;
    return options?.disabled === false;
};

vi.mock('../../../src/api/client', () => ({
    sdk: {
        settings: {
            getSettings: (...args: unknown[]) => getSettings(...args),
            updateSettings: (...args: unknown[]) => updateSettings(...args),
        },
        storage: {
            readStorage: () => readStorage(),
        },
    },
}));

// Sign-in and security draws four cards beside its form, each with reads of its own and a test file
// of its own. Stubbed to their names here, because what this file pins is where they go.
vi.mock('../../../src/components/settings/security.card', () => ({ SecurityCard: () => <p>factors card</p> }));
vi.mock('../../../src/components/settings/api.keys.card', () => ({ ApiKeysCard: () => <p>keys card</p> }));
vi.mock('../../../src/components/settings/signed.in.devices.card', () => ({ SignedInDevicesCard: () => <p>devices card</p> }));
vi.mock('../../../src/components/settings/connected.apps.card', () => ({ ConnectedAppsCard: () => <p>connected apps card</p> }));
vi.mock('../../../src/components/settings/chat.accounts.card', () => ({ ChatAccountsCard: () => <p>chat accounts card</p> }));
vi.mock('../../../src/components/settings/oauth.clients.card', () => ({ OAuthClientsCard: () => <p>registered apps card</p> }));

afterEach(() => {
    getSettings.mockReset();
    updateSettings.mockReset();
    useBlocker.mockClear();
});

const SETTINGS: StationSettings = {
    descriptors: [
        { group: 'station', key: 'stream.title', label: 'Station name', type: 'string', default: 'Deadair' },
        { group: 'stream', key: 'stream.bitrate', label: 'Bitrate (kbps)', type: 'string', default: '128' },
        { group: 'mail', key: 'mail.host', label: 'SMTP server', type: 'string', default: '' },
        { group: 'mail', key: 'mail.password', label: 'Password', type: 'secret' },
        { group: 'breaks', key: 'rotation.breakEveryMinutes', label: 'Minutes between breaks', type: 'number', default: 15 },
        {
            group: 'playout',
            key: 'playout.airMode',
            label: 'What puts the station on air',
            type: 'select',
            default: 'audience',
            options: [
                { value: 'audience', label: 'Only while somebody is listening' },
                { value: 'always', label: 'Whenever there is a running order' },
            ],
        },
    ],
    values: {
        'stream.title': 'Old FM',
        'stream.bitrate': '192',
        'mail.host': 'smtp.example.org',
        'rotation.breakEveryMinutes': 15,
        'playout.airMode': 'audience',
    },
    configured: { 'mail.password': true },
    derived: {},
};

const settingsOf = (overrides: Partial<StationSettings> = {}): StationSettings => ({ ...SETTINGS, ...overrides });

describe('SettingsSectionPage', () => {
    it('draws the section it was asked for, with the stored values in it', async () => {
        getSettings.mockResolvedValue(settingsOf());

        render(<SettingsSectionPage section="station" />);

        expect(await screen.findByRole('heading', { name: 'Station' })).toBeInTheDocument();
        expect(screen.getByLabelText('Station name')).toHaveValue('Old FM');
    });

    it('draws only that section, where it used to draw every one of them', async () => {
        // The whole of the split, asserted once: one `GET /settings` still answers for all of them,
        // so a page that filtered nothing would look identical until an operator scrolled.
        getSettings.mockResolvedValue(settingsOf());

        render(<SettingsSectionPage section="station" />);

        await screen.findByLabelText('Station name');
        expect(screen.queryByLabelText('Minutes between breaks')).not.toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: 'Breaks' })).not.toBeInTheDocument();
    });

    // Station used to be every one of these under one save: identity, streams, housekeeping and
    // four passwords together. The bitrate is `stream` now and the station's own name stays where it
    // was — this is the split's one behavioural claim, pinned directly rather than trusted to follow
    // from the section-filter case above, which never had two groups sharing a descriptor list to
    // tell apart.
    it('keeps the bitrate on Stream and the station’s own name on Station', async () => {
        getSettings.mockResolvedValue(settingsOf());

        render(<SettingsSectionPage section="stream" />);

        expect(await screen.findByLabelText('Bitrate (kbps)')).toHaveValue('192');
        expect(screen.queryByLabelText('Station name')).not.toBeInTheDocument();
    });

    it('hands the form what an empty setting works out to', async () => {
        // The station works these out, because two of the three come from the environment it was
        // deployed with and one from the server's clock. How the form DRAWS one is
        // `config.fields.derived.test.tsx`; what is pinned here is that the page passes it on, which
        // is the one link in the chain that is a single prop and would go unnoticed.
        getSettings.mockResolvedValue(
            settingsOf({
                descriptors: [{ group: 'stream', key: 'stream.publicUrl', label: 'Public URL', type: 'url', default: '' }],
                values: { 'stream.publicUrl': '' },
                derived: { 'stream.publicUrl': 'https://radio.example' },
            }),
        );

        render(<SettingsSectionPage section="stream" />);

        expect(await screen.findByLabelText('Public URL')).toHaveAttribute('placeholder', 'https://radio.example');
        expect(screen.getByText('Using https://radio.example while this is empty.')).toBeInTheDocument();
    });

    it('never puts a stored secret on the screen', async () => {
        // The API reports one as a boolean and no more, and this is the surface where forgetting
        // that would print a mail password into somebody's browser.
        getSettings.mockResolvedValue(settingsOf());

        render(<SettingsSectionPage section="mail" />);

        const secret = await screen.findByLabelText('Password');
        expect(secret).toHaveValue('');
        expect(screen.getByText('Stored — leave blank to keep it.')).toBeInTheDocument();
    });

    it('sends only the section that was saved', async () => {
        // Each card saves on its own, and the API write is partial. If a card submitted the whole
        // page, saving the station's name would also rewrite every break rule.
        getSettings.mockResolvedValue(settingsOf());
        updateSettings.mockResolvedValue(settingsOf());
        render(<SettingsSectionPage section="breaks" />);
        const user = setupUser();
        await user.type(await screen.findByLabelText('Minutes between breaks'), '5');

        await user.click(screen.getByRole('button', { name: 'Save breaks' }));

        await waitFor(() => {
            expect(updateSettings).toHaveBeenCalledTimes(1);
        });
        const sent = (updateSettings.mock.calls[0]?.[0] as { values: Record<string, unknown> }).values;
        expect(Object.keys(sent)).toEqual(['rotation.breakEveryMinutes']);
    });

    // The guard is the page's, not a section's: every section is its own form with its own save, so
    // one being clean says nothing about the others and a single flag would answer for all of them.
    it('does not guard a page where nothing has been typed', async () => {
        getSettings.mockResolvedValue(settingsOf());
        render(<SettingsSectionPage section="station" />);
        await screen.findByLabelText('Station name');

        expect(guarding()).toBe(false);
    });

    it('guards the page as soon as one section holds an unsaved edit, and stops once it is saved', async () => {
        getSettings.mockResolvedValue(settingsOf());
        updateSettings.mockResolvedValue(settingsOf());
        render(<SettingsSectionPage section="station" />);
        const user = setupUser();
        await user.type(await screen.findByLabelText('Station name'), '!');

        await waitFor(() => {
            expect(guarding()).toBe(true);
        });

        await user.click(screen.getByRole('button', { name: 'Save station' }));

        // `resetDirty` after a successful save is what puts it back, so an operator who saved and
        // then navigated would otherwise be asked about an edit that is already stored.
        await waitFor(() => {
            expect(guarding()).toBe(false);
        });
    });

    // A section only ever edits values already stored, so a Save with nothing to save is a control
    // that does nothing. The bar appears with the first edit and goes with the save or a discard.
    it('offers saving only once something is unsaved', async () => {
        getSettings.mockResolvedValue(settingsOf());
        render(<SettingsSectionPage section="station" />);
        const user = setupUser();
        const input = await screen.findByLabelText('Station name');

        expect(screen.queryByRole('button', { name: 'Save station' })).not.toBeInTheDocument();
        expect(screen.queryByRole('region', { name: 'Unsaved changes' })).not.toBeInTheDocument();

        await user.type(input, '!');

        expect(screen.getByRole('region', { name: 'Unsaved changes' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Save station' })).toBeInTheDocument();
    });

    it('discards an edit back to what is stored, and stops guarding the page', async () => {
        getSettings.mockResolvedValue(settingsOf());
        render(<SettingsSectionPage section="station" />);
        const user = setupUser();
        const input = await screen.findByLabelText('Station name');
        await user.type(input, '!');
        await waitFor(() => {
            expect(guarding()).toBe(true);
        });

        await user.click(screen.getByRole('button', { name: 'Discard' }));

        expect(input).toHaveValue('Old FM');
        expect(screen.queryByRole('region', { name: 'Unsaved changes' })).not.toBeInTheDocument();
        await waitFor(() => {
            expect(guarding()).toBe(false);
        });
        expect(updateSettings).not.toHaveBeenCalled();
    });

    // Marking a stored secret for removal is an edit the form's own values cannot see, so a discard
    // that only reset the values would leave the credential still marked to be erased.
    it('discards a stored secret marked for removal along with the typed edits', async () => {
        getSettings.mockResolvedValue(settingsOf());
        render(<SettingsSectionPage section="mail" />);
        const user = setupUser();
        await screen.findByLabelText('Password');

        await user.click(screen.getByRole('button', { name: 'Clear the stored value' }));
        expect(screen.getByRole('region', { name: 'Unsaved changes' })).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Discard' }));

        expect(screen.getByText('Stored — leave blank to keep it.')).toBeInTheDocument();
        expect(screen.queryByRole('region', { name: 'Unsaved changes' })).not.toBeInTheDocument();
    });

    it('leaves an untouched secret out of the submission entirely', async () => {
        // So an operator can move the station to a new mail server without retyping its password.
        getSettings.mockResolvedValue(settingsOf());
        updateSettings.mockResolvedValue(settingsOf());
        render(<SettingsSectionPage section="mail" />);
        const user = setupUser();
        await user.clear(await screen.findByLabelText('SMTP server'));
        await user.type(screen.getByLabelText('SMTP server'), 'mail.example.org');

        await user.click(screen.getByRole('button', { name: 'Save mail' }));

        await waitFor(() => {
            expect(updateSettings).toHaveBeenCalledTimes(1);
        });
        const sent = (updateSettings.mock.calls[0]?.[0] as { values: Record<string, unknown> }).values;
        expect(sent['mail.host']).toBe('mail.example.org');
        expect('mail.password' in sent).toBe(false);
    });

    it('says a section is empty rather than drawing a heading over nothing', async () => {
        // An empty card is not an empty group, it is a group whose settings do not exist yet, and a
        // heading over nothing invites the operator to hunt for them. It was drawn as no card at
        // all when the sections shared a page; a section that IS the page has to say something, and
        // the section list leaves it out so this is only reachable by typing the URL.
        getSettings.mockResolvedValue(settingsOf({ descriptors: SETTINGS.descriptors.filter(d => d.group !== 'render') }));

        render(<SettingsSectionPage section="render" />);

        expect(await screen.findByText('No voice and audio settings yet')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /^Save/ })).not.toBeInTheDocument();
    });

    it('claims no section for a group another page owns', () => {
        // `schedule` is the sustaining source, edited beside the timetable by `SustainingPanel`.
        // Claiming it here as well would be two forms writing one key, and only one of them next to
        // the thing that explains it. Asserted against the list rather than a render, because the
        // list is now what decides: there is no route that could draw it.
        expect(SETTINGS_SECTIONS.some(section => section.group === 'schedule')).toBe(false);
        // `personas` is the presenter name, edited above the roster by `PresenterNamePanel`, where
        // the hosts whose own names override it are in view.
        expect(SETTINGS_SECTIONS.some(section => section.group === 'personas')).toBe(false);
    });

    it('round-trips a dot-keyed setting, which the form library reads as a nested path', async () => {
        // Every station setting is dot-keyed, and Mantine treats a dot in a FIELD NAME as a path
        // into a nested object. Naming the inputs after the keys made every one of them render
        // empty and submit nothing — quietly, with no error anywhere. This is that regression.
        getSettings.mockResolvedValue(settingsOf());
        updateSettings.mockResolvedValue(settingsOf());
        render(<SettingsSectionPage section="station" />);
        const user = setupUser();

        const input = await screen.findByLabelText('Station name');
        expect(input).toHaveValue('Old FM');

        await user.clear(input);
        await user.type(input, 'Dot FM');
        await user.click(screen.getByRole('button', { name: 'Save station' }));

        await waitFor(() => {
            expect(updateSettings).toHaveBeenCalledTimes(1);
        });
        expect((updateSettings.mock.calls[0]?.[0] as { values: Record<string, unknown> }).values['stream.title']).toBe('Dot FM');
    });

    it('routes a rejected value back to the dot-keyed input it names', async () => {
        // The server refuses by key and the form knows its inputs by position, so a 422 has to be
        // translated on the way in or the message lands on nothing.
        getSettings.mockResolvedValue(settingsOf());
        updateSettings.mockRejectedValue(
            new SdkError(
                422,
                'Unprocessable Entity',
                { statusCode: 422, message: 'settings are invalid', details: { 'stream.title': 'That name is taken' } },
                new Headers(),
            ),
        );
        render(<SettingsSectionPage section="station" />);
        const user = setupUser();
        await user.type(await screen.findByLabelText('Station name'), '!');

        await user.click(screen.getByRole('button', { name: 'Save station' }));

        expect(await screen.findByText('That name is taken')).toBeInTheDocument();
    });

    it('gives a multi-line setting a box worth typing into', async () => {
        // A `text` field is stored and submitted exactly like a `string`; the only difference is the
        // box. That difference is the whole point: a setting somebody WRITES rather than pastes — a
        // list of phrasings, a persona, a prompt — is edited in psql the moment its input is one
        // line tall.
        getSettings.mockResolvedValue(
            settingsOf({
                descriptors: [
                    { group: 'phrasings', key: 'rotation.jingleTemplates', label: 'What the station says in a jingle', type: 'text', default: '' },
                ],
                values: { 'rotation.jingleTemplates': 'This is {{station.name}}.\nYou are listening to {{station.name}}.' },
            }),
        );

        render(<SettingsGroupPage group="phrasings" label="Phrasings" />);

        const box = await screen.findByLabelText('What the station says in a jingle');
        expect(box.tagName).toBe('TEXTAREA');
        expect(box).toHaveValue('This is {{station.name}}.\nYou are listening to {{station.name}}.');
    });

    it('sends a multi-line setting back as the plain string it is', async () => {
        const templates = settingsOf({
            descriptors: [
                { group: 'phrasings', key: 'rotation.jingleTemplates', label: 'What the station says in a jingle', type: 'text', default: '' },
            ],
            values: { 'rotation.jingleTemplates': 'This is {{station.name}}.' },
        });
        getSettings.mockResolvedValue(templates);
        // The settings as they now stand, which is what the route answers with and what the
        // mutation writes straight into the cache. An empty object here is not a lighter fake, it
        // is a body the API cannot send: the page re-renders off whatever this resolves to, so a
        // partial one crashes an unrelated card and shows up as an unhandled error attributed to
        // this test.
        updateSettings.mockResolvedValue(templates);
        render(<SettingsGroupPage group="phrasings" label="Phrasings" />);
        const user = setupUser();
        await user.type(await screen.findByLabelText('What the station says in a jingle'), '{Enter}Stay tuned.');

        await user.click(screen.getByRole('button', { name: 'Save phrasings' }));

        expect(updateSettings).toHaveBeenCalledWith({ values: { 'rotation.jingleTemplates': 'This is {{station.name}}.\nStay tuned.' } });
    });

    it('draws sign-in as two halves, yours above the station’s', async () => {
        // It was two sections, and every feature in them was split across both: a provider set up on
        // one was linked on the other, and an app allowed on one was disconnected on the other.
        getSettings.mockResolvedValue(
            settingsOf({
                descriptors: [{ group: 'signin', key: 'auth.oidc.allowlist', label: 'Who may join through a provider', type: 'text', default: '' }],
            }),
        );

        render(<SettingsSectionPage section="security" />);

        await screen.findByLabelText('Who may join through a provider');
        const order = [
            'Your account',
            'factors card',
            'devices card',
            'keys card',
            'connected apps card',
            'The station',
            'Sign-in for everyone',
            'registered apps card',
        ];
        const text = document.body.textContent ?? '';
        const positions = order.map(needle => text.indexOf(needle));
        expect(positions.every(position => position >= 0)).toBe(true);
        expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    });

    it('names the station half on its save, which is all that button saves', async () => {
        // The cards above it save themselves, one change at a time. A button reading "Save sign-in and
        // security" would claim them as well.
        getSettings.mockResolvedValue(
            settingsOf({
                descriptors: [{ group: 'signin', key: 'auth.oidc.allowlist', label: 'Who may join through a provider', type: 'text', default: '' }],
            }),
        );
        const user = setupUser();

        render(<SettingsSectionPage section="security" />);

        await user.type(await screen.findByLabelText('Who may join through a provider'), 'example.org');
        expect(screen.getByRole('button', { name: 'Save sign-in for everyone' })).toBeInTheDocument();
    });

    it('says so when the settings cannot be read', async () => {
        getSettings.mockRejectedValue(new Error('nope'));

        render(<SettingsSectionPage section="station" />);

        expect(await screen.findByText('Settings unavailable')).toBeInTheDocument();
    });
});
