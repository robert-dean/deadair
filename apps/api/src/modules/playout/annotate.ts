/**
 * Liquidsoap's `annotate:` protocol: the metadata that rides through the player
 * on the pushed uri.
 *
 * It carries two different things, for two different audiences. The item id
 * comes back on the `on_track` notify and in every reading of the queue, which
 * is how the app learns what actually went on air rather than inferring it from
 * what it last handed over. The track's title and artist go the other way, out
 * to the listener: Liquidsoap is playing a file it fetched from a URL we handed
 * it, and for a Spotify item that file carries no usable tags at all, so
 * whatever the app says here is the only thing the mount can be labelled with.
 *
 * Neither failure mode is loud — a malformed annotation either fails to resolve
 * (silence) or resolves without the id (the notify goes missing) — so this is
 * kept pure and unit-tested.
 */

import type { CoverLookup } from '#modules/art/cover.resolver.js';
import { isRenderItem } from '#modules/render/segment.source.js';
import { stationArtwork, stationOrigin } from '#modules/stream/stream.settings.js';
import { alignBlend, type AlignableRecord, type BeatAlignment } from './beat.align.js';
import { blendFor } from './crossfade.js';
import { duckBedLufsFor, gainFor, type DuckSettings, programmeGainFor, speechAimLufs, speechGainFor, type MeasuredLoudness } from './gain.js';
import { CUT_FADE_MS, type RundownItem } from './rundown.js';

/** The metadata key carrying the rundown item id. Must match `radio.liq`. */
export const ITEM_KEY = 'deadair_item';

/**
 * The metadata key saying this item is the station TALKING. Must match `radio.liq`.
 *
 * Nothing about the level: it says what the audio IS, and the mixer decides what
 * to do about it. What the mixer does today is switch a compressor on for the
 * duration of the item, because the playout queue carries records and breaks down
 * one chain and a compressor that suited both would suit neither — the settings
 * that tame a plosive would pump a record.
 *
 * A boolean expressed as a key that is either present or absent would be the
 * smaller stamp, but every other key here carries a value and `m["k"] == ""` is
 * also how Liquidsoap reports a key nobody set. `"1"` keeps absent and false the
 * same answer on the reading side, which is what a mixer wants.
 */
export const SPEECH_KEY = 'deadair_speech';

/**
 * The metadata key asking for the filtered handover out of this record, `"1"` or absent as
 * {@link SPEECH_KEY} is. Must match `radio.liq`, which keeps a blend under three seconds plain whatever
 * this says, and a record going into speech cold.
 */
export const HANDOVER_KEY = 'deadair_handover';

/**
 * The metadata key saying this record was cut short for a hard marker, `"1"` or absent as {@link SPEECH_KEY}
 * is. Must match `radio.liq`, which fades the record's end buffer out and starts the next item straight
 * after it rather than blending the two: a cut record is going OUT, and nothing should ride it.
 */
export const CUT_KEY = 'deadair_cut';

/**
 * The metadata key carrying where a voice is aimed, in LUFS. Must match `radio.liq`.
 *
 * On every spoken item, by both routes and for somebody else's programme too, because all of them go
 * through a voice compressor whose threshold is this figure. A fixed threshold under a voice that had
 * moved up squeezed every break six decibels short of its aim; see `voice_comp_makeup_db` there.
 */
export const VOICE_AIM_KEY = 'deadair_voice_lufs';

/**
 * The metadata key on a talk-over cue carrying the level the bed is ducked to, in LUFS. Must match
 * `radio.liq`, which falls back to `DUCK_BED_LUFS` from `radio.env` for a cue without one.
 *
 * On the cue and nowhere else: a break between two records is not ducked under anything, so the
 * playout queue never carries it. See `duckBedLufsFor` for why it is not a `radio.env` key.
 */
export const DUCK_BED_KEY = 'deadair_duck_bed_lufs';

/**
 * The metadata keys on a talk-over cue carrying the duck's two bounds, in dB: the deepest the bed may
 * go and the shallowest it dips. Must match `radio.liq`, which falls back to `DUCK_GAIN_DB` and
 * `DUCK_MIN_DB` from `radio.env` for a cue without them. On the cue for the reason the level is: so
 * an operator tuning them hears the change on the next break rather than after a restart.
 */
export const DUCK_GAIN_KEY = 'deadair_duck_gain_db';
export const DUCK_MIN_KEY = 'deadair_duck_min_db';

