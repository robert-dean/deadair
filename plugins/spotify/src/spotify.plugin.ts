import {
    Plugin,
    PluginError,
    configString,
    errorText,
    toPluginError,
    type GetPlaylistTracksOptions,
    type GetRecentPlaysOptions,
    type GetTopArtistsOptions,
    type ListPlaylistsOptions,
    type MusicProviderPluginInstance,
    type PlaybackState,
    type PluginConnectionResult,
    type PluginHost,
    type ProfileTimeRange,
    type ProviderPlay,
    type ProviderArtist,
    type ProviderPage,
    type ProviderPlaylist,
    type ProviderStream,
    type ProviderTrack,
    type SearchTracksOptions,
} from '@deadair/plugin-sdk';
import { SpotifyApi } from '@spotify/web-api-ts-sdk';

import { HostVaultAuthStrategy } from './spotify.auth.js';
import { createHostFetch, SpotifyRequestError, SpotifyResponseValidator } from './spotify.fetch.js';
import {
    buildSearchQuery,
    clampLimit,
    clampSearchLimit,
    clampSearchOffset,
    clampSearchTotal,
    explicitFilterNotice,
    missingGrantNotice,
    mapPlay,
    mapPlaybackState,
    mapArtist,
    mapPlaylist,
    mapTrack,
    SEARCH_OFFSET_MAX,
    SPOTIFY_ACCOUNT_LISTS,
    SPOTIFY_SAVED_TRACKS_ID,
    SPOTIFY_TIME_RANGES,
    SPOTIFY_TOP_TRACKS_MAX,
    spotifyPlaylistIdFromUrl,
    spotifyTopRange,
    SPOTIFY_RECENT_PLAYS_MAX,
    type SpotifyPlayHistory,
    type SpotifyTopArtist,
    type SpotifyPlaylistedItem,
} from './spotify.mapping.js';

export { spotifyManifest } from './spotify.manifest.js';

/** How long a resolved Spotify Connect device id is trusted before the next lookup re-checks it. */
const DEVICE_ID_CACHE_TTL_MS = 60_000;

/** Surfaced when a steer call 404s and there is no device left to fall back on. */
const NO_ACTIVE_DEVICE_MESSAGE = 'no active Spotify device; open Spotify or start the go-librespot bridge';

/**
 * What the plugin remembers about one connected account.
 *
 * One object, replaced whole when an account is connected, because a reconnect does not reload a
 * plugin that is working and none of this is true of the next account. Kept past one, playlists went
 * on being judged by who the old account was and by what Spotify had refused it.
 *
 * Whatever fills it takes hold of the object before its first `await`, so a lookup that was in flight
 * across the reconnect writes its answer into the memory being thrown away rather than the new one.
 */
class AccountMemory {
    deviceId?: { id: string; expiresAt: number };

    /**
     * The account's own id, needed to tell an owned playlist from a
     * merely-followed one. Kept for the life of the connection rather than
     * per call: it cannot change without a reconnect, and `listPlaylists`
     * would otherwise spend a second round trip on every listing.
     */
    userId?: string;

    /**
     * Playlists this account was refused the items of, so the walk that follows asks the station's
     * fetcher directly.
     *
     * A 2142-track playlist is 43 pages, and without this each one spends a 403 to learn what the
     * first page already established. Remembered for the life of the connection, like the account
     * id above: what the Web API will hand over changes when the account does.
     *
     * Keyed to Spotify's own refusal rather than a flag, because that refusal is the one piece of
     * evidence about WHY the Web API said no, and the later pages never see a 403 of their own. A
     * fetcher that then fails as well is reported with it, and a station with no fetcher answers it.
     */
    readonly refusedPlaylists = new Map<string, SpotifyRequestError>();
}

/** Maps a batch of Spotify items to `ProviderTrack`s, dropping the ones `mapTrack` can't use (nulls, episodes). */
function toProviderTracks(tracks: Parameters<typeof mapTrack>[0][]): ProviderTrack[] {
    const mapped: ProviderTrack[] = [];
    for (const track of tracks) {
        const provider = mapTrack(track);
        if (provider) mapped.push(provider);
    }
    return mapped;
}

/** The paging half of Spotify's list envelope. `next` is a URL, or null on the last page. */
interface SpotifyPage<T> {
    items?: T[];
    next?: string | null;
}

