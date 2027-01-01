import type { MixInForce } from './mix.flow.js';
import type { LyricMood } from '#modules/lyrics/lyric.moods.js';
import type { EnergyThird } from '#modules/analysis/energy.rank.js';
import type { ResolvedRules } from './rotation.rules.js';
import type { PickBroadcast } from './never.play.js';
import type { ChartPlacing } from '#modules/playout/rundown.js';

/**
 * Choosing what the station should play next, as one DI seam.
 *
 * A pick is a **named** track — a title and an artist as strings — and not an
 * id, which is the whole point of the shape. That is what a language model can
 * return, so an LLM DJ later is a second binding of this token rather than a
 * reshape of everything downstream of it. The deterministic generator here
 * happens to know the catalog id as well and passes it along, which makes
 * resolution exact for it and best-effort for anything else.
 *
 * Declared as an abstract class so injectkit can use it as a token, and kept
 * free of any implementation's imports, exactly like `TrackResolver` in the
 * playout module.
 */

/** One track a generator has chosen. */
export interface TrackPick {
    title: string;
    /** The lead artist, as a name. Not a credit line: this is what identity is taken from. */
    artist: string;
    /**
     * The canonical `deadair.tracks` id, when the generator already knows it.
     * Absent from anything that chose by name, which resolves by matching.
     */
    trackId?: string;
    /**
     * Where a published chart placed this record, when a chart named it.
     *
     * Carried through `PickResolver` onto the record it resolves to, so a break can say where the
     * record stands. Absent from every pick a chart did not make.
     */
    chart?: ChartPlacing;
    /**
     * An album track the station has not aired in its whole history, off an album the operator likes.
     * Set by `CatalogSetGenerator` from the deep-cut lean (`rediscover.ts`) and carried onto the record
     * on {@link chart}'s terms, so a break can say so. Only ever `true` or absent.
     */
    deepCut?: true;
    /**
     * Why the model picked it, in its own words, when the operator asked it to say
     * (`llm.setReasons`). Set by `ModelSetGenerator` alone, carried onto the record on
     * {@link chart}'s terms and kept in the as-run log. Shown, and never read to decide anything:
     * not by the resolver, the rotation rules or the repeat window. See `pick.reason.ts`.
     */
    pickedBecause?: string;
    /**
     * The `require` node of the show's mix flow that asked for this record, set by
     * `MixRequireSetGenerator` alone. The resolver walks it from that node rather than from Picks, so
     * wiring decides what judges a required record. Never carried onto the record that airs.
     */
    mixEntry?: string;
}

/**
 * What a generator is told before it chooses.
 *
 * **It is not told who is presenting**, and that is deliberate rather than an omission. A `persona`
 * was here, carried whole so that `ModelSetGenerator` could read its `music` line, and the field it
 * existed for is gone: a persona is who the station IS when it opens its mouth, and what the station
 * PLAYS is the brief's job. Nothing about a character's diction ever belonged in front of a record
 * chooser, and once the one line that did was removed there was nothing left to hand over.
 */
