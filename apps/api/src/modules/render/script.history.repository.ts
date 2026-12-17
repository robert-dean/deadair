import { Injectable } from 'injectkit';
import { Kysely, sql } from 'kysely';
import { DateTime } from 'luxon';
import { isSpeechDelivery, type SpeechDelivery } from '@deadair/plugin-sdk';

import { DataRepository, type DB } from '#modules/data/data.repository.js';
import { toJsonb } from '#modules/data/jsonb.js';
import { StationIdentity } from '#modules/shared/station.identity.js';
import { DECLINE_QUOTE_MARK, type ScriptPerformanceCount } from './script.performance.js';

/**
 * Everything the station ever wrote, including the attempts that came to nothing.
 *
 * `segments.script` answers "what does this break say", and only for a break that still exists. This
 * answers "what has the station written", which is a different question and the one somebody
 * actually has when a break sounded wrong: the attempt that was overwritten, the writer that
 * declined, the words of a segment that has since been deleted. None of it is reconstructable
 * afterwards, which is why it is written now rather than when something wants it.
 *
 * ## One row per ATTEMPT
 *
 * Not per segment. A break where a model declined and the floor covered for it is two rows, and the
 * second on its own reads as a station that never had a model configured.
 *
 * ## Nothing here is load-bearing
 *
 * No caller reads this to decide anything, so every write is best-effort at the call site: a history
 * write that fails must never cost the station the break it was describing. That is the same trade
 * `segment_events` makes one table over, for the same reason.
 */

/** What a writer was told about a record, kept as it was told. */
export interface HistoryTrack {
    title: string;
    artist: string;
    /**
     * The facts it was shown, when it was shown any.
     *
     * Kept because a break that said nothing interesting and a break that was TOLD nothing
     * interesting look identical from the script alone, and the enrichment tables cannot answer it
     * afterwards: what was chosen depends on the rotation, and what was stored may have changed
     * since. Unlike `prompt`, this stays on every row rather than waiting for `llm.captureWrites`,
     * because it is two short sentences rather than a whole conversation.
     */
    facts?: readonly string[];
}

/** Whether there are words, and if not, which way it went wrong. */
export type ScriptOutcome = 'written' | 'declined' | 'failed';

/** One attempt to write something the station would say. */
export interface ScriptWrite {
    /** The segment this was for, when it is still known. */
    segmentId?: string;
    kind: string;
    /** Both absent for an attempt that produced nothing. */
    label?: string;
    script?: string;
    /**
     * How the words were to be read, when the writer chose a reading at all.
     *
     * Kept beside the script because it is part of what was written, and a record of a hushed break
     * that did not say so would be a record of a different break. The raw answer shows it too, but
     * only while `llm.captureWrites` is on.
     */
    delivery?: SpeechDelivery;
    /** The binding that produced or declined it. `BreakWriter.name`. */
    writer: string;
    /**
     * Who was presenting, as the persona's own KEY.
     *
     * The key rather than the id, and denormalised like everything else here, because this table
     * outlives what it describes: `segments.persona_id` records the same fact and cannot answer it
     * once the segment is gone. Absent means nobody was presenting, which is an ordinary state.
     */
    personaKey?: string;
    /** The model that said it, for a writer that used one. */
    model?: string;
    /** What the line was rendered from, for a writer working from something an operator can edit. */
    source?: string;
    previous?: HistoryTrack;
    next?: HistoryTrack;
    outcome: ScriptOutcome;
    /** Why, for anything that is not `written`. */
    reason?: string;
    /**
     * Whether the script said the one fact the break was handed, for a presenter at `trivia: always`
     * (`mentionsFact`). Absent where no fact was required, where nothing was written, and where the
     * fact had nothing distinctive to look for. Written and never read here: it is a number for SQL.
     */
    factUsed?: boolean;
    /** The provider's own token counts, when it reported any. */
    usage?: Record<string, number>;
    /**
     * The notebook notes this attempt's prompt carried, by id, when it carried any.
     *
     * Written for the decay pass and read by nothing else: a rating of this attempt counts for or
     * against exactly these. Only on an attempt whose writer showed the notebook, never on the floor's.
     */
    notebookNoteIds?: readonly string[];
    durationMs?: number;
    /** Only while `llm.captureWrites` is on. See the migration. */
    prompt?: unknown;
    raw?: string;
}

/** One attempt as it is read back. */
export interface ScriptHistoryEntry extends ScriptWrite {
    id: string;
    at: DateTime;
    /**
     * What the operator thought of this attempt, as the column spells it.
     *
     * Absent means nobody has said, which is NOT the same as `0`: rating something back to neutral
     * is a thing an operator does and has to survive being read back.
     */
    rating?: number;
}