/**
 * Whether Spotify has rows past this page: its own `next` where it sent one, and otherwise whether the
 * page came back as long as was asked for. Counted on what SPOTIFY returned, never on what mapped,
 * because a full page with a removed track on it maps to a short one.
 */
function hasMoreAfter(page: SpotifyPage<unknown> | undefined, limit: number | undefined): boolean {
    if (page?.next !== undefined) return page.next !== null;
    return limit !== undefined && (page?.items?.length ?? 0) >= limit;
}

/**
 * The Spotify Web API as a deadair `music-provider`, backed by the official
 * `@spotify/web-api-ts-sdk`. Every byte in or out still goes through
 * `host.fetch`: `createHostFetch` (see `spotify.fetch.ts`) is the
 * `RequestImplementation` the SDK is constructed with, so the manifest's
 * hostname allowlist, its rate limiter and its SSRF-safe redirect handling
 * all keep applying. `HostVaultAuthStrategy` (see `spotify.auth.ts`) plays
 * the same role on the authentication side: the host still owns the
 * redirect endpoint and the token vault, which the SDK's own browser-oriented
 * auth strategies assume for themselves.
 *
 * Access tokens are kept in `host.oauth`, never in `host.storage` and never
 * in a log line.
 */
export class SpotifyPlugin extends Plugin implements MusicProviderPluginInstance {
    private clientId?: string;
    private redirectUri?: string;
    private deviceName?: string;
    private auth?: HostVaultAuthStrategy;

    /** Built lazily: `clientId` may be unset until the operator fills in the settings card. */
    private api?: SpotifyApi;

    /** What has been learned about the connected account. Replaced whole on a reconnect: see {@link AccountMemory}. */
    private account = new AccountMemory();

    protected async onLoad(): Promise<void> {
        const config = await this.host.config.get();
        this.clientId = configString(config.clientId);
        this.deviceName = configString(config.deviceName);

        // The operator's registered redirect URI wins; the host-owned endpoint
        // is the fallback for an installation that never filled the field in.
        const configuredRedirect = configString(config.redirectUri);
        // Held in a local as well as on the instance: `this.host` is a getter,
        // and TypeScript drops what it knew about every other property across
        // the call, so reading `this.redirectUri` back would be `string |
        // undefined` one line after it was assigned a string.
        const redirectUri = configuredRedirect ?? (await this.host.oauth.getRedirectUri());
        this.redirectUri = redirectUri;

        this.auth = new HostVaultAuthStrategy(this.host, this.clientId ?? '', redirectUri);

        this.host.logger.info('spotify provider ready', { configured: Boolean(this.clientId) });
    }

    protected async onUnload(): Promise<void> {
        this.clientId = undefined;
        this.redirectUri = undefined;
        this.deviceName = undefined;
        this.auth = undefined;
        this.api = undefined;
        this.account = new AccountMemory();
    }

    async testConnection(): Promise<PluginConnectionResult> {
        try {
            const profile = await this.getApi().currentUser.profile();
            const who = profile.display_name || profile.id;
            const connected = who ? `Connected as ${who}.` : 'Connected.';
            // Appended rather than replacing: the connection genuinely IS fine, and this is the one
            // moment an operator is looking at this plugin's own words. See `explicitFilterNotice`.
            const notices = [explicitFilterNotice(profile), missingGrantNotice((await this.auth?.missingScopes()) ?? [])];
            return { ok: true, message: [connected, ...notices.filter(notice => notice !== undefined)].join(' ') };
        } catch (error) {
            if (error instanceof SpotifyRequestError) return { ok: false, message: `Spotify replied HTTP ${error.status}.` };
            return { ok: false, message: errorText(error) };
        }
    }

    // --- oauth -------------------------------------------------------------

    async getAuthorizeUrl(state: string): Promise<string> {
        // Lifecycle before configuration: an uninitialized plugin has no
        // `clientId` either, and reporting that first would send the operator
        // to developer.spotify.com to check a setting that is actually fine.
        const auth = this.requireAuth();

        // An empty `clientId` would otherwise mint an authorize URL with
        // `client_id=` and a PKCE verifier the operator can never redeem;
        // fail before either happens.
        if (!this.clientId) throw new PluginError('Spotify client ID is not configured').withCode('config');
        return auth.getAuthorizeUrl(state);
    }

