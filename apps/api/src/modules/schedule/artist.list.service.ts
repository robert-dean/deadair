import { Injectable } from 'injectkit';
import { httpError } from '@maroonedsoftware/errors';
import { ArtistsRepository } from '#modules/catalog/artists.repository.js';
import { normalizeKey } from '#modules/catalog/catalog.keys.js';
import {
    ARTIST_LIST_PACK_VERSION,
    artistListNameKey,
    packOfArtistLists,
    planArtistListPack,
    type ArtistListPackReading,
} from './artist.list.pack.js';
import { ArtistListRepository } from './artist.list.repository.js';
import { artistListDraftOf, type ArtistListDraft } from './artist.list.rules.js';
import type { ArtistListInput, ArtistListPack, ArtistLists } from './types/artist.lists.types.js';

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

    /** The lists as the backup's own file. There is no route for it on its own. */
    async exportPack(): Promise<ArtistListPack> {
        return packOfArtistLists(await this.lists.list());
    }

    /** That file back in. It adds the lists this station has none of by that name, and changes none it has. */
    async importPack(pack: ArtistListPack): Promise<ArtistListPackReading> {
        if (pack.version > ARTIST_LIST_PACK_VERSION) {
            throw httpError(400).withDetails({
                message: `this station reads version ${ARTIST_LIST_PACK_VERSION} of an artist list file, and this file is version ${pack.version}`,
            });
        }
        const reading = planArtistListPack(pack, await this.lists.list());
        for (const draft of reading.adding) await this.lists.add(draft);
        return reading;
    }

    /** The index in the migration is what holds this; asked first so the refusal names the list. */
    private async refuseTakenName(draft: ArtistListDraft, except?: string): Promise<void> {
        const taken = (await this.lists.list()).find(list => list.id !== except && artistListNameKey(list.name) === artistListNameKey(draft.name));
        if (taken !== undefined) throw httpError(409).withDetails({ message: `there is already an artist list called "${taken.name}"` });
    }
}

const notFound = (id: string) => httpError(404).withDetails({ message: `artist list "${id}" does not exist` });
