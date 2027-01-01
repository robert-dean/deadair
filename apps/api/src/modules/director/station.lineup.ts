import type { EnergyThird } from '#modules/analysis/energy.rank.js';
import type { MixFlow } from '#modules/schedule/types/mix.types.js';
import type { LyricMood } from '#modules/lyrics/lyric.moods.js';
import { randomUUID } from 'node:crypto';
import type { AiringResult, LiveOrder } from '#modules/playout/live.order.js';
import type { RundownTrack } from '#modules/playout/rundown.js';
import { artistKey, creditKey, songKey } from './rotation.keys.js';
import { spaceArtists } from './rotation.rules.js';
import { MEASUREMENT_FIELDS, type TrackMeasurement } from './track.measurement.js';
import type { WriterOrder } from './writer.order.js';

/**
 * The station's live running order: every item it means to air, in order, each
 * carrying its own state.
 *
 * **One per station, and it is not a library.** That is the whole difference between this and {@link
 * Lineup}, which it takes over from. A lineup was asked to be a reusable named list AND the broadcast
 * in progress, and every mechanism that reconciled the two — the cursor, the revision, compaction — was
 * a bug rather than a feature. Prepared material is a PLAYLIST: a provider's, a model's output,
 * eventually `deadair.playlists`. This is built from one when the station goes on air, and it is
 * consumed. See `docs/internals/director.md` § "Who owns the running order".
 *
 * ## The position is derived, not counted
 *
 * There is no cursor. "What is next" is the first item still {@link planned}, and
 * "what has been heard" is the last one {@link played}. That is not a tidier
 * spelling of the same thing: an integer position can disagree with what actually
 * aired, and every version of that disagreement is one of the four bugs the
 * decision doc lists. A state on the item cannot, because the same fact that moves
 * it is the one the player reported.
 *
 * Implements {@link LiveOrder}, which is the narrow half of this the transport is
 * allowed to touch: it may move an item between states, because it is the thing that
 * hands items over and reads the player back, and it may not reorder, append or
 * remove, because that is programming and programming is the director's.
 *
 * ## Pure memory, and no store
 *
 * Unlike {@link Lineup} this persists nothing and its edits are synchronous. The
 * owner holds it, and the record is written from {@link toSnapshot} on a throttle
 * — memory is the authority and the database is the record, because a station
 * should not need Postgres up to advance a track. Callers therefore cannot forget
 * to await an edit, and a test needs no store at all.
 */

/** What kind of programming this broadcast is. Mirrors `station_lineup.mode`. */
export type StationLineupMode = 'rotation' | 'setlist' | 'feature';

/**
 * What the station does when the order runs out. Mirrors `station_lineup.on_end`.
 *
 * Three arms rather than the five `lineups.on_end` had. `resume` and `rotation`
 * both named another STORED lineup to hand the station back to, and there is no
 * longer one to name. `repeat` survives because under one live order it is
 * {@link resetPlayed} rather than a library workflow: a setlist played across a
 * month is a real thing to want.
 */
export type StationLineupOnEnd = 'extend' | 'repeat' | 'stop';

/**
 * Where one item has got to.
 *
 * The states the rundown used to express as "which array is it in", moved onto the
 * item itself. Three things that buys, none of them cosmetic: the
 * promised-versus-heard distinction becomes a fact about an item rather than a
 * fact about a data structure, a skipped segment becomes something the console can
 * draw instead of a log line, and the ids survive a restart so the app can
 * recognise what the player is airing rather than standing its clock down.
 *
 * There is deliberately no `dropped`. An item handed over and then retracted was
 * never heard, so it goes back to {@link planned} to be offered again; a terminal
 * state for it is precisely how programming an operator planned and paid for gets
 * lost silently. See {@link reclaim}.
 *
 * `skipped` and `removed` are both "this will not be heard", and they are two arms
 * rather than one because they are opposite facts about the station. `skipped` is
 * the station reaching an item and passing over it: a segment with no audio, a push
 * the player never took. `removed` is an operator cutting one before its turn came.
 * Merging them costs three things — a console that can only describe a removal as one
 * of the ways an item goes wrong, a {@link committedThrough} reduced to guessing which
 * is which from adjacency, and an activity feed that reports an operator's edit as a
 * fault on the page whose whole job is naming why the station is silent.
 *
 * `unavailable` is the third of them, and it earns its place on the same argument: the
 * station could not obtain the AUDIO for a record. It is the only one of the three an
 * operator can do anything about, because it names a copy rather than a decision — the
 * provider answered 502 four times, or every binding is benched — and folding it into
 * `skipped` leaves the one actionable case indistinguishable from a break that was not
 * ready in time. It is otherwise `skipped` in every respect that matters to position:
 * terminal, past, and no reason to hold the broadcast up.
 *
 * The local-audio arms the decision doc sketches (`resolved`, `warming`, `ready`)
 * are not here because nothing warms audio yet. When they land they are new arms on
 * this union rather than new fields, which is the point of one list of stateful
 * items.
 */
export type StationLineupItemState = 'planned' | 'handed' | 'airing' | 'played' | 'skipped' | 'unavailable' | 'removed';

/**
 * What is common to every item.
 *
 * `id` is minted here and is durable: it is written to the row, it rides through
 * Liquidsoap on the annotation, and it comes back on the player's own reading. One
 * id for one play, which is what lets a restarted app name what is on air.
 */
interface StationLineupLine {
    id: string;
    kind: StationLineupItemKind;
    state: StationLineupItemState;
    /**
     * Somebody put this here, so a replan or a shuffle leaves it where it is. See {@link isPinned}.
     *
     * On the item by {@link StationLineupTrackItem.mixedIn}'s rule: set when the item is created and
     * never updated. Absent on everything the station chose for itself, which a replan is free to
     * throw away because the operator asked it to choose again.
     */
    pinned?: true;
}

/** A record. */
export interface StationLineupTrackItem extends StationLineupLine {
    kind: 'track';
    track: RundownTrack;
    /**
     * The station chose this record to sound like the playlist around it, rather than the playlist
     * naming it. See {@link StationLineup.interleave}.
     *
     * Safe to keep on the item by the rule {@link StationLineupSegmentItem.segmentKind} states: it is
     * set when the item is created and never updated anywhere, so there is no later value for it to
     * disagree with. It is on the item rather than anywhere durable because it is a fact about this
     * running order, and a running order is consumed.
     *
     * Absent on everything else, which is every record there was before this existed.
     */
    mixedIn?: boolean;
    /**
     * A listener asked for this record, and this is their request's id. See
     * {@link StationLineup.insertRequested}.
     *
     * On the item by {@link mixedIn}'s rule: set when the item is created and never updated. It is
     * how the requests module recognises its record on the aired edge, and nothing in the order
     * decides anything by it except where the next request may go.
     */
    requestId?: string;
    /**
     * The station chose this record to follow a listener's request, and this is that request's id.
     * See {@link StationLineup.followRequest}.
     *
     * On the item by {@link mixedIn}'s rule. A run of these is never split: no request and no
     * mixed-in record goes in between two of them, which is what makes a second request wait for the
     * first one's run to play out rather than cutting it short.
     */
    followsRequestId?: string;
    /**
     * This record is one the broadcast OPENED with: the records its source named when it went on air,
     * rather than a refill, a request, a mix-in or an operator's edit. See {@link StationLineup.replaceFrom}.
     *
     * On the item by {@link mixedIn}'s rule. What reads it is the aired edge, for a slot that resumes
     * its playlist: only a record the playlist named moves the slot's place in it, and a record a
     * generator topped the show up with is not on the playlist however much it sounds like it. A
     * replay under `on_end: 'repeat'` keeps it, since it is the same item played again.
     */
    opening?: true;
}

/**
 * A record to go into the order after a named line, rather than at a position.
 *
 * Named rather than numbered because it is computed by a job while the order keeps moving: a
 * position counted when the job read the order means nothing by the time the director applies it,
 * while the line it was chosen to sound like is still the line.
 */
export interface Interleaved {
    /** The planned record this one was chosen to sound like. It lands after it, or just past it. */
    afterItemId: string;
    track: RundownTrack;
}

/**
 * How many records past its anchor an interleaved record may land, looking for a quiet gap.
 *
 * Two, because the reason it exists is that a break sits in the gap after the anchor, and breaks are
 * a quarter of an hour apart: the gap one record on is almost always free. Further than that and the
 * record no longer follows what it was chosen to sound like, which is the whole of what it was for.
 */
const MAX_INTERLEAVE_DRIFT = 2;

/**
 * The kinds of segment a listener's request may take the place of: the station's own talk breaks and
 * its idents, sung or spoken.
 *
 * A break is disposable by design (it is retired whenever it cannot be produced in time) and a
 * record somebody asked for is not, so when the only way to air a request a record sooner is to drop
 * one of these, the request wins. Everything else holds its place: a bulletin and a changeover are
 * due when they are due, a welcome is for somebody who has just arrived, a story belongs to a run of
 * them, and a dedication is a listener's own words. Absent is read as the station's own break, as
 * {@link StationLineupSegmentItem.segmentKind} says.
 */
const GIVES_WAY_TO_A_REQUEST: ReadonlySet<string> = new Set(['talkbreak', 'ident', 'jingle']);

/**
 * Something the station says rather than plays: an ident, a stinger, a talk break.
 *
 * **It holds the segment's id and nothing else about it.** `deadair.segments` is
 * the single truth for the label, the state and the audio, and a copy in here would
 * be a stale answer inside a document rewritten on a throttle — so a segment
 * re-recorded after being planted would air under whatever it used to be.
 */
export interface StationLineupSegmentItem extends StationLineupLine {
    kind: 'segment';
    segmentId: string;
    /**
     * What sort of segment it is — the same string as `segments.kind`.
     *
     * **The one field of a segment it is safe to keep a copy of here**, and the exception needs
     * saying because the paragraph above forbids exactly this. `label`, `state` and the audio are
     * all things a segment acquires and changes after it is planted, so a copy of one goes stale
     * inside a document written on a throttle. `segments.kind` is set when the row is created and
     * is never updated anywhere — a talk break is never re-recorded as an ident — so there is no
     * later value for this to disagree with.
     *
     * It is here because break spacing is PER KIND: a bulletin at nine says nothing about when the
     * DJ should next name the station, and the walk that decides both has to tell them apart on
     * every commit pass. Reading it back out of the database instead would put a query on every
     * track boundary, against a planting pass whose ordinary cost is no query at all.
     *
     * Absent for an item planted before the station kept track, which reads as the station's own
     * break — which is what every segment in an order written before this existed actually is.
     */
    segmentKind?: string;
    /**
     * Play this OVER the record that follows it, rather than between two records.
     *
     * Absent is the ordinary case: the segment is an item of the running order in
     * its own right and the listener hears it in the gap. Present makes it a cue
     * instead — it never becomes something the player is handed, and the station
     * ducks the bed under it `atMs` into the next record, which is what a DJ talking
     * over an intro actually is. Liquidsoap does the measuring; nothing here
     * schedules against a clock.
     *
     * `endOf` turns it round: the cue rides the record BEFORE it, `atMs` into that
     * one, which is a link said over the end of a record (`talk.out.ts`). Set only at
     * hand-over, by {@link StationLineup.handOverTalkingOut}.
     */
    over?: { atMs: number; endOf?: true };
    /**
     * The block this belongs to, when it is one beat of something bigger.
     *
     * A production is several segments that only mean anything together: beat 4 missing is not a
     * shorter programme, it is a programme with a hole in the middle. So the beats carry a shared id
     * and the two operations that could break them up read it — {@link StationLineup.insertGroup}
     * puts them in all at once, and {@link StationLineup.remove} takes the whole block out rather
     * than leaving the rest to air around the gap.
     *
     * Absent for every ordinary break and ident, which is almost every segment: they stand alone by
     * design, and that is exactly what makes them disposable when one cannot be produced in time.
     */
    groupId?: string;
    /**
     * How long the segment runs, when that was known the moment it was planted.
     *
     * The SECOND field of a segment it is safe to keep a copy of here, and on exactly
     * {@link segmentKind}'s argument: it is set when the item is created and nothing ever changes it,
     * so there is no later value for it to disagree with. A break has none — its length is whatever
     * the words come out as, several passes later — and neither does an ident, whose few seconds
     * `lengthOf` rounds to nothing on purpose.
     *
     * It exists for the one segment long enough to matter: an episode of somebody else's programme,
     * which the publisher says runs an hour. Without it that hour projects as zero airtime, and every
     * band on the format clock behind it is planted an hour early or, past `BAND_LATENESS_MS`, not at
     * all. See `lengthOf` in `air.clock.ts`.
     */
    durationMs?: number;
    /**
     * The line this dedication was said for: the id of the request's own record, directly behind it.
     *
     * Only ever on a `dedication`, set by {@link StationLineup.insertRequested} and never updated, on
     * {@link segmentKind}'s rule. It is what makes the pair one thing: a dedication is a listener's
     * words about ONE record, so anything that would put something else after them drops the words
     * instead ({@link StationLineup.dropSeparatedDedications}). Absent on an order saved before it
     * existed, where the request record directly behind the dedication is taken to be its own.
     */
    dedicates?: string;
    /**
     * When this break is a HARD marker landing on its time: the instant, as epoch milliseconds, it airs
     * at. The record in front of it is cut to end there, decided at that record's hand-over against what
     * is actually on air (`playout/end.by.ts`), and the projection puts this item at exactly that time
     * (`air.clock.ts`). Set when the item is planted and never updated, on {@link segmentKind}'s rule.
     *
     * Absent on every other break, a soft marker's included, which is every break there was before this.
     */
    hardAt?: number;
    /**
     * When this item is a FILL: the instant, as epoch milliseconds, it has to end at. A fill is a
     * recording (a `bed`) planted in front of a hard marker the order reaches early, and it plays from its
     * start until exactly that instant, which is the marker's time: cut at hand-over against what is
     * actually on air (`playout/end.by.ts`), however little of it that leaves. The projection gives it
     * exactly the length it fills (`air.clock.ts`). Set when planted and never updated.
     */
    fillTo?: number;
}

