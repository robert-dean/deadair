import { z } from 'zod';

/**
 * One thing a character does on air, and how often it does it
 * generated from [PersonaQuirk](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaQuirk = z.strictObject({
    text: z.string().min(1).max(500),
    cadence: z
        .enum(['always', 'often', 'occasionally', 'rarely'])
        .optional()
        .describe(
            'How often it applies. Absent is `always`: a rule, sent on every break. The others are something the character does now and then, and the station picks which ordinary talk breaks, at most one such quirk to a break, so the text should not say "now and then" itself',
        ),
});
export type PersonaQuirk = z.infer<typeof PersonaQuirk>;

/**
 * A description of a character, in the operator's own words
 * generated from [PersonaRequest](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaRequest = z.strictObject({
    description: z.string().min(1).max(2000),
});
export type PersonaRequest = z.infer<typeof PersonaRequest>;

/**
 * One thing this character has accumulated that its sheet does not hold. Two kinds and they are two
 * different claims: `said` records something it actually put on air and carries the script as its
 * evidence, so it is a record and goes straight into use; `trait` infers who the character is
 * becoming, which nothing can verify, so a model's arrives `suggested` and the operator is the check
 * generated from [PersonaNote](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaNote = z.strictObject({
    id: z.string().min(1).max(100),
    kind: z
        .enum(['said', 'trait'])
        .describe("`said` is what this character did, rendered beside the show's memory. `trait` is who it has become, rendered beside the sheet"),
    note: z.string().min(1).max(500).describe('One sentence, because it shares a system turn with the grounding rules'),
    state: z
        .enum(['active', 'suggested', 'rejected'])
        .describe('`active` is carried into breaks. `rejected` outlives the pass that proposed it, or the same scripts propose it again forever'),
    origin: z.enum(['operator', 'model']).describe("Who says so. `model` is the distil pass reading this character's own history back"),
    sourceScriptId: z
        .string()
        .max(100)
        .optional()
        .describe('The attempt this was drawn from, while that row still exists. The nightly sweep takes it and the quote below stays'),
    sourceQuote: z
        .string()
        .max(2000)
        .optional()
        .describe(
            'The words that support it, as the station said them. What an operator actually accepts or rejects on, and required of anything a model wrote',
        ),
    lastUsedAt: z
        .string()
        .max(40)
        .optional()
        .describe('When it was last carried into a break. Absent means never, which is what puts it at the front of the rotation'),
    restedAt: z
        .string()
        .max(40)
        .optional()
        .describe(
            'When the station stopped carrying it because the breaks it was in were disliked. Still in the notebook; setting its state or editing it puts it back in use',
        ),
    createdAt: z.string().min(1).max(40),
});
export type PersonaNote = z.infer<typeof PersonaNote>;

export const PersonaNoteInput = z.strictObject({
    kind: z
        .enum(['said', 'trait'])
        .describe("`said` is what this character did, rendered beside the show's memory. `trait` is who it has become, rendered beside the sheet"),
    note: z.string().min(1).max(500).describe('One sentence, because it shares a system turn with the grounding rules'),
});
export type PersonaNoteInput = z.infer<typeof PersonaNoteInput>;

/**
 * A note an operator is writing by hand. Always active and always theirs; a proposal is something only the distil pass creates
 * generated from [PersonaNoteWrite](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaNoteWrite = z.strictObject({
    kind: z.enum(['said', 'trait']),
    note: z.string().min(1).max(500),
});
export type PersonaNoteWrite = z.infer<typeof PersonaNoteWrite>;

/**
 * Accepting a proposal, turning one down, or taking a note out of use without losing it
 * generated from [PersonaNoteState](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaNoteState = z.strictObject({
    state: z.enum(['active', 'suggested', 'rejected']),
});
export type PersonaNoteState = z.infer<typeof PersonaNoteState>;

/**
 * One thing a story has picked up since it was written. A row rather than a rewrite, so an invented clause can be turned down without losing the story
 * generated from [PersonaStoryDetail](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaStoryDetail = z.strictObject({
    id: z.string().min(1).max(100),
    detail: z.string().min(1).max(1000),
    state: z.enum(['active', 'suggested', 'rejected']),
    origin: z.enum(['operator', 'model']),
    source: z.string().max(1000).optional(),
    createdAt: z.string().min(1).max(40),
});
export type PersonaStoryDetail = z.infer<typeof PersonaStoryDetail>;

export const PersonaStoryDetailInput = z.strictObject({
    detail: z.string().min(1).max(1000),
});
export type PersonaStoryDetailInput = z.infer<typeof PersonaStoryDetailInput>;

/**
 * A story an operator is writing by hand. Always active and always theirs; a proposal is something only the enrichment pass creates
 * generated from [PersonaStoryWrite](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaStoryWrite = z.strictObject({
    title: z.string().min(1).max(200),
    story: z.string().min(1).max(4000),
    kind: z
        .enum(['anecdote', 'arc', 'bit'])
        .optional()
        .describe('What sort of thing this is. Absent means `anecdote`, which is what every story written before arcs existed is'),
});
export type PersonaStoryWrite = z.infer<typeof PersonaStoryWrite>;

/**
 * One part of an arc, in the order it is told. A SCRIPT rather than a summary, because the floor speaks it as it stands
 * generated from [PersonaStoryBeat](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaStoryBeat = z.strictObject({
    id: z.string().min(1).max(100),
    storyId: z.string().min(1).max(100),
    ordinal: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('Where it comes in the telling. Gaps are legal: inserting a part between two others must not mean renumbering the rest'),
    beat: z.string().min(1).max(4000),
    state: z.enum(['active', 'suggested', 'rejected']),
    origin: z.enum(['operator', 'model']),
    source: z.string().max(1000).optional().describe("Where a proposal came from. Not evidence; see the note on a story's own source"),
    createdAt: z.string().min(1).max(40),
});
export type PersonaStoryBeat = z.infer<typeof PersonaStoryBeat>;

export const PersonaStoryBeatInput = z.strictObject({
    ordinal: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('Where it comes in the telling. Gaps are legal: inserting a part between two others must not mean renumbering the rest'),
    beat: z.string().min(1).max(4000),
});
export type PersonaStoryBeatInput = z.infer<typeof PersonaStoryBeatInput>;

/**
 * A part to add to an arc, or an edit to one
 * generated from [PersonaStoryBeatWrite](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaStoryBeatWrite = z.strictObject({
    ordinal: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
    beat: z.string().min(1).max(4000),
});
export type PersonaStoryBeatWrite = z.infer<typeof PersonaStoryBeatWrite>;

/**
 * One thing to add to a story that already exists
 * generated from [PersonaStoryDetailWrite](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaStoryDetailWrite = z.strictObject({
    detail: z.string().min(1).max(1000),
});
export type PersonaStoryDetailWrite = z.infer<typeof PersonaStoryDetailWrite>;

/**
 * Accepting a proposal, turning one down, or taking a story out of the rotation without losing it
 * generated from [PersonaStoryState](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaStoryState = z.strictObject({
    state: z.enum(['active', 'suggested', 'rejected']),
});
export type PersonaStoryState = z.infer<typeof PersonaStoryState>;

/**
 * One part of an arc, as a file carries it. No `origin` and no `source`, for the story's own reason
 * generated from [PersonaFileStoryBeat](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaFileStoryBeat = z.strictObject({
    ordinal: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
    beat: z.string().min(1).max(4000),
    state: z.enum(['active', 'rejected']).optional().describe("Absent means `active`, exactly as a story's does"),
});
export type PersonaFileStoryBeat = z.infer<typeof PersonaFileStoryBeat>;

/**
 * One thing a story picked up after it was written, carried the same way and for the same reasons
 * generated from [PersonaFileStoryDetail](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaFileStoryDetail = z.strictObject({
    detail: z.string().min(1).max(1000),
    state: z.enum(['active', 'rejected']).optional(),
});
export type PersonaFileStoryDetail = z.infer<typeof PersonaFileStoryDetail>;

/**
 * Something to know before pressing Import. Not a refusal: every one of these describes a state the
 * station can be in perfectly well, and the point of saying it is that each one is otherwise
 * discovered by putting the character on air
 * generated from [PersonaImportNotice](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaImportNotice = z.strictObject({
    kind: z
        .enum(['format', 'duplicate', 'on-air', 'clears', 'voice', 'soundboard', 'phrasing', 'markers'])
        .describe('Which sort, so a console can group or ignore by it rather than parsing the sentence'),
    message: z.string().min(1).max(500).describe("The whole of it, in the station's own words, because its destination is a person"),
});
export type PersonaImportNotice = z.infer<typeof PersonaImportNotice>;

export const PersonaImportNoticeInput = z.strictObject({});
export type PersonaImportNoticeInput = z.infer<typeof PersonaImportNoticeInput>;

/**
 * One writer's turn at a rehearsal. Every writer asked is reported and not only the one that won: a
 * model that declined and a floor that covered for it are two facts, and the second on its own reads
 * as a station that never had a model configured
 * generated from [PersonaRehearsalAttempt](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaRehearsalAttempt = z.strictObject({
    writer: z.string().min(1).max(100).describe('Which binding was asked, as `segments.writer` would record it'),
    outcome: z.string().min(1).max(20).describe('written, declined or failed. Declined is the station working; failed is something to go and fix'),
    durationMs: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe(
            'Kept for every writer rather than only a slow one: "the model got slower" can only be asked of numbers gathered before anybody suspected it',
        ),
    script: z.string().max(5000).optional().describe('What it produced, when it produced anything usable'),
    reason: z.string().max(1000).optional().describe('Why it did not, when it did not. A sentence, because its destination is a person'),
});
export type PersonaRehearsalAttempt = z.infer<typeof PersonaRehearsalAttempt>;

/**
 * What an operator asks for when they put a character through a playlist or a chart. Exactly one
 * source: a provider's playlist, a playlist the station owns, or a published chart. It is READ at the
 * moment of asking and its records are stored on the run, so a list edited afterwards does not change
 * what was measured
 * generated from [PersonaAuditionRequest](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaAuditionRequest = z.strictObject({
    pluginId: z.string().min(1).max(200).optional().describe('Which catalog plugin the playlist belongs to. Required alongside `playlistId`'),
    playlistId: z.string().min(1).max(400).optional(),
    stationPlaylistId: z
        .uuid()
        .optional()
        .describe(
            'A playlist the station owns to audition over instead. An ALTERNATIVE to `pluginId` and `playlistId`, and to `chartId`. A row the library does not hold yet is still a record the host can talk about, so it is kept',
        ),
    chartId: z
        .string()
        .min(1)
        .max(400)
        .optional()
        .describe(
            'A published chart to audition over instead, as `pluginId:chartId`, from its top. An ALTERNATIVE to the other sources. Its entries are never looked up at a provider, since nothing in an audition airs',
        ),
    name: z
        .string()
        .max(400)
        .optional()
        .describe(
            'What the source is called, kept as a caption for the run. The console already holds it, and a run whose source is later renamed or deleted stays readable',
        ),
    limit: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1).max(50))
        .default(10)
        .describe('How many breaks to write. One more record than this is taken off the source, since a break sits between two'),
});
export type PersonaAuditionRequest = z.infer<typeof PersonaAuditionRequest>;

/**
 * Where the records came from: exactly one of the provider's pair, `stationPlaylistId` or `chartId`.
 * A snapshot of the name rather than a reference, so a source renamed or deleted afterwards leaves a
 * finished audition readable
 * generated from [PersonaAuditionSource](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaAuditionSource = z.strictObject({
    pluginId: z.string().min(1).max(200).optional().describe('The plugin whose playlist it was. Present exactly when `playlistId` is'),
    playlistId: z.string().min(1).max(400).optional(),
    stationPlaylistId: z.uuid().optional().describe('A playlist the station owns'),
    chartId: z.string().min(1).max(400).optional().describe('A published chart, as `pluginId:chartId`'),
    name: z.string().max(400).optional(),
});
export type PersonaAuditionSource = z.infer<typeof PersonaAuditionSource>;

/**
 * One record, exactly as the writers were shown it
 * generated from [PersonaAuditionRecord](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaAuditionRecord = z.strictObject({
    title: z.string().min(1).max(500),
    artist: z.string().max(500).describe('The lead, as it should be read'),
    trackId: z.string().max(100).optional().describe('The catalog row, when the station holds this copy. Absent for a record it has never seen'),
    year: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(3000)).optional(),
    album: z.string().max(500).optional(),
    durationMs: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)).optional(),
});
export type PersonaAuditionRecord = z.infer<typeof PersonaAuditionRecord>;

/**
 * One time a character actually told one of its own stories. What the timeline lists, and what a
 * rollback is chosen from: the moment on each row is the exact string the station compares against,
 * not a rounding of it
 * generated from [PersonaTelling](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaTelling = z.strictObject({
    id: z.string().min(1).max(100),
    storyId: z.string().min(1).max(100),
    title: z.string().min(1).max(200).describe('The handle of the story this told, so a timeline reads as something rather than as ids'),
    source: z
        .enum(['break', 'production', 'backfill'])
        .describe('What wrote it. `backfill` is the rows migration 0034 reconstructed from the two columns it replaced'),
    mode: z
        .enum(['offered', 'told'])
        .describe('Whether the story was handed over as something the writer MAY use, or as the thing the break was for'),
    told: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .describe('Whether it actually went out, as the WRITER read its own answer back. An offered story may simply be ignored'),
    said: z.string().max(2000).optional().describe('The words that carried it, kept here because the script history they came from is swept nightly'),
    segmentId: z.string().max(100).optional().describe('The break that carried it, while that row still exists'),
    airedAt: z
        .string()
        .max(40)
        .optional()
        .describe('When a listener could first have heard it. Absent means written but not yet aired, or never aired at all'),
    at: z.string().min(1).max(40).describe('When it was written. Hand this back as `to` to roll back to just before it'),
});
export type PersonaTelling = z.infer<typeof PersonaTelling>;

export const PersonaTellingInput = z.strictObject({});
export type PersonaTellingInput = z.infer<typeof PersonaTellingInput>;

/**
 * What a rollback would undo, or did. Counted with the same predicates the delete uses, so a preview
 * cannot promise one thing and do another
 * generated from [PersonaMemoryChange](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaMemoryChange = z.strictObject({
    tellings: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe(
            'Tellings forgotten. Every one, whatever wrote it: a telling is a record of something the station did rather than a claim somebody made',
        ),
    notes: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('Notes the distil pass wrote. Nothing an operator typed is ever counted here or deleted'),
    stories: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('Stories the enrichment pass proposed'),
    details: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('Details it proposed. A floor rather than a total: a story that is itself going takes every detail hung on it'),
    rejected: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('How many of the above were proposals somebody turned down. Deleting one lets the nightly pass offer it again'),
    touched: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('How many the operator had since accepted or edited. They still go, and this is the one loss they did not cause'),
});
export type PersonaMemoryChange = z.infer<typeof PersonaMemoryChange>;

/**
 * Undo what this character accumulated on its own
 * generated from [PersonaMemoryRollback](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaMemoryRollback = z.strictObject({
    to: z.string().max(40).optional().describe('The moment to go back to, as a timeline row reports it. Absent means all of it, which is a reset'),
    relearn: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            "Also drag the distil pass's watermark back, so it reads that window again. Right for testing and wrong for undoing a character that drifted, so it is asked for rather than assumed",
        ),
});
export type PersonaMemoryRollback = z.infer<typeof PersonaMemoryRollback>;

/**
 * Who the station is when it opens its mouth: the character a model writes in, the phrasings underneath it, the voice that says them, and what it plays
 * generated from [Persona](../../../../data/contracts/personas/personas.types.ck)
 */
