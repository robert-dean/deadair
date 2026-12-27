import { holdMixFlow, judgeKey, judgeQuestions, walkRecord, type MixInForce, type MixRecord } from './mix.flow.js';
import { MixJudgeRepository } from './mix.judge.repository.js';
import { energyBandsOf, mixRecordOf, splitsByEnergy, withEnergy } from './mix.flow.context.js';
import { Injectable } from 'injectkit';
import { AppConfig } from '@maroonedsoftware/appconfig';
import { Logger } from '@maroonedsoftware/logger';
import { ANALYSIS_READABLE_SINCE_VERSION } from '@deadair/plugin-sdk';
import { ActivityRecorder } from '#modules/activity/activity.recorder.js';
import { AnalysisRepository } from '#modules/analysis/analysis.repository.js';
import { PluginRegistry } from '#modules/plugins/plugin.registry.js';
import { streamCapableIds } from '#modules/plugins/plugin.capabilities.js';
import { CatalogResolverService } from '#modules/catalog/ingest/catalog.resolver.service.js';
import { TracksRepository } from '#modules/catalog/tracks.repository.js';
import type { RundownTrack } from '#modules/playout/rundown.js';
import { blockedByName } from './block.rules.js';
import { advisoryPolicy, demandsClean } from './advisory.policy.js';
import { CandidatesRepository, bindsAnything, withinPeriod, type EraWindow } from './candidates.repository.js';
import { PlayHistoryRepository } from './play.history.repository.js';
import { ProviderTrackLookup } from './provider.track.lookup.js';
import { actsInJoinedCredits, artistKey, creditKey, knownActsOf, songKey, withKnownActs } from './rotation.keys.js';
import { recordSpacingLength } from './air.estimate.js';
import {
    applyRulesHoldingQueue,
    dropReasons,
    letRepeatsBackIn,
    holdArtistCooldown,
    rejectBarred,
    spaceArtists,
    type RecentlyAired,
    type ResolvedRules,
    type RotationCandidate,
} from './rotation.rules.js';
import type { TrackPick } from './set.generator.js';
import { fitsLength, trackLengthBounds } from './track.length.js';
import { measurementOf } from './track.measurement.js';
import { errorText } from '#modules/shared/error.text.js';
import { StationIdentity } from '#modules/shared/station.identity.js';
import { settingIsOn } from '#modules/shared/setting.flags.js';
import { DEFAULT_TEMPO_FLOW, flowByTempo, TEMPO_FLOW_KEY } from './tempo.flow.js';
import { NeverPlay, type PickBroadcast } from './never.play.js';
import { RepeatWatch } from './repeat.watch.js';

export type { PickBroadcast } from './never.play.js';

/**
 * Whether the station may play records it does not own yet.
 *
 * On by default, because off makes the whole lookup path inert and a station that has been asked
 * for heavy metal cannot have any if it may only draw from playlists somebody happened to sync. Off
 * is the switch for an operator who wants the library to be the boundary — nothing else changes,
 * and a pick outside it goes back to being dropped.
 */
export const DISCOVER_KEY = 'rotation.discover';
export const DISCOVER_DEFAULT = true;

/**
 * The fewest records one resolve may look up, however small the batch.
 *
 * Headroom for the ordinary case, where a station programming from its own library names one or two
 * records it turns out not to own. A batch smaller than this is never capped.
 */
export const MIN_DISCOVERIES = 8;

/**
 * The most records one resolve may look up, however large the batch.
 *
 * A bound on the network rather than on the answer. Every miss is a search across every searchable
 * provider, so a runaway batch would otherwise spend a provider's whole rate budget on one refill
 * and leave nothing for the next.
 *
 * Counted as ATTEMPTS rather than successes, since a search that found nothing cost the same round
 * trip as one that found something.
 */
export const MAX_DISCOVERIES = 32;

/**
 * How many lookups this batch gets: one per pick, held between the two bounds.
 *
 * It was a flat eight, which was sized for discovery as a garnish on an hour the library could
 * mostly fill — and that is precisely the case this path does NOT exist for. Give a briefed station
 * a theme its playlists have never covered and every pick in the batch needs a lookup, so a
 * twenty-four-pick refill spent its allowance a third of the way in and the rest were dropped as
 * "not in the catalog" without a single provider being asked about them. The symptom is
 * indistinguishable from a provider that carried nothing, which is why it is logged.
 *
 * Scaling with the batch is what makes the ceiling a runaway guard again rather than the thing that
 * decides how well a brief is served: an ordinary refill never comes near it, and an oversampled one
 * gets a lookup for every record it named.
 */
export const discoveryCap = (picks: number): number => Math.min(Math.max(picks, MIN_DISCOVERIES), MAX_DISCOVERIES);

/**
 * A pick that has been matched to a catalog row, carrying what the rules judge it by.
 *
 * The keys are computed once, here, through the same helpers `play_history` is written with, rather
 * than recomputed at each rule. A rotation rule that silently never matches has no symptom except a
 * station that repeats itself, so the fewer places these are derived the better.
 */
interface Identified extends RotationCandidate {
    pick: TrackPick;
    trackId: string;
    /**
     * The catalog's own title and lead artist for the track that was matched, which is what the
     * keys above were built from and what the item carries as its identity.
     *
     * Deliberately not the pick's own strings. A pick is what something ASKED for and the row is
     * what the station found, and where they differ it is the row that airs, is written to
     * `play_history` and is compared against on the next refill.
     */
    title: string;
    artist: string;
}

/**
 * A record a shortlist may offer: one the library holds (with its catalog id), or one only a similarity
 * source has named so far. See {@link PickResolver.screen}.
 */
export interface ScreenCandidate {
    title: string;
    /** The lead artist, never a credit line. */
    artist: string;
    /** The catalog's id, for a record the library holds. */
    trackId?: string;
    /** The year a source gave, for a record the library does not hold. Absent is eligible for any period. */
    year?: number;
}

/** A resolved track with its keys still attached, so the last rule can be applied to it. */
type Airable = RundownTrack & RotationCandidate & { mixEntry?: string };

/** Drop the keys again. They are a rotation concern and a rundown item has no business carrying them. */
const toRundownTrack = ({
    songKey: _song,
    artistKey: _artist,
    creditKey: _credit,
    acts: _acts,
    rating: _rating,
    mixEntry: _entry,
    ...track
}: Airable): RundownTrack => track;

