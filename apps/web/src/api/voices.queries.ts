import { queryOptions, useMutation, useQuery } from '@tanstack/react-query';
import type { EngineVoice, VoiceBlendRequest } from '@deadair/sdk';

import { sdk } from './client';
import { queryKeys } from './query.keys';

export const voicesOptions = queryOptions({
    queryKey: queryKeys.voices.list(),
    queryFn: () => sdk.render.listVoices(),
});

/** The voices the station can be asked to speak in, and which plugin answered. */
export function useVoices(enabled: boolean) {
    return useQuery({ ...voicesOptions, enabled });
}

/**
 * Fetch one voice's sample and hand back an object URL to play it with.
 *
 * Not an `<audio src>` pointing at the route, and that is the whole reason this function exists:
 * the console holds its bearer token in memory, an `<audio>` element sends no Authorization header,
 * and the sample route is deliberately not anonymous the way segment audio is. So the bytes come
 * through the SDK, which does carry the token, and the player is pointed at a blob.
 *
 * The caller owns the URL and must `revokeObjectURL` it: an object URL pins its blob in memory
 * until it is revoked or the document goes away.
 */
export async function fetchVoiceSample(voiceId: string): Promise<string> {
    // The plugin's own default answers to the empty string, which no path segment can carry — so it
    // has a route of its own rather than a blank id in this one. Branching here rather than at the
    // three call sites, because which URL a voice lives at is this file's business and none of
    // theirs: a voice is a voice to a play button.
    const result = voiceId.length === 0 ? await sdk.render.getDefaultVoiceSample() : await sdk.render.getVoiceSample(voiceId);

    // The route documents a 304 because the conditional-GET middleware can produce one, and the
    // generated client types it as an arm of the union. This caller never sends a validator, so
    // there is nothing for the server to match and nothing cached to fall back on if it somehow
    // did — which makes an empty answer a real failure rather than a case to handle silently.
    if (result.status !== 200)
        throw new Error(`the sample for "${voiceId === '' ? 'the default voice' : voiceId}" came back with no audio (${result.status})`);

    return URL.createObjectURL(result.data);
}

/**
 * Speak the caller's own words and hand back an object URL to play them with.
 *
 * The blob rationale of {@link fetchVoiceSample} exactly: the console holds its bearer token in
 * memory and an `<audio src>` sends no Authorization header, so the bytes come through the SDK.
 *
 * Unlike the sample, this route declares only a 200 — there is no conditional-GET middleware on a
 * POST and so no status to branch on. A failure arrives as a thrown error, which is what the caller
 * wants anyway.
 *
 * The caller owns the URL and must `revokeObjectURL` it. `useVoicePreview` does.
 *
 * `soundboard` is the board a `[sfx:name]` in the words is played from, so a break that hit a pad is
 * heard with it. Without one, or for a hit the board does not hold, only the words are spoken.
 */
export async function fetchSpeechPreview(text: string, voice?: string, soundboard?: string): Promise<string> {
    const result = await sdk.render.previewSpeech({
        text,
        ...(voice === undefined ? {} : { voice }),
        ...(soundboard === undefined ? {} : { soundboard }),
    });

    return URL.createObjectURL(result.data);
}

/** What each speech plugin can make a voice from: a clip it is given, or a blend of voices it holds. */
export const voiceMakingOptions = queryOptions({
    queryKey: queryKeys.voices.making(),
    queryFn: () => sdk.render.listVoiceMaking(),
});

/**
 * Makes a voice on the speech server from a clip or voicepack the operator dropped.
 *
 * Nothing on the station is invalidated: the voice is made on the ENGINE, and no station voice maps
 * onto it until the operator adds a row to the plugin's own voice table. The station's voice list is
 * exactly what it was.
 */
export function useUploadVoiceClip() {
    return useMutation({ mutationFn: (body: FormData) => sdk.render.uploadVoiceClip(body) });
}

/** Makes a voice from a blend of voices the server already holds. Invalidates nothing, for the reason above. */
export function useBlendVoices() {
    return useMutation({ mutationFn: (body: VoiceBlendRequest) => sdk.render.blendVoices(body) });
}

/**
 * Speak a line in an ENGINE voice and hand back an object URL to play it with.
 *
 * The station's own sample route takes a station voice, and a voice that has just been made is not one
 * yet, so this asks the plugin directly. The blob rationale of {@link fetchVoiceSample} holds, and the
 * caller owns the URL.
 */
export async function fetchEngineAudition(pluginId: string, voice: EngineVoice, text?: string): Promise<string> {
    const result = await sdk.render.auditionEngineVoice({ pluginId, voice, ...(text === undefined || text.trim() === '' ? {} : { text }) });

    return URL.createObjectURL(result.data);
}
