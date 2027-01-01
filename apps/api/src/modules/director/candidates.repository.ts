import { Injectable } from 'injectkit';
import { sql } from 'kysely';
import { DataRepository } from '#modules/data/data.repository.js';
import { normalizeKey } from '#modules/catalog/catalog.keys.js';
import { noCreditedDislike } from '#modules/catalog/credited.dislike.js';
import { effectiveRating } from '#modules/catalog/effective.rating.js';
import { releasedYear } from '#modules/shared/release.year.js';
import { ADVISORY_DEFAULT, advisoryRank, demandsClean, type AdvisoryPolicy } from './advisory.policy.js';
import type { TrackLengthBounds } from './track.length.js';
import { notSuspendedNow, suspendedNow } from '#modules/catalog/suspension.js';

/**
 * The catalog, read the way the director needs it: tracks that can actually be
 * played, and the copy to play them from.
 *
 * Its own repository rather than a method on the catalog's, following
 * `EnrichmentModule`, which likewise reaches the catalog tables through its own.
 * The queries here answer the director's questions — "what could I play" and
 * "which binding serves this work" — and neither belongs on a read surface built
 * for browsing a library.
 */

/** One track the station could play, with everything selection needs to judge it. */
export interface CandidateTrack {
    trackId: string;
    title: string;
    /** The canonical lead artist's name. Identity is taken from this, not from the credit line. */
    artist: string;
    /** The credit as written on the release, for display. */
    credit: string;
    /** How the station feels about this work once its record and its artist are taken into account: -1, 0 or 1. See `catalog/effective.rating.ts`. */
    rating: number;
    /** The release this track came from, when the catalog has one. Absent for a single with no album row. */
    album?: string;
    /**
     * The operator liked the ARTIST itself, as against this record or its release. Only ever `true`
     * or absent. What the artist-return lean reads (`rediscover.ts`): {@link rating} cannot say,
     * because a like at any of the three levels carries it.
     */
    artistLiked?: true;
    /** The album row this record sits on, when it has one. What the deep-cut lean groups by. */
    albumId?: string;
    /** Where it sits on that album, counted from 1. Absent when no tag said. */
    trackNumber?: number;
    /** The year the catalog has for it. Absent when it has none. */
    year?: number;
    /**
     * The operator liked THIS record, as against its release or its artist. Only ever `true` or
     * absent: {@link rating} carries a like from any level, and a record liked for itself is a
     * favourite rather than a deep cut.
     */
    trackLiked?: true;
}

/**
 * A period a draw may be narrowed to, inclusive, as four-digit years.
 *
 * The same shape `StationLineup.era` and `SetInputs.era` carry, so the range an operator typed is
 * one object all the way from the console form to the SQL rather than a pair of loose numbers that
 * three signatures each spell differently.
 */
export interface EraWindow {
    from?: number;
    to?: number;
}

/**
 * The period predicate, as one expression both callers share.
 *
 * **A null year passes both bounds**, which is the decision the whole feature rests on and the
 * reason this is a helper rather than two inline comparisons: it is the thing easiest to get wrong,
 * and getting it wrong in one of the two places would make a record eligible for the draw and
 * ineligible at the resolver, which reads from the outside as a refill that silently runs short.
 *
 * It is the opposite call to `clean-only` in {@link CandidatesRepository.sample} beside it, and
 * deliberately: an advisory is a content policy where silence must not read as consent, and a period
 * is programming, where dropping a record the station owns for want of a tag costs the hour. Which
 * of the two year columns answers is {@link releasedYear}'s decision, shared with the other two
 * period surfaces because a record eligible for one and not the others is a refill that silently
 * runs short.
 */
const withinEra = (era: EraWindow) => {
    const released = releasedYear;
    const bounds = [
        ...(era.from === undefined ? [] : [sql`${released} >= ${era.from}`]),
        ...(era.to === undefined ? [] : [sql`${released} <= ${era.to}`]),
    ];

    return sql<boolean>`(${released} is null or (${sql.join(bounds, sql` and `)}))`;
};

/** The catalog row a named record lands on, as {@link CandidatesRepository.findManyByName} answers it. */
export interface NamedMatch {
    trackId: string;
    title: string;
    artist: string;
    /** The year the period is judged by (`releasedYear`). Absent when neither the track nor its album has one. */
    year?: number;
}

/** The key {@link CandidatesRepository.findManyByName} answers under, for a title and a lead artist. */
export const namedRecordKey = (title: string, artist: string): string => `${normalizeKey(artist)}\u0000${normalizeKey(title)}`;

/** Whether a window actually bounds anything. Neither end set is no period at all. */
export const bindsAnything = (era: EraWindow | undefined): era is EraWindow => era !== undefined && (era.from !== undefined || era.to !== undefined);

/**
 * {@link withinEra} in memory, for a pick that has already been resolved to a catalog row.
 *
 * The same rule said twice, in two languages, because the two places it is applied genuinely cannot
 * share an expression: one narrows a draw in SQL and one judges a batch of picks a model named. They
 * have to AGREE, though — a record eligible for the draw and ineligible at the resolver is a refill
 * that silently runs short — so they are kept beside each other, and the one thing to check when
 * either changes is that an undefined year still passes both.
 */
export const withinPeriod = (year: number | undefined, era: EraWindow): boolean => {
    if (year === undefined) return true;

    return (era.from === undefined || year >= era.from) && (era.to === undefined || year <= era.to);
};

/**
 * What one draw must leave out beyond what {@link CandidatesRepository.sample} always does, for a
 * caller drawing again round what a never-play rule refused.
 */
