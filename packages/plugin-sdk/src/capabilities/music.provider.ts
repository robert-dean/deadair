/**
 * The `music-provider` kind. A provider declares any subset of the four
 * sub-capabilities below: `catalog` (it can be searched and browsed), `stream`
 * (it can get the station audio to play), `steer` (it owns its own audio output
 * and takes instructions), and `oauth` (it needs a user to authorise it first).
 * Spotify declares all four; a plain SMB library declares `catalog` and
 * `stream`.
 *
 * Every shape here is JSON-safe. Durations are integers in milliseconds,
 * never `Date` or `Duration` objects.
 */

/** A track as a provider describes it. Deliberately minimal: this is v1 of a public API. */
export interface ProviderTrack {
    /** Provider-scoped identifier. Opaque to the host. */
    id: string;
    title: string;
    /** Ordered, primary artist first. Empty array if the provider genuinely has none. */
    artists: string[];
    album?: string;
    durationMs?: number;
    /** Recording ISRC, when the provider exposes one. The best cross-provider join key. */
    isrc?: string;
    artworkUrl?: string;
    /**
     * The year this record was first released, as the provider reports it.
     *
     * A four-digit year and never a date: what a station asks of a period is which decade a record
     * belongs to, and a provider that knows the month knows it about THIS release rather than about
     * the recording. Precision nobody can trust is worse than none, so the field is as coarse as the
     * question.
     *
     * **A reissue usually still carries the ORIGINAL year, and that was worth measuring rather than
     * assuming.** The pessimistic reading is that a 2011 remaster is dated 2011 by whoever sells it,
     * which would make a period filter quietly useless for exactly the old records it is most wanted
     * for. Measured on this station's own library after one sync: of 63 tracks whose title names a
     * remaster year, 61 came through dated to the original release and 2 to the reissue — `Dazed and
     * Confused - 1990 Remaster` arrived as 1969 and `Paranoid - 2012 - Remaster` as 1970. So the skew
     * is real, rare, and not a reason to distrust the field.
     *
     * Optional, and absent must read as "the provider did not say" rather than as old or new. A host
     * filtering by period has to treat an unknown year as ELIGIBLE: a record whose year nobody
     * recorded is not evidence of the wrong decade, and dropping it would silently shrink a library
     * to whatever happened to be tagged.
     *
     * It exists because the host was throwing this away. Spotify sends `album.release_date` on every
     * search and playlist row and Subsonic sends `year`, while `deadair.tracks.year` was written only
     * by a much later enrichment pass — so a station could not be asked for a period until something
     * else had gone and looked the same records up.
     */
    year?: number;
    /**
     * Where this copy sits on its album: the track number, counted from 1 within its disc.
     *
     * About THIS copy rather than the recording: the same song is track 3 on the album and track 14
     * on a compilation, so a host reads it only against the album this copy names. Optional, and
     * absent means the provider did not say, never "first". What it is for is playing an album in
     * the order it was made.
     */
    trackNumber?: number;
    /** Which disc of a multi-disc album this copy is on, counted from 1. Absent for a single disc, or a provider that did not say. */
    discNumber?: number;
    /**
     * How well known the record is, 0 to 100, when the provider has an opinion.
     *
     * A RANKING and not a fact: providers compute it differently and none of them says how, so the
     * only thing it may be used for is ordering rows from the same search against each other. Never
     * compare it across providers, never show it to a listener, and never gate on a threshold.
     *
     * Optional because most sources have nothing like it — a personal library knows what you own,
     * not what the world plays — and absent must read as "no opinion" rather than as unpopular, or
     * a station with one ranked provider and one unranked would bury the unranked one's whole
     * catalogue.
     *
     * It exists because of a specific failure: asked for "popular rap songs from the USA", the
     * model browsed a genre, got two dozen obscure records back in the provider's own order, and
     * named them. Nothing in the chain could tell a hit from an unknown, so the brief was
     * unservable however well the model behaved. See `CatalogSearchTool`.
     */
    popularity?: number;
    /**
     * The parental advisory this copy carries, when the provider reports one.
     *
     * A LABEL and not a reading of the words. A provider is passing on the marking a release
     * carries; nothing here has looked at a lyric. That is why the field is not called `lyrics`,
     * which stays free for the text itself — a thing a future enrichment source may genuinely fetch,
     * the way `plugins/wikipedia` fetches article prose.
     *
     * It is about LYRICS rather than about LENGTH, which is the other half of the same confusion. A
     * radio edit is a length cut and may still be explicit, so an edit-length preference is a
     * separate axis and belongs in a separate field on the day something needs one. Do not widen
     * this one to carry it.
     *
     * Optional because most sources have nothing like it — a file on a disk carries no marking, and
     * Subsonic has no such field — and absent must read as "the provider did not say" rather than as
     * clean. A host enforcing a clean-only policy has to demand a positive `'clean'`: treating
     * silence as consent is how a station promises something it cannot deliver.
     */
    advisory?: 'explicit' | 'clean';
}

