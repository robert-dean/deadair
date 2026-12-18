import { DateTime } from 'luxon';
const __dt = (v: unknown, path: string): DateTime => {
    if (typeof v !== 'string') {
        throw new TypeError(`ContractKit: expected an ISO 8601 string at '${path}', received ${typeof v}.`);
    }
    const d = DateTime.fromISO(v);
    if (!d.isValid) throw new TypeError(`ContractKit: '${v}' at '${path}' is not a valid ISO 8601 datetime.`);
    return d;
};

/**
 * One thing the station can play that is not a record
 * generated from [Segment](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface Segment {
    id: string;
    /** What sort of element it is: `ident`, `stinger`, `talkbreak`, `news` */
    kind: string;
    /** One state per stage of making it. Only `ready` can go on air; the station skips anything else rather than waiting for it */
    state: 'planned' | 'writing' | 'written' | 'rendering' | 'ready' | 'failed';
    /** What the console calls it, and what the mount is labelled with while it airs */
    label: string;
    /** Who made it: `library` for a file dropped into the inbox */
    source: string;
    /** Whether there is audio behind it yet */
    playable: boolean;
    /** The words, for anything that speaks. Absent for an imported recording */
    script?: string;
    /** The words as the speech engine was handed them: symbols said, years read as a person reads them, the station's pronunciation list applied. Absent until something has spoken it */
    spokenScript?: string;
    /** The file in the inbox this came from. The bytes were copied, so emptying the inbox does not take it off the air */
    sourcePath?: string;
    /** How long it runs. A display value: the player measures the audio itself */
    durationMs?: number;
    /** Why it is `failed` */
    error?: string;
    /** The station's own name for the voice this is said in, e.g. `host`. Absent means the speech plugin's default */
    voice?: string;
    /** How the words are read: `hushed` or `frantic`. Absent is the voice's own ordinary reading, which is nearly every segment */
    delivery?: string;
    /** The shows this recording is for, as schedule slot ids. Absent or empty with no `personaIds` is every show. Only a recording an operator gave the station is ever scoped */
    slotIds?: string[];
    /** The presenters this recording is for, whichever show they are on. A recording airs on a show when either list names what is on air */
    personaIds?: string[];
}

/**
 * Which shows and presenters a recording is for. Both empty is every show
 * generated from [SegmentScope](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface SegmentScope {
    /** Schedule slot ids: the recording airs while one of these shows is on, whoever presents it */
    slotIds: string[];
    /** Persona ids: the recording airs while one of these presenters is on, whichever show it is */
    personaIds: string[];
}

/**
 * Something for the station to say, before anything has said it
 * generated from [SegmentCreate](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface SegmentCreate {
    /** What the console calls it, and what the mount is labelled with while it airs */
    label: string;
    /** The words to say */
    script: string;
    /** What sort of element it is. Defaults to `talkbreak` */
    kind?: string;
    /** A station voice name the speech plugin knows how to map. Absent uses its default */
    voice?: string;
    /** How to read the words: `hushed` or `frantic`, and refused otherwise. Absent is the voice's own ordinary reading. Dropped at render time by an engine that cannot perform it */
    delivery?: string;
}

/**
 * A recording arriving from the browser, as multipart form parts.
 *
 * Documentation rather than validation: a multipart body reaches the service as the raw parser and
 * the generated client types the body as `FormData`, so nothing checks this shape. It says what to
 * send
 * generated from [SegmentUpload](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface SegmentUpload {
    /** The audio itself. mp3, wav, ogg, flac or m4a, and at most 50 MB */
    file: Blob;
    /** What sort of element it is, which is also the directory it is filed under. A kind nothing else uses becomes a bookable band on the format clock */
    kind: string;
    /** What the console calls it, and what the mount is labelled with while it airs. Derived from the filename when absent */
    label?: string;
}

