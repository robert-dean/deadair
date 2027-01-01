import { useEffect, type ReactNode } from 'react';
import { Box, Button, Chip, Divider, Group, SegmentedControl, Stack, Switch, Text, Textarea, TextInput } from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
import { useForm } from '@mantine/form';
import type { MixFlow, ScheduleSlot, ScheduleSlotInput } from '@deadair/sdk';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';

import {
    BriefField,
    CallinsField,
    ChartOrderField,
    ChartPositionsField,
    ConcertsField,
    chartSourceValue,
    EraFields,
    EraNote,
    HostField,
    MixInSimilarField,
    REQUEST_FOLLOW_ON_DEFAULT,
    RequestShowFields,
    requestShowInput,
    RepeatRulesFields,
    repeatRulesInput,
    AvoidMoodsField,
    MoodStagesField,
    EnergyStagesField,
    type EnergyLevel,
    type Mood,
    ShapeFields,
    ShapeNote,
    TalkField,
    SourceField,
    WriterOrderField,
    writerOrderChoice,
    writerOrderInput,
    type WriterOrderChoice,
    sourceValue,
    splitSource,
    stationSourceValue,
} from '../programme/programme.fields';
import { ErrorAlert } from '../shared/error.alert';
import { ShowSectionFrame, ShowSectionNav, showSectionsOf } from './show.sections';
import { ShowSoundField } from './show.sound.field';
import { ShowSummary, type ShowSummaryValues } from './show.summary';
import { ArtistListsField } from './artist.lists.field';
import { FestivalField } from './festival.field';
import { MixFlowField } from '../mix/mix.flow.field';
import { GuestHostsField, guestHostsOf, guestRowOf, guestRowProblem, type GuestRow } from './guest.hosts.field';
import { HostModeField, RotatingHostsField } from './rotating.hosts.field';
import { BLANK_RULE, datesIn, inputOfRule, ruleDraftOf, type RuleDraft } from './occasions.edits';
import { ResumePlaylistField } from './playlist.resume.field';
import { ShufflePlaylistField } from './playlist.shuffle.field';
import { RuleFields, RuleKindField } from './rule.fields';
import { DAYS, minutesToClock, clockToMinutes } from './schedule.day';
import { isSpecial } from './schedule.specials';
import { useOccasions } from '../../api/occasions.queries';
import { weekdayShort } from '../../i18n/format.locale';

/** The ceiling the contract puts on a slot's description, so the box cannot promise more than the API takes. */
export const DESCRIPTION_MAX = 300;

/**
 * Writing one slot of the station's day.
 *
 * ## When it is on is a sentence; what it plays is a form
 *
 * The two halves are different kinds of thing. The name, the days and the two times are one
 * statement — "put the breakfast show on weekdays from six until ten" — and stacking them as four
 * labelled fields turns a thing an operator can say into a thing they have to assemble. What it
 * plays underneath genuinely is a list of separate choices, so it stays a list.
 *
 * **And that second half is not this file's.** A slot is `PutOnAirInput` plus a when-half, so every
 * field below the sentence comes from `programme/programme.fields`, which the desk and the
 * sustaining panel draw from too. See that file for why three copies of one form was three places
 * for one wording to drift.
 *
 * ## Both ends, because a slot is a block
 *
 * It ends when it says it ends rather than when the next one starts, so the day need not be covered
 * and the hours nothing claims play the station's sustaining source. An end BEFORE the start runs
 * past midnight, and the same time at both ends is a full day — which needs no special field,
 * because a zero-length block is not a thing anybody wants.
 *
 * Two blocks may not be on at once. The API refuses that with a sentence rather than resolving it by
 * precedence, and the day toggles are why: "the usual show, except Wednesdays" is the usual one
 * on six days plus a second block on Wednesday, which is visible here and on the grid.
 *
 * ## Saving takes effect at the slot's next boundary; applying is a second, explicit act
 *
 * Save never changes what is on air now. That is the invariant the schedule lives inside rather than
 * a limitation of the page, and the page says so where an operator will read it. On the slot the
 * station is airing there is a second button, Save and apply now, which saves and then asks the
 * station to change the show in place (`POST /schedule/{id}/apply`): the broadcast carries on, and
 * only what can change mid-show does. It is a button rather than a consequence of saving because a
 * label fixed or a change meant for next week must not throw away the rest of today's hour.
 *
 * ## The form, not the page
 *
 * `ShowEditorPage` is the page this is drawn on, and owns the saving. The form reports whether it
 * holds unsaved edits through `onDirtyChange`, which is what the page's guard asks.
 */
