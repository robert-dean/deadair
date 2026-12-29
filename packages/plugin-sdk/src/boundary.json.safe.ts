/**
 * Compile-time enforcement of the JSON-safe rule, over the payloads it applies
 * to.
 *
 * ## Which payloads, and why
 *
 * This rule used to cover everything a plugin touched, on the strength of a deferred move behind a
 * subprocess: JSON was going to be the wire format, so nothing could carry a `Date`, a `Uint8Array`
 * or a live object. That move is closed (`packages/plugin-sdk/CLAUDE.md` § "Trust and egress"), and
 * with it the reason to apply the rule to `host.fetch`'s arguments and return value, which nothing
 * serializes.
 *
 * What is registered here is what has an INDEPENDENT reason to survive
 * `JSON.parse(JSON.stringify(x))`: it is stored in Postgres, or sent to the
 * console over HTTP, or both. A `Date` in `TrackEnrichment` is a bug whether or
 * not plugins ever move anywhere, which is why that half of the rule outlived
 * the argument that introduced it.
 *
 * ## Why compile time
 *
 * The runtime conformance suite in `tests/` round-trips hand-written fixtures,
 * which catches a value that violates the rule despite a type that permits it
 * (a class instance where the type says `object`). What it cannot catch is a
 * newly added field: nothing populates it, so nothing round-trips it, and CI
 * stays green while a `Date` crosses the boundary.
 *
 * TypeScript types are erased, so no runtime walk can ever be exhaustive over
 * a type. That check has to happen at compile time, which is what this file
 * is. {@link AssertAllBoundaryPayloadsAreJsonSafe} fails `tsc` the moment any
 * field of any registered payload stops being JSON-safe, without anyone
 * writing a fixture for it.
 *
 * This lives in `src/` rather than `tests/` on purpose: per the repo
 * convention the build tsconfig includes only `./src/**\/*`, so an assertion
 * in `tests/` would never run during `tsc --noEmit`. Everything here is types
 * plus three name arrays, so the runtime cost is the arrays alone.
 */

import type { AlmanacDay, AlmanacEntry, AlmanacQuery, AlmanacSubject } from './capabilities/almanac.js';
import type {
    AnalysisRef,
    TrackAnalysis,
    TrackBeats,
    TrackCuePoints,
    TrackLoudness,
    TrackTaggedLoudness,
    TrackLoudnessCurve,
    TrackTimbre,
} from './capabilities/analysis.js';
import type { AudioBed, AudioJoin, AudioOverlay } from './capabilities/mixer.js';
import type { AudioTranscode } from './capabilities/transcode.js';
import type { ChartDescriptor, ChartEntry, ChartQuery } from './capabilities/charts.js';
import type {
    NarrationPart,
    NarrationPiece,
    NarrationPiecesQuery,
    NarrationSeries,
    NarrationText,
    NarrationTextQuery,
} from './capabilities/narration.js';
import type { NewsFeedDescriptor, NewsItem, NewsQuery } from './capabilities/news.js';
import type {
    PodcastAudio,
    PodcastDirectoryEntry,
    PodcastDirectoryQuery,
    PodcastEpisode,
    PodcastEpisodesQuery,
    PodcastShow,
} from './capabilities/podcast.js';
import type {
    InboundMessage,
    MessagingAction,
    MessagingAnnounceTarget,
    MessagingButton,
    MessagingCommand,
    MessagingReceiveQuery,
    MessagingReceiveResult,
    MessagingSendResult,
    MessagingSender,
    OutboundMessage,
} from './capabilities/messaging.js';
import type { Concert, ConcertQuery, FestivalListing, FestivalQuery } from './capabilities/concerts.js';
import type { LyricLine, LyricWord, TrackLyrics } from './capabilities/lyrics.js';
import type { OutputDevice, OutputMetadata, OutputMetadataRequest, OutputPlayRequest, OutputStatus } from './capabilities/output.js';
import type { ScrobblePlay, ScrobbleRejection, ScrobbleResult } from './capabilities/scrobble.js';
import type { SearchQuery, SearchResult } from './capabilities/search.js';
import type { ArtistTrack, SimilarArtist, TagQuery } from './capabilities/similarity.js';
import type { WeatherConditions, WeatherDay, WeatherHour, WeatherQuery, WeatherReading } from './capabilities/weather.js';
import type {
    AlbumEnrichment,
    AlbumRef,
    ArtistEnrichment,
    ArtistRef,
    EnrichmentUnanswered,
    ExternalId,
    ExternalLink,
    SourceDocument,
    TopicEnrichment,
    TopicRef,
    TrackEnrichment,
    TrackRef,
} from './capabilities/enrichment.js';
import type {
    GetPlaylistTracksOptions,
    ListPlaylistsOptions,
    PlaybackReport,
    PlaybackState,
    ProviderArtist,
    GetTopArtistsOptions,
    ProviderPlay,
    GetRecentPlaysOptions,
    ProviderPage,
    ProviderPlaylist,
    ProviderStream,
    ProviderTrack,
    SearchTracksOptions,
} from './capabilities/music.provider.js';
import type { LlmMessage, LlmModelInfo, LlmRequest, LlmResult, LlmToolCall, LlmToolDeclaration, LlmUsage } from './capabilities/llm.js';
import type {
    SpeechBlendPart,
    SpeechEngineVoice,
    SpeechLimits,
    SpeechRequest,
    SpeechVoice,
    SpeechVoiceMade,
    SpeechVoiceMaking,
} from './capabilities/speech.js';
import type { ConfigField, ConfigFieldColumn, ConfigFieldOption, ConfigFieldPreset } from './plugin.config.fields.js';
import type {
    DiscoveredService,
    DiscoveryOptions,
    DiscoveryQuery,
    PlayerFetchRequest,
    PlaylistTracksRequest,
    PluginSocketOptions,
    PluginTlsOptions,
    TrackFetchRequest,
    TrackFetchSession,
} from './plugin.host.js';
import type { PluginConnectionResult } from './plugin.lifecycle.js';
import type { PluginManifest } from './plugin.manifest.js';
import type { NetworkPermissionFromConfig, NetworkPermissionHost, PluginGrantRequest, PluginPermissions } from './plugin.permissions.js';

