options {
    keys: {
        area: personas
    }
}

# Who the station is when it opens its mouth: the character a model writes in, the phrasings underneath it, the voice that says them, and what it plays
contract Persona: {
    id: readonly string(min=1, max=100)
    key: string(min=1, max=100) # A stable slug, unique per station. What a log line names and what a seeded persona is recognised by
    kind?: enum(
        host,
        caller,
        newsreader,
        guest
    ) # The one of `kinds` that ranks highest, host first, kept for clients built before a character could be several things. Sent without `kinds`, it is a character of this one kind; sent with it, `kinds` wins. Absent means `host`
    kinds?: array(enum(host, caller, newsreader, guest), min=1, max=4) # What this character may be cast as, in any combination. A `host` presents, which is the station's own voice or a show's; a `caller` phones in to a production and a `guest` drops by the studio on a `visit`, both cast per programme and never onto a show the character is presenting that night; the `newsreader` reads every news bulletin, in its own character and voice, whoever is hosting, and the station has at most one. Absent means `kind` alone, or `host`
    label: string(min=1, max=200)
    style: string(min=1, max=2000) # Completes "You are …". Who they ARE; the sheet below carries how they talk
    djName?: string(max=200) # The name this character goes by on air, overriding the station's own while it is active
    voice?: string(max=200) # The station voice that speaks this persona, as the id a speech plugin maps. Empty means that plugin's default
    soundboard?: string(max=200) # The soundboard this character has to hand, as the name of a board in the pad library. Empty for a presenter who works without one. What reaches a model is the names of the pads on that board, never this word
    diction?: array(string(min=1, max=500)) # The dialect: grammar and substitutions that apply to every sentence rather than to a subject
    dictionMarkers?: array(string(min=1, max=100)) # Words whose presence proves the dialect survived. What a model's answer is checked against
    quirks?: array(PersonaQuirk) # What they always and never do on air. One with a cadence is something they do only now and then, and the station decides which breaks
    preoccupations?: array(string(min=1, max=500)) # The standing subjects they keep coming back to. Exactly ONE reaches any one break, chosen by rotation, which is what makes a character sound like it has things on its mind rather than one thing
    catchphrases?: array(string(min=1, max=200)) # Signature phrases, asked for sparingly
    avoid?: array(string(min=1, max=200)) # Wording that breaks the character
    exclusiveSubjects?: array(string(min=1, max=500)) # Subjects this character takes one at a time. Each entry is ONE subject, written as the comma-separated words that mean it ("bigfoot, sasquatch, yeti"), and a break that brings up words from two of them is refused and written again. A word inside a record's title does not count
    background?: string(max=2000) # A couple of grounded facts they may self-reference
    brevity?: enum(
        short,
        one-line
    ) # How much this character says. Absent for the station's ordinary length; the rung above it is `latitude`, which is a different kind of thing rather than a longer one
    latitude?: enum(
        loose,
        unleashed
    ) # How much room this character is given, above the station's ordinary discipline: a bigger word ceiling, a licence to follow the thought instead of making one point, and at `unleashed` no restraint on how it says it. Offered only by the ordinary talk break, always outranked by the station's content policy, and it switches off no refusal
    chattiness?: enum(
        reserved,
        sparing,
        ordinary,
        chatty,
        relentless
    ) # How often this character talks, as a scale on the station's own interval between breaks. Absent is `ordinary`, which is that interval unchanged. The quietest rung is half as often and never silence: turning the station's breaks off is a station setting, and two switches for one thing can disagree
    storytelling?: enum(
        never,
        occasionally,
        often
    ) # How readily this character works one of its own stories into an ordinary talk break. Absent is `occasionally`, which offers one only where the station knows nothing about the records either side. The stories themselves are their own list, and a `story` band on the clock outranks this whatever it says
    growth?: enum(
        proposes,
        self-directed
    ) # Whether the nightly passes may write this character new material outright, or only ever propose it for you to accept. Absent is `proposes`, which is what every character does until somebody says otherwise. It reaches no prompt: the character is never told which it is
    trivia?: enum(
        keen,
        never,
        always,
        sometimes
    ) # How much this character leans on what the station knows about a record. Absent is the station's ordinary break, where the notes are optional and two at most. At `never` the break is shown none of them and nothing is rested. At `always` the station chooses one fact for every link, where it has one, and asks for it to be said beside the presenter's own patter. At `sometimes` a share of links are treated as `always` and the rest as `never`, drawn per link. At `keen` each record brings up to four, one each about the recording, its album and its artist before a second about any, and the break is built out of them with the room to tell one. Offered only by the ordinary talk break, and the grounding rules do not move: it may still say only what a note says
    samples?: array(string(min=1, max=500)) # Lines in their own voice, used as examples and as a console preview
    sheetLanguage?: string(min=2, max=35) # The language this character's sheet is written in, as a BCP 47 tag such as `en` or `de`. Every built-in character is `en`. Absent on a save keeps what the character had, and a new character takes the station's language
    templates?: string(max=20000) # This character's own break phrasings, one per line. Empty means the station's own five
    hosts?: array(string(min=1, max=100)) # The hosts this character rings in to or drops by on, when it is a `caller` or a `guest`, as persona ids. A tied character is cast only into a phone-in or a visit one of them presents; absent or empty turns up on whoever is presenting. Sent on a character that is neither, it is refused, and every id must be one of this station's hosts. Deleting a host, or making it something that cannot present, unties the characters tied to it rather than silencing them. Saving a caller or a guest without it clears its ties
    defaultHost: readonly boolean # The station's own host: who presents when the broadcast on air names nobody. At most one per station. Was `active` until it was renamed, because a reader who had not read `PersonaRepository.presenting` reasonably took that to mean "on air", which it is not during a show that named its own host
    presenting: readonly boolean # Whether this character is the one writing breaks right now. Derived per request from the running order, falling back to `defaultHost`, through the one place that precedence lives (`PersonaRepository.presenting`). Never stored, so it cannot drift from what the director is actually doing
    coHosting?: readonly boolean # Whether this character presents BESIDE the one writing breaks on the broadcast on air: one of the co-hosts the schedule put on for tonight, read from the same running order as `presenting`. Present and true only for them, absent for everybody else, so a client built before it reads no change. Never true alongside `presenting`
}