/**
 * The metadata key Liquidsoap forwards as the ICY `StreamUrl`: its own name for it,
 * which is why it is not prefixed like the two above. It has to be in the
 * `icy_metadata` list of `publish` in `radio.liq` or it never leaves the player.
 * See {@link listenerArtwork}.
 */
export const ARTWORK_KEY = 'url';

/**
 * What a boundary the station does not blend is stamped with, and it is
 * deliberately not zero. Must match `playout_cross_hard_join` in `radio.liq`.
 *
 * A `cross` sized at zero does not produce a hard join, it stops producing.
 * Read against Liquidsoap 2.4.5: with a zero duration the operator never
 * appends a frame to its buffer, so it never observes the end of the track, so
 * it never advances past buffering, and the source it hands out is never ready.
 * The station would fall through to the local music bed permanently on the
 * first item stamped this way, which is every item until something is measured.
 *
 * A tenth of a second is several frames, which keeps the state machine moving,
 * and is a hard join in every way a listener can tell.
 */
export const HARD_JOIN_MS = 100;

/** What an item's annotations depend on beyond the item itself. */
export interface AnnotationContext {
    /** Where the station wants its records to sit, in LUFS. See `gain.ts`. */
    targetLufs: number;
    /** How far under that a break is aimed, in dB. See `speechGainFor`. */
    speechTrimDb: number;
    /**
     * Where listeners reach the station (`stream.publicUrl`): what a relative artwork
     * path is made absolute against, and where the station's own logo is. Empty leaves
     * artwork off the mount altogether. See {@link listenerArtwork}.
     */
    publicUrl: string;
    /**
     * Where an item still holding only a provider's cover ({@link RundownItem.coverSourceUrl}) is
     * asked for the station's own copy. Absent answers nothing for such an item, which is the logo.
     * See {@link listenerArtwork}.
     */
    covers?: CoverLookup;
    /**
     * Whether a record gets the static per-item correction {@link gainFor}
     * computes. See `LEVELING_ENABLED_KEY` in `gain.ts`.
     *
     * Records only: a break is stamped through `speechGainFor` regardless, since
     * nothing else is holding its level. Off leaves a record's own `normalize` in
     * `radio.liq` as the only thing correcting it, which is the live follower this
     * file's static gain exists to be better than — an operator choosing this is
     * choosing that tradeoff, not asking for silence about it.
     */
    levelingEnabled: boolean;
    /** Whether this broadcast blends one record into the next. See `crossfade.ts`. */
    crossfade: boolean;
    /** Whether a blend hands the bass over, read per hand-over. See `HANDOVER_SETTING_KEY` in `crossfade.ts`. */
    handover: boolean;
    /**
     * Whether a blend between two steady records starts on the beat, read per hand-over. See
     * `BEAT_ALIGN_SETTING_KEY` in `crossfade.ts` and {@link alignmentOutOf}.
     */
    beatAlign?: boolean;
    /**
     * The boundary out of this item as {@link alignmentOutOf} lined it up, when it did.
     *
     * Decided by the pusher before the item is stamped, because it moves the item's own cue out, and
     * carried here so the blend stamped is the lined-up one rather than one recomputed from the moved
     * cue. Absent is the plain blend.
     */
    alignment?: BeatAlignment;
    /**
     * What the station calls itself, as the setting currently stands. See
     * {@link listenerTitle}, which is the only thing that reads it.
     *
     * Read per hand-over like the level settings beside it rather than held, so a
     * station an operator renames is renamed on the next boundary.
     */
    stationName: string;
    /**
     * What the running order says follows this item, if anything does.
     *
     * The one thing here that is not a fact about the item being stamped, and it
     * has to be: a blend is a property of the boundary, so the length cannot be
     * decided from either record alone.
     */
    next?: AlignableRecord;
    /**
     * The blend the PREVIOUS boundary was stamped with, in milliseconds.
     *
     * Carried forward by the pusher rather than recomputed, so the two ends of one
     * boundary cannot disagree. See {@link crossAnnotations} for why a boundary has
     * to be stamped twice at all.
     */
    previousBlendMs?: number;
}

