// When two wordings of a news story are one story. The pairs are modelled on ones the station's own
// roster carried on 2026-11-06 and 2026-11-07, teasers reworded, so each test is a case the rule was
// set against rather than one invented to pass it.

import { describe, expect, it } from 'vitest';

import {
    joins,
    readsNames,
    sameStory,
    signatureOf,
    storyOverlap,
    StoryRarity,
    type StorySignature,
    updateOn,
} from '../../../src/modules/director/story.signature.js';

type Story = { headline: string; summary?: string; body?: string };

/** A day's other news, so rarity is measured against a window rather than two stories alone. */
const BACKGROUND: Story[] = [
    { headline: 'Trump allies weigh a response after the midterm losses', summary: 'Advisers to President Trump met on Thursday.' },
    { headline: 'Trump signs order on federal hiring', summary: 'The order from President Trump takes effect next month.' },
    { headline: 'Trump administration appeals ruling on tariffs', summary: 'Lawyers for the Trump administration filed late on Friday.' },
    { headline: 'Trump pick for ambassador faces questions', summary: 'Senators questioned the nominee Trump chose last week.' },
    { headline: 'Trump says he will visit the border', summary: 'The trip was announced by Trump on social media.' },
    { headline: 'Storms bring flooding to the Southeast', summary: 'Rivers rose overnight across Georgia and Tennessee.' },
    { headline: 'Scientists find a new species of deep-sea coral', summary: 'The coral was found off the coast of Chile.' },
];

const window = (...stories: Story[]): { signatures: StorySignature[]; rarity: StoryRarity } => {
    const signatures = [...stories, ...BACKGROUND].map(story => signatureOf(story));
    return { signatures, rarity: new StoryRarity(signatures) };
};

const CORNELL_BBC: Story = {
    headline: "Cornell faculty pass no-confidence vote over leadership's handling of Jane Doe allegations",
    summary:
        'The resolution passed by the academic staff on Friday is largely symbolic, as the faculty have no power to remove the leadership of the university.',
};
const CORNELL_PBS: Story = {
    headline: "Cornell faculty vote 'no confidence' in university leadership after alleged fraternity gang rape",
    summary:
        "The faculty body has no power over the university's leaders, but the resolution was meant to be more than symbolic, its backers at Cornell said.",
};
const CORNELL_LAWSUIT: Story = {
    headline: '4 Cornell lawsuit defendants join effort to oust Letitia James from criminal investigation',
    summary: 'Four people named in a lawsuit over an alleged gang rape at Cornell University asked a court to remove the attorney general.',
};

describe('sameStory', () => {
    it('joins one event two newsrooms headlined differently, on one rare name and the words around it', () => {
        const { signatures, rarity } = window(CORNELL_BBC, CORNELL_PBS);
        const evidence = sameStory(signatures[0]!, signatures[1]!, rarity);

        expect(evidence?.names).toEqual(['cornell']);
        expect(evidence?.words).toEqual(expect.arrayContaining(['faculty', 'resolution', 'symbolic']));
    });

    it('joins on two rare names alone', () => {
        const { signatures, rarity } = window(
            {
                headline: "Pope in 'pretty good health' as he starts Latin America tour",
                summary: 'Pope Leo travels to Uruguay three weeks after surgery.',
            },
            {
                headline: "What to know about Pope Leo XIV's trip to Uruguay, Argentina and Peru",
                summary: 'He returns to the continent where he was a missionary.',
            },
        );

        expect(sameStory(signatures[0]!, signatures[1]!, rarity)?.names).toHaveLength(2);
    });

    it('counts one name written two ways once, so a lawsuit is not joined to a vote', () => {
        const { signatures, rarity } = window(CORNELL_LAWSUIT, CORNELL_PBS);
        const overlap = storyOverlap(signatures[0]!, signatures[1]!, rarity);

        expect(overlap.names).toHaveLength(1);
        expect(joins(overlap)).toBe(false);
    });

    it('takes no evidence from a name half the window carries', () => {
        const { signatures, rarity } = window(
            { headline: 'Trump names a new envoy to the talks in Geneva', summary: 'The envoy will lead negotiations with partners.' },
            { headline: 'Trump envoy talks stall over negotiations with partners', summary: 'Geneva talks broke up without agreement.' },
        );
        const overlap = storyOverlap(signatures[0]!, signatures[1]!, rarity);

        expect(overlap.names).not.toContain('trump');
        expect(overlap.words).not.toContain('trump');
    });

    it('needs more than one rare name and a few ordinary words', () => {
        // Measured: two stories about Elon Musk's companies shared his name and three ordinary words.
        const { signatures, rarity } = window(
            {
                headline: 'Elon Musk appears to signal the end of the road for Cybertruck',
                summary: 'Elon Musk said the next plan was building taxis.',
            },
            {
                headline: "Starlink Mobile: all the news on SpaceX's carrier ambitions",
                summary: 'The company owned by Elon Musk has a plan for building its next network.',
            },
        );

        expect(sameStory(signatures[0]!, signatures[1]!, rarity)).toBeUndefined();
    });

    it('joins on a shared vulnerability identifier alone', () => {
        const { signatures, rarity } = window(
            { headline: 'Patch now: router flaw under attack', summary: 'The bug, CVE-2026-41234, lets an attacker in remotely.' },
            { headline: 'Agency warns of exploited firmware bug', summary: 'Tracked as cve-2026-41234, it affects older models.' },
        );

        expect(sameStory(signatures[0]!, signatures[1]!, rarity)?.ids).toEqual(['cve-2026-41234']);
    });

    it('answers the same whichever story is asked first', () => {
        const { signatures, rarity } = window(CORNELL_BBC, CORNELL_PBS);

        expect(sameStory(signatures[1]!, signatures[0]!, rarity)?.names).toEqual(sameStory(signatures[0]!, signatures[1]!, rarity)?.names);
    });
});

