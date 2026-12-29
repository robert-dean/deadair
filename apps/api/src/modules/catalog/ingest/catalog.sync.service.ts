import { Injectable } from 'injectkit';
import { AppConfig } from '@maroonedsoftware/appconfig';
import { JobBroker } from '@maroonedsoftware/jobbroker';
import { Logger } from '@maroonedsoftware/logger';
import type { ProviderPage, ProviderPlaylist, ProviderTrack } from '@deadair/plugin-sdk';
import { asCatalogPlugin, type CatalogPlugin } from '#modules/plugins/plugin.capabilities.js';
import { pluginsWith } from '#modules/plugins/plugin.selection.js';
import { PluginInvoker } from '#modules/plugins/plugin.invoker.js';
import { PluginRegistry } from '#modules/plugins/plugin.registry.js';
import { CatalogResolverService } from './catalog.resolver.service.js';
import { HiddenPlaylistsRepository, hiddenPlaylistKey } from '../hidden.playlists.repository.js';
import { ProviderPlaylistsRepository, type ProviderPlaylistRead } from '../provider.playlists.repository.js';
import { resolveSweepMaxPercent, SWEEP_MAX_PERCENT_KEY, type SweepOutcome } from './catalog.sweep.guard.js';
import { serverkitErrorText } from '#modules/shared/error.text.js';
import { PLUGIN_PAGE_SIZE, pluginPages } from '#modules/plugins/plugin.paging.js';

/**
 * Pages the catalog walk reads from one list before it gives up: a million items at fifty a page.
 *
 * Its own number rather than the shared `PLUGIN_MAX_PAGES`, which is sized for a list collected
 * into one response. This walk streams, so the only thing a cap buys it is an end to a provider that
 * ignores `offset` without repeating itself, and a provider that repeats is caught at its second page
 * anyway. The shared 10,000 stopped a terabyte library at its first 10,000 tracks, which a Subsonic
 * server hands over alphabetically, so the station shuffled the records whose titles start with a digit
 * or an A or a B and never saw the rest.
 */
export const CATALOG_SYNC_MAX_PAGES = 20_000;

/** What one plugin's walk produced. */
export interface PluginSyncSummary {
    pluginId: string;
    /** Playlists walked. The list they came from is kept whole when it was read to the end. */
    playlists: number;
    /** Playlists whose tracks were not asked for, because the provider says they have not changed. */
    unchanged: number;
    /** Provider items read, including repeats across playlists. Nothing from an unchanged playlist. */
    items: number;
    /** Canonical tracks that did not exist before this run. */
    created: number;
    /** Distinct provider tracks bound, i.e. `items` less the repeats. */
    bound: number;
    /** Items that could not become catalog rows, by reason. */
    skipped: number;
    /**
     * What the missing sweep did, or declined to do. `undefined` when it did not run at all, which
     * is every walk that ended early — see {@link CatalogSyncService.syncPlugin}.
     *
     * One field rather than a count beside a refusal, because those are two spellings of the same
     * fact and two spellings of one fact eventually disagree.
     */
    sweep?: SweepOutcome;
    /** Why the walk ended early, if it did. */
    error?: string;
}

/**
 * Fills the local catalog from every plugin that can be browsed.
 *
 * The shape of this is dictated by what a provider will actually tell you.
 * `MusicProviderCatalog` has no "list everything" — the methods are search, get
 * one, list playlists, get a playlist's tracks — so playlists are the only
 * enumeration path there is, and "the catalog" means everything reachable
 * through the connected account's playlists.
 *
 * A provider's playlists never become the station's. `deadair.playlists` is for
 * playlists deadair owns; this walks a provider's and keeps their tracks. What
 * it does keep about the playlists is the list itself, whole and as the
 * provider gave it (`deadair.provider_playlist_listings`), because the Library
 * page answers from that rather than asking every provider while an operator
 * waits. Another thing the station records about a provider's playlist is
 * that an operator hid it (`deadair.hidden_playlists`), and a hidden one is not
 * walked. It also keeps, per playlist, the revision it last read to the end and
 * the ids bound from it (`deadair.provider_playlist_reads`), so an unchanged one
 * is not read again.
 *
 * Everything here is sequential — plugins one at a time, pages one at a time —
 * which is the point rather than an oversight. The upstreams are rate limited,
 * a job has no user waiting on it, and fanning out would spend the plugin's
 * whole rate budget in the first second of an hourly run.
 *
 * Uses `PluginRegistry` and `PluginInvoker` directly rather than
 * `PlaylistsService`: that one calls every plugin concurrently, reads only the
 * first page, and flattens failures into `CatalogSourceError` entries — which
 * would cost this the per-plugin success signal the missing sweep depends on.
 */