export type StationLineupItem = StationLineupTrackItem | StationLineupSegmentItem;

/** One segment, and where it goes. `segmentKind` is what the spacing walk counts it against. */
export interface SegmentPlacement {
    segmentId: string;
    atIndex: number;
    segmentKind?: string;
    over?: { atMs: number };
    /** The block this is one beat of. See {@link StationLineupSegmentItem.groupId}. */
    groupId?: string;
    /** How long it runs, when known at planting. See {@link StationLineupSegmentItem.durationMs}. */
    durationMs?: number;
    /** Somebody asked for this one. See {@link StationLineupLine.pinned}. */
    pinned?: true;
    /** A hard marker's time. See {@link StationLineupSegmentItem.hardAt}. */
    hardAt?: number;
    /** The instant a fill ends at. See {@link StationLineupSegmentItem.fillTo}. */
    fillTo?: number;
}

/**
 * One member of a block, and how long it runs.
 *
 * Ids alone would do for putting the block IN, since the whole of it goes at one index, but not for
 * saying how much of the hour it takes once it is there, which is what {@link SegmentPlacement}
 * carries `durationMs` for and what a block needs just as much: a joined programme is the longest
 * single item the station ever plants.
 */
export interface GroupMember {
    segmentId: string;
    /** How long it runs, when known at planting. See {@link StationLineupSegmentItem.durationMs}. */
    durationMs?: number;
}

export type StationLineupItemKind = 'track' | 'segment';

/** Per-broadcast overrides of the station's defaults. Absent fields fall through. */
export interface StationLineupRules {
    /** Days a song is suppressed after airing. `0` disables the window. */
    repeatWindowDays?: number;
    /** Minutes an artist is suppressed after airing. `0` disables the cooldown. */
    artistCooldownMinutes?: number;
    /** Most tracks by one artist in a generated batch. `0` disables the cap. */
    maxPerArtist?: number;
    /**
     * Which writer this broadcast asks first for its breaks. Absent is the station's own
     * `llm.breakWriterOrder`, read by `WriteBreakJob` per break; see `writer.order.ts`. A show rule
     * rather than a persona's for `chartPositions`' reason: one host presents a model-written show
     * one night and a show in their own phrasings the next.
     */
    writerOrder?: WriterOrder;
    /** Whether the station may put its own segments into this order. */
    breaks?: boolean;
    /** Whether the station greets somebody who tunes in to an empty room during this broadcast. */
    welcome?: boolean;
    /** Whether somebody phones in during this broadcast. Off unless the operator asked for it. */
    callins?: boolean;
    /** Minutes of airtime between one call and the next. `0` is `callins: false`. */
    callinEveryMinutes?: number;
    /** Minutes of airtime between one break and the next of the same kind. `0` is `breaks: false`. */
    breakEveryMinutes?: number;
    /**
     * Whether records that sound like this broadcast's own are mixed in among them.
     *
     * Off unless somebody asked, and ignored for a `setlist` and a `feature` whatever it says: the
     * mode's baseline is what turns it off there, as it does breaks.
     */
    mixInSimilar?: boolean;
    /**
     * Whether the host says where a chart placed each record it named.
     *
     * Absent is yes, and there is no station setting behind it: a position is only ever said about
     * a record a chart named, so a station that never airs a chart never hears one either way, and
     * a countdown that never says where a record placed is the odd case rather than the default.
     * Read by `WriteBreakJob`, which leaves `BreakTrack.chart` off when this is `false`. A show
     * rule rather than a persona's, because one host presents a countdown one night and an
     * ordinary rotation the next.
     */
    chartPositions?: boolean;
    /**
     * Whether the host may mention an artist's next show near the station.
     *
     * Absent is no: a date is a request to somebody else's service per artist, spent only on a show
     * that asked. A show rule for `chartPositions`' reason. Read by `WriteBreakJob`.
     */
    concerts?: boolean;
    /**
     * Whether the breaks the station writes for this broadcast air over a music bed.
     *
     * Absent is YES, where the other show rules here are mostly no, because a bed is something an
     * operator already chose by putting one in the library and scoping it: a station with no beds
     * has nothing for this to switch on, and one that has them meant them to be heard. False keeps
     * this broadcast's breaks dry whatever the library holds. Read by `BreakPlanner`, when it plants.
     */
    beds?: boolean;
    /**
     * The festival this broadcast is built around, by its id in `deadair.festivals`.
     *
     * A show rule rather than a column of its own, because it is read where the other rules are (the set
     * chain and `WriteBreakJob`) and travels with them through `reprogramme`. The id rather than the
     * festival itself, so an operator's correction to the bill or the dates reaches the show on air at
     * its next refill and its next break. A festival removed since reads as none.
     */
    festivalId?: string;
    /**
     * The artist lists the show plays from, by id: its acts, beside any its brief names.
     *
     * A show rule for `festivalId`'s reasons, and the ids for the same one: a change to a list reaches the
     * show on air at its next refill. A list removed since is left out. Never empty: none is absent.
     */
    artistListIds?: string[];
    /**
     * The show's mix flow: nodes and wires that every record the station proposes is followed down
     * before it may air, holding it at a block or at a limit it would take past its amount, and adding
     * records its `require` nodes say are due.
     *
     * A show rule for `festivalId`'s reason: it is read where the choice is made and travels through
     * `reprogramme`. Requests and their follow-ons are never judged by it and never counted. Absent, or a
     * flow with no nodes, is no flow: the show chooses exactly as it would without one.
     */
    mixFlow?: MixFlow;
    /**
     * The energy the show leans to, as stages in order across the slot it fills: `director/energy.stage.ts`.
     *
     * A show rule for `mixFlow`'s reason: it is read where the choice is made and travels through
     * `reprogramme`. A lean on which records are chosen, never a filter. Absent is no lean.
     */
    energyStages?: readonly EnergyThird[];
    /**
     * Whether one record may be blended into the next.
     *
     * Off for a `setlist` and a `feature` without anybody setting it, by the same
     * baseline that turns breaks off for them: an album's gaps are somebody's
     * decision and overlapping them overrules it. Set it here to have a
     * sequenced order blended anyway, or to keep a rotation's boundaries cold.
     */
    crossfade?: boolean;
    /**
     * Whether this is a REQUEST SHOW: each listener request placed in the order has what was planned
     * behind it replaced by records that sound like it. See `FollowRequestJob`.
     *
     * Off unless somebody asked, and there is no station setting behind it: it is a kind of show,
     * not a way the station always behaves.
     */
    requestShow?: boolean;
    /** How many records follow each request on a request show. See `followOnFor` for the default and the bounds. */
    requestFollowOn?: number;
    /**
     * Minutes one listener waits between requests during this broadcast, in place of
     * `requests.cooldownMinutes`. A party night wants it short. See `requestSettingsFor`.
     */
    requestCooldownMinutes?: number;
    /** How many requests may be open at once during this broadcast, in place of `requests.maxOpen`. */
    requestMaxOpen?: number;
}

/** Everything about the running order except the items: what the row says it is. */
export interface StationLineupBinding {
    /**
     * WHICH broadcast this is, as opposed to {@link name}, which is only what it is called.
     *
     * Minted when a running order is built and kept for as long as it airs, so everything written
     * while it runs — what aired, what the station said, why it went quiet — can be asked for by
     * the broadcast rather than by the clock. Absent here means "a new one", and the constructor
     * mints it; the repository passes the stored value back so a restart resumes the same broadcast
     * rather than starting a second one halfway through.
     *
     * It identifies a SPAN, not an object. Nothing looks a broadcast up and no row anywhere is a
     * running order that is not this one, so the rule that a lineup is consumed rather than kept is
     * untouched by having a name for it.
     */
    broadcastId?: string;
    /** What the operator is told is on. A label for this broadcast, not an identity. */
    name: string;
    /**
     * What the operator asked the station to play, in their own words.
     *
     * An instruction rather than a label, which is the whole difference from {@link name}: a
     * generator reads this and programmes against it, and nothing shows it to a listener. It rides
     * the running order rather than a refill's payload because `onEnd: 'extend'` keeps asking for
     * more, and a theme that lasted one batch would drift back to ordinary rotation within the hour.
     *
     * Absent is ordinary and means the station programmes itself as it always has.
     */
    brief?: string;
    /**
     * The PERIOD this broadcast plays, inclusive, as four-digit years.
     *
     * The brief's exact half. It rides the running order for the same reason {@link brief} does, and
     * it is a pair of numbers rather than words in the brief because a period is the one programming
     * constraint the DETERMINISTIC draw can honour: prose reaches a model and nothing else, so a
     * station asked for a decade in words plays any decade the moment no model is configured.
     *
     * Either end may stand alone. A record whose year the catalog does not know is ELIGIBLE for any
     * period — see `0007_director.sql` for why that is the opposite call to `clean-only` and
     * deliberately so.
     */
    eraFrom?: number;
    eraTo?: number;
    /**
     * The moods this broadcast leans into, as stages in order: ones the model has judged records by,
     * or absent for no lean. Rides the running order beside the period for the period's reason, and
     * like the period it is something the deterministic draw can honour on its own. See
     * `director/mood.lean.ts`.
     */
    moods?: readonly LyricMood[];
    /** The moods this broadcast steers away from, for the whole of it. A lean on the draw, never a filter. */
    avoidMoods?: readonly LyricMood[];
    /**
     * Who is HOSTING this broadcast, as distinct from who the station is when nobody said.
     *
     * It rides the running order for the same reason {@link brief} does: `onEnd: 'extend'` keeps
     * asking for more, so a host held in a refill's payload would last one batch and the show would
     * change presenter within the hour with nothing saying so.
     *
     * Absent is the ordinary state and means the station's own active persona. That is what keeps a
     * station nobody has thought about this on behaving exactly as it did.
     */
    personaId?: string;
    /**
     * WHICH slot of the station's day this broadcast belongs to.
     *
     * It rides the running order for the same reason {@link brief} and {@link personaId} do, and it
     * does one more job than either: it is how the schedule's tick knows whether the station is already
     * airing what it should be. Comparing the resolved slot's id against this is the whole of the
     * idempotence, which is why the fact lives HERE rather than beside the schedule — a "current slot"
     * held over there would be a second stateful owner of what airs, and `docs/internals/director.md` §
     * "Who owns the running order" exists to remove exactly that.
     *
     * **An operator's own `putOnAir` stamps it too**, with whichever slot is in force at that
     * moment, which is what makes a manual takeover hold until the NEXT slot begins rather than
     * being stomped by the tick a minute later. Leaving it absent to mean "a human did this" would
     * have needed a second rule and a timestamp beside it.
     *
     * Absent means genuinely no schedule, or none in force. Ordinary, and it is what every station
     * that has never opened the schedule page has.
     */
    slotId?: string;
    /**
     * WHO put this broadcast on: the clock, or a person.
     *
     * Not derivable from {@link slotId}, which is the whole reason it is stored. A broadcast
     * sustaining a GAP carries no slot and neither does one an operator started by hand during that
     * same gap, so against a clock that names no slot the two read identically — and the difference
     * is exactly what the desk has to say out loud. Absent is `operator`, because a running order
     * written before this existed was one somebody chose.
     */
    placedBy?: 'operator' | 'schedule';
    /**
     * The date the slot's occurrence this was placed for BEGAN on, as `YYYY-MM-DD`.
     *
     * {@link slotId} cannot tell one night of a slot from the next when a block runs straight through
     * midnight into its next run, and a guest host on the second night has to take over at its start.
     * The tick compares this as well as the id. Absent on anything placed before it existed, and on a
     * broadcast that belongs to no slot.
     */
    slotOccurrence?: string;
    /**
     * Who USUALLY presents this slot, set only while a guest host is sitting in for them, so the guest
     * can say whose show it is. Absent is the ordinary state.
     */
    regularPersonaId?: string;
    /**
     * Who presents BESIDE {@link personaId} on this broadcast, in order: the co-hosts the schedule put
     * on for tonight. Rides the order for {@link personaId}'s reason. Absent or empty is one voice.
     */
    coHostPersonaIds?: readonly string[];
    /**
     * Until when the schedule must leave this broadcast alone, as epoch milliseconds.
     *
     * `Infinity` is "until I release it". Absent is the ordinary state: no hold, and the next block
     * boundary changes the station over as it always did.
     *
     * Milliseconds rather than a `Date` because this rides a binding that is stored and sent, and
     * the JSON-safe rule covers both. The column is a `timestamptz`; the repository is where the two
     * meet.
     */
    holdUntil?: number;
    /**
     * When the slot this order's countdown was fitted to ends, as epoch milliseconds.
     *
     * Set by `putOnAir` only for a chart cut to a slot and played as a countdown, so the director can
     * ask the fit's question again of what is left: see `overdueCountdown` in `chart.airtime.ts`. A
     * countdown is fitted once, and the audience gate, a run of requests or breaks that ran long all
     * push number one past the changeover that then drops it. Absent on every other order.
     *
     * Milliseconds for {@link holdUntil}'s reason: the binding is stored and sent.
     */
    countdownEndsAt?: number;
    mode: StationLineupMode;
    onEnd: StationLineupOnEnd;
    /** Who built it: `import`, `chart`, or `director` for anything generated. */
    source: string;
    /** Where to pull MORE from. A binding rather than an identity: it can change mid-life. */
    sourcePluginId?: string;
    sourcePlaylistId?: string;
    /**
     * The published chart it was built from, qualified with the plugin that offered it.
     *
     * PROVENANCE rather than a binding, which is what makes it the odd one out among the three.
     * A chart is a fixed document read once at the top of the broadcast; there is nothing here to
     * pull more from, and a broadcast that outlives its chart is topped up by the generators like
     * any other. It is carried so the desk can say what this IS.
     */
    sourceChartId?: string;
    rules?: StationLineupRules;
}