export interface SampleExclusions {
    /**
     * Genres or tags a never-play rule in force refuses, matched in SQL ONLY where the tag is the
     * value itself, ignoring case and surrounding space.
     *
     * Deliberately narrower than the rule. `genre.match.ts` compares WORDS after the catalog's own
     * `normalizeKey` (accents, punctuation, `&` read as `and`), and a SQL copy of that fold would be a
     * second matcher that can drift from the first; in this, the exclude direction, a drift is a
     * silent over-block (Ideas #22). Equality up to case is the one test that is provably a subset of
     * what the matcher refuses: two tags equal here fold to the same words there. So this only spares
     * the draw the common case, a record tagged exactly what the rule names; a refinement (`Punk Rock`
     * under `Punk`) still arrives, and the caller's precise pass refuses it.
     */
    refusedTags?: readonly string[];
    /** Records an earlier draw in the same refill already returned, so drawing again finds new ones. */
    trackIds?: readonly string[];
}

/** A playable copy of a work, in one provider's id space. */
export interface TrackBinding {
    trackId: string;
    pluginId: string;
    externalId: string;
    durationMs?: number;
}

/**
 * How many candidates one sample pulls before the rules thin it out.
 *
 * Generous, because the rules can reject most of a sample: everything inside a
 * three-day repeat window, everything by an artist heard in the last forty
 * minutes, and everything over the per-artist cap. A sample sized to the request
 * comes back short, the lineup runs dry, and the station asks again immediately.
 */
const SAMPLE_MULTIPLIER = 12;
const SAMPLE_CEILING = 500;

/** How many rows one sample asks for, for `count` picks. See {@link SAMPLE_MULTIPLIER}. */
export const sampleSize = (count: number): number => Math.min(SAMPLE_CEILING, Math.max(1, count) * SAMPLE_MULTIPLIER);

/**
 * What the station holds against a record, as {@link CandidatesRepository.standingsFor} answers: the
 * effective rating across the three levels, and whether a suspension is in force. Two fields rather
 * than one number, because a suspension does not touch the rating and must not be mistaken for one.
 */
export interface TrackStanding {
    rating: number;
    suspended: boolean;
}

/**
 * A `deadair.tracks` row's band's main genre, as SQL: the first genre its artist's enrichment lists, by
 * provider id where several have, else the genre the station's model named for a band no provider gave
 * one (`artist_genre_judgements`, 0145). A provider's genre always wins; the judgement only fills a gap.
 */
const mainGenreOfTrack = () => sql<string | null>`coalesce(
    (
        select e.data -> 'genres' ->> 0
        from deadair.artist_enrichment e
        where e.artist_id = deadair.tracks.artist_id
          and jsonb_typeof(e.data -> 'genres') = 'array'
          and coalesce(e.data -> 'genres' ->> 0, '') <> ''
        order by e.provider
        limit 1
    ),
    (select j.genre from deadair.artist_genre_judgements j where j.artist_id = deadair.tracks.artist_id and j.genre is not null)
)`;

@Injectable()
export class CandidatesRepository extends DataRepository {
    /**
     * A random sample of tracks the station could play right now.
     *
     * Three things narrow it, and each one is load-bearing:
     *
     * - **A live binding must exist.** A canonical track with no provider that
     *   still serves it is a work the catalog remembers and the station cannot
     *   play; choosing it produces an item that fails to resolve and a gap.
     * - **Nothing merged away.** A merged row is the same work described twice,
     *   and the loser's metadata is the stale half.
     * - **Nothing disliked**, at track, record or artist level, and no work with a disliked artist
     *   only guesting on it (see `noCreditedDislike`). This is the same
     *   filter `rejectBarred` applies in memory, and it is deliberately in both
     *   places: this one keeps a disliked track out of the sample at all, and that
     *   one catches anything arriving by another route.
     *
     * Under `clean-only` the live-binding test gains one more condition, so a work
     * whose only playable copies are explicit or unmarked is not drawn at all. The
     * two `prefer-` states narrow NOTHING here, which is the same call the repeat
     * window makes: they are satisfied by choosing the right copy in
     * {@link bindingsFor}, and dropping a work from the draw because its preferred
     * version is missing would shrink the pool for a preference that was going to
     * be met by the other copy anyway.
     *
     * An ERA narrows it too, and that is the one thing the deterministic floor honours about what
     * the operator asked for. `CatalogSetGenerator` ignores the brief by design — reading an
     * instruction takes something that can read, and approximating one would make the thing that
     * cannot fail depend on how well a guess landed — and a year range is not a guess. So a station
     * asked for a decade keeps playing one with no model configured at all, which is what makes the
     * period a column rather than words in the brief. See {@link withinEra} for the null rule.
     *
     * `order by random()` reads the whole candidate set, which is honest at the
     * scale this runs at — a station's library is thousands of rows, and this runs
     * once per refill in a background job, not per request.
     *
     * A LENGTH bound narrows the same `exists` subquery the live-binding test already runs, on the
     * same column {@link bindingsFor} reads its own `durationMs` from, so the draw and the
     * resolver's later judgement of a chosen binding agree on the same fact rather than two callers
     * reading two different columns. A copy with no measured duration is never excluded by it: see
     * `track.length.ts`.
     */
    async sample(
        count: number,
        policy: AdvisoryPolicy = ADVISORY_DEFAULT,
        era?: EraWindow,
        bounds?: TrackLengthBounds,
        /**
         * Draw only records tagged with something CONTAINING one of these, for a genre steer.
         *
         * Loose on purpose, and safe only because it is a positive draw: what comes back is then
         * matched precisely (`genre.match.ts`) before anything leans on it, and a record this lets
         * through that does not really match is simply drawn at its ordinary weight. Never a filter
         * for a never-play rule, where loose would block what nobody asked to (Ideas #22).
         */
        taggedLike?: readonly string[],
        /** What else to leave out, for a draw made round a never-play rule. See {@link SampleExclusions}. */
        exclude?: SampleExclusions,
    ): Promise<CandidateTrack[]> {
        const limit = sampleSize(count);
        const refused = [...new Set((exclude?.refusedTags ?? []).map(tag => tag.trim().toLowerCase()).filter(tag => tag !== ''))];
        const drawn = exclude?.trackIds ?? [];

        const rows = await this.playable(policy, era, bounds)
            .$if(taggedLike !== undefined && taggedLike.length > 0, qb => qb.where(taggedLikeAny(taggedLike!)))
            .$if(refused.length > 0, qb => qb.where(sql<boolean>`not ${taggedExactly(refused)}`))
            .$if(drawn.length > 0, qb => qb.where('deadair.tracks.id', 'not in', [...drawn]))
            .orderBy(sql`random()`)
            .limit(limit)
            .execute();

        // `== null` deliberately: the runtime driver hands back `undefined` for SQL NULL while the
        // generated types say `null`. See the note in CLAUDE.md.
        return rows.map(toCandidate);
    }

