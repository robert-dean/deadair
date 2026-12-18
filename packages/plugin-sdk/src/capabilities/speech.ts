/**
 * The `speech` capability. A speech plugin takes a line of text and answers
 * with audio: the station saying its own name, reading a back-announce, or
 * delivering a whole talk break.
 *
 * ## The audio comes back as a stream, not as a value
 *
 * {@link SpeechPluginInstance.speak} returns a stream rather than bytes, and
 * the usual implementation is to hand back the `host.fetch` body of the engine
 * call unchanged. So the audio is never held whole anywhere, and a long script
 * costs a chunk of memory rather than a file of it.
 *
 * Cancellation is the host's `cancel()` on that stream, and forwarding a
 * `host.fetch` body propagates it to the socket for you. There is nothing to
 * implement.
 *
 * ## A voice is a name the station chose, not one your engine knows
 *
 * {@link SpeechRequest.voice} is an opaque id from the station's side of the
 * fence — `host`, `newsreader` — and mapping it to whatever your engine actually
 * takes is your job, out of your own config. The host never reads it, never
 * validates it, and never stores anything engine-specific.
 *
 * The indirection is the point, and it was paid for once already: it is what
 * lets the same station voice be a named preset on one engine and a cloned
 * reference clip on another, so changing engine does not rewrite every persona.
 * Keep engine-specific tuning (an expressiveness dial, a similarity weight)
 * inside your own config where it belongs, rather than asking the host to carry
 * knobs only you understand.
 *
 * ## A delivery is a word the station chose, too
 *
 * The one thing about HOW a line is read that the host does carry is
 * {@link SpeechRequest.delivery}: `hushed` or `frantic`, in the station's words
 * and never as a number. That is the same bargain as a voice and a cue. The host
 * says what it wants in a vocabulary every engine can be asked in, and each plugin
 * translates it into whatever its engine has, whether that is an expressiveness
 * dial, a speed, a style preset or nothing at all. The numbers stay in your config.
 *
 * Every shape here is JSON-safe.
 */

import type { PluginLifecycle } from '../plugin.lifecycle.js';

/**
 * The things a presenter DOES that are not words, as the station names them.
 *
 * A cue rides inside {@link SpeechRequest.text} rather than beside it, written
 * `[laugh]`, which is why nothing in this interface carries one. That is not a
 * shortcut: a laugh happens at a place in a sentence, and a field would have to
 * invent a way to say where.
 *
 * The vocabulary is the STATION's and mapping it is yours, exactly as for
 * {@link SpeechVoice}. A laugh is something a presenter does; whether your engine
 * spells it `[laugh]`, `<laugh>` or not at all is engine business, and the host
 * never learns which.
 *
 * ## Eight, and the second four are not for the presenter
 *
 * This was four, and its stated reason for stopping there was that "a cough or a
 * sniff reads as illness rather than as delivery". That is right about somebody
 * being paid to talk and exactly wrong about somebody on the end of a telephone,
 * where the throat-clear IS the realism — so the vocabulary is wider now and WHO
 * may use which is the host's business rather than this list's.
 *
 * The host keeps the first four. A caller in a production may use all eight. Both
 * sets live app-side, because they are permissions rather than capabilities, and
 * a plugin has no way to know which of its speakers is which.
 *
 * **Widening this list without narrowing the offer is how the presenter starts
 * coughing.** Whatever reads a script back has to be told which of these were
 * actually on offer to the person who wrote it, rather than reaching for the whole
 * vocabulary.
 *
 * Still chosen rather than copied from an engine: `shush` is one this list does
 * not take, because shushing is aimed AT somebody in the room. That is a piece of
 * business rather than a way of delivering a line.
 *
 * **Answer {@link SpeechPluginInstance.listCues} honestly and the rest is free.**
 * The host strips every cue you do not claim before it calls {@link
 * SpeechPluginInstance.speak}, so a plugin that implements nothing here never sees
 * one, and the failure where an engine READS the word "laugh" out loud cannot
 * happen. Claiming one you cannot perform is the only way to break that.
 */
export const SPEECH_CUES = ['laugh', 'chuckle', 'sigh', 'gasp', 'cough', 'clear throat', 'sniff', 'groan'] as const;

/** One of {@link SPEECH_CUES}. */
export type SpeechCue = (typeof SPEECH_CUES)[number];

/** Every cue written into a script, in the order they appear, with repeats. */
export function cuesIn(text: string): SpeechCue[] {
    return [...text.matchAll(cuePattern())].map(match => match[1]!.toLowerCase() as SpeechCue);
}

