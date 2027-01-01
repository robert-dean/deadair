# The desk you can hear

`apps/desktop` is the station as a desktop application: a listener with a real player, and the
operator's console, in one window. The web console is the desk and deliberately does not play the
station; the Android app plays it and grew an operator remote afterwards. This is both from the
start, which is the only thing about it that is genuinely new.

Every paragraph here records a measured failure and the fix that was chosen over the obvious one.
Read the ones covering whatever you are about to change. The always-loaded index is
[`CLAUDE.md`](../../CLAUDE.md), and the client rules this app is subject to are in
[`docs/internals/playout.md`](../../docs/internals/playout.md) — `apps/android` is their other worked
example and is worth reading beside this file rather than after it.

**The first release targets macOS on Apple Silicon and nothing else.** Windows and Linux are later,
behind seams that exist from the first phase (`IStationPlayer`, `ISecretStore`) rather than as a
port to be attempted afterwards.

## Where it sits

**A pnpm workspace member on paper only, deliberately.** Its `package.json` is a name, a version and
`private`, there so changesets can number this app's releases, and it holds no scripts and no
dependencies: turbo finds nothing to run in it and the root `vitest.config.ts` nothing to test. The
`.dockerignore` keeps that one file and drops the rest of the directory, for the reason
`apps/android/CLAUDE.md` gives. A .NET solution shares no task graph, no `dist` and no test runner
with the TypeScript tree, so one CI job of its own is cheaper and more honest than making it
pretend. That job runs on Ubuntu, because nothing it builds or tests needs a Mac (`build.yml` says
why, and `desktop-release.yml` is the part that does need one), and only for a push that touches
`apps/desktop` or `packages/sdk-csharp` (`.github/scripts/changes.sh`). Same arrangement as `apps/android` and
`analysis/`. Build droppings go in the ROOT `.gitignore`, because that is the only one in the tree.

**Two projects and a generated third.** `packages/sdk-csharp` is the API client, generated;
`apps/desktop` holds everything else and references it by relative path, exactly as `:app` includes
`:sdk` next door. `Directory.Build.props` does NOT reach the SDK, which sits outside this directory
and carries its own properties.

## The SDK is generated, and a compile error is a generator bug

`packages/sdk-csharp/**` is emitted by `@contractkit/plugin-csharp` from the `.ck` contracts. Never
hand-edit it; `pnpm build:contracts` overwrites it and the `generated` CI job diffs it. The one
exception is `DeadairSdk.csproj`, which the generator writes once `ifAbsent` and never again — which
is why `scaffold` is off in `apps/api/contractkit.config.json` now that the file exists. Saying
`scaffold: true` there permanently would describe an intention the config does not have.

**C# that does not compile is fixed UPSTREAM**, in the ContractKit repository, with a test and a
changeset, and never here. That is the rule the Kotlin SDK arrived at the hard way — three of its
first four released fixes were compile errors — and the reason this one landed clean on first
contact is that the upstream plugin has an output test that actually runs `dotnet build` with
warnings as errors. **So this tree holds the generated project to the same bar**
(`TreatWarningsAsErrors` in the csproj, which is stated rather than inherited) instead of assuming
it.

**Compiling is one gate and DECODING is a different one, with no upstream test.** The fixtures in
`tests/MaroonedSoftware.Deadair.Sdk.Tests` are the shapes the services really produce, one per
branch, and they exist because a generator can be perfectly happy about a wire name that is wrong.
Two things they have already been worth:

- **`MfaRequiredResponse` is snake_case on the wire** — `challenge_id`, `expires_at`, `method_id` —
  because the contract carries `format(output=snake)`. The first fixture written here guessed
  camelCase from the C# property names and was wrong; the generator was right, and the web console
  reads `challenge.challenge_id` to prove it. Getting that backwards is precisely how the Kotlin SDK
  once failed sign-in with a missing-field error on code that compiled.
- **`/auth/token` sends a FORM, not JSON.** The contract declares
  `application/x-www-form-urlencoded` first and the generator uses the first declared mime, so the
  grant travels through `SdkHttp.Params` walking the record's JSON. It is invisible at the call site,
  which is why `TokenRequestEncodeTests` asserts the wire text rather than the object. This is the
  only place in the client where an ENCODE bug can fail sign-in against a server behaving perfectly.

## Four toolchain facts that are not preferences

**xunit v3 runs on the Microsoft Testing Platform, and the .NET 10 SDK deleted the VSTest path it
used to reach.** So `Microsoft.NET.Test.Sdk` and `xunit.runner.visualstudio` are NOT referenced —
adding either back produces "Testing with VSTest target is no longer supported". What selects the
runner is the `test` section of `global.json` and nothing else. The `TestingPlatformDotnetTestSupport`
property is the older opt-in for driving a platform project through VSTest on an SDK that still had
one; it is documented as unnecessary on .NET 10 and was measured here as insufficient as well, which
cost a pass to find out. A `dotnet.config` with a `[dotnet.test.runner]` section does nothing.

**An XML comment may not contain a double hyphen.** `Directory.Build.props` failed to load the first
time it was written, because a comment quoted a command-line flag. MSBuild reports it as
`MSB4024 ... could not be loaded`, naming the file and not the reason, from every project that
imports it. Name flags in prose here, not in punctuation.

**Analyzer CA1707 is off for `tests/**` and nowhere else.** A test name is a sentence and the
underscore is the break between the claim and the qualifier that earns it a test
(`DecodesAQuietStation_WhichIsAnOrdinaryAnswerAndNotAnError`). The Kotlin listener writes the same
names inside backticks, which C# does not offer. A public API with an underscore in it is still
wrong, which is why the suppression is scoped in `.editorconfig` rather than switched off globally.

**Central package management, and every `Avalonia.*` package moves together.** Avalonia's packages
are built as a set and mixing versions inside one build fails at run time rather than at compile
time, which is the expensive way to find out. `Directory.Packages.props` is the only place a version
is written.

## What the station does to a client

All of this is `docs/internals/playout.md` and applies here exactly as it applies to the phone. It is
repeated rather than referenced because every line of it is a way to break a station by accident.

**Connecting to a mount is what puts the station on air.** `playout.airMode` defaults to `audience`,
so the seconds after somebody presses play are warm-up — the lease, the first record, the encoder —
and a client that draws them as an error, or as a spinner that never resolves, is misreporting the
station's ordinary behaviour.

**Never probe the mounts to find out which exist.** A connection, however brief, is an audience for
the full five-minute linger, so a settings screen built that way would put a silent station on air
for five minutes. `GET /nowplaying` carries `mounts[]` for exactly this, and it is the only thing to
read for it.

**One User-Agent from every request** — audio, API and artwork. HLS listeners are counted per IP and
agent from playlist re-fetches, so a client sending two agents is two listeners and one sending none
is whatever the platform's default happens to be. It goes on in a `DelegatingHandler` on the one
shared `HttpClient`, never at each call site, because an interceptor cannot be forgotten by a new
caller. The player gets the same string: on macOS through `AVURLAssetHTTPUserAgentKey`.

**Stop must DROP the connection, never pause.** A paused live connection is still an audience to the
gate. This is the Android `LivePlayer` rule reached from the same direction.

## The player is the platform's own

**AVFoundation, not a bundled engine.** `AVPlayer` handles ICY MP3 and HLS natively, reconnects on
its own, and ships with the operating system, so there is no libvlc to bundle and no arm64 dylib
question to answer. `MediaPlayer.framework` gives the system Now Playing widget and the media keys,
which is the desktop's version of what `MediaSession` buys on Android — and the same rule applies to
the Next key: it is the OPERATOR's Skip, so it is registered only while the cached roles say `admin`.

`IStationPlayer` is the seam, and `PlaybackConductor` holds the policy above it (warm-up until the
first `Playing`, then backoff reconnects) so that neither the choice of engine nor the choice of
platform reaches a view model.

### What AVFoundation did on the first run

Measured against the live station on 2026-09-07 by `spikes/PlayerSpike`, which is why that program
is kept and is in the solution: it is how this is re-measured after any change to the shim.

**It plays both mounts, and the two are not equally quick.** MP3 reached `Playing` at about five
seconds, consistently, and HLS at between 0.2 and 1.5 seconds. That gap is worth knowing before
anybody tunes a spinner: five seconds of silence after pressing play is the ORDINARY case on the
default mount, not a slow station, and on an audience-gated station it is partly the station itself
waking up.

**AVFoundation is serviced by the MAIN thread's run loop, and this cost two wrong diagnoses.** In a
console host the player opened, reported buffering, and then sat there forever with no audio and no
error — which looks exactly like a broken player and is a host that never let it work. Two things
have to be true: something must pump the run loop, and it must be the thread the player was built
on. The first version pumped `[[NSRunLoop currentRunLoop] runUntilDate:]` and returned in a
hundredth of a second, because **a run loop with no input source attached does not wait**; the
second attached a timer and waited correctly, on a thread-pool thread, which is not the one that
matters. The fix in the spike is that nothing in it may `await`: a C# `await` resumes on the thread
pool, the main thread parks, the main queue is never drained, and the player stalls. An Avalonia app
runs a main loop already, so **the rule that survives into the app is that the player is built and
driven from the UI thread**, and `MacRunLoop.Pump` is for headless hosts and must never be called
from a GUI one.

**Whether stopping drops the connection is NOT established by a socket count, and an earlier version
of this file claimed it was.** The claim was written from a measurement that was really counting the
API client's keep-alive. What is actually true: **AVFoundation holds no audio socket in this
process** — `lsof` on the app's own pid shows none at all while the player reports rate 1.0, proved
with a standalone Objective-C program that opens no other connection — and the helper that does hold
it is not visible to `lsof` without elevated privileges. So there is no socket witness available
here, and the spike no longer prints one.

What the rule rests on instead: `replaceCurrentItemWithPlayerItem:nil` releases the item and its
loading, which is Apple's documented way to stop a live stream rather than suspend it, and pausing
demonstrably is not that. The honest end-to-end witness is the station's own listener count, which
lingers five minutes past the last listener by design — so confirming it means watching that count
fall six minutes after a stop, on a station nobody else is listening to.

The lesson is the one this file keeps relearning: a diagnostic that prints a plausible number is
worse than none, because it gets written down as a measurement.

**`AVURLAssetHTTPUserAgentKey` needs a deployment target of macOS 13**, which is why `build.sh`
passes `-mmacosx-version-min=13.0`. It is the only supported way to set the agent on the connection
that carries the audio; the older `AVURLAssetHTTPHeaderFieldsKey` trick applies to range requests
alone, so the request that actually streams goes out as AppleCoreMedia and is counted as a different
listener from the rest of the app.

**A wait that never ends is a drop, and only the media clock may call it off.** AVPlayer reports a dead
connection as a failure only some of the time; the rest it waits for bytes that are not coming, and a
wait after audio reads as `Playing` so that a two-second hiccup flashes no banner. So wifi going with
the stream open left the bar on Listening over silence, with no retry. `PlaybackConductor` now holds a
timer on every wait: `StallLimit` (10s) on a connection that has carried audio, `WarmUpLimit` (30s) on
one that has not yet, which includes every retry, because a new connection is warm-up whatever the
last one did. A wait is timed once from its first reading, or a player repeating itself on each poll
would hold the limit off for ever.

At the limit it reads `da_player_position` first, because `AVPlayerItemPlaybackStalledNotification`
can leave the phase at Buffering with audio still coming out, and each reload repeats Icecast's burst.
Moved by a second or more means the phase is stale, and the wait is watched again from there; stood
still, or a player with no `IPlaybackClock`, means a drop. Both the clock and the conductor belong to
the UI thread, so the timer only raises `StallDue` and the view model posts `StallElapsed` back.

Measured 2026-10-31 through the shim against a paced local MP3 mount that stopped sending and held
its socket open: the clock ran at a second a second and read 0.00 through warm-up, the phase went to
Buffering as the buffer ran out, the clock stood at exactly 17.46 from then on, and AVPlayer reported
a failure of its own 11 seconds into the wait. So on a quiet socket the limit and AVPlayer are
close, and it is the cases where AVPlayer says nothing that the limit is for. A real wifi drop has
not been measured.

**A retry tears the old player down, and that reports `Stopped`.** Read as a drop, it spent the backoff
and armed a second retry on top of the attempt, which cut off a mount that takes five seconds to answer
and happened to double as the only watch on a retry that hung. `BeginRetry` marks the attempt as ours
and starts its watch itself, so one that reports nothing at all is still timed. An attempt says
Reconnecting until it has audio. The BluOS player has no clock, so a speaker waiting past the limit is
reloaded on the limit alone, which is unmeasured against a real amp.

## Avalonia 12, and five things that are not in any migration guide

**`ExtendClientAreaChromeHints` was REMOVED.** The window runs under the title bar with
`ExtendClientAreaToDecorationsHint` plus `ExtendClientAreaTitleBarHeightHint`, and the drag region is
whatever carries `WindowDecorationProperties.ElementRole="TitleBar"`: the 38-unit title row across
the top of `ShellView`, above the panels, which holds the wordmark. It is
worth knowing that `WindowDecorationMargin` reads as zero in a headless render, so a layout that
positioned itself from it would differ between what is drawn and what is looked at; the 80px the
traffic lights need is written down instead.

**A custom `ThemeVariant` cannot be named as a string in XAML**, and the app no longer has one: it
asks for `ThemeVariant.Default` and the theme dictionaries are keyed by the BUILT-IN `Light` and
`Dark`, which are ordinary strings. The rule survives for anyone reintroducing a variant of their own
— `RequestedThemeVariant="Whatever"` and `<ResourceDictionary x:Key="Whatever">` both compile and
then throw at startup, and both have to be `{x:Static}` — and it is why the built-in pair is the
cheaper answer.

**`Avalonia.Diagnostics` has no Avalonia 12 release.** It stops at 11.3.20, so the developer tools
overlay is simply unavailable and asking for it fails the restore rather than degrading. Checked
2026-09-07.

**A `ResourceInclude` goes inside `ResourceDictionary.MergedDictionaries`**, not directly under
`Application.Resources`, and `TextBox.Watermark` is obsolete in favour of `PlaceholderText`.

**Avalonia's build-time telemetry task writes a file, and a sandboxed session cannot.** It fails as
an `MSB4018` stack trace out of `Avalonia.BuildServices.targets` with no mention of a sandbox, which
reads as a broken toolchain. There is no opt-out property in the targets file; the answer is to build
with the sandbox off, as with NuGet restore.

## Plugins

**The app loads plugins, and the only thing one can be is somewhere else to play the station.** A
plugin finds devices and hands back an `IStationPlayer` per device; it contributes no UI, references
no Avalonia, and never learns what a phase means. `apps/desktop/plugins/bluos` is the first and the
worked example, and its own measurements are in `Plugins: BluOS` below.

**Bundled plugins load through the same path a third-party one does, and that is the point of the
`BundledPlugin` item in `Directory.Build.targets`.** It becomes a project reference that is built and
never compiled against, plus a copy of the plugin's whole output under `plugins/<id>/`, with the
id's dots written as hyphens (`plugins/deadair-bluos/`). If the app
could name a type from a plugin it ships, the bundled one would work through a path nothing else uses
and the third-party path would rot unnoticed. The PUBLISH copy is a second target on purpose: publish
assembles its own directory and carries nothing the build put in the output one, so without it the
app bundle ships with no plugins at all — which a successful build does not reveal.

**The folder is hyphenated because codesign reads a dotted directory inside `Contents/MacOS` as a
nested bundle.** `plugins/deadair.bluos` failed the signed app's strict check with "bundle format
unrecognized, invalid, or unsuitable". The loader names a plugin from its manifest and never from its
folder, so the folder is only a location, and it is the same in a build and a publish so the two
cannot drift. A plugin in the user's plugins directory can be called anything: that folder is not
inside the signed bundle.

**A plugin csproj needs two properties that look like boilerplate and are not.**
`EnableDynamicLoading` is the SDK's own switch for a library that is loaded rather than referenced:
without it a class library leaves its packages behind and writes no `deps.json`, which is the file
the loader's resolver reads. `IsRidAgnostic` is needed because `Directory.Build.props` declares
`RuntimeIdentifiers` for the whole tree, which stops the SDK treating any project as
runtime-agnostic — and the app's self-contained publish then pushes its `RuntimeIdentifier` and
`SelfContained` down into every plugin and copies an entire runtime pack into each one's folder.
With both, the BluOS plugin's folder in the bundle is 108KB.

**The contract reference is `Private="false"`, and the loader has a shared-assembly list, and the two
are guarding the same thing.** A type is identified by its assembly AND the context that loaded it,
so a plugin holding its own copy of the contract implements an `IOutputTargetProvider` that is not
the one the app asks for. What that failure looks like is a message saying a type does not implement
an interface it visibly implements, with nothing wrong in any line of code involved. `PluginLoadContext`
answers `null` for the contract before consulting its resolver, which sends the runtime to the app's
own copy. `PluginLoaderTests` proves it by putting a copy of the contract beside the plugin on purpose.

