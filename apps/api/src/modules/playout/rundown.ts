import { Injectable } from 'injectkit';
import { Logger } from '@maroonedsoftware/logger';
import { RENDER_PLUGIN_ID } from '#modules/render/segment.source.js';
import { Epoch } from '#modules/shared/epoch.js';
import type { AlignableRecord } from './beat.align.js';
import type { LiveOrder } from './live.order.js';
import { heldBy, type QueueStatus } from './liquidsoap.control.js';
import { TrackResolver } from './playout.capability.js';
import { errorText } from '#modules/shared/error.text.js';

/**
 * The reconciler between the station's running order and the player: what has been
 * handed over, what is actually airing, and what the player turns out not to be
 * holding after all.
 *
 * **It is not a list.** It used to hold one — `queue`, `served` and `airing` were a second copy of
 * the order, minted per play — and that second copy was the last place the two-jobs split survived.
 * There is ONE ordered list now, the director's {@link LiveOrder}, and an item's position in it IS
 * its state. See `docs/internals/director.md` § "Who owns the running order".
 *
 * The distinction the whole class is still built around is that **handing an item
 * to the player is not the same as it airing**. Liquidsoap resolves (and, for an
 * http uri, downloads) the next request while the previous one is still playing, so
 * at any moment one item is on air and one is already fetched behind it. An app that
 * treats "just handed over" as "now playing" is a full item ahead of the listener,
 * which is wrong for now-playing, for play history, and for anything that ever needs
 * to time a DJ break. `handed` and `airing` are two states, and only the player can
 * perform the second transition: either by the `on_track` notify ({@link markAired})
 * or by a reading of its queue ({@link reconcile}).
 *
 * What it keeps of its own is bookkeeping the order has no business holding: the
 * playable form of each item ({@link prepared}), when each was handed over, and the
 * playhead. All of it is memory, all of it is rebuilt in seconds, and none of it is
 * the running order.
 *
 * **Item ids are the order's own**, which is what makes a restart recoverable: the
 * app comes back, reads the row, and recognises the item Liquidsoap is still airing
 * instead of standing its clock down over an id it has never seen.
 */

/**
 * How long a record cut short for a hard marker takes to fade out, ending exactly where it was cut.
 *
 * Long enough to be heard as a fade rather than a cut (a DJ's fader takes about this long), short enough
 * that the cut point can be chosen to the second without the fade starting audibly early. `radio.liq`
 * holds no copy of it: the mixer reads the length off the record's own end buffer, which is stamped with it.
 */
export const CUT_FADE_MS = 3_000;

export interface RundownItem {
    /**
     * The running order's own id for this item: the one stored in
     * `station_lineup.items`, the one that rides through Liquidsoap on the
     * annotation, and the one that comes back on the player's readings.
     *
     * It used to be minted here, per play, which left nothing able to answer "which
     * item is the listener actually on" across a restart — so the app could not name
     * what the player was producing and stood the clock down instead.
     */
    id: string;
    /**
     * Identity is `pluginId` + `externalId`, which is deliberately the key of
     * `deadair.track_sources (plugin_id, external_id)` — so what aired can be
     * joined back to a canonical catalog track without reshaping the item.
     */
    pluginId: string;
    externalId: string;
    title: string;
    /**
     * The credit as written on the release, for DISPLAY: "USHER, Lil Jon, Ludacris".
     *
     * Never what identity is taken from — see {@link artist}. It is a list because a provider
     * gives one, and it is joined back into a line wherever it is shown; nothing may read
     * `artists[0]` as the lead, because half the producers here have only ever had the credit
     * as a single string and put it in a one-element array.
     */
    artists: string[];
    /**
     * The LEAD artist, and the only thing identity is ever taken from.
     *
     * Its own field because the alternative was an invariant nobody could enforce. `artists[0]`
     * was documented as the lead in three places and was one wherever the item came from a
     * playlist, while every item a generator produced carried the whole credit line as a single
     * element — so `artistKey` keyed "Drake, Wizkid, Kyla" as one artist, the repeat window and
     * the artist cooldown could never match a collaboration written by `play_history`, and the
     * scrobbler sent a credit line as an artist name. None of it was visible: the only symptom
     * of a rotation rule that never matches is a station that repeats itself.
     *
     * Empty for an item that has no artist at all (a segment's placeholder), which every reader
     * already handles: `artistKey('')` is the empty key, which no history row can match.
     */
    artist: string;
    durationMs?: number;
    album?: string;
    /**
     * Cover art, as the station's own `art/` path and never anything else. Absent while the station
     * does not hold the cover, which is what lets every reader show it to a listener as it stands.
     */
    artworkUrl?: string;
    /**
     * The provider's own cover URL, for a record whose cover the station did not yet hold when the
     * item was built. SERVER-ONLY: it may carry a credential (a Subsonic `getCoverArt` link holds the
     * operator's user and token), so nothing that answers a request or feeds the mount may copy it
     * out. It exists so `CoverResolver` can turn it into the station's `art/` path the moment the
     * cache job lands, rather than the record wearing the logo for its whole length. See
     * `listenerCover` in `annotate.ts`.
     */
    coverSourceUrl?: string;
    year?: number;
    /**
     * The canonical `deadair.tracks` id, when the catalog holds this track.
     *
     * Separate from the identity above rather than replacing it, because the two
     * answer different questions and only one of them can play audio: `pluginId` +
     * `externalId` is the copy a provider will actually serve, while this is the
     * work itself. Absent for anything the catalog has never seen, which is an
     * ordinary state and not a failure — a station can air a track it has not
     * ingested.
     */
    trackId?: string;
    /**
     * Somebody else's programme, carried whole: an episode of a podcast the station fetched, rather
     * than something the station said.
     *
     * It still comes from the station's own store as a segment, so it is still spoken audio to the
     * mixer (never faded into, the speech compressor) and still out of the play history. What differs
     * is everything a listener sees and the level it is corrected to: its title is the episode's own
     * and its artist the show's rather than the station's name, and its gain assumes a programme
     * somebody MASTERED rather than the station's quiet speech engine, and holds a boost under its
     * peak as a record's is (unless {@link stationVoiced}). See `programmeGainFor`.
     *
     * Absent on every other item, which is every item there was before this existed.
     */
    programme?: boolean;
    /**
     * A programme the station SPOKE, through its own speech engine, rather than one it fetched: a
     * narration. Set only beside `programme`, and only by `programmeRundownTrack`.
     *
     * It changes one thing, the peak cap on the gain. Somebody else's programme is a master and its
     * boost is held to the headroom its peak leaves, as a record's is; the station's own voice is not,
     * on `speechGainFor`'s argument. See `programmeGainFor`. Absent means mastered, the safe reading,
     * so a new kind of programme that forgets it is capped rather than boosted blind.
     */
    stationVoiced?: boolean;
    /**
     * What a LISTENER may be told this break is, where its writer was willing to say.
     *
     * A SNAPSHOT of `segments.listener_label`, taken when the item was resolved, like `durationMs`
     * and `artworkUrl` beside it. Absent on a record, on a programme (which has a real title of its
     * own) and on every break whose writer offered none, which is the ordinary case and not a fault:
     * the mount then carries the station's name exactly as it always has. See `listenerLine` in
     * `annotate.ts`.
     */
    listenerLabel?: string;
    /**
     * Something the station means to SAY over this item, rather than after it.
     *
     * Opaque here, exactly as `trackId` is: the rundown neither reads it nor acts
     * on it, it only carries it from the director (which knows an item asked for a
     * talk-over) to the pusher (which arms the cue at the moment it hands this item
     * to the player). Nothing about the running order changes — a talk-over segment
     * is never handed to the player, because it is heard ALONGSIDE a record rather
     * than between two.
     *
     * Armed at hand-over rather than at commit for a reason: `radio.liq` holds one
     * cue at a time, and the director prepares several items at once, so arming at
     * commit would have two cues overwrite each other. The pusher hands items over
     * one at a time.
     */
    voice?: {
        segmentId: string;
        atMs: number;
        /**
         * The duck's ramp the director timed this cue against, sent with the arm so `radio.liq` fires
         * it on the same one. Absent only on a fixture, and then the mixer's own `DUCK_FADE_MS` applies.
         */
        duckFadeMs?: number;
        loudnessLufs?: number;
        /**
         * The running order's own id for the cue's OWN item — the talk-over segment
         * itself, not the record it rides. `pending.itemId` in `DirectorService.toPlayerItems`,
         * carried through so that once the record is on air, {@link Rundown.reconcile} can name
         * which lineup item the mixer's reading is reporting on and settle it with
         * `LiveOrder.markSpokenOver` rather than leaving it to the boundary sweep.
         *
         * Absent only ever means a fixture built without it: every voice the director
         * itself attaches carries one, since `pending.itemId` is set the same moment the
         * voice is. A voice with no `itemId` simply cannot be settled from a reading and
         * falls back to the boundary sweep, exactly as before this existed.
         */
        itemId?: string;
        /**
         * The cue is said over this record's END rather than its start (`talk.out.ts`), so the
         * boundary after it is a hard join whatever the measurement would blend: the talk-over owns
         * those seconds. Read by `annotate.ts`.
         */
        endOf?: true;
    };

