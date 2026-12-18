import {
    blendRecipe,
    configBaseUrl,
    configString,
    errorText,
    plausibleAudio,
    Plugin,
    PluginError,
    truncateUpstreamMessage,
    tryJsonBody,
    upstreamField,
    type ConfigFieldOption,
    type PluginConnectionResult,
    type PluginHost,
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
    DEFAULT_MODEL,
    DEFAULT_VOICE,
    PROBE_TIMEOUT_MS,
    RESPONSE_FORMATS,
    SPEAK_TIMEOUT_MS,
    kokoroManifest,
    shippedUnlessMapped,
    type ResponseFormat,
} from './kokoro.manifest.js';
import { VOICE_ENGINE_COLUMN, VOICES_FIELD, type VoiceMap, type VoiceMapping } from './kokoro.voices.js';

export { kokoroManifest };

/**
 * Text to speech through any OpenAI-compatible `/audio/speech`.
 *
 * Written against the bundled Kokoro container and deliberately not written
 * against Kokoro alone: the same three fields reach OpenAI's own endpoint, which
 * is the difference between an operator with a GPU and one without.
 *
 * ## Why the audio is a stream and not a return value
 *
 * `speak` starts the request and hands back its body, so a long script is bytes
 * in flight rather than a file held whole. The host reads it to the end or
 * cancels it, and either one reaches the socket without this plugin forwarding
 * anything: it is the engine's own response body, with a size check bolted on.
 */
export class KokoroPlugin extends Plugin implements SpeechPluginInstance {
    private baseUrl = '';
    private apiKey?: string;
    private model = DEFAULT_MODEL;
    private format: ResponseFormat = DEFAULT_FORMAT;
    private defaultVoice = DEFAULT_VOICE;
    private voices: VoiceMap = {};

    protected async onLoad(): Promise<void> {
        const config = await this.host.config.get();
        this.baseUrl = configBaseUrl(config.baseUrl);
        this.model = configString(config.model) ?? DEFAULT_MODEL;
        this.format = isResponseFormat(config.format) ? config.format : DEFAULT_FORMAT;
        this.defaultVoice = configString(config.defaultVoice) ?? DEFAULT_VOICE;
        // An EMPTY table means the shipped map, exactly as an absent one does. This read `?? ` for
        // as long as it existed, on the argument that a station clearing the box wants one voice
        // where a station clearing its break phrasings would want the station's own back — a real
        // distinction the console cannot express: it submits every declared field on
        // every save, so a `list` nobody has touched is stored as "[]" the moment an operator
        // changes the server URL beside it. Never-opened was therefore the only way to keep the
        // rows and an ordinary save the way to lose them, silently. Measured on this station: a
        // chatterbox row holding `"voices":"[]"` collapsed nineteen characters onto one voice.
        this.voices = shippedUnlessMapped(config[VOICES_FIELD]);
        this.apiKey = await this.host.secrets.get('apiKey');

        this.host.logger.info('kokoro ready', {
            baseUrl: this.baseUrl,
            model: this.model,
            format: this.format,
            voices: Object.keys(this.voices).length,
        });
    }