/**
 * The annotations one item goes to the player with.
 *
 * `title`, `artist` and `album` are Liquidsoap's own metadata names, not ours:
 * `output.icecast` builds the ICY stream title out of what the source is
 * playing, so setting them here is what puts the track in a listener's player.
 * That is also why this is the labelling path: the label travels with the item,
 * so it changes on the boundary itself rather than being pushed after the fact.
 *
 * **It does not avoid Icecast's admin API, and an earlier version of this note
 * claimed it did.** On an MP3 mount there is no in-band metadata path for a
 * source client at all: whatever Liquidsoap is told, it delivers by calling
 * `/admin/metadata`, which is authorised against the MOUNT's own credentials.
 * That endpoint answered 401 on this station until `icecast.xml.tmpl` gave the
 * mount a `<username>`/`<password>` — see the comment there — and the symptom
 * was one this file would never have been suspected of: labels accepted and
 * silently dropped, while the annotations here were correct throughout.
 *
 * Empty values are left out rather than sent blank: an `artist=""` overwrites
 * whatever the file's own tags said with nothing, and for a local library those
 * tags are better than silence.
 *
 * What this looks like on the other side, measured against live mounts on both
 * generations: Icecast composes the ICY `StreamTitle` from the two and reports it
 * as ONE field, never as a split. Which field, and where, moved with 2.5:
 *
 * | Endpoint | 2.4.4 | 2.5.0 |
 * | --- | --- | --- |
 * | `/status-json.xsl` | `title`, `artist` null | `title` AND `display-title`, no `artist` at all |
 * | `/admin/publicstats.json` | — | `display-title` only, no `title` |
 *
 * So a check that the mount is labelled reads `display-title` where it exists and
 * `title` otherwise; expecting a separate artist finds nothing on either version
 * and looks like a fault that is not one. On 2.4 the unlabelled state is
 * recognisable instead by the artist arriving with no title, which is a file's own
 * tags showing through from the local bed.
 *
 * 2.5 also reports a `playlist` of recent titles on the mount, which is Icecast's
 * own history of what it was told. It is not the station's: the rundown knows what
 * aired, in order, with ids, and this is a lossy echo of the same thing.
 */
export function itemAnnotations(item: RundownItem, context: AnnotationContext): Record<string, string> {
    const artist = listenerArtist(item, context.stationName);
    const title = listenerTitle(item, context.stationName);
    const artwork = listenerArtwork(item, context.publicUrl, context.covers);
    return {
        [ITEM_KEY]: item.id,
        ...(title ? { title } : {}),
        ...(artist ? { artist } : {}),
        ...(item.album ? { album: item.album } : {}),
        ...(artwork ? { [ARTWORK_KEY]: artwork } : {}),
        ...(isRenderItem(item) ? { [SPEECH_KEY]: '1' } : {}),
        ...cueAnnotations(item),
        ...(cutOf(item) === undefined ? {} : { [CUT_KEY]: '1' }),
        ...gainAnnotations(item, context),
        ...crossAnnotations(item, context),
    };
}

/**
 * What an item is called ON THE MOUNT, which is not what the station calls it.
 *
 * A segment's `title` is `segments.label`, and a label is written for a producer:
 * `Talk break: Straight Tequila Night into My Boo`, `Back-announce: …`, `Intro: …`,
 * `Station ident`. That is right for the console, the logs and `script_history`,
 * and it is the wrong register entirely for the one line a listener gets — the
 * example above is verbatim off a hardware player's screen, where it read as the
 * station leaking its own paperwork. [now-playing-displays](https://github.com/robert-dean/deadair/blob/71e431d4/docs/todo/now-playing-displays.md) is why it
 * matters more than it looks: that single line is the ENTIRE display ceiling on
 * every player, permanently, so what it says during a break is the only lever
 * there is.
 *
 * A break is the station talking, so the mount carries the station's own name,
 * which is what broadcast radio does with the same slot. That is still the answer
 * for every break that has not been given a better one, and it needs no vocabulary
 * kept in step as kinds are added.
 *
 * **A writer may offer a better one, and only a writer can.** `segments.label` is
 * not one thing: the weather writer's is `Weather: Brooklyn` and the news writer's
 * is `Sport news`, which a listener understands, while the talk break's is the
 * paperwork above. Nothing downstream can tell those apart, so the writer says so
 * when it writes the words — `WrittenBreak.listenerLabel`, migration 0033 — and
 * this reads it. Absent, which is the default and every kind nobody has thought
 * about, is exactly the behaviour that was here before.
 *
 * **A record is untouched**, and that asymmetry is the point: a record has a real
 * title and a listener wants it.
 *
 * Falls back to the label when the station has no name, because a blank title is
 * worse than an over-informative one: it leaves the mount labelled with whatever
 * it last said, which is the record BEFORE the break, and a display naming a
 * record that has finished is the one failure mode here that misinforms rather
 * than merely over-shares.
 */
