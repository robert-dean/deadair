/**
 * The longest name a broadcast carries, as `PutOnAirInput.name` and `StationOrder.name` declare it.
 *
 * Shorter than a brief (500) on purpose: the name is a label every listener app draws over the
 * record, and a brief is instructions a model reads.
 */
export const BROADCAST_NAME_MAX = 200;

/**
 * A brief made short enough to name the broadcast it steers.
 *
 * Every console used to send the brief AS the name, so a brief longer than the name's ceiling was
 * refused whole on a field the operator never saw: the brief box took 500 characters and the
 * request failed past 200. The label is derived here instead, from the words the station keeps.
 *
 * Cut at the last space that fits, with an ellipsis, so a listener's show line ends on a word
 * rather than half of one. A brief with no space early enough to cut at is cut where it must be.
 */
export function nameFromBrief(brief: string, max = BROADCAST_NAME_MAX): string {
    const words = brief.trim().replace(/\s+/g, ' ');
    if (words.length <= max) return words;

    // Measured in UTF-16 units, as the contract's ceiling is, but never cut through the middle of a
    // character that takes two of them: half an emoji is not a character at all.
    const room = words.slice(0, /[\uD800-\uDBFF]/.test(words.charAt(max - 2)) ? max - 2 : max - 1);
    const lastSpace = room.lastIndexOf(' ');
    // Half the room is the least a word boundary may cost, so one very long word near the start
    // does not leave a label of three characters.
    const cut = lastSpace >= max / 2 ? room.slice(0, lastSpace) : room;
    return `${cut.replace(/[\s,;:.-]+$/, '')}…`;
}