export const Persona = z.strictObject({
    id: z.string().min(1).max(100),
    key: z.string().min(1).max(100).describe('A stable slug, unique per station. What a log line names and what a seeded persona is recognised by'),
    kind: z
        .enum(['host', 'caller', 'newsreader', 'guest'])
        .optional()
        .describe(
            'The one of `kinds` that ranks highest, host first, kept for clients built before a character could be several things. Sent without `kinds`, it is a character of this one kind; sent with it, `kinds` wins. Absent means `host`',
        ),
    kinds: z
        .array(z.enum(['host', 'caller', 'newsreader', 'guest']))
        .min(1)
        .max(4)
        .optional()
        .describe(
            "What this character may be cast as, in any combination. A `host` presents, which is the station's own voice or a show's; a `caller` phones in to a production and a `guest` drops by the studio on a `visit`, both cast per programme and never onto a show the character is presenting that night; the `newsreader` reads every news bulletin, in its own character and voice, whoever is hosting, and the station has at most one. Absent means `kind` alone, or `host`",
        ),
    label: z.string().min(1).max(200),
    style: z.string().min(1).max(2000).describe('Completes "You are …". Who they ARE; the sheet below carries how they talk'),
    djName: z.string().max(200).optional().describe("The name this character goes by on air, overriding the station's own while it is active"),
    voice: z
        .string()
        .max(200)
        .optional()
        .describe("The station voice that speaks this persona, as the id a speech plugin maps. Empty means that plugin's default"),
    soundboard: z
        .string()
        .max(200)
        .optional()
        .describe(
            'The soundboard this character has to hand, as the name of a board in the pad library. Empty for a presenter who works without one. What reaches a model is the names of the pads on that board, never this word',
        ),
    diction: z
        .array(z.string().min(1).max(500))
        .optional()
        .describe('The dialect: grammar and substitutions that apply to every sentence rather than to a subject'),
    dictionMarkers: z
        .array(z.string().min(1).max(100))
        .optional()
        .describe("Words whose presence proves the dialect survived. What a model's answer is checked against"),
    quirks: z
        .array(PersonaQuirk)
        .optional()
        .describe(
            'What they always and never do on air. One with a cadence is something they do only now and then, and the station decides which breaks',
        ),
    preoccupations: z
        .array(z.string().min(1).max(500))
        .optional()
        .describe(
            'The standing subjects they keep coming back to. Exactly ONE reaches any one break, chosen by rotation, which is what makes a character sound like it has things on its mind rather than one thing',
        ),
    catchphrases: z.array(z.string().min(1).max(200)).optional().describe('Signature phrases, asked for sparingly'),
    avoid: z.array(z.string().min(1).max(200)).optional().describe('Wording that breaks the character'),
    exclusiveSubjects: z
        .array(z.string().min(1).max(500))
        .optional()
        .describe(
            'Subjects this character takes one at a time. Each entry is ONE subject, written as the comma-separated words that mean it ("bigfoot, sasquatch, yeti"), and a break that brings up words from two of them is refused and written again. A word inside a record\'s title does not count',
        ),
    background: z.string().max(2000).optional().describe('A couple of grounded facts they may self-reference'),
    brevity: z
        .enum(['short', 'one-line'])
        .optional()
        .describe(
            "How much this character says. Absent for the station's ordinary length; the rung above it is `latitude`, which is a different kind of thing rather than a longer one",
        ),
    latitude: z
        .enum(['loose', 'unleashed'])
        .optional()
        .describe(
            "How much room this character is given, above the station's ordinary discipline: a bigger word ceiling, a licence to follow the thought instead of making one point, and at `unleashed` no restraint on how it says it. Offered only by the ordinary talk break, always outranked by the station's content policy, and it switches off no refusal",
        ),
    chattiness: z
        .enum(['reserved', 'sparing', 'ordinary', 'chatty', 'relentless'])
        .optional()
        .describe(
            "How often this character talks, as a scale on the station's own interval between breaks. Absent is `ordinary`, which is that interval unchanged. The quietest rung is half as often and never silence: turning the station's breaks off is a station setting, and two switches for one thing can disagree",
        ),
    storytelling: z
        .enum(['never', 'occasionally', 'often'])
        .optional()
        .describe(
            'How readily this character works one of its own stories into an ordinary talk break. Absent is `occasionally`, which offers one only where the station knows nothing about the records either side. The stories themselves are their own list, and a `story` band on the clock outranks this whatever it says',
        ),
    growth: z
        .enum(['proposes', 'self-directed'])
        .optional()
        .describe(
            'Whether the nightly passes may write this character new material outright, or only ever propose it for you to accept. Absent is `proposes`, which is what every character does until somebody says otherwise. It reaches no prompt: the character is never told which it is',
        ),
    trivia: z
        .enum(['keen', 'never', 'always', 'sometimes'])
        .optional()
        .describe(
            "How much this character leans on what the station knows about a record. Absent is the station's ordinary break, where the notes are optional and two at most. At `never` the break is shown none of them and nothing is rested. At `always` the station chooses one fact for every link, where it has one, and asks for it to be said beside the presenter's own patter. At `sometimes` a share of links are treated as `always` and the rest as `never`, drawn per link. At `keen` each record brings up to four, one each about the recording, its album and its artist before a second about any, and the break is built out of them with the room to tell one. Offered only by the ordinary talk break, and the grounding rules do not move: it may still say only what a note says",
        ),
    samples: z.array(z.string().min(1).max(500)).optional().describe('Lines in their own voice, used as examples and as a console preview'),
    sheetLanguage: z
        .string()
        .min(2)
        .max(35)
        .optional()
        .describe(
            "The language this character's sheet is written in, as a BCP 47 tag such as `en` or `de`. Every built-in character is `en`. Absent on a save keeps what the character had, and a new character takes the station's language",
        ),
    templates: z.string().max(20000).optional().describe("This character's own break phrasings, one per line. Empty means the station's own five"),
    hosts: z
        .array(z.string().min(1).max(100))
        .optional()
        .describe(
            "The hosts this character rings in to or drops by on, when it is a `caller` or a `guest`, as persona ids. A tied character is cast only into a phone-in or a visit one of them presents; absent or empty turns up on whoever is presenting. Sent on a character that is neither, it is refused, and every id must be one of this station's hosts. Deleting a host, or making it something that cannot present, unties the characters tied to it rather than silencing them. Saving a caller or a guest without it clears its ties",
        ),
    defaultHost: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .describe(
            'The station\'s own host: who presents when the broadcast on air names nobody. At most one per station. Was `active` until it was renamed, because a reader who had not read `PersonaRepository.presenting` reasonably took that to mean "on air", which it is not during a show that named its own host',
        ),
    presenting: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .describe(
            'Whether this character is the one writing breaks right now. Derived per request from the running order, falling back to `defaultHost`, through the one place that precedence lives (`PersonaRepository.presenting`). Never stored, so it cannot drift from what the director is actually doing',
        ),
    coHosting: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            'Whether this character presents BESIDE the one writing breaks on the broadcast on air: one of the co-hosts the schedule put on for tonight, read from the same running order as `presenting`. Present and true only for them, absent for everybody else, so a client built before it reads no change. Never true alongside `presenting`',
        ),
});
export type Persona = z.infer<typeof Persona>;

