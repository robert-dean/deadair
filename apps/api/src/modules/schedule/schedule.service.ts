import { hasMixFlow } from './mix.flow.shape.js';
import { mixFlowProblems } from './mix.flow.validate.js';
import { Injectable } from 'injectkit';
import { avoidMoodsField, moodsField } from '#modules/lyrics/lyric.moods.js';
import { energyStagesField } from '#modules/director/energy.stage.js';
import { AppConfig } from '@maroonedsoftware/appconfig';
import { httpError } from '@maroonedsoftware/errors';
import { Logger } from '@maroonedsoftware/logger';
import { readClock } from '#modules/director/clock.bands.js';
import { stationZone } from '#modules/director/clock.words.js';
import { DirectorService } from '#modules/director/director.service.js';
import type { ChartOrder } from '#modules/director/chart.picks.js';
import { hasKind } from '#modules/personas/persona.js';
import { PersonaRepository } from '#modules/personas/persona.repository.js';
import { coHostsFor, hostFor, type NightHost } from '#modules/director/slot.visits.js';
import {
    dateKey,
    firstClash,
    isChartSource,
    isLiveShow,
    isRecurrence,
    occurrenceOf,
    isSpecial,
    isStationPlaylistSource,
    MAX_CO_HOSTS,
    minutesIntoSlot,
    overlap,
    resolveSlot,
    stationDateOf,
    type ScheduleSlot,
    type SlotPerson,
    type SpecialDates,
} from '#modules/director/schedule.js';
import { settingIsOn } from '#modules/shared/setting.flags.js';
import {
    CAP_OVERRUN_KEY,
    DEFAULT_CAP_OVERRUN,
    OVERRUN_FADE_MS_KEY,
    OVERRUN_MINUTES_KEY,
    resolveOverrunFadeMs,
    resolveOverrunMinutes,
} from './changeover.overrun.js';
import type { ScheduleNow, ScheduleSlotInput, ScheduleSlotList, ScheduleTimetable, ScheduleTimetableQuery } from './types/schedule.types.js';
import { nextOccasionDate, occasionRuleFields, occasionRuleOf, type OccasionRule, type OccasionRuleFields } from './occasion.rule.js';
import { project, stamp, type StationDate } from './schedule.occurrences.js';
import { ArtistListRepository } from './artist.list.repository.js';
import { FestivalRepository } from './festival.repository.js';
import { ScheduleRepository, type ScheduleSlotDraft } from './schedule.repository.js';

/** A week, which is what a schedule page opens on. */
const DEFAULT_TIMETABLE_DAYS = 7;

/**
 * How many blocks ahead {@link ScheduleService.current} answers with.
 *
 * Three: what is on, what is next, and what is after that. A fourth is a timetable, and there is one
 * of those on the same page.
 */
const UPCOMING_BLOCKS = 3;

/**
 * How far ahead to project to find them.
 *
 * A week plus the day we are part-way through, because a slot may run one weekday in seven: looking
 * two days ahead would answer "nothing is scheduled" for a station whose only block is on Sundays,
 * which is the opposite of what it wants said. The projection is over a handful of rows and is
 * thrown away, so the width costs nothing worth saving.
 */
const UPCOMING_DAYS = 8;

/**
 * What the station plays in the hours no block claims.
 *
 * A schedule need not cover the day, so a GAP is an ordinary state rather than a fault, and it has to
 * have an answer or ending a block would mean nothing — the station would simply carry on with what
 * the last one left it, which is the shape this schedule was rebuilt to stop meaning.
 *
 * The answer is a SUSTAINING service, which is what a broadcaster calls the thing that plays when
 * nothing is scheduled. Deliberately NOT silence: the schedule can then never stop a running station,
 * so `Stop` keeps meaning only what an operator meant by it, and the mount lease and the audience
 * gate stay the only things that decide whether the station is on air at all.
 */
export const SUSTAINING_KEYS = {
    pluginId: 'schedule.sustainingPluginId',
    playlistId: 'schedule.sustainingPlaylistId',
    chartId: 'schedule.sustainingChartId',
    chartOrder: 'schedule.sustainingChartOrder',
    brief: 'schedule.sustainingBrief',
    eraFrom: 'schedule.sustainingEraFrom',
    eraTo: 'schedule.sustainingEraTo',
    callins: 'schedule.sustainingCallins',
} as const;

/** What the station falls back to between blocks, or `undefined` when the operator has named nothing. */
export interface SustainingSource {
    pluginId?: string;
    playlistId?: string;
    /**
     * A published chart to sustain from instead, qualified as `plugin:chart`.
     *
     * An alternative to the pair above and it wins over one, as it does on a slot. Worth naming what
     * it means here rather than leaving it to be heard: a chart is a fixed document of a few dozen
     * records, so a gap longer than that plays the chart and then extends into the station's own
     * rotation. That is what `onEnd: 'extend'` already does for every other short source, so it is
     * allowed rather than special-cased — but an operator choosing one for the hours nothing claims
     * is choosing a chart followed by a rotation, not a chart on a loop.
     */
    chartId?: string;
    chartOrder?: ChartOrder;
    brief?: string;
    /** The period it plays, on the same terms as a slot's. Either end may stand alone. */
    era?: { from?: number; to?: number };
    /**
     * Whether somebody phones in between blocks. Always answered, and off unless the operator said
     * otherwise: a call is a format decision about a programme, and the sustaining source is one.
     */
    callins: boolean;
}

/**
 * The bounds a sustaining year has to fall inside to be believed. As the migrations'.
 *
 * A setting is text an operator typed, so this is the same guard `catalog.resolver.repository.ts`
 * puts on a plugin's year and for the same reason: a value nobody can parse is a period nobody set,
 * and reading `'nineteen eighty'` as `NaN` would narrow the draw to nothing while the console showed
 * the words back.
 */
const SUSTAINING_YEAR_MIN = 1900;
const SUSTAINING_YEAR_MAX = 2100;

/** A stored order, or `undefined` for anything that is not one. */
function chartOrderIn(value: string | undefined): ChartOrder | undefined {
    return value === 'countdown' || value === 'ranked' || value === 'unordered' ? value : undefined;
}