describe('signatureOf', () => {
    it('reads no names from a Title Case headline, where every word is capitalised', () => {
        const signature = signatureOf({ headline: 'Missouri Voters Just Made It Much Harder for Lawmakers to Overturn Initiatives' });

        expect(signature.names).toEqual([]);
        expect(signature.tokens).toEqual(expect.arrayContaining(['missouri', 'voter', 'lawmaker']));
    });

    it('reads no names from a teaser that only repeats its headline', () => {
        const headline = 'Texas School Voucher Program Could Be Unrecognizable, Says Democratic Lawmaker';
        const signature = signatureOf({ headline, summary: `The post ${headline} appeared first on ProPublica.` });

        expect(signature.names).toEqual(['propublica']);
    });

    it('keeps a run of capitalised words together as one name', () => {
        const signature = signatureOf({
            headline: 'Stephen Miller will replace Susie Wiles as chief of staff',
            summary: 'The change at the White House follows the midterm losses.',
        });

        expect(signature.names).toEqual(expect.arrayContaining(['stephen miller', 'susie wile', 'white house']));
    });

    it('drops years and one-digit figures, and keeps the rest of the numbers', () => {
        const signature = signatureOf({ headline: 'Newsom will commute all 548 death sentences in 2026, 3 aides say' });

        expect(signature.tokens).toContain('548');
        expect(signature.tokens).not.toContain('2026');
        expect(signature.tokens).not.toContain('3');
    });

    it('reads no names at all for a station whose language capitalises every noun', () => {
        expect(signatureOf(CORNELL_BBC, { names: false }).names).toEqual([]);
    });

    it('is plain data, so the read log can store it as it is', () => {
        const signature = signatureOf(CORNELL_PBS);

        expect(JSON.parse(JSON.stringify(signature))).toEqual(signature);
    });
});

describe('readsNames', () => {
    it('reads names in English and in languages that capitalise only names', () => {
        expect(readsNames(undefined)).toBe(true);
        expect(readsNames('fr')).toBe(true);
        expect(readsNames('pt-br')).toBe(true);
    });

    it('reads none in German, where a capital marks every noun', () => {
        expect(readsNames('de')).toBe(false);
        expect(readsNames('de-at')).toBe(false);
    });
});

