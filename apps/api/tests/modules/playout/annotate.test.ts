// `levelingEnabled` is a record-only knob: it stops `gainAnnotations` from asking `gainFor` at all,
// and it must not reach a break, which has no live follower behind it the way a record has
// `normalize` in `radio.liq` — see `AnnotationContext.levelingEnabled` and `gain.ts`'s
// `DEFAULT_LEVELING_ENABLED` for why.

import { describe, expect, it } from 'vitest';

import {
    alignedStartFor,
    alignmentOutOf,
    blendOutOf,
    CUT_KEY,
    cutFadeOf,
    cutOf,
    DUCK_BED_KEY,
    DUCK_GAIN_KEY,
    DUCK_MIN_KEY,
    duckAnnotations,
    itemAnnotations,
    playedCues,
    VOICE_AIM_KEY,
    voiceAnnotations,
    type AnnotationContext,
} from '../../../src/modules/playout/annotate.js';
import {
    DEFAULT_SPEECH_TRIM_DB,
    DEFAULT_TARGET_LUFS,
    duckBedLufsFor,
    resolveDuck,
    programmeGainFor,
    speechAimLufs,
    speechGainFor,
} from '../../../src/modules/playout/gain.js';
import { RENDER_PLUGIN_ID } from '../../../src/modules/render/segment.source.js';
import { CUT_FADE_MS, type RundownItem } from '../../../src/modules/playout/rundown.js';

const context = (levelingEnabled: boolean): AnnotationContext => ({
    targetLufs: DEFAULT_TARGET_LUFS,
    speechTrimDb: DEFAULT_SPEECH_TRIM_DB,
    levelingEnabled,
    crossfade: false,
    handover: false,
    stationName: STATION_NAME,
    publicUrl: '',
});

const STATION_NAME = 'Deadair';

const record = (loudnessLufs: number): RundownItem => ({
    id: 'item-1',
    pluginId: 'deadair.spotify',
    externalId: 'ext-1',
    title: 'A Record',
    artists: ['An Artist'],
    artist: 'An Artist',
    loudnessLufs,
    truePeakDb: -6,
});

const speech = (loudnessLufs: number): RundownItem => ({
    id: 'item-2',
    pluginId: RENDER_PLUGIN_ID,
    externalId: 'ext-2',
    title: 'A Break',
    artists: [],
    artist: '',
    loudnessLufs,
    truePeakDb: -6,
});

describe('gainAnnotations, through itemAnnotations', () => {
    it('stamps a measured record when leveling is on', () => {
        const annotations = itemAnnotations(record(-9), context(true));

        expect(annotations.liq_amplify).toBeDefined();
    });

    it('stamps nothing for a record when leveling is off, however loud or quiet it is', () => {
        const annotations = itemAnnotations(record(-9), context(false));

        expect(annotations.liq_amplify).toBeUndefined();
    });

    it('still stamps a break when leveling is off, exactly as when it is on', () => {
        const off = itemAnnotations(speech(-9), context(false));
        const on = itemAnnotations(speech(-9), context(true));

        const expected = `${speechGainFor({ loudnessLufs: -9 }, DEFAULT_TARGET_LUFS, DEFAULT_SPEECH_TRIM_DB)} dB`;
        expect(off.liq_amplify).toBe(expected);
        expect(on.liq_amplify).toBe(expected);
    });
});

describe('the voice aim, which the voice compressors put their threshold at', () => {
    const aim = String(speechAimLufs(DEFAULT_TARGET_LUFS, DEFAULT_SPEECH_TRIM_DB));

    it('rides a break between two records', () => {
        expect(itemAnnotations(speech(-26), context(true))[VOICE_AIM_KEY]).toBe(aim);
    });

    it('rides a talk-over cue, through the same function both routes share', () => {
        expect(voiceAnnotations({ loudnessLufs: -26 }, DEFAULT_TARGET_LUFS, DEFAULT_SPEECH_TRIM_DB)[VOICE_AIM_KEY]).toBe(aim);
    });

    it("rides somebody else's programme, which goes through the same compressor", () => {
        expect(itemAnnotations({ ...speech(-16), programme: true }, context(true))[VOICE_AIM_KEY]).toBe(aim);
    });

    it('is never on a record, which the compressor leaves at 1:1', () => {
        expect(itemAnnotations(record(-9), context(true))[VOICE_AIM_KEY]).toBeUndefined();
    });
});

