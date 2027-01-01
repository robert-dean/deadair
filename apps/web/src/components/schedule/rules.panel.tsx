import { useState } from 'react';
import {
    Badge,
    Button,
    Card,
    Group,
    MultiSelect,
    NumberInput,
    SegmentedControl,
    Select,
    Stack,
    Switch,
    TagsInput,
    Text,
    TextInput,
    Textarea,
} from '@mantine/core';
import type { BlockRule, BlockRuleInput, GenreSeason, ScheduleSlot } from '@deadair/sdk';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';

import {
    useAddGenreSeason,
    useAddNeverPlayRule,
    useChangeGenreSeason,
    useChangeNeverPlayRule,
    useDirectThePresenters,
    useGenreSeasons,
    useGenreSteer,
    useNeverPlayRules,
    useRemoveGenreSeason,
    useRemoveNeverPlayRule,
    useStopDirecting,
    useStopSteering,
    useSteerTowardGenres,
    useTalkDirection,
} from '../../api/rules.queries';
import { useSchedule } from '../../api/schedule.queries';
import { apiErrorMessage } from '../../api/sdk.error';
import { formatClock } from '../../i18n/format.locale';
import { EmptyState } from '../shared/empty.state';
import { ErrorAlert } from '../shared/error.alert';
import { Eyebrow } from '../shared/eyebrow';

/** How long a lean can be asked for, in hours. The API takes 1 to 24. */
const STEER_HOURS = ['1', '2', '3', '4', '6', '8', '12', '24'];

/** The longest note to the presenters the API keeps, in characters. */
const DIRECTION_LENGTH = 280;

/** The modes a rule can be limited to, in the order the Programme page offers them everywhere else. */
const RULE_MODES = ['rotation', 'setlist', 'feature'] as const;
type RuleMode = (typeof RULE_MODES)[number];

const isRuleMode = (value: string): value is RuleMode => (RULE_MODES as readonly string[]).includes(value);

/**
 * The ways an operator shapes the station beyond the rotation's own rules, for a while.
 *
 * A LEAN (the genre steer) makes some genres come up more often for a few hours and never stops the
 * station playing anything else, and a SEASON is the same lean on a range of days every year. Its sibling, the talk DIRECTION, is a lean for what the presenters
 * say rather than what plays. A RULE (never play) is absolute, like a dislike, for as long as it
 * holds. They share a tab because an operator reaching for one is usually deciding between them,
 * and they are drawn as separate cards because they are not the same instruction.
 */
export function RulesPanel() {
    return (
        <Stack gap="lg">
            <SteerCard />
            <SeasonsCard />
            <DirectionCard />
            <NeverPlayCard />
        </Stack>
    );
}

function SteerCard() {
    const { t } = useTranslation('schedule');
    const steer = useGenreSteer();
    const start = useSteerTowardGenres();
    const stop = useStopSteering();
    const [genres, setGenres] = useState<string[]>([]);
    const [hours, setHours] = useState('3');

    const current = steer.data?.steer;
    const failure = start.isError
        ? apiErrorMessage(start.error, t('rules.steer.failed'))
        : stop.isError
          ? apiErrorMessage(stop.error, t('rules.steer.failed'))
          : undefined;

    return (
        <Card padding="lg">
            <Stack gap="sm">
                <Eyebrow>{t('rules.steer.title')}</Eyebrow>
                <Text size="sm" c="dimmed">
                    {t('rules.steer.description')}
                </Text>
                {failure ? <ErrorAlert title={t('rules.steer.failed')}>{failure}</ErrorAlert> : undefined}

                {current === undefined ? undefined : (
                    <Group justify="space-between" wrap="nowrap">
                        <Text size="sm">
                            {t('rules.steer.current', { genres: current.genres.join(', '), until: formatClock(current.endsAt.toJSDate()) })}
                        </Text>
                        <Button size="xs" variant="default" loading={stop.isPending} onClick={() => stop.mutate()}>
                            {t('rules.steer.stop')}
                        </Button>
                    </Group>
                )}

                <Group align="flex-end" gap="sm" wrap="wrap">
                    <TagsInput
                        label={t('rules.steer.genresLabel')}
                        placeholder={t('rules.steer.genresPlaceholder')}
                        value={genres}
                        onChange={setGenres}
                        maxTags={20}
                        style={{ flex: 1, minWidth: 240 }}
                    />
                    <Select
                        label={t('rules.steer.hoursLabel')}
                        data={STEER_HOURS}
                        value={hours}
                        onChange={value => setHours(value ?? '3')}
                        w={120}
                        allowDeselect={false}
                    />
                    <Button
                        disabled={genres.length === 0}
                        loading={start.isPending}
                        onClick={() => start.mutate({ genres, hours: Number(hours) }, { onSuccess: () => setGenres([]) })}
                    >
                        {current === undefined ? t('rules.steer.start') : t('rules.steer.replace')}
                    </Button>
                </Group>
            </Stack>
        </Card>
    );
}

