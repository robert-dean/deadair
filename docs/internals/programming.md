# Internals: what the station plays

How records are chosen: the generator chain, the operator's opinion, the content policy, and the one
step every pick from every source passes through. The running ORDER those picks land in is
[`director.md`](director.md).

Every paragraph here records a measured failure and the fix that was chosen over the obvious one.
Read the ones covering whatever you are about to change. The always-loaded index is
[`CLAUDE.md`](../../CLAUDE.md).

## How a pick is made

**What the station PLAYS has several generators too, and that chain tops up rather than falling through.**
`SetGeneratorChain` is registration order as preference order, exactly like the writer registry
(`ModelSetGenerator` in front, `CatalogSetGenerator` behind it, `llm.setGenerator` off by default). The one
difference is load-bearing: a break is one sentence and is all-or-nothing, so the writer registry takes the
first answer and stops, but a set is `count` picks and a model that named six of fifteen has done most of the
job. So each binding is asked for what is still MISSING and the floor finishes the rest, which is why a
partial answer is kept rather than discarded. Songs already chosen thread down as `avoidSongKeys`; the whole
order's artists deliberately do NOT, because excluding every artist already queued starves a long rotation of
its own library. Only the artists queued inside the cooldown thread down, as `queuedArtistKeys`, and the
cooldown is what bounds that set: see "The artist cooldown holds against the queue" below.

**The floor cannot fail**, so keep it last. The ONE thing that suspends that guarantee is
`rotation.briefOnly`, off by default: with it on, a generator declaring `SetGenerator.ignoresBrief` (only
`CatalogSetGenerator` does) is not asked while a brief is in force, so a station told "flamenco guitar" runs
short rather than finishing the hour with whatever else the library holds. Three bounds make that safe to have
at all — it applies only where there IS a brief, since an unbriefed station's floor is not a mismatch but the
station itself; the similarity binding is deliberately NOT marked, because its seeds are records that actually
aired and so it draws from the brief's own results (**that argument does NOT stretch to a PERIOD**, and both
middle bindings filter on one themselves — see the period rule in `director.md`); and a refill it actually
cost records says so on the activity feed, because a station that ran dry with a full library is otherwise two
facts with nothing connecting them.

**A refill whose model goes quiet plays what its searches were FOR, and nothing else they touched.**
`ModelSetGenerator` keeps every row `search_music` answered with (`SearchedRecords`), and when the model
names nothing (a throw, a `length` finish, the refill's time running out) `rescue` spreads across those rows
one artist at a time. A search answers wider than its query, and the model reading it skips the strays, but
the rescue gives every artist in an answer a turn, so a stray is worth exactly as much as a record the model
asked for. Measured on the live station, 2026-10-11: briefed for heavy metal, gemma4 ran out of time after
seventeen on-brief searches, the library had answered `Dio` with every "Radio Edit", "Audio Remix",
"Diopter" and "Dior" it held, and the Boneyard aired Culture Beat, Pop Smoke and a run of house remixes.
So the search tool remembers each row with `matches`, whether it answered the query as whole words, and
the rescue reads only `matching()`. A row matches by its CREDITS (`artistCreditsOverlap` over the artist
and anyone featured: the query must be a whole act in the credit, which turns away "slayr" for `Slayer` and,
measured on the live station 2026-10-22, Boston 168's techno for `Boston`, which whole words had let through
twice in a rock hour; "WWE, Motörhead" still answers `Motörhead`), or, in the library, by a STYLE: the SQL's
`matchesStyle`, the genre and the tags through `regexWholeWords`, because a style search finds a record by a
tag the row itself does not carry. **Never by its title alone.** Measured on the live station, 2026-10-14:
a rock and roll hour searched `Chuck Berry` and `Little Richard`, the model went quiet, and the rescue took
in Pharrell Williams' "Chuck Berry", The Rolling Stones' "Chuck Berry Style Jam" and Eddie Murphy's stand-up
bit "Little Richard", which aired. The model reading a row can still name it by its title. A search with
no text matches every row. Nothing matching is an empty answer, and the chain carries on exactly as it
did before the rescue existed, so under `rotation.briefOnly` a short refill beats an off-brief one.

**A brief that names its acts is read in the order the station has neglected them, not the order it was written.**
A model works down a brief's list from the top, and a slow one runs out of time near it. Measured on the live
station, 2026-10-11: The Boneyard's brief names twenty-four acts, all in the library, and three refills
searched the first five, the first five again and the first seventeen; Kreator, Sodom, Cannibal Corpse,
Behemoth, Mastodon and Queensrÿche were never searched, and six acts took 39 of the show's 86 plays.
`BriefArtists` answers which library artists the brief names (`ArtistsRepository.namedIn`: `strpos` narrows,
then `hasWholeWords` case-sensitively, so "Sabbat" inside "Sabbath" and "Queen" inside "Queensrÿche" fall
away and "loud" is not an act called "Loud"), ordered by `PlayHistoryRepository.lastAiredByArtist`, never
aired first and ties in the brief's own order. Library artists found IN the brief rather than the brief
parsed, because a brief is prose and the punctuation is one operator's; an act in a brief that the library has never held
is missed here (`BriefActs` finds some of them, below). The model's user turn lists them in that
order with how long ago each aired, and is told to search them in THAT order. A read that fails lists
nothing, which is the prompt as it was. **An act the brief names only to rule out is not one of them**
(`excludedByBrief`): "Britpop, but no Oasis" used to hand Oasis to the generator below as a lead, with no
model reading the "no". A negating word opens a stretch that runs to the end of its sentence, a colon or
a turning "but"; a negating word inside a library name ("No Doubt") is not one, and an act is dropped
only when every mention of it is negated. The model still reads the brief's own prose.

**A show's acts are the ones its brief names and the ones on its ARTIST LISTS, as one pool, and everything that
programmes by them asks `ShowActs` who they are**: the generator below, the model through `BriefActs`, and the
similar walk's seeds. A list (`deadair.artist_lists`, `GET /artist-lists`) is up to three hundred names an
operator keeps in one place and any number of shows use, by id, off the order's rules
(`SetInputs.artistListIds`, `director.md`). It exists because a brief does this job badly: its acts are found in
prose, case as written and only among artists the library holds, and a show on three slots keeps three copies.
Measured on the live station, 2027-01-01, thirty acts one brief named were 95% of that show's plays in four
weeks, and its "Tool" missed the library's "TOOL". A listed act is matched by the catalog's key
(`ArtistsRepository.byNames`), and one the library has no record by is still an act. What the brief rules out
stays out of every list, whatever the capitals, and so does a disliked or suspended act. Lists are merged without a balance between
them: the pool is ordered by neglect, so a longer list airs more. A list that cannot be read costs the show its
lists and never its brief. `rotation.briefOnly` still reads the brief alone: a show with lists and no brief
fills the rest of its hour as an unbriefed one does.

**A list is filled by hand, and similarity only SUGGESTS** (`ArtistListSuggester`, `POST /artist-lists/suggestions`).
Every name a list gains brings neighbours of its own, so one that grew by itself would drift from the style it
was made for. Suggestions are counted, not scored: whoever the most of the list leads to comes first, since two
sources' `match` share no scale. They come from the similarity store, and a source is asked only about artists
with no answer of at least `FILL_NEIGHBOURS` from the last year. No ask starts after ten seconds, and whoever is
still without an answer, for want of time or of a source that could be reached, is reported so that asking again
carries on. The names
come from the form rather than from the stored list, so a list can be filled before it is first saved.

**An act nothing has proved playable takes every other turn, never every turn** (`inTurn`). Never aired comes
first, and an act the library lacks that has never aired may be a name misspelled on a list or one no provider
carries: a handful of those would head every refill for good and spend the whole share on records that are then
dropped. So they alternate with the rest, which come first, and their own order is drawn afresh each time.

**A list can hold hundreds of acts where a brief names dozens, so four things are bounded for it.** `BriefActs`
works with the first sixty of the pool, the lines a shortlist can show; the shortlist's library read takes one
record from every act before a second from any (`byArtists`), since cut by name it dropped the late alphabet on
every refill; the generator below asks at most forty acts for a record (`ACTS_TRIED`), since a list a show's
period mostly rules out would otherwise spend the refill's time ahead of the model; and up to half of
`BriefActs`' questions are kept for the records of acts the library lacks, which have none until they are asked
for. The pool rotates, so whoever is past a bound gets a later refill.

**`BriefArtistSetGenerator` plays the show's neglected acts with no model in the room, and sits AHEAD of the
model for its share.** The prompt line above only helps a model that finishes. This binding takes
`ShowActs`' list, skips any act the cooldown holds (aired or queued inside it, or one the caller said to
avoid, since the resolver would drop its record), and asks `SimilarPicker.pickFromArtists` for the freshest
of each remaining act's provider top tracks, one per act, until it has `rotation.briefArtistMix` of the batch
(0.4). It chooses from twenty-five records an act, the depth `BriefActs` already fills the store to, and not
from three: measured on the live station, 2027-01-01, 45% of The Boneyard's plays in four weeks were one of an
act's three best known. The record is drawn from all of them in order of freshness,
leaning to the front (`drawRanked`), and never simply the first: a title no provider can find, or one the
operator dislikes, never airs and so stays as fresh as a record can be. Taken in order, or drawn only among
the freshest, it would waste the act's turn on every refill once the act's playable records had aired. With smart shuffle off the highest ranked is taken.
Provider top tracks rather than the library, because the neglected acts are the ones the library is
thinnest on (that day Behemoth, Morbid Angel, Mastodon and Queensrÿche held one playable record each, which
the repeat window rules out after a single airing). It is one of two bindings registered ahead of
`ModelSetGenerator` (the other is `FestivalSetGenerator`, below): behind it, it would fill only what the model left, which on a model that answers in full
is nothing, and the neglected acts would starve again. Ahead of it, the model is asked for the rest, with
these records in its avoid list, and is likelier to finish inside its time. No brief and no artist list,
a share of 0, no act free to air, or no plugin able to name an artist's records (said once) all step aside. It does
not declare `ignoresBrief`: everything it names is in the brief or on a list the show uses.

**A list is ordered by all the history, and only a weight stops at the horizon.** Past
`rotation.smartShuffleDays` a record weighs what one never aired does, which is right for a draw and wrong for
anything that takes the first of a list: a record fifteen days off air tied with one never aired, and the tie
went to the library's. Measured on the live station, 2027-01-01: on The Boneyard a song came back after a
median of seventeen days, while some 420 of the 709 records the store named by its acts had never aired. So
the brief's acts, a festival's bill and the rows a model is shown (`AiredRecords`) read the 120 days the
rotation reads (`rankingDaysFor`), and lead with what never aired and then what has been off air longest. The catalog draw and the similar walk
keep the horizon.

**A festival show plays its bill, and the bill goes FIRST in the chain.** A slot or a broadcast can name a
festival (`director.md`), and `SetInputs.festivalId` carries it into every refill from the order's rules.
`FestivalSetGenerator` (`rotation.festivalMix`, 0.6) is the brief's binding read off a list instead of prose:
it reads the festival once per scope through `FestivalBill`, orders the bill never-aired first and then by
oldest airing, ties in the operator's order, skips an act the cooldown holds (`heldByCooldown`, shared with
`BriefArtistSetGenerator`), and asks `SimilarPicker.pickFromArtists` for the freshest top track of each, one
per act, until it has its share. Provider top tracks rather than the library, because a festival's undercard
is exactly what a library is thinnest on, and `PickResolver` takes in what it has never held. **Headliners
are not favoured**: the neglect order reaches every act in turn, and weighting the top of the poster would
make a festival show the five acts the station plays anyway. It sits ahead of the show's own acts and the model,
for their binding's reason, at a larger share because a festival show is made of its bill where a
brief's acts are part of what it asks for; the model is asked for the rest and told, in its user turn, the
festival's name and its bill in the operator's order (`festivalLine`; the plain prompt only, since a shortlist
is built from the show's acts). It plays the bill whether the festival is still to come, on or over: a
record names nothing, and what the presenter may SAY about the dates is `breaks.md`'s business. A show naming
no festival, one since removed, a read that fails, a share of 0 or no plugin able to name an artist's records
(said once) all step aside, leaving the chain exactly as it was.

**A show with acts of its own seeds the similarity walk from the four off air longest.** It used to seed
from this broadcast's four most recent artists, which is safe (they are the brief's own results) and was a rut:
a brief read from the top airs the same few big names, so on The Boneyard the seeds were always four of the
same six and their neighbours were each other. `SimilarSetGenerator.seeds` now asks `ShowActs` first and
walks from Kreator's and Behemoth's neighbours instead. A show with no acts at all (a brief naming nobody the
library holds, "Loud and fast", and no artist list) keeps the broadcast-scoped seeds, and a briefed hour with no broadcast still seeds nothing.

**What the similarity sources say is kept, and filled only on demand.** `SimilarityService` held who
resembles whom in a day-long map and asked for an artist's top tracks every time, and the station
deploys itself on every push, so the map was empty several times a day. It now writes every answer to
`similarity_asks`, `similar_artists` and `artist_records` (0119) and answers from there while the answer
is under a week old (`STORED_ANSWER_TTL_MS`) and asked for at least as many; the map stays in front of the
neighbours. An empty answer is kept, so an act nobody knows is not asked about on every refill; an outage
is not, and the map believes one for a minute rather than a day (`FAILED_ANSWER_TTL_MS`). A store that cannot be read or written costs the store and never the answer.

