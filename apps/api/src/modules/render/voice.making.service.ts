import { randomUUID } from 'node:crypto';
import { Injectable } from 'injectkit';
import { httpError } from '@maroonedsoftware/errors';
import { Logger } from '@maroonedsoftware/logger';
import { isMultipartFieldData, type MultipartBody, type MultipartData } from '@maroonedsoftware/multipart';
import {
    isMultipartContentType,
    isPluginError,
    isSpeechVoiceName,
    type SpeechVoiceDraft,
    type SpeechVoiceMade,
    type SpeechVoiceMaking,
} from '@deadair/plugin-sdk';
import type { SpeechPlugin } from '#modules/plugins/plugin.capabilities.js';
import { errorText } from '#modules/shared/error.text.js';
import { SEGMENT_CONTENT_TYPES } from './segment.store.js';
import { SpeechService } from './speech.service.js';
import { SAMPLE_TEXT, VoiceSampleStore } from './voice.sample.store.js';
import type { VoiceAuditionRequest, VoiceBlendRequest, VoiceMade, VoiceMaking, VoiceMakingEngine } from './types/render.types.js';

/**
 * The largest file a voice can be made from.
 *
 * The figure the speech server this was first built against refuses above, and generous for anything
 * a voice is made of: a usable reference clip is 5 to 20 seconds, under 6 MB even as 48 kHz stereo
 * at 24 bits, and a Kokoro voicepack is about half a megabyte.
 */
export const MAX_VOICE_CLIP_BYTES = 25 * 1024 * 1024;

/**
 * How long an audition may wait for the engine. The sample route's figure, for its reason: somebody
 * is waiting, and an audition queues behind every break the station is about to air.
 */
const AUDITION_QUEUE_MS = 10_000;

/** An audition answered as the route hands it over. */
export interface AuditionAudio {
    contentType: (typeof SEGMENT_CONTENT_TYPES)[keyof typeof SEGMENT_CONTENT_TYPES];
    body: Buffer;
}

/**
 * Making a voice on a speech server from the console, and hearing it before anybody maps it.
 *
 * ## The station never writes the plugin's voices table
 *
 * What gets made here is a voice on the SERVER, and what comes back is what to type into a row of the
 * plugin's own voices table. The row stays the operator's to write in that plugin's settings, because
 * the table is the plugin's encoding and the host has never read it: a host that wrote one would be
 * the first thing on this side of the fence to know a column name.
 *
 * ## Checked here, then asked of the plugin
 *
 * The engine, and whether it makes this kind of voice, are checked against what the plugin offered
 * a moment ago, and so is the file's type, so a plugin is only ever asked for something it said it
 * could do. The name is checked against the strictest rule any server keeps, for the same reason a
 * board name is: a server makes a file of it.
 */
@Injectable()
export class VoiceMakingService {
    constructor(
        private readonly speech: SpeechService,
        private readonly samples: VoiceSampleStore,
        private readonly logger: Logger,
    ) {}

    /** Every speech plugin that can make a voice, and what each one's server can make right now. */
    async list(): Promise<VoiceMaking> {
        const speaking = this.speech.speaker()?.record.id;
        const plugins = await Promise.all(
            this.speech.voiceMakers().map(async plugin => ({
                pluginId: plugin.record.id,
                name: plugin.manifest.name,
                speaking: plugin.record.id === speaking,
                engines: (await this.speech.voiceMaking(plugin)).map(toEngine),
            })),
        );

        return { plugins };
    }