**Load contexts are not collectible, deliberately.** An unload takes effect only once nothing anywhere
holds a reference, and a device player is exactly what a subscription or a pending request keeps
alive, so a collectible context would usually fail to unload while reporting nothing. Reconfiguring a
plugin disposes the instance and builds another from the same context, which is what an operator
needs; replacing the plugin's CODE means restarting the app.

**The manifest is a `plugin.json` beside the assembly rather than an attribute, and the ordering is
why.** The compatibility check has to happen BEFORE the assembly is opened or it can be defeated by
exactly the assembly it exists to keep out, and a disabled plugin's name and settings have to be
drawable with nothing executed.

**Bundled plugins are on unless somebody turns them off; plugins in
`~/Library/Application Support/deadair/plugins` are off until somebody turns them on.** Shipping one
is the decision to have it. That default produced the one real bug of the whole exercise: an absent
entry in the settings file is "nobody has said", not "disabled", and reading it as the latter meant
that saving a bundled plugin's configuration wrote `enabled: false` and switched it off in the same
breath as a change the operator did mean.

**A plugin gets its own `HttpClient` and never the station's.** The one-client rule this app is
otherwise strict about exists to be counted as a single LISTENER; a plugin talks to a box on the
local network, which is a different listener by design and must never be handed the station's bearer
token. Its timeout is infinite and every plugin request carries its own deadline, because a client's
timeout cannot be changed after its first request and no single number serves both a long poll and a
quick command.

**There is no `secret` config field type.** A secret must not go in the settings file, which means a
text-keyed credential store and a Keychain that can hold something other than a session: real work
for a plugin that does not exist. A plugin declaring one is refused with the type named, which is
honest; drawing it as a text box would put a password in a JSON file in somebody's home directory.

## Plugins: BluOS

**Measured against the Office M10 V2 on BluOS 4.16.22, 2026-09-08**, by
`plugins/bluos/spikes/BluOsSpike`, which is kept in the solution for the reason `PlayerSpike` is:
it is how this is re-measured, and half of what it tells you comes from a firmware that moves under
everybody. Read [now-playing-displays](https://github.com/robert-dean/deadair/blob/71e431d4/docs/todo/now-playing-displays.md)
first; it is the earlier probe of the same amp and it closed the DISPLAY half of this permanently.
**Half of that closure was reopened on 2026-09-16**: the amp draws artwork carried in the ICY
`StreamUrl` field, per record and with no reconnect, which the mount now fills
(`docs/internals/playout.md` § "What a listener's player is told"). The `/Play` findings below stand,
and the plugin's caption and logo settings are still one-shot for the reason given; what changed is
that the cover follows the record on its own, so this plugin no longer needs to try.

```bash
dotnet run --project apps/desktop/plugins/bluos/spikes/BluOsSpike -- https://radio.example.com
```

**A player handed a mount reports that mount, and this corrects the earlier probe's biggest gap.**
`/Play?url=` produces `service=https` and `streamUrl=https://radio.example.com/live.mp3`, the bare
URL, from the moment it is asked rather than from the moment it plays. The probe had only ever seen
a `streamUrl` for a station added through the controller app, where it arrives prefixed
(`TuneIn:https://…`), so `BluOsPhase.Match` looks for the mount INSIDE the value and both readings
answer `Ours`. The phase table's "did not say" row survives as a defensive one: reading silence as
"not ours" would report a player that IS playing the station as stopped.

**`pause` does not mean somebody pressed pause.** When the station's stream stopped arriving the
M10 went to `pause` with `secs` frozen, not to `stop` — so the word covers a hand on a remote and a
stream that died, and nothing on this side can tell them apart. Both are `Stopped` here, which is
right for both: the conductor's answer to a stop nobody asked for is to try again, which is what the
second case wants and is harmless in the first.

**Warm-up is about seven seconds and it is all `connecting`.** Six seconds of `connecting`, one
`stream` with `secs=0`, then `secs` climbing. On an audience-gated station those seconds ARE the
station — the lease, the first record, the encoder — which is why the plugin reports `Opening` and
`Buffering` through them and never a failure.

**A long poll returns at its timeout with the same etag, and `secs` is not part of the etag.** Sixty
seconds in, the position had gone from 12 to 73 and the tag had not moved. So a long poll that
answers nothing new is the ordinary case, not a fault, and the warm-up stretch has to be polled
plainly: the transition that matters there is `secs` leaving zero, which by construction will not
wake a long poll.

**`/Play` against the URL already playing really is inert**, as the probe found: `secs` kept
climbing 75 → 78 with no reconnect. That is why `BluOsPlayPlan.StopFirst` exists, and why it is a
CONDITION rather than an unconditional stop — the host re-calls `PlayAsync` after a poll failure
too, and a player streaming perfectly well while a status request timed out must not be interrupted
to prove it.

**`/Volume?level=` answers with the new level**, so the setter needs no read-back.

**The status lags the command.** `/Stop` answered `stop` and the `/Status` immediately after it still
said `stream`. A watcher that read the next status as the truth would report a stop as having
failed; the player reports `Stopped` from the command itself.

**The same player writes its own address in two cases.** `/SyncStatus` gives `90:56:82:0A:BC:0D` and
the LSDP announcement gives `90:56:82:0a:bc:0d`. Nothing compares them today, and anything that ever
does has to fold the case first. The device's id comes from LSDP, which is also where the port comes
from — every player is on 11000 except a CI580, whose four zones are on 11000, 11010, 11020 and
11030.

**UDP 11430 bound with `ReuseAddress` on the first try**, so the fallback to an ephemeral port and a
unicast-reply query is written and UNMEASURED. What would exercise it is running the BluOS
controller app on the same Mac.

**Connecting the amp is a listener arriving**, which on an audience-gated station is what puts it on
air, and it is what the amp does daily anyway. The spike always stops what it started: a player left
streaming is a listener the station keeps counting with nothing left to stop it, which is the failure
the plugin's own dispose exists to avoid.

## Somewhere other than this Mac

**Changing output is a TRANSFER and never an addition.** A network player fetching the mount is a
listener to the station in its own right, anonymous and counted, so a moment with both playing is a
moment the station serves two audiences for one person — and on an audience-gated station it then
holds the mount open for five minutes for somebody who has walked away. `OutputSwitch` detaches,
stops and drops the old target before the new one is asked for anything.

**Detaching a handler is not enough by itself.** A player reports on whatever thread it likes, so an
event can already be on its way when the handover happens, and it would arrive telling the conductor
that the player it is now watching had stopped: a reconnect, of the wrong device, in the middle of a
deliberate move. Each subscription knows which target it belongs to and goes quiet once that is no
longer the current one.

**A handover is warm-up, not a stall.** The conductor is handed a player that has heard nothing, so
`TargetChanged` resets it; drawing the gap as a reconnection would describe a fault where somebody
asked for a move.

**`DesktopSettings.Volume` is THIS MACHINE's volume and nothing else.** A speaker's belongs to the
speaker: it is shared with whoever else plays to it and a hand on its front panel moves it, so
remembering it here would bring this Mac back at whatever the kitchen was set to. The slider writes
through to whatever is current and writes to the file only while the output is local, and it is drawn
DISABLED until a device has said how loud it is — one sitting at zero reads as silence rather than as
a question nobody has answered.

**Nothing ever moves playback on its own.** A device that stops answering is reported by its own
player, which the conductor already knows what to do with. Quietly falling back to this machine would
start the Mac's speakers unasked, in a room somebody may have left, and add a second listener while
the first was still being counted. A device missing from a scan is drawn as missing and left playing.

**A remembered device that is not there is reported and KEPT.** A speaker switched off tonight is on
again tomorrow, and forgetting would make the app's memory depend on whether anybody happened to open
it during the evening. It is matched by id first and address second, because a player given a new
lease is the same speaker.

**A device is never handed a station at `localhost`.** A speaker resolves an address for itself, so
that one means nothing to it, and what the operator gets is a device playing silence — the hardest
fault there is to read. `OutputReach` asks first and turns it into a sentence.

**Discovery runs at launch, on opening the picker, and on asking it to look again. Never on a timer.**
A scan is a broadcast plus a request to every device the operator wrote down, and between opens nobody
is looking at the answer.

**Switching a plugin off, or saving its settings, releases its device first**, so the speaker is
stopped by the plugin that owns it while that plugin is still there to stop it. The remembered choice
survives: the app took the plugin away for a moment, the operator did not change their mind.

**Quitting lets go of the speaker too, and for a while it did not.** The container used to be
disposed in `Program.Main` after the main loop, and on macOS a quit (menu, ⌘Q, Dock, logout) never
returns from that loop: AppKit calls `exit` from inside Avalonia's shutdown. Found only because the
new log's `deadair exiting` line never appeared, with an exit code of 0. So the device player's
dispose, which is the request that stops the speaker, never ran. The disposal now happens in the
lifetime's `Exit` event, on the pool, waited for with a five-second bound (`App.ReleaseOnExit`).
Measured that `Exit` runs on a menu quit; NOT yet measured against a speaker that was playing.

**The window names the speaker, in a strip across its top; the bar still shows only the icon.** This
used to say the speaker was an icon and a tooltip and never a name. That answered the bar's problem
(full at its 820px minimum, where a caption pushed the expand button off the end) and left a worse one:
somebody across the room from the screen could see that the sound had gone somewhere, never where,
without walking over to hover. So while `OnDevice` is set a thin accent strip under the title row reads
"Playing on <name>" (`PlayingOnStrip`, tested in Core), and a click on it opens the same
`OutputPicker` the bar's button does, which is also what makes the picker rescan. The strip says nothing
on its own and never moves playback; a speaker missing from the last scan is still named, with
"which is not on the network" after it. The bar's icon is unchanged and still takes the accent. Frames:
`shell-playing-on` and `shell-playing-on-missing-min`.

**The system's now-playing widget is unchanged, and `Pause == Stop` now reads "or tell the device to
drop it".** Two things here are unmeasured: whether macOS keeps a Now Playing entry for an app that
is producing no audio itself, and whether Avalonia's headless renderer can capture a flyout at all
(the picker is rendered as a control on its own on the assumption that it cannot).

## Previews

**A preview is a second platform player over a temporary file.** `ClipPlayer` (Core) writes the
bytes to a file and plays `file://` through the same `IStationPlayer` the station uses, so there is
no second kind of player and the class is tested with a fake one. The bytes are fetched through the
ONE station client first, because the preview endpoints want the operator's bearer token, which only
that client carries; AVFoundation fetching a station URL itself would go out without it.

**Measured, 2026-09-29:** a local WAV through `MacStationPlayer` reports Opening, Buffering, Playing,
Ended, Stopped, and `ClipPlayer` takes Ended as its cue to stop and delete the file. The check first
looked broken (stuck in Buffering) only because a console app's `await` resumed on a pool thread
and the run loop was then pumped from somewhere the player's notifications never arrive. The app's
UI context keeps the two together; a scratch check has to as well.

**One preview at a time, app-wide** (`PreviewsViewModel`), and the station is left playing: a
preview is heard OVER the broadcast, and one that stopped the station in the operator's ears would be
a preview they could not judge against it. Every audio endpoint answers a family of records per
content type holding `Data`; `Services/Clips.From` reads that shape once instead of a switch per
endpoint. AVFoundation plays WAV, MP3, AAC and FLAC; an Ogg answer will fail to open, and says so.

## Files in and out

**`IFilePicker` is the one way a view model reaches the system's open and save panels.** A view
model has no window, and Avalonia's `IStorageProvider` hangs off one; `FilePicker` asks the main
window's. A cancelled panel answers null or false, which is an answer rather than a failure, and a
file is read whole, because everything the station takes (a clip, a pack, a playlist, a persona) is
small enough to be.

## Closing is not quitting

**Closing the window hides it and the station plays on; only a quit ends the app.** It used to quit,
Avalonia's default, which stopped the radio for anybody who only wanted the window out of the way.
`Services/WindowKeeper` sets `ShutdownMode.OnExplicitShutdown`, cancels the person's own close and
hides instead, and shows the window again on the Dock's reopen. Its one rule,
`HidesInsteadOfClosing`, is deliberately narrow and tested: every way out of an Avalonia app closes
the window on its way, so a hide for anything but the person's own close (the app quitting, a
logout, code) would make the app impossible to quit.

**Dock reopening arrives only for a bundled app.** A `dotnet run` has no bundle identifier for macOS
to route it to, so under `dotnet run` the menu-bar icon's Show is the way back. Measured against the
bundle: the close button leaves zero windows and the process running, `open` on the running bundle
(which is what a Dock click sends) brings the window back where it was, and a quit exits with the
log's closing line.

**The menu-bar icon is where the station is while the window is away.** What is on air (a disabled
first item), Listen or Stop, Skip for the operator, Show and Quit. Skip follows the operator gate and
not `NextSkips`, because that setting exists for a key pressed without looking and a menu item is
read and chosen; it is the desk's own `SkipCommand`. Two Avalonia 12 facts it cost a build each to
learn: the template flag is the ATTACHED property `MacOSProperties.IsTemplateIcon`, not a property of
`TrayIcon`, and a `TrayIcon` needs its own `x:DataType` for a compiled binding even though it binds
through the Application's DataContext. The icon is 44 pixels, black on transparent, built by
`make-app-icon.py` with the dark shapes inside the skull cut out so it still reads as one at 22
points. Check it by asking macOS, status items being `menu bar 2`:

```bash
osascript -e 'tell application "System Events" to tell process "deadair" to get {name, enabled} of every menu item of menu 1 of menu bar item 1 of menu bar 2'
```

(click `menu bar item 1 of menu bar 2` first, or the menu has no items to list). Measured: the item
is 24 by 24 points, and every command is enabled, which is the sign a native command bound.

**It is not there on a first run.** The `TrayIcon` is declared `IsVisible="False"` and
`App.ShowTrayOnceAttached` shows it the first time the shell reports a station, then leaves it:
there is no station for it to stand for until then, and its Listen would play nothing. Once rather
than bound to `HasStation`, because that drops for the moment a change of station takes and a
binding would blink the icon. Measured twice with the settings file set aside: `menu bar 2` did not
exist on the setup screen, and after an address connected it held one item whose menu read Nothing
on air, Listen, Show deadair, Quit deadair. A first run therefore has no Show, so a window closed on
the setup screen comes back only from the Dock, which a `dotnet run` does not have.

## The system's own now-playing display

**It only works from a bundled application.** A plain `dotnet run` has no bundle identifier, so macOS
has nothing to attribute playback to and the widget stays empty. That is a property of how the app was
launched rather than a fault, and it is one of the reasons `tools/macos/make-app-bundle.sh` exists.

**The next button is a statement about the ACCOUNT, not about the player.** A live mount has no next
track, so the system offers none by default; turning it on is what puts the operator's Skip on a
keyboard, and it is enabled only while the signed-in roles say `admin`. Pressing it runs the desk's
own skip rather than anything on the player, so a keyboard skip and a clicked skip cannot disagree
about notices or roles. Previous, seek and scrub are permanently disabled: a system that drew them
would be promising something the station cannot do.

**Pause and stop are the same command here**, and both drop the connection, for the reason `Stop must
DROP the connection` gives above.

## What the listener does

**The playhead refuses to guess.** `remainingMs` is absent whenever the station's decoder cannot say,
and the obvious fallback — the clock minus `startedAt` — measures when the station STARTED the record.
That leads what a listener is actually hearing by the encoder and client buffers, and drifts further
the worse their connection is. So `Playhead.Position` answers null and the bar draws nothing, because
a progress bar that is confidently wrong is worse than one that is absent.

**The bar projects from the reading the title was drawn from, not from the latest poll.** The title
waits out `NowPlayingHold.NowPlayingLead`; the bar used to read `_repository.Current`, so for those
five seconds after every record change it counted down the NEXT record under the current one's
title, and the rest of the time it ran the lead ahead of the audio. `NowPlayingHold.Heard` pairs the
reading in effect with when the listener hears it (read at plus the lead), `ApplyTrack` keeps it as
`_heldReading`, and `Tick` and the system widget project from that. `Playhead.Position` therefore lets
`now` fall before its anchor: clamping that gap held the bar still for the lead after every reading,
which on a three-second poll is a bar that never moves. The price is that a wall clock corrected
backwards can step the bar back until the next reading re-anchors it, a few seconds at most.