**A source that stops answering keeps what it said.** The answer is replaced whole when it is asked again,
so until 2026-11-21 a source whose key was refused or whose service went away lost every name it had given
a week later, as soon as any other source answered. Last.fm refusing keys without Pro from 1 December 2026
is the case that made this real. Now, when a source fails, `similarTo` puts the names it gave last time
(the stored rows whose `source` is that plugin) back into the merge at that source's place, and writes
them through with the fresh answers, so they last as long as the source stays down. A source that answers
replaces its old names, even with fewer; the cost is that kept names are never refreshed, which suits a
fact that moves over months. Only who resembles whom works this way: an artist's records take the first
usable answer, so another source answering simply replaces them.

**The library is walked once, so there is something to keep.** On-demand filling holds only the artists
the station has asked about, a couple of hundred on the live station against 3,300 in the library, and an
artist nobody asked about before a source stopped answering never gets that source's names. So
`similarity.fill_library` (`SimilarityFill`, every quarter hour inside an eleven-minute budget) asks, most
played first, about each library artist that has no stored answer of at least `FILL_NEIGHBOURS` (twelve,
as many as any caller but a route between two artists asks for). It owes an artist only until that first answer, whatever its age, so it
never refreshes anything: that stays with the callers, and a filled library costs one query a run.

**The store is drawn as a graph, and the drawing reads the store and nothing fresher.** `GET
/catalog/similarity` (`SimilarityGraphService`) answers the stored neighbours as DIRECTED edges, one per
`similar_artists` row, with the artists they name as nodes keyed by `normalizeKey` and joined to the catalog
by `artist_key`, so a node carries an `artistId` only when the library holds that artist. It never asks a
source: a console page must not cost a provider call per artist on the screen, and the store is exactly
what the station has acted on, so an artist nobody has looked up has no edges of its own, which is the
truth about the store rather than a gap in the answer. Without `around` it answers the best-ranked edges
of the whole store; with it, one or two steps either way from a catalog artist, both the artists it names
and the artists that name it. `library` keeps both ends in the catalog and is decided in SQL BEFORE the
limit, so a library-only graph is not the handful that survived a limit spent on strangers. **The weight
is the rank, never the source's `match`**: a Last.fm score and a Deezer one are not the same distance, so
the console's layout (`similarity.layout.ts`, `d3-force` run to rest so the picture is the same every
visit) folds A-names-B and B-names-A into one link weighted `1 / (rank + 1)` from the better of the two,
and draws a pair that names each other brighter. The edges stay directed on the wire because a reader
handed one line cannot unfold it. Two readers: the Library's Similar tab (the whole store, 600 edges at
most) and the "Sounds like" card on an artist's page (its neighbourhood).

**A brief's acts include the ones the library has never held, found among the neighbours of the ones it
has.** Measured on the live station, 2026-10-25: The Church's brief names Mayhem, Darkthrone and Emperor
and the library holds nothing by them, so `BriefArtists` never reached them. `BriefActs` asks who
resembles each of the show's acts, keeps a neighbour the brief names as whole words (`namedInBrief`, with
`excludedByBrief`'s negation, so "No Burzum" holds however often a source offers him), and keeps the three
closest other neighbours of each act as leads. It is the one fill nobody asked for first, so it fills the
store for the acts (25 records each) and the neighbours (10) at most `MAX_ASKS_PER_RUN` (16) provider
questions per refill, acts first; an answer already stored costs nothing. An act no neighbour list reaches
is still missed.

**A show prepared ahead seeds from nothing that aired.** `PrepareSlotJob` chooses a show's opening records
before it starts, while the broadcast on air is still the show before it, so "this broadcast's records" there
meant the previous show's. Measured on the live station, 2026-10-15: Banjo Breakdown was prepared at 06:57
while The Boneyard was still the broadcast, its brief named nobody the library held, and the walk seeded from
Suffocation and opened a bluegrass hour with Nile. The job now sets `SetInputs.ahead`, and under it
`SimilarSetGenerator.seeds` takes only the show's own acts and otherwise nothing, briefed or not. The
first refill after the show opens seeds from its own records as usual.

**A pick is judged where it becomes a track, never inside the generator that named it.** A `SetGenerator` pick is a NAME, so any binding that is not the catalog draw hands over titles nothing has judged, and a dislike is an INSTRUCTION no lineup may turn off, so a generator able to route around it airs a record the operator forbade. The rules therefore run in `PickResolver.resolve(picks, rules)`, the one step every pick from every source passes through. `CatalogSetGenerator` still filters before its own draw and that is NOT redundancy: filtering early keeps the draw from spending its weight on candidates that cannot air, filtering at the resolver makes the rules true for a generator that never read the catalog, and neither is safe to delete because the other exists. `applyRules` composes the four that decide whether a candidate may air; `spaceArtists` runs last and separately, because a batch spaced before its unplayable tracks are dropped closes the gap back up and puts one artist back on its own heels. The album cap (`rotation.maxPerAlbum`, `capPerAlbum`) is one BATCH's worth of variety, same as the per-artist cap beside it. Nothing here stops the record after it from picking the same release again, which is the cross-batch seam `avoidArtistKeys` and `queuedArtistKeys` already close for artists and a release has not needed yet.

**The artist cooldown holds against the queue, not only against what aired.** `rotation.artistCooldownMinutes` (forty by default) was read from `play_history` alone, and nothing queued has aired, so it had nothing to say about the two places an artist actually came round too soon. Inside one batch the per-artist cap lets two records by one act through and `spaceArtists` only keeps them off each other's heels: `[A, X, X, B, ...]` comes out `X A X B ...`, two X records about eight minutes apart against a forty-minute setting. Across refills only the last `maxPerArtist + 1` items of the order were held back, a handful of records, so an artist six records from the end was free to be chosen again with half the cooldown still to run. Both are judged by WHEN now, from `air.estimate.ts`, which gives each queued item an estimated start and counts an unmeasured record as `NOMINAL_TRACK_MS` (four and a half minutes, the figure the break planner already spaced with, moved there so the two rules agree; deliberately not `air.clock.ts`'s zero, which is for breaks that must never land early). A refill passes `artistsQueuedWithin` the queue (`upcoming()`, or for a replan only the records the player holds) and every artist whose record starts less than the cooldown before the batch begins joins the aired ones in `filterByHistory`, through `applyRulesHoldingQueue`, in the catalog draw and again at the resolver. After `spaceArtists`, `holdArtistCooldown` walks the batch in airing order and drops a record that would start inside the cooldown of the same artist's earlier one; the oversample is what makes that good, as it is for every other drop. Start to start, which is how the history measures it. Only the spaced path: a request, a countdown and a mixed-in record keep their order and are only vetted, and a cooldown of `0` changes nothing.

**Both give way rather than starve the batch**, on `spaceArtists`' precedent of taking the head when everything left is by the artist just placed, because stalling is worse. Holding every queued artist could empty a refill on a small library, and an empty refill is a running order running down. So a queued artist is held only while there is enough else: when holding them would leave fewer than the batch asked for (`want`, the count before the oversample), their records that every other rule passes are let back in, in the order offered, and the in-batch hold keeps its earliest drops in place the same way. What it falls back to is exactly the station before this existed. An artist who has actually AIRED inside the cooldown never gives way, and neither does the tail window, which stays as the floor: at the default cooldown the queued window covers it several times over.

**The repeat window gives way too, longest off air first, and only when a batch would otherwise come back EMPTY.** `rotation.repeatWindowDays` (three by default) is library-wide and a draw is not: a period, a clean-only policy or a small library narrows what may air while three days of airplay stays three days of airplay, and once every record a narrowed draw can reach has aired inside the window each one was refused, the floor came back empty and the running order ran down, which is the floor failing in the one way this page says it cannot. `letRepeatsBackIn` (`rotation.rules.ts`) re-judges the candidates with the window's own songs taken out of `recent` and admits those the window ALONE refused, oldest `lastAiredSince` first, until the batch reaches `want`, and only when nothing else survived the rules: a dislike, a never-play rule, an artist inside the cooldown, the per-artist cap and a song the running order already holds all still refuse. Oldest first because the choice is no longer between a fresh record and a repeat but between repeats. **Empty, not short**, because short is the ordinary case: it used to give way whenever a batch fell short of `want`, and on 2026-10-20 a refill that wanted fifteen and kept fourteen let "Pride and Joy" back in to make up the number an hour after it aired, with eight records still queued. A batch that brings anything keeps the order growing and the director asks again when it runs low; a batch the window empties adds nothing and the order runs dry, which is the failure this exists for. It runs in BOTH places the window is judged, the floor's draw and `PickResolver`, for `era.watch.ts`'s reason: a floor that let a repeat back in would hand the resolver a pick the resolver then drops. The ages are read only when a batch is empty and the window holds anything, so an ordinary refill pays no extra round trip, and a failed read costs the give-way and never the batch. `RepeatWatch` says so on the activity feed (`rotation.repeatWindowGaveWay`), edge-triggered like `EraWatch` and told by `PickResolver` alone, since the resolver is what decides what airs and a repeat the floor let back in can still be dropped there for a fresh record, because a station repeating itself to stay on air has a fix (widen what the broadcast plays or shorten the window) that nobody makes without being told.

**A batch can be walked between close tempos, and it is taste inside the rules, never a rule**
(`director/tempo.flow.ts`, behind `rotation.tempoFlow`, off by default). Between `spaceArtists` and
`holdArtistCooldown`, `flowByTempo` keeps the first record and greedily follows each record with the one
closest to it in tempo, read through `tempoGap` so half and double time are one pulse, which is how the
beat-aligned blend reads it (`playout/beat.align.ts`): a pair this brings together is one that blend can
line up. A record with no trusted tempo (`trustedBpm`: 0.7 confidence and 40 to 220 BPM) keeps its place
and splits the walk there, so one confident number cannot drag an unmeasured record across the hour and a
low-confidence reading counts as no opinion rather than a value. It never puts an act beside itself, at
either end of a run, and a run it cannot walk without doing so is left as spacing made it; the cooldown and
the mix flow are judged after it, on the order it hands back. It walks only the first `want` records,
the ones the caller keeps: walked over the oversample, it pulled whichever tail record sat nearest the
head's tempo up past the caller's cut, which chose records by tempo rather than ordering them. The
cooldown and the mix flow can still hold a different record of those than they would have, since they
judge the new order. It does not run for `keepOrder`. Key is not measured, so it orders by tempo
alone. On the live library in 2026-12 only about 5.5% of real adjacent pairs were within even 4% of each other in tempo, against the two thirds of a percent the blend can line up, which is why the order is worth spending.