/**
 * What a source will let the connected account do with one playlist's items.
 *
 * Both values are item-scoped, mirroring the endpoint pair they describe
 * (Spotify's `GET` and `PUT /playlists/{id}/items`). Neither says anything
 * about the playlist's own name or description: on Spotify a collaborator may
 * change the items and not the details.
 */
export type ProviderPlaylistPermission =
    /** The source will return this playlist's items. */
    | 'read'
    /** The source will permit modifying this playlist's items. */
    | 'edit';

export interface ProviderPlaylist {
    id: string;
    name: string;
    description?: string;
    /** Number of tracks, when the provider reports it cheaply. */
    trackCount?: number;
    artworkUrl?: string;
    /**
     * What the SOURCE permits for the connected account on this playlist, so
     * the host can avoid offering a call that cannot succeed. Not deadair's own
     * authorization for the requesting actor, which is a separate question
     * asked of the permission model, and not a claim that the plugin implements
     * the action either, which is what the manifest's capabilities declare. All
     * three have to hold before an action is worth offering.
     *
     * Absent and empty mean different things, and the difference matters:
     *
     * - `undefined` — the source did not say. Providers with no such split (most
     *   of them) leave it alone, and a host must read this as "no reason to
     *   think otherwise" rather than hiding the playlist.
     * - `[]` — the source was asked and permits nothing.
     *
     * Spotify populates it because a listing there mixes playlists the account
     * owns with playlists it merely follows, and since the February 2026 Web
     * API changes only the owned half can be read at all.
     */
    permissions?: ProviderPlaylistPermission[];
    /**
     * Whether the SERVICE made this playlist itself rather than a person: an
     * editorial list, or one generated for the account like Discover Weekly or a
     * Daily Mix. A console folds these away so a listing full of what the
     * service pushes at the account does not bury what the operator chose.
     *
     * `true` or absent, never `false`: absent means the provider did not say,
     * and most have no such concept. It is a fact about the playlist and never a
     * reason to leave it out of `listPlaylists`, because a playlist nobody was
     * told about is one the operator cannot find. Report it and let the host
     * decide.
     */
    madeByProvider?: boolean;
    /**
     * The source's own mark for this version of the playlist's CONTENTS, when the listing carries one:
     * Spotify's `snapshot_id`. Opaque to the host, which only asks whether it is the same string as
     * last time, and leaves the playlist's tracks unread when it is.
     *
     * So it must change whenever a track is added, removed or replaced. One that changes for no reason
     * costs a read that was not needed; one that stays put when the tracks moved hides the change from
     * the station for days. Leave it out rather than build one from something weaker, such as the track
     * count, which swapping one record for another does not move. Absent means the playlist is read
     * on every walk.
     */
    revision?: string;
}

/**
 * How far back a listening ranking looks. The provider's own windows, named for what they are rather
 * than in any one service's words: Spotify calls them `short_term`, `medium_term` and `long_term`.
 */
export type ProfileTimeRange = 'short' | 'medium' | 'long';

/** One artist out of the account's listening. */
export interface ProviderArtist {
    /** The provider's id for this artist. */
    id: string;
    name: string;
    /** The provider's style words for this artist. Absent when it did not say, never an empty claim. */
    genres?: string[];
}

export interface GetTopArtistsOptions {
    limit?: number;
}

/** One time the connected account played a record, wherever it was playing. */
export interface ProviderPlay {
    track: ProviderTrack;
    /** When it was played, as ISO-8601. Providers differ on whether that is the start or the end of the play. */
    playedAt: string;
}

export interface GetRecentPlaysOptions {
    limit?: number;
}

/** A playable stream, plus how long the URL stays good for. */
export interface ProviderStream {
    url: string;
    /** Unix epoch millis after which `url` must be re-resolved. */
    expiresAt?: number;
    /** e.g. `audio/mpeg`. */
    mimeType?: string;
    /**
     * How long fetching this URL may reasonably take, in integer milliseconds.
     *
     * Absent means "as fast as a download", which is what every provider here was until now: the
     * station allows 90 seconds and a 320kbps Ogg off the Spotify shim arrives in 664ms. Set it only
     * when that assumption is wrong for a REASON the provider knows and the host cannot guess.
     *
     * The case it exists for is a source that plays in real time rather than transferring: audio
     * that reaches the station by being performed into a capture, where a four-minute record takes
     * four minutes and there is no faster path to it. Left unset, such a source is cut off mid-record
     * by a timeout meant for a download, and the failure looks like an upstream that hung.
     *
     * It is a CEILING and not a promise. The host clamps it to a maximum of its own, and a fetch that
     * finishes sooner costs nothing — so the number to send is how long this may honestly take at
     * worst, not how long it usually takes. Sending a large number for a source that is merely slow
     * buys nothing and delays the retry that would have fixed it.
     */
    fetchBudgetMs?: number;
}

