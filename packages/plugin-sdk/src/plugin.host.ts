/**
 * What the host lends a plugin. Everything here is an ordinary in-process call: the host and the
 * plugin share a realm, permanently, so `fetch` hands back a real `Response` and `signal` is a real
 * `AbortSignal`. See `packages/plugin-sdk/CLAUDE.md` § "Trust and egress".
 *
 * The JSON-safe rule that used to govern this file has not gone away, it has
 * moved to where it pays for itself: `boundary.json.safe.ts` still asserts it
 * over every payload that is stored in Postgres or sent over HTTP, which is
 * most of `capabilities/` plus the manifest. What is no longer asserted is the
 * arguments and return values of the methods below, because nothing serializes
 * them. `TrackFetchSession` and `TrackFetchRequest` are the exceptions in this
 * file: they go over HTTP to the track fetcher, so they stay asserted.
 */

import type { ProviderStream, ProviderTrack } from './capabilities/music.provider.js';

/** Structured logging. Goes to the host's logger, tagged with the plugin id. */
export interface PluginLogger {
    debug(message: string, meta?: Record<string, unknown>): void;
    info(message: string, meta?: Record<string, unknown>): void;
    warn(message: string, meta?: Record<string, unknown>): void;
    error(message: string, meta?: Record<string, unknown>): void;
}

export type HostFetchMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD';

/** JSON-safe subset of `RequestInit`. */
export interface HostFetchInit {
    method?: HostFetchMethod;

    headers?: Record<string, string>;

    /**
     * Already-serialised body: text, or bytes for a binary upload such as a multipart form (see
     * `multipartBody`). Set `content-type` yourself. A redirect that turns the request into a GET
     * drops it, as fetch does.
     */
    body?: string | Uint8Array<ArrayBuffer>;

    /**
     * Budget in ms for the WHOLE call, clamped to the host's ceiling: waiting
     * for rate-limit headroom, the request, any `Retry-After` back-off and the
     * retry all come out of this one number. The ceiling is the host's own
     * deadline for a call into plugin code, so asking for more buys nothing.
     */
    timeoutMs?: number;

    /**
     * Your own reason to give up, on top of the host's.
     *
     * Composed with the host's deadline rather than replacing it: whichever
     * fires first ends the request, and {@link PluginHost.signal} is already
     * watched for you. Pass one when the plugin has a cancellation of its own,
     * such as a caller that walked away or a race between two upstreams.
     */
    signal?: AbortSignal;
}

/** What {@link PluginHost.socket} may be told. */
export interface PluginSocketOptions {
    /**
     * How long to wait for the socket to open, in ms. Clamped to the host's own
     * ceiling; asking for more buys nothing.
     */
    connectTimeoutMs?: number;
}

/**
 * An open outbound WebSocket, from {@link PluginHost.socket}.
 *
 * Text frames only, and the shape `@maroonedsoftware/slack/socketmode` and
 * `@maroonedsoftware/discord/gateway` call `SocketLike`, so either client takes
 * one as it is. There is no `onOpen`: the promise that handed it over resolved
 * when it opened.
 */
export interface PluginSocket {
    /**
     * Send one text frame.
     *
     * Does nothing once the socket has closed, rather than throwing: a
     * heartbeat timer racing a close would otherwise throw from a timer, where
     * nothing can catch it.
     */
    send(text: string): void;
    /**
     * Close it. `code` must be 1000 or in 3000–4999, the only ones a client may
     * send; anything else closes with 1000.
     */
    close(code?: number, reason?: string): void;
    /** Called with every inbound text frame. A listener that throws is logged, never propagated. */
    onMessage(listener: (text: string) => void): void;
    /**
     * Called once when the socket closes, for any reason but one: a socket the
     * host closes because the plugin is being disposed tells nobody, since there
     * is nobody left to reconnect.
     */
    onClose(listener: (code?: number, reason?: string) => void): void;
}

/** What {@link PluginHost.tls} may be told. */
export interface PluginTlsOptions {
    /**
     * How long to wait for the handshake to finish, in ms. Clamped to the host's
     * own ceiling; asking for more buys nothing.
     */
    connectTimeoutMs?: number;

    /**
     * Whether the peer's certificate must chain to a trusted root and name the
     * host. Absent means it must.
     *
     * `false` is for a device on the operator's own network that presents a
     * certificate no public root signs, which is what a Chromecast does. The host
     * honours it only for an address the operator supplied (a `fromConfig`
     * entry); for a host the manifest names, or one reached through
     * `network.open`, it is refused rather than quietly ignored.
     */
    verifyCertificate?: boolean;
}

