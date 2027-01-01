import { Injectable } from 'injectkit';
import { AppConfig } from '@maroonedsoftware/appconfig';
import { httpError } from '@maroonedsoftware/errors';
import { DateTime } from 'luxon';
import { RULE_HOLIDAYS, isRuleHoliday } from './holiday.match.js';
import { RULE_VERSIONS, ruleActive, type BlockRule as Rule, type RuleContext } from './block.rules.js';
import { BlockRulesRepository, type BlockRuleDraft, type GenreSeasonDraft, type GenreSteerRow } from './block.rules.repository.js';
import { readClock } from './clock.bands.js';
import { stationZone } from './clock.words.js';
import { DirectorService } from './director.service.js';
import { seasonActive, type GenreSeason as Season } from './genre.steer.js';
import type {
    BlockRule,
    BlockRuleInput,
    BlockRuleList,
    GenreSeason,
    GenreSeasonInput,
    GenreSeasonList,
    GenreSteerInput,
    GenreSteerReading,
} from './types/rules.types.js';

/**
 * The console's door onto never-play rules, the genre steer and its seasons. See `block.rules.ts` for
 * what a rule is and `genre.steer.ts` for what a steer and a season are; this only reads, checks and
 * writes them.
 *
 * A rule holds from the next record the station chooses. Records already in the running order are
 * not taken back out, on a dislike's terms: what changes is what is picked, from here on.
 */
@Injectable()
export class BlockRulesService {
    constructor(
        private readonly rules: BlockRulesRepository,
        private readonly director: DirectorService,
        private readonly config: AppConfig,
    ) {}

    /** `GET /rules`: every rule, newest first, each saying whether it holds right now. */
    async list(): Promise<BlockRuleList> {
        const context = this.context();
        return { rules: (await this.rules.list()).map(rule => toContract(rule, ruleActive(rule, context))) };
    }

    /** `POST /rules`. */
    async add(body: BlockRuleInput): Promise<BlockRuleList> {
        await this.rules.add(draftOf(body));
        return await this.list();
    }

    /** `PUT /rules/{id}`. */
    async change(id: string, body: BlockRuleInput): Promise<BlockRuleList> {
        const changed = await this.rules.change(id, draftOf(body));
        if (changed === undefined) throw httpError(404).withDetails({ message: `rule "${id}" does not exist` });
        return await this.list();
    }

    /** `DELETE /rules/{id}`. */
    async remove(id: string): Promise<BlockRuleList> {
        if (!(await this.rules.remove(id))) throw httpError(404).withDetails({ message: `rule "${id}" does not exist` });
        return await this.list();
    }

    /** `GET /rules/steer`. */
    async readSteer(): Promise<GenreSteerReading> {
        return readingOf(await this.rules.steer());
    }

    /** `PUT /rules/steer`: lean toward these genres for this many hours, replacing any lean already in force. */
    async steer(body: GenreSteerInput): Promise<GenreSteerReading> {
        const genres = [...new Set(body.genres.map(genre => genre.trim()).filter(genre => genre !== ''))];
        if (genres.length === 0) throw httpError(400).withDetails({ message: 'name at least one genre to lean toward' });

        return readingOf(await this.rules.setSteer(genres, body.hours));
    }

    /** `DELETE /rules/steer`. */
    async stopSteering(): Promise<GenreSteerReading> {
        await this.rules.clearSteer();
        return {};
    }

    /** `GET /rules/seasons`: every season, oldest first, each saying whether it leans the station today. */
    async listSeasons(): Promise<GenreSeasonList> {
        const context = this.context();
        return { seasons: (await this.rules.seasons()).map(season => seasonToContract(season, seasonActive(season, context))) };
    }

    /** `POST /rules/seasons`. */
    async addSeason(body: GenreSeasonInput): Promise<GenreSeasonList> {
        await this.rules.addSeason(seasonDraftOf(body));
        return await this.listSeasons();
    }

    /** `PUT /rules/seasons/{id}`. */
    async changeSeason(id: string, body: GenreSeasonInput): Promise<GenreSeasonList> {
        const changed = await this.rules.changeSeason(id, seasonDraftOf(body));
        if (changed === undefined) throw httpError(404).withDetails({ message: `season "${id}" does not exist` });
        return await this.listSeasons();
    }

    /** `DELETE /rules/seasons/{id}`. */
    async removeSeason(id: string): Promise<GenreSeasonList> {
        if (!(await this.rules.removeSeason(id))) throw httpError(404).withDetails({ message: `season "${id}" does not exist` });
        return await this.listSeasons();
    }

    /** What a rule is judged against now: the station's clock and what is on air. */
    private context(): RuleContext {
        const now = Date.now();
        const order = this.director.order();
        const slotId = this.director.status().slotId;
        return {
            clock: readClock(now, stationZone(this.config)),
            now,
            ...(order === undefined ? {} : { mode: order.mode }),
            ...(slotId === undefined ? {} : { slotId }),
            ...(order?.sourceChartId === undefined ? {} : { chart: true }),
        };
    }
}

/**
 * A submitted rule as a draft, refused with a sentence where the table would refuse it with a code.
 *
 * Both ends of a season or of a window of hours, or neither: one end alone is not a scope anybody can
 * mean, and the table's pair checks would answer it as a 500.
 */