@Injectable()
export class CatalogSyncService {
    constructor(
        private readonly pluginRegistry: PluginRegistry,
        private readonly pluginInvoker: PluginInvoker,
        private readonly resolver: CatalogResolverService,
        private readonly hidden: HiddenPlaylistsRepository,
        private readonly listings: ProviderPlaylistsRepository,
        private readonly jobBroker: JobBroker,
        private readonly config: AppConfig,
        private readonly logger: Logger,
    ) {}

    /**
     * Walks every catalog-capable plugin, or just one.
     *
     * A plugin that throws is reported and stepped over: one dead upstream must
     * not cost the run every other provider's catalog.
     *
     * @param pluginId - Narrows to a single plugin. Absent means all of them.
     * @param signal - Checked between plugins and between pages, so a shutdown
     *   or a cancellation stops within one page rather than one run.
     * @param options - `reread` reads every playlist whether or not it changed, for an operator who
     *   asked for exactly that.
     */
    async syncAll(pluginId?: string, signal?: AbortSignal, options: { reread?: boolean } = {}): Promise<PluginSyncSummary[]> {
        const candidates = this.catalogPlugins(pluginId);
        if (candidates.length === 0) {
            // Routine, not exceptional: the runner starts before
            // `PluginsModule.ready` initializes plugins, so an early run
            // legitimately sees none.
            this.logger.info('catalog sync found no catalog-capable plugins', { requested: pluginId });
            return [];
        }

        // Read once for the whole run rather than per plugin. `AppConfig` is a live
        // view, so a setting edited between two providers would otherwise judge
        // them by two different rules within one run, and the log would give
        // nobody a way to work out which.
        const maxPercent = resolveSweepMaxPercent(this.config.get(SWEEP_MAX_PERCENT_KEY));

        const summaries: PluginSyncSummary[] = [];
        for (const candidate of candidates) {
            if (signal?.aborted) {
                this.logger.info('catalog sync stopping, cancelled', { remaining: candidates.length - summaries.length });
                break;
            }
            summaries.push(await this.syncPlugin(candidate, maxPercent, options.reread === true, signal));
        }

        await this.followUp(summaries);
        return summaries;
    }

    /**
     * Walks one playlist, for an operator who has just changed it upstream and does not want to
     * wait for the whole library to be read again.
     *
     * **It never sweeps, and that is the whole difference from {@link syncPlugin}.** The sweep is an
     * argument about what a walk of EVERYTHING a plugin offers saw, and one playlist's tracks are a
     * small fraction of that: swept against them, every record the station holds from anywhere else
     * on that provider would read as gone, or the proportional guard would refuse every time and put
     * a warning on the feed for a walk that did nothing wrong. So a record taken out of this playlist
     * stays until the next whole walk judges it, which is the same wait it had before this existed.
     *
     * A hidden playlist is refused rather than read, for the reason {@link syncPlugin} skips one:
     * hiding it says it is not part of this station's library. A truncated walk still ingested what
     * it read, and says so in `error` as the whole walk does.
     *
     * @returns One summary, or none when the plugin is not a catalog that can be called right now.
     */
    async syncPlaylist(pluginId: string, playlistId: string, signal?: AbortSignal): Promise<PluginSyncSummary[]> {
        const [candidate] = this.catalogPlugins(pluginId);
        if (!candidate) {
            this.logger.info('catalog sync of one playlist found no such catalog plugin', { plugin: pluginId, playlist: playlistId });
            return [];
        }

        const summary: PluginSyncSummary = { pluginId, playlists: 1, unchanged: 0, items: 0, created: 0, bound: 0, skipped: 0 };
        const seen = new Set<string>();
        let truncated = false;
        const onTruncated = () => {
            truncated = true;
        };

        try {
            const hidden = await this.hidden.keys();
            if (hidden.has(hiddenPlaylistKey(pluginId, playlistId))) {
                summary.error = 'hidden';
                this.logger.info('not reading a playlist the operator hid', { plugin: pluginId, playlist: playlistId });
                return [summary];
            }

            for await (const track of this.playlistTracks(candidate, playlistId, onTruncated, signal)) {
                summary.items++;
                if (seen.has(track.id)) continue;
                seen.add(track.id);
                await this.ingest(pluginId, track, summary);
            }
        } catch (error) {
            summary.error = serverkitErrorText(error);
            this.logger.warn('catalog sync could not finish a playlist', {
                plugin: pluginId,
                playlist: playlistId,
                error: summary.error,
                ...this.counts(summary),
            });
        }

        if (summary.error === undefined && signal?.aborted) summary.error = 'cancelled';
        if (summary.error === undefined && truncated) summary.error = 'truncated';
        if (summary.error === undefined) {
            this.logger.info('catalog sync finished a playlist', { plugin: pluginId, playlist: playlistId, ...this.counts(summary) });
        }

        // Whatever did get ingested is real, so the follow-ups run on a partial walk too.
        await this.followUp([summary]);
        return [summary];
    }