describe('duckAnnotations', () => {
    const duck = resolveDuck('', '', '');

    it('carries the level the bed ducks to, as a number radio.liq can parse', () => {
        const annotations = duckAnnotations(DEFAULT_TARGET_LUFS, DEFAULT_SPEECH_TRIM_DB, duck);

        expect(annotations[DUCK_BED_KEY]).toBe(String(duckBedLufsFor(DEFAULT_TARGET_LUFS, DEFAULT_SPEECH_TRIM_DB, duck.underVoiceDb)));
        expect(Number.parseFloat(annotations[DUCK_BED_KEY]!)).toBeLessThan(0);
    });

    it('carries both bounds under the names radio.liq reads them by', () => {
        // Always, rather than only when they differ from the default: a cue without them takes
        // radio.env's, which is not the figure the operator set.
        const annotations = duckAnnotations(DEFAULT_TARGET_LUFS, DEFAULT_SPEECH_TRIM_DB, resolveDuck('12', '-24', '-1.5'));

        expect(DUCK_GAIN_KEY).toBe('deadair_duck_gain_db');
        expect(DUCK_MIN_KEY).toBe('deadair_duck_min_db');
        expect(annotations[DUCK_GAIN_KEY]).toBe('-24');
        expect(annotations[DUCK_MIN_KEY]).toBe('-1.5');
        expect(annotations[DUCK_BED_KEY]).toBe(String(duckBedLufsFor(DEFAULT_TARGET_LUFS, DEFAULT_SPEECH_TRIM_DB, 12)));
    });

    it('is not on a break that airs BETWEEN two records, for either bound', () => {
        expect(itemAnnotations(speech(-9), context(true))[DUCK_GAIN_KEY]).toBeUndefined();
        expect(itemAnnotations(speech(-9), context(true))[DUCK_MIN_KEY]).toBeUndefined();
    });

    it('is not on a break that airs BETWEEN two records, which nothing is ducked under', () => {
        expect(itemAnnotations(speech(-9), context(true))[DUCK_BED_KEY]).toBeUndefined();
    });
});

// A segment's title is `segments.label`, which is written for a producer. The mount is the one
// place it must not reach: it is the whole display ceiling on a hardware player, so a break
// captioned `Talk break: X into Y` spends it on the station's own paperwork. See `listenerTitle`.
describe('listenerTitle, through itemAnnotations', () => {
    const labelled = (title: string): RundownItem => ({ ...speech(-16), title });

    it('labels a break with the station name rather than the producer label it carries', () => {
        const annotations = itemAnnotations(labelled('Talk break: Straight Tequila Night into My Boo'), context(true));

        expect(annotations.title).toBe(STATION_NAME);
    });

    it('labels every kind of segment the same way, so no vocabulary has to be kept in step', () => {
        for (const label of ['Talk break: A into B', 'Back-announce: A', 'Intro: B', 'Station ident', 'News']) {
            expect(itemAnnotations(labelled(label), context(true)).title).toBe(STATION_NAME);
        }
    });

    // The asymmetry is the point: a record has a real title and a listener wants it.
    it('leaves a record alone', () => {
        expect(itemAnnotations(record(-9), context(true)).title).toBe('A Record');
    });

    // A blank title leaves the mount saying whatever it last said, which is the record BEFORE the
    // break — a display naming a record that has finished misinforms rather than merely over-shares.
    it('falls back to the label when the station has no name, rather than sending nothing', () => {
        const unnamed = { ...context(true), stationName: '   ' };

        expect(itemAnnotations(labelled('Talk break: A into B'), unnamed).title).toBe('Talk break: A into B');
    });

    // `artists` is empty for a segment, so the ICY line Icecast composes is the bare station name.
    it('sends no artist for a break, so the mount does not read as a band nobody has heard of', () => {
        expect(itemAnnotations(labelled('Station ident'), context(true)).artist).toBeUndefined();
    });
});

