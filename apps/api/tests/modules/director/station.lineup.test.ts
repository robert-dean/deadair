// The running order is one list and an item's state is where it has got to. Almost
// everything that can go wrong here is a version of confusing a promise with a
// fact: editing something a listener is about to hear, replaying a record that
// already aired, or losing one that was handed over and taken back before anybody
// heard it.

import { describe, expect, it, vi } from 'vitest';

import {
    MAX_PLAYED_KEPT,
    StationLineup,
    type StationLineupBinding,
    type StationLineupItem,
    type StationLineupMode,
} from '../../../src/modules/director/station.lineup.js';
import type { RundownTrack } from '../../../src/modules/playout/rundown.js';
import { songKey } from '../../../src/modules/director/rotation.keys.js';

const track = (externalId: string): RundownTrack => ({
    pluginId: 'deadair.spotify',
    externalId,
    title: `Track ${externalId}`,
    artists: ['An Artist'],
    artist: 'An Artist',
});

const binding = (mode: StationLineupMode = 'rotation'): StationLineupBinding => ({
    name: 'Afternoons',
    mode,
    onEnd: 'extend',
    source: 'import',
});

const lineupWith = (ids: string[], mode: StationLineupMode = 'rotation'): StationLineup => {
    const lineup = new StationLineup(binding(mode));
    lineup.replaceFrom(ids.map(track));
    return lineup;
};

const idsOf = (items: readonly StationLineupItem[]) =>
    items.map(item => (item.kind === 'track' ? item.track.externalId : `segment:${item.segmentId}`));

const statesOf = (lineup: StationLineup) => lineup.all().map(item => item.state);

/** Hand the first `count` planned items over, the way a commit pass does. */
const hand = (lineup: StationLineup, count: number): StationLineupItem[] => {
    const items = lineup.nextPlanned(count);
    for (const item of items) lineup.markHanded(item.id);
    return items;
};

describe('StationLineup and the records a broadcast opened with', () => {
    it('marks every record it was built from, and none it was topped up with', () => {
        const lineup = lineupWith(['a', 'b']);
        lineup.append([track('refill')]);

        expect(lineup.all().map(item => (item.kind === 'track' ? item.opening : undefined))).toEqual([true, true, undefined]);
        expect(lineup.all()[2]).not.toHaveProperty('opening');
    });

    it('keeps the mark on a record replayed under repeat, which is the same item played again', () => {
        const lineup = new StationLineup({ ...binding(), onEnd: 'repeat' });
        lineup.replaceFrom([track('a')]);
        const [item] = hand(lineup, 1);
        lineup.markAiring(item!.id);
        lineup.markPlayed(item!.id);

        lineup.resetPlayed();

        expect(lineup.all()[0]).toMatchObject({ state: 'planned', opening: true });
    });
});

describe('StationLineup committing', () => {
    it('offers the planned items in order, and marking them is a separate step', () => {
        // `nextPlanned` is pure on purpose: the director has a segment to look up
        // between choosing an item and handing it over, and marking first means a
        // failure in the middle loses that programming for good.
        const lineup = lineupWith(['a', 'b', 'c']);

        expect(idsOf(lineup.nextPlanned(2))).toEqual(['a', 'b']);
        expect(statesOf(lineup)).toEqual(['planned', 'planned', 'planned']);

        hand(lineup, 2);
        expect(idsOf(lineup.nextPlanned(2))).toEqual(['c']);
    });

    it('runs out rather than wrapping, whatever the mode', () => {
        // Even a setlist. Wrapping is `resetPlayed`, decided at the end by whoever
        // reads `onEnd`, so what happened is a state on the items rather than index
        // arithmetic nobody can see afterwards.
        const lineup = lineupWith(['a', 'b'], 'setlist');
        hand(lineup, 5);

        expect(lineup.isExhausted()).toBe(true);
        expect(lineup.nextPlanned(1)).toEqual([]);
    });

    it('counts only what is still planned as remaining', () => {
        // The refill trigger. An item already with the player is spent, whether or
        // not the listener has reached it, so counting it would let the order run dry
        // while the station thought it had a lead in hand.
        const lineup = lineupWith(['a', 'b', 'c']);
        hand(lineup, 2);

        expect(lineup.remaining()).toBe(1);
    });

    it('takes nothing from an empty order rather than spinning', () => {
        expect(lineupWith([]).nextPlanned(3)).toEqual([]);
    });
});

describe('StationLineup and what the player has done', () => {
    it('marks everything committed before the airing item as skipped', () => {
        // A failed decode, an operator's skip and a push that never landed are the
        // same observation from here: the player has moved past them.
        const lineup = lineupWith(['a', 'b', 'c']);
        const [, second] = hand(lineup, 3);

        // The COUNT is the answer, because it is the only place the catch-up is visible: the
        // states below say what happened and nothing says how much of it there was.
        expect(lineup.markAiring(second!.id)).toEqual({ passedOver: 1 });
        expect(statesOf(lineup)).toEqual(['skipped', 'airing', 'handed']);
    });

    it('plays out what was airing when the next item starts', () => {
        // The one honest moment to say a record is behind us: a record is heard until
        // the next one begins.
        const lineup = lineupWith(['a', 'b']);
        const [first, second] = hand(lineup, 2);
        lineup.markAiring(first!.id);

        lineup.markAiring(second!.id);

        expect(statesOf(lineup)).toEqual(['played', 'airing']);
    });

    it('refuses an id it has never held rather than inventing it into the order', () => {
        // A reading from a session before this process started. There is nothing
        // truthful to say about it.
        const lineup = lineupWith(['a']);

        expect(lineup.markAiring('an-id-from-somewhere-else')).toBeUndefined();
        expect(statesOf(lineup)).toEqual(['planned']);
    });

    it('is idempotent about the item already airing', () => {
        // The notify and the reading both report it, a tick apart.
        const lineup = lineupWith(['a', 'b']);
        const [first] = hand(lineup, 2);
        lineup.markAiring(first!.id);

        // Nothing passed over the second time, or a repeated notify would report the same
        // catch-up twice.
        expect(lineup.markAiring(first!.id)).toEqual({ passedOver: 0 });
        expect(statesOf(lineup)).toEqual(['airing', 'handed']);
    });

    it('does not pass over a link talked up over the record now starting', () => {
        // The same exception as the talk-over below, for a link that BECAME one at hand-over: it is
        // marked with `over` there, which is what this sweep reads.
        const lineup = lineupWith(['a', 'b']);
        lineup.insertSegment('link', 1);
        const [a, link, b] = lineup.all();

        lineup.markHanded(a!.id);
        lineup.markAiring(a!.id);
        expect(lineup.handOverTalkingUp(link!.id, 6_956)).toBe(true);
        lineup.markHanded(b!.id);

        expect(lineup.markAiring(b!.id)).toEqual({ passedOver: 0 });
        expect(link).toMatchObject({ state: 'handed', over: { atMs: 6_956 } });
    });

    it('hands a link over as a cue on the end of the record before it, and finds that link', () => {
        const lineup = lineupWith(['a', 'b']);
        lineup.insertSegment('link', 1);
        const [a, link, b] = lineup.all();

        expect(lineup.segmentRightAfter(a!.id)?.id).toBe(link!.id);
        expect(lineup.segmentRightAfter(b!.id)).toBeUndefined();
        expect(lineup.handOverTalkingOut(link!.id, 190_000)).toBe(true);
        expect(link).toMatchObject({ state: 'handed', over: { atMs: 190_000, endOf: true } });
        // Once a cue, not again.
        expect(lineup.handOverTalkingOut(link!.id, 1)).toBe(false);
    });

    it('keeps a cue on the end of the record ending at this boundary, for the mixer to settle', () => {
        // The boundary is the QUEUE's, and the cue fires on the clock of the record the listener is
        // still hearing: on 2026-11-06 one aired ten seconds after being swept here as passed over.
        const lineup = lineupWith(['a', 'b']);
        lineup.insertSegment('link', 1);
        const [a, link, b] = lineup.all();

        lineup.markHanded(a!.id);
        lineup.markAiring(a!.id);
        lineup.handOverTalkingOut(link!.id, 190_000);
        lineup.markHanded(b!.id);

        expect(lineup.markAiring(b!.id)).toEqual({ passedOver: 0 });
        expect(link!.state).toBe('handed');
        expect(a!.state).toBe('played');

        expect(lineup.markSpokenOver(link!.id, 'fired')).toBe(true);
        expect(link!.state).toBe('played');
    });

    it('sweeps a cue on the end of a record once a later boundary passes with it unsettled', () => {
        // Its record is no longer the one ending, so a cue still handed then never fired.
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertSegment('link', 1);
        const [a, link, b, c] = lineup.all();

        lineup.markHanded(a!.id);
        lineup.markAiring(a!.id);
        lineup.handOverTalkingOut(link!.id, 190_000);
        lineup.markHanded(b!.id);
        lineup.markAiring(b!.id);
        lineup.markHanded(c!.id);

        expect(lineup.markAiring(c!.id)).toEqual({ passedOver: 1 });
        expect(link!.state).toBe('skipped');
    });

    it('sweeps a cue on the end of a record that never aired', () => {
        // The exception is for the record ending HERE. One the player moved past never played its end.
        const lineup = lineupWith(['a', 'b']);
        lineup.insertSegment('link', 1);
        const [a, link, b] = lineup.all();

        lineup.markHanded(a!.id);
        lineup.handOverTalkingOut(link!.id, 190_000);
        lineup.markHanded(b!.id);

        expect(lineup.markAiring(b!.id)).toEqual({ passedOver: 2 });
        expect(a!.state).toBe('skipped');
        expect(link!.state).toBe('skipped');
    });

    it('turns a reclaimed cue on a record’s end back into an ordinary link', () => {
        // Kept as a cue, the next pass would read it as riding the record AFTER it, at an offset
        // measured into the one before.
        const lineup = lineupWith(['a', 'b']);
        lineup.insertSegment('link', 1);
        const [a, link] = lineup.all();
        lineup.markHanded(a!.id);
        lineup.handOverTalkingOut(link!.id, 190_000);

        lineup.reclaimAll();

        expect(link).toMatchObject({ state: 'planned' });
        expect(link).not.toHaveProperty('over');
    });

    it('will not talk up a line that is already a talk-over or already handed', () => {
        const lineup = lineupWith(['a']);
        lineup.insertSegment('cue', 0, { atMs: 500 });
        const [cue] = lineup.all();

        expect(lineup.handOverTalkingUp(cue!.id, 1_000)).toBe(false);
        expect(cue).toMatchObject({ over: { atMs: 500 } });
    });

    it('finds the record directly after a line, and nothing when something else airs first', () => {
        const lineup = lineupWith(['a', 'b']);
        lineup.insertSegment('link', 1);
        lineup.insertSegment('jingle', 1);
        const [, jingle, link, b] = lineup.all();

        expect(lineup.trackRightAfter(link!.id)?.id).toBe(b!.id);
        expect(lineup.trackRightAfter(jingle!.id)).toBeUndefined();
    });

    it('finds the record directly before a line, passing a talk-over riding the next record', () => {
        const lineup = lineupWith(['a', 'b']);
        lineup.insertSegment('link', 1);
        lineup.insertSegment('jingle', 1);
        const [a, jingle, link] = lineup.all();

        expect(lineup.trackRightBefore(jingle!.id)?.id).toBe(a!.id);
        // A jingle between them airs between them, so nothing of the record before reaches the link's record.
        expect(lineup.trackRightBefore(link!.id)).toBeUndefined();

        const riding = lineupWith(['a', 'b']);
        riding.insertSegment('cue', 1, { atMs: 500 });
        riding.insertSegment('link', 2);
        const [first, , next] = riding.all();
        expect(riding.trackRightBefore(next!.id)?.id).toBe(first!.id);
    });

    it('finds nothing before a line when the record before carries a link over its end, since that record joins hard', () => {
        const lineup = lineupWith(['a', 'b']);
        lineup.insertSegment('out', 1);
        lineup.insertSegment('link', 2);
        const [a, out, link] = lineup.all();

        expect(lineup.handOverTalkingOut(out!.id, 120_000)).toBe(true);
        expect(lineup.trackRightBefore(link!.id)).toBeUndefined();
        expect(lineup.trackRightBefore(out!.id)?.id).toBe(a!.id);
    });

    it('does not pass over a talk-over riding the record now starting', () => {
        // A talk-over cue is `handed` — armed — before the record it rides ever starts,
        // and it sits right in front of that record in the order. It has not missed
        // anything the moment that record goes on air: it is doing exactly what it was
        // armed to do, and the mixer's own reading is what settles it now.
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertSegment('talk', 1, { atMs: 500 });
        const [a, talk, b, c] = lineup.all();

        lineup.markHanded(a!.id);
        lineup.markAiring(a!.id);
        lineup.markHanded(talk!.id);
        lineup.markHanded(b!.id);

        expect(lineup.markAiring(b!.id)).toEqual({ passedOver: 0 });
        expect(statesOf(lineup)).toEqual(['played', 'handed', 'airing', 'planned']);

        // One more boundary on, with the cue still unsettled, is a different story: it now
        // sits BEFORE the item that was just outgoing, so whatever reading could have
        // reported it has already passed and it is swept exactly as any other handed item.
        lineup.markHanded(c!.id);
        expect(lineup.markAiring(c!.id)).toEqual({ passedOver: 1 });
        expect(talk!.state).toBe('skipped');
    });

    it('sweeps a stale talk-over even when nothing is on air', () => {
        // The exemption above asks whether a cue rides the record now STARTING, which is a
        // question about what sits between the two. Asking it as "is this after whatever is
        // airing" gave the same answer wherever a record was airing and the wrong one wherever
        // none was: with nothing `airing` there is no index to be after, every position counts
        // as after it, and so every stale cue in the order was exempted and left `handed` for
        // good — with the reading that could have settled it long gone.
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertSegment('stale', 1, { atMs: 500 });
        const [, stale, b, c] = lineup.all();

        // Armed for `b`, which never starts: the station jumps to `c` with nothing on air.
        lineup.markHanded(stale!.id);
        lineup.markHanded(b!.id);
        lineup.markHanded(c!.id);

        // `b` is between the cue and the record now starting, so the cue is not `c`'s and is
        // counted as passed over rather than held — along with `a`, never handed, and `b` itself.
        expect(lineup.markAiring(c!.id)).toEqual({ passedOver: 3 });
        expect(stale!.state).toBe('skipped');
    });
});