    /**
     * Whether the server is there, as an ANSWER rather than as a throw.
     *
     * The catch is the whole of this method's contract with the host: `probe` reads `ok`, and a
     * rejection is recorded as a failed call instead — so three presses of Test connection against
     * an engine that is not running quarantined the plugin, the render path stopped considering it
     * for being quarantined, and the station lost the voice it still had a perfectly good address
     * for. `PluginInvoker.probe` says as much about `ok: false` ("counting it as a failure would let
     * three presses of a test button quarantine a plugin the station was still using") and had
     * simply never been told that this plugin's probe could throw at all.
     *
     * The address is in the message because it is the field the operator has to fix, and the one
     * the host's own error does not carry: it names the HOSTNAME, and the mistake this engine
     * actually invites is a port or a scope — `http://kokoro:8880/v1` from inside compose against
     * `http://localhost:8880/v1` from a `pnpm dev` on the host.
     *
     * A 404 is not yet an answer, because `/audio/voices` is Kokoro's own addition and neither
     * OpenAI nor Ollama has it. This same call is what lifts a quarantine, so reading that 404 as a
     * dead server would leave a plugin that speaks perfectly well quarantined until somebody
     * reinitialized it. `/models` is the question every such server can answer.
     */
    async testConnection(): Promise<PluginConnectionResult> {
        const host = this.host;

        if (this.baseUrl.length === 0) return { ok: false, message: 'No server URL set.' };

        let response: Response;
        try {
            response = await host.fetch(`${this.baseUrl}/audio/voices`, { headers: this.authHeaders(), timeoutMs: PROBE_TIMEOUT_MS });
        } catch (error) {
            return { ok: false, message: `Could not reach ${this.baseUrl}: ${errorText(error)}` };
        }

        if (!response.ok) {
            await response.body?.cancel().catch(() => {});
            const fromModels = response.status === 404 ? await this.connectionFromModels(host) : undefined;
            return fromModels ?? { ok: false, message: `Server answered HTTP ${response.status}.` };
        }

        // Reported rather than validated against: the operator's own mappings are
        // what matter, and a server whose voice list is shaped differently is
        // still a server that speaks.
        const body = await tryJsonBody<{ voices?: unknown[] }>(response);
        const count = Array.isArray(body?.voices) ? body.voices.length : undefined;
        return { ok: true, message: count === undefined ? 'Connected.' : `Connected. ${count} voices available.` };
    }

    /**
     * The same answer from a server with no voice list, or `undefined` when `/models` is no help.
     *
     * A list in the OpenAI shape is what makes this a speech server rather than any web page that
     * answers 200. A model it does not list is reported rather than refused, on the rule
     * `testConnection` already follows: the server may take a name it does not list (Kokoro's `tts-1`
     * is one), and an `ok: false` here would keep a working plugin in quarantine. The `:latest` is
     * Ollama's: it lists `phonon:latest` for a model the operator pulled as `phonon`.
     */
    private async connectionFromModels(host: PluginHost): Promise<PluginConnectionResult | undefined> {
        let models: string[] | undefined;
        try {
            const response = await host.fetch(`${this.baseUrl}/models`, { headers: this.authHeaders(), timeoutMs: PROBE_TIMEOUT_MS });
            if (!response.ok) {
                await response.body?.cancel().catch(() => {});
                return undefined;
            }
            const body = await tryJsonBody<{ data?: unknown }>(response);
            models = Array.isArray(body?.data) ? entryIds(body.data) : undefined;
        } catch {
            return undefined;
        }

        if (models === undefined) return undefined;
        if (!models.includes(this.model) && !models.includes(`${this.model}:latest`)) {
            return { ok: true, message: `Connected, but this server does not list the model "${this.model}".` };
        }

        const voices = await this.fetchOllamaVoices(host).catch(() => []);
        return { ok: true, message: voices.length === 0 ? 'Connected.' : `Connected. ${voices.length} voices available.` };
    }

    /**
     * The station's own voice names, as the console lists them.
     *
     * These are the ids the host may pass back, so this reports the mappings
     * rather than everything the engine can do: a voice Kokoro has and the
     * operator never named is not something the station can ask for. The engine
     * voice is the label, because when choosing between them that is the part
     * that differs.
     */
    async listVoices(): Promise<SpeechVoice[]> {
        const mapped = Object.entries(this.voices).map(([id, mapping]) => ({
            id,
            label: id,
            description: describe(mapping),
            spec: specOf(mapping),
        }));

        // Always offer the fallback, under its own name, so a station with no
        // mappings at all still has something to preview and choose.
        const fallback: VoiceMapping = { engine: this.defaultVoice };
        return [{ id: '', label: 'Default', description: describe(fallback), spec: specOf(fallback) }, ...mapped];
    }

