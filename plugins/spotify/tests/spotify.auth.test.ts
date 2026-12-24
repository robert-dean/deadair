import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SPOTIFY_SCOPES, TOKEN_EXPIRY_SKEW_MS } from '../src/spotify.manifest.js';
import { HostVaultAuthStrategy } from '../src/spotify.auth.js';
import { createFakePluginHost, fakeHostFetchResponse } from '@deadair/plugin-sdk/testing';

function tokenResponse(overrides: Partial<Parameters<typeof fakeHostFetchResponse>[0]> = {}) {
    return fakeHostFetchResponse({
        body: '{"access_token":"access-1","refresh_token":"refresh-1","expires_in":3600}',
        url: 'https://accounts.spotify.com/api/token',
        ...overrides,
    });
}

/** Independent re-derivation of RFC 7636's S256 challenge, so the test does not hardcode a digest. */
async function expectedChallenge(verifier: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    let binary = '';
    for (const byte of new Uint8Array(digest)) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const CLIENT_ID = 'client-abc';
const REDIRECT_URI = 'https://example.test/callback';

describe('HostVaultAuthStrategy', () => {
    beforeEach(() => {
        vi.useRealTimers();
    });

    describe('getAuthorizeUrl', () => {
        it('builds the authorize URL with PKCE params and stores the verifier', async () => {
            const host = createFakePluginHost();
            host.queueResponse(tokenResponse());
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);

            const url = await strategy.getAuthorizeUrl('state-1');
            const parsed = new URL(url);

            expect(parsed.origin + parsed.pathname).toBe('https://accounts.spotify.com/authorize');
            expect(parsed.searchParams.get('client_id')).toBe(CLIENT_ID);
            expect(parsed.searchParams.get('response_type')).toBe('code');
            expect(parsed.searchParams.get('redirect_uri')).toBe(REDIRECT_URI);
            expect(parsed.searchParams.get('scope')).toBe(SPOTIFY_SCOPES.join(' '));
            expect(parsed.searchParams.get('state')).toBe('state-1');
            expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');

            const stored = host.getStorageEntry('oauth.pkce.state-1') as { verifier: string; createdAt: number };
            expect(stored.verifier).toEqual(expect.any(String));
            const wantChallenge = await expectedChallenge(stored.verifier);
            expect(parsed.searchParams.get('code_challenge')).toBe(wantChallenge);
        });

        it('prunes verifiers older than the TTL and keeps fresh ones', async () => {
            const host = createFakePluginHost();
            host.queueResponse(tokenResponse());
            const now = Date.now();
            host.seedStorage('oauth.pkce.stale', { verifier: 'v-stale', createdAt: now - 11 * 60 * 1000 });
            host.seedStorage('oauth.pkce.fresh', { verifier: 'v-fresh', createdAt: now - 1000 });

            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);
            await strategy.getAuthorizeUrl('state-2');

            expect(host.storageKeys()).not.toContain('oauth.pkce.stale');
            expect(host.storageKeys()).toContain('oauth.pkce.fresh');
        });
    });

    describe('handleCallback', () => {
        it('throws when Spotify denied authorization', async () => {
            const host = createFakePluginHost();
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);

            await expect(strategy.handleCallback({ error: 'access_denied' })).rejects.toThrow('Spotify authorisation was refused: access_denied');
        });

        it('throws when the callback carries no code', async () => {
            const host = createFakePluginHost();
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);

            await expect(strategy.handleCallback({ state: 'state-3' })).rejects.toThrow('Spotify callback carried no authorization code');
        });

        it('throws when there is no matching PKCE verifier', async () => {
            const host = createFakePluginHost();
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);

            await expect(strategy.handleCallback({ code: 'auth-code', state: 'unknown-state' })).rejects.toThrow(/no matching PKCE verifier/);
        });

        it('throws when the callback carries no state at all', async () => {
            const host = createFakePluginHost();
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);

            await expect(strategy.handleCallback({ code: 'auth-code' })).rejects.toThrow(/no matching PKCE verifier/);
        });

        it('posts code_verifier and client_id, and sends no Authorization header', async () => {
            const host = createFakePluginHost();
            host.queueResponse(tokenResponse());
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);

            await strategy.getAuthorizeUrl('state-4');
            const stored = host.getStorageEntry('oauth.pkce.state-4') as { verifier: string };

            await strategy.handleCallback({ code: 'auth-code', state: 'state-4' });

            expect(host.calls).toHaveLength(1);
            const [call] = host.calls;
            expect(call.url).toBe('https://accounts.spotify.com/api/token');
            const body = new URLSearchParams(call.body);
            expect(body.get('grant_type')).toBe('authorization_code');
            expect(body.get('code')).toBe('auth-code');
            expect(body.get('redirect_uri')).toBe(REDIRECT_URI);
            expect(body.get('code_verifier')).toBe(stored.verifier);
            expect(body.get('client_id')).toBe(CLIENT_ID);
            expect(call.headers?.authorization).toBeUndefined();
        });

        it('exchanges the code for tokens, persists them, and logs on success', async () => {
            const host = createFakePluginHost();
            host.queueResponse(tokenResponse());
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);

            await strategy.getAuthorizeUrl('state-4b');
            await strategy.handleCallback({ code: 'auth-code', state: 'state-4b' });

            expect(host.getVaultTokens()).toEqual({
                accessToken: 'access-1',
                refreshToken: 'refresh-1',
                expiresAt: expect.any(String),
            });
            expect(host.logger.info).toHaveBeenCalledWith('spotify authorisation completed');

            // The verifier is single-use: it is consumed once the callback succeeds.
            expect(host.storageKeys()).not.toContain('oauth.pkce.state-4b');
        });

        it('throws when the token endpoint responds with a non-2xx status', async () => {
            const host = createFakePluginHost();
            host.queueResponse(tokenResponse({ status: 400, statusText: 'Bad Request', body: '' }));
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);
            await strategy.getAuthorizeUrl('state-5');

            await expect(strategy.handleCallback({ code: 'auth-code', state: 'state-5' })).rejects.toThrow('Spotify token request failed (HTTP 400)');
        });

        it('names an expired authorization rather than reporting it as a bare 400', async () => {
            // Since 20 July 2026 a refresh token expires six months after the authorization that
            // minted it, and this is how that arrives. A station that worked yesterday needs one
            // reconnect, so "HTTP 400" alone sends an operator looking for a fault instead.
            const host = createFakePluginHost();
            host.queueResponse(
                tokenResponse({
                    status: 400,
                    statusText: 'Bad Request',
                    body: '{"error":"invalid_grant","error_description":"Refresh token revoked"}',
                }),
            );
            host.seedTokens({ accessToken: 'old-access', refreshToken: 'six-months-old', expiresAt: String(Date.now() - 1000) });
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);

            await expect(strategy.getBearer()).rejects.toThrow(/six months|reconnect Spotify/);
        });

        it('passes an unfamiliar token-endpoint error code through without inventing a cause for it', async () => {
            const host = createFakePluginHost();
            host.queueResponse(tokenResponse({ status: 400, statusText: 'Bad Request', body: '{"error":"invalid_client"}' }));
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);
            await strategy.getAuthorizeUrl('state-5c');

            await expect(strategy.handleCallback({ code: 'auth-code', state: 'state-5c' })).rejects.toThrow(
                'Spotify token request failed (HTTP 400): invalid_client',
            );
        });

        it('throws when the token response carries no access token', async () => {
            const host = createFakePluginHost();
            host.queueResponse(tokenResponse({ body: '{"token_type":"Bearer"}' }));
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);
            await strategy.getAuthorizeUrl('state-6');

            await expect(strategy.handleCallback({ code: 'auth-code', state: 'state-6' })).rejects.toThrow(
                'Spotify token response carried no access token',
            );
        });
    });

    describe('getAccessToken / getOrCreateAccessToken', () => {
        it('returns null from getAccessToken when never connected', async () => {
            const host = createFakePluginHost();
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);

            await expect(strategy.getAccessToken()).resolves.toBeNull();
        });

        it('throws the "not connected yet" message from getOrCreateAccessToken when never connected', async () => {
            const host = createFakePluginHost();
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);

            await expect(strategy.getOrCreateAccessToken()).rejects.toThrow(
                'Spotify is not connected yet; authorise the plugin from its settings card',
            );
        });

        it('returns the stored access token mapped to AccessToken shape', async () => {
            const host = createFakePluginHost();
            host.seedTokens({ accessToken: 'stored-access', refreshToken: 'stored-refresh', expiresAt: String(Date.now() + 60_000) });
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);

            const token = await strategy.getAccessToken();
            expect(token?.access_token).toBe('stored-access');
            expect(token?.refresh_token).toBe('stored-refresh');
            expect(token?.token_type).toBe('Bearer');
            expect(token?.expires_in).toBeGreaterThan(0);
        });

        it('removeAccessToken clears the in-memory cache so the vault is re-read', async () => {
            const host = createFakePluginHost();
            host.seedTokens({ accessToken: 'a1', expiresAt: String(Date.now() + 60_000) });
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);

            await strategy.getAccessToken();
            strategy.removeAccessToken();

            // Simulate the vault being cleared out from under the strategy.
            (host.oauth.getTokens as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined);
            await expect(strategy.getAccessToken()).resolves.toBeNull();
        });
    });

    describe('missingScopes', () => {
        const stale = () => ({ accessToken: 'old-access', refreshToken: 'old-refresh', expiresAt: String(Date.now() - 1000) });
        const everything = SPOTIFY_SCOPES.join(' ');

        it('says nothing about a record that does not say what it was granted', async () => {
            const host = createFakePluginHost();
            host.seedTokens({ accessToken: 'access-1', refreshToken: 'refresh-1', expiresAt: String(Date.now() + 3_600_000) });

            await expect(new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI).missingScopes()).resolves.toEqual([]);
        });

        it('says nothing when there is no connection at all', async () => {
            await expect(new HostVaultAuthStrategy(createFakePluginHost(), CLIENT_ID, REDIRECT_URI).missingScopes()).resolves.toEqual([]);
        });

        it('learns the grant from a refresh and names what it lacks', async () => {
            const host = createFakePluginHost();
            host.queueResponse(tokenResponse({ body: '{"access_token":"fresh-access","expires_in":3600,"scope":"streaming user-top-read"}' }));
            host.seedTokens(stale());
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);

            await strategy.getBearer();

            expect(host.getVaultTokens()?.scope).toBe('streaming user-top-read');
            const missing = await strategy.missingScopes();
            expect(missing).toContain('user-read-recently-played');
            expect(missing).not.toContain('streaming');
        });

        it('keeps the grant when a refresh omits it', async () => {
            const host = createFakePluginHost();
            host.queueResponse(tokenResponse({ body: '{"access_token":"fresh-access","expires_in":3600}' }));
            host.seedTokens({ ...stale(), scope: everything });
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);

            await strategy.getBearer();

            expect(host.getVaultTokens()?.scope).toBe(everything);
            await expect(strategy.missingScopes()).resolves.toEqual([]);
        });
    });

    describe('refresh flow', () => {
        it('refreshes a stale token via getBearer and persists the new one', async () => {
            const host = createFakePluginHost();
            host.queueResponse(tokenResponse({ body: '{"access_token":"fresh-access","expires_in":3600}' }));
            host.seedTokens({ accessToken: 'old-access', refreshToken: 'old-refresh', expiresAt: String(Date.now() - 1000) });
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);

            const bearer = await strategy.getBearer();

            expect(bearer).toBe('fresh-access');
            expect(host.calls).toHaveLength(1);
            const body = new URLSearchParams(host.calls[0].body);
            expect(body.get('grant_type')).toBe('refresh_token');
            expect(body.get('refresh_token')).toBe('old-refresh');
            expect(host.getVaultTokens()).toMatchObject({ accessToken: 'fresh-access', refreshToken: 'old-refresh' });
        });

        it('keeps the prior refresh token when Spotify omits a new one', async () => {
            const host = createFakePluginHost();
            host.queueResponse(tokenResponse({ body: '{"access_token":"fresh-access","expires_in":3600}' }));
            host.seedTokens({ accessToken: 'old-access', refreshToken: 'old-refresh', expiresAt: String(Date.now() - 1000) });
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);

            await strategy.getBearer();

            expect(host.getVaultTokens()?.refreshToken).toBe('old-refresh');
        });

        it('treats a token within the expiry skew as stale and refreshes it', async () => {
            const host = createFakePluginHost();
            host.queueResponse(tokenResponse({ body: '{"access_token":"fresh-access","expires_in":3600}' }));
            host.seedTokens({
                accessToken: 'about-to-expire',
                refreshToken: 'refresh-x',
                expiresAt: String(Date.now() + TOKEN_EXPIRY_SKEW_MS - 1),
            });
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);

            const bearer = await strategy.getBearer();

            expect(bearer).toBe('fresh-access');
            expect(host.calls).toHaveLength(1);
        });

        it('does not refresh a healthy token via getBearer', async () => {
            const host = createFakePluginHost();
            host.seedTokens({ accessToken: 'healthy-access', refreshToken: 'refresh-y', expiresAt: String(Date.now() + 60_000) });
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);

            const bearer = await strategy.getBearer();

            expect(bearer).toBe('healthy-access');
            expect(host.calls).toHaveLength(0);
        });

        it('forceRefresh refreshes even a healthy token', async () => {
            const host = createFakePluginHost();
            host.queueResponse(tokenResponse({ body: '{"access_token":"forced-fresh","expires_in":3600}' }));
            host.seedTokens({ accessToken: 'healthy-access', refreshToken: 'refresh-z', expiresAt: String(Date.now() + 60_000) });
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);

            const bearer = await strategy.forceRefresh();

            expect(bearer).toBe('forced-fresh');
            expect(host.calls).toHaveLength(1);
        });

        it('throws a specific error when a stale token has no refresh token stored', async () => {
            const host = createFakePluginHost();
            host.seedTokens({ accessToken: 'expired-access', expiresAt: String(Date.now() - 1000) });
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);

            await expect(strategy.getBearer()).rejects.toThrow(
                'Spotify access token has expired and no refresh token is stored; re-authorise the plugin',
            );
        });

        it('coalesces concurrent refreshes into a single token request', async () => {
            const host = createFakePluginHost();
            let fetchCalls = 0;
            host.setFetchImpl(async () => {
                fetchCalls += 1;
                return fakeHostFetchResponse({
                    body: '{"access_token":"fresh-once","expires_in":3600}',
                    url: 'https://accounts.spotify.com/api/token',
                });
            });
            host.seedTokens({ accessToken: 'old-access', refreshToken: 'old-refresh', expiresAt: String(Date.now() - 1000) });
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);

            const [first, second, third] = await Promise.all([strategy.getBearer(), strategy.getBearer(), strategy.getBearer()]);

            expect(first).toBe('fresh-once');
            expect(second).toBe('fresh-once');
            expect(third).toBe('fresh-once');
            expect(fetchCalls).toBe(1);
        });
    });

    // The hourly refresh and a reconnect both write the tokens, and the reconnect has to win whichever
    // finishes last: the other way round the operator's new account is silently swapped for the old one.
    describe('a sign-in that overtakes work on the old account', () => {
        const NEW_TOKENS = '{"access_token":"new-access","refresh_token":"new-refresh","expires_in":3600}';

        /** A strategy holding a stale token for the old account, whose refresh answers only when told to. */
        async function withRefreshHeldOpen(signInBody = NEW_TOKENS) {
            const host = createFakePluginHost();
            let answerRefresh: (response: Response) => void = () => {};
            host.setFetchImpl(async (_url, init) => {
                if (String(init?.body).includes('grant_type=refresh_token')) return new Promise<Response>(resolve => (answerRefresh = resolve));
                return new Response(signInBody, { status: 200 });
            });
            host.seedTokens({ accessToken: 'old-access', refreshToken: 'old-refresh', expiresAt: String(Date.now() - 1000) });
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);
            const waiting = strategy.getBearer();
            await vi.waitFor(() => expect(host.fetch).toHaveBeenCalledTimes(1));
            return { host, strategy, waiting, answerRefresh: (response: Response) => answerRefresh(response) };
        }

        async function signIn(strategy: HostVaultAuthStrategy): Promise<void> {
            await strategy.getAuthorizeUrl('state-new');
            await strategy.handleCallback({ code: 'auth-code', state: 'state-new' });
        }

        it('is not overwritten by a refresh that answers afterwards', async () => {
            const { host, strategy, waiting, answerRefresh } = await withRefreshHeldOpen();

            await signIn(strategy);
            answerRefresh(new Response('{"access_token":"old-again","refresh_token":"old-rotated","expires_in":3600}', { status: 200 }));

            await expect(waiting).resolves.toBe('new-access');
            await expect(strategy.getBearer()).resolves.toBe('new-access');
            expect(host.getVaultTokens()).toMatchObject({ accessToken: 'new-access', refreshToken: 'new-refresh' });
        });

        it('is not reported as a failure when Spotify refuses the old account’s refresh', async () => {
            const { strategy, waiting, answerRefresh } = await withRefreshHeldOpen();

            await signIn(strategy);
            answerRefresh(new Response('{"error":"invalid_grant"}', { status: 400 }));

            await expect(waiting).resolves.toBe('new-access');
        });

        it('does not hang when the new token is itself about to expire', async () => {
            const { strategy, waiting, answerRefresh } = await withRefreshHeldOpen('{"access_token":"brief","refresh_token":"r","expires_in":1}');

            await signIn(strategy);
            answerRefresh(new Response('{"access_token":"old-again","expires_in":3600}', { status: 200 }));

            await expect(waiting).resolves.toBe('brief');
        });

        it('is what the vault holds when a refresh was already being saved', async () => {
            const { host, strategy, waiting, answerRefresh } = await withRefreshHeldOpen();
            const save = vi.mocked(host.oauth.saveTokens).getMockImplementation()!;
            let finishOldSave: () => void = () => {};
            vi.mocked(host.oauth.saveTokens).mockImplementationOnce(async tokens => {
                await new Promise<void>(resolve => (finishOldSave = resolve));
                await save(tokens);
            });
            answerRefresh(new Response('{"access_token":"old-again","refresh_token":"old-rotated","expires_in":3600}', { status: 200 }));
            await vi.waitFor(() => expect(host.oauth.saveTokens).toHaveBeenCalledTimes(1));

            const signedIn = signIn(strategy);
            await vi.waitFor(() => expect(host.fetch).toHaveBeenCalledTimes(2));
            // Long enough for a sign-in that did not wait its turn to have saved already.
            await new Promise(resolve => setTimeout(resolve, 10));
            finishOldSave();
            await Promise.all([signedIn, waiting]);

            expect(host.getVaultTokens()).toMatchObject({ accessToken: 'new-access' });
        });

        it('is not replaced in memory by a vault read that started before it', async () => {
            const host = createFakePluginHost();
            host.setFetchImpl(async () => new Response(NEW_TOKENS, { status: 200 }));
            let answerRead: (tokens: Record<string, string>) => void = () => {};
            vi.mocked(host.oauth.getTokens).mockImplementationOnce(() => new Promise(resolve => (answerRead = resolve)));
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);
            const waiting = strategy.getBearer();

            await signIn(strategy);
            answerRead({ accessToken: 'old-access', refreshToken: 'old-refresh', expiresAt: String(Date.now() + 60 * 60 * 1000) });

            await expect(waiting).resolves.toBe('new-access');
            await expect(strategy.getBearer()).resolves.toBe('new-access');
        });

        it('still saves the refresh after a save that failed', async () => {
            const host = createFakePluginHost();
            host.setFetchImpl(async () => new Response(NEW_TOKENS, { status: 200 }));
            host.seedTokens({ accessToken: 'old-access', refreshToken: 'old-refresh', expiresAt: String(Date.now() - 1000) });
            vi.mocked(host.oauth.saveTokens).mockRejectedValueOnce(new Error('database away'));
            const strategy = new HostVaultAuthStrategy(host, CLIENT_ID, REDIRECT_URI);

            await expect(strategy.getBearer()).rejects.toThrow('database away');
            await strategy.forceRefresh();

            expect(host.getVaultTokens()).toMatchObject({ accessToken: 'new-access' });
        });
    });
});