/** One page of {@link ScriptHistoryRepository.page}, with the filters a console offers. */
export interface ScriptHistoryPageQuery {
    limit: number;
    /** Where the previous page ended, as {@link encodeScriptCursor} wrote it. */
    before?: string;
    kind?: string;
    writer?: string;
    outcome?: ScriptOutcome;
    /** Everything one character has said, which is the read a persona's own page wants. */
    personaKey?: string;
    /**
     * Every attempt made for one break, in place of the whole history.
     *
     * A production's JOINED row is the exception and is widened to its beats: the words on that row
     * were never written by anybody, they are the beats' own scripts run together, so an equality
     * on it answers nothing. See {@link ScriptHistoryRepository.page}.
     */
    segmentId?: string;
    /** One attempt by id, for a caller that has just written to it and wants it back as a row. */
    scriptId?: string;
}

/**
 * One presenter's attempts in a window, counted by outcome.
 *
 * `personaKey` is absent for the attempts made while nobody was presenting, which is an ordinary
 * state and its own bucket rather than a hole in the data.
 */
export interface ScriptOutcomeCounts {
    personaKey?: string;
    written: number;
    declined: number;
    failed: number;
}

/** The cursor for the row after this one. */
export const encodeScriptCursor = (entry: ScriptHistoryEntry): string => `${entry.at.toISO()}|${entry.id}`;

/**
 * Answers `undefined` for anything this file did not write, which is treated as no cursor at all.
 *
 * Split on the FIRST separator, exactly as the activity feed's is: an ISO timestamp cannot contain
 * one, and splitting on the last would cut an id in half rather than fail loudly.
 */
function decodeCursor(cursor: string | undefined): { at: DateTime; id: string } | undefined {
    if (cursor === undefined) return undefined;

    const separator = cursor.indexOf('|');
    if (separator <= 0) return undefined;

    const at = DateTime.fromISO(cursor.slice(0, separator));
    const id = cursor.slice(separator + 1);
    if (!at.isValid || id === '') return undefined;

    return { at, id };
}

interface ScriptHistoryRow {
    id: string;
    createdAt: DateTime;
    segmentId: string | null;
    kind: string;
    label: string | null;
    script: string | null;
    delivery: string | null;
    writer: string;
    personaKey: string | null;
    model: string | null;
    source: string | null;
    previous: unknown;
    next: unknown;
    outcome: ScriptOutcome;
    reason: string | null;
    usage: unknown;
    durationMs: number | null;
    prompt: unknown;
    raw: string | null;
}

/**
 * A stored neighbour as a record with a title and an artist, or `undefined` for anything else.
 *
 * The column is `jsonb` written from a `BreakTrack`, so this is a guard against a row from an older
 * shape rather than a parser: a neighbour with no title or no artist names nothing a script could say.
 */
function asHistoryTrack(value: unknown): HistoryTrack | undefined {
    if (value == null || typeof value !== 'object') return undefined;
    const { title, artist } = value as { title?: unknown; artist?: unknown };
    if (typeof title !== 'string' || typeof artist !== 'string' || title.trim() === '' || artist.trim() === '') return undefined;
    return { title, artist };
}

/**
 * Leaves out every attempt at the break being written, for a reader building that break's memory.
 *
 * A break's own earlier attempt is not something the station SAID: a rewrite, or a write after a
 * stale claim, replaces words nobody heard. Handed back as "you said these recently", the old words
 * are the newest line in the list and the one a model copies from, so a bulletin rewritten to stop
 * naming a record that had left the order was shown its own sentence naming that record. `is
 * distinct from` keeps an orphaned attempt (a null `segment_id`), which cannot be this break's.
 */
const notTheBreakBeingWritten = (segmentId: string | undefined) =>
    segmentId === undefined ? sql`` : sql`and segment_id is distinct from ${segmentId}::uuid`;

/**
 * The columns an attempt is read back with, TABLE-QUALIFIED.
 *
 * Qualified because the page joins the ratings table, which carries its own `created_at` and
 * `station_key`: unqualified, those two are "column reference is ambiguous" and the whole read
 * fails. Every other query here selects from this table alone, where the prefix is merely explicit.
 */
const HISTORY_COLUMNS = [
    'deadair.scriptHistory.id',
    'deadair.scriptHistory.createdAt',
    'deadair.scriptHistory.segmentId',
    'deadair.scriptHistory.kind',
    'deadair.scriptHistory.label',
    'deadair.scriptHistory.script',
    'deadair.scriptHistory.delivery',
    'deadair.scriptHistory.writer',
    'deadair.scriptHistory.personaKey',
    'deadair.scriptHistory.model',
    'deadair.scriptHistory.source',
    'deadair.scriptHistory.previous',
    'deadair.scriptHistory.next',
    'deadair.scriptHistory.outcome',
    'deadair.scriptHistory.reason',
    'deadair.scriptHistory.usage',
    'deadair.scriptHistory.durationMs',
    'deadair.scriptHistory.prompt',
    'deadair.scriptHistory.raw',
] as const;