    /** The three passes a walk that created tracks hands on to. Each decides for itself whether to run. */
    private async followUp(summaries: readonly PluginSyncSummary[]): Promise<void> {
        await this.retryPlaceholders(summaries);
        await this.enrichNewTracks(summaries);
        await this.cacheNewArt(summaries);
    }

    /**
     * Asks the art sweep to run, on the same "only if this changed something"
     * rule as its two siblings: a walk that created nothing brought in no new
     * cover, and the ten-minute schedule already covers everything else.
     *
     * Best-effort for the same reason, and more so than either of them: art is
     * a nicety, and until it is cached the console simply shows the provider's
     * own URL as it always has.
     */
    private async cacheNewArt(summaries: readonly PluginSyncSummary[]): Promise<void> {
        const created = summaries.reduce((total, summary) => total + summary.created, 0);
        if (created === 0) return;

        try {
            await this.jobBroker.send('catalog.cache_art', {});
        } catch (error) {
            this.logger.warn('could not queue the art cache pass', { error: serverkitErrorText(error), created });
        }
    }

    /**
     * Asks the enrichment walk to run, on the same "only if this changed
     * something" rule as {@link retryPlaceholders} and for the same reason: a
     * track that already exists is either enriched or already queued by the
     * cron, and a run that created nothing has given the walk no new work.
     *
     * Best-effort in the same way, too. The enqueue is not atomic with the rows
     * just written, and enrichment is the least urgent thing this station does:
     * the quarter-hourly schedule picks up anything a failed send missed.
     */
    private async enrichNewTracks(summaries: readonly PluginSyncSummary[]): Promise<void> {
        const created = summaries.reduce((total, summary) => total + summary.created, 0);
        if (created === 0) return;

        try {
            await this.jobBroker.send('catalog.enrich', {});
        } catch (error) {
            this.logger.warn('could not queue the enrichment pass', { error: serverkitErrorText(error), created });
        }
    }

    /**
     * Asks the placeholder pass to run, but only if this walk gave it something
     * new to work with.
     *
     * Unresolved playlist rows can only start resolving when the library gains
     * tracks it did not have, so a run that created none has changed no answer
     * and the pass would re-read the same rows to the same conclusion.
     *
     * Best-effort on purpose. The enqueue is not in a transaction with the rows
     * just written (a plain job's `PgBossConnectionProvider` is the pooled one),
     * so it cannot be atomic with them, and a failure to send is not worth
     * failing a successful sync over: the next run that creates anything sends
     * again, and the placeholders are unharmed by waiting.
     */
    private async retryPlaceholders(summaries: readonly PluginSyncSummary[]): Promise<void> {
        const created = summaries.reduce((total, summary) => total + summary.created, 0);
        if (created === 0) return;

        try {
            await this.jobBroker.send('catalog.resolve_placeholders', {});
        } catch (error) {
            this.logger.warn('could not queue the placeholder pass', { error: serverkitErrorText(error), created });
        }
    }