/**
 * Turning a chosen track into something the station can actually air.
 *
 * A pick names a work; a lineup item has to name a COPY, because that is what
 * the player is eventually handed — `pluginId` + `externalId`, which is the key
 * of `deadair.track_sources`. This is the step between, and it is where a pick
 * that nothing can play is dropped rather than becoming a gap on the mount.
 *
 * Three rungs:
 *
 *   1. The pick carries a canonical id (everything the catalog generator picks),
 *      or its title and artist match a catalog row.
 *   2. A provider has it under that exact name: it is ingested, becoming a real
 *      catalog row with a binding, and resolves like anything else from then on.
 *      See {@link ProviderTrackLookup}, and note the discovery is bounded per
 *      call and gated by `rotation.discover`.
 *   3. Neither: the pick is discarded and logged.
 *
 * Rung 2 is what makes "the provider's whole catalog" mean anything. The library
 * is filled by walking the connected account's playlists, so a station whose
 * playlists are ambient cannot match a metal record however well its provider
 * knows one — the pick was good, the copy exists, and it was being dropped for
 * want of a lookup. It ingests rather than airing straight from the provider
 * because the player fetches every record through `track_sources`, so a copy with
 * no binding has no URL; the row is the mechanism, not bookkeeping.
 *
 * The rules still run afterwards, and that ORDER is load-bearing rather than
 * incidental: a newly ingested track inherits whatever the operator already
 * thinks of its artist, so a record by a disliked act is dropped at rung 2's
 * expense rather than aired because nothing had an opinion about it yet.
 *
 * ## It is also where the rotation rules are enforced, and that is not tidiness
 *
 * The rules used to live inside `CatalogSetGenerator` alone, which was correct
 * exactly as long as it was the only generator. It is not: a {@link SetGenerator}
 * pick is a NAME, so any second binding — a model, an operator's request, a
 * plugin that programmes the station — hands over titles that nothing has judged.
 * A dislike is documented as an INSTRUCTION that no lineup may turn off, so a
 * generator able to route around it is a correctness hole rather than a matter of
 * taste.
 *
 * So the rules are applied HERE, at the one step every pick from every source
 * passes through on its way to becoming something airable. `CatalogSetGenerator`
 * still filters before its own draw and that is not redundant: filtering early is
 * what makes the draw efficient, and filtering here is what makes it guaranteed.
 * **Do not delete either one on the grounds that the other exists.**
 *
 * The one rule applied after the drops rather than before them is
 * {@link spaceArtists}, because spacing a batch and then removing two of its
 * tracks closes the gap back up. See {@link applyRules}.
 */
@Injectable()
export class PickResolver {
    constructor(
        private readonly candidates: CandidatesRepository,
        // The station's never-play rules, read on every judging pass so a rule an operator just wrote
        // holds from the next pick. See `block.rules.ts`.
        private readonly neverPlay: NeverPlay,
        private readonly tracks: TracksRepository,
        private readonly analysis: AnalysisRepository,
        private readonly history: PlayHistoryRepository,
        private readonly lookup: ProviderTrackLookup,
        private readonly ingest: CatalogResolverService,
        // For one question: which providers can actually be asked for audio. A binding whose plugin
        // cannot is excluded from the delivery choice rather than chosen and then skipped on air.
        private readonly plugins: PluginRegistry,
        private readonly activity: ActivityRecorder,
        // Says when the repeat window gave way. Here and not in the floor, because this is the step
        // that decides what airs: a repeat the floor let back in that this then drops never aired.
        private readonly repeatWatch: RepeatWatch,
        private readonly identity: StationIdentity,
        // The model's stored answers to a show's judge splits, and where an unanswered one is asked for.
        private readonly judgements: MixJudgeRepository,
        private readonly config: AppConfig,
        private readonly logger: Logger,
    ) {}

