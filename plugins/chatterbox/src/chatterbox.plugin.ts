import {
    configBaseUrl,
    configFlag,
    configString,
    errorText,
    multipartBody,
    plausibleAudio,
    Plugin,
    PluginError,
    SPEECH_CUES,
    SPEECH_DELIVERIES,
    truncateUpstreamMessage,
    tryJsonBody,
    type ConfigFieldOption,
    type PluginConnectionResult,
    type PluginHost,
    type SpeechCue,
    type SpeechDelivery,
    type SpeechHandle,
    type SpeechPluginInstance,
    type SpeechRequest,
    type SpeechVoice,
    type SpeechVoiceDraft,
    type SpeechVoiceMade,
    type SpeechVoiceMaking,
} from '@deadair/plugin-sdk';
import {
    DEFAULT_FORMAT,
    DEFAULT_UNLOAD_AFTER_IDLE_MINUTES,
    DEFAULT_UNLOAD_AFTER_RENDER,
    DEFAULT_VOICE,
    PROBE_TIMEOUT_MS,
    RESPONSE_FORMATS,
    SPEAK_TIMEOUT_MS,
    chatterboxManifest,
    shippedUnlessMapped,
    type ResponseFormat,
} from './chatterbox.manifest.js';
import { dialsFor, needsServerDefaults } from './chatterbox.delivery.js';
import { honoursExpressionDials, languageFor, ModelLifecycle, type ModelInfo } from './chatterbox.lifecycle.js';
import { VOICE_ENGINE_COLUMN, VOICES_FIELD, type VoiceMap, type VoiceMapping } from './chatterbox.voices.js';

export { chatterboxManifest };

/**
 * The same bytes, with something to run once the host has finished with them.
 *
 * This is where the unload rides, and it has to be here rather than at the end
 * of `speak`: that method returns a stream and comes back long before the audio
 * does, so unloading there would pull the model out from under the synthesis it
 * just started. Only the stream knows when the reading stopped.
 *
 * All three endings count — the body ran out, the host cancelled it, the
 * plausibility check threw — because a card held after an abandoned render is
 * held for exactly as long as one held after a successful one. Guarded so it
 * fires once, since a cancel following an error would otherwise unload twice and
 * the second one races the next break's load.
 *
 * A wrapper rather than a `cancel` on the transformer above, because that hook
 * is not in the stream types this builds against and a cast to reach it would be
 * a runtime assumption in exchange for a few lines.
 *
 * Safe against a second synthesis arriving mid-unload because the HOST
 * serializes: `SpeechGate` holds one slot for the whole call including the
 * drain, so nothing is ever waiting behind this. That is what the previous
 * station's per-server in-flight counter was for, and why this needs none.
 */
const whenFinished = (source: ReadableStream<Uint8Array>, onDone: () => void): ReadableStream<Uint8Array> => {
    const reader = source.getReader();
    let fired = false;

    const done = (): void => {
        if (fired) return;
        fired = true;
        onDone();
    };

    return new ReadableStream<Uint8Array>({
        async pull(controller) {
            try {
                const next = await reader.read();
                if (next.done) {
                    controller.close();
                    done();
                    return;
                }
                controller.enqueue(next.value);
            } catch (error) {
                done();
                controller.error(error);
            }
        },
        async cancel(reason) {
            done();
            await reader.cancel(reason);
        },
    });
};

/**
 * Text to speech through a Chatterbox server.
 *
 * Shaped on the station's other speech plugin throughout, because most of what a
 * speech plugin does is the same on any engine. Two things are not:
 *
 * **A voice is a reference clip, not a preset.** The engine reads from WAVs in a
 * directory, so its voice names are filenames and an operator can add one by
 * copying a file, or by uploading one from the console (`makeVoice`). That is why the engine column is free text with suggestions
 * rather than a closed list.
 *
 * **The model has to be put on the GPU and can be taken off it.** See
 * `ModelLifecycle`. Every synthesis makes sure there is a model first, because
 * this engine does not reload itself after an unload and the previous render may
 * have been the thing that unloaded it.
 *
 * ## Synthesis goes through the engine's own `/tts`
 *
 * It went through the OpenAI-compatible `/audio/speech` first, which was the right
 * order — the lifecycle work above is what any integration needs — but that shape
 * is the plainest thing an engine can expose and this one is not a plain engine.
 * `/tts` is where it keeps `exaggeration`, `cfg_weight`, `temperature` and `seed`,
 * which are the controls that most distinguish it and the only route the station
 * has to a delivery rather than a voice.
 *
 * **Two of those four are sent, and only to a model that reads them.** The question
 * this comment used to leave open (does a dial belong on a voice or on a request)
 * was answered BOTH. A voice carries its own `exaggeration` and `cfgWeight` in the
 * mapping table, which is how a character is intense at rest. The per-request half
 * is a station word rather than a number (`SpeechRequest.delivery`), and
 * `chatterbox.delivery.ts` is the whole of what `hushed` and `frantic` become here:
 * a move on those same two dials, from wherever the voice already is.

 *
 * What makes either audible is the MODEL, not this plugin. The `turbo` build, which
 * is the one a stock server loads and the one that performs the station's cues,
 * discards both dials, so they are withheld there rather than sent to be ignored
 * (`honoursExpressionDials`), and Test connection says which build is resident. A
 * dial is folded into `SpeechVoice.spec`, so a changed one mints a new preview.
 *
 * `temperature` and `seed` stay unsent. Temperature is sampling noise rather than a
 * reading, so the same line comes out differently rather than differently felt,
 * and a fixed seed would make every break read the same way, which is the opposite
 * of what a station wants from a voice that samples.
 *
 * The other half of `/tts` is `voice_mode: 'clone'`, which reads a reference WAV
 * the operator uploaded. Also not taken: it is a second way to name a voice, and
 * it belongs in the mapping table beside the clip rather than in this call.
 */
