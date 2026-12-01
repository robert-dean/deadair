import type { ChartEntry } from '@deadair/plugin-sdk';

/**
 * How long a chart that can still change is trusted.
 *
 * Billboard publishes once a week, so anything shorter than a day is safe. Six hours means the new
 * edition reaches the station on the day it is published without re-reading a five-megabyte page for
 * every refill in between.
 */
export const CURRENT_EDITION_TTL_MS = 6 * 60 * 60 * 1000;

/**
 * How many editions are held at once.
 *
 * A row is a few hundred bytes and an edition at most two hundred rows, so this is a few megabytes at
 * worst. It is bounded at all because dated editions never expire, and a model browsing decades of
 * them would otherwise grow the cache for as long as the process lives.
 */
export const MAX_EDITIONS = 64;

interface Held {
    entries: ChartEntry[];
    /** Epoch milliseconds after which this is read again. Absent means never: a past edition is final. */
    expiresAt?: number;
}

/**
 * Chart editions already read, and the reads in flight.
 *
 * In flight as well as finished, because a console page and a refill asking for the same chart at
 * the same moment should cost one page rather than two.
 */
export class EditionCache {
    private readonly held = new Map<string, Held>();
    private readonly reading = new Map<string, Promise<ChartEntry[]>>();

    /**
     * The edition under `key`, read through `read` when it is not held or has expired.
     *
     * @param ttlMs - How long to keep what `read` answers. Absent means for as long as it fits.
     */
    async get(key: string, read: () => Promise<ChartEntry[]>, ttlMs: number | undefined, now: number = Date.now()): Promise<ChartEntry[]> {
        const held = this.held.get(key);
        if (held !== undefined && (held.expiresAt === undefined || held.expiresAt > now)) {
            // Re-inserted so the map's order is least recently used first, which is what eviction reads.
            this.held.delete(key);
            this.held.set(key, held);
            return held.entries;
        }

        const pending = this.reading.get(key);
        if (pending !== undefined) return await pending;

        const reading = read();
        this.reading.set(key, reading);
        try {
            const entries = await reading;
            this.keep(key, { entries, ...(ttlMs === undefined ? {} : { expiresAt: now + ttlMs }) });
            return entries;
        } finally {
            this.reading.delete(key);
        }
    }

    clear(): void {
        this.held.clear();
        this.reading.clear();
    }

    private keep(key: string, held: Held): void {
        this.held.delete(key);
        this.held.set(key, held);
        while (this.held.size > MAX_EDITIONS) {
            const oldest = this.held.keys().next().value;
            if (oldest === undefined) break;
            this.held.delete(oldest);
        }
    }
}
