# Internals: getting it on air

The lease over the mount, the audience gate above it, why the station is quiet, and the two surfaces
that report what happened.

Every paragraph here records a measured failure and the fix that was chosen over the obvious one.
Read the ones covering whatever you are about to change. The always-loaded index is
[`CLAUDE.md`](../../CLAUDE.md).

## The lease, and the audience above it

**The mount is leased, not held.** `radio.liq` airs nothing unless the app is actively renewing a
short claim (`POST /control/onair`, `CONTROL_TTL_S`, default 6s), and `PlayoutPusher` renews it on
its reconcile only while `Rundown.hasProgramme()` **and** `AudienceWatch.gateOpen()`. So a crashed,
redeployed or freshly restarted API takes the station off air within seconds instead of leaving
Liquidsoap's local music bed playing to nobody's plan, and "Stop" means out of service rather than
fall back to the bed. Anything that grows a second way to drive playout has to renew the lease too,
or it will be silently muted. Do not write docs or comments claiming the mount is never silent: it
is silent exactly when deadair is not driving it, which is the point. See `stream/README.md`.

**The one thing above the lease is a person.** The live input (`stream/radio.liq`, "Live input"), once
armed through `POST /playout/live/arm` and carrying real signal, airs above the lease and whatever it
says, because a presenter on the air is not deadair driving. It does not renew the lease and must not
have to, which makes it the stated exception to the sentence above. The diagnosis reads a presenter on
air as audible whatever the gates say, and the watchdog does not restart a chain over a programme queue
nobody can hear while one is counting down or on. What the station's own programme does meanwhile is
`playout.liveAutomation`: by default the director stands it down and picks it up again on the
hand-back, and the lease goes with the stand-down as it does for Stop (`docs/internals/director.md`, "A
live show"). On `continue` the programme goes on unheard underneath and the lease is renewed as usual.
The input is armed by an operator on the Desk or by a booked live show on the schedule, which arms it
through `PlayoutControlClient` at the show's start and disarms it at the end only if nobody came
(director.md, "A live show").

**The audience is the second half of that lease.** `playout.airMode` in `deadair.settings` is `audience` (the
default) or `always`; in `audience` mode the station airs only while somebody is connected, so a loaded
station with a full running order and no listeners is silent **on purpose**, and the console says `ready` for
it. The count is polled from Icecast, which is the truth, off whichever stats endpoint that Icecast has:
`/admin/publicstats.json` on the 2.5.0 the compose file runs (read as the admin user, since access under
`/admin/` is a role decision an operator can tighten) or `/status-json.xsl` on a 2.4 (which 2.5 deprecates).
Whichever answers is cached, so the other is probed once per re-probe rather than once per poll.

**A stand-down drains the programme rather than leaving it where it stopped.** A source the gate has
not selected is not pulled, so whatever sits between the queue and the gate (the cross's end buffer,
up to `MAX_BLEND_MS`, and a talk-over mid-sentence) used to wait out the off-air spell and air first
for the next listener, blended into the record the console was showing, with both titles on the mount.
`/control/offair` now plays the two out at zero gain with their metadata dropped until they run dry,
bounded at fifteen seconds; a lapsed lease is not drained, because it may still hold whole records.
`stream/offair.check.py` measures it, and `stream/README.md` has the rest.

**A stall in the streaming loop is dropped, not caught up, once it passes eight seconds.** The drain
did not close #972: a listener back after two hours still heard the record before the one the Desk
showed, 53 seconds behind it for the rest of the session. That was not stale audio but delay. When
something holds Liquidsoap's streaming loop it produces what it missed afterwards as fast as it can,
for any stall under sixty seconds by default; Icecast relays that burst as it arrives and a player
buffers it, so every listener connected through it, including one that reconnected after Icecast
dropped the source at its ten-second `source-timeout`, stays that far behind while the console reads
the caught-up clock. The live station logged stalls of 54.6s caught up exactly that way.
`settings.clock.max_latency` in `radio.liq` (`CLOCK_MAX_LATENCY_S`, 8s) makes the clock jump to now
and reconnect the outputs instead, so a long stall is a gap heard once. `stream/latency.check.py`
measures both. What holds the loop in the first place is not known, and this does not answer it:
the stalls cluster around a segment or a record being opened on a busy box.

**Background work that would fetch a record follows the same gate.** The hourly measurement walk
(`AnalysisService.analysePending`) measures copies the station already holds whatever the audience, but while
`gateOpen()` is false it stops at the first track that would need a provider download. Off air the station
reaches for nothing, and on a library kept on spinning disks a fetch every hour is what keeps the array from
ever sleeping. The gate is read per track, so a listener arriving mid-run lets the rest of it fetch.

**The two documents carry the same facts in different shapes, and neither matches what upstream's source
suggests** — `listenersByMount` is where that lives, and [icecast-2.5](https://github.com/robert-dean/deadair/discussions/17) records both measured
payloads.

**The audience is a SUM over every mount, plus the HLS listeners, and neither half is optional.** The station
publishes MP3 always and Opus, AAC and FLAC as the operator switches them on, so counting one mount would take
an audience-gated station off the air with somebody demonstrably listening to another. `IcecastStatsClient`
holds the per-mount breakdown and both halves write into it: the poll replaces the whole map, the event feed
replaces one entry through `noteMountCount` and is handed back the new total. Last writer wins per mount,
because both are authoritative totals for that mount at the moment they were produced rather than deltas to
reconcile. The reconciliation is deliberately not in the feed — a message names one mount and the gate wants
the audience, so a feed summing only what it had happened to hear about would publish a total omitting every
listener on a mount no message had mentioned yet.

**An HLS listener is counted differently because there is nothing to ask.** They hold no connection open, so
Icecast knows nothing about them. What a live player does instead is re-fetch the media playlist every target
duration, because that is the only way to learn about the next segment — so a playlist request that was
SERVED is a heartbeat, and `HlsAudience` is the register of who has ticked inside the last fifteen seconds.
The tick is recorded after the handler and only above a 400, because it used to be recorded on the way in on
nothing but the path: with HLS switched off and every playlist deleted, a client polling the URL still counted
as a listener and still held the gate open, so the station aired a full programme for somebody it was handing
404s to. The switch itself had the same shape of bug — `getHlsPlaylist` served whatever was on the volume, and
nothing deletes what Liquidsoap already wrote, so turning HLS off stopped it being PRODUCED and not being
SERVED; it reads `stream.hlsEnabled` now. That is not the
access-log counting this file refuses below: a log is a record of what happened, and this is a reading of what
is true now, so zero here means nobody rather than "could not tell". `AudienceWatch` keeps the Icecast total
and the HLS count apart and re-adds them in `recount`, so neither source can overwrite the other, and an HLS
arrival deliberately does NOT stamp `lastReadAt` — it is evidence somebody is there and no evidence whatever
about Icecast.

**The operator can say "not that one", and `stream.hlsRefuseAgents` is how.** A space-separated list of
product tokens from a player's user agent; anything matching is answered 403 in
`hls.heartbeat.middleware` before the handler, and so is never served and never counted. It exists because
the register cannot tell a person from a program and neither can anything else here — measured on the live
station, one client on the operator's own network pulled the MP3 variant continuously under two user agents
(a Go fetcher and the ffmpeg reader it handed the URL to) and held an `audience`-gated station on air around
the clock for nobody. That is not a counting bug to fix; it is a judgement only the operator can make, since
the same user agent is a robot on one station and somebody's hi-fi on another. A SETTING rather than an
nginx rule deliberately: the edge would need a rebuild and a recreate to change and would be invisible from
the settings page, where whoever is wondering why their new player gets nothing is already standing. What
that costs is the segments, which nginx serves and the app never sees — a refused player keeps the names its
last playlist gave it and stalls within one window, because a live playlist is the only way to learn the next
ones. `hls.refusal.ts` carries the whole argument.

**The same list covers the mounts, and the order is the point.** `MountRefusal` reads Icecast's client list,
drops what matches through `/admin/killclient.json` and answers how many matched, and `AudienceWatch.offer`
takes that off the reading BEFORE accepting it. Accepting is what opens the gate and starts the five-minute
linger, so a robot dropped only afterwards would reconnect and hold an `audience` station on air anyway. An
arrival on a station with a list therefore waits for one list read, and a station with no list never reads it.
An unreadable mount fails open: everybody on it counts. A 2.4 server has no `listclients.json`, so it is
always that case and the list does nothing to its mounts. Measured on 2.5.0: only the matching connection
closes, within a second, and the mount's count falls by one.

**How many segments the playlist lists is slack, not latency, and the floor is ten for that reason.** A
live player starts three target durations back from the newest segment whatever the playlist holds: RFC 8216
6.3.3 says a client should not start nearer, ExoPlayer's `HlsMediaSource` falls back to exactly
`3 * targetDuration` when the playlist names no `HOLD-BACK` (read in media3 1.11.0, which the Android app
pins), hls.js's `liveSyncDurationCount` defaults to the same three, and AVPlayer follows the RFC Apple wrote.
So `stream.hlsSegmentCount` does not move a listener closer to live; what it decides is how much is listed
BEHIND where the player starts, which is how long it can stall and still find its next segment. The live
station ran at three (the floor then, and the old help text called the count "how far behind live a listener
starts"), which put every player on the oldest segment listed, deleted at the next refresh: a six-second
window with zero slack. The Android listener's playback journal from 2026-10-21 and 22 is what that looks
like: `BEHIND_LIVE_WINDOW` twice, none of them a network drop, beside three of ExoPlayer's "stuck playing
with no progress" timeouts that a window with no room behind the player is the likeliest cause of. The
default is fifteen (thirty seconds at two-second segments, so twenty-four seconds of slack) and
`HLS_SEGMENT_COUNT_RANGE` is 10 to 30. The resolver lifts a stored three to ten on read, and migration 0110
rewrites the row too, so the settings page shows the figure the station is running on. Nothing about counting
moves with it: a player re-fetches the media playlist every target duration however long it is, so the
fifteen-second register above sees the same heartbeat. What it costs is the directory, which holds
`count + segments_overhead` files.

**Any page may read the stream, and it took a JavaScript player to notice that one could not.** Native
playback is not a CORS request: an `<audio src>` fetches the playlist in no-cors mode and the browser applies
no origin check, so Safari, hardware players and the console's own preview all worked while every embedded
player was refused. hls.js and everything built on it read the playlist over XHR instead, because they parse
it and drive Media Source Extensions themselves, and an XHR IS origin-checked. Measured from a third-party
player page: 200, `Vary: Origin`, and no `Access-Control-Allow-Origin`, which fails on the FIRST request and
reports nothing more useful than a broken stream. It could not be another entry in the credentialed allowlist
the console needs — credentialed CORS forbids `*` — so `hls.cors.middleware` overrides the global answer for
this prefix on the way out and strips `Access-Control-Allow-Credentials`, which is not tidying: `*` beside
credentials is refused outright, so leaving it would have broken the one origin that used to work. It is set
in THREE places because three things answer for this output: the app for the playlists, the segments location
for the files nginx serves itself, and the root `.m3u8` REDIRECT, since a cross-origin fetch applies the check
to every response in a redirect chain and `/live.m3u8` is the URL the station hands out.

**That register is keyed on address plus user agent, so it is only ever as good as the address the edge
reports.** nginx sets `X-Real-IP` to `$remote_addr` and `hlsClient` reads it through `clientAddress`, which
means that behind a tunnel or a reverse proxy every listener arrives as the SAME address and the key collapses
to the user agent alone. Measured on a live station reached through a tunnel: one client was counted as two
listeners, because a Go program fetched the playlist and then handed the URL to an ffmpeg reader that fetched
it again under a second user agent — and two people using the same player would have been counted as one. The
undercount `hlsClientKey` documents is the acceptable direction; this is both directions at once. The fix is
`REAL_IP_FROM` at the edge rather than anything here (see `docs/internals/deployment.md`), because the app
cannot tell a proxy's address from a listener's and nginx can be told. The same address keys the rate limiter,
which is the more serious half: without it the whole internet shares one bucket.

## What the player fetches, and who else may

**The audio the player pulls is on a signed URL, and the routes that serve it are gated by
`signed.audio.middleware` rather than by a policy.** Liquidsoap fetches a segment, a stored take and
the station's own copy of a record with a headerless GET from another container (`request.create`
in `radio.liq`), the mixer and the analysis sidecar fetch the same routes the same way, and none of
them can hold a session or present the bridge secret in a header. So the three routes are
`security: none` in the contract for the reason the bridge's are, and the URL carries what a header
cannot: a token over the PATH with an expiry, cut with the bridge secret in the same shape as the
shim's track URLs (`playout.audio.token.ts`), put there by `AudioUrlSigner` at the five places a URL
is handed to a player. The console fetches the same routes through the SDK with its bearer, and the
middleware holds that call to the read floor exactly as the generated route would have. For a long
time the routes were simply open, on the argument that the mount broadcasts the same audio to
anyone; the mount is a mixed, ducked broadcast and `/playout/audio/{sourceId}` was the full-length
file, fetched from the provider through the operator's credentials for whoever asked. An hour's TTL,
because a cue's URL is armed when the record it rides is pushed and fetched when the cue fires. A
new anonymous audio route goes on the middleware's list, and its test reads the contracts to check
that nothing `security: none` in `render.ck` or `playout.ck` is outside the list or the bridge.

**Both gates match a path the way the ROUTER does, which is looser than the contract spells it.**
`@koa/router` is case-insensitive and serves `/x/` as `/x`, and the generated routers cannot be told
otherwise, so a gate that compared the contract's spelling was a hole: `/PLAYOUT/BRIDGE/aired`
skipped the bridge secret and `/playout/audio/<id>/` skipped the signature, each reaching the route
it guarded. The audio patterns are `/i` and take one trailing slash, a token is checked against the
path as it arrived less that slash (so a re-cased signed URL fails closed with a 401), and the bridge
prefix is compared lowercased. The router also DECODES the params it captures, so
`/playout/audio/%38c1c…` failed the uuid pattern and still reached the route as a valid id: the audio
patterns are tested against the percent-decoded path as well as the raw one. The token stays checked
against the raw path only, so a signed URL is valid under one spelling and not several. Literal
segments need no decoding, since the router matches them raw (`/playout/%61udio/…` and
`/playout/%62ridge/…` are 404s), which is why the bridge's all-literal prefix is unaffected. Both middleware tests mount a real `ServerKitRouter` behind the gate
and ask for every spelling, expecting a refusal or a 404 and never the handler. The edges also
refuse `/api/playout/bridge` outright, beside `/api/health`: the stream reaches the bridge at
`PLAYOUT_BASE_URL`, never through nginx.

## What a listener's player is told

**The mount carries one line of text and one URL, and that is the whole display ceiling for anything
that can only consume a stream.** Icecast composes ONE `StreamTitle` out of the title/artist pair and
reports it flattened, on 2.4.4 and 2.5.0 alike (`annotate.ts`), so there is no artist field and no
album field on the wire for any player, permanently. `listenerTitle` decides what the line says: a
record's own credit and title, and the station's name for a break, because a break is the station
talking and a producer's label (`Talk break: A into B`) on an amp's screen was the station leaking its
paperwork. Both routes to the mount go through it, the annotation that rides the boundary and the
mid-track relabel through `POST /control/metadata`, or a break re-announced would put the paperwork
straight back.

**A WRITER may offer a better line than the station's name, and only a writer can.** `segments.label`
is not one kind of thing: the weather writer's is `Weather: Brooklyn` and the news writer's is
`Sport news`, which a listener understands, while the talk break's is the paperwork above. Nothing
downstream can tell those apart from the string, and deriving it from `kind` would be a vocabulary in
the display layer kept in step by hand as kinds are added. So the writer says so as it writes the
words — `WrittenBreak.listenerLabel`, stored on `segments.listener_label` by migration 0033, carried
onto the rundown item by `segmentRundownTrack` and read by `listenerTitle`. Absent is the default and
is exactly what every break did before it existed. Six writers set one today: weather, news and story
in both their deterministic and model forms, and the welcome.

**The station's name moves into the ARTIST field when it does.** Icecast composes `artist - title`,
so a break with a line of its own airs as `Deadair - Weather in Brooklyn` rather than as a bare
`Weather in Brooklyn` that leaves somebody glancing at a car screen mid-break with no idea what they
are listening to. `listenerArtist` is that half, and it answers empty for a break with no line, which
is the same decision `segmentRundownTrack` makes leaving `artists` empty — the title is already the
station's name there, and filling both would render as `Deadair - Deadair`.

**`/nowplaying` reports the same line**, for the reason the two routes to the mount share one
function: an iPhone puts that string on its lock screen, so a break that said one thing on a car
screen and another on a phone would be one break with two names. The console and the running order
read the row itself and still show the producer's label, which is what it is for.

**The URL is the ICY `StreamUrl`, and it carries artwork.** It is the second field of the same
update, the one Radio Paradise fills with cover art, and Icecast 2.5 forwards the `url` tag of a
metadata update into it where 2.4 dropped the tag (xiph/icecast-server#2385). `listenerArtwork` stamps
every item with one: a record's cover made absolute against `stream.publicUrl`, the picture a KIND OF
BREAK wears where the station holds one, the SPEAKER's portrait on a break whose kind has none (the
persona stamped on the segment, which on a co-hosted show is often not the host: measured on the
first one, every one of the co-host's breaks wore the lead's face, because this used to be the
broadcast's portrait; `director/break.picture.ts`), the broadcast host's portrait only for a break
whose row names nobody, and the station's logo for everything else — a break with neither, the bed, off air, and ALSO a record with no cover, because Icecast KEEPS a tag an
update does not mention (`mp3_set_tag` returns on a null value rather than clearing) and an item that
said nothing would leave the previous record's cover under a caption naming a different one.

**A weather forecast and a news bulletin have pictures of their own**, which is the one place the
mount says something a caption cannot: the line still reads as the station's name, because a break is
the station talking, while the artwork slot says which KIND of talking. A break picture is an
ordinary art asset — bytes in the station's own store under a stable id — keyed by the kind rather
than by an upstream URL (`modules/art/break.art.ts`), so nothing here treats it as a new species: it
is resolved on the commit pass by `DirectorService.breakArtwork` beside `stationArtwork`, for the
same reason, and reaches the wire on the same path-shape test every other item passes. The repository
ships one for `weather` and one for `news`; an operator can replace either, and the id does not
change when they do, so a picture already on the wire keeps working and the ETag is what tells a
player it has moved.

**The running order draws that same picture**, on the console and in the phone's copy of the order
alike, so an operator watching the desk and a listener watching their player see one station rather
than two. It is resolved as the order is READ — `DirectorConsoleService.breakArtwork`, the sibling of
the commit pass's lookup, over the kinds the order actually holds — rather than stored on the row,
which is the rule a segment's label and a record's rating already follow here and has the same
payoff: replace the weather picture and the forecast already in the order is wearing the new one.
The two lookups agree because `breakArtKey` is the only place the key is spelled. A kind with no
picture draws the microphone the row used to draw unconditionally, which is now the FALLBACK rather
than what a break is; that one line in `RunningOrderScreen.kt` was the whole reason the phone could
show a forecast's sky while its own running order showed a microphone.

**Only the station's own art goes on that field, and a provider's URL never does.** Both reasons are
absolute, which is why this is a rule rather than a check somewhere downstream. A provider's URL does
not work: a player decides whether a URL is a picture by LOOKING at it, so a Spotify CDN link ending
in an id is never requested at all. And the field is broadcast to every listener, so a cover URL that
carries a credential must never reach it — a Subsonic `getCoverArt` link holds the operator's user
and token in its query string, which a station running Navidrome would otherwise hand to anybody who
connected. **Both are answered by the SHAPE of the path**, which is the whole test: a relative path
under the API root is something this station serves out of its own store, a provider's URL is
absolute and fails it, and a credential lives in an absolute URL's query string. That is why the rule
survived breaks growing artwork unchanged — it was never a rule about records, and the clause that
used to make it one is gone. What is left is the station's own bytes or the station's logo, and the
logo is the honest answer for a record whose cover the station does not yet hold.

**A line carries the cover it was PICKED with, so the running order is re-read rather than
trusted.** Nothing revisits a line once it is in the order, so a cover fetched an hour after the
pick never reaches the record it belongs to: the line still holds the provider's URL, and by the
rule above that record airs under the station's logo for its whole length. `stationArtwork` in
`DirectorService` resolves it on every commit pass instead, reading the art store fresh, and asks
for anything the store has never seen through `catalog.cache_art` with the URLs named. That request
jumps the sweep, which walks the catalog in URL order and has no idea what is on tonight: measured
on 2026-09-16, the store held 1989 covers with 1999 still queued, so a record picked that evening
could easily reach air while its own cover sat hours down an alphabetical list. A URL the store has
tried and has no bytes for is deliberately NOT asked for, because that row already carries its own
`next_attempt_at` and asking by name bypasses the backoff. Unlike the audio gate this fails open in
both directions: a cover that is late, failed or unreadable costs the logo for that record and
never holds a slot.

**A cover that was still upstream at the commit is carried server-side, and resolved again at
read.** The commit pass is about one item before air, so the cover it asked for usually lands while
the record before it is still playing, after the item was built. The item therefore never holds the
provider's URL in `artworkUrl`, which `/nowplaying` answers and which used to carry it to every
listener, credential and all: the URL goes in `RundownItem.coverSourceUrl`, which nothing serialises,
and `CoverResolver` (`modules/art/cover.resolver.ts`) turns it into the station's `art/` path the
moment the store holds it. `/nowplaying` asks on every poll and the pusher asks at hand-over and
again at air (`announce`), both through `listenerCover`, which also refuses anything that is not an
`art/` path whatever the item carries. The resolver is synchronous because both readers answer out
of memory: it remembers hits only, and on a miss starts one read of the store off the caller, at
most every five seconds per cover, so a poll never waits on the database and a cover cached a
minute after the commit is on the very next poll. Until it lands the resolver answers the
station's proxy path for the cover (`art/source/<token>/cover.jpg`), so a listener sees the sleeve
at once rather than the logo. A syndicated episode's cover is the feed's URL and takes the same
route.

**No read anywhere reports a provider's cover URL, cached or not.** The sweep caches about fifty
covers every ten minutes, so a fresh library would sit blank for hours if an uncached cover were
simply left out. Every read (albums, artists, tracks, history, the console's running order, provider
playlists and `/nowplaying`) reports such a cover as `art/source/<token>`: the URL sealed with AES-GCM
under a synthetic IV and a key derived from `KMS_LOCAL_ROOT_KEY` (`modules/art/art.source.token.ts`),
so the URL cannot be read back out of the path and a token the station did not mint opens to
nothing. `GET /art/source/{token}` (`ArtSourceService`) serves the bytes the store holds for that
URL, and otherwise fetches them first through `ArtCacheService.cache`, the sweep's own fetch with
its private-address refusal, size caps and failure record, single-flight per URL. A recorded
failure is not retried before its `next_attempt_at`, and every failure answers 404. The SQL in
`catalog.art.ts` still returns the raw column for an uncached cover because the key is not in the
database; `stationCover` is the TS step after every query that seals it, and an unconfigured key
answers no cover rather than the URL.

**That is also why a cached cover's URL ends in a filename.** `cachedOrSource` in `catalog.art.ts`
mints `art/<id>/cover.<ext>` from the extension the store recorded, and `GET /art/{id}/{filename}`
answers it by id while ignoring the name, so a stale name can never serve the wrong bytes and the
response's own content type stays the authority. Measured on the Office M10 V2 on 2026-09-16, same
bytes and same content type at both paths: the extensionless URL drew **zero** requests from the
player and the `.png` one drew three and appeared on the screen. An asset the store recorded no
extension for keeps the bare `art/<id>`, because there is nothing true to call it. Liquidsoap's own
labels, the bed and off air, get the same logo through `STREAM_ART_URL`, and the relabel body grew a
second line for it, since a caption sent alone has the same problem. Nothing is sent without a
public URL: there is no base to make a path absolute against and no address the logo is reachable at.
That URL is `stream.publicUrl` when set and otherwise the console address the station was deployed
with (`resolvePublicUrl`: `SPA_BASE_URL`, then `APP_BASE_URL`), because the live station had the
environment set and the setting empty, which would have been a mount with no artwork and an Icecast
calling itself localhost.
Two lists in `radio.liq` have to name `url` for any of it to leave Liquidsoap, the output's
`icy_metadata` and `settings.encoder.metadata.export`, and the second was found by the tag arriving
at Icecast with the first alone; the comment beside it records the measurement.
`stream/streamurl.check.py` measures whether a given player draws the field, against a throwaway mount
rather than this one.

**Measured on the Office NAD M10 V2, BluOS 4.16.22, 2026-09-16: it draws it, per update, with no
reconnect.** The player fetched every artwork URL within about two seconds of the ICY update that
carried it (twice each, as `Mozilla/5.0`), and the operator watched the amp's artwork slot change
colour with each one while the stream played on. That reverses the verdict of the two earlier probes
below for the one thing they were about: per-record art on a hardware display was never behind the
`/Play` slots, it was behind a field nobody had filled. What it still does not buy is a split
artist and album, which BluOS's display model has no fields for.

**Three things that reading looked like and was not**, each of which cost a wrong diagnosis before it
was ruled out. A station added through the controller app is filed under `service=TuneIn` rather than
played as a raw URL, and reads the field on that path exactly as it does on the other. An existing
connection is NOT left behind by a change: a held listener received four consecutive updates across
five minutes, so nothing has to reconnect to start seeing art. And the edge is not refusing the
player: `/api/art/...` answers 200 to the player's own `Mozilla/5.0`, while Cloudflare answers 403 to
a bare `Python-urllib` agent, which is worth knowing before reading anything into a probe's 403.

**What a BluOS player was measured doing before that probe existed**, on an NAD M10 V2 (BluOS 4.16.6
on 2026-08-19 and 4.16.22 on 2026-09-08; the full record is the closed `now-playing-displays` note
at commit 71e431d4 and `apps/desktop/CLAUDE.md` under "Plugins: BluOS"): the ICY line updates in
place on every boundary with no reconnect, and the player pushes the change through an etag
long-poll. The `title1` and `image` slots can be written only by a `/Play?url=` that opens a NEW
connection, which the operator hears as a break in the audio, and they then stick until the next
one, so they are a station caption and a station logo and never per-record art. The Custom
Integration API v1.7 has no metadata-push endpoint and says its three lines are lines, not fields.
The `image` slot of a station added by URL is filled by the player's radio DIRECTORY, which moved
from TuneIn to Airable in BluOS 4.14.9 (2026-02-24): listing the station there is the way to a
real logo on any device with no code, and it is the operator's call, not a change to this tree.

## What decides a blend, and why speech is never faded into

**A blend is stamped on the OUTGOING item, off what the running order said was next at the moment
this item was handed over** (`blendFor` in `crossfade.ts`), and `radio.liq`'s `cross` reads that
stamp back off the outgoing record's own metadata when the boundary actually plays. Nothing revisits
the stamp between those two moments, and a break can be injected at `committedThrough` in between:
it lands behind a record whose blend was already decided against a different successor, so the
record ends up carrying an overlap that was never measured against the voice now waiting on the
other side of it.

**The successor is usually not prepared yet, so the director names it.** A record is prepared one at
a time (`COMMIT_LEAD`), so at hand-over the record behind it is still only planned. `Rundown.setFollowing`
carries that record's id, cue points and measured pulse, on every commit pass, for sizing and lining up
the blend and nothing else: it
commits nothing and fetches nothing. From 2026-08-14 to 2026-11-03 nothing did this, so every boundary
read as the end of the order and was a hard join, with the setting on and the console silent about it.
It was found by logging which path a blend took. A record that is named and then replaced still gets
the blend sized for the one it replaced, because the pusher carries the number to both ends of the
boundary: one slightly wrong overlap, as `blendFor` says, and a break in its place is still a cold cut.

**`playout_transition` in `radio.liq` refuses that pairing outright: the mixer never fades a record
into speech**, whatever blend the outgoing item was stamped with. If the INCOMING item is speech the
boundary is a plain `sequence`, full stop. Measured on 2026-09-10: 65% of adjacent record-then-speech
pairs would have blended under the stamped duration alone, median 2.8 seconds of a record fading
under a voice that was not in the mix when the blend was decided. This is a mixer-side backstop
rather than something `blendFor` could catch, because at the time it runs for the outgoing item the
break that will follow does not exist yet.

**A record stamped `deadair_handover="1"` thins out and hands its bass over rather than only fading**,
from a blend of three seconds up (`playout_handover` in `radio.liq`, and the constraints it was built
against are in the comment there). The app stamps it on a record that blends while `rotation.handover`
is on, which is off by default and read at each hand-over. Every blend logs which path it took, under
the `deadair` label as `blend: handover` or `blend: plain`, because the stamp is otherwise invisible
and a blend that sounds the same could be either. Outside the overlap it is the same audio as
the plain fade, sample for sample, which is what makes it safe to switch per record. Measured on
2026-11-03 at 4, 6 and 8 seconds, two basses are level for 0.07s instead of 2 to 4s, and the blend
dips about 3 dB for a second at the swap. On real records the gain could be heard at 8 seconds on two
basslines that clash, and could not at 4 seconds on two that sit together. `stream/handover.check.py`
is the measurement, and [crossfades](https://github.com/robert-dean/deadair/discussions/11) has the
rungs above it.

**A blend between two steady records can start on the beat, and does it with cue points alone**
(`playout/beat.align.ts`, behind `rotation.beatAlign`, off by default). When both records carry a
measured tempo at 0.7 confidence or more and a regular 3 or 4 beat bar near the boundary, the pusher
moves the outgoing record's `liq_cue_out` so the overlap starts on its downbeat, sizes the overlap in
whole bars, and starts the incoming record on its first downbeat at or after its measured cue in. The
far side is carried to the next hand-over in the pusher's `alignedInto`, beside `previousBlendMs` and
for the same reason, and both cue points are written back with `Rundown.noteCues` so whatever reads
the played cues reads the real ones. It is never longer than the plain blend and never starts before
the plain blend would have, because the director times a talk-up on the next record from the plain
hand-over (`outgoingUnder`) and an earlier overlap would put the voice over the last line; and it never
moves a record carrying a talk-up, whose runway was measured from its old cue in. Such a boundary still
gets the whole-bar overlap from the downbeat on the outgoing side, without the incoming side on its beat.
Each lined-up record ends up to a bar earlier than the director's projections assume, so a run of them
airs a few seconds ahead of what `air.estimate.ts` projects; the pusher's own `cutToEndBy` reads the
noted cues, so a hard marker is still met.

**It is not the beat MATCH that #11 designed, because the engine cannot stretch inside a transition.**
`soundtouch` runs on a clock of its own and the sources `cross` hands a transition will not unify with
it: the output stops at the boundary with "Clock unification error" (`stream/beatmatch.check.liq`).
With no stretch, a tempo gap is drift, so the overlap is held short enough that the grids drift no
more than 20 ms by its end and a pair whose gap leaves less than three seconds is not lined up. In the
pinned image, two grids lined up this way land within one frame of each other (-6 to +20 ms),
wherever the boundary falls; `stream/beatmatch.check.py` is the measurement. The bar lines are fitted
over the downbeats within 16 seconds of the boundary (four at least) rather than read off one, because the tracker answers in 20 ms frames. The
pulse rides the item from analyses at version 2 or later only (`BEATS_SINCE_VERSION` in
`track.measurement.ts`), and only the downbeats near each end are kept on it.

**A link talked up to the post is a talk-over, and the mixer cannot tell the difference.** It arrives
as a `voice` cue on the record it rides, armed with `X-Voice-At-Ms` like an interrupting one, so the
bed ducks under it and nothing is faded into speech. Where the cue lands and why is
[`breaks.md`](breaks.md) § "Talking up to the post".

**How the bed ducks under a voice cue is the app's, carried on the cue.** The four `playout.duck*`
settings (how far under the voice the record sits, the deepest and shallowest it may move to get
there, and how long the ramp takes) are read when a cue is handed over, not when Liquidsoap starts.
The level and both bounds ride the `annotate:` uri as `deadair_duck_bed_lufs`, `deadair_duck_gain_db`
and `deadair_duck_min_db`; the ramp rides the arm as `X-Voice-Fade-Ms`, because the cue fires that
long BEFORE its tags are read. So a change is heard on the next break, with no restart. The ramp is
the one with a second reader: the director times a talk-up or talk-out with it, so it is read once
per pass and carried on the cue (`RundownItem.voice.duckFadeMs`), which keeps the timing and the
mixer on one figure even if the setting moves while a cue waits for its record. The `radio.env` keys
of the same names are only what a cue armed without them gets. `TALK_OVER_TRACKS` is still a startup
constant, and deliberately not a setting: turning it off swaps the duck for the voice preempting the
bed, but nothing in the app pauses playout to leave the gap that mode assumes, so a switch would cut
the voice over a record that keeps playing underneath.

**A link said over the END of a record makes that record a hard join.** Its voice is stamped `endOf`
(`RundownItem.voice.endOf`), `blendOutOf` answers zero for it, and the link ends at the record's
measured end, so the next record starts straight after the last word. See [`breaks.md`](breaks.md)
§ "Talking over the end of a record" for why the talk-over takes those seconds rather than sharing them.

**A record cut short for a hard marker fades out and ends on its cut.** `RundownItem.cutAtMs` moves the
record's `liq_cue_out` and stamps `deadair_cut`, and `playout_transition` fades the boundary's buffer out
and plays the next item after it at full level, never blended and never faded in. The fade's length is
stamped on BOTH sides of the boundary, because `cross` buffers the shorter of the two: the first version
stamped the next item a hard join, and in the pinned image the cut record buffered a tenth of a second and
never faded at all. The pusher decides the cut from `endBy` at hand-over (see [`breaks.md`](breaks.md)
§ "Hard markers") and tells the rundown (`noteCut`), so the record's length while it airs is the one the
player was given.

**A cue is `handed` and the player never holds it, so the rundown never counts one.** The director marks a
cue handed the moment it attaches it to a record, and it is armed on the mic chain rather than queued.
`Rundown.handedIds` counted it anyway, so every reading found the player one item short: the cue was
reclaimed as lost and left `planned` with nothing prepared for it, `forgetStranded` read that as a gap
and dropped the record behind it with the cue marked skipped, and the record was prepared again bare.
That cost the first talk-ups the live station decided, and had the pusher topping up one item short
while any cue was held. `LiveItem.over` is how the transport tells a cue from an item it handed over.

**radio.liq holds one cue, so the pusher arms one at a time.** An arm replaces whatever is armed, and
with a lead of one the record AFTER a talked-up record is pushed the moment that record starts, which
is before its cue is due. Arming at push therefore overwrote the cue a couple of seconds before it
would have fired, and of two talk-ups on consecutive records the first said nothing. `PlayoutPusher`
now queues each pushed record's cue (`waitingCues`) and arms the head only once the slot is free:
the reading says the armed cue `fired` or `missed`, or the record it rides is over or gone
(`Rundown.isUnfinished`). With the slot free, a cue is still armed at push, as it always was.

**Somebody else's programme is spoken word too, and differs in three places only.** An episode of a podcast
the station carries is a segment, so the mixer never fades into it either; `RundownItem.programme` is what
gives it its own title and show on the mount, a `record` on `/nowplaying`, and a gain assumed from a
mastered level rather than the speech engine's. See [`podcasts.md`](podcasts.md) § "On air".

## Knowing who is listening

**The FEED is the mechanism and the poll is the failsafe.** `IcecastEventFeed` holds `/admin/eventfeed` open
and `icecast.eventfeed.parse.ts` deliberately does not filter on the trigger, so it takes the count off
whichever event carries one — and `source-listeners-changed` is emitted on every change in either direction
(`src/source.c`), with an authoritative total, reaching the feed with no `<event-bindings>` config because
`event.c` hands every event to the stream unconditionally. So both edges arrive within milliseconds and
`AUDIENCE_POLL_MS` is a minute, covering only what the feed cannot: a 2.4 server, a dropped feed, and the
window before the poll that discovers the admin endpoint has attached it.

**Icecast's `listener_add`/`listener_remove` hooks are GONE** along with `listener.credential.middleware`,
`stream.listenerHooks` and `POST /playout/bridge/listener`: they existed to beat a five-second poll to an
arrival, which the feed now does without holding a listener's own connection open on a blocking auth call to
this app — and with them went the property that a dead API refuses new listeners at the door.
`AUDIENCE_LINGER_MS` is five minutes and means only what it says now, since it is no longer cover for a missed
departure: how long the mount is held for somebody who might come back, at the cost of five minutes of
fetching per departure.

**Only a positive reading can close the gate** — a failed poll calls `settle()` without touching the count —
which is why there is no longer an `audienceUnknown` check: it reported a `fault` saying the station "stays
silent either way", true only when the last answer happened to have been zero. Off air the transport hands
over NOTHING and the falling edge calls `/control/offair` at once, because Liquidsoap keeps consuming the
playout queue whether or not `driving()` selects it (measured: `remainingMs` falls with the wall clock while
`driving` is false). Anything left queued plays out to an empty mount at a download per track, which is the
cost the gate exists to avoid. A warm queue is therefore not available from the app side; it would take a
clock change in `radio.liq`.

**So the first record is fetched in front of the first listener, and the lease waits for it on silence.**
The rising edge pushes the record and takes the lease in the same pass, and the download from this app
takes seconds (5 to 12 on the live station, measured from Liquidsoap's own log). Until it was
ready the queue was unavailable and the bed inside `programme` put the station ident on the mount, so
every first listener between 2026-10-08 and 2026-10-10 heard the ident loop and the app logged it as
the station airing the local bed instead of its running order. `radio.liq`'s gate now reads
`on_programme()` rather than `driving()`: a lease taken from nothing stays on `blank()` until
`playout_queue.is_ready()`, in the frame it becomes ready, and reports `warming` on the reading
meanwhile. It is bounded by `PLAYOUT_WARMUP_S` (15s), after which the bed and the starve report take
over exactly as before, and once warm it never looks at the queue again, so a gap mid-programme still
falls through to the bed. Silence rather than the ident was chosen deliberately: those seconds are
warm-up, which is what the listener-client paragraph below already tells every client to expect, and
the station then starts on its own first record. `stream/warmup.check.py` is the measurement, and fails
against the old gate on exactly that symptom.

**The console does not play the mount**, deliberately: it used to carry a `StreamMonitor`, and the console is
the wrong place to listen to a radio station. The consequence is worth knowing rather than working around — an
operator with the console open is no longer an audience, so in `audience` mode a station with nobody actually
tuned in stays silent while they watch it, which is the gate telling the truth rather than a fault.

**Zero listeners and an Icecast that stopped answering are the same number and opposite facts.**
`IcecastStatsClient.listeners()` returns `undefined` for "could not read" and documents that as deliberately
not `0`; `AudienceWatch` used to discard it, so a dead stats endpoint read as an empty room and in `audience`
mode the gate then never reopened — silent for good, console saying `ready`. `AudienceWatch.reading()` keeps
`readAt` beside the count, stamped in `accept()` because that is the one place a poll and an event-feed
message meet, and both are proof Icecast is alive.

**The gate itself is deliberately unchanged**: an app that cannot see Icecast has no evidence anybody is
there, and airing on a failed request would be the worse mistake. What that means in practice is that only a
POSITIVE reading moves it — a failed poll leaves the last count standing rather than reading as an empty room
— so an Icecast that dies while somebody is listening does not take the station off air.

**The list behind the count is read when somebody asks, and kept nowhere.** `GET /stream/listeners`
(`stream.listeners.ck`, `StreamListenersService`) answers an operator with one row per connection: the
Icecast mounts' own `/admin/listclients.json`, asked per mount through `IcecastClientsClient` when the
request arrives, and `HlsAudience.present()`, which is the same register as the count with each player's
address, agent and first tick kept beside its last. Nothing polls it, nothing stores it, nothing logs an
address, and it is `platform.manage` and `mcp: exclude` for the reason `logs.ck` is: what it answers is
other people's personal data. The console's Check-up → Listeners refetches it every five seconds while
the page is open, and stops when it closes because nothing else holds the query.

**Its `total` is the station's count, not the length of its list, and both are sent on purpose.** They
are separate readings (the count is the stats poll plus the event feed, the list is a request made just
now), and one HLS entry is one address plus agent, which can be two players. A page that derived the
count from the list would hide the disagreement an operator most needs to see, so the console prints
both and says why they can differ. A mount whose list could not be read is reported as `unreadable`
with its reason and never as an empty list, for the reason `undefined` is kept apart from zero above.

**It asks with the admin credential the stats poll already holds**, through `adminApi()`, as the event
feed does. That works for a mount-scoped command only because every mount block declares its own
credentials: measured on 2.5.0 against the committed config, admin and the mount's source credential
both answer 200, and before the mounts carried credentials both were 401
([icecast-2.5](https://github.com/robert-dean/deadair/discussions/17), whose table predates the change).
A mount with no source answers 404, which is read as nobody on it. `listclients.json` is measured rather
than documented: upstream describes only the XML form, and the JSON is a mechanical rendering of it whose
shape `icecast.listclients.parse.ts` records.

**An Icecast address is only real because Icecast trusts the edge.** Every listener reaches Icecast
through nginx, and until both configs declared a trusted proxy, `listclients` recorded `127.0.0.1` for
everybody. 2.5 ignores 2.4's `<paths><x-forwarded-for>` without a word, and reads a virtual listen socket
naming the proxy's address instead; `stream/icecast.xml.tmpl` and `docs/internals/deployment.md` have
the measurement. With that in place an Icecast address is exactly as good as an HLS one: real with
`REAL_IP_FROM` set, the tunnel's without it.

**A listener CLIENT is subject to all of this, and the consequences are worth stating once.**
Connecting to a mount is what puts an audience-gated station on air, so the first seconds after a
client presses play are warm-up — the lease, the first record, the encoder — and a client that shows
them as an error, or as a spinner that never resolves, is misreporting the station's ordinary
behaviour. It follows that a client must never PROBE the mounts to discover which formats exist: a
connection, however brief, is an audience for the full linger, so a settings screen built that way
would put a silent station on air for five minutes. `GET /nowplaying` carries `mounts[]` for exactly
this reason, and it is the only thing a client should read for it. HLS listeners are counted from
playlist re-fetches keyed on IP and User-Agent, so a client should send ONE stable agent from all of
its requests — audio, API and artwork — or it will be counted as several listeners, or as none.
`apps/android` is the worked example.

**What a client is told about the programme is two facts, and both are pushed rather than read.**
`show` (the broadcast's name and its host's on-air name) and `track.kind` (a `record`, or a `break` the
station speaks on its own) are the only things `/nowplaying` says beyond the record. The director
pushes the show into the rundown when it attaches an order, on a recast and on its commit passes,
because the host is a persona row and this route answers with no database; the station-wide presenter
name is the setting it falls back to per call. `show.description` rides with it: the listener description
of the slot the order is stamped with, read beside the host on the host's minute (`ScheduleRepository.described`,
narrow so the poll-side cost stays one small row), and told only while the broadcast's name is the slot's
label (as it reads now, or as it read when the show began, since renaming a slot leaves the show on air
under its old name), because an operator's own `putOnAir` is stamped with the slot in force too and their programme is not
what the slot's words describe. Never the brief, and nothing while a presenter has the live input.
A presenter talking over the start of a record is deliberately NOT reported: the voice rides the
record, has no end time anything could report, and the record is what the listener hears for all but a
few seconds of it.

**A client that hands playback to a network player is producing a SECOND listener, and must transfer
rather than add.** `apps/desktop` can send the station to a BluOS speaker, and from this side that
speaker is an ordinary anonymous listener with its own address and its own agent — so a moment with
both the app and the speaker connected is the station serving two audiences for one person, and on an
audience-gated station it then holds the mount for the full linger after the one nobody is at.
The rule the desktop app enforces is that the local player stops and drops its connection BEFORE the
device is asked to play, and that a device is really stopped when the app stops or quits: a speaker
left streaming is a listener this station keeps counting with nothing left to end it. On HLS it is
also the two-agents-one-client double count measured above, arriving deliberately rather than by
accident.

**A speaker the STATION casts to is a listener too, and that is the point rather than a leak.** The
outputs module (`POST /outputs/casts`, through an `output` plugin such as `plugins/cast`) hands a
Chromecast or a Sonos the public mount URL, and from here it is one more anonymous connection that
holds an audience-gated station on air for as long as it plays. So the two directions of the
desktop's rule are owned here instead: a cast is stopped by `DELETE`, which forgets it BEFORE telling
the speaker so the supervisor cannot put it back, and the supervisor forgets a cast the moment the
speaker goes idle or moves to something else, so a speaker somebody switched over at the device is
not counted, or replayed, forever. The one thing it deliberately does not do is stop speakers at
shutdown: a deploy would otherwise silence every room, and the supervisor's first look after boot
puts an idle speaker back on the station instead.

## Why it is quiet

**Every gate that can silence the station says so, in ONE ordered answer.** `silence.diagnosis.ts` is eleven
gates over a `StationFacts` snapshot, pure so the precedence can be tested without a stack, and
`PlayoutStatus.silence` carries the verdict on the reading the console already polls — so the badge, the strip
and the `/onair` panel read one answer instead of the three partial inferences they each used to derive.

**The ordering is causal**: a stalled reconcile loop ranks above `streamUp` and `driving` because both are set
by calls that loop makes, so a stopped loop leaves them frozen at whatever they last said and nothing below it
can be trusted. Three rules keep it honest. `waiting` is its own state rather than a mild fault, because a
station idling for want of a listener and one that cannot reach its stream are both silent and only one wants
fixing — the same argument the `ready` badge exists on. `configNotAdopted` is reported and **never the
cause**, since a station can air perfectly well to somebody who connected before the config was replaced. And
`notDriving` is the RESIDUE: dropping the lease is what the dead-man switch and the audience gate are FOR, so
it is a fault only when nothing above accounts for it. `warmingUp` is the newest and sits just above
`waitingOnAudio`, splitting a state that had to describe both a station downloading its first records and one
whose provider had stopped answering — it never escalates, because it cannot last: when the fetches stop the
count falls to zero and the check below it takes over with its own clock. It is also the one gate that must
outrank `airing` on a technicality, since `hasProgramme` is true of a queued holding message and the station
would otherwise report itself as broadcasting its show while looping "give us a moment". **`streamUnreachable` asks two questions, and the second is Icecast's.** The control API answering
says Liquidsoap is running and nothing about whether Icecast is carrying what it sends, and `radio.liq`
keeps its source connected (playing silence) whenever nothing is driving, so an empty mount is never the
idle station. Measured live: Liquidsoap logged both mounts connected while Icecast answered 404 on both,
and the chain said `noAudience` about a station no listener could reach. The stats poll's
`sourceConnected` now carries a clock (`IcecastStatsClient.sourceMissingSince`), waiting for thirty
seconds for the same restart reason as the control API's own clock, then a fault. It stays under the
`streamUnreachable` code rather than a cause of its own because the installed listener apps decode the
cause enum strictly, and would fail to read the whole status at exactly the moment this is the answer.
Nothing is stored;
the one database read is `station_air`, because whether an operator stood the station down is the only fact
not in memory. A cause CHANGE is logged on the edge, keyed like `StreamConfigWatch`'s warnings, and it is
written to `deadair.station_events` on the same edge, which is what makes "why was the station quiet at 3am"
answerable at all.

## When the audio chain hangs

**The station asks for Liquidsoap back when it holds a record for a minute without playing it, answers
nothing for a minute, or leaves Icecast with no source for ninety seconds.** On 2026-09-13 a listener arrived, the transport handed over a record, and Liquidsoap
wrote its last log line for ten minutes: it never prepared the record and never switched to the programme,
while its control API went on answering most calls. The diagnosis said `starved` the whole time, correctly, and
every console action went to a process no longer acting on anything. A restart by hand brought it back and the
same record played within six seconds. `audio.chain.watchdog.ts` is the judgement and `audio.chain.watch.ts`
runs it every two seconds on its own timer, since the transport's pass is the thing that stalls when the chain
stops answering.

**A probe of the control API would have missed it**, which is why "holding and not playing" is its own
signature: Liquidsoap's own starve push, plus its latest reading saying the queue holds a request and is not
producing. The holding half is what makes it a fault in the player, since a starve with nothing queued is the
transport having nothing to give. The `ready: false` half is required because the starve clock on
`PlayoutControlClient` can outlive the gap it timed: a Liquidsoap restarted on its own starts outside a gap and
reports only edges, so it never sends the recovery the old process owed. That clock is now also cleared by a
reading saying `ready: true`, by an item confirmed on air and by a refused connection (the process that opened
it is gone), after a restart the watch itself asked for left the diagnosis saying `starved` for 22 hours on
2026-10-18 over a station playing its running order. **It is deliberately not cleared by a timeout or by the
re-probe after a run of them**: that is a hung chain, its gap still open and no edge left to report, and
clearing there would blind this watch to the one failure it restarts for. "Not answering" is judged with or without an
audience, because a restart nobody hears is the cheapest there is. A minute is several times the worst stall
the live log shows the chain recovering from on its own (62 status and 15 lease timeouts in ten days, none
longer than about twelve seconds).

**An empty mount is its own signature, because the other two need something this failure takes away.** On
2026-11-05 Liquidsoap's output clock stopped on a lock at 02:47 local: control API answering, its other threads
running, both Icecast connections in `CLOSE-WAIT`, nothing logged and no reconnect. Holding-and-not-playing
needs the station to want the mount, which needs a listener, and nobody can join an empty mount, so the watch
counted every reading as healthy for five hours while the diagnosis said `streamUnreachable` correctly. It now
reads `IcecastStatsClient.sourceMissingSince` as well. Ninety seconds is deliberately between one and two of the
audience poll's minutes, since only that poll moves the clock: it takes two polls in a row finding the mount
empty, and Liquidsoap's own reconnects took at most fifteen seconds that week. The empty mount also has to clear
before the chain counts as working, so a refused source password spends its three restarts and gives up, naming
the password, rather than cutting the bed for ever. Only the primary mount is read, so one secondary mount lost
alone is not caught. Why the clock stopped was never found.

**The app never restarts anything itself.** `AudioChainRestart` writes `liquidsoap.restart` beside the rendered
config, and the container's config watch restarts Liquidsoap alone when its mtime moves: the same road a
settings change already takes, and the same argument for having no Docker socket. The restart is bounded on
that side too (see `docs/internals/deployment.md`). Nothing here touches the running order: a player that comes
back empty is already a non-event to the transport. **It is bounded so it cannot become a loop**: one request
per five minutes, and after three with no working reading between them, one `chain.gaveUp` line and nothing
more until the chain is seen working. `playout.restartStuckChain` turns it off for an operator who would rather
look at a stuck chain than have it cleared.

## What happened

**The activity feed is a union of three tables and owns only one of them.** `GET /activity` reads
`deadair.station_events` (the station's own moments: a silence cause changing, an air toggle, a gap that
outlived the loop meant to close it), `segment_events` (a break's journey, written since migration 0008
precisely so a feed could be a transport over rows that exist) and `play_history` (what aired).

**Neither of the two existing tables is copied**, because a fact with two writers is two things that can
disagree and no reader can tell which one lied; `script_history` is not a fourth source either, since a break
already appears through its segment rows and one row per write ATTEMPT would report one break as four lines.
Three rules hold it up.

**Producers write on EDGES**: the console polls the transport twice a second, so a row per reading would make
this a log file with a primary key, which is also why the ordinary sub-second first-listener gap is kept out
entirely and only a recovery long enough to have mattered is recorded.

**`ActivityRecorder` never throws** and every caller `void`s it, because nothing reads a row here to decide
anything and a failed insert must never cost the station the thing it was describing.

And **the sentences are written outside the SQL** (`activity.feed.ts`), because two of the three sources hold
facts that were never phrased for a reader and composing them inside a `union all` would put station copy
where nobody would find it. The cursor is a keyset over `(created_at, id)` rather than an offset: rows arrive
at the head continuously, and the id is half of it because a stand-down and the poll behind it land in the
same millisecond. `apps/api/scripts/activity.smoke.ts` is what covers the union, since the interesting part is
SQL.

**What writes to it, and the two rules learned by running it.** Beyond the transport's own edges
(`silence.cause`, `gap`) and the audio chain watchdog's (`chain.restart`, `chain.gaveUp`) the producers are the director (`air.on`/`air.off`, `order.caughtUp`, `item.skipped`,
`break.claimStale`, `set.generated`), the render path (`break.degraded`, `production.unplanned` — a programme
whose outline the model could not write TWICE, which degrades to what a `quick` production does by design and
had been doing so in silence for 8 of this station's 12 productions), the catalog (`binding.benched`,
`track.discovered`) and the two operator surfaces (`order.*`, `airMode.set`, `plugin.*`), which are the only
ones that stamp `station_events.actor_id`.

**A catch-up is ONE event carrying a count, not one per item.** `StationLineup.markAiring` answers how many it
passed over because that number exists nowhere else, and the first version of the feed reported only the
narrow case — a break not ready when its slot came round — so a dropped stream wrote off twenty committed
items in silence. Twenty rows would have been the opposite mistake.

**The feed carries the station's own sentences and never a third party's text**: nothing here is redacted,
which is safe only while every `detail` is written by app code, so an upstream body, a provider's response or
a plugin's message must be summarized rather than quoted. That is also the line between this and `PluginLog`,
which scrubs tokens and sits on `platform.manage` precisely because plugin output goes through it.

**The as-run log is the fourth record, and the only one that is about every item.** `deadair.as_run`
(migration 0113) holds one row per item that went out, records and breaks and programmes alike, opened on the
rundown's `onAired` edge and closed when the next item airs or the station is stood down. It is not
`play_history`, which holds records only because the repeat window reads it, and not the feed, which carries
moments rather than a row per item. Two choices in it matter. **An end is only ever an observed one**: a
process that died mid-record saw nothing end, so that row stays open rather than taking a time guessed from
the running time, and an open row behind the item airing now is the log saying the station stopped without a
stand-down. And **the two writes are safe in either order**, because the aired edge hands each to its own scope
and two items a second apart can land backwards: the close reaches only rows that started earlier, pulling in
one a later item ended too late, and an insert that arrives after a later row ends where that row began. Both
were run against a real database with the writes deliberately reversed. Silences are not copied into it: the
read joins `gap`, `air.on` and `air.off` from `station_events`, on the one-writer rule above. It keeps 400
days (`AS_RUN_RETENTION_DAYS`), past the feed's 90, so the oldest stretch of the log has its items and not its
gaps.

**A link said over a record is the one row that is not in the sequence.** A talked-up intro or a talked-out
end is never handed to the player as an item, so no `onAired` edge names it, and for as long as the log
existed it simply was not there: on 2026-11-06 links over the intro of "Sentient" and the end of "Ghosts 'n'
Stuff" aired, and the log read as three records in a row with no talk. `Rundown.onSpokenOver` is that edge,
raised once when the mixer's reading says a cue `fired` (never for `missed`), and `AsRunRepository.recordSpokenOver`
writes it as a `break` with `spoken_over` set (migration 0132), its label for a title, and **its own start and
end**: the record's start plus the cue's offset, on the clock the record's own row was written on rather than
the mixer's heard clock (which would put a talked-out link after the record it was said over), and that start
plus the segment's measured length. It closes nothing, and the close and the overtaken-write end both leave it
out, since a link two seconds into a record would otherwise end the record there. The contract is unchanged:
an operator reads it as a break whose times sit inside a record's.

**A heartbeat is not a health check.** `modules/shared/heartbeat.ts` is a map of name to two
timestamps and holds no opinion about thresholds, because a five-second poll and a nightly sweep are
both healthy and no one number describes both: it answers how long it has been and the reader
decides. `register` keeps boot from being a special case, so a loop is measurable from its first
millisecond without every caller inventing a grace window. A FAILURE stays beside the loop
(`PlayoutPusher.lastFailure`), because a loop that threw and came round again is still alive and
folding the two together leaves a reader unable to tell a loop that stopped from one failing every
pass. The beat is skipped for a pass that threw and taken for one that returned early — the several
`return`s in `reconcile` are the loop working. Two of the five timer loops have adopted it; the rest
are one line each on the day something reads them.

## What was kept

**The archive records what the mount carried, and only while the station holds the air.** `radio.liq` writes
`bus` to MP3s under `ARCHIVE_DIR` when `stream.archive` is `live` (a file per live show) or `all` (those, and
the programme in hourly files); the layout, the sidecars and the harness are in `stream/README.md` under "The
archive". The gate is `on_programme()`, the lease plus a warm first record, so it follows the audience gate
above with no rule of its own: in `audience` mode the programme is archived exactly while somebody is
listening, and that is stated in the setting's help rather than changed. Recording a station nobody hears
would mean holding the lease for nobody, which is the model and speech spend the gate exists to save. A live
show is recorded whatever the lease says, because the presenter is the programme.

**The files are the record, and there is no table.** `ArchiveStore` reads the directory and the sidecars
together, `stream.prune_archive` sweeps by when a recording ended (`stream.archiveDays`, `0` keeps all,
because a recording cannot be made again), and a file still being written is never removed. An id is matched
against one strict pattern before any path is built from it, which is the whole of the traversal defence.
