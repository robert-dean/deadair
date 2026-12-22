# Internals: signing in, both ways

Where the identity providers come from, who may join through one, how a link is made and undone, and
what the station does with the Google variables it used to read. Then the other direction: the station
as an OAuth authorization server, for apps that connect to it as one of its people. The always-loaded index is
[`CLAUDE.md`](../../CLAUDE.md); the chassis the module sits on is [`apps/api/CLAUDE.md`](../../apps/api/CLAUDE.md).

## Where the providers come from

**The console's list is the only source, and it is read on every lookup.** `signin.providers` is a
`list` setting in the `signin` group, one row per OpenID Connect provider: name, button text,
issuer, client id, client secret, scopes, extra authorize parameters. `SettingsOidcProviderSource`
is the `OidcProviderSource` the library's registry asks, and since
`@maroonedsoftware/authentication` 6 the registry asks on every lookup, so a row added, edited or
deleted in the console applies to the next sign-in with no restart. The registry keys its discovery
cache on a fingerprint of issuer, client id, secret and `allowInsecureIssuer`, which is what makes a
rotated secret rediscover rather than keep signing with the old one.

**A provider's client secret is a row secret**, encrypted per cell and stored as its own
`deadair.settings` row under `signin.providers/<rowId>/clientSecret`
(`modules/shared/config.rows.ts`, which the plugin configs used first). `SettingsService` splits a
submitted list into the rows it stores and the cells it encrypts, deletes the cell of a row that was
removed, and refuses a list that is not JSON text rather than reading it as no rows and deleting
every secret. The source decrypts in a scope of its own, because `EncryptionProvider` is scoped and
the registry holding the source is a singleton.

**`resolveSigninProviders` is tolerant on the resolver rule**: a row it cannot use (a name that is
not a lowercase slug, a missing button, issuer or client id, an issuer that is not http or https)
is skipped and named in the log once, and costs no other row. `openid` is always among the scopes.
A secret that does not decrypt is taken as written, as `resolveMailSettings` does, for a row seeded
by hand. `GET /auth/login/oidc/providers`, which the sign-in page asks before anybody is signed in,
answers through the same resolver, so a row the station cannot sign in through is not offered as a
button either.

**A provider's name is recorded on every account linked through it**
(`actors_oidc_factors.provider`), so renaming a row orphans those links. The console says so beside
the column. **One redirect address serves every provider**, `APP_BASE_URL` followed by
`/api/auth/login/oidc/callback`, because the state the station hands out with each sign-in names
the provider it began with. The settings page shows it with a Copy button: a `note` in the `signin`
group (`signin.redirectAddress`) whose value arrives as a derived setting, built by the same
`oidcRedirectUri` the source hands the registry, so what the operator pastes cannot disagree with
what the station sends.

**The callback answers its own policy header.** It is a page the API serves, so none of the
console's headers in nginx reach it. Its one inline script carries a nonce that ServerKit mints
fresh on every call, and the response goes out under `default-src 'none'` with only that nonce
allowed to run (`AuthenticationService.redirectPage`, declared as a response header in
`authentication.ck`). The nonce used to be discarded, so the page went out with no policy at all.

**The list offers presets** (`SIGNIN_PROVIDER_PRESETS`): Google, Microsoft, Authelia, Authentik and
Keycloak, each filling the name, the button and the issuer, or the issuer's shape with
`auth.example.com` and a placeholder segment where it depends on the operator's own server. Nothing
fills the client id or secret. That is the provider's to issue, and the only way round it, dynamic
client registration, is closed to an outside app at Google and Authelia and needs a token copied
from Keycloak anyway. A test holds every preset, given a client id, to a row the resolver keeps.

**`GET /settings/signin/check` asks each provider whether it answers**, through
`OidcProviderRegistry.getConfiguration`, which is the discovery a sign-in runs rather than a second
fetch of the discovery document that could pass where sign-in fails. It also returns the resolver's
warnings as sentences, because a dropped row is a button that silently never appears. The console
asks once per saved provider list (the query is keyed on the stored value), never on focus or a
timer, since each ask reaches every issuer. `problemOf` puts the two failures an operator causes
most into words: `ENOTFOUND` for a host that is not there, and a `Response` cause for a wrong issuer
path, which `openid-client` reports as "unexpected HTTP response status code" without the status.
It is manage-only, on the argument that reaching out to an address is an operator's action.

## Who may join

**An identity the station already knows signs in whatever the allowlist says.** The library
resolves a callback to an account by `(provider, subject)` first and then, when the provider
vouches for the address, by the account holding that email factor (the auto-link). Either answer
signs in; neither consults `signin.allowlist`.

**Anybody else gets an account only when the allowlist names their provider-verified address or its
domain.** The gate is in `provisionOidcNewUser`, on the library's `new-user` answer, and not in the
`auth.factor.oidc.profile.allowed` policy, for three reasons: the library has done both lookups by
then, so a policy would repeat them and could drift from them; the policy has no `intent`, so it
would block an administrator linking a provider the list does not name to their own account; and
`new-user` has written nothing yet, so refusing there is clean. An unverified address is never held
against the list, because it is whatever the person typed at the provider. A domain covers itself
only, not its subdomains.

**`email_unverified` is refused before the allowlist is read**: an account with the address exists
but the provider does not vouch for it, and a second account would shadow the first. An admitted
newcomer gets the `listener` role through `PermissionsService.writeDirect`, as onboarding grants
`admin`, and nothing more.

**Every refusal lands on the console's own callback page** with `?error=<code>` and a sentence in
`error_description`, never an exception's message in the URL: `not_allowed`, `email_unverified`,
`oidc_failed` for anything else, or the provider's own error. `OidcSignInRefused` carries the code
and the sentence.