    async handleCallback(params: Record<string, string>): Promise<void> {
        await this.requireAuth().handleCallback(params);
        // It may be a different account, and the host does not reload a plugin that was working.
        this.account = new AccountMemory();
    }

    // --- catalog -----------------------------------------------------------

    /**
     * `clampSearchLimit` rather than `clampLimit`: search caps `limit` at 10
     * since February 2026 while the paged endpoints below still take 50, and it
     * is the one call here that always sends a limit rather than inheriting
     * Spotify's (which dropped to 5 in the same round).
     *
     * That ceiling is per REQUEST, and this pages to meet what the caller asked
     * for. It made one request for as long as it existed, which was correct
     * while the cap was 50 and quietly became a trim when it fell to 10: a
     * caller asking for 25 got 10, and a short answer is also what a genuinely
     * thin search looks like, so nothing downstream could tell the two apart.
     * The station's own reason to care is that `CatalogSearchTool` feeds a model
     * asked to name two dozen distinct records, and a model shown ten pads the
     * answer with repeats.
     *
     * Bounded three ways, because paging an API this plugin is careful about the
     * rate limit of should never be open-ended: {@link clampSearchTotal} caps how
     * many can be asked for at all, a page shorter than requested means the
     * search is exhausted and stops it, and {@link SEARCH_OFFSET_MAX} is the
     * window Spotify itself will page over.
     */
    async searchTracks(query: string, options?: SearchTracksOptions): Promise<ProviderTrack[]> {
        const wanted = clampSearchTotal(options?.limit);

        // Spotify's own `year:` dialect, built here because the SDK keeps a filter structured and
        // provider-neutral.
        const q = buildSearchQuery(query, options);
        let offset = clampSearchOffset(options?.offset) ?? 0;

        const tracks: ProviderTrack[] = [];
        while (tracks.length < wanted && offset <= SEARCH_OFFSET_MAX) {
            const page = clampSearchLimit(wanted - tracks.length);
            const results = await this.getApi().search(q, ['track'], undefined, page, offset);
            const items = results.tracks.items;

            tracks.push(...toProviderTracks(items));
            // Both of these count what SPOTIFY returned rather than what mapped,
            // because paging is about its cursor and mapping is a filter on top
            // of it. Advancing by the mapped count would re-read whatever it
            // dropped, and a short page of mapped tracks is not an exhausted
            // search — a full page holding two items `mapTrack` cannot use would
            // read as one, and the search would stop with records still to come.
            if (items.length < page) break;
            offset += items.length;
        }

        return tracks.slice(0, wanted);
    }

    async getTrack(trackId: string): Promise<ProviderTrack | undefined> {
        try {
            // Always one id. The SDK's `tracks.get` also takes an array, which hits the
            // batch `GET /tracks?ids=` that Spotify removed in February 2026, so fetching
            // several tracks at once is not the cheap change it looks like.
            return mapTrack(await this.getApi().tracks.get(trackId));
        } catch (error) {
            if (error instanceof SpotifyRequestError && error.status === 404) return undefined;
            throw error;
        }
    }

    /** A pasted `open.spotify.com` link or `spotify:` URI, as the playlist id it names. */
    playlistIdFromUrl(url: string): string | undefined {
        return spotifyPlaylistIdFromUrl(url);
    }

    async listPlaylists(options?: ListPlaylistsOptions): Promise<ProviderPage<ProviderPlaylist>> {
        const limit = clampLimit(options?.limit);
        const page = await this.getApi().currentUser.playlists.playlists(limit, options?.offset);
        const currentUserId = await this.getCurrentUserId();

        const playlists: ProviderPlaylist[] = [];
        for (const item of page.items) {
            // Spotify answers null for a playlist it can no longer describe, which the SDK's type denies.
            const mapped = mapPlaylist({ ...item, tracks: item?.tracks ?? undefined }, currentUserId);
            if (mapped) playlists.push(mapped);
        }
        // On the first page only, and on top of it rather than in place of anything: the host asks
        // for offsets by page number, so a longer first page moves nothing, and a later page would
        // list them again.
        if (!options?.offset) playlists.push(...SPOTIFY_ACCOUNT_LISTS);
        return { items: playlists, hasMore: hasMoreAfter(page, limit) };
    }