    /**
     * The tracks the station could play right now, before anything narrows them further: a live
     * binding (positively clean under `clean-only`, inside the length bounds), nothing merged away,
     * nothing disliked or suspended at any level, and inside the period. The shape {@link sample} and
     * {@link byArtists} both draw from, so the two cannot disagree about what is playable.
     */
    private playable(policy: AdvisoryPolicy, era: EraWindow | undefined, bounds: TrackLengthBounds | undefined) {
        return (
            this.db
                .selectFrom('deadair.tracks')
                .innerJoin('deadair.artists', 'deadair.artists.id', 'deadair.tracks.artistId')
                .leftJoin('deadair.albums', 'deadair.albums.id', 'deadair.tracks.albumId')
                .select([
                    'deadair.tracks.id as trackId',
                    'deadair.tracks.title',
                    'deadair.artists.name as artist',
                    'deadair.tracks.artists as credit',
                    'deadair.albums.name as album',
                    'deadair.artists.rating as artistRating',
                    'deadair.tracks.rating as trackRating',
                    'deadair.tracks.albumId',
                    'deadair.tracks.trackNumber',
                    'deadair.tracks.year',
                ])
                // One number for "how does the station feel about this", across all three levels.
                .select(effectiveRating().as('rating'))
                .where('deadair.tracks.mergedIntoId', 'is', null)
                .where(eb =>
                    eb.exists(
                        eb
                            .selectFrom('deadair.trackSources')
                            .select('deadair.trackSources.id')
                            .whereRef('deadair.trackSources.trackId', '=', 'deadair.tracks.id')
                            .where('deadair.trackSources.missingAt', 'is', null)
                            // A POSITIVE 'clean'. Null is "the provider did not say", never consent.
                            .$if(demandsClean(policy), qb => qb.where('deadair.trackSources.advisory', '=', 'clean'))
                            // Unmeasured passes: `duration_ms is null` beside the bound rather than instead
                            // of it, so a copy nothing has measured is never excluded for a fact nobody
                            // reported. See `track.length.ts`.
                            .$if(bounds?.minMs !== undefined, qb =>
                                qb.where(inner =>
                                    inner.or([
                                        inner('deadair.trackSources.durationMs', 'is', null),
                                        inner('deadair.trackSources.durationMs', '>=', bounds!.minMs!),
                                    ]),
                                ),
                            )
                            .$if(bounds?.maxMs !== undefined, qb =>
                                qb.where(inner =>
                                    inner.or([
                                        inner('deadair.trackSources.durationMs', 'is', null),
                                        inner('deadair.trackSources.durationMs', '<=', bounds!.maxMs!),
                                    ]),
                                ),
                            ),
                    ),
                )
                .where('deadair.tracks.rating', '<>', -1)
                .where('deadair.artists.rating', '<>', -1)
                .where(eb => eb.or([eb('deadair.albums.rating', 'is', null), eb('deadair.albums.rating', '<>', -1)]))
                .where(eb => noCreditedDislike(eb))
                // A suspension keeps it out of the draw exactly as a dislike does, until it lapses.
                .where(notSuspendedNow(sql.ref('deadair.tracks.id')))
                .$if(bindsAnything(era), qb => qb.where(withinEra(era!)))
        );
    }

    /**
     * Every record the station could play right now by these artists, for a shortlist built over a
     * brief's acts and their neighbours (`Shortlist`).
     *
     * The same narrowing {@link sample} draws from, and no draw: a shortlist wants all of an act's
     * playable records so it can screen them and choose the freshest, and a brief's acts hold a few
     * hundred between them. Each act's own rows are in a random order, and the read takes one from
     * every act, then a second from every act, so `limit` costs every act its tail and never costs the late
     * alphabet its place: a show's artist lists hold enough acts to reach it.
     */
    async byArtists(
        artistKeys: readonly string[],
        limit: number,
        policy: AdvisoryPolicy = ADVISORY_DEFAULT,
        era?: EraWindow,
        bounds?: TrackLengthBounds,
    ): Promise<CandidateTrack[]> {
        if (artistKeys.length === 0) return [];

        const rows = await this.playable(policy, era, bounds)
            .where('deadair.artists.artistKey', 'in', [...artistKeys])
            .orderBy(sql`row_number() over (partition by ${sql.ref('deadair.artists.artistKey')} order by random())`)
            .limit(limit)
            .execute();
        return rows.map(toCandidate);
    }