function draftOf(body: BlockRuleInput): BlockRuleDraft {
    if ((body.seasonFrom === undefined) !== (body.seasonTo === undefined)) {
        throw httpError(400).withDetails({ message: 'a season needs both its first and its last day' });
    }
    for (const day of [body.seasonFrom, body.seasonTo]) {
        if (day !== undefined && !isCalendarDay(day))
            throw httpError(400).withDetails({ message: `"${day}" is not a day of the year written as MM-DD` });
    }
    if ((body.fromHour === undefined) !== (body.untilHour === undefined)) {
        throw httpError(400).withDetails({ message: 'a window of hours needs both its first hour and the hour it ends' });
    }
    if (body.value.trim() === '') throw httpError(400).withDetails({ message: 'a rule needs a genre or tag to refuse' });
    // Checked here as well as by the table, so a version this station cannot read is a sentence rather than a 500.
    if (body.field === 'version' && !(RULE_VERSIONS as readonly string[]).includes(body.value.trim().toLowerCase())) {
        throw httpError(400).withDetails({
            message: `"${body.value.trim()}" is not a version the station can tell apart; ${RULE_VERSIONS.join(', ')} is`,
        });
    }

    if (body.field === 'holiday' && !isRuleHoliday(body.value.trim().toLowerCase())) {
        throw httpError(400).withDetails({
            message: `"${body.value.trim()}" is not a holiday the station can recognise; ${RULE_HOLIDAYS.join(', ')} is`,
        });
    }

    return {
        field: body.field,
        // A version and a holiday are names from a closed list, kept as the list spells them.
        value: body.field === 'version' || body.field === 'holiday' ? body.value.trim().toLowerCase() : body.value.trim(),
        ...(body.seasonFrom === undefined ? {} : { seasonFrom: body.seasonFrom }),
        ...(body.seasonTo === undefined ? {} : { seasonTo: body.seasonTo }),
        ...(body.fromHour === undefined ? {} : { fromHour: body.fromHour }),
        ...(body.untilHour === undefined ? {} : { untilHour: body.untilHour }),
        ...(body.modes === undefined || body.modes.length === 0 ? {} : { modes: body.modes }),
        ...(body.slotIds === undefined || body.slotIds.length === 0 ? {} : { slotIds: body.slotIds }),
        ...(body.exceptCharts === true ? { exceptCharts: true } : {}),
        ...(body.endsAt === undefined ? {} : { endsAt: body.endsAt.toUTC().toISO() ?? undefined }),
    } as BlockRuleDraft;
}

function toContract(rule: Rule, inForce: boolean): BlockRule {
    return {
        id: rule.id,
        field: rule.field,
        value: rule.value,
        ...(rule.seasonFrom === undefined ? {} : { seasonFrom: rule.seasonFrom }),
        ...(rule.seasonTo === undefined ? {} : { seasonTo: rule.seasonTo }),
        ...(rule.fromHour === undefined ? {} : { fromHour: rule.fromHour }),
        ...(rule.untilHour === undefined ? {} : { untilHour: rule.untilHour }),
        ...(rule.modes === undefined ? {} : { modes: [...rule.modes] }),
        ...(rule.slotIds === undefined ? {} : { slotIds: [...rule.slotIds] }),
        ...(rule.exceptCharts === undefined ? {} : { exceptCharts: rule.exceptCharts }),
        ...(rule.endsAt === undefined ? {} : { endsAt: DateTime.fromISO(rule.endsAt, { zone: 'utc' }) }),
        inForce,
    };
}

/** A submitted season as a draft, refused with a sentence where the table would refuse it with a code. */
function seasonDraftOf(body: GenreSeasonInput): GenreSeasonDraft {
    const name = body.name.trim();
    if (name === '') throw httpError(400).withDetails({ message: 'a season needs a name' });
    const genres = [...new Set(body.genres.map(genre => genre.trim()).filter(genre => genre !== ''))];
    if (genres.length === 0) throw httpError(400).withDetails({ message: 'name at least one genre for the season to lean toward' });
    for (const day of [body.seasonFrom, body.seasonTo]) {
        if (!isCalendarDay(day)) throw httpError(400).withDetails({ message: `"${day}" is not a day of the year written as MM-DD` });
    }
    const slotIds = [...new Set((body.slotIds ?? []).map(id => id.trim()).filter(id => id !== ''))];

    return {
        name,
        genres,
        seasonFrom: body.seasonFrom,
        seasonTo: body.seasonTo,
        ...(slotIds.length === 0 ? {} : { slotIds }),
        enabled: body.enabled,
    };
}

function seasonToContract(season: Season, inForce: boolean): GenreSeason {
    return {
        id: season.id,
        name: season.name,
        genres: [...season.genres],
        seasonFrom: season.seasonFrom,
        seasonTo: season.seasonTo,
        ...(season.slotIds === undefined ? {} : { slotIds: [...season.slotIds] }),
        enabled: season.enabled,
        inForce,
    };
}

const readingOf = (steer: GenreSteerRow | undefined): GenreSteerReading =>
    steer === undefined ? {} : { steer: { genres: steer.genres, endsAt: DateTime.fromISO(steer.endsAt, { zone: 'utc' }) } };

const isCalendarDay = (value: string): boolean => {
    const match = /^(\d{2})-(\d{2})$/.exec(value);
    return match !== null && Number(match[1]) >= 1 && Number(match[1]) <= 12 && Number(match[2]) >= 1 && Number(match[2]) <= 31;
};
