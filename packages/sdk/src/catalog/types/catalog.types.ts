import { DateTime } from 'luxon';
import type { Pagination } from '../../shared/types/pagination.js';
import type { PaginationInput } from '../../shared/types/pagination.js';

const __dt = (v: unknown, path: string): DateTime => {
    if (typeof v !== 'string') {
        throw new TypeError(`ContractKit: expected an ISO 8601 string at '${path}', received ${typeof v}.`);
    }
    const d = DateTime.fromISO(v);
    if (!d.isValid) throw new TypeError(`ContractKit: '${v}' at '${path}' is not a valid ISO 8601 datetime.`);
    return d;
};

/**
 * What the station has been told about a record. `neutral` is the absence of an opinion rather than
 * a middling one, and it is what rating something back to nothing means.
 * generated from [Rating](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export type Rating = 'liked' | 'neutral' | 'disliked';

/**
 * One provider's copy of a record, with whatever the station holds of it.
 *
 * PER BINDING and never per track, which is the rule the whole page is built on: one canonical
 * record may bind to several copies inside one provider, those copies are different files with
 * different loudness and different cue points, and the one that airs is the one that was resolved.
 * Collapsing them would make "clear the audio" ambiguous about which file it took.
 *
 * The failure columns are here rather than hidden because that is the question this page exists to
 * answer. A row with `attempts` and no `fetchedAt` is a remembered failure, and `lastError` with
 * `nextAttemptAt` is the whole of why a perfectly good-looking record will not play.
 * generated from [TrackBinding](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface TrackBinding {
    /** `track_sources.id`, which is also what the audio URL carries */
    sourceId: string;
    pluginId: string;
    externalId: string;
    /** False when the provider still knows the record but will not serve it here */
    playable: boolean;
    /** When the station gave up on this copy. Cleared by the next sync that sees it again */
    missingAt?: DateTime;
    /** `sync` if a playlist walk saw it, `discovered` if something looked it up */
    origin: string;
    bitrate?: number;
    format?: string;
    lastSeenAt?: DateTime;
    /** What the station holds of this copy, absent when nothing has ever fetched it. */
    byteSize?: number;
    fetchedAt?: DateTime;
    lastServedAt?: DateTime;
    /** CONSECUTIVE failures. Reset by a fetch that works */
    attempts: number;
    lastError?: string;
    nextAttemptAt?: DateTime;
}

export interface TrackBindingInput {}

/** Rehydrates every wire-encoded scalar in a TrackBinding into its runtime type. Mutates and returns `raw`. */
export function reviveTrackBinding(raw: TrackBinding): TrackBinding {
    const __o0 = raw as unknown as Record<string, unknown>;
    if (__o0['missingAt'] != null) {
        __o0['missingAt'] = __dt(__o0['missingAt'], 'TrackBinding.missingAt');
    }
    if (__o0['lastSeenAt'] != null) {
        __o0['lastSeenAt'] = __dt(__o0['lastSeenAt'], 'TrackBinding.lastSeenAt');
    }
    if (__o0['fetchedAt'] != null) {
        __o0['fetchedAt'] = __dt(__o0['fetchedAt'], 'TrackBinding.fetchedAt');
    }
    if (__o0['lastServedAt'] != null) {
        __o0['lastServedAt'] = __dt(__o0['lastServedAt'], 'TrackBinding.lastServedAt');
    }
    if (__o0['nextAttemptAt'] != null) {
        __o0['nextAttemptAt'] = __dt(__o0['nextAttemptAt'], 'TrackBinding.nextAttemptAt');
    }
    return raw;
}

/**
 * Why a measurement failed, as the station retries it.
 *
 *   unfetchable  the bytes could not be fetched: a provider was down or a link expired. Tried again within the hour
 *   truncated    the fetch stopped part of the way through. Tried again within the hour
 *   undecodable  the file itself would not decode. Tried again after a day, since retrying sooner is the same bytes again
 *
 * A failure recorded before the station kept the kind reads as `undecodable`, because that is the clock it is retried on.
 * generated from [MeasureFailure](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export type MeasureFailure = 'unfetchable' | 'undecodable' | 'truncated';

/**
 * One airing of a record, as this page needs it: when, and under which broadcast.
 * generated from [TrackPlay](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface TrackPlay {
    airedAt: DateTime;
    broadcastId?: string;
    /** What put it in the running order */
    source: string;
}

export interface TrackPlayInput {}

/** Rehydrates every wire-encoded scalar in a TrackPlay into its runtime type. Mutates and returns `raw`. */
export function reviveTrackPlay(raw: TrackPlay): TrackPlay {
    const __o0 = raw as unknown as Record<string, unknown>;
    __o0['airedAt'] = __dt(__o0['airedAt'], 'TrackPlay.airedAt');
    return raw;
}

/**
 * A record's level over time and the four cue points the station blends with, for drawing together.
 * Every time is milliseconds from the start of the file. Only a whole, current measurement answers;
 * anything else is the empty answer, which draws nothing.
 * generated from [TrackWaveform](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface TrackWaveform {
    trackId: string;
    /** Where the record starts sounding. Absent with no trusted measurement */
    cueInMs?: number;
    /** Where the intro gives way to the body of the record: the latest an incoming blend can finish */
    introEndMs?: number;
    /** Where the ending begins: the earliest an outgoing blend can start */
    outroStartMs?: number;
    /** Where the record stops sounding */
    cueOutMs?: number;
    /** The record's loudness in equal slices of the whole file, in whole dBFS from -60 (silence) to 0. Absent for a record measured before the station kept one */
    levels?: number[];
    /** The length of file the slices divide, so slice i starts at i * spanMs / levels.length. Present whenever levels is */
    spanMs?: number;
}