/**
 * `T` with every part that cannot survive `JSON.parse(JSON.stringify(x))`
 * replaced by `never`, so `T extends JsonSafe<T>` holds only for a genuinely
 * JSON-safe `T`.
 *
 * Deliberately narrower than structured-clone-safe. `Date`, `Map`, `Set` and
 * typed arrays all survive `structuredClone` and are still rejected here,
 * because what these payloads actually have to survive is Postgres and HTTP,
 * and both of those are JSON. A `Date` that round-trips through
 * `structuredClone` still comes back out of a `jsonb` column as a string.
 *
 * `any` and `unknown` pass through unchecked: there is nothing to inspect at
 * compile time, which is exactly the case the runtime fixture round-trip
 * covers.
 */
export type JsonSafe<T> = 0 extends 1 & T
    ? T // `any`
    : unknown extends T
      ? T // `unknown`
      : T extends string | number | boolean | null | undefined
        ? T
        : T extends (...args: never[]) => unknown
          ? never
          : T extends Date | RegExp | Map<unknown, unknown> | Set<unknown> | WeakMap<object, unknown> | WeakSet<object> | Promise<unknown>
            ? never
            : T extends ArrayBuffer | SharedArrayBuffer | ArrayBufferView
              ? never
              : T extends bigint | symbol
                ? never
                : T extends readonly (infer TElement)[]
                  ? readonly JsonSafe<TElement>[]
                  : T extends object
                    ? { [K in keyof T]: JsonSafe<T[K]> }
                    : never;

/**
 * `true` when `T` survives the boundary, `false` when any part of it does not.
 *
 * The tuple wrappers stop the conditional from distributing over a union, so a
 * field typed `string | Date` fails as a whole rather than partially matching.
 *
 * Written as a conditional rather than the more obvious
 * `T extends JsonSafe<T>` constraint, because TypeScript rejects that form as
 * a circular constraint (TS2313).
 */
type IsJsonSafe<T> = [T] extends [JsonSafe<T>] ? true : false;

/**
 * Compiles only when every value in `T` is `true`. When one is not, the error
 * lands on that property, so the diagnostic names the offending boundary type.
 */
type AssertAllTrue<T extends Record<string, true>> = T;