export class ChatterboxPlugin extends Plugin implements SpeechPluginInstance {
    private baseUrl = '';
    private apiKey?: string;
    private format: ResponseFormat = DEFAULT_FORMAT;
    private defaultVoice = DEFAULT_VOICE;
    private voices: VoiceMap = {};
    private unloadAfterRender = DEFAULT_UNLOAD_AFTER_RENDER;
    private unloadAfterIdleMinutes = DEFAULT_UNLOAD_AFTER_IDLE_MINUTES;
    private lifecycle?: ModelLifecycle;
    // Armed only while the station is OFF air: when a synthesis ends off air, and when the station
    // stands down with this plugin holding a model. Cleared the moment the next synthesis starts or
    // the station comes back on. On air the model is kept however long the station goes between
    // breaks, because a quiet spell of several records outlasts any idle window and the break after
    // it would pay for a cold start. `unref()`'d because a station with nothing left to say should
    // not be kept alive by its own housekeeping.
    private idleTimer?: ReturnType<typeof setTimeout>;
    // What the host last said about the air. Off until it says otherwise, as `host.air` is.
    private onAir = false;
    // Whether this instance has a model it asked for and has not yet let go of, so standing down
    // never unloads a model this plugin did not load: the disposer's rule, applied to the timer.
    private holding = false;
    // The load in flight, shared by whoever asks while it runs. A warm-up on the station coming on
    // air and the first break's own check could otherwise both ask the server to load, and a second
    // `/restart_server` hot-swaps the engine under the first.
    private loading?: Promise<ModelInfo>;
    // Set by the disposer, so a warm-up that finishes after this instance is gone arms nothing.
    private disposed = false;

    protected async onLoad(): Promise<void> {
        const config = await this.host.config.get();
        this.baseUrl = configBaseUrl(config.baseUrl);
        this.format = isResponseFormat(config.format) ? config.format : DEFAULT_FORMAT;
        this.defaultVoice = configString(config.defaultVoice) ?? DEFAULT_VOICE;
        // An empty table means the shipped map, exactly as an absent one does. See the same line in
        // the other speech plugin for why never-opened is not a state the console can keep a station
        // in, and for the row on THIS engine that proved it.
        this.voices = shippedUnlessMapped(config[VOICES_FIELD]);
        this.unloadAfterRender = configFlag(config.unloadAfterRender, false);
        this.unloadAfterIdleMinutes = minutesOrDefault(config.unloadAfterIdleMinutes);
        this.apiKey = await this.host.secrets.get('apiKey');
        this.onAir = this.host.air.isOn();

        this.lifecycle =
            this.baseUrl.length === 0
                ? undefined
                : new ModelLifecycle({
                      baseUrl: this.baseUrl,
                      fetch: (url, init) => this.host.fetch(url, init),
                      headers: () => this.authHeaders(),
                      logger: this.host.logger,
                  });

        // A model this plugin asked for is a model this plugin should put back. Registered rather
        // than left to the render path, because an operator reloading the plugin, or the API
        // shutting down mid-hour, is exactly when a held card is least excusable — and it is a
        // no-op on a station that never turned the setting on.
        this.register(async () => {
            this.disposed = true;
            this.clearIdleTimer();
            if (this.unloadAfterRender) await this.lifecycle?.unload();
        });
        // Registered after the disposer above, so it runs FIRST on the way out: nothing arms a timer
        // between that one clearing it and the instance being gone.
        this.register(this.host.air.onChange(on => this.airChanged(on)));

        this.host.logger.info('chatterbox ready', {
            baseUrl: this.baseUrl,
            format: this.format,
            voices: Object.keys(this.voices).length,
            unloadAfterRender: this.unloadAfterRender,
            unloadAfterIdleMinutes: this.unloadAfterIdleMinutes,
            onAir: this.onAir,
        });
    }