export interface TrackWaveformInput {}

/**
 * What a clear actually did.
 *
 * A count rather than a bare 204, because the interesting answers are the small ones: clearing the
 * audio of a record with three copies and being told `1` is the station saying two of them were
 * never here — which is a fact about the record and not about the button.
 * generated from [TrackClearResult](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface TrackClearResult {
    trackId: string;
    /** Rows this affected. Zero is an ordinary answer, not a failure */
    cleared: number;
    /** What happened, in the words the console shows */
    detail: string;
}

export interface TrackClearResultInput {}

/**
 * Where the singing starts and stops on one record, and which answer that is. Times are milliseconds
 * from the start of the file, the timeline a lyric's timings use. Never the words themselves.
 * generated from [VocalMarkersDetail](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface VocalMarkersDetail {
    trackId: string;
    /** Nobody sings on it; where the singing is; or nothing to go on */
    kind: 'instrumental' | 'ranges' | 'unknown';
    /** Where the first sung word lands, when kind is ranges */
    onsetMs?: number;
    /** Where the singing stops, when it is known */
    endMs?: number;
    /** An operator's correction, the record's timed lyrics, or neither */
    source: 'override' | 'lyrics' | 'none';
}

export interface VocalMarkersDetailInput {}

/**
 * One timed piece of a lyric line: a word, or a syllable, and when it starts being sung. Milliseconds
 * from the start of the file, as the line's own start is.
 * generated from [LyricWordDetail](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface LyricWordDetail {
    /** Where this piece starts being sung */
    atMs: number;
    /** The piece, with any space after it, so a line's pieces joined are its text exactly */
    text: string;
}

export interface LyricWordDetailInput {}

/**
 * An operator's correction: either the record is instrumental, or the singing starts at `onsetMs`.
 * generated from [VocalMarkersInput](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface VocalMarkersInput {
    /** Nobody sings on this record, whatever its lyrics say */
    instrumental?: boolean;
    /** Where the first sung word lands, from the start of the file. Required unless instrumental */
    onsetMs?: number;
    /** Where the singing stops. Optional, and after the onset */
    endMs?: number;
}

/**
 * Narrow a clear to one provider's answer, for the case where one source is wrong and the rest are
 * not. Absent clears every provider's.
 * generated from [ClearEnrichmentQuery](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface ClearEnrichmentQuery {
    provider?: string;
}

/**
 * What an artist or album list is ordered BY, where `Pagination.sort` says only which direction.
 *
 *   name    the default, and the only key every row here has
 *   albums  how many records the station holds of them. Artists only
 *   tracks  how many songs. Artists only
 *   year    when the record came out. Albums only
 *   rating  the operator's own opinion
 *
 * One enum for both lists rather than two, because the alternative is a second near-identical
 * contract whose only content is which two keys it drops. A key the row cannot answer falls back to
 * name order rather than failing: an ordering nobody can serve is a page an operator cannot open.
 * generated from [CatalogSort](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export type CatalogSort = 'name' | 'albums' | 'tracks' | 'year' | 'rating';

/**
 * Which records to show, by what the station has of them rather than by what they are.
 *
 *   cached      the audio is on this machine, so it can be committed to the running order now
 *   uncached    it is not, which for most of a library is ordinary rather than wrong
 *   unmeasured  no trustworthy measurement, so no cue points and no level decided before air
 *   benched     every copy written off, which is the one state that means it CANNOT air
 *   failing     a fetch has failed and is backing off. Not benched yet, and often the state before it
 *   suspended   kept off the station until a date, by the record itself, its release, or an artist credited on it
 * generated from [TrackState](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export type TrackState = 'cached' | 'uncached' | 'unmeasured' | 'benched' | 'failing' | 'suspended';

/**
 * What a track list is ordered BY. Its own enum for `TrackQuery`'s own reason: none of these keys
 * means anything about an artist, and `name` is spelled `title` on a song.
 *
 * `state` is deliberately absent. It is three independent booleans rather than one column, so there
 * is no ordering of it an operator would agree with: a benched record and an unmeasured one are not
 * more or less than each other.
 * generated from [TrackSort](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export type TrackSort = 'title' | 'artist' | 'album' | 'year' | 'duration' | 'rating';

/**
 * How many records one analysis plugin measured or tried to.
 * generated from [TrackAnalyzerCount](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface TrackAnalyzerCount {
    pluginId: string;
    count: number;
}

export interface TrackAnalyzerCountInput {}

/**
 * Failed measurements by kind. See `MeasureFailure`.
 * generated from [MeasureFailureCounts](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface MeasureFailureCounts {
    unfetchable: number;
    undecodable: number;
    truncated: number;
}

export interface MeasureFailureCountsInput {}

/**
 * generated from [EnrichmentExternalId](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface EnrichmentExternalId {
    /** e.g. `musicbrainz`, `wikidata` */
    source: string;
    id: string;
}