    /**
     * One plugin's walk: every readable playlist, every page of it, every track
     * ingested, then the sweep for what this plugin stopped offering.
     *
     * A playlist an operator hid is not read at all, which is what hiding one is
     * FOR: it says the playlist is not part of this station's library. The sweep
     * follows from that on purpose. A record found only in hidden playlists never
     * reaches `seen`, so the sweep treats it as gone from this provider, exactly as
     * it would had the playlist been deleted upstream, and under the same
     * `too-many` guard. A record that is also in a playlist still shown is seen
     * there and untouched.
     *
     * A playlist the provider says has not changed since it was last read to the end is not read
     * again: its records are counted as seen from what was kept (see `CatalogResolverService.resightTracks`). Each read is
     * kept as it finishes rather than at the end, so a walk stopped by a rate limit leaves the next one
     * less to do. Without that, a library too big for the allowance starts over every hour and
     * never gets past the same playlist.
     *
     * The sweep runs only on a clean walk. A walk that threw saw an unknown
     * fraction of the library, and marking everything it missed as missing would
     * turn one failed HTTP page into a catalog-wide outage.
     *
     * **There are three ways a walk is not clean and only two of them announce
     * themselves.** A throw and a cancellation both arrive here as control flow.
     * A walk that ran out of pages does not: `pluginPages` yields its last item
     * and returns like any other, so for as long as this existed a provider that
     * ignores `offset`, or a library past the page cap, produced a summary
     * indistinguishable from a complete run and swept everything the cap cut
     * off. That is the third one, and `truncated` is how it gets here.
     */
    private async syncPlugin(candidate: CatalogPlugin, maxPercent: number, reread: boolean, signal?: AbortSignal): Promise<PluginSyncSummary> {
        const pluginId = candidate.record.id;
        const summary: PluginSyncSummary = { pluginId, playlists: 0, unchanged: 0, items: 0, created: 0, bound: 0, skipped: 0 };
        // Provider ids seen this run: both the sweep's input and the guard that
        // keeps one track appearing in three playlists from being ingested three times.
        const seen = new Set<string>();
        // The ones of those that were bound. A playlist holding any other kind is not kept as read.
        const bound = new Set<string>();
        // Set by any page walk that stopped at the cap — the playlist list or any
        // one playlist's tracks. One flag for the whole plugin rather than one per
        // generator, because the question it answers is about this walk's evidence
        // as a whole and any single truncation ruins it.
        let truncated = false;
        const onTruncated = () => {
            truncated = true;
        };

        try {
            // Inside the try: a walk that cannot tell which playlists were hidden would read them
            // and ingest what the operator asked to leave out, so it fails like any other walk that
            // could not finish, and nothing is swept.
            const hidden = await this.hidden.keys();

            // The whole list first, then the tracks, so the list can be kept the moment it is
            // complete: the Library page reads it from there, and it should not wait on a walk of
            // every track, nor lose it to a track page that fails half an hour in.
            let listTruncated = false;
            const playlists: ProviderPlaylist[] = [];
            const onListTruncated = () => {
                listTruncated = true;
                onTruncated();
            };
            for await (const playlist of this.playlists(candidate, onListTruncated, signal)) playlists.push(playlist);
            if (!listTruncated && !signal?.aborted) await this.keepListing(pluginId, playlists);

            const reads = reread ? new Map<string, ProviderPlaylistRead>() : await this.keptReads(pluginId);

            // The playlists that can be kept as read go first. The others are read whole on every walk, so
            // an allowance that runs out inside a long one would otherwise stop every walk at the same
            // place, with whatever is listed after it never reached.
            const ordered = [...playlists].sort((a, b) => Number(a.revision === undefined) - Number(b.revision === undefined));
            for (const playlist of ordered) {
                if (signal?.aborted) break;
                summary.playlists++;
                if (hidden.has(hiddenPlaylistKey(pluginId, playlist.id))) {
                    this.logger.debug('skipping a playlist the operator hid', { plugin: pluginId, playlist: playlist.id });
                    continue;
                }
                if (!this.isReadable(playlist)) {
                    this.logger.debug('skipping a playlist the account may not read', { plugin: pluginId, playlist: playlist.id });
                    continue;
                }

                const read = reads.get(playlist.id);
                if (read !== undefined && read.revision === playlist.revision && (await this.resolver.resightTracks(pluginId, read.externalIds))) {
                    summary.unchanged++;
                    for (const id of read.externalIds) {
                        seen.add(id);
                        bound.add(id);
                    }
                    continue;
                }

                let playlistTruncated = false;
                const onPlaylistTruncated = () => {
                    playlistTruncated = true;
                    onTruncated();
                };
                const held = new Set<string>();
                let allBound = true;
                for await (const track of this.playlistTracks(candidate, playlist.id, onPlaylistTruncated, signal)) {
                    summary.items++;
                    if (!seen.has(track.id)) {
                        seen.add(track.id);
                        if (await this.ingest(pluginId, track, summary)) bound.add(track.id);
                    }
                    if (bound.has(track.id)) held.add(track.id);
                    else allBound = false;
                }
                // A cancelled walk ends the loop above as quietly as a finished one does. And an item that
                // could not be bound may be a provider's bad minute rather than a fact about the record:
                // kept without it, the read would have the sweep retire a copy the playlist still holds.
                if (playlist.revision !== undefined && allBound && !playlistTruncated && !signal?.aborted) {
                    await this.keepRead(pluginId, playlist.id, { revision: playlist.revision, externalIds: [...held] });
                }
            }
        } catch (error) {
            summary.error = serverkitErrorText(error);
            this.logger.warn('catalog sync could not finish a plugin', { plugin: pluginId, error: summary.error, ...this.counts(summary) });
            return summary;
        }

        if (signal?.aborted) {
            // Same reasoning as a throw: a cancelled walk is a partial one, and
            // a partial walk must not be read as "this is the whole library".
            summary.error = 'cancelled';
            return summary;
        }

        if (truncated) {
            // And the same again. `pluginPages` has already said so at `warn`
            // with the plugin and the operation; what is recorded here is the
            // consequence, which is that this run gets no opinion about what the
            // provider stopped offering.
            summary.error = 'truncated';
            this.logger.warn('catalog sync stopped at the page cap, so it will not sweep this plugin', {
                plugin: pluginId,
                ...this.counts(summary),
            });
            return summary;
        }

        const sweep = await this.resolver.markMissing(pluginId, [...seen], maxPercent);
        summary.sweep = sweep;

        if (sweep.kind === 'refused' && sweep.reason === 'too-many') {
            // At `warn` and once, on the bench's rule: the station has just
            // declined to do something it was asked to, and nothing else will
            // mention it. The job turns this into a feed entry as well, because
            // the operator who needs to know is not reading logs.
            this.logger.warn('catalog sync recognised too little of a library to sweep it', {
                plugin: pluginId,
                known: sweep.known,
                unseen: sweep.unseen,
                ...this.counts(summary),
            });
            return summary;
        }

        this.logger.info('catalog sync finished a plugin', {
            plugin: pluginId,
            ...this.counts(summary),
            swept: sweep.kind === 'swept' ? sweep.swept : 0,
        });
        return summary;
    }

