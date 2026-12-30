import { Injectable } from 'injectkit';
import { Kysely, sql } from 'kysely';
import { Logger } from '@maroonedsoftware/logger';
import type { ProviderTrack } from '@deadair/plugin-sdk';
import { DataRepository } from '../../data/data.repository.js';
import { DB } from '../../data/db.js';
import { toJsonb } from '../../data/jsonb.js';
import { inTurns } from '../../shared/in.turns.js';
import { normalizeKey } from '../catalog.keys.js';
import { sweepIsSafe, type SweepOutcome } from './catalog.sweep.guard.js';

/**
 * How far two durations may differ and still be taken for the same recording.
 * Wide enough to absorb a fade trimmed differently between a rip and a
 * streaming master, narrow enough that a radio edit does not match its album
 * version.
 */
const DURATION_TOLERANCE_MS = 3_000;

/**
 * Merge chains are one or two hops in practice. The bound is not a real limit,
 * it is a guarantee that a cycle written by a future merge tool cannot spin a
 * job forever.
 */
const MAX_MERGE_HOPS = 8;

/** How many keys one statement of {@link CatalogResolverRepository.findTracks} asks about. */
const LOOKUPS_A_STATEMENT = 1_000;

/** Canonical tables carrying `merged_into_id`. */
type MergeableTable = 'deadair.artists' | 'deadair.albums' | 'deadair.tracks';

/**
 * How a copy came to be in the catalog, which is the only thing that decides whether the sync's
 * missing sweep may judge it.
 *
 * `sync` is a copy a playlist walk saw and `discovered` is one looked up by name because something
 * chose the record. The distinction exists because the sweep marks whatever a clean walk did not
 * see, and a discovered copy is in no playlist — so without it the first sync after a discovery
 * benches the record. See `markMissingTrackSources` and the column comment in `0005_music.sql`.
 */
export type TrackSourceOrigin = 'sync' | 'discovered';

/**
 * A nullable column as it actually arrives.
 *
 * `db.ts` types these `T | null`, but the plugins on the runtime `Kysely`
 * hand back `undefined` for SQL NULL, so a `=== null` test on a read row is
 * always false. Reads below compare with `== null` (or use this type) rather
 * than trusting the generated signature. Writes are unaffected: `null` is what
 * pg wants and what those columns are declared to take.
 */
type Nullable<T> = T | null | undefined;

/** What a resolved track needs, independent of which provider described it. */
export interface TrackIdentity {
    title: string;
    /** Ordered, primary artist first. */
    artists: string[];
    album?: string;
    durationMs?: number;
    isrc?: string;
    artworkUrl?: string;
    /**
     * First release year, when the provider reports one. Four digits; see
     * `ProviderTrack.year` for why it is not a date.
     */
    year?: number;
    /** Where this copy sits on its album, from 1. Only ever read against the album this copy names. */
    trackNumber?: number;
    /** Which disc of that album, from 1. */
    discNumber?: number;
}

/** One record to look for in the library: what it is, and the provider's copy it was read from, if any. */
export interface TrackLookup {
    identity: TrackIdentity;
    origin?: { pluginId: string; externalId: string };
}

/** A canonical row as a lookup lands on it, before its merges are followed. */
interface MergeableRow {
    id: string;
    mergedIntoId: Nullable<string>;
}

/** A canonical track competing to be the match for an incoming item. */
export interface TrackCandidate {
    id: string;
    durationMs: Nullable<number>;
}

/**
 * The bounds a release year has to fall inside to be believed.
 *
 * Wide on purpose: this is a sanity check on a number a plugin handed over, not
 * an opinion about what a station may hold. Recorded music starts well inside
 * the lower bound, and the upper one is where a year stops being a year and
 * starts being a parse that went wrong — the same pair `spotify.mapping.ts`
 * closes an open-ended search range against.
 */
const YEAR_MIN = 1900;
const YEAR_MAX = 2100;

/** A track or disc number worth storing: a whole number the column takes (smallint, from 1), or nothing. */
export function usablePosition(value: number | undefined): number | undefined {
    return typeof value === 'number' && Number.isInteger(value) && value > 0 && value < 1000 ? value : undefined;
}

/**
 * A release year worth storing, or nothing.
 *
 * Guarded rather than trusted because the values arrive from plugin code and
 * three of the ways they go wrong are silent: Subsonic sends `0` for an
 * untagged file, a date parsed with the wrong slice gives a two-digit number,
 * and a `NaN` from a failed `Number()` writes as null in some drivers and
 * throws in others. A year nobody can believe is worse than no year, because a
 * period filter reads the absent one as eligible and the wrong one as proof.
 */
const usableYear = (value: number | undefined): number | undefined => {
    if (value === undefined || !Number.isFinite(value)) return undefined;
    const year = Math.trunc(value);
    return year >= YEAR_MIN && year <= YEAR_MAX ? year : undefined;
};

