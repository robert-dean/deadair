import { Anchor, Box, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Trans, useTranslation } from 'react-i18next';
import type { AuthenticationFactor } from '@deadair/sdk';

import { factorsOptions } from '../../api/auth.factors.queries';
import { ErrorAlert } from '../shared/error.alert';

/** What counts as more than a password here: something the operator holds, or a provider vouching for them. */
const STRONG_METHODS: ReadonlySet<AuthenticationFactor['method']> = new Set(['authenticator', 'fido', 'oidc']);

/** Whether an account's factors include anything stronger than a password or an emailed code. */
export const hasStrongFactor = (factors: ReadonlyArray<Pick<AuthenticationFactor, 'method'>>): boolean =>
    factors.some(factor => STRONG_METHODS.has(factor.method));

/**
 * A warning across the top of the console for an admin who signs in with nothing stronger than a
 * password, pointing at where to add something.
 *
 * A warning and not a requirement, which was decided rather than defaulted: a station is one
 * person's on a home server as often as it is anybody's, and refusing the console to its own
 * operator until they find their phone is the failure that decision avoids. So it cannot be
 * dismissed either; it goes away when there is something to warn about no longer. It counts a linked
 * identity provider as strong, as the operator who signs in through one has whatever second step
 * that provider asks for. Drawn only for an admin (`enabled`), whose account holds the whole station,
 * and never while the factors are still loading or could not be read, so it does not flash past or
 * accuse anybody on the strength of a failed request.
 */
export function OperatorMfaBanner({ enabled }: { enabled: boolean }) {
    const { t } = useTranslation('shell');
    // The same query and cache the security page reads, asked only for an admin.
    const factors = useQuery({ ...factorsOptions, enabled });

    if (!enabled || factors.data === undefined || hasStrongFactor(factors.data)) return undefined;

    return (
        <Box mb="lg">
            <ErrorAlert tone="warning" title={t('operatorMfa.title')}>
                <Text size="sm">
                    <Trans
                        t={t}
                        i18nKey="operatorMfa.body"
                        components={{
                            settings: <Anchor size="sm" renderRoot={(props: object) => <Link to="/settings/security" {...props} />} />,
                        }}
                    />
                </Text>
            </ErrorAlert>
        </Box>
    );
}
