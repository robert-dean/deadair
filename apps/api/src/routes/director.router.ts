import { z } from 'zod';
import { ServerKitRouter, bodyParserMiddleware, requirePolicy } from '@maroonedsoftware/koa';
import { DirectorConsoleService } from '#src/modules/director/director.console.service.js';
import { RouteService } from '#src/modules/director/route.service.js';
import {
    AddStationSegmentInput,
    AddStationTrackInput,
    ArtistRoute,
    ExtendStationInput,
    HoldStationInput,
    MoveStationItemInput,
    PutOnAirInput,
    QuietStationInput,
    ReplanStationInput,
    RequestStationBreakInput,
    RoutePreviewInput,
    SetStationAirInput,
    SetStationHostInput,
    StationAir,
    StationBreakRequest,
    StationOrder,
} from '../modules/director/types/director.types.js';
import { parseAndValidate } from '@maroonedsoftware/zod';

/**
 * generated from [director.ck](../../data/contracts/director/director.ck)
 */
export const DirectorRouter = ServerKitRouter();

/**
 * What the station is airing, and whether it is driving at all
 * from [director.ck](../../data/contracts/director/director.ck) `GET /director/air`
 */
DirectorRouter.get('/director/air', requirePolicy({ policy: 'platform.view' }), async ctx => {
    const service = ctx.container.get(DirectorConsoleService);
    const result: StationAir = await service.getAir();

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Puts the station on air, building the running order from a playlist read at this moment. What is playing finishes: changing the programming is not a reason to cut a listener off mid-track
 * from [director.ck](../../data/contracts/director/director.ck) `POST /director/air`
 */
DirectorRouter.post('/director/air', requirePolicy({ policy: 'platform.manage' }), bodyParserMiddleware(['json']), async ctx => {
    const body = await parseAndValidate(ctx.parsedBody, PutOnAirInput);

    const service = ctx.container.get(DirectorConsoleService);
    const result: StationAir = await service.putOnAir(body);

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Changes what puts the station on air: only while somebody is listening, or whenever there is a programme. Takes effect at once rather than at the next boundary
 * from [director.ck](../../data/contracts/director/director.ck) `PATCH /director/air`
 */
DirectorRouter.patch('/director/air', requirePolicy({ policy: 'platform.manage' }), bodyParserMiddleware(['json']), async ctx => {
    const body = await parseAndValidate(ctx.parsedBody, SetStationAirInput);

    const service = ctx.container.get(DirectorConsoleService);
    const result: StationAir = await service.setAirMode(body);

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * The live running order, item by item, each saying where it has got to
 * from [director.ck](../../data/contracts/director/director.ck) `GET /director/air/order`
 */
DirectorRouter.get('/director/air/order', requirePolicy({ policy: 'platform.view' }), async ctx => {
    const service = ctx.container.get(DirectorConsoleService);
    const result: StationOrder = await service.getOrder();

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Changes who is presenting this broadcast. Breaks already written for it in the outgoing character are written again in the new one
 * from [director.ck](../../data/contracts/director/director.ck) `PUT /director/air/persona`
 */
DirectorRouter.put('/director/air/persona', requirePolicy({ policy: 'platform.manage' }), bodyParserMiddleware(['json']), async ctx => {
    const body = await parseAndValidate(ctx.parsedBody, SetStationHostInput);

    const service = ctx.container.get(DirectorConsoleService);
    const result: StationOrder = await service.recast(body);

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Queues a refill and returns at once. Generating a set walks the catalog, and an operator pressing a button should not be held open through it
 * from [director.ck](../../data/contracts/director/director.ck) `POST /director/air/extend`
 */
DirectorRouter.post('/director/air/extend', requirePolicy({ policy: 'platform.manage' }), bodyParserMiddleware(['json']), async ctx => {
    const body = await parseAndValidate(ctx.parsedBody, ExtendStationInput);

    const service = ctx.container.get(DirectorConsoleService);
    await service.extendOrder(body);

    ctx.status = 202;
});

/**
 * Queues a fresh set for everything the player is not already holding, and swaps it in once it exists. The old tail keeps playing until then, because emptying the running order first would take the station off air while the model was still choosing
 * from [director.ck](../../data/contracts/director/director.ck) `POST /director/air/replan`
 */
DirectorRouter.post('/director/air/replan', requirePolicy({ policy: 'platform.manage' }), bodyParserMiddleware(['json']), async ctx => {
    const body = await parseAndValidate(ctx.parsedBody, ReplanStationInput);

    const service = ctx.container.get(DirectorConsoleService);
    await service.replanOrder(body);

    ctx.status = 202;
});

/**
 * Asks the station to say something now rather than when the format clock next calls for it: the news, the weather, a word from the host. The director decides where it goes. A decline is answered rather than thrown, with the station's reason, because "breaks are off" and "it was asked for a moment ago" are things the person pressing the button needs to read
 * from [director.ck](../../data/contracts/director/director.ck) `POST /director/air/breaks`
 */
DirectorRouter.post('/director/air/breaks', requirePolicy({ policy: 'platform.manage' }), bodyParserMiddleware(['json']), async ctx => {
    const body = await parseAndValidate(ctx.parsedBody, RequestStationBreakInput);

    const service = ctx.container.get(DirectorConsoleService);
    const result: StationBreakRequest = await service.requestBreak(body);

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Finds a route from one artist to another through artists the library holds, and says how each stop connects to the one before. Nothing goes on air: this is what a route would be
 * from [director.ck](../../data/contracts/director/director.ck) `POST /director/route/preview`
 */
DirectorRouter.post('/director/route/preview', requirePolicy({ policy: 'platform.manage' }), bodyParserMiddleware(['json']), async ctx => {
    const body = await parseAndValidate(ctx.parsedBody, RoutePreviewInput);

    const service = ctx.container.get(RouteService);
    const result: ArtistRoute = await service.preview(body);

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Holds the running order against the schedule, so a block boundary does not take back what an operator put on. A takeover is otherwise stamped with whichever slot was in force and is replaced when that block ends, which is correct and gives nobody any warning
 * from [director.ck](../../data/contracts/director/director.ck) `PATCH /director/air/hold`
 */
DirectorRouter.patch('/director/air/hold', requirePolicy({ policy: 'platform.manage' }), bodyParserMiddleware(['json']), async ctx => {
    const body = await parseAndValidate(ctx.parsedBody, HoldStationInput);

    const service = ctx.container.get(DirectorConsoleService);
    const result: StationAir = await service.holdAgainstSchedule(body);

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Releases a hold, so the next block boundary changes the station over as it ordinarily would. A station with no hold is unchanged rather than refused
 * from [director.ck](../../data/contracts/director/director.ck) `DELETE /director/air/hold`
 */
DirectorRouter.delete('/director/air/hold', requirePolicy({ policy: 'platform.manage' }), async ctx => {
    const service = ctx.container.get(DirectorConsoleService);
    const result: StationAir = await service.releaseToSchedule();

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Keeps the station's own breaks off the air for the next so many records, and takes out the ones already planned across them. Asking again replaces the count
 * from [director.ck](../../data/contracts/director/director.ck) `PUT /director/air/quiet`
 */
DirectorRouter.put('/director/air/quiet', requirePolicy({ policy: 'platform.manage' }), bodyParserMiddleware(['json']), async ctx => {
    const body = await parseAndValidate(ctx.parsedBody, QuietStationInput);

    const service = ctx.container.get(DirectorConsoleService);
    const result: StationAir = await service.keepQuiet(body);

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Ends a quiet spell now, so the station talks again at its next break. A station that is not quiet is unchanged rather than refused
 * from [director.ck](../../data/contracts/director/director.ck) `DELETE /director/air/quiet`
 */
DirectorRouter.delete('/director/air/quiet', requirePolicy({ policy: 'platform.manage' }), async ctx => {
    const service = ctx.container.get(DirectorConsoleService);
    const result: StationAir = await service.endQuiet();

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Shuffles the records not yet handed to the player, and plants the breaks again around the new sequence. The head is already in the player's hands and is left alone
 * from [director.ck](../../data/contracts/director/director.ck) `POST /director/air/shuffle`
 */
DirectorRouter.post('/director/air/shuffle', requirePolicy({ policy: 'platform.manage' }), async ctx => {
    const service = ctx.container.get(DirectorConsoleService);
    const result: StationOrder = await service.shuffleOrder();

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Takes out everything still to come that has not been handed to the player, records and breaks alike, in one edit. What is on air and what the player is already holding are left alone, and so are a listener's request with its dedication, a production, a break somebody asked for (a changeover, a welcome, breaking news), and the record a break the player holds has announced. The station then refills the order as it would any order running short, or ends when the broadcast was set to stop. Refused when there is nothing that could be cleared, and on a show that repeats its order or cannot choose records of its own, where nothing would refill it
 * from [director.ck](../../data/contracts/director/director.ck) `POST /director/air/clear`
 */
DirectorRouter.post('/director/air/clear', requirePolicy({ policy: 'platform.manage' }), async ctx => {
    const service = ctx.container.get(DirectorConsoleService);
    const result: StationOrder = await service.clearUpcoming();

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Puts something the station says into the running order. A segment with no audio yet is refused here rather than accepted and skipped when it comes round, so an operator is told why it cannot play
 * from [director.ck](../../data/contracts/director/director.ck) `POST /director/air/segments`
 */
DirectorRouter.post('/director/air/segments', requirePolicy({ policy: 'platform.manage' }), bodyParserMiddleware(['json']), async ctx => {
    const body = await parseAndValidate(ctx.parsedBody, AddStationSegmentInput);

    const service = ctx.container.get(DirectorConsoleService);
    const result: StationOrder = await service.addSegmentToOrder(body);

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Puts a catalog record into the running order. A record whose audio is not local yet is refused here rather than accepted and held or skipped when its slot comes round, so an operator asking for a specific one is told why it cannot play. What makes this worth having on its own is undo: dropping an item only ever marks a segment, but a track is spliced out of the order entirely, so nothing could put one back until this existed
 * from [director.ck](../../data/contracts/director/director.ck) `POST /director/air/tracks`
 */
DirectorRouter.post('/director/air/tracks', requirePolicy({ policy: 'platform.manage' }), bodyParserMiddleware(['json']), async ctx => {
    const body = await parseAndValidate(ctx.parsedBody, AddStationTrackInput);

    const service = ctx.container.get(DirectorConsoleService);
    const result: StationOrder = await service.addTrackToOrder(body);

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Moves an item. A position already handed to the player is refused rather than clamped
 * from [director.ck](../../data/contracts/director/director.ck) `PATCH /director/air/items/{itemId}`
 */
DirectorRouter.patch('/director/air/items/:itemId', requirePolicy({ policy: 'platform.manage' }), bodyParserMiddleware(['json']), async ctx => {
    const { itemId } = await parseAndValidate(
        ctx.params,
        z.strictObject({
            itemId: z.string().min(1).max(100),
        }),
    );

    const body = await parseAndValidate(ctx.parsedBody, MoveStationItemInput);

    const service = ctx.container.get(DirectorConsoleService);
    const result: StationOrder = await service.moveOrderItem(itemId, body);

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Drops an item that has not been handed to the player yet
 * from [director.ck](../../data/contracts/director/director.ck) `DELETE /director/air/items/{itemId}`
 */
DirectorRouter.delete('/director/air/items/:itemId', requirePolicy({ policy: 'platform.manage' }), async ctx => {
    const { itemId } = await parseAndValidate(
        ctx.params,
        z.strictObject({
            itemId: z.string().min(1).max(100),
        }),
    );

    const service = ctx.container.get(DirectorConsoleService);
    const result: StationOrder = await service.removeOrderItem(itemId);

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Writes a break still to come again from nothing: its words, and any audio already made of them, are thrown away and the station writes it afresh as its slot nears, under whoever is presenting by then. Reaches a break that failed to be written, which nothing else retries, so a break that had nothing to say can be asked again after the phrasings change or the model is switched on. Only a break the station wrote itself and has not handed to the player, and never one turn of a programme on its own
 * from [director.ck](../../data/contracts/director/director.ck) `POST /director/air/items/{itemId}/rewrite`
 */
DirectorRouter.post('/director/air/items/:itemId/rewrite', requirePolicy({ policy: 'platform.manage' }), async ctx => {
    const { itemId } = await parseAndValidate(
        ctx.params,
        z.strictObject({
            itemId: z.string().min(1).max(100),
        }),
    );

    const service = ctx.container.get(DirectorConsoleService);
    const result: StationOrder = await service.rewriteOrderItem(itemId);

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Makes a record further down the running order the next thing heard. Everything still to come in front of it is marked skipped, anything the player was already holding from in front of it is taken back, and the item on air is cut. Only a record can be skipped to, and only one still to come
 * from [director.ck](../../data/contracts/director/director.ck) `POST /director/air/items/{itemId}/skip-to`
 */
DirectorRouter.post('/director/air/items/:itemId/skip-to', requirePolicy({ policy: 'platform.manage' }), async ctx => {
    const { itemId } = await parseAndValidate(
        ctx.params,
        z.strictObject({
            itemId: z.string().min(1).max(100),
        }),
    );

    const service = ctx.container.get(DirectorConsoleService);
    const result: StationOrder = await service.skipToOrderItem(itemId);

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});