describe('StationLineup and the mixer settling a talk-over', () => {
    it('settles a talk-over the mixer says fired / missed', () => {
        // The mixer's own reading is now what turns an armed cue into a fact, rather than
        // the boundary sweep: `handed -> played` for one that spoke, `handed -> skipped`
        // for one that did not.
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertSegment('spoke', 1, { atMs: 500 });
        lineup.insertSegment('quiet', 3, { atMs: 500 });
        const [, spoke, , quiet] = lineup.all();
        lineup.markHanded(spoke!.id);
        lineup.markHanded(quiet!.id);

        expect(lineup.markSpokenOver(spoke!.id, 'fired')).toBe(true);
        expect(spoke!.state).toBe('played');

        expect(lineup.markSpokenOver(quiet!.id, 'missed')).toBe(true);
        expect(quiet!.state).toBe('skipped');

        // Nothing truthful to settle for an id this order never held.
        expect(lineup.markSpokenOver('an-id-from-somewhere-else', 'fired')).toBe(false);
    });
});

describe('StationLineup reclaiming', () => {
    it('offers a retracted item again rather than losing it', () => {
        // Committing is a promise and airing is a fact. An item promised and never
        // heard has to come back, or it is programming the operator planned, paid for
        // and never heard, lost in silence. This was bug 4.
        const lineup = lineupWith(['a', 'b', 'c']);
        const handed = hand(lineup, 3);
        lineup.markAiring(handed[0]!.id);

        expect(lineup.reclaim(handed.map(item => item.id))).toBe(2);
        expect(statesOf(lineup)).toEqual(['airing', 'planned', 'planned']);
    });

    it('leaves what was airing alone, because it was heard', () => {
        // Offering it again would replay a record the listener is in the middle of,
        // which is the opposite mistake and just as audible.
        const lineup = lineupWith(['a', 'b']);
        const handed = hand(lineup, 2);
        lineup.markAiring(handed[0]!.id);
        lineup.markAiring(handed[1]!.id);

        lineup.reclaimAll();

        expect(statesOf(lineup)).toEqual(['played', 'airing']);
    });

    it('takes back everything the player holds when nothing is named', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        hand(lineup, 2);

        expect(lineup.reclaimAll()).toBe(2);
        expect(lineup.remaining()).toBe(3);
    });
});

