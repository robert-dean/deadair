# Internals: the production image

Production is one container. What that gives up, what it must never give up, and the layer rules an
ordinary edit undoes without noticing.

Every paragraph here records a measured failure and the fix that was chosen over the obvious one.
Read the ones covering whatever you are about to change. The always-loaded index is
[`CLAUDE.md`](../../CLAUDE.md).

## One container, and what it costs

**Production is ONE container, and what it gives up is the container boundary rather than the process one.**
`Dockerfile` builds the whole station — API, console, audio chain, stream server, track shim, measurement
sidecar, and on two of three variants a speech server, on one of them a database, and on each variant's `-apple`
twin the Apple Music player — supervised by s6, service
definitions in `docker/rootfs`. Nothing was folded into Node to make it fit; the sidecar is still a separate
process because decoding still does not happen in Node. Development is unchanged and still the compose stack,
which is why the two must not drift: an image both worlds share (nginx, the speech server) is pinned to ONE
version written in both places. Seven things are load-bearing.

**The base is the audio chain's own image**, because that is the component that is hard to install correctly
and it is Debian trixie, which is what lets the stream server be copied out of an image built on the same
release — Icecast 2.5 is not in Debian and building it wants a library newer than trixie ships, and 2.4 costs
`/admin/eventfeed`, which is how the station knows anybody is listening.

**The parts still address each other by their compose names**, resolved to this container in `/etc/hosts` by
the boot script, so every code default, every rendered config and the edge's own proxy lines are the same
strings in both worlds — the alternative was a second set saying loopback that has to be kept in step with the
first. `PLAYOUT_BASE_URL` is the one exception and must be set, since its default names both the wrong host
and the wrong port.

**Two ports, and the second is not HTTP.** 80 carries the console, the API and every mount through nginx.
8006 is the live input (`stream/radio.liq`, "Live input"), where a presenter's encoder connects over the
Icecast source protocol, which the edge cannot proxy, so it is published on its own. `STREAM_LIVE_PORT`
renders it into `radio.env` as `LIVE_PORT`, and the two must agree. It is safe to publish because nothing
on it airs until the station arms it, and its password is `HARBOR_PASSWORD`, which the API seeds.

**The API runs its compiled `dist`**, which is what the conditional imports map bought.

**The config watch restarts the services whose config changed** rather than stopping the container, which
is the same mechanism doing less damage. **Every restart it makes is bounded**: Liquidsoap, Icecast and the shim
each carry a `timeout-kill` of ten seconds, because a supervisor waiting for a process that will never exit is a
restart that never finishes, and the watch is one loop, so it waits too and misses every later change. On
2026-09-13 a Liquidsoap that had stopped playing also stopped halfway through its own shutdown. On 2026-11-15 a
stream setting re-rendered `icecast.xml` and Icecast closed its listening socket without exiting: Liquidsoap was
refused, playout stood down, and the station was off air for five minutes until the process was killed by hand,
because only the audio chain had been given the timeout. **The timeout applies only to a service taken DOWN**, so
the config watch restarts all three with `s6-svc -wD -d` then `-wu -u` and never with `-r`: measured against this
image's s6-overlay, a service ignoring the stop signal survived `-ruwr` indefinitely, with or without the
timeout, and `-d` killed it on time. A service added to the watch needs both, the file and the shape. **The
same watch is how the station asks for the audio chain back**: a new mtime on `/data/streamconfig/liquidsoap.restart`
restarts Liquidsoap alone, the shim keeping its session. A file already there when the watch starts is history
rather than a request, and the watch reads nothing but the mtime, so the app never holds the supervisor's
control socket and the request cannot carry anything the watch would have to trust.

**Migrations run at boot** and wait for the database rather than depending on it, so one rule covers a bundled
database and an operator's slower one. The URL `scripts/migrate` composes carries `search_path=public` for the
same reason: without it, a role named `deadair` resolves dbmate's bookkeeping table into the `deadair` schema the
moment the first migration creates it, and that migration is applied on every boot forever. The bundled cluster
also pins its role's path in `scripts/init-database`, but the URL is what covers a database the operator brought.

