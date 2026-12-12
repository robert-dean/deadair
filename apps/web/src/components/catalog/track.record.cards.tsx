import { Card, Group, Stack, Table, Text, Title, Tooltip } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { TrackBinding, TrackDetail } from '@deadair/sdk';

import { AuthoredBadge } from '../shared/authored.badge';
import { EmptyState } from '../shared/empty.state';
import { Eyebrow } from '../shared/eyebrow';
import { formatCount } from '../../i18n/format.locale';
import { formatMomentMinute, type Moment } from '../shared/feed.moment';
import { formatBytes } from '../shared/format.bytes';
import { PhoneCard } from '../shared/phone.card';
import { StatusLamp } from '../shared/status.lamp';
import { TrackWaveform } from './track.waveform';
import type { StatusTone } from '../shared/status';

/*
 * The cards that describe one record, shared by the record's own page and the drawer the tracks
 * list opens. Each takes the `TrackDetail` it draws rather than fetching it, so the two surfaces
 * read one query and cannot disagree about the record they show.
 */

/** A moment, to the minute. These are all "when did this last happen" rather than dates on a calendar. */
const moment = (iso: Moment | undefined): string => formatMomentMinute(iso, { fallback: '—' });

/**
 * What one copy of a record is doing, as a tone and a word.
 *
 * The order is the order an operator has to read them in, and it is why this is a function rather
 * than a lookup: a benched copy is benched whatever its cache row says, and a copy backing off after
 * failures is a different problem from one nothing has ever tried.
 */
export function bindingStatus(binding: TrackBinding, t: TFunction<'catalog'>): { tone: StatusTone; label: string; detail: string } {
    // `off` rather than `fault` for the two below, and the distinction is the one `status.ts` exists
    // for: the station stood this copy down on purpose and is not currently trying, which is not the
    // same as something going wrong right now.
    if (binding.missingAt !== undefined) {
        return {
            tone: 'off',
            label: t('track.binding.benched.label'),
            detail: t('track.binding.benched.detail', { when: moment(binding.missingAt) }),
        };
    }
    if (!binding.playable) {
        return { tone: 'off', label: t('track.binding.notOffered.label'), detail: t('track.binding.notOffered.detail') };
    }
    if (binding.lastError !== undefined && binding.byteSize === undefined) {
        return {
            tone: 'fault',
            label: t('track.binding.failing.label', { attempts: binding.attempts }),
            detail: t('track.binding.failing.detail', { error: binding.lastError, when: moment(binding.nextAttemptAt) }),
        };
    }
    // `byteSize` rather than `fetchedAt`, and the difference is a record whose bytes have been
    // evicted: the sweep clears the file columns and keeps the row, so a copy that was fetched once
    // and dropped since is not on this machine however recently it arrived.
    if (binding.byteSize !== undefined) {
        return { tone: 'ok', label: t('track.binding.cached.label'), detail: t('track.binding.cached.detail', { when: moment(binding.fetchedAt) }) };
    }
    if (binding.lastServedAt !== undefined) {
        return {
            tone: 'standby',
            label: t('track.binding.dropped.label'),
            detail: t('track.binding.dropped.detail', { when: moment(binding.lastServedAt) }),
        };
    }
    // Waiting rather than broken: the station fetches a record a few boundaries before its slot, so
    // a copy nothing has needed yet is the ordinary state of most of the library.
    return { tone: 'standby', label: t('track.binding.uncached.label'), detail: t('track.binding.uncached.detail') };
}