/**
 * An open outbound TLS connection, from {@link PluginHost.tls}.
 *
 * Bytes, not frames: TLS is a stream, so `onData` hands over whatever arrived
 * in one read and the plugin reassembles its own protocol's messages. There is
 * no `onOpen`: the promise that handed it over resolved when the handshake did.
 */
export interface PluginTlsSocket {
    /**
     * Write bytes. Does nothing once the connection has closed, rather than
     * throwing, for {@link PluginSocket.send}'s reason: the likeliest writer is a
     * heartbeat timer.
     */
    send(bytes: Uint8Array): void;
    /** Close it. Safe to call twice. */
    close(): void;
    /** Called with every chunk read. A listener that throws is logged, never propagated. */
    onData(listener: (bytes: Uint8Array) => void): void;
    /**
     * Called once when the connection closes, for any reason but one: a
     * connection the host closes because the plugin is being disposed tells
     * nobody, since there is nobody left to reconnect. `reason` is the error that
     * closed it, when one did.
     */
    onClose(listener: (reason?: string) => void): void;
}

/**
 * What {@link PluginHost.discover} is asked to look for: an mDNS service type such as
 * `_googlecast._tcp`, or an SSDP search target such as
 * `urn:schemas-upnp-org:device:MediaRenderer:1`. Each must be named in the manifest's
 * `permissions.discovery`.
 */
export type DiscoveryQuery = { protocol: 'mdns'; service: string } | { protocol: 'ssdp'; searchTarget: string };

/** What {@link PluginHost.discover} may be told. */
export interface DiscoveryOptions {
    /** How long to listen for answers, in ms. Clamped to the host's own ceiling of a few seconds. */
    timeoutMs?: number;
}

/** One device that answered a discovery query. */
export interface DiscoveredService {
    /** The mDNS instance name, or the SSDP unique service name: stable for one device. */
    name: string;
    /** The IPv4 address it answered from, which the host now lets this plugin reach. */
    address: string;
    /** The port the service is on, where the protocol says (mDNS does; SSDP puts it in `location`). */
    port?: number;
    /** mDNS TXT record, key to value: a Cast device's friendly name is `fn`, its model `md`. */
    txt?: Record<string, string>;
    /** SSDP: the absolute URL of the device's description. */
    location?: string;
    /** SSDP: what the device says it runs. */
    server?: string;
}

/**
 * Namespaced key/value store, private to this plugin. Values must be
 * JSON-serialisable. Requires the `storage` permission.
 */
export interface PluginStorage {
    get(key: string): Promise<unknown>;
    set(key: string, value: unknown): Promise<void>;
    delete(key: string): Promise<void>;
    /** Keys, optionally filtered to those starting with `prefix`. */
    list(prefix?: string): Promise<string[]>;
}

/** Read access to this plugin's own decrypted secret config values. */
export interface PluginSecrets {
    /** Resolves to `undefined` when the operator never set the value. */
    get(key: string): Promise<string | undefined>;
}

/** Read access to this plugin's validated non-secret config values. */
export interface PluginConfigAccess {
    get(): Promise<Record<string, unknown>>;
}

/**
 * OAuth token vault. The host owns the redirect endpoint and the encryption;
 * the plugin only builds the authorize URL and exchanges the code.
 * Requires the `oauth` permission.
 */
export interface PluginOAuth {
    /** The host-owned redirect URI to register with the provider. */
    getRedirectUri(): Promise<string>;
    saveTokens(tokens: Record<string, string>): Promise<void>;
    /** Resolves to `undefined` when the plugin has never completed a flow. */
    getTokens(): Promise<Record<string, string> | undefined>;
}

/** Fire-and-forget notifications onto the host's event bus. */
export interface PluginEvents {
    emit(event: string, payload?: Record<string, unknown>): Promise<void>;
}

