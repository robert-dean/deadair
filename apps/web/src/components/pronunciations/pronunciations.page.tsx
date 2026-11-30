import { useState, type ReactNode } from 'react';
import { ActionIcon, Anchor, Badge, Button, Card, Group, Select, Stack, Table, Text, TextInput } from '@mantine/core';
import { IconCheck, IconPencil, IconPlayerPauseFilled, IconPlayerPlayFilled, IconTrash, IconX } from '@tabler/icons-react';
import type { Pronunciation } from '@deadair/sdk';
import { useTranslation } from 'react-i18next';

import {
    fetchPronunciationSample,
    useCreatePronunciation,
    useDeletePronunciation,
    usePronunciations,
    useSetPronunciationState,
    useUpdatePronunciation,
} from '../../api/pronunciations.queries';
import { useVoices } from '../../api/voices.queries';
import { ConfirmModal } from '../shared/confirm.modal';
import { EmptyState } from '../shared/empty.state';
import { ErrorAlert } from '../shared/error.alert';
import { Eyebrow } from '../shared/eyebrow';
import { PageHeader } from '../shared/page.header';
import { PageSkeleton } from '../shared/page.skeleton';
import { PhoneCard } from '../shared/phone.card';
import { severityColor } from '../shared/status';
import { usePhone } from '../shared/use.phone';
import { useVoicePreview, type VoicePreview } from '../voices/voice.preview';
import { externalHref } from '../shared/external.href';

/**
 * How the station says a word.
 *
 * The half of speech no rule can reach: the station works out for itself that `1984` is a year and
 * that `feat.` is "featuring", and nothing in a pattern knows that one stylized name is said as the
 * letters, another as a word, and a third as neither.
 *
 * ## Three sections, because a proposal is not an entry
 *
 * Anything the station mined out of an article arrives as a PROPOSAL and says nothing until it is
 * accepted. It is shown with the sentence it came from, because that is what the decision is
 * actually made on — an article's pronunciation key is frequently about one word of a name, and
 * occasionally about a different name altogether.
 *
 * Turning one down is a state rather than a deletion, and the section stays visible for the same
 * reason: the mining pass re-reads an article whenever a plugin hands over a new copy of it, so a
 * proposal that was deleted would come back, and come back again.
 *
 * ## Every entry can be heard
 *
 * A respelling is written for an engine, and only the engine can say whether it works. So every row
 * has a play button, and so do the add and edit fields: what is heard is the written word with that
 * entry applied, whatever its state, which is the point for a proposal and for a respelling still being
 * typed. The voice is chosen once for the page, since the question is usually "how does THIS presenter
 * say it".
 */
