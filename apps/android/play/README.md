# The Play listing

What Google Play shows about this app, kept beside it so that a change to what the app does and a
change to what the store says about it land in the same commit. Nothing here is read by the build.

```
listing/en-US/
  title.txt                 30 characters at most
  short_description.txt     80
  full_description.txt      4000
  images/
    icon.png                512x512, generated
    featureGraphic.png      1024x500, generated
    phoneScreenshots/       2 to 8, portrait
whatsnew/
  whatsnew-en-US            the release notes, 500 characters at most
```

`whatsnew/` is the one part that IS pushed: the publish workflow uploads it as the notes of every
build, so it is edited in the commit before a publish. A build uploaded with last release's notes
tells every tester the same news twice.

The names are fastlane `supply`'s layout, so a tool that pushes listings can take this directory as
it is. Nothing pushes it today: listing edits are rare enough to paste into Play Console → Grow →
Store presence → Main store listing. When one of these files changes, paste it.

`icon.png` and `featureGraphic.png` come out of `tools/make-launcher-icon.py` with the launcher
icon, so the store and the phone cannot show two different marks. Do not edit them by hand.

### The screenshots

Taken on the emulator against a live station, at `adb shell wm size 1080x1920`. Not the device's
own 1080x2400, because Play refuses a screenshot longer than twice its width, and 16:9 is also the
shape on which the Now playing layout is tightest, so a shot that looks right there looks right
everywhere. The rest of the recipe, so the next set matches this one:

- dark theme (`cmd uimode night yes`) with wallpaper colours OFF, which is the station's own green
  on carbon rather than whatever the emulator's wallpaper suggests
- the status bar in demo mode: `settings put global sysui_demo_allowed 1`, then the
  `com.android.systemui.demo` broadcasts for a 12:00 clock, a full battery and full wifi
- the emulator's own notifications snoozed (`cmd notification snooze`) before the shade is shot
- no screen showing the station's address, which is why the format picker is scrolled past it.
  This tree names no operator's network, and a screenshot is part of the tree

Saved as 24-bit PNG, because Play refuses an alpha channel. The cover art is whatever the station
was playing. Commercial artwork in a store screenshot can draw an intellectual-property rejection,
and a set taken while something else is on air is the fix if one arrives.