export const PersonaInput = z.strictObject({
    key: z.string().min(1).max(100).describe('A stable slug, unique per station. What a log line names and what a seeded persona is recognised by'),
    kind: z
        .enum(['host', 'caller', 'newsreader', 'guest'])
        .optional()
        .describe(
            'The one of `kinds` that ranks highest, host first, kept for clients built before a character could be several things. Sent without `kinds`, it is a character of this one kind; sent with it, `kinds` wins. Absent means `host`',
        ),
    kinds: z
        .array(z.enum(['host', 'caller', 'newsreader', 'guest']))
        .min(1)
        .max(4)
        .optional()
        .describe(
            "What this character may be cast as, in any combination. A `host` presents, which is the station's own voice or a show's; a `caller` phones in to a production and a `guest` drops by the studio on a `visit`, both cast per programme and never onto a show the character is presenting that night; the `newsreader` reads every news bulletin, in its own character and voice, whoever is hosting, and the station has at most one. Absent means `kind` alone, or `host`",
        ),
    label: z.string().min(1).max(200),
    style: z.string().min(1).max(2000).describe('Completes "You are …". Who they ARE; the sheet below carries how they talk'),
    djName: z.string().max(200).optional().describe("The name this character goes by on air, overriding the station's own while it is active"),
    voice: z
        .string()
        .max(200)
        .optional()
        .describe("The station voice that speaks this persona, as the id a speech plugin maps. Empty means that plugin's default"),
    soundboard: z
        .string()
        .max(200)
        .optional()
        .describe(
            'The soundboard this character has to hand, as the name of a board in the pad library. Empty for a presenter who works without one. What reaches a model is the names of the pads on that board, never this word',
        ),
    diction: z
        .array(z.string().min(1).max(500))
        .optional()
        .describe('The dialect: grammar and substitutions that apply to every sentence rather than to a subject'),
    dictionMarkers: z
        .array(z.string().min(1).max(100))
        .optional()
        .describe("Words whose presence proves the dialect survived. What a model's answer is checked against"),
    quirks: z
        .array(PersonaQuirk)
        .optional()
        .describe(
            'What they always and never do on air. One with a cadence is something they do only now and then, and the station decides which breaks',
        ),
    preoccupations: z
        .array(z.string().min(1).max(500))
        .optional()
        .describe(
            'The standing subjects they keep coming back to. Exactly ONE reaches any one break, chosen by rotation, which is what makes a character sound like it has things on its mind rather than one thing',
        ),
    catchphrases: z.array(z.string().min(1).max(200)).optional().describe('Signature phrases, asked for sparingly'),
    avoid: z.array(z.string().min(1).max(200)).optional().describe('Wording that breaks the character'),
    exclusiveSubjects: z
        .array(z.string().min(1).max(500))
        .optional()
        .describe(
            'Subjects this character takes one at a time. Each entry is ONE subject, written as the comma-separated words that mean it ("bigfoot, sasquatch, yeti"), and a break that brings up words from two of them is refused and written again. A word inside a record\'s title does not count',
        ),
    background: z.string().max(2000).optional().describe('A couple of grounded facts they may self-reference'),
    brevity: z
        .enum(['short', 'one-line'])
        .optional()
        .describe(
            "How much this character says. Absent for the station's ordinary length; the rung above it is `latitude`, which is a different kind of thing rather than a longer one",
        ),
    latitude: z
        .enum(['loose', 'unleashed'])
        .optional()
        .describe(
            "How much room this character is given, above the station's ordinary discipline: a bigger word ceiling, a licence to follow the thought instead of making one point, and at `unleashed` no restraint on how it says it. Offered only by the ordinary talk break, always outranked by the station's content policy, and it switches off no refusal",
        ),
    chattiness: z
        .enum(['reserved', 'sparing', 'ordinary', 'chatty', 'relentless'])
        .optional()
        .describe(
            "How often this character talks, as a scale on the station's own interval between breaks. Absent is `ordinary`, which is that interval unchanged. The quietest rung is half as often and never silence: turning the station's breaks off is a station setting, and two switches for one thing can disagree",
        ),
    storytelling: z
        .enum(['never', 'occasionally', 'often'])
        .optional()
        .describe(
            'How readily this character works one of its own stories into an ordinary talk break. Absent is `occasionally`, which offers one only where the station knows nothing about the records either side. The stories themselves are their own list, and a `story` band on the clock outranks this whatever it says',
        ),
    growth: z
        .enum(['proposes', 'self-directed'])
        .optional()
        .describe(
            'Whether the nightly passes may write this character new material outright, or only ever propose it for you to accept. Absent is `proposes`, which is what every character does until somebody says otherwise. It reaches no prompt: the character is never told which it is',
        ),
    trivia: z
        .enum(['keen', 'never', 'always', 'sometimes'])
        .optional()
        .describe(
            "How much this character leans on what the station knows about a record. Absent is the station's ordinary break, where the notes are optional and two at most. At `never` the break is shown none of them and nothing is rested. At `always` the station chooses one fact for every link, where it has one, and asks for it to be said beside the presenter's own patter. At `sometimes` a share of links are treated as `always` and the rest as `never`, drawn per link. At `keen` each record brings up to four, one each about the recording, its album and its artist before a second about any, and the break is built out of them with the room to tell one. Offered only by the ordinary talk break, and the grounding rules do not move: it may still say only what a note says",
        ),
    samples: z.array(z.string().min(1).max(500)).optional().describe('Lines in their own voice, used as examples and as a console preview'),
    sheetLanguage: z
        .string()
        .min(2)
        .max(35)
        .optional()
        .describe(
            "The language this character's sheet is written in, as a BCP 47 tag such as `en` or `de`. Every built-in character is `en`. Absent on a save keeps what the character had, and a new character takes the station's language",
        ),
    templates: z.string().max(20000).optional().describe("This character's own break phrasings, one per line. Empty means the station's own five"),
    hosts: z
        .array(z.string().min(1).max(100))
        .optional()
        .describe(
            "The hosts this character rings in to or drops by on, when it is a `caller` or a `guest`, as persona ids. A tied character is cast only into a phone-in or a visit one of them presents; absent or empty turns up on whoever is presenting. Sent on a character that is neither, it is refused, and every id must be one of this station's hosts. Deleting a host, or making it something that cannot present, unties the characters tied to it rather than silencing them. Saving a caller or a guest without it clears its ties",
        ),
});
export type PersonaInput = z.infer<typeof PersonaInput>;

