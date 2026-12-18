import { Injectable } from 'injectkit';
import { Logger } from '@maroonedsoftware/logger';
import {
    PLUGIN_CAPABILITY_SPEECH,
    PluginError,
    withoutCues,
    type SpeechCue,
    type SpeechDelivery,
    type SpeechHandle,
    type SpeechRequest,
    type SpeechVoice,
    type SpeechVoiceDraft,
    type SpeechVoiceMade,
    type SpeechVoiceMaking,
} from '@deadair/plugin-sdk';
import { errorText } from '#modules/shared/error.text.js';
import { asSpeechPlugin, type SpeechPlugin } from '#modules/plugins/plugin.capabilities.js';
import { byPluginId, defaultPickIsNews, pluginsWith } from '#modules/plugins/plugin.selection.js';
import { PluginInvoker } from '#modules/plugins/plugin.invoker.js';
import { PluginRegistry } from '#modules/plugins/plugin.registry.js';
import { AppConfig } from '@maroonedsoftware/appconfig';
import { MetricsRecorder } from '@maroonedsoftware/telemetry';
import { METRICS } from '#modules/metrics/metric.names.js';
import { speechPrices } from '#modules/metrics/usage.prices.js';
import { explainDefaultSpeaker, explainNoSpeaker, selectSpeechPlugin, SPEECH_PLUGIN_KEY } from './speech.settings.js';
import { extensionForMime, SegmentStore, type SegmentExtension } from './segment.store.js';
import { SpeechGate, type SpeechGateOptions } from './speech.gate.js';
import { PronunciationRepository } from './pronunciation.repository.js';
import { transposeForSpeech } from './speech.transpose.js';
import type { Pronunciation } from './pronunciation.lexicon.js';
import { stationLanguage } from '#modules/stream/stream.settings.js';
import type { VoiceSampleStore } from './voice.sample.store.js';

/**
 * How long one `speak` may take before the host abandons it.
 *
 * Far above the 15s a call into plugin code gets by default, because this is not a call anybody is
 * waiting on and Kokoro on CPU genuinely thinks for a while. It bounds the request and its headers
 * only: the audio arrives afterwards, under the host's own per-body idle, lifetime and byte caps,
 * which is exactly why a body is not bounded by the invocation that fetched it.
 */
export const SPEAK_TIMEOUT_MS = 120_000;

/**
 * How much text one `speak` is given when the engine declares no ceiling of its own.
 *
 * Conservative on purpose, and the opposite default to the one cues take. An unclaimed cue is
 * stripped and the break is plainer; assuming no limit where there is one is a request the engine
 * REFUSES, which arrives as an upstream failure indistinguishable from a broken plugin, and three
 * of those in a row quarantine it. So an engine that says nothing is read as "probably has one",
 * which costs a long reading an extra seam and costs a break, at thirty words, nothing at all.
 *
 * Under every ceiling any engine this was written against documents, which is what makes it safe to
 * apply to a plugin that has never heard of `listLimits`.
 */
export const DEFAULT_SPEECH_MAX_CHARACTERS = 3_000;

/**
 * How long making a voice may take. Longer than an ordinary call, because the file goes up in the
 * same request and a 25 MB voicepack over a slow link is the case it is sized for.
 */
export const MAKE_VOICE_TIMEOUT_MS = 60_000;

/**
 * Let go of audio nobody is going to read, swallowing the failure.
 *
 * Always cleanup on a path that is already returning or already throwing something more
 * interesting, and cancelling a stream that already ended is the ordinary case rather than news.
 * The host cancels whatever a plugin still holds when it is disposed, so this is politeness and
 * promptness, not the only line of defence.
 */
const cancelQuietly = async (audio: ReadableStream<Uint8Array>): Promise<void> => {
    await audio.cancel().catch(() => {});
};

/** What one render produced. */
export interface SpokenAudio {
    checksum: string;
    ext: SegmentExtension;
    /** Which plugin said it, for the log and for the row. */
    pluginId: string;
    /**
     * The words the engine was actually handed, which are not the words on the row.
     *
     * Answered rather than left for a caller to re-derive, for the reason `writeDecline` answers
     * with its own sentence: the transposition depends on a lexicon that can change between two
     * renders, so a caller working it out again would be recording what WOULD happen now rather
     * than what happened to this audio.
     */
    spokenText: string;
}