/** Rows read back as `undefined` rather than `null`, per the note in CLAUDE.md. */
function toEntry(row: ScriptHistoryRow & { rating?: number | null }): ScriptHistoryEntry {
    return {
        id: row.id,
        at: row.createdAt,
        kind: row.kind,
        writer: row.writer,
        outcome: row.outcome,
        ...(row.segmentId == null ? {} : { segmentId: row.segmentId }),
        ...(row.label == null ? {} : { label: row.label }),
        ...(row.script == null ? {} : { script: row.script }),
        ...(isSpeechDelivery(row.delivery) ? { delivery: row.delivery } : {}),
        ...(row.personaKey == null ? {} : { personaKey: row.personaKey }),
        ...(row.model == null ? {} : { model: row.model }),
        ...(row.source == null ? {} : { source: row.source }),
        ...(row.previous == null ? {} : { previous: row.previous as HistoryTrack }),
        ...(row.next == null ? {} : { next: row.next as HistoryTrack }),
        ...(row.reason == null ? {} : { reason: row.reason }),
        ...(row.usage == null ? {} : { usage: row.usage as Record<string, number> }),
        ...(row.durationMs == null ? {} : { durationMs: row.durationMs }),
        ...(row.prompt == null ? {} : { prompt: row.prompt }),
        ...(row.raw == null ? {} : { raw: row.raw }),
        ...(row.rating == null ? {} : { rating: row.rating }),
    };
}

@Injectable()
export class ScriptHistoryRepository extends DataRepository {
    /** Injected for the reason `SegmentRepository` spells out: the writers here are jobs. */
    constructor(
        db: Kysely<DB>,
        private readonly identity: StationIdentity,
    ) {
        super(db);
    }

    /** Write down one attempt. */
    async record(write: ScriptWrite): Promise<void> {
        await this.db
            .insertInto('deadair.scriptHistory')
            .values({
                stationKey: this.identity.stationKey,
                // Denormalised like everything else on this row, and for the same reason: the table
                // outlives the segment, so the broadcast has to be a value here rather than
                // something reachable through a reference that may already be null.
                broadcastId: this.identity.current() ?? null,
                segmentId: write.segmentId ?? null,
                kind: write.kind,
                label: write.label ?? null,
                script: write.script ?? null,
                delivery: write.delivery ?? null,
                writer: write.writer,

                personaKey: write.personaKey ?? null,
                model: write.model ?? null,
                source: write.source ?? null,
                previous: toJsonb(write.previous),
                next: toJsonb(write.next),
                outcome: write.outcome,
                reason: write.reason ?? null,
                factUsed: write.factUsed ?? null,
                usage: toJsonb(write.usage),
                notebookNoteIds: write.notebookNoteIds === undefined || write.notebookNoteIds.length === 0 ? null : [...write.notebookNoteIds],
                durationMs: write.durationMs ?? null,
                prompt: toJsonb(write.prompt),
                raw: write.raw ?? null,
            })
            .execute();
    }

    /** Several attempts at once, in the order they were made. */
    async recordAll(writes: readonly ScriptWrite[]): Promise<void> {
        for (const write of writes) await this.record(write);
    }

    /** What the station has written lately, newest first. */
    async recent(limit: number): Promise<ScriptHistoryEntry[]> {
        if (limit <= 0) return [];

        const rows = await this.db.selectFrom('deadair.scriptHistory').select(HISTORY_COLUMNS).orderBy('createdAt', 'desc').limit(limit).execute();

        return rows.map(row => toEntry(row as ScriptHistoryRow));
    }