/**
 * A voice the station can be asked to speak in
 * generated from [Voice](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface Voice {
    /** What to pass as a segment's `voice`. Empty means the plugin's own default */
    id: string;
    /** What the console calls it */
    label: string;
    /** What it sounds like, or what it maps to on the engine */
    description?: string;
}

/**
 * Whether there are words, and if not, which way it went wrong
 * generated from [ScriptOutcome](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export type ScriptOutcome = 'written' | 'declined' | 'failed';

/**
 * A record a writer was told about, kept as it was told
 * generated from [ScriptNeighbour](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface ScriptNeighbour {
    title: string;
    artist: string;
    /** What it was shown about the record. A break that said nothing interesting and one that was TOLD nothing interesting read the same from the script alone */
    facts?: string[];
}

/**
 * What the provider said the attempt cost, when it said anything
 * generated from [ScriptUsage](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface ScriptUsage {
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
}

/**
 * One turn of the conversation a writer sent
 * generated from [ScriptPromptMessage](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface ScriptPromptMessage {
    role: string;
    content: string;
}

/**
 * One stored fact a written break was handed, as it stood when the break was written
 * generated from [SegmentSource](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface SegmentSource {
    /** The sentence the writer was handed */
    claim: string;
    /** Where a person checks it */
    sourceUrl: string;
    /** The words there that state it */
    sourceQuote: string;
    /** The plugin that fetched the page */
    sourceProvider: string;
    /** Whether the break's words said it, as the station read them back. Never the model's own account, and a fact the read-back could not judge counts as not said */
    told: boolean;
}

/**
 * What an operator thought of something the station said.
 *
 * The catalog's three spellings exactly, and deliberately not a second vocabulary: an opinion is an
 * opinion whether it is about a record or about a sentence, and `catalog/rating.ts` is the one place
 * the words and the column's numbers meet.
 *
 * `neutral` is a real answer rather than an absence. Rating something back to nothing is a thing an
 * operator does, and it has to be distinguishable from never having listened, which is the field
 * being absent on the attempt.
 * generated from [ScriptRating](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export type ScriptRating = 'liked' | 'neutral' | 'disliked';

/**
 * Words to hear before anything has aired them
 * generated from [SpeechPreviewRequest](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface SpeechPreviewRequest {
    /** What to say. Far under a segment's 20000 because this is one break heard once, and the cap is what bounds a cache keyed on the words themselves */
    text: string;
    /** A station voice name, as a segment's `voice`. Absent uses the plugin's own default */
    voice?: string;
    /** How to read it, as a segment's `delivery`: `hushed` or `frantic`, and refused otherwise. Absent is the voice's own ordinary reading */
    delivery?: string;
    /** The board a `[sfx:name]` in the text is played from, as a character's `soundboard`. Absent, or a hit the board does not hold, and the hit is left out and only the words are spoken */
    soundboard?: string;
}

/**
 * The window the counts cover
 * generated from [ScriptHistorySummaryQuery](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface ScriptHistorySummaryQuery {
    /** How far back to count. Defaults to 24, and a week at most, because past that the nightly sweep may already have taken the rows and the count would quietly be of what survived rather than of what happened */
    hours?: number;
}

/**
 * One presenter's attempts in the window
 * generated from [ScriptHistorySummaryRow](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface ScriptHistorySummaryRow {
    /** Absent means nobody was presenting, which is an ordinary state rather than a gap in the data */
    personaKey?: string;
    written: number;
    /** A decline is the writer registry working: the model had nothing to say and the floor covered for it */
    declined: number;
    failed: number;
}

/**
 * The window the figures cover
 * generated from [ScriptPerformanceQuery](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface ScriptPerformanceQuery {
    /** How far back to read. Defaults to 30. The nightly sweep decides how far back there is anything to read, and ratings go with the rows they rate */
    days?: number;
}

