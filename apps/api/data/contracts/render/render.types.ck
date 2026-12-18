options {
    keys: {
        area: render
    }
}

contract Segment: { # One thing the station can play that is not a record
    id: string(min=1, max=100)
    kind: string(min=1, max=50) # What sort of element it is: `ident`, `stinger`, `talkbreak`, `news`
    state: enum(planned, writing, written, rendering, ready, failed) # One state per stage of making it. Only `ready` can go on air; the station skips anything else rather than waiting for it
    label: string(min=1, max=400) # What the console calls it, and what the mount is labelled with while it airs
    source: string(min=1, max=50) # Who made it: `library` for a file dropped into the inbox
    playable: boolean # Whether there is audio behind it yet
    script?: string(max=20000) # The words, for anything that speaks. Absent for an imported recording
    spokenScript?: string(max=20000) # The words as the speech engine was handed them: symbols said, years read as a person reads them, the station's pronunciation list applied. Absent until something has spoken it
    sourcePath?: string(max=1000) # The file in the inbox this came from. The bytes were copied, so emptying the inbox does not take it off the air
    durationMs?: int(min=0) # How long it runs. A display value: the player measures the audio itself
    error?: string(max=2000) # Why it is `failed`
    voice?: string(max=100) # The station's own name for the voice this is said in, e.g. `host`. Absent means the speech plugin's default
    delivery?: string(max=50) # How the words are read: `hushed` or `frantic`. Absent is the voice's own ordinary reading, which is nearly every segment
    slotIds?: array(uuid) # The shows this recording is for, as schedule slot ids. Absent or empty with no `personaIds` is every show. Only a recording an operator gave the station is ever scoped
    personaIds?: array(uuid) # The presenters this recording is for, whichever show they are on. A recording airs on a show when either list names what is on air
}

contract SegmentScope: { # Which shows and presenters a recording is for. Both empty is every show
    slotIds: array(uuid, max=200) # Schedule slot ids: the recording airs while one of these shows is on, whoever presents it
    personaIds: array(uuid, max=200) # Persona ids: the recording airs while one of these presenters is on, whichever show it is
}

contract SegmentCreate: { # Something for the station to say, before anything has said it
    label: string(min=1, max=400) # What the console calls it, and what the mount is labelled with while it airs
    script: string(min=1, max=20000) # The words to say
    kind?: string(min=1, max=50) # What sort of element it is. Defaults to `talkbreak`
    voice?: string(max=100) # A station voice name the speech plugin knows how to map. Absent uses its default
    delivery?: string(max=50) # How to read the words: `hushed` or `frantic`, and refused otherwise. Absent is the voice's own ordinary reading. Dropped at render time by an engine that cannot perform it
}

# A recording arriving from the browser, as multipart form parts.
#
# Documentation rather than validation: a multipart body reaches the service as the raw parser and
# the generated client types the body as `FormData`, so nothing checks this shape. It says what to
# send
contract SegmentUpload: {
    file: binary # The audio itself. mp3, wav, ogg, flac or m4a, and at most 50 MB
    kind: string(min=1, max=50) # What sort of element it is, which is also the directory it is filed under. A kind nothing else uses becomes a bookable band on the format clock
    label?: string(min=1, max=400) # What the console calls it, and what the mount is labelled with while it airs. Derived from the filename when absent
}

contract SegmentList: { # Everything the station can play that is not a record
    segments: array(Segment)
}

contract Voice: { # A voice the station can be asked to speak in
    id: string(max=100) # What to pass as a segment's `voice`. Empty means the plugin's own default
    label: string(min=1, max=200) # What the console calls it
    description?: string(max=500) # What it sounds like, or what it maps to on the engine
}

contract VoiceList: { # The voices the station's current speech plugin offers
    voices: array(Voice)
    pluginId?: string(max=200) # Which plugin answered. Absent when nothing can speak
    reason?: string(max=500) # Why there are no voices, when there are none
    deliveries?: array(string(max=50)) # Which readings that plugin can perform right now, out of `hushed` and `frantic`. Absent or empty means none, which is most engines and is not a fault
}