    /**
     * Whether the server is there, as an ANSWER rather than as a throw.
     *
     * The catch carries the argument `plugins/kokoro` states in full: `probe` reads `ok` and
     * records a rejection as a failed call, so three presses of Test connection against a server
     * that is not up quarantined the plugin and took the station's voice with it. This engine is
     * the one where that hurt most, since it is the one an operator most often has switched off:
     * the model sits on a graphics card, and `unloadAfterRender` exists because of it.
     */
    async testConnection(): Promise<PluginConnectionResult> {
        if (this.baseUrl.length === 0) return { ok: false, message: 'No server URL set.' };

        let response: Response;
        try {
            response = await this.host.fetch(`${this.baseUrl}/audio/voices`, { headers: this.authHeaders(), timeoutMs: PROBE_TIMEOUT_MS });
        } catch (error) {
            return { ok: false, message: `Could not reach ${this.baseUrl}: ${errorText(error)}` };
        }

        if (!response.ok) return { ok: false, message: `Server answered HTTP ${response.status}.` };

        const body = await tryJsonBody<{ voices?: unknown[] }>(response);
        const count = Array.isArray(body?.voices) ? body.voices.length : undefined;

        // WHICH model is resident is worth reporting here and nowhere else, and this is the only
        // place it can be: the settings form is drawn from a static manifest, so the field that
        // used to sit where the note now sits could never have shown it. It is also the one
        // question about this engine an operator cannot answer by looking, and a "connected but
        // holding nothing" server is about to make the next break pay for a load.
        const info = await this.lifecycle?.info();
        const voices = count === undefined ? '' : ` ${count} voices available.`;
        return { ok: true, message: `Connected.${voices} ${describeModel(info)}` };
    }

    /**
     * The station's own voice names, as the console lists them.
     *
     * These are the ids the host may pass back, so this reports the operator's
     * MAPPINGS rather than every clip the server holds: a voice the station has
     * never named is not something it can ask for.
     */
    async listVoices(): Promise<SpeechVoice[]> {
        const mapped = Object.entries(this.voices).map(([id, mapping]) => ({
            id,
            label: id,
            description: describe(mapping),
            spec: specOf(mapping),
        }));

        const fallback: VoiceMapping = { engine: this.defaultVoice };
        return [{ id: '', label: 'Default', description: describe(fallback), spec: specOf(fallback) }, ...mapped];
    }

    /**
     * Which performance cues this server can do, right now.
     *
     * The intersection of the station's four with what the LOADED model names, which is the only
     * honest answer: this engine's tags belong to the model rather than to the build, so the same
     * server answers differently after `/restart_server` swaps one in. A manifest flag would have
     * been wrong on exactly the station that switched models, and wrong in the direction where the
     * engine reads the word "laugh" out loud.
     *
     * The engine's vocabulary is wider than the station's — it also offers a `shush`, which the
     * station does not name because shushing is aimed AT somebody in the room — so this narrows
     * rather than translates. The station's own list grew to meet most of the rest of it: a caller
     * on a phone-in clears their throat, and which speaker may use which is decided host-side. It happens that both spell a cue the
     * same way, which is why {@link speak} passes the text through untouched; a future engine that
     * spells them differently would rewrite them there and change nothing here.
     *
     * Answers empty rather than throwing, for the reason {@link fetchSupportedFormats} does: this is
     * asked on the path that WRITES a break, and a server that cannot be reached should cost the
     * station a plain script rather than the script.
     */
    async listCues(): Promise<readonly SpeechCue[]> {
        if (this.lifecycle === undefined) return [];

        const info = await this.lifecycle.info();
        if (info === undefined || !info.supportsCues) return [];

        const named = new Set(info.availableTags);
        return SPEECH_CUES.filter(cue => named.has(cue));
    }

    /**
     * Which deliveries this server can perform, right now: both, or none.
     *
     * {@link listCues}' mirror image, and on this engine literally so. A delivery is carried by the
     * expressiveness dials, which only the `original` and `multilingual` models read, and those are the
     * two that perform no cues. So a server holding `turbo` answers cues here and nothing for this, and
     * one holding either of the others answers the reverse. Both follow the model that is RESIDENT, so
     * a server that has let its model go after a while off air answers neither until the next break loads
     * one, which costs that one break an ordinary reading rather than anything worse.
     *
     * Answers empty rather than throwing, for the reason {@link listCues} does.
     */
    async listDeliveries(): Promise<readonly SpeechDelivery[]> {
        if (this.lifecycle === undefined) return [];

        return honoursExpressionDials(await this.lifecycle.info()) ? [...SPEECH_DELIVERIES] : [];
    }

    /**
     * The languages the loaded build speaks, which on this engine is a property of the MODEL: the
     * multilingual build lists its own, and the other two list English. Follows the resident model
     * for {@link listDeliveries}' reason, and answers empty when the server cannot be asked.
     */
    async listLanguages(): Promise<readonly string[]> {
        if (this.lifecycle === undefined) return [];

        return (await this.lifecycle.info())?.languages ?? [];
    }

