import { inSeason } from './block.rules.js';
import type { StationClock } from './clock.bands.js';
import { refinesGenre } from './genre.match.js';

/**
 * A genre steer: the station leans toward some genres for a while, and still plays anything else.
 *
 * The positive half Ideas #22 refused to make a rule. A rule is a veto, absolute, and an "only these
 * genres" rule could leave the station nothing it may play; a steer is a weight in the draw, so the
 * most it can do is make the chosen genres come up more often. Nothing here ever removes a record.
 */

/**
 * How much more likely a record in a steered genre is to be drawn than one outside it.
 *
 * Four, so an hour of a steered station is mostly the genres asked for without being only them: the
 * draw also gets an extra sample of steered records (`CatalogSetGenerator`), and between the two a
 * steer toward a well-stocked genre fills most of a refill, while one toward a genre the library
 * barely holds plays what it has and fills the rest as usual.
 */
export const STEER_LEAN = 4;

/** Whether a record's tags put it in any steered genre, on a genre rule's own matching. */
export function steered(tags: readonly string[], genres: readonly string[]): boolean {
    return genres.some(genre => tags.some(tag => refinesGenre(tag, genre)));
}

/** The most genres a lean carries, the steer's own cap (`genre_steers.genres`), seasons added together included. */
export const MAX_STEER_GENRES = 20;

/**
 * A season: a lean toward some genres that comes round every year on a range of `MM-DD` days.
 *
 * The steer's lean with a never-play rule's season on it, so "Christmas music in December" is set once
 * rather than every day. It weights the draw exactly as a steer does and never removes a record.
 */
export interface GenreSeason {
    id: string;
    /** What the operator calls it. Only the console reads it. */
    name: string;
    genres: string[];
    /** First day, as `MM-DD`; a pair where `from > to` wraps the year end, as a rule's season does. */
    seasonFrom: string;
    seasonTo: string;
    /** The schedule slots it leans. Absent means every show. */
    slotIds?: string[];
    enabled: boolean;
}

/** What a season is judged against: the station's date, and the show the records are for when that is known. */
export interface SeasonContext {
    clock: StationClock;
    slotId?: string;
}

/**
 * Whether a season leans the station now.
 *
 * A season limited to some shows does not lean a broadcast whose show is not known, on a never-play
 * rule's terms (`ruleActive`): a caller that cannot say which show it picks for leaves it unjudged
 * rather than guessing.
 */
export function seasonActive(season: GenreSeason, context: SeasonContext): boolean {
    if (!season.enabled) return false;
    if (!inSeason(context.clock, season.seasonFrom, season.seasonTo)) return false;
    if (season.slotIds !== undefined && season.slotIds.length > 0 && (context.slotId === undefined || !season.slotIds.includes(context.slotId)))
        return false;
    return true;
}

/**
 * The genres every season in force leans toward, together, in the order the seasons came and each once
 * (ignoring case), capped at {@link MAX_STEER_GENRES}. Empty when none is in force.
 *
 * Added together rather than first-match, because two leans in force at once are both things the
 * operator asked for, and a lean only ever weights the draw.
 */
export function seasonalGenres(seasons: readonly GenreSeason[], context: SeasonContext): string[] {
    const genres: string[] = [];
    const seen = new Set<string>();
    for (const season of seasons) {
        if (!seasonActive(season, context)) continue;
        for (const genre of season.genres) {
            const key = genre.trim().toLowerCase();
            if (key === '' || seen.has(key)) continue;
            seen.add(key);
            genres.push(genre.trim());
            if (genres.length === MAX_STEER_GENRES) return genres;
        }
    }
    return genres;
}
