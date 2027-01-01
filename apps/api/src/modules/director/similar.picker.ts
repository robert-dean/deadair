import { Injectable } from 'injectkit';
import type { ArtistTrack } from '@deadair/plugin-sdk';
import { SimilarityService } from '#modules/similarity/similarity.service.js';
import { CandidatesRepository, namedRecordKey, withinPeriod, type EraWindow } from './candidates.repository.js';
import { RECORDS_PER_ACT } from './brief.acts.js';
import { drawRanked } from './ranked.draw.js';
import { artistKey, creditKey, isArtistHeld, songKey, spacingKeys } from './rotation.keys.js';
import type { TrackPick } from './set.generator.js';

/**
 * The walk from an artist to records by the artists who sound like them.
 *
 * Lifted out of `SimilarSetGenerator` so that a second caller can walk from a DIFFERENT seed. The
 * generator seeds from what the station aired lately; a playlist mixing in its neighbours seeds from
 * the playlist's own records. Everything between a seed and a named record is the same question
 * either way, so it is answered once, here.
 *
 * It names records and decides nothing, exactly as the generator never did: `PickResolver` runs the
 * dislike veto and every rotation rule over whatever comes out of this.
 */

/** Neighbours asked for per seed. Past this the list stops resembling the seed in any useful way. */
const NEIGHBOURS_PER_SEED = 8;

/** Records asked for per neighbour. A handful, because the batch is spread across many artists. */
const TRACKS_PER_ARTIST = 3;

/**
 * What a walk has already decided, carried across the seeds of one batch.
 *
 * Mutated as the walk goes, and that is the point of it: a caller walking several seeds hands the
 * same one to each, so a neighbour taken for the first seed is not taken again for the second.
 */
export interface NeighbourWalk {
    /** Songs not to name: what the order already holds, plus everything this walk has named. */
    takenSongs: Set<string>;
    /**
     * Artists already given a record in this batch. One each, so a batch spreads. Each artist's
     * `spacingKeys`, and asked through `isArtistHeld`, so an act inside a joined credit counts as taken.
     */
    takenArtists: Set<string>;
    /** The broadcast's period, when it has one with at least one end set. */
    era?: EraWindow;
    /** How fresh a song is, from 0 (just aired) to 1. Always 1 with smart shuffle off. */
    freshness: (song: string) => number;
    /**
     * Draws from an artist's records in {@link SimilarPicker.pickFromArtists}, leaning to the freshest and
     * then to the source's ranking (`drawRanked`). Absent takes the highest ranked, which is the walk with
     * smart shuffle off.
     */
    random?: () => number;
    /** The calling job's. Read between artists, so a stopped refill stops asking. */
    signal?: AbortSignal;
}

@Injectable()
export class SimilarPicker {
    constructor(
        private readonly similarity: SimilarityService,
        // Optional so a walk with no catalog to ask (a test, mostly) judges the period by the source's
        // year alone, which is what every walk did before this was here. See `datedByCatalog`.
        private readonly catalog?: CandidatesRepository,
    ) {}

    /**
     * The source's records, each dated by the catalog row the resolver will match it to.
     *
     * Only with a period to judge, and only the records the catalog holds: the rest keep the source's
     * year, or none. The CATALOG's year wins where both exist, because it is the one `PickResolver`
     * drops by. A similarity source that names records without a year (Deezer's top tracks carry none)
     * let every one of them past {@link eligibleOf} as undated, and the resolver then found "Billie
     * Jean" dated 2008 and "Ordinary World" 1993 and dropped them, so an '80s refill on 2026-11-11 named
     * twenty-four and kept three. Dropping them HERE instead is what lets the walk name another.
     *
     * A failed read answers the records as they came, which is the walk as it was.
     */
    private async datedByCatalog(tracks: readonly ArtistTrack[], walk: NeighbourWalk): Promise<readonly ArtistTrack[]> {
        if (walk.era === undefined || this.catalog === undefined || tracks.length === 0) return tracks;
        try {
            const held = await this.catalog.findManyByName(tracks);
            return tracks.map(track => {
                const row = held.get(namedRecordKey(track.title, track.artist));
                if (row === undefined) return track;
                const { year: _sourceYear, ...rest } = track;
                return row.year === undefined ? rest : { ...rest, year: row.year };
            });
        } catch {
            return tracks;
        }
    }