/**
 * Turning words into audio the station owns.
 *
 * The one place that knows how to do it, and deliberately so: the render job, and the voice
 * preview, both come through here rather than each learning the same dance. Everything about which
 * plugin, how long it gets, and how the bytes reach disk is settled in this file.
 *
 * ## Nothing holds the audio
 *
 * `speak` hands back a stream and it goes straight into the content-addressed store, which hashes
 * as it writes. A five-minute talk break is a few hundred kilobytes in flight and a file on disk,
 * never a `Buffer` of the whole thing.
 *
 * There used to be a drain loop here, reading base64 chunks one invocation at a time through a handle
 * protocol, with a chunk-count guard against a plugin that never said `done`. All of it was the cost of
 * a boundary that could not carry a live object. See `packages/plugin-sdk/CLAUDE.md` § "Trust and
 * egress".
 *
 * ## The words that go out are not the words on the row
 *
 * Every script passes through `transposeForSpeech` on its way to the engine, and this is the one
 * place it happens — which is what makes it true of every writer, every kind of segment, an operator's
 * typed-in script and a voice preview alike. It is HERE rather than at write time on purpose: the
 * console, `script_history` and a model's own view of what the station said stay the readable words,
 * and an edit to the pronunciation list changes the next render instead of needing every break
 * rewritten. `SpokenAudio.spokenText` is what actually went out, for a caller that wants to keep it.
 *
 * Scoped, like the repositories it sits beside: called from a job's scope today.
 */
/**
 * The engine and language pairs already checked, so the warning in `warnIfUnspoken` is said once.
 *
 * Module state because the service is SCOPED and a new one is built for every render, which is the
 * same reason `defaultPickIsNews` is module state.
 */
const warnedUnspoken = new Set<string>();

@Injectable()
export class SpeechService {
    constructor(
        private readonly pluginRegistry: PluginRegistry,
        private readonly pluginInvoker: PluginInvoker,
        private readonly config: AppConfig,
        private readonly store: SegmentStore,
        private readonly gate: SpeechGate,
        private readonly pronunciations: PronunciationRepository,
        private readonly logger: Logger,
        private readonly metrics: MetricsRecorder,
    ) {}

    /**
     * The plugin id the operator chose, or an empty string for "they have not".
     *
     * From the config rather than the settings repository, so this costs no query and no scope:
     * `deadair.settings` is a layer of the app's config, and a write to the row is live here on
     * the next read.
     */
    private get configuredSpeaker(): string {
        return this.config.get(SPEECH_PLUGIN_KEY, '');
    }

    /** Every plugin that could speak right now, in a stable order. */
    speakers(): SpeechPlugin[] {
        return pluginsWith(this.pluginRegistry.list(), asSpeechPlugin).sort(byPluginId);
    }

    /**
     * TTS plugins that are installed and enabled but currently quarantined, for
     * {@link explainDefaultSpeaker}'s sentence.
     *
     * Read straight from the registry rather than from {@link speakers}, which excludes them for an
     * unrelated reason (`asSpeechPlugin` declines anything not `active`), so a `failed` plugin never
     * shows up in "X could too" on its own. Without naming it here, a quarantine that narrows the
     * field to one voice reads as though nothing else was ever installed.
     */
    private quarantinedSpeakers(): string[] {
        return this.pluginRegistry
            .list()
            .filter(record => record.status === 'failed' && record.manifest?.capabilities.includes(PLUGIN_CAPABILITY_SPEECH) === true)
            .map(record => record.id);
    }