    /**
     * Where the audio actually starts and stops in the file, in milliseconds.
     *
     * A SNAPSHOT taken when the item was resolved, exactly like `durationMs` and
     * `artworkUrl` beside it, rather than something read at hand-over. The
     * measurement lives in `deadair.track_analysis` and this is a copy of it.
     *
     * A copy can be STALE, and this one was, for as long as it was only ever taken
     * once: analysis runs on an hourly cron over a handful of tracks, so a record
     * ingested into a long order is routinely resolved before anything has measured
     * it, and it then aired untrimmed and unlevelled for the whole life of that order
     * however many hours it waited. The argument for leaving it — that a lineup is
     * consumed rather than kept — holds for a short order and quietly stops holding
     * for the long ones `onEnd: 'extend'` produces. So the snapshot is RETAKEN as a
     * record's slot approaches: `DirectorService.remeasure` over the warm window, and
     * `StationLineup.remeasure` applies it. Still a copy, and still absent whenever
     * nothing has measured the record yet.
     *
     * All FOUR are absent together or present together, and absent is ordinary —
     * an unmeasured track, an incomplete measurement, or one from a schema version
     * this station no longer reads. Nothing downstream may treat their absence
     * as a fault.
     *
     * The outer two are where the player is told to start and stop reading; see
     * `annotate.ts`. The inner two are lengths rather than positions in practice —
     * `intro = introEndMs - cueInMs` and `outro = cueOutMs - outroStartMs` — and
     * they are what a blend between two records is sized from; see `crossfade.ts`.
     * Neither length is stored, here or in the measurement, because a stored
     * derivation is a second thing that can disagree with the first.
     */
    cueInMs?: number;
    introEndMs?: number;
    outroStartMs?: number;
    cueOutMs?: number;
    /**
     * Where the director has cut this record short, as a position in the file in milliseconds, so the
     * player stops reading there rather than at `cueOutMs` and fades the last {@link CUT_FADE_MS} out.
     *
     * Set only for a record in the way of a hard marker (`clock_bands.hard`): the time the marker is
     * due falls inside it, and the marker cannot wait. Absent is every other record, which plays to its
     * own end. A cut at or past where the record ends anyway, or at or before where it starts, is not a
     * cut and is ignored; see `playedCues` in `annotate.ts`.
     */
    cutAtMs?: number;
    /**
     * The instant, as epoch milliseconds, this record has to have finished by, because a HARD marker
     * airs right after it at that time (`clock_bands.hard`). The director sets it when it prepares the
     * record; the pusher turns it into {@link cutAtMs} as it hands the record over, against when the
     * item on air actually started and how long it runs (`end.by.ts`). Absent on every other record.
     */
    endBy?: number;
    /**
     * This item is a FILL: a recording that exists to take up the time before a hard marker the order
     * reached early, so it is cut at {@link endBy} however little of it that leaves, down to almost
     * nothing when the order has caught up, and never played whole. A record is never a fill.
     */
    fill?: true;

    /**
     * How loud the record is, and how close it already runs to its ceiling.
     *
     * The same snapshot the cue points above are, taken from the same
     * measurement, and absent on the same terms. What it is FOR is one number on
     * the annotation: see `gain.ts`, which turns these into a static gain, and
     * `annotate.ts`, which stamps it.
     *
     * The measurements are carried rather than the gain computed from them,
     * because the station's target is a live setting and the gain is not a fact
     * about the record. An operator who moves the target hears it on the next
     * item handed over rather than on the next running order built.
     */
    loudnessLufs?: number;
    truePeakDb?: number;
    samplePeakDb?: number;

    /**
     * The record's pulse, as the sidecar measured it: its tempo, how far to trust that, and where
     * its bars start near each end.
     *
     * The same snapshot the cue points are, retaken on the same terms, and absent on more of them:
     * a record measured before the tracker ran, one it gave no answer for (spoken, free time, past
     * 220), and every record with no cue points, since a bar line is only of use beside them. What it
     * is FOR is lining up a blend; see `beat.align.ts`. Never filled from a tag's or a provider's
     * tempo, which is a different claim.
     *
     * `downbeats` holds only the bar lines near the cue in and the cue out, in milliseconds into the
     * file, because that is all a blend reads and the whole list is several hundred numbers on every
     * item of a long order. See `beatsOf` in `track.measurement.ts`.
     */
    bpm?: number;
    beatConfidence?: number;
    downbeats?: number[];

    /**
     * Where a published chart placed this record, when a chart is why it is here.
     *
     * Set when the item is resolved from a chart pick and never updated, on `requestId`'s rule: it
     * is a fact about the edition the station read, and a chart that moves on afterwards does not
     * move a record already in the order. Absent on every record a chart did not name, which is
     * every record there was before this existed. Opaque to the rundown, as `trackId` is: what
     * reads it is the break writer, so a presenter can say where the record stands.
     */
    chart?: ChartPlacing;
    /**
     * How this record connects to the one before it on a route between two artists, said as a fact a
     * presenter can use: "Gorillaz and Blur are credited together on "Shared Song"". `fromSongKey` is
     * the record it was planned to follow, so a break only says it while that record really is the one
     * before (an edit or a skip can come between). Set when the route is put on air, never updated.
     */
    link?: { fromSongKey: string; reason: string };
    /**
     * Drawn as a deep cut: an album track off an album the operator likes, not aired here in the
     * history the rotation reads. Set on {@link chart}'s rule and read by the break writer only.
     */
    deepCut?: true;
    /**
     * Why the model picked it, in its own words, when the operator asked it to say
     * (`llm.setReasons`). Set on {@link chart}'s rule, written to the as-run log when it airs, and
     * read by nothing else: no rule, no break and nothing sent outside the station.
     */
    pickedBecause?: string;
}

/**
 * A record's place on a published chart, as the edition the station read gave it.
 *
 * Integers and a string, so it rides `station_lineup.items` as jsonb with nothing to convert.
 * `peak` and `weeksOn` are optional because the plugin SDK's `ChartEntry` makes them so: most
 * sources publish a rank and nothing else.
 */
export interface ChartPlacing {
    /** 1-based position in that edition. */
    rank: number;
    /** What the chart is called, "Billboard Hot 100". Absent when the menu could not be read. */
    name?: string;
    /** Best position the record has reached, where the source tracks it. */
    peak?: number;
    /** How many editions it has appeared in, where the source tracks it. */
    weeksOn?: number;
    /** Its position in the edition before, where the source tracks it and the record was on it. */
    lastWeek?: number;
    /**
     * Why the station's OWN chart placed it: what the record did here over the time that chart
     * covers. Only `StationChartSource` sets it, and `ChartsService` strips it off anything a plugin
     * answers, so a placing carrying it is a claim the station's own history makes.
     */
    station?: StationChartRecord;
}

