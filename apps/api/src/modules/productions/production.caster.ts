import { Injectable } from 'injectkit';
import { StationLineupRepository } from '#modules/director/station.lineup.repository.js';
import { AppConfig } from '@maroonedsoftware/appconfig';
import { Logger } from '@maroonedsoftware/logger';
import { TEMPLATE_KEYS } from '#modules/director/break.templates.js';
import { PlayHistoryRepository } from '#modules/director/play.history.repository.js';
import { EnrichmentReadService, type FactBudget } from '#modules/enrichment/enrichment.read.service.js';
import { hasKind } from '#modules/personas/persona.js';
import { triviaOf } from '#modules/personas/persona.sheet.js';
import { PersonaRepository } from '#modules/personas/persona.repository.js';
import { SegmentRepository } from '#modules/render/segment.repository.js';
import { errorText } from '#modules/shared/error.text.js';
import { drawOf, rotationOf } from '#modules/shared/rotation.js';
import {
    callerCount,
    callerMember,
    coHostMember,
    guestMember,
    hostMember,
    type CastMember,
    type ProductionCast,
    type ShowRecord,
} from './production.cast.js';
import { BANTER_KIND, dialogueKinds, VISIT_KIND } from './production.settings.js';
import type { Production } from './production.js';

/**
 * How many of the show's records a call is handed.
 *
 * A handful rather than the evening, on `write.break.job.ts`'s `PLAYED_WINDOW` argument: handed
 * twelve titles a model reads them out, and every turn of a call carries the list, so it is paid
 * for fifteen times over.
 */
export const CALL_RECORDS = 4;

/**
 * What the station knows about each of them. Two apiece, spread across the recording, its record
 * and its artist, so a call has something about each rather than four things about the first.
 */
const CALL_FACTS: FactBudget = { limit: 2, spread: true };

/**
 * The share of banters that are about what the show has just played, rather than about the host's
 * preoccupation.
 *
 * Half, because both halves are the show: the presenters riffing on the record that just finished is
 * what a co-hosted show sounds like, and the characters' own business (the guitar in the shop window,
 * the car that will not start) is what stops it sounding like a review. Every banter was about a
 * preoccupation until 2026-12-01, and on Wayne's World that meant the same handful of subjects came
 * round several times a show, one of them twice in forty minutes.
 */
export const BANTER_RECORDS_SHARE = 0.5;

/**
 * Whether this banter is one of the share about the records.
 *
 * `drawOf` rather than `rotationOf`, and salted, so the draw is independent of the preoccupation,
 * which `rotationOf` spreads over the same production id: two draws over one linear hash move in step,
 * and the records would always land on the same preoccupations. Deterministic, so a banter re-cast
 * after a lost pass is about what it was about the first time.
 */
export const banterIsAboutTheRecords = (productionId: string): boolean => drawOf(`${productionId}:records`) < BANTER_RECORDS_SHARE;

/**
 * Who is on this programme.
 *
 * ## Casting is the station's, and it happens once
 *
 * The first pass that runs asks for a cast and stores it on the row. Not at commission, because the
 * format clock reads three hours ahead and the roster can change in between; not per beat, because a
 * production whose caller changed identity half way through is not a programme.
 *
 * ## Who rings in is a ROTATION, not a choice
 *
 * Least recently heard first, which is the same shape `chooseFacts` and the notebook already use and
 * for the same reason: a station with five callers that always picks the first one has one caller.
 * Recency comes from `deadair.segments` — the beats a character has actually spoken — rather than
 * from a column of its own, because that row already exists and a second record of the same fact is
 * a second thing that can be wrong.
 *
 * ## Over the callers who ring THIS host
 *
 * A caller an operator tied to hosts (`deadair.caller_hosts`) rings in only to a programme one of them
 * presents, and an untied caller rings anybody's. The tie is matched against the host this cast
 * RESOLVES — the programme's own, or the station's behind it — because that is who the listener hears
 * take the call. It narrows who may ring and changes nothing about the rotation among them, so a
 * host's regular is not put ahead of anybody; a station presenting as nobody casts only the untied.
 *
 * ## A host whose show is the records brings them to the call
 *
 * A presenter at `trivia: 'keen'` is one whose job is the story behind the record, so a caller on
 * their show rings about what the show has just played. The records, with what the station knows
 * about each, go on the host's cast member here, once; see {@link ProductionCaster.records}. Every
 * other host's callers ring about the host's preoccupation and are handed no records at all, since
 * a list of titles in a prompt is a call about the titles, which is what the conspiracy show's
 * calls were before anybody meant them to be.
 *
 * A banter is the presenters on their own show, so the records are theirs to talk about whoever is
 * presenting: half of them are handed the records ({@link BANTER_RECORDS_SHARE}), and a keen host's
 * every one. The rest are about the host's preoccupation, as every banter was before.
 *
 * ## A station with no callers is an ordinary state
 *
 * It casts the host alone, the planner uses the monologue band, and what comes out is exactly the
 * production the station made before any of this existed. Nothing here can fail a production: a
 * caller nobody could look up is a programme with one voice, which is worse than it might have been
 * and better than nothing going out.
 */
