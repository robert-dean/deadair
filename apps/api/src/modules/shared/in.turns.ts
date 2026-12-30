import { setImmediate as nextTurn } from 'node:timers/promises';

/**
 * How many items are worked through before the event loop gets a turn.
 *
 * The process walking a long list also renews the lease that keeps the station on air
 * (`CONTROL_TTL_S`). Held up past that lease, the record playing would be cut.
 */
const ITEMS_A_TURN = 5_000;

/** Each of these in order, giving the event loop a turn after every {@link ITEMS_A_TURN}. */
export async function* inTurns<T>(items: Iterable<T>): AsyncGenerator<T> {
    let walked = 0;
    for (const item of items) {
        if (walked > 0 && walked % ITEMS_A_TURN === 0) await nextTurn();
        walked++;
        yield item;
    }
}
