import { Injectable } from 'injectkit';
import { AppConfig } from '@maroonedsoftware/appconfig';
import { Logger } from '@maroonedsoftware/logger';
import type { ChartEntry } from '@deadair/plugin-sdk';
import { type ChartsPlugin } from '#modules/plugins/plugin.capabilities.js';
import { PROVIDER_CAPABILITIES, pluginsInOrder } from '#modules/plugins/plugin.providers.js';
import { PluginInvoker } from '#modules/plugins/plugin.invoker.js';
import { PluginRegistry } from '#modules/plugins/plugin.registry.js';
import { errorText } from '#modules/shared/error.text.js';
import { qualifyChartId, splitChartId } from './chart.ids.js';
import { STATION_CHART_QUALIFIER, StationChartSource, type HostChartEntry } from './station.chart.source.js';
import type { ChartPage, ChartQuery, StationChart, StationChartList } from './types/charts.types.js';
import { clampLimit } from '#modules/shared/limit.clamp.js';

/**
 * What {@link ChartsService.fetchChartOrReason} found: the chart's entries, or why there were none to find.
 *
 * `notAChart` is an id with no plugin half, `noPlugin` names a plugin that is not installed, active
 * and charts-capable, and `failed` is a plugin (or the station's own chart) that threw.
 */
export type ChartRead = { read: true; entries: HostChartEntry[] } | { read: false; why: 'notAChart' | 'noPlugin' | 'failed' };

/**
 * What is popular, as the station can see it: every chart every installed
 * plugin offers, under ids that say which plugin offered them.
 *
 * ## A menu, not a merge
 *
 * Enrichment fans out and reconciles, because several sources describing one
 * record is more knowledge about that record. Charts do not work that way: two
 * services' top forties are two published documents, and combining them would
 * produce a ranking nobody stands behind. So this enumerates and never merges,
 * there is no `priority` on the capability, and choosing between charts is the
 * operator picking an id rather than the host deciding.
 *
 * ## It reads and nothing else
 *
 * Nothing here schedules, ingests or writes. A chart entry is a title and an
 * artist as strings, and turning one into something the station plays is the
 * pick path's job — where the dislike veto, the repeat window and the artist
 * spacing already live. Keeping that boundary is what stops a chart plugin from
 * being able to put a record on air that the operator forbade.
 *
 * ## The station's own charts sit on the same menu
 *
 * `StationChartSource` offers a weekly chart and a favourites list worked out from what the station
 * itself aired and was asked for, under the `station` qualifier where a plugin id would be. They are
 * listed LAST, after every plugin's, so whatever a caller picked by taking the first chart on the
 * menu before they existed it still picks. {@link hasCharts} still answers for plugins alone: it
 * gates the model's chart tool and the refill's chart share, and neither should start doing
 * something on a station that installed nothing because the station has a history.
 *
 * ## A plugin that cannot answer contributes nothing
 *
 * Every call into a plugin is caught and logged rather than thrown, the same
 * rule `ToolRegistry` applies to a source that cannot say what it offers: a
 * chart service being down should cost its own rows and not the operator's
 * whole menu.
 */
@Injectable()
export class ChartsService {
    constructor(
        private readonly pluginRegistry: PluginRegistry,
        private readonly pluginInvoker: PluginInvoker,
        private readonly config: AppConfig,
        private readonly logger: Logger,
        private readonly station: StationChartSource,
    ) {}

    /**
     * Whether a chart PLUGIN can answer, for a caller deciding whether to offer the feature.
     *
     * The station's own charts are always there and deliberately do not count; see the class comment.
     */
    hasCharts(): boolean {
        return this.plugins().length > 0;
    }

    /**
     * {@link listCharts} as the console reads it.
     *
     * Thin on purpose, and separate rather than folded in, because the two
     * callers want different things from the same answer: a route wants the
     * contract's wrapper object, and the tool and the generator want the list.
     * Shaping one for the other is how a wrapper ends up in a model's context.
     */
    async readCharts(): Promise<StationChartList> {
        return { charts: await this.listCharts() };
    }

    /**
     * {@link fetchChart} as the console reads it.
     *
     * A chart nothing could read is an empty page and a 200, not a 404. The
     * plugin that owns the id may be reloading, its upstream may be down, and
     * neither of those is the operator having asked for something that does not
     * exist — which is what a 404 would tell them.
     */
    async readChart(id: string, query: ChartQuery): Promise<ChartPage> {
        const entries = await this.fetchChart(id, query.limit ?? MAX_CHART_ENTRIES, query.date);

        return {
            chartId: id,
            records: entries.map(entry => ({
                rank: entry.rank,
                title: entry.title,
                artist: entry.artist,
                ...(entry.featuring === undefined ? {} : { featuring: entry.featuring }),
                ...(entry.album === undefined ? {} : { album: entry.album }),
                ...(entry.year === undefined ? {} : { year: entry.year }),
                ...chartFigures(entry),
            })),
        };
    }