/**
 * Which of several same-artist, same-title tracks an incoming item is.
 *
 * The ambiguity is real and permanent: an album version and a single edit
 * legitimately share both keys. Duration is the only evidence available at this
 * rung, so the closest match within {@link DURATION_TOLERANCE_MS} wins.
 *
 * Falling back to the first candidate matters more than it looks. The caller
 * orders by age, so "oldest" is a stable answer: the same item resolves to the
 * same row on every run, instead of drifting between duplicates and scattering
 * one recording's bindings across them.
 *
 * Pure, and separate from the query, because this is the judgement call in the
 * whole resolver — the one place a wrong answer silently attaches one track's
 * provider ids to another.
 *
 * @param candidates - Matching tracks, oldest first.
 * @param durationMs - The incoming item's duration, when the provider gave one.
 * @returns The chosen candidate and which evidence chose it, or `undefined` if
 *   there were no candidates at all.
 */
export const chooseTrackCandidate = (
    candidates: readonly TrackCandidate[],
    durationMs: number | undefined,
): { id: string; by: 'only' | 'duration' | 'age' } | undefined => {
    if (candidates.length === 0) return undefined;
    if (candidates.length === 1) return { id: candidates[0]!.id, by: 'only' };

    if (durationMs !== undefined) {
        let closest: TrackCandidate | undefined;
        let closestDelta = Number.POSITIVE_INFINITY;
        for (const candidate of candidates) {
            // `== null` deliberately: a track with no recorded duration reads
            // back as `undefined`, and arithmetic on it would quietly produce
            // NaN comparisons that are false for the wrong reason.
            if (candidate.durationMs == null) continue;
            const delta = Math.abs(candidate.durationMs - durationMs);
            // Strictly less than, so an exact tie keeps the older row and the
            // choice stays stable.
            if (delta <= DURATION_TOLERANCE_MS && delta < closestDelta) {
                closest = candidate;
                closestDelta = delta;
            }
        }
        if (closest) return { id: closest.id, by: 'duration' };
    }

    return { id: candidates[0]!.id, by: 'age' };
};

/**
 * The ingest half of the catalog schema: turning an item some provider
 * described into the canonical row it belongs to, plus the binding that records
 * which provider can serve it.
 *
 * The resolution order is the one stated at the top of `0004_music.sql` — mbid,
 * then the isrc claimed by an existing binding, then the fuzzy `*_key` columns.
 * The mbid rung is skipped here because no music provider hands one out; it is
 * enrichment's to fill, and this must degrade without it rather than wait.
 *
 * Two rules run through everything below:
 *
 * - **Follow merges.** A lookup that lands on a row with `merged_into_id` set
 *   returns the row it points at. Binding to a merged-away row would silently
 *   undo the merge, one ingest at a time.
 * - **Never overwrite what is already known.** Canonical rows are shared across
 *   providers and outlive any of them, so an existing name, image or duration
 *   stands; ingest only fills blanks. Whatever the provider actually said
 *   survives verbatim in `track_sources.raw` either way.
 *
 * Row-level throughout: each method finds or writes one thing. Sequencing them
 * into a complete ingest, and deciding what that sequence commits as, is
 * {@link CatalogResolverService}'s job — which is also why nothing here opens a
 * transaction. A caller already inside one (a request, via
 * `auditContextMiddleware`) composes these directly and inherits it.
 */
@Injectable()
export class CatalogResolverRepository extends DataRepository {
    constructor(
        db: Kysely<DB>,
        private readonly logger: Logger,
    ) {
        super(db);
    }

    /**
     * This repository bound to an open transaction, for a caller that opened one
     * and needs these methods to run inside it.
     *
     * Necessary because the injected `Kysely` is fixed at construction: a job's
     * scope has no ambient transaction to inherit (unlike a request's, which
     * `auditContextMiddleware` overrides), so the only way in is to hand the
     * transaction over explicitly.
     */
    withTransaction(trx: Kysely<DB>): CatalogResolverRepository {
        return new CatalogResolverRepository(trx, this.logger);
    }

    /**
     * The canonical artist for a name, created if this is the first sighting.
     *
     * The name is written once and never rewritten: providers disagree about
     * capitalization and accents ("BEYONCE", "Beyoncé"), and letting each sync
     * restate its own spelling would make the display name flip with whichever
     * provider ran last.
     */
    async resolveArtist(name: string): Promise<string> {
        const artistKey = normalizeKey(name);

        const existing = await this.db
            .selectFrom('deadair.artists')
            .select(['id', 'mergedIntoId'])
            .where('artistKey', '=', artistKey)
            .executeTakeFirst();
        if (existing) return this.followMerge('deadair.artists', existing);

        const inserted = await this.db
            .insertInto('deadair.artists')
            .values({ artistKey, name })
            .onConflict(oc => oc.column('artistKey').doNothing())
            .returning('id')
            .executeTakeFirst();
        if (inserted) return inserted.id;

        // `doNothing` returned nothing, so a concurrent ingest inserted the same
        // key between the select and here. Its row is the winner.
        const raced = await this.db
            .selectFrom('deadair.artists')
            .select(['id', 'mergedIntoId'])
            .where('artistKey', '=', artistKey)
            .executeTakeFirstOrThrow();
        return this.followMerge('deadair.artists', raced);
    }

