import type { AuthSession, RevokeRefreshTokenRequest, SessionList, SessionsEnded } from './types/authentication.types.js';
import { reviveSessionList } from './types/authentication.types.js';
import type { SdkFetch } from '../sdk-options.js';
import { bigIntReplacer, parseJson } from '../sdk-options.js';

/**
 * generated from [authentication.sessions.ck](../../../../apps/api/data/contracts/authentication/authentication.sessions.ck)
 */
export class AuthenticationSessionsClient {
    constructor(private fetch: SdkFetch) {}

    /**
     * @name Logout
     * @description revoke the caller's current session (self sign-out). Deliberately carries no policy gate: signing out must always clear the browser's httpOnly refresh cookie, including for a caller whose access token has already expired. A 401 here would leave a 30-day refresh cookie behind that silently signs the user back in on the next page load. SessionsService revokes the session only when the caller is actually authenticated; an anonymous caller still gets 204 and a cleared cookie.
     */
    async logout(): Promise<void> {
        await this.fetch(`/auth/logout`, { method: 'POST' });
    }

    /**
     * @name Revoke refresh token
     * @description End the session a refresh token belongs to, and every session refreshed from it. For an app that holds its own refresh token: call it when signing out, alongside /auth/logout. Needs no bearer, since the app's may have expired, and answers 204 whatever the token was, because a token that ends nothing (expired, already revoked, not the station's) is a sign-out that already happened.
     */
    async revokeRefreshToken(body: RevokeRefreshTokenRequest): Promise<void> {
        await this.fetch(`/auth/revoke`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body, bigIntReplacer),
        });
    }

    /**
     * @name Read session
     * @description Who the caller is and which platform roles they hold
     */
    async readSession(): Promise<AuthSession> {
        const result = await this.fetch(`/auth/session`, { method: 'GET' });
        return await parseJson<AuthSession>(result);
    }

    /**
     * @name List my sessions
     * @description Every device the caller is signed in on, newest first. The one making this request is marked `isCurrent`
     */
    async listMySessions(): Promise<SessionList> {
        const result = await this.fetch(`/auth/sessions`, { method: 'GET' });
        return reviveSessionList(await parseJson<SessionList>(result));
    }

    /**
     * @name Sign out my other sessions
     * @description Sign out every device the caller is signed in on except this one
     */
    async signOutMyOtherSessions(): Promise<SessionsEnded> {
        const result = await this.fetch(`/auth/sessions/sign-out-others`, { method: 'POST' });
        return await parseJson<SessionsEnded>(result);
    }

    /**
     * @name End my session
     * @description Sign out one of the caller's own devices. A session that is not the caller's answers 404, as one that does not exist does
     */
    async endMySession(sessionToken: string): Promise<void> {
        await this.fetch(`/auth/sessions/${encodeURIComponent(sessionToken)}`, { method: 'DELETE' });
    }
}
