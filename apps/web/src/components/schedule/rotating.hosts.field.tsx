import { MultiSelect, SegmentedControl, Stack } from '@mantine/core';
import { useTranslation } from 'react-i18next';

import { usePersonas } from '../../api/personas.queries';
import { presents } from '../personas/persona.kind';

/**
 * Whether a slot has one host or is a GUEST SLOT, whose hosts take turns. Above the host field,
 * because the answer decides which of the two the form draws.
 */
export function HostModeField({ takeTurns, onChange }: { takeTurns: boolean; onChange: (takeTurns: boolean) => void }) {
    const { t } = useTranslation('schedule');

    return (
        <SegmentedControl
            aria-label={t('slot.rota.modeLabel')}
            value={takeTurns ? 'turns' : 'one'}
            onChange={value => onChange(value === 'turns')}
            data={[
                { value: 'one', label: t('slot.rota.oneHost') },
                { value: 'turns', label: t('slot.rota.takeTurns') },
            ]}
        />
    );
}

/**
 * A guest slot's hosts, who take turns presenting it, one a night.
 *
 * Hosts only, on "Hosted by"'s narrowing (`presents`), and never one already listed as a co-host,
 * which the API refuses. The order chosen here is kept but decides nothing: the station deals the
 * nights so each host presents once in every run of that many, in an order nobody can predict.
 */
export function RotatingHostsField({
    value,
    onChange,
    taken = [],
    error,
}: {
    value: string[];
    onChange: (value: string[]) => void;
    /** Who is already on the slot another way, so cannot take a turn too. */
    taken?: readonly string[];
    error?: string;
}) {
    const { t } = useTranslation('schedule');
    const personas = usePersonas();
    const options = (personas.data?.personas ?? [])
        .filter(presents)
        .filter(persona => !taken.includes(persona.id))
        .map(persona => ({ value: persona.id, label: persona.label }));

    return (
        <Stack gap={4}>
            <MultiSelect
                label={t('slot.rota.label')}
                description={t('slot.rota.description')}
                placeholder={value.length === 0 ? t('slot.rota.placeholder') : undefined}
                data={options}
                value={value}
                onChange={onChange}
                searchable
                clearable
                maxValues={12}
                error={error}
            />
        </Stack>
    );
}
