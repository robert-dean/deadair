import { useCallback, useMemo, useState } from 'react';
import { Button, Group, Stack, Text, Title, Tooltip } from '@mantine/core';
import { Link } from '@tanstack/react-router';
import { Anchor } from '@mantine/core';
import { Trans, useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { Rating, ScriptRating, StationOrderItem } from '@deadair/sdk';

import { useRateTrack } from '../../api/catalog.queries';
import { useRateScript } from '../../api/scripts.queries';
import {
    useAddOrderTrack,
    useClearUpcoming,
    useExtendOrder,
    useMoveOrderItem,
    useRemoveOrderItem,
    useShuffleOrder,
    useSkipToOrderItem,
    useRewriteOrderItem,
    useStationAir,
    useStationOrder,
} from '../../api/director.queries';
import { usePlayoutStatus } from '../../api/playout.queries';
import { useStationAttention } from '../../api/station.queries';
import { apiErrorMessage } from '../../api/sdk.error';
import { useSignedIn } from '../../auth/session.store';
import { formatClock } from '../../i18n/format.locale';
import { airTimesOf, whatHappensThen } from '../onair/order.runs.dry';
import { PlanTheStation } from '../onair/plan.the.station';
import { BringInAGuest, TakeACall } from '../onair/take.a.call';
import { StationOrderTable } from '../onair/station.order.table';
import { RequestARecord } from '../requests/request.a.record';
import { AttentionList } from '../station/attention.list';
import { ConfirmModal } from '../shared/confirm.modal';
import { EmptyState } from '../shared/empty.state';
import { ErrorAlert } from '../shared/error.alert';
import { notifyDone, notifyQueued, notifyUndoable } from '../shared/notify';
import { PageSkeleton } from '../shared/page.skeleton';
import { QueryView } from '../shared/query.view';
import { usePhone } from '../shared/use.phone';
import { OnAirNow } from './on.air.now';

/**
 * The desk: what is going out, what needs a person, and what is coming.
 *
 * ## Why this is one page
 *
 * It was two. The home page was a masthead and a list of faults; the On-air page was the running
 * order and the transport. An operator checking in a few times a day opened the first, learned
 * nothing actionable about the broadcast, and clicked through to the second — so the landing page
 * was a toll gate on the page they actually wanted. Worse, the two disagreed: both drew the tally,
 * from the same reading, in different words.
 *
 * The three zones are ordered by how often the answer is needed. What is on air is the question
 * every visit starts with. What needs you is the reason to have opened the console at all. The
 * running order is what you read once the first two are fine.
 *
 * ## Where the transport went
 *
 * There is no footer strip any more. It sat under every page — Settings, the catalog, the plugin
 * list — reserving height and polling, to carry two controls that only mean anything while looking
 * at what is on air. Skip and Stop are on the panel above instead, beside the thing they act on.
 *
 * ## What the attention rows can and cannot promise
 *
 * The design this page is built from puts the remedy on the row as a verb: "Reconnect Spotify",
 * "Add a key". The station does not send one. `AttentionItem` carries a `route` and no action, so
 * every such button would navigate and nothing more, and a button that says it will reconnect
 * Spotify while only opening a page is the kind of small lie this console is otherwise careful not
 * to tell. The rows carry their destination as a button — the action, honestly named. Giving the
 * station a remedy verb to send is the change that would make the design's version true.
 */
export interface DeskPageProps {
    /** The address asked for the request dialog (`/?request=1`), which the Stream Deck's Request key opens. */
    requestOnArrival?: boolean;
    /** The dialog opened for the address: take the ask back out of it. */
    onRequestArrived?: () => void;
}

export function DeskPage({ requestOnArrival = false, onRequestArrived }: DeskPageProps = {}) {
    // Every one of these shares a query key with the shell's own polling, so the desk is one more
    // reader of one reading rather than a second request per panel. Gated on the session as the
    // shell's are: one reader enabled is enough to keep a shared query polling after the session dies.
    const { t } = useTranslation('desk');
    const signedIn = useSignedIn();
    const playout = usePlayoutStatus(signedIn);
    const attention = useStationAttention(signedIn);
    const air = useStationAir(signedIn);
    const order = useStationOrder(signedIn);
    const phone = usePhone();

    // Read here, ahead of the mutations below, because `onRemove`'s undo needs the position a
    // dropped row held AT THE MOMENT of the click — the table redraws under an operator's hand
    // every five seconds, so a captured index from anywhere else risks naming a row that has moved.
    const loaded = order.data;
    // Memoised on the query's own data rather than recomputed: `?? []` mints a new array every
    // render, and `onRemove` below closes over this one, so without it every poll hands the table a
    // new handler and undoes the memoisation the rows are relying on.
    const items = useMemo(() => loaded?.items ?? [], [loaded]);

    const shuffle = useShuffleOrder();
    const clear = useClearUpcoming();
    const [confirmingClear, setConfirmingClear] = useState(false);
    const extend = useExtendOrder();
    const removeItem = useRemoveOrderItem();
    const addTrack = useAddOrderTrack();
    const moveItem = useMoveOrderItem();
    const skipTo = useSkipToOrderItem();
    const rewrite = useRewriteOrderItem();
    const rateTrack = useRateTrack();
    const rateScript = useRateScript();

    // Stable across renders, so the table's memoised rows survive the five-second poll instead of
    // re-rendering under handlers that are new objects each time. `mutate` is destructured because
    // the mutation object is new each render and its `mutate` is not, and the deps lint counts
    // identifiers rather than knowing that.
    const { mutate: removeOrderItem } = removeItem;
    const { mutate: addOrderTrack } = addTrack;
    const { mutate: moveOrderItem } = moveItem;
    const { mutate: skipToOrderItem } = skipTo;
    const { mutate: rewriteOrderItem } = rewrite;
    const { mutate: rateRecord } = rateTrack;
    // A record is spliced out of the order entirely when it is dropped — unlike a segment, which is
    // only marked `removed`, on the ownership rule's argument (`docs/internals/director.md` § "Who
    // owns the running order") that a break planted again into the same slot a minute later is worse
    // than one left marked — so a track is the one kind of drop that can be taken back. The position
    // is read out of `items` at the moment of the click rather than trusted from a stale closure,
    // because the table redraws under an operator's hand every five seconds.
    const onRemove = useCallback(
        (item: StationOrderItem) => {
            const trackId = item.kind === 'track' ? item.trackId : undefined;
            const atIndex = items.findIndex(candidate => candidate.id === item.id);
            removeOrderItem(item.id, {
                onSuccess: () => {
                    if (trackId === undefined) return;
                    notifyUndoable(t('page.dropped', { title: item.title }), {
                        label: t('page.putBack'),
                        onUndo: () => addOrderTrack({ trackId, ...(atIndex < 0 ? {} : { atIndex }) }),
                    });
                },
            });
        },
        [removeOrderItem, addOrderTrack, items, t],
    );
    // The only way to reorder the hour that is not Shuffle, which reorders all of it. The table
    // decides the index, because what is legal is a fact about the rows it is holding rather than
    // something this page can work out.
    const onMove = useCallback((item: StationOrderItem, toIndex: number) => moveOrderItem({ itemId: item.id, toIndex }), [moveOrderItem]);
    // Play-next's louder sibling: that one reorders what the player has not been handed, and this
    // passes over everything in front of the record, the player's own queue included, and cuts
    // what is on air.
    const onSkipTo = useCallback((item: StationOrderItem) => skipToOrderItem(item.id), [skipToOrderItem]);
    // A break still to come, written again. Said on success, because nothing on the row changes
    // until the next poll and a button that looks ignored gets pressed twice.
    const onRewrite = useCallback(
        (item: StationOrderItem) => rewriteOrderItem(item.id, { onSuccess: () => notifyDone(t('page.rewriting', { title: item.title })) }),
        [rewriteOrderItem, t],
    );
    // The running order is where an operator actually forms an opinion about a record: they are
    // hearing it. The write goes to the catalog rather than to the order, and the order is re-read
    // because it carries each row's rating.
    const onRate = useCallback((trackId: string, rating: Rating) => rateRecord({ id: trackId, rating }), [rateRecord]);
    // The same for what the station said, while it is still in the operator's ear.
    const { mutate: rateWords } = rateScript;
    const onRateScript = useCallback((scriptId: string, rating: ScriptRating) => rateWords({ id: scriptId, rating }), [rateWords]);

    const planned = items.filter(item => item.state === 'planned').length;
    const nothingOn = loaded !== undefined && items.length === 0;
    // Only while something is actually going out. Off air the order is not running down at all, so
    // a clock time would be a projection from a broadcast that is not happening — and the panel
    // above is already saying the station is stood down, which is the more useful fact.
    //
    // Projected row by row from the same sum, so the rail's times and its last stop agree with each
    // other and with this sentence by construction.
    const nowPlaying = playout.data?.nowPlaying;
    const airTimes = useMemo(() => airTimesOf(items, nowPlaying), [items, nowPlaying]);
    const dryAt = airTimes.dry ? formatClock(new Date(airTimes.dry.atMs)) : undefined;
    // `false` rather than `!active` because the air reading may not have loaded, and an unknown
    // station should read the way it did rather than flickering a Start on.
    const standingDown = air.data?.active === false;

    // How long the order has left, which is the question the count never answered. "21 still to
    // come" is forty minutes of a talk-heavy hour or two hours of long records, and an operator
    // deciding whether to go to bed needs the second number. Hedged with "about" because it is: a
    // skip, a drop or a refill moves it. On a desk it is the rail's last stop.
    const runsDry =
        dryAt && loaded ? (
            <Text size="sm" c="dimmed">
                <Trans t={t} i18nKey="page.runsDry" values={{ time: dryAt }} components={{ num: <span className="da-num" /> }} />{' '}
                {whatHappensThen(loaded.onEnd)}{' '}
                {/* Extend lives HERE rather than in the row of buttons above, because this sentence
                    is what makes anybody want it. On a default station it is also mostly redundant
                    — the order tops itself up once it drops below eight — so as a peer of Shuffle
                    and Plan it read as a routine step rather than as the occasional nudge it is:
                    more records now, without waiting for the threshold, after dropping a stretch
                    of the hour. */}
                <Anchor
                    component="button"
                    type="button"
                    size="sm"
                    disabled={extend.isPending}
                    onClick={() => extend.mutate({}, { onSuccess: () => notifyQueued(t('page.refillQueued')) })}
                >
                    {t('page.extend')}
                </Anchor>
            </Text>
        ) : undefined;

    const failures = [
        shuffle.isError ? apiErrorMessage(shuffle.error, t('page.shuffleFailed')) : undefined,
        extend.isError ? apiErrorMessage(extend.error, t('page.extendFailed')) : undefined,
        removeItem.isError ? apiErrorMessage(removeItem.error, t('page.dropFailed')) : undefined,
        // Named rather than left silent, because the interesting failure here is a race an operator
        // cannot see coming: the player takes the front of the order while the page is being read,
        // and the position that was legal when the row was drawn is refused by the time it is
        // clicked. The API's own sentence says which, so it is worth showing.
        moveItem.isError ? apiErrorMessage(moveItem.error, t('page.moveFailed')) : undefined,
        // The same race as a move's: the record can reach the air, or pass it, between the row
        // being drawn and the click.
        skipTo.isError ? apiErrorMessage(skipTo.error, t('page.skipToFailed')) : undefined,
        // The API's sentence is the useful part: a programme's turn, a recording, or a break being
        // written right now each say which.
        rewrite.isError ? apiErrorMessage(rewrite.error, t('page.rewriteFailed')) : undefined,
    ].filter((message): message is string => message !== undefined);

    return (
        // Two columns on a desk: what is going out and what needs a person, pinned on the left, and
        // the running order beside them. Wrapped rather than switched at a breakpoint, so a narrow
        // window falls back to one column of the same three zones in the same order.
        <Group align="flex-start" gap="lg" wrap="wrap">
            <Stack
                gap="lg"
                style={{
                    flex: '1 1 340px',
                    maxWidth: phone ? undefined : 380,
                    minWidth: 0,
                    // Pinned so Skip and Stop stay under the pointer while the order is read: the
                    // order is the long thing on this page, and the transport is what an operator
                    // reaches for while reading it.
                    // Bounded by the window and scrolled on its own when it outgrows it, so a long
                    // alert above Needs you can never push that list below a fold the page will not
                    // scroll to while the column is pinned.
                    ...(phone
                        ? {}
                        : {
                              position: 'sticky',
                              top: 'calc(var(--app-shell-header-offset, 0px) + var(--mantine-spacing-md))',
                              maxHeight: 'calc(100vh - var(--app-shell-header-offset, 0px) - 2 * var(--mantine-spacing-md))',
                              overflowY: 'auto',
                          }),
                }}
            >
                {playout.data ? (
                    <OnAirNow
                        status={playout.data}
                        order={loaded}
                        standingDown={standingDown}
                        {...(air.data?.airMode === undefined ? {} : { airMode: air.data.airMode })}
                        {...(air.data?.airSource === undefined ? {} : { airSource: air.data.airSource })}
                        {...(air.data?.held === undefined ? {} : { held: air.data.held })}
                        {...(air.data?.holdUntil === undefined ? {} : { holdUntil: air.data.holdUntil })}
                        {...(air.data?.quietRecords === undefined ? {} : { quietRecords: air.data.quietRecords })}
                    />
                ) : playout.error ? (
                    <ErrorAlert title={t('page.playoutFailed')} error={playout.error} fallback={t('page.playoutFailedFallback')} />
                ) : (
                    <PageSkeleton variant="card" />
                )}

                {/* Gone entirely when the list has loaded empty: an all-clear card on every visit is
                    noise the operator learns to skip, and the section returning is the signal. Still
                    drawn while pending or failed, because neither of those means nothing is wrong. */}
                {attention.data?.items.length === 0 ? undefined : (
                    <Stack gap={6}>
                        <Title order={2} size="h4">
                            {t('page.needsYou')}
                        </Title>
                        <Text size="xs" c="dimmed">
                            {needsYouBlurb(t, attention.data?.items.length)}
                        </Text>

                        {/* The list failing is not the station failing, and saying which is the
                            difference between a console an operator trusts and one they second-guess.

                            `here` because this page is what `/onair` resolves to: without it every row
                            about the broadcast carried a `Desk →` button that navigated to the page it
                            was already drawn on. Its evidence links still work — they point at records.

                            Compact because the column is narrow: each row's button sits under its
                            sentence. Still labelled with where it goes, never with a remedy the
                            station did not send (see the note at the top of this file). */}
                        <QueryView
                            query={attention}
                            skeleton={<PageSkeleton variant="card" />}
                            errorTitle={t('page.attentionFailed')}
                            errorFallback={t('page.attentionFailedFallback')}
                        >
                            {data => <AttentionList items={data.items} here="/" compact />}
                        </QueryView>
                    </Stack>
                )}
            </Stack>

            <Stack gap="sm" style={{ flex: '999 1 560px', minWidth: 0 }}>
                <Group justify="space-between" align="baseline" gap="md" wrap="wrap">
                    <Group gap="sm" align="baseline">
                        <Title order={2}>{t('page.runningOrder')}</Title>
                        <Text size="sm" c="dimmed">
                            {t('page.runningOrderHint')}
                        </Text>
                    </Group>
                    {/* Drawn whenever the order has LOADED rather than whenever it has items, which
                        the whole row used to be gated on. Plan is how the station goes on air from
                        this page, and hiding it on an empty order left an operator who had pressed
                        Stop with no way back other than the playlists page. Shuffle and Take a call
                        disable themselves instead, because neither means anything with nothing on. */}
                    {loaded ? (
                        <Group gap="xs" wrap="wrap">
                            <Tooltip label={t('page.shuffleHint')} multiline maw={320}>
                                <Button
                                    variant="default"
                                    size="compact-md"
                                    loading={shuffle.isPending}
                                    disabled={planned < 2}
                                    onClick={() => shuffle.mutate()}
                                >
                                    {t('page.shuffle')}
                                </Button>
                            </Tooltip>
                            {/* Beside Shuffle as the bigger answer to the same complaint: everything the
                                player is not holding goes in one edit, rather than a drop per row
                                racing the poll. Asked first, because nothing puts it back. The
                                count is `planned`, said as "up to": an order item does not say
                                whether it is a request or part of a programme, and those stay. */}
                            <Tooltip label={t('page.clearHint')} multiline maw={320}>
                                <Button variant="default" size="compact-md" disabled={planned === 0} onClick={() => setConfirmingClear(true)}>
                                    {t('page.clear')}
                                </Button>
                            </Tooltip>
                            <ConfirmModal
                                opened={confirmingClear}
                                onClose={() => {
                                    setConfirmingClear(false);
                                    clear.reset();
                                }}
                                onConfirm={() =>
                                    clear.mutate(undefined, {
                                        onSuccess: () => {
                                            setConfirmingClear(false);
                                            notifyDone(t('page.cleared'));
                                        },
                                    })
                                }
                                title={t('page.clearTitle')}
                                confirmLabel={t('page.clearConfirm')}
                                confirming={clear.isPending}
                                error={clear.error ?? undefined}
                                errorFallback={t('page.clearFailed')}
                            >
                                {t('page.clearBody', { count: planned })}
                            </ConfirmModal>
                            {/* Beside Shuffle because they answer the same complaint differently: a
                                shuffle reorders the hour, and this one changes what is in it —
                                either from here on, or as a new show. */}
                            <PlanTheStation {...(loaded === undefined ? {} : { order: loaded })} />
                            {/* The one that changes what the station SAYS rather than what it plays.
                                It inherits this broadcast's host, which is why it is here rather
                                than on Voice. */}
                            <TakeACall {...(loaded?.personaId === undefined ? {} : { personaId: loaded.personaId })} disabled={nothingOn} />
                            <BringInAGuest {...(loaded?.personaId === undefined ? {} : { personaId: loaded.personaId })} disabled={nothingOn} />
                            {/* Not disabled with nothing on: the station decides on a request, off
                                air included, and the dialog shows its reason. */}
                            <RequestARecord
                                openOnArrival={requestOnArrival}
                                {...(onRequestArrived === undefined ? {} : { onArrived: onRequestArrived })}
                            />
                        </Group>
                    ) : undefined}
                </Group>

                {order.error ? <ErrorAlert title={t('page.orderFailed')} error={order.error} fallback={t('page.orderFailedFallback')} /> : undefined}

                {failures.map(message => (
                    <ErrorAlert key={message}>{message}</ErrorAlert>
                ))}

                {order.isPending ? <PageSkeleton variant="table" /> : undefined}

                {nothingOn ? (
                    <EmptyState
                        action={
                            /* `renderRoot` rather than `component={Link}`: the polymorphic form
                               erases the router's own types, and with them the check on `params`. */
                            <Anchor renderRoot={(props: object) => <Link to="/playlists" {...props} />} size="sm">
                                {t('page.browsePlaylists')}
                            </Anchor>
                        }
                    >
                        {t('page.empty')}
                    </EmptyState>
                ) : undefined}

                {items.length > 0 ? (
                    <StationOrderTable
                        items={items}
                        collapseHistory
                        removingItemId={removeItem.isPending ? removeItem.variables : undefined}
                        onRemove={onRemove}
                        movingItemId={moveItem.isPending ? moveItem.variables?.itemId : undefined}
                        onMove={onMove}
                        skippingToItemId={skipTo.isPending ? skipTo.variables : undefined}
                        onSkipTo={onSkipTo}
                        rewritingItemId={rewrite.isPending ? rewrite.variables : undefined}
                        onRewrite={onRewrite}
                        ratingTrackId={rateTrack.isPending ? rateTrack.variables?.id : undefined}
                        onRate={onRate}
                        ratingScriptId={rateScript.isPending ? rateScript.variables?.id : undefined}
                        onRateScript={onRateScript}
                        airTimes={airTimes}
                        runsDry={runsDry}
                    />
                ) : undefined}

                {/* On a phone only: on a desk the same sentence is the rail's last stop, where the
                    order actually runs out. */}
                {phone ? runsDry : undefined}
            </Stack>
        </Group>
    );
}

/**
 * The line beside "Needs you", which changes with the count rather than being decoration.
 *
 * The reassurance is the point of the wording: nothing in this list takes the station off air, and
 * an operator who has learned that reads it without their stomach dropping.
 */
function needsYouBlurb(t: TFunction<'desk'>, count: number | undefined): string {
    if (count === undefined || count === 0) return '';
    return t('page.waiting', { count });
}
