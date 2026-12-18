import { vi } from 'vitest';

import type {
    DiscoveredService,
    DiscoveryQuery,
    HostFetchInit,
    HostFetchMethod,
    PluginHost,
    PluginSocket,
    PluginTlsOptions,
    PluginTlsSocket,
    ProviderStream,
    ProviderTrack,
} from '../index.js';

/**
 * Shipped from the SDK rather than copied into each plugin, which three of them
 * were doing — two of those carrying a comment saying the copy was deliberate
 * because plugins do not depend on each other.
 *
 * That reasoning held for the copies and does not hold for this: every plugin
 * already depends on the SDK, and `PluginHost` is the SDK's own contract, so its
 * test double belongs beside the interface it doubles. A plugin importing this
 * gains no dependency on any other plugin. It also means a host method added to
 * the contract turns up in one fake rather than being added to three and
 * forgotten in the other three.
 *
 * Reached as `@deadair/plugin-sdk/testing`, which is kept out of the runtime
 * entry so nothing ships a dependency on vitest.
 */

/** One `host.fetch` call, recorded with only the fields tests care about. */
export interface RecordedFetchCall {
    url: string;
    method: HostFetchMethod | undefined;
    headers: Record<string, string> | undefined;
    /** A text body as sent, or a binary one decoded as latin1 so a test can still search it. */
    body: string | undefined;
    /** A binary body as sent, for a test that needs the exact bytes. */
    bytes?: Uint8Array;
}

/**
 * One `host.socket` the plugin opened, driven from the test: frames the plugin sent are in `sent`,
 * and `receive` / `closeFromServer` play the far end.
 */
export interface FakePluginSocket extends PluginSocket {
    readonly url: string;
    /** Every text frame the plugin sent, in order. */
    readonly sent: string[];
    /** Whether either end has closed it. */
    readonly closed: boolean;
    /** The frames the plugin sent, each parsed as JSON. */
    sentJson(): unknown[];
    /** Deliver one text frame to the plugin's listeners. */
    receive(text: string): void;
    /** Deliver `JSON.stringify(value)`. */
    receiveJson(value: unknown): void;
    /** Close it from the far end, telling the plugin's close listeners. */
    closeFromServer(code?: number, reason?: string): void;
}

/**
 * One `host.tls` connection the plugin opened, driven from the test: bytes the plugin wrote are in
 * `sent`, and `receive` / `closeFromServer` play the device.
 */
export interface FakePluginTlsSocket extends PluginTlsSocket {
    readonly url: string;
    /** The options the plugin opened it with. */
    readonly options: PluginTlsOptions | undefined;
    /** Every write the plugin made, in order, one entry per `send`. */
    readonly sent: Uint8Array[];
    /** Whether either end has closed it. */
    readonly closed: boolean;
    /** Deliver one chunk to the plugin's data listeners. */
    receive(bytes: Uint8Array): void;
    /** Close it from the far end, telling the plugin's close listeners. */
    closeFromServer(reason?: string): void;
}

/**
 * A `PluginHost` for tests. `fetch` replays a queue of scripted
 * `Response`s (FIFO, one per call) — or a custom handler installed
 * with `setFetchImpl`, for call-count-driven scenarios like a 401-then-200
 * retry — and records every call it received in `calls`. `storage`, `config`,
 * `secrets` and the `oauth` vault are in-memory and can be seeded or read
 * directly, bypassing the `PluginHost` methods, so a test can assert on state
 * without going through the code under test twice.
 */
