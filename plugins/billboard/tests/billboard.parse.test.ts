import { describe, expect, it } from 'vitest';

import { creditPieces, parseChartPage } from '../src/billboard.parse.js';
import { chartPage } from './billboard.page.js';

describe('reading a chart page', () => {
    it('reads every row with its figures, ranked as the page ranks them', () => {
        const html = chartPage([
            {
                rank: 1,
                title: 'Lantern Song',
                credit: '<a href="https://www.billboard.com/artist/mara-quill/">Mara Quill</a>',
                lastWeek: 2,
                peak: 1,
                weeks: 14,
            },
            { rank: 2, title: 'Northbound', credit: 'Harlan Voss &amp; The Night Shift', lastWeek: 1, peak: 1, weeks: 30 },
        ]);

        expect(parseChartPage(html)).toEqual([
            { rank: 1, title: 'Lantern Song', artist: 'Mara Quill', peak: 1, weeksOn: 14, lastWeek: 2 },
            { rank: 2, title: 'Northbound', artist: 'Harlan Voss & The Night Shift', peak: 1, weeksOn: 30, lastWeek: 1 },
        ]);
    });

    it('decodes entities in titles and credits', () => {
        const html = chartPage([
            { rank: 1, title: 'Don&#039;t Say &quot;Never&quot;', credit: 'Ash, Birch &amp; Cedar', peak: 1, weeks: 1, lastWeek: 1 },
        ]);
        expect(parseChartPage(html)[0]).toMatchObject({ title: `Don't Say "Never"`, artist: 'Ash, Birch & Cedar' });
    });

    it('leaves last week off a new entry rather than calling it zero, and reads past the badge for the rank', () => {
        const html = chartPage([{ rank: 7, title: 'First Light', credit: 'Nell Arden', peak: 7, weeks: 1, badge: 'NEW' }]);
        const [entry] = parseChartPage(html);

        expect(entry).toEqual({ rank: 7, title: 'First Light', artist: 'Nell Arden', peak: 7, weeksOn: 1 });
        expect(entry).not.toHaveProperty('lastWeek');
    });

    it('splits a credit at its links and carries the guests as featuring', () => {
        const html = chartPage([
            {
                rank: 3,
                title: 'Tidewater',
                credit: 'Dorian Pike &amp; <a href="https://www.billboard.com/artist/juno-vale/">Juno Vale</a>',
                peak: 3,
                weeks: 2,
                lastWeek: 9,
            },
        ]);

        expect(parseChartPage(html)[0]).toMatchObject({ artist: 'Dorian Pike', featuring: ['Juno Vale'] });
    });

    it('skips a row it cannot read and keeps the ranks of the rest', () => {
        const html = chartPage([
            { rank: 1, title: 'Lantern Song', credit: 'Mara Quill', peak: 1, weeks: 3, lastWeek: 1 },
            { rank: 2, title: 'Nobody Sang It', credit: '', peak: 2, weeks: 3, lastWeek: 2 },
            { rank: 3, title: 'Northbound', credit: 'Nell Arden', peak: 3, weeks: 3, lastWeek: 3 },
        ]);

        expect(parseChartPage(html).map(entry => entry.rank)).toEqual([1, 3]);
    });

    it('answers no rows for a page with none, such as an edition past the latest', () => {
        expect(parseChartPage(chartPage([]))).toEqual([]);
        expect(parseChartPage('<html><body>Something else entirely</body></html>')).toEqual([]);
    });
});

describe('cutting a credit into runs', () => {
    it('marks linked text and keeps the text around it in order', () => {
        expect(creditPieces('Kestrel, <a href="/a">Wren Atlas</a>, <a href="/b">Ivo</a> &amp; Moth')).toEqual([
            { text: 'Kestrel,', linked: false },
            { text: 'Wren Atlas', linked: true },
            { text: ',', linked: false },
            { text: 'Ivo', linked: true },
            { text: '& Moth', linked: false },
        ]);
    });
});