/** What a record did on this station over the time the station's own chart covers. */
export interface StationChartRecord {
    /** How many times it aired. */
    plays: number;
    /** How many listener requests were made for it, the declined ones left out. */
    requests: number;
    /** Whether the station likes it, at track, release or artist level. */
    liked: boolean;
}

/** An item handed over, with the URL the player was told to fetch. */
/** A record the director has named but not prepared. See {@link Rundown.setFollowing}. */
export type FollowingRecord = AlignableRecord & { id: string };

export interface PulledItem {
    item: RundownItem;
    url: string;
    /**
     * The cue to arm alongside it, resolved to something the player can fetch.
     *
     * `loudnessLufs` travels with it for the same reason the item's own does: a talk-over never
     * becomes a player item, so the annotations on the record it rides over say nothing about it,
     * and this is the only route by which what the segment MEASURED reaches the thing that stamps
     * its gain. Absent for an unmeasured segment, which `speechGainFor` reads as an assumed level.
     */
    voice?: { url: string; atMs: number; duckFadeMs?: number; loudnessLufs?: number };
    /**
     * What the running order says comes after it, when anything does.
     *
     * Peeked here rather than looked up by the caller because this is the thing
     * that knows the order, and peeked from the ORDER rather than from the
     * player's queue: the player is holding items that were handed over earlier,
     * so asking it what comes next answers a question about the past. The order
     * knows the successor for every item except the tail of what has been
     * planned.
     *
     * A promise rather than a fact, and the two ways it comes apart are both
     * ordinary. The successor can be skipped after this (nothing could resolve
     * its audio), and it can change before it airs. It is usually one the director
     * has not prepared yet, which is why it comes through {@link Rundown.setFollowing}
     * as well. Everything reading it has to have a defined answer for absent; see
     * `crossfade.ts` and `beat.align.ts`, which treat it as a hard join.
     *
     * Its `id` is what a blend lined up against it is remembered by, so the far side of that boundary
     * is only moved onto its downbeat when it really is the record that comes next.
     */
    next?: AlignableRecord & { id?: string };
}

/**
 * How long a handed-over item may be unaccounted for before the rundown believes
 * the push was lost.
 *
 * The two ways of being wrong are still not symmetrical. Too short and an item still resolving is
 * offered again and airs twice, which is audible and wrong. Too long and a genuinely lost push is
 * recovered late — during which the item on air is still playing, so nothing is heard at all.
 *
 * It was fifteen seconds, sized for a resolve that meant a Spotify track coming through the shim,
 * decrypted from the CDN. That is not what a resolve is any more: a record is not committed until
 * its audio is on this machine (the bytes-before-air rule), so what Liquidsoap does with a pushed
 * uri is a loopback GET of a local file. Five seconds is generous for that and still an order of
 * magnitude above what it should take.
 *
 * **It was reasoned rather than measured, and the live station measured it too short.** On
 * 2026-10-02 pushed records stayed out of `queued` for longer than five seconds while Liquidsoap
 * downloaded them, three times in one afternoon. Each one was called lost and pushed again, and the
 * duplicate then made the player look as if it held a stranger's queue, so `PlayoutPusher.reclaim`
 * flushed the station's own records. Why a loopback GET took that long is not known.
 *
 * So this is now a FALLBACK. `radio.liq` reports `resolving`, the requests it is downloading, and
 * {@link heldBy} adds them to `queued`, so an item mid-download is counted rather than waited for.
 * The grace only does real work against an older script that does not report it, and against a
 * genuinely lost push, where five seconds is still the right time to give up.
 *
 * It is counted from the first reading that missed the item (`Rundown.missingSince`), not from
 * the hand-over: a reading on a track boundary misses the item the player is starting, and an
 * item handed a whole record earlier had always outlasted a grace counted from the hand-over.
 */
const RESOLVE_GRACE_MS = 5_000;

/**
 * How many times an item may be handed to the player and come back unheard before
 * the station gives up on it.
 *
 * Without a ceiling this is an infinite loop, and it is the loop that turned a
 * Spotify outage into a station that cycled silently for a day instead of failing.
 * An item the player cannot fetch — a refusing upstream, a 502 from the track
 * fetcher, audio that has gone from the provider — is lost, reclaimed, offered
 * again, and lost again, forever, because nothing here counts. Meanwhile
 * {@link next} only skips what IT could not resolve, and a URL that resolves fine
 * and then fails when the player pulls it never reaches that check.
 *
 * Three, because the two failures this has to tell apart look identical from here.
 * A player that restarted drops everything it was holding at once and genuinely
 * should be given those items again; an item that cannot be fetched fails the same
 * way every time. Retrying twice costs a few seconds and recovers the first;
 * refusing to retry forever is what stops the second becoming silence. It is
 * deliberately not 1: a single lost push is the common, recoverable case.
 *
 * **It STAYS at three now that a record's audio is local before it is committed**, and the reason
 * is worth stating because the obvious reading is that this ceiling was about unfetchable audio and
 * can now go. It was never only that. The case it still covers is a Liquidsoap that restarted and
 * silently dropped everything it was holding, which is not an audio-availability fact and is not
 * addressed by the bytes being on disk.
 */
const MAX_HAND_OVERS = 3;

/** What is on air, as far as the player has told us. */
export interface NowPlaying {
    item: RundownItem;
    /** Epoch millis when it went on air, as observed here. */
    startedAt: number;
    /**
     * Milliseconds left, when the decoder last said. Taken at face value and
     * only ever displayed: nothing schedules against it, which is what makes a
     * jumpy reading cosmetic here rather than something that could take a track
     * off air early.
     */
    remainingMs?: number;
}

/**
 * The programme on air, as a listener would be told it: what the broadcast is called and who
 * presents it, by the name they go by on air. See {@link Rundown.broadcast}.
 */
export interface RundownBroadcast {
    name: string;
    /** The host's own on-air name. Absent when the persona has none, or none was ever read. */
    host?: string;
    /** Where the host's portrait is served, as a path under the API root. Absent when their persona has none. */
    hostArtUrl?: string;
    /** What the show is, for listeners, from its schedule slot. Absent when there is none to give. */
    description?: string;
}

/** The fields of a rundown item that come from a plugin's catalog. */
export type RundownTrack = Omit<RundownItem, 'id'>;

/** The airing item's bookkeeping: which one, and when the playhead was last measured. */
/** A talk-over cue the mixer said it spoke. See {@link Rundown.onSpokenOver}. */
export interface SpokenOverCue {
    /** The running order's own id for the cue's item, the link itself. */
    itemId: string;
    /** The segment that was spoken. */
    segmentId: string;
    /** The record it was spoken over. */
    carrierId: string;
    /**
     * When it started, in epoch milliseconds, on the clock {@link Rundown.onAired} reports a record's
     * start on: that record's start plus the cue's offset into it. Not the moment the reading arrived,
     * which lags the first word by up to a tick, and not the mixer's own heard clock, which runs behind
     * the queue's by the cross's buffer and would put the link after the record it was said over.
     */
    at: number;
}

interface AiringItem {
    id: string;
    startedAt: number;
    remainingMs?: number;
    observedAt: number;
}

