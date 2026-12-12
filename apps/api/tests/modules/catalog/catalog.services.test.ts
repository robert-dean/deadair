// The catalog services are thin by design: they turn a page number into an offset, hand the
// search straight through, and validate what comes back. Each of those three is a place a bug
// would be invisible in review and obvious to the operator.
//
// The offset arithmetic is worth pinning because it is off-by-one-shaped: `page` is zero-based
// here, and a service that multiplied `(page - 1)` would silently skip the first page of a
// catalog nobody has paged through yet.
//
// The validation is worth pinning for one row in particular. `tracks.album_id` is nullable, so a
// single ingested outside any release has no album; an earlier contract required `albumId`, and
// that row 500'd the whole page rather than rendering with a blank album cell.

import { describe, expect, it, vi } from 'vitest';

import { RatingAnnouncer } from '../../../src/modules/catalog/rating.announce.js';
import { ArtistsService } from '../../../src/modules/catalog/artists.service.js';
import { AlbumsService } from '../../../src/modules/catalog/albums.service.js';
import { TracksService } from '../../../src/modules/catalog/tracks.service.js';
import type { ArtistsRepository } from '../../../src/modules/catalog/artists.repository.js';
import type { AlbumsRepository } from '../../../src/modules/catalog/albums.repository.js';
import type { TracksRepository } from '../../../src/modules/catalog/tracks.repository.js';
import type { TrackAudioRepository } from '../../../src/modules/playout/audio/track.audio.repository.js';
import type { AnalysisRepository } from '../../../src/modules/analysis/analysis.repository.js';
import type { PlayHistoryRepository } from '../../../src/modules/director/play.history.repository.js';
import type { EnrichmentRepository } from '../../../src/modules/enrichment/enrichment.repository.js';
import type { TrackAudioService } from '../../../src/modules/playout/audio/track.audio.service.js';
import type { AuthorizationContext } from '../../../src/modules/permissions/authorization.context.js';
import type { ActivityRecorder } from '../../../src/modules/activity/activity.recorder.js';

const ARTIST_ID = '11111111-1111-4111-8111-111111111111';
const ALBUM_ID = '22222222-2222-4222-8222-222222222222';
const TRACK_ID = '33333333-3333-4333-8333-333333333333';
/** Whoever pressed the button. Every clear is stamped with them; see `station_events.actor_id`. */
const OPERATOR_ID = '55555555-5555-4555-8555-555555555555';

const artistRow = () => ({ id: ARTIST_ID, name: 'Sigur Rós', rating: 0, albumCount: 3, trackCount: 41 });
const albumRow = () => ({ id: ALBUM_ID, name: '( )', artistId: ARTIST_ID, artistName: 'Sigur Rós', rating: 0, trackCount: 8 });
const trackRow = () => ({
    id: TRACK_ID,
    title: 'Vaka',
    artistId: ARTIST_ID,
    artistName: 'Sigur Rós',
    albumId: ALBUM_ID,
    albumName: '( )',
    artists: 'Sigur Rós',
    rating: 0,
});

/**
 * The same record as a LIST row.
 *
 * A list carries three facts about what the station HAS of a record on top of the record itself,
 * each one `exists` off the query that was already running. Separate from {@link trackRow} because
 * the contracts are: a detail read and a rating answer a `Track`, which has none of these, and both
 * validations are strict about it.
 */
const listRow = (overrides: Record<string, unknown> = {}) => ({ ...trackRow(), hasAudio: false, measured: false, enriched: false, ...overrides });

/** The counts beside a page. Zeroes unless a test is about them. */
const trackStateCounts = vi.fn().mockResolvedValue({
    total: 0,
    cached: 0,
    measured: 0,
    enriched: 0,
    benched: 0,
    failing: 0,
    suspended: 0,
    lyrics: 0,
    synced: 0,
    instrumental: 0,
    moods: 0,
    analyzers: [],
    measureFailures: { unfetchable: 0, undecodable: 0, truncated: 0 },
});

/**
 * A row as the CONSOLE sees it: the repository answers with the column's `-1 / 0 / 1` and the
 * service hands on the enum, so an expectation written against a repository row has to say which.
 */