@Injectable()
export class ProductionCaster {
    constructor(
        private readonly personas: PersonaRepository,
        private readonly segments: SegmentRepository,
        // For a banter's co-hosts, which the running order holds for the broadcast that is on.
        private readonly lineups: StationLineupRepository,
        private readonly plays: PlayHistoryRepository,
        private readonly enrichment: EnrichmentReadService,
        private readonly config: AppConfig,
        private readonly logger: Logger,
    ) {}

    /**
     * The cast for this production: the presenter, then whoever is phoning in.
     *
     * `turns` is how many the plan would have if this were a monologue, which is only used to decide
     * HOW MANY callers are worth casting — the real turn count is computed afterwards, from the band
     * the cast turns out to call for. That order is deliberate: the alternative is a plan that has to
     * be thrown away and recomputed once the cast is known.
     */
    async cast(production: Production, turns: number): Promise<ProductionCast> {
        // Who is presenting, resolved the one way everything resolves it, and called what the breaks
        // around this programme call them.
        const presenting = await this.personas.presenting(production.personaId);
        const host = hostMember(presenting, production.id, this.config.get(TEMPLATE_KEYS.djName, ''));
        if (!this.wantsCallers(production.kind)) return [host];
        if (production.kind.trim().toLowerCase() === VISIT_KIND) return [host, await this.guest(presenting?.id, production)];
        if (production.kind.trim().toLowerCase() === BANTER_KIND) {
            const coHosts = await this.coHosts(presenting?.id, production);
            const aboutTheRecords = triviaOf(presenting) === 'keen' || banterIsAboutTheRecords(production.id);
            return [await this.withRecords(host, production, aboutTheRecords), ...coHosts];
        }

        try {
            // Whoever may ring THIS host: the ones tied to them, and everybody tied to nobody.
            const roster = await this.personas.castable(presenting?.id, 'caller', await this.onTheShow(production));
            const wanted = callerCount(turns, roster.length);
            if (wanted === 0) return [host];

            const chosen = (await this.leastRecent(roster.map(persona => persona.id))).slice(0, wanted);
            const callers = chosen.flatMap(id => {
                const persona = roster.find(candidate => candidate.id === id);
                return persona === undefined ? [] : [callerMember(persona, production.id)];
            });

            if (callers.length === 0) return [host];

            this.logger.info('productions: cast somebody to ring in', {
                production: production.id,
                host: host.personaKey ?? '',
                callers: callers.map(caller => caller.personaKey ?? '').join(', '),
            });
            return [await this.withRecords(host, production, triviaOf(presenting) === 'keen'), ...callers];
        } catch (error) {
            // A production with one voice, which is what every one of them was until recently. The
            // alternative is failing a programme over who was going to be on it.
            this.logger.warn(`productions: nobody could be cast to ring in, so this one is the presenter alone (${errorText(error)})`, {
                production: production.id,
            });
            return [host];
        }
    }

    /**
     * Everybody presenting the broadcast this production airs in besides its host: tonight's
     * co-hosts, and the regular host while a guest host sits in for them. Read off the running order
     * for {@link coHosts}' reason, and empty for a production commissioned for another broadcast,
     * whose cast is nobody's business but its own.
     *
     * What it is for: a character may present AND ring in or drop by, and nobody is cast onto a show
     * they are already on.
     */
    private async onTheShow(production: Production): Promise<string[]> {
        const lineup = await this.lineups.load();
        if (lineup === undefined || lineup.broadcastId !== production.broadcastId) return [];

        return [...lineup.coHostPersonaIds, ...(lineup.regularPersonaId === undefined ? [] : [lineup.regularPersonaId])];
    }

