// The station identifies a chart record by its title and its LEAD artist, so the split is the part
// of this plugin a mistake in costs the most: a duo cut in half and a duet left whole both resolve to
// nothing. The names here are invented; the shapes are the ones billboard.com prints.

import { describe, expect, it } from 'vitest';

import { splitCredit, type CreditPiece } from '../src/billboard.credit.js';

const text = (value: string): CreditPiece => ({ text: value, linked: false });
const link = (value: string): CreditPiece => ({ text: value, linked: true });

describe('a credit nothing in is linked', () => {
    it('keeps an act with an ampersand in its name whole', () => {
        expect(splitCredit([text('Harlan Voss & The Night Shift')])).toEqual({ artist: 'Harlan Voss & The Night Shift', featuring: [] });
    });

    it('keeps a comma-and-ampersand act whole, which is how a classic trio is credited', () => {
        expect(splitCredit([text('Ash, Birch & Cedar')])).toEqual({ artist: 'Ash, Birch & Cedar', featuring: [] });
    });

    it('keeps "And" and "+" inside a name', () => {
        expect(splitCredit([text('Cause And Remedy')]).artist).toBe('Cause And Remedy');
        expect(splitCredit([text('Dell + Shaw')]).artist).toBe('Dell + Shaw');
    });

    it('splits at Featuring', () => {
        expect(splitCredit([text('Mara Quill Featuring Theo Brandt')])).toEqual({ artist: 'Mara Quill', featuring: ['Theo Brandt'] });
    });

    it('splits at With, which is how a duet and a backing orchestra are both credited', () => {
        expect(splitCredit([text('Nell Arden With Otto Kray')])).toEqual({ artist: 'Nell Arden', featuring: ['Otto Kray'] });
    });

    it('splits at a lowercase x and vs., and keeps a capital X that ends a name', () => {
        expect(splitCredit([text('Rook x Pell')])).toEqual({ artist: 'Rook', featuring: ['Pell'] });
        expect(splitCredit([text('Rook vs. Pell')])).toEqual({ artist: 'Rook', featuring: ['Pell'] });
        expect(splitCredit([text('Lil Vexa X Featuring Pell')])).toEqual({ artist: 'Lil Vexa X', featuring: ['Pell'] });
    });

    it('does not cut a word that merely starts with a join word', () => {
        expect(splitCredit([text('Andy Withers')]).artist).toBe('Andy Withers');
    });
});

describe('a credit with links in it', () => {
    it('takes a linked act whole, ampersand and all', () => {
        expect(splitCredit([link('Sable & Finch')])).toEqual({ artist: 'Sable & Finch', featuring: [] });
    });

    it('reads an unlinked act before a link as an act of its own', () => {
        // "Belly Gang Kushington & 21 Savage" on the page: the first act has no artist page.
        expect(splitCredit([text('Dorian Pike &'), link('Juno Vale')])).toEqual({ artist: 'Dorian Pike', featuring: ['Juno Vale'] });
    });

    it('trims a comma that touches the name before a link', () => {
        expect(splitCredit([text('Kestrel,'), link('Wren Atlas'), text(','), link('Ivo'), text('& Moth & The Lantern Crew')])).toEqual({
            artist: 'Kestrel',
            featuring: ['Wren Atlas', 'Ivo', 'Moth & The Lantern Crew'],
        });
    });

    it('reads an orchestra credited after a link', () => {
        expect(splitCredit([link('Vera Lomax'), text('With The Orchestra & Chorus Of Abel Grant')])).toEqual({
            artist: 'Vera Lomax',
            featuring: ['The Orchestra & Chorus Of Abel Grant'],
        });
    });

    it('trims join words from both ends of a run between two links', () => {
        expect(splitCredit([link('Perrin Cole'), text('And The Lark Sisters With'), link('Mitch Avery And His Orchestra')])).toEqual({
            artist: 'Perrin Cole',
            featuring: ['The Lark Sisters', 'Mitch Avery And His Orchestra'],
        });
    });

    it('reads a lead that is linked and a guest that is not', () => {
        expect(splitCredit([text('Dolly Rae Featuring'), link('Ama Stone')])).toEqual({ artist: 'Dolly Rae', featuring: ['Ama Stone'] });
    });
});

describe('a credit that names nobody', () => {
    it('answers an empty lead', () => {
        expect(splitCredit([])).toEqual({ artist: '', featuring: [] });
        expect(splitCredit([text('  ')])).toEqual({ artist: '', featuring: [] });
    });
});
