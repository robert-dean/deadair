import { useState } from 'react';
import { Accordion, Alert, Badge, Button, Card, Checkbox, FileButton, Group, List, Loader, SimpleGrid, Stack, Text } from '@mantine/core';
import { IconDownload, IconUpload } from '@tabler/icons-react';
import type { BackupImportReport, BackupSection, BackupSectionReport, StationBackup } from '@deadair/sdk';
import { useTranslation } from 'react-i18next';

import { BackupTooLargeError, exportBackup, isBackupBusy, isBackupTooLarge, useImportBackup, usePreviewBackupImport } from '../../api/backup.queries';
import { formatList } from '../../i18n/format.locale';
import { ErrorAlert } from '../shared/error.alert';
import { formatDate } from '../shared/format.date';
import { SectionHeading } from '../shared/section.heading';
import { useImportFlow } from '../shared/use.import.flow';

/**
 * Every part a backup can carry, in the order the station writes them.
 *
 * The API's `BACKUP_SECTIONS` is the order an import lands in and the report comes back in it; this
 * copy is only the order the checkboxes are drawn in, so they read the way the report will.
 */
export const BACKUP_SECTIONS: readonly BackupSection[] = [
    'settings',
    'plugins',
    'ratings',
    'lexicon',
    'soundboards',
    'topics',
    'personas',
    'playlists',
    'breakKinds',
    'clock',
    'occasions',
    'artistLists',
    'schedule',
];

/**
 * How many names a list in the report shows. The badge beside the part counts them all; a big
 * station's ratings run to hundreds of thousands, and that many rows stops the browser.
 */
export const REPORT_LINES = 200;

/** A line can hold an address or a value with no space in it to break at, and would otherwise run out of the card. */
const REPORT_LINE = { overflowWrap: 'anywhere' } as const;

/** The parts a file actually carries. A file taken with some parts left out says so by not having them. */
export function sectionsIn(file: StationBackup): BackupSection[] {
    return BACKUP_SECTIONS.filter(section => (section === 'playlists' ? (file.playlists?.length ?? 0) > 0 : file[section] !== undefined));
}

/**
 * Reads a chosen file as a backup, or throws so the flow calls it unreadable.
 *
 * Only the envelope is checked here. A file that is JSON and says it is a backup goes to the station,
 * which validates every part against its own contract and refuses a version it cannot read.
 */
export function parseBackup(text: string): StationBackup {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null || (parsed as { format?: unknown }).format !== 'deadair.backup') {
        throw new Error('not a backup');
    }
    return parsed as StationBackup;
}

/**
 * The station as one file: taking one, and merging one back in.
 *
 * Two cards, because they are two different visits: a backup is taken before something risky or on a
 * habit, and one is taken in when moving to a new box or getting back what was lost.
 */
export function BackupCard() {
    return (
        <Stack gap="lg">
            <BackupExport />
            <BackupImport />
        </Stack>
    );
}

/** The parts a file is made of, as a grid of checkboxes. */
function SectionChoice({
    sections,
    chosen,
    onChange,
    disabled,
}: {
    sections: readonly BackupSection[];
    chosen: readonly BackupSection[];
    onChange: (chosen: BackupSection[]) => void;
    disabled?: boolean;
}) {
    const { t } = useTranslation('settings');
    return (
        <Checkbox.Group
            label={t('backup.parts.label')}
            value={[...chosen]}
            // Kept in the station's order whatever order they were ticked in.
            onChange={value => onChange(sections.filter(section => value.includes(section)))}
        >
            <SimpleGrid cols={{ base: 1, xs: 2, md: 3 }} spacing="xs" verticalSpacing="xs" mt="xs">
                {sections.map(section => (
                    <Checkbox key={section} value={section} label={t(`backup.section.${section}`)} disabled={disabled} />
                ))}
            </SimpleGrid>
        </Checkbox.Group>
    );
}

