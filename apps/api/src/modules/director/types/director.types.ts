import { z } from 'zod';
import { MixFlow } from '../../schedule/types/mix.types.js';
import { Rating } from '../../catalog/types/catalog.types.js';
import { ScriptRating } from '../../render/types/render.types.js';

/**
 * What kind of programming the station is running, which decides the rules it runs under
 * generated from [StationMode](../../../../data/contracts/director/director.types.ck)
 */
export const StationMode = z.enum(['rotation', 'setlist', 'feature']);
export type StationMode = z.infer<typeof StationMode>;

/**
 * What the mount lease is renewed against: `audience` airs only while somebody is listening, `always` airs whenever there is a programme
 * generated from [AirMode](../../../../data/contracts/director/director.types.ck)
 */
export const AirMode = z.enum(['audience', 'always']);
export type AirMode = z.infer<typeof AirMode>;

/**
 * Keep the station's own breaks off the air for a while
 * generated from [QuietStationInput](../../../../data/contracts/director/director.types.ck)
 */
export const QuietStationInput = z.strictObject({
    records: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1).max(500))
        .describe(
            "How many records, from the next one to start. The breaks already planned across them come out at once. Somebody else's programme is still carried, and a break somebody asks for is refused until the quiet ends",
        ),
});
export type QuietStationInput = z.infer<typeof QuietStationInput>;

/**
 * Who chose what is on air. `schedule` is a block the clock changed over to and `sustaining` is what it plays in the hours no block claims — both are the schedule driving. `operator` is a person, including one who took over inside a scheduled block, and it holds until the next block begins. `off` is a station stood down
 * generated from [AirSource](../../../../data/contracts/director/director.types.ck)
 */
export const AirSource = z.enum(['off', 'schedule', 'sustaining', 'operator']);
export type AirSource = z.infer<typeof AirSource>;

/**
 * How long to keep the schedule off the running order
 * generated from [HoldStationInput](../../../../data/contracts/director/director.types.ck)
 */
export const HoldStationInput = z.strictObject({
    minutes: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1).max(1440))
        .optional()
        .describe(
            'How long the hold lasts, from now. ABSENT means until it is released by hand, which is the answer for an operator who does not know yet — a day is the ceiling because a hold nobody remembers setting is worse than one that lapses',
        ),
});
export type HoldStationInput = z.infer<typeof HoldStationInput>;

/**
 * What the station does when the running order runs out
 * generated from [StationOnEnd](../../../../data/contracts/director/director.types.ck)
 */
export const StationOnEnd = z.enum(['extend', 'repeat', 'stop']);
export type StationOnEnd = z.infer<typeof StationOnEnd>;

/**
 * Where an item of the running order has got to. `handed` is a promise and `airing` is a fact, which is the distinction everything here is built around. The three terminal states that are not `played` are three different facts on a page that has to say why the station is silent: `skipped` is the station passing over an item it reached, `removed` is an operator taking one out before its turn, and `unavailable` is a record the station could not obtain the audio for — the only one of the three an operator can act on, since it names a copy rather than a decision
 * generated from [StationItemState](../../../../data/contracts/director/director.types.ck)
 */
export const StationItemState = z.enum(['planned', 'handed', 'airing', 'played', 'skipped', 'unavailable', 'removed']);
export type StationItemState = z.infer<typeof StationItemState>;

/**
 * Change who is presenting the broadcast that is on air
 * generated from [SetStationHostInput](../../../../data/contracts/director/director.types.ck)
 */
export const SetStationHostInput = z.strictObject({
    personaId: z
        .string()
        .min(1)
        .max(100)
        .optional()
        .describe(
            'Who hosts it from here on. Absent hands it back to whichever persona the station has on air, which is what a broadcast that never named one already does',
        ),
});
export type SetStationHostInput = z.infer<typeof SetStationHostInput>;

/**
 * Put something the station says into the running order
 * generated from [AddStationSegmentInput](../../../../data/contracts/director/director.types.ck)
 */