export interface SetInputs {
    /** How many tracks to name. A generator may return fewer; it must not return more. */
    count: number;
    /** The rules in force for the lineup being extended, already resolved from its mode. */
    rules: ResolvedRules;
    /**
     * What the operator asked this broadcast to play, in their own words.
     *
     * Free text and never parsed here: a generator that can read an instruction acts on it, and
     * one that cannot ignores it. The deterministic floor is the second kind on purpose — a brief
     * it could not honour must not change what it draws — so a station whose brief nothing can
     * satisfy gets an ordinary hour rather than a short one.
     */
    brief?: string;
    /**
     * The PERIOD this broadcast plays, inclusive, as four-digit years.
     *
     * The brief's exact half, and the one part of an instruction that is not free text — which is
     * exactly why the deterministic floor reads this where it ignores {@link brief}. That rule is
     * about approximation: reading words takes something that can read, and a guess would make the
     * thing that cannot fail depend on how well the guess landed. **A year range is not a guess.**
     * So `CatalogSetGenerator` narrows its draw on this and stays deaf to the brief, and a station
     * asked for a decade keeps playing one when no model is configured at all.
     *
     * Either end may stand alone. A record whose year the catalog does not know is ELIGIBLE for any
     * period; see `0007_director.sql` for why that is the opposite call to `clean-only`.
     */
    era?: { from?: number; to?: number };
    /**
     * The mood this broadcast leans into, when it names one.
     *
     * The period's sibling and the second structured exception to "a brief is prose": a mood the
     * model has already judged every record by is a number the floor can multiply a draw by without
     * reading anything, so `CatalogSetGenerator` leans on it where it stays deaf to the brief. A lean
     * and never a filter. See `director/mood.lean.ts`.
     */
    mood?: LyricMood;
    /**
     * The moods this broadcast steers away from, when it names any: a record judged to be in one is
     * drawn half as often and never refused. The other half of {@link mood}, read by the same
     * generator for the same reason. See `director/mood.lean.ts`.
     */
    avoidMoods?: readonly LyricMood[];
    /**
     * The energy stage this batch airs in, when the broadcast names energy stages: the third of the
     * records being chosen between that the draw leans toward. A lean and never a filter, read by
     * `CatalogSetGenerator`. See `director/energy.lean.ts`.
     */
    energy?: EnergyThird;
    /**
     * The festival this broadcast is built around, by its id, from the order's rules or the slot. Read
     * through `FestivalBill`, once per refill, by `FestivalSetGenerator` and the model. Absent is no
     * festival, and a festival removed since reads as none.
     */
    festivalId?: string;
    /**
     * The artist lists this broadcast plays from, by id, from the order's rules or the slot. Read through
     * `ShowActs`, which makes one pool of them and the acts the brief names. Absent or empty is none, and
     * a list removed since is left out.
     */
    artistListIds?: readonly string[];
    /**
     * The show's mix flow and what it has counted so far. `PickResolver` holds what the flow holds
     * whatever a generator did; a generator that talks to the model tells it the budget, and the
     * shortlist leaves out what would be held, so the model's picks are not spent on dropped records.
     */
    mix?: MixInForce;
    /** Songs not to choose, beyond whatever history says: what the lineup already holds. */
    avoidSongKeys?: ReadonlySet<string>;
    /** Artists not to choose, for the same reason. */
    avoidArtistKeys?: ReadonlySet<string>;
    /**
     * Artists queued inside the cooldown of where this batch begins. A generator that filters early
     * holds them as it holds aired artists, and lets them back in rather than coming back short; see
     * `applyRulesHoldingQueue`. `PickResolver` judges them again whatever a generator did.
     */
    queuedArtistKeys?: ReadonlySet<string>;
    /**
     * The broadcast these records are for, so a generator that filters on never-play rules early
     * judges a mode- or slot-scoped one the same way `PickResolver` will. Absent leaves those rules
     * unjudged, exactly as it does there. See `PickBroadcast`.
     */
    broadcast?: PickBroadcast;
    /**
     * These records open a show that has not started yet (`PrepareSlotJob`), so nothing has aired in
     * it and the broadcast on air, if any, is the one before it. A generator that seeds from what
     * aired must not read that broadcast as this one's. Only ever `true` or absent.
     */
    ahead?: true;
    /**
     * Aborted when the job asking has been stopped: pg-boss reclaiming a run past its time limit, or
     * the runner shutting down. Whatever a generator would name after that is going nowhere, so one
     * that holds something expensive (the model, above all) hands this on and lets go. One that does
     * not may ignore it; the caller checks it again before anything is kept.
     *
     * Not stored or sent anywhere, so the JSON-safe rule does not reach it, any more than it reaches
     * the `Set`s beside it.
     */
    signal?: AbortSignal;
}

export abstract class SetGenerator {
    /**
     * What this binding is called, for the log and for anything that reports which one chose.
     *
     * The sibling of `BreakWriter.name` and there for the same reason: once several bindings can
     * answer, "the station picked these fifteen tracks" is only half a fact. Which one picked them
     * is the other half, and it is the half that says whether a model is actually being used.
     */
    abstract readonly name: string;

    /**
     * Whether this binding is deaf to {@link SetInputs.brief}.
     *
     * Declared rather than inferred, because it is the one property an operator can act on: a
     * station told "flamenco guitar" and handed grunge was served by a generator that could not
     * read the instruction, and `rotation.briefOnly` is the switch that says whether that is
     * acceptable. `SetGeneratorChain` reads this and nothing else does.
     *
     * False by default, so the honest answer is the one a binding has to opt out of. A generator
     * that reads a brief PARTLY — the chart binding uses it to choose between charts and not to
     * filter one — is false here: it acted on the instruction, and how well is a question about
     * that generator rather than about whether it listened.
     */
    readonly ignoresBrief: boolean = false;

    /**
     * Name up to `count` tracks for the station to play.
     *
     * Returning fewer is an ordinary outcome, not a failure: a small library
     * under a wide repeat window genuinely has less to offer, and the caller
     * would rather have four tracks than an exception.
     */
    abstract generate(inputs: SetInputs): Promise<TrackPick[]>;
}