**The words follow the HELD reading too** (`Core/NowPlaying/Lyrics`, the Android and iOS rules
ported case for case). `GET /nowplaying/lyrics` is read once per airing, keyed on the held track's
`startedAt` as `ItemKey` is, and only while signed in, since the route is `platform.view`;
`ShellViewModel.ApplySession` says which through `SetSignedIn`. The old answer is kept while the next
loads, because `Lyrics.State` already refuses one whose `startedAt` is not the heard record's, and
clearing it would only flicker the section. A line's `atMs` is on the FILE's timeline, so the position
is `(cueOutMs ?? durationMs) - remaining`, with remaining derived from the playhead's ELAPSED, and the
half-second `Tick` re-lights it; never the wall clock since `startedAt`
(`docs/internals/breaks.md`). A failed read is no words, said in the log and nowhere else. The panel
draws them under the record, foldable for the session: timed lines in their own 200-unit column,
scrolled so the sung line sits two below the top (`Controls/LyricColumn`, which jumps on a new song
and glides after), plain words whole. A line whose source timed its words lights word by word
(`Lyrics.CurrentWord` and `SungLength`): the sung part in the accent over a blurred copy of itself
for the glow, and the tick drops to 100ms while such words are showing (`LyricsViewModel.FollowsWords`)
and goes back to 500ms otherwise. A line with no word timings is drawn exactly as before. The
`shell-desk-lyrics` and `studio-lyrics` frames in `tools/Shots` pose them with words written for the
purpose, never a real song's, with the lit line sung as far as its fourth word.

**A failed poll keeps the last good reading and marks it stale.** Blanking a screen because one
request timed out throws away something true and still useful. It is the station's own rule read from
the other side: a failed reading of the listener count is "could not say", never zero.

**Who is presenting is one line, in the Android app's words** (`Core/NowPlaying/HostLine`): "with
Cass" under a record, "Cass is on the mic" during a break. It reads `show.host` from `/nowplaying`,
which the station leaves out when nobody on air has an on-air name, and a record with nobody to name
says nothing rather than "with the host". A break falls back to "The host is on the mic", because
then the line is the only thing saying the station is talking rather than playing. A break's artist
is empty, so the credit line is hidden on `HasArtist` rather than drawn as a blank line's height.

**The presenter's picture goes beside that line, and a break takes it as its cover**
(`Core/NowPlaying/HostPortrait`). `show.hostArtUrl` is a path under the API root, a cover's shape, so
it goes through `StationUrl.ArtUrl` and the `Artwork` control like a row's cover, fetched and kept by
`ArtworkLoader`. A break has no art of its own and used to draw the initial of its label, so it takes
the portrait as the hero cover instead, through the same `LoadArtworkAsync` as a record's: the page's
wash, Studio's backdrop and the system's Now Playing follow it. A record keeps its cover, and one with
none keeps its initial, because the record is still what is on air. The picture is drawn beside the
line only where the line is, and not during a break that has it as the cover, where it would be the
same face twice. It stays square, under `DaCornerNone`. Its gap is the picture's own margin rather than
the grid's `ColumnSpacing`, which a collapsed column still pays: with spacing, every line with no
picture moved eight units right, which the first `shell-desk-break-portrait` frame showed. Absent the
field, the desk and the panel draw pixel for pixel what they did; the frames with a picture are the
`-portrait` ones in `tools/Shots`, which serves one picture to the loader and a 404 for every other
address.

**The sleep timer stops the listener and nothing else, and matters more here than in a music app.**
A connection is an audience to an audience-gated station, so somebody asleep with the app playing
keeps the station on air for as long as the Mac is awake. `Core/Playback/SleepTimer` is only the
clock; `ListenerViewModel` owns it because it owns the only stop, and elapsing runs `ToggleAsync`,
the same Stop a person presses, which drops the connection or asks the speaker to stop. It never
reaches the station's playout. Any stop cancels it, so every way of stopping leaves the same state.
It is chosen on the Settings page (the shell carries the choice across, as it does the mounts) and
saved nowhere: a timer set last night must not stop tonight's listening. The note under it is a
wall-clock time in the Mac's own 12- or 24-hour convention, so it needs no ticker.

**Settings are tolerant of a bad file, and that hid a real bug once.** `FileSettingsStore` treats an
unreadable file as an install with no preferences, which is right — the worst case is retyping a
station address, and refusing to start is worse. But the appearance enum had no string converter, so a
hand-written file naming one failed to parse, the tolerance swallowed it, and the app started as
though it had never been configured, taking the station address with it. Found by RUNNING the app
and noticing it opened no connection. The converter is on the enum now and a test asserts the file
reads as names; the lesson is that a deliberate catch needs a test proving the ordinary path through
it works.

**And a file that could not be read is never written over, which the tolerance did not originally
say.** Starting clean was only half of it; the other half was the first write of the session. A
volume change, a plugin saving its configuration, anything, wrote the defaults the app had fallen
back to over the file, and the station address and every plugin's settings went with them. A file
from a newer build did it on a downgrade. Found by comparing against Sonora, which refuses to write
a file it could not parse. Now a failed load sets `ISettingsStore.Problem`, changes keep applying in
memory, the disk is left alone, and both the setup screen and Settings say so with the path. The
file is deliberately NOT renamed aside: the next launch would then start clean and write defaults,
the same loss one launch later beside a file nobody will find.

## Changing station

**The app can be pointed at another station without restarting, and until now `AttachAsync` had only
ever run once per process.** A second attach over the first would have left the transport and
running-order pollers reading the OLD station with the NEW station's token, the old record and cover
on screen, and the old catalog in the library forever (each library tab fetches only while empty).
So `ShellViewModel.SwitchAsync` detaches first: the listener stops through its own Stop (the old
station hears its audience go), the pollers are disposed, the pages that fetch only while empty are
emptied, and then it attaches as a first run would. Programme, History, Check-up and Voice fetch on
every visit and need nothing.

**Work begun for the old station can land after the switch, and is dropped.** A reading the hold
was about to release and a cover still downloading both carry the attachment they belong to
(`ListenerViewModel._attachment`, and the cover's own key), and `NowPlayingHold.Reset` empties the
hold. Without them the old station's next record would appear on the new station's screen a few
seconds in.

**Asking is not switching.** Change station (Settings) and a `deadair://` link both show the setup
screen prefilled, with a way back ("Keep the station I have"); nothing is let go of until the new
address answers and is connected. The same address again just closes the screen. A sign-in is kept
per station in the Keychain, so switching back finds the operator signed in: `SessionManager` never
deleted a session for another origin, whatever its comment used to say.

**A `deadair://` link proposes a station; it never switches to one.** `Core/Station/StationLink`
reads `deadair://connect?station=<escaped origin>`, which is what the console writes and the only
form that can name a plain-http station on a home network, and `deadair://host[:port]` as https
shorthand; anything else is refused. The bundle registers the scheme in `Info.plist.in`, macOS
delivers the link to the running instance (so there is no single-instance code), and
`WindowKeeper.UriOpened` hands it to `ShellViewModel.OpenStationAsync`, which waits for `StartAsync`
first because a link that LAUNCHED the app arrives while the settings are still being read. Only a
registered bundle receives one:

```bash
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f apps/desktop/artifacts/deadair.app
open "deadair://connect?station=https%3A%2F%2Fradio.example.com"
```

Measured against the bundle: the same station while running, a different origin while running (it
offered and switched nothing), and a cold launch from a link each wrote `link: offered` to the log.

## The session

**Listening is accountless and stays that way.** A session buys the `platform.view` reads and the
manage verbs; it buys nothing about hearing the station.

**Tokens live in the OS credential store**, behind `ISecretStore`, keyed by station origin. This is
the one place the desktop deliberately departs from the Android app, which keeps them in an
unencrypted DataStore file and says so: a desktop is more likely to be a shared machine, and the
Keychain is one `LibraryImport` file rather than three native integrations while only macOS is
supported. It uses the `SecKeychain*` family, which is deprecated and still present; the newer
`SecItem*` one takes a `CFDictionary`, and building one across P/Invoke is more native code than the
whole store.

**A refresh has THREE outcomes, not a token or nothing.** This was a nullable string until a test
asked what happens when the station is down during a refresh: the 5xx propagated out of the handler
and surfaced at whoever had triggered it, so a poll asking for the running order reported a failure
to exchange a token. "The session is over" and "the station could not be asked" want opposite
handling — one signs the operator out, the other changes nothing and hands back the caller's own 401
— and a null cannot tell them apart. `RefreshOutcome` is `Renewed`, `SessionEnded` or `Unavailable`.

**The refresh is single-flight, and that is not tidiness.** Refresh tokens are single-use and
rotating, and presenting a spent one revokes the whole family — so two pollers hitting 401 together
must produce one refresh, and the lock has to re-check whether the token it set out to replace is
still current after it acquires. **A session ends when the station itself refuses the refresh, and
on nothing else**: a 401 naming `invalid_request`, `invalid_token` or `invalid_grant` in
`WWW-Authenticate` (`ApiError.RefusesRefresh`), not a 4xx. Not a network failure, not a 5xx, and not a
4xx somebody else wrote: the station's rate limiter answers 429 and runs before the route, and a
tunnel, a WAF or a proxy can answer anything, without having looked at the token. All of those are
`Unavailable`. `docs/internals/authentication.md` § "What ends a session" has the rule for all four
clients.

**Roles come from `GET /auth/session` and are a HINT.** They decide what is drawn; the API decides
what is allowed. A 403 refreshes them rather than being reported as a failure. The web console gates
nothing at all and lets every 403 through to the user, which is a defensible choice for a page that
is only ever opened by the operator and the wrong one for an app that is also a listener.

## How it looks

**The shell is a web player's shape, in the station's colours** (2026-09-28). Everything but the
setup screen is `Views/ShellView`: a 38-unit title row (the wordmark and the drag region), then the
sidebar, the page and the Now playing panel as rounded `Border.panel` sheets with `DaGap` of window
between them, then the bar on the window itself. Dark's window is black and its panels one step up;
light keeps the same structure on a grey. It borrows the layout and nothing else: IBM Plex, deadair
green, and **covers stay square**, the rule under `DaCornerNone` in `Tokens.axaml`.

- **The row is docked, not a grid**, so a panel that is put away takes its gap with it. The Now
  playing panel is `ShellViewModel.ShowNowPlaying`, toggled from the bar and remembered in
  `DesktopSettings.NowPlayingPanel`, and a container query hides it below 1060 without touching what
  was chosen, so the page keeps enough room to be a page.
- **Now playing** (`NowPlayingPanel`) is the cover large, the record, and then "Next in queue" (the
  running order, with its reorder and drop) for an operator or "Recently played"
  (`HistoryViewModel.LoadRecentAsync`, refreshed as the title changes) for anybody else. It is one
  scroll for the whole panel, with the running order non-virtualised inside it: the cover is most of
  the panel's height, and a list scrolling under it had room for one row.
- **The page is washed in the on-air cover's colour.** `ListenerViewModel` decodes the cover a
  second time at 16 pixels wide where it decodes it for drawing, `Services/CoverSampler` copies the
  pixels out, and `CoverColours.Candidates` (Core) buckets them. `Controls/CoverWash` then asks
  `CoverColours.HeaderTint` for this appearance's tint and fades it to transparent down the top 320 of
  the page. `HeaderTint` walks the tint away from the page's type until that type is what reads on it,
  because lightness is not brightness and a yellow at a third lightness still wanted black text. The
  rules were ported from the Android app's `CoverAccent.kt` with its tests.
- **The desk is a page header**: the cover at up to 232 and the title at `DaFontSizeHero`, top-aligned
  on the wash. The running order it used to carry as a card is in the Now playing panel; what an
  operator does to the station's air is below the header (`The station's air, on the desk`).

**`Themes/Styles.axaml` is where a control's look lives, and `Themes/Tokens.axaml` is where a value
does.** Before them every size and weight was a literal in whichever view needed it, and the only
style in the tree was six lines inside `VoiceView` — which is why Library had the same "nothing says
which tab you are on" bug Voice had already fixed for itself. A class is the fix for a KIND of
control; a token is a value two of them share.

A style names a token rather than a hex, a font or a number a token already holds. The exceptions are
sizes that belong to one control and mean nothing elsewhere: a 40px transport circle, a 3px active
bar.

**A Thickness is not a double, and Avalonia will not widen one into the other.** `Border.card` set
its padding from a spacing token and threw on the first card that did not override the padding
itself — which was every card except the one that already existed. Padding tokens are `Thickness`.

**Type is IBM Plex Sans and IBM Plex Mono, and nothing else.** Mono is for figures — a timecode, a
bitrate, an eyebrow — because a column of proportional digits jitters as they change. The faces are
in `Assets/Fonts` with the naming facts that decide whether a weight is reachable written down beside
them: Skia reads TTF and OTF, so the woff2 the web console self-hosts could never have been used
here, and a family name after the `#` is the one INSIDE the file rather than the file's own.

**Assets are invisible to `avares://` without `<AvaloniaResource Include="Assets/**" />`.** Avalonia's
targets add the XAML and the application icon and nothing else, and a missing entry does not fail the
build: the font silently falls back to the system face.

**The app's icon is BUILT from `apps/web/public/logo-mark.png`, by `tools/macos/make-app-icon.py`.**
Same arrangement as `apps/android/tools/make-launcher-icon.py`: Pillow, run by hand on the rare day
the mark changes, and what it writes is committed — so `make-app-bundle.sh` needs no Python and CI
packages the app without one. It writes two things. `tools/macos/deadair.icns` is the bundle's icon,
copied into `Contents/Resources` and named by `CFBundleIconFile` WITHOUT its extension, which is that
key's own convention and shows the blank document icon rather than an error when it is wrong. And
`Assets/logo-mark.png` is the mark inside the app, which `Window.Icon` reads.

**The icns is a full-bleed SQUARE, and the circular badge is not what a Mac draws.** macOS 26 makes
every app icon one rounded square and supplies the mask itself; artwork that does not fill its canvas
is set on the system's own light grey plate. So the icon is the skull lifted off the mark onto a
field of the mark's green, edge to edge, at 72% of the canvas — wider than Apple's own proportions
because this is one heavy silhouette rather than a detailed drawing, and at 32px in a dock the extra
10% is the difference between a skull and a smudge. `Assets/logo-mark.png` keeps the disc, which is
the shape the mark was drawn as.

**The title row is the WORDMARK alone, and the mark was tried there and taken out.** The row runs
across the top of the window, above the panels (it was the sidebar's own top strip until the shell
became panels). The console's header carries both and this app is the same app, so the pairing looked
obviously right; on a 38px row beside the traffic lights it reads as clutter rather than as identity,
because the row already starts 80px in for the window's buttons. The icon says which app this is
before the window is even open. **The welcome is where the mark does go**: a first run has
nothing else on screen and a 420-unit column to spend, so it carries the mark at 96 units (half its
pixels, so it is crisp at 2x) over the same letter-spaced wordmark the strip has, and the frames
named `welcome` and `setup` in `tools/Shots` are how it is looked at.

**Setup is the Android app's two steps and its order.** A welcome (the mark, the name, Find your
station), then the address. `SetupStep` in Core says which of its steps opens: the welcome on a first run, the
address when a `deadair://` link has filled it or Change station was pressed, because a welcome in
front of either is a click for nothing. Back (and Escape) returns to the welcome only on a first
run; over an attached station the way out is Keep the station I have. **Check keeps nothing.** Once
the address answers, the button names the station (`Listen to …`) and only that saves it, so
somebody sees WHICH station they found before anything plays; typing again, or the screen being
opened again, forgets the verdict. The second, quieter button, I run this station: sign in, saves
the same way and moves to a third step, `SignIn`, which holds the app's only `LoginView`. **The
sidebar's Sign in opens that same step over the app** (`ShellViewModel.ShowSignIn`, `OpenSignIn`),
where it used to open a 320-unit flyout: one sign-in, drawn one way, full-window like the welcome.
From the wizard the station attaches UNDER the step (`AttachAsync(keepSetup: true)`, which never
re-shows a screen somebody has already left), and the form stays disabled until the attach is done,
because the session it signs in through is part of it. Signing in closes the screen; so do the back
arrow, Escape and the quiet button (Not now, just listen from the wizard, Not now from the sidebar),
leaving somebody listening as Android's back from its sign-in lands on Now playing; and a station the
Keychain already holds a session for skips the step, having nothing to ask. The form is never
detached, only hidden, so the password's reveal is turned off by `LoginView.Prepare` each time the
step shows rather than on attach as it was in the flyout; a second Sign in re-raises `Step` for that
reason, since the step did not change. Android's welcome fades
its words in around a mark the splash handed over; there is no splash here, so nothing animates,
and its privacy-policy link is a Play requirement this app does not have.
**Enter checks, and then listens**, because whichever of Check and Listen is showing is
`IsDefault` (and Find your station is, on the welcome). That is safe on a screen hidden most of the
time only because Avalonia 12's default button answers Enter when it is EFFECTIVELY visible and
enabled (`Button.RootDefaultKeyDown`); a check on its own `IsVisible`, as older versions had, would
have fired from every text box in the app, and would have had three defaults on this screen alone. A
single-line `TextBox` leaves Enter unhandled, which is how it reaches the window's root where the
default button listens.