    /**
     * The one guest who drops by for a visit: tied to this host or to nobody, least recently heard.
     *
     * One, because a visit is somebody in the studio for a chat and two would be a panel. And it
     * THROWS where a phone-in falls back to the presenter alone: a phone-in with nobody on the line
     * is a monologue that still sounds like the station, but a visit with no guest would be the host
     * talking for minutes under a guest's billing. The job records the throw as the production's
     * failure, which is where an operator who scheduled a visit finds out the station has no guests.
     */
    private async guest(hostId: string | undefined, production: Production): Promise<CastMember> {
        const roster = await this.personas.castable(hostId, 'guest', await this.onTheShow(production));
        const id = (await this.leastRecent(roster.map(persona => persona.id)))[0];
        const persona = roster.find(candidate => candidate.id === id);
        if (persona === undefined) throw new Error('nobody on the station is a guest who could drop by, so there is nobody to visit');

        this.logger.info('productions: cast a guest to drop by', { production: production.id, guest: persona.key });
        return guestMember(persona, production.id);
    }

    /**
     * The co-hosts on a banter: whoever presents beside the host on the broadcast it airs in, read off
     * that broadcast's running order, in its order.
     *
     * Off the ORDER rather than the slot, because the order is what says who is on tonight: a visiting
     * co-host is on one night in twenty-five, and the schedule's answer for tonight was stamped there
     * at the changeover. A banter commissioned for another broadcast, or one with nobody beside the
     * host, THROWS for a visit's reason: two presenters trading lines with only one of them there is
     * a monologue under a banter's billing.
     */
    private async coHosts(hostId: string | undefined, production: Production): Promise<CastMember[]> {
        const lineup = await this.lineups.load();
        const ids = lineup !== undefined && lineup.broadcastId === production.broadcastId ? lineup.coHostPersonaIds : [];

        const found = await Promise.all(ids.filter(id => id !== hostId).map(id => this.personas.find(id)));
        const coHosts = found.flatMap(persona => (persona !== undefined && hasKind(persona, 'host') ? [coHostMember(persona, production.id)] : []));
        if (coHosts.length === 0) throw new Error('nobody presents beside the host on this show tonight, so there is nobody to banter with');

        this.logger.info('productions: cast the co-hosts for a banter', {
            production: production.id,
            coHosts: coHosts.map(member => member.personaKey ?? '').join(', '),
        });
        return coHosts;
    }

    /** The host, carrying what their show has just played when this programme is about the records. */
    private async withRecords(host: CastMember, production: Production, wanted: boolean): Promise<CastMember> {
        if (!wanted || production.broadcastId === undefined) return host;

        const records = await this.records(production.broadcastId, production.id);
        return records.length === 0 ? host : { ...host, records };
    }

    /**
     * What this broadcast has just played, newest first, and what the station knows about each.
     *
     * The broadcast the production was COMMISSIONED in, which is the show it airs inside. Best-effort
     * on the break writer's terms: the records make a call better and never make it possible, so a
     * read that fails costs the records, and the call is about the host's preoccupation instead.
     *
     * The facts are rotated over the production id, as a break's are over its segment id, so the
     * next call about the same record is handed different ones.
     */
    private async records(broadcastId: string, productionId: string): Promise<ShowRecord[]> {
        try {
            const played = await this.plays.recordsDuringBroadcast(broadcastId, CALL_RECORDS);
            const ids = played.flatMap(record => (record.trackId === undefined ? [] : [record.trackId]));
            const facts =
                ids.length === 0
                    ? new Map<string, string[]>()
                    : await this.enrichment.factsForTracks(ids, rotationOf(productionId), { budget: CALL_FACTS });

            return played.map(({ trackId, title, artist }) => {
                const known = trackId === undefined ? undefined : facts.get(trackId);
                return { title, artist, ...(known === undefined || known.length === 0 ? {} : { facts: known }) };
            });
        } catch (error) {
            this.logger.warn(
                `productions: could not read what this show has played, so the programme is about the host instead (${errorText(error)})`,
                {
                    production: productionId,
                },
            );
            return [];
        }
    }

    /** Whether a production of this kind has anybody phone in. */
    private wantsCallers(kind: string): boolean {
        return dialogueKinds(this.config).has(kind.trim().toLowerCase());
    }

    /**
     * The roster, least recently heard first.
     *
     * Ids rather than personas, because what this actually asks is a question about segments. A
     * character who has never spoken sorts to the front, which is what makes a newly written caller
     * the next one cast rather than the last.
     */
    private async leastRecent(ids: readonly string[]): Promise<string[]> {
        const heard = await this.segments.lastSpokenBy(ids);

        return [...ids].sort((left, right) => (heard.get(left) ?? 0) - (heard.get(right) ?? 0));
    }
}