**The bundled database has no known password, and requests do not run as its owner.** It used to default the
owner's password to `deadair`, trust every connection on its socket, and run the API as that superuser, so
anything in the container had the whole database through a word printed in the README or through no password at
all. Now `init-database` makes the owner's password into `/data/secrets/DATABASE_PASSWORD` (through
`scripts/secret-file`, the helper `init-secrets` uses) BEFORE initdb and makes the cluster from the file, so an
interrupted first boot leaves a file and no cluster and never the other way round; the socket asks for a password
too. `migrate` depends on `init-database` so it never reads `database-env` before the file exists, which is why
`init-database` exits at once on a variant with no database rather than being cut from the dependency. Then
`database-role`, a oneshot between `migrate` and the API, gives the first migration's `app_user` a login and a
password of its own (`DATABASE_APP_PASSWORD`, same directory) and leaves `/run/deadair-database-role`, which is
what makes `database-env` hand the API `DATABASE_APP_USER`. The owner connection stays for dbmate and pg-boss.
**`database-role` fails open**: no role yet, a database that does not answer, or a grant missing on any table or
sequence in `deadair` leaves the API on the owner with the reason in the log, because nothing ran as `app_user`
before this and the grant check is what turns a forgotten `GRANT` into one log line rather than requests failing
one at a time. It runs every boot, which is how a cluster made by an older image moves to `app_user` on its first
boot under a newer one. **Such a cluster keeps `deadair` and its trusting socket, deliberately**: it has no
password file, so `database-env` still answers `deadair`, and rotating at boot would rewrite a live station's
credentials where a write lost halfway takes it off the air, while a new password alone closes nothing behind a
socket that still trusts every local caller. None of this contains a plugin: plugins run inside the API, which
holds the owner's password for pg-boss, so what it buys is no default credential and a request path that cannot
alter the schema.

**`radio.env` is read as the station's user, never as root.** The audio chain's and the shim's run
scripts source it with `.`, which makes every value shell, and the app (running as 99:100) is what
writes it. Sourced as root, a `$(…)` that reached a setting would have run as root inside the
container. So each run script does only its config-free root work (the `HOME` directory and its
`chown`) and then hands the file to `s6-setuidgid deadair sh -c '…' sh "$config"`, which sources it,
sets its defaults and execs the binary. The path rides as `$1` rather than being spliced into the
script. The config watch never sources the file, which is why it is unchanged.

And **everything the station keeps is under `/data`**, so a backup is one directory; the runtime user is
99:100 to match what a home server's app share is owned by, so there is no ownership step.

## The logs, and which of them are bounded

**Three processes write logs an operator reads, and until 2026-09-16 only one of them was bounded.** The
app's own log goes through `RotatingLogStore`, which caps it at `LOG_MAX_BYTES × (LOG_MAX_FILES + 1)`, about
8 MiB. The audio chain and the track shim write their own files into `/data/streamlogs` in formats this app
does not own, and nothing bounded either: Liquidsoap sets `settings.log.file.append` and has no rotation
setting at any version, and the shim's supervisor holds one `>>` across every restart of the binary. Measured
on the live station, `liquidsoap.log` was 15.5 MB after thirteen days at the default log level, on the same
volume as the database — and it was already past the 8 MiB a download reads, so more than half of it could not
be reached from the console at all. That is at the DEFAULT log level, and `stream.logLevel` makes that an
operator's choice, which is what turned an untidy file into something that had to be fixed first.

**`stream.logLevel` is Liquidsoap's own 1-5, materialized into `radio.env` as `LOG_LEVEL`.** Saving it
re-renders the file, so the config watch restarts the audio chain like any other stream setting. Two things
follow that the console says in its own words. A restart CLEARS a stuck audio chain, so raising the level is
for leaving on and waiting for the fault to happen again rather than for turning up while one is happening —
which is the position 2026-09-16 ended in, with a diagnosis that ran out at "raise the level and wait" and no
way for an operator to do it. And **at 4 and above the log holds the playout bridge secret in plain text**,
because the harbor records every header of every `/control/*` call and the app polls that endpoint
continuously: that is why `GET /logs/*` is `platform.manage` rather than `platform.view`, and rotation is now
what ages the secret out rather than leaving it in one file for ever.

**The `log-rotate` service is the answer, and `copytruncate` is not a preference.** Neither writer reopens its
log, so a rotation that RENAMES the file leaves both appending to an inode with no name: the console shows a
log frozen at the moment of the rotation and the bytes go nowhere for ever. Copying and truncating in place
keeps the descriptor both processes already hold. Verified against the real thing rather than assumed — a
writer holding the file open across five rotations kept landing in the active file every time. The cost is the
ordinary one, a handful of lines lost between the copy and the truncate, which is not worth a second
mechanism.

**`su deadair deadair` is load-bearing twice over.** Without it logrotate refuses a log whose parent directory
is writable by anyone but root, which is every unraid share made with the usual 777. With it, logrotate also
refuses a file that user does not own, so the service takes anything already in the directory to 99:100 before
its first pass — an install whose logs were created by an earlier image running as root would otherwise never
rotate and would say so once per interval for ever.

