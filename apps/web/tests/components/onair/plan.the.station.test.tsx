// Changing what the station plays. The whole of what is worth testing here is the SCOPE: one
// control now sends two different commands, and picking the wrong one either cuts a listener off
// who should not have been, or quietly fails to start the show somebody asked for.
//
// The call-ins rule comes with it from the briefing box this replaces: a box nobody ticked says
// nothing, which is no calls, since there is no station-wide setting behind it.

import { describe, expect, it, vi } from 'vitest';
import type { StationOrder } from '@deadair/sdk';

import { PlanTheStation } from '../../../src/components/onair/plan.the.station';
import { render, screen, setupUser } from '../../utils/render';

const putTheStationOnAir = vi.fn(async () => ({ active: true }));
const replanTheRunningOrder = vi.fn(async () => undefined);
const previewAnArtistRoute = vi.fn(async () => ({
    found: true,
    stops: [
        { artist: 'Gorillaz' },
        { artist: 'Blur', link: 'credit', sharedTitle: 'A Shared One', sharedLead: 'Gorillaz' },
        { artist: 'Daft Punk', link: 'similar', source: 'deadair.lastfm', sourceName: 'Last.fm' },
    ],
    factual: 1,
    similar: 1,
}));

vi.mock('../../../src/api/client', () => ({
    sdk: {
        director: {
            putTheStationOnAir: (...args: unknown[]) => putTheStationOnAir(...(args as [])),
            replanTheRunningOrder: (...args: unknown[]) => replanTheRunningOrder(...(args as [])),
            previewAnArtistRoute: (...args: unknown[]) => previewAnArtistRoute(...(args as [])),
            getStationAir: () => Promise.resolve({ active: true }),
            getTheRunningOrder: () => Promise.resolve({ items: [] }),
        },
        personas: { listPersonas: () => Promise.resolve({ personas: [] }) },
        playlists: { listImportablePlaylists: () => Promise.resolve({ playlists: [], errors: [] }) },
    },
}));

/** A broadcast that is on, so the scope choice exists and defaults to keeping it. */
const running = (over: Partial<StationOrder> = {}): StationOrder =>
    ({
        name: 'Tonight',
        brief: 'heavy metal hits',
        mode: 'rotation',
        onEnd: 'extend',
        source: 'director',
        items: [{ id: 'i1', kind: 'track', state: 'airing', title: 'A Track', artists: ['An Artist'] }],
        ...over,
    }) as StationOrder;

const open = async (order?: StationOrder) => {
    putTheStationOnAir.mockClear();
    replanTheRunningOrder.mockClear();
    render(<PlanTheStation {...(order === undefined ? {} : { order })} />);
    const user = setupUser();
    await user.click(screen.getByRole('button', { name: 'Plan' }));
    return user;
};

