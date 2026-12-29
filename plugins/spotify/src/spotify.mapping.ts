import type { MaxInt } from '@spotify/web-api-ts-sdk';
import type {
    PlaybackState,
    ProfileTimeRange,
    ProviderArtist,
    ProviderPlaylist,
    ProviderPlaylistPermission,
    ProviderPlay,
    ProviderTrack,
    SearchTracksOptions,
} from '@deadair/plugin-sdk';
import { plainText } from '@deadair/plugin-sdk';

/**
 * The SDK's own `Track` / `PlaylistedTrack` / `PlaybackState` types declare their
 * fields non-optional, but Spotify's responses really do contain nulls, episodes and
 * partial payloads. These locally narrowed, all-optional shapes are the defensive
 * input the mapping functions below actually rely on.
 */
interface SpotifyImage {
    url?: string;
    width?: number;
    height?: number;
}

interface SpotifyArtist {
    name?: string;
}

interface SpotifyAlbum {
    name?: string;
    images?: SpotifyImage[];
    /**
     * `YYYY`, `YYYY-MM` or `YYYY-MM-DD`, depending on `release_date_precision`.
     *
     * Present on the simplified album object too, which is the one nested inside every track, so
     * this is available on a playlist walk and a search alike rather than only on a full album
     * fetch. See {@link releaseYear} for why only the first four characters are read.
     */
    release_date?: string;
}

interface SpotifyTrack {
    id?: string;
    name?: string;
    artists?: SpotifyArtist[];
    album?: SpotifyAlbum;
    duration_ms?: number;
    /** Where it sits on its album, from 1 within its disc. On full and simplified track objects alike. */
    track_number?: number;
    disc_number?: number;
    external_ids?: { isrc?: string };
    /**
     * Spotify's own 0-100 ranking. Present on a full track object, which is what search and
     * top-tracks return; ABSENT on the simplified ones inside an album, which is why the mapping
     * below treats a missing value as "no opinion" rather than as unpopular.
     */
    popularity?: number;
    /**
     * Spotify's own parental advisory marking. Like {@link SpotifyTrack.popularity} it is present
     * on a full track object and absent from the simplified ones, which is why the mapping below
     * reads a non-boolean as "did not say" rather than as clean.
     */
    explicit?: boolean;
}

/**
 * `items` is the February 2026 name for what used to be `tracks`; the old key
 * is still populated but documented as deprecated, so both are read and
 * `items` wins. Same story one level down in {@link SpotifyPlaylistedItem}.
 */
interface SpotifyPlaylist {
    id?: string;
    name?: string;
    description?: string;
    images?: SpotifyImage[];
    items?: { total?: number };
    tracks?: { total?: number };
    owner?: { id?: string };
    collaborative?: boolean;
    /** Spotify's id for this version of the playlist, new whenever its items change. On the listing's rows too. */
    snapshot_id?: string;
}

/**
 * One row of a playlist listing. `track` is the pre-2026 key for `item` and is
 * marked deprecated on the current reference; reading `item` first means the
 * day `track` stops being sent is a non-event.
 *
 * This one is worth being careful about: `mapTrack` answers `undefined` for
 * anything falsy and `toProviderTracks` drops those without complaint, so
 * reading only the key that went away would not throw. It would quietly hand
 * back empty playlists.
 */
export interface SpotifyPlaylistedItem {
    item?: SpotifyTrack | null;
    track?: SpotifyTrack | null;
}

/**
 * The half of `GET /me` this file reads. All-optional for the reason the other shapes here are:
 * the SDK declares `explicit_content` non-optional and the responses do not always agree.
 */
export interface SpotifyUserProfile {
    explicit_content?: { filter_enabled?: boolean; filter_locked?: boolean };
}

interface SpotifyPlaybackStateItem {
    id?: string;
    duration_ms?: number;
}

interface SpotifyPlaybackState {
    is_playing?: boolean;
    progress_ms?: number;
    item?: SpotifyPlaybackStateItem;
}

/** Spotify returns images widest-first; the first one is the best artwork available. */
function pickArtwork(images?: SpotifyImage[]): string | undefined {
    return images?.[0]?.url;
}