export const AddStationSegmentInput = z.strictObject({
    segmentId: z.string().min(1).max(100),
    atIndex: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .optional()
        .describe('Where to put it. Absent puts it at the end. A position already handed to the player is refused'),
    overAtMs: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(600000))
        .optional()
        .describe(
            'Play it OVER the record that follows, this far into it, rather than in the gap before it. Absent plays it between two records, which is the simpler path',
        ),
});
export type AddStationSegmentInput = z.infer<typeof AddStationSegmentInput>;

/**
 * Put a catalog record into the running order. Refused at the door — 404 for a record the catalog does not hold, 422 for one whose audio is not local yet — rather than accepted and left to fail when it comes round
 * generated from [AddStationTrackInput](../../../../data/contracts/director/director.types.ck)
 */
export const AddStationTrackInput = z.strictObject({
    trackId: z.uuid(),
    atIndex: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .optional()
        .describe('Where to put it. Absent puts it at the end. A position already handed to the player is refused'),
});
export type AddStationTrackInput = z.infer<typeof AddStationTrackInput>;

/**
 * Move an item within the running order
 * generated from [MoveStationItemInput](../../../../data/contracts/director/director.types.ck)
 */
export const MoveStationItemInput = z.strictObject({
    toIndex: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)),
});
export type MoveStationItemInput = z.infer<typeof MoveStationItemInput>;

/**
 * Add tracks to the running order now, rather than waiting for it to run short
 * generated from [ExtendStationInput](../../../../data/contracts/director/director.types.ck)
 */
export const ExtendStationInput = z.strictObject({
    count: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1).max(100)).optional(),
});
export type ExtendStationInput = z.infer<typeof ExtendStationInput>;

/**
 * Throw away everything the player is not already holding and programme it again. Unlike a shuffle, the records themselves change; unlike putting the station on air, the broadcast continues
 * generated from [ReplanStationInput](../../../../data/contracts/director/director.types.ck)
 */
export const ReplanStationInput = z.strictObject({
    count: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1).max(100))
        .optional()
        .describe('How many records to programme. Absent is roughly an hour'),
    brief: z
        .string()
        .max(500)
        .optional()
        .describe(
            "What the station should play from here on, in your own words. Absent keeps whatever this broadcast was already asked for; an empty string CLEARS it, which hands the programming back to the station's ordinary rotation. It steers every later refill too, not just this one batch",
        ),
});
export type ReplanStationInput = z.infer<typeof ReplanStationInput>;

/**
 * A kind of break an operator can ask for by name. Only the kinds that need nothing but a moment to be written: a welcome, a changeover or a dedication is ABOUT something that happened, and the station asks for those itself
 * generated from [RequestableBreakKind](../../../../data/contracts/director/director.types.ck)
 */
export const RequestableBreakKind = z.enum(['news', 'weather', 'almanac', 'talkbreak', 'story', 'jingle']);
export type RequestableBreakKind = z.infer<typeof RequestableBreakKind>;

/**
 * How soon a requested break wants to be heard. `interrupt` and `next` are written and spoken before they take a place in the running order, so they cannot reach their slot unready; `interrupt` lands at the first boundary that leaves time to write and speak it, `next` between the record on air and the one after. `soon` and `whenever` are planted like a break the station planned for itself, within a few records or at the next ordinary slot
 * generated from [BreakUrgency](../../../../data/contracts/director/director.types.ck)
 */
export const BreakUrgency = z.enum(['interrupt', 'next', 'soon', 'whenever']);
export type BreakUrgency = z.infer<typeof BreakUrgency>;

/**
 * What the station made of a request to say something
 * generated from [StationBreakRequest](../../../../data/contracts/director/director.types.ck)
 */
export const StationBreakRequest = z.strictObject({
    accepted: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .describe(
            'False is an ordinary answer rather than a failure: breaks are off, there is no voice, nothing on this station writes that kind, the same request was taken moments ago, or the running order has no room',
        ),
    requestId: z.string().optional().describe('The request as it was written down. Present whenever accepted'),
    segmentId: z
        .string()
        .optional()
        .describe(
            'The break it became. Present whenever accepted. Accepted is not aired: a bulletin with no story left unread is still passed over when it is written',
        ),
    atIndex: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .optional()
        .describe('Where it went in the running order. Absent for `interrupt` and `next`, which take a place only once their audio exists'),
    reason: z.string().optional().describe("Why it was declined, in the station's own words"),
});
export type StationBreakRequest = z.infer<typeof StationBreakRequest>;