    /**
     * Which of these albums the operator has shown they like: the album itself liked, or any live
     * record on it liked.
     *
     * Likes only, and never what aired, on #37's argument against ranking by play counts: an album
     * the station has played a lot is not one the operator asked for more of. What the deep-cut lean
     * reads (`rediscover.ts`), over the albums one refill sampled, so the `in` list is a few hundred
     * ids at most and `tracks_album_idx` (0082) serves the `exists`.
     */
    async albumsWithLikes(albumIds: readonly string[]): Promise<Set<string>> {
        const ids = [...new Set(albumIds)];
        if (ids.length === 0) return new Set();

        const rows = await this.db
            .selectFrom('deadair.albums')
            .select('deadair.albums.id')
            .where('deadair.albums.id', 'in', ids)
            .where(eb =>
                eb.or([
                    eb('deadair.albums.rating', '=', 1),
                    eb.exists(
                        eb
                            .selectFrom('deadair.tracks')
                            .select('deadair.tracks.id')
                            .whereRef('deadair.tracks.albumId', '=', 'deadair.albums.id')
                            .where('deadair.tracks.mergedIntoId', 'is', null)
                            .where('deadair.tracks.rating', '=', 1),
                    ),
                ]),
            )
            .execute();

        return new Set(rows.map(row => row.id));
    }

    /**
     * Which of these acts the library knows as an act of its own: a `deadair.artists` row with that
     * key, not merged into another. For spacing alone (see `knownActsOf`), and asked only about the
     * acts inside joined credits, so a refill with none asks nothing. The index on `artist_key`
     * answers it.
     */
    async knownActs(acts: readonly string[]): Promise<Set<string>> {
        if (acts.length === 0) return new Set();

        const rows = await this.db
            .selectFrom('deadair.artists')
            .select('artistKey')
            .where('artistKey', 'in', [...acts])
            .where('mergedIntoId', 'is', null)
            .execute();

        return new Set(rows.map(row => row.artistKey));
    }

    /**
     * How the station feels about a batch of works it did not draw itself, and whether any of them is
     * suspended right now.
     *
     * The same {@link effectiveRating} {@link sample} computes, asked of ids rather than
     * produced alongside a random draw. It exists because a pick can arrive from a generator that
     * never touched this repository — a model naming a record — and `rejectBarred` has to be able
     * to judge it anyway. A dislike is an instruction rather than a preference, so the one thing
     * that must never depend on WHICH generator chose a track is whether the operator forbade it.
     *
     * A track with no row answers with nothing rather than `0`. "The catalog has no opinion" and
     * "the catalog has never heard of it" are different facts, and only the caller knows which of
     * them is a reason to drop the pick.
     */
    async standingsFor(trackIds: readonly string[]): Promise<Map<string, TrackStanding>> {
        const standings = new Map<string, TrackStanding>();
        if (trackIds.length === 0) return standings;

        const rows = await this.db
            .selectFrom('deadair.tracks')
            .innerJoin('deadair.artists', 'deadair.artists.id', 'deadair.tracks.artistId')
            .leftJoin('deadair.albums', 'deadair.albums.id', 'deadair.tracks.albumId')
            .select('deadair.tracks.id as trackId')
            .select(effectiveRating().as('rating'))
            .select(suspendedNow(sql.ref('deadair.tracks.id')).as('suspended'))
            .where('deadair.tracks.id', 'in', [...trackIds])
            .execute();

        for (const row of rows) standings.set(row.trackId, { rating: Number(row.rating), suspended: row.suspended === true });
        return standings;
    }

    /**
     * Every genre a batch of works is tagged with, at the track and at its artist, for the
     * never-play rules to judge.
     *
     * The one place that union is written for the pick path, and the same two arrays `taggedWith`
     * reads for a search: `track_enrichment.data -> 'genres'` and `artist_enrichment.data -> 'genres'`,
     * one row per provider, each guarded by `jsonb_typeof` because a plugin wrote it. Both levels
     * count, because a tag on the artist is how a style reaches a record nobody tagged one by one,
     * which on most libraries is most of them. Never the promoted `tracks.genre` scalar: it is the
     * first of these arrays, and the array is the data (Ideas #22).
     *
     * A track with no tags answers with nothing, which a `genre` or `tag` rule reads as "falls under no rule".
     */
    async tagsFor(trackIds: readonly string[]): Promise<Map<string, string[]>> {
        const tags = new Map<string, string[]>();
        if (trackIds.length === 0) return tags;

        const genres = (table: string, column: string, id: string) => sql`
            select jsonb_array_elements_text(
                case when jsonb_typeof(e.data -> 'genres') = 'array' then e.data -> 'genres' else '[]'::jsonb end
            ) as tag
            from deadair.${sql.raw(table)} e
            where e.${sql.raw(column)} = deadair.tracks.${sql.raw(id)}
        `;

        const rows = await this.db
            .selectFrom('deadair.tracks')
            .select('deadair.tracks.id as trackId')
            .select(
                sql<string[] | null>`array(
                    select distinct tag from (
                        ${genres('track_enrichment', 'track_id', 'id')}
                        union all
                        ${genres('artist_enrichment', 'artist_id', 'artist_id')}
                    ) tagged
                    where tag <> ''
                )`.as('tags'),
            )
            .where('deadair.tracks.id', 'in', [...trackIds])
            .execute();

        for (const row of rows) if (row.tags != null && row.tags.length > 0) tags.set(row.trackId, row.tags);
        return tags;
    }