export function SlotEditorForm({
    target,
    onCancel,
    onDirtyChange,
    onSubmit,
    onApply,
    onDelete,
    saving,
    applying,
    deleting,
    error,
    applyError,
    airing,
}: SlotEditorFormProps) {
    const { t } = useTranslation(['schedule', 'common']);
    const slot = target?.kind === 'edit' ? target.slot : undefined;
    // Fixed for the life of the form: a weekly slot does not turn into a special by being edited, or
    // the other way round. A special is started from the Specials tab, and the route keys the page on
    // what it is open on, so a different target is a different form.
    const special = isSpecialTarget(target);

    const form = useForm<FormValues>({
        // Read ONCE per mount, which is why the route keys `ShowEditorPage` on what it is open on. A
        // form that survived a close would open showing the last slot's values under the new one's
        // title, and a new slot would open showing the defaults it was first built with.
        initialValues: valuesOf(target),
        enhanceGetInputProps: () => ({}),
        validate: {
            // A slot with no name is what the grid draws as "Untitled", which tells an operator
            // nothing about a block they are looking at to decide something. The API permits it —
            // the column has no minimum — so this is the console refusing to produce one rather than
            // a constraint being enforced twice.
            label: value => (value.trim().length === 0 ? t('slot.nameRequired') : undefined),
            startsAt: value => (clockToMinutes(value) === undefined ? t('validation.time') : undefined),
            endsAt: value => (clockToMinutes(value) === undefined ? t('validation.time') : undefined),
            dates: (value, values) => (special && !values.byRule && (!value[0] || !value[1]) ? t('slot.special.datesRequired') : undefined),
            rule: (value, values) => (special && values.byRule && !ruleIsFinished(value) ? t('slot.special.ruleUnfinished') : undefined),
            // The rows draw their own problems; this only stops the save and says one is there.
            guestHosts: rows => (rows.some(row => guestRowProblem(row) !== undefined) ? t('slot.guests.unfinished') : undefined),
            coHosts: rows => (rows.some(row => guestRowProblem(row) !== undefined) ? t('slot.guests.unfinished') : undefined),
            rotatingHosts: (value, values) => (values.takeTurns && value.length === 0 ? t('slot.rota.pickHosts') : undefined),
        },
    });

    /** What the form says, as the slot to save, or nothing while a time cannot be read. */
    const draftOf = (values: FormValues): ScheduleSlotInput | undefined => {
        const startsAtMinutes = clockToMinutes(values.startsAt);
        const endsAtMinutes = clockToMinutes(values.endsAt);
        if (startsAtMinutes === undefined || endsAtMinutes === undefined) return undefined;

        const source = splitSource(values.source);
        const when = whenOf(values, special);

        // A live show is only its when-half and the mark: nothing of the slot's own airs, so the
        // programme fields are not drawn and nothing from them is sent. `mode` and `onEnd` are required
        // by the contract and mean nothing here, so they go as the slot already had them.
        if (special && values.live && (values.byRule || (values.dates[0] && values.dates[1]))) {
            return {
                label: values.label.trim(),
                startsAtMinutes,
                endsAtMinutes,
                ...when,
                live: true,
                // Always sent, so an emptied box clears it: a rewrite that leaves it out keeps it.
                description: values.description.trim(),
                mode: values.mode,
                onEnd: values.onEnd,
            };
        }

        return {
            label: values.label.trim(),
            startsAtMinutes,
            endsAtMinutes,
            ...when,
            // Always sent, so an emptied box clears it: a rewrite that leaves it out keeps it.
            description: values.description.trim(),
            ...(source === undefined
                ? {}
                : source.kind === 'chart'
                  ? {
                        sourceChartId: source.chartId,
                        sourceChartOrder: values.chartOrder,
                        // Sent only when it is OFF: absent is yes. See `ChartPositionsField`.
                        ...(values.chartPositions ? {} : { chartPositions: false }),
                        // Sent only when it is ON: absent is no.
                        ...(values.concerts ? { concerts: true } : {}),
                    }
                  : source.kind === 'station'
                    ? { sourceStationPlaylistId: source.stationPlaylistId }
                    : { sourcePluginId: source.pluginId, sourcePlaylistId: source.playlistId }),
            // Unticked sends `false`, and ticked sends nothing unless the slot was dry, since a rewrite
            // that leaves it out keeps what the slot had: absent is yes.
            ...(values.beds ? (slot?.beds === false ? { beds: true } : {}) : { beds: false }),
            // A guest slot has no host of its own and nobody sitting in; its hosts take turns. Going back
            // to one host sends an empty list, since a rewrite that leaves the list out keeps it.
            ...(values.takeTurns
                ? { rotatingHosts: values.rotatingHosts }
                : {
                      ...(values.personaId ? { personaId: values.personaId } : {}),
                      ...(guestHostsOf(values.guestHosts).length === 0 ? {} : { guestHosts: guestHostsOf(values.guestHosts) }),
                      ...((slot?.rotatingHosts?.length ?? 0) > 0 ? { rotatingHosts: [] } : {}),
                  }),
            ...(guestHostsOf(values.coHosts).length === 0 ? {} : { coHosts: guestHostsOf(values.coHosts) }),
            ...(values.brief.trim() ? { brief: values.brief.trim() } : {}),
            // An empty box is no bound rather than a zero, and the two ends are independent: a lower
            // bound on its own is "this year onwards".
            ...(typeof values.eraFrom === 'number' ? { eraFrom: values.eraFrom } : {}),
            ...(typeof values.eraTo === 'number' ? { eraTo: values.eraTo } : {}),
            ...(values.moods.length === 0 ? {} : { moods: values.moods }),
            ...(values.avoidMoods.length === 0 ? {} : { avoidMoods: values.avoidMoods }),
            // An empty list only to clear stages the slot had, since a rewrite that leaves the field out keeps them.
            ...(values.energyStages.length > 0
                ? { energyStages: values.energyStages }
                : slot?.energyStages !== undefined && slot.energyStages.length > 0
                  ? { energyStages: [] }
                  : {}),
            // Sent only when it is ON. Absent is no calls, as it is for `putOnAir`.
            ...(values.callins ? { callins: true } : {}),
            // The same three-way, and only beside a playlist, the station's own or a provider's:
            // nothing else is ever mixed into.
            ...(values.mixInSimilar && mixesInto(source) ? { mixInSimilar: true } : {}),
            // Sent only when it is ON, and only beside a playlist: absent is no, and nothing else has a
            // place to pick up from.
            ...(values.resumePlaylist && mixesInto(source) ? { resumePlaylist: true } : {}),
            // Sent only when ON and beside a playlist, for the same reason: absent is no.
            ...(values.shufflePlaylist && mixesInto(source) ? { shufflePlaylist: true } : {}),
            // Absent leaves the switch where it is, so it is sent only when somebody moved it or it is off.
            ...(values.enabled ? (slot?.enabled === false ? { enabled: true } : {}) : { enabled: false }),
            // Sent as `true` only for a setlist, the one mode it changes. A rotation slot that was
            // told to stay silent through the API keeps saying so, since no box here can say it.
            ...(values.mode === 'setlist' && values.breaks ? { breaks: true } : {}),
            // Only a rotation follows a request: a setlist's sequence is somebody's own.
            ...(values.mode === 'rotation' ? requestShowInput(values.requestShow, values.requestFollowOn) : {}),
            ...(values.mode === 'rotation' && slot?.breaks === false ? { breaks: false } : {}),
            // Only a rotation is drawn the boxes, since a setlist and a feature have no repeat rules to
            // lift. Under either of those a value set through the API is kept rather than dropped,
            // since no box here can say it.
            ...(values.mode === 'rotation'
                ? repeatRulesInput(values.repeatWindowDays, values.artistCooldownMinutes, values.maxPerArtist)
                : repeatRulesOf(slot)),
            // Sent whatever the mode, since a feature that is silent today may be given a host later and
            // the field is only hidden there, not cleared. Nothing at all for the station's own.
            ...writerOrderInput(values.writerOrder),
            // Sent only when one is chosen: absent is no festival, and PUT replaces the row.
            ...(values.festivalId === '' ? {} : { festivalId: values.festivalId }),
            // Sent when there are any, and empty when the show had some and they were taken off: a save that
            // leaves them out keeps what the show had.
            ...(values.artistListIds.length === 0 && slot?.artistListIds === undefined ? {} : { artistListIds: values.artistListIds }),
            // Sent when there is one, and as one with no nodes when the show had one and it was
            // removed: a save that leaves it out keeps what the show had. Kept whatever the mode, since
            // the field is only hidden under a setlist, not cleared.
            ...mixFlowInput(values.mixFlow, slot?.mixFlow),
            mode: values.mode,
            onEnd: values.onEnd,
        };
    };

    const submit = form.onSubmit(values => {
        const draft = draftOf(values);
        if (draft !== undefined) onSubmit(draft);
    });

    // The same validation and the same draft as Save, handed to a different callback: the page saves
    // first and applies only once the save has landed, since what is applied is the slot as stored.
    const submitAndApply = form.onSubmit(values => {
        const draft = draftOf(values);
        if (draft !== undefined) onApply?.(draft);
    });

    // Offered only on the slot the station is airing, and only when the page can carry it out. Never on
    // a live show, which the station never changes over onto: Go live on the Desk is how to go now.
    const live = special && form.values.live;
    const offersApply = slot !== undefined && airing === true && onApply !== undefined && !live;

    const sections = showSectionsOf({ live, mode: form.values.mode });

    const dirty = form.isDirty();
    useEffect(() => {
        onDirtyChange?.(dirty);
    }, [dirty, onDirtyChange]);

    return (
        <form onSubmit={submit}>
            <Group align="flex-start" wrap="nowrap" gap="xl">
                {/* The page's parts down the side, on a screen wide enough to keep them beside the form. */}
                <Box visibleFrom="md" w={160} style={STICKY}>
                    <ShowSectionNav sections={sections} />
                </Box>
                <Stack gap="xl" style={{ flex: 1, minWidth: 0 }}>
                    {error ? <ErrorAlert title={t('slot.saveFailedTitle')} error={error} fallback={t('nothingWritten')} /> : undefined}
                    {/* Its own alert rather than the save's, because the save DID land: what failed
                        is only the second half, and saying "could not be saved" would be untrue. */}
                    {applyError ? (
                        <ErrorAlert title={t('slot.apply.failedTitle')} error={applyError} fallback={t('slot.apply.failedFallback')} />
                    ) : undefined}

                    {/* The slot the running order belongs to right now: saving it is real, but the
                        station does not hear it until this block comes round again. Told here,
                        beside the form it is about, rather than left for the caption at the
                        bottom of the page to cover on its own. */}
                    {slot && airing ? <ErrorAlert tone="notice">{t('slot.onAir')}</ErrorAlert> : undefined}
                    <ShowSectionFrame section="when">
                        {/* The when-half as one sentence. Four fields that only make sense together read
                        as four fields when they are stacked and as one statement when they are not,
                        and a schedule is a thing an operator says out loud: "put the breakfast show
                        on weekdays from six until ten". The what-half stays as fields below, because
                        it genuinely is a list of separate choices. */}
                        <Stack gap="xs">
                            <Group gap="xs" align="flex-start" wrap="wrap">
                                <Word>{t('slot.sentence.put')}</Word>
                                <TextInput
                                    aria-label={t('slot.nameLabel')}
                                    placeholder={t('slot.namePlaceholder')}
                                    w={200}
                                    {...form.getInputProps('label')}
                                />
                                <Word>{t('slot.sentence.from')}</Word>
                                <TextInput
                                    aria-label={t('slot.startsAtLabel')}
                                    placeholder="06:00"
                                    w={84}
                                    className="da-num"
                                    {...form.getInputProps('startsAt')}
                                />
                                <Word>{t('slot.sentence.until')}</Word>
                                <TextInput
                                    aria-label={t('slot.endsAtLabel')}
                                    placeholder="10:00"
                                    w={84}
                                    className="da-num"
                                    {...form.getInputProps('endsAt')}
                                />
                            </Group>

                            {/* Asked before the days, because a rule takes them away: it says which day already. */}
                            {special ? (
                                <SegmentedControl
                                    aria-label={t('slot.special.whenLabel')}
                                    size="xs"
                                    w="fit-content"
                                    data={[
                                        { value: 'dates', label: t('slot.special.onDates') },
                                        { value: 'rule', label: t('slot.special.byRule') },
                                    ]}
                                    value={form.values.byRule ? 'rule' : 'dates'}
                                    onChange={value => form.setFieldValue('byRule', value === 'rule')}
                                />
                            ) : undefined}

                            {/* Broken here on purpose rather than left to wrap. The days are the one part
                            that cannot shrink, so a single row would fold at whatever width the page
                            happened to be and the sentence would read as fragments. */}
                            {special && form.values.byRule ? undefined : (
                                <Group gap="xs" align="center" wrap="wrap">
                                    <Word>{t('slot.sentence.on')}</Word>
                                    {/* Chips rather than checkboxes: seven boxes in a row is a form control
                                    that happens to be about days, and seven toggles is the week. Nothing
                                    selected is every day, which the line below says because an empty row
                                    cannot. */}
                                    <Chip.Group multiple value={form.values.days} onChange={days => form.setFieldValue('days', days)}>
                                        <Group gap={4} wrap="wrap">
                                            {DAYS.map(day => (
                                                <Chip key={day} value={String(day)} size="sm" radius="sm">
                                                    {weekdayShort(day)}
                                                </Chip>
                                            ))}
                                        </Group>
                                    </Chip.Group>
                                </Group>
                            )}

                            {/* A special's dates finish the same sentence: "put Halloween from eight
                            until eleven, between the 31st of October and the 31st of October". */}
                            {special && form.values.byRule ? (
                                <SpecialRuleField
                                    draft={form.values.rule}
                                    error={form.errors.rule}
                                    onChange={part => form.setFieldValue('rule', { ...form.values.rule, ...part })}
                                />
                            ) : undefined}

                            {special && !form.values.byRule ? (
                                <Group gap="xs" align="flex-start" wrap="wrap">
                                    <Word>{t('slot.special.between')}</Word>
                                    <DatePickerInput
                                        type="range"
                                        allowSingleDateInRange
                                        aria-label={t('slot.special.datesLabel')}
                                        placeholder={t('slot.special.datesPlaceholder')}
                                        valueFormat="D MMM YYYY"
                                        // No weekend colouring, as on the timetable: red is the on-air
                                        // tally in this console, and a station's Saturday is not a
                                        // different kind of day from its Tuesday.
                                        weekendDays={[]}
                                        miw={240}
                                        value={form.values.dates}
                                        onChange={dates => form.setFieldValue('dates', [dates[0] ?? null, dates[1] ?? null])}
                                        error={form.errors.dates}
                                    />
                                </Group>
                            ) : undefined}
                        </Stack>

                        {/* What a listener is told the show is. Beside the name rather than among the
                        programme fields, because a live booking has one too, and it is the name's
                        companion rather than an instruction: the brief further down is the presenter's. */}
                        <Textarea
                            label={t('slot.descriptionLabel')}
                            description={t('slot.descriptionHelp')}
                            placeholder={t('slot.descriptionPlaceholder')}
                            autosize
                            minRows={2}
                            maxLength={DESCRIPTION_MAX}
                            {...form.getInputProps('description')}
                        />

                        <Switch
                            label={t('slot.enabledLabel')}
                            description={t('slot.enabledDescription')}
                            {...form.getInputProps('enabled', { type: 'checkbox' })}
                        />

                        {special && !form.values.byRule ? (
                            <Switch
                                label={t('slot.special.yearlyLabel')}
                                description={t('slot.special.yearlyDescription')}
                                {...form.getInputProps('yearly', { type: 'checkbox' })}
                            />
                        ) : undefined}

                        {/* A presenter's booking rather than a programme. Only on a special, because a
                        booking is for a date, and it takes every programme field below away: nothing
                        of the slot's own airs, since the weekly show plays until the encoder is heard. */}
                        {special ? (
                            <Switch
                                label={t('slot.special.liveLabel')}
                                description={t('slot.special.liveDescription')}
                                {...form.getInputProps('live', { type: 'checkbox' })}
                            />
                        ) : undefined}

                        <Text size="xs" c="dimmed">
                            {form.values.days.length === 0 && !(special && form.values.byRule)
                                ? `${special ? t('slot.special.everyDay') : t('slot.everyDay')} `
                                : ''}
                            {live
                                ? t('slot.special.liveNote')
                                : !special
                                  ? t('slot.times')
                                  : form.values.byRule
                                    ? t('slot.special.ruleNote')
                                    : t('slot.special.note')}
                        </Text>
                    </ShowSectionFrame>
                    {live ? undefined : (
                        <>
                            <ShowSectionFrame section="presents">
                                <HostModeField takeTurns={form.values.takeTurns} onChange={value => form.setFieldValue('takeTurns', value)} />
                                {form.values.takeTurns ? (
                                    <RotatingHostsField
                                        value={form.values.rotatingHosts}
                                        onChange={value => form.setFieldValue('rotatingHosts', value)}
                                        taken={form.values.coHosts.map(row => row.personaId)}
                                        {...(typeof form.errors.rotatingHosts === 'string' ? { error: form.errors.rotatingHosts } : {})}
                                    />
                                ) : (
                                    <>
                                        <HostField {...form.getInputProps('personaId')} />
                                        {/* Under the host it sits in for. */}
                                        <GuestHostsField
                                            rows={form.values.guestHosts}
                                            onChange={rows => form.setFieldValue('guestHosts', rows)}
                                            {...(form.values.personaId ? { ownHostId: form.values.personaId } : {})}
                                            {...(form.errors.guestHosts === undefined ? {} : { errors: form.values.guestHosts.map(guestRowProblem) })}
                                            taken={form.values.coHosts.map(row => row.personaId)}
                                        />
                                    </>
                                )}

                                {/* Beside the host, rather than instead of them. */}
                                <GuestHostsField
                                    role="cohost"
                                    rows={form.values.coHosts}
                                    onChange={rows => form.setFieldValue('coHosts', rows)}
                                    {...(form.values.personaId && !form.values.takeTurns ? { ownHostId: form.values.personaId } : {})}
                                    {...(form.errors.coHosts === undefined ? {} : { errors: form.values.coHosts.map(guestRowProblem) })}
                                    taken={form.values.takeTurns ? form.values.rotatingHosts : form.values.guestHosts.map(row => row.personaId)}
                                />
                            </ShowSectionFrame>
                            <ShowSectionFrame section="music">
                                <SourceField description={t('slot.sourceDescription')} stationPlaylists {...form.getInputProps('source')} />

                                {/* Only under a chart, because it means nothing under anything else. A row that
                        sat there greyed out for every playlist would be a control explaining its own
                        irrelevance on the page an operator uses most. */}
                                {splitSource(form.values.source)?.kind === 'chart' ? (
                                    <>
                                        <ChartOrderField {...form.getInputProps('chartOrder')} />
                                        <ChartPositionsField {...form.getInputProps('chartPositions', { type: 'checkbox' })} />
                                    </>
                                ) : undefined}
                                <ShapeFields mode={form.getInputProps('mode')} onEnd={form.getInputProps('onEnd')} />

                                <ShapeNote what="block" />
                                {/* Beside the shape, because it is the other half of how the block plays its
                        playlist: the shape says what happens at the end of it, this says where it
                        starts. Only under a playlist, for the chart fields' reason above. */}
                                {mixesInto(splitSource(form.values.source)) ? (
                                    <ResumePlaylistField
                                        input={form.getInputProps('resumePlaylist', { type: 'checkbox' })}
                                        {...(slot === undefined ? {} : { slotId: slot.id })}
                                        saved={slot?.resumePlaylist === true && form.values.source === valuesOf(target).source}
                                    />
                                ) : undefined}

                                {mixesInto(splitSource(form.values.source)) ? (
                                    <ShufflePlaylistField input={form.getInputProps('shufflePlaylist', { type: 'checkbox' })} />
                                ) : undefined}
                                {mixesInto(splitSource(form.values.source)) ? (
                                    <MixInSimilarField {...form.getInputProps('mixInSimilar', { type: 'checkbox' })} />
                                ) : undefined}
                                {form.values.mode === 'rotation' ? (
                                    <RequestShowFields
                                        on={form.getInputProps('requestShow', { type: 'checkbox' })}
                                        count={form.getInputProps('requestFollowOn')}
                                    />
                                ) : undefined}
                                <BriefField {...form.getInputProps('brief')} />
                                <ArtistListsField value={form.values.artistListIds} onChange={ids => form.setFieldValue('artistListIds', ids)} />
                                <FestivalField {...form.getInputProps('festivalId')} value={form.values.festivalId} />
                                <EraFields from={form.getInputProps('eraFrom')} to={form.getInputProps('eraTo')} />

                                <EraNote />

                                <MoodStagesField value={form.values.moods} onChange={moods => form.setFieldValue('moods', moods)} />

                                <AvoidMoodsField
                                    value={form.values.avoidMoods}
                                    leaning={form.values.moods}
                                    onChange={moods => form.setFieldValue('avoidMoods', moods)}
                                />

                                <EnergyStagesField value={form.values.energyStages} onChange={stages => form.setFieldValue('energyStages', stages)} />
                                {/* Only a rotation picks its own records, so only a rotation has a flow to judge them by. */}
                                {form.values.mode === 'rotation' ? (
                                    <MixFlowField
                                        value={form.values.mixFlow}
                                        onChange={flow => form.setFieldValue('mixFlow', flow)}
                                        showName={form.values.label}
                                        brief={form.values.brief}
                                        period={periodOf(form.values.eraFrom, form.values.eraTo)}
                                        changed={form.isDirty('mixFlow')}
                                    />
                                ) : undefined}
                            </ShowSectionFrame>
                            <ShowSectionFrame section="says">
                                {/* A feature airs without a word from the host, so there is nothing to write first. */}
                                {form.values.mode === 'feature' ? undefined : <WriterOrderField {...form.getInputProps('writerOrder')} />}
                                {form.values.mode === 'setlist' ? <TalkField {...form.getInputProps('breaks', { type: 'checkbox' })} /> : undefined}
                                <CallinsField {...form.getInputProps('callins', { type: 'checkbox' })} />
                                <ConcertsField {...form.getInputProps('concerts', { type: 'checkbox' })} />
                            </ShowSectionFrame>
                            <ShowSectionFrame section="sound">
                                <ShowSoundField slotId={slot?.id} beds={form.getInputProps('beds', { type: 'checkbox' })} />
                            </ShowSectionFrame>
                            {form.values.mode === 'rotation' ? (
                                <ShowSectionFrame section="repeat">
                                    <RepeatRulesFields
                                        window={form.getInputProps('repeatWindowDays')}
                                        cooldown={form.getInputProps('artistCooldownMinutes')}
                                        perArtist={form.getInputProps('maxPerArtist')}
                                    />
                                </ShowSectionFrame>
                            ) : undefined}
                        </>
                    )}
                    <Stack gap="md">
                        <Text size="xs" c="dimmed">
                            {live ? t('slot.special.liveSavingNote') : t('slot.savingNote')}
                        </Text>

                        <Divider />

                        <Group justify="space-between">
                            {/* Delete lives here rather than on a card, because the grid has no room for
                            a per-block control and because deleting a slot is a decision made while
                            looking at what it says. Nothing is on air over it: the station keeps
                            playing what it has until the next slot begins. */}
                            {slot ? (
                                <Button variant="subtle" color="red" loading={deleting} onClick={() => onDelete(slot.id)}>
                                    {t('action.delete')}
                                </Button>
                            ) : (
                                <span />
                            )}
                            <Group gap="xs">
                                <Button variant="default" onClick={onCancel}>
                                    {t('common:action.cancel')}
                                </Button>
                                {/* The plain save stays the form's submit, so Enter keeps doing what it
                                always did: nothing on air changes unless somebody asks for it. */}
                                <Button type="submit" variant={offersApply ? 'default' : 'filled'} loading={saving} disabled={applying}>
                                    {t('action.save')}
                                </Button>
                                {offersApply ? (
                                    <Button type="button" loading={applying} disabled={saving} onClick={() => submitAndApply()}>
                                        {t('action.saveAndApply')}
                                    </Button>
                                ) : undefined}
                            </Group>
                        </Group>
                    </Stack>
                </Stack>
                {/* What the form adds up to, read as it stands, on a screen with room for a third column. */}
                <Box visibleFrom="lg" w={280} style={STICKY}>
                    <ShowSummary values={summaryOf(form.values, special)} />
                </Box>
            </Group>
        </form>
    );
}