/**
 * Narrowed to http(s) by the host before it is stored, since the console renders these as
 * something a human clicks.
 * generated from [EnrichmentLink](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface EnrichmentLink {
    label: string;
    url: string;
}

/**
 * One thing the station believes, and the words it read that say so. Extracted by the host out of
 * an article a plugin handed over, rather than said by any plugin: `sourceUrl` is where a person
 * checks it and `sourceQuote` is the span that supports it, and neither is ever absent.
 * generated from [FactClaim](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface FactClaim {
    id: string;
    /** One sentence, as the DJ would say it */
    claim: string;
    category: string;
    /** `lead` for the article's own opening, `model` for what a model found */
    source: string;
    sourceProvider: string;
    sourceUrl: string;
    sourceQuote: string;
    confidence?: number;
    model?: string;
    /** Absent means never said on air */
    lastUsedAt?: DateTime;
}

export interface FactClaimInput {}

/** Rehydrates every wire-encoded scalar in a FactClaim into its runtime type. Mutates and returns `raw`. */
export function reviveFactClaim(raw: FactClaim): FactClaim {
    const __o0 = raw as unknown as Record<string, unknown>;
    if (__o0['lastUsedAt'] != null) {
        __o0['lastUsedAt'] = __dt(__o0['lastUsedAt'], 'FactClaim.lastUsedAt');
    }
    return raw;
}

/**
 * Keep something off the station for a while, without passing judgement on it
 * generated from [SuspendInput](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface SuspendInput {
    /** How long, from now. Required, because a suspension with no end is a dislike, and that has its own control. Suspending again replaces the date */
    days: number;
}

/**
 * Which part of the similarity store to draw.
 * generated from [SimilarityGraphQuery](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface SimilarityGraphQuery {
    /** A catalog artist to centre on. Absent draws the whole store, best-ranked edges first */
    around?: string;
    /** How many steps out from `around`, following edges either way. Ignored without it */
    depth?: number;
    /** Only artists the catalog holds, on both ends of every edge */
    library?: boolean;
    /** The most edges answered */
    limit?: number;
}

/**
 * One artist in the similarity graph. Keyed by its folded name rather than an id, because most of
 * the artists the sources name are not in the catalog at all.
 * generated from [SimilarityNode](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface SimilarityNode {
    /** The artist's name as the station folds it for matching. Unique in one graph */
    key: string;
    /** The catalog's spelling when the catalog holds the artist, else the source's */
    name: string;
    /** The catalog artist, when the catalog holds one. Absent for an artist only a source has named */
    artistId?: string;
}

export interface SimilarityNodeInput {}

/**
 * One artist naming another as a neighbour. DIRECTED: that A lists B says nothing about whether B
 * lists A, and both rows are answered when both exist.
 * generated from [SimilarityEdge](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface SimilarityEdge {
    /** The key of the artist whose neighbours these are */
    from: string;
    /** The key of the neighbour */
    to: string;
    /** Position in `from`'s merged answer, from 0. The one weight comparable across sources */
    rank: number;
    /** The source's own score, comparable only inside that source's answer. Absent when it gave none */
    match?: number;
    /** The plugin id whose answer named this neighbour first */
    source: string;
}

export interface SimilarityEdgeInput {}

/**
 * Rate an artist, a record or a song. Ratings are absolute: a dislike anywhere above a track
 * excludes it, and nothing the station programmes may turn that off.
 * generated from [RateInput](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface RateInput {
    rating: Rating;
}

/**
 * The canonical work, not a binding to a provider. `deadair.artists` minus the columns that
 * only ingest cares about: `artist_key` is a match key, and a row with `merged_into_id` set is
 * never read out at all.
 *
 * `imageUrl` on both contracts below is always a path under the API root, never a provider's URL:
 * `art/<uuid>` for the station's cached copy, or `art/source/<token>` for one it has not cached
 * yet, which the station fetches on first ask and serves as its own. Resolve either against the
 * API base the client already configures (the API mounts at the root and does not know the `/api`
 * prefix the edge adds). The switch from the second to the first happens server-side.
 * generated from [Artist](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface Artist {
    id: string;
    name: string;
    /** MusicBrainz artist id, absent until enrichment resolves one */
    mbid?: string;
    /** An API-relative path: the cached copy, or the station's proxy for an uncached one */
    imageUrl?: string;
    rating?: Rating;
    /** Kept off the station until this moment: a scheduling decision with an end date, which leaves `rating` alone. Absent is not suspended, and a suspension that has lapsed is simply absent */
    suspendedUntil?: DateTime;
    /** Unmerged albums credited to this artist */
    albumCount: number;
    /** Unmerged tracks credited to this artist */
    trackCount: number;
}

export interface ArtistInput {
    name: string;
    /** MusicBrainz artist id, absent until enrichment resolves one */
    mbid?: string;
    /** An API-relative path: the cached copy, or the station's proxy for an uncached one */
    imageUrl?: string;
    rating?: Rating;
}

/** Rehydrates every wire-encoded scalar in a Artist into its runtime type. Mutates and returns `raw`. */
export function reviveArtist(raw: Artist): Artist {
    const __o0 = raw as unknown as Record<string, unknown>;
    if (__o0['suspendedUntil'] != null) {
        __o0['suspendedUntil'] = __dt(__o0['suspendedUntil'], 'Artist.suspendedUntil');
    }
    return raw;
}

/**
 * generated from [Album](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface Album {
    id: string;
    name: string;
    artistId: string;
    /** Joined, so a list renders without a second request per row */
    artistName: string;
    /** MusicBrainz release-group id, absent until enrichment resolves one */
    mbid?: string;
    year?: number;
    /** An API-relative path: the cached copy, or the station's proxy for an uncached one */
    imageUrl?: string;
    rating?: Rating;
    /** Kept off the station until this moment: a scheduling decision with an end date, which leaves `rating` alone. Absent is not suspended, and a suspension that has lapsed is simply absent */
    suspendedUntil?: DateTime;
    trackCount: number;
}

