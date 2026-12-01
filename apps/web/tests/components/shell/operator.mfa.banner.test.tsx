// The warning an admin with only a password sees. Decided as a warning, not a requirement, so what is
// pinned is when it shows: an admin, factors read, nothing stronger than a password or an email.

import { afterEach, describe, expect, it, vi } from 'vitest';

import { hasStrongFactor, OperatorMfaBanner } from '../../../src/components/shell/operator.mfa.banner';
import { render, screen, waitFor } from '../../utils/render';

const listFactors = vi.fn();

vi.mock('../../../src/api/client', () => ({
    sdk: { authentication: { factors: { listFactors: (...args: unknown[]) => listFactors(...args) } } },
}));

vi.mock('@tanstack/react-router', async importOriginal => ({
    ...(await importOriginal<typeof import('@tanstack/react-router')>()),
    Link: ({ to, children, ...rest }: { to: string; children?: React.ReactNode }) => (
        <a href={to} {...rest}>
            {children}
        </a>
    ),
}));

afterEach(() => listFactors.mockReset());

const factor = (method: string) => ({ method, methodId: method, kind: 'knowledge' });
const TITLE = 'Your account is protected by a password alone';

describe('hasStrongFactor', () => {
    it('counts an authenticator, a passkey or a linked provider, and not a password or an email', () => {
        expect(hasStrongFactor([{ method: 'password' }, { method: 'email' }])).toBe(false);
        expect(hasStrongFactor([{ method: 'password' }, { method: 'authenticator' }])).toBe(true);
        expect(hasStrongFactor([{ method: 'fido' }])).toBe(true);
        expect(hasStrongFactor([{ method: 'oidc' }])).toBe(true);
    });
});

describe('OperatorMfaBanner', () => {
    it('warns an admin who signs in with a password alone, and links to where to fix it', async () => {
        listFactors.mockResolvedValue([factor('password'), factor('email')]);
        render(<OperatorMfaBanner enabled />);

        expect(await screen.findByText(TITLE)).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Settings, Sign-in and security' })).toHaveAttribute('href', '/settings/security');
    });

    it('says nothing to an admin with an authenticator', async () => {
        listFactors.mockResolvedValue([factor('password'), factor('authenticator')]);
        render(<OperatorMfaBanner enabled />);

        await waitFor(() => expect(listFactors).toHaveBeenCalled());
        expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
    });

    it('says nothing to anybody who is not an admin, and does not ask', async () => {
        listFactors.mockResolvedValue([factor('password')]);
        render(<OperatorMfaBanner enabled={false} />);

        expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
        expect(listFactors).not.toHaveBeenCalled();
    });

    it('accuses nobody when the factors could not be read', async () => {
        listFactors.mockRejectedValue(new Error('unreachable'));
        render(<OperatorMfaBanner enabled />);

        await waitFor(() => expect(listFactors).toHaveBeenCalled());
        expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
    });
});
