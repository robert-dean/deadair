import type { ChartDescriptor } from '@deadair/plugin-sdk';

/**
 * The charts this plugin offers, in the order an operator reads them.
 *
 * ## A curated list, not the site's index
 *
 * billboard.com lists a few dozen charts, and most of them are not records: the Billboard 200 and
 * every other album chart rank albums, the Artist 100 ranks people, and the producer and songwriter
 * charts rank credits. A chart entry here is a title and an artist the station can look up and play,
 * so only the song charts belong on the menu. Reading the index at runtime would also put whatever
 * Billboard adds next on an operator's menu without anybody checking it parses.
 *
 * The id IS the chart's path segment on the site. The host qualifies it with the plugin id before
 * anything outside sees it, so a short flat id is right, and keeping it equal to the slug means there
 * is no second table to drift out of step with the first.
 *
 * The Hot 100 is first on purpose: a caller with no preference takes the first chart on the menu.
 */
export const BILLBOARD_CHARTS: readonly ChartDescriptor[] = [
    {
        id: 'hot-100',
        name: 'Billboard Hot 100',
        country: 'US',
        description: 'The most popular songs in the US this week, across sales, streaming and radio. Weekly since August 1958.',
    },
];

/** The chart with this id, or `undefined` for one this plugin never offered. */
export function chartById(id: string): ChartDescriptor | undefined {
    return BILLBOARD_CHARTS.find(chart => chart.id === id);
}