    /**
     * The plugin the station speaks with, or `undefined` with a reason logged.
     *
     * Not a throw, because every caller so far treats "nobody can speak" as a state rather than a
     * fault: a station with no TTS plugin plays records, which is what it did yesterday.
     */
    speaker(): SpeechPlugin | undefined {
        const candidates = this.speakers();
        const configured = this.configuredSpeaker;
        const chosen = selectSpeechPlugin(candidates, configured);

        if (chosen === undefined) {
            this.logger.info(`render: nothing to speak with (${explainNoSpeaker(candidates, configured)})`);
            return undefined;
        }

        // On the edge only. This runs on every commit pass, so reporting it every time would be a
        // line per track boundary for as long as the key stays unset — and saying it once is the
        // whole bargain that lets an unset key pick rather than refuse.
        if (defaultPickIsNews(chosen, candidates, SPEECH_PLUGIN_KEY, configured)) {
            this.logger.info(`render: ${explainDefaultSpeaker(chosen, candidates, this.quarantinedSpeakers())}`);
        }
        return chosen;
    }

    /**
     * Why there is nobody to speak, in a sentence an operator can act on.
     *
     * Here rather than at each caller because there are three of them — a 503, an empty voice list
     * with a reason attached, and the throw below — and every one of them needs the candidates and
     * the configured id together. Answers a sentence even when there IS a speaker, so it is only
     * worth calling once {@link speaker} has said `undefined`.
     */
    explainSpeaker(): string {
        return explainNoSpeaker(this.speakers(), this.configuredSpeaker);
    }

    /**
     * Say something, and keep the audio.
     *
     * @throws {PluginError} `unavailable` when no plugin can speak, `unsupported` when the one
     * chosen answered with a format the store cannot hold, and whatever the plugin itself threw
     * otherwise. Every one of them is a `PluginError`, because `PluginInvoker` flattens anything
     * else, so a caller branches on `code` rather than on a message.
     */
    async speak(request: SpeechRequest, options: SpeechGateOptions = {}): Promise<SpokenAudio> {
        const plugin = this.speaker();
        if (plugin === undefined) throw new PluginError(`render: ${this.explainSpeaker()}`).withCode('unavailable');

        return await this.speakWith(plugin, request, options);
    }

    /**
     * As {@link SpeechService.speak}, against a plugin the caller already chose.
     *
     * Separate so a voice preview can render through a named plugin without that plugin having to
     * be the station's current speaker: previewing is how an operator decides which one should be.
     */
    async speakWith(plugin: SpeechPlugin, request: SpeechRequest, options: SpeechGateOptions = {}): Promise<SpokenAudio> {
        const pluginId = plugin.record.id;
        const performed = await this.performable(request, plugin);
        const spokenText = performed.text;

        // The gate wraps the drain as well as the request, because the engine is producing audio
        // for the whole of it. Acquired HERE rather than in `speak`, which delegates to this: two
        // acquisitions on one path would be a caller queueing behind itself.
        return await this.gate.hold(
            () =>
                this.timed(pluginId, async () => {
                    const handle = await this.startSpeaking(plugin, performed);
                    const ext = this.extensionOf(pluginId, handle);

                    try {
                        const checksum = await this.store.writeStream(handle.audio, ext);
                        // A voice the station did not name is the ORDINARY case, not a lost value: a
                        // voice id is opaque and only the installed engine knows which ones exist, so
                        // none of the seeded personas names one and the plugin speaks in whichever
                        // voice its own config chose. Logged as `undefined` this read as a fault — the
                        // one thing it must not do is send an operator looking for a bug in the stamp.
                        // Same shape as `feed || 'all'` on the bulletin line, and for the same reason.
                        this.logger.info('render: spoke a segment', {
                            plugin: pluginId,
                            voice: request.voice ?? "the engine's own",
                            ...(performed.delivery === undefined ? {} : { delivery: performed.delivery }),
                            ext,
                            checksum,
                        });
                        return { checksum, ext, pluginId, spokenText };
                    } finally {
                        // Always, including the ordinary path, where the stream is drained already and this
                        // is a no-op. It is the failure path that needs it: a store write that threw half
                        // way leaves the plugin holding a socket nothing else will ever ask it to let go of.
                        await cancelQuietly(handle.audio);
                    }
                }),
            { label: pluginId, ...options },
        );
    }

