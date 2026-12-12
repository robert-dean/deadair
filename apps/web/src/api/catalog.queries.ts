import { keepPreviousData, queryOptions, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type {
    Album,
    Artist,
    CatalogSort,
    MeasureFailure,
    Rating,
    Track,
    TrackSort,
    TrackState,
    VocalMarkersDetail,
    VocalMarkersInput,
} from '@deadair/sdk';

import { sdk } from './client';
import { queryKeys } from './query.keys';
import { DEFAULT_PAGE_SIZE, MEASURE_FAILURES, TRACK_STATES } from '../components/catalog/catalog.page.params';

/**
 * How long a catalog read stays fresh.
 *
 * Much longer than the playlists' ten seconds, because this is a different kind of data. A
 * playlist page is a live fan-out to whatever plugins are enabled and can drift the moment one of
 * them changes. The catalog is the station's own rows, and they only move when an ingest job runs.
 */
const CATALOG_STALE_TIME = 60_000;

/**
 * How long one record's accumulated state stays fresh.
 *
 * Shorter than the catalog's own minute, because the facts on that page are not catalogue facts: the
 * bytes arrive, the measurement lands and the record airs on the station's schedule rather than on
 * an ingest's, and somebody has the page open precisely because they are waiting for one of them.
 */
const TRACK_DETAIL_STALE_TIME = 15_000;

/**
 * The ordering half of an input, as one string for the query key.
 *
 * Folded into a single segment rather than three so the keys grow by one entry each: they are
 * matched by `invalidateCatalogLists` with a predicate over segments, and a key that grew three
 * positions would be three more chances for that predicate to read the wrong one.
 */
const order = ({ sortBy, sort, pageSize }: CatalogPageInput<CatalogSort | TrackSort>) => `${sortBy ?? ''}:${sort ?? ''}:${pageSize ?? ''}`;

/** A page of any catalog list, as the routes carry it in their search params. */
export interface CatalogPageInput<TSort extends CatalogSort | TrackSort = CatalogSort> {
    /** Zero-based, matching the API. The Mantine pager is one-based and converts at the edge. */
    page: number;
    search?: string;
    /** A key from the list's own vocabulary. Absent leaves the ordering to the server's own default. */
    sortBy?: TSort;
    sort?: 'asc' | 'desc';
    pageSize?: number;
}

/** A page of tracks, which can also be narrowed by what the station has of each record. */
export interface CatalogTrackPageInput extends CatalogPageInput<TrackSort> {
    state?: string;
    /** An analysis plugin id. Empty or absent is no filter. */
    analyzer?: string;
    /** A kind of failed measurement. Empty or absent is no filter. */
    failure?: string;
}

/**
 * The wire query for a page.
 *
 * `sort` defaults to `asc` here rather than being left to the contract, which defaults to `desc`:
 * over a name ordering that opens every list at Z, which reads as a broken page. The routes send a
 * direction of their own on every read, so this default is the floor under a caller that does not,
 * not the ordinary path. An empty search is dropped rather than sent, since the contract's `search`
 * has a `min=1`.
 */
function pageQuery<TSort extends CatalogSort | TrackSort>({ page, search, sortBy, sort, pageSize }: CatalogPageInput<TSort>) {
    return {
        page,
        pageSize: pageSize ?? DEFAULT_PAGE_SIZE,
        sort: sort ?? ('asc' as const),
        sortBy,
        search: search === undefined || search === '' ? undefined : search,
    };
}

export function catalogArtistsOptions(input: CatalogPageInput) {
    return queryOptions({
        queryKey: queryKeys.catalog.artists(input.page, input.search, order(input)),
        queryFn: () => sdk.catalog.listArtists(pageQuery(input)),
        staleTime: CATALOG_STALE_TIME,
        // Paging and typing both change the key, so without this the table would blank out on
        // every keystroke and every page turn.
        placeholderData: keepPreviousData,
    });
}

/** Which part of the similarity store to draw. `around` absent is the whole store. */
export interface SimilarityGraphInput {
    library: boolean;
    around?: string;
    depth?: 1 | 2;
}

/**
 * The most edges a drawing asks for. The API allows 2000; past about this many the force layout
 * stops reading as anything but a hairball on a console-sized canvas, and the answer says when it
 * was cut.
 */
export const SIMILARITY_GRAPH_LIMIT = 600;

export function catalogSimilarityOptions({ library, around, depth }: SimilarityGraphInput) {
    return queryOptions({
        queryKey: queryKeys.catalog.similarity(library, around, depth),
        queryFn: () =>
            sdk.catalog.getSimilarityGraph({
                library,
                limit: SIMILARITY_GRAPH_LIMIT,
                ...(around === undefined ? {} : { around, depth: depth ?? 1 }),
            }),
        // The store grows when the station looks somebody up, which is a refill's pace rather than a
        // click's, so the catalog's own freshness is the right one here too.
        staleTime: CATALOG_STALE_TIME,
        // Flipping the library switch changes the key; keep the old drawing up until the new one lands.
        placeholderData: keepPreviousData,
    });
}

export function catalogArtistOptions(id: string) {
    return queryOptions({
        queryKey: queryKeys.catalog.artist(id),
        queryFn: () => sdk.catalog.getArtist(id),
        staleTime: CATALOG_STALE_TIME,
    });
}

export function catalogArtistAlbumsOptions(id: string, input: CatalogPageInput) {
    return queryOptions({
        queryKey: queryKeys.catalog.artistAlbums(id, input.page, input.search, order(input)),
        queryFn: () => sdk.catalog.listArtistAlbums(id, pageQuery(input)),
        staleTime: CATALOG_STALE_TIME,
        placeholderData: keepPreviousData,
    });
}

export function catalogAlbumOptions(id: string) {
    return queryOptions({
        queryKey: queryKeys.catalog.album(id),
        queryFn: () => sdk.catalog.getAlbum(id),
        staleTime: CATALOG_STALE_TIME,
    });
}

export function catalogAlbumTracksOptions(id: string, input: CatalogPageInput<TrackSort>) {
    return queryOptions({
        queryKey: queryKeys.catalog.albumTracks(id, input.page, input.search, order(input)),
        queryFn: () => sdk.catalog.listAlbumTracks(id, pageQuery(input)),
        staleTime: CATALOG_STALE_TIME,
        placeholderData: keepPreviousData,
    });
}

/**
 * How long a stored enrichment read stays fresh.
 *
 * Far longer than the catalog's own minute, because these rows barely move: a payload is trusted
 * for ninety days before the walk asks its provider again, and nothing in the console writes one.
 * The only thing that changes underneath is a background pass, which no amount of refetching would
 * catch at the moment it happens.
 */
const ENRICHMENT_STALE_TIME = 10 * 60_000;

export function catalogArtistEnrichmentOptions(id: string) {
    return queryOptions({
        queryKey: queryKeys.catalog.artistEnrichment(id),
        queryFn: () => sdk.catalog.getArtistEnrichment(id),
        staleTime: ENRICHMENT_STALE_TIME,
    });
}

export function catalogAlbumEnrichmentOptions(id: string) {
    return queryOptions({
        queryKey: queryKeys.catalog.albumEnrichment(id),
        queryFn: () => sdk.catalog.getAlbumEnrichment(id),
        staleTime: ENRICHMENT_STALE_TIME,
    });
}

/**
 * One record and everything it has accumulated.
 *
 * Its own stale time, shorter than the rest of the catalog's minute, because unlike a catalogue row
 * this moves without an ingest: the station fetches the audio, serves it, measures it and airs it,
 * and an operator on this page is usually watching for exactly one of those to happen.
 */
export function catalogTrackOptions(id: string) {
    return queryOptions({
        queryKey: queryKeys.catalog.track(id),
        queryFn: () => sdk.catalog.getTrack(id),
        staleTime: TRACK_DETAIL_STALE_TIME,
    });
}

export function catalogTrackEnrichmentOptions(id: string) {
    return queryOptions({
        queryKey: queryKeys.catalog.trackEnrichment(id),
        queryFn: () => sdk.catalog.getTrackEnrichment(id),
        staleTime: ENRICHMENT_STALE_TIME,
    });
}

/** Where the singing starts and stops on one record. Its own read, because an operator correcting it should not refetch the whole record. */
export function catalogTrackVocalMarkersOptions(id: string) {
    return queryOptions({
        queryKey: queryKeys.catalog.trackVocalMarkers(id),
        queryFn: () => sdk.catalog.getVocalMarkers(id),
        staleTime: TRACK_DETAIL_STALE_TIME,
    });
}

/**
 * A record's loudness curve and cue points. Under the record's own key, so clearing its analysis
 * (which invalidates that key) takes this with it; a curve changes only when the record is measured again.
 */
export function catalogTrackWaveformOptions(id: string) {
    return queryOptions({
        queryKey: queryKeys.catalog.trackWaveform(id),
        queryFn: () => sdk.catalog.getTrackWaveform(id),
        staleTime: TRACK_DETAIL_STALE_TIME,
    });
}

/** The words of one record, from the lyrics source the station believes. A lyric once found does not change, so it keeps the record's stale time. */
export function catalogTrackLyricsOptions(id: string) {
    return queryOptions({
        queryKey: queryKeys.catalog.trackLyrics(id),
        queryFn: () => sdk.catalog.getTrackLyrics(id),
        staleTime: TRACK_DETAIL_STALE_TIME,
    });
}

/** What every lyrics source answered for one record. Read only when an operator asks to see the sources. */
export function catalogTrackLyricsSourcesOptions(id: string) {
    return queryOptions({
        queryKey: queryKeys.catalog.trackLyricsSources(id),
        queryFn: () => sdk.catalog.listTrackLyricsSources(id),
        staleTime: TRACK_DETAIL_STALE_TIME,
    });
}

export function catalogTracksOptions(input: CatalogTrackPageInput) {
    return queryOptions({
        queryKey: queryKeys.catalog.tracks(input.page, input.search, input.state, order(input), measurementOf(input)),
        // The state rides the same query as the page and the search, so a filtered list is a
        // different request rather than the same one filtered afterwards — which is what keeps
        // `meta.total` describing the set the pager is paging through.
        queryFn: () =>
            sdk.catalog.listTracks({
                ...pageQuery(input),
                state: trackState(input.state),
                ...(input.analyzer ? { analyzer: input.analyzer } : {}),
                ...(measureFailure(input.failure) === undefined ? {} : { measureFailure: measureFailure(input.failure) }),
            }),
        staleTime: CATALOG_STALE_TIME,
        placeholderData: keepPreviousData,
    });
}

/** An empty filter is no filter, matching how `search` is dropped rather than sent empty. */
const trackState = (state: string | undefined): TrackState | undefined => TRACK_STATES.find((known): known is TrackState => known === state);

/** {@link trackState} for the kind of failed measurement. */
const measureFailure = (failure: string | undefined): MeasureFailure | undefined =>
    MEASURE_FAILURES.find((known): known is MeasureFailure => known === failure);

/** The two measurement filters as one key segment, so a list narrowed by either is its own cache entry. */
const measurementOf = (input: CatalogTrackPageInput): string => `${input.analyzer ?? ''}|${input.failure ?? ''}`;

/**
 * Every cached list that could be showing a row of this kind, marked stale.
 *
 * A prefix will not do it. The flat lists are keyed `['catalog', 'artists', …]`, but an artist's
 * albums are keyed under the artist (`['catalog', 'artist', id, 'albums', …]`) and an album's tracks
 * under the album, so `['catalog', 'albums']` reaches neither. Matching on the segment anywhere in
 * the key reaches all of them, and deliberately misses the enrichment keys: what a provider said
 * about a record has nothing to do with what the operator thinks of it, and their ten-minute
 * freshness is not worth spending on an opinion.
 *
 * Exported because a rating is no longer the only thing that moves a row on a list somebody is
 * looking at: a state filter is a list of records in a fault, and a record that has just come out of
 * that fault has to leave it.
 */
export function invalidateCatalogLists(queryClient: QueryClient, kind: 'artists' | 'albums' | 'tracks'): void {
    void queryClient.invalidateQueries({
        predicate: query => query.queryKey[0] === 'catalog' && query.queryKey.includes(kind),
    });
}

/**
 * What the station thinks of an artist.
 *
 * The answer is the artist as it now stands, so it goes straight into the detail cache rather than
 * being re-read, the way the running order's edits do. The lists around it are invalidated instead:
 * they are paged and searched, and there is no telling which page this row is on.
 */
export function useRateArtist() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, rating }: { id: string; rating: Rating }) => sdk.catalog.rateArtist(id, { rating }),
        onSuccess: (artist: Artist) => {
            queryClient.setQueryData(queryKeys.catalog.artist(artist.id), artist);
            invalidateCatalogLists(queryClient, 'artists');
        },
    });
}