/**
 * The same text with cues removed, or with only some of them kept.
 *
 * `keep` is the set to LEAVE, so the default of none is "take them all out" — the
 * safe direction, and the one an engine that has never heard of a cue wants. A
 * removal closes the space it leaves behind, because `word [laugh] word` would
 * otherwise render with a double space that {@link SPEECH_CUES}' own consumers
 * would have to know to tidy.
 *
 * Only the four are touched. Anything else in brackets is somebody else's problem
 * and stays exactly as it arrived: this is not a bracket stripper.
 */
export function withoutCues(text: string, keep: Iterable<SpeechCue> = []): string {
    const kept = new Set<string>([...keep]);

    return text
        .replace(cuePattern(), (match, cue: string) => (kept.has(cue.toLowerCase()) ? match : ' '))
        .replace(/[^\S\n]{2,}/g, ' ')
        .replace(/[^\S\n]+([.,!?;:])/g, '$1')
        .trim();
}

/**
 * A fresh matcher every call, because a `g` flag carries `lastIndex` between them.
 *
 * **Longest form first**, which is `applyPronunciations`' rule one layer up and became
 * load-bearing the moment `clear throat` joined the list: an alternation takes the
 * earliest branch that matches at a position, so a shorter cue that is a prefix of a
 * longer one would claim it and leave the rest as text an engine reads out.
 */
const cuePattern = (): RegExp => new RegExp(`\\[(${[...SPEECH_CUES].sort((left, right) => right.length - left.length).join('|')})\\]`, 'gi');

/**
 * How a whole line is read, as the station names it.
 *
 * Two, and the middle is deliberately not one of them: a request with no delivery is the voice's own
 * ordinary reading, which is what nearly every line should be. A third word for "ordinary" would be a
 * second way to ask for nothing, and would key a second cached preview of identical audio.
 *
 * The vocabulary is the STATION's and translating it is yours, exactly as for {@link SPEECH_CUES}.
 * `hushed` is quieter, slower, closer to the microphone; `frantic` is urgent, faster, barely holding
 * on. Whether your engine gets there with an expressiveness dial, a speed, a style token or a
 * different reference clip is engine business, and the host never learns which.
 *
 * ## Why a word and not a number
 *
 * A number is a promise about one engine's scale. `exaggeration: 0.9` means something to one family of
 * models and nothing to the next, so a station that asked for it would be tied to the engine it was
 * built against, which is the thing the voice indirection exists to prevent. A word survives a change
 * of engine. The numbers it becomes live in each plugin's own config, beside the voice they tune.
 *
 * ## Claim only what you can perform
 *
 * {@link SpeechPluginInstance.listDeliveries} says which of these your engine can do RIGHT NOW, and the
 * host drops any delivery you did not claim before it calls {@link SpeechPluginInstance.speak}. So a
 * plugin that implements nothing here never sees one, and the writer is never offered a delivery the
 * engine would ignore. Claiming one you cannot perform is the only way to break it.
 */
export const SPEECH_DELIVERIES = ['hushed', 'frantic'] as const;

/** One of {@link SPEECH_DELIVERIES}. */
export type SpeechDelivery = (typeof SPEECH_DELIVERIES)[number];

/** Whether a value is one of {@link SPEECH_DELIVERIES}, exactly as written. */
export function isSpeechDelivery(value: unknown): value is SpeechDelivery {
    return typeof value === 'string' && (SPEECH_DELIVERIES as readonly string[]).includes(value);
}

/** One thing to say. */
export interface SpeechRequest {
    /**
     * The words, already final. Nothing downstream rewrites them, so any
     * pronunciation fixing your engine needs is yours to apply.
     */
    text: string;

    /**
     * Which station voice to use, or absent for this plugin's default.
     *
     * Opaque, and a name the operator chose. An id you have no mapping for
     * should fall back to your default rather than fail: a missing voice is
     * worth a `logger.warn` and a rendered line, not a silent station.
     */
    voice?: string;

    /**
     * The audio format the caller would prefer, as a bare extension (`mp3`).
     *
     * A hint, and the weakest thing in this interface: answer with whatever you
     * actually produced in {@link SpeechHandle.mime} and the host will believe
     * that instead. Ignore it entirely if your engine emits one format.
     */
    format?: string;

    /**
     * How to read the whole line, or absent for the voice's own ordinary reading.
     *
     * Only ever one you claimed through {@link SpeechPluginInstance.listDeliveries}: the host drops the
     * rest before this call. Translate it into your engine's own controls, relative to whatever the
     * voice already sounds like, so a voice that is intense at rest is still more intense than its
     * neighbours when hushed. See {@link SPEECH_DELIVERIES}.
     */
    delivery?: SpeechDelivery;

