import { z } from 'zod';
import { DateTime } from 'luxon';

const _ZodBinary = z.custom<Buffer>(val => Buffer.isBuffer(val), { error: 'Must be binary data' });
const _ZodDatetime = z.preprocess(
    val => (typeof val === 'string' ? DateTime.fromISO(val) : val),
    z.custom<DateTime>(val => val instanceof DateTime && val.isValid, { message: 'Must be in ISO 8601 format' }),
);

/**
 * One thing the station can play that is not a record
 * generated from [Segment](../../../../data/contracts/render/render.types.ck)
 */
export const Segment = z.strictObject({
    id: z.string().min(1).max(100),
    kind: z.string().min(1).max(50).describe('What sort of element it is: `ident`, `stinger`, `talkbreak`, `news`'),
    state: z
        .enum(['planned', 'writing', 'written', 'rendering', 'ready', 'failed'])
        .describe('One state per stage of making it. Only `ready` can go on air; the station skips anything else rather than waiting for it'),
    label: z.string().min(1).max(400).describe('What the console calls it, and what the mount is labelled with while it airs'),
    source: z.string().min(1).max(50).describe('Who made it: `library` for a file dropped into the inbox'),
    playable: z.preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean()).describe('Whether there is audio behind it yet'),
    script: z.string().max(20000).optional().describe('The words, for anything that speaks. Absent for an imported recording'),
    spokenScript: z
        .string()
        .max(20000)
        .optional()
        .describe(
            "The words as the speech engine was handed them: symbols said, years read as a person reads them, the station's pronunciation list applied. Absent until something has spoken it",
        ),
    sourcePath: z
        .string()
        .max(1000)
        .optional()
        .describe('The file in the inbox this came from. The bytes were copied, so emptying the inbox does not take it off the air'),
    durationMs: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .optional()
        .describe('How long it runs. A display value: the player measures the audio itself'),
    error: z.string().max(2000).optional().describe('Why it is `failed`'),
    voice: z
        .string()
        .max(100)
        .optional()
        .describe("The station's own name for the voice this is said in, e.g. `host`. Absent means the speech plugin's default"),
    delivery: z
        .string()
        .max(50)
        .optional()
        .describe("How the words are read: `hushed` or `frantic`. Absent is the voice's own ordinary reading, which is nearly every segment"),
    slotIds: z
        .array(z.uuid())
        .optional()
        .describe(
            'The shows this recording is for, as schedule slot ids. Absent or empty with no `personaIds` is every show. Only a recording an operator gave the station is ever scoped',
        ),
    personaIds: z
        .array(z.uuid())
        .optional()
        .describe(
            'The presenters this recording is for, whichever show they are on. A recording airs on a show when either list names what is on air',
        ),
});
export type Segment = z.infer<typeof Segment>;

/**
 * Which shows and presenters a recording is for. Both empty is every show
 * generated from [SegmentScope](../../../../data/contracts/render/render.types.ck)
 */
export const SegmentScope = z.strictObject({
    slotIds: z.array(z.uuid()).max(200).describe('Schedule slot ids: the recording airs while one of these shows is on, whoever presents it'),
    personaIds: z.array(z.uuid()).max(200).describe('Persona ids: the recording airs while one of these presenters is on, whichever show it is'),
});
export type SegmentScope = z.infer<typeof SegmentScope>;

/**
 * Something for the station to say, before anything has said it
 * generated from [SegmentCreate](../../../../data/contracts/render/render.types.ck)
 */
export const SegmentCreate = z.strictObject({
    label: z.string().min(1).max(400).describe('What the console calls it, and what the mount is labelled with while it airs'),
    script: z.string().min(1).max(20000).describe('The words to say'),
    kind: z.string().min(1).max(50).optional().describe('What sort of element it is. Defaults to `talkbreak`'),
    voice: z.string().max(100).optional().describe('A station voice name the speech plugin knows how to map. Absent uses its default'),
    delivery: z
        .string()
        .max(50)
        .optional()
        .describe(
            "How to read the words: `hushed` or `frantic`, and refused otherwise. Absent is the voice's own ordinary reading. Dropped at render time by an engine that cannot perform it",
        ),
});
export type SegmentCreate = z.infer<typeof SegmentCreate>;

/**
 * A recording arriving from the browser, as multipart form parts.
 *
 * Documentation rather than validation: a multipart body reaches the service as the raw parser and
 * the generated client types the body as `FormData`, so nothing checks this shape. It says what to
 * send
 * generated from [SegmentUpload](../../../../data/contracts/render/render.types.ck)
 */
export const SegmentUpload = z.strictObject({
    file: _ZodBinary.describe('The audio itself. mp3, wav, ogg, flac or m4a, and at most 50 MB'),
    kind: z
        .string()
        .min(1)
        .max(50)
        .describe(
            'What sort of element it is, which is also the directory it is filed under. A kind nothing else uses becomes a bookable band on the format clock',
        ),
    label: z
        .string()
        .min(1)
        .max(400)
        .optional()
        .describe('What the console calls it, and what the mount is labelled with while it airs. Derived from the filename when absent'),
});
export type SegmentUpload = z.infer<typeof SegmentUpload>;

/**
 * A voice the station can be asked to speak in
 * generated from [Voice](../../../../data/contracts/render/render.types.ck)
 */
export const Voice = z.strictObject({
    id: z.string().max(100).describe("What to pass as a segment's `voice`. Empty means the plugin's own default"),
    label: z.string().min(1).max(200).describe('What the console calls it'),
    description: z.string().max(500).optional().describe('What it sounds like, or what it maps to on the engine'),
});
export type Voice = z.infer<typeof Voice>;