**A joined lead credit counts against the spacing of every act inside it, and against nothing else.** On the live station 28 of 2,050 plays in thirty days (2026-10) aired under a lead that names more than one act, "Yusuf / Cat Stevens", "M / Robin Scott", "Pixies • Black Francis": a provider that has one artist string per song (Navidrome's `song.artist`) or a release that credits a duo as one name hands the whole line over as the lead. Its `artistKey` is `yusuf cat stevens`, which no rule ever equated with `cat stevens`, so the cooldown, the queued-artist hold, `spaceArtists`, `holdArtistCooldown`, the similar walk's one-per-artist and the model generator's own spacing all let the two follow each other. `rotation.keys.ts` now has `artistCreditsOverlap`: two credits are one act when one, WHOLE, is a run of whole acts inside the other, and an act boundary is a run of non-word characters holding both a space and a joining mark judged by character class (dash, other punctuation, maths and other symbols, less sentence terminals and quotes), never a list of separators, because the separators are whatever a tagger chose. That is what keeps the guard rails: "Air" is not inside "Air Supply" (a space with no mark), "Jay" not inside "Jay-Z" (a mark with no space), "Sly & Robbie" not inside "Sly & the Family Stone" (sharing a first act is not containing one). The joins survive as a `creditKey` (acts joined by ` / `, equal to the `artistKey` for any credit naming one act) on `RotationCandidate`, and a spacing SET holds each lead's `spacingKeys`, the key plus the credit key for a joined one, asked through `isArtistHeld`. The history half reads `artist`, the lead as written, beside `artist_key` in the cooldown's own window read (`artistKeysSince`) and compares in memory: a cooldown is a few dozen rows, and a pattern match against the index would be slower and could not see the joins anyway, since the key has lost them. **Spacing only, on purpose**: the identity stays the lead's key, so a dislike, a veto, a never-play rule, the repeat window and the per-artist cap match exactly what they always did, because a refusal must never reach further than what the operator named. The rare false match ("Earth" inside "Earth, Wind & Fire", "Tyler" inside "Tyler, The Creator") costs a record held a little longer, and every spacing rule gives way rather than starving a batch. Reading the OpenSubsonic `artists[]` list instead was considered and not done: it would move the lead of every joined credit on the next sync (`ingestTrack` finds a track by lead artist and title, so it would insert a new track and album and move the binding onto it, leaving the old row's ratings behind), which needs a migration story first.

**A tail act the library knows counts for spacing too, wherever it stands in a credit.** Containment cannot see a shared act that sits in second place: "Ada Vale & Mira Stone", "Mira Stone & Theo Park" and "Juno Reyes & Mira Stone" are none of them inside another, so the cooldown and `spaceArtists` let them air back to back. Splitting every credit and holding every act would undo the guard rail above ("Sly & Robbie" would hold "Sly & the Family Stone"), so the library decides: an act inside a joined credit counts when `deadair.artists` holds it as an act of its own, an unmerged row with that key, meaning some credit leads with it. Mira Stone also leads credits alone, and Sly leads none. `CandidatesRepository.knownActs` asks about the acts inside the joined credits a refill touches, and only when there are any, which is rarely (28 of 2,050 plays above). The floor and `PickResolver` then add each known act to the cooldown and queued sets as a plain key (`withKnownActs`), so `isArtistHeld`'s own overlap finds it inside a candidate's credit, and stamp the candidates with their known `acts` so `sameAct` keeps two credits naming one off each other's heels. Spacing only, exactly as above: the identity, the dislikes, the never-play rules, the repeat window and the per-artist cap stay on the lead's key. A failed read spaces as before.

**Smart shuffle is a lean on the draw, never a filter, and it is keyed on the song.** The repeat window and the artist cooldown are filters, and a filter has nothing to say about the far side of itself: past the window, a record aired four days ago and one never aired were drawn with identical probability, which is the bubble [station-intelligence](https://github.com/robert-dean/deadair/discussions/37) §5 names. `rotation.smartShuffle` (on by default) stamps each sampled candidate with a `freshness` from `0` (just aired) to `1` (a `rotation.smartShuffleDays` horizon ago, a fortnight by default, or never), read from `PlayHistoryRepository.lastAiredSince` grouped by `song_key`, so a discovered copy of a record that aired yesterday is exactly as stale as the copy that aired. `weightOf` multiplies it in beside the like-doubling, from `FRESH_FLOOR` (a quarter) up to full weight. **Never zero**, because a weight of nothing is a second repeat window nobody set, and a library of forty records must still play all forty. Three limits worth knowing before anyone extends it. It chooses only among what `CandidatesRepository.sample` drew, which is enough because the sample is random; if it ever has to hold for the whole library in one batch, the fix is ordering the SQL by a randomised function of age rather than raising the ceiling. It is bounded by the 120 days of history the rotation reads (`PLAY_HISTORY_RETENTION_DAYS`; rows are kept longer, for the station's own chart), which is why the horizon's ceiling is that figure. And a generator that NAMES records cannot be weighted, only judged, so the lean reaches the named sources where they choose rather than at the resolver. `SimilarSetGenerator` takes the freshest of each neighbour's few top tracks, ties to the source's own ranking, instead of always the first: a neighbour's first track is the same record every time that neighbour comes up, and on the live station the fortnight's most-aired records (2026-09-12) were exactly those canonical hits, five to seven airings each. `ModelSetGenerator` cannot be leaned at all, since the model does the choosing, so it is TOLD instead: the refill reads all the history the rotation keeps (`rankingDaysFor`, not the horizon) into the scoped `AiredRecords` and `MusicSearchTool` marks each row with `airedDaysAgo`, the shape `queued` already has and for the same reason (a fact the host holds must not become a question the model spends a step on). Information, never a veto: a narrow brief may need the record that aired yesterday, and refusing it is the repeat window's job. Off asks the history for zero days, which runs no query and restores the old draw, the old walk and the old search rows exactly.

**A liked ARTIST coming back after weeks away is a third lean, and it reads the operator's rating, never the
history's counts.** Smart shuffle is keyed on the song, so it says a record has rested and nothing about the
act behind it: an artist the operator liked could go a month without airing while every one of their records
read as merely fresh. `rotation.artistReturn` (on by default, `rediscover.ts`) stamps `returning` on a sampled
record whose ARTIST is liked (`artists.rating`, read beside the effective rating as `CandidateTrack.artistLiked`,
because a like at any level carries that one) and who has not aired within `rotation.artistReturnDays` (three
weeks), and `weightOf` multiplies it by `RETURN_LEAN`, half again on top of the like. "Not aired" is the artist
cooldown's own read, `artistKeysSince`, asked for the window in minutes, so there is no second query shape; and
because that read answers empty when asked for zero, the generator stamps nothing at all with the switch off
rather than reading the empty set as "nobody aired". Liked by the operator and never "aired a lot", for the
reason #37 gives against ranking by play counts.

**An album track nobody has heard here, off an album the operator likes, is a fourth lean: the deep cut.**
`rotation.deepCuts` (on) stamps `deepCut` on a sampled record that has a `track_number`, is not liked for
itself (a record liked for itself is a favourite, which the like already draws), sits on an album that
`CandidatesRepository.albumsWithLikes` says the operator likes (the album rated, or any live record on it
rated), and whose song key has not aired in the rotation's whole horizon; `weightOf` multiplies it by `DEEP_CUT_LEAN`.
Three decisions. **No track number, no deep cut**: without its place on the album nothing says it is not the
single. **"Never aired" reads the rotation's 120 days** (`PLAY_HISTORY_RETENTION_DAYS`; rows are kept longer, for the station's own chart), which means the smart shuffle's `lastAiredSince` is asked for
120 days whenever this is on, and that is free for the shuffle: an airing older than its horizon weighs
exactly like an absent one, so one read serves both (`historyDaysForLeans`). **Likes again, never plays**,
and the album lookup is asked only about records that could qualify, over an index added for it
(`tracks_album_idx`, 0082), with a failed read costing the lean and never the batch.

**An operator's Skip is a lean against the record for a fortnight, which is the space between a like and a
dislike that nothing filled.** `play_history` is written when a record starts and never updated, so a record cut
after ten seconds read exactly like one heard to the end, and the clearest opinion the station gets short of a
rating was thrown away. `deadair.track_skips` (0083) keeps it: `PlayoutService.skip`, which the console, the MCP
tool and the chat command all reach, writes the record's song and artist keys (off the lead, as the history is),
how far in the cut came and who pressed it. **Only that method writes**, because the other cuts are not verdicts:
a dislike's (`vetoDisliked`), a changeover's overrun and a skip-to all go to `PlayoutPusher.skipCurrent`
directly, and a break or a programme is never recorded. `rotation.skipLean` (on, `skip.lean.ts`) reads
`lastSkippedSince(rotation.skipLeanDays)` per refill and stamps `skippedFor`, how far the record has recovered
on the smart shuffle's own ramp (`freshnessOf`), and `weightOf` multiplies `SKIP_FLOOR` (a quarter) rising to
`1`. **Never zero**, for smart shuffle's reason: a refusal is a dislike's job, and an operator who skipped a
record in a bad mood has not banned it. Catalog draw only, and a failed read costs the lean and never the
batch.

**A broadcast's mood is a second lean on the draw, never a filter, and it is the factor a like gets.**
With a mood on the running order (`station_lineup.mood`, from a schedule slot or `PutOnAirInput.mood`),
`CatalogSetGenerator` reads the judged distributions for what it sampled (`LyricLabelsRepository.moodsForTracks`,
one query) and stamps `moodFit` on each record giving the mood at least `MOOD_FIT_SHARE` of its weight;
`weightOf` doubles those. Everything else keeps the weight it had: a mismatch, a record never judged, one
the model could not place. That asymmetry is the point. A comparable implementation measured picking by a
mood read off lyrics against a few hundred hand-labelled records and was right about half the time, against
a third for picking at random: a real signal and a poor filter. So a fitting record is made more likely,
a library of forty still airs all forty, and a failed read of the moods costs the lean and never the
batch. Only the floor reads it, for the period's reason (a stored number, not prose), and there is no
switch of its own: naming a mood IS the switch. `MOOD_FIT_SHARE` is an unfitted third and says so; fitting
it needs records labelled by hand on this station.

**A mood a broadcast avoids is the same lean the other way up, and for the same reason it is not a
never-play rule.** `SetInputs.avoidMoods` stamps `moodAvoid` on a sampled record judged to give any of them
`MOOD_FIT_SHARE`, and `weightOf` multiplies it by `MOOD_AVOID`, a half: the inverse of the boost, so a record
in both the mood leant into and an avoided one weighs what it did. Never zero. A judgement right about half
the time would refuse as many records wrongly as rightly, with nothing on air to say so, and a refusal is
`block_rules`' job, which reads a provider's tags rather than a model's judgement of a mood (a `holiday` rule
reads the subject a model wrote, and says why under "Never-play rules"). One read of
the labels serves both halves.

**A show's energy is a third lean on the draw, measured from the audio rather than judged, and it is ranked
against the records being chosen between, never against the library.** A slot's `energyStages` (0148, up to
four of `low`, `medium` and `high`) are stages in order across the slot by the mood stages' own split
(`stageAt`, generic now, so the two can never disagree about where in the slot the station is), carried on
the broadcast's `rules` as the mix flow is, read per refill and per replan (`refillEnergy`) and for a
prepared opening as the first stage. A record's ENERGY is its `integratedLufs` and its `brightnessHz`, each
a percentile rank against the library's trusted rows, averaged (`analysis/energy.rank.ts`); measured on 40
records drawn from the live library against felt-energy scores written down before any figure was computed,
the pair agreed at ρ 0.77, loudness alone at 0.63 (`analysis/README.md`, "How brightness is measured"). The
lean does not cut on the library's thirds, and the measurement is the reason: **brightness reads dark club
music as calm and loudness carries the mastering era**, so on this library a techno show's whole draw sits in
the bottom third and a library-wide "build" would have nothing to build through. So `CatalogSetGenerator`
reads the energies of what it SAMPLED (`AnalysisRepository.energiesFor`, only when a stage is named) and
stamps `energyFit` on the sampled records in the stage's third of that sample (`thirdsOf`, `inEnergyStage`),
and `weightOf` multiplies it by `ENERGY_BOOST`, two, a like's factor, unfitted and said so. **Never zero and
never a filter**: a record in another third, one never measured and one the library cannot rank all keep
their weight, a sample with fewer than six measured records leans nowhere, and a failed read costs the lean
and never the batch. Until a record's brightness is measured its energy is its loudness alone, and
brightness is ranked at all only once 500 records carry it, which the schema-2 re-measure brings. A hard rule
about energy is a mix flow's job, where it is drawn. Not built: ordering records inside a batch by energy (a
stage is one refill, about an hour, as the mood stage is) and telling the break writers that a stretch is
winding down. **On a briefed show the floor only tops up**, so the model is TOLD the stage, smart shuffle's
move: the shortlist marks each line `energy low|medium|high`, its third of THAT LIST (`Shortlist.withEnergy`,
the floor's reason again), its own fallback draw (`drawFromShortlist`) doubles a line in the stage, and
both prompts say which third the stretch leans to in one sentence (`energy.words.ts`), as a preference
between records that suit the request equally and never an "only". A search row cannot be ranked against a
pool, since one search's rows are not a set anybody is choosing between, so an owned row carries its band
against the LIBRARY (`libraryThird`), handed to `MusicSearchTool` through the scoped `RefillEnergy` with the
lookup beside it, so the `llm` module never reaches the measurements itself. All of it only while a stage is
named: with none, the prompts, the list and the rows are word for word what they were, and a break writer,
which shares the search tool, sets nothing. The brief's named acts, the festival and the similar walk name
records and are not leaned.

**Several similarity sources are asked in an order the operator sets, and the order matters to two of the three questions rather than all three.** `SimilarityService` pools every source for `similarTo` — two sources disagreeing about who resembles Portishead are two opinions, not a conflict — so the order there only decides whose ids survive when both name the same artist. `topTracks` and `similarTracks` take the FIRST usable answer and stop, so for those it decides whose judgement airs. Until `rotation.similarityOrder` that order was `record.id.localeCompare`, which on a station running all three bundled sources means `deadair.deezer`, then `deadair.lastfm`, then `deadair.musicbrainz`: an accident of spelling, and nothing an operator who trusted one source over another could change short of disabling the others. The setting is a `list` of plugin ids, and it is now one of six that share the same machinery: `plugins/plugin.order.ts` reads any of them with `pluginOrder` and sorts with `byOrderThen`, which puts the listed ones first in the order given and leaves everything else to the capability's own fallback — alphabetical here — so **an empty setting is exactly the old behaviour**. Which key belongs to which capability is one row of `plugins/plugin.providers.ts`, and `SimilarityService.plugins()` reaches its sources through `pluginsInOrder` over that row rather than composing the sort itself. It orders and never gates: an id that is listed but not installed is absent rather than an error, and a source left out is asked after the listed ones rather than switched off — a setting that could silently disable the only similarity plugin would turn a typo into a station with no discovery. `SimilarityService` is scoped, so the setting is read once per refill and a change applies at the next one; the day-long cache holds merged neighbours rather than the order, so nothing needs invalidating.

**A playlist can ask for its neighbours to be mixed in, and they are seeded from the playlist, never from what aired.** Spotify's Smart Shuffle is a playlist with recommendations among it, and nothing here did that: the similar share of a refill only starts once a playlist runs out. `PutOnAirInput.mixInSimilar` (or `rotation.mixInSimilar`, off by default on the chart mix's argument: a playlist is what the operator chose) rides the broadcast's `rules`, and after the put-on-air commit the director sends one `director.mix_in_similar` job. `MixInSimilarJob` takes every `rotation.mixInEvery`-th planned record as an ANCHOR (four by default, at most `MAX_MIX_INS`), asks `SimilarPicker.pickLike` for one record like each anchor (the record-level `similarTracks` first, where a plugin implements it, then the anchor's artist through the same walk `SimilarSetGenerator` runs, lifted out of it for this), resolves the lot once through `PickResolver.resolve` with the broadcast's rules, and posts one `interleaveTracks` command naming each record's anchor. Three things are load-bearing. **The seed is the anchor, not the history**: at the moment a playlist goes on air the history is entirely the previous programme, which is the "Mitch Murder opened on thirteen thrash records" failure `SimilarSetGenerator.seeds` records. **Only a rotation mixes**: `resolveRules` ties the switch to `mayGenerate`, so a setlist or a feature refuses it whatever it asks, unlike crossfade, which a setlist may ask for; and a chart is excluded at the send, being somebody else's published document. **A pick that comes back from the resolver under a different name is dropped**, because the anchor is matched by song key and a guess would put a record after the wrong line. An operator who asked and got nothing is told: `order.mixInEmpty` on the feed, with no similarity plugin or with every pick refused.