@Injectable()
export class Rundown {
    /**
     * The running order, once the director has one to attach.
     *
     * Absent before boot has finished and after a shutdown, and everything here
     * answers emptily for that rather than throwing: the pusher's loop runs on a
     * timer that starts before the director's `ready`.
     */
    private order?: LiveOrder;
    /**
     * Each item in the form the player can actually be handed.
     *
     * The one thing the order genuinely cannot hold. A record carries everything it
     * needs, but a segment is a REFERENCE — `deadair.segments` owns its label, its
     * state and its audio — and copying any of that into a document rewritten on a
     * throttle would air a segment under whatever it used to be called. So the
     * director resolves the next few items into this map, and a copy that lives for
     * seconds is allowed to be a copy.
     *
     * An item with no entry here is one this process cannot speak for, which is
     * exactly the question {@link observeOnAir} has to answer.
     */
    private prepared = new Map<string, RundownItem>();
    /**
     * When each handed-over item was given to the player.
     *
     * A pushed request is INVISIBLE for a while: Liquidsoap pops it off the queue to
     * resolve it — for an http uri, to download the whole track — and during that
     * window it is neither counted in `queued` nor reported as `onAir`. A reconcile
     * that read that gap as a lost push would hand the same item over twice, and the
     * listener would hear the track twice. See {@link RESOLVE_GRACE_MS}.
     *
     * Stamped when the item is marked `handed`, BEFORE this process resolves it, so the grace
     * covers the app's own resolve as well as the player's fetch: an item that is `handed` is
     * never without a stamp, and a reading that lands mid-resolve has nothing to misread.
     */
    private servedAt = new Map<string, number>();
    /**
     * When a reading first found each handed-over item unaccounted for, for as long as every
     * reading since has.
     *
     * {@link servedAt} alone says how long ago the player was GIVEN the item, which is the
     * wrong clock for the moment the player starts it. Liquidsoap pops the next request off its
     * queue before its `on_track` hook names it on air, and the reading is served from another
     * thread, so a reading taken on that boundary holds nothing and still names the record that
     * just ended. The item was handed a whole record ago, so its `servedAt` was long settled and
     * it was called lost on that one reading. Measured on 2026-10-10: a talk break handed at
     * 17:39:09 started at 17:42:00, the reading that same second took it back to `planned`, and
     * the break planner rewrote a break that was already airing. One more reading names it on
     * air; a push that was really lost is still missing from every reading after.
     */
    private missingSince = new Map<string, number>();
    /**
     * How many times each item has been handed over and come back unheard.
     *
     * The counter {@link MAX_HAND_OVERS} is spent against. Keyed by the order's own
     * id, so it survives an item being reclaimed and offered again — which is the
     * whole point, since that cycle is exactly what it is counting.
     *
     * Deliberately NOT cleared by {@link retract}: a change of programming is not
     * evidence that a track which could not be fetched three minutes ago can be
     * fetched now. {@link reset} does clear it, because a stand-down is an operator
     * intervening, and the thing they most often intervene by doing is fixing
     * whatever was refusing.
     */
    private handOvers = new Map<string, number>();
    /** Confirmed on air by the player, with the playhead as last measured. */
    private airing?: AiringItem;
    /**
     * The talk-over cue armed on whatever is currently on air, waiting for the mixer to
     * say what became of it.
     *
     * Recorded by {@link setAiring} whenever the item going on air carries a
     * {@link RundownItem.voice}: `carrierId` is the record the cue rides (what a
     * reading's `onAir` will name) and `itemId` is the cue's own lineup item, the one
     * {@link LiveOrder.markSpokenOver} settles. Left alone rather than cleared when the
     * NEXT item goes on air with no voice of its own, which is deliberate — a reading
     * naming this carrier can still arrive a tick after the boundary, and it must still
     * match. Only {@link reconcile}, once it has actually settled the cue, clears it.
     */
    private armedVoice?: { carrierId: string; itemId: string; segmentId: string; atMs: number; carrierStartedAt: number };
    /** What the director last said about blending this broadcast's boundaries. See {@link crossfade}. */
    private crossfadeEnabled = false;
    /** What the director last said follows what it has prepared. See {@link setFollowing}. */
    private following?: FollowingRecord;
    /** What the director last said is on, and who presents it. See {@link broadcast}. */
    private broadcastOn?: RundownBroadcast;
    /** The last unexplainable id the player named, so it is reported once rather than every tick. */
    private unknownOnAir?: string;
    /**
     * Bumped whenever the running order is retracted or dropped, so work already in
     * flight against the old one can tell.
     *
     * Only {@link next} spans an await today, but every future path that resolves,
     * renders or fetches before touching this state needs the same token: the
     * event loop is free during any of them, and `retract` and `reset` both run
     * synchronously from a request handler.
     */
    private readonly epoch = new Epoch();

    private readonly changeListeners = new Set<() => void>();
    private readonly resetListeners = new Set<(standingDown: boolean) => void>();
    private readonly airedListeners = new Set<(item: RundownItem, passedOver: number) => void>();
    private readonly spokenOverListeners = new Set<(cue: SpokenOverCue) => void>();

    constructor(
        private readonly resolver: TrackResolver,
        private readonly logger: Logger,
    ) {}

    /**
     * Bind the running order this transport is driving.
     *
     * The director attaches it, because the director owns it. A setter rather than a
     * constructor argument because the two have different lifetimes: this is
     * registered in PlayoutModule and the order is not read until the director's
     * `ready`, several modules later.
     */
    attach(order: LiveOrder): void {
        this.order = order;
        // A new order is a new programme, and the director announces it the moment it attaches
        // one; holding the last broadcast's name across the gap would name the wrong show.
        this.broadcastOn = undefined;
    }

    /** Give up the running order entirely: what a shutdown does. */
    detach(): void {
        this.order = undefined;
        this.prepared.clear();
        this.servedAt.clear();
        this.missingSince.clear();
        this.handOvers.clear();
        this.airing = undefined;
        this.armedVoice = undefined;
        // Back to the safe answer rather than left holding the last broadcast's. The next
        // order to arrive may be an album, and inheriting a rotation's setting would blend
        // its first boundary before anything got round to saying otherwise.
        this.crossfadeEnabled = false;
        this.following = undefined;
        this.broadcastOn = undefined;
    }

    /**
     * Whether this broadcast wants one record blended into the next.
     *
     * Resolved by the DIRECTOR and pushed here, rather than read from a setting
     * on the hand-over path the way `targetLufs` is. It is not a station-wide
     * fact: `resolveRules` decides it from the running order's mode and its own
     * overrides, so a rotation blends and an album does not, and the module edge
     * runs playout <- director — the transport cannot ask.
     *
     * The consequence, which is worth stating rather than pretending it is live:
     * this is refreshed on the director's commit and refill passes, so an operator
     * turning it on mid-broadcast is heard within a track or two rather than at
     * the next boundary.
     *
     * Seeded false, which is what a transport with no broadcast attached is. It is
     * also the answer that sounds like the station always has.
     */
    crossfade(): boolean {
        return this.crossfadeEnabled;
    }

    /** Tell the transport how this broadcast wants its boundaries handled. */
    setCrossfade(enabled: boolean): void {
        this.crossfadeEnabled = enabled;
    }

    /**
     * Tell the transport which record follows what has been prepared, for sizing a blend and nothing else.
     *
     * **A record is prepared one at a time (`COMMIT_LEAD` in the director), so when one is handed
     * over the record behind it is not prepared yet**, and {@link nextPlanned} cannot see it. A blend is
     * decided at that moment, so going by prepared items alone every boundary was a hard join. Naming it
     * commits nothing: it can still change, and then that one blend is sized for the record it replaced.
     *
     * Absent when what follows is not a record, which is a hard join anyway: nothing is faded into speech.
     */
    setFollowing(following: FollowingRecord | undefined): void {
        this.following = following;
    }

    /**
     * What programme is on, and who presents it, for `/nowplaying` to say.
     *
     * Resolved by the DIRECTOR and pushed here, on the same terms as {@link crossfade}: the
     * running order is the director's, the module edge runs playout <- director, and the host's
     * name is a persona ROW, while `/nowplaying` is answered out of memory with no database at
     * all (it is transaction-exempt, and polled every few seconds by every listener). So the
     * director reads the persona where it already does, and leaves the answer here.
     *
     * Forgotten when an order is attached, on a stand-down and on detach. Never guessed: a
     * transport that has not been told answers nothing, and `/nowplaying` names no show.
     */
    broadcast(): RundownBroadcast | undefined {
        return this.broadcastOn;
    }

    /** Tell the transport what programme is on. */
    setBroadcast(broadcast: RundownBroadcast): void {
        this.broadcastOn = broadcast;
    }

    /**
     * Take the playable form of some items, so they can be handed over.
     *
     * Additive and idempotent: preparing an item twice replaces its entry, which is
     * what a re-resolved segment or a newly attached cue wants. It changes NOTHING
     * about the order — that is the director's, and preparing is the transport
     * being told how to play what the director has already decided.
     */
    prepare(items: readonly RundownItem[]): void {
        if (items.length === 0) return;

        for (const item of items) this.prepared.set(item.id, item);
        this.emit();
    }