    /** One item into the catalog. Answers whether the station now has a binding for it. */
    private async ingest(pluginId: string, track: ProviderTrack, summary: PluginSyncSummary): Promise<boolean> {
        const result = await this.resolver.ingestTrack(pluginId, track);
        if (result.status === 'skipped') {
            summary.skipped++;
            this.logger.debug('skipping an item that cannot become a catalog row', {
                plugin: pluginId,
                external: track.id,
                title: track.title,
                reason: result.reason,
            });
            return false;
        }
        summary.bound++;
        if (result.created) summary.created++;
        return true;
    }

    /**
     * What earlier walks read, or nothing when it cannot be looked up: every playlist is then read,
     * which is slow and correct.
     */
    private async keptReads(pluginId: string): Promise<Map<string, ProviderPlaylistRead>> {
        try {
            return await this.listings.reads(pluginId);
        } catch (error) {
            this.logger.warn('could not look up earlier playlist reads; reading every playlist', {
                plugin: pluginId,
                error: serverkitErrorText(error),
            });
            return new Map();
        }
    }

    /** Best-effort, like {@link keepListing}: losing it costs the next walk one playlist's requests. */
    private async keepRead(pluginId: string, playlistId: string, read: ProviderPlaylistRead): Promise<void> {
        try {
            await this.listings.putRead(pluginId, playlistId, read);
        } catch (error) {
            this.logger.warn('could not keep a playlist read', { plugin: pluginId, playlist: playlistId, error: serverkitErrorText(error) });
        }
    }

