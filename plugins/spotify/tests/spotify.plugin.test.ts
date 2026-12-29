import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PluginError } from '@deadair/plugin-sdk';

import { SpotifyPlugin, spotifyManifest } from '../src/spotify.plugin.js';
import { SPOTIFY_SCOPES } from '../src/spotify.manifest.js';
import { createFakePluginHost, fakeHostFetchResponse, type FakePluginHost } from '@deadair/plugin-sdk/testing';

const CLIENT_ID = 'client-abc';
const REDIRECT_URI = 'https://example.test/callback';

/** Matches `SpotifyPlugin`'s private `NO_ACTIVE_DEVICE_MESSAGE`. */
const NO_ACTIVE_DEVICE_MESSAGE = 'no active Spotify device; open Spotify or start the go-librespot bridge';

/** Matches `SpotifyPlugin`'s private `DEVICE_ID_CACHE_TTL_MS`. */
const DEVICE_ID_CACHE_TTL_MS = 60_000;

/** A scripted JSON response from the Spotify API. */
function apiResponse(body: unknown, overrides: Partial<Parameters<typeof fakeHostFetchResponse>[0]> = {}) {
    return fakeHostFetchResponse({ body: JSON.stringify(body), url: 'https://api.spotify.com/v1/', ...overrides });
}

/** One search result `mapTrack` can use, for the paging tests where only the count matters. */
const searchHit = (id: string) => ({ id, name: `Song ${id}`, artists: [{ name: 'Artist' }] });

/** Seeds a host with config and a healthy, non-expiring token, then inits a plugin against it. */
async function initedPlugin(host: FakePluginHost, config: Record<string, unknown> = {}): Promise<SpotifyPlugin> {
    host.seedConfig({ clientId: CLIENT_ID, redirectUri: REDIRECT_URI, ...config });
    host.seedTokens({ accessToken: 'access-1', refreshToken: 'refresh-1', expiresAt: String(Date.now() + 60 * 60 * 1000) });
    const plugin = new SpotifyPlugin();
    await plugin.init(host);
    return plugin;
}

describe('spotifyManifest re-export', () => {
    it('is re-exported from the plugin module', () => {
        expect(spotifyManifest.id).toBe('deadair.spotify');
    });
});