    /**
     * As {@link SpeechService.speakWith}, but filed under a key the caller chose and streamed
     * straight there.
     *
     * For a cache whose name answers "which voice, saying which line" rather than "which bytes".
     * Same stream, same store, different naming. See {@link VoiceSampleStore}.
     *
     * `lexicon` is entries said AHEAD of the station's own, for a caller judging one the lexicon does
     * not hold yet (a pronunciation sample). Each one replaces any station entry for the same written
     * form, and is applied whatever the station's language, since somebody asked to hear it.
     *
     * `unaccounted` keeps the speak out of the plugin's breaker, for an operator's one-off audition
     * of an engine voice nothing maps yet: a mistyped one is refused as `config`, which quarantines on
     * the first failure, and the plugin refusing it is the one speaking every break.
     */
    async speakAs(
        plugin: SpeechPlugin,
        key: string,
        store: VoiceSampleStore,
        request: SpeechRequest,
        { unaccounted, ...options }: SpeechGateOptions & { unaccounted?: boolean } = {},
        lexicon: readonly Pronunciation[] = [],
    ): Promise<SegmentExtension> {
        // Read before the gate is taken, as `speakWith` does: the lexicon is a query, and a query
        // made while holding the one speech slot is a query every other caller waits behind.
        const performed = await this.performable(request, plugin, lexicon);

        return await this.gate.hold(
            () =>
                this.timed(plugin.record.id, async () => {
                    // Transposed like anything else, so a preview is what the station would actually say
                    // rather than a reading of the sample line nothing else would ever produce.
                    const handle = await this.startSpeaking(plugin, performed, unaccounted);
                    const ext = this.extensionOf(plugin.record.id, handle);

                    try {
                        await store.writeStreamAs(key, handle.audio, ext);
                        return ext;
                    } finally {
                        await cancelQuietly(handle.audio);
                    }
                }),
            { label: plugin.record.id, ...options },
        );
    }

    /**
     * The voices one plugin offers, or none when it cannot say.
     *
     * `listVoices` is optional in the SDK, so a plugin without it is not broken and answers an
     * empty list rather than an error.
     */
    async voices(plugin: SpeechPlugin): Promise<SpeechVoice[]> {
        if (!plugin.listsVoices) return [];
        return await this.pluginInvoker.invoke(plugin.record.id, 'speech.listVoices', async () => (await plugin.instance.listVoices?.()) ?? []);
    }

    /**
     * Every speech plugin that can make a voice on its server at all, in id order.
     *
     * Not only the one the station speaks with: an operator may well make a voice on an engine before
     * switching the station to it. Both methods have to be there, since a plugin that can make a voice
     * and cannot say from what would leave the console guessing.
     */
    voiceMakers(): SpeechPlugin[] {
        return this.speakers().filter(
            plugin => typeof plugin.instance.listVoiceMaking === 'function' && typeof plugin.instance.makeVoice === 'function',
        );
    }

    /**
     * What one plugin can make a voice from right now, or nothing when it cannot say.
     *
     * Unaccounted, like {@link makeVoice}: a server that cannot be asked about uploads says nothing
     * about whether it can speak. Swallowed to empty, because the console asks this on page load and a
     * failure here should cost the form, not the page.
     */
    async voiceMaking(plugin: SpeechPlugin): Promise<SpeechVoiceMaking[]> {
        try {
            return await this.pluginInvoker.invoke(
                plugin.record.id,
                'speech.listVoiceMaking',
                async () => (await plugin.instance.listVoiceMaking?.()) ?? [],
                {
                    unaccounted: true,
                },
            );
        } catch (error) {
            this.logger.debug('render: could not ask what voices a plugin can make', { plugin: plugin.record.id, error: errorText(error) });
            return [];
        }
    }

    /**
     * Make a voice on one plugin's server.
     *
     * UNACCOUNTED, and that is the point of this method being here rather than a bare invoke: a
     * server refusing one uploaded file is a correct answer from a healthy plugin, and several of
     * the refusals a plugin can give (`config` for a missing management credential) are ones the
     * breaker would quarantine on the first. Counted, an operator trying a clip three times could take
     * the station's voice off the air. Not gated either: making a voice loads no model on any server
     * this was written against, so it has no business queueing behind a break.
     *
     * @throws {PluginError} whatever the plugin threw, wrapped by the invoker.
     */
    async makeVoice(plugin: SpeechPlugin, draft: SpeechVoiceDraft): Promise<SpeechVoiceMade> {
        const make = plugin.instance.makeVoice;
        if (make === undefined) throw new PluginError(`${plugin.record.id} cannot make a voice`).withCode('unsupported');

        return await this.pluginInvoker.invoke(plugin.record.id, 'speech.makeVoice', async () => await make.call(plugin.instance, draft), {
            unaccounted: true,
            timeoutMs: MAKE_VOICE_TIMEOUT_MS,
        });
    }