**Two earlier versions of this icon were wrong in the same way, and neither was visible in the
file.** The first drew `logo.png` above 128px and the mark below, which is two icons wearing one
name and spends the sizes an icon is actually seen at on the one nobody looks at. The second inset
the disc to 858 of 1024, which was correct for the pre-26 grid and is now a smaller picture inside a
grey plate. **Both looked right in the .icns and wrong on screen**, so check an icon the only way
that answers the question: build the bundle and ask macOS what it draws for it.

```bash
swift -e 'import AppKit
let i = NSWorkspace.shared.icon(forFile: CommandLine.arguments[1])
let s = NSSize(width: 512, height: 512); let m = NSImage(size: s)
m.lockFocus(); i.draw(in: NSRect(origin: .zero, size: s)); m.unlockFocus()
try! NSBitmapImageRep(data: m.tiffRepresentation!)!.representation(using: .png, properties: [:])!
    .write(to: URL(fileURLWithPath: CommandLine.arguments[2]))' \
    apps/desktop/artifacts/deadair.app /tmp/icon.png
```

That renders what Finder and the Dock render, plate and mask and shadow included. `qlmanage -t` is
the obvious alternative and hangs in a sandboxed session.

**A rebuilt bundle at a path LaunchServices has already seen comes back as the blank DOCUMENT icon**,
which looks exactly like a missing `CFBundleIconFile` and is a stale registration. Re-register it and
the icon is there:

```bash
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister \
    -f apps/desktop/artifacts/deadair.app
```

The grid numbers are gone from the script and are worth keeping here anyway, for anything that has to
draw its own shape on a Mac: on a 1024 canvas the grid's square is 824 across and its circle 858,
larger, because a circle of the square's width reads smaller than it is.

`Window.Icon` does nothing on macOS — the bundle is where a Mac looks — and is set because it is one
line and the alternative on the platforms after this one is the toolkit's placeholder.

**The macOS menu bar said "Avalonia Application", and the fix is two separate levers.**
`Name="deadair"` on the `Application` in `App.axaml` is the app name for every platform-specific
purpose, and it is what renames the menu itself and the Hide item; nothing else reaches them, and
`CFBundleName` in the Info.plist does NOT — it was already correct while the menu still said
Avalonia. That leaves "About Avalonia", which Avalonia puts in the app menu when nothing else claims
it, and the second lever is a `NativeMenu.Menu` on the Application: an item there REPLACES the
built-in About rather than sitting beside it. The system's Services, Hide, Show All and Quit are
appended below whatever is there and are not ours to write.

The one item in it is Settings, on ⌘, because that is the only place macOS users look for it. A
`NativeMenu` has no visual parent to inherit a DataContext from, so `App.OnFrameworkInitializationCompleted`
sets the Application's to the shell for that binding and nothing else — every window still sets its
own. An unbound `Command` leaves a native item DISABLED rather than failing, so a menu item that is
greyed out is a binding that did not resolve.

**Settings and Controls are absent until a station is attached, and the two halves of that are
done differently because the native menu exporter only reliably does one thing.** Both follow the
shell's `HasStation`, which is NOT the inverse of `NeedsStation`: Change station and a `deadair://`
link show the setup screen over a station that is still attached and playing, and both menus are
still meaningful there. On a first run they are not — there is no Settings page to open under the
setup screen and nothing to listen to or skip. Settings is an `IsVisible` binding on the item in
the app menu, and that works: measured with the settings file set aside, the app menu had no
Settings item on the first boot and had it, enabled, once an address connected. The WINDOW's menus
cannot be done that way. `IsVisible` on the top-level Controls item hid it, and then the moment it
became visible the bar went from Apple, deadair, Window to Apple, deadair and stayed there through
a deactivate and reactivate; taking the item out of the menu's `Items` and putting it back did
exactly the same. Every change to an already-exported window menu goes through the exporter's
in-place `Update`, and after that update the window's menus are gone from the bar for good, while
the unchanged menu read Apple, deadair, Controls, Window before and after connecting. So the window
menu is a RESOURCE in `MainWindow.axaml` and `MainWindow.ShowMenusIfAttached` sets it on the window
once, along the first-export path, when the shell first reports a station, and never touches it
again (Skip's `IsVisible` still binds, and flips only after the menu is up, which is the one such
change the app already had). The native side stores a menu set on a window and puts it on the bar
at once if the window is key or when it next becomes key; measured both, the second only when the
test harness's own accessibility actions had deactivated the window. The price is that a first run
has no Window menu either, so ⌘M and ⌘W do nothing on the setup screen.

**There is a Controls menu and a Window menu, and still no Edit menu.** They are the WINDOW's menu
(a resource in `MainWindow.axaml`, set on the window by its code-behind as above), not the
Application's, whose menu is the app menu itself; macOS shows them while the window is active. Controls is Listen or Stop and the operator's Skip;
Window is Minimize (⌘M) and Close (⌘W), and Close HIDES, since closing is not quitting. Listen has no
key equivalent: AppKit offers every key press to the main menu first, so a bare Space there would
take the space bar from every text box. Space is handled in `MainWindow.OnKeyDown` behind the same
text-box and slider guard as the rail letters. Measured: the bar reads Apple, deadair, Controls,
Window; ⌘W leaves zero windows and the app running.

The Edit menu is still a known gap rather than an oversight. ⌘C/⌘V
work anyway, because Avalonia's own `PlatformHotkeyConfiguration` handles them inside its text
controls rather than through AppKit's menu key equivalents — which also means an Edit menu carrying
those gestures would TAKE them first, so adding one is a change that can break working paste and
needs testing rather than a quick win. Avalonia 12 has no menu-role API, so every item would be
hand-wired to `TextBox.Cut/Copy/Paste/SelectAll` against the focused element.

**Check the menu bar by asking macOS, not by reading the XAML.** The app has to be RUNNING and the
answers come out of the accessibility API, which needs Accessibility permission for the terminal:

```bash
osascript -e 'tell application "System Events" to tell process "deadair" \
    to get name of every menu item of menu 1 of menu bar item 2 of menu bar 1'
```

`menu bar item 1` is Apple's. Add `value of attribute "AXMenuItemCmdChar"` for an item's key
equivalent and `enabled of menu item` to prove a Command bound. This works against a plain
`dotnet run`, which is a far faster loop than rebuilding the bundle.

**A cover is decoded at the size it is drawn, not the size it arrived.** Row covers go through
`ArtworkLoader` at 128 pixels wide (rows are 36 units, 72 pixels at 2x) and the playing record's at
800 (the desk's cover tops out at 400 units). A hotlinked cover is commonly 1000 pixels square and
sometimes three times that, and the loader keeps 200, so full-size decoding could hold 800 MB of
pixels to draw thumbnails. The system's Now Playing display still gets the bytes as they arrived.
Not measured on a long session, and not looked at since the change, because this session cannot
capture the screen: worth a glance at the desk and History the next time the app is open.

**Icons are `StreamGeometry` in `Themes/Icons.axaml`, keyed by name.** Fluent's Regular 20 set, pasted
as path data rather than pulled in as a package, because this app draws about twenty icons and a
package would be a dependency, a licence and a renderer for that. Every one inherits `Foreground`, so
nothing here names a colour. A key is a string, so a typo is a blank square rather than an error —
`NavigationTests` reads the dictionary and asserts every entry names one that is really there.

**A text box is drawn as a Mac draws one, and the whole of it is in `Styles.axaml` under Inputs.**
Fluent's field is a Windows 11 field: on focus it paints a two-unit accent border with a thicker
bottom edge, and on hover it lightens, neither of which an `NSTextField` does. So the style sets a
hairline in `DaBorderStrong` on the panel surface, keeps hover identical, and shows focus as a
hairline in the accent plus a soft ring OUTSIDE the field — a `BoxShadow` with a three-unit spread
and no blur, from the per-appearance `DaFocusRing` token, because the accent differs between light
and dark. Two things cost a build each. Fluent applies its states to `/template/ Border#PART_BorderElement`,
so a setter on the TextBox itself is overridden the moment the box is focused and the states have
to be restated on that element. And a `Focus()` asked for in `AttachedToVisualTree` is refused with
nothing said, because the page is attached when it becomes the window's content and that is before
the window is shown; `tools/Shots` focuses on `Loaded` for the `setup-focused` frame, which is the
only way to look at a focus ring without a screen.

**Fluent's own accent is repointed through `FluentTheme.Palettes`.** Without it a stock control draws
Avalonia's blue beside this app's green. The volume thumb is the one that shows it, and it is NOT
reachable from a style: three selectors were tried against it with a garish test colour and none
matched, because Fluent gives the thumb a control theme carrying its own brush. Overriding
`SystemAccentColor` reaches some of Fluent and not that; the palettes reach all of it.

**A hover-revealed action moves `Opacity`, never `IsVisible`, in a column that is always there.**
Every row in this app is its own Grid, so a column that collapses when its content is hidden sizes to
that row alone and the page stops lining up. The same rule is why an `Auto` column cannot align down
a list.

**The window opens where it was left, if that is still on a screen.** The frame is saved half a
second after the window stops moving, and read when that save runs rather than when the event fires:
the first version read it in the event and saved (0, 505) for a window Avalonia was centring at
(1970, 184). It is restored only if its centre lands on a connected screen's working area, so a
laptop closed on an external display opens on its own. On macOS a window's position and a screen's
area are both in points (measured: the saved position matched System Events), so the size is scaled
by the window's `DesktopScaling`, which is 1 there, and never by a screen's render scaling. The
settings are read in `App` before the window is built, so it opens in place instead of jumping.
Measured on a 1x display only; a Retina Mac has not been tried.

## Studio

**The record on air across the whole window, to sit back from** (`Views/StudioView`). The cover
large, the title, the credit, who is presenting, the playhead or LIVE, and Listen/Stop, over the
cover's colours drifting slowly. A listener's view and nothing else: no Skip, no running order. It is
the bar's TV button, the Window menu's Studio, or F, and it is left by its close button, Escape or F.

- **It is a layer over the shell, not a window**, for the reason a dialog is one (`Dialogs, and where
  a refusal is said`). It covers all three rows, the bar included, and sits UNDER `DialogHost`, so a
  question asked while it is up is still seen. `ShellViewModel.IsStudio` is not remembered: opening
  the app straight into Studio would hide everything somebody opened it to do. A station going away
  (`NeedsStation`) takes Studio down, so the setup screen is never under it.
- **It is always dark**, whatever the appearance: a screen left on across a room, white type on the
  cover's colours dimmed. A `ThemeVariantScope` alone did NOT do that, measured in the light Shots
  frame. The app's brushes are declared once at the application over `DynamicResource` colours, and
  a brush's colour resolves where the BRUSH lives, so every one stayed light inside the scope. The
  brushes Studio draws with are declared again inside its scope, and the lamp and LIVE are two
  elements each rather than `ToneBrushConverter`, which reads the application's variant.
- **The backdrop is a few radial gradients, not a shader** (`Controls/StudioBackdrop`). The colours
  are `CoverColours.Backdrop`, which dims each and walks it darker until white reads on it, as
  `HeaderTint` walks; the motion is `StudioDrift`, closed paths with whole-number frequencies so the
  loop has no seam, both in Core with tests. It drifts once round in 90 seconds while playing and five
  times slower while stopped, eased between the two, and a new cover fades in over two seconds. It
  draws at 20 frames a second, which on a slow drift is the same picture as 60 for a third of the
  work, and its clock runs only while its OWN `IsVisible` is true: Avalonia tells a control when it is
  hidden and not when a parent is, so the view binds it on the backdrop itself.
  A backdrop sampled from the cover itself was tried on 2026-10-11 and lost (the Android app reached
  the same answer from a blurred copy): an SkSL shader over the cover shrunk to 64 pixels and blurred
  once, a breathing zoom, two feathered discs turning opposite ways, darkened by the same walk and
  dithered. Rendered full screen in Shots over twelve station covers, it showed no banding, but the
  cover's layout came through as blotches (a blue strip down one side, a pale moon in a corner, a face
  as a brown smear), the disc edges read as arcs, and pale or busy covers came out a muddy mid-grey
  that the secondary line and the playhead's times barely read on. The gradients were cleaner on every
  cover and lost only on the busiest, where the cover's version had more depth.
- **It holds still for Reduce Motion and stops drawing while it cannot be seen** (`Core/Ui/IScreenFacts`,
  `Player.Mac/MacScreenFacts`). Reduce Motion is read each time the backdrop starts, so a change in
  System Settings applies the next time Studio opens, and with it on there is no clock at all. While
  no part of the window is on screen (`NSWindow.occlusionState`; another app's Space in front, for
  one) a tick draws nothing and keeps its place. Both are two property reads through `objc_msgSend`
  rather than through the native shim, which is the player's. Measured on 2026-10-03 with a trace:
  switching to another app's Space read not seen, and coming back read seen. The backdrop reaches
  them through a static `Facts`, set in `App` beside `ArtworkLoader.Shared` and for the same reason;
  a headless render leaves it null and nothing changes.
- **It takes the screen, and gives back only what it took** (`Core/Ui/StudioScreen`, wired in
  `MainWindow`). Opening Studio puts the window full screen; leaving puts it back as it was, but only
  if Studio made it full screen. A window already full screen stays so, and somebody who leaves full
  screen by hand while Studio is up has the screen back: leaving Studio then touches nothing. All of
  that measured on 2026-10-03 against a `dotnet run`, reading `AXFullScreen` and the frame through
  System Events. The full-screen frame is never saved, because `TakeFrame` already refuses one.
- **⌘W from full-screen Studio used to leave the window on screen for good**, measured the same day.
  `HideWindow` takes Studio down, which starts macOS animating the window out of full screen, and the
  hide that followed landed mid-animation: Avalonia marked the window hidden, the animation put it
  back, and every later hide did nothing because Avalonia thought it already had. `WindowKeeper.Hide`
  now takes a full-screen window out first and waits a second after any exit from full screen before
  hiding. A fixed allowance, because `WindowState` reads Normal the moment it is set and nothing is
  raised when the animation ends; a Show while a hide is waiting cancels it. Checked against the
  window server's own list of on-screen windows, since System Events lists a hidden window too.
- **Stopping does not leave Studio.** A station on a spare screen should stay up saying Listen.
- **It can keep the display awake, and only it** (`Core/Settings/KeepAwakeRule`, `Views/StudioWake`,
  `Player.Mac/MacDisplayAwake`). Never by default, While charging or Always, the phones' setting. The
  display is held only while Studio is up, the window is seen (`IScreenFacts`) and this app is playing;
  a page of the desk is somewhere somebody is working, and they will touch it. The hold is a
  `PreventUserIdleDisplaySleep` assertion and the power source is `IOPSGetProvidingPowerSourceType`,
  both P/Invoke as `MacScreenFacts` is. Neither raises anything this app hears, so a Studio that is up
  decides again every five seconds; leaving Studio, stopping and quitting (the container disposes it)
  each let the display go. The IOKit half was checked on 2026-10-11 with `pmset -g assertions`, which
  listed the assertion by name while held and not after.
- **The close, play and lyrics buttons fade after three seconds of a still pointer**, and the pointer goes
  with them; they are not pressable while faded, so the first click after a rest wakes them rather
  than pressing a button nobody could see. A pointer resting on a button keeps them up.
- **The lyrics button swaps the cover for the words** (`Listener.Lyrics`, the same `LyricsViewModel`
  the Now playing panel draws). It sits beside play, in a column of its own so play stays centred,
  and is drawn only while Core's `Lyrics.State` is not Hidden. The words take the cover's height and
  640 units of width, so nothing under them moves, in `Controls/LyricColumn` at a size that follows
  the cover's container queries. The two trade places with a 0.3 second cross-fade on `Opacity`, not
  `IsVisible`, so the one leaving is still drawn while it goes; a 3D flip was judged not worth it in
  Avalonia. The choice lasts the session and is not saved, and it gives way to the cover by itself
  whenever there are no words (a break, an instrumental, the next airing before its answer), and
  comes back with them. It has no key, for the reason below.
- **Its keys are in `MainWindow.OnKeyDown`, never menu key equivalents**, for the reason Space is
  there: AppKit offers every keypress to the menu first, so a bare F on the Window menu's Studio would
  take F from every text box. While Studio is up the window keeps Space, F and Escape and lends no
  other key: a rail letter or ⌘K would move a page nobody can see. Studio takes the focus when it
  opens, because the window's keys stand down while a text box is focused, and a search box left
  focused under it would have taken Space as a typed character.

## Navigation

**The rail replaces rather than pushes.** A rail is not history, so pressing Desk after Library does
not leave Library on a stack.