describe('StationLineup editing', () => {
    it('refuses to move an item that has already been handed to the player', () => {
        // The operator is asking to reorder something a listener is about to hear.
        // Quietly doing something else instead is worse than saying no.
        const lineup = lineupWith(['a', 'b', 'c']);
        const [first] = hand(lineup, 1);

        const result = lineup.move(first!.id, 2);

        expect(result).toEqual({ ok: false, reason: 'already-aired', message: expect.any(String) });
        expect(idsOf(lineup.all())).toEqual(['a', 'b', 'c']);
    });

    it('refuses to move an item INTO the part the player is holding', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        hand(lineup, 1);

        expect(lineup.move(lineup.all()[2]!.id, 0)).toMatchObject({ ok: false, reason: 'already-aired' });
    });

    it('moves one that is still planned', () => {
        const lineup = lineupWith(['a', 'b', 'c']);

        expect(lineup.move(lineup.all()[2]!.id, 0)).toEqual({ ok: true });
        expect(idsOf(lineup.all())).toEqual(['c', 'a', 'b']);
    });

    it('refuses to remove an item that is already with the player', () => {
        const lineup = lineupWith(['a', 'b']);
        const [first] = hand(lineup, 1);

        expect(lineup.remove(first!.id)).toMatchObject({ ok: false, reason: 'already-aired' });
    });

    it('splices a record out, and leaves a removed break in the order marked as removed', () => {
        // The whole of the removed-break bug. `BreakPlanner` counts records since the
        // last segment ALREADY in the order, so a spliced-out break leaves a gap it
        // cannot tell from one that was never planted into, and it plants another.
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertSegment('talk', 2);

        // a, b, talk, c
        expect(lineup.remove(lineup.all()[1]!.id)).toEqual({ ok: true });
        expect(idsOf(lineup.all())).toEqual(['a', 'segment:talk', 'c']);

        expect(lineup.remove(lineup.all()[1]!.id)).toEqual({ ok: true });
        expect(idsOf(lineup.all())).toEqual(['a', 'segment:talk', 'c']);
        expect(statesOf(lineup)).toEqual(['planned', 'removed', 'planned']);
    });

    it('never offers a removed break to the player, and ages the mark out with the rest of the past', () => {
        const lineup = lineupWith(['a', 'b']);
        lineup.insertSegment('talk', 1);
        lineup.remove(lineup.all()[1]!.id);

        expect(idsOf(lineup.nextPlanned(3))).toEqual(['a', 'b']);
        expect(idsOf(lineup.upcoming())).toEqual(['a', 'b']);

        lineup.trimPast(0);
        expect(idsOf(lineup.all())).toEqual(['a', 'b']);
    });

    it('keeps a removed break out of the committed head, so the order in front of it stays editable', () => {
        // `removed` is the one non-planned state that says nothing about how far the
        // broadcast has got. Counting it would freeze everything in front of it: no move,
        // no insert, and nothing planted.
        const lineup = lineupWith(['a', 'b', 'c', 'd', 'e']);
        lineup.insertSegment('talk', 3);
        hand(lineup, 1);

        lineup.remove(lineup.all()[3]!.id);

        expect(lineup.committedThrough()).toBe(1);
        expect(lineup.move(lineup.all()[4]!.id, 1)).toEqual({ ok: true });
    });

    it('still counts a skipped item as part of the head, because the player reached it', () => {
        // The other half of the same distinction: passed over on the way here, rather than
        // cut before its turn came.
        const lineup = lineupWith(['a', 'b', 'c']);
        const handed = hand(lineup, 2);
        lineup.markSkipped(handed[1]!.id);

        expect(lineup.committedThrough()).toBe(2);
        expect(lineup.insertSegment('ident', 1)).toMatchObject({ ok: false, reason: 'already-aired' });
    });

    it('counts a record with no audio as part of the head, exactly like a skipped one', () => {
        // `unavailable` is a different FACT from `skipped` — an operator can act on it — and the
        // same position: the station reached the item and moved past it, so everything in front of
        // it has been committed.
        const lineup = lineupWith(['a', 'b', 'c']);
        const handed = hand(lineup, 2);

        expect(lineup.markUnavailable(handed[1]!.id)).toBe(true);
        expect(lineup.all()[1]?.state).toBe('unavailable');
        expect(lineup.committedThrough()).toBe(2);
    });

    it('marks a record unavailable from planned as well as from handed', () => {
        // Both, because the two callers reach it at different moments: the transport discovers it
        // resolving an item it has already claimed, and a benched copy is noticed while the line is
        // still only planned.
        const lineup = lineupWith(['a', 'b']);
        const [first] = hand(lineup, 1);

        expect(lineup.markUnavailable(first!.id)).toBe(true);
        expect(lineup.markUnavailable(lineup.all()[1]!.id)).toBe(true);
        expect(lineup.all().map(item => item.state)).toEqual(['unavailable', 'unavailable']);
    });

    it('is terminal: a record that could not be got hold of is not offered again', () => {
        // The same rule that makes `skipped` terminal. A state the director would retry is the
        // wait that skipping exists to avoid, by another name.
        const lineup = lineupWith(['a', 'b']);
        const [first] = hand(lineup, 1);
        lineup.markUnavailable(first!.id);

        expect(lineup.reclaimAll()).toBe(0);
        expect(lineup.all()[0]?.state).toBe('unavailable');
    });

    it('passes over an unavailable record when it says what plays next', () => {
        // What makes a break's forward claim fail rather than air: "coming up, X" is a promise
        // about the next record a listener will HEAR, and one the station cannot obtain is not it.
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertSegment('talk', 1);
        const breakLine = lineup.all()[1]!;
        const promised = lineup.all()[2]!;

        expect(lineup.nextTrackAfter(breakLine.id)?.id).toBe(promised.id);

        lineup.markUnavailable(promised.id);

        expect(lineup.nextTrackAfter(breakLine.id)?.id).toBe(lineup.all()[3]!.id);
    });

    it('finds the nearest surviving record before a break, past a segment in between', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertSegment('talk', 2);
        const breakLine = lineup.all()[2]!;
        const played = lineup.all()[1]!;

        expect(lineup.previousTrackBefore(breakLine.id)?.id).toBe(played.id);
    });

    it('passes over an unavailable record when it says what already played', () => {
        // The backward mirror of the forward claim above: "that was X" is a statement about the
        // record that actually went out, and one the station could not obtain never did.
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertSegment('talk', 2);
        const breakLine = lineup.all()[2]!;
        const played = lineup.all()[1]!;

        lineup.markUnavailable(played.id);

        expect(lineup.previousTrackBefore(breakLine.id)?.id).toBe(lineup.all()[0]!.id);
    });

    it('passes over a skipped record when it says what already played', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertSegment('talk', 2);
        const breakLine = lineup.all()[2]!;
        const played = lineup.all()[1]!;

        lineup.markSkipped(played.id);

        expect(lineup.previousTrackBefore(breakLine.id)?.id).toBe(lineup.all()[0]!.id);
    });

    it('is undefined for a line the order does not hold, and for one with no record before it', () => {
        const lineup = lineupWith(['a', 'b']);

        expect(lineup.previousTrackBefore('no-such-item')).toBeUndefined();
        expect(lineup.previousTrackBefore(lineup.all()[0]!.id)).toBeUndefined();
    });

    it('ages an unavailable record out of the order like any other spent line', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        const [first] = hand(lineup, 1);
        lineup.markUnavailable(first!.id);

        lineup.trimPast(0);

        expect(idsOf(lineup.all())).toEqual(['b', 'c']);
    });

    it('says which refusal is which, because a console has to tell someone at the desk', () => {
        const lineup = lineupWith(['a']);

        expect(lineup.remove('no-such-item')).toMatchObject({ ok: false, reason: 'not-found' });
        expect(lineup.shuffleRemaining().result).toMatchObject({ ok: false, reason: 'empty' });
        expect(lineup.insertSegments([])).toMatchObject({ ok: false, reason: 'empty' });
    });

    it("leaves a request, its dedication, a production and the operator's own additions where they were", () => {
        // A shuffle reorders what the station chose. Shuffling a request along with it landed the
        // request anywhere in the hour, and dropped its dedication and every production beat with
        // the station's own breaks.
        const lineup = lineupWith(['a', 'b', 'c', 'd', 'e']);
        lineup.insertRequested(track('r'), 'req-1', { segmentId: 'ded', segmentKind: 'dedication' });
        lineup.insertGroup('episode-1', [{ segmentId: 'beat' }], 5, 'production');
        lineup.insertTrack(track('o'), 7);
        lineup.insertSegment('talk', 9);
        expect(idsOf(lineup.all())).toEqual(['a', 'segment:ded', 'r', 'b', 'c', 'segment:beat', 'd', 'o', 'e', 'segment:talk']);

        const { dropped } = lineup.shuffleRemaining();

        const after = idsOf(lineup.all());
        expect(after).toHaveLength(9);
        for (const [at, id] of [
            [1, 'segment:ded'],
            [2, 'r'],
            [5, 'segment:beat'],
            [7, 'o'],
        ] as const)
            expect(after[at]).toBe(id);
        expect([after[0], after[3], after[4], after[6], after[8]].sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
        expect(idsOf(dropped)).toEqual(['segment:talk']);
    });

    it('counts only the records the station chose when deciding there is something to shuffle', () => {
        const lineup = lineupWith(['a']);
        lineup.insertTrack(track('o'), 1);

        expect(lineup.shuffleRemaining().result).toMatchObject({ ok: false, reason: 'empty' });
    });

    it('shuffles only the tail, and keeps the committed head in front and in order', () => {
        const lineup = lineupWith(['a', 'b', 'c', 'd']);
        hand(lineup, 2);

        expect(lineup.shuffleRemaining().result).toEqual({ ok: true });
        expect(idsOf(lineup.all()).slice(0, 2)).toEqual(['a', 'b']);
        expect(idsOf(lineup.all()).slice(2).sort()).toEqual(['c', 'd']);
    });

    it('drops the breaks planted into the tail rather than shuffling them along with the records', () => {
        // A break sits where it does because of what is either side of it: an interval of records
        // since the last one, and the record it introduces. Carried to a random new position it
        // keeps neither, so it comes out and the planner plants the new sequence on the next pass.
        const lineup = lineupWith(['a', 'b', 'c', 'd']);
        lineup.insertSegment('ident', 2);

        const { result, dropped } = lineup.shuffleRemaining();

        expect(result).toEqual({ ok: true });
        expect(idsOf(dropped)).toEqual(['segment:ident']);
        expect(idsOf(lineup.all()).sort()).toEqual(['a', 'b', 'c', 'd']);
    });

    it('leaves a break the player is already holding exactly where it is', () => {
        // Same line the records are judged by: the head is not this edit's to touch, so a committed
        // segment is neither moved nor written off.
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertSegment('ident', 1);
        hand(lineup, 2);

        const { dropped } = lineup.shuffleRemaining();

        expect(dropped).toEqual([]);
        expect(idsOf(lineup.all()).slice(0, 2)).toEqual(['a', 'segment:ident']);
    });

    it('refuses a tail of one record however many breaks are planted around it', () => {
        // The records are what a shuffle reorders. Answering `ok` here would drop the breaks and
        // report a reordering that could not have happened.
        const lineup = lineupWith(['a', 'b']);
        lineup.insertSegment('ident', 1);
        hand(lineup, 1);

        const { result, dropped } = lineup.shuffleRemaining();

        expect(result).toMatchObject({ ok: false, reason: 'empty' });
        expect(dropped).toEqual([]);
        expect(idsOf(lineup.all())).toEqual(['a', 'segment:ident', 'b']);
    });

    it('inserts segments from the highest index down, so every position still means what it meant', () => {
        // Front to back instead and the second placement lands one line late, the
        // third two, and a break planned for "after the fourth record" drifts further
        // the more of them there are.
        const lineup = lineupWith(['a', 'b', 'c', 'd']);

        expect(
            lineup.insertSegments([
                { segmentId: 'ident', atIndex: 1 },
                { segmentId: 'talk', atIndex: 3 },
            ]),
        ).toEqual({ ok: true });
        expect(idsOf(lineup.all())).toEqual(['a', 'segment:ident', 'b', 'c', 'segment:talk', 'd']);
    });

    it('keeps the segment kind on the item, so the spacing walk needs no query to tell breaks apart', () => {
        const lineup = lineupWith(['a', 'b', 'c']);

        expect(lineup.insertSegment('news', 1, undefined, 'news')).toEqual({ ok: true });
        expect(lineup.all()[1]).toMatchObject({ kind: 'segment', segmentId: 'news', segmentKind: 'news' });
    });

    it('leaves the kind absent when nobody said, which is how an order written before this reads', () => {
        // Not a default of `talkbreak` written in: absent is its own answer, and the walk is what
        // decides what an unlabelled break counts against. Writing a guess here would make an
        // order lie about what it holds.
        const lineup = lineupWith(['a', 'b']);
        lineup.insertSegment('old', 1);

        expect(lineup.all()[1]).not.toHaveProperty('segmentKind');
    });

    it('refuses a segment placed inside the part the player is holding', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        hand(lineup, 2);

        expect(lineup.insertSegment('ident', 1)).toMatchObject({ ok: false, reason: 'already-aired' });
    });

    it('keeps the head closed after a retraction hands items back mid-order', () => {
        // The case that makes "one past the last spent item" the right boundary and
        // "the first planned item" the wrong one. After a partial retraction the order
        // is played, planned, handed — and treating the first planned index as the
        // boundary would open editing onto an item the player is still holding.
        const lineup = lineupWith(['a', 'b', 'c']);
        const handed = hand(lineup, 3);
        lineup.markAiring(handed[0]!.id);
        lineup.reclaim([handed[1]!.id]);

        expect(statesOf(lineup)).toEqual(['airing', 'planned', 'handed']);
        expect(lineup.insertSegment('ident', 1)).toMatchObject({ ok: false, reason: 'already-aired' });
    });

    it('replaces the whole unplayed tail, and leaves everything the player has touched where it is', () => {
        // The difference between a replan and a shuffle: the records themselves change. What is
        // handed, airing or already spent is not the operator's to throw away.
        const lineup = lineupWith(['a', 'b', 'c', 'd']);
        const handed = hand(lineup, 2);
        lineup.markAiring(handed[0]!.id);

        lineup.replacePlanned([track('x'), track('y')]);

        expect(idsOf(lineup.all())).toEqual(['a', 'b', 'x', 'y']);
        expect(statesOf(lineup)).toEqual(['airing', 'handed', 'planned', 'planned']);
    });

    it('hands back the planned segments it dropped, which own rows that outlive the order', () => {
        // The caller needs these: a break the station was still writing is now describing a moment
        // that will never come round, and nothing else knows it was ever planned.
        const lineup = lineupWith(['a', 'b']);
        lineup.insertSegment('talk', 1);

        const dropped = lineup.replacePlanned([track('x')]);

        expect(idsOf(dropped)).toEqual(['a', 'segment:talk', 'b']);
        expect(idsOf(lineup.all())).toEqual(['x']);
    });

    // A replan is the operator asking the station to choose again. That says nothing about what a
    // listener asked for, a production, or what the operator put there themselves, and every one of
    // those used to go with the rest of the tail.
    it('keeps a request and its dedication together where they were, and fills the rest around them', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertRequested(track('r'), 'req-1', { segmentId: 'ded', segmentKind: 'dedication' });
        expect(idsOf(lineup.all())).toEqual(['a', 'segment:ded', 'r', 'b', 'c']);

        const dropped = lineup.replacePlanned([track('x'), track('y'), track('z'), track('w')]);

        expect(idsOf(lineup.all())).toEqual(['x', 'segment:ded', 'r', 'y', 'z', 'w']);
        expect(idsOf(dropped)).toEqual(['a', 'b', 'c']);
    });

    it("keeps a production's beats, in order, at the place it was planted", () => {
        const lineup = lineupWith(['a', 'b']);
        lineup.insertGroup('episode-1', [{ segmentId: 'beat-1' }, { segmentId: 'beat-2' }], 1, 'production');

        const dropped = lineup.replacePlanned([track('x'), track('y'), track('z')]);

        expect(idsOf(lineup.all())).toEqual(['x', 'segment:beat-1', 'segment:beat-2', 'y', 'z']);
        expect(idsOf(dropped)).toEqual(['a', 'b']);
    });

    it("keeps what the operator added, and still drops the station's own breaks and mixed-in records", () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertTrack(track('o'), 1);
        lineup.insertSegment('ident', 2, undefined, 'ident', true);
        lineup.insertSegment('talk', 4);
        lineup.interleave([{ afterItemId: lineup.all().find(item => idsOf([item])[0] === 'c')!.id, track: track('m') }]);
        expect(idsOf(lineup.all())).toEqual(['a', 'o', 'segment:ident', 'b', 'segment:talk', 'c', 'm']);

        const dropped = lineup.replacePlanned([track('x'), track('y'), track('z')]);

        expect(idsOf(lineup.all())).toEqual(['x', 'o', 'segment:ident', 'y', 'z']);
        expect(idsOf(dropped)).toEqual(['a', 'b', 'segment:talk', 'c', 'm']);
    });

    it('keeps an order saved before pinning existed: a request and a production still read as pinned', () => {
        const lineup = new StationLineup(binding('rotation'), [
            { id: '1', kind: 'track', state: 'planned', track: track('a') },
            { id: '2', kind: 'track', state: 'planned', track: track('r'), requestId: 'req-1' },
            { id: '3', kind: 'segment', state: 'planned', segmentId: 'beat', groupId: 'episode-1' },
        ]);

        lineup.replacePlanned([track('x')]);

        expect(idsOf(lineup.all())).toEqual(['x', 'r', 'segment:beat']);
    });

    it('keeps a removed break out of the way rather than reviving it, and leaves the past alone', () => {
        // `removed` and the spent states are facts about what happened, not plans. A replan is
        // about what is still to come.
        const lineup = lineupWith(['a', 'b', 'c']);
        const [first] = hand(lineup, 1);
        lineup.markAiring(first!.id);
        lineup.markPlayed(first!.id);
        lineup.insertSegment('ident', 1);
        lineup.remove(lineup.all()[1]!.id);

        lineup.replacePlanned([track('x')]);

        expect(idsOf(lineup.all())).toEqual(['a', 'segment:ident', 'x']);
        expect(statesOf(lineup)).toEqual(['played', 'removed', 'planned']);
    });

    it('changes what the broadcast was asked for without disturbing anything else about it', () => {
        const lineup = new StationLineup({ ...binding(), brief: 'ambient only' });
        const before = lineup.toSnapshot().broadcastId;

        lineup.reprogramme({ brief: 'heavy metal hits' });

        expect(lineup.brief).toBe('heavy metal hits');
        expect(lineup.toSnapshot().broadcastId).toBe(before);
    });

    it('clears the brief when it is emptied, because an unbriefed station plays ordinary rotation', () => {
        const lineup = new StationLineup({ ...binding(), brief: 'ambient only' });

        lineup.reprogramme({ brief: '' });

        expect(lineup.brief).toBe('');
        expect(lineup.toSnapshot()).not.toHaveProperty('brief');
    });

    it('reprogrammes the period, moods, rules and name without changing which broadcast this is', () => {
        // Everything a show may change its mind about mid-show, at once. The records already chosen,
        // the host, the slot and the mode say which programme this IS, and all of them survive it.
        const lineup = new StationLineup({ ...binding(), personaId: 'classic', slotId: 'church' });
        lineup.replaceFrom([track('a'), track('b')]);
        const before = lineup.toSnapshot();

        lineup.reprogramme({
            name: 'Church',
            era: { from: 1970, to: 1989 },
            moods: ['fear', 'anger'],
            avoidMoods: ['love'],
            rules: { requestShow: true, requestFollowOn: 4 },
        });

        expect(lineup.name).toBe('Church');
        expect(lineup.era).toEqual({ from: 1970, to: 1989 });
        expect(lineup.moods).toEqual(['fear', 'anger']);
        expect(lineup.avoidMoods).toEqual(['love']);
        expect(lineup.rules).toEqual({ requestShow: true, requestFollowOn: 4 });
        expect(lineup.toSnapshot()).toMatchObject({
            broadcastId: before.broadcastId,
            personaId: 'classic',
            slotId: 'church',
            mode: 'rotation',
            onEnd: 'extend',
            source: 'import',
        });
        expect(lineup.toSnapshot().items).toEqual(before.items);
    });

    it('leaves every field the change does not mention as it was', () => {
        const lineup = new StationLineup({
            ...binding(),
            brief: 'ambient only',
            eraFrom: 1990,
            moods: ['comfort'],
            avoidMoods: ['anger'],
            rules: { maxPerArtist: 2 },
        });

        lineup.reprogramme({ name: 'Late' });

        expect(lineup.brief).toBe('ambient only');
        expect(lineup.era).toEqual({ from: 1990 });
        expect(lineup.moods).toEqual(['comfort']);
        expect(lineup.avoidMoods).toEqual(['anger']);
        expect(lineup.rules).toEqual({ maxPerArtist: 2 });
    });

    it('clears the period, the moods and the rules when each is sent empty', () => {
        // Present and empty is an instruction, the same as an empty brief: any period, no lean, the
        // station's own rules. Absent from the stored row rather than stored empty.
        const lineup = new StationLineup({
            ...binding(),
            eraFrom: 1970,
            eraTo: 1979,
            moods: ['fear'],
            avoidMoods: ['love'],
            rules: { repeatWindowDays: 0 },
        });

        lineup.reprogramme({ era: {}, moods: [], avoidMoods: [], rules: {} });

        expect(lineup.era).toBeUndefined();
        expect(lineup.moods).toBeUndefined();
        expect(lineup.avoidMoods).toBeUndefined();
        expect(lineup.rules).toEqual({});
        const snapshot = lineup.toSnapshot();
        for (const key of ['eraFrom', 'eraTo', 'moods', 'avoidMoods', 'rules']) expect(snapshot).not.toHaveProperty(key);
    });

    it('replaces one end of the period without keeping the other, because the period is a pair', () => {
        const lineup = new StationLineup({ ...binding(), eraFrom: 1970, eraTo: 1979 });

        lineup.reprogramme({ era: { from: 1980 } });

        expect(lineup.era).toEqual({ from: 1980 });
    });

    it('replaces the rules whole rather than merging them, so a rule can be taken away', () => {
        // A merge could only ever add: a patch has no way to say "this one is gone now".
        const lineup = new StationLineup({ ...binding(), rules: { requestShow: true, maxPerArtist: 2 } });

        lineup.reprogramme({ rules: { maxPerArtist: 3 } });

        expect(lineup.rules).toEqual({ maxPerArtist: 3 });
    });

    it('changes who is presenting without changing which broadcast this is', () => {
        // A show that swaps its host is the same show: the brief it was given and the id last
        // night's programme is filed under both survive it.
        const lineup = new StationLineup({ ...binding(), brief: 'ambient only', personaId: 'classic' });
        const before = lineup.toSnapshot().broadcastId;

        lineup.recast('pirate');

        expect(lineup.personaId).toBe('pirate');
        expect(lineup.brief).toBe('ambient only');
        expect(lineup.toSnapshot().broadcastId).toBe(before);
    });

    it("ends a guest's sitting-in when an operator recasts the show, and keeps which night it is", () => {
        // "Sitting in for" is the schedule's statement about a night. A person choosing the host has
        // replaced it, so the new presenter must not claim to be covering for anybody.
        const lineup = new StationLineup({ ...binding(), personaId: 'rockzo', regularPersonaId: 'ozzy', slotOccurrence: '2026-10-09' });

        lineup.recast('ozzy');

        expect(lineup.regularPersonaId).toBeUndefined();
        expect(lineup.slotOccurrence).toBe('2026-10-09');
    });

    it('keeps the co-hosts on a recast, less whoever has just been made the lead', () => {
        const lineup = new StationLineup({ ...binding(), personaId: 'ozzy', coHostPersonaIds: ['lemmy', 'rockzo'] });

        lineup.recast('lemmy');

        expect(lineup.coHostPersonaIds).toEqual(['rockzo']);
    });

    it('hands the show back to the station when it is recast to nobody', () => {
        // The same thing an empty brief does one field over, and the reason `presenting` has a
        // fallback at all: absent means "whoever the station has on air", not "no host".
        const lineup = new StationLineup({ ...binding(), personaId: 'classic' });

        lineup.recast();

        expect(lineup.personaId).toBeUndefined();
        expect(lineup.toSnapshot()).not.toHaveProperty('personaId');
    });

    it('carries the period as one answer, with either end standing alone', () => {
        // One accessor rather than two because every reader wants both: the prompt states a range,
        // the resolver judges against a range, and the draw narrows on one.
        expect(new StationLineup({ ...binding(), eraFrom: 1970, eraTo: 1979 }).era).toEqual({ from: 1970, to: 1979 });
        expect(new StationLineup({ ...binding(), eraFrom: 1990 }).era).toEqual({ from: 1990 });
        expect(new StationLineup({ ...binding(), eraTo: 1989 }).era).toEqual({ to: 1989 });
    });

    it('has no period at all when neither end was set, so a caller can spread it', () => {
        expect(new StationLineup(binding()).era).toBeUndefined();
    });

    it('takes a fresh tail onto an order that has run out, which is when it is wanted most', () => {
        const lineup = lineupWith([]);

        expect(lineup.replacePlanned([track('x')])).toEqual([]);
        expect(idsOf(lineup.all())).toEqual(['x']);
    });

    it('appends without disturbing anything already committed', () => {
        const lineup = lineupWith(['a']);
        hand(lineup, 1);

        expect(idsOf(lineup.append([track('b')]))).toEqual(['b']);
        expect(statesOf(lineup)).toEqual(['handed', 'planned']);
    });
});

