import { useState } from 'react';
import { Button, Divider, Group, Modal, SegmentedControl, Stack, Text, Tooltip } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useTranslation } from 'react-i18next';
import type { StationMode, StationOnEnd, StationOrder } from '@deadair/sdk';

import { usePutStationOnAir, useReplanOrder } from '../../api/director.queries';
import { apiErrorMessage } from '../../api/sdk.error';
import {
    BriefField,
    CallinsField,
    EraFields,
    EraNote,
    HostField,
    REQUEST_FOLLOW_ON_DEFAULT,
    RequestRulesFields,
    requestRulesInput,
    RequestShowFields,
    requestShowInput,
    RepeatRulesFields,
    repeatRulesInput,
    ShapeFields,
    ShapeNote,
    TalkField,
    WriterOrderField,
    writerOrderInput,
    type WriterOrderChoice,
} from '../programme/programme.fields';
import { ErrorAlert } from '../shared/error.alert';
import { RouteFields } from './route.fields';

/**
 * Changing what the station is playing, and saying whether this is still the same show.
 *
 * ## Why one control rather than two
 *
 * This replaces Replan and the desk's briefing card, which were never two forms. `ReplanStationInput`
 * is `{ count?, brief? }` — a strict subset of `PutOnAirInput` — so the two differed on exactly one
 * axis, and that axis was encoded as *which of two differently-shaped controls you clicked*. The
 * evidence it was wrong is that both components had to spend a paragraph defining themselves against
 * the other, and the briefing card was the only always-open form in a row of popovers.
 *
 * The axis is a question instead: **does this stay the same show?** Keeping it holds the
 * `broadcastId`, the host, the slot stamp and the record that is playing, and regenerates the tail.
 * Starting a new one resets all of that and stops what is playing.
 *
 * ## The scope changes which fields EXIST, not which are greyed out
 *
 * A replan can only carry a brief: `replanOrder` posts a `reprogramme` of the brief and sends a job, and the host,
 * the period and the source are read off the running order it is already on. So under "keep this
 * show" the rest of the form is absent, with one sentence saying where those live, rather than
 * present and disabled. A wall of greyed inputs is a worse answer than an absence plus a reason —
 * it invites the operator to try, and says nothing about why they cannot.
 *
 * ## The default is the safe half, and the two are not the same size of decision
 *
 * "Keep this show" cuts nobody off. "Start a new show" is heard by everybody listening within a
 * record. The old briefing card carried an orange line saying so and it is kept, because the
 * segmented control makes the two look like peers and one of them is not.
 *
 * ## Seeding differs by scope on purpose
 *
 * Keeping seeds the brief off the running order, so clearing it is an obvious gesture and the
 * operator can see what is currently steering the refills. Starting opens empty, because it mints a
 * new broadcast rather than editing this one — both behaviours carried over from the components this
 * replaces, where they were correct for the same reasons.
 */
export interface PlanTheStationProps {
    /** The broadcast this would change, for seeding and for whether there is one to keep. */
    order?: StationOrder;
    disabled?: boolean;
}

type Scope = 'keep' | 'new';

