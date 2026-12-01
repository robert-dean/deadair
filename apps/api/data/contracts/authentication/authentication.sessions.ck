options {
    keys: {
        area: authentication
        subarea: sessions
    }
    services: {
        SessionsService: "#src/modules/authentication/sessions.service.js"
    }
}

operation /auth/logout: {
    post: { # revoke the caller's current session (self sign-out). Deliberately carries no policy gate: signing out must always clear the browser's httpOnly refresh cookie, including for a caller whose access token has already expired. A 401 here would leave a 30-day refresh cookie behind that silently signs the user back in on the next page load. SessionsService revokes the session only when the caller is actually authenticated; an anonymous caller still gets 204 and a cleared cookie.
        name: Logout
        mcp: exclude
        service: SessionsService.revokeCurrentSession
        security: none
        response: {
            204:
        }
    }
}

operation /auth/revoke: {
    post: { # End the session a refresh token belongs to, and every session refreshed from it. For an app that holds its own refresh token: call it when signing out, alongside /auth/logout. Needs no bearer, since the app's may have expired, and answers 204 whatever the token was, because a token that ends nothing (expired, already revoked, not the station's) is a sign-out that already happened.
        name: Revoke refresh token
        mcp: exclude
        service: SessionsService.revokeRefreshToken
        security: none
        request: {
            application/json: RevokeRefreshTokenRequest
        }
        response: {
            204:
        }
    }
}

# ── Who am I ────────────────────────────────────────────────────────────────────────────
#
# Roles are resolved per request from the tuple store and never live in the token: the JWT
# carries no roles and the token response's `scope` is empty. So a client that wants to know
# whether to DRAW an operator control, rather than draw it and be told 403, has exactly this one
# way to find out. The answer is a hint about what to show; the API stays the gate on every
# operation regardless.

operation /auth/session: {
    get: { # Who the caller is and which platform roles they hold
        name: Read session
        service: SessionsService.readCurrentSession
        security: {
            # The read floor rather than `policy: none`. A signed-in actor holding no role can do
            # nothing else either, so answering 403 here says the same thing every other read
            # would say — and both platform roles grant it, which is the point of asking.
            policy: platform.view
        }
        response: {
            200: {
                application/json: AuthSession
            }
        }
    }
}

# ── Where I am signed in ────────────────────────────────────────────────────────────────
#
# The caller's own sessions, and ending them. Never anybody else's: the service lists the caller's
# sessions from the library's per-subject index and ends only one found there, so a session token
# that belongs to somebody else answers 404 exactly as one that never existed does.

operation /auth/sessions: {
    get: { # Every device the caller is signed in on, newest first. The one making this request is marked `isCurrent`
        name: List my sessions
        mcp: exclude
        service: SessionsService.listForCurrentUser
        security: {
            # The same floor as the account's API keys. A request made with a key passes it and is
            # refused by the service, because a key has no session of its own to list beside.
            policy: platform.view
        }
        response: {
            200: {
                application/json: SessionList
            }
        }
    }
}

operation /auth/sessions/sign-out-others: {
    post: { # Sign out every device the caller is signed in on except this one
        name: Sign out my other sessions
        mcp: exclude
        service: SessionsService.revokeMyOtherSessions
        security: {
            policy: platform.view
        }
        response: {
            200: {
                application/json: SessionsEnded
            }
        }
    }
}

operation /auth/sessions/{sessionToken}: {
    params: {
        sessionToken: string(max=255)
    }
    delete: { # Sign out one of the caller's own devices. A session that is not the caller's answers 404, as one that does not exist does
        name: End my session
        mcp: exclude
        service: SessionsService.revokeMine
        security: {
            policy: platform.view
        }
        response: {
            204:
        }
    }
}