export function listenerTitle(item: RundownItem, stationName: string): string {
    // Somebody else's programme has a real title, exactly as a record does, and a listener wants it.
    if (!isRenderItem(item) || item.programme === true) return item.title;
    return item.listenerLabel ?? (stationName.trim() || item.title);
}

/**
 * Who a break is BY, on a mount that composes one line out of two fields.
 *
 * Icecast renders `artist - title`, so the station's name moves into this the moment the title says
 * something more specific than the station's name: `Deadair - Weather in Brooklyn` rather than the
 * bare `Weather in Brooklyn`, which would leave a listener glancing at a car screen mid-break with
 * no idea what they are listening to.
 *
 * Empty for everything else, and that is not a default — it is the same decision
 * {@link segmentRundownTrack} makes when it leaves `artists` empty on a segment. A break with no
 * line of its own is already titled with the station's name, and filling this too would render as
 * `Deadair - Deadair`.
 */
export function listenerArtist(item: RundownItem, stationName: string): string {
    if (!isRenderItem(item) || item.programme === true) return item.artists.join(', ');

    return item.listenerLabel === undefined ? '' : stationName.trim();
}

/**
 * What an item LOOKS like on the mount: the ICY `StreamUrl`, which some players
 * fetch and draw as artwork.
 *
 * ICY carries two fields per update, not one. `StreamTitle` is the line every
 * player shows and {@link listenerTitle} decides; `StreamUrl` is a URL beside it
 * that Radio Paradise and others fill with cover art, and that a player is free
 * to fetch. Icecast 2.5 forwards the `url` tag of a metadata update into it
 * (2.4 dropped the tag on the floor, xiph/icecast-server#2385), so this is the
 * one channel through which a record's cover reaches a display that can only
 * consume a stream. `stream/streamurl.check.py` is how a player's half of that
 * is measured, against a test mount.
 *
 * **Only the station's own art goes on the wire, and a provider's URL never
 * does.** The rule is one sentence because both reasons for it are absolute.
 * The first is that a provider's URL does not work: a BluOS player decides
 * whether a URL is a picture by looking at it, and a Spotify CDN link ends in
 * an id, so it is never even requested (measured: zero fetches against three
 * for the same bytes under a `.jpg` name). The second is why this is a rule
 * rather than a preference — **this field is broadcast to every listener**, and
 * a provider's cover URL is not always safe to say out loud: a Subsonic
 * `getCoverArt` link carries the operator's user and token in its query string,
 * so a station with Navidrome on it would hand its own credentials to anybody
 * who connected. Neither reason depends on which providers happen to be
 * installed, so neither is left to a check somewhere further down.
 *
 * **The whole rule rests on the SHAPE of the path, and that is what makes it
 * safe.** A relative path under the API root is something this station serves
 * out of its own store and nothing else can be: `artUrl` in `catalog.art.ts`
 * mints exactly that for a cached asset and leaves a provider's absolute URL
 * absolute. So both reasons above are answered by one test rather than by a list
 * of hosts kept in step with whichever plugins are installed — a provider's URL
 * is absolute, so it fails the test, and a credential lives in an absolute URL's
 * query string, so it never reaches the field either.
 *
 * What that leaves is: whatever the station holds for this item, and the
 * station's own logo otherwise. A record's cover where one is cached. A
 * syndicated programme's own cover. And, since this stopped being a rule about
 * records, the picture a KIND OF BREAK wears — a weather forecast, a news
 * bulletin — which is an ordinary art asset resolved on the commit pass, exactly
 * as a record's cover is (`breakArtwork` in `director.artwork.ts`, and
 * `art/break.art.ts` for why it is a row rather than a table of its own).
 *
 * The logo is still what a break with no picture of its own carries, along with
 * the bed and off air, for the reason the mount carries the station's NAME then.
 * And it is what an uncached record carries rather than nothing at all, because
 * Icecast KEEPS a tag an update does not mention (`mp3_set_tag` returns on a
 * null value rather than clearing), so an item that said nothing about artwork
 * would leave the previous record's cover standing under a caption naming a
 * different one. Every item says what to show; the station's face is the
 * answer whenever nothing more specific is available.
 *
 * Nothing at all without a public URL (the setting, else the console address
 * from the environment; `resolvePublicUrl`): there is no base to make a
 * path absolute against and no address the logo is reachable at, and a URL
 * nobody can fetch is worse than none. `radio.liq` follows the same rule for
 * the labels it puts up itself, through `STREAM_ART_URL`, which is
 * {@link stationArtwork} rendered into its environment.
 */