    /**
     * Whether this item already has a playable form here.
     *
     * What stops the director preparing the same items forever. Preparing is
     * idempotent by design — the same item can be re-resolved, and a cue can be
     * attached to a record already prepared — so nothing about the order changes when
     * it happens twice. But every prepare announces a change, and a change asks for
     * another pass, so a pass that offered the next few PLANNED items without asking
     * this would prepare the same three items on every one of them and never stop.
     */
    isPrepared(itemId: string): boolean {
        return this.prepared.has(itemId);
    }

    /**
     * Forget the playable form of every item prepared behind one that is not.
     *
     * The other half of {@link ahead}. That keeps a stranded item from being handed over out of
     * turn, but its prepared form is still a snapshot of the moment it was the next record: the
     * measurement it carried then, the claims checked against the order as it stood, and a
     * talk-over cue written for the boundary it has just been moved away from. Left in place, it
     * would be handed over in that form whenever its turn came round, because {@link isPrepared}
     * tells the director there is nothing to do. Forgotten, it is prepared afresh like any other
     * item when it is next.
     *
     * The cue it carried is marked skipped. The director hands a cue over itself when it attaches
     * it, so it is not `planned` and would never be offered again, and the record it was written to
     * ride has gone. Nothing will say it, and the order should not claim the player is holding it.
     *
     * @returns how many it forgot, so the caller knows whether the order changed.
     */
    forgetStranded(): number {
        let gap = false;
        let forgot = 0;

        for (const entry of this.order?.all() ?? []) {
            if (entry.state !== 'planned') continue;

            const item = this.prepared.get(entry.id);
            if (item === undefined) {
                gap = true;
                continue;
            }
            if (!gap) continue;

            this.prepared.delete(entry.id);
            if (item.voice?.itemId !== undefined) this.order?.markSkipped(item.voice.itemId);
            forgot += 1;
        }
        return forgot;
    }

    /**
     * Take back everything the player is holding, without ending the broadcast.
     *
     * What a change of programming does. Everything handed over and not heard goes
     * back to `planned` in the order, so whoever plans next can offer it again; what
     * is ON AIR keeps playing, because a new running order is not a reason to cut the
     * listener off mid-record.
     */
    retract(): void {
        this.epoch.bump();
        this.order?.reclaimAll();
        this.servedAt.clear();
        this.missingSince.clear();
        this.forgetPreparedExcept(this.airing?.id);
        // Not a stand-down: the station is still on air, playing the item it was
        // already playing, and only what comes after it has changed.
        this.announceReset(false);
        this.emit();
    }

    /**
     * Stop: give up the running order entirely, including whatever was on air.
     *
     * The airing item goes too, which is what makes this a stand-down rather than a
     * change of plan. deadair holds the mount only while it has a programme
     * ({@link hasProgramme}), so leaving it airing would have the station asserting
     * control of a track it has just abandoned, and the audio would outlive the
     * command by a whole item.
     *
     * What was airing is marked `played` rather than reclaimed: the listener heard
     * it, at least partly, and offering it again would replay a record they were in
     * the middle of.
     */
    reset(): void {
        this.epoch.bump();
        if (this.airing) this.order?.markPlayed(this.airing.id);
        this.order?.reclaimAll();
        this.servedAt.clear();
        this.missingSince.clear();
        this.prepared.clear();
        // Cleared here and NOT in retract: a stand-down is an operator intervening,
        // and fixing whatever was refusing is the usual thing they intervene by
        // doing, so a track that had run out of attempts deserves fresh ones.
        this.handOvers.clear();
        this.airing = undefined;
        this.armedVoice = undefined;
        this.unknownOnAir = undefined;
        // A stand-down ends the programme. What comes back on is announced when it is attached.
        this.broadcastOn = undefined;
        this.announceReset(true);
        this.emit();
    }

    /**
     * Whether the station currently has anything it is responsible for airing.
     *
     * This is the question the dead-man switch is answered with: deadair holds
     * the mount while this is true and hands it back when it is not, so an app
     * that is merely RUNNING does not keep a station on air with nothing to play.
     * An empty running order after a restart is exactly that case.
     */
    hasProgramme(): boolean {
        return this.airing !== undefined || this.upcoming().length > 0;
    }

    /**
     * Everything committed but not yet on air, in the order it will air.
     *
     * What the player is already HOLDING comes first, because those items have been
     * handed over and, for an http uri, downloaded — leaving them out is how a
     * console ends up naming the track after next as "next". The order itself puts
     * them in the right place, which is one of the things the merge bought: they used
     * to live in two arrays that had to be concatenated in the right order by hand.
     *
     * Only prepared items. One the director has not resolved yet is a plan rather
     * than something the player could be given, and so is anything prepared behind
     * it: see {@link ahead}. That is also what the director's commit pass reads its
     * room from, so an item stranded down the order does not count against the lead.
     */
    upcoming(): readonly RundownItem[] {
        return this.ahead().map(entry => entry.item);
    }

    /**
     * How many prepared items are waiting HERE, which is a smaller number than
     * {@link upcoming} by whatever the player is holding.
     *
     * The pusher's own bookkeeping, not an answer for a console.
     */
    queuedCount(): number {
        return this.ahead().filter(entry => entry.state === 'planned').length;
    }

    /**
     * How many items the player is believed to be holding: handed over and not
     * yet aired.
     *
     * What the pusher tops up against, and deliberately not the reading's own
     * `queued`. That number omits the request Liquidsoap is currently resolving,
     * so it dips for the length of a download — and a top-up driven by it hands
     * over an extra item every pass until the fetch completes. This is the same
     * number reconciled against the reading a moment earlier, so it counts what
     * is in flight too.
     */
    servedCount(): number {
        return this.handedIds().length;
    }

    /**
     * The pusher cut a prepared record short as it handed it over (`end.by.ts`). Kept on the rundown's
     * own copy so everything that reads the record's length while it airs (the next hand-over's start,
     * above all) reads the length the player was actually given. A record this rundown no longer holds is
     * ignored.
     */
    noteCut(id: string, cutAtMs: number): void {
        const item = this.prepared.get(id);
        if (item !== undefined) this.prepared.set(id, { ...item, cutAtMs });
    }

    /**
     * Record that the player was given cue points of its own for this item, because a blend was lined
     * up on the beat (`beat.align.ts`), so everything that reads where the player is in the file reads
     * where it really starts and stops. {@link noteCut}'s rule: a record this rundown no longer holds is
     * ignored.
     */
    noteCues(id: string, cues: { cueInMs?: number; cueOutMs?: number }): void {
        const item = this.prepared.get(id);
        if (item !== undefined) this.prepared.set(id, { ...item, ...cues });
    }

    /**
     * What is on air, with the playhead projected from the last reading. Projected
     * on read rather than on a timer, so it is never served stale and nothing
     * pulses through the listeners every couple of seconds.
     */

    nowPlaying(): NowPlaying | undefined {
        const item = this.airing === undefined ? undefined : this.prepared.get(this.airing.id);
        if (!this.airing || !item) return undefined;

        const { startedAt, remainingMs, observedAt } = this.airing;
        if (remainingMs === undefined) return { item, startedAt };
        return { item, startedAt, remainingMs: Math.max(0, remainingMs - (Date.now() - observedAt)) };
    }