    /**
     * The canonical artist for a name, or nothing. Never creates.
     *
     * The lookup-only counterpart to {@link resolveArtist}, for callers asking
     * "is this already in the library?" rather than "put this in the library".
     */
    async findArtist(name: string): Promise<string | undefined> {
        const row = await this.db
            .selectFrom('deadair.artists')
            .select(['id', 'mergedIntoId'])
            .where('artistKey', '=', normalizeKey(name))
            .executeTakeFirst();
        return row ? this.followMerge('deadair.artists', row) : undefined;
    }

    /**
     * The canonical track an item refers to, if the library already has it.
     *
     * The same isrc-then-fuzzy ladder {@link resolveTrack} walks, stopping short
     * of the insert. Separate from it rather than a flag on it, because the
     * distinction is the point: a caller re-checking an item nobody has (an
     * unresolved playlist placeholder) must not conjure a canonical track for
     * music the station cannot play. That would make the row look resolved, and
     * quietly grow a library of phantoms.
     */
    async findTrack(identity: TrackIdentity): Promise<string | undefined> {
        if (identity.isrc) {
            const byIsrc = await this.findByIsrc(identity.isrc);
            if (byIsrc) return byIsrc;
        }

        const artistName = identity.artists[0];
        if (!artistName) return undefined;
        const artistId = await this.findArtist(artistName);
        if (!artistId) return undefined;

        return this.findByKeys(artistId, identity);
    }

    /**
     * The canonical track each of these refers to, if the library already has it, in the order asked.
     *
     * {@link findTrackSource} then {@link findTrack} for every entry, many to a statement: a list of
     * records asked about one at a time is up to four round trips each, which for a station's worth of
     * playlists is minutes inside one request. Each rung is asked only about the entries the rung
     * before it left, and the answer for an entry MUST be the one the pair above gives it alone. The
     * two share `chooseTrackCandidate` and the same orderings for that reason, and
     * `catalog.resolver.batch.test.ts` holds them to it, so a rung added to one is added to both.
     */
    async findTracks(wanted: readonly TrackLookup[]): Promise<(string | undefined)[]> {
        const found = new Array<string | undefined>(wanted.length).fill(undefined);

        const copies = new Map<string, Set<string>>();
        for await (const { origin } of inTurns(wanted)) {
            if (origin !== undefined) gather(copies, origin.pluginId, origin.externalId);
        }
        const bound = await this.tracksBySource(copies);

        const isrcs = new Set<string>();
        for await (const [index, { identity, origin }] of inTurns(wanted.entries())) {
            if (origin !== undefined) found[index] = bound.get(origin.pluginId)?.get(origin.externalId);
            if (found[index] === undefined && identity.isrc) isrcs.add(identity.isrc);
        }
        const claimed = await this.tracksByIsrc(isrcs);

        const named: { index: number; identity: TrackIdentity; artistKey: string; titleKey: string }[] = [];
        for await (const [index, { identity }] of inTurns(wanted.entries())) {
            if (found[index] !== undefined) continue;
            if (identity.isrc) found[index] = claimed.get(identity.isrc);
            const artist = identity.artists[0];
            if (found[index] !== undefined || !artist) continue;
            // An empty title key matches every untitled track by the artist; see `findByKeys`.
            const titleKey = normalizeKey(identity.title);
            if (titleKey.length > 0) named.push({ index, identity, artistKey: normalizeKey(artist), titleKey });
        }
        const artists = await this.artistsByKey(new Set(named.map(entry => entry.artistKey)));

        const titles = new Map<string, Set<string>>();
        for (const { artistKey, titleKey } of named) {
            const artistId = artists.get(artistKey);
            if (artistId !== undefined) gather(titles, artistId, titleKey);
        }
        const candidates = await this.candidatesByKeys(titles);

        for await (const { index, identity, artistKey, titleKey } of inTurns(named)) {
            const artistId = artists.get(artistKey);
            if (artistId !== undefined) found[index] = this.choose(identity, candidates.get(artistId)?.get(titleKey) ?? []);
        }
        return found;
    }

    /**
     * The canonical album for a name under one artist. `imageUrl` and `year` are
     * recorded only when the album has none: a later enrichment pass should be
     * able to replace provider art or a provider's release year without a sync
     * overwriting it on the next run.
     */
    async resolveAlbum(artistId: string, name: string, imageUrl?: string, year?: number): Promise<string> {
        const nameKey = normalizeKey(name);
        const released = usableYear(year);

        const existing = await this.db
            .selectFrom('deadair.albums')
            .select(['id', 'mergedIntoId'])
            .where('artistId', '=', artistId)
            .where('nameKey', '=', nameKey)
            .executeTakeFirst();

        const albumId = existing
            ? await this.followMerge('deadair.albums', existing)
            : await this.insertAlbum(artistId, name, nameKey, imageUrl, released);

        if (existing) await this.fillAlbumBlanks(albumId, imageUrl, released);
        return albumId;
    }