/** A settings pair as a period, or `undefined` when neither end is a year. */
function sustainingEra(from: string | undefined, to: string | undefined): { from?: number; to?: number } | undefined {
    const year = (value: string | undefined): number | undefined => {
        if (value === undefined) return undefined;
        const parsed = Number(value);
        if (!Number.isFinite(parsed)) return undefined;

        const truncated = Math.trunc(parsed);
        return truncated >= SUSTAINING_YEAR_MIN && truncated <= SUSTAINING_YEAR_MAX ? truncated : undefined;
    };

    const start = year(from);
    const end = year(to);
    if (start === undefined && end === undefined) return undefined;

    return { ...(start === undefined ? {} : { from: start }), ...(end === undefined ? {} : { to: end }) };
}

const pad = (value: number, width = 2) => String(value).padStart(width, '0');

/**
 * The operator's surface over the station's day.
 *
 * ## Every mutation answers the whole schedule
 *
 * Because a slot has no end of its own: it runs until the next one begins, so adding, moving or
 * deleting one changes how its NEIGHBOURS read. A caller handed back only the row it named would be
 * holding a list it has to fetch again to draw.
 *
 * ## Nothing here changes what is on air
 *
 * Writing a slot does not put the station on it, and deleting the slot that is currently on does not take
 * the station off. The tick notices at the next boundary, which is the invariant the ownership rule
 * states (`docs/internals/director.md` § "Who owns the running order"): the schedule says WHAT should be
 * on air and never WHEN the changeover happens, because only the director knows where the track
 * boundaries are.
 *
 * ## A dangling reference is voided when the schedule is RESOLVED, not refused when it is saved
 *
 * A slot naming a persona or a playlist that has since gone is left alone here. That is the same
 * call `PersonaRepository.presenting` already makes and for the same reason: refusing to broadcast
 * over a question about the DJ is worse than falling back to the station's own. It also keeps this
 * from needing to reach into the plugin host to check a playlist still exists, on a write that is
 * not the moment anybody finds out.
 */
@Injectable()
export class ScheduleService {
    constructor(
        private readonly slots: ScheduleRepository,
        // The singleton that owns the running order, for {@link current} alone. Resolved at request
        // time, so this module sitting above DirectorModule in `modules.ts` is a lifecycle order
        // rather than a resolution one.
        private readonly director: DirectorService,
        // For refusing a guest host who is not a host. Resolved per request like the director above.
        private readonly personas: PersonaRepository,
        // For refusing a festival that is not there, which the foreign key would answer as a 500.
        private readonly festivals: FestivalRepository,
        // For the same refusal, for an artist list.
        private readonly artistLists: ArtistListRepository,
        private readonly config: AppConfig,
        private readonly logger: Logger,
    ) {}

    async list(): Promise<ScheduleSlotList> {
        return this.answer();
    }

    /**
     * The slot in force at an instant, or `undefined` for a station with no schedule.
     *
     * Not a route. It is the one reader both changeover paths share: the tick asks it to decide
     * whether the station is airing what it should be, and an operator's own `putOnAir` asks it so
     * the broadcast it starts is STAMPED with the slot it lands in. That second one is what makes a
     * manual takeover hold until the next boundary rather than being undone a minute later, and
     * having one implementation is what stops the two from ever disagreeing about which slot is on.
     *
     * **Ask it for NOW.** It takes an instant because that is what keeps `resolveSlot` pure, not
     * because anything should look ahead: a caller resolving for a later airtime would straddle a
     * boundary and disagree with a live-clock caller about which show is on, and whoever wrote
     * second would win. See the note on `resolveSlot`. The one later instant asked for is the tick's
     * `prepareAhead`, which writes nothing that airs: it learns which show is next so that show's
     * opening records can be chosen early, and the changeover itself still resolves for now.
     */
    async inForce(at: Date = new Date()): Promise<ScheduleSlot | undefined> {
        // A booked live show is never changed over onto: the weekly show under it is what airs until
        // the presenter is heard, and what the hand-back resumes. See `ScheduleSlot.live`.
        return resolveSlot(
            at,
            stationZone(this.config),
            (await this.onAirable()).filter(slot => !isLiveShow(slot)),
        );
    }

    /**
     * The booked live show on at an instant, and which night of it, or `undefined` for none.
     *
     * The other half of {@link inForce}, which leaves live shows out: what is changed over onto and
     * what the live input is armed for are different questions, asked of the same clock. Two specials
     * may not overlap, so at most one live show is ever on. Ask it for NOW, on `inForce`'s argument.
     */
    async liveInForce(at: Date = new Date()): Promise<{ slot: ScheduleSlot; night: string } | undefined> {
        const zone = stationZone(this.config);
        const slot = resolveSlot(at, zone, (await this.onAirable()).filter(isLiveShow));

        return slot === undefined ? undefined : { slot, night: dateKey(occurrenceOf(slot, at, zone)) };
    }

    /**
     * Which night of `slot` is on at `at`, and who presents it. `slot` must be the one in force.
     *
     * The tick reads this to put the right host on and to tell one night of a slot from the next. It
     * is a function of the slot and the clock alone, so it answers the same every minute of a night.
     */
    nightOf(slot: ScheduleSlot, at: number = Date.now()): { date: string; host: NightHost; coHosts: string[] } {
        const date = occurrenceOf(slot, at, stationZone(this.config));
        const host = hostFor(slot, date);

        return { date: dateKey(date), host, coHosts: coHostsFor(slot, date, host.personaId) };
    }

    /** Who presents the night of `slot` that began on `date` (`YYYY-MM-DD`), or `undefined` for a date that is not one. */
    hostOn(slot: ScheduleSlot, date: string): (NightHost & { coHosts: string[] }) | undefined {
        const day = stationDateOf(date);
        if (day === undefined) return undefined;

        const host = hostFor(slot, day);
        return { ...host, coHosts: coHostsFor(slot, day, host.personaId) };
    }

    /**
     * How many minutes a record from the programme that has just ended may run into a block, or
     * `undefined` when the station lets it finish however long it is. See `changeover.overrun.ts`.
     */
    overrunCap(): number | undefined {
        if (!settingIsOn(this.config, CAP_OVERRUN_KEY, DEFAULT_CAP_OVERRUN)) return undefined;

        return resolveOverrunMinutes(this.config.get(OVERRUN_MINUTES_KEY, ''));
    }