export function PronunciationsPage() {
    const { t } = useTranslation(['pronunciations', 'common']);
    const lexicon = usePronunciations();
    const create = useCreatePronunciation();
    const update = useUpdatePronunciation();
    const setState = useSetPronunciationState();
    const remove = useDeletePronunciation();
    const voices = useVoices(true);
    const preview = useVoicePreview();

    // A phone draws each entry as a card rather than a table row: the tables are 600px wide, which
    // put every row's buttons past the right edge of a 375px page, inside a scroll nobody knows to
    // make. On a card the buttons are thumb-sized, as the desk's 44px precedent says.
    const phone = usePhone();
    const icon = phone ? 44 : 'sm';
    const glyph = phone ? 18 : 14;

    // Absent is the plugin's own default, which is what a sample route given no voice speaks in.
    const [voice, setVoice] = useState<string | undefined>(undefined);

    const [written, setWritten] = useState('');
    const [spoken, setSpoken] = useState('');
    const [editing, setEditing] = useState<{ id: string; written: string; spoken: string } | undefined>(undefined);

    // The entry being deleted, held whole rather than by id: the dialog says the words back, and
    // reading them out of the list again would mean finding the row a second time.
    const [deleting, setDeleting] = useState<Pronunciation | undefined>(undefined);

    const entries = lexicon.data?.pronunciations ?? [];
    const active = entries.filter(entry => entry.state === 'active');
    const suggested = entries.filter(entry => entry.state === 'suggested');
    const rejected = entries.filter(entry => entry.state === 'rejected');

    const add = async () => {
        if (written.trim().length === 0) return;

        await create.mutateAsync({ written: written.trim(), spoken: spoken.trim() });
        setWritten('');
        setSpoken('');
    };

    const save = async () => {
        if (editing === undefined) return;

        await update.mutateAsync({ id: editing.id, body: { written: editing.written.trim(), spoken: editing.spoken.trim() } });
        setEditing(undefined);
    };

    return (
        <Stack gap="lg">
            <PageHeader
                title={t('title')}
                description={
                    <Text c="dimmed" size="sm">
                        {t('description')}
                    </Text>
                }
                actions={
                    <Select
                        size="xs"
                        w={220}
                        aria-label={t('listen.voice')}
                        placeholder={t('listen.defaultVoice')}
                        clearable
                        // The plugin's own default answers to the empty string, which Mantine cannot hold
                        // as an option value and which this Select already says by being cleared.
                        data={(voices.data?.voices ?? []).filter(one => one.id.length > 0).map(one => ({ value: one.id, label: one.label }))}
                        value={voice ?? null}
                        onChange={next => setVoice(next ?? undefined)}
                    />
                }
            />

            {lexicon.error ? <ErrorAlert title={t('error.load')} error={lexicon.error} fallback={t('error.loadFallback')} /> : undefined}

            {create.error ? <ErrorAlert title={t('error.add')} error={create.error} fallback={t('error.addFallback')} /> : undefined}
            {update.error ? <ErrorAlert title={t('error.save')} error={update.error} fallback={t('error.saveFallback')} /> : undefined}
            {remove.error ? <ErrorAlert title={t('error.remove')} error={remove.error} fallback={t('error.removeFallback')} /> : undefined}
            {setState.error ? <ErrorAlert title={t('error.state')} error={setState.error} fallback={t('error.stateFallback')} /> : undefined}

            {lexicon.isPending ? <PageSkeleton variant="card" /> : undefined}

            {suggested.length > 0 ? (
                <Card padding="lg">
                    <Stack gap="sm">
                        <Stack gap={2}>
                            <Eyebrow>{t('proposed.title')}</Eyebrow>
                            <Text size="sm" c="dimmed" maw={720}>
                                {t('proposed.description')}
                            </Text>
                        </Stack>

                        <EntryRows
                            entries={suggested}
                            phone={phone}
                            verticalSpacing="sm"
                            actions={entry => (
                                <>
                                    <Listen
                                        preview={preview}
                                        listenKey={entry.id}
                                        written={entry.written}
                                        spoken={entry.spoken}
                                        voice={voice}
                                        size={icon}
                                    />
                                    <ActionIcon
                                        size={icon}
                                        variant="subtle"
                                        color="teal"
                                        aria-label={t('proposed.accept', { written: entry.written })}
                                        loading={setState.isPending && setState.variables?.id === entry.id}
                                        onClick={() => setState.mutate({ id: entry.id, body: { state: 'active' } })}
                                    >
                                        <IconCheck size={glyph} />
                                    </ActionIcon>
                                    <ActionIcon
                                        size={icon}
                                        variant="subtle"
                                        color="gray"
                                        aria-label={t('proposed.reject', { written: entry.written })}
                                        loading={setState.isPending && setState.variables?.id === entry.id}
                                        onClick={() => setState.mutate({ id: entry.id, body: { state: 'rejected' } })}
                                    >
                                        <IconX size={glyph} />
                                    </ActionIcon>
                                </>
                            )}
                        />
                        <ListenFailure preview={preview} keys={suggested.map(entry => entry.id)} />
                    </Stack>
                </Card>
            ) : undefined}

            <Card padding="lg">
                <Stack gap="sm">
                    <Eyebrow>{t('active.title')}</Eyebrow>

                    {lexicon.data && active.length === 0 ? (
                        <EmptyState title={t('active.empty.title')}>{t('active.empty.body')}</EmptyState>
                    ) : (
                        <EntryRows
                            entries={active}
                            phone={phone}
                            verticalSpacing="xs"
                            editor={entry =>
                                editing?.id === entry.id ? (
                                    // One line on a desk; on a phone the two fields take the width
                                    // and the buttons a row of their own.
                                    <Group gap="xs" wrap={phone ? 'wrap' : 'nowrap'}>
                                        <TextInput
                                            size="xs"
                                            w={phone ? '100%' : 200}
                                            aria-label={t('field.written')}
                                            value={editing.written}
                                            onChange={event => setEditing({ ...editing, written: event.currentTarget.value })}
                                        />
                                        <Text size="xs" c="dimmed">
                                            {t('active.isSaid')}
                                        </Text>
                                        <TextInput
                                            size="xs"
                                            flex={1}
                                            miw={phone ? '100%' : undefined}
                                            aria-label={t('field.spoken')}
                                            value={editing.spoken}
                                            onChange={event => setEditing({ ...editing, spoken: event.currentTarget.value })}
                                        />
                                        <Listen
                                            preview={preview}
                                            listenKey={`edit:${entry.id}`}
                                            written={editing.written}
                                            spoken={editing.spoken}
                                            voice={voice}
                                            size={icon}
                                        />
                                        <Button size="xs" variant="light" loading={update.isPending} onClick={save}>
                                            {t('active.save')}
                                        </Button>
                                        <Button size="xs" variant="subtle" color="gray" onClick={() => setEditing(undefined)}>
                                            {t('common:action.cancel')}
                                        </Button>
                                    </Group>
                                ) : undefined
                            }
                            actions={entry => (
                                <>
                                    <Listen
                                        preview={preview}
                                        listenKey={entry.id}
                                        written={entry.written}
                                        spoken={entry.spoken}
                                        voice={voice}
                                        size={icon}
                                    />
                                    <ActionIcon
                                        size={icon}
                                        variant="subtle"
                                        aria-label={t('active.edit', { written: entry.written })}
                                        onClick={() => setEditing({ id: entry.id, written: entry.written, spoken: entry.spoken })}
                                    >
                                        <IconPencil size={glyph} />
                                    </ActionIcon>
                                    <ActionIcon
                                        size={icon}
                                        variant="subtle"
                                        color="red"
                                        aria-label={t('active.delete', { written: entry.written })}
                                        loading={remove.isPending}
                                        onClick={() => setDeleting(entry)}
                                    >
                                        <IconTrash size={glyph} />
                                    </ActionIcon>
                                </>
                            )}
                        />
                    )}

                    <ListenFailure preview={preview} keys={[...active.flatMap(entry => [entry.id, `edit:${entry.id}`]), 'draft']} />

                    <Group gap="xs" align="flex-end">
                        <TextInput
                            size="xs"
                            w={{ base: '100%', sm: 200 }}
                            label={t('field.written')}
                            placeholder={t('add.writtenPlaceholder')}
                            value={written}
                            onChange={event => setWritten(event.currentTarget.value)}
                        />
                        <TextInput
                            size="xs"
                            flex={1}
                            label={t('field.said')}
                            placeholder={t('add.saidPlaceholder')}
                            value={spoken}
                            onChange={event => setSpoken(event.currentTarget.value)}
                            onKeyDown={event => {
                                if (event.key === 'Enter') void add();
                            }}
                        />
                        <Listen preview={preview} listenKey="draft" written={written} spoken={spoken} voice={voice} size="md" />
                        <Button size="xs" variant="light" loading={create.isPending} disabled={written.trim().length === 0} onClick={add}>
                            {t('add.action')}
                        </Button>
                    </Group>
                </Stack>
            </Card>

            {rejected.length > 0 ? (
                <Card padding="lg">
                    <Stack gap="sm">
                        <Stack gap={2}>
                            <Eyebrow>{t('rejected.title')}</Eyebrow>
                            <Text size="sm" c="dimmed" maw={720}>
                                {t('rejected.description')}
                            </Text>
                        </Stack>

                        <EntryRows
                            entries={rejected}
                            phone={phone}
                            verticalSpacing="xs"
                            highlightOnHover={false}
                            dimmed
                            actions={entry => (
                                <>
                                    <Listen
                                        preview={preview}
                                        listenKey={entry.id}
                                        written={entry.written}
                                        spoken={entry.spoken}
                                        voice={voice}
                                        size={icon}
                                    />
                                    <Button
                                        size={phone ? 'xs' : 'compact-xs'}
                                        variant="subtle"
                                        loading={setState.isPending && setState.variables?.id === entry.id}
                                        onClick={() => setState.mutate({ id: entry.id, body: { state: 'active' } })}
                                    >
                                        {t('rejected.restore')}
                                    </Button>
                                </>
                            )}
                        />
                        <ListenFailure preview={preview} keys={rejected.map(entry => entry.id)} />
                    </Stack>
                </Card>
            ) : undefined}

            <ConfirmModal
                opened={deleting !== undefined}
                onClose={() => setDeleting(undefined)}
                onConfirm={() => {
                    if (deleting === undefined) return;
                    remove.mutate(deleting.id, { onSuccess: () => setDeleting(undefined) });
                }}
                title={deleting ? t('delete.title', { written: deleting.written }) : t('delete.titleFallback')}
                confirmLabel={t('delete.confirm')}
                confirming={remove.isPending}
                error={remove.error}
                errorTitle={t('delete.errorTitle')}
                errorFallback={t('error.removeFallback')}
            >
                {deleting ? t('delete.body', { spoken: deleting.spoken }) : ''}
            </ConfirmModal>
        </Stack>
    );
}