    /**
     * Up to `want` records by the neighbours of `seed`, one per neighbour, best neighbour first.
     *
     * Appended to `into` as each is found rather than returned at the end, so a caller that catches
     * a throw part way keeps what was gathered. A partial answer is a good one here: every record
     * above cost real upstream calls.
     *
     * @returns `into`, for a caller that had nothing to append to.
     */
    async pickFromNeighbours(seed: string, want: number, walk: NeighbourWalk, into: TrackPick[] = []): Promise<TrackPick[]> {
        const target = into.length + want;
        if (want <= 0) return into;

        for (const neighbour of await this.similarity.similarTo({ name: seed }, NEIGHBOURS_PER_SEED)) {
            if (into.length >= target) break;

            // One record per artist within a batch. The per-artist cap downstream would catch this,
            // but spending the upstream calls first and having them rejected is the same batch for
            // more requests.
            if (isArtistHeld(walk.takenArtists, artistKey([neighbour.name]), creditKey(neighbour.name))) continue;
            for (const key of spacingKeys(neighbour.name)) walk.takenArtists.add(key);

            const tracks = await this.datedByCatalog(
                await this.similarity.topTracks(
                    { name: neighbour.name, ...(neighbour.mbid === undefined ? {} : { mbid: neighbour.mbid }) },
                    TRACKS_PER_ARTIST,
                ),
                walk,
            );

            const chosen = freshestFirst(eligibleOf(tracks, walk), entry => walk.freshness(entry.song));
            if (chosen === undefined) continue;

            walk.takenSongs.add(chosen.song);
            // No `trackId`: this has not read the catalog. The resolver matches by name, which is
            // the one place that decision belongs.
            into.push({ title: chosen.track.title, artist: chosen.track.artist });
        }
        return into;
    }

    /**
     * Up to `want` records by these artists THEMSELVES, one each, in the order given.
     *
     * {@link pickFromNeighbours} without the step to the neighbours: for a caller that already knows
     * which acts it wants, as `BriefArtistSetGenerator` does from the brief. The same rules after that
     * step, so an artist the walk has given a record is skipped, the period is applied here, and each
     * artist gives the freshest of their top tracks. Appended as found, for the same reason.
     *
     * Chosen from {@link RECORDS_PER_ACT} records rather than a neighbour's {@link TRACKS_PER_ARTIST}. A
     * neighbour is met now and then, where an act a brief names is asked again on every show that names
     * it, and three records each was a rut: measured on the live station, 2027-01-01, 45% of a metal
     * show's plays in four weeks were one of its acts' three best known, while the store held
     * twenty-five by each. The same depth `BriefActs` fills the store to, so this asks no more of a source.
     *
     * @returns `into`, for a caller that had nothing to append to.
     */
    async pickFromArtists(artists: readonly string[], want: number, walk: NeighbourWalk, into: TrackPick[] = []): Promise<TrackPick[]> {
        const target = into.length + want;
        if (want <= 0) return into;

        for (const artist of artists) {
            if (into.length >= target || walk.signal?.aborted === true) break;

            if (isArtistHeld(walk.takenArtists, artistKey([artist]), creditKey(artist))) continue;
            for (const key of spacingKeys(artist)) walk.takenArtists.add(key);

            const tracks = await this.datedByCatalog(await this.similarity.topTracks({ name: artist }, RECORDS_PER_ACT), walk);
            const chosen = freshestDrawn(eligibleOf(tracks, walk), entry => walk.freshness(entry.song), walk.random);
            if (chosen === undefined) continue;

            walk.takenSongs.add(chosen.song);
            into.push({ title: chosen.track.title, artist: chosen.track.artist });
        }
        return into;
    }

    /**
     * One record that sounds like this RECORD, appended to `into`, or nothing.
     *
     * Asks the record-level question first where a plugin can answer it, because a neighbour chosen
     * from the record itself is closer to what a listener just heard than one chosen from its
     * artist: an artist's neighbour is only as close as their best known track happens to be. Takes
     * the freshest record by an artist the walk has not already given one, ties to the source's own
     * ranking, on {@link pickFromNeighbours}' rules. With no such plugin, or nothing it offered
     * usable, it walks the anchor's artist instead, which is every station before this existed.
     */
    async pickLike(anchor: { title: string; artist: string }, walk: NeighbourWalk, into: TrackPick[] = []): Promise<TrackPick[]> {
        return await this.pickSeveralLike(anchor, 1, walk, into);
    }