    /**
     * Resolve a batch of picks, in order, dropping what cannot be played.
     *
     * Batched because the two lookups behind it are: one query for the bindings
     * and one for the display metadata, however many picks there are. A refill of
     * fifteen tracks costs the same as one.
     *
     * @param rules - The rules in force for the lineup these picks are for, which
     *   every pick is judged against here whatever chose it.
     * @param options.preference - Plugin ids in the operator's order, for a work several
     *   providers can serve.
     * @param options.era - The period this broadcast plays, when it was asked for one. Judged HERE
     *   for the reason everything else is: a pick is a NAME, so a generator that never read the
     *   catalog can hand over a record from the wrong decade and mean no harm by it.
     * @param options.avoidArtistKeys - Artists to drop outright, over whatever window the caller
     *   scoped it to — see `PlanRequest.avoidArtistKeys` for why that window is narrow.
     * @param options.seedArtistKey - The artist already at the tail of the order, so
     *   {@link spaceArtists} does not open this batch with them.
     * @param options.queuedArtistKeys - Artists queued inside the cooldown of where this batch
     *   begins, held like aired ones until holding them would leave fewer than `want`. See
     *   `applyRulesHoldingQueue`.
     * @param options.want - How many records the caller needs, which is what the cooldown gives way
     *   to rather than starve. Absent, it never gives way.
     */
    async resolve(
        picks: readonly TrackPick[],
        rules: ResolvedRules,
        options: {
            preference?: readonly string[];
            era?: EraWindow;
            avoidArtistKeys?: ReadonlySet<string>;
            seedArtistKey?: string;
            queuedArtistKeys?: ReadonlySet<string>;
            want?: number;
            /**
             * How many of these picks may cost a provider lookup, overriding
             * {@link discoveryCap}.
             *
             * For a caller whose batch is not a refill. The cap exists to keep one background
             * refill from spending a provider's whole rate budget and leaving nothing for the
             * next one, and that argument does not reach an operator who has just asked for one
             * specific document: there is no next refill competing for the budget, the ask is a
             * one-off, and the batch is already bounded by whatever produced it.
             *
             * Airing a published chart is that caller. `MAX_CHART_ENTRIES` is 100 and every entry
             * is a name the library almost certainly does not hold, so the refill cap of 32 threw
             * away two thirds of the document the operator chose and said so only at `info`.
             */
            discoveries?: number;
            /**
             * Skip {@link spaceArtists} and hand back the resolved batch in input order.
             *
             * For a document whose order IS the content (a chart countdown), where respacing
             * would move the most frequent act to the front of the order rather than leaving it
             * at whatever position the countdown put it. Nothing else changes: the drops, the
             * veto and the bindings above still run: this only decides what the LAST step does
             * with what survived them.
             */
            keepOrder?: boolean;
            /** The broadcast these picks are for, which a mode- or slot-scoped never-play rule is judged against. */
            broadcast?: PickBroadcast;
            /**
             * The show's mix flow and its counts so far, judged LAST, on the batch in the order it will
             * air: a record a block or a limit holds is left out. Never passed with `keepOrder` or
             * `overrule`, which is how a request and its follow-ons are exempt. See `holdMixFlow`.
             */
            mix?: MixInForce;
            /**
             * A listener insisted on this record after the station turned it down, so judge it by the
             * three things nobody at the radio can overrule and nothing else: a never-play rule, a
             * `clean-only` advisory policy, and a copy some provider will actually serve.
             *
             * Everything else the station decides for itself goes: `rules` (the repeat window, the
             * cooldown, the caps), a dislike, the period and the length bounds. The first are
             * preferences about how often, and the last three are the station's taste, which a
             * listener asking twice is allowed to outvote. A never-play rule is the operator's
             * instruction rather than taste, and `clean-only` is a promise about what the station
             * airs, so those two hold however hard anybody asks. The order is kept, as `keepOrder`
             * keeps it, since there is nothing to space.
             */
            overrule?: boolean;
        } = {},
    ): Promise<RundownTrack[]> {
        if (picks.length === 0) return [];

        const { preference = [], avoidArtistKeys, seedArtistKey, queuedArtistKeys, want = 0, discoveries, broadcast, overrule = false } = options;
        const era = overrule ? undefined : options.era;
        const keepOrder = overrule || options.keepOrder;
        const policy = advisoryPolicy(this.config);

        const identified = await this.identify(picks, discoveries);
        if (identified.length === 0) return [];

        const eligible = await this.judge(identified, rules, { era, avoidArtistKeys, queuedArtistKeys, want, broadcast, overrule });
        if (eligible.length === 0) return [];

        const trackIds = eligible.map(entry => entry.trackId);
        // A third batch query alongside the two that were already here, so a refill of
        // fifteen tracks still costs three round trips rather than three per track.
        // `trustedAnalysisFor` has already dropped anything not worth acting on -- a
        // failure, a partial file, an older schema version -- so a miss here and an
        // unmeasured track are the same thing to the code below, which is the point.
        const [bindings, metadata, measured] = await Promise.all([
            // The advisory policy applies HERE, at the one step every pick from every generator
            // reaches, for exactly the reason the rotation rules do: a pick is a NAME, so a model
            // or an operator's request hands over records nothing has judged. Under `clean-only` a
            // work with no clean copy gets no binding and falls into the drop below, which is the
            // existing "nothing can play this" path rather than a second mechanism.
            this.candidates.bindingsFor(trackIds, preference, policy, streamCapableIds(this.plugins.list())),
            this.tracks.findByIds(trackIds),
            this.analysis.trustedAnalysisFor(trackIds, ANALYSIS_READABLE_SINCE_VERSION),
        ]);

        const bounds = trackLengthBounds(this.config);
        const resolved: Airable[] = [];
        for (const entry of eligible) {
            const { pick, trackId } = entry;
            const binding = bindings.get(trackId);
            if (!binding) {
                // Every provider that carried it has stopped, OR the station is clean-only and no
                // copy is positively marked clean. The catalog still knows the work; nothing that
                // may air can play it, so it is one track skipped rather than a gap.
                //
                // The two are named separately because they want opposite fixes and are otherwise
                // indistinguishable in a log: one is an upstream that dropped a record, the other
                // is the operator's own policy doing exactly what it was set to do.
                this.logger.warn(
                    demandsClean(policy)
                        ? 'director: no clean copy of a chosen track, and the station is clean-only; skipping it'
                        : 'director: no provider still serves a chosen track; skipping it',
                    { track: `${pick.artist} — ${pick.title}` },
                );
                continue;
            }

            // Judged on the same binding the item is about to be built from, so the draw's SQL and
            // this step read the same fact about the same copy. A binding with no measured duration
            // always fits: see `track.length.ts`.
            if (!overrule && !fitsLength(binding.durationMs, bounds)) {
                this.logger.warn("director: a chosen track is outside the station's length bounds; skipping it", {
                    track: `${pick.artist}: ${pick.title}`,
                    seconds: Math.round(binding.durationMs! / 1000),
                });
                continue;
            }

            const row = metadata.get(trackId);
            resolved.push({
                artistKey: entry.artistKey,
                ...(entry.creditKey === undefined ? {} : { creditKey: entry.creditKey }),
                ...(entry.acts === undefined ? {} : { acts: entry.acts }),
                songKey: entry.songKey,
                pluginId: binding.pluginId,
                externalId: binding.externalId,
                title: row?.title ?? entry.title,
                // The credit as written on the release when the catalog has it, because that
                // is what a listener sees. It is a DISPLAY string and frequently a whole credit
                // line in one element, which is exactly why identity rides beside it rather than
                // being read back out of `artists[0]`.
                artists: row?.credit ? [row.credit] : [entry.artist],
                artist: entry.artist,
                ...(binding.durationMs === undefined ? {} : { durationMs: binding.durationMs }),
                ...(row?.album == null ? {} : { album: row.album }),
                ...(row?.artworkUrl == null ? {} : { artworkUrl: row.artworkUrl }),
                ...(row?.year == null ? {} : { year: row.year }),
                // The snapshot as it stands NOW. It is retaken by `DirectorService` if the
                // measurement lands after this, which is why the mapping is shared rather than
                // written here: see `track.measurement.ts`.
                ...measurementOf(measured.get(trackId)),
                trackId,
                // Where a chart placed it, when a chart named it: what the pick was asked FOR rather
                // than anything about the row matched, so it is the one field taken from the pick.
                ...(pick.chart === undefined ? {} : { chart: pick.chart }),
                // A deep cut, for the same reason: it is why the pick was drawn, not a fact of the row.
                ...(pick.deepCut === true ? { deepCut: true as const } : {}),
                // Why the model picked it, for the as-run log and nothing else. See `pick.reason.ts`.
                ...(pick.pickedBecause === undefined ? {} : { pickedBecause: pick.pickedBecause }),
                // Which `require` node asked for it, so the flow walks it from there. Stripped by `toRundownTrack`.
                ...(pick.mixEntry === undefined ? {} : { mixEntry: pick.mixEntry }),
            });
        }

        // Last, and only now that every drop above has happened. Spacing a batch and then
        // removing two of its tracks closes the gap back up and puts one artist back on its
        // own heels, which is the one thing this rule exists to prevent. The seed extends that
        // guarantee across the batch boundary: without it the first placement is compared against
        // nothing, and a refill can open with whoever the tail just closed on.
        //
        // `keepOrder` skips all of that: a chart countdown's order is the content, and respacing
        // it would pull the most frequent act forward, which is exactly what reorders a countdown.
        if (keepOrder) return resolved.map(toRundownTrack);
        // Then the cooldown inside the batch, which only the spaced order can be judged in: spacing
        // keeps one artist off their own heels, and this keeps their second record a cooldown after
        // the first rather than two records after it. Not for `keepOrder` either: a countdown, a
        // request and a mixed-in record are placed rather than programmed, and keep the order given.
        // Between the two, and only when the operator asked, a walk between close tempos inside the order
        // spacing made: it never puts an act beside itself, and the cooldown still judges what it hands back.
        // Only over the first `want`, the records the caller keeps: walked over the oversample, it would pull
        // whatever tail record sits nearest the head's tempo past the caller's cut, and so choose records.
        const artistsApart = spaceArtists(resolved, seedArtistKey);
        const kept = want > 0 && want < artistsApart.length ? want : artistsApart.length;
        const ordered = settingIsOn(this.config, TEMPO_FLOW_KEY, DEFAULT_TEMPO_FLOW)
            ? [...flowByTempo(artistsApart.slice(0, kept)), ...artistsApart.slice(kept)]
            : artistsApart;
        const spaced = holdArtistCooldown(ordered, rules.artistCooldownMinutes, recordSpacingLength, want);
        if (options.mix === undefined || spaced.length === 0) return spaced.map(toRundownTrack);
        // Last of all, on the order the batch will air in, because a limit counts as it goes: the
        // third black metal record is held because of the two in front of it.
        return (await this.holdForMix(spaced, options.mix)).map(toRundownTrack);
    }

