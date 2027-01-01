// One answer to "whose show is this", for every binding that programmes by it: the brief's acts and the
// ones on the show's artist lists, as one pool. What the brief rules out, and what the operator dislikes,
// stays out of it, and an act nothing has proved playable cannot take every turn.

import { DateTime } from 'luxon';
import { describe, expect, it, vi } from 'vitest';
import type { Logger } from '@maroonedsoftware/logger';

import type { ArtistsRepository, KnownArtist } from '../../../src/modules/catalog/artists.repository.js';
import type { BriefArtist, BriefArtists } from '../../../src/modules/director/brief.artists.js';
import type { PlayHistoryRepository } from '../../../src/modules/director/play.history.repository.js';
import { inTurn, ShowActs, type ShowAct } from '../../../src/modules/director/show.acts.js';
import type { ArtistListRepository } from '../../../src/modules/schedule/artist.list.repository.js';
import { StationIdentity } from '../../../src/modules/shared/station.identity.js';

const now = DateTime.utc();
const held = (name: string, more: Partial<KnownArtist> = {}): KnownArtist => ({
    name,
    artistKey: name.toLowerCase(),
    held: true,
    barred: false,
    ...more,
});

interface Options {
    brief?: BriefArtist[];
    lists?: Record<string, string[]>;
    known?: Record<string, KnownArtist>;
    lastAired?: Record<string, DateTime>;
    fails?: boolean;
}

function build(options: Options = {}) {
    const findMany = vi.fn(async (ids: readonly string[]) => {
        if (options.fails) throw new Error('the database went away');
        return ids.flatMap(id => (options.lists?.[id] === undefined ? [] : [{ id, name: id, artists: options.lists[id] }]));
    });
    const logger = { warn: vi.fn(), info: vi.fn(), debug: vi.fn(), error: vi.fn() };
    const acts = new ShowActs(
        { named: vi.fn(async () => options.brief ?? []) } as unknown as BriefArtists,
        { findMany } as unknown as ArtistListRepository,
        { byNames: vi.fn(async () => new Map(Object.entries(options.known ?? {}))) } as unknown as ArtistsRepository,
        { lastAiredByArtist: vi.fn(async () => new Map(Object.entries(options.lastAired ?? {}))) } as unknown as PlayHistoryRepository,
        new StationIdentity(),
        logger as unknown as Logger,
    );
    return { acts, findMany, logger };
}

const names = (acts: readonly ShowAct[]) => acts.map(act => act.name);