/**
 * Seasons: the lean on a range of days every year, such as Christmas music in December.
 *
 * Switched off rather than removed when its days are over is the expected use, so the switch sits on
 * each row; a season is changed by removing it and adding it again, as a never-play rule is.
 */
function SeasonsCard() {
    const { t } = useTranslation('schedule');
    const seasons = useGenreSeasons();
    const add = useAddGenreSeason();
    const change = useChangeGenreSeason();
    const remove = useRemoveGenreSeason();
    const [name, setName] = useState('');
    const [genres, setGenres] = useState<string[]>([]);
    const [seasonFrom, setSeasonFrom] = useState('');
    const [seasonTo, setSeasonTo] = useState('');
    const [slotIds, setSlotIds] = useState<string[]>([]);
    const schedule = useSchedule();
    const slots = schedule.data?.slots ?? [];

    const failure = add.isError
        ? apiErrorMessage(add.error, t('rules.seasons.writeFailed'))
        : change.isError
          ? apiErrorMessage(change.error, t('rules.seasons.writeFailed'))
          : remove.isError
            ? apiErrorMessage(remove.error, t('rules.seasons.writeFailed'))
            : undefined;

    const submit = () => {
        add.mutate(
            {
                name: name.trim(),
                genres,
                seasonFrom: seasonFrom.trim(),
                seasonTo: seasonTo.trim(),
                ...(slotIds.length === 0 ? {} : { slotIds }),
                enabled: true,
            },
            {
                onSuccess: () => {
                    setName('');
                    setGenres([]);
                    setSeasonFrom('');
                    setSeasonTo('');
                    setSlotIds([]);
                },
            },
        );
    };

    const toggle = (season: GenreSeason, enabled: boolean) =>
        change.mutate({
            id: season.id,
            season: {
                name: season.name,
                genres: season.genres,
                seasonFrom: season.seasonFrom,
                seasonTo: season.seasonTo,
                ...(season.slotIds === undefined ? {} : { slotIds: season.slotIds }),
                enabled,
            },
        });

    return (
        <Card padding="lg">
            <Stack gap="sm">
                <Eyebrow>{t('rules.seasons.title')}</Eyebrow>
                <Text size="sm" c="dimmed">
                    {t('rules.seasons.description')}
                </Text>
                {seasons.isError ? <ErrorAlert title={t('rules.seasons.readFailed')} error={seasons.error} /> : undefined}
                {failure ? <ErrorAlert title={t('rules.seasons.writeFailed')}>{failure}</ErrorAlert> : undefined}

                {seasons.data !== undefined && seasons.data.seasons.length === 0 ? <EmptyState>{t('rules.seasons.empty')}</EmptyState> : undefined}
                {(seasons.data?.seasons ?? []).map(season => {
                    const enabled = season.enabled !== false;
                    return (
                        <Group key={season.id} justify="space-between" wrap="nowrap">
                            <Stack gap={2}>
                                <Group gap="xs">
                                    <Text size="sm" fw={500}>
                                        {season.name}
                                    </Text>
                                    <Badge size="sm" variant="light" color={!enabled ? 'gray' : season.inForce ? 'blue' : 'gray'}>
                                        {!enabled ? t('rules.seasons.off') : season.inForce ? t('rules.seasons.inForce') : t('rules.seasons.notNow')}
                                    </Badge>
                                </Group>
                                <Text size="xs" c="dimmed">
                                    {seasonScopeOf(season, slots, t)}
                                </Text>
                            </Stack>
                            <Group gap="sm" wrap="nowrap">
                                <Switch
                                    aria-label={t('rules.seasons.switchLabel', { name: season.name })}
                                    checked={enabled}
                                    disabled={change.isPending}
                                    onChange={event => toggle(season, event.currentTarget.checked)}
                                />
                                <Button size="xs" variant="default" disabled={remove.isPending} onClick={() => remove.mutate(season.id)}>
                                    {t('rules.seasons.remove')}
                                </Button>
                            </Group>
                        </Group>
                    );
                })}

                <Stack gap="xs" pt="sm" style={{ borderTop: '1px solid var(--da-border)' }}>
                    <Group align="flex-end" gap="sm" wrap="wrap">
                        <TextInput
                            label={t('rules.seasons.nameLabel')}
                            placeholder={t('rules.seasons.namePlaceholder')}
                            value={name}
                            onChange={event => setName(event.currentTarget.value)}
                            maxLength={80}
                            w={180}
                        />
                        <TagsInput
                            label={t('rules.seasons.genresLabel')}
                            placeholder={t('rules.seasons.genresPlaceholder')}
                            value={genres}
                            onChange={setGenres}
                            maxTags={20}
                            style={{ flex: 1, minWidth: 240 }}
                        />
                    </Group>
                    <Group align="flex-end" gap="sm" wrap="wrap">
                        <TextInput
                            label={t('rules.seasons.from')}
                            placeholder="12-01"
                            value={seasonFrom}
                            onChange={event => setSeasonFrom(event.currentTarget.value)}
                            w={140}
                        />
                        <TextInput
                            label={t('rules.seasons.to')}
                            placeholder="12-26"
                            value={seasonTo}
                            onChange={event => setSeasonTo(event.currentTarget.value)}
                            w={140}
                        />
                        <MultiSelect
                            label={t('rules.seasons.slotsLabel')}
                            placeholder={slotIds.length === 0 ? t('rules.seasons.slotsPlaceholder') : undefined}
                            data={slots.map(slot => ({ value: slot.id, label: slot.label }))}
                            value={slotIds}
                            onChange={setSlotIds}
                            nothingFoundMessage={t('rules.never.slotsNone')}
                            searchable
                            clearable
                            style={{ flex: 1, minWidth: 200 }}
                        />
                        <Button
                            disabled={name.trim() === '' || genres.length === 0 || seasonFrom.trim() === '' || seasonTo.trim() === ''}
                            loading={add.isPending}
                            onClick={submit}
                        >
                            {t('rules.seasons.add')}
                        </Button>
                    </Group>
                    <Text size="xs" c="dimmed">
                        {t('rules.seasons.hint')}
                    </Text>
                </Stack>
            </Stack>
        </Card>
    );
}