    /**
     * What the settings form should offer, out of what the server actually has.
     *
     * The engine's predefined clips, for the voice table's engine cell and for
     * the default voice. `/get_predefined_voices` is preferred over the
     * OpenAI-shaped list because it carries a display name beside the filename,
     * and the filename is what the request needs while the name is what a person
     * is choosing between — so the option's VALUE is the file and its LABEL is
     * the name.
     *
     * And the response formats, which is the newer half and the one that is not a
     * convenience: the manifest's list is what this plugin can handle and the
     * server's is what it will encode, and a choice offered from the first alone
     * is a save that renders every break as a 422. See {@link fetchSupportedFormats}.
     *
     * The two are gathered INDEPENDENTLY. They are different endpoints and a build
     * that serves one and not the other is an ordinary state, so a form losing its
     * voices because the schema was not published — or the reverse — would be this
     * method inventing a failure neither upstream reported.
     *
     * Answers nothing rather than throwing when the server is unreachable: an
     * operator fixing a bad address needs the form.
     */
    async suggestConfigOptions(): Promise<Record<string, ConfigFieldOption[]>> {
        const host = this.host;

        if (this.baseUrl.length === 0) return {};

        const suggestions: Record<string, ConfigFieldOption[]> = {};

        const formats = await this.fetchSupportedFormats();
        if (formats.length > 0) suggestions.format = formats;

        let voices: ConfigFieldOption[] = [];
        try {
            voices = await this.fetchEngineVoices();
        } catch (error) {
            host.logger.debug('chatterbox could not suggest voices', { error: errorText(error) });
        }

        if (voices.length > 0) {
            suggestions[`${VOICES_FIELD}.${VOICE_ENGINE_COLUMN}`] = voices;
            suggestions.defaultVoice = voices;
        }

        return suggestions;
    }

    async speak(request: SpeechRequest): Promise<SpeechHandle> {
        if (this.baseUrl.length === 0 || this.lifecycle === undefined) {
            throw new PluginError('chatterbox has no server URL configured').withCode('config');
        }

        const text = request.text.trim();
        if (text.length === 0) throw new PluginError('chatterbox was asked to say nothing').withCode('config');

        // Held before the first await: a config save mid-synthesis reinitialises this instance, and
        // `this.host` read after that throws rather than logging. See the SDK's CLAUDE.md.
        const host = this.host;
        const lifecycle = this.lifecycle;

        // A synthesis starting is proof the quiet spell is over, whether or not the timer had
        // actually fired yet.
        this.clearIdleTimer();

        // Before anything else, because a previous render's unload may have emptied the server and
        // synthesis against an empty one is a 503 rather than a wait. Throws `unavailable`, which is
        // the code that keeps the segment's words on its row for the next pass. What it answers is
        // WHICH model proved resident, which decides whether the dials below are worth sending.
        const model = await this.ensureModel(lifecycle);
        this.holding = true;

        const format = isResponseFormat(request.format) ? request.format : this.format;
        // An audition names the clip itself (one just uploaded), and is read as the row it would become:
        // the server's own dials and pace, no fallback.
        const mapping = request.engineVoice === undefined ? this.resolveVoice(host, request.voice) : { engine: request.engineVoice.voice };
        const voice = mapping.engine;
        const sendDials = honoursExpressionDials(model);
        // The server's own defaults are only worth a request when a delivery has to be worked out from
        // a dial the row left blank; an ordinary line sends what the row set and nothing else.
        const delivery = sendDials ? request.delivery : undefined;
        const server = delivery !== undefined && needsServerDefaults(mapping) ? await lifecycle.generationDefaults() : undefined;
        const dials = sendDials ? dialsFor(mapping, delivery, server) : {};
        const language = languageFor(model, request.language);
        if (!sendDials && (Object.keys(dialsFor(mapping)).length > 0 || request.delivery !== undefined)) {
            host.logger.debug('chatterbox withheld the expressiveness dials, because the loaded model ignores them', {
                voice,
                model: model.type ?? model.className,
                ...(request.delivery === undefined ? {} : { delivery: request.delivery }),
            });
        }

        const response = await host.fetch(`${serverRootOf(this.baseUrl)}/tts`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', ...this.authHeaders() },
            body: JSON.stringify({
                text,
                // A predefined clip rather than an upload. `clone` takes a reference WAV the operator
                // has pushed to the server, which is a second way to name a voice and belongs with
                // the mapping table if it is ever wanted, not here.
                voice_mode: 'predefined',
                predefined_voice_id: voice,
                output_format: format,
                // The streaming arm ignores `output_format` and always answers WAV, and this plugin
                // hands the response body back either way, so the audio is already in flight without
                // it. Asking for it would trade the operator's chosen format for nothing.
                stream: false,
                // The operator's own column, under this endpoint's name for it. Measured on the
                // running server: 4.120s at 1.0 against 4.950s at 0.8, which is the same
                // post-synthesis stretch the OpenAI-shaped `speed` performed, with the same smearing.
                // Sent anyway, because `DEFAULT_VOICE_ROWS` no longer ships one and the field's help
                // now says what it costs, so a speed in the table is somebody asking for it.
                ...(mapping.speed === undefined ? {} : { speed_factor: mapping.speed }),
                // Only to the build that reads it, and only a code it lists. See `languageFor`.
                ...(language === undefined ? {} : { language }),
                // Only to a model that reads them. With no delivery that is what the row set and nothing
                // more, since an omitted dial takes the SERVER's configured default, which is the
                // operator's call. With one it is both dials, moved from that same baseline.
                ...dials,
            }),
            timeoutMs: SPEAK_TIMEOUT_MS,
        });