contract ScriptOutcome: enum(written, declined, failed) # Whether there are words, and if not, which way it went wrong

contract ScriptNeighbour: { # A record a writer was told about, kept as it was told
    title: string(min=1, max=500)
    artist: string(min=1, max=500)
    facts?: array(string(max=1000)) # What it was shown about the record. A break that said nothing interesting and one that was TOLD nothing interesting read the same from the script alone
}

contract ScriptUsage: { # What the provider said the attempt cost, when it said anything
    inputTokens?: int(min=0)
    outputTokens?: int(min=0)
    totalTokens?: int(min=0)
}

contract ScriptPromptMessage: { # One turn of the conversation a writer sent
    role: string(min=1, max=50)
    content: string(max=100000)
}

contract SegmentSource: { # One stored fact a written break was handed, as it stood when the break was written
    claim: string(min=1, max=500) # The sentence the writer was handed
    sourceUrl: string(min=1, max=2000) # Where a person checks it
    sourceQuote: string(min=1, max=2000) # The words there that state it
    sourceProvider: string(min=1, max=200) # The plugin that fetched the page
    told: boolean # Whether the break's words said it, as the station read them back. Never the model's own account, and a fact the read-back could not judge counts as not said
}

contract SegmentSourceList: {
    sources: array(SegmentSource)
}

contract ScriptAttempt: { # One attempt to write something the station would say, including the ones that came to nothing
    id: string(min=1, max=100)
    at: datetime
    kind: string(min=1, max=50) # What sort of break it was for: `talkbreak`, `welcome`, `news`
    writer: string(min=1, max=100) # The binding that produced or declined it
    outcome: ScriptOutcome
    personaKey?: string(max=100) # Who was presenting, as the persona's own key. Absent means nobody was, which is an ordinary state. Stamped on every attempt including the declined ones, so a character whose model breaks are all being refused is visible rather than hidden behind the floor
    label?: string(max=400)
    script?: string(max=20000) # The words. Absent for an attempt that produced none
    delivery?: string(max=50) # How the writer chose to have the words read, `hushed` or `frantic`. Absent for an ordinary reading
    model?: string(max=200) # The model that said it, for a writer that used one
    source?: string(max=200) # What the line was rendered from, for a writer working from something an operator can edit
    reason?: string(max=2000) # Why, for anything that is not `written`
    segmentId?: string(max=100) # The segment this was for, while it is still known. The row outlives it
    previous?: ScriptNeighbour
    next?: ScriptNeighbour
    durationMs?: int(min=0) # How long the attempt took
    usage?: ScriptUsage
    raw?: string(max=100000) # The answer before anything read it. Only while `llm.captureWrites` is on
    prompt?: array(ScriptPromptMessage) # What the writer sent. Only while `llm.captureWrites` is on
    rating?: readonly ScriptRating # What the operator thought of it. ABSENT means nobody has said, which `neutral` does not
}

# What an operator thought of something the station said.
#
# The catalog's three spellings exactly, and deliberately not a second vocabulary: an opinion is an
# opinion whether it is about a record or about a sentence, and `catalog/rating.ts` is the one place
# the words and the column's numbers meet.
#
# `neutral` is a real answer rather than an absence. Rating something back to nothing is a thing an
# operator does, and it has to be distinguishable from never having listened, which is the field
# being absent on the attempt.
contract ScriptRating: enum(liked, neutral, disliked)

contract ScriptRatingInput: {
    rating: ScriptRating
}

contract ScriptHistoryQuery: { # One page of what the station has written, newest first
    limit?: int(min=1, max=200)
    before?: string(min=1, max=200) # Where the previous page ended. Opaque, and a keyset rather than an offset because rows arrive at the head continuously. Pass back whatever `nextBefore` said and nothing else
    kind?: string(min=1, max=50)
    writer?: string(min=1, max=100)
    outcome?: ScriptOutcome
    personaKey?: string(min=1, max=100) # Everything ONE character has said. Absent is every character and none
    segmentId?: string(min=1, max=100) # Every attempt made for ONE break, which is how a console reaches the words behind an item of the running order. Absent is the whole history
}

