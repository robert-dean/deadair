import { Injectable } from 'injectkit';
import { Kysely, type Selectable } from 'kysely';
import { DataRepository, type DB } from '#modules/data/data.repository.js';
import type { DeadairArtistLists } from '#modules/data/db.js';
import { StationIdentity } from '#modules/shared/station.identity.js';
import type { ArtistList, ArtistListDraft } from './artist.list.rules.js';

/**
 * The station's artist lists, as rows.
 *
 * Station-scoped like every other station-owned table. Who is on a list is rewritten whole on every
 * save, since an operator edits it as one list.
 */
@Injectable()
export class ArtistListRepository extends DataRepository {
    constructor(
        db: Kysely<DB>,
        private readonly station: StationIdentity,
    ) {
        super(db);
    }

    /** Every list, by name. */
    async list(): Promise<ArtistList[]> {
        const rows = await this.db
            .selectFrom('deadair.artistLists')
            .select(['id', 'name'])
            .where('stationKey', '=', this.station.stationKey)
            .orderBy('name')
            .orderBy('id')
            .execute();

        return await this.withArtists(rows);
    }

    /** The lists with these ids, in the order asked for. One this station does not have is left out. */
    async findMany(ids: readonly string[]): Promise<ArtistList[]> {
        if (ids.length === 0) return [];
        const rows = await this.db
            .selectFrom('deadair.artistLists')
            .select(['id', 'name'])
            .where('id', 'in', [...ids])
            .where('stationKey', '=', this.station.stationKey)
            .execute();

        const found = new Map((await this.withArtists(rows)).map(list => [list.id, list]));
        return [...new Set(ids)].flatMap(id => found.get(id) ?? []);
    }

    /** The slots that play from each list, by when they start. A list no show uses is absent. */
    async shows(): Promise<Map<string, { id: string; label: string }[]>> {
        const rows = await this.db
            .selectFrom('deadair.scheduleSlotArtistLists as used')
            .innerJoin('deadair.scheduleSlots as slot', 'slot.id', 'used.slotId')
            .select(['used.listId', 'slot.id', 'slot.label'])
            .where('slot.stationKey', '=', this.station.stationKey)
            .orderBy('slot.startsAtMinutes')
            .orderBy('slot.id')
            .execute();

        const byList = new Map<string, { id: string; label: string }[]>();
        for (const { listId, id, label } of rows) byList.set(listId, [...(byList.get(listId) ?? []), { id, label }]);
        return byList;
    }

    /** The new list's id. */
    async add(draft: ArtistListDraft): Promise<string> {
        const row = await this.db
            .insertInto('deadair.artistLists')
            .values({ stationKey: this.station.stationKey, name: draft.name })
            .returning('id')
            .executeTakeFirstOrThrow();

        await this.writeArtists(row.id, draft.artists);
        return row.id;
    }

    /** Whether there was one to change. */
    async change(id: string, draft: ArtistListDraft): Promise<boolean> {
        const changed = await this.db
            .updateTable('deadair.artistLists')
            .set({ name: draft.name })
            .where('id', '=', id)
            .where('stationKey', '=', this.station.stationKey)
            .executeTakeFirst();
        if (changed.numUpdatedRows === 0n) return false;

        await this.db.deleteFrom('deadair.artistListArtists').where('listId', '=', id).execute();
        await this.writeArtists(id, draft.artists);
        return true;
    }

    /** Whether there was one to remove. */
    async remove(id: string): Promise<boolean> {
        const removed = await this.db
            .deleteFrom('deadair.artistLists')
            .where('id', '=', id)
            .where('stationKey', '=', this.station.stationKey)
            .executeTakeFirst();

        return removed.numDeletedRows > 0n;
    }

    private async writeArtists(listId: string, artists: readonly string[]): Promise<void> {
        if (artists.length === 0) return;
        await this.db
            .insertInto('deadair.artistListArtists')
            .values(artists.map((artist, position) => ({ listId, position, artist })))
            .execute();
    }

    private async withArtists(rows: Pick<Selectable<DeadairArtistLists>, 'id' | 'name'>[]): Promise<ArtistList[]> {
        if (rows.length === 0) return [];
        const artists = await this.db
            .selectFrom('deadair.artistListArtists')
            .select(['listId', 'artist'])
            .where(
                'listId',
                'in',
                rows.map(row => row.id),
            )
            .orderBy('listId')
            .orderBy('position')
            .execute();

        const byList = new Map<string, string[]>();
        for (const { listId, artist } of artists) {
            const own = byList.get(listId);
            if (own === undefined) byList.set(listId, [artist]);
            else own.push(artist);
        }
        return rows.map(row => ({ id: row.id, name: row.name, artists: byList.get(row.id) ?? [] }));
    }
}
