import { Injectable } from 'injectkit';
import { AppConfig } from '@maroonedsoftware/appconfig';
import { DateTime } from 'luxon';
import { Logger } from '@maroonedsoftware/logger';
import { SimilarityService } from '#modules/similarity/similarity.service.js';
import { StationIdentity } from '#modules/shared/station.identity.js';
import { PlayHistoryRepository } from './play.history.repository.js';
import { DISCOVER_DEFAULT, DISCOVER_KEY } from './pick.resolver.js';
import { bindsAnything } from './candidates.repository.js';
import { SetGenerator, type SetInputs, type TrackPick } from './set.generator.js';
import { SimilarPicker, type NeighbourWalk } from './similar.picker.js';
import { ShowActs } from './show.acts.js';
import { freshnessOf, historyDaysFor, resolveSmartShuffle } from './smart.shuffle.js';
import { errorText } from '#modules/shared/error.text.js';
import { settingIsOn } from '#modules/shared/setting.flags.js';

/**
 * Programming outward from what the station has been playing.
 *
 * ## The bubble, and why this is a bias rather than a rule
 *
 * `CatalogSetGenerator` draws at random from whatever the library holds and rejects what the rules
 * forbid. Every individual choice is legal and the aggregate is a station that sounds like it owns
 * two hundred songs, because a filter has nothing to say about the far side of itself
 * ([station-intelligence](https://github.com/robert-dean/deadair/discussions/37) §5). This is one of the two answers to that: reach for acts
 * the library does NOT hold, by asking what resembles the ones it has been playing.
 *
 * ## Seeds, never a ranking
 *
 * The seeds come from recent play history, and that direction is the whole safety of it. Ranking
 * anything BY the station's own play counts is a positive feedback loop — what aired is what is
 * offered, so what is offered is what airs — which would deepen the bubble while looking like a
 * popularity feature. Using history to point outward is the opposite move: an artist appears here
 * once as a starting point and their neighbours are what comes back.
 *
 * The seeds are also deduplicated against themselves, so an evening dominated by one act does not
 * produce an hour of that act's neighbours.
 *
 * **Under a brief that names its acts, the seeds are those acts**, the ones off air longest first
 * (`BriefArtists`). **Under one that names none, they are this BROADCAST's records rather than the
 * station's.** What excuses
 * this binding from `ignoresBrief` is that its seeds actually aired, so under a brief it draws from
 * the brief's own results — true while an hour has been running, and false at the moment the brief
 * changes, when play history is entirely the previous one. **A show prepared ahead
 * (`SetInputs.ahead`) seeds from nothing but the acts its brief names**, since the broadcast on air
 * while it is chosen is the show before it. See {@link SimilarSetGenerator.seeds}, which carries what
 * both cost on air.
 *
 * ## It names records and decides nothing
 *
 * Picks are names. `PickResolver` runs the dislike veto, the repeat window, the artist cooldown and
 * the per-artist cap over every one of them, and looks up anything the library has never held. So
 * this inherits every rule by doing nothing, exactly as the chart binding does.
 *
 * ## On by default, and inert without discovery
 *
 * `rotation.similarMix` is 0.4 unless an operator says otherwise — see {@link DEFAULT_SIMILAR_MIX}
 * for why this differs from the chart binding beside it. Set to 0 with a similarity plugin
 * installed, it says so once rather than being a capability that silently does nothing.
 *
 * The whole point is records the library does not hold, so with `rotation.discover` off nearly
 * everything this names is dropped a step later — a legitimate choice that would otherwise read as
 * a broken plugin, so that gets said once too.
 */

/** What `SetGenerator.name` reports for anything chosen here. */
export const SIMILAR_GENERATOR = 'similar';

/** The `deadair.settings` keys this binding reads. */
export const SIMILAR_GENERATOR_KEYS = {
    /** What fraction of a batch may come from a neighbour of something recently played. 0 is off. */
    mix: 'rotation.similarMix',
} as const;