const seen = <T extends object>(row: T, rating: 'liked' | 'neutral' | 'disliked' = 'neutral') => ({ ...row, rating });

/** The query as the router hands it over, after zod has applied the contract's defaults. */
const query = (overrides: { page?: number; pageSize?: number; sort?: 'asc' | 'desc'; search?: string; state?: 'benched' | 'cached' } = {}) => ({
    page: 0,
    pageSize: 25,
    sort: 'desc' as const,
    ...overrides,
});

describe('ArtistsService', () => {
    it('turns a zero-based page into an offset and echoes the page back as meta', async () => {
        const listArtists = vi.fn().mockResolvedValue({ total: 97, data: [artistRow()] });
        const service = new ArtistsService({ listArtists } as unknown as ArtistsRepository, announcer());

        const result = await service.listArtists(query({ page: 3, pageSize: 10, sort: 'asc' }));

        expect(listArtists).toHaveBeenCalledWith({ limit: 10, offset: 30, sort: 'asc', search: undefined });
        expect(result.meta).toEqual({ total: 97, page: 3, pageSize: 10, sort: 'asc' });
        expect(result.data).toEqual([seen(artistRow())]);
    });

    it('passes the search term through rather than filtering the page it got back', async () => {
        const listArtists = vi.fn().mockResolvedValue({ total: 1, data: [artistRow()] });
        const service = new ArtistsService({ listArtists } as unknown as ArtistsRepository, announcer());

        await service.listArtists(query({ search: 'sigur' }));

        expect(listArtists).toHaveBeenCalledWith({ limit: 25, offset: 0, sort: 'desc', search: 'sigur' });
    });

    it('404s on an id the repository will not return, merged or absent alike', async () => {
        const findArtist = vi.fn().mockResolvedValue(undefined);
        const service = new ArtistsService({ findArtist } as unknown as ArtistsRepository, announcer());

        await expect(service.getArtist(ARTIST_ID)).rejects.toMatchObject({ statusCode: 404 });
    });

    it('returns the artist when there is one', async () => {
        const findArtist = vi.fn().mockResolvedValue(artistRow());
        const service = new ArtistsService({ findArtist } as unknown as ArtistsRepository, announcer());

        await expect(service.getArtist(ARTIST_ID)).resolves.toEqual(seen(artistRow()));
    });

    it('stores the rating as the column spells it and answers with the artist re-read', async () => {
        const setRating = vi.fn().mockResolvedValue(true);
        // Deliberately the row as it stands AFTER the write: the answer is a re-read, so a service
        // that echoed the request instead would pass this only by accident.
        const findArtist = vi.fn().mockResolvedValue({ ...artistRow(), rating: -1 });
        const service = new ArtistsService({ setRating, findArtist } as unknown as ArtistsRepository, announcer());

        const result = await service.rateArtist(ARTIST_ID, { rating: 'disliked' });

        expect(setRating).toHaveBeenCalledWith(ARTIST_ID, -1);
        expect(result).toEqual(seen(artistRow(), 'disliked'));
    });

    it('clears an opinion back to neutral rather than treating it as a middling one', async () => {
        const setRating = vi.fn().mockResolvedValue(true);
        const findArtist = vi.fn().mockResolvedValue(artistRow());
        const service = new ArtistsService({ setRating, findArtist } as unknown as ArtistsRepository, announcer());

        await expect(service.rateArtist(ARTIST_ID, { rating: 'neutral' })).resolves.toEqual(seen(artistRow()));
        expect(setRating).toHaveBeenCalledWith(ARTIST_ID, 0);
    });

    it('404s on rating an artist that is absent or merged away, without re-reading it', async () => {
        const setRating = vi.fn().mockResolvedValue(false);
        const findArtist = vi.fn();
        const service = new ArtistsService({ setRating, findArtist } as unknown as ArtistsRepository, announcer());

        await expect(service.rateArtist(ARTIST_ID, { rating: 'liked' })).rejects.toMatchObject({ statusCode: 404 });
        expect(findArtist).not.toHaveBeenCalled();
    });
});