export interface AlbumInput {
    name: string;
    /** MusicBrainz release-group id, absent until enrichment resolves one */
    mbid?: string;
    year?: number;
    /** An API-relative path: the cached copy, or the station's proxy for an uncached one */
    imageUrl?: string;
    rating?: Rating;
}

/** Rehydrates every wire-encoded scalar in a Album into its runtime type. Mutates and returns `raw`. */
export function reviveAlbum(raw: Album): Album {
    const __o0 = raw as unknown as Record<string, unknown>;
    if (__o0['suspendedUntil'] != null) {
        __o0['suspendedUntil'] = __dt(__o0['suspendedUntil'], 'Album.suspendedUntil');
    }
    return raw;
}

/**
 * generated from [Track](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface Track {
    id: string;
    title: string;
    artistId: string;
    artistName: string;
    /** Absent on a single ingested outside any release: `tracks.album_id` is nullable */
    albumId?: string;
    albumName?: string;
    /** The record's cover, as `Album.imageUrl` spells it. Nothing hangs art off a recording */
    albumImageUrl?: string;
    /** Display credit as written on the release ("X feat. Y"), not a join key */
    artists: string;
    genre?: string;
    year?: number;
    durationMs?: number;
    rating?: Rating;
    /** Kept off the station until this moment: a scheduling decision with an end date, which leaves `rating` alone. Absent is not suspended, and a suspension that has lapsed is simply absent */
    suspendedUntil?: DateTime;
}

export interface TrackInput {
    title: string;
    /** Display credit as written on the release ("X feat. Y"), not a join key */
    artists: string;
    genre?: string;
    year?: number;
    durationMs?: number;
    rating?: Rating;
}

/** Rehydrates every wire-encoded scalar in a Track into its runtime type. Mutates and returns `raw`. */
export function reviveTrack(raw: Track): Track {
    const __o0 = raw as unknown as Record<string, unknown>;
    if (__o0['suspendedUntil'] != null) {
        __o0['suspendedUntil'] = __dt(__o0['suspendedUntil'], 'Track.suspendedUntil');
    }
    return raw;
}

/**
 * An opinion of an artist
 * generated from [RatedArtist](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface RatedArtist {
    artist: string;
    rating: Rating;
}

/**
 * An opinion of an album, named by its artist and its title
 * generated from [RatedAlbum](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface RatedAlbum {
    artist: string;
    album: string;
    rating: Rating;
}

/**
 * An opinion of a song, named by its artist and its title. It holds for every copy of that song the library has under that artist
 * generated from [RatedTrack](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface RatedTrack {
    artist: string;
    title: string;
    rating: Rating;
}

/**
 * What the measurement sidecar made of a record.
 *
 * `complete` is NOT `analyzedAt`, and the two are separate fields for a reason `0005_music.sql`
 * argues at length: a measurement of a truncated download is confident and wrong, so every reader in
 * the app filters on `complete` and a page that showed only a date would be reporting a record as
 * measured that nothing will use the measurement of.
 * generated from [TrackAnalysis](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface TrackAnalysis {
    schemaVersion: number;
    complete: boolean;
    /** The measuring thing itself, which is not the plugin adapting it */
    analyzer?: string;
    analyzerPluginId?: string;
    analyzedAt?: DateTime;
    failedAt?: DateTime;
    failureReason?: string;
    /** The record's tempo in beats a minute, as measured from its audio. Absent where it has no pulse to report, or has not been measured for one yet */
    bpm?: number;
    /** How far to trust that tempo, from 0 to 1. Low on a record that changes tempo or feel */
    beatConfidence?: number;
    /** Where the weight of the record's sound sits, in hertz: the median spectral centroid of its sounding audio. About 130 for a dark, bass-led record to 1,500 for a bright, cymbal-heavy one. Absent where it has not been measured yet */
    brightnessHz?: number;
    /** How energetic the record is against the rest of this library, 0 the calmest and 100 the most energetic: its loudness and its brightness, each ranked here and averaged. Absent for a record with no trustworthy measurement, or while too little of the library is measured to rank against */
    energyPercentile?: number;
    /** Which measurements `energyPercentile` was ranked from. `loudness` until the record's brightness is measured and enough of the library has one to rank it against. Present whenever `energyPercentile` is */
    energyFrom?: 'loudness' | 'loudnessAndBrightness';
    /** Which kind of failure it was, which decides when the walk tries again. Present whenever `failedAt` is */
    failureCode?: MeasureFailure;
}

export interface TrackAnalysisInput {}

/** Rehydrates every wire-encoded scalar in a TrackAnalysis into its runtime type. Mutates and returns `raw`. */
export function reviveTrackAnalysis(raw: TrackAnalysis): TrackAnalysis {
    const __o0 = raw as unknown as Record<string, unknown>;
    if (__o0['analyzedAt'] != null) {
        __o0['analyzedAt'] = __dt(__o0['analyzedAt'], 'TrackAnalysis.analyzedAt');
    }
    if (__o0['failedAt'] != null) {
        __o0['failedAt'] = __dt(__o0['failedAt'], 'TrackAnalysis.failedAt');
    }
    return raw;
}