    /**
     * What the station has actually SAID during one broadcast, newest first.
     *
     * The memory a presenter has of the show it is in the middle of, and the reason it is read here
     * rather than from `segments`: that table deliberately carries no `broadcast_id`, because an
     * ident legitimately sits at three slots in one hour and in every broadcast after it, so a
     * column naming one would be a lie by its second play. This table has the broadcast, the words
     * and the writer already.
     *
     * Two filters and a deduplication, and the last one is the trap. **This table is one row per
     * ATTEMPT**, which is the property that makes it worth keeping — but a break the model declined
     * and the floor then wrote is two rows, and a break re-written after its claim went stale is two
     * more. Handed over raw, a writer is told the station said the same thing twice when it said it
     * once, and then avoids repeating a line it never actually used. So: only `written` attempts
     * with words, and only the LATEST per segment.
     *
     * The dedup key falls back to the row's own id, so an attempt with no segment — one whose
     * segment was deleted, since the reference is `on delete set null` — stays its own row rather
     * than collapsing every orphan in the broadcast into one.
     *
     * Kind-agnostic on purpose. A talk break repeating what the bulletin before it just said is the
     * same failure as one repeating another talk break, and only a reader that sees both can catch
     * it.
     *
     * `excludingSegment` leaves one break's own attempts out, for the break being written: see
     * {@link notTheBreakBeingWritten}.
     */
    async spokenDuring(broadcastId: string, limit: number, excludingSegment?: string): Promise<string[]> {
        if (limit <= 0) return [];

        // `distinct on` rather than a window function: it is the cheapest way Postgres expresses
        // "the first row of each group" and it needs no subquery for the filter. The outer select
        // re-sorts, because `distinct on` forces its own leading order-by key.
        const rows = await sql<{ script: string }>`
            select script from (
                select distinct on (coalesce(segment_id::text, id::text)) script, created_at
                from deadair.script_history
                where broadcast_id = ${broadcastId}
                  ${notTheBreakBeingWritten(excludingSegment)}
                  and outcome = 'written'
                  and script is not null
                order by coalesce(segment_id::text, id::text), created_at desc
            ) said
            order by said.created_at desc
            limit ${Math.floor(limit)}
        `.execute(this.db);

        return rows.rows.map(row => row.script);
    }

    /**
     * What the station has actually said in the last `withinMs`, OUTSIDE one broadcast, newest first.
     *
     * The other half of a presenter's memory once a broadcast boundary has just gone by. A broadcast
     * ends on a stand-down or a restart, and neither is an audience boundary: somebody listening at
     * five to has heard the last show's lines, and a new broadcast that opens on them again sounds
     * like a station with no memory at all. {@link spokenDuring} cannot see them by construction, so
     * the writer tops its list up from here.
     *
     * Filtered, deduplicated and ordered exactly as {@link spokenDuring} is, for the same reasons.
     * Two things differ. The station filter is explicit, because a broadcast id already names one
     * station and a time window does not. And the broadcast clause is `is distinct from` rather than
     * `<>`, so a line written while no broadcast was on (a null `broadcast_id`) still counts: a
     * plain comparison against null answers null and would drop it.
     *
     * The window is cut against the DATABASE's clock, as {@link outcomeCountsSince} is: an app host
     * whose clock has drifted must not remember a different hour than the rows were written in. It is
     * served by `script_history_recent_idx` on `created_at`, so it needs no index of its own.
     *
     * `0` or less, on either bound, answers nothing without asking. `excludingSegment` is
     * {@link spokenDuring}'s.
     */
    async spokenSince(withinMs: number, limit: number, excludeBroadcastId: string | undefined, excludingSegment?: string): Promise<string[]> {
        if (withinMs <= 0 || limit <= 0) return [];

        const rows = await sql<{ script: string }>`
            select script from (
                select distinct on (coalesce(segment_id::text, id::text)) script, created_at
                from deadair.script_history
                where station_key = ${this.identity.stationKey}
                  and created_at >= now() - ${sql.lit(`${Math.floor(withinMs)} milliseconds`)}::interval
                  ${excludeBroadcastId === undefined ? sql`` : sql`and broadcast_id is distinct from ${excludeBroadcastId}`}
                  ${notTheBreakBeingWritten(excludingSegment)}
                  and outcome = 'written'
                  and script is not null
                order by coalesce(segment_id::text, id::text), created_at desc
            ) said
            order by said.created_at desc
            limit ${Math.floor(limit)}
        `.execute(this.db);

        return rows.rows.map(row => row.script);
    }

    /**
     * The records the station's recent breaks were written around, newest first, each once.
     *
     * Every written attempt's `previous` and `next` in the last `withinMs`, which is what each break
     * was SHOWN rather than what it said: the table keeps the neighbours and not a reading of the
     * words. That is the right superset for the one reader, which refuses a bulletin or a weather
     * break naming any of them that it was not given this time. A record a recent break was about is
     * the record a model finds in "you said these recently" and reuses, and on a German station that
     * was a record that had left the order, named ahead of a different one on every bulletin.
     *
     * Every attempt rather than the latest per segment, unlike the reads above: a superseded attempt
     * is exactly where a stale name lives. `limit` bounds the ATTEMPTS read, not the records answered.
     * Cut against the database's clock, as {@link spokenSince} is. `0` or less, on either bound,
     * answers nothing without asking.
     */
    async recordsAround(withinMs: number, limit: number): Promise<HistoryTrack[]> {
        if (withinMs <= 0 || limit <= 0) return [];

        const rows = await sql<{ previous: unknown; next: unknown }>`
            select previous, next
            from deadair.script_history
            where station_key = ${this.identity.stationKey}
              and created_at >= now() - ${sql.lit(`${Math.floor(withinMs)} milliseconds`)}::interval
              and outcome = 'written'
              and (previous is not null or next is not null)
            order by created_at desc
            limit ${Math.floor(limit)}
        `.execute(this.db);

        const records: HistoryTrack[] = [];
        const seen = new Set<string>();
        for (const row of rows.rows) {
            for (const side of [row.next, row.previous]) {
                const record = asHistoryTrack(side);
                if (record === undefined) continue;
                const key = `${record.title.toLowerCase()}\u0000${record.artist.toLowerCase()}`;
                if (seen.has(key)) continue;
                seen.add(key);
                records.push(record);
            }
        }
        return records;
    }