/**
 * Whether the station is on air, as a fact the host knows rather than one a plugin guesses at.
 *
 * "On air" is the station holding its mount: it has a programme to play AND somebody to hear it
 * (or the operator has said to air regardless). It is the same question the station asks itself
 * before it puts anything on, so it goes off when the running order runs out, when the operator
 * stops it, and when the last listener has been gone for a while, and on again when any of those
 * is undone. A listener dropping out for a moment does not move it: the station waits a few
 * minutes before it calls an empty room empty.
 *
 * Exists for a plugin holding something expensive that is worth keeping only while the station
 * is airing, a speech model on a graphics card being the case it was written for. The tempting
 * alternative is a timer since the plugin was last called, and that is a guess: a station can be
 * on air with nothing to say for longer than any idle window, and off air a second after the
 * last call.
 *
 * Off until the station has said otherwise, so a plugin initialized before the station first
 * decides reads `false` and then hears the change.
 */
export interface PluginAir {
    /** Whether the station is on air at this moment. */
    isOn(): boolean;

    /**
     * Hear the station go on or off air. Returns the unsubscribe.
     *
     * Called with the new state, once per change and never twice with the same value. Called
     * after the change rather than inside whatever made it, so a slow listener holds nothing
     * up, and outside any host call, so {@link PluginHost.signal} never aborts in it. A listener
     * that throws or rejects is logged and never counted against your plugin.
     *
     * Disposing your plugin drops every listener it still has, so a forgotten one cannot outlive
     * the instance. Unsubscribe in a `register` disposer all the same; the host's is the
     * backstop, not the plan.
     */
    onChange(listener: (on: boolean) => void | Promise<void>): () => void;
}

/**
 * A login the station's track fetcher opens its own session with.
 *
 * Handed to {@link PluginTrackFetcher.serve} and nowhere else: it is not
 * persisted, not written to config, and not readable back out of the host. The
 * plugin still owns the account and the refresh.
 */
export interface TrackFetchSession {
    /** The account the fetcher should log in as. */
    username: string;
    /** A currently-valid access token. */
    accessToken: string;
    /** Unix epoch millis after which `accessToken` stops working. */
    expiresAt?: number;
}

export interface TrackFetchRequest {
    /** Provider-scoped track id, exactly as the plugin's own catalog reports it. */
    trackId: string;
    session: TrackFetchSession;
}

/**
 * One record, asked of a PLAYER the station runs rather than of a protocol shim.
 *
 * No session, and that is the difference from {@link TrackFetchRequest} rather than an omission. A
 * shim is lent a login per call because it speaks the provider's protocol as the operator's account.
 * A player holds its own sign-in — an operator authorized it once, in a browser, and it keeps that —
 * so there is nothing for the plugin to lend it and nothing it would do with a token if it had one.
 *
 * What is on the other side today is `stream/apple-player`: Chrome with a Widevine CDM driving Apple's
 * own web player, recording what it plays. A provider whose audio can only be PERFORMED — decoded
 * inside a player that will not hand over a URL — is the shape this exists for, and it is a different
 * shape from Spotify's encrypted CDN, which is why it is a second method and not a flag on the first.
 */
export interface PlayerFetchRequest {
    /** Provider-scoped track id, exactly as the plugin's own catalog reports it. */
    trackId: string;
}

/**
 * One page of a playlist, asked of the fetcher rather than of the provider's own API.
 *
 * No session, unlike {@link TrackFetchRequest}: the fetcher reads on the login IT holds. That is
 * not a convenience — a token minted for the plugin's own app is refused for this by the provider,
 * which is the whole reason the fetcher has an authorization of its own.
 */
export interface PlaylistTracksRequest {
    /** Provider-scoped playlist id, exactly as the plugin's own listing reports it. */
    playlistId: string;
    /** Where in the playlist to read from. Absent means the start. */
    offset?: number;
    /** How many tracks to describe. Absent lets the fetcher choose its own page size. */
    limit?: number;
}

/**
 * The station's own track fetcher: a helper process, running beside the audio
 * player, that speaks a provider's protocol on a login of its own.
 *
 * This exists for one shape of provider: what the plugin needs is reachable,
 * but only to a process speaking a protocol the plugin does not. Spotify is
 * the reason on both counts. Its tracks come off the CDN encrypted, so there
 * is no URL for `MusicProviderStream.resolveStreamUrl` to mint and a separate
 * binary beside Liquidsoap fetches them instead; and since February 2026 its
 * Web API hands a playlist's items only to the account that owns them, while
 * that same binary — holding the streaming client's own session rather than a
 * developer app's — can still read the ones the account merely follows. Named
 * in backticks rather than linked: importing that type solely to make a doc
 * reference clickable leaves an import nothing uses, which is a lint failure
 * in a package whose gate is zero warnings.
 *
 * Do NOT reach for this for anything you can ask your provider for directly.
 * Mint the URL yourself, read your own API, and keep your credentials to
 * yourself, which is both simpler and narrower. Requires the `trackFetcher`
 * permission.
 */
