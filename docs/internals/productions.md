# Internals: productions and callers

A programme that airs as a block in the middle of somebody's broadcast: who is cast, how long a turn
is, how the beats are joined, and what a caller may say that a presenter may not.

Every paragraph here records a measured failure and the fix that was chosen over the obvious one.
Read the ones covering whatever you are about to change. The always-loaded index is
[`CLAUDE.md`](../../CLAUDE.md).

## Who a caller is

**Somebody can PHONE IN, and everything about that is decided host-side rather than by the model.**
`personas.kind` was `host` or `caller` (it is a set, `kinds`, since migration 0103; see `personas.md` § "Kinds") — not null, defaulting to `host`, which is a correction to
[personas](https://github.com/robert-dean/deadair/discussions/25) §1: it sketched the column nullable with a `(station_key, kind)` unique index "with
nulls distinct", and nulls distinct is Postgres's default, so two null-kind rows would not conflict and the
station could have TWO active hosts. A caller can never be active at all, refused by
`personas_caller_not_default_check` as well as by `PersonasService.setDefaultHost`, and it ships with no `templates`
because phrasings are the STATION's floor under a break and a phone-in whose caller was written by a template
is a phone-in with nobody on the phone. Five callers seed, both speech plugins map them, and the roster is
five rather than six because the two shipped maps must name the SAME slots and sharing a voice with a host is
the one thing they may not do — the two are in one programme talking to each other. A caller reaches a
listener only inside a PRODUCTION (`productions.casting`, decided by the first pass that runs rather than at
commission, since the clock reads three hours ahead and the roster can change in between), and there are three
ways to ask for one: an anchored clock band, the on-air page's own button, and a broadcast told to take them.

**Being active is not the only way onto the air, and the second way was open.** `defaultHost` is the
station's own host and is the half those two refusals cover; a BROADCAST names its own host
separately, and `DirectorConsoleService.recast` checked only that the persona existed. The console
handed the operator the whole roster in that menu, so a caller picked from it presented the show and
`SegmentRepository.recast` rewrote every break in the tail in its character. `recast` refuses a
caller now, with the sentence `setDefaultHost` uses, and every console surface that OFFERS a host
narrows the list through `presents` in `apps/web/src/components/personas/persona.kind.ts` — the
on-air menu, "Hosted by" on a slot or a briefing, a production's presenter and the auditions page.
`GET /personas` answers with hosts and callers together, because the personas page draws both, so
narrowing it is each SURFACE's own job and three of them had never done it.

**`putOnAir` still takes a persona id on trust**, deliberately and for a reason that has nothing to
do with callers: refusing to go on air over an id that has since been deleted would be the station
declining to broadcast. So a caller id posted straight to `PUT /director/air` still binds, and only
the console's own narrowing keeps that from being reachable by hand. Closing it means deciding what
a broadcast does with a host it may not use — drop back to the station's own, or refuse the
broadcast — which is a different question from this one and has not been answered.

**A caller can be tied to the hosts it rings in to, and a tie is a RESTRICTION rather than a
preference.** `deadair.caller_hosts` (migration 0045) holds one row per caller and host, and
`PersonaRepository.castable(hostId)` answers the callers tied to that host plus every caller tied
to nobody, so the roster was built without ties and still casts exactly as it did. The obvious
alternative was to put a host's regulars first; that makes every phone-in on the show the same
regular, and it still lets the foil written for one presenter ring the breakfast show when the
regulars run out. So the tie narrows who may ring and the least-recently-heard rotation runs
unchanged over what is left. The host it is matched against is the one `ProductionCaster` RESOLVES
through `presenting` — the programme's own, or the station's behind it — because that is who the
listener hears take the call, and a station presenting as nobody casts only the untied. The ties are
rows with foreign keys rather than a list of ids on the sheet, on `clock_bands`' argument that a row
can carry a foreign key, and both ends cascade: deleting a host unties its callers rather than
silencing them, which is the call `schedule_slots.persona_id` makes with `set null`. A host rewritten
as something that cannot present is untied the same way. `PersonasService` refuses ties on a character
that is neither a caller nor a guest and to anything but a host, since the table checks neither kind, and a caller saved without `hosts` is untied, because the
console leaves an empty field out and "leave them alone" would make the last tie impossible to
remove. Ties do not travel in a persona file (they name this station's ids) and an import leaves
them alone. **Tying a caller to a SHOW is not built**: a production records no schedule slot, so it
would need `productions.slot_id` taken from `lineup.slotId` where `DirectorService` commissions, and
the desk's Take a call passing the slot it is airing.

## A guest in the studio

**A `visit` is a phone-in with the guest in the room, and almost every rule above is about that
rather than about the telephone.** The cast role `guest` sits beside `caller`, and `isVisitor` is the
question most code was really asking when it tested for a caller: who opens and closes (the host),
who answers at more length (`GUEST_TURN_WEIGHT`, a little above a caller's, because a guest was invited
in to talk), who has no soundboard, whose first turn may greet, whose story is offered on that first
turn. What differs is WHERE they are. A guest is told they are in the studio, greets the host as a
guest rather than as somebody who rang, and is welcomed on ("joining me in the studio is…") and
thanked for dropping by. A guest uses the presenter's cues, not a caller's telephone throat-clears,
and is held to the unoffered-weather check like the host, because a guest is under the station's sky.

**A visit casts exactly one guest, and fails rather than air the host alone.** `ProductionCaster`
reads `castable(host, 'guest', onTheShow)` (the same ties a caller has, least recently heard first, and
never anybody already presenting the broadcast, since a host may be a guest too). A phone-in
with nobody to ring falls back to the presenter, which still sounds like the station; a visit with no
guest would be the host talking for minutes under a guest's billing, so the caster throws and the
production is failed with the reason. `visit` is a production kind by default and a dialogue kind
whatever `render.dialogueKinds` says, so a station that wrote that setting before visits existed does
not get monologues by having written it. Guests ship with no defaults: an operator writes them, and
gives each a voice, on the Personas page.

## Banter between co-hosts

**A `banter` is the show's presenters trading lines, and a co-host is a second voice who is not a
visitor.** The cast role `cohost` is `besideTheLead` (so the lead opens and closes and the co-hosts take
the turns between, on `speakerOrder`'s pattern) and NOT `isVisitor`: a co-host is at the desk, so they
get a presenter's cues, soundboard and weather rule, and the prompt frames them as co-presenting rather
than as somebody who rang or dropped by. `COHOST_TURN_WEIGHT` is about the lead's, because peers trade
lines rather than one asking and the other answering. The lead's first beat brings the others in by
name, a co-host's first turn answers being brought in without welcoming anybody, and the lead's last
beat wraps up and hands back to the music. **The lead's first beat is told the show is already under way**: a
banter is never the top of the show (the changeover is), and "the OPENING beat" read as one, so on 2026-10-21 all
four banters opened with the chant Wayne's sheet keeps for the start of the show. The caster reads the co-hosts off the running order of the
broadcast the banter airs in (tonight's, which is where a visiting co-host's night is stamped) and
throws, as a visit does, when nobody presents beside the host. `banter` is a default production kind
and always a dialogue kind; a `banter` band on the format clock is how a station asks for a few a show.
**The scheduler passes a `banter` band over on a show with nobody beside the host** (`coHosted` on
`BroadcastContext`, from the running order's co-hosts): the band is station-wide, and commissioning it
anyway left a failed row on Productions every hour it came round. It is asked again every pass, so a
slot inside the read-ahead is still commissioned once a co-hosted show is the one on. A banter asked
for by hand on such a night still fails at the caster, which says why.

**A show with co-hosts gets a banter without a band**, every `rotation.banterEveryMinutes` (thirty by
default, `0` for none), on the standing call-in's terms (`ProductionScheduler.standingBanter` through
`keepUp`): spaced from the last banter this BROADCAST aired, the first as soon as it can be made, none
while one is still being made. It is not a switch a broadcast answers, unlike `callins`, because naming
co-hosts is already the show asking for presenters trading lines, and a second switch is a feature that
is inert until somebody finds it. `resolveRules` zeroes it for a setlist, a feature and any broadcast
with `breaks` off, since a banter is the presenters talking. `standingIn` counts a band's banters too,
so a station with both does not get two back to back, and taking `banter` out of
`render.productionKinds` stops this as it stops the band.

**A banter nobody briefed is about the host's show, and nobody rang** (`CallSubject.banter`, set by
`callSubjectOf` for a cast of presenters with no visitor in it). It shares the phone-in's subject rule,
since the host's preoccupation is still what the programme is about (on about half of them; the rest are about the records, below), but not its wording: until
20 October the shared passage said that was "why the caller rang, and it is what the call is about", which
reached the outline and every beat, so once outlines worked every banter was planned around a caller nobody
cast (one's first beat was titled "The Caller's Grievance") and aired "we have a caller on the line". The
banter form says it is what the presenters talk about, and the records form says the same of the records.
`production.prompt.test.ts` holds a banter's outline and turns to never mentioning a caller, a call or
ringing, so a new rule worded for phone-ins that leaks into the shared passages is caught there.

**Half the banters are about what the show just played** (`banterIsAboutTheRecords` in
`production.caster.ts`, at `BANTER_RECORDS_SHARE`). The caster hands the host the broadcast's last
`CALL_RECORDS` plays with their notes, exactly as it does for a keen host's phone-in, and `recordsLine`
makes them the subject, with the host's preoccupation kept as their take on them. A keen host's banters
are about the records every time. Until 2026-12-01 every banter was about a preoccupation, and Wayne's
World showed what that costs: one draw from six subjects every thirty minutes, so the same one came round
twice in forty minutes, and the co-host's draw (over the same id and a list of the same length) landed on
the same partner subject every time. The share is drawn with `drawOf`, salted, rather than `rotationOf`,
so it is independent of the preoccupation spread over that id, and deterministic, so a re-cast banter keeps
its subject. The records are read once, at cast time, as a phone-in's are. The banter is the one place a
host who is not keen is handed records; a call still never is (below). The share is a constant, not a
setting, and no persona field changes it. A read that fails costs the records and never the banter.

**A banter hears the operator's talk direction, and a call never does.** `ProduceProductionJob.directionFor`
reads it for a cast of presenters with nobody visiting, against `scheduledFor` (now for a standing banter, on
`whenItAirs`' terms), and every beat is told it in the break prompt's own words (`directionNote`). A phone-in or
a guest never hears it and the table is not even read for one: the note is the station's to its presenters, and
a caller is somebody from outside the studio, which is the same reason a call never inherits the brief. The
prompt checks again (`banter && !caller`), so a request that carried one by mistake still renders nothing. A
beat that copies six words of it in a row is corrected by `directionFaults` beside `recordFaults` in the DRAFT
pass, because most stations write banter `outlined` and have no check pass, and in the check pass too. Naming
its subject is never refused; `docs/internals/breaks.md` § "The talk direction" says why.

## Commissioning one

**All three commission through one path** and every one of them hands over the SHOW — a production airs as a
block in the middle of somebody's broadcast, and one that inherited neither its brief nor its host is a
phone-in about nothing in particular presented by the station's default persona rather than by whoever's
programme it interrupts. The standing one is `ResolvedRules.callins`, a per-broadcast rule with NO station setting behind it (absent is off; `rotation.callins` was removed because a broadcast that said nothing inherited it invisibly), beside `breaks`
rather than under it (a break is the station talking and a call is a programme, so a station that wants a DJ
has said nothing about wanting a phone-in) with its own spacing for the same reason, and it is idempotent by
TABLE READ in a fixed order: one unsettled call-in for this broadcast means one is coming, and the spacing
clock does not start until it AIRS, so checking the spacing first would queue a switchboard. Nine things are
load-bearing, in two halves: how long a turn is and who takes it, then what a caller may say.

**A band naming one of the station's own shows is not commissioned here.** `ProductionScheduler` passes it
over and `OwnShowScheduler` asks the show for it through the Podcasts page's own call, so it takes the
SHOW's presenter and subject rather than the broadcast's: an evening news edition is not about the
playlist it interrupts. See `podcasts.md` § "Shows the station makes".

**The same rule decides whether a finished call is PLACED, not only whether one is commissioned**
(`standingCall` in `director/production.shelf.ts`). A call takes minutes to make, so the broadcast that
asked for it is often not the one on air when it is ready, and a playlist put on with no calls used to air
the previous show's caller. `injectProductions` now leaves a standing call `ready` in a broadcast whose
`callins` is off, where a later show that takes calls can still use it and the shelf life retires it
otherwise. A call with a slot (the format clock's) or an actor (the desk's Take a call) is exempt: both are
instructions the broadcast's rule has no say over. **A banter and a visit are exempt too**: both are dialogue
kinds and neither is a call, and a standing banter has no slot and no actor, so until 20 October every one
on a co-hosted show that took no calls was finished, skipped on every pass and retired an hour later, and
the one waiting to expire was what stopped the next being commissioned. Not one aired that week.

**A call nobody briefed is about the HOST's show, and the caller comes at it their own way**
(`callSubjectOf` in `production.cast.ts`). With nothing to plan around, the outline invented a subject and
every turn obeyed it: the conspiracy host's first live call was a chat about a community garden, because a
preoccupation reaches a turn as a lean and no turn can hold a lean against an outline's throughline. The first
fix made the CALLER's preoccupation the subject, on the argument that a phone-in is the caller's call. It is
not: a phone-in is the host's show, and a caller rung in about truck-stop coffee is the same call on the
conspiracy show and the countdown. So the host's preoccupation is what the programme is about, told to the
outline and to every turn in one shared passage, and the caller's is framed as their angle on it rather than a
second subject, since two subjects side by side are two people each talking about their own thing. A host with
nothing on their mind falls back to the caller's. A brief always wins.

**A call never inherits the broadcast's brief**, which is why the paragraph above ever runs. A broadcast's
brief is what it PLAYS, and for a day every call on the conspiracy show was handed "Metallica, Megadeth,
Slayer, Ozzy and similar" as what was asked for, so it beat both preoccupations and the callers talked about
records. `ProductionScheduler.showBrief` withholds it from every dialogue kind, on the band path and the standing
one, while a monologue band keeps it; the desk's Take a call no longer seeds its box with it, so only a subject
an operator typed for the call itself reaches one as a brief.

**A host whose show is the records brings them to the call** (`ProductionCaster.records`). The countdown host's
callers should be on about the artists and the tracks, and a call is handed no records at all, so for a
presenter at `trivia: 'keen'` the caster reads the last `CALL_RECORDS` plays of the broadcast the call was
commissioned in, with two facts each spread across the levels, and puts them on the HOST's cast member. On the
cast rather than read per pass, on `preoccupation`'s argument: the show plays on while a call is written, and
an outline planned around three records whose turns were told about three others is a call about nothing.
`callSubjectOf` then makes the records the subject, the host's preoccupation their take on them and the
caller's their angle on one; the notes under a record are all anybody on the call may state about it, and that
sentence replaces the outline's "the station knows nothing about any record" paragraph rather than joining it.
Every other host's callers get no records, since a list of titles in a prompt is a call about the titles. That
includes `trivia: 'always'`: one fact beside a link's patter is not a show about the records. The
read is best-effort: a failure costs the records and the call falls back to the host's preoccupation. A
persona row seeded before the countdown sheet gained `keen` (2026-09-22) does not have it, since seeds never
overwrite a row.

## What it may state as fact

**A production given notes says nothing as fact that the notes do not give** (`productions.notes`,
`beatNotes` in `production.plan.ts`). Every pass runs with no tools, and `groundingRules` keeps a beat to the
general thing wherever it is not certain, so a podcast about a subject used to be the model's general
knowledge with every specific taken out: true, and saying very little. Notes are the specifics it is allowed.

**They reach the outline through the item slot that was already there and never filled.** `OutlineRequest.items`
and `OutlineBeat.itemIndexes` were written for a production handed things to cover, and the job passed neither:
`coerceOutline` was called with an item count of zero, so an index the model named was dropped as out of range.
The outline is now handed the notes by index and told to give every beat the ones it covers, and each beat is
handed only its own. That is also the context argument at the top of `production.prompt.ts`: a beat never
carries the whole list, let alone the text the notes were taken from.

**The station divides them whenever the model did not**: a `quick` production, an outline the model could not
make twice, or an outline that named no notes at all. The last one matters most. Left alone, every beat would
be told the notes are everything the station knows and then be handed none, which is a grounded programme
that says nothing, so `beatNotes` treats it exactly like no outline and spreads them with `spreadItems`.

**The sentence is `recordsLine`'s, moved from records to notes** (`NOTES_ARE_EVERYTHING`), and it replaces
the outline's "no source material" block rather than joining it, for the reason the records version gives:
two rules that disagree produce neither. A beat of a grounded programme that carries no notes (an opening, a
link, a close) is told to state no facts at all (`NOTES_ELSEWHERE`), since the general rules would let it reach
for the very specifics the notes were there to supply. The notes also count as raised for the check pass, so a
programme whose notes put a storm in it is not refused for mentioning the weather.

**No beat knows the records either side of it, and every beat is told so** (`NO_RECORD_PLAYING`,
`recordRules` in `production.prompt.ts`). A production is written minutes before the director places it, so the
record before and the record after are not facts at writing time and no beat is handed either. Nothing said so,
and a persona sheet written for breaks says the opposite: on 2026-10-20 a Wayne's World banter aired with Garth,
whose sheet says "name the record and who made it" and to air-drum along to it, announcing "Blue Monday by New
Order" as "this next song" in three of his four turns, a record nothing on the station had mentioned, between
Thundermother and Slash. So every turn is told nothing plays under it, not to introduce a record or back-announce one, each named in the words a presenter uses ("this next song", "that was", "you just heard"),
and to name none at all, or none it was not given when the programme has a brief, notes or a countdown host's
records. A speaker with a sheet is told the sheet's record rules are for breaks. The outline is told to plan no
turn that cues one, since a beat brief that does would be a rule the beat then has to fight. The `check` pass
refuses "this/the next song, record, track, tune or cut" and nothing wider, because "coming up" and "here's" are
conversation. It also refuses a bare credit, "Title by Artist" with both sides capitalised and "by" not
(`recordNobodyGave`), unless the record shares a title or artist with the programme's records, brief or notes, the
"artist" is somebody on the programme or the station, or a one-word "title" opens a sentence that carries on past
the artist ("Inspired by Wayne, I built"). One standing as its own sentence is a credit: Garth's "We fear change.
Dreams by The Dreamers." aired on 2026-10-21 through the wider exemption that came first.
Run over the live station's last 455 production beats it fired 19 times and every one named a record, several of
them invented ("Echoes of Steel by Neon Pulse"). The other direction is refused the same way (`backAnnounced`), in
the five shapes the station's own talk breaks back-announce in: a capitalised run straight after "that was",
"that's been" or "you just heard" (opening with a bracket allowed), a title in any case followed by a comma and a
credit ("That was honeybee, from Olivia Rodrigo"), a quoted title a few words after the frame, a credit later in a
sentence about something heard, and an act named in front of the frame ("that Iron Maiden, that was bloody
powerful"). The name must not be shouted, somebody on the programme, a day, a month or a pronoun, or anything
handed. Only one of the station's 462 production beats had ever used such a frame, so it was measured on the 409
talk breaks that do: it caught 316, every one a record or an artist, and none of the production beats. A frame with NO name after it is refused too
(`bareBackAnnounce`: "that was heavy", "that one was loud", "we just heard"), because it is a reaction to a record
as if one had just played. "That was" counts only where it opens a clause, at the start of a sentence, after a
comma or a dash, or after a word a presenter reacts with ("well", "wow", "perhaps"), since a relative clause has
none of those ("a bridge that was omitted for air play", the one production beat that ever said "that was"). A
clause about a person stands it down ("that was me singing", "the worst week of my year"): a first- or
second-person word or a cast name between the frame and the next comma, so "that was bloody heavy, I mean" is
still refused. Together the shapes catch 386 of those 409 breaks and none of the 462 production beats. **A reaction
to the other speaker is let through**: in the first twenty words (`REACTION_WORDS`) of a turn that answers
somebody else, a bare frame is a reply to them ("That was so close, Wayne"), since the beat prompt tells that turn
to answer what was just said before anything else. Further in, or in a turn that answers nobody, it is about a
record again, and a NAMED back-announce is refused wherever it is. Both passes ask the same question of the
cast: whether the turn before this one was somebody else's. "That has been" is not a frame: on those
breaks it was a relative clause ("a quartet that has been rather consistent"). **Those are the part of the check the DRAFT pass runs too**
(`recordFaults`), all three, because `outlined` and `quick` have no check pass and a record named is one a listener waits
for and never hears, where every other check is a matter of quality the mode pays for. It asks once more with the
correction before the next turn is handed the words as its run-in, and keeps the first attempt when the rewrite
comes back empty or throws, on the check pass's own terms. Handing a banter the real next record is not built: it would mean writing after placement, or
re-writing a turn when the order moves, and naming none is true either way.

**A production handed sources and no notes is researched before it is written** (`production.research.ts`,
the `research` pass, state `researching`). Nobody types notes for a podcast about a long article, so the
research pass reads each source in chunks of up to eight thousand characters, three chunks at most, asks the
model for short claims with the words in the source that state each one, and keeps a claim only when those
words really are there. That check is `enrichment/fact.model.ts`'s `readClaims` and `occurs`, reused rather
than rewritten: they were written for encyclopaedia articles about records, and the verification has nothing
to do with records. Only the prompt is new. What survives, at most eight notes a source and twenty-four in
all, is written as the notes with the row handed back to `planned`, so a restart finds a production with
notes and goes straight to the pass its mode starts with.

**Research belongs to no writing mode.** `firstPass` starts a production at `research` whenever it has
sources and no notes, whatever its mode, and `nextPass` hands on from `research` to the first pass of the
mode's own chain. Each chunk is its own model call at the production's own priority, with the cancellation
asked about between them, on #27's rule that a pass is never one long hold.

**A source can be only an address**, and the research pass reads it first (`SourceReader`,
`readAddresses`). The station does not open pages from Node: `host.fetch` is a plugin's, behind the plugin's
own network grant, and a page an operator names is on no allowlist a manifest could write down. So it asks a
news plugin that implements the optional `readPage`, which is the RSS plugin: it already opens whatever page a
feed links to under a `network.open` grant the operator answered, and that grant's private-address check
applies here as well. What was read is written back onto the row, title and all, before any notes are taken,
so a restart reads nothing twice and an operator can see afterwards what the page said. A page nothing could
read fails the production with the site's name, since a programme about that page made without it is not the
programme somebody asked for. An address that is not http or https is refused when the production is asked
for (`isWebAddress`). **The RSS grant's approval covers this without asking again**: grants are keyed by
plugin and capability, not by the reason text, so widening the reason to name this use changed what an
existing approval allows. Only an operator can give a production an address.

**A production can be asked to research itself** (`productions.research`, `TopicResearcher`). Handed nothing to
read and no notes, it still starts at the research pass, which asks every enrichment plugin implementing the
optional `enrichTopic` for pages about its brief, keeps at most four, writes them onto the row as its sources and
takes notes from them as from any other. In practice that is the web search plugin, which searches only the
operator's trusted sites and reads only what it finds there: the line websearch draws everywhere, that the station
quotes sites its operator chose and never whatever an engine ranked first, and one the host's allowlist enforces
rather than anything here. A flag rather than sources found at commission, because finding them is a search and
several page reads, which is a pass's work and not a request's. Finding nothing fails the production with
"no trusted site had anything on this"; nothing installed that can research fails it saying what to install.

**A research pass that finds nothing fails the production** rather than letting it be written from general
knowledge. Somebody who handed it an article asked for a programme about that article, and the station's
general knowledge said vaguely is a different programme. The sources are kept beside the notes, so "where did
it get that" has an answer after it has aired.

## How long a turn is, and who takes it

**Who says a turn is arithmetic**: `OutlineBeat.lead` is deleted and `BeatPlan.speaker` replaced it, on
`production.plan.ts`'s own rule about how long a beat is — a model naming somebody the production was not
given is a turn drafted as one character and rendered in another's voice, silently — and the outline is TOLD
the assignment so it can plan content that fits.

**A turn is not a beat**: `TURN_BAND` is 15/30/60 against the monologue 150/200/260, because the monologue
floor is argued as "below this a beat is a headline read out", which is true of somebody talking uninterrupted
and false of somebody answering a question; a dialogue's turn count is forced ODD, since the host both opens
and closes. It was 40/70/110 and that was measured wrong: the model hit the budget exactly (58 to 78 words
across every turn of every call) and seventy words is twenty-six seconds of uninterrupted speech, so seven of
them alternating is two people reading paragraphs at each other, which is what "call-ins run long" actually
was.

**The budget is split by ROLE and not evenly** — `turnWeights` in `production.cast.ts`, where role knowledge
lives, handing `production.plan.ts` plain numbers so the arithmetic learns nothing about who is on the
programme — because a host asks and hands over where a caller answers, and funding both identically is the
same failure from the other side. Together a three-minute call is fifteen turns of 23/43, which costs a model
call and a render per turn: roughly double, taken deliberately.

**`TURNS_PER_CALLER` moves whenever `TURN_BAND` does, and nothing makes that obvious** — it is a proxy for a
caller's AIRTIME and was calibrated against seventy-word turns, so the finer band left alone casts two callers
into an eleven-turn call and three into a fifteen-turn one, which is `MAX_CALLERS`' documented switchboard
arriving through a door it does not cover.

And **the estimate that decides a cast is taken in the dialogue band** — the first live call-in of three
minutes looked like two monologue beats, below the floor for casting anybody, so the station made a phone-in
with nobody on it and nothing said why (`turnsFor`).

## What a caller may say, and what the host does with it

**A caller may be WRONG and the host is what makes that safe**: the grounding block goes out as fact, which is
right for the station's own voice and wrong for a phone-in, so a caller whose sheet carries a `latitude` gets
a licence instead (what THEY think, kept theirs, never a real named person, never anything shaped like news)
and the host's next turn is told to take it as theirs rather than confirm it — the licence REPLACES the
ordinary rules rather than joining them, because two rules that disagree produce neither.

**A turn is held to its speaker's `avoid` list and nothing else of their character.** No break-side
character check runs on a production, whatever `production.checks.ts` used to say about inheriting them:
a production has its own writing path. The check pass reads each speaker's `avoid` through
`avoidedWording` and names the words in the one re-draft's correction, which is what keeps a caller out
of the host's dialect when he can see the host's turns. It is the `polished` mode's pass, so `outlined`
and `quick` still only instruct. The marker floor is deliberately not applied to a turn.

**The host may not describe weather the call was never given, and the caller may.** No production
prompt is ever handed a weather reading, so for as long as productions existed the one sentence
asking a beat not to reach for the weather was the whole of the defence, and a host will still put a
caller on with "sunny out there". `checkBeat` now asks the break writers' `unoffered-weather`
question (`unofferedWeather`, with the records the host brought named out first) of every PRESENTER
turn: the host on a call, and whoever speaks a production with no cast. Not of a caller, because a
caller is somewhere else and "it's been raining all week here" is their own afternoon rather than the
station describing the sky over its listeners. And not of a host once the weather is on the call:
when the brief an operator typed or an earlier caller turn already describes it, the host answering is
following the conversation rather than inventing a scene. Like every beat fault it costs the turn its
one re-draft, never the programme, and it is the `polished` mode's pass, so `outlined` and `quick`
still only instruct.

**A caller ARRIVES mid-programme**, so `firstTurn` is a fact about the SPEAKER rather than about the beat: it
is the one place a greeting belongs, `checkBeat` is excused there, and the prompt says which way round the
call went because the first live one opened with "thanks for calling", which is the presenter's line.

**The host both puts a caller ON air and takes them OFF**, which `openingRule` knew neither of: the opening
beat was told to set the programme up and nothing about anybody holding, so it wrote a music-hype monologue
and the caller simply appeared unintroduced, and the last beat matched no case at all and fell through to
"carry on from where the last beat left off", so the host closed the SHOW and left the caller on the line.
`guest` is a separate question from `previousSpeaker` and has to be, since the opening beat has nobody before
it; `lastTurn` is a fact about the BEAT, since a programme has one ending however many people were on it.

**Having those two rules was not the same as the host following them**, and on every call that aired by
24 September it did not. Three things outweighed them. The last turn is also an ANSWERING turn, and every
answering turn is told to leave the other person something to come back on, so the host asked one more
question and the caller stayed on the line; the outline's angle for that beat was usually the same
question, and it sits in the user turn where a model weighs more than the system turn. So a closing turn
drops the come-back rule for "do not ask them anything", the sign-off is repeated as the user turn's
last line, and the outline is told the host's first beat introduces the caller and the last one says
goodbye, so it stops planning another question there. The opening was told to "set the programme up",
and with twenty-odd words it spent them on the title and the time and put the caller on in three ("Dale,
hit us up"). It is now told to introduce the call and nothing else, in the way a presenter does ("Dale,
you're on the air"). The title it read out was `titleFor`'s console label ("Callin, Thu 24 Sept, 17:26")
handed over as the programme's name. `spokenTitle` withholds that label from both prompts, so only a
title somebody actually typed is said.

**A production beat is never recast alone** (`SegmentRepository.recast` skips `production_id`), since a recast
re-offers what the outgoing host had lined up, which is right for a break and a hole in the middle of a
programme for a beat, and a caller differs from the incoming host by definition.

## Writing, then airing

**The outline is asked on the drafting loop's terms, through the same `askForBeat`.** An unusable answer is
asked again once, an answer that spent its whole budget counts as one of those, and a PREEMPTED answer is not
an attempt at all and is asked again up to three times. It used to read only the text, so a break taking the
model back counted as the model failing to plan. The outline is one long background call on a station that
breaks every few records, so that was the ordinary way it died: on 2026-10-20 three banters in a row aired
with no outline, five of their six asks cut off by a break or a bulletin, and the feed said the model "could
not plan it, twice". Each beat was then written blind and every one repeated the same catchphrases.
`production.unplanned` now names which count ran out.

**A signature is spent across programmes, not just inside one.** Each beat is told which of its speaker's
catchphrases are spent, and inside one programme that works: over a week, not one of Garth's banter beats said
"We fear change" after being told it was spent. But 23 of his 99 banter beats said it, because a co-hosted show
commissions a banter every thirty minutes and each one began with nothing spent, so a listener heard it twice
an hour. Each speaker's last hour outside the programme now spends their signatures too (`SPENT_ACROSS_MS`,
read through `ScriptHistoryRepository.spokenBy` with `excludingProduction`), across every kind, since a
catchphrase heard in a talk break is as spent as one heard in a banter. The programme's own beats are left out of
that read because a re-draft must not be told its signature is spent by its own first attempt, which is
`written` in the table by then. Best-effort: a failed read costs the rationing and never the programme.
That is also what hid it: the read was `is distinct from all (select …)`, which Postgres rejects as a syntax
error, so on the live station it failed on every production and the catch turned that into a warning until
the clause became `not exists`. The repository test checks the SQL's shape and cannot run it, so run a change
to this clause against a real Postgres, and read a steady `productions: could not read what a speaker said
lately` in the log as this read broken rather than as noise.

**The outline gets four minutes, not the beats' two** (`OUTLINE_BUDGET_MS`). It is the one call in the pass left
at the model's default reasoning, and on the live station the outlines that came back took 70 to 111 seconds for
3,000 to 4,800 output tokens, so the slow half of them hit the old 120-second budget exactly: on 2026-10-21 three
of four banters went out unplanned, both asks ended at 120 seconds. The budget is sized to the outline's output
allowance at that rate. A longer call is no easier to lose to a break, since a preempted ask costs no attempt.

**A beat is the unit of WRITING and the joined row is the unit of AIRING, and only the second half is new.** A
beat has to be its own segment because it is one model call in one voice, and it used to be its own lineup
item too — seven turns of a three-minute phone-in were seven items, seven hand-overs to the player and seven
metadata changes on the mount, with the pause between turns being the speech engine's own padding plus
whatever the transport added at the boundary, adjustable by nobody. Once every beat is `ready` the director
moves the production `rendering → stitching` and sends `render.stitch_production`, which asks the mixer to
trim each beat to its own cue points, join them with `render.productionGapMs` between (200ms, clamped 0–2000)
and hand back one file. That is the only thing this buys that nothing else could: one title on the mount and
one item to remove are worth having and are not the reason. Six things are load-bearing.

**Joining is its OWN capability (`mixer`, `MixerProvider.join`, `analysis/README.md`'s `/join`), picked by its
own key (`render.mixerPluginId`), and the reason is not that the work differs from measuring.** It is the same
requirement seen from the other end — both need decoded PCM, which is the one thing that does not happen in
Node — so it is one sidecar and ONE PLUGIN declaring both, on the terms `plugins/spotify` declares `catalog`
and `stream`. It is two CAPABILITIES because a capability is the unit of SELECTION: carried as an optional
`joinAudio` on `analysis`, as it was for one commit, the station's joiner is whichever plugin the operator
chose to MEASURE with, so a second analyzer that measures better and cannot join takes joining away and the
only remedy is to select a worse analyzer — which is precisely the "a capability that answers differently
depending on which subsystem is asking" failure `plugin.selection.ts` exists to prevent. Filtering the
analysis candidates on the method instead would have produced a second, disagreeing pick under one key. The
one place `StitchProductionJob` still needs the ANALYZER is measuring the joined file's loudness, and since
the split that is genuinely a second pick a station may not have.

**`AudioJoin.overlays` is the second thing it can do**, added when the soundboard wanted it: an overlay is
anchored to a JOIN rather than to a timestamp, because a caller knows which boundary it means and does not
know how long the parts will come out, and a negative `offsetMs` is what pulls a sound under the tail of what
came before. Nothing MOVES for an overlay, which is the whole difference from a part. Summing is where
clipping starts, so `with_headroom` scales the buffer linearly rather than limiting it — a limiter changes the
shape of the loud moment, which belongs to whoever masters the audio, and the station re-measures what it made
anyway, so only the ratio the caller asked for survives either way.

**The joined row is `production_id` with a NULL `production_ordinal`**, which is why migration 0016's
constraint says an ordinal requires a production rather than both-or-neither: every guard that already says "a
production beat is not an ordinary break" is written as `production_id is null` and the joined row wants all
of them, `SegmentRepository.recast` above most of all, since without it a changeover would reopen a finished
programme and wipe its script.

**It is born `ready`**, which is a safety property rather than a shortcut — `claimForRender` starts at
`written`, so a joined row that began there would eventually be claimed by a retry and hand a whole phone-in
to the engine as one line in one voice.

**Every failure lands in the same place**: no mixer, a join that threw, a media type the store cannot hold,
all leave the production `ready` with no joined row and the beats go in as a block, which is what every
station got before this existed and what a station with no mixer gets permanently — the feed says which of the
two it was.

And **it is still a GROUP even at one item**, because `groupId` is how `releaseUnheardProductions` and
`remove` know a segment belongs to a programme. `listReady`/`readyKinds` now exclude everything a production
owns, since a kind is free text and a `callin` band could otherwise draw one turn of a past phone-in off the
shelf and air it alone.

**A production has a shelf life of an hour** (`director/production.shelf.ts`), from when it was made or the
slot it was scheduled for, whichever is later. A phone-in is written for its moment: the host names the time
and the part of the day, and none of that can be re-cut. Nothing used to age one out, so a programme that
missed its audience waited for the next one, and on 24 September the station opened at 07:24 with a phone-in
made at 17:55 the evening before. It is checked twice because it can go stale in two places. `injectProductions`
fails one too old to place, including one that has sat half-rendered since yesterday. `toPlayerItems` skips one
that was placed fresh and then outlived its hour in the order while nobody listened, every member of it, so the
block fallback never airs half a programme. A reading is exempt: it is carried to its slot, and its words are
an author's rather than the station's.

**The first check covers every unsettled state, not only the two it places from**, because it is also the only
thing that retires a production whose pass DIED. A restart between passes resumes, since the next pass's job is
already queued; a restart during one does not. On 19 October a restart killed a banter's draft pass, its job
(`retryLimit: 0`) tried to record the failure against a pool already torn down, and the row sat in `drafting`
with no job behind it. `standingIn` counts every unsettled row as one coming, so that broadcast was never
commissioned another banter. `injectProductions` runs ahead of `ripen` on the same commit pass, so failing the
row there frees the standing rule immediately. Re-sending the dead pass instead was considered and refused: a
pass may legitimately run for the job's two-hour `expiresIn`, which is longer than the shelf life, so by the
time a pass is certainly dead its production is too old anyway; and a draft run again writes every beat a second
time, which the `drafting → drafting` claim would not stop.

**A production with a time waits for it** (`productionLanding` in `director/production.shelf.ts`). The
time was stored and never read: `injectProductions` put every finished production at the first open
boundary past what was committed, so a podcast asked for at eleven at night aired the moment its last beat
was joined, and a clock band's production, commissioned `COMMISSION_AHEAD_MS` ahead of its slot, aired up
to three hours early. One with a `scheduledFor` now lands at the first open boundary at or after the first
boundary `projectAirTimes` puts at or after the time, and is left `ready` while the order does not reach
that far. The projection counts everything unmeasured as zero, so the boundary it finds is never before the
time, which is the direction a programme asked for at a time can absorb. One with no time airs as soon as
it is ready, as every production always has. The shelf life already counted from `scheduledFor`, so a held
production keeps its hour from its time rather than from when it was made.

## What it writes down

**A production writes down what it wrote, which is what gives a caller a memory.**
`ScriptHistoryRepository`
had one caller for as long as it existed and a programme recorded nothing,
so a production was invisible to
`/scripts`, to `llm.captureWrites` and to every pass that reads the
station's own history back. It records one
row per write ATTEMPT now with the SPEAKER's key on it,
which is the whole of caller memory: `persona_notes`
and `persona_stories` are keyed by a persona KEY
and know nothing about breaks, and both nightly passes
iterate the roster, so a caller reaches all of
it with no new storage. The read is the same two halves in the
same two turns as a break (a trait
beside the sheet, a saying beside the moment) and a story reaches a CALLER
on their FIRST turn alone,
since it is the most interesting thing in a prompt by a distance and offering it
every turn is
somebody who tells the same anecdote three times in four minutes. `PLAIN_KINDS` withholds both
from a
production an operator called news or a bulletin, on `showsFacts`' argument one source further out.

**A beat whose model THROWS still leaves its row.** It used to leave none: the throw went straight to
the pass's catch and failed the production, so a beat that had spent a generation and then hit a
provider error cost tokens nothing recorded, and `/scripts` showed a failed programme with no attempt
behind it. `askRecordingFailure` writes one `failed` row first, worded as a break's thrown writer is
(`the model writer failed: …`), with the speaker's key, the prompt only while `llm.captureWrites` is
on, and `usage` from `usageSpentBefore` when the conversation had finished a billed step. That figure
is a floor: the failing generation's own tokens are never known (see `llm.md`). The throw is rethrown
untouched, so the production still fails exactly as before. A preempted ask still leaves no row,
since nothing was said and a row would blame the model. The asks BEFORE the throw are written down
too, exactly as a normal return writes them: `askForBeat` notes its attempts beside the error
(`attemptsBefore`), so an empty answer that was asked again and whose retry threw keeps its row, its
usage and its captured answer. Each ask is its own conversation, so its usage and the failed row's
never overlap.