    /**
     * The request as this engine should be handed it: the words made sayable, and the delivery kept
     * only if the engine claimed it.
     *
     * The delivery half is the cue rule one field over, and for the same reason it lives here rather
     * than with whoever wrote the break. Writing and speaking are different moments, and only this one
     * knows which engine is about to be asked: a break written while an engine that reads deliveries
     * was the speaker, and spoken after the operator switched to one that does not, has to lose it
     * here or be handed a field it would ignore. The engine is only asked when there is something to
     * ask about, since nearly every line carries no delivery at all.
     */
    private async performable(request: SpeechRequest, plugin: SpeechPlugin, lexicon: readonly Pronunciation[] = []): Promise<SpeechRequest> {
        const { delivery, ...rest } = request;
        const text = await this.sayable(request.text, plugin, lexicon);
        // The station's language on every line, when it is not English. A caller that knows the text
        // is in some other language (a book read out in the language it was written in) has already
        // said so and is not overruled.
        const language = request.language ?? stationLanguage(this.config);
        const said = { ...rest, text, ...(language === undefined ? {} : { language }) };
        if (language !== undefined) await this.warnIfUnspoken(plugin, language);
        if (delivery === undefined) return said;

        if ((await this.deliveriesFor(plugin)).includes(delivery)) return { ...said, delivery };

        this.logger.debug('render: dropped a delivery this engine does not perform', { plugin: plugin.record.id, delivery });
        return said;
    }

    /**
     * Say so, once, when the engine lists the languages it speaks and this one is not among them.
     *
     * A warning and never a refusal. The line is still sent with its language: an engine that is
     * wrong about itself, or that can speak a language through a voice it does not list, would
     * otherwise be silenced by the one thing the station cannot check. What the warning is for is the
     * operator who set the station to German and left an English-only model loaded, and who would
     * otherwise find out by listening.
     *
     * Once per engine and language for the life of the process, because it is asked on every line.
     * A primary tag answers for its regions, so an engine listing `de` speaks `de-at`.
     */
    private async warnIfUnspoken(plugin: SpeechPlugin, language: string): Promise<void> {
        const key = `${plugin.record.id}|${language}`;
        if (!plugin.listsLanguages || warnedUnspoken.has(key)) return;

        let spoken: readonly string[];
        try {
            spoken = await this.pluginInvoker.invoke(
                plugin.record.id,
                'speech.listLanguages',
                async () => (await plugin.instance.listLanguages?.()) ?? [],
            );
        } catch (error) {
            this.logger.debug('render: could not ask which languages this engine speaks', { plugin: plugin.record.id, error });
            return;
        }
        // An engine that could not be reached answers empty, which is not a claim that it speaks nothing.
        if (spoken.length === 0) return;

        const primary = language.split('-')[0]!;
        const speaks = spoken.some(tag => {
            const listed = tag.toLowerCase();
            return listed === language || listed === primary;
        });
        warnedUnspoken.add(key);
        if (!speaks) {
            this.logger.warn(
                `render: the station broadcasts in ${language}, and ${plugin.record.id} does not list it among the languages it speaks`,
                {
                    plugin: plugin.record.id,
                    language,
                    speaks: spoken,
                },
            );
        }
    }