export interface FakePluginHost extends PluginHost {
    /** Every `host.fetch` call so far, in call order. */
    readonly calls: RecordedFetchCall[];
    /** Set what `host.remainingMs()` reports, for testing budget shedding. */
    seedRemainingMs(ms: number): void;
    /** Push one scripted response onto the back of the reply queue. */
    queueResponse(response: FakeResponseInit): void;
    /** Replace the fetch handler outright; overrides the queue while set. */
    setFetchImpl(impl: (url: string, init?: HostFetchInit) => Promise<Response>): void;
    /** Seed the value `host.config.get()` resolves to. */
    seedConfig(config: Record<string, unknown>): void;
    /** Seed a value `host.secrets.get(key)` resolves to. */
    seedSecret(key: string, value: string): void;
    /** Seed a storage entry directly, bypassing `host.storage.set`. */
    seedStorage(key: string, value: unknown): void;
    /** Read a storage entry directly, bypassing `host.storage.get`. */
    getStorageEntry(key: string): unknown;
    /** All storage keys currently set, unfiltered. */
    storageKeys(): string[];
    /** Seed the oauth vault directly, bypassing `host.oauth.saveTokens`. */
    seedTokens(tokens: Record<string, string>): void;
    /** Read the oauth vault directly, bypassing `host.oauth.getTokens`. */
    getVaultTokens(): Record<string, string> | undefined;
    /** Set what `host.trackFetcher.serve()` answers with; `undefined` means "this station has no fetcher". */
    seedFetchedTrack(stream: ProviderStream | undefined): void;
    /**
     * Set what `host.trackFetcher.playlistTracks()` answers with. `undefined` means "this station
     * has no fetcher"; pass an `Error` to make it throw, which is the fetcher having tried and
     * failed and is a different case for a plugin to handle.
     */
    seedFetchedPlaylist(tracks: ProviderTrack[] | Error | undefined): void;
    /** Every socket `host.socket` opened, in order, closed ones included. */
    readonly sockets: FakePluginSocket[];
    /** Make every later `host.socket` reject with `error`; `undefined` lets them open again. */
    refuseSockets(error: Error | undefined): void;
    /** Every connection `host.tls` opened, in order, closed ones included. */
    readonly tlsSockets: FakePluginTlsSocket[];
    /** Make every later `host.tls` reject with `error`; `undefined` lets them open again. */
    refuseTls(error: Error | undefined): void;
    /**
     * Called with each connection as `host.tls` opens it, before the plugin sees it, so a test can
     * script the device's answers to whatever the plugin writes.
     */
    onTlsOpen(listener: ((socket: FakePluginTlsSocket) => void) | undefined): void;
    /**
     * What `host.discover` answers from now on: a fixed list, or one worked out per query. Nothing
     * is found until a test says otherwise, which is what a station on a bridge network sees.
     */
    seedDiscovery(found: DiscoveredService[] | ((query: DiscoveryQuery) => DiscoveredService[])): void;
    /**
     * Put the station on or off air, telling every `host.air` listener when it actually changed.
     * Off until a test says otherwise, as on a real station before it first decides. Synchronous,
     * where the real host tells listeners just after the change: a listener that returns a promise
     * is not awaited, so a test that cares awaits what the plugin started.
     */
    setOnAir(on: boolean): void;
    /** How many `host.air` listeners the plugin still holds, so a test can see one was let go of. */
    airListenerCount(): number;
}

/**
 * What `host.remainingMs()` reports unless a test says otherwise: what a live
 * call reads on its first line. The host's default per-call deadline is 8s, and
 * the clock has already been running for a few milliseconds by the time plugin
 * code asks, so a live call never sees the whole 8s. A plugin that refuses to
 * start unless a full request timeout is left therefore never starts at all,
 * and a default above the real deadline hid exactly that: every test passed
 * while every live call returned nothing.
 */
const DEFAULT_REMAINING_MS = 8_000 - 5;

/**
 * What a test says a scripted reply should be.
 *
 * Not `ResponseInit`, because `url` is not on it: `host.fetch` reports the last
 * hop of the redirect chain there, and a `Response` built by hand has an empty
 * one unless it is defined in.
 */
export interface FakeResponseInit {
    status?: number;
    statusText?: string;
    headers?: Record<string, string>;
    /**
     * Text for a JSON or error reply, bytes for a binary one.
     *
     * `Uint8Array<ArrayBuffer>` rather than a bare `Uint8Array`: the DOM lib's
     * `BodyInit` accepts a view over a real `ArrayBuffer`, and the unparameterized
     * form widens to `ArrayBufferLike`, which includes `SharedArrayBuffer` and is
     * not something `Response` will take. `new Uint8Array([...])` already has the
     * narrow type, so no test has to say so.
     */
    body?: string | Uint8Array<ArrayBuffer>;
    url?: string;
}

/** Statuses whose `Response` must carry a null body, or the constructor throws. */
const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

/** Builds a default 200 `Response`, overridable field by field. */
export function fakeHostFetchResponse(init: FakeResponseInit = {}): Response {
    const status = init.status ?? 200;

    const response = new Response(NULL_BODY_STATUSES.has(status) ? null : (init.body ?? ''), {
        status,
        statusText: init.statusText ?? 'OK',
        headers: init.headers ?? { 'content-type': 'application/json' },
    });

    // Read-only on a constructed response, and part of what the host promises.
    Object.defineProperty(response, 'url', { value: init.url ?? 'https://example.test/' });

    return response;
}

/** What a {@link FakeRoute} answers: a status (200 when left out) and a body, sent as JSON unless it is already text. */
export interface FakeReply {
    status?: number;
    body: unknown;
}

/** One path a {@link routedFetch} knows, answering `undefined` for a URL that is not its own. */
export type FakeRoute = (url: URL, init?: HostFetchInit) => FakeReply | undefined;

