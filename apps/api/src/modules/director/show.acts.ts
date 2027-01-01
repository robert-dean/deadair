import { Injectable } from 'injectkit';
import { Logger } from '@maroonedsoftware/logger';
import { ArtistsRepository } from '#modules/catalog/artists.repository.js';
import { normalizeKey } from '#modules/catalog/catalog.keys.js';
import { ArtistListRepository } from '#modules/schedule/artist.list.repository.js';
import { distinctArtists } from '#modules/schedule/artist.list.rules.js';
import { errorText } from '#modules/shared/error.text.js';
import { StationIdentity } from '#modules/shared/station.identity.js';
import { BriefArtists, excludedByBrief, orderByNeglect, type BriefArtist } from './brief.artists.js';
import { PlayHistoryRepository } from './play.history.repository.js';
import type { SetInputs } from './set.generator.js';

/** What a show's acts are read from: the parts of a refill's inputs that name any. */
export type ActSource = Pick<SetInputs, 'brief' | 'artistListIds'>;

/** One act a show is for, and whether the library holds a record by it. */
export interface ShowAct extends BriefArtist {
    inLibrary: boolean;
}

/**
 * The acts a show is for, for everything that programmes by them: the ones its brief names and the ones
 * on its artist lists, as one pool.
 *
 * Three bindings start from a show's acts: the one that takes their records (`BriefArtistSetGenerator`),
 * the model through its shortlist (`BriefActs`), and the walk that seeds from them (`SimilarSetGenerator`).
 * They ask here so they cannot disagree about who those are.
 *
 * ## A listed act needs no finding
 *
 * A brief is prose, so an act in it is looked for among the library's own artists, case as written. A
 * list is names, so each is matched by the catalog's key ("Tool" is the library's "TOOL") and one the
 * library has no record by is still an act: its records come from the providers.
 *
 * ## The brief still rules an act out
 *
 * "No Burzum" in the brief holds over every list the show uses, so a shared list can be used by a show
 * that wants all but one of it. So do a dislike and a suspension, which the brief's own reader applies.
 *
 * Leads, never rules, as everything from {@link BriefArtists} is, and nothing here throws: lists that
 * cannot be read leave the brief's acts alone.
 */
@Injectable()
export class ShowActs {
    constructor(
        private readonly briefArtists: BriefArtists,
        private readonly lists: ArtistListRepository,
        private readonly artists: ArtistsRepository,
        private readonly history: PlayHistoryRepository,
        private readonly identity: StationIdentity,
        private readonly logger: Logger,
    ) {}

    /** Every act once, in {@link inTurn}'s order. */
    async of(source: ActSource): Promise<ShowAct[]> {
        const brief = (source.brief ?? '').trim();
        const named = (await this.briefArtists.named(brief)).map(act => ({ ...act, inLibrary: true }));
        if ((source.artistListIds ?? []).length === 0) return named;

        try {
            const listed = await this.listed(source.artistListIds!, brief, named);
            return inTurn([...named, ...listed], brief);
        } catch (error) {
            this.logger.warn(`director: could not read the show's artist lists; programming without them (${errorText(error)})`);
            return named;
        }
    }

    /** The listed acts the brief did not already name, with when each last aired. */
    private async listed(ids: readonly string[], brief: string, named: readonly ShowAct[]): Promise<ShowAct[]> {
        const already = new Set(named.map(act => act.artistKey));
        const names = distinctArtists((await this.lists.findMany(ids)).flatMap(list => list.artists));
        if (names.length === 0) return [];

        const known = await this.artists.byNames(names);
        // Whatever the capitals, unlike the brief's own reader: a list may say "BURZUM" where the brief says
        // "No Burzum", and his records would be taken with no model in the room to read the "no". The
        // brief's own acts go with them so that a negating word in one ("No Doubt") is not read as a ban.
        const ruledOut = excludedByBrief(
            brief.toLowerCase(),
            [...names, ...[...known.values(), ...named].map(artist => artist.name)].map(name => name.toLowerCase()),
        );
        const isRuledOut = (name: string): boolean => ruledOut.has(name.toLowerCase());

        const acts = new Map<string, ShowAct>();
        for (const name of names) {
            const artist = known.get(normalizeKey(name));
            // No key is no act: nothing downstream could match a record to it. See `catalog.keys.ts`.
            const key = artist?.artistKey ?? normalizeKey(name);
            if (key.length === 0 || already.has(key) || acts.has(key) || artist?.barred === true) continue;
            if (isRuledOut(name) || (artist !== undefined && isRuledOut(artist.name))) continue;
            acts.set(key, { name: artist?.name ?? name, artistKey: key, inLibrary: artist?.held === true });
        }

        const lastAired = await this.history.lastAiredByArtist([...acts.keys()], this.identity.stationKey);
        return [...acts.values()].map(act => {
            const at = lastAired.get(act.artistKey);
            return at === undefined ? act : { ...act, lastAiredAt: at };
        });
    }
}

/**
 * Longest off air first, with the acts nothing has proved playable taking every other turn.
 *
 * An act the library holds nothing by and the station has never aired may be one no provider carries, or
 * a name misspelled on a list. Never aired comes first, so a handful of those would head every refill for
 * good and take the whole of a share that each of them comes to nothing in. So they alternate with the
 * rest, which bounds what they can cost at half, and are drawn in a fresh order each time so that one
 * dead name does not keep the next from its turn. The rest come first, because theirs is the sure record.
 */
export function inTurn<T extends ShowAct>(acts: readonly T[], brief: string, random: () => number = Math.random): T[] {
    const ordered = orderByNeglect(acts, brief);
    const isUnproven = (act: T): boolean => !act.inLibrary && act.lastAiredAt === undefined;

    const proven = ordered.filter(act => !isUnproven(act));
    const unproven = ordered.filter(isUnproven);
    for (let at = unproven.length - 1; at > 0; at--) {
        const other = Math.floor(random() * (at + 1));
        [unproven[at], unproven[other]] = [unproven[other]!, unproven[at]!];
    }

    const turns: T[] = [];
    for (let turn = 0; turn < Math.max(proven.length, unproven.length); turn++) {
        if (proven[turn] !== undefined) turns.push(proven[turn]!);
        if (unproven[turn] !== undefined) turns.push(unproven[turn]!);
    }
    return turns;
}