    /**
     * What ONE character has said in the last `withinMs`, newest first, optionally of one kind.
     *
     * The speaker's own half of a presenter's memory, which {@link spokenDuring} cannot be: that read
     * is the STATION's last few lines, whoever said them, and on a show with co-hosts a single banter
     * fills it. Measured on 2026-10-29: Garth's newest talk break was handed a jingle, one of his own
     * breaks and four banter beats, two of them Wayne's, so the habits he had across his own breaks
     * ("basement" in 26 of 99) never reached the check that names a worn word, which saw only "just",
     * "like" and "wayne".
     *
     * `kind` narrows it to one format, because a habit is a habit of the format: Garth's banter turns
     * almost never said "basement", and mixed in they dilute the very share that would name it. Left
     * out, it reads every kind, which is what a signature wants: a catchphrase heard in the banter is
     * as spent as one heard in a talk break.
     *
     * `excludingSegment` is {@link spokenDuring}'s, on the same argument one break smaller.
     *
     * `excludingProduction` leaves one programme's own beats out, for a production asking what its
     * speaker said BEFORE it: a beat being re-drafted must not be told its signature is spent by its
     * own first attempt, and that attempt is in this table as `written`. A row whose segment has gone
     * (`on delete set null`) is kept, since it cannot belong to the programme asking.
     *
     * Filtered, deduplicated and ordered exactly as {@link spokenSince} is, for the same reasons, and
     * cut against the database's clock on the same argument. `0` or less, on either bound, answers
     * nothing without asking.
     */
    async spokenBy(
        personaKey: string,
        withinMs: number,
        limit: number,
        options: { kind?: string; excludingProduction?: string; excludingSegment?: string } = {},
    ): Promise<string[]> {
        if (withinMs <= 0 || limit <= 0) return [];

        const { kind, excludingProduction, excludingSegment } = options;

        const rows = await sql<{ script: string }>`
            select script from (
                select distinct on (coalesce(segment_id::text, id::text)) script, created_at
                from deadair.script_history
                where station_key = ${this.identity.stationKey}
                  and persona_key = ${personaKey}
                  ${kind === undefined ? sql`` : sql`and kind = ${kind}`}
                  ${
                      excludingProduction === undefined
                          ? sql``
                          : sql`and not exists (select 1 from deadair.segments s where s.production_id = ${excludingProduction} and s.id = deadair.script_history.segment_id)`
                  }
                  ${notTheBreakBeingWritten(excludingSegment)}
                  and created_at >= now() - ${sql.lit(`${Math.floor(withinMs)} milliseconds`)}::interval
                  and outcome = 'written'
                  and script is not null
                order by coalesce(segment_id::text, id::text), created_at desc
            ) said
            order by said.created_at desc
            limit ${Math.floor(limit)}
        `.execute(this.db);

        return rows.rows.map(row => row.script);
    }