    /**
     * Hand the next item over: resolve a URL for it and mark it handed. Returns
     * `undefined` when nothing is left, at which point the player drains and the
     * mount falls back to the local bed.
     *
     * Skips, rather than stalls on, an item it cannot resolve. A track whose
     * plugin is disabled or whose upstream is refusing is one track; silence is
     * the whole station.
     */
    async next(): Promise<PulledItem | undefined> {
        for (;;) {
            // Taken BEFORE the resolve, and checked after it. Resolving is the longest await in
            // the transport — a provider call for a track, a database read for a segment — and the
            // running order can be retracted or dropped entirely while it is in flight. Without
            // this, a Stop given mid-resolve is followed by the item being marked handed anyway,
            // the pusher giving it to the player, and the listener hearing one more record out of
            // a programme the operator has already ended.
            const token = this.epoch.current();
            const item = this.nextPlanned();
            if (!item) break;

            // Marked BEFORE the resolve, so nothing offers the same item twice while this one is
            // in flight. A retraction takes it back to `planned` on its own, which is exactly the
            // behaviour wanted: the epoch check below then declines to hand it over.
            this.order?.markHanded(item.id);
            // Stamped HERE, with the hand-over, and not after the resolve. The stamp is what
            // `reconcileServed` reads to tell "the player is still fetching this" from "this push
            // never landed", and for as long as it was written after the awaits below there was a
            // window in which the item was `handed` with no stamp at all — which that walk read as
            // lost the moment a reading arrived. An operator's skip takes readings every 100ms for a
            // second, so it arrived: the item was reclaimed to `planned` mid-resolve, this pass
            // finished and handed it over anyway, and the next pass handed it over again. Two copies
            // in the player's queue, and the listener heard the record twice.
            this.servedAt.set(item.id, Date.now());
            const url = await this.resolver.resolve(item);

            if (!this.epoch.isCurrent(token)) {
                // Nothing to undo in the ORDER: a retraction has already reclaimed this item, and a
                // stand-down means there is nothing to go back to. The stamp is this class's own and
                // comes off with the item.
                this.servedAt.delete(item.id);
                this.logger.info('rundown: the running order changed while an item was being resolved; dropping it', { item: item.id });
                return undefined;
            }

            if (!url) {
                this.servedAt.delete(item.id);
                // `unavailable` rather than `skipped`: nothing here is a decision the station made.
                // The resolver answers with nothing when every copy of the record is benched or the
                // provider will not serve one, which is a fact about the COPY and the one thing on
                // this page an operator can go and fix.
                this.logger.warn(
                    `rundown: cannot resolve '${item.title}' (${item.pluginId}:${item.externalId}) — it has no audio the station can reach`,
                );
                this.order?.markUnavailable(item.id);
                continue;
            }

            // The cue goes through the same resolver as the item it rides on, so there is one
            // place that knows how to turn something into audio the player can fetch. A cue that
            // will not resolve costs the talk-over and nothing else: the record still airs, which
            // is the right way round — the DJ missing a break is a quiet failure, the record
            // missing is an audible one.
            const voice = item.voice === undefined ? undefined : await this.resolveVoice(item.voice);

            // Read AFTER `markHanded` above, so this item is no longer the first planned one
            // and the same question answers with the one behind it. Read after the resolve
            // too, which is the point: the order can have changed while it was in flight and
            // the successor that matters is the one it has now.
            const next = this.nextPlanned() ?? (this.following?.id === item.id ? undefined : this.following);

            this.emit();
            return { item, url, ...(voice === undefined ? {} : { voice }), ...(next === undefined ? {} : { next }) };
        }
        this.emit();
        return undefined;
    }

    /**
     * A cue's audio, as a URL, or `undefined` if it cannot be had.
     *
     * Asks the resolver chain with a synthetic item, because a cue names a segment
     * and the chain already knows how to answer for one. The alternative — the
     * pusher building the URL itself — would put a second opinion about where
     * segment audio lives next to the first.
     */
    private async resolveVoice(voice: {
        segmentId: string;
        atMs: number;
        duckFadeMs?: number;
        loudnessLufs?: number;
    }): Promise<{ url: string; atMs: number; duckFadeMs?: number; loudnessLufs?: number } | undefined> {
        const url = await this.resolver
            .resolve({ id: `voice:${voice.segmentId}`, pluginId: RENDER_PLUGIN_ID, externalId: voice.segmentId, title: '', artists: [], artist: '' })
            .catch(() => undefined);

        if (!url) {
            this.logger.warn('rundown: a talk-over segment could not be resolved; the record airs without it', { segment: voice.segmentId });
            return undefined;
        }
        return {
            url,
            atMs: voice.atMs,
            ...(voice.duckFadeMs === undefined ? {} : { duckFadeMs: voice.duckFadeMs }),
            ...(voice.loudnessLufs === undefined ? {} : { loudnessLufs: voice.loudnessLufs }),
        };
    }

    /**
     * Offer a handed-over item again, because the push did not land.
     *
     * Nothing aired, so the next pass should offer the same thing rather than lose
     * it. The order puts it back where it belongs on its own, which is the other
     * thing the merge bought: this used to have to unshift it onto the head of a
     * second list and hope the two agreed.
     */
    unserve(id: string): boolean {
        if (this.stateOf(id) !== 'handed') return false;

        this.order?.reclaim([id]);
        this.servedAt.delete(id);
        this.missingSince.delete(id);
        this.emit();
        return true;
    }

    /**
     * Take back everything the player was holding, because the pusher took it back itself.
     *
     * What the audience gate shutting does. The pusher released the player's queue on purpose, so
     * the items are not LOST and nothing here may treat them as lost: left to {@link reconcile}, the
     * next readings found them missing, called them "never taken" a few seconds later and spent one
     * of each item's {@link MAX_HAND_OVERS} on a hand-over the player never had the chance to take.
     * Three gate cycles and a perfectly good record was skipped. Reclaimed here instead, the way
     * {@link unserve} reclaims one item, without counting.
     *
     * Their prepared forms go too. The station may be off air for hours, and the form is a snapshot
     * of the moment each was next (its signed URL, its measurement, a talk-over written for the
     * boundary it no longer sits on), so it is prepared afresh when the gate opens. A cue riding one
     * of them is marked skipped, as {@link forgetStranded} does and for its reason: it is `handed`
     * from the moment it is attached and would never be offered again.
     *
     * @returns how many it took back.
     */
    takeBackHanded(): number {
        const handed = this.handedIds();
        if (handed.length === 0) return 0;

        this.order?.reclaim(handed);
        for (const id of handed) {
            this.servedAt.delete(id);
            this.missingSince.delete(id);
        }
        this.forgetPrepared(handed);
        this.emit();
        return handed.length;
    }

    /**
     * Forget the playable form of some items the player has not been given, so the director
     * prepares them afresh.
     *
     * For a change the director makes to what an item IS after it was prepared. A break the planner
     * reopens for rewriting is the case it exists for: its segment goes back to `planned` and loses
     * its audio, but the form prepared while it was ready stayed here, {@link isPrepared} told the
     * director there was nothing to do, and the pusher handed the player a segment with no audio,
     * which was skipped (live on 14 October, a weather segment). Forgotten, it is resolved again when
     * it is next, and a segment that is not ready by then is the director's to skip or hold.
     *
     * Only `planned` items. One handed over is with the player, and its form is what lets a reading
     * that names it on air be believed ({@link observeOnAir}). A talk-over cue riding a forgotten
     * record is marked skipped, as in {@link forgetStranded} and for its reason.
     *
     * @returns how many it forgot.
     */
    forgetPrepared(ids: readonly string[]): number {
        let forgot = 0;
        for (const id of ids) {
            const item = this.prepared.get(id);
            if (item === undefined || this.stateOf(id) !== 'planned') continue;

            this.prepared.delete(id);
            if (item.voice?.itemId !== undefined) this.order?.markSkipped(item.voice.itemId);
            forgot += 1;
        }
        if (forgot > 0) this.emit();
        return forgot;
    }

    /**
     * The player says this item started. Anything handed over before it was
     * skipped — a failed decode, an operator skip — and the order marks those as it
     * moves.
     *
     * Returns false for an id the order does not hold, which is how a stale notify
     * from a previous session is ignored rather than invented into the running order.
     */
    markAired(id: string): boolean {
        if (this.airing?.id === id) return true;
        const result = this.order?.markAiring(id);
        if (result === undefined) return false;

        this.setAiring(id, result.passedOver);
        this.emit();
        return true;
    }