/**
 * The running order as it is stored: one document per station.
 *
 * `broadcastId` is required here where it is optional on the binding, which is the difference
 * between asking for a running order and having one: a snapshot comes off a live {@link StationLineup},
 * which has already minted it.
 */
export interface StationLineupSnapshot extends StationLineupBinding {
    broadcastId: string;
    items: StationLineupItem[];
}

/** Why an edit was refused, for a console that has to tell someone standing at the desk. */
export type EditRefusal = 'not-found' | 'already-aired' | 'empty' | 'not-a-record' | 'no-gap' | 'not-rewritable' | 'not-clearable';

/** The outcome of an edit: it happened, or precisely why it did not. */
export type EditResult = { ok: true } | { ok: false; reason: EditRefusal; message: string };

/**
 * The outcome of a shuffle, which is the one edit that takes items OUT of the running order.
 *
 * Everything else answers with an {@link EditResult} alone because it leaves every row where it
 * was. A shuffle drops the breaks planted into the sequence it has just replaced, so the segment
 * rows behind them have to be retired by whoever asked for it.
 */
export interface ShuffleResult {
    readonly result: EditResult;
    readonly dropped: readonly StationLineupItem[];
}

/**
 * The outcome of a skip to one record: the items it passed over, and whether the player had any of them.
 *
 * `dropped` carries the passed-over items for the reason a shuffle's does: the segments among them
 * own `deadair.segments` rows describing a break that will now never air.
 */
export interface SkipToResult extends ShuffleResult {
    /**
     * Whether any passed-over item had already been handed over.
     *
     * The player's queue is first in, first out, so what it holds from in front of the target airs
     * before the target unless it is taken back. False is the case worth keeping cheap: the target
     * is already the next thing the player holds, and cutting what is on air is all a skip to it needs.
     */
    readonly held: boolean;
}

/**
 * The outcome of taking records the station has been forbidden out of the order.
 *
 * `dropped` and `held` mean what {@link SkipToResult}'s do. `airing` is the third thing a veto has
 * to report and a skip never does: the record on air may itself be one of the forbidden ones, and
 * the order cannot do anything about that — cutting what is going out is the transport's half, and
 * it happens outside the mailbox because it waits out a boundary. See `DirectorConsoleService`.
 */
export interface VetoResult extends SkipToResult {
    /** Whether the record currently on air is one of the forbidden ones. */
    readonly airing: boolean;
}

/**
 * What a SMART shuffle knows that a plain one does not: which songs aired lately.
 *
 * Handed in rather than read, because this document reads nothing. The console service asks the
 * history before posting the edit, so the director's edit pass stays synchronous and stays the
 * only writer of the order.
 */
export interface SmartShuffleOrder {
    /** `songKey`s aired inside the smart shuffle's horizon. Empty still means smart: the artists are spaced. */
    readonly recentSongKeys: ReadonlySet<string>;
}

/**
 * What a broadcast may change its mind about mid-show, as a patch: each field present replaces what
 * the broadcast holds, and each one absent keeps it.
 *
 * These are the fields that say how a programme is PROGRAMMED rather than which programme it is. A
 * show asked for different records, a different decade, a different mood or different rules is still
 * the same broadcast, filed under the same `broadcastId`; a show reading a different source, in a
 * different mode or ending a different way is a different programme, and that is a new running order
 * built by `putOnAir`. Who presents is not here either, because a change of host also un-says the
 * breaks the outgoing one wrote, and that is `recast`.
 *
 * **Present and empty CLEARS, and clearing means something**: an empty brief hands the hour back to
 * ordinary rotation, an era with neither end plays any period, and an empty mood list leans nowhere.
 * Absent is the only way to say "leave it".
 */
export interface ProgrammeChange {
    /** What the operator is told is on. */
    name?: string;
    /** What the station should play from here on. An empty string clears it. */
    brief?: string;
    /** The period, replaced as a pair. An end absent inside it is no bound on that side, so `{}` clears it. */
    era?: { from?: number; to?: number };
    /** The mood stages to lean into. Empty clears them. */
    moods?: readonly LyricMood[];
    /** The moods to steer away from. Empty clears them. */
    avoidMoods?: readonly LyricMood[];
    /**
     * The per-broadcast rules, replaced WHOLE rather than merged. A merge could add a rule and never
     * take one away, since a JSON patch has no way to send "absent"; the caller that knows what this
     * broadcast's rules should be says all of them, and `{}` falls back to the station's on every one.
     */
    rules?: StationLineupRules;
}

/** `binding` with `key` set to `value`, or without `key` at all when `value` is absent. */
const withField = <K extends keyof StationLineupBinding>(
    binding: StationLineupBinding,
    key: K,
    value: StationLineupBinding[K] | undefined,
): StationLineupBinding => {
    const { [key]: _current, ...rest } = binding;
    return (value === undefined ? rest : { ...rest, [key]: value }) as StationLineupBinding;
};

const OK: EditResult = { ok: true };

const refuse = (reason: EditRefusal, message: string): EditResult => ({ ok: false, reason, message });

/**
 * How much of the past to keep in the document.
 *
 * A rotation is appended to forever, so without a bound a station left running for a
 * week carries thousands of dead items. The decision doc claims one owner makes
 * compaction unrepresentable: the MECHANISM goes (there is no revision to guard and
 * no second writer to lose the write to) but the need does not, and pretending
 * otherwise is how the document grows without limit.
 *
 * What is kept is what a console shows as recently played and what a reading of the
 * player can still be recognised against. Never trimmed for a `setlist`, whose
 * played items are exactly what it replays.
 */
export const MAX_PLAYED_KEPT = 20;

/** The states an item is in once it is no longer this broadcast's to decide about. */
const isPast = (state: StationLineupItemState): boolean =>
    state === 'played' || state === 'skipped' || state === 'unavailable' || state === 'removed';

export class StationLineup implements LiveOrder {
    private itemList: StationLineupItem[];
    private readonly broadcast: string;

    constructor(
        private binding: StationLineupBinding,
        items: StationLineupItem[] = [],
    ) {
        this.itemList = items;
        // Minted HERE rather than at each call site, so building a running order and starting a
        // broadcast are the same act and cannot come apart. A binding that already carries one is
        // a row being read back, which is the same broadcast continuing.
        this.broadcast = binding.broadcastId ?? randomUUID();
    }

    // ── identity ───────────────────────────────────────────────────────────────

    /** Which broadcast this is. Stamped on everything written while it airs. */
    get broadcastId(): string {
        return this.broadcast;
    }

    get name(): string {
        return this.binding.name;
    }

    get mode(): StationLineupMode {
        return this.binding.mode;
    }

    get onEnd(): StationLineupOnEnd {
        return this.binding.onEnd;
    }

    /** Who built it: `import` or `director`. Recorded against everything it airs. */
    get source(): string {
        return this.binding.source;
    }

    /** Which slot of the day this broadcast belongs to, or `undefined` for one nothing scheduled. */
    get slotId(): string | undefined {
        return this.binding.slotId;
    }

    /** Whether the clock put this on or a person did. Absent reads as a person, per the binding. */
    get placedBy(): 'operator' | 'schedule' {
        return this.binding.placedBy ?? 'operator';
    }

    /** The date the slot's occurrence this belongs to began on, or `undefined`. See the binding. */
    get slotOccurrence(): string | undefined {
        return this.binding.slotOccurrence;
    }

    /** Who presents beside the host, in order. Empty for a broadcast with one voice. */
    get coHostPersonaIds(): readonly string[] {
        return this.binding.coHostPersonaIds ?? [];
    }

    /** Whose show this usually is while a guest host sits in, or `undefined` on an ordinary night. */
    get regularPersonaId(): string | undefined {
        return this.binding.regularPersonaId;
    }

    /** Until when the schedule must leave this alone, or `undefined` for no hold. `Infinity` never expires. */
    get holdUntil(): number | undefined {
        return this.binding.holdUntil;
    }

    /** See {@link StationLineupBinding.countdownEndsAt}. */
    get countdownEndsAt(): number | undefined {
        return this.binding.countdownEndsAt;
    }

    /**
     * Whether a hold is in force at this instant.
     *
     * Takes `now` rather than reading the clock, on the rule `resolveSlot` follows: the tick asks
     * once per minute and a pure answer is one a test can pin.
     */
    heldAt(now: number): boolean {
        return this.binding.holdUntil !== undefined && this.binding.holdUntil > now;
    }

    /** Hold this broadcast against the schedule, or release it. `Infinity` holds until released. */
    hold(until?: number): void {
        const { holdUntil: _current, ...rest } = this.binding;

        this.binding = until === undefined ? rest : { ...rest, holdUntil: until };
    }

    /** Which plugin's playlist to pull more from, when it came from one. */
    get sourcePluginId(): string | undefined {
        return this.binding.sourcePluginId;
    }

    get sourcePlaylistId(): string | undefined {
        return this.binding.sourcePlaylistId;
    }

    /** Which published chart this was built from, when it came from one. */
    get sourceChartId(): string | undefined {
        return this.binding.sourceChartId;
    }

    get rules(): StationLineupRules {
        return this.binding.rules ?? {};
    }

    /** Who is hosting this broadcast, or `undefined` for the station's own active persona. */
    get personaId(): string | undefined {
        return this.binding.personaId;
    }

    /** What the operator asked for, for whatever generates more. Empty means they asked for nothing. */
    get brief(): string {
        return this.binding.brief ?? '';
    }

    /**
     * The period this broadcast plays, or `undefined` at either end for no bound.
     *
     * One accessor rather than two, because both ends are one question and every reader wants them
     * together: the prompt states a range, the resolver judges against a range, and the draw
     * narrows on one. Absent entirely when neither end is set, so a caller can spread it.
     */
    get era(): { from?: number; to?: number } | undefined {
        const { eraFrom, eraTo } = this.binding;
        if (eraFrom === undefined && eraTo === undefined) return undefined;

        return { ...(eraFrom === undefined ? {} : { from: eraFrom }), ...(eraTo === undefined ? {} : { to: eraTo }) };
    }

    /** The moods this broadcast leans into, as stages in order, or `undefined` for none. */
    get moods(): readonly LyricMood[] | undefined {
        return this.binding.moods;
    }

    /** The moods this broadcast steers away from, or `undefined` for none. */
    get avoidMoods(): readonly LyricMood[] | undefined {
        return this.binding.avoidMoods;
    }

    // ── reading ────────────────────────────────────────────────────────────────

    /** The whole order, including what has already been heard. */
    all(): readonly StationLineupItem[] {
        return this.itemList;
    }

    /**
     * Everything committed but not yet heard, in the order it will air.
     *
     * Items the player is already HOLDING come first, because they are the genuinely
     * next ones. Leaving them out is how a console ends up naming the track after
     * next as "next".
     */
    upcoming(): readonly StationLineupItem[] {
        return this.itemList.filter(item => item.state === 'handed' || item.state === 'planned');
    }

    /** What is on air, as far as the player has told us. */
    airing(): StationLineupItem | undefined {
        return this.itemList.find(item => item.state === 'airing');
    }

    /**
     * The next `count` items nobody has committed to anything yet.
     *
     * Pure: nothing moves and nothing is marked. That is the whole point. The
     * director has async work to do on these before it can hand any of them over — a
     * segment has to be looked up, and it may turn out to be one the station skips —
     * and marking them first means a failure in the middle silently loses
     * programming. Pair it with {@link markHanded}, which is synchronous, so a
     * caller's whole decide-and-commit step is one uninterrupted stretch.
     *
     * Does NOT wrap for a setlist. Wrapping is {@link resetPlayed}, decided at the
     * end of the order by whoever reads {@link onEnd}, because a state put back to
     * `planned` is a thing that happened rather than an index arithmetic nobody can
     * see afterwards.
     */
    nextPlanned(count: number): StationLineupItem[] {
        if (count <= 0) return [];

        const items: StationLineupItem[] = [];
        for (const item of this.itemList) {
            if (item.state !== 'planned') continue;
            items.push(item);
            if (items.length === count) break;
        }
        return items;
    }

    /**
     * How many items are left before this order runs out.
     *
     * The refill trigger, and it counts only what is still `planned`: an item already
     * handed to the player is spent, whether or not the listener has reached it.
     */
    remaining(): number {
        return this.itemList.reduce((count, item) => (item.state === 'planned' ? count + 1 : count), 0);
    }

    size(): number {
        return this.itemList.length;
    }

    isEmpty(): boolean {
        return this.itemList.length === 0;
    }

    /** Whether there is nothing left to commit. What {@link onEnd} is read for. */
    isExhausted(): boolean {
        return this.remaining() === 0;
    }

    /** One item by its id, for a caller holding an id the player gave back. */
    find(itemId: string): StationLineupItem | undefined {
        return this.itemList.find(item => item.id === itemId);
    }

    /**
     * Whether this order holds the item at all.
     *
     * What tells an id from a session before this process started apart from one of
     * ours that has simply moved on. The transport asks it before reporting a fault:
     * see `Rundown.observeOnAir`.
     */
    has(itemId: string): boolean {
        return this.itemList.some(item => item.id === itemId);
    }