    /**
     * What ONE character has actually said, oldest first, since a given moment.
     *
     * The read the notebook's distil pass makes, and the reason `persona_key` exists on this table.
     * Oldest first rather than newest, unlike everything else here, because the model is being asked
     * to notice a habit developing and a list handed to it backwards is a list it reads as one.
     *
     * Deduplicated per segment exactly as {@link spokenDuring} is, and for the same reason: a break
     * the model declined and the floor then wrote is two rows and one thing the station said, and a
     * pass told it twice will note the repetition as a habit.
     *
     * `since` is the watermark, exclusive, so a script read by the last pass is not read again.
     * `undefined` means this character has never been read and takes the whole window.
     *
     * **It is a string, and that is not laziness about types.** Postgres keeps a `timestamptz` to the
     * microsecond and Luxon cannot represent one — a `DateTime` round trip truncates to the
     * millisecond, so a watermark taken from a row's own `created_at` always compares as EARLIER than
     * that row and the last script of every window is read again on the next pass, forever. Carrying
     * the column's own text through and casting it back is exact. Measured: without this, the
     * exclusive watermark returned the row it was taken from.
     *
     * **The operator's opinion is in, and it is one clause.** A note distilled from a break the
     * operator thumbed down is the character being taught to repeat the thing that did not land, so
     * a disliked attempt is not read. `is distinct from -1` rather than `<> -1` because the join is
     * a LEFT one and most breaks are unrated: a plain comparison against null answers null, which
     * would drop every break nobody has an opinion about, which is nearly all of them.
     *
     * Only DISLIKE excludes. `liked` and `neutral` read identically, because the pass's question is
     * "is there any reason not to learn from this" rather than "was this good" — a station where
     * only thumbed-up breaks counted would distil from the handful of breaks somebody happened to
     * be listening to, which is a worse bias than the one this removes.
     *
     * The join is on the ATTEMPT that was chosen, outside the `distinct on`. An operator who
     * disliked an earlier attempt for the same segment and left the rewrite alone has said nothing
     * about the rewrite, and the rewrite is what aired.
     *
     * Ratings cascade with `script_history` and that table is swept nightly, so a dislike protects
     * for `render.scriptHistoryDays` and no longer. That is the same horizon everything else in this
     * pass works to.
     */
    async writtenBy(personaKey: string, since: string | undefined, limit: number): Promise<{ id: string; script: string; at: string }[]> {
        if (limit <= 0) return [];

        const rows = await sql<{ id: string; script: string; at: string }>`
            select id, script, at from (
                select distinct on (coalesce(segment_id::text, id::text)) id, script, created_at, created_at::text as at
                from deadair.script_history
                where station_key = ${this.identity.stationKey}
                  and persona_key = ${personaKey}
                  and outcome = 'written'
                  and script is not null
                  ${since === undefined ? sql`` : sql`and created_at > ${since}::timestamptz`}
                order by coalesce(segment_id::text, id::text), created_at desc
            ) said
            left join deadair.script_ratings rated on rated.script_id = said.id and rated.station_key = ${this.identity.stationKey}
            where rated.rating is distinct from -1
            order by said.created_at asc
            limit ${Math.floor(limit)}
        `.execute(this.db);

        return rows.rows.map(row => ({ id: row.id, script: row.script, at: row.at }));
    }

    /**
     * The attempt each of these segments would air, and what the operator thought of it.
     *
     * The newest written attempt, by the same predicate {@link writtenBy} and the stories reader use,
     * so a rating taken from the running order lands on the attempt those two readers judge. An
     * earlier attempt's rating does not carry over: an operator who disliked it has said nothing
     * about the rewrite.
     *
     * A segment with no such attempt has no entry, which is every recording and every break not
     * written yet. No query at all for an order with no segments in it.
     */
    async newestWrittenFor(segmentIds: readonly string[]): Promise<Map<string, { id: string; rating?: number }>> {
        if (segmentIds.length === 0) return new Map();

        const rows = await this.db
            .selectFrom('deadair.scriptHistory')
            .leftJoin('deadair.scriptRatings', join =>
                join
                    .onRef('deadair.scriptRatings.scriptId', '=', 'deadair.scriptHistory.id')
                    .on('deadair.scriptRatings.stationKey', '=', this.identity.stationKey),
            )
            .distinctOn('deadair.scriptHistory.segmentId')
            .select(['deadair.scriptHistory.id as id', 'deadair.scriptHistory.segmentId as segmentId', 'deadair.scriptRatings.rating as rating'])
            .where('deadair.scriptHistory.stationKey', '=', this.identity.stationKey)
            .where('deadair.scriptHistory.segmentId', 'in', [...segmentIds])
            .where('deadair.scriptHistory.outcome', '=', 'written')
            .where('deadair.scriptHistory.script', 'is not', null)
            .orderBy('deadair.scriptHistory.segmentId')
            .orderBy('deadair.scriptHistory.createdAt', 'desc')
            .orderBy('deadair.scriptHistory.id', 'desc')
            .execute();

        return new Map(rows.map(row => [row.segmentId!, { id: row.id, ...(row.rating == null ? {} : { rating: row.rating }) }]));
    }

