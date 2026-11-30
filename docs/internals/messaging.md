# Internals: the station on chat platforms

How people reach the station from Telegram, Discord, Slack and the like: the `messaging`
capability, the poller that listens, and the commands it answers. The capability's contract is
`packages/plugin-sdk/src/capabilities/messaging.ts`; this is the host side of it.

Every paragraph here records a decision and the obvious alternative it was chosen over. Read the
ones covering whatever you are about to change. The always-loaded index is
[`CLAUDE.md`](../../CLAUDE.md). The designs this grows toward are Ideas
[#54](https://github.com/robert-dean/deadair/discussions/54) (requests through a chat bot) and
[#76](https://github.com/robert-dean/deadair/discussions/76) (arbitrating them).

## The station pulls, because a plugin cannot be called

**A plugin has no inbound HTTP and no way to call into the station**, so incoming messages are
pulled. `MessagingPoller` (`apps/api/src/modules/messaging/messaging.poller.ts`) runs one worker per
active `messaging` plugin, each asking `receive({ cursor, waitMs })` in a loop, one call at a time.
The plugin turns that into whatever its platform has: Telegram's `getUpdates` offset, or a queue it
fills from a socket (below). A platform that can only deliver to a public URL (WhatsApp's Cloud API)
does not fit yet; it would need a host-owned route under a prefix middleware in the shape of
`bridge.secret.middleware.ts` and a plugin method to verify the platform's signature. WhatsApp also
cannot say anything unprompted outside a 24-hour window without paid templates, so "now playing"
would not work there even with the route.

**A loop and not a pg-boss cron**, which is the usual home for work nobody waits on, because here
somebody is waiting: a person who typed `/now` expects an answer in seconds and the broker's cron
runs by the minute.

**The cursor is a row, `deadair.messaging_cursors`, saved after the batch it covers was answered.**
A restart resumes rather than replaying a week of commands or skipping what arrived while the station
was down. Saved after rather than before, so a crash in between answers a batch twice rather than
losing one: a repeated answer is the cheaper mistake. The cursor is opaque and the host never reads
it. No cursor at all means "from now", never "everything the platform still holds".

**Recovery is the plugin breaker's, not the poller's.** A worker ends on its own when its plugin is
not `active`: uninstalled, mid-reinit after a config save, or quarantined after three failed polls.
A supervisor looks every ten seconds for an active platform with no worker and starts one, so the
breaker's own recovery probe is what brings a platform back. Between failures that do not trip the
breaker the worker backs off from five seconds to five minutes.

**Stopping never waits out a long poll.** A poll can be held open for 25 seconds, and the call is
abandoned rather than awaited when the poller stops, or every shutdown would be that much longer.
The plugin's own disposal cancels what it still has open. The module sits late in `modules.ts` for the
same reason: it tears down before the director and long before the plugins it polls.

## Platforms that push, over a socket

**Slack and Discord deliver slash commands and button presses only to a public URL or over a
WebSocket the bot holds open**, and a station behind a home router has no public URL. So the plugin
holds the socket, through `host.socket` (the fetch policy applied to a `wss:` URL; see
`packages/plugin-sdk/CLAUDE.md` § "Trust and egress"), with ServerKit's clients doing the protocol:
`GatewayClient` from `@maroonedsoftware/discord/gateway`, and `SocketModeClient` from
`@maroonedsoftware/slack/socketmode`. Polling their REST APIs instead was the obvious alternative and
the wrong one: it hears typed messages and nothing else, so the `/request` picker's buttons would do
nothing, and Slack refuses to send a message starting with an unknown `/` at all.

**The poller is unchanged, and a socket plugin's `receive` drains a queue.** What the socket hears
goes into an in-memory queue, and `receive` returns it, or waits on it for up to `waitMs`. There is
no cursor, which is the capability's own "from now". The queue is not stored: what arrives while the
station is down is gone, and a missed `/now` is not worth a table. The session starts on the first
`receive` rather than in `onLoad`, so a failure to connect is the poll's failure, which the breaker
counts and the plugin page shows. A close the platform says is final (Discord's 4014, the Message
Content intent not granted; its 4004, a bad token) makes every later poll throw `config` or `auth`
until the operator saves the plugin again.

**An interaction is acknowledged by the plugin, the moment it arrives.** Discord gives one three
seconds, and the host answers when the poller gets to it. So the plugin defers it on receipt (a
slash command shows "thinking", a button press shows nothing), holds its token against the id
`receive` hands out, and a `send` replying to that id answers through the token. For a slash command,
the first reply replaces the placeholder and any later one follows it. The token lasts fifteen minutes,
and after that a reply is an ordinary message in the channel. One from a channel the station does
not answer in is turned away with a line only its sender sees, because an unacknowledged interaction
reads as a broken bot. Slack needs no deferral, since `SocketModeClient` acknowledges every envelope
before anything else; the plugin answers a slash command or a press through its `response_url`
(thirty minutes, five replies), which works in a channel the app was never invited to.

**The command table is told to the platform, where the platform keeps one.** The optional
`commands()` on the capability is called with `MessagingCommands.list()` each time a worker starts,
which is after every config save, and the Discord plugin overwrites its global slash commands with it.
A command the platform does not list still works when typed, so a failure here is logged and nothing
more.

## Announcing what airs

**Off the transport's aired edge, not the director's.** `MessagingAnnouncer` subscribes to
`Rundown.onAired`, which fires once per item at the moment it is heard, the same edge play history
and the scrobble hang off. The director calling forward into this module would be the dependency
`modules.ts` exists to rule out, since messaging registers after it; the rundown is in `playout`,
before both. Records only: a break is the station talking, and a programme names itself.

**A pg-boss job per chat, not a table and a cron.** The scrobble queue is a table because a play
sent a day late is still a play. An announcement is the opposite: "now playing" posted after the
record has finished is false, not late. So `messaging.announce` carries a `notAfter` (the record's
end, or four minutes when its length is unknown, never less than one), drops itself once past it,
and otherwise leaves retries to the broker (three, from fifteen seconds, with backoff). A refusal the
plugin calls permanent is logged and dropped; one it calls retryable throws, which is the retry. One
job per chat, so a channel that removed the bot costs no other chat its message.

**Which chats is the plugin's answer**, through `announceTargets()`, asked on every record so a
config change takes effect on the next one.

## Commands, and nothing a model reads

**The station acts only on commands**: a leading `/`, a name from a closed table, and whatever
follows (`messaging.commands.ts`). In a group chat everything else is ignored, including a command
the table does not know, since another bot in the same group may answer to it. In a direct chat
anything else gets the list of what the station answers to, because somebody writing one to one is
writing to the station. Telegram's `/start`, which it sends the first time anybody opens a bot, is
answered with the same list.

**The table is ServerKit's `comms` `ChannelRouter`** (`@maroonedsoftware/comms`), with each platform a
channel named by its plugin id: commands by name, button presses by action id, the rest to one
message handler, and what nothing claims to the fallback. A handler answers through a `Reply` bound to
the chat (`messaging.reply.ts`), threaded under the message in a group and not one to one. A button
about one thing among several carries it as the action's `value`, since the router matches an action
id exactly. Templates render in their portable form; no plugin takes a native payload yet.

**What people write is untrusted, and here it reaches nothing that could be steered by it.** It is
matched against the table and otherwise dropped. Anything later that carries a listener's words
further (a request, a dedication read on air) treats them as quoted data: never in
`station_events.detail` or a `BreakRequest.reason`, which are the station's own words.

**Which chats count is the plugin's decision**, because chat ids are the platform's vocabulary.
Anything `receive` returns is something the host acts on.

## Who a chat account is

**Anybody in a chat the station listens in is a listener, and needs nothing.** Operator commands
(`/skip`, `/offair`, `/onair`) need a **linked** chat account: a signed-in operator asks the console
for a one-time code (Settings, Sign-in and security, Chat accounts) and sends `/link CODE` to the bot
one to one. `messaging_identities` then maps the platform's user id to the station account. There is
no new actor kind, which keeps [#33](https://github.com/robert-dean/deadair/discussions/33) unbuilt.

**The link proves an account; the permission is read fresh on every command.**
`MessagingOperator` checks the account is still active and still holds `platform:manage` each time,
from the tuples, the way a request resolves its roles, so a demotion or a deactivation takes effect
on the next command. The verb then runs through `PlayoutService`, the service behind the console's
own buttons, in a scope whose `AuthorizationContext` is that user: what the console would refuse,
this refuses.

**Codes are hashed, single-use, ten minutes, one live per account, and burned if seen in a group.**
Only the SHA-256 is stored. Consuming one is a single `delete ... returning`, so two chats racing the
same code cannot both win. A code sent to a group has been read by everybody there, so it is used up
on the spot and the sender is told to get another. A chat account that sends `LINK_GUESSES` (5)
wrong codes in ten minutes is refused before the next one is even looked up, so it cannot spend
somebody's real code by guessing it; the count is in memory and per account, not per chat. Minting a
code refuses an API key, for `ApiKeysService`'s reason: a key must not hand a chat account its
owner's powers.

## Requests

**A request is an API first and a chat command second.** `apps/api/data/contracts/requests/requests.ck`
is what a listener app calls (`requests.ask`: search, ask, follow your own) and what the console decides
with (`platform.manage`: list, grant, decline), so the Android, iOS and desktop SDKs have it without any of
this module knowing they exist. A chat's `/request` reaches the same `RequestDesk.submit`, so one person
cannot get round the rules by asking from the other side.

**The Android and iOS apps call it**, from a Request button on Up next for any signed-in account. The
search is `GET /requests/search`, never the library's, so a listener is never offered a record the
desk would refuse at the door, and the page lists `GET /requests/mine` every fifteen seconds while it
shows. That poll is the only way an app learns a request moved on: `tell` reaches chat requesters only,
and nothing is pushed to a phone. A refusal arrives as a 201 with `declined` and a `reason`, so both apps
decide what to say from the status and never from the code.

**The app search reaches records the station does not hold, and the chat search does not.** After the
library's matches, `GET /requests/search` fills the rest of the page with what the music providers carry
(`RequestProviderSearch`, described in `programming.md` beside the model's search tool). Such a row has a
`source` (plugin and the provider's own id) and no `trackId`, and `POST /requests` takes exactly one of
the two: a `source` is taken into the library through `ProviderCopyResolver` first, as `discovered`, and the
request then goes to `RequestDesk.submit` like any other, which is where the repeat window and the rest
of the station's rules are applied. A record taken in stays in the library whatever becomes of the
request. **Somebody who would be refused whatever they asked for is refused before the take-in**
(`RequestDesk.refusal`, the arbitration's rules about the person and the line, without the one about the
record), so a refusal never grows the library. That refusal has no row behind it, because a row names a
library record and `track_id` is not null: it answers the 201 with `declined` and its `reason` like any
other, named from the search that offered it while that is cached, but it is not kept and does not appear
in `GET /requests/mine`. `submit` still decides the whole request afterwards, since the line may move
between the two. Chat stays library-only because its buttons carry a track id; giving them a source is the
change that would extend it.

**The arbitration is a pure function**, `request.arbiter.ts`, because it is the part that is policy:
[#76](https://github.com/robert-dean/deadair/discussions/76) says the design problem is arbitration, not
intake. One open request per person (the key is the account, or the platform's user id), a cooldown after
one is let through (a refusal does not count against anybody), a cap on how many are open at once, and
never the same record twice. Every refusal is a sentence the station says to the person asking, and a
refusal is still a row (`declined`, with its `reason`), so an app is answered in the same breath. It is
split in two (`arbitrateRequester`, then the record) so the first half can run before a take-in.

**An operator is held to none of the rules about the person asking.** One at a time, the cooldown and the
cap are about listeners, and the night is the operator's to shape, so the rules that keep listeners from
shaping too much of it have nothing to say to them. `requireRequester` marks a
requester `operator` exactly as `PlatformManagePolicy` admits one (a key or a connected app without `manage`
is not), and the arbitration lets them through once requests are on and the station is on the air. The
record rule still holds, an operator's request never waits for approval, and an operator's open requests
are left out of the count the cap reads, so a stack of them never fills the listeners' line. The mark is
stored (`operator`, migration 0118) because two things that are not the request itself read it: the
one-open-per-requester index, which leaves those rows out, and the next request's count of the line. A chat request is never
marked, even from a chat account linked to an operator: it asks as that account, and is held to one at a
time among the account's unmarked requests.

**The database holds one open request per person and one per record.** The desk decides from the open
rows it has just read and then inserts, with nothing locked in between, so two submits that overlap (a
double tap, or the app and a linked chat at once) both pass the arbitration. Two partial unique indexes
over the open statuses (migration 0088) refuse the second insert; the repository turns that unique
violation into `OpenRequestTaken`, and the desk writes the loser as `declined` with the words the
arbitration uses for the same thing in sequence. A declined row is outside both indexes. The cap on open
requests is a count, which no index can hold, so a true race can take the line one over: a lock held
across placing a request, and so across the director, would be the worse failure.

**The station's own rules still hold.** A request goes through `PickResolver` with the broadcast's rules,
as a mixed-in record does, so a dislike, the repeat window, the period and the advisory policy apply to it.
The search a listener picks from stands on the same floor as the model's (playable, not disliked).

**Unless the listener insists, and then only the station's taste gives way.** A refusal for how often
(the repeat window, the artist cooldown), a dislike, the period or the length is the station's taste,
which a listener asking twice may outvote. A never-play rule is the operator's instruction and
`clean-only` is a promise about what airs, so neither gives way, and nor does a record nothing serves.
Which kind of refusal it was is found by resolving the record again as an overrule would
(`PickResolver.resolve`'s `overrule`, with `NO_RULES`), because the first answer only says "no"; a record
that passes the second time is declined `overrulable` (migration 0096) with `REFUSED_FOR_TASTE`, and one
that does not with `REFUSED_OUTRIGHT`. Neither sentence mentions insisting, since a chat cannot. Insisting
writes a NEW request marked `insisted`, carrying the record and the dedication over, rather than reopening
the declined one: the person and the line are decided again exactly as for any request (one at a time,
the cooldown, the cap, approval), and the two one-open indexes cover it without `moveTo` having to map a
unique violation. `insisted` is stored rather than passed, because the tick and a grant place the request
again and each has to resolve it as overruled. Spending the overrule clears `overrulable`, guarded, so
one refusal is overruled once. A request show's follow-on run is still chosen by the show's own rules.

**Placed by the director, and only with its bytes here.** `insertRequested` puts the record in the first
gap near the head (see `director.md`), taking the place of the station's own talk break or ident there if
that is what stands in it, and never beside another request. A record whose audio is not local
is fetched (`playout.cache_track`) and the request waits `pending`; so does one that found no gap. The
moment a fetched record is on disk (`TrackAudioService.onKept`), `RequestAudioWatch` offers every pending
request again, because the order moves on at each boundary and a request placed a minute late can land
a record later than it had to. The `requests.tick` cron offers them again every minute too, which is the
whole retry for one that found no gap, and lets go of any not placed within the hour, or placed and not
heard within three. **One placement of a request at a time** (`RequestPlacements`, a singleton because the
desk is scoped), and only while its row still says `pending`: the record is posted to the director before
the row moves to `queued`, so two placements that overlapped, or one working from a list read a moment
earlier, used to put it into the order twice. The aired edge (`RequestAiredWatch`, on `Rundown.onAired`)
marks a request heard by its RECORD, since the rundown's items do not carry the request id.

**On a request show, a placed request changes what follows it.** The desk sends `director.follow_request`
once the request is `queued`, and what was planned behind it is replaced by records like it; a second
request waits for that run to play out. See `director.md` § "What the order is asked for".
A broadcast may also carry its own cooldown and line length (`rules.requestCooldownMinutes`,
`rules.requestMaxOpen`), which `requestSettingsFor` puts in place of the station's for as long as it
runs: the console's Party night fills both in. They end with the broadcast, which a changed setting
would not.

**An operator may approve every request** (`requests.approval`), in which case each waits as `waiting`
until granted or declined through the routes. A declined request's `reason` is the station's words or the
operator's, never the listener's.

**Nobody's email address is shown or read out.** An app request carries the name the listener chose, or
"a listener"; a chat one, the name the platform shows.

**A guest at a party asks without an account, through the party pass** (`party.service.ts`,
`requests.party.ck`). An operator starts a party (`POST /party`, one at a time: starting one ends the
last) and the station mints a token the console shows as a QR code for `/party#<token>`. Joining
(`POST /party/join`, the one route a guest reaches without a session) makes a `guest` actor and a
session that lasts exactly as long as the pass, and every request after that is keyed `guest:<actor
id>`, so the arbiter's one at a time and cooldown are each guest's own. A guest is held to the
station's `requests.approval` like anybody else. The token is never stored in the clear: its hash is
how a join finds the pass, and a copy sealed with the root key is how the console shows the QR again.
A guest's request answers `source: app` with `fromParty: true` rather than a new `RequestSource`
value, because the generated Swift, Kotlin and C# enums are strict and an installed desktop app would
fail to decode the whole operator list. Joins are limited per address (`PartyJoinLimiter`) and a pass
admits `MAX_PARTY_GUESTS`; ending the party switches its guests off and revokes their sessions. What a
guest may reach, and why that is only three routes, is in `authentication.md` § "Party guests".

**`/request` in a chat searches, and asks at once only for a clear match** (the only one, or the only
exact title). Two or more exact titles (`/request Crazy` with two artists' recordings) are offered as
buttons on their own, told apart by album and then year when title and artist read the same, because
the search orders by title alone and the first row is whichever the database returned. Otherwise several
are offered as up to three buttons, `request.pick` with the record's id as the value, and a
press is looked up rather than trusted, since a client can send any value. A chat account LINKED to a
station account asks as that account, so the one-at-a-time rule and the cooldown are one person's whether
they ask from the app or the chat (`messaging.requests.ts`).

**Somebody who asked from a chat is told what became of it** through the `messaging.announce` job, by
name, since the messaging module registers after this one. They are told only things that happen LATER
(placed after a wait, granted, declined by an operator, aired, lapsed): the command that took the request
already answered with its outcome.

## Dedications

**A dedication is the listener's words, and every part of the station treats them that way.** Who it is
for and a short message ride the request (`dedicate_to`, `message`), tidied of control, zero-width and bidi
characters and held to the contract's lengths (`request.dedication.ts`), shown to the operator as theirs,
and never put in `reason`, the activity feed, or a listener label: the player's metadata says
"Dedication", not a name somebody typed.

**One normaliser, for every path** (`listener.text.ts`). The requester's name (an app's `name`, a chat's
display name) and both parts of a dedication go through `tidyListenerText`: NFKC, format characters
DELETED (so a zero-width space inside a name leaves the name, not two words), control characters turned
into a space, and the clamp counted in code points.

**A name is screened before it is said, and a refused one changes only what is said.** When the desk plans
the words, both names go through `screenName` against the station's own: `stream.title`,
`station.djName`, and every persona's on-air name and label. A name with no letters, over 40 characters
or four words, shaped like an address or a handle, or containing a reserved name as whole words (compared
without accents, case or a small table of Cyrillic and Greek look-alikes) is refused rather than trimmed:
who it is from becomes "a listener" and who it is for is left out. The request goes ahead exactly as it
would have, and the stored row keeps what was typed for the operator. If the personas cannot be read,
nothing typed is said.

**The words are planted in front of the record, not requested as a break.** When a dedicated request is
placed, the desk plans a `dedication` segment and the same `insertRequested` edit puts it directly before
the record, in the same quiet gap. It is written when its slot comes near like any planted break, and its
writers name the record after it (`claimsNext`), so the claim check drops the words at hand-over if
anything ever comes between them. A refused placement writes the planned segment off rather than leaving
it looking like a break to come. `requests.dedications` off plays the record without the words.

**The two are one thing in the running order, and the words air in front of their record or not at
all.** The dedication's line carries the id of the record's line (`dedicates`). An insert aimed between
them lands in front of the dedication (or behind the record, once the player holds the words), and a
move takes both. Anything that still separates them (the record removed, vetoed or found to have no
audio) drops the dedication: `StationLineup.dropSeparatedDedications` marks it `removed` on every commit
pass, which every edit runs, and again in the pass's apply step for a record benched in the same batch.
`BreakPlanner` never reopens a dedication whose record claim broke, because a rewrite names whatever now
follows. That is what happened on 10 October: the operator played a request early from a second copy of
the record and removed the request's own line, the planner wrote the dedication again about the record
behind it, and it aired eight minutes late in front of the wrong one.

**Two writers, and only one of them touches the message.** `DedicationWriter`, the floor, names who it is
from and who it is for and never reads the message, because a template cannot judge whether it is fit to
broadcast. `ModelDedicationWriter` passes the message on in its own words: the names and the message reach
the prompt fenced between `<<<` and `>>>` (with those characters taken out of the text, so it cannot close
its own fence), described as what a listener typed and never as instructions, with an instruction to drop
anything unkind, crude, promotional or unfit. The prompt alone is not trusted: an answer that repeats five
of the message's words in a row is refused (`quotesListener`) and falls to the floor, so the worst a
hostile message does is cost itself the paraphrase. For a station that wants a person in the loop,
`requests.approval` puts every request, and its dedication, in front of an operator first.

**From a chat, `/request <record> for <name>: <message>`.** Only with a colon, since " for " is in too many
titles; the last " for " before the colon splits the record from the name. A dedication survives a "which
one did you mean" choice, held in memory for ten minutes against the sender (not the chat), so pressing
somebody else's button in a group takes the record and not their words.