/** Taking a backup: which parts, then the file. */
function BackupExport() {
    const { t } = useTranslation('settings');
    const [chosen, setChosen] = useState<readonly BackupSection[]>(BACKUP_SECTIONS);
    const [exporting, setExporting] = useState(false);
    const [failed, setFailed] = useState<unknown>(undefined);
    const [tooLarge, setTooLarge] = useState(false);

    const take = async () => {
        setExporting(true);
        setFailed(undefined);
        setTooLarge(false);
        try {
            setTooLarge((await exportBackup(chosen)).tooLarge);
        } catch (error) {
            setFailed(error);
        } finally {
            setExporting(false);
        }
    };

    return (
        <Card padding="lg" id="backup-export" style={{ scrollMarginTop: 76 }}>
            <Stack gap="md">
                <SectionHeading title={t('backup.export.title')} description={t('backup.export.intro')} />
                <SectionChoice sections={BACKUP_SECTIONS} chosen={chosen} onChange={setChosen} disabled={exporting} />
                {failed === undefined ? undefined : (
                    <ErrorAlert title={t('backup.export.failedTitle')} error={failed} fallback={t('backup.export.failed')} />
                )}
                {tooLarge ? <ErrorAlert tone="warning">{t('backup.export.tooLarge')}</ErrorAlert> : undefined}
                <Group justify="space-between" wrap="wrap" gap="sm">
                    <Text size="xs" c="dimmed" maw={520}>
                        {t('backup.export.footnote')}
                    </Text>
                    <Button leftSection={<IconDownload size={16} />} loading={exporting} disabled={chosen.length === 0} onClick={() => void take()}>
                        {t('backup.export.button')}
                    </Button>
                </Group>
            </Stack>
        </Card>
    );
}

/**
 * Merging a backup in: choose the file, read what it would do, do it.
 *
 * The preview is asked for as soon as a file is chosen and again whenever a part is ticked or unticked,
 * because it is not an estimate: the station runs the real import and takes it back, so what is on
 * screen is what Import will do, parts that depend on each other included. For the same reason it is
 * dropped the moment a part changes, and Import waits for the one that matches.
 */
