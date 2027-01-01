// Auto-generated MCP tools
// generated from [artist.lists.ck](../../data/contracts/schedule/artist.lists.ck)
import { Injectable, type Container, type Registry } from 'injectkit';
import { z } from 'zod';
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js';
import { requireMcpPolicy, type McpToolHandler, type McpToolHandlerMap, type McpToolContext } from '@maroonedsoftware/mcp';
import { PolicyService } from '@maroonedsoftware/policies';
import { parseAndValidate } from '@maroonedsoftware/zod';
import { ArtistListService } from '#src/modules/schedule/artist.list.service.js';
import { ArtistListSuggester } from '#src/modules/schedule/artist.list.suggestions.js';
import { ArtistListInput, ArtistListSuggestions, ArtistListSuggestionsInput, ArtistLists } from '../modules/schedule/types/artist.lists.types.js';

/** The request's scoped container, which a tool resolving per call reads its service and policies from. */
function requireMcpContainer(context: McpToolContext): Container {
    if (!context.container) {
        throw new Error(`MCP tool '${context.toolName}' needs the request container: pass \`container: ctx.container\` to createMcpRequestContext.`);
    }
    return context.container;
}

const ListArtistListsArgs = z.object({});
const AddAnArtistListArgs = z.object({ body: ArtistListInput });
const SuggestArtistsForAListArgs = z.object({ body: ArtistListSuggestionsInput });
const ChangeAnArtistListArgs = z.object({ id: z.uuid(), body: ArtistListInput });
const RemoveAnArtistListArgs = z.object({ id: z.uuid() });

/**
 * from [artist.lists.ck](../../data/contracts/schedule/artist.lists.ck) `GET /artist-lists`
 */
@Injectable()
export class ListArtistListsMcpTool implements McpToolHandler {
    readonly definition: Tool = {
        name: 'list_artist_lists',
        description: 'Every list of artists a show can play from, by name, each saying which of its artists the library holds nothing by',
        inputSchema: z.toJSONSchema(ListArtistListsArgs, { unrepresentable: 'any', io: 'input' }) as Tool['inputSchema'],
        outputSchema: z.toJSONSchema(ArtistLists, { unrepresentable: 'any' }) as Tool['outputSchema'],
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        _meta: { 'contractkit/security': { policy: 'platform.view' }, 'contractkit/area': 'schedule' },
    };

    async handle(_args: Record<string, unknown>, context: McpToolContext): Promise<CallToolResult> {
        const container = requireMcpContainer(context);
        await requireMcpPolicy(context, container.get(PolicyService), { policy: 'platform.view' });
        const result = await container.get(ArtistListService).list();
        return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
    }
}

/**
 * from [artist.lists.ck](../../data/contracts/schedule/artist.lists.ck) `POST /artist-lists`
 */
@Injectable()
export class AddAnArtistListMcpTool implements McpToolHandler {
    readonly definition: Tool = {
        name: 'add_an_artist_list',
        description: 'Adds a list of artists. Nothing plays from it until a show uses it. Refused when another list has the name',
        inputSchema: z.toJSONSchema(AddAnArtistListArgs, { unrepresentable: 'any', io: 'input' }) as Tool['inputSchema'],
        outputSchema: z.toJSONSchema(ArtistLists, { unrepresentable: 'any' }) as Tool['outputSchema'],
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
        _meta: { 'contractkit/security': { policy: 'platform.manage' }, 'contractkit/area': 'schedule' },
    };

    async handle(args: Record<string, unknown>, context: McpToolContext): Promise<CallToolResult> {
        const container = requireMcpContainer(context);
        await requireMcpPolicy(context, container.get(PolicyService), { policy: 'platform.manage' });
        const { body } = await parseAndValidate(args, AddAnArtistListArgs);
        const result = await container.get(ArtistListService).add(body);
        return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
    }
}

/**
 * from [artist.lists.ck](../../data/contracts/schedule/artist.lists.ck) `POST /artist-lists/suggestions`
 */
@Injectable()
export class SuggestArtistsForAListMcpTool implements McpToolHandler {
    readonly definition: Tool = {
        name: 'suggest_artists_for_a_list',
        description:
            'Suggests artists who sound like the ones given, for somebody filling a list. Changes no list: to add one, save the list with them on it',
        inputSchema: z.toJSONSchema(SuggestArtistsForAListArgs, { unrepresentable: 'any', io: 'input' }) as Tool['inputSchema'],
        outputSchema: z.toJSONSchema(ArtistListSuggestions, { unrepresentable: 'any' }) as Tool['outputSchema'],
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
        _meta: { 'contractkit/security': { policy: 'platform.manage' }, 'contractkit/area': 'schedule' },
    };