export function listenerArtwork(item: RundownItem, publicUrl: string, covers?: CoverLookup): string | undefined {
    const origin = stationOrigin(publicUrl);
    if (!origin) return undefined;

    const cover = listenerCover(item, covers);
    if (cover !== undefined) return `${origin}/api/${withFilename(cover.replace(/^\/+/, ''))}`;

    return stationArtwork(origin);
}

/**
 * A proxy path with the filename a hardware player needs before it will fetch it.
 *
 * `CoverResolver` adds `/cover.jpg` to the proxy path it answers, but a record picked from a catalog
 * read already carries the bare `art/source/<token>` in `artworkUrl`, and that never passes through
 * the resolver. A BluOS player handed that showed nothing at all (measured on air: the cached cover
 * before it drew, the bare proxy path did not). The route serves the same bytes either way.
 */
function withFilename(cover: string): string {
    return /^art\/source\/[^/]+$/.test(cover) ? `${cover}/cover.jpg` : cover;
}

/**
 * Whether a cover URL is one this station serves out of its own store: a path under the API root
 * beginning `art/`. The whole of the rule {@link listenerArtwork} states, as one test, so the mount
 * and `/nowplaying` cannot drift apart on it. A provider's URL is absolute and fails it.
 */
export function isStationArt(url: string | undefined): url is string {
    return url !== undefined && /^\/?art\//.test(url.trim());
}

/**
 * The cover a LISTENER may be shown for this item, as the station's own `art/` path, or nothing.
 *
 * The item's own `artworkUrl` where it is the station's art. Otherwise, for a record whose cover was
 * still upstream when it was committed, whatever `covers` answers for that upstream URL: the cached
 * path once the cache job lands, the station's proxy path (`art/source/<token>/cover.jpg`) until then.
 * Never the upstream URL itself, whatever happens: see {@link listenerArtwork} for why both reasons
 * are absolute.
 */
export function listenerCover(item: RundownItem, covers?: CoverLookup): string | undefined {
    if (isStationArt(item.artworkUrl)) return item.artworkUrl.trim();
    if (item.coverSourceUrl === undefined || covers === undefined) return undefined;
    const resolved = covers.resolve(item.coverSourceUrl);
    return isStationArt(resolved) ? resolved.trim() : undefined;
}

/**
 * `liq_cue_in` / `liq_cue_out`: where the player should start and stop reading
 * the file.
 *
 * Liquidsoap's own annotation names, in SECONDS, which is the one conversion in
 * this file — everything the app holds is integer milliseconds and the player
 * takes a float. They trim the silence off the head and tail of a record, which
 * is the first audible thing the measurement in `deadair.track_analysis` buys and
 * needs no crossfade to be worth having: it changes where one item starts and
 * stops rather than how two of them overlap.
 *
 * **Stamped only when both are present and sane, and silently not otherwise.**
 * An unmeasured track has to play, so every rejection here is an ordinary state
 * rather than a fault: no measurement, one without the other, or a pair that
 * does not describe a forward span. That last check is the one worth keeping —
 * a `cue_out` at or before `cue_in` is a track the player would produce nothing
 * for, which is silence on air rather than an error anybody sees.
 *
 * `cue_in` at zero is deliberately omitted rather than sent as `0`. It is the
 * default, so sending it says nothing, and leaving it out keeps a legitimately
 * untrimmed record from looking like a measured one in a queue reading.
 */
function cueAnnotations(item: RundownItem): Record<string, string> {
    const cues = playedCues(item);
    if (cues === undefined) return {};
    const { cueInMs, cueOutMs } = cues;

    return {
        ...(cueInMs > 0 ? { liq_cue_in: seconds(cueInMs) } : {}),
        liq_cue_out: seconds(cueOutMs),
    };
}

/**
 * The cue points the player is actually given for an item, by the rule {@link cueAnnotations} stamps
 * them: both present, finite, and a forward span. Anything that reports where the player is in the
 * file reads them through here, so it can never assume a cue the player was not handed.
 */