**A route is a source too: one artist to another, one record per stop, and every step has a reason.**
`PutOnAirInput.routeFrom` and `routeTo` put on air the cheapest path `planRoute` (`route.planner.ts`) finds
between two artists the library can air a record by (`RouteRepository.ownedArtists`, lead credit, a live
copy, nothing disliked). The links are of two kinds, and the planner keeps which one each hop took: a FACT,
two artists credited together on a record the library holds (`coCredits`, off `deadair.track_artists`),
and an OPINION, one similarity source naming the other (`similarTo`, which now says which plugin's answer
it was). A fact is strength `1`; an opinion is the source's `match`, or its rank where it gave none,
because a score is only comparable inside one source's answer. Every hop costs a base, its weakness, and a
fixed penalty that keeps a short plausible route ahead of a long chain of tiny gains, and those weights are
unfitted and say so. The search is bounded at thirty expansions and sixteen stops, since every artist
expanded is a similarity question to every source. `RouteService.records` then takes one record per stop,
a liked one first and otherwise the one longest off air, and the lot goes through `libraryTracks` and
`PickResolver.vet` exactly as an album does, so a dislike, the period and the advisory policy hold and a
stop that fails them closes the route up. **Planned in the request, unlike a chart**: the console's preview
(`POST /director/route/preview`) asks the same questions first and fills the day-long similarity cache, so
going on air afterwards walks answers already held. `source` is `route`, which the mix-in already leaves
alone. Not yet a schedule-slot source, and MusicBrainz's artist relations (members, collaborations) would be
a second kind of fact the planner could use; neither is built.

**A playlist put on air is a source, not a generator, and the instruction still applies to it.** `DirectorConsoleService.putOnAir` never names a `SetGenerator`, so it cannot go through `resolve` — and it must not, since `resolve` respaces a batch and overwrites title and artist from the catalog row, and a playlist's order and strings are the operator's own. `PickResolver.vet(tracks, { era, preference })` is the narrower method for exactly this: order-preserving, no rewritten strings, and built from the same `rejectBarred`, `withinPeriod` and `bindingsFor` calls `resolve` makes, so a dislike, a period and the advisory policy hold for a track that arrived on a playlist exactly as they do for one a generator picked.

**The playlist's order is the operator's, but where a schedule slot STARTS in it may be the station's.** A slot with `resumePlaylist` opens on the record after the last one from its playlist that aired, rather than on the first, so a playlist longer than the block gets through all of its records over several nights instead of airing its opening hour every time. The order itself is untouched: the vetted list is turned round, not reshuffled, and the turn happens after `vet` so the place is looked for among records the station will actually play. A record no longer there starts the playlist from the top. The place is a song key in `schedule_playlist_positions`, moved only by records the broadcast opened with as they air; how, and why it is not a cursor over the running order, is `director.md` § "Who owns the running order".

**A pick the catalog has never seen is looked up at a provider and INGESTED, and the order of that against the
rules is load-bearing.** The library holds what the account's playlists carry, because playlists are the only
enumeration a provider offers, so a perfectly good pick outside them used to be dropped.
`PickResolver.identify` now falls to `ProviderTrackLookup`, and a hit becomes a real `deadair.tracks` row with
a binding — it has to, because the player fetches every record through `track_sources`, so a copy with no
binding has no URL. The lookup is STRICT (normalized title and lead artist must both match exactly; duration
only breaks a tie), because a near-miss does not error, it airs the wrong record while the console says
otherwise. It is bounded per resolve (`MAX_DISCOVERIES`, counted as attempts) since every miss searches every
provider, and gated by `rotation.discover`, on by default because off makes the path inert.

**Ingest happens BEFORE the rules run**, which is what makes a newly ingested record by a disliked artist get
dropped rather than aired for want of an opinion. The other half is `track_sources.origin`: the sync's
`markMissingTrackSources` only judges `origin = 'sync'`, because the sweep is an argument about what a
playlist WALK saw and a discovered copy is in no playlist — without it the first sync after a discovery
benched everything the station found for itself. A walk that later sees a discovered copy moves it into the
sweep; a lookup never moves a synced one out. What judges a discovered copy instead is fetching it, via the
four-failure bench in `TrackAudioService`.