/**
 * One timed line of a record's lyrics. Times are milliseconds from the start of the file.
 * generated from [LyricLineDetail](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface LyricLineDetail {
    /** Where the line starts */
    atMs: number;
    /** Where the line ends, when the source published one. Absent rather than guessed */
    endMs?: number;
    /** The words of the line. Empty for a gap the source marked between lines */
    text: string;
    /** The line cut where its source timed each word, in order, when the source times words. Joined, the pieces are text */
    words?: LyricWordDetail[];
}

export interface LyricLineDetailInput {}

/**
 * Pagination plus a name filter. Every list operation here takes it, so the console's search box
 * narrows server-side rather than filtering one page client-side and lying about the total.
 * generated from [CatalogQuery](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface CatalogQuery extends Pagination {
    search?: string;
    sortBy?: CatalogSort;
}

export interface CatalogQueryInput extends PaginationInput {
    search?: string;
    sortBy?: CatalogSort;
}

/**
 * How much of the library is in each state, over the whole filtered set rather than this page.
 *
 * The aggregate is what an operator reads first — "13 of 581 measured" is the sentence that made
 * [analysis-queue-ordering](https://github.com/robert-dean/deadair/discussions/5) necessary, and it was a psql query then. `total` is the
 * same number as `meta.total` when nothing is filtered, and is repeated here so the counts can be
 * read as N of M without reaching into the pager.
 * generated from [TrackStateCounts](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface TrackStateCounts {
    total: number;
    cached: number;
    measured: number;
    enriched: number;
    benched: number;
    failing: number;
    /** Kept off the station right now by a suspension on the record, its release or a credited artist */
    suspended: number;
    /** A lyrics source has the words of it. The words themselves are at `/catalog/tracks/{id}/lyrics` */
    lyrics: number;
    /** A lyrics source has the timing of its lines, which says when the singing starts */
    synced: number;
    /** A lyrics source says nobody sings on it */
    instrumental: number;
    /** A model has judged what mood it is in */
    moods: number;
    /** Which analysis plugins measured the records, or tried to, most first. What the `analyzer` filter is chosen from */
    analyzers: TrackAnalyzerCount[];
    /** How many measurements failed, by kind */
    measureFailures: MeasureFailureCounts;
}

export interface TrackStateCountsInput {}

/**
 * `releaseDate` is a string and not `datetime` because it is a partial date: MusicBrainz answers
 * `1997`, `1997-06` or `1997-06-24` depending on what is actually known about the release, and the
 * SDK types it the same way. A `datetime` would reject the first two or invent a day and a time
 * for them, which is a precision the source never claimed.
 * generated from [TrackEnrichmentData](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface TrackEnrichmentData {
    artist?: string;
    title?: string;
    album?: string;
    year?: number;
    releaseDate?: string;
    genres?: string[];
    moods?: string[];
    biography?: string;
    /** Short lines, each independently speakable */
    facts?: string[];
    /** Not an integer: a tempo a source measured rather than declared is fractional */
    bpm?: number;
    musicalKey?: string;
    label?: string;
    isrc?: string;
    /** The provider's picture as the station serves it: `art/<id>` once cached, else the station's proxy `art/source/<token>`. Never the URL the plugin supplied */
    artworkUrl?: string;
    externalIds?: EnrichmentExternalId[];
    links?: EnrichmentLink[];
    /** What the plugin said that the SDK has no field for. Per provider only: the merged view drops it. Never holds a URL: any string with one is dropped when read, along with the key or array element that held it */
    extra?: Record<string, unknown>;
}

/**
 * generated from [ArtistEnrichmentData](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface ArtistEnrichmentData {
    name?: string;
    biography?: string;
    /** The provider's picture as the station serves it: `art/<id>` once cached, else the station's proxy `art/source/<token>`. Never the URL the plugin supplied */
    imageUrl?: string;
    genres?: string[];
    facts?: string[];
    externalIds?: EnrichmentExternalId[];
    links?: EnrichmentLink[];
    extra?: Record<string, unknown>;
}

/**
 * generated from [AlbumEnrichmentData](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface AlbumEnrichmentData {
    name?: string;
    /** The record's own credit, which is not always the track's */
    artist?: string;
    year?: number;
    /** Partial, exactly as on TrackEnrichmentData */
    releaseDate?: string;
    label?: string;
    genres?: string[];
    facts?: string[];
    /** The provider's picture as the station serves it: `art/<id>` once cached, else the station's proxy `art/source/<token>`. Never the URL the plugin supplied */
    artworkUrl?: string;
    externalIds?: EnrichmentExternalId[];
    links?: EnrichmentLink[];
    extra?: Record<string, unknown>;
}

/**
 * generated from [SimilarityGraph](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface SimilarityGraph {
    /** Every artist an edge names, once */
    nodes: SimilarityNode[];
    edges: SimilarityEdge[];
    /** More edges matched than `limit` allowed */
    truncated: boolean;
}

export interface SimilarityGraphInput {}

/**
 * One page of artists, with the totals the request was counted against
 * generated from [ArtistPage](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface ArtistPage {
    meta: Pagination;
    data: Artist[];
}

export interface ArtistPageInput {
    meta: PaginationInput;
    data: ArtistInput[];
}

/** Rehydrates every wire-encoded scalar in a ArtistPage into its runtime type. Mutates and returns `raw`. */
export function reviveArtistPage(raw: ArtistPage): ArtistPage {
    const __o0 = raw as unknown as Record<string, unknown>;
    {
        const __a1 = __o0['data'] as unknown[];
        for (let __i2 = 0; __i2 < __a1.length; __i2++) {
            reviveArtist(__a1[__i2] as never);
        }
    }
    return raw;
}