/**
 * One word of the sentence.
 *
 * The line height is the height of an input rather than of the text, which is what keeps the words
 * sitting on the same baseline as the fields between them. Centring the row instead would work until
 * a field showed a validation message underneath and dragged its neighbours down with it.
 */
function Word({ children }: { children: ReactNode }) {
    return (
        <Text size="sm" c="dimmed" style={{ lineHeight: '36px' }}>
            {children}
        </Text>
    );
}

/**
 * What the editor is open on: a slot is that slot, and a new one may arrive
 * knowing where on the grid it was asked for.
 *
 * A union rather than `slot | null | undefined` because the two states read differently at every use
 * — the title, the Delete button and the initial values all branch on it — and because a new slot is
 * no longer nothing: clicking six on a Wednesday means six on a Wednesday, and that has to be
 * carried.
 */
export type EditorTarget = { kind: 'edit'; slot: ScheduleSlot } | { kind: 'new'; startsAtMinutes?: number; days?: number[]; special?: boolean };

/**
 * The rule half of the sentence. Its own component so the calendars are only asked for once somebody
 * chooses a rule: the months of each are read off the station, as the Occasions tab reads them.
 */
function SpecialRuleField({ draft, error, onChange }: { draft: RuleDraft; error: ReactNode; onChange: (part: Partial<RuleDraft>) => void }) {
    const occasions = useOccasions();

    return (
        <Stack gap="xs">
            <RuleKindField draft={draft} set={onChange} />
            <RuleFields draft={draft} calendars={occasions.data?.calendars ?? []} set={onChange} />
            {error === undefined || error === null ? undefined : (
                <Text size="xs" c="red">
                    {error}
                </Text>
            )}
        </Stack>
    );
}