/**
 * The year off a Spotify release date, or nothing.
 *
 * The first four characters and no date parsing at all, which is deliberate on both counts.
 * `release_date` is a PARTIAL date by design — `release_date_precision` says whether it is a year, a
 * month or a day — so `new Date('1973')` is a value with eleven months of precision it never had,
 * and one that shifts across a timezone at that. A year is the only part every precision agrees on.
 *
 * What this year MEANS is the release Spotify carries rather than the recording, so a remaster is
 * dated by its reissue. That is a real limit and the right one to accept here: the host fills the
 * column only when it is blank, so a source that knows the difference still wins, and a decade filter
 * with most of a library dated approximately beats one with almost none dated at all.
 */
function releaseYear(releaseDate: string | undefined): number | undefined {
    if (typeof releaseDate !== 'string' || releaseDate.length < 4) return undefined;

    const parsed = Number(releaseDate.slice(0, 4));
    return Number.isInteger(parsed) && parsed >= YEAR_MIN && parsed <= YEAR_MAX ? parsed : undefined;
}

/**
 * A Spotify item is only a usable {@link ProviderTrack} once it has an id and
 * a title. Playlists can contain nulls (removed tracks) and episodes, so this
 * returns `undefined` rather than fabricating a half-empty track.
 */
export function mapTrack(track: SpotifyTrack | null | undefined): ProviderTrack | undefined {
    if (!track?.id || !track.name) return undefined;

    return {
        id: track.id,
        title: track.name,
        artists: (track.artists ?? []).map(artist => artist.name).filter((name): name is string => typeof name === 'string' && name.length > 0),
        album: track.album?.name,
        durationMs: track.duration_ms,
        isrc: track.external_ids?.isrc,
        artworkUrl: pickArtwork(track.album?.images),
        // Carried rather than dropped, and only when it is a real reading: a caller ordering by it
        // must be able to tell "Spotify says this is obscure" from "Spotify did not say".
        ...(isRanking(track.popularity) ? { popularity: track.popularity } : {}),
        // Absent rather than null when Spotify gave no date, because the host reads an unknown year
        // as eligible for any period and a zero would read as 1900.
        ...(releaseYear(track.album?.release_date) === undefined ? {} : { year: releaseYear(track.album?.release_date) }),
        // Only when Spotify actually said. A simplified track object carries no `explicit` at all,
        // and reading a missing field as `false` would report every album cut as clean — which is
        // the one mistake a clean-only station cannot survive, since it would be told the record
        // was vouched for.
        ...(typeof track.explicit === 'boolean' ? { advisory: track.explicit ? ('explicit' as const) : ('clean' as const) } : {}),
        ...(isPosition(track.track_number) ? { trackNumber: track.track_number } : {}),
        ...(isPosition(track.disc_number) ? { discNumber: track.disc_number } : {}),
    };
}

/** A track or disc number worth passing on: a whole number from 1. */
const isPosition = (value: number | undefined): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0 && value < 1000;

/**
 * The account every playlist Spotify makes itself is owned by: the editorial lists, and the ones it
 * generates for this account (Discover Weekly, the Daily Mixes, Release Radar). One comparison
 * catches the whole kind, including whatever Spotify starts making next, with no list of names to
 * keep up to date.
 */
export const SPOTIFY_EDITORIAL_OWNER_ID = 'spotify';

export function mapPlaylist(playlist: SpotifyPlaylist | null | undefined, currentUserId?: string): ProviderPlaylist | undefined {
    if (!playlist?.id || !playlist.name) return undefined;

    return {
        id: playlist.id,
        name: playlist.name,
        // Spotify sends a description as HTML: entities escaped (`Synthwave &#x2F; Retrowave`) and links
        // to other playlists as anchors. Every reader of it wants words, so it is made plain here once
        // rather than by each client, which is where the escapes were reaching a listener's screen.
        description: playlist.description ? plainText(playlist.description) : undefined,
        trackCount: playlist.items?.total ?? playlist.tracks?.total,
        artworkUrl: pickArtwork(playlist.images),
        permissions: playlistPermissions(playlist, currentUserId),
        // Only when it is true. The SDK reads absent as "did not say", and a `false` on every
        // playlist a person made would be a claim this mapping has no better grounds for.
        ...(playlist.owner?.id === SPOTIFY_EDITORIAL_OWNER_ID ? { madeByProvider: true } : {}),
        // What lets the library sync leave an unchanged playlist alone instead of reading all of it
        // every hour, which is what spends an app's whole allowance.
        ...(playlist.snapshot_id ? { revision: playlist.snapshot_id } : {}),
    };
}