        if (!response.ok || response.body === null) {
            await response.body?.cancel().catch(() => {});
            // The card is held by a synthesis that never happened, so let it go here too.
            this.releaseModel();
            throw new PluginError(`chatterbox answered HTTP ${response.status} for voice "${voice}"`)
                .withCode(response.status === 401 || response.status === 403 ? 'auth' : 'upstream')
                .withUpstreamStatus(response.status);
        }

        host.logger.debug('chatterbox speaking', {
            voice,
            format,
            chars: text.length,
            ...(mapping.speed === undefined ? {} : { speed: mapping.speed }),
            ...(delivery === undefined ? {} : { delivery }),
            ...dials,
        });

        return {
            mime: RESPONSE_FORMATS[format],
            audio: whenFinished(
                response.body.pipeThrough(plausibleAudio({ engine: 'chatterbox', asked: `voice "${voice}"`, advice: 'check the model and voice' })),
                () => this.releaseModel(),
            ),
        };
    }

    /** Drop the model if the operator asked for that, and never let it cost the audio. */
    private releaseModel(): void {
        if (this.unloadAfterRender) {
            this.letGo();
            return;
        }

        // On air the model stays: the station will want it again, and how long until then is the
        // running order's business rather than something an idle window can guess.
        if (!this.onAir) this.armIdleTimer();
    }

    /**
     * The station went on or off air.
     *
     * On is a reason to keep the model, so any countdown stops and one is loaded ahead of the first
     * break ({@link warm}). Off starts a countdown, from this moment,
     * but only over a model this instance is holding: one it never loaded is not its to drop, and
     * with `unloadAfterRender` on there is nothing held to drop. A synthesis still running when the
     * station stands down rearms the same countdown as it ends, which is the same minutes from a
     * later start and never a shorter wait.
     */
    private airChanged(on: boolean): void {
        this.onAir = on;
        if (on) {
            this.clearIdleTimer();
            this.warm();
            return;
        }

        if (this.holding && !this.unloadAfterRender) this.armIdleTimer();
    }

    /**
     * Load the model ahead of the first break, because the station just came on air.
     *
     * The break after a listener arrives is usually the welcome, written and spoken at once, and
     * without this it is the one that waits out the load. Skipped when `unloadAfterRender` is on:
     * the operator has asked for the card to be free between breaks, and a model loaded now would sit
     * there until the first one. Only on the edge and never at load, deliberately: `onLoad` runs
     * inside the host's call to `init`, whose deadline a load would outlive, and a reinit in the
     * middle of a programme finds the model already resident anyway.
     *
     * A failure is logged and dropped. The first break checks again and throws `unavailable` if the
     * server still cannot load, which is the code that keeps its words for the next pass.
     */
    private warm(): void {
        const lifecycle = this.lifecycle;
        if (lifecycle === undefined || this.unloadAfterRender) return;

        // Captured here, where the host is still this instance's: the load ends long after.
        const logger = this.host.logger;
        void this.ensureModel(lifecycle).then(
            () => {
                if (this.disposed) return;
                this.holding = true;
                // The station stood down while the model was loading, when there was nothing held to
                // count down over. Start the countdown that edge would have started.
                if (!this.onAir) this.armIdleTimer();
            },
            (error: unknown) => {
                logger.warn('chatterbox could not load its model ahead of the first break; that break will try again', { error: errorText(error) });
            },
        );
    }

    /** Make sure the server has a model, joining a load already under way rather than starting a second. */
    private ensureModel(lifecycle: ModelLifecycle): Promise<ModelInfo> {
        if (this.loading !== undefined) return this.loading;

        const loading = lifecycle.ensureLoaded().finally(() => {
            if (this.loading === loading) this.loading = undefined;
        });
        this.loading = loading;
        return loading;
    }

    /**
     * Starts the countdown to letting the model go, from now: a synthesis that ended off air, or
     * the station standing down.
     *
     * Skipped when the minutes are `0`, which is the operator's "never". `unref()`'d so this timer
     * alone never keeps the process alive.
     */
    private armIdleTimer(): void {
        this.clearIdleTimer();
        if (this.unloadAfterIdleMinutes === 0) return;

        const timer = setTimeout(() => this.letGo(), this.unloadAfterIdleMinutes * 60_000);
        timer.unref?.();
        this.idleTimer = timer;
    }

    /** Ask the server to drop the model this instance was holding. Never throws: see `unload`. */
    private letGo(): void {
        this.holding = false;
        void this.lifecycle?.unload();
    }

    private clearIdleTimer(): void {
        if (this.idleTimer === undefined) return;
        clearTimeout(this.idleTimer);
        this.idleTimer = undefined;
    }

    /**
     * The response formats this server will actually encode to.
     *
     * **Read out of the server's own schema, because no endpoint answers the
     * question.** The full surface was checked: `/api/model-info` describes the
     * model, `/api/ui/initial-data` carries `audio_output.format` — which is the
     * server's own DEFAULT for what it writes to disk, not the set a request may
     * ask for — and neither `/v1/audio/voices` nor the model-management routes
     * come near it. The OpenAPI document is the only place the accepted values are
     * written down, and it is the same server writing them.
     *
     * The request schema is reached through the speech path's own `$ref` rather
     * than by its generated name, because the name is the upstream's Python class
     * and a rename there would silently take the narrowing off. It reads the path
     * `speak` actually posts to, which is the point of asking at all: a document
     * that describes one endpoint is no evidence about another, and the two here
     * genuinely differ (`response_format` on the OpenAI arm, `output_format` on
     * this one).
     *
     * Intersected with {@link RESPONSE_FORMATS}, which is the half the server never
     * reports — a format with no MIME cannot be stored, and `configSchema` would
     * refuse it anyway, so offering it would offer a save that fails.
     *
     * Answers empty for anything that goes wrong, including a server built with its
     * schema switched off. The manifest's own list stands in that case, which is
     * why it is kept honest rather than generous.
     */
    private async fetchSupportedFormats(): Promise<ConfigFieldOption[]> {
        const host = this.host;

        const root = serverRootOf(this.baseUrl);
        // Server-root-relative, which is what the document's keys are, and the same literal `speak`
        // builds its URL from.
        const speechPath = '/tts';

        try {
            const response = await host.fetch(`${root}/openapi.json`, { headers: this.authHeaders(), timeoutMs: PROBE_TIMEOUT_MS });
            if (!response.ok) {
                await response.body?.cancel().catch(() => {});
                return [];
            }

            const document = await tryJsonBody<OpenApiDocument>(response);
            const reference = document?.paths?.[speechPath]?.post?.requestBody?.content?.['application/json']?.schema?.$ref;
            const schemaName = typeof reference === 'string' ? reference.split('/').pop() : undefined;
            const declared = schemaName === undefined ? undefined : enumOf(document?.components?.schemas?.[schemaName]?.properties?.output_format);
            if (declared === undefined) return [];

            return declared.flatMap((entry: unknown) => (isResponseFormat(entry) ? [{ value: entry, label: entry }] : []));
        } catch (error) {
            host.logger.debug('chatterbox could not read the formats its server accepts', { error: errorText(error) });
            return [];
        }
    }

    /**
     * A clip, uploaded as a predefined voice: the kind every row of the voices table names.
     *
     * Offered whenever there is a server to send it to. Whether this build has the upload route is
     * found out by trying, and a build without it answers 404 with the route's name in the message,
     * which is the whole of what a second request asking first would have said.
     */
    async listVoiceMaking(): Promise<SpeechVoiceMaking[]> {
        return this.baseUrl.length === 0 ? [] : [{ label: 'Chatterbox', clips: { formats: [...CLIP_FORMATS] } }];
    }

    /**
     * Upload a clip as `<name>.<type>` in the server's predefined-voice directory.
     *
     * **The server keeps a file it already has**: an upload under a name it holds is skipped and still
     * reported as uploaded. So the name is checked first and an existing one refused, saying so,
     * rather than answering "made" for a voice that is still the old clip.
     */
    async makeVoice(draft: SpeechVoiceDraft): Promise<SpeechVoiceMade> {
        const host = this.host;

        if (this.baseUrl.length === 0) throw new PluginError('chatterbox has no server URL configured').withCode('config');
        if (draft.clip === undefined) throw new PluginError('chatterbox makes a voice from a clip, not a blend').withCode('unsupported');

        const type = clipTypeOf(draft.clip.filename);
        if (type === undefined) throw new PluginError(`chatterbox takes a ${CLIP_FORMATS.join(' or ')} clip`).withCode('unsupported');
        const filename = `${draft.name}.${type}`;

        // A list that cannot be read does not stop the upload, since the upload may well work; the
        // answer then says the check did not run, because a name the server held would be skipped.
        const held = await this.fetchEngineVoices().catch(() => undefined);
        if (held?.some(option => option.value.toLowerCase() === filename.toLowerCase())) {
            throw new PluginError(
                `the server already has ${filename} and keeps the one it has rather than replacing it: choose another name, or remove that file on the server first`,
            ).withCode('forbidden');
        }

        const form = multipartBody([
            { name: 'files', filename, bytes: draft.clip.bytes, contentType: draft.clip.mime || 'application/octet-stream' },
        ]);
        const response = await host.fetch(`${serverRootOf(this.baseUrl)}/upload_predefined_voice`, {
            method: 'POST',
            headers: { 'content-type': form.contentType, ...this.authHeaders() },
            body: form.body,
            timeoutMs: UPLOAD_TIMEOUT_MS,
        });

        const body = await tryJsonBody<{ uploaded_files?: unknown; errors?: unknown }>(response);
        const refusal = uploadRefusal(body?.errors);
        const uploaded = Array.isArray(body?.uploaded_files) && body.uploaded_files.includes(filename);
        if (!response.ok || refusal !== undefined || !uploaded) {
            // A 4xx is the server refusing THIS file (a clip it could not read), which is the operator's
            // to fix; anything else is the server, and says so.
            const reason = refusal ?? `HTTP ${response.status}`;
            throw new PluginError(`chatterbox did not take ${filename}: ${truncateUpstreamMessage(reason)}`)
                .withCode(response.status >= 400 && response.status < 500 ? 'forbidden' : 'upstream')
                .withUpstreamStatus(response.status);
        }

        host.logger.info('chatterbox took a new voice', { filename, bytes: draft.clip.bytes.length });
        return {
            voice: { voice: filename },
            ...(held === undefined
                ? { note: `The server's voice list could not be read first, so if it already had ${filename} it kept the clip it had.` }
                : {}),
        };
    }

    /** Every predefined clip this server holds, as a value and a name to show for it. */
    private async fetchEngineVoices(): Promise<ConfigFieldOption[]> {
        const host = this.host;

        const named = await host.fetch(`${serverRootOf(this.baseUrl)}/get_predefined_voices`, {
            headers: this.authHeaders(),
            timeoutMs: PROBE_TIMEOUT_MS,
        });

        if (named.ok) {
            const body = await tryJsonBody<unknown>(named);
            const options = Array.isArray(body)
                ? body.flatMap(entry => {
                      if (typeof entry !== 'object' || entry === null) return [];
                      const { filename, display_name: display } = entry as { filename?: unknown; display_name?: unknown };
                      if (typeof filename !== 'string' || filename.trim().length === 0) return [];
                      return [{ value: filename.trim(), label: typeof display === 'string' && display.length > 0 ? display : filename.trim() }];
                  })
                : [];
            if (options.length > 0) return options;
        } else {
            await named.body?.cancel().catch(() => {});
        }

        // The OpenAI-shaped list, for a build that does not serve the named one. Bare filenames, so
        // the label is the value.
        const response = await host.fetch(`${this.baseUrl}/audio/voices`, { headers: this.authHeaders(), timeoutMs: PROBE_TIMEOUT_MS });
        if (!response.ok) {
            await response.body?.cancel().catch(() => {});
            return [];
        }

        const body = await tryJsonBody<{ voices?: unknown }>(response);
        const listed = Array.isArray(body?.voices) ? body.voices : [];

        return listed.flatMap(entry => {
            if (typeof entry === 'string' && entry.trim().length > 0) return [{ value: entry.trim(), label: entry.trim() }];
            if (typeof entry !== 'object' || entry === null) return [];

            const id = (entry as { id?: unknown }).id;
            return typeof id === 'string' && id.trim().length > 0 ? [{ value: id.trim(), label: id.trim() }] : [];
        });
    }

    /**
     * A station voice name, as an engine voice.
     *
     * An unmapped name falls back rather than failing, and says so once: a
     * station that says the wrong thing in the wrong voice is recoverable, and
     * one that goes silent because a persona was renamed is not.
     *
     * Takes the host `speak` held, because it runs after that method's first await.
     */
    private resolveVoice(host: PluginHost, requested: string | undefined): VoiceMapping {
        if (requested === undefined || requested.length === 0) return { engine: this.defaultVoice };

        const mapped = this.voices[requested];
        if (mapped !== undefined) return mapped;

        host.logger.warn('no mapping for this voice; using the default', { voice: requested, using: this.defaultVoice });
        return { engine: this.defaultVoice };
    }

    private authHeaders(): Record<string, string> {
        return this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {};
    }
}