    /**
     * Reads `/playlists/{id}/items`, the February 2026 replacement for
     * `/playlists/{id}/tracks`.
     *
     * Hand-rolled through `makeRequest` rather than `playlists.getPlaylistItems`
     * because `@spotify/web-api-ts-sdk` predates the rename and only knows the
     * old path. `makeRequest` is the same door every SDK endpoint goes through,
     * so this still runs on `createHostFetch`: the host's allowlist, rate
     * limiter, bearer refresh and `SpotifyResponseValidator` all keep applying.
     *
     * A 403 here is Spotify refusing a playlist the account neither owns nor
     * collaborates on, and is expected rather than exceptional. `listPlaylists`
     * omits `read` from those playlists' `permissions` so a caller can avoid
     * asking.
     *
     * Removed tracks, local files and episodes are left out, so the page says itself whether more
     * follow. See {@link hasMoreAfter}.
     */
    async getPlaylistTracks(playlistId: string, options?: GetPlaylistTracksOptions): Promise<ProviderPage<ProviderTrack>> {
        // Captured before the first await: `this.host` is a getter that throws once the instance is
        // disposed, and an operator saving the config mid-walk is exactly when that happens.
        const host = this.host;
        const account = this.account;
        const limit = clampLimit(options?.limit);

        // Ahead of everything below, which is about real playlists: the station's fetcher has never
        // heard of these ids, so a refusal here is reported rather than handed to it.
        const topRange = spotifyTopRange(playlistId);
        if (topRange !== undefined) return this.topTracks(topRange, options?.offset, limit);
        if (playlistId === SPOTIFY_SAVED_TRACKS_ID) return this.savedTracks(options?.offset, limit);

        const refusal = account.refusedPlaylists.get(playlistId);
        if (refusal !== undefined) return this.tracksAfterRefusal(host, playlistId, refusal, options?.offset, limit);

        const query = new URLSearchParams();
        if (limit !== undefined) query.set('limit', String(limit));
        if (options?.offset !== undefined) query.set('offset', String(options.offset));

        const suffix = query.size > 0 ? `?${query.toString()}` : '';
        const path = `playlists/${encodeURIComponent(playlistId)}/items${suffix}`;

        try {
            const page = await this.getApi().makeRequest<SpotifyPage<SpotifyPlaylistedItem> | undefined>('GET', path);

            // `item` is the new key and `track` the deprecated one; both are read
            // so this works either side of the rename.
            return {
                items: toProviderTracks((page?.items ?? []).map(row => row.item ?? row.track)),
                hasMore: hasMoreAfter(page, limit),
            };
        } catch (error) {
            if (!(error instanceof SpotifyRequestError) || error.status !== 403) throw error;

            // Spotify refusing a playlist this account neither owns nor collaborates on, which is
            // most of what `GET /me/playlists` returns. The station's own fetcher holds the
            // streaming client's session and is not bound by that rule, so it is asked next.
            account.refusedPlaylists.set(playlistId, error);
            // Spotify's own words, once per playlist per connection. This line used to be at debug
            // and carry no reason at all, so an operator whose fetcher then failed too had no way to
            // learn why the Web API refused a playlist they believed was theirs.
            host.logger.info('spotify will not share this playlist; asking the station fetcher', { playlist: playlistId, error: error.message });

            return await this.tracksAfterRefusal(host, playlistId, error, options?.offset, limit);
        }
    }

    /**
     * One page of a playlist the Web API has refused, from the station's own fetcher.
     *
     * Either failure alone hides half the story. A fetcher failure reported on its own reads as the
     * fetcher being the problem ("holding off after a failed login"), when the reason the fetcher was
     * asked at all is a refusal the operator may be able to fix on Spotify's side; the refusal on its
     * own says the account may not read a playlist the fetcher could have read. So a fetcher that
     * fails is reported with Spotify's refusal beside it, classified as the fetcher's failure, since
     * that is the one a retry might end.
     */
    private async tracksAfterRefusal(
        host: PluginHost,
        playlistId: string,
        refusal: SpotifyRequestError,
        offset?: number,
        limit?: number,
    ): Promise<ProviderPage<ProviderTrack>> {
        try {
            return await this.tracksFromFetcher(host, playlistId, offset, limit);
        } catch (fetcherError) {
            // A station with no fetcher configured is reported as the refusal it started as: it
            // behaves exactly as it did before this path existed, on every page and not just the first.
            if (fetcherError instanceof NoFetcherHere) throw refusal;
            throw fetcherFailedToo(refusal, fetcherError);
        }
    }