/**
 * Every payload that is stored or sent, asserted in one place.
 *
 * ADDING A BOUNDARY TYPE? Add it here and to {@link JSON_SAFE_PAYLOAD_TYPES}.
 * `tests/boundary.registry.test.ts` fails if an exported interface in a
 * boundary source file is in none of the three registries, so this cannot be
 * skipped by accident.
 *
 * `PluginManifest` is asserted without `configSchema`, which is a zod schema:
 * a class instance, deliberately never serialized, and stripped by the host
 * before a manifest is sent anywhere.
 */
export type AssertAllBoundaryPayloadsAreJsonSafe = AssertAllTrue<{
    PluginConnectionResult: IsJsonSafe<PluginConnectionResult>;
    PluginPermissions: IsJsonSafe<PluginPermissions>;
    NetworkPermissionHost: IsJsonSafe<NetworkPermissionHost>;
    NetworkPermissionFromConfig: IsJsonSafe<NetworkPermissionFromConfig>;
    PluginGrantRequest: IsJsonSafe<PluginGrantRequest>;
    ConfigField: IsJsonSafe<ConfigField>;
    ConfigFieldOption: IsJsonSafe<ConfigFieldOption>;
    ConfigFieldColumn: IsJsonSafe<ConfigFieldColumn>;
    ConfigFieldPreset: IsJsonSafe<ConfigFieldPreset>;
    PluginManifestWithoutConfigSchema: IsJsonSafe<Omit<PluginManifest, 'configSchema'>>;
    ProviderTrack: IsJsonSafe<ProviderTrack>;
    ProviderPlaylist: IsJsonSafe<ProviderPlaylist>;
    ProviderPage: IsJsonSafe<ProviderPage<ProviderTrack | ProviderPlaylist>>;
    ProviderArtist: IsJsonSafe<ProviderArtist>;
    GetTopArtistsOptions: IsJsonSafe<GetTopArtistsOptions>;
    ProviderPlay: IsJsonSafe<ProviderPlay>;
    GetRecentPlaysOptions: IsJsonSafe<GetRecentPlaysOptions>;
    ProviderStream: IsJsonSafe<ProviderStream>;
    TrackFetchSession: IsJsonSafe<TrackFetchSession>;
    TrackFetchRequest: IsJsonSafe<TrackFetchRequest>;
    PlayerFetchRequest: IsJsonSafe<PlayerFetchRequest>;
    PlaylistTracksRequest: IsJsonSafe<PlaylistTracksRequest>;
    PluginSocketOptions: IsJsonSafe<PluginSocketOptions>;
    PluginTlsOptions: IsJsonSafe<PluginTlsOptions>;
    // A type alias rather than an interface, so it is checked here and not listed below.
    DiscoveryQuery: IsJsonSafe<DiscoveryQuery>;
    DiscoveryOptions: IsJsonSafe<DiscoveryOptions>;
    DiscoveredService: IsJsonSafe<DiscoveredService>;
    SearchTracksOptions: IsJsonSafe<SearchTracksOptions>;
    ListPlaylistsOptions: IsJsonSafe<ListPlaylistsOptions>;
    GetPlaylistTracksOptions: IsJsonSafe<GetPlaylistTracksOptions>;
    PlaybackReport: IsJsonSafe<PlaybackReport>;
    PlaybackState: IsJsonSafe<PlaybackState>;
    TrackRef: IsJsonSafe<TrackRef>;
    ArtistRef: IsJsonSafe<ArtistRef>;
    AlbumRef: IsJsonSafe<AlbumRef>;
    ExternalId: IsJsonSafe<ExternalId>;
    ExternalLink: IsJsonSafe<ExternalLink>;
    SourceDocument: IsJsonSafe<SourceDocument>;
    TrackEnrichment: IsJsonSafe<TrackEnrichment>;
    EnrichmentUnanswered: IsJsonSafe<EnrichmentUnanswered>;
    ArtistEnrichment: IsJsonSafe<ArtistEnrichment>;
    AlbumEnrichment: IsJsonSafe<AlbumEnrichment>;
    TopicRef: IsJsonSafe<TopicRef>;
    TopicEnrichment: IsJsonSafe<TopicEnrichment>;
    SpeechRequest: IsJsonSafe<SpeechRequest>;
    SpeechVoice: IsJsonSafe<SpeechVoice>;
    LlmMessage: IsJsonSafe<LlmMessage>;
    LlmToolDeclaration: IsJsonSafe<LlmToolDeclaration>;
    LlmToolCall: IsJsonSafe<LlmToolCall>;
    LlmUsage: IsJsonSafe<LlmUsage>;
    LlmRequest: IsJsonSafe<LlmRequest>;
    LlmResult: IsJsonSafe<LlmResult>;
    LlmModelInfo: IsJsonSafe<LlmModelInfo>;
    AnalysisRef: IsJsonSafe<AnalysisRef>;
    AudioJoin: IsJsonSafe<AudioJoin>;
    AudioOverlay: IsJsonSafe<AudioOverlay>;
    AudioBed: IsJsonSafe<AudioBed>;
    AudioTranscode: IsJsonSafe<AudioTranscode>;
    TrackCuePoints: IsJsonSafe<TrackCuePoints>;
    TrackLoudness: IsJsonSafe<TrackLoudness>;
    TrackTaggedLoudness: IsJsonSafe<TrackTaggedLoudness>;
    TrackBeats: IsJsonSafe<TrackBeats>;
    TrackTimbre: IsJsonSafe<TrackTimbre>;
    TrackLoudnessCurve: IsJsonSafe<TrackLoudnessCurve>;
    TrackAnalysis: IsJsonSafe<TrackAnalysis>;
    ChartDescriptor: IsJsonSafe<ChartDescriptor>;
    ChartQuery: IsJsonSafe<ChartQuery>;
    ChartEntry: IsJsonSafe<ChartEntry>;
    NewsFeedDescriptor: IsJsonSafe<NewsFeedDescriptor>;
    NewsQuery: IsJsonSafe<NewsQuery>;
    NewsItem: IsJsonSafe<NewsItem>;
    NarrationSeries: IsJsonSafe<NarrationSeries>;
    NarrationPiece: IsJsonSafe<NarrationPiece>;
    NarrationPart: IsJsonSafe<NarrationPart>;
    NarrationText: IsJsonSafe<NarrationText>;
    NarrationPiecesQuery: IsJsonSafe<NarrationPiecesQuery>;
    NarrationTextQuery: IsJsonSafe<NarrationTextQuery>;
    PodcastShow: IsJsonSafe<PodcastShow>;
    PodcastAudio: IsJsonSafe<PodcastAudio>;
    PodcastEpisode: IsJsonSafe<PodcastEpisode>;
    PodcastEpisodesQuery: IsJsonSafe<PodcastEpisodesQuery>;
    PodcastDirectoryQuery: IsJsonSafe<PodcastDirectoryQuery>;
    PodcastDirectoryEntry: IsJsonSafe<PodcastDirectoryEntry>;
    SimilarArtist: IsJsonSafe<SimilarArtist>;
    ArtistTrack: IsJsonSafe<ArtistTrack>;
    TagQuery: IsJsonSafe<TagQuery>;
    SearchQuery: IsJsonSafe<SearchQuery>;
    SearchResult: IsJsonSafe<SearchResult>;
    WeatherQuery: IsJsonSafe<WeatherQuery>;
    WeatherConditions: IsJsonSafe<WeatherConditions>;
    WeatherDay: IsJsonSafe<WeatherDay>;
    WeatherHour: IsJsonSafe<WeatherHour>;
    WeatherReading: IsJsonSafe<WeatherReading>;
    ConcertQuery: IsJsonSafe<ConcertQuery>;
    Concert: IsJsonSafe<Concert>;
    FestivalQuery: IsJsonSafe<FestivalQuery>;
    FestivalListing: IsJsonSafe<FestivalListing>;
    AlmanacQuery: IsJsonSafe<AlmanacQuery>;
    AlmanacSubject: IsJsonSafe<AlmanacSubject>;
    AlmanacEntry: IsJsonSafe<AlmanacEntry>;
    AlmanacDay: IsJsonSafe<AlmanacDay>;
    ScrobblePlay: IsJsonSafe<ScrobblePlay>;
    ScrobbleRejection: IsJsonSafe<ScrobbleRejection>;
    ScrobbleResult: IsJsonSafe<ScrobbleResult>;
    MessagingSender: IsJsonSafe<MessagingSender>;
    MessagingAction: IsJsonSafe<MessagingAction>;
    MessagingButton: IsJsonSafe<MessagingButton>;
    InboundMessage: IsJsonSafe<InboundMessage>;
    MessagingReceiveQuery: IsJsonSafe<MessagingReceiveQuery>;
    MessagingReceiveResult: IsJsonSafe<MessagingReceiveResult>;
    OutboundMessage: IsJsonSafe<OutboundMessage>;
    MessagingSendResult: IsJsonSafe<MessagingSendResult>;
    MessagingAnnounceTarget: IsJsonSafe<MessagingAnnounceTarget>;
    MessagingCommand: IsJsonSafe<MessagingCommand>;
    OutputDevice: IsJsonSafe<OutputDevice>;
    OutputMetadata: IsJsonSafe<OutputMetadata>;
    OutputPlayRequest: IsJsonSafe<OutputPlayRequest>;
    OutputMetadataRequest: IsJsonSafe<OutputMetadataRequest>;
    OutputStatus: IsJsonSafe<OutputStatus>;
    LyricLine: IsJsonSafe<LyricLine>;
    LyricWord: IsJsonSafe<LyricWord>;
    TrackLyrics: IsJsonSafe<TrackLyrics>;
    SpeechLimits: IsJsonSafe<SpeechLimits>;
    SpeechEngineVoice: IsJsonSafe<SpeechEngineVoice>;
    SpeechBlendPart: IsJsonSafe<SpeechBlendPart>;
    SpeechVoiceMaking: IsJsonSafe<SpeechVoiceMaking>;
    SpeechVoiceMade: IsJsonSafe<SpeechVoiceMade>;
}>;

