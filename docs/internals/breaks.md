# Internals: what the station says

How a break is written: the writers and their floor, the facts underneath a claim, the phrasings, the
rules in the prompt and the checks on the answer. Who is SPEAKING is [`personas.md`](personas.md),
and how the words become audio is [`render.md`](render.md).

Every paragraph here records a measured failure and the fix that was chosen over the obvious one.
Read the ones covering whatever you are about to change. The always-loaded index is
[`CLAUDE.md`](../../CLAUDE.md).

## Who writes a break, and the floor under them

**A kind of break has SEVERAL writers, and the last one is its floor.** `BreakWriterRegistry` is keyed by
`segments.kind` and holds them in registration order, which IS preference order (`director.module.ts`):
`ModelTalkBreakWriter` in front, `TalkBreakWriter` behind it. A writer that declines, answers with whitespace
or throws is the same outcome — ask the next — so the fall-through lives there rather than inside any one
writer, and `llm.breakWriter` being off is just the first one declining early.

**The operator may turn the pair round, and the registry still holds one list.** `llm.breakWriterOrder`
(`writer.order.ts`) is `model` (the default, registration order) or `station`, which moves every binding named
`model` behind the writers with no model in them and keeps each side's own order. It reaches the registry as an
ARGUMENT to `write` and `writersFor`, resolved per break by `WriteBreakJob`, rather than as a field of
`BreakWriteRequest`: no writer reads it, and a field there is something every writer is handed and
`break.freshness.ts` must classify. The retry rule above is unchanged, since it keys on the attempt's fault
rather than on its position. With the station in front, "the floor" is the model, so `BreakFloorWatch` is handed
the same order and stays quiet about a model the operator chose not to rely on. A show can choose its own:
`ScheduleSlot.writerOrder` (migration 0116) and `PutOnAirInput.writerOrder` land on
`StationLineupRules.writerOrder`, the job reads that first and the station setting behind it, and absent is
the station's, on `chartPositions`' argument that it is a rule about the show rather than the persona.

**The floor cannot fail**, which is what makes a slow model cost a better sentence rather than a silent
station. The registry answers with every ATTEMPT rather than only the winner, because a model that declined
and a floor that covered for it are two facts and the second alone reads as a station that never had a model.

**A refusal the model can act on gets ONE more ask, and a refusal about the records does not.**
`readAnswer` still declines rather than re-drafting, and the registry is what asks again: a declined attempt
whose `WriteDetail.fault` is in `RETRYABLE_FAULTS` (`break.retry.ts`) is put back to the same writer once,
with the fault and the refused answer on `BreakWriteRequest.retry`, which `breakPrompt` renders as a third
turn saying which rule was broken and asking for the same break again. Where the check caught particular
wording (the daypart word, the weekday phrase, the year, the figure, the sky, the two subjects) that goes in on its own line
ahead of the refused answer, read back out of the reason by `saidIn`, so the model is not left to guess
which of its words did it. The second attempt is recorded like
any other, so `script_history` keeps both the refusal and the rewrite. What made this worth its generation
is that the floor stopped being an equal substitute: a quarter of this station's talk breaks were landing on
six phrasings, so a character whose model keeps being refused repeats inside an hour. What keeps it safe is
that the substrate faults are excluded — a break about neither record means the model misread what it was
handed, and asking again invites it to invent something that fits — and that the second ask goes through the
same `patienceFor(airsAt)` as the first, so a retry with no time left is refused by the gate and the floor
writes the break exactly as it would have. A year, a figure or a run of lyric the model was never given
(`invented-year`, `invented-figure`, `quoted-lyric`) is retried too, since 2026-10-07: those are one claim
added to an otherwise sound break, the same mistake as `unoffered-weather`, and the fix is to drop it. A
lyric is the one fault whose refused answer is not quoted back, because the answer is the quotation. The
operator's talk direction read out (`read-out-direction`) is retried on the lyric's terms; see "The talk
direction".

**A quiet spell is the station not talking for N records, and it is counted where the planner counts.**
`station_air.breaks_quiet_records` (migration 0114) holds the count. The `quiet` director command sets it,
and `DirectorService.remember` takes one off as each record STARTS, so it only runs down while somebody can
hear it. The operator says it in records and the planner spaces in airtime, and the two meet in
`quiet.spell.ts`: `quietThrough` turns the count into the last index the quiet covers, and `slotsFor` starts
every walk of the station's own talk past it, with the planting lead given its own floor (`nearest`) so it is
measured from what is committed rather than from the end of the quiet. Starting past it rather than
filtering the answer afterwards is the point. A slot claimed inside the quiet and then dropped would still
reset that walk's count, so the first break after the quiet would land an interval late. Started past it,
the walk reads the quiet stretch as airtime with no break, so the first slot is the gap after the last
quiet record, and it is planted and written ahead like any other. Somebody else's programme is still
carried, as with `rotation.breaks` off; the station's introduction to it is not. A requested break is
refused in `takeRequest` with the count in the sentence. Asking for quiet also withdraws the planted tail
(`StationLineup.withdrawBreaks`), and so does every commit pass with `rotation.breaks` off, which used to
stop new breaks and leave the planted ones airing until the tail ran out. The withdrawal SPLICES rather than
marking `removed`: a mark means "this slot is cut, do not refill it" and resets the walk's count where it
sits, which would keep the station quiet for an interval past what was asked.

**The talk-break phrasings are the character's.** A persona's own `templates`, one per line, with the
station's own five (`DEFAULT_TEMPLATES`) behind them, so clearing a character's box restores those rather
than producing a silent DJ, and the way to stop it talking stays `rotation.breaks`. There used to be a
station-wide set in between, `rotation.breakTemplates`, and it was removed once every seeded character
carried its own: the chain read it only for a character with none, which on a stock station is nobody, and
the live station's copy was the five word for word. A stored row under the key is read by nothing. The
OTHER kinds (welcome, jingle, changeover, news, weather, the date) have no per-character phrasings and keep a
station-wide set each: the `phrasings` setting group, which no settings section draws and the Voice page's
Phrasings tab does (`SettingsGroupPage`). Their keys keep the `rotation.` prefix from when they sat at the
bottom of Rotation, so a stored row still answers. `{{next.title}}` resolves through an
explicit map in `break.templates.ts` (which is why `{{next.album}}` and `{{next.year}}` were one row
each), `[[double brackets]]` mark a part dropped when it cannot be filled, and a template with an
unknown placeholder is never used and is logged once, quoted. A phrasing is filled in ONE pass over its
own text, once its chunks are settled, so a value is never read as template: a record titled
`Song {{station.name}}` airs as written rather than as the station's name, and one titled `Song {{station}}`
no longer rules out every phrasing that names it inside a chunk. Only the map's own names count, so
`{{toString}}` is an unknown placeholder like any typo rather than "[object Object]" on air. Two rules are the writer's rather than
the operator's: a placeholder outside an optional chunk that cannot be filled means the phrasing does
not apply, and a phrasing saying nothing about the record just finished is only offered where there
is none.

**A phrasing can say the time three ways, and only one of them is on by default.** `{{clock.rough}}` ("just
after nine") is filled only when `clock.namesTheTime` is on, and it is off, because the projection it is
read from runs ahead of the order by more than its own window. `{{greeting}}` has a hole in the small hours on
purpose. `{{clock.daypart}}` ("this morning", "tonight") covers all twenty-four hours and is filled on every
break that knows when it airs, so it is the one a persona's phrasings can rely on. `{{clock.weekday}}`
("Friday") rides beside it off the same instant, claimed until the station's own midnight (model breaks are told the day too; see "A model break is told the day of the week too"). Every floor that fills any
of them stamps `claimsTime` from `timeClaimIn` over what the chosen script actually SAID, so "this morning"
re-projected past noon is rewritten rather than aired. The almanac's whole-day claim is narrowed the same
way: it used to stamp the day alone, so a phrasing there that also said the hour held a claim a day wide.
The jingle is offered none of them: it is placed an hour ahead and never re-checked against a claim.

**A jingle is a kind with a floor and nothing above it.** `JingleWriter` writes `jingle` out of
`rotation.jingleTemplates` and is the third deterministic writer with no model in front of it, after
`WarmUpWriter` and the story floor's operator prose. A jingle is a fixed line a listener is meant to
recognise, so a model would add variety to the one thing that should not vary, and would spend the model
slot every few records on a sentence the station already knows. Three things differ from the talk-break
floor. It fills `{{station.name}}` and `{{dj.name}}` and nothing else, whatever the request carries: a
jingle is planted by a spacing rule an hour ahead and checked against no claim at hand-over, so naming a
record or saying good morning would be a promise nothing polices. It reads `BreakWriteRequest.pads`, which
every other deterministic writer leaves alone, and ends every jingle on the first pad offered (the least
recently hit), because the argument against an air horn on a schedule is about a presenter talking and
imaging is the one place a station makes the same noise on purpose. That hit is a written row with pads, so
it resets `breaksSincePad` like any other and the talk-break floor reaches for the rack less often while
jingles are on. That is deliberate: the station has one budget for noise, not one per kind. And its
repetition window is the pool minus one, `WarmUpWriter`'s choice, since one listener hears several an hour.

**A jingle the station rendered is not a recording.** "Recordings first" means what an operator dropped in
the inbox (`source = 'library'`, read through `SegmentRepository.listRecordings`), never the station's own
renders. The shelf used to be `listReady`, which answers both, so the first jingles the station wrote became
the recordings every later slot drew: the live station rendered eleven on one day and none after, and a
presenter re-voiced the next day kept airing in the old voice through them, inside other presenters' hours
too, since a shelf draw then knew nothing of who was on.

**A recording can belong to a show, and the shelf draws the show's own first.** An operator scopes a library
recording to slots, to personas, or to both (`deadair.segment_scopes`, `PUT /segments/{id}/scope`), and one
with no scope is the station's and airs on every show, which is every recording made before scoping existed.
Matching is OR: a recording scoped to a slot matches while that slot is on whoever presents it, so a show's
sponsor spot still plays the night a guest host sits in, and one scoped to a persona follows them to any
show. Both shelf reads (`listRecordings` for a kind that yields to recordings, `listReady` for the rest and
for the ident fallback) take the lineup's slot and the presenting persona, never return another show's
recording, and mark the ones that are this show's own; the planner draws from those when there are any and
from the station's otherwise (`ownFirst`), a preference rather than a weighting, because a show's own ident
mixed into a pool of station-wide ones would air a fraction of the time. Music beds follow the same scope and
the same own-first rule through a third read, `listBeds`, though a bed is never drawn as a break: see
[`render.md`](render.md) § "Beds". `segments.show_scoped` is what keeps
a recording whose show was deleted off the air: the cascade takes its scope rows, and without the flag it
would read as unscoped and air everywhere. The slot drawn against is the LINEUP's. A running order is one
broadcast (`putOnAir` builds a new one for the next show), so a break planted an hour ahead still airs on the
show it was planted for and nothing has to project the schedule forward to know whose ident it is.

**A phrasing the station just used is recognised by its OPENING, or failing that by its refrain.**
`recent` is a list of scripts and carries no template identity, so `wasHeard` has to recognise a
phrasing from words that name records the station has since played past. The opening literal does it
for most — it is also the part a listener hears repeating, so two phrasings differing only in their
middle count as one, which is deliberate. A phrasing that BEGINS with a placeholder has no opening,
and eleven of the seeded ones do; those are matched on their refrain, the longest literal they say
outside any optional chunk. Before there was one they fell through to being compared whole, which
essentially never matched, and the failure was not that they escaped the rule: they stayed in the
pool while every phrasing around them dropped out as it was used, so the choice was BIASED towards
them. One audition read four of six breaks off the same phrasing, twice back to back. A phrasing with
neither is still compared whole, which is right for the only shape that reaches it — `{{station.name}}.`
says the same sentence every time. See `break.templates.ts` for the floor a refrain has to clear and
why giving `recent` a template identity instead was not worth what it costs.

**A break is written when its slot comes near, not when it is planted.** Planting stays eager and runs to the
end of the order, because the position is what keeps the spacing stable; `BreakPlanner.ripen` asks for the
WORDS only within `WRITE_AHEAD` items of the cursor. That is the difference between an hour of forward
planning and an hour of model and speech work an operator edit can throw away. Sending is free because the job
claims the row first, so the director re-offers whatever is still `planned` on every boundary and a lost job
heals itself — and an off-air station writes nothing at all. Note the ordering trap it was built around: the
running order is written through a THROTTLE, so a job can pick up a break the persisted row does not hold yet;
the neighbours are therefore read before the claim, and absent-from-the-order means early rather than
has-no-neighbours.

**A break nothing could write stays failed until the operator asks again.** `ripen` never re-offers a `failed`
row with no words on it, because the usual reason is that nothing true could be said about those two records.
An operator who has since edited the phrasings or switched the model on has changed exactly that, so
`POST /director/air/items/{itemId}/rewrite` posts a `rewrite` edit and `DirectorService.rewrite` sends the row
back to `planned` through `SegmentRepository.reopenForRewrite`, the one reopen that admits `failed` (and clears
its error). The item stays where it is, and `ripen` asks for the words once its slot is inside the window. It
works on any break the station wrote and has not handed over, ready ones included, and refuses a recording, a
carried programme, a production's turn on `recast`'s argument, a kind no writer claims, and a row whose job
holds it. There is deliberately no route for last night's failures: a break written now about two records that
have already aired has nowhere true to go.

**That rule has exactly one exception, and reading it as absolute cost every welcome the station ever tried to
give.** An `interrupt` or `next` REQUEST is rendered before it is injected, so `BreakPlanner.prepareRequested`
gives its segment no position on purpose and `DirectorService.injectReady` finds it one once the audio exists
— for which absent-from-the-order means neither early nor has-no-neighbours but not placed yet.
`WriteBreakJob` therefore asks whether a request is behind the segment before it defers, and `injectReady`
carries the re-offer that `ripen` cannot, since `ripen` walks the order and this break is deliberately outside
it.

**A rendered break never lands beside another one.** `injectRequested` takes the first record at or after
the head that has no break directly in front of it (`landingFor`), and `slotFor` checks the same pair for a
routine request. Both used to check only the item they landed in front of, so they walked past a planted
talk break and took the record right behind it: a welcome aired as talk break, welcome, record. The planted
path (`placementsFor`) already checked both neighbours; this is the same rule on the other road.

**A jingle the listener is about to hear IS their welcome.** A rendered welcome lands where `landingFor`
says, so anything before that record is what a new listener hears first. When a
jingle is in that stretch (still to come, with the player, or airing), `DirectorService.takeRequest` declines
the welcome before writing anything down (`BreakPlanner.greetedAlready`), because the station saying its own
name twice in a row is worse than once. Nothing is removed: the decline is not an acceptance, so it spends no
cooldown and the next arrival is judged afresh. A cut or skipped jingle greets nobody, and an ident does not
count, which leaves the welcome exactly as it was on a station with jingles off. Merging the two kinds was
considered and refused: the writer registry is keyed by kind, so `ModelWelcomeWriter` would have written
every spaced jingle.

**A change of programme is marked AFTER the boundary, not before it, and that is what makes it cheap.**
`DirectorConsoleService.putOnAir` reads the outgoing order, posts the command, and only then asks for a
`changeover` with urgency `next`, and only when the schedule made the change (`onSlot` or `bySchedule`;
an operator's own takeover stays silent). It rides the welcome's road from there: rendered first, then
placed in front of the first record at or after the head, which is the new show's first record, so it
airs between the record that was on when the clock changed over and the one that opens the next show.
The obvious design was a sign-off planted in the outgoing order ahead of its last record, and it needs
three things this tree has refused on purpose: an order that knows where its block ENDS (the binding
carries only `slotId`), a projection of the last record that is only a lower bound, and the schedule
saying WHEN, which is the director's alone. **Anchoring the handover to a forecast final record is a
known failure, with four shapes, and every one comes from the forecast:** when the record predicted to be
last is not the one that airs last (a request, a skip, a long record straddling the hour), the handover
waits for an anchor that never starts and does not air at all; when the anchor is picked early, the
handover airs that early, by hours in the worst case; when the process restarts between arming and airing,
the armed state is lost or held forever; and a picker looking ahead to fill up to the boundary crosses into
the next show's music several records before the clock does. Marking the change after the clock has
changed has none of these, at the cost of the late start a long outgoing record gives (see the overrun cap
in `changeover.overrun.ts`). A proposal for an outgoing sign-off has to answer all four first. Being in the
new broadcast also means it needs no exemption
from any sweep a changeover runs: its request carries the new `broadcastId`, so `injectReady` does not
expire it; it is written under the incoming host, so `SegmentRepository.recast` never reads it as out
of character; and `retireSegments` only touches the outgoing items. Whether the outgoing host is
somebody else is decided once, in `ChangeoverSource`, by comparing both sides through
`PersonaRepository.presenting`, so a host carrying on into their own next show is never thanked. A
changeover counts as a welcome's greeting the way a jingle does, and because it has no position until
its audio exists, one still being written is found in the request table rather than the order. **The
known limit is the welcome's:** a changeover landing in the last seconds of a record is not ready at its
slot, `toPlayerItems` skips it, and the new show starts unannounced. Silence on one boundary beats a
late greeting.

## Talking up to the post

**A link that fits inside the next record's intro is said over it, ending just before the first sung
word, and is decided at HAND-OVER rather than when the break is planted.** `breaks.talkUp`, off. A
planted break is put in the order first and written and spoken afterwards, so at planting its length
is not a fact; at hand-over it is audio and `segments.duration_ms` is. So `DirectorService.toPlayerItems`
asks `talkUpRunways` for the runway of the record DIRECTLY after each ready talk link
(`StationLineup.trackRightAfter`, which refuses a link with a jingle between it and its record, or the
link would talk over the record after the jingle), and `talkUpAt` (`director/talk.up.ts`) answers
where in that record to start, or nothing. Nothing is a link in the gap, exactly as before: an
instrumental, a record with no timed lyrics, a runway under 2.5s, a link that does not fit. **A link is
never trimmed or rendered again to make it fit**; it simply airs where it always did. A link laid over a music
bed is never a candidate, for this or for the talk-out below, and its writer is offered neither budget: a
record is a bed already (`render.md` § "Beds").

**A talked-up link waiting for its record is the same cue when it comes round again.** A link in front
of a record that is not in the batch has nothing to ride on yet, so the hand-over holds it
(`pendingVoice`) for the next pass, exactly as it holds a planted talk-over. The first talk-up the live
station decided then came round a second time, already marked `over`, and the "two talk-overs in a
row" rule read the held cue and itself as a pair and marked it skipped as its own predecessor. It
aired anyway, because the loop then held the same cue again and it rode its record (on air 2s into
"Zombie", 29s long, ending 18s before the first sung word), but the running order recorded a link a
listener heard as one they never did. The rule now drops only a DIFFERENT held cue.

**`segments.duration_ms` is the analyzer's decode, and for a while it was nobody's.** A speech engine
answers with a stream and no length, so a spoken link reached the director with none, and
`talkUpRunways` skips a link it cannot measure. The feature went live and talked up nothing: of
thousands of segments only the stitched call-ins had a length. `RenderSegmentJob.measure` now writes
the decoded length beside the loudness (`recordDuration`), from a measurement of the WHOLE file
only, since a truncated download is a confident and shorter length. A link handed over in the second
or so before it is measured has none yet and airs in the gap, which is the fail-open anyway.

**The post is the first sung line, moved onto the timeline the record AIRS on.** The lyric's timings
count from the top of the file and the record airs from its measured cue-in, so an 8s first line on a
record with 6s of leading silence is 2s of runway on air. `lyrics/vocal.runway.ts` is the one place
that shift is made, and both readers (this and the writer's budget) go through it: a comparable
station had three call sites spelling it three ways, and the prompt and the timing then disagreed
about one clip. `talkUpAt` then ends the link `breaks.talkUpSafetyMs` before the post, counts the
duck's ramp after the last word as part of the link (`playout.duckFadeMs`, 300ms unless set, read once per
pass and carried on the cue to the arm so the mixer fires it on the same ramp), allows `CUE_CLOCK_LAG_MS` (two ticks) for a
cue firing late, and on an intro of 18s or more
starts two seconds in rather than hanging silent until the post. The allowance was a RATIO until the cue
clock was fixed: `on_air_elapsed` added a fixed tick per run and ran 3.5% slow, and now adds the time
that actually passed (see its note in `radio.liq`), so the lag is the same 6s in as 170s in. That fix is
what makes a cue timed against the END of a record possible at all.

**The clock starts where the listener starts hearing the record, which is the cross's output and not the
queue.** It used to be zeroed in the queue's `on_track`, and every offline check found the two in the same
frame. On air they drifted apart over a session, measured from the station's own logs on 2026-11-05: 0s
after a restart, 12s two hours later. A link timed correctly 2s into "Back In Black" was heard over the last
lines of "Gloryhole", the record before it, because the clock had started 12s before Back In Black could be
heard. `playout_note_heard` zeroes it where a record's metadata leaves the cross, and the cue waits for that
record there too. The app's own figures (`startedAt`, the reading's `remainingMs`) still come from the queue
and run ahead by the same lead; nothing times a cue against them. The drift itself had a cause, found on
2026-11-16: the stdlib `normalize` below `cross` carried a zero-length `delay_line` that let the crossfade
read the queue faster than real time at every blend, so the lead grew by about a blend's length each time
(2 min 20 s by 2026-11-15). The follower is now `playout_follow` without it, and the lead holds at the
buffer `cross` keeps; see `stream/README.md` on the level follower. The cue still starts at the cross's
output, which is where the listener is either way.

**The window has a start as well as an end: the record before may still be singing under the intro.**
The talk-up's clock starts as the blend BEGINS, so for the length of the blend the outgoing record's last
seconds play under the one the link rides. Measured on air: "Bad Medicine" blended 12s into the next
record with its last line running 6.8s into it, and a link timed only against the next record's post
started at 5.8s, over the end of the chorus. So the hand-over finds the record directly before the link
(`StationLineup.trackRightBefore`, which passes a cue already riding the next record and finds nothing
past a talk-out, since that record joins hard), sizes the overlap with the same `blendFor` the pusher
stamps, and `outgoingClearMs` turns the outgoing record's vocal end into a time on the incoming one's
clock, plus `breaks.talkUpSafetyMs`. `talkUpAt` starts the link no earlier than that, plus the duck's
ramp because `radio.liq` starts the voice that far ahead of the cue. A link that then no longer fits airs
in the gap. An outgoing record whose singing is unknown is read as sung to its end, so the link waits out
the whole blend; an instrumental needs nothing. The talk-out asks the same question before leaving a
link to the talk-up, or a link the talk-up refuses would air in the gap instead of over that record's end.
The writer's word budget does not take this off: it stays advice, and a link it overestimated airs in the
gap.

**The writer is told the intro's length as an offer, never as a tighter ceiling.** `BreakRequestBuilder.talkUp`
reads the next record's runway through the same `runwayFor`, and `talkUpBudget` turns it into a word
count at `WORDS_PER_SECOND` after the same safety, ramp and clock allowances; `breakPrompt` says the
record has an intro before the singing and that a link of that many words or fewer goes out over it,
and that a longer one is fine. **It gives the word count and never the seconds**, and says the timing
is not something to talk about: told "the singing starts about 5 seconds in", models opened breaks with
"Five seconds left!" and "Seven seconds of that music…" in the first week of 2026-11. Only inside the band where a runway binds (2.5s to 18s): past it any
link fits, and below it a link airs in the gap, where it clashes with nothing, so there is nothing
worth saying. A station that always talks over a record's head needs a "the vocal starts at once,
say nothing" warning and a hard trim; this one does not, because the hand-over decides on the real
length and a link that ran long simply airs where it always did. `talkUp` is `not-spoken` in
`break.freshness.ts` for the same reason.

**A talked-up link BECOMES a talk-over on the order**, `over` and all (`StationLineup.handOverTalkingUp`),
rather than only being handled as one by the director. `markAiring` reads that field to know that a
handed cue in front of the record now starting has not been missed; a link carried as a cue without it
was swept as skipped the moment its own record began.

The markers come from the record's timed lyrics, or from an operator's correction on the record's
page, which wins until it is cleared. No audio is cut or joined for any of this: the mixer does exactly
what it does for an interrupting talk-over ([`playout.md`](playout.md) § "What decides a blend").

## Talking over the end of a record

**A link that fits between the last sung word of the record before it and that record's end is said
over its outro, and that record does not blend into the next.** `breaks.talkOut`, off (`talk.out.ts`).
The talk-up's mirror and decided the same way, at hand-over, on the clip's real length, failing open link
by link. Three things differ, and each was a choice.

**It is decided at the RECORD's hand-over, not the link's.** The cue rides the record before it, and that
record goes to the player first, usually a record ahead of when the link would be taken from the order.
So `DirectorService.talkOutCues` asks, for each record in the batch, whether `segmentRightAfter` is a
ready, measured talk link whose claims hold with this record behind it and the next in front, and
`handOverTalkingOut` makes it a cue then, `over: { atMs, endOf: true }`. The loop skips that link when it
reaches it, since read as an ordinary talk-over it would ride the record AFTER it. Two links are left
where they were: one that fits the next record's intro while the talk-up is on (the talk-up was here
first, so switching this on changes nothing it already does), and one with a `claimsTime`, which would
air a record earlier than anything checked it for.