    /**
     * Each record's band's MAIN genre: the first genre its artist's enrichment lists, for a show's mix
     * flow to split and count by.
     *
     * The artist's rather than the record's, and the first rather than any, because "is this black metal"
     * asked of every tag answers yes for Mercyful Fate and Behemoth, whose second tags say so, and a
     * limit on black metal would then count most of a metal show. Last.fm lists an artist's tags by
     * weight, so the first is what most listeners call the band; it is the one provider writing ordered
     * artist genres on the live station (3618 of 4205 artists). Where several providers have, the first
     * by provider id answers, so the answer does not change from one read to the next.
     *
     * A record whose artist has no genres answers with nothing, which a genre split reads as matching no
     * branch.
     */
    async mainGenresFor(trackIds: readonly string[]): Promise<Map<string, string>> {
        const genres = new Map<string, string>();
        if (trackIds.length === 0) return genres;

        const rows = await this.db
            .selectFrom('deadair.tracks')
            .select('deadair.tracks.id as trackId')
            .select(mainGenreOfTrack().as('genre'))
            .where('deadair.tracks.id', 'in', [...trackIds])
            .execute();

        for (const row of rows) if (row.genre != null) genres.set(row.trackId, row.genre);
        return genres;
    }

    /**
     * A random handful of library records whose band's main genre contains one of `genres`, for a
     * show's mix flow that requires one (`MixRequireSetGenerator`).
     *
     * Loose on purpose, a word anywhere in the main genre, because the caller matches what comes back
     * with `refinesGenre`, which a SQL copy of would be a second matcher; a loose positive draw is safe
     * where a loose exclusion is not. The main genre is {@link mainGenresFor}'s, the first its artist's
     * enrichment lists. Whether a record can air is the resolver's to judge.
     */
    async sampleByMainGenre(genres: readonly string[], limit: number): Promise<{ trackId: string; title: string; artist: string; genre: string }[]> {
        const words = genres.map(genre => genre.trim()).filter(genre => genre.length > 0);
        if (words.length === 0 || limit <= 0) return [];

        const mainGenre = mainGenreOfTrack();
        const rows = await this.db
            .selectFrom('deadair.tracks')
            .innerJoin('deadair.artists', 'deadair.artists.id', 'deadair.tracks.artistId')
            .select(['deadair.tracks.id as trackId', 'deadair.tracks.title', 'deadair.artists.name as artist'])
            .select(mainGenre.as('genre'))
            .where(mainGenre, 'ilike', sql<string>`any(${sql.val(words.map(word => `%${word.replace(/[%_\\]/g, '')}%`))}::text[])`)
            .orderBy(sql`random()`)
            .limit(Math.floor(limit))
            .execute();

        return rows.flatMap(row => (row.genre == null ? [] : [{ trackId: row.trackId, title: row.title, artist: row.artist, genre: row.genre }]));
    }

    /**
     * The library's commonest main genres and how many bands have each, for drafting a show's mix flow
     * (`MixDraftService`): told these, the model names a genre the station's own tags will match rather
     * than a synonym nothing matches. A band's main genre is {@link mainGenresFor}'s, read per artist.
     */
    async commonMainGenres(limit: number): Promise<{ genre: string; bands: number }[]> {
        if (limit <= 0) return [];
        const rows = await sql<{ genre: string; bands: string | number }>`
            with genres as (
                select lower(coalesce(
                    (
                        select e.data -> 'genres' ->> 0
                        from deadair.artist_enrichment e
                        where e.artist_id = a.id
                          and jsonb_typeof(e.data -> 'genres') = 'array'
                          and coalesce(e.data -> 'genres' ->> 0, '') <> ''
                        order by e.provider
                        limit 1
                    ),
                    (select j.genre from deadair.artist_genre_judgements j where j.artist_id = a.id and j.genre is not null)
                )) as genre
                from deadair.artists a
            )
            select genre, count(*) as bands
            from genres
            where genre is not null and genre <> ''
            group by genre
            order by count(*) desc, genre
            limit ${Math.floor(limit)}
        `.execute(this.db);
        return rows.rows.map(row => ({ genre: row.genre, bands: Number(row.bands) }));
    }

    /**
     * A batch of records' titles and their albums' names, for a `version` never-play rule
     * (`live.version.ts`), which reads the version markers a provider wrote there, and a `holiday` rule
     * (`holiday.match.ts`), which reads whether they name the holiday. A record with no
     * album answers with its title alone.
     */
    async namesFor(trackIds: readonly string[]): Promise<Map<string, { title: string; album?: string }>> {
        const names = new Map<string, { title: string; album?: string }>();
        if (trackIds.length === 0) return names;

        const rows = await this.db
            .selectFrom('deadair.tracks')
            .leftJoin('deadair.albums', 'deadair.albums.id', 'deadair.tracks.albumId')
            .select(['deadair.tracks.id as trackId', 'deadair.tracks.title', 'deadair.albums.name as album'])
            .where('deadair.tracks.id', 'in', [...trackIds])
            .execute();

        // `== null` for the rule in `apps/api/CLAUDE.md`: a NULL reads back as `undefined`.
        for (const row of rows) names.set(row.trackId, { title: row.title, ...(row.album == null ? {} : { album: row.album }) });
        return names;
    }

