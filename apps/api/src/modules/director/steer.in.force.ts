import { Injectable } from 'injectkit';
import { AppConfig } from '@maroonedsoftware/appconfig';
import { BlockRulesRepository } from './block.rules.repository.js';
import { readClock } from './clock.bands.js';
import { stationZone } from './clock.words.js';
import { seasonalGenres } from './genre.steer.js';
import type { PickBroadcast } from './never.play.js';

/** The lean a refill draws with: which genres, wherever they came from. */
export interface SteerInForceReading {
    genres: string[];
}

/**
 * Which lean holds for a broadcast right now: the steer an operator set by hand, or else every season
 * in force for the station's date and the show the records are for.
 *
 * The one place the record pickers ask, so the catalog draw, the tag source and the model cannot lean
 * three different ways. A steer set by hand WINS outright rather than adding to a season, because it
 * is the operator saying what they want this afternoon and it runs out by itself; seasons in force
 * together add up (`seasonalGenres`). The seasons are read only when no steer is, so a station that
 * never writes one pays the one extra read and nothing else.
 *
 * Judged at the moment of the refill on the station's clock, as a never-play rule is (`NeverPlay`),
 * not at the moment the batch airs: a season is whole days, and the edge case is a refill late on its
 * last night choosing a few records that air just after midnight.
 */
@Injectable()
export class SteerInForce {
    constructor(
        private readonly rules: BlockRulesRepository,
        private readonly config: AppConfig,
    ) {}

    /** The lean for this broadcast, or `undefined` when nothing leans the station. */
    async steer(broadcast?: PickBroadcast): Promise<SteerInForceReading | undefined> {
        const steer = await this.rules.steer();
        if (steer !== undefined) return { genres: steer.genres };

        const genres = seasonalGenres(await this.rules.seasons(), {
            clock: readClock(Date.now(), stationZone(this.config)),
            ...(broadcast?.slotId === undefined ? {} : { slotId: broadcast.slotId }),
        });
        return genres.length === 0 ? undefined : { genres };
    }
}