describe('ShowActs', () => {
    it("answers the brief's acts as its reader orders them, and reads no lists, when the show uses none", async () => {
        const { acts, findMany } = build({
            brief: [
                { name: 'Kreator', artistKey: 'kreator' },
                { name: 'Sodom', artistKey: 'sodom' },
            ],
        });

        expect(await acts.of({ brief: 'Thrash: Sodom, Kreator', artistListIds: [] })).toEqual([
            { name: 'Kreator', artistKey: 'kreator', inLibrary: true },
            { name: 'Sodom', artistKey: 'sodom', inLibrary: true },
        ]);
        expect(findMany).not.toHaveBeenCalled();
    });

    it('makes one pool of the brief and every list, each act once, longest off air first', async () => {
        const { acts } = build({
            brief: [{ name: 'Metallica', artistKey: 'metallica', lastAiredAt: now.minus({ days: 1 }) }],
            lists: { thrash: ['metallica', 'Kreator', 'Exodus'], loud: ['EXODUS', 'Anthrax'] },
            known: { metallica: held('Metallica'), kreator: held('Kreator'), exodus: held('Exodus'), anthrax: held('Anthrax') },
            lastAired: { kreator: now.minus({ days: 3 }), exodus: now.minus({ days: 9 }), anthrax: now.minus({ hours: 1 }) },
        });

        expect(names(await acts.of({ brief: 'Metallica and friends', artistListIds: ['thrash', 'loud'] }))).toEqual([
            'Exodus',
            'Kreator',
            'Metallica',
            'Anthrax',
        ]);
    });

    it("spells a listed act as the library does, whatever the list's capitals", async () => {
        const { acts } = build({ lists: { prog: ['Tool'] }, known: { tool: held('TOOL') } });

        expect(await acts.of({ artistListIds: ['prog'] })).toEqual([{ name: 'TOOL', artistKey: 'tool', inLibrary: true }]);
    });

    it('keeps an act the library holds nothing by, a guest credit alone included', async () => {
        const { acts } = build({ lists: { prog: ['Opeth', 'Guest'] }, known: { guest: held('Guest', { held: false }) } });

        const pool = await acts.of({ artistListIds: ['prog'] });
        expect(pool.map(act => [act.artistKey, act.inLibrary]).sort()).toEqual([
            ['guest', false],
            ['opeth', false],
        ]);
    });

    it('leaves out what the brief rules out, a disliked act, and a name nothing could be matched to', async () => {
        const { acts } = build({
            lists: { black: ['Burzum', 'Tool', 'Creed', '!!!', 'Bathory'] },
            known: { tool: held('TOOL'), creed: held('Creed', { barred: true }), bathory: held('Bathory') },
        });

        // "TOOL" is how the library spells it and not how the list does; either spelling rules it out.
        expect(names(await acts.of({ brief: 'Black metal. No Burzum, no TOOL.', artistListIds: ['black'] }))).toEqual(['Bathory']);
    });

    it('rules an act out whatever the capitals, one the library has never heard of included', async () => {
        const { acts } = build({ lists: { black: ['BURZUM', 'marduk', 'Bathory'] } });
        expect(names(await acts.of({ brief: 'Black metal. No Burzum, no Marduk.', artistListIds: ['black'] }))).toEqual(['Bathory']);
    });

    it("does not read a brief's act with a negating word in its name as ruling out the next one", async () => {
        const { acts } = build({ brief: [{ name: 'No Doubt', artistKey: 'no doubt' }], lists: { nineties: ['Garbage'] } });
        expect(names(await acts.of({ brief: 'No Doubt, Garbage and friends.', artistListIds: ['nineties'] }))).toContain('Garbage');
    });

    it("plays on with the brief's acts when the lists cannot be read, and with none when a list is gone", async () => {
        const broken = build({ fails: true, brief: [{ name: 'Kreator', artistKey: 'kreator' }] });
        expect(names(await broken.acts.of({ brief: 'Kreator', artistListIds: ['thrash'] }))).toEqual(['Kreator']);
        expect(broken.logger.warn).toHaveBeenCalledWith(expect.stringMatching(/programming without them/));

        expect(await build().acts.of({ artistListIds: ['removed'] })).toEqual([]);
    });
});

describe('inTurn', () => {
    const act = (name: string, more: Partial<ShowAct> = {}): ShowAct => ({ name, artistKey: name.toLowerCase(), inLibrary: true, ...more });
    const unheld = (name: string) => act(name, { inLibrary: false });

    it('gives an act nothing has proved playable every other turn and no more', () => {
        const pool = [unheld('W'), unheld('X'), unheld('Y'), unheld('Z'), act('A', { lastAiredAt: now.minus({ days: 1 }) }), act('B')];

        const order = names(inTurn(pool, '', () => 0.99));
        expect(order[0]).toBe('B');
        expect(order[2]).toBe('A');
        expect(order.slice(0, 4).filter(name => 'WXYZ'.includes(name))).toHaveLength(2);
        expect([...order].sort()).toEqual(['A', 'B', 'W', 'X', 'Y', 'Z']);
    });

    it('draws those afresh, so one dead name does not hold the first turn for good', () => {
        const pool = [unheld('X'), unheld('Y')];
        expect(names(inTurn(pool, '', () => 0))).toEqual(['Y', 'X']);
        expect(names(inTurn(pool, '', () => 0.99))).toEqual(['X', 'Y']);
    });

    it('orders an act the library lacks by its history once it has aired', () => {
        const pool = [act('A', { lastAiredAt: now.minus({ days: 1 }) }), { ...unheld('X'), lastAiredAt: now.minus({ days: 5 }) }];
        expect(names(inTurn(pool, ''))).toEqual(['X', 'A']);
    });
});