// Somebody else's programme comes out of the station's own store as a segment, and is spoken word to
// the mixer, but it is not the station talking: it has a title a listener wants and a level somebody
// mastered. See `RundownItem.programme`.
describe('a carried programme, through itemAnnotations', () => {
    const programme = (loudnessLufs?: number): RundownItem => ({
        id: 'item-3',
        pluginId: RENDER_PLUGIN_ID,
        externalId: 'seg-3',
        title: 'Episode 12: The night shift',
        artists: ['The Long Wave'],
        artist: '',
        programme: true,
        ...(loudnessLufs === undefined ? {} : { loudnessLufs }),
    });

    it('names the episode and the show on the mount, as a record would be named', () => {
        const annotations = itemAnnotations(programme(), context(true));

        expect(annotations.title).toBe('Episode 12: The night shift');
        expect(annotations.artist).toBe('The Long Wave');
    });

    it('is still spoken word to the mixer, so nothing is ever faded into it', () => {
        expect(itemAnnotations(programme(), context(true)).deadair_speech).toBe('1');
    });

    // The loudest way this could go wrong: an unmeasured episode levelled as though it came out of the
    // station's speech engine gets eleven and a half decibels it does not need, for an hour.
    it("levels an unmeasured episode from a mastered level, not a speech engine's", () => {
        const stamped = itemAnnotations(programme(), context(true)).liq_amplify;

        expect(stamped).toBe(`${programmeGainFor({}, DEFAULT_TARGET_LUFS, DEFAULT_SPEECH_TRIM_DB)} dB`);
        expect(stamped).not.toBe(`${speechGainFor({}, DEFAULT_TARGET_LUFS, DEFAULT_SPEECH_TRIM_DB)} dB`);
    });

    it("levels it whether or not record levelling is on, like the station's own voice", () => {
        expect(itemAnnotations(programme(-20), context(false)).liq_amplify).toBe(itemAnnotations(programme(-20), context(true)).liq_amplify);
    });

    // A master the station has no editorial claim on: a boost needs a peak to be checked against, and
    // is held under it, exactly as a record's is.
    it('never boosts an episode past the headroom its peak leaves, nor at all with no peak', () => {
        // Aim -15 at the defaults, measured -30: fifteen wanted, clamped to twelve, and a true peak of
        // -6 leaves five.
        expect(itemAnnotations({ ...programme(-30), truePeakDb: -6 }, context(true)).liq_amplify).toBe('5 dB');
        expect(itemAnnotations(programme(-30), context(true)).liq_amplify).toBe('0 dB');
        // The unmeasured episode at the defaults wants one decibel up and gets none.
        expect(itemAnnotations(programme(), context(true)).liq_amplify).toBe('0 dB');
    });

    it('still cuts a loud episode with no peak to go on', () => {
        expect(itemAnnotations(programme(-9), context(true)).liq_amplify).toBe('-6 dB');
    });

    // A narration is a programme to the mount but the station's own speech engine to the mixer, so it
    // keeps the boost a break gets, with no peak.
    it('lifts a reading the station spoke without a peak, as its own voice', () => {
        const reading: RundownItem = { ...programme(-26.5), stationVoiced: true };

        expect(itemAnnotations(reading, context(true)).liq_amplify).toBe(
            `${programmeGainFor({ loudnessLufs: -26.5 }, DEFAULT_TARGET_LUFS, DEFAULT_SPEECH_TRIM_DB, 'station')} dB`,
        );
        expect(itemAnnotations(reading, context(true)).liq_amplify).toBe('11.5 dB');
    });
});

