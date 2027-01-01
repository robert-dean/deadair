# Internals: the station as one file

How everything an operator wrote leaves a station as one file and comes back in: the `backup` module,
the document, the order it lands in, and why its preview is the import itself. The design, and the
argument for building this rather than documenting `pg_dump`, is
[backup-and-restore](https://github.com/robert-dean/deadair/discussions/6). This file is what was
built from it and where the build departed from it.

Every paragraph here records a decision and the reason the obvious alternative lost. The
always-loaded index is [`CLAUDE.md`](../../CLAUDE.md).

## What it is for, and what it is not

For disaster recovery of ONE install, `pg_dump deadair` plus a copy of the media tree is strictly
better than anything here and already works. A backup is for the two things a dump cannot do: moving
what an operator wrote onto a different install, whose catalog ids are all different, and sharing a
piece of it. So the file carries only what was authored. Records, their measurements and their audio
are regenerable and never in it. History (plays, scripts, a character's notebook) is out, so a
character that moves arrives with its sheet and its stories and no memory. Sign-ins, permissions,
sessions and the running order are never in it; onboarding is the restore path for identity.

## A backup is the parts' own files, side by side

`StationBackup` (`format: deadair.backup`, `version: 1`) holds, per part, the file that part already
exports on its own: `PersonaFile`, a `PlaylistFile` per playlist, `BreakKindFile`, `TopicPack`,
`ClockPack`, `SchedulePack` and `OccasionPack`. The artist lists are an
`ArtistListPack`, which like the settings' and the plugins' files has no export of its own and travels only
in a backup. The parts that had no file of their own before the backup
now have one, each owned by its own area: the settings as a `SettingsFile`, each plugin's settings as
a `PluginsFile`, the operator's opinions of records as a `RatingsFile`, the lexicon as a `LexiconFile`
and the soundboards' racks as a `SoundboardFile`. The module owns no table and no rule. Export calls
each part's own export; import calls each part's own import, one after another, inside the request's
one transaction, so it is all or nothing.

What that buys is that every part's rules hold here because they are the same code. A key match is not
consent, so a character or a break kind this station already holds is skipped, never rewritten (the
backup names nothing to `replace`). What an import adds that has an off switch lands switched off, as
it does through each part's own Import. Settings are the exception, having no switch to land behind: a
setting the import writes is in force as soon as the import commits, the ones that change what airs
(the air mode, the break and rotation rules, the sustaining programme) included, exactly as a save on
the settings page would be. Parts imported after the settings in the same request still read the
station's old settings, because a setting written in a request is not readable until it commits; the
preview runs the same way, so it does not promise otherwise. An unresolvable subject refuses its band. None of that is
restated in `modules/backup`, and a part whose rule changes changes the backup with it. A part's file
copied out of a backup imports through that part's own console as well.

`include` (on the export and on both import verbs) names the parts to take; absent is every part.

## Settings travel, and a credential never does

`SettingsFile` (`format: deadair.settings`) is the settings part, owned by the settings module
(`settings.file.service.ts`) like every other part's file. It carries what an operator SET: a setting
at its default is absent, so a file taken on one build does not pin another build's newer default. A
list whose rows hold credentials would travel as its stored rows, which already have every credential
taken out. The only one the station declares is the identity providers, which do not travel at all.

**Who can get in is never read from a file.** A setting marked `neverFromFile` in
`settings.registry.ts` is left out of the export and refused by the import, whatever the file holds.
Sharing a piece of a backup is a normal use, so a file can be somebody else's work, and these are the
settings that hand the station over: a provider that vouches for the operator's address is linked to
the operator's account on its first sign-in, the allowlist lets new people in, and whoever runs the
mail server receives the operator's emailed sign-in link, which is a whole sign-in on its own. The
marker covers every setting in the `signin` group (a test fails on a new one without it) and the mail
server's own fields. The invitation's wording is not one of them and travels.

The public URL (`stream.publicUrl`) is marked too, though it sits in the `stream` group, because
`PasskeyRelyingParty` accepts a passkey at that address. A second test records every setting that
class reads and fails on one without the marker; the station's name is its one exemption, being only
the words the passkey prompt shows. The address for speakers (`stream.speakerUrl`) travels: nothing
but the URL a speaker is handed for a mount is built from it, and that URL carries no credential.

**Nor is where the station sends its telemetry.** The OTLP collector (`metrics.otlpEndpoint`) is
marked because a file naming one would have the station post its metrics and traces to a server
somebody else chose, from the moment the import commits. Its headers are marked with it, or the
import would ask for the headers of a collector it refused to write. The switches for metrics and
traces travel: on their own they send nothing anywhere the operator has not typed.

The import names each one it left alone in the section's `dropped`, with why and saying to enter it
by hand, so the preview says it too. The marker's value is which reason, since what is true of a
sign-in setting is not true of the collector. It says "already here" instead where the station holds
the same value, and never asks for the credential of a row or server it did not write. The export
drops them as well because no station would read them back, while the file would still show whoever
it is shared with the allowlist's addresses and where the station signs in. The cost is that a new
file cannot remind an operator moving house that they had a provider, so the console's export card
says they are not in it. A file taken before this still carries them and imports everything else.

The design's redacted default holds: the file names which credentials were set (`secrets`, keys
only) and the import answers with those this station does not hold, as the section report's
`credentials`, for the console to show as a list to enter again. A credential written into `values`
by hand is dropped, never stored. A name in `secrets` that this station (or, for a plugin, its manifest) does
not declare as a credential is not reported at all (`declaresSecret`): the name is the file's own text and
becomes a line of the report, so one written to look like a line would read as the station's word. Neither the ciphertext option (restorable only under the same
`KMS_LOCAL_ROOT_KEY`) nor plaintext is built.

