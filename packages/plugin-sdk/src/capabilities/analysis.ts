/**
 * The `analysis` capability. An analysis plugin takes one track's audio and
 * answers with measurements of it: where the record actually starts, where it is
 * underway, where the ending begins, where it stops.
 *
 * ## Why this is not enrichment
 *
 * Enrichment asks an upstream what it KNOWS about a recording, fans the question
 * out to everything that answers, and merges the results in priority order.
 * Nothing here works that way. There is no upstream that knows where a record's
 * outro begins — it is computed from the samples — so there is exactly one
 * answer, one source, and nothing to merge. `TrackRef` also carries no way to
 * reach the audio, deliberately, because no enrichment source wants it.
 *
 * ## The plugin is an adapter, not an analyzer
 *
 * Measuring any of this needs decoded PCM, and decoding is the one thing this
 * tree does not do in Node. So the expected implementation is a thin adapter over
 * a separate program: take {@link AnalysisRef.audioUrl}, hand it to whatever
 * actually decodes, return what comes back. That is the same relationship the
 * bundled speech plugin has with its engine.
 *
 * The reason is decoding and only decoding. An earlier version of this note also claimed the
 * boundary bought a licence position, which `analysis/README.md` § "The rule, stated once" retired:
 * nothing copyleft or non-commercial enters the analysis path in the first place, so there is no
 * position for the boundary to buy.
 *
 * Nothing here requires that shape. A plugin that can measure audio some other
 * way is a valid implementation; this note exists so the first one is not
 * mistaken for the contract.
 *
 * ## Why joining audio is not here
 *
 * It was, for one commit, as an optional `joinAudio`. The argument was the
 * paragraph above read backwards — joining needs decoded PCM too, so it wants the
 * same adapter over the same program, and the bundled plugin does serve both off
 * one sidecar with one address. That much is still true and is why there is still
 * one plugin.
 *
 * What it got wrong is that a capability is the unit of SELECTION, not of
 * implementation: the host picks one plugin per capability, so a joiner carried
 * here is whichever plugin the operator chose to MEASURE with. `capabilities/mixer.ts`
 * has the rest of it.
 *
 * ## What the host guarantees, and what it cannot
 *
 * The host resolves {@link AnalysisRef.audioUrl} because a plugin cannot: the
 * copy that can actually be served is a binding the catalog owns, and asking one
 * plugin to go through another is not a thing the host permits. In exchange the
 * host cannot see the bytes, so it cannot tell a complete download from a
 * truncated one — which is why {@link TrackAnalysis.complete} is reported rather
 * than inferred. See the note on that field: it is the difference between a cache
 * that can be trusted and one that cannot.
 *
 * Every shape here is JSON-safe. Offsets are integer milliseconds.
 */

import type { PluginLifecycle } from '../plugin.lifecycle.js';

/**
 * The current shape of {@link TrackAnalysis.data}, and the version every stored row is
 * measured against.
 *
 * Bumped for one of two reasons, and only these. **A detector's output changes shape**,
 * which is what lets a stored row be recognised as STALE rather than read as missing
 * or, worse, as current. Or **the library is to be measured again** for fields older
 * rows lack, because nothing else re-measures a row that works. Either way reanalysis
 * falls out of an ordinary "needs work" query instead of needing a migration, and
 * whether a READER still trusts an older row is {@link ANALYSIS_READABLE_SINCE_VERSION}'s
 * question, not this one's.
 *
 * **An OPTIONAL field being added does not, on its own, bump this.** Every
 * consumer of `data` already has a defined answer for a field that is absent —
 * it has to, since an analyzer may not compute one — so a row written before the
 * field existed is still a correct row of this version rather than a stale one.
 * Bumping marks the whole catalog for re-measurement, so it is worth doing only
 * when a field is wanted on every record rather than on new ones, which is the
 * second reason above. `tagGainDb` and friends arrived without one.
 *
 * **Version 2 is the second reason, a re-measure rather than a change of
 * shape.** The beat fields and `brightnessHz` arrived as
 * optional fields on version 1, so new records got them and the library's
 * existing rows never would: nothing else re-measures a row that works. Raising
 * this to 2 is how the whole library is measured once more, last and behind
 * every new record, for both at once. No field changed meaning, which is why
 * {@link ANALYSIS_READABLE_SINCE_VERSION} stays at 1 and nothing a version-1 row
 * carries stops being read. A version 2 row is one measured by an analyzer that
 * reports the tempo and the brightness when it can.
 *
 * The host compares this against what it stored, so a plugin must report the
 * version it actually produced rather than this constant, in case the two have
 * drifted apart across an upgrade.
 */
export const ANALYSIS_SCHEMA_VERSION = 2;