    /** {@link resolve}'s last step: the batch without what the show's mix flow holds. See `holdMixFlow`. */
    private async holdForMix(batch: readonly Airable[], mix: MixInForce): Promise<Airable[]> {
        const read = await this.mixRecordsFor(batch, mix);
        const records = batch.map((entry, index) => ({
            entry,
            ...read[index]!,
            ...(entry.trackId === undefined ? {} : { trackId: entry.trackId }),
            ...(entry.mixEntry === undefined ? {} : { mixEntry: entry.mixEntry }),
        }));
        const { kept, held, gaveWay } = holdMixFlow(records, mix);
        if (held.length > 0 || gaveWay) {
            this.logger.debug("director: the show's mix flow held some chosen tracks", {
                offered: batch.length,
                kept: kept.length,
                held: held.map(({ record, at }) => `${record.artist}: ${record.title} at ${at}`),
            });
        }
        if (gaveWay)
            this.logger.warn("director: the show's mix flow would have held every record in a batch; its limits gave way", { kept: kept.length });
        await this.askLater(
            mix,
            held.map(({ record, at }) => ({ record, at })),
        );
        return kept.map(record => record.entry);
    }

    /**
     * The flow's view of some records: each one's band's main genre, release year and the model's stored
     * answers to the flow's questions. A read that fails costs what it read and never the batch: a flow
     * that cannot read genres still holds by band, and a judge with no answers holds what it asks about.
     */
    private async mixRecordsFor(
        items: readonly { title: string; artist: string; trackId?: string; year?: number }[],
        mix: MixInForce,
    ): Promise<MixRecord[]> {
        const trackIds = items.flatMap(item => (item.trackId === undefined ? [] : [item.trackId]));
        const questions = judgeQuestions(mix.flow).map(question => question.key);
        const [genres, judged, energies] = await Promise.all([
            this.candidates.mainGenresFor(trackIds).catch(error => {
                this.logger.warn('director: could not read main genres for the mix flow', { error: errorText(error) });
                return new Map<string, string>();
            }),
            questions.length === 0 || trackIds.length === 0
                ? Promise.resolve(new Map<string, Map<string, boolean>>())
                : this.judgements.answersFor(trackIds, questions).catch(error => {
                      this.logger.warn("director: could not read the model's answers for the mix flow", { error: errorText(error) });
                      return new Map<string, Map<string, boolean>>();
                  }),
            // Only for a flow that splits by energy. A failed read reads every record as unmeasured,
            // which goes down "everything else", as a band with no genre matches no genre branch.
            !splitsByEnergy(mix.flow) || trackIds.length === 0
                ? Promise.resolve(new Map<string, 'low' | 'medium' | 'high'>())
                : this.analysis
                      .energiesFor(trackIds, ANALYSIS_READABLE_SINCE_VERSION)
                      .then(energyBandsOf)
                      .catch(error => {
                          this.logger.warn('director: could not read measured energy for the mix flow', { error: errorText(error) });
                          return new Map<string, 'low' | 'medium' | 'high'>();
                      }),
        ]);
        return items.map(item =>
            withEnergy({ ...mixRecordOf(item, genres, judged), ...(item.year === undefined ? {} : { year: item.year }) }, item, energies),
        );
    }

    /** Write a pending question for each record held at a judge split for want of an answer, so `MixJudgeJob` asks. */
    private async askLater(mix: MixInForce, held: readonly { record: MixRecord & { trackId?: string }; at: string }[]): Promise<void> {
        const byQuestion = new Map<string, { question: string; trackIds: Set<string> }>();
        for (const { record, at } of held) {
            const node = mix.flow.nodes.find(candidate => candidate.id === at);
            if (node?.kind !== 'split' || node.splitBy !== 'judged' || node.question === undefined || record.trackId === undefined) continue;
            const key = judgeKey(node.question);
            const entry = byQuestion.get(key) ?? { question: node.question, trackIds: new Set<string>() };
            entry.trackIds.add(record.trackId);
            byQuestion.set(key, entry);
        }
        for (const [key, { question, trackIds }] of byQuestion) {
            await this.judgements.askLater(key, question, [...trackIds]).catch(error => {
                this.logger.warn("director: could not ask the model about records the mix flow's judge held", { error: errorText(error) });
            });
        }
    }

