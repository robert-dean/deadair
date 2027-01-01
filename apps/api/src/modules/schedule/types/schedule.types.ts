import { z } from 'zod';
import { MixFlow } from './mix.types.js';
import { PackImportPlan } from '../../topics/types/topics.types.js';

/**
 * A host who sits in on a slot on some nights, saying whose show it usually is
 * generated from [SlotGuestHost](../../../../data/contracts/schedule/schedule.types.ck)
 */
export const SlotGuestHost = z.strictObject({
    personaId: z.string().min(1).max(100).describe('Who sits in. A host; a caller or a guest who drops by can never present a show'),
    days: z
        .array(z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(6)))
        .optional()
        .describe('The nights they present, by the weekday the night begins on, Sunday 0. Send this or `everyN`, not both'),
    everyN: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(2).max(366))
        .optional()
        .describe("Or at random: about one of this slot's nights in this many, on nights nobody can predict. 7 is about one in seven"),
    cooldownDays: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(366))
        .optional()
        .describe(
            'With `everyN`, the fewest days between two of their nights. Absent is half of `everyN`, so even one in seven never lands two nights running',
        ),
});
export type SlotGuestHost = z.infer<typeof SlotGuestHost>;

/**
 * Somebody who presents beside a slot's host, every night or some of them
 * generated from [SlotCoHost](../../../../data/contracts/schedule/schedule.types.ck)
 */
export const SlotCoHost = z.strictObject({
    personaId: z.string().min(1).max(100).describe('Who co-presents. A host; a caller or a guest who drops by can never present a show'),
    days: z
        .array(z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(6)))
        .optional()
        .describe(
            'The nights they co-present, by the weekday the night begins on, Sunday 0. Absent with no `everyN` is every night. Send this or `everyN`, not both',
        ),
    everyN: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(2).max(366))
        .optional()
        .describe("Or as a visitor: about one of this slot's nights in this many, on nights nobody can predict"),
    cooldownDays: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(366))
        .optional()
        .describe('With `everyN`, the fewest days between two of their nights. Absent is half of `everyN`'),
});
export type SlotCoHost = z.infer<typeof SlotCoHost>;

/**
 * Which day a special comes round on. `ruleKind` says how, and which of the fields beside it count
 * generated from [SpecialRecurrence](../../../../data/contracts/schedule/schedule.types.ck)
 */
export const SpecialRecurrence = z.strictObject({
    ruleKind: z
        .enum(['fixed', 'weekday', 'easter', 'calendar', 'dates'])
        .describe(
            '`fixed` is the same date every year, from `month` and `day`. `weekday` is the nth of a weekday in a month, from `month`, `ordinal` and `weekday`. `easter` is so many days from Western Easter Sunday, from `offsetDays`. `calendar` is a date in another calendar, from `calendar`, `calendarMonth` and `day`. `dates` is a list of dates, for what none of those can work out',
        ),
    month: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1).max(12)).optional(),
    day: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1).max(31))
        .optional()
        .describe("The day of the month, in the rule's own calendar"),
    ordinal: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(-1).max(5))
        .optional()
        .describe('Which of that weekday in the month: 1 to 5, or -1 for the last. The fourth Thursday of November is `4`'),
    weekday: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(6))
        .optional()
        .describe('0 is Sunday'),
    offsetDays: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(-60).max(60))
        .optional()
        .describe('Days from Easter Sunday: 0 is the day itself and -2 is Good Friday'),
    calendar: z
        .enum(['hebrew', 'islamic-umalqura'])
        .optional()
        .describe('`islamic-umalqura` is calculated, so a community going by the sighted moon may keep the day a day either side of it'),
    calendarMonth: z.string().min(1).max(40).optional().describe('The month in that calendar, as `GET /schedule/occasions` lists them'),
    dates: z.array(z.string().min(10).max(10)).max(100).optional().describe('As `YYYY-MM-DD`. These run out, so a list needs refreshing'),
});
export type SpecialRecurrence = z.infer<typeof SpecialRecurrence>;

/**
 * A window of the station's day to draw
 * generated from [ScheduleTimetableQuery](../../../../data/contracts/schedule/schedule.types.ck)
 */
export const ScheduleTimetableQuery = z.strictObject({
    from: z
        .string()
        .min(10)
        .max(10)
        .optional()
        .describe(
            "The first day to draw, as `YYYY-MM-DD` on the station's own calendar. Absent means the station's today, which is the only way a caller that does not know the station's timezone can anchor",
        ),
    days: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1).max(31))
        .optional()
        .describe('How many days from `from`. Defaults to a week'),
});
export type ScheduleTimetableQuery = z.infer<typeof ScheduleTimetableQuery>;