/**
 * Whether there are words, and if not, which way it went wrong
 * generated from [ScriptOutcome](../../../../data/contracts/render/render.types.ck)
 */
export const ScriptOutcome = z.enum(['written', 'declined', 'failed']);
export type ScriptOutcome = z.infer<typeof ScriptOutcome>;

/**
 * A record a writer was told about, kept as it was told
 * generated from [ScriptNeighbour](../../../../data/contracts/render/render.types.ck)
 */
export const ScriptNeighbour = z.strictObject({
    title: z.string().min(1).max(500),
    artist: z.string().min(1).max(500),
    facts: z
        .array(z.string().max(1000))
        .optional()
        .describe(
            'What it was shown about the record. A break that said nothing interesting and one that was TOLD nothing interesting read the same from the script alone',
        ),
});
export type ScriptNeighbour = z.infer<typeof ScriptNeighbour>;

/**
 * What the provider said the attempt cost, when it said anything
 * generated from [ScriptUsage](../../../../data/contracts/render/render.types.ck)
 */
export const ScriptUsage = z.strictObject({
    inputTokens: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)).optional(),
    outputTokens: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)).optional(),
    totalTokens: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)).optional(),
});
export type ScriptUsage = z.infer<typeof ScriptUsage>;

/**
 * One turn of the conversation a writer sent
 * generated from [ScriptPromptMessage](../../../../data/contracts/render/render.types.ck)
 */
export const ScriptPromptMessage = z.strictObject({
    role: z.string().min(1).max(50),
    content: z.string().max(100000),
});
export type ScriptPromptMessage = z.infer<typeof ScriptPromptMessage>;

/**
 * One stored fact a written break was handed, as it stood when the break was written
 * generated from [SegmentSource](../../../../data/contracts/render/render.types.ck)
 */
export const SegmentSource = z.strictObject({
    claim: z.string().min(1).max(500).describe('The sentence the writer was handed'),
    sourceUrl: z.string().min(1).max(2000).describe('Where a person checks it'),
    sourceQuote: z.string().min(1).max(2000).describe('The words there that state it'),
    sourceProvider: z.string().min(1).max(200).describe('The plugin that fetched the page'),
    told: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .describe(
            "Whether the break's words said it, as the station read them back. Never the model's own account, and a fact the read-back could not judge counts as not said",
        ),
});
export type SegmentSource = z.infer<typeof SegmentSource>;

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
 * generated from [ScriptRating](../../../../data/contracts/render/render.types.ck)
 */
export const ScriptRating = z.enum(['liked', 'neutral', 'disliked']);
export type ScriptRating = z.infer<typeof ScriptRating>;

/**
 * Words to hear before anything has aired them
 * generated from [SpeechPreviewRequest](../../../../data/contracts/render/render.types.ck)
 */
export const SpeechPreviewRequest = z.strictObject({
    text: z
        .string()
        .min(1)
        .max(2000)
        .describe(
            "What to say. Far under a segment's 20000 because this is one break heard once, and the cap is what bounds a cache keyed on the words themselves",
        ),
    voice: z.string().max(100).optional().describe("A station voice name, as a segment's `voice`. Absent uses the plugin's own default"),
    delivery: z
        .string()
        .max(50)
        .optional()
        .describe(
            "How to read it, as a segment's `delivery`: `hushed` or `frantic`, and refused otherwise. Absent is the voice's own ordinary reading",
        ),
    soundboard: z
        .string()
        .max(200)
        .optional()
        .describe(
            "The board a `[sfx:name]` in the text is played from, as a character's `soundboard`. Absent, or a hit the board does not hold, and the hit is left out and only the words are spoken",
        ),
});
export type SpeechPreviewRequest = z.infer<typeof SpeechPreviewRequest>;

/**
 * The window the counts cover
 * generated from [ScriptHistorySummaryQuery](../../../../data/contracts/render/render.types.ck)
 */
export const ScriptHistorySummaryQuery = z.strictObject({
    hours: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1).max(168))
        .optional()
        .describe(
            'How far back to count. Defaults to 24, and a week at most, because past that the nightly sweep may already have taken the rows and the count would quietly be of what survived rather than of what happened',
        ),
});
export type ScriptHistorySummaryQuery = z.infer<typeof ScriptHistorySummaryQuery>;

/**
 * One presenter's attempts in the window
 * generated from [ScriptHistorySummaryRow](../../../../data/contracts/render/render.types.ck)
 */
export const ScriptHistorySummaryRow = z.strictObject({
    personaKey: z
        .string()
        .max(100)
        .optional()
        .describe('Absent means nobody was presenting, which is an ordinary state rather than a gap in the data'),
    written: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
    declined: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('A decline is the writer registry working: the model had nothing to say and the floor covered for it'),
    failed: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
});
export type ScriptHistorySummaryRow = z.infer<typeof ScriptHistorySummaryRow>;

/**
 * The window the figures cover
 * generated from [ScriptPerformanceQuery](../../../../data/contracts/render/render.types.ck)
 */
export const ScriptPerformanceQuery = z.strictObject({
    days: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1).max(365))
        .optional()
        .describe(
            'How far back to read. Defaults to 30. The nightly sweep decides how far back there is anything to read, and ratings go with the rows they rate',
        ),
});
export type ScriptPerformanceQuery = z.infer<typeof ScriptPerformanceQuery>;