contract ScriptHistoryPage: {
    attempts: array(ScriptAttempt)
    nextBefore?: string(min=1, max=200) # The cursor for the page after this one, absent once the history has been read to its end
}

contract SpeechPreviewRequest: { # Words to hear before anything has aired them
    text: string(min=1, max=2000) # What to say. Far under a segment's 20000 because this is one break heard once, and the cap is what bounds a cache keyed on the words themselves
    voice?: string(max=100) # A station voice name, as a segment's `voice`. Absent uses the plugin's own default
    delivery?: string(max=50) # How to read it, as a segment's `delivery`: `hushed` or `frantic`, and refused otherwise. Absent is the voice's own ordinary reading
    soundboard?: string(max=200) # The board a `[sfx:name]` in the text is played from, as a character's `soundboard`. Absent, or a hit the board does not hold, and the hit is left out and only the words are spoken
}


contract ScriptHistorySummaryQuery: { # The window the counts cover
    hours?: int(min=1, max=168) # How far back to count. Defaults to 24, and a week at most, because past that the nightly sweep may already have taken the rows and the count would quietly be of what survived rather than of what happened
}

contract ScriptHistorySummaryRow: { # One presenter's attempts in the window
    personaKey?: string(max=100) # Absent means nobody was presenting, which is an ordinary state rather than a gap in the data
    written: int(min=0)
    declined: int(min=0) # A decline is the writer registry working: the model had nothing to say and the floor covered for it
    failed: int(min=0)
}

contract ScriptHistorySummary: { # What each presenter has written lately, and over how long
    hours: int(min=1, max=168) # The window actually counted, echoed so a console can label the numbers it draws
    rows: array(ScriptHistorySummaryRow)
}

contract ScriptPerformanceQuery: { # The window the figures cover
    days?: int(min=1, max=365) # How far back to read. Defaults to 30. The nightly sweep decides how far back there is anything to read, and ratings go with the rows they rate
}

contract ScriptDeclineReason: { # One reason a writer's answer was refused
    reason: string(max=2000) # The station's own sentence for the fault, without any wording it quoted
    count: int(min=0)
}

contract ScriptPerformanceRow: { # One presenter's writing of one kind of break, and what the operator thought of it
    personaKey?: string(max=100) # Absent means nobody was presenting, which is an ordinary state rather than a gap in the data
    kind: string(max=100)
    written: int(min=0)
    declined: int(min=0)
    failed: int(min=0)
    liked: int(min=0)
    neutral: int(min=0)
    disliked: int(min=0)
    declineReasons: array(ScriptDeclineReason) # Most common first
}

contract ScriptPerformance: { # How each presenter's breaks are doing, by the checks and by the operator
    days: int(min=1, max=365) # The window actually read, echoed so a console can label what it draws
    rows: array(ScriptPerformanceRow)
}

contract SegmentScanResult: { # What one pass over the inbox did
    scanned: int(min=0) # Audio files seen, whether or not they were already known
    imported: int(min=0) # Segments the station did not have before this pass
    skipped: int(min=0) # Files passed over: not audio it can serve, or unreadable
}

contract Pronunciation: { # One name the station says differently from how it is written
    id: string(min=1, max=100)
    written: string(min=1, max=200) # What appears in a script. Matched case-insensitively, and whole words only
    spoken: string(max=400) # What the engine is handed instead, untouched. EMPTY is meaningful: it drops the words, which is the honest reading for a marker that got into a title and is not a word
    state: enum(active, suggested, rejected) # `active` is said. `suggested` is proposed and says nothing yet. `rejected` outlives the pass that proposed it, or the same article proposes it again forever
    origin: enum(operator, gloss) # Who says so. `gloss` is a pronunciation key an encyclopaedia article printed for itself
    sourceUrl?: string(max=2000) # The article. Present on anything an operator did not type
    sourceQuote?: string(max=2000) # The sentence that says so, as it stands in the article, which is what the decision is actually made on
    subjectKind?: enum(track, album, artist) # What the article was about
    subjectId?: string(max=100)
    createdAt: string(min=1, max=40)
}