describe('what a break is CALLED on the mount', () => {
    // `segments.label` is written for a producer and a stream carries one line, so a break has always
    // been announced as the station's name. A writer that knows its own label reads for a listener
    // may offer one instead, and only a writer can know that.
    const reachable = (): AnnotationContext => ({ ...context(true), publicUrl: 'https://radio.test/' });
    const labelled = (title: string): RundownItem => ({ ...speech(-16), title });

    it("says the station's name for a break whose writer offered nothing", () => {
        const item = labelled('Talk break: Straight Tequila Night into My Boo');

        expect(itemAnnotations(item, reachable()).title).toBe('Deadair');
        // And no artist, or Icecast composes `Deadair - Deadair` out of the pair.
        expect(itemAnnotations(item, reachable()).artist).toBeUndefined();
    });

    it('says the station AND the line where the writer offered one', () => {
        // Icecast renders `artist - title`, so the station's name moves into the artist the moment
        // the title says something more specific: a listener glancing at a car screen mid-break
        // should still know what they are listening to.
        const item: RundownItem = { ...labelled('Weather: Brooklyn'), listenerLabel: 'Weather in Brooklyn' };
        const annotations = itemAnnotations(item, reachable());

        expect(annotations.title).toBe('Weather in Brooklyn');
        expect(annotations.artist).toBe('Deadair');
    });

    it("never puts the producer's label on the wire, even as the fallback", () => {
        // The fallback is the label only when the station has no name at all, which is the one case
        // where a blank line would leave the previous record's caption standing.
        const item = labelled('Back-announce: My Boo');

        expect(itemAnnotations(item, { ...reachable(), stationName: '' }).title).toBe('Back-announce: My Boo');
    });

    it("leaves a record's own title and credit alone", () => {
        const annotations = itemAnnotations(record(-9), reachable());

        expect(annotations.title).toBe('A Record');
        expect(annotations.artist).toBe('An Artist');
    });
});

