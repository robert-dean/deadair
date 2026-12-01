import {
    errorText,
    Plugin,
    PluginError,
    type ChartDescriptor,
    type ChartEntry,
    type ChartQuery,
    type ChartsPluginInstance,
    type PluginConnectionResult,
    type PluginHost,
} from '@deadair/plugin-sdk';

import { BILLBOARD_CHARTS, chartById } from './billboard.charts.js';
import { CURRENT_EDITION_TTL_MS, EditionCache } from './billboard.editions.js';
import { REQUEST_TIMEOUT_MS, SITE_ROOT } from './billboard.manifest.js';
import { parseChartPage } from './billboard.parse.js';

export { billboardManifest } from './billboard.manifest.js';

/** The chart `testConnection` reads, which is also the one most worth having warm. */
const TEST_CHART = 'hot-100';

/**
 * Billboard's song charts as a chart source.
 *
 * ## Read from the web page, because there is nothing else
 *
 * Billboard publishes no API. Its chart pages are rendered on the server, so one plain GET of
 * `/charts/<chart>/` answers with every row, figures included, and this reads that HTML. The cost is
 * that the markup is the interface: a redesign can break this without notice, and when it does the
 * plugin says so (an edition with no rows is an error, not an empty chart) rather than answering
 * nothing in a way that looks like a quiet week.
 *
 * ## Names in, names out
 *
 * Like every chart source it returns titles and artists as strings and nothing the station could
 * play directly. The pick path looks each one up, and the dislike veto, the repeat window and the
 * artist spacing apply to it as to anything else, so a chart cannot put on air what the operator
 * forbade.
 */
export class BillboardPlugin extends Plugin implements ChartsPluginInstance {
    private readonly editions = new EditionCache();

    protected async onLoad(): Promise<void> {
        this.host.logger.info('billboard charts ready');
    }

    protected async onUnload(): Promise<void> {
        this.editions.clear();
    }

    /**
     * Reads the Hot 100 and says how many rows it found.
     *
     * A whole chart rather than a cheaper page, because the thing worth knowing is whether this plugin
     * can still READ a chart, and a page that loads but no longer parses is exactly the failure a
     * reachability check would miss. It goes through the cache, so a test is also a warm-up.
     */
    async testConnection(): Promise<PluginConnectionResult> {
        const host = this.host;
        try {
            const entries = await this.edition(host, TEST_CHART);
            return { ok: true, message: `Read the Hot 100 from billboard.com (${entries.length} records). No account or API key is needed.` };
        } catch (error) {
            return { ok: false, message: `Could not read the Hot 100 from billboard.com: ${errorText(error)}` };
        }
    }

    /** The curated menu. No request: the list is this plugin's, not the site's. */
    async listCharts(): Promise<ChartDescriptor[]> {
        return BILLBOARD_CHARTS.map(chart => ({ ...chart }));
    }

    /**
     * One chart's entries, at most `limit` of them.
     *
     * An id this plugin never offered answers `[]`, as the capability asks. A failure to read the page
     * propagates, so the host logs it and counts it against the plugin rather than seeing an empty
     * chart and carrying on as if Billboard had nothing to say.
     */
    async fetchChart(query: ChartQuery): Promise<ChartEntry[]> {
        const host = this.host;

        const chart = chartById(query.chartId);
        if (chart === undefined) return [];

        const limit = Math.max(0, Math.floor(query.limit));
        if (limit === 0) return [];

        const entries = await this.edition(host, chart.id);
        return entries.slice(0, limit);
    }

    /** The current edition of one chart, from the cache or the site. */
    private async edition(host: PluginHost, chartId: string): Promise<ChartEntry[]> {
        return await this.editions.get(chartId, async () => await readEdition(host, `${SITE_ROOT}/charts/${chartId}/`), CURRENT_EDITION_TTL_MS);
    }
}

/**
 * One chart page, fetched and parsed.
 *
 * A page with no rows is thrown rather than answered: a chart that exists always has rows, so none
 * means the layout moved underneath the parser, and that has to reach somebody.
 */
async function readEdition(host: PluginHost, url: string): Promise<ChartEntry[]> {
    const response = await host.fetch(url, { timeoutMs: REQUEST_TIMEOUT_MS, headers: { accept: 'text/html' } });
    if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        throw new PluginError(`billboard.com answered ${response.status} for ${url}`)
            .withCode(response.status === 404 ? 'not_found' : 'upstream')
            .withUpstreamStatus(response.status);
    }

    const entries = parseChartPage(await response.text());
    if (entries.length === 0) {
        throw new PluginError(`billboard.com answered ${url} with no chart rows; the page layout may have changed`).withCode('upstream');
    }

    host.logger.debug('billboard read a chart', { url, records: entries.length });
    return entries;
}