/** Which of the three a suspension is about. */
export type Suspendable = 'artist' | 'album' | 'track';

/**
 * Keep an artist, a release or a record off the station for some days, or lift that with `undefined`.
 *
 * The lists are invalidated beside the thing itself: a suspension changes what the tracks list's
 * state counts and filter say, and the record's own page reads a different key from its list row.
 */
export function useSuspend() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ kind, id, days }: { kind: Suspendable; id: string; days: number | undefined }): Promise<Artist | Album | Track> => {
            if (kind === 'artist') return days === undefined ? sdk.catalog.liftArtistSuspension(id) : sdk.catalog.suspendArtist(id, { days });
            if (kind === 'album') return days === undefined ? sdk.catalog.liftAlbumSuspension(id) : sdk.catalog.suspendAlbum(id, { days });
            return days === undefined ? sdk.catalog.liftTrackSuspension(id) : sdk.catalog.suspendTrack(id, { days });
        },
        onSuccess: (_answer, { kind, id }) => {
            if (kind === 'artist') void queryClient.invalidateQueries({ queryKey: queryKeys.catalog.artist(id) });
            if (kind === 'album') void queryClient.invalidateQueries({ queryKey: queryKeys.catalog.album(id) });
            if (kind === 'track') void queryClient.invalidateQueries({ queryKey: queryKeys.catalog.track(id) });
            invalidateCatalogLists(queryClient, 'tracks');
        },
    });
}