// `remove` only ever marks a segment `removed` — a track is spliced out of the list entirely,
// which is what left nothing able to put one back until this existed. These are the undo case's
// own tests: put one back at a position, and the same already-aired refusal every other edit here
// makes.
describe('StationLineup putting a track back at a position', () => {
    it('puts a track in at the index asked for, leaving what was there shifted back', () => {
        const lineup = lineupWith(['a', 'b', 'c']);

        expect(lineup.insertTrack(track('x'), 1)).toEqual({ ok: true });
        expect(idsOf(lineup.all())).toEqual(['a', 'x', 'b', 'c']);
    });

    it('clamps an index past the end onto the end, the same as an out-of-range segment insert', () => {
        const lineup = lineupWith(['a', 'b']);

        expect(lineup.insertTrack(track('x'), 99)).toEqual({ ok: true });
        expect(idsOf(lineup.all())).toEqual(['a', 'b', 'x']);
    });

    it('refuses a position already handed to the player, on the same rule every other edit here follows', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        hand(lineup, 2);

        expect(lineup.insertTrack(track('x'), 1)).toMatchObject({ ok: false, reason: 'already-aired' });
        // Nothing changed: a refused edit leaves the order exactly as it found it.
        expect(idsOf(lineup.all())).toEqual(['a', 'b', 'c']);
    });

    it('does not disturb anything already committed when it lands after the head', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        hand(lineup, 1);

        expect(lineup.insertTrack(track('x'), 2)).toEqual({ ok: true });
        expect(idsOf(lineup.all())).toEqual(['a', 'b', 'x', 'c']);
        expect(statesOf(lineup)).toEqual(['handed', 'planned', 'planned', 'planned']);
    });
});

// An operator's "skip to". The one edit that reaches into what the player is holding, so what is
// tested is where it stops: nothing on air is touched, nothing behind the target moves, and the
// caller is told whether the player was holding anything it passed over.
describe('StationLineup skipping to a record', () => {
    const idOf = (lineup: StationLineup, externalId: string): string =>
        lineup.all().find(item => item.kind === 'track' && item.track.externalId === externalId)!.id;

    it('passes over everything still to come in front of the record, and nothing behind it', () => {
        const lineup = lineupWith(['a', 'b', 'c', 'd', 'e']);
        lineup.markAiring(hand(lineup, 1)[0]!.id);
        hand(lineup, 1);

        const outcome = lineup.skipTo(idOf(lineup, 'd'));

        expect(outcome.result).toEqual({ ok: true });
        // The record on air is still going out: cutting it is the transport's half, and the boundary
        // is what calls it played.
        expect(statesOf(lineup)).toEqual(['airing', 'skipped', 'skipped', 'planned', 'planned']);
        expect(idsOf(outcome.dropped)).toEqual(['b', 'c']);
        expect(idsOf(lineup.nextPlanned(1))).toEqual(['d']);
    });

    it('says the player was holding something it passed over, which is what makes the caller take the queue back', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        hand(lineup, 2);

        expect(lineup.skipTo(idOf(lineup, 'c')).held).toBe(true);
    });

    it('says the player held nothing in front when the target is already the next thing it holds', () => {
        // The cheap case, and worth keeping cheap: taking the queue back would throw away a record
        // the player has already fetched.
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.markAiring(hand(lineup, 1)[0]!.id);
        hand(lineup, 1);

        const outcome = lineup.skipTo(idOf(lineup, 'b'));

        expect(outcome).toMatchObject({ result: { ok: true }, dropped: [], held: false });
        expect(statesOf(lineup)).toEqual(['airing', 'handed', 'planned']);
    });

    it('passes over the breaks in front of it too, cues included', () => {
        const lineup = lineupWith(['a', 'b']);
        lineup.insertSegment('link-1', 1);
        lineup.insertSegment('cue-1', 2, { atMs: 4_000 });

        const outcome = lineup.skipTo(idOf(lineup, 'b'));

        expect(idsOf(outcome.dropped)).toEqual(['a', 'segment:link-1', 'segment:cue-1']);
        expect(statesOf(lineup)).toEqual(['skipped', 'skipped', 'skipped', 'planned']);
    });

    it('leaves what is already behind the station as it was', () => {
        const lineup = lineupWith(['a', 'b', 'c', 'd']);
        lineup.markAiring(hand(lineup, 1)[0]!.id);
        lineup.markAiring(hand(lineup, 1)[0]!.id);
        lineup.remove(idOf(lineup, 'c'));

        const outcome = lineup.skipTo(idOf(lineup, 'd'));

        expect(idsOf(outcome.dropped)).toEqual([]);
        expect(statesOf(lineup)).toEqual(['played', 'airing', 'planned']);
    });

    it('refuses a segment, whose words are about records the skip would pass over', () => {
        const lineup = lineupWith(['a', 'b']);
        lineup.insertSegment('link-1', 1);
        const segment = lineup.all()[1]!;

        expect(lineup.skipTo(segment.id).result).toMatchObject({ ok: false, reason: 'not-a-record' });
        expect(statesOf(lineup)).toEqual(['planned', 'planned', 'planned']);
    });

    it('refuses the record already on air, and one behind the station', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.markAiring(hand(lineup, 1)[0]!.id);
        lineup.markAiring(hand(lineup, 1)[0]!.id);

        expect(lineup.skipTo(idOf(lineup, 'b')).result).toMatchObject({ ok: false, reason: 'already-aired' });
        expect(lineup.skipTo(idOf(lineup, 'a')).result).toMatchObject({ ok: false, reason: 'already-aired' });
        expect(statesOf(lineup)).toEqual(['played', 'airing', 'planned']);
    });

    it('refuses an item the order does not hold', () => {
        const lineup = lineupWith(['a']);

        expect(lineup.skipTo('nope').result).toMatchObject({ ok: false, reason: 'not-found' });
    });
});