# One thing a character does on air, and how often it does it
contract PersonaQuirk: {
    text: string(min=1, max=500)
    cadence?: enum(
        always,
        often,
        occasionally,
        rarely
    ) # How often it applies. Absent is `always`: a rule, sent on every break. The others are something the character does now and then, and the station picks which ordinary talk breaks, at most one such quirk to a break, so the text should not say "now and then" itself
}

contract PersonaList: {
    personas: array(Persona)
}

# A description of a character, in the operator's own words
contract PersonaRequest: {
    description: string(min=1, max=2000)
}

# A persona as a form's contents rather than a row: no id and not on air, because nothing has been
# saved. The console opens this in the editor and the operator saves it through POST /personas, which
# is what keeps generating a way of filling in the form rather than a second writer of the table
contract PersonaDraftView: {
    key: string(min=1, max=100)
    label: string(min=1, max=200)
    style: string(min=1, max=2000)
    djName?: string(max=200)
    voice?: string(max=200)
    soundboard?: string(max=200)
    diction?: array(string(min=1, max=500))
    dictionMarkers?: array(string(min=1, max=100))
    quirks?: array(PersonaQuirk)
    preoccupations?: array(string(min=1, max=500))
    catchphrases?: array(string(min=1, max=200))
    avoid?: array(string(min=1, max=200))
    exclusiveSubjects?: array(string(min=1, max=500))
    background?: string(max=2000)
    brevity?: enum(short, one-line)
    latitude?: enum(loose, unleashed)
    chattiness?: enum(reserved, sparing, ordinary, chatty, relentless)
    storytelling?: enum(never, occasionally, often)
    trivia?: enum(keen, never, always, sometimes)
    samples?: array(string(min=1, max=500))
    sheetLanguage?: string(min=2, max=35)
    templates?: string(max=20000)
}