    /**
     * Which of these album titles the catalog holds under at least `artists` different artists, as
     * `name_key`s, which is the one trace a various-artists release leaves: an album row belongs to
     * the lead of the track that created it. See `collection.album.ts`.
     *
     * Asked once per break about at most two titles. `albums_artist_name_key_idx` leads on the artist,
     * so this reads the albums table, which is a few thousand short rows.
     */
    async albumTitlesAcrossArtists(names: readonly string[], artists: number): Promise<Set<string>> {
        const keys = [...new Set(names.map(normalizeKey))];
        if (keys.length === 0) return new Set();

        const rows = await this.db
            .selectFrom('deadair.albums')
            .innerJoin('deadair.artists', 'deadair.artists.id', 'deadair.albums.artistId')
            .select('deadair.albums.nameKey')
            .where('deadair.albums.nameKey', 'in', keys)
            .where('deadair.albums.mergedIntoId', 'is', null)
            .groupBy('deadair.albums.nameKey')
            // A merged artist still holds its old album rows, and is one artist with its survivor.
            .having(sql<number>`count(distinct coalesce(deadair.artists.merged_into_id, deadair.artists.id))`, '>=', artists)
            .execute();

        return new Set(rows.map(row => row.nameKey));
    }

    /**
     * When a batch of works was first released, as far as this catalog knows.
     *
     * {@link standingsFor}'s sibling, and it exists for the same reason: a pick can arrive from a
     * generator that never touched this repository, and the period a broadcast was asked for has to
     * be true of every pick whatever named it.
     *
     * Which of the two year columns answers is {@link releasedYear}'s decision — the EARLIER claim,
     * because a record is dated by whichever release it was first seen through and a reissue is the
     * later one. The draw and `search_music` read the same expression, since a record eligible for
     * one and not the others is a refill that silently runs short.
     *
     * **A track with no year answers with nothing rather than a number**, and that distinction is
     * the whole point. "The catalog has no year for this" and "this record is from 1900" are
     * different facts, and only the caller knows that the first one means the pick is eligible for
     * any period.
     */
    async yearsFor(trackIds: readonly string[]): Promise<Map<string, number>> {
        const years = new Map<string, number>();
        if (trackIds.length === 0) return years;

        const rows = await this.db
            .selectFrom('deadair.tracks')
            .leftJoin('deadair.albums', 'deadair.albums.id', 'deadair.tracks.albumId')
            .select('deadair.tracks.id as trackId')
            .select(releasedYear.as('year'))
            .where('deadair.tracks.id', 'in', [...trackIds])
            .execute();

        // `== null` deliberately: the runtime driver hands back `undefined` for SQL NULL while the
        // generated types say `null`, so a `=== null` test here is always false and every undated
        // record would arrive as `NaN`. See the note in CLAUDE.md.
        for (const row of rows) if (row.year != null) years.set(row.trackId, Number(row.year));
        return years;
    }

    /**
     * The playable copies of a batch of works, best first.
     *
     * "Best" is: a binding the provider still offers, then the station's advisory
     * policy, then the operator's own order of preference. A row carrying
     * `missing_at` is excluded outright rather than ranked last — the provider has
     * said it no longer has it, and handing that to the player is a gap. Under
     * `clean-only` a row that is not positively `clean` is excluded the same way,
     * and a work left with no rows at all simply gets no binding, which the caller
     * already treats as "nothing can play this".
     *
     * ## The advisory outranks the provider preference, and that order matters
     *
     * This is the decision here that is easiest to get backwards and has no symptom
     * when it is. The policy is a rule about CONTENT and the provider list is a
     * preference about DELIVERY — which machine the bytes come from — so content
     * wins and delivery breaks the tie. Ranked the other way, a station set to
     * `prefer-clean` whose clean copy sits on the second-choice provider is handed
     * the explicit one from the first, and nothing anywhere says why a station that
     * was told to keep it clean is not.
     *
     * ## A provider that cannot deliver is excluded, not ranked last
     *
     * `deliverable` names the plugins that can actually be asked for audio. A binding whose plugin
     * cannot is dropped outright, for exactly the reason a row carrying `missing_at` is: handing it to
     * the player is a gap. Excluding it lets the work fall back to another provider's copy if it has
     * one, and otherwise leaves it with no binding — which every caller already treats as "nothing can
     * play this" and acts on BEFORE air, rather than as an item that is skipped during it.
     *
     * This began to matter when the first browsable-but-not-playable provider arrived. The SDK has
     * always blessed one ("a provider that can be searched but whose audio deadair cannot get at is a
     * legitimate thing to be"), but until one existed every binding belonged to a plugin that could be
     * asked for a URL, and this ranked on advisory and preference alone. With one in the catalog and
     * the operator's preference naming it first, it won the tie and the record was skipped at air time
     * with a fetch failure for a reason — by design, no audio — that nothing reported as such.
     *
     * @param preference - Plugin ids in the operator's order. Anything unlisted
     *   sorts after everything listed, so an unconfigured station still gets a
     *   deterministic answer rather than a random one.
     * @param deliverable - Plugin ids that can produce audio, or `undefined` to
     *   ask nothing of the question. `undefined` and not an empty set: see
     *   `streamCapableIds`, whose whole job is to keep a registry that has not
     *   loaded from reading as a station where nothing can play.
     * @param policy - The station's advisory policy. Defaults to `prefer-explicit`,
     *   which is the closest this type has to "no opinion" — that is what a caller
     *   asking whether a record is still AVAILABLE rather than which copy to
     *   programme should pass. See `DirectorService.toPlayerItems`.
     */
    async bindingsFor(
        trackIds: readonly string[],
        preference: readonly string[] = [],
        policy: AdvisoryPolicy = ADVISORY_DEFAULT,
        deliverable?: ReadonlySet<string>,
    ): Promise<Map<string, TrackBinding>> {
        const best = new Map<string, TrackBinding>();
        if (trackIds.length === 0) return best;

        const rows = await this.db
            .selectFrom('deadair.trackSources')
            .select(['trackId', 'pluginId', 'externalId', 'durationMs', 'lastSeenAt', 'advisory'])
            .where('trackId', 'in', [...trackIds])
            .where('missingAt', 'is', null)
            // A POSITIVE 'clean'. Null is "the provider did not say", never consent.
            .$if(demandsClean(policy), qb => qb.where('advisory', '=', 'clean'))
            .execute();

        const rank = (pluginId: string): number => {
            const index = preference.indexOf(pluginId);
            return index < 0 ? preference.length : index;
        };
        // Advisory first, provider second. See the note above; the tuple is compared in this
        // order and reversing the two is the whole of that mistake.
        const better = (candidate: (typeof rows)[number], incumbent: (typeof rows)[number]): boolean => {
            const byAdvisory = advisoryRank(policy, candidate.advisory) - advisoryRank(policy, incumbent.advisory);
            if (byAdvisory !== 0) return byAdvisory < 0;
            return rank(candidate.pluginId) < rank(incumbent.pluginId);
        };

        // Ranked in memory rather than in SQL: the order depends on an array the operator
        // supplies, and a CASE built from it would have to be assembled per call anyway for a
        // list this short.
        const chosen = new Map<string, (typeof rows)[number]>();
        for (const row of rows) {
            // Before any ranking: a provider that cannot be asked for audio is not a candidate to
            // deliver it, whatever the operator's preference says.
            if (deliverable !== undefined && !deliverable.has(row.pluginId)) continue;

            const current = chosen.get(row.trackId);
            if (current && !better(row, current)) continue;
            chosen.set(row.trackId, row);
        }

        for (const row of chosen.values()) {
            best.set(row.trackId, {
                trackId: row.trackId,
                pluginId: row.pluginId,
                externalId: row.externalId,
                ...(row.durationMs == null ? {} : { durationMs: row.durationMs }),
            });
        }
        return best;
    }

