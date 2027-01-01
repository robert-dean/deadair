import { Injectable } from 'injectkit';
import { BriefArtists, type BriefArtist } from './brief.artists.js';
import type { SetInputs } from './set.generator.js';

/** What a show's acts are read from: the parts of a refill's inputs that name any. */
export type ActSource = Pick<SetInputs, 'brief'>;

/** One act a show is for, and whether the library holds anything by it. */
export interface ShowAct extends BriefArtist {
    inLibrary: boolean;
}

/**
 * The acts a show is for, longest off air first, for everything that programmes by them.
 *
 * Three bindings start from a show's acts: the one that takes their records (`BriefArtistSetGenerator`),
 * the model through its shortlist (`BriefActs`), and the walk that seeds from them (`SimilarSetGenerator`).
 * Each read the brief for itself, which was harmless while the brief was the only place an act could be
 * named, and would be three chances to disagree the moment there is a second. So they ask here.
 *
 * Leads, never rules, as everything from {@link BriefArtists} is, and nothing here throws.
 */
@Injectable()
export class ShowActs {
    constructor(private readonly briefArtists: BriefArtists) {}

    async of(source: ActSource): Promise<ShowAct[]> {
        const named = await this.briefArtists.named(source.brief);
        return named.map(act => ({ ...act, inLibrary: true }));
    }
}
