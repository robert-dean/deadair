# Internals: the running order

One running order per station, owned by the director, and everything that decides what is on it: the
broadcast's identity, the brief and the period it carries, what comes out of it, and the rule that a
record is not committed until its audio is on this machine. The two arguments the rest of the tree
cites by name live here rather than anywhere else: [who owns the running
order](#who-owns-the-running-order) and [bytes before air](#nothing-airs-until-its-bytes-are-here).
Read both before changing either.

Every paragraph here records a measured failure and the fix that was chosen over the obvious one.
Read the ones covering whatever you are about to change. The always-loaded index is
[`CLAUDE.md`](../../CLAUDE.md).

## Who owns the running order

**One running order per station, owned by the director, and it is not a library.**
`deadair.station_lineup` holds it as one jsonb document of items, each carrying its own state
(`planned → handed → airing → played`, with `skipped` off the side). There is no cursor and no
revision: the position IS the states, so the plan and what actually aired cannot disagree. (A slot
that resumes its playlist keeps a place in that PLAYLIST, `schedule_playlist_positions`, which is
prepared material for its next opening and never a position in the running order; see below.) It is
built from a playlist when the station goes on air and CONSUMED — prepared material is a playlist,
and the rule that keeps the two honest is that if it is airing it is a lineup and if it is prepared
it is a playlist. Memory is the authority and the row is the record: an acknowledged edit is written
through before its caller is answered, everything the transport does rides a throttle, and a
graceful shutdown flushes. **A record going on air is one of those, and it has to be asked for
separately** (`DirectorService.remember`): the commit pass writes only when it prepares something,
so a boundary whose next record was still downloading left the row calling the record on air
`handed`, and a restart's `reclaimAll` then aired it again. On the live station that was every
repeat inside the one-day window for four days (2026-09-25 to 09-29), each the first record after a
restart. `station_air` says only whether the station is driving. Every writer
posts a command to `DirectorService`; nothing else may write it.

**A broadcast starts from one of three sources, and only the third chooses its copies.** A provider's
playlist and a chart are read at the moment of going on air, as `sourceTracks` says. The station's own
charts (`station:top-40`, `station:favourites`; `programming.md`) are charts here like any plugin's: a
countdown of what the station aired is a chart slot, and nothing on this side knows the difference. A playlist the station
OWNS (`PutOnAirInput.stationPlaylistId`, `POST /playout/station-playlist`) names library records rather
than copies, so `stationPlaylistTracks` picks each record's copy with `bindingsFor` under the advisory
policy (the choice `addTrackToOrder` makes for one record), leaves placeholders out, and then refuses on the
same three grounds a provider's playlist does. It is recorded as an `import` whose `sourcePlaylistId`
stands with no `sourcePluginId`, which keeps the similar-records mix-in working and needs no new `source`
value. A schedule slot can name any of the three
(`schedule_slots.source_station_playlist_id`, migration 0052), and for a long pool of records the station's
own playlist is the one to name: a provider's playlist is read in full at the moment the block starts, one
plugin call per fifty records each on its own deadline, and a read that fails is a block that does not
start on its playlist.

**It was four bugs before it was one rule.** A `lineups` table tried to be a reusable named list AND
the broadcast in progress, and every mechanism that reconciled the two was a defect wearing a
feature's name: the CURSOR, an integer position that could disagree with what had actually aired; the
REVISION, a second version of the order minted so a request could edit one; COMPACTION, a repair pass
over the drift the first two produced; and `Rundown`'s own `queue`/`served`/`airing`, a second copy of
the order made per play. All four were the same bug — a second writer of what airs — so they were
removed rather than fixed, and migration 0007 drops `deadair.lineups` on the way down. Three things
follow and are why this is a rule rather than a tidy-up. A producer says WHAT and HOW SOON and only
the director says WHERE, so a `BreakRequest` names no position. **The schedule is a stored document, a
pure resolver and a timer that posts the operator's own `putOnAir` — never an actor**: it says what
should be on air and never when the changeover happens, because only the director knows where the
track boundaries are. That is why `schedule_slots` has no "current slot" column, why the slot stamp
and `hold_until` live on `station_lineup` (migration 0017), why `ScheduleModule` owns no loop, and why
a clock-fired changeover defers its spoken half to the next track boundary where an operator's own
takes effect at once. And a console state like "who is driving" is DERIVED from facts the director
holds rather than stored beside them, because a second copy is a second writer wearing a third name.

**A slot can be switched off without being lost** (migration 0130). `ScheduleService` leaves it out of `inForce`, `liveInForce`, `current`, `timetable` and both sides of `refuseOverlap`, so two blocks can only conflict once both are on, and turning one on is the edit that meets the 409. Putting one on air by hand from the Desk still works, as an explicit act. The start-minute uniqueness is partial for the same reason. `GET /schedule` answers these in `switchedOff` rather than in `slots`, because the apps draw `slots` as the week and an older build knows nothing of a switch, and a write that does not mention `enabled` leaves it where it is, for the same builds.

**A schedule moves between stations as a file** (`schedule/schedule.pack.ts`, `deadair.schedule`). An entry is a slot as the API writes it, read through the same `draftOf`, with a character's `key` for its id and a station playlist's name for its id. An import only adds and everything arrives switched off, so overlap has nothing to refuse until an operator turns a show on, and the preview says which would clash. A reference this station cannot honour is cleared and reported rather than costing the slot, but a co-host or guest who is missing or not a host is left off, since keeping them would have the edit that turns the slot on refused. A one-off special whose dates have passed is dropped. Nothing a slot has done travels: its place in a playlist, a prepared set, or an armed night.

**A slot's DESCRIPTION is the listener's, and nothing on the air reads it** (`schedule_slots.description`, migration 0147). A slot had two pieces of text, its `label` (the show's name, which becomes the broadcast's) and its `brief` (the presenter's instruction, read into the set and break prompts), and the phone apps were showing listeners the brief because there was nothing else to show. The description is what a listener is told the show is. `slotInput` names every field it copies onto the running order and this is not one of them, so it never reaches `StationLineup`, a `PutOnAirInput` or a prompt, and `slot.input.test.ts` holds that. Absent is none, and **nothing stands in for an empty one**: falling back to the brief is exactly the leak the field exists to end. A rewrite that leaves it out keeps it (`keepingDescription`, on `keepingBeds`' argument about older clients) and an empty string clears it. It travels in a schedule file, since it names nothing of this station's.

**A special is a slot on DATES, and it is the one precedence the schedule has** (migration 0074).
`schedule_slots.starts_on`/`ends_on` make a row run on a date range rather than every week, `yearly`
repeats it on the same month and day (a yearly range may run past New Year and is shorter than a year),
and `days` still applies inside the range. Weekly blocks refuse to overlap rather than being resolved by
precedence, on the argument that a precedence rule is a fact only the code knows; a special WINS over
the weekly schedule for its hours anyway, and that argument does not forbid it because the timetable is
projected per date and draws the special with the weekly blocks trimmed around it. Two specials still
refuse to overlap. It needed no new state on the director's side: a special is a slot with its own id,
so the tick's one comparison changes over into it part-way through the weekly show and back to that
show when it ends. `slotOn` answers specials first and then the weekly clock, `piecesOn` is the one
answer to "where is this block on this date" that the resolver, `project` and the overlap check all
share, and `slotAt` is weekly-only, since a special on the weekly clock would air every week.

**A special can name a rule instead of dates, and that is all it shares with an occasion** (migration
0128). `schedule_slots.recurrence` holds an `OccasionRule` (`schedule/occasion.rule.ts`), so Halloween
night comes round by itself and Thanksgiving lands on its Thursday. The two stayed separate on purpose:
an occasion is a fact about a date that a presenter knows and a special is a show, and merging them
would put things on the timetable that are not shows. A row has a range or a rule, never both, and
`SpecialDates` is that union, so `startsOn` is the only line that asks which it has and everything above
it (`piecesOn`, the resolver, `project`, the visits, live bookings) needed no change. A rule names one
day, and the hours are read on it like any block's, on the date `readClock` gives in the station's zone,
with the existing tail covering a show past midnight. Five things here are not obvious:

- **A rule refuses `days`.** A range and a mask mean "the Fridays in December", but a rule and a mask are
  two answers to one question, and a mask leaving out Thanksgiving's Thursday is a special that silently
  never airs.
- **The column is in `schedule_slots_start_unique`.** A rule special has null dates, so under
  `NULLS NOT DISTINCT` it would otherwise collide with the weekly slot it interrupts at the same minute.
  That is also why a rule's list of dates is capped at 100 where an occasion's is 200: the key has to fit
  a B-tree entry.
- **Overlap walks the future, and names the first clash.** `firstClash` walks what bounds it has, and 40
  years from the station's today when nothing does, because rules drift against each other: the 31st of
  October and the last Saturday of October last met in 2026 and next meet in 2037. They are refused now,
  with that date in the sentence, since "already on then" means nothing about 2037. Forty is not a proof
  (Easter's rarest dates are centuries apart), and `slotOn` still answers with one of the two past it.
  A rule ignores a one-off that is already over, so last year's kept copy does not block this year's.
- **A rewrite naming neither dates nor a rule keeps the stored rule** (`keepingRecurrence`). PUT replaces
  the row, and a client built before rules, or a save that does not carry them, would otherwise turn
  Halloween night into every night. The cost is that a rule special cannot be edited into a weekly slot,
  which nothing offers. Leave this in for as long as an older desktop build can be running.
- **The browser cannot evaluate a rule** without copying Easter and two calendars, so a slot answers
  `nextDate` as an occasion does, and the console reads the list and its state from that.

**A slot can name a festival, and the festival rides the order's RULES rather than a column of its own**
(migrations 0138 and 0139). `deadair.festivals` holds a festival's name, its first and last day, its place and
its bill (`festival_acts`, in the operator's order, with an act's day and whether they headline), typed or
checked by an operator, so everything said about one is a stored fact rather than a service's answer at break
time. `schedule_slots.festival_id` names one, usually on a special covering the run-up and the weekend, and
`slotInput` copies it to `PutOnAirInput.festivalId` and `rulesAskedFor` onto `StationLineupRules.festivalId`.
On the rules because that is where the set chain and `WriteBreakJob` already read a show's choices, and because
`reprogramme` carries rules whole, so applying a slot that gained or lost a festival changes the show on air
(`festivalId` is one of `slot.air.service.ts`'s `CHOICE_RULES`, so the planned records are chosen again). The id
rather than the festival, so a corrected bill or date reaches the show at its next refill and its next break. A
festival named on a slot is refused at the save when the station does not hold it, unlike a host or a playlist,
since it is one read in this database; a festival removed later clears the slot through `on delete set null`
and reads as none on an order that still names it. A schedule file never carries one: it is this station's own
row. A client's `PUT` replaces the slot, so the web console's editor and the desktop's `SlotDraft` both send it
back untouched; an older desktop build saving a festival slot drops the tie, which leaves an ordinary show
rather than a wrong one.
**A slot's MIX FLOW rides the order's rules the same way** (`schedule_slots.mix_flow`, 0143; `slotInput` to
`PutOnAirInput.mixFlow` to `StationLineupRules.mixFlow`, and in `CHOICE_RULES`, so applying a slot whose flow
changed chooses the planned records again). Unlike a festival it is kept through a save that leaves it out
(`keepingMixFlow`, `keepingBeds`' argument): an older desktop build rewriting the row would otherwise lift
every limit on a show because somebody corrected its name, so a client clears one by sending a flow with no
nodes. It travels in a schedule file, since it names nothing of this station's. What it does to the picks is
`docs/internals/programming.md` § "A show's mix flow".
**A slot's ARTIST LISTS ride the order's rules the same way** (`schedule_slot_artist_lists`; `slotInput` to
`PutOnAirInput.artistListIds` to `StationLineupRules.artistListIds`, and in `CHOICE_RULES`). Up to eight, as rows
with foreign keys on `schedule_slot_hosts`' argument, so removing a list takes it off every slot, and an order
still naming it leaves it out. The ids rather than the artists, so a change to a list reaches the show on air at
its next refill. Kept through a save that leaves them out (`keepingArtistLists`) and cleared by an empty set, as
the mix flow is, and refused at the save when the station does not hold one, as a festival is. A schedule file
carries them by name (`docs/internals/backup.md` § "The artist lists travel by name"). What they do to the picks is `docs/internals/programming.md` § "How a pick is made".

A festival can also be LOOKED UP (`GET /festivals/lookup`): `ConcertService.findFestivals` asks every
`concerts` plugin with the optional `findFestivals` (Ticketmaster's lists festivals by keyword), and the
console fills its form from a listing. The import is a starting point, kept as the row's
`source_plugin_id`/`source_event_id` and never read again; what airs is the row as the operator saved it.

**A guest host sits in on some nights of a slot, and which nights is a pure function of the date**
(migration 0077, `director/slot.visits.ts`). `schedule_slot_hosts` holds the people on a slot besides
its host, as rows with foreign keys on `caller_hosts`' argument: a guest on fixed weekdays, or at
random with `every_n` (about one night in that many) and `cooldown_days` (the fewest days between two).
"Random" is a hash of the slot, the person and the date the night began, never a die rolled at the
changeover and written down: that would be a second stored fact about what airs, and the console could
not say who is on next Friday. The cooldown counts REAL appearances, walked forward from a fixed epoch,
and the nightly chance is raised to `1/(every_n - cooldown)` so the average gap stays what the operator
asked for. Checking the cooldown against raw rolls was tried first and starved the odds: at one in four
with a fortnight's cooldown a visitor came twice in two years. The tick puts the night's host on and
stamps the order with `slot_occurrence` (the date the night began) and, while a guest sits in,
`regular_persona_id`; the slot id alone cannot tell one night from the next when a block runs straight
through midnight into its next run, so the tick also changes over when the night moves on AND its host
differs from the last night's. Both hosts are worked out from the schedule rather than read off the
order, so an operator's own recast holds until the next night, and a recast clears the regular host,
since a person choosing the presenter has replaced the schedule's "sitting in for".

**Co-hosts present beside the host, and a visiting one is a co-host who comes at random** (the
`cohost` rows in `schedule_slot_hosts`, migration 0078). A co-host row runs every night (no days, no
odds), on fixed nights, or as a visitor with `every_n` and `cooldown_days`, rolled by the same pure
`appears` as a guest host. `coHostsFor` answers who is on a night in the slot's own order, never the
night's presenter, and at most `MAX_CO_HOSTS` (three, `MAX_CALLERS`' line for the same reason), so a
visitor who wins a full night sits it out; the service refuses a fourth every-night co-host rather than
keep one who could never air. The order carries them as `co_host_persona_ids`, an id array without a
foreign key on `putOnAir`'s rule for its host, and the tick changes over at the start of a night whose
co-hosts differ from the last night's, so a visit begins at the top of the show and ends with it. A
recast keeps the co-hosts (less whoever was made the lead) and leaves their breaks as written.

**A guest slot has no host of its own: its hosts take turns, one a night, dealt from a shuffled bag**
(`rota` rows in `schedule_slot_hosts`, migration `20261218142216`, `rotaHostFor` in `director/slot.visits.ts`).
It is for air time: an hour a day that the hosts who rarely present share, so the operator hears somebody
different at the same time each day. An independent draw each night was the obvious way and was not
taken, because at five hosts one of them goes three weeks without a turn often enough to notice, which
is the very thing the slot is for. So the slot's nights are counted from the epoch `appears` walks from
and dealt in rounds the size of the list, each round the list in a fresh order (sorted by a `roll` of the
slot, the round and the person), so every host presents exactly once a round and nobody can say who is
next. A round that would open with whoever closed the last one swaps its first two, so nobody presents
two nights running; with three or more on the list that swap never reaches a round's last place, so
nothing recurses, and two on the list simply alternate. It is pure for `appears`' reason: nothing is
stored and nothing re-rolls, so the tick changes over at the start of each night as it does for a guest
host, and only the night that is on is ever answered (`ScheduleNow.hostPersonaId`). The pick presents as
their own show, so the order carries no `regular_persona_id` and no "sitting in" line is written. The
service refuses a guest slot with a `personaId` (it would never present) or with guest hosts (sitting in
for whom?). Co-hosts stay. `coHostsFor` would keep a co-host off the night they present, but the
service refuses a host listed both as a co-host and among those taking turns, as it does any name twice. Editing the list deals again from that night on. A
rewrite that leaves `rotatingHosts` out keeps it, on `keepingMixFlow`'s argument for older app builds.

**A show that is only a brief is chosen before it starts, and that does not make the schedule an
actor** (migration 0080, `schedule/prepare.slot.job.ts`). A slot with no playlist or chart used to go
on air with an EMPTY order: `putOnAir` retracted the outgoing show's queue, the director sent a refill,
the model chose a set and the set downloaded, and the mount was silent throughout. Measured on the live
station: 2m20s at The Boneyard on 2026-10-08 and 2m50s at Glam Slam on 2026-10-09, while a chart show
the same day aired its first record inside the minute. Now the tick asks the clock which show will be
on `PREPARE_AHEAD_MS` (ten minutes) from now, and for a brief-only one it sends `schedule.prepare_slot`.
That job makes the refill's own `planRecords` call from the slot's brief, period and mood and keeps the
result in `schedule_prepared_sets`, one row per slot, keyed on the night (`slot_occurrence`'s date)
because a block running through midnight is one id on two nights. The changeover reads tonight's row and
hands it to `putOnAir` on the `ScheduledNight`, which vets it as it vets a playlist, since a dislike can
land in those ten minutes, and the ordinary refill carries on from there. Three things keep this inside
the ownership rule. **The tick still decides nothing about now**: the look ahead learns which show is
next, the changeover still resolves for the present instant, and a set prepared for a show that never
airs is a wasted refill rather than a wrong one. **Nothing prepared is a running order**: the director
is its only writer and receives the set as tracks on `putOnAir`, exactly as it receives a playlist read
at the boundary. And **everything fails open**: no set, an unreadable one, one the veto empties, or a
job that never ran each opens the show empty and refilling, as every brief-only show did before. Three
obvious fixes were refused. Holding the outgoing show's queue until the new one had records would air
a programme that has ended and break `putOnAir`'s retract-first rule. Writing the set to a station
playlist, which this file's own "if it is prepared it is a playlist" seems to ask for, would put a
machine's scratch list on the operator's playlists page with nothing to clean it up; the rule is about
what may be EDITED, and nobody edits this. And Redis was refused because it holds sessions on the
promise that losing it costs a sign-in and nothing else, and because a foreign key on the slot is what
deletes a set with its slot (`ScheduleRepository.update` deletes it on an edit, since it was chosen
against the brief the edit replaced). The tick sends every minute until the row exists, and the queue's
one worker plus the job's own "already prepared" check is what makes that cheap. A hold that outlasts
the next boundary prepares nothing, and one that lapses before it is preparing for exactly the show it
lapses into. Chart and provider-playlist slots are not prepared: their opening is known only by reading
the source, which the changeover does anyway, and a chart reads by looking up every entry.

**A playlist slot can pick its playlist up where it left off, and the place it keeps is in the
playlist, never in the running order** (migration 0102, `director/playlist.resume.ts`). A playlist slot
airs its playlist in the playlist's own order, and `sourceTracks` reads it whole at every opening. A slot with `shuffle_playlist` (migration 0137) draws that order afresh at each opening instead (`DirectorConsoleService.shuffledOrder`, `playlist.resume.ts`), and skips the resume below, since a place means nothing in an order drawn fresh. A long
playlist on a short recurring slot therefore aired its first hour every night and never the rest, and an
operator's takeover ending inside the block was a second opening that started it over mid-show. A slot
with `resume_playlist` keeps one fact beside it in `schedule_playlist_positions`, one row per slot as a
prepared set is: the song key of the last record from its playlist that AIRED. At the schedule's own
changeover onto that slot, `resumedOpening` turns the vetted list round to start just after that record,
keeping the rest at the end, so a block that reaches the end carries on into the beginning; a key that is
no longer in the list (taken off the playlist, or passed over by the veto) starts it from the top, as
does a place that cannot be read. A song key rather than a row number, because a provider's playlist has
no stable row position and a record added near the top would skip or repeat every record after it.
The place moves on the aired edge (`DirectorService.rememberPlaylistPlace`), beside the history row and
for its reason: a record handed over and retracted was never heard. Only a record the broadcast OPENED
with moves it (`StationLineupTrackItem.opening`, set by `replaceFrom` and kept on the item through a
restart), on an order the schedule placed for that slot and built from a playlist, because a refill, a
request, a mix-in or an edit is not on the playlist however much it sounds like it. The one upsert also
asks the slot row whether it still resumes and still names that playlist, since an operator can edit the
slot while its block is on. It is a `void`ed scoped call rather than a job: one local row, nothing waits
on it, and losing one costs a single record airing twice across two openings. Editing the slot's SOURCE
deletes the place, since a place in one playlist means nothing in another; any other edit, turning
resuming off included, keeps it. `GET /schedule/{id}/playlist-position` answers the record the next
opening would start on, read through the same `sourceTracks`, and `DELETE` starts it from the top. This
stays inside the ownership rule for the prepared set's reasons: the opening is still built whole at the
changeover and handed to the director as tracks, and the slot row still holds no current state.
`on_end: 'repeat'` replays the airing's own order exactly as before, and a chart is never resumed: it is
already cut to the time the slot has left, from number one.

**A show that comes into force with no warning is prepared before it changes over, and the show going
off stays on while it is** (`ScheduleTickJob.holdForOpening`, `schedule/opening.wait.ts`). The look-ahead
only helps a show the clock can see coming. After it shipped, every empty changeover on the live station
was a slot an operator had ADDED over the present a minute before: Neon Drive at 11:12 and Throwback
Thursday at 18:56 on 2026-10-08, Saturday Requests at 15:55 on 2026-10-10, each silent for about two
minutes while the refill came back. A set that was asked for and never arrived (the model busy, the job
out of time) is the same case reached the slow way. So when a brief-only slot is in force with no set for
tonight, the tick sends `schedule.prepare_slot` and does not change over, and the first tick that finds
the set changes over onto it. That looks like the first refused fix above and is not: `putOnAir` still
retracts first and builds a new order, nothing of the outgoing broadcast is kept past its changeover, and
what moves is only WHEN the tick asks, which is the promptness the tick was always allowed to cost. It
holds only while there is something to hold (an order with records planned on a station that is on air),
because holding a station that ran out would be holding silence; it gives up after `OPENING_WAIT_MS`
(five minutes, about two refills on the live model) and opens empty as before; and a set it cannot read
or ask for is never waited on. The clock is in memory, on `ScheduleNotices`' argument: a restart costs
one more wait, and nothing the tick can read says when a wait began, since a slot added at 11:55 that
starts at 10:00 has a start in the past.

**A changeover that lands inside a break waits for the record the break announced**
(`ScheduleTickJob.holdForPromise`, `schedule/promise.wait.ts`). `putOnAir` retracts everything the
player holds and lets only the item on air finish, so a bulletin still being read at the boundary
finished "here is X" in front of the next programme's first record. Four of the live station's
fifty-five changeovers in the month to 2026-10-23 did it, the last a nine o'clock bulletin naming
Gunship followed by a chart show's Tame Impala. The edit paths already keep that record put
(`StationLineup.staysPut`, after the same promise broke under a shuffle on 2026-10-10), but a
changeover replaces the order rather than editing it, so nothing of the old one survives to be kept.
The tick therefore asks `DirectorConsoleService.promiseOnAir` before it changes over (or hands a gap
to its sustaining source) and, while the break ON AIR has a record after it still `planned` or
`handed`, does nothing that minute. The next tick finds that record airing, changes over, and the
record finishes as any record on air at a changeover does. It is `holdForOpening`'s bargain and not
the refused fix of keeping the outgoing queue: nothing of the old order outlives the changeover, and
what moves is only WHEN the tick asks. Only an airing break counts, since a handed one is retracted
with its record and nothing it said reaches anybody; a talk-over cue promises nothing, on
`staysPut`'s reasoning; and an operator's own put-on-air never comes through the tick. It costs the
new programme one record, at only the changeovers that land inside a break. The bound is stateless
and read off the break: its start, plus its length (five minutes when the transport never learned
one), plus ninety seconds for the tick to come round, so a transport that goes on calling a break on
air cannot hold the last programme on with it.

**A broadcast has an IDENTITY, and everything written while it runs carries it.**
`station_lineup.broadcast_id` is minted when a running order is built and kept for as long as it
airs, so `play_history`, `segment_events`, `script_history` and `station_events` can all answer "what
happened during last night's show" rather than only "what happened between these two timestamps". It
is an id and not a library: nothing looks a broadcast up and no row is a running order that is not
the live one, so the rule that a lineup is consumed rather than kept is untouched. Two consequences
are load-bearing. `putOnAir` builds a **new** `StationLineup` rather than rebinding the old one,
because reusing the object would keep the previous broadcast's identity and file the next hour under
a programme that has already ended; `rebind` therefore cannot change it, and says so. And the id is
read back by `StationLineupRepository.load`, so a restart mid-programme resumes the same broadcast
instead of starting a second one halfway through. `StationIdentity`
(`modules/shared/station.identity.ts`) is how anything outside the director reaches it — the director
is its only writer, and `undefined` means genuinely no broadcast (a library scan, a plugin reload, an
operator's setting change), which those writers must store as null rather than reaching for whichever
broadcast was last on. The same file holds `stationKey`, which is on every station-owned table from
the first migration: `play_history`'s three indexes lead with it because a repeat window and an
artist cooldown are per-station questions, and the activity feed filters inside each arm of its union
rather than over the result, so each arm keeps its own index.

**Removing a break MARKS it; removing a record splices it.** `StationLineup.remove` is asymmetric on purpose.
`BreakPlanner` is idempotent positionally and by nothing else — it counts records since the last segment
already in the order — so a spliced-out break left a gap it could not tell from one never planted into, and it
planted another one a boundary later. `removed` is that mark, it resets the walk's count like any other
segment, and it ages out through `trimPast`.

**It is its own state rather than a use of `skipped`**, which would have done the planner's job and nothing
else: `skipped` is the station reaching an item and passing over it (no audio, nothing could resolve it, a
push the player never took) and `removed` is an operator cutting one before its turn, and those are opposite
facts on any page that has to say why the station is silent. Two things read the difference:
`committedThrough` counts every non-`planned` state as the head EXCEPT `removed`, because a cut says nothing
about how far the broadcast has got and counting it would freeze the order in front of it; and
`DirectorService.collectRemoved` retires the segment row behind the cut, leaving a `ready` row alone and
leaving any id still elsewhere in the order alone, since idents come from a shared library and the same row is
legitimately at three slots in an hour.

**A replan or a shuffle redoes what the STATION chose, and leaves what anybody else put there where it
is.** Both used to treat every `planned` item as the station's to throw away, and on 10 October that was
read as a bug rather than a rule: a replan dropped a listener's request (whose row, already `queued`, then
lapsed three hours later as having "left the running order"), its dedication, a production (whose row is
marked aired the moment it is planted, so the episode was simply lost), a break somebody asked for, and the
record or segment the operator had added themselves. `isPinned` names those, from `StationLineupLine.pinned`
and from the markers they already carried (`requestId`, `followsRequestId`, `groupId`, a `dedication` kind),
so an order saved before the flag existed keeps them across a restart. `replacePlanned`, `followRequest` and
`shuffleRemaining` all go through `fillAround`: anything not `planned` and anything pinned keeps its POSITION,
the new or reshuffled records take the slots the station's own records leave, and whatever is left over goes
on the end. Slot for slot rather than gathering the pinned items at the front, because a request was placed
in a quiet gap and a production at its hour, and both positions mean something. A pinned talk break that now
sits between two different records is not rewritten here; the claim check drops it at hand-over, which is
that check's whole job. Undoing a replan is deliberately not built: it would need the dropped breaks kept
alive rather than retired, for a press that is rare.

**A break the player already holds has passed that check, so the record it announced stays put as well.**
`StationLineup.staysPut` is `isPinned` plus the first record after any `handed` or `airing` break
(`nextTrackAfter`, the record a "coming up" names), and it is what `fillAround`, the shuffle's tail and the
replan job's seed all read. On 10 October a break naming "No One Knows" was handed as the record before it
started; a shuffle and a request's follow-on then dropped "No One Knows" while that record played, the
break kept its place as everything handed does, and the station said "coming up" about a record it did
not play. The record is kept rather than the break retracted: a handed break is seconds from air or
already on it, a retraction throws away audio the player has fetched, and keeping the promise costs one
record its turn. The order cannot see a break's words, so it keeps the record after every held break,
not only after one that named it. A talk-over cue is the exception: it is marked `handed` when it is
attached to its record's prepared form and reaches the player only with that record, so while the record
is `planned` nothing has been promised and moving it is `forgetStranded`'s case.

**A clear is the operator emptying the order rather than the station choosing again, so it keeps less
than `staysPut` does.** `StationLineup.clearUpcoming` (`POST /director/air/clear`, one `OrderEdit` rather
than a remove per row racing the console's poll) keeps a listener's request and its dedication, a
production whole, a break somebody asked for (a changeover, a welcome, breaking news: each is asked for
once behind a cooldown, so one cleared would never come back), and the record after a break the player
holds; a record the operator added by hand goes with the rest, because the operator is the one asking
for it to go. It is refused on a show that repeats (the wrap replays only what is left, so the cleared
records would leave the programme for good) and on one that cannot choose its own records, where
nothing would refill it. The director forgets the forms it prepared for the cleared lines first, while
they are still `planned`, or a talk-over cue riding the next record would be left `handed`. It SPLICES the breaks
rather than marking them `removed`: a mark tells `BreakPlanner` a slot was cut and not to fill it, and
marks along an emptied tail would keep the station quiet over the refill (`withdrawBreaks`' argument).
The rows behind the dropped breaks are retired as a shuffle's are, and a clear with nothing it could
take refuses as `empty`. Nothing puts a clear back: a cleared record's audio may never have been
fetched, so re-adding it would meet `addTrackToOrder`'s refusal.

**A dislike is the one edit nobody types at the desk.** Every other arm of `OrderEdit` is something an
operator did to the running order; `vetoDisliked` arrives from `DislikeVeto` when they rate something in the
CATALOG, which is the same instruction given somewhere else, and it wants the same answer and the same feed
row — so it is an edit rather than a command of its own. It carries ITEM ids rather than a rating because
deciding which lines are forbidden means asking the catalog what it now thinks of a batch of records, and the
mailbox's rule is that anything slow happens before the post. It is the second arm that reaches past `planned`,
and it handles the three states it can meet differently and deliberately: a `planned` line goes through
`remove`, so a break is marked and a beat takes its production with it; a `handed` one is marked `skipped` and
the queue retracted, for `skipTo`'s reason — `removed` is outside `committedThrough`'s head and would leave the
run in front of the player looking editable; and the record AIRING is reported back and left alone, because
cutting it is the transport's half. `DirectorConsoleService.vetoDisliked` then cuts it through
`PlayoutPusher.skipCurrent`, outside the mailbox, on the same argument the skip below makes. Why it exists at
all is in `docs/internals/programming.md` § "The station's opinion".

**Skipping to a record is the one edit allowed into the player's hands.** Every other edit is refused on
anything past `planned`, because the operator would be rearranging what a listener is about to hear, and
here that is the request. `StationLineup.skipTo` marks everything still to come in front of the record
`skipped`, which is what `markAiring` would have written had the player got there on its own. It does not
mark it `removed`, which is an operator's cut and would leave that run of the order looking editable to
`committedThrough`. Breaks and talk-over cues in front of it go too, since their words were written against
records nobody is now going to hear, and `retireSegments` writes their rows off as a removal's are. Only a
record can be the target. It is two halves in a fixed order. The director's command (`OrderEdit` `skipTo`)
moves the order and `Rundown.retract`s the player's queue, but **only when the player was holding something
it passed over**: when the target is already the next thing held, a retraction throws away a record the
player has already fetched and puts the mount on the bed while it downloads again. Then
`DirectorConsoleService.skipToOrderItem` cuts what is on air through `PlayoutPusher.skipCurrent`, outside
the mailbox, because the cut waits out a boundary and the mailbox must not. It cuts nothing when nothing is
airing, and a cut the stream refuses is logged rather than answered as a 409: the order has already moved
and been written down, so the record is next either way.

**Every cut names the item it is for.** `skipCurrent` sends its cut only after the transport guard is free
and a top-up pass has run, and that pass resolves and pushes, so seconds can pass between the ask and the
cut. A record that ends on its own inside them leaves the next one airing, and an untargeted cut takes THAT
off: the operator's Skip lands on the record after the one they saw, a skip-to can cut the very record it was
aiming for, and an overrun cut takes the new programme's first record. So each caller reads the id airing
when it was asked (the operator's Skip, `skipToOrderItem`, `vetoDisliked`, `cutOverrun`), and `skipCurrent`
cuts nothing when the pass it waited for shows that item gone, answering as though the cut had landed,
since the item is off air either way. The id also goes to the player as `X-Skip-Item`, and `radio.liq`
makes the same check where no boundary can overtake it, because Liquidsoap runs one handler at a time.

**The operator's Skip can be one step older than "when it was asked".** A console reads the station on
a poll (every 2 s on the web, 5 s on the Stream Deck), so the record on its screen can have ended before
the press reaches the station, and the id read on arrival is then already the next record's. So
`POST /playout/skip` takes `?item=`, the id the caller was showing, and `PlayoutService.skip` refuses
with a 409 ("That had already finished, so nothing was skipped.") when that item is no longer on air,
before `skipCurrent` is asked anything. Without the parameter the press is aimed at whatever is airing
when it arrives, as it always was, which is what keeps an older app working against a newer station.

### A live show

**A presenter on the live input stands the station down, and the hand-back is the one thing that
undoes a stand-down on its own.** The input outranks the lease in `radio.liq`, so the presenter is on
the air whatever the director does; the question is what the station's own programme does underneath
them, and `playout.liveAutomation` answers it. On `standDown`, the default, nothing of the station's
goes on: no records, no breaks, no news, no welcome, and nothing written to history or scrobbled that
nobody heard. On `continue` the director is never told and the programme runs on, unheard.

**It is the director's own reset, the way an order that ran out is.** `LiveActivity` in `playout`
publishes `live.changed` on `StationBus` (playout is registered first, so it cannot reach this module),
and `LiveHandOver` turns the on-air edge into the `standDownForLive` command. Its handler does what
`finish()` does: it sets a flag and calls `rundown.reset()`, so the mount is handed back exactly as Stop
hands it back and the stand-down arrives at the one listener every stand-down arrives at, which reads
the flag and marks it `forLive`. Standing down from the command rather than from the event would be a
second path into the running order, which is the bug "Who owns the running order" enumerates.

**Only a stand-down a live show made is undone by its end.** The mark is
`station_air.stood_down_for_live` (migration 0120), restored with `active` and `ran_out`, so a show
that outlasts a restart still hands back. Every other stand-down writes it false: an operator who stops
the station during a show is not overruled when the show ends, and a station that was already off when
the presenter went on is never switched on by the hand-back. `resumeAfterLive` refuses both.

**The hand-back resumes, it does not restart.** It is `resume()`, so it is the same broadcast, and
`Rundown.reset()` marked the record that was playing when the presenter took over as played, so the
station comes back on the NEXT record rather than in the middle of that one. A block boundary that
passed during the show is the schedule's to act on once the station is back on, as it would be after
any resume. Between the hand-back and the first record there is the warm-up a first listener hears:
the lease is retaken from nothing and waits on silence for a record whose bytes are already local, a
second or two.

**Neither edge publishes `air.changed`**, so event destinations hear nothing: to a listener the
station never went quiet. `docs/internals/events.md` says the same from the other side.

**A live show can be booked, and the booking only arms the input.** A special marked `live`
(migration 0121) is a presenter's time on the schedule, and the schedule does at its start exactly
what Go live on the Desk does: `LiveBookings` (`schedule/live.bookings.ts`), the first step of every
tick, arms the input titled with the special's name. It is never IN FORCE for a changeover
(`ScheduleService.inForce` leaves live slots out), because what airs until the presenter is heard is
the weekly show underneath, and that is also the order a `standDown` hand-back resumes; changing
over onto a slot with no source would have aired a brief nobody wrote and handed back into it. The
timetable draws it as any special. Each night is written down in `schedule_live_arms` when it
begins, so the input is armed once: a Cancel or an early hand-back is not undone a minute later,
and an input already armed or on air when the show begins (somebody went live early) is left alone
and recorded as not the schedule's. At the end, an input the schedule armed that is still only
`armed` is disarmed, since nobody came; one counting in or on air is never cut, because the clock
cutting a presenter mid-sentence is worse than a show that runs long. It runs before the tick's
stood-down guard, since a live stand-down makes the director inactive for the whole show, which also
means a booking arms on a station an operator stopped, and the hand-back leaves it stopped
(`resumeAfterLive`). The audio chain holds the armed state in memory, so a Liquidsoap restart
mid-show drops it, and from here that cannot be told from a Cancel: the night is not re-armed.

## What the order is asked for

**The order also carries the operator's BRIEF, and that is why it is on the row rather than in a job
payload.** `station_lineup.brief` is what they asked for in their own words ("heavy metal hits"), as distinct
from `name`, which is only a label. It rides the running order because `onEnd: 'extend'` keeps asking for
more: a theme held in a refill's payload would last one batch and drift back to ordinary rotation within the
hour with nothing saying so. It reaches the model in the USER turn (this refill's instruction, where the
system turn is the standing job). It is now the ONLY thing that says what to play — a persona is purely the
presenter, always, with no switch and no exception — which is what the `music` line's removal bought: the
system turn no longer changes shape depending on whether this refill was briefed. `station_lineup.persona_id`
rides the row beside the brief for the same reason the brief is there, and `PersonaRepository.presenting` is
the ONE place the precedence lives (this broadcast's host, then the station's active one, then nothing)
because the break writer and the record chooser both read it and a station whose DJ depends on which one you
ask is two stations.

**A show can be RECAST without starting a new broadcast**, which is the one thing that precedence used to make
impossible: `PUT /director/air/persona` posts a `recast` command that rewrites `personaId` on the row and
nothing else on it (`StationLineup.recast`, the sibling of `reprogramme` and narrow for the same reason), and
naming nobody hands the show back to the station's. The personas page reaches a show only when it named no
host of its own, and `PersonasService.setDefaultHost` says so by posting the SAME command with no binding — what
happened rather than what to do — through `AfterCommit`, since the director reads the personas table on its
own connection and would otherwise resolve the row as it stood before the write. The second half is that **the
outgoing host's unaired breaks are written again**: every segment past `committedThrough` goes back to
`planned` and `ripen` asks for it under whoever is presenting now, on the same terms a broken promise gets.
Nothing has to know who was presenting before, because being out of character is a property of the ROW —
`SegmentRepository.recast` takes the INCOMING host and leaves alone a break already in their character, one
with no `personaId` at all (a canned ident, a script an operator typed), and a `voice` an operator set by
hand, which is why the voice is cleared through a correlated subquery against the stamped persona rather than
from a value the caller passes. `CatalogSetGenerator` ignores it deliberately — approximating an instruction
would make the thing that cannot fail depend on how well a guess landed — so a briefed station whose model
produced nothing gets an ordinary hour rather than a bad impression of the one it asked for.

**An edited slot can be applied to the show on air, and that is an operator's act, never the schedule's.**
Saving a slot still changes nothing on air (`ScheduleService.update` writes the row and the show follows it at
its next occurrence), which keeps the schedule a document rather than an actor. `POST /schedule/{id}/apply`
is the separate act an operator takes, and the console's **Save and apply now** saves and then calls it.
`SlotAirService` (in the director module, beside `SlotPlaylistService` and for its reason: the director console
already depends on the schedule) reads the slot exactly as a changeover does, `slotInput` with tonight's host,
compares it with the broadcast on air, and posts only what differs: the programme (name, brief, period,
moods, rules) as one `reprogramme`, written through, and a different host as a `recast`. When the change
reaches which records are chosen (the brief, period, moods, or the repeat window, cooldown or per-artist cap)
it queues `ReplanLineupJob` AFTER the `reprogramme`, because the job reads the binding off the row, and the old
tail keeps playing until the new one is chosen; a setlist or feature is never replanned. What only a
changeover can bring about is answered as `waiting` rather than forced: a different source, mode or end is a
different programme, and the night settled its co-hosts. **The obvious fix was `putOnAir`, and it was the
measured failure**: put on air by hand to pick up a new brief, a brief-only show opens with no prepared set,
so on 2026-10-25 the live station retracted its queue and was silent for about three minutes, to one listener,
while the model chose a first batch. `reprogramme` keeps the broadcast and its records, so nothing goes quiet.
`StationLineup.reprogramme` replaced the brief-only `rebrief` for this; `rules` is replaced whole rather than
merged, since a patch has no way to say a rule is gone.

**A PERIOD is the brief's exact half, and it is the one part the deterministic floor honours.**
`station_lineup.era_from`/`era_to` ride the row beside the brief (and `schedule_slots.era_from`/`_to` beside a
slot's, plus `schedule.sustainingEraFrom`/`...To` for the hours nothing is scheduled), inclusive four-digit
years with either end able to stand alone. Migration 0017 argues in writing that a slot must carry no
structured filters beside its brief, and that is right about genre and mood, where a dropdown is strictly
weaker than prose — "flamenco guitar with a bit of swing" is not a field. A period is the exception and the
station had already conceded it: `set.prompt.ts` tells the model never to write "80s" in a query and to pass
`yearFrom`/`yearTo` instead, because the words do not work and the numbers do. What being a column buys is
`CandidatesRepository.sample` narrowing on it, so a station asked for a decade keeps playing one with
`llm.setGenerator` off entirely — which prose can never do, since prose reaches a model and nothing else.

**A MOOD is the second exception, and it changed what "right about mood" meant.** The paragraph above
says a mood dropdown is strictly weaker than prose, and it was, while nothing knew what mood a record was
in: a mood column could only have been matched against a vocabulary nothing filled. Once a model has
judged each record (`deadair.track_lyric_labels`, with `lyrics.moods` on), "comfort" is a share every
judged record carries, and the floor can lean on it with nothing reading prose. So `station_lineup.moods`
and `schedule_slots.moods` (0066, made lists by 0084) ride beside the period, copied at a changeover and
read on every refill, and one of them reaches `SetInputs.mood`. It differs from the period in one way that
matters: it LEANS and never narrows, because a mood read off lyrics is wrong often enough that keeping a
record off the air for it would be the station acting on a guess. See `director/mood.lean.ts`. A broadcast
put on by hand can carry them through `PutOnAirInput.moods`; the sustaining hours and the console's
put-on-air form do not offer them yet.

**A slot's moods are STAGES, one to four, and a refill leans into the one its records will mostly air
in.** An evening that should open warm and close lonelier could only say one of those while a slot held
one mood. The stages split the slot into equal shares in order, and `refillMood` (`mood.stage.ts`) picks
one per batch: from the slot in force NOW, which is the only instant `minutesIntoSlot` is defined for, plus
how far ahead the batch mostly airs (`batchMidpointMs`: where it starts after the queue, plus half of it
at `NOMINAL_TRACK_MS`), and past the end is the last stage. **One stage per batch is coarse and is meant
to be**: a refill is about an hour of records, so a slot with more stages than hours airs only the stages
its refills land in, and that is written here rather than discovered. A broadcast whose slot is not the one
in force (put on by hand outside it, or still airing after a changeover moved on) leans into its first
stage, so does a single stage, and the schedule is only read when there is a choice to make. A replan
measures from behind what the player holds, since that is all of the old order its new tail follows.
**Deferred, deliberately: holding a strong record for the last spot before a changeover.** The refill
cannot know it is filling the last spot, so that needs the changeover to reserve one, which is a design
of its own.

**Every binding in the chain narrows on it, and the two in the middle do so for a reason that is not
efficiency**: `PickResolver` drops an out-of-period pick whatever named it, so a generator that names one
turns its whole share of the batch into NOTHING, where declining lets `SetGeneratorChain` top up from a floor
that can actually fill the slot — a short answer beats a doomed full one. `SimilarSetGenerator` is the one
that matters, since it takes 40% of every batch by default and the argument excusing it from `ignoresBrief`
(its seeds are records that aired) is much weaker for a period than for a style: a neighbour of a 1975 record
is stylistically close and easily from 1998. `ChartSetGenerator` filters too and will come back near-empty
against a CURRENT chart under any old period, which is the setting working rather than a fault — a station
wanting both wants a chart from that period. There is nothing to approximate: a year range is not a guess.
Four things are load-bearing.

**An unknown year is ELIGIBLE**, the opposite call to `clean-only` and deliberately — an advisory is a content
policy where silence must not read as consent, and this is programming, where dropping a record the station
owns for want of a tag costs the hour; `deadair.tracks.year` is filled at INGEST from what a provider sent
(Spotify's `album.release_date`, Subsonic's `year`) as well as by enrichment, and never overwritten, which is
what stops that eligibility being a loophole big enough to swallow the feature.

**A record a SOURCE names is dated by the catalog row it will land on**, not left undated. The similarity
store's top tracks come from Deezer with no year at all, and the act walk (`SimilarPicker`) and the model's
shortlist both treated every one as eligible, so the resolver was the first thing to see "Billie Jean" (the
catalog's only copy dated 2008) or "Ordinary World" (1993) and drop it. On 2026-11-11 an '80s refill named
twenty-four records that way and kept three, and since the top-up runs before the resolver nothing replaced
them. `CandidatesRepository.findManyByName` answers the row `findByName` would (exact keys, oldest first) with
its `releasedYear`: the walk judges the period by that year, and the shortlist lists the record AS that row,
id and strings, so the screen judges it as the resolver will. A record the catalog does not hold keeps the
source's year, or none, and is still eligible.

**It is sent to the model WITH a prose brief** rather than instead of one, unlike the `music` line it
replaces: a range and a style are not competing claims and a number cannot be split the difference on.

**It is not on `ResolvedRules`**, for `rotation.advisory`'s reason — `NO_RULES` zeroes that bag and a setlist
would silently start playing any decade — so it is judged in `PickResolver.judge` beside `rejectBarred`.

And **an era that empties the library runs SHORT rather than relaxing**, on `rotation.briefOnly`'s own rule,
with `EraWatch` writing one `station_events` row on the edge; it must be all-or-nothing across the draw and
the resolver, because a floor that widened would hand the resolver picks the resolver then drops. The three
surfaces that apply it — the draw, `yearsFor` behind the resolver, and `TracksRepository.searchPlayable` —
have to agree, and `apps/api/scripts/era.smoke.ts` is what holds them to it, since a record eligible for one
and not the others is a refill that silently comes back short — which is why the expression itself is one
exported fragment (`shared/release.year.ts`) rather than three copies of a `sql` template.

**A record is dated by the EARLIER of its two claims, not by the more specific one.** The year sits
on `deadair.tracks` and on `deadair.albums`, each written at ingest from whatever the payload that
created the row carried and never overwritten, so a track first met through a reissue keeps the
reissue's year for good while its own album row — filled later by another track off the original —
has it right. It was `coalesce(track, album)`, preferring the track's as the narrower claim, and that
is wrong in the one direction a period filter cannot afford. Measured on this station's library (766
tracks, 630 albums): 41 records where the two disagree, **33 of them with the track dated LATER**, and
every one sampled a reissue over an original the album row had — `All Along the Watchtower` at 2023
against `Electric Ladyland` at 1968, `Purple Haze` at 1993 against `Are You Experienced` at 1967. So a
station asked for the seventies was quietly refusing its own Hendrix, and nothing said so. `least`
rather than `min` because Postgres's `least` ignores nulls and answers null only when both are, which
is exactly the three cases wanted. The counterexample is a bogus LOW claim (one album in that library
carries the 1900 floor `usableYear` accepts, so its two tracks now read as 1900 records) and it is the
honest trade: a too-early year is a data error with a validated floor under it, and a too-late one is
the ordinary unmarked shape of every remaster a provider sells.

**A REQUEST SHOW is asked for on the row too, and it is the one thing a listener can change about what
follows.** `rules.requestShow` (with `rules.requestFollowOn`, default 4, at most 10; see `request.show.ts`)
rides the `rules` jsonb beside `mixInSimilar`, so the running order needs no column of its own; a slot carries
it as `schedule_slots.request_show`/`request_follow_on` (0081), copied at a changeover like `breaks`. Off it, a request goes into
the first quiet gap and the catalog the station had planned plays on behind it. On it, once
`RequestDesk.place` has the request in the order it sends `director.follow_request`, and `FollowRequestJob`
finds that many records like the REQUEST (one `similarTracks` question, then the artist's neighbours for
whatever that could not fill), resolves them with the broadcast's rules and posts one `followRequest`
command. The director replaces everything still planned behind the request with them, which is
`replaceTail`'s swap with the request as its floor, retired breaks and all. Three things hold it together.
It is found before anything is dropped, on `ReplanLineupJob`'s rule, so an empty answer leaves the catalog
playing. It is seeded from the request and never from play history, on `MixInSimilarJob`'s argument. And
**a run is never split**: each record carries `followsRequestId`, and `quietGapFrom` will not land anything
in front of one, so a second request comes back `no-gap`, waits `pending`, and the `requests.tick` cron
places it straight after the run, where it gets a run of its own. That alternation is what stops a busy
night turning into a jukebox, and it is why `insertRequested`'s "after the last request" floor makes the
newest request the only one a run can follow. After the run the ordinary refill takes over again.

## Nothing airs until its bytes are here

**A record is COMMITTED only once its audio is on this machine.** `DirectorService.withLocalAudio` cuts the
commit pass's candidates at the first record `TrackAudioService.readyFor` does not answer for, so Liquidsoap's
resolve is a read from this app rather than a provider download inside the request it is waiting on — which is
what produced the 2.16 seconds of digital silence in [provider-audio-failures](https://github.com/robert-dean/deadair/blob/71e431d4/docs/todo/provider-audio-failures.md). Four things are
load-bearing and each is argued here: it CUTS rather than filters, because
filtering would commit the warm items and leave the cold one behind them, reordering an operator's sequence by
which downloads finished first; a cold record is HELD rather than skipped, which is the exact opposite of the
segment rule beside it (a break is disposable and a record is not); `readyFor` demands the row's checksum AND
the file, since a row whose file was deleted is repaired by re-fetching on the air path; and it fails OPEN,
because a gate that could not read its own answer would take the station off air within three items over a
transient database fault. `order.waitingOnAudio` is on the feed for a station that has been unable to commit
for `WAITING_ON_AUDIO_MS`, written once on the edge.

**The held-versus-skipped asymmetry is the general rule rather than a record-only one.** A production
block is inserted whole or not at all on the same argument, and the console answers 422 rather than
accepting a record whose audio is not local — so the gate never silently holds a slot open behind an
operator's own add, which is the one way a rule about the commit pass could have reached a page and
lied there.

**With the bytes local the commitment horizon collapsed to ONE**: `COMMIT_LEAD` and `PLAYOUT_LEAD` are both 1
and move together — the pusher can only hand over what the director prepared, and Liquidsoap's `prefetch` is
materialized from the same constant, so raising one alone buys nothing. An operator's edit now lands on the
next record rather than three later, and the price, taken deliberately, is the SECOND skip: measured at ~200ms
onto a resolved item against >1.2s or no boundary at all onto an unresolved queue, so the first skip still
lands and one taken before the replacement resolves does not. `SEGMENT_SLACK` is what keeps a window of one
honest — a segment may produce no player item (skipped, or a talk-over that rides the record behind it), so
segments ride along for free and only RECORDS count against the lead. `RESOLVE_GRACE_MS` is 5s on the same
argument, and the live station measured it too short: on 2026-10-02 downloads ran past it, the rundown pushed
the same record again, and the pusher then flushed the station's own records as a stranger's queue. So
`radio.liq` now reports `resolving`, the requests it is downloading, and `heldBy` adds them to `queued`
wherever the app asks what the player holds. The grace is the fallback for a script that does not report it,
and it runs from the first reading that MISSED an item (`Rundown.missingSince`) as well as from its hand-over:
at a boundary the queue pops the next request before `on_track` moves `onAir` onto it, so one reading in between
finds it nowhere. On 2026-10-10 that reclaimed a break three minutes after its hand-over and 0.7s into its
airing, and the break writer rewrote it under the listener.
`MAX_HAND_OVERS` STAYS at 3: it covers a Liquidsoap that restarted and dropped what it held, which is not an
audio-availability fact.

**A smart shuffle programmes the tail it shuffles, and reads nothing to do it.** With `rotation.smartShuffle` on, `DirectorConsoleService.shuffleOrder` reads the songs aired inside the horizon from `play_history` and posts them on the `shuffle` command, so the edit pass stays synchronous and the director stays the only writer. `StationLineup.shuffleRemaining` then shuffles as before and splits the result: what has not aired lately in front, what has behind, each half artist-spaced by `spaceArtists`, the first seeded with the last record the player holds. Off, it is the plain Fisher-Yates it always was. The keys never reach the activity row: it records that the shuffle was smart, not a copy of the history.

**A record mixed into a playlist lands after a named line, and only ever between two records.** `MixInSimilarJob` (see `programming.md`) posts `interleaveTracks`, whose inserts name the ANCHOR each record was found from rather than a position, because the order moves while the job walks the similarity plugin. `StationLineup.interleave` drops an insert whose anchor has gone or been handed over, and otherwise puts it in the first QUIET GAP at or within two records after the anchor: after a record whose next live item is another record or the end of the order. That is not tidiness. A break's words are checked against the nearest record either side of it (`previousTrackBefore`, `nextTrackAfter`), so a record put in beside a break falsifies "that was X" or "coming up, Y" and costs the break at hand-over; a gap between two adjacent records moves no claim. It never lands beside another mixed-in record, and it never lands ahead of the head. The item carries `mixedIn: true`, on `segmentKind`'s rule for what may be copied onto an item (set at creation, never updated), and `toItems` reads it back only when it is literally `true`.

**A record a listener asked for goes in by the same rule, near the head, and may take a break's place to
do it.** `insertRequested` (from the requests module, see `docs/internals/messaging.md`) looks for a gap
starting at the first planned record past what the player holds, or past the last request already in the
order when that is further on, so two requests never sit side by side and a second waits behind the first.
Unlike a mixed-in record, a request may also land where the station's own talk break or ident stands between
two records: the run between them comes out of the order (marked `removed`, as `remove` marks a break, so
`BreakPlanner` does not plant one straight back) and its rows are retired as a shuffle's are. Taking the whole
run is what keeps every claim true: the break before still introduces the record it was written for, the one
after still back-announces the record in front of it, and the only words about the gap leave with it. Until
2026-10-14 a request stepped past every break, and with breaks a record or two apart near the head that cost
it a record or two, or a `no-gap` and a minute's wait. The first place wins, quiet or taken; what never gives
way (`GIVES_WAY_TO_A_REQUEST` and `givesWayToARequest` in `station.lineup.ts`) is anything somebody put there
(`pinned`), a production's beat, a talk-over cue, a dedication, somebody else's programme, and every kind
that is due when it is due or is about somebody: a bulletin, a changeover, a welcome, a story. The item
carries `requestId` on `mixedIn`'s rule, which is how the request is recognised when it airs, and a mixed-in
record will not land beside one either. Nothing near enough is refused as `no-gap` rather than pushed down
the order: the request is held and offered again, which beats one that airs an hour after anybody remembers
asking. The requests module only ever posts a record whose audio is already local, so this never holds the
commit pass behind a download.

**A break that gives way is said to have, and is never written again.** Each one is logged and goes to the
feed as `item.skipped` (`DirectorService.reportGivenWay`), because a break that simply never airs reads
as a break the station lost: on 2026-11-06 one between "Ready Steady Go" (an operator's request) and "Make
It Bun Dem" went that way, and finding out why took the segment's claims, the as-run log and
`listener_requests` side by side. A `ready` row is kept rather than failed, on `retireSegments`' rule that
a voiced break is material an operator can put back, and its `removed` line stays in the order as a mark.
That combination is why `BreakPlanner.ripen` reads only the `planned` lines in its window: read with the
rest, the request in front of the removed line made its back-announce stale, so the row went back to
`planned` and was written by the model and spoken a second time for a slot that no longer existed.

**Prepared is not handed, and the transport never hands over past a gap.** A commit PREPARES a record and
leaves it `planned`. It becomes `handed` only when the pusher gives it to Liquidsoap, and with nobody listening
that never happens (`WARM_LEAD` is 0). So an idle station's next record sits prepared and `planned`, and
everything that draws its line at `committedThrough` (a shuffle, a move, an insert, a break placed at the head)
treats it as tail and can put an unprepared item in front of it. The hand-over used to offer the first PREPARED
planned item wherever it sat, and the player airing it made `markAiring` mark every item in front of it
skipped. Measured on 2026-09-11: a playlist shuffled while nobody was listening went, when the next listener
arrived, straight to the playlist's first record, with 19 items written off. `Rundown.ahead` now stops at the
first `planned` item with no prepared form, and `upcoming`, `queuedCount` and the hand-over all read it, so a
stranded item is neither offered nor counted against `COMMIT_LEAD`, and the commit pass prepares the item that
is really next. The pass then drops the stranded item's prepared form (`Rundown.forgetStranded`, run just
before the lead is read), because that form is a snapshot of it as the NEXT record: its measurement, the
claims checked against the order as it stood, and a talk-over cue written for the boundary it has left, which
is marked skipped with it. Kept, it would air in that form whenever its turn came round.

**The other half is that a record nothing will serve comes OUT of the order before its slot**:
`TrackCachePlanner.ripen` answers with the window's unfetchable items — absent from `findForBindings` means
every copy is benched, and a backoff that outlasts the item's own projected slot is a miss rather than a wait
— and `DirectorService.thin` marks them `unavailable`, which splices, reopens any break that promised one, and
moves `remaining()` so a refill is sent. The planner judges a backoff against a slot it projects from item
durations plus `COMMITTED_LEAD_MS`, because the head of the warm window is not the record playing now and the
planner cannot see how much of what is committed is left.

**Both of those judgements apply to a CATALOGUED record only**, guarded on `trackId` exactly as
`toPlayerItems` guards the same question one window later: `findForBindings` joins from `track_sources`, so a
record the catalog has never seen is absent from it for the same reason a benched one is, and reading the two
as one fact marked 125 records of a 519-item order permanently unavailable within eight minutes of a fresh
install. `withLocalAudio` carries the same guard, because with no binding there is no id to fetch and cutting
at one was a wall the order could never get past.

**The price of that guard is that an uncatalogued record is never FETCHED either**, so an order made of
nothing else plays nothing: it goes on air, is consumed without a byte, and the mount falls through to the
bed. `DirectorConsoleService.sourceTracks` therefore refuses a playlist none of whose vetted records carries
a `trackId`, with a 422 that says the playlist is not in the library yet. That is the third refusal there,
beside an empty playlist and one the veto empties, and all three prevent the same thing: a console that
reports the station on air while it airs nothing. It refuses rather than ingesting, because the sync is the
one path into the catalog and only its `origin = 'sync'` bindings are ever benched. And it refuses only when
the catalog was actually READ, since a failed read leaves every record without a `trackId` for a reason
unrelated to the playlist. Hit on 2026-09-19 with a YouTube Music playlist its provider did not list, which
the sync, walking `listPlaylists`, never reached.

**A cold station wakes itself, and says what it is doing.** A commit pass runs on a rundown CHANGE and
nothing else, and off air `WARM_LEAD` is 0 so the change never comes — the pass that would ask for the
bytes is the pass that only runs once they arrive. `WARM_TICK_MS` is the one loop the director has, and
it posts a wake only while `waitingOnAudioSince` stands, so a healthy station pays two comparisons and
a recovered one stops asking without anything turning it off. That wait now means "no RECORD was
committed" at both ends: a segment rides the window for free, so a pass that handed over one break used
to clear a wait every word of which was still true. `TrackCachePlanner` also answers how many records
are actually in flight, which is what splits the one wait into `warmingUp` (working, never a fault) and
`waitingOnAudio` (stuck, escalating). And `warmup` is a segment kind, so a listener who arrives into
the first download hears the station say so — canned from `media/segments/inbox/warmup/` if the operator
recorded one, `WarmUpWriter`'s own phrasings otherwise, one at a time, only with the gate open, and only
while the wait is an ordinary one. It names no record, because the records it covers for are the ones
`thin` may yet remove.

**A show prepared ahead has its opening fetched ahead too, because choosing early is not enough on its
own.** The gate above holds a record until its bytes are here, and `ripen` only looks at the order on
air, so a brief-only show whose records were chosen ten minutes early (see [who owns the running
order](#who-owns-the-running-order)) would still wait on its first download at the boundary.
`TrackCachePlanner.warm` is asked once the set is saved and works on `ripen`'s terms: catalogued records
only, nothing on disk, in flight or backing off, and at most `FETCH_PER_PASS`, nearest first. The cap is
`ripen`'s restraint toward a rate-limited credential, and it also keeps the show on air from queueing
behind the next one's downloads; two is enough because the gate waits on the FIRST record and the
changeover's own passes fetch the rest. It marks nothing unfetchable, since there is no order yet to take
a record out of. It does mark every record it found as wanted (`TrackAudioRepository.markWanted`), on disk
or not, because the sweep's protected set covers only the order on air and a record evicted once and
fetched again keeps the `last_served_at` of its last real serve: without the mark, an opening fetched
early could be the first thing a sweep took.

**A record fetched ahead is measured as it arrives, not when the hourly walk reaches it.** `remeasure`
re-reads a measurement onto a planned item right up to air, but only a measurement that exists, and the
walk (`catalog.analyze`, hourly) used to be the only thing that made one: a record cached in the hour
before its slot could air at its raw level, untrimmed, with nothing in the log to say so. So
`CacheTrackJob` sends `catalog.analyze_track` for the binding once its bytes are here.
`AnalysisService.analyseSource` asks the walk's own question of that one track
(`AnalysisRepository.trackNeedingAnalysisFor` is the walk's statement narrowed to it), so the trusted
version, the failure waits and the audience gate all still decide. Duplicates collapse on the row: the
queue runs one at a time and a second job for a measured record finds nothing due. `AnalysisSlots` holds
the walk and these jobs together to `analysis.concurrency`. With no analyzer in use (none installed, the
chosen one quarantined, or a setting naming one that is not running) the cache job sends nothing. The walk
stays as the backfill for the rest of the library.

## Where a record's audio comes from

**The player fetches every record from the app, and the app is the only thing that fetches a provider.**
`TrackAudioResolver` answers `/playout/audio/{sourceId}` for any binding that is `playable and missing_at is
null` — one URL, on this machine, whether or not the bytes are here yet — and `TrackAudioService.ensure`
behind that route reads the file, a fetch already running, or the provider, in that order.
`deadair.track_audio` says what is on disk under `TRACKS_DIR` for a BINDING (`track_sources.id`, since two
copies of one record within a provider are two files) and the bytes live in a `ContentStore` beside art and
segments.

**There is deliberately no provider link in the resolver chain**: a provider URL is fetchable only from
wherever it was minted for, so a chain that sometimes handed one to the player was deciding, silently and per
deployment, whether the URL worked at all — which is why `SpotifyShimClient` now has ONE address
(`SPOTIFY_SHIM_CONTROL_URL`, with `SPOTIFY_SHIM_URL` kept only as a fallback) and why a signed shim URL is
valid anywhere, the token covering the track id and the expiry rather than the host.

**Every fetched record is KEPT**, and the `playout.trackCache` switch that used to make that optional is gone:
its off state meant the station neither served from the cache nor filled it, which stopped being expressible
once a record may not be committed until its audio is here — a station keeping nothing would have nothing
ready and would never commit. A/B-ing a suspected bad file is done by deleting the file, since `locate` treats
a row whose file is missing as a re-fetch and repairs the row. `TRACKS_DIR` is bounded by
`playout.trackCacheMaxBytes`, which defaults to 0 meaning no cap; `TrackAudioService.sweep()` runs every
fifteen minutes off `SweepTrackCacheJob` and drops least-recently-served copies until it is under, never
touching one that is protected or in flight, and clearing rows before files so a crash leaves an orphaned file
rather than a row pointing at nothing. Four things are load-bearing: over the cap or under the floor **serves
and stores nothing**, because a truncated record airing is worse than an item the player skips; every failure
is a row with a doubling backoff rather than a throw; `attempts` counts CONSECUTIVE failures, which is why
`recordSuccess` resets it (a record fetched forty times and refused four has an intermittent upstream, not a
copy to write off); and de-duplication is an in-process map covering the LOOKUP as well as the download,
because the read that decides whether to fetch is itself a round trip. `TrackCachePlanner.ripen` warms
`CACHE_AHEAD` items past the cursor off the director's commit pass — **before** the commit rather than after
it, which is a reversal: the old ordering was argued from the items handed over this pass being past the
cursor by then, and the window now LEADS the commit lead so that a record's bytes are here several boundaries
before its slot. Two fetches per pass, and it is the only place the backoff is read (a request for bytes
something is waiting on ignores it). `CACHE_AHEAD` lives in `track.audio.service.ts` rather than in the
planner that owns the window, for the reason the analysis pace constants
(`DEFAULT_ANALYSIS_PROVIDER_PACE_MS`, `DEFAULT_ANALYSIS_LOCAL_PACE_MS`) sit in `analysis.settings.ts` rather
than in the walk that reads them: the planner imports the service, and the cycle the other way throws
`Cannot access 'CACHE_AHEAD' before initialization` under Node's ESM loader while loading fine under
vitest.

**Four consecutive failures write off the copy** — `TracksRepository.markBindingMissing` sets
`track_sources.missing_at`, which every reader already excludes on, so one statement takes the binding out of
rotation, binding selection, measurement and the running order. It is a BENCH, not a ban: `upsertTrackSource`
clears the mark on every re-sighting (`resightTrackSources` for a playlist that has not changed), so the hourly `catalog.sync` un-benches a copy the provider still lists
and it gets one more attempt. That is why the column is `missing_at` and not `playable`, which nothing clears
and which would bench a record for good over an outage. A benched copy is a separate question from an evicted
one: eviction reclaims disk from a record that is still perfectly playable, and the sweep is careful never to
take one the station is about to want.

**The track fetcher's own login is a SECOND credential, and its callback is loopback-only.** The plugin's
OAuth link answers the Web API and cannot fetch a record: an access token is minted FOR a client, the client
token the shim presents is the streaming client's, and login5 validates one against the other, so a token from
the operator's own Spotify app is refused however valid each half is (measured: 208 accesspoint
authentications, every login5 exchange refused, the same token answering the Web API throughout). The shim
therefore authorizes ITSELF once and keeps the accesspoint's credential blob — `storedLogin: false` on `GET
:3679/health` IS the diagnosis, and the symptom is a station that lists playlists perfectly while every record
502s and gets benched. The redirect is `http://127.0.0.1:<port>/login` and **cannot be moved**, because the
client id is one this project does not own and cannot register redirect URIs on; loopback with any port is the
whole of the grant. That address is reachable from the operator's browser only where the shim's port is
published on the machine they are sitting at, which is the compose stack and **not** the production container,
whose one published port is the edge's. So the browser landing on a page that cannot load is the EXPECTED
outcome on a real install, and the authorization is finished by relaying the address instead: `POST
/authorize/complete` on the shim, the three `/stream/authorization` routes on the app, and a console card that
says the page will fail before it does. Two things are load-bearing. The address is parsed by the SHIM and
nowhere else, because two readings of one callback is one of them being wrong eventually.

**That same login is also how the station reads a playlist the Web API will not hand over.** Since February
2026 the Web API returns a playlist's items only to the account that OWNS them, while `GET /me/playlists`
returns everything the account FOLLOWS: a friend's playlist, an editorial one, Discover Weekly. The shim is not
a developer app, so `GET /playlist/{id}` there answers those from the client protocol —
`/context-resolve/v1/{uri}` for the uris and one batched extended-metadata read per hundred for the titles —
and `SpotifyPlugin.getPlaylistTracks` falls back to it on a 403, remembering which playlists were refused so a
43-page walk spends one rather than 43. Measured 2026-09-16: 2142 tracks in 1.3s, 45 in 299ms. Three
consequences worth knowing before relying on it. The shim resolves a playlist WHOLE and holds it for two
minutes, because the caller that matters is the hourly `catalog.sync` walking fifty at a time and a resolve per
page would spend the session the station airs on. Every followed playlist is therefore ingested by that sync,
which is the intended answer and the reason hiding one exists (`deadair.hidden_playlists`). And **the advisory
is mostly absent on this path** — `TRACK_V4` omitted `explicit` on 2124 of those 2142 — so a `clean-only`
station draws almost nothing from a playlist read this way, since an unmarked copy is not a clean one.

And **a fetcher that is DOWN and one that was never AUTHORIZED must never be drawn as one state** — both are
"no audio" and only the second is fixed by a consent screen — which is why
`FetcherAuthorizationState.reachable` exists beside `authorized`, why the attention item is raised only for a
fetcher that actually answered, and why that item is a `failure` sitting above the benched copies and failing
fetches it causes.
