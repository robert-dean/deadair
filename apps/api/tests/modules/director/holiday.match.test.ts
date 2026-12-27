// Every title, album and subject here is one the live station held on 2026-12-27, save the places
// named Santa. The hits and the passes are held to the same weight: a miss airs a carol out of season,
// and a false hit refuses a record all year with nothing on air to say why.

import { describe, expect, it } from 'vitest';

import { belongsToHoliday } from '../../../src/modules/director/holiday.match.js';

const christmas = (evidence: Parameters<typeof belongsToHoliday>[1]) => belongsToHoliday('christmas', evidence);

describe('belongsToHoliday', () => {
    it.each(['Merry Christmas', 'Christmas is Coming', 'Where Are You Christmas?', 'Red Water (Christmas Mourning)', "Christmas Time's A-Coming"])(
        'knows "%s" by its title',
        title => {
            expect(christmas({ title })).toBe(true);
        },
    );

    it.each([
        ['Do You Hear What I Hear?', 'The Best Of Pentatonix Christmas'],
        ['Silent Night', 'Christmas On The Mountain (A Bluegrass Christmas)'],
        ["Swingin' Them Jingle Bells", "Swingin' Christmas Party"],
        ['Santa Claws Is Coming To Town', 'We Wish You A Metal XMas...And A Headbanging New Year!'],
        ['Carol', 'A Very X-Mas Album'],
    ])('knows "%s" by its album, "%s"', (title, album) => {
        expect(christmas({ title })).toBe(false);
        expect(christmas({ title, album })).toBe(true);
    });

    it.each([
        ['Merry Blah Blah Blah', 'Santa Claus fulfills wishes for vengeance and violence instead of traditional holiday gifts.'],
        ['Santa Baby', 'A woman requests various extravagant luxury gifts from Santa Claus.'],
        ['Rudolph the Red-Nosed Reindeer', 'A reindeer with a glowing nose helps Santa navigate through a foggy night.'],
        ['O Tannenbaum', 'A traditional Christmas carol about an evergreen tree.'],
        ['A song', 'A child hears Santa.'],
        ['A song', "Waiting up for Santa's sleigh."],
    ])('knows "%s" by what it is about', (title, subject) => {
        expect(christmas({ title })).toBe(false);
        expect(christmas({ title, subject })).toBe(true);
    });

    it('knows a tag that is the holiday or a kind of it', () => {
        expect(christmas({ tags: ['pop', 'Christmas'] })).toBe(true);
        expect(christmas({ tags: ['christmas music'] })).toBe(true);
        expect(christmas({ tags: ['holiday', 'winter'] })).toBe(false);
    });

    it.each([
        { title: 'Return of the Tres', album: 'Merry Go Round', subject: 'A track about street culture, drinking, marijuana, and dancing.' },
        { title: 'Noite de Santa Valburga', album: 'Sacrilégio', subject: 'Witchcraft and occult rituals occurring during Walpurgis Night.' },
        { title: 'If I Had A Gun…', album: "Noel Gallagher's High Flying Birds" },
        { title: 'In Summer - From "Frozen"/Soundtrack Version', subject: 'A snowman dreams about experiencing the heat and warmth of summer.' },
        { title: 'A song', subject: 'Watching the sun go down over Santa Monica with an old friend.' },
        { title: 'A song', subject: 'A drifter hitching home from Santa Fe.' },
        { title: 'Más Fuerte', album: 'Generación X: Más Fuerte' },
        {},
    ])('lets $title through', evidence => {
        expect(christmas(evidence)).toBe(false);
    });

    it('accepts one false hit: an ordinary song on a record named for the holiday', () => {
        expect(christmas({ title: 'Everything She Wants', album: 'LAST CHRISTMAS' })).toBe(true);
    });
});