**A detail page pushes.** A chart, an artist, a plugin: somewhere a page LEADS rather than somewhere
the rail goes, so it is a `Destination` record with parameters that is not in `Destinations.All`, and
`NavigationViewModel.Push` reaches it. Back (the shell's button, or Command-[) returns to the page it
was opened from as that page was left. Pressing the rail clears the stack, since that is starting
somewhere new, and the rail stays lit on the section the detail page belongs to. Signing out on one
goes to the desk, the same as signing out on its section.

**A detail page's view model is built per visit, by `DetailPages`.** The rail's pages are singletons
because there is one of each; there are many charts. The shell opens it on `Navigated` and the page
host draws it on the same event, AFTER the shell (delegates run in subscription order, and the shell
subscribes first). A host that drew on the `Current` property change, as it used to, runs before the
shell has opened anything and finds nothing to draw. Opening one also reads it: a detail page is
somewhere somebody went to look at a thing.

**A destination says whether it needs an account, and the rail hides what an account cannot reach.**
Desk and History need none, because listening is accountless and somebody who heard a record twenty
minutes ago should not have to sign in to learn its name. Signing out while on a gated page sends
them back to the desk rather than leaving them looking at an empty screen with no explanation.

**The player bar is on every page, and that is the shape of the app rather than a decoration.** It
used to be the bottom of the desk, so opening the Library took the transport, the playhead and the
lamp off the screen while the station kept playing. What is playing is not a page.

**The bar is three zones in proportion, 3 : 4 : 3**, a web player's: what is playing, the transport
centred, and the station's state and the sound on the right. It was once a fixed left column and an
`Auto` right one, and at the window's 820px minimum that left the middle nothing, so the play button
drew over the timecode; then a DockPanel. In proportion the middle always has 40%, and **both it and the
right end are containers that shed by query** rather than squeezing each other. The transport
(`Container.Name="Transport"`) drops its timecodes below 360 and its playhead below 220. The right end
(`"Ends"`) drops the listening word below 440 (the lamp stays, with the word as its tooltip), the
format pill below 320, and the volume slider below 240; its buttons (output, Now playing, the desk)
always stay. So at the default 1180 the word is already gone, which is deliberate: the lamp's colour says the same thing. The controls sit in a centred row
ABOVE the playhead. The play button is a small disc in the text colour (`Button.play`), and the accent
is kept for what is live. `ProgressBar` has `MinWidth="0"` because the theme's own minimum is wider
than the slot at 820, and a bar wider than its slot is centred over its neighbours.

**An operator gets Shuffle and Skip either side of the play button**, the Android app's row: the
desk's own `Order.ShuffleCommand` and `Transport.SkipCommand`, reached through the window, shown
together on `Transport.IsOperator` so play is never off centre, and enabled on `StreamUp`. The
`player-bar-operator` frame in `tools/Shots` is the bar at 820.

**`PageHost` builds each page once and sets its DataContext in code.** The seven pages used to be
stacked in a `Panel` with their visibility bound through the window, which laid all of them out on
every frame and made each one reach back up through `$parent[Window]` to find its own view model. The
pages are still built once and kept — they hold subscriptions and pollers, and rebuilding one per
visit would re-fetch a catalog somebody is walking back and forth through.

**Setting `DataContext` on a child re-scopes every binding on that element**, including `IsVisible`.
So a page whose visibility depends on the shell has to name the window's own DataContext explicitly:
`{Binding $parent[Window].((vm:ShellViewModel)DataContext).Navigation.IsDesk}`. Inheriting it looks
right, compiles, and fails at XAML load with a message naming the CHILD's type.

**A name that is both a property and a namespace resolves to the property.** `Navigation` and
`Notice` have both bitten this tree; the fix each time is a `using` alias rather than a rename, since
the property names are the ones the views read.

## Jump to (Command-K)

**Every page and tab behind one box, and the records, acts and characters once somebody types.**
The web console's jump-to, for its reason: the rail is four destinations, the right shape for
arriving and the wrong one for going somewhere specific. It is the operator's alone, like the pages
it reaches, and it is a dialog so it opens over wherever somebody is and closes there. The sidebar's
"Jump to…" says where it is as well as the shortcut.

**The places are a table in Core (`Ui/JumpTo`), held to the pages by a test.** A tab is named by
the member name of its page's own enum (`LibraryTab`, `VoiceTab`, `SettingsSectionId`…), and
`JumpToTests` checks both directions: every name is a real tab, and every tab is offered. The desktop's
tab labels live in XAML rather than in a list the palette could import, which is why the table exists;
Settings' sections ARE a list, and the palette reads it.

**The station is asked only for a settled query of two characters or more** (250 ms, six of each),
as the web does: a single letter matches most of a library, and the station rate-limits. Records and
acts come from the catalog's own search; characters are narrowed from the roster, which has no search
of its own. A record, act or character opens on its detail page OVER its rail page, so Back goes to
the Library or Voice rather than to wherever the palette was opened.

## Dialogs, and where a refusal is said

**A dialog is a layer over the shell, not a window.** `DialogsViewModel` holds at most one
`DialogViewModel`; `DialogHost` draws it over everything, the player bar included, with a scrim that
takes every click. A second macOS window can end up behind the first or on another Space; a layer is
always where the question was asked. A second question arriving answers the first "no" rather than
stacking.

**A dialog is a view model and a view named after it, and nothing else.** `FooDialogViewModel` in
ViewModels draws as `FooDialogView` in Views, found by `DialogLocator` by name, so adding one never
touches the host. The host draws the title, the problem line and the two buttons; the view draws
only the fields. Return presses the accept button (`IsDefault`), Escape the other (`IsCancel`), and the
window's letter shortcuts stand down while one is open.

**Accepting runs `AcceptAsync`, and a dialog that fails stays open.** Closing on a failed save would
be the dialog reporting success. While it runs, anything `OperatorActions` reports is written on the
dialog's own problem line rather than behind it.

**Anything that removes something or changes what airs asks first** through `IDialogs.ConfirmAsync`,
worded as what will happen rather than "are you sure", with the button as the verb.

**A refusal is said at the foot of the page, by the shell.** It used to be a line in the transport
card, which lives in the Now playing panel. That panel can be closed and hides itself below 1060,
so a refused write on the Library said nothing at all with the panel away. The line goes on
its own after eight seconds or when dismissed. `Notice.Describe` is the one wording of a notice.

**`OperatorActions.DoAsync` is `RunAsync` for a call that answers with nothing** (a delete, a hide, a
refresh), and says whether it worked. It is named apart rather than overloaded because a lambda
returning `Task<T>` converts to both, and which one the compiler picked would be a thing to look up.

## Looking at a page without a screen

**`tools/Shots` renders a page to a PNG.** Avalonia's headless platform with real Skia drawing, a
window, three dispatcher passes and a captured frame. It exists because everything about this app
except how it LOOKS can be checked by running it, and a sandboxed session has no Screen Recording
permission — so a layout was the one thing going unverified.

```bash
dotnet run --project apps/desktop/tools/Shots -- artifacts/shots dark
dotnet run --project apps/desktop/tools/Shots -- artifacts/shots light
```

A third argument renders only the frames whose names start with it (`shell-desk`, `studio`), since
drawing every frame takes minutes and looking at one page should not.

It asserts nothing and cannot fail meaningfully. A layout is judged by looking at it, which is the
thing an assertion cannot do; the value is entirely in the picture.

**It renders the SHELL, not pages.** Nearly every frame is the whole window — sidebar, page, bar —
because what goes wrong in this app goes wrong BETWEEN three controls rather than inside one, and a
page rendered on its own can show neither a bar overflowing its column nor a hero clipping beside the
operator card. Both of those were found this way and neither was visible in the code. There is a
frame at 820x520 for the same reason: the minimum window is where a layout runs out of room. The
shell a frame draws is the app's own `ShellView`, the control the window holds, rather than a copy
of its layout: a Window cannot be another window's content, so the tool used to rebuild the sidebar,
page and bar by hand, and that copy would have missed the title row and the panels the first time
the layout moved.

**An appearance is named rather than inherited.** `ThemeVariant.Default` follows the host, and
headless has no host, so a shot that did not say which appearance it wanted rendered light — and the
dark half of the app would go unlooked-at.

**Three dispatcher passes, not two.** The first measures and arranges and the second finishes it; the
third is for the desk, whose cover is sized in code from the room the page turned out to have. That
answer only exists after a pass has run, and setting it asks for another. On screen the same settling
happens across frames and is invisible.

**The window has to carry the theme's own background**, and for a shell frame the shell as well: the
desk's operator column names the WINDOW's DataContext deliberately, so a frame without one had every
binding through it fail — and a failed `IsVisible` binding defaults to TRUE, which drew Skip, Stop
and Start at once on a page with no operator.

**Do not attach the listener.** Attaching subscribes it to `/nowplaying`, and a poller against the
fake client's refusals marks the reading stale, so every desk frame carried "Not answering" including
the one meant to show a station that answers. The desk's frames are posed outright instead.

**The data matters as much as the layout.** Rows of one-word values look fine and prove nothing. The
fixtures use a long persona style, a wrapped talk break, a module name that runs past its column and
a title that has to trim, because that is where a layout actually goes wrong. They live in one place
and are reached through the shell, so a page cannot be looked at with different data from the shell
it is drawn in.

### What it found the first time it was pointed at a page

**In a list, an `Auto` column cannot line up down the page.** Every row is its own Grid, so `Auto`
sizes to that row alone — and a column whose content is sometimes hidden collapses to nothing on
those rows. The persona names started at two different x positions depending on whether that persona
was on air; the running order's durations marched about depending on whether a row's move buttons
were drawn; a production's metadata sat a foot from its title. **Fixed widths for any column that
must align, and a reserved width for any column holding something conditional.** `*` is safe, since
it resolves against the same available width on every row.

**Nothing said which tab you were on.** Four identical buttons, and the page beneath them was the
only clue. `Classes.active` bound to the same boolean the page switches on.

## The library and the voice

**One view model and one view per tab, owned by `LibraryViewModel`.** The page was one view model
holding six lists; it is now `RecordsViewModel`, `ActsViewModel` and so on (`LibraryTabViewModel`,
and `PagedTabViewModel` for the three the station pages), each drawn by its own `*Tab` view. The owner
is still the only one the shell and the container know about: it attaches, resets and opens them, so
a tab's constructor parameters never reach `ShellViewModel`. A tab view sits inside a `Panel` that
carries its `IsVisible`, for the DataContext re-scoping rule under Navigation.

**Each tab reads once, when it is first opened, and "read" is a flag.** None of a catalog, a playlist
list or a chart list changes while somebody is looking at it, and the station rate-limits at a
hundred requests per five seconds, so these are reads on demand rather than polls. It used to be "the
list is empty", which re-read a station that genuinely HAS nothing on every visit and never retried
one whose read failed; the flag is set only by a read that answered. Records, Acts and Releases page,
search and sort (a choice and a direction button, since a list here has no heading row to click); a
new search, sort or filter starts at the first page.

**A rating is three answers, and the middle is never lit** (`RatingViewModel`, drawn by
`RatingStrip`). Withdrawing an opinion is its own button rather than a second press on the lit side,
and an unrated row shows nothing pressed, because hundreds of rows each showing "no opinion" read as
hundreds of decisions. The answer changes when the STATION answers, never on the press, so a refused
write leaves what the station holds. Records and acts are rated from the list: most opinions are
formed while browsing.

**The state filter counts two complements.** The station sends what is cached and measured; the
chips worth offering are "not fetched" and "unmeasured", so those two are `total -` the sent figure
(`Core/Catalog/TrackStates`). A chip with nothing behind it is drawn disabled rather than hidden. An
empty list says which of three things it is, asking about the SEARCH first, because the counts honour
the search and a term nothing matches answers a total of zero over a full library. The console's
"On this machine" is "Held" here: this machine is the operator's Mac.

**A record's repairs are a menu, and each one asks.** Five (`Core/Catalog/TrackRepair`): throw away
the local copies, forget the measurement, forget the providers, retry, and offer refused copies
again, which is the one that OVERRIDES a provider's answer and says so. `TrackRepairer` asks, calls,
and keeps the station's own sentence ("Dropped 2 copies") as the tab's notice, because that is the
interesting half. The two fault states (benched, failing) also get a page-wide button over exactly
the rows on screen, run one record at a time (a hundred fetches at one provider at once is the storm
the backoff exists to prevent), and its outcome outlives the rows it emptied.

**An act, a release and a record each have a page, pushed from a name** (`ArtistDetail`,
`AlbumDetail`, `TrackDetail`; a name that leads somewhere is `Button.link`). Each is three reads, the
thing, its list and what the providers said, so a provider answering late never keeps the page
blank, and a thing that could not be read says so once rather than once per read. `DetailPages` builds
them from a `CatalogPageContext` whose navigation and dialogs it takes off `LibraryViewModel`, so its
own constructor did not grow. The record's page leads with its copies, because a record with none can
never play and that is usually why the page was opened; a copy's state is asked in the console's order
(`TrackFacts.Status`), benched before anything else, because a benched copy can still carry bytes and
an error. The enrichment card is one reading for all three kinds (`EnrichmentReading`), with the
sources at its foot: everything above them is somebody else's claim, and a source that could not be
asked is a different state from one that had nothing. A time is formatted as a date and a time
separately, because "t" inside a custom format is the AM or PM letter and printed "29 Sep 2026, A".

**Putting a playlist or a chart on air REPLACES the running order**, and what is on air finishes
first. It is the most consequential thing on either page, which is why the notice says what happened
rather than only that it worked. A chart answers with the status BEFORE its changeover and does the
work as a job, so the notice for one says it takes a moment. The playlist pages (a station playlist's,
a source playlist's tracks) put it on air through `PlaylistsViewModel` itself, so the three places it
is offered ask and answer the same way. The web console's "mix in similar" and "with calls" variants
are not here yet.

**Playlists are the station's own first, then the sources', split three ways** (`PlaylistRules`):
the ones somebody put in a source are shown, and the ones the source made itself and the ones an
operator hid are folded away, because on a source like YouTube Music the mixes bury the chosen ones.
Hiding deletes nothing. One permission, `read`, gates a source playlist's tracks, Put on air and
refresh together, and an absent permission list means readable. Put on air on a station playlist is
offered only while it holds something, and Look up missing records only while something is missing,
because the station refuses each otherwise. A source that could not be listed is named with why.

**An import is previewed before it is written** (`PlaylistImportDialogViewModel`): a file, a pasted
list or a link is read and the dialog says which records the library holds and which it will look up,
and only then offers "Import N records". The preview marks the dialog busy so a refusal lands on the
dialog rather than behind it. A `.json` file is a station's own export and goes as the structured file;
anything else goes as text with its name, and a JSON file that does not parse is said here rather than
sent to be refused. Saving a source's playlist as the station's own is the same dialog, opened already
reading that playlist. An import, a rename or a delete re-reads the tab behind the page (`Reread`),
because going back to the Library does not re-open a tab. Export writes the station's file through
`IFilePicker.SaveAsync`, named from its `Content-Disposition`.

**A chart is named with its country and genre, and its page offers Put on air only once the edition
has records.** Two plugins can each offer a "Top 40", and an empty edition (one not published yet
today) is an ordinary answer, not an error, that must not replace the running order with nothing.
Each place's Find goes to the records tab searched for its title (`LibraryViewModel.FindRecords`): a
search, not a claim that the station holds it, because a chart carries no catalog id. The contract
takes an edition date; the web console offers none, so neither does this.

**News lists the feeds beside the stories, and choosing a feed READS that feed** rather than filtering
the last answer, since a quiet feed can have nothing among every feed's newest stories. A category is
what the operator filed a feed under, so it filters what is already here, and its choice is drawn
only when there is more than one. Stories are read headlines-only, as the console does: the story
behind each is fetched from the publisher's page, which is the slowest thing that route does.

**Subscribing to a podcast writes the podcast plugin's configuration, and it must not lose a row.**
It is the web console's write (`PodcastRules.With`): the plugin's first list field with a URL column is
its feed list, the show is added as a row, the list is saved as the JSON array in a string a list
field stores, and the feeds are read again. Every row already there is carried over as the JSON it
was, so a row's `$id` and any column this app does not know survive. Two things this does that the
console does not, both because the alternative deletes subscriptions: a list stored as a real array
is read rather than taken as empty, and a list that does not parse refuses the write with a sentence
rather than being replaced by one row. An episode's state is asked in order (aired, held, asked for in
the last twenty minutes, failed, not fetched), so one asked for again after a failure reads as
fetching; Fetch now is offered only for the last two. The directory search is `platform.manage`,
because the words go to somebody else's directory, so its 403 is worded rather than treated as the
operator having gone.

**Readings (the console's narrations) follow the same shape as podcasts**, one series choice over the
pieces, with its own order of states (`NarrationRules.State`): read, then withdrawn, then spoken, then
being spoken (or asked for within the hour, since speaking a chapter is slow), then failed. A
withdrawn piece is never offered Read it now even if it was spoken, because its source no longer
lists it and the station will not air it. A failure is shown in full, since it is the only place an
operator learns the station has no mixer or could not open the source. A chapter's place is counted
from one where the station counts from zero. Eight tabs fit one row at the default window only with
the strip's padding tightened in `LibraryView`, which is why it is.

**The voice page is the console's tabs now, not four readings**, and its rules are in "The voice"
below. The two paragraphs that follow are about two of its tabs and stay here because they were
written with this section.

**A script row is one ATTEMPT rather than one segment**, which is the whole point of that endpoint: a
model that declined and the floor that covered for it are two facts, and collapsing them into one row
would hide the more interesting of the two.

**A production is cancellable in the states that are still being made, listed positively.** Naming the
states that CAN be cancelled rather than the ones that cannot means a stage added upstream is not
silently cancellable by omission.

## The voice

**The console's tabs, in its order, one view model and one view each.** `VoiceViewModel` owns the
tabs (`CharactersViewModel` and the rest, each a `VoiceTabViewModel`), attaches them with the station
and reads the one showing, on every visit: what the station says moves while nobody is looking, so
this page is read on arrival rather than kept. A tab is drawn by its own `Views/Voice*Tab.axaml`
inside a wrapper `Panel` that carries the visibility, because the tab's own `DataContext` would
re-scope an `IsVisible` on it. The strip is a `WrapPanel`: at the window's minimum a row of tabs
that ran off the page would hide the one somebody came for. A tab's good news is its own `Notice`;
a refusal is still said at the foot of the page by `OperatorActions`.

**A character is edited on a page, not in a dialog** (`Destination.PersonaDetail`,
`PersonaDetailViewModel`). A sheet is nineteen fields read whole, and a dialog made it a tall column
in the middle of a dimmed window; the fields scroll and Save does not, so the way out is never
fourteen boxes away. A new one carries whether it is a caller, because what a character is FOR is
fixed for the life of the page. An existing one keeps every kind the station sent (`Kinds`) and sends
them all back on save: the page does not change what a character does, which is the console's
editor's job, and a save carrying one kind would make a host who also drops by a host alone. Back from it reads the roster again, which is how a save reaches
its card. It does not ask before throwing away unsaved edits, as the console's drawer does: the
shell's Back cannot be stopped from a page, and a question on Cancel alone would be a promise Back
breaks.

**Every list on the sheet is one entry per line, and `Core/Voicing/PersonaSheet` is where that
becomes the arrays the station takes.** An empty field is left OUT rather than sent as "", which is
what makes clearing the on-air name mean "use the station's". The middle rung of each dial
(`ordinary`, `occasionally`, `proposes`) is absent too. A dial is held as the station's own word and
converted through `Wire`, because the SDK makes a separate enum for the same words on a sheet and on
a generated draft. The key follows the name only on a NEW character and only until somebody types
their own: the key is what the script history stamps, and moving it under a rename detaches a
character from everything it has said.

**What a character has accumulated is a section of its page, not a panel under its card.** The
console opens the notebook, the stories and the memory inline on the roster, one at a time because
each is a read per character; here each is a section of `PersonaDetailViewModel` (its own view model
and view) and is read when it is shown, so a roster costs one request however long it is. The
roster's Rehearse opens the page on its rehearsal, already asked for: a rehearsal reads the SAVED
row, so it belongs beside the sheet it speaks, and the page says to save first to hear an edit.
Proposals are listed above what is in use and offer Reject, never Delete: a deleted proposal is
written again by the next pass over the same scripts.
**A note the station rested is listed under Resting, between in use and turned down.** The decay pass
(`personas.noteDecay`) sets `restedAt` and leaves the state `active`, so sorting by state alone listed a
note the station had stopped carrying as in use. `Core/Voicing/NotebookSections` reads the two
together, and the one way back is Use again, which sets it `active` (as Accept does) and clears the
rest; editing it does the same on the station's side. A rested note offers no Delete, as on the console.

**A rollback is chosen from the timeline and previewed before it can be pressed.** Pointing at a row
sends that row's own moment back, so nothing is retyped or rounded, and the dialog opens only with
the station's count of what would go (`PersonaMemoryText.Summary`), including the two costs nobody
expects. Re-learning starts off: it is the testing answer, not the undoing one.

**The presenter name, the story wait and note decay are drawn above the roster through the shared
form**, filtered from `GET /settings` to their three keys and saved with only what changed. What stays
on screen is who they reach, named, because every host with a name of its own overrides the first.
Note decay sits here, as the console puts it under its settings for presenters, because it is about
every character and the notes it rests are on each character's page.

**Auditions is the one tab that polls, and only while a run can still change.** A run fills in over
minutes, each break waiting for the model behind the station's own work, so the tab asks again every
five seconds while any run is queued or running (`AuditionText.Unsettled`) and stops when none is,
when the tab changes and when the page is left. The poll is a generation number rather than a
cancellation source, so there is nothing to dispose: leaving moves the number on, and a wait already
under way wakes to find itself stale. A run's breaks are read only when it is opened, since the list
carries none by design. Only hosts are offered, because a caller can never be put on air.

**Every sound on this page is a preview through `PreviewsViewModel`**: a voice's sample, the plugin's
default voice, typed words spoken in any voice, a rehearsed or auditioned break. None of it has a
segment row, so none of it can air. A voice's row says who speaks in it (a station voice id is a
persona key), and the mapping itself is left to the speech plugin's settings, which is the only
thing that knows its engine's words.

**A recording is chosen first and described second.** Upload opens the system's panel through
`IFilePicker`, offering only the formats the station takes (`AudioFiles.Patterns`), and then a dialog
asks the kind and the label, the label read off the file's name. It goes up as multipart through
`SdkPart` with the content type its extension says, because the station refuses by type. Only a
recording the station was GIVEN (`source` of `library`) offers Delete: anything it wrote and spoke
itself is named by the running order and its history, and is had again by rendering, so there is
nothing to take back. There is no re-render of a failed segment, because there is no route for one.

**A pronunciation turned down is kept, and Delete is only for one in use.** Proposals arrive from
articles the station already holds and none is said until accepted; turning one down is a state,
because a deleted proposal is proposed again by the same article forever. What is said this way is
added and edited in a dialog, and deleting one asks, since the station starts saying the name however
the engine does.

**A sound's name goes up in the token's shape, whatever was typed.** `[sfx:name]` is the only
spelling the station's parser finds, so the upload dialog shows the token the name will make and
sends `PadText.Shape` of it: a sound uploaded as "Air Horn" would be one no script could reach. Set
membership is a checkbox per set under each sound, sent the moment it is ticked and put back if the
station refuses. Taking a sound out of use is Turn down, never Delete, for a file somebody dropped
into the library on disk: the scan re-reads the library, and a deleted row would be back on the next
pass. Delete is offered only for a file this station wrote from an upload or a fetch. Renaming a set
says who it unpoints first, because a persona names a set by its name.

**Phrasings is a settings group drawn here and nowhere else.** The station's `phrasings` group
belongs to no section of Settings, so this tab filters `GET /settings` to it and draws it with the
shared form, saving only what changed. A talk break's phrasings are not in it: they are on each
character's sheet.

**A subject's save replaces its configuration, and the form reports only what changed.** So
`TopicConfig.Merge` sends the stored configuration with the changes laid over it; sending the
submission alone would wipe every field nobody touched. A stored list is drawn one entry per line
when its placeholder is written that way and comma-separated otherwise, the console's rule, and a
subject's fields are whatever its kind declares, through the same form as everything else. Deleting
one says how many clock bands name it.

**What it said is narrowed from where somebody was looking.** A character's card and a segment's row
each raise `SaidRequested`, and the owner narrows the Scripts tab (by persona KEY, which the history
stamps and which outlives the sheet, or by segment id) and shows it. The tab says what it is narrowed
to and offers the way back rather than only a clear button. A rating is offered only on an attempt
that has words, and the detail under a row is built only when it is opened, since a kept prompt runs
to thousands of words.

**The phrasing and marker checks are advisory and never block a save.** `PersonaReadout` holds a
copy of the station's placeholder vocabulary, and a desk that refused a save over its own copy would
stop working the day the station learns a new one.

**An import is read here, previewed there, and only then written.** The file is parsed before
anything is sent, so the wrong download gets a sentence rather than a refusal from a schema that
never ran; the plan the dialog shows is the station's own decision (the import runs the same
function), and it is the document read at choosing time that is sent, not the file again. An export
takes the station's file name from `Content-Disposition` but only its last segment, so a header
cannot choose where the file goes.