    /**
     * The canonical track behind a title and an artist NAME, for a pick that
     * arrived without an id.
     *
     * The fuzzy rung of the catalog's own resolution ladder, reused: both sides
     * are normalized with `normalizeKey`, so "Beyoncé" matches "Beyonce". Nothing
     * looser than that — this decides what the station airs, and a near-miss here
     * plays the wrong record rather than failing visibly.
     *
     * Returns nothing for a title that normalizes to empty, which would otherwise
     * match every untitled track by the artist.
     *
     * Answers with the CANONICAL title and lead artist alongside the id, rather than only the
     * id. The caller keys the pick for the rotation rules, and keying it off the strings that
     * were searched WITH instead of the row that was found makes those keys disagree with the
     * ones `play_history` is written from — the pick says "Yeah!" by "Usher" and the row says
     * "Yeah! (feat. Lil Jon & Ludacris)". Both sides of a repeat window have to come off the
     * same row for the window to mean anything.
     */
    async findByName(title: string, artist: string): Promise<{ trackId: string; title: string; artist: string } | undefined> {
        const titleKey = normalizeKey(title);
        const artistKey = normalizeKey(artist);
        if (!titleKey || !artistKey) return undefined;

        const row = await this.db
            .selectFrom('deadair.tracks')
            .innerJoin('deadair.artists', 'deadair.artists.id', 'deadair.tracks.artistId')
            .select(['deadair.tracks.id as trackId', 'deadair.tracks.title', 'deadair.artists.name as artist'])
            .where('deadair.tracks.titleKey', '=', titleKey)
            .where('deadair.artists.artistKey', '=', artistKey)
            .where('deadair.tracks.mergedIntoId', 'is', null)
            // Oldest wins when a title has several rows (an album cut and a single edit),
            // so the choice is at least stable between runs.
            .orderBy('deadair.tracks.createdAt', 'asc')
            .executeTakeFirst();

        return row;
    }