/**
 * One reason a writer's answer was refused
 * generated from [ScriptDeclineReason](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface ScriptDeclineReason {
    /** The station's own sentence for the fault, without any wording it quoted */
    reason: string;
    count: number;
}

/**
 * What one pass over the inbox did
 * generated from [SegmentScanResult](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface SegmentScanResult {
    /** Audio files seen, whether or not they were already known */
    scanned: number;
    /** Segments the station did not have before this pass */
    imported: number;
    /** Files passed over: not audio it can serve, or unreadable */
    skipped: number;
}

/**
 * One name the station says differently from how it is written
 * generated from [Pronunciation](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface Pronunciation {
    id: string;
    /** What appears in a script. Matched case-insensitively, and whole words only */
    written: string;
    /** What the engine is handed instead, untouched. EMPTY is meaningful: it drops the words, which is the honest reading for a marker that got into a title and is not a word */
    spoken: string;
    /** `active` is said. `suggested` is proposed and says nothing yet. `rejected` outlives the pass that proposed it, or the same article proposes it again forever */
    state: 'active' | 'suggested' | 'rejected';
    /** Who says so. `gloss` is a pronunciation key an encyclopaedia article printed for itself */
    origin: 'operator' | 'gloss';
    /** The article. Present on anything an operator did not type */
    sourceUrl?: string;
    /** The sentence that says so, as it stands in the article, which is what the decision is actually made on */
    sourceQuote?: string;
    /** What the article was about */
    subjectKind?: 'track' | 'album' | 'artist';
    subjectId?: string;
    createdAt: string;
}

/**
 * A name and how to say it
 * generated from [PronunciationWrite](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface PronunciationWrite {
    written: string;
    /** Empty drops the words rather than saying them */
    spoken: string;
}

/**
 * Accepting a proposal, turning one down, or taking an entry out of use without losing it
 * generated from [PronunciationStateWrite](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface PronunciationStateWrite {
    state: 'active' | 'suggested' | 'rejected';
}

/**
 * One entry to hear, whether or not the lexicon holds it yet
 * generated from [PronunciationSampleRequest](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface PronunciationSampleRequest {
    /** What is spoken, with this entry applied to it */
    written: string;
    /** How this entry says it. Not empty, unlike a stored entry's: an entry that drops the words has nothing to hear */
    spoken: string;
    /** A station voice name. Absent uses the plugin's own default */
    voice?: string;
}

/**
 * Which part of the lexicon to read
 * generated from [PronunciationQuery](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface PronunciationQuery {
    /** Absent is all of it */
    state?: 'active' | 'suggested' | 'rejected';
}

/**
 * Where in a break a sound may fall. `start` is before the first word, `end` after the last, and
 * `middle` anywhere between two words
 * generated from [PadPlacement](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export type PadPlacement = 'start' | 'middle' | 'end';

/**
 * A sound arriving from the browser, as multipart form parts.
 *
 * Documentation rather than validation: a multipart body reaches the service as the raw parser and
 * the generated client types the body as `FormData`, so nothing checks this shape. It says what to
 * send
 * generated from [PadUpload](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface PadUpload {
    /** The audio itself. mp3, wav, ogg, flac or m4a, and at most 25 MB */
    file: Blob;
    /** The directory it is filed under, which is also the set it joins. A new name makes both */
    board: string;
    /** What a script will write. Derived from the filename when absent, and the FILE is named after this either way */
    name?: string;
    /** What the console calls it. Derived from the filename when absent */
    label?: string;
}

/**
 * A sound the station is being told to go and get.
 *
 * The operator names the address, so this is them choosing a file exactly as dropping one in the
 * library is. Nothing inspects what comes back and nothing records a claim about its licence -- see
 * `docs/internals/render.md` under "Pads", whose line is redistribution rather than use
 * generated from [PadFetch](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface PadFetch {
    /** Where the audio is. Followed once, bounded, and refused unless what comes back is a format the station serves */
    url: string;
    /** The directory it is filed under, which is also the set it joins */
    board: string;
    /** What a script will write. Derived from the address when absent */
    name?: string;
    label?: string;
}