export function playedCues(
    item: Pick<RundownItem, 'cueInMs' | 'cueOutMs' | 'cutAtMs' | 'durationMs'>,
): { cueInMs: number; cueOutMs: number } | undefined {
    const cut = cutOf(item);
    const { cueInMs, cueOutMs } = item;
    const measured =
        cueInMs === undefined ||
        cueOutMs === undefined ||
        !Number.isFinite(cueInMs) ||
        !Number.isFinite(cueOutMs) ||
        cueInMs < 0 ||
        cueOutMs <= cueInMs
            ? undefined
            : { cueInMs, cueOutMs };

    // A cut moves only where the player stops. An unmeasured record cut short still has to start at the
    // top of the file, which is where it would have started anyway.
    if (cut !== undefined) return { cueInMs: measured?.cueInMs ?? 0, cueOutMs: cut };
    return measured;
}

/**
 * How long a cut item fades out over, or `undefined` when it is not cut.
 *
 * {@link CUT_FADE_MS}, or half of what is left of the item when that is less. Half rather than all of it:
 * measured in the pinned image, a one-second fill stamped to fade over its whole length was never faded at
 * all, while a two-second one fading over its last second fell cleanly to nothing on the cut. Never less
 * than {@link HARD_JOIN_MS}, the least the player can be told to buffer.
 */
export function cutFadeOf(item: Pick<RundownItem, 'cueInMs' | 'cueOutMs' | 'cutAtMs' | 'durationMs'>): number | undefined {
    const cut = cutOf(item);
    if (cut === undefined) return undefined;
    const start = item.cueInMs !== undefined && Number.isFinite(item.cueInMs) && item.cueInMs > 0 ? item.cueInMs : 0;
    return Math.max(HARD_JOIN_MS, Math.min(CUT_FADE_MS, Math.round((cut - start) / 2)));
}

/**
 * Where a record cut short for a hard marker stops, or `undefined` when it plays to its own end.
 *
 * A cut is honoured only when it is one: inside the audio the player would otherwise read. One at or past
 * the record's end (measured, or its whole length) changes nothing, and one at or before where it starts
 * would air nothing, which is dead air rather than a short record. A cut shorter than its own fade is
 * still a cut; the fade then begins before the record does and the record simply starts quiet.
 */
export function cutOf(item: Pick<RundownItem, 'cueInMs' | 'cueOutMs' | 'cutAtMs' | 'durationMs'>): number | undefined {
    const { cutAtMs } = item;
    if (cutAtMs === undefined || !Number.isFinite(cutAtMs)) return undefined;
    const start = item.cueInMs !== undefined && Number.isFinite(item.cueInMs) && item.cueInMs > 0 ? item.cueInMs : 0;
    const end = item.cueOutMs !== undefined && Number.isFinite(item.cueOutMs) ? item.cueOutMs : item.durationMs;
    if (cutAtMs <= start) return undefined;
    if (end !== undefined && cutAtMs >= end) return undefined;
    return Math.round(cutAtMs);
}

/** Milliseconds as the seconds Liquidsoap expects, without a trailing `.000`. */
const seconds = (ms: number): string => String(Math.round(ms) / 1000);

/**
 * `liq_amplify`: how much to lift or drop this record, decided before it airs.
 *
 * Liquidsoap's own name and its own default — `amplify`'s `override` parameter is
 * already `"liq_amplify"` — and, like the cue keys above, **it does nothing
 * without the operator in the graph to read it**. `radio.liq` puts an `amplify`
 * between `cue_cut` and `normalize` for exactly this.
 *
 * **The `dB` suffix is load-bearing.** The value is parsed as
 * `Scanf.sscanf s " %f dB"` with a fall back to `float_of_string`, so a bare
 * `-3.2` is not a quiet record, it is a LINEAR factor of minus three: the audio
 * inverted and amplified tenfold. The suffix is the whole difference between a
 * correction and a catastrophe, which is why the number is never formatted
 * anywhere but here.
 *
 * Absent for an unmeasured track, for a boost with no headroom to spend, for a
 * correction too small to hear, and for any record at all once
 * {@link AnnotationContext.levelingEnabled} is off. See `gainFor`, which decides
 * the first three; the fourth is decided here, before `gainFor` is even asked.
 */
function gainAnnotations(item: RundownItem, { targetLufs, speechTrimDb, levelingEnabled }: AnnotationContext): Record<string, string> {
    // A break the station wrote and spoke, which is a different level question from a record
    // somebody else mastered: see `speechGainFor`, and {@link voiceAnnotations} for the other
    // path the same audio can take to the player. Unaffected by `levelingEnabled`, which is a
    // record-only knob — see the field's own doc comment for why.
    // A programme is spoken word too, and levelled like the station's voice, but from a mastered level
    // rather than a speech engine's, and with a fetched episode's boost held under its peak as a
    // record's is: see `programmeGainFor`.
    if (isRenderItem(item) && item.programme === true) {
        return {
            liq_amplify: `${programmeGainFor(item, targetLufs, speechTrimDb, item.stationVoiced === true ? 'station' : 'mastered')} dB`,
            [VOICE_AIM_KEY]: String(speechAimLufs(targetLufs, speechTrimDb)),
        };
    }
    if (isRenderItem(item)) return voiceAnnotations(item, targetLufs, speechTrimDb);
    if (!levelingEnabled) return {};

    const gainDb = gainFor(item, targetLufs);

    return gainDb === undefined ? {} : { liq_amplify: `${gainDb} dB` };
}