**The segments stay uncompressed and keep logrotate's `.1` naming, because the app reads them back.**
`readSegmentedTail` in `apps/api/src/logging/file.tail.ts` walks `name.log`, `name.log.1`, `name.log.2` … so
the console still sees one continuous history; without it, rotation would show an operator LESS than the
unbounded file did, and almost nothing in the minutes after a rotation. A `.gz` is not a file that reader
opens and a skipped segment would read as a gap in the history rather than as a missing file. The two are a
pair and each says so.

Three variables, all with defaults that need no operator: `LOG_ROTATE_INTERVAL_S` (300, and `0` disables the
whole thing on `CONFIG_WATCH_INTERVAL_S`'s convention), `STREAM_LOG_MAX_SIZE` (`8M`) and `STREAM_LOG_KEEP`
(3). At the defaults each stream log costs at most four files of 8 MiB. **The compose dev tree rotates
nothing**, which is why the app's read budgets survive rotation rather than being retired by it: the reader
cannot assume the deployment it is pointed at.

## What is in front of it

**Behind a tunnel or a reverse proxy, every listener is the same caller until the operator says otherwise.**
The edge inside the container sets `X-Real-IP` to `$remote_addr`, which is the last hop rather than the
client, and the app believes it: `clientAddress` prefers that header, the rate limiter consumes on it (100
points per 5s, so one bucket for the whole internet) and the HLS audience register keys on it plus the user
agent, which then counts listeners by player rather than by person. Measured on a live station behind a
tunnel: two "listeners" that were one client fetching the playlist under two user agents.

`REAL_IP_FROM` is the opt-in, naming the proxy's address or CIDR — `172.16.0.0/12` covers a sibling container
reached through Docker's published port, which rewrites the source address to the bridge gateway and makes
every container look alike. `REAL_IP_HEADER` names where that proxy puts the address, defaulting to
`X-Forwarded-For` (walked recursively, since it is a list) and set to `CF-Connecting-IP` for a Cloudflare
tunnel. `scripts/init-station` renders both into `/etc/nginx/realip.d/`, which the edge includes with a
wildcard so an empty directory is a no-op, and **runs `nginx -t` before letting it stand**: a CIDR nginx
cannot parse would otherwise be the station off the air over a knob that only makes an address more accurate,
so a bad value is logged and dropped instead.

It is empty by default for the reason `TRUST_PROXY` is opted into rather than assumed. A forwarded address is
a header, and trusting one from a peer that is not really a proxy lets anybody who reaches the port be a
different caller on every request — rate limiting nobody at all, which is worse than rate limiting everybody
together. The compose edge takes the same include and expects a mounted file rather than an environment
variable.

**Icecast is behind the same edge, and believes it from loopback only.** Every Icecast listener arrives
through nginx, so until Icecast was told otherwise `/admin/listclients` recorded `127.0.0.1` for all of them:
the count was right and every address was nginx's. Both Icecast configs now declare a virtual listen socket
at `127.0.0.1` that the real one trusts, and Icecast then takes the right-most `X-Forwarded-For` entry, which
is the one nginx appends. That makes an Icecast listener's address exactly as good as an HLS listener's:
real with `REAL_IP_FROM` set, the tunnel's without it. **2.5 moved this setting.** 2.4's
`<paths><x-forwarded-for>` still parses and does nothing, which is easy to ship by mistake because nothing
fails: measured on `libretime/icecast:2.5.0`, the 2.4 form left every address at `127.0.0.1` and the 2.5 form
gave the listener's. The compose dev tree's nginx is a separate container and is not trusted, so a dev
listener reads as that container's address. The edge also sends Icecast no `Cookie` header
(`nginx/snippets/icecast.conf`): Icecast resets a request whose headers pass about 4 KB, nginx answers that
with a 502, and a browser carrying other apps' cookies for the same host can cross that line where curl never
does. Measured on the live station: a 3.5 KB Cookie played and a 4.5 KB one got a 502.

**Three paths reach the API that are not under `/api/`.** Every edge (the image's nginx, both compose
edges, Vite) forwards `/.well-known/oauth-` and `/.well-known/assetlinks.json` to the API with the path
KEPT, where everything else it forwards has `/api` stripped. The station is its own OAuth authorization server for MCP clients, and its
issuer is the ORIGIN (`OAuthOptions`): RFC 8414 puts the issuer's metadata at
`<origin>/.well-known/oauth-authorization-server`, and RFC 9728 puts the MCP endpoint's at
`<origin>/.well-known/oauth-protected-resource/api/mcp`. An issuer under `/api` would be found only by a
client's third guess. Before the forward, both fell to the console's `try_files` and answered its
`index.html`, which a client reads as a server that does not do OAuth. A reverse proxy an operator puts
in front has to pass `/.well-known/` through too; `/.well-known/openid-configuration` is deliberately not
served, since the station is not an OpenID provider.

`assetlinks.json` is Digital Asset Links: Android's Credential Manager reads it from the station's own
host before it lets the listener app use a passkey made there (`docs/internals/authentication.md` §
"Passkeys"). It has to be the station that answers, because each station is on its operator's domain and
no central site could vouch for all of them. It is always a JSON array, empty when the station names no
certificate.

**The console's security headers are set per location, and only on the console's two.**
`nginx/snippets/console.headers.conf` holds the CSP, `X-Frame-Options`, `nosniff` and `Referrer-Policy`, and
both production edges include it inside `/assets/` and the history fallback rather than once on the
server. That is forced twice over. nginx's `add_header` does not merge down, so `/assets/`, which has a
Cache-Control of its own, would have dropped every server-level header and served the whole bundle bare.
And a server-level header reaches every snippet location that sets none of its own, which would have
put `frame-ancestors` and `nosniff` on the mount, the HLS output and the TuneIn playlists that players
and other people's pages fetch. The dev edge restates the headers instead of including them, adding
`'unsafe-inline'` to `script-src` for Vite's React Refresh preamble. That is also why `index.html` has
no inline script: the theme boot is `public/theme.boot.js`, because `script-src 'self'` refuses inline
scripts and a hash in the policy would break on the first edit to the script. The snippet's comments
explain each directive, checked against the built console.

## What the layer rules forbid

And **nothing derived from this repository may sit above the fence comment in the final stage**, which is the
newest of the seven and the one an ordinary edit undoes without noticing: a layer's digest covers everything
beneath it, so a `COPY` of the station's own tree placed above the speech server gives that gigabyte of
weights a new digest on every commit, and an API-only release re-pushes it and every operator re-pulls it.
That is what the file did for as long as it existed. Two smaller rules hold the same line — an `apt-get` is
never fused into the same `RUN` as a large `cp -a`, because the copy is byte-identical from one build to the
next and the dpkg state beside it is not, so fusing them costs the whole layer its determinism; and a heavy
tree is owned by the `RUN` that lays it down rather than by a later `chown -R`, since an overlay chown
rewrites every file it touches into a second copy of the tree (the file said this about `/app` while doing it
to `/opt/tts`). The same argument one stage up is why the `manifests` stage exists: an install is a function
of the lockfile, so the builder copies the manifests alone, installs, and copies the source over the top — its
member list is `pnpm-workspace.yaml`'s own globs rather than a list of paths, so a package added later is
covered and a fixture manifest under `apps/api/tests` is not.

**No workspace package may declare an `install`, `prepare` or `prepack` script**, which is the one thing that
makes installing before the source is there safe; one that needs its own source at install time has to be
installed after the source copy instead. The copy over the top is the MEMBERS, `turbo.json` and
`link-peers.mjs` and nothing else, for the fence's own reason one stage out: it was `COPY . .`, which made a
JavaScript rebuild a function of every file in the tree, so editing an nginx snippet rebuilt all fifteen
packages from nothing. The same argument is why `.dockerignore` keeps out everything under `apps/` and
`packages/` that the station does not run: the website's source, and the three listener apps with their
generated Kotlin, C# and Swift SDKs, which `COPY apps` and `COPY packages` otherwise carried in whole. Images are built and published by `.github/workflows/`, six variants from three build
args plus a fourth that selects nothing, and `codegen` is never run there for the reason it is never run
anywhere automated: its outputs are committed and regenerating them needs a live database.

**That third argument is `REVISION`, and where it is USED is the whole of the care it needs.** A build argument
costs the cache at its first use rather than at its declaration, and this is the only one here whose value is
different on every single build — consumed at the top of the final stage it would rebuild apt, Node, the
supervisor and the install for a string none of them read. So it is declared with the others and spent at the
bottom, on two lines that are metadata over the layer beneath them and rebuild nothing.

## What CI runs, and for which push

**A job runs when the part of the tree it checks changed, and everything runs when that cannot be
told.** The tree is several apps in several languages, and until this rule each push paid for all of
them: over sixty commits the macOS desktop build ran sixty times with sixteen changes to check, and
the sidecar's tests ran sixty times for one. `.github/scripts/changes.sh` diffs the push (or the pull
request's merge commit) against its base and answers one flag per part: `tree` (anything but prose,
which gates the build and the formatting check, a warning rather than a failure), `node` (the TypeScript workspace, which gates the test
shards, and includes the Stream Deck plugin because its tests are in that suite), `generated`, `sidecar`, `android`, `desktop`, `ios`,
`streamdeck` (the plugin's own bundle, validation and pack), `image` and `variants`. `changes.yml` runs it first in
both `pr.yml` and `release.yml`, and `build.yml` takes the flags as inputs that default to true.

**A pull request's new migration has to sort after the newest one on main.** Migrations are named by
the timestamp `migrate:create` took, and dbmate applies every file it has not recorded whatever its
age, so a branch that sat for a week would run its migration after everything merged since on the
live station and before it on a database walked from zero. The first step after checkout in the
`generated` job, `.github/scripts/migration.order.sh`, compares what the pull request adds against the merge commit's
first parent (main's tip when the run started) and fails on a file that sorts before main's newest,
a renamed one included. It runs on pull requests only: on a push to main the order is already merged
and failing there would hold back the image. A branch that is behind main can still pass and merge
behind a newer migration, which re-running the check after main moves, or requiring branches to be
up to date, would catch.

**A pull request builds the `slim` image alone unless `variants` is on.** The three variants differ
only in the speech server and the database the Dockerfile lays down around the station's own tree,
so a change to the station's code builds in all of them or in none, and `slim` is the cheapest way
to find out which. `variants` turns on for the Dockerfile and its ignore file, `docker/`, `stream/`,
the nginx snippets, `analysis/` and `images.yml`, and then the pull request builds all three. It adds
`slim-apple` only when `apple` is on, which is narrower (the Dockerfile and its ignore file, `docker/`,
`stream/apple-player/` and `images.yml`), so a change to the sidecar or the audio chain does not pay for a
browser. One Apple twin is enough: `WITH_APPLE` adds one layer of Chrome, a framebuffer and a sound server,
and one service, and none of it touches the voice or the database, so it builds in all three twins or in
none. Every push to main builds all six whatever it says.

**The Apple twins are kept off the station's path, in three ways, and on the release's.** They build in
`images-apple` and are retagged by `promote-apple`, beside `images` and `promote` rather than inside them,
so `latest` (which a running station follows) never waits on a browser. `publish` does wait on
`promote-apple`, so a failed Apple build blocks the version and the next push retries it, as a failed
station build would. They start with the other image jobs and run in parallel,
and each one READS its twin's registry cache as well as its own (`buildcache-latest` for `apple`, and so
on), so a twin whose own cache is cold still takes the voice, the database and the base packages from the
variant that built them. That only works because the Dockerfile declares `WITH_APPLE` immediately above the
Chrome layer: an argument is part of the cache key of every RUN after its declaration, and declared at the
top of the stage it gave every layer in the twins a key of its own. The tag moves themselves are
`.github/scripts/promote.sh`, which both promote jobs run, so the never-backwards rule below has one copy.

**The Apple twins are their own tags because the player is most of a gigabyte.** `apple`, `slim-apple` and
`full-apple` are `latest`, `slim` and `full` with `WITH_APPLE=1`: Google Chrome (the only build that carries
the Widevine CDM), Xvfb, PulseAudio and x11vnc, installed up with the other heavy layers so a commit does not
re-push them, and the `apple-player` service running `stream/apple-player`'s own launcher. The player's
source is copied into every variant, since it is small and a variant-shaped COPY would need a stage, and
the service is cut from the bundle where the argument is off. `APPLE_PLAYER_URL` is exported by the API's
run script rather than set as an image ENV, because an unset address is how the API knows there is no
player and an ENV cannot be absent in one variant and present in another. The player reads its page from
`APPLE_PLAYER_PAGE` and not `APPLE_PLAYER_URL` for the same shared-environment reason: one container is one
environment, and under the old name Chrome would have opened the player's own server.

**`image` is the one that deploys.** It is what the Dockerfile copies in, less what `.dockerignore`
keeps out, and without it neither workflow builds the three variants and `release.yml` does not
`promote`: the mutable tags stay on the last commit that changed the image, so a push of docs, the
website or a listener app no longer redeploys every station following `latest`. That is also the
commit a station reports as its revision, which stays honest because it is the commit the running
image was built from. `release.yml`'s manual trigger rebuilds and republishes everything, for when
the image should move although the tree did not (a rebuild after a run that failed for reasons of its
own). A base image's security fix is not one of those: the bases are pinned by digest, so it needs
its digest edited first, and that push releases it.

**CI builds from a GHCR copy of the Docker Hub bases, and falls back to Docker Hub when the copy is
incomplete.** Docker Hub counts every manifest a build fetches against the account's pull limit, and
six variants a push, each fetching a few bases, the `# syntax` frontend and the BuildKit builder, ran
it out: run 38161469967 failed all six image jobs on a 429 with the code fine. So `mirror` in
`release.yml`, ahead of the image jobs, copies each of them to `ghcr.io/robert-dean/deadair-mirror`
under its Docker Hub path, and only when its digest moved. Every `FROM` is pinned by digest beside
its tag (the `# syntax` frontend still floats), so what it copies is the pinned digest, written under
the tag alone. A base moves only when its digest is edited, and by hand for every base but the speech
one: Dependabot skips a `FROM` with `${BASE_REGISTRY}` in it, so its `docker` entry reaches that one
and nothing else. It compares with HEAD requests, which Docker
Hub does not count, so a run where nothing moved costs no pulls. It warns and never fails, so a
release is never held up by it. `images.yml` takes the bases from the mirror when it holds every one
and from Docker Hub otherwise (a pull request bumping a base the mirror has not copied yet), never a
mix, through the Dockerfile's `BASE_REGISTRY` argument, `BUILDKIT_SYNTAX` and the builder's
`driver-opts`. **The list is the Dockerfile itself:** `.github/scripts/base-images.sh` reads its
`# syntax=` line and every `FROM ${BASE_REGISTRY}/...` line, so a new Docker Hub base has to be
written that way, with its full path (`library/` included), or the mirror never holds it and every
build falls back. `BASE_REGISTRY` defaults to `docker.io`, so a hand build needs none of this. The
packages are private and owned by this repository, which the workflow token can read; the image jobs
still publish to Docker Hub as before, and so read its build cache from there.

**It fails open, and that is the part not to weaken.** No usable base commit (a manual run, a new
branch, a force push) turns every flag on. A release run turns them all on too, in `release.yml`
rather than here: a release whose tests failed is retried by the next push to main at that version,
and judged by its own diff a README typo would run no tests and release the commit that failed them. A change to a
workflow turns on the jobs it defines, and a change to the script or to a workflow that calls it turns
on everything. The rules are paths in one file, and `BASE=<commit> HEAD_REF=<commit>
.github/scripts/changes.sh` answers for any commit by hand, which is how a new rule should be checked
against history before it is trusted.

**A pull request has one required check, `ci-ok`, and it is the last job in `pr.yml`.** The ruleset on
`main` requires it by that name from the GitHub Actions app. Nothing else can be required: the jobs it
waits on run or skip by the flags above, and the test shards and image variants are named by their
matrix, so a list of names would go stale on the next edit. It passes when `changes` succeeded and
everything else succeeded or was skipped, and it has to insist on `changes` because a failed detection
skips every job behind it and a skipped check reads as a pass. Two things it does not do. It proves
nothing about a pull request that edits `.github/`, because the workflow a pull request runs is the one
in the pull request, so a hostile one can make `ci-ok` pass by rewriting it. `pr-paths.yml` is the
answer to that, and it is the one `pull_request_target` workflow here because it has to be the copy on
`main`: it labels a fork's pull request `review-before-checkout` when it touches `.github/`, agent
instructions or settings, install hooks or the image, and it checks nothing out to do it. And the
`chore: update versions` pull request never gets it, because it runs no checks (see "Releasing"), so
merging it takes the admin bypass.

## The sidecar's own CI

**The sidecar is Python, and CI proves it two ways that TypeScript's checks cannot reach.** A
`sidecar` job in `build.yml`, run for any push that touches `analysis/`, installs the four pins
`analysis/requirements.txt` carries (numpy, scipy, fastapi, pydantic) plus pytest, and runs
`python3 -m pytest analysis/` directly — no
`pnpm install`, no `dist`, the same command a laptop runs. It stands alone rather than joining the
turbo test path or the root `vitest.config.ts`, which both assume a Node workspace this job never
touches. And the image build proves the built environment itself rather than only the source: a
`RUN … python -c "import app"` against the sidecar's own venv, directly after its modules are
copied into the root `Dockerfile`, fails the build when a module or a pin the service imports is
missing from the image, which otherwise builds clean and crash-loops at start. It does not reach
the beat tracker, which nothing `app` imports. It is a layer rather than a CI step, so it runs in
every variant on every build, publishing or not. It was a `docker run` after the build, which needed
the image loaded into the runner's daemon first, and that load was two of the eight minutes every
pull request waited for. A pull request's image build now exports nothing (`type=cacheonly`).

## Releasing

**A release is a version the manifest names and the repository has no tag for.** Five things are
versioned by changesets, each with its own changelog: the station (thirty-four packages in one `fixed`
group, because they ship in one image), `@deadair/android`, `@deadair/desktop`, `@deadair/ios` and
`@deadair/streamdeck`. The listener apps are published by their own workflows or by hand, under
`<app>-v*` tags. The Stream Deck plugin releases itself by the station's rule below, from
`release.yml`'s `streamdeck-version` and `streamdeck` jobs, as a `streamdeck-v*` release carrying its
installer. What follows is the station's. `release.yml`'s
`version` job reads the station's number off `apps/api/package.json` and asks the API for a `v<it>`
tag; none means this push is the release. That is true of exactly one commit per version, the merge
of the `chore: update versions` pull request, because between releases main carries the LAST
release's number and the tag already exists. A release whose tests fail cuts no tag, so the next
green push to main at that version releases it instead. Only on main: a manual run pointed at another
branch never releases.

**The tag is the last thing a release does, not the first.** It was: a hand-pushed `v*` tag
triggered the run, so the version was fixed to a commit before anything had tested it, and a red run
left a tag nobody could release again without deleting it. Now `publish` cuts it after `promote`,
which is after the tests: the tag first, then the release on it with `--verify-tag`. A tag it made is
deleted again if the release cannot be created, because a tag with no release would read as "went
out" and no later push would retry, and a release that already exists is success, so a re-run of a
run that got that far stays green.

**Each release carries the console's English as a language pack**, `deadair-console-en.json`, the
file a translation of the console starts from. `publish` writes it after the release exists with
`apps/web/scripts/language.template.ts`, under plain `node` with nothing installed, and attaches it
with `--clobber`, so a re-run restores it if an earlier run did not get that far. The console exports
the same file from Settings, Languages.

**It publishes with a GitHub App's token, because the workflow token is refused exactly when it
matters.** GitHub requires the `workflows` permission to create a tag or a release on a commit that
no branch or tag points at when workflow files differ from what is reachable, and `GITHUB_TOKEN` can
never hold that permission. The commit a release run tags is in that state whenever main moves while
the run is testing. 0.2.0 was: a setup-dotnet bump merged two minutes after the version pull request,
the version's own run got a 403 on `POST /releases`, and 0.2.0 went out from the bump's run instead,
tagged on the bump's commit. The App token is minted inside `publish` for this repository alone with
contents and workflows, and revoked when the job ends. Without the App the job falls back to the
workflow token, which works whenever main has not moved, and warns.

Setting it up, once: create a GitHub App on the account that owns the repository, with no webhook and
two repository permissions, Contents and Workflows, both read and write. Install it on this repository
only. Put its client ID in the repository's Actions **variables** as `RELEASE_APP_CLIENT_ID` and a
private key it generates in the Actions **secrets** as `RELEASE_APP_PRIVATE_KEY`. A tag or release the
App makes can start workflows where the workflow token's cannot, and none listens: `release.yml` runs
on pushes to main, and the Android release's tags are `android-v*`.

**The two SDKs go to npm by trusted publishing, with no npm token stored anywhere.** The `npm` job
publishes `@deadair/plugin-sdk` and `@deadair/sdk`, the list being `PACKAGES` in the job and in
`scripts/bootstrap.npm.packages.sh`, kept in step by hand. It runs after `publish`, so every version
on npm has a tag and a release behind it, and npm trades the job's OIDC identity for a token that
lasts one command and is accepted only from this repository's `release.yml`. npm configures that
trust only on a package that already exists, so each package's first version is published once by
hand with the bootstrap script, from its release tag; until that is run for a package the job warns
about it and publishes nothing for it. The script needs npm 11.15.0 or later, the first with `npm
trust`, which is newer than the 11.5.1 the job needs to publish with OIDC. It is safe to re-run: it
treats only E404 from `npm view` as "not on npm" and stops on any other error, as the job does,
replaces any trust config that is not exactly this repository's `release.yml` (allowed to publish,
in no environment), and exits nonzero naming any package it could not publish or trust. The script
skips a package that is still private at the newest tag, which is what the client SDK is until the
first release that ships it public. The job packs with pnpm, which rewrites `workspace:` ranges, and
publishes with npm, which does the OIDC exchange.