/**
 * One block: this slot, on this day, between these two times
 * generated from [ScheduleOccurrence](../../../../data/contracts/schedule/schedule.types.ck)
 */
export const ScheduleOccurrence = z.strictObject({
    slotId: z.string().min(1).max(100),
    label: z.string().max(200),
    start: z
        .string()
        .min(19)
        .max(19)
        .describe(
            "`YYYY-MM-DD HH:mm:ss` on the station's own clock, deliberately carrying no timezone offset: it is a reading rather than a moment, so it draws as written wherever the console is running",
        ),
    end: z.string().min(19).max(19).describe('The same, exclusive. Every block stays inside one day, so a slot running past midnight arrives as two'),
    live: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe('Whether the block is a booked live show, when a presenter is meant to take the air through the live input. Absent is no'),
    description: z
        .string()
        .max(300)
        .optional()
        .describe(
            "What the show is, for the people listening, as its slot describes it. Absent when the slot has none, and nothing stands in for it: never the slot's brief, which is the presenter's",
        ),
});
export type ScheduleOccurrence = z.infer<typeof ScheduleOccurrence>;

/**
 * Where a slot that resumes its playlist will pick it up. Empty when it would start from the top: the slot does not resume, has no playlist, has aired nothing from it yet, or the last record it aired is no longer on it
 * A part of a slot that applying it to the show on air can change, or has to leave for its next occurrence
 * generated from [ScheduleSlotPart](../../../../data/contracts/schedule/schedule.types.ck)
 */
export const ScheduleSlotPart = z.enum(['name', 'brief', 'era', 'moods', 'avoidMoods', 'rules', 'host', 'coHosts', 'source', 'mode', 'onEnd']);
export type ScheduleSlotPart = z.infer<typeof ScheduleSlotPart>;

/**
 * generated from [SlotPlaylistPosition](../../../../data/contracts/schedule/schedule.types.ck)
 */
export const SlotPlaylistPosition = z.strictObject({
    title: z
        .string()
        .max(500)
        .optional()
        .describe(
            "The record the slot opens on next time, as the playlist names it. The station's rules still apply when it opens, so one it will not play by then is passed over",
        ),
    artist: z.string().max(500).optional().describe('Its lead artist'),
});
export type SlotPlaylistPosition = z.infer<typeof SlotPlaylistPosition>;

/**
 * A schedule as one file, to hand to another station. Each entry is a slot as this API writes it, with
 * `personaKey` for `personaId`, `stationPlaylistName` for `sourceStationPlaylistId`, `personaKey` on each
 * co-host and guest host, and keys in place of ids in `rotatingHosts`, since an id means nothing elsewhere. Each is read when it is imported, so one a
 * station cannot use is reported rather than refusing the file
 * generated from [SchedulePack](../../../../data/contracts/schedule/schedule.types.ck)
 */
export const SchedulePack = z.strictObject({
    format: z.literal('deadair.schedule').describe('Says the file is a schedule file'),
    version: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1))
        .describe("The version of the document's shape. This station reads version 1"),
    name: z.string().min(1).max(100).describe('What the file is, as whoever made it would describe it'),
    slots: z.array(z.record(z.string(), z.unknown())).max(500),
});
export type SchedulePack = z.infer<typeof SchedulePack>;

/**
 * One stretch of the station's day: from this time, on these days, the station plays this
 * generated from [ScheduleSlot](../../../../data/contracts/schedule/schedule.types.ck)
 */