    /**
     * Take one reading of the player and make it the truth.
     *
     * The counterpart to {@link markAired}: the notify is a push, so it reacts on
     * the boundary itself, while this is a pull on the pusher's loop. That is
     * what makes the cases a notify cannot cover recoverable — a dropped notify,
     * an item ENDING with nothing behind it (which no boundary announces), a
     * Liquidsoap restart that silently forgot everything handed to it, and a
     * queue shallower than we think we filled.
     *
     * Believes nothing unless `ready` is present: that field only exists in the
     * radio.liq that reports the rest of the reading, so its absence means the
     * container is on an older script and there is nothing here to trust.
     */
    reconcile(reading: QueueStatus): void {
        if (reading.ready === undefined) return;

        this.settleVoice(reading);

        // Whether the reading names an item this process can speak for. False is the
        // one thing the reading is certain about: whatever we still hold is NOT on air.
        const named = reading.onAir === undefined || this.observeOnAir(reading.onAir);

        if (!reading.ready || !named) {
            this.retireAiring();
        } else if (reading.remainingMs !== undefined && this.airing) {
            this.airing.remainingMs = reading.remainingMs;
            this.airing.observedAt = Date.now();
        }

        this.reconcileServed(heldBy(reading));
        this.forgetSpentPrepared();
    }

    /**
     * The item the player says is airing that this running order does not hold at all.
     *
     * Set by the last {@link reconcile}, and narrower than "not airing what we expected": an id
     * this order holds but has dropped is OURS and answers `undefined`, because that is a boundary
     * mid-flight rather than a stranger. What is left is audio from a plan this process never made
     * — a Liquidsoap that outlived the app that pushed into it being the way it happens.
     *
     * Exposed because the rundown can only ever stand its own clock down over this, and standing
     * down is not enough: everything QUEUED behind that item is from the same dead plan and will
     * air in turn. Only the pusher can take the player back. See `PlayoutPusher.reclaim`.
     */
    foreignOnAir(): string | undefined {
        return this.unknownOnAir;
    }

    /** Subscribe to running-order changes. Returns the unsubscribe. */
    onChange(listener: () => void): () => void {
        this.changeListeners.add(listener);
        return () => this.changeListeners.delete(listener);
    }

    /**
     * Subscribe to the order being retracted or dropped. Returns the unsubscribe.
     *
     * `standingDown` tells the two apart, and they are not the same command: a
     * retraction keeps the station on air and only takes back what has not been
     * heard yet, while a stand-down ends the broadcast. Only the second one is
     * allowed to cut a listener off mid-track.
     *
     * It no longer carries the items that went with it. The order is shared, so they
     * have already been put back by the time a listener runs — which is the whole
     * point of there being one list.
     */
    onReset(listener: (standingDown: boolean) => void): () => void {
        this.resetListeners.add(listener);
        return () => this.resetListeners.delete(listener);
    }

    /**
     * Subscribe to an item actually going ON AIR. Returns the unsubscribe.
     *
     * Fires exactly once per item, from the one place that can honestly say it
     * started: whichever of the notify or a reading got here first. Not on
     * {@link next}, which runs an item ahead of the listener, and not again for an
     * item already airing when a second confirmation arrives.
     *
     * This is the trigger for everything that has to be true of what was HEARD —
     * play history, now-playing metadata, a back-announce — and using the
     * hand-over instead is precisely how all three end up a track early.
     *
     * Listeners are called synchronously and must not throw or block: this runs on
     * the boundary, and the next item is being fetched behind it. A listener with
     * real work to do hands it off (a job, a bus publish) and returns.
     */
    onAired(listener: (item: RundownItem, passedOver: number) => void): () => void {
        this.airedListeners.add(listener);
        return () => this.airedListeners.delete(listener);
    }

    /**
     * Subscribe to a talk-over cue being spoken over its record: a talked-up intro or a talked-out end.
     *
     * Called once, when the mixer's reading says the cue fired, which is the only evidence there is:
     * the cue never goes through the player's queue, so {@link onAired} never sees it. Synchronous and
     * must not block, as {@link onAired}'s listeners must not.
     */
    onSpokenOver(listener: (cue: SpokenOverCue) => void): () => void {
        this.spokenOverListeners.add(listener);
        return () => this.spokenOverListeners.delete(listener);
    }

    /**
     * Reconcile what the player is holding against what we think we handed it.
     *
     * `held` is {@link heldBy} of the reading: `queued` plus whatever Liquidsoap is
     * downloading. It excludes the item on air, so it is exactly the handed count when
     * everything landed. Fewer means a push went missing (or Liquidsoap
     * restarted), and those items are offered again rather than left
     * believed-delivered — the alternative is a running order that quietly skips
     * them. The tail is what goes back, because the player consumes from the
     * front.
     *
     * EXCEPT while an item is still being resolved, on a script too old to say so.
     * Liquidsoap takes a pushed request off the queue to fetch it, and until it is
     * downloaded it is in neither `queued` nor `onAir`. A `radio.liq` that reports
     * `resolving` counts it anyway; one that does not leaves a short reading as the
     * NORMAL state for the length of a download. Acting on that hands the same item
     * over a second time, so only an item that has been unaccounted for longer than
     * {@link RESOLVE_GRACE_MS} is treated as lost.
     *
     * Longer than that by EVERY reading since the first that missed it ({@link missingSince}), and
     * not merely handed longer ago than that: a reading taken on a track boundary misses the item
     * the player is starting, and one reading is not enough to call that lost.
     */
    private reconcileServed(held: number): void {
        const handed = this.handedIds();
        if (held >= handed.length) {
            this.missingSince.clear();
            return;
        }

        const now = Date.now();
        const settledBy = now - RESOLVE_GRACE_MS;
        const unaccounted = handed.slice(held);
        for (const id of this.missingSince.keys()) if (!unaccounted.includes(id)) this.missingSince.delete(id);
        for (const id of unaccounted) if (!this.missingSince.has(id)) this.missingSince.set(id, now);

        const lost = unaccounted.filter(id => (this.servedAt.get(id) ?? 0) <= settledBy && (this.missingSince.get(id) ?? now) <= settledBy);

        // Everything short is still within its grace: the player is fetching, which
        // is the overwhelmingly common reason for a reading to be short at all.
        if (lost.length === 0) return;

        // Split by how many times each has already been through this. An item the
        // player keeps failing to take is given up on rather than offered forever:
        // see MAX_HAND_OVERS. The alternative is not "we eventually play it", it is
        // a running order that never advances past it.
        const exhausted: string[] = [];
        const retry: string[] = [];
        for (const id of lost) {
            const attempts = (this.handOvers.get(id) ?? 0) + 1;
            this.handOvers.set(id, attempts);
            (attempts >= MAX_HAND_OVERS ? exhausted : retry).push(id);
            this.servedAt.delete(id);
            this.missingSince.delete(id);
        }

        if (retry.length > 0) {
            this.order?.reclaim(retry);
            this.logger.warn(`rundown: the player never took ${retry.length} of ${handed.length} handed over; offering them again`);
        }

        for (const id of exhausted) {
            this.order?.markSkipped(id);
            // Named individually, and at warn. This is the station dropping
            // programming it committed to, which an operator has to be able to see:
            // a run of these is an upstream that has stopped serving audio, and the
            // whole reason for the ceiling is that the alternative is a silence with
            // nothing in the log to explain it.
            const item = this.prepared.get(id);
            const label = item ? `'${item.title}' (${item.pluginId}:${item.externalId})` : id;
            this.logger.warn(`rundown: the player never took ${label} after ${MAX_HAND_OVERS} attempts — skipping it`);
        }

        this.emit();
    }