/**
 * Where a route starts and where it ends, as artist names
 * generated from [RoutePreviewInput](../../../../data/contracts/director/director.types.ck)
 */
export const RoutePreviewInput = z.strictObject({
    from: z.string().min(1).max(200).describe('The artist to start at. The library has to hold a record by them'),
    to: z.string().min(1).max(200).describe('The artist to end at. The library has to hold a record by them'),
});
export type RoutePreviewInput = z.infer<typeof RoutePreviewInput>;

/**
 * One artist on a route, and how it connects to the one before
 * generated from [RouteStop](../../../../data/contracts/director/director.types.ck)
 */
export const RouteStop = z.strictObject({
    artist: z.string().max(200),
    link: z
        .enum(['credit', 'similar'])
        .optional()
        .describe(
            'How this stop connects to the one before: a record the two are credited on together, or a similarity source naming them alike. Absent on the first stop',
        ),
    sharedTitle: z.string().max(500).optional().describe('For a shared credit, the record they share'),
    sharedLead: z.string().max(200).optional().describe("For a shared credit, that record's lead artist"),
    source: z.string().max(200).optional().describe('For a similarity link, the plugin whose answer it was, by id'),
    sourceName: z.string().max(200).optional().describe('The same plugin by the name it gives itself, when the station still has it'),
});
export type RouteStop = z.infer<typeof RouteStop>;

/**
 * Change how the station decides to be on air
 * generated from [SetStationAirInput](../../../../data/contracts/director/director.types.ck)
 */
export const SetStationAirInput = z.strictObject({
    airMode: AirMode,
});
export type SetStationAirInput = z.infer<typeof SetStationAirInput>;

/**
 * What the station is airing, and whether it is driving at all
 * generated from [StationAir](../../../../data/contracts/director/director.types.ck)
 */
export const StationAir = z.strictObject({
    active: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .describe('False means the station was stood down. What it was playing is remembered so the console can still say what it was'),
    airMode: AirMode.describe(
        'What puts the station on air. In `audience` mode a station that is active with a full running order is still silent while nobody is connected, which is the intended state and not a fault',
    ),
    name: z.string().max(200).optional().describe('What is on. Absent before the station has ever been given anything to play'),
    source: z.string().max(50).optional().describe('Who built what is on: `import` or `director`'),
    remaining: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('Items left before the running order runs out and `onEnd` decides what happens'),
    slotId: z
        .string()
        .max(100)
        .optional()
        .describe('Which slot of the schedule this broadcast belongs to. Absent means nothing scheduled it, which is every station with no schedule'),
    airSource: AirSource.describe('Who is driving the station right now'),
    held: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .describe(
            'Whether the schedule has been told to leave this broadcast alone. A takeover is otherwise replaced when the block it started inside ends',
        ),
    holdUntil: z
        .string()
        .min(24)
        .max(24)
        .optional()
        .describe(
            'When that hold lapses, as an ISO-8601 instant. ABSENT WHILE `held` IS TRUE means until it is released by hand, which is a real state rather than a missing value — `Infinity` is not a thing JSON can carry, so the two facts are two fields',
        ),
    quietRecords: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1).max(500))
        .optional()
        .describe(
            'How many more records the station keeps its own breaks off the air for. Absent is not quiet. It counts down as each record starts, so it only runs while somebody can hear it, and ends by itself',
        ),
});
export type StationAir = z.infer<typeof StationAir>;

/**
 * Put the station on air, building its running order from the top
 * generated from [PutOnAirInput](../../../../data/contracts/director/director.types.ck)
 */