/**
 * When the slot runs, as the wire says it: its weekdays, and on a special its dates or its rule.
 *
 * A rule sends no weekdays, because the station refuses them beside one. Dates are both ends or
 * neither, the validator having refused one without the other, and `yearly` goes only when it is on,
 * since absent is a one-off.
 */
function whenOf(values: FormValues, special: boolean): Pick<ScheduleSlotInput, 'days' | 'startsOn' | 'endsOn' | 'yearly' | 'recurrence'> {
    if (special && values.byRule) return { days: [], recurrence: inputOfRule(values.rule) };

    return {
        days: values.days.map(Number),
        ...(special && values.dates[0] && values.dates[1]
            ? { startsOn: values.dates[0], endsOn: values.dates[1], ...(values.yearly ? { yearly: true } : {}) }
            : {}),
    };
}

/** Whether a rule has what it needs to be sent. The station says what is wrong with the rest, such as the 31st of June. */
function ruleIsFinished(rule: RuleDraft): boolean {
    if (rule.ruleKind === 'calendar') return rule.calendarMonth !== '';
    if (rule.ruleKind === 'dates') return datesIn(rule.dates).length > 0;
    return true;
}

function isSpecialTarget(target: EditorTarget | undefined): boolean {
    return target?.kind === 'edit' ? isSpecial(target.slot) : target?.special === true;
}

