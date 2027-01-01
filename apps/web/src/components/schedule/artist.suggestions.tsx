import { useState } from 'react';
import { Badge, Button, Checkbox, Group, SimpleGrid, Stack, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';

import { useSuggestArtists } from '../../api/artist.lists.queries';
import { apiErrorMessage } from '../../api/sdk.error';
import { ErrorAlert } from '../shared/error.alert';
import { artistsOfLines, isListed, MAX_LIST_ARTISTS } from './artist.lists.edits';

/** How many of the artists that led to a suggestion its line names. */
const NAMED_REASONS = 3;

/**
 * Who else belongs on the list in the form, to tick and add.
 *
 * Adding writes into the form and nowhere else, so nothing joins the list until the operator saves it. A
 * suggestion already in the box is not drawn, which is also what takes the added ones off.
 */
export function ArtistSuggestions({ artists, onAdd }: { artists: string; onAdd: (names: string[]) => void }) {
    const { t } = useTranslation('schedule');
    const suggest = useSuggestArtists();
    const [picked, setPicked] = useState<readonly string[]>([]);

    const listed = artistsOfLines(artists);
    const offered = (suggest.data?.suggestions ?? []).filter(suggestion => !isListed(artists, suggestion.name));
    const adding = picked.filter(name => offered.some(suggestion => suggestion.name === name));

    return (
        <Stack gap="sm">
            <Group gap="sm">
                <Button
                    variant="default"
                    disabled={listed.length === 0 || listed.length > MAX_LIST_ARTISTS}
                    loading={suggest.isPending}
                    onClick={() => {
                        setPicked([]);
                        suggest.mutate(listed);
                    }}
                >
                    {t('artistLists.suggest.button')}
                </Button>
                <Text size="xs" c="dimmed">
                    {t('artistLists.suggest.hint')}
                </Text>
            </Group>

            {suggest.isError ? (
                <ErrorAlert title={t('artistLists.suggest.failed')}>
                    {apiErrorMessage(suggest.error, t('artistLists.suggest.failedFallback'))}
                </ErrorAlert>
            ) : undefined}

            {suggest.data === undefined ? undefined : (
                <>
                    {offered.length === 0 ? (
                        <Text size="sm">{suggest.data.canAsk ? t('artistLists.suggest.none') : t('artistLists.suggest.noPlugin')}</Text>
                    ) : (
                        <Checkbox.Group label={t('artistLists.suggest.label')} value={[...picked]} onChange={setPicked}>
                            <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }} spacing="sm" verticalSpacing="xs" mt="xs">
                                {offered.map(({ name, held, like }) => (
                                    <Checkbox
                                        key={name}
                                        value={name}
                                        label={
                                            <Group gap="xs" component="span">
                                                <span>{name}</span>
                                                {held ? (
                                                    <Badge size="xs" variant="light" component="span">
                                                        {t('artistLists.suggest.held')}
                                                    </Badge>
                                                ) : undefined}
                                            </Group>
                                        }
                                        description={
                                            like.length > NAMED_REASONS
                                                ? t('artistLists.suggest.likeMore', {
                                                      artists: like.slice(0, NAMED_REASONS).join(', '),
                                                      count: like.length - NAMED_REASONS,
                                                  })
                                                : t('artistLists.suggest.like', { artists: like.join(', ') })
                                        }
                                    />
                                ))}
                            </SimpleGrid>
                        </Checkbox.Group>
                    )}
                    {suggest.data.unasked > 0 && suggest.data.canAsk ? (
                        <Text size="xs" c="dimmed">
                            {t('artistLists.suggest.unasked', { count: suggest.data.unasked })}
                        </Text>
                    ) : undefined}
                    {offered.length === 0 ? undefined : (
                        <Group gap="sm">
                            <Button
                                variant="light"
                                disabled={adding.length === 0}
                                onClick={() => {
                                    onAdd(adding);
                                    setPicked([]);
                                }}
                            >
                                {t('artistLists.suggest.add', { count: adding.length })}
                            </Button>
                            <Text size="xs" c="dimmed">
                                {t('artistLists.suggest.addHint')}
                            </Text>
                        </Group>
                    )}
                </>
            )}
        </Stack>
    );
}