/**
 * One reason a writer's answer was refused
 * generated from [ScriptDeclineReason](../../../../data/contracts/render/render.types.ck)
 */
export const ScriptDeclineReason = z.strictObject({
    reason: z.string().max(2000).describe("The station's own sentence for the fault, without any wording it quoted"),
    count: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
});
export type ScriptDeclineReason = z.infer<typeof ScriptDeclineReason>;

/**
 * What one pass over the inbox did
 * generated from [SegmentScanResult](../../../../data/contracts/render/render.types.ck)
 */
export const SegmentScanResult = z.strictObject({
    scanned: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('Audio files seen, whether or not they were already known'),
    imported: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('Segments the station did not have before this pass'),
    skipped: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('Files passed over: not audio it can serve, or unreadable'),
});
export type SegmentScanResult = z.infer<typeof SegmentScanResult>;

/**
 * One name the station says differently from how it is written
 * generated from [Pronunciation](../../../../data/contracts/render/render.types.ck)
 */
export const Pronunciation = z.strictObject({
    id: z.string().min(1).max(100),
    written: z.string().min(1).max(200).describe('What appears in a script. Matched case-insensitively, and whole words only'),
    spoken: z
        .string()
        .max(400)
        .describe(
            'What the engine is handed instead, untouched. EMPTY is meaningful: it drops the words, which is the honest reading for a marker that got into a title and is not a word',
        ),
    state: z
        .enum(['active', 'suggested', 'rejected'])
        .describe(
            '`active` is said. `suggested` is proposed and says nothing yet. `rejected` outlives the pass that proposed it, or the same article proposes it again forever',
        ),
    origin: z.enum(['operator', 'gloss']).describe('Who says so. `gloss` is a pronunciation key an encyclopaedia article printed for itself'),
    sourceUrl: z.string().max(2000).optional().describe('The article. Present on anything an operator did not type'),
    sourceQuote: z
        .string()
        .max(2000)
        .optional()
        .describe('The sentence that says so, as it stands in the article, which is what the decision is actually made on'),
    subjectKind: z.enum(['track', 'album', 'artist']).optional().describe('What the article was about'),
    subjectId: z.string().max(100).optional(),
    createdAt: z.string().min(1).max(40),
});
export type Pronunciation = z.infer<typeof Pronunciation>;

/**
 * A name and how to say it
 * generated from [PronunciationWrite](../../../../data/contracts/render/render.types.ck)
 */
export const PronunciationWrite = z.strictObject({
    written: z.string().min(1).max(200),
    spoken: z.string().max(400).describe('Empty drops the words rather than saying them'),
});
export type PronunciationWrite = z.infer<typeof PronunciationWrite>;

/**
 * Accepting a proposal, turning one down, or taking an entry out of use without losing it
 * generated from [PronunciationStateWrite](../../../../data/contracts/render/render.types.ck)
 */
export const PronunciationStateWrite = z.strictObject({
    state: z.enum(['active', 'suggested', 'rejected']),
});
export type PronunciationStateWrite = z.infer<typeof PronunciationStateWrite>;

/**
 * One entry to hear, whether or not the lexicon holds it yet
 * generated from [PronunciationSampleRequest](../../../../data/contracts/render/render.types.ck)
 */
export const PronunciationSampleRequest = z.strictObject({
    written: z.string().min(1).max(200).describe('What is spoken, with this entry applied to it'),
    spoken: z
        .string()
        .min(1)
        .max(400)
        .describe("How this entry says it. Not empty, unlike a stored entry's: an entry that drops the words has nothing to hear"),
    voice: z.string().max(100).optional().describe("A station voice name. Absent uses the plugin's own default"),
});
export type PronunciationSampleRequest = z.infer<typeof PronunciationSampleRequest>;

/**
 * Which part of the lexicon to read
 * generated from [PronunciationQuery](../../../../data/contracts/render/render.types.ck)
 */
export const PronunciationQuery = z.strictObject({
    state: z.enum(['active', 'suggested', 'rejected']).optional().describe('Absent is all of it'),
});
export type PronunciationQuery = z.infer<typeof PronunciationQuery>;

/**
 * Where in a break a sound may fall. `start` is before the first word, `end` after the last, and
 * `middle` anywhere between two words
 * generated from [PadPlacement](../../../../data/contracts/render/render.types.ck)
 */
export const PadPlacement = z.enum(['start', 'middle', 'end']);
export type PadPlacement = z.infer<typeof PadPlacement>;

/**
 * A sound arriving from the browser, as multipart form parts.
 *
 * Documentation rather than validation: a multipart body reaches the service as the raw parser and
 * the generated client types the body as `FormData`, so nothing checks this shape. It says what to
 * send
 * generated from [PadUpload](../../../../data/contracts/render/render.types.ck)
 */
export const PadUpload = z.strictObject({
    file: _ZodBinary.describe('The audio itself. mp3, wav, ogg, flac or m4a, and at most 25 MB'),
    board: z.string().min(1).max(200).describe('The directory it is filed under, which is also the set it joins. A new name makes both'),
    name: z
        .string()
        .min(1)
        .max(200)
        .optional()
        .describe('What a script will write. Derived from the filename when absent, and the FILE is named after this either way'),
    label: z.string().min(1).max(200).optional().describe('What the console calls it. Derived from the filename when absent'),
});
export type PadUpload = z.infer<typeof PadUpload>;

/**
 * A sound the station is being told to go and get.
 *
 * The operator names the address, so this is them choosing a file exactly as dropping one in the
 * library is. Nothing inspects what comes back and nothing records a claim about its licence -- see
 * `docs/internals/render.md` under "Pads", whose line is redistribution rather than use
 * generated from [PadFetch](../../../../data/contracts/render/render.types.ck)
 */