/** What the editor is called while it is open on `target`: a new or an existing slot, weekly or special. */
export function slotEditorTitle(t: TFunction<['schedule', 'common']>, target: EditorTarget | undefined): string {
    const editing = target?.kind === 'edit';
    if (isSpecialTarget(target)) return editing ? t('slot.special.editTitle') : t('slot.special.newTitle');

    return editing ? t('slot.editTitle') : t('slot.newTitle');
}

export interface SlotEditorFormProps {
    target: EditorTarget;
    /** The Cancel button. */
    onCancel: () => void;
    /** Told whenever the form gains or loses unsaved edits. */
    onDirtyChange?: (dirty: boolean) => void;
    onSubmit: (draft: ScheduleSlotInput) => void;
    /**
     * Save the slot and apply it to the show on air. Absent means the page cannot, and no button is
     * drawn for it; present, it is still offered only while {@link airing}.
     */
    onApply?: (draft: ScheduleSlotInput) => void;
    onDelete: (id: string) => void;
    saving: boolean;
    /** Whether a save-and-apply is in flight, for its own button's spinner. */
    applying?: boolean;
    deleting: boolean;
    error?: unknown;
    /** The apply half failing after the save landed. Drawn apart from {@link error}, which means nothing was written. */
    applyError?: unknown;
    /** Whether `target` is the slot the running order currently belongs to. Undefined for a new slot. */
    airing?: boolean;
}