/**
 * ON by default, unlike {@link DEFAULT_CHART_MIX}, and the asymmetry is the whole argument.
 *
 * A chart is a FORMAT — "this week's top forty" is a specific thing to sound like, and installing a
 * plugin for its tags should not put chart pop in an operator's evening. Similarity is a BIAS, and
 * [station-intelligence](https://github.com/robert-dean/deadair/discussions/37) §5 already calls a station that only ever draws from its own
 * library a structural defect: every individual choice is legal and the aggregate sounds like it
 * owns two hundred songs. Reaching outward is the station working properly rather than a
 * programming decision, which is the same reasoning `rotation.discover` defaults on under — off
 * makes the path inert.
 *
 * It still tops up rather than replacing, the floor still cannot fail, and every pick is judged by
 * the rules like any other. The price is that roughly this share of each refill is new to the
 * library, so it costs a provider lookup and a download apiece.
 */
export const DEFAULT_SIMILAR_MIX = 0.4;

/**
 * How many recently aired artists are used as starting points.
 *
 * Few, and the reason is spread rather than cost: every seed contributes its own neighbours, so a
 * long seed list produces a batch that is mostly one seed's world. Four gives a refill several
 * unrelated directions to have come from.
 */
const MAX_SEEDS = 4;

@Injectable()
export class SimilarSetGenerator extends SetGenerator {
    readonly name = SIMILAR_GENERATOR;

    /** Whether the "discovery is off" line has been said. Once per process; see the chart binding. */
    private warnedAboutDiscovery = false;

    /** Whether the "installed but switched off" line has been said. Once per process, as above. */
    private saidItWasInert = false;

    constructor(
        private readonly similarity: SimilarityService,
        private readonly picker: SimilarPicker,
        private readonly history: PlayHistoryRepository,
        private readonly identity: StationIdentity,
        private readonly config: AppConfig,
        private readonly logger: Logger,
        // Under a brief that names its acts, the seeds. See {@link SimilarSetGenerator.seeds}.
        private readonly showActs: ShowActs,
    ) {
        super();
    }

    async generate(inputs: SetInputs): Promise<TrackPick[]> {
        if (inputs.count <= 0) return [];

        const mix = readMix(this.config.get(SIMILAR_GENERATOR_KEYS.mix, DEFAULT_SIMILAR_MIX));
        if (mix === 0) {
            this.sayIfInert();
            return [];
        }

        // Both halves are required and they are different questions: something has to say who
        // resembles whom, and something has to turn a name into a record. A plugin that only does
        // the first can inform a DJ through the tool and cannot programme an hour here.
        if (!this.similarity.hasSimilarity()) {
            this.logger.debug('director: the similar mix is set but no plugin can say who resembles whom');
            return [];
        }
        if (!this.similarity.canNameTracks()) {
            this.logger.debug('director: a similarity plugin is installed but none of them can name records by an artist');
            return [];
        }

        if (!this.discovering() && !this.warnedAboutDiscovery) {
            this.warnedAboutDiscovery = true;
            this.logger.warn(
                'director: the similar mix is set but "rotation.discover" is off, so neighbours the library does not already hold cannot air',
            );
        }

        const want = Math.max(1, Math.round(inputs.count * mix));

        const seeds = await this.seeds(inputs);
        if (seeds.length === 0) {
            // The ordinary state on a station that has just gone on air for the first time, rather
            // than a fault: there is nothing to be similar TO yet. It fixes itself after one record.
            this.logger.debug('director: nothing has aired yet, so there is nothing to find neighbours for');
            return [];
        }

        // Which of a neighbour's top tracks aired lately, so the walk can take a fresher one. Read once
        // per refill, after the seeds, so a station with nothing aired yet pays nothing. Off, it asks
        // for zero days and runs no query, and the walk takes each neighbour's first track as before.
        const smartShuffle = resolveSmartShuffle(this.config);
        const lastAired = await this.history.lastAiredSince(historyDaysFor(smartShuffle), this.identity.stationKey).catch((error: unknown) => {
            // A lean is not worth this binding's share of the batch. Without the history the walk
            // is the one it was before smart shuffle existed, which is a fine answer.
            this.logger.debug(
                `director: the similarity walk could not read what aired lately, so it takes each neighbour's first track (${errorText(error)})`,
            );
            return new Map<string, DateTime>();
        });
        const now = DateTime.utc();
        const freshness = (song: string): number => freshnessOf(lastAired.get(song), now, smartShuffle.horizonDays);
        const held = await this.heldArtists(inputs);

        const picks: TrackPick[] = [];
        // Absent unless the broadcast named one, and `bindsAnything` is what tells a window with no
        // ends set apart from a real bound. The period is applied inside the walk rather than left
        // to the resolver (see `similar.picker.ts`), and it is needed at all because the argument
        // that excuses this binding from `ignoresBrief`, that its seeds actually aired, is much
        // weaker for a period than for a style.
        const era = bindsAnything(inputs.era) ? inputs.era : undefined;
        const walk: NeighbourWalk = {
            takenSongs: new Set(inputs.avoidSongKeys ?? []),
            takenArtists: held,
            ...(era === undefined ? {} : { era }),
            freshness,
        };

        try {
            // Seed at a time rather than gathering every neighbour first, so a batch that fills
            // early stops making upstream calls. Round-robin across seeds is deliberately NOT done:
            // a seed's best neighbour is a better pick than another seed's fourth, and the spread
            // comes from having several seeds at all.
            for (const seed of seeds) {
                if (picks.length >= want) break;
                await this.picker.pickFromNeighbours(seed, want - picks.length, walk, picks);
            }
        } catch (error) {
            // The chain absorbs a throw anyway. Caught here so whatever was already gathered is
            // kept — a partial answer is a good answer, and the records above cost real calls.
            this.logger.warn(`director: the similarity walk stopped early (${errorText(error)})`);
        }

        this.logger.debug('director: took records from neighbours of what has aired', {
            seeds: seeds.length,
            want,
            named: picks.length,
            ...(era === undefined ? {} : { era }),
        });
        return picks;
    }