export const PadFetch = z.strictObject({
    url: z.url().describe('Where the audio is. Followed once, bounded, and refused unless what comes back is a format the station serves'),
    board: z.string().min(1).max(200).describe('The directory it is filed under, which is also the set it joins'),
    name: z.string().min(1).max(200).optional().describe('What a script will write. Derived from the address when absent'),
    label: z.string().min(1).max(200).optional(),
});
export type PadFetch = z.infer<typeof PadFetch>;

/**
 * A named collection of pads: what a presenter is actually handed.
 *
 * One library, cut as many ways as an operator likes. `personas.soundboard` holds the `key`, so
 * renaming a set unpoints every persona naming it — which is why `personas` says who those are
 * generated from [PadSet](../../../../data/contracts/render/render.types.ck)
 */
export const PadSet = z.strictObject({
    id: z.uuid(),
    key: z.string().min(1).max(200).describe('The slug a persona names. A directory in the pad library makes one of these'),
    label: z.string().min(1).max(200),
    position: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
    pads: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('How many sounds are on it. Zero is ordinary: it is what a set looks like before anybody drops a file'),
    personas: z.array(z.string().min(1).max(200)).describe('Who is pointed at it, so a rename or a delete can say what it is about to unpoint'),
});
export type PadSet = z.infer<typeof PadSet>;

export const PadSetInput = z.strictObject({
    key: z.string().min(1).max(200).describe('The slug a persona names. A directory in the pad library makes one of these'),
    label: z.string().min(1).max(200),
    position: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
});
export type PadSetInput = z.infer<typeof PadSetInput>;

/**
 * A set an operator is naming, or renaming
 * generated from [PadSetWrite](../../../../data/contracts/render/render.types.ck)
 */
export const PadSetWrite = z.strictObject({
    key: z.string().min(1).max(200),
    label: z.string().min(1).max(200),
    position: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)).optional(),
});
export type PadSetWrite = z.infer<typeof PadSetWrite>;

/**
 * Which pad, and whether it is on the set
 * generated from [PadSetMembership](../../../../data/contracts/render/render.types.ck)
 */
export const PadSetMembership = z.strictObject({
    padId: z.uuid(),
    on: z.preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean()),
});
export type PadSetMembership = z.infer<typeof PadSetMembership>;

/**
 * Turning a pad down, or putting one back
 * generated from [PadState](../../../../data/contracts/render/render.types.ck)
 */
export const PadState = z.strictObject({
    state: z.enum(['active', 'rejected']),
});
export type PadState = z.infer<typeof PadState>;

/**
 * What one pass over the pad library did
 * generated from [PadScanResult](../../../../data/contracts/render/render.types.ck)
 */
export const PadScanResult = z.strictObject({
    scanned: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('Audio files seen, whether or not anything changed'),
    imported: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('Sounds the station did not have before'),
    replaced: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('Slots whose file changed under them, which every script naming them now plays'),
    contested: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe(
            'Sounds that reached the library but not their set, because it already answered to their name. In the library and unreachable until somebody says where they go',
        ),
    skipped: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('Files passed over: not audio, unreadable, or named something no script could write'),
});
export type PadScanResult = z.infer<typeof PadScanResult>;

/**
 * Which copy of a segment's audio. `original` is what the station airs. `share` is a small copy made for a listener to send on, AAC in an .m4a, never aired
 * generated from [SegmentAudioRendition](../../../../data/contracts/render/render.types.ck)
 */
export const SegmentAudioRendition = z.enum(['original', 'share']);
export type SegmentAudioRendition = z.infer<typeof SegmentAudioRendition>;

/**
 * The record a lexicon entry was noticed on, named rather than numbered
 * generated from [LexiconFileSubject](../../../../data/contracts/render/render.types.ck)
 */
export const LexiconFileSubject = z.strictObject({
    kind: z.enum(['track', 'album', 'artist']),
    artist: z.string().min(1).max(1000).describe('The artist, or the artist of the album or song'),
    name: z.string().min(1).max(1000).optional().describe("The album's or the song's title. Absent for an artist"),
});
export type LexiconFileSubject = z.infer<typeof LexiconFileSubject>;

/**
 * A sound on a rack, by the directory it came from and the name a script writes to hit it
 * generated from [SoundboardFilePad](../../../../data/contracts/render/render.types.ck)
 */
export const SoundboardFilePad = z.strictObject({
    board: z.string().min(1).max(200),
    name: z.string().min(1).max(200),
});
export type SoundboardFilePad = z.infer<typeof SoundboardFilePad>;

/**
 * Making a voice on the speech server from the console: a clip or a voicepack uploaded, or a blend of
 * voices the engine has. What can be made is the PLUGIN's to say, per engine, because it is whatever
 * the server takes. See `docs/internals/render.md` under "Making a voice".
 * generated from [EngineVoice](../../../../data/contracts/render/render.types.ck)
 */
export const EngineVoice = z.strictObject({
    engine: z
        .string()
        .min(1)
        .max(100)
        .optional()
        .describe(
            "A voice in the engine's own terms, as a speech plugin's voices table would hold it\nWhich engine, on a plugin that holds several. Absent on one that holds one",
        ),
    voice: z.string().min(1).max(500).describe("The engine's own name for it, or a blend expression such as `af_bella(2)+af_sky(1)`"),
});
export type EngineVoice = z.infer<typeof EngineVoice>;