describe('listenerArtwork, through itemAnnotations', () => {
    // The ICY `StreamUrl` beside the title. Two rules decide it, and both are absolute: only the
    // station's own art goes on the wire, and every item says what to show. See `listenerArtwork`
    // for the credential half of the first and Icecast's tag-keeping for the second.
    const reachable = (): AnnotationContext => ({ ...context(true), publicUrl: 'https://radio.test/' });
    const labelled = (title: string): RundownItem => ({ ...speech(-16), title });
    const programme = (): RundownItem => ({ ...speech(-16), id: 'item-3', title: 'Episode 12', artists: ['The Long Wave'], programme: true });
    const CACHED = 'art/0b1e4a52-1111-4222-8333-444455556666/cover.jpg';
    const LOGO = 'https://radio.test/logo.png';

    it("sends the station's own cached copy, as the catalog read hands it over, absolute under the API", () => {
        // The shape `catalog.art.ts` mints: a path under the API root, carrying the filename a
        // player needs before it will fetch anything at all.
        const item: RundownItem = { ...record(-9), artworkUrl: CACHED };

        expect(itemAnnotations(item, reachable()).url).toBe(`https://radio.test/api/${CACHED}`);
    });

    it('takes the leading slash off a path that has one, rather than doubling it', () => {
        // A device at the far end of a stream cannot resolve a relative path, and the trailing
        // slash an operator may well type into the setting must not become a double one.
        const item: RundownItem = { ...record(-9), artworkUrl: `/${CACHED}` };

        expect(itemAnnotations(item, reachable()).url).toBe(`https://radio.test/api/${CACHED}`);
    });

    it('still sends an asset the store recorded no extension for, under its bare id', () => {
        // `cachedOrSource` leaves the filename off when it has nothing true to call the file.
        // A player that wants an extension ignores it, which is the same as today; a browser and
        // the console do not care.
        const item: RundownItem = { ...record(-9), artworkUrl: 'art/0b1e4a52-1111-4222-8333-444455556666' };

        expect(itemAnnotations(item, reachable()).url).toBe('https://radio.test/api/art/0b1e4a52-1111-4222-8333-444455556666');
    });

    it('gives a bare proxy path the filename a player needs before it will fetch it', () => {
        // A catalog read hands an uncached cover over as `art/source/<token>`, which never passes
        // through `CoverResolver` and so never gained its `/cover.jpg`. BluOS drew nothing for it.
        const item: RundownItem = { ...record(-9), artworkUrl: 'art/source/AbC-123_x' };

        expect(itemAnnotations(item, reachable()).url).toBe('https://radio.test/api/art/source/AbC-123_x/cover.jpg');
    });

    it('leaves a proxy path that already carries one alone', () => {
        const item: RundownItem = { ...record(-9), artworkUrl: 'art/source/AbC-123_x/cover.jpg' };

        expect(itemAnnotations(item, reachable()).url).toBe('https://radio.test/api/art/source/AbC-123_x/cover.jpg');
    });

    it("sends the station's logo instead of a provider's URL, which is never put on the wire", () => {
        // Two reasons, either of which is enough. A player will not fetch a URL that does not look
        // like a picture, and this field is broadcast to every listener, so a Subsonic cover URL
        // would hand the operator's own credentials to anybody who connected.
        const item: RundownItem = { ...record(-9), artworkUrl: 'https://cdn.example/ab67616d0000b273' };

        expect(itemAnnotations(item, reachable()).url).toBe(LOGO);
    });

    it('sends it instead of a provider URL that carries a credential, whatever it ends in', () => {
        const item: RundownItem = { ...record(-9), artworkUrl: 'http://navidrome.lan/rest/getCoverArt.view?u=robert&t=abc123&s=salt&id=al-42' };

        expect(itemAnnotations(item, reachable()).url).toBe(LOGO);
    });

    it('sends the cached copy of a cover that landed after the record was committed', () => {
        // The director keeps the provider's URL server-side in `coverSourceUrl`; the pusher asks
        // the resolver at hand-over and again at air, and the cache usually lands in between.
        const UPSTREAM = 'http://navidrome.lan/rest/getCoverArt.view?u=robert&t=abc123&s=salt&id=al-42';
        const item: RundownItem = { ...record(-9), coverSourceUrl: UPSTREAM };
        const covers = { resolve: (url: string) => (url === UPSTREAM ? CACHED : undefined) };

        expect(itemAnnotations(item, { ...reachable(), covers }).url).toBe(`https://radio.test/api/${CACHED}`);
        expect(itemAnnotations(item, reachable()).url).toBe(LOGO);
    });

    it('sends the logo, never the upstream URL, while that cover is still uncached', () => {
        const item: RundownItem = { ...record(-9), coverSourceUrl: 'https://cdn.example/ab67616d0000b273' };
        // Even a resolver that answered the upstream URL back cannot put it on the wire.
        const covers = { resolve: (url: string) => url };

        expect(itemAnnotations(item, { ...reachable(), covers }).url).toBe(LOGO);
    });

    it("shows the station's logo for a break the station has no picture for", () => {
        expect(itemAnnotations(labelled('Talk break: A into B'), reachable()).url).toBe(LOGO);
    });

    it('carries the picture a kind of break wears, once the station holds one', () => {
        // A weather forecast or a news bulletin, resolved on the commit pass by
        // `breakArtwork` in `director.artwork.ts`. It reaches the wire on the same test every other item
        // passes — a relative path under the API root — rather than on anything knowing it is a
        // break, which is what the rule's rewrite was for.
        const item: RundownItem = { ...labelled('Weather: this afternoon'), artworkUrl: CACHED };

        expect(itemAnnotations(item, reachable()).url).toBe(`https://radio.test/api/${CACHED}`);
    });

    it('still refuses an absolute URL on a break, which is the guard rail on that relaxation', () => {
        // Nothing stamps one today, but the clause that used to make this impossible is gone, so
        // the shape test is now the only thing standing between a provider's URL — credentials in
        // the query string and all — and a field broadcast to every listener.
        const item: RundownItem = {
            ...labelled('Weather: this afternoon'),
            artworkUrl: 'http://navidrome.lan/rest/getCoverArt.view?u=robert&t=abc123',
        };

        expect(itemAnnotations(item, reachable()).url).toBe(LOGO);
    });

    it("shows the station's logo for a record with no cover rather than saying nothing", () => {
        expect(itemAnnotations(record(-9), reachable()).url).toBe(LOGO);
    });

    it("carries a programme's own cover once the station holds one, as a record's is carried", () => {
        const item: RundownItem = { ...programme(), artworkUrl: CACHED };

        expect(itemAnnotations(item, reachable()).url).toBe(`https://radio.test/api/${CACHED}`);
    });

    it('sends no artwork at all without a public URL, since nothing could fetch it', () => {
        const item: RundownItem = { ...record(-9), artworkUrl: `/${CACHED}` };

        expect(itemAnnotations(item, context(true)).url).toBeUndefined();
        expect(itemAnnotations(labelled('Station ident'), context(true)).url).toBeUndefined();
    });
});

