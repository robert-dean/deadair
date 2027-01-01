import { useState } from 'react';
import { ActionIcon, Button, Card, Group, Stack, Text, Textarea, TextInput } from '@mantine/core';
import { IconPencil, IconTrash } from '@tabler/icons-react';
import type { ArtistList } from '@deadair/sdk';
import { useTranslation } from 'react-i18next';

import { useAddArtistList, useArtistLists, useChangeArtistList, useRemoveArtistList } from '../../api/artist.lists.queries';
import { apiErrorMessage } from '../../api/sdk.error';
import { ConfirmModal } from '../shared/confirm.modal';
import { EmptyState } from '../shared/empty.state';
import { ErrorAlert } from '../shared/error.alert';
import { Eyebrow } from '../shared/eyebrow';
import { ArtistSuggestions } from './artist.suggestions';
import {
    artistsOfLines,
    BLANK_ARTIST_LIST,
    canSaveArtistList,
    draftOfArtistList,
    inputOfArtistListDraft,
    MAX_LIST_ARTISTS,
    withArtists,
    type ArtistListDraft,
} from './artist.lists.edits';

/**
 * The lists of artists shows play from: who is on each, which shows use it, and which of its artists the
 * library has nothing by.
 *
 * Beside the schedule rather than inside a show, because a list is shared: several shows use one, and a
 * change to it reaches all of them.
 */
export function ArtistListsPanel() {
    const { t } = useTranslation('schedule');
    const lists = useArtistLists();
    const remove = useRemoveArtistList();
    const [editing, setEditing] = useState<ArtistList | undefined>();
    const [removing, setRemoving] = useState<ArtistList | undefined>();

    const rows = lists.data?.lists ?? [];

    return (
        <Stack gap="lg">
            <Card padding="lg">
                <Stack gap="md">
                    <Eyebrow>{t('artistLists.title')}</Eyebrow>
                    <Text size="sm" c="dimmed">
                        {t('artistLists.description')}
                    </Text>
                    {lists.isError ? (
                        <ErrorAlert title={t('artistLists.loadFailed')}>
                            {apiErrorMessage(lists.error, t('artistLists.loadFailedFallback'))}
                        </ErrorAlert>
                    ) : undefined}
                    {lists.isSuccess && rows.length === 0 ? (
                        <EmptyState title={t('artistLists.emptyTitle')}>{t('artistLists.empty')}</EmptyState>
                    ) : undefined}

                    {rows.map(list => (
                        <ArtistListRow
                            key={list.id}
                            list={list}
                            onEdit={() => setEditing(list)}
                            onRemove={() => {
                                remove.reset();
                                setRemoving(list);
                            }}
                        />
                    ))}
                </Stack>
            </Card>

            <ArtistListForm key={editing?.id ?? 'new'} editing={editing} onDone={() => setEditing(undefined)} />

            <ConfirmModal
                opened={removing !== undefined}
                onClose={() => setRemoving(undefined)}
                onConfirm={() => {
                    if (removing === undefined) return;
                    remove.mutate(removing.id, {
                        onSuccess: () => {
                            if (editing?.id === removing.id) setEditing(undefined);
                            setRemoving(undefined);
                        },
                    });
                }}
                title={t('artistLists.confirm.title', { name: removing?.name ?? '' })}
                confirmLabel={t('artistLists.confirm.remove')}
                confirming={remove.isPending}
                error={remove.error}
                errorTitle={t('artistLists.failed')}
                errorFallback={t('artistLists.failedFallback')}
            >
                {removing === undefined || removing.shows.length === 0
                    ? t('artistLists.confirm.unused')
                    : t('artistLists.confirm.used', { shows: showNames(removing, t('artistLists.untitledShow')) })}
            </ConfirmModal>
        </Stack>
    );
}

/** The shows that play from a list, by name. One on several nights is several slots and one name. */
export const showNames = (list: Pick<ArtistList, 'shows'>, untitled: string): string =>
    [...new Set(list.shows.map(show => show.label.trim() || untitled))].join(', ');