export const PutOnAirInput = z.strictObject({
    pluginId: z
        .string()
        .min(1)
        .max(200)
        .optional()
        .describe('The plugin whose playlist to build from. Absent starts empty and lets the station generate its own programming'),
    playlistId: z
        .string()
        .min(1)
        .max(400)
        .optional()
        .describe(
            'Required alongside `pluginId`. The playlist is READ at this moment rather than copied, so it is never edited by having been aired',
        ),
    chartId: z
        .string()
        .min(1)
        .max(400)
        .optional()
        .describe(
            'A published chart to build from instead, as `pluginId:chartId`. An ALTERNATIVE to `pluginId` and `playlistId` rather than a companion: a chart names records where a playlist names copies, so its entries are looked up and ingested before they can air, and a station with `rotation.discover` off can play almost none of one',
        ),
    chartOrder: z
        .enum(['countdown', 'ranked', 'unordered'])
        .optional()
        .describe(
            "Which way round to play it. `countdown` opens on the lowest rank and ends on number one, which is the shape a chart show has; `ranked` walks the published document from the top; `unordered` leaves the sequence to the station's own artist spacing. Absent is `countdown`. Ignored without `chartId`",
        ),
    chartPositions: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            'Whether the host says where the chart placed each record it named: "number seven on the Hot 100". Absent is yes. Set it false to air a chart without its positions read out. A record no chart named has no position to say whatever this says',
        ),
    beds: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            'Whether the breaks the station writes during this broadcast air over a music bed from the library: one scoped to the slot or host on air, or else one scoped to nobody. Absent is yes, wherever the library holds a bed for it. False keeps every break dry',
        ),
    concerts: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            "Whether the host may mention an artist's next show near the station, when the record either side of a break is theirs and a concert plugin knows of one. Absent is no",
        ),
    mixFlow: MixFlow.optional().describe(
        "The rules this broadcast's records pass before they air: blocks, limits on a genre's share or count, records it requires. The station enforces them on every record it proposes; a listener's request and what follows it are never judged or counted. Absent is no flow",
    ),
    festivalId: z
        .uuid()
        .optional()
        .describe(
            'The festival this broadcast is built around, from `GET /festivals`. It plays the acts on the bill and its host may talk about the festival, from what the station holds about it, until its last day. Absent is no festival',
        ),
    artistListIds: z
        .array(z.uuid())
        .max(8)
        .optional()
        .describe(
            'The lists of artists this broadcast plays from, from `GET /artist-lists`. Everyone on them, and every act the brief names, is one pool, and whoever has been off air longest comes first. What the brief rules out stays out. Absent or empty is none',
        ),
    albumId: z
        .uuid()
        .optional()
        .describe(
            'An album the library holds, to play in the order it was made: by disc, then by track, with any record nobody numbered after the rest. An ALTERNATIVE to every source above, and like a station playlist its records air from whichever provider serves a copy. Pair it with `mode: feature` to play it whole, with no breaks and no blends',
        ),
    routeFrom: z
        .string()
        .min(1)
        .max(200)
        .optional()
        .describe(
            'Start a route at this artist and travel to `routeTo` through artists the library holds, one record each, every step a record two of them share or a similarity source naming them alike. Send both or neither, and nothing else that names a source. Preview it first with `/director/route/preview`, which also makes this quicker',
        ),
    routeTo: z.string().min(1).max(200).optional().describe('Where a route ends. See `routeFrom`'),
    stationPlaylistId: z
        .uuid()
        .optional()
        .describe(
            "A playlist the station owns to build from instead. An ALTERNATIVE to `pluginId` and `playlistId`, and to `chartId`: its records are the library's own, so each airs from whichever provider serves a copy, and a row the library does not hold yet is left out",
        ),
    name: z
        .string()
        .min(1)
        .max(200)
        .optional()
        .describe(
            'What to call this broadcast. Absent names it after the chart, or after the plugin, since only the surface that listed the source knows its own name for it; with neither, after its brief, cut at a word to fit, and with no brief either, "The station"',
        ),
    brief: z
        .string()
        .max(500)
        .optional()
        .describe(
            'What the station should play, in your own words: "heavy metal hits". It steers every refill for as long as this broadcast runs, not just the first batch, and it needs a model to programme with. Absent programmes the station the way its own rules do',
        ),
    personaId: z
        .string()
        .min(1)
        .max(100)
        .optional()
        .describe(
            'Who is hosting this broadcast. It rides the running order for as long as the broadcast does, so the presenter cannot drift back mid-show. Absent uses whichever persona the station has on air',
        ),
    eraFrom: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1900).max(2100))
        .optional()
        .describe(
            'The earliest release year this broadcast plays. Absent means no lower bound, and a record whose year the catalog does not know is played whatever the period',
        ),
    eraTo: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1900).max(2100))
        .optional()
        .describe('The latest release year, on the same terms. Set with `eraFrom` for a decade; either may stand alone'),
    moods: z
        .array(z.enum(['love', 'happiness', 'comfort', 'sadness', 'loneliness', 'anger', 'fear']))
        .max(4)
        .optional()
        .describe(
            'The moods this broadcast leans into, as stages in order across the schedule slot it fills. Off the schedule, only the first is used. Records a model has judged to be in the mood are a little more likely to be picked; nothing is ever kept off the air for it. Absent or empty is no lean',
        ),
    energyStages: z
        .array(z.enum(['low', 'medium', 'high']))
        .max(4)
        .optional()
        .describe(
            "The energy this broadcast leans to, as stages in order across the schedule slot it fills. Off the schedule, only the first is used. Records measured in the stage's third of those being chosen between are a little more likely to be picked; nothing is ever kept off the air for it. Absent or empty is no lean",
        ),
    avoidMoods: z
        .array(z.enum(['love', 'happiness', 'comfort', 'sadness', 'loneliness', 'anger', 'fear']))
        .max(6)
        .optional()
        .describe(
            'The moods this broadcast steers away from, for the whole of it. Records a model has judged to be in one are less likely to be picked, half as likely; nothing is ever kept off the air for it. Absent or empty avoids nothing',
        ),
    breaks: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            "Whether the host talks between the records. Absent is the mode's own answer: a `rotation` talks and a `setlist` does not. Set it true on a `setlist` for a countdown with a host, which talks as often as the station does while the records play exactly as the setlist has them. A `feature` stays silent whatever this says",
        ),
    callins: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            'Whether somebody phones in during this broadcast. A call is a short programme rather than a break: a few turns in a few voices, entering the running order as one block, spaced by `rotation.callinEveryMinutes`. Absent is no calls: there is no station-wide default behind it',
        ),
    mixInSimilar: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            "Whether records that sound like the ones on this playlist are mixed in among them, one every `rotation.mixInEvery` records, found through the similarity plugin. The playlist still plays in full and in its own order around them. Absent takes the station's own setting, which is off. A setlist and a feature never have anything mixed in",
        ),
    requestShow: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            "Whether this is a request show: the station plays as it otherwise would until a listener's request is placed, then replaces what was planned behind the request with records that sound like it, found through the similarity plugin. A second request waits for the first one's records to play out. Absent is no: there is no station-wide default behind it. A `setlist` or a `feature` never has a request followed, since that would throw its own sequence away",
        ),
    requestFollowOn: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(10))
        .optional()
        .describe('How many records follow each request on a request show. Absent is 4. Ignored unless `requestShow` is true'),
    requestCooldownMinutes: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(1440))
        .optional()
        .describe(
            "Minutes one listener waits between requests during this broadcast, in place of the station's `requests.cooldownMinutes`. Absent keeps the station's. A party night wants it short",
        ),
    requestMaxOpen: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1).max(20))
        .optional()
        .describe(
            "How many requests may be waiting at once during this broadcast, in place of the station's `requests.maxOpen`. Absent keeps the station's",
        ),
    repeatWindowDays: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(365))
        .optional()
        .describe(
            "Days a record rests after airing before this broadcast may play it again, in place of the station's `rotation.repeatWindowDays`. 0 lifts the window. Absent keeps the mode's own answer: the station's for a `rotation`, none for a `setlist` or a `feature`. A lift never reaches a dislike or a never-play rule",
        ),
    artistCooldownMinutes: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(1440))
        .optional()
        .describe(
            "Minutes an artist rests after airing during this broadcast, in place of the station's `rotation.artistCooldownMinutes`. 0 lifts the cooldown, which is what an hour of one artist needs first. Absent keeps the mode's own answer, on `repeatWindowDays`' terms",
        ),
    maxPerArtist: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(100))
        .optional()
        .describe(
            "Most records by one artist in each batch the station programmes for this broadcast, in place of the station's `rotation.maxPerArtist`. 0 lifts the cap. Absent keeps the mode's own answer, on `repeatWindowDays`' terms",
        ),
    writerOrder: z
        .enum(['model', 'station'])
        .optional()
        .describe(
            "Which writer is asked first for this broadcast's breaks, in place of the station's `llm.breakWriterOrder`: `model`, with the station's own words underneath, or `station`, the phrasings, headlines and stories as written with the model underneath. Absent keeps the station's setting. Changes nothing while the model is switched off",
        ),
    mode: StationMode.optional(),
    onEnd: StationOnEnd.optional(),
});
export type PutOnAirInput = z.infer<typeof PutOnAirInput>;

