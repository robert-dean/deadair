import { Injectable } from 'injectkit';
import { AppConfig } from '@maroonedsoftware/appconfig';
import { Logger } from '@maroonedsoftware/logger';
import { errorText } from '#modules/shared/error.text.js';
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
        private readonly logger: Logger,
    ) {}

    /** The lean for this broadcast, or `undefined` when nothing leans the station. */
    async steer(broadcast?: PickBroadcast): Promise<SteerInForceReading | undefined> {
        const steer = await this.rules.steer();
        if (steer !== undefined) return { genres: steer.genres };

        // A seasons table that cannot be read costs the lean and never the batch: the catalog draw
        // asking here is the floor, and a season only ever weights it.
        const seasons = await this.rules.seasons().catch((error: unknown) => {
            this.logger.debug(`director: could not read the genre seasons, so none leans this refill (${errorText(error)})`);
            return [];
        });
        const genres = seasonalGenres(seasons, {
            clock: readClock(Date.now(), stationZone(this.config)),
            ...(broadcast?.slotId === undefined ? {} : { slotId: broadcast.slotId }),
        });
        return genres.length === 0 ? undefined : { genres };
    }
}