The import writes through `SettingsService.write` and nothing else, because that is where the reload
waits for the commit and the stream's files are rendered. One thing differs from the settings page:
where a save would KEEP a credential while moving the address it is sent to (`sentTo`), the page
refuses the save, and the backup clears that credential instead and names it among those to enter
again. Refusing would cost an operator the whole file over one address. No credential the station
declares today reaches this, the mail password and the collector's headers both being marked
`neverFromFile`; it is there for the next one that travels. A setting this station does not declare,
or whose value it would refuse, is dropped with the reason rather than refusing the file.

**The report says the value and not only the label.** A setting has no switch to land behind, so agreeing
to the import is agreeing to every value in it, and "changing: Address for speakers" does not say to what. So each
line in `adding` says the value the setting becomes, and each in `changing` the one it replaces too
(`settingInWords` in `setting.words.ts`, the one place that decides how a value reads). The lines stay
strings, so the contract and the four SDKs did not move. A long value is cut and says how long it is, and
is cut around the first difference where that is further in, or a change at the end of a long text would
read as no change. A list is its rows, in the columns it declares and never a secret one. The text between
the quotation marks may be somebody else's, so marks of the same kind, line breaks and the characters that
reorder text are taken out of it.

## A plugin's settings travel, and it stays off

`PluginsFile` (`format: deadair.plugins`) is owned by the plugins module (`plugins.file.service.ts`).
It carries one entry per installed plugin that has a stored row: its plain fields, whether it was
enabled, and the KEYS of the credentials it held (its account connection among them). The plain fields
are read through the manifest as it stands rather than copied from the row, because a row can hold
more: a field an upgrade has since made a secret keeps its old plaintext until the plugin's form is
next saved. A plain field holds whatever the operator typed into it, so an address with a password
inside it travels as it was saved. The import skips a plugin this station has not installed, takes
only the fields its manifest declares, and saves through `PluginsService.importPluginConfig`, the
Plugins page's own path: the same schema check, the same reinit after the commit.

A plugin whose schema refuses the form is dropped, naming the fields it refused and never repeating
its message: the schema checks the form merged with the credentials this station holds, so a
refinement that echoes its input would carry one into a report the operator may download and share. A
denial (the operator may not configure it) or a fault (its credentials would not decrypt) is not a
plugin skipped; it fails the import. A credential whose address the file moves is cleared and asked for
again, as with settings. A list row's credential whose row address moves is not: the save refuses it
(`splitRowSecrets`) and that plugin is dropped whole, its old settings untouched.