## Settings

**The station's half is drawn from what it declares**, so a setting added there appears here with no
code: key, label, type, bounds and help all come off `GET /settings`. Nothing in this app knows what
any particular setting means.

**The page is a list of sections, the web console's `SETTINGS_SECTIONS`, and that list is the only
one** (`Core/Configuration/SettingsSections`). This app's own card is first and is the only section
listed with no account; the station's sections (one per declared group, Languages among them, then
Artwork, Storage, Providers, Waiting on you and Plugins) are listed only while the account is the operator's, and losing the role
on one of them goes back to this app's card rather than leaving a page whose every call is refused. A
group the list does not name is drawn nowhere here, deliberately: `schedule`, `personas` and
`phrasings` belong to the pages that make sense of them, and `providers` is the Providers section's
choice between plugins rather than text fields holding plugin ids. A test says none of the four is
listed, because naming one would draw its settings twice.

**Every section saves on its own, and an edit left in one survives a visit to another.** Each group is
its own `ConfigFormViewModel` in a `SettingsGroupViewModel` that lives as long as the page, with a
Save naming the group. The settings are read ONCE, when the page is first opened by an operator,
because a re-read rebuilds the forms and throws away what was typed; a save answers with everything,
and every other group takes that answer unless it holds an edit. The list marks a section with an
unsaved edit. The standalone sections (Artwork, Storage, Providers, grants) are cheap reads and are
read each time they are shown, Providers only while no order is half moved.

**The list needs 200 units and the page does not always have them.** At the app's own 1180 with Now
playing open the page is 552 wide, and a list beside a form left the form 354: a storage table with
no room for the store's name, an artwork row wrapping its kind a letter at a time. So below 760 (a
container query on the page) the list becomes one box above the section. `shell-settings-list` in
`tools/Shots` is the list; every other settings frame is the box.

**Languages are the WEB CONSOLE's, and the section says so.** This app has no localization (its words
are English, in its view models; see Conventions), so installing a pack changes nothing on this
screen, and a page that did not say that would read as a failed install. A pack is JSON, sent as a
body rather than a file part, and read first by `LanguagePacks.Read` with the console's header
checks in the console's order and words, so one file is refused for one stated reason in both. The
console's string-by-string comparison with English is NOT done here: it needs the console's English
catalog, and a copy in this app would be out of date within a release.

**Providers are saved through SETTINGS**, under the key the station names for each job, as the
console does: a pick is the plugin id as text (empty for Automatic) and is saved the moment it is
chosen; an order is TEXT holding a JSON array of `{ source }` rows, moved with buttons and saved with
its own button; going back to the default clears the row with JSON null. A plugin that is named and
cannot answer stays among the choices, marked, or the box would read as Automatic while nothing is
doing the job.

**One form draws every declared field in the app**: `ConfigFormViewModel` over `FormField`, drawn by
`FormFieldView`, for the station's settings, a station plugin's configuration and every settings
subset a page shows. The station's settings and a plugin's config are two SDK records of one shape
(`StationSettingDescriptor`, `ConfigFieldDescriptor`) and both become a `FormField`. Its rules are
the web console's `config.fields.form.tsx` (its pure half now `config.fields.values.ts`), ported rather than reinvented, and the pure half is in
Core (`Forms/FormValues`, `Forms/FormRows`) with the tests:
- A multiselect is a JSON array in a string; a `tags` field is a comma-separated line. They are not
  the same encoding, and changing either would be changing the setting.
- A `list` is a JSON array of row objects in a string. A list holding a credential numbers its rows
  (`$id`) HERE, before the first save: the web console once left that to the station, the id never
  reached a form that is not rebuilt after saving, and the next save deleted the key just typed.
- A secret, a secret cell, and a number that had a value are three-way: typed sets it, absent keeps
  it, JSON `null` clears it. Never `""`.
- A field hidden by `dependsOn` is neither drawn nor sent. A target not in this form counts as
  answered. A list column's `dependsOn` also stops the CELL being sent.
- Suggestions are the VALUES, never their labels: the web console once stored a voice's display name
  in a field the engine answered 404 for.
- `FormEncoding.Strings` for the station's settings (every layer holds text) and `Typed` for a plugin's
  config, which the station stores exactly as sent and the plugin reads as a boolean or a number.
- `optionsFrom` sources are resolved by `DeclaredOptions`, one read per source named.

**A hidden control still binds.** The number template carries a slider for the fields that ask for
one, and a hidden slider still coerced its value into its default 0–100 range and wrote it back: a
linger of 300000 read as 100. The field takes a value from the slider only when it IS a slider.

`SettingFieldViewModel` is now only THIS app's plugins' smaller `FieldSpec` form, which has no
secrets, lists or choices.

**A setting is a STRING, and the client has to honour that.** Every layer of the station's
configuration holds text, so a switch travels as the word `true` and a number as its digits. Sending
a JSON boolean would be sending a shape the station does not store. The reading side matters just as
much: `true`, `1`, `yes` and `on` are all on, and anything unparseable takes the DECLARED DEFAULT
rather than falling to off, because a value nobody can read is a value nobody set. That default is a
small union rather than a string, so it is matched rather than stringified — `ToString` on it gives
`OfBoolean { Value = True }`, which parses as nothing.

**A secret is never prefilled**, because the station reports it as a configured-boolean and never as
a value. An empty box means leave it alone; sending an empty string would clear it.

**Only what changed is sent.** The endpoint takes a partial write, and sending everything back would
overwrite a value somebody else edited while the page was open.

**Appearance is this install's own** and never leaves it, which is why Settings is reachable with no
account: somebody who only listens should still be able to say whether they are looking at a light
app or a dark one. It is applied before the window is drawn, so it does not open in the wrong one and
repaint, and it is kept the moment it changes rather than on Save — Save is the STATION's button, and
an appearance you have to press it to see is one you cannot judge. The same is true of the format.

**There are no consoles here, and that is a decision rather than an omission.** This app carried the
web console's Carbon, Studio White and Neon, ported hex for hex, until it was noticed that they were
the wrong thing to port: a console is a page an operator opens and dresses to taste, and this app is
also a LISTENER. Somebody who has told macOS they want light has already answered the only appearance
question worth asking them. So the choice is System, Light or Dark, `ThemeVariant.Default` does the
following, and the three consoles remain the web console's own. Dark keeps Carbon's surfaces
unchanged; light is a neutral near-white carrying Studio White's status hues, which were the ones
measured against a light ground.

**Nothing migrates the old `theme` key.** The three had no light-or-dark answer between them, and an
absent key already means the system's choice, which is what somebody who never went looking for the
setting wants. A test says so.

## The station's plugins, which are not this app's

**Two things share the word and must never share a list.** This app's own plugins (`Plugins` above:
somewhere else to play the station, loaded into this process) are Extensions, on this app's card, and
reachable with no account. The STATION's plugins run in the station, need the operator, and are the
Settings section called Plugins, whose view model is `SettingsViewModel.StationPlugins` for exactly
this reason: `Plugins` was already taken by the first kind, and a property that could mean either is
how the two end up in one list.

**The section is the console's Plugins page: the list by role, the switch, Rescan and Import.**
Roles and capability words are `Core/Configuration/PluginRoles`, the console's `plugin.roles.ts`: a
plugin is listed once, under the first role any of its capabilities names, and a plugin none of
whose capabilities any role names is listed under Other rather than dropped. The first enable of a
plugin asks first (`StationPluginSwitch`), because a plugin is trusted code running with the station's
privileges and that enable is the one that extends the trust; later enables do not ask again. A
switch the station refused, or whose question was declined, is put back rather than left lying.

**A plugin's own page is a detail page** (`Destination.PluginDetail`, `StationPluginViewModel`),
built by `SettingsViewModel.OpenPlugin` so it gets the section's calls, and `DetailPages` now
disposes the page it is leaving. Its form is `ConfigFormViewModel` with `FormEncoding.Typed`, offered
the plugin's own suggestions and the sources its fields name. A reading taken while waiting redraws
the header only: rebuilding the form would throw away what somebody was typing while they waited.
Signing out while on one goes back to Settings, because the rail's entry for Settings needs no
account and would otherwise leave the page up.