function BackupImport() {
    const { t } = useTranslation('settings');
    const preview = usePreviewBackupImport();
    const write = useImportBackup();
    const [carried, setCarried] = useState<readonly BackupSection[]>([]);
    const [included, setIncluded] = useState<readonly BackupSection[]>([]);

    const { file, name, unreadable, choose } = useImportFlow<StationBackup>({
        parse: parseBackup,
        unreadable: name => t('backup.import.unreadable', { name }),
        onRead: parsed => {
            const sections = sectionsIn(parsed);
            setCarried(sections);
            setIncluded(sections);
            preview.ask({ file: parsed, include: sections });
        },
        mutations: [preview, write],
        onClose: () => undefined,
    });

    const include = (sections: BackupSection[]) => {
        setIncluded(sections);
        write.reset();
        if (file === undefined) return;
        if (sections.length === 0) preview.reset();
        else preview.askSoon({ file, include: sections });
    };

    const report = write.data ?? (included.length === 0 ? undefined : preview.data);

    return (
        <Card padding="lg" id="backup-import" style={{ scrollMarginTop: 76 }}>
            <Stack gap="md">
                <SectionHeading title={t('backup.import.title')} description={t('backup.import.intro')} />

                <Group gap="sm">
                    <FileButton onChange={picked => void choose(picked)} accept="application/json,.json">
                        {props => (
                            <Button
                                {...props}
                                variant="default"
                                leftSection={<IconUpload size={16} />}
                                loading={preview.isPending && file === undefined}
                            >
                                {name === undefined ? t('backup.import.choose') : t('backup.import.chooseAnother')}
                            </Button>
                        )}
                    </FileButton>
                    {name === undefined ? undefined : (
                        <Text size="sm" c="dimmed">
                            {name}
                        </Text>
                    )}
                </Group>

                {unreadable === undefined ? undefined : <ErrorAlert tone="warning">{unreadable}</ErrorAlert>}

                {file === undefined ? undefined : carried.length === 0 ? (
                    <Text size="sm" c="dimmed">
                        {t('backup.import.empty')}
                    </Text>
                ) : (
                    <SectionChoice
                        sections={carried}
                        chosen={included}
                        onChange={include}
                        // Open again after an import that left parts out, so the rest can follow from the same
                        // file: a browser says nothing when the file already chosen is chosen again.
                        disabled={write.isPending || (write.data !== undefined && included.length === carried.length)}
                    />
                )}
                {included.length > 0 && included.length < carried.length ? (
                    <Text size="xs" c="dimmed" maw={640}>
                        {t('backup.import.inPieces')}
                    </Text>
                ) : undefined}

                {isBackupTooLarge(preview.error) ? (
                    <TooLarge ticked={included} alone={preview.error instanceof BackupTooLargeError ? preview.error.alone : []} />
                ) : isBackupBusy(preview.error) ? (
                    <ErrorAlert tone="warning" title={t('backup.import.busyTitle')}>
                        <Stack gap="sm" align="flex-start">
                            <Text size="sm">{t('backup.import.busy')}</Text>
                            {file === undefined ? undefined : (
                                <Button size="xs" variant="default" onClick={() => preview.ask({ file, include: included })}>
                                    {t('backup.import.busyRetry')}
                                </Button>
                            )}
                        </Stack>
                    </ErrorAlert>
                ) : preview.error ? (
                    <ErrorAlert title={t('backup.import.previewFailedTitle')} error={preview.error} fallback={t('backup.import.previewFailed')} />
                ) : undefined}
                {isBackupBusy(write.error) ? (
                    <ErrorAlert tone="warning" title={t('backup.import.busyTitle')}>
                        {t('backup.import.busy')}
                    </ErrorAlert>
                ) : write.error ? (
                    <ErrorAlert title={t('backup.import.writeFailedTitle')} error={write.error} fallback={t('backup.import.writeFailed')} />
                ) : undefined}

                {report === undefined ? undefined : <BackupReport report={report} />}

                {file !== undefined && write.data === undefined && (preview.data !== undefined || preview.isPending) && included.length > 0 ? (
                    <Group justify="flex-end">
                        {preview.isPending ? (
                            <Group gap="xs" role="status">
                                <Loader size="xs" />
                                <Text size="sm" c="dimmed">
                                    {t('backup.import.previewing')}
                                </Text>
                            </Group>
                        ) : undefined}
                        <Button loading={write.isPending} disabled={preview.isPending} onClick={() => write.mutate({ file, include: included })}>
                            {t('backup.import.button', { count: included.length })}
                        </Button>
                    </Group>
                ) : undefined}
            </Stack>
        </Card>
    );
}

/**
 * Why the ticked parts cannot be sent, and what gets them through.
 *
 * One part ticked is as small as an import gets, so there is nothing left to untick. A part that is
 * over the limit alone is named among several, or the operator would find it by trying each.
 */
function TooLarge({ ticked, alone }: { ticked: readonly BackupSection[]; alone: readonly BackupSection[] }) {
    const { t } = useTranslation('settings');
    const named = (sections: readonly BackupSection[]) => formatList(sections.map(section => t(`backup.section.${section}`)));

    if (ticked.length === 1) {
        return <ErrorAlert title={t('backup.import.partTooLargeTitle')}>{t('backup.import.partTooLarge', { part: named(ticked) })}</ErrorAlert>;
    }
    return (
        <ErrorAlert title={t('backup.import.tooLargeTitle')}>
            <Text size="sm">{t('backup.import.tooLarge', { parts: named(ticked) })}</Text>
            {alone.length > 0 ? (
                <Text size="sm" mt="xs">
                    {t('backup.import.tooLargeAlone', { count: alone.length, parts: named(alone) })}
                </Text>
            ) : undefined}
        </ErrorAlert>
    );
}