// A playlist mixing in its neighbours. Each record names the line it was chosen to sound like, and
// the rule that shapes everything below is that a break's words are checked against the records
// either side of it: an insert may only ever go between two records with nothing between them.
describe('StationLineup interleaving', () => {
    const anchorOf = (lineup: StationLineup, externalId: string): string =>
        lineup.all().find(item => item.kind === 'track' && item.track.externalId === externalId)!.id;

    it('puts a record in just after the one it was chosen to sound like, and says so on the item', () => {
        const lineup = lineupWith(['a', 'b', 'c']);

        const landed = lineup.interleave([{ afterItemId: anchorOf(lineup, 'a'), track: track('x') }]);

        expect(idsOf(lineup.all())).toEqual(['a', 'x', 'b', 'c']);
        expect(landed).toHaveLength(1);
        expect(lineup.all()[1]).toMatchObject({ kind: 'track', state: 'planned', mixedIn: true });
        // The playlist's own records carry nothing.
        expect(lineup.all()[0]).not.toHaveProperty('mixedIn');
    });

    it('lands several at once, each after its own anchor, however the earlier ones moved the rest', () => {
        const lineup = lineupWith(['a', 'b', 'c', 'd']);

        lineup.interleave([
            { afterItemId: anchorOf(lineup, 'a'), track: track('x') },
            { afterItemId: anchorOf(lineup, 'c'), track: track('y') },
        ]);

        expect(idsOf(lineup.all())).toEqual(['a', 'x', 'b', 'c', 'y', 'd']);
    });

    it('can land at the very end of the order', () => {
        const lineup = lineupWith(['a', 'b']);

        lineup.interleave([{ afterItemId: anchorOf(lineup, 'b'), track: track('x') }]);

        expect(idsOf(lineup.all())).toEqual(['a', 'b', 'x']);
    });

    it("steps past a break after the anchor rather than moving the break's words", () => {
        // "That was A" and "coming up, B" are both checked against the records either side of the
        // break. Putting X in on either side of it would falsify one of them.
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertSegment('talk', 1);

        lineup.interleave([{ afterItemId: anchorOf(lineup, 'a'), track: track('x') }]);

        expect(idsOf(lineup.all())).toEqual(['a', 'segment:talk', 'b', 'x', 'c']);
    });

    it('treats a break already cut from the order as no break at all', () => {
        const lineup = lineupWith(['a', 'b']);
        lineup.insertSegment('talk', 1);
        lineup.remove(lineup.all()[1]!.id);

        lineup.interleave([{ afterItemId: anchorOf(lineup, 'a'), track: track('x') }]);

        expect(idsOf(lineup.all())).toEqual(['a', 'x', 'segment:talk', 'b']);
    });

    it('drops a record with no quiet gap within reach of its anchor rather than drifting far from it', () => {
        const lineup = lineupWith(['a', 'b', 'c', 'd']);
        lineup.insertSegment('one', 1);
        lineup.insertSegment('two', 3);
        lineup.insertSegment('three', 5);

        const landed = lineup.interleave([{ afterItemId: anchorOf(lineup, 'a'), track: track('x') }]);

        expect(landed).toEqual([]);
        expect(idsOf(lineup.all())).toEqual(['a', 'segment:one', 'b', 'segment:two', 'c', 'segment:three', 'd']);
    });

    it('never puts two mixed-in records back to back', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        const a = anchorOf(lineup, 'a');

        lineup.interleave([
            { afterItemId: a, track: track('x') },
            { afterItemId: a, track: track('y') },
        ]);

        expect(idsOf(lineup.all())).toEqual(['a', 'x', 'b', 'y', 'c']);
    });

    it('drops a record whose anchor the order no longer holds', () => {
        const lineup = lineupWith(['a', 'b']);

        expect(lineup.interleave([{ afterItemId: 'gone', track: track('x') }])).toEqual([]);
        expect(idsOf(lineup.all())).toEqual(['a', 'b']);
    });

    it('drops a record whose anchor is already with the player', () => {
        // It was chosen to follow that line, and the player has the line: following whatever comes
        // after it instead is not what was asked for.
        const lineup = lineupWith(['a', 'b', 'c']);
        const a = anchorOf(lineup, 'a');
        hand(lineup, 1);

        expect(lineup.interleave([{ afterItemId: a, track: track('x') }])).toEqual([]);
        expect(idsOf(lineup.all())).toEqual(['a', 'b', 'c']);
    });

    it('never lands a record ahead of something the player already holds', () => {
        // A retraction can leave a planned record in front of a handed one. The gap after it is
        // inside the head, which no edit may touch.
        const lineup = lineupWith(['a', 'b', 'c']);
        const a = anchorOf(lineup, 'a');
        lineup.markHanded(anchorOf(lineup, 'b'));

        lineup.interleave([{ afterItemId: a, track: track('x') }]);

        expect(idsOf(lineup.all())).toEqual(['a', 'b', 'x', 'c']);
    });
});

describe('StationLineup at the end of the order', () => {
    it('offers everything again when it is told to repeat', () => {
        // What `on_end: 'repeat'` is now: a state put back rather than an index moved
        // to zero.
        const lineup = lineupWith(['a', 'b'], 'setlist');
        const handed = hand(lineup, 2);
        lineup.markAiring(handed[0]!.id);
        lineup.markAiring(handed[1]!.id);
        lineup.markPlayed(handed[1]!.id);

        expect(lineup.resetPlayed()).toBe(2);
        expect(lineup.remaining()).toBe(2);
    });

    it('trims the past down to what a console still shows', () => {
        // A rotation is appended to forever. The revision-guarded compaction that used
        // to do this is gone with the revision, but the need is not, and a document
        // that grows without limit is the same bug wearing a different hat.
        const lineup = lineupWith(Array.from({ length: MAX_PLAYED_KEPT + 5 }, (_, index) => `t${index}`));
        for (const item of hand(lineup, MAX_PLAYED_KEPT + 3)) lineup.markAiring(item.id);

        expect(lineup.trimPast()).toBe(2);
        expect(lineup.size()).toBe(MAX_PLAYED_KEPT + 3);
        // Never the airing item or anything still to come.
        expect(lineup.all().filter(item => item.state === 'airing')).toHaveLength(1);
        expect(lineup.remaining()).toBe(2);
    });

    it('never trims a setlist, whose past is what it is about to replay', () => {
        const lineup = lineupWith(
            Array.from({ length: MAX_PLAYED_KEPT + 5 }, (_, index) => `t${index}`),
            'setlist',
        );
        for (const item of hand(lineup, MAX_PLAYED_KEPT + 3)) lineup.markAiring(item.id);

        expect(lineup.trimPast()).toBe(0);
        expect(lineup.size()).toBe(MAX_PLAYED_KEPT + 5);
    });

    it('keeps the past of a repeating rotation, which resetPlayed needs to replay it', () => {
        const lineup = new StationLineup({ ...binding('rotation'), onEnd: 'repeat' });
        lineup.replaceFrom(Array.from({ length: MAX_PLAYED_KEPT + 5 }, (_, index) => track(`t${index}`)));
        for (const item of hand(lineup, MAX_PLAYED_KEPT + 3)) lineup.markAiring(item.id);

        expect(lineup.trimPast()).toBe(0);
        expect(lineup.size()).toBe(MAX_PLAYED_KEPT + 5);
    });
});

describe('StationLineup snapshots', () => {
    it('carries the items and the binding, and nothing derived', () => {
        // There is no cursor and no revision to write. The position is where the
        // items say they have got to, which is the whole point of the shape.
        const lineup = new StationLineup({ ...binding(), sourcePluginId: 'deadair.spotify', sourcePlaylistId: 'p1' });
        lineup.replaceFrom([track('a')]);
        hand(lineup, 1);

        expect(lineup.toSnapshot()).toEqual({
            // Minted by the constructor: a running order and the broadcast it is are one thing.
            broadcastId: expect.any(String),
            name: 'Afternoons',
            mode: 'rotation',
            onEnd: 'extend',
            source: 'import',
            sourcePluginId: 'deadair.spotify',
            sourcePlaylistId: 'p1',
            items: [{ id: expect.any(String), kind: 'track', state: 'handed', track: track('a'), opening: true }],
        });
    });
});

// A production is several segments that only mean anything together. Everything here is one claim:
// beat 4 missing is not a shorter programme, it is a programme with a hole in the middle — which is
// the exact opposite of the rule that governs an ordinary break, where a segment nobody could render
// is skipped precisely because another one is along shortly.
describe('StationLineup and a block of segments', () => {
    it('lays the beats out in order, contiguously, from one position', () => {
        const lineup = lineupWith(['a', 'b', 'c']);

        expect(lineup.insertGroup('prod-1', [{ segmentId: 's1' }, { segmentId: 's2' }, { segmentId: 's3' }], 1).ok).toBe(true);
        expect(idsOf(lineup.all())).toEqual(['a', 'segment:s1', 'segment:s2', 'segment:s3', 'b', 'c']);
    });

    it('tags every beat with the block it belongs to', () => {
        const lineup = lineupWith(['a', 'b']);
        lineup.insertGroup('prod-1', [{ segmentId: 's1' }, { segmentId: 's2' }], 1);

        const beats = lineup.all().filter(item => item.kind === 'segment');
        expect(beats.every(beat => beat.kind === 'segment' && beat.groupId === 'prod-1')).toBe(true);
    });

    // Without this a joined programme projects as zero airtime, and every band on the format clock
    // behind it is planted on top of it. The same defect `durationMs` on a placement already fixed
    // for an episode of somebody else's programme.
    it('carries the length of a member that has one, so the hour it takes is projected', () => {
        const lineup = lineupWith(['a']);
        lineup.insertGroup('prod-1', [{ segmentId: 'joined-1', durationMs: 612_000 }], 1);

        const [placed] = lineup.all().filter(item => item.kind === 'segment');
        expect(placed).toMatchObject({ segmentId: 'joined-1', durationMs: 612_000 });
    });

    it('leaves the length off a member that has none, rather than calling it zero', () => {
        // A beat's length is never recorded, so the unjoined fallback projects exactly as it did
        // before members could carry one. Absent and zero are different: `lengthOf` reads an absent
        // one as "nothing known", which is what every break has always been.
        const lineup = lineupWith(['a']);
        lineup.insertGroup('prod-1', [{ segmentId: 's1' }], 1);

        const [placed] = lineup.all().filter(item => item.kind === 'segment');
        expect(placed).not.toHaveProperty('durationMs');
    });

    // insertSegments applies highest-index-first so independent placements do not drift, which is
    // exactly wrong for a block: beat 2 must land after beat 1.
    it('keeps the beats in the order they were given, not reversed', () => {
        const lineup = lineupWith(['a']);
        lineup.insertGroup('prod-1', [{ segmentId: 'first' }, { segmentId: 'second' }, { segmentId: 'third' }], 0);

        expect(idsOf(lineup.all())).toEqual(['segment:first', 'segment:second', 'segment:third', 'a']);
    });

    it('refuses the whole block rather than placing part of it in the committed head', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        hand(lineup, 2);

        const result = lineup.insertGroup('prod-1', [{ segmentId: 's1' }, { segmentId: 's2' }], 0);
        expect(result.ok).toBe(false);
        expect(lineup.all().some(item => item.kind === 'segment')).toBe(false);
    });

    it('refuses an empty block', () => {
        expect(lineupWith(['a']).insertGroup('prod-1', [], 0).ok).toBe(false);
    });

    describe('removing one beat', () => {
        it('takes the whole production out, because a programme with a hole is not a programme', () => {
            const lineup = lineupWith(['a', 'b']);
            lineup.insertGroup('prod-1', [{ segmentId: 's1' }, { segmentId: 's2' }, { segmentId: 's3' }], 1);

            const beat = lineup.all().find(item => item.kind === 'segment' && item.segmentId === 's2')!;
            expect(lineup.remove(beat.id).ok).toBe(true);

            const beats = lineup.all().filter(item => item.kind === 'segment');
            expect(beats.map(item => item.state)).toEqual(['removed', 'removed', 'removed']);
        });

        // Marked rather than spliced, exactly as a lone break is: BreakPlanner counts records since
        // the last segment already in the order, so a spliced-out block is indistinguishable from
        // one never planted into and it plants a fresh break a boundary later.
        it('marks them rather than splicing them, so the planner does not fill the gap', () => {
            const lineup = lineupWith(['a', 'b']);
            lineup.insertGroup('prod-1', [{ segmentId: 's1' }, { segmentId: 's2' }], 1);
            const beat = lineup.all().find(item => item.kind === 'segment')!;

            lineup.remove(beat.id);

            expect(lineup.all()).toHaveLength(4);
        });

        it('leaves a block that is already part-aired alone where it aired', () => {
            const lineup = lineupWith(['a', 'b']);
            lineup.insertGroup('prod-1', [{ segmentId: 's1' }, { segmentId: 's2' }], 0);
            hand(lineup, 1);

            const second = lineup.all().find(item => item.kind === 'segment' && item.segmentId === 's2')!;
            lineup.remove(second.id);

            // What actually went out is not something an operator can un-broadcast.
            expect(statesOf(lineup).slice(0, 2)).toEqual(['handed', 'removed']);
        });

        it('leaves an ordinary break alone, since it belongs to no block', () => {
            const lineup = lineupWith(['a', 'b']);
            lineup.insertSegments([{ segmentId: 'ident', atIndex: 1 }]);
            const ident = lineup.all().find(item => item.kind === 'segment')!;

            lineup.remove(ident.id);

            expect(lineup.all().filter(item => item.state === 'removed')).toHaveLength(1);
        });

        it('does not reach into another production that happens to sit beside it', () => {
            const lineup = lineupWith(['a', 'b']);
            lineup.insertGroup('prod-1', [{ segmentId: 's1' }, { segmentId: 's2' }], 0);
            lineup.insertGroup('prod-2', [{ segmentId: 't1' }, { segmentId: 't2' }], 0);

            const theirs = lineup.all().find(item => item.kind === 'segment' && item.segmentId === 't1')!;
            lineup.remove(theirs.id);

            const removed = lineup.all().filter(item => item.state === 'removed');
            expect(removed).toHaveLength(2);
            expect(idsOf(removed)).toEqual(['segment:t1', 'segment:t2']);
        });
    });
});