    /**
     * The canonical track for a provider item: isrc first, then the fuzzy keys,
     * then a new row.
     *
     * `album_id` and the nominal `duration_ms` / `year` are filled on an
     * existing row only when blank. The canonical duration is the recording's,
     * not this copy's — that one lives on the binding, where two rips of the
     * same track can honestly disagree.
     */
    async resolveTrack(artistId: string, albumId: string | undefined, track: TrackIdentity): Promise<{ id: string; created: boolean }> {
        const byIsrc = track.isrc ? await this.findByIsrc(track.isrc) : undefined;
        const existingId = byIsrc ?? (await this.findByKeys(artistId, track));

        if (existingId) {
            await this.fillTrackBlanks(existingId, albumId, track.durationMs, usableYear(track.year));
            await this.fillAlbumPosition(existingId, albumId, track);
            return { id: existingId, created: false };
        }

        const inserted = await this.db
            .insertInto('deadair.tracks')
            .values({
                artistId,
                albumId: albumId ?? null,
                artists: track.artists.join(', '),
                title: track.title,
                titleKey: normalizeKey(track.title),
                durationMs: track.durationMs ?? null,
                year: usableYear(track.year) ?? null,
                // Only with an album to be a position ON: a number with no album says nothing.
                trackNumber: albumId === undefined ? null : (usablePosition(track.trackNumber) ?? null),
                discNumber: albumId === undefined ? null : (usablePosition(track.discNumber) ?? null),
            })
            .returning('id')
            .executeTakeFirstOrThrow();
        return { id: inserted.id, created: true };
    }

    /**
     * The binding for one provider's copy of a track.
     *
     * `last_seen_at` is stamped and `missing_at` cleared on both the insert and
     * the update paths, so a copy that comes back after a sweep marked it
     * missing un-marks itself without anyone having to notice it returned.
     *
     * `playable` is left alone on update: nothing sets it false yet, and when
     * something does (a regional restriction, a tombstoned file) that decision
     * should not be quietly reverted by the next sync.
     *
     * `origin` is written on BOTH paths, which is what keeps the sweep honest in
     * the direction that matters. A copy first found by a lookup and later seen
     * in a playlist becomes `sync` and rejoins the sweep, because from then on a
     * walk that does not see it is saying something real about it. The reverse
     * does not happen: a lookup passes `discovered`, so re-finding a synced copy
     * by name would take it OUT of the sweep, which is why the update writes
     * `least`-style rather than blindly — see the coalesce below.
     *
     * @param origin - How this sighting was made. Defaults to the walk, which is
     *   the only caller that enumerates anything.
     */
    async upsertTrackSource(trackId: string, pluginId: string, track: ProviderTrack, origin: TrackSourceOrigin = 'sync'): Promise<void> {
        const seen = {
            durationMs: track.durationMs ?? null,
            isrc: track.isrc ?? null,
            // Per binding for the same reason `isrc` is: a clean edit and the explicit original
            // collapse to one canonical track and stay two copies, so the marking belongs to the
            // copy. Absent becomes null rather than 'clean' — the SDK is explicit that a silent
            // provider has said nothing, and a clean-only station demands a positive answer.
            //
            // `?? null` rather than letting `undefined` through, which is the plugin-side spelling
            // of the same absence. This object is spread into the UPDATE arm as well, and Kysely
            // drops an `undefined` from a `set` rather than writing it, so a provider that stopped
            // reporting would leave a stale mark standing instead of clearing it. Null here is
            // "clear the column", which is the one thing null is for.
            advisory: track.advisory ?? null,
            raw: toJsonb(track),
            lastSeenAt: sql<never>`now()`,
            missingAt: null,
        };

        await this.db
            .insertInto('deadair.trackSources')
            .values({ trackId, pluginId, externalId: track.id, origin, ...seen })
            .onConflict(oc =>
                oc.columns(['pluginId', 'externalId']).doUpdateSet({
                    trackId,
                    ...seen,
                    // A sighting can only ever move a copy INTO the sweep, never out of it. A walk
                    // seeing a discovered copy is new information — a playlist advertises it now,
                    // so a later walk that does not is worth acting on. A lookup finding a synced
                    // copy is not: it says nothing about the playlists, and taking the row out of
                    // the sweep would exempt a normal binding for good the first time a model
                    // happened to name it.
                    ...(origin === 'sync' ? { origin } : {}),
                }),
            )
            .execute();
    }