/**
 * One item of the live running order, and where it has got to
 * generated from [StationOrderItem](../../../../data/contracts/director/director.types.ck)
 */
export const StationOrderItem = z.strictObject({
    id: z.string().min(1).max(100).describe('What an edit names, what rides through the player, and what comes back on its readings'),
    kind: z.enum(['track', 'segment']).describe('Whether this is a record or something the station says: an ident, a stinger, a talk break'),
    state: StationItemState,
    title: z.string().min(1).max(400).describe("The record's title, or the segment's label. What the mount is labelled with while it airs"),
    artists: z.array(z.string().min(1).max(200)).describe('Empty for a segment, which has no artist'),
    durationMs: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)).optional(),
    pluginId: z.string().min(1).max(200).optional().describe('Absent on a segment: the station serves its own audio'),
    externalId: z.string().min(1).max(400).optional().describe('Absent on a segment'),
    album: z.string().max(400).optional(),
    artworkUrl: z.string().max(2000).optional(),
    year: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0)).optional(),
    trackId: z.string().max(100).optional().describe('The canonical catalog track, when this is one the catalog holds'),
    artistId: z
        .string()
        .max(100)
        .optional()
        .describe(
            'The canonical artist behind that track, so a console can reach their page from the running order. Absent on a segment, and on a record the catalog has never seen',
        ),
    albumId: z
        .string()
        .max(100)
        .optional()
        .describe(
            'The release that track was ingested inside. Absent for the two reasons above and for a third: a single ingested outside any release has none',
        ),
    rating: Rating.optional().describe(
        'What the station thinks of this record, read as the order is drawn rather than stored on it. Absent on a segment, and on a record the catalog has never seen',
    ),
    mixedIn: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            'The station chose this record to sound like the playlist around it, rather than the playlist naming it. Absent on everything the playlist named, and on a segment',
        ),
    followsRequest: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe("The station chose this record to follow a listener's request, on a request show. Absent on everything else, and on a segment"),
    segmentId: z.string().min(1).max(100).optional().describe('Which segment this plays. Present only on a segment'),
    segmentState: z.enum(['planned', 'writing', 'written', 'rendering', 'ready', 'failed', 'gone']).optional(),
    playable: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe('Whether the station can actually air this segment. One that cannot is SKIPPED when it comes round, rather than held open'),
    segmentError: z.string().max(2000).optional().describe('Why this segment will not air, in a sentence. Present only on a failed one'),
    segmentWriter: z
        .string()
        .max(200)
        .optional()
        .describe("What decided the words: the station's own templates, or the model that wrote them. Absent on a recording somebody made"),
    scriptId: z
        .uuid()
        .optional()
        .describe(
            'The newest written attempt behind this segment, which is the words that air and the attempt a rating of this break lands on. Absent on a record, on a recording nobody wrote, and on a break not written yet',
        ),
    scriptRating: ScriptRating.optional().describe(
        'What the operator thought of that attempt. Absent means nobody has said, which `neutral` does not, and a rewrite starts unrated',
    ),
    overAtMs: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .optional()
        .describe(
            'Heard OVER the record that follows, this far into it, with the music ducked under it. Such an item is never handed to the player in its own right',
        ),
    overEndOf: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            'Present with `overAtMs` when the item is heard over the END of the record BEFORE it instead, that far into that record, ending as it ends. Absent for every other talk-over',
        ),
});
export type StationOrderItem = z.infer<typeof StationOrderItem>;

