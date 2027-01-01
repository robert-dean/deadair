// `current` carries two distinctions that look like one fact each. The first is what the clock says
// should be on against what the station is actually airing: they differ for exactly as long as an
// operator's own choice is holding, and a console that collapsed them would be confidently wrong for
// precisely that stretch. The second is the block on now against the blocks after it — the same
// projection the timetable draws, answered here so a page can lead with what is on rather than
// deriving station-local dates in a browser that does not know the station's timezone.

import type { MixFlow } from '../../../src/modules/schedule/types/mix.types.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Logger } from '@maroonedsoftware/logger';
import type { AppConfig } from '@maroonedsoftware/appconfig';

import { draftOf, ScheduleService } from '../../../src/modules/schedule/schedule.service.js';
import type { ScheduleRepository } from '../../../src/modules/schedule/schedule.repository.js';
import type { DirectorService } from '../../../src/modules/director/director.service.js';
import type { PersonaRepository } from '../../../src/modules/personas/persona.repository.js';
import type { ArtistListRepository } from '../../../src/modules/schedule/artist.list.repository.js';
import type { FestivalRepository } from '../../../src/modules/schedule/festival.repository.js';
import type { ScheduleSlot } from '../../../src/modules/director/schedule.js';
import type { ScheduleSlotInput } from '../../../src/modules/schedule/types/schedule.types.js';
import type { PersonaKind } from '../../../src/modules/personas/persona.js';

const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as unknown as Logger;

const slot = (id: string, startsAtMinutes: number, endsAtMinutes: number, days: readonly number[] = []): ScheduleSlot => ({
    id,
    label: id,
    startsAtMinutes,
    endsAtMinutes,
    days,
    mode: 'rotation',
    onEnd: 'extend',
});

function build(
    options: {
        slots?: ScheduleSlot[];
        airing?: string;
        settings?: Record<string, string>;
        personas?: Record<string, { kinds: PersonaKind[]; label: string }>;
        festivals?: readonly string[];
        artistLists?: readonly string[];
    } = {},
) {
    const slots = {
        list: vi.fn(async () => options.slots ?? []),
        // Written back into the list, so what `update` answers is the saved slot read back.
        update: vi.fn(async (id: string, draft: Partial<ScheduleSlot>) => {
            const list = options.slots ?? [];
            const index = list.findIndex(candidate => candidate.id === id);
            if (index < 0) return undefined;
            list[index] = { id, ...draft } as ScheduleSlot;
            return list[index];
        }),
    } as unknown as ScheduleRepository;
    const director = {
        status: vi.fn(() => ({
            active: true,
            airMode: 'audience' as const,
            remaining: 0,
            ...(options.airing === undefined ? {} : { slotId: options.airing }),
        })),
    } as unknown as DirectorService;

    // Real STRINGS, never numbers or booleans: every layer of AppConfig holds strings, and a double
    // that hands back something else proves nothing about what the app will read. That matters for
    // the sustaining period below in particular -- a test handing over `1975` would pass whether or
    // not the service parses at all.
    const config = {
        get: vi.fn((key: string, fallback?: unknown) => options.settings?.[key] ?? (key === 'station.timezone' ? 'Europe/London' : fallback)),
        has: vi.fn(() => true),
    } as unknown as AppConfig;

    const personas = {
        find: vi.fn(async (id: string) => (options.personas?.[id] === undefined ? undefined : { id, ...options.personas[id] })),
    } as unknown as PersonaRepository;

    const festivals = {
        find: vi.fn(async (id: string) => (options.festivals?.includes(id) ? { id } : undefined)),
    } as unknown as FestivalRepository;

    const artistLists = {
        findMany: vi.fn(async (ids: readonly string[]) =>
            ids.filter(id => options.artistLists?.includes(id)).map(id => ({ id, name: id, artists: [] })),
        ),
    } as unknown as ArtistListRepository;

    return new ScheduleService(slots, director, personas, festivals, artistLists, config, logger);
}