export interface SearchTracksOptions {
    limit?: number;
    offset?: number;
    /**
     * Narrow to records released in a period, inclusive, as four-digit years.
     *
     * Either end may stand alone: `yearFrom` with no `yearTo` is "this year onwards".
     */
    yearFrom?: number;
    yearTo?: number;
}

export interface ListPlaylistsOptions {
    limit?: number;
    offset?: number;
}

export interface GetPlaylistTracksOptions {
    limit?: number;
    offset?: number;
}

/**
 * One page of a longer list, saying for itself whether there is more after it.
 *
 * A bare array says it by its LENGTH: one shorter than the `limit` asked for is the end of the list.
 * That holds only while every row the upstream sent is in the answer, and some cannot be: a removed
 * track with nothing behind it, a file local to one computer, a video in a music playlist. Leaving one
 * out of a full page made it a row short, the host stopped there, and the rest of the playlist was
 * silently never read. Answer with this instead whenever a row may be left out.
 */
export interface ProviderPage<T> {
    /** What this page holds that the station can use. May be empty with more still to come. */
    items: T[];
    /**
     * Whether the UPSTREAM has rows past this page, counted before anything was left out.
     *
     * The host's next `offset` is the last one plus `limit`, whatever `items` holds, so an offset
     * counts upstream rows. Never fill the gap from the next page: the host will ask for that page too,
     * and read those rows twice.
     */
    hasMore: boolean;
}

/** Search and browse. */
export interface MusicProviderCatalog {
    /**
     * Records matching `query`, narrowed by whatever {@link SearchTracksOptions} carries.
     *
     * **A filter you cannot apply means you have nothing to offer for that search — answer `[]`.**
     * Never ignore one and answer as though it had not been asked for. The caller merges several
     * providers into one list and cannot tell which rows honoured a filter, so a provider that
     * quietly drops a period does not degrade the answer, it poisons it: the station asked for
     * records from 1955 and is handed something else with nothing marking it. Declining costs the caller one
     * provider's share of a result set it already treats as partial, which is the cheaper mistake by
     * a wide margin. This is the same reasoning `ProviderTrackLookup` is strict for — a near miss
     * here does not raise an error, it airs the wrong record.
     *
     * `limit` is a TOTAL, not a page size. Page internally if the upstream's own ceiling is lower.
     */
    searchTracks(query: string, options?: SearchTracksOptions): Promise<ProviderTrack[]>;

    /** Resolves to `undefined` when the id is unknown to the provider. */
    getTrack(trackId: string): Promise<ProviderTrack | undefined>;

    /** One page. Answer a {@link ProviderPage} if a row may be left out, since a short bare array ends the walk. */
    listPlaylists(options?: ListPlaylistsOptions): Promise<ProviderPlaylist[] | ProviderPage<ProviderPlaylist>>;

    /** One page, on the same terms as {@link listPlaylists}. */
    getPlaylistTracks(playlistId: string, options?: GetPlaylistTracksOptions): Promise<ProviderTrack[] | ProviderPage<ProviderTrack>>;

    /**
     * The playlist id a link names, when it is a link to one of YOUR playlists, else `undefined`.
     *
     * How an operator imports a playlist the account does not list: they paste the address their
     * browser or app shows, the host asks every catalog provider whose it is, and the first to answer
     * is asked for its tracks through {@link getPlaylistTracks} with the id returned here. So the id
     * must be one that method accepts.
     *
     * A PURE parse: no network, no host, nothing awaited. The host asks every provider about every
     * link, so a provider that is slow or unreachable must not make a link it does not own wait on
     * it, and the answer depends on nothing but the text. Answer `undefined` for anything you are not
     * sure is yours, because the first provider to claim a link wins it.
     *
     * Optional: a provider that leaves it out simply cannot be imported from by link.
     */
    playlistIdFromUrl?(url: string): string | undefined;
}

/**
 * Getting the station actual audio: one method, because it is one job.
 *
 * A provider that cannot answer it plays its own audio and never hands anything
 * over, which is what "steer only" means (a remote Spotify Connect device, say).
 *
 * How the audio reaches the player is the provider's business, not the caller's.
 * Most mint a URL out of their own head. A provider whose audio is reachable
 * only to a process speaking a protocol it does not — Spotify's, whose tracks
 * come off the CDN encrypted — lends the station's fetcher a login through
 * `host.trackFetcher` and returns the URL that comes back. Both answer here.
 */