describe('AlbumsService', () => {
    it('narrows to one artist without changing the shape of the page', async () => {
        const listAlbums = vi.fn().mockResolvedValue({ total: 3, data: [albumRow()] });
        const service = new AlbumsService({ listAlbums } as unknown as AlbumsRepository, announcer());

        const result = await service.listAlbumsByArtist(ARTIST_ID, query({ page: 1, pageSize: 5 }));

        expect(listAlbums).toHaveBeenCalledWith({ limit: 5, offset: 5, sort: 'desc', search: undefined }, ARTIST_ID);
        expect(result.meta).toEqual({ total: 3, page: 1, pageSize: 5, sort: 'desc' });
    });

    it('leaves the artist filter off the unscoped list', async () => {
        const listAlbums = vi.fn().mockResolvedValue({ total: 0, data: [] });
        const service = new AlbumsService({ listAlbums } as unknown as AlbumsRepository, announcer());

        await service.listAlbums(query());

        expect(listAlbums).toHaveBeenCalledWith({ limit: 25, offset: 0, sort: 'desc', search: undefined }, undefined);
    });

    it('answers an artist with no albums with an empty page, not a 404', async () => {
        const listAlbums = vi.fn().mockResolvedValue({ total: 0, data: [] });
        const service = new AlbumsService({ listAlbums } as unknown as AlbumsRepository, announcer());

        await expect(service.listAlbumsByArtist(ARTIST_ID, query())).resolves.toEqual({
            meta: { total: 0, page: 0, pageSize: 25, sort: 'desc' },
            data: [],
        });
    });

    it('404s on an album the repository will not return', async () => {
        const findAlbum = vi.fn().mockResolvedValue(undefined);
        const service = new AlbumsService({ findAlbum } as unknown as AlbumsRepository, announcer());

        await expect(service.getAlbum(ALBUM_ID)).rejects.toMatchObject({ statusCode: 404 });
    });

    it('rates a record and answers with it re-read', async () => {
        const setRating = vi.fn().mockResolvedValue(true);
        const findAlbum = vi.fn().mockResolvedValue({ ...albumRow(), rating: 1 });
        const service = new AlbumsService({ setRating, findAlbum } as unknown as AlbumsRepository, announcer());

        await expect(service.rateAlbum(ALBUM_ID, { rating: 'liked' })).resolves.toEqual(seen(albumRow(), 'liked'));
        expect(setRating).toHaveBeenCalledWith(ALBUM_ID, 1);
    });

    it('404s on rating an album that is absent or merged away', async () => {
        const setRating = vi.fn().mockResolvedValue(false);
        const service = new AlbumsService({ setRating } as unknown as AlbumsRepository, announcer());

        await expect(service.rateAlbum(ALBUM_ID, { rating: 'liked' })).rejects.toMatchObject({ statusCode: 404 });
    });
});

/** What the clear verbs reach, so a test can watch what they did without a database. */
interface TrackServiceParts {
    waveform?: unknown;
    bindings?: unknown[];
    analysis?: unknown;
    plays?: unknown[];
    playCount?: number;
    /** `undefined` from the service means refused — a record about to air. */
    clearForTrack?: ReturnType<typeof vi.fn>;
    retryForTrack?: ReturnType<typeof vi.fn>;
    clearAnalysis?: ReturnType<typeof vi.fn>;
    clearEnrichment?: ReturnType<typeof vi.fn>;
    record?: ReturnType<typeof vi.fn>;
    /** The record's energy against the library. Defaults to none, as a library too thin to rank answers. */
    energiesFor?: ReturnType<typeof vi.fn>;
}

/**
 * What the three rate methods tell the station once the write is durable.
 *
 * A double rather than the real thing, which would want an `AfterCommit` and a `StationBus`: what
 * these cases are about is the rating, and `rating.test.ts` is where the announcing is pinned. It
 * is shared by all three services so a fourth rate method cannot be added without one.
 */
const announcer = () => ({ announce: vi.fn() }) as unknown as RatingAnnouncer;