describe('ScheduleService.current', () => {
    // Wednesday 19 August 2026, 13:00 in Europe/London (BST, so an hour ahead of the instant). Fixed
    // because every assertion below is about which blocks are still to come, which is a question
    // about a particular afternoon.
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-08-19T12:00:00Z'));
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('answers with the clock and nothing else for a station with no schedule', async () => {
        // `now` is unconditional: it is what makes "an hour left" a subtraction rather than a guess,
        // and a station with no schedule still has a clock.
        expect(await build().current()).toEqual({ now: '2026-08-19 13:00:00', timezone: 'Europe/London', upcoming: [] });
    });

    it('names the zone the clock was read in, so a console elsewhere can tell the two apart', async () => {
        expect((await build({ settings: { 'station.timezone': 'America/New_York' } }).current()).timezone).toBe('America/New_York');
    });

    it('reports the same slot twice when the station is airing what is due', async () => {
        // Midnight and midday both exist, so whichever the clock is in, the station is on it.
        const service = build({ slots: [slot('all-day', 0, 0)], airing: 'all-day' });

        expect(await service.current()).toMatchObject({ slotId: 'all-day', airingSlotId: 'all-day' });
    });

    it('reports both when an operator has taken the station over', async () => {
        // The state the manual-takeover rule creates: the clock wants one slot and the running order
        // belongs to another, and it stays that way until the next slot BEGINS. Both have to come
        // back or the console cannot draw the difference.
        const service = build({ slots: [slot('daytime', 0, 0)], airing: 'evening' });

        expect(await service.current()).toMatchObject({ slotId: 'daytime', airingSlotId: 'evening' });
    });

    it('leaves the airing slot out for a station that belongs to no slot', async () => {
        // The commonest form of a takeover, and the one worth pinning: a station put on by hand
        // before there was a schedule at all has no slot on its running order. That is an absent
        // field rather than a match, so the console still knows the two disagree.
        const service = build({ slots: [slot('daytime', 0, 0)] });

        expect(await service.current()).not.toHaveProperty('airingSlotId');
    });

    it('leads with the block it is part-way through, and cuts an overnight one at midnight', async () => {
        // A block is over when it ENDS, so the one on now is the first thing coming rather than
        // something already past — which is the whole point of the strip this feeds. The block behind
        // it runs to six in the morning and arrives as two, exactly as the timetable draws it.
        const service = build({ slots: [slot('daytime', 6 * 60, 18 * 60), slot('evening', 18 * 60, 6 * 60)] });

        const { upcoming } = await service.current();

        expect(upcoming.slice(0, 3)).toEqual([
            { slotId: 'daytime', label: 'daytime', start: '2026-08-19 06:00:00', end: '2026-08-19 18:00:00' },
            { slotId: 'evening', label: 'evening', start: '2026-08-19 18:00:00', end: '2026-08-20 00:00:00' },
            { slotId: 'evening', label: 'evening', start: '2026-08-20 00:00:00', end: '2026-08-20 06:00:00' },
        ]);
    });

    it("tells a listener what the coming shows are, from each slot's description", async () => {
        const service = build({
            slots: [{ ...slot('evening', 18 * 60, 20 * 60), brief: 'nothing loud', description: 'Quiet records for the drive home.' }],
        });

        const { upcoming } = await service.current();

        expect(upcoming[0]).toMatchObject({ slotId: 'evening', description: 'Quiet records for the drive home.' });
        expect(upcoming[0]).not.toHaveProperty('brief');
    });

    it('leaves a gap absent rather than filling it', async () => {
        // Nothing is on at one in the afternoon and the next block starts at six. The answer is the
        // six o'clock block with no slot in force — what plays in between is the sustaining source,
        // which is a different question and not this one's to answer.
        const service = build({ slots: [slot('evening', 18 * 60, 20 * 60)] });

        const answer = await service.current();

        expect(answer.slotId).toBeUndefined();
        expect(answer.upcoming[0]).toMatchObject({ slotId: 'evening', start: '2026-08-19 18:00:00' });
    });

    it('looks far enough ahead to find a block that runs one day a week', async () => {
        // The reason the look-ahead is a week and not a day or two: a station whose only block is on
        // Sundays would otherwise be told nothing is scheduled, which is the opposite of true.
        const service = build({ slots: [slot('sundays', 10 * 60, 12 * 60, [0])] });

        const { upcoming } = await service.current();

        expect(upcoming).toEqual([{ slotId: 'sundays', label: 'sundays', start: '2026-08-23 10:00:00', end: '2026-08-23 12:00:00' }]);
    });

    it('answers three blocks and no more', async () => {
        // Enough for "on now, up next, after that". A fourth is a timetable, and the page asking this
        // is already drawing one.
        const service = build({ slots: [slot('all-day', 0, 0)] });

        expect((await service.current()).upcoming).toHaveLength(3);
    });
});