/** Each profile window, in Spotify's words for it. */
export const SPOTIFY_TIME_RANGES: Readonly<Record<ProfileTimeRange, string>> = { short: 'short_term', medium: 'medium_term', long: 'long_term' };

/** One row of `GET /me/top/artists`, as far as anything here reads it. */
export interface SpotifyTopArtist {
    id?: string;
    name?: string;
    genres?: string[];
}

/**
 * An artist as the SDK carries one, or `undefined` for a row with no id or name.
 *
 * `genres` is left off when Spotify sent none, which it does for plenty of real artists: an empty
 * list on the wire says Spotify has no words for them, not that they have no style.
 */
export function mapArtist(artist: SpotifyTopArtist | null | undefined): ProviderArtist | undefined {
    if (!artist?.id || !artist.name) return undefined;

    const genres = (artist.genres ?? []).filter(genre => typeof genre === 'string' && genre.length > 0);
    return { id: artist.id, name: artist.name, ...(genres.length > 0 ? { genres } : {}) };
}

/** The id of the account's saved tracks in a listing. */
export const SPOTIFY_SAVED_TRACKS_ID = 'saved';

/** How much of a `GET /me/top/tracks` ranking is read. One full page, the most the endpoint hands over in a call. */
export const SPOTIFY_TOP_TRACKS_MAX = 50;

/** The endpoint's own ceiling on one page of `me/player/recently-played`. */
export const SPOTIFY_RECENT_PLAYS_MAX = 50;

/** Each window `GET /me/top/tracks` ranks over, by the id it has in a listing. */
const SPOTIFY_TOP_RANGES: Readonly<Record<string, string>> = {
    'top:short_term': 'short_term',
    'top:medium_term': 'medium_term',
    'top:long_term': 'long_term',
};

/**
 * The `time_range` a listing id asks for, or `undefined` for any other playlist.
 *
 * A real Spotify id is 22 base-62 characters, so neither these nor {@link SPOTIFY_SAVED_TRACKS_ID}
 * can name a real playlist.
 */
export function spotifyTopRange(playlistId: string): string | undefined {
    return Object.hasOwn(SPOTIFY_TOP_RANGES, playlistId) ? SPOTIFY_TOP_RANGES[playlistId] : undefined;
}

/**
 * The account's top and saved tracks, as entries in its playlist listing.
 *
 * They are not playlists, and this is the small untruth that lets them reach the catalog, the
 * Library page and an air button through the path every playlist already takes. The top lists are
 * `madeByProvider` because Spotify computes them; saved tracks are not, because the person chose
 * each one. No `trackCount`: Spotify would need one more call per entry on every listing to say.
 */
export const SPOTIFY_ACCOUNT_LISTS: readonly ProviderPlaylist[] = [
    { id: 'top:short_term', name: 'Your top tracks: recent weeks', permissions: ['read'], madeByProvider: true },
    { id: 'top:medium_term', name: 'Your top tracks: recent months', permissions: ['read'], madeByProvider: true },
    { id: 'top:long_term', name: 'Your top tracks: past year', permissions: ['read'], madeByProvider: true },
    { id: SPOTIFY_SAVED_TRACKS_ID, name: 'Your saved tracks', permissions: ['read'] },
];