/**
 * Whether an engine makes a voice from an uploaded file
 * generated from [VoiceMakingClips](../../../../data/contracts/render/render.types.ck)
 */
export const VoiceMakingClips = z.strictObject({
    formats: z.array(z.string().min(1).max(20)).describe('The file types it takes, as bare extensions'),
});
export type VoiceMakingClips = z.infer<typeof VoiceMakingClips>;

/**
 * Whether an engine blends voices it already has
 * generated from [VoiceMakingBlends](../../../../data/contracts/render/render.types.ck)
 */
export const VoiceMakingBlends = z.strictObject({
    voices: z.array(z.string().min(1).max(200)).describe('The voices a blend may draw on'),
    named: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .describe('True when the server keeps a blend under its name; false when a blend is an expression the voices table holds as written'),
});
export type VoiceMakingBlends = z.infer<typeof VoiceMakingBlends>;

/**
 * A file to make a voice from
 * generated from [VoiceClipUpload](../../../../data/contracts/render/render.types.ck)
 */
export const VoiceClipUpload = z.strictObject({
    file: _ZodBinary.describe('The clip or voicepack. A type the engine listed in `clips.formats`, at most 25 MB'),
    pluginId: z.string().min(1).max(200).describe("Which speech plugin's server to make it on"),
    engine: z.string().min(1).max(100).optional().describe('Which engine, on a plugin that holds several'),
    name: z
        .string()
        .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/)
        .describe(
            'What the server keeps it under: letters, digits, `-` and `_`, at most 64. A name the server already holds is replaced or kept, as the server does',
        ),
    label: z.string().min(1).max(200).optional().describe('A friendlier name, where the server keeps one'),
    transcript: z.string().min(1).max(2000).optional().describe('The words spoken in the clip, for an engine that clones by continuing from them'),
});
export type VoiceClipUpload = z.infer<typeof VoiceClipUpload>;

/**
 * One voice in a blend, and how much of it
 * generated from [VoiceBlendPart](../../../../data/contracts/render/render.types.ck)
 */
export const VoiceBlendPart = z.strictObject({
    voice: z.string().min(1).max(200),
    weight: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().min(0.01).max(100))
        .describe('Relative to the other parts. The engine normalises them'),
});
export type VoiceBlendPart = z.infer<typeof VoiceBlendPart>;

/**
 * Everything the station can play that is not a record
 * generated from [SegmentList](../../../../data/contracts/render/render.types.ck)
 */
export const SegmentList = z.strictObject({
    segments: z.array(Segment),
});
export type SegmentList = z.infer<typeof SegmentList>;

/**
 * The voices the station's current speech plugin offers
 * generated from [VoiceList](../../../../data/contracts/render/render.types.ck)
 */
export const VoiceList = z.strictObject({
    voices: z.array(Voice),
    pluginId: z.string().max(200).optional().describe('Which plugin answered. Absent when nothing can speak'),
    reason: z.string().max(500).optional().describe('Why there are no voices, when there are none'),
    deliveries: z
        .array(z.string().max(50))
        .optional()
        .describe(
            'Which readings that plugin can perform right now, out of `hushed` and `frantic`. Absent or empty means none, which is most engines and is not a fault',
        ),
});
export type VoiceList = z.infer<typeof VoiceList>;

/**
 * One page of what the station has written, newest first
 * generated from [ScriptHistoryQuery](../../../../data/contracts/render/render.types.ck)
 */
export const ScriptHistoryQuery = z.strictObject({
    limit: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1).max(200)).optional(),
    before: z
        .string()
        .min(1)
        .max(200)
        .optional()
        .describe(
            'Where the previous page ended. Opaque, and a keyset rather than an offset because rows arrive at the head continuously. Pass back whatever `nextBefore` said and nothing else',
        ),
    kind: z.string().min(1).max(50).optional(),
    writer: z.string().min(1).max(100).optional(),
    outcome: ScriptOutcome.optional(),
    personaKey: z.string().min(1).max(100).optional().describe('Everything ONE character has said. Absent is every character and none'),
    segmentId: z
        .string()
        .min(1)
        .max(100)
        .optional()
        .describe(
            'Every attempt made for ONE break, which is how a console reaches the words behind an item of the running order. Absent is the whole history',
        ),
});
export type ScriptHistoryQuery = z.infer<typeof ScriptHistoryQuery>;

/**
 * generated from [SegmentSourceList](../../../../data/contracts/render/render.types.ck)
 */
export const SegmentSourceList = z.strictObject({
    sources: z.array(SegmentSource),
});
export type SegmentSourceList = z.infer<typeof SegmentSourceList>;

/**
 * One attempt to write something the station would say, including the ones that came to nothing
 * generated from [ScriptAttempt](../../../../data/contracts/render/render.types.ck)
 */