**Connecting a plugin to its provider is done in the person's browser, and nothing comes back to this
app.** The provider returns the browser to the CONSOLE's callback page on the station
(`PluginLinks.OAuthCallback`, the same address the console shows, so a plugin registered from either
works from both), and that page finishes the exchange. So Connect opens the provider's page through
`ISystemShell` and then asks the plugin every three seconds whether it is connected: until it says
so, for at most five minutes, until Stop, or until the page is left. That is the only poll on these
pages and it asks through the SDK directly rather than through `OperatorActions`, since a station that
missed one of them is not worth a notice every three seconds. A reconnect is not waited for, because
the plugin says connected before and after and there is nothing to see change. NOT measured against a
real provider.

**The track fetcher's authorization is a second credential after that one**, drawn below it: start
opens the approval page, the browser lands on an address only the station can reach (an error page,
expected), and the address is pasted back to finish. Read only while the plugin is on.

**`ISystemShell` is the one way a view model opens a link or copies text**, for the reason
`IFilePicker` exists. It opens http and https only: an authorization link comes from the station,
and `open` would as happily run a `file://` or another app's scheme.

## The check-up

**Tabs, as the web console has them, and a view model per tab.** Machinery, History, Cost, Logs and
What's new, each a view model (`MachineryViewModel`, `ActivityFeedViewModel`, `CostViewModel`,
`LogsViewModel`, `ReleasesViewModel`) owned by `CheckupViewModel`, which owns only which tab is
open. The open tab is read on every visit and when
it is pressed, never on a timer. `LoadCommand` allows concurrent runs, because a tab pressed while
the visit's first read is still out is a read of a DIFFERENT tab, and a command that refused it
left that tab empty.

**Machinery is five readings, not one.** The check-up endpoint carries only the two signals nothing
else exposes (the loops and the catalog backlog), because everything else a health page shows is
already on a reading of its own. So the tab reads playout, the attention list, the check-up, the disk
and the releases separately, one after another, rather than asking the station to compose a verdict
it has no business composing. **Each section fails on its own**: one that has never been read says
so in its own box and the rest still answer, and one read before keeps its last reading. That is
also what lets `tools/Shots` pose a tab and have the refusing client leave the pose alone. The
release line under the build reads quietly (no notice on failure), since the plain link it falls
back to is true either way.

**History is a page at a time, and more only when asked.** First page on opening, "Load more"
through the feed's keyset cursor (`nextBefore`), and no polling: the web console refetches its feed,
the desktop does not, because nobody reads a feed moving under them and the station rate-limits. A
filter starts again from the top, since a cursor is a place in one filtered list, and a generation
counter drops a page that lands after the filter changed. A line's time carries its day once it is
not today (`CheckupWords.Moment`), because "load more" reaches yesterday within a page or two.

**What's new draws release notes as plain text.** They are changelog Markdown and the app has no
renderer; `ReleaseCheck.PlainNotes` takes the marks off and keeps every word. Check now is
`platform.manage` where the read is `platform.view`, so its 403 is caught by `ManageOnly` and said
beside the button, rather than reported as "no longer an operator" and refreshing the roles: an
account that can read releases but not ask for them is still an operator. `ManageOnly` is for any
manage-only call on a page an operator can open.

**Cost and Logs are manage-only through and through**, so both read through `ManageOnly` and say a
refusal as a sentence on the tab. Neither polls: a decision's spans were written when the work
happened and cannot change, and a log is refreshed when somebody presses Refresh.

**A decision opens in place, under its row, rather than on a detail page.** What somebody wants from
one is its calls read against the decisions around it, and a page of its own would take those away.
One is open at a time (the list's selection, with toggle), and its calls are read the first time it
opens. The rows are a forest (`TraceWords.Forest`): a caused decision sits indented under its cause,
and one whose cause rotated out of the kept window is a root rather than dropped. Durations keep
their magnitude across four orders (`3ms`, `19.2s`, `2m 6s`), nought is a dash because it is a
decision recorded before its own span rather than one that took no time, and a span's detail is
drawn as recorded with whole numbers grouped, since a token count is what is usually there.

**A log source that is absent is still offered**, and says what would fill it: hiding it would answer
"where is the audio chain's log?" by pretending nobody asked. Only a source whose lines carry a
level is offered a level filter, and none is sent for the others. Download goes through
`IFilePicker.SaveAsync` under the name the station's `Content-Disposition` gives, cut to its last
part so a header can never choose a directory on this machine.

**Ages round half away from zero**, as the web console's `Math.round` does. .NET's default is to the
even neighbour, which put 150 seconds at "2m ago" here and "3m ago" there.

**A loop reports two timestamps and no verdict**, and the client must not invent one: a five-second
reconcile and a nightly sweep are both healthy, and no single threshold describes both.

**The feed and the attention list use different words for the same idea** — `info`/`warn`/`fault`
against `notice`/`warning`/`failure` — so the mapping to a severity is written out rather than
assumed to line up by name.

**A missing revision is not a failed read.** It means nothing stamped the build, which a development
tree and a hand-built image both are.

## The programme

**The page is the web console's four tabs, one view model per tab**: Today, Timetable, Sustaining
and Requests. `ProgrammeViewModel` owns the tab and builds each tab's view model (`TodayViewModel`,
`TimetableViewModel`, `SustainingViewModel`, `RequestsViewModel`) itself from what it was given, so a
tab is added without touching the shell or the container. A tab is read when it is opened and after
a write, never on a timer.

**A slot's times are minutes from midnight and its days are a list**, because a slot recurs. Two
things follow that are easy to draw wrong. An end of midnight is the FAR end of the day, and
formatting it as `00:00` produces a slot that appears to end before it starts: the contract's range
stops at 1439, so the station stores it as 0 (older rows may hold 1440), and both draw and edit as
`24:00`, which the editor sends back as 0. And the slot the station is actually airing is not always
the one the clock says: a hold keeps a broadcast past its slot deliberately, which is why the ON AIR
marker follows `airingSlotId` rather than the time.

**The timetable is edited through a dialog, never by dragging.** The web console drags and resizes
blocks on a week grid; a wrong drop there reschedules a broadcast, and this app keeps drag and drop
out everywhere for that reason. So the Timetable tab is the list of slots it always was, with Add
slot, and Edit and Delete on each row (Delete asks first, and says so when the slot is on air). The
same editor opens from a block on Today's strip. `SlotDraft` (Core) is the web console's slot editor:
an end BEFORE the start runs past midnight and the same time at both ends is a full day, so there is
no "end after start" rule to break them; a name is required although the station permits none,
because "Untitled" tells an operator nothing. **Overlaps are the station's to refuse**, as they are
on the web console: it answers 409 with a sentence naming the other block, shown on the dialog, and
it expands empty days and a wrapping block's tail onto the next weekday in ways a second copy here
would one day disagree with. `PUT` replaces the row, so the editor sends every field, including the ones it does not draw:
a slot's mood, a special's dates, its guest hosts and co-hosts, whether it resumes its playlist,
`breaks`, `chartPositions`, `concerts`, `festivalId`, `artistListIds`, the request show and its follow-on, and the slot's own repeat window,
artist cooldown and per-artist cap all ride through untouched in `SlotDraft.Kept`, because an edit
here that dropped them would turn Halloween into a show every night and silence a countdown's host.
**A new `ScheduleSlot` field the editor does not draw goes into `SlotPassthrough`, `From` and
`ToInput` in the same change**, or saving from the desk resets it to the station's default. The
listener `description` is drawn, beside the brief, and sent on every save, so an emptied box clears it
(the station keeps one a write leaves out, for builds older than the box). Specials are made and dated on the
web console's Specials tab; the list here says a special's dates where a weekly slot says its days
(`SlotText.When`). Calls and
mixing in go only when ON (absent is no calls, and absent leaves the station's own mixing setting
standing), mixing in only beside a playlist, the chart order only beside a chart.

**The pickers are the web console's.** "Playing from" is one list over the station's own playlists,
the providers' and the charts (`SourceChoices`), because they are alternatives and two controls would
let somebody fill in both. A playlist that is hidden or whose source refuses its tracks is not
offered, but what a slot ALREADY plays from always is, under its id if nothing names it now: a picker
whose value is missing draws as empty, which reads as a slot that plays nothing. "Hosted by" never
offers a caller, who phones in and cannot present. The choices are read when the dialog opens.

**The boundary rule sits under the list**, as the web console's sits under its grid: two station
settings (`schedule.capOverrun`, `schedule.overrunMinutes`) drawn by `SettingsSubsetViewModel`, which
reads the whole declaration, keeps the named keys and draws them through the shared form with its own
Save. Nothing there is known to this app beyond the two keys.

**Sustaining is a slot with the when-half taken off**, stored as station settings (the station's own
`SUSTAINING_KEYS`) and drawn as the web console draws it: the sentence saying what plays between
blocks, and behind Change, a source picker above the shared form. The words, the period and the calls
are declared fields and go through `SettingsSubsetViewModel`; the source is NOT, because a plugin and
a playlist are one choice, and two hand-typed id boxes is how an id gets written in a form nothing can
read. The picker's values ride in the SAME write as the form's (`SettingsSubsetViewModel.Extra`), and
only when it changed, so saving the brief alone leaves a source somebody else set. A change of source
writes all four source keys (`Core/Programme/Sustaining.Writes`) and clears the arm not chosen with
JSON null: a stale chart id beside a fresh playlist is a source that wins over it. A chart is read
first, as the station reads it. Nothing set is said as a working station ("a gap keeps whatever the
last block left on"), never as a fault.

**Requests are manage-only even to read, and a refusal to read them is not a failure.** Every other
403 in this app refreshes the roles and says "no longer an operator"; said here, that tells somebody
who never had the role that they lost it. So `RequestsViewModel` catches the 403 inside its call,
before `OperatorActions` sees it, and shows the web console's sentence in place of the list
(`RequestsAccessTests`). Grant is offered while a request is waiting and Decline while it is waiting
or on its way, named positively (`Core/Programme/Requests`); a queued one is taken out from the desk.
Decline is a dialog with one field, what to tell them, because the listener is told and the reason is
the only part the operator writes. The list is fetched whole and filtered here (Open or Recent), as
the web console does.

**Today is two halves of one question**: what the station PLAYS now (the on-now strip) and what it
SAYS inside the hour (the format clock). Every fact on the strip comes from `GET /schedule/current`,
whose blocks and `now` are read by the station in one frame, so what is left is a subtraction of two
readings (`Core/Programme/StationTime`) and never this Mac's clock or zone. There is no countdown
between fetches: that would be a second clock, wrong in exactly the way the strip exists to prevent.
The block the clock says is on reads **Due now** rather than On air when `slotId` and `airingSlotId`
differ, with the sentence saying why, because badging it On air while the station plays something
else misreports the station to the one person who can change it.

**A band is a rule about every hour, so it is a list and not something on the timetable.** Its rules
are `Core/Programme/FormatClock` and `BandDraft`, ported from the web console's clock panel and band
editor: the kind is free text with the station's producible kinds as suggestions (never `welcome`, a
greeting is asked for when somebody tunes in), a subject kept off the air is not offered, an hourly
band sends a minute and no hour, and an empty subject is ABSENT rather than an empty string. `PUT`
replaces a band, so every write sends the whole band back, the subject included: a reorder that sent
only the position turned a technology bulletin into a general one on the web console. Order is
preference (the higher band wins a boundary two want) and is changed with the arrows, which swap the
two rows' POSITIONS in two writes rather than renumbering the list. There is no overlap rule to check;
the station refuses none. Delete is on the row and asks first.

**The dial is `Controls/FormatClockDial`, one `Render` override**, drawn beside the list for the one
thing rows cannot show: the shape of the hour. Only enabled clock bands are marked; an interval band
has no place on a dial and is left off rather than drawn at an invented angle. Labels step inward
when they would land on one already drawn, because centred on their points ":55" and ":00" overlapped.
Below a 680-wide card (which is the default window with the Now playing panel open) a container
query moves the dial above the list rather than hiding it.

## The running order

**The station REFUSES a move rather than clamping it.** A position the player already holds is not
quietly turned into the nearest legal one, which is right — doing something other than what was asked
is worse than refusing — and it means the client has to know where the movable region starts, or
every "send to the top" on a busy order comes back rejected. `MoveTarget` works out that floor: the
first item still `planned`. The move buttons answer null rather than an index when there is nowhere
to go, so nothing is sent.

**Skip-to is offered on a RECORD still to come, including one the player already holds**
(`Core/Director/SkipTo`), unlike a move or a drop: reaching past the player's queue is the point, and
the station refuses a break with a 422 because its words are about the records either side. It cuts
what is on air, so it asks first. It shares the length's column and replaces it on hover rather than
being a fourth button: the panel is 320 wide, and another column would leave a title about sixty units.

**The record on air is rated on the desk, beside Plan**, the web console's three answers (thumbs
down, no opinion, thumbs up) rather than two switches, because withdrawing an opinion is the middle.
It asks nothing first: a rating changes what the rotation draws later, not what is airing. It is
written to the catalog and the order is read again, since the order carries each record's rating.
The thumbs are Tabler's, the web console's own set, with the notice beside Microsoft's.

**Take a call asks the station for a production, not a break**, because a phone-in is two voices
and only a production airs several turns together; the dialog says it lands in minutes. It is taken
by this show's host unless another is chosen (the web console always inherits it), and the broadcast's
brief is never passed: a brief is what the show plays, not what its callers talk about.

**Undo is offered for a record and not for a segment**, because a dropped record is spliced out and
can be added back while a dropped segment is marked `removed` and stays that way. Offering it for
both would be offering something that cannot happen. The contract types the item's own `trackId` as a
string, since it is absent on a segment and on a record the catalog has never seen, while the
add-a-record input takes a `uuid` — so undo is offered exactly when that string parses, which is the
same set the station would take back.

**"Runs dry at" is arithmetic the client does.** The station sends durations, not a time, and an item
with no duration contributes NOTHING rather than a guess: an order that runs out slightly earlier
than predicted costs an operator an extra extend, and one that runs out earlier than promised is the
station going quiet. The twenty-minute warning threshold caught its own test fixture, which was
fifteen minutes long and therefore already short.

## The station's air, on the desk

**The air is read on the running order's own tick, and has no timer.** `OrderRepository` reads
`GET /director/air` straight after the order, every five seconds, which is the web console's own
cadence for both. A second poller would be a second lease, a second backoff and a second thing
`SwitchAsync` has to detach, for a reading that moves at the same boundaries the order does; riding
the order's also means it runs exactly while an operator is signed in and stops when they are not.
A failed air read keeps the last one and never fails the order's tick. Every air verb answers with
the new air, which is written in at once, as a skip's answer is.

**It is drawn under the record on the desk (`StationAirView`), for an operator, and nothing is
drawn before the first reading.** An air mode shown before the station has said which it is would be
a value nobody chose. The desk page's own context is the listener, so the view reaches the running
order's `Air` through the window, as the bar reaches the transport. The page scrolls: at the window's
minimum the hero and the card do not both fit.

**Who is driving is a sentence with a subject** ("You put this on", "Between blocks", "The schedule
put this on"), the web console's words, with what it means a hover away (`Core/Director/AirWords`).
The one worth the tooltip is the operator's: a takeover holds until the NEXT block begins and is then
replaced, correctly and without warning. **The hold is offered only while a person is driving**, and
its release whenever a hold is on, whatever the source says, because a hold nobody can see or undo is
worse than none.

**Every one of these changes what airs, so every one asks first.** The air mode, a hold and a release
through `ConfirmAsync`, worded as what will happen; the host and the plan through dialogs that are the
question themselves. The air mode is two tab buttons rather than radio buttons, because a radio flips
the moment it is pressed and the question comes after.

**Planning is one dialog with a scope, the web console's** (`PlanDialogViewModel`, the pure half in
`Core/Director/PlanRequest`). Keeping the show sends a replan carrying a brief and nothing else, and
the other fields are ABSENT rather than disabled, because the host, the period and the shape belong to
the broadcast. The brief is sent only when it changed (absent keeps it, empty clears it), a new show is
named after its brief, and a phone-in is sent only when ticked, since nothing station-wide stands
behind an absent one. A new show over one that is playing draws its button in the tally colour.

**The host is changed from a list of HOSTS** (`Presenters`): the roster holds callers too, and a
caller put on air presents a show in a character whose premise is ringing somebody else's. "The
station's host" is an entry, not an absence, because handing the show back is something an operator
means. The hosts are read each time a dialog opens, not kept, so a character added a minute ago on
Voice is offered.

## What needs you, and the sidebar's badges

**The attention list is read on every third tick of the running order, which is fifteen seconds,
and has no timer of its own.** That is the web console's cadence, and it keeps polling in the
background there because the badges are on every page. The order's poll already runs on every page
for an operator and on none for anybody else, so riding it gives exactly that; the first reading of a
session asks at once, so the badges are up as the operator arrives. A failed read keeps the last list
and says it could not ask, on the desk and never on the notice line, which would otherwise repeat
itself every fifteen seconds; the list failing is not the station failing, and the words say which.