/** A season's genres, its days and the shows it leans, in a line. A deleted block is shown by its id, as a rule's is. */
function seasonScopeOf(season: GenreSeason, slots: readonly ScheduleSlot[], t: TFunction<'schedule'>): string {
    const parts = [season.genres.join(', '), t('rules.never.scope.season', { from: season.seasonFrom, to: season.seasonTo })];
    if (season.slotIds !== undefined && season.slotIds.length > 0) {
        const names = season.slotIds.map(id => slots.find(slot => slot.id === id)?.label ?? id);
        parts.push(t('rules.never.scope.slots', { slots: names.join(', ') }));
    }
    return parts.join(' · ');
}

/** The talk direction: a line the presenters lean on for a few hours, and when it ends. */
function DirectionCard() {
    const { t } = useTranslation('schedule');
    const direction = useTalkDirection();
    const start = useDirectThePresenters();
    const stop = useStopDirecting();
    const [words, setWords] = useState('');
    const [hours, setHours] = useState('3');

    const current = direction.data?.direction;
    const failure = start.isError
        ? apiErrorMessage(start.error, t('rules.direction.failed'))
        : stop.isError
          ? apiErrorMessage(stop.error, t('rules.direction.failed'))
          : undefined;

    return (
        <Card padding="lg">
            <Stack gap="sm">
                <Eyebrow>{t('rules.direction.title')}</Eyebrow>
                <Text size="sm" c="dimmed">
                    {t('rules.direction.description')}
                </Text>
                {failure ? <ErrorAlert title={t('rules.direction.failed')}>{failure}</ErrorAlert> : undefined}

                {current === undefined ? undefined : (
                    <Group justify="space-between" wrap="nowrap">
                        <Text size="sm">{t('rules.direction.current', { words: current.words, until: formatClock(current.endsAt.toJSDate()) })}</Text>
                        <Button size="xs" variant="default" loading={stop.isPending} onClick={() => stop.mutate()}>
                            {t('rules.direction.stop')}
                        </Button>
                    </Group>
                )}

                <Group align="flex-end" gap="sm" wrap="wrap">
                    <Textarea
                        label={t('rules.direction.wordsLabel')}
                        placeholder={t('rules.direction.wordsPlaceholder')}
                        value={words}
                        onChange={event => setWords(event.currentTarget.value)}
                        maxLength={DIRECTION_LENGTH}
                        autosize
                        minRows={1}
                        maxRows={4}
                        style={{ flex: 1, minWidth: 240 }}
                    />
                    <Select
                        label={t('rules.direction.hoursLabel')}
                        data={STEER_HOURS}
                        value={hours}
                        onChange={value => setHours(value ?? '3')}
                        w={120}
                        allowDeselect={false}
                    />
                    <Button
                        disabled={words.trim() === ''}
                        loading={start.isPending}
                        onClick={() => start.mutate({ words: words.trim(), hours: Number(hours) }, { onSuccess: () => setWords('') })}
                    >
                        {current === undefined ? t('rules.direction.start') : t('rules.direction.replace')}
                    </Button>
                </Group>
            </Stack>
        </Card>
    );
}