    /**
     * What a chart is called, for a presenter to say: "number seven on the Hot 100".
     *
     * Never throws and never refuses: this is a label, and a menu that could not be read leaves a
     * record's placing without a name rather than leaving it off the air. One `listCharts`, which
     * is one call per charts plugin.
     */
    async nameOf(qualifiedId: string): Promise<string | undefined> {
        try {
            return (await this.listCharts()).find(chart => chart.id === qualifiedId)?.name;
        } catch (error) {
            this.logger.info(`charts: could not read the chart menu to name a chart (${errorText(error)})`);
            return undefined;
        }
    }

    /**
     * Every chart on offer, with its id qualified by the plugin that named it.
     *
     * `StationChart` is the CONTRACT's type rather than one of this module's
     * own: a chart is a thing the console draws a list of, and a second
     * hand-written shape beside the generated one is two places for a field to
     * be added to. `pluginId` rides alongside the qualified id so a console
     * grouping charts by service does not have to know the qualification scheme.
     *
     * Ordered by plugin and then by the order the plugin itself gave, because
     * that order is a decision somebody made — a service listing its national
     * charts by size is telling the operator something — and re-sorting by name
     * would throw it away for no gain.
     */
    async listCharts(): Promise<StationChart[]> {
        const charts: StationChart[] = [];

        for (const plugin of this.plugins()) {
            // A plugin that called itself `station` would put its charts under the station's own
            // ids, where `fetchChart` answers with the station's: two menu entries that read the same
            // and play one of them. Its charts are left off rather than shown and never reachable.
            if (plugin.record.id === STATION_CHART_QUALIFIER) continue;
            let offered;
            try {
                offered = await this.pluginInvoker.invoke(plugin.record.id, 'charts.listCharts', async () => plugin.instance.listCharts());
            } catch (error) {
                this.logger.info(`charts: a plugin could not say what it offers (${plugin.record.id}: ${errorText(error)})`);
                continue;
            }

            for (const chart of offered ?? []) {
                if (!chart?.id || !chart.name) continue;
                charts.push({
                    id: qualifyChartId(plugin.record.id, chart.id),
                    pluginId: plugin.record.id,
                    name: chart.name,
                    ...(chart.country === undefined ? {} : { country: chart.country }),
                    ...(chart.genre === undefined ? {} : { genre: chart.genre }),
                    ...(chart.description === undefined ? {} : { description: chart.description }),
                });
            }
        }

        // Last, so the menu's first entry is whatever it was before the station had charts of its own.
        charts.push(...this.station.charts());
        return charts;
    }

    /**
     * A qualified id for the chart of one style, from the first plugin that publishes one.
     *
     * The naming step {@link listCharts} cannot do. A service ranking by tag has a chart for every
     * word anybody has applied, so the menu deliberately holds none of them and the endpoint was
     * unreachable to anything that could only ask for ids it had been shown.
     *
     * FIRST match rather than all of them, unlike `listCharts`, because the caller wants one chart
     * for a style rather than a menu to choose from. Which plugin that is comes from
     * `charts.providerOrder`, so it is the operator's preference — this comment claimed as much
     * for a while before the setting existed, when "first" was alphabetical by plugin id and the
     * station's taste in chart services was an accident of spelling. It is also why nothing here
     * asks whether the chart HAS entries: that costs a request the caller is about to make anyway,
     * and an empty chart and a missing one are the same outcome to a DJ.
     *
     * `undefined` when nothing publishes style charts, which is ordinary: `ChartsProvider.styleChartId`
     * is optional and a service with only national charts legitimately has none.
     */
    async styleChart(style: string): Promise<string | undefined> {
        const wanted = style.trim();
        if (wanted.length === 0) return undefined;

        for (const plugin of this.plugins()) {
            // Synchronous on the capability and still invoked through the invoker, because it is
            // plugin code either way: the deadline, the error flattening and the log line are the
            // same ones every other call across this boundary gets.
            let chartId: string | undefined;
            try {
                chartId = await this.pluginInvoker.invoke(plugin.record.id, 'charts.styleChartId', async () =>
                    plugin.instance.styleChartId?.(wanted),
                );
            } catch (error) {
                this.logger.info(`charts: a plugin could not name a style chart (${plugin.record.id}: ${errorText(error)})`);
                continue;
            }

            if (chartId) return qualifyChartId(plugin.record.id, chartId);
        }

        return undefined;
    }

    /**
     * One chart's entries, ranked.
     *
     * `[]` covers every way of having no answer: an id that is not qualified, a
     * plugin that is not installed or not active, and a plugin that failed. They
     * are one outcome to every caller here — the tool tells the model it found
     * nothing, and the generator names nothing and lets the chain top up — and
     * the log line is where the difference lives. A caller for whom the
     * difference IS the outcome reads {@link fetchChartOrReason} instead.
     *
     * `limit` is passed through rather than enforced afterwards, because a
     * plugin that can ask its upstream for ten should not fetch two hundred and
     * throw them away. It is also clamped here, since a caller's limit reaches
     * a third party's API as a page size.
     */
    async fetchChart(qualifiedId: string, limit: number, date?: string): Promise<HostChartEntry[]> {
        const read = await this.fetchChartOrReason(qualifiedId, limit, date);
        return read.read ? read.entries : [];
    }