export interface MusicProviderStream {
    /**
     * Turn a track id into something the host can actually play: a complete URL
     * that carries its own authentication, because the player fetches it with no
     * headers from us.
     *
     * Optional only so a "steer only" provider can leave it out. Resolves to
     * `undefined` when the provider is not connected yet, or when this station
     * has nothing that can serve the track: the host reads that as "not
     * available", skips the item, and holds nothing against the plugin.
     */
    resolveStreamUrl?(trackId: string): Promise<ProviderStream | undefined>;

    /**
     * Hear that a copy you served went to air, or came off it.
     *
     * Some services expect the client that fetched a record to say it is being played, the way their
     * own apps do, and an account that only ever fetches looks like nothing a listener would run.
     * This is how a provider says so: the host calls it with `started` when one of YOUR records goes
     * to air and `ended` when the next item does, and for nothing else's.
     *
     * Optional, and most providers should leave it out: a library server or a service that does not
     * care has nothing to report. Called from a job rather than on the boundary itself, so it is late
     * by however long the queue takes, may be retried, and the two events for one record are not
     * guaranteed to arrive in order. Throw a `PluginError` for a failure worth retrying; anything that
     * returns is taken as reported.
     *
     * It is NOT a scrobble. A scrobble reports listening to somebody's history and carries a title
     * and an artist; this tells the service that served the bytes what became of them, and carries
     * the id it served them under.
     */
    reportPlayback?(trackId: string, report: PlaybackReport): Promise<void>;
}

/** What became of a served copy on air. Every field is JSON-safe. */
export interface PlaybackReport {
    /** `started` when the record went to air, `ended` when the next item did. */
    event: 'started' | 'ended';
    /** When the record went to air, as Unix epoch MILLISECONDS. The same on both events for one play. */
    startedAt: number;
    /**
     * How much of it went out, in integer milliseconds. On `ended` only.
     *
     * Wall time from going to air to the next item doing so, which is shorter than the record when
     * it was cut short and may be a little longer than it across a crossfade.
     */
    elapsedMs?: number;
}

export type PlaybackStatus = 'playing' | 'paused' | 'stopped';

export interface PlaybackState {
    status: PlaybackStatus;
    /** The track currently loaded, if any. */
    trackId?: string;
    /** Playhead position in ms. */
    positionMs?: number;
    durationMs?: number;
}

/**
 * Transport control, for providers that own their own audio output: deadair
 * tells them what to do rather than playing anything itself.
 *
 * Named for what the plugin is asked to do, not for what the station calls the
 * job. deadair's own `playout` module is the other end of this — it owns the
 * running order and drives the player — so a capability by that name would have
 * meant the opposite thing to anyone reading both.
 */
export interface MusicProviderSteer {
    /** Append track ids to the provider's own queue. */
    enqueue(trackIds: string[]): Promise<void>;
    /** Start (or resume). With `trackId`, start that track immediately. */
    play(trackId?: string): Promise<void>;
    pause(): Promise<void>;
    skip(): Promise<void>;
    getPlaybackState(): Promise<PlaybackState>;
}

/**
 * Authorisation-code flow. The host owns the redirect endpoint and calls
 * `handleCallback` with the query parameters it received.
 */
export interface MusicProviderOAuth {
    getAuthorizeUrl(state: string): Promise<string>;
    handleCallback(params: Record<string, string>): Promise<void>;
}

/**
 * Convenience alias for a provider implementing every sub-capability.
 * Implement the individual interfaces instead when you only support some.
 */
/**
 * What the connected account listens to, as far as the service will say.
 *
 * The ranking is artists and nothing else, because they are what a playlist listing has nowhere to
 * put: a provider with a ranking of tracks offers it through `listPlaylists`, and it reaches the
 * catalog that way.
 */
export interface MusicProviderProfile {
    /** The artists the account plays most over `timeRange`, most played first. */
    getTopArtists(timeRange: ProfileTimeRange, options?: GetTopArtistsOptions): Promise<ProviderArtist[]>;
    /**
     * The account's latest plays, newest first, for a provider that keeps a history.
     *
     * Report them as the provider has them, the station's own airings included if that is how they
     * arrive: the host takes those out, because only it knows what it aired.
     */
    getRecentPlays?(options?: GetRecentPlaysOptions): Promise<ProviderPlay[]>;
}

export interface MusicProvider extends MusicProviderCatalog, MusicProviderStream, MusicProviderSteer, MusicProviderOAuth, MusicProviderProfile {}