    /**
     * What to find neighbours of: the artists most recently aired.
     *
     * Recent rather than most-played, and that is the load-bearing word. See the note on
     * {@link PlayHistoryRepository.recentArtists}: a frequency ranking here would make the station
     * orbit whatever it already orbits.
     */
    private async seeds(inputs: SetInputs): Promise<string[]> {
        // Under a brief, only THIS broadcast's own records may seed.
        //
        // The paragraph at the top of this file argues that seeding from what aired is safe under a
        // brief because "it draws from the brief's own results", and that is what excuses this
        // binding from `ignoresBrief`. It holds in the steady state and fails at exactly one moment:
        // the one where the brief CHANGES. Play history is then entirely the PREVIOUS brief, and
        // this extrapolates from it confidently — which is the only moment anybody is listening for
        // the difference, because it is the moment they asked for one.
        //
        // Measured on the live station, 2026-08-31: a station asked for "Artists like Mitch murder"
        // opened with thirteen thrash records. The model had found Mitch Murder's neighbours and
        // died mid-answer; this filled all fourteen slots from Exodus, Testament and Kreator, which
        // is what the last brief had been playing. `rotation.briefOnly` was ON and did not stop it,
        // because that switch reads `ignoresBrief` and this binding declares it false.
        //
        // Narrowing rather than declaring `ignoresBrief` keeps what the excuse was actually for: a
        // briefed hour that has been running a while still reaches outward from its own records,
        // which is the bubble-breaking this binding exists to do. It only stops borrowing the
        // previous programme's taste to do it.
        //
        // With no broadcast to scope to, a briefed station seeds NOTHING rather than falling back to
        // the station-wide read. That read is the bug, so reaching for it as a fallback would
        // reintroduce it in the one case this cannot see; a short answer here is what the chain
        // already handles, and `rotation.briefOnly` is where an operator says whether silence beats
        // an off-brief record.
        const briefed = (inputs.brief ?? '').trim().length > 0;

        // A brief that NAMES its acts seeds from them, the ones off air longest first, rather than
        // from what this broadcast just played. The broadcast's own records are the brief's results,
        // which is the argument above, but they are the results of a brief read from the top: on the
        // live station, 2026-10-11, The Boneyard's last four artists were always four of the same six
        // big names, so their neighbours were each other and the walk deepened the rut it exists to
        // break. Seeding from Kreator and Behemoth reaches Kreator's and Behemoth's neighbours.
        // A show's artist lists name its acts as plainly, with or without a brief beside them.
        const acts = await this.showActs.of(inputs);
        if (acts.length > 0) return acts.slice(0, MAX_SEEDS).map(artist => artist.name);

        // A show prepared AHEAD has aired nothing, and the broadcast on air while it is chosen is the
        // previous show, so every read below answers that show's records. Measured on the live
        // station, 2026-10-15: Banjo Breakdown, prepared at 06:57 while The Boneyard was still the
        // broadcast, seeded from Suffocation and opened its hour with Nile. Its brief named nobody
        // the library held, so the guard above did not apply. Nothing, briefed or not: the first
        // refill after the show opens seeds from its own records.
        if (inputs.ahead) {
            this.logger.debug('director: the show has not started, so nothing it aired can seed neighbours');
            return [];
        }

        const broadcast = this.identity.current();
        if (briefed && broadcast === undefined) {
            this.logger.debug('director: no broadcast to draw neighbours from, and a brief is in force, so none are offered');
            return [];
        }

        try {
            return await this.history.recentArtists(MAX_SEEDS, this.identity.stationKey, briefed ? broadcast : undefined);
        } catch (error) {
            this.logger.warn(`director: could not read what has been playing (${errorText(error)})`);
            return [];
        }
    }