    /** How long a record cut at its limit takes to fade out, in milliseconds. Zero cuts. See `changeover.overrun.ts`. */
    overrunFadeMs(): number {
        return resolveOverrunFadeMs(this.config.get(OVERRUN_FADE_MS_KEY, ''));
    }

    /** Whole minutes since `slot` began, on the station's own clock. `slot` must be the one in force. */
    minutesInto(slot: ScheduleSlot, at: number = Date.now()): number {
        return minutesIntoSlot(slot, at, stationZone(this.config));
    }

    /**
     * What the station plays when no block is on, or `undefined` when nothing has been named.
     *
     * `undefined` is a real state and not a misconfiguration to shout about: a station whose schedule
     * covers the whole day never reaches a gap. It becomes worth saying only when there IS a gap,
     * which is a question the console can answer and this cannot.
     */
    sustaining(): SustainingSource | undefined {
        const read = (key: string): string | undefined => {
            const value = this.config.get(key, '').trim();
            return value.length === 0 ? undefined : value;
        };

        // A settings layer holds STRINGS, so a year has to be parsed rather than read: `config.get`
        // would answer `'1975'`, which is not a number and compares as one only by accident. See
        // `settingIsOn`'s note in CLAUDE.md for the same bug in its boolean form.
        const era = sustainingEra(read(SUSTAINING_KEYS.eraFrom), read(SUSTAINING_KEYS.eraTo));

        const source: Omit<SustainingSource, 'callins'> = {
            ...(read(SUSTAINING_KEYS.pluginId) === undefined ? {} : { pluginId: read(SUSTAINING_KEYS.pluginId) }),
            ...(read(SUSTAINING_KEYS.playlistId) === undefined ? {} : { playlistId: read(SUSTAINING_KEYS.playlistId) }),
            ...(read(SUSTAINING_KEYS.chartId) === undefined ? {} : { chartId: read(SUSTAINING_KEYS.chartId) }),
            // Read through the same guard a year is: a setting is text an operator's console wrote,
            // and an order nothing recognises is an order nobody set. Falling back to absent leaves
            // `putOnAir` to mean by it what it means for anyone pressing the button by hand.
            ...(chartOrderIn(read(SUSTAINING_KEYS.chartOrder)) === undefined ? {} : { chartOrder: chartOrderIn(read(SUSTAINING_KEYS.chartOrder)) }),
            ...(read(SUSTAINING_KEYS.brief) === undefined ? {} : { brief: read(SUSTAINING_KEYS.brief) }),
            ...(era === undefined ? {} : { era }),
        };

        // A brief on its own is a coherent sustaining service: the station programmes itself and is
        // told what to aim for. A period on its own is one too. Nothing at all is not, and a calls
        // switch on its own is not a source either: it says how a programme behaves, not what it plays.
        if (Object.keys(source).length === 0) return undefined;

        return { ...source, callins: settingIsOn(this.config, SUSTAINING_KEYS.callins, false) };
    }

    /**
     * Which slot the clock says should be on, which one the station is actually airing, and what is
     * coming after it.
     *
     * ## Two slot ids rather than one
     *
     * They legitimately differ: an operator's own choice holds until the next slot BEGINS, so between
     * a takeover and the next boundary the schedule has an answer the station is not following. A page
     * that badged the in-force slot "on now" without checking would be confidently wrong for exactly
     * as long as somebody was doing something deliberate. It reads the director rather than the
     * director reading the schedule, which is the direction that already exists: `DirectorConsoleService`
     * resolves this service, and `modules.ts` puts this module above that one. What is AIRING is the
     * director's to answer.
     *
     * ## The blocks come from here rather than from the console
     *
     * A page that leads with "on now, up next" needs blocks with both ENDS, and `schedule.occurrences.ts`
     * opens by saying why a browser must not derive them: it does not know `station.timezone` and has
     * no business turning a weekday mask into dates. So it reuses `project` — one projection, not a
     * second implementation that could disagree with the grid drawn underneath it.
     *
     * `now` rides along for the same reason one step further out. "One hour left" is a subtraction
     * between two readings of one clock, which a caller can do; picking the clock is what it cannot.
     * Both readings come from the same `readClock` here, so they cannot be a boundary apart.
     *
     * ## Its own route rather than a field on each slot
     *
     * Because this is a function of the clock: it changes every minute without the schedule changing
     * at all, and folding it in would make a cached grid go stale for a reason that has nothing to do
     * with the grid.
     */
    async current(): Promise<ScheduleNow> {
        const zone = stationZone(this.config);
        const clock = readClock(Date.now(), zone);
        const today: StationDate = { year: clock.year, month: clock.month, day: clock.day, weekday: clock.weekday };
        const now = stamp(today, clock.hour * 60 + clock.minute, clock.second);

        const inForce = await this.inForce();
        const airing = this.director.status().slotId;

        // Anything still to come, which for the block on now means the one it is part-way through:
        // a block is over when it ENDS, and its end is exclusive. String comparison is the whole
        // check because both stamps are fixed-width and zero-padded readings of one clock.
        const upcoming = project(today, UPCOMING_DAYS, await this.onAirable())
            .filter(occurrence => occurrence.end > now)
            .slice(0, UPCOMING_BLOCKS);

        // Tonight's presenter of the block on now, and only that block: the nights to come are not
        // answered, so a guest who comes at random is a surprise in the console as well as on air.
        const tonight = inForce === undefined ? undefined : this.nightOf(inForce);
        const night = tonight?.host;

        return {
            now,
            timezone: zone,
            ...(inForce === undefined ? {} : { slotId: inForce.id }),
            ...(night?.personaId === undefined ? {} : { hostPersonaId: night.personaId }),
            ...(night?.regularPersonaId === undefined ? {} : { regularPersonaId: night.regularPersonaId }),
            ...(tonight === undefined || tonight.coHosts.length === 0 ? {} : { coHostPersonaIds: tonight.coHosts }),
            ...(airing === undefined ? {} : { airingSlotId: airing }),
            upcoming,
        };
    }