    /**
     * Records that a walk saw these copies again, without the provider having described them.
     *
     * For a playlist the provider says has not changed. It does what {@link upsertTrackSource} does
     * for a sighting and nothing else: the stamp, the cleared `missing_at` that lets a benched copy be
     * tried again, and the move into the sweep.
     *
     * @returns How many of them the station still has a binding for. Fewer than were asked about
     *   means some have been deleted since, and only reading the playlist can bring those back.
     */
    async resightTrackSources(pluginId: string, externalIds: readonly string[]): Promise<number> {
        if (externalIds.length === 0) return 0;

        const result = await this.db
            .updateTable('deadair.trackSources')
            .set({ lastSeenAt: sql<never>`now()`, missingAt: null, origin: 'sync' })
            .where('pluginId', '=', pluginId)
            .where(sql<boolean>`external_id = any(${[...externalIds]}::text[])`)
            .executeTakeFirst();
        return Number(result.numUpdatedRows ?? 0);
    }

    /**
     * Writes one row per distinct credited artist, lead first at `position` 0.
     *
     * Every ingest calls this, not only the first: providers reorder credits and add or drop
     * guests between walks, and `on conflict do nothing` on `(track_id, artist_id)` means a
     * previously unseen credit is added while an existing one is left exactly as first written:
     * never repositioned, on the migration's argument that `position` is not the pair this table
     * treats as identity.
     *
     * `resolveArtist` runs for every name, guest included, which is the point: a featured artist
     * with no row of their own could not be the target of a dislike, so this is what lets one
     * arrive here from nothing but a walk noticing the credit.
     *
     * Blanks and duplicates are dropped before anything is resolved. A name that differs from an
     * earlier one only by case or spacing collapses to the same {@link normalizeKey} and so the
     * same artist row; keeping both would either violate the primary key or silently pick whichever
     * insert order Postgres reads the pair in.
     */
    async upsertTrackArtists(trackId: string, artists: readonly string[]): Promise<void> {
        const seen = new Set<string>();
        const credited: string[] = [];
        for (const name of artists) {
            if (!name) continue;
            const key = normalizeKey(name);
            if (key.length === 0 || seen.has(key)) continue;
            seen.add(key);
            credited.push(name);
        }
        if (credited.length === 0) return;

        const rows = await Promise.all(credited.map(async (name, position) => ({ trackId, artistId: await this.resolveArtist(name), position })));

        await this.db
            .insertInto('deadair.trackArtists')
            .values(rows)
            .onConflict(oc => oc.columns(['trackId', 'artistId']).doNothing())
            .execute();
    }

    /** The track a provider's id is already bound to, if this is not the first sighting. */
    async findTrackSource(pluginId: string, externalId: string): Promise<string | undefined> {
        const row = await this.db
            .selectFrom('deadair.trackSources')
            .innerJoin('deadair.tracks', 'deadair.tracks.id', 'deadair.trackSources.trackId')
            .select(['deadair.tracks.id', 'deadair.tracks.mergedIntoId'])
            .where('deadair.trackSources.pluginId', '=', pluginId)
            .where('deadair.trackSources.externalId', '=', externalId)
            .executeTakeFirst();
        return row ? this.followMerge('deadair.tracks', row) : undefined;
    }

    /**
     * Marks every one of this plugin's bindings that the caller did not just
     * see. Canonical rows are never touched: the work still exists, this
     * provider simply stopped offering it.
     *
     * An empty `seenExternalIds` is refused rather than obeyed. `<> all('{}')`
     * is true of every row, so the honest reading of "I saw nothing" and the
     * catastrophic one ("mark this plugin's entire catalog missing") are the
     * same statement. A caller that genuinely wants that has to say so a
     * different way.
     *
     * **A full seen-set that matches nothing is the same catastrophe**, and that
     * is what {@link sweepIsSafe} is for. The count of one above catches a walk
     * that reported nothing; it does nothing at all about a provider that
     * renumbered, which reports everything and recognises none of it. See
     * `catalog.sweep.guard.ts` for the whole argument.
     *
     * **Only `origin = 'sync'` bindings are judged.** The caller has just walked
     * this provider's PLAYLISTS, which is the only enumeration a provider
     * offers, so "I did not see it" is evidence about a copy a playlist once
     * advertised and no evidence at all about one that was looked up by name.
     * Without this the first sync after a discovery would bench every record the
     * station found for itself, an hour after finding it.
     *
     * **Two statements now, and still no transaction.** The count and the update
     * read the same predicate a moment apart, and the only writers that can move
     * a row between them are `upsertTrackSource`, which CLEARS `missing_at` and
     * so can only grow the set this is measuring, and the audio path's bench,
     * which shrinks it one row at a time. Neither shifts a proportion far enough
     * to change the verdict, and holding a transaction open across both would
     * buy exactness in a number that is already a threshold.
     *
     * @param maxPercent - Most of the live `sync` bindings one sweep may retire.
     *   100 is the guard off. See {@link resolveSweepMaxPercent}.
     */
    async markMissingTrackSources(pluginId: string, seenExternalIds: readonly string[], maxPercent: number): Promise<SweepOutcome> {
        if (seenExternalIds.length === 0) {
            this.logger.warn('refusing to sweep a plugin that reported no tracks', { plugin: pluginId });
            return { kind: 'refused', reason: 'nothing-seen' };
        }

        const seen = [...seenExternalIds];
        const counts = await this.db
            .selectFrom('deadair.trackSources')
            .select([
                // `count(*)` is bigint over the wire, so both come back as strings.
                sql<string>`count(*)`.as('known'),
                sql<string>`count(*) filter (where external_id <> all(${seen}::text[]))`.as('unseen'),
            ])
            .where('pluginId', '=', pluginId)
            .where('missingAt', 'is', null)
            .where('origin', '=', 'sync')
            .executeTakeFirstOrThrow();

        const known = Number(counts.known);
        const unseen = Number(counts.unseen);
        if (!sweepIsSafe(known, unseen, maxPercent)) {
            return { kind: 'refused', reason: 'too-many', known, unseen };
        }

        const result = await this.db
            .updateTable('deadair.trackSources')
            .set({ missingAt: sql<never>`now()` })
            .where('pluginId', '=', pluginId)
            .where('missingAt', 'is', null)
            .where('origin', '=', 'sync')
            .where(sql<boolean>`external_id <> all(${seen}::text[])`)
            .executeTakeFirst();
        return { kind: 'swept', swept: Number(result.numUpdatedRows ?? 0) };
    }