interface FormValues {
    label: string;
    startsAt: string;
    endsAt: string;
    days: string[];
    /** A playlist pair or a chart id as one tagged option value, since a picker holds one string. */
    source: string;
    /** Which way round a chart is played. Sent only when the source IS one; meaningless otherwise. */
    chartOrder: NonNullable<ScheduleSlot['sourceChartOrder']>;
    /** Ticked sends nothing, which is yes; unticked sends `false`. Drawn only for a chart. */
    chartPositions: boolean;
    concerts: boolean;
    /** Whether the show's written breaks air over a music bed. Absent on the slot is yes. */
    beds: boolean;
    /** The festival this slot is built around, by id. Empty is none. */
    festivalId: string;
    /** The artist lists this slot's show plays from, by id. */
    artistListIds: string[];
    /** The show's mix flow. Absent, or one with no nodes, is none. */
    mixFlow: MixFlow | undefined;
    personaId: string;
    brief: string;
    /** What a listener is told the show is. Empty is none. */
    description: string;
    /** Empty string is Mantine's "nothing typed" for a NumberInput, and it means no bound. */
    eraFrom: number | string;
    eraTo: number | string;
    /** Empty string is the Select cleared, which is no lean. */
    moods: Mood[];
    /** Empty is nothing avoided, and sends nothing. */
    avoidMoods: Mood[];
    /** Empty is no lean: sends nothing for a slot that had none, and an empty list to clear one that had some. */
    energyStages: EnergyLevel[];
    /** Ticked sends `true`; unticked sends nothing, which is no calls. See `CallinsField`. */
    callins: boolean;
    /** Ticked sends `true`; unticked sends nothing, which leaves `rotation.mixInSimilar` standing. Drawn only for a playlist. */
    mixInSimilar: boolean;
    /** Ticked sends `resumePlaylist: true`; unticked sends nothing, which is no. Drawn only for a playlist. See `ResumePlaylistField`. */
    resumePlaylist: boolean;
    /** Ticked sends `shufflePlaylist: true`; unticked sends nothing, which is no. Drawn only for a playlist. See `ShufflePlaylistField`. */
    shufflePlaylist: boolean;
    /** Off keeps the slot without it ever going on air. */
    enabled: boolean;
    /** A special's first and last date as `YYYY-MM-DD`, null until picked. Unused on a weekly slot. */
    dates: [string | null, string | null];
    /** Ticked sends `yearly: true`; unticked sends nothing, which is a one-off. */
    yearly: boolean;
    /** Whether a special runs by a rule rather than on its dates. Unused on a weekly slot. */
    byRule: boolean;
    /** The rule it runs by, kept while the choice is on dates so switching back loses nothing typed. */
    rule: RuleDraft;
    /** Ticked makes a special a booked live show, which sends only the when-half. Unused on a weekly slot. */
    live: boolean;
    /** Ticked sends `breaks: true`, a setlist with a host. Drawn only for a setlist. */
    breaks: boolean;
    /** Ticked sends `requestShow: true`; unticked sends nothing. Drawn only for a rotation. See `RequestShowFields`. */
    requestShow: boolean;
    /** Empty string is Mantine's "nothing typed", which sends no count and takes the API's default. */
    requestFollowOn: number | string;
    /** Empty string keeps the station's setting; `0` lifts the rule. Drawn only for a rotation. See `RepeatRulesFields`. */
    repeatWindowDays: number | string;
    artistCooldownMinutes: number | string;
    maxPerArtist: number | string;
    /** Which writer the block asks first, or the station's own. See `WriterOrderField`. */
    writerOrder: WriterOrderChoice;
    /** Who sits in for the host, and when. See `GuestHostsField`. */
    guestHosts: GuestRow[];
    /** Who presents beside the host, and when. The same rows, with "every night" offered too. */
    coHosts: GuestRow[];
    /** Whether this is a guest slot, whose hosts take turns. Then the host and guest hosts are not sent. */
    takeTurns: boolean;
    /** A guest slot's hosts, by id. Kept while one host is chosen, so switching back loses nothing. */
    rotatingHosts: string[];
    mode: ScheduleSlot['mode'];
    onEnd: ScheduleSlot['onEnd'];
}

