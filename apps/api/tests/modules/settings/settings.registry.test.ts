// The registry is a description of settings that are read somewhere else entirely, so the failure
// it can produce is disagreement: a default the console offers that the resolver does not use, or a
// choice the console offers that the parser throws away. Both look to an operator like a setting
// that does nothing, and neither is visible from either side on its own.

import { randomBytes } from 'node:crypto';
import { EncryptionProvider } from '@maroonedsoftware/encryption';
import type { ServerKitContext } from '@maroonedsoftware/koa';
import { describe, expect, it, vi } from 'vitest';
import { sentToProblems } from '@deadair/plugin-sdk';

import { ANDROID_FACET_PREFIX } from '../../../src/modules/authentication/android.apps.js';
import { APP_ORIGIN_HEADER, PasskeyRelyingParty } from '../../../src/modules/authentication/passkey.relying.party.js';
import { SIGNIN_KEYS } from '../../../src/modules/authentication/signin.settings.js';
import { MAIL_KEYS } from '../../../src/modules/mail/mail.settings.js';
import { AIR_MODE_KEY, AIR_MODES, DEFAULT_AIR_MODE, parseAirMode } from '../../../src/modules/playout/air.mode.js';
import {
    LOG_LEVELS,
    MP3_BITRATES,
    resolveStreamSettings,
    STREAM_DEFAULTS,
    STREAM_KEYS,
    STREAM_SECRET_KEYS,
} from '../../../src/modules/stream/stream.settings.js';
import { SUSTAINING_KEYS } from '../../../src/modules/schedule/schedule.service.js';
import { findDescriptor, isSecretField, SETTING_DESCRIPTORS, SETTING_GROUPS } from '../../../src/modules/settings/settings.registry.js';
import {
    ANALYSIS_CONCURRENCY_KEY,
    ANALYSIS_LOCAL_PACE_KEY,
    ANALYSIS_PROVIDER_PACE_KEY,
    resolveAnalysisConcurrency,
    resolveAnalysisPaceMs,
} from '../../../src/modules/analysis/analysis.settings.js';
import { DEFAULT_SWEEP_MAX_PERCENT, resolveSweepMaxPercent, SWEEP_MAX_PERCENT_KEY } from '../../../src/modules/catalog/ingest/catalog.sweep.guard.js';
import { CATALOG_SYNC_DEFAULTS, CATALOG_SYNC_KEYS, resolveSyncEveryHours } from '../../../src/modules/catalog/ingest/catalog.sync.schedule.js';
import { CHART_GENERATOR_KEYS } from '../../../src/modules/director/chart.set.generator.js';
import { SIMILAR_GENERATOR_KEYS } from '../../../src/modules/director/similar.set.generator.js';
import {
    clampSmartShuffleDays,
    DEFAULT_SMART_SHUFFLE,
    DEFAULT_SMART_SHUFFLE_DAYS,
    SMART_SHUFFLE_KEYS,
} from '../../../src/modules/director/smart.shuffle.js';
import { clampSkipLeanDays, DEFAULT_SKIP_LEAN, DEFAULT_SKIP_LEAN_DAYS, SKIP_LEAN_KEYS } from '../../../src/modules/director/skip.lean.js';
import {
    clampArtistReturnDays,
    DEFAULT_ARTIST_RETURN,
    DEFAULT_ARTIST_RETURN_DAYS,
    DEFAULT_DEEP_CUTS,
    REDISCOVER_KEYS,
} from '../../../src/modules/director/rediscover.js';
import { ConfigFieldOptionSource } from '../../../src/modules/plugins/types/plugins.types.js';
import { providerCapabilities } from '../../../src/modules/plugins/plugin.providers.js';
import { DEFAULT_RULES, ROTATION_KEYS, stationRules } from '../../../src/modules/director/rotation.rules.js';
import { PAD_LEVEL_KEY, padLevelDb } from '../../../src/modules/render/pad.settings.js';
import { settingsConfig } from '../../utils/settings.config.js';