**A callback is honoured only in the browser that started it.** The library trusts whichever stored
state record a callback's `state` names, and the PKCE verifier and nonce live in that record, so they
prove nothing about the browser. Without a binding, somebody could begin a sign-in, stop at the
provider's redirect and send the callback URL to somebody else, whose console would be signed in as
them; a link the same way puts the victim's identity on the attacker's account. So both places a flow
begins (`handleOidcStartLogin` and `registerOidcFactor`) put the `state` in the `deadair.oidc`
httpOnly cookie through the `ResponseCookieJar`, for as long as the state lives, and the callback
compares it before `completeAuthorization` reads anything, refusing a mismatch as `not_started_here`.
SameSite=Lax is enough, because the provider returns the browser with a top-level GET. Two details
are deliberate: the cookie is cleared only by a callback that MATCHED it, since clearing on a mismatch
would let somebody else's link cancel the sign-in this browser has in flight; and one cookie holds one
state, so a second sign-in started in another tab wins and the first tab is asked to start again. A
provider's own `?error=` skips the check and is still reported as `provider_error`. Only the web
console starts these flows, so no app is affected.

## Passkeys

**A passkey's relying party is the address the browser is on, held to the addresses the station is
deployed at.** A self-hosted station has no fixed domain, so `PasskeyRelyingParty` reads it per
request from `Origin` and answers `{ rpId, rpOrigin }` only when that origin is `SPA_BASE_URL`,
`APP_BASE_URL` or `stream.publicUrl` (and `localhost` under `NODE_ENV=development`). Echoing the
origin back unchecked is the tempting fix and the wrong one: a page on another domain would be handed
a challenge its own passkey could answer, which is the phishing passkeys exist to stop. Every passkey
call goes through it: registration, passkey sign-in, the passkey second step and invitation
acceptance. Before it, registration used `'deadair'` and sign-in `localhost`, so no real browser
could use any of the passkey routes.

**WebAuthn needs a secure context**, so a station opened over plain `http://` on a LAN address offers
no passkey anywhere: `passkeysAvailable()` in the console is false there and every passkey control is
hidden rather than failing. The phone apps and the desktop app answer authenticator codes and
emailed codes (`ChallengeFactors.kt`, `AccountState.swift`, and on the desktop
`ChallengeFactors.Email` and `SessionManager.SendEmailCodeAsync`), sending an emailed one through
`POST /auth/factors/start` and redeeming it with the `code` grant, as the console does. The desktop
and iOS apps do not answer a passkey, so there a passkey is a browser second step and the invite page
says so.

**The Android app answers a passkey as well, and the station has to be told who is asking.** A native
app sends no `Origin`, and the assertion Credential Manager makes names the APP in its `clientDataJSON`:
`android:apk-key-hash:` and the base64url SHA-256 of the signing certificate. fido2-lib accepts that
origin, but only as the single expected origin fixed when the challenge is issued, so the app names its
own in `x-deadair-app-origin` when it starts the challenge. `PasskeyRelyingParty.resolveForAssertion`
answers that with the station's public host (`stream.publicUrl`, else `SPA_BASE_URL`/`APP_BASE_URL`) as
the relying party, which is the host the console registered the passkey at, and the app's origin as the
expected one, and only when it is https and the certificate is one the station vouches for: the
published app's (`OFFICIAL_ANDROID_CERTIFICATES` in `android.apps.ts`) or one listed in
`signin.androidCertificates`, which is how a debug build is let in. Accepting the header unchecked would
change nothing about phishing, since Android will not hand an app a passkey its host does not vouch for,
but it would make the station's answer depend on what a caller claims; held to the list, an app can name
only an origin it could genuinely have. Registration never comes here: a passkey is made in the console
and only proved from the app. The same list is published at `/.well-known/assetlinks.json`
(`assetlinks.router.ts`, both packages, `delegate_permission/common.get_login_creds`), which is what
Credential Manager reads from the host before it lets the app use the passkey; each station serves it
for itself because each is on its operator's own domain. So a station with no public https address has
no passkey in the app, and says so (`E10014`) rather than starting one that cannot be answered.

**Two things that broke the app's half before it worked.** The start response carried `rawChallenge`, a
Buffer that goes over the wire as `{"type":"Buffer","data":[...]}`; nothing read it and the Kotlin SDK,
typing it as bytes, could not decode the response at all, so it is dropped. And the generated clients
form-encode `/auth/token` by default, which cannot carry the `fido` grant's `credential` object (a form
field is text, and the contract refuses it as `{"credential":"Expected object"}`), so the app sends that
one grant as JSON through the SDK's own runtime. A passkey challenge is also shared between the console
and the app for its five minutes, because the library hands back the live challenge for the same actor
and factor; started in a browser and answered from the app inside that window, it carries the web origin
and is refused, and starting again after it expires is the way out.

**An emailed code signs in and never steps up.** `StrongFactorGate` excludes email, password and
oidc from every step-up, so the desktop's step-up dialog asks only for an authenticator: an account
whose only strong factor is a passkey makes those changes on the console, and one with nothing
stronger than email is never asked.

**The station sends a challenge as standard base64 and the browser writes it into clientData as
base64url.** `auth/webauthn.ts` decodes either, and a scripted authenticator has to encode the same
way or `fido2-lib` refuses it as "not properly encoded base64url".

## Invitations