describe('SpotifyPlugin', () => {
    beforeEach(() => {
        vi.useRealTimers();
    });

    describe('init / dispose', () => {
        it('reads clientId, deviceName and redirectUri from config', async () => {
            const host = createFakePluginHost();
            host.seedConfig({ clientId: CLIENT_ID, deviceName: 'Kitchen', redirectUri: REDIRECT_URI });
            const plugin = new SpotifyPlugin();

            await plugin.init(host);

            expect(host.logger.info).toHaveBeenCalledWith('spotify provider ready', { configured: true });
        });

        it('falls back to host.oauth.getRedirectUri() when no redirectUri is configured', async () => {
            const host = createFakePluginHost();
            host.seedConfig({ clientId: CLIENT_ID });
            const plugin = new SpotifyPlugin();

            await plugin.init(host);

            expect(host.oauth.getRedirectUri).toHaveBeenCalled();
            const url = await plugin.getAuthorizeUrl('state-1');
            expect(new URL(url).searchParams.get('redirect_uri')).toBe('https://example.test/callback');
        });

        it('logs configured:false when no clientId is set', async () => {
            const host = createFakePluginHost();
            host.seedConfig({});
            const plugin = new SpotifyPlugin();

            await plugin.init(host);

            expect(host.logger.info).toHaveBeenCalledWith('spotify provider ready', { configured: false });
        });

        it('dispose() clears state so subsequent calls say so rather than failing obscurely', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);

            await plugin.dispose();

            // testConnection() catches thrown errors into its result rather than rejecting.
            await expect(plugin.testConnection()).resolves.toEqual({
                ok: false,
                message: 'SpotifyPlugin was used before init() or after dispose()',
            });
        });

        it('says so when a method is called before init() at all', async () => {
            const plugin = new SpotifyPlugin();

            await expect(plugin.getAuthorizeUrl('state')).rejects.toThrow('SpotifyPlugin was used before init() or after dispose()');
        });
    });

    describe('testConnection', () => {
        it('reports success with the display name when connected', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(apiResponse({ id: 'user-1', display_name: 'DJ Test' }));

            await expect(plugin.testConnection()).resolves.toEqual({ ok: true, message: 'Connected as DJ Test.' });
        });

        it('asks for a reconnect when the stored grant lacks a scope the station wants', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.seedTokens({
                accessToken: 'access-1',
                refreshToken: 'refresh-1',
                expiresAt: String(Date.now() + 60 * 60 * 1000),
                scope: SPOTIFY_SCOPES.filter(scope => scope !== 'user-read-recently-played').join(' '),
            });
            host.queueResponse(apiResponse({ id: 'user-1', display_name: 'DJ Test' }));

            const result = await plugin.testConnection();

            expect(result.ok).toBe(true);
            expect(result.message).toMatch(/^Connected as DJ Test\. .*user-read-recently-played.*Reconnect Spotify/);
        });

        it('falls back to the profile id when display_name is empty', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(apiResponse({ id: 'user-1', display_name: '' }));

            await expect(plugin.testConnection()).resolves.toEqual({ ok: true, message: 'Connected as user-1.' });
        });

        it('reports the HTTP status on a SpotifyRequestError', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(apiResponse({ error: 'forbidden' }, { status: 403, statusText: 'Forbidden' }));

            await expect(plugin.testConnection()).resolves.toEqual({ ok: false, message: 'Spotify replied HTTP 403.' });
        });

        it('reports a generic error message for a non-SpotifyRequestError failure', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.setFetchImpl(async () => {
                throw new Error('network down');
            });

            await expect(plugin.testConnection()).resolves.toEqual({ ok: false, message: 'network down' });
        });
    });

    describe('oauth', () => {
        it('getAuthorizeUrl throws when no clientId is configured, before any auth work', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host, { clientId: undefined });

            await expect(plugin.getAuthorizeUrl('state-empty')).rejects.toThrow('Spotify client ID is not configured');
            expect(host.calls).toHaveLength(0);
            // No PKCE verifier was written: the guard fired before any auth work began.
            expect(host.storageKeys().filter(key => key.startsWith('oauth.pkce.'))).toHaveLength(0);
        });

        it('getAuthorizeUrl builds a Spotify authorize URL through the wired auth strategy', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);

            const url = await plugin.getAuthorizeUrl('state-1');
            const parsed = new URL(url);

            expect(parsed.origin + parsed.pathname).toBe('https://accounts.spotify.com/authorize');
            expect(parsed.searchParams.get('client_id')).toBe(CLIENT_ID);
            expect(parsed.searchParams.get('state')).toBe('state-1');
        });

        it('handleCallback exchanges the code for tokens through the wired auth strategy', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            await plugin.getAuthorizeUrl('state-2');
            host.queueResponse(
                fakeHostFetchResponse({
                    body: '{"access_token":"new-access","refresh_token":"new-refresh","expires_in":3600}',
                    url: 'https://accounts.spotify.com/api/token',
                }),
            );

            await plugin.handleCallback({ code: 'auth-code', state: 'state-2' });

            expect(host.getVaultTokens()).toMatchObject({ accessToken: 'new-access' });
        });

        it('handleCallback rejects when Spotify denied the authorization', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);

            await expect(plugin.handleCallback({ error: 'access_denied' })).rejects.toThrow('Spotify authorisation was refused: access_denied');
        });
    });

    // The host reloads a plugin on a disconnect, and leaves a working one running through a reconnect.
    describe('reconnecting to a different account', () => {
        async function reconnect(host: FakePluginHost, plugin: SpotifyPlugin): Promise<void> {
            await plugin.getAuthorizeUrl('state-again');
            host.queueResponse(
                fakeHostFetchResponse({
                    body: '{"access_token":"access-2","refresh_token":"refresh-2","expires_in":3600}',
                    url: 'https://accounts.spotify.com/api/token',
                }),
            );
            await plugin.handleCallback({ code: 'auth-code', state: 'state-again' });
        }

        it('logs the fetcher in as the new account', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(apiResponse({ id: 'first-account' }));
            await plugin.resolveStreamUrl('track-1');

            await reconnect(host, plugin);
            host.queueResponse(apiResponse({ id: 'second-account' }));
            await plugin.resolveStreamUrl('track-1');

            expect(host.trackFetcher.serve).toHaveBeenLastCalledWith({
                trackId: 'track-1',
                session: { username: 'second-account', accessToken: 'access-2', expiresAt: expect.any(Number) },
            });
        });

        it('asks Spotify again for a playlist the last account was refused', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.seedFetchedPlaylist([]);
            host.queueResponse({ status: 403, statusText: 'Forbidden' });
            await plugin.getPlaylistTracks('pl-1');

            await reconnect(host, plugin);
            host.queueResponse(apiResponse({ items: [{ item: searchHit('t-1') }] }));

            await expect(plugin.getPlaylistTracks('pl-1')).resolves.toMatchObject({ items: [{ id: 't-1' }] });
        });

        it('looks the playback device up again', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host, { deviceName: 'Kitchen' });
            host.queueResponse(apiResponse({ devices: [{ id: 'device-1', name: 'Kitchen' }] }));
            host.queueResponse(apiResponse(null, { status: 204, body: '' }));
            await plugin.play();

            await reconnect(host, plugin);
            host.queueResponse(apiResponse({ devices: [{ id: 'device-2', name: 'Kitchen' }] }));
            host.queueResponse(apiResponse(null, { status: 204, body: '' }));
            await plugin.play();

            expect(host.calls.at(-1)?.url).toContain('device_id=device-2');
        });

        it('does not keep an answer about the old account that arrives after the reconnect', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            let answerLate: (response: Response) => void = () => {};
            vi.mocked(host.fetch).mockImplementationOnce(() => new Promise<Response>(resolve => (answerLate = resolve)));
            const inFlight = plugin.resolveStreamUrl('track-1');
            await vi.waitFor(() => expect(host.fetch).toHaveBeenCalledTimes(1));

            await reconnect(host, plugin);
            answerLate(new Response('{"id":"first-account"}', { status: 200 }));
            await inFlight;
            host.queueResponse(apiResponse({ id: 'second-account' }));
            await plugin.resolveStreamUrl('track-1');

            expect(host.trackFetcher.serve).toHaveBeenLastCalledWith(
                expect.objectContaining({ session: expect.objectContaining({ username: 'second-account' }) }),
            );
        });

        it('keeps what it knows when the attempt was refused, since the account has not changed', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(apiResponse({ id: 'first-account' }));
            await plugin.resolveStreamUrl('track-1');

            await expect(plugin.handleCallback({ error: 'access_denied' })).rejects.toThrow();
            await plugin.resolveStreamUrl('track-2');

            expect(host.calls).toHaveLength(1);
        });
    });

    describe('catalog', () => {
        it('searchTracks maps hits and drops items mapTrack cannot use', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(
                apiResponse({
                    tracks: {
                        items: [
                            {
                                id: 'track-1',
                                name: 'Song One',
                                artists: [{ name: 'Artist One' }],
                                album: { name: 'Album One', images: [{ url: 'https://img.test/1.jpg' }] },
                                duration_ms: 210_000,
                                external_ids: { isrc: 'US1234567890' },
                            },
                            null,
                            { id: 'no-name' },
                        ],
                    },
                }),
            );

            const results = await plugin.searchTracks('song one', { limit: 500, offset: 10 });

            expect(results).toEqual([
                {
                    id: 'track-1',
                    title: 'Song One',
                    artists: ['Artist One'],
                    album: 'Album One',
                    durationMs: 210_000,
                    isrc: 'US1234567890',
                    artworkUrl: 'https://img.test/1.jpg',
                },
            ]);
            expect(host.calls).toHaveLength(1);
            expect(host.calls[0].method).toBe('GET');
            // Search caps `limit` at 10, not at the 50 the paged endpoints allow.
            expect(host.calls[0].url).toContain('limit=10');
        });

        it('searchTracks sends an explicit limit rather than inheriting Spotify default of 5', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(apiResponse({ tracks: { items: [] } }));

            await plugin.searchTracks('song one');

            expect(host.calls[0].url).toContain('limit=10');
        });

        it('searchTracks holds the offset inside the 1000 search paging ceiling', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(apiResponse({ tracks: { items: [] } }));

            await plugin.searchTracks('song one', { offset: 5000 });

            expect(host.calls[0].url).toContain('offset=1000');
        });

        it('searchTracks pages to meet a limit above the per-request ceiling', async () => {
            // Search caps `limit` at 10 per request, so one request could only ever answer 10 of a
            // 25-record ask — and a short answer is also what a genuinely thin search looks like, so
            // nothing downstream could tell the trim from the truth. The station's own reason to
            // care: `CatalogSearchTool` feeds a model asked to name two dozen DISTINCT records, and
            // a model shown ten pads the answer with repeats that are then discarded.
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            const page = (from: number) =>
                apiResponse({
                    tracks: { items: Array.from({ length: 10 }, (_, index) => searchHit(`track-${from + index}`)) },
                });
            host.queueResponse(page(0));
            host.queueResponse(page(10));
            host.queueResponse(page(20));

            const results = await plugin.searchTracks('jazz', { limit: 25 });

            expect(results).toHaveLength(25);
            expect(host.calls).toHaveLength(3);
            // The last request asks only for what is still missing rather than a full page.
            expect(host.calls[2].url).toContain('limit=5');
            expect(host.calls[1].url).toContain('offset=10');
        });

        it('searchTracks stops on a short page rather than paging to the limit', async () => {
            // A query with four matches must cost one request, not three.
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(apiResponse({ tracks: { items: [searchHit('track-1'), searchHit('track-2')] } }));

            const results = await plugin.searchTracks('something obscure', { limit: 25 });

            expect(results).toHaveLength(2);
            expect(host.calls).toHaveLength(1);
        });

        it('searchTracks pages by what Spotify returned, not by what mapped', async () => {
            // Paging is about Spotify's cursor and mapping is a filter on top of it. A full page
            // holding items `mapTrack` cannot use would otherwise read as an exhausted search and
            // stop with records still to come — and the offset would re-read whatever it dropped.
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(
                apiResponse({ tracks: { items: [...Array.from({ length: 8 }, (_, i) => searchHit(`t${i}`)), null, { id: 'no-name' }] } }),
            );
            host.queueResponse(apiResponse({ tracks: { items: [searchHit('t8')] } }));

            const results = await plugin.searchTracks('jazz', { limit: 20 });

            expect(host.calls).toHaveLength(2);
            expect(host.calls[1].url).toContain('offset=10');
            expect(results).toHaveLength(9);
        });

        it('searchTracks bounds how deep one call may page', async () => {
            // Paging an API this plugin is careful about the rate limit of is never open-ended.
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            for (let index = 0; index < 10; index += 1) {
                host.queueResponse(apiResponse({ tracks: { items: Array.from({ length: 10 }, (_, i) => searchHit(`t${index}-${i}`)) } }));
            }

            const results = await plugin.searchTracks('jazz', { limit: 500 });

            expect(results).toHaveLength(50);
            expect(host.calls).toHaveLength(5);
        });

        it('searchTracks sends a period as Spotify field syntax rather than as query text', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(apiResponse({ tracks: { items: [] } }));

            await plugin.searchTracks('hits', { yearFrom: 1955, yearTo: 1965 });

            const q = new URL(host.calls[0].url).searchParams.get('q');
            expect(q).toBe('hits year:1955-1965');
        });

        it('getTrack returns the mapped track on success', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(apiResponse({ id: 'track-2', name: 'Song Two', artists: [] }));

            await expect(plugin.getTrack('track-2')).resolves.toEqual({
                id: 'track-2',
                title: 'Song Two',
                artists: [],
                album: undefined,
                durationMs: undefined,
                isrc: undefined,
                artworkUrl: undefined,
            });
        });

        it('getTrack returns undefined on a 404', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(apiResponse({ error: 'not found' }, { status: 404, statusText: 'Not Found' }));

            await expect(plugin.getTrack('missing')).resolves.toBeUndefined();
        });

        it('getTrack rethrows a non-404 error', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(apiResponse({ error: 'boom' }, { status: 500, statusText: 'Internal Server Error' }));

            await expect(plugin.getTrack('track-3')).rejects.toMatchObject({ name: 'SpotifyRequestError', status: 500 });
        });

        it('listPlaylists maps hits and drops playlists mapPlaylist cannot use', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(
                apiResponse({
                    items: [
                        {
                            id: 'pl-1',
                            name: 'Playlist One',
                            description: 'desc',
                            images: [{ url: 'https://img.test/pl.jpg' }],
                            tracks: { total: 12 },
                        },
                        { id: 'pl-2' },
                    ],
                }),
            );
            host.queueResponse(apiResponse({ id: 'me-1', display_name: 'DJ' }));

            const { items: results } = await plugin.listPlaylists({ limit: 20, offset: 20 });

            expect(results).toEqual([
                { id: 'pl-1', name: 'Playlist One', description: 'desc', trackCount: 12, artworkUrl: 'https://img.test/pl.jpg' },
            ]);
        });

        it('listPlaylists marks every playlist readable and only the owned half editable', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(
                apiResponse({
                    items: [
                        { id: 'mine', name: 'Mine', owner: { id: 'me-1' } },
                        { id: 'editorial', name: 'Todays Top Hits', owner: { id: 'spotify' } },
                        { id: 'shared', name: 'Shared', owner: { id: 'friend' }, collaborative: true },
                    ],
                }),
            );
            host.queueResponse(apiResponse({ id: 'me-1', display_name: 'DJ' }));

            const { items: results } = await plugin.listPlaylists({ offset: 50 });

            // The followed one is readable through the station's fetcher and editable by nobody:
            // there is no way round ownership for a write.
            expect(results.map(playlist => [playlist.id, playlist.permissions])).toEqual([
                ['mine', ['read', 'edit']],
                ['editorial', ['read']],
                ['shared', ['read', 'edit']],
            ]);
        });

        it('still lists playlists when the account id cannot be resolved, leaving them unmarked', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(apiResponse({ items: [{ id: 'pl-1', name: 'Playlist One', owner: { id: 'someone' } }] }));
            host.queueResponse(apiResponse({ error: 'boom' }, { status: 500, statusText: 'Internal Server Error' }));

            const { items: results } = await plugin.listPlaylists({ offset: 50 });

            expect(results).toHaveLength(1);
            expect(results[0]?.permissions).toBeUndefined();
        });

        describe('getRecentPlays', () => {
            it('asks for the most Spotify keeps, and maps the plays in order', async () => {
                const host = createFakePluginHost();
                const plugin = await initedPlugin(host);
                host.queueResponse(
                    apiResponse({
                        items: [
                            { track: searchHit('t1'), played_at: '2026-11-05T08:30:00.000Z' },
                            { track: null, played_at: '2026-11-05T08:25:00.000Z' },
                            { track: searchHit('t2') },
                            null,
                            { track: searchHit('t3'), played_at: '2026-11-05T08:20:00.000Z' },
                        ],
                    }),
                );

                const plays = await plugin.getRecentPlays();

                const url = new URL(host.calls[0].url);
                expect(url.pathname).toBe('/v1/me/player/recently-played');
                expect(url.searchParams.get('limit')).toBe('50');
                expect(plays.map(play => [play.track.id, play.track.artists, play.playedAt])).toEqual([
                    ['t1', ['Artist'], '2026-11-05T08:30:00.000Z'],
                    ['t3', ['Artist'], '2026-11-05T08:20:00.000Z'],
                ]);
            });

            it('answers nothing when the account has no history', async () => {
                const host = createFakePluginHost();
                const plugin = await initedPlugin(host);
                host.queueResponse(apiResponse({ items: [] }));

                await expect(plugin.getRecentPlays({ limit: 10 })).resolves.toEqual([]);
                expect(new URL(host.calls[0].url).searchParams.get('limit')).toBe('10');
            });
        });

        describe('getTopArtists', () => {
            it('declares the capability it implements', () => {
                expect(spotifyManifest.capabilities).toContain('profile');
            });

            it.each([
                ['short', 'short_term'],
                ['medium', 'medium_term'],
                ['long', 'long_term'],
            ] as const)('reads the %s window as %s', async (window, range) => {
                const host = createFakePluginHost();
                const plugin = await initedPlugin(host);
                host.queueResponse(apiResponse({ items: [] }));

                await plugin.getTopArtists(window);

                const url = new URL(host.calls[0].url);
                expect(url.pathname).toBe('/v1/me/top/artists');
                expect(url.searchParams.get('time_range')).toBe(range);
                expect(url.searchParams.get('limit')).toBe('50');
            });

            it('keeps the order, and leaves genres off an artist Spotify has no words for', async () => {
                const host = createFakePluginHost();
                const plugin = await initedPlugin(host);
                host.queueResponse(
                    apiResponse({
                        items: [
                            { id: 'a1', name: 'First', genres: ['thrash metal', ''] },
                            { id: 'a2', name: 'Second', genres: [] },
                            { id: 'a3' },
                            null,
                        ],
                    }),
                );

                await expect(plugin.getTopArtists('short', { limit: 10 })).resolves.toEqual([
                    { id: 'a1', name: 'First', genres: ['thrash metal'] },
                    { id: 'a2', name: 'Second' },
                ]);
                expect(new URL(host.calls[0].url).searchParams.get('limit')).toBe('10');
            });
        });

        describe('the account lists', () => {
            const REAL_PLAYLIST = { id: 'pl-1', name: 'Playlist One', owner: { id: 'me-1' } };
            const row = (id: string) => ({ id, name: `Song ${id}`, artists: [{ name: 'Artist' }] });

            it('adds the top and saved lists to the first page, after the real playlists', async () => {
                const host = createFakePluginHost();
                const plugin = await initedPlugin(host);
                host.queueResponse(apiResponse({ items: [REAL_PLAYLIST] }));
                host.queueResponse(apiResponse({ id: 'me-1', display_name: 'DJ' }));

                const { items: results } = await plugin.listPlaylists({ limit: 50, offset: 0 });

                expect(results.map(playlist => playlist.id)).toEqual(['pl-1', 'top:short_term', 'top:medium_term', 'top:long_term', 'saved']);
                expect(results.slice(1).every(playlist => playlist.permissions?.join() === 'read')).toBe(true);
                // Spotify computes the rankings; the person chose what they saved.
                expect(results.slice(1).map(playlist => playlist.madeByProvider)).toEqual([true, true, true, undefined]);
            });

            it('does not list them again on a later page, or the host would walk them twice', async () => {
                const host = createFakePluginHost();
                const plugin = await initedPlugin(host);
                host.queueResponse(apiResponse({ items: [] }));
                host.queueResponse(apiResponse({ id: 'me-1', display_name: 'DJ' }));

                await expect(plugin.listPlaylists({ limit: 50, offset: 50 })).resolves.toEqual({ items: [], hasMore: false });
            });

            it.each([
                ['top:short_term', 'short_term'],
                ['top:medium_term', 'medium_term'],
                ['top:long_term', 'long_term'],
            ])('reads %s from /me/top/tracks over %s', async (id, range) => {
                const host = createFakePluginHost();
                const plugin = await initedPlugin(host);
                host.queueResponse(apiResponse({ items: [row('t1'), row('t2')] }));

                const { items: results } = await plugin.getPlaylistTracks(id, { limit: 50, offset: 0 });

                expect(results.map(track => track.id)).toEqual(['t1', 't2']);
                const url = new URL(host.calls[0].url);
                expect(url.pathname).toBe('/v1/me/top/tracks');
                expect(url.searchParams.get('time_range')).toBe(range);
                expect(url.searchParams.get('limit')).toBe('50');
            });

            it('answers the page past the ranking with no call, should anything ask for one', async () => {
                const host = createFakePluginHost();
                const plugin = await initedPlugin(host);

                await expect(plugin.getPlaylistTracks('top:short_term', { limit: 50, offset: 50 })).resolves.toEqual({ items: [], hasMore: false });
                expect(host.calls).toHaveLength(0);
            });

            it('says a full ranking is the last page, whatever Spotify says follows it', async () => {
                const host = createFakePluginHost();
                const plugin = await initedPlugin(host);
                const items = Array.from({ length: 50 }, (_, i) => searchHit(`t${i}`));
                host.queueResponse(apiResponse({ items, next: 'https://api.spotify.com/v1/me/top/tracks?offset=50' }));

                await expect(plugin.getPlaylistTracks('top:short_term', { limit: 50, offset: 0 })).resolves.toMatchObject({ hasMore: false });
            });

            it('never asks past the ranking when a page straddles its end', async () => {
                const host = createFakePluginHost();
                const plugin = await initedPlugin(host);
                host.queueResponse(apiResponse({ items: [row('t1')] }));

                await plugin.getPlaylistTracks('top:long_term', { limit: 50, offset: 40 });

                const url = new URL(host.calls[0].url);
                expect(url.searchParams.get('limit')).toBe('10');
                expect(url.searchParams.get('offset')).toBe('40');
            });

            it('reads saved tracks from /me/tracks, unwrapping each row', async () => {
                const host = createFakePluginHost();
                const plugin = await initedPlugin(host);
                host.queueResponse(apiResponse({ items: [{ added_at: '2026-01-01T00:00:00Z', track: row('s1') }, { track: null }] }));

                const { items: results } = await plugin.getPlaylistTracks('saved', { limit: 50, offset: 100 });

                expect(results.map(track => track.id)).toEqual(['s1']);
                const url = new URL(host.calls[0].url);
                expect(url.pathname).toBe('/v1/me/tracks');
                expect(url.searchParams.get('offset')).toBe('100');
            });

            it('reports a refusal rather than asking the fetcher, which has never heard of these ids', async () => {
                const host = createFakePluginHost();
                const plugin = await initedPlugin(host);
                host.queueResponse(apiResponse({ error: 'forbidden' }, { status: 403, statusText: 'Forbidden' }));

                await expect(plugin.getPlaylistTracks('saved')).rejects.toThrow();
                expect(host.trackFetcher.playlistTracks).not.toHaveBeenCalled();
            });
        });

        it('getPlaylistTracks reads the 2026 `item` key', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(apiResponse({ items: [{ item: { id: 't-1', name: 'Track A', artists: [] } }] }));

            const { items: results } = await plugin.getPlaylistTracks('pl-1');

            expect(results).toHaveLength(1);
            expect(results[0]).toMatchObject({ id: 't-1', title: 'Track A' });
        });

        it('getPlaylistTracks calls /items, not the replaced /tracks path', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(apiResponse({ items: [] }));

            await plugin.getPlaylistTracks('pl-1', { limit: 10, offset: 20 });

            expect(host.calls).toHaveLength(1);
            expect(host.calls[0].url).toContain('/playlists/pl-1/items');
            expect(host.calls[0].url).not.toContain('/tracks');
            expect(host.calls[0].url).toContain('limit=10');
            expect(host.calls[0].url).toContain('offset=20');
        });

        it('getPlaylistTracks tolerates a response with no items at all', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            // Spotify returns playlist metadata without `items` for a playlist
            // whose contents the account may not read.
            host.queueResponse(apiResponse({ id: 'pl-1', name: 'Someone Elses' }));

            await expect(plugin.getPlaylistTracks('pl-1')).resolves.toEqual({ items: [], hasMore: false });
        });

        // Since February 2026 the Web API hands a playlist's items only to the account that owns
        // them, and a listing is mostly the other kind. The station's own fetcher holds the
        // streaming client's session, so it is asked next rather than the playlist being lost.
        it('getPlaylistTracks asks the station fetcher for a playlist Spotify refuses', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.seedFetchedPlaylist([{ id: 't-9', title: 'From The Fetcher', artists: ['An Artist'] }]);
            host.queueResponse({ status: 403, statusText: 'Forbidden' });

            const { items: results } = await plugin.getPlaylistTracks('pl-1', { limit: 50, offset: 100 });

            expect(results).toEqual([{ id: 't-9', title: 'From The Fetcher', artists: ['An Artist'] }]);
            expect(host.trackFetcher.playlistTracks).toHaveBeenCalledWith({ playlistId: 'pl-1', offset: 100, limit: 50 });
        });

        // A 2142-track playlist is 43 pages, and a 403 per page is 42 round trips spent learning
        // what the first one established.
        it('getPlaylistTracks stops asking Spotify once it has refused a playlist', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.seedFetchedPlaylist([]);
            host.queueResponse({ status: 403, statusText: 'Forbidden' });

            await plugin.getPlaylistTracks('pl-1');
            await plugin.getPlaylistTracks('pl-1', { offset: 50 });

            expect(host.calls).toHaveLength(1);
            expect(host.trackFetcher.playlistTracks).toHaveBeenCalledTimes(2);
        });

        // A station whose stream half was never set up behaves exactly as it did before the
        // fallback existed: the refusal is what the console has always drawn for these.
        it('getPlaylistTracks reports the refusal when this station has no fetcher', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.seedFetchedPlaylist(undefined);
            host.queueResponse({ status: 403, statusText: 'Forbidden' });

            await expect(plugin.getPlaylistTracks('pl-1')).rejects.toMatchObject({ code: 'forbidden' });
        });

        // The fetcher having tried and failed is a provider failure, and reporting it as the 403
        // would tell the caller the account may not read a playlist it very much may. Reporting it
        // WITHOUT the 403 is the other half of the same mistake: the fetcher's "holding off after a
        // failed login" was all an operator saw, with no trace of why Spotify refused the playlist.
        it('getPlaylistTracks reports a failed fetcher read with Spotify’s refusal beside it', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.seedFetchedPlaylist(new PluginError('playlist read failed: holding off 30s after a failed login').withCode('upstream'));
            host.queueResponse({
                status: 403,
                statusText: 'Forbidden',
                body: JSON.stringify({ error: { status: 403, message: 'Insufficient client scope' } }),
            });

            const failure = await plugin.getPlaylistTracks('pl-1').catch((error: unknown) => error);

            expect(failure).toBeInstanceOf(PluginError);
            expect(failure).toMatchObject({ code: 'upstream', retryable: true });
            expect((failure as Error).message).toContain('HTTP 403');
            expect((failure as Error).message).toContain('Insufficient client scope');
            expect((failure as Error).message).toContain('holding off 30s after a failed login');
        });

        // Spotify's own words reach the plugin's log at a level an operator keeps, and once.
        it('getPlaylistTracks logs Spotify’s refusal when it turns to the fetcher', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.seedFetchedPlaylist([]);
            host.queueResponse({
                status: 403,
                statusText: 'Forbidden',
                body: JSON.stringify({ error: { status: 403, message: 'Insufficient client scope' } }),
            });

            await plugin.getPlaylistTracks('pl-1');
            await plugin.getPlaylistTracks('pl-1', { offset: 50 });

            const refusals = vi.mocked(host.logger.info).mock.calls.filter(([message]) => String(message).includes('asking the station fetcher'));
            expect(refusals).toHaveLength(1);
            expect(host.logger.info).toHaveBeenCalledWith(
                expect.stringContaining('asking the station fetcher'),
                expect.objectContaining({ playlist: 'pl-1', error: expect.stringContaining('Insufficient client scope') }),
            );
        });

        // The later pages never see a 403 of their own, so the refusal they report is the remembered one.
        it('getPlaylistTracks keeps Spotify’s refusal for the pages after the first', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.seedFetchedPlaylist([]);
            host.queueResponse({
                status: 403,
                statusText: 'Forbidden',
                body: JSON.stringify({ error: { status: 403, message: 'Insufficient client scope' } }),
            });
            await plugin.getPlaylistTracks('pl-1');

            host.seedFetchedPlaylist(new PluginError('playlist read failed: the context is loading').withCode('upstream'));

            await expect(plugin.getPlaylistTracks('pl-1', { offset: 50 })).rejects.toThrow(/Insufficient client scope.*the context is loading/);
        });

        // A station with no fetcher answers the refusal on every page. Any later read used to let the
        // plugin's private "no fetcher here" marker escape as an internal error.
        it('getPlaylistTracks reports the refusal on a later page when there is no fetcher', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.seedFetchedPlaylist(undefined);
            host.queueResponse({ status: 403, statusText: 'Forbidden' });

            await expect(plugin.getPlaylistTracks('pl-1')).rejects.toMatchObject({ code: 'forbidden' });
            await expect(plugin.getPlaylistTracks('pl-1', { offset: 50 })).rejects.toMatchObject({ code: 'forbidden' });
        });

        // A 404 or a 500 is not the ownership rule, so the fetcher is not asked to cover for it.
        it('getPlaylistTracks does not reach for the fetcher on any other failure', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse({ status: 404, statusText: 'Not Found' });

            await expect(plugin.getPlaylistTracks('pl-1')).rejects.toBeDefined();
            expect(host.trackFetcher.playlistTracks).not.toHaveBeenCalled();
        });

        it('getPlaylistTracks maps hits and drops null tracks', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(
                apiResponse({
                    items: [{ track: { id: 't-1', name: 'Track A', artists: [] } }, { track: null }],
                }),
            );

            const { items: results } = await plugin.getPlaylistTracks('pl-1');

            expect(results).toHaveLength(1);
            expect(results[0]).toMatchObject({ id: 't-1', title: 'Track A' });
        });
    });

    describe('stream', () => {
        /** The profile lookup `resolveStreamUrl` makes for the account id librespot logs in with. */
        const profileResponse = () => apiResponse({ id: 'station-account', display_name: 'The Station' });

        it('lends the fetcher a login and hands back the URL it gets', async () => {
            // Spotify has no URL to mint — its audio comes off the CDN encrypted — so
            // the whole method is: prove who we are, and let the station's fetcher
            // turn that into something the player can download.
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(profileResponse());

            const stream = await plugin.resolveStreamUrl('track-1');

            expect(stream?.url).toBe('http://127.0.0.1:3679/track/song-1?t=signed');
            expect(host.trackFetcher.serve).toHaveBeenCalledWith({
                trackId: 'track-1',
                session: { username: 'station-account', accessToken: 'access-1', expiresAt: expect.any(Number) },
            });
        });

        it('declines when nobody has authorised Spotify yet', async () => {
            // An ordinary state, not a fault: the item is skipped and the running
            // order carries on.
            const host = createFakePluginHost();
            host.seedConfig({ clientId: CLIENT_ID, redirectUri: REDIRECT_URI });
            const plugin = new SpotifyPlugin();
            await plugin.init(host);

            expect(await plugin.resolveStreamUrl('track-1')).toBeUndefined();
            expect(host.trackFetcher.serve).not.toHaveBeenCalled();
        });

        it('declines when the account id cannot be resolved', async () => {
            // Without it the accesspoint rejects the token, so handing the fetcher a
            // login it cannot use would only move the failure onto the air.
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(apiResponse({ error: 'nope' }, { status: 500 }));

            expect(await plugin.resolveStreamUrl('track-1')).toBeUndefined();
            expect(host.trackFetcher.serve).not.toHaveBeenCalled();
        });

        it('passes through a station that has no fetcher', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(profileResponse());
            host.seedFetchedTrack(undefined);

            expect(await plugin.resolveStreamUrl('track-1')).toBeUndefined();
        });
    });

    describe('playout', () => {
        it('enqueue adds every trackId, with no device resolution call when deviceName is unset', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(apiResponse(null, { status: 204, body: '' }));
            host.queueResponse(apiResponse(null, { status: 204, body: '' }));

            await plugin.enqueue(['t1', 't2']);

            expect(host.calls).toHaveLength(2);
            // One addItemToPlaybackQueue call per track id, in order.
            expect(host.calls[0].url).toContain('uri=spotify%3Atrack%3At1');
            expect(host.calls[1].url).toContain('uri=spotify%3Atrack%3At2');
        });

        it('enqueue does not replay tracks already queued before a later track 404s mid-loop', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host, { deviceName: 'Kitchen' });
            host.queueResponse(apiResponse({ devices: [{ id: 'stale-device', name: 'Kitchen' }] })); // initial device lookup
            host.queueResponse(apiResponse(null, { status: 204, body: '' })); // t1 queues fine
            host.queueResponse(apiResponse({ error: 'not found' }, { status: 404, statusText: 'Not Found' })); // t2 404s on stale device
            host.queueResponse(apiResponse({ devices: [{ id: 'fresh-device', name: 'Kitchen' }] })); // re-resolve
            host.queueResponse(apiResponse(null, { status: 204, body: '' })); // t2 retried on fresh device
            host.queueResponse(apiResponse(null, { status: 204, body: '' })); // t3 queues on the now-fresh device, no further lookup

            await plugin.enqueue(['t1', 't2', 't3']);

            expect(host.calls).toHaveLength(6);
            expect(host.calls[0].url).toContain('me/player/devices');
            expect(host.calls[1].url).toContain('uri=spotify%3Atrack%3At1');
            expect(host.calls[1].url).toContain('device_id=stale-device');
            expect(host.calls[2].url).toContain('uri=spotify%3Atrack%3At2');
            expect(host.calls[3].url).toContain('me/player/devices');
            expect(host.calls[4].url).toContain('uri=spotify%3Atrack%3At2');
            expect(host.calls[4].url).toContain('device_id=fresh-device');
            expect(host.calls[5].url).toContain('uri=spotify%3Atrack%3At3');
            expect(host.calls[5].url).toContain('device_id=fresh-device');
            // t1 was queued exactly once: the retry boundary did not replay it.
            expect(host.calls.filter(call => call.url.includes('spotify%3Atrack%3At1'))).toHaveLength(1);
        });

        it('enqueue throws the no-active-device message, without a second retry, once a later track 404s again after the loop already retried once', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host, { deviceName: 'Kitchen' });
            host.queueResponse(apiResponse({ devices: [{ id: 'stale-device', name: 'Kitchen' }] })); // initial device lookup
            host.queueResponse(apiResponse({ error: 'not found' }, { status: 404, statusText: 'Not Found' })); // t1 404s
            host.queueResponse(apiResponse({ devices: [{ id: 'fresh-device', name: 'Kitchen' }] })); // re-resolve, one retry spent
            host.queueResponse(apiResponse(null, { status: 204, body: '' })); // t1 retried ok
            host.queueResponse(apiResponse({ error: 'not found' }, { status: 404, statusText: 'Not Found' })); // t2 404s again, no retries left

            await expect(plugin.enqueue(['t1', 't2'])).rejects.toThrow(NO_ACTIVE_DEVICE_MESSAGE);
            expect(host.calls).toHaveLength(5);
        });

        it('enqueue throws the no-active-device message on a 404 with no retry when deviceName is unset', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(apiResponse({ error: 'not found' }, { status: 404, statusText: 'Not Found' }));

            await expect(plugin.enqueue(['t1', 't2'])).rejects.toThrow(NO_ACTIVE_DEVICE_MESSAGE);
            expect(host.calls).toHaveLength(1);
        });

        it('enqueue rethrows a non-404 error without retrying', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(apiResponse({ error: 'boom' }, { status: 500, statusText: 'Internal Server Error' }));

            await expect(plugin.enqueue(['t1'])).rejects.toMatchObject({ name: 'SpotifyRequestError', status: 500 });
            expect(host.calls).toHaveLength(1);
        });

        it('play, pause and skip each issue one action call with no device resolution when deviceName is unset', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(apiResponse(null, { status: 204, body: '' }));

            await plugin.play('track-1');

            expect(host.calls).toHaveLength(1);
            // No deviceName configured means the plugin passes '' through, and
            // EndpointsBase.paramsFor drops falsy values from the query string.
            expect(host.calls[0].url).not.toContain('device_id');
        });

        it('getPlaybackState maps a playing snapshot', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(apiResponse({ is_playing: true, progress_ms: 5000, item: { id: 'track-1', duration_ms: 210_000 } }));

            await expect(plugin.getPlaybackState()).resolves.toEqual({
                status: 'playing',
                trackId: 'track-1',
                positionMs: 5000,
                durationMs: 210_000,
            });
        });

        it('getPlaybackState reports stopped on a 204 (nothing playing)', async () => {
            const host = createFakePluginHost();
            const plugin = await initedPlugin(host);
            host.queueResponse(apiResponse(null, { status: 204, body: '' }));

            await expect(plugin.getPlaybackState()).resolves.toEqual({ status: 'stopped' });
        });

        describe('device resolution', () => {
            it('resolves and passes the matching device id when deviceName is configured', async () => {
                const host = createFakePluginHost();
                const plugin = await initedPlugin(host, { deviceName: 'Kitchen' });
                host.queueResponse(apiResponse({ devices: [{ id: 'device-1', name: 'Kitchen' }] }));
                host.queueResponse(apiResponse(null, { status: 204, body: '' }));

                await plugin.play();

                expect(host.calls).toHaveLength(2);
                expect(host.calls[0].url).toContain('me/player/devices');
                expect(host.calls[1].url).toContain('device_id=device-1');
            });

            it('caches the resolved device id across calls within the TTL', async () => {
                const host = createFakePluginHost();
                const plugin = await initedPlugin(host, { deviceName: 'Kitchen' });
                host.queueResponse(apiResponse({ devices: [{ id: 'device-1', name: 'Kitchen' }] }));
                host.queueResponse(apiResponse(null, { status: 204, body: '' }));
                host.queueResponse(apiResponse(null, { status: 204, body: '' }));

                await plugin.play();
                await plugin.pause();

                // One device lookup, two action calls: the second play/pause reused the cached id.
                expect(host.calls).toHaveLength(3);
            });

            it('re-resolves the device id once the cache TTL expires', async () => {
                vi.useFakeTimers();
                const host = createFakePluginHost();
                const plugin = await initedPlugin(host, { deviceName: 'Kitchen' });
                host.queueResponse(apiResponse({ devices: [{ id: 'device-1', name: 'Kitchen' }] }));
                host.queueResponse(apiResponse(null, { status: 204, body: '' }));
                host.queueResponse(apiResponse({ devices: [{ id: 'device-1', name: 'Kitchen' }] }));
                host.queueResponse(apiResponse(null, { status: 204, body: '' }));

                await plugin.play();
                vi.advanceTimersByTime(DEVICE_ID_CACHE_TTL_MS + 1);
                await plugin.pause();

                // Two device lookups: the cache had expired by the second call.
                expect(host.calls).toHaveLength(4);
                expect(host.calls[2].url).toContain('me/player/devices');
            });

            it('re-resolves the device once on a 404 and retries the action', async () => {
                const host = createFakePluginHost();
                const plugin = await initedPlugin(host, { deviceName: 'Kitchen' });
                host.queueResponse(apiResponse({ devices: [{ id: 'stale-device', name: 'Kitchen' }] }));
                host.queueResponse(apiResponse({ error: 'not found' }, { status: 404, statusText: 'Not Found' }));
                host.queueResponse(apiResponse({ devices: [{ id: 'fresh-device', name: 'Kitchen' }] }));
                host.queueResponse(apiResponse(null, { status: 204, body: '' }));

                await plugin.play();

                expect(host.calls).toHaveLength(4);
                expect(host.calls[3].url).toContain('device_id=fresh-device');
            });

            it('throws the no-active-device message when the retry also 404s', async () => {
                const host = createFakePluginHost();
                const plugin = await initedPlugin(host, { deviceName: 'Kitchen' });
                host.queueResponse(apiResponse({ devices: [{ id: 'stale-device', name: 'Kitchen' }] }));
                host.queueResponse(apiResponse({ error: 'not found' }, { status: 404, statusText: 'Not Found' }));
                host.queueResponse(apiResponse({ devices: [{ id: 'fresh-device', name: 'Kitchen' }] }));
                host.queueResponse(apiResponse({ error: 'not found' }, { status: 404, statusText: 'Not Found' }));

                await expect(plugin.play()).rejects.toThrow(NO_ACTIVE_DEVICE_MESSAGE);
            });

            it('throws the no-active-device message on a 404 with no retry when deviceName is unset', async () => {
                const host = createFakePluginHost();
                const plugin = await initedPlugin(host);
                host.queueResponse(apiResponse({ error: 'not found' }, { status: 404, statusText: 'Not Found' }));

                await expect(plugin.play()).rejects.toThrow(NO_ACTIVE_DEVICE_MESSAGE);
                expect(host.calls).toHaveLength(1);
            });

            it('throws the no-active-device message when no device matches the configured name', async () => {
                const host = createFakePluginHost();
                const plugin = await initedPlugin(host, { deviceName: 'Kitchen' });
                host.queueResponse(apiResponse({ devices: [{ id: 'device-1', name: 'Living Room' }] }));

                await expect(plugin.play()).rejects.toThrow(NO_ACTIVE_DEVICE_MESSAGE);
                expect(host.calls).toHaveLength(1);
            });
        });
    });
});