describe('blendOutOf: a record carrying a link over its end', () => {
    const measured = (id: string, voice?: RundownItem['voice']): RundownItem => ({
        ...record(-9),
        id,
        cueInMs: 0,
        introEndMs: 8_000,
        outroStartMs: 200_000,
        cueOutMs: 210_000,
        ...(voice === undefined ? {} : { voice }),
    });
    const blending = (next: RundownItem): AnnotationContext => ({ ...context(true), crossfade: true, next });

    it('blends a measured pair as the measurement says', () => {
        expect(blendOutOf(measured('a'), blending(measured('b')))).toBe(8_000);
    });

    it('is a hard join when a link is said over its end, so the talk-over owns those seconds', () => {
        expect(blendOutOf(measured('a', { segmentId: 'seg-1', atMs: 200_000, endOf: true }), blending(measured('b')))).toBe(0);
    });

    it('still blends a record carrying a talk-over of its start', () => {
        expect(blendOutOf(measured('a', { segmentId: 'seg-1', atMs: 2_000 }), blending(measured('b')))).toBe(8_000);
    });
});

// A record in the way of a hard marker is cut short: the player stops reading at the cut and fades the
// last few seconds out. `cut.check.liq` measures the fade in the pinned image; this pins what is stamped.
describe('a record cut short for a hard marker', () => {
    const measured = (over: Partial<RundownItem> = {}): RundownItem => ({
        ...record(-9),
        cueInMs: 1_000,
        introEndMs: 8_000,
        outroStartMs: 200_000,
        cueOutMs: 210_000,
        ...over,
    });
    const blending = (next: RundownItem): AnnotationContext => ({ ...context(true), crossfade: true, handover: true, next });

    it('stops reading at the cut, keeping where it starts', () => {
        expect(playedCues(measured({ cutAtMs: 120_000 }))).toEqual({ cueInMs: 1_000, cueOutMs: 120_000 });
        const stamped = itemAnnotations(measured({ cutAtMs: 120_000 }), context(true));
        expect(stamped.liq_cue_out).toBe('120');
        expect(stamped[CUT_KEY]).toBe('1');
    });

    it('starts an unmeasured record at the top of the file and still cuts it', () => {
        expect(playedCues({ durationMs: 240_000, cutAtMs: 90_000 })).toEqual({ cueInMs: 0, cueOutMs: 90_000 });
    });

    it('stamps the fade on the boundary instead of a blend, and never a handover', () => {
        const cut = measured({ cutAtMs: 120_000 });
        expect(blendOutOf(cut, blending(measured({ id: 'b' })))).toBe(CUT_FADE_MS);
        const stamped = itemAnnotations(cut, blending(measured({ id: 'b' })));
        expect(stamped.liq_cross_end_duration).toBe(String(CUT_FADE_MS / 1000));
        expect(stamped).not.toHaveProperty('deadair_handover');
    });

    it('is not a cut at or past where the record ends anyway', () => {
        expect(cutOf(measured({ cutAtMs: 210_000 }))).toBeUndefined();
        expect(cutOf({ durationMs: 200_000, cutAtMs: 250_000 })).toBeUndefined();
        expect(itemAnnotations(measured({ cutAtMs: 300_000 }), context(true))).not.toHaveProperty(CUT_KEY);
    });

    it('is not a cut at or before where the record starts, which would air nothing', () => {
        expect(cutOf(measured({ cutAtMs: 1_000 }))).toBeUndefined();
        expect(cutOf(measured({ cutAtMs: Number.NaN }))).toBeUndefined();
    });

    it('leaves a record with no cut exactly as it was', () => {
        expect(cutOf(measured())).toBeUndefined();
        expect(playedCues(measured())).toEqual({ cueInMs: 1_000, cueOutMs: 210_000 });
    });
});

// How long a cut item fades over: three seconds, or half of what is left of it when that is less, since a
// fill can be cut to almost nothing and the player cannot fade a buffer as long as the track.
describe('cutFadeOf', () => {
    it('is three seconds for a record cut well into it', () => {
        expect(cutFadeOf({ cueInMs: 1_000, cueOutMs: 200_000, cutAtMs: 90_000 })).toBe(CUT_FADE_MS);
    });

    it('is half of what is left of a short one', () => {
        expect(cutFadeOf({ durationMs: 120_000, cutAtMs: 2_000 })).toBe(1_000);
    });

    it('never asks the player to buffer less than a hard join', () => {
        expect(cutFadeOf({ durationMs: 120_000, cutAtMs: 100 })).toBe(100);
    });

    it('is nothing for an item that is not cut', () => {
        expect(cutFadeOf({ durationMs: 120_000 })).toBeUndefined();
    });
});