# What a model wrote, and what had to be dropped to make it usable
contract GeneratedPersona: {
    persona: PersonaDraftView
    stories: array(PersonaStoryWrite) # A couple of things that have happened to this character. Beside the form rather than in it, because they are their own table: the console saves the persona and then writes these through the stories route, so they go through the same validation an operator's own typing does
    droppedMarkers: array(string(min=1, max=100)) # Words the model called markers that its own sample lines never used. Dropped, because the samples are the evidence and the marker list is the claim — a marker nothing says declines every break and looks exactly like a model that is switched off
    droppedTemplates: array(string(min=1, max=500)) # Phrasings naming a value the vocabulary does not have. Dropped by the LINE, since five good phrasings and one broken one is five phrasings
}

# One thing this character has accumulated that its sheet does not hold. Two kinds and they are two
# different claims: `said` records something it actually put on air and carries the script as its
# evidence, so it is a record and goes straight into use; `trait` infers who the character is
# becoming, which nothing can verify, so a model's arrives `suggested` and the operator is the check
contract PersonaNote: {
    id: readonly string(min=1, max=100)
    kind: enum(
        said,
        trait
    ) # `said` is what this character did, rendered beside the show's memory. `trait` is who it has become, rendered beside the sheet
    note: string(min=1, max=500) # One sentence, because it shares a system turn with the grounding rules
    state: readonly enum(
        active,
        suggested,
        rejected
    ) # `active` is carried into breaks. `rejected` outlives the pass that proposed it, or the same scripts propose it again forever
    origin: readonly enum(operator, model) # Who says so. `model` is the distil pass reading this character's own history back
    sourceScriptId?: readonly string(max=100) # The attempt this was drawn from, while that row still exists. The nightly sweep takes it and the quote below stays
    sourceQuote?: readonly string(max=2000) # The words that support it, as the station said them. What an operator actually accepts or rejects on, and required of anything a model wrote
    lastUsedAt?: readonly string(max=40) # When it was last carried into a break. Absent means never, which is what puts it at the front of the rotation
    restedAt?: readonly string(max=40) # When the station stopped carrying it because the breaks it was in were disliked. Still in the notebook; setting its state or editing it puts it back in use
    createdAt: readonly string(min=1, max=40)
}

contract PersonaNoteList: { # One character's whole notebook, oldest first, in every state
    personaId: string(min=1, max=100)
    notes: array(PersonaNote)
}

contract PersonaNoteWrite: { # A note an operator is writing by hand. Always active and always theirs; a proposal is something only the distil pass creates
    kind: enum(said, trait)
    note: string(min=1, max=500)
}

contract PersonaNoteState: { # Accepting a proposal, turning one down, or taking a note out of use without losing it
    state: enum(active, suggested, rejected)
}

# Something that happened to this character, in its own telling. Not a claim about the world and never
# checked as one: `source` says where a proposal came from, for the operator reading it, and nothing
# downstream reads it as evidence — see `persona.story.ts` for why that is the load-bearing difference
# from a fact
contract PersonaStory: {
    id: readonly string(min=1, max=100)
    title: string(min=1, max=200) # A short handle. Never spoken; what this list is read by and what a proposal names
    story: string(min=1, max=4000) # The telling itself, in the character's voice. Already speakable, because the floor reads it as it stands
    state: readonly enum(
        active,
        suggested,
        rejected
    ) # `active` can be told. `rejected` outlives the pass that proposed it, or the same catalogue proposes it forever
    origin: readonly enum(operator, model) # Who says so. `model` is the enrichment pass writing from what the station already holds
    source?: readonly string(max=1000) # Where a proposal came from, in the station's own words. Absent for anything an operator wrote
    kind: readonly enum(anecdote, arc, bit) # An `anecdote` is told whole, an `arc` a part at a time, a `bit` is a running joke with no end
    details: readonly array(PersonaStoryDetail) # What it has picked up since, in every state
    beats: readonly array(PersonaStoryBeat) # The parts an arc is told in, in order and in every state. Empty for the other two kinds
    lastToldAt?: readonly string(max=40) # Absent means never told, which is what puts it at the front of the rotation
    timesTold: readonly int(min=0) # How often it has gone out, which changes how the model is asked to tell it
    createdAt: readonly string(min=1, max=40)
}