    /**
     * Keep the list of playlists this walk read, for the Library page to answer from.
     *
     * Only ever a list read to the end: the caller skips this for a list that stopped at the page
     * cap or was cancelled, because the stored list is replaced whole and a partial one would drop
     * every playlist it missed from the page. A list that failed outright never gets here.
     *
     * Best-effort. The page falls back to asking the provider for a source with nothing stored, and
     * a walk that has already read the list must not give up the library over where it keeps a copy
     * of it.
     */
    private async keepListing(pluginId: string, playlists: readonly ProviderPlaylist[]): Promise<void> {
        try {
            await this.listings.put(pluginId, playlists);
            await this.listings.pruneReads(
                pluginId,
                playlists.map(playlist => playlist.id),
            );
        } catch (error) {
            this.logger.warn('could not keep the playlist listing a walk read', { plugin: pluginId, error: serverkitErrorText(error) });
        }
    }

    /** Every playlist the plugin offers, one page at a time. */
    private async *playlists(candidate: CatalogPlugin, onTruncated: () => void, signal?: AbortSignal): AsyncGenerator<ProviderPlaylist> {
        yield* this.pages(
            candidate,
            'catalog.listPlaylists',
            offset => candidate.instance.listPlaylists!({ limit: PLUGIN_PAGE_SIZE, offset }),
            onTruncated,
            signal,
        );
    }

    /** Every track in one playlist, one page at a time. */
    private async *playlistTracks(
        candidate: CatalogPlugin,
        playlistId: string,
        onTruncated: () => void,
        signal?: AbortSignal,
    ): AsyncGenerator<ProviderTrack> {
        yield* this.pages(
            candidate,
            'catalog.getPlaylistTracks',
            offset => candidate.instance.getPlaylistTracks!(playlistId, { limit: PLUGIN_PAGE_SIZE, offset }),
            onTruncated,
            signal,
        );
    }

    /**
     * {@link pluginPages} for this walk: the plugin's id, what an operator loses if it is cut short,
     * and how the caller finds out that it was.
     *
     * `onTruncated` is required here rather than optional as it is on the request, because this walk
     * is the caller that cannot afford to omit it. See {@link syncPlugin}.
     */
    private pages<T extends { id: string }>(
        candidate: CatalogPlugin,
        op: string,
        fetch: (offset: number) => Promise<T[] | ProviderPage<T>>,
        onTruncated: () => void,
        signal?: AbortSignal,
    ): AsyncGenerator<T> {
        return pluginPages(
            this.pluginInvoker,
            this.logger,
            {
                pluginId: candidate.record.id,
                op,
                incomplete: 'its catalog',
                onTruncated,
                signal,
                maxPages: CATALOG_SYNC_MAX_PAGES,
                keyOf: item => item.id,
            },
            fetch,
        );
    }

    /**
     * Whether it is worth asking for this playlist's tracks.
     *
     * Absent permissions and empty permissions are different answers, and the
     * SDK is explicit about it: `undefined` means the provider did not say (most
     * of them), while `[]` means it was asked and permits nothing. Only an
     * explicit list that omits `read` is a refusal — treating "did not say" as
     * one would skip every playlist on every provider that has no such concept.
     */
    private isReadable(playlist: ProviderPlaylist): boolean {
        return playlist.permissions === undefined || playlist.permissions.includes('read');
    }

    /** Active, catalog-capable plugins, optionally narrowed to one id. */
    private catalogPlugins(pluginId?: string): CatalogPlugin[] {
        return pluginsWith(pluginId ? [this.pluginRegistry.get(pluginId)] : this.pluginRegistry.list(), asCatalogPlugin);
    }

    private counts(summary: PluginSyncSummary): Record<string, number> {
        return {
            playlists: summary.playlists,
            unchanged: summary.unchanged,
            items: summary.items,
            bound: summary.bound,
            created: summary.created,
            skipped: summary.skipped,
        };
    }
}
