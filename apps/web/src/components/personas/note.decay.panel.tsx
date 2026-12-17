import { Stack, Switch } from '@mantine/core';
import { useTranslation } from 'react-i18next';

import { useSettings, useUpdateSettings } from '../../api/settings.queries';
import { apiErrorMessage } from '../../api/sdk.error';
import { ErrorAlert } from '../shared/error.alert';
import { Eyebrow } from '../shared/eyebrow';

/**
 * The setting this writes, which `PersonaNoteDecayService` reads once a night. Named here rather than
 * taken from the descriptors, on `StoryWaitPanel`'s terms: the `personas` group is drawn by this page
 * and by nothing on the settings page.
 */
const KEY = 'personas.noteDecay';

/** The words the station reads as on, which are `settingIsOn`'s. Anything else is the default, off. */
const ON = new Set(['true', '1', 'yes', 'on']);

/**
 * Whether the station may stop using a note in a character's notebook when the breaks it was in are
 * disliked.
 *
 * One switch that saves as it is flipped, because there is nothing to type and nothing to get half
 * right. Beside the story wait, under "Settings for presenters", because it is about every character
 * on the roster and the notes it rests are opened from the cards below. Off by default: a character
 * changing on its own is something an operator opts into.
 */
export function NoteDecayPanel() {
    const settings = useSettings();
    const save = useUpdateSettings();
    const { t } = useTranslation('personas');

    const stored = settings.data?.values[KEY];
    const on = stored === true || (typeof stored === 'string' && ON.has(stored.trim().toLowerCase()));

    return (
        <Stack gap="sm">
            <Eyebrow>{t('noteDecay.eyebrow')}</Eyebrow>

            {settings.error ? (
                <ErrorAlert title={t('noteDecay.readError')} error={settings.error} fallback={t('shared.settingsUnavailable')} />
            ) : undefined}
            {save.isError ? (
                <ErrorAlert title={t('shared.saveFailedTitle')}>{apiErrorMessage(save.error, t('noteDecay.saveFallback'))}</ErrorAlert>
            ) : undefined}

            <Switch
                label={t('noteDecay.label')}
                description={t('noteDecay.description')}
                checked={on}
                disabled={settings.data === undefined || save.isPending}
                onChange={event => save.mutate({ [KEY]: event.currentTarget.checked })}
                maw={620}
            />
        </Stack>
    );
}
