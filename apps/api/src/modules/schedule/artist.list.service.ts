import { Injectable } from 'injectkit';
import { httpError } from '@maroonedsoftware/errors';
import { ArtistsRepository } from '#modules/catalog/artists.repository.js';
import { normalizeKey } from '#modules/catalog/catalog.keys.js';
import { ArtistListRepository } from './artist.list.repository.js';
import { artistListDraftOf, type ArtistListDraft } from './artist.list.rules.js';
import type { ArtistListInput, ArtistLists } from './types/artist.lists.types.js';

/**
 * The console's door onto the artist lists.
 *
 * A list is stored material and nothing more: a show uses one from the schedule, and only then does it
 * reach what the station plays. Every write answers every list, as the festivals do.
 */
@Injectable()
export class ArtistListService {
    constructor(
        private readonly lists: ArtistListRepository,
        private readonly artists: ArtistsRepository,
    ) {}

    /** `GET /artist-lists`. */
    async list(): Promise<ArtistLists> {
        const [lists, shows] = await Promise.all([this.lists.list(), this.lists.shows()]);
        const known = await this.artists.byNames(lists.flatMap(list => list.artists));

        return {
            lists: lists.map(list => ({
                ...list,
                shows: shows.get(list.id) ?? [],
                notHeld: list.artists.filter(artist => known.get(normalizeKey(artist))?.held !== true),
            })),
        };
    }

    /** `POST /artist-lists`. */
    async add(body: ArtistListInput): Promise<ArtistLists> {
        const draft = artistListDraftOf(body);
        await this.refuseTakenName(draft);
        await this.lists.add(draft);
        return await this.list();
    }

    /** `PUT /artist-lists/{id}`. */
    async change(id: string, body: ArtistListInput): Promise<ArtistLists> {
        const draft = artistListDraftOf(body);
        await this.refuseTakenName(draft, id);
        if (!(await this.lists.change(id, draft))) throw notFound(id);
        return await this.list();
    }

    /** `DELETE /artist-lists/{id}`. */
    async remove(id: string): Promise<ArtistLists> {
        if (!(await this.lists.remove(id))) throw notFound(id);
        return await this.list();
    }

    /** The index in the migration is what holds this; asked first so the refusal names the list. */
    private async refuseTakenName(draft: ArtistListDraft, except?: string): Promise<void> {
        const taken = (await this.lists.list()).find(list => list.id !== except && list.name.toLowerCase() === draft.name.toLowerCase());
        if (taken !== undefined) throw httpError(409).withDetails({ message: `there is already an artist list called "${taken.name}"` });
    }
}

const notFound = (id: string) => httpError(404).withDetails({ message: `artist list "${id}" does not exist` });