/**
 * One page of albums
 * generated from [AlbumPage](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface AlbumPage {
    meta: Pagination;
    data: Album[];
}

export interface AlbumPageInput {
    meta: PaginationInput;
    data: AlbumInput[];
}

/** Rehydrates every wire-encoded scalar in a AlbumPage into its runtime type. Mutates and returns `raw`. */
export function reviveAlbumPage(raw: AlbumPage): AlbumPage {
    const __o0 = raw as unknown as Record<string, unknown>;
    {
        const __a1 = __o0['data'] as unknown[];
        for (let __i2 = 0; __i2 < __a1.length; __i2++) {
            reviveAlbum(__a1[__i2] as never);
        }
    }
    return raw;
}

/**
 * A track as a LIST shows it: the record, plus three facts about what the station has of it.
 *
 * Three booleans and no more, deliberately. They are what a row can afford — one `exists` each, off
 * the query that was already running — and everything wider (which providers, how many bytes, why the
 * last fetch failed) is `TrackDetail`'s, one click away. A fourth would be the beginning of putting
 * the detail page in a table cell.
 * generated from [TrackRow](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface TrackRow extends Track {
    /** The bytes are on this machine */
    hasAudio: boolean;
    /** Measured, COMPLETE, and at a schema version the station still trusts */
    measured: boolean;
    /** At least one provider has answered about it */
    enriched: boolean;
    /** Kept off the station right now, by a suspension on the record, its release or an artist credited on it. `suspendedUntil` is only the record's own. Absent or false is not suspended */
    suspended?: boolean;
}

export interface TrackRowInput extends TrackInput {}

/** Rehydrates every wire-encoded scalar in a TrackRow into its runtime type. Mutates and returns `raw`. */
export function reviveTrackRow(raw: TrackRow): TrackRow {
    reviveTrack(raw as never);
    return raw;
}

/**
 * What the operator has said about the records, as a file to keep or to take to another station. Each
 * opinion names its record by artist and title rather than by any id, because the receiving station
 * reads its own library and gives every record its own ids. `neutral` is never in one: it is no opinion
 * generated from [RatingsFile](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface RatingsFile {
    /** Says the file is a ratings file */
    format: 'deadair.ratings';
    /** The version of the document's shape. This station reads version 1 */
    version: number;
    artists: RatedArtist[];
    albums: RatedAlbum[];
    tracks: RatedTrack[];
}

/**
 * Everything one record has accumulated, in one read.
 *
 * The enrichment is deliberately NOT here. It has its own operation already, answering
 * `TrackEnrichmentDetail` with every provider's payload and the station's own sourced claims, and
 * the console draws it through the same panel the list uses. One enrichment shape rather than two.
 * generated from [TrackDetail](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface TrackDetail extends Track {
    bindings: TrackBinding[];
    /** Absent for a record the walk has not reached */
    analysis?: TrackAnalysis;
    /** The most recent airings, newest first */
    plays: TrackPlay[];
    /** How many times in all, which the list above is only the head of */
    playCount: number;
}

export interface TrackDetailInput extends TrackInput {
    bindings: TrackBindingInput[];
    /** Absent for a record the walk has not reached */
    analysis?: TrackAnalysisInput;
    /** The most recent airings, newest first */
    plays: TrackPlayInput[];
}

/** Rehydrates every wire-encoded scalar in a TrackDetail into its runtime type. Mutates and returns `raw`. */
export function reviveTrackDetail(raw: TrackDetail): TrackDetail {
    const __o0 = raw as unknown as Record<string, unknown>;
    reviveTrack(raw as never);
    {
        const __a1 = __o0['bindings'] as unknown[];
        for (let __i2 = 0; __i2 < __a1.length; __i2++) {
            reviveTrackBinding(__a1[__i2] as never);
        }
    }
    if (__o0['analysis'] != null) {
        reviveTrackAnalysis(__o0['analysis'] as never);
    }
    {
        const __a3 = __o0['plays'] as unknown[];
        for (let __i4 = 0; __i4 < __a3.length; __i4++) {
            reviveTrackPlay(__a3[__i4] as never);
        }
    }
    return raw;
}

/**
 * The station's answer for one record's lyrics: the words from the source it believes, or that nobody
 * sings on it, or nothing. Timings count from the start of the file, as the vocal markers' do, so a
 * player following along adds the record's cue-in to how long it has been on air.
 * generated from [TrackLyrics](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface TrackLyrics {
    trackId: string;
    /** The words are here; a source says nobody sings on it; or no source has an answer yet */
    kind: 'words' | 'instrumental' | 'none';
    /** The plugin whose answer this is, when kind is words or instrumental */
    provider?: string;
    /** The words without timings, when that source has them */
    plain?: string;
    /** The timed lines, when that source has them. Preferred over plain when choosing a source */
    synced?: LyricLineDetail[];
    /** A BCP 47 tag, when the source stated one */
    language?: string;
}

export interface TrackLyricsInput {}

/**
 * One lyrics source's answer for one record. A source that was asked and had nothing is not listed.
 * generated from [TrackLyricsSource](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface TrackLyricsSource {
    /** The plugin that answered */
    provider: string;
    /** The source's own id for what it matched */
    providerRef?: string;
    plain?: string;
    synced?: LyricLineDetail[];
    language?: string;
    /** The source says nobody sings on this record, so it holds no words */
    instrumental: boolean;
    fetchedAt: DateTime;
}