**A credential to enter again says where it would be sent** (`sentToInWords` in
`apps/api/src/modules/shared/credential.address.ts`, which the settings use as well). The notice that a credential was
cleared appears only where this station held one, so on a fresh install nothing used to say that the
address a key was about to be typed for had arrived in the file. The line names the address the import
leaves in place, for a field or a cell that declares `sentTo`, and adds that it comes from the file unless
this station already had it or it is the plugin's own default. A field with no `sentTo` goes to a fixed
place and its line is only its name. Two rows given one id in the file share one credential, so both
addresses are named. The address is written as the URL parser reads it, so `https://vendor.example@evil.example`
shows the host that would be called. Its host is never cut, and a sign-in or a query in it is left out,
because either can be a credential and the report may be shared.

Only a credential the file names in `secrets` is asked for, so a file could set an address and leave its
credential off the list. That address is pointed out in a notice instead (`unnamedAddresses`), unless this
station already had it or holds that credential and keeps it. The cost is that an ordinary backup from a
station whose own servers take no key carries the notice too, one for each such server, since nothing in the
file tells the two apart.

It never switches a plugin on. An enabled plugin with its credentials missing would fail its first
call, and switching on is the step an operator takes once the credential is entered, so the report
says which plugins were on where the file came from. The activity note a configuration change leaves
is deferred through `AfterCommit` here, unlike the page's, because `ActivityRecorder` writes on its
own connection and a note written inline would outlive a rolled-back preview.

## Opinions travel by name

`RatingsFile` (`format: deadair.ratings`, owned by the catalog module in `ratings.file.service.ts`) is
the design's hardest entry: three columns on rows that are regenerable. A library synced on another
install gives every record a new id, so a rating exported as `track_id` restores onto nothing and
says nothing. So each opinion names its record by artist, and by album or song title, and the import
finds it with `normalizeKey`, which is what the resolver's own keys (`artists.artist_key`,
`albums.name_key`, `tracks.title_key`) are made of. The file carries the names rather than the keys,
so it reads as a list a person can check, and a later build that changes `normalizeKey` still matches
names it exported before. Using any other matcher would be a second one that can disagree with the one
deciding what airs, which is the failure `rotation.keys.ts` opens by warning about.

`neutral` is never exported, since it is no opinion. A song title matches every copy of that song the
library holds under that artist, because they share the key (`tracks.title_key` is not unique; an
artist's and an album's keys are, so only songs have copies). So a song is exported once when all its
copies are rated alike, and **left out when they are not**, an unrated copy beside a rated one
included. A name reaches every copy, so any entry for such a song would change one of them when the
station took its own file back, and an entry per copy, which the export used to write, leaves them all
with whichever came last. The cost is that an opinion held on only some copies does not travel, and
the file cannot say so. Telling copies apart by album was the alternative and lost twice: the contract
is strict, so a station that has not updated would refuse the whole file over the extra field, and two
copies can share an album or have none. The import needs no matching rule for this, and still takes a
file that names a song once per copy, with the last one winning. A name the library does not hold is
reported by name in `dropped` and never refuses the file: a library that lacks some of another's
records is the ordinary case, and that list is the honest miss count. Where the file and this station
disagree the file wins, since it is the operator saying it. A dislike written here goes through
`RatingAnnouncer` exactly as one made on the library page does, so the running order loses what the
file says not to play (deferred through `AfterCommit`, so a preview announces nothing).
`suspendedUntil` does not travel: it is a scheduling decision with an end date, not an opinion.

## The lexicon travels as proposals

`LexiconFile` (`format: deadair.lexicon`, owned by the render module in `lexicon.file.service.ts`)
carries every entry somebody DECIDED: what an operator wrote, and every gloss an operator accepted or
turned down. An undecided proposal stays home, because the mining pass will propose it again on any
station that reads the same article. A turned-down one travels for the reason the state exists: drop
it and the same article proposes it forever. The record an article was about travels by name (through
`NamedRecordsRepository`, the same reads the opinions use) and is dropped where this library does not
hold it, since `subject_id` is nullable and an entry is as useful without it.