**An invitation is the other way in, and the only one that can make an admin.** An admin names an
address and a role (`users/invitations.ck`); the station mints a `di_` token, stores its sha256 and
a copy sealed with the root key (the party pass's pattern, so the console can show an open link
again), and the link is `/invite#<token>`. One pending invitation per address, held by a partial
unique index; inviting the address again withdraws the first, which is how a resend works. An
admin's link lasts 48 hours and a listener's a week, and expiry is read off `expires_at` rather than
swept. Nothing in `deadair.invitations` is ever deleted.

**Accepting makes the account an onboarded admin has, plus a second step, all at once.**
`InvitationAcceptService` has three public routes and none is a GET or is called on page load, so a
mail scanner fetching the link spends nothing. `details` changes nothing. `start` checks the
password's strength and registers an authenticator or a passkey against an account id chosen then,
for an account that does not exist yet; the id waits in the cache under the registration. `accept`
makes the actor with that id, spends the invitation in one conditional `update` (which is what makes
it single-use under a race), writes the email and password factors, proves and writes the second
factor, and assigns the role on the inviter's authority. All of it is the request's transaction, so
a wrong code or a refused passkey leaves no account and an open invitation. The address is the
invited one and the person cannot change it there; an admin never can.

**An address that already has an account is refused, at invitation and again at acceptance,** with
`INVITATION_ALREADY_MEMBER`: an invitation that could attach a role to an existing account would let
whoever holds the link skip that account's own second step.

## Linking and unlinking

**A link is an ordinary factor registration** (`POST /auth/factors/register` with
`{ method: 'oidc', provider }`), behind the same recent-strong-factor gate as enrolling anything
else. It begins an authorization with `intent: 'link'` for the signed-in account and answers the
provider's address. The callback sees `result.intent === 'link'`, stashes nothing, and lands on
`/settings/security?linked=<provider>`: there is nobody to sign in, the person linking already is.

**The library refuses a link to an identity another account holds** with a 409 whose details name
the provider (reason `subject_taken` in the audit). The callback sends that to
`/settings/security?link_error=already_linked` rather than to a sign-in page telling a signed-in
person they are not.

**Unlinking is refused when the provider is the account's only way in**: no password, no other
provider, and no email address the station could mail a sign-in link to (an email factor counts only
while mail is configured). An account created through a provider starts out exactly like that.