/** Which providers hold a copy, and what the station has of each. The answer to "why will this not play". */
export function BindingsCard({ detail, phone }: { detail: TrackDetail; phone: boolean }) {
    const { t } = useTranslation('catalog');
    return (
        <Card padding="lg">
            <Stack gap="md">
                <Stack gap="xxs">
                    <Eyebrow>{t('track.bindings.eyebrow')}</Eyebrow>
                    <Title order={2} size="h5">
                        {t('track.bindings.title')}
                    </Title>
                </Stack>

                {detail.bindings.length === 0 ? (
                    <EmptyState>{t('track.bindings.empty')}</EmptyState>
                ) : phone ? (
                    // A `Table.ScrollContainer` at `minWidth={600}` inside a 500px-wide page left
                    // Held and Last played from permanently off-screen with nothing telling the
                    // reader they exist, so a phone gets one card per binding instead of a sideways
                    // scroll. Same five facts as the table: plugin id, external id, state, format,
                    // held bytes and last played from.
                    <Stack gap="xxs">
                        {detail.bindings.map(binding => {
                            const status = bindingStatus(binding, t);
                            return (
                                <PhoneCard
                                    key={binding.sourceId}
                                    leading={
                                        <Stack gap={2}>
                                            <Text size="sm" fw={500}>
                                                {binding.pluginId}
                                            </Text>
                                            {binding.origin === 'discovered' ? (
                                                <Tooltip label={t('track.found.tooltip')}>
                                                    <AuthoredBadge size="xs">{t('track.found.badge')}</AuthoredBadge>
                                                </Tooltip>
                                            ) : undefined}
                                        </Stack>
                                    }
                                    title={
                                        <Text size="sm" c="dimmed" truncate>
                                            {binding.externalId}
                                        </Text>
                                    }
                                    subtitle={
                                        <Text size="xs" c="dimmed">
                                            {binding.bitrate === undefined
                                                ? (binding.format ?? '—')
                                                : t('track.bindings.formatBitrate', {
                                                      format: binding.format ?? '—',
                                                      kbps: Math.round(binding.bitrate / 1000),
                                                  })}
                                        </Text>
                                    }
                                    figure={
                                        <Tooltip label={status.detail} multiline w={280}>
                                            <span>
                                                <StatusLamp tone={status.tone} label={status.label} />
                                            </span>
                                        </Tooltip>
                                    }
                                    below={
                                        <Group justify="space-between" pt="xxs">
                                            <Text size="xs" c="dimmed" className="da-num">
                                                {t('track.bindings.held', { size: formatBytes(binding.byteSize) })}
                                            </Text>
                                            <Text size="xs" c="dimmed" className="da-num">
                                                {t('track.bindings.lastPlayed', { when: moment(binding.lastServedAt) })}
                                            </Text>
                                        </Group>
                                    }
                                />
                            );
                        })}
                    </Stack>
                ) : (
                    <Table.ScrollContainer minWidth={600}>
                        <Table verticalSpacing="xs" horizontalSpacing="sm">
                            <Table.Thead>
                                <Table.Tr>
                                    <Table.Th>{t('track.bindings.columns.provider')}</Table.Th>
                                    <Table.Th>{t('columns.state')}</Table.Th>
                                    <Table.Th>{t('track.bindings.columns.format')}</Table.Th>
                                    <Table.Th ta="right">{t('track.bindings.columns.held')}</Table.Th>
                                    <Table.Th ta="right">{t('track.bindings.columns.lastPlayed')}</Table.Th>
                                </Table.Tr>
                            </Table.Thead>
                            <Table.Tbody>
                                {detail.bindings.map(binding => {
                                    const status = bindingStatus(binding, t);
                                    return (
                                        <Table.Tr key={binding.sourceId}>
                                            <Table.Td>
                                                <Stack gap="xxxs">
                                                    <Group gap="xxs">
                                                        <Text size="sm">{binding.pluginId}</Text>
                                                        {/* A discovered copy is in no playlist, which is why the
                                                            sync's sweep may not judge it. Worth saying on a page
                                                            about why a record behaves as it does. */}
                                                        {binding.origin === 'discovered' ? (
                                                            <Tooltip label={t('track.found.tooltip')}>
                                                                <AuthoredBadge size="xs">{t('track.found.badge')}</AuthoredBadge>
                                                            </Tooltip>
                                                        ) : undefined}
                                                    </Group>
                                                    <Text size="xs" c="dimmed">
                                                        {binding.externalId}
                                                    </Text>
                                                </Stack>
                                            </Table.Td>
                                            <Table.Td>
                                                <Tooltip label={status.detail} multiline w={280}>
                                                    <span>
                                                        <StatusLamp tone={status.tone} label={status.label} />
                                                    </span>
                                                </Tooltip>
                                            </Table.Td>
                                            <Table.Td>
                                                <Text size="sm" c="dimmed">
                                                    {binding.bitrate === undefined
                                                        ? (binding.format ?? '—')
                                                        : t('track.bindings.formatBitrate', {
                                                              format: binding.format ?? '—',
                                                              kbps: Math.round(binding.bitrate / 1000),
                                                          })}
                                                </Text>
                                            </Table.Td>
                                            <Table.Td ta="right" className="da-num">
                                                {formatBytes(binding.byteSize)}
                                            </Table.Td>
                                            <Table.Td ta="right" className="da-num">
                                                {moment(binding.lastServedAt)}
                                            </Table.Td>
                                        </Table.Tr>
                                    );
                                })}
                            </Table.Tbody>
                        </Table>
                    </Table.ScrollContainer>
                )}
            </Stack>
        </Card>
    );
}

/**
 * What the sidecar made of the record.
 *
 * `complete` and `analyzedAt` are shown separately, because a measurement of a truncated download is
 * confident and wrong: a date alone would report a record as measured that no reader will use the
 * measurement of.
 */