export const ScheduleSlot = z.strictObject({
    id: z.string().min(1).max(100),
    label: z.string().max(200).describe("What the operator calls this stretch of the day. Becomes the broadcast's name"),
    startsAtMinutes: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(1439))
        .describe("When it starts, as minutes past midnight on the station's clock"),
    endsAtMinutes: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(1439))
        .describe(
            'When it stops, in the same terms. Before the start means the block runs past midnight, which is ordinary for a late show; equal to it means a full twenty-four hours',
        ),
    days: z
        .array(z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(6)))
        .optional()
        .describe('The weekdays it runs on, Sunday 0. Absent or empty means every day'),
    sourcePluginId: z
        .string()
        .max(200)
        .optional()
        .describe('The plugin the records come from. Absent, with no playlist, is a slot the station fills itself'),
    sourcePlaylistId: z.string().max(500).optional(),
    sourceChartId: z
        .string()
        .max(400)
        .optional()
        .describe(
            'A published chart to play instead, as `pluginId:chartId`. An ALTERNATIVE to the playlist pair rather than a companion, and it wins if both are sent: a playlist names copies the station can already fetch and a chart names records it has to look up',
        ),
    sourceChartOrder: z
        .enum(['countdown', 'ranked', 'unordered'])
        .optional()
        .describe('Which way round that chart is played. Absent is `countdown`, which ends on number one. Ignored without `sourceChartId`'),
    sourceStationPlaylistId: z
        .uuid()
        .optional()
        .describe(
            "A playlist the station owns to play instead, read from the station's own library when the block starts rather than from a provider. An ALTERNATIVE to the playlist pair, which it wins over, and to `sourceChartId`, which wins over it",
        ),
    personaId: z.string().max(100).optional().describe("Who hosts this stretch of the day. Absent means the station's own active persona"),
    brief: z
        .string()
        .max(500)
        .optional()
        .describe(
            "What this stretch of the day is asked to play, in the operator's own words. The same ceiling `PutOnAirInput.brief` has, because a changeover builds one of those from this and the two boxes are one field set on the console",
        ),
    description: z
        .string()
        .max(300)
        .optional()
        .describe(
            "What the show is, in a sentence or two, for the people listening: the timetable and now playing show it. Plain text, written by the operator, and never read into a prompt, which is what keeps it apart from `brief`, the presenter's own instruction that no listener is shown. Absent or empty is none, and nothing stands in for it. A rewrite that leaves it out keeps what the slot had; an empty string clears it",
        ),
    eraFrom: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1900).max(2100))
        .optional()
        .describe(
            'The earliest release year this stretch of the day plays. Absent means no lower bound, and a record whose year the catalog does not know is played whatever the period',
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
            "The moods this stretch of the day leans into, as stages in order: the first for its opening stretch, the last for its close, each an equal share of the slot. Records a model has judged to be in the stage's mood are a little more likely to be picked; nothing is ever kept off the air for it. One mood leans the whole slot one way. Absent or empty is no lean",
        ),
    energyStages: z
        .array(z.enum(['low', 'medium', 'high']))
        .max(4)
        .optional()
        .describe(
            "The energy this stretch of the day leans to, as stages in order: the first for its opening stretch, the last for its close, each an equal share of the slot. `[low, medium, high]` builds up, `[high, low]` winds down, one value leans the whole slot. A record's energy is measured from its audio, and the records in the stage's third of those being chosen between are a little more likely to be picked; nothing is ever kept off the air for it. A rewrite that leaves it out keeps what the slot had; an empty list clears it",
        ),
    avoidMoods: z
        .array(z.enum(['love', 'happiness', 'comfort', 'sadness', 'loneliness', 'anger', 'fear']))
        .max(6)
        .optional()
        .describe(
            'The moods this stretch of the day steers away from, for the whole of it. Records a model has judged to be in one are less likely to be picked, half as likely; nothing is ever kept off the air for it, and a never-play rule is the way to refuse a genre outright. Absent or empty avoids nothing',
        ),
    breaks: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            "Whether the host talks between the records during this stretch of the day. Absent is the mode's own answer: a `rotation` talks and a `setlist` does not. Set it true on a `setlist` for a chart countdown with a host, which talks as often as the station does while the records play exactly as the setlist has them. A `feature` stays silent whatever this says",
        ),
    callins: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            'Whether somebody phones in during this stretch of the day. Absent is no calls, exactly as it is when an operator puts a broadcast on air by hand; a `setlist` or a `feature` takes no calls whatever this says',
        ),
    mixInSimilar: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            "Whether records that sound like this slot's playlist are mixed in among its records, one every `rotation.mixInEvery` records. Absent leaves the station's own setting standing, exactly as it does when an operator airs a playlist by hand; a slot with no playlist, or a `setlist` or a `feature`, never mixes whatever this says",
        ),
    chartPositions: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            'Whether the host says where the chart placed each record it named: "number seven on the Hot 100". Absent is yes, exactly as it is when an operator puts a chart on air by hand. Set it false to air this slot\'s chart without its positions read out',
        ),
    beds: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            "Whether the breaks the station writes during this stretch of the day air over a music bed: one of the library's `bed` recordings scoped to this slot or its host, or else one scoped to nobody. Absent is yes, wherever the library holds a bed for it. False keeps this show's breaks dry. A rewrite that leaves it out keeps what the slot had",
        ),
    concerts: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            "Whether the host may mention an artist's next show near the station, when the record either side of a break is theirs and a concert plugin knows of one. Absent is no",
        ),
    mixFlow: MixFlow.optional().describe(
        "The rules this stretch of the day's records pass before they air, drawn as a flow of nodes and wires: blocks, limits on a genre's share or count, records it requires. The station enforces them itself, on every record it proposes, which a brief cannot promise. Absent or with no nodes is no flow, and the show plays exactly as it would without one. A rewrite that leaves it out keeps what the slot had",
    ),
    festivalId: z
        .uuid()
        .optional()
        .describe(
            'The festival this stretch of the day is built around, from `GET /festivals`. Its show plays the acts on the bill and its host may talk about the festival, from what the station holds about it, until its last day. Absent is no festival. Removing the festival clears this',
        ),
    artistListIds: z
        .array(z.uuid())
        .max(8)
        .optional()
        .describe(
            'The lists of artists this stretch of the day plays from, from `GET /artist-lists`. Everyone on them, and every act the brief names, is one pool, and whoever has been off air longest comes first. What the brief rules out stays out. Absent when the show uses none. On a write, leaving it out keeps the lists the slot has and an empty one clears them. Removing a list takes it off every slot',
        ),
    requestShow: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            'Whether this stretch of the day is a request show: each listener request placed in it is followed by records that sound like it, in place of what was planned. Absent is no. A `setlist` or a `feature` never has a request followed, since that would throw its own sequence away',
        ),
    requestFollowOn: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(10))
        .optional()
        .describe('How many records follow each request on a request show. Absent is 4. Ignored unless `requestShow` is true'),
    repeatWindowDays: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(365))
        .optional()
        .describe(
            "Days a record rests after airing before this stretch of the day may play it again, in place of the station's `rotation.repeatWindowDays`. 0 lifts the window. Absent keeps the mode's own answer: the station's for a `rotation`, none for a `setlist` or a `feature`. A lift never reaches a dislike or a never-play rule",
        ),
    artistCooldownMinutes: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(1440))
        .optional()
        .describe(
            "Minutes an artist rests after airing during this stretch of the day, in place of the station's `rotation.artistCooldownMinutes`. 0 lifts the cooldown, which is what an hour of one artist needs first. Absent keeps the mode's own answer, on `repeatWindowDays`' terms",
        ),
    maxPerArtist: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(100))
        .optional()
        .describe(
            "Most records by one artist in each batch the station programmes for this stretch of the day, in place of the station's `rotation.maxPerArtist`. 0 lifts the cap. Absent keeps the mode's own answer, on `repeatWindowDays`' terms",
        ),
    writerOrder: z
        .enum(['model', 'station'])
        .optional()
        .describe(
            "Which writer is asked first for this stretch of the day's breaks, in place of the station's `llm.breakWriterOrder`: `model`, with the station's own words underneath, or `station`, the phrasings, headlines and stories as written with the model underneath. Absent keeps the station's setting. Changes nothing while the model is switched off",
        ),
    startsOn: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional()
        .describe(
            'The first date this slot runs on, as `YYYY-MM-DD`, which makes it a SPECIAL rather than a weekly slot. On its dates a special takes over from the weekly schedule for its hours, and the weekly show resumes when it ends. Sent with `endsOn` or not at all',
        ),
    endsOn: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional()
        .describe('The last date it runs on, inclusive. `days` still applies in between, so the Fridays in December are a range and a mask'),
    recurrence: SpecialRecurrence.optional().describe(
        "The rule that says which day this slot runs on, which makes it a SPECIAL that comes round by itself, in place of `startsOn` and `endsOn`. It runs for its hours on each day the rule falls on the station's calendar, and takes over from the weekly schedule as any special does. Sent with no `days`, since the rule says which day. Rewriting a slot that has a rule without naming its dates or a rule keeps the rule",
    ),
    nextDate: z
        .string()
        .min(10)
        .max(10)
        .optional()
        .describe(
            "When a slot with a `recurrence` next runs, as `YYYY-MM-DD` on the station's calendar, counting today. Absent on any other slot, and when a list of dates has run out",
        ),
    coHosts: z
        .array(SlotCoHost)
        .max(8)
        .optional()
        .describe(
            "Who presents beside the slot's host, in order: every night, on fixed nights, or as a visitor who turns up at random. At most three are on any one night; a visitor who wins a night that is already full sits it out",
        ),
    guestHosts: z
        .array(SlotGuestHost)
        .max(8)
        .optional()
        .describe(
            "Hosts who sit in for this slot's own host on some nights, in precedence order: the first whose night it is takes it. A guest on fixed nights wins over one at random. Absent or empty is a slot its own host presents every time",
        ),
    rotatingHosts: z
        .array(z.string().min(1).max(100))
        .max(12)
        .optional()
        .describe(
            'Makes this a GUEST SLOT: hosts who take turns presenting it, one a night, so everybody on the list presents once in every run of that many nights, in an order nobody can predict and never the same host two nights running. Each presents it as their own show. A guest slot names no `personaId` of its own and takes no `guestHosts`; co-hosts still sit beside whoever presents. Only the night that is on says who it is. A rewrite that leaves it out keeps what the slot had; an empty list makes it an ordinary slot again',
        ),
    yearly: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            'Whether the special repeats every year on the same month and day, such as Halloween. Absent is a one-off. A yearly range may run past New Year and must be shorter than a year',
        ),
    live: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            "Whether this special is a LIVE SHOW: a presenter booked to take the air through the live input. At its start the station arms the input with the special's name, exactly as Go live on the Desk does, and its own programme carries on until the encoder is heard; at its end an input still waiting for anybody is disarmed, and a presenter on the air is never cut. Only a special can be one, and it names no source. Absent is no",
        ),
    resumePlaylist: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            "Whether a playlist slot picks its playlist up where it left off: each time it opens, it starts with the record after the last one from the playlist that aired, rather than from the top. Absent is no. A record no longer on the playlist starts it from the top again, and so does changing the slot's source. Ignored for a chart or a slot with no playlist",
        ),
    shufflePlaylist: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            "Whether a playlist slot plays its playlist in a shuffled order rather than the playlist's own. The order is drawn afresh each time the block opens, so an operator's takeover that ends inside the block draws it again. A slot that shuffles does not pick its playlist up where it left off, whatever resumePlaylist says. Absent is no. Ignored for a chart or a slot with no playlist",
        ),
    enabled: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            'Whether this slot runs. False keeps it without it ever going on air, and leaves it out of overlap until it is turned back on. Absent on a write leaves it as it is, and is on for a new slot',
        ),
    mode: z.enum(['rotation', 'setlist', 'feature']),
    onEnd: z.enum(['extend', 'repeat', 'stop']),
});
export type ScheduleSlot = z.infer<typeof ScheduleSlot>;