contract PersonaStoryDetail: { # One thing a story has picked up since it was written. A row rather than a rewrite, so an invented clause can be turned down without losing the story
    id: readonly string(min=1, max=100)
    detail: string(min=1, max=1000)
    state: readonly enum(active, suggested, rejected)
    origin: readonly enum(operator, model)
    source?: readonly string(max=1000)
    createdAt: readonly string(min=1, max=40)
}

contract PersonaStoryList: { # Every story one character holds, oldest first, in every state
    personaId: string(min=1, max=100)
    stories: array(PersonaStory)
}

contract PersonaStoryWrite: { # A story an operator is writing by hand. Always active and always theirs; a proposal is something only the enrichment pass creates
    title: string(min=1, max=200)
    story: string(min=1, max=4000)
    kind?: enum(anecdote, arc, bit) # What sort of thing this is. Absent means `anecdote`, which is what every story written before arcs existed is
}

contract PersonaStoryBeat: { # One part of an arc, in the order it is told. A SCRIPT rather than a summary, because the floor speaks it as it stands
    id: readonly string(min=1, max=100)
    storyId: readonly string(min=1, max=100)
    ordinal: int(min=0) # Where it comes in the telling. Gaps are legal: inserting a part between two others must not mean renumbering the rest
    beat: string(min=1, max=4000)
    state: readonly enum(active, suggested, rejected)
    origin: readonly enum(operator, model)
    source?: readonly string(max=1000) # Where a proposal came from. Not evidence; see the note on a story's own source
    createdAt: readonly string(min=1, max=40)
}

contract PersonaStoryBeatWrite: { # A part to add to an arc, or an edit to one
    ordinal: int(min=0)
    beat: string(min=1, max=4000)
}

contract PersonaStoryDetailWrite: { # One thing to add to a story that already exists
    detail: string(min=1, max=1000)
}

contract PersonaStoryState: { # Accepting a proposal, turning one down, or taking a story out of the rotation without losing it
    state: enum(active, suggested, rejected)
}

# A character as a file: everything somebody would have to send to put this presenter on another
# station, and nothing that belongs to the station it came from
contract PersonaFile: {
    format: string(min=1, max=50) # What shape this is, so a file from a later build says so rather than being read wrongly. The shapes below are what an import actually validates; this is for the human reading the failure
    takenAt: string(min=1, max=40) # When it was exported, ISO-8601
    station?: string(max=100) # The station it was taken from. Provenance only: an import writes into whichever station it is running as, and the two need not match
    personas: array(PersonaFilePersona)
}

# One character in a file. `PersonaDraftView` is the sheet with no id and not on air, which is
# exactly what travels, plus the two fields a model is deliberately not asked for and a real install
# always knows: what the character is FOR, and which rack it has to hand
contract PersonaFilePersona: PersonaDraftView & {
    kind?: enum(
        host,
        caller,
        newsreader,
        guest
    ) # The one kind a `deadair.persona/2` file carries, read as a character of that kind alone. Absent, with no `kinds`, means `host`, as everywhere else
    kinds?: array(enum(host, caller, newsreader, guest), min=1, max=4) # What the character may be cast as, in any combination. Wins over `kind` when a file has both
    soundboard?: string(max=200) # The board this character reaches for. Carried even though the receiving station may not hold it: a persona naming a rack that does not exist and one with no rack are the same state, and the import says which it got
    stories: array(PersonaFileStory)
}

# Something that happened to this character, as a file carries it. No `origin` and no `source`,
# unlike the stored row: whoever exported this stood behind every story in it, so on the far side
# they are the receiving operator's own, and a sentence about where a proposal came from names a
# catalogue that station does not have
contract PersonaFileStory: {
    title: string(min=1, max=200)
    story: string(min=1, max=4000)
    kind?: enum(
        anecdote,
        arc,
        bit
    ) # Absent means `anecdote`. What sort of thing this is travels because it is part of what the story IS, not part of what this station has done with it
    state?: enum(
        active,
        rejected
    ) # Absent means `active`. A turned-down story travels so the enrichment pass does not propose it again on the far side; an undecided one does not travel at all, because nobody has decided it yet
    details: array(PersonaFileStoryDetail)
    beats: array(PersonaFileStoryBeat) # The parts an arc is told in, in order. Empty for the other two kinds
}