/**
 * As much of an OpenAPI document as this plugin reads, and no more.
 *
 * Every level optional and nothing asserted: a schema document is a third party's
 * output, so the only safe shape for it is one where every step down is allowed to
 * be missing and the answer to a missing step is "no suggestion".
 */
interface OpenApiDocument {
    paths?: Record<string, { post?: { requestBody?: { content?: Record<string, { schema?: { $ref?: unknown } }> } } }>;
    components?: { schemas?: Record<string, { properties?: Record<string, JsonSchemaProperty | undefined> }> };
}

/** One property of a request schema, as much of it as {@link enumOf} walks. */
interface JsonSchemaProperty {
    enum?: unknown;
    anyOf?: readonly JsonSchemaProperty[];
}

/**
 * A property's allowed values, whether or not it is wrapped in a nullable union.
 *
 * The wrapper is why this is a function rather than a property read. An optional field on this
 * server's native schema is generated as `anyOf: [{enum: [...]}, {type: 'null'}]`, where the OpenAI
 * arm's equivalent is a bare `enum` — so the reader that worked against one answers `undefined`
 * against the other, and the failure is silent in the worst way: the form falls back to the
 * manifest's own list, which is a superset, and the operator saves a format the server refuses.
 *
 * One level of `anyOf` and no deeper, because that is the shape a nullable field generates and
 * chasing an arbitrary schema graph here would be building a validator for one dropdown.
 */