    /**
     * A voice made from a file the operator uploaded.
     *
     * @throws 400 for a missing or unusable field, 404 for a plugin or engine that cannot make one, 413
     *   over {@link MAX_VOICE_CLIP_BYTES} (the parser's own answer), 415 for a type the engine did not
     *   list, and whatever {@link make} maps the plugin's refusal to.
     */
    async uploadClip(multipart: MultipartBody): Promise<VoiceMade> {
        let upload: { bytes: Buffer; filename: string; mimeType: string } | undefined;

        // Collected rather than streamed: the plugin hands the file on in one request, and the parser
        // bounds it at the ceiling before any of it is held.
        const fields = await multipart.parse(
            async (_field, stream, filename, _encoding, mimeType) => {
                const chunks: Buffer[] = [];
                for await (const chunk of stream) chunks.push(chunk as Buffer);

                upload = { bytes: Buffer.concat(chunks), filename, mimeType };
            },
            { files: 1, fileSize: MAX_VOICE_CLIP_BYTES, fields: 8 },
        );

        if (upload === undefined || upload.bytes.length === 0) throw httpError(400).withDetails({ message: 'that upload carried no file' });

        const pluginId = readField(fields, 'pluginId') ?? '';
        const engine = readField(fields, 'engine');
        const { plugin, offer } = await this.offerFor(pluginId, engine);
        if (offer.clips === undefined) throw httpError(404).withDetails({ message: `${offerName(offer)} makes no voice from a file` });

        const type = extensionOf(upload.filename);
        if (type === undefined || !offer.clips.formats.map(format => format.toLowerCase()).includes(type)) {
            throw httpError(415).withDetails({
                message: `${offerName(offer)} makes a voice from ${offer.clips.formats.join(', ')}, and that file is none of them`,
            });
        }

        // Both plugins that take a file write its type into a header of the form they send on, and the
        // form's own refusal would reach the operator as the speech server failing.
        if (!isMultipartContentType(upload.mimeType)) {
            throw httpError(400).withDetails({ message: "that file's content type carries a line break or another control character" });
        }

        const label = readField(fields, 'label')?.trim();
        const transcript = readField(fields, 'transcript')?.trim();
        return await this.make(plugin, {
            ...engineOf(engine),
            name: checkedName(readField(fields, 'name')),
            ...(label ? { label } : {}),
            ...(transcript ? { transcript } : {}),
            clip: { filename: upload.filename, mime: upload.mimeType, bytes: new Uint8Array(upload.bytes) },
        });
    }

    /**
     * A voice blended from voices the engine already has.
     *
     * Every part has to be one the engine offered, which is what keeps a typo from becoming a voice the
     * server refuses at every line rather than here, once.
     */
    async blend(request: VoiceBlendRequest): Promise<VoiceMade> {
        const { plugin, offer } = await this.offerFor(request.pluginId, request.engine);
        if (offer.blends === undefined) throw httpError(404).withDetails({ message: `${offerName(offer)} cannot blend voices` });

        const known = new Set(offer.blends.voices);
        const unknown = request.parts.map(part => part.voice.trim()).filter(voice => !known.has(voice));
        if (unknown.length > 0) throw httpError(400).withDetails({ message: `${offerName(offer)} has no voice called ${unknown.join(', ')}` });

        return await this.make(plugin, {
            ...engineOf(request.engine),
            name: checkedName(request.name),
            ...(request.label === undefined ? {} : { label: request.label }),
            blend: request.parts.map(part => ({ voice: part.voice.trim(), weight: part.weight })),
        });
    }

    /**
     * A line spoken in an engine voice no station voice names yet.
     *
     * Rendered fresh every time and removed once read. A cache keyed on the engine voice would play
     * back the old audio after the server re-made a voice under the same name, which is exactly what
     * somebody re-recording a clip does next; and a blend whose weights are being nudged is a new
     * question every time anyway.
     *
     * Only a plugin that makes voices is asked, because only those read `engineVoice`: any other
     * would ignore it and speak its default, which the operator would take for the voice they made.
     * And the speak is `unaccounted`, because an engine voice nobody maps yet is the likeliest thing
     * on the station to be mistyped, and the plugin refusing it is the one speaking every break.
     *
     * @throws 404 for a plugin that cannot make voices, 503 when the engine is busy, 400 when the
     * plugin refused the voice, 502 when its server failed.
     */
    async audition(request: VoiceAuditionRequest): Promise<AuditionAudio> {
        const plugin = this.speech.voiceMakers().find(candidate => candidate.record.id === request.pluginId);
        if (plugin === undefined)
            throw httpError(404).withDetails({ message: `no running speech plugin called "${request.pluginId}" can make a voice` });

        const key = this.samples.keyFor(plugin.record.id, `audition:${randomUUID()}`);
        let ext: keyof typeof SEGMENT_CONTENT_TYPES;
        try {
            ext = await this.speech.speakAs(
                plugin,
                key,
                this.samples,
                { text: request.text ?? SAMPLE_TEXT, engineVoice: { ...engineOf(request.voice.engine), voice: request.voice.voice } },
                { maxWaitMs: AUDITION_QUEUE_MS, priority: 'preview', unaccounted: true },
            );
        } catch (error) {
            const message = errorText(error);
            this.logger.warn('render: could not audition a voice', { plugin: plugin.record.id, voice: request.voice.voice, error: message });
            throw httpError(statusOfAudition(error)).withDetails({ message });
        }

        const body = await this.samples.read(key, ext);
        await this.samples.remove(key, ext).catch(() => false);
        if (body === undefined) throw httpError(502).withDetails({ message: 'the audition was rendered and then could not be read back' });

        return { contentType: SEGMENT_CONTENT_TYPES[ext], body };
    }

