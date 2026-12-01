// A chart page shaped like billboard.com's, for tests. The markup keeps what the parser keys on (the
// row container's class, the title's id, the span after it, the LW / PEAK / WEEKS ON CHART labels,
// each printed twice as the site prints them) and the noise it has to read past (badges, styling
// classes, an svg). The records are invented.

export interface PageRow {
    rank: number;
    title: string;
    /** The credit's inner HTML, links included. */
    credit: string;
    lastWeek?: number;
    peak: number;
    weeks: number;
    badge?: 'NEW' | 'RE-ENTRY';
}

function figures(row: PageRow): string {
    const lastWeek = row.lastWeek === undefined ? '-' : String(row.lastWeek);
    return `
        <li class="lrv-u-width-100p"><div class="u-width-55"><span class="c-span u-color-grey-141">LW</span>
        <ul><li class="o-chart-results-list__item"><span class="c-label a-font-primary-bold-s">${lastWeek}</span></li></ul></div>
        <div class="u-width-55"><span class="c-span">PEAK</span><ul><li><span class="c-label">${row.peak}</span></li></ul></div>
        <div class="u-width-55"><span class="c-span">WEEKS ON CHART</span><ul><li><span class="c-label">${row.weeks}</span></li></ul></div></li>`;
}

export function chartRow(row: PageRow): string {
    const badge = row.badge === undefined ? '' : `<span class="c-label u-background-color-yellow">${row.badge}</span>`;
    return `
<div class="o-chart-results-list-row-container">
  <ul class="o-chart-results-list-row // lrv-a-unstyle-list lrv-u-flex">
    <li class="o-chart-results-list__item // lrv-u-background-color-black">
      <span class="c-label a-font-primary-bold-l u-font-size-32@tablet">
        ${row.rank}
      </span>
      ${badge}
    </li>
    <li class="lrv-u-width-100p">
      <ul class="lrv-a-unstyle-list">
        <li class="o-chart-results-list__item // lrv-u-flex-grow-1">
          <h3 id="title-of-a-story" class="c-title a-no-trucate a-font-primary-bold-s u-letter-spacing-0021">
            ${row.title}
          </h3>
          <span class="c-label a-no-trucate a-font-primary-s lrv-u-font-size-14@mobile-max">
            ${row.credit}
          </span>
        </li>
        <li><div><svg xmlns="http://www.w3.org/2000/svg" width="15" height="15"><path d="M7.5.5 5.8 5.8H.5z"/></svg></div></li>
        ${figures(row)}
      </ul>
    </li>
  </ul>
  <div class="o-chart-results-list-row__details">${figures(row)}<span>Debut Position</span><span>${row.rank}</span></div>
</div>`;
}

/** A whole page: a header carrying the same title id the rows do, the rows, and a footer. */
export function chartPage(rows: readonly PageRow[]): string {
    return `<!doctype html><html><head><title>Chart</title></head><body>
<header><h3 id="title-of-a-story" class="c-title">Not a chart row</h3><span>Week of December 5, 2026</span></header>
<div class="chart-results-list">${rows.map(chartRow).join('\n')}</div>
<footer><script>window.x = "<span>LW</span>";</script><p>12</p></footer>
</body></html>`;
}