const enumOf = (property: JsonSchemaProperty | undefined): unknown[] | undefined => {
    if (property === undefined) return undefined;
    if (Array.isArray(property.enum)) return property.enum;

    for (const branch of property.anyOf ?? []) {
        if (Array.isArray(branch.enum)) return branch.enum;
    }

    return undefined;
};

/** The clip types the server's upload route takes. */
const CLIP_FORMATS = ['wav', 'mp3'] as const;

/**
 * How long an upload may take. The invocation's own deadline caps it anyway, and the server writes the
 * file and reads it back to check it before answering.
 */
const UPLOAD_TIMEOUT_MS = 55_000;

/** A clip's type off its filename, or `undefined` for one the server would refuse. */
const clipTypeOf = (filename: string): (typeof CLIP_FORMATS)[number] | undefined => {
    const type = filename.split('.').pop()?.toLowerCase();
    return CLIP_FORMATS.find(format => format === type && filename.includes('.'));
};

/** The server's first complaint about an upload, out of its `errors` list, or `undefined`. */
const uploadRefusal = (errors: unknown): string | undefined => {
    if (!Array.isArray(errors) || errors.length === 0) return undefined;
    const first = errors[0] as { error?: unknown } | null;
    return typeof first?.error === 'string' && first.error.length > 0 ? first.error : 'the server refused the file';
};