The import never changes an entry held for the same written form (any case), because a match is not
consent. What it adds that would be SAID arrives as `suggested`, which is the lexicon's off switch:
the rule from the occasions import, that a file from somebody else changes nothing on air until an
operator says so, applied to the one part where a switch already existed under another name. So a
restored station has its pronunciations waiting under Pronunciations to be accepted. A turned-down
entry arrives turned down, since that is the decision it carries. Written through
`PronunciationRepository` as the console's own create is: the lexicon is read on every render, so
there is no reload to defer.

## The racks travel, the sounds do not

`SoundboardFile` (`format: deadair.soundboards`, owned by the render module in
`soundboard.file.service.ts`) is the design's split table. A pad ROW is derived from an audio file in
the pad library, and the boot scan rewrites the store from that directory, so a pad belongs with its
file in an archive and never in JSON. Which sounds are on which rack is the opposite: authored, and
not readable back off the directory, which is what migration 0023 split `board` from `pad_sets` to
express. So each rack travels with its sounds named by `(board, name)`, rejected sounds included,
since membership is what was authored. A sound the receiving library does not hold is named in a
notice and the rack arrives without it; a sound whose name the rack already has is left off, as the
console's own add refuses it. A rack held under the same key is left alone, because a key is what a
character is pointed at and a match is not consent. A new rack needs no off switch: nothing airs it
until a character is pointed at it. The racks are written before the characters, so a character's
`soundboard` notice in the preview sees a rack the same file creates.

## The artist lists travel by name

`ArtistListPack` (`format: deadair.artist-lists`, owned by the schedule module in `artist.list.pack.ts`)
carries each list as its name and its artists. Which shows use a list is the schedule's to say, so each
slot in a `SchedulePack` names its lists under `artistListNames`, and the import turns those back into
the ids of the lists of those names here, whatever their capitals. A name this station has no list by is
left off with a notice and the show keeps its others. A list held under the same name is left alone, since
a match is not consent, and the shows that arrive play from the one already here. A new list needs no off
switch, because it airs nothing until a show uses it, and an imported show arrives switched off.

## The order is the references

`BACKUP_SECTIONS` in `backup.file.ts` is the order an import writes in, and the export writes in the
same order so a file reads the way it lands: settings first, since nothing in them names a row, and
the plugins beside them; then opinions and the lexicon, which name only records; then the soundboards'
racks, before the characters pointed at one; subjects before the clock, whose bands name one;
characters, playlists and artist lists before the schedule, whose shows name a host by key and the other
two by name;
the schedule last, because nothing names a show. `backup.file.test.ts` holds those edges, and
that the list has every part the contract names, once each.

**Adding a part** starts in the contract (`backup.types.ck`: a member of `BackupSection`, and the field
of the same name on `StationBackup`) and regenerating it. `BackupService` then does not compile until
its `parts` table has an entry for it, and the entry is typed by that field, so one part's file cannot
be handed to another's importer. The table is there for that check and holds no rule: it replaced two
`switch` statements that exported and imported a part nobody had handled as nothing, silently. The
compiler cannot see a part missing from `BACKUP_SECTIONS`; the test does.

## The preview IS the import, rolled back

The design asks for a dry run "keyed exactly the way the real pass will key it, by the same code". A
preview built from each part's own planner cannot give that once parts depend on each other: every
planner reads the station as it stands, so a show whose host is a character the same file creates
previews as "host missing, cleared" and imports with its host. So `BackupDryRun` runs the import
inside `savepoint backup_preview` and rolls back to it, and the preview answers with whatever the
import reported. It is the same code on the same rows.

Two things go back with the savepoint. The rows, which Postgres takes back. And the follow-ups those
writes registered on `AfterCommit` (a settings reload, a plugin reinit, a catalog refresh), which
nothing else would: `AfterCommit.checkpoint` / `discardSince` exist for this and nothing else. A part
whose import grows a side effect that is neither a row nor an `AfterCommit` task (a `StationBus`
publish, an in-memory cache written inline) would leak out of a preview, so that is the thing to check
when a part's importer changes. Today the importers log, and the playlist import's log line says it
imported a playlist on a preview too.

## Size and speed

