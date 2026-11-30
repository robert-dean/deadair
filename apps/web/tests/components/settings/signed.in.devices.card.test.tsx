// Where the signed-in account is signed in. The device the page is open on is marked and has no
// sign-out of its own; any other device is signed out after asking, one at a time or all at once.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { DateTime } from 'luxon';

import { SignedInDevicesCard } from '../../../src/components/settings/signed.in.devices.card';
import { render, screen, setupUser, waitFor } from '../../utils/render';

const listMySessions = vi.fn();
const endMySession = vi.fn();
const signOutMyOtherSessions = vi.fn();

vi.mock('../../../src/api/client', () => ({
    sdk: {
        authentication: {
            sessions: {
                listMySessions: (...args: unknown[]) => listMySessions(...args),
                endMySession: (...args: unknown[]) => endMySession(...args),
                signOutMyOtherSessions: (...args: unknown[]) => signOutMyOtherSessions(...args),
            },
        },
    },
}));

afterEach(() => {
    listMySessions.mockReset();
    endMySession.mockReset();
    signOutMyOtherSessions.mockReset();
});

const session = (sessionToken: string, userAgent: string, isCurrent: boolean) => ({
    sessionToken,
    actorId: '6f1c1b1e-9d1a-4c43-9f3e-2a7c1f0b5d10',
    issuedAt: DateTime.fromISO('2026-11-20T10:00:00Z'),
    expiresAt: DateTime.fromISO('2026-12-20T10:00:00Z'),
    lastAccessedAt: DateTime.fromISO('2026-11-20T10:00:00Z'),
    factors: [],
    ip: '203.0.113.7',
    userAgent,
    isCurrent,
});

const HERE = session('here', 'Firefox on this laptop', true);
const PHONE = session('phone', 'deadair Android', false);

describe('SignedInDevicesCard', () => {
    it('marks this device and offers no sign-out on it', async () => {
        listMySessions.mockResolvedValue({ sessions: [HERE] });
        render(<SignedInDevicesCard />);

        expect(await screen.findByText('Firefox on this laptop')).toBeInTheDocument();
        expect(screen.getByText('This device')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Sign out everywhere else' })).not.toBeInTheDocument();
    });

    it('signs another device out after asking', async () => {
        listMySessions.mockResolvedValue({ sessions: [HERE, PHONE] });
        endMySession.mockResolvedValue(undefined);
        render(<SignedInDevicesCard />);
        const user = setupUser();

        await user.click(await screen.findByRole('button', { name: 'Sign out' }));
        await waitFor(() => expect(screen.getAllByRole('button', { name: 'Sign out' })).toHaveLength(2));
        await user.click(screen.getAllByRole('button', { name: 'Sign out' }).at(-1)!);

        await waitFor(() => expect(endMySession).toHaveBeenCalledWith('phone'));
    });

    it('signs out everywhere else after asking', async () => {
        listMySessions.mockResolvedValue({ sessions: [HERE, PHONE] });
        signOutMyOtherSessions.mockResolvedValue({ ended: 1 });
        render(<SignedInDevicesCard />);
        const user = setupUser();

        await user.click(await screen.findByRole('button', { name: 'Sign out everywhere else' }));
        await waitFor(() => expect(screen.getAllByRole('button', { name: 'Sign out everywhere else' })).toHaveLength(2));
        await user.click(screen.getAllByRole('button', { name: 'Sign out everywhere else' }).at(-1)!);

        await waitFor(() => expect(signOutMyOtherSessions).toHaveBeenCalled());
    });
});