// Modelled on the Texas Hill Country floods of July 2025 and a market selloff and its rebound: one
// story to `sameStory` each time, and the second of each the news that had moved.
describe('updateOn', () => {
    const FLOODS_FIRST: Story = {
        headline: 'At least 24 dead and girls missing from summer camp after Texas floods',
        summary: 'The Guadalupe River rose 26 feet in 45 minutes before dawn in Kerr County, officials said.',
    };
    const FLOODS_LATER = { headline: 'Death toll from Texas floods climbs to 104 as search for missing campers goes on' };
    const SELLOFF: Story = { headline: 'Dow tumbles 1,600 points as tariff fears grip Wall Street', summary: 'Stocks had their worst day in years.' };
    const REBOUND = { headline: 'Dow rebounds 1,100 points as Wall Street steadies after the rout' };

    const READ_AT = Date.parse('2026-12-16T09:00:00Z');
    const earlier = (story: Story): { known: readonly string[]; readAt: number } => ({ known: signatureOf(story).tokens, readAt: READ_AT });

    it('calls a story published after the read, whose headline brings a new figure, an update', () => {
        expect(updateOn({ ...FLOODS_LATER, publishedAt: '2026-12-16T21:00:00Z' }, earlier(FLOODS_FIRST))).toEqual({ figures: ['104'] });
        expect(updateOn({ ...REBOUND, publishedAt: '2026-12-17T15:00:00Z' }, earlier(SELLOFF))).toEqual({ figures: ['1100'] });
    });

    it('calls a wording already published when the station read the first one the same news, whatever its figures', () => {
        expect(updateOn({ ...FLOODS_LATER, publishedAt: '2026-12-16T08:30:00Z' }, earlier(FLOODS_FIRST))).toBeUndefined();
        expect(updateOn({ ...FLOODS_LATER, publishedAt: '2026-12-16T09:00:00Z' }, earlier(FLOODS_FIRST))).toBeUndefined();
    });

    it('calls nothing an update when the publisher gave no date it can be judged by', () => {
        expect(updateOn(FLOODS_LATER, earlier(FLOODS_FIRST))).toBeUndefined();
        expect(updateOn({ ...FLOODS_LATER, publishedAt: 'yesterday' }, earlier(FLOODS_FIRST))).toBeUndefined();
    });

    it('calls a later headline with no figure, or only figures already heard, the same news', () => {
        const later = '2026-12-16T21:00:00Z';
        expect(
            updateOn({ headline: 'Texas floods: what we know about the camp girls still missing', publishedAt: later }, earlier(FLOODS_FIRST)),
        ).toBeUndefined();
        // 26 feet was in the first story's teaser, so the listener has heard it.
        expect(updateOn({ headline: 'How the Guadalupe rose 26 feet before dawn', publishedAt: later }, earlier(FLOODS_FIRST))).toBeUndefined();
        expect(
            updateOn({ headline: 'News Wrap: floods in Texas, tariffs on Wall Street', publishedAt: later }, earlier(FLOODS_FIRST)),
        ).toBeUndefined();
    });

    it('takes no clock time, no named thing with a number in it and no single digit as a figure that moved', () => {
        const later = '2026-12-16T21:00:00Z';
        const first = earlier(FLOODS_FIRST);
        expect(updateOn({ headline: 'Kerr County officials to brief reporters at 14:00 on the floods', publishedAt: later }, first)).toBeUndefined();
        expect(updateOn({ headline: 'Kerr County officials to brief reporters at 5pm', publishedAt: later }, first)).toBeUndefined();
        expect(updateOn({ headline: 'Texas floods: Covid-19 era shelters reopen for 3 families', publishedAt: later }, first)).toBeUndefined();
    });

    it('reads "1,600" as one figure, so it is neither "1,100" nor a new "600"', () => {
        expect(signatureOf(SELLOFF).tokens).toContain('1600');
        expect(updateOn({ headline: 'Dow tumbles 1,600 points in a day', publishedAt: '2026-12-17T15:00:00Z' }, earlier(SELLOFF))).toBeUndefined();
    });

    it('calls nothing dated after the bulletin being written an update, for a feed whose clock runs ahead', () => {
        const now = Date.parse('2026-12-16T12:00:00Z');
        expect(updateOn({ ...FLOODS_LATER, publishedAt: '2026-12-16T18:00:00Z' }, earlier(FLOODS_FIRST), now)).toBeUndefined();
        expect(updateOn({ ...FLOODS_LATER, publishedAt: '2026-12-16T11:00:00Z' }, earlier(FLOODS_FIRST), now)).toEqual({ figures: ['104'] });
    });

    it('takes no year and no vulnerability identifier as a figure that moved', () => {
        const first = earlier({ headline: 'Exchange servers under attack through a new flaw', summary: 'Microsoft has not yet shipped a patch.' });
        expect(
            updateOn({ headline: 'Microsoft patches CVE-2026-21345 in its 2026 Exchange update', publishedAt: '2026-12-17T10:00:00Z' }, first),
        ).toBeUndefined();
    });
});