/**
 * Names of the interfaces asserted above. Kept as a runtime array so the
 * registry-coverage test can compare it against what is actually exported
 * from the boundary source files.
 */
export const JSON_SAFE_PAYLOAD_TYPES = [
    'PluginConnectionResult',
    'PluginPermissions',
    'NetworkPermissionHost',
    'NetworkPermissionFromConfig',
    'PluginGrantRequest',
    'ConfigField',
    'ConfigFieldOption',
    'ConfigFieldColumn',
    'ConfigFieldPreset',
    'PluginManifest',
    'ProviderTrack',
    'ProviderPlaylist',
    'ProviderPage',
    'ProviderArtist',
    'GetTopArtistsOptions',
    'ProviderPlay',
    'GetRecentPlaysOptions',
    'ProviderStream',
    'TrackFetchSession',
    'TrackFetchRequest',
    'PlayerFetchRequest',
    'PlaylistTracksRequest',
    'PluginSocketOptions',
    'PluginTlsOptions',
    'DiscoveryOptions',
    'DiscoveredService',
    'SearchTracksOptions',
    'ListPlaylistsOptions',
    'GetPlaylistTracksOptions',
    'PlaybackReport',
    'PlaybackState',
    'TrackRef',
    'ArtistRef',
    'AlbumRef',
    'ExternalId',
    'ExternalLink',
    'SourceDocument',
    'TrackEnrichment',
    'EnrichmentUnanswered',
    'ArtistEnrichment',
    'AlbumEnrichment',
    'TopicRef',
    'TopicEnrichment',
    'SpeechRequest',
    'SpeechVoice',
    'LlmMessage',
    'LlmToolDeclaration',
    'LlmToolCall',
    'LlmUsage',
    'LlmRequest',
    'LlmResult',
    'LlmModelInfo',
    'AnalysisRef',
    'AudioJoin',
    'AudioOverlay',
    'AudioBed',
    'AudioTranscode',
    'TrackCuePoints',
    'TrackLoudness',
    'TrackTaggedLoudness',
    'TrackBeats',
    'TrackTimbre',
    'TrackLoudnessCurve',
    'TrackAnalysis',
    'ChartDescriptor',
    'ChartQuery',
    'ChartEntry',
    'NewsFeedDescriptor',
    'NewsQuery',
    'NewsItem',
    'NarrationSeries',
    'NarrationPiece',
    'NarrationPart',
    'NarrationText',
    'NarrationPiecesQuery',
    'NarrationTextQuery',
    'PodcastShow',
    'PodcastAudio',
    'PodcastEpisode',
    'PodcastEpisodesQuery',
    'PodcastDirectoryQuery',
    'PodcastDirectoryEntry',
    'SimilarArtist',
    'ArtistTrack',
    'TagQuery',
    'SearchQuery',
    'SearchResult',
    'WeatherQuery',
    'WeatherConditions',
    'WeatherDay',
    'WeatherHour',
    'WeatherReading',
    'ConcertQuery',
    'Concert',
    'FestivalQuery',
    'FestivalListing',
    'AlmanacQuery',
    'AlmanacSubject',
    'AlmanacEntry',
    'AlmanacDay',
    'ScrobblePlay',
    'ScrobbleRejection',
    'ScrobbleResult',
    'MessagingSender',
    'MessagingAction',
    'MessagingButton',
    'InboundMessage',
    'MessagingReceiveQuery',
    'MessagingReceiveResult',
    'OutboundMessage',
    'MessagingSendResult',
    'MessagingAnnounceTarget',
    'MessagingCommand',
    'OutputDevice',
    'OutputMetadata',
    'OutputPlayRequest',
    'OutputMetadataRequest',
    'OutputStatus',
    'LyricLine',
    'LyricWord',
    'TrackLyrics',
    'SpeechLimits',
    'SpeechEngineVoice',
    'SpeechBlendPart',
    'SpeechVoiceMaking',
    'SpeechVoiceMade',
] as const;