    /**
     * The station's day as blocks with both ends, for a console that draws a timetable.
     *
     * ## The station anchors it, not the caller
     *
     * `from` is a date on the STATION's calendar, and a browser cannot work one out: it does not know
     * `station.timezone`, and a console in another zone would ask for the wrong day for several hours
     * either side of midnight. So an absent `from` means the station's own today, and the answer
     * echoes the range it used — which is what lets a caller step forward and back by adding days to
     * a string rather than by learning the zone.
     *
     * ## It never touches an instant after this line
     *
     * One `readClock` to find out what day it is here, and everything below is wall-clock arithmetic.
     * That is what keeps the timetable as free of daylight-saving trouble as the resolver it shares
     * its core with; see `schedule.occurrences.ts`.
     */
    async timetable(query: ScheduleTimetableQuery): Promise<ScheduleTimetable> {
        const days = query.days ?? DEFAULT_TIMETABLE_DAYS;
        const from = this.anchor(query.from);
        const slots = await this.onAirable();

        return {
            from: `${pad(from.year, 4)}-${pad(from.month)}-${pad(from.day)}`,
            days,
            occurrences: project(from, days, slots),
        };
    }

    /**
     * The day to start drawing from, as a date on the station's calendar.
     *
     * A `from` that does not parse falls back to today rather than erroring, because the failure it
     * would otherwise produce is a blank timetable on a page whose only fault is a hand-typed URL.
     * The weekday has to be DERIVED from the date rather than taken from the caller — it is the one
     * field a client could get wrong in a way that silently draws the wrong schedule.
     */
    private anchor(from: string | undefined): StationDate {
        const today = readClock(Date.now(), stationZone(this.config));
        const match = from === undefined ? null : /^(\d{4})-(\d{2})-(\d{2})$/.exec(from);
        if (!match) return { year: today.year, month: today.month, day: today.day, weekday: today.weekday };

        const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
        // Through UTC, which is safe because this is civil arithmetic on a date rather than a claim
        // about a moment: UTC has no daylight saving, so it is the calendar with no opinions.
        const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();

        return { year, month, day, weekday };
    }

    async create(body: ScheduleSlotInput): Promise<ScheduleSlotList> {
        const draft = draftOf(body);
        await this.refuseOverlap(draft);
        await this.refusePeople(draft);
        await this.refuseFestival(draft);
        await this.refuseArtistLists(draft);
        refuseMixFlow(draft);

        const created = await this.slots.create(draft);
        this.logger.info('schedule: an operator added a slot', { slot: created.id, label: created.label, startsAt: created.startsAtMinutes });

        return this.answer();
    }

    async update(id: string, body: ScheduleSlotInput): Promise<ScheduleSlotList> {
        const stored = (await this.slots.list()).find(slot => slot.id === id);
        const draft = draftOf(
            keepingEnergyStages(
                keepingDescription(
                    keepingMixFlow(
                        keepingBeds(
                            keepingSwitch(keepingRecurrence(keepingRotatingHosts(keepingArtistLists(body, stored), stored), stored), stored),
                            stored,
                        ),
                        stored,
                    ),
                    stored,
                ),
                stored,
            ),
        );
        await this.refuseOverlap(draft, id);
        await this.refusePeople(draft);
        await this.refuseFestival(draft);
        await this.refuseArtistLists(draft);
        refuseMixFlow(draft);

        const updated = await this.slots.update(id, draft);
        if (updated === undefined) throw httpError(404).withDetails({ message: `schedule slot "${id}" does not exist` });

        this.logger.info('schedule: an operator edited a slot', { slot: id, label: updated.label, startsAt: updated.startsAtMinutes });

        // Named separately from the line above, because it answers a different question: not what
        // changed, but why nothing on air changed with it. The running order belongs to this slot
        // until it next comes round, whatever was just written to the row underneath it.
        if (this.director.status().slotId === id) {
            this.logger.info('schedule: the edited slot is on air; the change applies at its next occurrence', { slot: id });
        }

        return this.answer();
    }

    async remove(id: string): Promise<ScheduleSlotList> {
        if (!(await this.slots.remove(id))) throw httpError(404).withDetails({ message: `schedule slot "${id}" does not exist` });

        this.logger.info('schedule: an operator deleted a slot', { slot: id });
        return this.answer();
    }

    /**
     * Refuse a block that is on at the same time as one already there.
     *
     * A 409 rather than a resolution, and the editor is why: "the usual show, except Wednesdays" is
     * the usual one on the other six days plus a second block on Wednesday, which an operator writes
     * with the day checkboxes and can then SEE on the grid. A precedence rule would air the same
     * schedule while keeping the reason for it in the code.
     *
     * The comparison is `overlap`, which expands both sides first: an empty `days` means all seven,
     * and a block running past midnight spends its tail on the following weekday, so a late Monday
     * show and an early Tuesday one can collide without either row mentioning a shared day.
     *
     * `except` is the row being edited, which must not be compared against itself.
     */
    /** The date it is now on the station's calendar. */
    private today(): StationDate {
        const { year, month, day, weekday } = readClock(Date.now(), stationZone(this.config));

        return { year, month, day, weekday };
    }

    private async refuseOverlap(draft: ScheduleSlotDraft, except?: string): Promise<void> {
        // A slot that is off is on at no time at all, on either side of the comparison. Turning one on is an
        // edit, and it is that edit which meets this.
        if (draft.off === true) return;

        const candidate = { ...draft, id: except ?? '' } as ScheduleSlot;
        const today = this.today();
        const clash = (await this.onAirable()).find(slot => slot.id !== except && overlap(candidate, slot, today));
        if (clash === undefined) return;

        // Two rules can be years from meeting, and "already on then" says nothing about 2037.
        if (isSpecial(candidate) && isSpecial(clash) && (isRecurrence(candidate.dates) || isRecurrence(clash.dates))) {
            throw httpError(409).withDetails({
                message: `that overlaps the special "${clash.label || 'another special'}": they would both run on ${firstClash(candidate, clash, today)}, the first date they meet. Two specials cannot be on at once, so change the rule or the hours of one of them.`,
            });
        }

        throw httpError(409).withDetails({
            message: isSpecial(candidate)
                ? `that overlaps the special "${clash.label || 'another special'}", which is already on then. Two specials cannot be on at once — move the dates or the hours of one of them.`
                : `that overlaps "${clash.label || 'another slot'}", which is already on then. Two blocks cannot be on at once — take the days they share off one of them.`,
        });
    }

    /**
     * A festival named on a slot has to be one this station holds. Refused at the save rather than voided at
     * the changeover, unlike a host or a playlist, because the festival lives in this database and the
     * check is one read; a festival removed later clears the slot by its foreign key.
     */
    private async refuseFestival(draft: ScheduleSlotDraft): Promise<void> {
        if (draft.festivalId === undefined) return;
        if ((await this.festivals.find(draft.festivalId)) === undefined) {
            throw httpError(400).withDetails({ message: `there is no festival "${draft.festivalId}" on this station` });
        }
    }