/**
 * A tracks service over a partial repository and stubbed readers.
 *
 * The readers exist for `getTrack`, which composes four independent reads, and for the clears,
 * which reach three more tables and the file store. Everything defaults to "nothing there and
 * nothing happened", so a test says only what it is about.
 */
const tracksService = (repository: Partial<TracksRepository>, parts: TrackServiceParts = {}) =>
    new TracksService(
        repository as TracksRepository,
        {
            bindingsForTrack: vi.fn().mockResolvedValue(parts.bindings ?? []),
            retryForTrack: parts.retryForTrack ?? vi.fn().mockResolvedValue(0),
        } as unknown as TrackAudioRepository,
        {
            stateFor: vi.fn().mockResolvedValue(parts.analysis),
            waveformFor: vi.fn().mockResolvedValue(parts.waveform),
            clearFor: parts.clearAnalysis ?? vi.fn().mockResolvedValue(0),
            energiesFor: parts.energiesFor ?? vi.fn().mockResolvedValue(new Map()),
        } as unknown as AnalysisRepository,
        { forTrack: vi.fn().mockResolvedValue({ plays: parts.plays ?? [], total: parts.playCount ?? 0 }) } as unknown as PlayHistoryRepository,
        { clearTrackEnrichment: parts.clearEnrichment ?? vi.fn().mockResolvedValue(0) } as unknown as EnrichmentRepository,
        { clearForTrack: parts.clearForTrack ?? vi.fn().mockResolvedValue({ cleared: 0 }) } as unknown as TrackAudioService,
        { actor: { kind: 'user', actorId: OPERATOR_ID } } as unknown as AuthorizationContext,
        { record: parts.record ?? vi.fn().mockResolvedValue(undefined) } as unknown as ActivityRecorder,
        announcer(),
    );

describe('TracksService', () => {
    it('narrows to one album', async () => {
        const listTracks = vi.fn().mockResolvedValue({ total: 8, data: [listRow()] });
        const service = tracksService({ listTracks, trackStateCounts });

        await service.listTracksByAlbum(ALBUM_ID, query({ search: 'vaka' }));

        expect(listTracks).toHaveBeenCalledWith(
            {
                limit: 25,
                offset: 0,
                sort: 'desc',
                search: 'vaka',
                state: undefined,
                analyzer: undefined,
                measureFailure: undefined,
                schemaVersion: expect.any(Number),
            },
            ALBUM_ID,
        );
    });

    // The counts are what an operator chooses a filter FROM, so they see the same search and the
    // same album and deliberately not the state — otherwise the answer is "of the benched records,
    // how many are benched".
    it('counts the states over the same set the page came from', async () => {
        const listTracks = vi.fn().mockResolvedValue({ total: 8, data: [listRow()] });
        const counts = vi.fn().mockResolvedValue({
            total: 8,
            cached: 3,
            measured: 1,
            enriched: 5,
            benched: 0,
            failing: 2,
            suspended: 0,
            lyrics: 4,
            synced: 3,
            instrumental: 1,
            moods: 2,
            analyzers: [{ pluginId: 'deadair.analyzer', count: 3 }],
            measureFailures: { unfetchable: 1, undecodable: 0, truncated: 0 },
        });
        const service = tracksService({ listTracks, trackStateCounts: counts });

        const result = await service.listTracks(query({ search: 'vaka' }));

        expect(counts).toHaveBeenCalledWith(expect.objectContaining({ search: 'vaka' }), undefined);
        expect(result.states).toEqual({
            total: 8,
            cached: 3,
            measured: 1,
            enriched: 5,
            benched: 0,
            failing: 2,
            suspended: 0,
            lyrics: 4,
            synced: 3,
            instrumental: 1,
            moods: 2,
            analyzers: [{ pluginId: 'deadair.analyzer', count: 3 }],
            measureFailures: { unfetchable: 1, undecodable: 0, truncated: 0 },
        });
    });

    it('hands the analyzer and failure filters through beside the state', async () => {
        const listTracks = vi.fn().mockResolvedValue({ total: 1, data: [listRow()] });
        const service = tracksService({ listTracks, trackStateCounts });

        await service.listTracks({ ...query({ state: 'cached' }), analyzer: 'deadair.analyzer', measureFailure: 'truncated' });

        expect(listTracks).toHaveBeenCalledWith(
            expect.objectContaining({ state: 'cached', analyzer: 'deadair.analyzer', measureFailure: 'truncated' }),
            undefined,
        );
    });

    it('hands the chosen state through to the query', async () => {
        const listTracks = vi.fn().mockResolvedValue({ total: 1, data: [listRow()] });
        const service = tracksService({ listTracks, trackStateCounts });

        await service.listTracks(query({ state: 'benched' }));

        expect(listTracks).toHaveBeenCalledWith(expect.objectContaining({ state: 'benched' }), undefined);
    });

    it('validates a track that belongs to no album instead of rejecting the whole page', async () => {
        const { albumId: _albumId, albumName: _albumName, ...orphan } = listRow();
        const listTracks = vi.fn().mockResolvedValue({ total: 1, data: [orphan] });
        const service = tracksService({ listTracks, trackStateCounts });

        const result = await service.listTracks(query());

        expect(result.data).toEqual([seen(orphan)]);
        expect(result.data[0]!.albumId).toBeUndefined();
    });

    it('rates a song and answers with it re-read', async () => {
        const setRating = vi.fn().mockResolvedValue(true);
        const findTrack = vi.fn().mockResolvedValue({ ...trackRow(), rating: 1 });
        const service = tracksService({ setRating, findTrack });

        await expect(service.rateTrack(TRACK_ID, { rating: 'liked' })).resolves.toEqual(seen(trackRow(), 'liked'));
        expect(setRating).toHaveBeenCalledWith(TRACK_ID, 1);
    });

    it('404s on rating a track that is absent or merged away', async () => {
        const setRating = vi.fn().mockResolvedValue(false);
        const findTrack = vi.fn();
        const service = tracksService({ setRating, findTrack });

        await expect(service.rateTrack(TRACK_ID, { rating: 'disliked' })).rejects.toMatchObject({ statusCode: 404 });
        expect(findTrack).not.toHaveBeenCalled();
    });
});