**The version pull request is not `changesets/action`**, which the kits use. That action writes the
pull request's body out of every bumped package's `CHANGELOG.md` and dies on the first that has
none, and here thirty-four have none: changesets' own changelog generator is off, because it writes a
file per package and this tree has one station. `scripts/release.version.mjs` reads the pending
changesets, lets `changeset version` bump, and writes one entry per release unit in the shape the
`publish` job's awk cuts notes out of; a test runs that exact awk over a generated entry. The
`versions` job then commits the result to `changeset-release/main` and opens the pull request with
`gh`, but only when its commit is still main's head (see "Publishing" for why). It needs "Allow GitHub Actions to create and approve pull requests" on in the repository's
Actions settings, and the pull request runs no checks, because GitHub starts nothing for an event the
workflow token caused. Nothing on that branch is new code, and the merge runs every check before
`publish` tags anything.

**Each app's number is written twice.** Gradle, MSBuild, Xcode and the Stream Deck app cannot read a
`package.json`, so the script copies it into `versionName` in `app/build.gradle.kts`, `<Version>` in
`Directory.Build.props`, `MARKETING_VERSION` in `apps/ios/Config/Version.xcconfig` and the first three parts of the
Stream Deck manifest's four-part `Version`, and the build job's `pnpm release:version --check` fails when a hand edit
moves one copy without the other.