export const ScheduleSlotInput = z.strictObject({
    label: z.string().max(200).describe("What the operator calls this stretch of the day. Becomes the broadcast's name"),
    startsAtMinutes: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(1439))
        .describe("When it starts, as minutes past midnight on the station's clock"),
    endsAtMinutes: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(1439))
        .describe(
            'When it stops, in the same terms. Before the start means the block runs past midnight, which is ordinary for a late show; equal to it means a full twenty-four hours',
        ),
    days: z
        .array(z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(6)))
        .optional()
        .describe('The weekdays it runs on, Sunday 0. Absent or empty means every day'),
    sourcePluginId: z
        .string()
        .max(200)
        .optional()
        .describe('The plugin the records come from. Absent, with no playlist, is a slot the station fills itself'),
    sourcePlaylistId: z.string().max(500).optional(),
    sourceChartId: z
        .string()
        .max(400)
        .optional()
        .describe(
            'A published chart to play instead, as `pluginId:chartId`. An ALTERNATIVE to the playlist pair rather than a companion, and it wins if both are sent: a playlist names copies the station can already fetch and a chart names records it has to look up',
        ),
    sourceChartOrder: z
        .enum(['countdown', 'ranked', 'unordered'])
        .optional()
        .describe('Which way round that chart is played. Absent is `countdown`, which ends on number one. Ignored without `sourceChartId`'),
    sourceStationPlaylistId: z
        .uuid()
        .optional()
        .describe(
            "A playlist the station owns to play instead, read from the station's own library when the block starts rather than from a provider. An ALTERNATIVE to the playlist pair, which it wins over, and to `sourceChartId`, which wins over it",
        ),
    personaId: z.string().max(100).optional().describe("Who hosts this stretch of the day. Absent means the station's own active persona"),
    brief: z
        .string()
        .max(500)
        .optional()
        .describe(
            "What this stretch of the day is asked to play, in the operator's own words. The same ceiling `PutOnAirInput.brief` has, because a changeover builds one of those from this and the two boxes are one field set on the console",
        ),
    description: z
        .string()
        .max(300)
        .optional()
        .describe(
            "What the show is, in a sentence or two, for the people listening: the timetable and now playing show it. Plain text, written by the operator, and never read into a prompt, which is what keeps it apart from `brief`, the presenter's own instruction that no listener is shown. Absent or empty is none, and nothing stands in for it. A rewrite that leaves it out keeps what the slot had; an empty string clears it",
        ),
    eraFrom: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1900).max(2100))
        .optional()
        .describe(
            'The earliest release year this stretch of the day plays. Absent means no lower bound, and a record whose year the catalog does not know is played whatever the period',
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
            "The moods this stretch of the day leans into, as stages in order: the first for its opening stretch, the last for its close, each an equal share of the slot. Records a model has judged to be in the stage's mood are a little more likely to be picked; nothing is ever kept off the air for it. One mood leans the whole slot one way. Absent or empty is no lean",
        ),
    energyStages: z
        .array(z.enum(['low', 'medium', 'high']))
        .max(4)
        .optional()
        .describe(
            "The energy this stretch of the day leans to, as stages in order: the first for its opening stretch, the last for its close, each an equal share of the slot. `[low, medium, high]` builds up, `[high, low]` winds down, one value leans the whole slot. A record's energy is measured from its audio, and the records in the stage's third of those being chosen between are a little more likely to be picked; nothing is ever kept off the air for it. A rewrite that leaves it out keeps what the slot had; an empty list clears it",
        ),
    avoidMoods: z
        .array(z.enum(['love', 'happiness', 'comfort', 'sadness', 'loneliness', 'anger', 'fear']))
        .max(6)
        .optional()
        .describe(
            'The moods this stretch of the day steers away from, for the whole of it. Records a model has judged to be in one are less likely to be picked, half as likely; nothing is ever kept off the air for it, and a never-play rule is the way to refuse a genre outright. Absent or empty avoids nothing',
        ),
    breaks: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            "Whether the host talks between the records during this stretch of the day. Absent is the mode's own answer: a `rotation` talks and a `setlist` does not. Set it true on a `setlist` for a chart countdown with a host, which talks as often as the station does while the records play exactly as the setlist has them. A `feature` stays silent whatever this says",
        ),
    callins: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            'Whether somebody phones in during this stretch of the day. Absent is no calls, exactly as it is when an operator puts a broadcast on air by hand; a `setlist` or a `feature` takes no calls whatever this says',
        ),
    mixInSimilar: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            "Whether records that sound like this slot's playlist are mixed in among its records, one every `rotation.mixInEvery` records. Absent leaves the station's own setting standing, exactly as it does when an operator airs a playlist by hand; a slot with no playlist, or a `setlist` or a `feature`, never mixes whatever this says",
        ),
    chartPositions: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            'Whether the host says where the chart placed each record it named: "number seven on the Hot 100". Absent is yes, exactly as it is when an operator puts a chart on air by hand. Set it false to air this slot\'s chart without its positions read out',
        ),
    beds: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            "Whether the breaks the station writes during this stretch of the day air over a music bed: one of the library's `bed` recordings scoped to this slot or its host, or else one scoped to nobody. Absent is yes, wherever the library holds a bed for it. False keeps this show's breaks dry. A rewrite that leaves it out keeps what the slot had",
        ),
    concerts: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            "Whether the host may mention an artist's next show near the station, when the record either side of a break is theirs and a concert plugin knows of one. Absent is no",
        ),
    mixFlow: MixFlow.optional().describe(
        "The rules this stretch of the day's records pass before they air, drawn as a flow of nodes and wires: blocks, limits on a genre's share or count, records it requires. The station enforces them itself, on every record it proposes, which a brief cannot promise. Absent or with no nodes is no flow, and the show plays exactly as it would without one. A rewrite that leaves it out keeps what the slot had",
    ),
    festivalId: z
        .uuid()
        .optional()
        .describe(
            'The festival this stretch of the day is built around, from `GET /festivals`. Its show plays the acts on the bill and its host may talk about the festival, from what the station holds about it, until its last day. Absent is no festival. Removing the festival clears this',
        ),
    artistListIds: z
        .array(z.uuid())
        .max(8)
        .optional()
        .describe(
            'The lists of artists this stretch of the day plays from, from `GET /artist-lists`. Everyone on them, and every act the brief names, is one pool, and whoever has been off air longest comes first. What the brief rules out stays out. Absent when the show uses none. On a write, leaving it out keeps the lists the slot has and an empty one clears them. Removing a list takes it off every slot',
        ),
    requestShow: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            'Whether this stretch of the day is a request show: each listener request placed in it is followed by records that sound like it, in place of what was planned. Absent is no. A `setlist` or a `feature` never has a request followed, since that would throw its own sequence away',
        ),
    requestFollowOn: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(10))
        .optional()
        .describe('How many records follow each request on a request show. Absent is 4. Ignored unless `requestShow` is true'),
    repeatWindowDays: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(365))
        .optional()
        .describe(
            "Days a record rests after airing before this stretch of the day may play it again, in place of the station's `rotation.repeatWindowDays`. 0 lifts the window. Absent keeps the mode's own answer: the station's for a `rotation`, none for a `setlist` or a `feature`. A lift never reaches a dislike or a never-play rule",
        ),
    artistCooldownMinutes: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(1440))
        .optional()
        .describe(
            "Minutes an artist rests after airing during this stretch of the day, in place of the station's `rotation.artistCooldownMinutes`. 0 lifts the cooldown, which is what an hour of one artist needs first. Absent keeps the mode's own answer, on `repeatWindowDays`' terms",
        ),
    maxPerArtist: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(100))
        .optional()
        .describe(
            "Most records by one artist in each batch the station programmes for this stretch of the day, in place of the station's `rotation.maxPerArtist`. 0 lifts the cap. Absent keeps the mode's own answer, on `repeatWindowDays`' terms",
        ),
    writerOrder: z
        .enum(['model', 'station'])
        .optional()
        .describe(
            "Which writer is asked first for this stretch of the day's breaks, in place of the station's `llm.breakWriterOrder`: `model`, with the station's own words underneath, or `station`, the phrasings, headlines and stories as written with the model underneath. Absent keeps the station's setting. Changes nothing while the model is switched off",
        ),
    startsOn: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional()
        .describe(
            'The first date this slot runs on, as `YYYY-MM-DD`, which makes it a SPECIAL rather than a weekly slot. On its dates a special takes over from the weekly schedule for its hours, and the weekly show resumes when it ends. Sent with `endsOn` or not at all',
        ),
    endsOn: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional()
        .describe('The last date it runs on, inclusive. `days` still applies in between, so the Fridays in December are a range and a mask'),
    recurrence: SpecialRecurrence.optional().describe(
        "The rule that says which day this slot runs on, which makes it a SPECIAL that comes round by itself, in place of `startsOn` and `endsOn`. It runs for its hours on each day the rule falls on the station's calendar, and takes over from the weekly schedule as any special does. Sent with no `days`, since the rule says which day. Rewriting a slot that has a rule without naming its dates or a rule keeps the rule",
    ),
    coHosts: z
        .array(SlotCoHost)
        .max(8)
        .optional()
        .describe(
            "Who presents beside the slot's host, in order: every night, on fixed nights, or as a visitor who turns up at random. At most three are on any one night; a visitor who wins a night that is already full sits it out",
        ),
    guestHosts: z
        .array(SlotGuestHost)
        .max(8)
        .optional()
        .describe(
            "Hosts who sit in for this slot's own host on some nights, in precedence order: the first whose night it is takes it. A guest on fixed nights wins over one at random. Absent or empty is a slot its own host presents every time",
        ),
    rotatingHosts: z
        .array(z.string().min(1).max(100))
        .max(12)
        .optional()
        .describe(
            'Makes this a GUEST SLOT: hosts who take turns presenting it, one a night, so everybody on the list presents once in every run of that many nights, in an order nobody can predict and never the same host two nights running. Each presents it as their own show. A guest slot names no `personaId` of its own and takes no `guestHosts`; co-hosts still sit beside whoever presents. Only the night that is on says who it is. A rewrite that leaves it out keeps what the slot had; an empty list makes it an ordinary slot again',
        ),
    yearly: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            'Whether the special repeats every year on the same month and day, such as Halloween. Absent is a one-off. A yearly range may run past New Year and must be shorter than a year',
        ),
    live: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            "Whether this special is a LIVE SHOW: a presenter booked to take the air through the live input. At its start the station arms the input with the special's name, exactly as Go live on the Desk does, and its own programme carries on until the encoder is heard; at its end an input still waiting for anybody is disarmed, and a presenter on the air is never cut. Only a special can be one, and it names no source. Absent is no",
        ),
    resumePlaylist: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            "Whether a playlist slot picks its playlist up where it left off: each time it opens, it starts with the record after the last one from the playlist that aired, rather than from the top. Absent is no. A record no longer on the playlist starts it from the top again, and so does changing the slot's source. Ignored for a chart or a slot with no playlist",
        ),
    shufflePlaylist: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            "Whether a playlist slot plays its playlist in a shuffled order rather than the playlist's own. The order is drawn afresh each time the block opens, so an operator's takeover that ends inside the block draws it again. A slot that shuffles does not pick its playlist up where it left off, whatever resumePlaylist says. Absent is no. Ignored for a chart or a slot with no playlist",
        ),
    enabled: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            'Whether this slot runs. False keeps it without it ever going on air, and leaves it out of overlap until it is turned back on. Absent on a write leaves it as it is, and is on for a new slot',
        ),
    mode: z.enum(['rotation', 'setlist', 'feature']),
    onEnd: z.enum(['extend', 'repeat', 'stop']),
});
export type ScheduleSlotInput = z.infer<typeof ScheduleSlotInput>;