// The read behind "why will this record not air". What is worth pinning is that it puts four
// independent facts together without any of them being able to hide another: a record with no
// copies, a record whose copies are all benched, and a measurement that failed all have to arrive
// as themselves rather than as an empty page.
describe('TracksService.getTrack', () => {
    const bindingRow = (overrides: Record<string, unknown> = {}) => ({
        sourceId: '44444444-4444-4444-8444-444444444444',
        pluginId: 'deadair.spotify',
        externalId: 'track-42',
        playable: true,
        origin: 'sync',
        attempts: 0,
        ...overrides,
    });

    it('puts the record together with its copies, its measurement and what it has aired', async () => {
        const findTrack = vi.fn().mockResolvedValue(trackRow());
        const service = tracksService(
            { findTrack },
            {
                bindings: [bindingRow({ byteSize: 8_000_000, fetchedAt: '2026-08-14T10:00:00.000Z' })],
                analysis: { schemaVersion: 3, complete: true, analyzedAt: '2026-08-14T11:00:00.000Z', analyzer: 'sidecar 0.4' },
                plays: [{ airedAt: '2026-08-15T21:00:00.000Z', source: 'director' }],
                playCount: 12,
            },
        );

        const detail = await service.getTrack(TRACK_ID);

        expect(detail).toMatchObject({ id: TRACK_ID, title: 'Vaka', rating: 'neutral', playCount: 12 });
        expect(detail.bindings).toHaveLength(1);
        expect(detail.bindings[0]).toMatchObject({ pluginId: 'deadair.spotify', byteSize: 8_000_000 });
        expect(detail.analysis).toMatchObject({ complete: true, schemaVersion: 3 });
        expect(detail.plays).toHaveLength(1);
    });

    // The three states an operator is actually trying to tell apart, and none of them is an error:
    // nothing has ever fetched this copy, every copy is benched, and the measurement failed.
    it('reports a failure rather than hiding it', async () => {
        const findTrack = vi.fn().mockResolvedValue(trackRow());
        const service = tracksService(
            { findTrack },
            {
                bindings: [
                    bindingRow({
                        missingAt: '2026-08-15T09:00:00.000Z',
                        attempts: 4,
                        lastError: 'upstream answered 404',
                        nextAttemptAt: '2026-08-16T09:00:00.000Z',
                    }),
                ],
                analysis: {
                    schemaVersion: 3,
                    complete: false,
                    failedAt: '2026-08-15T03:12:00.000Z',
                    failureReason: 'decode ended early',
                    failureCode: 'truncated',
                },
            },
        );

        const detail = await service.getTrack(TRACK_ID);

        expect(detail.bindings[0]).toMatchObject({ attempts: 4, lastError: 'upstream answered 404' });
        expect(detail.bindings[0]!.missingAt).toBeDefined();
        expect(detail.analysis).toMatchObject({ complete: false, failureReason: 'decode ended early', failureCode: 'truncated' });
    });

    // A record with no copies at all is a real state — an import that never resolved — and reads as
    // an empty list rather than as a 404 about the record itself.
    it('answers for a record nothing has a copy of', async () => {
        const findTrack = vi.fn().mockResolvedValue(trackRow());
        const service = tracksService({ findTrack });

        const detail = await service.getTrack(TRACK_ID);

        expect(detail.bindings).toEqual([]);
        expect(detail.analysis).toBeUndefined();
        expect(detail.plays).toEqual([]);
        expect(detail.playCount).toBe(0);
    });

    it('adds how the record ranks against the library to its measurement', async () => {
        const findTrack = vi.fn().mockResolvedValue(trackRow());
        const energiesFor = vi.fn().mockResolvedValue(new Map([[TRACK_ID, { percentile: 81.94, from: 'loudnessAndBrightness' }]]));
        const service = tracksService(
            { findTrack },
            { analysis: { schemaVersion: 1, complete: true, analyzedAt: '2026-08-14T11:00:00.000Z', brightnessHz: 812.4 }, energiesFor },
        );

        const detail = await service.getTrack(TRACK_ID);

        expect(energiesFor).toHaveBeenCalledWith([TRACK_ID], expect.any(Number));
        expect(detail.analysis).toMatchObject({ brightnessHz: 812.4, energyPercentile: 81.9, energyFrom: 'loudnessAndBrightness' });
    });

    it('answers the page without an energy when ranking it fails or cannot judge it', async () => {
        const findTrack = vi.fn().mockResolvedValue(trackRow());
        const analysis = { schemaVersion: 1, complete: true, analyzedAt: '2026-08-14T11:00:00.000Z' };
        const failing = tracksService({ findTrack }, { analysis, energiesFor: vi.fn().mockRejectedValue(new Error('connection reset')) });
        const unjudged = tracksService({ findTrack }, { analysis });

        for (const service of [failing, unjudged]) {
            const detail = await service.getTrack(TRACK_ID);
            expect(detail.analysis).toMatchObject({ complete: true });
            expect(detail.analysis).not.toHaveProperty('energyPercentile');
        }
    });

    it('404s on a track that is absent or merged away', async () => {
        const service = tracksService({ findTrack: vi.fn().mockResolvedValue(undefined) });

        await expect(service.getTrack(TRACK_ID)).rejects.toMatchObject({ statusCode: 404 });
    });
});

