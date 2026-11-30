import { useState } from 'react';
import { Badge, Button, Card, Group, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import type { Session } from '@deadair/sdk';

import { useEndMySession, useMySessions, useSignOutMyOtherSessions } from '../../api/auth.sessions.queries';
import { ConfirmModal } from '../shared/confirm.modal';
import { ErrorAlert } from '../shared/error.alert';
import { formatDate } from '../shared/format.date';
import { notifyDone } from '../shared/notify';
import { PageSkeleton } from '../shared/page.skeleton';
import { SectionHeading } from '../shared/section.heading';

/**
 * Every device this account is signed in on, and a way to sign any of them out.
 *
 * Beside the second steps because it answers the question a lost phone or a borrowed laptop raises:
 * where am I still signed in, and how do I stop it. Neither action asks for a second factor, for the
 * reason disconnecting an app does not: taking access away is never what a stolen session wants. The
 * device this page is open on is marked and cannot be ended from its own row, because that is what
 * signing out is for.
 */
export function SignedInDevicesCard() {
    const { t } = useTranslation('settings');
    const sessions = useMySessions();
    const signOutOthers = useSignOutMyOtherSessions();
    const [confirming, setConfirming] = useState(false);

    if (sessions.isPending) return <PageSkeleton variant="rows" count={2} />;

    const others = sessions.data?.sessions.filter(session => !session.isCurrent).length ?? 0;

    return (
        <Card padding="lg">
            <Stack gap="md">
                <SectionHeading title={t('signedInDevices.title')} description={t('signedInDevices.intro')} />
                {sessions.error ? (
                    <ErrorAlert
                        title={t('signedInDevices.unavailable.title')}
                        error={sessions.error}
                        fallback={t('signedInDevices.unavailable.fallback')}
                    />
                ) : undefined}
                {sessions.data ? (
                    <Stack gap="xs">
                        {sessions.data.sessions.map(session => (
                            <DeviceRow key={session.sessionToken} session={session} />
                        ))}
                    </Stack>
                ) : undefined}
                {others > 0 ? (
                    <Group>
                        <Button variant="default" color="red" onClick={() => setConfirming(true)}>
                            {t('signedInDevices.signOutOthers.action')}
                        </Button>
                    </Group>
                ) : undefined}
                <ConfirmModal
                    opened={confirming}
                    onClose={() => setConfirming(false)}
                    onConfirm={() =>
                        void signOutOthers.mutateAsync().then(({ ended }) => {
                            setConfirming(false);
                            notifyDone(t('signedInDevices.signOutOthers.done', { count: ended }));
                        })
                    }
                    title={t('signedInDevices.signOutOthers.title')}
                    confirmLabel={t('signedInDevices.signOutOthers.action')}
                    confirming={signOutOthers.isPending}
                    error={signOutOthers.error}
                    errorTitle={t('signedInDevices.signOutOthers.errorTitle')}
                    errorFallback={t('signedInDevices.signOutOthers.errorFallback')}
                >
                    {t('signedInDevices.signOutOthers.body', { count: others })}
                </ConfirmModal>
            </Stack>
        </Card>
    );
}

function DeviceRow({ session }: { session: Session }) {
    const { t } = useTranslation('settings');
    const end = useEndMySession();
    const [confirming, setConfirming] = useState(false);
    const device = session.userAgent ?? t('signedInDevices.unknownDevice');

    return (
        <Group justify="space-between" wrap="nowrap" align="flex-start">
            <Stack gap={2} miw={0}>
                <Group gap="xs" wrap="nowrap" miw={0}>
                    <Text size="sm" truncate title={session.userAgent ?? undefined}>
                        {device}
                    </Text>
                    {session.isCurrent ? (
                        <Badge size="xs" variant="light" style={{ flexShrink: 0 }}>
                            {t('signedInDevices.thisDevice')}
                        </Badge>
                    ) : undefined}
                </Group>
                <Text size="xs" c="dimmed" className="da-num">
                    {session.ip
                        ? t('signedInDevices.signedInFrom', { date: formatDate(session.issuedAt), ip: session.ip })
                        : t('signedInDevices.signedIn', { date: formatDate(session.issuedAt) })}
                </Text>
            </Stack>
            {session.isCurrent ? undefined : (
                <Button variant="subtle" color="red" size="compact-sm" onClick={() => setConfirming(true)}>
                    {t('signedInDevices.end.action')}
                </Button>
            )}
            <ConfirmModal
                opened={confirming}
                onClose={() => setConfirming(false)}
                onConfirm={() =>
                    void end.mutateAsync(session.sessionToken).then(() => {
                        setConfirming(false);
                        notifyDone(t('signedInDevices.end.done'));
                    })
                }
                title={t('signedInDevices.end.title')}
                confirmLabel={t('signedInDevices.end.action')}
                confirming={end.isPending}
                error={end.error}
                errorTitle={t('signedInDevices.end.errorTitle')}
                errorFallback={t('signedInDevices.end.errorFallback')}
            >
                {t('signedInDevices.end.body', { device })}
            </ConfirmModal>
        </Group>
    );
}