/** What a never-play rule reads: a genre, an exact tag, a version of a record (live recordings), or a holiday (Christmas). */
type RuleField = BlockRule['field'];

/** The kinds of rule with one value to choose, which the form sends rather than asking for it. */
const FIXED_VALUES: Partial<Record<RuleField, string>> = { version: 'live', holiday: 'christmas' };

/** The sentence under the form for each kind of rule. */
const FIELD_HINTS = { genre: 'genreHint', tag: 'tagHint', version: 'liveHint', holiday: 'christmasHint' } as const satisfies Record<
    RuleField,
    string
>;

/**
 * A rule as the API takes it back. A change replaces the whole rule, so everything it already says is
 * sent with the one thing that moved, or switching it would quietly widen it to always.
 */
function inputOf({ id: _id, inForce: _inForce, ...rule }: BlockRule): BlockRuleInput {
    return rule;
}

/**
 * Never-play rules. Everything about one is set when it is added, save whether it leaves chart shows
 * alone, which sits on its row: that is found out when a chart comes up short, with the rule already there.
 */
function NeverPlayCard() {
    const { t } = useTranslation('schedule');
    const rules = useNeverPlayRules();
    const add = useAddNeverPlayRule();
    const change = useChangeNeverPlayRule();
    const remove = useRemoveNeverPlayRule();
    const [field, setField] = useState<RuleField>('genre');
    // The live-recordings and Christmas rules carry the one value there is, so there is nothing to type.
    const fixed = FIXED_VALUES[field];
    const [value, setValue] = useState('');
    const [seasonFrom, setSeasonFrom] = useState('');
    const [seasonTo, setSeasonTo] = useState('');
    const [fromHour, setFromHour] = useState<number | string>('');
    const [untilHour, setUntilHour] = useState<number | string>('');
    const [modes, setModes] = useState<RuleMode[]>([]);
    const [slotIds, setSlotIds] = useState<string[]>([]);
    const [exceptCharts, setExceptCharts] = useState(false);
    // The same cached list the schedule grid on this page reads, so offering the blocks costs no
    // second request. A block that is deleted later leaves its id on the rule, which `scopeOf` shows.
    const schedule = useSchedule();
    const slots = schedule.data?.slots ?? [];

    const failure = add.isError
        ? apiErrorMessage(add.error, t('rules.never.addFailed'))
        : change.isError
          ? apiErrorMessage(change.error, t('rules.never.changeFailed'))
          : remove.isError
            ? apiErrorMessage(remove.error, t('rules.never.removeFailed'))
            : undefined;

    const submit = () => {
        add.mutate(
            {
                field,
                value: fixed ?? value.trim(),
                ...(seasonFrom.trim() === '' || seasonTo.trim() === '' ? {} : { seasonFrom: seasonFrom.trim(), seasonTo: seasonTo.trim() }),
                ...(typeof fromHour === 'number' && typeof untilHour === 'number' ? { fromHour, untilHour } : {}),
                // Sent only when something was chosen: an empty list means "every one" to the API as
                // well, but an absent field is the shape every unscoped rule already has.
                ...(modes.length === 0 ? {} : { modes }),
                ...(slotIds.length === 0 ? {} : { slotIds }),
                ...(exceptCharts ? { exceptCharts } : {}),
            },
            {
                onSuccess: () => {
                    setValue('');
                    setSeasonFrom('');
                    setSeasonTo('');
                    setFromHour('');
                    setUntilHour('');
                    setModes([]);
                    setSlotIds([]);
                    setExceptCharts(false);
                },
            },
        );
    };

    return (
        <Card padding="lg">
            <Stack gap="sm">
                <Eyebrow>{t('rules.never.title')}</Eyebrow>
                <Text size="sm" c="dimmed">
                    {t('rules.never.description')}
                </Text>
                {rules.isError ? <ErrorAlert title={t('rules.never.readFailed')} error={rules.error} /> : undefined}
                {failure ? <ErrorAlert title={t('rules.never.writeFailed')}>{failure}</ErrorAlert> : undefined}

                {rules.data !== undefined && rules.data.rules.length === 0 ? <EmptyState>{t('rules.never.empty')}</EmptyState> : undefined}
                {(rules.data?.rules ?? []).map(rule => (
                    <Group key={rule.id} justify="space-between" gap="xs">
                        <Stack gap={2}>
                            <Group gap="xs">
                                <Badge size="sm" variant="light" color="gray">
                                    {t(`rules.never.field.${rule.field}`)}
                                </Badge>
                                <Text size="sm" fw={500}>
                                    {nameOf(rule, t)}
                                </Text>
                                <Badge size="sm" variant="light" color={rule.inForce ? 'red' : 'gray'}>
                                    {rule.inForce ? t('rules.never.inForce') : t('rules.never.notNow')}
                                </Badge>
                            </Group>
                            <Text size="xs" c="dimmed">
                                {scopeOf(rule, slots, t)}
                            </Text>
                        </Stack>
                        <Group gap="sm" wrap="nowrap">
                            <Switch
                                size="xs"
                                label={t('rules.never.exceptCharts')}
                                aria-label={t('rules.never.exceptChartsFor', { name: nameOf(rule, t) })}
                                checked={rule.exceptCharts === true}
                                disabled={change.isPending}
                                onChange={event =>
                                    change.mutate({ id: rule.id, rule: { ...inputOf(rule), exceptCharts: event.currentTarget.checked } })
                                }
                            />
                            <Button size="xs" variant="default" disabled={remove.isPending} onClick={() => remove.mutate(rule.id)}>
                                {t('rules.never.remove')}
                            </Button>
                        </Group>
                    </Group>
                ))}

                <Stack gap="xs" pt="sm" style={{ borderTop: '1px solid var(--da-border)' }}>
                    <Group align="flex-end" gap="sm" wrap="wrap">
                        <SegmentedControl
                            value={field}
                            onChange={next => setField(next === 'tag' || next === 'version' || next === 'holiday' ? next : 'genre')}
                            data={[
                                { value: 'genre', label: t('rules.never.field.genre') },
                                { value: 'tag', label: t('rules.never.field.tag') },
                                { value: 'version', label: t('rules.never.versionLive') },
                                { value: 'holiday', label: t('rules.never.holidayChristmas') },
                            ]}
                        />
                        {fixed !== undefined ? undefined : (
                            <TextInput
                                label={field === 'genre' ? t('rules.never.valueGenre') : t('rules.never.valueTag')}
                                value={value}
                                onChange={event => setValue(event.currentTarget.value)}
                                style={{ flex: 1, minWidth: 200 }}
                            />
                        )}
                    </Group>
                    <Text size="xs" c="dimmed">
                        {t(`rules.never.${FIELD_HINTS[field]}`)}
                    </Text>
                    <Group align="flex-end" gap="sm" wrap="wrap">
                        <TextInput
                            label={t('rules.never.seasonFrom')}
                            placeholder="12-01"
                            value={seasonFrom}
                            onChange={event => setSeasonFrom(event.currentTarget.value)}
                            w={110}
                        />
                        <TextInput
                            label={t('rules.never.seasonTo')}
                            placeholder="01-06"
                            value={seasonTo}
                            onChange={event => setSeasonTo(event.currentTarget.value)}
                            w={110}
                        />
                        <NumberInput
                            label={t('rules.never.fromHour')}
                            min={0}
                            max={23}
                            allowDecimal={false}
                            value={fromHour}
                            onChange={setFromHour}
                            w={110}
                        />
                        <NumberInput
                            label={t('rules.never.untilHour')}
                            min={0}
                            max={24}
                            allowDecimal={false}
                            value={untilHour}
                            onChange={setUntilHour}
                            w={110}
                        />
                    </Group>
                    <Switch
                        label={t('rules.never.exceptCharts')}
                        description={t('rules.never.exceptChartsHint')}
                        checked={exceptCharts}
                        onChange={event => setExceptCharts(event.currentTarget.checked)}
                    />
                    <Group align="flex-end" gap="sm" wrap="wrap">
                        <MultiSelect
                            label={t('rules.never.modesLabel')}
                            placeholder={modes.length === 0 ? t('rules.never.modesPlaceholder') : undefined}
                            data={RULE_MODES.map(mode => ({ value: mode, label: t(`rules.never.mode.${mode}`) }))}
                            value={modes}
                            onChange={next => setModes(next.filter(isRuleMode))}
                            clearable
                            style={{ flex: 1, minWidth: 200 }}
                        />
                        <MultiSelect
                            label={t('rules.never.slotsLabel')}
                            placeholder={slotIds.length === 0 ? t('rules.never.slotsPlaceholder') : undefined}
                            data={slots.map(slot => ({ value: slot.id, label: slot.label }))}
                            value={slotIds}
                            onChange={setSlotIds}
                            nothingFoundMessage={t('rules.never.slotsNone')}
                            searchable
                            clearable
                            style={{ flex: 1, minWidth: 200 }}
                        />
                        <Button disabled={fixed === undefined && value.trim() === ''} loading={add.isPending} onClick={submit}>
                            {t('rules.never.add')}
                        </Button>
                    </Group>
                    <Text size="xs" c="dimmed">
                        {t('rules.never.scopeHint')}
                    </Text>
                </Stack>
            </Stack>
        </Card>
    );
}