    /**
     * The language the text is in, as a BCP 47 tag (`de`, `fr-ca`), or absent for English.
     *
     * The station's broadcast language, sent on every line when it is not English. The text has not
     * been rewritten for any particular engine: numbers, times and symbols arrive as digits and
     * symbols, for your engine's own normaliser to read in this language. Pass it to an engine that
     * takes one, and ignore it if yours picks the language from the voice. Unlike a delivery it is
     * sent whether or not you claimed it through {@link SpeechPluginInstance.listLanguages}, because
     * dropping it would not make the text any less German.
     */
    language?: string;

    /**
     * Speak in this engine voice and ignore {@link voice}, or absent for the ordinary mapping.
     *
     * Sent only when an operator is auditioning a voice that no station voice names yet: one they just
     * made, or a blend they are building. Nothing that airs carries it. Read it as the cell of your
     * voices table it would become, with your default speed and dials, and fail as you would for that
     * row rather than falling back: an audition in some other voice answers the wrong question.
     */
    engineVoice?: SpeechEngineVoice;
}

/** The audio for one {@link SpeechPluginInstance.speak}, and what it is. */
export interface SpeechHandle {
    /**
     * What the bytes ARE, as a media type (`audio/mpeg`).
     *
     * Load-bearing rather than decoration: it is what the host stores the audio
     * under and what it later serves, and both consumers of station audio (a
     * browser's `<audio>`, which does not sniff, and the playout engine, which
     * picks its decoder from the content type) go by that header rather than by
     * the bytes. A wav announced as `audio/mpeg` fails as silence rather than
     * as an error anybody sees.
     */
    mime: string;

    /**
     * The audio.
     *
     * The host reads it to the end or cancels it, and either one releases
     * whatever is underneath. Usually a `host.fetch` body forwarded unchanged,
     * which is what makes that true for free.
     */
    audio: ReadableStream<Uint8Array>;
}

/** One voice this plugin can be asked for. */
export interface SpeechVoice {
    /** The id to pass back as {@link SpeechRequest.voice}. */
    id: string;

    /** What the console calls it. */
    label: string;

    /** Anything worth knowing when choosing between them: an accent, a register. */
    description?: string;

    /**
     * An opaque token that changes when what this voice SOUNDS LIKE changes.
     *
     * The host does not interpret it, parse it, store it or show it. It uses it
     * for one thing: keying the cached preview at `GET /voices/{id}/sample`, so
     * that remapping `host` from one engine voice to another — or nudging its
     * speed, or swapping its reference clip — mints a new key and the next
     * preview renders instead of playing the old voice back.
     *
     * That was already the claim `VoiceSampleStore` made in its own doc comment
     * and it was not true: the key held the STATION voice id, which is exactly
     * the part that does not change when an operator edits the mapping under it.
     * The fence is intact because this stays opaque — whatever string identifies
     * a rendering to you is the right value, and `engineVoice@speed` is a fine
     * one.
     *
     * Absent is normal. A plugin that omits it keys previews as it always did,
     * which is correct for one whose voices cannot be reconfigured.
     */
    spec?: string;
}

/**
 * What one `speak` can be given, where the engine has a limit worth declaring.
 *
 * Every field is optional and absent means "no limit this plugin knows of",
 * which is the ordinary answer: most engines take a sentence and most callers
 * send one.
 */
export interface SpeechLimits {
    /**
     * The most characters one {@link SpeechRequest.text} may hold.
     *
     * A ceiling on ONE call rather than a budget for the work: a caller with more
     * text than this splits it and asks several times, which is what the station
     * does when it reads something long out. Answer the engine's own documented
     * limit and nothing tighter. A plugin guessing low costs the station an extra
     * seam in the middle of a sentence, and a seam is audible where a slightly
     * longer call is not.
     */
    maxCharacters?: number;
}

/** A plugin that can speak. */
export interface SpeechPluginInstance extends PluginLifecycle {
    /**
     * Start turning `request.text` into audio.
     *
     * May return before any audio exists, because the handle carries a stream
     * and not the bytes, so a slow engine shows up as a slow first chunk rather
     * than as a slow `speak`.
     *
     * @throws {PluginError} `config` when the plugin is not set up enough to try
     *   (no server address), `upstream` when the engine refused or answered with
     *   something that is not audio, `timeout` when it did not answer at all.
     */
    speak(request: SpeechRequest): Promise<SpeechHandle>;

