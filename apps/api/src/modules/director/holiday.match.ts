import { refinesGenre } from './genre.match.js';

/**
 * Whether a record belongs to a holiday, read off everything the station already knows about it.
 *
 * What a `holiday` never-play rule asks (`block.rules.ts`). A `genre` rule against `christmas` reads
 * tags alone, and a record nobody tagged falls under nothing: on the live station, 2026-12-27, the
 * day such a rule took over from the season, two Christmas records aired whose tags said only "heavy
 * metal", or nothing. Of 7793 records, 69 were tagged `christmas`, and this finds 20 more Christmas
 * records nobody had tagged. It still misses a few that name only the season, such as "Sleigh Ride".
 *
 * Any one piece of evidence is enough:
 *
 * - a TAG that is the holiday or a kind of it, exactly as a genre rule matches one;
 * - the TITLE or the ALBUM naming it, as whole words. This is all there is for a record the station
 *   has only just met, whose tags and subject arrive minutes or hours later;
 * - the SUBJECT, the station's own sentence about the lyric (`lyrics/lyric.subject.ts`), naming it.
 *   This is what catches "Merry Blah Blah Blah" and "Santa Baby", which never say the word.
 *
 * **The lists are short on purpose.** A miss airs a carol in March, and a false hit refuses a record
 * all year with nothing on air to say why. "Sleigh", "winter", "snow" and "merry" are left out: they
 * also name *Merry Go Round* and a snowman dreaming of summer. The false hits this accepts are an
 * ordinary song on a record named for the holiday ("Everything She Wants" on *Last Christmas*, the one
 * measured, kept because the album is the only evidence for five of the twenty), a song whose subject
 * only mentions the holiday, and, as under a genre rule, any record by an act tagged with it.
 */

/** The holidays a rule can name. Closed, because each one is its own word lists rather than a word to match. */
export const RULE_HOLIDAYS = ['christmas'] as const;

export type RuleHoliday = (typeof RULE_HOLIDAYS)[number];

/** What is known about one record. Each piece is optional, and a missing one is no evidence either way. */
export interface HolidayEvidence {
    tags?: readonly string[];
    title?: string;
    album?: string;
    /** What the record is about, in the station's own words. */
    subject?: string;
}

interface HolidayWords {
    /** What a title or an album says, compared as whole words after the catalog's own folding. */
    names: readonly string[];
    /** A name whose punctuation is what tells it apart, so it is read before the folding. */
    written: RegExp;
    /** What a subject says beyond those, matched against the sentence as it was written. */
    subject: RegExp;
}

const HOLIDAYS: Record<RuleHoliday, HolidayWords> = {
    christmas: {
        names: ['christmas', 'christmastime', 'xmas', 'santa claus'],
        // Folded it would be the words "x mas", which "Generación X: Más Fuerte" also says.
        written: /\bx-mas\b/i,
        // Santa by himself, which a subject says as often as "Santa Claus", and never a place: "Santa
        // Monica" and "Santa Fe" are followed by a capital, which "helps Santa navigate" is not.
        subject: /\bSanta\b(?!\s+\p{Lu})/u,
    },
};

/** Whether a value names a holiday this station can recognise. */
export const isRuleHoliday = (value: string): value is RuleHoliday => (RULE_HOLIDAYS as readonly string[]).includes(value);

/** Whether anything known about a record says it belongs to this holiday. */
export function belongsToHoliday(holiday: RuleHoliday, { tags = [], title, album, subject }: HolidayEvidence): boolean {
    const { names, written, subject: inSubject } = HOLIDAYS[holiday];
    const named = (text: string | undefined): boolean => text !== undefined && (written.test(text) || names.some(name => refinesGenre(text, name)));

    return (
        tags.some(tag => refinesGenre(tag, holiday)) ||
        named(title) ||
        named(album) ||
        named(subject) ||
        (subject !== undefined && inSubject.test(subject))
    );
}