describe('TracksService.getWaveform', () => {
    const exists = { findTrack: vi.fn().mockResolvedValue(trackRow()) };
    const cuePoints = { cueIn: 180, introEnd: 12_400, outroStart: 198_200, cueOut: 213_600 };

    it('answers the curve with the four cue points it is drawn under', async () => {
        const service = tracksService(exists, { waveform: { cuePoints, curve: { loudnessCurve: [-60, -14, -9], loudnessCurveSpanMs: 213_880 } } });

        expect(await service.getWaveform(TRACK_ID)).toEqual({
            trackId: TRACK_ID,
            cueInMs: 180,
            introEndMs: 12_400,
            outroStartMs: 198_200,
            cueOutMs: 213_600,
            levels: [-60, -14, -9],
            spanMs: 213_880,
        });
    });

    it('answers the cue points alone for a record measured before there was a curve', async () => {
        const answer = await tracksService(exists, { waveform: { cuePoints } }).getWaveform(TRACK_ID);

        expect(answer.levels).toBeUndefined();
        expect(answer.spanMs).toBeUndefined();
        expect(answer.cueOutMs).toBe(213_600);
    });

    it('answers the bare record, not an error, with no trusted measurement', async () => {
        expect(await tracksService(exists).getWaveform(TRACK_ID)).toEqual({ trackId: TRACK_ID });
    });

    it('404s on a track that is absent or merged away', async () => {
        const service = tracksService({ findTrack: vi.fn().mockResolvedValue(undefined) });

        await expect(service.getWaveform(TRACK_ID)).rejects.toMatchObject({ statusCode: 404 });
    });
});