    /**
     * What the settings form should offer, out of what the server actually has.
     *
     * This is what makes the form fillable, and the measurement behind it is
     * blunt: 68 voicepacks on the bundled server, and a station whose map held
     * the empty string, because filling it in required knowing `af_heart` by
     * heart. `testConnection` has always fetched this list and thrown it away
     * after counting it.
     *
     * Both fields get the same list and use it differently. The engine cell of
     * each voice row is free text WITH these as suggestions, because the server's
     * list is not the whole vocabulary — a blend expression names no single
     * voicepack and is a legal value — and the default voice is the same. The
     * column is addressed as `<field>.<column>`, which is how the host publishes
     * choices for one cell of a list rather than for the field.
     *
     * Answers nothing rather than throwing when the server is unreachable: an
     * operator fixing a bad address needs the form, and the refresh control is
     * right there.
     */
    async suggestConfigOptions(): Promise<Record<string, ConfigFieldOption[]>> {
        const host = this.host;

        if (this.baseUrl.length === 0) return {};

        let voices: string[];
        try {
            voices = await this.fetchEngineVoices();
        } catch (error) {
            host.logger.debug('kokoro could not suggest voices', { error: errorText(error) });
            return {};
        }

        if (voices.length === 0) return {};

        const options = voices.map(id => ({ value: id, label: id }));
        return { [`${VOICES_FIELD}.${VOICE_ENGINE_COLUMN}`]: options, defaultVoice: options };
    }

    /**
     * Blends, when this is Kokoro's own server: an expression of the voices it lists.
     *
     * Asked of `/audio/voices` alone, never of the Ollama fallback beside it, because the blend syntax
     * (`af_bella(2)+af_sky(1)`) is Kokoro-FastAPI's and an OpenAI or Ollama server reads it as a voice
     * it does not have. No clips: Kokoro-FastAPI takes no upload, and a voicepack it would load is a
     * pickle, so a route that dropped one into its directory would run whatever the uploader wrote.
     *
     * `named: false`, because nothing is stored: a blend here IS the expression, read at every line,
     * and the voices table holds it as written.
     */
    async listVoiceMaking(): Promise<SpeechVoiceMaking[]> {
        const host = this.host;

        if (this.baseUrl.length === 0) return [];

        try {
            const response = await host.fetch(`${this.baseUrl}/audio/voices`, { headers: this.authHeaders(), timeoutMs: PROBE_TIMEOUT_MS });
            if (!response.ok) {
                await response.body?.cancel().catch(() => {});
                return [];
            }
            const body = await tryJsonBody<{ voices?: unknown }>(response);
            const voices = Array.isArray(body?.voices) ? entryIds(body.voices) : [];
            return voices.length < 2 ? [] : [{ label: 'Kokoro', blends: { voices, named: false } }];
        } catch (error) {
            host.logger.debug('kokoro could not say what it can blend', { error: errorText(error) });
            return [];
        }
    }

    /**
     * A blend, as the expression the voices table holds. Nothing is sent to the server: the engine
     * reads the expression at every line, so there is nothing to store, and the audition is how an
     * operator hears it before putting it in a row.
     */
    async makeVoice(draft: SpeechVoiceDraft): Promise<SpeechVoiceMade> {
        if (draft.blend === undefined) throw new PluginError('kokoro makes no voice from a file').withCode('unsupported');

        const recipe = blendRecipe(draft.blend);
        if (recipe === undefined) throw new PluginError('kokoro was asked to blend no voices').withCode('config');

        return { voice: { voice: recipe }, note: 'Kokoro keeps a blend as the expression itself: put it in a row of the voices table as written.' };
    }