describe('StationLineup remeasuring', () => {
    /** A measurement as `measurementOf` produces one, both halves present. */
    const measured = { cueInMs: 100, introEndMs: 8_000, outroStartMs: 200_000, cueOutMs: 210_000, loudnessLufs: -9.4, truePeakDb: 0.4 };

    const trackOf = (lineup: StationLineup, externalId: string) => {
        const item = lineup.all().find(candidate => candidate.kind === 'track' && candidate.track.externalId === externalId);
        return item?.kind === 'track' ? item.track : undefined;
    };

    it('puts a measurement onto a record that entered the order without one', () => {
        // The case this exists for: analysis runs on an hourly cron, so a record ingested
        // into a long order is routinely resolved before anything has measured it.
        const lineup = lineupWith(['a', 'b']);
        const item = lineup.all()[0]!;

        expect(lineup.remeasure(item.id, measured)).toBe(true);
        expect(trackOf(lineup, 'a')).toMatchObject(measured);
    });

    it('replaces the old measurement rather than merging with it', () => {
        // Two analyses are two descriptions of one record, and mixing them gives a record
        // trimmed by one and levelled by the other.
        const lineup = lineupWith(['a']);
        const item = lineup.all()[0]!;
        lineup.remeasure(item.id, measured);

        lineup.remeasure(item.id, { loudnessLufs: -14 });

        expect(trackOf(lineup, 'a')).toMatchObject({ loudnessLufs: -14 });
        expect(trackOf(lineup, 'a')?.cueOutMs).toBeUndefined();
        expect(trackOf(lineup, 'a')?.truePeakDb).toBeUndefined();
    });

    it('leaves everything about the record that is not a measurement', () => {
        // Title and credit were deliberately taken from the catalog row rather than from
        // the pick, and this may not quietly undo that.
        const lineup = lineupWith(['a']);
        const item = lineup.all()[0]!;

        lineup.remeasure(item.id, measured);

        expect(trackOf(lineup, 'a')).toMatchObject({ title: 'Track a', artist: 'An Artist', pluginId: 'deadair.spotify', externalId: 'a' });
    });

    it('refuses an empty measurement rather than clearing what is there', () => {
        // Nothing to say is not the same as saying nothing.
        const lineup = lineupWith(['a']);
        const item = lineup.all()[0]!;
        lineup.remeasure(item.id, measured);

        expect(lineup.remeasure(item.id, {})).toBe(false);
        expect(trackOf(lineup, 'a')).toMatchObject(measured);
    });

    it('will not touch an item the player has already been handed', () => {
        // Committing is a promise: the annotation has gone, so moving the trim under audio
        // that is already resolved changes nothing a listener hears.
        const lineup = lineupWith(['a', 'b']);
        const [handed] = hand(lineup, 1);

        expect(lineup.remeasure(handed!.id, measured)).toBe(false);
        expect(trackOf(lineup, 'a')?.loudnessLufs).toBeUndefined();
    });

    it('will not touch a segment or an id that is not in the order', () => {
        const lineup = lineupWith(['a']);
        lineup.insertSegments([{ segmentId: 'ident', atIndex: 0 }]);
        const segment = lineup.all().find(item => item.kind === 'segment')!;

        expect(lineup.remeasure(segment.id, measured)).toBe(false);
        expect(lineup.remeasure('no-such-item', measured)).toBe(false);
    });
});

describe('StationLineup smart shuffle', () => {
    // The plain shuffle is random and nothing else. A smart one is still random, so every case here
    // runs many times and asserts what must hold on EVERY run, rather than one order a pinned random
    // happens to produce.
    const RUNS = 40;

    const record = (externalId: string, artist: string): RundownTrack => ({
        pluginId: 'deadair.spotify',
        externalId,
        title: `Track ${externalId}`,
        artists: [artist, 'A Guest'],
        artist,
    });

    const lineupOf = (records: RundownTrack[]): StationLineup => {
        const lineup = new StationLineup(binding());
        lineup.replaceFrom(records);
        return lineup;
    };

    const artistsOf = (lineup: StationLineup) => lineup.all().map(item => (item.kind === 'track' ? item.track.artist : '(segment)'));

    it('puts what aired lately behind everything that did not', () => {
        const records = [record('a', 'One'), record('b', 'Two'), record('c', 'Three'), record('d', 'Four'), record('e', 'Five'), record('f', 'Six')];
        // Keyed on the LEAD artist, as `play_history` is. The guest on every record must not stop
        // the history's keys matching.
        const recentSongKeys = new Set([songKey('Track b', ['Two']), songKey('Track d', ['Four'])]);

        for (let run = 0; run < RUNS; run++) {
            const lineup = lineupOf(records);
            expect(lineup.shuffleRemaining({ recentSongKeys }).result).toEqual({ ok: true });

            const ids = idsOf(lineup.all());
            expect(ids.slice(0, 4).sort()).toEqual(['a', 'c', 'e', 'f']);
            expect(ids.slice(4).sort()).toEqual(['b', 'd']);
        }
    });

    it('never puts one artist on its own heels when an arrangement exists', () => {
        const records = [record('a', 'One'), record('b', 'One'), record('c', 'One'), record('d', 'Two'), record('e', 'Three'), record('f', 'Four')];

        for (let run = 0; run < RUNS; run++) {
            const lineup = lineupOf(records);
            lineup.shuffleRemaining({ recentSongKeys: new Set() });

            const artists = artistsOf(lineup);
            expect(
                artists.every((artist, index) => index === 0 || artist !== artists[index - 1]),
                artists.join(' '),
            ).toBe(true);
        }
    });

    it('does not open the shuffled tail with the artist the player is holding', () => {
        for (let run = 0; run < RUNS; run++) {
            const lineup = lineupOf([record('a', 'One'), record('b', 'One'), record('c', 'Two')]);
            hand(lineup, 1);

            lineup.shuffleRemaining({ recentSongKeys: new Set() });

            expect(idsOf(lineup.all())).toEqual(['a', 'c', 'b']);
        }
    });

    it('keeps the committed head in front and in order, and still drops the breaks in the tail', () => {
        const lineup = lineupOf([record('a', 'One'), record('b', 'Two'), record('c', 'Three'), record('d', 'Four')]);
        hand(lineup, 1);
        lineup.insertSegment('ident', 2);

        const { result, dropped } = lineup.shuffleRemaining({ recentSongKeys: new Set([songKey('Track b', ['Two'])]) });

        expect(result).toEqual({ ok: true });
        expect(idsOf(dropped)).toEqual(['segment:ident']);
        expect(idsOf(lineup.all())[0]).toBe('a');
        expect(idsOf(lineup.all()).at(-1)).toBe('b');
    });

    it('refuses a tail with nothing to reorder, exactly as the plain shuffle does', () => {
        expect(lineupOf([record('a', 'One')]).shuffleRemaining({ recentSongKeys: new Set() }).result).toMatchObject({ ok: false, reason: 'empty' });
    });
});

describe('StationLineup vetoing records the station has been forbidden', () => {
    const idOf = (lineup: StationLineup, externalId: string): string =>
        lineup.all().find(item => item.kind === 'track' && item.track.externalId === externalId)!.id;

    it('splices out the records still to come and leaves the rest of the order alone', () => {
        const lineup = lineupWith(['a', 'b', 'c', 'd']);

        const outcome = lineup.veto([idOf(lineup, 'b'), idOf(lineup, 'd')]);

        expect(outcome).toMatchObject({ result: { ok: true }, held: false, airing: false });
        expect(idsOf(outcome.dropped)).toEqual(['b', 'd']);
        expect(idsOf(lineup.all())).toEqual(['a', 'c']);
    });

    it('marks a forbidden break removed rather than splicing it, so the planner does not plant another', () => {
        // `remove`'s asymmetry, reached through the veto: a spliced-out break leaves a gap
        // `BreakPlanner` cannot tell from one it never planted into, and it plants a fresh break a
        // boundary later. This is the operator's cut arriving from the catalog instead of the desk.
        const lineup = lineupWith(['a', 'b']);
        lineup.insertSegment('link-1', 1);
        const segment = lineup.all()[1]!;

        const outcome = lineup.veto([segment.id]);

        expect(idsOf(outcome.dropped)).toEqual(['segment:link-1']);
        expect(statesOf(lineup)).toEqual(['planned', 'removed', 'planned']);
    });

    it('takes back a forbidden record the player is already holding, and says so', () => {
        // `held` is what makes the caller retract the queue. Without it the player airs the record
        // it was handed, which is the whole bug read one state later.
        const lineup = lineupWith(['a', 'b', 'c']);
        hand(lineup, 2);

        const outcome = lineup.veto([idOf(lineup, 'b')]);

        expect(outcome.held).toBe(true);
        expect(idsOf(outcome.dropped)).toEqual(['b']);
        // `skipped`, not `removed`: that line was committed to the player, and `removed` is excluded
        // from the committed head, which would leave the order in front of the player editable.
        expect(statesOf(lineup)).toEqual(['handed', 'skipped', 'planned']);
    });

    it('leaves the record on air alone and reports it, because cutting it is the transport half', () => {
        const lineup = lineupWith(['a', 'b']);
        lineup.markAiring(hand(lineup, 1)[0]!.id);

        const outcome = lineup.veto([idOf(lineup, 'a')]);

        expect(outcome).toMatchObject({ airing: true, held: false, dropped: [] });
        expect(statesOf(lineup)).toEqual(['airing', 'planned']);
    });

    it('ignores a record that has already been heard rather than rewriting what happened', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.markAiring(hand(lineup, 1)[0]!.id);
        lineup.markAiring(hand(lineup, 1)[0]!.id);

        const outcome = lineup.veto([idOf(lineup, 'a')]);

        expect(outcome).toMatchObject({ dropped: [], held: false, airing: false });
        expect(statesOf(lineup)).toEqual(['played', 'airing', 'planned']);
    });

    it('ignores ids the order no longer holds, because the caller judged a snapshot', () => {
        const lineup = lineupWith(['a']);

        expect(lineup.veto(['gone', 'also-gone'])).toMatchObject({ result: { ok: true }, dropped: [] });
        expect(statesOf(lineup)).toEqual(['planned']);
    });

    it('takes a whole production with a forbidden beat, as a console delete does', () => {
        // Nothing extra here: the veto goes through `remove`, so a beat takes its programme with it
        // for free. The test exists because routing the veto around `remove` — marking items
        // directly — would silently lose this and leave a production stopping mid-sentence.
        const lineup = lineupWith(['a', 'b']);
        lineup.insertGroup('prod-1', [{ segmentId: 's1' }, { segmentId: 's2' }], 1);
        const beat = lineup.all().find(item => item.kind === 'segment')!;

        lineup.veto([beat.id]);

        expect(statesOf(lineup)).toEqual(['planned', 'removed', 'removed', 'planned']);
    });
});

