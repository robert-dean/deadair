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

import { BILLBOARD_CHARTS, chartById, chartSeason } from './billboard.charts.js';
import { CURRENT_EDITION_TTL_MS, EditionCache } from './billboard.editions.js';
import { REQUEST_TIMEOUT_MS, SITE_ROOT } from './billboard.manifest.js';
import { parseChartPage } from './billboard.parse.js';

export { billboardManifest } from './billboard.manifest.js';

/** The chart `testConnection` reads, which is also the one most worth having warm. */
const TEST_CHART = 'hot-100';

/**
 * How old an edition has to be before it is treated as final and cached for good.
 *
 * Billboard dates an edition by the Saturday that ENDS its week and publishes it several days before
 * that, so a date in the last week or so can still be answered by an edition that is about to be
 * replaced. Two weeks is past any of that.
 */
const FINAL_AFTER_MS = 14 * 24 * 60 * 60 * 1000;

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
     * One chart's entries, at most `limit` of them, for the edition `date` falls in.
     *
     * An id this plugin never offered answers `[]`, as the capability asks. A failure to read the page
     * propagates, so the host logs it and counts it against the plugin rather than seeing an empty
     * chart and carrying on as if Billboard had nothing to say.
     *
     * ## Dated editions
     *
     * billboard.com keeps every edition of every chart at `/charts/<chart>/<date>/` and answers any
     * date with the edition for the week it falls in, so a date needs no rounding here. A date before
     * the chart began answers its first edition, which is the nearly-right chart the capability asks
     * for. A date past the latest edition, or one that is not a date at all, answers the current one,
     * for the same reason.
     *
     * A seasonal chart (the Holiday 100) is answered the same way all year, because billboard.com
     * answers a week with no edition with the nearest one it has. See `SEASONS` in
     * `billboard.charts.ts`.
     */
    async fetchChart(query: ChartQuery): Promise<ChartEntry[]> {
        const host = this.host;

        const chart = chartById(query.chartId);
        if (chart === undefined) return [];

        const limit = Math.max(0, Math.floor(query.limit));
        if (limit === 0) return [];

        const entries = await this.edition(host, chart.id, editionDate(query.date));
        return entries.slice(0, limit);
    }

    /** One edition of one chart, from the cache or the site. The current one when `date` is absent. */
    private async edition(host: PluginHost, chartId: string, date?: string, now: number = Date.now()): Promise<ChartEntry[]> {
        const current = `${SITE_ROOT}/charts/${chartId}/`;
        if (date === undefined) {
            return await this.editions.get(chartId, async () => await readEdition(host, current, { chartId }), CURRENT_EDITION_TTL_MS, now);
        }

        // An empty page for a RECENT date is a week Billboard has not published yet, so it falls back
        // to the current edition, read through its own key so the two share one cached copy. An empty
        // page for an old date is the parser no longer understanding the page, and throws: answering
        // it with this week's chart would air today's hits as 1994's, cached for good.
        const final = Date.parse(`${date}T00:00:00Z`) < now - FINAL_AFTER_MS;
        const read = async (): Promise<ChartEntry[]> => {
            const entries = await readEdition(host, `${current}${date}/`, { chartId, emptyIsError: final });
            return entries.length > 0 ? entries : await this.edition(host, chartId, undefined, now);
        };
        return await this.editions.get(`${chartId}@${date}`, read, final ? undefined : CURRENT_EDITION_TTL_MS, now);
    }
}

/**
 * The edition a query asks for, as `YYYY-MM-DD`, or `undefined` for the current one.
 *
 * A value that is not a real calendar date is the current edition rather than an error, and so is a
 * date in the future: no request can answer either better, and the capability says a nearly-right
 * chart beats none.
 */
export function editionDate(value: string | undefined, now: number = Date.now()): string | undefined {
    const date = value?.trim();
    if (date === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined;

    const at = Date.parse(`${date}T00:00:00Z`);
    if (Number.isNaN(at) || new Date(at).toISOString().slice(0, 10) !== date) return undefined;
    if (at > now) return undefined;

    return date;
}

interface ReadOptions {
    /** The chart being read, so an error about a seasonal one can say it is seasonal. */
    chartId: string;
    /** Whether a page with no rows throws. Default true. */
    emptyIsError?: boolean;
}

/**
 * One chart page, fetched and parsed.
 *
 * A page with no rows is thrown rather than answered, unless the caller says otherwise: a current
 * chart always has rows, so none means the layout moved underneath the parser, and that has to reach
 * somebody. A dated page with none is a week not yet published, which the caller handles. For a
 * seasonal chart the error also says when it is published, and is still a fault: billboard.com answers
 * an off-season week with the nearest edition, never with an empty page.
 */
async function readEdition(host: PluginHost, url: string, options: ReadOptions): Promise<ChartEntry[]> {
    const response = await host.fetch(url, { timeoutMs: REQUEST_TIMEOUT_MS, headers: { accept: 'text/html' } });
    if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        throw new PluginError(`billboard.com answered ${response.status} for ${url}`)
            .withCode(response.status === 404 ? 'not_found' : 'upstream')
            .withUpstreamStatus(response.status);
    }

    const entries = parseChartPage(await response.text());
    if (entries.length === 0 && options.emptyIsError !== false) {
        const season = chartSeason(options.chartId);
        const seasonal =
            season === undefined ? '' : ` (Billboard publishes this chart only ${season}, but answers other weeks with its nearest edition)`;
        throw new PluginError(`billboard.com answered ${url} with no chart rows; the page layout may have changed${seasonal}`).withCode('upstream');
    }

    host.logger.debug('billboard read a chart', { url, records: entries.length });
    return entries;
}