/**
 * The oldest {@link ANALYSIS_SCHEMA_VERSION} whose measurements a READER still uses.
 *
 * Stale and untrusted are two questions. A row below the current version is due a re-measure, which
 * only the walk asks. Whether its cue points and loudness are still right is what this answers, and a
 * version that only adds fields leaves them right. With one constant answering both, a bump would
 * take every record's cue points and levelling away at once, and report the whole library unmeasured
 * while the walk spent days bringing them back.
 *
 * Raise this only when a version changes what an EXISTING field means. A reader of a field a later
 * version added checks for the field, since absent is already an answer it has to have.
 */
export const ANALYSIS_READABLE_SINCE_VERSION = 1;

/**
 * Why a measurement failed, finer than the `upstream` code all three share, carried as a
 * `PluginError`'s `upstreamCode`.
 *
 * The host retries them on different clocks, because they are facts about different things.
 * `undecodable` is a property of the FILE, so retrying it soon is a full download and decode of the
 * same bytes. `unfetchable` is a property of the binding or the moment (a provider was down, a signed
 * url expired), and `truncated` is a fetch that happened to deliver some bytes. A failure without one
 * of these is treated as `undecodable`.
 */
export const ANALYSIS_FAILURE_CODES = ['unfetchable', 'undecodable', 'truncated'] as const;

/** One of {@link ANALYSIS_FAILURE_CODES}. */
export type AnalysisFailureCode = (typeof ANALYSIS_FAILURE_CODES)[number];

/**
 * How the host asks about one track.
 *
 * Deliberately not a {@link TrackRef}: nothing here is matched by name, so
 * artist and title would be decoration. What a measurement needs is bytes and a
 * way to tell a truncation from a short record.
 */
export interface AnalysisRef {
    /**
     * The canonical catalog id for this track.
     *
     * Passed for the plugin's own logging and for its own caching, if it keeps
     * any. It is not a key into anything the plugin can read, and the host does
     * not expect it back.
     */
    trackId: string;

    /**
     * A complete, fetchable URL for the audio, resolved by the host.
     *
     * Carries its own authentication, exactly as the playout URLs do: whatever
     * fetches this sends no headers on the host's behalf. It may be short-lived,
     * so fetch it during the call rather than storing it.
     *
     * **It has to be reachable from wherever the decoding happens**, which is not
     * necessarily where this plugin runs. An address that resolves inside the
     * API process and not inside a sidecar container is the first thing to check
     * when every analysis fails at once.
     */
    audioUrl: string;

    /**
     * How long the catalog believes the track is.
     *
     * A cross-check rather than an input to any measurement: audio that decodes
     * to appreciably less than this was truncated, and measuring it would report
     * a confident cold ending for a record that fades. Absent when the catalog
     * never learned a duration, which is ordinary and is not a reason to refuse.
     */
    durationMs?: number;
}

/**
 * The four points, all absolute offsets into the file.
 *
 * Including `cueOut`. Storing it relative to `cueIn` is the obvious-looking
 * choice and it is wrong: everything downstream seeks in file time, so a relative
 * figure has to be re-based at every read, and eventually one read does not.
 *
 * Two lengths fall out — `intro = introEnd - cueIn` and
 * `outro = cueOut - outroStart` — and they are what a transition is actually
 * sized from. Neither is stored, because a stored derivation is a second thing
 * that can disagree with the first.
 */
export interface TrackCuePoints {
    /** Where audio actually starts, past the leading silence. */
    cueIn: number;

    /**
     * Where the record is fully underway: the beat established, or the vocal in.
     *
     * The talk-up limit, and one of the two points that is real work. A detector
     * weighted to low frequencies places this early on a record that opens with
     * a pad, which reads as "the intro is over" while it plainly is not.
     */
    introEnd: number;

    /**
     * Where the ending begins, so the earliest a blend may start.
     *
     * The other real one, and the one with a specific failure to design against:
     * a low-frequency-weighted detector places it too early on a quiet ending,
     * which is exactly the case an ending-aware transition exists to serve.
     */
    outroStart: number;

    /** Where audio actually stops, before the trailing silence. */
    cueOut: number;
}

/**
 * How loud the record is, and how close it already runs to its ceiling.
 *
 * Every field is OPTIONAL, and absent is a real answer rather than a gap: a
 * silent or near-silent track has no loudness, and the alternative to omitting
 * it is a floor value like -80 that a caller would then "correct" by fifty
 * decibels. Absent means no opinion, which is what every consumer of these
 * measurements already has to handle.
 *
 * They are also optional in the weaker sense that an analyzer may not compute
 * them at all. A plugin that only finds cue points is a valid analyzer; a
 * station reading these has to degrade to its live normalizer, which is what it
 * does today anyway.
 */