const encryption = new EncryptionProvider(randomBytes(32));

describe('the settings registry', () => {
    it('declares every key exactly once', () => {
        const keys = SETTING_DESCRIPTORS.map(descriptor => descriptor.key);

        expect(new Set(keys).size).toBe(keys.length);
    });

    // A settings file can come from somebody else, and either of these written from one lets its
    // author sign in as the operator: a provider vouching for their address, or a mail server
    // receiving their sign-in link. A new sign-in setting has to be marked too.
    it('marks every sign-in setting and the mail server as never read from a file', () => {
        const unmarked = SETTING_DESCRIPTORS.filter(
            descriptor =>
                descriptor.type !== 'note' &&
                (descriptor.group === 'signin' || (Object.values(MAIL_KEYS) as string[]).includes(descriptor.key)) &&
                !descriptor.neverFromFile,
        );

        expect(unmarked.map(descriptor => descriptor.key)).toEqual([]);
    });

    // A passkey is accepted at an address read from these, whatever group the console draws them in.
    // The keys are recorded as the real code reads them, so a setting it starts reading is covered.
    it('marks every setting passkey sign-in reads as never read from a file', () => {
        // The words the passkey prompt shows, which decide nothing. The station's name should travel.
        const EXEMPT_DISPLAY_ONLY: readonly string[] = [STREAM_KEYS.title];

        const read = new Set<string>();
        const signInWith = (headers: Record<string, string>) => {
            const { config } = settingsConfig({ SPA_BASE_URL: 'https://radio.example' });
            const get = vi.spyOn(config, 'get');
            const context = { get: (name: string) => headers[name] ?? '' } as unknown as ServerKitContext;
            const party = new PasskeyRelyingParty(context, config);
            return {
                party,
                record: () => get.mock.calls.forEach(([key]) => read.add(String(key))),
            };
        };

        const browser = signInWith({ origin: 'https://radio.example' });
        browser.party.resolve();
        browser.record();
        const app = signInWith({ [APP_ORIGIN_HEADER]: `${ANDROID_FACET_PREFIX}unknown` });
        expect(() => app.party.resolveForAssertion()).toThrow();
        app.record();

        // Both paths were walked, or the check below would pass by reading nothing.
        expect([...read]).toEqual(expect.arrayContaining([STREAM_KEYS.publicUrl, SIGNIN_KEYS.androidCertificates]));

        const unmarked = [...read].filter(key => {
            const descriptor = findDescriptor(key);
            return descriptor !== undefined && !descriptor.neverFromFile && !EXEMPT_DISPLAY_ONLY.includes(key);
        });
        expect(unmarked).toEqual([]);
    });

    it('puts every descriptor in a group the console draws', () => {
        for (const descriptor of SETTING_DESCRIPTORS) {
            expect(SETTING_GROUPS).toContain(descriptor.group);
        }
    });

    it('leaves the sustaining source in the group the schedule page draws', () => {
        // These are edited by `SustainingPanel`, on the schedule page, and the settings page
        // draws no card for their group. Moving one back into `rotation` would put it on both
        // pages, with two forms writing one key and only one of them beside the timetable that
        // explains it.
        for (const key of Object.values(SUSTAINING_KEYS)) {
            expect(findDescriptor(key)?.group, key).toBe('schedule');
        }
    });

    it('leaves every provider key in the group the Providers section draws', () => {
        // Same rule as the two above, and the same failure it prevents: back in `render` or
        // `rotation` these would be drawn twice, by two forms writing one key, and only one of
        // them beside the plugins that give the choice its meaning. `plugin.providers.ts` is
        // where the pairing of a key with its capability lives, so every key it names is checked
        // rather than a list copied here.
        for (const entry of providerCapabilities()) {
            expect(findDescriptor(entry.settingKey)?.group, entry.capability).toBe('providers');
        }
    });

    it('leaves the sections the provider keys came from pointing at where they went', () => {
        // A setting that moves and leaves nothing behind is one an operator cannot find again.
        for (const key of ['render.providersNote', 'llm.providersNote', 'analysis.providersNote', 'rotation.providersNote']) {
            const descriptor = findDescriptor(key);

            expect(descriptor?.type, key).toBe('note');
            expect(descriptor?.help, key).toContain('Providers');
        }
    });

    it('leaves the presenter name in the group the characters page draws', () => {
        // Edited by `PresenterNamePanel`, above the roster whose names override it. Back on the
        // station card it reads as THE presenter's name, which it is only for a host with none.
        expect(findDescriptor('station.djName')?.group).toBe('personas');
    });

    it('keeps how often the station talks in the Breaks section', () => {
        // Split out of Rotation, which is about what plays. Each of these is a lineup override or a
        // limit on one, so an operator deciding how chatty the station is finds them together.
        for (const key of [
            ROTATION_KEYS.breaks,
            ROTATION_KEYS.breakEveryMinutes,
            ROTATION_KEYS.jingleEveryMinutes,
            ROTATION_KEYS.welcome,
            ROTATION_KEYS.changeovers,
            ROTATION_KEYS.callinEveryMinutes,
            ROTATION_KEYS.banterEveryMinutes,
            'rotation.breakWords',
            'rotation.storyWords',
        ]) {
            expect(findDescriptor(key)?.group, key).toBe('breaks');
        }
    });

    it('keeps what a bulletin reads in the Bulletins section', () => {
        // The news, the weather and the date: what the station reads out of the world, split out of
        // Rotation, which is about records. When one airs is the format clock's business.
        for (const key of [
            'rotation.newsStoriesMin',
            'rotation.newsStoriesMax',
            'rotation.newsMaxAgeHours',
            'rotation.newsFeeds',
            'news.breakingFeeds',
            'news.breakingPollMinutes',
            'news.breakingCooldownMinutes',
            'rotation.weatherDays',
            'rotation.weatherMaxAgeMinutes',
            'rotation.weatherInTalk',
            'rotation.dateInTalk',
            'rotation.almanacLean',
        ]) {
            expect(findDescriptor(key)?.group, key).toBe('bulletins');
        }
    });

    it('keeps every station-wide phrasing in the group the Voice page draws', () => {
        // Drawn by the Phrasings tab and by no settings section. Back in `rotation` they would be six
        // boxes of eight rows at the bottom of the longest page in the console, a long way from
        // anything else about what the station says.
        for (const key of [
            'rotation.welcomeTemplates',
            'rotation.changeoverTemplates',
            'rotation.jingleTemplates',
            'rotation.newsTemplates',
            'rotation.weatherTemplates',
            'rotation.almanacTemplates',
        ]) {
            expect(findDescriptor(key)?.group, key).toBe('phrasings');
        }
    });

    it('declares no station-wide talk-break phrasings', () => {
        // They are written on each character. A box here would read as the station's voice while
        // changing nothing a listener hears, since every character's own phrasings go first.
        expect(findDescriptor('rotation.breakTemplates')).toBeUndefined();
    });

    it('keeps what Icecast advertises on the stream card', () => {
        // Nothing but Icecast reads these. On the station card, beside the name, they read as the
        // station's identity and invite the question of what they do there.
        for (const key of [
            STREAM_KEYS.publicUrl,
            STREAM_KEYS.hostname,
            STREAM_KEYS.description,
            STREAM_KEYS.genre,
            STREAM_KEYS.location,
            STREAM_KEYS.language,
        ]) {
            expect(findDescriptor(key)?.group, key).toBe('stream');
        }
    });

    it('only makes a descriptor depend on a key that exists', () => {
        // A `dependsOn` naming a key nothing declares is a field the console hides forever, which
        // reads to an operator as a setting that was never built rather than as a typo.
        for (const descriptor of SETTING_DESCRIPTORS.filter(candidate => candidate.dependsOn !== undefined)) {
            expect(findDescriptor(descriptor.dependsOn!), `${descriptor.key} depends on ${descriptor.dependsOn}`).toBeDefined();
        }
    });

    it('only names a real option source in `optionsFrom`', () => {
        // A descriptor's `optionsFrom` is resolved by the console against a closed vocabulary
        // (`ConfigFieldOptionSource`). A typo here is a field that silently offers no suggestions,
        // because the console has nothing keyed under the name it actually declared.
        for (const descriptor of SETTING_DESCRIPTORS.filter(candidate => candidate.optionsFrom !== undefined)) {
            expect(ConfigFieldOptionSource.options, descriptor.key).toContain(descriptor.optionsFrom);
        }
    });

    it('only presets cells a list declares, and never a secret one', () => {
        // The console drops either kind without a word, so a preset naming a column that was since
        // renamed is a row that starts emptier than its label promises, and nothing fails.
        for (const descriptor of SETTING_DESCRIPTORS.filter(candidate => candidate.presets !== undefined)) {
            const columns = new Map((descriptor.columns ?? []).map(column => [column.key, column.type]));
            for (const preset of descriptor.presets!) {
                for (const key of Object.keys(preset.cells)) {
                    expect(columns.has(key), `${descriptor.key} preset ${preset.label} names ${key}`).toBe(true);
                    expect(columns.get(key), `${descriptor.key} preset ${preset.label} fills secret ${key}`).not.toBe('secret');
                }
            }
        }
    });

    it('never gives a secret a default', () => {
        // A default for a secret would be a shared password shipped in the source, and the console
        // would prefill an input that must always start empty.
        for (const descriptor of SETTING_DESCRIPTORS.filter(isSecretField)) {
            expect(descriptor.default).toBeUndefined();
        }
    });

    it('declares none of the secrets the stream seeds for itself', () => {
        // Nothing outside the station holds one, so there is nothing for an operator to match, and
        // editing one was only ever a way off the air: Icecast and Liquidsoap adopt a new value on
        // their next restart, and a cleared one stops the stream config rendering. Declared as a
        // `string` it would be worse still, drawn in a text input as base64.
        for (const key of STREAM_SECRET_KEYS) {
            expect(findDescriptor(key), key).toBeUndefined();
        }
    });

    it('offers the air modes the parser actually accepts', () => {
        // A `select` offering a value `parseAirMode` does not recognise would write a row the
        // station silently ignores, falling back while the console shows the choice as made.
        const descriptor = findDescriptor(AIR_MODE_KEY)!;
        const offered = (descriptor.options ?? []).map(option => option.value);

        expect(offered).toEqual([...AIR_MODES]);
        for (const value of offered) {
            expect(parseAirMode(value)).toBe(value);
        }
    });

    it('offers the same defaults the resolvers fall back to', () => {
        // The whole reason `STREAM_DEFAULTS` and `DEFAULT_AIR_MODE` are named constants rather
        // than literals in two files.
        expect(findDescriptor(AIR_MODE_KEY)!.default).toBe(DEFAULT_AIR_MODE);
        expect(findDescriptor(STREAM_KEYS.title)!.default).toBe(STREAM_DEFAULTS.title);
        expect(findDescriptor(STREAM_KEYS.bitrate)!.default).toBe(STREAM_DEFAULTS.bitrate);
    });

    it('offers only log levels its own resolver leaves alone', () => {
        // The same disagreement this file exists for, on a select rather than a number: a level
        // the console offers and the resolver then clamps away is an operator choosing 6 and the
        // audio chain running at 5, with nothing anywhere saying so.
        for (const level of LOG_LEVELS) {
            const { config } = settingsConfig({ [STREAM_KEYS.logLevel]: level.value });

            expect(resolveStreamSettings(config, encryption).logLevel, level.value).toBe(Number(level.value));
        }
    });

    it('gives every select a default that is one of the options it offers', () => {
        // `parseSetting` answers an unstored key with the descriptor's default VERBATIM and the
        // console matches an option by its `value`, which is always text — so a select defaulted
        // to a number, or to a value that is not on its own menu, draws an empty box on a station
        // that has never set it. That reads as unset rather than as the default it really is,
        // which is the number-field failure above one control along.
        for (const descriptor of SETTING_DESCRIPTORS.filter(candidate => candidate.type === 'select' && candidate.default !== undefined)) {
            // A menu built at runtime from something else's rows has no options here to match.
            if (descriptor.options === undefined) continue;

            expect(
                descriptor.options.map(option => option.value),
                descriptor.key,
            ).toContain(descriptor.default);
        }
    });

    it('declares the range its own resolver clamps to', () => {
        // Same failure as the defaults above, one field along: a console that accepts a figure the
        // resolver then clamps away shows the operator a number the walk is not running on. The
        // ends are checked by asking the resolver, rather than by comparing to the constants, so
        // this fails if either side moves.
        const descriptor = findDescriptor(ANALYSIS_CONCURRENCY_KEY)!;

        expect(resolveAnalysisConcurrency(descriptor.min)).toBe(descriptor.min);
        expect(resolveAnalysisConcurrency(descriptor.max)).toBe(descriptor.max);
        expect(resolveAnalysisConcurrency(descriptor.max! + 1)).toBe(descriptor.max);
        expect(resolveAnalysisConcurrency(descriptor.min! - 1)).toBe(descriptor.min);
    });

    it('declares where a pad sits over the same range and default its resolver uses', () => {
        const descriptor = findDescriptor(PAD_LEVEL_KEY)!;
        const read = (value?: number) => padLevelDb(settingsConfig(value === undefined ? {} : { [PAD_LEVEL_KEY]: String(value) }).config);

        expect(read()).toBe(descriptor.default);
        expect(read(descriptor.min)).toBe(descriptor.min);
        expect(read(descriptor.max)).toBe(descriptor.max);
        expect(read(descriptor.min! - 1)).toBe(descriptor.min);
        expect(read(descriptor.max! + 1)).toBe(descriptor.max);
    });

    it('declares the sweep guard over the same range and default its resolver uses', () => {
        // The same disagreement again, and here it has teeth in one direction
        // specifically: a console that accepts 200 against a resolver that clamps
        // to 100 shows an operator a guard they think they turned off.
        const descriptor = findDescriptor(SWEEP_MAX_PERCENT_KEY)!;

        expect(descriptor.default).toBe(DEFAULT_SWEEP_MAX_PERCENT);
        expect(resolveSweepMaxPercent(descriptor.min)).toBe(descriptor.min);
        expect(resolveSweepMaxPercent(descriptor.max)).toBe(descriptor.max);
        expect(resolveSweepMaxPercent(descriptor.max! + 1)).toBe(descriptor.max);
        expect(resolveSweepMaxPercent(descriptor.min! - 1)).toBe(descriptor.min);
    });

    it('declares the automatic catalog walk over the same defaults and range its resolver uses', () => {
        expect(findDescriptor(CATALOG_SYNC_KEYS.auto)!.default).toBe(CATALOG_SYNC_DEFAULTS.auto);

        const every = findDescriptor(CATALOG_SYNC_KEYS.everyHours)!;
        expect(every.default).toBe(CATALOG_SYNC_DEFAULTS.everyHours);
        expect(resolveSyncEveryHours(every.min)).toBe(every.min);
        expect(resolveSyncEveryHours(every.max)).toBe(every.max);
        expect(resolveSyncEveryHours(every.max! + 1)).toBe(every.max);
        expect(resolveSyncEveryHours(every.min! - 1)).toBe(every.min);
    });

    it('declares the artist-return lean over the same defaults and range its resolver uses', () => {
        expect(findDescriptor(REDISCOVER_KEYS.artistReturn)!.default).toBe(DEFAULT_ARTIST_RETURN);

        const days = findDescriptor(REDISCOVER_KEYS.artistReturnDays)!;
        expect(days.default).toBe(DEFAULT_ARTIST_RETURN_DAYS);
        expect(clampArtistReturnDays(days.min)).toBe(days.min);
        expect(clampArtistReturnDays(days.max)).toBe(days.max);
        expect(clampArtistReturnDays(days.max! + 1)).toBe(days.max);
        expect(clampArtistReturnDays(days.min! - 1)).toBe(days.min);
        expect(days.dependsOn).toBe(REDISCOVER_KEYS.artistReturn);
        expect(findDescriptor(REDISCOVER_KEYS.deepCuts)!.default).toBe(DEFAULT_DEEP_CUTS);
    });

    it('declares the skip lean over the same defaults and range its resolver uses', () => {
        expect(findDescriptor(SKIP_LEAN_KEYS.enabled)!.default).toBe(DEFAULT_SKIP_LEAN);

        const days = findDescriptor(SKIP_LEAN_KEYS.days)!;
        expect(days.default).toBe(DEFAULT_SKIP_LEAN_DAYS);
        expect(clampSkipLeanDays(days.min)).toBe(days.min);
        expect(clampSkipLeanDays(days.max)).toBe(days.max);
        expect(clampSkipLeanDays(days.max! + 1)).toBe(days.max);
        expect(clampSkipLeanDays(days.min! - 1)).toBe(days.min);
        expect(days.dependsOn).toBe(SKIP_LEAN_KEYS.enabled);
    });

    it('declares the smart shuffle over the same defaults and range its resolver uses', () => {
        // The switch's default decides what every station that never opened the rotation card
        // sounds like, and the horizon has the sweep guard's failure: a console accepting 400 days
        // over a resolver that clamps to the history's retention.
        expect(findDescriptor(SMART_SHUFFLE_KEYS.enabled)!.default).toBe(DEFAULT_SMART_SHUFFLE);

        const days = findDescriptor(SMART_SHUFFLE_KEYS.days)!;
        expect(days.default).toBe(DEFAULT_SMART_SHUFFLE_DAYS);
        expect(clampSmartShuffleDays(days.min)).toBe(days.min);
        expect(clampSmartShuffleDays(days.max)).toBe(days.max);
        expect(clampSmartShuffleDays(days.max! + 1)).toBe(days.max);
        expect(clampSmartShuffleDays(days.min! - 1)).toBe(days.min);
        // Hidden while the switch is off, because a horizon for a lean that is not applied is a
        // number that changes nothing.
        expect(days.dependsOn).toBe(SMART_SHUFFLE_KEYS.enabled);
    });

    it('declares mixing into a playlist over the same default and range its resolver uses', () => {
        // Asked of `stationRules` with the setting as the string it is stored as, since that is
        // the only way this resolver is ever handed one.
        const every = (value: number) => stationRules(settingsConfig({ [ROTATION_KEYS.mixInEvery]: String(value) }).config).mixInEvery;

        expect(findDescriptor(ROTATION_KEYS.mixInSimilar)!.default).toBe(DEFAULT_RULES.mixInSimilar);

        const spacing = findDescriptor(ROTATION_KEYS.mixInEvery)!;
        expect(spacing.default).toBe(DEFAULT_RULES.mixInEvery);
        expect(every(spacing.min!)).toBe(spacing.min);
        expect(every(spacing.max!)).toBe(spacing.max);
        expect(every(spacing.max! + 1)).toBe(spacing.max);
        expect(every(spacing.min! - 1)).toBe(spacing.min);
        expect(spacing.dependsOn).toBe(ROTATION_KEYS.mixInSimilar);
    });

    it('bounds both analysis pauses at the ceiling the resolver enforces', () => {
        // A pace is clamped rather than rejected downstream for the same reason concurrency is, so
        // the same disagreement is available: a console taking a day-long pause between tracks and
        // a walk quietly using ten minutes.
        for (const key of [ANALYSIS_PROVIDER_PACE_KEY, ANALYSIS_LOCAL_PACE_KEY]) {
            const descriptor = findDescriptor(key)!;

            expect(descriptor.min, key).toBe(0);
            expect(resolveAnalysisPaceMs(descriptor.max, 0), key).toBe(descriptor.max);
            expect(resolveAnalysisPaceMs(descriptor.max! + 1, 0), key).toBe(descriptor.max);
        }
    });

    it('asks for each control on a type that has one', () => {
        // A `control` the form has no branch for is a field silently drawn as whatever it would
        // have been, which reads from the registry as though the better control had been applied.
        for (const descriptor of SETTING_DESCRIPTORS.filter(candidate => candidate.control !== undefined)) {
            expect(descriptor.control === 'slider' ? 'number' : 'string', descriptor.key).toBe(descriptor.type);
        }
    });

    it('gives a number a numeric default, so the console does not draw an empty box', () => {
        // `parseSetting` answers an unstored key with the descriptor's default VERBATIM, and the
        // form only prefills a number field from a number — so a numeric setting defaulted to the
        // string '8000' draws blank on a station that has never set one, which reads as unset. The
        // live example was the Icecast port, which was a `string` field holding a number.
        for (const descriptor of SETTING_DESCRIPTORS.filter(candidate => candidate.type === 'number' && candidate.default !== undefined)) {
            expect(typeof descriptor.default, descriptor.key).toBe('number');
        }
    });

    it('gives every slider the two ends one cannot be drawn without', () => {
        // A slider with an open end has no track, so the console falls back to a spinner and the
        // setting silently keeps the control it was meant to stop having. Nothing about that is
        // visible from the registry side, which is why it is asserted here rather than trusted.
        for (const descriptor of SETTING_DESCRIPTORS.filter(candidate => candidate.control === 'slider')) {
            expect(descriptor.type, descriptor.key).toBe('number');
            expect(descriptor.min, descriptor.key).toBeDefined();
            expect(descriptor.max, descriptor.key).toBeDefined();
            expect(descriptor.min!, descriptor.key).toBeLessThan(descriptor.max!);
        }
    });

    it('bounds both mixes at the share their generators clamp to', () => {
        // The disagreement the ranges above exist to stop, in the one place it was live: both
        // mixes are a share between 0 and 1, both generators hold their own `readMix` clamping to
        // that, and neither descriptor declared it — so the route took 5 and the hour ran at 1.
        // Compared against literals rather than against a resolver because `readMix` is private to
        // each generator and duplicated between them; the number that must not move is the 1.
        for (const key of [CHART_GENERATOR_KEYS.mix, SIMILAR_GENERATOR_KEYS.mix]) {
            const descriptor = findDescriptor(key)!;

            expect(descriptor.min, key).toBe(0);
            expect(descriptor.max, key).toBe(1);
            // Without this the console would ask for a share as a percentage-shaped slider and
            // store 40 where every reader multiplies by a fraction.
            expect(descriptor.unit, key).toBe('fraction');
        }
    });

    it('pairs each range with a field that can actually be its other end', () => {
        // A `rangeWith` the console cannot resolve is not a crash, it is two boxes again — so the
        // pair silently goes back to being invertible, which is the whole thing this was for. Every
        // way that can happen is checked here, because none of them is visible from the form.
        for (const lower of SETTING_DESCRIPTORS.filter(candidate => candidate.rangeWith !== undefined)) {
            const upper = findDescriptor(lower.rangeWith!);

            expect(upper, `${lower.key} ranges with ${lower.rangeWith}`).toBeDefined();
            expect(upper!.type, upper!.key).toBe('number');
            // Drawn by one form, and the settings page draws one per group: paired across two of
            // them, each end would fall back to its own control on a different card.
            expect(upper!.group, upper!.key).toBe(lower.group);
            // One track carries both handles, so a pair that disagreed about its ends would draw
            // one of them somewhere it is not allowed to be and have the route refuse it on save.
            expect(upper!.min, upper!.key).toBe(lower.min);
            expect(upper!.max, upper!.key).toBe(lower.max);
            expect(upper!.step, upper!.key).toBe(lower.step);
            expect(lower.min, lower.key).toBeDefined();
            expect(lower.max, lower.key).toBeDefined();
            // The far end is never drawn on its own, so a `dependsOn` on it would be a condition
            // nothing evaluates and a `rangeWith` would be a chain the form does not follow.
            expect(upper!.rangeWith, upper!.key).toBeUndefined();
            expect(upper!.dependsOn, upper!.key).toBeUndefined();
        }
    });

    it('leaves the far end of every range a setting the route can still refuse by name', () => {
        // The far end has no box, which makes its label easy to write as "The other end". It is
        // what `serializeSetting` puts in the message when it rejects one, and a 422 reading
        // `"The other end" cannot be higher than 8` names nothing an operator can act on.
        for (const lower of SETTING_DESCRIPTORS.filter(candidate => candidate.rangeWith !== undefined)) {
            expect(findDescriptor(lower.rangeWith!)!.label, lower.rangeWith).not.toMatch(/^The other end/);
        }
    });

    it('only offers choices on a field that can hold one of them', () => {
        // `options` on a `string` is a suggestion list and on a `select` it is the whole
        // vocabulary; on a `boolean` or a `number` it is nothing at all, drawn by no branch of the
        // form. Same for `optionsFrom`, which is the same list arriving by a different route.
        const offering = SETTING_DESCRIPTORS.filter(candidate => candidate.options !== undefined || candidate.optionsFrom !== undefined);

        for (const descriptor of offering) {
            expect(['string', 'url', 'select', 'multiselect'], descriptor.key).toContain(descriptor.type);
        }
    });

    it('leaves the MP3 bitrate open where the other two are closed', () => {
        // The distinction is `radio.liq`'s, not the console's: `%mp3(bitrate=…)` takes an
        // `int_of_string`, so any figure typed is honoured and the list is a suggestion — while
        // `%opus` and `%fdkaac` want a literal at parse time, which is why those two are a `select`
        // and a value off their list would be a setting the stream cannot keep.
        const mp3 = findDescriptor(STREAM_KEYS.bitrate)!;

        expect(mp3.type).toBe('string');
        expect((mp3.options ?? []).map(option => option.value)).toEqual([...MP3_BITRATES]);
        expect(findDescriptor(STREAM_KEYS.opusBitrate)!.type).toBe('select');
        expect(findDescriptor(STREAM_KEYS.aacBitrate)!.type).toBe('select');
    });

    it('does not know about a key nobody declared', () => {
        // Undeclared rows are ordinary — a setting arrives before its console does — and the point
        // is that this answers `undefined` rather than inventing a descriptor for one. The four
        // mixer knobs are the live example: constants in `stream.service.ts` today, and deferred
        // in [mixer-settings-in-db](https://github.com/robert-dean/deadair/discussions/20) until something can restart Liquidsoap.
        expect(findDescriptor('stream.duckGainDb')).toBeUndefined();
    });
});

describe('the station secrets and the addresses they are sent to', () => {
    it('names a real address for every secret that declares one', () => {
        // A plugin manifest is refused at load for this; the station's own form is not loaded through
        // that schema, so this is where the same question is asked of it. A `sentTo` naming nothing
        // would leave the check silently off.
        expect(sentToProblems(SETTING_DESCRIPTORS)).toEqual([]);
    });

    it('pairs the mail password with the mail server, and a sign-in secret with its issuer', () => {
        expect(findDescriptor('mail.password')?.sentTo).toBe('mail.host');
        const providers = SETTING_DESCRIPTORS.find(descriptor => descriptor.columns?.some(column => column.key === 'clientSecret'));
        expect(providers?.columns?.find(column => column.key === 'clientSecret')?.sentTo).toBe('issuer');
    });
});