function valuesOf(target?: EditorTarget): FormValues {
    const slot = target?.kind === 'edit' ? target.slot : undefined;
    const prefill = target?.kind === 'new' ? target : undefined;

    return {
        label: slot?.label ?? '',
        // A block asked for by clicking the grid knows its hour; one from the button starts at six,
        // which is where a station's day usually does. Three hours long either way, because a block
        // has to have a length and there is no better guess than a plausible one.
        startsAt: minutesToClock(slot?.startsAtMinutes ?? prefill?.startsAtMinutes ?? 6 * 60),
        endsAt: minutesToClock(slot?.endsAtMinutes ?? (prefill?.startsAtMinutes ?? 6 * 60) + 3 * 60),
        days: (slot?.days ?? prefill?.days ?? []).map(String),
        source: slot?.sourceChartId
            ? chartSourceValue(slot.sourceChartId)
            : slot?.sourceStationPlaylistId
              ? stationSourceValue(slot.sourceStationPlaylistId)
              : slot?.sourcePluginId && slot.sourcePlaylistId
                ? sourceValue(slot.sourcePluginId, slot.sourcePlaylistId)
                : '',
        // Only ever sent alongside a chart, so a slot that has never been one still carries the
        // default the API would have applied anyway.
        chartOrder: slot?.sourceChartOrder ?? 'countdown',
        chartPositions: slot?.chartPositions ?? true,
        concerts: slot?.concerts ?? false,
        beds: slot?.beds ?? true,
        festivalId: slot?.festivalId ?? '',
        artistListIds: [...(slot?.artistListIds ?? [])],
        mixFlow: slot?.mixFlow,
        personaId: slot?.personaId ?? '',
        brief: slot?.brief ?? '',
        description: slot?.description ?? '',
        eraFrom: slot?.eraFrom ?? '',
        eraTo: slot?.eraTo ?? '',
        moods: slot?.moods ?? [],
        avoidMoods: slot?.avoidMoods ?? [],
        energyStages: slot?.energyStages ?? [],
        callins: slot?.callins ?? false,
        mixInSimilar: slot?.mixInSimilar ?? false,
        resumePlaylist: slot?.resumePlaylist === true,
        shufflePlaylist: slot?.shufflePlaylist === true,
        enabled: slot?.enabled !== false,
        dates: [slot?.startsOn ?? null, slot?.endsOn ?? null],
        yearly: slot?.yearly ?? false,
        byRule: slot?.recurrence !== undefined,
        rule: slot?.recurrence === undefined ? BLANK_RULE : ruleDraftOf(slot.recurrence),
        live: slot?.live === true,
        breaks: slot?.breaks === true,
        requestShow: slot?.requestShow === true,
        requestFollowOn: slot?.requestFollowOn ?? REQUEST_FOLLOW_ON_DEFAULT,
        repeatWindowDays: slot?.repeatWindowDays ?? '',
        artistCooldownMinutes: slot?.artistCooldownMinutes ?? '',
        maxPerArtist: slot?.maxPerArtist ?? '',
        writerOrder: writerOrderChoice(slot?.writerOrder),
        guestHosts: (slot?.guestHosts ?? []).map(guestRowOf),
        coHosts: (slot?.coHosts ?? []).map(guestRowOf),
        takeTurns: (slot?.rotatingHosts?.length ?? 0) > 0,
        rotatingHosts: [...(slot?.rotatingHosts ?? [])],
        mode: slot?.mode ?? 'rotation',
        onEnd: slot?.onEnd ?? 'extend',
    };
}