describe('ScheduleService.timetable', () => {
    it("anchors on the station's own today and echoes the range it drew", async () => {
        // The reason `from` is optional at all: a browser cannot work out what day it is at the
        // station, so an absent one has to mean "you tell me" and the answer has to say what it
        // chose. Everything after that is a caller adding days to a string.
        const service = build({ slots: [slot('all-day', 0, 0)] });

        const drawn = await service.timetable({});

        expect(drawn.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(drawn.days).toBe(7);
        expect(drawn.occurrences).toHaveLength(7);
    });

    it('derives the weekday from the date rather than trusting the caller', async () => {
        // 2026-08-19 is a Wednesday. A slot that runs only on Wednesdays must therefore be drawn on
        // the first day and on nothing else in the week. This is the one field a client could get
        // wrong in a way that silently draws a different schedule than the station will air.
        const service = build({ slots: [slot('midweek', 0, 0, [3])] });

        const drawn = await service.timetable({ from: '2026-08-19', days: 3 });

        // Wednesday alone, out of three days asked for. Nothing stretches to cover Thursday and
        // Friday any more, so this genuinely tests the weekday rather than passing because every day
        // was covered regardless.
        expect(drawn.occurrences.map(block => block.start.slice(0, 10))).toEqual(['2026-08-19']);
    });

    it('falls back to today for a date it cannot read, rather than erroring', async () => {
        // A hand-typed URL should not produce a blank page, and there is nothing here worth a 400:
        // the worst outcome of falling back is that the operator is looking at this week.
        const service = build({ slots: [slot('all-day', 0, 0)] });

        const drawn = await service.timetable({ from: 'yesterday' });

        expect(drawn.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(drawn.occurrences.length).toBeGreaterThan(0);
    });
});

describe('a booked live show on the clock', () => {
    // The weekly show under a live show is what airs until the presenter is heard, and what the
    // hand-back resumes, so the changeover never moves onto the live slot. The grid still draws it.
    const live: ScheduleSlot = { ...slot('pirate', 0, 0), dates: { from: '2000-01-01', to: '2099-12-31', yearly: false }, live: true };

    it('is never the slot in force, so the weekly show under it stays on', async () => {
        const service = build({ slots: [slot('weekly', 0, 0), live] });

        expect((await service.inForce())?.id).toBe('weekly');
    });

    it('is drawn on the timetable, marked live', async () => {
        const service = build({ slots: [slot('weekly', 0, 0), live] });

        const drawn = await service.timetable({ days: 1 });

        expect(drawn.occurrences).toEqual([expect.objectContaining({ slotId: 'pirate', live: true })]);
    });
});

describe('ScheduleService.update', () => {
    // What an edit to the airing slot does NOT do: it never touches what is on air now. The log line
    // this test pins is the reason a station that looks unchanged after a save is not a bug: the
    // running order belongs to this slot until it next comes round, and the log says so beside the
    // ordinary "an operator edited a slot" line rather than in place of it.
    //
    // Cleared per case because `logger.info` is one mock shared across this whole file: without this
    // the second case below would see the first case's own "on air" call and pass for the wrong
    // reason.
    beforeEach(() => {
        vi.mocked(logger.info).mockClear();
    });

    const body = (over: Partial<ScheduleSlotInput> = {}): ScheduleSlotInput => ({
        label: 'Late Night',
        startsAtMinutes: 22 * 60,
        endsAtMinutes: 2 * 60,
        mode: 'rotation',
        onEnd: 'extend',
        ...over,
    });

    it('names the slot as on air when the running order belongs to it', async () => {
        const service = build({ slots: [slot('evening', 18 * 60, 22 * 60)], airing: 'evening' });

        await service.update('evening', body({ label: 'Evening Drive' }));

        expect(logger.info).toHaveBeenCalledWith('schedule: the edited slot is on air; the change applies at its next occurrence', {
            slot: 'evening',
        });
    });

    it('stores a playlist the station owns as its own arm, and hands it back the same way', async () => {
        const service = build({ slots: [slot('rock', 18 * 60, 22 * 60)] });
        const id = '0a0b0c0d-0000-4000-8000-000000000001';

        const { slots } = await service.update(
            'rock',
            body({ sourceStationPlaylistId: id, sourcePluginId: 'deadair.navidrome', sourcePlaylistId: 'pl-1' }),
        );
        const saved = slots[0];

        // Named beside a provider pair, the station's own playlist wins, which is the order the
        // repository reads a row back in, so a write and its read-back cannot disagree.
        expect(saved).toMatchObject({ sourceStationPlaylistId: id });
        expect(saved).not.toHaveProperty('sourcePluginId');
        expect(saved).not.toHaveProperty('sourcePlaylistId');
    });

    it('stores whether the host talks, and hands it back the same way', async () => {
        const service = build({ slots: [slot('countdown', 9 * 60, 13 * 60)] });

        const { slots } = await service.update('countdown', body({ mode: 'setlist', breaks: true }));

        expect(slots[0]).toMatchObject({ mode: 'setlist', breaks: true });
    });

    it('stores the festival a slot is built around, and hands it back', async () => {
        const festival = '0a0b0c0d-0000-4000-8000-0000000000f1';
        const service = build({ slots: [slot('weekend', 12 * 60, 18 * 60)], festivals: [festival] });

        const { slots } = await service.update('weekend', body({ festivalId: festival }));

        expect(slots[0]).toMatchObject({ festivalId: festival });
    });

    it('refuses a festival the station does not hold, rather than letting the key answer a 500', async () => {
        const service = build({ slots: [slot('weekend', 12 * 60, 18 * 60)] });

        await expect(service.update('weekend', body({ festivalId: '0a0b0c0d-0000-4000-8000-0000000000f2' }))).rejects.toMatchObject({
            statusCode: 400,
        });
    });

    it('stores a request show and hands it back the same way', async () => {
        const service = build({ slots: [slot('requests', 20 * 60, 23 * 60)] });

        const { slots } = await service.update('requests', body({ requestShow: true, requestFollowOn: 2 }));

        expect(slots[0]).toMatchObject({ requestShow: true, requestFollowOn: 2 });
    });

    it('stores which writer a slot asks first and hands it back', async () => {
        const service = build({ slots: [slot('phrasings', 20 * 60, 21 * 60)] });

        const { slots } = await service.update('phrasings', body({ writerOrder: 'station' }));

        expect(slots[0]).toMatchObject({ writerOrder: 'station' });
    });

    it('stores the repeat rules a slot lifts and hands them back, a zero as a zero', async () => {
        const service = build({ slots: [slot('one-artist', 20 * 60, 21 * 60)] });

        const { slots } = await service.update('one-artist', body({ repeatWindowDays: 0, artistCooldownMinutes: 0, maxPerArtist: 20 }));

        expect(slots[0]).toMatchObject({ repeatWindowDays: 0, artistCooldownMinutes: 0, maxPerArtist: 20 });
    });

    describe('guest hosts', () => {
        const ROCKZO = '0a0b0c0d-0000-4000-8000-0000000000aa';
        const CALLER = '0a0b0c0d-0000-4000-8000-0000000000bb';
        const personas = {
            [ROCKZO]: { kinds: ['host' as const], label: 'Dr. Rockzo' },
            [CALLER]: { kinds: ['caller' as const], label: 'The Pedant' },
        };

        it('stores a random guest and hands them back the same way', async () => {
            const service = build({ slots: [slot('b', 990, 0)], personas });

            const { slots } = await service.update('b', body({ guestHosts: [{ personaId: ROCKZO, everyN: 7 }] }));

            expect(slots[0]?.guestHosts).toEqual([{ personaId: ROCKZO, everyN: 7 }]);
        });

        it('refuses a character who is not a host', async () => {
            const service = build({ slots: [slot('b', 990, 0)], personas });

            await expect(service.update('b', body({ guestHosts: [{ personaId: CALLER, days: [5] }] }))).rejects.toMatchObject({ statusCode: 400 });
        });

        it('refuses a guest with both fixed nights and odds, or with neither', async () => {
            const service = build({ slots: [slot('b', 990, 0)], personas });

            await expect(service.update('b', body({ guestHosts: [{ personaId: ROCKZO, days: [5], everyN: 7 }] }))).rejects.toMatchObject({
                statusCode: 400,
            });
            await expect(service.update('b', body({ guestHosts: [{ personaId: ROCKZO }] }))).rejects.toMatchObject({ statusCode: 400 });
        });

        it("refuses the slot's own host as its guest", async () => {
            const service = build({ slots: [slot('b', 990, 0)], personas });

            await expect(service.update('b', body({ personaId: ROCKZO, guestHosts: [{ personaId: ROCKZO, days: [5] }] }))).rejects.toMatchObject({
                statusCode: 400,
            });
        });

        it('says who presents tonight on the current route, and whose show it is', async () => {
            vi.useFakeTimers();
            // 18:00 London on Friday 9 October 2026.
            vi.setSystemTime(new Date('2026-10-09T17:00:00Z'));
            try {
                const boneyard: ScheduleSlot = { ...slot('b', 990, 0), personaId: 'ozzy', guestHosts: [{ personaId: 'rockzo', days: [5] }] };
                const now = await build({ slots: [boneyard] }).current();

                expect(now).toMatchObject({ slotId: 'b', hostPersonaId: 'rockzo', regularPersonaId: 'ozzy' });
            } finally {
                vi.useRealTimers();
            }
        });

        it('stores co-hosts beside the guest hosts and hands both back', async () => {
            const LEMMY = '0a0b0c0d-0000-4000-8000-0000000000cc';
            const service = build({
                slots: [slot('b', 990, 0)],
                personas: { ...personas, [LEMMY]: { kinds: ['host' as const], label: "Lemmy's Ghost" } },
            });

            const { slots } = await service.update(
                'b',
                body({ guestHosts: [{ personaId: ROCKZO, everyN: 7 }], coHosts: [{ personaId: LEMMY, everyN: 25, cooldownDays: 14 }] }),
            );

            expect(slots[0]).toMatchObject({ coHosts: [{ personaId: LEMMY, everyN: 25, cooldownDays: 14 }] });
        });

        it('refuses a fourth co-host on every night, and the same character twice across the two lists', async () => {
            const service = build({ slots: [slot('b', 990, 0)], personas });
            const every = (id: string) => ({ personaId: id });

            await expect(service.update('b', body({ coHosts: [every('a'), every('b'), every('c'), every('d')] }))).rejects.toMatchObject({
                statusCode: 400,
            });
            await expect(
                service.update('b', body({ guestHosts: [{ personaId: ROCKZO, days: [5] }], coHosts: [{ personaId: ROCKZO }] })),
            ).rejects.toMatchObject({ statusCode: 400 });
        });

        it('says which night is on and who presents it', () => {
            const service = build();
            const boneyard: ScheduleSlot = { ...slot('b', 990, 0), personaId: 'ozzy', guestHosts: [{ personaId: 'rockzo', days: [5] }] };

            // 18:00 London on Friday 9 October 2026.
            expect(service.nightOf(boneyard, Date.parse('2026-10-09T17:00:00Z'))).toEqual({
                date: '2026-10-09',
                host: { personaId: 'rockzo', regularPersonaId: 'ozzy', guest: true },
                coHosts: [],
            });
            expect(service.hostOn(boneyard, '2026-10-10')).toEqual({ personaId: 'ozzy', guest: false, coHosts: [] });
        });
    });

    describe('a guest slot', () => {
        const WAYNE = '0a0b0c0d-0000-4000-8000-0000000000d1';
        const PETER = '0a0b0c0d-0000-4000-8000-0000000000d2';
        const CALLER = '0a0b0c0d-0000-4000-8000-0000000000d3';
        const personas = {
            [WAYNE]: { kinds: ['host' as const], label: 'Wayne' },
            [PETER]: { kinds: ['host' as const], label: 'Peter' },
            [CALLER]: { kinds: ['caller' as const], label: 'The Pedant' },
        };

        it('stores the hosts taking turns, once each, and hands them back in the order written', async () => {
            const service = build({ slots: [slot('b', 990, 0)], personas });

            const { slots } = await service.update('b', body({ rotatingHosts: [PETER, ` ${WAYNE} `, PETER] }));

            expect(slots[0]?.rotatingHosts).toEqual([PETER, WAYNE]);
        });

        it('refuses a host of its own, a guest host sitting in, or a character who is not a host', async () => {
            const service = build({ slots: [slot('b', 990, 0)], personas });

            await expect(service.update('b', body({ personaId: WAYNE, rotatingHosts: [PETER] }))).rejects.toMatchObject({ statusCode: 400 });
            await expect(service.update('b', body({ rotatingHosts: [WAYNE], guestHosts: [{ personaId: PETER, days: [5] }] }))).rejects.toMatchObject({
                statusCode: 400,
            });
            await expect(service.update('b', body({ rotatingHosts: [WAYNE, CALLER] }))).rejects.toMatchObject({ statusCode: 400 });
        });

        it('refuses a co-host who is also taking turns', async () => {
            const service = build({ slots: [slot('b', 990, 0)], personas });

            await expect(service.update('b', body({ rotatingHosts: [WAYNE, PETER], coHosts: [{ personaId: PETER }] }))).rejects.toMatchObject({
                statusCode: 400,
            });
        });

        it('keeps the list through a rewrite that leaves it out, and an empty list makes it an ordinary slot', async () => {
            const list: ScheduleSlot[] = [{ ...slot('b', 990, 0), rotatingHosts: [WAYNE, PETER] }];
            const service = build({ slots: list, personas });

            await service.update('b', body({ label: 'renamed' }));
            expect(list[0]).toMatchObject({ label: 'renamed', rotatingHosts: [WAYNE, PETER] });

            await service.update('b', body({ rotatingHosts: [] }));
            expect(list[0]).not.toHaveProperty('rotatingHosts');
        });
    });

    describe('a special', () => {
        const halloween = (over: Partial<ScheduleSlotInput> = {}) =>
            body({
                label: 'Halloween',
                startsAtMinutes: 20 * 60,
                endsAtMinutes: 23 * 60,
                startsOn: '2026-10-31',
                endsOn: '2026-10-31',
                yearly: true,
                ...over,
            });

        it('stores its dates and hands them back the same way', async () => {
            const service = build({ slots: [slot('h', 20 * 60, 23 * 60)] });

            const { slots } = await service.update('h', halloween());

            expect(slots[0]).toMatchObject({ startsOn: '2026-10-31', endsOn: '2026-10-31', yearly: true });
        });

        it('may cut into a weekly block, which is what it is for', async () => {
            const service = build({ slots: [slot('boneyard', 16 * 60 + 30, 0), slot('h', 1, 2)] });

            await expect(service.update('h', halloween())).resolves.toBeDefined();
        });

        it('may not overlap another special', async () => {
            const other: ScheduleSlot = { ...slot('party', 21 * 60, 22 * 60), dates: { from: '2026-10-25', to: '2026-11-01', yearly: false } };
            const service = build({ slots: [other, slot('h', 1, 2)] });

            await expect(service.update('h', halloween())).rejects.toMatchObject({ statusCode: 409 });
        });

        describe('on a rule', () => {
            afterEach(() => {
                vi.useRealTimers();
            });

            const FIXED = { ruleKind: 'fixed', month: 10, day: 31 } as const;
            const ruled = (over: Partial<ScheduleSlotInput> = {}) =>
                halloween({ startsOn: undefined, endsOn: undefined, yearly: undefined, recurrence: FIXED, ...over });
            const stored = (id: string, startsAt = 20 * 60, endsAt = 23 * 60): ScheduleSlot => ({
                ...slot(id, startsAt, endsAt),
                dates: { rule: { kind: 'fixed', month: 10, day: 31 } },
            });

            it('stores its rule and hands it back with when it next falls', async () => {
                vi.setSystemTime(new Date('2026-11-03T12:00:00Z'));
                const service = build({ slots: [slot('h', 20 * 60, 23 * 60)] });

                const { slots } = await service.update('h', ruled());

                expect(slots[0]).toMatchObject({ recurrence: FIXED, nextDate: '2027-10-31' });
                expect(slots[0]?.startsOn).toBeUndefined();
            });

            it("counts today as its next date, read on the station's calendar", async () => {
                // 00:30 on the 1st in London, where Halloween is over, and 20:30 on the 31st in New York, where it is on.
                vi.setSystemTime(new Date('2026-11-01T00:30:00Z'));

                const { slots } = await build({ slots: [stored('h')] }).list();
                expect(slots[0]?.nextDate).toBe('2027-10-31');

                const elsewhere = await build({ slots: [stored('h')], settings: { 'station.timezone': 'America/New_York' } }).list();
                expect(elsewhere.slots[0]?.nextDate).toBe('2026-10-31');
            });

            it('has no next date once a list has run out', async () => {
                vi.setSystemTime(new Date('2026-11-03T12:00:00Z'));
                const service = build({ slots: [slot('h', 20 * 60, 23 * 60)] });

                const { slots } = await service.update('h', ruled({ recurrence: { ruleKind: 'dates', dates: ['2025-10-31'] } }));

                expect(slots[0]?.nextDate).toBeUndefined();
            });

            it('refuses a rule that cannot fall', async () => {
                const service = build({ slots: [slot('h', 1, 2)] });

                await expect(service.update('h', ruled({ recurrence: { ruleKind: 'fixed', month: 6, day: 31 } }))).rejects.toMatchObject({
                    statusCode: 400,
                });
            });

            it('refuses dates and a rule together', async () => {
                const service = build({ slots: [slot('h', 1, 2)] });

                await expect(service.update('h', ruled({ startsOn: '2026-10-31', endsOn: '2026-10-31' }))).rejects.toMatchObject({ statusCode: 400 });
                await expect(service.update('h', ruled({ yearly: true }))).rejects.toMatchObject({ statusCode: 400 });
            });

            it('refuses weekdays beside a rule, which could only keep it off the air', async () => {
                const service = build({ slots: [slot('h', 1, 2)] });

                await expect(service.update('h', ruled({ days: [4] }))).rejects.toMatchObject({ statusCode: 400 });
            });

            it('may cut into a weekly block', async () => {
                const service = build({ slots: [slot('weekly', 18 * 60, 23 * 60), slot('h', 1, 2)] });

                await expect(service.update('h', ruled())).resolves.toBeDefined();
            });

            it('may not overlap another special on a rule, and says when', async () => {
                vi.setSystemTime(new Date('2026-11-03T12:00:00Z'));
                const saturday: ScheduleSlot = {
                    ...slot('saturday', 21 * 60, 22 * 60),
                    label: 'Saturday',
                    dates: { rule: { kind: 'weekday', month: 10, ordinal: -1, weekday: 6 } },
                };
                const service = build({ slots: [saturday, slot('h', 1, 2)] });

                await expect(service.update('h', ruled())).rejects.toMatchObject({
                    statusCode: 409,
                    details: { message: expect.stringContaining('2037-10-31') },
                });
            });

            it('may not overlap a dated special either', async () => {
                vi.setSystemTime(new Date('2026-11-03T12:00:00Z'));
                const party: ScheduleSlot = { ...slot('party', 21 * 60, 22 * 60), dates: { from: '2027-10-25', to: '2027-11-01', yearly: false } };
                const service = build({ slots: [party, slot('h', 1, 2)] });

                await expect(service.update('h', ruled())).rejects.toMatchObject({ statusCode: 409 });
            });

            it('is not compared with itself', async () => {
                const service = build({ slots: [stored('h')] });

                await expect(service.update('h', ruled())).resolves.toBeDefined();
            });

            it('keeps its rule when a client that has never heard of rules writes it back', async () => {
                vi.setSystemTime(new Date('2026-11-03T12:00:00Z'));
                const service = build({ slots: [stored('h')] });

                const { slots } = await service.update(
                    'h',
                    halloween({ startsOn: undefined, endsOn: undefined, yearly: undefined, label: 'Renamed' }),
                );

                expect(slots[0]).toMatchObject({ label: 'Renamed', recurrence: FIXED, nextDate: '2027-10-31' });
            });

            it('gives way to dates when a body names some', async () => {
                const service = build({ slots: [stored('h')] });

                const { slots } = await service.update('h', halloween());

                expect(slots[0]).toMatchObject({ startsOn: '2026-10-31' });
                expect(slots[0]?.recurrence).toBeUndefined();
            });

            it('can be a booked live show', async () => {
                const service = build({ slots: [slot('h', 1, 2)] });

                const { slots } = await service.update('h', ruled({ live: true }));

                expect(slots[0]).toMatchObject({ live: true, recurrence: FIXED });
            });
        });

        it('needs both ends of its range', async () => {
            const service = build({ slots: [slot('h', 1, 2)] });

            await expect(service.update('h', halloween({ endsOn: undefined }))).rejects.toMatchObject({ statusCode: 400 });
        });

        it('refuses a date that does not exist', async () => {
            const service = build({ slots: [slot('h', 1, 2)] });

            await expect(service.update('h', halloween({ startsOn: '2026-02-30', endsOn: '2026-03-01' }))).rejects.toMatchObject({ statusCode: 400 });
        });

        it('refuses a range that ends before it starts', async () => {
            const service = build({ slots: [slot('h', 1, 2)] });

            await expect(service.update('h', halloween({ startsOn: '2026-11-01', endsOn: '2026-10-31' }))).rejects.toMatchObject({ statusCode: 400 });
        });

        it('refuses a yearly range of a year or more, which would be every day', async () => {
            const service = build({ slots: [slot('h', 1, 2)] });

            await expect(service.update('h', halloween({ startsOn: '2026-10-31', endsOn: '2027-10-31' }))).rejects.toMatchObject({ statusCode: 400 });
            await expect(service.update('h', halloween({ startsOn: '2026-12-30', endsOn: '2027-01-02' }))).resolves.toBeDefined();
        });
    });

    describe('a live show', () => {
        const booked = (over: Partial<ScheduleSlotInput> = {}) =>
            body({
                label: 'Pirate Hour',
                startsAtMinutes: 20 * 60,
                endsAtMinutes: 22 * 60,
                startsOn: '2026-11-06',
                endsOn: '2026-11-06',
                live: true,
                ...over,
            });

        it('stores that it is live and hands it back, and says so of every other slot too', async () => {
            const service = build({ slots: [slot('p', 1, 2), slot('other', 3 * 60, 4 * 60)] });

            const { slots } = await service.update('p', booked());

            expect(slots.find(found => found.id === 'p')).toMatchObject({ live: true, startsOn: '2026-11-06' });
            expect(slots.find(found => found.id === 'other')?.live).toBe(false);
        });

        it('has to be a special, since a booking is for a date', async () => {
            const service = build({ slots: [slot('p', 1, 2)] });

            await expect(service.update('p', booked({ startsOn: undefined, endsOn: undefined }))).rejects.toMatchObject({ statusCode: 400 });
        });

        it('names no playlist or chart, since nothing of its own airs', async () => {
            const service = build({ slots: [slot('p', 1, 2)] });

            await expect(service.update('p', booked({ sourceChartId: 'lastfm:top' }))).rejects.toMatchObject({ statusCode: 400 });
            await expect(service.update('p', booked({ sourcePluginId: 'navidrome', sourcePlaylistId: 'x' }))).rejects.toMatchObject({
                statusCode: 400,
            });
        });
    });

    it('says nothing about being on air for a slot that is not the one airing', async () => {
        const service = build({ slots: [slot('evening', 18 * 60, 22 * 60)], airing: 'daytime' });

        await service.update('evening', body({ label: 'Evening Drive' }));

        expect(logger.info).not.toHaveBeenCalledWith(
            'schedule: the edited slot is on air; the change applies at its next occurrence',
            expect.anything(),
        );
    });
});

describe('the sustaining source', () => {
    // The period is the half that can be wrong in silence. A settings layer holds STRINGS, so a
    // service that read the value straight through would hand `'1975'` to a SQL predicate and to a
    // prompt, where it compares as a year only by accident -- and a value nobody can parse would
    // narrow the draw to nothing while the console showed the operator's own words back at them.
    const KEYS = { from: 'schedule.sustainingEraFrom', to: 'schedule.sustainingEraTo' };

    it('takes no calls unless it was told to', () => {
        expect(build({ settings: { 'schedule.sustainingBrief': 'jazz' } }).sustaining()?.callins).toBe(false);
        expect(build({ settings: { 'schedule.sustainingBrief': 'jazz', 'schedule.sustainingCallins': 'true' } }).sustaining()?.callins).toBe(true);
        // Read as the text a settings layer holds, so the string 'false' is a no.
        expect(build({ settings: { 'schedule.sustainingBrief': 'jazz', 'schedule.sustainingCallins': 'false' } }).sustaining()?.callins).toBe(false);
    });

    it('is not a source on the strength of its calls switch alone', () => {
        // How a programme behaves is not what it plays.
        expect(build({ settings: { 'schedule.sustainingCallins': 'true' } }).sustaining()).toBeUndefined();
    });

    it('reads a period as numbers, from the strings a settings layer actually holds', () => {
        const service = build({ settings: { [KEYS.from]: '1970', [KEYS.to]: '1979' } });

        expect(service.sustaining()?.era).toEqual({ from: 1970, to: 1979 });
    });

    it('takes either end alone', () => {
        expect(build({ settings: { [KEYS.from]: '1990' } }).sustaining()?.era).toEqual({ from: 1990 });
        expect(build({ settings: { [KEYS.to]: '1989' } }).sustaining()?.era).toEqual({ to: 1989 });
    });

    it('is a coherent sustaining service on its own, with no playlist and no words', () => {
        // The same argument a brief alone is one: the station programmes itself and is told what to
        // aim for. Nothing at all is not.
        expect(build({ settings: { [KEYS.from]: '1970' } }).sustaining()).toBeDefined();
        expect(build().sustaining()).toBeUndefined();
    });

    it('reads a year nobody can parse as no period, rather than as NaN', () => {
        for (const value of ['nineteen eighty', '', '   ', '0', '75', '20260101']) {
            expect(build({ settings: { [KEYS.from]: value } }).sustaining()?.era, `"${value}" should not be a year`).toBeUndefined();
        }
    });

    it('reads a chart and the way round it is played', () => {
        const service = build({ settings: { 'schedule.sustainingChartId': 'deadair.lastfm:top-100', 'schedule.sustainingChartOrder': 'ranked' } });

        expect(service.sustaining()).toMatchObject({ chartId: 'deadair.lastfm:top-100', chartOrder: 'ranked' });
    });

    it('reads an order nothing recognises as no order rather than passing it on', () => {
        // The same guard a year gets, for the same reason: a setting is text, and `putOnAir` owns
        // what an absent order means. Passing `'backwards'` through would reach a contract that
        // refuses it, turning a typo into a changeover that fails every minute.
        for (const value of ['backwards', 'COUNTDOWN', '', '  ']) {
            const service = build({ settings: { 'schedule.sustainingChartId': 'deadair.lastfm:top-100', 'schedule.sustainingChartOrder': value } });

            expect(service.sustaining()?.chartOrder, `"${value}" should not be an order`).toBeUndefined();
            // The chart still stands: an unreadable order is not a reason to lose the source.
            expect(service.sustaining()?.chartId).toBe('deadair.lastfm:top-100');
        }
    });
});

describe('a slot that is switched off', () => {
    const input = (over: Partial<ScheduleSlotInput> = {}): ScheduleSlotInput => ({
        label: 'x',
        startsAtMinutes: 600,
        endsAtMinutes: 720,
        days: [],
        mode: 'rotation',
        onEnd: 'extend',
        ...over,
    });
    const off = (id: string, starts: number, ends: number): ScheduleSlot => ({ ...slot(id, starts, ends), off: true });

    beforeEach(() => {
        vi.useFakeTimers();
        // A Wednesday, 13:00 in London.
        vi.setSystemTime(new Date('2026-08-19T12:00:00Z'));
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('is not in force at a time it covers', async () => {
        expect(await build({ slots: [off('a', 720, 840)] }).inForce()).toBeUndefined();
    });

    it('yields to one that is on at the same time', async () => {
        expect((await build({ slots: [off('a', 720, 840), slot('b', 720, 840)] }).inForce())?.id).toBe('b');
    });

    it('stays off the timetable and out of what is coming up', async () => {
        const service = build({ slots: [off('a', 720, 840)] });
        expect((await service.timetable({})).occurrences).toEqual([]);
        expect((await service.current()).upcoming).toEqual([]);
    });

    it('is listed apart from what the station runs, saying it is off', async () => {
        const answer = await build({ slots: [off('a', 720, 840), slot('b', 900, 960)] }).list();
        expect(answer.slots.map(entry => entry.id)).toEqual(['b']);
        expect(answer.switchedOff?.map(entry => [entry.id, entry.enabled])).toEqual([['a', false]]);
    });

    it('leaves the list as it always was when none is off', async () => {
        const answer = await build({ slots: [slot('b', 900, 960)] }).list();
        expect(answer).not.toHaveProperty('switchedOff');
        expect(answer.slots[0]).not.toHaveProperty('enabled');
    });

    it('does not clash with what is on, either way round', async () => {
        const held = [slot('on', 600, 720), off('off', 600, 720)];
        const service = build({ slots: held });
        await expect(service.update('off', input({ enabled: false, label: 'renamed' }))).resolves.toBeDefined();
        await expect(service.update('on', input({ label: 'renamed' }))).resolves.toBeDefined();
    });

    it('meets the refusal when it is turned on over something that is on', async () => {
        const service = build({ slots: [slot('on', 600, 720), off('off', 600, 720)] });
        await expect(service.update('off', input({ enabled: true }))).rejects.toThrow();
    });

    it('stays off through an edit that says nothing about the switch', async () => {
        const list = [off('a', 600, 720)];
        const service = build({ slots: list });
        await service.update('a', input({ label: 'renamed' }));
        expect(list[0]).toMatchObject({ label: 'renamed', off: true });
    });

    it('stays on through an edit that says nothing about the switch', async () => {
        const list = [slot('a', 600, 720)];
        const service = build({ slots: list });
        await service.update('a', input({ label: 'renamed' }));
        expect(list[0]?.off).toBeUndefined();
    });
});

describe("a slot's music beds", () => {
    const input = (over: Partial<ScheduleSlotInput> = {}): ScheduleSlotInput => ({
        label: 'x',
        startsAtMinutes: 600,
        endsAtMinutes: 720,
        days: [],
        mode: 'rotation',
        onEnd: 'extend',
        ...over,
    });

    it('carries a show that asked for dry breaks onto the wire and back', () => {
        expect(draftOf(input({ beds: false }))).toMatchObject({ beds: false });
        expect(draftOf(input())).not.toHaveProperty('beds');
    });

    it('stays dry through an edit from a client that never heard of beds', async () => {
        const list = [{ ...slot('a', 600, 720), beds: false }];
        const service = build({ slots: list });
        await service.update('a', input({ label: 'renamed' }));
        expect(list[0]).toMatchObject({ label: 'renamed', beds: false });
    });

    it('takes a bed back when the edit says so', async () => {
        const list = [{ ...slot('a', 600, 720), beds: false }];
        const service = build({ slots: list });
        await service.update('a', input({ beds: true }));
        expect(list[0]).toMatchObject({ beds: true });
    });
});

describe("a slot's description", () => {
    const input = (over: Partial<ScheduleSlotInput> = {}): ScheduleSlotInput => ({
        label: 'x',
        startsAtMinutes: 600,
        endsAtMinutes: 720,
        days: [],
        mode: 'rotation',
        onEnd: 'extend',
        ...over,
    });

    it('is trimmed on the way in, and a blank one is none', () => {
        expect(draftOf(input({ description: '  Soul for the small hours.  ' }))).toMatchObject({ description: 'Soul for the small hours.' });
        expect(draftOf(input({ description: '   ' }))).not.toHaveProperty('description');
        expect(draftOf(input())).not.toHaveProperty('description');
    });

    it('goes out on the list beside the brief, and is never the brief', async () => {
        const service = build({ slots: [{ ...slot('a', 600, 720), brief: 'nothing after 1985', description: 'Soul for the small hours.' }] });
        const [listed] = (await service.list()).slots;
        expect(listed).toMatchObject({ brief: 'nothing after 1985', description: 'Soul for the small hours.' });

        const bare = build({ slots: [{ ...slot('a', 600, 720), brief: 'nothing after 1985' }] });
        expect((await bare.list()).slots[0]).not.toHaveProperty('description');
    });

    it('survives an edit from a client that never heard of it', async () => {
        const list = [{ ...slot('a', 600, 720), description: 'Soul for the small hours.' }];
        const service = build({ slots: list });
        await service.update('a', input({ label: 'renamed' }));
        expect(list[0]).toMatchObject({ label: 'renamed', description: 'Soul for the small hours.' });
    });

    it('is replaced by an edit that sends one, and cleared by an empty one', async () => {
        const list = [{ ...slot('a', 600, 720), description: 'Soul for the small hours.' }];
        const service = build({ slots: list });
        await service.update('a', input({ description: 'Funk, mostly.' }));
        expect(list[0]).toMatchObject({ description: 'Funk, mostly.' });

        await service.update('a', input({ description: '' }));
        expect(list[0]).not.toHaveProperty('description');
    });
});

describe("a slot's mix flow", () => {
    const input = (over: Partial<ScheduleSlotInput> = {}): ScheduleSlotInput => ({
        label: 'x',
        startsAtMinutes: 600,
        endsAtMinutes: 720,
        days: [],
        mode: 'rotation',
        onEnd: 'extend',
        ...over,
    });
    const flow: MixFlow = {
        version: 1,
        nodes: [
            { id: 'picks', kind: 'picks' },
            { id: 'block', kind: 'block', bands: ['Burzum'] },
            { id: 'air', kind: 'onAir' },
        ],
        links: [
            { from: 'picks', out: 0, to: 'block', in: 0 },
            { from: 'block', out: 0, to: 'air', in: 0 },
        ],
    };

    it('carries a flow through, and stores an empty one as none', () => {
        expect(draftOf(input({ mixFlow: flow }))).toMatchObject({ mixFlow: flow });
        expect(draftOf(input({ mixFlow: { version: 1, nodes: [], links: [] } }))).not.toHaveProperty('mixFlow');
    });

    it('keeps its flow through an edit from a client that never heard of one', async () => {
        const list = [{ ...slot('a', 600, 720), mixFlow: flow }];
        const service = build({ slots: list });
        await service.update('a', input({ label: 'renamed' }));
        expect(list[0]).toMatchObject({ label: 'renamed', mixFlow: flow });
    });

    it('clears it when the edit sends a flow with no nodes', async () => {
        const list = [{ ...slot('a', 600, 720), mixFlow: flow }];
        const service = build({ slots: list });
        await service.update('a', input({ mixFlow: { version: 1, nodes: [], links: [] } }));
        expect(list[0]?.mixFlow).toBeUndefined();
    });

    it('carries energy stages through in order, and stores an empty list as none', () => {
        expect(draftOf(input({ energyStages: ['low', 'low', 'high'] }))).toMatchObject({ energyStages: ['low', 'low', 'high'] });
        expect(draftOf(input({ energyStages: [] }))).not.toHaveProperty('energyStages');
    });

    it('keeps its energy stages through an edit from a client that never heard of them', async () => {
        const list = [{ ...slot('a', 600, 720), energyStages: ['low', 'high'] as ('low' | 'medium' | 'high')[] }];
        const service = build({ slots: list });
        await service.update('a', input({ label: 'renamed' }));
        expect(list[0]).toMatchObject({ label: 'renamed', energyStages: ['low', 'high'] });
    });

    it('clears them when the edit sends an empty list', async () => {
        const list = [{ ...slot('a', 600, 720), energyStages: ['low', 'high'] as ('low' | 'medium' | 'high')[] }];
        const service = build({ slots: list });
        await service.update('a', input({ energyStages: [] }));
        expect(list[0]?.energyStages).toBeUndefined();
    });

    it('refuses a flow that cannot run, naming the node', async () => {
        const service = build({ slots: [] });
        const loose = { ...flow, links: [flow.links[0]!] };
        await expect(service.create(input({ mixFlow: loose }))).rejects.toMatchObject({
            details: { message: expect.stringContaining('Block "block" leads nowhere') },
        });
    });
});

describe("a slot's artist lists", () => {
    const THRASH = '0a0b0c0d-0000-4000-8000-0000000000a1';
    const MODERN = '0a0b0c0d-0000-4000-8000-0000000000a2';
    const input = (over: Partial<ScheduleSlotInput> = {}): ScheduleSlotInput => ({
        label: 'Loud',
        startsAtMinutes: 600,
        endsAtMinutes: 720,
        days: [],
        mode: 'rotation',
        onEnd: 'extend',
        ...over,
    });
    const held = () => build({ slots: [{ ...slot('loud', 600, 720), artistListIds: [THRASH, MODERN] }], artistLists: [THRASH, MODERN] });

    it('stores each once, in the order they were picked, and hands them back', async () => {
        const service = build({ slots: [slot('loud', 600, 720)], artistLists: [THRASH, MODERN] });
        const { slots } = await service.update('loud', input({ artistListIds: [MODERN, THRASH, MODERN] }));
        expect(slots[0]!.artistListIds).toEqual([MODERN, THRASH]);
    });

    it('keeps them through a save that leaves them out, as an older client does, and clears them on an empty set', async () => {
        expect((await held().update('loud', input())).slots[0]!.artistListIds).toEqual([THRASH, MODERN]);
        expect((await held().update('loud', input({ artistListIds: [] }))).slots[0]).not.toHaveProperty('artistListIds');
    });

    it('refuses a list the station does not hold, rather than letting the key answer a 500', async () => {
        const service = build({ slots: [slot('loud', 600, 720)], artistLists: [THRASH] });
        await expect(service.update('loud', input({ artistListIds: [THRASH, MODERN] }))).rejects.toMatchObject({ statusCode: 400 });
    });
});