contract PronunciationList: { # The station's lexicon, oldest first
    pronunciations: array(Pronunciation)
}

contract PronunciationWrite: { # A name and how to say it
    written: string(min=1, max=200)
    spoken: string(max=400) # Empty drops the words rather than saying them
}

contract PronunciationStateWrite: { # Accepting a proposal, turning one down, or taking an entry out of use without losing it
    state: enum(active, suggested, rejected)
}

contract PronunciationSampleRequest: { # One entry to hear, whether or not the lexicon holds it yet
    written: string(min=1, max=200) # What is spoken, with this entry applied to it
    spoken: string(min=1, max=400) # How this entry says it. Not empty, unlike a stored entry's: an entry that drops the words has nothing to hear
    voice?: string(max=100) # A station voice name. Absent uses the plugin's own default
}

contract PronunciationQuery: { # Which part of the lexicon to read
    state?: enum(active, suggested, rejected) # Absent is all of it
}

# One sound on a soundboard, as the console draws it.
#
# `name` is what a script writes to hit it and `label` is what a person reads: two columns rather
# than one, because a token for a model and prose for an operator are different things and the
# filename produces both
contract Pad: {
    id: readonly uuid
    board: string(min=1, max=200) # Which directory it arrived in. Provenance: what reaches it is a set
    sets: readonly array(string(min=1, max=200)) # The keys of the sets it is on. Empty means it is in the library and nothing can hit it
    name: string(min=1, max=200) # What a script writes: `[sfx:airhorn]`
    label: string(min=1, max=200)
    durationMs?: int(min=0)
    loudnessLufs?: number # How loud it came out, once something measured it. Absent on a station with no analyzer, which is ordinary
    source: readonly string(min=1, max=50) # Who put the file there: `library` for one the operator dropped in, `upload` or `url` for one the console wrote. It decides whether the console may delete it
    sourcePath?: string(max=500) # The file in the library directory it was imported from, so the console can say where it came from
    lastUsedAt?: datetime # When it was last hit. Absent for one nothing has reached for yet
    state: enum(active, rejected)
    placements: array(PadPlacement) # Where in a break it may land: before the first word, between two, or after the last. Every pad starts with all three
    cue?: string(min=1, max=200) # When to reach for it, in the operator's words ("right after a punchline"). Shown to the presenter beside the sound; the station's own writers leave a cued pad alone
}

# Where in a break a sound may fall. `start` is before the first word, `end` after the last, and
# `middle` anywhere between two words
contract PadPlacement: enum(start, middle, end)

# Where and when a pad may be hit, written together because the console edits them together
contract PadUse: {
    placements: array(PadPlacement, min=1) # At least one: a sound that may go nowhere is a sound turned down, which is what `PadState` is for
    cue?: string(min=1, max=200) # Absent clears it, so the pad is fair game wherever its placements allow
}

# A sound arriving from the browser, as multipart form parts.
#
# Documentation rather than validation: a multipart body reaches the service as the raw parser and
# the generated client types the body as `FormData`, so nothing checks this shape. It says what to
# send
contract PadUpload: {
    file: binary # The audio itself. mp3, wav, ogg, flac or m4a, and at most 25 MB
    board: string(min=1, max=200) # The directory it is filed under, which is also the set it joins. A new name makes both
    name?: string(min=1, max=200) # What a script will write. Derived from the filename when absent, and the FILE is named after this either way
    label?: string(min=1, max=200) # What the console calls it. Derived from the filename when absent
}