    async handle(args: Record<string, unknown>, context: McpToolContext): Promise<CallToolResult> {
        const container = requireMcpContainer(context);
        await requireMcpPolicy(context, container.get(PolicyService), { policy: 'platform.manage' });
        const { body } = await parseAndValidate(args, SuggestArtistsForAListArgs);
        const result = await container.get(ArtistListSuggester).suggest(body);
        return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
    }
}

/**
 * from [artist.lists.ck](../../data/contracts/schedule/artist.lists.ck) `PUT /artist-lists/{id}`
 */
@Injectable()
export class ChangeAnArtistListMcpTool implements McpToolHandler {
    readonly definition: Tool = {
        name: 'change_an_artist_list',
        description: "Replaces a list's name and everyone on it. A show using it plays from the new one from its next refill",
        inputSchema: z.toJSONSchema(ChangeAnArtistListArgs, { unrepresentable: 'any', io: 'input' }) as Tool['inputSchema'],
        outputSchema: z.toJSONSchema(ArtistLists, { unrepresentable: 'any' }) as Tool['outputSchema'],
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        _meta: { 'contractkit/security': { policy: 'platform.manage' }, 'contractkit/area': 'schedule' },
    };

    async handle(args: Record<string, unknown>, context: McpToolContext): Promise<CallToolResult> {
        const container = requireMcpContainer(context);
        await requireMcpPolicy(context, container.get(PolicyService), { policy: 'platform.manage' });
        const { id, body } = await parseAndValidate(args, ChangeAnArtistListArgs);
        const result = await container.get(ArtistListService).change(id, body);
        return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
    }
}

/**
 * from [artist.lists.ck](../../data/contracts/schedule/artist.lists.ck) `DELETE /artist-lists/{id}`
 */
@Injectable()
export class RemoveAnArtistListMcpTool implements McpToolHandler {
    readonly definition: Tool = {
        name: 'remove_an_artist_list',
        description: 'Removes a list. A show that used it carries on with its brief and its other lists',
        inputSchema: z.toJSONSchema(RemoveAnArtistListArgs, { unrepresentable: 'any', io: 'input' }) as Tool['inputSchema'],
        outputSchema: z.toJSONSchema(ArtistLists, { unrepresentable: 'any' }) as Tool['outputSchema'],
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
        _meta: { 'contractkit/security': { policy: 'platform.manage' }, 'contractkit/area': 'schedule' },
    };

    async handle(args: Record<string, unknown>, context: McpToolContext): Promise<CallToolResult> {
        const container = requireMcpContainer(context);
        await requireMcpPolicy(context, container.get(PolicyService), { policy: 'platform.manage' });
        const { id } = await parseAndValidate(args, RemoveAnArtistListArgs);
        const result = await container.get(ArtistListService).remove(id);
        return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
    }
}

/** Add a handler for each of this file's operations to the catalog, unlisted in `tools/list`. */
export function registerArtistListsMcpCatalog(map: McpToolHandlerMap, container: Container): void {
    map.set('list_artist_lists', container.get(ListArtistListsMcpTool));
    map.set('add_an_artist_list', container.get(AddAnArtistListMcpTool));
    map.set('suggest_artists_for_a_list', container.get(SuggestArtistsForAListMcpTool));
    map.set('change_an_artist_list', container.get(ChangeAnArtistListMcpTool));
    map.set('remove_an_artist_list', container.get(RemoveAnArtistListMcpTool));
}

/** Register this file's tool classes on the registry, so the tool maps can resolve them. */
export function registerArtistListsMcpToolClasses(registry: Registry): void {
    registry.register(ListArtistListsMcpTool).useClass(ListArtistListsMcpTool).asSingleton();
    registry.register(AddAnArtistListMcpTool).useClass(AddAnArtistListMcpTool).asSingleton();
    registry.register(SuggestArtistsForAListMcpTool).useClass(SuggestArtistsForAListMcpTool).asSingleton();
    registry.register(ChangeAnArtistListMcpTool).useClass(ChangeAnArtistListMcpTool).asSingleton();
    registry.register(RemoveAnArtistListMcpTool).useClass(RemoveAnArtistListMcpTool).asSingleton();
}