    /**
     * The voices this plugin can be asked for, for a console that has to draw a
     * list.
     *
     * Optional, because a plugin with exactly one voice is a legitimate thing to
     * be and should not have to describe it. Absent is normal, not broken.
     */
    listVoices?(): Promise<SpeechVoice[]>;

    /**
     * Which of {@link SPEECH_CUES} this plugin can perform RIGHT NOW.
     *
     * Optional, and absent means none: an engine that only reads words is the
     * ordinary case and should not have to say so. That default is what makes this
     * safe to add — the host strips what you do not claim, so silence costs a
     * plugin nothing and risks nothing.
     *
     * **Answer from what the engine currently IS, not from what this plugin was
     * built against.** On the engine this was written for, cues belong to the
     * loaded MODEL rather than to the server, so swapping the model takes them away
     * with no plugin change involved — which is exactly the case a manifest flag
     * would get wrong, and it would get it wrong by having the station perform to
     * an engine that reads the word out.
     *
     * Called on the path that writes a break as well as the one that speaks it, so
     * keep it cheap and answer empty rather than throwing when the engine cannot be
     * reached: a station that cannot ask should write a script with no cues in it,
     * not fail to write one.
     */
    listCues?(): Promise<readonly SpeechCue[]>;

    /**
     * Which of {@link SPEECH_DELIVERIES} this plugin can perform RIGHT NOW.
     *
     * Optional, and absent means none, for the reason {@link listCues} gives: most engines have no
     * such control, and saying nothing costs a plugin nothing because the host drops what you do not
     * claim.
     *
     * The same three rules as for cues, too. Answer from what the engine currently IS, since on some
     * engines the control belongs to the loaded model rather than to the server. Keep it cheap,
     * because it is asked on the path that writes a break. And answer empty rather than throwing when
     * the engine cannot be reached, because a station that cannot ask should write an ordinary
     * reading rather than fail to write one.
     */
    listDeliveries?(): Promise<readonly SpeechDelivery[]>;

    /**
     * The languages this engine can speak RIGHT NOW, as BCP 47 tags.
     *
     * Optional, and absent means the host cannot tell, so it says nothing. Answered, it lets the
     * station warn an operator whose station language is not on the list, once, rather than render a
     * German script in an English voice without a word. A primary tag (`de`) covers every region of
     * it (`de-at`).
     *
     * {@link listCues}' three rules apply: answer from what the engine currently IS, keep it cheap,
     * and answer empty rather than throwing when the engine cannot be reached.
     */
    listLanguages?(): Promise<readonly string[]>;

    /**
     * What one call to this engine can be given. See {@link SpeechLimits}.
     *
     * Optional, and absent means the host uses a conservative default rather than
     * assuming there is no limit. That is the opposite of {@link listCues}'
     * default, and deliberately so, because the two fail in opposite directions. An unclaimed cue
     * is stripped and the break is plainer; an unknown ceiling that turns out to
     * be real is a request the engine REFUSES, which reads as a broken plugin
     * rather than a long one: the error is an upstream failure like any other and
     * three of those in a row quarantine the plugin.
     *
     * So declare one if the engine documents one. It is worth the method for the
     * case the station cannot otherwise get right: reading something long out
     * loud, where the text is somebody else's and its length is not the station's
     * to choose.
     *
     * {@link listCues}' three rules apply: answer from what the engine currently
     * IS, keep it cheap, and answer empty rather than throwing when the engine
     * cannot be reached.
     */
    listLimits?(): Promise<SpeechLimits>;

    /**
     * What a new voice can be made from on your server RIGHT NOW, one entry per engine that can make
     * one. See {@link SpeechVoiceMaking}.
     *
     * Optional, and absent or empty means the console offers no way to make one, which is the
     * ordinary answer: most engines read voices out of a directory and take no uploads. Answer from
     * what the server reports rather than from what it was built to do, and answer empty rather than
     * throwing when it cannot be reached.
     */
    listVoiceMaking?(): Promise<SpeechVoiceMaking[]>;

    /**
     * Make a voice on your server, from a clip or a blend, and say what to call it in your voices table.
     *
     * Only ever called for an engine and a kind of voice {@link listVoiceMaking} offered, with a name
     * that passed {@link isSpeechVoiceName}. Mapping a station voice onto the result stays the
     * operator's, in your settings: the host never writes your voice map.
     *
     * @throws {PluginError} with a code that says whose the trouble is. `config`, `auth`, `forbidden`,
     *   `not_found` or `unsupported` when the request cannot be made as asked (no server address, no
     *   credential for its management routes, a file or a blend the server refused, a name it will not
     *   replace): the console shows the operator your sentence as theirs to fix. `upstream` or
     *   `unavailable` only when the server itself failed or is busy.
     */
    makeVoice?(draft: SpeechVoiceDraft): Promise<SpeechVoiceMade>;
}