/**
 * One section's entries: a table on a desk, a card per entry on a phone.
 *
 * The three sections differ only in their buttons and in whether a row can be edited in place, so
 * those come in as functions and the two layouts are written once. A card is the same three things
 * the row holds (what is said, where it came from, the buttons), with the source under the line
 * rather than in a column of its own.
 */
function EntryRows({
    entries,
    phone,
    actions,
    editor,
    dimmed = false,
    verticalSpacing,
    highlightOnHover = true,
}: {
    entries: readonly Pronunciation[];
    phone: boolean;
    actions: (entry: Pronunciation) => ReactNode;
    /** The row's editing form, when this entry is the one being edited. */
    editor?: (entry: Pronunciation) => ReactNode;
    dimmed?: boolean;
    verticalSpacing: 'xs' | 'sm';
    highlightOnHover?: boolean;
}) {
    if (phone) {
        return (
            <Stack gap="xxs">
                {entries.map(entry => {
                    const form = editor?.(entry);
                    if (form) {
                        return (
                            <Card key={entry.id} withBorder={false} padding="xs" radius="sm">
                                {form}
                            </Card>
                        );
                    }
                    return (
                        <PhoneCard
                            key={entry.id}
                            title={
                                <Text size="sm" fw={500} c={dimmed ? 'dimmed' : undefined} truncate>
                                    {entry.written}
                                </Text>
                            }
                            subtitle={<SaidAs entry={entry} dimmed={dimmed} truncate />}
                            below={<Evidence entry={entry} />}
                            action={
                                <Group gap={0} wrap="nowrap">
                                    {actions(entry)}
                                </Group>
                            }
                        />
                    );
                })}
            </Stack>
        );
    }

    return (
        <Table.ScrollContainer minWidth={600}>
            <Table verticalSpacing={verticalSpacing} highlightOnHover={highlightOnHover}>
                <Table.Tbody>
                    {entries.map(entry => {
                        const form = editor?.(entry);
                        return (
                            <Table.Tr key={entry.id}>
                                {form ? (
                                    <Table.Td colSpan={3}>{form}</Table.Td>
                                ) : (
                                    <>
                                        <Table.Td w={340}>
                                            <Said entry={entry} dimmed={dimmed} />
                                        </Table.Td>
                                        <Table.Td>
                                            <Evidence entry={entry} />
                                        </Table.Td>
                                        <Table.Td w={140}>
                                            <Group gap={4} justify="flex-end">
                                                {actions(entry)}
                                            </Group>
                                        </Table.Td>
                                    </>
                                )}
                            </Table.Tr>
                        );
                    })}
                </Table.Tbody>
            </Table>
        </Table.ScrollContainer>
    );
}