export interface PluginTrackFetcher {
    /**
     * Lend the fetcher a login and get back a URL for one track.
     *
     * Resolves to `undefined` when this station has no fetcher configured,
     * which a plugin should pass straight through as "cannot resolve this
     * item" rather than treat as an error: an operator who never set the
     * stream side up is a normal state, not a fault.
     */
    serve(request: TrackFetchRequest): Promise<ProviderStream | undefined>;
    /**
     * Get a URL for one record from a player the station runs.
     *
     * Resolves to `undefined` on exactly the terms {@link PluginTrackFetcher.serve} does: this station
     * has no such player configured, which a plugin passes straight through as "cannot resolve this
     * item". An operator who has not set the stream side up is a normal state, not a fault.
     *
     * The URL it answers with is signed by the HOST and carries its own authorization, so it satisfies
     * `resolveStreamUrl`'s contract unchanged — and it will take as long to fetch as the record takes
     * to play, which is why the stream it comes back in carries `fetchBudgetMs`. Pass that through.
     */
    servePlayer(request: PlayerFetchRequest): Promise<ProviderStream | undefined>;
    /**
     * Read a page of a playlist your own API will not hand over.
     *
     * For the playlist your provider lists but refuses the contents of. Ask
     * your API first and reach for this only when it says no: this is a second
     * protocol, on a session the station also airs from, and it is the
     * expensive way to learn what you could have been told.
     *
     * The two failures are deliberately different. `undefined` is "this
     * station has no fetcher", exactly as {@link PluginTrackFetcher.serve}
     * means it, and a plugin should answer whatever it would have answered
     * before this method existed. A THROW is the fetcher having tried and
     * failed, which is a provider failure like any other.
     *
     * Tracks come back in the playlist's own order, and nothing is left out of
     * a page: a page shorter than the one asked for means the end of the
     * playlist, so a caller can walk one the same way it walks its own API's.
     */
    playlistTracks(request: PlaylistTracksRequest): Promise<ProviderTrack[] | undefined>;
}

/**
 * The single object handed to a plugin at init, and the sanctioned way to get
 * at the outside world: network, persistence, secrets, tokens.
 *
 * NOT A SANDBOX, and never going to be one. The host imports plugins into its own realm,
 * permanently (`packages/plugin-sdk/CLAUDE.md` § "Trust and egress"), so global `fetch`, `fs`, and
 * `process.env` are all reachable and nothing stops a plugin from using them. What this interface
 * buys is a manifest that honestly describes a well-behaved plugin's blast radius, plus a set of
 * guarantees (rate limiting, timeouts, SSRF-safe redirects) that no plugin has to reimplement.
 * Containment is not among them, and the console says so before an operator enables anything.
 */
export interface PluginHost {
    logger: PluginLogger;

    /**
     * The sanctioned network egress. Enforces the manifest's hostname
     * allowlist, a timeout, a rate limit, and `Retry-After` back-off, and
     * re-checks the allowlist on every redirect hop so an upstream cannot
     * bounce a plugin somewhere its manifest never asked for. Rejects if
     * `url`'s hostname is not in `permissions.network`.
     *
     * The allowlist is advisory against a plugin that simply calls global
     * `fetch` instead (see the note on {@link PluginHost}). It is not advisory
     * against a hostile *server*: the redirect and credential-stripping rules
     * protect an honest plugin, and it gains nothing by going around them.
     *
     * A real `Response`, so `await response.json()` is how you read JSON and
     * `response.body` is how you stream audio. There is no second egress for
     * bytes: a body you do not buffer is one you read off `response.body`, and
     * a body you never read at all should be `response.body?.cancel()`-ed
     * rather than dropped.
     *
     * `timeoutMs` bounds getting the response: connect, headers and the whole
     * redirect chain. It does NOT bound reading the body, because a large body
     * legitimately outlives the call that asked for it. The body is bounded
     * instead by an idle deadline between chunks, a total byte cap and a
     * lifetime cap, all host-enforced. Exceeding any of them fails the read
     * rather than truncating it, so bytes you get are always bytes the server
     * actually sent.
     */
    fetch(url: string, init?: HostFetchInit): Promise<Response>;