    /** An artist list named on a slot has to be one this station holds, on {@link refuseFestival}'s terms. */
    private async refuseArtistLists(draft: ScheduleSlotDraft): Promise<void> {
        const ids = draft.artistListIds ?? [];
        if (ids.length === 0) return;
        const held = new Set((await this.artistLists.findMany(ids)).map(list => list.id));
        const missing = ids.find(id => !held.has(id));
        if (missing !== undefined) throw httpError(400).withDetails({ message: `there is no artist list "${missing}" on this station` });
    }

    /**
     * Refuse a guest host who could not present the show.
     *
     * Only a HOST may sit in: a caller rings in to somebody else's show and a guest drops by one, and
     * either presenting would put a character on air in a part it was never written for. The slot's
     * own host is refused too, since sitting in for yourself is not a night anybody can hear, and so
     * is the same person twice, whose second row could never be reached. A guest slot's hosts taking
     * turns are held to the same rules, and the slot then takes no host of its own and no guest host.
     */
    private async refusePeople(draft: ScheduleSlotDraft): Promise<void> {
        const rota = draft.rotatingHosts ?? [];
        const people = [...(draft.guestHosts ?? []), ...(draft.coHosts ?? []), ...rota.map(personaId => ({ personaId }))];
        const seen = new Set<string>();

        // A guest slot's host is whoever's turn it is, so a host of its own would never present it, and
        // a guest host sitting in would be sitting in for nobody in particular.
        if (rota.length > 0 && draft.personaId !== undefined) {
            throw httpError(400).withDetails({ message: 'a guest slot has no host of its own: its hosts take turns' });
        }
        if (rota.length > 0 && (draft.guestHosts?.length ?? 0) > 0) {
            throw httpError(400).withDetails({ message: 'a guest slot cannot also have guest hosts sitting in: its hosts already take turns' });
        }

        // Co-hosts on every night beyond the most a night can carry would leave a visitor nobody can
        // ever reach and a permanent co-host who silently never airs. Refused rather than trimmed.
        const always = (draft.coHosts ?? []).filter(person => person.everyN === undefined && (person.days?.length ?? 0) === 0);
        if (always.length > MAX_CO_HOSTS) {
            throw httpError(400).withDetails({ message: `a show can have at most ${MAX_CO_HOSTS} co-hosts on every night` });
        }

        for (const guest of people) {
            if (seen.has(guest.personaId)) {
                throw httpError(400).withDetails({
                    message: 'the same character is listed twice among the guest hosts, co-hosts and hosts taking turns',
                });
            }
            seen.add(guest.personaId);

            if (guest.personaId === draft.personaId) {
                throw httpError(400).withDetails({ message: "a slot's own host cannot also be its guest host or its co-host" });
            }

            const persona = UUID.test(guest.personaId) ? await this.personas.find(guest.personaId) : undefined;
            if (persona === undefined) throw httpError(400).withDetails({ message: `there is no character "${guest.personaId}" to sit in` });
            if (!hasKind(persona, 'host')) {
                throw httpError(400).withDetails({
                    message: `${persona.label || 'that character'} is not a host, and only a host can present a show`,
                });
            }
        }
    }

    /** Every slot that can be on at some time: the ones that are not switched off. */
    private async onAirable(): Promise<ScheduleSlot[]> {
        return (await this.slots.list()).filter(slot => slot.off !== true);
    }

    /**
     * Slots that are off go in a list of their own, so a client that reads `slots` as what the station runs
     * goes on being right. The apps draw `slots` as the week, and an older build knows nothing of a switch.
     */
    private async answer(): Promise<ScheduleSlotList> {
        const today = this.today();
        const every = (await this.slots.list()).map(slot => ({ slot, wire: forTheWire(slot, today) }));
        const off = every.filter(({ slot }) => slot.off === true).map(({ wire }) => wire);

        return { slots: every.filter(({ slot }) => slot.off !== true).map(({ wire }) => wire), ...(off.length === 0 ? {} : { switchedOff: off }) };
    }
}

/**
 * A request body as a draft.
 *
 * A provider's playlist is both halves or neither, because one without the other names nothing a
 * playlist reader could be asked for. Sending one alone is treated as sending none rather than refused: what it
 * produces is a slot the station fills itself, which is a coherent slot.
 */