    /**
     * The next record after this line, as the order stands right now.
     *
     * What a break's forward claim is checked against at hand-over: it named a line when it was
     * written, and this says which line is actually next by the time it comes round. A scan rather
     * than an index, because the order is short and there is no cursor to keep honest.
     *
     * Skips anything that is not a record, and anything already spent. A break promising "coming
     * up, X" is promising the next RECORD a listener will hear, so a segment between the two does
     * not falsify it, and neither does a line that has already been skipped or turned out to have
     * no audio. **A record marked `unavailable` is passed over here for the same reason a skipped
     * one is, and that is what makes a break promising it fail its claim check** rather than airing
     * a promise about a record the station has already given up on.
     *
     * `undefined` for a line the order does not hold, and for one with no record after it at all.
     * Both make a claim uncheckable, which the caller treats the same way it treats a broken one.
     */
    nextTrackAfter(itemId: string): StationLineupTrackItem | undefined {
        const at = this.itemList.findIndex(item => item.id === itemId);
        if (at < 0) return undefined;

        for (let index = at + 1; index < this.itemList.length; index++) {
            const item = this.itemList[index]!;
            if (item.kind === 'track' && item.state !== 'skipped' && item.state !== 'unavailable') return item;
        }
        return undefined;
    }

    /**
     * The record this line is directly in front of, or `undefined` when something else airs first.
     *
     * Narrower than {@link nextTrackAfter}, which walks past segments: a link talked up over a
     * record has to be the last thing before it, or a jingle between them would air in the gap and
     * the link would then talk over the record after the jingle, in the wrong order. Lines that will
     * never air (skipped, unavailable, removed) are passed over, since nothing is heard from them.
     */
    trackRightAfter(itemId: string): StationLineupTrackItem | undefined {
        const at = this.itemList.findIndex(item => item.id === itemId);
        if (at < 0) return undefined;

        for (let index = at + 1; index < this.itemList.length; index++) {
            const item = this.itemList[index]!;
            if (item.state === 'skipped' || item.state === 'unavailable' || item.state === 'removed') continue;
            return item.kind === 'track' ? item : undefined;
        }
        return undefined;
    }

    /**
     * The record that ends directly in front of this line, or `undefined` when something else airs between.
     *
     * {@link trackRightAfter} read backwards, for a link talked up over the record after it: that
     * record's intro may still have the record BEFORE the link playing under it, for as long as the
     * two blend. A line already riding the NEXT record as a talk-over airs nowhere on its own, so it is
     * passed over like a line that will never air. One said over the end of the record before
     * (`endOf`) means that record joins hard, so nothing of it plays under the next. Anything else in
     * between means the record before does not reach the one the link rides.
     */
    trackRightBefore(itemId: string): StationLineupTrackItem | undefined {
        const at = this.itemList.findIndex(item => item.id === itemId);
        if (at < 0) return undefined;

        for (let index = at - 1; index >= 0; index--) {
            const item = this.itemList[index]!;
            if (item.state === 'skipped' || item.state === 'unavailable' || item.state === 'removed') continue;
            if (item.kind === 'segment' && item.over?.endOf === true) return undefined;
            if (item.kind === 'segment' && item.over !== undefined) continue;
            return item.kind === 'track' ? item : undefined;
        }
        return undefined;
    }

    /**
     * The nearest record before this line that actually aired, as the order stands right now.
     *
     * {@link nextTrackAfter}'s mirror, for a break's BACKWARD claim: it named a line when it was
     * written, and this says which line actually played there by the time the claim is checked.
     *
     * Skips anything that is not a record, and — unlike the forward walk — a line already `removed`
     * as well as one `skipped` or `unavailable`: a back-announce is a statement about what already
     * went out, so a line pulled from the order after the break named it is exactly as unplayed as
     * one that never got the chance to be. The nearest SURVIVING record is the one the claim is
     * about, not the adjacent line — a segment or a dropped item in between does not change which
     * record actually aired there.
     *
     * `undefined` for a line the order does not hold, and for one with no record before it at all.
     * Both make a claim uncheckable, which the caller treats the same way it treats a broken one.
     */
    previousTrackBefore(itemId: string): StationLineupTrackItem | undefined {
        const at = this.itemList.findIndex(item => item.id === itemId);
        if (at < 0) return undefined;

        for (let index = at - 1; index >= 0; index--) {
            const item = this.itemList[index]!;
            if (item.kind === 'track' && item.state !== 'skipped' && item.state !== 'unavailable' && item.state !== 'removed') return item;
        }
        return undefined;
    }

    /**
     * The index everything before which belongs to the player.
     *
     * One past the last item this broadcast has done something with, rather than the
     * first `planned` one. The two are the same in the ordinary case, where the order
     * is a spent head followed by a planned tail. They differ after a retraction hands
     * items back mid-order, and taking the first planned index there would open the
     * head up to editing while the player is still holding part of it.
     *
     * What the old `Lineup.cursor()` answered, derived rather than counted.
     *
     * ## A `removed` item is not part of the head
     *
     * Everything else that is not `planned` is: the player was given it, passed over it, or
     * heard it. An operator's cut ({@link remove}) is the one non-`planned` state that says
     * nothing about how far the broadcast has got, and counting it would make everything in
     * front of it unmovable and unplantable — so cutting one break in the middle of the hour
     * would freeze the half of the order before it.
     */
    committedThrough(): number {
        for (let index = this.itemList.length - 1; index >= 0; index--) {
            const state = this.itemList[index]!.state;
            if (state !== 'planned' && state !== 'removed') return index + 1;
        }
        return 0;
    }

    /** The row as it should be stored. */
    toSnapshot(): StationLineupSnapshot {
        return { ...this.binding, broadcastId: this.broadcast, items: [...this.itemList] };
    }

    // ── what the player has done ───────────────────────────────────────────────

    /**
     * This item has been given to the player. A promise, not a fact.
     *
     * @returns whether it was still `planned`. False for one an edit has removed or a
     *   retraction has already taken back, which is not a failure: there is simply
     *   nothing truthful to mark.
     */
    markHanded(itemId: string): boolean {
        return this.transition(itemId, 'planned', 'handed');
    }

    /**
     * Hand a link over as a talk-over of the record after it: the talk-up, decided at hand-over.
     *
     * It BECOMES a talk-over here, `over` and all, rather than merely being treated as one by the
     * director, because every other rule about talk-overs reads that field: {@link markAiring} must
     * not count it as passed over when its record starts, the console shows it riding the record,
     * and the order as stored says what actually aired. A link handled as a cue without being marked
     * as one would be swept as skipped the moment its own record began.
     */
    handOverTalkingUp(itemId: string, atMs: number): boolean {
        const item = this.itemList.find(candidate => candidate.id === itemId);
        if (item?.kind !== 'segment' || item.state !== 'planned' || item.over !== undefined) return false;

        item.over = { atMs };
        item.state = 'handed';
        return true;
    }

    /**
     * Hand a link over as a talk-over of the record BEFORE it: said over that record's end.
     *
     * {@link handOverTalkingUp}'s mirror and for its reason: the link becomes a cue on the order
     * itself, marked `endOf` so every reader knows which record it rides. Handed here, at the
     * record's own hand-over, because the record goes to the player first and the cue goes with it.
     */
    handOverTalkingOut(itemId: string, atMs: number): boolean {
        const item = this.itemList.find(candidate => candidate.id === itemId);
        if (item?.kind !== 'segment' || item.state !== 'planned' || item.over !== undefined) return false;

        item.over = { atMs, endOf: true };
        item.state = 'handed';
        return true;
    }

    /**
     * The line directly after this one, when it is a break that could be said over this record's end.
     *
     * {@link trackRightAfter}'s question asked from the other side, with the same walk past lines that
     * will never air. A link with another record, or anything else, between it and this record is not
     * about this record's end.
     */
    segmentRightAfter(itemId: string): StationLineupSegmentItem | undefined {
        const at = this.itemList.findIndex(item => item.id === itemId);
        if (at < 0) return undefined;

        for (let index = at + 1; index < this.itemList.length; index++) {
            const item = this.itemList[index]!;
            if (item.state === 'skipped' || item.state === 'unavailable' || item.state === 'removed') continue;
            return item.kind === 'segment' ? item : undefined;
        }
        return undefined;
    }

    /**
     * The player says a listener is hearing this one.
     *
     * Everything committed BEFORE it that never aired is marked `skipped` in the same
     * breath, because that is what the player has just told us: it moved past them. A
     * failed decode, an operator's skip and a push that never landed are the same
     * observation from here, and the reason is a log line rather than a state.
     *
     * Whatever was airing becomes `played`, which is the one honest moment to say so:
     * a record is heard until the next one starts.
     *
     * @returns what this did to the order, or `undefined` when the order does not hold the item —
     *   an id from a session before this process started, which must never be invented into the
     *   order. The COUNT is answered rather than kept, because the only caller that wants it is a
     *   report and this class holds no opinion about who is listening.
     */
    markAiring(itemId: string): AiringResult | undefined {
        const index = this.itemList.findIndex(item => item.id === itemId);
        if (index < 0) return undefined;

        const item = this.itemList[index]!;
        if (item.state === 'airing') return { passedOver: 0 };

        // The one exception to "everything committed before it never aired": a talk-over cue rides
        // the record that is ABOUT to start, so it sits right in front of it in the order. It has
        // not missed anything — it is doing exactly what it was armed to do — and the mixer's own
        // reading settles it moments later, through `markSpokenOver`.
        //
        // "Rides the record now starting" means no other RECORD sits between the two, which is the
        // test rather than any comparison against whatever is airing: a cue with another record
        // after it belongs to that one, and that boundary has already passed without reporting it,
        // so it is stale and swept exactly as before. Comparing against the outgoing item's index
        // was the same thing wherever a record was airing and wrong wherever none was — `findIndex`
        // answers -1 there, every position is greater than -1, and so every stale cue in the order
        // was exempted and left `handed` for good, with nothing afterwards to settle it.
        const ridesTheRecordStarting = (at: number): boolean => !this.itemList.slice(at + 1, index).some(isTrackItem);

        // A cue on the END of a record is the other exception, and only for the record that is ending
        // at this very boundary. This call is the QUEUE's boundary, and the mixer times a cue against
        // the record the listener is HEARING, which starts later by the length of the cross's buffer
        // (`playout_note_heard` in `radio.liq`), so the last seconds of the outgoing record, and the
        // cue riding them, are still to be heard when the next record is reported starting. Swept here,
        // a link spoken over "Ghosts 'n' Stuff" at 07:44:04 on 2026-11-06 was recorded as passed over
        // at 07:43:54. Left handed, the mixer's reading settles it through `markSpokenOver`, and one it
        // never settles is swept at the NEXT boundary, when its record is no longer the one ending.
        const outgoing = this.itemList.slice(0, index).findIndex(earlier => earlier.state === 'airing');
        const outgoingIsRecord =
            outgoing >= 0 && isTrackItem(this.itemList[outgoing]!) && !this.itemList.slice(outgoing + 1, index).some(isTrackItem);
        const ridesTheRecordEnding = (at: number): boolean => outgoingIsRecord && at > outgoing;

        let passedOver = 0;
        this.itemList.slice(0, index).forEach((earlier, earlierIndex) => {
            if (earlier.state === 'airing') {
                earlier.state = 'played';
                return;
            }
            if (earlier.state !== 'handed' && earlier.state !== 'planned') return;
            if (earlier.kind === 'segment' && earlier.state === 'handed' && earlier.over !== undefined) {
                if (earlier.over.endOf !== true && ridesTheRecordStarting(earlierIndex)) return;
                if (earlier.over.endOf === true && ridesTheRecordEnding(earlierIndex)) return;
            }

            earlier.state = 'skipped';
            passedOver += 1;
        });
        item.state = 'airing';
        return { passedOver };
    }

    /** This one is behind us. */
    markPlayed(itemId: string): boolean {
        return this.transition(itemId, 'airing', 'played');
    }

    /**
     * The station will not be airing this one: a segment with no audio, an item
     * nothing could resolve.
     *
     * Terminal, deliberately. The rule that keeps a broken renderer from ever costing
     * the station silence is that an item which is not ready is skipped and never
     * waited for, and a state the director would retry is that wait by another name.
     */
    markSkipped(itemId: string): boolean {
        return this.transition(itemId, 'planned', 'skipped') || this.transition(itemId, 'handed', 'skipped');
    }

    /**
     * The station cannot get hold of this record's audio.
     *
     * Terminal for the same reason {@link markSkipped} is, and separate from it because an operator
     * can act on this one: nothing could resolve a URL, or every copy has been benched for failing
     * to serve. What they see is a record that did not air with the reason attached to it, instead
     * of one more yellow badge meaning any of four things.
     *
     * Takes a `handed` item too, because the transport discovers this at the moment it tries to
     * hand one over — the resolve is what fails — and by then the item is already claimed.
     */
    markUnavailable(itemId: string): boolean {
        return this.transition(itemId, 'planned', 'unavailable') || this.transition(itemId, 'handed', 'unavailable');
    }

    /**
     * The mixer's own reading of an armed talk-over cue. See {@link LiveOrder.markSpokenOver}.
     */
    markSpokenOver(itemId: string, outcome: 'fired' | 'missed'): boolean {
        return outcome === 'fired' ? this.transition(itemId, 'handed', 'played') : this.transition(itemId, 'handed', 'skipped');
    }

