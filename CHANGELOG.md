# Changelog

Notable changes to deadair, newest first. Versions follow [semantic
versioning](https://semver.org). An entry is written from the changesets a version pull request
consumed, and a version exists once that pull request is merged and its build passes, which is when
it is tagged `v*` and published. The `deadair/deadair:latest` image follows `main` and is not a
release. The listener apps keep their own changelogs, in
[apps/android](apps/android/CHANGELOG.md) and [apps/desktop](apps/desktop/CHANGELOG.md).

## [Unreleased]

## [0.119.0] — 2027-01-01

- A show can play from lists of artists you keep apart from its brief. An artist list has a name and up to 300 artists, any number of shows can use it, and a show can use up to eight at once. Everyone on them and every act the brief names become one pool, and whoever has been off air longest comes first. Capitals do not matter, an artist your library has nothing by is looked up with your music providers, and an artist the brief rules out is not taken from a list. Changing a list changes every show that uses it. This release adds the lists to the station's API, at `/artist-lists`.
- A station backup now carries your artist lists, and a schedule file names the lists each show plays from. Bringing a backup in adds the lists this station does not have, leaves alone any it already has by the same name, and puts the shows it adds on their lists; a show this station already has is left as it is. A show naming a list this station does not have arrives without it, and the import says so.
- Programme has an Artist lists tab. Paste in the artists a show should play, one per line, and choose up to eight lists on any show, where they join the artists its brief names. The tab says which shows use each list and which of its artists your library has nothing by, and removing a list tells you which shows lose it first.
- An artist list can suggest who else belongs on it. Put a few artists on a list and press Suggest artists: the station ranks the artists your similarity plugins say sound like them, starting with whoever the most of your list leads to, and marks the ones your library already has records by. Tick the ones you want. Nothing joins a list unless you choose it and save.
- A show whose brief names its acts digs deeper into them. The station used to choose from each act's three best-known records, and treated one it played two weeks ago as if it had never aired, so the same songs kept coming back. It now chooses from up to twenty-five records by each act and leans to the ones it has never aired, then the ones off air longest. A festival show's bill works the same way.
- When no similarity plugin can be reached, the station tries again a minute later. It used to go a whole day believing that nobody sounds like the artist it had asked about, even after the plugin came back.

## [0.118.0] — 2027-01-01

- A never-play rule can leave chart shows alone. Switch on **Leave chart shows alone** for a rule, on Programme's Leans and rules tab, and a show built from a chart airs the chart's own records as published, while the rule still holds over every record the station picks for itself. Without it a rule can take so much out of a chart that the show ends early and the station goes quiet: a rule against Christmas music, back in force after the holidays, took the whole top eighteen out of a countdown whose chart was still full of it. It is off for every rule you already have, so nothing changes until you switch it on.

## [0.117.3] — 2026-12-30

- Importing a backup no longer changes your station's public URL or its telemetry collector. Passkeys are accepted at the public URL, and the collector is sent your station's metrics and traces, so neither should come from a file somebody else may have made. Both are now left as they are whatever the file holds, and the preview names each one with the reason. New backups leave them out too, along with the collector's headers, so when you move to another station, enter them there by hand. Older backups still import everything else.
- The preview of a backup now shows what you are agreeing to. Each of the station's own settings it adds or changes is listed with its new value, and with the value it replaces, where before you saw only the setting's name. Plugins are still listed by name. A password or key that goes to an address you can set now says which address, and says so when that address came from the file rather than from your station, so you can check it before typing a key into a backup somebody else gave you. An address the file sets for a key it does not mention is pointed out as well. A password or key is never shown, and one written inside an address is left out of it.
- A backup too large to import whole can now be imported in more than one go from the same file. Settings, Backup used to send the whole file whatever was ticked, so a file over 64 MB was refused until you took it again in pieces. Now only the ticked parts are sent and weighed: untick some, import, then tick the rest. The page says which parts are too large, and to bring in characters and playlists before the timetable or together with it, since a show that arrives first loses its host and its playlist. A single part over 64 MB on its own still cannot be imported.
- Taking a station's own backup back in no longer changes its ratings. Where the library held two copies of one song and you had rated them differently, the import swapped the two ratings, and where you had rated only one, it rated the other the same. A song like that is now left out of the backup, because the file names songs by artist and title and cannot say which copy you meant: rate every copy the same if you want the rating to travel. A backup that names a record more than once now ends on the last rating it gives, and a record it ends up leaving as it was is no longer taken out of the running order.

## [0.117.2] — 2026-12-30

- A backup puts every playlist back whole. A playlist longer than 1,000 records lost everything past the first thousand when the backup was imported. Importing playlists is also much faster, both from a backup and from the Playlists page, because the station now looks up many records in its library at once. A playlist you import yourself still stops at its first 1,000 records and says so.

## [0.117.1] — 2026-12-30

- The station works through one backup import or preview at a time. A second one, from another tab or another person, is refused straight away and says to wait for the first to finish. Several large ones running at once could use up the station's memory and cut the record playing.

  Ticking or unticking parts of a backup before importing it now asks the station once you pause, rather than on every tick, and Import stays off until what is on screen matches the parts you have ticked.

## [0.117.0] — 2026-12-29

- The library sync no longer reads a Spotify playlist that has not changed. It used to read every page of every playlist every hour, which on a large account came to thousands of requests a day and could use up the Spotify app's whole allowance, leaving the station with nothing it could fetch. Now only the playlists that changed are read, plus everything once a week (your saved and top tracks carry no mark of a change, so those are still read each time), and a sync that is cut short carries on from where it got to instead of starting again. Refresh on the Playlists page still reads everything. A plugin can offer the same for its own playlists by setting `revision` on them.
- ElevenLabs: the default voice is now Eldrin, because ElevenLabs is retiring George and its other Default voices on 31 December 2026. Eldrin is from the Voice Library and needs a paid ElevenLabs plan. If you had saved George, or set any other retired voice, pick a new one in the plugin's settings: **Test connection** now names every voice you have set that ElevenLabs refuses.
- Playlists are read to their end. A Spotify playlist with a removed track or a local file among its first fifty was cut short there, and so were the saved tracks; a deleted video on YouTube Music, or a video in a Jellyfin or Emby playlist, did the same. The missing records arrive with the next library sync, and a Spotify playlist that ends on a full page of fifty costs one request less to read. For plugin authors: `listPlaylists` and `getPlaylistTracks` may now answer a `ProviderPage`, which says whether more follow, and a plugin that answers a plain array works as before.

## [0.116.0] — 2026-12-28

- A never-play rule can refuse Christmas records. Choose **Christmas records** under Programme's Leans and rules, give it the days it should hold (12-27 to 11-30 keeps them to December), and the station refuses a Christmas record even when nobody tagged it one, going by its tags, its title and its album. With **Let a model say what each record is about** switched on it goes by the lyric as well, which is what catches a song like "Santa Baby". A rule for the genre Christmas still works as it did, and still misses a record nobody tagged, so change it for the new one if carols are turning up out of season. An ordinary song on an album named for Christmas is refused too.

## [0.115.2] — 2026-12-25

- hono, which the MCP endpoint's library brings in, moves to 4.13.27 for a security advisory. Its AWS Lambda adapters could build a wrong request URL from a crafted Host header. The station does not run on Lambda and never uses those adapters, so it was not exposed.
- When Spotify refuses an account its audio, the console no longer suggests authorizing a different account as the thing to try. It says that authorizing the same account again will not help, warns against buying another subscription for it, and points at adding another music source.

## [0.115.1] — 2026-12-24

- Spotify can be connected again when the station has already marked it Failed. A Spotify plugin with no account yet was asked for its playlists, failed, and was then blocked from everything, signing in included, so a new station could get stuck before it was ever connected. Connecting now works on a plugin marked Failed for having no account or a refused sign-in, and puts it back to work as soon as the sign-in completes, and a sign-in that expires or is refused no longer takes a working plugin off the station. The same goes for Last.fm and any other plugin you sign in to.
- Reconnecting Spotify to a different account without disconnecting first no longer leaves the plugin remembering the old one. It could mark the wrong playlists as yours, and went on treating playlists the old account was refused as refused. A routine renewal of the old account's sign-in that was under way at that moment can no longer put the old account back, either. Playback authorization is separate: authorize it again if records should be fetched as the new account too.

## [0.115.0] — 2026-12-23

- A backup of a big station can be imported again. The station refused any backup over 16 MB, which a large library's ratings could pass, though it would export one of any size; it now takes backups up to 64 MB. If a backup is larger than that, the console says so when you take it and when you choose it, and how to split it: take it in several files with different parts ticked, and import them one after another. Importing ratings and pronunciations is also much faster: a couple of hundred thousand ratings take seconds rather than most of a minute, and a long pronunciation list no longer takes minutes.

## [0.114.1] — 2026-12-22

- Making a voice from a clip now refuses a file whose content type carries a line break or another control character, and says so, instead of passing it on to the speech server. For plugin authors, `multipartBody` throws on such a `contentType`, and `isMultipartContentType` checks one first. Types with parameters, quoted ones included, work as before.
- koa moves to 3.3.1 and its router to 15.7.2 for security advisories. In koa, a crafted Host header could get past its validation and end up in a URL built from the request, which the station puts only in the text of a not-found answer and its log line. In the router, a check attached to a whole router could be skipped by some request paths. The station attaches its checks to the application or to each route instead, so it was not exposed.
- Questions the station asks through a connected app, before it deletes or stops something, can no longer use up its database connections and stall everything else while they wait. The station holds at most a third of its connections for open questions (three, by default) and refuses another with a message saying so, changing nothing. It also stops waiting as soon as the app disconnects or cancels, rather than holding on for the full two minutes.
- Importing a backup no longer changes who can sign in to your station. A backup from somebody else could add their own identity provider, or point the station at their mail server, and use it to sign in as you. The identity providers, the list of who may join through one, the other sign-in settings and the mail server are now left as they are whatever the file holds, and the preview names each one it left alone. New backups leave them out too, so when you move to another station, set up sign-in and mail there by hand. Older backups still import everything else.

## [0.114.0] — 2026-12-18

- A slot on the schedule can now be a guest slot: choose Hosts take turns under Who presents it and pick the hosts, and each night one of them presents it as their own show. Everybody on the list gets one night in every run of that many, in an order nobody can predict and never the same host two nights running, so the hosts who rarely get the air have an hour of their own. Co-hosts still sit beside whoever presents; a guest slot has no host of its own and no guest hosts sitting in. The list travels in schedule files, and saving the slot from the desktop app keeps it.
- Make a voice on your speech server from the console. Voice → Voices has a new Make a voice card: drop a recording (or, on Rhapsode, a voicepack) onto Rhapsode or Chatterbox, or blend voices the server already has on Rhapsode or Kokoro, then hear it say a line of your own before anything uses it. The station never edits a plugin's voice table for you, so the card shows the new voice's name and links to the plugin's settings, where you point a station voice at it. Rhapsode has a new Management token setting for this, needed only when the server is not on the station's own machine and sent only to that server. A refused upload or a mistyped audition cannot take the station's voice off the air. A Chatterbox server keeps the first clip it was given under a name, so the card refuses a name it already has.

## [0.113.0] — 2026-12-17

- A news story that has moved on since the station read it is now read again as an update, rather than skipped as a story already heard. When a second newsroom's headline for an event the station has already covered was published after that bulletin and carries a new figure ("Death toll from Texas floods climbs to 104" after "At least 24 dead"), the bulletin reads it and the presenter is told it is an update and to lead with what changed. A later copy of the same news with nothing new in its headline is still passed over. It is on by default; Settings, Bulletins, "Read a story again when it has moved on" turns it off.
- Settings has a new **Backup** section. **Take a backup** downloads everything you have set up as one file: settings, plugin settings, your ratings of artists, albums and songs, pronunciations, soundboard racks, characters, playlists, break kinds, the format clock, occasions and the timetable, with a box per part to leave any out. **Merge a backup in** reads a file and shows what it would add, change and leave out before anything is written, then imports it when you say so. It merges: nothing here is deleted, a character, break kind or playlist you already have is left alone, and what arrives with an off switch arrives switched off (plugins included), while pronunciations arrive as suggestions to accept. Passwords, keys and account connections are never in the file, so the preview lists the ones to enter again. The audio of your soundboard sounds and idents is not in the file either: a rack finds its sounds by name in the pads directory, so copy that directory across too.

## [0.112.0] — 2026-12-17

- A character's notebook can now let go of notes that are not landing. With **Let characters stop using notes that are not landing** on, under **Settings for presenters** on the Presenting now strip at the top of Voice, Characters (it is off by default), a note the station wrote in a character's notebook stops being used in breaks once you have disliked at least two breaks it was in, and more than you liked. Nothing is deleted: the note moves under **Resting** in the character's notebook, and **Use again**, or editing it, puts it back in use with a clean slate. Notes you wrote yourself are never rested, and nothing happens until you rate breaks. Only breaks written from now on count, because the station has only just started recording which notes each break used.

## [0.111.0] — 2026-12-17

- A blend between two records with a steady beat can now start on the beat. With **Start a blend on the beat** on, under Settings, Rotation (it is off by default), when both records have a tempo the station has measured with confidence and the two are within about two thirds of a percent of each other, the blend starts on a bar line of both and lasts a whole number of bars, so the beats land together instead of flamming. The ending record stops up to a bar earlier and the next starts up to a bar later, always inside the blend the station would have made anyway. Records are not sped up or slowed down to match, so a pair further apart blends as before, and so does any record without the new tempo measurement, which the background re-measure is still filling in.
- The station can put each batch of records it chooses in an order that steps between close tempos. With **Keep neighbouring records close in tempo** on, under Settings, Rotation (it is off by default), more blends meet two records that sit together, and more of them can start on the beat. Half and double time count as the same tempo. It reorders the records the station was going to play rather than choosing others: a record without a confident tempo measurement keeps its place, an artist is never put next to themselves, and requests, countdowns and other placed records keep the order they were given.

## [0.110.1] — 2026-12-13

- The presenter now knows what day of the week it is, and a break that calls today a different day is written again. Until now a model-written break was never told the day, so it borrowed one from the character's own sheet: Satan, who sees his therapist on Tuesdays, called a Sunday afternoon "a bit much for a Tuesday afternoon". A character's other days still come up as things that happen on them; only a line that claims today is another day is refused. The script history shows such a refusal as "called today a different day of the week".

## [0.110.0] — 2026-12-12

- The desk can clear the running order in one press: **Clear**, beside Shuffle, takes out every record and break the player is not already holding, after asking first. What is on air and what the player holds stay, and so do listener requests, programmes, breaks the station was asked for and the record a break on air has announced; the station then tops the order up as usual, or ends after what it is holding if the show was set to stop. The same edit is `POST /director/air/clear` for the apps and the MCP endpoint, where it asks for confirmation. On a phone, each record still to come now has the Play next button the desk already had.
- A record's page and the tracks drawer now draw the record's level over time on the measurement card, with its four cue points marked: where it starts sounding, where its intro ends, where its outro begins and where it stops. The shaded intro and outro are the two lengths a blend between records is the shorter of, so the drawing shows why a blend landed where it did, and the dimmed ends are what the station trims. A record measured before this release has no drawing until it is measured again (**Repair…**, then **Forget the measurement**); nothing re-measures the library on its own. The analysis service (now `deadair-analysis/0.4.0`) reports the curve from the same pass as the cue points, an analyzer plugin can report one as the optional `loudnessCurve`, and the same picture is `GET /catalog/tracks/{id}/waveform`, which is not offered over the MCP endpoint.

## [0.109.3] — 2026-12-12

- A station whose address is `localhost` now gets a warning from the check-up, because Spotify refuses an authorization that returns there. The same machine written as `127.0.0.1` is accepted, so that is what the installer now suggests when it cannot find the machine's network address, and what the install guides use.

## [0.109.2] — 2026-12-08

- Breaks about today's date now know what year it is, so "born on this day sixty years ago" and "turns sixty today" are counted from the real year rather than the language model's own idea of it.
- A Last.fm key whose account is not on Last.fm Pro is now reported as a problem with the key rather than as Last.fm being down. Test connection says the account needs Pro, and the plugin stops asking at once and checks again once a day, so it comes back by itself when Pro is renewed instead of being retried every few minutes.

## [0.109.1] — 2026-12-07

- When Spotify refuses to share a playlist and the station's track fetcher can't read it either, the error now gives both reasons, Spotify's own words first. Before this, only the fetcher's failure showed (often "holding off after a failed login"), and there was no way to find out why Spotify had refused. Spotify's refusal is also written to the plugin's log at info level, once per playlist, and a station with no track fetcher now reports the refusal every time it reads that playlist, not only the first time.

## [0.109.0] — 2026-12-01

- About half the banters on a co-hosted show are now about the records the show has just played, with what the station knows about each. The rest stay on the presenters' own preoccupations, as every banter was before. A host whose Trivia is set to Keen talks about the records in every banter. Before this, a show with only a handful of preoccupations kept returning to the same few subjects.
- The Billboard plugin now offers the Billboard Holiday 100, the chart of the most popular holiday songs in the US. It is seasonal: Billboard publishes it from late November into early January, and every edition back to December 2011 can be read. A refill whose brief asks for Christmas music reaches it, so a December show can draw on what people are actually playing at Christmas rather than only the Christmas records in your library. Out of season, and for a week with no edition, it answers with the nearest edition billboard.com has.
- Seasons, on Programme's Leans and rules tab, lean the station toward some genres on the same days every year, such as Christmas music from the first to the twenty-sixth of December. They favour those genres the way Lean toward does and never stop anything else playing, on every show or only the ones you pick. A lean you set by hand wins while it lasts, seasons on the same day add their genres together, and switching one off keeps it for next year.

## [0.108.1] — 2026-12-01

- Adding an authenticator app or a passkey now starts a fresh sign-in session for the page you added it from, as signing in again with a second factor already did. You stay signed in, and your other devices are not affected. If somebody had copied your session token before you added the second factor, that copy no longer works.

## [0.108.0] — 2026-12-01

- A bundled Billboard plugin offers the Billboard song charts: the Hot 100, the Global 200 and eight genre charts, each with its records' positions last week, peaks and weeks on the chart. Any week's edition can be read back to each chart's first, and it needs no account or API key. Billboard publishes no API, so the plugin reads billboard.com's chart pages, and it reports a page it can no longer read as a failure rather than an empty chart.
- A refill's chart share now finds a chart's name or genre in the brief only as words of their own, and its country code only when written in capitals, after every name and genre on the menu has had its chance. Before, a brief such as "an hour of country music" contained the letters of `US` and was answered from the first US chart on the menu, so a genre chart further down was never chosen.

## [0.107.0] — 2026-12-01

- The station now records what an admin does to somebody's account: changing their role, switching them off or back on, signing them out everywhere and resetting their second step. Each record says who did it, when, and from which address. Open a person under Settings, People to see it, under "Changed by an admin". Only admins can read it, and it is kept rather than swept with the activity feed. Nothing was recorded before this release, so the history starts empty.
- Claude, or any app connected to the station over MCP, can no longer delete or overwrite anything on its own say-so. Before an operation that removes or overwrites something (a character, an item in the running order, a record's audio), and before it stops the station or takes a presenter off the air, the station now asks you itself, in the app, naming what is about to run and what it was given, and runs it only if you say yes. Saying no, or not answering within two minutes, changes nothing. An app that cannot show you a question is refused those operations and pointed at the console. Reading and the station's other changes work as before. Apps that connect now hold a session with the station; when a restart or an update ends it, the station tells the app to start a new one.
- An admin who signs in with only a password (no authenticator app, passkey or linked sign-in provider) now sees a warning at the top of every console page, linking to Settings, Sign-in and security. It is a warning only: nothing is refused, and it goes away once something stronger is added.
- Signing out of the console now ends the sign-in on the station too, even when the console's hour-long access token has already run out. Before, the browser forgot its tokens and the station kept them valid for up to thirty days. Apps get `POST /auth/revoke`, which ends a sign-in from its refresh token, for the same reason. Installed apps keep signing out exactly as they do today until a release calls it.
- Anybody signed in can now see every device their account is signed in on, sign one of them out, or sign out everywhere but the device they are on (`GET /auth/sessions`, `DELETE /auth/sessions/{sessionToken}`, `POST /auth/sessions/sign-out-others`). Only your own sessions are listed or ended: a session that belongs to somebody else answers as though it did not exist.
- Settings, Sign-in and security has a new Signed-in devices card. It lists every browser and app your account is signed in on, with when and from where. You can sign any other device out, or sign out everywhere except the one you are using, which is handy after losing a phone or signing in on a borrowed computer.
- A signed-in console or app now holds an access token for an hour rather than thirty days. Sign-ins still last thirty days: every client refreshes the token when it runs out, so nobody is signed out. Apps connected over MCP refresh hourly in the same way. A token that leaks is worth an hour. Party guests keep a token for as long as their pass lasts, and re-entering a code no longer extends a sign-in past its thirty days.
- On the `full` image, the bundled database no longer uses a known password, and the station no longer runs its requests as the database's owner. A new install makes its own database password on its first boot and keeps it in `secrets/DATABASE_PASSWORD` under your data directory, beside the station's other keys, so back that directory up as before. On every start the station also gives its built-in `app_user` role a login and uses it for everything it does while running, which means a request cannot change the schema; migrations still run as the owner. An existing station needs nothing from you: it moves to `app_user` on its first start after this update and keeps the `deadair` password its database was created with. If the station cannot set up `app_user` it carries on as the owner, as before, and says why in the log.
- cross-spawn moves to 7.1.2 for a critical advisory: command injection when spawning a batch file on Windows. The station runs on Linux, so it was never reachable here.
- `parseFeed` now gives an item a `url`, and a feed a `homeUrl`, only when the feed's link is an absolute `http:` or `https:` address. A `javascript:`, `data:` or relative link is left off. The item's `id` is still taken from the link exactly as the feed wrote it, so no item the station already holds changes identity.
- A chat account that sends five wrong `/link` codes within ten minutes is told to wait, and its next attempts are not checked until then. Someone mistyping a code now and then is unaffected, and the account a code belongs to can still use it.
- Links the console draws from data it was handed (a news story's page, the source a fact or a pronunciation came from, a podcast episode's page, a release, a plugin's sign-in page) are now links only when they are ordinary web addresses. Anything else shows as plain text.
- The live input (the port a presenter's encoder connects to) no longer accepts a built-in placeholder password on a brand-new station before it has written its own configuration. Until the station has generated the live input's password, the port refuses every encoder.
- While apps may connect to the station over OAuth, the station now holds at most 500 apps that registered themselves at once and refuses further registrations past that: the app is told the station is not registering new apps right now (a 503), and the station logs a warning. To connect one anyway, register it by hand under Settings, Connected apps. Claude registers once per connection and an unused registration lapses after ninety days, so a station normally holds a handful. Apps an operator created by hand are not counted.
- The page the station shows for a moment after signing in through Google, Authelia or another identity provider now goes out with a content security policy that lets only its own redirect run. It used to have none, because it is served by the station's API rather than alongside the console.
- When a plugin reaches an address it found in data (a link in a feed item or a search result), the station now also refuses reserved and multicast addresses (192.0.0.0/24, 198.18.0.0/15, 224.0.0.0 and above, and IPv6 multicast), as it already refused private ones. Servers and speakers the operator configured or the station discovered are not affected.
- The station's audio routes (records, segments, stored audio and archive recordings) now hold an address with a percent-encoded character in it to the same check as any other: a signed link or a signed-in session. Before, encoding one character of the id slipped past the check, so anything that could reach the app directly, without the bundled nginx in front, could fetch a record with no sign-in at all. A station behind the bundled nginx was not exposed, since nginx decodes the address before passing it on.

## [0.106.3] — 2026-11-30

- Plan on the desk now takes a brief of up to 500 characters when it starts a new show. A brief longer than about 200 characters used to be refused, because the console sent it as the show's name as well, and a name is held to 200. The station now names a show started from a brief after the brief itself, cut at a word to fit.

## [0.106.2] — 2026-11-27

- The stream no longer fails to start in a browser that holds a lot of cookies for the station's address. The station's web server used to pass every cookie the browser sent on to Icecast, which drops any request whose headers come to more than about 4 KB, so the player got a 502 and stayed silent. Cookies set by other apps on the same hostname or its parent domain count towards that, which is why the same stream played in a fresh browser profile or a command-line client and not in an everyday browser. Icecast never reads a cookie, so none is sent to it now. Nothing changes for players that were already working.

## [0.106.1] — 2026-11-23

- Stopping or restarting the station now takes at most 30 seconds, whatever a part of it is stuck on, and a part that fails while shutting down is logged once instead of also being reported as one that ran out of time. An unexpected error in the moments before the station starts listening is now reported only in the container's own log, and no longer in `logs/`.

## [0.106.0] — 2026-11-23

- An app connected over MCP that searches the station's API with nothing in particular in mind now gets a map of it: every area (the running order, personas, playlists, playout and the rest) with how many operations each holds, instead of the first 25 operations in alphabetical order. It can then list one area, or narrow it with a few words.
- An app connected over MCP (Claude, say) now gets the names it most likely meant when it asks for an operation that does not exist, so a near miss like `list_album` costs it one corrected call rather than a fresh search. It also suggests only what the connection is allowed to use. `call_api` can now run up to five reads in one call, under `calls`, so a question like "what's on, what's next and what's queued" no longer takes a round trip for each part. A batch with anything that changes the station in it is refused before any of it runs, so every change is still confirmed on its own.

## [0.105.4] — 2026-11-22

- A talk break that says the record which just finished is "next" ("Ghost is next", "Madhouse is up next") is now refused before it airs, and the station's own phrasing takes its place. Until now the check that stops a break announcing the wrong record only read the cue when it came before the name ("next is Ghost"), so the presenter could introduce the previous song as the coming one.

## [0.105.3] — 2026-11-21

- The HLS output's segments are now kept in memory inside the container (`/dev/shm/streamhls`) instead of in `/data/streamhls`. Liquidsoap writes a segment every two seconds from the thread that keeps the station's audio on time, so a data volume that paused, as an Unraid user share does when the array is busy, paused the stream too: the log filled with "we must catchup" and, now and then, "Too much latency! Resetting active sources". The segments take a few megabytes of the 64 MB Docker gives every container there, so no `--shm-size` is needed. The small file that keeps segment numbering between restarts moves to `/data/streamstate/hls.json`. On the first start after upgrading, the station carries that numbering across and removes `/data/streamhls`, leaving the folder only if it holds something the station did not write. A container restart now empties the segments: anyone listening over HLS at that moment reconnects, as they already had to while the station restarted, and for the first few seconds after a restart a newly arriving player may be told a segment is missing and ask again. Nothing changes for the Icecast mounts or for anyone not using HLS.

## [0.105.2] — 2026-11-21

- The Last.fm plugin's settings no longer call its API key free. Since 1 December 2026 Last.fm only accepts a key whose account has a Last.fm Pro subscription, so the key field now says so. If your station uses Last.fm for tags, charts, similar artists or scrobbling and the account behind your key is not on Pro, all of those stop working until it is. Deezer and MusicBrainz still cover similar artists without it.
- A listener or console page that disconnects while the station is still checking who is asking (a tab closed, a page left before it finished loading, a poll replaced by a newer one) no longer leaves a "Cannot resolve from a disposed container" error and a 500 in the station's log. Nobody is waiting for the answer by then, so the request is dropped quietly.
- When a source of facts refuses its key, the station stops asking it. A refused Last.fm key used to cost a failed request, a warning in the log and a failure recorded against every artist, record and track the station looked up, on every pass; now the first refusal sets the plugin aside, and the plugin page and the check-up show why. Saving its settings brings it back at once, and the station also tries it again once a day, so a key that starts working again (a renewed Last.fm Pro subscription, say) recovers without a save. Everything it collected before stays in use. Last.fm's "suspended API key" is now reported as a key problem too, both while the station runs and on Test connection.
- Who sounds like whom now survives a source that stops answering. When a similarity source fails (Last.fm refusing a key that is not on Pro, from 1 December 2026, or a service that goes away), the station keeps the similar artists it named last time instead of losing them a week later. A new background walk also asks once about every artist in your library that the station has never looked up, most played first, so there is something to keep. On a large library the first walk takes a few hours, spread over quarter-hour runs, and after that it only looks up artists you add.
- Presenters in a production now remember what they said on air in the last hour, so a catchphrase they have already used stays spent in the next production. Until now that lookup failed every time and left "productions: could not read what a speaker said lately" in the station log, so productions were written without it.
- The nightly **Delete media files nothing points at** housekeeping job (off by default) no longer deletes the soundboard's sounds. It used to treat every pad as unused, so a station running a day or more past its last restart could lose its pads, and breaks that hit one aired their words alone. If you have that job switched on, press **Re-scan the library** on the Pads page, or restart the station, to bring back any pad it removed.
- The checks that confirm a fact or a presenter's note against its source now give the model enough room to finish thinking before it answers. With a reasoning model such as gemma4, about one claim in six was being thrown away unchecked, with "the verifier answered nothing" in the station log, so the station kept fewer facts about its records and its presenters than it should have.

## [0.105.1] — 2026-11-20

- An analyzer plugin can now report a record's `brightnessHz` (`TrackTimbre`), the median spectral centroid of its sounding audio. The station ranks it with the loudness as the record's energy; an analyzer that does not report it leaves that energy resting on loudness alone.
- The **Speakers** button in the Desk's on-air card no longer cuts the tops off its letters. It showed most in the Neon Transmitter theme.
- A show's editor has an Energy field: up to four stages the show moves through in order (calmer, middle, more energetic), shown in the summary beside the form. Clear the field and the show has no energy stages; dragging a show on the timetable keeps them.
- A show can now build up or wind down. Give a show energy stages under Energy in its editor, such as calmer, middle, more energetic, and each stretch of the show leans toward the calmer, middle or more energetic third of the records it is choosing between, measured from their audio. It is a lean, never a filter: every record can still air.
- A show's energy stages now reach the model too. On a show with a brief, the station tells the model which way the stretch leans and marks how energetic each record it is choosing between is, so a show built from its brief builds up or winds down as well as one the station fills itself. It is still a preference: the model is never told to refuse anything.
- New records are now measured for how bright they sound, the second half of a record's energy (the first is the loudness the station already measures). It costs a fraction of a second a record.
- A mix flow's Split can now split by measured energy: the calmest, middle or liveliest third of your library. Put a limit or a block behind a branch for a hard rule about energy, such as at most two of the liveliest records an hour. A record not measured yet goes down "everything else". If you run an older desktop app, update it before saving a show whose flow splits by energy.
- The station now measures your whole library once more, in the background, so every record gets a tempo and a brightness rather than only the ones added since those arrived. New records still go first, and every record keeps its cue points and level while it waits its turn. Expect it to take about two weeks on a library of 7,000 records, most of it the tempo; the analyzer runs at low priority throughout. If you run the analysis sidecar as its own container rather than in the single image, update it too, or its connection test will say it measures an older version.
- A record's page now shows how energetic it is against the rest of your library, from 0 to 100, beside its tempo, and how bright it sounds once that is measured. Until a record's brightness is measured its energy comes from its loudness alone, and the page says so.

## [0.105.0] — 2026-11-20

- A show on the timetable can now have a description for listeners: a sentence or two saying what the show is, written in the block's editor beside its name. The timetable and now playing carry it, Programme's Today strip shows it, and a schedule exported to a file keeps it. It is never read to the presenter or the model, and it is separate from the brief, which stays the presenter's and is never shown to listeners. Now playing shows the description while the block's own show is on, and not for a show put on air by hand under another name.

## [0.104.3] — 2026-11-19

- A library of more than 10,000 tracks now syncs in full. The catalog sync used to stop at the first 10,000 tracks a provider handed over, which for Navidrome is the start of the alphabet, so a large library only ever played records starting with a digit, an A or a B. A provider that keeps serving the same page is now caught on its second page and logged, rather than read two hundred times.

## [0.104.2] — 2026-11-18

- The speaker button in the Desk's on-air card now reads **Speakers**, or **2 speakers** while the station is playing on some. In the Neon Transmitter theme its old wording was cut off mid-word as "ON A SPEAK". A label that still doesn't fit, such as a longer word in another language, now ends in an ellipsis instead of being cut off.

## [0.104.1] — 2026-11-18

- The console's header fits on a 1440-pixel screen again. A long title on air used to push the clock and the menu off the right edge; now the on-air chip shortens the title instead. Below 1600 pixels **Jump to anything** is the search icon, so there is room for the title in the Neon theme as well.

## [0.104.0] — 2026-11-18

- Check-up opens with a tile for each section (on air, what needs you, plugins, the model, the disk, the loops, the library and the build), each showing its state at a glance and taking you to that section or to its own page. Settings now lays out one setting per row, with its label and help on the left and the control on the right, and saves from a bar that appears only once you have changed something, with a Discard button that puts the section back the way it was saved.
- The console's left-hand rail is gone, and its pages get the width back. Desk, Programme, Library and Voice are now tabs across the top, each with a count of everything waiting inside it, and the d, p, l and v keys still go to them. Check-up and Settings sit at the right of the header, beside a chip showing what is on air and how long it has left, which takes you back to the desk. Sign out has moved into the menu in the corner. Every destination's own tabs now show on a computer too, grouped under headings, with a badge on the tab that holds whatever needs you. Settings has its own column of sections, with a box to find one by name or by what it does.
- A show's mix flow is easier to read and to change. On the show's page it is now a list of its rules in the order a record meets them, with a split's branches indented under it and any promise last, and a Block's bands, a Limit share's percent and when a Require falls due can be changed right there. On the canvas, select a node for **Bypass**, which switches a rule off without deleting it (the station holds nothing for it and tells the model nothing about it until you switch it back on, when it counts the whole show so far again), **Take its wires off** and **Remove**. Add a rule by typing to search for it, by double-clicking empty canvas, or by dropping a wire on empty canvas to see only the rules it can join. The canvas also gains a heading, a minimap, three kinds of wire and a strip saying what is wrong, and **Use this flow** waits until nothing would stop the flow running, now catching wires that go round in a circle and rules nothing reaches.
- Voice, Characters is easier to scan. Characters are a grid of cards, each with its portrait or initials, its badges, two lines of who it is, its voice with a play button, and what it wrote, declined or failed in the last day. Chips narrow the roster to hosts, to callers and guests, or to the ones that spoke in the last 24 hours, and the host of the next scheduled block is badged Next. A strip at the top always says who is presenting, and the presenter name and story wait now open from its "Settings for presenters" button. Export all, Import and Restore built-ins are under More.
- A show now opens on a page of its own instead of a dialog over Programme, so it can be reloaded, linked to and left with the back button. Press a block on the Timetable, its pencil on Today or its row on Specials, or click an empty hour for a new one. The page is in parts (When, Who presents it, Music, What it says, Sound and Repeat rules) with a list of them down the side, and on a wide screen a card beside the form says how the show will sound as it stands. If you have changed something and not saved, leaving the page asks first; saving or deleting takes you back to the tab you came from. Programme's Today tab also gains the whole day on one line, with each show where it falls and a line at now, and the current hour drawn against the format clock: what has aired, what is still to come, and the minutes the clock's bands want.
- Library › Tracks opens a record in a drawer beside the list when you click its row: its copies, its measurement, when it has aired, your rating, a Request button that asks for it the way a listener would, and a link to the full record page. Each row now carries one readiness mark (Ready, Not measured or Suspended) instead of a badge per fact, and "Not fetched", which is how most of a library looks, is drawn as quiet text rather than in colour. Rating a record now also refreshes its own page.
- The desk is laid out in two columns. What is on air stays pinned on the left while you read the running order: the record, how far in it is, then Skip, Stop or Start, Go live and the speaker menu together, with the live input opening inside the same card. Keeping the station quiet is one control (As planned, Quiet 3, 10, Rest) that shows its countdown while a quiet spell runs, and Needs you sits underneath in a compact list. The running order on the right reads as a clock: each row says when it airs, every hour gets a heading, breaks show as small dots on the rail, and the last stop is when the order runs dry, with Extend beside it. A time marked with a + is the earliest a row can air, because something before it has no length the station could count.
- On a phone, the buttons at the top of a tab (Voice, Library, Check-up and Settings) now wrap onto a
  second line when they do not fit, instead of running off the right edge and making the whole page
  scroll sideways.
- On a phone, the More button on Voice, Characters is now just its icon, so New host no longer runs off the edge of the screen. A character's presenter name and its other kinds read clearly on Studio White, where they were nearly invisible.
- On a phone, Voice → Pronunciations and Voice → Subjects show each entry as a card with its buttons on
  it. The buttons to hear, edit, accept, turn down, restore or delete an entry used to sit past the
  right edge of the screen, where they could only be reached by scrolling the list sideways.

## [0.103.0] — 2026-11-17

- A show's mix flow can be drafted from its brief. Choose **Draft from the brief** on a block, and the station's model reads the brief and lays out the flow: bands kept off, genres held to a share or a number, records the show promises, and a question for the model where a genre cannot say which records are meant. Beside the canvas, each phrase of the brief is listed with what it became, and pointing at one lights its nodes. Where a phrase is unclear the draft asks, and answering drafts it again. Nothing is saved until you save the show. The models it uses are a new setting, **Models for drafting a show's mix flow**.

## [0.102.0] — 2026-11-17

- A rotation show can now have a mix flow drawn in the console: the show's editor, under Programme, has a Draw a mix flow button that opens a canvas for the show's music rules, saved with the show. Records run from Picks to On air through the nodes you add, such as Block bands, Split, Limit share, Limit count and Require, each with its settings inside it. The canvas marks anything that would stop the flow running, such as a branch that leads nowhere, and Remove it takes the flow off.
- A show can carry its own music rules, which the station follows on every record it picks for the show instead of hoping the model keeps count. The rules can keep named bands off the show, sort records by their band's main genre, the artist, the decade, the hour or how far into the show it is, cap a kind of record at a share of each hour or show or at a number, keep two of a kind from playing back to back, allow a bigger share after a given hour, and promise a record once the show is far enough in: one from a list, the one played longest ago first, or any record whose band's main genre matches. The model is told how much of each cap is left, so it stops suggesting records the station would turn down. A listener's request, and what a request show plays after one, is never held back by these rules and never counted against them. A rule can also ask the model a yes-or-no question about each record, such as whether a pop record is a sinful pop hit; each record is asked once in the background, and waits until the station next plans its music for its first answer. A new setting, off by default, lets a model name a main genre for bands that have none, so their records are sorted and counted too. For now the rules are set through the API (`mixFlow` on a schedule slot, or on a broadcast put on air by hand); an editor in the console is coming. The desktop app keeps a show's rules when it saves the show.

## [0.101.2] — 2026-11-16

- Listeners no longer fall further behind the console with every crossfade. The station's level follower let the
  crossfade read ahead of real time at each blended boundary, so over a day the audio on every mount and on HLS
  drifted minutes behind the titles, covers and timings the console shows, until Liquidsoap restarted. The follower
  now does the same job without that, and the gap stays at the crossfade's own few seconds.

## [0.101.1] — 2026-11-16

- Saving a stream setting can no longer leave the station off air behind a stream server that will not stop. The container restarts Icecast when its config changes, and an Icecast that closed its port but never exited used to be waited on for ever, with nothing else restarted or noticed until somebody killed it by hand. Icecast and the track shim are now stopped within ten seconds whatever they do, the way the audio chain already was, and the station comes back on its own.

## [0.101.0] — 2026-11-13

- The band editor on the schedule page has an "On the dot" switch for a band at a time of day, which makes it a hard marker, and the clock list tags a hard band "on the dot".
- A rule on the format clock at a time of day can now be switched to On the dot, and it then airs exactly at its time instead of when the record playing at that time finishes. When the music runs late, that record is faded out over about three seconds to end on the time, by at most "Seconds a hard marker may cut" (two minutes). When the music runs early, the station waits for the time rather than airing ahead of it, playing a recording of kind `bed` and fading it out on the time, for at most "Seconds a hard marker may wait" (a minute) and only with a bed half a minute longer than the wait. Both settings are under Settings, Breaks, and zero switches either half off. Where it could do either it takes whichever moves the music less; where it can do neither the rule airs late, as before, and the log says why. Clock files carry the switch.
- The format clock's description no longer says a record is never cut off mid-way, since a band set to On the dot can fade one out to start on time.

## [0.100.0] — 2026-11-13

- The library has a `bed` kind for music beds: recordings that run under a break rather than airing as one. A bed comes in through the same doors as any recording (the `bed/` inbox folder, an upload, an address) and is scoped to shows with the same picker, but it is never offered on the format clock and a band can never draw one as a break. The upload card says what a bed is for when that kind is chosen.
- A break the station writes can now air over its show's music bed. Nothing changes until the library holds a recording of kind `bed`, and a show can keep its breaks dry from the Sound section of its editor. When a break is planned, the station picks a bed for it: one scoped to the show or its presenter first, otherwise one scoped to nobody, never another show's. The render lays the finished words over that bed, starting a moment before the first word and fading out after the last, at `render.bedLevelDb` under the voice (eighteen by default, judged from the bed's measured loudness). A break with a bed is never talked over a record. With no bed, no mixer, or anything going wrong, the break airs as words exactly as before.
- A chart entry can carry the record's position in the edition before (`lastWeek`), on the plugin SDK's `ChartEntry`, the `ChartRecord` contract and the placing a chart pick carries into the running order. The station's own Top 40 fills it, and a chart plugin may. On a chart show the presenter is told how the record moved from its two positions alone ("up from number 12 on the chart before"), never the distance between them, and the break guard counts last week's position as a figure the break was shown.
- A festival show's talk breaks may talk about the festival: its name, its dates said as dates, where it is, who headlines, and the day an act on the record either side plays, all from what the station holds, and only while the festival is still to come or on when the break is heard. A sentence naming the festival with a date that is not one of its days, or putting an artist on its bill who is not on it, is refused and the break asked again.
- Programme has a Festivals tab: add a festival with its dates, where it is and its bill (headliners in their own box, one act per line, and an act's day after a comma), and see whether each is still to come, on now or over. A block's editor has a "Built around a festival" picker, which offers the festivals still to come and keeps one a block already names.
- A festival can be looked up by name before it is added. A concert plugin may now list festivals (`findFestivals`, optional), the bundled Ticketmaster plugin does, `GET /festivals/lookup` asks every plugin that can, and the console's festival form has a "Look it up" box that fills the form from a listing. The festival is kept as the operator saves it, with where it came from noted and never read again.
- A show built around a festival plays the acts on its bill, the ones played least recently first and headliners no more than anybody else, including acts your library does not hold yet. How much of each hour comes from the bill is the rotation setting "How much of a festival show comes from the festival's bill" (`rotation.festivalMix`, 60% by default, 0 turns it off); the rest of the hour follows the show's own brief.
- A schedule slot can name the festival it is built around (`festivalId`), and a broadcast put on air can name one too. The festival rides the show's rules, so applying a slot that gained or lost one changes the show on air, and a festival that is removed clears the slots naming it. A schedule file never carries one. The web console and the desktop app keep a slot's festival when they save it.
- The station keeps festivals: a name, the first and last day, where it is, and who is on the bill, with each act's day and whether they headline when the bill says. `GET`, `POST`, `PUT` and `DELETE /festivals` read and write them, and each answers whether a festival is still to come, on now or over on the station's calendar.
- A mixer can lay a music bed under a join. `AudioJoin.bed` names a sound that runs under every part, from `leadMs` before the first word to `tailMs` after the last, at `gainDb`; the analysis sidecar loops a bed shorter than the words (with a short crossfade at each seam), cuts one that is longer, and fades it in and out across its edges. A join that sends no bed is unchanged, byte for byte.
- A show can keep its breaks dry, and its edit form shows its own sound. A schedule slot and a broadcast put on air by hand take `beds`: absent or true airs the station's written breaks over a music bed wherever the library has one for the show, false keeps them dry, and a rewrite that leaves it out keeps what the slot had, so an older app editing a show cannot turn its beds back on. The slot editor has a Sound section with that switch and a picker each for the jingles, idents and music beds that are the show's own, which sets each recording's scope as it is chosen.
- On a countdown of the station's own chart, the presenter is told why each record is there: how many times it aired on the station and how many times listeners asked for it over the time the chart covers, and whether the station likes it. A zero is left out. Only the station's own chart can say this: the same field is removed from anything a chart plugin answers, and the break guard counts the two figures as ones the break was shown.
- The station has charts of its own beside every chart plugin's: a weekly Top 40 (`station:top-40`) and its Favourites (`station:favourites`), both named after the station. The Top 40 covers the last complete Monday-to-Sunday week in the station's time zone. A record scores a point for each time it aired, three for each listener request made for it and one off for each skip, and a record the station likes gets half as much again. Disliked and suspended records never chart, and a record needs two points to place. Each entry's peak and weeks on the chart are worked out from the year before it. The Favourites ranks the liked records over the last year. Both are on the chart menu, so a schedule slot naming one and played as a countdown airs the station's own countdown. Play history and skips are now kept for 400 days rather than 120, so a year of weeks can be ranked. The rotation still reads only the last 120 days, so deep cuts and the smart shuffle behave as before.

## [0.99.0] — 2026-11-13

- A schedule block that plays a playlist can play it in a shuffled order. Switch on **Shuffle the playlist** in the slot editor, beside the resume switch. Each time the block opens, the station draws a fresh order for the playlist, rather than playing it in the order the provider lists it. The records are the same; only the order changes. A shuffled slot does not pick its playlist up where it left off, and a takeover that ends inside the block draws the order again.
- A changeover no longer thanks the station's own host for a show they never presented. When the host of the show that just ended has been deleted by the time the changeover is written, the break now thanks nobody by name, as it already did for a co-host the roster no longer has.
- The MCP endpoint's HTTP layer moves to hono 4.13.18 and @hono/node-server 2.1.8 for seven security advisories, among them middleware skipped on some paths and a crash on a reset socket during a WebSocket upgrade.

## [0.98.1] — 2026-11-12

- A listener no longer ends up far behind the Desk after the audio chain stalls. When something held Liquidsoap's streaming loop, it used to produce everything it had missed (up to a minute of it) as one burst afterwards, and every player that received the burst stayed that far behind for the rest of the session, hearing the previous record while the Desk named the next. A stall longer than eight seconds is now dropped instead: it is heard once as a gap and the stream comes back in step. `CLOCK_MAX_LATENCY_S` moves the threshold.

## [0.98.0] — 2026-11-12

- A band on the format clock can now ask for `trivia`: one fact about the music the station plays, passed on between records. Every fact comes from what the station already knows about its records, each with the published passage that supports it, never from a model's memory. Only music the station has played is used, nothing the operator has disliked or suspended, and the same fact is not offered twice in a week. Without a model the station reads the fact out inside its own phrasings, which are under Voice, Phrasings as "How the station passes on a piece of trivia"; with one, the presenter picks one of six and says it in their own voice, and an answer naming a year the station was never given is declined.
- A show with a period (an '80s show, say) no longer loses most of each refill to records outside it. The lists of an artist's top tracks the station picks from carry no release year, so every record on them passed as undated until the very last check, which then found the catalog's copy dated after the period and dropped it. Those records are now dated by the catalog copy the station would play, before anything is chosen, so a record outside the period is passed over and another is picked in its place.

## [0.97.5] — 2026-11-11

- A refill that adds only a record or two no longer holds the next one off for thirteen minutes. The wait was cleared only once the running order was back to eight records, so when the rotation had little left to choose from, the couple of records a refill found ran out first and the station went quiet until the wait expired. The station now asks again as soon as a refill lands and the order is still short.
- The holding message a listener hears while the station fetches its first records is now spoken in the current presenter's voice. The station treated any warm-up it had ever rendered as a recording, so the first one it made was replayed on every later wait, in whatever voice the presenter had that day and in every other presenter's hour too. Only warm-ups an operator recorded are replayed now; otherwise the station writes and speaks a fresh one.

## [0.97.4] — 2026-11-11

- A talk break that back-announces a record is no longer told what the record is about when the break before it already introduced that record by name. Handed the same subject twice, the presenter said it twice, nine minutes apart and in different words, which the repeat check cannot catch.

## [0.97.3] — 2026-11-11

- A station coming back on air after nobody was listening starts on the record the console shows, instead of first playing up to twelve seconds of the record the last listener left on (and any talk-over that was speaking then), with their titles on the mount. Liquidsoap now plays out what the crossfade and the voice were holding, unheard, as soon as the station stands down.

## [0.97.2] — 2026-11-09

- The weather no longer hands the model a "feels like" that only repeats the temperature, which a German station aired as "8 Grad, und das fühlt sich ebenso, wie 8 Grad fühlen". A day with no chance of rain is now given as "no rain expected" rather than "0% chance of rain", which came out as "aber leider keine Regenwahrscheinlichkeit".

## [0.97.1] — 2026-11-08

- A German station's weather breaks are refused for a figure said in words that the reading never had ("zwanzig Kilometer pro Stunde" off a wind of 12), and "minus" before a German figure is read as its sign. True figures in words ("minus fünf Grad", "zwölf Kilometer pro Stunde", "drei bis elf Grad") still pass, and a number word that is not a measurement ("in drei Stunden", "Platz eins") is left alone.
- On a station that broadcasts in a language other than English, the weather break now says every temperature with its unit. The model was handed bare figures with the unit named once, and in German it copied them bare: "Es sind -5." and "a high of minus two" with no "Grad". English stations are unchanged.

## [0.97.0] — 2026-11-07

- A recording in the library (an ident, a jingle, a sponsor spot) can be scoped to shows, to presenters, or to both. A show draws its own recordings ahead of the station-wide ones and never airs another show's, and a recording scoped to a presenter follows them onto any show. Recordings with no scope air on every show, as they always have. Scope one from the Segments page, or with `PUT /segments/{id}/scope`.
- A timed talk direction. The operator types a line for the presenters ("it's Sam's birthday tonight", "we're snowed in, keep it cosy") and how many hours it lasts, from 1 to 24, on the console's Leans and rules tab, at `/direction`, or through the new MCP tools. Until it ends, talk breaks, changeovers and banter between co-hosts hear it as a lean, checked against when each one airs. News, the weather, the date, jingles and calls never hear it. It is never stated as fact or read out: a script that copies six words of it in a row is asked again, and one that names its subject is not. Breaks already written are not rewritten when it is set or cleared.
- A weather plugin can answer with an hourly outlook. `WeatherQuery.hours` asks for the next that-many hours and `WeatherReading.hours` carries a row per period the service forecasts, each starting at `at`, an ISO-8601 instant with the place's own offset.
- The weather plugin answers with an hourly outlook when one is asked for. Open-Meteo reads it in the same request as the current conditions and the days, the National Weather Service reads it out of the hourly forecast it already fetched for the current hour, and OpenWeatherMap reads it from the free three-hourly forecast, one request feeding both the days and the hours.
- The station can say what the next few hours hold: "rain likely in about three hours, a 60% chance", "down to 4 degrees Celsius by midnight". Every distance is measured from when the break airs rather than from when the reading was fetched. Precipitation is "likely", with its figure, only at 50% or more, a possibility without one from 30%, and not mentioned below that. A temperature is mentioned only for a swing of 5°C or 8°F, and always with its unit.
- A batch enrichment answer can now say a ref was not answered. `enrichTracks` entries may be `unanswered(reason)`, which the station files as a failure and asks again within the hour, where `{}` still means "not found" and is believed for a week. MusicBrainz uses it for a track whose lookup failed or that the call ran out of time to reach, so an upstream blip no longer holds a record's details back for seven days. Its album lookup now fails, rather than answering without the label and cover for ninety days, when the release request for the label fails.
- A record fetched ahead of its slot is now measured as soon as its audio arrives, instead of waiting for the hourly measurement pass, so one cached in the hour before it airs is levelled and trimmed rather than going out at its raw level. The new `catalog.analyze_track` job runs one at a time, skips a record that is already measured, and sends nothing when no analyzer is in use. Every measurement, from the hourly pass or the new job, now counts against `analysis.concurrency` together, so the setting holds across both. The hourly pass stays as the backfill for the rest of the library.
- A weather break no longer repeats what the last weather break about the same place said of the next few hours. Rain that has moved by an hour or less is the same news and is left out; rain that moved further, or a different forecast, is said.

## [0.96.5] — 2026-11-07

- A mainly clear sky is clear. Open-Meteo's code 1 ("mainly clear") was reported as cloudy, so the weather writer was told "cloudy" and "mainly clear" in the same reading; OpenWeatherMap's "few clouds" had the same mapping. Both now read as clear, as the National Weather Service's few clouds already did.

## [0.96.4] — 2026-11-07

- Sharing one line of a banter or a phone-in now sends the whole conversation. The share button on a row of what the station said used to send only that presenter's turn, because each turn is written separately. Once the turns have been joined into the one file that aired, sharing any of them sends that file. Before then, the single turn is still shared.

## [0.96.3] — 2026-11-07

- Presenters are told about the phrases they keep repeating, not only single words. A presenter who said "dig this" or "real gone" in nearly every break was never warned, because short words were skipped and a two-word tic could only be named as two loose words. Worn two-word phrases are now named whole.

  A presenter's first hour in the chair is checked too. The worn-words line read only their own recent breaks whenever there were any, and with fewer than three it named nothing. It now reads the station's recent breaks until the presenter's own are enough to judge.

  With the weather offered in talk breaks, a talk break within half an hour of the weather break is no longer handed the reading, so the station stops saying the same temperature and wind twice in a few minutes.
- Read one news story once when two newsrooms headline it differently. A bulletin taking turns between feeds read the BBC's and PBS's versions of the same event one after the other, because only an identical headline counted as the same story. A bulletin now recognises one event from the names and distinctive words two wordings share, and reads the version from the feed that comes first in the station's order. The station also remembers what each story it read was about, across restarts, so a later bulletin, a breaking bulletin or the breaking-news watch passes over a story it has already read under another newsroom's headline.
- The speech server inside the `latest` and `full` images can be left off with `BUNDLED_TTS=off`, for an operator who already runs a speech server elsewhere and has pointed the speech plugin at it. The database and cache on `full` are unaffected, and `on` (the default) starts it again with the same voices.

## [0.96.2] — 2026-11-07

- OpenAI's newer models no longer fail every capped call with "Unsupported parameter: 'max_tokens'". When a model refuses `max_tokens` and asks for `max_completion_tokens`, the request is sent again under the new name, and that model's later calls use it from the start. Local servers that only know `max_tokens` are sent exactly what they were before.

## [0.96.1] — 2026-11-06

- Show links said over a record in the as-run log. A link talked over a record's intro or ending was never handed to the player as an item of its own, so the log never saw it and a morning of talk-ups read as records back to back with nothing said. Each one now appears as a break, with its own start and end inside the record it was said over.
- Say when a listener request takes a break's place, and stop writing that break again. The break that made way was dropped with no trace beyond the request being placed, and the station then had the model write it again and spoke it again for a slot it would never air in. The station now logs it and reports it in the activity feed, and only breaks that can still air are rewritten.
- Stop presenters sighing or laughing in nearly every break. A reaction is no longer offered while either of the presenter's last two breaks of the same kind already had one, so it lands in at most one break in three, and a talk break drops a reaction it was not offered instead of performing it anyway. Most presenters had been reaching for one in well over half their breaks, usually back to back.
- Record a link spoken over the end of a record as aired. Since the voice clock started following the record listeners hear, such a link fires a few seconds after the queue moves on to the next record, and the running order had already written it off as passed over by then. The order now waits for the mixer to say what became of it, and the mixer names the record its cue belongs to so the answer can be matched.
- Stop weather breaks describing two skies at once. The reading handed to the presenter now marks the current conditions as now and every day's line as a forecast, and says a forecast is to be said as what the day holds: a morning break had said "Atlanta's got a clear sky" and then "Today's overcast", reading the day's summary as the present.

## [0.96.0] — 2026-11-06

- The MusicBrainz and ListenBrainz plugin can name records in a style, such as synthwave, from what ListenBrainz's listeners have tagged, with no token. A new setting, "How well known records found by style are", sets how far down the popularity list it may reach. Nothing in the station asks for these records yet.
- A plugin with the `similarity` capability can now name records in a style by its tags through an optional `tracksForTags`, asked with a `TagQuery` (the tags, and whether a record needs all of them or any one). No plugin implements it yet and nothing in the station asks for it, so nothing on air changes.
- When a similarity source can name records by tag, the model's music search takes a style as `tags` and finds records in it at the providers, not only songs with the word in their title. A record the station does not own is offered only after a provider is found to carry it, at most eight per search, so every result stays one the station can play. The refill prompt tells the model to use it only on a station where it works.
- The station can ask its similarity sources for records in a style by its tags, and holds each answer for half an hour so a genre hour asks a source once or twice rather than on every refill. Nothing uses the answer yet, so nothing on air changes.
- When a genre steer names a genre that nothing is tagged with, such as a misspelling, the activity feed now says so once, instead of the steer quietly reaching only the records the library already holds.
- While a genre steer is set, a share of each refill (a quarter by default, "How much of each batch comes from records in the steered genres" in Settings, Rotation) now comes from records other listeners have tagged with the steered genres, including ones the library does not hold. Before, a steer only leaned toward records the station already owned unless a model was naming artists. Each record is still judged by every rule before it can air.

## [0.95.3] — 2026-11-06

- Stop presenters reading the length of an intro or an ending out on air. The offer to talk over a record's intro or outro now gives the writer a word count and no seconds, and says the timing is not something to mention: breaks had been opening with lines like "Nine seconds of that Judas Priest track is tailing off".

## [0.95.2] — 2026-11-05

- A link talked over a record's intro starts when listeners actually hear that record, not when the player first reads it. Over a long session those two drifted apart by as much as 12 seconds, so a link timed correctly against the next record could be heard over the end of the record before it.

## [0.95.1] — 2026-11-05

- A break that is written again no longer sees its own earlier words as something the station said. Rewriting a news or weather break could hand the model its previous attempt, so the record that attempt named (one that had since left the running order) came back in the new words. A bulletin is also no longer asked to hand back to "the record coming up" when it was given none, which pushed a model to borrow a record from earlier breaks.
- A news, weather or welcome break written by the model is now refused when it hands over to a record it was not given, such as one an earlier break named. The station's check on "coming up next" only knew which record a break was shown, so a break that named a different one went to air. A record counts as named only when both its title and its artist are said, and a record the bulletin's own stories are about is never refused.

## [0.95.0] — 2026-11-05

- Add `POST /personas/{id}/rewrite`, which rewrites a character's speech rules, sample lines, signature words, catchphrases, banned wording and phrasings in the station's language and hands the sheet back unsaved, the way generating a character does. A character already in the station's language is refused with a 409.
- A character now records the language its sheet is written in, as `sheetLanguage`. Characters that already exist, the built-in ones included, are English. A new character takes the station's language unless it names one, and saving a character without the field keeps what it had. Nothing on air changes yet.
- Stop refusing breaks as out of character for missing a character's signature words when the character's sheet is in a different language from the station. A break can still be refused for copying a sample line or reusing a catchphrase.
- Add a setting for how hard the character model thinks, under the language model settings. It defaults to A little, as before. Set it to Not at all for a model that thinks until it runs out of room and writes nothing when you generate a character or rewrite one in the station's language.
- The character editor can rewrite a character's wording in the station's language. When a sheet is in a different language from the station, the warning offers a "Rewrite in" button that fills in the speech rules, sample lines, signature words, catchphrases, banned wording and phrasings in the station's language. Nothing is saved until you press Save.
- The character editor has a Sheet language field, and warns when a character's sheet is in a different language from the station's broadcast language, since the presenter is then told only who the character is.
- Keep a character's English wording out of breaks on a station that broadcasts in another language. Where a character's sheet is in a different language from the station, the model is shown who the character is but not its sample lines, catchphrases, signature words or speech rules, and its phrasings are not used as a fallback. Write the character's sheet in the station's language, and set its language to match, to get its own wording back.

## [0.94.0] — 2026-11-05

- Lean the model toward the artists the operator played at Spotify in the last few days, a little more strongly than the ones they play most over weeks and still less than anything they rated. Records the station aired itself are left out of that first, and the station logs which ones it left out.
- A link talked up over a record's intro no longer starts while the record before it is still being sung under that intro. When two records blend, the station now waits for the outgoing record's last sung word before the presenter starts, and airs the link in the gap when it no longer fits before the next record's singing.

## [0.93.0] — 2026-11-05

- A plugin with the `profile` capability can now report what its account played recently through an optional `getRecentPlays`. Spotify implements it, and nothing in the station reads it yet.
- Ask Spotify for what the account played recently and stop asking for its email address. A connection made before this keeps working, and its connection test says to reconnect once to allow the new read.
- The station can read what the operator played in the last few days from any provider that reports it, leaving out what the station aired itself. Nothing uses the read yet, so nothing on air changes.

## [0.92.2] — 2026-11-05

- Drop fewer breaks for arriving early on a station that doesn't broadcast in English. The station can't read whether those breaks named the time, so it now lets them air up to 15 minutes ahead of the time they were offered instead of dropping them.

## [0.92.1] — 2026-11-05

- Let what the operator plays at Spotify reach a refill programmed from a shortlist, which is any refill whose brief names its acts. Records by those artists are marked on the list, as a tie-breaker between records that suit the brief equally.

## [0.92.0] — 2026-11-05

- Lean the model's choices toward the artists and styles the operator plays most at Spotify, read through a new optional `profile` plugin capability. It counts for less than a rating, a dislike still wins, a presenter is told never to mention it on air, and a setting turns it off. Spotify is asked a few times a day, with no reconnect needed.

## [0.91.0] — 2026-11-05

- Offer the Spotify account's top tracks over three time ranges and its saved tracks as four extra playlists, so they reach the library, the Library page and Air this playlist the way any playlist does. They need no reconnect: the connection already holds both permissions.

## [0.90.5] — 2026-11-05

- Restart the audio chain when Icecast has had no source on the mount for ninety seconds. A Liquidsoap whose output had stopped while its control API went on answering used to leave the station off air, with nobody able to connect, until somebody restarted it by hand.

## [0.90.4] — 2026-11-04

- The analysis sidecar moves to torch and torchaudio 2.10.0 for a security advisory on loading checkpoint files. The beat tracker's beats and downbeats came out the same as on 2.9.1.
- Stop refusing true weather figures: a range such as "3-5 degrees" is no longer read as -5, and "minus 5" or "5 below" now matches a reading of -5. An English break also has its sign held to the reading when it says it in words, so "minus 5" on a reading of 5 is refused. Outside English the word for minus is not read, so a figure with no sign in its digits matches either side of zero.

## [0.90.3] — 2026-11-04

- **A character's card can say how its breaks are doing.** "How it is doing" in a persona's menu shows the last thirty days per kind of break: written, refused and failed, what you liked and disliked, and why answers were refused, most common first. It is for tuning a sheet by hand, and nothing acts on it. The figures come from `GET /scripts/performance`.
- **Navidrome's library can leave out a folder.** Library folders in the plugin's settings lists the server's music folders, and the library and searches then come only from the ones ticked, so an audiobook shelf can stay out. Empty means all of them, as before, and a playlist you made still brings in whatever is on it.
- **A break can be rated from the Desk.** A break on the running order with written words now has the same three-way rating as the Voice page's history, in the column records use, so the words can be judged while they are still in the operator's ear. It rates the newest written attempt, which is the one that airs. The order's items carry `scriptId` and `scriptRating`.
- **The players the station will not serve are now refused on the mounts too.** The list that kept a program off the HLS playlists (Players the station will not serve, Settings, Stream) now also drops matching clients from the Icecast mounts and leaves them out of the audience, so one cannot hold a station that airs only for listeners on air for nobody. Needs Icecast 2.5, and a mount whose client list cannot be read counts everybody on it.
- **Trends says how long the voice takes and how often it fails.** The voice section now shows the mean time to speak and the failures, overall and per engine, timed from the request to the audio being stored. Waiting for a turn at the speech engine does not count.

## [0.90.2] — 2026-11-04

- **A format clock can move to another station as a file.** The format clock has Export and Import, and Import shows what a file would add before anything is written. Bands go after your own, switched off, so your clock stays as it is until you turn one on. A band brings the subject it needs with it, and one this station already has keeps its own label and settings.
- **A schedule can move to another station as a file.** The week view has Export and Import, and Import shows what a file would add, including which shows would clash with yours, before anything is written. Shows arrive switched off, so your schedule stays as it is until you turn one on. Hosts are matched by key and station playlists by name, and anything that does not match here is cleared and reported.
- **A slot on the schedule can be switched off without losing it.** A switch in the slot editor takes a show off the air and off the timetable, and leaves it in a Switched off list under the week. Turning it back on checks it against what else is on at that time. Apps that know nothing of the switch simply do not see those slots.
- **A station's subjects can move to another station as a file.** Subjects under Voice has Export and Import, and Import shows what a file would add, leave alone and leave out before anything is written. An import only adds: a subject this station already has, by kind and key, keeps its own label and settings.

## [0.90.1] — 2026-11-04

- **Measuring a long record takes about a third of the memory.** The analysis sidecar now peaks at about 350 MB on a five-minute record, 730 MB on sixteen minutes and 1.2 GB at the thirty-minute limit, down from 770 MB, 2.3 GB and 4 GB. Cue points and loudness figures are unchanged. A thirty-minute record used to be able to get a 3 GiB container killed, which would have taken the station off air.
- A measurement stays readable after the analysis schema moves on, so a later re-measure will not cost any record its cue points or levelling while it runs.
- The image now carries the weights for the analysis sidecar's beat tracker, which adds about 80 MB. Nothing uses them yet.
- New records are now measured for tempo, how far to trust it, and where each bar starts. Nothing on air uses these yet. `ANALYSIS_BEATS=off` leaves the beat tracker out on a machine short of memory.
- Re-measuring a record can no longer cost it its cue points or level: if the new measurement fails or only covers part of the file, the old one stays. New records are now measured ahead of any re-measuring.
- A record's page now shows its measured tempo and how sure the station is of it.

## [0.90.0] — 2026-11-03

- **A special can come round by a rule instead of on dates.** `recurrence` on a schedule slot takes the same rules an occasion does (a fixed date, the nth weekday of a month, days from Easter, a date in the Hebrew or Islamic calendar, or a list), runs the show on each day the rule falls on the station's calendar, and answers `nextDate`. Two specials are refused if they would ever be on at once in the next forty years, and the refusal says when. A client that does not know about rules cannot wipe one by saving the slot, since a rewrite naming neither dates nor a rule keeps it.
- **A special can be set to come round by itself.** The special's editor now asks whether it runs on dates or by a rule, with the same rules as the Occasions tab, so a Halloween night or a Thanksgiving show needs setting up once.
- The Specials tab lists a special that comes round by a rule, with the date it next runs and what the rule is, and the timetable treats it as the special it is when a block is dragged.
- **An occasion can lean the station into a mood.** On a day an operator gives a mood to, the records lean that way and the presenter hears of it, whenever the show on air names no mood of its own. A show's own moods always win, and a mood the show steers away from is never leaned into. The occasions the station starts with name no mood, so nothing changes until one is given.
- **Occasions can move between stations as a file.** Export on the Occasions tab saves the list, and Import adds one, showing first what it holds, what you already have and anything the station can't use. What it adds starts switched off, and nothing you already have is changed. This is how a country's holidays, or dates no rule can work out such as Lunar New Year, reach a station without a release.
- **The station can work out when a holiday falls.** A rule can name a fixed date, a weekday of a month such as the fourth Thursday of November, a number of days from Easter, a date in the Hebrew or Islamic calendar, or a list of dates. Nothing reads these yet, so nothing changes on air.
- **Occasions can be read and written through the API.** `GET` and `POST /occasions`, `PUT /occasions/order`, and `PUT` and `DELETE /occasions/{id}`. Each one says when it next falls, and a rule that could never fall, such as the 31st of June, is refused with the reason.
- **Occasions has its own tab on the Programme page.** Switch a day on or off, give it a mood, put the list in order, and add your own by date, by weekday, by days from Easter, in the Hebrew or Islamic calendar, or as a list of dates. Each one says when it next falls.
- **The station keeps a list of occasions.** It starts with New Year, Valentine's Day, St Patrick's Day, Easter, Halloween and Christmas switched on, and others that belong to a country or a faith, such as Thanksgiving and Rosh Hashanah, switched off. Nothing reads the list yet, so nothing changes on air.
- **Presenters know what day it is.** On New Year's Day, Valentine's Day, St Patrick's Day, Easter Sunday, Halloween, Christmas Eve, Christmas Day and New Year's Eve, a presenter is told what the day is and asked not to go on about it. A phrasing can say it with `{{occasion}}`. A break told the day is rewritten rather than aired if it slides past midnight. With the setting that talks over the end of a record on, a model's links air in the gap on these days, because a link held to the day is never moved earlier.
- The schedule's resolver and its overlap check can read a special whose day comes from a rule rather than a range of dates. Nothing can store one yet, so nothing changes on the air.

## [0.89.6] — 2026-11-03

- **Web search keeps a key per engine.** Brave and Tavily shared one stored API key, so saving the form with only the engine changed sent one company's key to the other. Each engine now has its own box and is only ever sent its own key. Choosing a keyed engine with no key of its own is refused on save, and switching away and back needs nothing retyped. An existing key moves to the engine the station is on when it updates. A key left over on a station running SearXNG is deleted, because nothing says whose it is, so enter it again if you go back to a keyed engine.
- A presenter never says half a sentence because the model ran out of room. An answer that reaches its token ceiling now keeps only the sentences it finished, and one that finished too little is refused so the station says something whole instead. `wholeSentencesOf` joins the plugin SDK's text helpers.

## [0.89.5] — 2026-11-03

- **Blend one record into the next** works again. For some time the station decided each blend before it knew what followed, so every boundary was a hard join with the setting on. A station that has blending on, which is the default, will start blending after this update. Turn it off under Settings to keep hard joins.

## [0.89.4] — 2026-11-03

- A new setting, **Hand the bass over in a blend**, makes a blend of three seconds or more thin out the record that is ending and swap the two basslines rather than playing them on top of each other. It is off by default.

## [0.89.3] — 2026-11-03

- The Kokoro plugin now works with OpenAI-compatible speech servers that have no voice list, such as Ollama: Test connection and quarantine recovery ask `/models` instead of failing, Ollama's voices appear in the settings form, and a refused request says what the server objected to.

## [0.89.2] — 2026-11-02

- Deleting a persona's note or story, or removing its picture, now asks first, because none of them can be brought back.
- Deleting a sound, a sound set or a recording now shows that it is working, and says why when it fails, instead of leaving the dialog open with no explanation.
- The desk now says so when a hold or an air-mode change fails, and when what the station is playing cannot be read, rather than showing nothing or loading for ever.
- Rows that open on a click can now be reached from the keyboard, the presenter badge opens its menu from the keyboard, and the inputs that had no name now have one.
- The slot, band, break-kind and subject editors no longer lose an edit to a stray click outside them, or to Escape once something has changed.
- Tidied console wording so that a control and its tooltip or dialog use the same word for the same action.
- Settings and Voice now group their sections under headings in the rail, and Appearance and Languages sit together at the end of Settings.
- A refetch that fails no longer blanks the page. The soundboard, a settings form, a record or plugin's own page, the traces, the logs, the releases and the rest keep what they were showing under the alert, and a list that could not be read at all no longer reads as an empty one.
- Writes that failed with nothing on screen now say so: soundboard changes, provider choices, pronunciations, ratings and suspensions. A failed read of the subjects list no longer looks like an empty list, and accepting a pronunciation marks only its own row as busy.

## [0.89.1] — 2026-11-02

- Stop refusing a weather break, a bulletin or a welcome for the name of the record it hands over to, and read a "ft." credit said as "featuring" as naming that record. Widen the millennium host's words so "this disc's" and "where a song goes" count as his.

## [0.89.0] — 2026-11-02

- Read the explicit marking Navidrome reports, so the advisory setting applies to a local library's tagged files.
- Find a record asked for as "title by artist", which a request search used to answer with nothing.

## [0.88.2] — 2026-11-02

- Stop signing out an app or a console session when it repeats a token refresh within thirty seconds, which clients sharing one connector can do by accident.
- Log why the OAuth token endpoint refused a request, so a connector that has lost its session shows up in the station's log.

## [0.88.1] — 2026-11-01

- Read each plugin's secret field through `host.secrets`, so a saved Ticketmaster key, OpenWeatherMap key or MusicKit private key is actually used.

## [0.88.0] — 2026-11-01

- Add a `concerts` plugin capability, and a bundled Ticketmaster plugin that answers it with an artist's upcoming shows near the station.
- A show can opt in to its host mentioning upcoming local concerts, with a new `concerts` field on schedule slots and on putting a broadcast on air.
- On a show that asks for it, a talk break can mention the next local date of the artist either side of it, and a break announcing a show it was not handed is refused and written again.

## [0.87.8] — 2026-10-31

- Presenters no longer say a song came from a best-of or a various-artists compilation. An album that is evidently a collection is left out of what a break is told about the record.
- A model that says reasoning is mandatory and cannot be disabled now gets the same step down to `minimal` as any other refused `none`, instead of failing the call and being marked down.
- A listener joining the Opus mount after an idle spell starts at the live edge instead of tens of seconds behind it, because the mount now encodes at a constant bitrate and its burst stays half a second long.
- Presenters say amounts in pounds and euros the way they say dollars, and clock times such as 8pm, 8:30pm and 8 p.m. as times.
- A session now ends only when the station itself refuses the refresh. A rate limit, a tunnel, a firewall or a proxy answering in its place no longer signs the operator out or deletes a good token.
- A secret saved with a control character in it no longer breaks every call that sends it, and Test connection and the plugin log no longer quote a stored key a request header refused. Secrets whose line breaks matter declare `multiline` and keep them.

## [0.87.7] — 2026-10-30

- The station no longer goes silent over a full running order when a pass skips every item it looks at and hands nothing to the player.

## [0.87.6] — 2026-10-30

- The station now serves a real `/favicon.ico`. Anything asking for that address used to get the console's web page with a success status instead of an image.
- The MCP endpoint now tells clients the station's logo and website when they connect, so an app that shows server icons can show deadair's. Claude does not read this for custom connectors yet, so its connector list is unchanged.
- Dragging a timetable block now saves its end time, and dragging an edge two blocks share moves both of them

## [0.87.5] — 2026-10-30

- A resumed event stream no longer skips an event that was cut off before it was dispatched, and a cursor the server cleared is no longer sent back as an empty `Last-Event-ID` header.

## [0.87.4] — 2026-10-30

- When Spotify accepts the track fetcher's login and then refuses it the audio key for record after record, the console now says so: on the attention list and on the playback authorization card, instead of only dropping records because their audio would not arrive in time.

## [0.87.3] — 2026-10-29

- A stall no longer leaves the station reading Icecast's deprecated stats endpoint until it restarts. When the admin endpoint times out, drops the connection or answers a 5xx, the poll falls back as before, then tries the admin endpoint again after five minutes, as it already did after a refused password. While the station was stuck on the fallback, Check-up → Listeners reported every mount as "has not found an Icecast 2.5 it can ask". A 404 still means a 2.4 server and is not retried.
- A talk break now remembers what its own presenter said in the last hour, beside what the station said. The worn-word line reads the presenter's own breaks, so a co-host's habits are named instead of being drowned out by the other host's banter, and a catchphrase the presenter used in that hour counts as spent.
- A co-host's catchphrase now stays spent for an hour across banters and talk breaks, instead of resetting with every new banter. Each banter used to start with nothing spent, so a phrase like "We fear change" came back about twice an hour.

## [0.87.2] — 2026-10-28

- A written break now keeps the stored facts it was handed, each with its source link and the quoted span that states it, and whether the station's own read-back found the host saying it (migration `0124_segment_facts`). The source is copied with the break, so it survives the fact being removed with its record. Provider lines, a break the station's own phrasings wrote, and a presenter who is never shown the notes keep nothing. A rewrite replaces the last write's sources.
- **Voice → What it said** shows where a break's facts came from: open the newest written attempt for a break and each stored fact it was handed is listed with the quoted span and a link to the page, the ones the host said apart from the ones it was handed and left out. **On air now** on the desk shows the same for a break while it airs, the facts it said only. A break handed no stored fact shows nothing extra.
- `GET /segments/{id}/sources` answers where a break's facts came from: each stored fact its writer was handed, with the page, the quoted span that states it, the plugin that fetched it, and whether the break's words said it. The ones it said come first. A break handed no stored fact answers an empty list. Read with the same access as the rest of the render routes.

## [0.87.1] — 2026-10-28

- Icecast now records each listener's own address instead of the station's internal proxy for all of them. Behind a tunnel the address is only real once `REAL_IP_FROM` is set, as it already is for HLS listeners. Icecast restarts once when this update is applied, so anyone listening at that moment reconnects.
- **Check-up → Listeners** shows who is connected to the stream right now: each connection's stream, address, player and how long it has been listening, refreshed every few seconds while the page is open. A stream the station could not read is named instead of looking empty, and the station's own count is explained when it differs from the list. Only an admin can see it; any other account is told so.
- A phrasing with a sound in it, such as `[sfx:honk]`, is no longer reported as one the station would never pick. The persona editor warned about every such line, importing a character listed them as unusable, and generating a character threw them away, although the station airs them and plays the sound. A cue naming a sound the station would not recognise is still reported, because it would be read out.
- `GET /stream/listeners` lists who is connected to the station's stream right now, one row per connection: the Icecast mount or HLS, the address, the player and how long it has been connected, with the station's own listener count beside it. Operators only, and not offered to MCP clients, since what it answers is listeners' addresses. Nothing about it is stored: Icecast is asked when the request arrives. A mount that could not be read is listed as such rather than as empty.

## [0.87.0] — 2026-10-28

- The station can count what its model calls cost. Settings, Words, has a new list, What each model costs: a model and its price per million input and output tokens, as your provider charges it. Each call is priced as it is made, so changing a price later moves only what follows, and a model with no price is still counted in tokens. The figures are kept on the station's trends, and sent on to an OpenTelemetry collector as a counter when one is set.
- The station counts the characters it hands each speech engine, and what they cost. Settings, Voice and audio, has a new list, What each speech engine costs: an engine and its price per million characters, for one that bills by the character such as ElevenLabs. Every character counts, voice previews and samples as well as breaks, and an engine you run yourself is counted in characters only.
- **Check-up → Trends** says what the station spent. The model section shows the total for the range and a table by model, with its calls, tokens and spend, most spent first. A new section, **The voice**, shows the characters each speech engine was handed and what the priced ones cost. Figures are written in the currency set under **Settings**, **Words**, and a section with no prices says where to set them.

## [0.86.4] — 2026-10-28

- When the model says why it picked a record, the reason is now kept with the record until it airs, and the as-run log carries it: `AsRunEntry.pickedBecause` on `GET /history/as-run`. It never leaves the station: event destinations, chat platforms and now playing do not see it.
- **Check-up → As run** shows why the model picked a record, under the record, when **Say why each record was picked** is on. Records the station drew itself have no reason and look as they always did.
- The model that programmes the station can now say why it picked each record. Turn on **Say why each record was picked** (Settings, Model). It costs the model more to write on every refill, so it is off by default. Records the station chooses itself never get a reason.

## [0.86.3] — 2026-10-28

- An artist's page has a "Sounds like" card: a small map of who the similarity sources say sounds like that artist, with the artist ringed in the middle. One step shows the artists it names and the artists that name it. Two steps also shows their neighbours, which is where one scene meets the next. Click an artist in the library to open their page. Its direct neighbours are listed under the map, strongest first. An artist the station has not looked up yet says so instead.
- A bulletin the format clock asked for about one of your categories can now read the general news when the category has nothing unread, instead of skipping the slot. Set **When a category has no news** (Settings, Bulletins) to **Read the general news instead**. The bulletin is then introduced as the news rather than as the category, and the activity feed still says the category ran dry. Skipping stays the default.
- A bulletin can now fill its slot when every fresh story has already been read, instead of skipping it. Set **When every fresh story has been read** (Settings, Bulletins) to **Repeat the oldest**. The bulletin reads again the stories it read longest ago, still within the freshness window, and the presenter introduces them as a round-up of the day's headlines rather than as news just in. The activity feed says once that bulletins have started repeating. Skipping stays the default.
- The event destinations card on Settings can now ask you to confirm it is you (an authenticator code or a passkey) when the station wants a recent strong factor to add a destination, give one a new secret or change its address, and carries on once you have.
- Changing an event destination's address now needs a recent strong factor (an authenticator code or a passkey, when you have one), as adding a destination and giving it a new secret now do too. A destination keeps its secret when its address changes, so moving it would otherwise send every later event, still signed, wherever somebody pointed it. Connected apps can no longer change a destination over MCP at all. Renaming one, switching it off and changing what it is sent need nothing extra.
- A talk break that repeats a number from a fact it was given about the record (24 weeks at number one, released on July 2) is no longer refused as a made-up weather reading. When the weather was on offer, any figure that wasn't a reading was treated as invented, so those breaks fell back to the plain template and the fact never aired. A number that matches neither the reading nor anything the break was shown is still refused.
- A connected app is told what the station is and where everything is. The MCP endpoint now sends instructions when Claude or another app connects: how its tools fit together, that settings can be read but not changed, and which operation does what, from the running order and requests to the format clock, news editions, kinds of break, going live and recordings. A new `help` tool answers the same text with the list of tools, for an app that ignores instructions.
- Adding a passkey to your account can now be finished only by the account that started it, as adding an email address or an authenticator app already could.
- Starting a passkey sign-in no longer tells anyone whether an address has an account. It used to answer differently for an unknown address, an account with no passkey and one with a passkey, with no limit on how often it could be asked. Now the first two get the same answer, and passkey starts share the per-address limit the emailed link and code already have.
- The Library has a Similar tab: a map of the artists the similarity sources say sound alike, drawn from what the station has already looked up. Each dot is an artist, sized by how many others it is joined to. Artists in the library are lit and the rest are grey. A brighter line means each artist names the other. Scroll to zoom and drag to move. Hover over an artist to light its neighbours, and click one in the library to open its page. A switch keeps the map to artists in the library. The most connected artists are listed under the map.
- `GET /catalog/similarity` answers who the similarity sources say resembles whom, as the station has stored it, as a graph of artists and the edges between them. Without `around` it answers the best-ranked edges of everything stored. With `around` set to a catalog artist it answers that artist's neighbourhood, one or two steps out, following edges in both directions. `library=true` keeps only artists the catalog holds. Edges are directed and carry each one's rank, which is the only weight that compares across sources. Each source's own score is passed through only for display. The answer comes from the store only and never asks a source, so an artist nobody has looked up has no edges yet.

## [0.86.2] — 2026-10-28

- Breaking news. List the feeds worth stopping for under Bulletins, and every new story on them is read out on its own at the next break between records while the station is on air. The station checks them every five minutes by default and waits at least thirty minutes between two breaking stories; both are settings. Nothing changes until a feed is listed.
- A band on the format clock at a time of day can now run on chosen days of the week (`days` on a clock band, Sunday 0, empty for every day), read on the station's own clock. A weekday news show, or a bulletin only at weekends, is one band.
- The band editor on the Programme page has the same day chips as the slot editor, for a band at a time of day: choose the days it runs on, or none for every day. The clock list shows a band's days under its time (Mon–Fri), and moving a band up or down keeps them. A `podcast` band's subject can now be one of the station's own shows.
- Feeds are fetched with conditional GET. The SDK remembers the `ETag` and `Last-Modified` a publisher sent with a feed and sends them back on the next fetch, so a feed that has not changed answers with a 304 and the station reuses the copy it already read. News feeds and podcast feeds both benefit with no change to either plugin.
- One of the station's own shows can now go on the format clock. Add the show as a subject on the Subjects page, then put a `podcast` band on the clock about it: the station makes the next episode ahead of that time and airs it then, with the show's presenter, length, feeds and research. A news show becomes a morning, noon or evening edition this way. An edition reads its news close to air (six minutes ahead per minute it runs, between one and three hours) so its stories are fresh. It leaves out stories an earlier edition of the same show already covered. Once it is in the running order, the bulletins after it do not read its stories again. A show that has nothing new to read is asked again every ten minutes rather than making an episode about nothing, and the log says so once.

## [0.86.1] — 2026-10-27

- How long the music takes to drop under the DJ and come back afterwards is now a setting under Playout. A link talked up to the vocal or over a record's end is timed with the same figure, and each cue carries it to the audio engine, so the two never disagree even when the setting changes while a cue is waiting for its record. The default is the 300 milliseconds the station already used.
- The station's audio engine can now take the duck's deepest and shallowest depth from each DJ cue, and the length of its fade from the request that arms it, so changing them will not need a restart of the audio. Nothing sends them yet, so the station sounds exactly as before. The settings come later.
- How far the music drops while the DJ talks over a record is now three settings under Playout: how far under the voice the record sits, the most it may be pulled down for a very loud record, and the least it dips for a quiet one. Each applies from the next break, with no restart and no gap in the broadcast. The defaults are the figures the station already used, so nothing sounds different until somebody changes them.
- The audio engine's fixed trim on the DJ's voice is gone. It was set to zero and did nothing, and the two settings under Playout that keep the DJ under the music and keep the record under the DJ already cover what it was for. The station's audio engine restarts once when this update arrives, a few seconds of silence for anybody listening; nothing about how the DJ sounds changes.

## [0.86.0] — 2026-10-27

- The station's recordings are on the API. `GET /archive/recordings` lists them, newest first, each with an audio URL a player can stream from without a token for twelve hours. `GET /archive/recordings/{id}/audio` answers a byte range at a time so a player can seek through an hour, or the whole file as a named download with `?download=true`. `DELETE /archive/recordings/{id}` removes a finished one and refuses one still being recorded. The storage report counts the archive as a store of its own, `archive`.
- The station can record what it airs. **Record what airs** (Settings, Stream) keeps an MP3 of every live show, or of everything on air in hourly files, while the station is on the air. The recordings land in `/data/streamarchive`, which Unraid's template can now point at other storage through its new **Archive** field. Saving the setting restarts the audio engine.
- **Check-up → Recordings** lists what the station has recorded of what it aired, by day: live shows by name, and hours of the programme. Play one in place and skip anywhere in it, download the MP3 named after the show, or delete it with a second press. The one being recorded now says so. When the archive is off, the page says where to switch it on.
- The station's audio engine can now keep an archive of what it airs: one MP3 per live show, and optionally hourly files of the station's own programme, written only while the station is actually on the air. Nothing switches it on yet, so the station behaves exactly as before. The setting comes later.
- Recordings in the station's archive are swept nightly once they ended more than **Keep recordings for (days)** ago (Settings → Stream, two weeks by default, zero keeps every one). Nothing records yet, so there is nothing to sweep until the archive can be switched on.

## [0.85.3] — 2026-10-27

- You can book a live show on the Programme page. Make a special and switch on **A live show**: the programme fields go away, and at its start time the station arms the live input with the show's name, as **Go live** on the Desk does. Booked shows are marked **(live)** on the timetable and carry a **Live** badge on the Specials list. Save and apply is not offered for them, and moving one on the timetable keeps it a live show.
- The Live card on the Desk now names the next live show booked on the schedule for today or tomorrow, such as "Pirate Hour is booked live today at 20:00; the station arms the input then.", with a link to the bookings. While a booked show is on, it says until when.
- A live show booked on the schedule now arms the live input at its start, titled with the show's name, exactly as Go live on the Desk does. The station keeps playing its own programme until your encoder is heard, then counts you in. Each night arms once, so pressing Cancel or handing back early is not undone a minute later. If the input was already armed or on the air when the show began, it is left alone. At the end of the show, an input still waiting for anybody is disarmed; a presenter on the air is never cut off. The activity feed says when a booking armed the input, when nobody came, and when the audio chain could not be reached.
- A special on the schedule can now be marked as a live show (`live` on a schedule slot), for a presenter booked to take the air through the live input. It has to be a special, and it names no playlist or chart. The timetable draws it marked live. The station never changes over onto it: the weekly show underneath keeps playing. Nothing arms the input at its time yet. The desktop app keeps the mark when it saves a special.

## [0.85.2] — 2026-10-26

- Going live counts you in on the Desk: big 3, 2, 1 digits run once your encoder is heard, so you know exactly when you're on. While you're live, the card shows how long you've been on the air.
- The Desk has a Live card under On air now. **Go live** arms the live input, with an optional show name for listeners to see. The card then waits for your encoder, counts you in once it hears you, and shows when you're on the air. **Hand back** gives the air back to the station; like Stop, it asks for a second press. The card also says what the station's own programme does while you're live, with a link to change it.
- The Live card on the Desk has the connection details your encoder needs: the server, port, mount, user and password. Each has its own copy button, and the password stays hidden until you show it.
- The live input can be armed and disarmed through the API (`POST /playout/live/arm`, `POST /playout/live/disarm`), and `GET /playout/status` reports what it is doing, including the countdown before a presenter takes the air. `GET /playout/live/connection` gives an operator the port, mount, user and password to put into their encoder. The activity feed records each time the input is armed, goes on the air and comes off it. While a presenter is live, the station counts as on the air and the audio chain is not restarted over records nobody can hear. The station's own programme still carries on underneath for now, so its history records those records.
- The station's audio engine can now take a live presenter. An encoder such as BUTT or Mixxx pushes to a new live input, and once that input is armed and hears real signal, a three-second countdown runs and then the presenter takes the air. A spell of silence, a dropped connection or a disarm hands back. Nothing arms it yet, so the station sounds exactly as before. The console controls come later.
- The image now publishes a second port, 8006, for the live input, where a presenter's encoder connects to take the air. On Unraid it appears as **Live input** in the template, and the Docker Compose install maps it with `LIVE_PORT`. Nothing on the port airs until the station arms it, and nothing arms it yet.
- When a presenter takes the air through the live input, the station now stands its own programme down: no records, breaks or news go on underneath them, and nothing is logged as played that nobody heard. When they hand back, the station carries on from the next record in its running order. A new setting, "While somebody is live, the station's own programme", can keep the programme running underneath instead. If somebody stops the station during a show, it stays stopped when the show ends. Event destinations are not told the station went off or came back on for a live show, because to a listener it never went quiet.
- While a presenter is on the air through the live input, now playing says so: the station is on the air, the show is named with the title the input was armed with (or the station's name), and no record is listed. The listener apps, the Stream Deck and the cast receivers show it without an update.

## [0.85.1] — 2026-10-26

- A new setting, "How hard the programming model thinks", sets how much the model reasons before choosing the next hour's records. It defaults to "Not at all": with the list of records the station now screens for it, a model left to think used up its whole time on most refills and chose nothing, so the hour was filled without it. Raise it if your model answers well and quickly when it thinks. Like the break model's setting, it only reaches the model when the language model plugin's own effort setting is Auto.

## [0.85.0] — 2026-10-25

- A briefed show whose brief names its artists is now programmed from a list. The station gathers records by those artists and a few who sound like them, from your library and from what your music services have said, takes out anything that played too recently, any artist who just played and anything you dislike, and hands the model a numbered list. The model answers with numbers instead of searching and writing out titles, so a refill takes seconds rather than minutes and every record it picks can play. If the model says nothing, the hour is drawn from the same list. It can still search for something the list lacks, such as a song the brief names by title, and a brief that names no artists is programmed exactly as before. "Choose from a list when the brief names its artists" in the model settings turns it off.

  The station also finds artists your brief names that your library has never held (black metal acts on a brief that lists them, say) by looking among the artists similar to the ones it does hold, and it now remembers what your similarity sources said about each artist for a week, so it asks them far less often, including after a restart.
- An operator's requests are no longer held to one at a time, the cooldown or the cap, never wait for approval, and do not take up room in the listeners' line.

## [0.84.1] — 2026-10-25

- When the rotation rules throw away most of what a refill chose, the station's log now says which rule did it: how many records the repeat window refused, how many the artist cooldown held, how many were held because their artist was already queued, how many the per-artist and per-album caps cut, and how many were disliked. A show whose running order keeps running dry can now be traced to the rule that is spending it.

## [0.84.0] — 2026-10-25

- A block you edit while it is on air can now change the show you are listening to. Open it on the timetable and press **Save and apply now**: the show carries on rather than starting again, its name, brief, period, moods, rules and host change in place, and when the change affects which records are chosen, the records still to come are chosen again while the ones already planned keep playing, so the station never goes quiet for it. A new source, mode, ending or set of co-hosts still waits for the next time the block comes round, and the console says so. Plain **Save** works as before and changes nothing on air. The same thing is `POST /schedule/{id}/apply` in the API and `apply_schedule_slot_to_air` for a connected model.
- An artist's page says how the station pronounces their name and lets an operator set it there: add one, change one, accept a proposal the station found in an article, or bring back one that was turned down, with a sample to hear it before saving.
- A record titled outside the Latin alphabet, in Greek, Cyrillic, Japanese and the like, now shows its real title in a listener's player instead of codes like `&#935;`. Icecast restarts once when this update is applied, so anyone listening at that moment reconnects.

## [0.83.1] — 2026-10-25

- Trends draws what it says. The **Audience** line shows the most people listening at once in each stretch, rather than the average that flattened four listeners to under one beneath a figure saying four. Every chart's stretches now start on round times on your own clock, so a week reads 06:00, 08:00 rather than 06:03, 08:03. **Library and disk** draw as lines on the 6-hour and 24-hour ranges instead of scattered dots, because a reading taken every five or fifteen minutes now stands until the next one is due.

## [0.83.0] — 2026-10-25

- Voice has a new tab, **Kinds of break**, for the breaks you write yourself. **New kind of break** asks for a name, what it is called on the format clock, what it is for in your own words, any rules of its own, and what the presenter may see while writing one. Each row says whether it can air: **Off** until you switch it on, **Not airing** while the station has no model or no voice to write and speak it with, and **On** otherwise, with how many bands on the format clock name it.
- Kinds of break move between stations as files. On Voice, Kinds of break, **Export all** saves every kind you have written as one file and each row exports its own; **Import** reads a file, shows what it would do first (new, kept, replaced, or not allowed for a key the station uses for its own breaks), and lets you choose to replace a kind you already have. Everything an import writes arrives switched off, so you read it back before it airs. On the API: `GET /breaks/kinds/export`, `GET /breaks/kinds/{id}/export`, `POST /breaks/kinds/import/preview` and `POST /breaks/kinds/import`.
- The station can hold kinds of break you write yourself: a name, a brief in your own words saying what the break is for, any rules of its own on top of the ones every break follows, and what the presenter is shown while writing one. On the API: `GET` and `POST /breaks/kinds`, and `PUT` and `DELETE /breaks/kinds/{id}`. A new kind is switched off until you switch it on, its key cannot change once written, a key the station already uses for its own breaks is refused, and a kind a band on the format clock still names cannot be deleted. Once a kind is switched on and a band on the format clock names it, the station's model writes it in the voice of whoever is presenting, under the same rules as every other break: a kind's own rules are added to those, never in place of them. A kind needs the model to write it, so while the model writer is off the station does not offer it on the clock or plant it.

## [0.82.0] — 2026-10-24

- A break still to come on the Desk has a **Write it again** button (the pencil on its row), which throws its words away and has it written afresh as its slot nears. It is offered on a break that failed because nothing could be written, so one can be tried again after the phrasings change or the model is switched on, and on any break the station wrote that the player does not have yet.
- A block on the schedule, and a new show started from Desk, Plan, can say **Who writes the breaks first**: the model with the phrasings underneath, or the phrasings with the model underneath. **The station's setting** follows Settings, Words.
- `POST /director/air/items/{itemId}/rewrite` writes a break still to come again from nothing, including one that failed because nothing could be written, so a break can be asked for again after the phrasings change or the model is switched on. It works on any break the station wrote and has not handed to the player, and refuses recordings, carried programmes and one turn of a production.
- A schedule slot and `PutOnAirInput` take `writerOrder` (`model` or `station`), which is copied onto the running order's rules and decides which writer that show's breaks ask first, in place of the station's `llm.breakWriterOrder`. Absent follows the station.
- Breaks: **Talk over the end of a record** (Settings, Breaks, off by default) says a link over the outro of the record before it when it fits between the last sung word and the record's measured end, finishing as the record finishes, and the next record starts straight after with no crossfade. It needs the record's timed lyrics and its measurement, and anything it cannot judge airs in the gap as before. A running-order item carries `overEndOf` when it rides the end of the record before it.
- Breaks: "Who is asked first" under Settings, Words puts the station's own words ahead of the model, so the phrasings, headlines as published and stories as written air, and the model writes only where they have nothing to say.
- With **Talk over the end of a record** on, a model writing a link is told how long the record just finished runs on after its last sung line and how many words would fit over it, as an offer, so more links are short enough to go out over that ending.
- A link said over the end of a record is marked "over the end of the last record" in the running order, where a talk-up says "over the next record".
- The clock that times a link said over a record now measures the time that has passed rather than counting ticks, so it no longer runs about 3.5% slow. A link talked up to the post lands within a tenth of a second of where it was aimed however far into the record it starts, and the room left before the singing is no longer spent allowing for the drift.

## [0.81.0] — 2026-10-24

- Chatterbox keeps its model loaded for as long as the station is on the air. **Free the GPU once the station stops airing** (it was **Free the GPU after a quiet spell**) now counts its minutes from the moment the station goes off the air, rather than from the last thing spoken, so the first break after a long run of records, or after a quiet spell, no longer waits for the model to load. When the station comes on the air, the model is loaded straight away, so the first break after a listener arrives does not wait for it either (except while **Free the GPU between breaks** is on). The station is off the air when its running order runs out, when it is stopped, and a few minutes after the last listener leaves. The default is still 15 minutes, and 0 still means never.
- The Desk opens its Request a record dialog when its address ends in `?request=1`, which is what the Stream Deck's Request key opens when no record is picked on it.
- Plugins can now tell whether the station is on air. `host.air.isOn()` answers it and `host.air.onChange` hears each change, where "on air" means the station has something to play and somebody to hear it, or the operator has told it to air regardless. It goes off when the running order runs out, when the station is stopped, and a few minutes after the last listener leaves. Nothing uses it yet; it is for a speech plugin that holds a model on a graphics card and should keep it while the station airs rather than guess from how long it has been since it last spoke.
- A record can be requested from the desk. **Request a record**, beside Take a call, searches the records the station holds and the ones its music providers carry, then sends the request the way a listener does: held to the station's request rules, with an optional name, dedication and message the presenter can pass on. It lands under Programme, Requests with everybody else's, and a refusal stays in the dialog with the station's reason.

## [0.80.0] — 2026-10-23

- The station can be kept quiet for a while. On the desk, **Keep it from talking for** the next 3 records, the next 10 or the rest of the order takes the planned breaks out and plants none until that many records have started, then the station talks again by itself. It survives a refill, a new show and a restart, and **Talk again** ends it early. A scheduled programme still airs and a requested break is refused with the reason. Switching breaks off under Settings, Rotation now takes the breaks already planned out of the running order too, instead of leaving them to air. On the API: `PUT` and `DELETE /director/air/quiet`, and `quietRecords` on the station's air.
- An artist, a release or a record can be kept off the station for a while without disliking it. `PUT /catalog/{artists,albums,tracks}/{id}/suspension` with `days` keeps it out of every draw, search, request and route until then, a suspended artist included on records they only guest on, and `DELETE` ends it early. The rating is left alone, so a liked artist suspended for a week is still liked when it lapses, and nothing sweeps it: it simply stops applying. Each of the three carries `suspendedUntil` while a suspension is in force.
- A record, a release or an artist can be suspended from its page in the console: **Suspend** for a day, a week or a month keeps it off the station without touching your rating, the page says how long is left, and **Lift** ends it early. The tracks list counts and filters what is suspended and marks a suspended row, and the desktop app's record list has the same filter. On the API, `TrackState` gains `suspended` and the state counts carry `suspended`.

## [0.79.0] — 2026-10-23

- Check-up has an **As run** tab: every record, break and programme that went out, newest first, with when it started and how long it ran, and between them any stretch the station aired its local bed or was off air. **Read back from** jumps to a moment, and an item the station never saw end says so.
- The station now keeps an as-run log: one row for every record, break and programme that actually went out, with when it started and when it ended, how many handed-over items the player skipped to reach it, and which broadcast it was in. An end is recorded only when the station saw one, so an item still open behind the one airing now means the station stopped without being stood down. The log is kept for 400 days.
- `GET /history/as-run` reads the as-run log newest first: every record, break and programme that went out with when it started and ended, and between them the times the station aired its local bed instead of its running order and the times it was put on air or stood down. `until` jumps to a moment without paging back to it.
- Once the tracks list is narrowed by **Measured by** or by a kind of failed measurement, **Measure these again** throws away the measurement of every record on the page, so the walk measures them again. It never touches their audio. This is how to re-measure what one detector got wrong without opening each record.
- The tracks list can now be narrowed by what the measurement walk did. **Measured by** shows every record one analysis plugin measured or tried to, and failed measurements are counted and filterable by kind: could not fetch, stopped early, or would not decode. A record's page says which kind its failure was. On the API, `GET /catalog/tracks` takes `analyzer` and `measureFailure`, the state counts carry `analyzers` and `measureFailures`, and a track's analysis carries `failureCode`.

## [0.78.1] — 2026-10-23

- A chart countdown that falls behind its slot now still ends on number one. When nobody is listening the station pauses, and a long run of requests or talk eats time too, so a countdown fitted to its slot could reach the next show with the top of the chart still queued, and the changeover dropped it. The station now checks as the show goes on and, when number one would no longer start before the slot ends, drops the lowest-ranked records still to come instead, saying so on the activity feed. Requests, records the player already holds and anything the operator added are never dropped.

## [0.78.0] — 2026-10-23

- Putting the station on air (`POST /director/air`) can now lift its repeat rules for that broadcast. `repeatWindowDays`, `artistCooldownMinutes` and `maxPerArtist` each replace the station's own setting for as long as the broadcast runs, and 0 lifts the rule. An hour of one artist sets the cooldown to 0 and raises the cap. A dislike and a never-play rule still apply.
- A rotation block on the schedule, and a new show started from Desk, Plan, can now lift the station's repeat rules. Under **Repeat rules**, **Record rest (days)**, **Artist rest (minutes)** and **Most per artist** each replace the station's setting for that block, and 0 turns a rule off, which is what an hour of one artist needs. An empty box keeps the station's setting.
- A schedule slot can carry its own repeat rules. `repeatWindowDays`, `artistCooldownMinutes` and `maxPerArtist` on a slot are copied onto the running order when the slot starts, so a scheduled hour of one artist can lift the cooldown and the cap for as long as it runs. Absent keeps the station's own settings.
- A presenter now knows the mood the show is leaning into. On a slot with mood stages, every model-written break except a bulletin is told the stage it airs in as the mood of that stretch, and told not to claim any record is in it, since the records only lean that way. A stock phrasing is unchanged.
- A running bit is no longer built on a telling whose break you rated down on the Scripts page. The presenter is shown only the tellings that went out unrated or rated up, and the nightly recap of a bit reads the same ones.
- The Spotify plugin's Client ID help now says that an app in development mode only works while its owner has Spotify Premium, so a station that goes quiet when the subscription lapses has its reason on the settings page.

## [0.77.9] — 2026-10-23

- On a chart show that is also offered the weather, a break that says the record's chart position ("at number 43") is no longer refused for stating a temperature the station was never given. Every model-written break of a countdown was being refused that way and replaced by a stock phrasing.

## [0.77.8] — 2026-10-23

- A console served from a different address than the API is no longer refused on every call when `SPA_BASE_URL` or `APP_BASE_URL` is written with a trailing slash or a path. The station now compares the browser's origin against each address's origin rather than the address as written.
- The HLS playlist lists fifteen segments by default (thirty seconds) instead of six, and never fewer than ten. A player starts three segments back from live however long the playlist is, so a short playlist made no one closer to live: it only left a player with nowhere to go after a brief stall, and Android listeners lost their place in the stream. A station set below ten is raised to ten, and the setting's help now says what the number actually does.

## [0.77.7] — 2026-10-23

- A bulletin or link still on air when the schedule changes shows no longer announces a record that never plays. On 23 October the 9am news ended "Gunship brings us Blood for the Blood God", the clock switched to the next show while it was being read, and that show's first record followed instead. The changeover now waits for the announced record to start, plays it, and then switches. The new show starts one record later, and only when a changeover lands in the middle of a break.
- The seeded countdown host's sheet no longer shows its reveal as words ("here's the record, by the band"), which a model copied out loud: a break aired "At number forty-nine, here's the record, by Paramore" without ever naming the song. It now asks for "here's" followed by the record's real title and who made it, and for the chart position just before the title. A station that already has the countdown host keeps its own sheet, which can be edited on the Personas page.
- On a chart show, the host now says where the record coming up sits on the chart ("at number 7") as they introduce it. The position was already in front of the writer, but only as material it could skip, and the countdown host skipped it every time. The seeded countdown host's sheet now asks for it too, and one of its stock phrasings says the position when the station falls back to them. A station that already has the countdown host keeps its own sheet: add a phrasing using `{{next.chart.rank}}` on the Personas page to get the same from the stock phrasings.
- A dedication the station cut back to its last whole sentence now says so on its script history row, as every other model-written break already did. The eight model break writers now share one path for asking the model, so the next fix to it lands on all of them at once.
- A person's page under Settings, People loads again. Opening anyone who was signed in somewhere answered 400 ("organizationId: Unrecognized key"), and the same refusal hid the sessions list under your own account.

## [0.77.6] — 2026-10-22

- A numeric setting left blank, or holding only spaces, now takes its default. It used to read as zero, so clearing a field in the console could set a length, a count or a timeout to nothing instead of putting it back.
- When Deezer refuses a request inside an otherwise successful answer, the plugin's error no longer reports the upstream status as 200. It still carries Deezer's own error code, which is what says what went wrong.
- A record's subject and mood, a fact read from an article, a persona's story proposals and recaps, and a production's outline are now read from a model's answer the same forgiving way a persona is: after the model's thinking, past a stray second object, and with a sentence it wrapped across lines repaired. Answers like those used to be thrown away and asked for again.
- A numeric setting with something after the number, such as `12abc` or `30 minutes`, now takes its default instead of the number at its start, the same way every other numeric setting already read it.
- Saving a plugin's settings while it is mid-request no longer turns that request's ordinary failure into a plugin fault. Ten plugins read their connection to the station again after waiting on a server, which throws once a save has reloaded them, and three such faults take a plugin off the air. They now hold the connection from the start of the request.
- The plugin SDK reads a multi-line config field as a list (`configLines`) and an on/off field as a boolean (`configFlag`), so the chat plugins and Chatterbox no longer each carry their own copy.

## [0.77.5] — 2026-10-22

- A show that names an act no longer plays a different act whose name merely contains it. A rock hour asking for Boston aired the techno duo Boston 168 twice, because "Boston 168" holds the word "Boston". When the model runs out of time and the station falls back to what it searched for, an artist now counts only when the search names the whole act. A credit joining several acts, such as "WWE, Motörhead", still counts for each of them.

## [0.77.4] — 2026-10-22

- News bulletins no longer repeat stories after the station restarts. The list of headlines already read out was kept only in memory, so every release handed the whole twelve-hour window back and the same story could go out in three bulletins in one morning. It is now written through to Redis and read back after a restart. If Redis cannot be reached the bulletin still airs, and a warning in the log says a story may be repeated.

## [0.77.3] — 2026-10-21

- Banter between co-hosts no longer opens with a show's start-of-show bit (Wayne's "Wayne's World! Party time! Excellent!" opened every banter): the first turn is told the show is already under way. A banter's outline gets four minutes instead of two, since on a slow model the plans that worked took up to 111 seconds and the rest were cut off at 120, leaving the banter unplanned and going in circles. A talk break that uses a cue the persona's avoid list forbids, such as `[sigh]`, is now refused like forbidden wording. A programme turn that ends with a record credit as a sentence of its own ("We fear change. Dreams by The Dreamers.") is now caught as a record nobody handed it.

## [0.77.2] — 2026-10-21

- The "Continue with" buttons on the sign-in page work. Starting a sign-in through an identity provider answered "Bad Request" from the day the buttons were added, so nobody could sign in that way from the console.
- Signing in or linking through an identity provider (Google, Authelia and the like) now only completes in the browser that started it. Somebody can no longer send you a half-finished sign-in link that signs your console in as them, or links your identity to their account. If you start a sign-in in two tabs at once, the earlier tab asks you to start again.
- The station's timings (how long jobs, renders and model calls take) now reach an OTLP collector with their full spread, so Prometheus, Grafana or Google Cloud can show a 95th percentile and not just the average and the worst. Google Cloud accepts them at all now: it refused them before. Trends in the console is unchanged.
- Sign-in is harder to race: `@maroonedsoftware/authentication` 6.7.0 consumes every one-time code, sign-in link and authorization code in a single step, so two requests arriving together can no longer both use one. Refreshing a session twice at once now gives exactly one new session, and "sign out everywhere" can no longer miss a session created at the same moment. Also `cache` 0.6.0, `mcp` 0.7.6, `telemetry` 0.3.0, `discord` 2.1.2, `slack` 3.3.2 and `telegram` 2.1.2. Sessions signed in before the upgrade stay signed in.

## [0.77.1] — 2026-10-21

- Presenters no longer sign off to the station by name ("Party on, Deadair!", "Stay wired, Deadair."). The prompt now says the station is the one the presenter is on rather than someone to talk to, the invitation to make up a new closing line when a catchphrase is spent says not to build it on the station's name, and a break that still says a line to the station is refused and asked for again without it. Naming the station ("This is Deadair", "You're listening to Deadair") is unaffected.

## [0.77.0] — 2026-10-21

- A listener's request now says which record it was for: `ListenerRequest` carries the record's `trackId`, so an app can offer to ask for it again from the listener's own list of requests.
- A presenter with a soundboard no longer hits a pad in most talk breaks. After a talk break that used one, the next four talk breaks are written without the presenter being offered the board at all, because asking a character to use it sparingly was measured to make no difference. The number is the new "Rest a character's soundboard for N breaks after a hit" setting under Render, and zero puts back the old behaviour. Jingles still end on a sting every time, the station's own sting on breaks written without a model keeps its separate spacing, and auditions are spaced the same way on air is.

## [0.76.0] — 2026-10-21

- The station's own hosts now come with a portrait each, which a listener's player shows while that host is on air. A fresh station is given them when its personas are seeded, and an existing one when an operator presses Restore on the personas page. A host that already has a picture keeps it, and a portrait somebody removed stays removed until they press Restore. Seven of the ten shipped hosts have one so far.

## [0.75.0] — 2026-10-21

- A skip can say which record it means: `POST /playout/skip?item=<id>`, with the id of the record on air as you last saw it. When that record has already finished, the station refuses with "That had already finished, so nothing was skipped." rather than cutting the record that started after it. A console only reads the station every few seconds, so a press could land on the next record and take it off for every listener. A skip without the id behaves exactly as before. The generated SDKs take the id as an optional query.
- A chat `/request` for a title more than one artist recorded (say "Crazy", by both Patsy Cline and Gnarls Barkley) now asks which one you meant, with a button for each, instead of quietly queueing whichever the library happened to list first. When two of the buttons would read the same, they show the album, and then the year.
- The station no longer goes on saying it is airing Liquidsoap's local bed after Liquidsoap has been restarted. A restarted Liquidsoap never reports the end of a gap the old one reported, so the console and `/playout/status` could call a station that was playing its running order "starved" for as long as it stayed up. The gap now also ends when Liquidsoap says its queue is producing, when an item is confirmed on air, or when the old process is gone.
- Skip in the console and on the Stream Deck now names the record it was showing. If that record finished in the seconds before the press reached the station, nothing is skipped, and you are told so ("That had already finished, so nothing was skipped." in the console, the warning triangle and a line in the log on the deck). Before, the press cut the record that had just started.

## [0.74.4] — 2026-10-21

- A track's Last.fm wiki no longer ends with "Read more on Last.fm.", which the break writer was being handed as a note about the record. The link back is now recognized over `http://` and with other attributes, the licence line a `content` body ends with is stripped, and a wiki that was nothing but the link contributes no note at all.

## [0.74.3] — 2026-10-20

- A banter nobody briefed is no longer worded as a phone-in. The subject passage its outline and every beat are given said the host's preoccupation was "why the caller rang", so every banter was planned around a caller nobody cast and aired "we have a caller on the line". It now says that is what the presenters talk about.

## [0.74.2] — 2026-10-20

- Banters, phone-ins and studio visits no longer announce a record that never plays. A programme is written before the station knows where it will air, so its presenters are now told that nothing plays under it and to name no record they were not given, and a polished programme's turn that introduces "this next song" is written again.
- A programme's turn that names a record it was not handed, such as "Blue Monday by New Order" in a banter that was given no records, is now written again, whichever writing mode the station uses.
- A record the station takes in from a provider is judged by the library row it lands on, so a copy attached to a work the library already held ("Detroit Rock City - Edit" onto "Detroit Rock City") is held by the repeat window instead of airing twice in a day.
- The repeat window now gives way only when a refill would otherwise add nothing at all, rather than whenever it came back a record or two short, so a record is no longer let back in an hour after it aired just to make up the number. When it does give way, the activity feed says so for every kind of refill, not only for the library draw.
- Render: a shouted run of capitals is read as words. A presenter writing `THE DRUMS ARE SO LOUD!` had `DRUMS` spelled out on air as "D Rums"; a run of two or more capitalised words now reaches the engine in title case, while a lone capitalised name and the initialisms the station spells out are left as they were.

## [0.74.1] — 2026-10-20

- Productions: a banter now airs on a co-hosted show that takes no calls. It was being treated as an unwanted phone-in, so every one was finished, never put on and retired an hour later, and the one waiting to expire stopped the next from being made.
- A programme's outline is no longer lost when an on-air break takes the model back while it is being planned: the station asks again, as it already did for each beat, so co-host banters and phone-ins are written to one plan rather than as separate pieces. When it does give up, the activity feed says whether breaks or the model were the reason.

## [0.74.0] — 2026-10-19

- A persona can now be set to always work one fact about the music into every link ("How much they lean on what the station knows" → Always). The station picks the fact, preferring a sourced one about the record coming up, and the presenter says it in their own words beside their usual patter.
- A persona can now be set to never be handed what the station knows about the records ("How much they lean on what the station knows" → Never). Its links are written from the records alone, and the facts it is not shown stay unused for whoever presents next.
- A persona can now be set to work one fact about the music into a link now and then ("How much they lean on what the station knows" → Sometimes): about a third of its links carry one, chosen by the station, and the rest carry none.
- The station now records, for each break written by a presenter asked for one fact, whether the script actually said it, so how often a host uses the fact can be read from the break history.

## [0.73.0] — 2026-10-19

- A passkey can now be answered from the Android app as well as the console. The station accepts an assertion that names the app's own signing certificate as its origin, when that certificate is the published app's or one listed under Settings, Sign-in, "Android builds that may use passkeys", and binds it to the station's public https address.
- Signing in to the console with a passkey, and answering a second step with one, now work. The console sent the signed passkey form-encoded, which flattened it to nothing the station could read, so both were refused.

## [0.72.1] — 2026-10-19

- The station's audio is back on Liquidsoap 2.4.5. On 2.4.6, everything on the station skipped: the stream switched between the running order and the station ident thousands of times a minute and fell further and further behind.
- A call-in or co-host banter left half-written by a restart no longer blocks every later one for its broadcast. The hour a production stays fit to air now retires it whatever state it was left in, so a row stuck in `drafting` (or any earlier stage) with no job behind it is failed after its hour and the show's next call or banter is commissioned on the same pass. Readings are still exempt.

## [0.72.0] — 2026-10-19

- Voice, Pronunciations: every entry has a play button that speaks the word the way that entry says it, so a respelling can be judged before it airs. It works for proposals and turned-down entries as well as active ones, and beside the Written and Said fields for one still being typed or edited. Pick the voice to hear them in at the top of the page, or leave it on the plugin's default. The route is `POST /pronunciations/sample` with the written form, the spoken form and an optional voice; it is in every SDK.
- A brief that rules an act out ("Britpop, but no Oasis", "thrash, anything except Metallica") no longer gets that act programmed. The station read every act a brief named as one to play, so the act you excluded could take a share of every batch, longest-neglected first. Acts after "no", "not", "never", "without", "except", "avoid" and the like are now left out, up to the end of the sentence, a colon or a "but" that turns back. A band whose name has one of those words in it, such as No Doubt, is still read as a band.
- The station's audio now runs on Liquidsoap 2.4.6. It fixes two bugs 2.4.5 had in the station's own path. A Liquidsoap left running for weeks no longer slowly climbs in CPU until a restart. And the start of a break, or of a record after a short join, no longer loses up to a frame of audio. The ffmpeg the image installs for measuring records is now Debian's 7.1.5 rather than deb-multimedia's 7.1.4.
- Trends' "Average call" for the model now averages only the calls the model answered. A timeout used to count its full two minutes, so one among twenty quick answers read as a model three times slower than it was, and a model that was down and refusing instantly read as a fast one. "Calls" still counts both, and "Failed" beside it says how many did not answer. The station now labels each model call's duration with whether it answered.
- The station's OTLP metrics now send counters and histograms as running totals (cumulative) rather than per-minute deltas. Every minute used to go out as two points over the same interval, because the flusher sends the still-open minute and then the rest of it, and a collector kept only one of them, so token, failure and duration counts read low. Prometheus now takes them with no `deltatocumulative` processor. Each station process also reports its own `service.instance.id` (a UUID made at boot) instead of the constant `main`, so a restart or a deploy's overlap is a new series rather than one whose total goes backwards; the station key moves to `deadair.station`.
- A break written while no show is on air no longer counts a script you typed in yourself as something the station said recently. Those scripts were offered to the writer as phrasing it had already used, so its openings and favourite words were held against your words rather than its own.

## [0.71.0] — 2026-10-17

- Sign-in and security has a password card: change your password with the current one, or add one to an account that signs in without. Every other device is signed out, the re-verify dialog opens first when an authenticator or passkey is enrolled, and a wrong current password or a weak new one is said on its own field.
- The sign-in page has "Forgot your password?": it emails a link to the address typed above, which signs the person in and opens Sign-in and security at a "Choose a new password" card that does not ask for the old one. If the link was opened too long ago to stand in for the old password, the card asks for it after all and says why.
- A sign-in link can be asked for as a password reset: `POST /auth/login/start` with `grant_type: 'link'` takes `purpose: 'reset'`, which emails "Reset your password" instead of "Sign in" and lands the person on the password form once the link has signed them in. The limit on how often an address can be mailed, and the answer for an address with no account, are the sign-in link's own.
- `PUT /auth/password` sets or changes the signed-in person's own password (`sdk.authentication.factors.setPassword`). It needs the current password when there is one, unless a sign-in link was used in the last ten minutes, and a recent authenticator or passkey once one is enrolled. Every other session of the account is signed out, and each of its email addresses gets a notice that the password changed.

## [0.70.2] — 2026-10-17

- A new setting, "How hard the production model thinks" (`llm.productionReasoning`), sets the reasoning effort for writing and re-drafting each turn of a production, the way `llm.breakReasoning` already does for breaks. It defaults to A little, which is what every turn asked for until now. On a model that thinks at length even then, every phone-in and co-host banter failed as "came back empty twice" because one turn ran out of time or room before it said anything. Not at all fixes that.

## [0.70.1] — 2026-10-17

- Dependency updates: `@maroonedsoftware/comms` 0.3.0, `koa` 4.1.3, `servercore` 0.4.1, `discord` 2.1.1, `slack` 3.3.1, `telegram` 2.1.1 and `rhapsode-sdk` 0.1.27. The `comms` release only adds two optional fields to an incoming event, so nothing the station does changes.

## [0.70.0] — 2026-10-17

- The station keeps its numbers over time. Its listener count is recorded once a minute into a new `metric_samples` table, folded into hourly rows every hour, and kept for a week at the minute and thirteen months by the hour. Both windows are housekeeping settings, and zero keeps everything. Nothing reads the table yet: the trends page and the work, model and backlog numbers come next.
- The station can send its numbers to your own OpenTelemetry collector. Settings has a Telemetry section: name a collector (OTLP over HTTP), add any headers it needs (kept encrypted, like a password), and each minute's listeners, work, model and library numbers go there as well as to the Trends tab. A collector that is down is logged once and never holds up the station.
- The station can keep your other services' metrics beside its own. Turn on "Take metrics from other services" under Settings, Telemetry, and point an OpenTelemetry exporter (OTLP over HTTP, JSON) at the station's address followed by `/api/otlp` with an operator's API key. What arrives is kept like the station's own numbers and drawn on the Trends tab under "From your other services", one metric at a time. Each metric keeps at most 50 label sets by default, so a service that labels every request cannot fill the disk. The Trends charts also draw a lone reading as a dot rather than leaving it invisible.
- The station can send its traces to the same OpenTelemetry collector as its metrics: every job as a trace, with the plugin and model calls it made inside it and a link to the job that queued it, sent once a minute. On whenever a collector is named, with its own switch under Settings, Telemetry.
- The station's numbers can be read back: `GET /metrics/series` answers any of them over a range, by the minute for two days or less and by the hour beyond, and `GET /metrics/names` lists every metric it holds with its labels. Both need a signed-in listener or operator, like Check-up. The SDKs carry them as `sdk.metrics.readMetricSeries` and `sdk.metrics.readMetricNames`.
- Check-up has a Trends tab: the station's numbers over 6 hours, a day, a week, a month or a year. It shows how many were listening (now, at most and on average), how many tokens the model read and wrote and how often a call failed, which job queues and plugin calls took the time, and how the library's cached and measured counts and the media on disk have grown. A stretch the station was not running shows as a gap, and each section loads on its own, so one that cannot be read leaves the rest of the page working.
- The station's numbers now include its work and its model: how long each job queue, plugin call and model call took, how many tokens each kind of decision asked the model for, how many of them failed, and, as they change over the day, the library's size, cached and measured counts, the model's queue and the media on disk. They are read off the timings the station already kept, so nothing is measured twice.
- Services using OpenTelemetry's JavaScript SDK can now send their metrics to the station. Its exporter streams each request without a declared length, and the station refused those with 411; it now takes them like any other.

## [0.69.1] — 2026-10-15

- The Rhapsode settings page draws again when two engines hold a voice (or a build) with the same id: it is offered once, labelled with every engine that holds it, and the station drops a repeated value from any plugin's suggestions rather than letting it fail the whole page.

## [0.69.0] — 2026-10-15

- Each job a model does (talk breaks, choosing records, reading articles, judging moods, saying what a record is about, the two persona passes, writing a character, and now productions) names a list of models, tried in order, rather than one. If a model fails before it answers, because its server is down, it answers an error, it times out or it has been retired, the station asks the next one on the list straight away, and asks the failed one last for the next minute so a dead server is not tried on every call. Settings → Words shows each list as a list box: add from every model your providers offer, move a model up or down, or remove it. Every model you had set becomes a list of one, and an empty list still means the plugin's default.
- A talk break that writes a band the way it is said now counts as naming it. "Booker T and the MGs" names Booker T. & the M.G.s: an ampersand and "and" are the same word, and an abbreviation with its dots dropped is the same name. Before, such a break was refused as naming neither record and the station's own template line aired in its place, which happened to 4 of 7 rehearsals of one persona.
- The timetable's now line, its today column and its **Today** button follow the station's clock rather than the browser's. An operator in a different time zone from the station saw the line at the wrong hour, and near midnight the wrong day marked as today.

## [0.68.1] — 2026-10-15

- A change of programme thanks every host of the show that ended, not only its lead. The co-hosts presenting beside them ride the changeover request, the model is told to thank all of them, and the station's own lines join their names ("Wayne and Garth") in the station's language. A co-host leaving while the lead carries on is thanked too, and nobody presenting the new show is.

## [0.68.0] — 2026-10-15

- Mail: a station can write its own invitation email. Settings → Mail has two new fields: "Invitation subject" and "Invitation message". The message is written in markdown and can use `{{station}}`, `{{role}}`, `{{inviter}}`, `{{link}}`, `{{until}}`, `{{androidApp}}`, `{{iosApp}}` and `{{guide}}`. A message is refused when it is saved if:

  - it leaves out `{{link}}`
  - it names a placeholder that doesn't exist
  - it uses a placeholder as a link that isn't an address
  - its link shares a line that can be left out

  A paragraph or list item whose placeholder has nothing to fill it is left out, so a line about the iPhone app appears once it is in the App Store. Leaving either field empty keeps the station's own wording. A stored message that cannot be used (one seeded by hand, say) is replaced by the station's own, and the log says why.
- Mail: Settings → Mail shows the invitation email as the station would send it now, under the form. It uses a sample link, sender and date, and has a switch between the listener and admin versions. The email is drawn in a sandboxed frame with a tab for its plain text, and saving new wording updates it. If the saved wording cannot be used, it says why instead of only writing a line to the log. Behind it is a new route, `GET /settings/mail/invitation/preview`, which needs `platform.manage`.
- Mail: the invitation email is written in markdown and rendered by a locked-down renderer. Raw HTML in it shows as text, it has no images, and its links can go only to `https`, `http` or `mailto` addresses. The wording is unchanged. The plain-text version now puts the link's address after "Make your account" instead of on a line by itself. This is groundwork for letting a station write its own invitation.
- Mail: the invitation email now links to the Android app on Google Play and to a guide on the deadair site. A listener gets "How listening works" and an admin gets "Your first hour on air". The iPhone app gets its own line once it is on the App Store. Until then the line is left out instead of being sent without a link.

## [0.67.1] — 2026-10-15

- Director: a show prepared before it starts no longer borrows "sounds like" picks from the show before it. The opening records are chosen a few minutes ahead, while the previous show is still on air, and the similar-artists walk seeded from that show's records whenever the new brief named nobody the library held. A bluegrass morning prepared after a night of heavy metal opened with Nile. A show prepared ahead now seeds only from the acts its brief names, and otherwise leaves its first refill to seed from its own records.

## [0.67.0] — 2026-10-14

- A character can now be several kinds at once. Each persona has `kinds`, the set of things it may be cast as (`host`, `caller`, `guest`, `newsreader`), alongside the single `kind` it had before, so one character can host a show and drop by somebody else's without being written twice. Anybody with `host` can present; anybody with `caller` or `guest` can be cast into a phone-in or a visit, and their ties to hosts work as they always did; the newsreader may host too, and still reads every bulletin alone. Nobody is cast onto a show they are presenting that night. `kind` is still answered and still accepted: it is the kind in the set that ranks highest, host first, so a client built before `kinds` reads the answer it always did, and a client that sends only `kind` gets a character of that one kind.

  On Voice, Characters, a character's editor has **What they do**, with a box for each job (Hosts, Rings in, Reads the news, Drops by), and a character who does several is listed once with a badge for each of the others. The ties to hosts are worded "Drops by" for somebody who only drops by.

  An exported character file is now `deadair.persona/3` and carries `kinds`. A `deadair.persona/2` file still imports as it stands, its `kind` read as a character of that one kind, and the import preview badges every job a character does besides hosting.
- Director: an act named in a brief no longer also counts as every shorter act whose name is part of it. A brief naming "Dirty Honey" and "The Darkness" was read as naming "Honey", a Polish pop group, and "Darkness", a Spanish metal band, because both were in the library. Each got a record of its own, and "Honey" seeded the similar-artists walk, which put a run of Polish pop into a rock show. A name now counts only where it stands on its own rather than beside another capitalised word.

## [0.66.0] — 2026-10-14

- Productions: a show with co-hosts now gets a banter, its presenters trading lines for a few minutes, every half hour without a format clock band. The spacing is the new **Minutes between banters** setting under Breaks, timed from the last banter the show aired, and 0 turns it off. A show presented by one host, a setlist, a feature and a show told not to talk get none.
- Productions: a `banter` band on the format clock is passed over on a show with nobody beside the host. It used to be commissioned anyway and fail at casting, leaving a failed banter on Productions every hour the band came round. A show with co-hosts still gets one at the band's time.

## [0.65.0] — 2026-10-14

- A schedule block that plays a playlist can pick it up where it left off. Switch on **Pick the playlist up where it left off** in the slot editor, and each time the block opens it starts with the record after the last one from its playlist that aired, rather than from the top, so a long playlist on a short block gets all the way through over several nights. An operator's takeover ending in the middle of the block no longer starts the playlist over. The editor shows the record the block will open on next, and **Start from the top** sends it back to the beginning; a record taken off the playlist, or choosing a different playlist, starts it from the top too. Through the API it is `resumePlaylist` on a slot, with `GET` and `DELETE /schedule/{id}/playlist-position`. The desktop app keeps the setting when it saves a slot.
- The backup news reader, used when no model writes the bulletin, reads more like a newsreader. Its "Now, …" handover names the artist as well as the record ("Now, The Cure with Pictures of You."). A Title Case headline is read in ordinary sentence case, keeping acronyms, brand names and any name the story itself capitalises. A publisher's doubled small word ("amidst an an ongoing dispute") is said once. And a story with only a teaser to read is left out when other stories have their article, so a bulletin no longer stops on "New music genre just dropped."
- Breaks: a talk break that names an artist the way a presenter says it ("that Stones track", "White Stripes is up next", "that Petty track") is no longer refused as naming neither record. A band counts without its leading "The" and by the last word of its name, and a solo artist by surname, when the short form is capitalised and long enough to be a name.
- Four fixes from the station's own log. Segments and pads measured at boot are no longer refused by the measurement sidecar, which used to see URLs signed before the bridge secret was loaded and failed the same files on every start. A listener closing the console mid-request no longer logs a 500 from the refresh-cookie step. Taking the queue back when nobody is listening no longer counts as the player failing to take a record, so three quiet spells can no longer skip a good one. And a break reopened for rewriting just before its turn is prepared again instead of being handed over with no audio and skipped.
- With thinking set to **Off**, a model that cannot switch thinking off entirely and refuses `none` is now asked for `minimal` instead, rather than having the thinking level dropped from the request. Dropping it left such a model on its own default, thinking at full length on every call, which made breaks slow to write and spent far more tokens than the setting asked for. The step-down is logged once per provider and lasts until the plugin is reconfigured; Low, Medium and High still go out as set. A server that does not know the thinking field at all still has it dropped, as before, and so does one that refuses `minimal` too.
- A break that back-announces a record whose title is six words or more and is sung in its own chorus, such as "Can't Get You out of My Head", is no longer refused for quoting the lyric. The lyric check now reads the break with the record names taken out, so naming the record is never counted as quoting it. A break that carries on from the title into the rest of the line is still refused.
- Requests: a request is placed once at a time, and only while it is still waiting, so two attempts that overlap can no longer put its record into the running order twice.
- Requests: a request waiting on its record's audio is placed the moment the audio arrives, rather than at the next minute's retry, so it no longer lands a record later than it had to when the running order moved on in between.
- Requests: a listener's request may now take the place of the station's own talk break or ident near the head of the running order, rather than stepping past it, so it airs a record or two sooner and is far less often held back for want of a quiet gap. Bulletins, changeovers, welcomes, stories, productions, talk-over cues, dedications and anything an operator placed keep their places.
- The rotation fills a narrow broadcast and spaces shared acts better. When every record a broadcast may play has aired inside the repeat window, the station now lets the ones longest off air back in rather than running short, and says so on the activity feed. An act credited in second place ("Mira Stone" in "Ada Vale & Mira Stone") now counts for artist spacing when the library knows that act on its own, so two credits sharing it no longer air back to back. The similarity walk no longer fetches records by artists the rules will refuse, and the model choosing records is told which artists are held, so fewer of its picks are dropped.

## [0.64.0] — 2026-10-14

- A never-play rule can refuse live recordings: `field: version` with `value: live`. It reads the version markers on a record's title and album ("War Pigs - Live", anything from "Live in Nottingham"), never the word wherever it appears, so "Live Wire" and "Live And Let Die" still play. The console offers it as **Live recordings** beside Genre and Tag under Programme, Leans and rules. Like every never-play rule it is absolute, and can hold only for some schedule blocks, hours, seasons or modes.

## [0.63.0] — 2026-10-14

- A schedule slot, and a broadcast put on air by hand, can name moods to steer away from with `avoidMoods`. A record a model judged to be in one is half as likely to be picked for the whole of the slot, and never kept off the air for it: the judgement is right about half the time, so refusing a record outright stays a never-play rule's job. The console's slot editor sets them under **Steers away from**, and the desktop app keeps a slot's avoided moods when it saves the slot.
- The station can now send events to your own servers, such as a Home Assistant webhook trigger or an n8n workflow. Add an event destination with `POST /events/destinations` and its address; the answer carries the destination's signing secret, which is shown once (`POST /events/destinations/{id}/secret` makes a new one). `POST /events/destinations/{id}/test` sends it a test event and says what it answered, and `GET /events/destinations/{id}/deliveries` lists the latest attempts. Every delivery is a JSON POST signed in `Deadair-Webhook-Signature` with a timestamp in `Deadair-Webhook-Timestamp`. Addresses on your own network are fine; a redirect is never followed. The station sends `track.started` as a record begins, `talk.started` when it starts speaking, `production.started` when a phone-in or a guest begins, and `programme.started` for a podcast episode or a reading, each at the moment listeners hear it, so a light can follow what is on air. `station.onAir` and `station.offAir` say when the station starts and stops, and why. `request.received` says a listener asked for a record, from an app, the console, a party pass or a chat, with how it stands and any dedication. A destination can ask for only some of them (`events`, empty for all, `GET /events/types` for each with an example). An event that would arrive after its record has finished is dropped rather than sent late, and a destination that fails twenty deliveries in a row is turned off, with a line on the activity feed; turning it back on resets the count. In the console it is Settings, Event destinations: add one, send it a test, read what it has been sent, and turn it back on after the station turned it off. The same operations are in every SDK; the routes that return a secret are not MCP tools.
- A refill whose model goes quiet no longer airs a record just because its title holds the act that was searched for. Searching `Little Richard` had put Eddie Murphy's stand-up bit of that name on a rock and roll hour; a searched record now counts only when its artist, a featured artist or one of its styles answers the search.

## [0.62.1] — 2026-10-13

- A record whose cover the station had not cached yet now shows its artwork on a BluOS player. The stream advertised that cover as a bare `art/source/<token>` path, which BluOS ignores because it only fetches a URL that ends like an image; it now carries `/cover.jpg` like every other cover the station sends.
- A break on a co-hosted show wears the portrait of whoever is speaking it, not the lead host's. A break with no picture of its own showed the broadcast host's face whoever was talking, so every one of a co-host's breaks went out under the other presenter's picture. A speaker with no portrait now shows the station's logo rather than the host's face.
- Check-up's Listen list says how to put the station on HomePods, Sonos, Chromecast or Alexa speakers through Music Assistant: add the MP3 address there as a custom radio station.
- Voice badges a co-host as on air beside the host presenting. A show the schedule gave a co-host used to mark only the one writing the breaks, so the second presenter looked off air. A persona now carries `coHosting`, read from the same running order as `presenting`.

## [0.62.0] — 2026-10-13

- The party page offers "Play it anyway" on a request the station turned down for its own taste, and pressing it asks for the record again past those rules. The new request shows in Your requests like any other.
- A listener can overrule the station on a request it turned down for its own taste. When a request is refused because the record aired lately, its artist played too recently, it is disliked, it falls outside the show's period or it is longer or shorter than the station plays, the request comes back `overrulable`, and `POST /requests/{id}/insist` asks for it again past those rules. The new request is decided like any other: one at a time, the cooldown, the line and operator approval all still apply, and each refusal can be insisted on once. A never-play rule, a clean-only station with no clean copy, and a record no source can play are never overruled, and those refusals now say so plainly rather than blaming the rotation. The MCP endpoint offers it as `insist_on_request`.

## [0.61.0] — 2026-10-13

- Settings, Appearance has a Clock choice: 12-hour, 24-hour, or as each screen has it (the 24-hour on-air clocks and 12-hour feed stamps the console drew before). It covers every time of day the console shows, from the clock in the header to the schedule grid and the date pickers, and it is remembered on that browser.

## [0.60.0] — 2026-10-13

- People: an admin invites somebody into the admin or listener role from Settings › People, and looks after everybody's account afterwards. An invitation is a single-use link for one address and one role (a week for a listener, two days for an admin), shown with a QR code to send however you like or emailed by the station when mail is set up. The link opens a page of its own where the person chooses a password and sets up an authenticator app or a passkey, and the account is made in one go; nothing happens until they press a button, so a mail scanner opening the link uses nothing up. Each person's entry shows how they sign in, where and when, and lets an admin change their role, sign them out everywhere, reset a lost second step (the person is emailed), or switch them off and back on. Nothing is ever deleted, an admin never changes anybody's address, nobody changes their own role, and the station always keeps an admin.

  Passkeys work in the browser: enrol one under Sign-in and security, use it at the sign-in second step and to confirm a change, or sign in with one alone. A passkey is bound to the address the station is deployed at. The phone apps still use an authenticator.

  Somebody without the admin role who signs in to the console sees their own account and how to listen, not the desk. A switched-off account is refused at sign-in with its own error code.

## [0.59.0] — 2026-10-12

- Phrasings can name a record's album and year with `{{previous.album}}`, `{{previous.year}}`, `{{next.album}}` and `{{next.year}}`, wherever the running order knows them. Edition furniture such as "(Deluxe Edition)" is left off the album as it is off a title, and a phrasing that needs one of them is skipped, or drops its optional part, for a record that has none. The persona editor no longer flags them as unknown.
- Phrasings can name the part of the day with `{{clock.daypart}}` ("this morning", "this afternoon", "this evening", "tonight"). Unlike `{{clock.rough}}`, which needs `clock.namesTheTime` switched on, it is filled on every break that knows when it airs, in the talk, news, weather, date, welcome, changeover and warm-up phrasings. A break that says it is claimed only until that part of the day ends, so one that slides past noon is rewritten rather than aired. The persona editor no longer flags it as unknown. A date break whose phrasing also said the time is now claimed only as long as that time holds, rather than all day.
- Phrasings can name the day of the week with `{{clock.weekday}}` ("Friday"), in the station's own time zone, wherever `{{clock.daypart}}` is filled. A break that says it is claimed only until the station's midnight, so one written late on a Friday and moved past midnight is rewritten rather than aired. Like the time and the greeting it is English, so a station broadcasting in another language never fills it. The persona editor no longer flags it as unknown.
- Generating a persona now asks for a sixth phrasing that names the part of the day with `{{clock.daypart}}`, so a new character has a time-aware line that airs on a stock station. The fifth, built on `{{clock.rough}}`, airs only when `clock.namesTheTime` is on.

## [0.58.1] — 2026-10-12

- A persona audition now shows the host each sound effect's cue and placement, as an on-air break does. Before, an audition offered the soundboard as bare names, so a cue set on a pad could not be auditioned at all.

## [0.58.0] — 2026-10-12

- One of the station's own shows can read the news. Choose the feeds it reads and how many hours back, and each episode is made from the newest stories on them, stating only what it can find in them; a story you keep off the air is kept out of the episode too. The News in depth starting point reads every feed the station has over the last day until you narrow it. Asking for an episode when the feeds had nothing in the window says so rather than queueing one. In the API, `OwnShow` carries `newsFeedIds` and `newsHours`.
- The station can make shows of its own. Library, Podcasts has a Your shows section above the shows the station carries: a show is a saved recipe (what it is called, who presents it, how long an episode runs, and what an episode is about when nobody gives it a topic), with Wind-down and News in depth offered as starting points. Make an episode takes an optional topic, something to read first and a time to air, and the episode is made and aired like any other production, appearing under its show with how far along it is. In the API, `/podcasts/own` lists, creates, updates and deletes the shows, `/podcasts/own/{id}/episodes` lists a show's episodes and asks it for one, and `Production` carries the `showId` of the show it belongs to.
- A production can be given notes: the facts it may state, one short note each. Given notes, a podcast says nothing as fact that the notes do not give, and each beat is handed only the notes it covers; left without, it talks from general knowledge and keeps the specifics vague, as before. The console's production form has a Notes box (one per line), and the list says how many notes a production was grounded in. In the API, `ProductionRequest` and `Production` carry an optional `notes` list.
- A production can be made from a web page. Give a source an address instead of pasted text, or give an episode of one of your own shows a page to read first, and the station reads the page before writing anything and states only what it finds there. The page is read by the RSS plugin, under the same permission to open the web it already asks for to read the stories behind headlines, so that permission now also covers pages you name; a page it cannot read fails the production with the site's name. For plugin authors, a `news` plugin may implement the optional `readPage(url)`, and `readDocument` and `extractTitle` in the SDK read a whole page and the title it gives itself.
- A production can research its own subject. Tick Research it on your trusted sites when asking for one with nothing to read, or set one of your own shows to research every episode, and the station searches the sites you trust in the web search plugin, reads what it finds there and states only that. It never reads a site you have not trusted, and when none of them has anything the production fails with that reason rather than being written from general knowledge. For plugin authors, an `enrichment` plugin may implement the optional `enrichTopic({ query })`, answering with `documents` as `enrichArtist` does.
- A production can be handed sources to read: pasted text, each with a title. Given sources and no notes, the station reads them before writing anything and keeps as notes only the claims whose words it can find in them, so a podcast made from an article states nothing as fact that the article does not say. One whose sources give nothing usable fails with the reason rather than being written from general knowledge. Productions have a new state, `researching`, while their sources are being read; the console and the desktop app call it "reading its sources", and it can be stopped like any other stage. The console's production form has a Sources section. In the API, `ProductionRequest` and `Production` carry an optional `sources` list, and a source with no text is refused.
- A production asked for at a time now airs at that time. It used to go into the running order the moment it was finished, so a podcast queued for eleven at night aired whenever its last beat was joined, and one a `podcast` band on the station clock commissioned three hours ahead aired up to three hours early. A finished production with a time now waits, ready, for the first gap at or after it. The console's production form has an Air at field for it; left empty, a production airs as soon as it is made, as before.
- A break that runs past the word ceiling no longer loses the line introducing the next record. When the cut would keep the back-announce and drop the hand-off, it now drops sentences from the middle instead, so the record coming up is still named. When the hand-off cannot fit at all, the break is cut as before.

## [0.57.0] — 2026-10-12

- An operator can ask the station for a break now, rather than waiting for the format clock: `POST /director/air/breaks` takes a `kind` (`news`, `weather`, `almanac`, `talkbreak`, `story` or `jingle`), an `urgency` (`next` unless told otherwise) and an optional `topic`, such as a news category or a weather place. The station decides where the break goes. When it declines (breaks are off, it has no voice, or the same request went in under a minute ago) the answer gives its reason instead of failing. The same operation is in every SDK and is the `request_a_break` MCP tool.
- A show whose brief names artists now gives part of every hour to the artists it has played least recently, without waiting on the model. It takes a top track from each, one per artist, so the artists at the end of a long brief get played even when the model runs out of time near the top. The share is a new setting, "How much of each batch comes from the artists a brief names" (0.4 by default; 0 turns it off). It needs a similarity plugin that can list an artist's top tracks, such as Last.fm or Deezer.
- When a show's brief names artists, the model choosing its records is now given those artists in the order the station has neglected them, with how long ago each last played, and told to search for them in that order. Before, it worked down the brief from the top and often ran out of time before reaching the artists at the end, so a few acts at the start of the list took most of the show.
- When the model runs out of time before choosing a set, the station now fills the hour only with records that match what the model searched for. Before, it took one record from every artist the searches had turned up, including records that only contained the search inside another word, so a heavy-metal hour whose model searched for Dio aired "Mr. Vain - Original Radio Edit" and other radio edits. If nothing the searches found matches, the refill moves on to the station's other sources, as it did before this fallback existed.
- The station's library search now matches whole words, so the model's search for an artist or a style no longer turns up records that only contain the search inside another word. Searching for Dio used to answer with every "Radio Edit", "Audio Remix", Diopter and Dior in the library; it now answers with Dio. A style still finds the longer styles it is part of, so metal finds heavy metal. Searching for part of a word, such as "Metalli", no longer finds anything. The console's catalog filters and the listener request search are unchanged.
- When a show's brief names artists, the part of each hour taken from similar artists now starts from the named artists the station has played least recently, instead of from the last few artists played. Before, a show that kept returning to a handful of big names found more artists like those same names; now it reaches out from the rest of the brief.

## [0.56.0] — 2026-10-11

- Importing a persona file no longer replaces a character you already have. A character in the file whose key matches one on this station is now skipped by default, and the import dialog in the console and the desktop app says so and offers Replace on that row. In the API, `POST /personas/import` and `/personas/import/preview` take an optional `replace` list of keys to rewrite, a plan entry's `outcome` can be `skip`, and the result counts `skipped`. A caller that relied on an import overwriting a matching character now has to name it in `replace`.
- A news story read from a publisher's page no longer carries the publisher's own pitches into a bulletin: a broadcaster's membership ask, a "Read more:" link to another story, a writer plugging their own book or newsletter, and an editor's note set entirely in italics are all left out, the way a sponsor's message already was.

## [0.55.0] — 2026-10-11

- A persona's quirks are rows now, each with how often it applies: Always, Often, Occasionally or Rarely. Every existing quirk is Always, so nothing a station says changes yet. In the API a quirk is `{ text, cadence }` rather than a string, and persona files are `deadair.persona/2`; the console still imports a `/1` file, upgrading its quirks as it reads it.
- Writing a character from a description now also asks for up to three habits, things it does only now and then, and fills them in as quirks set to Occasionally rather than as rules sent on every break.
- A quirk set to Often, Occasionally or Rarely is no longer sent with the rules on every break. The station draws for it on each talk break, about one break in two, four or ten, and when it comes up the writer is told this is one of those times; at most one such quirk reaches any break, and bulletins, welcomes and weather never get one. Auditions draw for it the same way, so you hear it before it airs. A quirk that said "once in a while" in its own words was written almost never, because a writer with no memory of the last break reads that as "not this time".
- A news bulletin no longer reads the same story twice when two feeds carry it under the same headline. The repeat is dropped before the station counts out its stories, so the bulletin still reaches the length it rolled.
- The newsreader now introduces themselves by name at the top of a bulletin ("This is Walter, here's the news"), in both the model-written bulletin and the station's own phrasings. A station with no presenter name set reads the news as before. A newsreader whose character has a sign-off may now say it after the last story, before handing back to the music.
- The playlist import's link field now names every source a link can come from: Spotify, YouTube Music, Apple Music, Pandora, Navidrome, Jellyfin, Emby and Plex. The lyrics source setting no longer says the words are never shown, since the listener apps and the record page show them.
- Two shipped characters' now-and-then quirks carry a cadence instead of saying "now and then" in a rule: the late-night host admitting what he is thinking about, and the conspiracy host's cold open of tabloid questions. This reaches a fresh station, or one restoring the shipped characters; a character already on your station keeps its sheet as it is.

## [0.54.0] — 2026-10-11

- Apple Music playlists can be imported by pasting their link under Library, Playlists, Import. The plugin recognises the link its share button writes, an embed link and an old iTunes link, and reads the playlist in the station's own storefront. Reading one needs a MusicKit key: without one, the import says so instead of showing an empty playlist. A playlist the station's storefront does not carry is reported as not found, and neither refusal counts towards setting the plugin aside.
- The Emby plugin is now an enrichment source too. It passes on what Emby knows about the library:
  genres, years and release dates from your files' tags, and an artist's biography and picture when Emby
  has one. It sits behind MusicBrainz, filling gaps rather than overruling it.

  Emby labels the MusicBrainz ids it reads, so a release group or artist id from your tags reaches the
  station's own records. Emby keeps no recording id, so a track's recording is left for MusicBrainz to
  resolve.
- An Emby music provider, bundled. Point it at your server with an API key from Emby's server settings
  and the user to read the library as, and the station can search the library, sync its playlists (plus
  an Everything playlist that is the whole library), and air the original files or an MP3 or Opus
  transcode.

  Emby cannot list audio playlists apart from video ones, so every playlist the user can see appears,
  and a video playlist brings no records. A search for a period leaves out tracks whose files carry no
  year.
- A timed lyric line can now carry the timing of each word in it. `LyricLine` gains an optional `words` (each piece's start and its text, joining back to the line exactly), the LRCLIB plugin reads enhanced LRC's per-word tags into it instead of throwing them away, and the station stores them beside the line, dropping a line's words whole when they do not add up.
- A `secret` config field, or a `secret` column of a `list`, can name the address it is sent to with `sentTo`. The manifest schema refuses a `sentTo` that names no `url` or `string` field (or column) in the same form, and `sentToProblems` answers the same question for any form.
- A news or weather bulletin that opens with a greeting ("Good morning") now counts the greeting as a time claim. Before, only the clock counted, so a bulletin written just before noon and moved later by the running order still aired its "Good morning" in the afternoon. It is now written again once the greeting stops being true.
- A console page left open after its session ends no longer keeps asking the station for updates. The Desk, the checkup page, the cast menu and the presenting banner used to poll every few seconds regardless, and one open Desk was refused 2,680 times in 43 minutes. When the session ends, the console now checks straight away: if the sign-in can be renewed it stays on the page, and otherwise it goes to sign-in and comes back to the same page afterwards.
- A first listener now hears the station start on its first record instead of a few seconds of the station ident. When somebody tuned in to a station that was waiting for an audience, the stream played the bundled ident for 5 to 12 seconds while the first record downloaded, and the log called it the station airing its local bed instead of the running order. The stream now stays quiet for those seconds and starts on the record the moment it is ready. If the first record takes longer than 15 seconds, the ident plays as before.
- A model-written break that failed part-way now records what its finished steps cost. The Scripts page's Tokens figure was blank for an attempt that spent a generation and then hit a provider error, so a failing model read as free. A production beat whose model fails now leaves a `failed` row on the Scripts page at all, carrying the same figure, where it used to leave nothing. The figure is a floor: the generation that failed is never counted, and an attempt that failed on its first step still shows none.
- Timed lyrics already fetched from LRCLIB are looked up once more, in the background at the lyrics walk's usual pace, so records whose lyrics time each word gain those timings. The words already stored keep showing throughout, and a record LRCLIB no longer matches keeps the lyrics it had.
- The lyrics routes now serve a timed line's words when its source timed them. `LyricLineDetail` gains an optional `words`, each piece with the time it starts being sung and its text, the pieces joining back to the line exactly, so a player can light the word being sung. Lines from sources that only time whole lines are unchanged.
- A new install now seeds a second off-air news category, "Programmes and promos", beside "Shopping and sponsored". It keeps a publisher's own show listings, puzzles and episode promos out of bulletins (a station read "the Wait Wait guest for October 10 is Margo Price" as news). It matches listing phrasing such as "guest host", "this episode" and "puzzlemaster"; add the names of the shows your feeds carry to finish it. An existing station can add the category on the news topics page. The news writer is also told to leave out a listing for a show, a puzzle or an episode.
- A show you add to the schedule over the current time no longer goes quiet for a couple of minutes when it starts. A show that is only a brief has its first records chosen ten minutes before it begins, but one added (or moved) so that it is already on had no such warning: the station switched to it at once with nothing to play and stayed silent while the records were chosen. The station now keeps the current show playing while it chooses the new one's opening records, and switches over as soon as they are ready, or after five minutes at the most.
- A phrasing now reads only its own placeholders. A record whose title or credit carried something that looked like one, such as `Song {{station.name}}`, aired with the station's name in its place when the phrasing named it inside an optional part, and one titled `Song {{station}}` quietly ruled out every phrasing that named it there. Titles now air exactly as written. A placeholder named after a built-in property, such as `{{toString}}` or `{{constructor}}`, is now reported as unknown in the console and the persona import preview instead of airing "[object Object]" or failing the break. The station's own phrasings say exactly what they said before.
- A failed lyrics or enrichment plugin call is now logged as one warning instead of two. The plugin host's "plugin call failed" line stays and carries the operation and the failure count. The lyrics and enrichment passes now write their own line, with the record it was about, at debug level.
- A production beat that came back empty, was asked again, and then failed now keeps the empty attempt on the Scripts page, with its tokens, beside the failed one. It used to record only the call that failed.
- Two requests that arrive together (a double tap in the app, or the app and a linked chat at once) no longer both get through. The database now holds one open request per person and one per record, and the second of two overlapping requests is answered as declined with the same reason it would have had if it had arrived a moment later. Any duplicate open requests already present are let go when the station updates, keeping the oldest.

  A listener asking for a record from a music provider is now refused before that record is taken into the library when they would be refused anyway (requests off, off the air, a request already in, the cooldown, or the line full), so a refusal no longer adds a record to the library. That refusal is answered as declined with its reason as before, but it is not kept, so it does not appear in the listener's own list afterwards.
- A stored key, token or password is no longer kept when the address it is sent to moves to another server. Saving a new server address for Jellyfin, Emby, Plex, Navidrome, Kokoro, Chatterbox or a model provider without typing its key again is refused, with "Enter it again: the address it is sent to changed." under the key, so nobody allowed to edit a plugin's settings can point it at their own server and collect a credential the console never shows them. The same holds for the mail password when the SMTP server changes, and for a sign-in provider's client secret when its issuer moves. A change to the path on the same server (a `/v1` to a `/v2`, a Keycloak realm) keeps the key as before. A plugin's secret submitted as an empty string is now treated as cleared by the settings check too, which is what the save already did.
- The nightly pass that thinks up your characters' stories now looks only at the station's own music: its library, your ratings, similar artists and the charts. It used to be offered every tool the station has, including web search, the news, the weather and what happened on today's date, so text from the open web could end up in a story, and on a character allowed to grow by itself be kept without anybody reading it. A detail added to an existing story by such a character is now checked against the character's sheet before it is kept, as new stories and new parts of a story already were.
- A talk break that names a record the wrong way round ("Black Sabbath by War Pigs") is now refused. The model is asked once to say the same break with the title before the artist; if it gets it wrong again, the persona's own phrasings write the break instead. The refusal shows in the script history as `swapped-credit`, with the words it caught.
- The weather plugin no longer asks a failing service again on every call. After a refusal or an error it leaves that question alone for a minute, or for as long as the service's `Retry-After` asks (at most fifteen minutes), and answers nothing meanwhile rather than a stale reading; the first failure is still reported. A place nothing could find is remembered for an hour, and callers asking the same thing at once share one request. A connection test always asks, and any answer from the service ends the wait for everything else.

## [0.53.0] — 2026-10-11

- A record whose audio could not be fetched for measuring is now tried again after an hour instead of a day. A file that would not decode still waits a day, because retrying it means downloading and decoding the same bytes again. The analyzer's own reason is stored with the failure (`track_analysis.failure_code`). `PluginError` gains an optional `upstreamCode` (`withUpstreamCode`) for an upstream's own name for a failure, and the analysis capability exports `ANALYSIS_FAILURE_CODES`, the three values it understands.
- Image: three more tags, `apple`, `slim-apple` and `full-apple`, which are `latest`, `slim` and `full` with the Apple Music player running inside the station's own container. Each publishes its release and release-line tags beside it (`apple-0.53.0`, `apple-0.53` and so on). The other three tags are unchanged and do not carry Chrome.
- Apple Music: a catalog plugin that searches Apple Music with no developer key, and `stream/apple-player`, a container that plays a record in Apple's own web player and serves the capture over the same signed `GET /track/{id}` contract the Spotify shim answers. The plugin host gains `trackFetcher.servePlayer`, a provider may ask for a longer fetch budget for audio that arrives in real time, and the director no longer chooses a binding to deliver a record when its plugin cannot produce audio.
- The Jellyfin plugin is now an enrichment source too. It passes on what Jellyfin knows about the
  library: genres, years and release dates from your files' tags, and the biographies and pictures its
  own online lookups found. It sits behind MusicBrainz, filling gaps rather than overruling it.

  Jellyfin labels each MusicBrainz id it reads, so a recording, release group or artist id from your
  tags now reaches the station's own records, and an id the station already holds confirms or rules
  out a match.
- A Jellyfin music provider, bundled. Point it at your server with an API key from the Jellyfin
  dashboard and the user to read the library as, and the station can search the library, sync its
  audio playlists (plus an Everything playlist that is the whole library), and air the original files
  or an MP3 or Opus transcode.

  Jellyfin's own search matches track names only, so a query is also read as an artist followed by a
  title, and titles are compared without regard to punctuation. A search for a period uses Jellyfin's
  year filter, which leaves out tracks whose files carry no year.
- Plugins: a new bundled Pandora plugin. With a Pandora account it searches Pandora's catalog (ISRCs included, so its records match copies the station already has), describes a record, lists the account's playlists and imports a pasted Pandora playlist link. Unofficial: it signs in the way Pandora's Android app does, and works only from the US.
- Plugins: Pandora can now air its records on a Pandora Premium account. The station asks for a chosen record, downloads Pandora's audio ahead of air like any other provider's, and tells Pandora when each record starts and ends, the way Pandora's own player does. On an account without Premium, Pandora refuses each record and the station plays from its other providers.
- Guests at a party can ask for records without an account. Start a party and the station gives you a pass to show as a QR code; whoever scans it can search, request a record with a dedication, and follow their own requests, held to the same one-at-a-time, cooldown and approval rules as any listener, and nothing else. The pass lasts as long as you choose (six hours by default), and ending the party turns every guest away at once.
- The Plex plugin is now an enrichment source too. It passes on what Plex's metadata agents know about
  the library: each record's label, release date and styles, each track's moods, and each artist's
  biography, picture and MusicBrainz id. It sits behind MusicBrainz, filling gaps rather than
  overruling it.

  Plex's album and track MusicBrainz ids are a release and a track, not the release group and recording
  the station keeps on its records, so they are kept alongside the other ids without being written
  over either. An artist or record whose Plex id changed after a rescan is found again by name.
- A Plex music provider, bundled. Point it at your Plex Media Server with your Plex token and the
  station can search its music libraries, sync its audio playlists (smart ones included, plus an
  Everything playlist for each music library), and air the original files.

  Plex's own search matches track titles only, so a query is also read as an artist followed by a
  title. A search for a period leaves out tracks whose year Plex does not know.
- Plugins: a stream provider can now implement the optional `reportPlayback(trackId, report)` to hear when one of its records goes to air (`started`) and when the next item takes over (`ended`, with the time heard). The station sends these as background jobs off the moment each record airs, and only to providers that implement it, for services that expect the client that fetched a record to say it is being played.
- An artist inside a joined credit now counts against that credit's spacing. A record credited "Yusuf / Cat Stevens" and one credited "Cat Stevens" were two different artists to the cooldown, the queued-artist hold and the rule that keeps one act off its own heels, so each could follow the other within minutes. The spacing rules now treat two credits as one act when one, whole, is inside the other at a join (a slash, a bullet, an ampersand or a comma with a space beside it), so "Air" stays apart from "Air Supply" and "Jay" from "Jay-Z". Identity is unchanged: a dislike, a veto, a never-play rule and the play history still match the lead artist exactly.
- The presenter is now told where the station is. Every model-written break (talk, welcome, news, weather, the date, story, changeover, dedication) and every production turn spoken from the studio states that Station location is the only place the presenter may call "here", "home" or "our city", and that a persona's home town or the station's own description never changes that. With no location set, the presenter is told not to claim one at all. A presenter styled as being from somewhere else no longer says "here in" that place on a station broadcasting from another. A break that does it anyway is refused and asked once more without the claim, falling back to the station's own phrasings if it repeats it (English stations only).
- The history page no longer tells an operator to turn on `llm.captureWrites` when a prompt was not kept. It names the setting the way the console shows it, "Keep the prompt and the raw answer", and links to the Words page in Settings where it lives. Two station errors that told an operator to set `stream.publicUrl` or `stream.speakerUrl` now name "Public URL" and "Address for speakers" under Stream in Settings.
- A record whose measurement was cut short is now measured again. The analyzer answers a transfer that stopped early as a successful but incomplete measurement, which the walk never retried and every reader ignores, so the record aired with no levelling and no cue points for good. It is now retried after an hour, then on a doubling wait capped at a day, so a record whose provider's claimed length is simply wrong costs one attempt a day rather than one an hour.

  A podcast episode is no longer turned up past what its peak allows. Its level was corrected with the record cap of twelve decibels but none of the peak check a record gets, so a quiet master could be lifted into the limiter for the length of an episode. A cut is still always made; a boost now goes only as far as the headroom under the measured true peak, and not at all when no peak was measured, which today is every episode. A book or column the station reads out itself keeps the boost the station's own voice gets.
- An unauthenticated request under `/webhooks/` is no longer treated as a fully trusted vendor. Nothing verifies a vendor's signature yet, so a vendor actor is now denied everything instead of granted it.
- The bundled Pandora plugin is now actually loaded by the station. It shipped in the image and the docs called it bundled, but the API never listed it among its bundled plugin directories, so a station never discovered it.
- A plugin error now carries its upstream's own failure code in one place, `PluginError.upstreamCode`, which takes a number or a string. The Deezer, Last.fm, Navidrome and Spotify plugins each kept that code in a field of their own (`apiError`, `subsonicCode`, `reason`), where it was lost when the host wrapped the error. They now set it with `withUpstreamCode`. The host logs it beside the upstream status when a plugin call fails a request, and never sends it to a client.
- Playout: when a provider refuses a record's audio because the account is busy (`unavailable` or `rate_limited`: a stream playing on another device, a spent quota, a plugin mid-reload), the station puts the fetch off and asks again later instead of counting it toward writing that copy off. Before, an hour of a shared account in use elsewhere could bench every record the station tried in that hour.
- Analysis: the measurement sidecar fetches only `http` and `https` urls, and refuses a redirect that leads to a private address unless it stays on the origin it was asked for or is named in `ANALYSIS_ALLOWED_ORIGINS`. The station's own audio and segment urls are fetched as before.
- The presenter now says weather units as words. `12°C`, `41°F`, `15 km/h` and `20 mph` used to reach the speech engine as written, so each engine read them its own way or skipped them. They are now said as "12 degrees Celsius", "15 kilometres per hour" and so on (singular after exactly 1). A unit with no figure in front of it is left alone. This applies to English stations only, like the other symbols.

## [0.52.2] — 2026-10-10

- A listener's dedication now airs directly in front of the record it was for, or not at all. Removing or moving the request, a dislike, or the record turning out to have no audio used to leave the dedication in the running order, where it was written again about whatever came next and aired in front of the wrong record. Now an insert aimed between the two lands outside them, moving either one moves both, and a dedication whose record has gone is dropped.
- A break already with the player keeps the record it announced. A shuffle, a replan or a request's follow-on used to replace the record after a break that had been handed over, so the presenter said "coming up" about a record the station then did not play. The record after a held break now stays in place and everything behind it is still free to change. The transport also no longer calls a break lost on the reading taken as the player starts it, which had sent it back to be rewritten while it was already on air.
- Playout: follow a track's audio redirects by hand and refuse a redirect that resolves to a private address, for consistency with the podcast and art fetchers. The first resolved address is still fetched as before, so a record served from an operator's own Navidrome or a station-side helper keeps working.

## [0.52.1] — 2026-10-10

- Each record's page has a Lyrics card: the words the station found, with the time of each line when the source has timings, which source they came from and in what language. It says when nobody sings on a record, or when nothing has been found yet and where lyrics are switched on. "Every source" lists what each lyrics source answered and when.
- `GET /nowplaying/lyrics` now carries `cueOutMs`, where in the file the record stops playing, and sends both cues only when the player was actually given them. The decoder counts its remaining time down to that point, so an app finds the line being sung as the cue-out (or the record's length) minus the time remaining.

## [0.52.0] — 2026-10-10

- A new show can travel from one artist to another. In Plan the station, a new show takes a From and a To artist; the station finds a way between them through artists your library holds, one record each, where every step is either a record the two artists are credited on together or a similarity source naming them alike, and Preview the route shows each stop and how it connects before anything airs. On air, the presenter can say how a record connects to the one before it. Over the API this is `routeFrom` and `routeTo` on `PutOnAirInput`, and `POST /director/route/preview`.
- `docker exec deadair deadair-doctor` checks that a container is set up right and says what to fix, one line per check. It covers the data volume (mounted, and writable by the station), the two keys and where they came from, the database and whether its schema is current, the cache, the station's address, and whether the speech model's weights are downloaded yet. It also checks that the API is answering. It exits non-zero when a check fails. Why a running station is quiet is still the console's Check-up page, and the doctor points there.
- `curl -fsSL https://deadair.radio/install.sh | sh` installs the station with Docker Compose. It asks where to put it, which tag, which port and the station's address. Then it writes the compose file and `.env`, hands the data directory to the station's user, starts it, waits for the first boot and runs `deadair-doctor`. Running it again keeps the `.env` it finds.
- The station makes its two keys itself. Leave `KMS_LOCAL_ROOT_KEY` and `AUTHENTICATION_SESSION_JWT_PRIVATE_KEY` unset and the first boot generates both into `secrets/` in the data directory, then reads them back from there on every boot after. Installing no longer starts with two `openssl` commands, and the Unraid template no longer requires either field. A key set in the environment still wins, and the station warns at boot when a root key in the environment differs from the one it made. Back up `secrets/` with the rest of the data directory: losing the root key means entering every stored credential again.
- A schedule slot's mood can now be up to four stages the slot moves through in order: an evening can open leaning toward comfort and close leaning toward loneliness. Each refill leans into the stage its records will mostly air in, splitting the slot into equal shares; one stage behaves exactly as the single mood did. **Breaking for API callers:** `mood` on `ScheduleSlot`, `ScheduleSlotInput` and `PutOnAirInput` is replaced by `moods`, a list; existing slots and running orders are carried over as one-stage lists.
- A Compose install set up from `deploy/.env.example` now starts. That file's `DATA_DIR=./data` is the host side of the volume, but `env_file` handed it to the container as well. Inside, the station read it as where its data lives, so the database was never initialised, the cache refused its config and the voice could not find its model. `deploy/docker-compose.yml` now fixes the container's `DATA_DIR` at `/data` whatever `.env` says. Unraid installs were not affected.
- The lyrics the station has looked up can now be read by a signed-in app. `GET /catalog/tracks/{id}/lyrics` answers one record's words from the source the station believes, with the timing of each line when that source has it, or says the record is instrumental or that nothing has been found yet. `GET /catalog/tracks/{id}/lyrics/sources` lists what every lyrics source answered, and `GET /nowplaying/lyrics` answers the words of the record on air with when it started and where in the file it started playing, so a player can highlight the line being sung. All three are read-only, need the same sign-in as the rest of the catalog, are not offered to connected assistants, and serve only what "Look up the words of each record" has already fetched. The presenter is still never shown the words.
- Two new leans on the draw from your own library, both on by default and both in the rotation settings. **Bring back artists you like**: an artist you have liked who has not aired for three weeks (adjustable) is drawn half again as often until they come back round. **Play deep cuts**: a record from an album you like, or with another record on it you like, that has not aired in the 120 days of history the station keeps is drawn half again as often, and the presenter is told it is an album track the station has not played in months. Both read your ratings and never how often the station has played something, and neither ever keeps a record off the air.
- Replan and Shuffle no longer throw away what somebody else put in the running order. A listener's request and its dedication, the records a request show chose to follow it, a production, a break somebody asked for, and any record or segment the operator added all keep their places; only the station's own records are chosen again or reshuffled around them. Before this, a replan dropped a queued request, which then lapsed hours later as having left the running order, and lost a production outright.
- A listener's request search now asks the music providers on every search, not only when the library has fewer than three matches. Searching an artist you hold a few records by now also offers the rest of what the providers carry, after your own records and up to the page size. Still only while "Discover new music" (`rotation.discover`) is on, and each term's provider answer is still reused for a minute.

  The server now limits how often a request search can reach the providers, whatever is calling it (an app, the API directly, or MCP): twenty fresh provider searches a minute per account, and a hundred and twenty a minute for the whole station. Concurrent searches for the same term share one provider call. Past either limit the search answers with your library alone instead of failing, so a script hammering the endpoint cannot get your providers rate-limited or quarantined.
- A record you cut short with Skip is now drawn less often for a while: a quarter of its usual chance at first, recovering evenly over a fortnight (both adjustable as "Play what you skip less often" in the rotation settings). Only your own Skip counts, from the console, an assistant or a chat command; a record cut because you disliked it, or at a change of programme, does not. It is a lean and never a refusal. Skips are kept in a new `track_skips` table, with how far into the record you skipped and who pressed it.

## [0.51.0] — 2026-10-10

- A broadcast can be a request show. Put the station on air with `requestShow` and it plays as it otherwise would until a listener's request goes in, then replaces what it had planned after the request with records that sound like it, four by default or as many as `requestFollowOn` asks for, up to ten. A second request waits for the first one's records to play out, then gets its own. It needs a similarity plugin that can name records, and the activity feed says so when there is none. The running order now says when it is a request show and which records followed a request.
- A broadcast can carry its own request rules: `requestCooldownMinutes` and `requestMaxOpen` take the place of the station's request settings for as long as it runs. Plan the station has a Party night button that fills in a request show for a crowd (three records after each request, ten minutes between one guest's requests, ten waiting at once), and every field stays yours to change.
- The console can put on a request show. Starting a new show from Plan the station, and editing a rotation block on the schedule, both offer a Request show switch and how many records follow each request. In the running order, a record the station chose to follow a request is marked "after a request".
- A schedule slot can be a request show too, with `requestShow` and `requestFollowOn` on the slot, so a regular request hour goes on air as one at its changeover without anybody putting it on by hand.

## [0.50.2] — 2026-10-10

- No page, list or player is handed a music provider's cover address any more, cached or not. Albums, artists, tracks, the play history, the running order, provider playlists and `/nowplaying` all name a cover the station has not cached yet by a station address that fetches it on first view and serves it as the station's own, so covers show straight away while the provider's address, and any username or token in it, never leaves the station. The per-provider enrichment panels (an artist's picture, a record's or a track's artwork) follow the same rule. Anything a provider adds outside the fields the station knows is shown without any web address in it.
- A presenter no longer opens a new show on the line the last one just closed with. What the station has already said was remembered only within the current broadcast, so a stand-down or a restart wiped it while listeners were still tuned in. A show that has only just started now also avoids what the station said in the hour before it. A station coming back after a quiet night still starts clean, and the records a presenter may refer back to are still only the ones this show played.
- A dedication no longer says a listener-typed name that is not a name or that passes for the station's own. A name with no letters, one longer than a name, an address, or one that contains the station's name, its presenter's or a persona's (even with accents, a zero-width character or look-alike Cyrillic or Greek letters slipped in) is now said as "a listener", and a dedication to such a name leaves the name out. The request itself is placed exactly as before. A zero-width character inside a name no longer splits it into separate words on air, a chat display name is tidied and held to the same length an app's name is, and the check that stops the presenter reading a listener's message out word for word is no longer slipped by a curly apostrophe.
- Saving the model plugin's settings while a break was being written no longer counts against the plugin. A generation already under way now finishes, or fails with the provider's own reason, instead of failing with "used before init() or after dispose()", which the station counted as the plugin breaking and, three times over, took it off air.
- A break that needs the model no longer waits behind a search that has stopped answering. When the model was choosing records and one of its searches hung, the station kept waiting for that search even after a break had asked for the model back or the refill's time had run out, so the break gave up and was read from the plain fallback instead. The search is now abandoned the moment the model is taken back, the music providers still being asked are told to stop, no further searches are started, and the break gets the model straight away. A search stopped this way is not held against the provider, so it cannot take a working provider off the station.
- A slow refill is no longer joined by a second one asking for the same records. The station waited five minutes before asking again while a refill may now take twelve, so every slow one was doubled and both landed. It now waits for as long as a refill may run, and asks again soon after one comes back empty or could not be sent at all, which also covers a show that had nothing playing and stayed silent after a failed send. A show put on air by hand is no longer prepared again every minute while it plays. A refill, replan or show preparation that is stopped now lets go of the model and stops looking records up straight away, and the activity feed says when one ran out of time, and stays quiet when it was only the station restarting.
- A refill that runs out of time is no longer mistaken for one a break interrupted. The station gives the model three minutes to choose an hour's records, and a break that needs the model can take it back sooner; both used to be reported as the break's doing, so a refill that had simply used its three minutes was started again for three more, with nothing waiting for the model. It now says it ran out of time, fills the hour from what its searches found or from ordinary rotation, and moves on. The same mix-up is put right in the background work that reads lyrics and articles, where one record or article that takes too long is now retried later on its own rather than stopping the whole pass, and in produced programmes, where a beat that ran out of time is asked again once like an empty one rather than three times as though a break had cut it off, and a programme that fails that way says so.
- A show that opens with nothing queued no longer goes silent when the model is slow to choose its records. The station gave the job that fills the running order three minutes, less than the model is allowed to take, so a slow answer was thrown away just as it finished, and with nothing playing nothing asked again. The job now has twelve minutes. A refill that is cut off anyway says so on the activity feed. And while the running order is empty, the station keeps asking for more until it gets some.
- Dragging the lower edge of a block on the schedule's timetable to the bottom of the column now ends the show at midnight. It used to save it ending at 23:59, leaving a minute of nothing before whatever starts at midnight, and no drag could make a show end at midnight at all.
- `/nowplaying` and the cover a player draws off the stream now only ever name the station's own cached copy of a cover. A record committed to the player before its cover was cached used to report the provider's own URL, which for a Navidrome station carried the operator's username and token to anybody who asked. The cover now appears the moment the station has cached it, and until then players show the station's logo. A podcast episode's cover goes through the same cache.

  The playout bridge and the three signed audio routes can no longer be reached by changing the case of the path or adding a trailing slash, which the router accepts and the gates in front of it did not. The bridge is also refused outright at the station's own web server, since nothing legitimate reaches it from outside.

  The production image now reads the audio chain's settings file as the station's own user rather than as root, so a value in it can never run anything with more rights than the station already has.

  Five wrong passwords now lock out the device that typed them for five minutes rather than the whole account, so somebody guessing can no longer keep the operator out of their own station. An address with no account now reaches the same lockout after the same number of tries, so a sign-in attempt no longer reveals whether an account exists.

  Importing a plugin in the console now says plainly that its code runs the moment it is imported, and asks you to confirm you trust that code before the upload is sent. Switched off only ever meant the station does not use it yet.

## [0.50.1] — 2026-10-09

- A scheduled show that is only a brief no longer starts in silence. Such a show used to go on air with an empty running order and wait for the model to choose its first records and for them to download, which was two to three minutes of dead air at every one of its changeovers. Ten minutes before it starts, the station now chooses its opening records under the show's own brief, period and mood, and the changeover airs them at once; the ordinary refill takes over from there. The first of those records are downloaded in the same ten minutes, so the show does not wait on its opening record's audio either, and a cache sweep in between will not take them. A dislike made in between still holds, and editing the slot throws the prepared records away so they are chosen again. If nothing could be prepared, the show opens exactly as it did before. The activity feed says when a show has been prepared.

## [0.50.0] — 2026-10-09

- A chart airing inside a scheduled block is cut to fit the time the block has left, keeping the top of the chart, so a countdown reaches number one before the next show starts instead of being cut off halfway. A one-hour block is roughly a top fourteen and a five-hour block a top seventy, from the same chart. A twentieth of the time, about what the station's talk measures, is held back for the host when the show takes breaks. Number one may start just before the block ends and finish a few minutes into the next show, up to the station's "Let a record run into the next show for (minutes)" setting (five by default), so the countdown ends on it rather than a few minutes early. A station with no schedule still airs the whole chart.
- A setlist can have a host now, which is what a chart countdown is. A schedule slot and `PutOnAirInput` each take `breaks`, and the console shows it as "Host talks between records" under a setlist, on the Schedule's slot form and when starting a new show from On Air: set it true on a setlist and the host talks between the records as often as the station's own settings say, plays its jingles, greets a new listener and marks a change of programme, while the records play exactly as the setlist has them (nothing cut by a cooldown or a cap, nothing generated or mixed in, and no calls unless they are asked for too). Leaving it unset keeps each mode's own answer, so a rotation talks and a setlist stays silent exactly as before; `false` makes a rotation play without talking. A feature stays silent whatever it says, since an album played whole is the case nothing talks over. Before this a setlist told to talk turned breaks on with a spacing of zero, which is off, so a scheduled countdown played record after record with its host silent.

## [0.49.0] — 2026-10-09

- A schedule slot can have co-hosts who present beside its host (`coHosts`): every night, on fixed nights, or as a visitor who turns up at random (`everyN`, with `cooldownDays` between visits), like a guest host. Up to three are on air on any one night. The running order and `GET /schedule/current` say who is co-presenting tonight, and a visiting co-host's night begins at the top of the show. On a show with co-hosts, talk breaks go round them: each one is written and spoken by whichever presenter was heard least recently, and every break knows who else is presenting tonight. A **banter** is a new kind of production for a show with co-hosts: the presenters trade lines for a few minutes, the lead bringing the others in and handing back to the music at the end. Put a `banter` band on the format clock to have a few a show; one asked for on a show with nobody beside the host fails with a reason. In the console, the slot editor has Co-hosts under Guest hosts (every night, on these nights, or visiting), and Today names tonight's co-hosts beside the host. The desktop editor carries a slot's co-hosts through untouched.
- A schedule slot can have guest hosts who sit in for its own host on some nights (`guestHosts`). A guest is on fixed nights (`days`), or at random: `everyN` is about one of the slot's nights in that many, and `cooldownDays` is the fewest days between two of their nights (half of `everyN` when unset, so an about-weekly guest never lands two nights running). The random nights are worked out from the date, so the console, the timetable and the station all agree on who is on a given night, and nothing re-rolls mid-show. A guest has to be a host. On a guest's night the station puts them on and remembers whose show it usually is. The guest's breaks know they are sitting in for the regular presenter, by name and on which show, so they can say so and never call the show theirs.

  In the console, the slot editor has Guest hosts: who sits in, then either the nights they sit in or about how often at random, with the gap between visits. Today names tonight's guest as sitting in for the regular host. `GET /schedule/current` says who presents the block on now (`hostPersonaId`) and whose show it usually is (`regularPersonaId`). The desktop editor carries a slot's guest hosts through untouched.
- A persona can be a **guest**: somebody who drops by the studio for a short chat with the host, rather than ringing in like a caller. A guest never presents the station, has no phrasings, and can be tied to the hosts whose shows they visit, as a caller is. The Personas page has New guest and lists guests in a group of their own. Refusing to put a character on air now says what kind it is, so a newsreader is no longer told it is a caller. A **visit** is a new kind of production: the host welcomes one guest into the studio for a short conversation, the guest is written as somebody in the room rather than on a telephone, and the host thanks them for dropping by at the end. A visit is cast from the guests tied to that host (or to nobody), least recently heard first, and is failed with a reason, rather than aired as the host alone, when the station has no guests. In the console, the desk has Bring in a guest beside Take a call, Productions names a guest as in the studio, and the Personas page's New caller, New guest and New newsreader share one menu so the row fits.
- The seeded countdown host (Marcus) is a classic weekend countdown host now: he teases the people behind a record, tells the story from the station's notes (who made it, where and when, what happened before and after) and names the record last, revealing it with "here's" (never "that is", which the station rightly hears as a record that has already played). He reaches for what the notes say about the recording and its album before the artist's life story, and does not retell a story from his last few breaks. Every link is asked for at least one concrete detail, a name, a place, a year or an event, and he no longer tells the listener a record "meant something to somebody": that wording, "somebody cared", "iconic" and "legendary" are on his avoid list, so a break leaning on them is refused rather than aired. His markers are the storyteller's ("the story behind", "believe it or not", "went on to", "the rest is history") where they used to be sentiment, "And now, on with the countdown" and "Now you know the story" are his rationed catchphrases, and his phrasings drop the line about a record meaning something, since they air without notes. He still says a chart position, a year or a name only when a note hands it to him. Tuned over four auditions on the live station (2026-10-09). This changes the character a fresh station starts with. A station that already has him keeps its own sheet, which can be edited on the Personas page.

## [0.48.0] — 2026-10-09

- The host can say where a chart placed a record: "number seven on the Hot 100", with its highest position and its weeks on the chart where the chart gives them. It covers a chart aired whole (the countdown) and the records a chart adds to an ordinary rotation. It is a setting on the show rather than the presenter: a schedule slot, the Air this chart button and `PutOnAirInput` each take `chartPositions`, and leaving it unset means the positions are said. Untick "Say each record's chart position" to air a chart without them. Phrasings can use `{{next.chart.rank}}` and `{{next.chart.name}}` (and the `previous.` pair) to count down without a model.
- The schedule can hold special shows on dates: Halloween night, the week before Christmas, a one-off evening. A slot with a first and last date (`startsOn`, `endsOn`) is a special, and `yearly` repeats it on the same month and day every year, including a range that runs past New Year. On its dates a special takes over from the weekly schedule for its hours, and the weekly show resumes when it ends. Two specials still may not overlap each other.

  In the console, Programme has a Specials tab listing every special (on today first, then the soonest, then the ones that are over) with New special to add one; the slot editor takes a date range and a "Repeats every year" switch for a special. The timetable draws a special on its dates, named as one, with the weekly blocks trimmed around it, and refuses to drag one to another day. Dragging a block on the timetable no longer clears its mood, and paging the timetable to another week works again (it answered Bad Request).

  The desktop app's timetable says a special's dates instead of its days, and editing any slot there no longer clears its mood or a special's dates.
- The desk no longer shows an empty "Needs you" section. It appears only when something is waiting on you, and still shows while the list loads or if it cannot be read. Check-up keeps its all-clear.
- The seeded millennium host (Ari) no longer says listeners requested, texted in or rang about a record. The station has no request line for him to read from, so every one of those breaks was invented. He is male now, to match the voice the station gives him, and both speech engines' default voice for him is a male one. He is built around the mix CD: he runs the show like a disc he is burning for whoever is listening, with new phrasings, samples, preoccupations and two new stories, and a quirk saying he picked every record himself. This changes the character a fresh station starts with. A station that already has him keeps its own sheet, which can be edited on the Personas page.

## [0.47.4] — 2026-10-08

- The seeded shock jock (Chaz) is a crude hype man now, labelled "Hype man": he loves fast, loud, upbeat records and tells the listener the next one is gonna kick their ass, where he used to take every song title as a joke about his own life. His hype is rough fun aimed at what a record does (blowing your doors off, melting your face) and never an injury or an insult, and he says only what he was told about a record, never its lawsuits or its business. He swears casually unless the station is broadcast-clean, in which case the clean rule wins and he is loud without the language; his phrasings never swear, because they air without the model. "Crank it", "Let's go" and "gonna kick your ass" are rationed catchphrases rather than words every break must use, which four auditions on the live station showed was what turned them into the same sign-off on every break. His preoccupations are new too, and so are his three stories, one of them about the speaker wall at the start of Back to the Future that he is going to build one day. This changes the character a fresh station starts with. A station that already has him keeps its own sheet, which can be edited on the Personas page.

## [0.47.3] — 2026-10-08

- When a talk break interrupts the model twice while it is choosing records, the station now plays from what its searches for the brief found, instead of falling back to records similar to what already aired. A brief that switches style (adding modern rock to a classic rock show, say) no longer loses the switch to a busy hour.
- When the model searches for records and then fails to name any, the hour the station fills from those searches now takes a record from each artist it searched for in turn, instead of filling up on the first one or two artists and losing most of them to the per-artist limit.

## [0.47.2] — 2026-10-08

- A welcome, a changeover or a phone-in no longer airs straight after a talk break. Anything placed once its audio was ready used to skip only the slot holding a break and take the record right behind it, so the listener heard two lots of talking with no record between them. It now waits for a slot with a record on both sides, as planted breaks already did.

## [0.47.1] — 2026-10-07

- A break refused for stating a year or a figure the station never gave the model, or for quoting a record's lyrics, now gets one more ask before the station falls back to its stock phrasings, as the other fixable refusals already did.
- When the model's break is refused and it is asked once more, it is now told the exact words that were caught (the wrong time of day, a year or figure it was never given, the two subjects it mixed), not only which rule it broke.
- A talk break that runs past its word limit no longer loses the record it names. The trim used to keep the start of the break and cut the end, which for an outro is where the next record is named, and the break was then thrown out for naming no record at all. Now the trim cuts the sentences just before the name instead, and when no cut can keep the name within the limit, the break is recorded as too long, which is the real reason. The plugin SDK gains `sentencesOf`, which splits a passage into whole sentences on the same rule `sentencesWithin` cuts at.

## [0.47.0] — 2026-10-07

- The "records have no copy left that will play" row on the desk and Check-up can now be dismissed. Some of those records can never come back (their provider refused them), so the row used to stay there for good. Dismiss accepts the records benched at that moment. The row comes back on its own if another record loses its last copy, or if one you dismissed recovers and then loses its copies again. Dismissed records stay benched and the catalog's Benched filter still lists them; the row says how many it is leaving out. Dismissing needs an admin.
- Check-up's sections in the side rail no longer fold away when one is opened. Choosing What it has been doing, What it cost, Logs or What's new used to collapse the list, because those pages live outside `/checkup`; the rail now stays open on any of them, the way Settings and Library always have.
- A talk break now shows the presenter's portrait on the stream, where it showed the station logo before. Anything that reads the picture from the mount (VLC, cast speakers, BluOS) sees it, and so does the console's running order. A break whose kind has a picture of its own, such as the weather or the news, keeps that picture.
- The side rail lights one row for the page you are on. On Tracks it lit Library, Tracks and Artists together, and Library and Tracks both showed the same badge; Check-up and Machinery did the same. A destination's own row now stays unlit while its sections are listed under it, Artists no longer lights on every record's page, and each thing waiting is one badge on one row.

## [0.46.1] — 2026-10-06

- "Do not repeat an artist for (minutes)" now holds for records still waiting in the running order, not only for ones that have aired. Two records by the same artist could land about eight minutes apart inside one refill, and a refill could choose an artist already queued a few records earlier; the station now keeps an artist's records at least that many minutes apart by when each is expected to air. On a library too small to fill the hour that way, the station repeats an artist sooner rather than running out of music. Setting it to 0 still turns it off.
- The presenter no longer makes up the weather. A break that was given no weather reading was already refused for describing the sky anyway; that check now also catches "windy", "gusty", "blustery", "humid", "muggy", "heatwave", "rainfall", "pouring down" and "scattered showers", while words that usually mean something else on air ("sunshine", "stormy", "chilly") still pass. Phone-ins and other programmes written in polished mode now apply the same check to the host: a host turn that describes the weather is re-drafted once without it. A caller may still talk about the weather where they are, and once a caller or the programme's brief has brought it up, the host may answer.

## [0.46.0] — 2026-10-06

- The Pads page can now say where and when each sound is used. A new button beside each sound opens three boxes for where in a break it may land (before the words, between words, after the words) and a box for when to reach for it, in your own words. A sound with either set shows a short line under its name, such as "Only between words" or "“right after a punchline”", and a sound left as it was shows nothing new.
- A soundboard sound can now say where in a break it may land and when to reach for it. Each pad carries its placements (before the first word, between two, after the last) and an optional cue in your own words, such as "right after a punchline", set through `PUT /pads/{id}/use`. Every pad starts out allowed everywhere with no cue, so nothing a station already airs changes until somebody sets one; the writers and the console start reading these in the releases that follow.
- A presenter is now told where each soundboard sound may go and when to reach for it, and is held to the first. A sound that has been given placements or a cue is offered with a short note beside it, such as "(right after a punchline)" or "(only between two of your words)", in talk breaks and in programmes alike. A sound the model puts somewhere it is not allowed (a guitar lick before the first word or after the last, when it is kept to the middle) is dropped and the words air without it. A soundboard nobody has set up is offered exactly as before.
- Jingles and the station's own fallback breaks now only end on a sound that is allowed at the end of a break and has no cue. A sound kept to the middle (a guitar lick that would otherwise run into the next record) or one waiting for its moment (a rimshot for a punchline) is no longer tacked onto a station ident or a template line; when nothing on the rack qualifies, those breaks are simply words. Breaks the model writes are unchanged.

## [0.45.0] — 2026-10-06

- The play button on an audition card now plays a soundboard hit along with the words, mixed as it would be on air, when the character has a board and the break reached for one of its pads.
- Auditions now offer the character its soundboard. A host with a board can reach for a pad during an audition exactly as it would on air, so a run shows whether a character uses its sounds and how often. The hit appears in the transition's script as `[sfx:name]`. An audition never marks a pad as used, so running one does not change which sound the next real break is offered first.
- Audition and rehearsal cards now draw a soundboard hit as a `[sfx:name]` chip where it lands in the break, matching the token on the Pads page, instead of leaving it as bracketed text in the script.
- A speech preview can now play a soundboard hit. `POST /voices/preview` takes an optional `soundboard`, and when the text contains `[sfx:name]` for a pad on that board, the preview is spoken around the pad and mixed exactly as the break would be on air, at the same level and in the same place. If the board does not hold the pad, or no mixer is installed, you hear the words alone as before. Replacing a pad or changing a pad level setting makes a fresh preview instead of replaying the old one.

## [0.44.7] — 2026-10-06

- Two talk-ups on consecutive records now both air. The audio chain holds one talk-over at a time, and the second record's talk-over was armed as that record was queued, which is the moment the first record started and before its own talk-over was due, so the first was replaced without a word. Each talk-over now waits until the one before it has been spoken.
- The presenter now speaks at the level you set instead of about 6 dB under it. Every spoken break was coming out about 6 dB quieter than your target loudness, so the presenter sat noticeably under the records either side and close to the music during a talk-over. The voice's compressor was set for an older, quieter target and was squeezing the whole voice instead of just its peaks. It now follows the level the voice is aimed at, so changing the target loudness or the "keep the DJ under the music" setting moves the voice exactly as far as you asked, with no restart. Breaks will sound louder than before; if you liked the presenter tucked under the music, raise "Keep the DJ under the music by (dB)".

## [0.44.6] — 2026-10-05

- A never-play rule can now be limited to station modes (rotation, setlist, feature) and to particular schedule blocks from the Programme page, and the list of rules says which blocks each one is limited to. A station whose rules refuse most of its library no longer runs short: the ordinary rotation leaves refused records out of its draw and draws again to make up the difference, instead of choosing records the station was always going to refuse.
- Soundboard hits are now mixed at a level rather than at whatever their maker mastered them to. A pad the analyzer measured is set against the presenter's voice: a hit that plays over the words sits six decibels under them by default, which the new "Sit a hit under the words by (dB)" setting under Render changes, and a hit that plays between the words is matched to them. A short pad the analyzer could not put a loudness figure on, and every pad on a station with no analyzer, plays exactly as it did before.
- Short soundboard hits are now levelled too. A pad too short for a loudness reading, which is most drops, is levelled by how hot its loudest moment is instead, so it lands its peak the same distance under the voice's that a longer pad sits under the words. Pads already on the rack are measured for this the next time the station starts; a station with no analyzer plays every pad exactly as before.
- The MP3 mount now defaults to 320 kbps rather than 128. A station that never chose a bitrate moves to 320 on upgrade, which is about two and a half times the bandwidth per listener; set Stream, Bitrate back to 128 to keep the old figure. Kokoro now asks for FLAC rather than MP3 by default, so a break reaches the stream with one lossy encode instead of two; a Kokoro whose format was saved keeps it. Navidrome's stream format help now says that the original file is the only lossless path, rather than describing the choice as one of CPU.

## [0.44.5] — 2026-10-05

- A talk-over cue is no longer counted among what the player was handed. Counting it made every reading find the player one item short, so the cue was taken back as lost, the record it was riding was prepared again without it, and the talk-up or talk-over never aired. It also had the station queueing one record fewer than it meant to while a cue was waiting.

## [0.44.4] — 2026-10-05

- A link that is talked up into the record after the next one is no longer recorded as skipped. It was held for its record and then offered a second time, and the rule against two talk-overs on one record took it for a second one and marked it skipped, although it still aired.

## [0.44.3] — 2026-10-05

- The help for **Address for speakers** now says when it is needed: some televisions' DLNA players, Samsung's among them, cannot play an HTTPS stream at all, and play the station once given its plain `http://` address on your network.

## [0.44.2] — 2026-10-05

- What a record is about is now written so a presenter could say it on air: sex, drugs or violence are named plainly and never described. Every existing summary is written again under the new rule. A station that speaks clean (`prefer-clean` or `clean-only`) no longer shows a link's writer the summary of a record with any copy marked explicit.
- The side rail lights one tab at a time again. On Programme, Today stayed lit beside whichever other tab was open, and on Voice, Characters did the same, because the default tab's link carries no search and the router counted that as part of every other tab's.
- A spoken break now knows how long it is. Its length is taken from the analyzer's measurement of the audio, which already ran for the loudness and had its length thrown away. Talking up to the post fits a link by its length, so it had never talked one up. Anything else that reads a break's length (the audio cache's look-ahead, what the player shows) now gets a real figure instead of none.
- Samsung televisions, and other UPnP/DLNA renderers that will not play a stream with no length, now play the station: they used to say "This file format is not supported". The Speakers plugin asks for the live stream with a declared length for a UPnP renderer, and only for one, so nothing changes for anybody else listening.

## [0.44.1] — 2026-10-05

- A record's mood and what it is about are judged again once its lyric arrives. A judgement made before then came from a web search at best, and from the model's memory when the search found nothing, and it used to stand for good. The station now remembers whether the lyric was in front of the model and treats a judgement made without it as out of date once there is one.

## [0.44.0] — 2026-10-05

- When the presenter talks over a record, the music now drops to a set level under the voice instead of by a set amount. A quiet intro only dips a little and a loud chorus comes down further, so the voice sits the same distance above the music either way. If a record kicks in while the presenter is still talking, the music is pulled back under the voice within a second. A record at the station's usual level ducks exactly as it did before. If you change the station's target loudness or how far under the music the presenter sits, the ducked music moves with the voice straight away, with no restart.
- UPnP/DLNA speakers that check a stream before playing it, Samsung televisions among them, now play the station: the stream answers that check itself instead of refusing it, which those speakers read as "resource not found". And a new stream setting, **Address for speakers**, says where speakers fetch the stream from when that is not the public URL, for a speaker that cannot reach the public address from inside your network.
- The fake plugin host's `remainingMs()` now starts where a live call does: a few milliseconds short of the host's 8 second default deadline, rather than at 15 seconds. A plugin that refuses work unless a full request timeout is left now fails its tests the way it fails on a station, instead of passing them while answering nothing live. A test that exercises a call the host gives a longer deadline (an enrichment call, a batch) seeds that deadline with `seedRemainingMs`.
- The weather tool answers the model again. Every reading a break asked for came back empty unless one was already cached, because the plugin wanted a full 8 seconds left on a call whose whole deadline is 8 seconds. A read now starts with 1.5 seconds or more in hand, and what is left of the call still caps each request.
- Web search answers the model again. Every search a break writer or a background walk made came back empty without an engine being asked, because the plugin wanted a full 8 seconds left on a call whose whole deadline is 8 seconds. The connection test never made that check, so it kept passing. A query now starts with 1.5 seconds or more in hand, and what is left of the call still caps it.

## [0.43.0] — 2026-10-04

- With `breaks.aboutTheRecord` on (off by default), the writer of a link is shown the one-sentence summary of what each record is about, so the presenter can say something about the song rather than only its name. The presenter is never shown the lyrics themselves, and a link that quotes six words of them in a row is refused and written again, without the quoted words ever being stored.
- A bundled LRCLIB plugin finds the words of each record and the timing of each line, matched strictly by artist, title, album and length with no looser second try. It asks nothing until lyrics are switched on, can be pointed at a copy of LRCLIB you run yourself, and fails loudly rather than quietly when the service refuses it.
- With `lyrics.moods` on (off by default), a model judges what mood each record is in, as shares of love, happiness, comfort, sadness, loneliness, anger and fear, reading the record's lyrics and, where the station can search the web, what is written about it. It runs in the background at the lowest priority, and a record it cannot place is recorded as such rather than guessed. The Library page counts the records judged so far.
- With `lyrics.subjects` on (off by default), a model sums up what each record is about in one sentence of its own, from the lyrics and, where the station can search the web, what is written about it. A sentence that repeats a run of six words from the lyrics is thrown away rather than kept. Nothing reads the sentences yet.
- A `lyrics` capability: a plugin can hand the station a record's words and the timings of its lines. The host reads them and never says them, which is why they are not part of enrichment.
- The track list's state counts now say how many records the station has lyrics for, how many of those carry the timing of each line, and how many are known to be instrumental. The Library page shows that as one line under the filters once the lyrics walk has found anything.
- The station can keep the words of its records. With `lyrics.fetch` on (it is off by default), a walk asks every lyrics plugin for each record's words and line timings, most-needed records first, and stores one answer per source. Nothing serves the text: the station reads it to know when the singing starts, and never says it. Lyrics sources show up on the Providers page beside the other jobs more than one plugin can do.
- A broadcast that leans toward a mood now gets it: records a model judged to be in that mood are twice as likely to be drawn, the same nudge a liked record gets. Nothing is ever kept off the air for it, and a broadcast that names no mood draws exactly as before.
- Two new controls on Programme, under a new **Leans and rules** tab. **Never play** forbids a whole kind of record: a genre, which also covers any kind of it (a rule for Punk refuses Punk Rock, but a rule for Rap never refuses Trap), or an exact tag. A rule can hold only for a season or a window of hours, and while it holds it is absolute, like a dislike: no playlist, chart or listener request gets round it. **Lean toward** is the gentle version: for a few hours the station chooses the genres you name far more often, while still playing anything else rather than running dry. The API is `/rules` and `/rules/steer`.
- You can now put a whole album on air. Press **Air this album** on an album's page in the Library, and it plays in the order it was made, by disc and then by track, with no breaks or blends between its records, stopping at its end or when the schedule's next block starts. The order comes from the track and disc numbers Navidrome and Spotify report, which the library now keeps as it syncs; albums synced before this pick their numbers up on the next sync. The API route is `POST /playout/album`.
- When the station has summed up what its records are about, the model choosing records can search the library by subject ("leaving home", "a summer romance") as well as by name, style and year. It is told how much of the library has a summary so far.
- A schedule slot can name a mood it leans toward (love, happiness, comfort, sadness, loneliness, anger or fear), and `PutOnAirInput` takes one too. It rides the running order beside the period for as long as the broadcast runs. Nothing reads it yet.
- Two new settings under Settings, Station tell every presenter about the station itself. **About the station** is who it is, in a sentence or two: what it plays, who it is for. **What is going on at the station** is anything true right now, like an anniversary, a fundraiser or a move. Both are given to every break as background, after the station's name and before the presenter's character. The second is offered as something to know rather than to announce, so it comes up where it fits instead of in every link. Left empty, breaks are written exactly as before.
- The presenter can talk up to the post. With `breaks.talkUp` on (off by default), a link short enough to finish before the singing starts on the next record is said over that record's intro instead of in the gap, landing its last word a moment before the first sung one. Where the singing starts comes from the record's timed lyrics, or from a correction on its page; a record with neither, an instrumental, or a link too long for the intro airs in the gap as before.
- A record's page now shows where the singing starts and stops, worked out from its timed lyrics, and an operator can correct it or mark the record instrumental. A correction wins until it is cleared, and nothing automatic ever overwrites it. `GET`, `PUT` and `DELETE /catalog/tracks/{id}/vocal-markers` answer with the two times and where they came from, never the words.
- The station can now work out from a record's timed lyrics when the singing starts and stops. Nothing uses it yet.
- With talking up on, the writer of a link is told how long the next record's intro runs and how many words would fit over it, as an offer: a longer link still airs, before the record instead of over it.

## [0.42.0] — 2026-10-04

- "Start shows on time" now fades the record out instead of cutting it. When a record from the last show is still playing past the limit you set, it fades away over four seconds by default, and the new show starts at full level. The fade length is a new setting beside the limit on the Programme page, under At a boundary; zero cuts the record at once, the way Skip does. The cut is aimed at that one record, so if it ends on its own partway through the fade, the fade stops and nothing else is touched.
- A station can now have a newsreader. Add one with "New newsreader" on the Characters page, and every news bulletin is written in its character and read in its voice, whoever is hosting. Without one, the host reads the news exactly as before. A station has at most one newsreader, it can never present a show, and changing the host no longer rewrites bulletins the newsreader has already read.
- A presenter can now have a picture. Drop one onto a host's character sheet on the Personas page (JPEG, PNG, WebP or GIF, up to 4 MB), and it is saved straight away. While that presenter is on air, the station's now-playing answer carries the picture as `show.hostArtUrl`, so listener apps can show who is talking. Replacing a picture keeps its address, so a player already showing it picks up the new one. A presenter with no picture is unchanged.
- The clock in the console's header now shows the station's own time beside yours when the two differ, for an operator looking after a station in another timezone. The schedule and everything a presenter says about the time run on the station's clock, which until now you had to work out in your head. When the station keeps the same time as you, the header is unchanged. The schedule's "now" answer also says which timezone the station's clock is in.
- The station now says when its model is the problem. The check-up page has a Model section showing whether the model is free, what it is working on and for how long, and how many requests are waiting for it, and warns when one answer has held it for longer than any answer takes. And when breaks have been written in the station's own fallback phrasing for an hour because the model kept failing to answer, the activity feed says so once, "Needs you" lists it until the model is back, and the feed says so again when it is. Before this, the fallback kept the station talking and nothing told an operator the model had gone.
- Idents and other recordings dropped into the segment inbox or uploaded in the console are now measured for loudness when they are imported, and ones imported earlier are measured on the next library scan. Until now they never were, so the station levelled them as though they were raw synthesised speech and turned them up by about 11.5 dB, which made a professionally mastered ident far louder than the records either side of it. A station with no analyzer still takes every recording as before.
- A break that was given no weather reading can no longer describe the weather. Most breaks are told not to reach for the weather to set a scene, but a model would still open with "sunny out there" during a storm, and nothing stopped it. Such a script is now refused and asked for once more without the weather, and falls back to the station's own phrasing if it does it again. Only words that describe the sky itself count (sunny, raining, overcast, a temperature in degrees), never "storm" or "clear", and a record called "Sunny" can still be named. English-language stations only.
- When a model writes a break or a call-in turn as a script, with the speaker's name and a colon in front of it, the station now takes that label off before the voice reads it, whatever alphabet the name is in and however it is spaced: "Solène:" and "Iris : bonsoir" go as surely as "Host:". It recognises the label by who it names (the presenter, the station's presenter name, an outgoing host, or a production's cast) or by a role word like DJ or Presenter, so an opening that only looks like a label, such as "Tonight: Rain all week", is no longer cut.

## [0.41.0] — 2026-10-04

- A listener can now ask for a record the station does not hold yet. When the station's own library has fewer than three matches, the request search also asks the music providers (Spotify, Navidrome, YouTube Music) and offers what they carry, leaving out anything already shown, anything the station holds, and anything by an artist it dislikes. Such a record comes back with a `source` instead of a `trackId`, and a request sends that `source`: the station takes the record into its library, then decides on the request exactly as it would any other. Nothing is reached while `rotation.discover` is off, and each search term's provider answer is reused for a minute. Chat requests still search the library alone.
- The hourly loudness and cue measurement no longer downloads records from the music server while nobody is listening. It still measures every copy the station already holds, and fetches as before once the station is on air for somebody, including partway through a run. On a library kept on spinning disks, the hourly download was enough to keep the disks from ever spinning down.
- The hourly library sync now runs at four minutes past the hour instead of on it, and the quarter-hourly enrichment walk and the ten-minute art cache pass moved off the round minutes too. The hour is when a show changes and the station builds its new running order, so a full library walk on the same minute competed with it for the music server, which on a slow server is how requests time out.

## [0.40.0] — 2026-10-03

- A character can now be auditioned over the station's own playlists and over charts, as well as over a provider's playlist. The picker on Voice, Auditions is renamed "Records from" and lists the station's playlists first, then the providers' playlists, then the charts, the same way the programme picker does. A station playlist is read with its placeholders, because a record the library does not hold yet is still one the host can talk about. A chart is read from the top, and its entries are never looked up at a provider, because nothing in an audition airs. An entry the library already holds still brings its facts. In the API, `POST /personas/{id}/auditions` takes `stationPlaylistId` or `chartId` instead of `pluginId` and `playlistId`, and answers 422 unless exactly one source is named. An audition's `source` now carries whichever of the three it was.
- The Speakers plugin plays the station on BluOS players (Bluesound, NAD) too, added by their address, with the same rules the desktop app's BluOS output learned: a stream starting reads as starting, a player on another source is left alone.
- The Speakers plugin finds Chromecasts, BluOS players and UPnP renderers on your network by itself, so most speakers need no address typed in, and the desk's menu says which kind each one is. A speaker you add by hand still wins over one found at the same address. Finding them needs the station on the host's network rather than a Docker bridge network; speakers added by address work either way.
- A new bundled plugin, Speakers, plays the station on anything with Chromecast built in: Google's speakers, many televisions and AV receivers. Add each speaker by its address on your network; the speaker fetches the stream itself from the station's public address.
- The Speakers plugin plays the station on a Sonos and on UPnP/DLNA renderers too: AV receivers, televisions and networked speakers. A Sonos is added by its address; any other renderer by its description address. Each renderer is offered only the station's streams it says it plays.
- The desk has a **Play on a speaker** menu under the transport: the speakers the station is playing on, each with how it is doing and a Stop, and the ones it could play on. A speaker that takes more than one of the station's streams offers each by format.
- Plugins can look for devices on the station's network (`host.discover`, by mDNS or SSDP) without binding any multicast port themselves, and reach what they find. When the station has never found anything that way, which on Docker usually means a bridge network, the desk's speaker menu says so once.
- A new kind of plugin, `output`, for putting the station on a speaker somewhere else: a Chromecast, a Sonos, a BluOS player. The speaker fetches the stream itself, so nothing about how the station sounds changes. Plugin cards show it as "Plays on speakers".
- The station can be put on a speaker from the API: `GET /outputs/devices` lists every speaker an `output` plugin offers, with the station's mounts each one can play, and `POST /outputs/casts` starts one. The station keeps it playing through a dropped stream or a restart until `DELETE /outputs/casts/{pluginId}/{deviceId}` stops it, or somebody at the speaker plays something else. Speakers are handed the station's public address, so `stream.publicUrl` has to be one they can reach.
- Plugins can open a TLS connection to a device on your network (`host.tls`), under the same allowlist, rate limits and clean-up as their web requests. It is what a plugin needs to control a Chromecast, which speaks its own protocol over TLS rather than HTTP.
- The late-night soul singer, Sonny, is sultrier on a fresh install. He talks about touch and closeness (a hand on the small of a back, breath on a neck, the space on a sofa closing) where he used to stop at lamps and rain, and he admits what he is thinking about rather than only inviting the listener. He still never names a body part or describes sex. He has more room to talk, sighs where the engine can perform it, varies how he signs off, and stays warm rather than wistful. A station that already has him keeps its own copy; edit him on the personas page to take any of this.

## [0.39.1] — 2026-10-03

- The Rhapsode plugin's homepage link now goes to rhapsode.dev.

## [0.39.0] — 2026-10-03

- Share a talk break from the console's Scripts page, as the Android app already can. Every written break whose audio the station still has gets a share button, which asks the station for its small copy (sized for a text message) and opens the browser's share sheet with it. Where there is no share sheet, which includes most desktop browsers and any console opened over plain HTTP, the copy is saved as a download instead. If the station no longer has the audio, cannot make a copy, or cannot be reached, the row says which.
- A fourth voice: the station can speak through ElevenLabs. Enable the ElevenLabs plugin, paste an API key, and map the station's voices onto ElevenLabs voices, which the form offers from the account. Test connection reports how much of the plan's characters are spent. Each voice can set its own Stability, Similarity, Style and Speed; a setting the chosen model does not read is not sent. The model defaults to Eleven v4. A spent quota stops the plugin with a message saying so, rather than retrying.
- When the speech server refuses a request, the error now names the address it was sent to, and where a redirect took it if there was one. Before, it named only the voice, which is rarely the problem: an `HTTP 405` usually means the Server URL points at the engine's web page, or at an address that redirects and turns the request into a GET.

## [0.38.2] — 2026-10-02

- Two new settings for the model that writes the talk breaks: how hard it thinks before it speaks, and how much room it has. Some models think at length even when asked to think a little, and run out of room before they say anything, so the break falls back to the station's own phrasings. Setting the break model to not think at all fixes that for those models. Nothing changes until you set them.
- The news is read in the presenter's voice without their catchphrases. A presenter's signature lines and favourite words were being pushed into bulletins, so a story about an execution could end on a flippant sign-off. The bulletin still sounds like the presenter, but it is no longer asked to use their catchphrases or their words, and a claim a story attributes to someone stays attributed to them.
- The news no longer reads a story's text where a feed cut it off mid-sentence. Feeds often shorten their summaries and end them with "…", and the station used to read the fragment aloud, ellipsis and all. It now keeps only the sentences the feed finished, and reads the headline alone when there are none.
- The station no longer reads out a record's reissue year or soundtrack credit as part of its name. "Mr. Crowley - 2002 Version" is now said as "Mr. Crowley", and "I Don't Want to Miss a Thing - From the Touchstone film, Armageddon" as "I Don't Want to Miss a Thing". A version that is a different recording, such as an acoustic one, is still named.

## [0.38.1] — 2026-10-02

- The station no longer throws away its own next record when the audio chain is slow to fetch it. If a record took more than five seconds to download, the station decided it had been lost and sent it again, then saw two copies and cleared both, which could leave a listener hearing the fallback music for several seconds. The audio chain now reports what it is still downloading, and the station counts that as delivered.
- Clearing the audio chain's queue no longer trips an internal error in the audio chain. When the queue held a record ready to play and another waiting behind it, clearing them could start the waiting one downloading just before it was thrown away, and the audio chain logged an assertion failure. It now clears the waiting records first.
- Records no longer lose the first moment of their audio. Most records arrive as Ogg files, and the audio chain was starting them a little past the point the station measured as where the music begins, sometimes by more than a second. They now start where they should.
- Removing a plugin the station ships now clears out an installed copy of it left over from before the station shipped it. That copy never loads, and until now nothing could remove it short of deleting its folder by hand. The plugin the station ships is left running.
- An installed copy of a plugin the station also ships now says why it never loads. The station's own copy always wins, and the log used to say only that another copy had loaded first. It now says the installed copy is never loaded and can be removed.

## [0.38.0] — 2026-10-02

- Any client can now ask for a small copy of a talk break to send on by text message: `GET /segments/{id}/audio?rendition=share` answers AAC in an `.m4a`, mono at 64 kbps, so a minute is about half a megabyte where the rendered wav is three. The station makes the copy once, through the new `transcode` provider (the bundled audio analyzer), keeps it in its own directory (`SEGMENT_SHARE_DIR`, `media/share-copies` in the container) and sweeps it nightly once nobody has asked for it in "Keep copies listeners share for" (`render.shareCopyDays`, seven days by default; there is no setting that keeps them forever). Without the query the route answers exactly what it always did. A station with nothing that can make a copy answers 503 to the request and nothing else changes. Every SDK's `getSegmentAudio` takes the optional `rendition`.
- A new plugin capability, `transcode`, makes a small copy of a piece of audio for somebody to send on rather than for the station to air. The bundled audio analyzer answers it through a new `/transcode` endpoint on the analysis sidecar, which encodes with ffmpeg's own AAC encoder (mono at 64 kbps by default, so a minute of speech is about half a megabyte). It has its own provider choice, "Make copies to share with" (`render.transcodePluginId`), so a station can join audio with one plugin and make copies with another; leave it empty and the first plugin that can is used, as for every other provider. Nothing asks for a copy yet. The console and the desktop app name the new capability on plugin cards and in Providers.

## [0.37.7] — 2026-09-30

- The seeded late-night host is a soul singer now. The quiet companion under the `latenight` key is a velvet-voiced crooner who traded the stage for the small hours and seduces one listener slowly, one record at a time: a low croon, "baby", "darling" or "sugar" once a break at most, and the lights always a little lower than they were. It is written in the manner of one seventies soul singer and names nobody, on the roster's archetypes-never-impersonations rule, and it quotes no song. The sheet fences the register: the heat is in the delivery and what is left unsaid, never explicit, graphic or a description of a body, and the station's explicit-content setting outranks it either way. The key and the voice are unchanged, so a schedule row naming it still resolves, and both seeded stories are rewritten to match. Seeds are written only on a station with no personas, so an existing station keeps the sheet it has until somebody edits it.

## [0.37.6] — 2026-09-30

- The host introduces a caller and sees them off. A phone-in's first turn now puts the caller on air by name instead of reading out the date and time, and its last turn thanks them and says goodbye instead of asking one more question and leaving them on the line.

## [0.37.5] — 2026-09-30

- The seeded nineties host is an emo kid now. The sheet under the `slacker` key was a jock who could not be bothered and is a monotone teenager in black who is bothered by everything: life is pain, everybody outside the booth is a conformist or a poser, and "it gets it" is the highest praise a record can earn. The key, the voice and the decade are unchanged, so a schedule row naming it still resolves. The darkness is pointed at small things (a pep rally, the sun, a mother who calls it a phase) and the sheet forbids self-harm, real deaths and unkindness about a person by name. Seeds are written only on a station with no personas, so an existing station keeps the sheet it has until somebody edits it.

## [0.37.4] — 2026-09-30

- The valley girl host (Tiffani) keeps her slang when the station falls back on her own phrasings: each one carries a different word (rad, excellent, tubular, "to the max"), most of them say "like", and there are eight rather than six so she repeats less. This changes the character a fresh station starts with. A station that already has her keeps its own sheet, which can be edited on the Personas page.

## [0.37.3] — 2026-09-30

- A style search now answers with the records tagged exactly that style before the ones that only contain the word, so a brief searched as `pop` or `soul` no longer draws a thrash record tagged `pop/rock` or titled "Souls of Black".

## [0.37.2] — 2026-09-29

- A restart no longer replays the record that was on air before it. The running order was saved only when the station lined up a new record, so a record that started while the next one was still downloading stayed saved as waiting to play, and the next boot queued it again. It aired twice inside the repeat window, as the first record after the restart. The order is now saved within two seconds of every record going on air.
- The morning-zoo host (Chaz) is goofy rather than angry now: he loves the records he plays, and he makes the joke by taking the song title literally, about himself ("Cocaine! I could use a little bump right about now"), instead of reviewing the riff. He no longer has the licence to be scathing about the record and the artist, which is what made every break a verdict, and he no longer has catchphrases. This changes the character a fresh station starts with. A station that already has him keeps its own sheet, which can be edited on the Personas page.
- The valley girl host (Tiffani) reaches for more of her slang: rad, excellent and "to the max" now sit beside tubular and mega, she is asked never to repeat a slang word within one break, and "gag me" is always the whole "gag me with a spoon". On air she had been saying "totally" and "mega" in nearly every break. This changes the character a fresh station starts with. A station that already has her keeps its own sheet, which can be edited on the Personas page.

## [0.37.1] — 2026-09-29

- A model provider refusing a generation now says why. A quota refusal, an overloaded model or a rejected key used to reach the log as "No output generated. Check the stream for errors."; it now names the provider, the HTTP status and the provider's own message, and is classified as rate limited, unavailable or an auth failure accordingly.

## [0.37.0] — 2026-09-29

- The Playlists page lists each music source's playlists as the library sync last read them, instead of asking every source while the page loads. A slow or rate-limited Spotify no longer leaves the page empty, and a source that has stopped answering still shows its last list beside the warning. Each source says when its list was read, and Refresh now updates the lists on the page as each source answers. The playlist listing response gains an optional `sources` field with that time.
- Enabling a music source, or connecting an account to one, now reads its playlists straight away instead of at the top of the next hour. Disconnecting an account forgets the list of playlists read from it.

## [0.36.1] — 2026-09-28

- A bulletin with a feed list asks four feeds at a time, working down from the top of the list, and stops asking once it has the stories it needs. It used to ask every listed feed at once. With a long list, bulletins could come back with nothing because the requests were queued behind each other, even though every feed was answering. The stories chosen are the same as before.
- Pace RSS feeds per publisher rather than as one queue. Every feed and story page shared one bucket at one request a second, so a long feed list could not be read inside a single eight-second call: the connection test reported most feeds as unreachable and bulletins timed out on feeds that were answering fine. Each publisher is now paced on its own, and story pages have a bucket of their own.
- The RSS connection test reads several feeds at once and stops starting new ones when its time runs short. A feed it had no time for is named as "ran out of time before hearing from" instead of being listed as a feed that returned nothing. If the feeds use up the whole test, it says the stories were not checked, instead of telling you to allow a permission you may already have allowed.

## [0.36.0] — 2026-09-26

- The On air, Up next and After that cards on the Programme page each have an edit button that opens that block's slot, so you can change a show from where you read it without finding it on the Timetable first.
- The connection test says it answered "a test lookup for Atlanta", so the fixed town it checks is not mistaken for where the station is.
- Testing a weather plugin now also looks up the station's own location through it and says what it found, so a station in Leeds sees "Leeds, England" rather than only the fixed test lookup for Atlanta. A place the service cannot find is reported there too, which is what a US-only service does with anywhere outside the United States.
- A block that ends at midnight, such as a late show running to 00:00, now appears on the Timetable's week and day views. It was shown under On air and Up next but missing from the grid, so it could not be opened or moved there.

## [0.35.4] — 2026-09-25

- A broadcast put on air from a provider's playlist without a name is now called after the provider's own name ("From Spotify") rather than its internal id ("From deadair.spotify"), which is what listener apps showed as the show above the record. Broadcasts already on air keep the name they were given.
- Spotify playlist descriptions now read as plain words everywhere they are shown. Spotify sends them as HTML, so escapes like `&#x2F;` and link markup were reaching the console and the listener apps as-is.

## [0.35.3] — 2026-09-25

- The presenter no longer talks about the next record as though it had just played. A break that said "Mississippi Queen just hit the speakers" before Mississippi Queen had started got past the check that is meant to catch this, because it only read the "that was…" way round, with the cue before the name. It now also catches the name followed by "just" and a past tense ("just hit", "just slid into the mix", "just now"), and it checks breaks that were only shown the record coming up.
- Weather reports, news bulletins, welcomes, almanac and story breaks and dedications now get the same check as talk breaks, so none of them can tell listeners the record coming up has already played. These breaks are only shown the next record, and a weather report said "Lovefool just slid into the mix" before Lovefool had started. A break that does this now falls back to the station's own phrasing.

## [0.35.2] — 2026-09-25

- Callers now ring in about the host's show rather than about the records. A phone-in used to take its broadcast's brief as its subject, and that brief describes what the show plays, so calls on the conspiracy show were planned around the playlist and the callers talked about tracks. A call is now about what its host has on their mind (Roswell on the conspiracy show, the records themselves on the countdown), and the caller comes at it through their own preoccupation. A subject typed into **Take a call** still wins, and that box now starts empty instead of holding the broadcast's brief. On a show whose host is set to be keen on the story behind the records (the countdown host), callers ring about the records the show has just played, and the call is handed what the station knows about each of them.

## [0.35.1] — 2026-09-25

- The station can store the console's language packs. `sdk.languages` lists them and fetches one without signing in, since the sign-in page needs its language before anybody has signed in, and imports or removes one for an admin.
- Settings has a Languages section, where the console's English can be exported as a language pack: a file holding every word the console says, which is what a translation of the console starts from. Each release carries the same file, so a translator can begin without running a station.
- The console can be shown in languages other than English. An admin imports a language pack under Settings, Languages, after a preview of how much of the console it translates and which strings will stay in English. Everyone then chooses their own language there, and the choice follows them to every browser they sign in from; without one, the console follows the browser's own preference among the languages the station has. Months and days in the date pickers follow the language, and the layout turns round for languages written right to left.
- The station writes a fresh jingle instead of replaying ones it rendered earlier. Its own jingles counted as recordings on the shelf, so after the first few it never wrote another, and those kept airing in whatever voice the presenter had on the day they were made (and in other presenters' hours). Only jingles an operator dropped into the library are drawn now.
- A voice re-cloned on the Rhapsode server under the same id now previews in its new voice. The preview was cached under the station's own voice row, which a re-clone does not change, so the console kept playing the old recording.

## [0.35.0] — 2026-09-25

- Whether a broadcast takes calls is now its own choice alone. The station-wide "Take calls" setting is gone: a broadcast, a schedule block or what plays between blocks takes calls when it says so, and a broadcast that says nothing takes none. "Minutes between calls" stays, as the spacing for any show that does take them.
- Airing a playlist offers "Air with calls" from its menu, and airing a chart has a "Take calls" box. With no station-wide setting any more, a show takes calls only when it is put on air with them.
- A broadcast that takes no calls no longer airs one. A call takes minutes to make, so the one the previous show asked for used to go out in the middle of the new programme even when that programme was put on with no calls. It now waits, unaired, for a show that takes calls, and is retired after its hour like any other. A call somebody asked for from the desk, or one the format clock scheduled, still airs.
- Airing a playlist, one of the station's own playlists or a published chart can now say whether the broadcast takes calls (`callins`). Until now those three only ever inherited the station's own setting, so a station that takes calls had no way to air a playlist without them.
- What plays between schedule blocks has its own "take calls" switch on the schedule page, rather than following the station-wide one. A station that took calls keeps doing so between blocks, and a block that never said whether it takes calls is marked as taking them, so nothing changes on air when the station-wide switch goes away.

## [0.34.2] — 2026-09-24

- The console's words now come from a message catalog rather than being written into each page, which is the groundwork for showing the console in languages other than English. English is still the only language and reads as it did, except that a handful of counts that said "1 tracks" or "1 files" now use the singular. Dates, times and numbers follow the browser's own region, and the on-air clocks stay on the 24-hour clock. The page now tells the browser which language it is in, which screen readers use.

## [0.34.1] — 2026-09-24

- A request whose client hangs up before the answer is ready (Liquidsoap giving up on a slow segment's audio, for one) no longer ends in a logged 500, and any follow-up work it registered still runs once its transaction has committed.
- A model-written talk break that introduces the record that has just finished as "the next cut", "the next track", "the next song" (and the like) is now refused and replaced by the station's own phrasing, the same as one that said "coming up" about it already was.
- A phone-in (or any produced programme) more than an hour old is no longer aired. One that missed its audience used to wait for the next listener, so the station could open in the morning with a phone-in made the evening before, its host still talking about "tonight". It is now dropped when it is placed and again at hand-over if it sat in the running order too long, and the activity feed says so.
- A welcome that opens with the greeting now starts with a capital ("Good afternoon. Thanks for joining us…" rather than "good afternoon."), and a title filed as "Paranoid - 2012 - Remaster" is read as "Paranoid" rather than "Paranoid - 2012".

## [0.34.0] — 2026-09-24

- A connected app can now run any operation it found with `search_api` through `call_api`, as the person who connected it and with the same checks the operation's own route makes. It can ask for only the fields it needs, and an answer too long to return whole keeps as many whole records as fit and says how many there were. Every call is logged with the app's grant and whether it was refused.
- Connected apps now see the station's everyday operations as tools of their own: finding and requesting a record, a person's own requests, skipping what is on air, and what the schedule says is on now and later. Each has a description written for the model, saying what it answers and when to use it rather than its neighbour.
- An app connected to the station over MCP, such as a Claude connector, now has tools to call: what is on air, what is queued behind it, and `whoami`, which says who the app is acting as and what time it is at the station. Each call runs as the person who approved the app, with their permissions, and a refusal reaches the model as a message it can act on rather than a failed call.
- A connected app can now find any station operation through `search_api`, not just the handful listed as tools. A query answers a short index of matching operations the app may actually use, filtered by the person's role and the app's grant, and a name answers one operation in full, with its arguments. Signing in, credentials, connected apps, station settings, plugin configuration, log files and the long persona model calls are kept out of it.
- Approving an app now asks what it may do: read only, the default, or read and manage. The choice replaces whatever the app asked for and never exceeds what the person can do themselves. Connected apps under Sign-in and security show what each may do, in the same words API keys use.
- An app connected over MCP now works under the same view/manage limit as an API key, read from the scopes its grant holds. Every app already connected keeps both, so nothing it could do before stops working. A connected app can no longer pass a step-up check, approve another app or manage sign-in credentials, and whoami reports what the grant allows rather than the scope the app asked for.
- An empty **Language** setting shows `en` in grey, which is what the station broadcasts in while it is empty.
- The API reference writes OAuth, HLS, MFA and similar names in capitals ("List OAuth clients" rather than "List oauth clients"). Underneath, the station moves to the MCP runtime and ContractKit releases that its MCP tools will need.
- An empty model setting (**Model for a talk break** and the five beside it) shows the model the station will actually use: the default the model plugin in use marks, with "Using … while this is empty." under the box. A model server that does not answer within two seconds costs the placeholder, never the settings page.

## [0.33.1] — 2026-09-24

- The checks on what a presenter wrote read an accented letter as part of its word. A persona's vocabulary is no longer found inside a longer word that happens to carry an accent, and a story is no longer marked as told because a fragment of an accented name ("rich" out of "Zürich") turned up in a break.
- On a station set to a language other than English, Chatterbox's multilingual model is asked to speak that language, whenever the model lists it. The plugin also reports which languages the loaded model speaks, so the station can warn you when the model can't speak the station's language: the other Chatterbox models only speak English.
- A bundled Discord plugin puts the station on Discord. Give it a bot token with the Message Content intent turned on and people can use the station's slash commands, or type them, in a direct message or in the channels you list, and press a button to pick when a request matches more than one record. It can post each record to a channel as it goes to air. The first time somebody in an unlisted channel speaks, the channel's id is written to the plugin's log so you can find it. It needs no public address: the station holds a connection open to Discord rather than waiting to be called.
- A messaging plugin can be told the station's commands, through a new optional `commands()` on the capability, so a platform that lists commands in its own interface shows the station's. The station tells it each time it starts listening, including after a settings save.
- Plugins can open an outbound WebSocket with `host.socket`, for a platform that delivers over one. It answers to the same rules as `host.fetch`: the host must be in the plugin's network permissions, a connect counts against its rate limit, and the manifest has to declare the new `sockets` permission. The station closes every socket a plugin still holds when it is disabled or its settings are saved.
- `firstSentence`, `truncateSentences` and `sentencesWithin` find a sentence that starts with an accented capital, a guillemet or a Spanish opening mark. Before, a passage in German, French or Spanish often read as a single sentence, so a cut to length found nowhere to stop.
- A bundled Slack plugin puts the station in a Slack workspace. Make an app from the manifest on the plugins page of the docs, paste its bot token and app-level token, and people can use the station's slash commands in a direct message or in the channels you list, and press a button to pick when a request matches more than one record. It can post each record to a channel as it goes to air. It needs no public address: the station holds a Socket Mode connection open to Slack.
- Speech requests carry the station's language as `SpeechRequest.language` whenever it isn't English, and a speech plugin can say which languages its engine speaks with the new optional `listLanguages()`. When your voice engine lists its languages and the station's language isn't among them, the station logs a warning once. It still speaks the line. The Rhapsode plugin sends the language to builds that list it and reports what every voice in use can speak.
- On a station set to a language other than English, the checks on what the presenter wrote no longer refuse good breaks for not being in English. A record named in the German genitive, a persona's word with a German or Spanish ending or a French article in front of it, a date written `24.` and a temperature written `17,5` are all read correctly. The checks that only understand English words (cueing a record on the wrong side, naming the wrong part of the day, a programme introducing itself twice) are switched off. Where the station can't tell whether a break mentioned the time or the weather, it assumes it did, so a late break is replaced rather than going out with a stale time or reading.
- On a station set to a language other than English, the station's built-in English phrasings are no longer used. These are the lines it falls back on when no model wrote the break. Your own phrasings and a persona's still are, as long as they don't use the time or the greeting, which the station can only fill in English. With none, the break is left out: a warm-up, a jingle or a dedication plays only if somebody has written a line for it in the station's language.
- Set **Language** (`stream.language`) to something other than English, such as `de` or `fr`, and the presenter writes in it. Breaks, phone-ins and other productions are asked for in that language, while titles and names stay as written, and a persona generated from a description has its sample lines, catchphrases, stories and phrasings written in it too. An empty setting, or any English tag, leaves the station exactly as it was.
- On a station set to a language other than English, a script reaches the voice without English words written into it. Numbers, times, symbols and abbreviations are left for the speech engine to read in its own language, instead of becoming "nineteen eighty-four" or "percent". Pronunciations mined from English articles are left out, while your own pronunciation entries still apply. A short lower-case stage direction such as `*lacht*` or `(seufzt)` is removed rather than read aloud.
- On a station set to a language other than English, the weather is asked for in that language. The place the presenter names comes back named for the station's listeners ("München" rather than "Munich"), and OpenWeatherMap describes the sky in that language too. `WeatherQuery` has a new optional `language` for any weather plugin that can use it.

## [0.33.0] — 2026-09-24

- A scheduled block can play one of the station's own playlists. Choose it under "Playing from" when editing a slot; the station's playlists are listed first. Because the station reads these from its own library rather than asking a music provider when the block begins, a long pool of records starts on time however slow the provider is. Import a provider's playlist on the Playlists page to use it this way. Moving a block on the timetable also no longer clears its chart, its call-ins or its mix-in setting.
- A long Navidrome playlist is fetched once per read instead of once for every fifty records on it. Navidrome hands back a whole playlist at a time, so reading one of a few thousand records used to fetch all of it again for every page, which made syncing it slow and could leave a scheduled block built on it unable to start.
- A scheduled block now starts on time even when its playlist can't be read. If the music provider times out, is switched off, or the playlist has been deleted, the station starts the block anyway and chooses records itself from the block's brief, period and host. The activity feed says so. Previously the station refused the change and kept playing the previous block, sometimes through several blocks after it. A playlist that was read but has nothing the station can play is still refused as before, and whatever is on carries on.
- The audio chain now checks a skip against what is actually playing. The app sends the id of the record it means to cut, and the audio chain cuts only if that record is still the one on air. That closes the last gap, where a record could end during the moment the skip was travelling to the audio chain.
- A skip no longer cuts the wrong record. When a record ended on its own just as Skip was pressed, the cut used to land on the record after it. The same could happen when skipping to a record further down the order, when taking off a record the station was told not to play, and when a scheduled programme cut a record that had overrun. Each of these now cuts only the record that was on air when it was asked for, and cuts nothing if that record has already ended.
- A long YouTube Music playlist can be read again. The first page of a playlist used to read every record on it before answering, so a playlist of a few thousand records ran out of time before it answered anything: it would not sync, would not import, and a scheduled block built on it never started, leaving the block before it on air. Each page now reads only as far as it needs, and a playlist longer than about four thousand records is no longer cut off at that point.

## [0.32.1] — 2026-09-24

- YouTube Music no longer tries to play a live broadcast, a premiere that has not started, or a stream that is still being processed. The audio resolver now reports these as unavailable, so the station skips them and does not retry. A record whose length YouTube reports as not a number is now treated as having an unknown length. Before, the resolver failed on it.

## [0.32.0] — 2026-09-24

- The Playlists page shows the station's own playlists first, above the ones from connected music services, and has an Import button. An import shows what the file holds and which of its records the library already has, and nothing is written until you confirm. Each station playlist has its own page listing its records in order. Records the library does not hold yet are marked, and from that page you can export, rename or delete the playlist.
- The station can hold playlists of its own. Importing one from a playlist file makes a new playlist in the station's library. Every record in the file gets a row in its original position: a record the library already holds can air, and one it does not hold waits as a placeholder until the library gains it. A preview shows which records the library holds before anything is written. Any station playlist can be exported to the same kind of file and imported on another station.
- After an import, the station looks up the records its library was missing and adds the ones a connected source has. It asks the source a record was copied from, when that source is connected, and otherwise searches every source by title and artist, using the same strict match it uses to find records it chooses to play. A playlist's page has a "Look up missing records" button to try again, and the activity feed reports how many records each look-up found. Nothing is looked up while `rotation.discover` is off.
- A playlist can be imported from a link: paste a Spotify, YouTube Music or Navidrome playlist address into the Link tab of the import dialog. This works for playlists your connected account does not list, such as one a friend shared. Each playlist page from a connected source also has a "Save as a station playlist" button, which saves a copy the station keeps and can change independently. For plugin authors, the catalog capability gains an optional `playlistIdFromUrl`, a pure parse that claims a link as one of the provider's own playlists.
- A station playlist can go on air. Each of its records plays from whichever connected source has a copy, and records the library does not hold yet are skipped. Air is on the playlist's card and on its own page, with the same option to mix in similar records that other playlists have. The station refuses a playlist it cannot play anything from, and says why.
- A playlist can be imported from an M3U file written by a media player, from a CSV written by a playlist exporter (the columns can be in any order and are matched by name), or from a pasted list with one `Artist - Title` per line. Records are matched by name and ISRC. Any line that names no record is counted and shown in the preview, and it is not guessed at.
- A station that updated to the chat-platform release before the playlist import release can now import playlist-file lines that name a record without a provider's id; the database change that allows them had been skipped. A new install migrates from scratch again instead of stopping at startup.
- The import preview mentions each line it cannot read once instead of twice. When the station's own playlists are listed, the Playlists header counts them alongside the ones from connected sources, instead of saying "0 available" above a playlist. When a look-up covers a single record, the activity feed now says in a plain sentence whether it was found.

## [0.31.3] — 2026-09-24

- Listeners can ask for a record from Telegram with `/request` followed by a title, an artist or both. A single clear match is asked for straight away; otherwise the bot offers up to three matches as buttons. The bot says whether the request went in, is waiting, or was turned down and why, and tells them again when it goes in after a wait, when an operator decides on it, and when it plays. A linked chat account shares its station account's request limits.
- Listeners can ask the station for a record. A listener app searches what the station could play, asks for one, and follows what became of it; an operator can list requests and grant or decline them, and under Settings, Rotation can turn requests off, require an operator's approval, and set the cooldown and how many may wait at once. Each person has one request open at a time, a request still has to pass the station's own rules, and it goes in a few records from now, never next to a break, once its audio is on hand. Nobody's email address is ever shown: a listener picks what the station calls them.
- The station can post each record to a chat as it goes to air. In the Telegram plugin, list a channel's @name or a group's id under Chats to announce in, and every record is announced there with its artist and album. An announcement that cannot be delivered is retried for as long as the record is still playing and dropped after that, so a chat never reads "now playing" about something that has already finished.
- Messaging plugins can put buttons under a message, and a press comes back to the station as an action carrying the button's id and value. The Telegram plugin sends them as an inline keyboard and acknowledges every press so the button stops spinning.
- Plugins can declare a new `messaging` capability, for connecting the station to a chat platform such as Telegram, Slack or Discord. The station asks the plugin for new messages with a cursor it keeps itself, rather than the plugin pushing them, and sends plain-text replies and announcements through it. Nothing in the station uses it yet.
- A station operator can link their Telegram account and run the station from a chat. Under Settings, Sign-in and security, Chat accounts, ask for a code and send `/link CODE` to the station's bot in a direct message; that chat account can then send `/skip`, `/offair` and `/onair`, with exactly the permissions your station account has, checked again on every command. Unlink from the same card, or send `/unlink`. A code lasts ten minutes, works once, and stops working the moment it is sent to a group.
- The station can now be reached on chat platforms. When a messaging plugin is installed, the station listens on it and answers `/now` with what is on air and `/help` with what it can be asked, remembering where it has read up to so a restart neither answers a command twice nor misses one. No messaging plugin ships yet.
- A request can be dedicated. From an app, add who it is for and a few words; from Telegram, `/request teardrop for Sam: happy birthday`. Just before the record plays, the presenter says who asked for it and who it is for, and puts the message in their own words, leaving it out if it is not fit to broadcast. The message is never read out word for word. The Requests tab shows each dedication as the listener wrote it, and Settings, Rotation, Read dedications on air turns the spoken part off.
- Programme has a Requests tab listing what listeners have asked for: who asked, from an app or a chat, and what became of it. A request waiting for a decision can be granted in one click or declined with a message for the listener.
- A bundled Telegram plugin puts the station on Telegram. Give it a bot token from @BotFather and anybody who messages the bot can ask it what is on air; list a group's id and it answers there too, and the first time somebody in an unlisted group speaks to the bot, the group's id is written to the plugin's log so you can find it. It needs no public address, since the station asks Telegram for messages rather than waiting to be called.

## [0.31.2] — 2026-09-24

- The Plugins page is easier to read now that the station ships sixteen plugins. Plugins are grouped by what they do for the station (music sources, voice, writing, audio, knowledge, and news and programmes) and sorted by name within each group. A search box and a filter (all, enabled, needs attention, disabled) narrow the list. The page opens on the plugins that need attention when any do, and on the enabled ones otherwise (or on everything, if nothing is switched on yet). A Cards/Table switch puts the whole station on one screen as a table, in the same groups, with a working enable switch on every row. The search, the filter and the layout are all kept in the address, so a filtered view can be linked to and reloaded. Any plugin that has failed or is waiting on its settings is listed at the top with the reason, and its card shows the same first line. Capability badges now say what a plugin does ("Library", "Voice", "Record details") in place of the manifest's ids, which are still in the tooltip.
- How long a presenter waits before returning to a story in parts or a running joke can now be changed in the console. **Returning to a story**, above the roster on Voice, Characters, says what the wait is and changes it, from ten minutes to a day (forty minutes by default). The setting arrived with stories told across several breaks, but nothing in the console drew it, so until now it could only be changed through the API.

## [0.31.1] — 2026-09-24

- A scheduled block set to stop when it runs out no longer keeps every block after it off the air. When its records were spent the station stood down, and the schedule leaves a stood-down station alone because Stop is an operator taking it out of service, so the next block never started and the timetable read as though something had been put on by hand. The station now records whether it stopped because the programme ran out or because somebody pressed Stop: a block that ran out stays quiet until the next one begins, which then starts on time, and a station you stopped yourself is still left alone.
- A running order that ends on Stop now plays its last records out before standing down. It used to stand down the moment the player fetched the final record ahead of time, which cut off the record on air and never played the last one.

## [0.31.0] — 2026-09-23

- A `list` config field can declare `presets`: rows the console's Add button offers to start from, each filling the cells it names. An empty row is always offered beside them, and a preset never fills a `secret` column.
- The check every speech plugin puts on the end of its engine's body now lives in the SDK. `plausibleAudio` passes the audio through and fails it as an `upstream` error when it ends under `MIN_PLAUSIBLE_AUDIO_BYTES`, which is what a server answering 200 with a short JSON complaint looks like. Kokoro, Chatterbox and Rhapsode each carried their own copy and now use it, with the same messages as before; a new speech plugin pipes its body through it rather than writing a fourth.
- Saving the identity providers under Settings, Sign-in and security now checks them: the station asks each one for its sign-in details, the way the sign-in page will, and says under the list which answered. One that did not says why, such as "There is no server at auth.example.com." for a preset's placeholder left in place, or the status an issuer answered when its address is not quite right. A row the station cannot use at all, such as one still missing its client id, is listed too, since its button would otherwise just never appear. Check again asks once more.
- Adding an identity provider under Settings, Sign-in and security starts from the provider you pick: Google, Microsoft, Authelia, Authentik or Keycloak fills in its name, its button and its issuer, or the shape of the issuer where it depends on your own server. The client id and secret still come from the provider. The redirect address to register the station with is shown above the list, with a Copy button.
- The station no longer fetches cover and artist art from private addresses it was never told about. An art URL is whatever an upstream said (Last.fm, Deezer, Wikipedia, Cover Art Archive, Spotify, a Navidrome's artist info), and one pointing at `127.0.0.1`, a cloud metadata address or anything else on the station's own network was fetched and, if it answered with an image, served publicly. Every hop is now resolved before it is connected to and refused if it reaches a private address, and redirects are followed by hand so a public host cannot bounce the fetch onto a private one. The servers you pointed a plugin at are still trusted, by host and port, so a Navidrome on your LAN keeps its cover art.
- The console is now served with security headers: a Content-Security-Policy, `X-Frame-Options: SAMEORIGIN`,
  `X-Content-Type-Options: nosniff` and `Referrer-Policy: same-origin`. The policy allows scripts only from the station
  itself and allows the console to be framed only by the station's own pages, so a page elsewhere can no longer embed
  the console in a frame to trick someone into clicking inside it. If you showed the console inside another dashboard's
  iframe, that dashboard's page is now refused. The stream, HLS and TuneIn URLs players fetch are unchanged, and so is
  the API.
- Settings, Security and Settings, Sign-in and connections are one section now, Sign-in and security. Your own sign-in comes first: your authenticators and linked sign-ins, your API keys and the apps you have connected. Below that is what the station offers everybody: identity providers, who may join through one, whether apps may connect, and the apps registered with it. Setting up a provider and linking your own account to it no longer means two pages. An old link to Sign-in and connections opens the new section. The Stream Deck plugin points you to the new name when it asks for an API key.

## [0.30.1] — 2026-09-23

- A plugin setting can offer the station's similarity sources as its choices (`optionsFrom: 'plugins.similarity'`).
  The type allowed it, but the check a plugin's manifest passes at load did not, so a plugin that asked for
  it was refused and never started.

## [0.30.0] — 2026-09-23

- A third voice: the station can speak through a [Rhapsode](https://github.com/MaroonedSoftware/rhapsode)
  server, which holds several speech engines at once and publishes what each of them can do.

  **A voice belongs to an engine**, so the Voices table names both: one station can read its news in
  one engine's voice and its breaks in another's. Rows that leave the engine column empty take the
  default engine, which is the whole setup for a station running one. The engines this server has, the
  voices each of them holds — including any you have cloned in yourself — and the builds it can load
  are all offered in the form once it can be reached.

  **It asks the server what an engine can do rather than assuming.** Which performance cues a voice can
  perform, whether it can be asked for a hushed or frantic reading, and how much text it takes in one
  call are read from the server per engine, so a writer is offered what this station can actually
  deliver. It also reads which audio formats the server can encode: a Rhapsode built without ffmpeg
  offers wav alone, and the station asks for wav rather than losing the break.

  **Residency stays with the server.** There is no unload switch and no idle timer here, because
  Rhapsode queues, evicts and reloads models itself. The one setting is how long to keep a model loaded
  after a break — leave it empty to use the server's own.

## [0.29.1] — 2026-09-23

- Emptying a plugin setting that had a value now saves. The console sends a cleared field as `null`, and the host handed that straight to the plugin's own schema, so an optional number (Rhapsode's keep-alive, Chatterbox's idle unload, Navidrome's bit rate, the model's temperature) was refused with nothing but "Invalid input" under the box. A plain field sent as `null` is now removed, both from the form the schema judges and from what is stored, so the plugin reads it as not set.

## [0.29.0] — 2026-09-23

- A caller can now be tied to the hosts it rings in to. Pick them under "Rings in to" when editing a caller, and a phone-in only casts callers tied to whoever is presenting it, plus any caller tied to nobody. So the conspiracy host's regulars can be kept on his show and off the breakfast show. Among the callers who may ring, whoever rang longest ago still goes first. Deleting a host unties its callers rather than silencing them, and a caller card says who it rings in to.
- Callers keep their own voice on a phone-in. A caller writes his turn with the host's turns in front of him, and on the conspiracy host's first call the trucker came back talking in the host's Southern dialect. Every caller now forbids that dialect, and a polished production's check pass reads each speaker's forbidden words (it used to read none of a character's sheet at all), naming them when it asks for the turn to be written again.

## [0.28.0] — 2026-09-23

- Settings, Security has a Linked sign-ins card. Link any identity provider the station offers to your own account, after proving it is yours at the provider, and sign in through it from then on. Unlink one the same way. The station refuses to unlink the only way an account can sign in, and refuses to link an identity that already belongs to somebody else's account, and says so on the card when it does. The SDK's factor registration takes `{ method: 'oidc', provider }` and answers with the provider's address.
- Approving an app happens on a new page in the console: it says which app is asking, where your answer goes, and that the app will be able to do what you can, and warns when the app runs only on your own computer. Settings, Sign-in and connections lists the apps registered with the station and lets an operator register one by hand, with its secret shown once, or withdraw one. Settings, Security lists the apps you have connected, each of which you can disconnect. Signing in now always returns you to the page you were trying to open, query and all.
- The station can be an OAuth authorization server, so an app such as a Claude connector can connect to it as whoever approves it. Turn it on under Settings, Sign-in and connections, then point the app at your station's public address followed by /api/mcp. The app registers itself, sends you to the station to sign in and approve it, and gets a token that works at that address only. It can do what you can, and nothing more. The MCP endpoint offers no tools yet; this is the way in, and the tools come next. Everything stays off until you switch it on.
- Signing in through an identity provider no longer creates an account for anybody who has one there. Somebody new gets an account only when the provider confirms their address and Settings, Sign-in and connections lists that address or its domain, and the account they get can listen and look but change nothing until an administrator gives it more. Everyone who already has an account signs in as before. A refused sign-in lands on the station's sign-in page with a sentence saying why, rather than an error from deep inside the station.
- A new public endpoint, `GET /auth/login/oidc/providers`, lists the identity providers a station offers for signing in, by name and button text. Starting a sign-in through one takes any provider's name rather than only `google`, and can carry `redirect_after`, a path on the console to return to afterwards; anything that is not a path on the console is ignored. The unused `OidcLoginStart` and `OidcLoginStartResponse` types are gone from the SDK.
- The sign-in page offers a "Continue with" button for each identity provider set up under Settings, Sign-in and connections, and none on a station that has none. Signing in through one comes back to the page you were trying to open, as a password sign-in already did. A sign-in the station turns away says why on the page it lands on.
- Signing in through an identity provider is set up in the console now, under Settings, Sign-in and connections, rather than through two environment variables that only knew about Google. Add a row per provider: Google, Authelia, Authentik, Keycloak, Microsoft or anything else that speaks OpenID Connect, with its issuer, client id and client secret. The secret is stored encrypted and never shown again. Each provider's redirect address is your station's public address followed by /api/auth/login/oidc/callback.

  A station that had GOOGLE_OIDC_CLIENT_ID and GOOGLE_OIDC_CLIENT_SECRET set copies them into that list once, at its first start after this upgrade, and says so in its log. The variables are not read after that and can be removed. The unraid template no longer has the two Sign-in fields.

  Beside the providers is the list of addresses and domains allowed to create an account through one.
- The station moves onto version 6 of its sign-in library. Nothing about signing in changes. A token that refreshes a session for an account deleted since is still refused and its session revoked; that check now runs inside the refresh itself, because the new library refuses the quick look at the token it used to take first, and that look had quietly stopped checking anything. Google sign-in is wired the way the new library expects, and a test now builds the real sign-in wiring so a mistake there fails the build rather than the server at boot.
- A phone-in nobody gave a subject to is now about why the caller rang. Calls taken by a broadcast's standing call-in rule carry that broadcast's brief, and most broadcasts have none, so the call used to be planned around nothing and the model made a subject up: the conspiracy host's first call was a chat about a community garden. With no brief, the caller's own preoccupation (the thing on their mind that day) is now the subject, for the plan and for every turn. A brief, when there is one, still wins.
- Productions written in the `polished` mode now go on air. Every one of them used to stop after its turns were written, with none of them ever spoken, so a phone-in never reached the running order; and because a broadcast that takes calls commissions a new call only once the last one has settled, one stuck call stopped every call after it. The `outlined` mode, the default, was never affected. Productions already stuck in `rendering` stay there; cancel them from the productions page and the next call is commissioned.

## [0.27.3] — 2026-09-23

- Three new callers for the conspiracy host's phone-ins. Wendell is sure the host is secretly one of them and always has proof coming next time; Lonnie is a long-haul trucker who agrees with every word and then tells him about something he saw from the road; Gary rings about one small worry at home and hangs up more worried than he rang. Each carries the same limits the host does, and each has its own voice on both bundled speech engines. A fresh station gets them with the other callers; a station that already has callers can add them from the personas page.

## [0.27.2] — 2026-09-23

- The conspiracy host is now deadpan. He is every bit as unhinged, but he has seen too much to be excited: the wilder the claim, the flatter he says it. He broadcasts from a trailer in the West Texas desert and mentions its state the way other men mention the weather, answers a question with a stranger theory that has nothing to do with it, sometimes opens with a string of tabloid questions, and makes up new theories on the spot as well as believing the classics. Still one theory per break, and still nothing that hurt anybody.
- A piece of writing its source stops offering is withdrawn rather than read forever. Before this, when a narration plugin stopped listing a chapter (an operator marking a licence page or a contents page as not to be read, after the station had already seen the book), the station kept choosing it as next: it asked for the words, got none, gave up after three tries, and never read anything else in that book again. Now each refresh marks what the plugin no longer lists, the station passes over it, and the Narrations page shows it as Withdrawn with the date. Listing it again brings it back. A refresh withdraws nothing when a plugin lists nothing at all, since that is also what a plugin answers when it could not read the book today, or when it lists 200 pieces or more, since that may be only the first 200. A chapter already in the running order when it is withdrawn still airs.

  The same pass also fixes a reading that finished being spoken after it stopped being the next one (a newer issue of a column arrived, or its band was removed): it is now collected and put away, where before it stayed in the list of unfinished productions, crowding out phone-ins.

## [0.27.1] — 2026-09-23

- The conspiracy host is now a Southern man. His dialect is in every sentence (y'all, fixin' to, I reckon, might could, dropped g's), his sample lines, stories and fallback phrasings are retold in that voice, and the British places he used to mention are American ones: a pull-off on the county road instead of a lay-by, a parking garage instead of a multi-storey car park. This changes the words he writes; how he sounds is the speech engine's voice for him, which this does not change. A station that already has him keeps its own row until an operator edits it.

## [0.27.0] — 2026-09-23

- The station now says when a newer release is out. The console's header names it, **Check-up > What’s new** lists it first with its notes and a link to its release page, and the Build section of Check-up says so. The station asks GitHub for the project's public list of releases once when it starts and then every six hours. **Check now** on What’s new asks straight away. Each request is anonymous and carries nothing about the station. It never installs anything: upgrading is still pulling the new image.

  It is **on** by default. Turn it off under **Settings > Station > Check for new releases**, and it sends nothing at all. A station that follows `latest` is told about a release only once one is out that it has not already picked up from `main`.
- The console now says what changed in each release. **Check-up > What’s new** lists every release this station contains, newest first, with its notes, and marks the one it is running. The notes come from the changelog built into the station, so the page works with no internet connection. It shows the five newest releases and the rest on request, and the Build section of Check-up links to it.

## [0.26.3] — 2026-09-23

- The conspiracy host now speaks in the present tense, even about what he saw years ago, and his three seeded stories are retold that way. His delivery is cheerfully unhinged rather than hushed and paranoid: every theory gets bigger and faster than the last, he congratulates himself when he cracks one, and he is funny because he means every word. Each talk break is about one theory and only one: whichever he has on his mind, or the one in the story he is telling, and he goes deeper into it rather than moving on to the next. What he will not talk about is unchanged. This changes the seed a fresh station starts with; a station that already has him keeps its own row until an operator edits it.
- A character can now keep subjects apart, so that no break brings up two of them. In the persona editor, "Never in the same break" takes one subject per line, written as the words that mean it separated by commas (for example `bigfoot, sasquatch, yeti`). A break that uses words from two lines is refused, the model gets one retry, and after that the character's own fallback phrasings speak. Words match the way diction markers do, plurals included, and a word that only appears inside the title of a record the break names does not count. The words are shown to the model too, so it knows the rule it is being held to. News, weather and almanac bulletins are excused. The field is stored on the persona, is in the API and every SDK, and travels in persona export files. The conspiracy host's seed uses it, with one subject per theory.

## [0.26.2] — 2026-09-23

- An API key typed into a provider row of the Language model plugin (or any other table with a key in it) is no longer lost the second time the form is saved. The first save stored it. The next save, made without reloading the page, sent the row as if it were new, so the stored key was dropped and the save was refused with "Anthropic and Gemini need an API key". A row now keeps the same identity from the moment it is added, so its key stays attached across saves. A station already caught by this only needs the key typed in once more. (#242)

## [0.26.1] — 2026-09-22

- The conspiracy host has been rewritten. He used to be one man with one alien abduction; he now believes all of the classic theories at once: aliens and Roswell, chemtrails, the flat earth, the moon landing filmed on a soundstage, and bigfoot. His talking points, sample lines, fallback phrasings and three seeded stories are all new. He still never touches anything that hurt anybody (illness, vaccines, elections, wars, disasters, real deaths) and never blames a real person, a religion, a people or a nationality. This changes the seed a fresh station starts with; a station that already has him keeps its own row until an operator edits it.
- The Countdown host that ships with a new station is now keen on trivia. It tells the story behind a record first, then names it, drawing only on what the station knows about the track, the album and the artist. It says a chart position or a year only when the station's notes give one. An existing station keeps its own copy of the Countdown host as it is: to get the new behaviour, set "How much they lean on what the station knows" to Keen on its page in the console.
- A persona can now be keen on trivia. Set "How much they lean on what the station knows" to Keen on a host and each talk break is handed up to four facts per record instead of two: one each about the track, its album and its artist before a second about any. The break is then built around the story behind the record, with room for about 70 words instead of 40. The rule that a host may only say what a note says is unchanged, and news, weather and welcomes are unaffected. Characters imported from a persona file carry the setting with them.

## [0.26.0] — 2026-09-22

- **Settings, Breaks** is a new section holding how often the station talks and for how long: breaks,
  jingles, calls, the welcome for a new listener and the word limits. They were at the top of Settings,
  Rotation, which now keeps to what the station plays. Nothing about them changed but where they are.
- **Settings, Bulletins** is a new section for what the station reads of the news, the weather and the
  date: how many headlines and how old, which feeds, how far ahead the weather looks, what it picks out of
  the day, and whether the presenter may mention the weather or the date between records. They were in
  Settings, Rotation, which now holds only what the station plays.
- The station says so when the timetable changes the show. **Settings > Breaks > Say so when the show
  changes**, which is **on** for any station that allows breaks.

  Between the last record of the old show and the first of the new one, whoever presents the new show
  thanks the last host by name when that was somebody else and names the show starting. A host carrying
  on into their own next show just names it. When a block ends with nothing scheduled after it, the
  station names the show that ended and carries on with what it plays between shows. Only a change the
  timetable makes is marked: putting something on air yourself stays silent, and a block opening a
  setlist or a feature marks nothing, since those take no breaks.

  The lines are yours to change under **Voice > Phrasings > What the station says when the show changes**, with
  `{{show.name}}`, `{{outgoing.show}}` and `{{outgoing.name}}` for the two shows and the last host. A
  listener who tunes in just before one hears it as their welcome, as with a jingle.
- The MusicBrainz plugin can scrobble what the station plays to ListenBrainz. **Plugins > MusicBrainz and
  ListenBrainz > Scrobble what the station plays to ListenBrainz**, which is **off** until you switch it
  on, and needs the ListenBrainz token already in those settings.

  It is a second destination beside Last.fm, and the two fail independently: each has its own queue
  and its own retries. A token ListenBrainz refuses keeps the plays for later and says so in the log,
  without taking the plugin's enrichment or similar artists down with it.
- A cap on how many people can listen at once. **Settings > Stream > Most listeners on each stream**,
  which is **off** (zero) until you set it.

  The number applies to each stream separately: the MP3 mount, each extra format you have switched on,
  and HLS. Somebody already listening is never cut off; only a new listener is turned away. Saving it
  restarts the stream server, which drops everyone listening for a few seconds. A station that sets no
  cap renders exactly the stream config it rendered before, so upgrading restarts nothing.
- The station's own phrasings (what it says to a new listener, in a jingle, around the news, the weather
  and the date) have moved from Settings, Rotation to a new **Phrasings** tab under Voice, beside
  everything else about what the station says. Nothing about them changed: the same boxes, the same
  saved values, and the same switches under Settings to turn each one on.
- Talk-break phrasings are written on each character now, and the station-wide **What the station says**
  box under Settings, Rotation is gone. Every character the station ships with already carries its own,
  so a character's box was always read first and the station-wide one only mattered for a character with
  none. Such a character now falls back to the station's own five lines, exactly as clearing the old box
  did. If you had rewritten the station-wide lines, copy them into the phrasings of whichever characters
  should say them.
- Tune-in files for players that take a playlist rather than a stream address: `/listen.pls` and
  `/listen.m3u` at the root of the station's address. Each lists every stream the station publishes,
  MP3 first, as full addresses on the station's public address, and the `.m3u` adds the HLS stream when
  it is on. Point a hardware radio, a car receiver or a desktop player at either. Both need
  **Settings > Stream > Public URL** (or the station's own address from the environment), and answer
  404 without one.

## [0.25.2] — 2026-09-22

- The TypeScript SDK no longer depends on `decimal.js`. Its generated types imported `decimal.js` even in files with no decimal field, and no contract has one today, so the import is gone and so is the dependency. That also means importing the SDK no longer calls `Decimal.set(...)` on your copy of `decimal.js` as a side effect. If your own code relied on the SDK having set `toExpNeg` and `toExpPos`, set them yourself.
- A failed request now shows up in the station log with its method, its path (never the query string, which can carry a token), its status, and the request and correlation ids. Before this, a line like `Too Many Requests` didn't say which route was refused. Refusals that are the caller's fault (401, 403, 404, 409, 429) are logged as warnings rather than errors, so the errors in the log are the station's own faults.

## [0.25.1] — 2026-09-22

- The audio chain's log is mostly useful lines again. Liquidsoap warned about a "possible source leak" and printed its whole list of sources, about 40 lines each time, whenever the station had more than 50 sources. The station normally runs with 50 to 52 and nothing is leaking, so the warning now waits until 100. Beyond that, the audio chain no longer uses two functions Liquidsoap has deprecated, so it will keep starting after a future Liquidsoap upgrade removes them.
- When a service answers with something that is not JSON, the error in the station log no longer includes the API key from the request URL. Keys sent in the query string (Last.fm's `api_key`, for example) now show as `REDACTED`, and the rest of the URL is kept so you can still tell which call failed.

## [0.25.0] — 2026-09-22

- The station can play jingles between records. **Settings > Rotation > Minutes between jingles**, which
  is **off** (zero) until you set it.

  A jingle is a few seconds of the station saying its own name between two records. It never lands next
  to a break, and a break always gets the gap first. If you have jingles recorded, drop them in the
  segment inbox's `jingle` folder or upload them on the Segments page with the kind `jingle`, and the
  station plays those, never the same one twice running. With none recorded, it says one of its own
  lines (**What the station says in a jingle**, under the same settings), ending on a sound from the
  presenter's soundboard if they have one. The lines only ever say the station's name and the
  presenter's, never a record or the time of day.

  A listener who tunes in just before a jingle hears it as their welcome, and the station does not greet
  them a second time on top of it. A `jingle` rule on the format clock still works for a different rate
  at different times of day.

## [0.24.0] — 2026-09-21

- Scheduled shows can now start on time. **Schedule > Timetable > At a boundary > Start shows on time**,
  which is **off** until you turn it on.

  When a block on the schedule starts, the record already playing is left to finish, and that has not
  changed. What was missing was a limit: a seventeen-minute record playing at the top of the hour meant
  the new show started at seventeen minutes past. Turn this on and a record from the programme that
  just ended that is still playing a set number of minutes into the new block (five unless you change
  it) is cut, the same way the Skip button cuts, so the show starts close to when the timetable says.
  Most records end well inside five minutes, so it is only ever the long ones.

  Only the schedule's own changeovers are affected. A programme you put on by hand always lets the
  record finish, and so does a changeover that happens late in a block (when a hold runs out, say):
  the record is never counted as overrunning for longer than it has actually been playing. Each cut is
  written to the activity feed, naming the record and the show it was holding up.
- Measuring records no longer makes the stream fall behind.

  The analyzer that works out where each record starts and ends and how loud it is now runs at a
  lower priority than the audio chain. On a busy machine the two used to compete as equals, and while
  a batch of records was being measured the broadcast could fall seconds behind real time; once, by
  26 seconds. Measuring now waits for the stream instead of the other way round. Nothing changes on a
  machine with CPU to spare.
- A presenter no longer says the same thing twice in one show.

  The station already shows the model the last few things it said and asks it not to reuse them, and
  now it checks. A talk break or a welcome that repeats a long stretch of an earlier break word for
  word (the same anecdote told again, the same intro read out a second time, a line turned into a
  habit) is sent back once to be said differently, and the ordinary phrasings air if the second try
  repeats itself too.

  Only long stretches count. The time, the station's name and a record's title come round again all
  the time and are left alone. News, weather and This Day are left alone too: when they repeat
  themselves it is because the headline or the conditions are the same, and saying them differently
  would not change that.

  The reason shows up in the script history as "said again, word for word, a long stretch of something
  the station said a few breaks ago".

## [0.23.0] — 2026-09-21

- The station can now delete media files that nothing points at any more. **Settings > Housekeeping >
  Delete media files nothing points at**, which is **off** until you turn it on.

  Records, cover art and the audio of everything the station has said are kept in folders named after
  what the bytes hash to, with a row in the database pointing at each one. When a row goes without its
  file going — a crash between writing the bytes and writing the row, or something deleted through the
  API — the file is left behind, and nothing can ever reach it again, because everything that reads
  one of these files starts from a row holding the name to ask for. Storage on the settings page has
  counted those files for a while and deleted none of them. This is the half that deletes them.

  Nothing that still has a row is touched, however old it is, and a file two rows share — the same
  ident at three slots in an hour is one recording — is kept as long as either row wants it. The
  voice previews are never swept at all: they are named after the question they answer rather than by
  any row, so every one of them looks unclaimed and none of them is.

  **A file is left alone until it has sat unclaimed for a day**, which you can change and cannot set
  below an hour. That wait is the whole safety of it: a file being written right now has no row yet
  either, for the moment between the two, and at that instant it looks exactly like one whose row has
  gone. A day is far longer than anything the station does, since writing a break takes seconds.

  The sweep runs nightly at 05:17 and puts one line in the activity feed when it removes anything,
  under a new **Storage** filter. It will not run at all while the switch is off.
- Presenters can now tell a story across several breaks, and keep a running joke going.

  A story on a character's shelf can be an ordinary one-off, a story in PARTS that goes out a piece at
  a time and gets somewhere, or a running BIT with no end that the presenter keeps coming back to and
  building on. A story in parts only moves to its next piece once the last one has actually aired, and
  a presenter leaves a wait between returning to the same thing — you set how long on the Settings
  page, under the persona group.

  Every time a character carries one of its own stories into a break is now written down, along with
  what it actually said. That record is what a running joke is built on, and it is also the thing the
  new Memory panel shows: what this character has told, newest first, with a way to roll back to any
  moment. Rolling back undoes what the station worked out on its own — the tellings, and anything the
  nightly passes wrote — and never touches a story, a note or a part you typed yourself. There is a
  preview before anything happens, and "clear all of it" for a fresh start.

  With a way back in place, a character can also be left to develop unsupervised: the new
  "Whether they develop on their own" setting on each persona decides whether the nightly passes hold
  their ideas for you to approve, as they always have, or keep what they write. Every character ships
  holding them for you.

  The nightly pass also learns two new tricks where it is switched on. It can suggest the next part of
  a story you have already started, and it can notice a running thing you have been doing on air
  without having written it down — it only offers one when it can quote the line it spotted it in. And
  it summarises where each running joke has got to, so the presenter is reminded what the thing has
  become rather than handed its own last sentences to repeat.

  One older rough edge goes with this: a note distilled from a break you thumbed down is no longer
  used. A character can no longer be taught to repeat something you said you disliked.

## [0.22.0] — 2026-09-20

- This day in history, as a kind of break the station can be given

  The station already reads the news and gives the weather. This is the third
  thing a presenter does between records: something that happened on today's date
  in another year. Put a **This day** band on the format clock and it airs; the
  presenter can also reach for the date mid-conversation, the way it reaches for
  the weather.

  There is nothing new to sign up for. The bundled Wikipedia plugin answers it,
  out of the same encyclopaedia the station already draws its facts from, so an
  install that has given it a contact address has this already.

  **A day is mostly general history, and this is a music station**, so
  "What the station picks out of the day" under Settings, Rotation decides what to
  do about that. The default puts the musicians first and keeps everything else
  behind them, which means a thin day still has something to say; "Music only" is
  the stricter reading and will skip the slot rather than reach for a treaty.

  What the station says is what its source published. The break frames one entry
  with the year and whether it is a birth, a death, an event or a day that comes
  round every year, and adds nothing at all — and where a model writes it instead,
  a year the station was never given is refused outright, exactly as an invented
  temperature is on the weather. Nothing is read out twice in one day, and the
  date is the one the break AIRS on, in your own timezone, so a break written at
  ten to midnight is about tomorrow.

  **A presenter can also mention the date on an ordinary link**, on the terms the weather already set:
  "Let the presenter mention the date between records", off by default, offers the day to the
  presenter to use or ignore. Most links ignore it, and the ones that do not mention an anniversary in
  passing rather than reading a list out. Anything said that way is spent, so a band on the clock set
  to This day has one fewer entry to use — a station that wants both is dividing one day between them.

  For plugin authors: `almanac` is a new capability, a month and a day in and
  entries out. The host decides which day it is, and your entries are read
  verbatim, so pass the source's own sentence and its descriptions along rather
  than composing anything.
- One page for every job more than one plugin can do

  Installing a second plugin that speaks, writes, or says who sounds like whom
  raises a question the console never asked out loud: which one does the station
  actually use. The answer was spread across four settings sections, in the
  section that owned the FEATURE rather than the one that owned the question, as
  a text box holding a raw plugin id. Most capabilities had no answer at all.

  **Settings → Providers** is now that page. Each job the station can do more
  than one way is a block: who can do it, which one is doing it, and for the jobs
  where order matters, the order they are asked in — drawn as the plugins
  themselves, by name, in the order the station is really using, so moving one is
  one click rather than rebuilding the default from an empty table first. A job
  only one plugin can do says so instead of offering a choice that is not one.

  Three capabilities gained an order they did not have:

  - **The weather.** Services are asked in turn and the first reading wins, so
    this decides whose forecast is read out. It was alphabetical by plugin id.
  - **Charts.** Sets the order of the menu, and decides outright which service
    answers a chart asked for by style.
  - **What the station believes about a record.** Sources are merged field by
    field and the first non-empty answer wins, so this decides who is believed
    about a year or a label. Each plugin still declares how much to trust it,
    which is what orders anything you have not listed; the setting is how you
    overrule that with what you can see on your own library. It changes what is
    looked up next rather than what is already stored.

  In every case an empty setting is exactly what the station did before, and
  listing a plugin never enables it: anything unlisted is asked after the ones
  that are, and an id nothing answers to is ignored rather than fatal.

  Two things that were invisible are now said out loud. A plugin **named** for a
  job and not running means the station is doing that job with nothing at all,
  because naming one is an instruction and never falls back; the page says so in
  red, and so does the plugin's own page. And every plugin card now says where it
  stands — "asked 2nd of 3 for who sounds like whom", "in use for speaking" —
  linking to the block that decides it, so the choice is visible from where you
  are standing when you make it.

  Nothing stored moves: the existing keys keep their names, and Rotation, Voice
  and audio, Words and Measurement each keep a line pointing at where their
  setting went.

## [0.21.0] — 2026-09-20

- Let the presenter mention the weather between records

  The station could already give the weather: a band on the format clock asks for
  it, and what comes back is a report — the conditions, today's high, and back to
  the music. That break is written to be correct, so the rules on it forbid
  comparing, advising and saying how any of it feels, because a presenter who does
  those things to a measurement has editorialised it.

  What it could not do was mention the weather while talking about a record. "It's
  sunny today, get out there and tan while you listen to this one" is a presenter
  doing their job, and every rule the station had about the weather forbade it.

  Turn on "Let the presenter mention the weather between records" and the reading
  is offered on an ordinary link, to use or ignore. Most breaks ignore it, which
  the prompt asks for in as many words: a link that notices it is outside is worth
  more than one that reports the forecast, and a presenter who mentioned the sky
  every quarter of an hour would be a station with a tic. The ones that take it up
  react to it, say what to do with an afternoon like this, and tie it to whatever
  is playing.

  The figures stay exactly as unfabricable as they are in a weather break. A number
  the service did not measure is refused before the words reach air, in the same
  check the weather break uses, and the station never rounds or converts on the
  model's behalf. What changes between the two kinds is only what a presenter is
  allowed to DO with a reading, never what they are allowed to claim about one.

  Off by default, and an upgrade changes nothing until you switch it on. It needs
  a weather plugin, a model writing the breaks, and "Where the station is" set;
  the station's own phrasings underneath the model do not mention the weather, so a
  station running without a model sounds exactly as it did. A break that does
  report the sky expires with the reading behind it, as a weather break does, so a
  sunny afternoon cannot go out at dusk — and one that ignored the offer is not
  held to a claim it never made.

## [0.20.0] — 2026-09-20

- A Deezer similarity source, so discovery works without an API key

  The station already reaches past its own library: it programmes part of every
  hour from artists who resemble what has recently aired, mixes neighbours into a
  playlist on request, and fetches a record it does not own when something picks
  one. All of that needed a similarity plugin, and there was exactly one —
  Last.fm, which needs an API key you have to go and register for. Until you had,
  the settings said discovery was on and nothing came of it.

  Enable Deezer and it works. There is no account, no key and nothing to fill in:
  Deezer's catalogue answers who resembles an artist, and what to play by them, to
  anyone who asks.

  It sits alongside Last.fm rather than replacing it. Two sources disagreeing
  about who sounds like Portishead are not in conflict, so the station keeps every
  name both of them offer and has a wider pool to programme from than either gives
  on its own.

  One thing worth knowing: Deezer's search is fuzzy and ranks by popularity, so
  this plugin takes an exact name match or nothing. An artist Deezer does not
  carry under the spelling your library uses is passed over quietly rather than
  answered with the nearest famous act, which would fill an hour with the wrong
  scene and look perfectly healthy while doing it.
- Similar artists from ListenBrainz, with no token needed

  The MusicBrainz plugin now also answers who sounds like an artist, using
  ListenBrainz's listening data. It is the same organisation's data under the
  same ids, which is why it lives here rather than in a plugin of its own, and
  it is now called **MusicBrainz and ListenBrainz** on the plugins page.

  The ListenBrainz token stays optional and does the same job it always did:
  enrichment in batches rather than one request a second. Similar artists work
  whether or not you have pasted one in, because the endpoint behind them is open
  to anyone.

  If you already run Last.fm, this sits alongside it. The station keeps every name
  both sources offer rather than picking between them, so the pool it programmes
  from gets wider.
- Records that sound like one record, from ListenBrainz

  When the station mixes similar records into a playlist it would rather ask
  "what do people play alongside this record" than "what else is by someone who
  resembles this artist". With a ListenBrainz token set, the plugin now answers
  the first question. Massive Attack's *Teardrop* comes back as Glory Box, Roads,
  Sour Times, Porcelain and In the Waiting Line.

  It needs the token because of how the data is keyed. MusicBrainz holds a
  separate recording id for every release a song appeared on, and the similarity
  data exists only against the one ListenBrainz treats as canonical; finding that
  one is a lookup only a token can make. Without a token the station keeps the
  answer it had, which is to reach for a record by a similar artist instead.

  This adds `labs.api.listenbrainz.org` to the plugin's network permissions,
  paced on the same budget as the rest of ListenBrainz.
- Name an artist's records from ListenBrainz, with a token

  Similar artists tell the station who to reach for; this is what it actually
  plays by them. With a ListenBrainz token set, the plugin now answers an
  artist's best known recordings, ordered by how much they are listened to.

  It needs the token, and says nothing without one. The endpoint behind it
  refuses anonymous callers, and the open endpoint that looks like a substitute
  is a radio sampler: asked for Daft Punk's best it offered a four-track medley,
  a mashup and a radio edit, and asked for Portishead's it offered album
  interludes and live takes. Records by the right artist that nobody would have
  chosen are worse than no answer, because the station has other sources and this
  one would have spoken over them.

  So: no token, and this contributes similar artists while Deezer or Last.fm name
  the records. With a token, all three answer and the station asks them in turn.
- Choose which similarity source the station asks first

  With more than one similarity plugin enabled, two of the three questions the
  station asks them take the first usable answer and stop: what to play by an
  artist, and what sounds like a particular record. Which source answered was
  decided by alphabetical order of the plugin id, which is not a decision anybody
  made, and an operator who trusted one source over another had no way to say so
  short of switching the others off.

  **Which similarity source to ask first**, under Settings, Rotation, is that
  list. Leave it empty and nothing changes. Listing a source does not enable it
  and leaving one out does not disable it: anything unlisted is simply asked
  after the ones that are.

  Who resembles an artist is unaffected, because that question is asked of every
  source and the answers pooled. Two sources disagreeing about who sounds like
  Portishead are not in conflict.

## [0.19.3] — 2026-09-19

- The station now says so when Icecast has no source on its mount. Liquidsoap could be running and
  answering while Icecast answered 404 to every listener, and "Why it is quiet" reported that as
  waiting for a listener, who could never arrive. It is now "the stream is not reachable", with a
  sentence saying Icecast has no source and a remedy: restart Liquidsoap so it connects again. For the
  first thirty seconds it is a wait rather than a fault, since a restarted Liquidsoap reconnects on
  its own.

## [0.19.2] — 2026-09-19

- YouTube Music records now play from the station image. The service that finds a record's audio was
  built into the image but never started, so every fetch, and the provider's **Test connection**,
  failed with `ECONNREFUSED localhost:9322` however the provider was set up.

## [0.19.1] — 2026-09-19

- The check-up page's app link now reads **Open in the app**, because the Android app opens it as
  well as the desktop one, and a code beside it can be scanned with a phone to point the app at this
  station.

## [0.19.0] — 2026-09-19

- You can ask the station to read your playlists again now, rather than waiting for the next hour.
  **Refresh now** on the Playlists page reads every playlist on every music source, and **Refresh this
  playlist** in a card's menu reads just that one. New records reach the library in a few minutes, and
  the activity feed says when the walk is done. Refreshing one playlist never retires a record; only a
  walk of everything does that.

  The automatic walk is now yours to set, under Settings, Housekeeping: turn it off, or make it run
  every few hours instead of every hour. Refresh keeps working either way.
- A YouTube Music provider the station can search and play

  Search YouTube Music and import the playlists on your account, signed in with a
  cookie you paste. It reaches the live sets, sessions and uploads that are on no
  streaming service.

  Audio is resolved by `ytaudio/`, a new bundled Python service on yt-dlp that
  turns a track into a URL the station fetches itself, with nothing proxied. It
  resolves **signed out**: the cookie is used for search and your library only and
  never reaches the resolver, because YouTube serves signed-in sessions nothing the
  station can fetch, Music Premium included. A record that only an account may play
  (age-gated, members-only) is skipped rather than aired.

  The cookie has no refresh and expires on the account's own schedule. Because
  YouTube serves search to signed-out callers, an expired cookie would otherwise
  leave the station searching happily while the library went dark. So the plugin
  proves the credential by using it, at startup and behind Test connection, and
  reports a dead one as an authorization failure rather than as trouble at YouTube.
- Airing a playlist none of whose records is in the library now refuses, instead of reporting the
  station on air and playing only the bed. A record the catalog has never seen has no way to fetch its
  audio, so an order made of nothing else was consumed without a sound. The console now says the
  playlist is not in the library yet, and why: it is catalogued when its plugin syncs, and this one is
  either not listed by the provider or was added since the last sync. A playlist with some records in
  the library airs as before, and a catalog that cannot be read never causes a refusal.

## [0.18.0] — 2026-09-18

- A page on any other site can now read what your station is playing. `/api/nowplaying` answers
  without a sign-in as it always has, and now also answers a browser on another address, so a widget
  of your own, or the station directory at deadair.radio/community, can show the record and the show
  live. It says nothing it did not already say to anybody who asked, and every other route keeps
  answering only the console.

## [0.17.1] — 2026-09-17

- Pressing Test connection on a server that is not running no longer switches the plugin off. The
  three plugins that talk to something the operator runs themselves — both speech engines and the
  analyzer — reported an unreachable server by failing the call rather than by answering it, and the
  host counts a failed call towards the breaker: three presses quarantined the plugin, which for a
  speech engine is the station left with no voice and for the analyzer is a station that stops
  measuring, in both cases because somebody pressed the button that asks whether the server is there.
  They answer now, the address is in the answer, and none of it counts against the plugin.

  A failure on the wire also says what it was. `fetch` reports every one of them as "fetch failed" and
  hides the reason a level down, so "connection refused" — nothing is listening on that port — read
  exactly like a name that does not resolve and like a server answering on the wrong protocol. The
  reason and its code are now in the message, wherever a plugin's last error or a record's audio
  failure is shown.

## [0.17.0] — 2026-09-17

- A weather forecast and a news bulletin now say what they are on the stream itself: `Your Station -
  Weather in Brooklyn` rather than the station's name alone, on a car screen, a hardware radio and the
  listener apps alike. Talk breaks, idents and anything you add keep showing the station's name, since
  nothing can tell from a label alone whether it was written for a listener or for the person running
  the station — the break's own writer decides, and only the ones that produce a listener-facing line
  offer one.
- Disliking something now reaches the show that is already on air. Until now a dislike was applied
  where a running order is BUILT — when the station draws records, and when a playlist is put on air —
  so an order that had already been decided went on playing what you had just forbidden, sometimes for
  hours. Rating an artist, a record or a song `disliked` takes every record it forbids out of the
  running order straight away, and if one of them is what is playing, it is cut where it stands rather
  than allowed to finish. A break that had promised one of the departed records is rewritten while
  there is still time, and the station tops the order back up to make up the gap. Nothing changes about
  a like, which has always been a weighting on the next draw rather than an instruction.

## [0.16.0] — 2026-09-17

- The running order shows the picture a break wears. A weather forecast and a news bulletin already
  had one on the stream and in a listener's player; the order at the desk and on the phone drew a
  microphone against every break, so the same forecast looked like two different things depending on
  where you were standing. Both now draw the picture, and the microphone is what a kind with no
  picture falls back to.

## [0.15.0] — 2026-09-17

- A weather forecast and a news bulletin now have pictures of their own. Both used to wear the
  station's logo on the mount and nothing at all in a listener's app; each kind of break can carry its
  own artwork instead, which reaches the stream's artwork field, the phones, the desktop app and the
  console alike. The station ships one picture for `weather` and one for `news`, and an operator can
  replace either with their own under Settings → Artwork, or put the shipped one back. Every other
  kind of break still shows the station's logo, as the bed and off air do.

## [0.14.0] — 2026-09-16

- A phone-in joined into one piece of audio now takes up its real length in the running order. It always went in as one item and the item never said how long it ran, so the clock treated a ten-minute programme as taking no time at all and planted whatever came next on top of it: the news at the top of the hour arriving ten minutes into a call. An episode of somebody else's podcast has been placed with its length for a while; a programme the station made itself now is too, measured by the mixer that joined it rather than claimed by a publisher.
- Plugins can now offer text for the station to read out. A `narration` plugin says what series it has (a book, a newsletter, a queue of long reads), what instalments each one holds, and the words of one when the station asks for them. The station speaks it itself, in its presenter's voice, so a chapter gets the pronunciation lexicon and the performance cues the station's own words get. Nothing carries it on air yet; that follows.
- Put a narration band on the format clock and the station reads at that time: the next chapter of a book, or the newest issue of a column, in the presenter's voice, with a talk break in front of it introducing what is coming. The mount names the piece and the series while it plays, and the station remembers where it got to, so tomorrow's band reads the next chapter rather than the same one. A band with nothing left to read goes quiet and says why rather than airing something else.
- The station can now read a piece out loud. Ahead of a narration band's slot it fetches the words, splits them into as few parts as its speech engine will take, and speaks each one in the presenter's voice, with the pronunciation lexicon and everything else the station's own words get, then has the mixer join them into one recording. It works well ahead of time and yields to anything the presenter needs now, so a chapter being made never delays a break. Nothing airs it yet; the band that places it follows.
- A Readings page in the Library, beside Podcasts: what the station has been given to read, every piece of it, and where the station has got to. Each one says whether it has been spoken yet, is being spoken now, or could not be and why, and any of them can be read out of turn. A narration band's topic can pick a series from the same list rather than needing an id typed in.
- The station now keeps track of what it has been given to read out. A narration plugin says what series it offers (a book, a column, a queue of long reads), and the station remembers every piece of each, in the order that series is worked through: a book from its first chapter, a column from its newest issue. It re-reads the list twice an hour, and the Clock can point a `narration` band at one of them. Nothing is spoken or aired yet; that follows.
- A speech plugin can now say how much text its engine takes in one go, and the station knows how to cut something longer than that into as few calls as will fit. It cuts at the strongest boundary available, between paragraphs first, then between sentences, then between words, because a cut mid-sentence is audible where a slightly longer call is not. Nothing a presenter says is anywhere near any engine's limit, so no break changes; this is groundwork for reading something long out loud.
- A phone-in being made for later no longer holds the speech engine in front of the breaks the presenter needs now. Its beats were queued at the same rank as anything on air, so a break planted while a programme was being spoken waited behind every remaining beat of it. A programme now yields to the station while its slot is far off and takes precedence as that slot approaches, which is the same earliest-deadline rule its writing already followed.
- A mistyped `DATABASE_PORT` now stops the station with a message naming it. It was read as `config.get('DATABASE_PORT', 55432)`, which types as `number` and answers the string `'5432'` whenever the variable is actually set, and worked only because `pg` coerces it on the way into the socket. A value the parser could not read took the same path and became `NaN`, which is falsy, so `pg` read it as a port nobody set and fell through to `PGPORT` and then to its own 5432: `DATABASE_PORT=54 32` surfaced as a refused connection, or as authentication against whatever else answers on 5432, rather than as the two characters that caused it. It goes through `requiredNumber` now, like `REDIS_PORT` beside it, which refuses a value that is present and unreadable and falls back only for a key nobody set. Its tests passed the port as a real number for as long as they existed, which proved nothing about a resolver whose whole bug was the string, so they pass strings now and the fixture type refuses anything else.
- The station can be pointed at a Redis that asks for a password. It read `REDIS_HOST` and `REDIS_PORT` and nothing else, so an operator whose cache wants `AUTH` had no way to say so and [#160](https://github.com/robert-dean/deadair/issues/160) ran a second Redis daemon beside the one they already had. `REDIS_USERNAME`, `REDIS_PASSWORD` and `REDIS_TLS` now sit beside the address (a Redis with only `requirepass` set takes the password alone and no username; `REDIS_TLS` is the connection rather than the password, and without it the password travels in the clear), and `REDIS_URL` takes the whole thing as one string instead, which is the shape a hosted Redis hands you and the only way to name a database index. Set the URL and it is the entire answer: the five discrete variables are not consulted at all, because a merge of the two is a station connecting to the right host as the wrong user, and the `full` image fills the loopback ones in itself. A URL it cannot read stops the boot rather than falling back to localhost, and no message about it ever quotes the value, since a Redis URL carries the password. `REDIS_PASSWORD` and `REDIS_URL` are scrubbed from `process.env` after the config snapshot resolves, like the database password already was. Everything that talks to Redis (both rate limiters, the sign-in mail limiter, the cache and the session store) shares the one client, so all of it is covered. `REDIS_PORT` is read through `requiredNumber` in the same pass: it was handing ioredis the string `'6379'` whenever it was set and working only because the connector coerces it, so `REDIS_PORT=63 79` was a `NaN` port rather than an error naming the variable.

## [0.13.3] — 2026-09-16

- A station whose records come from Navidrome is no longer told it is not authorized to fetch audio. The desk's attention list decided which plugin feeds the station's track fetcher by looking for the `stream` capability, which Navidrome declares too — it puts records on air by minting its own URLs and has no use for the fetcher's Spotify login. Because the shim runs in every image and holds no stored login until somebody authorizes it, every Navidrome-only station saw a permanent `failure` row telling it to go and authorize a fetcher it never touches, routed at a plugin page that correctly offers no such card. The list now reads the `trackFetcher` permission, which is the fact the plugin page was already moved onto and the only one that says a plugin's audio goes through the shim.

## [0.13.2] — 2026-09-16

- A record now reaches air with the station's own cover rather than the provider's, even when it was picked before the art store had one. The running order stores the cover a record was picked with and nothing revisited it, so a cover fetched afterwards never reached the record it belonged to and that record aired under the station's logo. The director now resolves it on every commit pass and asks for any cover the store has never seen, ahead of the scheduled sweep, which walks the catalog alphabetically and has no idea what is on tonight. A cover that is late, failed or unreadable still just shows the logo and never holds up a record.

## [0.13.1] — 2026-09-16

- Cached artwork is served under a filename as well as under its id: `GET /art/{id}/{filename}` answers the same bytes, chosen by the id, and catalog reads now mint `art/<id>/cover.<ext>` from the extension the store recorded. This is what a hardware player needs before it will fetch a cover at all, since it decides whether a URL is a picture by looking at the URL rather than by asking. An asset with no recorded extension keeps its bare `art/<id>`, and every existing URL still works.
- A setting that says "leave empty to …" now shows what empty actually comes to. Three of them do: the public URL falls back to the address the station was deployed with (`SPA_BASE_URL`, then `APP_BASE_URL`), the advertised hostname to the public URL's, and the station timezone to whatever the server is set to. Until now the console could only repeat the sentence, because the values are worked out server-side and nothing on the wire carried them, so an empty Public URL showed `https://` — a hint, not the address listeners are actually being sent to. `GET /settings` gained a `derived` map beside `values` and `configured`, and the console draws each entry twice: as the empty field's watermark, and as a line under it ("Using https://… while this is empty."), because a placeholder alone reads as an example of what to type and is not reliably announced to a screen reader. Every entry is what the station WOULD use with the box left empty rather than what is in force, so a field somebody has filled in still reports what clearing it would mean, and the line answers to what is typed rather than to what is stored. The advertised hostname's `localhost` floor is carried through rather than hidden: that is genuinely what Icecast calls itself with nothing to go on, and it is the thing the live station's empty public URL was quietly doing.
- The artwork the mount broadcasts is now only ever the station's own. A provider's cover URL is never put on the wire: a player will not fetch one, since it ends in an id rather than in a picture's name, and the field reaches every listener, so a Subsonic cover link would have handed the operator's own credentials to anybody who connected. A record whose cover the station has cached carries it, and anything else carries the station's logo.

## [0.13.0] — 2026-09-16

- A break the model nearly got right is now put back to it once, rather than going straight to the station's fallback phrasings. When a script is refused for something the model can act on — it did not sound like the character, it used wording the persona forbids, it reached for a signature just used, it read a sample line back, it named the wrong part of the day, or it answered with nothing — the same writer is asked again, told which rule it broke and shown what was refused. Refusals about the records themselves (a break about neither of them, a record announced on the wrong side, an invented year) are not retried: those mean the model misread what it was given, and asking again invites it to invent something that fits. The second ask waits only as long as the break's own deadline allows, so it can never make the station late, and both attempts are recorded, so the refusal and the rewrite are both in the history.
- The audio chain's log level is a station setting. `stream.logLevel` is Liquidsoap's own 1-5, offered as a named menu ("Normal", "Debug — for diagnosing a fault") and materialized into `radio.env` as `LOG_LEVEL`, so the config watch restarts Liquidsoap with it like any other stream setting. It was reachable only as a container variable before, which on unraid means editing the template and which nothing in the console could show — and on 2026-09-16 the diagnosis of an audio chain that took a record and never resolved it ended at "raise the level and wait", because the layer that stopped only logs at 4. Two things the help text says because they are not guessable: a restart CLEARS a stuck chain, so this is for leaving on and waiting for the next occurrence rather than for turning up during one; and at 4 and above the log holds the playout bridge secret in plain text, which is why reading logs is `platform.manage`. The resolver reads it through `numberFrom` rather than `numberOr`, because `Number('')` is 0 and finite, so a blanked box would have resolved to zero and clamped to 1 — a station that quietly stopped reporting its own faults.
- The production image rotates the audio chain's and track shim's logs. Neither was bounded by anything: Liquidsoap has no rotation setting at any version and the shim's supervisor holds one append redirection across every restart, so both grew for as long as the station ran. Measured on the live station, `liquidsoap.log` was 15.5 MB after thirteen days at the default log level, on the same volume as the database, and already past the 8 MiB a download reads — so more than half of it could not be reached from the console at all. A new `log-rotate` service runs logrotate on a timer with `copytruncate`, which is required rather than preferred: neither writer reopens its log, so a rotation that renamed the file would leave both appending to an inode with no name and the console showing a log frozen at the moment of the rotation. `su deadair deadair` is what lets it work on an unraid share made with the usual 777, and the service takes any existing log to 99:100 first because `su` then refuses a file that user does not own. The segments stay uncompressed with logrotate's `.1` naming because the app reads them back as one history. `LOG_ROTATE_INTERVAL_S` (300, `0` disables), `STREAM_LOG_MAX_SIZE` (`8M`) and `STREAM_LOG_KEEP` (3).
- The audio chain and track shim logs are read back across their rotated segments rather than only out of the active file. Nothing rotated them before, so the reader knew about one file; the image rotates them now, and a reader that still knew about one would show an operator LESS after rotation than before, and almost nothing in the minutes after a rotation — which is exactly when somebody is looking. `readSegmentedTail` walks `name.log`, `name.log.1`, `name.log.2` … newest first until the byte budget runs out, so the console's view is the newest 512 KiB (a tail) or 8 MiB (a download) of retained history wherever it happens to live, which is what the unbounded file used to give it. `measureSegments` sums the set for the size beside the source, because an operator told "8 MB" next to 32 MB of disk is being told the wrong thing about their own storage. The segments must stay uncompressed for this to hold, and the rotation config says so from the other side.

## [0.12.3] — 2026-09-16

- The mount carries artwork as well as a title. Every ICY update now fills the `StreamUrl` field beside `StreamTitle`: a record's cover, made absolute against the station's public URL, or the station's own logo for a break, the bed and off air, so a player that reads the field never shows the previous record's cover under the wrong caption. The public URL is derived from the console address the station was deployed with (`SPA_BASE_URL`) when the setting is empty, which also gives Icecast a real advertised hostname on a station that never filled it in. `stream/streamurl.check.py` measures whether a given player draws the field, against a throwaway mount rather than the station's; an NAD M10 V2 on BluOS 4.16.22 does, per record, with no reconnect.

## [0.12.2] — 2026-09-16

- Callers stop being offered as hosts, and a broadcast refuses one. `GET /personas` answers with the whole roster, hosts and callers together, because the personas page draws both — so narrowing it is each surface's own job, and three of them had never done it: the on-air "Presented by" menu, "Hosted by" on a slot or a briefing box, and a production's presenter. Picking a caller there was not cosmetic. `DirectorConsoleService.recast` checked only that the persona existed, so the caller presented the show and `SegmentRepository.recast` rewrote every break in the tail in the character of somebody whose whole premise is that they are phoning in. `recast` now refuses a caller with the sentence `PersonasService.setDefaultHost` already used, and every console surface that offers a host narrows through one `presents` predicate rather than four copies of `kind !== 'caller'`. `putOnAir` still takes a persona id on trust, deliberately and for its own reason, so the endpoint half of that path is unchanged.
- "Hosted by" says the station's own host with an apostrophe. Its description carried `’` as six literal characters, and a JSX string attribute is HTML-like: it processes HTML entities but no backslash escapes, so every surface that draws this field — the slot editor, the briefing box and the sustaining panel — read "Empty means the station’s own host."
- The deadpan wisecracking host's checkable words are re-measured over 694 of her own scripts, after three auditions of the same playlist. `that was a choice` becomes `was a choice`, which catches the "That indeed was a choice" form that was being refused without being loose enough to insert as a noun; `somebody was paid to`, which fired on none of the 694, and `marvellous`, which fired on four, give their places to `one might` and `perhaps`. Her `avoid` list gains the critic's vocabulary the first pass missed — `merely`, `exercise`, `substance`, `spectacle` — and a persona's `avoid` cap rises from 12 to 16 so a sheet can forbid a whole register rather than a handful of phrases, which is what `slacker` and this character both need it for. Her diction now caps the number of her own phrases per break as well as the number of asides, since one audition break carried three.

## [0.12.1] — 2026-09-16

- The deadpan wisecracking host seed stops reviewing records. An audition of twenty breaks came back as record reviews with one of her phrases bolted to the end ("the production, shepherded by Mike Clink at Rumbo Recorders, offers a veneer of technical polish"), which passed her own character check every time because the phrase was present. Three changes: her opening quirk now states the move rather than the attitude (take one decision somebody made, literally, and say what it promised); a new quirk forbids reviewing the record at all; the critic's vocabulary is in `avoid`, which is the only half of a sheet that refuses a script rather than asking; and she carries `brevity: short` beside her `unleashed`, so she keeps the room to say anything and is told to say it in one line.

## [0.12.0] — 2026-09-16

- The persona flag that says who the station's own host is has been renamed from `active` to `defaultHost`, everywhere: the `personas.default_host` column (migration 0031, applied at boot), the `Persona` contract and all four SDKs, and `PUT /personas/{id}/active`, which is now `PUT /personas/{id}/default-host`. Nothing about who presents changes; the old name said "on air", which it never meant during a broadcast that named its own host, and the console badged the wrong character for exactly that reason. The Personas page button now reads **Make station host** rather than "Put on air", and the desk's persona pickers mark whoever is actually presenting. The operator desk on macOS follows the same rename, and its Voice page lamp now marks the character presenting rather than the station's own host.
- The Personas page now says who is **On air now** rather than marking the station's own host and calling that the same thing. They differ whenever the broadcast on air names its own host: the character presenting the show writes every break, while the station's own host is the one who takes over when a broadcast names nobody. That card is now badged **Station's own** instead. `Persona` gains a readonly `presenting`, derived per request from the running order through the same precedence a break uses, so it can never drift from who is actually speaking; the desk's "Presented by" badge reads it instead of working the fallback out for itself. The stored flag is unchanged and still `active`.
- Spotify playlists you follow but do not own now work. An editorial playlist, a Daily Mix, a playlist a friend made: all of them were listed with **Spotify won't share this playlist's tracks** and can now be viewed, aired, picked for a schedule block and used for a persona audition, because the station's own track fetcher reads them on the login it already holds for fetching audio. It needs that fetcher authorized (Plugins → Spotify → the playback authorization card); without one, those playlists read exactly as they did before.

  Two things follow from it. The hourly library sync now reads those playlists too, so the records in them join your library from the next run: hide a playlist from its card on the Playlists page to keep it out. And Spotify marks almost nothing on this path as clean or explicit, so a station set to **clean only** will play very little from a followed playlist, which is the honest outcome rather than a station vouching for records nobody vouched for.

  For plugin authors, `PluginTrackFetcher` gains `playlistTracks(request)` for the playlist your own API lists and then refuses.

## [0.11.1] — 2026-09-16

- The deadpan wisecracking host seed keeps the listener's taste as a target, beside the one it gained last release. She is rude about the decision to be sitting there listening to this AND about what somebody decided to call it, with the record itself as her evidence rather than her subject. The fence is two cuts of one kind: their taste is fair game and they are not, and a name somebody chose is fair game and the person who has it is not. A station that already has her keeps its own sheet: seeds are only written to an empty station, and "Restore built-ins" adds missing ones without overwriting.

## [0.11.0] — 2026-09-16

- Any playlist can now be hidden from its card on the Playlists page: open the **⋯** menu on the card and choose **Hide**. A hidden playlist moves into **Show N hidden** at the bottom of the page, is no longer offered in the schedule, sustaining and programme pickers or in persona auditions, and the library sync stops reading it, so records that only it held leave the library the way they would if the playlist were deleted. Choose **Show again** on its card to undo it; nothing is deleted. A schedule block or setting that already plays from a playlist you then hide keeps playing from it. The pickers also stop offering playlists their source refuses to share, since those could only fail at air time. Hiding needs an admin. New table `hidden_playlists` (migration 0030); `CatalogPlaylist` gains an optional `hidden`; new `PUT` and `DELETE /playlists/{pluginId}/{playlistId}/hidden`.
- The playlists Spotify makes for you (Discover Weekly, the Daily Mixes, Release Radar and its editorial lists) no longer fill the Playlists page with cards Spotify refuses to share. They now sit behind **Show N made by Spotify** under your own playlists, and the count at the top counts only the ones a person made. Nothing is removed: open the button and they are all there. For plugin authors, `ProviderPlaylist` gains an optional `madeByProvider`, and `CatalogPlaylist` carries it through.
- The running order on the Desk can now skip straight to a record further down it. Each record still to come carries a **Skip to** button beside Play next: pressing it passes over everything in front of that record, including anything the player had already been handed and the breaks between, cuts what is on air, and plays the record next. The records passed over show as skipped, and a break that was being written for one of them is written off. Only a record can be skipped to, not a break, since a break's words are about the records around it. With nothing on air, the order moves and the station starts from that record when it next airs. The new route is `POST /director/air/items/{itemId}/skip-to`, `skipToARunningOrderItem` in the SDK.
- The deadpan wisecracking host seed now makes fun of what a record is called rather than the record itself: the title, the band name, the album title, and the fact that somebody approved a sleeve. She likes the music and plays it straight, and she no longer goes after the listener's taste. A person's own name is off limits (she goes for the title instead), and because the writer is never shown the cover art, she may wonder who signed it off but never describes it. A station that already has her keeps the old sheet: seeds are only written to an empty station, and "Restore built-ins" adds missing ones without overwriting.

## [0.10.0] — 2026-09-15

- A playlist can now be aired with similar records mixed in, the way Spotify's smart shuffle does it. Every few records of the playlist, the station adds a record by an artist who sounds like the one just played, found through a similarity plugin such as Last.fm; the playlist itself still plays in full and in its own order around them. Choose **Air with similar records mixed in** from the arrow beside Air this playlist, or turn on **Mix similar records into a playlist** under Settings, Rotation to have every playlist do it, with the spacing beside it (four of the playlist's records between mixed-in ones by default). It is off by default, a setlist or a feature never has anything mixed in, and every mixed-in record passes the same rules and dislikes as anything else the station picks. A mixed-in record never lands beside a break, so nothing the presenter has already said about the next record is made wrong. The activity feed says how many were found, and says so when none could be. `PutOnAirInput` and `PlayoutPlaylistInput` gain an optional `mixInSimilar`.

  On the Desk, a record the station mixed in carries a **mixed in** badge, so you can tell it from the ones the playlist named. `StationOrderItem` gains an optional `mixedIn`.
- A similarity plugin can now name records that sound like one record, not only artists who sound like one artist. `SimilarityProvider` gains an optional `similarTracks(ref, limit)`, taking the enrichment capability's `TrackRef` and answering `ArtistTrack`s, each with its own lead artist. The Last.fm plugin implements it with `track.getSimilar`, asking by MusicBrainz recording id when the catalog has one. When a playlist mixes similar records in, the station now asks about the record each one follows first, and falls back to that record's artist when nothing usable comes back or no plugin can answer. A plugin without the method behaves exactly as before.
- A schedule block that plays a playlist can now ask for similar records to be mixed in among it. The block editor shows **Mix in similar records** whenever the block plays from a playlist; ticked, every changeover to that block mixes neighbours in the same way Air with similar records mixed in does, and left unticked the station's own **Mix similar records into a playlist** setting decides. `ScheduleSlot` gains an optional `mixInSimilar`, stored in a new nullable `schedule_slots.mix_in_similar` column (migration 0029).

## [0.9.0] — 2026-09-15

- `parseFeed` reads what a podcast feed carries. An entry now reports its audio attachment as `enclosure` (from RSS `<enclosure>` or an Atom `<link rel="enclosure">`, preferring an audio one, http(s) only), how long it runs as `durationMs` from `itunes:duration`, and its artwork, explicit marking, season and episode number. A feed reports its own description, author, artwork, language, categories and explicit marking. Every field is optional, and `url` is still only ever the page, so a news reader sees exactly what it saw before.
- A new `podcast` capability lets a plugin say what programmes the station subscribes to and what each has published: `listShows`, `listEpisodes` (newest first, each episode carrying the address of its audio, how long it runs by the publisher's account, and its summary), and an optional `searchShows` directory. The plugin never fetches the audio; the station fetches it itself, ahead of the slot it airs in. It is deliberately not a music provider, because an episode is not a record, and the README's new "Carrying podcasts" section says why.
- The station can fetch a podcast episode's audio into its own store, where it becomes a segment ready to air, with `POST /podcasts/episodes/{id}/fetch`. The download follows the analytics redirects podcast audio sits behind, refuses any address that resolves to this machine or its network, decides what the file is from its first bytes rather than from what the publisher says, and streams to disk under a 256 MB ceiling. On air an episode is named on the mount by its title and its show, reported to listeners as a programme rather than as the station talking, levelled from the loudness a mastered podcast has rather than the station's quieter speech engine, and kept out of play history and scrobbling. Episodes are never drawn at random from the segment shelf.
- A bundled Podcasts plugin reads the podcast feeds an operator subscribes the station to: one row per show with its feed address, each show described from its own feed, and its episodes listed newest first with the address of their audio and how long they run. It can also look a show up by name in Apple's public podcast directory, which is on by default, can be switched off, and can be pointed at a country's store. It never fetches an episode's audio itself, so the only addresses it asks to reach are the feeds and the directory. Nothing on the station uses it yet.
- The Library has a Podcasts tab. It lists the episodes the station knows about, newest first, with whether each is fetched, ready to air or aired, why a fetch failed, and a button to fetch one now or try again. It can read every feed again on request, and it can look a show up in Apple's podcast directory and subscribe to it, which adds the show to the Podcasts plugin's own list of feeds. `GET /podcasts/search` is the directory search behind it. Durations of an hour or more now read as hours everywhere in the console, including the desk's counters while a programme airs.
- The station keeps a record of the podcast episodes it knows about. Every half hour it reads the newest episodes of every show its podcast plugins carry and remembers each one, with what the feed said about it and, later, whether the station fetched its audio and whether it aired. `GET /podcasts/shows` lists the shows, `GET /podcasts/episodes` lists the episodes newest first, and `POST /podcasts/refresh` asks for a refresh now. The typed SDKs gain the matching `podcasts` client.
- The presenter hands over to a programme and comes out of it. When a podcast episode is scheduled and the station's breaks are on, a talk break is planted in front of it, and a break written beside a programme is told what it is: the show, the episode, how long it runs and what the publisher says it is about, described as a programme rather than as a record. A break that promises the programme is dropped if the programme leaves the running order. Lengths of an hour or more are given to the writer in hours and minutes.
- A podcast can go on the format clock. Add a show as a topic of the new `syndicated` kind, then put a `syndicated` band on the schedule about it: three hours before the slot the station fetches the show's newest episode, and at the slot it airs it, if it has not aired it already. A band declines rather than airing an older episode or a different show, and a programme is still carried when the station's own talking is switched off. An episode's stated length now counts on the station's clock, so a bulletin at the top of the next hour lands after the programme rather than an hour early, and a bulletin at the boundary a programme ends on is kept rather than dropped as a second break. Plugin settings can offer the shows the station carries with the new `station.podcastShows` option source.
- `parseFeed` no longer drops an entry whose title is written twice. A podcast entry usually carries both `<title>` and `<itunes:title>`, which arrive together once namespace prefixes are removed, and every such entry used to be discarded as untitled. The first readable one is now used, for every field read this way.

## [0.8.3] — 2026-09-15

- A programme booked on the format clock is commissioned once. The time a clock band next falls due used to carry the milliseconds of the moment it was asked, so every pass of the station's scheduler saw the same slot as a new one and could commission the same phone-in or podcast again, as often as every pass for the three hours before it aired.
- The eighties persona seed is now a valley girl, Tiffani, in place of the bright video-age jock. She talks in uptalk, loves whatever the station plays because it is on the radio, and cannot understand the music nobody plays. A station that already has the old jock keeps him: seeds are only written to an empty station, and "Restore built-ins" adds missing ones without overwriting.
- A title, artist or album the model wrote in markdown italics or bold (`*Electric Eye*`) now keeps its words and loses only the asterisks. Every `*...*` run used to be deleted as a stage direction, which aired breaks with a hole where the record's name had been and refused others for naming neither record they were shown. A run that reads as a stage direction (`*laughs*`, `*sighs*`) is still dropped.
- The valley girl seed is revised after her first audition. She uses "like" as a discourse marker (the filler, "I was like", and "like, four of them"), her uptalk is a statement going up rather than a question tacked onto the end, and her disgust slang is no longer spent as praise. She now stays loyal to a record on air that sounds like the music she cannot stand, and she no longer jokes about a death.

## [0.8.2] — 2026-09-15

- A pronunciation entry for a name that starts with punctuation (`?uestlove`, `.38 Special`) now matches. Taking a soundboard hit out of a script no longer closes every space in front of punctuation elsewhere in it, which had glued such names to the word before them, in the stored script as well as on the way to the engine.
- What a pronunciation entry says now reaches the speech engine exactly as it was written. A respelling with stressed syllables in capitals (`UN-guhr`) is no longer read as an initialism, and Kokoro's inline phoneme markup (`[Jordache](/ʒɔrdæʃ/)`) keeps its brackets and slashes.

## [0.8.1] — 2026-09-15

- The eighties persona seed is now a valley girl, Tiffani, in place of the bright video-age jock. She talks in uptalk, loves whatever the station plays because it is on the radio, and cannot understand the music nobody plays. A station that already has the old jock keeps him: seeds are only written to an empty station, and "Restore built-ins" adds missing ones without overwriting.

## [0.8.0] — 2026-09-15

- API keys, for a script or an integration that should reach the station without your password. Settings → Security has a new card to create one, read-only or read-and-manage, with an expiry if you want one; the key is shown once, and can be rotated or revoked from the same card. A key acts as your account and never does more than it can, so a listener's key only reads. It cannot sign in, change how you sign in, or make other keys. Send it as `Authorization: Bearer da_…`.

## [0.7.1] — 2026-09-14

- A break that uses a time of day in a comparison ("the riffs hit like an unmarked car at midnight", "smooth as a midnight train") is no longer sent to the floor for naming the wrong time. Saying it is midnight when it is not is still refused.

## [0.7.0] — 2026-09-14

- The typed client for the station's API is published to npm as `@deadair/sdk`, beside the plugin SDK, carrying the station's version, so the SDK that shares a station's version number is the client for that station. It is the client the console is built on, with Luxon's types now among its dependencies so a TypeScript project gets typed dates without installing them itself. The repository has a small example client in `examples/sdk/now-playing`, which CI builds against the SDK as it would be published.

## [0.6.0] — 2026-09-14

- The station now restarts its audio chain when it gets stuck. The audio chain can stop playing what it is handed while still looking alive, which leaves listeners on the fallback bed until somebody restarts the container. Now, if it holds a record for a minute without playing it, or does not answer at all for a minute, the station asks for it to be restarted, and it is back within about twenty seconds with the running order where it was. It asks at most once every five minutes and gives up after three restarts that did not help, and every restart, and giving up, is in the activity feed. A stuck audio chain is also now killed after ten seconds if it will not stop on its own, including when a stream setting changes. The new "Restart the audio chain when it gets stuck" setting under Playout is on by default; turn it off to leave a stuck chain alone and look at it.

## [0.5.1] — 2026-09-13

- Mail works with a server that has a self-signed certificate. Settings → Mail has a new switch, "Check the server's certificate": turn it off and the station stops failing with "unable to verify the first certificate" against a mail server with its own certificate, or one from your own certificate authority. It stays on by default, and should for any server reached across the internet, because with it off the station cannot tell your server from something pretending to be it.

## [0.5.0] — 2026-09-13

- `GET /nowplaying` now says what programme is on and who presents it, and whether the station is playing a record or talking. The new `show` field carries the broadcast's name and the host's on-air name: the persona's own on-air name, or the station's presenter name from Settings when the persona has none, and nothing when neither is set. The persona's console label is never shown. `track.kind` is `record` for music and `break` while the station speaks on its own between records, such as an ident, a bulletin or a talk break; during a break `artist` is empty and `title` is the break's label. A presenter talking over the start of a record still counts as the record. Both fields are additions, so existing players keep working, and a station on an older version reads as always playing a record with no show named. The route still answers without touching the database, so polling it costs the station nothing more than before.
- The check-up's list of mounts ends with Open in the desktop app, which hands this station's address to the desktop app.

## [0.4.2] — 2026-09-13

- A break whose audio could not be made because the speech engine was not ready is now asked for again, instead of being passed over at its slot. When the voice server is still loading its model, or cannot load it because another model is holding the GPU, the station keeps the break's words and waits. Nothing ever came back for those breaks: only a welcome was tried a second time, so every other break turned away at the start of a listening session was lost. The station now asks for their audio again each time a record changes while the break is still coming up, and the activity feed says so, as it already did for a break whose render failed outright.

## [0.4.1] — 2026-09-12

- The console's Copy buttons work when it is opened over plain HTTP at a network address, such as `http://192.168.1.10:8080` on a home server. Before, they copied nothing there and said nothing either, because the browser only offers the clipboard function they used on HTTPS or on localhost. They now fall back to the browser's older way of copying, and if that is refused as well the button reads "Copy failed" and shows the text already selected, ready to copy with the keyboard. This covers the restart command on the silence diagnosis and the stale-config alert, the plugin OAuth callback URL, the authenticator key during enrolment, and the build revision and stream addresses on the check-up.

## [0.4.0] — 2026-09-12

- Smart shuffle: records the station has aired lately are now less likely to come round again soon, so the rotation works through more of your library before it repeats itself. It is a lean rather than a rule. A record that has just aired keeps a quarter of its usual chance of being drawn and warms back up evenly over a fortnight, anything outside the repeat window can still play, and a small library still plays everything it holds. It is on by default, and Settings > Rotation has a Smart shuffle switch and the number of days a record stays cold. The similarity mix leans the same way, taking a fresher record from each similar artist rather than always their best known, and a model choosing records now sees on each search result how many days ago it aired, so it can prefer one it has not played lately. Turning it off restores the previous behaviour exactly. The Shuffle button on the desk is smart too: it keeps one artist off its own heels and moves anything aired lately toward the back of what it shuffles.
- The console works when it is opened over plain HTTP at a network address, such as `http://192.168.1.10:8080` on a home server. Before, every request it made failed in the browser before reaching the station, because the browser only offers one of the functions it used on HTTPS or on localhost, and the console reported that as "Can't reach the station". Enrolling an authenticator app or an email address from a console reached that way works too; it failed for the same reason.
- Signing in with Google now comes back to the station instead of the console's not-found page. The station told Google to return the browser to an address the console answers rather than the API, so the sign-in finished at Google and went nowhere. The address is now `<public address>/api/auth/login/oidc/callback`, and it is the one to register as the authorized redirect URI in the Google Cloud console: an OAuth client still registered with the old address is refused by Google until it is changed.

## [0.3.0] — 2026-09-12

- A talk break can now be read hushed or frantic. The model writing it chooses, and only when the speech engine can perform it: on Chatterbox that means the original or multilingual model, since the Turbo model performs laughs and sighs instead and ignores these dials. Each Chatterbox voice can also carry its own exaggeration and CFG weight, which sets how theatrical that character is at rest, and Test connection says whether the loaded model uses them. The segments page shows a break's reading beside its voice, and speech plugins get a documented way to translate the same two words into whatever their engine has.
- A plugin can now be imported from Settings → Plugins, as the tarball `npm pack` writes, with no shell on the box. It arrives switched off, as one copied in by hand does. Importing a newer version of an installed plugin replaces the old one and takes effect at once, with its settings kept; importing the same version again says the station needs a restart to run it. An installed plugin can also be removed from its page, which deletes its folder and keeps its settings.

## [0.2.4] — 2026-09-12

- Shuffling the running order while nobody is listening no longer makes the station jump to the record it had lined up before the shuffle when a listener arrives, skipping everything the shuffle put in front of it. The shuffled order now plays from its new first record, and the same holds for moving or adding an item at the head.

## [0.2.3] — 2026-09-11

- An audition now keeps what the model wrote for a break the station refused, beside the reason, so a decline such as "read a sample line back" can be checked against the words.
- The presenter no longer reads a reissue's "2014 remaster" or "2004 remix" out as part of a title, and a break that names such a record by its plain title is no longer refused for naming neither record.
- A break that says the sky is doing something it is not ("Night falls" in the afternoon, "Sunrise" at eleven) now goes to the floor like one that says "tonight" at the wrong time. Night and sunrise in the host's own story, in similes and in record titles are still allowed.

## [0.2.2] — 2026-09-11

- The presenter no longer reads a reissue's "2004 Remix" out as part of the title, and no longer doubles a full stop after a name that already ends in one, such as R.E.M.

## [0.2.1] — 2026-09-11

- The plugin SDK on npm is now published by the release itself, with a provenance attestation that ties each version to the commit and the workflow run that built it. 0.2.0 was published by hand and has none. Nothing in the SDK's API changes.

## [0.2.0] — 2026-09-11

- A station can now run plugins it did not ship with. Copy a plugin into `plugins/` on the data volume and press Rescan: the station lends it its own SDK, where before every such plugin failed to load. The console marks a plugin you installed, and one that failed to load names the folder it was read from. The plugin SDK is published to npm as `@deadair/plugin-sdk`, and deadair.radio has a new section on writing, testing and installing a plugin, walking through a complete example.
- Navidrome's plugin page no longer shows the playback authorization card. That card authorizes the station's own track fetcher, which only Spotify uses. Navidrome was being offered a Spotify login it has no use for and, once enabled, a warning that every record would be dropped.

## [0.1.0] — 2026-09-09

The first release. Everything below has been running on one station for some time; what is new is
that there is now a number to name it by.

### The station

- **A running order, owned by one thing.** A forward lineup several hours deep, every item carrying
  its own state, with the director as its only writer — the console, the schedule and the model all
  post commands to it rather than writing it themselves.
- **A presenter that cannot be silenced by a model.** Breaks are written by a local or hosted model
  when one is configured, by the operator's own phrasings when none is, and by the station's own
  five underneath both. The floor cannot fail.
- **Facts, or nothing.** A claim the presenter states on air is a stored row carrying the sentence
  of source prose that supports it. A claim with no source is not expressible in the schema.
- **Personas that accumulate.** A character sheet, a voice, a notebook of what it has said and
  anecdotes it can tell, plus auditions and rehearsals that never reach air. Phone-ins are produced
  as a cast of personas trading turns, each its own model call, joined into one file before it airs.
- **Measurement before air.** A Python sidecar decodes each record and answers with its cue points
  and its loudness, so silence is trimmed and boundaries are sized from what the material does.
- **An answer to "why is it quiet".** Eleven ordered gates over one snapshot produce a single causal
  verdict, written to the station's own event log.
- **A format clock and a weekly schedule**, a catalog with the station's opinion of every record at
  three levels, and an activity feed of what actually happened.

### Around it

- **One container** carrying the station, its console, the audio chain, the stream server and the
  sidecar, in three variants: `slim`, `latest` and `full`.
- **Plugins** for music providers (Spotify, Navidrome), enrichment (MusicBrainz, Last.fm,
  Wikipedia), news (RSS), web search (SearXNG, Brave, Tavily), weather (Open-Meteo, the US National
  Weather Service, OpenWeatherMap), speech (Kokoro, Chatterbox), models, and the measurement
  adapter.
- **Listener apps** for Android and macOS, released separately and on their own schedules.

### Known limits

- **Images are `linux/amd64` only.** There is no arm64 build yet.
- **There is no MFA recovery code.** A lost authenticator is recovered against the database; the
  procedure is in the README.
- **`latest` follows `main`.** Pin `0.1` to track releases only.

[Unreleased]: https://github.com/robert-dean/deadair/compare/v0.119.0...HEAD
[0.119.0]: https://github.com/robert-dean/deadair/compare/v0.118.0...v0.119.0
[0.118.0]: https://github.com/robert-dean/deadair/compare/v0.117.3...v0.118.0
[0.117.3]: https://github.com/robert-dean/deadair/compare/v0.117.2...v0.117.3
[0.117.2]: https://github.com/robert-dean/deadair/compare/v0.117.1...v0.117.2
[0.117.1]: https://github.com/robert-dean/deadair/compare/v0.117.0...v0.117.1
[0.117.0]: https://github.com/robert-dean/deadair/compare/v0.116.0...v0.117.0
[0.116.0]: https://github.com/robert-dean/deadair/compare/v0.115.2...v0.116.0
[0.115.2]: https://github.com/robert-dean/deadair/compare/v0.115.1...v0.115.2
[0.115.1]: https://github.com/robert-dean/deadair/compare/v0.115.0...v0.115.1
[0.115.0]: https://github.com/robert-dean/deadair/compare/v0.114.1...v0.115.0
[0.114.1]: https://github.com/robert-dean/deadair/compare/v0.114.0...v0.114.1
[0.114.0]: https://github.com/robert-dean/deadair/compare/v0.113.0...v0.114.0
[0.113.0]: https://github.com/robert-dean/deadair/compare/v0.112.0...v0.113.0
[0.112.0]: https://github.com/robert-dean/deadair/compare/v0.111.0...v0.112.0
[0.111.0]: https://github.com/robert-dean/deadair/compare/v0.110.1...v0.111.0
[0.110.1]: https://github.com/robert-dean/deadair/compare/v0.110.0...v0.110.1
[0.110.0]: https://github.com/robert-dean/deadair/compare/v0.109.3...v0.110.0
[0.109.3]: https://github.com/robert-dean/deadair/compare/v0.109.2...v0.109.3
[0.109.2]: https://github.com/robert-dean/deadair/compare/v0.109.1...v0.109.2
[0.109.1]: https://github.com/robert-dean/deadair/compare/v0.109.0...v0.109.1
[0.109.0]: https://github.com/robert-dean/deadair/compare/v0.108.1...v0.109.0
[0.108.1]: https://github.com/robert-dean/deadair/compare/v0.108.0...v0.108.1
[0.108.0]: https://github.com/robert-dean/deadair/compare/v0.107.0...v0.108.0
[0.107.0]: https://github.com/robert-dean/deadair/compare/v0.106.3...v0.107.0
[0.106.3]: https://github.com/robert-dean/deadair/compare/v0.106.2...v0.106.3
[0.106.2]: https://github.com/robert-dean/deadair/compare/v0.106.1...v0.106.2
[0.106.1]: https://github.com/robert-dean/deadair/compare/v0.106.0...v0.106.1
[0.106.0]: https://github.com/robert-dean/deadair/compare/v0.105.4...v0.106.0
[0.105.4]: https://github.com/robert-dean/deadair/compare/v0.105.3...v0.105.4
[0.105.3]: https://github.com/robert-dean/deadair/compare/v0.105.2...v0.105.3
[0.105.2]: https://github.com/robert-dean/deadair/compare/v0.105.1...v0.105.2
[0.105.1]: https://github.com/robert-dean/deadair/compare/v0.105.0...v0.105.1
[0.105.0]: https://github.com/robert-dean/deadair/compare/v0.104.3...v0.105.0
[0.104.3]: https://github.com/robert-dean/deadair/compare/v0.104.2...v0.104.3
[0.104.2]: https://github.com/robert-dean/deadair/compare/v0.104.1...v0.104.2
[0.104.1]: https://github.com/robert-dean/deadair/compare/v0.104.0...v0.104.1
[0.104.0]: https://github.com/robert-dean/deadair/compare/v0.103.0...v0.104.0
[0.103.0]: https://github.com/robert-dean/deadair/compare/v0.102.0...v0.103.0
[0.102.0]: https://github.com/robert-dean/deadair/compare/v0.101.2...v0.102.0
[0.101.2]: https://github.com/robert-dean/deadair/compare/v0.101.1...v0.101.2
[0.101.1]: https://github.com/robert-dean/deadair/compare/v0.101.0...v0.101.1
[0.101.0]: https://github.com/robert-dean/deadair/compare/v0.100.0...v0.101.0
[0.100.0]: https://github.com/robert-dean/deadair/compare/v0.99.0...v0.100.0
[0.99.0]: https://github.com/robert-dean/deadair/compare/v0.98.1...v0.99.0
[0.98.1]: https://github.com/robert-dean/deadair/compare/v0.98.0...v0.98.1
[0.98.0]: https://github.com/robert-dean/deadair/compare/v0.97.5...v0.98.0
[0.97.5]: https://github.com/robert-dean/deadair/compare/v0.97.4...v0.97.5
[0.97.4]: https://github.com/robert-dean/deadair/compare/v0.97.3...v0.97.4
[0.97.3]: https://github.com/robert-dean/deadair/compare/v0.97.2...v0.97.3
[0.97.2]: https://github.com/robert-dean/deadair/compare/v0.97.1...v0.97.2
[0.97.1]: https://github.com/robert-dean/deadair/compare/v0.97.0...v0.97.1
[0.97.0]: https://github.com/robert-dean/deadair/compare/v0.96.5...v0.97.0
[0.96.5]: https://github.com/robert-dean/deadair/compare/v0.96.4...v0.96.5
[0.96.4]: https://github.com/robert-dean/deadair/compare/v0.96.3...v0.96.4
[0.96.3]: https://github.com/robert-dean/deadair/compare/v0.96.2...v0.96.3
[0.96.2]: https://github.com/robert-dean/deadair/compare/v0.96.1...v0.96.2
[0.96.1]: https://github.com/robert-dean/deadair/compare/v0.96.0...v0.96.1
[0.96.0]: https://github.com/robert-dean/deadair/compare/v0.95.3...v0.96.0
[0.95.3]: https://github.com/robert-dean/deadair/compare/v0.95.2...v0.95.3
[0.95.2]: https://github.com/robert-dean/deadair/compare/v0.95.1...v0.95.2
[0.95.1]: https://github.com/robert-dean/deadair/compare/v0.95.0...v0.95.1
[0.95.0]: https://github.com/robert-dean/deadair/compare/v0.94.0...v0.95.0
[0.94.0]: https://github.com/robert-dean/deadair/compare/v0.93.0...v0.94.0
[0.93.0]: https://github.com/robert-dean/deadair/compare/v0.92.2...v0.93.0
[0.92.2]: https://github.com/robert-dean/deadair/compare/v0.92.1...v0.92.2
[0.92.1]: https://github.com/robert-dean/deadair/compare/v0.92.0...v0.92.1
[0.92.0]: https://github.com/robert-dean/deadair/compare/v0.91.0...v0.92.0
[0.91.0]: https://github.com/robert-dean/deadair/compare/v0.90.5...v0.91.0
[0.90.5]: https://github.com/robert-dean/deadair/compare/v0.90.4...v0.90.5
[0.90.4]: https://github.com/robert-dean/deadair/compare/v0.90.3...v0.90.4
[0.90.3]: https://github.com/robert-dean/deadair/compare/v0.90.2...v0.90.3
[0.90.2]: https://github.com/robert-dean/deadair/compare/v0.90.1...v0.90.2
[0.90.1]: https://github.com/robert-dean/deadair/compare/v0.90.0...v0.90.1
[0.90.0]: https://github.com/robert-dean/deadair/compare/v0.89.6...v0.90.0
[0.89.6]: https://github.com/robert-dean/deadair/compare/v0.89.5...v0.89.6
[0.89.5]: https://github.com/robert-dean/deadair/compare/v0.89.4...v0.89.5
[0.89.4]: https://github.com/robert-dean/deadair/compare/v0.89.3...v0.89.4
[0.89.3]: https://github.com/robert-dean/deadair/compare/v0.89.2...v0.89.3
[0.89.2]: https://github.com/robert-dean/deadair/compare/v0.89.1...v0.89.2
[0.89.1]: https://github.com/robert-dean/deadair/compare/v0.89.0...v0.89.1
[0.89.0]: https://github.com/robert-dean/deadair/compare/v0.88.2...v0.89.0
[0.88.2]: https://github.com/robert-dean/deadair/compare/v0.88.1...v0.88.2
[0.88.1]: https://github.com/robert-dean/deadair/compare/v0.88.0...v0.88.1
[0.88.0]: https://github.com/robert-dean/deadair/compare/v0.87.8...v0.88.0
[0.87.8]: https://github.com/robert-dean/deadair/compare/v0.87.7...v0.87.8
[0.87.7]: https://github.com/robert-dean/deadair/compare/v0.87.6...v0.87.7
[0.87.6]: https://github.com/robert-dean/deadair/compare/v0.87.5...v0.87.6
[0.87.5]: https://github.com/robert-dean/deadair/compare/v0.87.4...v0.87.5
[0.87.4]: https://github.com/robert-dean/deadair/compare/v0.87.3...v0.87.4
[0.87.3]: https://github.com/robert-dean/deadair/compare/v0.87.2...v0.87.3
[0.87.2]: https://github.com/robert-dean/deadair/compare/v0.87.1...v0.87.2
[0.87.1]: https://github.com/robert-dean/deadair/compare/v0.87.0...v0.87.1
[0.87.0]: https://github.com/robert-dean/deadair/compare/v0.86.4...v0.87.0
[0.86.4]: https://github.com/robert-dean/deadair/compare/v0.86.3...v0.86.4
[0.86.3]: https://github.com/robert-dean/deadair/compare/v0.86.2...v0.86.3
[0.86.2]: https://github.com/robert-dean/deadair/compare/v0.86.1...v0.86.2
[0.86.1]: https://github.com/robert-dean/deadair/compare/v0.86.0...v0.86.1
[0.86.0]: https://github.com/robert-dean/deadair/compare/v0.85.3...v0.86.0
[0.85.3]: https://github.com/robert-dean/deadair/compare/v0.85.2...v0.85.3
[0.85.2]: https://github.com/robert-dean/deadair/compare/v0.85.1...v0.85.2
[0.85.1]: https://github.com/robert-dean/deadair/compare/v0.85.0...v0.85.1
[0.85.0]: https://github.com/robert-dean/deadair/compare/v0.84.1...v0.85.0
[0.84.1]: https://github.com/robert-dean/deadair/compare/v0.84.0...v0.84.1
[0.84.0]: https://github.com/robert-dean/deadair/compare/v0.83.1...v0.84.0
[0.83.1]: https://github.com/robert-dean/deadair/compare/v0.83.0...v0.83.1
[0.83.0]: https://github.com/robert-dean/deadair/compare/v0.82.0...v0.83.0
[0.82.0]: https://github.com/robert-dean/deadair/compare/v0.81.0...v0.82.0
[0.81.0]: https://github.com/robert-dean/deadair/compare/v0.80.0...v0.81.0
[0.80.0]: https://github.com/robert-dean/deadair/compare/v0.79.0...v0.80.0
[0.79.0]: https://github.com/robert-dean/deadair/compare/v0.78.1...v0.79.0
[0.78.1]: https://github.com/robert-dean/deadair/compare/v0.78.0...v0.78.1
[0.78.0]: https://github.com/robert-dean/deadair/compare/v0.77.9...v0.78.0
[0.77.9]: https://github.com/robert-dean/deadair/compare/v0.77.8...v0.77.9
[0.77.8]: https://github.com/robert-dean/deadair/compare/v0.77.7...v0.77.8
[0.77.7]: https://github.com/robert-dean/deadair/compare/v0.77.6...v0.77.7
[0.77.6]: https://github.com/robert-dean/deadair/compare/v0.77.5...v0.77.6
[0.77.5]: https://github.com/robert-dean/deadair/compare/v0.77.4...v0.77.5
[0.77.4]: https://github.com/robert-dean/deadair/compare/v0.77.3...v0.77.4
[0.77.3]: https://github.com/robert-dean/deadair/compare/v0.77.2...v0.77.3
[0.77.2]: https://github.com/robert-dean/deadair/compare/v0.77.1...v0.77.2
[0.77.1]: https://github.com/robert-dean/deadair/compare/v0.77.0...v0.77.1
[0.77.0]: https://github.com/robert-dean/deadair/compare/v0.76.0...v0.77.0
[0.76.0]: https://github.com/robert-dean/deadair/compare/v0.75.0...v0.76.0
[0.75.0]: https://github.com/robert-dean/deadair/compare/v0.74.4...v0.75.0
[0.74.4]: https://github.com/robert-dean/deadair/compare/v0.74.3...v0.74.4
[0.74.3]: https://github.com/robert-dean/deadair/compare/v0.74.2...v0.74.3
[0.74.2]: https://github.com/robert-dean/deadair/compare/v0.74.1...v0.74.2
[0.74.1]: https://github.com/robert-dean/deadair/compare/v0.74.0...v0.74.1
[0.74.0]: https://github.com/robert-dean/deadair/compare/v0.73.0...v0.74.0
[0.73.0]: https://github.com/robert-dean/deadair/compare/v0.72.1...v0.73.0
[0.72.1]: https://github.com/robert-dean/deadair/compare/v0.72.0...v0.72.1
[0.72.0]: https://github.com/robert-dean/deadair/compare/v0.71.0...v0.72.0
[0.71.0]: https://github.com/robert-dean/deadair/compare/v0.70.2...v0.71.0
[0.70.2]: https://github.com/robert-dean/deadair/compare/v0.70.1...v0.70.2
[0.70.1]: https://github.com/robert-dean/deadair/compare/v0.70.0...v0.70.1
[0.70.0]: https://github.com/robert-dean/deadair/compare/v0.69.1...v0.70.0
[0.69.1]: https://github.com/robert-dean/deadair/compare/v0.69.0...v0.69.1
[0.69.0]: https://github.com/robert-dean/deadair/compare/v0.68.1...v0.69.0
[0.68.1]: https://github.com/robert-dean/deadair/compare/v0.68.0...v0.68.1
[0.68.0]: https://github.com/robert-dean/deadair/compare/v0.67.1...v0.68.0
[0.67.1]: https://github.com/robert-dean/deadair/compare/v0.67.0...v0.67.1
[0.67.0]: https://github.com/robert-dean/deadair/compare/v0.66.0...v0.67.0
[0.66.0]: https://github.com/robert-dean/deadair/compare/v0.65.0...v0.66.0
[0.65.0]: https://github.com/robert-dean/deadair/compare/v0.64.0...v0.65.0
[0.64.0]: https://github.com/robert-dean/deadair/compare/v0.63.0...v0.64.0
[0.63.0]: https://github.com/robert-dean/deadair/compare/v0.62.1...v0.63.0
[0.62.1]: https://github.com/robert-dean/deadair/compare/v0.62.0...v0.62.1
[0.62.0]: https://github.com/robert-dean/deadair/compare/v0.61.0...v0.62.0
[0.61.0]: https://github.com/robert-dean/deadair/compare/v0.60.0...v0.61.0
[0.60.0]: https://github.com/robert-dean/deadair/compare/v0.59.0...v0.60.0
[0.59.0]: https://github.com/robert-dean/deadair/compare/v0.58.1...v0.59.0
[0.58.1]: https://github.com/robert-dean/deadair/compare/v0.58.0...v0.58.1
[0.58.0]: https://github.com/robert-dean/deadair/compare/v0.57.0...v0.58.0
[0.57.0]: https://github.com/robert-dean/deadair/compare/v0.56.0...v0.57.0
[0.56.0]: https://github.com/robert-dean/deadair/compare/v0.55.0...v0.56.0
[0.55.0]: https://github.com/robert-dean/deadair/compare/v0.54.0...v0.55.0
[0.54.0]: https://github.com/robert-dean/deadair/compare/v0.53.0...v0.54.0
[0.53.0]: https://github.com/robert-dean/deadair/compare/v0.52.2...v0.53.0
[0.52.2]: https://github.com/robert-dean/deadair/compare/v0.52.1...v0.52.2
[0.52.1]: https://github.com/robert-dean/deadair/compare/v0.52.0...v0.52.1
[0.52.0]: https://github.com/robert-dean/deadair/compare/v0.51.0...v0.52.0
[0.51.0]: https://github.com/robert-dean/deadair/compare/v0.50.2...v0.51.0
[0.50.2]: https://github.com/robert-dean/deadair/compare/v0.50.1...v0.50.2
[0.50.1]: https://github.com/robert-dean/deadair/compare/v0.50.0...v0.50.1
[0.50.0]: https://github.com/robert-dean/deadair/compare/v0.49.0...v0.50.0
[0.49.0]: https://github.com/robert-dean/deadair/compare/v0.48.0...v0.49.0
[0.48.0]: https://github.com/robert-dean/deadair/compare/v0.47.4...v0.48.0
[0.47.4]: https://github.com/robert-dean/deadair/compare/v0.47.3...v0.47.4
[0.47.3]: https://github.com/robert-dean/deadair/compare/v0.47.2...v0.47.3
[0.47.2]: https://github.com/robert-dean/deadair/compare/v0.47.1...v0.47.2
[0.47.1]: https://github.com/robert-dean/deadair/compare/v0.47.0...v0.47.1
[0.47.0]: https://github.com/robert-dean/deadair/compare/v0.46.1...v0.47.0
[0.46.1]: https://github.com/robert-dean/deadair/compare/v0.46.0...v0.46.1
[0.46.0]: https://github.com/robert-dean/deadair/compare/v0.45.0...v0.46.0
[0.45.0]: https://github.com/robert-dean/deadair/compare/v0.44.7...v0.45.0
[0.44.7]: https://github.com/robert-dean/deadair/compare/v0.44.6...v0.44.7
[0.44.6]: https://github.com/robert-dean/deadair/compare/v0.44.5...v0.44.6
[0.44.5]: https://github.com/robert-dean/deadair/compare/v0.44.4...v0.44.5
[0.44.4]: https://github.com/robert-dean/deadair/compare/v0.44.3...v0.44.4
[0.44.3]: https://github.com/robert-dean/deadair/compare/v0.44.2...v0.44.3
[0.44.2]: https://github.com/robert-dean/deadair/compare/v0.44.1...v0.44.2
[0.44.1]: https://github.com/robert-dean/deadair/compare/v0.44.0...v0.44.1
[0.44.0]: https://github.com/robert-dean/deadair/compare/v0.43.0...v0.44.0
[0.43.0]: https://github.com/robert-dean/deadair/compare/v0.42.0...v0.43.0
[0.42.0]: https://github.com/robert-dean/deadair/compare/v0.41.0...v0.42.0
[0.41.0]: https://github.com/robert-dean/deadair/compare/v0.40.0...v0.41.0
[0.40.0]: https://github.com/robert-dean/deadair/compare/v0.39.1...v0.40.0
[0.39.1]: https://github.com/robert-dean/deadair/compare/v0.39.0...v0.39.1
[0.39.0]: https://github.com/robert-dean/deadair/compare/v0.38.2...v0.39.0
[0.38.2]: https://github.com/robert-dean/deadair/compare/v0.38.1...v0.38.2
[0.38.1]: https://github.com/robert-dean/deadair/compare/v0.38.0...v0.38.1
[0.38.0]: https://github.com/robert-dean/deadair/compare/v0.37.7...v0.38.0
[0.37.7]: https://github.com/robert-dean/deadair/compare/v0.37.6...v0.37.7
[0.37.6]: https://github.com/robert-dean/deadair/compare/v0.37.5...v0.37.6
[0.37.5]: https://github.com/robert-dean/deadair/compare/v0.37.4...v0.37.5
[0.37.4]: https://github.com/robert-dean/deadair/compare/v0.37.3...v0.37.4
[0.37.3]: https://github.com/robert-dean/deadair/compare/v0.37.2...v0.37.3
[0.37.2]: https://github.com/robert-dean/deadair/compare/v0.37.1...v0.37.2
[0.37.1]: https://github.com/robert-dean/deadair/compare/v0.37.0...v0.37.1
[0.37.0]: https://github.com/robert-dean/deadair/compare/v0.36.1...v0.37.0
[0.36.1]: https://github.com/robert-dean/deadair/compare/v0.36.0...v0.36.1
[0.36.0]: https://github.com/robert-dean/deadair/compare/v0.35.4...v0.36.0
[0.35.4]: https://github.com/robert-dean/deadair/compare/v0.35.3...v0.35.4
[0.35.3]: https://github.com/robert-dean/deadair/compare/v0.35.2...v0.35.3
[0.35.2]: https://github.com/robert-dean/deadair/compare/v0.35.1...v0.35.2
[0.35.1]: https://github.com/robert-dean/deadair/compare/v0.35.0...v0.35.1
[0.35.0]: https://github.com/robert-dean/deadair/compare/v0.34.2...v0.35.0
[0.34.2]: https://github.com/robert-dean/deadair/compare/v0.34.1...v0.34.2
[0.34.1]: https://github.com/robert-dean/deadair/compare/v0.34.0...v0.34.1
[0.34.0]: https://github.com/robert-dean/deadair/compare/v0.33.1...v0.34.0
[0.33.1]: https://github.com/robert-dean/deadair/compare/v0.33.0...v0.33.1
[0.33.0]: https://github.com/robert-dean/deadair/compare/v0.32.1...v0.33.0
[0.32.1]: https://github.com/robert-dean/deadair/compare/v0.32.0...v0.32.1
[0.32.0]: https://github.com/robert-dean/deadair/compare/v0.31.3...v0.32.0
[0.31.3]: https://github.com/robert-dean/deadair/compare/v0.31.2...v0.31.3
[0.31.2]: https://github.com/robert-dean/deadair/compare/v0.31.1...v0.31.2
[0.31.1]: https://github.com/robert-dean/deadair/compare/v0.31.0...v0.31.1
[0.31.0]: https://github.com/robert-dean/deadair/compare/v0.30.1...v0.31.0
[0.30.1]: https://github.com/robert-dean/deadair/compare/v0.30.0...v0.30.1
[0.30.0]: https://github.com/robert-dean/deadair/compare/v0.29.1...v0.30.0
[0.29.1]: https://github.com/robert-dean/deadair/compare/v0.29.0...v0.29.1
[0.29.0]: https://github.com/robert-dean/deadair/compare/v0.28.0...v0.29.0
[0.28.0]: https://github.com/robert-dean/deadair/compare/v0.27.3...v0.28.0
[0.27.3]: https://github.com/robert-dean/deadair/compare/v0.27.2...v0.27.3
[0.27.2]: https://github.com/robert-dean/deadair/compare/v0.27.1...v0.27.2
[0.27.1]: https://github.com/robert-dean/deadair/compare/v0.27.0...v0.27.1
[0.27.0]: https://github.com/robert-dean/deadair/compare/v0.26.3...v0.27.0
[0.26.3]: https://github.com/robert-dean/deadair/compare/v0.26.2...v0.26.3
[0.26.2]: https://github.com/robert-dean/deadair/compare/v0.26.1...v0.26.2
[0.26.1]: https://github.com/robert-dean/deadair/compare/v0.26.0...v0.26.1
[0.26.0]: https://github.com/robert-dean/deadair/compare/v0.25.2...v0.26.0
[0.25.2]: https://github.com/robert-dean/deadair/compare/v0.25.1...v0.25.2
[0.25.1]: https://github.com/robert-dean/deadair/compare/v0.25.0...v0.25.1
[0.25.0]: https://github.com/robert-dean/deadair/compare/v0.24.0...v0.25.0
[0.24.0]: https://github.com/robert-dean/deadair/compare/v0.23.0...v0.24.0
[0.23.0]: https://github.com/robert-dean/deadair/compare/v0.22.0...v0.23.0
[0.22.0]: https://github.com/robert-dean/deadair/compare/v0.21.0...v0.22.0
[0.21.0]: https://github.com/robert-dean/deadair/compare/v0.20.0...v0.21.0
[0.20.0]: https://github.com/robert-dean/deadair/compare/v0.19.3...v0.20.0
[0.19.3]: https://github.com/robert-dean/deadair/compare/v0.19.2...v0.19.3
[0.19.2]: https://github.com/robert-dean/deadair/compare/v0.19.1...v0.19.2
[0.19.1]: https://github.com/robert-dean/deadair/compare/v0.19.0...v0.19.1
[0.19.0]: https://github.com/robert-dean/deadair/compare/v0.18.0...v0.19.0
[0.18.0]: https://github.com/robert-dean/deadair/compare/v0.17.1...v0.18.0
[0.17.1]: https://github.com/robert-dean/deadair/compare/v0.17.0...v0.17.1
[0.17.0]: https://github.com/robert-dean/deadair/compare/v0.16.0...v0.17.0
[0.16.0]: https://github.com/robert-dean/deadair/compare/v0.15.0...v0.16.0
[0.15.0]: https://github.com/robert-dean/deadair/compare/v0.14.0...v0.15.0
[0.14.0]: https://github.com/robert-dean/deadair/compare/v0.13.3...v0.14.0
[0.13.3]: https://github.com/robert-dean/deadair/compare/v0.13.2...v0.13.3
[0.13.2]: https://github.com/robert-dean/deadair/compare/v0.13.1...v0.13.2
[0.13.1]: https://github.com/robert-dean/deadair/compare/v0.13.0...v0.13.1
[0.13.0]: https://github.com/robert-dean/deadair/compare/v0.12.3...v0.13.0
[0.12.3]: https://github.com/robert-dean/deadair/compare/v0.12.2...v0.12.3
[0.12.2]: https://github.com/robert-dean/deadair/compare/v0.12.1...v0.12.2
[0.12.1]: https://github.com/robert-dean/deadair/compare/v0.12.0...v0.12.1
[0.12.0]: https://github.com/robert-dean/deadair/compare/v0.11.1...v0.12.0
[0.11.1]: https://github.com/robert-dean/deadair/compare/v0.11.0...v0.11.1
[0.11.0]: https://github.com/robert-dean/deadair/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/robert-dean/deadair/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/robert-dean/deadair/compare/v0.8.3...v0.9.0
[0.8.3]: https://github.com/robert-dean/deadair/compare/v0.8.2...v0.8.3
[0.8.2]: https://github.com/robert-dean/deadair/compare/v0.8.1...v0.8.2
[0.8.1]: https://github.com/robert-dean/deadair/compare/v0.8.0...v0.8.1
[0.8.0]: https://github.com/robert-dean/deadair/compare/v0.7.1...v0.8.0
[0.7.1]: https://github.com/robert-dean/deadair/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/robert-dean/deadair/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/robert-dean/deadair/compare/v0.5.1...v0.6.0
[0.5.1]: https://github.com/robert-dean/deadair/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/robert-dean/deadair/compare/v0.4.2...v0.5.0
[0.4.2]: https://github.com/robert-dean/deadair/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/robert-dean/deadair/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/robert-dean/deadair/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/robert-dean/deadair/compare/v0.2.4...v0.3.0
[0.2.4]: https://github.com/robert-dean/deadair/compare/v0.2.3...v0.2.4
[0.2.3]: https://github.com/robert-dean/deadair/compare/v0.2.2...v0.2.3
[0.2.2]: https://github.com/robert-dean/deadair/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/robert-dean/deadair/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/robert-dean/deadair/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/robert-dean/deadair/releases/tag/v0.1.0