export function draftOf(body: ScheduleSlotInput): ScheduleSlotDraft {
    return {
        label: body.label,
        startsAtMinutes: body.startsAtMinutes,
        endsAtMinutes: body.endsAtMinutes,
        days: body.days ?? [],
        // A chart wins over the station's own playlist, which wins over the pair: the same
        // precedence `ScheduleRepository` reads a row back with. A body naming two is a caller
        // sending a contradiction, and answering it the same way in both directions is what stops a
        // write and its read-back disagreeing.
        ...(body.sourceChartId !== undefined
            ? { source: { chartId: body.sourceChartId, ...(body.sourceChartOrder === undefined ? {} : { chartOrder: body.sourceChartOrder }) } }
            : body.sourceStationPlaylistId !== undefined
              ? { source: { stationPlaylistId: body.sourceStationPlaylistId } }
              : body.sourcePluginId === undefined || body.sourcePlaylistId === undefined
                ? {}
                : { source: { pluginId: body.sourcePluginId, playlistId: body.sourcePlaylistId } }),
        ...(body.personaId?.trim() ? { personaId: body.personaId.trim() } : {}),
        ...(body.brief?.trim() ? { brief: body.brief.trim() } : {}),
        // An empty one is how a client clears it, and is stored as none.
        ...(body.description?.trim() ? { description: body.description.trim() } : {}),
        ...(body.eraFrom === undefined && body.eraTo === undefined
            ? {}
            : { era: { ...(body.eraFrom === undefined ? {} : { from: body.eraFrom }), ...(body.eraTo === undefined ? {} : { to: body.eraTo }) } }),
        ...moodsField(body.moods),
        ...avoidMoodsField(body.avoidMoods),
        ...energyStagesField(body.energyStages),
        // `=== undefined` rather than a falsy test: `false` is a real answer meaning this slot takes
        // no calls, which is not the same as never having been asked.
        ...(body.callins === undefined ? {} : { callins: body.callins }),
        ...(body.mixInSimilar === undefined ? {} : { mixInSimilar: body.mixInSimilar }),
        ...(body.chartPositions === undefined ? {} : { chartPositions: body.chartPositions }),
        ...(body.concerts === undefined ? {} : { concerts: body.concerts }),
        ...(body.beds === undefined ? {} : { beds: body.beds }),
        ...(body.festivalId === undefined ? {} : { festivalId: body.festivalId }),
        // An empty set is how a client clears them, and is stored as none.
        ...(body.artistListIds === undefined || body.artistListIds.length === 0 ? {} : { artistListIds: [...new Set(body.artistListIds)] }),
        // An empty flow is how a client clears one, and is stored as none.
        ...(hasMixFlow(body.mixFlow) ? { mixFlow: body.mixFlow } : {}),
        ...(body.breaks === undefined ? {} : { breaks: body.breaks }),
        ...(body.requestShow === undefined ? {} : { requestShow: body.requestShow }),
        ...(body.requestFollowOn === undefined ? {} : { requestFollowOn: body.requestFollowOn }),
        ...(body.repeatWindowDays === undefined ? {} : { repeatWindowDays: body.repeatWindowDays }),
        ...(body.artistCooldownMinutes === undefined ? {} : { artistCooldownMinutes: body.artistCooldownMinutes }),
        ...(body.maxPerArtist === undefined ? {} : { maxPerArtist: body.maxPerArtist }),
        ...(body.writerOrder === undefined ? {} : { writerOrder: body.writerOrder }),
        ...specialDatesOf(body),
        ...guestHostsOf(body),
        ...coHostsOf(body),
        ...rotatingHostsOf(body),
        ...(body.resumePlaylist === true ? { resumePlaylist: true } : {}),
        ...(body.shufflePlaylist === true ? { shufflePlaylist: true } : {}),
        ...liveOf(body),
        ...(body.enabled === false ? { off: true } : {}),
        mode: body.mode,
        onEnd: body.onEnd,
    };
}

/**
 * Whether a body books a live show, refusing one the table would.
 *
 * Only a special, because a booking is for a date and a weekly one would arm every week whether
 * anybody meant to turn up or not; and no source, because nothing of the slot's own airs. Refused here
 * with a sentence rather than left to migration 0121's check, which reaches the operator as a 500.
 */
function liveOf(body: ScheduleSlotInput): { live?: true } {
    if (body.live !== true) return {};
    if (body.recurrence === undefined && (body.startsOn === undefined || body.endsOn === undefined)) {
        throw httpError(400).withDetails({ message: 'a live show is booked on dates, so it has to be a special' });
    }
    if (body.sourceChartId !== undefined || body.sourceStationPlaylistId !== undefined || body.sourcePlaylistId !== undefined) {
        throw httpError(400).withDetails({ message: 'a live show plays nothing of its own, so it cannot name a playlist or a chart' });
    }

    return { live: true };
}

/**
 * A body's dates as a special's, or nothing for a weekly slot, refusing a range the table would.
 *
 * Refused here with a sentence rather than left to the check constraints in `0074`, because a
 * constraint violation reaches the operator as a 500 with a constraint name in it. Both ends or
 * neither, real dates, in order, and a yearly range shorter than a year: one of a year or more would
 * be every day, which is a weekly slot.
 */
function specialDatesOf(body: ScheduleSlotInput): { dates?: SpecialDates } {
    if (body.recurrence !== undefined) return { dates: { rule: recurrenceOf(body, body.recurrence) } };

    if (body.startsOn === undefined && body.endsOn === undefined) return {};
    if (body.startsOn === undefined || body.endsOn === undefined) {
        throw httpError(400).withDetails({ message: 'a special needs both a first and a last date' });
    }

    const from = stationDateOf(body.startsOn);
    const to = stationDateOf(body.endsOn);
    if (from === undefined || to === undefined) throw httpError(400).withDetails({ message: "a special's dates must be real dates, as YYYY-MM-DD" });
    if (body.endsOn < body.startsOn) throw httpError(400).withDetails({ message: "a special's last date cannot come before its first" });

    const yearly = body.yearly === true;
    if (yearly && body.endsOn >= dateKey({ ...from, year: from.year + 1 })) {
        throw httpError(400).withDetails({ message: 'a special that repeats every year has to be shorter than a year' });
    }

    return { dates: { from: body.startsOn, to: body.endsOn, yearly } };
}

/**
 * A body's rule, refusing what could only ever be a show that quietly never airs.
 *
 * A rule and a weekday mask are two answers to one question, and they would have to coincide: a
 * mask leaving out the Thursday that Thanksgiving is on is a special nobody hears from again.
 */
function recurrenceOf(body: ScheduleSlotInput, recurrence: OccasionRuleFields): OccasionRule {
    if (body.startsOn !== undefined || body.endsOn !== undefined || body.yearly === true) {
        throw httpError(400).withDetails({ message: 'a special runs on dates or by a rule, not both' });
    }
    if ((body.days ?? []).length > 0) {
        throw httpError(400).withDetails({ message: 'a special on a rule runs on the day the rule names, so it cannot name weekdays as well' });
    }

    const rule = occasionRuleOf(recurrence);
    if (typeof rule === 'string') throw httpError(400).withDetails({ message: rule });

    return rule;
}

/**
 * A body with the slot's stored rule put back, when it names neither dates nor a rule.
 *
 * A rewrite is the whole row, and a client built before rules existed reads a special on one as having
 * no dates and writes it back the same way, which would turn Halloween night into every night. So a
 * slot on a rule stays on one until a body says otherwise, and the cost is that one cannot be made
 * weekly by editing it: nothing offers that, and deleting it and adding a weekly block still does.
 */
function keepingRecurrence(body: ScheduleSlotInput, stored: ScheduleSlot | undefined): ScheduleSlotInput {
    if (body.recurrence !== undefined || body.startsOn !== undefined || body.endsOn !== undefined) return body;
    if (stored?.dates === undefined || !isRecurrence(stored.dates)) return body;

    return { ...body, recurrence: occasionRuleFields(stored.dates.rule) };
}