    /**
     * Run a batch already bound for the mount through the one instruction no lineup may switch off,
     * without touching anything else about it.
     *
     * For a playlist put on air rather than a set the station generated. `resolve` cannot serve this
     * caller: it ends by respacing the batch and it overwrites title and artist from the catalog row
     * (`resolve`, above), and a playlist's order is the operator's order and its strings are the
     * provider's — neither of which this may touch. So it reuses the same helpers `resolve` calls at
     * the corresponding step — {@link rejectBarred} over {@link CandidatesRepository.standingsFor},
     * {@link withinPeriod} over {@link CandidatesRepository.yearsFor}, {@link CandidatesRepository.bindingsFor}
     * under {@link advisoryPolicy} — rather than a second copy of the rule that could drift from it.
     *
     * No rules argument: a playlist gets `NO_RULES` regardless, so the repeat window, the artist
     * cooldown and the per-artist cap have nothing to apply here.
     *
     * A track with no `trackId` — not yet catalogued — is held to the never-play rules that read a
     * title and an album, and otherwise passes through UNLESS the policy
     * `demandsClean`, in which case it drops with everything else the advisory rejects: silence is
     * not consent, and an uncatalogued copy has said nothing about its own advisory. See
     * `advisory.policy.ts:80-88`.
     */
    async vet(
        tracks: readonly RundownTrack[],
        options: { era?: EraWindow; preference?: readonly string[]; broadcast?: PickBroadcast },
    ): Promise<RundownTrack[]> {
        if (tracks.length === 0) return [];

        const { era, preference = [], broadcast } = options;
        const policy = advisoryPolicy(this.config);
        const bounds = trackLengthBounds(this.config);
        const trackIds = tracks.flatMap(track => (track.trackId === undefined ? [] : [track.trackId]));

        const holding = await this.neverPlay.holding(broadcast);
        const [blocked, standings, years, bindings] = await Promise.all([
            this.neverPlay.blockedUnder(holding, trackIds),
            this.candidates.standingsFor(trackIds),
            bindsAnything(era) ? this.candidates.yearsFor(trackIds) : Promise.resolve(new Map<string, number>()),
            this.candidates.bindingsFor(trackIds, preference, policy, streamCapableIds(this.plugins.list())),
        ]);

        // Built only so `rejectBarred` can be reused rather than reimplemented: it reads nothing but
        // `.rating` and `.suspended`, so the other two `RotationCandidate` fields are blanks nothing
        // here uses.
        const rated = tracks.map(track => {
            const standing = track.trackId === undefined ? undefined : standings.get(track.trackId);
            return {
                track,
                songKey: '',
                artistKey: '',
                rating: standing?.rating,
                ...(standing?.suspended === true ? { suspended: true as const } : {}),
            };
        });
        const notDisliked = new Set(rejectBarred(rated));

        const vetted: RundownTrack[] = [];
        for (const entry of rated) {
            if (!notDisliked.has(entry)) continue;

            const { track } = entry;
            // A playlist is a generator this station never asked its rules about, so a never-play
            // rule holds over it exactly as a dislike does. Named, since one rule can empty a
            // playlist and the operator needs to know which.
            // A track the catalog has not taken in has a title and an album, which is enough for some.
            const rule = track.trackId === undefined ? blockedByName(holding, track) : blocked.get(track.trackId);
            if (rule !== undefined) {
                this.logger.info('director: a never-play rule kept a chosen track off air', {
                    track: `${track.artist} — ${track.title}`,
                    rule: `${rule.field}:${rule.value}`,
                });
                continue;
            }
            const year = track.trackId === undefined ? undefined : years.get(track.trackId);
            if (bindsAnything(era) && !withinPeriod(year, era)) continue;

            if (track.trackId === undefined) {
                if (demandsClean(policy)) {
                    this.logger.warn('director: no clean copy of a chosen track, and the station is clean-only; skipping it', {
                        track: `${track.artist} — ${track.title}`,
                    });
                    continue;
                }
                if (!fitsLength(track.durationMs, bounds)) {
                    this.logger.warn("director: a chosen track is outside the station's length bounds; skipping it", {
                        track: `${track.artist}: ${track.title}`,
                        seconds: Math.round(track.durationMs! / 1000),
                    });
                    continue;
                }
                vetted.push(track);
                continue;
            }

            if (!bindings.has(track.trackId)) {
                this.logger.warn(
                    demandsClean(policy)
                        ? 'director: no clean copy of a chosen track, and the station is clean-only; skipping it'
                        : 'director: no provider still serves a chosen track; skipping it',
                    { track: `${track.artist} — ${track.title}` },
                );
                continue;
            }

            // The airing duration: the track's own, when the provider that listed it already said (
            // a playlist read straight off a provider carries this before any binding is chosen),
            // else the binding's. See `track.length.ts`.
            const durationMs = track.durationMs ?? bindings.get(track.trackId)?.durationMs;
            if (!fitsLength(durationMs, bounds)) {
                this.logger.warn("director: a chosen track is outside the station's length bounds; skipping it", {
                    track: `${track.artist}: ${track.title}`,
                    seconds: Math.round(durationMs! / 1000),
                });
                continue;
            }

            vetted.push(track);
        }

        return vetted;
    }