/**
 * Hear one entry. Drawn disabled rather than hidden when there is nothing to say, so the row keeps its
 * shape: an entry that drops the words, or a draft with a side still empty.
 */
function Listen({
    preview,
    listenKey,
    written,
    spoken,
    voice,
    size = 'sm',
}: {
    preview: VoicePreview;
    listenKey: string;
    written: string;
    spoken: string;
    voice: string | undefined;
    size?: 'sm' | 'md' | number;
}) {
    const { t } = useTranslation('pronunciations');
    const sayable = written.trim().length > 0 && spoken.trim().length > 0;
    const playing = preview.isPlaying(listenKey);
    const glyph = typeof size === 'number' ? 18 : 14;

    return (
        <ActionIcon
            size={size}
            variant="subtle"
            disabled={!sayable}
            loading={preview.isLoading(listenKey)}
            aria-label={playing ? t('listen.pause', { written }) : t('listen.play', { written })}
            onClick={() => preview.play(listenKey, () => fetchPronunciationSample(written.trim(), spoken.trim(), voice), t('listen.failed'))}
        >
            {playing ? <IconPlayerPauseFilled size={glyph} /> : <IconPlayerPlayFilled size={glyph} />}
        </ActionIcon>
    );
}

/** Why the last sample in this section could not be heard, if it could not. */
function ListenFailure({ preview, keys }: { preview: VoicePreview; keys: readonly string[] }) {
    const failure = keys.map(key => preview.failureFor(key)).find(message => message !== undefined);
    if (failure === undefined) return undefined;

    return (
        <Text size="xs" c={severityColor.failure}>
            {failure}
        </Text>
    );
}