    /**
     * One page of what the station has written, newest first.
     *
     * A keyset over `(created_at, id)` rather than an offset, for the reason `ActivityRepository`
     * gives: rows arrive at the head continuously, so an offset re-shows a row on every page as the
     * table grows under it. The id is half of it because a model's attempt and the floor's attempt
     * for the same break land in the same millisecond, which is the ordinary case here rather than
     * a rare one.
     *
     * Reads one row more than asked for, so a caller can tell a full page from the end of the table
     * without counting.
     *
     * Filtered on `station_key`, unlike {@link recent}: this is the read a console paginates
     * through, and a page that mixed two stations would be wrong in a way nothing on it could show.
     */
    async page(query: ScriptHistoryPageQuery): Promise<ScriptHistoryEntry[]> {
        if (query.limit <= 0) return [];

        let statement = this.db
            .selectFrom('deadair.scriptHistory')
            .select(HISTORY_COLUMNS)
            // A LEFT join, because most attempts have no opinion on them and a page of history is
            // the whole point. It cannot multiply rows: the ratings table's primary key is one per
            // station per script, and the join carries the station too.
            .leftJoin('deadair.scriptRatings', join =>
                join
                    .onRef('deadair.scriptRatings.scriptId', '=', 'deadair.scriptHistory.id')
                    .on('deadair.scriptRatings.stationKey', '=', this.identity.stationKey),
            )
            .select('deadair.scriptRatings.rating as rating')
            .where('deadair.scriptHistory.stationKey', '=', this.identity.stationKey)
            .orderBy('deadair.scriptHistory.createdAt', 'desc')
            .orderBy('deadair.scriptHistory.id', 'desc')
            .limit(query.limit + 1);

        const cursor = decodeCursor(query.before);
        if (cursor !== undefined) {
            // TABLE-QUALIFIED, for `HISTORY_COLUMNS`' reason, and missed there because this is a raw
            // fragment rather than a column Kysely resolves: `deadair.script_ratings` carries its own
            // `created_at`, so the bare name is "column reference is ambiguous" and the read fails.
            //
            // It failed on the SECOND page alone, since page one sends no cursor and so no predicate.
            // That is why the ratings join shipped looking fine: the console's "Load older" has been a
            // silent no-op ever since, the request 500ing behind a button that stays enabled.
            statement = statement.where(
                sql<boolean>`(deadair.script_history.created_at, deadair.script_history.id) < (${cursor.at.toISO()}::timestamptz, ${cursor.id})`,
            );
        }
        if (query.kind !== undefined) statement = statement.where('kind', '=', query.kind);
        if (query.writer !== undefined) statement = statement.where('writer', '=', query.writer);
        if (query.outcome !== undefined) statement = statement.where('outcome', '=', query.outcome);
        if (query.personaKey !== undefined) statement = statement.where('personaKey', '=', query.personaKey);
        // Newest first like every other read here, rather than the oldest-first walk a single
        // break's attempts would suggest: this is the same page in the same order, narrowed. The
        // handful of rows one segment produces fits on it either way.
        //
        // The one narrowing that is not an equality, because a PRODUCTION airs as one row and was
        // written as several. `planJoined` keeps the beats' words on the joined row for a reader,
        // but nothing ever wrote that row, so every attempt behind a phone-in carries a BEAT's id —
        // and a console linking the running order's own item at it (which is the joined row, since
        // that is what airs) landed on an empty page. So a segment id that names a joined row means
        // "this programme", and one that names anything else still means itself.
        if (query.segmentId !== undefined) statement = statement.where('segmentId', 'in', this.segmentOrItsBeats(query.segmentId));
        if (query.scriptId !== undefined) statement = statement.where('deadair.scriptHistory.id', '=', query.scriptId);

        const rows = await statement.execute();
        return rows.map(row => toEntry(row as ScriptHistoryRow));
    }

    /**
     * The segment ids one segment id stands for: itself, plus every beat of the production it is the
     * joined row of.
     *
     * A subquery rather than a read followed by a second statement, because the answer is only ever
     * used inside {@link page}'s own `where` and a separate round trip would let the two disagree
     * about a production being stitched while the page is being drawn.
     *
     * The inner select is what makes this narrow: it answers a production id only for a row with NO
     * ordinal, so an ordinary break, an imported ident and a single BEAT all fall through to the
     * `id` arm alone. A beat deliberately still means itself — somebody who has clicked into one
     * turn of a phone-in asked about that turn.
     */
    private segmentOrItsBeats(segmentId: string) {
        return this.db
            .selectFrom('deadair.segments')
            .select('deadair.segments.id')
            .where(eb =>
                eb.or([
                    eb('deadair.segments.id', '=', segmentId),
                    eb(
                        'deadair.segments.productionId',
                        '=',
                        eb
                            .selectFrom('deadair.segments as joined')
                            .select('joined.productionId')
                            .where('joined.id', '=', segmentId)
                            .where('joined.productionOrdinal', 'is', null),
                    ),
                ]),
            );
    }