export interface TrackLoudness {
    /**
     * Gated programme loudness in LUFS, to ITU-R BS.1770.
     *
     * Gated, which is the whole difference between this and an average level: a
     * record with a long quiet outro is as loud as its body, not as loud as its
     * mean. The station's per-track gain is the distance from this to whatever
     * target it holds.
     */
    integratedLufs?: number;

    /**
     * The highest inter-sample peak in dBTP, which is what caps a boost.
     *
     * Distinct from {@link samplePeakDb} and the distinction is the point: the
     * reconstructed waveform between two samples can exceed both of them,
     * routinely by around a decibel. A gain computed against sample peak alone
     * is how a quiet master gets lifted into clipping, so this is the number a
     * boost has to respect.
     *
     * Legitimately positive. A value above 0 dBTP means the master already
     * overshoots on playback, which is worth knowing before adding anything.
     */
    truePeakDb?: number;

    /**
     * The highest actual sample, in dBFS.
     *
     * Carried alongside the true peak rather than instead of it, because the gap
     * between them is diagnostic: a wide one means the master is already fighting
     * its own ceiling.
     */
    samplePeakDb?: number;
}

/**
 * What the FILE says about its own loudness, as opposed to what was measured.
 *
 * A different kind of claim from {@link TrackLoudness}, which is why it is a
 * different interface: those fields are this analyzer's opinion, and these are
 * whoever mastered or scanned the record telling the station what they decided.
 * A consumer that prefers one over the other has to be able to tell them apart,
 * which it cannot do if they arrive in the same field.
 *
 * All optional, and most files carry none of them.
 */
export interface TrackTaggedLoudness {
    /**
     * The gain the file's own tags ask for, in dB.
     *
     * **Meaningless without {@link tagReferenceLufs}**, and that is the whole
     * reason both are reported. A gain is a correction relative to some level,
     * and the two conventions in the wild are five decibels apart, so a station
     * that stored only this would be storing the answer to a question it can no
     * longer ask.
     */
    tagGainDb?: number;

    /**
     * The loudness {@link tagGainDb} is relative to, in LUFS.
     *
     * -23 for an R128 tag, where the specification fixes it. -18 for a
     * ReplayGain tag, where it is an ASSUMPTION: ReplayGain 2.0 targets -18 and
     * every current scanner writes it, but the older convention used the same
     * tag names with no version field, so a file carrying it is
     * indistinguishable from the outside.
     *
     * Subtracting this pair gives the loudness the tagger believed the record
     * has, which is the figure a station's own target applies to.
     */
    tagReferenceLufs?: number;

    /**
     * The peak the file's tags declare, in dBFS.
     *
     * A SAMPLE peak, always, because that is what ReplayGain defines. It is not
     * a substitute for {@link TrackLoudness.truePeakDb} and nothing should cap a
     * boost with it; it is stored because the gap between the two says how hard
     * the master is already running.
     */
    tagPeakDb?: number;
}

/**
 * A record's pulse, as measured from its audio.
 *
 * All absent together where a record has no pulse to report or the tracker failed, and absent is an
 * answer: a blend degrades to its plain fade. Never filled from a provider's or a tag's tempo, which is
 * a different claim, and the rule that metadata alone cannot authorise a beat match is only statable
 * if a measured tempo stays a measured one.
 */
export interface TrackBeats {
    /** Beats a minute, as measured. Octave-ambiguous: a 63 and a 126 can be the same pulse. */
    bpm?: number;

    /**
     * How far to trust {@link bpm}, from 0 to 1. Low on a record that changes tempo or feel, or whose
     * pulse comes and goes. A consumer that would act on the tempo reads this first.
     */
    beatConfidence?: number;

    /** Where each bar starts, in integer milliseconds, absolute into the file as the cue points are. */
    downbeats?: number[];
}

/**
 * How a record sounds, as one absolute figure measured from its audio.
 *
 * Half of a record's ENERGY: the station ranks this and {@link TrackLoudness.integratedLufs} each
 * against its own library and averages the two ranks. The analyzer answers only the absolute figure,
 * because it cannot know the library; "bright compared to what" is the station's question.
 *
 * Absent for a record with too little sounding to judge, for a row measured before an analyzer
 * reported it, and whenever its pass failed. Absent is an answer: that record's energy rests on its
 * loudness alone.
 */
export interface TrackTimbre {
    /**
     * Where the weight of the record's spectrum sits, in hertz: the median spectral centroid of its
     * sounding frames, read off the channels averaged. Invariant to gain, so turning a record up moves
     * its loudness and not this. Real records run from about 130 (dark, bass-led) to 1,500 (bright,
     * cymbal-heavy).
     */
    brightnessHz?: number;
}