    /**
     * Which of these records the rules would let air now, BEFORE anything chooses between them.
     *
     * For a shortlist handed to a model (`ModelSetGenerator`), so every line it reads is a record that
     * can air, and the model's few dozen output tokens are not spent on one the rules then drop. The
     * same reads and the same rules {@link resolve} judges a pick by, with three differences, each
     * because nothing has been CHOSEN yet:
     *
     * - **No caps.** The per-artist and per-album caps are about one batch's variety, and which two of
     *   an artist's records make the batch is the model's choice to make; `resolve` caps what it chose.
     * - **A record only a similarity source has named is judged by its keys**, since it has no catalog
     *   row yet: the windows, an artist the operator disliked or suspended, and the period by the year
     *   the source gave (an unknown year is eligible, as it is in the draw). A never-play rule
     *   that reads a title is judged here, and one that needs its tags by `resolve`, once the pick is taken in.
     * - **`RepeatWatch` is not told** when the window gives way. Nothing has aired, so nothing gave way.
     *
     * The give-way rules run as they do at the resolver: a queued artist is let back in when holding
     * them would leave fewer than `want`, and the repeat window only when nothing else survived. That is
     * what keeps a pre-filtered list from being the WORSE pool #37 §1 warned about: it is never
     * narrower than what `resolve` would keep. Records the running order already holds are dropped
     * outright (`avoidSongKeys`), since choosing one again is the one pick `planRecords` throws away.
     *
     * In the order offered.
     */
    async screen<T extends ScreenCandidate>(
        candidates: readonly T[],
        rules: ResolvedRules,
        options: {
            era?: EraWindow;
            avoidSongKeys?: ReadonlySet<string>;
            avoidArtistKeys?: ReadonlySet<string>;
            queuedArtistKeys?: ReadonlySet<string>;
            broadcast?: PickBroadcast;
            /** How many the caller needs, which the queued artists and the window give way to. */
            want: number;
            /**
             * The show's mix flow, so a record it would hold now is not offered: each judged on its own
             * against the counts so far, since nothing has been chosen to count yet. `resolve` judges the
             * chosen batch in order.
             */
            mix?: MixInForce;
        },
    ): Promise<T[]> {
        const { era, avoidSongKeys, avoidArtistKeys, queuedArtistKeys, broadcast, want, mix } = options;
        const keyed = candidates
            .map((candidate, index) => ({
                candidate,
                index,
                songKey: songKey(candidate.title, [candidate.artist]),
                artistKey: artistKey([candidate.artist]),
                creditKey: creditKey(candidate.artist),
            }))
            .filter(entry => avoidSongKeys?.has(entry.songKey) !== true);
        if (keyed.length === 0) return [];

        const owned = keyed.flatMap(entry => (entry.candidate.trackId === undefined ? [] : [{ ...entry, trackId: entry.candidate.trackId }]));
        const named = keyed.filter(entry => entry.candidate.trackId === undefined);
        const [ownedLeft, disliked, recent, holding] = await Promise.all([
            this.standingsAndPeriod(owned, era, broadcast),
            named.length === 0 ? Promise.resolve(new Set<string>()) : this.tracks.dislikedArtistKeys(named.map(entry => entry.candidate.artist)),
            this.recentlyAired(rules, avoidArtistKeys),
            named.length === 0 ? Promise.resolve([]) : this.neverPlay.holding(broadcast),
        ]);
        const namedLeft = named.filter(
            entry =>
                !disliked.has(entry.artistKey) &&
                (!bindsAnything(era) || withinPeriod(entry.candidate.year, era)) &&
                blockedByName(holding, { title: entry.candidate.title }) === undefined,
        );

        const offered = [...ownedLeft, ...namedLeft].sort((left, right) => left.index - right.index);
        const uncapped = { ...rules, maxPerArtist: 0, maxPerAlbum: 0 };
        const windowed = (await this.holdWindows(offered, uncapped, recent, queuedArtistKeys, want, false)).map(entry => entry.candidate);
        if (mix === undefined || windowed.length === 0) return windowed;
        const read = await this.mixRecordsFor(windowed, mix);
        const walks = windowed.map((candidate, index) => ({
            candidate,
            record: { ...read[index]!, ...(candidate.trackId === undefined ? {} : { trackId: candidate.trackId }) },
            walk: walkRecord(mix.flow, read[index]!, mix.ctx),
        }));
        const open = walks.filter(entry => entry.walk.heldAt === undefined).map(entry => entry.candidate);
        // What a judge held for want of an answer is asked about now, so it can be offered next refill.
        await this.askLater(
            mix,
            walks.flatMap(entry => (entry.walk.heldAt === undefined ? [] : [{ record: entry.record, at: entry.walk.heldAt }])),
        );
        // Never narrower than nothing: a flow that would hold the whole list leaves it to `resolve`.
        return open.length > 0 ? open : windowed;
    }

    /**
     * Drop everything the rules say may not air, whatever named it.
     *
     * Two reads, both of which {@link CatalogSetGenerator} also makes and neither of which can be
     * shared with it: a generator that never touched the catalog has produced no ratings, and the
     * windows move — a refill that ran a minute ago has itself changed the answer, which is why they
     * are read at judging time rather than passed in.
     *
     * A pick the catalog has no rating row for is KEPT. `identify` has already established the track
     * exists, so a missing rating is a join that found no album rather than a record nobody has an
     * opinion about, and dropping on it would silently refuse tracks for having no artwork.
     *
     * @param avoidArtistKeys - Unioned into the artist-cooldown set before {@link applyRules} runs,
     *   so an artist the caller has flagged is dropped outright rather than merely capped. The
     *   caller scopes this to a narrow window; `judge` itself has no opinion about how wide it is.
     * @param overrule - Only the never-play rules, for a listener who insisted. See `resolve`.
     */
    private async judge(
        identified: readonly Identified[],
        rules: ResolvedRules,
        {
            era,
            avoidArtistKeys,
            queuedArtistKeys,
            want,
            broadcast,
            overrule,
        }: {
            era?: EraWindow | undefined;
            avoidArtistKeys?: ReadonlySet<string> | undefined;
            queuedArtistKeys?: ReadonlySet<string> | undefined;
            want: number;
            broadcast?: PickBroadcast | undefined;
            overrule: boolean;
        },
    ): Promise<Identified[]> {
        const trackIds = identified.map(entry => entry.trackId);
        if (overrule) {
            // No ratings, no windows and no years to read: none of them can drop an overruled pick.
            const blocked = await this.neverPlay.blocked(trackIds, broadcast);
            return blocked.size === 0 ? [...identified] : identified.filter(entry => !blocked.has(entry.trackId));
        }
        const [inPeriod, recent] = await Promise.all([
            this.standingsAndPeriod(identified, era, broadcast),
            this.recentlyAired(rules, avoidArtistKeys),
        ]);
        return await this.holdWindows(inPeriod, rules, recent, queuedArtistKeys, want, true);
    }