/** What the station thinks of a record. */
export function useRateAlbum() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, rating }: { id: string; rating: Rating }) => sdk.catalog.rateAlbum(id, { rating }),
        onSuccess: (album: Album) => {
            queryClient.setQueryData(queryKeys.catalog.album(album.id), album);
            invalidateCatalogLists(queryClient, 'albums');
        },
    });
}

/**
 * What the station thinks of a song.
 *
 * Also invalidates the running order, which carries each item's rating so the on-air table can draw
 * a control that is not lying. Without it the row would keep its old answer until the next poll.
 */
/**
 * Which of a record's verbs to press. Each is an operation of its own; see `catalog.ck`.
 *
 * `offer` is the one that throws nothing away — it puts copies a provider refused back on offer —
 * and it is here rather than in a hook of its own because it is the same gesture as the rest: an
 * operator looking at a record that will not play and deciding what to do about it.
 */
export type TrackClear = 'audio' | 'analysis' | 'enrichment' | 'retry' | 'offer';

/**
 * Do one of the things an operator can do about what the station holds of a record.
 *
 * One mutation for the five rather than five hooks, because they are one gesture with a different
 * object: the page holds a single pending state and shows a single answer, and a menu of five
 * buttons wired to five hooks would have five of each.
 *
 * The detail read is invalidated, plus what the answer visibly changes elsewhere. A clear changes
 * what the station HAS of a record, which the detail read describes; the enrichment read is
 * invalidated only when the clear was about enrichment, and the desk's attention list only for the
 * two verbs that can empty a row on it — otherwise "4 records have no copy left" sits there for a
 * poll after the operator has just fixed one.
 */