    /**
     * Open an outbound WebSocket, for a platform that delivers over one (Slack
     * Socket Mode, the Discord Gateway). Requires the `sockets` permission.
     *
     * The same policy as {@link fetch}: `wss:` only, the hostname must be in
     * `permissions.network`, a host reached through `network.open` must not
     * resolve to a private address, and the connect costs one token from the
     * matching rate bucket. Resolves once the socket is open; rejects with a
     * `PluginError` when it is refused or never opens.
     *
     * NOT tied to the call that opened it: a socket is meant to outlive it. The
     * host bounds it instead: a frame over its size limit closes it, a plugin
     * may hold only a few at once, and disposing the plugin closes every one it
     * still has. Close your own in a `register` disposer all the same; the host's
     * is the backstop, not the plan.
     */
    socket(url: string, options?: PluginSocketOptions): Promise<PluginSocket>;

    /**
     * Open an outbound TLS connection, for a device that speaks its own protocol
     * over one (a Chromecast's control channel on port 8009). Requires the `tls`
     * permission.
     *
     * `url` is `tls://host:port`, and the port is required: there is no default
     * to fall back on. The same policy as {@link socket}: the host must be in
     * `permissions.network` (checked as the `https:` URL on the same host and
     * port), a host reached through `network.open` must not resolve to a private
     * address, and the connect costs one token from the matching rate bucket.
     * Resolves once the handshake is done; rejects with a `PluginError` when it
     * is refused or never completes.
     *
     * Outlives the call that opened it, like a socket, and is bounded the same
     * way: a plugin may hold only so many at once, and disposing the plugin
     * closes every one it still has.
     */
    tls(url: string, options?: PluginTlsOptions): Promise<PluginTlsSocket>;

    /**
     * Find devices on the station's network, by mDNS or SSDP. The query must be one the manifest
     * names in `permissions.discovery`.
     *
     * The host owns the sockets, so plugins never bind the multicast ports themselves, and it
     * remembers every address that answered: this plugin may then reach those addresses through
     * `fetch`, `socket` and `tls` as though the operator had typed them in.
     *
     * Resolves with whatever answered within the timeout, which is an empty list on a network that
     * cannot carry multicast to the station (a container on a bridge network is the usual one). An
     * empty answer is not an error; say so as such rather than reporting no devices as a fault.
     */
    discover(query: DiscoveryQuery, options?: DiscoveryOptions): Promise<DiscoveredService[]>;

    /**
     * Aborts when the host gives up on the call you are currently inside.
     *
     * The same signal the host itself races the call against, not a copy, so
     * honouring it and being abandoned are the same moment rather than two
     * clocks that nearly agree. `host.fetch` already watches it; pass it on to
     * anything else of yours that takes one.
     *
     * Outside any host call (from a timer you set yourself) this is a signal
     * that never aborts, because nothing is waiting on that work.
     */
    signal: AbortSignal;

    /**
     * Milliseconds left before the host abandons the call you are currently
     * inside, so work that does not fit can be dropped deliberately instead of
     * being cut off halfway.
     *
     * The number behind {@link PluginHost.signal}, for deciding whether to
     * START something rather than for being interrupted during it. The signal
     * tells you the call is over; this tells you it is nearly over, which is
     * the only one of the two that can save a partial result.
     *
     * The host gives every call into your code a deadline, and it is not a
     * constant: a background job may run on a far longer budget than a request
     * a person is waiting on, and the same method of yours can be called both
     * ways. Guessing at it is how a plugin ends up either quitting early on a
     * budget it had, or being killed mid-flight with nothing useful to return.
     *
     * The pattern this exists for is a sequence where the later steps are
     * optional:
     *
     * ```ts
     * const core = await this.lookup(ref);
     * if (host.remainingMs() < 2_000) return core;  // good enough, out of time
     * return { ...core, ...(await this.enrich(core)) };
     * ```
     *
     * Not a budget you are given: it is the host's, spent by everything the
     * call does, and `host.fetch` already caps its own timeout by it. Treat a
     * small number as advice to wrap up, not as permission to run that long.
     */
    remainingMs(): number;

    storage: PluginStorage;

    secrets: PluginSecrets;

    config: PluginConfigAccess;

    oauth: PluginOAuth;

    events: PluginEvents;

    /** Whether the station is on air, and when that changes. See {@link PluginAir}. */
    air: PluginAir;

    trackFetcher: PluginTrackFetcher;
}
