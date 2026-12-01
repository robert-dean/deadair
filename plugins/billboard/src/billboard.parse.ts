import { decodeEntities, type ChartEntry } from '@deadair/plugin-sdk';

import { splitCredit, type CreditPiece } from './billboard.credit.js';

/**
 * The class every chart row's container carries, and the one thing the page is cut on.
 *
 * billboard.com renders a chart as HTML on the server with no JSON beside it, so the markup IS the
 * interface. Everything this file keys on is a class or an id that names what it marks (a row, the
 * title) or a label the reader sees ("LW", "PEAK"), rather than a styling class, because styling
 * classes are what a redesign changes first.
 */
const ROW_MARKER = 'o-chart-results-list-row-container';

/** The row's title. The id is reused once per row, which is why it is only read inside one. */
const TITLE = /id="title-of-a-story"[^>]*>([\s\S]*?)<\/h3>/;

/** The credit: the first span after the title's heading closes. */
const CREDIT_AFTER_TITLE = /^\s*<span\b[^>]*>([\s\S]*?)<\/span>/;

const LINK = /<a\b[^>]*>([\s\S]*?)<\/a>/g;
const TAG = /<[^>]*>/g;

/**
 * Every row of one chart page, ranked as the page ranks them.
 *
 * An empty array means the page held no rows, which is either an edition that does not exist (a date
 * past the latest one) or a page whose layout this no longer understands. The caller decides which.
 *
 * A row this cannot read (no title, no artist, no rank) is skipped rather than guessed at, and the
 * ranks are the page's own rather than renumbered, so a skipped row leaves a gap instead of moving
 * every record below it up a place.
 */
export function parseChartPage(html: string): ChartEntry[] {
    const entries: ChartEntry[] = [];

    for (const row of html.split(ROW_MARKER).slice(1)) {
        const entry = parseRow(row);
        if (entry !== undefined) entries.push(entry);
    }

    return entries;
}

function parseRow(row: string): ChartEntry | undefined {
    const title = TITLE.exec(row);
    if (title?.index === undefined) return undefined;

    const titleText = textOf(title[1] ?? '');
    const before = row.slice(0, title.index);
    const after = row.slice(title.index + title[0].length);

    const rank = firstNumber(textsOf(before));
    const credit = CREDIT_AFTER_TITLE.exec(after);
    const { artist, featuring } = splitCredit(creditPieces(credit?.[1] ?? ''));

    if (rank === undefined || titleText.length === 0 || artist.length === 0) return undefined;

    const figures = textsOf(after);
    const lastWeek = figureAfter(figures, 'LW');
    const peak = figureAfter(figures, 'PEAK');
    const weeksOn = figureAfter(figures, 'WEEKS ON CHART');

    return {
        rank,
        title: titleText,
        artist,
        ...(featuring.length === 0 ? {} : { featuring }),
        ...(peak === undefined ? {} : { peak }),
        ...(weeksOn === undefined ? {} : { weeksOn }),
        ...(lastWeek === undefined ? {} : { lastWeek }),
    };
}

/**
 * The credit's HTML as linked and unlinked runs, in order. See `splitCredit` for why the links
 * matter.
 */
export function creditPieces(html: string): CreditPiece[] {
    const pieces: CreditPiece[] = [];
    let at = 0;

    for (const link of html.matchAll(LINK)) {
        pieces.push({ text: textOf(html.slice(at, link.index)), linked: false });
        pieces.push({ text: textOf(link[1] ?? ''), linked: true });
        at = link.index + link[0].length;
    }
    pieces.push({ text: textOf(html.slice(at)), linked: false });

    return pieces.filter(piece => piece.text.length > 0);
}

/**
 * The number printed after a label ("LW", then "12").
 *
 * The first occurrence only: each row prints its figures twice (once for wide screens and once in
 * the expanded detail) and they agree. A dash, which is what a new entry shows for last week, is
 * absent rather than zero.
 */
function figureAfter(texts: readonly string[], label: string): number | undefined {
    const at = texts.indexOf(label);
    if (at < 0) return undefined;
    return wholeNumber(texts[at + 1]);
}

function firstNumber(texts: readonly string[]): number | undefined {
    for (const text of texts) {
        const value = wholeNumber(text);
        if (value !== undefined) return value;
    }
    return undefined;
}

function wholeNumber(text: string | undefined): number | undefined {
    if (text === undefined || !/^\d+$/.test(text)) return undefined;
    const value = Number(text);
    return value > 0 ? value : undefined;
}

/** Every run of visible text in a fragment, decoded and trimmed, empty runs dropped. */
function textsOf(html: string): string[] {
    return html
        .split(TAG)
        .map(textOf)
        .filter(text => text.length > 0);
}

function textOf(html: string): string {
    return decodeEntities(html.replace(TAG, ' ')).replace(/\s+/g, ' ').trim();
}