    private async insertAlbum(artistId: string, name: string, nameKey: string, imageUrl?: string, year?: number): Promise<string> {
        const inserted = await this.db
            .insertInto('deadair.albums')
            .values({ artistId, name, nameKey, imageUrl: imageUrl ?? null, year: year ?? null })
            .onConflict(oc => oc.columns(['artistId', 'nameKey']).doNothing())
            .returning('id')
            .executeTakeFirst();
        if (inserted) return inserted.id;

        const raced = await this.db
            .selectFrom('deadair.albums')
            .select(['id', 'mergedIntoId'])
            .where('artistId', '=', artistId)
            .where('nameKey', '=', nameKey)
            .executeTakeFirstOrThrow();
        return this.followMerge('deadair.albums', raced);
    }

    /** {@link fillTrackBlanks} for an album: the same fill-when-blank rule, for the same reason. */
    private async fillAlbumBlanks(albumId: string, imageUrl: string | undefined, year: number | undefined): Promise<void> {
        if (imageUrl !== undefined) {
            await this.db.updateTable('deadair.albums').set({ imageUrl }).where('id', '=', albumId).where('imageUrl', 'is', null).execute();
        }
        if (year !== undefined) {
            await this.db.updateTable('deadair.albums').set({ year }).where('id', '=', albumId).where('year', 'is', null).execute();
        }
    }

    /**
     * The track whose binding already claims this isrc. Bindings are asked
     * rather than `tracks.isrc`, because there is no such column by design: a
     * reissue carries a fresh isrc for the same recording and providers
     * disagree, so the claim belongs per copy.
     */
    private async findByIsrc(isrc: string): Promise<string | undefined> {
        const row = await this.db
            .selectFrom('deadair.trackSources')
            .innerJoin('deadair.tracks', 'deadair.tracks.id', 'deadair.trackSources.trackId')
            .select(['deadair.tracks.id', 'deadair.tracks.mergedIntoId'])
            .where('deadair.trackSources.isrc', '=', isrc)
            .orderBy('deadair.tracks.createdAt', 'asc')
            .orderBy('deadair.tracks.id', 'asc')
            .executeTakeFirst();
        return row ? this.followMerge('deadair.tracks', row) : undefined;
    }

    /**
     * The fuzzy rung: same artist, same normalized title.
     *
     * Skipped entirely for a title that normalizes to nothing, since that key
     * would match every other untitled track by the artist and quietly merge
     * them.
     *
     * Several matches is the interesting case — an album version and a single
     * edit are two legitimate rows sharing a title. Duration is the only
     * evidence available here, so the closest within tolerance wins and
     * otherwise the oldest does, which at least keeps the choice stable across
     * runs. It is logged because a wrong answer here is exactly how one track's
     * bindings end up on another.
     */
    private async findByKeys(artistId: string, track: TrackIdentity): Promise<string | undefined> {
        const titleKey = normalizeKey(track.title);
        if (titleKey.length === 0) return undefined;

        const candidates = await this.db
            .selectFrom('deadair.tracks')
            .select(['id', 'durationMs'])
            .where('artistId', '=', artistId)
            .where('titleKey', '=', titleKey)
            .where('mergedIntoId', 'is', null)
            .orderBy('createdAt', 'asc')
            // Two rows written in one transaction share a `created_at`, and "the oldest" has to be the
            // same one every time it is asked.
            .orderBy('id', 'asc')
            .execute();

        return this.choose(track, candidates);
    }