    /**
     * The artists this account plays most over `timeRange`, most played first.
     *
     * One page, and the one the endpoint's own ceiling allows. Nothing asks for more: the host wants
     * who the account listens to, and the fiftieth artist of a ranking is already a weak claim.
     */
    async getTopArtists(timeRange: ProfileTimeRange, options?: GetTopArtistsOptions): Promise<ProviderArtist[]> {
        const limit = clampLimit(options?.limit) ?? SPOTIFY_TOP_TRACKS_MAX;
        const query = new URLSearchParams({ time_range: SPOTIFY_TIME_RANGES[timeRange], limit: String(limit) });
        const page = await this.getApi().makeRequest<{ items?: (SpotifyTopArtist | null)[] }>('GET', `me/top/artists?${query.toString()}`);

        const artists: ProviderArtist[] = [];
        for (const item of page?.items ?? []) {
            const mapped = mapArtist(item);
            if (mapped) artists.push(mapped);
        }
        return artists;
    }

    /**
     * The account's latest plays, newest first. One page, and the most the endpoint allows: the host
     * wants what was on lately, and older plays have already stopped being that.
     */
    async getRecentPlays(options?: GetRecentPlaysOptions): Promise<ProviderPlay[]> {
        const limit = clampLimit(options?.limit) ?? SPOTIFY_RECENT_PLAYS_MAX;
        const page = await this.getApi().makeRequest<{ items?: (SpotifyPlayHistory | null)[] }>('GET', `me/player/recently-played?limit=${limit}`);

        const plays: ProviderPlay[] = [];
        for (const row of page?.items ?? []) {
            const mapped = mapPlay(row);
            if (mapped) plays.push(mapped);
        }
        return plays;
    }

    /**
     * One page of the account's ranking over `timeRange`, best first.
     *
     * Stops at {@link SPOTIFY_TOP_TRACKS_MAX} without asking: Spotify states no ceiling on `offset` for
     * this endpoint, so a page reaching the end says it is the last whatever `next` claims, and one past
     * it answers empty here rather than spending a call whose refusal would fail a whole library walk.
     */
    private async topTracks(timeRange: string, offset = 0, limit: number = SPOTIFY_TOP_TRACKS_MAX): Promise<ProviderPage<ProviderTrack>> {
        const remaining = SPOTIFY_TOP_TRACKS_MAX - offset;
        if (remaining <= 0) return { items: [], hasMore: false };

        const query = new URLSearchParams({ time_range: timeRange, limit: String(Math.min(limit, remaining)), offset: String(offset) });
        const page = await this.getApi().makeRequest<SpotifyPage<Parameters<typeof mapTrack>[0]> | undefined>(
            'GET',
            `me/top/tracks?${query.toString()}`,
        );
        return { items: toProviderTracks(page?.items ?? []), hasMore: remaining > limit && hasMoreAfter(page, limit) };
    }

    /** One page of the account's saved tracks, most recently saved first. */
    private async savedTracks(offset = 0, limit: number = SPOTIFY_TOP_TRACKS_MAX): Promise<ProviderPage<ProviderTrack>> {
        const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
        const page = await this.getApi().makeRequest<SpotifyPage<SpotifyPlaylistedItem> | undefined>('GET', `me/tracks?${query.toString()}`);
        return { items: toProviderTracks((page?.items ?? []).map(row => row.track)), hasMore: hasMoreAfter(page, limit) };
    }

    /**
     * One page of a playlist from the station's own fetcher.
     *
     * Throws {@link NoFetcherHere} rather than answering an empty page when there is no fetcher, because
     * an empty last page is how a caller learns it has reached the end of a playlist: answering one here
     * would turn "this station cannot read it" into "this playlist is empty", which the catalog
     * would believe.
     *
     * The fetcher leaves nothing out of a page, so here a short one really is the last.
     */
    private async tracksFromFetcher(host: PluginHost, playlistId: string, offset?: number, limit?: number): Promise<ProviderPage<ProviderTrack>> {
        const tracks = await host.trackFetcher.playlistTracks({ playlistId, offset, limit });
        if (!tracks) throw new NoFetcherHere();
        return { items: tracks, hasMore: hasMoreAfter({ items: tracks }, limit) };
    }