/**
 * Ask the station to say something. The station decides where it goes, and may decline
 * generated from [RequestStationBreakInput](../../../../data/contracts/director/director.types.ck)
 */
export const RequestStationBreakInput = z.strictObject({
    kind: RequestableBreakKind,
    urgency: BreakUrgency.default('next'),
    topic: z
        .string()
        .min(1)
        .max(100)
        .optional()
        .describe(
            "What it is about, as a format clock band names it: a news category's key for a bulletin, a place's key for a forecast. A key that matches nothing is passed over when the break is written rather than read out under the wrong name",
        ),
});
export type RequestStationBreakInput = z.infer<typeof RequestStationBreakInput>;

/**
 * A route between two artists, or the news that there is none
 * generated from [ArtistRoute](../../../../data/contracts/director/director.types.ck)
 */
export const ArtistRoute = z.strictObject({
    found: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .describe("False when either end is not an artist the library holds a record by, or no route turned up within the search's bounds"),
    stops: z.array(RouteStop).describe('In order, the first artist first. Empty when nothing was found'),
    factual: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe('How many hops rest on a record the two artists share'),
    similar: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0))
        .describe("How many hops rest on a similarity source's opinion"),
});
export type ArtistRoute = z.infer<typeof ArtistRoute>;

/**
 * The station's live running order: what is airing, item by item
 * generated from [StationOrder](../../../../data/contracts/director/director.types.ck)
 */