/**
 * A body that says nothing about the mix flow leaves the slot's flow where it is.
 *
 * `keepingBeds`' argument: a client built before the field existed (an older desktop app) rewrites the
 * whole row without it, and reading that as "no flow" would quietly lift every limit on a show because
 * somebody corrected its name. A client that means to clear the flow sends one with no nodes.
 */
function keepingMixFlow(body: ScheduleSlotInput, stored: ScheduleSlot | undefined): ScheduleSlotInput {
    return body.mixFlow === undefined && stored?.mixFlow !== undefined ? { ...body, mixFlow: stored.mixFlow } : body;
}

/**
 * A body that says nothing about the artist lists leaves the slot's where they are.
 *
 * `keepingMixFlow`'s argument: an older desktop build rewriting the row would otherwise take a show's
 * acts away because somebody corrected its name. A client that means to clear them sends an empty set.
 */
function keepingArtistLists(body: ScheduleSlotInput, stored: ScheduleSlot | undefined): ScheduleSlotInput {
    return body.artistListIds === undefined && stored?.artistListIds !== undefined ? { ...body, artistListIds: [...stored.artistListIds] } : body;
}

/**
 * A body that says nothing about the hosts taking turns leaves the slot's list where it is.
 *
 * `keepingMixFlow`'s argument: the field is newer than every native app's build, and one of those
 * rewriting a guest slot without it would quietly hand the hour back to the station's own host because
 * somebody corrected its name. A client that means to make it an ordinary slot sends an empty list.
 */
function keepingRotatingHosts(body: ScheduleSlotInput, stored: ScheduleSlot | undefined): ScheduleSlotInput {
    return body.rotatingHosts === undefined && stored?.rotatingHosts !== undefined ? { ...body, rotatingHosts: [...stored.rotatingHosts] } : body;
}

/**
 * A body that says nothing about energy stages leaves the slot's stages where they are.
 *
 * `keepingMixFlow`'s argument: the field is newer than every native app's build, and one of those
 * rewriting a slot without it would quietly flatten a show's arc because somebody corrected its name. A
 * client that means to clear the stages sends an empty list.
 */
function keepingEnergyStages(body: ScheduleSlotInput, stored: ScheduleSlot | undefined): ScheduleSlotInput {
    return body.energyStages === undefined && stored?.energyStages !== undefined ? { ...body, energyStages: [...stored.energyStages] } : body;
}

/**
 * A flow that would not run as drawn is refused at the save, every reason at once, so the canvas can put
 * each on its node. See `mixFlowProblems`.
 */
function refuseMixFlow(draft: ScheduleSlotDraft): void {
    const problems = mixFlowProblems(draft.mixFlow);
    if (problems.length > 0) {
        throw httpError(400).withDetails({ message: `the mix flow cannot run as drawn: ${problems.join('; ')}`, problems });
    }
}

/**
 * A body that says nothing about the description leaves it where it is.
 *
 * `keepingMixFlow`'s argument: a client built before the field existed (an older desktop app) rewrites the
 * whole row without it, and reading that as "none" would wipe what listeners are told about a show
 * because somebody dragged it to a new hour. A client that means to clear it sends an empty string.
 */
function keepingDescription(body: ScheduleSlotInput, stored: ScheduleSlot | undefined): ScheduleSlotInput {
    return body.description === undefined && stored?.description !== undefined ? { ...body, description: stored.description } : body;
}

/**
 * A body that says nothing about beds leaves the slot's answer where it is.
 *
 * `keepingSwitch`'s argument for a field absent means yes on: a client built before the field existed
 * (an older desktop or phone app) rewrites the whole row without it, and reading that as yes would put
 * beds back under a show its operator had made dry because somebody corrected its name.
 */
function keepingBeds(body: ScheduleSlotInput, stored: ScheduleSlot | undefined): ScheduleSlotInput {
    return body.beds === undefined && stored?.beds !== undefined ? { ...body, beds: stored.beds } : body;
}

/**
 * A body that says nothing about the switch leaves it where it is.
 *
 * A rewrite is the whole row, and a client built before the switch existed sends no `enabled`, so reading
 * that as on would put a switched-off show on the air because somebody corrected its name.
 */
function keepingSwitch(body: ScheduleSlotInput, stored: ScheduleSlot | undefined): ScheduleSlotInput {
    return body.enabled === undefined && stored?.off === true ? { ...body, enabled: false } : body;
}

/**
 * A body's guest hosts, each saying WHEN in exactly one way.
 *
 * Fixed nights or odds, never both and never neither: a guest host on every night is the slot's
 * host, and one with both would have a rule nobody could predict from the form. A cooldown means
 * nothing without odds. Refused here with a sentence rather than left to the table's checks, which
 * reach the operator as a 500.
 */
function guestHostsOf(body: ScheduleSlotInput): { guestHosts?: SlotPerson[] } {
    const guests = (body.guestHosts ?? []).map(guest => {
        const days = guest.days === undefined || guest.days.length === 0 ? undefined : [...new Set(guest.days)].sort();

        if (days !== undefined && guest.everyN !== undefined) {
            throw httpError(400).withDetails({ message: 'a guest host sits in on fixed nights or at random, not both' });
        }
        if (days === undefined && guest.everyN === undefined) {
            throw httpError(400).withDetails({ message: 'a guest host needs the nights they sit in, or how often at random' });
        }
        if (guest.cooldownDays !== undefined && guest.everyN === undefined) {
            throw httpError(400).withDetails({ message: 'a gap between nights only applies to a guest host who comes at random' });
        }

        return {
            personaId: guest.personaId.trim(),
            ...(days === undefined ? {} : { days }),
            ...(guest.everyN === undefined ? {} : { everyN: guest.everyN }),
            ...(guest.cooldownDays === undefined ? {} : { cooldownDays: guest.cooldownDays }),
        };
    });

    return guests.length === 0 ? {} : { guestHosts: guests };
}

/**
 * A body's co-hosts: every night (neither days nor odds), on fixed nights, or as a visitor at random.
 * Fixed nights and odds together are refused for {@link guestHostsOf}'s reason, and so is a gap
 * between visits with no odds to space out.
 */