/**
 * A named collection of pads: what a presenter is actually handed.
 *
 * One library, cut as many ways as an operator likes. `personas.soundboard` holds the `key`, so
 * renaming a set unpoints every persona naming it — which is why `personas` says who those are
 * generated from [PadSet](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface PadSet {
    id: string;
    /** The slug a persona names. A directory in the pad library makes one of these */
    key: string;
    label: string;
    position: number;
    /** How many sounds are on it. Zero is ordinary: it is what a set looks like before anybody drops a file */
    pads: number;
    /** Who is pointed at it, so a rename or a delete can say what it is about to unpoint */
    personas: string[];
}

export interface PadSetInput {
    /** The slug a persona names. A directory in the pad library makes one of these */
    key: string;
    label: string;
    position: number;
}

/**
 * A set an operator is naming, or renaming
 * generated from [PadSetWrite](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface PadSetWrite {
    key: string;
    label: string;
    position?: number;
}

/**
 * Which pad, and whether it is on the set
 * generated from [PadSetMembership](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface PadSetMembership {
    padId: string;
    on: boolean;
}

/**
 * Turning a pad down, or putting one back
 * generated from [PadState](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface PadState {
    state: 'active' | 'rejected';
}

/**
 * What one pass over the pad library did
 * generated from [PadScanResult](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface PadScanResult {
    /** Audio files seen, whether or not anything changed */
    scanned: number;
    /** Sounds the station did not have before */
    imported: number;
    /** Slots whose file changed under them, which every script naming them now plays */
    replaced: number;
    /** Sounds that reached the library but not their set, because it already answered to their name. In the library and unreachable until somebody says where they go */
    contested: number;
    /** Files passed over: not audio, unreadable, or named something no script could write */
    skipped: number;
}

/**
 * Which copy of a segment's audio. `original` is what the station airs. `share` is a small copy made for a listener to send on, AAC in an .m4a, never aired
 * generated from [SegmentAudioRendition](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export type SegmentAudioRendition = 'original' | 'share';

/**
 * The record a lexicon entry was noticed on, named rather than numbered
 * generated from [LexiconFileSubject](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface LexiconFileSubject {
    kind: 'track' | 'album' | 'artist';
    /** The artist, or the artist of the album or song */
    artist: string;
    /** The album's or the song's title. Absent for an artist */
    name?: string;
}

/**
 * A sound on a rack, by the directory it came from and the name a script writes to hit it
 * generated from [SoundboardFilePad](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface SoundboardFilePad {
    board: string;
    name: string;
}

/**
 * Making a voice on the speech server from the console: a clip or a voicepack uploaded, or a blend of
 * voices the engine has. What can be made is the PLUGIN's to say, per engine, because it is whatever
 * the server takes. See `docs/internals/render.md` under "Making a voice".
 * generated from [EngineVoice](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface EngineVoice {
    /**
     * A voice in the engine's own terms, as a speech plugin's voices table would hold it
     * Which engine, on a plugin that holds several. Absent on one that holds one
     */
    engine?: string;
    /** The engine's own name for it, or a blend expression such as `af_bella(2)+af_sky(1)` */
    voice: string;
}

/**
 * Whether an engine makes a voice from an uploaded file
 * generated from [VoiceMakingClips](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface VoiceMakingClips {
    /** The file types it takes, as bare extensions */
    formats: string[];
}

/**
 * Whether an engine blends voices it already has
 * generated from [VoiceMakingBlends](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface VoiceMakingBlends {
    /** The voices a blend may draw on */
    voices: string[];
    /** True when the server keeps a blend under its name; false when a blend is an expression the voices table holds as written */
    named: boolean;
}