/** The show's period as two years, either of them absent, for the canvas's Picks. */
const periodOf = (from: number | string, to: number | string): { from?: number; to?: number } => ({
    ...(typeof from === 'number' ? { from } : {}),
    ...(typeof to === 'number' ? { to } : {}),
});

/** Where the two side columns stay while the form scrolls: under the header, with the page's own margin. */
const STICKY = { position: 'sticky', top: 'calc(var(--app-shell-header-height, 52px) + var(--mantine-spacing-md))', flexShrink: 0 } as const;

/** The few fields the summary beside the form reads. */
function summaryOf(values: FormValues, special: boolean): ShowSummaryValues {
    return {
        label: values.label,
        startsAt: values.startsAt,
        endsAt: values.endsAt,
        days: values.days,
        special,
        byRule: values.byRule,
        dates: values.dates,
        yearly: values.yearly,
        enabled: values.enabled,
        live: special && values.live,
        personaId: values.takeTurns ? '' : values.personaId,
        guestCount: values.takeTurns ? 0 : values.guestHosts.length,
        rotaCount: values.takeTurns ? values.rotatingHosts.length : 0,
        coHostCount: values.coHosts.length,
        sourceKind: splitSource(values.source)?.kind,
        mode: values.mode,
        description: values.description,
        brief: values.brief,
        eraFrom: values.eraFrom,
        eraTo: values.eraTo,
        moods: values.moods,
        energyStages: values.energyStages,
        artistListCount: values.artistListIds.length,
        mixFlow: values.mode === 'rotation' && values.mixFlow !== undefined && values.mixFlow.nodes.length > 0,
        callins: values.callins,
    };
}

/** The repeat rules a saved slot already carries, to keep them under a mode that draws no boxes for them. */
const repeatRulesOf = (slot: ScheduleSlot | undefined): Pick<ScheduleSlotInput, 'repeatWindowDays' | 'artistCooldownMinutes' | 'maxPerArtist'> => ({
    ...(slot?.repeatWindowDays === undefined ? {} : { repeatWindowDays: slot.repeatWindowDays }),
    ...(slot?.artistCooldownMinutes === undefined ? {} : { artistCooldownMinutes: slot.artistCooldownMinutes }),
    ...(slot?.maxPerArtist === undefined ? {} : { maxPerArtist: slot.maxPerArtist }),
});

/** Whether records that sound like this source can be mixed into it: a playlist of either kind, and nothing else. */
const mixesInto = (source: ReturnType<typeof splitSource>): boolean => source?.kind === 'playlist' || source?.kind === 'station';

/** What a save says about the show's mix flow: the flow, a flow with no nodes to clear one, or nothing to keep it. */
export function mixFlowInput(flow: MixFlow | undefined, saved: MixFlow | undefined): Pick<ScheduleSlotInput, 'mixFlow'> {
    if (flow !== undefined && flow.nodes.length > 0) return { mixFlow: flow };
    if (saved !== undefined && saved.nodes.length > 0) return { mixFlow: { version: 1, nodes: [], links: [] } };
    return {};
}