**The talk-over owns the boundary.** `annotate.ts` stamps a hard join on a record whose voice is
`endOf`, whatever `blendFor` would say, and the link ends at the record's measured `cue_out`. Ending
it before the blend instead keeps the mix and puts the cue's timing against the cross buffer, which
`radio.liq`'s note on `on_air_elapsed` records an earlier version getting wrong. It was measured
possible only once that clock stopped running 3.5% slow: a cue due 170s in landed three seconds late.

**The tail runs from the last sung word, and an unknown end is no tail.** `tailFor` needs both the
markers' `endMs` and a measured `cueOutMs`, shifted onto the aired timeline as `runwayFor` does the
onset, and the link may not start inside `breaks.talkUpSafetyMs` of that last word. An operator's
correction of the post alone answers `endMs == onsetMs`, which is read as nothing known about the
outro rather than a tail the length of the record. An instrumental airs its link in the gap, as for
the talk-up: "nothing sung" is a claim, and talking over a record somebody mislabelled is talking over
the singing.

**The writer is told the tail's length as an offer, on the talk-up's terms.** `BreakRequestBuilder.talkOut`
reads the previous record's tail through the same `tailFor` and `talkOutBudget` turns it into words after
the same room, ramp and lag; `breakPrompt` says the record runs on after its last sung line and that a
link of that many words can go out over that ending, again with no seconds and the same "not something
to talk about" (a break written to the old wording opened "Nine seconds of that Judas Priest track is
tailing off"). Only between the floor and the
ceiling, `not-spoken` in `break.freshness.ts`, and never a tighter ceiling: a link offered both endings is
said over one of them or in the gap, never stretched to cover both.

**A cue on an end that is reclaimed becomes an ordinary link again.** `StationLineup.reclaim` drops its
`over`, since a retract or a restart offering it again as a cue would read it as riding the next record
at an offset measured into the previous one.

**A cue on an end is still to come when the queue says the next record has started.** `markAiring` runs
at the QUEUE's boundary, and the cue fires on the clock of the record being HEARD, which starts the length
of the cross's buffer later (see "The clock starts where the listener starts hearing the record" above).
So the outgoing record's last seconds, and the link riding them, are still to be heard when the next record
is reported starting, and `markAiring` leaves a `handed` cue on the end of the record ending at that
boundary alone, for the mixer's reading to settle. That reading names the cue's own record in `voiceItem`,
because `onAir` already names the next one by the time the cue fires, and `Rundown.settleVoice` matched on
`onAir` alone, so no talk-out could be settled at all. Both were measured together on 2026-11-06: a link
spoken over "Ghosts 'n' Stuff" at 07:44:04 had been recorded as passed over at 07:43:54. A cue nothing
settles is swept at the NEXT boundary, when its record is no longer the one ending, which is the old rule
one record later.

## What a record is about, and the words it never says

**The writer of a link is shown a sentence about each record and never its lyric**, with
`breaks.aboutTheRecord` on (off, and useful only with `lyrics.subjects` on too). The sentence is the
station's own: a model writes it once per record from the lyric and, where the station can search, the
web (`lyrics/lyric.subject.ts`), and it is refused before it is stored if it shares six words in a row
with the lyric. `BreakRequestBuilder.aboutTheRecords` stamps it on `BreakTrack.about` for a talk link, and
`describe` renders it behind `withFacts` as "What it is about", beside a line asking for no quoting.
A writer cannot quote a line it was never shown, which is why the subject travels and the lyric does not.

**A record is told what it is about once: on its way in.** The record just finished is shown no subject
when a talk break already introduced it by name (`SegmentRepository.introduced`, read off
`claims_item_id`, so a break counts only when its words named the record). Shown it again, the back
announcement said the same thing in other words. On 2026-11-11 Tiffani brought Tainted Love in as "about
needing to get away from a relationship that is totally messed up" and took it out nine minutes later as
"about needing to run away from a relationship that is totally dysfunctional", and the repeat guard passed
it, since `repeatOf` matches a run of words and a reworded idea shares none. Its lyric still reaches the
guard. A back announcement written before the intro has been written still sees the subject, since there
is no stamp yet to read; both are usually written well ahead, intro first.

**A signed-in app can read the words, and that changes nothing above.** Since 2026-10-10
`LyricsReadService` serves them read-only: `/catalog/tracks/{id}/lyrics` (the source the station believes,
in `lyrics.providerOrder`, timed lines before plain, one source's fields never mixed with another's),
`/catalog/tracks/{id}/lyrics/sources`, and `/nowplaying/lyrics` with the record's `startedAt` and the
cues the player was handed (`playedCues` in `playout/annotate.ts`). The decoder's `remainingMs` counts
down to the cue-out, so a client's position in the file is `(cueOutMs ?? durationMs) - remainingMs`,
read off the playhead it already projects and never off the wall clock since `startedAt`. All three
are `platform.view` and `mcp: exclude`: a model that can read a lyric can recite it, so the MCP surface is
the one reader treated like a writer here. This reverses the "never on the wire" rule that migration 0063's
comment and [track-lyrics](https://github.com/robert-dean/deadair/discussions/47) state; the migration is
left as written because an applied one is never edited. `wordsForServing` is the only repository read
behind the routes, so `textForDerivation` stays the greppable list of everything that turns the words
into something the station says.

**A sentence written before the record's lyric arrived is written again once it has.** "Once per record"
was literal at first, and the first live pass ran a quarter of an hour before the first lyrics pass,
with the search returning nothing: fifteen of seventeen subjects came from the model's memory, one
of them turning "Stairway to Heaven" upside down, and nothing would ever have replaced them.
`subject_from_words` (and `moods_from_words` for the mood walk, on the same terms) records whether
the model had the lyric, and the walk treats a row judged without it as stale once a lyric exists.
A record no source has a lyric for keeps what it was given, so an instrumental is judged once.

**The sentence is written to be said on air, and a clean station is not shown an explicit record's.**
A presenter may paraphrase the subject, and the first live pass described a sex act in one and cocaine
use in another, accurately, on a station whose policy (`rotation.advisory`, `prefer-explicit` by
default) plays both records. So the subject prompt asks for the subject NAMED the way a presenter
would name it and never the act described, whatever the policy. And where `speaksClean` holds, which
is both non-default policies, `subjectsForTracks` withholds the subject of any record with a copy
marked explicit: any copy rather than the airing one, because a clean edit is the same song, and a
writer told to keep it clean should not be shown an explicit subject in the same prompt. The lyric
lines still reach the guard either way.

**And the answer is guarded against the lyric anyway, because a model can know a chorus by heart.** The
same read hands the records' lines to `BreakWriteRequest.lyricLines`, which nothing renders and the
freshness table calls `not-spoken`, and the talk writer passes them to `AnswerGuard.lyrics`.
`quotedLyricIn` refuses a script sharing six words in a row with one (`runOf`, so a line shorter than
that is never matched whole: a title is often a line of its own lyric, and naming the record is the
job). It reads the script with the record names taken out (`withoutRecordNames`), because a title of
six words or more that is sung in its chorus, "Can't Get You out of My Head", was refused for being
back-announced; a script that carries on past the title into the line still shares the rest of it. It sits in `readAnswer` and `writeDecline` in the same place, after the factual checks, and the
`quoted-lyric` reason it stores never carries the words that matched, since `script_history.reason`
would then be a second copy of the text. The subject and the guard are read together and fail
together, so a break is never shown a subject it is not also guarded against quoting from.

## A claim needs its evidence

**A FACT is a claim with its evidence attached, and it is not a plugin's payload.** `deadair.facts` holds one
sentence each, extracted by the host out of prose a plugin handed over, with the span of that prose that
supports it. `source_url` and `source_quote` are `not null` because a claim with no source must not be
EXPRESSIBLE: what a nullable column there produces is a DJ saying something specific, checkable and untrue in
exactly the voice it uses for the things that are true. The split that makes it work is **a plugin fetches,
the host thinks** — `plugins/wikipedia` resolves a record by its MusicBrainz id through Wikidata and hands
over the article verbatim as a `SourceDocument`, composing no sentence of its own, because only the host can
check a claim against the text it came from and there is deliberately no `llm` capability on `PluginHost`.
Documents are stored and never sent (`forTheWire`), so a better extraction later costs the upstream nothing.

**The floor needs no model**: an article's opening sentence IS a sourced speakable claim and the quote is the
same span, so `fact.lead.ts` fills the store whether or not a model exists, and `fact.model.ts` — off by
default — only adds what a lead sentence cannot carry. Its second call is the whole defence and is a SEPARATE
conversation that has never seen the article, because a model asked to check its own list in the same breath
approves it. `fact_extractions` exists because plenty of articles yield nothing, and without a mark saying so
the pass cannot tell one of those from an article it has never opened. On air the claims **top up** rather
than mix: they fill what they can and the provider `facts` take the rest, since pooling them would put a
template line in front of a sourced one at random. Their variety comes from different places, which is why — a
claim's is the cooldown applied inside the query, a provider fact's is `chooseFacts`'s `rotate`. The stamp is
at SELECTION, so a break dropped before its slot still rests its facts; that inaccuracy is bought deliberately
against a `segment_events` reader.

**How much of that a break is handed is the one thing about it a persona can move.** Two facts per record, in
preference order, is the ordinary budget and the notes paragraph calls them optional. A persona carrying
`trivia: 'keen'` is handed four, one each about the recording, its record and its artist before a second about
any, and a notes paragraph that asks for the story they tell. Spreading gives up the rule that a claim outranks
a provider line ACROSS levels (within a level it still does), which is the trade a keen presenter is asking for:
a note about each thing rather than the best two about the take. A persona at `trivia: 'always'` is handed exactly one for the whole break, chosen in code
(`factForBreak`) and asked for outright, and one at `sometimes` is treated that way on about a third of links
and as `never` on the rest. A persona at `trivia: 'never'` is handed none:
the facts are read unstamped, so nothing rests, and withheld before the prompt. `personas.md` § "How much
rope" has the rest.

**Whether a break said the fact it was asked for is MEASURED, and nothing refuses over it yet.**
`script_history.fact_used` is set on every attempt that produced words under a presenter handed one fact
(`always`, or a `sometimes` link that drew one), by the station's own read-back, `mentionsFact`
(`fact.mentions.ts`): the script counts as having said the fact when it carries one of the fact's names or
digit figures, the records' own titles and artists excluded since a link names those anyway. Null everywhere
else, and null for a fact with nothing distinctive to look for, because a guess there would be a number about
the guess. It undercounts: a figure said in words ("nineteen seventy-two") reads as not said. A refusal that
asks again (a `missing-fact` fault in `RETRYABLE_FAULTS`) is the obvious next step and is deliberately not
built until this rate has been read on air, on the `invented-chart` argument above: a check that refuses
needs its false-refusal rate known first. The rate, per presenter, over a week:

```sql
select persona_key, count(*) filter (where fact_used) as said, count(*) filter (where not fact_used) as skipped
from deadair.script_history
where fact_used is not null and outcome = 'written' and created_at > now() - interval '7 days'
group by persona_key;
```

**A written break keeps the claims it was handed, and which of them it said.** `deadair.segment_facts`
(migration `0124`) holds one row per stored claim a break's writer was shown, keyed on the SEGMENT because
that is what airs, with the claim, its URL, its quote and its provider COPIED off `deadair.facts`: a fact
goes with its record and the record of what a break was handed must not. `told` is `mentionsFact`'s
read-back against the finished script, never the model's word for it, and a claim the read-back cannot
judge counts as not said, so a source shown as the thing the host said errs towards absent. Provider lines
are never kept, having no source. `WriteBreakJob.keepSources` writes it where `spend` writes a telling, only
once `writeScript` has won and on every write including one handed nothing, so a rewrite takes the last
write's sources with it; a break the floor wrote and a presenter at `never` keep none. It is what the
console shows under "What it said" and on the desk while a break airs. Listener apps do not read it yet.

**A break's forward claim is checked before it airs.** "Coming up, X" is a statement about the future
baked into audio that cannot be re-cut, so `segments.claims_item_id` records the lineup LINE the
words named, and `toPlayerItems` drops the break when that is no longer what plays next. The next
record is offered to a writer only when it is the adjacent line, since a promise made across an
intervening segment is the least trustworthy kind. Silence on one boundary beats a wrong fact.

**The claim is the line the writer was SHOWN, not a reading of what the words named.** A model writer
stamps `claimsNext` whenever it was given a next record, so a script that names some other record is
stamped with the right line and passes both checks. Reported from a German station whose news and
weather breaks kept naming a record that had left the order, ahead of a different one, rewrites
included. Three things answer it. A break is never shown its own earlier attempts as "you said these
recently" (`BreakRequestBuilder.memory` passes the segment being written, and the history reads leave
it out). A bulletin is asked to hand back "to the music" rather than to "the record coming up", which it
may not have been shown. And news, weather and the welcome are REFUSED for handing over to a record
an earlier break was about (`unshown-record`): `BreakWriteRequest.lately` is every neighbour the last
hour's written attempts were shown (`ScriptHistoryRepository.recordsAround`), less this break's own
records and their artists, less any record its own stories name (`unshownGuard`), and
`unshownRecordIn` counts a record as named only when the script carries its title AND its artist. That
strictness is the point: a weather break saying "rain" is not naming a record called "Rain", and a
nickname is not the failure being caught. It reads names rather than phrases, so it works in any
language. A talk break is not asked, since it is shown what the show played and may refer back to it.