/**
 * A file to make a voice from
 * generated from [VoiceClipUpload](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface VoiceClipUpload {
    /** The clip or voicepack. A type the engine listed in `clips.formats`, at most 25 MB */
    file: Blob;
    /** Which speech plugin's server to make it on */
    pluginId: string;
    /** Which engine, on a plugin that holds several */
    engine?: string;
    /** What the server keeps it under: letters, digits, `-` and `_`, at most 64. A name the server already holds is replaced or kept, as the server does */
    name: string;
    /** A friendlier name, where the server keeps one */
    label?: string;
    /** The words spoken in the clip, for an engine that clones by continuing from them */
    transcript?: string;
}

/**
 * One voice in a blend, and how much of it
 * generated from [VoiceBlendPart](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface VoiceBlendPart {
    voice: string;
    /** Relative to the other parts. The engine normalises them */
    weight: number;
}

/**
 * Everything the station can play that is not a record
 * generated from [SegmentList](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface SegmentList {
    segments: Segment[];
}

/**
 * The voices the station's current speech plugin offers
 * generated from [VoiceList](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface VoiceList {
    voices: Voice[];
    /** Which plugin answered. Absent when nothing can speak */
    pluginId?: string;
    /** Why there are no voices, when there are none */
    reason?: string;
    /** Which readings that plugin can perform right now, out of `hushed` and `frantic`. Absent or empty means none, which is most engines and is not a fault */
    deliveries?: string[];
}

/**
 * One page of what the station has written, newest first
 * generated from [ScriptHistoryQuery](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface ScriptHistoryQuery {
    limit?: number;
    /** Where the previous page ended. Opaque, and a keyset rather than an offset because rows arrive at the head continuously. Pass back whatever `nextBefore` said and nothing else */
    before?: string;
    kind?: string;
    writer?: string;
    outcome?: ScriptOutcome;
    /** Everything ONE character has said. Absent is every character and none */
    personaKey?: string;
    /** Every attempt made for ONE break, which is how a console reaches the words behind an item of the running order. Absent is the whole history */
    segmentId?: string;
}

/**
 * generated from [SegmentSourceList](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface SegmentSourceList {
    sources: SegmentSource[];
}

/**
 * One attempt to write something the station would say, including the ones that came to nothing
 * generated from [ScriptAttempt](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface ScriptAttempt {
    id: string;
    at: DateTime;
    /** What sort of break it was for: `talkbreak`, `welcome`, `news` */
    kind: string;
    /** The binding that produced or declined it */
    writer: string;
    outcome: ScriptOutcome;
    /** Who was presenting, as the persona's own key. Absent means nobody was, which is an ordinary state. Stamped on every attempt including the declined ones, so a character whose model breaks are all being refused is visible rather than hidden behind the floor */
    personaKey?: string;
    label?: string;
    /** The words. Absent for an attempt that produced none */
    script?: string;
    /** How the writer chose to have the words read, `hushed` or `frantic`. Absent for an ordinary reading */
    delivery?: string;
    /** The model that said it, for a writer that used one */
    model?: string;
    /** What the line was rendered from, for a writer working from something an operator can edit */
    source?: string;
    /** Why, for anything that is not `written` */
    reason?: string;
    /** The segment this was for, while it is still known. The row outlives it */
    segmentId?: string;
    previous?: ScriptNeighbour;
    next?: ScriptNeighbour;
    /** How long the attempt took */
    durationMs?: number;
    usage?: ScriptUsage;
    /** The answer before anything read it. Only while `llm.captureWrites` is on */
    raw?: string;
    /** What the writer sent. Only while `llm.captureWrites` is on */
    prompt?: ScriptPromptMessage[];
    /** What the operator thought of it. ABSENT means nobody has said, which `neutral` does not */
    rating?: ScriptRating;
}