/**
 * The station's day as blocks, ready to draw
 * generated from [ScheduleTimetable](../../../../data/contracts/schedule/schedule.types.ck)
 */
export const ScheduleTimetable = z.strictObject({
    from: z
        .string()
        .min(10)
        .max(10)
        .describe(
            "The range actually drawn, echoed so a caller steps forward and back by adding days to a string rather than by knowing the station's timezone",
        ),
    days: z.preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1).max(31)),
    occurrences: z.array(ScheduleOccurrence),
});
export type ScheduleTimetable = z.infer<typeof ScheduleTimetable>;

/**
 * Which slot the clock says should be on right now, and what follows it
 * generated from [ScheduleNow](../../../../data/contracts/schedule/schedule.types.ck)
 */
export const ScheduleNow = z.strictObject({
    now: z
        .string()
        .min(19)
        .max(19)
        .describe(
            "What time it is on the station's own clock, in the same zone-naive `YYYY-MM-DD HH:mm:ss` shape as a block's ends. It is here so a caller can say how much of the block is left without knowing the station's timezone: subtracting two readings taken in one frame is arithmetic, deriving one is not",
        ),
    timezone: z
        .string()
        .min(1)
        .max(100)
        .optional()
        .describe(
            "The IANA zone the station reads its clock in: `station.timezone`, or the machine's own when that is empty. Optional because a station from before it existed does not send it. For a console showing the station's time beside an operator's own when the two differ, which a zone-naive reading cannot tell it",
        ),
    slotId: z.string().max(100).optional().describe('The slot in force at this instant. Absent means the station has no schedule'),
    hostPersonaId: z
        .string()
        .max(100)
        .optional()
        .describe(
            "Who presents tonight's night of the slot in force: a guest sitting in, or the slot's own host. Absent when it names nobody, which is the station's own host. Only the night that is ON is answered, so a guest who comes at random stays a surprise until their night begins",
        ),
    coHostPersonaIds: z
        .array(z.string().max(100))
        .max(3)
        .optional()
        .describe(
            "Who presents beside tonight's host on the slot in force, in order. Only the night that is ON is answered, so a visitor stays a surprise until their night begins",
        ),
    regularPersonaId: z
        .string()
        .max(100)
        .optional()
        .describe(
            "Whose show it usually is, while a guest sits in on the slot in force. Absent on an ordinary night, and while the station's own host would be the regular one",
        ),
    airingSlotId: z
        .string()
        .max(100)
        .optional()
        .describe(
            "The slot the running order actually belongs to. Different from the one above while an operator's own choice holds, which it does until the next slot begins",
        ),
    upcoming: z
        .array(ScheduleOccurrence)
        .describe(
            'The block on now, if there is one, and the few that follow it, earliest first. Empty for a station with nothing scheduled from here on. A gap is simply absent, exactly as it is on the timetable: what plays there is the sustaining source rather than a block',
        ),
});
export type ScheduleNow = z.infer<typeof ScheduleNow>;