export function PlanTheStation({ order, disabled = false }: PlanTheStationProps) {
    const { t } = useTranslation(['onair', 'common']);
    const [opened, setOpened] = useState(false);
    // Safe side first. It is also the commoner want: most of the time an operator does not like what
    // is coming, not what is on.
    const [scope, setScope] = useState<Scope>('keep');

    const replan = useReplanOrder();
    const onAir = usePutStationOnAir();

    const brief = order?.brief ?? '';
    const form = useForm<FormValues>({ initialValues: valuesOf(order) });

    // Nothing is on, so there is no show to keep and the choice is not a choice.
    const nothingOn = order === undefined || order.items.length === 0;
    const keeping = scope === 'keep' && !nothingOn;

    const failure = replan.isError
        ? apiErrorMessage(replan.error, t('plan.replanFailed'))
        : onAir.isError
          ? apiErrorMessage(onAir.error, t('plan.onAirFailed'))
          : undefined;

    // Seeded HERE rather than through `initialValues`, which `useForm` reads once per mount. This
    // component is mounted with the desk and the running order arrives on a poll after it, so a
    // form seeded at mount would open showing an empty brief on a broadcast that has one. Opening
    // is also the right moment for the other reason: a draft abandoned last time should not still
    // be sitting in the box.
    const open = () => {
        form.setValues(valuesOf(order));
        setScope(nothingOn ? 'new' : 'keep');
        setOpened(true);
    };

    const close = () => {
        setOpened(false);
        replan.reset();
        onAir.reset();
    };

    const send = () => {
        const asked = form.values.brief.trim();

        if (keeping) {
            // Sent only when it actually differs. Absent keeps whatever the broadcast carries and an
            // empty string CLEARS it, so passing the box back unchanged would turn "I did not touch
            // this" into a rewrite of the same words.
            replan.mutate(asked === brief ? {} : { brief: asked });
            close();
            return;
        }

        const routeFrom = form.values.routeFrom.trim();
        const routeTo = form.values.routeTo.trim();
        const routed = routeFrom.length > 0 && routeTo.length > 0;
        if (asked.length === 0 && !routed) return;

        onAir.mutate(
            {
                // No name: the station names a briefed broadcast after its brief, cut to fit the
                // label. Sending the brief as the name too made any brief past the name's 200
                // characters fail whole, though the box takes 500. A route with no brief is named
                // for its two ends by the station.
                ...(asked.length === 0 ? {} : { brief: asked }),
                ...(routed ? { routeFrom, routeTo } : {}),
                ...(form.values.personaId ? { personaId: form.values.personaId } : {}),
                ...(typeof form.values.eraFrom === 'number' ? { eraFrom: form.values.eraFrom } : {}),
                ...(typeof form.values.eraTo === 'number' ? { eraTo: form.values.eraTo } : {}),
                // Sent only when it is ON. Absent is no calls: nothing station-wide stands behind it.
                ...(form.values.callins ? { callins: true } : {}),
                // Only a setlist is changed by it: a rotation already talks and a feature never does.
                ...(form.values.mode === 'setlist' && form.values.breaks ? { breaks: true } : {}),
                // Only a rotation follows a request: a setlist's sequence is somebody's own.
                ...(form.values.mode === 'rotation' ? requestShowInput(form.values.requestShow, form.values.requestFollowOn) : {}),
                // A request show's own request rules, and only on one: see `RequestRulesFields`.
                ...(form.values.mode === 'rotation' && form.values.requestShow
                    ? requestRulesInput(form.values.requestCooldownMinutes, form.values.requestMaxOpen)
                    : {}),
                // Only a rotation has repeat rules to lift: see `RepeatRulesFields`.
                ...(form.values.mode === 'rotation'
                    ? repeatRulesInput(form.values.repeatWindowDays, form.values.artistCooldownMinutes, form.values.maxPerArtist)
                    : {}),
                // Nothing for a feature, which has no host to write for; see `WriterOrderField`.
                ...(form.values.mode === 'feature' ? {} : writerOrderInput(form.values.writerOrder)),
                mode: form.values.mode,
                onEnd: form.values.onEnd,
            },
            { onSuccess: close },
        );
    };

    const busy = replan.isPending || onAir.isPending;

    return (
        <>
            <Tooltip label={t('plan.hint')} multiline maw={320}>
                <Button variant="light" size="compact-md" disabled={disabled} onClick={open}>
                    {t('plan.button')}
                </Button>
            </Tooltip>

            <Modal opened={opened} onClose={close} title={t('plan.title')} size="lg">
                <Stack gap="md">
                    {failure ? <ErrorAlert>{failure}</ErrorAlert> : undefined}

                    {nothingOn ? undefined : (
                        <SegmentedControl
                            fullWidth
                            value={scope}
                            onChange={value => setScope(value as Scope)}
                            data={[
                                { value: 'keep', label: t('plan.scope.keep') },
                                { value: 'new', label: t('plan.scope.new') },
                            ]}
                        />
                    )}

                    {keeping ? <Text size="sm">{t('plan.keepIntro')}</Text> : <Text size="sm">{t('plan.newIntro')}</Text>}

                    {!keeping && !nothingOn ? (
                        <Text size="sm" c="orange.4">
                            {t('plan.newWarning')}
                        </Text>
                    ) : undefined}

                    <BriefField description={keeping ? t('plan.keepBrief') : t('plan.newBrief')} {...form.getInputProps('brief')} />

                    {keeping ? (
                        // Absent rather than disabled. A replan carries a brief and nothing else:
                        // the host, the period and the shape are bound to the broadcast, and the
                        // command that could change them is the one that ends it.
                        <Text size="xs" c="dimmed">
                            {t('plan.keepBound')}
                        </Text>
                    ) : (
                        <>
                            <Group justify="flex-end">
                                <Tooltip label={t('plan.partyHint')} multiline maw={320}>
                                    <Button variant="subtle" size="compact-sm" onClick={() => form.setValues(PARTY_NIGHT)}>
                                        {t('plan.party')}
                                    </Button>
                                </Tooltip>
                            </Group>

                            <RouteFields
                                from={{ ...form.getInputProps('routeFrom'), value: form.values.routeFrom }}
                                to={{ ...form.getInputProps('routeTo'), value: form.values.routeTo }}
                            />

                            <HostField markOnAir {...form.getInputProps('personaId')} />

                            <EraFields from={form.getInputProps('eraFrom')} to={form.getInputProps('eraTo')} />

                            <EraNote />

                            <ShapeFields mode={form.getInputProps('mode')} onEnd={form.getInputProps('onEnd')} />

                            <ShapeNote what="broadcast" />

                            {form.values.mode === 'setlist' ? <TalkField {...form.getInputProps('breaks', { type: 'checkbox' })} /> : undefined}

                            <CallinsField {...form.getInputProps('callins', { type: 'checkbox' })} />

                            {form.values.mode === 'rotation' ? (
                                <RequestShowFields
                                    on={form.getInputProps('requestShow', { type: 'checkbox' })}
                                    count={form.getInputProps('requestFollowOn')}
                                />
                            ) : undefined}

                            {form.values.mode === 'rotation' && form.values.requestShow ? (
                                <RequestRulesFields
                                    cooldown={form.getInputProps('requestCooldownMinutes')}
                                    maxOpen={form.getInputProps('requestMaxOpen')}
                                />
                            ) : undefined}

                            {form.values.mode === 'rotation' ? (
                                <RepeatRulesFields
                                    window={form.getInputProps('repeatWindowDays')}
                                    cooldown={form.getInputProps('artistCooldownMinutes')}
                                    perArtist={form.getInputProps('maxPerArtist')}
                                />
                            ) : undefined}

                            {form.values.mode === 'feature' ? undefined : <WriterOrderField {...form.getInputProps('writerOrder')} />}
                        </>
                    )}

                    <Text size="xs" c="dimmed">
                        {keeping ? t('plan.keepFooter') : t('plan.newFooter')}
                    </Text>

                    <Divider />

                    <Group justify="flex-end" gap="xs">
                        <Button variant="default" onClick={close}>
                            {t('common:action.cancel')}
                        </Button>
                        <Button
                            loading={busy}
                            disabled={!keeping && form.values.brief.trim().length === 0 && !routeChosen(form.values)}
                            onClick={send}
                        >
                            {keeping ? t('plan.replan') : t('plan.goOnAir')}
                        </Button>
                    </Group>
                </Stack>
            </Modal>
        </>
    );
}