describe('PlanTheStation', () => {
    it('keeps the show by default, so the safe command is the one a stray press sends', async () => {
        // The two sides are not the same size of decision: one replaces what is coming, the other is
        // heard by everybody listening within a record.
        const user = await open(running());

        await user.click(await screen.findByRole('button', { name: 'Replan' }));

        expect(replanTheRunningOrder).toHaveBeenCalledTimes(1);
        expect(putTheStationOnAir).not.toHaveBeenCalled();
    });

    it('seeds the brief off the running order, so clearing it is a gesture somebody can make', async () => {
        // Seeded on OPEN rather than at mount: this component is mounted with the desk and the
        // order arrives on a poll after it, so an `initialValues` seed shows an empty box on a
        // broadcast that has a brief.
        await open(running());

        expect(await screen.findByDisplayValue('heavy metal hits')).toBeInTheDocument();
    });

    it('sends nothing when the brief was not touched, because absent keeps it and empty clears it', async () => {
        const user = await open(running());

        await user.click(await screen.findByRole('button', { name: 'Replan' }));

        expect(replanTheRunningOrder).toHaveBeenCalledWith({});
    });

    it('starts a new broadcast on the other side of the choice', async () => {
        const user = await open(running());

        await user.click(await screen.findByRole('radio', { name: 'Start a new show' }));
        await user.clear(screen.getByRole('textbox', { name: /Asked to play/ }));
        await user.type(screen.getByRole('textbox', { name: /Asked to play/ }), 'warm and unhurried');
        await user.click(screen.getByRole('button', { name: 'Go on air' }));

        expect(putTheStationOnAir).toHaveBeenCalledWith(expect.objectContaining({ brief: 'warm and unhurried' }));
        // The station names it after the brief; sending it as the name too failed every brief past 200 characters.
        expect(putTheStationOnAir).toHaveBeenCalledWith(expect.not.objectContaining({ name: expect.anything() }));
        expect(replanTheRunningOrder).not.toHaveBeenCalled();
    });

    it('offers no choice when nothing is on, because there is no show to keep', async () => {
        // And it must still be reachable: this is how the station goes on air from the desk, so an
        // operator who has pressed Stop is not left with the playlists page as their only way back.
        const user = await open({ name: '', mode: 'rotation', onEnd: 'extend', source: 'director', items: [] } as StationOrder);

        expect(screen.queryByRole('radio', { name: 'Keep this show' })).not.toBeInTheDocument();

        await user.type(await screen.findByRole('textbox', { name: /Asked to play/ }), 'heavy metal hits');
        await user.click(screen.getByRole('button', { name: 'Go on air' }));

        expect(putTheStationOnAir).toHaveBeenCalledTimes(1);
    });

    it('previews a route between two artists and puts it on air with no brief needed', async () => {
        const user = await open({ name: '', mode: 'rotation', onEnd: 'extend', source: 'director', items: [] } as StationOrder);

        await user.type(await screen.findByRole('textbox', { name: 'From' }), 'Gorillaz');
        await user.type(screen.getByRole('textbox', { name: 'To' }), 'Daft Punk');
        await user.click(screen.getByRole('button', { name: 'Preview the route' }));

        expect(previewAnArtistRoute).toHaveBeenCalledWith({ from: 'Gorillaz', to: 'Daft Punk' });
        expect(await screen.findByText('3 stops: 1 on a shared record, 1 on a similarity source.')).toBeInTheDocument();
        expect(screen.getByText('together on "A Shared One" by Gorillaz')).toBeInTheDocument();
        expect(screen.getByText('named alike by Last.fm')).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Go on air' }));

        expect(putTheStationOnAir).toHaveBeenCalledWith(expect.objectContaining({ routeFrom: 'Gorillaz', routeTo: 'Daft Punk' }));
        expect(putTheStationOnAir).toHaveBeenCalledWith(expect.not.objectContaining({ brief: expect.anything() }));
    });

    it('says nothing about calls when nobody ticked the box', async () => {
        const user = await open(running());

        await user.click(await screen.findByRole('radio', { name: 'Start a new show' }));
        await user.click(screen.getByRole('button', { name: 'Go on air' }));

        expect(putTheStationOnAir).toHaveBeenCalledWith(expect.not.objectContaining({ callins: expect.anything() }));
    });

    it('offers a host under a setlist, and asks for one when it is ticked', async () => {
        const user = await open(running());

        await user.click(await screen.findByRole('radio', { name: 'Start a new show' }));
        expect(screen.queryByRole('checkbox', { name: /Host talks between records/ })).toBeNull();

        await user.click(screen.getByRole('combobox', { name: 'Mode' }));
        await user.click(await screen.findByRole('option', { name: 'Setlist' }));
        await user.click(screen.getByRole('checkbox', { name: /Host talks between records/ }));
        await user.click(screen.getByRole('button', { name: 'Go on air' }));

        expect(putTheStationOnAir).toHaveBeenCalledWith(expect.objectContaining({ mode: 'setlist', breaks: true }));
    });

    it('puts a request show on air when somebody asked for one, and says nothing when nobody did', async () => {
        const user = await open(running());

        await user.click(await screen.findByRole('radio', { name: 'Start a new show' }));
        await user.click(screen.getByRole('button', { name: 'Go on air' }));
        expect(putTheStationOnAir).toHaveBeenLastCalledWith(expect.not.objectContaining({ requestShow: expect.anything() }));

        await user.click(screen.getByRole('button', { name: /Plan/ }));
        await user.click(await screen.findByRole('radio', { name: 'Start a new show' }));
        await user.click(screen.getByLabelText(/Request show/));
        await user.click(screen.getByRole('button', { name: 'Go on air' }));
        expect(putTheStationOnAir).toHaveBeenLastCalledWith(expect.objectContaining({ requestShow: true, requestFollowOn: 4 }));
    });

    it('fills in a party night as a request show with its own request rules, which stay editable', async () => {
        const user = await open(running());

        await user.click(await screen.findByRole('radio', { name: 'Start a new show' }));
        await user.click(screen.getByRole('button', { name: 'Party night' }));

        expect(screen.getByLabelText(/Request show/)).toBeChecked();
        const line = screen.getByRole('textbox', { name: /Requests waiting at once/ });
        await user.clear(line);
        await user.type(line, '6');
        await user.click(screen.getByRole('button', { name: 'Go on air' }));

        expect(putTheStationOnAir).toHaveBeenCalledWith(
            expect.objectContaining({ mode: 'rotation', requestShow: true, requestFollowOn: 3, requestCooldownMinutes: 10, requestMaxOpen: 6 }),
        );
    });

    it("lifts the repeat rules somebody typed for a new show, and keeps the station's otherwise", async () => {
        const user = await open(running());

        await user.click(await screen.findByRole('radio', { name: 'Start a new show' }));
        await user.click(screen.getByRole('button', { name: 'Go on air' }));
        expect(putTheStationOnAir).toHaveBeenLastCalledWith(expect.not.objectContaining({ artistCooldownMinutes: expect.anything() }));

        await user.click(screen.getByRole('button', { name: /Plan/ }));
        await user.click(await screen.findByRole('radio', { name: 'Start a new show' }));
        await user.type(screen.getByRole('textbox', { name: /Artist rest \(minutes\)/ }), '0');
        await user.click(screen.getByRole('button', { name: 'Go on air' }));
        expect(putTheStationOnAir).toHaveBeenLastCalledWith(expect.objectContaining({ artistCooldownMinutes: 0 }));
    });

    it('asks a new show for the writer order somebody chose, and for nothing otherwise', async () => {
        const user = await open(running());

        await user.click(await screen.findByRole('radio', { name: 'Start a new show' }));
        await user.click(screen.getByRole('button', { name: 'Go on air' }));
        expect(putTheStationOnAir).toHaveBeenLastCalledWith(expect.not.objectContaining({ writerOrder: expect.anything() }));

        await user.click(screen.getByRole('button', { name: /Plan/ }));
        await user.click(await screen.findByRole('radio', { name: 'Start a new show' }));
        await user.click(screen.getByRole('combobox', { name: /Who writes the breaks first/ }));
        await user.click(await screen.findByRole('option', { name: 'The phrasings, with the model underneath' }));
        await user.click(screen.getByRole('button', { name: 'Go on air' }));
        expect(putTheStationOnAir).toHaveBeenLastCalledWith(expect.objectContaining({ writerOrder: 'station' }));
    });

    it('asks for calls when somebody did', async () => {
        const user = await open(running());

        await user.click(await screen.findByRole('radio', { name: 'Start a new show' }));
        await user.click(screen.getByLabelText('Take calls during this broadcast'));
        await user.click(screen.getByRole('button', { name: 'Go on air' }));

        expect(putTheStationOnAir).toHaveBeenCalledWith(expect.objectContaining({ callins: true }));
    });
});