// A record a listener asked for. It goes near the head, in a gap between two records so no break's
// words are falsified, never beside another request, and a second waits behind the first.
describe('StationLineup requests', () => {
    it('lands the request just past what the player holds, and marks the item with the request', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        hand(lineup, 1);

        expect(lineup.insertRequested(track('r'), 'req-1')).toEqual({ result: { ok: true }, dropped: [] });

        expect(idsOf(lineup.all())).toEqual(['a', 'b', 'r', 'c']);
        expect(lineup.all()[2]).toMatchObject({ kind: 'track', state: 'planned', requestId: 'req-1' });
    });

    it('steps past a bulletin rather than moving its words', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertSegment('news', 1, undefined, 'news');

        lineup.insertRequested(track('r'), 'req-1');

        expect(idsOf(lineup.all())).toEqual(['a', 'segment:news', 'b', 'r', 'c']);
    });

    // Breaks sit a record or two apart near the head, so stepping past every one cost a request a
    // record or two, or refused it outright. A break is disposable and a request is not.
    it('takes the place of a talk break when that is the first gap', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertSegment('talk', 1, undefined, 'talkbreak');

        const { result, dropped } = lineup.insertRequested(track('r'), 'req-1');

        expect(result).toEqual({ ok: true });
        expect(dropped).toEqual([expect.objectContaining({ segmentId: 'talk', state: 'removed' })]);
        expect(idsOf(lineup.all().filter(item => item.state !== 'removed'))).toEqual(['a', 'r', 'b', 'c']);
    });

    it("takes an ident and a talk break standing together, and an unkinded break as the station's own", () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertSegment('talk', 1);
        lineup.insertSegment('ident', 1, undefined, 'ident');

        const { dropped } = lineup.insertRequested(track('r'), 'req-1');

        expect(dropped.map(item => (item.kind === 'segment' ? item.segmentId : item.id))).toEqual(['ident', 'talk']);
        expect(idsOf(lineup.all().filter(item => item.state !== 'removed'))).toEqual(['a', 'r', 'b', 'c']);
    });

    it('still prefers a quiet gap when it comes first', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertSegment('talk', 2, undefined, 'talkbreak');

        const { dropped } = lineup.insertRequested(track('r'), 'req-1');

        expect(dropped).toEqual([]);
        expect(idsOf(lineup.all())).toEqual(['a', 'r', 'b', 'segment:talk', 'c']);
    });

    it.each([
        ['somebody put there', (lineup: StationLineup) => lineup.insertSegment('held', 1, undefined, 'talkbreak', true)],
        ['riding the next record', (lineup: StationLineup) => lineup.insertSegment('held', 1, { atMs: 4000 }, 'talkbreak')],
        ['one beat of a production', (lineup: StationLineup) => lineup.insertGroup('show', [{ segmentId: 'held' }], 1, 'talkbreak')],
        ['a changeover', (lineup: StationLineup) => lineup.insertSegment('held', 1, undefined, 'changeover')],
        ['a welcome', (lineup: StationLineup) => lineup.insertSegment('held', 1, undefined, 'welcome')],
        ['a story', (lineup: StationLineup) => lineup.insertSegment('held', 1, undefined, 'story')],
    ])('leaves a break %s where it is', (_, plant) => {
        const lineup = lineupWith(['a', 'b', 'c']);
        plant(lineup);

        const { dropped } = lineup.insertRequested(track('r'), 'req-1');

        expect(dropped).toEqual([]);
        const ids = idsOf(lineup.all());
        expect(ids.indexOf('r')).toBeGreaterThan(ids.indexOf('segment:held') + 1);
    });

    it('takes no break for a record mixed in from a playlist', () => {
        const lineup = lineupWith(['a', 'b', 'c', 'd']);
        lineup.insertSegment('one', 1, undefined, 'talkbreak');
        lineup.insertSegment('two', 3, undefined, 'talkbreak');
        lineup.insertSegment('three', 5, undefined, 'talkbreak');
        const anchor = lineup.all().find(item => item.kind === 'track' && item.track.externalId === 'a')!.id;

        lineup.interleave([{ afterItemId: anchor, track: track('x') }]);

        expect(lineup.all().filter(item => item.state === 'removed')).toEqual([]);
    });

    it('puts a second request behind the first, never beside it', () => {
        const lineup = lineupWith(['a', 'b', 'c', 'd']);

        lineup.insertRequested(track('r1'), 'req-1');
        lineup.insertRequested(track('r2'), 'req-2');

        const ids = idsOf(lineup.all());
        expect(ids.indexOf('r2')).toBeGreaterThan(ids.indexOf('r1') + 1);
    });

    it('refuses rather than burying a request far down the order', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertSegment('one', 1, undefined, 'news');
        lineup.insertSegment('two', 3, undefined, 'news');
        lineup.insertSegment('three', 5, undefined, 'news');

        expect(lineup.insertRequested(track('r'), 'req-1')).toMatchObject({ result: { ok: false, reason: 'no-gap' }, dropped: [] });
        expect(idsOf(lineup.all())).not.toContain('r');
    });

    it('goes at the end of an order that has nothing left to play', () => {
        const lineup = lineupWith(['a']);
        hand(lineup, 1);

        expect(lineup.insertRequested(track('r'), 'req-1').result).toEqual({ ok: true });
        expect(idsOf(lineup.all())).toEqual(['a', 'r']);
    });

    it('keeps a mixed-in record from landing beside a request', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertRequested(track('r'), 'req-1');
        const anchor = lineup.all().find(item => item.kind === 'track' && item.track.externalId === 'a')!.id;

        lineup.interleave([{ afterItemId: anchor, track: track('x') }]);

        const ids = idsOf(lineup.all());
        expect(Math.abs(ids.indexOf('x') - ids.indexOf('r'))).toBeGreaterThan(1);
    });
});

// A request show follows each request with records like it, in place of what was planned behind
// it. The swap is anchored on the request, so everything up to it, and anything after it the
// player already holds, is left exactly where it was.
describe('StationLineup following a request', () => {
    const requestIdOf = (lineup: StationLineup, externalId: string) =>
        lineup.all().find(item => item.kind === 'track' && item.track.externalId === externalId)!.id;

    it('leaves a production planted behind the request where it is, and fills around it', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertRequested(track('r'), 'req-1');
        lineup.insertGroup('episode-1', [{ segmentId: 'beat' }], 4, 'production');
        expect(idsOf(lineup.all())).toEqual(['a', 'r', 'b', 'c', 'segment:beat']);

        const dropped = lineup.followRequest('req-1', [track('x'), track('y'), track('z')]);

        expect(idsOf(lineup.all())).toEqual(['a', 'r', 'x', 'y', 'segment:beat', 'z']);
        expect(idsOf(dropped!)).toEqual(['b', 'c']);
    });

    it('replaces what was planned behind the request, and stamps the run with it', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertRequested(track('r'), 'req-1');
        lineup.insertSegment('talk', lineup.size());

        const dropped = lineup.followRequest('req-1', [track('x'), track('y')]);

        expect(idsOf(lineup.all())).toEqual(['a', 'r', 'x', 'y']);
        expect(idsOf(dropped!)).toEqual(['b', 'c', 'segment:talk']);
        expect(lineup.all().slice(2)).toEqual([
            expect.objectContaining({ state: 'planned', followsRequestId: 'req-1' }),
            expect.objectContaining({ state: 'planned', followsRequestId: 'req-1' }),
        ]);
    });

    it('keeps whatever behind the request the player already holds', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertRequested(track('r'), 'req-1');
        hand(lineup, 3);

        lineup.followRequest('req-1', [track('x')]);

        expect(idsOf(lineup.all())).toEqual(['a', 'r', 'b', 'x']);
        expect(lineup.all()[2]?.state).toBe('handed');
    });

    it('leaves the order alone for a request that is not in it, or will not be heard', () => {
        const lineup = lineupWith(['a', 'b']);
        lineup.insertRequested(track('r'), 'req-1');
        lineup.remove(requestIdOf(lineup, 'r'));
        const before = idsOf(lineup.all());

        expect(lineup.followRequest('req-1', [track('x')])).toBeUndefined();
        expect(lineup.followRequest('req-unknown', [track('x')])).toBeUndefined();
        expect(idsOf(lineup.all())).toEqual(before);
    });

    it('leaves the order alone once a newer request sits behind it', () => {
        const lineup = lineupWith(['a', 'b', 'c', 'd']);
        lineup.insertRequested(track('r1'), 'req-1');
        lineup.insertRequested(track('r2'), 'req-2');
        const before = idsOf(lineup.all());

        expect(lineup.followRequest('req-1', [track('x')])).toBeUndefined();
        expect(idsOf(lineup.all())).toEqual(before);
    });

    it('makes a second request wait for the run to finish rather than splitting it', () => {
        const lineup = lineupWith(['a', 'b']);
        lineup.insertRequested(track('r1'), 'req-1');
        lineup.followRequest('req-1', [track('w'), track('x'), track('y'), track('z')]);

        expect(lineup.insertRequested(track('r2'), 'req-2').result).toMatchObject({ ok: false, reason: 'no-gap' });

        hand(lineup, 4);
        expect(lineup.insertRequested(track('r2'), 'req-2').result).toEqual({ ok: true });
        expect(idsOf(lineup.all())).toEqual(['a', 'r1', 'w', 'x', 'y', 'z', 'r2']);
    });

    it('keeps a mixed-in record out of the middle of a run', () => {
        const lineup = lineupWith(['a', 'b']);
        lineup.insertRequested(track('r'), 'req-1');
        lineup.followRequest('req-1', [track('x'), track('y'), track('z')]);

        lineup.interleave([{ afterItemId: requestIdOf(lineup, 'x'), track: track('m') }]);

        const ids = idsOf(lineup.all());
        expect(ids.slice(ids.indexOf('x'), ids.indexOf('z') + 1)).toEqual(['x', 'y', 'z']);
    });
});

// Measured on 2026-10-10: a break saying "coming up, No One Knows" was handed to the player when the
// record before it started, and while that record played a shuffle and a request's follow-on both
// dropped "No One Knows" from the planned tail. The break kept its place, as everything handed does,
// and aired its promise in front of a different record. The hand-over claim check had already passed.
describe('StationLineup and the record a held break announced', () => {
    /** a airing, the break after it handed, and the record it names still planned. */
    const announced = (): StationLineup => {
        const lineup = lineupWith(['a', 'b', 'c', 'd', 'e']);
        lineup.insertSegment('talk', 1);
        const [first] = hand(lineup, 2);
        lineup.markAiring(first!.id);
        return lineup;
    };

    it('keeps it in place through a shuffle, and shuffles everything behind it', () => {
        const lineup = announced();

        // Always swapping with the front: without the rule the tail b, c, d, e comes out c, d, e, b.
        const random = vi.spyOn(Math, 'random').mockReturnValue(0);
        try {
            expect(lineup.shuffleRemaining().result).toEqual({ ok: true });
        } finally {
            random.mockRestore();
        }

        const ids = idsOf(lineup.all());
        expect(ids.slice(0, 3)).toEqual(['a', 'segment:talk', 'b']);
        expect(ids.slice(3).sort()).toEqual(['c', 'd', 'e']);
    });

    it('keeps it in place through a replan, and replaces everything behind it', () => {
        const lineup = announced();

        const dropped = lineup.replacePlanned([track('x'), track('y')]);

        expect(idsOf(lineup.all())).toEqual(['a', 'segment:talk', 'b', 'x', 'y']);
        expect(idsOf(dropped)).toEqual(['c', 'd', 'e']);
    });

    it('keeps it while the break is airing, too', () => {
        const lineup = announced();
        lineup.markPlayed(lineup.all()[0]!.id);
        lineup.markAiring(lineup.all()[1]!.id);

        lineup.replacePlanned([track('x')]);

        expect(idsOf(lineup.all())).toEqual(['a', 'segment:talk', 'b', 'x']);
    });

    it("stays in front of a request placed behind it, and of that request's follow-on", () => {
        const lineup = announced();
        lineup.insertRequested(track('r'), 'req-1');
        expect(idsOf(lineup.all()).slice(0, 4)).toEqual(['a', 'segment:talk', 'b', 'r']);

        lineup.followRequest('req-1', [track('x')]);

        expect(idsOf(lineup.all())).toEqual(['a', 'segment:talk', 'b', 'r', 'x']);
    });

    it('promises nothing for a break that is only planned, which the hand-over check still answers for', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertSegment('talk', 1);
        const [first] = hand(lineup, 1);
        lineup.markAiring(first!.id);

        lineup.replacePlanned([track('x'), track('y')]);

        expect(idsOf(lineup.all())).toEqual(['a', 'x', 'y']);
    });

    it('promises nothing for a talk-over cue, which reaches the player with its record and not before it', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertSegment('link', 1, { atMs: 5_000 });
        const [first, cue] = hand(lineup, 2);
        lineup.markAiring(first!.id);
        expect(cue?.kind).toBe('segment');

        lineup.replacePlanned([track('x'), track('y')]);

        expect(idsOf(lineup.all())).toEqual(['a', 'segment:link', 'x', 'y']);
    });

    // What a changeover asks of the break on air, since it replaces the order rather than editing it.
    describe('promisedBy', () => {
        it('names the record a held break announced', () => {
            const lineup = announced();

            expect(idsOf([lineup.promisedBy(lineup.all()[1]!.id)!])).toEqual(['b']);
        });

        it('still names it while the break airs and the record is already handed', () => {
            const lineup = announced();
            lineup.markPlayed(lineup.all()[0]!.id);
            lineup.markAiring(lineup.all()[1]!.id);
            hand(lineup, 1);
            expect(lineup.all()[2]!.state).toBe('handed');

            expect(idsOf([lineup.promisedBy(lineup.all()[1]!.id)!])).toEqual(['b']);
        });

        it('names nothing once the record is on air, because the promise has been kept', () => {
            const lineup = announced();
            lineup.markPlayed(lineup.all()[0]!.id);
            lineup.markPlayed(lineup.all()[1]!.id);
            hand(lineup, 1);
            lineup.markAiring(lineup.all()[2]!.id);

            expect(lineup.promisedBy(lineup.all()[1]!.id)).toBeUndefined();
        });

        it('names nothing for a record, a planned break, a talk-over cue or an id the order does not hold', () => {
            const lineup = announced();
            expect(lineup.promisedBy(lineup.all()[0]!.id)).toBeUndefined();
            expect(lineup.promisedBy('nowhere')).toBeUndefined();

            const planned = lineupWith(['a', 'b']);
            planned.insertSegment('talk', 1);
            expect(planned.promisedBy(planned.all()[1]!.id)).toBeUndefined();

            const cued = lineupWith(['a', 'b', 'c']);
            cued.insertSegment('link', 1, { atMs: 5_000 });
            hand(cued, 2);
            expect(cued.promisedBy(cued.all()[1]!.id)).toBeUndefined();
        });

        it('names nothing when there is no record after the break', () => {
            const lineup = lineupWith(['a']);
            lineup.insertSegment('talk', 1);
            hand(lineup, 2);

            expect(lineup.promisedBy(lineup.all()[1]!.id)).toBeUndefined();
        });
    });
});