    /**
     * A URL the player can fetch this track from.
     *
     * Spotify's audio is the case `host.trackFetcher` exists for: the tracks
     * come off the CDN encrypted, so there is no Spotify URL to mint at all.
     * They are fetched by a separate binary running beside Liquidsoap that
     * speaks Spotify's own protocol, and what it needs from this plugin is a
     * login. So the session goes out through the host, which hands it to that
     * binary and signs a URL on it; the account, the refresh and the vault stay
     * here, and the credentials are never stored on the way past.
     *
     * `undefined` rather than a throw at every step where the answer is "not
     * yet": unconfigured, unauthorised, or a station whose stream half was never
     * set up. All three are ordinary states — the running order simply skips the
     * item — and none of them is worth counting against the plugin's health.
     */
    async resolveStreamUrl(trackId: string): Promise<ProviderStream | undefined> {
        const host = this.host;

        if (!this.clientId || !this.auth) return undefined;

        const tokens = await this.auth.sessionTokens();
        if (!tokens) return undefined;

        // The account id, which is what librespot logs in with. Not cheap to guess
        // at: without it the accesspoint rejects the token, so this one failure is
        // worth reporting rather than swallowing the way the playlist path does.
        const username = await this.getCurrentUserId();
        if (!username) return undefined;

        return host.trackFetcher.serve({
            trackId,
            session: { username, accessToken: tokens.accessToken, expiresAt: tokens.expiresAt },
        });
    }

    /**
     * The connected account's id, or `undefined` if asking for it fails.
     *
     * Deliberately swallows: this is only used to decide whether a playlist is
     * worth offering, and failing the whole listing because the profile call
     * blipped would be a worse answer than a listing whose playlists are
     * unmarked. `mapPlaylist` treats a missing id as "no opinion".
     */
    private async getCurrentUserId(): Promise<string | undefined> {
        const host = this.host;
        const account = this.account;

        if (account.userId !== undefined) return account.userId;

        try {
            const profile = await this.getApi().currentUser.profile();
            account.userId = profile.id;
            // Once per connection, which is what the cache above already buys: this is reached on
            // the first listing or the first fetch and not again until a reload or a reconnect. An operator who
            // never opens the settings card still gets told, in the plugin's own log.
            const advisory = explicitFilterNotice(profile);
            if (advisory !== undefined) host.logger.warn(advisory);
            return profile.id;
        } catch (error) {
            host.logger.warn('could not resolve the Spotify account id; playlist permissions will be left unreported', {
                error: errorText(error),
            });
            return undefined;
        }
    }

    // --- steer ---------------------------------------------------------------

    /**
     * Queues tracks in order. Unlike `play`/`pause`/`skip`, this doesn't route
     * through `withDevice`: that retries the whole action on a 404, which
     * here would re-queue the tracks that already landed before a later
     * track's stale device id 404'd. The retry boundary instead sits inside
     * the loop, resuming at the failing track, and the freshly resolved
     * device id is reused for whatever tracks remain rather than re-resolved
     * per track.
     */
    async enqueue(trackIds: string[]): Promise<void> {
        let deviceId = await this.resolveDeviceId(false);
        let hasRetried = false;

        for (const trackId of trackIds) {
            try {
                await this.queueTrack(trackId, deviceId);
                continue;
            } catch (error) {
                if (!this.isNoActiveDevice(error)) throw error;
                if (hasRetried) throw new PluginError(NO_ACTIVE_DEVICE_MESSAGE, { cause: error }).withCode('unavailable');
                if (!this.deviceName) throw new PluginError(NO_ACTIVE_DEVICE_MESSAGE, { cause: error }).withCode('unavailable');
            }

            hasRetried = true;
            deviceId = await this.resolveDeviceId(true);
            try {
                await this.queueTrack(trackId, deviceId);
            } catch (retryError) {
                if (this.isNoActiveDevice(retryError)) throw new PluginError(NO_ACTIVE_DEVICE_MESSAGE, { cause: retryError }).withCode('unavailable');
                throw retryError;
            }
        }
    }

    private async queueTrack(trackId: string, deviceId: string): Promise<void> {
        await this.getApi().player.addItemToPlaybackQueue(`spotify:track:${trackId}`, deviceId);
    }

    async play(trackId?: string): Promise<void> {
        await this.withDevice(deviceId =>
            this.getApi().player.startResumePlayback(deviceId, undefined, trackId ? [`spotify:track:${trackId}`] : undefined),
        );
    }

    async pause(): Promise<void> {
        await this.withDevice(deviceId => this.getApi().player.pausePlayback(deviceId));
    }