    /**
     * Up to `want` records that sound like this RECORD, one per artist, appended to `into`.
     *
     * {@link pickLike} for a caller that wants a run rather than one record: a request show follows
     * a listener's request with several. The record-level question is asked ONCE and the answer
     * drawn from freshest first, since asking it again per record would cost the same upstream call
     * for the same list. Whatever it cannot fill is walked from the anchor's artist.
     */
    async pickSeveralLike(
        anchor: { title: string; artist: string },
        want: number,
        walk: NeighbourWalk,
        into: TrackPick[] = [],
    ): Promise<TrackPick[]> {
        const target = into.length + want;
        if (want <= 0) return into;

        if (this.similarity.canNameSimilarTracks()) {
            const tracks = await this.datedByCatalog(
                await this.similarity.similarTracks(
                    { artist: anchor.artist, title: anchor.title },
                    Math.max(SIMILAR_TRACKS_PER_RECORD, want * TRACKS_PER_ARTIST),
                ),
                walk,
            );
            while (into.length < target) {
                const eligible = eligibleOf(tracks, walk).filter(
                    entry => !isArtistHeld(walk.takenArtists, artistKey([entry.track.artist]), creditKey(entry.track.artist)),
                );
                const chosen = freshestFirst(eligible, entry => walk.freshness(entry.song));
                if (chosen === undefined) break;

                walk.takenSongs.add(chosen.song);
                for (const key of spacingKeys(chosen.track.artist)) walk.takenArtists.add(key);
                into.push({ title: chosen.track.title, artist: chosen.track.artist });
            }
        }
        return await this.pickFromNeighbours(anchor.artist, target - into.length, walk, into);
    }
}

/**
 * Records asked for that sound like one record. More than a neighbour's top tracks, because the
 * answer is spread across many artists and most of them are already on the playlist.
 */
const SIMILAR_TRACKS_PER_RECORD = 10;

/**
 * Every track of a neighbour's that could be named, in the order the source ranked them.
 *
 * The PERIOD is applied here rather than left to the resolver, and the difference is not efficiency.
 * `PickResolver` drops an out-of-period pick whatever named it, so naming one converts the caller's
 * share of the batch into NOTHING, where declining to name it lets `SetGeneratorChain` top up from
 * `CatalogSetGenerator`, which narrows on the same period in SQL and can actually fill the slot. **A
 * short answer from here is strictly better than a doomed full one.**
 *
 * It is needed at all because a neighbour of a 1975 record is stylistically close and easily from
 * 1998: seeding from in-period records skews in-period without landing in it.
 *
 * An unknown year passes, exactly as it does in the draw and at the resolver. All three have to agree
 * or a record is eligible in one place and not another.
 */
const eligibleOf = (tracks: readonly ArtistTrack[], walk: NeighbourWalk): { track: ArtistTrack; song: string }[] => {
    const eligible: { track: ArtistTrack; song: string }[] = [];
    for (const track of tracks) {
        const song = songKey(track.title, [track.artist]);
        if (walk.takenSongs.has(song)) continue;
        if (walk.era !== undefined && !withinPeriod(track.year, walk.era)) continue;
        eligible.push({ track, song });
    }
    return eligible;
};

/**
 * The freshest of a neighbour's eligible tracks, ties going to the one the source ranked higher.
 *
 * What makes the similarity walk a smart shuffle too. It used to take each neighbour's first track,
 * and a neighbour's first track is the same record every time that neighbour comes up: measured on the
 * live station on 2026-09-12, the most-aired records of the fortnight were canonical hits aired five to
 * seven times each. Choosing the freshest of the few the source offers keeps the neighbour and changes
 * the record, and it drops nothing: the neighbour still contributes one.
 *
 * A ranking by freshness rather than a weighted draw, deliberately, and it is a choice between three
 * rather than a sort of the library. The source's own order is a real signal (its best-known track
 * first), so with nothing aired lately the answer is exactly the old one; a draw would spend that
 * signal even when there was no repetition to avoid.
 */
const freshestFirst = <T>(eligible: readonly T[], freshnessOf: (entry: T) => number): T | undefined => {
    let best: T | undefined;
    let bestFreshness = -1;
    for (const entry of eligible) {
        const freshness = freshnessOf(entry);
        if (freshness > bestFreshness) {
            best = entry;
            bestFreshness = freshness;
        }
    }
    return best;
};

/**
 * {@link freshestFirst}, drawn when there is a `random` to draw with: every record in order of freshness,
 * ties in the source's order, and `drawRanked` over the whole of it.
 *
 * Over ALL of them and not only the freshest few, because a record that can never air (no provider
 * carries it, the operator dislikes it, it is too long) stays as fresh as a record can be. Once an act's
 * playable records have each aired, those are the whole of the tie, and the act would name nothing else
 * until one of its own had been off air for the rotation's entire history.
 */
const freshestDrawn = <T>(eligible: readonly T[], freshnessOf: (entry: T) => number, random: (() => number) | undefined): T | undefined => {
    if (random === undefined) return freshestFirst(eligible, freshnessOf);
    const ranked = eligible.map(entry => ({ entry, freshness: freshnessOf(entry) })).sort((left, right) => right.freshness - left.freshness);
    const drawn = drawRanked(ranked.length, random);
    return drawn === undefined ? undefined : ranked[drawn]!.entry;
};