    /**
     * The player named the item it is playing. Almost always one we already
     * believe is on air, because the notify beat this here by a tick.
     *
     * An id the order does not hold belongs to a session before this process
     * started — a Liquidsoap that outlived a schema rebuild. There is nothing
     * truthful to say about it, so it is never invented into the running order; it is
     * reported once and the clock stands down.
     *
     * An id the order DOES hold but this process cannot play — one dropped by a
     * stand-down — is ours, and stands the clock down without a diagnostic: the
     * player does not stop on the same instant the command is given, so the next
     * reading can still name something we have just given up on.
     */
    private observeOnAir(id: string): boolean {
        if (this.airing?.id === id) return true;
        if (this.prepared.has(id) && this.markAired(id)) {
            this.unknownOnAir = undefined;
            return true;
        }
        // Ours, dropped a moment ago and not yet stopped. There is no fault to report.
        if (this.order?.has(id)) return false;

        if (this.unknownOnAir !== id) {
            this.unknownOnAir = id;
            this.logger.warn(`rundown: the player is airing item ${id}, which this station's running order does not hold — standing the clock down`);
        }
        return false;
    }

    private setAiring(id: string, passedOver = 0): void {
        this.airing = { id, startedAt: Date.now(), observedAt: Date.now() };
        this.unknownOnAir = undefined;
        this.servedAt.delete(id);
        this.missingSince.delete(id);

        const item = this.prepared.get(id);
        if (item) {
            this.announceAired(item, passedOver);
            // Arms the settling path for this item's own cue. Nothing here CLEARS
            // `armedVoice` for an item with no voice of its own — see the field's note.
            if (item.voice?.itemId !== undefined) {
                this.armedVoice = {
                    carrierId: id,
                    itemId: item.voice.itemId,
                    segmentId: item.voice.segmentId,
                    atMs: item.voice.atMs,
                    carrierStartedAt: this.airing.startedAt,
                };
            }
        }
    }

    /**
     * Tell the listeners an item started.
     *
     * Each one is isolated, unlike the change listeners: this is the only
     * notification that cannot be recovered by the next reconcile tick, so one
     * subscriber throwing must not cost the others the event. The state has already
     * been committed by the time this runs.
     */
    private announceAired(item: RundownItem, passedOver: number): void {
        for (const listener of this.airedListeners) {
            try {
                listener(item, passedOver);
            } catch (error) {
                this.logger.warn(`rundown: an aired listener threw (${errorText(error)})`);
            }
        }
    }

    /**
     * Settle an armed talk-over cue from the mixer's own reading, rather than leaving it
     * to the boundary sweep in `StationLineup.markAiring`.
     *
     * Checked against the CARRIER — the record the cue rides — rather than against
     * whatever this process currently believes is airing: a reading about it can land
     * after the next boundary has already moved {@link airing} on, and it is still
     * reporting on the same cue. The mixer names the carrier itself in `voiceItem`, and
     * that is what is read when it is there, because a cue on the END of a record fires
     * while the listener is still hearing that record and the queue's `onAir` already
     * names the next one: checked against `onAir`, every such cue went unsettled and was
     * swept as never aired. `onAir` is the fallback for a script too old to say. A reading
     * about anything else is not about this cue at all and is left for the next one.
     */
    private settleVoice(reading: QueueStatus): void {
        if (!this.armedVoice || (reading.voice !== 'fired' && reading.voice !== 'missed')) return;
        if ((reading.voiceItem ?? reading.onAir) !== this.armedVoice.carrierId) return;

        const { itemId, segmentId, carrierId, atMs, carrierStartedAt } = this.armedVoice;
        if (!this.order?.markSpokenOver(itemId, reading.voice)) return;

        if (reading.voice === 'missed') this.logger.warn('rundown: a talk-over cue missed its record', { item: itemId });
        this.armedVoice = undefined;
        if (reading.voice === 'fired') this.announceSpokenOver({ itemId, segmentId, carrierId, at: carrierStartedAt + atMs });
        this.emit();
    }

    /**
     * Tell the listeners a talk-over cue was spoken.
     *
     * The sibling of {@link onAired} for the one kind of item the player is never handed in its own
     * right, so no aired edge ever names it. Isolated per listener for {@link announceAired}'s reason.
     */
    private announceSpokenOver(cue: SpokenOverCue): void {
        for (const listener of this.spokenOverListeners) {
            try {
                listener(cue);
            } catch (error) {
                this.logger.warn(`rundown: a spoken-over listener threw (${errorText(error)})`);
            }
        }
    }

    /** Take the airing item off air: the player says it is not producing it. */
    private retireAiring(): void {
        if (!this.airing) return;

        this.order?.markPlayed(this.airing.id);
        this.airing = undefined;
        this.emit();
    }

    /**
     * What is committed and not yet on air, in the order's own sequence, with the state each has
     * reached.
     *
     * **It stops at the first `planned` item with no prepared form**, and that is what keeps the
     * hand-over from reordering the director's sequence. A prepared item is still `planned` until
     * it is handed over, so anything that puts an item IN FRONT of it (an operator's shuffle, a
     * move, a break placed at the head) leaves it prepared behind something that is not. Offering
     * it anyway handed the player a record from further down the order, and the player airing it
     * marked every item in front of it skipped: 19 at once on a shuffle given to an idle station.
     * Stopping here instead leaves nothing to hand over until the director prepares the item that
     * is actually next, which it does on the pass this makes room for.
     *
     * Handed items are not cut, wherever they sit. They are with the player already.
     */
    private ahead(): { item: RundownItem; state: 'handed' | 'planned' }[] {
        const ahead: { item: RundownItem; state: 'handed' | 'planned' }[] = [];
        let gap = false;

        for (const entry of this.order?.all() ?? []) {
            if (entry.state !== 'handed' && entry.state !== 'planned') continue;

            const item = this.prepared.get(entry.id);
            if (entry.state === 'planned' && (gap || item === undefined)) {
                gap = true;
                continue;
            }
            if (item !== undefined) ahead.push({ item, state: entry.state });
        }
        return ahead;
    }

    /**
     * The next item nobody has been given yet: the one {@link next} hands over,
     * and, once it has, the one behind it.
     *
     * Prepared items only, because `upcoming` is. An item the director has planned
     * but not resolved yet is invisible here, and so is everything behind it. For the
     * hand-over that is correct, since there is nothing to give the player. For the
     * successor peek it is usually nothing at all, which is what {@link setFollowing} is for.
     */
    private nextPlanned(): RundownItem | undefined {
        return this.ahead().find(entry => entry.state === 'planned')?.item;
    }

    /**
     * The ids the player is believed to be holding, in hand-over order.
     *
     * Never a talk-over cue. One is `handed` from the moment the director attaches it to a record, and
     * the player never holds it: counted here, every reading found the player one short, reclaimed the
     * cue as lost and left it `planned` and unprepared, which {@link forgetStranded} then read as a gap
     * and dropped the record carrying it, cue and all. It also had the pusher topping up one item short.
     */
    private handedIds(): string[] {
        return (this.order?.all() ?? []).filter(item => item.state === 'handed' && item.over === undefined).map(item => item.id);
    }

    /**
     * Whether an item is still to finish: handed to the player and not yet started, or on air now.
     *
     * What the pusher asks of a record carrying a talk-over cue, to know whether that cue can still
     * fire. Anything else (played, skipped, taken back to be offered again) means it never will.
     */
    isUnfinished(id: string): boolean {
        const state = this.stateOf(id);
        return state === 'handed' || state === 'airing';
    }

    private stateOf(id: string): string | undefined {
        return this.order?.all().find(item => item.id === id)?.state;
    }

    /** Forget the playable form of everything the station is done with. */
    private forgetSpentPrepared(): void {
        for (const item of this.order?.all() ?? []) {
            // `removed` too: a dedication the director drops after preparing it (its record turned out to
            // have no audio) is never handed over, and its playable form would otherwise sit here.
            if (item.state === 'played' || item.state === 'skipped' || item.state === 'unavailable' || item.state === 'removed') {
                this.prepared.delete(item.id);
                this.handOvers.delete(item.id);
            }
        }
    }

    private forgetPreparedExcept(keep: string | undefined): void {
        for (const id of [...this.prepared.keys()]) {
            if (id !== keep) this.prepared.delete(id);
        }
    }

    private emit(): void {
        for (const listener of this.changeListeners) listener();
    }

    private announceReset(standingDown: boolean): void {
        for (const listener of this.resetListeners) listener(standingDown);
    }
}