    /**
     * Every voice this server holds, by name.
     *
     * The bundled engine answers `{ voices: [{ id, name }] }` and other builds
     * have answered a bare array of strings, so both shapes are read and anything
     * else is no voices rather than a throw. Reported as ids, since that is what
     * goes in the request.
     */
    private async fetchEngineVoices(): Promise<string[]> {
        const host = this.host;

        const response = await host.fetch(`${this.baseUrl}/audio/voices`, { headers: this.authHeaders(), timeoutMs: PROBE_TIMEOUT_MS });
        if (!response.ok) {
            await response.body?.cancel().catch(() => {});
            return response.status === 404 ? await this.fetchOllamaVoices(host) : [];
        }

        const body = await tryJsonBody<{ voices?: unknown }>(response);
        return Array.isArray(body?.voices) ? entryIds(body.voices) : [];
    }

    /**
     * The voices of the configured model, as Ollama reports them.
     *
     * Ollama lists voices per MODEL, and only on its native `/api/show`, which sits beside `/v1`
     * rather than under it. An address that does not end in `/v1` has nowhere to look, and any other
     * server answers this with a failure, which is no voices.
     */
    private async fetchOllamaVoices(host: PluginHost): Promise<string[]> {
        if (!this.baseUrl.endsWith('/v1')) return [];

        const response = await host.fetch(`${this.baseUrl.slice(0, -'/v1'.length)}/api/show`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', ...this.authHeaders() },
            body: JSON.stringify({ model: this.model }),
            timeoutMs: PROBE_TIMEOUT_MS,
        });
        if (!response.ok) {
            await response.body?.cancel().catch(() => {});
            return [];
        }

        const body = await tryJsonBody<{ voices?: unknown }>(response);
        return Array.isArray(body?.voices) ? entryIds(body.voices) : [];
    }

    async speak(request: SpeechRequest): Promise<SpeechHandle> {
        const host = this.host;

        if (this.baseUrl.length === 0) {
            throw new PluginError('kokoro has no server URL configured').withCode('config');
        }

        const text = request.text.trim();
        if (text.length === 0) throw new PluginError('kokoro was asked to say nothing').withCode('config');

        const format = isResponseFormat(request.format) ? request.format : this.format;
        // An audition names the engine voice itself (a blend being built), and is read as the row it
        // would become: the engine's own pace, no fallback.
        const mapping = request.engineVoice === undefined ? this.resolveVoice(request.voice) : { engine: request.engineVoice.voice };
        const voice = mapping.engine;

        const endpoint = `${this.baseUrl}/audio/speech`;
        const response = await host.fetch(endpoint, {
            method: 'POST',
            headers: { 'content-type': 'application/json', ...this.authHeaders() },
            body: JSON.stringify({
                model: this.model,
                input: text,
                voice,
                response_format: format,
                // Omitted rather than sent as 1 when the operator set no speed. A request with no
                // `speed` is the plainest thing this can ask for, and it is what every voice asked
                // for before the column existed.
                ...(mapping.speed === undefined ? {} : { speed: mapping.speed }),
            }),
            timeoutMs: SPEAK_TIMEOUT_MS,
        });

        if (!response.ok || response.body === null) {
            // A refused request is the one error body worth reading, since it says which field was
            // refused. Anything else: nobody is going to read this, and an error body is small
            // enough that letting the socket go is the whole of the cleanup.
            const reason = REASON_STATUSES.has(response.status) ? await refusalReason(response) : undefined;
            if (reason === undefined) await response.body?.cancel().catch(() => {});
            throw new PluginError(
                `kokoro answered HTTP ${response.status} for voice "${voice}" at ${endpoint}${redirectNote(response)}${reason === undefined ? '' : `: ${reason}`}`,
            )
                .withCode(response.status === 401 || response.status === 403 ? 'auth' : 'upstream')
                .withUpstreamStatus(response.status);
        }

        host.logger.debug('kokoro speaking', {
            voice,
            format,
            chars: text.length,
            ...(mapping.speed === undefined ? {} : { speed: mapping.speed }),
        });

        return {
            mime: RESPONSE_FORMATS[format],
            audio: response.body.pipeThrough(plausibleAudio({ engine: 'kokoro', asked: `voice "${voice}"`, advice: 'check the model and voice' })),
        };
    }

    /**
     * A station voice name, as an engine voice.
     *
     * An unmapped name falls back rather than failing, and says so once: a
     * station that says the wrong thing in the wrong voice is recoverable, and
     * one that goes silent because a persona was renamed is not.
     */
    private resolveVoice(requested: string | undefined): VoiceMapping {
        if (requested === undefined || requested.length === 0) return { engine: this.defaultVoice };

        const mapped = this.voices[requested];
        if (mapped !== undefined) return mapped;

        this.host.logger.warn('no mapping for this voice; using the default', { voice: requested, using: this.defaultVoice });
        return { engine: this.defaultVoice };
    }

    private authHeaders(): Record<string, string> {
        return this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {};
    }
}