# A sound the station is being told to go and get.
#
# The operator names the address, so this is them choosing a file exactly as dropping one in the
# library is. Nothing inspects what comes back and nothing records a claim about its licence -- see
# `docs/internals/render.md` under "Pads", whose line is redistribution rather than use
contract PadFetch: {
    url: url # Where the audio is. Followed once, bounded, and refused unless what comes back is a format the station serves
    board: string(min=1, max=200) # The directory it is filed under, which is also the set it joins
    name?: string(min=1, max=200) # What a script will write. Derived from the address when absent
    label?: string(min=1, max=200)
}

contract PadList: { # Every sound the station holds, and the sets over it
    pads: array(Pad)
    sets: array(PadSet)
}

# A named collection of pads: what a presenter is actually handed.
#
# One library, cut as many ways as an operator likes. `personas.soundboard` holds the `key`, so
# renaming a set unpoints every persona naming it — which is why `personas` says who those are
contract PadSet: {
    id: readonly uuid
    key: string(min=1, max=200) # The slug a persona names. A directory in the pad library makes one of these
    label: string(min=1, max=200)
    position: int(min=0)
    pads: readonly int(min=0) # How many sounds are on it. Zero is ordinary: it is what a set looks like before anybody drops a file
    personas: readonly array(string(min=1, max=200)) # Who is pointed at it, so a rename or a delete can say what it is about to unpoint
}

contract PadSetWrite: { # A set an operator is naming, or renaming
    key: string(min=1, max=200)
    label: string(min=1, max=200)
    position?: int(min=0)
}

contract PadSetMembership: { # Which pad, and whether it is on the set
    padId: uuid
    on: boolean
}

contract PadState: { # Turning a pad down, or putting one back
    state: enum(active, rejected)
}

contract PadScanResult: { # What one pass over the pad library did
    scanned: int(min=0) # Audio files seen, whether or not anything changed
    imported: int(min=0) # Sounds the station did not have before
    replaced: int(min=0) # Slots whose file changed under them, which every script naming them now plays
    contested: int(min=0) # Sounds that reached the library but not their set, because it already answered to their name. In the library and unreachable until somebody says where they go
    skipped: int(min=0) # Files passed over: not audio, unreadable, or named something no script could write
}

contract SegmentAudioRendition: enum(original, share) # Which copy of a segment's audio. `original` is what the station airs. `share` is a small copy made for a listener to send on, AAC in an .m4a, never aired

contract SegmentAudioQuery: {
    rendition: SegmentAudioRendition = original # A purpose the station interprets rather than a format the caller picks, so what `share` means can change without any caller changing
}

# The station's lexicon as a file, to keep or to take to another station. Holds what an operator wrote,
# accepted or turned down, and never a proposal nobody has decided on
contract LexiconFile: {
    format: literal("deadair.lexicon") # Says the file is a lexicon
    version: int(min=1) # The version of the document's shape. This station reads version 1
    entries: array(LexiconFileEntry, max=10000)
}

# One name the station says differently, as a file carries it: no id, and its record by name rather than by id
contract LexiconFileEntry: {
    written: string(min=1, max=200) # What appears in a script
    spoken: string(max=400) # What the engine is handed instead. Empty drops the words
    state: enum(active, rejected) # Said, or turned down. An import adds a said one as a proposal, so it says nothing here until accepted
    origin: enum(operator, gloss) # Who says so
    sourceUrl?: string(max=2000) # The article, for one an operator did not type
    sourceQuote?: string(max=2000) # The sentence in the article that says so
    subject?: LexiconFileSubject # The record the article was about, when there was one
}

# The record a lexicon entry was noticed on, named rather than numbered
contract LexiconFileSubject: {
    kind: enum(track, album, artist)
    artist: string(min=1, max=1000) # The artist, or the artist of the album or song
    name?: string(min=1, max=1000) # The album's or the song's title. Absent for an artist
}

# The station's soundboards as a file: each rack and which sounds are on it, to keep or to take to
# another station. The sounds themselves are audio files and are not in it; a sound is named by the
# directory it came from and its name, which is how the station that receives it finds its own copy
contract SoundboardFile: {
    format: literal("deadair.soundboards") # Says the file is a soundboards file
    version: int(min=1) # The version of the document's shape. This station reads version 1
    sets: array(SoundboardFileSet, max=500)
}