    /**
     * {@link findByName} for a batch of named records at once, with each match's release year.
     *
     * The same match, deliberately: exact normalized title and lead artist, oldest row first. That
     * is the row `PickResolver.identify` will land a name-only pick on, so it is the row whose year
     * the period is judged by. Answering anything else here would let a record through as dated
     * one way and drop it at the resolver as dated another, which is how a refill on an '80s show
     * named twenty-four records and kept three (2026-11-11): a similarity source named "Billie
     * Jean" with no year, it passed every check that came before the resolver, and the only copy
     * the catalog holds is dated 2008.
     *
     * Keyed by {@link namedRecordKey}. A record the catalog does not hold is absent, and a match
     * with no year anywhere carries none.
     */
    async findManyByName(records: readonly { title: string; artist: string }[]): Promise<Map<string, NamedMatch>> {
        const matches = new Map<string, NamedMatch>();
        const wanted = new Set<string>();
        const titleKeys = new Set<string>();
        const artistKeys = new Set<string>();
        for (const record of records) {
            const titleKey = normalizeKey(record.title);
            const artistKey = normalizeKey(record.artist);
            if (!titleKey || !artistKey) continue;
            wanted.add(`${artistKey}\u0000${titleKey}`);
            titleKeys.add(titleKey);
            artistKeys.add(artistKey);
        }
        if (wanted.size === 0) return matches;

        const rows = await this.db
            .selectFrom('deadair.tracks')
            .innerJoin('deadair.artists', 'deadair.artists.id', 'deadair.tracks.artistId')
            .leftJoin('deadair.albums', 'deadair.albums.id', 'deadair.tracks.albumId')
            .select([
                'deadair.tracks.id as trackId',
                'deadair.tracks.title',
                'deadair.tracks.titleKey',
                'deadair.artists.name as artist',
                'deadair.artists.artistKey',
            ])
            .select(releasedYear.as('year'))
            .where('deadair.tracks.titleKey', 'in', [...titleKeys])
            .where('deadair.artists.artistKey', 'in', [...artistKeys])
            .where('deadair.tracks.mergedIntoId', 'is', null)
            .orderBy('deadair.tracks.createdAt', 'asc')
            .execute();

        for (const row of rows) {
            const key = `${row.artistKey}\u0000${row.titleKey}`;
            // Oldest first, so the first row seen for a pair is the one `findByName` answers.
            if (!wanted.has(key) || matches.has(key)) continue;
            matches.set(key, {
                trackId: row.trackId,
                title: row.title,
                artist: row.artist,
                // `== null`: the driver answers `undefined` for SQL NULL. See the note in CLAUDE.md.
                ...(row.year == null ? {} : { year: Number(row.year) }),
            });
        }
        return matches;
    }

    /**
     * One catalog row's own title and lead artist, in the shape {@link findByName} answers.
     *
     * For `PickResolver.discover`, when an ingest attached a provider's copy to a work the catalog
     * already held: the row keeps its own title, which is what `play_history` is written with, and
     * the provider's spelling of it ("Detroit Rock City - Edit" against "Detroit Rock City") is a
     * song no window has ever seen.
     */
    async findById(trackId: string): Promise<{ trackId: string; title: string; artist: string } | undefined> {
        return this.db
            .selectFrom('deadair.tracks')
            .innerJoin('deadair.artists', 'deadair.artists.id', 'deadair.tracks.artistId')
            .select(['deadair.tracks.id as trackId', 'deadair.tracks.title', 'deadair.artists.name as artist'])
            .where('deadair.tracks.id', '=', trackId)
            .where('deadair.tracks.mergedIntoId', 'is', null)
            .executeTakeFirst();
    }
}

/**
 * Whether a record, or its artist, carries a genre tag containing any of these, case-blind. The loose
 * half of a genre steer's draw; see `sample`'s `taggedLike`.
 */
function taggedLikeAny(genres: readonly string[]) {
    const patterns = genres.map(genre => `%${genre.replace(/[\\%_]/g, character => `\\${character}`)}%`);
    const tagged = (table: string, column: string, id: string) => sql`
        select 1
        from deadair.${sql.raw(table)} e
        cross join lateral jsonb_array_elements_text(
            case when jsonb_typeof(e.data -> 'genres') = 'array' then e.data -> 'genres' else '[]'::jsonb end
        ) tag
        where e.${sql.raw(column)} = deadair.tracks.${sql.raw(id)} and tag ilike any (${patterns})
    `;
    return sql<boolean>`exists (
        ${tagged('track_enrichment', 'track_id', 'id')}
        union all
        ${tagged('artist_enrichment', 'artist_id', 'artist_id')}
    )`;
}

/**
 * Whether a record, or its artist, carries a genre tag that IS one of these, once trimmed and
 * lower-cased. `values` arrive folded the same way. The safe SQL half of a never-play rule; see
 * {@link SampleExclusions.refusedTags} for why it is equality and nothing looser.
 */
function taggedExactly(values: readonly string[]) {
    const tagged = (table: string, column: string, id: string) => sql`
        select 1
        from deadair.${sql.raw(table)} e
        cross join lateral jsonb_array_elements_text(
            case when jsonb_typeof(e.data -> 'genres') = 'array' then e.data -> 'genres' else '[]'::jsonb end
        ) tag
        where e.${sql.raw(column)} = deadair.tracks.${sql.raw(id)} and lower(btrim(tag)) = any (${[...values]})
    `;
    return sql<boolean>`exists (
        ${tagged('track_enrichment', 'track_id', 'id')}
        union all
        ${tagged('artist_enrichment', 'artist_id', 'artist_id')}
    )`;
}

/** One row of {@link CandidatesRepository.playable} as a {@link CandidateTrack}, dropping what is absent. */
function toCandidate(row: {
    trackId: string;
    title: string;
    artist: string;
    credit: string;
    rating: unknown;
    album: string | null;
    artistRating: unknown;
    trackRating: unknown;
    albumId: string | null;
    trackNumber: number | null;
    year: number | null;
}): CandidateTrack {
    return {
        trackId: row.trackId,
        title: row.title,
        artist: row.artist,
        credit: row.credit,
        rating: Number(row.rating),
        // `== null` because the driver hands back `undefined` for a null column: see `apps/api/CLAUDE.md`.
        ...(row.album == null ? {} : { album: row.album }),
        ...(Number(row.artistRating) === 1 ? { artistLiked: true as const } : {}),
        ...(Number(row.trackRating) === 1 ? { trackLiked: true as const } : {}),
        ...(row.albumId == null ? {} : { albumId: row.albumId }),
        ...(row.trackNumber == null ? {} : { trackNumber: Number(row.trackNumber) }),
        ...(row.year == null ? {} : { year: Number(row.year) }),
    };
}