**There are three dimensions of that, and they are one argument read three ways.** A break naming the
next RECORD is overtaken by an edit (`claims_item_id`); one naming the TIME is overtaken by the clock
(`claims_time_from`/`until`); one reporting a MEASUREMENT is overtaken by the world
(`claims_reading_until`). `brokenClaim` is the single expression all three are read through, because
`BreakPlanner.ripen` asks in the write-ahead window where the answer is worth a rewrite and
`toPlayerItems` asks at hand-over where it costs the break, and two readings that could disagree
would be two bugs waiting. The shapes differ where the questions do: a time claim has two ends and
reports which one it fell off, because "just after nine" is wrong at ten to as well as at half past,
and a reading has ONE end and no direction because an observation has no not-true-yet. That asymmetry
is also which claims are worth rewriting — an early time claim re-derives the same phrasing from the
same `airs_at` and loops (it cost seven bulletins in two hours on 24 August), where a reading claim
sends the writer back to the service for a genuinely new observation.

**A LATE time claim was the same loop, and it needed the other half of the fix rather than the same
exclusion.** "The slot has drifted past the phrasing, so a rewrite fixes it" was true of the intent
and false of the code: `airs_at` was stamped once at planting and never revised, so every rewrite
re-derived the same words, re-stamped the same closed window, and was reopened on the next boundary
until the slot arrived — at which point the reopen landed in the same pass as the hand-over and the
break was dropped for still being `planned`. Measured on 30 August: 234 reopens in seven days against
94 for a record genuinely leaving the order, 64 breaks written three or more times, one written
twelve, 76 passed over at their slot. `BreakPlanner.reproject` moves `airs_at` to where the order now
projects the break on every boundary, so the second attempt is derived from a different moment than
the first and the verdict lands on `early` — which is already excluded, and is therefore where this
terminates. **The two halves are one guard**: stop refreshing the projection and the exclusion is all
that is left. It surfaced when it did because talk breaks had no `airs_at` until they were given one,
which turned a latent bug in the bulletin path into the station's ordinary case.

**And which substrates need a claim at all is declared, in a table the compiler checks.**
`SUBSTRATE_FRESHNESS` in `break.freshness.ts` maps every field of `BreakWriteRequest` to what keeps
it true between the writing and the slot, so adding a field fails `tsc` until somebody answers. It
exists because weather did not: a whole capability shipped months after `break.claims.ts`, inherited
none of it, and **nothing in the tree failed when nobody asked**. The vocabulary's most important
value is `perishable`, which admits there is no guard — a list offering only guards pushes somebody
toward the nearest one that almost fits, which is how a table like that becomes a lie.
`StationTool.freshness` asks the same question of the tool loop, which the table cannot see, and the
three `perishable` answers there (`get_weather`, `read_news`, `search_web`) are exposure DEFERRED
rather than avoided: every break writer passes `tools: false` today, so no tool answer reaches air.

**A chart position is shown as the reason a record is on, and it is the one chart claim a break may make.**
A record a chart named carries a `ChartPlacing` from `chartPicks` through `PickResolver` and the running
order to `BreakTrack.chart` (see `programming.md`), and `describe` shows it as `- Chart: it is here because
it is number 7 on Top 100`, with the peak and the run only where the source gave them. Phrased as the reason
rather than as a `Rank:` field because a model files a bare field with the year as trivia it may skip, and on
a countdown the position is the content. The "knows nothing beyond what is listed" paragraph forbids "chart
placings beyond any listed above" rather than chart placings outright, or the prompt argues with its own
listing. No "this week": the edition's date is not something the station holds. Where the source gave last
week's position, the line says how the record moved from the two positions alone ("up from number 12 on the
chart before"), never the distance, which would be a figure the placing does not carry and the answer guard
would refuse. On the station's own chart it also says why the record is there, from what it did here: how many
times it aired and was asked for "in the time this chart covers" (the favourites cover a year), and whether
the station likes it, a zero left out. Those counts are true by construction and are the countdown host's best
material, and `withoutShownFigures` counts them, and last week's position, as figures the break was shown. There is no guard behind it
yet: an invented position for a record that has none is refused by the prompt alone, as it was before this
existed, and an `invented-chart` check wants measuring against `script_history` before it refuses anything,
since "number one" is also something a presenter says about a fan. The floor reaches it through
`{{next.chart.rank}}` and `{{next.chart.name}}` (and the `previous.` pair), outside `SPOKEN_VALUES`, so a
countdown phrasing is `[[At number {{next.chart.rank}}, ]]{{next.title}}` and simply says less for a record no
chart named. Whether a show says its positions at all is the show's `chartPositions`, not the persona's.

**On a chart show the position of the record coming up is ASKED for, not merely shown.** Shown only as the
`- Chart:` line, it never reached air: every model-written break of the US countdown on 2026-10-23 carried
the rank and none said it, because the countdown host's sheet tells the story first and names the record last,
and the keen notes paragraph filed a chart position under "worth saying when it is part of the story". So
`userPrompt` now adds one sentence whenever `next.chart` is shown, giving the number and asking for "at number
N" as the record is brought in, exactly that number. Only the record coming up: the one behind it was announced
on its way in. The countdown seed's quirk says the same, and its floor carries one back-announce phrasing that
needs `{{next.chart.rank}}` outright, since mid-order the floor offers only phrasings that back-announce and an
intro-only one with an optional rank never fires there.

**A deep cut rides the same path and is said the same way: as why the record is on.** `CatalogSetGenerator`
names a pick `deepCut` when the deep-cut lean drew it (`programming.md`), `PickResolver` copies it beside
`chart` as the other field taken from the pick, and `describe` shows `- Deep cut: an album track this station
has not played in months` behind `withFacts`. "In months" rather than a figure, because the claim the lean
can actually back is "not inside the 120 days of history the rotation reads", and a number would invite the model to state
one. No switch of its own and no floor variable: it is material, and the floor says nothing it was not
built to.

**A collection is not where a record came from, so its name is not handed over.** A record keeps the album it
was first ingested from, and nothing marks a compilation: no provider sends a release type, and an album row
belongs to the lead of the track that created it, so there is no album-level artist either and a
various-artists release is one row per artist under one `name_key`. `WriteBreakJob.withoutCollections` takes
`album` off a neighbour on the evidence there is (`collection.album.ts`): the title says so, the record's own
credit is "Various Artists", or the catalog holds a title of two words or more that is not a live album under
three different artists (`CandidatesRepository.albumTitlesAcrossArtists`). The field comes off rather than
being blanked, so `describe` prints no line and `{{next.album}}` behaves as for any record with no album: a
`[[chunk]]` drops, and a phrasing that needs it outright does not apply. It happens once, in the job, so the
prompt, the floor and `permittedYears` all see the same record, and a year inside a hidden album's title is
then not permitted, because it was not shown. Misses are the side to err on, and the three-artist reading is
not calibrated against a real catalog. The `year` is not touched: a record first met on a compilation can
still carry that release's date.