    /**
     * Take back items the player was handed and then had taken away from it.
     *
     * **The one place a promise is undone by a fact**, and the reason there is no
     * `dropped` state. Committing an item is a promise and airing it is a fact; a
     * retraction is where they come apart, and an item that was promised and never
     * heard has to be offered again or it is programming the operator planned, paid
     * for and never heard, lost in silence. That was bug 4.
     *
     * Only `handed` items come back. One that was AIRING was heard, at least partly,
     * so it stays `played`: replaying a record a listener is in the middle of is the
     * opposite mistake and just as audible.
     *
     * @returns how many were given back, for a log line.
     */
    reclaim(itemIds: readonly string[]): number {
        const wanted = new Set(itemIds);
        let count = 0;
        for (const item of this.itemList) {
            if (!wanted.has(item.id) || item.state !== 'handed') continue;
            item.state = 'planned';
            // A link that was to ride the END of the record before it goes back to being an ordinary
            // link. Kept as a cue, the next pass would read it as a talk-over of the record AFTER it,
            // at an offset measured into the other one. Whether it rides an end again is decided
            // afresh when that record is handed over.
            if (item.kind === 'segment' && item.over?.endOf === true) delete item.over;
            count += 1;
        }
        return count;
    }

    /**
     * Take everything the player is holding back, without naming it.
     *
     * What a stand-down or a change of programming does: every promise is off, and
     * what was airing was still heard. The counterpart to {@link reclaim} for a caller
     * that has no list of ids because it is dropping the lot.
     */
    reclaimAll(): number {
        return this.reclaim(this.itemList.filter(item => item.state === 'handed').map(item => item.id));
    }

    // ── editing ────────────────────────────────────────────────────────────────

    /**
     * Start a new broadcast from this material, keeping the binding.
     *
     * Everything already in the order goes, heard or not: this is a change of
     * programming rather than a continuation. What is ON AIR is the transport's
     * business — a new running order is not a reason to cut a listener off mid-record.
     */
    replaceFrom(tracks: readonly RundownTrack[]): void {
        this.itemList = tracks.map(track => ({ ...toItem(track), opening: true as const }));
    }

    /**
     * Point at somewhere else to pull more from, and relabel.
     *
     * It does NOT change {@link broadcastId}, and cannot: the broadcast is minted with the object.
     * Anything that means "a different programme is on now" builds a new running order rather than
     * rebinding this one, which is what `putOnAir` does.
     */
    rebind(binding: StationLineupBinding): void {
        this.binding = binding;
    }

    /**
     * Change how this broadcast is programmed, without changing which broadcast it is.
     *
     * Narrow on purpose, where {@link rebind} takes the whole binding: {@link ProgrammeChange} holds
     * the parts a broadcast can legitimately change its mind about mid-show. Everything else in the
     * binding says which programme this IS, and a different answer to that is a different programme.
     * {@link broadcastId} is untouched, so the hour is still one thing to ask about afterwards.
     *
     * **An empty brief clears it, and clearing means something.** It is the switch between "play
     * heavy metal hits" and "play whatever ordinary rotation gives you", and both are things to ask
     * for. It used to be a switch between the brief and the presenting persona's own description of
     * the station's music, which is why clearing it once meant handing the hour back to the host;
     * a persona is a voice now and the brief is the only thing that steers.
     *
     * Nothing here touches the items. Records already chosen against the old programme stay where
     * they are; replacing them is `ReplanLineupJob`'s, which keeps them airing until it has a set to
     * put in their place.
     */
    reprogramme(change: ProgrammeChange): void {
        let next = this.binding;
        if (change.name !== undefined) next = { ...next, name: change.name };
        if (change.brief !== undefined) next = withField(next, 'brief', change.brief || undefined);
        if (change.era !== undefined) {
            next = withField(next, 'eraFrom', change.era.from);
            next = withField(next, 'eraTo', change.era.to);
        }
        if (change.moods !== undefined) next = withField(next, 'moods', change.moods.length === 0 ? undefined : [...change.moods]);
        if (change.avoidMoods !== undefined) {
            next = withField(next, 'avoidMoods', change.avoidMoods.length === 0 ? undefined : [...change.avoidMoods]);
        }
        if (change.rules !== undefined) next = withField(next, 'rules', Object.keys(change.rules).length === 0 ? undefined : { ...change.rules });

        this.binding = next;
    }

    /**
     * Change who is presenting this broadcast.
     *
     * The second thing a broadcast may legitimately change its mind about, and narrow for
     * {@link reprogramme}'s reason rather than by analogy with it: a show that swaps its host is the same
     * show, where a show playing different material under a different name is not. {@link broadcastId}
     * is untouched, so last night's programme is still one thing to ask about afterwards.
     *
     * **Absent CLEARS it, and clearing means something**, exactly as an empty brief does: it hands
     * the show back to whichever persona the station has on air, which is what a broadcast that
     * never named a host does already. `PersonaRepository.presenting` is the one place that
     * precedence lives and this only decides what it is asked.
     *
     * Nothing here touches the breaks the outgoing host has already written. That is the director's
     * half, because it is a question about the running order's cut and about rows in another table.
     */
    recast(personaId?: string): void {
        // The regular host goes with the old presenter: a guest's "sitting in for" is the schedule's
        // statement about a night, and an operator choosing the host has replaced it.
        const { personaId: _current, regularPersonaId: _regular, coHostPersonaIds, ...rest } = this.binding;
        // The co-hosts stay on, less whoever has just been made the lead: nobody co-presents with
        // themselves.
        const coHosts = (coHostPersonaIds ?? []).filter(id => id !== personaId);
        const kept = coHosts.length === 0 ? rest : { ...rest, coHostPersonaIds: coHosts };

        this.binding = personaId ? { ...kept, personaId } : kept;
    }

    /**
     * Take this record's measurement again, now that there is one.
     *
     * A measurement is a SNAPSHOT copied onto the item when the pick was resolved, and
     * analysis runs on an hourly cron — so a record ingested into a long order is
     * routinely resolved before anything has measured it, and used to air unlevelled
     * and untrimmed for the whole life of that order however long it waited. This is
     * how the snapshot is retaken; `DirectorService.remeasure` decides when.
     *
     * Three bounds, each of them the reason for a line of it.
     *
     * **`planned` only.** A committed item has already been annotated and handed to the
     * player, so changing its cue points here would move the trim under audio that is
     * already resolved and change nothing the listener hears. It is the same rule
     * `markUnavailable` bends and this one does not: there is no urgency here worth a
     * promise being rewritten underneath the transport.
     *
     * **Replace rather than merge**, over the whole of {@link MEASUREMENT_FIELDS}. Two
     * analyses are two descriptions of one record and mixing them gives a record
     * trimmed by one and levelled by the other, which is worse than either.
     *
     * **The track's other fields are untouched.** Title, credit, artwork and binding
     * are not measurements and several of them were deliberately taken from the
     * catalog row rather than from the pick; this may not quietly undo that.
     *
     * @returns whether anything actually changed, so the caller can log a real number.
     */
    remeasure(itemId: string, measurement: TrackMeasurement): boolean {
        const item = this.itemList.find(candidate => candidate.id === itemId);
        if (item === undefined || !isTrackItem(item) || item.state !== 'planned') return false;
        // Nothing to say is not the same as saying nothing: an analysis that came back with
        // neither half would otherwise CLEAR a measurement the item already had.
        if (Object.keys(measurement).length === 0) return false;

        const track: Record<string, unknown> = { ...item.track };
        for (const field of MEASUREMENT_FIELDS) delete track[field];
        item.track = { ...track, ...measurement } as RundownTrack;

        return true;
    }

    /** Add to the end. Nothing else moves: this is the plan continuing. */
    append(tracks: readonly RundownTrack[]): StationLineupItem[] {
        if (tracks.length === 0) return [];

        const added = tracks.map(toItem);
        this.itemList.push(...added);
        return added;
    }

    /**
     * Put records in among the planned ones, each just after the record it was chosen to sound like.
     *
     * What a playlist mixing in its neighbours lands through. Each insert names its ANCHOR, and an
     * anchor the order no longer holds, or has already handed to the player, drops its insert: the
     * record was chosen to follow that line, and following a different one is not what was asked for.
     *
     * **An insert only ever goes into a quiet gap**, between two planned records with nothing
     * between them. A break's words are checked against the nearest record either side of it
     * ({@link previousTrackBefore}, {@link nextTrackAfter}), so a record put in beside a break would
     * make "that was X" or "coming up, Y" false and cost the break at hand-over. A gap between two
     * adjacent records moves no claim at all. When the gap after the anchor holds a break, the
     * insert looks up to {@link MAX_INTERLEAVE_DRIFT} records further on, and is dropped if none of
     * those gaps is quiet either. **Never beside another interleaved record**, so two never run back
     * to back and a listener hears the playlist between them.
     *
     * Applied in the order given and each position found afresh, rather than computed up front:
     * anchors are named, so an earlier insert moving everything after it by one changes nothing
     * about where a later one belongs.
     *
     * @returns the items that landed, which may be fewer than were asked for.
     */
    interleave(inserts: readonly Interleaved[]): StationLineupItem[] {
        const landed: StationLineupItem[] = [];

        for (const insert of inserts) {
            const at = this.itemList.findIndex(item => item.id === insert.afterItemId);
            const anchor = this.itemList[at];
            if (anchor?.kind !== 'track' || anchor.state !== 'planned') continue;

            const gap = this.quietGapFrom(at);
            if (gap === undefined) continue;

            const item: StationLineupTrackItem = { id: randomUUID(), kind: 'track', state: 'planned', track: insert.track, mixedIn: true };
            this.itemList.splice(gap, 0, item);
            landed.push(item);
        }
        return landed;
    }

    /**
     * Put a record a listener asked for into the first gap near the head of the order, taking the
     * place of the station's own break there if it has to.
     *
     * {@link interleave}'s placement, for its reason: a gap between two records is the only place a
     * record can go without falsifying a break's "that was X" or "coming up, Y". Unlike a mixed-in
     * record, a request may also go where a talk break or an ident stands between two records, which
     * comes out of the order with it ({@link GIVES_WAY_TO_A_REQUEST}): breaks sit a record or two
     * apart near the head, and stepping past them cost a request one or two records, or refused it
     * outright. The first place either way wins, and the segments taken come back as `dropped` so the
     * caller can retire their rows. The search starts
     * at the first planned record past what the player holds, or past the last request already in
     * the order when that is further on, so two requests never land side by side and a second waits
     * its turn behind the first. Nothing near enough is refused as `no-gap` rather than pushed
     * further down: the caller holds the request and asks again, which is better than a request
     * that airs an hour after anybody remembers asking.
     *
     * A `dedication` goes in the same gap, directly in front of the record, so the words said with a
     * request are the last thing before it, and it carries the record's id
     * ({@link StationLineupSegmentItem.dedicates}). From then on the two are one thing: an insert
     * aimed between them lands outside the pair, a move takes both, and a dedication whose record is
     * no longer directly behind it is dropped by {@link dropSeparatedDedications} rather than written
     * again about whatever follows. Its writer names the record too, so the claim check at hand-over
     * is the last line of the same rule.
     */
    insertRequested(track: RundownTrack, requestId: string, dedication?: { segmentId: string; segmentKind: string }): ShuffleResult {
        const committed = this.committedThrough();
        let lastRequest = -1;
        this.itemList.forEach((item, index) => {
            if (item.kind === 'track' && item.requestId !== undefined) lastRequest = index;
        });
        const floor = Math.max(committed, lastRequest + 1);

        const start = this.itemList.findIndex((item, index) => index >= floor && item.kind === 'track' && item.state === 'planned');
        const found =
            start < 0
                ? floor >= this.itemList.length
                    ? { at: this.itemList.length, taken: [] }
                    : undefined
                : this.gapFrom(start, givesWayToARequest);
        if (found === undefined)
            return { result: refuse('no-gap', 'there is no quiet place near the head of the order for a record just now'), dropped: [] };
        const { at: gap, taken } = found;
        // Marked rather than spliced, as `remove` marks a break, so `BreakPlanner` does not plant a
        // fresh one straight back into the gap the request now fills.
        for (const segment of taken) segment.state = 'removed';

        const item: StationLineupTrackItem = { id: randomUUID(), kind: 'track', state: 'planned', track, requestId, pinned: true };
        const lines: StationLineupItem[] =
            dedication === undefined
                ? [item]
                : [
                      {
                          id: randomUUID(),
                          kind: 'segment',
                          state: 'planned',
                          segmentId: dedication.segmentId,
                          segmentKind: dedication.segmentKind,
                          pinned: true,
                          dedicates: item.id,
                      },
                      item,
                  ];
        this.itemList.splice(gap, 0, ...lines);
        return { result: OK, dropped: taken };
    }

    /**
     * Where a record can go in at or just after the record at `from` without moving a break's words.
     *
     * `undefined` when there is nowhere within {@link MAX_INTERLEAVE_DRIFT} records.
     */
    private quietGapFrom(from: number): number | undefined {
        return this.gapFrom(from, (_line): _line is StationLineupSegmentItem => false)?.at;
    }

    /**
     * Where a record can go in at or just after the record at `from`, and the segments it would have
     * to take the place of to go there: none for a quiet gap, or the run between two records when
     * every one of them `mayTake` allows. The first such place wins, quiet or not.
     *
     * Taking the whole run is what keeps every claim true. Of the breaks either side of the new
     * record, the one before still introduces the record it was written to introduce, and the one
     * after still back-announces the record in front of it; the only words that would have been
     * about the gap are the ones taken out with it.
     *
     * `undefined` when there is nowhere within {@link MAX_INTERLEAVE_DRIFT} records.
     */
    private gapFrom(
        from: number,
        mayTake: (line: StationLineupItem) => line is StationLineupSegmentItem,
    ): { at: number; taken: StationLineupSegmentItem[] } | undefined {
        const committed = this.committedThrough();
        let passed = 0;

        for (let index = from; index < this.itemList.length && passed <= MAX_INTERLEAVE_DRIFT; index++) {
            const item = this.itemList[index]!;
            if (item.kind !== 'track') continue;
            passed += 1;
            // The gap after the head's last record is fair game, as it is for any insert: what may
            // not happen is a record going in AHEAD of something the player already holds.
            if (item.mixedIn || item.requestId !== undefined || index + 1 < committed) continue;

            // The next line that will actually be heard, once whatever may be taken is out of the
            // way. A segment already cut from the order says nothing and claims nothing, so it does
            // not make a gap noisy. A record following a request is a fine place to start from but
            // never to land in front of, so a run is only ever joined at its end.
            const taken: StationLineupSegmentItem[] = [];
            let next: StationLineupItem | undefined;
            for (const line of this.itemList.slice(index + 1)) {
                if (line.state === 'removed') continue;
                if (!mayTake(line)) {
                    next = line;
                    break;
                }
                taken.push(line);
            }
            if (
                next === undefined ||
                (next.kind === 'track' &&
                    next.state === 'planned' &&
                    !next.mixedIn &&
                    next.requestId === undefined &&
                    next.followsRequestId === undefined)
            )
                return { at: index + 1, taken };
        }
        return undefined;
    }