export const ScriptAttempt = z.strictObject({
    id: z.string().min(1).max(100),
    at: _ZodDatetime,
    kind: z.string().min(1).max(50).describe('What sort of break it was for: `talkbreak`, `welcome`, `news`'),
    writer: z.string().min(1).max(100).describe('The binding that produced or declined it'),
    outcome: ScriptOutcome,
    personaKey: z
        .string()
        .max(100)
        .optional()
        .describe(
            "Who was presenting, as the persona's own key. Absent means nobody was, which is an ordinary state. Stamped on every attempt including the declined ones, so a character whose model breaks are all being refused is visible rather than hidden behind the floor",
        ),
    label: z.string().max(400).optional(),
    script: z.string().max(20000).optional().describe('The words. Absent for an attempt that produced none'),
    delivery: z
        .string()
        .max(50)
        .optional()
        .describe('How the writer chose to have the words read, `hushed` or `frantic`. Absent for an ordinary reading'),
    model: z.string().max(200).optional().describe('The model that said it, for a writer that used one'),
    source: z.string().max(200).optional().describe('What the line was rendered from, for a writer working from something an operator can edit'),
    reason: z.string().max(2000).optional().describe('Why, for anything that is not `written`'),
    segmentId: z.string().max(100).optional().describe('The segment this was for, while it is still known. The row outlives it'),
    previous: ScriptNeighbour.optional(),
    next: ScriptNeighbour.optional(),
    durationMs: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .optional()
        .describe('How long the attempt took'),
    usage: ScriptUsage.optional(),
    raw: z.string().max(100000).optional().describe('The answer before anything read it. Only while `llm.captureWrites` is on'),
    prompt: z.array(ScriptPromptMessage).optional().describe('What the writer sent. Only while `llm.captureWrites` is on'),
    rating: ScriptRating.optional().describe('What the operator thought of it. ABSENT means nobody has said, which `neutral` does not'),
});
export type ScriptAttempt = z.infer<typeof ScriptAttempt>;

export const ScriptAttemptInput = z.strictObject({
    id: z.string().min(1).max(100),
    at: _ZodDatetime,
    kind: z.string().min(1).max(50).describe('What sort of break it was for: `talkbreak`, `welcome`, `news`'),
    writer: z.string().min(1).max(100).describe('The binding that produced or declined it'),
    outcome: ScriptOutcome,
    personaKey: z
        .string()
        .max(100)
        .optional()
        .describe(
            "Who was presenting, as the persona's own key. Absent means nobody was, which is an ordinary state. Stamped on every attempt including the declined ones, so a character whose model breaks are all being refused is visible rather than hidden behind the floor",
        ),
    label: z.string().max(400).optional(),
    script: z.string().max(20000).optional().describe('The words. Absent for an attempt that produced none'),
    delivery: z
        .string()
        .max(50)
        .optional()
        .describe('How the writer chose to have the words read, `hushed` or `frantic`. Absent for an ordinary reading'),
    model: z.string().max(200).optional().describe('The model that said it, for a writer that used one'),
    source: z.string().max(200).optional().describe('What the line was rendered from, for a writer working from something an operator can edit'),
    reason: z.string().max(2000).optional().describe('Why, for anything that is not `written`'),
    segmentId: z.string().max(100).optional().describe('The segment this was for, while it is still known. The row outlives it'),
    previous: ScriptNeighbour.optional(),
    next: ScriptNeighbour.optional(),
    durationMs: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .optional()
        .describe('How long the attempt took'),
    usage: ScriptUsage.optional(),
    raw: z.string().max(100000).optional().describe('The answer before anything read it. Only while `llm.captureWrites` is on'),
    prompt: z.array(ScriptPromptMessage).optional().describe('What the writer sent. Only while `llm.captureWrites` is on'),
});
export type ScriptAttemptInput = z.infer<typeof ScriptAttemptInput>;

/**
 * generated from [ScriptRatingInput](../../../../data/contracts/render/render.types.ck)
 */
export const ScriptRatingInput = z.strictObject({
    rating: ScriptRating,
});
export type ScriptRatingInput = z.infer<typeof ScriptRatingInput>;

/**
 * What each presenter has written lately, and over how long
 * generated from [ScriptHistorySummary](../../../../data/contracts/render/render.types.ck)
 */
export const ScriptHistorySummary = z.strictObject({
    hours: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1).max(168))
        .describe('The window actually counted, echoed so a console can label the numbers it draws'),
    rows: z.array(ScriptHistorySummaryRow),
});
export type ScriptHistorySummary = z.infer<typeof ScriptHistorySummary>;

/**
 * One presenter's writing of one kind of break, and what the operator thought of it
 * generated from [ScriptPerformanceRow](../../../../data/contracts/render/render.types.ck)
 */
export const ScriptPerformanceRow = z.strictObject({
    personaKey: z
        .string()
        .max(100)
        .optional()
        .describe('Absent means nobody was presenting, which is an ordinary state rather than a gap in the data'),
    kind: z.string().max(100),
    written: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
    declined: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
    failed: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
    liked: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
    neutral: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
    disliked: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
    declineReasons: z.array(ScriptDeclineReason).describe('Most common first'),
});
export type ScriptPerformanceRow = z.infer<typeof ScriptPerformanceRow>;

/**
 * The station's lexicon, oldest first
 * generated from [PronunciationList](../../../../data/contracts/render/render.types.ck)
 */
export const PronunciationList = z.strictObject({
    pronunciations: z.array(Pronunciation),
});
export type PronunciationList = z.infer<typeof PronunciationList>;

/**
 * One sound on a soundboard, as the console draws it.
 *
 * `name` is what a script writes to hit it and `label` is what a person reads: two columns rather
 * than one, because a token for a model and prose for an operator are different things and the
 * filename produces both
 * generated from [Pad](../../../../data/contracts/render/render.types.ck)
 */
