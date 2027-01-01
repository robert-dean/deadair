import { MultiSelect } from '@mantine/core';
import { useTranslation } from 'react-i18next';

import { useArtistLists } from '../../api/artist.lists.queries';
import { MAX_SHOW_LISTS } from './artist.lists.edits';

/**
 * Which artist lists a show plays from, from the Artist lists tab. Several, since a show is often made
 * of more than one kind of act, and the station merges them into one pool.
 */
export function ArtistListsField({ value, onChange }: { value: string[]; onChange: (value: string[]) => void }) {
    const { t } = useTranslation('schedule');
    const lists = useArtistLists();

    return (
        <MultiSelect
            label={t('slot.artistLists.label')}
            description={t('slot.artistLists.description')}
            placeholder={value.length === 0 ? t('slot.artistLists.none') : undefined}
            data={(lists.data?.lists ?? []).map(list => ({ value: list.id, label: list.name }))}
            // Until the lists arrive there is nothing to name a saved choice by, and the picker would draw its id.
            value={lists.data === undefined ? [] : value}
            disabled={lists.data === undefined}
            onChange={onChange}
            maxValues={MAX_SHOW_LISTS}
            searchable
            clearable
            hidePickedOptions
            nothingFoundMessage={t('slot.artistLists.nothing')}
            error={lists.isError ? t('slot.artistLists.unavailable') : undefined}
        />
    );
}