    /**
     * Put several segments in at once, each at a position in the order as it stands
     * NOW.
     *
     * One call for the batch, which is what the break planner needs: a refill appends
     * fifteen records and wants three breaks among them.
     *
     * Applied from the highest index down, so every `atIndex` still means what the
     * caller meant when they computed it. Insert front-to-back instead and the second
     * placement lands one line late, the third two, and a break planned for "after the
     * fourth record" drifts further the more of them there are.
     */
    insertSegments(placements: readonly SegmentPlacement[]): EditResult {
        if (placements.length === 0) return refuse('empty', 'there is nothing to put in');

        const committed = this.committedThrough();
        if (placements.some(placement => placement.atIndex < committed)) {
            return refuse('already-aired', 'that position has already been handed to the player');
        }

        // Every position is moved off a dedication's back BEFORE anything is spliced, so each is judged
        // against the order the caller computed it from. See {@link outsidePair}.
        const placed = placements.map(placement => ({ placement, index: this.outsidePair(Math.min(placement.atIndex, this.itemList.length)) }));
        if (placed.some(({ index }) => index < committed)) return refuse('already-aired', 'that position has already been handed to the player');

        for (const { placement, index } of placed.sort((left, right) => right.index - left.index)) {
            this.itemList.splice(index, 0, {
                id: randomUUID(),
                kind: 'segment',
                state: 'planned',
                segmentId: placement.segmentId,
                ...(placement.segmentKind === undefined ? {} : { segmentKind: placement.segmentKind }),
                ...(placement.over === undefined ? {} : { over: placement.over }),
                ...(placement.groupId === undefined ? {} : { groupId: placement.groupId }),
                ...(placement.durationMs === undefined ? {} : { durationMs: placement.durationMs }),
                ...(placement.pinned ? { pinned: true as const } : {}),
                ...(placement.hardAt === undefined ? {} : { hardAt: placement.hardAt }),
                ...(placement.fillTo === undefined ? {} : { fillTo: placement.fillTo }),
            });
        }
        return OK;
    }

    /**
     * Put a whole block of segments in at one position, in order, or put none of them in.
     *
     * What a production needs, and the difference from {@link insertSegments} is the word BLOCK.
     * That one takes placements at positions a caller computed independently — a refill's three
     * breaks scattered through fifteen records — and each is its own thing. This takes segments that
     * only mean anything together and lays them out contiguously from one index, tagged with a
     * shared {@link StationLineupSegmentItem.groupId} so nothing downstream can break them apart.
     *
     * **All or nothing.** A production with beat 4 missing is not a shorter production; it is a
     * programme with a hole in the middle, which is the exact opposite of the rule that governs an
     * ordinary break. That asymmetry is the same one `bytes-before-air.md` already argues when it
     * holds a cold record and skips a cold segment — a break is disposable and this is not.
     *
     * The block goes in AT `atIndex` and pushes everything from there back, so the records either
     * side keep their order. Refused whole if that position is already with the player.
     *
     * Each member carries its own length where one is known, which for a joined production is the
     * one that matters: a programme is the longest single thing the station plants, and planted
     * without a length it projects as nothing and everything behind it is planned on top of it.
     */
    insertGroup(groupId: string, members: readonly GroupMember[], atIndex: number, segmentKind?: string): EditResult {
        if (members.length === 0) return refuse('empty', 'there is nothing to put in');
        if (atIndex < this.committedThrough()) return refuse('already-aired', 'that position has already been handed to the player');

        // Built as one list and spliced once, rather than through `insertSegments`: that one applies
        // highest-index-first so independent placements do not drift, which is exactly wrong here.
        // These are contiguous and ordered, and beat 2 must land after beat 1.
        const index = this.outsidePair(Math.min(atIndex, this.itemList.length));
        if (index < this.committedThrough()) return refuse('already-aired', 'that position has already been handed to the player');
        this.itemList.splice(
            index,
            0,
            ...members.map(member => ({
                id: randomUUID(),
                kind: 'segment' as const,
                state: 'planned' as const,
                segmentId: member.segmentId,
                groupId,
                pinned: true as const,
                ...(segmentKind === undefined ? {} : { segmentKind }),
                ...(member.durationMs === undefined ? {} : { durationMs: member.durationMs }),
            })),
        );

        return OK;
    }

    /**
     * Put one segment into the order at a position.
     *
     * `pinned` when somebody asked for it, which is what the operator's own edit passes and what a
     * replan then leaves where it is. See {@link StationLineupLine.pinned}.
     */
    insertSegment(segmentId: string, atIndex: number, over?: { atMs: number }, segmentKind?: string, pinned?: true): EditResult {
        return this.insertSegments([
            {
                segmentId,
                atIndex,
                ...(pinned ? { pinned } : {}),
                ...(over === undefined ? {} : { over }),
                ...(segmentKind === undefined ? {} : { segmentKind }),
            },
        ]);
    }

    /**
     * Put one record into the order at a position, already resolved to a playable binding.
     *
     * Undo's other half. Dropping a segment only ever marks it `removed` — {@link remove} says why
     * — but a track is spliced out of the list entirely, so there is no marked slot for one of these
     * to go back into. This is what makes an item put back rather than merely a thing this class
     * happens to also support: it is the one way a caller can hand a record back to the order at
     * all, once it has left.
     *
     * The refusal is the same one every other edit here makes: a position already handed to the
     * player is not something an operator can put a record ahead of. `DirectorConsoleService`
     * resolves the binding and checks its audio is local BEFORE calling this, on
     * `bytes-before-air.md`'s rule — this method trusts that has already happened, the same way
     * {@link insertSegments} trusts its caller already loaded the segment row.
     */
    insertTrack(track: RundownTrack, atIndex: number): EditResult {
        if (atIndex < this.committedThrough()) return refuse('already-aired', 'that position has already been handed to the player');

        const index = this.outsidePair(Math.min(atIndex, this.itemList.length));
        if (index < this.committedThrough()) return refuse('already-aired', 'that position has already been handed to the player');
        this.itemList.splice(index, 0, { ...toItem(track), pinned: true });
        return OK;
    }

    /**
     * Move an item to a new position among the ones not yet committed.
     *
     * `toIndex` is absolute, so a console can send back the index it drew. A position
     * inside the committed head is refused rather than clamped: the operator is asking
     * to reorder something a listener is about to hear, and quietly doing something
     * else instead is worse than saying no.
     *
     * **A dedication and its record move together**, whichever of the two is dragged: the words are
     * about that record, so moving either half alone would leave a dedication in front of something
     * else, which is the one thing a dedication may never do. Both must still be `planned`; a pair the
     * player has started on is refused like any other handed item.
     */
    move(itemId: string, toIndex: number): EditResult {
        const from = this.itemList.findIndex(item => item.id === itemId);
        if (from < 0) return refuse('not-found', 'that item is not in the running order');
        if (this.itemList[from]!.state !== 'planned') return refuse('already-aired', 'that item has already been handed to the player');
        if (toIndex < this.committedThrough()) return refuse('already-aired', 'that position has already been handed to the player');

        const pair = this.pairAt(from);
        if (pair !== undefined && pair.some(index => this.itemList[index]!.state !== 'planned')) {
            return refuse('already-aired', 'that item has already been handed to the player');
        }

        // Judged against the order with the moving lines already out of it, which is the order the
        // position lands in; put back whole on a refusal, since nothing may change when one is given.
        const positions = pair ?? [from];
        const moving = positions.map(index => this.itemList[index]!);
        const before = this.itemList;
        this.itemList = before.filter((_, index) => !positions.includes(index));
        const index = this.outsidePair(Math.min(toIndex, this.itemList.length));
        if (index < this.committedThrough()) {
            this.itemList = before;
            return refuse('already-aired', 'that position has already been handed to the player');
        }
        this.itemList.splice(index, 0, ...moving);
        return OK;
    }

    /**
     * Drop an item that has not been committed yet.
     *
     * **A record is spliced out and a segment is marked `skipped`**, which reads like an
     * inconsistency and is the whole fix for a bug: a removed break used to come back a
     * boundary or two later, between the same two records. `BreakPlanner` is idempotent
     * positionally and by nothing else — it counts records since the last segment ALREADY in
     * the order — so a spliced-out break left an order with a full interval of records and no
     * segment in it, which is indistinguishable from an order that was never planted into. The
     * planner then did the correct thing for that order and planted a break. The operator's
     * delete was not being overruled, it was being forgotten.
     *
     * `removed` is that mark. A segment in ANY state resets the planner's count, so the station
     * goes one interval without talking and then talks again, which is what deleting one break
     * means. Removing a RECORD stays a splice: the two are different requests and only this one
     * has to leave a mark.
     *
     * Its own state rather than {@link skipped}, which would have done the planner's job and
     * nothing else. An operator's cut and the station passing over a break it could not render
     * are opposite facts, and everything downstream that reads one of them — the console's
     * label, {@link committedThrough}, an activity feed — needs to tell them apart. The mark
     * ages out with the rest of the past, through {@link trimPast}.
     */
    remove(itemId: string): EditResult {
        const index = this.itemList.findIndex(item => item.id === itemId);
        if (index < 0) return refuse('not-found', 'that item is not in the running order');

        const item = this.itemList[index]!;
        if (item.state !== 'planned') return refuse('already-aired', 'that item has already been handed to the player');

        if (item.kind !== 'segment') {
            this.itemList.splice(index, 1);
            return OK;
        }

        // A beat of a production takes the whole production with it. Cutting one beat out of a
        // programme does not leave a shorter programme, it leaves one that stops mid-sentence and
        // starts again — so an operator who deletes a beat has asked to drop the production, which
        // is the only thing that request can sensibly mean.
        //
        // Every member is MARKED rather than spliced, exactly as a lone break is, and for the same
        // reason: `BreakPlanner` counts records since the last segment already in the order, so a
        // spliced-out block leaves a gap it cannot tell from one never planted into and plants a
        // fresh break a boundary later. The mark ages out with the rest of the past.
        const group = item.groupId;
        if (group === undefined) {
            item.state = 'removed';
            return OK;
        }

        // Only what has not aired. A block half of which is already with the player is not something
        // an operator can un-broadcast, and marking those would rewrite what actually happened.
        for (const member of this.itemList) {
            if (member.kind === 'segment' && member.groupId === group && member.state === 'planned') member.state = 'removed';
        }
        return OK;
    }

    /**
     * Take out everything still to come that the player has not been handed: the operator's "clear
     * upcoming", one edit rather than a remove per line racing the console's poll.
     *
     * **What it leaves is narrower than what a replan keeps** ({@link staysPut}), because this is the
     * operator emptying the order rather than the station choosing again: a record the operator
     * put there by hand goes with the rest. Four things stay, each for a reason a remove would not
     * have:
     * - **A listener's request and its dedication.** Somebody was promised that record, and a request
     *   that leaves the order lapses hours later as having "left the running order". The operator
     *   can still remove one by hand.
     * - **A production**, every beat of it. Its row is marked aired when it is planted, so dropping it
     *   loses the episode.
     * - **The record a break in the player's hands has announced**, since those words are already on
     *   their way out.
     * - **A break somebody asked for** (`pinned`): a changeover, a welcome, breaking news. Each is
     *   asked for once, behind a cooldown, so one cleared here is never asked for again, and a new
     *   show would open without its changeover. The operator can still remove one by hand.
     *
     * Everything else that is `planned` is SPLICED, breaks included, which is {@link replacePlanned}'s
     * shape rather than {@link remove}'s mark. A `removed` mark tells `BreakPlanner` a slot was cut
     * and not to fill it; here the whole tail goes, so the order the refill appends to is one the
     * planner should plant into from scratch, and marks left along it would keep the station quiet
     * for an interval nobody asked for ({@link withdrawBreaks}' argument). Nothing `handed`,
     * `airing` or past is touched.
     *
     * @returns the lines it took out, so the caller can retire the rows behind the breaks among them.
     *   Refused as `empty` when nothing could go, so a second press says so rather than writing.
     */
    clearUpcoming(): ShuffleResult {
        const dropped = this.clearable();
        if (dropped.length === 0) return { result: refuse('empty', 'there is nothing still to come that can be cleared'), dropped: [] };

        const gone = new Set(dropped.map(item => item.id));
        this.itemList = this.itemList.filter(item => !gone.has(item.id));
        return { result: OK, dropped };
    }

    /**
     * What {@link clearUpcoming} would take out, without taking it: read first by the director, which
     * has to forget the forms it already prepared for these while they are still `planned`.
     */
    clearable(): StationLineupItem[] {
        // The promise half of {@link staysPut}; its pinned half is wider than a clear keeps.
        const staysPut = this.staysPut();
        const survives = (item: StationLineupItem): boolean =>
            (staysPut(item) && !isPinned(item)) ||
            (item.kind === 'track' ? item.requestId !== undefined : item.pinned === true || item.groupId !== undefined || isDedication(item));
        return this.itemList.filter(item => item.state === 'planned' && !survives(item));
    }