## Publishing

**The variants publish under the COMMIT SHA and the mutable tags are moved onto them afterwards** (`promote`,
a registry-side `imagetools` retag), which is what lets the image jobs run beside the tests rather than behind
them: what the old `needs: [build]` protected was never the images but `latest`, `slim` and `full` (and, in
`promote-apple`, their three `-apple` twins), and those still wait. The speech base is pinned by digest for the fence's reason again — a moving tag there rebuilds and
re-pushes the voice for a change nobody here made.

**The mutable tags only move forwards, and a late run does not take main's head down with it.** The
concurrency group runs one release at a time, but it does not keep them in order. It holds a single pending
run, and a run joining the group cancels whichever run was pending, whatever commits the two are for. On
2026-09-23 GitHub delivered the push for 758b932a (#252) nine minutes late, after the 0.27.2 version merge
and #254. Its run cancelled #254's pending run. It then moved `latest`, `slim` and `full` back from 0.27.2
onto 758b932a, which rewound the station, and rebuilt the version pull request from 758b932a as #255: a
second 0.27.2 that conflicted with main and left out #254's changeset. Three jobs in `release.yml` answer
it now:

- `promote` reads the commit each mutable tag names from the image's revision label, and moves the tag only
  if this run's commit is not behind that one. It asks "not behind" rather than "is main's head" because a
  head that changed nothing in the image promotes nothing. The head rule would leave an image change
  unpromoted behind a docs push merged after it.
- `versions` asks for main's head right before it pushes and pushes nothing for any other commit. That also
  covers the case with no late push: a version pull request merged while an earlier push is still testing.
- `head`, at the start of every run, dispatches `release.yml` on main when main has moved on and every run
  for its head was cancelled, or none exists. It dispatches instead of building the head itself because
  every job builds `github.sha`, and a dispatched run's sha is the head. A manual run also turns every flag
  on, which suits a head that nobody has tested.

None of this holds back a release run: the sha tags, the version tags, the release line and the git tag go
out as before. The mutable tags now move only from main, so a manual run on a branch publishes its sha tags
and stops there.

**The commit goes INSIDE the image as well as into its tag**, which is not redundant: the mutable tags are
moved onto a sha-tagged image afterwards, so a station pulled as `latest` is running a commit whose name is
nowhere on the thing that is running. `REVISION` is passed as the same sha the tag is built from and written
twice — as the standard `org.opencontainers.image.revision` label, which `docker inspect` answers without
starting anything, and as `BUILD_REVISION` in the environment, which the API reads at boot. The second is what
makes "is the station running what I committed" answerable from the console: `/health` reports it for a probe,
`/station/checkup` carries it for the check-up page, and both hand on one string read once by
`modules/shared/build.revision.ts`. The two differ in who can reach them, and deliberately: `/health` is
anonymous because a probe holds no session, so the EDGE refuses it (`/api/health` and `/api/healthcheck` answer
404 in every nginx config) and the probe reaches it in-container on loopback, the way the Dockerfile's own
`HEALTHCHECK` does. Otherwise the commit a station is built from is a build fingerprint readable by anybody who
can reach the station at all. `/station/checkup` is the one that answers this for a person, behind
`platform.view`, which is why the field is on that contract as well as on `Health`. An image built by hand has no argument to pass and reports nothing, which
is the honest answer for something built from a working tree rather than from a commit.

**The release goes inside it the same way, and only on a release run.** `VERSION` is passed beside
`REVISION`, stamped as `org.opencontainers.image.version` and as `BUILD_VERSION`, and read by the same
module; `/health` and the check-up page report it when it is there. It is empty on every other run,
and the API must never fall back to reading `package.json` for it: between releases main carries the
last release's number, so a `latest` image built from main would claim to be a release it is not.
The exact version TAG (`0.1.0`, `slim-0.1.0`, `full-0.1.0`) is a registry retag in `promote`, after
the tests, like the moving tags and the `0.1` line. It used to be pushed with the commit tag on the
argument that an exact version is immutable, which stopped being true when a failed release began to
be retried at the same version.