**The walk starts three ways, and only one of them is judged by the schedule.** `catalog.sync` fires on an
hourly cron that never changes; `CatalogSyncJob` recognises that run by its payload having no keys (pg-boss
delivers a cron run's payload as `null`) and returns early when `catalog.autoSync` is off or the hour is not
a multiple of `catalog.syncEveryHours`, counted from the epoch in UTC, so "due" needs no record of the last
run and a retry inside the hour is still due. The other two are SENT and always run: a provider changed
(`{ pluginId }`, when its settings are saved, it is enabled, or an account finishes connecting to it over
OAuth) and an operator's refresh (`POST /playlists/refresh`, `{ requestedBy: 'operator' }`). Disconnecting an
account deletes the playlist list and the playlist reads kept from it in the same transaction, since the next account may be
somebody else's.
That is why every sender carries a key: a send of `{}` would be read as the schedule and could be skipped.
Only an operator's walk goes on the activity feed, as one `sync.finished` entry, because the button can only
answer "queued" and somebody is waiting to learn it finished.

**A walk of one playlist ingests and never sweeps.** `POST /playlists/{pluginId}/{playlistId}/refresh` sends
`{ pluginId, playlistId, requestedBy }` and `CatalogSyncService.syncPlaylist` reads that playlist's tracks
alone. The sweep above is an argument about what a walk of EVERYTHING a plugin offers saw, so swept against
one playlist every other record from that provider would read as gone, or the proportional guard would
refuse every time and warn the operator about a walk that did nothing wrong. A record taken out of that
playlist stays until the next whole walk judges it. A hidden playlist is refused, 409 at the route and
`hidden` in the walk, on the rule that hiding one takes it out of the library.

**The walk reads a library to its end, however long it is.** It pages fifty at a time and has its own cap,
`CATALOG_SYNC_MAX_PAGES` (a million items), rather than the shared `PLUGIN_MAX_PAGES` of 10,000 that the
console's playlist read keeps. It used to share that one, on the argument that 10,000 was past any real
library. A terabyte Navidrome library is ten times that, and an empty `search3` hands songs over
alphabetically, so the station synced the records starting with a digit, an A or a B, and its shuffle
sounded sequential. A provider that ignores `offset` was the cap's only reason for being low, and
`pluginPages` now catches it at the first page holding the same ids as the one before, which ends the walk as
truncated (no sweep, and neither a truncated list nor a truncated playlist's read is kept) at page two instead of page two hundred.

**A playlist the provider says has not changed is not read again.** The walk read every page of every playlist
every hour whether or not anything had moved, which for one operator was about 5,000 Spotify requests a day to
playlist items alone, and Spotify refused the app once its allowance was spent
([#1128](https://github.com/robert-dean/deadair/issues/1128)). A `ProviderPlaylist` may carry a `revision`, opaque
and compared only for equality (Spotify's is `snapshot_id`), and `deadair.provider_playlist_reads` holds the one
each playlist had when it was last read to its end. Several things about it are deliberate. The row holds the
provider ids it bound as well, because the sweep retires whatever a walk did not see, so a skipped playlist has to
say what is in it; `resightTrackSources` stamps those copies exactly as reading them would, clearing `missing_at`,
so a benched copy still comes back at the next walk. A playlist holding an item that
could not be bound is not kept as read, because that is also what a provider's bad minute looks like, and a row
missing that record would have the sweep retire it. When fewer bindings answer than the row lists, one has been
deleted since and the playlist is read after all. Each row is written as its playlist finishes rather than when the
walk does, so a walk stopped by a rate limit hands the next one a shorter job instead of starting over. And a read
older than `PLAYLIST_READ_MAX_AGE_DAYS` is not trusted, since a revision says nothing about a record whose own
advisory mark or cover was edited in place. An operator's refresh reads everything regardless, because that is
what the button says. A playlist with no revision (every other provider, and Spotify's top and saved tracks) is read on
every walk, as before, and after the others, so an allowance that runs out inside a long one does not keep the walk
from ever reaching the rest.

**A page says whether more follow, because its length cannot.** The walk took any page under fifty for the last
one, and the Spotify plugin leaves out rows it cannot use (a removed track, a local file), so one of those on
page one ended a playlist at 49 records and looked like a complete read. A plugin that leaves rows out answers a
`ProviderPage` with `hasMore`; a bare array still ends at a short page. Filling the page from the next one was
the other fix, and it costs a second request per gap and reads those rows twice, since the host's next offset
does not move. Reads kept before this could be short ones marked complete, so a migration forgets any that hold
fewer records than the playlist's listing counts, and those playlists are read once more.

**The Library page answers from the list the walk kept, and asks a provider live only for a source with nothing
kept.** It used to ask every provider for its playlists on every visit, inside the plugin's call timeout, and a
Spotify that was slow or rate limited (the walk reading it at the same moment was enough) answered nothing: the
page went empty although the walk had read every playlist minutes before and thrown the list away. The walk now
reads a plugin's whole list before any of its tracks and keeps it in `deadair.provider_playlist_listings`, one
row per plugin replaced whole, and only when the list was read to the end, on the sweep's own rule: a list cut
short at the page cap or by a provider repeating a page, cancelled or failed is never kept, because every playlist it missed would vanish from the
page. The walk is the only writer; `PlaylistsService` reads it, and a source's live answer is not kept from
there, since a settings save has already queued a walk for that plugin. Hiding is applied when the list is READ,
so it never waits on a walk. A quarantined or misconfigured source still lists what was kept beside the error
saying why it is not answering; a disabled one lists nothing. `sources[].listedAt` says how old each list is, and
the console reads the page again after Refresh until every list is newer than the press.

**A station playlist is a clone, and every way in is one list of entries.** `deadair.playlists` sat empty from
0005 until import existed; now a file (`playlist.file.ts`, keyed by words and ISRC and never by this
station's ids, per [backup-and-restore](https://github.com/robert-dean/deadair/discussions/6)), a text list
(`playlist.text.parser.ts`: M3U by its `#EXTINF` lines, CSV by header name, `Artist - Title` lines), a pasted
link and a provider playlist the station lists all become the same entries, and `PlaylistImportPlanner` is
the one thing that decides what they would be here. The preview and the import both run it, so the preview is
the decision rather than a forecast of it. It only LOOKS, and about the whole list at once:
`CatalogResolverRepository.findTracks` answers what `findTrackSource` (for an entry that names a provider's
copy) and then `findTrack` (the resolver's own keys) would answer for each entry alone, many entries to a
statement, and `catalog.resolver.batch.test.ts` runs both over one library to hold them to the same choices.
Nothing is searched or ingested while an operator waits on a preview. An import takes the first 1,000
records of a source and says so (`MAX_IMPORT_ENTRIES`), except a backup's, which takes each playlist whole
([`backup.md`](backup.md) § "Playlists are skipped by name"). Every entry becomes a row, in its place: a match, or a placeholder carrying its
snapshot, and since 0051 a placeholder may be a snapshot with no provider id at all, because a line from a
file names a record and no copy of it. Refusing that row would lose the record and its position, which is
the lossy import 0005 was written against.

**Filling a placeholder is discovery, run as a job rather than in the request.** `playlists.fill` is sent
after an import that left placeholders and by the page's button, and `PlaylistFillService` walks a ladder
that is cheapest and most exact first: the library again, then the provider copy the row was cloned from,
asked for by id (the only way a file from another station's Spotify lands on the same recording here), and
then `ProviderTrackLookup.find`, the strict search `PickResolver.discover` already trusts. A hit is ingested
as `discovered`, for the reason the paragraph above gives. It is gated on `rotation.discover`, because that
switch is the station's one answer to "may it add records to its own library", and it is bounded per run
(`MAX_FILL_LOOKUPS`) because every miss searches every provider one after another. It is a `PlainJob`
because it talks to providers between writes. What it misses stays a placeholder, and
`catalog.resolve_placeholders` matches it whenever a sync grows the library.

**A link is claimed by the provider it belongs to.** `MusicProviderCatalog.playlistIdFromUrl` is an
optional PURE parse; the import asks every catalog provider in id order and the first to claim a link wins,
which is why a provider claims only what it is sure of (Navidrome, Jellyfin and Emby only a link into their own configured server, Plex only a Plex Web link naming its own server's machine id, which it learns on its first playlist walk).
It is called directly rather than through the invoker, since a throw there is a bug in a string function
and must not count toward quarantine the way a failed upstream call does. The tracks are then read through
`PlaylistsService.getPlaylistTracks`, so the access narrowing and Spotify's refused-playlist fallback both
apply exactly as they do when the console lists one.

**A chart pick carries where the chart placed it, and nothing else in a pick does.** `chartPicks` sets
`TrackPick.chart` (rank, the chart's name from `ChartsService.nameOf`, and the peak, the run and last week's
position only where the source gave a positive whole number, plus the station's own counts on the station's own
chart; see below), `PickResolver` copies it onto the record it resolves to as the one field
taken from the PICK rather than the matched row, and it rides `station_lineup.items` inside the track, so a
restart keeps it. Both chart paths set it: a chart aired whole and `ChartSetGenerator`'s share of a refill. It
is a fact about the edition the station read and is never updated; a chart that moves on afterwards does not
move a record already in the order. It decides nothing about what airs. What reads it is the break writer
(`breaks.md`), and whether a show says it is `StationLineupRules.chartPositions`, absent meaning yes.

**The station has charts of its own, ranked from what it did and never stored** (`charts/station.chart.ts`).
Every other chart is a plugin's published document; `StationChartSource` adds a weekly Top 40 and a Favourites
list to the same menu under the `station` qualifier (`station:top-40`, `station:favourites`), named after the
station, so a slot, the Desk and the chart page reach them with no path of their own, and a countdown of the
station's records is an ordinary chart slot. The points are one per play
(`play_history`, so a record handed over and retracted never counts), three per listener request by when it was
made (declined ones excluded) and one off per skip, and a record the station likes, by the same
`effectiveRating` the draw reads (`catalog/effective.rating.ts`, moved out of the director so the two cannot
disagree), gets half again. Four things are deliberate. **A request outweighs a play** because plays are the
station's own choice, and plays alone would make the chart a report on the rotation rules. **A like is a lift,
not a count**: a rating is one flag with no date, so "likes this week" is not a fact the station holds, and
multiplying leaves a liked record nobody heard at nothing. **A dislike or a suspension keeps a record off
here**, not downstream: the resolver would drop it anyway, and a placed record dropped late leaves the countdown
with a number missing that the presenter then reads out. **Every position is a different number**: ties go to
more requests, then the most recent play, then the song key. A record needs two points to chart. The week is
Monday to Monday in the station's zone (Postgres's `date_trunc('week', … at time zone …)`, so no boundary is
worked out in Node), and the edition aired is the last COMPLETE week, so a Saturday show and its Sunday repeat
agree and no countdown is of a week still being played; a `date` names the week it falls in, clamped to that
one. Last week's position, the peak and the weeks on are DERIVED by ranking each of the 52 weeks up to and including an
edition by the same rules, rather than recorded when an edition airs, because a stored edition is a second
account of what aired beside `play_history` that drifts the first time a rule here changes; the cost is that an
earlier week is judged by today's ratings. That is also why `play_history` and `track_skips` are now kept for
`PLAY_HISTORY_KEPT_DAYS` (400) while every rotation reader still stops at `PLAY_HISTORY_RETENTION_DAYS` (120):
keeping more rows must not move the deep-cut lean or the smart shuffle, and `lastAiredByArtist`, which had
relied on the prune for its bound, now carries the 120 days itself so a brief's never-aired acts still lead.
What does see the longer history decides nothing about what airs: a record's play total on the catalog page,
and the "played here" ordering of the lyrics and fact passes, which only choose what to fetch first. The station's charts are listed LAST,
so a caller that took the first chart on the menu still takes the one it did, and `ChartsService.hasCharts`
still answers for plugins alone, so the chart tool and the refill's chart share stay off on a station that
installed none, and naming `station:top-40` as `rotation.chart` does nothing there. Where a plugin is
installed it works, and the operator should know what it is: a share of every batch drawn from a chart ranked
by plays, so what aired is offered again, the loop the deep-cut and smart-shuffle leans exist to lean against.
A plugin calling itself `station` is left off the menu rather than shown under ids that answer with the
station's own, and the director and the schedule file read the qualifier as no plugin at all, so a
station-chart broadcast is never stamped with a `sourcePluginId` and an imported schedule does not warn that
`station` is not installed. `ChartsService` strips the `station` counts off anything a plugin answers, since only the station may
claim what aired here. `scripts/station.chart.smoke.ts` holds the SQL to the week boundaries against a real
database.

**A chart airing inside a slot is cut to the time the slot has left, from the top.** A hundred-record chart
in a four-hour block played ranks 100 down to about 45 and was cut off by the next changeover, so the part of
a countdown everybody waits for never aired. `putOnAir` reads the slot before the tracks now, and
`chartTracks` resolves the chart in RANK order, keeps the longest run from number one whose lengths fit
(`fitAirtime` in `chart.airtime.ts`, counting each record by `recordSpacingLength`), and only then turns it
round for a countdown, for the same reason `chartPicks` caps before it reverses. The budget is
`minutesLeftInSlot` less `CHART_TALK_SHARE` (a twentieth, measured from what the station says) when the
broadcast takes breaks, and the run may go PAST it by the record that airs last, up to
`schedule.overrunMinutes`: a changeover leaves the record on air playing, so number one only has to start
before the boundary, and fitting strictly inside finished a setlist early into silence, since a setlist
cannot top itself up. Number one never starts after the boundary, which is what a changeover would drop.
Lookups
are capped to about half again what fits (`lookupsFor`), so a one-hour slot does not search a hundred
records. A station with no schedule airs the whole chart, and so does `ChartSetGenerator`'s share of a
refill, which has no shape to end on.

**A countdown that falls behind is cut again, from its lowest ranks still to come.** The fit above is made
once, and everything after it holds the order where it stands: the audience gate keeps it exactly where it
stopped, a setlist cannot top itself up, and a changeover drops whatever is queued behind the record on air.
The US countdown on 2026-10-23 sat out 47 minutes with nobody listening, picked up at number 34 with the same
13:00 to beat, and never aired the top eleven. So `putOnAir` stamps `countdownEndsAt` on the order (the slot's
end, from the top of the minute the fit read, migration 0112) for a chart cut to a slot and played as a
countdown, and every commit pass runs `keepCountdownOnTime`, which asks `overdueCountdown` (`chart.airtime.ts`)
the fit's question again of what is left: the countdown records still `planned` and not kept by `staysPut` are
fitted from number one into the time to the end, with the same talk share and the same overrun, after charging
everything else ahead of them (the rest of the record on air, anything the player holds, a request, the record a
held break announced), and the lowest ranks that fall outside are spliced out and named on the feed
(`order.countdownCut`). A break written for one of them is reopened as any broken promise is. Every pass rather
than on the audience arriving, because the gate is one way to fall behind of several, and while the station is
quiet too, so the first record a returning listener hears is already one that fits. It cuts only before the end
and never while an operator holds the broadcast, since past the end a cut protects nothing, and that is also
what keeps a countdown on `on_end: 'repeat'` from being cut down to number one on its replay. It never adds a
record back: a countdown running early stays as it is. The deadline is the slot's end as it stood at `putOnAir`;
an operator who moves the slot's end mid-show does not move it.

## The station's opinion, and the policy over it

**A suspension is a dislike's instruction with an end date, and it rides every read a dislike does.**
`suspended_until` sits beside `rating` on `tracks`, `albums` and `artists` (migration 0115) and is read at the
point of use against `now()`, after `station_lineup.hold_until`: nothing sweeps it, so nothing can fail
overnight and leave an artist off the air, and a lapsed one reads exactly like one never set. `infinity` is
refused, since an indefinite suspension is a dislike. It never touches the rating, which is the whole reason
it exists: suspending a liked artist for a week must not cost the like. `catalog/suspension.ts` holds the one
predicate (`suspendedNow`, raw so both SQL dialects here can take it), and it reaches through
`track_artists` for `credited.dislike.ts`'s reason, so a suspended act is not back on air as somebody's
guest. Every query that keeps a disliked record off the air carries it next to its rating clauses: the
draw, `searchPlayable`, `ownership`, `dislikedArtistKeys`, `styleVocabulary`, the route reads, a listener's
requestable records and the artists a brief names or a show lists. In memory, `CandidatesRepository.standingsFor` (once
`ratingsFor`) answers the rating and the suspension side by side, and `rejectBarred` (once `rejectDisliked`)
drops both, so there is one filter rather than a second one that must always be called beside the first.
The dislike veto that reaches into the running order (`vetoDisliked`) reads the rating alone on purpose: a
suspension does not empty the order, and the two or three records already in front of an operator are
theirs to remove.

**An opinion is held at three levels and inherits DOWNWARD in both directions.** `artists`, `albums` and `tracks` each carry a `rating` of `-1 / 0 / 1`, written from the console through `PUT /catalog/{artists,albums,tracks}/{id}/rating` (`platform.manage`; the wire spells it `liked / neutral / disliked` and `catalog/rating.ts` is the only place that meets the column, because the ORDERING is what the SQL below needs and nothing outside the database reads it as a number). `CandidatesRepository.effectiveRating` is the one expression that collapses the three into one, and it is **not** a `least()`: a dislike anywhere wins outright, because a dislike is an instruction no lineup may turn off, and otherwise the strongest LIKE carries, because liking an artist means play more of them and liking one song means play that song more. It was a plain `least()` for as long as it existed, which got the veto right and silently swallowed the other half — a liked song on an unrated record by an unrated artist came out `0`, so `weightOf` doubled nothing an operator could produce without rating all three levels identically, and liking a record did nothing whatsoever. Both `sample` and `standingsFor` go through it so the draw and the resolver cannot disagree. Nothing unit-tests it, since it is SQL: `apps/api/scripts/rating.smoke.ts` is what covers it, against the real database.

**A dislike also reaches a running order that is ALREADY BUILT, which for a long time it did not.** The two
places above — the draw's own SQL and `PickResolver.resolve` / `vet` — are both places a running order is
BUILT, and a lineup is then a stored list of items walked by state, with `StationLineup.nextPlanned` reading no
rating at all. Measured on the live station on 17 September: it went on air at 07:32 from an imported playlist,
so every record on it was vetted at that instant; the operator disliked an artist at 08:23; two of that
artist's records aired at 09:10 and 10:44 and two more were still `planned` hours later. Nothing was broken —
the rating was written and every later DRAW honoured it — the order simply never asked again. `CatalogModule`
is registered before `DirectorModule`, so the fix is the backwards edge `StationBus` exists for: the catalog
publishes `catalog.disliked` from an `AfterCommit` hook (published inline, the subscriber's read answers with
the row as it stood BEFORE the write, which is the original bug with a mechanism in front of it), and
`DislikeVeto` forwards to `DirectorConsoleService.vetoDisliked`. That **re-judges the whole remaining order
through `standingsFor` rather than resolving what was rated to a track list**, which is not a shortcut: it is the
same expression the draw uses, so a disliked artist GUESTING on a record is caught here exactly as it is at the
draw, where matching on the lineup's own `RundownItem.artist` would have seen the lead and only the lead. A
line whose `trackId` the catalog does not hold is KEPT, which is `vet`'s own answer at the same fork. The edit
goes through `StationLineup.remove`, so a forbidden break is marked rather than spliced and a forbidden beat
takes its production with it; a record the player is holding is marked `skipped` and the queue retracted; and
the record ON AIR is cut where it stands, in the two fixed halves a skip to a record already uses — the order
inside the mailbox, `PlayoutPusher.skipCurrent` outside it, because the cut waits out a boundary. A refill is
re-armed and `reopenPromises` rewrites a break that promised one of the departed records, both of which
`DirectorService.thin` was already doing for the record that cannot be fetched.

**An advisory is a LABEL on a COPY, and the policy over it is not a rotation rule.** `track_sources.advisory`
is `explicit` / `clean` / null, per BINDING rather than per track because a clean edit and the explicit
original collapse to one `deadair.tracks` row (`resolveTrack` matches on `title_key` + artist and the edit's
own ISRC misses) and stay two copies — the binding IS the version, so `rotation.advisory` (`prefer-explicit` /
`prefer-clean` / `clean-only`) is almost entirely binding selection in `CandidatesRepository.bindingsFor`, and
a work left with no eligible binding falls into the existing "nothing can play this" drop rather than a second
mechanism. Four things are load-bearing. It is named for the LABEL and not the words — nothing here reads a
lyric, Spotify is passing on a marking — so **`lyrics` stays reserved for the text**, which
[track-lyrics](https://github.com/robert-dean/deadair/discussions/47) wants for a thing the station may read and never say; `content_rating` was
rejected because `tracks.rating` already means the operator's `-1/0/1` opinion. It is read at the point of use
and deliberately **not on `ResolvedRules`**, because `NO_RULES` zeroes that bag and a setlist — whose whole
mechanism is starting from the rules off — would silently begin swearing; it follows `rejectBarred` instead.
The advisory **outranks the operator's provider preference**, since the policy is a rule about content and the
provider list is a preference about delivery, and ranked the other way a `prefer-clean` station whose clean
copy sits on the second-choice provider is handed the explicit one from the first with nothing saying why. And
`clean-only` demands a **positive `clean`**: most providers never mark anything, so a library from one of them
plays nothing, which is the honest answer and is paid for in the setting's help text and in `AdvisoryWatch` —
it tells that state apart from an empty catalog by asking the same draw again with the policy off, and writes
one `station_events` row on the edge. The presenter side is separate and asymmetric on purpose: `speaksClean`
is true for BOTH non-default states, because a preference is only a lean about which copy to play when there
is a clean twin to choose, and a presenter always has the choice of their own words. Nothing checks the
model's answer against it. `apps/api/scripts/advisory.smoke.ts` covers the SQL.

**The operator's own account-level explicit filter is reported and never enforced** — the plugin reads
`explicit_content.filter_enabled` and `filter_locked` off a profile call it already makes — because the audio
comes through the shim rather than the Web API and whether that filter binds on the fetch path is unmeasured;
see [clean-copy-matching](https://github.com/robert-dean/deadair/discussions/9), which also holds the deferred matcher for a clean copy the playlists
never carried.

## Never-play rules, and the genre steer

**A rule forbids a KIND of record, beside a dislike, which forbids one thing.** Ideas #22 is the design and
`director/block.rules.ts` the evaluation: a `genre` rule refuses any record tagged with that genre or a kind
of it (`genre.match.ts`: words compared after `normalizeKey`, the target a contiguous run inside the tag, so
`Punk Rock` falls under `Punk`, plain `Pop` never under `Pop Punk`, and `Trap` never under `Rap`); a `tag`
rule is exact. A `version` rule refuses a version of a record rather than a kind of music, and `live` is the
only one: `live.version.ts` reads the markers a provider writes on the title and the album ("War Pigs -
Live", "(Live)", an album named "Live in Nottingham" or ending on "Live"), never the word wherever it falls,
because "Live Wire", "Live And Let Die" and *Long Live The Kane* are studio records. Measured on the live
station, 2026-10-14: no record of 5485 was TAGGED live, and the reader flags 35, every one a live recording.
It reads text rather than tags, so `NeverPlay` reads titles and albums (`CandidatesRepository.namesFor`)
only when a `version` or `holiday` rule holds, the draw's SQL is given only the targets of the rules that
read tags (`genre`, `tag` and `holiday`), and the model's search
judges a provider row by its title and album where a genre rule cannot judge it at all. A `holiday` rule
refuses a holiday's records whether or not anybody tagged them, and is described below. Scopes are a season
of `MM-DD` days wrapping the year end, a window of hours wrapping midnight,
station modes, schedule slots and an expiry, each optional and absent meaning always, and `exceptCharts`, described below. Rows live in
`deadair.block_rules` (0069). **Exclude only, and absolute**: no "only these genres", and no relaxing when the
station runs short, including for a listener request. A record nobody tagged falls under no `genre` or `tag`
rule.

**A `holiday` rule takes any evidence there is, because the tags are the evidence that is missing.**
`christmas` is the only one, and `holiday.match.ts` reads four things, any of which is enough: a tag a genre
rule would match, the title or the album naming the holiday as whole words, and the subject the station wrote
from the lyric (`lyrics/lyric.subject.ts`). Measured on the live station, 2026-12-27, the day a genre rule
against `christmas` took over from the season and two untagged Christmas records aired: of 7793 records 69 were
tagged and 21 more matched, of which 20 were Christmas records and one was not ("Everything She Wants", on the
album *Last Christmas*). The album is kept despite that, being the only evidence for five of the twenty, and
"sleigh", "winter" and "merry" are left out because they name other things. **This is the one refusal that reads
a model's words, and it is not the mood argument over again**: a mood is a judgement right about half the time,
where a subject naming Christmas or Santa rarely does so by accident, and all four records it alone caught were
Christmas records. A failed read of the subjects costs that evidence and never the batch. A subject takes a while to arrive (a median of 23 minutes, and 24 of 163 records aired before
theirs), so for a record the station has just met the title and album are all there is, and an oddly named one
can still air once. Subjects are written only while `lyrics.subjects` is on, which it is not by default: with
it off the rule reads the ones already stored and otherwise goes by tags, title and album. `EVIDENCE` in `block.rules.ts` says what each kind of rule reads, so a pass fetches only
that, and `blockedByName` judges a record with no catalog row yet (a provider's, or a playlist's track not taken
in) by the rules that read a title and an album.

**A rule can leave chart shows alone, and it is off unless asked for.** A chart is somebody else's document, so a
refusal in it plays nothing instead: it shortens the show. On the live station, 2027-01-01, a rule against the
genre `christmas` was back in force while the Hot 100 was still the holiday one. Only 24 records made the order,
number 77 up to number 19 and none of the top eighteen, so the countdown ended two hours early, and a setlist cannot top itself up, so
the station was silent until the next show. `exceptCharts` (`except_charts`) is the way out, and
`PickBroadcast.chart` is what it is judged by. Only `DirectorConsoleService.chartTracks` sets that, for the records
it reads off the chart. A refill does not, even of a chart show and even through `ChartSetGenerator`: those are the
station's own picks, and the rule holds over them. `inForce` is the coarser reading, and says "not now" for as long as
a broadcast built from a chart is on. A dislike, a suspension and the advisory policy still hold over a chart.

**Enforced where a dislike is, never beside it.** `NeverPlay` (`never.play.ts`) narrows the rules once per
call and reads tags only when one holds, through `CandidatesRepository.tagsFor`, the one place the tag union
is written for the pick path (the enrichment `genres` arrays at the track and at its artist, never the
promoted `tracks.genre` scalar). `PickResolver.judge` drops a blocked pick FIRST, beside `rejectBarred`
and not on `ResolvedRules`, so `NO_RULES` cannot zero it and a setlist still obeys it; `vet` holds it over a
playlist, a chart, an album and a single record. Callers pass the broadcast they pick for (`PickBroadcast`:
mode, slot and whether the records are a chart's own) so a scoped rule is judged against it; one that cannot say leaves a scoped rule unjudged
rather than guessing. The model's music search asks the same class and over-fetches three times so a model
is not shown what the station will refuse and is not left with too few rows. Records already in a running
order stay: a rule holds from the next pick.

**The floor refuses before it draws, too, and the resolver stays the guarantee.** With the rules applied only
at `PickResolver`, `CatalogSetGenerator` drew a sample, weighed it and chose among records a rule would
refuse, so a station refusing most of its library got a batch the resolver emptied and a refill that
starved with playable records still in the library. The generator now asks `NeverPlay.holding` with the
broadcast it is drawing for (`SetInputs.broadcast`, passed by `planRecords`) and draws round what holds.
**SQL gets only exact equality** (`SampleExclusions.refusedTags`: a tag that IS the rule's value, ignoring
case and outer space), because that is provably a subset of what `genre.match.ts` refuses; a SQL copy of the
word-boundary fold would be a second matcher, and in the exclude direction a disagreement is a silent
over-block. Each drawn batch is then judged by `NeverPlay.blockedUnder`, the resolver's own code, and what it
refuses is made up by drawing again without anything already drawn, the next draw sized from the refusal rate
so far, at most four draws. A rule table that cannot be read costs the early filter and never the batch.
Neither half is deletable because the other exists: picks reach the resolver from generators that never read
this repository. The console's rules panel limits a rule to modes and schedule blocks, and names a block that
has since been deleted by its id.

**The steer is the positive half #22 refused to make a rule, and it is a weight.** `deadair.genre_steers`
holds one lean per station: genres until a time. `CatalogSetGenerator` draws a second, loose sample of
records tagged with something CONTAINING a steered genre (positive, so loose is safe), matches the whole
draw precisely, and gives a real match `STEER_LEAN` (four) times its weight through `RotationCandidate.lean`.
`ModelSetGenerator` puts it in the user turn as "choose mostly from these, and still choose something else".
Nothing ever removes a record for being outside a steer, so it can never leave the station with nothing to
play: a lean toward a genre the library barely holds plays what it has and fills the rest as usual.

**A season is the same lean, on a yearly range of days, and it loses to a steer set by hand.**
`deadair.genre_seasons` (0150) holds any number: a name, genres, two `MM-DD` days read by the never-play
rules' own `inSeason` (so `12-01` to `01-06` wraps the year), an optional list of schedule slots and an
on/off switch. A steer lasts 24 hours at most, so "Christmas music in December" was somebody setting it
every morning; a December special replaces the weekly shows instead of flavouring them, so every show
needed a copy that drifted; and an occasion is one day of which only the FIRST match counts, so a lean on
one vanished on any day another occasion sat above it. **`SteerInForce` (`steer.in.force.ts`) is the one
place the three readers ask** (`CatalogSetGenerator`, `TagSetGenerator` and `ModelSetGenerator`), passing
the broadcast they pick for: the steer in `genre_steers` if one is in force, and only then the seasons,
added together (`seasonalGenres`, each genre once, capped at the steer's twenty), because two leans in
force are both things the operator asked for. A steer set by hand WINS rather than adding, being the
operator's word for this afternoon and running out by itself. A slot-limited season leans nothing for a
caller that cannot say which show it is for, on a never-play rule's terms. It is judged at the refill on
the station's clock, as a rule is, not when the batch airs: a refill late on a season's last night may
lean a few records that air just after midnight.

**A steer also reaches past the library, through `TagSetGenerator`** ([#207](https://github.com/robert-dean/deadair/discussions/207)).
Without it, the only path from a steered genre to records the station does not own was a model naming acts
from memory. While a lean is in force (the steer, or else the seasons in force, both through `SteerInForce`), it asks `SimilarityService.tracksForTags` for any of the steered genres
and takes `rotation.tagMix` of the refill (a quarter by default, inert without a steer), each artist once and
none the batch is avoiding or the cooldown holds. It sits between the chart and the similarity binding: below
a published chart, above an inference from what happened to air. The picks are names, so `PickResolver`
judges and looks up every one. It reads the lean and never the brief, so it declares `ignoresBrief`, and a
binding brief leaves it out. **A genre nobody tags is said, not swallowed**: when a source answers that nothing carries
the steered genres (`SimilarityService.askTagged` tells that from a source that failed), `TagWatch` writes one
`rotation.steerUntagged` warning to the activity feed per set of genres (`TagWatch` keys on the genres, so a season's lean is reported the same way), cleared once the genres find records, so a
misspelled genre reads as a spelling to fix rather than as a station quietly doing half of what it was asked.

**The steer's sibling for what is SAID is the talk direction**, and it touches no pick: a line the presenters
lean on for a few hours, one per station, read by talk breaks, changeovers and banter and never by bulletins or
calls. It lives beside the steer on the console's rules tab and is described in `docs/internals/breaks.md`
§ "The talk direction".

## A show's mix flow

**Amounts in a brief reach only the model, and the model cannot keep count.** "Black metal only now and
then" and "a rare sinful pop hit" in the Church show's brief were read by the model, which chooses part of
each refill (`BriefArtistSetGenerator` takes 40% from the acts the brief names with no model at all), plans
one batch at a time and never sees a running count. Over five Sundays the show aired black metal on about a
quarter of its plays and its gospel line nothing. A **mix flow** is what the station enforces itself: a show's
rules as nodes and wires (`schedule/mix.types.ck`, `schedule_slots.mix_flow`, 0143), carried onto the
broadcast's rules (`StationLineupRules.mixFlow`) the way a festival is.

**The record is followed down the wires, one at a time** (`director/mix.flow.ts`, `walkRecord`). It enters at
Picks; a Split sends it down the first branch it matches, else "everything else"; a Block holds a named band;
a Limit share or Limit count holds it when it would take the records that passed through that node past the
node's amount, per show or per hour; No two in a row holds it when the last counted record passed through the
same node; a Merge joins wires; reaching On air means it may air. A Split reads the band's main genre, the
artist, the decade, the hour, how far through the show it is, the genre of the last record, the model's
answer to a question, or the record's measured energy. **An energy split reads a third of the LIBRARY**
(`MixRecord.energy`, `libraryThird`), unlike the energy stages, which lean by thirds of the pool: a split is
a rule the counts replay, so a record must go down the same branch every time the show's history is
walked, and a third of whatever one batch held would move it. Read only for a flow that splits by energy
(`splitsByEnergy`), in the resolver and the replay alike; a record not measured yet matches no energy
branch, as a band with no genre matches no genre branch. A Time switch is a number rather than a record
path: wired into a Limit share's input 1,
it gives that limit one share before an hour and another from it, and wins over the node's own `percent`.
Every node is a pure test on the record and the counts, so one function serves the resolver, the shortlist
and the counts themselves. **A limit's group is whatever passed through
it**, and the counts come from replaying the show's aired and queued records through the flow as it is now
(`countThrough`), each in the hour and at the point in the show it aired, so a flow edited mid-show counts
the show so far by its new wiring. A record a Require added is replayed from Picks, since the history does
not say which node added it, so once it is queued it counts against the limits it skipped. The first record of a
group is always let through, so 10% is a share and never a ban on a show that has aired nothing yet.
**A node can be bypassed** (`MixNode.bypassed`): switched off without being taken out, so an operator can
hear the show without one rule and put it back. While bypassed it holds nothing and is left off the path
(`walkRecord`), and `budgetLeft` tells the model nothing about it. **Switched back on, it counts the show so
far by the flow as it now stands, the time it was off included**, as any mid-show edit does, because the counts
are a replay of the show's history (`countThrough`) and not a stored path: a Limit count of three switched back
on after five black metal records holds the rest. Remembering what aired while it was off would need a path
stored per record, which the replay exists not to have. Besides that, a bypassed Split sends everything down "everything else", a bypassed Require
never falls due, a bypassed judge asks nothing, and a bypassed Time switch leaves its limit on its own
`percent`. Its wires are checked as if it were on, so switching it back can never produce a flow that does not
run; Picks, On air and Merge cannot be bypassed, since none of them is a rule.
`mixFlowProblems` (`schedule/mix.flow.validate.ts`) refuses at the save anything that would not run as drawn:
a loose output, which would drop records without a word; a circle; a wire joining records to a number; a node
missing what it needs.

**A record's genre is its BAND'S MAIN genre**, the first its artist's enrichment lists
(`CandidatesRepository.mainGenresFor`), matched with `refinesGenre` so "Norwegian black metal" is black metal.
Not every tag, because "is this black metal" asked of every tag answers yes for Mercyful Fate and Behemoth,
whose second tags say so, and a limit on black metal would then count most of a metal show. The cost is the
other direction: Behemoth is death metal to a flow (Last.fm's first tag), and a flow author who disagrees
splits by artist. A band no provider gave a genre matches no genre branch, unless the genre walk has named
it one: with `mixFlow.artistGenres` on, `ArtistGenreJob` has the model name a main genre for each such band,
led by what is about to air, and `mainGenresFor` falls back to it (`artist_genre_judgements`, 0145). A
provider's genre always wins, so the walk only ever fills a gap; 587 of 4205 live artists had none on
2026-11-17.

**What counts, and what never does.** `play_history.requested` (0144) marks a record a listener asked for and
what a request show played after one, written off the running order's own line when the record airs, and
`countedDuringBroadcast` leaves them out; the queued half of the counts leaves out lines with `requestId` or
`followsRequestId` too. A request and its follow-ons are also never JUDGED: they resolve with `keepOrder` and
are handed no flow. A listener who asks for a black metal record has not used up the show's black metal.

**Held at the resolver, last, on the batch in the order it will air** (`PickResolver.holdForMix`, after the
artist cooldown), each kept record counted before the next is judged so one batch cannot take a share twice.
A held record is simply not in the batch; the order asks again when it runs short. It fails open in one case:
when the flow would hold every record in a batch that had some, the limits give way and the log says so,
because a show starved into silence by its own amounts is worse than one over them. A record is given back
only if it reaches On air with the limits lifted, so a Block anywhere on its path still holds it; a record
waiting for the judge's answer is given back only when lifting the limits alone gives back nothing, which is
the one way a record can air before its answer.
**The model is told the budget**, as it is told the per-artist cap and for the same reason: `budgetLeft` says
what each limit and block allows now and `mixBudgetSentences` words it ("No more records (main genre black
metal) this hour. Any you name are dropped"), into both `setPrompt` and `shortlistPrompt`; and `screen` leaves
off the shortlist a record the flow would hold now. `MixFlowReader` reads the counts for a refill and
a replan; a read that fails costs that batch its flow and never the batch. A prepared opening is judged with
nothing counted.

**A judge split asks the model what a tag cannot say.** Tags say a record is pop; nothing in the catalog
says it is the "sinful pop hit" a brief meant. A split with `splitBy: judged` carries a yes-or-no `question`, and the
walk sends a record down the branch its STORED answer names (`mix_judgements`, 0146, keyed by `judgeKey`, a
hash of the normalised question, so two shows asking the same thing share answers). **A record with no
answer yet is held at the split** and the picker writes the question pending (`MixJudgeRepository.askLater`,
from both `resolve` and the shortlist); `MixJudgeJob` answers pending rows every five minutes at background
priority, the web search its one tool, and "could not place it" is kept as no. The cost is that a record waits
a refill for its first answer, the same spirit as a band with no genre matching none: nothing airs on a guess,
and the model is never asked anything on air. Nothing is asked unless an operator drew a judge, so it has no
switch of its own; `llm.judgeModel` says which models answer. Not built: asking ahead of a show's start for
the records its flow is likely to meet, so its first refill has answers to read.

**The console draws a flow on a canvas** (`apps/web/src/components/mix`, React Flow, MIT), opened from a
rotation slot's editor and saved with the slot. Each node's settings are inputs inside the node and each
socket a handle, numbered as the contract numbers them (`socketsOf`, a copy of the API's). The canvas marks
on the node, and lists beneath it, what would stop the flow running (`flowProblems`, a short copy of
`mixFlowProblems`, circles and unreached nodes included, so a flow the canvas calls ready is one the save takes), refuses a wire between unlike sockets or into a socket that already has one but a Merge's, keeps a split's wires on
their branches when its branches change (`relinkSplit`), offers each selected node a toolbar (Bypass, Take its wires off, Remove; Picks and On air are
marked fixed), and draws a dotted wire from each limit back to
Picks that is never stored: it is what the model is told. The show's page lists the flow (`mixOutline`, which
answers `undefined` for a flow a list would draw wrongly, such as branches ending at different Merges) with a
Block's bands, a Limit share's percent and a Require's `afterPercent` editable in place; rules are added by
search (`AddRule`, narrowed by `kindsAt` at a dropped wire); and Use this flow is disabled while `flowProblems`
lists anything. The station's own check stays the authority.

**A Require node is a promise, so its record goes FIRST** (`MixRequireSetGenerator`, ahead of the festival
and the brief's acts in the chain). A prose "rare pop hit" produced one pop record in five Sundays; a require
node is due once the show is past its `afterPercent` and nothing counted satisfies it (`dueRequirements`:
`any` of its genres, or `each` in turn, or one of its listed records when it names no genre), and the
generator adds one record per due node: of its listed records the one aired longest ago and not already
queued, else a library record whose band's main genre refines one wanted (`sampleByMainGenre`, a loose
positive draw matched precisely in code). The pick names its node (`TrackPick.mixEntry`), and the resolver
walks it FROM THAT NODE, so wiring decides what judges a required record: wired into Merge it skips the
show's limits, and a Block downstream still holds it. A requirement whose record did not air is still due next
refill, because nothing in the show satisfied it.

**A flow can be drafted from the brief, and the model writes RULES, not the graph** (`director/mix.draft.ts`,
`MixDraftService`, `POST /schedule/mix-draft`). The model is good at reading "black metal only now and then"
as a tenth of an hour and bad at numbering sockets, and a wiring slip is exactly what a save refuses. So it
answers with a short list of rules (block, limit, require, no two in a row), each with the phrase it came from,
plus the phrases it left to the picks and the ones it was unsure of as a question with options, and
`buildMixDraft` lays the rules out in one shape every time. Picks, a Block per band list, then one LANE per
limit or "never two in a row": a genre split whose branch runs through the rule (a Time switch feeding a
share for "a third after ten", a judge behind the split when a genre cannot say which records are meant,
its "no" held by a count of 0 or passed on as the model says) and whose "everything else" skips it, both
joining at the lane's OWN Merge before the next lane. That last part is what makes every record meet
every rule that matches it: with one Merge at the end, a black metal record taken by a metal lane never
reached the black metal lane after it, so "never two black metal in a row" beside "metal at most 30%"
held nothing while its reading said it applied. Require nodes skip the lanes, because a promise is not
counted against the show's limits, but pass a Block naming every band the brief bans on their way to the
final Merge: wired straight in, a required "black metal" could draw Burzum. A draft takes at most 3 bans,
6 lanes and 4 promises, so what it builds always fits the contract's 64 nodes and 128 wires, and says what
it left out. Every flow it builds passes `mixFlowProblems` and the contract's own schema, a test walks all
511 combinations of rule kinds through both, and others walk real records through drafted flows, because a
flow can be well formed and still hold the wrong records. The prompt carries the library's 60 commonest
main genres with their band counts (`commonMainGenres`), so the model names "black metal" rather than a
synonym no tag matches. An unreadable answer is asked once more, then refused (502), never repaired by
guesswork (a drafted flow failing `mixFlowProblems` would be the builder's bug, and answers 500); an answer that ran out of time is NOT asked again (503), because a second try spends the same
budget the same way. It asks for no thinking (`reasoningEffort: 'none'`): this is extraction, and at
`medium` gemma4:26b on a 16 GB GPU spent the whole budget thinking and answered nothing, where without it
the same model drafted the Church brief in ten to twenty seconds. A fixed effort in the model plugin still
overrides it. The budget is 75 seconds plus 15 of queueing, under the 100 seconds a proxy in front of a
station commonly allows (Cloudflare's), so the operator reads the station's reason and not a proxy's timeout
page; a second try gets only what is left of that one deadline. The route is exempt from the request
transaction (`mixDraftExemption`), as drafting a persona is, so a connection the director shares is not held
for a model's answer. It runs at `preview` priority on its own model list (`llm.mixDraftModel`), and nothing is saved: the
operator looks the draft over on the canvas, answers its questions (which redrafts with the answers in the
prompt) and saves the show as usual. The Church draft blocked Burzum, held black metal to 10% and allowed
one judged pop hit a show; it also promised a gospel record the brief only allowed, which is what the
questions and the canvas are for. The console's side is `apps/web/src/components/mix` (`mix.readings.tsx`
beside the canvas: pointing at a phrase lights the nodes drawn from it).

## What the model is offered

**ONE search tool, because the split between two was a decision the host could make itself.**
`MusicSearchTool` (`search_music`) reads `deadair.tracks` and fans out over the provider plugins in one
answer, and every row carries `owned`. It was two tools — `search_library` and `search_catalog` — and choosing
wrongly used to be silent and fatal, because a provider pick matched no catalog row and was dropped.
`PickResolver`'s lookup rung ended that, and in ending it turned the split into a PREFERENCE the model had to
arbitrate on every call using no information the host lacks. That arbitration is where briefed refills died:
told to search the library first and reach past it only when it could not fill the ask, a model briefed
`artists like mitch murder` against a library of rock and metal searched the LIBRARY for one synthwave
neighbour after another, got nothing every time, and ran out of tool steps before it answered. So the
preference is now a field rather than a choice: an owned record is catalogued, bound, usually on disk and
measured, and an unowned one is fetched when it is chosen. Four things are load-bearing.

**`ownership` matches the resolver's own keys** (`title_key` + `artist_key`, the same ones
`CandidatesRepository.findByName` uses), because `owned` has to be the claim `PickResolver.identify` will act
on rather than a looser one that reads as free and costs a download.

**Bans narrow BOTH halves now** — `dislikedArtistKeys` is a second read precisely because a provider row by a
banned artist joins to no catalog row and the first cannot see it — while **rotation rules still narrow
neither**, since variety is enforced at the point of choice and pre-filtering returns a worse pool on a small
library. The shortlist below DOES screen by the rotation rules, and only because it screens with the
resolver's own give-way rules, so it is never narrower than what `PickResolver` would keep.

**The providers are reached only when the library comes up short** (`THIN`), or always if the operator sets
`llm.alwaysSearchProviders`; the default is not merely thrift, because break writers share this tool and
theirs check a record already in the catalog, so under the default a break write never waits on a provider.

**A style reaches the providers as `tags`, never as `query`** ([#207](https://github.com/robert-dean/deadair/discussions/207)).
A provider's search matches titles, so `synthwave` in `query` found songs CALLED Synthwave. `tags` is
offered only when a similarity plugin implements `tracksForTags` (`SimilarityService.canNameTagged`; the
MusicBrainz plugin answers it from ListenBrainz's tag radio with no token), and `setPrompt` mentions it
only then (`tagSearch`). Tags alone search the library for each style in turn, taken alternately; with a
query, the query is the library's search and the tags speak for the providers. The tag source answers in
names, and **"every result is safe to name" survives by checking**: an owned record is the library's own,
and an unowned one is offered only once `ProviderTrackLookup.find`, the lookup `PickResolver` makes for a
record the catalog has never seen, finds a copy. At most `TAG_CONFIRMED` (eight) per search, side by
side; the rest are left out rather than offered unchecked. Dislikes, version rules and the period narrow
this half as they narrow the others. `SimilarityService` holds a tag answer for half an hour, empty ones
included, and always asks for fifty, because a genre hour asks the same question on every refill and the
source is a free service sampling a popularity window.

And **`OWNED_SHARE` reserves room for the provider half**, or a brief the library HALF matches fills the
answer with owned records and the failure moves from the model's choice into the ordering. A second tool,
`StationTasteTool` (`station_taste`), answers what the operator has liked and disliked; it reports and never
enforces, and `ModelSetGenerator` also puts a short version straight in its prompt so a model that cannot
drive tools still gets the steer.

**What the operator plays elsewhere is the third and weakest steer.** `ListeningProfileService` reads
`getTopArtists` from every plugin declaring `profile`, over the `short` and `medium` windows, and keeps the
fold in memory for six hours, half an hour after a failure, because every other steer here is the station's
own database and this one spends a quota Spotify has already run out on. `ModelSetGenerator` shows it below
what was rated and above what was disliked, worded as "where they suit the brief", because playing something
is not an opinion of it and a brief has to win. Disliked artists are taken out first
(`TasteRepository.withoutDisliked`), or the model wastes the picks `PickResolver` refuses. `station_taste`
carries it as `listening` and tells a writer never to say it on air: it is the operator's private listening,
and every writer shares that tool. `llm.setListeningProfile` turns it off. A shortlist refill has no taste block, and on a station whose briefs name their acts that is every refill, so `shortlistPrompt` gets the same read as a mark on the lines of artists it holds (`operator plays them`), described as a tie-breaker. A mark rather than names, because the list is all that model chooses from and a name not on it could only send it searching. Top and saved TRACKS do not come
this way: Spotify lists them as playlists (`top:short_term`, `saved`), so they reach the catalog on the walk.

**What the operator played in the last few days rides with it, and the station's own airings are taken out first.**
`ListeningProfileService.recent()` asks every `profile` plugin with the optional `getRecentPlays` once an hour, on a
clock of its own so the rankings are not asked more often, and folds the lead artists of the last three days, most
played first. Before folding, `withoutAirings` drops any play whose song (`songKey`, so it holds across providers)
aired on any station from 30 minutes before the play to 5 minutes after it, because a source can report what the
station aired under the operator's account as their listening: a scrobbling service because the station scrobbles
there, a provider because its fetches count. Done in the host because only the host knows what aired. If the airings
cannot be read it says nothing rather than something unfiltered. Each read logs how many plays it removed and which,
which is the evidence for the window. `ModelSetGenerator` shows these artists above the ranking and below what was
rated, each artist once in the strongest list that holds them; a shortlist marks their lines `operator played them
lately`, which replaces the weaker mark; `station_taste` carries them as `listening.recent`. A connection granted
before `user-read-recently-played` was asked for answers `forbidden`, which costs this read and not the rankings,
and the plugin's connection test asks for a reconnect.

**A show that has acts is programmed from a numbered list, and the model answers with numbers.**
Measured on the live station, 2026-10-25, The Church, refill trace `51fea6af`: five `search_music` calls of
about four seconds each, then the final answer generated for two minutes with no tools and ran out of the
180-second budget having named nothing: 29,564 tokens, about 5,600 characters of reasoning, on `gemma4:26b`.
The rescue filled the batch from the searches and `PickResolver` kept one of twenty, because they were
repeats and acts inside the cooldown. Searching was not the cost; WRITING the answer was, and most of what
would have been written could never air. So `Shortlist` gathers the library's records by the acts
`BriefActs` reaches and what the store holds for them and their neighbours, screens them through
`PickResolver.screen` (the resolver's own reads and windows, with the per-batch caps left to the batch and
`RepeatWatch` untold, since nothing has aired), and lists up to 60, one per artist per turn, each artist's
never-aired records first. At most half of an artist's turns go to records the library does not hold while it
holds others that may air (`NOT_HELD_SHARE`), and those are drawn into order rather than ranked, since a
record no provider carries is dropped only after the model has chosen it and never airs to lose its place. `shortlistPrompt` is a few rules and the list, a quarter of `setPrompt`'s system
turn, and `readChoices` reads numbers off it, with a `{"title","artist"}` object beside them for a record the
model searched for: the search stays, two rounds and nothing else (`SHORTLIST_TOOL_STEPS`), for what a list
built from acts cannot hold, such as a song the brief names by title. A model that names nothing has the
batch drawn from the list (`drawFromShortlist`: freshest and the show's own acts first, at most the
per-artist cap) before the search rescue. **A list shorter than the batch is never offered**, nor one for a
show with no acts, and `llm.setShortlist` (on) turns it off: each of those is the search-driven refill
exactly as it was.

**The model can be asked why it picked each record, and only the model ever is**
([#26](https://github.com/robert-dean/deadair/discussions/26)). `llm.setReasons` (off) changes the answer
format of both prompts: `{"n": 12, "why": "..."}` off the list, `{"title","artist","why"}` from a search.
`readChoices` takes bare numbers and these mixed, so a model that forgets the reason halfway loses no
record, and it drops an object the answer never closed before reading any number, or a reason cut off at
"the 80s" would leave `80` to be read as a choice. `pickReason` makes the text one line of at most 160
characters. A reason the model volunteers with the setting off is dropped, so the log is not reasons on
some refills and not others. It lands on `TrackPick.pickedBecause`, which the catalog draw, the rescue
and the other generators never set: the draw's honest answer is the weights that moved, a different kind
of sentence, and an invented one would be the first line nobody could trust. **It is reported and never
read to decide anything.** Off by default because it is output tokens on the slowest call the station
makes; the refill's log line counts the reasons beside `tokens` and `durationMs`, so the cost is read off
the log with it on and off. From the pick it rides `PickResolver` onto `RundownItem.pickedBecause` (the one field taken from
the pick, beside `chart` and `deepCut`), survives a restart inside the lineup's `track` jsonb, and is written
to `as_run.picked_because` when the record airs (migration 0123). Not `play_history`, which the repeat
window reads on every pick. Every outbound path names its fields, so the model's words never reach an event
destination, a chat platform, `/nowplaying` or the playout status.

**A listener's request search reaches the providers on the same terms, through `RequestProviderSearch`
rather than this tool.** It reuses `ProviderSearch` and the same two narrowing reads (`ownership` and
`dislikedArtistKeys`, guests passed as well as the lead), and differs in four ways that come from a person
browsing rather than a model asking. It has no `THIN`: it is asked on every search and fills whatever room
the library left on the page, because a listener searching an artist the library holds three records by
wants the rest of them, where a model wants one record and has it. It is never reached while `rotation.discover`
is off, because the row it offers becomes a library record the moment somebody asks for it. It leaves out
anything the catalog holds rather than marking it owned, because a held record the library half did not
return was kept out of it for a reason (a dislike, no playable copy) that holds here too. And each term's
answer is cached for a minute in a static map, because every provider asked costs its rate limit, its
timeout and a step toward the invoker's quarantine; the apps' search boxes debounce for the same reason, so
a term is sent once the typing settles rather than per letter. Neither binds a caller that is not one of the
apps (a script, an MCP client), so the server debounces too: a term already being asked about is joined
rather than asked twice, and a term reaching the providers fresh spends one of the account's twenty a minute
and one of the station's hundred and twenty (`RequestSearchLimiter`, in Redis). Out of either, the search
answers with the library alone and caches nothing, rather than a 429: a person typing too fast still gets
an answer, and a script gets nothing out of the providers. The row carries
the provider's own id (`FoundTrack.externalId`, which the model's tool never shows it), and asking for it
goes through `ProviderCopyResolver`, the ladder the playlist fill uses.

**The library half matches by whole words and ranks by equality, and the two are different jobs.** `searchPlayable` finds a record whose title, artist, promoted genre or any tag holds the search as WHOLE WORDS (`regexWholeWords`, a letter or digit on one side and anything else or the end of the text on the other), which is what lets `metal` reach `heavy metal` and `rock` reach `pop/rock`. It was containment until 2026-10-11, when a heavy-metal refill searched `Dio` and `ilike '%Dio%'` filled the page with "Radio Edit", "Audio Remix", "Diopter" and "Dior", which a timed-out model then had rescued onto the air (see the rescue above). The price is a search for part of a word, "Metalli" or `heavy met`, which finds nothing now; the model searches names and styles whole, and the console's own catalog filters and the request search, which a person types fragments into, still use containment. Until 2026-09-30 that was also the whole ordering, a per-broadcast hash over every match, and under `ModelSetGenerator` the search is the draw: briefed `billboard top 100 across the decades`, the model searched `pop` and `soul`, and was handed Anthrax's "Caught In A Mosh" (tagged `pop/rock`, the umbrella one source hangs on every rock record) and Testament's "Souls of Black" (a title) among the ten owned rows of each. It named both. 588 records were tagged exactly `pop` and 122 exactly `soul`, so a page of the real thing existed and was drawn against 369 and 39 that were not. Rows where the search IS the title, the artist, the genre or a tag now come first (`isExactly`), and the hash orders within each half. A rank and never a filter: narrowing the match to whole tags would lose `metal` every record tagged only `heavy metal`, and a title searched by one of its words still has to answer. What it does not fix is a style with fewer exact records than the page, where the tail is still whatever holds the word, each row carrying the `genre` that says so. Whole words cured the "Souls of Black" half of that measurement and not the `pop/rock` half, which is why the rank stays.

**The search answers with the LEAD artist, never a credit line, and that is a correctness rule rather than a formatting one.** The model is told to copy a title and artist back exactly, because `ProviderTrackLookup` is strict — and the two steps that then judge the pick both match on the lead artist alone: `PickResolver.identify` keys it off the MATCHED ROW's title and lead (`songKey(found.title, [found.artist])`, so the keys are the ones `play_history` will be written with rather than the words that went looking) and the lookup compares `normalizeKey(track.artists[0])`. The provider fan-out answered `artists.join(', ')` for as long as it existed, so every collaboration it returned was named correctly by the model and then dropped as "not in the catalog" — a live run resolved every solo credit and lost every duet. The other credits ride in `featuring`, which is shown and never copied. Anything new that hands a model a record to name owes the same shape. The related bound is that it must offer enough rows to fill an OVERSAMPLED batch (`MAX_RESULTS` is 25): a model shown ten records and asked for two dozen pads the answer with repeats, `SetGeneratorChain` discards them, and `CatalogSetGenerator` — which cannot act on a brief — quietly fills half the hour.

**An item's `artists` is a display credit and its `artist` is the identity, and nothing may take one for the
other.** `RundownTrack.artists` is a list because a provider gives one, but half the producers only ever have
the credit as a single string: an item built from a playlist holds `['USHER','Lil Jon','Ludacris']` and one
`PickResolver` resolved holds `['USHER, Lil Jon, Ludacris']`. So `artists[0]` is the lead only by luck, which
is why `artist` exists beside it and why every key comes off that — `play_history`, `songKeysOf` (the
generator's avoid list) and the scrobbler. It was `artists[0]` in all three for as long as they existed, so
the writer stored `drake wizkid kyla` as one artist while every reader asked about `drake`: no repeat window
or artist cooldown could match a collaboration, and Last.fm was sent a credit line as an artist name.

**Nothing showed** — the only symptom of a rotation rule that never matches is a station that repeats itself,
which is the failure `rotation.keys.ts` opens by warning about. `PickResolver` fills `artist` from the catalog
row it MATCHED (or the provider row it just ingested), never from the pick that went looking, so the keys a
record is judged by are the ones it will air under.

## The enrichment walk, and a source that refuses its key

**A refused credential stops the walk asking that source; it is never filed against a record.** The walk
(`EnrichmentJob`, then `EnrichmentService.enrichPending`, `enrichPendingArtists` and `enrichPendingAlbums`)
records three outcomes per provider per row: a payload, a miss under `ENRICHMENT_MISS_TTL_MS`, or a failure
(`record*EnrichmentFailure`: the payload kept, `attempts` bumped, a doubling backoff from an hour to a week).
A failure is evidence about the row or a bad minute upstream. A Last.fm key Last.fm has stopped answering
(error 10 for a key it does not know, 26 for a suspended one, 33 for a key whose owner is not on Last.fm Pro, all `config` in the plugin) is neither, and before this it was filed
anyway: one failure row and one warning per artist, album and track the walk reached, every pass, for as
long as the key stayed refused. Now `refusedCredentials` (`auth` or `config`) is logged once and written
nowhere, and `EnrichmentService.stopped` checks the plugin's breaker before every ask, so the rest of the
pass never reaches it. The same check covers a source the breaker quarantined mid-pass for an outage: the
failures that tripped it are filed, the records after it are left outstanding rather than given a failure
for a call that was never made.

**The breaker is the state, not a second record kept here.** A non-retryable failure quarantines the plugin
on the spot, the capability view drops a plugin that is not `active`, and so the next pass does not list
the source at all. What brings it back is what brings any quarantined plugin back: a settings save
(reinit resets the breaker, and `enrichment.refresh.ts` then expires the provider's rows so they are
asked again; the two run in order through `AfterCommit`, so a save whose reinit fails expires nothing), a completed
sign-in for a plugin that has one, a Test connection that passes, or the breaker's own check, which for a refusal is once a day
(`PLUGIN_REFUSED_RECHECK_MS`) because a refusal can be lifted somewhere the station cannot see: a key
refused for a lapsed Last.fm Pro subscription, for example, works again once it is renewed and nothing on the station changes to say so. The breaker lives in memory, so a restart
costs one refused request before it trips again, which is cheaper than persisting it. The operator sees
it where every quarantine shows: the plugin is Failed with the refusal as its error, and the check-up
says when it will be asked again.

**What a refused source collected before stays in use.** Nothing here touches a stored payload, and the
genre readers in `candidates.repository.ts` read enrichment rows whatever their expiry, so a station
whose Last.fm key lapses keeps every tag it already had.