export interface ScriptAttemptInput {
    id: string;
    at: DateTime;
    /** What sort of break it was for: `talkbreak`, `welcome`, `news` */
    kind: string;
    /** The binding that produced or declined it */
    writer: string;
    outcome: ScriptOutcome;
    /** Who was presenting, as the persona's own key. Absent means nobody was, which is an ordinary state. Stamped on every attempt including the declined ones, so a character whose model breaks are all being refused is visible rather than hidden behind the floor */
    personaKey?: string;
    label?: string;
    /** The words. Absent for an attempt that produced none */
    script?: string;
    /** How the writer chose to have the words read, `hushed` or `frantic`. Absent for an ordinary reading */
    delivery?: string;
    /** The model that said it, for a writer that used one */
    model?: string;
    /** What the line was rendered from, for a writer working from something an operator can edit */
    source?: string;
    /** Why, for anything that is not `written` */
    reason?: string;
    /** The segment this was for, while it is still known. The row outlives it */
    segmentId?: string;
    previous?: ScriptNeighbour;
    next?: ScriptNeighbour;
    /** How long the attempt took */
    durationMs?: number;
    usage?: ScriptUsage;
    /** The answer before anything read it. Only while `llm.captureWrites` is on */
    raw?: string;
    /** What the writer sent. Only while `llm.captureWrites` is on */
    prompt?: ScriptPromptMessage[];
}

/** Rehydrates every wire-encoded scalar in a ScriptAttempt into its runtime type. Mutates and returns `raw`. */
export function reviveScriptAttempt(raw: ScriptAttempt): ScriptAttempt {
    const __o0 = raw as unknown as Record<string, unknown>;
    __o0['at'] = __dt(__o0['at'], 'ScriptAttempt.at');
    return raw;
}

/**
 * generated from [ScriptRatingInput](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface ScriptRatingInput {
    rating: ScriptRating;
}

/**
 * What each presenter has written lately, and over how long
 * generated from [ScriptHistorySummary](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface ScriptHistorySummary {
    /** The window actually counted, echoed so a console can label the numbers it draws */
    hours: number;
    rows: ScriptHistorySummaryRow[];
}

/**
 * One presenter's writing of one kind of break, and what the operator thought of it
 * generated from [ScriptPerformanceRow](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface ScriptPerformanceRow {
    /** Absent means nobody was presenting, which is an ordinary state rather than a gap in the data */
    personaKey?: string;
    kind: string;
    written: number;
    declined: number;
    failed: number;
    liked: number;
    neutral: number;
    disliked: number;
    /** Most common first */
    declineReasons: ScriptDeclineReason[];
}

/**
 * The station's lexicon, oldest first
 * generated from [PronunciationList](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface PronunciationList {
    pronunciations: Pronunciation[];
}

/**
 * One sound on a soundboard, as the console draws it.
 *
 * `name` is what a script writes to hit it and `label` is what a person reads: two columns rather
 * than one, because a token for a model and prose for an operator are different things and the
 * filename produces both
 * generated from [Pad](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface Pad {
    id: string;
    /** Which directory it arrived in. Provenance: what reaches it is a set */
    board: string;
    /** The keys of the sets it is on. Empty means it is in the library and nothing can hit it */
    sets: string[];
    /** What a script writes: `[sfx:airhorn]` */
    name: string;
    label: string;
    durationMs?: number;
    /** How loud it came out, once something measured it. Absent on a station with no analyzer, which is ordinary */
    loudnessLufs?: number;
    /** Who put the file there: `library` for one the operator dropped in, `upload` or `url` for one the console wrote. It decides whether the console may delete it */
    source: string;
    /** The file in the library directory it was imported from, so the console can say where it came from */
    sourcePath?: string;
    /** When it was last hit. Absent for one nothing has reached for yet */
    lastUsedAt?: DateTime;
    state: 'active' | 'rejected';
    /** Where in a break it may land: before the first word, between two, or after the last. Every pad starts with all three */
    placements: PadPlacement[];
    /** When to reach for it, in the operator's words ("right after a punchline"). Shown to the presenter beside the sound; the station's own writers leave a cued pad alone */
    cue?: string;
}