/**
 * A voice in a plugin's own terms, for hearing one before anybody maps a station voice onto it.
 *
 * The one place an engine's voice crosses the boundary from the host's side, and it crosses as the
 * operator typed it or as {@link SpeechPluginInstance.makeVoice} answered it: the host carries it and
 * never reads it, exactly as it carries a station voice id. See {@link SpeechRequest.engineVoice}.
 */
export interface SpeechEngineVoice {
    /** Which of your engines, for a plugin that holds several. Absent for one that holds one. */
    engine?: string;

    /** The engine's own name for the voice, or anything your voices table would take in that cell. */
    voice: string;
}

/** One voice in a blend, and how much of it. */
export interface SpeechBlendPart {
    /** A voice the engine already has, by its own name. */
    voice: string;

    /** A positive weight. Relative to the other parts: the engine normalises them. */
    weight: number;
}

/** What one engine of yours can make a new voice from, as the console offers it. */
export interface SpeechVoiceMaking {
    /** Which engine, for a plugin that holds several. Absent for one that holds one. */
    engine?: string;

    /** What the console calls it. */
    label: string;

    /**
     * Whether a voice can be made from a file the operator uploads, and which file types, as bare
     * extensions (`wav`). Absent when it cannot. A clip of somebody speaking on one engine, a
     * voicepack on another: what the file IS is the engine's business.
     */
    clips?: { formats: string[] };

    /**
     * Whether a voice can be blended from voices the engine already has, and from which. Absent when
     * it cannot.
     *
     * `named` says what a blend BECOMES. True when the server stores it under the name it was given,
     * so it is a voice like any other from then on; false when it is an expression the engine reads
     * at every line, which is the name a voices table holds.
     */
    blends?: { voices: string[]; named: boolean };
}

/** A file to make a voice from, held whole: it is small, and the engine wants it in one request. */
export interface SpeechVoiceClip {
    /** The name it arrived under, which carries its type. */
    filename: string;

    /** What the browser said it was. A hint: the filename is the better witness. */
    mime: string;

    /** The file. */
    bytes: Uint8Array;
}

/** A voice to make. Exactly one of {@link clip} and {@link blend}. */
export interface SpeechVoiceDraft {
    /** Which engine, for a plugin that holds several. */
    engine?: string;

    /**
     * What to call it on the server, already checked against {@link isSpeechVoiceName}. An engine
     * that keeps no names (a blend that is an expression) may ignore it.
     */
    name: string;

    /** A friendlier name, where the server keeps one. */
    label?: string;

    /** The file to make it from. */
    clip?: SpeechVoiceClip;

    /** The words spoken in {@link clip}, for an engine that clones by continuing from them. */
    transcript?: string;

    /** The voices to blend, at least one, every weight positive. */
    blend?: SpeechBlendPart[];
}

/** What {@link SpeechPluginInstance.makeVoice} made. */
export interface SpeechVoiceMade {
    /**
     * The voice as it now stands, in the terms your voices table takes, so an operator can put it in
     * a row and the console can audition it through {@link SpeechRequest.engineVoice}.
     */
    voice: SpeechEngineVoice;

    /** Anything the operator should know about how it went: a file the server already had, say. */
    note?: string;
}

/**
 * Whether a name is one any engine can keep a voice under: letters, digits, `-` and `_`, starting
 * with a letter or digit, at most 64 characters.
 *
 * The strictest rule among the servers this was written against, so a name that passes is a file name
 * and an id on every one of them, and never a path or a pattern.
 */
export function isSpeechVoiceName(value: string): boolean {
    return /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(value);
}

/**
 * A blend as the recipe the engines this was written against read: `af_bella(2)+af_sky(1)`.
 *
 * Parts naming the same voice are added together, a part with no positive weight is left out, and a
 * weight is written with at most three decimals. One voice at any weight is just its name, since a
 * blend of one is that voice. `undefined` when nothing is left to blend.
 */
export function blendRecipe(parts: readonly SpeechBlendPart[]): string | undefined {
    const weights = new Map<string, number>();
    for (const { voice, weight } of parts) {
        const name = voice.trim();
        if (name.length === 0 || !Number.isFinite(weight) || weight <= 0) continue;
        weights.set(name, (weights.get(name) ?? 0) + weight);
    }

    if (weights.size === 0) return undefined;
    if (weights.size === 1) return [...weights.keys()][0];

    return [...weights].map(([name, weight]) => `${name}(${Number(weight.toFixed(3))})`).join('+');
}