/**
 * What applying a slot to the show on air changed now, and what waits for the slot's next occurrence
 * generated from [ScheduleSlotApplied](../../../../data/contracts/schedule/schedule.types.ck)
 */
export const ScheduleSlotApplied = z.strictObject({
    applied: z.array(ScheduleSlotPart).describe('The parts the show on air follows from now on. Empty when it already matched the slot'),
    waiting: z
        .array(ScheduleSlotPart)
        .describe(
            'The parts that differ from the show on air and cannot change mid-show: its source, mode and end make a different programme, and its co-hosts are settled for the night. They apply the next time the slot comes round',
        ),
    replanning: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .describe(
            'Whether the records still planned are being chosen again against the new programme. The ones already planned keep playing until the new set is ready, so nothing goes quiet while it is chosen',
        ),
});
export type ScheduleSlotApplied = z.infer<typeof ScheduleSlotApplied>;

/**
 * generated from [ScheduleSlotList](../../../../data/contracts/schedule/schedule.types.ck)
 */
export const ScheduleSlotList = z.strictObject({
    slots: z.array(ScheduleSlot).describe('What the station runs: every slot that is not switched off'),
    switchedOff: z.array(ScheduleSlot).optional().describe('Slots kept but not running, in the same order. Absent when there are none'),
});
export type ScheduleSlotList = z.infer<typeof ScheduleSlotList>;

export const ScheduleSlotListInput = z.strictObject({
    slots: z.array(ScheduleSlotInput).describe('What the station runs: every slot that is not switched off'),
    switchedOff: z.array(ScheduleSlotInput).optional().describe('Slots kept but not running, in the same order. Absent when there are none'),
});
export type ScheduleSlotListInput = z.infer<typeof ScheduleSlotListInput>;

/**
 * What an import did, and the schedule as it now stands
 * generated from [ScheduleImportResult](../../../../data/contracts/schedule/schedule.types.ck)
 */
export const ScheduleImportResult = z.strictObject({
    plan: PackImportPlan,
    list: ScheduleSlotList,
});
export type ScheduleImportResult = z.infer<typeof ScheduleImportResult>;

export const ScheduleImportResultInput = z.strictObject({});
export type ScheduleImportResultInput = z.infer<typeof ScheduleImportResultInput>;