/**
 * What this station can do with the playlist's items.
 *
 * Since February 2026 the Web API limits both reading and modifying items to
 * playlists the account owns or collaborates on; everything else answers 403 by
 * design. A listing is full of the other kind, because `GET /me/playlists`
 * returns what the account *follows*: editorial playlists, Daily Mix, Discover
 * Weekly, friends' playlists.
 *
 * **`read` and `edit` no longer travel together, and the reason is the
 * fetcher.** The station's track fetcher holds the streaming client's own
 * session rather than a developer app's, and that session can read a followed
 * playlist perfectly well — so `getPlaylistTracks` falls back to it and every
 * playlist here is readable. Modifying one still is not: there is no way round
 * ownership for a write, and nothing should offer it. The two being separate
 * values is what makes that sayable.
 *
 * `read` is reported whether or not this station has a fetcher configured. A
 * Spotify station without one cannot air anything at all, so the alternative is
 * hiding a playlist from an install whose whole Spotify half is unbuilt, and a
 * read that then fails is a provider failure reported like any other rather
 * than a playlist that quietly does not exist.
 *
 * `collaborative` counts even though it only says the playlist accepts
 * collaborators rather than that this account is one. That errs permissive on
 * purpose: the cost of being wrong is one handled 403, whereas being wrong the
 * other way withholds an `edit` the account really has.
 *
 * Answers `undefined`, not a list, when the owner or the account id is unknown.
 * Those are different claims: a list is what Spotify permits, while `undefined`
 * says we never found out, and the host reads the second as "no reason to think
 * otherwise" rather than as a refusal.
 */
function playlistPermissions(playlist: SpotifyPlaylist, currentUserId?: string): ProviderPlaylistPermission[] | undefined {
    if (playlist.collaborative) return ['read', 'edit'];
    if (!currentUserId || !playlist.owner?.id) return undefined;
    return playlist.owner.id === currentUserId ? ['read', 'edit'] : ['read'];
}

/**
 * The account-level explicit filter, as a sentence for the operator, or nothing to say.
 *
 * A decision made ABOVE the station: the account holder turned explicit content off, and no
 * setting on this end overrides it. It costs nothing to read — `user-read-private` is already
 * requested and the profile is already fetched for the account id — and it is the only way an
 * operator finds out, because the failure it causes is mute. An explicit record that will not serve
 * simply fails, four consecutive times, and `TrackAudioService` benches the binding with nothing in
 * the log connecting that to a checkbox in somebody's Spotify settings.
 *
 * **Reported, never enforced.** The station's audio does not come off the Web API, so whether this
 * filter binds on the fetch path is not something this plugin can observe. Hence "may refuse": the
 * sentence names the setting and lets the operator draw the conclusion, rather than marking copies
 * unplayable on a guess.
 *
 * `filter_locked` earns its place by changing the ADVICE rather than the fact. Unlocked, the
 * operator can go and turn it off. Locked — a managed or family account — they cannot, and the
 * station's own `clean-only` policy is the only setting that will not spend every hour fighting it.
 *
 * Narrowed defensively despite the SDK typing `explicit_content` as required, for the reason stated
 * at the top of this file: these responses really do arrive partial.
 */
export function explicitFilterNotice(profile: SpotifyUserProfile | null | undefined): string | undefined {
    if (profile?.explicit_content?.filter_enabled !== true) return undefined;

    return profile.explicit_content.filter_locked === true
        ? 'This account has explicit content turned off and locked, so it may refuse to serve explicit records. It cannot be changed from here; set the station to clean-only if you want it to stop choosing them.'
        : 'This account has explicit content turned off, so it may refuse to serve explicit records. Change it in your Spotify account settings, or set the station to clean-only.';
}

/** One row of `GET /me/player/recently-played`. Every field is narrowed, for the reason at the top of this file. */
export interface SpotifyPlayHistory {
    track?: SpotifyTrack | null;
    played_at?: string;
}

/** One play, or `undefined` for a row with no usable record or no time. */
export function mapPlay(row: SpotifyPlayHistory | null | undefined): ProviderPlay | undefined {
    const track = mapTrack(row?.track);
    if (!track || !row?.played_at) return undefined;

    return { track, playedAt: row.played_at };
}

/**
 * What a connection granted before the station asked for more should do about it, or nothing to say.
 *
 * Appended to a connection that really is fine, like {@link explicitFilterNotice}: everything it was
 * already allowed to do still works, and the one read it lacks fails by itself.
 */
export function missingGrantNotice(missing: readonly string[]): string | undefined {
    if (missing.length === 0) return undefined;

    return `This connection was granted before the station asked for ${missing.join(', ')}. Reconnect Spotify to allow it. Everything else keeps working until you do.`;
}