export interface TrackLyricsSourceInput {}

/** Rehydrates every wire-encoded scalar in a TrackLyricsSource into its runtime type. Mutates and returns `raw`. */
export function reviveTrackLyricsSource(raw: TrackLyricsSource): TrackLyricsSource {
    const __o0 = raw as unknown as Record<string, unknown>;
    __o0['fetchedAt'] = __dt(__o0['fetchedAt'], 'TrackLyricsSource.fetchedAt');
    return raw;
}

/**
 * A track list, narrowed by what the station has of each record as well as by name.
 *
 * Its own contract rather than a field on `CatalogQuery`, because that one is shared with the artist
 * and album lists where none of these states means anything.
 * generated from [TrackQuery](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface TrackQuery extends Omit<CatalogQuery, 'sortBy'> {
    state?: TrackState;
    sortBy?: TrackSort;
    /** Only records this analysis plugin measured, or tried to and failed. The selector for measuring a detector's records again */
    analyzer?: string;
    /** Only records whose measurement failed this way */
    measureFailure?: MeasureFailure;
}

export interface TrackQueryInput extends Omit<CatalogQueryInput, 'sortBy'> {
    state?: TrackState;
    sortBy?: TrackSort;
    /** Only records this analysis plugin measured, or tried to and failed. The selector for measuring a detector's records again */
    analyzer?: string;
    /** Only records whose measurement failed this way */
    measureFailure?: MeasureFailure;
}

/**
 * One provider's stored answer. `found: false` is a recorded miss, which is a fact rather than a
 * failure: the provider was asked, had nothing, and is not asked again until `expiresAt`. A provider
 * that could not be asked at all is `failed` instead, and the two never both hold.
 * generated from [TrackEnrichmentSource](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface TrackEnrichmentSource {
    provider: string;
    /** The id it was fetched under. Provenance, not identity */
    providerRef?: string;
    fetchedAt: DateTime;
    expiresAt?: DateTime;
    /** Past its TTL, so the next pass will ask again */
    stale: boolean;
    found: boolean;
    /** The last attempt errored, so `expiresAt` is a backoff rather than a TTL */
    failed: boolean;
    data: TrackEnrichmentData;
}

export interface TrackEnrichmentSourceInput {
    data: TrackEnrichmentData;
}

/** Rehydrates every wire-encoded scalar in a TrackEnrichmentSource into its runtime type. Mutates and returns `raw`. */
export function reviveTrackEnrichmentSource(raw: TrackEnrichmentSource): TrackEnrichmentSource {
    const __o0 = raw as unknown as Record<string, unknown>;
    __o0['fetchedAt'] = __dt(__o0['fetchedAt'], 'TrackEnrichmentSource.fetchedAt');
    if (__o0['expiresAt'] != null) {
        __o0['expiresAt'] = __dt(__o0['expiresAt'], 'TrackEnrichmentSource.expiresAt');
    }
    return raw;
}

/**
 * generated from [ArtistEnrichmentSource](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface ArtistEnrichmentSource {
    provider: string;
    providerRef?: string;
    fetchedAt: DateTime;
    expiresAt?: DateTime;
    stale: boolean;
    found: boolean;
    /** The last attempt errored, so `expiresAt` is a backoff rather than a TTL */
    failed: boolean;
    data: ArtistEnrichmentData;
}

export interface ArtistEnrichmentSourceInput {
    data: ArtistEnrichmentData;
}

/** Rehydrates every wire-encoded scalar in a ArtistEnrichmentSource into its runtime type. Mutates and returns `raw`. */
export function reviveArtistEnrichmentSource(raw: ArtistEnrichmentSource): ArtistEnrichmentSource {
    const __o0 = raw as unknown as Record<string, unknown>;
    __o0['fetchedAt'] = __dt(__o0['fetchedAt'], 'ArtistEnrichmentSource.fetchedAt');
    if (__o0['expiresAt'] != null) {
        __o0['expiresAt'] = __dt(__o0['expiresAt'], 'ArtistEnrichmentSource.expiresAt');
    }
    return raw;
}

/**
 * generated from [AlbumEnrichmentSource](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface AlbumEnrichmentSource {
    provider: string;
    providerRef?: string;
    fetchedAt: DateTime;
    expiresAt?: DateTime;
    stale: boolean;
    found: boolean;
    /** The last attempt errored, so `expiresAt` is a backoff rather than a TTL */
    failed: boolean;
    data: AlbumEnrichmentData;
}

export interface AlbumEnrichmentSourceInput {
    data: AlbumEnrichmentData;
}

/** Rehydrates every wire-encoded scalar in a AlbumEnrichmentSource into its runtime type. Mutates and returns `raw`. */
export function reviveAlbumEnrichmentSource(raw: AlbumEnrichmentSource): AlbumEnrichmentSource {
    const __o0 = raw as unknown as Record<string, unknown>;
    __o0['fetchedAt'] = __dt(__o0['fetchedAt'], 'AlbumEnrichmentSource.fetchedAt');
    if (__o0['expiresAt'] != null) {
        __o0['expiresAt'] = __dt(__o0['expiresAt'], 'AlbumEnrichmentSource.expiresAt');
    }
    return raw;
}