/**
 * A record's level over time, for a console to draw with the cue points on top of it.
 *
 * Absent for a row measured before an analyzer reported it, and from an analyzer that does not. Absent
 * is an answer: the console draws no curve. Nothing on air reads it, which is why the host stores it
 * apart from the rest of {@link TrackAnalysis.data}.
 */
export interface TrackLoudnessCurve {
    /**
     * The RMS of each of a fixed number of equal slices of the whole file, in whole dBFS from -60 to 0.
     * Slice `i` starts at `i * durationMs / loudnessCurve.length`, where `durationMs` is
     * {@link TrackAnalysis.durationMs}, so a curve is kept only with that duration beside it. A few
     * hundred slices whatever the record's length.
     */
    loudnessCurve?: number[];
}

/**
 * What one analysis produced.
 *
 * `data` is deliberately the only place measurements live, and the host stores
 * it whole without reading the individual fields. That is what lets a later
 * schema version add a beat grid or a vocal curve without touching the plugin
 * contract, the host, or the database. The one exception is
 * {@link TrackLoudnessCurve.loudnessCurve}, which the host moves into columns of
 * its own beside {@link durationMs}, so the readers of `data` never carry it.
 */
export interface TrackAnalysis {
    /**
     * The shape of {@link data}, as this plugin actually produced it.
     *
     * Report what was measured rather than {@link ANALYSIS_SCHEMA_VERSION}: an
     * adapter over a separate analyzer is reporting that analyzer's version, and
     * the two drift the moment one of them is upgraded and the other is not. A
     * version the host does not know is a configuration problem it can name,
     * where a wrong one is a row nothing can read and nothing can explain.
     */
    schemaVersion: number;

    /**
     * Whether the whole file was measured.
     *
     * **Load-bearing, and the host cannot check it.** A byte-capped, idle-timed
     * out or otherwise truncated download produces perfectly confident
     * measurements of a file that was never the track, and the specific lie it
     * tells is that a record which fades ended cold. Since the host never sees
     * the bytes, this is the only signal that separates a measurement worth
     * keeping from one worth discarding, and a plugin that always answers `true`
     * has quietly disabled the check.
     *
     * A genuinely short track is `true`. A download that stopped early is
     * `false`, and the two are told apart with {@link AnalysisRef.durationMs}
     * where there is one.
     */
    complete: boolean;

    /**
     * The measurements, in the shape {@link schemaVersion} names.
     *
     * Typed as the v1 fields plus room to grow rather than as a closed
     * interface, because the host passes it through unread. A v2 payload with a
     * tempo and a downbeat grid is the same call, the same plugin method, and a
     * different number above.
     *
     * The cue points are required and the loudness is not, which reflects what
     * each costs to produce: the points come from the decode that has already
     * happened, where loudness needs a filter chain an analyzer may reasonably
     * not implement.
     */
    data: TrackCuePoints & TrackLoudness & TrackTaggedLoudness & TrackBeats & TrackTimbre & TrackLoudnessCurve & Record<string, unknown>;

    /**
     * How long the audio turned out to be once decoded.
     *
     * The honest figure, as opposed to the catalog's claim in
     * {@link AnalysisRef.durationMs}. Worth reporting even when the two agree:
     * where they do not, this is the one that the offsets above are on the same
     * timeline as.
     */
    durationMs?: number;

    /**
     * What did the measuring, as a name and version.
     *
     * Stored as provenance, so a row can be attributed after the fact when a
     * detector turns out to have been wrong about a class of records. Free-text
     * and never parsed.
     */
    analyzer?: string;
}

/** A plugin that can measure a track's audio. */
export interface AnalysisProvider extends PluginLifecycle {
    /**
     * Measure one track.
     *
     * One track per call, with no batch sibling: the unit of work is one file's
     * bytes, and there is no upstream round trip to amortise across several. How
     * many run at once is the host's decision, taken against hardware it can see
     * and this plugin cannot.
     *
     * Expect to be given minutes rather than seconds — decoding a full record is
     * not a request, it is a job — but honour `host.signal` all the same, because
     * a station shutting down should not wait on a measurement nobody will read.
     *
     * @throws {PluginError} `config` when the plugin is not set up enough to try
     *   (no analyzer address), `upstream` when the audio could not be fetched or
     *   could not be decoded, `timeout` when the analyzer did not answer. An `upstream`
     *   failure should carry which of {@link ANALYSIS_FAILURE_CODES} it was as its
     *   `upstreamCode`, so the host can retry it on the right clock.
     */
    analyzeTrack(ref: AnalysisRef): Promise<TrackAnalysis>;
}