export interface PadInput {
    /** Which directory it arrived in. Provenance: what reaches it is a set */
    board: string;
    /** What a script writes: `[sfx:airhorn]` */
    name: string;
    label: string;
    durationMs?: number;
    /** How loud it came out, once something measured it. Absent on a station with no analyzer, which is ordinary */
    loudnessLufs?: number;
    /** The file in the library directory it was imported from, so the console can say where it came from */
    sourcePath?: string;
    /** When it was last hit. Absent for one nothing has reached for yet */
    lastUsedAt?: DateTime;
    state: 'active' | 'rejected';
    /** Where in a break it may land: before the first word, between two, or after the last. Every pad starts with all three */
    placements: PadPlacement[];
    /** When to reach for it, in the operator's words ("right after a punchline"). Shown to the presenter beside the sound; the station's own writers leave a cued pad alone */
    cue?: string;
}

/** Rehydrates every wire-encoded scalar in a Pad into its runtime type. Mutates and returns `raw`. */
export function revivePad(raw: Pad): Pad {
    const __o0 = raw as unknown as Record<string, unknown>;
    if (__o0['lastUsedAt'] != null) {
        __o0['lastUsedAt'] = __dt(__o0['lastUsedAt'], 'Pad.lastUsedAt');
    }
    return raw;
}

/**
 * Where and when a pad may be hit, written together because the console edits them together
 * generated from [PadUse](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface PadUse {
    /** At least one: a sound that may go nowhere is a sound turned down, which is what `PadState` is for */
    placements: PadPlacement[];
    /** Absent clears it, so the pad is fair game wherever its placements allow */
    cue?: string;
}

/**
 * generated from [SegmentAudioQuery](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface SegmentAudioQuery {
    /** A purpose the station interprets rather than a format the caller picks, so what `share` means can change without any caller changing */
    rendition?: SegmentAudioRendition;
}

/**
 * One name the station says differently, as a file carries it: no id, and its record by name rather than by id
 * generated from [LexiconFileEntry](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface LexiconFileEntry {
    /** What appears in a script */
    written: string;
    /** What the engine is handed instead. Empty drops the words */
    spoken: string;
    /** Said, or turned down. An import adds a said one as a proposal, so it says nothing here until accepted */
    state: 'active' | 'rejected';
    /** Who says so */
    origin: 'operator' | 'gloss';
    /** The article, for one an operator did not type */
    sourceUrl?: string;
    /** The sentence in the article that says so */
    sourceQuote?: string;
    /** The record the article was about, when there was one */
    subject?: LexiconFileSubject;
}

/**
 * One rack, and the sounds on it
 * generated from [SoundboardFileSet](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface SoundboardFileSet {
    /** The slug a character names to be handed this rack */
    key: string;
    label: string;
    pads: SoundboardFilePad[];
}

/**
 * A voice the server now has
 * generated from [VoiceMade](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface VoiceMade {
    pluginId: string;
    /** What to put in a row of the plugin's voices table, and what to audition */
    voice: EngineVoice;
    /** Anything the operator should know about how it went */
    note?: string;
}

/**
 * An engine voice to hear before any station voice is mapped onto it
 * generated from [VoiceAuditionRequest](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface VoiceAuditionRequest {
    pluginId: string;
    voice: EngineVoice;
    /** What to say. Absent says the station's own sample line */
    text?: string;
}

/**
 * What one engine can make a voice from right now
 * generated from [VoiceMakingEngine](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface VoiceMakingEngine {
    /** Which engine, on a plugin that holds several */
    engine?: string;
    /** What the console calls it */
    label: string;
    /** Absent when it takes no uploads */
    clips?: VoiceMakingClips;
    /** Absent when it cannot blend */
    blends?: VoiceMakingBlends;
}