/**
 * A persona as a form's contents rather than a row: no id and not on air, because nothing has been
 * saved. The console opens this in the editor and the operator saves it through POST /personas, which
 * is what keeps generating a way of filling in the form rather than a second writer of the table
 * generated from [PersonaDraftView](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaDraftView = z.strictObject({
    key: z.string().min(1).max(100),
    label: z.string().min(1).max(200),
    style: z.string().min(1).max(2000),
    djName: z.string().max(200).optional(),
    voice: z.string().max(200).optional(),
    soundboard: z.string().max(200).optional(),
    diction: z.array(z.string().min(1).max(500)).optional(),
    dictionMarkers: z.array(z.string().min(1).max(100)).optional(),
    quirks: z.array(PersonaQuirk).optional(),
    preoccupations: z.array(z.string().min(1).max(500)).optional(),
    catchphrases: z.array(z.string().min(1).max(200)).optional(),
    avoid: z.array(z.string().min(1).max(200)).optional(),
    exclusiveSubjects: z.array(z.string().min(1).max(500)).optional(),
    background: z.string().max(2000).optional(),
    brevity: z.enum(['short', 'one-line']).optional(),
    latitude: z.enum(['loose', 'unleashed']).optional(),
    chattiness: z.enum(['reserved', 'sparing', 'ordinary', 'chatty', 'relentless']).optional(),
    storytelling: z.enum(['never', 'occasionally', 'often']).optional(),
    trivia: z.enum(['keen', 'never', 'always', 'sometimes']).optional(),
    samples: z.array(z.string().min(1).max(500)).optional(),
    sheetLanguage: z.string().min(2).max(35).optional(),
    templates: z.string().max(20000).optional(),
});
export type PersonaDraftView = z.infer<typeof PersonaDraftView>;

/**
 * One character's whole notebook, oldest first, in every state
 * generated from [PersonaNoteList](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaNoteList = z.strictObject({
    personaId: z.string().min(1).max(100),
    notes: z.array(PersonaNote),
});
export type PersonaNoteList = z.infer<typeof PersonaNoteList>;

export const PersonaNoteListInput = z.strictObject({
    personaId: z.string().min(1).max(100),
    notes: z.array(PersonaNoteInput),
});
export type PersonaNoteListInput = z.infer<typeof PersonaNoteListInput>;

/**
 * Something that happened to this character, in its own telling. Not a claim about the world and never
 * checked as one: `source` says where a proposal came from, for the operator reading it, and nothing
 * downstream reads it as evidence — see `persona.story.ts` for why that is the load-bearing difference
 * from a fact
 * generated from [PersonaStory](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaStory = z.strictObject({
    id: z.string().min(1).max(100),
    title: z.string().min(1).max(200).describe('A short handle. Never spoken; what this list is read by and what a proposal names'),
    story: z
        .string()
        .min(1)
        .max(4000)
        .describe("The telling itself, in the character's voice. Already speakable, because the floor reads it as it stands"),
    state: z
        .enum(['active', 'suggested', 'rejected'])
        .describe('`active` can be told. `rejected` outlives the pass that proposed it, or the same catalogue proposes it forever'),
    origin: z.enum(['operator', 'model']).describe('Who says so. `model` is the enrichment pass writing from what the station already holds'),
    source: z.string().max(1000).optional().describe("Where a proposal came from, in the station's own words. Absent for anything an operator wrote"),
    kind: z
        .enum(['anecdote', 'arc', 'bit'])
        .describe('An `anecdote` is told whole, an `arc` a part at a time, a `bit` is a running joke with no end'),
    details: z.array(PersonaStoryDetail).describe('What it has picked up since, in every state'),
    beats: z.array(PersonaStoryBeat).describe('The parts an arc is told in, in order and in every state. Empty for the other two kinds'),
    lastToldAt: z.string().max(40).optional().describe('Absent means never told, which is what puts it at the front of the rotation'),
    timesTold: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('How often it has gone out, which changes how the model is asked to tell it'),
    createdAt: z.string().min(1).max(40),
});
export type PersonaStory = z.infer<typeof PersonaStory>;

export const PersonaStoryInput = z.strictObject({
    title: z.string().min(1).max(200).describe('A short handle. Never spoken; what this list is read by and what a proposal names'),
    story: z
        .string()
        .min(1)
        .max(4000)
        .describe("The telling itself, in the character's voice. Already speakable, because the floor reads it as it stands"),
});
export type PersonaStoryInput = z.infer<typeof PersonaStoryInput>;

/**
 * Something that happened to this character, as a file carries it. No `origin` and no `source`,
 * unlike the stored row: whoever exported this stood behind every story in it, so on the far side
 * they are the receiving operator's own, and a sentence about where a proposal came from names a
 * catalogue that station does not have
 * generated from [PersonaFileStory](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaFileStory = z.strictObject({
    title: z.string().min(1).max(200),
    story: z.string().min(1).max(4000),
    kind: z
        .enum(['anecdote', 'arc', 'bit'])
        .optional()
        .describe(
            'Absent means `anecdote`. What sort of thing this is travels because it is part of what the story IS, not part of what this station has done with it',
        ),
    state: z
        .enum(['active', 'rejected'])
        .optional()
        .describe(
            'Absent means `active`. A turned-down story travels so the enrichment pass does not propose it again on the far side; an undecided one does not travel at all, because nobody has decided it yet',
        ),
    details: z.array(PersonaFileStoryDetail),
    beats: z.array(PersonaFileStoryBeat).describe('The parts an arc is told in, in order. Empty for the other two kinds'),
});
export type PersonaFileStory = z.infer<typeof PersonaFileStory>;

/**
 * One character in a file, and what would become of it here
 * generated from [PersonaImportEntry](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaImportEntry = z.strictObject({
    key: z.string().min(1).max(100).describe('What identifies this character across two installs'),
    label: z.string().min(1).max(200),
    kind: z
        .enum(['host', 'caller', 'newsreader', 'guest'])
        .optional()
        .describe('The one of `kinds` that ranks highest, host first, for a console built before `kinds`'),
    kinds: z
        .array(z.enum(['host', 'caller', 'newsreader', 'guest']))
        .optional()
        .describe("What the character will be cast as here: the file's `kinds`, else its one `kind`, else `host`"),
    outcome: z
        .enum(['create', 'update', 'skip'])
        .describe(
            'Whether this station holds a character under this key already, and if so whether the import was asked to replace it. An update rewrites the sheet and adds stories; it never deletes one the operator here wrote. A skip writes nothing at all, and its counts and notices say what replacing it WOULD do, so a console can offer the choice without asking again',
        ),
    storiesNew: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
    storiesHeld: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('Already here under the same handle, so importing would skip them'),
    detailsNew: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
    detailsHeld: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
    notices: z.array(PersonaImportNotice),
});
export type PersonaImportEntry = z.infer<typeof PersonaImportEntry>;

export const PersonaImportEntryInput = z.strictObject({});
export type PersonaImportEntryInput = z.infer<typeof PersonaImportEntryInput>;

/**
 * What a persona says when it is asked for a break it will never air
 * generated from [PersonaRehearsal](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaRehearsal = z.strictObject({
    personaId: z.string().min(1).max(100),
    previous: z.string().min(1).max(500).describe('The invented record the break follows. Fixed, so two readings of the same sheet can be compared'),
    next: z.string().min(1).max(500).describe('The invented record it leads into'),
    attempts: z.array(PersonaRehearsalAttempt),
    script: z.string().max(5000).optional().describe('The words a listener would have heard, from whichever writer answered first'),
    writer: z.string().min(1).max(100).optional().describe('Which one that was. Present exactly when `script` is'),
    reason: z
        .string()
        .max(1000)
        .optional()
        .describe('Why there are no words, when every writer had nothing. Not a fault: a break nothing could write is one the station does not take'),
});
export type PersonaRehearsal = z.infer<typeof PersonaRehearsal>;

/**
 * A run of one character over one playlist, without its breaks: what a list draws
 * generated from [PersonaAuditionSummary](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaAuditionSummary = z.strictObject({
    id: z.string().min(1).max(100),
    personaId: z.string().min(1).max(100),
    personaKey: z.string().min(1).max(100).describe("The character's own key, as `script_history` records it"),
    source: PersonaAuditionSource,
    state: z.enum(['queued', 'running', 'done', 'failed', 'cancelled']).describe('`cancelled` keeps whatever breaks were already written'),
    transitions: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('How many breaks this run writes in total'),
    written: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('How many it has written so far, which is how far along it is'),
    error: z.string().max(2000).optional().describe('Why writing it stopped, when it did'),
    cancelledAt: z.string().max(40).optional().describe('ISO-8601'),
    finishedAt: z.string().max(40).optional().describe('ISO-8601, whichever way the run ended'),
    createdAt: z.string().min(1).max(40).describe('ISO-8601'),
});
export type PersonaAuditionSummary = z.infer<typeof PersonaAuditionSummary>;

/**
 * One transition, and everything the writers said about it. Every writer asked is reported and not
 * only the one that won, on the rehearsal's own argument: a model that declined and a floor that
 * covered for it are two facts
 * generated from [PersonaAuditionBreak](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaAuditionBreak = z.strictObject({
    ordinal: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('Which transition, from 0'),
    previous: PersonaAuditionRecord.describe('The record this break follows'),
    next: PersonaAuditionRecord.describe('The one it leads into'),
    attempts: z.array(PersonaRehearsalAttempt),
    script: z.string().max(5000).optional().describe('The words a listener would have heard, from whichever writer answered first'),
    writer: z.string().min(1).max(100).optional().describe('Which one that was. Present exactly when `script` is'),
    reason: z.string().max(1000).optional().describe('Why there are none, when every writer had nothing. On air this break is skipped'),
    told: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            "Whether the writer's read-back found the story this break was handed. Absent means it carried none, which is most of them. On air this is what decides whether a story in parts owes the next one, so a run is how you check the reading is right before trusting an arc to it",
        ),
});
export type PersonaAuditionBreak = z.infer<typeof PersonaAuditionBreak>;

/**
 * What one character has told, newest first
 * generated from [PersonaMemoryTimeline](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaMemoryTimeline = z.strictObject({
    personaId: z.string().min(1).max(100),
    tellings: z.array(PersonaTelling),
});
export type PersonaMemoryTimeline = z.infer<typeof PersonaMemoryTimeline>;

export const PersonaMemoryTimelineInput = z.strictObject({
    personaId: z.string().min(1).max(100),
    tellings: z.array(PersonaTellingInput),
});
export type PersonaMemoryTimelineInput = z.infer<typeof PersonaMemoryTimelineInput>;

/**
 * What was undone, and where the timeline stands now
 * generated from [PersonaMemory](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaMemory = z.strictObject({
    personaId: z.string().min(1).max(100),
    undone: PersonaMemoryChange,
    tellings: z.array(PersonaTelling),
});
export type PersonaMemory = z.infer<typeof PersonaMemory>;

export const PersonaMemoryInput = z.strictObject({
    personaId: z.string().min(1).max(100),
    undone: PersonaMemoryChange,
    tellings: z.array(PersonaTellingInput),
});
export type PersonaMemoryInput = z.infer<typeof PersonaMemoryInput>;

/**
 * generated from [PersonaList](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaList = z.strictObject({
    personas: z.array(Persona),
});
export type PersonaList = z.infer<typeof PersonaList>;

export const PersonaListInput = z.strictObject({
    personas: z.array(PersonaInput),
});
export type PersonaListInput = z.infer<typeof PersonaListInput>;

/**
 * What a model wrote, and what had to be dropped to make it usable
 * generated from [GeneratedPersona](../../../../data/contracts/personas/personas.types.ck)
 */