/** One entry as a sentence: what is written, and what comes out of the engine instead. */
function Said({ entry, dimmed = false }: { entry: Pronunciation; dimmed?: boolean }) {
    return (
        <Group gap="xs" wrap="nowrap">
            <Text size="sm" fw={500} c={dimmed ? 'dimmed' : undefined}>
                {entry.written}
            </Text>
            <SaidAs entry={entry} dimmed={dimmed} />
        </Group>
    );
}

/**
 * The second half of {@link Said}: the arrow and what comes out of the engine. A card on a phone puts
 * it on a line of its own under the written word, so the respelling, which is what the row is for,
 * gets the width beside the buttons rather than half of it.
 */
function SaidAs({ entry, dimmed = false, truncate = false }: { entry: Pronunciation; dimmed?: boolean; truncate?: boolean }) {
    const { t } = useTranslation('pronunciations');
    return (
        <>
            <Text size="xs" c="dimmed">
                →
            </Text>
            {entry.spoken.length === 0 ? (
                <Badge size="xs" variant="light" color="gray">
                    {t('notSaid')}
                </Badge>
            ) : (
                <Text size="sm" c={dimmed ? 'dimmed' : undefined} truncate={truncate}>
                    {entry.spoken}
                </Text>
            )}
        </>
    );
}

/**
 * Where an entry came from, when it came from anywhere.
 *
 * The quote is the whole point of showing this: an operator deciding whether "chih-KOH-nee" is how
 * to say "Madonna" needs the sentence it was lifted out of, and no summary of it will do.
 */
function Evidence({ entry }: { entry: Pronunciation }) {
    const { t } = useTranslation('pronunciations');
    if (entry.origin === 'operator' || entry.sourceQuote === undefined) return undefined;

    return (
        <Stack gap={2}>
            <Text size="xs" c="dimmed" lineClamp={2}>
                {entry.sourceQuote}
            </Text>
            {entry.sourceUrl === undefined ? undefined : (
                <Anchor size="xs" c="dimmed" href={externalHref(entry.sourceUrl)} target="_blank" rel="noreferrer noopener">
                    {t('source')}
                </Anchor>
            )}
        </Stack>
    );
}