/** Every section's answer, with the credentials to enter again gathered at the top where they will be seen. */
export function BackupReport({ report }: { report: BackupImportReport }) {
    const { t } = useTranslation('settings');
    const credentials = report.sections.flatMap(section => section.credentials.map(credential => ({ section: section.section, credential })));

    return (
        <Stack gap="sm">
            <Alert
                color={report.written ? 'green' : 'blue'}
                title={report.written ? t('backup.report.writtenTitle') : t('backup.report.previewTitle')}
            >
                <Text size="sm">
                    {report.station === undefined
                        ? t('backup.report.taken', { date: formatDate(report.takenAt) })
                        : t('backup.report.takenFrom', { station: report.station, date: formatDate(report.takenAt) })}
                </Text>
                <Text size="sm" mt="xs">
                    {report.written ? t('backup.report.writtenBody') : t('backup.report.previewBody')}
                </Text>
            </Alert>

            {credentials.length > 0 ? (
                <Alert color="yellow" title={t('backup.report.credentialsTitle', { count: credentials.length })}>
                    <Text size="sm">{t('backup.report.credentialsBody')}</Text>
                    <List size="sm" mt="xs" spacing={2} style={REPORT_LINE}>
                        {credentials.map(({ section, credential }, index) => (
                            <List.Item key={`${section}-${index}`}>
                                {t('backup.report.credential', { section: t(`backup.section.${section}`), credential })}
                            </List.Item>
                        ))}
                    </List>
                </Alert>
            ) : undefined}

            <Accordion variant="separated" multiple>
                {report.sections.map(section => (
                    <SectionAnswer key={section.section} report={section} />
                ))}
            </Accordion>
        </Stack>
    );
}

const COUNTS = [
    { key: 'adding', color: 'teal' },
    { key: 'changing', color: 'blue' },
    { key: 'skipped', color: 'gray' },
    { key: 'dropped', color: 'orange' },
] as const;

/** One part: how much of it lands, and, opened, which things and why some do not. */
function SectionAnswer({ report }: { report: BackupSectionReport }) {
    const { t } = useTranslation('settings');
    const shown = COUNTS.filter(({ key }) => report[key].length > 0);

    return (
        <Accordion.Item value={report.section}>
            <Accordion.Control>
                <Group justify="space-between" wrap="wrap" gap="xs" pr="sm">
                    <Text size="sm" fw={500}>
                        {t(`backup.section.${report.section}`)}
                    </Text>
                    <Group gap={6}>
                        {shown.length === 0 ? (
                            <Text size="xs" c="dimmed">
                                {t('backup.report.nothing')}
                            </Text>
                        ) : (
                            shown.map(({ key, color }) => (
                                <Badge key={key} size="sm" variant="light" color={color} className="da-num">
                                    {t(`backup.count.${key}`, { count: report[key].length })}
                                </Badge>
                            ))
                        )}
                    </Group>
                </Group>
            </Accordion.Control>
            <Accordion.Panel>
                <Stack gap="sm">
                    {COUNTS.map(({ key }) =>
                        report[key].length === 0 ? undefined : (
                            <Stack key={key} gap={2}>
                                <Text size="xs" fw={600}>
                                    {t(`backup.list.${key}`)}
                                </Text>
                                <List size="xs" spacing={2} style={REPORT_LINE}>
                                    {report[key].slice(0, REPORT_LINES).map((line, index) => (
                                        <List.Item key={`${key}-${index}`}>{line}</List.Item>
                                    ))}
                                </List>
                                {report[key].length > REPORT_LINES ? (
                                    <Text size="xs" c="dimmed">
                                        {t('backup.list.more', { count: report[key].length - REPORT_LINES })}
                                    </Text>
                                ) : undefined}
                            </Stack>
                        ),
                    )}
                    {report.notices.length > 0 ? (
                        <List size="xs" spacing={2} style={REPORT_LINE}>
                            {report.notices.map((notice, index) => (
                                <List.Item key={`notice-${index}`}>
                                    <Text size="xs" c="dimmed" span>
                                        {notice}
                                    </Text>
                                </List.Item>
                            ))}
                        </List>
                    ) : undefined}
                    {shown.length === 0 && report.notices.length === 0 ? (
                        <Text size="xs" c="dimmed">
                            {t('backup.report.nothingBody')}
                        </Text>
                    ) : undefined}
                </Stack>
            </Accordion.Panel>
        </Accordion.Item>
    );
}
