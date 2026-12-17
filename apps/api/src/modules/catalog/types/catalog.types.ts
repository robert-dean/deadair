import { z } from 'zod';
import { DateTime } from 'luxon';
import { Pagination } from '../../shared/types/pagination.js';
import { PaginationInput } from '../../shared/types/pagination.js';

const _ZodDatetime = z.preprocess(
    val => (typeof val === 'string' ? DateTime.fromISO(val) : val),
    z.custom<DateTime>(val => val instanceof DateTime && val.isValid, { message: 'Must be in ISO 8601 format' }),
);

/**
 * What the station has been told about a record. `neutral` is the absence of an opinion rather than
 * a middling one, and it is what rating something back to nothing means.
 * generated from [Rating](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const Rating = z.enum(['liked', 'neutral', 'disliked']);
export type Rating = z.infer<typeof Rating>;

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
 * generated from [TrackBinding](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const TrackBinding = z.strictObject({
    sourceId: z.uuid().describe('`track_sources.id`, which is also what the audio URL carries'),
    pluginId: z.string().min(1).max(200),
    externalId: z.string().min(1).max(400),
    playable: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .describe('False when the provider still knows the record but will not serve it here'),
    missingAt: _ZodDatetime.optional().describe('When the station gave up on this copy. Cleared by the next sync that sees it again'),
    origin: z.string().min(1).max(40).describe('`sync` if a playlist walk saw it, `discovered` if something looked it up'),
    bitrate: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)).optional(),
    format: z.string().max(100).optional(),
    lastSeenAt: _ZodDatetime.optional(),
    byteSize: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .optional()
        .describe('What the station holds of this copy, absent when nothing has ever fetched it.'),
    fetchedAt: _ZodDatetime.optional(),
    lastServedAt: _ZodDatetime.optional(),
    attempts: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('CONSECUTIVE failures. Reset by a fetch that works'),
    lastError: z.string().max(2000).optional(),
    nextAttemptAt: _ZodDatetime.optional(),
});
export type TrackBinding = z.infer<typeof TrackBinding>;

export const TrackBindingInput = z.strictObject({});
export type TrackBindingInput = z.infer<typeof TrackBindingInput>;

/**
 * Why a measurement failed, as the station retries it.
 *
 *   unfetchable  the bytes could not be fetched: a provider was down or a link expired. Tried again within the hour
 *   truncated    the fetch stopped part of the way through. Tried again within the hour
 *   undecodable  the file itself would not decode. Tried again after a day, since retrying sooner is the same bytes again
 *
 * A failure recorded before the station kept the kind reads as `undecodable`, because that is the clock it is retried on.
 * generated from [MeasureFailure](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const MeasureFailure = z.enum(['unfetchable', 'undecodable', 'truncated']);
export type MeasureFailure = z.infer<typeof MeasureFailure>;

/**
 * One airing of a record, as this page needs it: when, and under which broadcast.
 * generated from [TrackPlay](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const TrackPlay = z.strictObject({
    airedAt: _ZodDatetime,
    broadcastId: z.uuid().optional(),
    source: z.string().min(1).max(100).describe('What put it in the running order'),
});
export type TrackPlay = z.infer<typeof TrackPlay>;

export const TrackPlayInput = z.strictObject({});
export type TrackPlayInput = z.infer<typeof TrackPlayInput>;

/**
 * A record's level over time and the four cue points the station blends with, for drawing together.
 * Every time is milliseconds from the start of the file. Only a whole, current measurement answers;
 * anything else is the empty answer, which draws nothing.
 * generated from [TrackWaveform](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const TrackWaveform = z.strictObject({
    trackId: z.uuid(),
    cueInMs: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .optional()
        .describe('Where the record starts sounding. Absent with no trusted measurement'),
    introEndMs: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .optional()
        .describe('Where the intro gives way to the body of the record: the latest an incoming blend can finish'),
    outroStartMs: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .optional()
        .describe('Where the ending begins: the earliest an outgoing blend can start'),
    cueOutMs: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .optional()
        .describe('Where the record stops sounding'),
    levels: z
        .array(z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(-60).max(0)))
        .optional()
        .describe(
            "The record's loudness in equal slices of the whole file, in whole dBFS from -60 (silence) to 0. Absent for a record measured before the station kept one",
        ),
    spanMs: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1))
        .optional()
        .describe('The length of file the slices divide, so slice i starts at i * spanMs / levels.length. Present whenever levels is'),
});
export type TrackWaveform = z.infer<typeof TrackWaveform>;

export const TrackWaveformInput = z.strictObject({});
export type TrackWaveformInput = z.infer<typeof TrackWaveformInput>;

/**
 * What a clear actually did.
 *
 * A count rather than a bare 204, because the interesting answers are the small ones: clearing the
 * audio of a record with three copies and being told `1` is the station saying two of them were
 * never here — which is a fact about the record and not about the button.
 * generated from [TrackClearResult](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const TrackClearResult = z.strictObject({
    trackId: z.uuid(),
    cleared: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('Rows this affected. Zero is an ordinary answer, not a failure'),
    detail: z.string().min(1).max(400).describe('What happened, in the words the console shows'),
});
export type TrackClearResult = z.infer<typeof TrackClearResult>;

export const TrackClearResultInput = z.strictObject({});
export type TrackClearResultInput = z.infer<typeof TrackClearResultInput>;

/**
 * Where the singing starts and stops on one record, and which answer that is. Times are milliseconds
 * from the start of the file, the timeline a lyric's timings use. Never the words themselves.
 * generated from [VocalMarkersDetail](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const VocalMarkersDetail = z.strictObject({
    trackId: z.uuid(),
    kind: z.enum(['instrumental', 'ranges', 'unknown']).describe('Nobody sings on it; where the singing is; or nothing to go on'),
    onsetMs: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .optional()
        .describe('Where the first sung word lands, when kind is ranges'),
    endMs: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .optional()
        .describe('Where the singing stops, when it is known'),
    source: z.enum(['override', 'lyrics', 'none']).describe("An operator's correction, the record's timed lyrics, or neither"),
});
export type VocalMarkersDetail = z.infer<typeof VocalMarkersDetail>;

export const VocalMarkersDetailInput = z.strictObject({});
export type VocalMarkersDetailInput = z.infer<typeof VocalMarkersDetailInput>;

/**
 * One timed piece of a lyric line: a word, or a syllable, and when it starts being sung. Milliseconds
 * from the start of the file, as the line's own start is.
 * generated from [LyricWordDetail](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const LyricWordDetail = z.strictObject({
    atMs: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('Where this piece starts being sung'),
    text: z.string().describe("The piece, with any space after it, so a line's pieces joined are its text exactly"),
});
export type LyricWordDetail = z.infer<typeof LyricWordDetail>;

export const LyricWordDetailInput = z.strictObject({});
export type LyricWordDetailInput = z.infer<typeof LyricWordDetailInput>;

/**
 * An operator's correction: either the record is instrumental, or the singing starts at `onsetMs`.
 * generated from [VocalMarkersInput](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const VocalMarkersInput = z.strictObject({
    instrumental: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .default(false)
        .describe('Nobody sings on this record, whatever its lyrics say'),
    onsetMs: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .optional()
        .describe('Where the first sung word lands, from the start of the file. Required unless instrumental'),
    endMs: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .optional()
        .describe('Where the singing stops. Optional, and after the onset'),
});
export type VocalMarkersInput = z.infer<typeof VocalMarkersInput>;

/**
 * Narrow a clear to one provider's answer, for the case where one source is wrong and the rest are
 * not. Absent clears every provider's.
 * generated from [ClearEnrichmentQuery](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const ClearEnrichmentQuery = z.strictObject({
    provider: z.string().min(1).max(200).optional(),
});
export type ClearEnrichmentQuery = z.infer<typeof ClearEnrichmentQuery>;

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
 * generated from [CatalogSort](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const CatalogSort = z.enum(['name', 'albums', 'tracks', 'year', 'rating']);
export type CatalogSort = z.infer<typeof CatalogSort>;

/**
 * Which records to show, by what the station has of them rather than by what they are.
 *
 *   cached      the audio is on this machine, so it can be committed to the running order now
 *   uncached    it is not, which for most of a library is ordinary rather than wrong
 *   unmeasured  no trustworthy measurement, so no cue points and no level decided before air
 *   benched     every copy written off, which is the one state that means it CANNOT air
 *   failing     a fetch has failed and is backing off. Not benched yet, and often the state before it
 *   suspended   kept off the station until a date, by the record itself, its release, or an artist credited on it
 * generated from [TrackState](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const TrackState = z.enum(['cached', 'uncached', 'unmeasured', 'benched', 'failing', 'suspended']);
export type TrackState = z.infer<typeof TrackState>;

/**
 * What a track list is ordered BY. Its own enum for `TrackQuery`'s own reason: none of these keys
 * means anything about an artist, and `name` is spelled `title` on a song.
 *
 * `state` is deliberately absent. It is three independent booleans rather than one column, so there
 * is no ordering of it an operator would agree with: a benched record and an unmeasured one are not
 * more or less than each other.
 * generated from [TrackSort](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const TrackSort = z.enum(['title', 'artist', 'album', 'year', 'duration', 'rating']);
export type TrackSort = z.infer<typeof TrackSort>;

/**
 * How many records one analysis plugin measured or tried to.
 * generated from [TrackAnalyzerCount](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const TrackAnalyzerCount = z.strictObject({
    pluginId: z.string().min(1).max(200),
    count: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
});
export type TrackAnalyzerCount = z.infer<typeof TrackAnalyzerCount>;

export const TrackAnalyzerCountInput = z.strictObject({});
export type TrackAnalyzerCountInput = z.infer<typeof TrackAnalyzerCountInput>;

/**
 * Failed measurements by kind. See `MeasureFailure`.
 * generated from [MeasureFailureCounts](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const MeasureFailureCounts = z.strictObject({
    unfetchable: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
    undecodable: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
    truncated: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
});
export type MeasureFailureCounts = z.infer<typeof MeasureFailureCounts>;

export const MeasureFailureCountsInput = z.strictObject({});
export type MeasureFailureCountsInput = z.infer<typeof MeasureFailureCountsInput>;

/**
 * generated from [EnrichmentExternalId](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const EnrichmentExternalId = z.strictObject({
    source: z.string().min(1).max(200).describe('e.g. `musicbrainz`, `wikidata`'),
    id: z.string().min(1).max(200),
});
export type EnrichmentExternalId = z.infer<typeof EnrichmentExternalId>;

/**
 * Narrowed to http(s) by the host before it is stored, since the console renders these as
 * something a human clicks.
 * generated from [EnrichmentLink](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const EnrichmentLink = z.strictObject({
    label: z.string().min(1).max(200),
    url: z.string().min(1).max(2000),
});
export type EnrichmentLink = z.infer<typeof EnrichmentLink>;

/**
 * One thing the station believes, and the words it read that say so. Extracted by the host out of
 * an article a plugin handed over, rather than said by any plugin: `sourceUrl` is where a person
 * checks it and `sourceQuote` is the span that supports it, and neither is ever absent.
 * generated from [FactClaim](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const FactClaim = z.strictObject({
    id: z.uuid(),
    claim: z.string().min(1).max(500).describe('One sentence, as the DJ would say it'),
    category: z.string().min(1).max(40),
    source: z.string().min(1).max(20).describe("`lead` for the article's own opening, `model` for what a model found"),
    sourceProvider: z.string().min(1).max(200),
    sourceUrl: z.string().min(1).max(2000),
    sourceQuote: z.string().min(1).max(2000),
    confidence: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number()).optional(),
    model: z.string().max(200).optional(),
    lastUsedAt: _ZodDatetime.optional().describe('Absent means never said on air'),
});
export type FactClaim = z.infer<typeof FactClaim>;

export const FactClaimInput = z.strictObject({});
export type FactClaimInput = z.infer<typeof FactClaimInput>;

/**
 * Keep something off the station for a while, without passing judgement on it
 * generated from [SuspendInput](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const SuspendInput = z.strictObject({
    days: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1).max(365))
        .describe(
            'How long, from now. Required, because a suspension with no end is a dislike, and that has its own control. Suspending again replaces the date',
        ),
});
export type SuspendInput = z.infer<typeof SuspendInput>;

/**
 * Which part of the similarity store to draw.
 * generated from [SimilarityGraphQuery](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const SimilarityGraphQuery = z.strictObject({
    around: z.uuid().optional().describe('A catalog artist to centre on. Absent draws the whole store, best-ranked edges first'),
    depth: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1).max(2))
        .default(1)
        .describe('How many steps out from `around`, following edges either way. Ignored without it'),
    library: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .default(false)
        .describe('Only artists the catalog holds, on both ends of every edge'),
    limit: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1).max(2000))
        .default(500)
        .describe('The most edges answered'),
});
export type SimilarityGraphQuery = z.infer<typeof SimilarityGraphQuery>;

/**
 * One artist in the similarity graph. Keyed by its folded name rather than an id, because most of
 * the artists the sources name are not in the catalog at all.
 * generated from [SimilarityNode](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const SimilarityNode = z.strictObject({
    key: z.string().describe("The artist's name as the station folds it for matching. Unique in one graph"),
    name: z.string().describe("The catalog's spelling when the catalog holds the artist, else the source's"),
    artistId: z.uuid().optional().describe('The catalog artist, when the catalog holds one. Absent for an artist only a source has named'),
});
export type SimilarityNode = z.infer<typeof SimilarityNode>;

export const SimilarityNodeInput = z.strictObject({});
export type SimilarityNodeInput = z.infer<typeof SimilarityNodeInput>;

/**
 * One artist naming another as a neighbour. DIRECTED: that A lists B says nothing about whether B
 * lists A, and both rows are answered when both exist.
 * generated from [SimilarityEdge](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const SimilarityEdge = z.strictObject({
    from: z.string().describe('The key of the artist whose neighbours these are'),
    to: z.string().describe('The key of the neighbour'),
    rank: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe("Position in `from`'s merged answer, from 0. The one weight comparable across sources"),
    match: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number())
        .optional()
        .describe("The source's own score, comparable only inside that source's answer. Absent when it gave none"),
    source: z.string().describe('The plugin id whose answer named this neighbour first'),
});
export type SimilarityEdge = z.infer<typeof SimilarityEdge>;

export const SimilarityEdgeInput = z.strictObject({});
export type SimilarityEdgeInput = z.infer<typeof SimilarityEdgeInput>;

/**
 * Rate an artist, a record or a song. Ratings are absolute: a dislike anywhere above a track
 * excludes it, and nothing the station programmes may turn that off.
 * generated from [RateInput](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const RateInput = z.strictObject({
    rating: Rating,
});
export type RateInput = z.infer<typeof RateInput>;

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
 * generated from [Artist](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const Artist = z.strictObject({
    id: z.uuid(),
    name: z.string(),
    mbid: z.uuid().optional().describe('MusicBrainz artist id, absent until enrichment resolves one'),
    imageUrl: z.string().optional().describe("An API-relative path: the cached copy, or the station's proxy for an uncached one"),
    rating: Rating.default('neutral'),
    suspendedUntil: _ZodDatetime
        .optional()
        .describe(
            'Kept off the station until this moment: a scheduling decision with an end date, which leaves `rating` alone. Absent is not suspended, and a suspension that has lapsed is simply absent',
        ),
    albumCount: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('Unmerged albums credited to this artist'),
    trackCount: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('Unmerged tracks credited to this artist'),
});
export type Artist = z.infer<typeof Artist>;

export const ArtistInput = z.strictObject({
    name: z.string(),
    mbid: z.uuid().optional().describe('MusicBrainz artist id, absent until enrichment resolves one'),
    imageUrl: z.string().optional().describe("An API-relative path: the cached copy, or the station's proxy for an uncached one"),
    rating: Rating.default('neutral'),
});
export type ArtistInput = z.infer<typeof ArtistInput>;

/**
 * generated from [Album](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const Album = z.strictObject({
    id: z.uuid(),
    name: z.string(),
    artistId: z.uuid(),
    artistName: z.string().describe('Joined, so a list renders without a second request per row'),
    mbid: z.uuid().optional().describe('MusicBrainz release-group id, absent until enrichment resolves one'),
    year: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int()).optional(),
    imageUrl: z.string().optional().describe("An API-relative path: the cached copy, or the station's proxy for an uncached one"),
    rating: Rating.default('neutral'),
    suspendedUntil: _ZodDatetime
        .optional()
        .describe(
            'Kept off the station until this moment: a scheduling decision with an end date, which leaves `rating` alone. Absent is not suspended, and a suspension that has lapsed is simply absent',
        ),
    trackCount: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
});
export type Album = z.infer<typeof Album>;

export const AlbumInput = z.strictObject({
    name: z.string(),
    mbid: z.uuid().optional().describe('MusicBrainz release-group id, absent until enrichment resolves one'),
    year: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int()).optional(),
    imageUrl: z.string().optional().describe("An API-relative path: the cached copy, or the station's proxy for an uncached one"),
    rating: Rating.default('neutral'),
});
export type AlbumInput = z.infer<typeof AlbumInput>;

/**
 * generated from [Track](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const Track = z.strictObject({
    id: z.uuid(),
    title: z.string(),
    artistId: z.uuid(),
    artistName: z.string(),
    albumId: z.uuid().optional().describe('Absent on a single ingested outside any release: `tracks.album_id` is nullable'),
    albumName: z.string().optional(),
    albumImageUrl: z.string().optional().describe("The record's cover, as `Album.imageUrl` spells it. Nothing hangs art off a recording"),
    artists: z.string().describe('Display credit as written on the release ("X feat. Y"), not a join key'),
    genre: z.string().optional(),
    year: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int()).optional(),
    durationMs: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)).optional(),
    rating: Rating.default('neutral'),
    suspendedUntil: _ZodDatetime
        .optional()
        .describe(
            'Kept off the station until this moment: a scheduling decision with an end date, which leaves `rating` alone. Absent is not suspended, and a suspension that has lapsed is simply absent',
        ),
});
export type Track = z.infer<typeof Track>;

export const TrackInput = z.strictObject({
    title: z.string(),
    artists: z.string().describe('Display credit as written on the release ("X feat. Y"), not a join key'),
    genre: z.string().optional(),
    year: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int()).optional(),
    durationMs: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)).optional(),
    rating: Rating.default('neutral'),
});
export type TrackInput = z.infer<typeof TrackInput>;

/**
 * An opinion of an artist
 * generated from [RatedArtist](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const RatedArtist = z.strictObject({
    artist: z.string().min(1).max(1000),
    rating: Rating,
});
export type RatedArtist = z.infer<typeof RatedArtist>;

/**
 * An opinion of an album, named by its artist and its title
 * generated from [RatedAlbum](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const RatedAlbum = z.strictObject({
    artist: z.string().min(1).max(1000),
    album: z.string().min(1).max(1000),
    rating: Rating,
});
export type RatedAlbum = z.infer<typeof RatedAlbum>;

/**
 * An opinion of a song, named by its artist and its title. It holds for every copy of that song the library has under that artist
 * generated from [RatedTrack](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const RatedTrack = z.strictObject({
    artist: z.string().min(1).max(1000),
    title: z.string().min(1).max(1000),
    rating: Rating,
});
export type RatedTrack = z.infer<typeof RatedTrack>;

/**
 * What the measurement sidecar made of a record.
 *
 * `complete` is NOT `analyzedAt`, and the two are separate fields for a reason `0005_music.sql`
 * argues at length: a measurement of a truncated download is confident and wrong, so every reader in
 * the app filters on `complete` and a page that showed only a date would be reporting a record as
 * measured that nothing will use the measurement of.
 * generated from [TrackAnalysis](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const TrackAnalysis = z.strictObject({
    schemaVersion: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
    complete: z.preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean()),
    analyzer: z.string().max(200).optional().describe('The measuring thing itself, which is not the plugin adapting it'),
    analyzerPluginId: z.string().max(200).optional(),
    analyzedAt: _ZodDatetime.optional(),
    failedAt: _ZodDatetime.optional(),
    failureReason: z.string().max(2000).optional(),
    bpm: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().min(0))
        .optional()
        .describe(
            "The record's tempo in beats a minute, as measured from its audio. Absent where it has no pulse to report, or has not been measured for one yet",
        ),
    beatConfidence: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().min(0).max(1))
        .optional()
        .describe('How far to trust that tempo, from 0 to 1. Low on a record that changes tempo or feel'),
    brightnessHz: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().min(0))
        .optional()
        .describe(
            "Where the weight of the record's sound sits, in hertz: the median spectral centroid of its sounding audio. About 130 for a dark, bass-led record to 1,500 for a bright, cymbal-heavy one. Absent where it has not been measured yet",
        ),
    energyPercentile: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().min(0).max(100))
        .optional()
        .describe(
            'How energetic the record is against the rest of this library, 0 the calmest and 100 the most energetic: its loudness and its brightness, each ranked here and averaged. Absent for a record with no trustworthy measurement, or while too little of the library is measured to rank against',
        ),
    energyFrom: z
        .enum(['loudness', 'loudnessAndBrightness'])
        .optional()
        .describe(
            "Which measurements `energyPercentile` was ranked from. `loudness` until the record's brightness is measured and enough of the library has one to rank it against. Present whenever `energyPercentile` is",
        ),
    failureCode: MeasureFailure.optional().describe(
        'Which kind of failure it was, which decides when the walk tries again. Present whenever `failedAt` is',
    ),
});
export type TrackAnalysis = z.infer<typeof TrackAnalysis>;

export const TrackAnalysisInput = z.strictObject({});
export type TrackAnalysisInput = z.infer<typeof TrackAnalysisInput>;

/**
 * One timed line of a record's lyrics. Times are milliseconds from the start of the file.
 * generated from [LyricLineDetail](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const LyricLineDetail = z.strictObject({
    atMs: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)).describe('Where the line starts'),
    endMs: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .optional()
        .describe('Where the line ends, when the source published one. Absent rather than guessed'),
    text: z.string().describe('The words of the line. Empty for a gap the source marked between lines'),
    words: z
        .array(LyricWordDetail)
        .optional()
        .describe('The line cut where its source timed each word, in order, when the source times words. Joined, the pieces are text'),
});
export type LyricLineDetail = z.infer<typeof LyricLineDetail>;

export const LyricLineDetailInput = z.strictObject({});
export type LyricLineDetailInput = z.infer<typeof LyricLineDetailInput>;

/**
 * Pagination plus a name filter. Every list operation here takes it, so the console's search box
 * narrows server-side rather than filtering one page client-side and lying about the total.
 * generated from [CatalogQuery](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const CatalogQuery = Pagination.extend({
    search: z.string().min(1).max(200).optional(),
    sortBy: CatalogSort.optional(),
});
export type CatalogQuery = z.infer<typeof CatalogQuery>;

export const CatalogQueryInput = PaginationInput.extend({
    search: z.string().min(1).max(200).optional(),
    sortBy: CatalogSort.optional(),
});
export type CatalogQueryInput = z.infer<typeof CatalogQueryInput>;

/**
 * How much of the library is in each state, over the whole filtered set rather than this page.
 *
 * The aggregate is what an operator reads first — "13 of 581 measured" is the sentence that made
 * [analysis-queue-ordering](https://github.com/robert-dean/deadair/discussions/5) necessary, and it was a psql query then. `total` is the
 * same number as `meta.total` when nothing is filtered, and is repeated here so the counts can be
 * read as N of M without reaching into the pager.
 * generated from [TrackStateCounts](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const TrackStateCounts = z.strictObject({
    total: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
    cached: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
    measured: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
    enriched: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
    benched: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
    failing: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
    suspended: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('Kept off the station right now by a suspension on the record, its release or a credited artist'),
    lyrics: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('A lyrics source has the words of it. The words themselves are at `/catalog/tracks/{id}/lyrics`'),
    synced: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('A lyrics source has the timing of its lines, which says when the singing starts'),
    instrumental: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('A lyrics source says nobody sings on it'),
    moods: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('A model has judged what mood it is in'),
    analyzers: z
        .array(TrackAnalyzerCount)
        .describe('Which analysis plugins measured the records, or tried to, most first. What the `analyzer` filter is chosen from'),
    measureFailures: MeasureFailureCounts.describe('How many measurements failed, by kind'),
});
export type TrackStateCounts = z.infer<typeof TrackStateCounts>;

export const TrackStateCountsInput = z.strictObject({});
export type TrackStateCountsInput = z.infer<typeof TrackStateCountsInput>;

/**
 * `releaseDate` is a string and not `datetime` because it is a partial date: MusicBrainz answers
 * `1997`, `1997-06` or `1997-06-24` depending on what is actually known about the release, and the
 * SDK types it the same way. A `datetime` would reject the first two or invent a day and a time
 * for them, which is a precision the source never claimed.
 * generated from [TrackEnrichmentData](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const TrackEnrichmentData = z.strictObject({
    artist: z.string().max(2000).optional(),
    title: z.string().max(2000).optional(),
    album: z.string().max(2000).optional(),
    year: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int()).optional(),
    releaseDate: z.string().max(10).optional(),
    genres: z.array(z.string().max(2000)).optional(),
    moods: z.array(z.string().max(2000)).optional(),
    biography: z.string().max(20000).optional(),
    facts: z.array(z.string().max(2000)).optional().describe('Short lines, each independently speakable'),
    bpm: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number())
        .optional()
        .describe('Not an integer: a tempo a source measured rather than declared is fractional'),
    musicalKey: z.string().max(2000).optional(),
    label: z.string().max(2000).optional(),
    isrc: z.string().max(2000).optional(),
    artworkUrl: z
        .string()
        .max(2000)
        .optional()
        .describe(
            "The provider's picture as the station serves it: `art/<id>` once cached, else the station's proxy `art/source/<token>`. Never the URL the plugin supplied",
        ),
    externalIds: z.array(EnrichmentExternalId).optional(),
    links: z.array(EnrichmentLink).optional(),
    extra: z
        .record(z.string(), z.unknown())
        .optional()
        .describe(
            'What the plugin said that the SDK has no field for. Per provider only: the merged view drops it. Never holds a URL: any string with one is dropped when read, along with the key or array element that held it',
        ),
});
export type TrackEnrichmentData = z.infer<typeof TrackEnrichmentData>;

/**
 * generated from [ArtistEnrichmentData](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const ArtistEnrichmentData = z.strictObject({
    name: z.string().max(2000).optional(),
    biography: z.string().max(20000).optional(),
    imageUrl: z
        .string()
        .max(2000)
        .optional()
        .describe(
            "The provider's picture as the station serves it: `art/<id>` once cached, else the station's proxy `art/source/<token>`. Never the URL the plugin supplied",
        ),
    genres: z.array(z.string().max(2000)).optional(),
    facts: z.array(z.string().max(2000)).optional(),
    externalIds: z.array(EnrichmentExternalId).optional(),
    links: z.array(EnrichmentLink).optional(),
    extra: z.record(z.string(), z.unknown()).optional(),
});
export type ArtistEnrichmentData = z.infer<typeof ArtistEnrichmentData>;

/**
 * generated from [AlbumEnrichmentData](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const AlbumEnrichmentData = z.strictObject({
    name: z.string().max(2000).optional(),
    artist: z.string().max(2000).optional().describe("The record's own credit, which is not always the track's"),
    year: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int()).optional(),
    releaseDate: z.string().max(10).optional().describe('Partial, exactly as on TrackEnrichmentData'),
    label: z.string().max(2000).optional(),
    genres: z.array(z.string().max(2000)).optional(),
    facts: z.array(z.string().max(2000)).optional(),
    artworkUrl: z
        .string()
        .max(2000)
        .optional()
        .describe(
            "The provider's picture as the station serves it: `art/<id>` once cached, else the station's proxy `art/source/<token>`. Never the URL the plugin supplied",
        ),
    externalIds: z.array(EnrichmentExternalId).optional(),
    links: z.array(EnrichmentLink).optional(),
    extra: z.record(z.string(), z.unknown()).optional(),
});
export type AlbumEnrichmentData = z.infer<typeof AlbumEnrichmentData>;

/**
 * generated from [SimilarityGraph](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const SimilarityGraph = z.strictObject({
    nodes: z.array(SimilarityNode).describe('Every artist an edge names, once'),
    edges: z.array(SimilarityEdge),
    truncated: z.preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean()).describe('More edges matched than `limit` allowed'),
});
export type SimilarityGraph = z.infer<typeof SimilarityGraph>;

export const SimilarityGraphInput = z.strictObject({});
export type SimilarityGraphInput = z.infer<typeof SimilarityGraphInput>;

/**
 * One page of artists, with the totals the request was counted against
 * generated from [ArtistPage](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const ArtistPage = z.strictObject({
    meta: Pagination,
    data: z.array(Artist),
});
export type ArtistPage = z.infer<typeof ArtistPage>;

export const ArtistPageInput = z.strictObject({
    meta: PaginationInput,
    data: z.array(ArtistInput),
});
export type ArtistPageInput = z.infer<typeof ArtistPageInput>;

/**
 * One page of albums
 * generated from [AlbumPage](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const AlbumPage = z.strictObject({
    meta: Pagination,
    data: z.array(Album),
});
export type AlbumPage = z.infer<typeof AlbumPage>;

export const AlbumPageInput = z.strictObject({
    meta: PaginationInput,
    data: z.array(AlbumInput),
});
export type AlbumPageInput = z.infer<typeof AlbumPageInput>;

/**
 * A track as a LIST shows it: the record, plus three facts about what the station has of it.
 *
 * Three booleans and no more, deliberately. They are what a row can afford — one `exists` each, off
 * the query that was already running — and everything wider (which providers, how many bytes, why the
 * last fetch failed) is `TrackDetail`'s, one click away. A fourth would be the beginning of putting
 * the detail page in a table cell.
 * generated from [TrackRow](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const TrackRow = Track.extend({
    hasAudio: z.preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean()).describe('The bytes are on this machine'),
    measured: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .describe('Measured, COMPLETE, and at a schema version the station still trusts'),
    enriched: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .describe('At least one provider has answered about it'),
    suspended: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            "Kept off the station right now, by a suspension on the record, its release or an artist credited on it. `suspendedUntil` is only the record's own. Absent or false is not suspended",
        ),
});
export type TrackRow = z.infer<typeof TrackRow>;

export const TrackRowInput = TrackInput.extend({});
export type TrackRowInput = z.infer<typeof TrackRowInput>;

/**
 * What the operator has said about the records, as a file to keep or to take to another station. Each
 * opinion names its record by artist and title rather than by any id, because the receiving station
 * reads its own library and gives every record its own ids. `neutral` is never in one: it is no opinion
 * generated from [RatingsFile](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const RatingsFile = z.strictObject({
    format: z.literal('deadair.ratings').describe('Says the file is a ratings file'),
    version: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1))
        .describe("The version of the document's shape. This station reads version 1"),
    artists: z.array(RatedArtist).max(200000),
    albums: z.array(RatedAlbum).max(200000),
    tracks: z.array(RatedTrack).max(200000),
});
export type RatingsFile = z.infer<typeof RatingsFile>;

/**
 * Everything one record has accumulated, in one read.
 *
 * The enrichment is deliberately NOT here. It has its own operation already, answering
 * `TrackEnrichmentDetail` with every provider's payload and the station's own sourced claims, and
 * the console draws it through the same panel the list uses. One enrichment shape rather than two.
 * generated from [TrackDetail](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const TrackDetail = Track.extend({
    bindings: z.array(TrackBinding),
    analysis: TrackAnalysis.optional().describe('Absent for a record the walk has not reached'),
    plays: z.array(TrackPlay).describe('The most recent airings, newest first'),
    playCount: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('How many times in all, which the list above is only the head of'),
});
export type TrackDetail = z.infer<typeof TrackDetail>;

export const TrackDetailInput = TrackInput.extend({
    bindings: z.array(TrackBindingInput),
    analysis: TrackAnalysisInput.optional().describe('Absent for a record the walk has not reached'),
    plays: z.array(TrackPlayInput).describe('The most recent airings, newest first'),
});
export type TrackDetailInput = z.infer<typeof TrackDetailInput>;

/**
 * The station's answer for one record's lyrics: the words from the source it believes, or that nobody
 * sings on it, or nothing. Timings count from the start of the file, as the vocal markers' do, so a
 * player following along adds the record's cue-in to how long it has been on air.
 * generated from [TrackLyrics](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const TrackLyrics = z.strictObject({
    trackId: z.uuid(),
    kind: z.enum(['words', 'instrumental', 'none']).describe('The words are here; a source says nobody sings on it; or no source has an answer yet'),
    provider: z.string().optional().describe('The plugin whose answer this is, when kind is words or instrumental'),
    plain: z.string().optional().describe('The words without timings, when that source has them'),
    synced: z.array(LyricLineDetail).optional().describe('The timed lines, when that source has them. Preferred over plain when choosing a source'),
    language: z.string().optional().describe('A BCP 47 tag, when the source stated one'),
});
export type TrackLyrics = z.infer<typeof TrackLyrics>;

export const TrackLyricsInput = z.strictObject({});
export type TrackLyricsInput = z.infer<typeof TrackLyricsInput>;

/**
 * One lyrics source's answer for one record. A source that was asked and had nothing is not listed.
 * generated from [TrackLyricsSource](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const TrackLyricsSource = z.strictObject({
    provider: z.string().describe('The plugin that answered'),
    providerRef: z.string().optional().describe("The source's own id for what it matched"),
    plain: z.string().optional(),
    synced: z.array(LyricLineDetail).optional(),
    language: z.string().optional(),
    instrumental: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .describe('The source says nobody sings on this record, so it holds no words'),
    fetchedAt: _ZodDatetime,
});
export type TrackLyricsSource = z.infer<typeof TrackLyricsSource>;

export const TrackLyricsSourceInput = z.strictObject({});
export type TrackLyricsSourceInput = z.infer<typeof TrackLyricsSourceInput>;

/**
 * A track list, narrowed by what the station has of each record as well as by name.
 *
 * Its own contract rather than a field on `CatalogQuery`, because that one is shared with the artist
 * and album lists where none of these states means anything.
 * generated from [TrackQuery](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const TrackQuery = CatalogQuery.extend({
    state: TrackState.optional(),
    sortBy: TrackSort.optional(),
    analyzer: z
        .string()
        .min(1)
        .max(200)
        .optional()
        .describe("Only records this analysis plugin measured, or tried to and failed. The selector for measuring a detector's records again"),
    measureFailure: MeasureFailure.optional().describe('Only records whose measurement failed this way'),
});
export type TrackQuery = z.infer<typeof TrackQuery>;

export const TrackQueryInput = CatalogQueryInput.extend({
    state: TrackState.optional(),
    sortBy: TrackSort.optional(),
    analyzer: z
        .string()
        .min(1)
        .max(200)
        .optional()
        .describe("Only records this analysis plugin measured, or tried to and failed. The selector for measuring a detector's records again"),
    measureFailure: MeasureFailure.optional().describe('Only records whose measurement failed this way'),
});
export type TrackQueryInput = z.infer<typeof TrackQueryInput>;

/**
 * One provider's stored answer. `found: false` is a recorded miss, which is a fact rather than a
 * failure: the provider was asked, had nothing, and is not asked again until `expiresAt`. A provider
 * that could not be asked at all is `failed` instead, and the two never both hold.
 * generated from [TrackEnrichmentSource](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const TrackEnrichmentSource = z.strictObject({
    provider: z.string().min(1).max(200),
    providerRef: z.string().max(200).optional().describe('The id it was fetched under. Provenance, not identity'),
    fetchedAt: _ZodDatetime,
    expiresAt: _ZodDatetime.optional(),
    stale: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .describe('Past its TTL, so the next pass will ask again'),
    found: z.preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean()),
    failed: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .describe('The last attempt errored, so `expiresAt` is a backoff rather than a TTL'),
    data: TrackEnrichmentData,
});
export type TrackEnrichmentSource = z.infer<typeof TrackEnrichmentSource>;

export const TrackEnrichmentSourceInput = z.strictObject({
    data: TrackEnrichmentData,
});
export type TrackEnrichmentSourceInput = z.infer<typeof TrackEnrichmentSourceInput>;

/**
 * generated from [ArtistEnrichmentSource](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const ArtistEnrichmentSource = z.strictObject({
    provider: z.string().min(1).max(200),
    providerRef: z.string().max(200).optional(),
    fetchedAt: _ZodDatetime,
    expiresAt: _ZodDatetime.optional(),
    stale: z.preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean()),
    found: z.preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean()),
    failed: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .describe('The last attempt errored, so `expiresAt` is a backoff rather than a TTL'),
    data: ArtistEnrichmentData,
});
export type ArtistEnrichmentSource = z.infer<typeof ArtistEnrichmentSource>;

export const ArtistEnrichmentSourceInput = z.strictObject({
    data: ArtistEnrichmentData,
});
export type ArtistEnrichmentSourceInput = z.infer<typeof ArtistEnrichmentSourceInput>;

/**
 * generated from [AlbumEnrichmentSource](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const AlbumEnrichmentSource = z.strictObject({
    provider: z.string().min(1).max(200),
    providerRef: z.string().max(200).optional(),
    fetchedAt: _ZodDatetime,
    expiresAt: _ZodDatetime.optional(),
    stale: z.preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean()),
    found: z.preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean()),
    failed: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .describe('The last attempt errored, so `expiresAt` is a backoff rather than a TTL'),
    data: AlbumEnrichmentData,
});
export type AlbumEnrichmentSource = z.infer<typeof AlbumEnrichmentSource>;

export const AlbumEnrichmentSourceInput = z.strictObject({
    data: AlbumEnrichmentData,
});
export type AlbumEnrichmentSourceInput = z.infer<typeof AlbumEnrichmentSourceInput>;

/**
 * One page of tracks, with what the station has of each and of the whole set
 * generated from [TrackPage](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const TrackPage = z.strictObject({
    meta: Pagination,
    data: z.array(TrackRow),
    states: TrackStateCounts,
});
export type TrackPage = z.infer<typeof TrackPage>;

export const TrackPageInput = z.strictObject({
    meta: PaginationInput,
    data: z.array(TrackRowInput),
    states: TrackStateCountsInput,
});
export type TrackPageInput = z.infer<typeof TrackPageInput>;

/**
 * Every lyrics source's answer for one record, in the order the station believes them.
 * generated from [TrackLyricsSources](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const TrackLyricsSources = z.strictObject({
    trackId: z.uuid(),
    sources: z.array(TrackLyricsSource),
});
export type TrackLyricsSources = z.infer<typeof TrackLyricsSources>;

export const TrackLyricsSourcesInput = z.strictObject({});
export type TrackLyricsSourcesInput = z.infer<typeof TrackLyricsSourcesInput>;

/**
 * Every provider's answer, plus the same merge the promotion step used, so the console and the
 * canonical columns cannot tell different stories. `sources` is empty on a row the walk has not
 * reached yet.
 *
 * `claims` sits beside them rather than inside `merged`, because a claim is the host's own and not
 * any provider's. The articles they were read out of are deliberately NOT here: raw source prose is
 * stored and never sent.
 * generated from [TrackEnrichmentDetail](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const TrackEnrichmentDetail = z.strictObject({
    trackId: z.uuid(),
    merged: TrackEnrichmentData,
    sources: z.array(TrackEnrichmentSource),
    claims: z.array(FactClaim),
});
export type TrackEnrichmentDetail = z.infer<typeof TrackEnrichmentDetail>;

export const TrackEnrichmentDetailInput = z.strictObject({
    merged: TrackEnrichmentData,
    sources: z.array(TrackEnrichmentSourceInput),
    claims: z.array(FactClaimInput),
});
export type TrackEnrichmentDetailInput = z.infer<typeof TrackEnrichmentDetailInput>;

/**
 * generated from [ArtistEnrichmentDetail](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const ArtistEnrichmentDetail = z.strictObject({
    artistId: z.uuid(),
    merged: ArtistEnrichmentData,
    sources: z.array(ArtistEnrichmentSource),
    claims: z.array(FactClaim),
});
export type ArtistEnrichmentDetail = z.infer<typeof ArtistEnrichmentDetail>;

export const ArtistEnrichmentDetailInput = z.strictObject({
    merged: ArtistEnrichmentData,
    sources: z.array(ArtistEnrichmentSourceInput),
    claims: z.array(FactClaimInput),
});
export type ArtistEnrichmentDetailInput = z.infer<typeof ArtistEnrichmentDetailInput>;

/**
 * generated from [AlbumEnrichmentDetail](../../../../data/contracts/catalog/catalog.types.ck)
 */
export const AlbumEnrichmentDetail = z.strictObject({
    albumId: z.uuid(),
    merged: AlbumEnrichmentData,
    sources: z.array(AlbumEnrichmentSource),
    claims: z.array(FactClaim),
});
export type AlbumEnrichmentDetail = z.infer<typeof AlbumEnrichmentDetail>;

export const AlbumEnrichmentDetailInput = z.strictObject({
    merged: AlbumEnrichmentData,
    sources: z.array(AlbumEnrichmentSourceInput),
    claims: z.array(FactClaimInput),
});
export type AlbumEnrichmentDetailInput = z.infer<typeof AlbumEnrichmentDetailInput>;
