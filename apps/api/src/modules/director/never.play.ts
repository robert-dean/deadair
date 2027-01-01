import { Injectable } from 'injectkit';
import { AppConfig } from '@maroonedsoftware/appconfig';
import { Logger } from '@maroonedsoftware/logger';
import { activeRules, blockedBy, compileRules, reads, type CompiledRule, type RuleEvidence } from './block.rules.js';
import { BlockRulesRepository } from './block.rules.repository.js';
import { errorText } from '#modules/shared/error.text.js';
import { LyricLabelsRepository } from '#modules/lyrics/lyric.labels.repository.js';
import { CandidatesRepository } from './candidates.repository.js';
import { readClock } from './clock.bands.js';
import { stationZone } from './clock.words.js';
import type { StationMode } from './types/director.types.js';

/**
 * What a never-play rule is scoped against, beyond the clock: the broadcast a pick is for. A caller
 * that knows passes it; one that does not leaves a mode- or slot-scoped rule unjudged rather than
 * guessing, and every unscoped rule still holds.
 */
export interface PickBroadcast {
    mode?: StationMode;
    slotId?: string;
    /**
     * These records are read off the chart the broadcast is built from, so a rule that leaves charts
     * alone does not hold. Never set for a record the station picks, a refill of a chart show included:
     * the chart did not name it.
     */
    chart?: boolean;
}

/**
 * Which records a never-play rule holding right now forbids, and which rule.
 *
 * One class so the two places that ask cannot disagree: `PickResolver`, which every pick from every
 * source passes through and which is the guarantee, and the model's music search, which narrows what
 * it shows so a model is not offered records the station will refuse. Ideas #22's rule that neither
 * is deletable because the other exists holds here as it does for a dislike.
 *
 * The rules are read and narrowed once per call and the tags only when some rule holds, so a station
 * with no rules pays one cheap read and nothing else. A record with no tags is forbidden by no genre or
 * tag rule; a `version` rule reads its title and album instead, and a `holiday` rule reads
 * those and what the record is about.
 */
@Injectable()
export class NeverPlay {
    constructor(
        private readonly rules: BlockRulesRepository,
        private readonly candidates: CandidatesRepository,
        private readonly config: AppConfig,
        private readonly labels: LyricLabelsRepository,
        private readonly logger: Logger,
    ) {}

    /** The rules holding right now for this broadcast. Empty is the ordinary answer: a station with no rules. */
    async holding(broadcast?: PickBroadcast): Promise<CompiledRule[]> {
        const now = Date.now();
        return activeRules(compileRules(await this.rules.list()), {
            clock: readClock(now, stationZone(this.config)),
            now,
            ...(broadcast?.mode === undefined ? {} : { mode: broadcast.mode }),
            ...(broadcast?.slotId === undefined ? {} : { slotId: broadcast.slotId }),
            ...(broadcast?.chart === undefined ? {} : { chart: broadcast.chart }),
        });
    }

    /** Which of these tracks a rule holding now forbids, and which rule. */
    async blocked(trackIds: readonly string[], broadcast?: PickBroadcast): Promise<Map<string, CompiledRule>> {
        if (trackIds.length === 0) return new Map();
        return await this.blockedUnder(await this.holding(broadcast), trackIds);
    }

    /** {@link blocked} against rules a caller already narrowed, so it can decide what to fetch first. */
    async blockedUnder(rules: readonly CompiledRule[], trackIds: readonly string[]): Promise<Map<string, CompiledRule>> {
        const blocked = new Map<string, CompiledRule>();
        if (rules.length === 0 || trackIds.length === 0) return blocked;

        // Each read only when a rule holding needs it, so a station with only one kind pays for one.
        const needs = (evidence: RuleEvidence): boolean => rules.some(rule => reads(rule, evidence));
        const [tags, names, subjects] = await Promise.all([
            needs('tags') ? this.candidates.tagsFor(trackIds) : Promise.resolve(new Map<string, string[]>()),
            needs('names') ? this.candidates.namesFor(trackIds) : Promise.resolve(new Map<string, { title: string; album?: string }>()),
            needs('subject') ? this.subjectsFor(trackIds) : Promise.resolve(new Map<string, string>()),
        ]);
        for (const trackId of trackIds) {
            const subject = subjects.get(trackId);
            const rule = blockedBy(rules, {
                tags: tags.get(trackId) ?? [],
                ...names.get(trackId),
                ...(subject === undefined ? {} : { subject }),
            });
            if (rule !== undefined) blocked.set(trackId, rule);
        }
        return blocked;
    }

    /**
     * What each record is about, or nothing when that cannot be read. A subject is evidence most records
     * may not have yet, so losing the read costs what it would have added and never the batch: the tags
     * and the names still judge.
     */
    private async subjectsFor(trackIds: readonly string[]): Promise<Map<string, string>> {
        try {
            return await this.labels.subjectsForTracks(trackIds);
        } catch (error) {
            this.logger.warn(
                `director: could not read what records are about, so a holiday rule judges by tags and names alone (${errorText(error)})`,
            );
            return new Map();
        }
    }
}