    /**
     * Drop what no window can let back in: a never-play rule, and outside the period; and stamp what
     * is left with its rating, so {@link rejectBarred} can drop a dislike with the windows. Three reads
     * against the catalog, made together.
     */
    private async standingsAndPeriod<T extends RotationCandidate & { trackId: string }>(
        identified: readonly T[],
        era: EraWindow | undefined,
        broadcast: PickBroadcast | undefined,
    ): Promise<T[]> {
        const trackIds = identified.map(entry => entry.trackId);
        if (trackIds.length === 0) return [];
        const [blocked, standings, years] = await Promise.all([
            this.neverPlay.blocked(trackIds, broadcast),
            this.candidates.standingsFor(trackIds),
            // Only when there is a period to judge against. An unbriefed broadcast pays no round
            // trip for a question nobody asked, which is the same shape the two window reads in
            // `recentlyAired` take when their rules are switched off.
            bindsAnything(era) ? this.candidates.yearsFor(trackIds) : Promise.resolve(new Map<string, number>()),
        ]);

        // FIRST, beside the dislike and for its reason: absolute, cheapest, and not something a
        // lineup can switch off, so it must not live on `ResolvedRules` where `NO_RULES` would zero
        // it. A setlist plays its own records and still never plays a genre the station forbade.
        const allowed = blocked.size === 0 ? identified : identified.filter(entry => !blocked.has(entry.trackId));
        if (allowed.length < identified.length) {
            this.logger.debug('director: never-play rules dropped some chosen tracks', {
                offered: identified.length,
                kept: allowed.length,
                rules: [...new Set([...blocked.values()].map(rule => `${rule.field}:${rule.value}`))],
            });
        }

        const judged = allowed.map(entry => {
            const standing = standings.get(entry.trackId);
            if (standing === undefined) return entry;
            return { ...entry, rating: standing.rating, ...(standing.suspended ? { suspended: true as const } : {}) };
        });

        // Beside `rejectBarred` rather than inside `applyRules`, and for `rotation.advisory`'s
        // reason: `NO_RULES` zeroes that bag, and a SETLIST — whose whole mechanism is starting from
        // the rules off — would silently begin playing any decade. The period is not a rotation rule,
        // it is what the broadcast IS.
        const inPeriod = bindsAnything(era) ? judged.filter(entry => withinPeriod(years.get(entry.trackId), era)) : judged;
        if (inPeriod.length < judged.length) {
            this.logger.debug('director: some chosen tracks fall outside the period this broadcast plays', {
                offered: judged.length,
                kept: inPeriod.length,
                era,
            });
        }
        return inPeriod;
    }

    /** What the two windows hold now: the songs inside the repeat window, and the artists inside the cooldown. */
    private async recentlyAired(rules: ResolvedRules, avoidArtistKeys: ReadonlySet<string> | undefined): Promise<RecentlyAired> {
        const [songKeys, recentArtistKeys] = await Promise.all([
            this.history.songKeysSince(rules.repeatWindowDays, this.identity.stationKey),
            this.history.artistKeysSince(rules.artistCooldownMinutes, this.identity.stationKey),
        ]);
        // Unioned rather than queried for: the tail's artists are not aired yet, so no window read
        // above could ever have found them. `Set` rather than array union because `applyRules` calls
        // `.has()` on this per candidate.
        return { songKeys, artistKeys: avoidArtistKeys === undefined ? recentArtistKeys : new Set([...recentArtistKeys, ...avoidArtistKeys]) };
    }

    /**
     * The rotation rules over what is left, with the queued artists and the repeat window giving way
     * the way they do in the floor.
     *
     * @param report - Whether this pass decides what airs, so `RepeatWatch` is told when the window gave
     *   way. {@link screen} says no: a shortlist offered to a model has decided nothing yet.
     */
    private async holdWindows<T extends RotationCandidate>(
        inPeriod: readonly T[],
        rules: ResolvedRules,
        { songKeys, artistKeys }: RecentlyAired,
        queuedArtistKeys: ReadonlySet<string> | undefined,
        want: number,
        report: boolean,
    ): Promise<T[]> {
        // The queued artists ride the same check as the aired ones and give way only when holding
        // them would leave the batch short. See `applyRulesHoldingQueue`.
        //
        // The repeat window gives way after them, longest off air first, and only when the rules left
        // the batch EMPTY: a batch short of `want` still grows the order, and letting a record back in
        // to make up the number is how one aired twice in an hour. It has to be judged here as well as
        // in the floor: a floor that let a repeat back in would otherwise hand this a pick it then
        // drops. See `letRepeatsBackIn`. The ages are read only then, and a failed read costs the
        // give-way and never the batch.
        //
        // A known act inside a joined credit counts for all of it, as in the floor: see `knownActsOf`.
        // Asked only when a joined credit is in play, and a failed read spaces as before.
        const joinedActs = actsInJoinedCredits([
            ...artistKeys,
            ...(queuedArtistKeys ?? []),
            ...inPeriod.map(entry => entry.creditKey ?? entry.artistKey),
        ]);
        const known = joinedActs.length === 0 ? new Set<string>() : await this.candidates.knownActs(joinedActs).catch(() => new Set<string>());
        const recent = { songKeys, artistKeys: withKnownActs(artistKeys, known) };
        const queued = queuedArtistKeys === undefined ? undefined : withKnownActs(queuedArtistKeys, known);
        const acted = inPeriod.map(entry => {
            const acts = knownActsOf(entry.creditKey ?? entry.artistKey, known);
            return acts === undefined ? entry : { ...entry, acts };
        });
        const held = applyRulesHoldingQueue(acted, rules, recent, queued, want);
        const eligible =
            held.length > 0 || held.length >= want || songKeys.size === 0
                ? held
                : letRepeatsBackIn(
                      acted,
                      held,
                      rules,
                      recent,
                      queued,
                      want,
                      await this.history.lastAiredSince(rules.repeatWindowDays, this.identity.stationKey).catch(() => new Map()),
                  );
        // Only for a caller that asked for a number: a request or a mixed-in record wants nothing, so
        // the window never gives way for it and its batch says nothing about whether it would have.
        if (want > 0 && report) {
            if (held.length > 0) this.repeatWatch.clear();
            else if (eligible.length > 0) this.repeatWatch.gaveWay(eligible.length, rules.repeatWindowDays);
        }
        if (eligible.length < inPeriod.length) {
            // Which rule refused how many, so a thin refill says whether the window, the cooldown or a
            // cap spent it. See `dropReasons`.
            this.logger.debug('director: the rotation rules dropped some chosen tracks', {
                offered: inPeriod.length,
                kept: eligible.length,
                ...dropReasons(acted, eligible, rules, recent, queued),
            });
        }
        return eligible;
    }