    /**
     * A script as the engine should be handed it.
     *
     * One read of the lexicon per segment, uncached deliberately: an operator's edit is heard on the
     * next break rather than after a restart, which is the property the setting this replaced had
     * and the only one worth keeping from it. A few dozen rows once every few minutes does not want
     * a cache that can go stale against a live table.
     *
     * A row cannot be malformed, which is most of what moving the lexicon out of a text box bought:
     * there is nothing here to warn about any more, because an entry either exists or it does not.
     */
    private async sayable(text: string, plugin: SpeechPlugin, lexicon: readonly Pronunciation[] = []): Promise<string> {
        // BEFORE the transposition, because a cue is notation rather than words: leaving one in for
        // `transposeForSpeech` to walk past means every pass there has to know about brackets it
        // does not own, and one of them (`settle`) already had an opinion about them.
        const performable = withoutCues(text, await this.cuesFor(plugin));

        // Outside English the respellings the gloss pass mined are left out, because they are English
        // phonetics ("Shar-day") and a German voice reads them as German. An operator's own entries
        // stay: somebody wrote those for this station's voice.
        const language = stationLanguage(this.config);
        const station = await this.pronunciations.active(language === undefined ? undefined : ['operator']);
        // The caller's entries replace the station's for the same written form rather than joining
        // them, because the matcher keys on the written form and would otherwise keep whichever of the
        // two it happened to see last.
        const overridden = new Set(lexicon.map(entry => entry.written.toLowerCase()));
        const entries = [...station.filter(entry => !overridden.has(entry.written.toLowerCase())), ...lexicon];

        const spoken = transposeForSpeech(performable, entries, language);
        if (spoken !== text.trim()) this.logger.debug('render: transposed a script for the engine', { written: text, spoken });

        return spoken;
    }

    /**
     * Which performance cues the chosen engine can do, for a writer deciding what to ask for.
     *
     * Answers nothing for a station with no speaker at all, which is an ordinary state rather than a
     * fault — the same one `speaker()` reports — and it is the right answer here for a second reason:
     * a break written while nothing can speak should carry no notation for whatever gets installed
     * later.
     */
    async cues(): Promise<readonly SpeechCue[]> {
        const plugin = this.speaker();
        return plugin === undefined ? [] : await this.cuesFor(plugin);
    }

    /**
     * The same question against a plugin the caller already has.
     *
     * Never throws. A cue is a flourish, and an engine that could not be asked whether it does them
     * must cost the station a plainer break rather than the break — which is why this swallows and
     * says so at debug rather than letting `PluginInvoker`'s error out to a render that was going
     * fine. Not implementing the method is silence rather than a log line, because that is most
     * plugins and it is not news.
     */
    private async cuesFor(plugin: SpeechPlugin): Promise<readonly SpeechCue[]> {
        if (!plugin.listsCues) return [];

        try {
            return await this.pluginInvoker.invoke(plugin.record.id, 'speech.listCues', async () => (await plugin.instance.listCues?.()) ?? []);
        } catch (error) {
            this.logger.debug('render: could not ask which cues this engine performs', { plugin: plugin.record.id, error });
            return [];
        }
    }

    /**
     * Which deliveries the chosen engine can perform, for a writer deciding what to offer.
     *
     * {@link cues}' twin, and nothing for a station with nothing to speak with, for the same reason.
     */
    async deliveries(): Promise<readonly SpeechDelivery[]> {
        const plugin = this.speaker();
        return plugin === undefined ? [] : await this.deliveriesFor(plugin);
    }

    /** The same question against a plugin the caller already has, for a console listing what one engine does. */
    async deliveriesOf(plugin: SpeechPlugin): Promise<readonly SpeechDelivery[]> {
        return await this.deliveriesFor(plugin);
    }

    /**
     * {@link cuesFor}'s rules, for deliveries: never throws, and a plugin without the method is silence.
     *
     * A delivery is a flourish exactly as a cue is. An engine that could not be asked should cost the
     * station an ordinary reading rather than the break.
     */
    private async deliveriesFor(plugin: SpeechPlugin): Promise<readonly SpeechDelivery[]> {
        if (!plugin.listsDeliveries) return [];

        try {
            return await this.pluginInvoker.invoke(
                plugin.record.id,
                'speech.listDeliveries',
                async () => (await plugin.instance.listDeliveries?.()) ?? [],
            );
        } catch (error) {
            this.logger.debug('render: could not ask which deliveries this engine performs', { plugin: plugin.record.id, error });
            return [];
        }
    }