    /**
     * {@link fetchChart}, saying apart a chart that was READ and had nothing on it from one that
     * could not be read at all.
     *
     * Airing a chart is the caller that needs this. A chart read and found empty (a seasonal chart out
     * of its season) is the source's own verdict, and the schedule keeps what is on rather than
     * overrule it. A chart whose plugin is switched off, quarantined or failing is a read that never
     * happened, and the schedule starts the block from its brief instead. Flattened, the second looked
     * like the first, and a quarantined provider held the previous show on air through a whole block.
     */
    async fetchChartOrReason(qualifiedId: string, limit: number, date?: string): Promise<ChartRead> {
        const address = splitChartId(qualifiedId);
        if (!address) {
            this.logger.info(`charts: "${qualifiedId}" is not a chart id (expected "pluginId:chartId")`);
            return { read: false, why: 'notAChart' };
        }

        if (address.pluginId === STATION_CHART_QUALIFIER) {
            try {
                return { read: true, entries: await this.station.fetch(address.chartId, clampLimit(limit, MAX_CHART_ENTRIES), date) };
            } catch (error) {
                this.logger.warn(`charts: the station's own chart could not be read (${qualifiedId}: ${errorText(error)})`);
                return { read: false, why: 'failed' };
            }
        }

        const plugin = this.plugins().find(candidate => candidate.record.id === address.pluginId);
        if (!plugin) {
            this.logger.info(`charts: no active plugin called "${address.pluginId}" can serve a chart`);
            return { read: false, why: 'noPlugin' };
        }

        try {
            const entries = await this.pluginInvoker.invoke(plugin.record.id, 'charts.fetchChart', async () =>
                plugin.instance.fetchChart({
                    chartId: address.chartId,
                    limit: clampLimit(limit, MAX_CHART_ENTRIES),
                    ...(date === undefined ? {} : { date }),
                }),
            );

            return {
                read: true,
                entries: (entries ?? [])
                    .filter(entry => entry?.title?.trim() && entry.artist?.trim())
                    .slice(0, clampLimit(limit, MAX_CHART_ENTRIES))
                    .map(withoutStationRecord),
            };
        } catch (error) {
            this.logger.info(`charts: a chart could not be fetched (${qualifiedId}: ${errorText(error)})`);
            return { read: false, why: 'failed' };
        }
    }

    /**
     * Every plugin that can serve a chart right now, in the order they are asked.
     *
     * The operator's order first, then everything unlisted alphabetically,
     * which is what this sorted by before the setting existed. It decides the
     * order of the menu {@link listCharts} builds, and it decides outright which
     * plugin answers {@link styleChart}.
     */
    private plugins(): ChartsPlugin[] {
        return pluginsInOrder(this.pluginRegistry.list(), this.config, PROVIDER_CAPABILITIES.charts);
    }
}

/**
 * The three optional figures of an entry, each only where it is a positive whole number.
 *
 * They come from somebody else's service, and the contract holds a position to `int(min=1)`: a
 * plugin answering a `lastWeek` of 0 or a peak of 2.5 failed the whole page's response validation
 * rather than losing the one field. `chartPicks` makes the same judgement for what a presenter reads.
 */
export const chartFigures = (entry: Pick<ChartEntry, 'peak' | 'weeksOn' | 'lastWeek'>): Pick<ChartEntry, 'peak' | 'weeksOn' | 'lastWeek'> => ({
    ...(isPosition(entry.peak) ? { peak: entry.peak } : {}),
    ...(isPosition(entry.weeksOn) ? { weeksOn: entry.weeksOn } : {}),
    ...(isPosition(entry.lastWeek) ? { lastWeek: entry.lastWeek } : {}),
});

const isPosition = (value: number | undefined): value is number => value !== undefined && Number.isInteger(value) && value > 0;

/**
 * A plugin's entry with anything claiming to be the station's own record taken off.
 *
 * `station` is a claim about what aired HERE, which a presenter reads out as a fact, and only the
 * host's own chart may make it. A plugin is code somebody else wrote and its answer is an object at
 * run time whatever its type says, so the field is removed rather than trusted to be absent.
 */
const withoutStationRecord = (entry: ChartEntry): ChartEntry => {
    if (!('station' in entry)) return entry;
    const { station: _ignored, ...rest } = entry as HostChartEntry;
    return rest;
};

/**
 * How many entries a chart may be asked for.
 *
 * A ceiling rather than a page size: this number reaches somebody else's API,
 * and a caller that asks for a thousand is asking a third party for a thousand.
 */
export const MAX_CHART_ENTRIES = 100;