# One part of an arc, as a file carries it. No `origin` and no `source`, for the story's own reason
contract PersonaFileStoryBeat: {
    ordinal: int(min=0)
    beat: string(min=1, max=4000)
    state?: enum(active, rejected) # Absent means `active`, exactly as a story's does
}

contract PersonaFileStoryDetail: { # One thing a story picked up after it was written, carried the same way and for the same reasons
    detail: string(min=1, max=1000)
    state?: enum(active, rejected)
}

# What importing a file WOULD do, worked out against this station and written nowhere.
#
# The same code the import itself runs, so what this reports is what will happen rather than a second
# opinion about it. It answers two questions an operator cannot get from the file alone: which
# characters are new here and which would be rewritten, and what this station cannot honour about them
contract PersonaImportPlan: {
    format: readonly string(min=1, max=50) # What the file said it was. Reported rather than enforced: this repo edits migrations in place, so a version stamp cannot promise a shape, and the shapes are what was actually validated
    station?: readonly string(max=100) # The station it was taken from, when it said
    takenAt?: readonly string(max=40) # When it was taken, when it said
    notices: readonly array(PersonaImportNotice) # About the FILE rather than any one character in it
    personas: readonly array(PersonaImportEntry)
}

# One character in a file, and what would become of it here
contract PersonaImportEntry: {
    key: readonly string(min=1, max=100) # What identifies this character across two installs
    label: readonly string(min=1, max=200)
    kind?: readonly enum(host, caller, newsreader, guest) # The one of `kinds` that ranks highest, host first, for a console built before `kinds`
    kinds?: readonly array(enum(host, caller, newsreader, guest)) # What the character will be cast as here: the file's `kinds`, else its one `kind`, else `host`
    outcome: readonly enum(
        create,
        update,
        skip
    ) # Whether this station holds a character under this key already, and if so whether the import was asked to replace it. An update rewrites the sheet and adds stories; it never deletes one the operator here wrote. A skip writes nothing at all, and its counts and notices say what replacing it WOULD do, so a console can offer the choice without asking again
    storiesNew: readonly int(min=0)
    storiesHeld: readonly int(min=0) # Already here under the same handle, so importing would skip them
    detailsNew: readonly int(min=0)
    detailsHeld: readonly int(min=0)
    notices: readonly array(PersonaImportNotice)
}

# What importing actually did, with the plan it did it from.
#
# All or nothing: a file whose import failed part-way leaves the station exactly as it was, on
# `PUT /settings`' own rule. The preview is what stands between an operator and a surprise, so a
# partial landing would be the one outcome nothing had described
contract PersonaImportResult: {
    plan: readonly PersonaImportPlan # What it decided to do, notices and all, so the answer carries its own explanation
    created: readonly int(min=0)
    updated: readonly int(min=0) # Characters whose sheet was rewritten. An update replaces the sheet and ADDS stories; it never deletes one the operator here wrote
    skipped: readonly int(min=0) # Characters this station already held and was not asked to replace, left exactly as they were
    storiesWritten: readonly int(min=0)
    detailsWritten: readonly int(min=0)
    personas: readonly PersonaList # The roster as it now stands, on this file's own rule: every mutation answers the whole list, because more than the named row can change
}

# Something to know before pressing Import. Not a refusal: every one of these describes a state the
# station can be in perfectly well, and the point of saying it is that each one is otherwise
# discovered by putting the character on air
contract PersonaImportNotice: {
    kind: readonly enum(
        format,
        duplicate,
        on-air,
        clears,
        voice,
        soundboard,
        phrasing,
        markers
    ) # Which sort, so a console can group or ignore by it rather than parsing the sentence
    message: readonly string(min=1, max=500) # The whole of it, in the station's own words, because its destination is a person
}