/**
 * A `setFetchImpl` that answers by route, for a plugin test that talks to several paths.
 *
 * The first route that answers wins. Every unrouted call is a 500, so a test that forgot a route
 * fails loudly rather than reading an empty answer. Three provider plugins wrote this same
 * dispatcher into their own tests before it lived here.
 *
 * ```ts
 * const users: FakeRoute = url => (url.pathname === '/Users' ? { body: [{ Name: 'station', Id: 'u1' }] } : undefined);
 * host.setFetchImpl(routedFetch([users, ...routes]));
 * ```
 */
export function routedFetch(routes: readonly FakeRoute[]): (url: string, init?: HostFetchInit) => Promise<Response> {
    return async (raw, init) => {
        const url = new URL(raw);
        let reply: FakeReply = { status: 500, body: 'unrouted' };
        for (const route of routes) {
            const found = route(url, init);
            if (found !== undefined) {
                reply = found;
                break;
            }
        }

        return fakeHostFetchResponse({
            status: reply.status,
            body: typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body),
            url: raw,
        });
    };
}

/** A socket that is open until either end closes it. Exported for a test that wants one on its own. */
export function createFakePluginSocket(url: string): FakePluginSocket {
    const messageListeners: ((text: string) => void)[] = [];
    const closeListeners: ((code?: number, reason?: string) => void)[] = [];
    const sent: string[] = [];
    let closed = false;

    const shut = (code: number | undefined, reason: string | undefined): void => {
        if (closed) return;
        closed = true;
        for (const listener of closeListeners) listener(code, reason);
    };

    return {
        url,
        sent,
        get closed() {
            return closed;
        },
        send: vi.fn((text: string) => {
            if (!closed) sent.push(text);
        }),
        close: vi.fn((code?: number, reason?: string) => shut(code ?? 1000, reason)),
        onMessage: listener => void messageListeners.push(listener),
        onClose: listener => void closeListeners.push(listener),
        sentJson: () => sent.map(text => JSON.parse(text) as unknown),
        receive(text) {
            if (closed) throw new Error(`fake plugin socket: ${url} is closed`);
            for (const listener of messageListeners) listener(text);
        },
        receiveJson(value) {
            this.receive(JSON.stringify(value));
        },
        closeFromServer(code = 1000, reason = '') {
            shut(code, reason);
        },
    };
}

/** A TLS connection that is open until either end closes it. Exported for a test that wants one on its own. */
export function createFakePluginTlsSocket(url: string, options?: PluginTlsOptions): FakePluginTlsSocket {
    const dataListeners: ((bytes: Uint8Array) => void)[] = [];
    const closeListeners: ((reason?: string) => void)[] = [];
    const sent: Uint8Array[] = [];
    let closed = false;

    const shut = (reason: string | undefined): void => {
        if (closed) return;
        closed = true;
        for (const listener of closeListeners) listener(reason);
    };

    return {
        url,
        options,
        sent,
        get closed() {
            return closed;
        },
        send: vi.fn((bytes: Uint8Array) => {
            if (!closed) sent.push(bytes);
        }),
        close: vi.fn(() => shut(undefined)),
        onData: listener => void dataListeners.push(listener),
        onClose: listener => void closeListeners.push(listener),
        receive(bytes) {
            if (closed) throw new Error(`fake plugin tls socket: ${url} is closed`);
            for (const listener of dataListeners) listener(bytes);
        },
        closeFromServer(reason) {
            shut(reason);
        },
    };
}