/**
 * Where a refused request actually ended up, when that was somewhere other than where it was sent.
 *
 * The address is in the refusal at all because it is the field the operator has to fix, and the
 * voice beside it is almost never the problem. Measured on this station: four rounds of quarantine
 * on `HTTP 405 for voice "am_echo"` against a server where that exact request answers 200, and the
 * 405 is only reachable two ways — a server URL pointing at the engine's `/web` page, or a redirect.
 * The host follows a 301, 302 or 303 by switching to GET and dropping the body, as fetch does, so
 * the engine sees `GET /audio/speech` and refuses the method. Nothing in the old message could tell
 * those two apart, so the redirect says so when there was one.
 */
const redirectNote = (response: Response): string =>
    response.redirected && response.url.length > 0
        ? `, after a redirect to ${response.url} (a redirect can turn the POST into a GET; set the server URL to the address that answers without one)`
        : '';

/**
 * The statuses a server answers when it understood the request and refused one of its fields.
 *
 * Ollama takes only `wav` and `pcm` and answers 400 to any other format, and to an unknown voice
 * with a list of the ones it has, so "for voice" alone would blame the voice for a wrong format.
 */
const REASON_STATUSES: ReadonlySet<number> = new Set([400, 404, 422]);

/** What the server said was wrong, in any of the shapes these servers use, or `undefined`. */
const refusalReason = async (response: Response): Promise<string | undefined> => {
    const body = await response.text().catch(() => undefined);
    const reason = upstreamField(body, parsed => {
        const { error, detail } = parsed as { error?: unknown; detail?: unknown };
        const found = error ?? detail;
        return typeof found === 'string' ? found : (found as { message?: unknown } | undefined)?.message;
    });
    return reason === undefined ? undefined : truncateUpstreamMessage(reason);
};

/** The ids out of a list of bare strings or `{ id }` objects. Anything else is skipped. */
const entryIds = (listed: readonly unknown[]): string[] =>
    listed.flatMap(entry => {
        if (typeof entry === 'string') return entry.trim().length > 0 ? [entry.trim()] : [];
        if (typeof entry !== 'object' || entry === null) return [];

        const id = (entry as { id?: unknown }).id;
        return typeof id === 'string' && id.trim().length > 0 ? [id.trim()] : [];
    });

const isResponseFormat = (value: unknown): value is ResponseFormat => typeof value === 'string' && Object.hasOwn(RESPONSE_FORMATS, value);

/** What a mapping sounds like, for the console's list. The speed is only worth saying when set. */
const describe = (mapping: VoiceMapping): string =>
    mapping.speed === undefined ? `${mapping.engine} on this server` : `${mapping.engine} on this server, at ${mapping.speed}x`;

/**
 * The token the host keys a cached voice preview on. See `SpeechVoice.spec`.
 *
 * Opaque to the host, so the only rule is that it change whenever the rendering
 * would: both halves of the mapping are in it, and a voice with no speed reads as
 * a different token from the same voice at 1x deliberately, because those are two
 * different requests.
 */
const specOf = (mapping: VoiceMapping): string => (mapping.speed === undefined ? mapping.engine : `${mapping.engine}@${mapping.speed}`);