    async skip(): Promise<void> {
        await this.withDevice(deviceId => this.getApi().player.skipToNext(deviceId));
    }

    async getPlaybackState(): Promise<PlaybackState> {
        // A 204 (nothing playing) deserializes to `null` on the SDK side,
        // despite the SDK's own return type claiming otherwise.
        const state = await this.getApi().player.getPlaybackState();
        if (!state) return { status: 'stopped' };
        return mapPlaybackState(state);
    }

    // --- device resolution ---------------------------------------------------

    /**
     * Runs `action` against the resolved device id. A 404 means the id was
     * stale or nothing was ever resolved: with `deviceName` configured, that's
     * worth one re-resolve-and-retry, since Spotify Connect device ids churn.
     * With `deviceName` unset, or once the retry also 404s, there is no
     * device left to fall back on.
     */
    private async withDevice<T>(action: (deviceId: string) => Promise<T>): Promise<T> {
        const deviceId = await this.resolveDeviceId(false);

        try {
            return await action(deviceId);
        } catch (error) {
            if (!this.isNoActiveDevice(error)) throw error;
            if (!this.deviceName) throw new PluginError(NO_ACTIVE_DEVICE_MESSAGE, { cause: error }).withCode('unavailable');

            const retryDeviceId = await this.resolveDeviceId(true);
            try {
                return await action(retryDeviceId);
            } catch (retryError) {
                if (this.isNoActiveDevice(retryError)) throw new PluginError(NO_ACTIVE_DEVICE_MESSAGE, { cause: retryError }).withCode('unavailable');
                throw retryError;
            }
        }
    }

    private isNoActiveDevice(error: unknown): error is SpotifyRequestError {
        return error instanceof SpotifyRequestError && error.status === 404;
    }

    /** The device id to steer, or `''` for "whatever device is currently active". */
    private async resolveDeviceId(forceRefresh: boolean): Promise<string> {
        if (!this.deviceName) return '';

        const account = this.account;
        if (!forceRefresh && account.deviceId && account.deviceId.expiresAt > Date.now()) {
            return account.deviceId.id;
        }

        const deviceName = this.deviceName;
        const { devices } = await this.getApi().player.getAvailableDevices();
        const match = devices.find(device => device.id && device.name.toLowerCase() === deviceName.toLowerCase());
        if (!match?.id) throw new PluginError(NO_ACTIVE_DEVICE_MESSAGE).withCode('unavailable');

        account.deviceId = { id: match.id, expiresAt: Date.now() + DEVICE_ID_CACHE_TTL_MS };
        return match.id;
    }

    // --- plumbing ----------------------------------------------------------

    private requireAuth(): HostVaultAuthStrategy {
        if (!this.auth) throw new PluginError('SpotifyPlugin was used before init() or after dispose()').withCode('internal');
        return this.auth;
    }

    private getApi(): SpotifyApi {
        if (this.api) return this.api;

        const auth = this.requireAuth();
        this.api = new SpotifyApi(auth, {
            fetch: createHostFetch(this.host, auth.getBearer, auth.forceRefresh),
            responseValidator: new SpotifyResponseValidator(),
        });
        return this.api;
    }
}

/**
 * This station has no track fetcher, as something the playlist path can catch.
 *
 * Its own type rather than a sentinel value: the caller has to tell it apart from a fetcher that
 * tried and failed, and it is never allowed to escape the plugin — `getPlaylistTracks` answers the
 * provider's own 403 instead, which is what the station has always seen for these playlists.
 */
class NoFetcherHere extends Error {}

/**
 * The station fetcher's failure, with the Web API's refusal that sent the plugin to it.
 *
 * Classified exactly as the fetcher's failure was (`upstream`, retryable, any retry advice), so the
 * host's breaker treats it as it always has. Only the message changes.
 */
function fetcherFailedToo(refusal: SpotifyRequestError, fetcherError: unknown): PluginError {
    const failure = toPluginError(fetcherError, 'upstream');
    const combined = new PluginError(
        `Spotify refused this playlist (${refusal.message}), and the station's track fetcher could not read it either: ${errorText(fetcherError)}`,
        { cause: fetcherError },
    ).withCode(failure.code);
    combined.retryable = failure.retryable;
    if (failure.retryAfterMs !== undefined) combined.retryAfterMs = failure.retryAfterMs;
    return combined;
}