/** What a rule refuses, as its row names it: its genre or tag, or the words for a kind with one fixed value. */
function nameOf(rule: BlockRule, t: TFunction<'schedule'>): string {
    if (rule.field === 'version') return t('rules.never.versionLive');
    return rule.field === 'holiday' ? t('rules.never.holidayChristmas') : rule.value;
}

/**
 * When a rule holds, in a sentence, or "always" for one with no scope.
 *
 * A block is named by its label. One that has since been deleted is shown by its id rather than
 * dropped: the rule still names it, so it still limits the rule (to a block that never comes on).
 */
function scopeOf(rule: BlockRule, slots: readonly ScheduleSlot[], t: TFunction<'schedule'>): string {
    const parts: string[] = [];
    if (rule.seasonFrom !== undefined && rule.seasonTo !== undefined)
        parts.push(t('rules.never.scope.season', { from: rule.seasonFrom, to: rule.seasonTo }));
    if (rule.fromHour !== undefined && rule.untilHour !== undefined)
        parts.push(t('rules.never.scope.hours', { from: rule.fromHour, until: rule.untilHour }));
    if (rule.modes !== undefined && rule.modes.length > 0)
        parts.push(t('rules.never.scope.modes', { modes: rule.modes.map(mode => t(`rules.never.mode.${mode}`)).join(', ') }));
    if (rule.slotIds !== undefined && rule.slotIds.length > 0) {
        const names = rule.slotIds.map(id => slots.find(slot => slot.id === id)?.label ?? id);
        parts.push(t('rules.never.scope.slots', { slots: names.join(', ') }));
    }
    if (rule.endsAt !== undefined) parts.push(t('rules.never.scope.until', { until: formatClock(rule.endsAt.toJSDate()) }));
    return parts.length === 0 ? t('rules.never.scope.always') : parts.join(' · ');
}