    /** Which of these a record is, saying so when it was a judgement. */
    private choose(track: TrackIdentity, candidates: readonly TrackCandidate[]): string | undefined {
        const chosen = chooseTrackCandidate(candidates, track.durationMs);
        if (chosen && chosen.by !== 'only') {
            this.logger.debug('resolved an ambiguous title', { title: track.title, candidates: candidates.length, chosen: chosen.id, by: chosen.by });
        }
        return chosen?.id;
    }

    // The four reads behind `findTracks`. Each binds its keys as one array rather than one parameter
    // apiece, and orders as the lookup it batches does.

    /** The track each provider's copy is bound to, by plugin and then by the plugin's own id. */
    private async tracksBySource(copies: ReadonlyMap<string, ReadonlySet<string>>): Promise<Map<string, Map<string, string>>> {
        const bound = new Map<string, Map<string, string>>();
        for (const [pluginId, externalIds] of copies) {
            const rows: (MergeableRow & { key: string })[] = [];
            for (const chunk of chunksOf(externalIds)) {
                const read = await this.db
                    .selectFrom('deadair.trackSources')
                    .innerJoin('deadair.tracks', 'deadair.tracks.id', 'deadair.trackSources.trackId')
                    .select(['deadair.trackSources.externalId as key', 'deadair.tracks.id', 'deadair.tracks.mergedIntoId'])
                    .where('deadair.trackSources.pluginId', '=', pluginId)
                    .where(sql<boolean>`deadair.track_sources.external_id = any(${chunk}::text[])`)
                    .execute();
                for (const row of read) rows.push(row);
            }
            bound.set(pluginId, await this.survivors('deadair.tracks', rows));
        }
        return bound;
    }

    /** The track claiming each isrc: the oldest, where several do. */
    private async tracksByIsrc(isrcs: ReadonlySet<string>): Promise<Map<string, string>> {
        const rows: (MergeableRow & { key: string })[] = [];
        for (const chunk of chunksOf(isrcs)) {
            const read = await this.db
                .selectFrom('deadair.trackSources')
                .innerJoin('deadair.tracks', 'deadair.tracks.id', 'deadair.trackSources.trackId')
                .select(['deadair.trackSources.isrc as key', 'deadair.tracks.id', 'deadair.tracks.mergedIntoId'])
                .where(sql<boolean>`deadair.track_sources.isrc = any(${chunk}::text[])`)
                .orderBy('deadair.tracks.createdAt', 'asc')
                .orderBy('deadair.tracks.id', 'asc')
                .execute();
            for (const { key, ...row } of read) if (key != null) rows.push({ key, ...row });
        }
        return this.survivors('deadair.tracks', rows);
    }

    /** The artist under each match key. */
    private async artistsByKey(artistKeys: ReadonlySet<string>): Promise<Map<string, string>> {
        const rows: (MergeableRow & { key: string })[] = [];
        for (const chunk of chunksOf(artistKeys)) {
            const read = await this.db
                .selectFrom('deadair.artists')
                .select(['artistKey as key', 'id', 'mergedIntoId'])
                .where(sql<boolean>`artist_key = any(${chunk}::text[])`)
                .execute();
            for (const row of read) rows.push(row);
        }
        return this.survivors('deadair.artists', rows);
    }

    /** The tracks under each artist and title key, oldest first, as `findByKeys` reads them. */
    private async candidatesByKeys(titles: ReadonlyMap<string, ReadonlySet<string>>): Promise<Map<string, Map<string, TrackCandidate[]>>> {
        const pairs = [...titles].flatMap(([artistId, titleKeys]) => [...titleKeys].map(titleKey => ({ artistId, titleKey })));
        const candidates = new Map<string, Map<string, TrackCandidate[]>>();
        for (const chunk of chunksOf(pairs)) {
            const read = await this.db
                .selectFrom('deadair.tracks')
                .select(['id', 'durationMs', 'artistId', 'titleKey'])
                .where(
                    sql<boolean>`(artist_id, title_key) in (
                        select * from unnest(${chunk.map(pair => pair.artistId)}::uuid[], ${chunk.map(pair => pair.titleKey)}::text[])
                    )`,
                )
                .where('mergedIntoId', 'is', null)
                .orderBy('createdAt', 'asc')
                .orderBy('id', 'asc')
                .execute();
            for (const { id, durationMs, artistId, titleKey } of read) {
                const byTitle = candidates.get(artistId) ?? new Map<string, TrackCandidate[]>();
                candidates.set(artistId, byTitle);
                const same = byTitle.get(titleKey);
                if (same === undefined) byTitle.set(titleKey, [{ id, durationMs }]);
                else same.push({ id, durationMs });
            }
        }
        return candidates;
    }