    /**
     * How much text the chosen engine takes in one call, for a caller with something long to read.
     *
     * {@link DEFAULT_SPEECH_MAX_CHARACTERS} for an engine that declares nothing, and the same for a
     * station with no speaker at all. The number is what a caller CHUNKS against, so answering
     * nothing there would mean a reading packed into one enormous call for whichever engine gets
     * installed later.
     *
     * Never throws, on {@link cuesFor}'s rule, and a plugin that could not be asked is one whose
     * limit is unknown rather than absent, which is the same answer.
     */
    async maxCharacters(): Promise<number> {
        const plugin = this.speaker();
        return plugin === undefined ? DEFAULT_SPEECH_MAX_CHARACTERS : await this.maxCharactersOf(plugin);
    }

    /** The same question against a plugin the caller already has, on {@link deliveriesOf}'s pattern. */
    async maxCharactersOf(plugin: SpeechPlugin): Promise<number> {
        if (!plugin.listsLimits) return DEFAULT_SPEECH_MAX_CHARACTERS;

        try {
            const limits = await this.pluginInvoker.invoke(
                plugin.record.id,
                'speech.listLimits',
                async () => (await plugin.instance.listLimits?.()) ?? {},
            );
            const declared = limits.maxCharacters;
            // A plugin that answers with nonsense is one that answered nothing: a zero or a negative
            // would pack no text at all and loop, and a fraction would cut mid-character.
            return typeof declared === 'number' && Number.isInteger(declared) && declared > 0 ? declared : DEFAULT_SPEECH_MAX_CHARACTERS;
        } catch (error) {
            this.logger.debug('render: could not ask how much text this engine takes', { plugin: plugin.record.id, error });
            return DEFAULT_SPEECH_MAX_CHARACTERS;
        }
    }

    /** One `speak`, through the invoker on the long budget an engine actually needs. */

    private async startSpeaking(plugin: SpeechPlugin, request: SpeechRequest, unaccounted?: boolean): Promise<SpeechHandle> {
        const handle = await this.pluginInvoker.invoke(plugin.record.id, 'speech.speak', async () => plugin.instance.speak(request), {
            timeoutMs: SPEAK_TIMEOUT_MS,
            ...(unaccounted ? { unaccounted } : {}),
        });
        this.countSpoken(plugin.record.id, request.text);
        return handle;
    }

    /**
     * Times one speak, whichever way it ends, into `speech.ms`.
     *
     * Called with the speech slot already held, so the figure is the engine's and not the queue's.
     */
    private async timed<T>(pluginId: string, speak: () => Promise<T>): Promise<T> {
        const startedAt = Date.now();
        let outcome = 'failed';
        try {
            const spoken = await speak();
            outcome = 'ok';
            return spoken;
        } finally {
            this.metrics.observe(METRICS.speechMs, Date.now() - startedAt, { plugin: pluginId, outcome });
        }
    }

    /**
     * What an engine was handed, and what that cost at its price.
     *
     * Here because every speak passes through {@link startSpeaking}: a segment, a voice preview, a
     * pronunciation sample. Each one is billed by a hosted engine, so each one counts. Counted once the
     * engine has ACCEPTED the request, which is when a hosted one charges for it, and not for a request
     * it refused. The text is the transposed one, since that is the text that was sent.
     */
    private countSpoken(pluginId: string, text: string): void {
        const characters = text.length;
        if (characters === 0) return;

        const labels = { plugin: pluginId };
        this.metrics.observe(METRICS.speechCharacters, characters, labels);
        const price = speechPrices(this.config).get(pluginId);
        if (price !== undefined) this.metrics.observe(METRICS.speechCost, (characters * price) / 1_000_000, labels);
    }

    /**
     * What to file the audio as, going by what the plugin says it produced.
     *
     * @throws {PluginError} `unsupported` for a media type the store cannot hold. The stream is
     * cancelled on the way out, because the plugin has a socket open on our behalf and this is the
     * only place that knows it is not wanted.
     */
    private extensionOf(pluginId: string, handle: SpeechHandle): SegmentExtension {
        const ext = extensionForMime(handle.mime);
        if (ext !== undefined) return ext;

        void cancelQuietly(handle.audio);
        throw new PluginError(`plugin "${pluginId}" answered with "${handle.mime}", which the segment store cannot hold`).withCode('unsupported');
    }
}