export const Pad = z.strictObject({
    id: z.uuid(),
    board: z.string().min(1).max(200).describe('Which directory it arrived in. Provenance: what reaches it is a set'),
    sets: z.array(z.string().min(1).max(200)).describe('The keys of the sets it is on. Empty means it is in the library and nothing can hit it'),
    name: z.string().min(1).max(200).describe('What a script writes: `[sfx:airhorn]`'),
    label: z.string().min(1).max(200),
    durationMs: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)).optional(),
    loudnessLufs: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number())
        .optional()
        .describe('How loud it came out, once something measured it. Absent on a station with no analyzer, which is ordinary'),
    source: z
        .string()
        .min(1)
        .max(50)
        .describe(
            'Who put the file there: `library` for one the operator dropped in, `upload` or `url` for one the console wrote. It decides whether the console may delete it',
        ),
    sourcePath: z
        .string()
        .max(500)
        .optional()
        .describe('The file in the library directory it was imported from, so the console can say where it came from'),
    lastUsedAt: _ZodDatetime.optional().describe('When it was last hit. Absent for one nothing has reached for yet'),
    state: z.enum(['active', 'rejected']),
    placements: z
        .array(PadPlacement)
        .describe('Where in a break it may land: before the first word, between two, or after the last. Every pad starts with all three'),
    cue: z
        .string()
        .min(1)
        .max(200)
        .optional()
        .describe(
            'When to reach for it, in the operator\'s words ("right after a punchline"). Shown to the presenter beside the sound; the station\'s own writers leave a cued pad alone',
        ),
});
export type Pad = z.infer<typeof Pad>;

export const PadInput = z.strictObject({
    board: z.string().min(1).max(200).describe('Which directory it arrived in. Provenance: what reaches it is a set'),
    name: z.string().min(1).max(200).describe('What a script writes: `[sfx:airhorn]`'),
    label: z.string().min(1).max(200),
    durationMs: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)).optional(),
    loudnessLufs: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number())
        .optional()
        .describe('How loud it came out, once something measured it. Absent on a station with no analyzer, which is ordinary'),
    sourcePath: z
        .string()
        .max(500)
        .optional()
        .describe('The file in the library directory it was imported from, so the console can say where it came from'),
    lastUsedAt: _ZodDatetime.optional().describe('When it was last hit. Absent for one nothing has reached for yet'),
    state: z.enum(['active', 'rejected']),
    placements: z
        .array(PadPlacement)
        .describe('Where in a break it may land: before the first word, between two, or after the last. Every pad starts with all three'),
    cue: z
        .string()
        .min(1)
        .max(200)
        .optional()
        .describe(
            'When to reach for it, in the operator\'s words ("right after a punchline"). Shown to the presenter beside the sound; the station\'s own writers leave a cued pad alone',
        ),
});
export type PadInput = z.infer<typeof PadInput>;

/**
 * Where and when a pad may be hit, written together because the console edits them together
 * generated from [PadUse](../../../../data/contracts/render/render.types.ck)
 */
export const PadUse = z.strictObject({
    placements: z
        .array(PadPlacement)
        .min(1)
        .describe('At least one: a sound that may go nowhere is a sound turned down, which is what `PadState` is for'),
    cue: z.string().min(1).max(200).optional().describe('Absent clears it, so the pad is fair game wherever its placements allow'),
});
export type PadUse = z.infer<typeof PadUse>;

/**
 * generated from [SegmentAudioQuery](../../../../data/contracts/render/render.types.ck)
 */
export const SegmentAudioQuery = z.strictObject({
    rendition: SegmentAudioRendition.default('original').describe(
        'A purpose the station interprets rather than a format the caller picks, so what `share` means can change without any caller changing',
    ),
});
export type SegmentAudioQuery = z.infer<typeof SegmentAudioQuery>;

/**
 * One name the station says differently, as a file carries it: no id, and its record by name rather than by id
 * generated from [LexiconFileEntry](../../../../data/contracts/render/render.types.ck)
 */
export const LexiconFileEntry = z.strictObject({
    written: z.string().min(1).max(200).describe('What appears in a script'),
    spoken: z.string().max(400).describe('What the engine is handed instead. Empty drops the words'),
    state: z
        .enum(['active', 'rejected'])
        .describe('Said, or turned down. An import adds a said one as a proposal, so it says nothing here until accepted'),
    origin: z.enum(['operator', 'gloss']).describe('Who says so'),
    sourceUrl: z.string().max(2000).optional().describe('The article, for one an operator did not type'),
    sourceQuote: z.string().max(2000).optional().describe('The sentence in the article that says so'),
    subject: LexiconFileSubject.optional().describe('The record the article was about, when there was one'),
});
export type LexiconFileEntry = z.infer<typeof LexiconFileEntry>;

/**
 * One rack, and the sounds on it
 * generated from [SoundboardFileSet](../../../../data/contracts/render/render.types.ck)
 */
export const SoundboardFileSet = z.strictObject({
    key: z.string().min(1).max(200).describe('The slug a character names to be handed this rack'),
    label: z.string().min(1).max(200),
    pads: z.array(SoundboardFilePad).max(5000),
});
export type SoundboardFileSet = z.infer<typeof SoundboardFileSet>;

/**
 * A voice the server now has
 * generated from [VoiceMade](../../../../data/contracts/render/render.types.ck)
 */
export const VoiceMade = z.strictObject({
    pluginId: z.string().min(1).max(200),
    voice: EngineVoice.describe("What to put in a row of the plugin's voices table, and what to audition"),
    note: z.string().max(500).optional().describe('Anything the operator should know about how it went'),
});
export type VoiceMade = z.infer<typeof VoiceMade>;

/**
 * An engine voice to hear before any station voice is mapped onto it
 * generated from [VoiceAuditionRequest](../../../../data/contracts/render/render.types.ck)
 */