Every JSON route stops at 16 MB except the two that take a backup, which stop at 64 MB: a file at the
ratings contract's limits (200,000 opinions at each of three levels) is 40 to 64 MB with names of
ordinary length, and the export has no limit of its own. The limit is nginx's `client_max_body_size`,
which already covered everything under `/api/`, so the edge and the API answer alike.
`BackupJsonParser` (`apps/api/src/server/backup.json.parser.ts`) tells the two routes apart by their
address, because a parser is chosen by content type and ContractKit has no body size to declare. The
route's policy runs before it, so only somebody who may manage the station can have a body that size
read. That is why the limit is not every route's: a body that size is about 400 MB of heap.

Nothing in an import may hold the event loop for long, because the same thread renews the lease that
keeps the station on air (`CONTROL_TTL_S`, six seconds) and a lapse cuts the record playing. So
`RatingsFileService` gives the loop a turn every 5,000 opinions, and the two routes read their JSON without
the bigint reviver the others carry, which was most of the parse and turned a song called `99n` into a
number the contract refuses. Measured over HTTP on a development Mac with 50 to 60 MB of ratings, the
longest stall was 0.2 seconds, where matching them in one go was up to 1.8. The playlists give way too:
the planner through `inTurns` (`modules/shared/in.turns.ts`), and the writes between statements.

A file can still pass it, since names may be a thousand characters and playlists have no length limit.
The way out is the parts, and it works from the file in hand, because the station it came from may be
gone. The console sends only the parts that are ticked (`onlyParts` in `backup.queries.ts`: the envelope
and those parts, for the preview and the import alike), and what it weighs against the limit is what it
would send. Naming them in `include` was not enough by itself: the station ignored the rest, but the
whole file still travelled and still counted. So a file too large whole imports in more than one go. The
console says so when such a backup is taken, and again when the ticked parts are too large together,
naming them. A single part over the limit on its own cannot be split this way and cannot be imported,
and the console names that part. A 413 from a proxy in front of the station, whose limit may be lower,
gets the same words, except that among several parts it cannot say which is too large alone.

**Pieces have an order, and the console says it rather than enforcing it.** A show whose host, playlist or artist list
is not here yet arrives without them, and importing the timetable again does not repair it: a show is
known by its name and its hours, so the second import skips it as already here. So whenever some of a
file's parts are left out, the console says to work down the list, with characters, playlists and artist lists before
the timetable or together with it. It does not refuse another order, because leaving a part out for good
is an ordinary choice and the preview already names every host and playlist a show would lose.

`backup.json.parser.test.ts` holds the API's limit to the three nginx configs and to the console's own copy
(`MAX_BACKUP_BYTES`). The figure in the words of the console's catalog is the one copy nothing checks, so it
moves by hand.

The ratings and the lexicon are written many rows to a statement, chunked because Postgres binds at
most 65,535 parameters in one. A row at a time, 220,000 opinions took 52 seconds and now take 7, and
2,000 lexicon entries took 12.5 seconds and now take 0.2; the lexicon was quadratic, since adding one
entry read the whole lexicon back. What the file does is decided before anything is written, so a
record or a written form named twice in one file has to come out as it would written in turn. For a
record that is the last opinion, whatever the earlier ones said: where it is what the station already
held, nothing is written and no dislike is announced. The report lists each entry under what the whole
file did to its record, so every entry is in exactly one list and entries for one record share it. For a
form, the first entry is the one taken, by Postgres's `lower` as well as JavaScript's because the
unique index is Postgres's.

The playlists are looked up many records to a statement as well (`CatalogResolverRepository.findTracks`)
and written 500 rows to one. Measured on a busy development Mac against a local Postgres, over a library
of 60,000 tracks and with a tenth of the records not held: ten playlists of 500 records took 10 to 17
seconds a record at a time and take 0.6, run turn about so both met the same load. A hundred of them,
50,000 records, take 3 to 7 seconds and held the event loop for 0.05 at the longest; one playlist of
20,000 takes 1.6 and held it as briefly. The preview costs the same again. Those are the import alone,
driven by `scripts/playlist.import.smoke.ts`, which also checks that both lookups choose the same track
for every record. Before any of it runs, a 45 MB body of 350,000 playlist records is about 0.2 seconds of
`JSON.parse` and then 0.3 to 0.4 of validation, neither of which gives way. Those two were timed on their
own and not over HTTP, and they are the longest stalls a file of long playlists is known to cause.

