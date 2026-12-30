import { Injectable } from 'injectkit';
import { CatalogResolverRepository } from '#modules/catalog/ingest/catalog.resolver.repository.js';
import { inTurns } from '#modules/shared/in.turns.js';
import type { NewPlaylistRow, PlaylistSnapshot } from './station.playlists.repository.js';
import type { PlaylistImportEntry, PlaylistImportPlan } from './types/station.playlists.types.js';

/**
 * The most records one import takes, unless it asks for the source {@link PlaylistImportOptions.whole | whole}.
 *
 * This bounds what one paste, link or upload can make an operator wait on and read through before
 * agreeing to it. Beyond it the source is cut rather than refused, and the plan says so: a long
 * list is a real thing to want, and its first thousand records are still a playlist.
 */
export const MAX_IMPORT_ENTRIES = 1000;

/** One record a source names, before anything has asked the library about it. */
export interface PlaylistImportEntryInput extends PlaylistSnapshot {
    /** The provider's copy this record was read from, when the source was a provider's. */
    origin?: { pluginId: string; externalId: string };
}

/** A source read into the terms every source shares. */
export interface PlaylistImportEntrySource {
    name: string;
    prompt: string;
    entries: PlaylistImportEntryInput[];
    /** Lines of the source that named no record at all. */
    skipped: number;
    notices: string[];
    /** The plugin the whole source was cloned from, for the playlist's badge. */
    originPluginId?: string;
}

/** How a source is taken, apart from what it is. */
export interface PlaylistImportOptions {
    /** What to call the playlist, over the name the source gives it. */
    name?: string;
    /**
     * Take every record, however many there are, rather than the first {@link MAX_IMPORT_ENTRIES}.
     *
     * For a caller that is putting back what a station had, where a cut would lose records nobody
     * chose to leave out: a backup. Said by the caller and never worked out from the source, since the
     * same file imported on its own from the playlists page is an ordinary import with the ordinary limit.
     */
    whole?: boolean;
}

/** A plan, and the rows importing it would write, decided together so the two cannot disagree. */
export interface PlannedImport {
    plan: PlaylistImportPlan;
    rows: NewPlaylistRow[];
}

/**
 * Decides what a source would become here, for the preview and the import alike.
 *
 * One planner behind two verbs, on the persona import's rule: the preview is the decision rather than
 * a forecast of it, because the import runs this same code on the same source.
 *
 * It only ever LOOKS. The library is asked whether it holds each record, by the provider copy first
 * when the source names one (an exact answer to an exact question) and then by the resolver's own
 * keys, which are the ones `PickResolver` and the play history already agree on. It is asked about the
 * whole list at once, many records to a statement (`findTracks`). Nothing is
 * searched for at a provider and nothing is ingested: a preview an operator is waiting on must not
 * cost a search per miss, and a record found here is one the station already has.
 */
@Injectable()
export class PlaylistImportPlanner {
    constructor(private readonly resolver: CatalogResolverRepository) {}

    async plan(source: PlaylistImportEntrySource, options: PlaylistImportOptions = {}): Promise<PlannedImport> {
        const notices = [...source.notices];
        let entries = source.entries;
        if (options.whole !== true && entries.length > MAX_IMPORT_ENTRIES) {
            notices.push(`this source names ${entries.length} records, and an import takes the first ${MAX_IMPORT_ENTRIES}`);
            entries = entries.slice(0, MAX_IMPORT_ENTRIES);
        }

        const planned: PlaylistImportEntry[] = [];
        const rows: NewPlaylistRow[] = [];

        const held = await this.resolver.findTracks(
            entries.map(entry => ({ identity: snapshotOf(entry), ...(entry.origin === undefined ? {} : { origin: entry.origin }) })),
        );

        for await (const [position, entry] of inTurns(entries.entries())) {
            const trackId = held[position];
            const described = { position, title: entry.title, artists: entry.artists };

            if (trackId !== undefined) {
                planned.push({ ...described, outcome: 'matched', trackId });
                rows.push({ trackId });
                continue;
            }

            planned.push({ ...described, outcome: entry.origin === undefined ? 'toLookUp' : 'toAdd' });
            rows.push({ snapshot: snapshotOf(entry), ...(entry.origin === undefined ? {} : { origin: entry.origin }) });
        }

        if (entries.length === 0) notices.push('this source names no records, so the playlist would be empty');

        return {
            plan: {
                name: options.name ?? source.name,
                matched: planned.filter(entry => entry.outcome === 'matched').length,
                toAdd: planned.filter(entry => entry.outcome === 'toAdd').length,
                toLookUp: planned.filter(entry => entry.outcome === 'toLookUp').length,
                skipped: source.skipped,
                entries: planned,
                notices,
            },
            rows,
        };
    }
}

/** What a placeholder keeps of an entry: the description, and nothing about where it came from. */
function snapshotOf(entry: PlaylistImportEntryInput): PlaylistSnapshot {
    return {
        title: entry.title,
        artists: entry.artists,
        ...(entry.album === undefined ? {} : { album: entry.album }),
        ...(entry.durationMs === undefined ? {} : { durationMs: entry.durationMs }),
        ...(entry.isrc === undefined ? {} : { isrc: entry.isrc }),
    };
}