# One writer's turn at a rehearsal. Every writer asked is reported and not only the one that won: a
# model that declined and a floor that covered for it are two facts, and the second on its own reads
# as a station that never had a model configured
contract PersonaRehearsalAttempt: {
    writer: string(min=1, max=100) # Which binding was asked, as `segments.writer` would record it
    outcome: string(min=1, max=20) # written, declined or failed. Declined is the station working; failed is something to go and fix
    durationMs: int(min=0) # Kept for every writer rather than only a slow one: "the model got slower" can only be asked of numbers gathered before anybody suspected it
    script?: string(max=5000) # What it produced, when it produced anything usable
    reason?: string(max=1000) # Why it did not, when it did not. A sentence, because its destination is a person
}

# What a persona says when it is asked for a break it will never air
contract PersonaRehearsal: {
    personaId: string(min=1, max=100)
    previous: string(min=1, max=500) # The invented record the break follows. Fixed, so two readings of the same sheet can be compared
    next: string(min=1, max=500) # The invented record it leads into
    attempts: array(PersonaRehearsalAttempt)
    script?: string(max=5000) # The words a listener would have heard, from whichever writer answered first
    writer?: string(min=1, max=100) # Which one that was. Present exactly when `script` is
    reason?: string(max=1000) # Why there are no words, when every writer had nothing. Not a fault: a break nothing could write is one the station does not take
}

# What an operator asks for when they put a character through a playlist or a chart. Exactly one
# source: a provider's playlist, a playlist the station owns, or a published chart. It is READ at the
# moment of asking and its records are stored on the run, so a list edited afterwards does not change
# what was measured
contract PersonaAuditionRequest: {
    pluginId?: string(min=1, max=200) # Which catalog plugin the playlist belongs to. Required alongside `playlistId`
    playlistId?: string(min=1, max=400)
    stationPlaylistId?: uuid # A playlist the station owns to audition over instead. An ALTERNATIVE to `pluginId` and `playlistId`, and to `chartId`. A row the library does not hold yet is still a record the host can talk about, so it is kept
    chartId?: string(min=1, max=400) # A published chart to audition over instead, as `pluginId:chartId`, from its top. An ALTERNATIVE to the other sources. Its entries are never looked up at a provider, since nothing in an audition airs
    name?: string(max=400) # What the source is called, kept as a caption for the run. The console already holds it, and a run whose source is later renamed or deleted stays readable
    limit: int(min=1, max=50) = 10 # How many breaks to write. One more record than this is taken off the source, since a break sits between two
}

# Where the records came from: exactly one of the provider's pair, `stationPlaylistId` or `chartId`.
# A snapshot of the name rather than a reference, so a source renamed or deleted afterwards leaves a
# finished audition readable
contract PersonaAuditionSource: {
    pluginId?: string(min=1, max=200) # The plugin whose playlist it was. Present exactly when `playlistId` is
    playlistId?: string(min=1, max=400)
    stationPlaylistId?: uuid # A playlist the station owns
    chartId?: string(min=1, max=400) # A published chart, as `pluginId:chartId`
    name?: string(max=400)
}

# One record, exactly as the writers were shown it
contract PersonaAuditionRecord: {
    title: string(min=1, max=500)
    artist: string(max=500) # The lead, as it should be read
    trackId?: string(max=100) # The catalog row, when the station holds this copy. Absent for a record it has never seen
    year?: int(min=0, max=3000)
    album?: string(max=500)
    durationMs?: int(min=0)
}

# One transition, and everything the writers said about it. Every writer asked is reported and not
# only the one that won, on the rehearsal's own argument: a model that declined and a floor that
# covered for it are two facts
contract PersonaAuditionBreak: {
    ordinal: int(min=0) # Which transition, from 0
    previous: PersonaAuditionRecord # The record this break follows
    next: PersonaAuditionRecord # The one it leads into
    attempts: array(PersonaRehearsalAttempt)
    script?: string(max=5000) # The words a listener would have heard, from whichever writer answered first
    writer?: string(min=1, max=100) # Which one that was. Present exactly when `script` is
    reason?: string(max=1000) # Why there are none, when every writer had nothing. On air this break is skipped
    told?: boolean # Whether the writer's read-back found the story this break was handed. Absent means it carried none, which is most of them. On air this is what decides whether a story in parts owes the next one, so a run is how you check the reading is right before trusting an arc to it
}