    /**
     * The surviving row under each key, which is the first row given for it. Merges are followed one
     * row at a time, because a merged row is rare and a second walk of the chain could disagree.
     */
    private async survivors(table: MergeableTable, rows: readonly (MergeableRow & { key: string })[]): Promise<Map<string, string>> {
        const surviving = new Map<string, string>();
        for (const row of rows) {
            if (!surviving.has(row.key)) surviving.set(row.key, await this.followMerge(table, row));
        }
        return surviving;
    }

    /**
     * Fills the canonical columns ingest may learn but must not restate.
     *
     * `year` joins the two that were already here, and the fill-when-blank rule is
     * what keeps it from fighting enrichment: a provider dates the RELEASE it
     * carries and `enrichment.repository.ts` promotes the recording's own year
     * from a source that knows the difference. Whichever arrives first wins and
     * neither overwrites, which is the same bargain `album_id` and `duration_ms`
     * already make. Before this, nothing but enrichment ever wrote the column at
     * all, and a quarter of this station's library had a year.
     *
     * A reissue mostly still arrives dated to the ORIGINAL release, which is
     * better than the pessimistic reading and was measured rather than assumed:
     * of 63 tracks here whose title names a remaster year, 61 came through with
     * the original. See `ProviderTrack.year`.
     */
    private async fillTrackBlanks(
        trackId: string,
        albumId: string | undefined,
        durationMs: number | undefined,
        year: number | undefined,
    ): Promise<void> {
        if (albumId !== undefined) {
            await this.db.updateTable('deadair.tracks').set({ albumId }).where('id', '=', trackId).where('albumId', 'is', null).execute();
        }
        if (durationMs !== undefined) {
            await this.db.updateTable('deadair.tracks').set({ durationMs }).where('id', '=', trackId).where('durationMs', 'is', null).execute();
        }
        if (year !== undefined) {
            await this.db.updateTable('deadair.tracks').set({ year }).where('id', '=', trackId).where('year', 'is', null).execute();
        }
    }

    /**
     * Where an existing row sits on its album, filled from a copy that names the SAME album.
     *
     * After {@link fillTrackBlanks}, so a row that had no album has just been given this copy's, and
     * this copy's position then belongs to it. A copy on some other album (the compilation the song
     * also appears on) says nothing about the row's own album and is ignored. Blank-only, like the
     * fields beside it.
     */
    private async fillAlbumPosition(trackId: string, albumId: string | undefined, track: TrackIdentity): Promise<void> {
        if (albumId === undefined) return;

        const trackNumber = usablePosition(track.trackNumber);
        const discNumber = usablePosition(track.discNumber);
        if (trackNumber !== undefined) {
            await this.db
                .updateTable('deadair.tracks')
                .set({ trackNumber })
                .where('id', '=', trackId)
                .where('albumId', '=', albumId)
                .where('trackNumber', 'is', null)
                .execute();
        }
        if (discNumber !== undefined) {
            await this.db
                .updateTable('deadair.tracks')
                .set({ discNumber })
                .where('id', '=', trackId)
                .where('albumId', '=', albumId)
                .where('discNumber', 'is', null)
                .execute();
        }
    }

    /**
     * The surviving row a lookup hit points at.
     *
     * Bounded rather than recursive-until-null: a merge cycle is a bug in
     * whatever wrote it, and a background walk is the worst place to discover it
     * as a hang. Giving up returns the last id reached, which is a stale answer
     * but a terminating one, and says so loudly.
     *
     * A pointer at a row that no longer exists yields the last id that did,
     * never the dangling pointer itself: handing that back would look like a
     * valid id right up until a foreign key rejected it.
     */
    private async followMerge(table: MergeableTable, row: MergeableRow): Promise<string> {
        let current = row;
        for (let hop = 0; hop < MAX_MERGE_HOPS; hop++) {
            if (current.mergedIntoId == null) return current.id;
            const next = await this.db.selectFrom(table).select(['id', 'mergedIntoId']).where('id', '=', current.mergedIntoId).executeTakeFirst();
            if (!next) {
                this.logger.warn('merge pointer refers to a row that is gone', { table, from: current.id, to: current.mergedIntoId });
                return current.id;
            }
            current = next;
        }

        this.logger.error('merge chain did not terminate', { table, from: row.id, stoppedAt: current.id, hops: MAX_MERGE_HOPS });
        return current.id;
    }
}

/** Adds a value to the set kept under a key. */
function gather(sets: Map<string, Set<string>>, key: string, value: string): void {
    const held = sets.get(key);
    if (held === undefined) sets.set(key, new Set([value]));
    else held.add(value);
}

/** These, at most {@link LOOKUPS_A_STATEMENT} at a time. */
function* chunksOf<T>(values: Iterable<T>): Generator<T[]> {
    const all = [...values];
    for (let start = 0; start < all.length; start += LOOKUPS_A_STATEMENT) yield all.slice(start, start + LOOKUPS_A_STATEMENT);
}
