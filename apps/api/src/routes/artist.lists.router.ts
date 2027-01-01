import { z } from 'zod';
import { ServerKitRouter, bodyParserMiddleware, requirePolicy } from '@maroonedsoftware/koa';
import { ArtistListService } from '#src/modules/schedule/artist.list.service.js';
import { ArtistListSuggester } from '#src/modules/schedule/artist.list.suggestions.js';
import { ArtistListInput, ArtistListSuggestions, ArtistListSuggestionsInput, ArtistLists } from '../modules/schedule/types/artist.lists.types.js';
import { parseAndValidate } from '@maroonedsoftware/zod';

/**
 * generated from [artist.lists.ck](../../data/contracts/schedule/artist.lists.ck)
 */
export const ArtistListsRouter = ServerKitRouter();

/**
 * Every list of artists a show can play from, by name, each saying which of its artists the library holds nothing by
 * from [artist.lists.ck](../../data/contracts/schedule/artist.lists.ck) `GET /artist-lists`
 */
ArtistListsRouter.get('/artist-lists', requirePolicy({ policy: 'platform.view' }), async ctx => {
    const service = ctx.container.get(ArtistListService);
    const result: ArtistLists = await service.list();

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Adds a list of artists. Nothing plays from it until a show uses it. Refused when another list has the name
 * from [artist.lists.ck](../../data/contracts/schedule/artist.lists.ck) `POST /artist-lists`
 */
ArtistListsRouter.post('/artist-lists', requirePolicy({ policy: 'platform.manage' }), bodyParserMiddleware(['json']), async ctx => {
    const body = await parseAndValidate(ctx.parsedBody, ArtistListInput);

    const service = ctx.container.get(ArtistListService);
    const result: ArtistLists = await service.add(body);

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Suggests artists who sound like the ones given, for somebody filling a list. Changes no list: to add one, save the list with them on it
 * from [artist.lists.ck](../../data/contracts/schedule/artist.lists.ck) `POST /artist-lists/suggestions`
 */
ArtistListsRouter.post('/artist-lists/suggestions', requirePolicy({ policy: 'platform.manage' }), bodyParserMiddleware(['json']), async ctx => {
    const body = await parseAndValidate(ctx.parsedBody, ArtistListSuggestionsInput);

    const service = ctx.container.get(ArtistListSuggester);
    const result: ArtistListSuggestions = await service.suggest(body);

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Replaces a list's name and everyone on it. A show using it plays from the new one from its next refill
 * from [artist.lists.ck](../../data/contracts/schedule/artist.lists.ck) `PUT /artist-lists/{id}`
 */
ArtistListsRouter.put('/artist-lists/:id', requirePolicy({ policy: 'platform.manage' }), bodyParserMiddleware(['json']), async ctx => {
    const { id } = await parseAndValidate(
        ctx.params,
        z.strictObject({
            id: z.uuid(),
        }),
    );

    const body = await parseAndValidate(ctx.parsedBody, ArtistListInput);

    const service = ctx.container.get(ArtistListService);
    const result: ArtistLists = await service.change(id, body);

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Removes a list. A show that used it carries on with its brief and its other lists
 * from [artist.lists.ck](../../data/contracts/schedule/artist.lists.ck) `DELETE /artist-lists/{id}`
 */
ArtistListsRouter.delete('/artist-lists/:id', requirePolicy({ policy: 'platform.manage' }), async ctx => {
    const { id } = await parseAndValidate(
        ctx.params,
        z.strictObject({
            id: z.uuid(),
        }),
    );

    const service = ctx.container.get(ArtistListService);
    const result: ArtistLists = await service.remove(id);

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});