# A run of one character over one playlist, without its breaks: what a list draws
contract PersonaAuditionSummary: {
    id: string(min=1, max=100)
    personaId: string(min=1, max=100)
    personaKey: string(min=1, max=100) # The character's own key, as `script_history` records it
    source: PersonaAuditionSource
    state: enum(queued, running, done, failed, cancelled) # `cancelled` keeps whatever breaks were already written
    transitions: int(min=0) # How many breaks this run writes in total
    written: int(min=0) # How many it has written so far, which is how far along it is
    error?: string(max=2000) # Why writing it stopped, when it did
    cancelledAt?: string(max=40) # ISO-8601
    finishedAt?: string(max=40) # ISO-8601, whichever way the run ended
    createdAt: string(min=1, max=40) # ISO-8601
}

# The same run with every break it has written so far, in order
contract PersonaAudition: PersonaAuditionSummary & {
    breaks: array(PersonaAuditionBreak)
}

contract PersonaAuditionList: {
    auditions: array(PersonaAuditionSummary)
}

# One time a character actually told one of its own stories. What the timeline lists, and what a
# rollback is chosen from: the moment on each row is the exact string the station compares against,
# not a rounding of it
contract PersonaTelling: {
    id: readonly string(min=1, max=100)
    storyId: readonly string(min=1, max=100)
    title: readonly string(min=1, max=200) # The handle of the story this told, so a timeline reads as something rather than as ids
    source: readonly enum(
        break,
        production,
        backfill
    ) # What wrote it. `backfill` is the rows migration 0034 reconstructed from the two columns it replaced
    mode: readonly enum(offered, told) # Whether the story was handed over as something the writer MAY use, or as the thing the break was for
    told: readonly boolean # Whether it actually went out, as the WRITER read its own answer back. An offered story may simply be ignored
    said?: readonly string(max=2000) # The words that carried it, kept here because the script history they came from is swept nightly
    segmentId?: readonly string(max=100) # The break that carried it, while that row still exists
    airedAt?: readonly string(max=40) # When a listener could first have heard it. Absent means written but not yet aired, or never aired at all
    at: readonly string(min=1, max=40) # When it was written. Hand this back as `to` to roll back to just before it
}

contract PersonaMemoryTimeline: { # What one character has told, newest first
    personaId: string(min=1, max=100)
    tellings: array(PersonaTelling)
}

# What a rollback would undo, or did. Counted with the same predicates the delete uses, so a preview
# cannot promise one thing and do another
contract PersonaMemoryChange: {
    tellings: int(min=0) # Tellings forgotten. Every one, whatever wrote it: a telling is a record of something the station did rather than a claim somebody made
    notes: int(min=0) # Notes the distil pass wrote. Nothing an operator typed is ever counted here or deleted
    stories: int(min=0) # Stories the enrichment pass proposed
    details: int(min=0) # Details it proposed. A floor rather than a total: a story that is itself going takes every detail hung on it
    rejected: int(min=0) # How many of the above were proposals somebody turned down. Deleting one lets the nightly pass offer it again
    touched: int(min=0) # How many the operator had since accepted or edited. They still go, and this is the one loss they did not cause
}

contract PersonaMemoryRollback: { # Undo what this character accumulated on its own
    to?: string(max=40) # The moment to go back to, as a timeline row reports it. Absent means all of it, which is a reset
    relearn?: boolean # Also drag the distil pass's watermark back, so it reads that window again. Right for testing and wrong for undoing a character that drifted, so it is asked for rather than assumed
}

contract PersonaMemory: { # What was undone, and where the timeline stands now
    personaId: string(min=1, max=100)
    undone: PersonaMemoryChange
    tellings: array(PersonaTelling)
}