/**
 * A blend to make
 * generated from [VoiceBlendRequest](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface VoiceBlendRequest {
    pluginId: string;
    engine?: string;
    /** What the server keeps it under, where it keeps blends by name. Ignored by an engine whose blend is an expression */
    name: string;
    label?: string;
    parts: VoiceBlendPart[];
}

/**
 * generated from [ScriptHistoryPage](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface ScriptHistoryPage {
    attempts: ScriptAttempt[];
    /** The cursor for the page after this one, absent once the history has been read to its end */
    nextBefore?: string;
}

export interface ScriptHistoryPageInput {
    attempts: ScriptAttemptInput[];
    /** The cursor for the page after this one, absent once the history has been read to its end */
    nextBefore?: string;
}

/** Rehydrates every wire-encoded scalar in a ScriptHistoryPage into its runtime type. Mutates and returns `raw`. */
export function reviveScriptHistoryPage(raw: ScriptHistoryPage): ScriptHistoryPage {
    const __o0 = raw as unknown as Record<string, unknown>;
    {
        const __a1 = __o0['attempts'] as unknown[];
        for (let __i2 = 0; __i2 < __a1.length; __i2++) {
            reviveScriptAttempt(__a1[__i2] as never);
        }
    }
    return raw;
}

/**
 * How each presenter's breaks are doing, by the checks and by the operator
 * generated from [ScriptPerformance](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface ScriptPerformance {
    /** The window actually read, echoed so a console can label what it draws */
    days: number;
    rows: ScriptPerformanceRow[];
}

/**
 * Every sound the station holds, and the sets over it
 * generated from [PadList](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface PadList {
    pads: Pad[];
    sets: PadSet[];
}

export interface PadListInput {
    pads: PadInput[];
    sets: PadSetInput[];
}

/** Rehydrates every wire-encoded scalar in a PadList into its runtime type. Mutates and returns `raw`. */
export function revivePadList(raw: PadList): PadList {
    const __o0 = raw as unknown as Record<string, unknown>;
    {
        const __a1 = __o0['pads'] as unknown[];
        for (let __i2 = 0; __i2 < __a1.length; __i2++) {
            revivePad(__a1[__i2] as never);
        }
    }
    return raw;
}

/**
 * The station's lexicon as a file, to keep or to take to another station. Holds what an operator wrote,
 * accepted or turned down, and never a proposal nobody has decided on
 * generated from [LexiconFile](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface LexiconFile {
    /** Says the file is a lexicon */
    format: 'deadair.lexicon';
    /** The version of the document's shape. This station reads version 1 */
    version: number;
    entries: LexiconFileEntry[];
}

/**
 * The station's soundboards as a file: each rack and which sounds are on it, to keep or to take to
 * another station. The sounds themselves are audio files and are not in it; a sound is named by the
 * directory it came from and its name, which is how the station that receives it finds its own copy
 * generated from [SoundboardFile](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface SoundboardFile {
    /** Says the file is a soundboards file */
    format: 'deadair.soundboards';
    /** The version of the document's shape. This station reads version 1 */
    version: number;
    sets: SoundboardFileSet[];
}

/**
 * One speech plugin, and what it can make
 * generated from [VoiceMakingPlugin](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface VoiceMakingPlugin {
    pluginId: string;
    /** The plugin's own name, for the console */
    name: string;
    /** Whether it is the plugin the station speaks with */
    speaking: boolean;
    /** Empty when its server can make nothing right now */
    engines: VoiceMakingEngine[];
}

/**
 * Every speech plugin that can make a voice, and what from
 * generated from [VoiceMaking](../../../../../apps/api/data/contracts/render/render.types.ck)
 */
export interface VoiceMaking {
    /** Only plugins that implement making a voice at all. Empty is the ordinary answer */
    plugins: VoiceMakingPlugin[];
}