/**
 * What Party night fills in: a request show for a crowd. Three records after each request so the line
 * keeps moving, ten minutes between one guest's requests rather than the station's half hour, and room
 * for ten waiting at once. A rotation that goes on until somebody stops it, since a party has no
 * scheduled end. Only these fields: the brief, the host and the period stay what the operator set.
 */
const PARTY_NIGHT: Partial<FormValues> = {
    mode: 'rotation',
    onEnd: 'extend',
    requestShow: true,
    requestFollowOn: 3,
    requestCooldownMinutes: 10,
    requestMaxOpen: 10,
};

interface FormValues {
    brief: string;
    /** Both set puts a route on air; either empty is an ordinary show. See `RouteFields`. */
    routeFrom: string;
    routeTo: string;
    personaId: string;
    /** Empty string is Mantine's "nothing typed" for a NumberInput, and it means no bound. */
    eraFrom: number | string;
    eraTo: number | string;
    callins: boolean;
    /** Ticked sends `breaks: true`, a setlist with a host. Drawn only for a setlist. */
    breaks: boolean;
    /** Ticked sends `requestShow: true`; unticked sends nothing. Drawn only for a rotation. See `RequestShowFields`. */
    requestShow: boolean;
    /** Empty string is Mantine's "nothing typed", which sends no count and takes the API's default. */
    requestFollowOn: number | string;
    /** Empty string keeps the station's `requests.cooldownMinutes`. Sent only on a request show. */
    requestCooldownMinutes: number | string;
    /** Empty string keeps the station's `requests.maxOpen`. Sent only on a request show. */
    requestMaxOpen: number | string;
    /** Empty string keeps the station's setting; `0` lifts the rule. Sent only for a rotation. See `RepeatRulesFields`. */
    repeatWindowDays: number | string;
    artistCooldownMinutes: number | string;
    maxPerArtist: number | string;
    /** Which writer the broadcast asks first, or the station's own. Not sent for a feature. See `WriterOrderField`. */
    writerOrder: WriterOrderChoice;
    mode: StationMode;
    onEnd: StationOnEnd;
}

/**
 * What the form opens on.
 *
 * Only the brief is seeded, and only from the running order. Everything else starts at the station's
 * ordinary defaults rather than at what this broadcast happens to be doing, because every other
 * field only exists on the side that mints a NEW broadcast — showing the current show's host there
 * would read as editing it.
 */
function valuesOf(order?: StationOrder): FormValues {
    return {
        brief: order?.brief ?? '',
        routeFrom: '',
        routeTo: '',
        personaId: '',
        eraFrom: '',
        eraTo: '',
        callins: false,
        breaks: false,
        requestShow: false,
        requestFollowOn: REQUEST_FOLLOW_ON_DEFAULT,
        requestCooldownMinutes: '',
        requestMaxOpen: '',
        repeatWindowDays: '',
        artistCooldownMinutes: '',
        maxPerArtist: '',
        writerOrder: 'inherit',
        mode: 'rotation',
        onEnd: 'extend',
    };
}

/** Whether both ends of a route are filled in, which lets a show go on air without a brief. */
const routeChosen = (values: Pick<FormValues, 'routeFrom' | 'routeTo'>): boolean =>
    values.routeFrom.trim().length > 0 && values.routeTo.trim().length > 0;