    /** The plugin, and what it offered for this engine, or a 404 saying which half is missing. */
    private async offerFor(pluginId: string, engine: string | undefined): Promise<{ plugin: SpeechPlugin; offer: SpeechVoiceMaking }> {
        const plugin = this.speech.voiceMakers().find(candidate => candidate.record.id === pluginId);
        if (plugin === undefined) throw httpError(404).withDetails({ message: `no running speech plugin called "${pluginId}" can make a voice` });

        const offer = (await this.speech.voiceMaking(plugin)).find(candidate => candidate.engine === (engine === '' ? undefined : engine));
        if (offer === undefined) {
            throw httpError(404).withDetails({
                message:
                    engine === undefined ? `${pluginId} cannot make a voice right now` : `${pluginId} cannot make a voice on "${engine}" right now`,
            });
        }

        return { plugin, offer };
    }

    /**
     * Ask the plugin, and turn its refusal into an answer the console can show.
     *
     * The plugin's own sentence is the message, since it is the server's reason (a clip too short, a
     * credential missing). A refusal about this request is a 400; an engine that could not be reached
     * or answered nonsense is a 502, which says the trouble is the server rather than the file.
     */
    private async make(plugin: SpeechPlugin, draft: SpeechVoiceDraft): Promise<VoiceMade> {
        let made: SpeechVoiceMade;
        try {
            made = await this.speech.makeVoice(plugin, draft);
        } catch (error) {
            const message = errorText(error);
            this.logger.warn('render: could not make a voice', { plugin: plugin.record.id, name: draft.name, error: message });
            const refused = isPluginError(error) && REFUSAL_CODES.has(error.code);
            throw httpError(refused ? 400 : 502).withDetails({ message });
        }

        this.logger.info('render: made a voice', { plugin: plugin.record.id, engine: made.voice.engine, voice: made.voice.voice });
        return {
            pluginId: plugin.record.id,
            voice: { ...engineOf(made.voice.engine), voice: made.voice.voice },
            ...(made.note === undefined ? {} : { note: made.note }),
        };
    }
}

/**
 * Plugin error codes that mean "not this request", as opposed to "not this server".
 *
 * `auth` is the plugin's credential to ITS server (a missing management token), never the operator's
 * session, which is why it is a 400 and not a 401 the console would read as being signed out. And
 * `not_found` is usually a voice or an engine the request named; a server missing the route itself
 * lands here too, and the plugin's message says which.
 */
const REFUSAL_CODES: ReadonlySet<string> = new Set(['config', 'auth', 'forbidden', 'not_found', 'unsupported']);

/** What a failed audition answers: the engine busy, the voice refused, or the server failing. */
function statusOfAudition(error: unknown): 400 | 502 | 503 {
    if (!isPluginError(error)) return 502;
    if (error.code === 'unavailable') return 503;
    return REFUSAL_CODES.has(error.code) ? 400 : 502;
}

/** An offer as the contract shapes it. */
const toEngine = (offer: SpeechVoiceMaking): VoiceMakingEngine => ({
    ...engineOf(offer.engine),
    label: offer.label,
    ...(offer.clips === undefined ? {} : { clips: { formats: [...offer.clips.formats] } }),
    ...(offer.blends === undefined ? {} : { blends: { voices: [...offer.blends.voices], named: offer.blends.named } }),
});

const offerName = (offer: SpeechVoiceMaking): string => offer.label;

/** An optional engine, dropped rather than carried as an empty string. */
const engineOf = (engine: string | undefined): { engine?: string } => (engine === undefined || engine === '' ? {} : { engine });

/** The name to keep a voice under, or a 400 saying what a name may be. */
function checkedName(name: string | undefined): string {
    const trimmed = name?.trim() ?? '';
    if (!isSpeechVoiceName(trimmed)) {
        throw httpError(400).withDetails({
            message: 'a voice name is letters, digits, - and _, starting with a letter or digit, at most 64 characters',
        });
    }
    return trimmed;
}

/** A filename's type as a bare lowercase extension, or `undefined` when it has none. */
function extensionOf(filename: string): string | undefined {
    const dot = filename.lastIndexOf('.');
    return dot <= 0 || dot === filename.length - 1 ? undefined : filename.slice(dot + 1).toLowerCase();
}

/** One form field's value, blank read as absent. `render.service.ts`'s rule, for the same reason. */
function readField(fields: Map<string, MultipartData | MultipartData[]>, key: string): string | undefined {
    const held = fields.get(key);
    const one = Array.isArray(held) ? held[0] : held;

    if (one === undefined || !isMultipartFieldData(one)) return undefined;

    return one.value.trim() === '' ? undefined : one.value;
}
