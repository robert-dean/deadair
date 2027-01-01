import { z } from 'zod';
import { DateTime } from 'luxon';

const _ZodDatetime = z.preprocess(
    val => (typeof val === 'string' ? DateTime.fromISO(val) : val),
    z.custom<DateTime>(val => val instanceof DateTime && val.isValid, { message: 'Must be in ISO 8601 format' }),
);

/**
 * A never-play rule: a KIND of record the station must not play. Absolute, like a dislike, and
 * exclude-only: there is no "only these" rule, because one could leave the station nothing to play.
 * Every scope is optional and an absent one means "always"
 * generated from [BlockRule](../../../../data/contracts/director/rules.types.ck)
 */
export const BlockRule = z.strictObject({
    id: z.uuid(),
    field: z
        .enum(['genre', 'tag', 'version', 'holiday'])
        .describe(
            '`genre` refuses any record tagged with this genre or a kind of it (`Punk Rock` under `Punk`, never `Pop` under `Pop Punk`, never `Trap` under `Rap`). `tag` refuses a record carrying exactly this tag. `version` refuses a version of a record, read from the markers on its title and album: `live` refuses a live recording ("War Pigs - Live", anything from "Live in Nottingham"), and never a title that merely says the word ("Live Wire"). `holiday` refuses a record that belongs to a holiday whether or not anybody tagged it, read from its tags, its title, its album and, where `lyrics.subjects` is on, what its lyric is about: `christmas` refuses "Merry Christmas" with no tags at all, and "Santa Baby" once the station has written what it is about',
        ),
    value: z
        .string()
        .min(1)
        .max(200)
        .describe(
            'The genre or tag, as you would write it. For a `version` rule, the version: `live` is the only one. For a `holiday` rule, the holiday: `christmas` is the only one',
        ),
    seasonFrom: z
        .string()
        .min(5)
        .max(5)
        .optional()
        .describe('First day it holds, as `MM-DD`. With `seasonTo`; a season starting after it ends wraps the year end'),
    seasonTo: z.string().min(5).max(5).optional().describe('Last day it holds, as `MM-DD`'),
    fromHour: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(23))
        .optional()
        .describe("First hour of the station's day it holds. With `untilHour`; a window starting after it ends wraps midnight"),
    untilHour: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(24))
        .optional()
        .describe('The hour it stops holding, exclusive'),
    modes: z
        .array(z.enum(['rotation', 'setlist', 'feature']))
        .optional()
        .describe('Only while the station is in one of these modes. Absent or empty means every mode'),
    slotIds: z.array(z.string().min(1).max(100)).optional().describe('Only during these schedule blocks. Absent or empty means whatever is on'),
    exceptCharts: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            "Leave chart shows alone: a broadcast built from a chart airs the chart's own records whatever this rule says. Records the station picks for itself are still refused, whatever is on. Absent means the rule holds over charts too",
        ),
    endsAt: _ZodDatetime.optional().describe('When it stops holding. Absent means until it is removed'),
    inForce: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .describe("Whether it holds right now, on the station's clock, for what is on air"),
});
export type BlockRule = z.infer<typeof BlockRule>;

export const BlockRuleInput = z.strictObject({
    field: z
        .enum(['genre', 'tag', 'version', 'holiday'])
        .describe(
            '`genre` refuses any record tagged with this genre or a kind of it (`Punk Rock` under `Punk`, never `Pop` under `Pop Punk`, never `Trap` under `Rap`). `tag` refuses a record carrying exactly this tag. `version` refuses a version of a record, read from the markers on its title and album: `live` refuses a live recording ("War Pigs - Live", anything from "Live in Nottingham"), and never a title that merely says the word ("Live Wire"). `holiday` refuses a record that belongs to a holiday whether or not anybody tagged it, read from its tags, its title, its album and, where `lyrics.subjects` is on, what its lyric is about: `christmas` refuses "Merry Christmas" with no tags at all, and "Santa Baby" once the station has written what it is about',
        ),
    value: z
        .string()
        .min(1)
        .max(200)
        .describe(
            'The genre or tag, as you would write it. For a `version` rule, the version: `live` is the only one. For a `holiday` rule, the holiday: `christmas` is the only one',
        ),
    seasonFrom: z
        .string()
        .min(5)
        .max(5)
        .optional()
        .describe('First day it holds, as `MM-DD`. With `seasonTo`; a season starting after it ends wraps the year end'),
    seasonTo: z.string().min(5).max(5).optional().describe('Last day it holds, as `MM-DD`'),
    fromHour: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(23))
        .optional()
        .describe("First hour of the station's day it holds. With `untilHour`; a window starting after it ends wraps midnight"),
    untilHour: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(0).max(24))
        .optional()
        .describe('The hour it stops holding, exclusive'),
    modes: z
        .array(z.enum(['rotation', 'setlist', 'feature']))
        .optional()
        .describe('Only while the station is in one of these modes. Absent or empty means every mode'),
    slotIds: z.array(z.string().min(1).max(100)).optional().describe('Only during these schedule blocks. Absent or empty means whatever is on'),
    exceptCharts: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .optional()
        .describe(
            "Leave chart shows alone: a broadcast built from a chart airs the chart's own records whatever this rule says. Records the station picks for itself are still refused, whatever is on. Absent means the rule holds over charts too",
        ),
    endsAt: _ZodDatetime.optional().describe('When it stops holding. Absent means until it is removed'),
});
export type BlockRuleInput = z.infer<typeof BlockRuleInput>;