function coHostsOf(body: ScheduleSlotInput): { coHosts?: SlotPerson[] } {
    const coHosts = (body.coHosts ?? []).map(person => {
        const days = person.days === undefined || person.days.length === 0 ? undefined : [...new Set(person.days)].sort();

        if (days !== undefined && person.everyN !== undefined) {
            throw httpError(400).withDetails({ message: 'a co-host is on fixed nights or comes at random, not both' });
        }
        if (person.cooldownDays !== undefined && person.everyN === undefined) {
            throw httpError(400).withDetails({ message: 'a gap between nights only applies to a co-host who comes at random' });
        }

        return {
            personaId: person.personaId.trim(),
            ...(days === undefined ? {} : { days }),
            ...(person.everyN === undefined ? {} : { everyN: person.everyN }),
            ...(person.cooldownDays === undefined ? {} : { cooldownDays: person.cooldownDays }),
        };
    });

    return coHosts.length === 0 ? {} : { coHosts };
}

/**
 * A body's hosts taking turns, trimmed, with a name listed twice kept once: the deal gives each host one
 * turn a round, so a second mention could only ever be read as the first.
 */
function rotatingHostsOf(body: ScheduleSlotInput): { rotatingHosts?: string[] } {
    const rota = [...new Set((body.rotatingHosts ?? []).map(personaId => personaId.trim()).filter(personaId => personaId !== ''))];
    return rota.length === 0 ? {} : { rotatingHosts: rota };
}

/** A persona id is a uuid, and anything else would reach Postgres as a type error rather than a 400. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A special's days as the wire lays them out, with when a rule next falls, which only the station can work out. */
function datesForTheWire(dates: SpecialDates | undefined, today: StationDate) {
    if (dates === undefined) return {};
    if (!isRecurrence(dates)) return { startsOn: dates.from, endsOn: dates.to, yearly: dates.yearly };

    const next = nextOccasionDate(dates.rule, today);

    return { recurrence: occasionRuleFields(dates.rule), ...(next === undefined ? {} : { nextDate: dateKey(next) }) };
}

/** The stored shape flattened back to the wire's, where a source is optional fields rather than one object. */
function forTheWire(slot: ScheduleSlot, today: StationDate): ScheduleSlotList['slots'][number] {
    return {
        id: slot.id,
        label: slot.label,
        startsAtMinutes: slot.startsAtMinutes,
        endsAtMinutes: slot.endsAtMinutes,
        days: [...slot.days],
        ...(slot.off === true ? { enabled: false } : {}),
        ...(slot.source === undefined
            ? {}
            : isChartSource(slot.source)
              ? { sourceChartId: slot.source.chartId, ...(slot.source.chartOrder === undefined ? {} : { sourceChartOrder: slot.source.chartOrder }) }
              : isStationPlaylistSource(slot.source)
                ? { sourceStationPlaylistId: slot.source.stationPlaylistId }
                : { sourcePluginId: slot.source.pluginId, sourcePlaylistId: slot.source.playlistId }),
        ...(slot.personaId === undefined ? {} : { personaId: slot.personaId }),
        ...(slot.brief === undefined ? {} : { brief: slot.brief }),
        ...(slot.description === undefined ? {} : { description: slot.description }),
        ...(slot.era?.from === undefined ? {} : { eraFrom: slot.era.from }),
        ...(slot.era?.to === undefined ? {} : { eraTo: slot.era.to }),
        ...(slot.moods === undefined ? {} : { moods: slot.moods }),
        ...(slot.avoidMoods === undefined ? {} : { avoidMoods: slot.avoidMoods }),
        ...(slot.energyStages === undefined ? {} : { energyStages: slot.energyStages }),
        ...(slot.callins === undefined ? {} : { callins: slot.callins }),
        ...(slot.mixInSimilar === undefined ? {} : { mixInSimilar: slot.mixInSimilar }),
        ...(slot.chartPositions === undefined ? {} : { chartPositions: slot.chartPositions }),
        ...(slot.concerts === undefined ? {} : { concerts: slot.concerts }),
        ...(slot.beds === undefined ? {} : { beds: slot.beds }),
        ...(slot.festivalId === undefined ? {} : { festivalId: slot.festivalId }),
        ...(slot.artistListIds === undefined ? {} : { artistListIds: [...slot.artistListIds] }),
        ...(slot.mixFlow === undefined ? {} : { mixFlow: slot.mixFlow }),
        ...(slot.breaks === undefined ? {} : { breaks: slot.breaks }),
        ...(slot.requestShow === undefined ? {} : { requestShow: slot.requestShow }),
        ...(slot.requestFollowOn === undefined ? {} : { requestFollowOn: slot.requestFollowOn }),
        ...(slot.repeatWindowDays === undefined ? {} : { repeatWindowDays: slot.repeatWindowDays }),
        ...(slot.artistCooldownMinutes === undefined ? {} : { artistCooldownMinutes: slot.artistCooldownMinutes }),
        ...(slot.maxPerArtist === undefined ? {} : { maxPerArtist: slot.maxPerArtist }),
        ...(slot.writerOrder === undefined ? {} : { writerOrder: slot.writerOrder }),
        ...datesForTheWire(slot.dates, today),
        ...(slot.coHosts === undefined || slot.coHosts.length === 0
            ? {}
            : {
                  coHosts: slot.coHosts.map(person => ({
                      personaId: person.personaId,
                      ...(person.days === undefined ? {} : { days: [...person.days] }),
                      ...(person.everyN === undefined ? {} : { everyN: person.everyN }),
                      ...(person.cooldownDays === undefined ? {} : { cooldownDays: person.cooldownDays }),
                  })),
              }),
        ...(slot.rotatingHosts === undefined || slot.rotatingHosts.length === 0 ? {} : { rotatingHosts: [...slot.rotatingHosts] }),
        ...(slot.guestHosts === undefined || slot.guestHosts.length === 0
            ? {}
            : {
                  guestHosts: slot.guestHosts.map(guest => ({
                      personaId: guest.personaId,
                      ...(guest.days === undefined ? {} : { days: [...guest.days] }),
                      ...(guest.everyN === undefined ? {} : { everyN: guest.everyN }),
                      ...(guest.cooldownDays === undefined ? {} : { cooldownDays: guest.cooldownDays }),
                  })),
              }),
        // Always sent, false included, so a client reading a slot never has to know what absent means.
        resumePlaylist: slot.resumePlaylist === true,
        shufflePlaylist: slot.shufflePlaylist === true,
        live: slot.live === true,
        mode: slot.mode,
        onEnd: slot.onEnd,
    };
}