/** The lifecycle module owns this rule; repeated here for the one call that is not its own. */
const serverRootOf = (baseUrl: string): string => baseUrl.replace(/\/+$/, '').replace(/\/v\d+$/, '');

const isResponseFormat = (value: unknown): value is ResponseFormat => typeof value === 'string' && Object.hasOwn(RESPONSE_FORMATS, value);

/**
 * Minutes of idle time before the model is let go, defaulting on anything that is not a sane number.
 *
 * `0` is a real answer ("never") rather than a bad value, so it is the only number let through
 * unchanged below the default; a negative number or anything that does not parse falls back the same
 * way `configFlag` falls back on a boolean field, and for the same reason: a row hand-edited in psql should
 * not turn into a station holding a GPU it never lets go.
 *
 * `undefined` and a blank or whitespace-only string are checked before the conversion rather than
 * after, because `Number('')` is `0`: a cleared field would otherwise read as the explicit "never"
 * above rather than as nothing having been set, and the model would stay resident forever.
 */
const minutesOrDefault = (value: unknown): number => {
    if (value === undefined) return DEFAULT_UNLOAD_AFTER_IDLE_MINUTES;
    if (typeof value === 'string' && value.trim().length === 0) return DEFAULT_UNLOAD_AFTER_IDLE_MINUTES;

    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : DEFAULT_UNLOAD_AFTER_IDLE_MINUTES;
};

/** What a mapping sounds like, for the console's list. Each tuning is only worth saying when set. */
const describe = (mapping: VoiceMapping): string =>
    [
        `${mapping.engine} on this server`,
        ...(mapping.speed === undefined ? [] : [`at ${mapping.speed}x`]),
        ...(mapping.exaggeration === undefined ? [] : [`exaggeration ${mapping.exaggeration}`]),
        ...(mapping.cfgWeight === undefined ? [] : [`CFG weight ${mapping.cfgWeight}`]),
    ].join(', ');

/**
 * The token the host keys a cached voice preview on. Opaque to it; see `SpeechVoice.spec`.
 *
 * Every tuning that changes the rendering is in it, and each is appended only when set, so a mapping
 * that sets none keys exactly as it did before the dials existed and its cached preview stays a hit.
 */
const specOf = (mapping: VoiceMapping): string =>
    [
        mapping.engine,
        mapping.speed === undefined ? '' : `@${mapping.speed}`,
        mapping.exaggeration === undefined ? '' : `e${mapping.exaggeration}`,
        mapping.cfgWeight === undefined ? '' : `c${mapping.cfgWeight}`,
    ].join('');

/**
 * The model half of the connection message.
 *
 * Three outcomes rather than two, because a server that would not answer is not a
 * server holding nothing: telling an operator "no model is loaded" about a readout
 * that never came back is a confident sentence about the one thing they opened this
 * dialog to find out. The class name is preferred over the type because it is the
 * more specific of the two names the server offers, and the device is worth a
 * clause on its own — a model that quietly landed on the CPU is every break late.
 */
const describeModel = (info: ModelInfo | undefined): string => {
    if (info === undefined) return 'It would not say what model it is holding.';
    if (!info.loaded) return 'No model is loaded; the next break will load one.';

    const named = info.className ?? info.type;
    const running = info.device === undefined ? '' : ` on ${info.device}`;
    const loaded = named === undefined ? `A model is loaded${running}.` : `Loaded: ${named}${running}.`;
    const reads = whatItReads(info);
    return reads === undefined ? loaded : `${loaded} ${reads}`;
};

/**
 * Which of the two expressive routes the loaded model takes, as a sentence, or nothing if it will not say.
 *
 * The operator's one place to learn that a dial they set is doing nothing, and why. The cue half is
 * the rule `listCues` uses and the dial half is the rule `speak` uses, so this cannot describe a
 * model differently from how it is treated.
 */
const whatItReads = (info: ModelInfo): string | undefined => {
    if (honoursExpressionDials(info)) return 'It reads the exaggeration and CFG weight dials and performs no laughs or sighs.';
    if (info.supportsCues && info.availableTags.length > 0) return 'It performs laughs and sighs and ignores the exaggeration and CFG weight dials.';
    return undefined;
};