function ArtistListRow({ list, onEdit, onRemove }: { list: ArtistList; onEdit: () => void; onRemove: () => void }) {
    const { t } = useTranslation('schedule');

    return (
        <Group justify="space-between" align="flex-start" wrap="nowrap" gap="sm">
            <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
                <Text size="sm" fw={500}>
                    {list.name}
                </Text>
                <Text size="xs" c="dimmed">
                    {list.shows.length === 0
                        ? t('artistLists.countUnused', { count: list.artists.length })
                        : t('artistLists.countUsed', { count: list.artists.length, shows: showNames(list, t('artistLists.untitledShow')) })}
                </Text>
                {list.notHeld.length === 0 ? undefined : (
                    <Text size="xs" c="dimmed" lineClamp={3}>
                        {t('artistLists.notHeld', { artists: list.notHeld.join(', ') })}
                    </Text>
                )}
            </Stack>
            <Group gap={4} wrap="nowrap">
                <ActionIcon variant="subtle" color="gray" onClick={onEdit} aria-label={t('artistLists.edit', { name: list.name })}>
                    <IconPencil size={16} />
                </ActionIcon>
                <ActionIcon variant="subtle" color="gray" onClick={onRemove} aria-label={t('artistLists.remove', { name: list.name })}>
                    <IconTrash size={16} />
                </ActionIcon>
            </Group>
        </Group>
    );
}

function ArtistListForm({ editing, onDone }: { editing: ArtistList | undefined; onDone: () => void }) {
    const { t } = useTranslation('schedule');
    const add = useAddArtistList();
    const change = useChangeArtistList();
    const [draft, setDraft] = useState<ArtistListDraft>(() => (editing === undefined ? BLANK_ARTIST_LIST : draftOfArtistList(editing)));
    // Counts the lists saved here, so suggestions for the last one are not offered for the next.
    const [saved, setSaved] = useState(0);
    const count = artistsOfLines(draft.artists).length;

    const write = editing === undefined ? add : change;
    const save = () => {
        const list = inputOfArtistListDraft(draft);
        const done = {
            onSuccess: () => {
                setDraft(BLANK_ARTIST_LIST);
                setSaved(current => current + 1);
                onDone();
            },
        };
        if (editing === undefined) add.mutate(list, done);
        else change.mutate({ id: editing.id, list }, done);
    };

    return (
        <Card padding="lg">
            <Stack gap="sm">
                <Eyebrow>{editing === undefined ? t('artistLists.form.addTitle') : t('artistLists.form.editTitle', { name: editing.name })}</Eyebrow>
                {write.isError ? (
                    <ErrorAlert title={t('artistLists.failed')}>{apiErrorMessage(write.error, t('artistLists.failedFallback'))}</ErrorAlert>
                ) : undefined}

                <TextInput
                    label={t('artistLists.form.name')}
                    description={t('artistLists.form.nameHint')}
                    maxLength={120}
                    value={draft.name}
                    onChange={event => {
                        const name = event.currentTarget.value;
                        setDraft(current => ({ ...current, name }));
                    }}
                    maw={420}
                />
                <Textarea
                    label={t('artistLists.form.artists')}
                    description={t('artistLists.form.artistsHint')}
                    autosize
                    minRows={6}
                    maxRows={20}
                    value={draft.artists}
                    onChange={event => {
                        const artists = event.currentTarget.value;
                        setDraft(current => ({ ...current, artists }));
                    }}
                    error={count > MAX_LIST_ARTISTS ? t('artistLists.form.tooMany', { count, most: MAX_LIST_ARTISTS }) : undefined}
                />
                <Text size="xs" c="dimmed">
                    {t('artistLists.form.count', { count })}
                </Text>
                <ArtistSuggestions
                    key={saved}
                    artists={draft.artists}
                    onAdd={names => setDraft(current => ({ ...current, artists: withArtists(current.artists, names) }))}
                />

                <Group gap="sm">
                    <Button disabled={!canSaveArtistList(draft)} loading={write.isPending} onClick={save}>
                        {editing === undefined ? t('artistLists.form.add') : t('artistLists.form.save')}
                    </Button>
                    {editing === undefined ? undefined : (
                        <Button variant="default" onClick={onDone}>
                            {t('artistLists.form.cancel')}
                        </Button>
                    )}
                </Group>
            </Stack>
        </Card>
    );
}