    /**
     * Drop every dedication that is no longer directly in front of the record it was said for.
     *
     * **A dedication airs in front of its record or not at all**, and this is the half of that rule
     * that cannot be enforced edit by edit. The record can leave the order (an operator removes it, a
     * dislike vetoes it, the commit pass finds no copy that will serve and marks it `unavailable`), or
     * something else can come between the two. Every one of those used to leave the dedication in the
     * order in front of a different record, where `BreakPlanner.ripen` found its claim broken and had
     * it WRITTEN AGAIN, naming whatever now followed. Measured on 10 October: a listener's dedication
     * for one record aired eight minutes after it, in front of another, after the operator had played
     * the request early from a second copy and removed the original line.
     *
     * Marked `removed` rather than `skipped`. It has not been reached, and {@link committedThrough}
     * counts `skipped` as the head, which would freeze everything in front of it. Only `planned`
     * dedications are judged: one already with the player cannot be taken back from here, and its
     * record is behind it in the player's own queue.
     *
     * @returns the dedications it dropped, so the caller can retire their rows and write the order down.
     */
    dropSeparatedDedications(): StationLineupItem[] {
        const dropped: StationLineupItem[] = [];
        this.itemList.forEach((item, index) => {
            if (!isDedication(item) || item.state !== 'planned' || this.dedicatedRecordIndex(index) >= 0) return;
            item.state = 'removed';
            dropped.push(item);
        });
        return dropped;
    }

    /**
     * Take every break the station planted for itself out of the order, from what the player has not
     * been handed. The station has been told to stop talking: a quiet spell, or `rotation.breaks`
     * switched off mid-air.
     *
     * **Spliced, not marked `removed`, and the asymmetry with an operator's cut is the point.** A
     * `removed` mark means "this slot is cut, do not refill it", and it works by resetting the
     * planner's count where it sits. This is the opposite instruction: withdraw the whole structure
     * now, and plan it afresh when talking resumes. Marks left across the tail would have the walk
     * count from the last of them once it is allowed to plant again, keeping the station quiet for an
     * interval nobody asked for. Splicing is safe here for the reason it was not for a single cut:
     * nothing replants in between, because whatever asked for this also stops the planner.
     *
     * Only the station's OWN breaks ({@link withdrawnWhenQuiet}): never one somebody put there, a
     * listener's dedication, a beat of a production, or somebody else's programme.
     *
     * @returns what came out, so the caller can retire the rows and write the order down.
     */
    withdrawBreaks(): StationLineupItem[] {
        const withdrawn = this.itemList.filter(withdrawnWhenQuiet);
        if (withdrawn.length === 0) return [];

        const gone = new Set(withdrawn.map(item => item.id));
        this.itemList = this.itemList.filter(item => !gone.has(item.id));
        return withdrawn;
    }

    /**
     * Pass over everything still to come in front of this record, so that it is the next thing heard.
     *
     * The order half of an operator's "skip to". Cutting what is on air is the transport's half and
     * happens after this, which is why this touches nothing `airing`: that record is still going out
     * until the player is told otherwise, and `markAiring` will call it `played` at the boundary.
     *
     * **Passed-over items are `skipped`, not `removed`.** `removed` is an operator cutting one item
     * before its turn, and it is not part of {@link committedThrough}'s head: marking a run of
     * records that way would leave the order in front of the target looking still editable. What
     * happened here is the station moving past them, which is exactly what `markAiring` would have
     * recorded had the player got to the target on its own, and the console already reads it that way.
     *
     * **Everything in front goes, breaks and talk-over cues included.** A break sits where it does
     * because of the records either side of it, and the one before the target was written against a
     * record the listener is now not going to hear. A cue riding the target goes too, although it was
     * written for it: it is handed over by the director rather than the player, so keeping it would
     * need its hand-over re-run, and "jump to that record" means the record.
     *
     * A record only. A segment's words are about the records around it, so jumping straight into one
     * would air a back-announce for a record that was just skipped.
     */
    skipTo(itemId: string): SkipToResult {
        const index = this.itemList.findIndex(item => item.id === itemId);
        if (index < 0) return { result: refuse('not-found', 'that item is not in the running order'), dropped: [], held: false };

        const target = this.itemList[index]!;
        if (target.kind !== 'track') return { result: refuse('not-a-record', 'only a record can be skipped to'), dropped: [], held: false };
        if (target.state === 'airing') return { result: refuse('already-aired', 'that record is already on air'), dropped: [], held: false };
        if (target.state !== 'planned' && target.state !== 'handed') {
            return { result: refuse('already-aired', 'that record is not still to come'), dropped: [], held: false };
        }

        const dropped: StationLineupItem[] = [];
        let held = false;
        for (const item of this.itemList.slice(0, index)) {
            if (item.state !== 'planned' && item.state !== 'handed') continue;

            held ||= item.state === 'handed';
            item.state = 'skipped';
            dropped.push(item);
        }
        return { result: OK, dropped, held };
    }

    /**
     * Take records the station has been told not to play out of the order.
     *
     * The order half of a dislike reaching a broadcast that is already running. A dislike is an
     * instruction rather than a preference, and until this existed it was applied only where a
     * running order is BUILT — the catalog draw's own SQL, and `PickResolver.resolve` / `vet` — so
     * an order vetted at 07:32 went on playing what an operator forbade at 08:23. See
     * `DislikeVeto`, which decides WHICH items these are, and `catalog/rating.announce.ts`.
     *
     * **It reuses {@link remove} rather than marking**, which is what makes a forbidden break and a
     * forbidden beat behave: a record is spliced, a lone segment is marked `removed` so
     * `BreakPlanner` does not plant another one into the gap it left, and a beat takes its whole
     * production with it. The state is `removed` rather than `skipped` for the same reason a
     * console delete is: this is an operator cutting an item before its turn, arrived at through
     * the catalog instead of the running order, and it is not the station reaching an item and
     * passing over it.
     *
     * **A `handed` item is marked `skipped` rather than removed**, which is {@link skipTo}'s
     * asymmetry and has its reason: that line is with the player, so the caller has to retract the
     * queue behind this, and `removed` is excluded from {@link committedThrough}'s head — marking a
     * line the player is holding that way would leave the run of the order in front of the player
     * looking editable. What happened to it is that the station moved past it, which is what
     * `skipped` says.
     *
     * **The record on air is left alone** and reported instead. It is still going out until the
     * player is told otherwise, cutting it is the transport's half, and that waits out a boundary
     * where the mailbox must not. `markAiring` calls it `played` when the next record starts.
     *
     * Ids naming an item already played, skipped or gone are ignored rather than refused — the
     * caller judged a snapshot and the order has moved on, which is ordinary.
     *
     * @param itemIds - Every line the caller has judged forbidden, in any state.
     */
    veto(itemIds: readonly string[]): VetoResult {
        const forbidden = new Set(itemIds);
        const dropped: StationLineupItem[] = [];
        let held = false;
        let airing = false;

        // Over a copy, because `remove` splices the list this is walking.
        for (const item of [...this.itemList]) {
            if (!forbidden.has(item.id)) continue;

            if (item.state === 'airing') {
                airing = true;
            } else if (item.state === 'handed') {
                held = true;
                dropped.push(item);
                this.markSkipped(item.id);
            } else if (item.state === 'planned') {
                // Read before the call, since a spliced record is gone from the list afterwards and
                // the caller needs the row to retire a segment or name a record in the feed.
                dropped.push(item);
                this.remove(item.id);
            }
        }
        return { result: OK, dropped, held, airing };
    }

    /**
     * Shuffle the records not yet committed, and drop the breaks planted among them.
     *
     * Only the tail, because the head is already in the player's hands. Refuses a tail with
     * fewer than two RECORDS in it rather than reporting a shuffle that could not have changed
     * anything: the breaks are not what is being reordered.
     *
     * **A break is not shuffled with the records, it is dropped and planted again.** A break sits
     * where it does because of what is on either side of it — an interval of records since the last
     * one, a link naming the record it introduces — and carrying it along to a random new position
     * keeps none of that: the spacing it was planted for is gone and the words, if they had been
     * written, are about two records it no longer sits between. So the planned segments come out
     * here and `BreakPlanner` plants the shuffled tail on the commit pass that follows, which is the
     * same shape {@link replacePlanned} leaves behind and for the same reason. The planner counts
     * records since the last segment ALREADY in the order, so a tail with no segments in it is
     * exactly the state it is built to plant into.
     *
     * **What somebody else put there stays where it is** ({@link isPinned}), on {@link replacePlanned}'s
     * argument: the station's own records are shuffled into the slots its own records held, and a
     * request, its dedication, a production and whatever the operator added keep their positions.
     * Shuffling a request along with the rest used to land it anywhere in the hour, beside the next
     * request or a mixed-in record, which is exactly the spacing its placement exists to keep.
     *
     * **A smart shuffle programmes the result as well.** With {@link SmartShuffleOrder} the random
     * order is then split in two, keeping its randomness inside each half: records that have not
     * aired lately first, the ones that have behind them, so a listener who heard one yesterday
     * hears the rest of the hour before it. Each half is then artist-spaced, the second seeded with
     * the end of the first and the first with the head's last record, because two by one act back to
     * back is the most audible sign of a shuffle nobody programmed. Without it, this is the plain
     * shuffle it always was.
     *
     * @returns the items it dropped along with the outcome, because the caller has work to do on
     *   them: the segments among them own `deadair.segments` rows now describing a break that will
     *   never air.
     */
    shuffleRemaining(smart?: SmartShuffleOrder): ShuffleResult {
        const head = this.itemList.filter(item => item.state !== 'planned');
        const staysPut = this.staysPut();
        const tail = this.itemList.filter((item): item is StationLineupTrackItem => item.state === 'planned' && isTrackItem(item) && !staysPut(item));
        if (tail.length < 2) return { result: refuse('empty', 'there is nothing left to shuffle'), dropped: [] };

        for (let index = tail.length - 1; index > 0; index--) {
            const swap = Math.floor(Math.random() * (index + 1));
            [tail[index], tail[swap]] = [tail[swap]!, tail[index]!];
        }
        // The committed head keeps its own order and its place, which is the one thing a shuffle
        // must not touch: those items are already with the player.
        const { lines, dropped } = fillAround(
            this.itemList,
            smart === undefined ? tail : programmeShuffled(tail, smart, lastAiredArtistOf(head)),
            staysPut,
        );
        this.itemList = lines;
        return { result: OK, dropped: dropped.filter(item => !isTrackItem(item)) };
    }

    /**
     * Throw the unplayed tail away and put these records in its place.
     *
     * What a REPLAN is, as against a shuffle: the same hour in a different sequence is still the
     * same hour, and an operator who dislikes what is coming wants different records rather than
     * different order. The alternative before this was putting the station on air again, which ends
     * the broadcast and files the rest of the night under a new one.
     *
     * Everything not `planned` keeps its place, which is the same line {@link shuffleRemaining}
     * draws and for the same reason: the head is in the player's hands, and the past is the record
     * of what happened. So `handed`, `airing`, `played`, `skipped`, `unavailable` and `removed` all
     * survive untouched and the new records go behind them.
     *
     * Planned SEGMENTS go too, and this is deliberately not {@link remove}'s asymmetry. A record is
     * spliced there and a break is left as a `removed` mark, because `BreakPlanner` counts records
     * since the last segment already in the order and could not otherwise tell an operator's cut
     * from a slot it never planted into. Here the station's whole tail goes at once, so what the
     * planner walks is a run of records with no breaks of its own in it — exactly the state it is
     * built to plant into, and exactly what it should do with a tail nobody has ever talked over.
     *
     * **What somebody else put there stays where it is** ({@link isPinned}), and the new records fill
     * the slots the station's own records leave, in order, with the rest going on the end. A replan
     * is the operator asking the station to choose again, which says nothing about a listener's
     * request, a production or the record they added themselves; all of those used to go with the
     * rest, and a request then lapsed hours later as having left the running order. Slot for slot
     * rather than gathering the pinned items at the front, because a request was placed in a quiet
     * gap and a production at its hour, and both of those positions mean something.
     *
     * **So does the record a break in the player's hands has announced** ({@link staysPut}).
     *
     * @returns the items it dropped, because the caller has work to do on them: the segments among
     *   them own `deadair.segments` rows that are now describing a break that will never air.
     */
    replacePlanned(tracks: readonly RundownTrack[]): StationLineupItem[] {
        const { lines, dropped } = fillAround(this.itemList, tracks.map(toItem), this.staysPut());

        this.itemList = lines;
        return dropped;
    }

    /**
     * Replace everything still planned after a listener's request with records chosen to follow it.
     *
     * {@link replacePlanned}'s swap with a floor under it: lines up to and including the request
     * keep their places, as does anything after it the player already holds or somebody pinned, and
     * the station's own planned lines behind it go, segments included, for that method's reason. The
     * new records take their slots and then the end, stamped
     * {@link StationLineupTrackItem.followsRequestId}, so the gap rule keeps the next request from
     * splitting the run.
     *
     * Refused (`undefined`) when the request is no longer going to be heard, and when a later
     * request already sits behind it. The second cannot happen through {@link insertRequested},
     * which always places a request after the last one, so the run that would follow it now
     * belongs to the newer request and its own job.
     *
     * @returns the items it dropped, for {@link replacePlanned}'s reason.
     */
    followRequest(requestId: string, tracks: readonly RundownTrack[]): StationLineupItem[] | undefined {
        const at = this.itemList.findIndex(item => item.kind === 'track' && item.requestId === requestId);
        const anchor = this.itemList[at];
        if (anchor === undefined || anchor.state === 'removed' || anchor.state === 'skipped' || anchor.state === 'unavailable') return undefined;

        const behind = this.itemList.slice(at + 1);
        if (behind.some(item => item.kind === 'track' && item.requestId !== undefined)) return undefined;

        const following = tracks.map((track): StationLineupTrackItem => ({
            id: randomUUID(),
            kind: 'track',
            state: 'planned',
            track,
            followsRequestId: requestId,
            pinned: true,
        }));
        // Asked of the WHOLE order, not of `behind`: the break that made the promise sits in front of
        // the request, and only the order can see both of them.
        const { lines, dropped } = fillAround(behind, following, this.staysPut());
        this.itemList = [...this.itemList.slice(0, at + 1), ...lines];
        return dropped;
    }