## One at a time

A preview is the whole import, so two at once are two bodies in the heap and two transactions holding
row locks, in the process that renews the lease. `BackupGate` (`backup.gate.ts`) lets one import or
preview run on the station and refuses the next with a 409 whose `details.kind` is `backup_busy`. It is
refused rather than queued because a queue would hold every waiting body, which is the cost being
avoided. The export is not counted.

It is claimed in one place and released in another. `BackupJsonParser` claims, because it is the first
thing to run after the route's policy and the last before the body is read: a middleware ahead of the
policy would let somebody who may not import take the turn, and `BackupService` would find out only
once both bodies were in memory. `backup.gate.middleware.ts` releases, outside the request's
transaction, so the turn lasts until the commit or the rollback and the `AfterCommit` work behind it.
The holder is the request itself, so releasing for every request is safe: one that was refused holds
nothing. nginx reads a body in full before passing it on, so behind it a refusal saves the station's
memory and not the upload.

The state is in memory and not a Postgres advisory lock. What it protects is this process's heap and
event loop, and the station is a single process by construction (`track.audio.service.ts` argues it for
its own map). A transaction-level lock would also let go at the commit, before the reloads that follow.
If two API processes ever did share a database, each would take one import, and what kept those apart
would be Postgres's row locks, as before.

**A client that hangs up does not end the import.** Nothing in it watches the socket, so it runs on
holding its memory and locks, and the turn stays taken until it ends; a preview then rolls back and an
import commits. While the body is still arriving there is nothing to finish, so the parser gives up as
soon as the connection closes. It watches for that itself (`unlessHungUp`), because reading a
compressed body listens to the decompressor, which never hears the socket close, and that read would
have kept the turn until a restart.

## Playlists are skipped by name

A playlist import is a clone and never a merge, by migration 0005's own rule, so importing the same
backup twice would clone every playlist twice. And a show finds its playlist by a name exactly one
playlist here has, so the second copy would also unhook every show that named it. So the backup skips
a playlist whose name (trimmed, any case) the station already held when the import began. Two playlists
of one name in the file both land, as they were.

It also takes each one whole. An import by hand stops at `MAX_IMPORT_ENTRIES` (1,000) records and says
so, which bounds what one paste, link or upload makes an operator wait on; a backup is putting back what
the station had, and a cut there would lose the end of a long playlist on the one path that exists to
keep it. So `BackupService` passes `whole` to `PlaylistImportService.import`. It is an argument and not a
field of the request, so no request body can ask for it, and it is not guessed from the source being a
playlist file, since that same file imported from the playlists page is an import by hand.

Those two are all the backup adds to a part's own import.

## Merge only

An import adds what is new and leaves what is here alone. Replacing a station from a file (deleting
the parts in scope and writing the file, which the design calls the recovery verb and puts behind an
off-air guard) is not built.

## The console

Settings, Backup (`apps/web/src/components/settings/backup.card.tsx`) takes a file with a checkbox per
part, and takes one in by asking for the preview as soon as the file is chosen and again whenever a part
is ticked or unticked, then a separate Import that sends exactly what was previewed: the ticked parts and
nothing else. A tick drops the
answer on screen and cancels the preview in flight at once, and the station is asked once the ticking
pauses, so Import is only ever offered for the parts it was previewed with. A preview the station had
already started runs on after being cancelled ("One at a time", above), and a refusal does not say whose
backup is running. So once the console has cancelled one, it takes a busy refusal for its own doing until
a preview next succeeds, asking again for up to two minutes. One met without that is shown straight away. After an import
that left parts out the checkboxes open again, so the rest can follow from the same file; a browser
reports nothing when the file already chosen is chosen again. The credentials
every part asks for again are gathered above the per-part answers, where they will be seen, each with the
address it would be sent to. A list in
an answer shows its first 200 names and counts the rest, because a big station's ratings are more rows
than a browser will draw. Its
`BACKUP_SECTIONS` is a copy of this module's order, used only to draw the checkboxes in the order the
report comes back in; a part added here is added there too, with its name in the catalog
(`backup.section`). `backup.file.test.ts` in the API reads the console's list as text and fails when the
two differ, since neither app can import from the other.