/**
 * Maps a playback snapshot to a {@link PlaybackState}. The 204-no-content case (nothing
 * playing) deserializes to `null` on the SDK side, so the caller handles that before
 * reaching here; this stays total for a missing/undefined `item` on whatever it is
 * given.
 */
export function mapPlaybackState(state: SpotifyPlaybackState): PlaybackState {
    return {
        status: state.is_playing ? 'playing' : 'paused',
        trackId: state.item?.id,
        positionMs: state.progress_ms,
        durationMs: state.item?.duration_ms,
    };
}

/**
 * The SDK types `limit` as `MaxInt<50>` — a 0-50 numeric union, not `number` — so any
 * caller-supplied limit has to be clamped and cast before it can be passed through.
 * This and {@link clampSearchLimit} are the only cast sites; nothing else in the
 * plugin casts to `MaxInt<50>`.
 *
 * 50 is right for the paged endpoints this plugin reads — `/me/playlists`,
 * `/playlists/{id}/items` — and wrong for search. See {@link clampSearchLimit}.
 */
export function clampLimit(limit: number | undefined): MaxInt<50> | undefined {
    if (limit === undefined) return undefined;
    const clamped = Math.min(50, Math.max(1, Math.trunc(limit)));
    return clamped as MaxInt<50>;
}

/**
 * Search's own ceiling, which February 2026 cut to 10 while leaving every other
 * paged endpoint at 50. Asking for 11 is a 400, not a silent trim.
 */
const SEARCH_LIMIT_MAX = 10;

/**
 * What search asks for when the caller does not say.
 *
 * Deliberately NOT "send nothing and take Spotify's default": that default went
 * from 20 to 5 in the same round, silently, and the depth of a search is how much
 * of the library a writer is allowed to name. Pinning it here means the next time
 * Spotify moves the default this plugin does not quietly follow.
 */
const SEARCH_LIMIT_DEFAULT = SEARCH_LIMIT_MAX;

/** Search stops paging at 1000, unlike `/me/playlists`, which goes to 100,000. */
export const SEARCH_OFFSET_MAX = 1000;

/**
 * The most records one {@link MusicProviderCatalog.searchTracks} call will collect, across pages.
 *
 * A bound on the paging rather than on the answer. `SEARCH_LIMIT_MAX` being 10 means a caller asking
 * for 25 costs three round trips, and without a ceiling here a caller asking for 500 would quietly
 * spend fifty — on an API whose rate limit is the one thing this plugin is most careful about. Fifty
 * is twice the deepest ask the station actually makes (`CatalogSearchTool.MAX_RESULTS`), so it is a
 * runaway guard rather than a working limit.
 */
const SEARCH_TOTAL_MAX = 50;

/**
 * {@link clampLimit} for `GET /search`, which since February 2026 caps `limit` at
 * 10 with a default of 5.
 *
 * Separate from `clampLimit` rather than replacing it: lowering the shared clamp
 * would halve playlist paging for a rule that applies to one endpoint. Returns
 * `MaxInt<50>` because that is still how the SDK types the parameter; the value
 * inside it is never above {@link SEARCH_LIMIT_MAX}.
 */
export function clampSearchLimit(limit: number | undefined): MaxInt<50> {
    if (limit === undefined) return SEARCH_LIMIT_DEFAULT as MaxInt<50>;
    const clamped = Math.min(SEARCH_LIMIT_MAX, Math.max(1, Math.trunc(limit)));
    return clamped as MaxInt<50>;
}