/**
 * Boundary interfaces that are deliberately NOT payloads: they describe
 * methods, so they carry functions by definition and can never be JSON-safe.
 *
 * The arguments and return values of those methods are payloads, and those
 * are what {@link JSON_SAFE_PAYLOAD_TYPES} covers. Listing the method-bearing
 * interfaces explicitly is what makes "is this a payload or a contract?" a
 * conscious decision for anyone adding one, rather than a silent omission.
 */
export const BOUNDARY_METHOD_TYPES = [
    'PluginLogger',
    'PluginStorage',
    'PluginSecrets',
    'PluginConfigAccess',
    'PluginOAuth',
    'PluginEvents',
    'PluginAir',
    'PluginTrackFetcher',
    'PluginSocket',
    'PluginTlsSocket',
    'PluginHost',
    'PluginLifecycle',
    'MusicProviderCatalog',
    'MusicProviderStream',
    'MusicProviderSteer',
    'MusicProviderOAuth',
    'MusicProviderProfile',
    'MusicProvider',
    'EnrichmentProvider',
    'SpeechPluginInstance',
    'LlmPluginInstance',
    'AnalysisProvider',
    'MixerProvider',
    'TranscodeProvider',
    'ChartsProvider',
    'NewsProvider',
    'NarrationProvider',
    'PodcastProvider',
    'SimilarityProvider',
    'SearchProvider',
    'WeatherProvider',
    'AlmanacProvider',
    'ScrobbleProvider',
    'MessagingProvider',
    'OutputProvider',
    'LyricsProvider',
    'ConcertsProvider',
] as const;