describe('StationLineup dedications', () => {
    it('puts a dedication directly in front of the record it goes with', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        hand(lineup, 1);

        lineup.insertRequested(track('r'), 'req-1', { segmentId: 'ded', segmentKind: 'dedication' });

        expect(idsOf(lineup.all())).toEqual(['a', 'b', 'segment:ded', 'r', 'c']);
        expect(lineup.all()[2]).toMatchObject({ kind: 'segment', state: 'planned', segmentKind: 'dedication' });
    });

    it('puts neither in when there is no quiet place', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertSegment('one', 1, undefined, 'news');
        lineup.insertSegment('two', 3, undefined, 'news');
        lineup.insertSegment('three', 5, undefined, 'news');

        expect(lineup.insertRequested(track('r'), 'req-1', { segmentId: 'ded', segmentKind: 'dedication' }).result.ok).toBe(false);
        expect(idsOf(lineup.all())).not.toContain('segment:ded');
    });
});

// A dedication is a listener's words about ONE record. On 10 October one aired eight minutes after
// its record, in front of a different one: the operator played the request early from a second copy
// of the record and removed the request's own line, the dedication stayed in the order, and the
// planner wrote it again about whatever followed. It airs directly in front of its record or not at all.
describe('StationLineup keeping a dedication with its record', () => {
    const lineWith = (lineup: StationLineup, externalId: string): StationLineupItem =>
        lineup.all().find(item => item.kind === 'track' && item.track.externalId === externalId)!;
    const dedicationOf = (lineup: StationLineup): StationLineupItem =>
        lineup.all().find(item => item.kind === 'segment' && item.segmentId === 'ded')!;

    /** a handed over, then [dedication, r] in the first quiet gap behind it. */
    const dedicated = (): StationLineup => {
        const lineup = lineupWith(['a', 'b', 'c']);
        hand(lineup, 1);
        lineup.insertRequested(track('r'), 'req-1', { segmentId: 'ded', segmentKind: 'dedication' });
        return lineup;
    };

    it('names the line it was said for', () => {
        const lineup = dedicated();

        expect(dedicationOf(lineup)).toMatchObject({ dedicates: lineWith(lineup, 'r').id });
    });

    it('drops nothing while the pair is together', () => {
        const lineup = dedicated();

        expect(lineup.dropSeparatedDedications()).toEqual([]);
        expect(dedicationOf(lineup).state).toBe('planned');
    });

    it('drops the dedication when its record is removed, even with another copy of the record playing first', () => {
        // The live sequence: a second copy of the requested record put in at the head, then the
        // request's own line removed. The copy is the same record, and still not the one the words
        // were said in front of.
        const lineup = dedicated();
        lineup.insertTrack(track('r'), lineup.committedThrough());
        const requested = lineup.all().find(item => item.kind === 'track' && item.requestId === 'req-1')!;
        expect(lineup.remove(requested.id)).toEqual({ ok: true });
        expect(idsOf(lineup.all())).toEqual(['a', 'r', 'b', 'segment:ded', 'c']);

        const dropped = lineup.dropSeparatedDedications();

        expect(dropped.map(item => item.id)).toEqual([dedicationOf(lineup).id]);
        expect(dedicationOf(lineup).state).toBe('removed');
        // Removed rather than skipped, so it does not freeze the order in front of it as head.
        expect(lineup.committedThrough()).toBe(1);
        // And nothing still to come is a dedication.
        expect(lineup.upcoming().some(item => item.kind === 'segment' && item.segmentKind === 'dedication')).toBe(false);
    });

    it('drops the dedication when its record turns out to have no audio', () => {
        const lineup = dedicated();
        lineup.markUnavailable(lineWith(lineup, 'r').id);

        expect(lineup.dropSeparatedDedications()).toHaveLength(1);
        expect(dedicationOf(lineup).state).toBe('removed');
    });

    it('drops the dedication when its record is vetoed', () => {
        const lineup = dedicated();
        lineup.veto([lineWith(lineup, 'r').id]);

        expect(lineup.dropSeparatedDedications()).toHaveLength(1);
    });

    it('never drops a dedication the player already holds', () => {
        // It cannot be taken back from here, and its record is behind it in the player's own queue.
        const lineup = dedicated();
        hand(lineup, 2);
        lineup.markUnavailable(lineWith(lineup, 'r').id);

        expect(lineup.dropSeparatedDedications()).toEqual([]);
        expect(dedicationOf(lineup).state).toBe('handed');
    });

    it('puts a record aimed between the two in front of the dedication', () => {
        const lineup = dedicated();

        expect(lineup.insertTrack(track('x'), 3)).toEqual({ ok: true });

        expect(idsOf(lineup.all())).toEqual(['a', 'b', 'x', 'segment:ded', 'r', 'c']);
        expect(lineup.dropSeparatedDedications()).toEqual([]);
    });

    it('puts a record aimed between the two behind the record once the player holds the dedication', () => {
        // The words are the next thing the player airs, so nothing can go in front of them any more.
        const lineup = dedicated();
        hand(lineup, 2);

        expect(lineup.insertTrack(track('x'), lineup.committedThrough())).toEqual({ ok: true });

        expect(idsOf(lineup.all())).toEqual(['a', 'b', 'segment:ded', 'r', 'x', 'c']);
    });

    it('puts a break aimed between the two in front of the dedication', () => {
        const lineup = dedicated();

        expect(lineup.insertSegment('break', 3)).toEqual({ ok: true });

        expect(idsOf(lineup.all())).toEqual(['a', 'b', 'segment:break', 'segment:ded', 'r', 'c']);
    });

    it('moves the dedication with its record', () => {
        const lineup = dedicated();

        expect(lineup.move(lineWith(lineup, 'r').id, 3)).toEqual({ ok: true });

        expect(idsOf(lineup.all())).toEqual(['a', 'b', 'c', 'segment:ded', 'r']);
    });

    it('moves the record with its dedication', () => {
        const lineup = dedicated();

        expect(lineup.move(dedicationOf(lineup).id, 1)).toEqual({ ok: true });

        expect(idsOf(lineup.all())).toEqual(['a', 'segment:ded', 'r', 'b', 'c']);
    });

    it('moves nothing when the move is refused', () => {
        const lineup = dedicated();
        hand(lineup, 1);

        expect(lineup.move(lineWith(lineup, 'r').id, 0)).toMatchObject({ ok: false, reason: 'already-aired' });

        expect(idsOf(lineup.all())).toEqual(['a', 'b', 'segment:ded', 'r', 'c']);
    });

    it('judges an order saved before dedications named their record by the request behind them', () => {
        const planned = (id: string, externalId: string, requestId?: string): StationLineupItem => ({
            id,
            kind: 'track',
            state: 'planned',
            track: track(externalId),
            ...(requestId === undefined ? {} : { requestId }),
        });
        const words = (id: string): StationLineupItem => ({
            id,
            kind: 'segment',
            state: 'planned',
            segmentId: id,
            segmentKind: 'dedication',
            pinned: true,
        });
        const lineup = new StationLineup(binding(), [words('kept'), planned('r', 'r', 'req-1'), words('lost'), planned('c', 'c')]);

        expect(lineup.dropSeparatedDedications().map(item => item.id)).toEqual(['lost']);
    });
});

describe('StationLineup.withdrawBreaks', () => {
    it('splices out every break the station planted for itself, and leaves the records', () => {
        const lineup = lineupWith(['a', 'b', 'c', 'd']);
        lineup.insertSegment('link', 1, undefined, 'talkbreak');
        lineup.insertSegment('news', 3, undefined, 'news');

        const withdrawn = lineup.withdrawBreaks();

        expect(withdrawn.map(item => (item.kind === 'segment' ? item.segmentId : item.id))).toEqual(['link', 'news']);
        // Spliced rather than marked, so the planner sees a clean tail when talking resumes.
        expect(idsOf(lineup.all())).toEqual(['a', 'b', 'c', 'd']);
    });

    it('leaves a break somebody asked for, a dedication, a programme and anything already handed over', () => {
        const lineup = lineupWith(['a', 'b', 'c', 'd', 'e']);
        lineup.insertSegment('first', 1, undefined, 'talkbreak');
        hand(lineup, 2);
        lineup.insertSegment('asked', 3, undefined, 'news', true);
        lineup.insertSegments([{ segmentId: 'episode', atIndex: 4, segmentKind: 'syndicated', durationMs: 3_600_000 }]);
        lineup.insertRequested(track('r'), 'req-1', { segmentId: 'ded', segmentKind: 'dedication' });

        expect(lineup.withdrawBreaks()).toEqual([]);
        expect(lineup.all().filter(item => item.kind === 'segment')).toHaveLength(4);
    });

    it('answers nothing and changes nothing on an order with no breaks in it', () => {
        const lineup = lineupWith(['a', 'b']);

        expect(lineup.withdrawBreaks()).toEqual([]);
        expect(idsOf(lineup.all())).toEqual(['a', 'b']);
    });
});

describe('StationLineup clearing what is still to come', () => {
    it('takes out every planned record and break, and leaves what is on air and what the player holds', () => {
        const lineup = lineupWith(['a', 'b', 'c', 'd']);
        lineup.insertSegment('talk', 3, undefined, 'talkbreak');
        const [first] = hand(lineup, 2);
        lineup.markAiring(first!.id);

        const { result, dropped } = lineup.clearUpcoming();

        expect(result).toEqual({ ok: true });
        expect(idsOf(lineup.all())).toEqual(['a', 'b']);
        expect(statesOf(lineup)).toEqual(['airing', 'handed']);
        expect(idsOf(dropped)).toEqual(['c', 'segment:talk', 'd']);
    });

    // Spliced, not marked: a `removed` mark along an emptied tail would keep the planner quiet over
    // the refill for an interval nobody asked for.
    it('splices the breaks rather than leaving removed marks behind', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertSegment('talk', 1, undefined, 'talkbreak');
        hand(lineup, 1);

        lineup.clearUpcoming();

        expect(lineup.all().some(item => item.state === 'removed')).toBe(false);
        expect(idsOf(lineup.all())).toEqual(['a']);
    });

    it("keeps a listener's request and its dedication, and clears the records chosen to follow it", () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        hand(lineup, 1);
        lineup.insertRequested(track('r'), 'req-1', { segmentId: 'ded', segmentKind: 'dedication' });
        lineup.followRequest('req-1', [track('f1')]);

        lineup.clearUpcoming();

        expect(idsOf(lineup.all())).toEqual(['a', 'segment:ded', 'r']);
    });

    it('keeps a production whole', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        hand(lineup, 1);
        lineup.insertGroup('prod-1', [{ segmentId: 's1' }, { segmentId: 's2' }], 2);

        lineup.clearUpcoming();

        expect(idsOf(lineup.all())).toEqual(['a', 'segment:s1', 'segment:s2']);
    });

    it('clears a record the operator added by hand, which a replan would have kept', () => {
        const lineup = lineupWith(['a', 'b']);
        hand(lineup, 1);
        lineup.insertTrack(track('mine'), 1);

        lineup.clearUpcoming();

        expect(idsOf(lineup.all())).toEqual(['a']);
    });

    // A changeover, a welcome or breaking news is asked for once behind a cooldown, so one cleared
    // here would never be asked for again.
    it('keeps a break somebody asked for', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        hand(lineup, 1);
        lineup.insertSegment('changeover', 2, undefined, 'changeover', true);

        lineup.clearUpcoming();

        expect(idsOf(lineup.all())).toEqual(['a', 'segment:changeover']);
    });

    it('names what it would clear without clearing it', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        hand(lineup, 1);

        expect(idsOf(lineup.clearable())).toEqual(['b', 'c']);
        expect(idsOf(lineup.all())).toEqual(['a', 'b', 'c']);
    });

    it('keeps the record a break in the player hands has announced', () => {
        const lineup = lineupWith(['a', 'b', 'c']);
        lineup.insertSegment('talk', 1);
        const [first] = hand(lineup, 2);
        lineup.markAiring(first!.id);

        const { dropped } = lineup.clearUpcoming();

        expect(idsOf(lineup.all())).toEqual(['a', 'segment:talk', 'b']);
        expect(idsOf(dropped)).toEqual(['c']);
    });

    it('refuses, and changes nothing, when there is nothing it could clear', () => {
        const lineup = lineupWith(['a', 'b']);
        hand(lineup, 2);
        const before = idsOf(lineup.all());

        expect(lineup.clearUpcoming()).toEqual({ result: { ok: false, reason: 'empty', message: expect.any(String) }, dropped: [] });
        expect(idsOf(lineup.all())).toEqual(before);
    });
});