**One table routes a row and counts its badge** (`Core/Station/AttentionRoutes`, the web console's
`attention.destination.ts` ported), so a badge on one page and its row linking to another is not a
state this app can reach. The station names web console pages (`/onair`, `/personas`, `/plugins/x`);
the translation lives here so the API never learns this app's navigation. **An unknown route has no
page rather than the nearest one**: its row keeps its sentence, says this app has no page for it, and
badges nothing. A row about the broadcast has no link on the desk, because the desk is where it points.
A link is labelled with where it goes, never with a remedy the station did not send.

**The badge's column is reserved on every sidebar row**, so the shortcut letters stay in one line;
its colour is the worst severity on that page, through `SeverityBrushConverter`, because a failure's
red and a lamp's red mean opposite things. The evidence a row can carry (the records behind a count)
is not drawn yet; the web console folds it away behind a disclosure, and Check-up is where it belongs.

**The poll outlives a sign-out by its five-second grace**, so a reading can land after the operator
has gone. The order, the air and the attention all drop a reading that arrives once `IsOperator` is
false, or it would put the operator's desk back on a listener's screen.

## The second factor, and the bug that taught it

**A challenge lists EVERY enrolled factor, in enrolment order, and only an authenticator or an
emailed code can be answered here.** Taking the first entry works right up until an account has an
email or phone factor enrolled before its authenticator, at which point the station refuses the code
as `invalid_factor` — and it refuses every code, forever, for that account. Filter by method, as the
web console does.

**An emailed code is a different exchange, not a different method id** (2026-10-19, parity with the
Android app). `SessionManager.SendEmailCodeAsync` asks `POST /auth/factors/start` to send one for the
challenge, and the answer's `email_challenge_id` is what the `code` grant echoes back as
`challenge_id`, beside `mfa_challenge_id`. A 401 on the send is the sign-in having expired (the
challenge id is all it carries) and a 503 a station with no mail. `LoginViewModel` leads with an
authenticator when there is one, because it sends nothing, and offers "Email me a code instead";
email-only sends at once and offers "Send it again", each send answering with a new message id that
replaces the last. Nothing can be submitted while a send is out. A wrong emailed code says to check
the latest email rather than wait for the next code, which is an authenticator's advice. A passkey or
phone factor alone is still refused, with a sentence naming a passkey rather than one implying email
is the problem. Measured against a local station with a mail catcher, not the live one.

**Three rejections arrive as one status, and the station names them in `WWW-Authenticate`.**
`invalid_grant` is a wrong code, `invalid_challenge` is a sign-in that has expired, and
`invalid_factor` is the client sending the wrong method id. Reporting all three as "that code was not
accepted" is what made the bug above so hard to see: the only message the operator could get was the
one that ruled out the actual cause, and it invited them to keep retyping a code that was correct.

**The lesson is about the message rather than the filter.** The filter was one line and the wrong
sentence cost the diagnosis. A client that cannot distinguish its own failure modes hands the person
in front of it a false lead.

## Sign-in and security, and the step-up

**The section is the console's two halves on one page**: this account's own (its factors, API keys,
chat accounts and the apps it approved) under YOUR ACCOUNT, then the station's (the `signin` group
through the one form, whether its providers answer, the registered apps) under THE STATION. The group
is still one of `SettingsViewModel`'s groups, saved and kept like the others; its button says "Save
sign-in for everyone" because it saves that half only. A card the station refuses this account the
read for is not drawn at all (`SettingsCalls.ReadAsync` answers Forbidden instead of a notice), as
the console's are not; a line saying "no longer an operator" would be wrong about somebody who is.

**A secret is shown once, inline, and stays until Done**: a new or rotated API key, an app registered
by hand. Inline rather than in a dialog, because issuing one sits behind the step-up, and a step-up
dialog arriving over another dialog answers that one "no" (Dialogs, above).

**The authenticator's QR code is the STATION's picture, so there is no QR library here.** The
registration answers with a PNG `data:` URI (ServerKit draws it), which `AccountWords.DataUri`
decodes and the card shows, with the key beside it as text and a Copy button. Adding a package to
draw what the station already drew would be a dependency and a licence for nothing. An enrolment
starts with the SHA-256 of a secret only this app holds (`Pkce`, the console's `pkce.ts`, tested
against RFC 7636's own example) and finishes with the secret. Finishing ends the session the enrolment
came from and answers with the tokens of a NEW one that carries the factor, as a step-up does, and
`SessionManager.AdoptAsync` takes both, which keeps the operator signed in and lets the next change
pass the station's recent-factor gate without asking again. Enrolling an email factor
and linked sign-ins (an identity provider linked through the browser) are the console's and are not
here yet.

**A step-up answers `Notice.StepUpNeeded` by asking, and then tries the call again, once.**
`OperatorActions.StepUp` is the seam (Core cannot draw), installed by `StepUpDialogViewModel.Install`
from the Settings page's construction and posted to the UI thread, because the refusal arrives on
whatever thread the call continued on. **It asks for an authenticator and never an emailed code**,
although sign-in takes one: every step-up is `StrongFactorGate`'s, which excludes email, password and
oidc, so an emailed code would be refused, and an account whose only strong factor is a passkey is
sent to the console. `DoAsync` goes through `RunAsync` so both kinds of call get
it. A second refusal after a good code is reported rather than asked about again, and declining says
nothing at the foot of the page. With no hook installed the notice is said as before.

**The step-up's token request carries the current bearer, deliberately.** `/auth/token` is exempt
from `SessionHandler`, which is right for a sign-in and a refresh; but the station ROTATES the
current session only when the request presents it, and without it the same code mints a second
session beside the first. So `SessionManager.StepUpAsync` puts the header on itself, and a test reads
it off the wire. The three named rejections are told apart as at sign-in. NOT measured against a real
station: signing in needs the operator's own credentials.

## What is verified against a real station, and what is not

The listener half is measured against the live station: it plays, it polls, and the phases are in
`What AVFoundation did on the first run` above. **The operator half is not.** Signing in needs the
operator's own credentials, so the session rules — the single-flight refresh, the one replay, the
exempt token endpoints, a 4xx ending a session where a 5xx does not — are proved against a fake
station in `SessionHandlerTests` and `SessionManagerTests` rather than against the real one. That is
a deliberate limit rather than an oversight: the tests can produce two simultaneous 401s and a
rotation that answers without a new refresh token, and a live station cannot be asked to.

**The operator pages that reached parity with the web console (2026-09-29) are verified against
fakes and pictures, not against the station.** Every page, tab, detail page and dialog was built
with `-warnaserror`, its rules tested in Core, and drawn by `tools/Shots` in both appearances at 1180
and at the 820x520 minimum, and looked at. None of their calls has been made to a real station. The
ones most worth measuring there first, because a fake cannot answer them the way a station does:
- a plugin's OAuth connect (the browser round trip and the three-second check until it reports
  connected) and the stream fetcher's authorization;
- the step-up: a code asked for, the session rotated rather than a second one made, the call retried;
- a playlist import's preview and import, and a chart put on air (which answers before its job runs);
- previews of each audio endpoint through AVFoundation (only a local WAV has been played: see
  Previews), and an Ogg answer failing to open with a sentence;
- the station's refusals worded through `expected` (409 and 422 especially), which fakes only guess at.

Anything that changes what airs (air mode, a hold, a plan, a recast, a skip, a playlist or chart put
on air, a timetable edit) is to be tried only with the operator watching, never blind.

## Conventions

Four-space indent, file-scoped namespaces, `TreatWarningsAsErrors` everywhere. Tests are xunit v3 in
`tests/`, mirroring the source namespaces; the pure layer carries the coverage and there are no UI
tests, exactly as on Android.

**A control that draws no words carries `AutomationProperties.Name`** (2026-10-11). A button whose
content is a `PathIcon` and nothing else is "button" to VoiceOver and no more, because the tooltip is
not what it reads; a `Slider` or a `ProgressBar` has no words at all. Until then there was not one
`AutomationProperties` in the tree, so the player bar was a row of identical buttons to anybody who
could not see it. The name is the tooltip's text, bound to the same property when the tooltip is
bound, less a shortcut in brackets (`Studio`, not `Studio (F)`); a tooltip that is a sentence gives the
name its first clause and `AutomationProperties.HelpText` the rest. `IconButtonNamesTests` reads every
view as XML and fails on one without a name, which is how an icon button added later is caught
without a UI test.

**Words: pure state returns a `Message`, never a sentence — DESIGNED, not built.** There is no
`Message` type, no `Strings.resx` and no resolver in the tree yet; view models still carry their own
text. The intent, when the strings are pulled out: strings live in a resource file and are resolved
at the view edge, and a `Message.Text` carries only words the STATION sent — a silence remedy, an
attention row — which the client passes through verbatim and never rewrites.

**C# cannot check that a `switch` covers a closed hierarchy**, which is what makes that a real piece
of work rather than a rename: the resolver has to end in a throwing default with a reflection test
asserting every case has a resource key, buying at test time what Kotlin checks at compile time. It
is the one deviation from the Android precedent that is a language limitation rather than a
decision, and it is the reason this is written down before it is built.

## Building it

```bash
cd apps/desktop && dotnet build -warnaserror && dotnet test
```

The native shim is not built by MSBuild and has to exist before the player will load:

```bash
apps/desktop/native/mac/build.sh
```

Its output is gitignored, so a fresh checkout has none and the player project's `None` item is
skipped by a `Condition` rather than failing the build — the failure comes when a player is
constructed, which is where the message can name the script.

To hear the station and watch the phases, against a real one:

```bash
dotnet run --project apps/desktop/spikes/PlayerSpike -- https://radio.example.com 20
```

And the app itself:

```bash
dotnet run --project apps/desktop/src/MaroonedSoftware.Deadair.Desktop
```

It keeps its settings in `~/Library/Application Support/deadair/settings.json`, which is a different
file from anything to do with a session: signing out must not take the station address with it,
because somebody who signs out is still a listener. The session itself is in the Keychain.

**It asks GitHub once at launch whether there is a newer desktop release, unless Settings says not
to.** On by default; one request, no install, a link in the sidebar. It reads
`git/matching-refs/tags/desktop-v` and NOT the releases list: the station's own releases share this
repository and ship several a day (eight in the two days before this was written), so a page of
releases stops reaching the newest desktop one within a week or two, and `releases/latest` answers
the station's. It has an `HttpClient` of its own, built inside `UpdateChecker`'s registration and
never registered as `HttpClient`, because the station's client carries the operator's bearer token
and a second `HttpClient` registration would replace the station's for everything that resolves one.
Every failure answers nothing and writes a log line. No desktop release existed when it was written,
so a live check answers "0.1.0 is the newest" (measured) and the notice is posed in a Shots frame,
`sidebar-update`, rather than seen for real.

**Its log is `~/Library/Logs/deadair/deadair.log`**, which Console.app lists on its own, and
Settings has a Reveal in Finder button for it. `Program.Main` adds the listener before Avalonia is
built, because `LogToTrace` and everything else in the app writes through `Trace`; before this there
was no listener at all and a bundled app logged nowhere. The file is rotated to `.1` at startup once
it is over 4 MiB, every line is flushed as it is written, and a failure to write drops the line
rather than throwing, because a listener that throws inside `Trace.WriteLine` crashes whoever was
logging. It carries no account address, since it exists to be attached to a bug report.

The version the app reports (the User-Agent, the log's first line) is `AppVersion.Current`, read
from the stamped assembly. The SDK appends `+<commit>` to the informational version inside any git
checkout; `AppVersion.Strip` drops it so the agent does not change with every commit.

The version is `apps/desktop/package.json`, bumped by a changeset naming `@deadair/desktop` and
copied into `Directory.Build.props` by `pnpm release:version`; CI fails when the two disagree, so edit
the manifest and never the props. The changelog is `apps/desktop/CHANGELOG.md`, written from the same
changesets. To cut a release, run the `Desktop release` workflow; it takes no version, and reads the
one in `Directory.Build.props`. It runs the same gates as the
ordinary build, then the bundle script, and archives with `ditto` rather than `zip` — a plain zip
loses the resource forks and symlinks inside a bundle and produces something macOS unpacks into an
app that will not launch.

To build something that can be double-clicked:

```bash
apps/desktop/tools/macos/make-app-bundle.sh
```

About 112MB, self-contained, and signed only ad hoc. **macOS 15 removed the right-click and Open
route past Gatekeeper**, which this file and the release notes both used to give: now it is open it
once, let it refuse, then System Settings › Privacy & Security › Open Anyway, or
`xattr -dr com.apple.quarantine` on the bundle. Ad hoc signing does not change that (only
notarisation does); what it buys is a bundle `codesign --verify --strict` passes, which the script
checks, so a Mach-O that would fail notarisation fails here first.

**The shim lives in `Contents/MacOS`, beside the thirty-odd dylibs the publish already put there**,
because the runtime's default native probing looks in the application directory and never in
`Contents/Frameworks`. The script used to say every dylib belonged in Frameworks while copying this
one into MacOS; the code was right and the comment was not. Every file is signed innermost first and
then the bundle, without `--deep`.

**The bundle runs under the hardened runtime already, ad hoc and all, because that is the part of
notarising that can stop the app starting.** Measured 2026-09-14 by re-signing one bundle three ways
and launching each. With no entitlements the apphost cannot open `libhostfxr.dylib`: library
validation admits only dylibs carrying the executable's Team ID, and an ad hoc signature has none.
With `disable-library-validation` alone, CoreCLR dies before `Main` with `Failed to create CoreCLR,
HRESULT: 0x80070008`, which is its code heap being refused. With `allow-jit` as well it starts and
logs exactly what an unhardened build logs. `allow-unsigned-executable-memory`, which Microsoft's list
for .NET also names, was not needed. So `tools/macos/deadair.entitlements` holds two keys, and the
library-validation one is probably removable under a Developer ID, where every dylib shares the
Team ID; measure that there rather than assume it. `createdump` is a second executable in the publish
and gets the runtime flag too, since notarisation checks every executable.

What that measurement did not cover is playback: `libdeadairplayer` is opened lazily, on the first
Listen, and the launch never pressed it. It is opened through the same runtime path as Avalonia's and
Skia's native libraries, which did load, so a failure there would be a surprise rather than a gap.

**A test launch cannot be pointed at a throwaway settings file by moving `HOME`.** The log follows
`HOME` (it is under `UserProfile`) and the settings do not: `SpecialFolder.ApplicationData` resolved
against the account's real home, so a launch under a fake `HOME` still read and wrote the real
`~/Library/Application Support/deadair/settings.json`. Found by doing it.

**Publishing for a runtime identifier used to rewrite every `packages.lock.json` to name that RID**,
after which a plain restore failed in locked mode because no project declared one — one packaging run
breaking the next build, found by running the CI sequence rather than by reading it. What fixed it is
the `RuntimeIdentifiers` line in `Directory.Build.props`: every lock file now names `osx-arm64` from
the start, a publish changes none of them, and the bundle script needs no flags of its own. Re-checked
2026-09-08 with the plugin projects added. If one ever does move, `dotnet restore --force-evaluate` is
what settles it.

Two publish flags are deliberately absent: `PublishTrimmed`, because the generated SDK reads JSON by
reflection and the trimmer cannot see it, and `IncludeNativeLibrariesForSelfExtract`, which is
incompatible with macOS and fails at RUN time with "Failed to create CoreCLR" rather than at
publish.

**In a sandboxed agent session, add `-m:1`.** MSBuild's parallel worker nodes connect over local
sockets, the sandbox refuses them, and the build hangs for exactly five minutes and then reports
`Build FAILED` with zero errors — which reads like a broken repository and is not one. NuGet restore
is refused the same way (`NU1301 ... Permission denied (localhost:PORT)`) even though the host is
reachable by curl, so a restore needs the sandbox off. Neither applies to CI.

**And a BUILD needs the sandbox off too, not just a restore.** Two more refusals, in the order they
surface. With a restore, NuGet's vulnerability audit cannot reach `api.nuget.org`, which is a warning
everywhere else and `NU1900 ... Warning As Error` here, because this tree treats warnings as errors.
Past that — `--no-restore` against an already-restored tree — `Avalonia.BuildServices.targets` throws
`MSB4018` wrapping `System.IO.IOException: Operation not permitted`, with the stack
`AvaloniaStatsTask.Execute` → `WriteTelemetry` → `Logger.LogException` → `Logger.AppendLine`. Read
that stack the right way round: the task is failing while writing the log entry that records its own
failure, so the error names the LOGGER rather than the write that was actually refused first, and
there is no property or environment variable in the targets to turn the task off. Both fail in about
four seconds with zero warnings and one error, which reads like a broken repository and is not one;
the same command with the sandbox off succeeds in three. Measured 2026-09-08 against Avalonia 11.3.2.
Neither applies to CI.