    /**
     * The artists the walk starts holding: aired inside the cooldown, queued near this batch, or
     * already in the lineup's tail.
     *
     * The seeds ARE the artists just aired, so a neighbour of one is often another seed, and a walk
     * that started holding nobody fetched that neighbour's top tracks only for `PickResolver` to drop
     * every one: an upstream call per record, and a share of the batch handed to the floor without
     * anybody saying why. Holding them here spends the calls on neighbours that can air. The resolver
     * still judges whatever comes back, and a queued artist it would let back in rather than come
     * back short costs only this binding's share, which the floor tops up.
     */
    private async heldArtists(inputs: SetInputs): Promise<Set<string>> {
        const aired = await this.history
            .artistKeysSince(inputs.rules.artistCooldownMinutes, this.identity.stationKey)
            .catch((error: unknown): Set<string> => {
                // A walk holding only the lineup is the one this was before, which is a fine answer.
                this.logger.debug(`director: the similarity walk could not read the cooldown, so it holds only the lineup (${errorText(error)})`);
                return new Set();
            });
        return new Set([...aired, ...(inputs.avoidArtistKeys ?? []), ...(inputs.queuedArtistKeys ?? [])]);
    }

    /**
     * Say, once, that a capability the operator installed is switched off here.
     *
     * The gap this closes: a plugin declaring `similarity` shows up as an active capability on the
     * console with nothing anywhere saying the station is not asking it for anything. An operator
     * who set the mix to 0 deliberately gets one line per process and never hears about it again;
     * one who never knew the setting existed gets told where to look.
     *
     * Only when something could actually have answered, so a station with no similarity plugin
     * stays silent about a setting that would do nothing for it either way.
     */
    private sayIfInert(): void {
        if (this.saidItWasInert || !this.similarity.hasSimilarity()) return;
        this.saidItWasInert = true;
        this.logger.info(
            `director: a similarity plugin is installed but "${SIMILAR_GENERATOR_KEYS.mix}" is 0, so the station is asking it for nothing`,
        );
    }

    /** Whether a record outside the library can reach the air at all. Only decides whether to warn. */
    private discovering(): boolean {
        return settingIsOn(this.config, DISCOVER_KEY, DISCOVER_DEFAULT);
    }
}

/** The mix as a fraction between 0 and 1. See the chart binding for why a non-number is 0. */
function readMix(value: unknown): number {
    const mix = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(mix) || mix <= 0) return 0;
    return Math.min(mix, 1);
}