    /**
     * Attach a canonical id to every pick that has one, keeping the order.
     *
     * A pick that already carries an id is taken at its word: it came from the
     * catalog a moment ago. Only a named pick costs a lookup, and those are looked
     * up one at a time because there is no batch form of "match this title under
     * this artist" that stays as strict as the single one.
     *
     * A pick the catalog misses falls to {@link discover}, which is where the
     * network is, and which is bounded per call.
     */
    private async identify(picks: readonly TrackPick[], discoveries?: number): Promise<Identified[]> {
        const identified: Identified[] = [];
        const mayDiscover = this.mayDiscover();
        // A caller that named its own budget is not a refill and is not held to the refill's
        // bound; see `discoveries` on {@link resolve}. Still floored at zero, so a caller cannot
        // ask for a negative one and get the `attempted < cap` test backwards.
        const cap = discoveries === undefined ? discoveryCap(picks.length) : Math.max(discoveries, 0);
        let attempted = 0;
        let overCap = 0;

        for (const pick of picks) {
            // A pick that already carries an id was read off a catalog row a moment ago, so its
            // own strings ARE that row's — `TrackPick.artist` is documented as the lead artist
            // and never a credit line, and `CatalogSetGenerator` fills it from
            // `deadair.artists.name`.
            let found = pick.trackId
                ? { trackId: pick.trackId, title: pick.title, artist: pick.artist }
                : await this.candidates.findByName(pick.title, pick.artist);

            if (!found && mayDiscover) {
                if (attempted < cap) {
                    attempted += 1;
                    found = await this.discover(pick);
                } else {
                    overCap += 1;
                }
            }

            if (!found) {
                this.logger.warn('director: a chosen track is not in the catalog; skipping it', {
                    track: `${pick.artist} — ${pick.title}`,
                });
                continue;
            }
            identified.push({
                pick,
                trackId: found.trackId,
                title: found.title,
                artist: found.artist,
                // Off the matched ROW rather than the pick that matched it, which is what makes
                // these keys the same ones `play_history` writes when the track airs. The lead
                // artist is what identity is taken from, never the credit line.
                songKey: songKey(found.title, [found.artist]),
                artistKey: artistKey([found.artist]),
                // The same lead with its joins kept, for the spacing rules alone: see `artistCreditsOverlap`.
                creditKey: creditKey(found.artist),
            });
        }

        if (overCap > 0) {
            // Said out loud rather than absorbed. A cap that silently truncates reads exactly like a
            // provider that had nothing, and the two want opposite fixes: raise the bound, or look
            // at why a whole batch is naming records nothing carries.
            // Not "the per-refill cap" any more: a caller may name its own budget, and a chart
            // truncated at 32 would otherwise report itself as a refill that ran out of lookups.
            this.logger.info('director: stopped looking records up at the lookup cap', { cap, notLookedUp: overCap });
        }
        return identified;
    }

    /**
     * Whether this refill may look records up at a provider.
     *
     * Two conditions, both cheap, and both read per call rather than held. The setting, so an
     * operator confining the station to what it owns is obeyed on the next refill rather than after
     * a restart; and whether any plugin can be searched at all, so a station with no searchable
     * provider skips the whole path instead of discovering it one pick at a time.
     */
    private mayDiscover(): boolean {
        return settingIsOn(this.config, DISCOVER_KEY, DISCOVER_DEFAULT) && this.lookup.canLookUp();
    }

    /**
     * Find one named record at a provider and make it part of the catalog.
     *
     * The ingest is the point rather than a side effect: the player fetches every record through
     * `track_sources`, so a copy with no binding has no URL and cannot air. Writing the row also
     * puts the record in front of everything that walks the catalog — measurement, enrichment, art —
     * so it is trimmed and illustrated by the existing passes rather than needing anything here.
     *
     * Never throws. A provider that is down, a record nobody carries and an item with no credited
     * artist are all the same outcome to the caller: one pick dropped from a batch that was
     * oversampled against exactly this.
     *
     * Answers with the title and lead artist of the ROW the copy landed on, so a record taken in
     * here is keyed exactly as `play_history` will write it, rather than as the pick that went
     * looking for it. For a new row those are the provider's own strings, which the ingest has just
     * written. For a copy the ingest attached to a work the catalog already held they are NOT: the
     * row keeps its title, and keying the provider's spelling instead let "Detroit Rock City - Edit"
     * through a repeat window that held "Detroit Rock City", twice in one day on 2026-10-20. A
     * catalog miss is not proof the work is new: `findByName` is strict, and a model naming the edit
     * misses the album cut the library has had for months.
     */
    private async discover(pick: TrackPick): Promise<{ trackId: string; title: string; artist: string } | undefined> {
        try {
            const found = await this.lookup.find(pick.title, pick.artist);
            if (!found) return undefined;

            // `discovered`, which is what keeps the sync's missing sweep from benching it within the
            // hour: this copy is in no playlist and a walk will never see it. See
            // `markMissingTrackSources`.
            const result = await this.ingest.ingestTrack(found.pluginId, found.track, 'discovered');
            if (result.status === 'skipped') {
                this.logger.info('director: a record found at a provider could not become a catalog row', {
                    track: `${pick.artist} — ${pick.title}`,
                    reason: result.reason,
                });
                return undefined;
            }

            this.logger.info('director: took a chosen record into the catalog from a provider', {
                track: `${pick.artist} — ${pick.title}`,
                plugin: found.pluginId,
                // Whether the station had the WORK already and only lacked this copy, which is a
                // different fact about the library from having never heard of it at all.
                created: result.created,
            });
            // The station changing its own library without having been asked to, which is the one
            // thing here an operator might want to have known about afterwards. The names come from
            // the PICK rather than from the provider's row, because a strict match is what let this
            // through and the words the station chose with are the ones worth reading back.
            void this.activity.record({
                module: 'catalog',
                kind: 'track.discovered',
                detail: `${pick.title} by ${pick.artist} was not in the library, so the station took it in from a provider to play it.`,
                data: { pluginId: found.pluginId, trackId: result.trackId, created: result.created },
            });
            // A copy attached to a row that was already there is keyed by that row. Read only then,
            // since a new row holds exactly the provider's strings, and a row that cannot be read
            // falls back to them rather than costing the pick.
            if (!result.created) {
                const row = await this.candidates.findById(result.trackId);
                if (row) return row;
            }
            // The lead, which `ProviderTrackLookup` has already matched strictly against the pick
            // and which the ingest wrote to the row. Falling back to the pick's own artist covers
            // a provider that credited nobody; the lookup would have refused it, so this is the
            // unreachable arm rather than a second behaviour.
            return { trackId: result.trackId, title: found.track.title, artist: found.track.artists[0] ?? pick.artist };
        } catch (error) {
            this.logger.warn('director: could not look up a chosen record at a provider', {
                track: `${pick.artist} — ${pick.title}`,
                error: errorText(error),
            });
            return undefined;
        }
    }
}
