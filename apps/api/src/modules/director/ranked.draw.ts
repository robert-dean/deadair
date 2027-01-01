/**
 * One of several equally good records, leaning to the ones a source ranked higher.
 *
 * For a list whose order is a real signal (an act's best-known record first) and whose first entry must
 * still not win every time. A similarity source names records no provider can find, a pick of one is
 * dropped by `PickResolver`, and it never airs, so it stays as fresh as a record can be: taken strictly
 * in order, one such title would be named on every refill and the act would contribute nothing again.
 *
 * Weighted `1 / (position + 1)`: the first of twenty-five is about one draw in four, and everything
 * after it is reached in time.
 *
 * @param random - Anything answering in `[0, 1)`. Zero takes the first.
 * @returns The index drawn, or `undefined` from an empty list.
 */
export function drawRanked(length: number, random: () => number): number | undefined {
    if (length <= 0) return undefined;

    let total = 0;
    for (let index = 0; index < length; index++) total += 1 / (index + 1);

    let target = random() * total;
    for (let index = 0; index < length; index++) {
        target -= 1 / (index + 1);
        if (target < 0) return index;
    }
    return length - 1;
}