export const GeneratedPersona = z.strictObject({
    persona: PersonaDraftView,
    stories: z
        .array(PersonaStoryWrite)
        .describe(
            "A couple of things that have happened to this character. Beside the form rather than in it, because they are their own table: the console saves the persona and then writes these through the stories route, so they go through the same validation an operator's own typing does",
        ),
    droppedMarkers: z
        .array(z.string().min(1).max(100))
        .describe(
            'Words the model called markers that its own sample lines never used. Dropped, because the samples are the evidence and the marker list is the claim — a marker nothing says declines every break and looks exactly like a model that is switched off',
        ),
    droppedTemplates: z
        .array(z.string().min(1).max(500))
        .describe(
            'Phrasings naming a value the vocabulary does not have. Dropped by the LINE, since five good phrasings and one broken one is five phrasings',
        ),
});
export type GeneratedPersona = z.infer<typeof GeneratedPersona>;

/**
 * Every story one character holds, oldest first, in every state
 * generated from [PersonaStoryList](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaStoryList = z.strictObject({
    personaId: z.string().min(1).max(100),
    stories: z.array(PersonaStory),
});
export type PersonaStoryList = z.infer<typeof PersonaStoryList>;

export const PersonaStoryListInput = z.strictObject({
    personaId: z.string().min(1).max(100),
    stories: z.array(PersonaStoryInput),
});
export type PersonaStoryListInput = z.infer<typeof PersonaStoryListInput>;

/**
 * One character in a file. `PersonaDraftView` is the sheet with no id and not on air, which is
 * exactly what travels, plus the two fields a model is deliberately not asked for and a real install
 * always knows: what the character is FOR, and which rack it has to hand
 * generated from [PersonaFilePersona](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaFilePersona = PersonaDraftView.extend({
    kind: z
        .enum(['host', 'caller', 'newsreader', 'guest'])
        .optional()
        .describe(
            'The one kind a `deadair.persona/2` file carries, read as a character of that kind alone. Absent, with no `kinds`, means `host`, as everywhere else',
        ),
    kinds: z
        .array(z.enum(['host', 'caller', 'newsreader', 'guest']))
        .min(1)
        .max(4)
        .optional()
        .describe('What the character may be cast as, in any combination. Wins over `kind` when a file has both'),
    soundboard: z
        .string()
        .max(200)
        .optional()
        .describe(
            'The board this character reaches for. Carried even though the receiving station may not hold it: a persona naming a rack that does not exist and one with no rack are the same state, and the import says which it got',
        ),
    stories: z.array(PersonaFileStory),
});
export type PersonaFilePersona = z.infer<typeof PersonaFilePersona>;

/**
 * What importing a file WOULD do, worked out against this station and written nowhere.
 *
 * The same code the import itself runs, so what this reports is what will happen rather than a second
 * opinion about it. It answers two questions an operator cannot get from the file alone: which
 * characters are new here and which would be rewritten, and what this station cannot honour about them
 * generated from [PersonaImportPlan](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaImportPlan = z.strictObject({
    format: z
        .string()
        .min(1)
        .max(50)
        .describe(
            'What the file said it was. Reported rather than enforced: this repo edits migrations in place, so a version stamp cannot promise a shape, and the shapes are what was actually validated',
        ),
    station: z.string().max(100).optional().describe('The station it was taken from, when it said'),
    takenAt: z.string().max(40).optional().describe('When it was taken, when it said'),
    notices: z.array(PersonaImportNotice).describe('About the FILE rather than any one character in it'),
    personas: z.array(PersonaImportEntry),
});
export type PersonaImportPlan = z.infer<typeof PersonaImportPlan>;

export const PersonaImportPlanInput = z.strictObject({});
export type PersonaImportPlanInput = z.infer<typeof PersonaImportPlanInput>;

/**
 * generated from [PersonaAuditionList](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaAuditionList = z.strictObject({
    auditions: z.array(PersonaAuditionSummary),
});
export type PersonaAuditionList = z.infer<typeof PersonaAuditionList>;

/**
 * The same run with every break it has written so far, in order
 * generated from [PersonaAudition](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaAudition = PersonaAuditionSummary.extend({
    breaks: z.array(PersonaAuditionBreak),
});
export type PersonaAudition = z.infer<typeof PersonaAudition>;

/**
 * A character as a file: everything somebody would have to send to put this presenter on another
 * station, and nothing that belongs to the station it came from
 * generated from [PersonaFile](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaFile = z.strictObject({
    format: z
        .string()
        .min(1)
        .max(50)
        .describe(
            'What shape this is, so a file from a later build says so rather than being read wrongly. The shapes below are what an import actually validates; this is for the human reading the failure',
        ),
    takenAt: z.string().min(1).max(40).describe('When it was exported, ISO-8601'),
    station: z
        .string()
        .max(100)
        .optional()
        .describe(
            'The station it was taken from. Provenance only: an import writes into whichever station it is running as, and the two need not match',
        ),
    personas: z.array(PersonaFilePersona),
});
export type PersonaFile = z.infer<typeof PersonaFile>;

/**
 * What importing actually did, with the plan it did it from.
 *
 * All or nothing: a file whose import failed part-way leaves the station exactly as it was, on
 * `PUT /settings`' own rule. The preview is what stands between an operator and a surprise, so a
 * partial landing would be the one outcome nothing had described
 * generated from [PersonaImportResult](../../../../data/contracts/personas/personas.types.ck)
 */
export const PersonaImportResult = z.strictObject({
    plan: PersonaImportPlan.describe('What it decided to do, notices and all, so the answer carries its own explanation'),
    created: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
    updated: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe(
            'Characters whose sheet was rewritten. An update replaces the sheet and ADDS stories; it never deletes one the operator here wrote',
        ),
    skipped: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('Characters this station already held and was not asked to replace, left exactly as they were'),
    storiesWritten: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
    detailsWritten: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
    personas: PersonaList.describe(
        "The roster as it now stands, on this file's own rule: every mutation answers the whole list, because more than the named row can change",
    ),
});
export type PersonaImportResult = z.infer<typeof PersonaImportResult>;

export const PersonaImportResultInput = z.strictObject({});
export type PersonaImportResultInput = z.infer<typeof PersonaImportResultInput>;