export const StationOrder = z.strictObject({
    name: z.string().max(200).describe('What is on, for a console to draw. A label for this broadcast rather than the name of a stored object'),
    brief: z
        .string()
        .max(500)
        .optional()
        .describe(
            'What the operator asked the station to play, in their own words. It keeps steering every refill until the station is put on air again, so a console should show it rather than only accept it',
        ),
    personaId: z
        .string()
        .max(100)
        .optional()
        .describe('Who is hosting this broadcast, when it named somebody. Absent means whichever persona the station has on air'),
    personaLabel: z
        .string()
        .max(200)
        .optional()
        .describe('What that host is called, resolved as the order is read so a console need not fetch the persona list to draw a name'),
    coHostPersonaIds: z
        .array(z.string().max(100))
        .max(3)
        .optional()
        .describe('Who presents beside the host on this broadcast, in order: the co-hosts the schedule put on for tonight. Absent is one voice'),
    mode: StationMode,
    onEnd: StationOnEnd,
    source: z.string().min(1).max(50).describe('Who built it: `import`, `chart` or `director`'),
    sourcePluginId: z.string().max(200).optional().describe('Where more material is pulled from, when it came from a playlist'),
    sourcePlaylistId: z
        .string()
        .max(400)
        .optional()
        .describe('The playlist it was built from. With no `sourcePluginId`, a playlist the station owns'),
    sourceChartId: z
        .string()
        .max(400)
        .optional()
        .describe(
            'The published chart this broadcast was built from, qualified with the plugin that offered it. Provenance rather than a binding: a chart is a fixed document, so it is read once and never topped up from',
        ),
    requestShow: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe('Whether this is a request show, on which each listener request is followed by records like it. Absent is an ordinary show'),
    requestFollowOn: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(10))
        .optional()
        .describe('How many records follow each request on a request show. Present only on one'),
    items: z.array(StationOrderItem),
});
export type StationOrder = z.infer<typeof StationOrder>;