export const VoiceAuditionRequest = z.strictObject({
    pluginId: z.string().min(1).max(200),
    voice: EngineVoice,
    text: z.string().min(1).max(500).optional().describe("What to say. Absent says the station's own sample line"),
});
export type VoiceAuditionRequest = z.infer<typeof VoiceAuditionRequest>;

/**
 * What one engine can make a voice from right now
 * generated from [VoiceMakingEngine](../../../../data/contracts/render/render.types.ck)
 */
export const VoiceMakingEngine = z.strictObject({
    engine: z.string().min(1).max(100).optional().describe('Which engine, on a plugin that holds several'),
    label: z.string().min(1).max(200).describe('What the console calls it'),
    clips: VoiceMakingClips.optional().describe('Absent when it takes no uploads'),
    blends: VoiceMakingBlends.optional().describe('Absent when it cannot blend'),
});
export type VoiceMakingEngine = z.infer<typeof VoiceMakingEngine>;

/**
 * A blend to make
 * generated from [VoiceBlendRequest](../../../../data/contracts/render/render.types.ck)
 */
export const VoiceBlendRequest = z.strictObject({
    pluginId: z.string().min(1).max(200),
    engine: z.string().min(1).max(100).optional(),
    name: z
        .string()
        .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/)
        .describe('What the server keeps it under, where it keeps blends by name. Ignored by an engine whose blend is an expression'),
    label: z.string().min(1).max(200).optional(),
    parts: z.array(VoiceBlendPart).min(1).max(8),
});
export type VoiceBlendRequest = z.infer<typeof VoiceBlendRequest>;

/**
 * generated from [ScriptHistoryPage](../../../../data/contracts/render/render.types.ck)
 */
export const ScriptHistoryPage = z.strictObject({
    attempts: z.array(ScriptAttempt),
    nextBefore: z
        .string()
        .min(1)
        .max(200)
        .optional()
        .describe('The cursor for the page after this one, absent once the history has been read to its end'),
});
export type ScriptHistoryPage = z.infer<typeof ScriptHistoryPage>;

export const ScriptHistoryPageInput = z.strictObject({
    attempts: z.array(ScriptAttemptInput),
    nextBefore: z
        .string()
        .min(1)
        .max(200)
        .optional()
        .describe('The cursor for the page after this one, absent once the history has been read to its end'),
});
export type ScriptHistoryPageInput = z.infer<typeof ScriptHistoryPageInput>;

/**
 * How each presenter's breaks are doing, by the checks and by the operator
 * generated from [ScriptPerformance](../../../../data/contracts/render/render.types.ck)
 */
export const ScriptPerformance = z.strictObject({
    days: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1).max(365))
        .describe('The window actually read, echoed so a console can label what it draws'),
    rows: z.array(ScriptPerformanceRow),
});
export type ScriptPerformance = z.infer<typeof ScriptPerformance>;

/**
 * Every sound the station holds, and the sets over it
 * generated from [PadList](../../../../data/contracts/render/render.types.ck)
 */
export const PadList = z.strictObject({
    pads: z.array(Pad),
    sets: z.array(PadSet),
});
export type PadList = z.infer<typeof PadList>;

export const PadListInput = z.strictObject({
    pads: z.array(PadInput),
    sets: z.array(PadSetInput),
});
export type PadListInput = z.infer<typeof PadListInput>;

/**
 * The station's lexicon as a file, to keep or to take to another station. Holds what an operator wrote,
 * accepted or turned down, and never a proposal nobody has decided on
 * generated from [LexiconFile](../../../../data/contracts/render/render.types.ck)
 */
export const LexiconFile = z.strictObject({
    format: z.literal('deadair.lexicon').describe('Says the file is a lexicon'),
    version: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1))
        .describe("The version of the document's shape. This station reads version 1"),
    entries: z.array(LexiconFileEntry).max(10000),
});
export type LexiconFile = z.infer<typeof LexiconFile>;

/**
 * The station's soundboards as a file: each rack and which sounds are on it, to keep or to take to
 * another station. The sounds themselves are audio files and are not in it; a sound is named by the
 * directory it came from and its name, which is how the station that receives it finds its own copy
 * generated from [SoundboardFile](../../../../data/contracts/render/render.types.ck)
 */
export const SoundboardFile = z.strictObject({
    format: z.literal('deadair.soundboards').describe('Says the file is a soundboards file'),
    version: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1))
        .describe("The version of the document's shape. This station reads version 1"),
    sets: z.array(SoundboardFileSet).max(500),
});
export type SoundboardFile = z.infer<typeof SoundboardFile>;

/**
 * One speech plugin, and what it can make
 * generated from [VoiceMakingPlugin](../../../../data/contracts/render/render.types.ck)
 */
export const VoiceMakingPlugin = z.strictObject({
    pluginId: z.string().min(1).max(200),
    name: z.string().min(1).max(200).describe("The plugin's own name, for the console"),
    speaking: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .describe('Whether it is the plugin the station speaks with'),
    engines: z.array(VoiceMakingEngine).describe('Empty when its server can make nothing right now'),
});
export type VoiceMakingPlugin = z.infer<typeof VoiceMakingPlugin>;

/**
 * Every speech plugin that can make a voice, and what from
 * generated from [VoiceMaking](../../../../data/contracts/render/render.types.ck)
 */
export const VoiceMaking = z.strictObject({
    plugins: z.array(VoiceMakingPlugin).describe('Only plugins that implement making a voice at all. Empty is the ordinary answer'),
});
export type VoiceMaking = z.infer<typeof VoiceMaking>;