    /**
     * What a replan, a shuffle or a request's follow-on has to leave where it is, as a predicate
     * over this order as it stands now.
     *
     * Everything {@link isPinned}, and the first record after any break the player already holds
     * ({@link nextTrackAfter}, so it is the record a "coming up" names). That record is `planned`,
     * so it used to go with the rest of the tail while the break in front of it kept its place, and
     * the station then said "coming up, X" and played something else. The claim check cannot catch
     * it: it runs at hand-over, and the break was handed with a claim that was true at the time.
     * Measured on 2026-10-10: a break naming "No One Knows" was handed when the record before it
     * started, a shuffle and a request's follow-on dropped "No One Knows" while that record played,
     * and the break aired its promise in front of a different record.
     *
     * Keeping the record rather than retracting the break, because a handed break may be seconds
     * from air or already airing, a retraction throws away what the player has fetched, and the
     * promise is cheap to keep: one record holds its slot, and everything behind it is still the
     * operator's to change. The order cannot see a break's words, so it keeps the record after
     * every held break rather than only after one that named it; for a break that claimed nothing
     * that costs one record its turn in a shuffle, and nothing else. A talk-over cue is not such a
     * break: it reaches the player with its record, never ahead of it.
     */
    staysPut(): (item: StationLineupItem) => boolean {
        const promised = new Set<string>();
        for (const item of this.itemList) {
            const next = this.promisedBy(item.id);
            if (next?.state === 'planned') promised.add(next.id);
        }
        return item => isPinned(item) || promised.has(item.id);
    }

    /**
     * The record a break in the player's hands has announced and that has not started yet, or
     * `undefined` when this line has promised nothing still to keep.
     *
     * The question {@link staysPut} asks of every held break, asked of one: the line has to be a
     * segment the player holds or is airing, and the promise is the next record after it
     * ({@link nextTrackAfter}), while that record is still `planned` or `handed`. Once it is airing
     * the promise has been kept. A changeover asks it of the break on air, because `putOnAir`
     * retracts the whole order and nothing of the outgoing one survives it to be kept put.
     *
     * A talk-over cue promises nothing here: it is marked handed when the director attaches it to
     * the record's prepared form, and its audio reaches the player only WITH that record. While the
     * record is `planned` nothing has been promised to anybody, and moving it is `forgetStranded`'s
     * case.
     */
    promisedBy(itemId: string): StationLineupTrackItem | undefined {
        const item = this.itemList.find(line => line.id === itemId);
        if (item?.kind !== 'segment' || (item.state !== 'handed' && item.state !== 'airing')) return undefined;
        if (item.over !== undefined) return undefined;

        const next = this.nextTrackAfter(item.id);
        return next?.state === 'planned' || next?.state === 'handed' ? next : undefined;
    }

    /** Empty it. What is on air is the transport's business, not this one's. */
    clear(): void {
        this.itemList = [];
    }

    /**
     * Play the whole thing again: what `on_end: 'repeat'` does.
     *
     * Everything heard or passed over goes back to `planned`, which is what wrapping
     * IS here. The old `Lineup` did this by moving an integer back to zero and taking
     * care never to compact a setlist, because the played prefix it was about to drop
     * was the programme.
     */
    resetPlayed(): number {
        let count = 0;
        for (const item of this.itemList) {
            if (!isPast(item.state)) continue;
            item.state = 'planned';
            count += 1;
        }
        return count;
    }

    /**
     * Drop all but the last {@link MAX_PLAYED_KEPT} items that are behind us.
     *
     * Called by whoever persists, not by an edit: it is housekeeping about how much
     * history the document carries rather than a change to the running order. Never
     * for a `setlist`, whose past is what it is about to replay, nor for an order
     * told `on_end: 'repeat'`, whose past is what `resetPlayed` needs to replay too.
     *
     * @returns how many were dropped, for a log line.
     */
    trimPast(keep = MAX_PLAYED_KEPT): number {
        if (this.mode === 'setlist' || this.onEnd === 'repeat') return 0;

        const past = this.itemList.filter(item => isPast(item.state));
        if (past.length <= keep) return 0;

        const dropping = new Set(past.slice(0, past.length - keep).map(item => item.id));
        this.itemList = this.itemList.filter(item => !dropping.has(item.id));
        return dropping.size;
    }

    // ── internals ──────────────────────────────────────────────────────────────

    /**
     * Where the record the dedication at `index` was said for sits, or -1 when it is not the next
     * thing that will be heard after it.
     *
     * The next line that will actually air, so a break already cut or passed over between the two
     * does not count as coming between them. That line has to be the record itself, still to come:
     * one that is `skipped`, `unavailable` or `removed` will never follow the words.
     */
    private dedicatedRecordIndex(index: number): number {
        const dedication = this.itemList[index];
        if (dedication === undefined || !isDedication(dedication)) return -1;

        for (let at = index + 1; at < this.itemList.length; at++) {
            const line = this.itemList[at]!;
            if (!willAir(line)) continue;
            if (line.kind !== 'track') return -1;
            const own = dedication.dedicates === undefined ? line.requestId !== undefined : line.id === dedication.dedicates;
            return own ? at : -1;
        }
        return -1;
    }

    /**
     * The positions of a dedication and its record, when the item at `index` is either half of a pair
     * that still holds.
     */
    private pairAt(index: number): [number, number] | undefined {
        const item = this.itemList[index]!;
        if (isDedication(item)) {
            const record = this.dedicatedRecordIndex(index);
            return record < 0 ? undefined : [index, record];
        }
        if (item.kind !== 'track') return undefined;

        for (let at = index - 1; at >= 0; at--) {
            if (!willAir(this.itemList[at]!)) continue;
            return this.dedicatedRecordIndex(at) === index ? [at, index] : undefined;
        }
        return undefined;
    }

    /**
     * An insert position moved off the back of a dedication, so nothing is ever put between a
     * dedication and its record.
     *
     * In front of the dedication when it is still `planned`, which keeps the insert as near the head
     * as the caller asked for. Behind the record when the dedication is already with the player,
     * because the player will air the words next and nothing can go in front of them now. Any other
     * position is returned as it was.
     */
    private outsidePair(index: number): number {
        for (let at = index - 1; at >= 0; at--) {
            const line = this.itemList[at]!;
            if (!willAir(line)) continue;

            const record = this.dedicatedRecordIndex(at);
            if (record < index) return index;
            return line.state === 'planned' ? at : record + 1;
        }
        return index;
    }

    /** Move one item between two states, and say whether it was in the first one. */
    private transition(itemId: string, from: StationLineupItemState, to: StationLineupItemState): boolean {
        const item = this.itemList.find(candidate => candidate.id === itemId);
        if (item?.state !== from) return false;

        item.state = to;
        return true;
    }
}

const toItem = (track: RundownTrack): StationLineupItem => ({ id: randomUUID(), kind: 'track', state: 'planned', track });

/**
 * Lay new records into an order, around everything a replan has to leave alone.
 *
 * Anything not `planned` keeps its place, because the player holds it or it is the record of what
 * happened, and so does anything `staysPut` names: what {@link isPinned} names, and the record a held
 * break has announced. Every other planned line goes; a record's slot is taken by the next new record,
 * a segment's is not (the planner plants into the result afresh), and whatever new records are left
 * over go on the end.
 */
const fillAround = (
    lines: readonly StationLineupItem[],
    fresh: readonly StationLineupItem[],
    staysPut: (item: StationLineupItem) => boolean,
): { lines: StationLineupItem[]; dropped: StationLineupItem[] } => {
    const kept: StationLineupItem[] = [];
    const dropped: StationLineupItem[] = [];
    let next = 0;

    for (const line of lines) {
        if (line.state !== 'planned' || staysPut(line)) {
            kept.push(line);
            continue;
        }
        dropped.push(line);
        if (line.kind === 'track' && next < fresh.length) kept.push(fresh[next++]!);
    }
    return { lines: [...kept, ...fresh.slice(next)], dropped };
};

/**
 * Whether a replan or a shuffle has to leave this item where it is.
 *
 * What a replan is FOR is the station choosing again, so everything the station chose is fair game.
 * What somebody else put there is not: a listener's request and the words dedicating it, the records
 * a request show chose to follow it, a production (whose row is marked aired the moment it is
 * planted, so dropping it loses the episode), a break somebody asked for, and anything the operator
 * added by hand. Every one of those used to go with the rest of the planned tail, and a request then
 * lapsed three hours later as having "left the running order".
 *
 * Read off the markers those items already carried as well as {@link StationLineupLine.pinned}, so an
 * order written before the flag existed still keeps them across a restart.
 */
export const isPinned = (item: StationLineupItem): boolean => {
    if (item.pinned === true) return true;
    if (item.kind === 'track') return item.requestId !== undefined || item.followsRequestId !== undefined;
    return item.groupId !== undefined || isDedication(item);
};

/**
 * Whether this line is a listener's dedication.
 *
 * `DEDICATION_KIND` in `dedication.writer.ts`, spelled out rather than imported: that module pulls the
 * break writers in, and the running order has no business depending on them.
 */
const isDedication = (item: StationLineupItem): item is StationLineupSegmentItem => item.kind === 'segment' && item.segmentKind === 'dedication';

/**
 * Whether a listener's request may take this line's place: a planned break or ident the station
 * chose for itself, standing alone. See {@link GIVES_WAY_TO_A_REQUEST}.
 *
 * Never one somebody put there (`pinned`), a beat of a production (`groupId`), a cue riding the
 * record after it (`over`), a dedication (`dedicates`), or anything that knows how long it runs
 * (`durationMs`, which only somebody else's programme carries).
 */
const givesWayToARequest = (line: StationLineupItem): line is StationLineupSegmentItem =>
    line.kind === 'segment' &&
    line.state === 'planned' &&
    line.pinned !== true &&
    line.groupId === undefined &&
    line.over === undefined &&
    line.dedicates === undefined &&
    line.durationMs === undefined &&
    GIVES_WAY_TO_A_REQUEST.has(line.segmentKind ?? 'talkbreak');

/**
 * Whether a quiet spell takes this line out of the order: a break the station planted for itself,
 * not yet handed to the player.
 *
 * Wider than {@link givesWayToARequest} by one thing, the KIND: a request only takes the place of a
 * talk break, an ident or a jingle, while a quiet spell is the station not talking at all, so a
 * bulletin goes too. Narrower in nothing else: never one somebody put there (`pinned`), a beat of a
 * production (`groupId`), a dedication (`dedicates`), or somebody else's programme (`durationMs`).
 * A cue riding a record (`over`) is the station talking and goes with the rest.
 */
const withdrawnWhenQuiet = (line: StationLineupItem): line is StationLineupSegmentItem =>
    line.kind === 'segment' &&
    line.state === 'planned' &&
    line.pinned !== true &&
    line.groupId === undefined &&
    line.dedicates === undefined &&
    line.durationMs === undefined &&
    line.segmentKind !== 'dedication';

/** Whether a line can still be heard: not cut, not passed over, not given up on for want of audio. */
const willAir = (item: StationLineupItem): boolean => item.state !== 'removed' && item.state !== 'skipped' && item.state !== 'unavailable';

/** Narrow an item to the records, for anything that reasons about what the station is PLAYING. */
export const isTrackItem = (item: StationLineupItem): item is StationLineupTrackItem => item.kind === 'track';

/**
 * A shuffled tail, programmed: what has not aired lately in front, what has behind, each half
 * artist-spaced. The order inside each half is the random one it arrived in, except where spacing
 * has to move a record.
 *
 * Keyed on the lead `artist` and never `artists`, as `play_history` and every rotation rule are:
 * the keys here have to match the history's byte for byte or nothing counts as recent.
 */
const programmeShuffled = (tail: readonly StationLineupTrackItem[], smart: SmartShuffleOrder, seed: string | undefined): StationLineupTrackItem[] => {
    const keyed = tail.map(item => ({
        item,
        songKey: songKey(item.track.title, [item.track.artist]),
        artistKey: artistKey([item.track.artist]),
        creditKey: creditKey(item.track.artist),
    }));
    const fresh = spaceArtists(
        keyed.filter(entry => !smart.recentSongKeys.has(entry.songKey)),
        seed,
    );
    const stale = spaceArtists(
        keyed.filter(entry => smart.recentSongKeys.has(entry.songKey)),
        fresh.at(-1)?.creditKey ?? seed,
    );
    return [...fresh, ...stale].map(entry => entry.item);
};

/**
 * The artist of the last record the player has, or has had, from the head: what the shuffled tail
 * will follow on air. Removed, skipped and unavailable records never aired, so they are not what the
 * tail follows.
 */
const lastAiredArtistOf = (head: readonly StationLineupItem[]): string | undefined => {
    const last = head
        .filter(isTrackItem)
        .filter(item => item.state === 'handed' || item.state === 'airing' || item.state === 'played')
        .at(-1);
    return last === undefined ? undefined : creditKey(last.track.artist);
};