/**
 * `liq_amplify` for a break, whichever way it reaches the player, and {@link VOICE_AIM_KEY} beside it.
 *
 * A break has TWO routes and they meet nothing in common downstream. Between two
 * records it is an ordinary running-order item, pushed onto the playout queue and
 * levelled by the `amplify` there. Over a record it is a cue armed against that
 * record, pushed onto the voice queue, and it goes through the mic chain instead
 * — a graph the playout queue's annotations never reach.
 *
 * So the gain is decided HERE, once, and both paths stamp what this returns. The
 * alternative was what the station actually did: a `VOICE_GAIN_DB` trim in
 * `radio.liq` that only the mic chain applied, which left a break between two
 * records ten decibels under the music with nothing in the mixer able to say so.
 *
 * Exported for the pusher, which arms the cue and has no `RundownItem` to hand.
 */
export function voiceAnnotations(measured: MeasuredLoudness, targetLufs: number, trimDb: number): Record<string, string> {
    return { liq_amplify: `${speechGainFor(measured, targetLufs, trimDb)} dB`, [VOICE_AIM_KEY]: String(speechAimLufs(targetLufs, trimDb)) };
}

/**
 * {@link DUCK_BED_KEY} and the two bounds for a talk-over cue: where the bed sits under this voice,
 * and how far it may move to get there.
 *
 * Separate from {@link voiceAnnotations} because that one is shared with the break that airs
 * BETWEEN two records, which nothing is ducked under. Exported for the pusher, which arms the cue.
 * Always all three, on `speechGainFor`'s argument: a cue without a bound would take `radio.env`'s,
 * which is not the figure the operator set.
 */
export function duckAnnotations(targetLufs: number, trimDb: number, duck: DuckSettings): Record<string, string> {
    return {
        [DUCK_BED_KEY]: String(duckBedLufsFor(targetLufs, trimDb, duck.underVoiceDb)),
        [DUCK_GAIN_KEY]: String(duck.deepestDb),
        [DUCK_MIN_KEY]: String(duck.shallowestDb),
    };
}

/**
 * How long this record overlaps its neighbours, in seconds, on both sides.
 *
 * Liquidsoap's own names, and like the keys above **they do nothing without the
 * operator in the graph to read them**, meaning a `cross` in `radio.liq`.
 *
 * **TWO keys, not the combined `liq_cross_duration`.** That was the first
 * attempt and it produced no blend at all, on every boundary, measured on a
 * rendered transition. A boundary is made of two records; the combined key sets
 * both ends of ONE record. So the outgoing item said "blend four seconds" about
 * the boundary after it, the incoming item said "blend a tenth" about the
 * boundary after IT, `cross` applied both to the same transition, and the
 * shorter one won. Since a hard join is stamped on everything that does not
 * blend, and something that does not blend follows most things that do, that
 * collapsed essentially every boundary.
 *
 * Split, the same number is stamped twice and the two ends agree: as the
 * outgoing record's END buffer, and as the incoming record's START buffer.
 * Which is why {@link AnnotationContext} carries both the successor (to compute
 * the boundary after this item) and {@link AnnotationContext.previousBlendMs}
 * (the boundary before it, already computed one hand-over ago).
 *
 * **Always stamped**, which is the one line here that looks defensive and is
 * load-bearing. `cross` needs `persist_override=true` on 2.4 or the override is
 * reset before it sizes anything, and the flip side of persist is that a stamp
 * LINGERS over every later unstamped track. So an item without one would not be
 * a hard join, it would be a blend by whatever number the last measured record
 * happened to leave behind.
 *
 * That makes this the opposite call from `liq_cue_in` above, which is omitted at
 * zero. There the default is the same as the value and silence says it; here
 * silence says "keep the last one".
 *
 * **And a boundary with no blend is stamped {@link HARD_JOIN_MS}, never zero.**
 * `blendFor` answers in the station's terms, where zero means no overlap; this
 * is where that becomes something the engine can be told, and the two are not
 * the same number. See {@link HARD_JOIN_MS} for what a zero actually does.
 */