Eight, listener first: Now playing, background playback, then the five a signed-in operator sees
(Up next, What it said from its Manage page, the history from its "Everything the station has
played" link, a record page, Now playing with the operator's controls), then the format picker.
The operator signs in on the emulator by hand, never from a script, and nothing in the operator
shots is pressed: the transport's buttons and the running order's menus act on the live station.
What's on is left out while the station has nothing scheduled, because an empty card sells
nothing. The history is scrolled to a stretch with nothing in a title a store reviewer would
flag, since the station's library decides what is on it.

An emulator booted from its quickboot snapshot comes back with whatever was installed when the
snapshot was taken, not the build last installed. Check `dumpsys package` for `lastUpdateTime`
before shooting, or the screenshots show an old build.

The screenshots were last retaken on 2026-10-03, for 0.13.0.

## Production releases

What went to production, newest first, so the next release knows what its notes cover since. The
build's own notes are `whatsnew/` at the commit it was built from, and what changed is in the
listener's [CHANGELOG](../CHANGELOG.md).

| Date | Version | Version code | Rollout | Notes cover |
| --- | --- | --- | --- | --- |
| 2026-12-09 | 0.28.2 | 2569 | `completed`, straight to everybody | 0.27.1 to 0.28.2 |
| 2026-11-07 | 0.27.0 | 2435 | `completed`, straight to everybody | 0.23.0 to 0.27.0 |
| 2026-10-19 | 0.22.1 | 2187 | `completed`, sent for review by hand from Publishing overview | 0.13.0 to 0.22.1 |
| 2026-10-03 | 0.13.0 | 1902 | `completed`, straight to everybody | 0.10.0 to 0.13.0 |

**2026-12-09, 0.28.2.** Build 2569 was published to internal from main once the notes were
rewritten, then promoted to production as `completed` the same morning rather than staged. 0.28.1
and 0.28.2 had never been on internal before that build.

**2026-11-07, 0.27.0.** Build 2435 was published from main straight to production rather than
promoted. The 0.27.0 already on internal (built 2026-11-01) still carried 0.22.1's notes, and the
commit that rewrote them changed nothing else in the app, so the new build is that same code with
new notes, and the listen on a phone was skipped for that reason.

**2026-10-19, 0.22.1.** Build 2187 was promoted from internal while Play held the app over the
Android Auto "App crashes" issue, so the edit was committed without review and sent from
Publishing overview.

**2026-10-03, 0.13.0.** Build 1895 (0.12.0) had reached internal with the 0.7 widget's notes
still in `whatsnew/`, and promotion carries a build's notes with it, so it was not promoted. The
notes were rewritten and 1902 was published from main and promoted instead. It went out at
`completed` rather than the staged `inProgress` at 0.2 that the app's README recommends, by choice.

## Store settings

| Field | Value |
| --- | --- |
| App name | `deadair radio`, as `title.txt`. The launcher still says `deadair` (`app_name`), which is what fits under an icon |
| Category | Music & Audio |
| Contact email | `android@deadair.radio`, the one [`PRIVACY.md`](../PRIVACY.md) gives. They are one address on purpose; change both or neither |
| Website | https://deadair.radio |
| Privacy policy | https://deadair.radio/privacy/android, built from `PRIVACY.md`. The console still names the GitHub blob URL the first review was submitted with; switch it once the first review is through |

## App content

Policy → App content in the console. Each answer is given with the fact that decides it, so the
next person can tell whether the answer is still true rather than copying it forward. Every answer
below was checked against the console on 2026-09-11 and is what it holds, including the two that
were chosen over a more cautious alternative.

**Ads: no.** There is no ad SDK and nothing is sold.

**Sign in details (was App access): no, nothing is restricted.** Chosen knowingly, and it is the
answer most likely to come back from review. The app opens on an empty address field and signing in
unlocks the operator's screens, so a reviewer with nothing to type can call it broken. If a review
is rejected on access, the fix is to answer yes and give a reachable station's address in the
instructions, written in the console only, because this tree names no operator's network. Wording
for that day:

> Enter the station address below on the first screen and press Check, then Listen. Everything a
> listener sees works without an account. Signing in is for the person who operates the station
> and controls what it broadcasts, which is why no listener account exists to give you.

**Android Auto review needs a station too, and that is the stronger reason to answer yes.** Auto's
reviewers open the app in a car with nothing kept; until 2026-10-19 that refused the library root
and was enforced as an Auto "App crashes" issue. The app now shows "open deadair on your phone and
choose a station" in the car instead, which is the shape Auto's guidelines ask for, but a reviewer
who cannot get past it still has nothing to test. The instructions above then need one more line:

> For Android Auto, do the above on the phone first; the station then appears in the car.

Operator credentials are a further step again: the reviewer would reach every screen, and could
also skip records and stop the station for everyone listening.

**Content rating.** The facts the questionnaire asks about: there is no interaction between users,
no location is shared, nothing is bought, there is no gambling and no general web browsing. The
audio is whatever the station plays, which its operator chooses, and it can include explicit
lyrics. Answer the language questions with that in mind rather than as though the app ships its
own content.

**Target audience: 18 and over.** The app is not directed at children (`PRIVACY.md` says so), and
the music a station plays is not filtered by this app. Choosing any band under 13 brings in the
Families policy, which this app is not built to meet.

**News app: no.** A station may air news bulletins, but the app is a player for one station, not a
news publisher. Likewise no to the government, financial, health and COVID-19 declarations.

**Data safety: no data collected or shared.** The reading behind it: everything the app sends goes
to a server the user chose and runs (or whose operator they trust), never to Marooned Software or
to a third party, which is how self-hosted clients are commonly declared. It is not the only
reading. Google defines collection as any data transmitted off the device, whoever receives it,
and on that literal reading the sign-in would be declared as below. If Google ever asks, this is
the answer to switch to:

| Question | Answer | Why |
| --- | --- | --- |
| Collects or shares data | Yes, collects | Signing in sends an email address and password to the station |
| Data types | Personal info → Email address | The password is not a listed type and is never stored; the tokens are the station's, not data about the user |
| Optional | Yes | Listening needs no account |
| Purpose | Account management | It is how the station knows who is operating it |
| Shared | No | It goes only to the station the user chose, never to Marooned Software or anyone else |
| Encrypted in transit | No | Plain HTTP is allowed, because a home install has no certificate. Answering yes would be untrue for exactly those users |
| Deletion | No mechanism | Marooned Software holds no copy. The station's operator can delete the account; the app's own copy goes on sign-out and on uninstall |

The IP address and the `deadair-android/<version>` User-Agent reach the station too, as they reach
any server a phone connects to. Neither is a data type the form lists. What an operator does from
the phone (a skip, a rating) is a command to their own station rather than data about them.

**Foreground service: media playback. Declared 2026-09-11**, task "Media playback", with the video
at https://www.youtube.com/watch?v=Cp0G9SPkM68 (unlisted). For media playback the console asks for
the task and the link only; a description box appears for "Other" alone. The description below is
kept for the day a reviewer asks what the service does:

> Plays the radio station the user chose, and keeps playing when the app is in the background or
> the screen is off. Started only when the user presses play, in the app, on the notification, on
> the app's Quick Settings tile, on its home-screen widget, on a Bluetooth device or from Android's
> media controls; stopped when they press stop.

The Quick Settings tile and the home-screen widget were both added to that list after the
declaration was made. The console asks for no description for media playback, so nothing there has
to change; the sentence is kept true here for the reviewer who asks.

The video is a screen recording of pressing play, going to the home screen, turning the screen off
and back on, and stopping from the notification. `adb shell screenrecord` takes it on the emulator;
it carries no audio, which is fine, because what it has to show is the media control still playing
with the app out of sight. Unlisted on YouTube is what the console expects. Record it again if the
playback service or its notification changes enough that the old one no longer matches.