export function createFakePluginHost(): FakePluginHost {
    const calls: RecordedFetchCall[] = [];
    const queue: Response[] = [];
    let customImpl: ((url: string, init?: HostFetchInit) => Promise<Response>) | undefined;

    const storageData = new Map<string, unknown>();
    let configData: Record<string, unknown> = {};
    const secretsData = new Map<string, string>();
    let tokens: Record<string, string> | undefined;
    let remainingMs = DEFAULT_REMAINING_MS;
    let fetchedTrack: ProviderStream | undefined = { url: 'http://127.0.0.1:3679/track/song-1?t=signed', expiresAt: 1_893_456_000_000 };
    // Nothing by default: a plugin should ask its own API first, and a test that means to exercise
    // the fetcher says so.
    let fetchedPlaylist: ProviderTrack[] | Error | undefined;
    const sockets: FakePluginSocket[] = [];
    let socketRefusal: Error | undefined;
    const tlsSockets: FakePluginTlsSocket[] = [];
    let tlsRefusal: Error | undefined;
    let tlsOpened: ((socket: FakePluginTlsSocket) => void) | undefined;
    let discovered: (query: DiscoveryQuery) => DiscoveredService[] = () => [];
    let onAir = false;
    const airListeners = new Set<(on: boolean) => void | Promise<void>>();

    const fetchImpl = vi.fn(async (url: string, init?: HostFetchInit): Promise<Response> => {
        const sent = init?.body;
        calls.push({
            url,
            method: init?.method,
            headers: init?.headers,
            body: sent instanceof Uint8Array ? Buffer.from(sent).toString('latin1') : sent,
            ...(sent instanceof Uint8Array ? { bytes: sent } : {}),
        });
        if (customImpl) return customImpl(url, init);
        const next = queue.shift();
        if (!next) throw new Error(`fake plugin host: no response queued for ${init?.method ?? 'GET'} ${url}`);
        return next;
    });

    const host: FakePluginHost = {
        logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
        fetch: fetchImpl,
        socket: vi.fn(async (url: string) => {
            if (socketRefusal !== undefined) throw socketRefusal;
            const socket = createFakePluginSocket(url);
            sockets.push(socket);
            return socket;
        }),
        tls: vi.fn(async (url: string, options?: PluginTlsOptions) => {
            if (tlsRefusal !== undefined) throw tlsRefusal;
            const socket = createFakePluginTlsSocket(url, options);
            tlsSockets.push(socket);
            tlsOpened?.(socket);
            return socket;
        }),
        discover: vi.fn(async (query: DiscoveryQuery) => discovered(query)),
        // Never aborts: these tests are about what a plugin does with a reply,
        // not about being cancelled half way through one.
        signal: new AbortController().signal,
        remainingMs: vi.fn(() => remainingMs),
        storage: {
            get: vi.fn(async (key: string) => storageData.get(key)),
            set: vi.fn(async (key: string, value: unknown) => {
                storageData.set(key, value);
            }),
            delete: vi.fn(async (key: string) => {
                storageData.delete(key);
            }),
            list: vi.fn(async (prefix?: string) => [...storageData.keys()].filter(key => !prefix || key.startsWith(prefix))),
        },
        secrets: { get: vi.fn(async (key: string) => secretsData.get(key)) },
        config: { get: vi.fn(async () => configData) },
        oauth: {
            getRedirectUri: vi.fn(async () => 'https://example.test/callback'),
            saveTokens: vi.fn(async (next: Record<string, string>) => {
                tokens = next;
            }),
            getTokens: vi.fn(async () => tokens),
        },
        events: { emit: vi.fn() },
        air: {
            isOn: vi.fn(() => onAir),
            onChange: vi.fn((listener: (on: boolean) => void | Promise<void>) => {
                airListeners.add(listener);
                return () => {
                    airListeners.delete(listener);
                };
            }),
        },
        trackFetcher: {
            serve: vi.fn(async () => fetchedTrack),
            // Answers the same canned stream as `serve`: a plugin under test cares that it asked the
            // host for audio and passed the answer through, not which helper the station happens to run
            // behind it. `fetchedTrack` is what a test sets to say "the station has a fetcher" or, as
            // undefined, "it has not got one".
            servePlayer: vi.fn(async () => fetchedTrack),
            playlistTracks: vi.fn(async () => {
                if (fetchedPlaylist instanceof Error) throw fetchedPlaylist;
                return fetchedPlaylist;
            }),
        },
        calls,
        sockets,
        refuseSockets(error) {
            socketRefusal = error;
        },
        tlsSockets,
        refuseTls(error) {
            tlsRefusal = error;
        },
        onTlsOpen(listener) {
            tlsOpened = listener;
        },
        seedDiscovery(found) {
            discovered = typeof found === 'function' ? found : () => found;
        },
        setOnAir(on) {
            if (on === onAir) return;
            onAir = on;
            for (const listener of [...airListeners]) void listener(on);
        },
        airListenerCount() {
            return airListeners.size;
        },
        seedRemainingMs(ms) {
            remainingMs = ms;
        },
        queueResponse(response: FakeResponseInit) {
            queue.push(fakeHostFetchResponse(response));
        },
        setFetchImpl(impl) {
            customImpl = impl;
        },
        seedConfig(config) {
            configData = config;
        },
        seedSecret(key, value) {
            secretsData.set(key, value);
        },
        seedStorage(key, value) {
            storageData.set(key, value);
        },
        getStorageEntry(key) {
            return storageData.get(key);
        },
        storageKeys() {
            return [...storageData.keys()];
        },
        seedTokens(next) {
            tokens = next;
        },
        getVaultTokens() {
            return tokens;
        },
        seedFetchedTrack(stream) {
            fetchedTrack = stream;
        },
        seedFetchedPlaylist(tracks) {
            fetchedPlaylist = tracks;
        },
    };

    return host;
}