function crossAnnotations(item: RundownItem, context: AnnotationContext): Record<string, string> {
    const out = blendOutOf(item, context);
    const into = context.previousBlendMs ?? 0;
    const cut = cutOf(item) !== undefined;

    return {
        liq_cross_end_duration: seconds(out === 0 ? HARD_JOIN_MS : out),
        liq_cross_start_duration: seconds(into === 0 ? HARD_JOIN_MS : into),
        // A fade out is not a handover: nothing comes in under a cut record to take its bass.
        ...(context.handover && out > 0 && !cut ? { [HANDOVER_KEY]: '1' } : {}),
    };
}

/**
 * The blend out of this item, for a caller that has to carry it to the next one.
 *
 * Exported so the pusher stamps ONE number on both ends of a boundary rather
 * than computing it twice from two different vantage points and hoping they
 * agree. They would not: by the time the incoming item is handed over, the
 * running order may have moved.
 */
export function blendOutOf(item: RundownItem, context: AnnotationContext): number {
    // A link said over this record's end owns the seconds a blend would have taken: it ends at the
    // record's end and the next record starts straight after. See `talk.out.ts`.
    if (item.voice?.endOf === true) return 0;
    // A record cut short fades out over the boundary's buffer and is never blended into the next item:
    // `radio.liq` fades the buffer and plays the next item after it. The buffer is still this long on
    // BOTH sides, because `cross` buffers the shorter of the two stamps; measured in the pinned image, a
    // cut whose successor was stamped a hard join buffered a tenth of a second and never faded at all.
    const fade = cutFadeOf(item);
    if (fade !== undefined) return fade;
    if (context.alignment !== undefined) return context.alignment.blendMs;
    return blendFor(item, context.next, context);
}

/**
 * The boundary out of this record lined up on the beat, or `undefined` for the plain blend.
 *
 * Only when the operator asked for it, and never where something else already owns the boundary: a
 * link said over this record's end (a hard join), and a record cut short for a hard marker (a fade
 * out). Everything about whether the two records' pulses can be lined up is `alignBlend`'s.
 *
 * The far side of a lined-up boundary is moved onto its downbeat when it is handed over, by the
 * pusher, and only when nothing has been timed from its old start: see {@link alignedStartFor}.
 */
export function alignmentOutOf(item: RundownItem, context: AnnotationContext): BeatAlignment | undefined {
    if (context.beatAlign !== true || context.next === undefined) return undefined;
    if (isRenderItem(item) || item.voice?.endOf === true || cutOf(item) !== undefined) return undefined;
    return alignBlend(item, context.next, context);
}

/**
 * Where an item starts when the boundary into it was lined up on the beat, or `undefined` to leave it.
 *
 * `into` is what the pusher remembered from the hand-over before: the item that boundary was lined up
 * against, and the downbeat it starts on. Honoured only for that item, so an order that changed in
 * between moves nothing, and never for a record carrying a talk-up: its runway was measured from the
 * cue in it was planned with, and starting it up to a bar later would put the voice over the singing.
 * Left alone, such a record is still inside the blend the outgoing one was stamped with, because a
 * lined-up blend is never longer than the intro after the downbeat.
 */
export function alignedStartFor(item: RundownItem, into: { id: string; cueInMs: number } | undefined): number | undefined {
    if (into === undefined || into.id !== item.id) return undefined;
    if (item.voice !== undefined) return undefined;
    // Lined up against the snapshot named before this record was prepared. A measurement retaken since
    // can have moved its cue points, and an old downbeat outside the new intro would start it wrongly.
    if (item.cueInMs === undefined || item.introEndMs === undefined) return undefined;
    if (into.cueInMs < item.cueInMs || into.cueInMs >= item.introEndMs) return undefined;
    return into.cueInMs;
}

/**
 * Wrap a uri in `annotate:key="value",...:uri`.
 *
 * Values are quoted, so a stream URL's own colons and query string pass through
 * untouched; quotes and backslashes inside a value are escaped.
 */
export function annotateUri(metadata: Record<string, string>, uri: string): string {
    const pairs = Object.entries(metadata).map(([key, value]) => `${key}="${value.replace(/(["\\])/g, '\\$1')}"`);
    return pairs.length === 0 ? uri : `annotate:${pairs.join(',')}:${uri}`;
}