/**
 * A lean toward some genres for a while. The opposite of a rule: the station favours them when it
 * chooses records, and still plays anything else rather than run dry
 * generated from [GenreSteer](../../../../data/contracts/director/rules.types.ck)
 */
export const GenreSteer = z.strictObject({
    genres: z
        .array(z.string().min(1).max(100))
        .min(1)
        .max(20)
        .describe('What to favour, as genres. A record tagged with any of them, or a kind of one, is preferred'),
    endsAt: _ZodDatetime.describe('When the station goes back to choosing as it ordinarily does'),
});
export type GenreSteer = z.infer<typeof GenreSteer>;

/**
 * Lean the station toward some genres for a number of hours
 * generated from [GenreSteerInput](../../../../data/contracts/director/rules.types.ck)
 */
export const GenreSteerInput = z.strictObject({
    genres: z.array(z.string().min(1).max(100)).min(1).max(20),
    hours: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1).max(24))
        .describe('How long it lasts, from now'),
});
export type GenreSteerInput = z.infer<typeof GenreSteerInput>;

/**
 * A season: a lean toward some genres that comes round by itself every year, on a range of days, such
 * as Christmas music from the first of December. It weights the station's choice exactly as a steer
 * does and never keeps anything off the air. A steer set by hand wins while it is in force; seasons in
 * force at once add their genres together
 * generated from [GenreSeason](../../../../data/contracts/director/rules.types.ck)
 */
export const GenreSeason = z.strictObject({
    id: z.uuid(),
    name: z.string().min(1).max(80).describe('What you call it ("Christmas"). Only the console shows it'),
    genres: z
        .array(z.string().min(1).max(100))
        .min(1)
        .max(20)
        .describe('What to favour, as genres. A record tagged with any of them, or a kind of one, is preferred'),
    seasonFrom: z.string().min(5).max(5).describe('First day it leans the station, as `MM-DD`. A season starting after it ends wraps the year end'),
    seasonTo: z.string().min(5).max(5).describe('Last day it leans the station, as `MM-DD`'),
    slotIds: z.array(z.string().min(1).max(100)).optional().describe('Only during these schedule blocks. Absent or empty means every show'),
    enabled: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .default(true)
        .describe('Off keeps it for next year without it leaning anything'),
    inForce: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .describe("Whether it leans the station today, on the station's clock, for what is on air"),
});
export type GenreSeason = z.infer<typeof GenreSeason>;

export const GenreSeasonInput = z.strictObject({
    name: z.string().min(1).max(80).describe('What you call it ("Christmas"). Only the console shows it'),
    genres: z
        .array(z.string().min(1).max(100))
        .min(1)
        .max(20)
        .describe('What to favour, as genres. A record tagged with any of them, or a kind of one, is preferred'),
    seasonFrom: z.string().min(5).max(5).describe('First day it leans the station, as `MM-DD`. A season starting after it ends wraps the year end'),
    seasonTo: z.string().min(5).max(5).describe('Last day it leans the station, as `MM-DD`'),
    slotIds: z.array(z.string().min(1).max(100)).optional().describe('Only during these schedule blocks. Absent or empty means every show'),
    enabled: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .default(true)
        .describe('Off keeps it for next year without it leaning anything'),
});
export type GenreSeasonInput = z.infer<typeof GenreSeasonInput>;

/**
 * Every rule on the station, newest first
 * generated from [BlockRuleList](../../../../data/contracts/director/rules.types.ck)
 */
export const BlockRuleList = z.strictObject({
    rules: z.array(BlockRule),
});
export type BlockRuleList = z.infer<typeof BlockRuleList>;

export const BlockRuleListInput = z.strictObject({
    rules: z.array(BlockRuleInput),
});
export type BlockRuleListInput = z.infer<typeof BlockRuleListInput>;

/**
 * The lean in force, or none
 * generated from [GenreSteerReading](../../../../data/contracts/director/rules.types.ck)
 */
export const GenreSteerReading = z.strictObject({
    steer: GenreSteer.optional().describe('Absent when nothing is leaning the station, including once one has run out'),
});
export type GenreSteerReading = z.infer<typeof GenreSteerReading>;

/**
 * Every season on the station, oldest first
 * generated from [GenreSeasonList](../../../../data/contracts/director/rules.types.ck)
 */
export const GenreSeasonList = z.strictObject({
    seasons: z.array(GenreSeason),
});
export type GenreSeasonList = z.infer<typeof GenreSeasonList>;

export const GenreSeasonListInput = z.strictObject({
    seasons: z.array(GenreSeasonInput),
});
export type GenreSeasonListInput = z.infer<typeof GenreSeasonListInput>;