**An upcoming show is the one claim on air that sends a listener somewhere, so it is checked at both ends.**
`BreakTrack.concert` is set by `WriteBreakJob.withConcert` on a talk break, only when the show asked for it
(`schedule_slots.concerts`, absent is no, because a date is a request per artist to somebody else's service).
The record coming up is asked before the one behind it and a break carries one show at most. It is not stored
with the facts: `ConcertService` asks the `concerts` capability per break, the plugin caches for hours, and a
date is true only until its night. The plugin matches the artist exactly, since a keyword search returns tribute
acts, and leaves out anything cancelled, postponed or undated. `concertWindow` starts TOMORROW on the station's
calendar, which is the claim's whole freshness: the writer's words cannot be re-cut, and a date that is at least
tomorrow when written cannot pass inside the write-ahead. A show called off afterwards is the exposure left, as
large as the cache plus the write-ahead. `describe` shows it as material, offered rather than asked for.
`invented-concert` holds the answer to it: with no show handed, a sentence using show words ("tickets", "tour
dates", "next show") is refused, and with one handed, a sentence about it must carry that date and no other.
The words were measured on 2026-10-31 against 3,230 written breaks of the previous thirty days, of which one
said "on tour", which is why that phrase is left out, and none used the others. English only, and retryable on
`invented-home`'s argument, since the fix is a deletion.

**A festival show's talk breaks may talk about its festival, from the row and from nothing else.** A show
built around a festival (`director.md`) has `StationLineupRules.festivalId`, and `WriteBreakJob.festivalFor`
reads it through `FestivalBill` after the claim, because it is judged at the instant the break will be HEARD
(`segment.airsAt`, now for a break with no slot), as the occasion is. A talk break alone, as with a concert.
`breakFestivalOf` (`break.festival.ts`) hands `BreakWriteRequest.festival` only while the festival is still
to come or on at that instant, on the station's calendar: a festival over by the slot is handed nothing,
since "it's this weekend" about last weekend is the claim this exists to prevent, and the show still plays
its bill. What it carries is the stored name, the dates SAID AS DATES ("Friday, May 7 to Sunday, May 9",
never "this weekend", which would go stale inside the write-ahead), the place, whether it is on, and up to
three headliners. `withFestivalSlots` marks each neighbour whose artist is on the bill, matched as whole
acts (`artistCreditsOverlap`), with their day when the bill gives one; both sides, unlike a concert, because
a bill is stored and costs nothing, and "that was Wet Leg, who play Saturday" is the link the show is for.
The prompt shows the festival beside the occasion, as material the presenter may use rather than a script
(`festivalLines`, not for a bulletin), and the slot as a line under the record (`festivalSlotLine`, behind
`withFacts` with the concert). `invented-festival` is the answer side, read only in a sentence that names
the festival (whole words, a leading "the" dropped): a month and day that is not one of the festival's own
days is refused, and so is a record's artist put at the festival when they are not on the bill. English
only, and retryable on `invented-concert`'s argument, since the fix is a deletion. The model writer alone is
handed it; a phrasing has no `{{festival}}`, so the floor says nothing about one. `festival` is
`fetched-for-air` in `break.freshness.ts`, and the exposure left is the operator editing the dates after
the words were written. Applying a slot that drops its festival clears it from the rules at once, but the breaks already
written for the next few slots keep their lines until they air, which is a changed brief's exposure too:
only a `recast` writes breaks again.

## What the prompt says, and what it left out

**The station has two sentences of its own above every show and every persona.** `station.identity` (who
the station is) and `station.context` (what is true there now) are read per break by `stationPromptSettings`,
trimmed and capped at `STATION_TEXT_MAX`, and rendered right after the role sentence and before the persona
sheet, because they are what the character is ON. The second is put as something "to know rather than to
announce" and "never in every break": a fact every break is TOLD about becomes every break, which is the
failure a brief already has when it is phrased as an instruction. Both absent leaves the prompt byte for byte
what it was. They are not on `BreakWriteRequest`, so they carry no freshness decision: they are read when the
break is written, like the station's name.

**Where "here" is, is said on every kind, and only `station.location` answers it.** Nothing used to: the
location reached a talk break only as the place a weather reading was taken, with `rotation.weatherInTalk`
on, which it is not by default. What did reach every prompt was text that can plant a place, since a
persona's `style` completes "You are …" ("a Glaswegian night owl") and the two station sentences above are
free text. With nothing saying which place the station IS, a model reads the nearest home town as the
answer and says "here in Glasgow tonight" on a station in Atlanta. So `homeRule` (`shared/station.home.ts`)
is one line of every break's rules and of every production beat spoken from the studio: the location is
the only place that may be called here, home or our city, and where the character is from or what the
station says about itself never moves it. With no location set, the same line says there is no here at
all. A place a break was HANDED (a record's notes, a headline, a weather reading, a listener's message) is
named as not being affected, or the rule would silence the news. A caller's beat is not given it: they rang
in from somewhere else, and their "here" is fiction about them rather than the station's dateline. The line
is English with the place as the operator wrote it, on `languageRule`'s argument, and it changes every
prompt, which the identity sentences above deliberately did not: the absence of a location is a rule too.

**And the answer is held to it, as `invented-home`.** Stating it is necessary and not sufficient, the
daypart's lesson, so `AnswerGuard.homes` (built by `homeGuard` off the same setting) is `invented-year`'s
doctrine pointed at the dateline: the location, each comma-separated part of it (a station in "Atlanta, GA"
may say "here in Atlanta") and the station's own name are the only places after the frame, and an EMPTY
list, a station with no location, refuses every claim. Only the explicit shapes are read (`homeClaimsIn`):
"here in X", "our city of X", "this town of X", "broadcasting from X", "coming to you from X", with X
capitalised, because the capital is what tells "here in Glasgow" from "here in the studio". Left out on
purpose: "back home in X", which says X is NOT here and is a presenter's own past; "live from X", which is
as often a record's title or a venue in its notes; and a bare "in X", which is every fact about where a
record was made. A month, a day, a season, a studio and a possessive ("here in Ray's kitchen") after the
frame are not places, and a claim inside a record name is taken out first. English only, like
`overusedWords`. Retryable on `invented-year`'s argument (one claim added to a sound break, and the fix is a
deletion), with the phrase shown back through `saidIn`. Productions are told the rule and not checked for
it: `checkBeat` runs only on `polished` productions, and that is a separate change.

**The station's name is something to say, never someone to say it to, and `station-sign-off` holds the
answer to that.** Talk breaks were ending on catchphrases with the name on the end: "Party on, Deadair!",
"Stay wired, Deadair.", "Stay laid back on Deadair." Two sentences of the user turn combined to ask for it.
The spent-catchphrase line invites a new closing line in the character's voice (see `personas.md` on why
the invitation exists), and the last line before "Write the link now." was the bare name, so a signature
with a name slot in it ("Party on, Garth!") had an obvious filler. A twenty-break audition of Wayne on
2026-10-21 ended fifteen times that way. Both lines now say what the name is not for: the invitation adds
"do not build it on the station's name", and the station line adds that it is the station you are on,
"not someone you are talking to". The guard behind them is narrow on purpose: `stationSignOffIn` refuses
only the vocative, a sentence that ENDS on the name with a comma in front of it, because that is the one
shape an ident never takes ("This is Deadair", "you're on Deadair", "stay tuned to Deadair" all pass, and
so does the name in apposition mid-sentence). Measured against the live station on 2026-10-21 before
relying on it: of 2,322 model-written talk breaks in `script_history`, 6 carried a vocative sign-off, and
across all 1,800 talk-break, welcome, banter and changeover scripts in `segments` from the previous thirty
days the only comma-and-name endings were sign-offs (7, all of them "Stay wired", "Cheers", "Keep
listening", "Happy listening", "Party on" or "the loudest side of town"), so it refuses nothing a listener
should have heard. The wider imperative ("Stay laid back on Deadair.", 8 of `snoop`'s 38 stored talk
breaks) is left to the prompt, since "Stay tuned to Deadair." is the same grammar and a real ident. The
same history also says the invitation is not the only driver: closers on the name were no more common in
prompts that carried it (5 of 905) than in those that did not (13 of 1,417), which is why the station line
carries the rule too rather than the invitation alone. Retryable, with the sentence shown back through
`saidIn`, because the fix is deleting one line of an otherwise sound break.

**What buys a character room is what the break does not have to say, never the word ceiling.** Measured before
changing anything: 2 of 137 captured answers reached `DEFAULT_MAX_WORDS` and the median break came in at 28
words, so the ceiling was never what bounded one — the model stops on its own, and the question is what it
spends those 28 words on. It was spending them on content (both titles, both artists, a note recited) with a
marker at the front and a signature at the end, which is a listing with decoration rather than somebody
talking. So the three things that changed all ASK FOR LESS: a break may hand over ONE of the two records it
was shown, the notes are offered rather than requested (`You do not have to use any of them` — "work at most
one of them in" read as an instruction to work one in, and notes reached 108 of those 137 prompts), and "make
one point" is a rule. Raising the ceiling was considered and rejected on the measurement: it would have
permitted something nothing was asking for.

**A rule true of one kind and false of the next belongs on `BreakPromptShape.rules`**, which is what "make one
point" forced into existence — it is exactly right for a link between two records and a licence to drop two
thirds of a bulletin if the news shape had to read it.

**Asking for less overshot in exactly one place, and the correction is the load-bearing half now.**
The rule read "naming them is the least useful thing you can do with your one point", and a model
reading that stopped naming them AT ALL: of thirty-nine consecutive talk breaks under one persona,
roughly three quarters named neither record ("Tonight the groove lands. Friend, a cue from Jerez
rises" is verbatim). Every existing check passed them, because they are unmistakably the character
speaking — the listener just has no idea what is playing. So the ask is now both halves in one
sentence (name a record, THEN say what you make of it), and `BreakPromptShape.mustNameRecord` makes
the named half checkable: `named-nothing` declines a script that carries neither title nor artist of
anything it was shown. It is on the talk break ALONE — a welcome frequently has no record and a
bulletin's job is the stories — and `namedRecordIn` is deliberately generous (title, title with any
parenthetical dropped, or artist, including the short forms a presenter actually says: "the Stones",
"White Stripes", "Petty", counted only when capitalised so "the doors open" does not name The Doors),
because what is being caught is a break about no record at all and
every refusal costs the station the model's sentence. It reads the TIDIED script, so whatever the tidying
deletes is a name it cannot see: a title in markdown italics was refused as naming nothing until
`speakableScript` stopped deleting `*...*` runs whole (`render.md` § "Speech, voices and cues").

**Three more things the prompt never said, each one a silence a model filled.** It never said what
half of the DAY it was, because `roughTime` is twelve-hour with no am or pm — right for a listener
who is awake and useless to a model, which said "tonight" through twelve of those thirty-nine morning
breaks while the welcome beside it said good morning, with the persona's own `tonight` marker
rewarding it. `dayPart` covers all twenty-four hours (the greeting deliberately does not; its hole in
the small hours is the stretch "tonight" is RIGHT for), rides the request beside `greeting`, and
`timeClaimIn` intersects whichever claims a script actually made so the narrower window wins.

**That fix reached the kinds that did not need it and missed the one that did, for two years' worth of
breaks.** `BreakRequestBuilder` derives the clock, the greeting AND the daypart from `segments.airs_at` and skips
all three when there is none, and `BreakPlanner.slotsFor` stamped it on the ANCHORED walk alone — so news and
welcome had one and the ordinary talk break, planted by the station's own spacing floor, never did. Measured
live: 940 talk breaks, not one with an `airs_at`, 225 of 225 talk-break prompts with no daypart line in them,
and "tonight" going out at seven, eight, nine, ten, eleven and noon. Every walk stamps `projected[at]` now,
which also switches on the claim window for the kind of break the station makes most of.

**And stating it is necessary and not sufficient**: of the nine scripts that named a daypart having been told
one, six named a different one and every one of the six had reached for "tonight", so `contradictsDayPart`
refuses a crossing — comparing which STRETCH a phrasing names rather than the phrasing, since "this evening"
and "tonight" are one answer at nine in the evening and "this morning" and "tonight" are never one answer at
all. It declines to the floor rather than re-drafting, on the writer registry's own argument, and asks nothing
of a break that was never told the time. A first cut grouped the day as light against dark, which got the
evening pair right and quietly permitted "this morning" being called "this afternoon".

**A greeting is a claim too, and the bulletins did not stamp it.** The welcome and the changeover always
claimed the greeting they said. News and weather claimed only the clock, so a bulletin that opened "Good
morning" was stamped with nothing that could go stale. On 2026-10-11 one was written at 11:20 for a slot
before noon, re-projected to 12:05 as the order moved, and aired its "Good morning" in the afternoon. Both
writers now pass the greeting to `timeClaimIn`/`timeClaimFor` beside the clock and the daypart. That
includes the model bulletin, which is never OFFERED a greeting and opens with one anyway, so it is searched
for like the other two. A bulletin slid across noon now goes `late` and `rewriteStale` writes it again.

**A break can also say the time without a word for it, by saying what the sky is doing.** On
2026-09-11 a `conspiracy` audition at 15:48 passed "Night falls, my listeners" and "Sunrise bleeds, my
listeners". The same run refused "tonight" twice and "midnight" once. `namesWrongSky` is the third
question behind `wrong-daypart`, and it matches GRAMMAR rather than words. The 1302 model-written scripts
on the live station say `night` 262 times alongside `moon`, `dark` and `dawn`, and nearly all of those are
the host's own story in the past tense, a simile or a title. So it refuses the sky as the subject of a
present-tense verb ("night falls", "the sun is coming up", "this night"), or a bare time noun opening a
sentence with a present-tense verb after it. Night is judged by the same daypart as "tonight", so the
line between afternoon and evening stays in one place; sunrise takes an hour window, as "breakfast"
does. Replayed over those scripts it refuses 6 of 1114 breaks, every one a real claim ("Night settles over
Deadair" at nine in the morning), and it matches nothing at any hour that is not. Left out on purpose:
moonlight and "in the dark", which were only ever similes and the lighting in the room; "into the night"
and "all night long", which are mood; and sunset, which one daypart cannot judge. The known price is a
story told in the historic present ("Night falls. Then the lights."), which goes to the floor. It is
asked of breaks and not of productions, because callers tell their stories in exactly that tense.
`withoutRecordNames` now keeps the punctuation it used to strip, since an opener needs to see where a
sentence starts.

**A time-of-day word inside a comparison is not a claim**, and `namesWrongTimeOfDay` refused it for the word
anyway: "the riffs hit like an unmarked car at midnight" went to the floor at five in the afternoon. Replayed
on 2026-09-14 over the 89 live model scripts that carry an air time and say "midnight", "midday", "noon",
"lunchtime", "breakfast" or "teatime", the old check refused 45 for `midnight` and 15 of those were
comparisons, across four characters. So an occurrence with `like`, `than` or `as a` earlier in the same
clause is passed over. `as` needs its article, because "as midnight falls" is a claim, and a comma or a
stop ends the comparison, so "feels like a dream, midnight on Deadair" is still refused. Every occurrence
is asked, so one simile cannot excuse a claim in the next sentence. The other 30 are refused as before,
every opening among them ("Midnight settles over the house where I sit"), and nothing is refused that was
not. The window was not widened: none of the 45 was due to air between one and five in the morning, and a
break written at two for an eleven o'clock slot is judged at eleven.

**A model break is told the day of the week too, and refused for calling today a different one.** The
weekday used to go to the floors' `{{clock.weekday}}` alone, on the belief that a model is short of the half
of the day rather than the day. Told neither, it borrows one from the persona sheet: on Sunday 13 December
Satan, whose sheet sees a therapist on Tuesdays, twice called the afternoon "a bit much for a Tuesday
afternoon". `breakPrompt` now states the day beside the daypart, every model writer passes it to
`timeClaimFor` so a script that SAYS it is held to the station's midnight, and `namesWrongWeekday` is the
`wrong-weekday` fault, retryable on `wrong-daypart`'s terms. Unlike the daypart check it never refuses a
day's NAME, because a sheet's other days stay true as things that happen on them ("Dr. Linda on Tuesday",
"left on read on Thursday"); it refuses only phrases that can mean nothing but today: a greeting ("happy
Friday"), saying what today is ("it's Tuesday"), "for a Tuesday", "much … on a Tuesday", "on this Tuesday",
"the rest of your Tuesday". "This Tuesday" is left out because on a Sunday it is the coming one, and a bare
"on a Tuesday" because it is as often a story. Replayed over the 3000 live model scripts from 30 October to
13 December, 177 name a day and it refuses 6, every one a real "bit much for a Tuesday" on a Sunday or a
Monday; the news's own dates, titles and idioms pass. English only, with the record names out first.
Productions are told the daypart only: the weekday is neither offered to them nor checked. Outside English,
`timeClaimFor` takes every offered phrasing as said, so every model break there is now held to the station's
midnight whatever it says; one sliding from five to midnight to five past is written again, the safe direction
for a disposable break. "Good Friday" is never read as a greeting, since a bulletin says "the Good Friday
Agreement" on any day.

**A PRODUCTION gets the daypart and never `roughTime`**, since a programme takes minutes to write and more to
render and an hour phrasing's window is seven or eight minutes wide; `checkBeat` asks the same question, which
on a station writing `outlined` productions never runs, so there it is prevention alone. The whole of it rests
on `station.timezone`, which defaults to empty and falls back to the container's `TZ` — nothing set one until
`deploy/` and the Unraid template did, so a stock install read the clock in UTC. It never said what to do when
a record carried NO notes, only what to do with notes — so a sheet asking for specifics was the only
instruction in the room, and the station aired invented pressing plants, catalogue numbers and years about
records it knew nothing about. And it named worn OPENINGS while saying nothing about worn vocabulary, which
merely moved the repetition into the middle of the sentence: `overusedWords` counts the SCRIPTS a word appears
in rather than its uses (four uses in one break is a rhythm problem; one use in each of six is a habit) and
names them. That last one asks and never refuses, deliberately — `dictionMarkers` are asked for by name and
counted in every answer, so the cheapest way to pass the character check is to say the marker list again, and
a check that declined over it would be refusing the character for being itself.

**It names worn PHRASES too, because a tic built from short words was invisible to it.** The word count skips
anything under four letters and the grammar list, so "dig this", which handed over six of Frank's nine breaks on
2026-11-07, never registered, and "real gone" could only ever be named as two loose words. Two words side by side
are now counted the same way (scripts, not uses): two content words always, and a grammar word only beside one too
short to be counted alone, so "dig this" is a phrase and "the groove" is just "groove". A phrase is named whole
and its words are not named again beside it. On Frank's morning it names "real gone", "dig this", "gonna",
"horn" and "makes".

**A habit belongs to whoever has it, so the worn-word line reads the presenter's own breaks.** `recent` is
the station's last six lines, whoever said them, and on a show with co-hosts one banter fills it with beats.
Measured on 2026-10-29: Garth's newest talk break was handed a jingle, one of his own breaks and four banter
beats (two of them Wayne's), and over a week the line named "just", "like" and "wayne" while "basement" sat in
26 of his 99 talk breaks and was never named once. `BreakWriteRequest.own` is his last hour in breaks of the
same kind (`ScriptHistoryRepository.spokenBy`), same length and same hour as `recent`, and `overusedWords`
reads it when it is there. Replayed over his previous two weeks, it would have named "basement" 11 times,
"drumming" 20 and "sorry" 6. Of the same KIND, because the banter is a different format with different habits
and mixed in it dilutes the share that names one. The spent-signature rule reads both lists, prompt and guard
alike, and `repeatOf` still reads only `recent`, since that is the list the prompt quotes back.
`own` wins only when it holds enough breaks to judge (`WORN_MIN_SCRIPTS`). Preferring it whenever it was
non-empty silenced the line for a presenter's first hour in the chair: on 2026-11-07 Frank's third talk
break read his two earlier ones, named nothing, and passed over a station list with "real gone" in four of
his scripts.

**The writers hear the mood the show is leaning into, as a lean.** A broadcast's mood stages
(`schedule_slots.moods`, copied onto the running order) used to steer the draw and nothing else, so a
slot an operator set to lean lonely after ten had its records lean that way while the presenter was
told only the time. `BreakRequestBuilder` now resolves the stage the break airs in with `stretchMood`
(`director/mood.stage.ts`), the same reading the refill uses at its batch's midpoint, so the two cannot
name different stages, and puts it on the request as `mood`. The prompt says it as the mood of the
STRETCH and tells the presenter not to say any record is in it: the draw only makes a fitting record
more likely, so the record beside the break may be in another mood entirely. A bulletin is not told
(its shape is `voice: 'lean'`), and the floor never reads it, because a phrasing an operator typed has
no mood of its own. **On a broadcast with no stages the mood comes from the occasion the stretch airs on**, when
an operator gave that occasion one, and never one the broadcast steers away from. It lives inside `stretchMood`
rather than in a resolver above it, because that function is already the one reading the draw and the writers
share, and that sharing was the only thing a `StationMoment` module was going to buy
([station-moment](https://github.com/robert-dean/deadair/discussions/38)).

**A talk break may choose how the whole of it is read, and the choice is a word at the front of the answer.**
`[hushed]` or `[frantic]`, the whole of `SPEECH_DELIVERIES`, offered on the two conditions a reaction is: the
shape permits it (`BreakPromptShape.allowsDeliveries`, on for the talk break alone, since a newsreader who reads
a story hushed has editorialised it) and the engine performs it (`SpeechService.deliveries`, asked by
`BreakRequestBuilder` beside the reactions). The model puts the mark first, before any words, and `liftDelivery`
takes it off before anything judges the answer. It has to be the writer that does this, and once:
`readAnswer`, `writeDecline` and `writeTrim` each tidy the text themselves, and the tidying strips any bracketed
run it does not recognise, so a mark left for them would be gone before the break was judged and would have
spent one of its words on the way. Only the FIRST thing counts and only an OFFERED word, so a mark mid-line, a
misspelled one or one in a kind of break that never offered it falls through to that same strip. That is the
safety net: the worst a stray mark can do is be deleted. The floor never chooses a reading, which is why
`writeScript` writes the column every time rather than only when offered. Punctuation stays the delivery
control every engine has, and the prompt now says so in those words rather than calling it the only one.

On the engine this was built for, the reading is carried by the expressiveness dials, which only the models
that perform NO reactions read, so a station is offered one rule or the other. The live station's server holds
the model that performs reactions, so there the rule is never shown until the operator swaps it. See
`docs/internals/render.md` § "Speech, voices and cues".

**A presenter knows what day it is, and is told to leave it alone most of the time.** `OccasionService.on`
(`schedule/occasion.service.ts`) answers from `deadair.occasions` for the instant the break will be HEARD, first
match in the operator's order, and `BreakRequestBuilder` puts it on the request as `occasion`. It is told to every
model shape but a bulletin, with the instruction that most breaks should not mention it, because the failure here
is not a presenter missing Christmas but one who says so every ten minutes. **A model break told the day is held to
that day whatever its script says** (`heldToOccasion`, stamped in `WriteBreakJob` rather than in each binding): the
search `timeClaimIn` does cannot work here, since "Merry Christmas" contains none of the words "Christmas Day". The
floor fills `{{occasion}}`, and that does go through `timeClaimIn`, since a phrasing says exactly what it was given.
It is the operator's own text, so unlike the clock's English it stays filled on a station in any language. The price
of holding every model break to the day: a link with a `claimsTime` is never moved over the end of a record
(`talkOutCues`), so with `breaks.talkOut` on, a model's links air in the gap on an occasion.

**When an occasion falls is a rule, and the rule uses nothing but the platform** (`schedule/occasion.rule.ts`), which a
special on the schedule can name too (`director.md`, and nothing else about the two is shared). Five
kinds: a fixed date, the nth of a weekday in a month, days from Easter, a date in the Hebrew or Islamic calendar read
through `Intl`, and a list of dates. No holiday library, because every one brings a dependency tree and share-alike
data for a station that only ever asks one question. **The Chinese calendar is deliberately missing:** `Intl` put
Lunar New Year a day out in 2027 and 2030, two of the ten years measured, so that date and anything else nothing here
can work out is listed with the `dates` kind instead. The seeded rows carry no mood, and the ones belonging to a
country or a faith (Thanksgiving, Rosh Hashanah) start switched off, because the station has no way to know where it is.

**Anything the starter list leaves out arrives as a file** (`schedule/occasion.pack.ts`), on the language pack's rules:
a wrong header refuses the file, and inside it a row the station cannot use is reported and left out. So the document's
rows are records in the contract and are read as `OccasionPackRow` one at a time, because a typed array would answer one
bad month with a 400 for the whole file. An import only adds: a row with the same words and the same rule is skipped, and
what it adds starts switched off, since a file from somebody else should not change what the station says until an
operator says so. No `id` and no `position` in the file, so it cannot collide with a row it did not mean.

## The talk direction

**A talk direction is a line the operator gives the presenters for a while, and it is a lean, never a claim.**
"It's Sam's birthday tonight", "we're snowed in, keep it cosy": one per station, 1 to 280 characters, for 1 to
24 hours, in `deadair.talk_directions` (migration 0135) beside the genre steer it is modelled on, and set at
`/direction` (its own path, because `/rules/{id}` would match `/rules/direction` and answer every write from the
id check). It exists because nothing timed and free-text reached the talk: the broadcast brief is deliberately
music-only and a band's `topic` is a key rather than words, so making the station feel live for one evening
meant editing persona sheets.

**Who hears it is the shape's call, `BreakPromptShape.hearsDirection`**, and the builder holds no second opinion
(`DIRECTION_KINDS` is built from the shapes, as the story and trivia sets are): the talk break and the changeover.
News, the weather and the date never hear it, on `allowsPreoccupation`'s argument one source further out: a
report handed a line about the evening works it into the report, in the voice that states facts. The welcome, a
story and a dedication do not either, because each already has its subject. A kind absent from the set never
even reads the table, and `break.direction.test.ts` holds every report's prompt to never containing it.

**It is read against the break's AIR time, not now**, by `BreakRequestBuilder.direction` against `airs_at`, so a
break written twenty minutes before a direction ends and airing after it does not hear it. Its freshness row is
`fetched-for-air`. Setting or clearing one rewrites nothing already written: a break written without it, or with
one since cleared, said nothing untrue, and "write it again" is there for a break that must change.

**The prompt offers it in three clauses** (`directionNote`, shared with the banter): optional, on the played
list's measured argument that a model handed material gets through it; a direction rather than news or evidence,
so nothing is stated as fact or added to it; and never read out or quoted. **The guard holds the third as
`read-out-direction`**, retryable on `quoted-lyric`'s terms (the break was fine to lean on it, and the fix is the
presenter's own words). It refuses only a run of six words copied in a row (`DIRECTION_ECHO_WORDS`, on `runOf`'s
rule rather than `echoOf`'s). `echoOf` refuses a short line that appears whole, which would refuse every break
that says "Sam's birthday" under a direction that is exactly that, and naming the subject is what the direction
asked for. So a direction shorter than six words is never refused for echo. A read-out in another language gets
past it, which is accepted: the prompt still says not to, and a translated note is the presenter's own words
in every sense a listener can hear.

## Bulletins

**Which feeds a bulletin reads is a LIST the station orders, and it used to be one id typed by
hand.** `rotation.newsFeed` was a free-text box holding a single qualified feed id copied off another
page; it was blank on every install that had one, which is what an operator does with a control like
that. What it could not express is the thing a multi-feed station actually wants. `NewsService`
merges every plugin's answer newest first, so a publisher posting twenty times a day took every slot
from one posting three times, and this station read a technology site's afternoon as the day's news.
`rotation.newsFeeds` is a `list` setting whose one column offers the feeds the plugins currently
have (`station.newsFeeds`, the fourth thing only the console can enumerate), and `feedRoster` reads
it. **An empty list is every feed and a written one is the roster**: a feed nobody listed is not read
out, rather than being read after the listed ones — otherwise adding a feed to a plugin would change
what airs with nobody having decided it should. The console, the news page and `read_news` still see
every feed, because this is about what is SAID; the menu simply follows the station's order where
there is one. A listed feed the station no longer offers answers nothing and is skipped.

**The roster is read one story per feed IN TURN, not merged.** Each listed feed is asked separately —
its own `limit`, so a quiet feed is never cut short by a loud one, and its own share of the article
fetches the plugin spends — and the bulletin then takes the first unread story of feed one, then of
feed two, and rounds again until it has what it asked for. A feed with nothing left stops taking
turns rather than holding a place, so a slow publisher costs the bulletin nothing. Within one feed
the order is the publisher's, which is newest first: **the station decides between feeds and the
publisher decides inside one.** `spread` is untouched and still runs, but only where there is no
roster — with one merged page it is what stops a single category taking all of it, and against a
roster it would be fighting the order the operator wrote. A briefed bulletin cuts to its category
first and takes turns among what is left.

**A roster is asked four feeds at a time, from the top, and asking stops once the answer is settled.**
It was every feed at once, and a station with forty-three on its roster had bulletins come back empty
from feeds that answer in under a second one at a time: each call also reads story pages, and the RSS
plugin's pages share one bucket at one a second, so forty-three calls at once queued a hundred and
seventy pages behind eight-second deadlines with the feeds actually being read out given no priority.
Stopping early is exact, and taking turns is why: the first round takes one story from each feed in
order, so once an unbroken run from the top of the roster has as many feeds with something unread as
the bulletin wants, nothing further down can take a place. `inRosterOrder` asks `enough` about that run
and never about whichever feed happened to answer first.

**A bulletin does not read a story twice, and what it is not shown is as deliberate as what it is.**
`BulletinSource` took the top `rotation.newsStoriesMin`–`Max` off a newest-first feed with nothing remembering
the last bulletin, so on a feed that had not moved the same three stories went out in twenty-seven consecutive
bulletins across seven hours — which the twelve-hour freshness window permits and a listener cannot tell from
the station being wrong. `ReadLog` is what it now checks against. What was reported is already durable in
`script_history`, one row per bulletin, so this holds only "may I say it again", a question with a twelve-hour
half-life, and memory answers it.

**Memory alone did not survive a release, and the station restarts on every one.** It used to be memory
only, on the argument that a restart cost one repeated bulletin. A restart forgets the whole window, though,
so it costs a repeat of every story still on the feed, and on a day with six or seven releases that is most
of the news. Measured on air on 21 October: one prisoner release and one software vulnerability each went out
in three bulletins with releases between them, and on 20 October one headline was read word for word at 13:07
and again at 14:32 across a 13:23 release. So `ReadLog` now writes through to `ReadLogStore`, a Redis sorted
set scored by the instant each headline was read: the first `keep` or `forget` after boot reads it back, and
`forget` prunes it with one range delete, so there is still no migration and no sweep. The station already
runs a Redis for its sessions, and the `full` image saves it under `/data/redis`. A store that fails is
logged and never costs a bulletin: the log carries on in memory, and the next restart repeats the window,
which is all memory alone ever bought. Keyed on the HEADLINE rather than the item id, because one story carried by two newsrooms
is two ids and one thing a listener hears twice; two publishers WORDING one story differently is the next
paragraph. Marked at SELECTION, so a bulletin that never airs has still spent its
stories — the same inaccuracy `chooseFacts` buys, against the same alternative of a second writer that can
disagree. `forget` runs on the way IN rather than when stories are kept, or the one station that needs it most
(a feed so slow every bulletin declines) would be the one whose log never aged out.

**One event headlined two ways by two newsrooms is one story, and a headline key cannot see it.** On
2026-11-07 the BBC's "Cornell faculty pass no-confidence vote over leadership's handling of Jane Doe
allegations" and PBS's "Cornell faculty vote 'no confidence' in university leadership after alleged
fraternity gang rape" sat in one window as two stories the station had not read, and a roster taking turns
reads both. `story.signature.ts` reduces each story to what it is ABOUT: the content words of its headline,
teaser and opening, the NAMES it writes (a run of capitals mid-sentence is one name, so "Justice Department"
counts once), and any vulnerability id. Two stories are one on a shared rare id, two rare names, or one rare
name and four rare words, where rare means at most four stories in the offered window carry it, so "Trump"
or "AI" on a political day is never evidence. **The rule is code, not a judgement**, and the bar was set with
`scripts/bulletin.duplicates.smoke.ts` against two live windows: of 136 stories over two days it joined
sixteen pairs, every one one story or a story and its follow-up, and the closest pairs it left apart were
true ones, which is the direction to be wrong in (a miss is the repeat this replaced; a wrong join is a
story nobody hears). Things it gets wrong on purpose: a roundup ("News Wrap") joins whatever it summarises,
and a market selloff and the next day's rebound are one story to it (the rebound can air, as an update;
see below). `BulletinSource.oneOfEach` keeps the
first story of each event in the order the roster reached them, and logs each drop at debug with both
headlines and the shared evidence. **Across bulletins it is `ReadLog.coveredBy`**: each kept story's
signature is written through beside its key, to a second sorted set (`bulletin-read-about`) so the first
answers exactly what it always did and `prune` is still one range delete per set, and a story is read
when its headline OR its signature matches one inside the window. The same question is asked by a
breaking bulletin, by `BreakingNewsWatch` before it asks for one, and of a news edition's titles, which
are signed from the title alone and so match less. The roster's early stop still settles on headlines
only, because rarity needs the whole window, so a story found to be covered once every page is in costs
a bulletin a story at worst, never a repeat. Names are read only in a language that capitalises names alone
(`readsNames`): German capitalises every noun, so a German station joins on an id and nothing else.
Not an embedding and not a model: no `llm` capability returns vectors, a bulletin is assembled minutes
before air through the one model slot, and this is replayable over a saved window, which is how it was
tuned.

**A story that has MOVED since it was read is read again, as an update** (`updateOn`, behind
`rotation.newsReadUpdates`, on by default). Joining by what a story is about cannot tell a second newsroom's
copy of the news from the news having changed: "At least 24 dead in Texas floods" and, a day later, "Death toll
from Texas floods climbs to 104" are one story to `sameStory`, so the second, the day's most important news,
was skipped as read. A covered story is an update when its publisher dated it AFTER the station read the
earlier one (and not after the bulletin being written, so a feed whose clock runs ahead cannot do it), and
its HEADLINE carries a figure that nothing the station read about the story had. A figure is a plain number of
two digits or more, "1,600" joined into one: not "5pm", "14:00", "Covid-19" or a year. "Nothing read" is the
union of every read the story joins (`ReadLog.coveredBy`'s `known`), not only the latest, or a late copy
bringing back the first report's figure would pass as news after the update had aired. Both halves are
load-bearing: a wording already published when the first was read is another newsroom's copy whatever its
figures say, and a figure further down an article is as often background as news. No date is no update, a
headline read word for word never is one, and one-digit figures are invisible to it because `signatureOf`
drops them. A news edition's titles are signed from the title alone, so after an edition a wire copy's figure
is more easily new. The rule is code and language-neutral (no "rises" or "climbs"). An
update stays unread, so it takes a place in the bulletin like fresh news and is then kept in the log under its
own headline and signature, so the bulletin after it does not read it again and a FURTHER update needs a figure
no read of the story had. It carries `BreakStory.follows` (the earlier headline and when it was read), and the
model writer is told beside that story that it is an update and to lead with what changed. The floor says
nothing extra: it reads only the publisher's words and the operator's phrasings, and an update's own headline
already says what moved. Each one is logged at debug with both headlines and the new figures. Not yet on the
breaking path, which still declines anything the log covers.

**A news show's edition spends its stories too** (`editionHeadlines`). An episode of one of the station's own
shows, once the director places it in the running order, keeps the headlines of its linked sources in the
same log, so a bulletin half an hour after the six o'clock edition does not read its stories again in a
shorter voice. At placement rather than at commission, because an edition is made up to three hours ahead
and marking it then would starve every bulletin in between of stories the edition has not yet covered;
placement is minutes before air, which is the "marked at selection" argument below. Pasted text has no
headline a bulletin could read, so only a source with an address counts.

**When everything in the window has been read the slot is DECLINED**, on the freshness window's own argument,
unless the operator would rather fill it. `rotation.newsRepeatWhenRead` is `skip` (the default) or `repeat`,
read through `repeatWhenRead`. Under `repeat` the bulletin reads again the stories read LONGEST AGO
(`ReadLog.lastRead`), still only from what the feeds offer inside the window, and keeps them, so their rest
starts over and the next repeat reaches for a different one. A category bulletin repeats its own stories under
its own name first, and the general news (subject dropped) only where `rotation.newsCategoryFallback` chose it.
The bulletin carries `recap`, which reaches `BreakWriteRequest.recap`, and the model writer's opening says the
stories were read earlier and asks for a round-up rather than news just in: without it, three-hour-old
headlines go out as though they had just come in. The station's own phrasings read them unchanged.
`RecapWatch` reports the rising edge once on the activity feed (`news.repeating`), on `CategoryWatch`'s
argument. A breaking bulletin is never repeated; one already read is still declined.

The other half is `BreakPromptShape.showsFacts`, off for `NEWS_SHAPE` alone: the record coming up is shown so
the bulletin can hand back in a line, and its NOTES are withheld, because both false discography claims this
station has aired ("released in May three thousand nine hundred thirty-three") were a model finishing a note
it half-understood in the voice it had just established as the one that reports facts. `NEWS_SHAPE.rules` then
closes the three ways a bulletin runs on, none of which the 300-word ceiling was ever going to catch: it may
not explain a word out of a story (thin copy is a hole to leave open, not to fill — "Gravity is an inescapable
force. It's why Earth has its atmosphere and orbits the sun" aired as news, twice), it may not read a headline
and then restate it, and it STOPS when the stories stop, because one bulletin reported three stories correctly
and then wrote twelve more sentences about the needle sliding into rhythm.

**The facts are fixed and the wording is the anchor's, and for a while the prompt asked for the opposite.**
`describeStory` called the headline the part that "may be read more or less as it stands", `NEWS_SHAPE.opening`
asked for "its headline and a sentence of what happened", and the stories rule asked for "a sentence of what
actually happened" underneath it. Between them those specify a bulletin in two halves, and the station aired
one: **42 of its first 104 bulletins read a headline and then said it again**, most plainly as "Man convicted in
murder-for-hire killing of Microsoft manager on Florida road. A man was convicted in the murder-for-hire killing
of a Microsoft manager on a Florida road." A listener hears the story twice and learns it once, and no ceiling
or guard was ever going to catch it, because it was the format being asked for.

What replaced it is a licence exactly the size of the rewording and no larger. The model is told to report in
the words an anchor would use — what happened, to whom, where, in spoken English — and told in the same breath
that the wording is its and the facts are not, with every anti-invention rule beside it unchanged and in the
same sentence as the licence. **That the headline is now source rather than copy is the whole change**, and it
is stated in three places because it was previously contradicted in three: the opening, the stories rule, and
`describeStory`'s own doc. The floor underneath is unaffected: it reads each headline verbatim followed by the
story's opening sentence where it has a usable one (`openingSentence` in `news.break.writer.ts`), which is what a
writer that cannot rephrase is for; a bulletin that falls through is a plainer bulletin, not a wrong one.
Three edits to what it reads change no fact, and each answers a bulletin aired on 2026-10-14: a Title Case
headline is written as a sentence (`sentenceCased`, keeping acronyms, brand casing and any word the story's
own text capitalises mid-sentence), a doubled small word ("an an") is said once from a closed list that leaves
"had had" alone, and a story with no article, only a teaser, is left out when another story has one, because
a teaser is written to be clicked ("New music genre just dropped") and is read only when it is all there is.

**The reader says who they are.** A newsreader opens with their name ("This is Walter, here's the news"), and
the station's bulletins went out anonymous for as long as the role sentence was the only place the name
appeared: being told your name is not being asked to say it. `NEWS_SHAPE.opening` now asks for it, and only when
`PromptSettings.dj` is set, because a model asked to introduce itself with no name invents one. Every default
phrasing in `NEWS_TEMPLATES` names `{{dj.name}}` inside an optional chunk, so the floor does the same and a station
with nobody to name reads exactly what it did before. The name is the persona's `djName` where the newsreader has
one, then `station.djName`.

The close has the same gap at the other end. The stop rule said the handover was the last thing a bulletin
says, so a newsreader whose sheet closes on a sign-off ("And that's the way it is") was told two things and the
rule won. It now allows the reader's own sign-off by name, bounded to one line before the handover, which is a
different thing from the twelve sentences of atmosphere the rule exists for. **Put a sign-off or an opener in
the sheet's `quirks`, never its `samples`:** `characterFault` refuses a script sharing six words in a row with
a sample (`quoted-sample`), so a fixed line the reader is MEANT to repeat would decline every bulletin that
said it, while a quirk is described rather than quoted and nothing checks a script against it.

**A guard would have made this worse, which is why there is not one.** Every other measured failure here is
refused, but the only thing a refusal can do is drop to `NewsBreakWriter`, and what the floor reads is headlines
and their opening sentences, so declining a bulletin for sounding like a list of headlines hands the listener a
list of headlines. The prompt is the fix and the capture in `script_history` is how it is checked.

**And the prompt was only ever half of it, which the capture is what showed.** Reading the `prompt` column back
rather than the scripts: **21 of the 34 stories in this station's captured prompts had a body that began with
its own headline, word for word**. So the two labels `describeStory` is built on — the published sentence, and
what happened — were carrying one sentence twice, and a writer told to report what the text says was doing
exactly that. Blaming the model for the restatement was wrong by about two thirds. `withoutEchoedHeadline` takes
the echo off both the body and the teaser in `toStory`, before either is cut, so the writer's ceiling is spent
on the story rather than on a line it has already been shown.

**A fragment never reaches either writer: a story's text is whole sentences or nothing.** Feeds cut their teasers
at a length and mark the cut with an ellipsis, and the floor read the fragment as an "opening sentence" because a
fragment has no sentence boundary to stop at. Measured on 2026-10-01, a bulletin closed on "…set off a firestorm
of protests around the …". A model shown the same text finishes the sentence itself, which in a bulletin is the
station stating something false as fact. `wholeSentences` in `toStory` keeps only the sentences a feed-truncated
text completed (`…`, `...`, or either in brackets), and the same rule replaced two cuts that made fragments of
their own: the teaser's raw 240-character slice, which stopped mid-word, and the body's fallback to a word cut,
which appended an ellipsis. A story left with no text is read as its headline, which is what a story with no text
always got.

It is a PREFIX and the WHOLE headline, and it detects nothing about where the text came from. A headline quoted
mid-article is the article referring to itself and is left alone; a body sharing its opening few words with its
title is the ordinary case and is left alone. The looser versions of this all cut the lead sentence off real
reporting, which is a worse bulletin than a repeated one.

**Where the echo comes from is a feed setting, and no code here can fix it.** A feed whose links point at an
aggregator rather than at a publisher hands `fetchArticle` the aggregator's own page, and what comes back is the
headline followed by other outlets' headlines and their names — which is also where the publisher names in the
middle of aired sentences came from, and the fragments cut mid-word. Stripping the echo makes that substrate
survivable; it does not make it good. An operator seeing publisher names read out in bulletins should point the
feed at publishers.

## Breaking news

**A new story on one of the operator's breaking feeds is read out on its own at the next boundary.**
`BreakingNewsWatch` (`director/breaking.news.watch.ts`) asks each feed listed under `news.breakingFeeds`
what it has published in the last hour, every `news.breakingPollMinutes` (five by default, never under
two), and posts a `BreakRequest` of kind `news`, urgency `next`, whose `context` names the one story:
its headline, its feed and its item id. `next` rather than `interrupt`, because a story belongs between
two records; either way it is rendered before it is placed, so a bulletin that is not ready never
reaches its slot unready. **An empty list is the watch switched off**, which is every station that has
not chosen one, unlike the bulletin's own roster above, where empty means every feed.

**"Breaking" is the operator's choice of FEED, and nothing judges a story.** A feed carries no urgency
field and the plugin API must not grow one: a publisher's flag would be a plugin claiming to know
something it cannot. So every new story on a listed feed counts, and the help text says to list feeds
that only carry what is worth stopping for, such as a publisher's own breaking-news feed or local
alerts. Nothing about this reaches a plugin: the watch is host code polling the `news` capability, so
urgency, cooldown and whether the station is even on air stay host decisions, and the director still
places the break like every other request.

**What is new is decided by id, and the first answer is a baseline.** The capability promises a stable
`NewsItem.id` for one entry across calls, so the watch remembers ids rather than timestamps, and a
publisher that re-dates its front page re-dates stories already seen. The first answer from each feed
posts nothing, which is what keeps a restart, a newly listed feed or the station coming back on air from
announcing a whole front page. Off air the watch asks nobody anything and drops the baseline, for that
last reason. A story the station has already read in an ordinary bulletin is skipped as well, through
`ReadLog`.

**One story a pass, and one breaking bulletin per cooldown.** When several arrive at once only the
newest is asked for and the rest are left to the next ordinary bulletin, because three breaking
bulletins in a row is a news station. Every request is taken under ONE dedupe key
(`news.breaking`) with `news.breakingCooldownMinutes` as its `cooldownMs` (thirty by default), so the
DIRECTOR holds a second one off against the request table, which survives the restart a map in the
watch would forget. A story the cooldown turned away is not retried: by the time it could air it is
not breaking, and the ordinary bulletin will read it.

**The bulletin reads the story it was asked for, rather than taking turns over the roster.**
`BulletinSource.storiesFor` reads the request's context through `breakingStoryOf` and, when it names a
story, finds it again on its feed so the writer has its words as well as its headline. The watch asked
for headlines only and a request row is the wrong place for an article, which is why it is looked up
rather than carried. A story that has gone from its feed is read from its headline alone, which is what
the floor reads anyway. One the station read in an ordinary bulletin between the watch asking and this
being written is declined, and the one it does read is kept in `ReadLog`, so the next ordinary bulletin
does not say it again.

**No bus, because the dependency points the right way.** `WelcomeAnnouncer` is the template, and it
subscribes to `StationBus` because the audience it answers is in `playout`, after `director` in the
module list. `news` registers BEFORE `director`, so the watch imports `NewsService` and posts to the
director directly, which is the plain call `apps/api/CLAUDE.md` § "How work is dispatched" asks for.

**An unchanged feed costs a 304.** `fetchFeed` in the plugin SDK remembers the `ETag` and
`Last-Modified` a publisher sent with each feed, per plugin host, sends them back, and answers a 304
with the document it already parsed. Every call still goes on the wire and the publisher still decides
whether anything changed, so no caller is handed a stale feed by it; what the watch's polling costs a
publisher with nothing new is a status line. `plugins/rss` and `plugins/podcast` get it without a change.

## The weather

**A weather break is the bulletin's shape with the safety property read from the other end.** A
bulletin cannot be wrong about the news if it quotes the publisher's own words; this cannot be wrong
about the weather if it states only figures a service measured. So `WeatherSource` is
`BulletinSource`'s opposite number — it fetches once so the floor does no network I/O, resolves a
band's location the way the other resolves a category, and hands both writers one substrate — and
`WeatherBreakWriter` frames the reading with `rotation.weatherTemplates`, every phrasing carrying
`{{weather.report}}` outside its optional parts so none of them can announce the weather and then
report none.

**What the floor will not say is the point of it.** No comparison with yesterday, no advice about
coats, no "lovely afternoon": each of those is a sentence nothing can check against a source, and a
test asserts their absence rather than trusting the shape of the code. `{{weather.place}}` is filled
from the READING rather than from the subject, so a break about the station's own place — which has
no subject, because that is a setting rather than a topic — can still say where it is about.

**The model binding above it has a check no other writer has.** A bulletin's claims are sentences and
a forecast's claims are NUMBERS, and the set of true ones is known exactly, so `inventedFigure`
refuses a script naming a temperature the station was never given. That matters more here than the
shape guards do: a plausible temperature is far easier for a model to write than a plausible news
story, because it knows roughly what August in Atlanta is like and will fill one in without any sense
of having invented anything. Three gaps in it are deliberate and are tests rather than comments — a
number spelled out in English gets through, a clock time, a date or a year is not read as a measurement,
and outside English and German a figure with no minus sign in its digits is judged by its size, so a
bare 5 stands for a reading of 5 or -5 while "-5" has to be exactly that. That last one is because a
minus is as often a word as a mark, and refusing "minus 5" refused every true figure below freezing.
English has its words read ("minus 5", "negative 5", "5 below"), and German its "minus", so in those two
a sign said is held to the reading; a German figure with no sign at all is still judged by its size. A
hyphen after a digit or a letter is not a minus at all: "3-5 Grad" is a range, and it was refused as -5
until 2026-11-04.

**A German station has its number WORDS read too, but only the ones that are a measurement.** Off a
reading of wind at 12 km/h, `gemma4` wrote "zwanzig Kilometer pro Stunde" in four or five breaks of
twenty, and every one passed, because only digits were read. `german.numbers.ts` reads 0 to 999 with the
compounds ("einundzwanzig", "hundertzwei"), a decimal said with "Komma", and "minus" and "plus", and
`inventedFigure` compares each figure with the reading exactly as it does a digit. A word counts only
when it says it is a figure: a unit after it (Grad, Prozent, Kilometer, km/h, Millimeter and the rest),
one end of a range that has one ("drei bis fünf Grad"), or a sign said in words. Read anywhere, "in drei
Stunden", "um zwölf", "Platz eins" and the article "ein" would each be a figure nobody measured, and the
outlook's times are written in words on purpose. What that leaves through is a spelled-out figure with no
unit ("es werden heute zwanzig"), which is a test too.

**The reading says which of its lines are NOW and which are a FORECAST, in so many words.** A day's condition
is the service's summary of the whole day, usually its worst hour, so in the morning the two routinely
disagree. They were labelled `Sky:` and `Today:`, and on 2026-11-06 at 07:44 a break read both as the present:
"Atlanta's got a clear sky ... Today's overcast". `describeWeather` now marks the current figures `now`, calls
every day line a forecast (`Today's forecast`, `Tomorrow's forecast`, `Forecast for <date>`), and, only when a
reading carries a day, says that a forecast is said as what the day holds and never as the sky right now. No
guard checks it: both skies are true readings, so `inventedFigure` and the sky check have nothing to refuse,
and the fix has to be in what the model is told. The floor needed none of this, since `outlookOf` only ever
says the day's high and low.

**The next few hours are handed over as sentences, worked out against the slot.** A weather plugin can answer
with an hourly outlook (`WeatherQuery.hours`, rows an hour or three hours apart, each with the place's offset on
its `at`), and `WeatherSource` asks for `6 + ceil(maxAgeMinutes / 60)` hours, capped at a day, so a reading that
is as old as it may be when it airs still covers the six hours after the slot. It then cuts the rows to that
window (a row is in it while its period has not ended by `airs_at`, and until six hours after) and
`weather.outlook.ts` turns them into at most two notes: precipitation, then the temperature. Every distance is
measured from `airs_at` and never from where a row sits, because a reading out of a cache routinely starts an
hour or two before the break is heard. The rules each answer a sentence some station has aired: "likely" and
its figure only at 50% or more, the row's own word as a possibility with no figure from 30% to 49%, and nothing
below 30%; a row whose code is dry with a high chance keeps its sky, and its precipitation is snow at or below
freezing and rain above, or nothing with no temperature to tell; nothing about rain arriving while it rains; a
temperature note only for a swing of 5°C or 8°F, and always with the unit. Times are written in words ("in
about three hours", "by midnight"), so every digit in a note is a measured figure, and `inventedFigure` reads
the outlook rows the break was shown, which is what lets a model that said one pass. The model is shown the
notes rather than the rows, under a line telling it the timing is already worked out, because the sums are the
part it gets wrong. The floor says the first note between now and the day. Only the weather break is given any:
a talk break asks for the same span, so it shares the plugin's cached reading, and is handed the reading
without its rows.

**An outlook the last weather break about the same place was given is not given again.** The next few
hours barely move between two breaks an hour apart, and said every time they are one forecast read out as news
every hour. So a weather break stamps `segments.outlook_said` with the place and a key per note (its kind, its
word, its band, and the hour it is about rounded to the place's own hour), and `WeatherSource` reads the newest
unfailed stamp for the same place inside the last twelve hours (`SegmentRepository.lastOutlookSaid`, passing
over another location's) and leaves out any note that matches one. An onset that moved by an hour or less is
the same news; a different word or band, or rain that moved further, is new. The stamp carries a matched key
AS IT WAS, not the new one, so an onset creeping an hour a break never drifts out of being the same news, and a
key that matched nothing is dropped, so rain that clears and comes back is said again. It stamps what the break
was GIVEN, not what it said, because nothing reads the script for the outlook: the floor says one note where it
was handed two, and the second is then taken as said. That errs toward silence, and a read of the last stamp
that fails errs the other way and says the outlook, since a repeated forecast is cheaper than a break that
leaves out rain. A weather break with nothing to say stamps an empty list, which is the latest word too.

**The four ways of having nothing are told apart in the SOURCE and nowhere else.** No plugin, nowhere
named, a service that is down, and a reading that will be too old to be true when the break airs: one
silence to the writer, and four different things for an operator to do. A station whose clock asks for
the weather every hour and is silent every time needs to be told which, so `WeatherSource` names the
fix in the log and the writer only declines.

**The reading's age is judged against the SLOT, and that is the half this shipped without.** A break
is written up to eight records ahead of it, so `readingFor` takes `segments.airs_at` — the same
parameter `BulletinSource.storiesFor` was already given one line above the call — and declines a
reading that `rotation.weatherMaxAgeMinutes` says will have aged out by then. Two hours by default,
generously, because a national service can be most of an hour behind before this station sees a
reading and a tighter window silences the weather on a working install. What survives past that is
drift: `airs_at` is a projection, so both writers stamp `claims_reading_until` unconditionally —
unlike `claimsNext` and `claimsTime`, which are answered, because there is no weather break that
dropped the weather. `inventedFigure` and that stamp are the two halves: one makes the numbers
unfabricable, the other makes them expire, and neither could have done the other's job.

**Where the station is, is a SETTING and not a topic.** `station.location` is the default for every
weather feature, so a fresh install reports its own conditions without an operator creating anything;
a `weather` topic is for somewhere ELSE, which is what a band on the format clock points at.
`station.units` decides what a listener hears, and a location may override it — the capability is
metric on the wire always, and `weather.words.ts` is the one place that changes.

**A presenter may also mention the weather on an ordinary link, and the rules it is handed under are
the OPPOSITE ones.** `BreakPromptShape.weather` is what says which: `reported` for the weather break,
where the reading is the break, and `offered` for the talk break, where it is colour on a break about
a record. The difference is the LICENCE and not the figures. Under `reported` the model may not
compare, advise or say how it feels, because a newsreader who does any of those has editorialised;
under `offered` all three are the point, since "it's sunny, get out there while it lasts" is a
presenter doing their job and is the sentence the feature was asked for. Both are held to the figures
they were shown. One block rendering both was live: the weather break's rules read `No advice about
coats or umbrellas, and nothing about how the weather makes anyone feel`, and they applied to any kind
handed a reading — so the talk break could not have said the one thing it was wanted for.

**The offer is `rotation.weatherInTalk` and it is OFF**, because the talk break is the kind this
station makes most of and the setting decides whether a weather service is asked on every link.
`WeatherSource` resolves no location for it and returns no `subject` — a location is a thing a weather
BAND was pointed at — and its four declines drop to `debug` there: they exist for an operator whose
clock asks every hour and hears silence every hour, and on a talk break nothing was passed over.

**A talk break near the weather break is not offered the reading at all.** The prompt's "most breaks are
better without it" did not hold next to a bulletin: on 2026-11-07 a talk break eight minutes after the weather
said "clear here in Atlanta with a wind of 7 miles per hour" a second time. So `WeatherSource` asks
`SegmentRepository.airsNear` whether a weather break is due within `WEATHER_SPACING_MS` (half an hour) either
side of this one, judged on `airs_at` because both are written well ahead in the same pass, and answers nothing
when one is. A failed row is not coming and does not count. A read that fails offers the reading as before,
since one repeated figure is the cheaper mistake.

**The stamp is conditional on the talk break and unconditional on the weather break, which is one
argument read from both ends.** `ModelWeatherBreakWriter` stamps `claims_reading_until` always,
because `WEATHER_SHAPE` exists to make the model state the reading and a break that reached the stamp
reported it by definition. `ModelTalkBreakWriter` asks `mentionsWeather` first, which is `claimsTime`'s
posture rather than `claimsNext`'s: the reading was offered, the prompt tells most breaks to leave it
alone, and a break that did would otherwise be reopened — and eventually dropped at hand-over — over a
claim it never made. `mentionsWeather` leans toward YES for that asymmetry, and it matches a
vocabulary per CONDITION rather than the reading's own adjective, because the reading says `clear`
and the presenter says "sunny": a test for the word the prompt showed would answer no for exactly the
break that reported the sky. What it cannot catch is a sky described in words no list anticipated,
which airs unstamped, and that floor is deliberate — the alternative is asking a model to tell us what
it just did.

**`inventedFigure` is asked through `AnswerGuard.weather` now, in `writeDecline` and `readAnswer` in
the same position**, beside the `invented-year` check it shares a doctrine with. It used to sit inside
the weather writer, after the answer had already been judged, which was fine while one kind could be
handed a reading and became two copies of one question when two could. It is not retryable, matching
`invented-year`: a fabricated measurement is not the class of mistake a nudge fixes.

**A break handed NO reading is asked the other question: did it describe the weather anyway.** Every
kind but the weather break, and a talk break with `rotation.weatherInTalk` off, is told not to reach
for the weather to set a scene, and a model will still open with "sunny out there" in a storm. So
`unofferedWeather` (`weather.figures.ts`) runs whenever `AnswerGuard.weather` is absent, beside the
figure check in both orders, as the `unoffered-weather` fault. It is the strict sibling of
`mentionsWeather`, because a yes here refuses a break where a yes there only stamps one: whole words,
only ones nobody says about anything but the sky (sunny, raining, overcast, a downpour, windy, muggy)
plus a figure in degrees, and never `storm`, `clear` or a bare `rain`. The words that look obvious and
are missing (`sunshine`, `stormy`, `chilly`, `frosty`) are missing because talk about records uses them
for a person, a relationship or a reception, and the list's own comment says which is which. Record
names are out of the script first, so "Sunny" by Bobby Hebb is a title. English only. Unlike
`invented-figure` it IS retryable: the model was not wrong about something it was given, it set a
scene the prompt said not to, which is `wrong-daypart`'s kind of mistake. A production asks the same
question of its host's turns in `checkBeat`, and not of a caller's; see
[productions](productions.md) § "What a caller may say, and what the host does with it".

## The date

**A break about the date is the bulletin's shape with the evidence rule turned all the way up.** A
bulletin may reword a headline into what an anchor would say. This may not touch its source's
sentence at all: `AlmanacBreakWriter` frames it with the year and the kind — both of which arrived
as DATA, on `AlmanacEntry` — and everything after the frame is verbatim, so the claim and the quote
are one span. That is `fact.lead.ts`'s rule, and it is the only reason a deterministic writer is
allowed anywhere near a historical claim. `AlmanacSource` is `WeatherSource`'s third sibling: it
fetches once so the floor does no network I/O, resolves the day the way the other resolves a place,
and hands both writers one substrate.

**The freshness question is answered by the DAY, and needed no new column.** A weather reading
expires because the sky moves, which is what `claims_reading_until` was built for. An entry cannot
expire: 1966 will be 1966 at the slot. What expires is the word "today" in front of it — exactly
what `segments.claims_time_from`/`until` already hold — so an almanac break stamps the station's own
calendar day and `break.claims.ts` drops it if it reaches a slot on the other side of midnight, with
no new machinery at all. The model binding stamps the CLOCK's window instead where the script really
named the time, because that window is minutes wide, is absolute, and is therefore inside the day
anyway: the narrower claim implies the wider one.

**Which day it is, is asked of `airs_at` and of the operator's zone, and both halves are
load-bearing.** `stationDay` takes the instant the words will be HEARD, so a break written at ten to
midnight is about tomorrow's date; and it reads that instant in `station.timezone`, so a station in
Auckland is not handed the server's yesterday. This is the one thing in the feature that cannot be
recovered from, because an entry fetched for the wrong day reads exactly as right as one fetched for
the right one. The day's bounds are walked an hour at a time in both directions rather than computed
from the wall clock — the first version subtracted the hours on the clock and measured a
spring-forward Sunday as 24 hours with both ends an hour out, which is `nextOccurrence`'s lesson
arriving a second time.

**A music station leans, and the lean is an ORDER rather than a cut.** Wikipedia's day is general
history: the 20th of September has thirty-odd musicians in it and the 3rd of January has four.
`almanac.lean.ts` puts the musicians first and keeps the rest behind them, and only `musicOnly`
throws them away — a filter by default would silence the station on exactly the thin days this
feature exists for. It matches ROLES (`guitarist`, `bandleader`) and nouns only music has, never
`rock`, `record`, `single`, `chart` or `concert`, each of which is a rock formation, a world record,
a single mother, a chart of the sea and the Concert of Europe. Missing a musician costs an ordering;
claiming a battle as one is the station announcing a treaty as though it were a birthday. The words
are matched whole, `news.classify.ts`'s rule, because `band` is inside `abandoned` and `opera` is
inside `operation`.

**The lean is applied in `AlmanacService` and the day is fetched UNCAPPED**, in that order and for
one reason: the four musicians in a day live among two hundred birthdays, so a limit applied
upstream cuts them away before anything can prefer them. The same read answers the tool and both
writers, so `get_this_day` and a break cannot lean differently.

**`SaidLog` is `ReadLog` one kind over, with its two hardest-won lines copied deliberately.** It is a
SINGLETON, because `AlmanacSource` is scoped and a log on it would be built empty once per job — the
inert version of this cost ten consecutive bulletins in August. And it is spent by the WRITER rather
than at selection, which is where the bulletin's version is still wrong: `ReadLog.keep` spends
headlines when a bulletin picks them, so three rewrites emptied the window and lost seven bulletins
in two hours. Here the source hands over six entries and only the one that reached a script is
marked, so a break that is declined, rewritten or dropped spends nothing. The model binding reads
back WHICH entry by the years its script named, and a script that named no year spends nothing at
all rather than guessing.

**The model's own check is `inventedFigure`'s argument one number over, and it is
`AnswerGuard.years`.** A historical claim's checkable part is its YEAR, and the set of true ones is
known exactly, so the guard refuses a script naming one the station was never given, with the
`invented-year` fault (`break.retry.ts`): a model asked about a record released in 1977 will say 1976
in a sentence no listener can fault and no shape guard can catch. The almanac writer fills it from
`permittedYears`, which reads every year the PROMPT showed (minus the quoted "you said these
recently" scripts, through `shownWithoutRecent`) plus the year the break airs. The entries are in the
prompt, so that is every entry's `year` AND every year inside the entries' own text, because
`Kathryn Crosby, American actress (born 1933)` carries a second year the station really was given.
`yearsIn` reads both sides, and it reads a year in digits from 1800 to 2099 or spelled out in English
("nineteen sixty-six"), so a spelled-out invention is caught too. A two-digit number is an age rather
than a year and gets through on purpose: "turns sixty today" is arithmetic on the two years the
station holds, the entry's and this one, and it is most of what the model is here for. Why this is the shared guard and not one of
this feature's own is two paragraphs down.

**What the prompt withholds is the part the station actually knows.** `describeDay` sends the entry
and its year and NOT the subjects' descriptions, although `AlmanacEntry.subjects` carries them and
the lean reads them: a model shown "Portuguese guitarist" beside a name treats the pair as a licence
to say which band he was in, and that sentence is indistinguishable on air from the one the station
was given. The rule beside it says so in as many words, because this is the third version of the
same failure — a bulletin must not add a detail, a forecast must not add a number, and this must not
add what it remembers, which is the hardest of the three to resist.

**The prompt also states the station's own year, because "how long ago" is a subtraction.** The
entries carry only their own years, and the 'read' wording invites the model to say how long ago one
was, so for a long time it did that sum from its own training year and got the anniversary wrong.
`describeDay` dates its header (`2026-09-20`) and says `It is 2026 now.`, and `get_this_day`
answers `thisYear` beside the entries. `StationDay.year` is read in the station's zone, so it turns
over at the station's New Year rather than the server's, and `StationDay.date` stays without one,
because it is the key an almanac answers by.

**A presenter may also mention the date on an ordinary link, on the terms the weather already
set.** `BreakPromptShape.almanac` says which: `read` for the break about the date, where the entry is
the break and the model picks one of the lines it was shown, and `offered` for the talk break, where
the day is colour on a break about a record. The licence is the difference and the evidence is not —
both terms forbid adding what the model remembers, and both are held to `AnswerGuard.years`. What
`offered` drops is the instruction to pick one at all, because a link that happens to notice an
anniversary is worth more than one that reads an almanac out.

**The offer is `rotation.dateInTalk` and it is OFF**, for `rotation.weatherInTalk`'s reason and one
of its own: the offer SPENDS. An entry a link mentions is one the band at twenty past can no longer
use, so a station that wants both is dividing one day's material, and switching that on by default
would quietly take it away from a band an operator had already placed. The source's three declines
drop to `debug` there, `WeatherSource.say`'s rule.

**Which entry a link used is answered exactly rather than by a vocabulary, which is where this
differs from `mentionsWeather`.** An entry is identified by the YEAR a script named, and
`AnswerGuard.years` has already refused every year the station did not show — so `entriesUsed` can
say with certainty which of the six a link mentioned, where the weather has to match a condition
vocabulary and lean toward yes. A link that named one claims the DAY (`claimsTime`, intersected with
any clock phrasing, which is always the narrower); a link that ignored the offer claims nothing, and
spends nothing.

**The year guard is the station's own and not this feature's.** `inventedYear` was written here as
`inventedFigure`'s counterpart and then deleted before it shipped: `AnswerGuard.years` already asks
the question, `permittedYears` already reads every year the PROMPT showed — which includes the
entries — and `yearsIn` reads "nineteen sixty-six" as well as 1966, which the bespoke check could
not. It also gives the refusal the `invented-year` fault, so it reaches `script_history.reason` and
can be counted, where a check inside the writer only ever produced a log line.

**There is no topic kind, and that is the asymmetry with the weather.** A location is a choice with
something in it (which town, in whose units) and a date is not a choice at all, so a band on the
format clock names `almanac` and no subject. What an operator does choose is the lean and the
phrasings, which are two settings rather than a row they have to create.

## Trivia

**A trivia break is the date's shape over a different substrate, and the substrate is the point.** The
obvious build is a model saying something interesting it remembers, and that is the one build this station
refuses: a claim with no source is indistinguishable on air from one with a source (§ "A claim needs its
evidence"). So `trivia` reads `deadair.facts`, every row of which already carries the URL and the quote that
support it, and needs no plugin, no setting and no topic of its own. `TriviaSource` reads it once,
`TriviaBreakWriter` frames the first claim word for word (the almanac floor's rule, and the only reason a
deterministic writer may handle a factual claim), and `ModelTriviaBreakWriter` is shown six and passes one on in
the presenter's voice.

**What it may talk about is narrower than the library, and each cut is about air rather than truth.**
`FactRepository.findTrivia` reaches a subject only through a track in `play_history`, because a library can
hold a provider's whole catalogue and trivia about an artist the station has never played is a fact about
somebody else's radio station. It leaves out a track, album or artist the operator disliked (`rating < 0`) or
suspended, so the station does not bring up in conversation what it was told not to play. It applies the talk
break's own `FACT_COOLDOWN_MS` and `MAX_FACT_CHARS` inside the query, one store under one rest, so a claim a
link said this week is not offered as trivia. And it puts a `summary` last, since an article's opening sentence
is true and is not trivia, then coldest first, then `random()`, because a store with hundreds of never-said
claims would otherwise hand over the same oldest six every time.

**Spent by the writer, from the store's own column.** `SaidLog`'s lesson again: the source reads unstamped and
the writer that put a claim in a script calls `markUsed` on that one. The floor rests the claim it framed. The
model binding rests what `mentionsFact` reads back as said, with the record coming up excluded because a
hand-back names it anyway, and rests nothing when the read-back cannot tell, `entriesUsed`'s rule: guessing
all six spends a week of material on one break. There is no in-memory log beside it because `last_used_at`
already is one, and it outlives a restart.

**The guard is the almanac's.** `AnswerGuard.years`, filled by `permittedYears` from every year the prompt
showed, which includes the claims: the most plausible invention here is the year a record came out, said
beside a claim that never named one. `showsFacts: false` keeps the notes on the record coming up out of the
prompt, because they are claims of the same kind and a model shown both braids them into one story nobody can
trace. Other figures are held only by the prompt's rule to keep them as written; there is no general
figure guard, and `inventedFigure` is the weather's.

**Its sources are kept whichever writer won.** `WriteBreakJob.keepSources` gives a floor-written break no
sources, since a phrasing reads no note; a trivia floor is the exception, because the claim IS its break. A
presenter at `trivia: 'never'` still gets the kind, since that rung withholds notes on a link and a band on the
clock is the operator asking for this outright. The claims are `timeless` in `break.freshness.ts`: nothing
about a record goes stale between the write and the slot, and none of them says "today".

## The format clock, and what a break is about

**The format clock is ROWS, and what a break is ABOUT is the operator's own word.** `rotation.clockBands` was
a settings box parsed line by line, which was right while a band was three tokens somebody could hold in their
head and stopped being right the moment a band REFERENCED something: a mistyped line is silence at a time
nobody chose, reported only in a log. `deadair.clock_bands` replaced it (`position` is the line order that was
already precedence, `enabled` is what commenting a line out did, and a check constraint keeps the anchored and
spacing shapes exclusive), edited on the schedule page because a slot and a band are one question with two
answers. `clock.bands.ts` keeps only what was always the hard half: `nextOccurrence` and the daylight-saving
care under it.

**A jingle has a band AND a floor, the way a talk break does.** An interval band of kind `jingle` is the
precise tool (one rate in the morning, another at night), and `rotation.jingleEveryMinutes` is the one number
for everybody else, as `rotation.breakEveryMinutes` is to a `talkbreak` band. The floor is the LAST walk in
`BreakPlanner.slotsFor`, after the station's talk-break spacing, so a break always has first pick of a
boundary and `blockedBy(taken)` keeps a jingle off it and off the boundary either side. Its slot carries
`jingle` as if a band had named it, so `fillBand` fills it: a recording first (`yieldsToRecordings`), the
station's own words when the library has none. It is behind `rotation.breaks`, since a jingle is the
station interrupting its music, is not scaled by the presenter's chattiness, and has no per-broadcast
override. The two rules coexist: each counts every `jingle` in the order, so the tighter one decides.

**A band at a time of day can be on chosen days** (`clock_bands.days`, migration 0122), which is what lets a
news show run on weekdays. It is `schedule_slots.days`'s shape and convention, so the two editors share one
chip row: a jsonb array of weekdays, Sunday 0, and EMPTY IS EVERY DAY. The day is read on the station's own
clock inside `nextOccurrence`, the one function every reader of a band goes through (the planner and the
three schedulers that read ahead), which steps up to eight days forward when a band has days, so a
Monday-only band asked on a Tuesday is still found and a weekend with a clock change in it is crossed
correctly. An interval band is a spacing rule with no day to be on, and its days are written empty. Both
consoles send a band's days back on a reorder, since `PUT` replaces the row; the desktop editor carries them
through unchanged and has no picker of its own yet.

**Minutes rather than an SQL `interval`**, for `starts_at_minutes`'s reason — every occurrence is computed in
JS against `Intl`, nothing does interval arithmetic in SQL, and `interval '1 mon'` is not a fixed number of
milliseconds a spacing rule could use.

What a band points at is a **topic**: `deadair.topics`, keyed by `segments.kind`, holding the
operator's own vocabulary with a `config` that is DELIBERATELY SHAPELESS (`break_requests.context`'s
rule — the code for a kind reads what it expects and nothing generic reads it). News categories are
its first kind and weather locations are the second, which is the whole reason it is a chassis rather
than a news feature and is the thing the second kind cost one file to prove; a kind declares itself to `TopicKindRegistry`
with the plugin SDK's `ConfigField`, so the console renders its form with the component that already
draws a plugin's settings and the station's. Two rules are load-bearing. `clock_bands.topic_id`
**cascades** rather than nulling, against the habit of every other reference here: a band that quietly
lost its subject would read a GENERAL bulletin under a category's name, and silence is a state an
operator can see where a wrong bulletin is not. And the subject reaches the writer through
`segments.context` — the planted sibling of a request's context, on the ROW because the words are
asked for several passes after the band claimed the slot — resolved once by `BulletinSource` or
`WeatherSource` into a `BreakSubject`, so the model binding and the floor cannot resolve it
differently. The two never both answer, because each refuses every kind but its own, which is why
`BreakRequestBuilder` reads them as a chain rather than merging them.

**A story's category is decided by three signals, ranked, and a category that matches nothing declines the
slot.** `news.classify.ts` is pure and runs on the floor as well as under the model, so it may not fetch and
may not fail. A FEED that names its own category cannot be wrong; a publisher's own LABEL is nearly as good
and is what most feeds carry; a WORD in a headline is the weakest by a distance ("chip" is a semiconductor in
one story and a shop in the next), so it catches what the first two miss and never defines a category. The
strongest signal wins rather than the sum, or a long word list would outrank a publisher who has already
sorted their own newsroom — and a word is matched as a WHOLE word, because `ai` inside "said" and "chain" is
most of a front page. Asked for a category it cannot fill, the bulletin DECLINES on the `clean-only` posture:
demand a positive match, say so on the edge through `CategoryWatch` (a singleton for `AdvisoryWatch`'s reason,
keyed by category), and never air the wrong thing under the right name. An UNBRIEFED bulletin spreads across
categories instead of taking the top three, because a wire is newest-first and three sport stories landing
together is a sports bulletin the station never announced as one; only the ORDER changes, and a story no
category claims takes its turn — on most stations the categories cover a fraction of what the feeds carry.
Eleven categories are seeded on `persona.defaults.ts`'s rule, none naming a feed (only this operator has one)
and `local` naming nothing at all, because only the operator knows their town and a guess would look as though
it worked.

**An operator may choose the general news over the silence, and the subject is dropped when they do.** A
station running forty feeds asked for it ([#329](https://github.com/robert-dean/deadair/discussions/329)):
its bands name categories the feeds often leave empty, and it would rather hear the news than nothing.
`rotation.newsCategoryFallback` is `skip` (the default, and everything above) or `general`, read through
`categoryFallback`, so anything it cannot parse is `skip`. Under `general` an empty category is read again
over the same pages with no category cut, and the bulletin goes out with NO subject. That is what keeps the
posture: both writers already say plain "News" for a bulletin with no subject, so the harbour story is never
introduced as the technology news, and nothing in either writer had to change. The pages are the ones
already fetched, since a roster asked for a category that turned out empty never settled and was read all
the way down. `CategoryWatch.empty` still fires on the edge, worded for what the station did instead, because
a band that has quietly been general news all week must not look like one that is working. A category that
is empty while the general news is too still declines, with its subject.

**A category can also be a rule about what is NEVER read, which is the same matching with the
threshold moved.** A general feed from a publisher with a deals desk carries the deals desk: this
station aired a shop's discount code, a laptop sale and an affiliate disclosure ("purchases made via
a link may earn a commission") as news, in 10 of its first 213 bulletins. Nothing detected it because
nothing was looking — the entries carry the publisher's own `Deals` label and are otherwise ordinary
items. So a category may be marked OFF AIR (`offAir` on the topic's own config, read through
`flagIsOn` because the column is edited by a form and by hand), and `keptOffAir` withholds any story
it claims. Three things differ from classifying a subject, and each of them is the point. **Any rank
is enough**, where a subject takes the strongest and can afford to be unsure: a word in a headline is
the weakest signal there is and is still a reason not to broadcast an advertisement. **The withhold
happens in `NewsService.fetchItems`**, not in the bulletin, so the bulletin, `read_news` and the news
page cannot disagree about what the station has — and it happens BEFORE the limit is applied, or a
page of shopping posts would push the real stories past the cut and then be dropped. And **an off-air
category is not a subject**: `categoriesOf` skips them, so no writer is told a story is one, `spread`
never gives one a turn, the console does not offer one on a band, and `subjectOf` resolves one to
nothing — a band written before the switch was turned on would otherwise claim its slot and decline
it forever. A station whose topics table cannot be read withholds nothing, on `categories()`' rule:
the news is read exactly as it was before any of this existed.

**A publisher's show listings are the second thing a general feed mixes in**, and `programmes` is seeded
off air beside `shopping` for it: on 2026-10-10 a bulletin read "the Wait Wait guest for October 10 is
Margo Price" as news. Its words are a listing's sentences ("guest host", "this episode", "puzzlemaster")
and never a show's name, because only the operator knows which shows their feeds carry. Like every seed,
it reaches only a station that holds no news categories yet, so an existing station adds it by hand. The
news prompt also asks for a listing to be left out, as a second line behind whatever the words miss. It
cannot protect the deterministic floor, which reads every headline it is given, so the filter upstream is
the fix and the sentence is the backstop.

**The strongest signal is stated on the FEED**, as a row on the plugin that reads it, and a category holds
only the two fields that are about the WORDS. It was a box on the category naming `pluginId:feedId` by hand:
an id derived from a name written in another form, for a feed the operator was not looking at.
`NewsService.feedCategories()` is how the two meet — the menu is asked what each feed says it is and the
stories are joined to it on the feed id, rather than a station's opinion being stamped onto somebody else's
entry — and the word is matched against the category's own key OR its label, since a category is written once
and named twice.

**A band at a time of day is a MARKER, and it is soft or hard** (`clock_bands.hard`, migration 0142). A soft
marker is what every band always was: the first boundary at or after its time, up to ten minutes late, and
dropped past that. Measured on the live station over the fortnight to 2026-11-13, that put the half-past news
on air a median of four minutes twenty late, anywhere from thirty seconds to ten minutes, and the five-past
weather about three and a half minutes late; about a third of occurrences never aired at all. A HARD marker
airs at its time exactly and never before it. See § "Hard markers" below for how. A save that does not
mention `hard` keeps what is stored (`keepingHard`), and only an explicit `false` makes a band soft: `PUT`
replaces the row, and a console built before the field existed would otherwise make the news soft by moving
it. A clock file carries the flag, and a hard band and a soft one at the same time are the same rule to an
import, so a file never adds the second.

**A clock moves between stations as a file too** (`director/clock.pack.ts`, `deadair.clock`), and a band carries its subject whole, so the file works on a station that has never heard of the category. An import appends after the last band here and everything arrives switched off. Position is precedence, so anything else would change which of this station's own rules wins a boundary, and a switched-off band cannot contest one until an operator turns it on knowing where it sits. A band whose subject is not carried whole is dropped rather than added without one, on the cascade's own argument.

**Topics move between stations as a file** (`topics/topic.pack.ts`, `deadair.topics`). A row is its kind, key, label and config, identified by kind and key. An import only adds: a key this station holds is left exactly as it is, and a label never overwrites one an operator here chose. A topic has no switch and needs none, because it does nothing until a band points at it. A kind this station has not registered is added and flagged in the preview, on `TopicsService`'s own rule that such a row is inert.

## Hard markers

A hard marker is a clock band with `hard` set. It airs at its time exactly, and never before it.

**When the order runs late, the record in the way is cut, and it is decided twice.** The planner's anchored
walk takes the same boundary a soft marker would, the first at or after the time, and asks `canLandOnTime`
(`director/hard.marker.ts`) whether the record in front of it can be cut to end on the time: it has to be a
record (speech is never cut), play at least thirty seconds first, and lose no more than
`rotation.hardMarkerMaxCutSeconds` (two minutes by default; zero never cuts). If it can, the slot is claimed
with the TARGET as its `airsAt`, so the words are about the moment they are heard, and the planted item
carries `hardAt`. If it cannot, the marker lands soft and the log says why, because an operator who asked
for the news on the dot should be able to find out why it was not. That first decision is made against the
projection, which is a lower bound and minutes ahead of air. The second is exact: when the director prepares
the record in front of a `hardAt` item it sets `RundownItem.endBy`, and the pusher, which with a lead of one
hands that record over while exactly one item is airing, turns it into a cut point from that item's observed
start, its length and the blend between them (`playout/end.by.ts`). The cut is placed half a second LATE,
because every error left there has a direction and a marker a moment after its time is on time while one a
moment before is early. The player fades the last three seconds out and ends on the cut (see
[`playout.md`](playout.md) and `stream/cut.check.liq`). A record that ends before the time anyway is left
alone, as is one whose start cannot be known, and one that would play less than its own fade.

**The projection puts a cut marker on its time** (`air.clock.ts`), and everything behind it with it, so the
next walk does not plant the same occurrence again and the bands behind it are planned against the clock the
listener hears. Only when the item in front is a record that starts before the time, since that is the only
thing a cut can take seconds from. `hardAt` rides the lineup row (`station.lineup.repository.ts`), so a
restart keeps it. A link said over a record's end never rides the record in front of a hard marker: the
marker airs after the cut, not over the record.

**When the order runs early, the marker waits behind a bed.** `waitBefore` (`hard.marker.ts`) asks whether
the boundary BEFORE the time can take it: one the walk may still plant at, reached before the time, a wait no
longer than `rotation.hardMarkerMaxWaitSeconds` (a minute by default; zero never waits), and a `bed` recording
at least thirty seconds longer than the wait, since the wait is measured against a projection minutes ahead
of air. Where waiting and cutting are both possible the walk takes whichever moves the order less, and where
the wait's boundary has a break beside it the cut is taken instead. A wait plants two items at that boundary:
the bed, as a fill running to the time, and the marker behind it with `hardAt`, both against the time rather
than the projection. The bed is drawn own-first and never the one drawn last, and it is chosen BEFORE the
marker is planted, because a marker planted where it waits with nothing in front of it would air early. The
shelf is read only when a band is hard, through `listBeds`: the same music beds a show's breaks air over
([`render.md`](render.md) § "Beds"), kept off `listReady` so a band can never draw one as a break, and scoped to the show on
air the same way. Until a station has a bed, a hard marker never waits, and lands by cutting or soft. A bed
under a break is mixed into the break's audio at render; a bed a marker waits behind airs as an item of its
own and is cut at hand-over, because only the hand-over knows how long the wait really is.

**Where the pusher's start comes from, and the one way a marker is still early.** The record in front of a
cut is measured from the item on air: its observed start plus its length, or the player's own reading of
what is left when that says it ends SOONER (`nextStartsAt`). The earlier is taken because the observed start
is when this process first saw the item, which after a restart is the restart, minutes into the record; a
start read that late cut the next record minutes short and put the marker early, and an earlier start can
only make it play longer. What nothing at hand-over can do is lengthen anything: when the order reaches a
marker sooner than the planner sized it for (a record taken out or skipped in front of it, a break dropped
by its claim check, a bed missing), the record in front ends before the time or the bed runs out, and the
marker airs early. That is reported rather than silent: the pusher warns with how early (`earlyByMs`), and
the director warns when the bed itself is skipped. Re-planting a longer bed when the order moves is the fix
that would close it, and is not built.

**A fill is a recording that runs to an instant and no further** (`StationLineupSegmentItem.fillTo`). It is
what waiting is made of: planted in front of a hard marker the order reaches early, handed over with `endBy`
and `fill`, and cut by the pusher at whatever is left, down to a tenth of a second when the order has caught
up, since a fill played whole puts the marker behind it late. The projection gives it exactly the time it
fills. Its fade is three seconds or half of what is left, whichever is less: in the pinned image a
one-second fill told to fade over its whole length never faded, and a two-second one fading over its last
second fell cleanly to nothing on the cut, with the next item starting on the instant either way.

## Kinds an operator writes

**A kind of break can be a ROW, and what it costs is that it has no floor.** `deadair.break_kinds`
(migration 0117, [#24](https://github.com/robert-dean/deadair/discussions/24)) holds a key, a name, a
brief in the operator's prose, rules of its own, and the four data fields of `BreakPromptShape` a kind
may set: `showsPrevious`, `showsPlayed`, `showsFacts`, `showsNotebook`. `AuthoredKinds` hands every
switched-on row to the registry as a `BreakKindClaimant`, and `AuthoredBreakWriter` turns one into a
shape (the station's own framing sentence, then the brief, as `job`) and writes it through
`writeWithModel`, so it is guarded exactly as the station's own model writers are. A band on the format
clock names it like any other kind, and it is spaced like the other band-driven kinds rather than as one
of the station's own breaks (`isStationKind`). Five things are load-bearing.

**Prose only.** A kind that fetched live data would be code, and code here is a plugin with everything
`packages/plugin-sdk/CLAUDE.md` § "Trust and egress" says about one. Subjects from `topics` are not
offered either: `BulletinSource` and `WeatherSource` each refuse every kind but their own, so a kind
that took subjects would need its own design rather than borrowing theirs.

**No row can switch a refusal off.** A kind's rules are APPENDED to the shared list, never in place of
it, and the guard is built in the writer rather than from anything on the row: the cue check, the year
rule (`permittedYears`, with past scripts stripped by `shownWithoutRecent`, which matters most for a
brief that invites a memory), the lyrics check and everything `writeWithModel` applies to every kind.
`mustNameRecord`, latitude, cues, pads, deliveries, stories, the weather and the date stay off, because
each is a decision about what a kind is for that the station made for its own, and a field that could
turn one on would be a field that could turn a check off. A record the row says not to show is taken out
of the REQUEST, not only hidden by the shape, for `ModelChangeoverWriter`'s reason: the guard and the
claims read the request.

**No floor, so no claim without a model.** Every kind the station ships has a floor that cannot fail.
A poem about the moment has no honest deterministic version, and a floor of the operator's own lines
would make a kind into a phrasing, which is the reading of #24 it warns against: a kind is what the
station is trying to say, a phrasing is what it says when it cannot. So `AuthoredKinds.kindsNow`
answers nothing while `llm.breakWriter` is off or nothing can generate, and that one answer makes the
registry unable to write the kind, the planner pass the band over and `producibleKinds` leave it off
the clock, with no second check anywhere to agree with it. A single-writer kind is also outside
`BreakFloorWatch`, which only watches a model in front of a floor.

**Off when written, and the key is for life.** `enabled` defaults false, so an operator reads a kind
back before it airs, and an import arrives the same way: `deadair.break-kinds/1` (`break.kind.file.ts`)
carries no id, no place and no switch, and every kind it writes, new or rewritten, lands off. A key
already held is skipped unless the import names it in `replace`, because a key match is not consent,
and a key the station makes itself is refused per kind rather than failing the file. Preview and import
both run `planImport`, so what the preview said is what happens, and the import is all or nothing inside
the request's transaction. The key is what a band asks for and what
every planted segment carries, so `BreakKindsService` refuses a change to it and refuses a delete while a
band names it; the band is the operator's to remove first, because that is the edit whose consequence
they can see. A key the station already makes is refused at the form (a listed writer's kind, a produced
or carried kind, `ident`), and the registry ignores such a claim anyway (`BreakWriterRegistry.writersOf`).

**Read from memory, refreshed after commit.** The planner asks `canWrite` on every pass and cannot
wait on a read, so `BreakKindCatalog` holds the switched-on rows in a map, read at the director's
`ready` before its first pass and again from `AfterCommit` after every save, never inside the save's
transaction, where it would read the table as it stood before. A failed read leaves the map as it was.

## The station's language

**One language per station, and it is `stream.language`.** The key Icecast's `Content-Language` already
came from, rather than a second one, because it was documented as "the language of what is broadcast" and
two settings answering one question can only disagree. `stationLanguage` in `stream.settings.ts` reads it
and answers `undefined` for English (empty, `en`, or any `en-*`), and every branch in the tree is on that
`undefined`. So an English station is not a station with `language: 'en'`: its prompts, checks and floors are
byte for byte what they were before a station could be anything else, and the tests that pin English were
left untouched to prove it.

**The prompt stays in English and says what to write in.** `languageRule` (`shared/language.name.ts`) is the
last line of the system turn, after the persona's reminder, because it is the instruction every other one is
subject to and the end is where a model weighs most. It names the source material on purpose: a record's
facts, a headline and a persona's sheet are usually in English whatever the station broadcasts in, and a
model handed English text drifts back into English unless told the source and the air may differ. Titles
and names are kept as written, since a translated title names a record that does not exist. The same rule
closes every production beat, and a production's PLAN is only told the audience, because a plan is never
read out. The two places the prompt handed over English words to copy verbatim (the clock phrase and the
greeting) hand them over as meaning instead: "the German for 'good morning'".

**The checks on an answer do one of three things outside English, and which one is decided by how each
would fail.** Built on English words, most of them would not refuse a German break; they would simply
never fire. That is a guard lost silently, and saying so in the code is what makes it a decision.

- **Stand down**: the cue frames (`misCuedIn`), the three clock checks (`contradictsDayPart`,
  `namesWrongTimeOfDay`, `namesWrongSky`), spoken years (digit years are still checked), the worn-words
  nag (`overusedWords`, whose stop list is English and would name "nicht" as a habit), and a production's
  `OPENING`.
- **Loosened**, because these WOULD fire, and refuse good breaks: a persona marker takes any ending of up to
  three letters and an elided article in front (`schönen`, `l'amour`) instead of English's inflections; a
  record name counts in the German genitive (`Metallicas`); and a figure check reads `17,5` as one number
  and `21.30`, `21h30` and `24.` as times and dates rather than invented measurements.
- **Fail safe**, where the check decides a CLAIM rather than a refusal: a break offered the time is stamped
  as having said it (`timeClaimFor`), a break offered a reading as having reported it, and a story's anchor
  words have to be seven letters or more, a crude stand-in for a stop list the language does not have. The
  first two cost a break that did not make a claim the claim's expiry, where the other direction airs a
  stale time or reading; the third costs a story told only in short words being offered again. A claim
  nobody could read opens `UNREAD_CLAIM_EARLY_MS` (15 minutes) ahead of its window, because an early break
  is dropped rather than rewritten, and bulletins that never named the time were being lost that way. A break
  that did say the time can air that far ahead of it. Running late is held to the window as before.

The English tables were not translated. Adding a language properly is a table per check, and every one of
them is currently a single English constant.

**Outside English the station's own phrasings are not a floor.** `parseTemplates` falls back to nothing
rather than to the built-in English set, and the values the station can only fill in English (the time,
the part of the day, the day of the week, the greeting, the weather and almanac reports) are left out of what a template may use, so a German phrasing
that names one does not fit. The operator's lines and a persona's still apply. What that costs is real and
chosen: a break whose model declined and which nobody wrote a phrasing for is dropped, and a warm-up, a
jingle or a dedication (none of which has a model in front of it, or a box for other lines in the last case)
airs only if somebody wrote it in the station's language. An English sentence on a French station is worse.

## The record of what was written

**Everything the station writes is kept.** `deadair.script_history`, one row per write ATTEMPT,
append-only and with no `updated_at` — a correction is another attempt, which is another row. It
outlives its segment (`on delete set null`, denormalised), holds the writer, the model, the template,
the neighbours, the token counts and the duration, and is swept nightly against
`render.scriptHistoryDays`. The prompt and the raw answer are kept only while `llm.captureWrites` is
on, which is a switch for an evening of prompt tuning rather than a default. The READING a model chose
(`delivery`, migration 0026) is kept always, beside the script, because it is part of what was
written: a record of a hushed break that did not say so is a record of a different break, and the raw
answer that would also show it is the part that is usually not there.
