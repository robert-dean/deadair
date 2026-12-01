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
 * Each genre is the plain word or two a brief would use, because the chart share of a refill chooses a chart
 * by finding its name, genre or country in the brief as whole words: "an hour of hip-hop" reaches the
 * R&B/Hip-Hop chart through `hip-hop`, where the chart's full name would never be typed.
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
    {
        id: 'billboard-global-200',
        name: 'Billboard Global 200',
        description: 'The most popular songs worldwide, from streaming and sales in more than 200 territories. Weekly since September 2020.',
    },
    {
        // The slug is the chart's old name, Hot Holiday Songs. Ahead of the genre charts so a brief asking for
        // "Christmas country" reaches this one rather than Hot Country Songs, since the season is the more
        // specific ask. `christmas` rather than `holiday`, because that is the word a December brief uses and
        // "a holiday weekend" in May should not reach it.
        id: 'hot-holiday-songs',
        name: 'Billboard Holiday 100',
        country: 'US',
        genre: 'christmas',
        description:
            'The most popular holiday songs in the US, across streaming, sales and radio. Seasonal: published each year from late November into early January, since December 2011.',
    },
    { id: 'country-songs', name: 'Hot Country Songs', country: 'US', genre: 'country', description: 'The top country songs in the US.' },
    {
        id: 'r-b-hip-hop-songs',
        name: 'Hot R&B/Hip-Hop Songs',
        country: 'US',
        genre: 'hip-hop',
        description: 'The top R&B and hip-hop songs in the US.',
    },
    {
        id: 'rock-songs',
        name: 'Hot Rock & Alternative Songs',
        country: 'US',
        genre: 'rock',
        description: 'The top rock and alternative songs in the US.',
    },
    { id: 'latin-songs', name: 'Hot Latin Songs', country: 'US', genre: 'latin', description: 'The top Latin songs in the US.' },
    {
        id: 'dance-electronic-songs',
        name: 'Hot Dance/Electronic Songs',
        country: 'US',
        genre: 'dance',
        description: 'The top dance and electronic songs in the US.',
    },
    { id: 'pop-songs', name: 'Pop Airplay', country: 'US', genre: 'pop', description: 'The songs most played on US pop radio.' },
    {
        id: 'adult-contemporary',
        name: 'Adult Contemporary',
        country: 'US',
        genre: 'adult contemporary',
        description: 'The songs most played on US adult contemporary radio.',
    },
    { id: 'christian-songs', name: 'Hot Christian Songs', country: 'US', genre: 'christian', description: 'The top Christian songs in the US.' },
];

/** The chart with this id, or `undefined` for one this plugin never offered. */
export function chartById(id: string): ChartDescriptor | undefined {
    return BILLBOARD_CHARTS.find(chart => chart.id === id);
}

/**
 * The seasonal charts and when Billboard publishes them, in words. Kept beside the menu rather than on
 * it because `ChartDescriptor` is the SDK's shape and carries no season.
 *
 * ## What a seasonal chart answers out of season
 *
 * billboard.com never answers a seasonal chart's page with nothing. Out of season its current page is
 * the nearest edition it has, and a dated page for a week with no edition is the edition after that
 * week (the next season's first), or the very first edition for a date before the chart began. So the
 * plugin passes those on as it does any other edition: a nearly-right chart, as the capability asks.
 *
 * That makes an empty page a fault in season and out of it, and it is reported as one (`upstream`,
 * which counts towards the breaker). Calling it "not published this week" instead would hide a
 * redesign from the station for the ten months the chart is out of season, because this chart is not
 * the one `testConnection` reads. The season only adds a sentence to the error, so whoever reads it
 * knows the chart is seasonal before they go looking.
 */
const SEASONS: Readonly<Record<string, string>> = {
    'hot-holiday-songs': 'from late November into early January',
};

/** When a seasonal chart is published, in words, or `undefined` for a chart published all year. */
export function chartSeason(id: string): string | undefined {
    return SEASONS[id];
}