**An account with no password cannot use the listener apps**, which sign in with a password and then
a second step (an authenticator's code, an emailed one, or on Android a passkey). Password sign-in
stays.

## How long a sign-in lasts

**A session lasts thirty days and its access token one hour, and the two are set separately.** Both
live in `session.options.ts`. `SESSION_TOKEN_LIFETIME` is the refresh token's life and the default
lifetime of every session created without one of its own, which is every console and app sign-in; a
refresh never extends a session, so it is also the longest a sign-in lasts. `ACCESS_TOKEN_LIFETIME` is
the bearer's alone. They were one value until `@maroonedsoftware/authentication` 6.9, so the bearer
lasted thirty days, and shortening it would have ended every sign-in after an hour.

Nothing has to happen on the hour. The console, iOS, Android and the desktop all answer a 401 by
refreshing once and retrying the request, so the first call after the hour costs one refresh. The
Stream Deck uses an API key, and nothing holds a bearer open on a socket. OAuth grants share these
options (the code grant and the refresh both mint through the same `AuthenticationSessionService`
with no lifetime of their own), so an MCP app's access token is an hour too, while its session keeps
the explicit `OAUTH_SESSION_LIFETIME`.

**A party guest's one token lasts as long as the pass.** A guest is given no refresh token, so
`PartyService.join` passes the pass's remaining lifetime to `issueTokenForSession` as well as to the
session; an hour's token would drop every guest an hour into the party.

**A step-up keeps the session's expiry.** Since 6.9 `rotateSession` and `updateSession` with no
`expiration` keep the session's `expiresAt`, so proving a factor twenty-nine days in leaves one day
rather than restarting the thirty.

**Enrolling a factor starts a new session, as a step-up does.** `verifyFactorRegistration` ends the
session the request came in on and binds the new factor to a new one in the same family. Adding the
factor to the existing session (`createOrUpdateSession`) would let a token stolen before the
enrolment pass the MFA policy and `StrongFactorGate` as though its holder had proved it. Both this
and the step-up call `rotateSession` with the factor as its fifth argument (6.11), so the new
session is written with the factor already on it: a separate `updateSession` afterwards could fail
once the old session was gone and sign the operator out mid-enrolment. The response carries the new
session's tokens, so a client must store them in place of the old ones; the console and the desktop
both do, and the refresh cookie follows the body's refresh token. Only that one session changes:
the account's other sessions, on other devices, are left as they were. A session that has already
ended answers 401 rather than being replaced by a fresh sign-in. Each rotation is one
`session.rotated` record, which the audit sink files as a `step_up`.

## Signing out ends the session on the station

**A sign-out ends the session by its refresh token, because the bearer has usually expired.** With an
hour-long access token, most sign-outs arrive with a dead bearer, and `/auth/logout` used to revoke
only the session a live bearer named. So the client forgot its tokens and the station kept the refresh
token valid for the rest of its thirty days. `revokeByRefreshToken` (`@maroonedsoftware/authentication`
6.10) verifies a refresh token without spending it and ends its session and every session refreshed
from it, recorded as a logout and never as a theft. It never throws, and it touches only the token's
own subject.

- **The console** presents its httpOnly refresh cookie to `POST /auth/logout`, which
  `SessionsService.revokeCurrentSession` reads from the `RequestCookieJar` and revokes before it checks
  the bearer. A bearer whose session the cookie has just ended is a finished sign-out, not a 403.
- **The apps** hold the refresh token themselves, and `/auth/logout` cannot take it in a body: every
  installed app posts it with none, and a route that declares a body answers a bodiless request 411.
  So they call `POST /auth/revoke` with `{ refreshToken }`, which needs no bearer and answers 204
  whatever the token was. A token that ends nothing is a sign-out that already happened, and a
  different answer would tell a caller which tokens are live. iOS, Android and the desktop call it
  after `/auth/logout`, with no bearer, and ignore its answer, so a station that predates the route
  (a 404) signs them out as before. The desktop's `SessionHandler` exempts it as it does the token
  endpoints, because a refresh there would spend the very token being revoked. An app released
  before this behaves exactly as it did.

## What ends a session

**A client ends a session when the station itself refuses the refresh, and on nothing else.** All
four keep this rule in one place: `isRefreshRefused` in the console, `SdkError.refusesRefresh` on iOS
and Android, `ApiError.RefusesRefresh` on the desktop.

A refusal is a 401 from `POST /auth/token` whose `WWW-Authenticate` names one of three things:

| Name | Meaning | Written by |
| --- | --- | --- |
| `invalid_request` | no token at all: a browser with no cookie, which is every first visit | `handleRefreshToken` |
| `invalid_token` | malformed, expired, replayed, a revoked family, or the session is gone | ServerKit's `refreshSession` |
| `invalid_grant` | the account behind the session is gone or switched off | `refuseIfSubjectIsGone` |

The challenge is the discriminator rather than the error body because the body carries no code: a
refusal renders as `{ statusCode: 401, message: 'Unauthorized' }`, which any framework could send,
while all four SDKs expose the response headers and the three apps already read this one to tell
sign-in refusals apart. It used to be any 4xx, which read every one of these as a dead token: the
station's own rate limiter, which answers 429 ahead of the route and does not exempt refresh, a
tunnel's or a WAF's 403, a proxy's 401 or 404, and a 408. None of them looked at the token, and the
apps deleted a good one over them. A proxy's 401 does not name one of the three because the refresh
carries no bearer, and RFC 6750 §3.1 has a challenge to a request without credentials leave the error
code out.

**So a refusal on this path has to use one of those names.** Anything else reads as the station being
unavailable, which is the safe way round: the token is kept, and the client makes one more attempt on
the next call or navigation. Nothing retries on a timer, so a token that can never be refreshed costs
one request per call rather than a loop. An edge that strips `WWW-Authenticate` from an answer would
leave a client holding a dead token until somebody signs out by hand; the console's own edge does not,
and the API lists the header in its CORS `exposeHeaders`.

**The apps do not rethrow the refresh's own status.** iOS and Android throw `SessionUnavailable` and
`SessionUnavailableException`, and the desktop hands back the caller's 401. A rethrown 403 from a WAF
would otherwise reach the roles read as "this account holds no roles" and wipe the cache.

The console's no-cookie case is the same rule from the other side: `invalid_request` is cached as an
anonymous verdict, which is what stops a page with no cookie asking once per redirect, and anything
that is not a refusal caches nothing, so the next navigation asks again.

## Where you are signed in

**A person lists and ends their own sessions, and nobody else's.** `GET /auth/sessions`,
`DELETE /auth/sessions/{sessionToken}` and `POST /auth/sessions/sign-out-others`
(`authentication.sessions.ck`, `SessionsService`) read the library's per-subject index for the
caller and nothing else. Ending one looks the token up in the caller's own list first, so somebody
else's token answers 404, the same as one that never existed: knowing a session's token is never
enough to end it. All three go through `requireAuthentication`, so an API key or a connected app is
refused. Neither ending asks for a step-up, as disconnecting an app does not: a stolen session gains nothing by
ending sessions, and the person who lost a device must be able to end it without the factor they lost. The console draws them as Signed-in devices in Settings,
Sign-in and security, with the device asking marked and offered no sign-out of its own.

## What admins did to an account

**Every admin action on somebody else's account is written down, in the same transaction as the
action.** Changing a role, switching an account off or on, signing it out everywhere and resetting
its second step each append a row to `deadair.user_audit_events` (`UserAuditRepository`) naming the
admin, the person, the action, the address the rate limiter keys on, and for a role change the role
before and after. Inside the transaction rather than best-effort, so an action that cannot be recorded
is not made. Not `station_events`, although that table has an `actor_id`: the activity feed is
readable by every listener and swept after the activity retention, and this is for those who manage
people and is kept. It is read on a person's page (`GET /users/{id}`, `platform.manage`) as
`adminActions`, newest first, and the console's person drawer lists it under "Changed by an admin".
Nothing was recorded before migration 0149, so an older account's history starts empty.

## An operator with only a password

**An admin who signs in with nothing stronger than a password is warned, not refused.** That was
decided, not defaulted: a station is often one person's on a home server, and locking its operator out
of the console until they find their phone is the outcome to avoid. `OperatorMfaBanner` reads the same
`GET /auth/factors` the security page does, only for an admin, and shows a warning on every page but
Sign-in and security until the account has an authenticator, a passkey or a linked provider. The
linked provider counts here, though `StrongFactorGate` never takes one as a step-up, because the
provider asks for its own second step. It cannot be dismissed, and a failed read of the factors shows
nothing rather than warning on a guess.

## Password lockout

**Five wrong passwords lock out the CALLER for five minutes, not the account.** The library's
`PasswordFactorService` spends one point per attempt under the actor's id, and keyed by that alone
anybody on the internet could keep the operator out of their own station with five guesses every
five minutes. `PasswordRateLimiter` (`password.rate.limiter.ts`) wraps the Redis limiter and
prefixes every key with the request's `clientAddress`, which the authorization context middleware
puts on the `AuthorizationContext` envelope beside `ipAddress`: the same `clientAddress` under
`TRUST_PROXY` the rate limiter keys on, never the raw peer, which behind the edge is nginx and would
put everybody back in one bucket. It is read when the limiter is called, not when it is built.

**An address with no account spends from the same limiter**, under `email:<address>` lowercased, so
it answers 401 five times and then 429 exactly as a real one does. Before, it answered 401 forever,
and the sixth try said whether the account existed. The cost of the per-caller key is the usual one:
a guesser spread over many addresses gets five tries from each, which is what the Argon2 cost and
the rate limiter in front are for.

## Changing a password

**`PUT /auth/password` is the one way to change a password, and it asks for the current one.**
`PasswordChangeService` (`password.change.service.ts`) is a route of its own rather than another arm
of `POST /auth/factors/register`, because that one creates a password and answers 409 when there is
one. A replacement goes through the library's `updatePasswordFactor`, which refuses any of the last
ten (`changePassword` does not); an account with no password gets one through `createPasswordFactor`
with nothing to prove. Once an authenticator or a passkey is enrolled, `StrongFactorGate` asks for it
too, exactly as enrolling anything does.

**A sign-in link used in the last ten minutes stands in for the current password.** Proving the inbox
is what a reset is, so the reset flow can be a sign-in link that lands on the password form rather
than a second kind of token with its own store, limiter and enumeration answers. It grants nothing a
sign-in link did not: whoever can read the inbox can already sign in, and an account with a strong
factor is asked for it at that sign-in and again here. The check reads the session's own factors
for an `email` one authenticated inside `LINK_STANDS_IN_FOR`, so an emailed second-step code counts
as well, which is right: that session proved the password a moment before.

**A wrong current password answers 400, not the library's 401.** The route is reached signed in, and
the console reads a 401 as a session that has ended. The 429 after too many wrong ones is passed
through unchanged, from the same caller-keyed limiter sign-in spends from.

**Every other session is signed out and every address is told.** The caller's own session stays, so
the page that asked is still signed in when the answer arrives. The `PasswordChanged` notice goes to
each active email factor after the commit, on the second-step reset notice's rule: a refused send is
logged and never undoes the change, and a station with no mail server changes the password anyway.

## Resetting a password

**A reset link is a sign-in link with `purpose: 'reset'`**, asked for at `POST /auth/login/start` with
`grant_type: 'link'`. `handleLinkStartLogin` issues the same `magiclink` challenge, spends from the same
`SignInMailLimiter` bucket and gives an address with no account the same synthetic answer; only the
template (`PasswordReset`) and the link's `redirect`, `PASSWORD_RESET_LANDING`, differ. Redeeming it is an
ordinary link sign-in through `issueOrChallenge`, so an enrolled authenticator or passkey is still asked
for, and the session it makes is the one `PUT /auth/password` lets set a password without the old one.
A separate reset token with its own store was the obvious design and is the one not built: it would
have needed its own limiter, its own enumeration answer and its own MFA story, each of which the
sign-in link already got right once.

## The Google variables

`GOOGLE_OIDC_CLIENT_ID`, `GOOGLE_OIDC_CLIENT_SECRET` and `GOOGLE_OIDC_ISSUER` used to build the only
provider there was. `seedSigninProvidersFromEnv` copies them into `signin.providers` once, at
`AuthenticationModule.start`, through `SettingsService` so the secret is stored as a row secret, and
records `signin.seededFromEnvironment` so an operator who deletes the Google row does not find it back
after the next restart. It never writes over a stored list, even an empty one, and never stops the
boot. Nothing else reads the variables. The seed, and the variable's entry in
`scrub.process.env.ts`, go in a later release.

## Apps that connect as somebody: the station as an OAuth authorization server

The other direction: not the station signing people in through somebody else's provider, but an app
(a Claude connector, first) signing in to the station as one of its people. The flow is
`@maroonedsoftware/authentication`'s `OAuthAuthorizationServer`; `modules/oauth` supplies the stores,
the addresses and the switches, and nothing happens until `oauth.enabled` is on.

**The issuer is the origin** (`OAuthOptions`), so the RFC 8414 and RFC 9728 documents are at the
root, which every edge forwards with the path kept (`docs/internals/deployment.md`). The MCP endpoint
is the resource, `<origin>/api/mcp`.

**A grant is a session.** Approving on the console's `/oauth/authorize` stashes nothing new about the
person: the token endpoint mints an ordinary session for them, with their login claims and factors,
`claims.oauth` naming the app, the resource and the grant, and the resource as its **audience**. The
JWT issuer asks for that audience at the MCP path and the station's own everywhere else
(`issuers/jwt.authentication.issuer.ts`), so the app's token is refused by every other route and a
console session is refused at `/mcp`, with no route having to ask. The `oauth.grant` policy on the MCP
route is the second lock: it reads the grant, and refuses everything while the switch is off. A grant
session lasts seven days (`OAUTH_SESSION_LIFETIME`); the app refreshes it, and a refresh is refused
for a revoked grant or the wrong client.

**A refresh token repeated within thirty seconds is a retry, not a theft.** Refresh tokens rotate, and
a token presented twice otherwise revokes its whole family, which is permanent for the app. Clients
sharing one connector can refresh at once, and a client can lose the answer and retry, so
`REFRESH_REUSE_GRACE` answers a repeat inside the window with the pair the first exchange issued.
The client check still runs on the repeat, and after the window a replay revokes the family as before.

**A refused token request is logged, because nothing else would.** The endpoint renders RFC 6749's 400
itself, so the error middleware never sees it. `oauth: token refused` names the error, the grant type
and the client, never a token or code. Sessions live in Redis and grants in Postgres, so a Redis that
comes back empty leaves an app connected with no tools; these lines, repeating `invalid_grant` for a
`refresh_token`, are how that looks from here.

**A grant has a ceiling, the one an API key has, and its tuples are never stored.** The session acts
as the person, and `UserActor.grant` narrows it to the station scopes the grant holds (`view`,
`manage`), read through `delegatedGrants` by every check that narrows a key: the platform policies,
`AccessControlService`, `hasPlatformRole`. `requireAuthentication` refuses a grant outright, as it
refuses a key, so an app can never approve another app or mint a key, and the step-up policy refuses
one too, because a grant's session carries the factors of the session it was approved from, with their
original times, and would otherwise pass a step-up for a while after approval. The ceiling comes from
the `oauthgrant` namespace in `core.perm`, a copy of `apikey`, so a grant can never exceed its owner.
Its tuples are DERIVED from the grant row's `scope` column by `DeadairPermissionsTupleRepository`
(`oauth.grant.tuples.ts`) rather than written, because the OAuth library already writes that column at
every code exchange and rewrites it on every re-approval, and a stored copy would have to be kept in
step with it. The middleware reads it by `claims.oauth.grantId` on each request, so approving an app
again with less narrows every session it already holds. Writing a tuple in that namespace throws.

**The person chooses the scope on the consent page, whatever the app asked for.** Read only is the
default, read and manage the other choice, in the words an API key uses (`shared/access.words.ts`).
`OAuthConsentService.approve` requires at least one, adds `view` to `manage`, and hands the library
`['mcp', ...chosen]` as `AuthorizationConsent.scope`, which replaces the requested scope in the grant,
the session's `oauth` claim and the token response alike (RFC 6749 §3.3 lets the server issue a scope
other than the one requested on the resource owner's instructions). Every grant from before there was
a choice was approved as the whole account, and migration 0053 gave it both scopes, which is what it
already meant. To change what an app may do, the person disconnects it and approves it again.

**The RFC endpoints are hand-written** (`routes/oauth.protocol.router.ts`), because their status
codes and error bodies are the RFCs' and a generated route cannot produce them. The console's half
(consent, registered apps, connected apps) is generated from `data/contracts/oauth`. Consent takes the
app's query string as one string, since a generated query schema is strict and would refuse any
parameter an app adds.

**Two things ServerKit does that would otherwise break it.** Its authentication middleware deletes
`Authorization` from every request before routes run, so a client authenticating to the token endpoint
with HTTP Basic has its header set aside first (`oauth.client.credential.middleware.ts`). And a 401 is
thrown rather than returned, so the RFC 9728 `resource_metadata` pointer is added by a middleware that
catches it just inside the error middleware (`oauth.challenge.middleware.ts`).

**Clients.** Claude registers itself (RFC 7591) on every connection, so a self-registered client lapses
ninety days after its last use and a nightly job deletes it. Registration is open to anybody while
OAuth is on, so beside its rate limit it stops at `MAX_LIVE_DYNAMIC_CLIENTS` (500) live
self-registered clients and answers `503 temporarily_unavailable` with a warning in the log; a
client an operator registered is never counted. Claude Code identifies itself with a
metadata document on its own site, fetched and cached, never stored, which is why a grant's
`client_id` is not a foreign key. An operator can register one by hand, with a show-once secret, and
withdrawing any client ends every grant of it and every session held through them.

**Nothing in the cache-holding pieces may be a singleton**: the Redis cache is scoped, and
`tests/modules/oauth/oauth.module.test.ts` builds the module with a scoped stand-in so the captive
dependency fails the suite rather than the boot.

## What a connected app can do: the MCP tools

**Everything on the MCP surface lives in `apps/api/src/mcp`**: the route, the tools ContractKit
generates from operations a contract flags `mcp: { description: ... }`, and the few written by hand
(`whoami`). `modules/mcp/mcp.module.ts` is only their wiring. The route stays hand-written
(`emitRouter: false`), because the generated one guards the mount with a bare session check and this
one must keep `oauth.grant`.

**A client that initializes gets a session; one that does not is served as it always was.** An
`initialize`, or any request carrying `Mcp-Session-Id`, goes to `McpDispatcher.dispatchStateful`, which
keeps one MCP server per session in this process's memory. That is what lets the station put a
question to the person in the middle of a call (below): the question goes out on the call's own
response as an event stream, and the answer comes back as a POST of its own naming the session, through
the same `oauth.grant` check as everything else. A request with no session that is not an `initialize`
still goes through the stateless `dispatch`, so a client that keeps no session can read and make
ordinary changes, and is refused the destructive ones because nobody can be asked. The session
registry (`@maroonedsoftware/mcp`) binds a session to the user who opened it and answers 404 to anybody
else, closes a session idle for half an hour, and answers 404 for a session it does not hold, which is
what tells a client to initialize again after a restart or a deploy. `DELETE /api/mcp` ends a session;
`GET` still answers 405, because the station sends nothing unprompted. The route sets
`ctx.respond = false` for a session's requests, since the SDK transport writes the response, an event
stream included, straight to the socket; nginx already passes `/api/` unbuffered with an hour's read
timeout, so nothing between needed changing. The dispatch returns only once the call has answered, so
the request transaction still spans the tool's work.

**Every tool acts as the caller, and that is not the default.** The tools are singletons built at
boot, when the scoped `AuthorizationContext` holds the startup actor, so a tool that
constructor-injected its service and `PolicyService` would refuse every `platform.*` check and
answer every `requireUser()` with a 403. `resolve: "perCall"` in `contractkit.config.json` makes each
generated tool resolve both from the request's container on every call, and the route hands that
container over (`container: ctx.container`). A hand-written tool does the same: `whoami` resolves
`AuthorizationContext` per call. `tests/mcp/mcp.router.test.ts` builds the tools once and serves two
callers, which is what fails if either half is dropped.

**A refusal is a tool result, not a protocol error.** Every tool is wrapped by `explainToolErrors`,
so a 403 reaches the model as "this caller is not allowed to do that" and a validation failure as
the list of fields to ask for, instead of a JSON-RPC error that ends the call. Only an error that is
not an `HttpError` still fails the protocol.

**Every other operation is one search away, not one listing away.** About two hundred operations
would cost every conversation the whole API in `tools/list` before it asked anything, so only a
handful are listed. `catalog: true` generates a handler for every operation a tool can serve, held
apart from the listed ones as `McpToolCatalog`, and `search_api` reaches them in three modes: nothing
answers the map of areas (below), a query or an area answers a compact index of at most 25 (the name,
one sentence, whether it reads or changes something, and the tier it needs), and a name answers that
one operation in full with its argument schema. The
index is filtered to what the caller may actually use, their role AND their grant (`mayUse` in
`src/mcp/api.catalog.ts`), so a view grant is never offered something it would be refused. Everything
it says comes from the generated definitions themselves: the description, the hints, and the policy
under `_meta['contractkit/security']`, which is also why a test fails if any operation ever falls back
to the MFA default a contract with no security gets. An operation is kept out with `mcp: exclude` in
its contract: signing in and credentials, connected apps and their consent, first-run setup, plugin
and fetcher sign-in and configuration, station settings (which hold sign-in providers), log files
(which can hold the bridge secret), and the two long model calls, which run outside the request
transaction over HTTP and would hold a pooled connection for minutes here.

**Searching with nothing answers the map of the API, not its first page.** Each generated tool
carries its contract's `area` in `_meta['contractkit/area']`, which `@contractkit/plugin-typescript`
writes from 0.44.0 (the floor `apps/api/package.json` pins) beside the security entry, and `search_api` with no query, area or name answers every area the caller may use
something in, with how many operations it holds and how many of those only read (`catalogAreas`):
about 1,300 characters for the whole station, where the old answer was the first 25 of 273 operations
in alphabetical order. `area` then lists one area's operations, and combines with `query` to narrow
it, and a misspelt area is answered with the closest ones. The counts are filtered by `mayUse` like
everything else here, so a view grant sees a smaller `playout`. A catalog generated before the area
was reported carries none, and an empty search then falls back to listing operations by name, which is
why the tests build their area fixtures from the per-contract registrations rather than assuming it.

**`call_api` runs what `search_api` found, through the same handler a listed tool would be.** It
looks the name up in `McpToolCatalog` and calls the generated handler with the caller's context, so
the operation's policy, validation and service run exactly as they do for a listed tool, and the
catalog is wrapped by `explainToolErrors` too, so a view grant asking to skip gets "it needs the
`manage` scope" rather than a protocol error. What it adds is the shape of the answer: `fields` keeps
only those keys of each record, and an answer over 12,000 characters keeps as many whole records as
fit and says how many there were (`truncated: { shown, of }`), rather than cutting a record in half or
handing a model a whole table. It says it is destructive, since what it runs may be. Every call is
logged once at `info` (`mcp: call_api`, with the operation, the grant, `ok` or `refused`, and the
time), which is what the listed set is meant to be grown from: an operation called through here often
enough deserves an `mcp` block of its own.

**A destructive or confirm-flagged operation is put to the person by the station, not left to the model.** Over a
`manage` grant, text the model reads (a feed item, a persona's notes, a listener's request in chat)
can talk it into a call, and a description telling the model to confirm first is advice to the thing
being talked into it. So `call_api` asks itself: before an operation whose catalog entry says
`confirm` (`CatalogEntry.confirm`), it sends the client an MCP
elicitation (`context.elicit`) naming the operation, its one-sentence summary and what it was given,
one argument to a line (`confirmationMessage`), and runs it only on an explicit accept. A decline or a
dismissal answers a tool error saying the person declined and not to try again unless they ask; no
answer within two minutes (`CONFIRMATION_TIMEOUT_MS`) is refused as unanswered. A client that cannot be
asked, because it did not declare elicitation at `initialize` or it keeps no session, is refused and
pointed at the console. An operation the caller's role or grant does not allow is not asked about at
all: its own handler refuses it, and a question the person can only say yes to in vain teaches them to
say yes without reading. An entry says `confirm` when it is destructive (its contract's method is
`DELETE`, or its `mcp` hints say so) or when its contract's `mcp` block says `confirm: true`, which
ContractKit publishes as `_meta['contractkit/confirm']` (`CONFIRM_META`). Three operations are flagged
that way because they are not destructive and still change what every listener hears with nothing to
put it back: `stop_playout`, `disarm_the_live_input` and `clear_the_upcoming_running_order`. All
three say `list: false` beside it, since any other `mcp`
block would list the tool in `tools/list`, where it runs without `call_api` and so without the
question; `list` needs `@contractkit/plugin-typescript` 0.45.2 (on `@contractkit/core` 0.40), the floor `apps/api/package.json` pins. `search_api`
shows `confirm` in the index and in an operation's detail, so the model knows the station will ask.
Reads and the other writes run as before (an operation such as skip keeps its own advice to the model
in its `mcp` description), which was the call made on 2026-11-30: the line is at destroying,
stopping and emptying the running order, because asking before every change would be asked past.
Every confirmation is logged at `info` beside the call's own line, as `mcp: call_api confirmation`
with the operation, the grant and `accepted`, `declined`, `cancelled`, `unanswered`, `unavailable`,
`busy` or `withdrawn`.

**Open questions are held to a third of the database pool** (`PendingConfirmations`,
`confirmationLimit`: three on the default `DATABASE_POOL_MAX` of ten). The call holds its request's
transaction, and so one pooled connection, while the question is open, and the answer is a separate
request that needs a connection of its own, so ten open questions would have stalled the station until
they timed out. One past the limit is refused before anybody is asked, logged as `busy`, and changes
nothing. Asking before the transaction opens was the other choice, and it was not taken because the
request's services are resolved holding that transaction: letting it go mid call would need a second
scope, with the caller authorized again in it. A place is given back on any answer, on the two minute
timeout and on an error, and also when the app gives up (`withdrawn`), which the SDK does not end by
itself: a dropped connection is watched for on the response, and a cancelled call has its response
ended, since the protocol gives it no answer and its stream would otherwise keep the connection.

The time spent waiting does not count against the library's request timeout, which pauses while the person reads. No listed tool says `confirm`, and a test in
`tests/mcp/call.api.tool.test.ts` keeps it that way, since a listed tool runs without `call_api` and
so without the question; `tests/mcp/api.catalog.test.ts` names the operations flagged beyond the
destructive ones, so adding one is a decision somebody sees.

**Several reads go in one `call_api`, and a change never does.** `calls` takes up to five `{ name,
arguments, fields }`, because "what is on, what is next and what is queued" is three round trips
otherwise. The whole batch is checked before any of it runs: more than five, or any operation whose
entry is not read-only, refuses it, since a batch with a write in it would put several changes behind
one answer. Each read answers on its own (`{ name, ok, answer }` or
`{ name, ok: false, error }`, with suggestions for a wrong name), they run one after another because
they share the request's one transaction, and they split the 12,000-character ceiling between them, so a
batch costs no more context than a single call may. Each read is logged as a single call is.

**A name that is no operation is answered with the names it most likely meant**, by `search_api` and
`call_api` alike (`closestNames` in `src/mcp/api.catalog.ts`, at most three, under `suggestions` and in
the text). Two signals, because each misses what the other catches: the typed name's words scored as a
search scores them, which finds `skip_the_current_item` from `skip_current_item`, and the edit distance
of the whole name, which ranks `list_albums` above `list_album_tracks` for `list_album` (the second
shares every word and more) and still finds `lsit_albums`, which shares none. Only what the caller may
use is suggested, on the same `mayUse` the index is filtered by, so a view grant is never pointed at an
operation it would be refused.

**What the model is told before it calls anything is `src/mcp/station.instructions.ts`.** One text,
sent as `instructions` at `initialize` and opening the answer of the `help` tool, because a client may
ignore the first and every client exposes tools. It says how the listed tools, `search_api` and
`call_api` fit together, that settings are read-only here (so the answer to "turn on breaking news"
is where it is in the console), and names the operation behind each part of the station, so the model
can hand a name straight to `search_api` instead of guessing words. A feature an operator would ask a
model to use gets a line there when it ships: a new operation nobody names is found only by a search
that happens to use its words. `tests/mcp/station.instructions.test.ts` fails on any name in it that
is not an operation, which is what a rename otherwise turns into: a confident wrong name in every
conversation. The package's help tool declares no annotations, so `stationHelpTool` adds
`readOnlyHint` rather than let clients treat reading the help as a write.

**A description is written for the model**, in the operation's `mcp` block rather than its `#`
comment: what the tool answers, and when to use it rather than its neighbour. The hints come from
the HTTP method unless the block says otherwise (a `GET` is read-only and idempotent, a `DELETE`
destructive), so an operation whose method misdescribes it has to say so.

## Party guests

**A guest is an actor of its own kind, not a listener without a password.** Somebody who joins a party
with its pass (`docs/internals/messaging.md` § "Requests") gets a `deadair.actors` row of type `guest`
and a session whose claims say `actorType: 'guest'` and name the pass. The middleware builds a
`GuestActor` from it, and only while the pass is live: an ended or expired pass, or a guest switched off,
revokes the session and answers 401, on every path, bootstrap routes included, since a guest has no
sign-in to come back through.

**What a guest may do is one policy, `requests.ask`, on four routes.** Granting a guest the
`listener` role would have been one line and wrong: `platform.view` is every read the station has,
settings included. A guest holds no role, so every `platform.*` gate refuses it, `requireUser` and
`requireAuthentication` both refuse it, `oauth.grant` refuses it on audience, and
`AccessControlService.require` denies it explicitly, because falling out of that switch ALLOWS.
`tests/routes/guest.reach.test.ts` reads every router and fails on any route that names a policy
which might admit a guest, names `requests.ask` beyond the request search, create, mine and insist, or admits
any session (`policy: none`) without having been reviewed for what a guest could do with it. The
factor method on a guest session is the library's `apikey`, because its method list is closed and a
pass is a bearer secret the guest possesses; that also keeps it from ever counting as a recent or
second factor.

## Working on it locally

`docker compose --profile sso up -d oidc` starts `navikt/mock-oauth2-server` on port 3080. Add a
provider with issuer `http://localhost:3080/default` and any client id and secret. Its login form
takes any username and optional JSON claims: `{"email": "alice@example.com", "email_verified": true}`
is somebody the allowlist can name, and no address is somebody it cannot. The issuer is derived from
the Host header, so the API under `pnpm dev` and the browser both reach it as `localhost:3080`. An
http issuer is allowed only because it says so, and the library logs a warning for it.