# One rack, and the sounds on it
contract SoundboardFileSet: {
    key: string(min=1, max=200) # The slug a character names to be handed this rack
    label: string(min=1, max=200)
    pads: array(SoundboardFilePad, max=5000)
}

# A sound on a rack, by the directory it came from and the name a script writes to hit it
contract SoundboardFilePad: {
    board: string(min=1, max=200)
    name: string(min=1, max=200)
}

# Making a voice on the speech server from the console: a clip or a voicepack uploaded, or a blend of
# voices the engine has. What can be made is the PLUGIN's to say, per engine, because it is whatever
# the server takes. See `docs/internals/render.md` under "Making a voice".
contract EngineVoice: { # A voice in the engine's own terms, as a speech plugin's voices table would hold it
    engine?: string(min=1, max=100) # Which engine, on a plugin that holds several. Absent on one that holds one
    voice: string(min=1, max=500) # The engine's own name for it, or a blend expression such as `af_bella(2)+af_sky(1)`
}

contract VoiceMakingClips: { # Whether an engine makes a voice from an uploaded file
    formats: array(string(min=1, max=20)) # The file types it takes, as bare extensions
}

contract VoiceMakingBlends: { # Whether an engine blends voices it already has
    voices: array(string(min=1, max=200)) # The voices a blend may draw on
    named: boolean # True when the server keeps a blend under its name; false when a blend is an expression the voices table holds as written
}

contract VoiceMakingEngine: { # What one engine can make a voice from right now
    engine?: string(min=1, max=100) # Which engine, on a plugin that holds several
    label: string(min=1, max=200) # What the console calls it
    clips?: VoiceMakingClips # Absent when it takes no uploads
    blends?: VoiceMakingBlends # Absent when it cannot blend
}

contract VoiceMakingPlugin: { # One speech plugin, and what it can make
    pluginId: string(min=1, max=200)
    name: string(min=1, max=200) # The plugin's own name, for the console
    speaking: boolean # Whether it is the plugin the station speaks with
    engines: array(VoiceMakingEngine) # Empty when its server can make nothing right now
}

contract VoiceMaking: { # Every speech plugin that can make a voice, and what from
    plugins: array(VoiceMakingPlugin) # Only plugins that implement making a voice at all. Empty is the ordinary answer
}

contract VoiceClipUpload: { # A file to make a voice from
    file: binary # The clip or voicepack. A type the engine listed in `clips.formats`, at most 25 MB
    pluginId: string(min=1, max=200) # Which speech plugin's server to make it on
    engine?: string(min=1, max=100) # Which engine, on a plugin that holds several
    name: string(regex=/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/) # What the server keeps it under: letters, digits, `-` and `_`, at most 64. A name the server already holds is replaced or kept, as the server does
    label?: string(min=1, max=200) # A friendlier name, where the server keeps one
    transcript?: string(min=1, max=2000) # The words spoken in the clip, for an engine that clones by continuing from them
}

contract VoiceBlendPart: { # One voice in a blend, and how much of it
    voice: string(min=1, max=200)
    weight: number(min=0.01, max=100) # Relative to the other parts. The engine normalises them
}

contract VoiceBlendRequest: { # A blend to make
    pluginId: string(min=1, max=200)
    engine?: string(min=1, max=100)
    name: string(regex=/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/) # What the server keeps it under, where it keeps blends by name. Ignored by an engine whose blend is an expression
    label?: string(min=1, max=200)
    parts: array(VoiceBlendPart, min=1, max=8)
}

contract VoiceMade: { # A voice the server now has
    pluginId: string(min=1, max=200)
    voice: EngineVoice # What to put in a row of the plugin's voices table, and what to audition
    note?: string(max=500) # Anything the operator should know about how it went
}

contract VoiceAuditionRequest: { # An engine voice to hear before any station voice is mapped onto it
    pluginId: string(min=1, max=200)
    voice: EngineVoice
    text?: string(min=1, max=500) # What to say. Absent says the station's own sample line
}