    /**
     * What each presenter has attempted lately, counted by outcome.
     *
     * One scan with three conditional counts rather than three queries, which is the shape
     * `TracksRepository` already uses for its own state tallies: the answer is per persona and per
     * outcome, and asking three times would read the same window three times to slice it.
     *
     * A row with no `persona_key` is kept as its own bucket rather than dropped, because the
     * attempts made while nobody was presenting are real writing the station did — a summary that
     * silently omitted them would not add up against the page that lists the rows themselves.
     *
     * The window is compared against the DATABASE's clock and floored to whole hours, exactly as
     * {@link pruneOlderThanDays} is and for the same reason: an app host whose clock has drifted
     * must not be able to count a different window than the one the rows were written in.
     *
     * `0` or less answers nothing without asking, guarded here rather than only at the caller: the
     * contract's own minimum is a claim about a request, and this is a claim about the statement.
     */
    async outcomeCountsSince(hours: number): Promise<ScriptOutcomeCounts[]> {
        if (hours <= 0) return [];

        const rows = await this.db
            .selectFrom('deadair.scriptHistory')
            .select(eb => [
                'personaKey',
                eb.fn.count<string>(eb.case().when('outcome', '=', 'written').then(1).end()).as('written'),
                eb.fn.count<string>(eb.case().when('outcome', '=', 'declined').then(1).end()).as('declined'),
                eb.fn.count<string>(eb.case().when('outcome', '=', 'failed').then(1).end()).as('failed'),
            ])
            .where('stationKey', '=', this.identity.stationKey)
            .where('createdAt', '>=', sql<DateTime>`now() - ${sql.lit(`${Math.floor(hours)} hours`)}::interval`)
            .groupBy('personaKey')
            .orderBy('personaKey')
            .execute();

        return rows.map(row => ({
            // `== null` because a Kysely read answers `undefined` for a SQL NULL while the generated
            // types call it `T | null`, so neither identity check alone catches the keyless bucket.
            ...(row.personaKey == null ? {} : { personaKey: row.personaKey }),
            written: Number(row.written),
            declined: Number(row.declined),
            failed: Number(row.failed),
        }));
    }

    /**
     * The attempts of a recent window, grouped for {@link foldPerformance}.
     *
     * The reason is cut at {@link DECLINE_QUOTE_MARK} in SQL so a fault that quotes different wording
     * each time groups as one. A literal rather than a parameter, because the same expression appears
     * in the select and the group by, and Postgres cannot tell two parameters are the same text.
     */
    async performanceSince(days: number): Promise<ScriptPerformanceCount[]> {
        if (days <= 0) return [];

        const reason = sql<string | null>`split_part(${sql.ref('deadair.scriptHistory.reason')}, ${sql.lit(DECLINE_QUOTE_MARK)}, 1)`;
        const rows = await this.db
            .selectFrom('deadair.scriptHistory')
            .leftJoin('deadair.scriptRatings', join =>
                join
                    .onRef('deadair.scriptRatings.scriptId', '=', 'deadair.scriptHistory.id')
                    .on('deadair.scriptRatings.stationKey', '=', this.identity.stationKey),
            )
            .select(eb => [
                'deadair.scriptHistory.personaKey as personaKey',
                'deadair.scriptHistory.kind as kind',
                'deadair.scriptHistory.outcome as outcome',
                reason.as('reason'),
                'deadair.scriptRatings.rating as rating',
                eb.fn.countAll<string>().as('count'),
            ])
            .where('deadair.scriptHistory.stationKey', '=', this.identity.stationKey)
            .where('deadair.scriptHistory.createdAt', '>=', sql<DateTime>`now() - ${sql.lit(`${Math.floor(days)} days`)}::interval`)
            .groupBy([
                'deadair.scriptHistory.personaKey',
                'deadair.scriptHistory.kind',
                'deadair.scriptHistory.outcome',
                reason,
                'deadair.scriptRatings.rating',
            ])
            .execute();

        return rows.map(row => ({
            ...(row.personaKey == null ? {} : { personaKey: row.personaKey }),
            kind: row.kind,
            outcome: row.outcome,
            ...(row.reason == null ? {} : { reason: row.reason }),
            ...(row.rating == null ? {} : { rating: row.rating }),
            count: Number(row.count),
        }));
    }

    /**
     * Drop everything older than this many days. Answers how many rows went.
     *
     * `0` or less keeps everything, which is what the setting's own `0` means. Guarded HERE rather
     * than only at the call site, because this is the one statement in the module that deletes
     * anything and "keep it all" must not be reachable as "delete it all" by a caller that forgot.
     *
     * Shaped exactly like `PlayHistoryRepository.prune`, down to the floored literal interval: the
     * window is compared against the database's own clock rather than the app's, so an app whose
     * host has drifted cannot delete a week it should have kept.
     */
    async pruneOlderThanDays(days: number): Promise<number> {
        if (days <= 0) return 0;

        const result = await this.db
            .deleteFrom('deadair.scriptHistory')
            .where('createdAt', '<', sql<DateTime>`now() - ${sql.lit(`${Math.floor(days)} days`)}::interval`)
            .executeTakeFirst();

        return Number(result.numDeletedRows ?? 0);
    }
}