// Four of these remove something DERIVED and the fifth puts a refused copy back on offer, and every
// one is stamped with the operator who asked — a re-fetch or a re-measure that appeared from nowhere
// reads as the station churning.
describe('what an operator can do about a record that will not play', () => {
    const exists = { findTrack: vi.fn().mockResolvedValue(trackRow()) };

    it('drops the local copies and says how many', async () => {
        const clearForTrack = vi.fn().mockResolvedValue({ cleared: 2 });
        const service = tracksService(exists, { bindings: [{ sourceId: 'a' }, { sourceId: 'b' }], clearForTrack });

        const result = await service.clearAudio(TRACK_ID);

        expect(clearForTrack).toHaveBeenCalledWith(['a', 'b']);
        expect(result).toMatchObject({ trackId: TRACK_ID, cleared: 2 });
        expect(result.detail).toMatch(/Dropped 2 copies/);
    });

    // The rule the whole verb is shaped around: the director commits on the audio being present, so
    // taking a file out from under a committed item produces exactly the silence the commit gate
    // exists to prevent. The operator is told, rather than the station choosing for them.
    it('refuses a record that is about to air rather than taking its audio', async () => {
        const service = tracksService(exists, { bindings: [{ sourceId: 'a' }], clearForTrack: vi.fn().mockResolvedValue(undefined) });

        await expect(service.clearAudio(TRACK_ID)).rejects.toMatchObject({ statusCode: 409 });
    });

    // Not a failure: a record the station was not holding is an ordinary answer, and saying so is
    // more useful than a silent success.
    it('says plainly when there was nothing held to drop', async () => {
        const service = tracksService(exists, { clearForTrack: vi.fn().mockResolvedValue({ cleared: 0 }) });

        const result = await service.clearAudio(TRACK_ID);

        expect(result.cleared).toBe(0);
        expect(result.detail).toMatch(/not holding any copies/);
    });

    it('forgets a measurement so the walk takes it again', async () => {
        const clearAnalysis = vi.fn().mockResolvedValue(1);
        const service = tracksService(exists, { clearAnalysis });

        const result = await service.clearAnalysis(TRACK_ID);

        expect(clearAnalysis).toHaveBeenCalledWith(TRACK_ID);
        expect(result.detail).toMatch(/walk will pick it up again/);
    });

    it('forgets every provider’s answer, or one provider’s', async () => {
        const clearEnrichment = vi.fn().mockResolvedValue(3);
        const service = tracksService(exists, { clearEnrichment });

        await service.clearEnrichment(TRACK_ID, {});
        expect(clearEnrichment).toHaveBeenCalledWith(TRACK_ID, undefined);

        await service.clearEnrichment(TRACK_ID, { provider: 'deadair.lastfm' });
        expect(clearEnrichment).toHaveBeenCalledWith(TRACK_ID, 'deadair.lastfm');
    });

    // The station's own claims are its argument with its evidence attached, and deleting one from
    // the console is a decision [fact-enrichment](https://github.com/robert-dean/deadair/discussions/15) records as deliberately not made yet.
    it('says the station’s own facts survive an enrichment clear', async () => {
        const service = tracksService(exists, { clearEnrichment: vi.fn().mockResolvedValue(2) });

        expect((await service.clearEnrichment(TRACK_ID, {})).detail).toMatch(/facts are untouched/);
    });

    it('reopens every copy for another attempt', async () => {
        const retryForTrack = vi.fn().mockResolvedValue(2);
        const service = tracksService(exists, { retryForTrack });

        const result = await service.retryAudio(TRACK_ID);

        expect(retryForTrack).toHaveBeenCalledWith(TRACK_ID);
        expect(result.detail).toMatch(/2 copies are available to try again/);
    });

    // The only thing in the station that clears `track_sources.playable`, and the whole reason it is
    // safe is that it is not automatic: not the hourly sync, not a re-sighting, not the retry above.
    // Without it the desk reported records nobody could act on under a sentence promising a sync
    // would un-bench them, which for a refused copy is never true.
    it('puts refused copies back on offer, and clears their backoff in the same breath', async () => {
        const offerBindingsAgain = vi.fn().mockResolvedValue(2);
        const retryForTrack = vi.fn().mockResolvedValue(2);
        const service = tracksService({ ...exists, offerBindingsAgain }, { retryForTrack });

        const result = await service.offerAudio(TRACK_ID);

        expect(offerBindingsAgain).toHaveBeenCalledWith(TRACK_ID);
        // Both, because they are one instruction: a copy the provider refused has four failures and
        // a backoff behind it, so re-offering and leaving it backed off is a button that appears to
        // do nothing until the gate expires.
        expect(retryForTrack).toHaveBeenCalledWith(TRACK_ID);
        expect(result).toMatchObject({ cleared: 2 });
        expect(result.detail).toMatch(/2 refused copies are on offer again/);
    });

    // Zero is a real answer rather than a failure, and the more interesting one: it says whatever
    // stops this record playing is not a refusal.
    it('says plainly when no copy of the record was refused', async () => {
        const service = tracksService({ ...exists, offerBindingsAgain: vi.fn().mockResolvedValue(0) });

        const result = await service.offerAudio(TRACK_ID);

        expect(result.cleared).toBe(0);
        expect(result.detail).toMatch(/No copy of this record was refused/);
    });

    it('stamps every clear with the operator who asked', async () => {
        const record = vi.fn().mockResolvedValue(undefined);
        const service = tracksService(exists, { record, clearAnalysis: vi.fn().mockResolvedValue(1) });

        await service.clearAnalysis(TRACK_ID);

        expect(record).toHaveBeenCalledWith(
            expect.objectContaining({
                module: 'catalog',
                kind: 'track.analysisCleared',
                actorId: OPERATOR_ID,
                data: expect.objectContaining({ trackId: TRACK_ID }),
            }),
        );
    });

    // Nothing reads these rows to decide anything, so a feed that is down must not cost an operator
    // the thing they just did.
    it('answers even when the event cannot be written', async () => {
        const record = vi.fn().mockRejectedValue(new Error('the feed is gone'));
        const service = tracksService(exists, { record, clearAnalysis: vi.fn().mockResolvedValue(1) });

        await expect(service.clearAnalysis(TRACK_ID)).resolves.toMatchObject({ cleared: 1 });
    });

    it.each([
        ['audio', (service: ReturnType<typeof tracksService>) => service.clearAudio(TRACK_ID)],
        ['analysis', (service: ReturnType<typeof tracksService>) => service.clearAnalysis(TRACK_ID)],
        ['enrichment', (service: ReturnType<typeof tracksService>) => service.clearEnrichment(TRACK_ID, {})],
        ['retry', (service: ReturnType<typeof tracksService>) => service.retryAudio(TRACK_ID)],
        ['offer', (service: ReturnType<typeof tracksService>) => service.offerAudio(TRACK_ID)],
    ])('404s on the %s verb for a record the catalog does not hold', async (_, call) => {
        const service = tracksService({ findTrack: vi.fn().mockResolvedValue(undefined) });

        await expect(call(service)).rejects.toMatchObject({ statusCode: 404 });
    });
});