/**
 * One page of tracks, with what the station has of each and of the whole set
 * generated from [TrackPage](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface TrackPage {
    meta: Pagination;
    data: TrackRow[];
    states: TrackStateCounts;
}

export interface TrackPageInput {
    meta: PaginationInput;
    data: TrackRowInput[];
    states: TrackStateCountsInput;
}

/** Rehydrates every wire-encoded scalar in a TrackPage into its runtime type. Mutates and returns `raw`. */
export function reviveTrackPage(raw: TrackPage): TrackPage {
    const __o0 = raw as unknown as Record<string, unknown>;
    {
        const __a1 = __o0['data'] as unknown[];
        for (let __i2 = 0; __i2 < __a1.length; __i2++) {
            reviveTrackRow(__a1[__i2] as never);
        }
    }
    return raw;
}

/**
 * Every lyrics source's answer for one record, in the order the station believes them.
 * generated from [TrackLyricsSources](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface TrackLyricsSources {
    trackId: string;
    sources: TrackLyricsSource[];
}

export interface TrackLyricsSourcesInput {}

/** Rehydrates every wire-encoded scalar in a TrackLyricsSources into its runtime type. Mutates and returns `raw`. */
export function reviveTrackLyricsSources(raw: TrackLyricsSources): TrackLyricsSources {
    const __o0 = raw as unknown as Record<string, unknown>;
    {
        const __a1 = __o0['sources'] as unknown[];
        for (let __i2 = 0; __i2 < __a1.length; __i2++) {
            reviveTrackLyricsSource(__a1[__i2] as never);
        }
    }
    return raw;
}

/**
 * Every provider's answer, plus the same merge the promotion step used, so the console and the
 * canonical columns cannot tell different stories. `sources` is empty on a row the walk has not
 * reached yet.
 *
 * `claims` sits beside them rather than inside `merged`, because a claim is the host's own and not
 * any provider's. The articles they were read out of are deliberately NOT here: raw source prose is
 * stored and never sent.
 * generated from [TrackEnrichmentDetail](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface TrackEnrichmentDetail {
    trackId: string;
    merged: TrackEnrichmentData;
    sources: TrackEnrichmentSource[];
    claims: FactClaim[];
}

export interface TrackEnrichmentDetailInput {
    merged: TrackEnrichmentData;
    sources: TrackEnrichmentSourceInput[];
    claims: FactClaimInput[];
}

/** Rehydrates every wire-encoded scalar in a TrackEnrichmentDetail into its runtime type. Mutates and returns `raw`. */
export function reviveTrackEnrichmentDetail(raw: TrackEnrichmentDetail): TrackEnrichmentDetail {
    const __o0 = raw as unknown as Record<string, unknown>;
    {
        const __a1 = __o0['sources'] as unknown[];
        for (let __i2 = 0; __i2 < __a1.length; __i2++) {
            reviveTrackEnrichmentSource(__a1[__i2] as never);
        }
    }
    {
        const __a3 = __o0['claims'] as unknown[];
        for (let __i4 = 0; __i4 < __a3.length; __i4++) {
            reviveFactClaim(__a3[__i4] as never);
        }
    }
    return raw;
}

/**
 * generated from [ArtistEnrichmentDetail](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface ArtistEnrichmentDetail {
    artistId: string;
    merged: ArtistEnrichmentData;
    sources: ArtistEnrichmentSource[];
    claims: FactClaim[];
}

export interface ArtistEnrichmentDetailInput {
    merged: ArtistEnrichmentData;
    sources: ArtistEnrichmentSourceInput[];
    claims: FactClaimInput[];
}

/** Rehydrates every wire-encoded scalar in a ArtistEnrichmentDetail into its runtime type. Mutates and returns `raw`. */
export function reviveArtistEnrichmentDetail(raw: ArtistEnrichmentDetail): ArtistEnrichmentDetail {
    const __o0 = raw as unknown as Record<string, unknown>;
    {
        const __a1 = __o0['sources'] as unknown[];
        for (let __i2 = 0; __i2 < __a1.length; __i2++) {
            reviveArtistEnrichmentSource(__a1[__i2] as never);
        }
    }
    {
        const __a3 = __o0['claims'] as unknown[];
        for (let __i4 = 0; __i4 < __a3.length; __i4++) {
            reviveFactClaim(__a3[__i4] as never);
        }
    }
    return raw;
}

/**
 * generated from [AlbumEnrichmentDetail](../../../../../apps/api/data/contracts/catalog/catalog.types.ck)
 */
export interface AlbumEnrichmentDetail {
    albumId: string;
    merged: AlbumEnrichmentData;
    sources: AlbumEnrichmentSource[];
    claims: FactClaim[];
}

export interface AlbumEnrichmentDetailInput {
    merged: AlbumEnrichmentData;
    sources: AlbumEnrichmentSourceInput[];
    claims: FactClaimInput[];
}

/** Rehydrates every wire-encoded scalar in a AlbumEnrichmentDetail into its runtime type. Mutates and returns `raw`. */
export function reviveAlbumEnrichmentDetail(raw: AlbumEnrichmentDetail): AlbumEnrichmentDetail {
    const __o0 = raw as unknown as Record<string, unknown>;
    {
        const __a1 = __o0['sources'] as unknown[];
        for (let __i2 = 0; __i2 < __a1.length; __i2++) {
            reviveAlbumEnrichmentSource(__a1[__i2] as never);
        }
    }
    {
        const __a3 = __o0['claims'] as unknown[];
        for (let __i4 = 0; __i4 < __a3.length; __i4++) {
            reviveFactClaim(__a3[__i4] as never);
        }
    }
    return raw;
}
