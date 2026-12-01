/**
 * One run of a credit line as the page prints it: text Billboard LINKED to an artist page, or the
 * plain text around those links.
 */
export interface CreditPiece {
    text: string;
    linked: boolean;
}

/** A credit split into the lead act and everybody else. */
export interface SplitCredit {
    /** The lead act alone. Empty when the credit named nobody. */
    artist: string;
    /** The other acts, in the page's order. Empty when there are none. */
    featuring: string[];
}

/**
 * Words that always join two acts, wherever they fall in unlinked text.
 *
 * Billboard capitalises them, and each matches in either case at its first letter, except `x`, which
 * is lowercase only: a lowercase ` x ` is a collaboration, and a capital one is the end of "Lil Nas X".
 */
const ALWAYS_JOINS = /\s+(?:[Ff]eaturing|[Ff]eat\.|[Ff]t\.|[Dd]uet [Ww]ith|[Ww]ith|[Vv]s\.?|x)\s+/;

/**
 * What may sit at either edge of an unlinked run, between it and a link, and is a join rather than
 * part of a name. Each alternative is followed (or preceded) by whitespace or the edge itself, so
 * "Andy" and "Withers" are never cut. The `x` is lowercase only, for the reason {@link ALWAYS_JOINS}
 * gives: "Lil Nas X" unlinked before a link must keep its X.
 */
const EDGE_MARK = String.raw`(?:,|&|\+)`;
const EDGE_WORD = String.raw`(?:[Aa]nd|[Ww]ith|[Dd]uet [Ww]ith|[Ff]eaturing|[Ff]eat\.|[Ff]t\.|[Vv]s\.?|x)`;
const LEADING_JOIN = new RegExp(String.raw`^(?:(?:${EDGE_MARK}|${EDGE_WORD}(?=\s|$))\s*)+`);
// A mark may touch the name before it ("Justice,"); a word must not ("Max" is not "Ma" and "x").
const TRAILING_JOIN = new RegExp(String.raw`(?:\s*${EDGE_MARK}|(?:^|\s+)${EDGE_WORD})+$`);

/**
 * Split a Billboard credit line into its lead act and the rest.
 *
 * ## Why this is the part of the plugin that matters most
 *
 * The station identifies a chart record by its title and its LEAD artist, so a credit handed on whole
 * ("Lady Gaga & Bruno Mars") is a record named correctly that resolves to nothing. Splitting at every
 * "&" is just as wrong the other way: "Simon & Garfunkel", "Huey Lewis & The News" and "Earth, Wind &
 * Fire" are one act each, and cut up they resolve to nothing too. The text alone cannot tell the two
 * apart, so this does not try.
 *
 * ## The links say where one act ends
 *
 * billboard.com links every act it has an artist page for, one link per act, so a link is an act
 * whole, "&" and all. That is what this reads. Unlinked text between links is a join with possibly an
 * unlinked act inside it: the join words at its edges are trimmed off ("Belly Gang Kushington &"
 * before a link is the act "Belly Gang Kushington"), and whatever is left is an act of its own.
 *
 * Inside unlinked text, only the words that cannot be part of a name split it: "Featuring", "With",
 * "vs." and a lowercase "x". "&", "And", "+" and commas never do. On an old edition, where nothing is
 * linked, "Crosby, Stills & Nash" stays whole, which is the act a catalog holds.
 *
 * What this gets wrong is a credit naming two acts with no link between them and no featuring word,
 * "A & B" with neither linked. It is kept whole, which is the safe failure: the record is skipped as
 * not found rather than credited to half of a duo.
 */
export function splitCredit(pieces: readonly CreditPiece[]): SplitCredit {
    const acts: string[] = [];

    for (const piece of pieces) {
        const text = collapse(piece.text);
        if (text.length === 0) continue;

        if (piece.linked) {
            acts.push(text);
            continue;
        }

        for (const part of text.split(ALWAYS_JOINS)) {
            const act = collapse(part.replace(LEADING_JOIN, '').replace(TRAILING_JOIN, ''));
            if (act.length > 0) acts.push(act);
        }
    }

    const [artist = '', ...featuring] = acts;
    return { artist, featuring };
}

function collapse(value: string): string {
    return value.replace(/\s+/g, ' ').trim();
}