describe('alignmentOutOf', () => {
    /** A steady 120 BPM record in 4/4: a bar line every two seconds from `firstBarMs`. */
    const steady = (id: string, introMs: number, outroMs: number, firstBarMs: number, extra: Partial<RundownItem> = {}): RundownItem => ({
        ...record(-14),
        id,
        cueInMs: 0,
        introEndMs: introMs,
        outroStartMs: 200_000,
        cueOutMs: 200_000 + outroMs,
        bpm: 120,
        beatConfidence: 0.95,
        downbeats: Array.from({ length: 116 }, (_, i) => firstBarMs + i * 2_000),
        ...extra,
    });
    const next = steady('b', 12_000, 30_000, 520);
    const aligning = (extra: Partial<AnnotationContext> = {}): AnnotationContext => ({
        ...context(true),
        crossfade: true,
        beatAlign: true,
        next,
        ...extra,
    });

    it('lines the boundary up when asked to', () => {
        expect(alignmentOutOf(steady('a', 0, 30_000, 250), aligning())).toEqual({ blendMs: 10_000, outgoingCueOutMs: 228_250, incomingCueInMs: 520 });
    });

    it('does nothing unless asked to', () => {
        expect(alignmentOutOf(steady('a', 0, 30_000, 250), aligning({ beatAlign: false }))).toBeUndefined();
        expect(alignmentOutOf(steady('a', 0, 30_000, 250), { ...aligning(), beatAlign: undefined })).toBeUndefined();
    });

    it('leaves a boundary something else owns', () => {
        // A link over the record's end is a hard join, and a cut record fades out.
        expect(
            alignmentOutOf(steady('a', 0, 30_000, 250, { voice: { segmentId: 's', atMs: 0, endOf: true } as RundownItem['voice'] }), aligning()),
        ).toBeUndefined();
        expect(alignmentOutOf(steady('a', 0, 30_000, 250, { cutAtMs: 215_000 }), aligning())).toBeUndefined();
    });

    it('stamps the lined-up blend rather than one recomputed from the moved cue out', () => {
        const a = steady('a', 0, 30_000, 250);
        const alignment = alignmentOutOf(a, aligning())!;
        expect(blendOutOf({ ...a, cueOutMs: alignment.outgoingCueOutMs }, aligning({ alignment }))).toBe(10_000);
    });
});

describe('alignedStartFor', () => {
    const into = { id: 'b', cueInMs: 520 };

    it('starts the record the boundary was lined up against on its downbeat', () => {
        expect(alignedStartFor({ ...record(-14), cueInMs: 0, introEndMs: 12_000, id: 'b' }, into)).toBe(520);
    });

    it('moves nothing when a different record came next', () => {
        expect(alignedStartFor({ ...record(-14), cueInMs: 0, introEndMs: 12_000, id: 'c' }, into)).toBeUndefined();
        expect(alignedStartFor({ ...record(-14), cueInMs: 0, introEndMs: 12_000, id: 'b' }, undefined)).toBeUndefined();
    });

    it('moves nothing when the record was measured again and the downbeat is no longer inside its intro', () => {
        expect(alignedStartFor({ ...record(-14), id: 'b', cueInMs: 800, introEndMs: 12_000 }, into)).toBeUndefined();
        expect(alignedStartFor({ ...record(-14), id: 'b', cueInMs: 0, introEndMs: 500 }, into)).toBeUndefined();
        expect(alignedStartFor({ ...record(-14), id: 'b' }, into)).toBeUndefined();
    });

    it('never moves a record carrying a talk-up, whose runway was timed from its old start', () => {
        expect(
            alignedStartFor(
                { ...record(-14), cueInMs: 0, introEndMs: 12_000, id: 'b', voice: { segmentId: 's', atMs: 0 } as RundownItem['voice'] },
                into,
            ),
        ).toBeUndefined();
    });
});