export function useClearTrack() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, what }: { id: string; what: TrackClear }) => {
            if (what === 'audio') return sdk.catalog.clearTrackAudio(id);
            if (what === 'analysis') return sdk.catalog.clearTrackAnalysis(id);
            if (what === 'enrichment') return sdk.catalog.clearTrackEnrichment(id);
            if (what === 'offer') return sdk.catalog.offerTrackCopiesAgain(id);
            return sdk.catalog.retryTrackAudio(id);
        },
        onSuccess: (_result, { id, what }) => {
            void queryClient.invalidateQueries({ queryKey: queryKeys.catalog.track(id) });
            if (what === 'enrichment') void queryClient.invalidateQueries({ queryKey: queryKeys.catalog.trackEnrichment(id) });
            if (what === 'retry' || what === 'offer') void queryClient.invalidateQueries({ queryKey: queryKeys.station.attention() });
        },
    });
}

export function useRateTrack() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, rating }: { id: string; rating: Rating }) => sdk.catalog.rateTrack(id, { rating }),
        onSuccess: (_, { id }) => {
            invalidateCatalogLists(queryClient, 'tracks');
            // The record itself too: its page and the tracks list's drawer both draw the rating from
            // it, and the lists' predicate matches `tracks`, which its key does not carry.
            void queryClient.invalidateQueries({ queryKey: queryKeys.catalog.track(id) });
            void queryClient.invalidateQueries({ queryKey: queryKeys.director.order() });
        },
    });
}

/**
 * Correct where the singing is on a record, or drop the correction. Both answer with the markers as
 * they now stand, which is written straight into the read rather than refetched.
 */
export function useVocalMarkers(id: string) {
    const queryClient = useQueryClient();
    const settle = (detail: VocalMarkersDetail) => queryClient.setQueryData(queryKeys.catalog.trackVocalMarkers(id), detail);
    return {
        set: useMutation({ mutationFn: (input: VocalMarkersInput) => sdk.catalog.setVocalMarkers(id, input), onSuccess: settle }),
        clear: useMutation({ mutationFn: () => sdk.catalog.clearVocalMarkers(id), onSuccess: settle }),
    };
}