export function MeasurementCard({ detail }: { detail: TrackDetail }) {
    const { t } = useTranslation('catalog');
    const analysis = detail.analysis;

    return (
        <Card padding="lg">
            <Stack gap="md">
                <Stack gap="xxs">
                    <Eyebrow>{t('track.measurement.eyebrow')}</Eyebrow>
                    <Title order={2} size="h5">
                        {t('track.measurement.title')}
                    </Title>
                </Stack>

                {analysis === undefined ? (
                    <EmptyState>{t('track.measurement.empty')}</EmptyState>
                ) : (
                    <Group gap="xl" wrap="wrap">
                        <Figure label={t('columns.state')}>
                            {/* `complete` decides the tone rather than `analyzedAt`, because a
                                measurement of a truncated download carries a date and is wrong. */}
                            <StatusLamp
                                tone={analysis.failedAt !== undefined ? 'fault' : analysis.complete ? 'ok' : 'off'}
                                label={
                                    analysis.failedAt !== undefined
                                        ? t('track.measurement.failed')
                                        : analysis.complete
                                          ? t('track.measurement.measured')
                                          : t('track.measurement.incomplete')
                                }
                            />
                        </Figure>
                        {/* "Last measured" rather than "Measured", which is what the lamp beside it
                            already says — one word meaning both a state and a date is how a page
                            starts being read wrong. */}
                        <Figure label={t('track.measurement.lastMeasured')}>{moment(analysis.analyzedAt)}</Figure>
                        <Figure label={t('track.measurement.by')}>{analysis.analyzer ?? analysis.analyzerPluginId ?? '—'}</Figure>
                        <Figure label={t('track.measurement.schema')}>{analysis.schemaVersion}</Figure>
                        {analysis.bpm === undefined ? undefined : (
                            <Figure label={t('track.measurement.tempo')}>
                                <span className="da-num">{t('track.measurement.tempoValue', { bpm: formatCount(Math.round(analysis.bpm)) })}</span>
                            </Figure>
                        )}
                        {analysis.beatConfidence === undefined ? undefined : (
                            <Figure label={t('track.measurement.tempoTrust')}>
                                <span className="da-num">
                                    {t('track.measurement.tempoTrustValue', { percent: Math.round(analysis.beatConfidence * 100) })}
                                </span>
                            </Figure>
                        )}
                        {/* Energy is a rank against this library, never an absolute level, so it is said as
                            one: how far up the library the record sits, with what it was ranked from. */}
                        {analysis.energyPercentile === undefined ? undefined : (
                            <Figure label={t('track.measurement.energy')}>
                                <Tooltip label={t('track.measurement.energyHelp')} multiline w={280} withArrow>
                                    <span className="da-num">
                                        {t('track.measurement.energyValue', { value: Math.round(analysis.energyPercentile) })}
                                    </span>
                                </Tooltip>
                                {analysis.energyFrom === 'loudness' ? (
                                    <Text component="span" size="xs" c="dimmed">
                                        {' '}
                                        {t('track.measurement.energyFromLoudness')}
                                    </Text>
                                ) : undefined}
                            </Figure>
                        )}
                        {analysis.brightnessHz === undefined ? undefined : (
                            <Figure label={t('track.measurement.brightness')}>
                                <span className="da-num">
                                    {t('track.measurement.brightnessValue', { hz: formatCount(Math.round(analysis.brightnessHz)) })}
                                </span>
                            </Figure>
                        )}
                        {/* The kind before the sentence: it is what decides when the walk tries again. */}
                        {analysis.failureCode === undefined ? undefined : (
                            <Figure label={t('track.measurement.kind')}>{t(`track.measurement.kinds.${analysis.failureCode}`)}</Figure>
                        )}
                        {analysis.failureReason === undefined ? undefined : (
                            <Figure label={t('track.measurement.whyFailed')}>{analysis.failureReason}</Figure>
                        )}
                    </Group>
                )}
                {/* Asked for only when there is a whole measurement to draw, which is the only kind the route answers. */}
                {analysis?.complete && analysis.failedAt === undefined ? <TrackWaveform trackId={detail.id} /> : undefined}
            </Stack>
        </Card>
    );
}

/** When this record has been on. The head of it, with the true total, since the feed is the log. */
export function AiringsCard({ detail }: { detail: TrackDetail }) {
    const { t } = useTranslation('catalog');
    return (
        <Card padding="lg">
            <Stack gap="md">
                <Group justify="space-between" align="flex-end">
                    <Stack gap="xxs">
                        <Eyebrow>{t('track.airings.eyebrow')}</Eyebrow>
                        <Title order={2} size="h5">
                            {t('track.airings.title')}
                        </Title>
                    </Stack>
                    <Text size="sm" c="dimmed" className="da-num">
                        {t('track.airings.total', { plays: detail.playCount })}
                    </Text>
                </Group>

                {detail.plays.length === 0 ? (
                    <EmptyState>{t('track.airings.empty')}</EmptyState>
                ) : (
                    <Stack gap="xxs">
                        {detail.plays.map(play => (
                            <Group key={`${play.airedAt.toISO()}-${play.source}`} justify="space-between">
                                <Text size="sm" className="da-num">
                                    {moment(play.airedAt)}
                                </Text>
                                <Text size="xs" c="dimmed">
                                    {play.source}
                                </Text>
                            </Group>
                        ))}
                    </Stack>
                )}
            </Stack>
        </Card>
    );
}

/**
 * One labelled fact.
 *
 * `component="div"` because several of these hold a `StatusLamp`, which is a group with a dot in
 * it: a paragraph containing a div is invalid HTML and React says so at runtime rather than
 * quietly.
 */
function Figure({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <Stack gap="xxxs">
            <Eyebrow>{label}</Eyebrow>
            <Text component="div" size="sm">
                {children}
            </Text>
        </Stack>
    );
}