/**
 * Boundary interfaces that deliberately carry a LIVE object, and so are neither
 * payloads nor method contracts.
 *
 * The host and the plugin share a realm, permanently (see `packages/plugin-sdk/CLAUDE.md` § "Trust
 * and egress"), so handing over a real `AbortSignal` or a real stream is the correct design rather
 * than a shortcut around the rule. They are listed rather than simply left out, because the
 * registry-coverage test treats an unclassified boundary interface as an omission, and "this one
 * holds a live object on purpose" is a decision somebody should have to make in writing.
 */
export const BOUNDARY_LIVE_OBJECT_TYPES = [
    // `signal`: the invocation's own `AbortSignal`, watched by `host.fetch` and
    // passed on by the plugin to anything else that takes one.
    'HostFetchInit',
    // `audio`: the engine's response body, usually forwarded straight through,
    // so the bytes are never held whole on either side of the call.
    'SpeechHandle',
    // `bytes`: an uploaded file, handed over whole because the engine takes it in one request and the
    // host has already bounded it. Never stored and never sent as JSON: it goes to the engine as a
    // multipart part.
    'SpeechVoiceClip',
    // `clip`: the same file, inside the draft that carries it.
    'SpeechVoiceDraft',
    // `audio`: the same thing one capability over, on the `mixer` side. A joined production is the
    // longest single piece of audio the station ever makes, so holding it whole
    // is the one thing this must not do.
    'JoinedAudio',
    // `audio`: and once more on the `transcode` side, for the copy made to be shared. Small, but
    // the same shape for the same reason, so the host has one way to take audio from a plugin.
    'TranscodedAudio',
    // `text`: the words as the model produces them, and `result`: a promise that
    // settles when it stops. The stream is what lets the host hold its single
    // model slot until the generation really ends rather than until the call
    // returns. `LlmResult` is the payload half, and it is JSON-safe.
    'LlmHandle',
] as const;