/**
 * The caller's free text plus Spotify's own field filters, as one `q`.
 *
 * Spotify's search is a text match against titles and artist names, so a station's brief handed
 * straight over comes back as records with those words in the title. `year:` is a different axis and
 * the only way to ask the question the caller meant. The SDK keeps the filters structured and
 * provider-neutral precisely so this translation lives here, in the one plugin that knows this
 * dialect — the host never learns it, the same way it never learns a speech engine's knobs.
 *
 * **There is no `genre:` here, and its absence is a fix rather than an omission.** It went onto
 * every track search for as long as this function existed, and measured against the real API it does
 * not narrow one, it destroys it: `Snoop Dogg genre:"hip hop"` answered with NOTHING for an artist
 * the account can certainly play, and `Dr Dre genre:"hip hop"` answered with ten records by nobody
 * of that name. With no text at all it returned the same two dozen obscure recordings whatever year
 * range came with it. A model narrowing exactly as it had been told to was getting junk or silence,
 * and the station could not tell either from a thin catalogue. Nothing here replaces it: the style
 * is the MODEL's to turn into artist names, which is the one search this account is demonstrably
 * good at. See `CatalogSearchTool`.
 *
 * A year range is `year:1955-1965`, and either end alone is `year:1955` (Spotify reads a bare year as
 * that year, so an open-ended `yearFrom` is expressed by ranging it to the other bound rather than
 * left dangling).
 */
export function buildSearchQuery(query: string, options: SearchTracksOptions | undefined): string {
    const parts = [query.trim()];

    const from = year(options?.yearFrom);
    const to = year(options?.yearTo);
    if (from !== undefined && to !== undefined) parts.push(`year:${Math.min(from, to)}-${Math.max(from, to)}`);
    else if (from !== undefined) parts.push(`year:${from}-${YEAR_MAX}`);
    else if (to !== undefined) parts.push(`year:${YEAR_MIN}-${to}`);

    return parts.filter(part => part.length > 0).join(' ');
}

/** The bounds an open-ended year range is closed against. Recorded music starts well inside these. */
const YEAR_MIN = 1900;
const YEAR_MAX = 2100;

/** A usable four-digit year, or nothing. A caller's zero or NaN is not a filter. */
function year(value: number | undefined): number | undefined {
    if (value === undefined || !Number.isFinite(value)) return undefined;
    const rounded = Math.trunc(value);
    return rounded >= YEAR_MIN && rounded <= YEAR_MAX ? rounded : undefined;
}

/** A usable 0-100 ranking. Anything else is Spotify not having said. */
const isRanking = (value: number | undefined): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100;

/** Holds a caller's search offset inside the window Spotify will page over. */
export function clampSearchOffset(offset: number | undefined): number | undefined {
    if (offset === undefined) return undefined;
    return Math.min(SEARCH_OFFSET_MAX, Math.max(0, Math.trunc(offset)));
}

/**
 * How many records a search should collect in TOTAL, across however many requests that takes.
 *
 * The companion to {@link clampSearchLimit} and not a replacement for it: that one is what a single
 * request may ask Spotify for, this is what the caller asked the plugin for. They were the same
 * number for as long as `searchTracks` made one request, and the consequence was that a caller
 * asking for 25 was silently answered with 10 — with nothing in the result saying it had been
 * trimmed, since a short page is also what a genuinely thin search looks like.
 *
 * Undefined means {@link SEARCH_LIMIT_MAX}: one request, which is what a caller that named no limit
 * used to get and the cheapest thing to do for one that does not care.
 */
export function clampSearchTotal(limit: number | undefined): number {
    if (limit === undefined) return SEARCH_LIMIT_MAX;
    return Math.min(SEARCH_TOTAL_MAX, Math.max(1, Math.trunc(limit)));
}

/** A Spotify playlist id: 22 characters of base62. */
const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;

/**
 * The playlist a Spotify link names: `https://open.spotify.com/playlist/<id>` as the share button
 * writes it (with or without an `intl-xx` segment and a `si` query), an embed link, or a
 * `spotify:playlist:<id>` URI. Anything else is not ours.
 */
export function spotifyPlaylistIdFromUrl(url: string): string | undefined {
    const text = url.trim();
    if (text.startsWith('spotify:playlist:')) {
        const id = text.slice('spotify:playlist:'.length);
        return SPOTIFY_ID.test(id) ? id : undefined;
    }

    let parsed: URL;
    try {
        parsed = new URL(text);
    } catch {
        return undefined;
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
    if (parsed.hostname !== 'open.spotify.com' && parsed.hostname !== 'play.spotify.com') return undefined;

    const match = /^\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?(?:embed\/)?playlist\/([^/]+)\/?$/i.exec(parsed.pathname);
    const id = match?.[1];
    return id !== undefined && SPOTIFY_ID.test(id) ? id : undefined;
}
