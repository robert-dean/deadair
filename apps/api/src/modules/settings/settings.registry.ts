import { ARTIST_GENRES_DEFAULT, MIX_FLOW_KEYS } from '#modules/director/mix.flow.keys.js';
import type { ConfigField } from '@deadair/plugin-sdk';
import { AIR_MODES, AIR_MODE_KEY, DEFAULT_AIR_MODE } from '#modules/playout/air.mode.js';
import { DEFAULT_LIVE_AUTOMATION, LIVE_AUTOMATION_KEY } from '#modules/playout/live.automation.js';
import {
    DEFAULT_DUCK_DEEPEST_DB,
    DEFAULT_DUCK_FADE_MS,
    DEFAULT_DUCK_SHALLOWEST_DB,
    DEFAULT_DUCK_UNDER_VOICE_DB,
    DEFAULT_LEVELING_ENABLED,
    DEFAULT_SPEECH_TRIM_DB,
    DEFAULT_TARGET_LUFS,
    DUCK_DEEPEST_KEY,
    DUCK_DEEPEST_RANGE,
    DUCK_FADE_KEY,
    DUCK_FADE_RANGE,
    DUCK_SHALLOWEST_KEY,
    DUCK_SHALLOWEST_RANGE,
    DUCK_UNDER_VOICE_KEY,
    DUCK_UNDER_VOICE_RANGE,
    LEVELING_ENABLED_KEY,
    SPEECH_TRIM_KEY,
    TARGET_LUFS_KEY,
} from '#modules/playout/gain.js';
import { BEAT_ALIGN_SETTING_KEY, DEFAULT_BEAT_ALIGN, DEFAULT_HANDOVER, HANDOVER_SETTING_KEY } from '#modules/playout/crossfade.js';
import { DEFAULT_TRACK_CACHE_MAX_BYTES, TRACK_CACHE_MAX_BYTES_KEY } from '#modules/playout/audio/track.cache.limit.js';
import {
    DEFAULT_ORPHAN_GRACE_HOURS,
    DEFAULT_SWEEP_ORPHANS,
    MINIMUM_ORPHAN_GRACE_HOURS,
    ORPHAN_GRACE_HOURS_KEY,
    SWEEP_ORPHANS_KEY,
} from '#modules/storage/orphan.sweep.js';
import { DEFAULT_RESTART_STUCK_CHAIN, RESTART_STUCK_CHAIN_KEY } from '#modules/playout/audio.chain.watchdog.js';
import { LISTENING_PROFILE_DEFAULT, LISTENING_PROFILE_KEY } from '#modules/catalog/listening.profile.service.js';
import { DEFAULT_AUTO_EXTEND, DEFAULT_RULES, MIX_IN_EVERY_RANGE, ROTATION_KEYS } from '#modules/director/rotation.rules.js';
import { DEFAULT_TEMPO_FLOW, TEMPO_FLOW_KEY } from '#modules/director/tempo.flow.js';
import { DEFAULT_HARD_MARKERS, HARD_MARKER_CUT_RANGE, HARD_MARKER_KEYS, HARD_MARKER_WAIT_RANGE } from '#modules/director/hard.marker.js';
import { DEFAULT_MAX_TRACK_SECONDS, DEFAULT_MIN_TRACK_SECONDS, TRACK_LENGTH_KEYS } from '#modules/director/track.length.js';
import { TEMPLATE_KEYS } from '#modules/director/break.templates.js';
import {
    DEFAULT_THREAD_GAP_MINUTES,
    MAX_THREAD_GAP_MINUTES,
    MIN_THREAD_GAP_MINUTES,
    THREAD_GAP_KEY,
} from '#modules/personas/persona.thread.settings.js';
import { WELCOME_KEYS, WELCOME_TEMPLATES } from '#modules/director/welcome.writer.js';
import { CHANGEOVER_KEYS, CHANGEOVER_TEMPLATES } from '#modules/director/changeover.writer.js';
import { JINGLE_KEYS, JINGLE_TEMPLATES } from '#modules/director/jingle.writer.js';
import { NEWS_KEYS, NEWS_TEMPLATES } from '#modules/director/news.break.writer.js';
import { WEATHER_BREAK_KEYS, WEATHER_TEMPLATES } from '#modules/director/weather.break.writer.js';
import {
    DEFAULT_WEATHER_DAYS,
    DEFAULT_WEATHER_IN_TALK,
    DEFAULT_WEATHER_MAX_AGE_MINUTES,
    MAX_WEATHER_DAYS,
    MAX_WEATHER_MAX_AGE_MINUTES,
    MIN_WEATHER_MAX_AGE_MINUTES,
    WEATHER_SOURCE_KEYS,
} from '#modules/director/weather.source.js';
import {
    BULLETIN_KEYS,
    DEFAULT_CATEGORY_FALLBACK,
    DEFAULT_MAX_AGE_HOURS,
    DEFAULT_READ_UPDATES,
    DEFAULT_REPEAT_WHEN_READ,
    DEFAULT_STORY_COUNT_MAX,
    DEFAULT_STORY_COUNT_MIN,
    MAX_STORY_COUNT,
} from '#modules/director/bulletin.source.js';
import { NEWS_FEEDS_KEY } from '#modules/news/news.settings.js';
import {
    BREAKING_KEYS,
    DEFAULT_BREAKING_COOLDOWN_MINUTES,
    DEFAULT_BREAKING_POLL_MINUTES,
    MAX_BREAKING_COOLDOWN_MINUTES,
    MAX_BREAKING_POLL_MINUTES,
    MIN_BREAKING_COOLDOWN_MINUTES,
    MIN_BREAKING_POLL_MINUTES,
} from '#modules/director/breaking.news.settings.js';
import { CLOCK_KEYS, NAMES_THE_TIME_DEFAULT } from '#modules/director/clock.words.js';
import { CHECK_FOR_UPDATES_DEFAULT, RELEASE_KEYS } from '#modules/station/station.release.watch.js';
import { DEFAULT_UNITS, WEATHER_KEYS } from '#modules/weather/weather.keys.js';
import { ALMANAC_KEYS, DEFAULT_LEAN } from '#modules/almanac/almanac.keys.js';
import { ALMANAC_BREAK_KEYS, ALMANAC_TEMPLATES } from '#modules/director/almanac.break.writer.js';
import { ALMANAC_SOURCE_KEYS, DEFAULT_DATE_IN_TALK } from '#modules/director/almanac.source.js';
import { TRIVIA_BREAK_KEYS, TRIVIA_TEMPLATES } from '#modules/director/trivia.break.writer.js';
import {
    BREAK_WORD_KEYS,
    DEFAULT_STORY_WORDS,
    MAX_BREAK_WORDS,
    MAX_STORY_WORDS,
    MIN_BREAK_WORDS,
    MIN_STORY_WORDS,
} from '#modules/director/break.words.js';
import { STATION_CONTEXT_KEY, STATION_IDENTITY_KEY } from '#modules/director/prompt.settings.js';
import { DEFAULT_MAX_WORDS } from '#modules/director/break.prompt.js';
import { SUSTAINING_KEYS } from '#modules/schedule/schedule.service.js';
import {
    CAP_OVERRUN_KEY,
    DEFAULT_CAP_OVERRUN,
    DEFAULT_OVERRUN_FADE_MS,
    DEFAULT_OVERRUN_MINUTES,
    OVERRUN_FADE_MS_KEY,
    OVERRUN_FADE_MS_RANGE,
    OVERRUN_MINUTES_KEY,
    OVERRUN_MINUTES_RANGE,
} from '#modules/schedule/changeover.overrun.js';
import {
    DEFAULT_MAX_OUTPUT_TOKENS,
    DEFAULT_SET_REASONING,
    MODEL_GENERATOR_DEFAULT,
    MODEL_GENERATOR_KEYS,
    MODEL_REASONS_DEFAULT,
    MODEL_SHORTLIST_DEFAULT,
} from '#modules/director/model.set.generator.js';
import { CHART_GENERATOR_KEYS, DEFAULT_CHART_MIX } from '#modules/director/chart.set.generator.js';
import { DEFAULT_SIMILAR_MIX, SIMILAR_GENERATOR_KEYS } from '#modules/director/similar.set.generator.js';
import { DEFAULT_TAG_MIX, TAG_GENERATOR_KEYS } from '#modules/director/tag.set.generator.js';
import { BRIEF_ARTIST_KEYS, DEFAULT_BRIEF_ARTIST_MIX } from '#modules/director/brief.artist.set.generator.js';
import { DEFAULT_FESTIVAL_MIX, FESTIVAL_KEYS } from '#modules/director/festival.set.generator.js';
import { SIMILARITY_ORDER_KEY } from '#modules/similarity/similarity.settings.js';
import { BRIEF_ONLY_DEFAULT, BRIEF_ONLY_KEY } from '#modules/director/set.generator.chain.js';
import { DISCOVER_DEFAULT, DISCOVER_KEY } from '#modules/director/pick.resolver.js';
import { DEFAULT_SMART_SHUFFLE, DEFAULT_SMART_SHUFFLE_DAYS, SMART_SHUFFLE_DAYS_RANGE, SMART_SHUFFLE_KEYS } from '#modules/director/smart.shuffle.js';
import { DEFAULT_SKIP_LEAN, DEFAULT_SKIP_LEAN_DAYS, SKIP_LEAN_DAYS_RANGE, SKIP_LEAN_KEYS } from '#modules/director/skip.lean.js';
import {
    ARTIST_RETURN_DAYS_RANGE,
    DEFAULT_ARTIST_RETURN,
    DEFAULT_ARTIST_RETURN_DAYS,
    DEFAULT_DEEP_CUTS,
    REDISCOVER_KEYS,
} from '#modules/director/rediscover.js';
import { ADVISORY_DEFAULT, ADVISORY_KEY } from '#modules/director/advisory.policy.js';
import { DEFAULT_BREAK_REASONING, MAX_OUTPUT_TOKENS, MODEL_WRITER_DEFAULT, MODEL_WRITER_KEYS } from '#modules/director/model.talk.break.writer.js';
import { DEFAULT_WRITER_ORDER, WRITER_ORDER_KEY } from '#modules/director/writer.order.js';
import { LLM_PLUGIN_KEY } from '#modules/llm/llm.settings.js';
import { ALWAYS_REACH_DEFAULT, MUSIC_SEARCH_KEYS } from '#modules/llm/music.search.tool.js';
import { MODEL_FACTS_DEFAULT, MODEL_FACTS_KEYS } from '#modules/enrichment/fact.extraction.service.js';
import { PERSONA_NOTES_DEFAULT, PERSONA_NOTES_KEYS } from '#modules/personas/persona.distil.service.js';
import { PERSONA_NOTE_DECAY_DEFAULT, PERSONA_NOTE_DECAY_KEY } from '#modules/personas/persona.note.decay.service.js';
import { PERSONA_STORIES_DEFAULT, PERSONA_STORIES_KEYS } from '#modules/personas/persona.story.pass.service.js';
import { DEFAULT_PERSONA_REASONING, PERSONA_MODEL_KEY, PERSONA_REASONING_KEY } from '#modules/personas/persona.writer.js';
import { MODEL_LIST_COLUMN } from '#modules/llm/model.list.js';
import {
    ANALYSIS_CONCURRENCY_KEY,
    ANALYSIS_LOCAL_PACE_KEY,
    ANALYSIS_PLUGIN_KEY,
    ANALYSIS_PROVIDER_PACE_KEY,
    DEFAULT_ANALYSIS_CONCURRENCY,
    DEFAULT_ANALYSIS_LOCAL_PACE_MS,
    DEFAULT_ANALYSIS_PROVIDER_PACE_MS,
    MAX_ANALYSIS_CONCURRENCY,
    MAX_ANALYSIS_PACE_MS,
} from '#modules/analysis/analysis.settings.js';
import { CHARTS_KEYS } from '#modules/charts/charts.keys.js';
import { ENRICHMENT_KEYS } from '#modules/enrichment/enrichment.keys.js';
import {
    LYRIC_MOODS_DEFAULT,
    LYRIC_MOODS_KEYS,
    LYRIC_SUBJECT_KEYS,
    LYRIC_SUBJECTS_DEFAULT,
    LYRICS_FETCH_DEFAULT,
    LYRICS_KEYS,
} from '#modules/lyrics/lyrics.keys.js';
import { DEFAULT_TALK_UP_SAFETY_MS, TALK_UP_DEFAULT, TALK_UP_KEYS, TALK_UP_SAFETY_RANGE } from '#modules/director/talk.up.js';
import { TALK_OUT_DEFAULT, TALK_OUT_KEYS } from '#modules/director/talk.out.js';
import { ABOUT_THE_RECORD_DEFAULT, ABOUT_THE_RECORD_KEYS } from '#modules/director/about.the.record.js';
import { MIXER_PLUGIN_KEY } from '#modules/render/mixer.settings.js';
import { TRANSCODE_PLUGIN_KEY } from '#modules/render/transcode.settings.js';
import { SHARE_COPY_DAYS_DEFAULT, SHARE_COPY_DAYS_KEY, SHARE_COPY_DAYS_MAX, SHARE_COPY_DAYS_MIN } from '#modules/render/segment.share.settings.js';
import { MAIL_DEFAULTS, MAIL_KEYS, MAX_MAIL_PORT, MIN_MAIL_PORT } from '#modules/mail/mail.settings.js';
import { INVITATION_KEYS } from '#modules/mail/mail.invitation.js';
import { SIGNIN_KEYS, SIGNIN_PROVIDER_COLUMNS, SIGNIN_PROVIDER_PRESETS } from '#modules/authentication/signin.settings.js';
import { OAUTH_DEFAULTS, OAUTH_KEYS } from '#modules/oauth/oauth.settings.js';
import {
    PAD_DUCK_KEY,
    PAD_EVERY_BOUNDS,
    PAD_EVERY_KEY,
    PAD_GAP_BOUNDS,
    PAD_GAP_KEY,
    PAD_LEVEL_BOUNDS,
    PAD_LEVEL_KEY,
    PAD_OFFER_EVERY_BOUNDS,
    PAD_OFFER_EVERY_KEY,
    PAD_UNDER_BOUNDS,
    PAD_UNDER_KEY,
    PADS_KEY,
} from '#modules/render/pad.settings.js';
import { SPEECH_PLUGIN_KEY } from '#modules/render/speech.settings.js';
import { BED_LEVEL_BOUNDS, BED_LEVEL_KEY } from '#modules/render/bed.settings.js';
import { SCRIPT_HISTORY_DEFAULTS, SCRIPT_HISTORY_KEYS } from '#modules/render/script.history.settings.js';
import {
    DEFAULT_DIALOGUE_KINDS,
    DEFAULT_DIALOGUE_MINUTES_MAX,
    DEFAULT_DIALOGUE_MINUTES_MIN,
    DEFAULT_GAP_MS,
    DEFAULT_TARGET_MINUTES_MAX,
    DEFAULT_TARGET_MINUTES_MIN,
    DEFAULT_WRITING_MODE,
    MAX_GAP_MS,
    MAX_PRODUCTION_MINUTES,
    MIN_GAP_MS,
    MIN_PRODUCTION_MINUTES,
    DEFAULT_PRODUCTION_REASONING,
    PRODUCTION_KEYS,
    PRODUCTION_MODEL_KEY,
    PRODUCTION_REASONING_KEY,
} from '#modules/productions/production.settings.js';
import {
    AAC_BITRATES,
    LOG_LEVELS,
    MP3_BITRATES,
    OPUS_BITRATES,
    STREAM_DEFAULTS,
    STREAM_KEYS,
    MAX_LISTENERS_RANGE,
    HLS_SEGMENT_COUNT_RANGE,
} from '#modules/stream/stream.settings.js';
// Deliberately NOT in `STREAM_KEYS`: that set is what `isStreamSettingKey` marks as needing the
// stream config re-rendered and the audio chain restarted, and this one is read per request by a
// middleware. Putting it there would bounce Liquidsoap to change a list the app alone consults.
import { HLS_REFUSE_DEFAULT, HLS_REFUSE_KEY } from '#modules/stream/hls.refusal.js';
import { ARCHIVE_DEFAULTS, ARCHIVE_KEYS } from '#modules/stream/archive.settings.js';
import { ACTIVITY_DEFAULTS, ACTIVITY_KEYS } from '#modules/activity/activity.settings.js';
import {
    MAX_METRICS_RETENTION_DAYS,
    MAX_OTLP_SERIES_PER_NAME,
    METRICS_DEFAULTS,
    METRICS_KEYS,
    MIN_OTLP_SERIES_PER_NAME,
    OTLP_DEFAULTS,
    OTLP_KEYS,
    OTLP_RECEIVE_DEFAULTS,
    OTLP_RECEIVE_KEYS,
} from '#modules/metrics/metrics.settings.js';
import { DEFAULT_USAGE_CURRENCY, MODEL_PRICE_COLUMNS, SPEECH_PRICE_COLUMNS, USAGE_PRICE_KEYS } from '#modules/metrics/usage.prices.js';
import { MAX_OPEN_REQUESTS, MAX_REQUEST_COOLDOWN_MINUTES, REQUESTS_DEFAULTS, REQUESTS_KEYS } from '#modules/requests/requests.settings.js';
import { DEFAULT_SWEEP_MAX_PERCENT, SWEEP_MAX_PERCENT_KEY } from '#modules/catalog/ingest/catalog.sweep.guard.js';
import { CATALOG_SYNC_DEFAULTS, CATALOG_SYNC_KEYS, MAX_SYNC_EVERY_HOURS } from '#modules/catalog/ingest/catalog.sync.schedule.js';

/**
 * What a station setting is, declared once.
 *
 * Everything an operator can change about a station that is not a plugin's own
 * business lives here: its key, what to call it, what kind of input it is, and
 * what it means when nobody has set it.
 *
 * ## Why this is a plugin's `ConfigField`
 *
 * Because a plugin's settings form and a station's settings form are the same
 * problem, and the console already renders one. `ConfigField` is not a plugin
 * concept that has been borrowed — it is a declarative description of a row in a
 * settings form, it is already JSON-safe by the boundary test, it already knows
 * about `secret` (write-only, never read back) and `select` and `dependsOn`, and
 * the alternative is a second vocabulary that starts identical and drifts.
 *
 * ## What the registry deliberately is not
 *
 * It is not where a setting is READ. Reading one is `AppConfig.get`, wherever
 * you are, because `deadair.settings` is a config layer. Each module keeps its
 * own typed resolver over that (`resolveStreamSettings`, `parseAirMode`), and
 * those resolvers are what the app runs on. This describes the same keys for the
 * benefit of a human at a console, and shares their defaults so the two cannot
 * disagree.
 *
 * It is also not a complete list of what is in the table. A row nobody declared
 * here is left exactly alone: read by whatever reads it, ignored by the console,
 * and never deleted. That matters because settings arrive before their console
 * does.
 */
export interface SettingDescriptor extends ConfigField {
    /**
     * Which part of the console owns this setting.
     *
     * A section of the settings page for all but three of them. `schedule`, `personas` and
     * `phrasings` are the exceptions and are deliberately not drawn there: what the station plays
     * between blocks is a question about the timetable, what an unnamed host is called is a question
     * about the roster, and the words the station says are a question about its voice, so each is
     * edited beside the thing it explains. See the groups' own note below.
     */
    group: SettingGroup;
    /**
     * Set on a setting that is only ever typed here, and says why: a settings file leaves it out,
     * and an import refuses it and gives the reason.
     *
     * A file can come from somebody else, and writing one of these from it can hand the station over.
     * An identity provider that vouches for the operator's address signs in as the operator, and so
     * does whoever runs the mail server an emailed sign-in link goes through. Everything in the
     * `signin` group carries it (a test holds that), and so does the mail server. So does every other
     * setting passkey sign-in reads (another test), which is the public URL. The telemetry collector
     * carries it for a different reason: the station would send its numbers and traces to a server the
     * file named. The server's own business: {@link SettingsService} takes it off what the console is
     * sent.
     */
    neverFromFile?: NeverFromFile;
}

/**
 * Why a setting is never read from a file. `signIn` decides who can sign in, `passkeyAddress` is an
 * address passkeys are accepted at, and `collector` is where the station sends its telemetry.
 */
export type NeverFromFile = 'signIn' | 'passkeyAddress' | 'collector';

/**
 * The groups there are, in the order the settings page draws the ones it draws.
 *
 * Not every group is a card on that page. `schedule` is owned by `SustainingPanel` on the schedule
 * page, `personas` by `PresenterNamePanel` on the characters page and `phrasings` by the Voice
 * page's Phrasings tab, which is why
 * `SETTINGS_SECTIONS` in `settings.shell.tsx` is a list of its own rather than this one: a
 * group that is not in that list is drawn by whoever claimed it, and a group in neither is a bug
 * `settings.registry.test.ts` cannot see. Adding one means deciding which page draws it.
 *
 * `station`, `stream` and `housekeeping` were one group until it grew to thirty-one fields under a
 * single save: ten identity fields, fifteen stream formats and HLS settings, two pieces of
 * housekeeping and four passwords, each of them a different reason to open the page. Split along
 * `SettingGroup` in `settings.types.ck`, so the wire enum and this list cannot disagree about what
 * a group is called. The passwords were a fourth group, `secrets`, until none of them was declared
 * any more; the note above `mail` below says why.
 *
 * `rotation` went the same way at forty-two fields and six boxes of phrasings: what the station
 * plays stayed, how often it talks went to `breaks`, what a bulletin reads went to `bulletins`, and
 * the words it says around them went to `phrasings`, off the settings page altogether.
 */
export const SETTING_GROUPS = [
    'station',
    'stream',
    'housekeeping',
    'mail',
    'signin',
    'telemetry',
    'rotation',
    'breaks',
    'bulletins',
    'playout',
    'render',
    'llm',
    'analysis',
    'schedule',
    'personas',
    'phrasings',
    'providers',
] as const;

export type SettingGroup = (typeof SETTING_GROUPS)[number];

/**
 * Every station setting there is.
 *
 * Ordered as an operator should meet them: what the station IS, then what puts
 * it on air, then how it speaks. The secrets the station seeds for itself are
 * deliberately absent; see the note where they used to be, above `mail`.
 */
export const SETTING_DESCRIPTORS: readonly SettingDescriptor[] = [
    // ── station ────────────────────────────────────────────────────────────────
    {
        group: 'station',
        key: STREAM_KEYS.title,
        label: 'Station name',
        type: 'string',
        default: STREAM_DEFAULTS.title,
        help: 'What players and directories show. Icecast advertises it on the mount.',
    },
    {
        group: 'station',
        key: STATION_IDENTITY_KEY,
        label: 'About the station',
        type: 'text',
        default: '',
        placeholder: 'An independent station in Atlanta playing soul, funk and the records around them, for people who stay up late.',
        help:
            'Who the station is, in a sentence or two: what it plays, who it is for, what it stands for. Every presenter is told it as background, ' +
            'above whichever show is on. Leave empty and they know only the station’s name.',
    },
    {
        group: 'station',
        key: STATION_CONTEXT_KEY,
        label: 'What is going on at the station',
        type: 'text',
        default: '',
        placeholder: 'It is our tenth birthday this week. The studio is snowed in.',
        help:
            'Anything true right now that a presenter would know: an anniversary, a fundraiser, a move. Told to every break as something to know ' +
            'rather than to say, so it comes up where it fits instead of in every link. Clear it when it stops being true.',
    },
    {
        group: 'station',
        key: WEATHER_KEYS.location,
        label: 'Where the station is',
        type: 'string',
        default: '',
        placeholder: 'Atlanta, Georgia',
        help:
            'A town or city, as you would say it on air. The station reports the weather here unless a break asks for somewhere else, so a fresh ' +
            'install needs nothing but this. Leave it empty and the station simply never mentions the weather.',
    },
    {
        group: 'station',
        key: WEATHER_KEYS.units,
        label: 'Units',
        type: 'select',
        default: DEFAULT_UNITS,
        options: [
            { value: 'metric', label: 'Celsius and km/h' },
            { value: 'imperial', label: 'Fahrenheit and mph' },
        ],
        help: 'What the station says its measurements in. Whichever service answers, this is what a listener hears.',
    },
    {
        group: 'station',
        key: CLOCK_KEYS.timezone,
        // Named for the CLOCK rather than for the place, now that the place above
        // has the other name. Both were called "Where the station is", which is
        // one label doing two jobs: a station in Atlanta reads its clock in
        // America/New_York, and neither box can be filled in from the other.
        label: 'Station timezone',
        type: 'string',
        default: '',
        // Suggestions rather than a `select`, on the console's own rule for these: the list is what
        // the OPERATOR's browser knows, and a zone their server knows and their browser does not
        // has to stay typeable. What it buys is that `Europe/Lundon` is visibly not on the list at
        // the moment it is typed, where today `stationZone` deliberately lets it through and
        // `Intl.DateTimeFormat` throws at the first break that tries to say the time.
        optionsFrom: 'intl.timeZones',
        help: "An IANA zone name such as Europe/London or America/New_York, which is what the station reads the clock in when it says the time. A station is a place and its listeners are in it, so this is deliberately not the server's zone. Leave empty to use whatever this machine is set to.",
    },
    {
        group: 'station',
        key: CLOCK_KEYS.namesTheTime,
        label: 'Let the station say the hour',
        type: 'boolean',
        default: NAMES_THE_TIME_DEFAULT,
        help: 'A break that says "just after half past four" is only true for a few minutes, so the station checks the clock before airing it and drops it if the running order arrived early. While the order runs ahead of what the station projects, that check costs almost every break that names an hour. With this off the station still says "this afternoon", which stays true for hours. Turn it back on once breaks stop being dropped for reaching their slot early.',
    },
    {
        group: 'station',
        key: RELEASE_KEYS.checkForUpdates,
        label: 'Check for new releases',
        type: 'boolean',
        default: CHECK_FOR_UPDATES_DEFAULT,
        help: 'Asks GitHub every few hours whether a newer release of deadair is out, and says so on Check-up and in the console’s header. It sends one anonymous request for the project’s public releases and nothing about this station. Off, it sends nothing at all.',
    },

    // ── stream ─────────────────────────────────────────────────────────────────
    {
        group: 'stream',
        key: STREAM_KEYS.bitrate,
        label: 'Bitrate (kbps)',
        type: 'string',
        default: STREAM_DEFAULTS.bitrate,
        // Suggestions, not a closed set, and that is the difference between this and the two
        // bitrates below: `%mp3(bitrate=…)` in `radio.liq` takes an `int_of_string`, so anything
        // typed here is honoured, where `%opus` and `%fdkaac` want a literal at parse time and are
        // therefore a menu. Offering the usual figures costs nothing and rules nothing out.
        options: MP3_BITRATES.map(value => ({ value, label: `${value} kbps` })),
        help: 'The MP3 mount, which every listener can play and which is the one the station is always on. The usual figures are offered; unlike the formats below, anything you type here is honoured.',
    },
    {
        group: 'stream',
        key: STREAM_KEYS.opusEnabled,
        label: 'Also publish Opus',
        type: 'boolean',
        default: STREAM_DEFAULTS.opusEnabled,
        help: 'The best quality per bit of any format here, and the one for a browser or a modern player. Hardware radios and car head units generally cannot play it, which is why MP3 stays whatever you choose here. The mount is the MP3 one with its extension swapped.',
    },
    {
        group: 'stream',
        key: STREAM_KEYS.opusBitrate,
        label: 'Opus bitrate (kbps)',
        type: 'select',
        default: STREAM_DEFAULTS.opusBitrate,
        options: OPUS_BITRATES.map(value => ({ value, label: `${value} kbps` })),
        help: 'A fixed set rather than free text, because the encoder takes this figure when the stream script is read and not as something it can be handed later.',
    },
    {
        group: 'stream',
        key: STREAM_KEYS.aacEnabled,
        label: 'Also publish AAC',
        type: 'boolean',
        default: STREAM_DEFAULTS.aacEnabled,
        help: 'The format that widens hardware reach: a Sonos takes MP3 or AAC and nothing else, and most players that cannot manage Opus can manage this.',
    },
    {
        group: 'stream',
        key: STREAM_KEYS.aacBitrate,
        label: 'AAC bitrate (kbps)',
        type: 'select',
        default: STREAM_DEFAULTS.aacBitrate,
        options: AAC_BITRATES.map(value => ({ value, label: `${value} kbps` })),
    },
    {
        group: 'stream',
        key: STREAM_KEYS.flacEnabled,
        label: 'Also publish FLAC',
        type: 'boolean',
        default: STREAM_DEFAULTS.flacEnabled,
        help: 'Lossless, and worth having only when the records themselves are: a FLAC of a decoded lossy file is a perfect copy of a lossy file at seven times the bandwidth. Costs roughly 900 kbps per listener.',
    },
    {
        group: 'stream',
        key: STREAM_KEYS.hlsEnabled,
        label: 'Also publish an HLS stream',
        type: 'boolean',
        default: STREAM_DEFAULTS.hlsEnabled,
        help: 'One address, carrying AAC, that survives a phone moving between wifi and mobile: the mounts above are a single connection that dies with the network, while this is ordinary web requests a player simply retries. Costs a few seconds more delay than the mounts, and one more encoder.',
    },
    {
        group: 'stream',
        key: HLS_REFUSE_KEY,
        label: 'Players the station will not serve',
        type: 'string',
        default: HLS_REFUSE_DEFAULT,
        help: 'Names from a player\'s "user agent", separated by spaces — anything matching is refused or dropped, on the HLS playlists and on the mounts alike, and is not counted as a listener. Leave empty unless something is streaming that should not be: with the station set to air only while somebody is listening, one program fetching the stream around the clock keeps it broadcasting to nobody. Use the short product name, such as `Lavf/` or `Go-http-client`, so it keeps matching when that thing updates.',
    },
    {
        group: 'stream',
        key: STREAM_KEYS.hlsSegmentSeconds,
        label: 'HLS segment length (seconds)',
        type: 'number',
        default: STREAM_DEFAULTS.hlsSegmentSeconds,
        // The bounds `resolveStreamSettings` clamps a stored row to, shared for the reason
        // every default in this file is shared.
        min: 1,
        max: 10,
        help: 'Shorter segments put a listener closer to live and cost one more request each, per listener. Below about two seconds most players stop keeping up.',
    },
    {
        group: 'stream',
        key: STREAM_KEYS.hlsSegmentCount,
        label: 'HLS segments in the playlist',
        type: 'number',
        default: STREAM_DEFAULTS.hlsSegmentCount,
        min: HLS_SEGMENT_COUNT_RANGE.min,
        max: HLS_SEGMENT_COUNT_RANGE.max,
        help: 'How much audio the station keeps listed behind the live edge. This does not change how far behind live a listener is: a player starts three segments back whatever this says. What it changes is how long a player can stall (a weak signal, a busy phone) and still pick up where it was instead of losing its place.',
    },
    {
        group: 'stream',
        key: STREAM_KEYS.archive,
        label: 'Record what airs',
        type: 'select',
        default: STREAM_DEFAULTS.archive,
        options: [
            { value: 'off', label: 'Off' },
            { value: 'live', label: 'Live shows only' },
            { value: 'all', label: 'Everything on air' },
        ],
        help: "Keeps an MP3 of what the station airs, to listen back to or cut clips from, on the Recordings page. Live shows only is one file per show, named after it. Everything on air adds the station's own programme in hourly files, about 2 GB a day if it plays around the clock. Nothing is recorded while the station is off the air, so a station set to air only when somebody is listening records only then. Saving this restarts the audio engine, a few seconds of silence for anybody listening.",
    },
    {
        group: 'stream',
        key: ARCHIVE_KEYS.retentionDays,
        label: 'Keep recordings for (days)',
        type: 'number',
        default: ARCHIVE_DEFAULTS.retentionDays,
        min: 0,
        max: 3650,
        help: 'How long a recording in the archive is kept after it ended, then swept nightly. Zero keeps every one, and a recording cannot be made again once it is gone. Recording around the clock takes about 2 GB a day.',
    },
    {
        group: 'stream',
        key: STREAM_KEYS.maxListeners,
        label: 'Most listeners on each stream',
        type: 'number',
        default: STREAM_DEFAULTS.maxListeners,
        min: MAX_LISTENERS_RANGE.min,
        max: MAX_LISTENERS_RANGE.max,
        help:
            'How many people may listen to each format at once: the MP3 stream, each extra format you have switched on, and HLS, each counted on its own. ' +
            'Somebody already listening is never cut off; only a new listener is turned away. Zero is no limit. ' +
            'Saving this restarts the stream server, which drops everyone listening for a few seconds.',
    },
    // How Icecast describes the station to players and directories. These were on the Station card,
    // beside the name, which made them read as the station's identity; nothing but Icecast and the
    // headers Liquidsoap sends it reads any of them, so they sit with the hostname, location and
    // language that are the same kind of thing.
    {
        group: 'stream',
        key: STREAM_KEYS.publicUrl,
        // `PasskeyRelyingParty` accepts a passkey at this address, so a file must not name it.
        neverFromFile: 'passkeyAddress',
        label: 'Public URL',
        type: 'url',
        default: STREAM_DEFAULTS.publicUrl,
        help: 'Where listeners reach the station, and what their players are told to fetch artwork from. Leave empty to use the console address the station was deployed with (SPA_BASE_URL). Also where the hostname is derived from when one is not set below.',
    },
    {
        group: 'stream',
        key: STREAM_KEYS.speakerUrl,
        label: 'Address for speakers',
        type: 'url',
        default: STREAM_DEFAULTS.speakerUrl,
        placeholder: 'http://192.168.1.10:8080',
        help: 'Where speakers the station plays on (Chromecast, Sonos, BluOS, DLNA) fetch the stream from. Leave empty to use the public URL. Set it to the station’s plain http:// address on your network when a speaker cannot play HTTPS (some televisions’ DLNA players cannot, Samsung’s among them, and say the file format is not supported), cannot reach the public address from inside, or should not go out to the internet and back to play a station in the same house.',
    },
    {
        group: 'stream',
        key: STREAM_KEYS.hostname,
        label: 'Advertised hostname',
        type: 'string',
        default: STREAM_DEFAULTS.hostname,
        help: 'What Icecast calls itself. Leave empty to derive it from the public URL.',
    },
    {
        group: 'stream',
        key: STREAM_KEYS.description,
        label: 'Description',
        type: 'string',
        default: STREAM_DEFAULTS.description,
        help: 'A line about the station, as Icecast advertises it. Players and directories that show one show it under the name.',
    },
    {
        group: 'stream',
        key: STREAM_KEYS.genre,
        label: 'Genre',
        type: 'string',
        default: STREAM_DEFAULTS.genre,
        help: 'The genre Icecast advertises for the station, which players and directories show beside the name.',
    },
    {
        group: 'stream',
        key: STREAM_KEYS.location,
        label: 'Location',
        type: 'string',
        default: STREAM_DEFAULTS.location,
        help: 'Where the station broadcasts from, as Icecast advertises it. Leave empty to advertise none.',
    },
    {
        group: 'stream',
        key: STREAM_KEYS.language,
        label: 'Language',
        type: 'string',
        default: STREAM_DEFAULTS.language,
        placeholder: 'en',
        help: 'The language of what is broadcast, as a BCP 47 tag such as `en`, `de` or `fr-CA`. The presenter writes in it, and it is sent to Icecast with the stream. Empty means English.',
    },
    {
        group: 'stream',
        key: STREAM_KEYS.icecastHost,
        label: 'Icecast host',
        type: 'string',
        default: STREAM_DEFAULTS.icecastHost,
        help: 'Where the app tells Liquidsoap to publish. The compose service name, not a public address.',
    },
    {
        group: 'stream',
        key: STREAM_KEYS.icecastPort,
        label: 'Icecast port',
        // A number rather than free text, so `serializeSetting` refuses one that is not. The stored
        // ROW is unchanged — it writes `String(8000)` into the same text column, and
        // `resolveStreamSettings` still reads it as the string it always was — so the only
        // difference is where a typo stops: in front of the operator, rather than in the config
        // Liquidsoap is handed on its next restart.
        type: 'number',
        // `Number(...)` rather than a literal, so this stays tied to the resolver's own fallback
        // the way every default in this file is. A `number` field needs a numeric default or the
        // console draws an empty box for a station that has never set one: `parseSetting` answers
        // an unstored key with the descriptor's default verbatim.
        default: Number(STREAM_DEFAULTS.icecastPort),
        min: 1,
        max: 65535,
    },
    {
        group: 'stream',
        key: STREAM_KEYS.logLevel,
        label: 'Audio chain log detail',
        // A select rather than a number, because Liquidsoap's 1-5 says nothing about what each
        // level is for and a spinner would offer 1, which is the level at which the station stops
        // reporting the faults somebody opened this page to read. `String(...)` for the default so
        // it matches an option's `value`: the resolver holds this as a number, the console holds
        // every option as text, and a default that matches no option draws an empty menu.
        type: 'select',
        default: String(STREAM_DEFAULTS.logLevel),
        options: LOG_LEVELS.map(level => ({ value: level.value, label: level.label })),
        help: 'How much the audio chain writes to its own log, readable under Logs. Saving this restarts the audio chain, so the stream drops for a few seconds. Debug is for leaving on and waiting for a fault to happen again, rather than for turning up while one is happening: the restart clears it. At Debug and above the audio chain also records every header of every call the station makes to it, which includes the playout bridge secret in plain text, so put it back to Normal once you have what you needed.',
    },

    // ── housekeeping ───────────────────────────────────────────────────────────
    {
        group: 'housekeeping',
        key: ACTIVITY_KEYS.retentionDays,
        label: 'Keep the activity feed for (days)',
        type: 'number',
        default: ACTIVITY_DEFAULTS.retentionDays,
        help: 'How long the station remembers its own moments: going on and off air, every time a gate silenced it, every gap that outlived the loop meant to close it. Zero keeps all of it. What aired and what the station wrote have their own lifetimes and are not touched by this.',
    },
    {
        group: 'housekeeping',
        key: METRICS_KEYS.minuteRetentionDays,
        label: 'Keep minute-by-minute trends for (days)',
        type: 'number',
        default: METRICS_DEFAULTS.minuteRetentionDays,
        min: 0,
        max: MAX_METRICS_RETENTION_DAYS,
        help: 'How long the station keeps its numbers at the minute: listeners, how long its work took, what it asked the model for. Trends over a day or two are drawn from these. Zero keeps all of them.',
    },
    {
        group: 'housekeeping',
        key: METRICS_KEYS.hourRetentionDays,
        label: 'Keep hourly trends for (days)',
        type: 'number',
        default: METRICS_DEFAULTS.hourRetentionDays,
        min: 0,
        max: MAX_METRICS_RETENTION_DAYS,
        help: 'How long the station keeps the same numbers by the hour, which is what trends over weeks and months are drawn from. The default is just over a year, so a month can be read against the same month last year. Zero keeps all of them.',
    },
    {
        group: 'telemetry',
        key: OTLP_KEYS.endpoint,
        neverFromFile: 'collector',
        label: 'OTLP collector',
        type: 'url',
        default: OTLP_DEFAULTS.endpoint,
        placeholder: 'http://collector:4318',
        help: 'Where to send the station’s numbers and traces over OpenTelemetry (OTLP over HTTP), for Grafana, Honeycomb, Datadog or your own collector. The address without a path: the station adds /v1/metrics and /v1/traces itself. Leave empty to send nothing; the Trends tab works either way.',
    },
    {
        group: 'telemetry',
        key: OTLP_KEYS.headers,
        // With its collector, or an import would ask for the headers of one it did not write. The two
        // switches below do travel: they send nothing anywhere the operator has not typed here.
        neverFromFile: 'collector',
        label: 'Headers',
        type: 'secret',
        dependsOn: OTLP_KEYS.endpoint,
        // Usually a token, and sent to that collector, so a save moving the collector elsewhere has
        // to type it again rather than hand the stored one to whatever the new address answers with.
        sentTo: OTLP_KEYS.endpoint,
        help: 'Sent with every request, written the way OTEL_EXPORTER_OTLP_HEADERS is: name=value pairs separated by commas, such as Authorization=Bearer abc123. Leave empty for a collector that takes none.',
    },
    {
        group: 'telemetry',
        key: OTLP_KEYS.exportMetrics,
        label: 'Send metrics',
        type: 'boolean',
        default: OTLP_DEFAULTS.exportMetrics,
        dependsOn: OTLP_KEYS.endpoint,
        help: 'Each minute’s listeners, work, model and library numbers, the same ones the Trends tab draws. Durations go as histograms, tokens and failures as counters, the rest as gauges. Counters and histograms are running totals (cumulative), so Prometheus takes them as they arrive.',
    },
    {
        group: 'telemetry',
        key: OTLP_KEYS.exportTraces,
        label: 'Send traces',
        type: 'boolean',
        default: OTLP_DEFAULTS.exportTraces,
        dependsOn: OTLP_KEYS.endpoint,
        help: 'What each decision did and how long it took, the same spans Check-up’s What it cost tab reads: every job as a trace, with its plugin and model calls inside it, and a link to the job that queued it. Work a console request caused is a trace of its own. Sent once a minute, with the metrics.',
    },
    {
        group: 'telemetry',
        key: OTLP_RECEIVE_KEYS.receive,
        label: 'Take metrics from other services',
        type: 'boolean',
        default: OTLP_RECEIVE_DEFAULTS.receive,
        help: 'Lets your other services send their metrics here over OTLP, to be kept and drawn on the Trends tab beside the station’s own. Point them at this station’s address followed by /api/otlp, using OTLP over HTTP with JSON (OTEL_EXPORTER_OTLP_METRICS_PROTOCOL=http/json), with an operator’s API key as an Authorization: Bearer header. Off, the address answers as though it did not exist.',
    },
    {
        group: 'telemetry',
        key: OTLP_RECEIVE_KEYS.maxSeriesPerName,
        label: 'Series kept per metric',
        type: 'number',
        default: OTLP_RECEIVE_DEFAULTS.maxSeriesPerName,
        min: MIN_OTLP_SERIES_PER_NAME,
        max: MAX_OTLP_SERIES_PER_NAME,
        dependsOn: OTLP_RECEIVE_KEYS.receive,
        help: 'How many different sets of labels one received metric may have. Beyond it, new ones are refused and the sender is told how many, so a service that labels every request with its id cannot fill the disk.',
    },
    {
        group: 'housekeeping',
        key: CATALOG_SYNC_KEYS.auto,
        label: 'Read the playlists again automatically',
        type: 'boolean',
        default: CATALOG_SYNC_DEFAULTS.auto,
        help: "The station learns what records it can play from the playlists on every music source. With this on it checks them on the schedule below, and picks up whatever was added or taken away. A playlist its source says has not changed is read again only once a week. Turn it off if checking them is still expensive for your account. Refresh on the Playlists page reads everything either way, and saving a source's settings still checks that source.",
    },
    {
        group: 'housekeeping',
        key: CATALOG_SYNC_KEYS.everyHours,
        label: 'Read the playlists every (hours)',
        type: 'number',
        default: CATALOG_SYNC_DEFAULTS.everyHours,
        // The same bounds `resolveSyncEveryHours` clamps a stored row to.
        min: 1,
        max: MAX_SYNC_EVERY_HOURS,
        help: 'How often the automatic read above happens. A record added to a playlist can take this long to reach the station unless you refresh it by hand.',
    },
    {
        group: 'housekeeping',
        key: SWEEP_MAX_PERCENT_KEY,
        label: 'Most of a library one sync may retire (%)',
        type: 'number',
        default: DEFAULT_SWEEP_MAX_PERCENT,
        // The same bounds `resolveSweepMaxPercent` clamps a stored row to, shared for the reason
        // every default in this file is shared.
        min: 1,
        max: 100,
        control: 'slider',
        help: 'Each time it reads the playlists, the station asks a music source what it still has, and stops offering whatever is no longer there. If a source suddenly does not recognise more than this much of what the station holds — which is what a library server renumbering its own ids looks like, not a library being deleted — the station refuses rather than throwing the lot away. Set it to 100 to retire whatever a sync did not see. Copies that really have gone are still dropped one at a time when their audio does not arrive.',
    },

    {
        group: 'housekeeping',
        key: SWEEP_ORPHANS_KEY,
        label: 'Delete media files nothing points at',
        type: 'boolean',
        default: DEFAULT_SWEEP_ORPHANS,
        help: 'The station keeps records, cover art and the audio of everything it has said in folders named by what the bytes hash to, and a row in the database points at each one. A file whose row has gone cannot be reached by anything ever again — nothing knows its name to ask for it — so it is dead weight. Storage on this page counts them and, with this off, that is all it does. Turn it on and the station deletes them, no sooner than the age below. Nothing with a row is ever touched, however old it is.',
    },
    {
        group: 'housekeeping',
        key: ORPHAN_GRACE_HOURS_KEY,
        label: 'Leave an unpointed-at file alone for (hours)',
        type: 'number',
        default: DEFAULT_ORPHAN_GRACE_HOURS,
        // The same floor `resolveOrphanGraceHours` clamps a stored row to, shared for the reason
        // every default in this file is shared. No maximum: keeping rubbish longer harms nothing.
        min: MINIMUM_ORPHAN_GRACE_HOURS,
        help: 'A file that has only just been written has no row yet either, for the moment between the two, and at that instant it is indistinguishable from one whose row has gone. This is how long the station waits before believing the difference. A day is far longer than anything it does — writing a break takes seconds — so the only reason to lower it is impatience, and lowering it far enough will eventually delete audio out from under the row that was about to claim it. It cannot be set below an hour.',
    },

    // ── rotation ───────────────────────────────────────────────────────────────
    // How the station programmes itself when nothing more specific is asked for.
    // A lineup may override any of these for itself, and a setlist or a feature
    // ignores all of them by definition: see `resolveRules`.
    {
        group: 'rotation',
        key: ROTATION_KEYS.repeatWindowDays,
        label: 'Do not repeat a song for (days)',
        type: 'number',
        default: DEFAULT_RULES.repeatWindowDays,
        help: 'Long enough that an afternoon holds no repeats, short enough that a modest library does not run dry. 0 turns it off.',
    },
    {
        group: 'rotation',
        key: ROTATION_KEYS.artistCooldownMinutes,
        label: 'Do not repeat an artist for (minutes)',
        type: 'number',
        default: DEFAULT_RULES.artistCooldownMinutes,
        help: 'Roughly one listening session, which is the span over which hearing the same act twice is noticeable. 0 turns it off.',
    },
    {
        group: 'rotation',
        key: SMART_SHUFFLE_KEYS.enabled,
        label: 'Smart shuffle',
        type: 'boolean',
        default: DEFAULT_SMART_SHUFFLE,
        help:
            'Records the station has aired lately are less likely to be drawn again soon, so the rotation works through more of your library ' +
            'before it comes back round. It is a lean and never a refusal: anything outside the repeat window above can still be drawn, and a ' +
            'small library still plays everything it holds. It shapes the draw from your own library, the similarity mix takes a fresher record ' +
            'from each similar artist rather than always their best known, and a model choosing records is told which ones it heard lately. ' +
            'Records by the acts a brief names, or on a festival’s bill, lean to what has never aired and then to what has been off air longest. ' +
            'Off, the draw is a plain random one that favours only what you have liked.',
    },
    {
        group: 'rotation',
        key: SMART_SHUFFLE_KEYS.days,
        label: 'How long a record stays cold after it airs (days)',
        type: 'number',
        default: DEFAULT_SMART_SHUFFLE_DAYS,
        // The resolver clamps a stored row into this range, so the console refuses the same figures
        // rather than accepting one the draw is not running on. The ceiling is the play history's own
        // retention: past it, a record that aired is indistinguishable from one that never did.
        min: SMART_SHUFFLE_DAYS_RANGE.min,
        max: SMART_SHUFFLE_DAYS_RANGE.max,
        dependsOn: SMART_SHUFFLE_KEYS.enabled,
        help:
            'A record that has just aired starts at a quarter of its usual chance of being drawn and warms up evenly until this many days ' +
            'have passed, when it is back to full. A fortnight suits most libraries. The rotation reads 120 days of play history, so that is the longest this can be. ' +
            'It does not change the order for the acts a brief or a festival names, or what a model is told, which look at all 120 days.',
    },
    {
        group: 'rotation',
        key: REDISCOVER_KEYS.artistReturn,
        label: 'Bring back artists you like',
        type: 'boolean',
        default: DEFAULT_ARTIST_RETURN,
        help:
            'An artist you have liked who has not aired for a while is drawn more often until they come back round: half again on top of the ' +
            'like itself. It reads your rating of the artist, never how often the station has played them, and it is a lean and never a ' +
            'refusal. It shapes the draw from your own library only.',
    },
    {
        group: 'rotation',
        key: REDISCOVER_KEYS.artistReturnDays,
        label: 'Days before a liked artist counts as quiet',
        type: 'number',
        default: DEFAULT_ARTIST_RETURN_DAYS,
        min: ARTIST_RETURN_DAYS_RANGE.min,
        max: ARTIST_RETURN_DAYS_RANGE.max,
        dependsOn: REDISCOVER_KEYS.artistReturn,
        help: 'Three weeks suits most libraries. The rotation reads 120 days of play history, so that is the longest this can be.',
    },
    {
        group: 'rotation',
        key: REDISCOVER_KEYS.deepCuts,
        label: 'Play deep cuts',
        type: 'boolean',
        default: DEFAULT_DEEP_CUTS,
        help:
            'A record from an album you have liked, or with another record on it you have liked, that has not aired in the 120 days of ' +
            'history the rotation reads is drawn half again as often, and the presenter can mention that it is an album track. A record ' +
            'you liked for itself is a favourite rather than a deep cut, and one with no track number is never called one. It shapes the ' +
            'draw from your own library only, and it is a lean and never a refusal.',
    },
    {
        group: 'rotation',
        key: SKIP_LEAN_KEYS.enabled,
        label: 'Play what you skip less often',
        type: 'boolean',
        default: DEFAULT_SKIP_LEAN,
        help:
            'A record you cut short with Skip is drawn less often for a while: a quarter of its usual chance at first, recovering evenly ' +
            'over the days below. Only your own Skip counts, from the console, an assistant or a chat command; a record cut because you ' +
            'disliked it, or at a change of programme, does not. It is a lean and never a refusal (a dislike is how to stop a record ' +
            'airing), and it shapes the draw from your own library only.',
    },
    {
        group: 'rotation',
        key: SKIP_LEAN_KEYS.days,
        label: 'Days a skipped record takes to recover',
        type: 'number',
        default: DEFAULT_SKIP_LEAN_DAYS,
        min: SKIP_LEAN_DAYS_RANGE.min,
        max: SKIP_LEAN_DAYS_RANGE.max,
        dependsOn: SKIP_LEAN_KEYS.enabled,
        help: 'A fortnight suits most stations. Sixty at the most: longer than that is what a dislike is for.',
    },
    {
        group: 'rotation',
        key: ROTATION_KEYS.maxPerArtist,
        label: 'Most tracks by one artist per batch',
        type: 'number',
        default: DEFAULT_RULES.maxPerArtist,
        help: '0 turns the cap off.',
    },
    {
        group: 'rotation',
        key: ROTATION_KEYS.maxPerAlbum,
        label: 'Most tracks off one release per batch',
        type: 'number',
        default: DEFAULT_RULES.maxPerAlbum,
        help: '0 turns the cap off.',
    },
    {
        group: 'rotation',
        key: TRACK_LENGTH_KEYS.minTrackSeconds,
        label: 'Shortest record the station will play (seconds)',
        type: 'number',
        default: DEFAULT_MIN_TRACK_SECONDS,
        help: 'A record shorter than this is not drawn and not aired, even by name. 60 is a reasonable floor against an interlude or a jingle nobody meant to programme. 0 turns it off.',
    },
    {
        group: 'rotation',
        key: TRACK_LENGTH_KEYS.maxTrackSeconds,
        label: 'Longest record the station will play (seconds)',
        type: 'number',
        default: DEFAULT_MAX_TRACK_SECONDS,
        help: 'A record longer than this is not drawn and not aired, even by name. 900 is a reasonable ceiling against an hour-long mix or a DJ set the catalog mistook for a single track. A record of unknown length is always let through. 0 turns it off.',
    },
    {
        group: 'rotation',
        key: ROTATION_KEYS.autoExtend,
        label: 'Keep the running order topped up',
        type: 'boolean',
        default: DEFAULT_AUTO_EXTEND,
        help: 'What a new broadcast does when it runs short, unless you say otherwise when you start one. Turning this off means a broadcast plays what is planned and then stops. It never overrules a broadcast that is already on air.',
    },
    {
        group: 'rotation',
        key: DISCOVER_KEY,
        label: 'Play records the station does not own yet',
        type: 'boolean',
        default: DISCOVER_DEFAULT,
        help: 'The library holds what your playlists carry, which is a fraction of what a provider knows. With this on, a chosen record the library has never seen is looked up at your providers, taken into the catalog and played. Turning it off makes the library the boundary again: anything outside it is skipped.',
    },
    {
        group: 'rotation',
        key: ADVISORY_KEY,
        label: 'Explicit content',
        type: 'select',
        default: ADVISORY_DEFAULT,
        options: [
            { value: 'prefer-explicit', label: 'Play the original version' },
            { value: 'prefer-clean', label: 'Prefer a clean version where there is one' },
            { value: 'clean-only', label: 'Only play records marked clean' },
        ],
        help:
            'Where a record exists both ways, which one the station reaches for. Most music has no clean version at all, ' +
            'so "prefer a clean version" is a lean rather than a promise: it still plays the original when that is all there is. ' +
            '"Only play records marked clean" is the promise, and it is strict on purpose — a record is played only if a ' +
            'provider actually said it was clean, so anything unmarked is skipped. Read what that costs you: most sources ' +
            'never say, and a library from one of those has nothing marked at all, so the station would play nothing. ' +
            'It also cannot override your own account: if the account the audio comes from has explicit content turned ' +
            'off, that decision is above this one, and the plugin says so when it connects.',
    },
    {
        group: 'rotation',
        key: CHART_GENERATOR_KEYS.mix,
        label: 'How much of each batch comes from a chart',
        type: 'number',
        default: DEFAULT_CHART_MIX,
        // The range the generator's own `readMix` clamps a stored row to, which until now was
        // documented in the help text below and enforced nowhere an operator could see: the route
        // took 5 and the generator quietly ran at 1. Declared, it is refused in front of them.
        unit: 'fraction',
        min: 0,
        max: 1,
        step: 0.05,
        control: 'slider',
        help: 'A share between 0 and 1 of each hour taken from a published chart rather than drawn from your library. 0 by default: a chart is a format, and installing a plugin that can serve one should not decide what your station sounds like. Needs a chart plugin installed, and needs "Play records the station does not own yet" on, because a chart names records your library almost certainly does not hold.',
    },
    {
        group: 'rotation',
        key: CHART_GENERATOR_KEYS.chart,
        label: 'Which chart',
        type: 'string',
        dependsOn: CHART_GENERATOR_KEYS.mix,
        help: 'The id of a chart one of your plugins offers, as listed at /charts. Leave it blank to use the first one on offer, or to let a broadcast brief naming a country or a genre choose between them.',
    },
    {
        group: 'rotation',
        key: BRIEF_ONLY_KEY,
        label: 'A brief is binding',
        type: 'boolean',
        default: BRIEF_ONLY_DEFAULT,
        help: 'Only applies while a broadcast has a brief. Normally, whatever the model and the charts cannot fill is finished by an ordinary weighted draw from your library, which has no way to read what you asked for — so an hour briefed "flamenco guitar" can end in whatever else you own. With this on the station leaves those slots empty instead and the hour runs short, which eventually means silence. Turn it on if a wrong record is worse to you than no record. The activity feed says whenever this actually cost the station something.',
    },
    {
        group: 'rotation',
        key: SIMILAR_GENERATOR_KEYS.mix,
        label: 'How much of each batch comes from similar artists',
        type: 'number',
        default: DEFAULT_SIMILAR_MIX,
        // The chart mix's range, for the chart mix's reason. Each generator holds its own copy of
        // the same `readMix`, so this is one declaration standing in front of two clamps.
        unit: 'fraction',
        min: 0,
        max: 1,
        step: 0.05,
        control: 'slider',
        help: 'A share between 0 and 1 of each hour taken from acts that resemble the ones just played, rather than drawn from your library. This is how a station stops sounding like it owns two hundred songs, so it is on by default — unlike the chart mix above, which is a format rather than a habit. 0 turns it off. Needs a similarity plugin installed, and needs "Play records the station does not own yet" on, because the point of it is acts your library does not hold.',
    },
    {
        group: 'rotation',
        key: TAG_GENERATOR_KEYS.mix,
        label: 'How much of each batch comes from records in the steered genres',
        type: 'number',
        default: DEFAULT_TAG_MIX,
        // The similar mix's range, for its reason: one more copy of the same `readMix` behind it.
        unit: 'fraction',
        min: 0,
        max: 1,
        step: 0.05,
        control: 'slider',
        help: 'Only applies while a genre steer is set. A share between 0 and 1 of each hour taken from records other listeners have tagged with the steered genres, including ones your library does not hold, so a lean toward synthwave plays more than the synthwave you own. 0 turns it off. Needs a plugin that can find records by style (MusicBrainz and ListenBrainz can, with no token), and "Play records the station does not own yet" on for anything you do not own.',
    },
    {
        group: 'rotation',
        key: BRIEF_ARTIST_KEYS.mix,
        label: "How much of each batch comes from a show's own artists",
        type: 'number',
        default: DEFAULT_BRIEF_ARTIST_MIX,
        // The similar mix's range, for its reason: one more copy of the same `readMix` behind it.
        unit: 'fraction',
        min: 0,
        max: 1,
        step: 0.05,
        control: 'slider',
        help: "When a show's brief names artists, or the show uses artist lists, a share between 0 and 1 of each hour taken from them, starting with the ones played least recently. Without it, the station tends to play the first few artists named and rarely reaches the rest. 0 turns it off and leaves them to the model. Needs a similarity plugin that can list an artist's top tracks.",
    },
    {
        group: 'rotation',
        key: FESTIVAL_KEYS.mix,
        label: "How much of a festival show comes from the festival's bill",
        type: 'number',
        default: DEFAULT_FESTIVAL_MIX,
        // The similar mix's range, for its reason: one more copy of the same `readMix` behind it.
        unit: 'fraction',
        min: 0,
        max: 1,
        step: 0.05,
        control: 'slider',
        help: "When a show is built around a festival, a share between 0 and 1 of each hour taken from the acts on its bill, starting with the ones played least recently, including acts your library does not hold yet. The rest of the hour follows the show's brief. 0 turns it off and leaves the bill to the model. Needs a similarity plugin that can list an artist's top tracks.",
    },
    {
        group: 'rotation',
        key: 'rotation.providersNote',
        label: 'Which similarity source is asked first',
        type: 'note',
        help: 'Under Providers now, beside every other job more than one plugin can do. It only matters with more than one similarity plugin enabled, and it changes whose judgement airs rather than which sources are asked.',
    },
    {
        group: 'rotation',
        key: ROTATION_KEYS.mixInSimilar,
        label: 'Mix similar records into a playlist',
        type: 'boolean',
        default: DEFAULT_RULES.mixInSimilar,
        help: 'When a playlist goes on air, put a record by an artist who sounds like one of its own in among them every few records, the way a smart shuffle does. The playlist still plays in full and in its own order around them. This is the default for a playlist, and the form that puts one on air can ask for it even with this off. A setlist or a feature never has anything mixed in. Separate from the share above, which is about the hours the station programmes for itself. Needs a similarity plugin that can name records, and "Play records the station does not own yet" on.',
    },
    {
        group: 'rotation',
        key: ROTATION_KEYS.mixInEvery,
        label: 'Playlist records between mixed-in ones',
        type: 'number',
        default: DEFAULT_RULES.mixInEvery,
        dependsOn: ROTATION_KEYS.mixInSimilar,
        min: MIX_IN_EVERY_RANGE.min,
        max: MIX_IN_EVERY_RANGE.max,
        help: "How many of the playlist's own records play between one mixed-in record and the next. Four is roughly one in five of what a listener hears. A mixed-in record never goes next to a break, so the spacing can stretch by a record where one is in the way.",
    },
    {
        group: 'rotation',
        key: REQUESTS_KEYS.enabled,
        label: 'Take listener requests',
        type: 'boolean',
        default: REQUESTS_DEFAULTS.enabled,
        help: 'Let people ask for a record from a listener app, or from a chat platform the station is connected to. A request goes in a few records from now, never next to a break, and still has to pass the station’s own rules: a record it has played lately, or one you have told it not to play, is turned down with a reason.',
    },
    {
        group: 'rotation',
        key: REQUESTS_KEYS.approval,
        label: 'Who lets a request through',
        type: 'select',
        default: REQUESTS_DEFAULTS.approval,
        dependsOn: REQUESTS_KEYS.enabled,
        options: [
            { value: 'auto', label: 'The station, by its rules' },
            { value: 'operator', label: 'An operator, one at a time' },
        ],
        help: 'With an operator, every request waits until somebody grants or declines it. One nobody decides on within the hour lapses.',
    },
    {
        group: 'rotation',
        key: REQUESTS_KEYS.cooldownMinutes,
        label: 'Minutes between one person’s requests',
        type: 'number',
        default: REQUESTS_DEFAULTS.cooldownMinutes,
        dependsOn: REQUESTS_KEYS.enabled,
        min: 0,
        max: MAX_REQUEST_COOLDOWN_MINUTES,
        help: 'How long somebody waits after a request of theirs is let through before they can ask again. A turned-down request does not count. Everybody may have only one request waiting at a time whatever this says.',
    },
    {
        group: 'rotation',
        key: REQUESTS_KEYS.maxOpen,
        label: 'Most requests waiting at once',
        type: 'number',
        default: REQUESTS_DEFAULTS.maxOpen,
        dependsOn: REQUESTS_KEYS.enabled,
        min: 1,
        max: MAX_OPEN_REQUESTS,
        help: 'Once this many are waiting or in the running order, the next person is told the request line is full. It is what stops a busy night turning into a jukebox.',
    },
    {
        group: 'rotation',
        key: REQUESTS_KEYS.dedications,
        label: 'Read dedications on air',
        type: 'boolean',
        default: REQUESTS_DEFAULTS.dedications,
        dependsOn: REQUESTS_KEYS.enabled,
        help: 'When somebody dedicates a request, the presenter says who it is from and who it is for just before it plays. A message sent with it is put in the presenter’s own words, and left out if it is not fit to broadcast; it is never read out word for word. Off, the record still plays and you can still read the dedication under Programme, Requests.',
    },
    {
        group: 'breaks',
        key: ROTATION_KEYS.breaks,
        label: 'Let the station interrupt itself',
        type: 'boolean',
        default: DEFAULT_RULES.breaks,
        help: 'Whether the station plants its own idents and talk breaks into a rotation.',
    },
    {
        group: 'breaks',
        key: ROTATION_KEYS.breakEveryMinutes,
        label: 'Minutes between breaks',
        type: 'number',
        default: DEFAULT_RULES.breakEveryMinutes,
        dependsOn: ROTATION_KEYS.breaks,
        help: 'Fifteen is around as long as a station can go without saying its own name before it sounds like a playlist. Each sort of break keeps its own spacing, so a news bulletin does not push the next ident back.',
    },
    {
        group: 'breaks',
        key: ROTATION_KEYS.jingleEveryMinutes,
        label: 'Minutes between jingles',
        type: 'number',
        default: DEFAULT_RULES.jingleEveryMinutes,
        dependsOn: ROTATION_KEYS.breaks,
        min: 0,
        max: 720,
        help:
            'A few seconds of the station saying its own name between two records, this often. Zero is off. A jingle never lands beside a ' +
            'break and a break always wins the boundary. Recordings dropped in the jingle folder, or uploaded as the jingle kind, are played ' +
            'first; with none, the station says one of its own lines, under Voice, Phrasings, ending on a hit from the soundboard if the presenter has one. ' +
            'Ten or so sounds like a commercial station; thirty is a nudge.',
    },
    {
        group: 'breaks',
        key: HARD_MARKER_KEYS.maxCutSeconds,
        label: 'Seconds a hard marker may cut',
        type: 'number',
        default: DEFAULT_HARD_MARKERS.maxCutSeconds,
        dependsOn: ROTATION_KEYS.breaks,
        min: HARD_MARKER_CUT_RANGE.min,
        max: HARD_MARKER_CUT_RANGE.max,
        help:
            'A band on the format clock switched to On the dot airs exactly at its time. When the music runs late, the record playing at that ' +
            'time is faded out early to make room, by at most this many seconds; if it would take more, the band airs when the record ends, ' +
            'as any other band does. Zero never cuts a record.',
    },
    {
        group: 'breaks',
        key: HARD_MARKER_KEYS.maxWaitSeconds,
        label: 'Seconds a hard marker may wait',
        type: 'number',
        default: DEFAULT_HARD_MARKERS.maxWaitSeconds,
        dependsOn: ROTATION_KEYS.breaks,
        min: HARD_MARKER_WAIT_RANGE.min,
        max: HARD_MARKER_WAIT_RANGE.max,
        help:
            'When the music runs early, a band switched to On the dot waits for its time rather than airing ahead of it, playing a bed ' +
            'until then: a recording of the bed kind, uploaded like any other. It waits at most this many seconds, and only when a bed ' +
            'is at least half a minute longer than the wait; otherwise it fades out the record in its way, or airs late. Where both are ' +
            'possible, the station takes whichever moves the music less. Zero never waits.',
    },
    {
        group: 'breaks',
        key: BREAK_WORD_KEYS.talk,
        label: 'Words a talk break may run to',
        type: 'number',
        default: DEFAULT_MAX_WORDS,
        dependsOn: ROTATION_KEYS.breaks,
        // The bounds `resolveBreakWords` clamps a stored row to, shared for the reason every default
        // in this file is shared. The FLOOR is the one that matters: the ceiling is not an
        // instruction and a model stops where it stops, but a break refused for being longer than
        // three words falls to the phrasings every time with nothing saying why.
        min: MIN_BREAK_WORDS,
        max: MAX_BREAK_WORDS,
        step: 10,
        control: 'slider',
        help: 'How long the presenter may talk between two records. Forty is about fifteen seconds, which is a link rather than a monologue — and it is a ceiling rather than a target, so raising it lets a character run where it has something to say instead of making every break longer. A persona given latitude of its own still gets whichever is the greater.',
    },
    {
        group: 'breaks',
        key: TALK_UP_KEYS.enabled,
        label: 'Talk up to the post',
        type: 'boolean',
        default: TALK_UP_DEFAULT,
        dependsOn: ROTATION_KEYS.breaks,
        help: 'When a link is short enough to finish before the singing starts on the next record, the presenter says it over that record’s intro instead of in the gap, landing the last word just before the first sung one. Where the singing starts comes from the record’s timed lyrics, so this does nothing until lyrics are switched on under Measurement, and a record with none is introduced in the gap as before. You can correct where the singing starts on any record’s page.',
    },
    {
        group: 'breaks',
        key: ABOUT_THE_RECORD_KEYS.enabled,
        label: 'Tell the presenter what each record is about',
        type: 'boolean',
        default: ABOUT_THE_RECORD_DEFAULT,
        dependsOn: ROTATION_KEYS.breaks,
        help: 'Shows the writer of a link the one-sentence summary a model wrote of each record, so the presenter can say something about the song rather than only its name. The presenter is never shown the lyrics themselves, and a link that quotes six words of them in a row is thrown away and written again. Needs saying what each record is about switched on under Words.',
    },
    {
        group: 'breaks',
        key: TALK_UP_KEYS.safetyMs,
        label: 'Room left around the singing (ms)',
        type: 'number',
        default: DEFAULT_TALK_UP_SAFETY_MS,
        // On breaks rather than on the talk-up, since talking over a record's end reads it too.
        dependsOn: ROTATION_KEYS.breaks,
        min: TALK_UP_SAFETY_RANGE.min,
        max: TALK_UP_SAFETY_RANGE.max,
        help: 'How long before the first sung word the presenter has to have finished when talking up to it, and how long after the last sung word before they may start when talking over a record’s end. Lyric timings are typed by people and can be a little early or late, so the default leaves a second and a half.',
    },
    {
        group: 'breaks',
        key: TALK_OUT_KEYS.enabled,
        label: 'Talk over the end of a record',
        type: 'boolean',
        default: TALK_OUT_DEFAULT,
        dependsOn: ROTATION_KEYS.breaks,
        help: 'When a link is short enough to fit between the last sung word of a record and its end, the presenter says it over that record’s outro instead of in the gap, finishing as the record finishes, and the next record starts straight after with no crossfade. Where the singing stops comes from the record’s timed lyrics and where the record ends from its measurement, so a record missing either is followed by its link in the gap as before. A link that fits over the next record’s intro is talked up there instead when that is on. The room left after the singing is the same as the one before it, above.',
    },
    {
        group: 'breaks',
        key: BREAK_WORD_KEYS.story,
        label: 'Words a story may run to',
        type: 'number',
        default: DEFAULT_STORY_WORDS,
        dependsOn: ROTATION_KEYS.breaks,
        min: MIN_STORY_WORDS,
        max: MAX_STORY_WORDS,
        step: 10,
        control: 'slider',
        help: 'How long the presenter may take over one of their own stories, when your clock asks for one. A hundred and twenty words is around three quarters of a minute. Stories are written on each persona; a character with none passes the slot over rather than filling it.',
    },
    {
        group: 'breaks',
        key: ROTATION_KEYS.welcome,
        label: 'Say hello to a new listener',
        type: 'boolean',
        default: DEFAULT_RULES.welcome,
        dependsOn: ROTATION_KEYS.breaks,
        help: 'Whether the station greets somebody who tunes in to an empty room, rather than leaving them to work out what they are listening to at the next break. It is held off for twenty minutes afterwards, so a phone changing networks does not get greeted twice.',
    },
    {
        group: 'breaks',
        key: ROTATION_KEYS.changeovers,
        label: 'Say so when the show changes',
        type: 'boolean',
        default: DEFAULT_RULES.changeovers,
        dependsOn: ROTATION_KEYS.breaks,
        help: 'Whether the station marks the timetable moving from one show to the next, or into what it plays between shows. It is said between the last record of the old show and the first of the new, by whoever presents the new one, thanking the last host when that was somebody else. Only a change the timetable makes is marked: putting something on air yourself is not.',
    },
    {
        group: 'breaks',
        key: ROTATION_KEYS.callinEveryMinutes,
        label: 'Minutes between calls',
        type: 'number',
        default: DEFAULT_RULES.callinEveryMinutes,
        min: 1,
        max: 720,
        help: 'Airtime between one call ending and the next being asked for, on a show that takes calls. Whether a show takes them is its own choice, made where it is put on air, in a schedule block or for what plays between blocks. A call is a short programme rather than a break: your host takes it, a caller answers, and the few turns go into the running order as one block, each in its own voice. Its own number rather than the break spacing, because a call runs minutes where a break runs seconds. The first call of a show is not made to wait — the count starts once one has aired.',
    },
    {
        group: 'breaks',
        key: ROTATION_KEYS.banterEveryMinutes,
        label: 'Minutes between banters',
        type: 'number',
        default: DEFAULT_RULES.banterEveryMinutes,
        min: 0,
        max: 720,
        dependsOn: ROTATION_KEYS.breaks,
        help: 'Airtime between one banter ending and the next being asked for, on a show with co-hosts. A banter is the presenters trading lines for a few minutes, made as a short programme like a call. A show gets them by having co-hosts, so a show presented by one host never does, and a show told not to talk does not either. The first banter of a show is not made to wait. 0 turns them off; a banter band on the format clock still makes one at its time.',
    },
    {
        group: 'phrasings',
        key: WELCOME_KEYS.templates,
        label: 'What the station says to a new listener',
        type: 'text',
        default: WELCOME_TEMPLATES.join('\n'),
        dependsOn: ROTATION_KEYS.welcome,
        help:
            'One phrasing per line, picked between so the station does not repeat itself. Fill in the record coming up with ' +
            '{{next.title}} and {{next.artist}}, the station with {{station.name}}, the presenter with {{dj.name}} and "good morning" and the ' +
            'like with {{greeting}}; wrap a part in [[double brackets]] to have it dropped when there is nothing to put in it; and start a ' +
            'line with # to turn it off without losing it. A greeting is deliberately not a back-announce: somebody who has just arrived ' +
            "did not hear the last record, so {{previous.*}} is not offered here. Empty restores the station's own. What a talk break says " +
            'is written on each character instead.',
    },
    {
        group: 'phrasings',
        key: CHANGEOVER_KEYS.templates,
        label: 'What the station says when the show changes',
        type: 'text',
        default: CHANGEOVER_TEMPLATES.join('\n'),
        dependsOn: ROTATION_KEYS.changeovers,
        help:
            'One phrasing per line, in the same syntax as the greetings above, with {{show.name}} for the show starting, {{outgoing.show}} for the one ending and ' +
            '{{outgoing.name}} for its host, which is only filled when that host is somebody else. The station picks a line thanking the last host when one fits, ' +
            "then one naming the new show, then one naming the old. No record is offered, before or after. Empty restores the station's own.",
    },
    {
        group: 'phrasings',
        key: JINGLE_KEYS.templates,
        label: 'What the station says in a jingle',
        type: 'text',
        default: JINGLE_TEMPLATES.join('\n'),
        dependsOn: ROTATION_KEYS.breaks,
        help:
            'One phrasing per line, in the same syntax as the greetings above, said between two records when the station has no jingle recorded. ' +
            'Keep them short: a jingle that runs past a few seconds is a talk break. Only {{station.name}} and {{dj.name}} are offered, because a ' +
            "jingle is placed well ahead and must not name a record or the time of day. Empty restores the station's own.",
    },
    {
        group: 'bulletins',
        key: BULLETIN_KEYS.storiesMin,
        label: 'Headlines in a news bulletin',
        type: 'number',
        min: 1,
        max: MAX_STORY_COUNT,
        default: DEFAULT_STORY_COUNT_MIN,
        // The two ends of one range, so one control with two handles. `storiesMax` keeps its own
        // key, its own row and its own refusal by name; what it loses is a box of its own.
        //
        // The ONLY pair drawn this way, and the reason is the width: one to eight is a track whose
        // every position is a bulletin somebody might want, where the two production lengths below
        // span one to a hundred and twenty and sit in the first tenth of it. What this buys is
        // legibility rather than correctness — `howManyStories` reads the ends as an unordered pair
        // and sorts them, exactly as `stationTargetMs` does, so an inverted range was never obeyed
        // by either of them.
        rangeWith: BULLETIN_KEYS.storiesMax,
        help: 'How many stories the station reads when the clock asks for news. A range rather than a number, because the story count is what makes one bulletin longer than the next — a fixed one is a news round that is the same shape every half hour. Around three is a headline round; a station that stops for two minutes every half hour is a news station that plays records. Put both handles on the same number for a bulletin that is always the same length.',
    },
    {
        group: 'bulletins',
        key: BULLETIN_KEYS.storiesMax,
        // Not drawn on its own: the console gives this end the far handle of the control above. The
        // label is what `serializeSetting` calls it when it refuses one, so it still has to read as
        // a whole setting rather than as "the other end".
        label: 'Headlines in a news bulletin, most',
        type: 'number',
        min: 1,
        max: MAX_STORY_COUNT,
        default: DEFAULT_STORY_COUNT_MAX,
    },
    {
        group: 'bulletins',
        key: BULLETIN_KEYS.maxAgeHours,
        label: 'How old a story may be (hours)',
        type: 'number',
        default: DEFAULT_MAX_AGE_HOURS,
        help: 'Anything older than this is not read. A feed that stopped updating yesterday would otherwise have the station reading last night as though it had just happened, and a listener cannot tell that from the station being wrong. A bulletin with nothing fresh enough is skipped rather than filled.',
    },
    {
        group: 'bulletins',
        key: BULLETIN_KEYS.categoryFallback,
        label: 'When a category has no news',
        type: 'select',
        default: DEFAULT_CATEGORY_FALLBACK,
        options: [
            { value: 'skip', label: 'Skip the slot' },
            { value: 'general', label: 'Read the general news instead' },
        ],
        help: 'What a bulletin the format clock asked for about one of your categories does when nothing unread belongs to it. Skipping keeps the slot honest: the station never reads the day’s headlines as though they were the technology news. Reading the general news fills it, introduced as the news rather than as the category. Either way the activity feed says the category ran dry.',
    },
    {
        group: 'bulletins',
        key: BULLETIN_KEYS.repeatWhenRead,
        label: 'When every fresh story has been read',
        type: 'select',
        default: DEFAULT_REPEAT_WHEN_READ,
        options: [
            { value: 'skip', label: 'Skip the slot' },
            { value: 'repeat', label: 'Repeat the oldest' },
        ],
        help: 'What a bulletin does when the feeds have nothing new since the last one. Skipping keeps the news new: a listener cannot tell this morning’s headlines read again at teatime from a station that is wrong. Repeating reads again the stories read longest ago, still within How old a story may be, presented as a round-up of the day’s headlines. The activity feed says once that bulletins have started repeating.',
    },
    {
        group: 'bulletins',
        key: BULLETIN_KEYS.readUpdates,
        label: 'Read a story again when it has moved on',
        type: 'boolean',
        default: DEFAULT_READ_UPDATES,
        help:
            'A story the station has already read is not read again under another newsroom’s headline. This lets one through when it is ' +
            'an update: published after the station read the first, with a figure in its headline the first never had, such as a death ' +
            'toll that has risen or a market that has turned. A presenter writing with a model is told it is an update and leads with what changed. Turn it ' +
            'off if late copies of a story are being read as updates.',
    },
    {
        group: 'bulletins',
        key: NEWS_FEEDS_KEY,
        label: 'The feeds a bulletin reads',
        type: 'list',
        placeholder: 'No feeds listed, so a bulletin reads every feed the station has, newest first.',
        // One column, because a row here IS a feed. The choices are the feeds the plugins currently
        // offer, resolved by the console — the cell stores the qualified id and shows the operator's
        // own name for it, which is the only form they have ever seen. It replaced a free-text box
        // holding one id typed by hand off another page, blank on every install that had one.
        columns: [{ key: 'feed', label: 'Feed', type: 'select', required: true, optionsFrom: 'station.newsFeeds' }],
        help:
            'The bulletin reads one story from each of these in turn, in this order, so a publisher who posts twenty times a day cannot crowd ' +
            'out one who posts three. A feed with nothing new is skipped and the next takes its place. Leave the list empty and the station ' +
            'reads every feed it has, newest first; a feed that is not listed is not read out, though it is still shown on the news page and ' +
            'still offered to the presenter.',
    },
    {
        group: 'bulletins',
        key: BREAKING_KEYS.feeds,
        label: 'Breaking news feeds',
        type: 'list',
        placeholder: 'No feeds listed, so the station never breaks into its programme for news.',
        // The same column and the same offer as the bulletin's own list above, and read through the
        // same `feedRoster`. Empty means OFF here rather than every feed, because a station that has
        // not chosen must not start interrupting itself on an upgrade.
        columns: [{ key: 'feed', label: 'Feed', type: 'select', required: true, optionsFrom: 'station.newsFeeds' }],
        help:
            'Every new story on these feeds is read out on its own at the next break between records, while the station is on air. ' +
            "Choose feeds that only carry what is worth stopping for, such as a publisher's breaking-news feed or local alerts: the station " +
            'does not judge how urgent a story is, so every new one on a listed feed counts. Leave the list empty to never break in.',
    },
    {
        group: 'bulletins',
        key: BREAKING_KEYS.pollMinutes,
        label: 'How often the breaking feeds are checked (minutes)',
        type: 'number',
        min: MIN_BREAKING_POLL_MINUTES,
        max: MAX_BREAKING_POLL_MINUTES,
        default: DEFAULT_BREAKING_POLL_MINUTES,
        help: 'A story reaches the air within about this long of being published, plus the record that is playing. Each check asks every listed feed once, so a shorter wait costs the publishers more requests.',
    },
    {
        group: 'bulletins',
        key: BREAKING_KEYS.cooldownMinutes,
        label: 'Least time between two breaking stories (minutes)',
        type: 'number',
        min: MIN_BREAKING_COOLDOWN_MINUTES,
        max: MAX_BREAKING_COOLDOWN_MINUTES,
        default: DEFAULT_BREAKING_COOLDOWN_MINUTES,
        help: 'After one breaking story the station waits at least this long before breaking in again. A story that arrives in the meantime is left for the next ordinary bulletin rather than held back, since by then it is no longer breaking.',
    },
    {
        group: 'phrasings',
        key: NEWS_KEYS.templates,
        label: 'How the station introduces the news',
        type: 'text',
        default: NEWS_TEMPLATES.join('\n'),
        help:
            'One phrasing per line, in the same syntax as the greetings above, with {{news.headlines}} for the stories themselves. ' +
            'The headlines are read as published and this decides only what is said around them, which is why every line has to carry ' +
            "{{news.headlines}} outside its [[optional]] parts. Empty restores the station's own.",
    },
    {
        group: 'bulletins',
        key: WEATHER_SOURCE_KEYS.days,
        label: 'How far ahead the weather looks',
        type: 'number',
        min: 0,
        max: MAX_WEATHER_DAYS,
        default: DEFAULT_WEATHER_DAYS,
        help:
            "Days. One is today's high alongside the conditions now, which is what a station between two records says. Zero is the conditions " +
            "alone. More than one is only read by a model, since the station's own phrasings mention today and no further.",
    },
    {
        group: 'bulletins',
        key: WEATHER_SOURCE_KEYS.maxAgeMinutes,
        label: 'How old a reading may be (minutes)',
        type: 'number',
        min: MIN_WEATHER_MAX_AGE_MINUTES,
        max: MAX_WEATHER_MAX_AGE_MINUTES,
        default: DEFAULT_WEATHER_MAX_AGE_MINUTES,
        help:
            'Measured at the moment the break AIRS, not when it was written: a break is written several records ahead of its slot, so a reading ' +
            'that was fresh at the keyboard can be stale on air. Anything older than this is not reported, and the slot is passed over rather ' +
            "than filled with this morning's weather. Two hours is generous on purpose — a national service can be most of an hour behind before " +
            'the station ever sees a reading, and a tighter setting silences the weather on a station that is working.',
    },
    {
        group: 'bulletins',
        key: WEATHER_SOURCE_KEYS.inTalk,
        label: 'Let the presenter mention the weather between records',
        type: 'boolean',
        default: DEFAULT_WEATHER_IN_TALK,
        help:
            'The weather is offered to the presenter on an ordinary link, to use or ignore — most breaks ignore it, and the ones that do not ' +
            'say things like "it’s sunny, get out there while it lasts" rather than reading a forecast. It needs a weather plugin, a model ' +
            'writing the breaks, and "Where the station is" set; the station’s own phrasings underneath the model never mention it. ' +
            'Figures stay held to what the service measured either way. This is separate from the weather BREAK, which a band on the format ' +
            'clock asks for and which reports the reading properly.',
    },
    {
        group: 'phrasings',
        key: WEATHER_BREAK_KEYS.templates,
        label: 'How the station gives the weather',
        type: 'text',
        default: WEATHER_TEMPLATES.join('\n'),
        help:
            'One phrasing per line, in the same syntax as the news above, with {{weather.report}} for the reading itself and ' +
            '{{weather.place}} for where it is about. The reading is a whole sentence built from what the service measured, so every line has ' +
            "to carry {{weather.report}} outside its [[optional]] parts and after a full stop. Empty restores the station's own.",
    },
    {
        group: 'bulletins',
        key: ALMANAC_SOURCE_KEYS.inTalk,
        label: 'Let the presenter mention the date between records',
        type: 'boolean',
        default: DEFAULT_DATE_IN_TALK,
        help:
            "What happened on today's date is offered to the presenter on an ordinary link, to use or ignore — most breaks ignore it, and the " +
            'ones that do not mention an anniversary in passing rather than reading a list out. It needs a plugin that can say what happened ' +
            'on a date, and a model writing the breaks; the station\u2019s own phrasings underneath the model never mention it. Anything said ' +
            'this way is spent, so a band on the format clock set to This day has one fewer entry to use. This is separate from the break ' +
            'ABOUT the date, which a band asks for and which reads an entry out properly.',
    },
    {
        group: 'phrasings',
        key: ALMANAC_BREAK_KEYS.templates,
        label: 'How the station reads the date out',
        type: 'text',
        default: ALMANAC_TEMPLATES.join('\n'),
        help:
            'One phrasing per line, in the same syntax as the weather above, with {{almanac.report}} for the entry itself and {{almanac.date}} ' +
            'for the day it is about. The entry is read as it was published and this decides only what is said around it, which is why every ' +
            "line has to carry {{almanac.report}} outside its [[optional]] parts and after a full stop. Empty restores the station's own.",
    },
    {
        group: 'phrasings',
        key: TRIVIA_BREAK_KEYS.templates,
        label: 'How the station passes on a piece of trivia',
        type: 'text',
        default: TRIVIA_TEMPLATES.join('\n'),
        help:
            'One phrasing per line, in the same syntax as the date above, with {{trivia.report}} for the fact itself and {{trivia.about}} for ' +
            'the record or artist it is about. The fact is read exactly as the station stored it, with its source, and this decides only what ' +
            'is said around it, which is why every line has to carry {{trivia.report}} outside its [[optional]] parts and after a full stop. ' +
            "Used for a trivia band on the format clock when no model is writing the breaks. Empty restores the station's own.",
    },
    {
        group: 'bulletins',
        key: ALMANAC_KEYS.lean,
        label: 'What the station picks out of the day',
        type: 'select',
        default: DEFAULT_LEAN,
        options: [
            { value: 'music', label: 'Music first, then anything' },
            { value: 'musicOnly', label: 'Music only' },
            { value: 'any', label: 'Whatever the day has' },
        ],
        help:
            'What happened on this date, for the breaks that read it out. A day usually has a few musicians in it and a great deal else, so the ' +
            'default puts the musicians first and keeps the rest behind them. Music only is the stricter reading and can leave the station with ' +
            'nothing to say on a thin day, which is a slot passed over rather than a general anniversary read out.',
    },
    {
        group: 'rotation',
        key: ROTATION_KEYS.crossfade,
        label: 'Blend one record into the next',
        type: 'boolean',
        default: DEFAULT_RULES.crossfade,
        help: "How long each blend lasts is measured from both records rather than set here, so a record that ends cold is barely ridden and one that fades is ridden as far as the next record can absorb it. An album or a sequenced setlist ignores this and stays cold by default, because its gaps are somebody else's decision.",
    },
    {
        group: 'rotation',
        key: HANDOVER_SETTING_KEY,
        label: 'Hand the bass over in a blend',
        type: 'boolean',
        default: DEFAULT_HANDOVER,
        help: 'In a blend of three seconds or more, the record that is ending thins out, and the two basslines swap rather than play on top of each other. It is heard most on a long blend between two records that clash, and the blend sits a little quieter for about a second at the swap. Shorter blends, and everything outside a blend, are not changed.',
    },
    {
        group: 'rotation',
        key: BEAT_ALIGN_SETTING_KEY,
        label: 'Start a blend on the beat',
        type: 'boolean',
        default: DEFAULT_BEAT_ALIGN,
        help: "When two records with a steady, measured beat are close enough in tempo, the blend starts on a bar line of both and lasts whole bars, so the two beats land together instead of flamming. The record that is ending stops up to a bar earlier and the next one starts up to a bar later, never outside the blend the station would have made anyway. It needs the beat tracker's measurement on both records, so most pairs blend as before, and more will as the library is measured.",
    },
    {
        group: 'rotation',
        key: TEMPO_FLOW_KEY,
        label: 'Keep neighbouring records close in tempo',
        type: 'boolean',
        default: DEFAULT_TEMPO_FLOW,
        help: 'Each batch of records the station chooses is put in an order that steps between close tempos, so more blends meet two records that sit together, and more can start on the beat. Half and double time count as the same tempo. Records without a confident tempo measurement keep their places, and an artist is never put next to themselves. Only the records the station was going to play are reordered.',
    },

    // ── playout ────────────────────────────────────────────────────────────────
    {
        group: 'playout',
        key: AIR_MODE_KEY,
        label: 'What puts the station on air',
        type: 'select',
        default: DEFAULT_AIR_MODE,
        options: [
            { value: 'audience', label: 'Only while somebody is listening' },
            { value: 'always', label: 'Whenever there is a running order' },
        ],
        help: 'Producing audio costs a fetch and a download per track, and an empty mount is the one case where nobody benefits from that. On "audience" a loaded station with no listeners is silent on purpose.',
    },
    {
        group: 'playout',
        key: LIVE_AUTOMATION_KEY,
        label: "While somebody is live, the station's own programme",
        type: 'select',
        default: DEFAULT_LIVE_AUTOMATION,
        options: [
            { value: 'standDown', label: 'Stops, and picks up at the next record afterwards' },
            { value: 'continue', label: 'Carries on underneath, unheard' },
        ],
        help: 'A presenter on the live input is on the air either way. Stopping means no records, breaks or news go on underneath them and nothing is logged as played that nobody heard; when they hand back, the station goes on from the next record in its running order. Carrying on keeps the running order moving through the show, so it is further along afterwards and its history includes what played unheard.',
    },
    {
        group: 'playout',
        key: TARGET_LUFS_KEY,
        label: 'Target loudness (LUFS)',
        type: 'number',
        default: DEFAULT_TARGET_LUFS,
        help: 'Where measured records are set before they air, so a quiet master and a loud one arrive at the same level. A record the station has not measured is left to the live leveller instead. Changing this needs the same number set in the stream config, which the player levels everything else against. Still used for the DJ even with the switch below off — nothing else corrects a break.',
    },
    {
        group: 'playout',
        key: LEVELING_ENABLED_KEY,
        label: 'Level records to the target above',
        type: 'boolean',
        default: DEFAULT_LEVELING_ENABLED,
        help: 'With this off, a record plays at whatever its own master happens to sit at instead of being corrected to the target loudness above — a quiet 1970s pressing next to a loud modern one will sit at very different volumes. The live leveller in the stream keeps running either way, so this is not the same as raw and uncorrected; it only turns off the precomputed per-record correction. Does not affect the DJ, who is always corrected.',
    },
    {
        group: 'playout',
        key: SPEECH_TRIM_KEY,
        label: 'Keep the DJ under the music by (dB)',
        type: 'number',
        default: DEFAULT_SPEECH_TRIM_DB,
        help: 'How far under the target loudness a break is aimed. Levelled to exactly the figure the records sit at, a voice arrives on top of them: loudness is a gated average and speech is the denser, more continuous signal. Raise it for a DJ that still jumps out of the hour, lower it for one that disappears, and a negative number puts the voice over the music instead. It applies from the next break, with no restart.',
    },
    {
        group: 'playout',
        key: DUCK_UNDER_VOICE_KEY,
        label: 'While the DJ talks over a record, keep the record under them by (dB)',
        type: 'number',
        default: DEFAULT_DUCK_UNDER_VOICE_DB,
        min: DUCK_UNDER_VOICE_RANGE.min,
        max: DUCK_UNDER_VOICE_RANGE.max,
        help: 'Where the music sits under the voice during a talk-over, as a distance below it. The setting above moves the voice and the music together, so this is the one for "I cannot hear the DJ over the intro": raise it to pull the record further down, lower it to leave more of the record in. It applies from the next break, with no restart.',
    },
    {
        group: 'playout',
        key: DUCK_DEEPEST_KEY,
        label: 'Never pull the record down by more than (dB)',
        type: 'number',
        default: DEFAULT_DUCK_DEEPEST_DB,
        min: DUCK_DEEPEST_RANGE.min,
        max: DUCK_DEEPEST_RANGE.max,
        help: 'A limit on the figure above for a very loud record, so a wall-of-sound chorus is turned down under the DJ rather than turned off. Zero or below; the more negative, the further a loud record may drop. It applies from the next break, with no restart.',
    },
    {
        group: 'playout',
        key: DUCK_SHALLOWEST_KEY,
        label: 'Always pull the record down by at least (dB)',
        type: 'number',
        default: DEFAULT_DUCK_SHALLOWEST_DB,
        min: DUCK_SHALLOWEST_RANGE.min,
        max: DUCK_SHALLOWEST_RANGE.max,
        help: 'How far a quiet intro dips when the DJ comes in, even though it is already under the voice, so a break is heard as the DJ arriving rather than as a voice laid over the record. Zero leaves a quiet intro where it is. Set deeper than the limit above, the limit wins and every break drops the record by exactly that much. It applies from the next break, with no restart.',
    },
    {
        group: 'playout',
        key: DUCK_FADE_KEY,
        label: 'Take this long to bring the record down and back up (ms)',
        type: 'number',
        default: DEFAULT_DUCK_FADE_MS,
        min: DUCK_FADE_RANGE.min,
        max: DUCK_FADE_RANGE.max,
        help: 'How long the music takes to drop when the DJ comes in over a record, and to come back after they stop. Shorter is a sharper cut, longer is a gentler slide that spends more of a short intro getting out of the way. A link talked up to the vocal allows for this at both ends, so a longer one leaves fewer words to fit. It applies from the next break the station times, with no restart.',
    },
    {
        group: 'playout',
        key: TRACK_CACHE_MAX_BYTES_KEY,
        label: 'Keep at most (of the station’s own copies)',
        type: 'number',
        unit: 'bytes',
        default: DEFAULT_TRACK_CACHE_MAX_BYTES,
        help: 'The station keeps every record it fetches, so playing one twice costs one download and a record can be committed to the running order the moment its audio is here. Left empty it keeps everything, which is the old behaviour; set it and the least recently played records are dropped once the total goes over. A record about to air is never dropped, and the row is kept either way, so a record that goes is simply fetched again next time it comes round.',
    },
    {
        group: 'playout',
        key: RESTART_STUCK_CHAIN_KEY,
        label: 'Restart the audio chain when it gets stuck',
        type: 'boolean',
        default: DEFAULT_RESTART_STUCK_CHAIN,
        help: 'The audio chain can stop playing what it is handed while still looking alive, which leaves listeners on the fallback bed until somebody restarts it. With this on, the station asks for it to be restarted after a minute of holding a record without playing it, or a minute of not answering at all: at most once every five minutes, and never more than three times without it coming back. Each restart is in the activity feed. Turn it off to leave a stuck chain as it is and look at it.',
    },

    // ── render ─────────────────────────────────────────────────────────────────
    {
        group: 'render',
        key: 'render.providersNote',
        label: 'Which plugin speaks, and which joins audio',
        type: 'note',
        help: 'Both are under Providers now, beside every other job more than one plugin can do — including which one the station is actually using, and what happens when the one you named is not running.',
    },
    {
        group: 'render',
        key: USAGE_PRICE_KEYS.speech,
        label: 'What each speech engine costs',
        type: 'list',
        default: '',
        placeholder: 'No prices, so Trends counts the characters spoken and not money.',
        columns: [
            { key: SPEECH_PRICE_COLUMNS.engine, label: 'Engine', type: 'select', required: true, optionsFrom: 'plugins.speech' },
            { key: SPEECH_PRICE_COLUMNS.characters, label: 'Price per million characters', type: 'string', placeholder: '150.00' },
        ],
        help:
            'For an engine that bills by the character, such as ElevenLabs, so Trends can say what the station’s voice cost. Work it out from your plan: its price divided by the characters it includes, times a million. ' +
            'Every character the engine is handed counts, voice previews and samples as well as breaks, and a price applies from the next one spoken. An engine you run yourself needs no row. ' +
            'The currency is the one set under Words.',
    },
    {
        group: 'render',
        key: PADS_KEY,
        label: 'Let the station use its soundboard',
        type: 'boolean',
        default: true,
        help: 'Whether a presenter with a board may hit a pad at all. On covers both halves \u2014 a character being told what it has to hand, and the station putting one in by itself when the words were written without a model. A character with no board is unaffected either way.',
    },
    {
        group: 'render',
        key: PAD_EVERY_KEY,
        label: 'Put one in every N breaks',
        type: 'number',
        default: PAD_EVERY_BOUNDS.default,
        min: PAD_EVERY_BOUNDS.min,
        max: PAD_EVERY_BOUNDS.max,
        control: 'slider',
        help: 'How far apart the station puts a soundboard hit into a break it wrote without a model. Zero switches that off while leaving a character free to reach for one itself. Lower than about four and the station is a jingle package rather than a presenter: a hit every other break is a noise roughly every ninety seconds of speech.',
    },
    {
        group: 'render',
        key: PAD_OFFER_EVERY_KEY,
        label: 'Rest a character’s soundboard for N breaks after a hit',
        type: 'number',
        default: PAD_OFFER_EVERY_BOUNDS.default,
        min: PAD_OFFER_EVERY_BOUNDS.min,
        max: PAD_OFFER_EVERY_BOUNDS.max,
        control: 'slider',
        help: 'After a talk break that hit a pad, this many talk breaks are written without the presenter being told about their board at all. A character shown a soundboard reaches for it in most breaks whatever it is asked, so this is the only thing that keeps a drop a punchline. Zero offers the board on every talk break.',
    },
    {
        group: 'render',
        key: PAD_GAP_KEY,
        label: 'Space around a soundboard hit (ms)',
        type: 'number',
        default: PAD_GAP_BOUNDS.default,
        min: PAD_GAP_BOUNDS.min,
        max: PAD_GAP_BOUNDS.max,
        help: 'How much silence sits either side of a drop when a break is joined around one. Much shorter than the pause between a production\u2019s turns, and for the opposite reason: a rimshot lands on the beat after the line, and a fifth of a second in front of it is a presenter who missed their own cue. Zero butts it straight against the words.',
    },
    {
        group: 'render',
        key: PAD_UNDER_KEY,
        label: 'Land a hit under the words by (ms)',
        type: 'number',
        default: PAD_UNDER_BOUNDS.default,
        min: PAD_UNDER_BOUNDS.min,
        max: PAD_UNDER_BOUNDS.max,
        help: 'Zero is a sting: the sound follows the line. Above zero it starts that far before the words end and plays ON them, with nothing moved \u2014 which is funnier when it lands and is a timing judgement about your own phrasings rather than one the station can make for you. A hit at the very start of a break always follows, because there are no words in front of it.',
    },
    {
        group: 'render',
        key: PAD_DUCK_KEY,
        label: 'Duck the words under a hit by (dB)',
        type: 'number',
        default: 0,
        min: -24,
        max: 0,
        control: 'slider',
        help: 'How far to pull the speech down for the length of an overlaid hit, and only for that. Zero is right for the short loud drop this is nearly always used for: ducking under a rimshot that did not need it makes the presenter sound like they flinched. Worth setting for something longer running under a break.',
    },
    {
        group: 'render',
        key: PAD_LEVEL_KEY,
        label: 'Sit a hit under the words by (dB)',
        type: 'number',
        default: PAD_LEVEL_BOUNDS.default,
        min: PAD_LEVEL_BOUNDS.min,
        max: PAD_LEVEL_BOUNDS.max,
        control: 'slider',
        help: 'How loud an overlaid hit plays against the speech it lands on, judged from how loud the sound measured rather than how loud whoever made it mastered it. Six under is audible as a second thing and never louder than what is being said. A short sound the analyzer could not put a figure on plays as it is, and so does every hit on a station with no analyzer.',
    },
    {
        group: 'render',
        key: BED_LEVEL_KEY,
        label: 'Sit a music bed under the words by (dB)',
        type: 'number',
        default: BED_LEVEL_BOUNDS.default,
        min: BED_LEVEL_BOUNDS.min,
        max: BED_LEVEL_BOUNDS.max,
        control: 'slider',
        help: 'How loud a music bed plays under a break, judged from how loud the bed measured. Eighteen under is there without ever getting in the way of a word. Beds are recordings of the kind bed in the library; a show with beds of its own airs those, and a show with none airs the ones scoped to nobody. A bed nobody has measured is taken to be mastered like a streaming record.',
    },
    {
        group: 'render',
        key: SCRIPT_HISTORY_KEYS.retentionDays,
        label: 'Keep what the station wrote for (days)',
        type: 'number',
        default: SCRIPT_HISTORY_DEFAULTS.retentionDays,
        help: 'Every break the station wrote, including the attempts that came to nothing, kept for this long and then swept nightly. Zero keeps all of it. This is the only record of what was said once a segment has been rewritten or deleted, so it is worth more than it costs.',
    },
    {
        group: 'render',
        key: SHARE_COPY_DAYS_KEY,
        label: 'Keep copies listeners share for (days)',
        type: 'number',
        default: SHARE_COPY_DAYS_DEFAULT,
        min: SHARE_COPY_DAYS_MIN,
        max: SHARE_COPY_DAYS_MAX,
        help: 'When somebody shares a break, the station makes a small copy to send and keeps it for this many days after the last time anybody asked for it, then sweeps it nightly. Every copy can be made again, so there is no setting that keeps them forever.',
    },
    {
        group: 'render',
        key: PRODUCTION_KEYS.writingMode,
        label: 'How much to write a production',
        type: 'select',
        options: [
            { value: 'quick', label: 'Quick — one draft per beat' },
            { value: 'outlined', label: 'Outlined — plan it, then write it' },
            { value: 'polished', label: 'Polished — plan, write, then check and fix' },
        ],
        default: DEFAULT_WRITING_MODE,
        help: 'How many passes a production gets when nobody says otherwise. The outline is what makes something a programme rather than a run of beats; the check is arithmetic rather than another opinion, and it costs one more model call per beat that failed something. Each production can override this when it is asked for.',
    },
    {
        group: 'render',
        key: PRODUCTION_KEYS.targetMinutesMin,
        label: 'How long a production runs, shortest (minutes)',
        type: 'number',
        // Deliberately NOT a `rangeWith` pair, unlike the news headlines above, and the difference
        // is the width rather than the shape: 1 to 120 with a station sitting at 8 to 12 puts both
        // handles in the first tenth of a track, so nine tenths of it is unreachable ground and the
        // exact figure an operator has in mind is a pixel. `MAX_PRODUCTION_MINUTES` is a TYPO GUARD
        // — two hours is where a length becomes a block nothing can be scheduled around — and a
        // guard makes a bad extent for a control. Nothing is lost by leaving these as boxes:
        // `stationTargetMs` reads the two ends as an unordered pair, so a range typed the wrong way
        // round is sorted rather than obeyed.
        min: MIN_PRODUCTION_MINUTES,
        max: MAX_PRODUCTION_MINUTES,
        default: DEFAULT_TARGET_MINUTES_MIN,
        help: 'The length a production is commissioned at, which decides how many beats it has and how long each one is. A range rather than a number, because a strand that is always exactly the same length is the one thing about a schedule a listener notices without being able to say why. Nothing about the timing is left to the model: asked to decide for itself it gives one subject one beat, which at ten minutes is a single beat asked to carry more words than any one answer contains.',
    },
    {
        group: 'render',
        key: PRODUCTION_KEYS.targetMinutesMax,
        label: 'How long a production runs, longest (minutes)',
        type: 'number',
        min: MIN_PRODUCTION_MINUTES,
        max: MAX_PRODUCTION_MINUTES,
        default: DEFAULT_TARGET_MINUTES_MAX,
        help: 'The other end. Set both to the same number for a strand that is always the same length.',
    },
    {
        group: 'render',
        key: PRODUCTION_KEYS.dialogueMinutesMin,
        label: 'How long a call-in runs, shortest (minutes)',
        type: 'number',
        // Boxes for the reason the pair above is, and more so: a call sits at 2 to 3 minutes out of
        // the same 1 to 120, which is the first fortieth of a track.
        min: MIN_PRODUCTION_MINUTES,
        max: MAX_PRODUCTION_MINUTES,
        default: DEFAULT_DIALOGUE_MINUTES_MIN,
        help: 'Its own range, because a turn is a fraction of a beat: ten minutes of conversation is dozens of turns of a phone call rather than a longer one. Two to three minutes is a call.',
    },
    {
        group: 'render',
        key: PRODUCTION_KEYS.dialogueMinutesMax,
        label: 'How long a call-in runs, longest (minutes)',
        type: 'number',
        min: MIN_PRODUCTION_MINUTES,
        max: MAX_PRODUCTION_MINUTES,
        default: DEFAULT_DIALOGUE_MINUTES_MAX,
        help: 'The other end. Set both to the same number for a phone-in that is always the same length.',
    },
    {
        group: 'render',
        key: PRODUCTION_KEYS.gapMs,
        label: 'Pause between turns (ms)',
        type: 'number',
        min: MIN_GAP_MS,
        max: MAX_GAP_MS,
        default: DEFAULT_GAP_MS,
        help: 'A production is written one beat at a time and then joined into a single piece of audio, and this is the silence put between the beats. Each one is trimmed to where it actually starts and stops first, so this is the whole pause rather than an addition to whatever the voice left behind. Two hundred is a beat between turns; past a second it is a break in the programme. It needs something set under "Join audio with" above, and a station without one hears its productions as separate beats.',
    },
    {
        group: 'render',
        key: PRODUCTION_KEYS.dialogueKinds,
        label: 'Which productions have callers',
        type: 'string',
        default: DEFAULT_DIALOGUE_KINDS,
        // A set, and it always was: `dialogueKinds()` splits this on commas and trims each one. The
        // stored value is unchanged — the form splits and joins — and what it stops is the failure
        // a one-line list always has, where a stray comma or a doubled space is a kind the station
        // quietly does not have and nothing anywhere says so.
        control: 'tags',
        help: 'Kinds of production that put somebody on the phone, one per entry. One of these is written as a conversation instead of a talk: the presenter opens, a caller answers, the presenter comes back, and each turn is spoken in its own voice. Who rings in is drawn from the callers on the personas page, least recently heard first, and a station with none simply makes the programme with one voice.',
    },

    // ── llm ────────────────────────────────────────────────────────────────────
    {
        group: 'llm',
        key: 'llm.providersNote',
        label: 'Which plugin the station asks for words',
        type: 'note',
        help: 'Under Providers now, beside every other job more than one plugin can do. The models below are the ones that plugin offers, so setting it there changes what this page can choose from.',
    },
    {
        group: 'llm',
        key: MODEL_WRITER_KEYS.enabled,
        label: 'Let a model write the talk breaks',
        type: 'boolean',
        default: MODEL_WRITER_DEFAULT,
        help: 'With this off the station writes its own breaks from the phrasings above, which it does instantly and cannot fail at. With it on the model writes them and those phrasings become the floor underneath: a model that is slow, missing or rambling costs a better sentence rather than a silent station.',
    },
    {
        group: 'llm',
        key: WRITER_ORDER_KEY,
        label: 'Who is asked first',
        type: 'select',
        default: DEFAULT_WRITER_ORDER,
        dependsOn: MODEL_WRITER_KEYS.enabled,
        options: [
            { value: 'model', label: 'The model, with the phrasings underneath' },
            { value: 'station', label: 'The phrasings, with the model underneath' },
        ],
        help: "Which writer gets each break first. The model first is the usual way round. Putting the station's own words first airs the phrasings, the headlines as published and your stories as written, and asks the model only where those have nothing to say. Every kind of break follows this, and a show can choose otherwise on the schedule or on Desk, Plan.",
    },
    {
        group: 'llm',
        key: MODEL_WRITER_KEYS.model,
        label: 'Models for a talk break',
        type: 'list',
        default: '',
        dependsOn: MODEL_WRITER_KEYS.enabled,
        columns: [{ key: MODEL_LIST_COLUMN, label: 'Model', type: 'select', required: true, optionsFrom: 'llm.models' }],
        help: "Per call rather than plugin config, so a big model for a show and a small one for a link is expressible. List the models to try, in order: the first one that answers is used, and one that fails before answering is passed over for the next, and asked last for a minute after. Leave the list empty for the plugin's own default.",
    },
    {
        group: 'llm',
        key: MODEL_WRITER_KEYS.reasoning,
        label: 'How hard the break model thinks',
        type: 'select',
        default: DEFAULT_BREAK_REASONING,
        dependsOn: MODEL_WRITER_KEYS.enabled,
        options: [
            { value: 'none', label: 'Not at all' },
            { value: 'low', label: 'A little' },
            { value: 'medium', label: 'Some' },
            { value: 'high', label: 'A lot' },
        ],
        help: 'A break is a sentence or two, so it rarely needs a model to reason first. Some models think at length even on A little and run out of room before they say anything, which the log reports as "used its whole answer thinking"; Not at all is the fix for those. Only reaches the model if the language model plugin\'s own effort setting is Auto.',
    },
    {
        group: 'llm',
        key: MODEL_WRITER_KEYS.maxTokens,
        label: 'Room for a break',
        type: 'number',
        default: MAX_OUTPUT_TOKENS,
        dependsOn: MODEL_WRITER_KEYS.enabled,
        help: 'How many tokens the model gets for one break, thinking included. The answer itself is well under a hundred, so the rest is room to think. Raise it if the log says the model used its whole answer thinking and you want it to keep thinking; the cost is a slower break.',
    },
    // Who the station sounds like was a setting here and is now a row in `deadair.personas`, with
    // its own page: a character has to reach the phrasings and the voice as well as the prompt, and
    // a `ConfigField` describes one row of a form rather than a list an operator switches between.
    {
        group: 'llm',
        key: MODEL_GENERATOR_KEYS.enabled,
        label: 'Let a model choose what plays',
        type: 'boolean',
        default: MODEL_GENERATOR_DEFAULT,
        help: 'With this off the station picks by rule: a weighted draw shaped by the repeat window, the artist cooldown and your ratings. With it on the model chooses first and that draw finishes whatever it did not — a model that names six good records has done most of the job, so a partial answer is kept rather than thrown away. It chooses from your library and from your providers, and a record you do not own yet is fetched when it is picked.',
    },
    {
        group: 'llm',
        key: LISTENING_PROFILE_KEY,
        label: 'Lean on what you listen to elsewhere',
        type: 'boolean',
        default: LISTENING_PROFILE_DEFAULT,
        help: 'Shows the model the artists and styles you play most at a music provider that can say, Spotify for now, and who you played there in the last few days, so it leans toward them where they suit the brief. Records the station aired itself are left out of what you played. It counts for less than what you have rated, your dislikes still win, and a presenter is told not to mention it on air. It asks the provider about once an hour.',
    },
    {
        group: 'llm',
        key: MUSIC_SEARCH_KEYS.alwaysReach,
        label: 'Always search your providers',
        type: 'boolean',
        default: ALWAYS_REACH_DEFAULT,
        dependsOn: MODEL_GENERATOR_KEYS.enabled,
        help: 'Off, the station searches your own library and only reaches your providers when it comes up short — which is nearly always the right thing, and is not the only way a record gets found: anything the model names is fetched whether a provider was searched or not. On, every search asks your providers too, which finds more and costs a request each time. Worth turning on if your library is small and you want the model choosing from everything; worth leaving off if a provider rate-limits you, or if talk breaks start feeling slow, since they share this search.',
    },
    {
        group: 'llm',
        key: MODEL_GENERATOR_KEYS.model,
        label: 'Models for choosing records',
        type: 'list',
        dependsOn: MODEL_GENERATOR_KEYS.enabled,
        default: '',
        columns: [{ key: MODEL_LIST_COLUMN, label: 'Model', type: 'select', required: true, optionsFrom: 'llm.models' }],
        help: "Separate from the talk break's model on purpose: programming an hour is a research task and writing a link is not, so the two are worth sizing differently. List the models to try, in order: the first one that answers is used, and one that fails before answering is passed over for the next, and asked last for a minute after. Leave the list empty for the plugin's own default.",
    },
    {
        group: 'llm',
        key: MODEL_GENERATOR_KEYS.shortlist,
        label: 'Choose from a list when the brief names its artists',
        type: 'boolean',
        default: MODEL_SHORTLIST_DEFAULT,
        dependsOn: MODEL_GENERATOR_KEYS.enabled,
        help: 'On, a brief that names its artists is programmed from a numbered list the station builds itself: records by those artists and a few who sound like them, from your library and from what your providers have said, with anything that played too recently, any artist who just played and anything you dislike already taken out. The model answers with numbers, which is far quicker than searching and writing out titles, and every record it picks can play. It can still search for something the list lacks, such as a song the brief names by title. Off, or for a brief that names no artists, the model searches as it always has.',
    },
    {
        group: 'llm',
        key: MODEL_GENERATOR_KEYS.reasons,
        label: 'Say why each record was picked',
        type: 'boolean',
        default: MODEL_REASONS_DEFAULT,
        dependsOn: MODEL_GENERATOR_KEYS.enabled,
        help: 'On, the model writes one short sentence beside each record it picks, saying why it belongs in the set, and Check-up, As run shows it under the record when it airs. It costs the model more to write on every refill, which is the slowest thing the station asks of it, so watch how long refills take after turning it on. Records the station chooses itself, when the model does not, never have a reason: there is nothing honest to say.',
    },
    {
        group: 'llm',
        key: MODEL_GENERATOR_KEYS.maxTokens,
        label: 'Room to answer with',
        type: 'number',
        default: DEFAULT_MAX_OUTPUT_TOKENS,
        dependsOn: MODEL_GENERATOR_KEYS.enabled,
        help: 'How many tokens the model gets for one hour of programming. Two dozen records of JSON is small, so nearly all of this is room to think in — and a model that runs out mid-thought answers with nothing at all rather than with a short list. Raise it if the log says the model ran out of room; a reasoning model on a long brief can want several times this. The cost of setting it too high is a slower refill, which nobody is waiting on.',
    },
    {
        group: 'llm',
        key: MODEL_GENERATOR_KEYS.reasoning,
        label: 'How hard the programming model thinks',
        type: 'select',
        default: DEFAULT_SET_REASONING,
        dependsOn: MODEL_GENERATOR_KEYS.enabled,
        options: [
            { value: 'none', label: 'Not at all' },
            { value: 'low', label: 'A little' },
            { value: 'medium', label: 'Some' },
            { value: 'high', label: 'A lot' },
        ],
        help: 'Choosing the next hour from a list the station has already screened rarely needs a model to reason first, and a model that thinks at length can spend its whole time doing it and choose nothing, which the log reports as "ran out of time before the model named any records". Not at all is the fix for those. Raise it for a model that answers well and quickly when it thinks. Only reaches the model if the language model plugin\'s own effort setting is Auto.',
    },
    // What the station plays was a setting here and is now the persona's own `music` line, beside
    // the character that plays it: choosing a persona is one decision about who the station is, and
    // splitting the voice from the programming across two pages made it three.
    {
        group: 'llm',
        key: MODEL_FACTS_KEYS.enabled,
        label: 'Let a model find trivia in the articles',
        type: 'boolean',
        default: MODEL_FACTS_DEFAULT,
        help: 'The station already keeps the opening line of every article it has read, which needs no model and cannot be wrong. With this on a model reads further in for the things that line cannot carry — a film it was used in, who played on it, what it was banned for — and a second call checks each one against the exact words that state it, dropping anything the article does not say outright. It runs in the background at the lowest priority, so a talk break always gets the model first, and it will take days rather than minutes to work through a library.',
    },
    {
        group: 'llm',
        key: MODEL_FACTS_KEYS.model,
        label: 'Models for reading articles',
        type: 'list',
        dependsOn: MODEL_FACTS_KEYS.enabled,
        default: '',
        columns: [{ key: MODEL_LIST_COLUMN, label: 'Model', type: 'select', required: true, optionsFrom: 'llm.models' }],
        help: "Reading is the one job here where nothing is waiting, so this is the place a slower and more careful model costs you nothing. List the models to try, in order: the first one that answers is used, and one that fails before answering is passed over for the next, and asked last for a minute after. Leave the list empty for the plugin's own default.",
    },
    {
        group: 'llm',
        key: LYRIC_MOODS_KEYS.enabled,
        label: 'Let a model judge what mood each record is in',
        type: 'boolean',
        default: LYRIC_MOODS_DEFAULT,
        help: 'A model reads each record’s lyrics, and where the station can search the web, what is written about it, and judges how much of it is love, happiness, comfort, sadness, loneliness, anger or fear. A schedule slot can then lean toward one of those. A judgement like this is often wrong about a single record, so it only ever makes a fitting record a little more likely to be picked and never keeps one off the air. It runs in the background at the lowest priority, so a talk break always gets the model first, and it will take days rather than minutes to work through a library.',
    },
    {
        group: 'llm',
        key: LYRIC_MOODS_KEYS.model,
        label: 'Models for judging moods',
        type: 'list',
        dependsOn: LYRIC_MOODS_KEYS.enabled,
        default: '',
        columns: [{ key: MODEL_LIST_COLUMN, label: 'Model', type: 'select', required: true, optionsFrom: 'llm.models' }],
        help: "Nothing is waiting on a mood, so a slower and more careful model costs you nothing here. List the models to try, in order: the first one that answers is used, and one that fails before answering is passed over for the next, and asked last for a minute after. Leave the list empty for the plugin's own default.",
    },
    {
        group: 'llm',
        key: MIX_FLOW_KEYS.artistGenres,
        label: 'Let a model name a genre for bands that have none',
        type: 'boolean',
        default: ARTIST_GENRES_DEFAULT,
        help: 'A show’s mix flow sorts and counts records by their band’s main genre, the first genre the band’s enrichment lists. Some bands have none, so their records match no genre and slip past a limit on one. With this on, a model names a main genre for each of those bands, once, and the station keeps the answer. A genre from enrichment always wins over it. It runs in the background at the lowest priority, so a talk break always gets the model first.',
    },
    {
        group: 'llm',
        key: MIX_FLOW_KEYS.genreModel,
        label: 'Models for naming genres',
        type: 'list',
        dependsOn: MIX_FLOW_KEYS.artistGenres,
        default: '',
        columns: [{ key: MODEL_LIST_COLUMN, label: 'Model', type: 'select', required: true, optionsFrom: 'llm.models' }],
        help: "Nothing is waiting on a band's genre, so a slower and more careful model costs you nothing here. List the models to try, in order: the first one that answers is used. Leave the list empty for the plugin's own default.",
    },
    {
        group: 'llm',
        key: MIX_FLOW_KEYS.judgeModel,
        label: 'Models for a show’s AI judge',
        type: 'list',
        default: '',
        columns: [{ key: MODEL_LIST_COLUMN, label: 'Model', type: 'select', required: true, optionsFrom: 'llm.models' }],
        help: "A show's mix flow can ask a model a yes-or-no question about a record, such as whether a pop record is a sinful pop hit. Each record is asked once and the answer kept; a record waits a refill for its answer. List the models to try, in order. Leave the list empty for the plugin's own default.",
    },
    {
        group: 'llm',
        key: MIX_FLOW_KEYS.draftModel,
        label: 'Models for drafting a show’s mix flow',
        type: 'list',
        default: '',
        columns: [{ key: MODEL_LIST_COLUMN, label: 'Model', type: 'select', required: true, optionsFrom: 'llm.models' }],
        help: "The show editor can draft a mix flow from a show's brief: you are waiting for it, and it is one careful reading, so your best model is the right one here. List the models to try, in order. Leave the list empty for the plugin's own default.",
    },
    {
        group: 'llm',
        key: LYRIC_SUBJECT_KEYS.enabled,
        label: 'Let a model say what each record is about',
        type: 'boolean',
        default: LYRIC_SUBJECTS_DEFAULT,
        help: 'A model reads each record’s lyrics, and where the station can search the web, what is written about it, and sums up what the record is about in one sentence of its own. A sentence that repeats a run of the lyrics is thrown away rather than kept, because the presenter may say it. On its own this stores the sentences, which a Christmas never-play rule reads; switch on telling the presenter under Breaks to have them mentioned. It runs in the background at the lowest priority.',
    },
    {
        group: 'llm',
        key: LYRIC_SUBJECT_KEYS.model,
        label: 'Models for saying what records are about',
        type: 'list',
        dependsOn: LYRIC_SUBJECT_KEYS.enabled,
        default: '',
        columns: [{ key: MODEL_LIST_COLUMN, label: 'Model', type: 'select', required: true, optionsFrom: 'llm.models' }],
        help: "Nothing is waiting on these either, so a slower and more careful model costs you nothing. List the models to try, in order: the first one that answers is used, and one that fails before answering is passed over for the next, and asked last for a minute after. Leave the list empty for the plugin's own default.",
    },
    {
        group: 'llm',
        key: PERSONA_NOTES_KEYS.enabled,
        label: 'Let a model read each character back to itself',
        type: 'boolean',
        default: PERSONA_NOTES_DEFAULT,
        help: 'Once a night, a model reads what each of your characters has actually said on air and writes down what is worth remembering: opinions they gave, and habits they have settled into. Anything it claims the presenter SAID is checked against the exact words that were broadcast; anything it infers about who they are becoming is proposed rather than used, and waits for you on the persona’s notebook. It runs in the background at the lowest priority, so a talk break always gets the model first.',
    },
    {
        group: 'llm',
        key: PERSONA_NOTES_KEYS.model,
        label: 'Models for reading a character back',
        type: 'list',
        dependsOn: PERSONA_NOTES_KEYS.enabled,
        default: '',
        columns: [{ key: MODEL_LIST_COLUMN, label: 'Model', type: 'select', required: true, optionsFrom: 'llm.models' }],
        help: "Nothing is waiting on this, so it is another place a slower and more careful model costs you nothing. List the models to try, in order: the first one that answers is used, and one that fails before answering is passed over for the next, and asked last for a minute after. Leave the list empty for the plugin's own default.",
    },
    {
        group: 'llm',
        key: PERSONA_STORIES_KEYS.enabled,
        label: 'Let a model think of things your characters have lived through',
        type: 'boolean',
        default: PERSONA_STORIES_DEFAULT,
        help: "Once a night, a model looks at what your station actually plays and writes down something that might have happened to each of your characters — a new story, or one more thing they remember about a story they already have. It only looks at your own music: the library, your ratings, similar artists and the charts. A story is made up by definition, so there is nothing to check it against. For a character that proposes, which is every character until you change it, you are the check: nothing it writes is said on air until you have read it and kept it. For a character you have let develop on its own, what it writes is kept and can be said on air straight away, once it passes that character's own sheet (no sample line repeated, no wording you told it to avoid), and the Memory menu on the character rolls it back. It runs in the background at the lowest priority.",
    },
    {
        group: 'llm',
        key: PERSONA_STORIES_KEYS.model,
        label: 'Models for thinking one up',
        type: 'list',
        dependsOn: PERSONA_STORIES_KEYS.enabled,
        default: '',
        columns: [{ key: MODEL_LIST_COLUMN, label: 'Model', type: 'select', required: true, optionsFrom: 'llm.models' }],
        help: "Nothing is waiting on this either, so a slower and more careful model costs you nothing — and this is the one pass that uses the station's own search tools, which a stronger model drives better. List the models to try, in order: the first one that answers is used, and one that fails before answering is passed over for the next, and asked last for a minute after. Leave the list empty for the plugin's own default.",
    },
    // Declared here at last. It has been read since `persona.writer.ts` was written and never
    // appeared on this page, so the only way to set it was by hand in the settings table — which
    // meant the one model setting an operator presses a button to exercise was the one they could
    // not choose. There is no `enabled` beside it deliberately; see `PERSONA_MODEL_KEY`.
    {
        group: 'llm',
        key: PERSONA_MODEL_KEY,
        label: 'Models for writing a character',
        type: 'list',
        default: '',
        columns: [{ key: MODEL_LIST_COLUMN, label: 'Model', type: 'select', required: true, optionsFrom: 'llm.models' }],
        help: "Used when you press Write on a persona. Nothing is on air waiting for it and what it produces is edited before anything is said, so a slower and more careful model is the right trade. List the models to try, in order: the first one that answers is used, and one that fails before answering is passed over for the next, and asked last for a minute after. Leave the list empty for the plugin's own default.",
    },
    {
        group: 'llm',
        key: PERSONA_REASONING_KEY,
        label: 'How hard the character model thinks',
        type: 'select',
        default: DEFAULT_PERSONA_REASONING,
        options: [
            { value: 'none', label: 'Not at all' },
            { value: 'low', label: 'A little' },
            { value: 'medium', label: 'Some' },
            { value: 'high', label: 'A lot' },
        ],
        help: "For writing a character and for rewriting one in the station's language. Some models think at length even on A little and run out of room before they write anything, which the console reports as the model not answering with a persona; Not at all is the fix for those. Only reaches the model if the language model plugin's own effort setting is Auto.",
    },
    {
        group: 'llm',
        key: PRODUCTION_MODEL_KEY,
        label: 'Models for writing a production',
        type: 'list',
        default: '',
        columns: [{ key: MODEL_LIST_COLUMN, label: 'Model', type: 'select', required: true, optionsFrom: 'llm.models' }],
        help: "A feature, a phone-in or a stretch of banter between co-hosts. Each is written ahead of when it airs, so nothing is waiting on it. List the models to try, in order: the first one that answers is used, and one that fails before answering is passed over for the next, and asked last for a minute after. Leave the list empty for the plugin's own default.",
    },
    {
        group: 'llm',
        key: PRODUCTION_REASONING_KEY,
        label: 'How hard the production model thinks',
        type: 'select',
        default: DEFAULT_PRODUCTION_REASONING,
        options: [
            { value: 'none', label: 'Not at all' },
            { value: 'low', label: 'A little' },
            { value: 'medium', label: 'Some' },
            { value: 'high', label: 'A lot' },
        ],
        help: 'Each turn of a production is a few lines written one at a time, and a production airs only if every turn is written. Some models think at length even on A little and run out of time or room before they say anything, which fails the whole production as "came back empty twice"; Not at all is the fix for those. Only reaches the model if the language model plugin\'s own effort setting is Auto.',
    },
    {
        group: 'llm',
        key: SCRIPT_HISTORY_KEYS.capture,
        label: 'Keep the prompt and the raw answer',
        type: 'boolean',
        default: SCRIPT_HISTORY_DEFAULTS.capture,
        help: 'Stores what was sent to the model and what came back before the station tidied it, alongside every break it writes. Turn it on for an evening of tuning a prompt and off again afterwards: it is most of what the history costs, and the words themselves are kept either way.',
    },
    {
        group: 'llm',
        key: USAGE_PRICE_KEYS.models,
        label: 'What each model costs',
        type: 'list',
        default: '',
        placeholder: 'No prices, so Trends counts tokens and not money.',
        // The model cell offers the same qualified names the model lists store, because the price is
        // looked up by exactly the name a call is labelled with. A model left to the plugin's own default
        // is labelled with the plugin's id instead, and cannot be priced until a list names it.
        columns: [
            { key: MODEL_PRICE_COLUMNS.model, label: 'Model', type: 'select', required: true, optionsFrom: 'llm.models' },
            { key: MODEL_PRICE_COLUMNS.input, label: 'Input, per million tokens', type: 'string', placeholder: '3.00' },
            { key: MODEL_PRICE_COLUMNS.output, label: 'Output, per million tokens', type: 'string', placeholder: '15.00' },
        ],
        help:
            'The price your provider charges for each model, so Trends can say what the station spent as well as how many tokens it used. Copy the figures from your provider’s price list. ' +
            'Thinking is billed as output, as every provider counts it. A price applies from the next call, and what was already spent keeps the price it was spent at. ' +
            'A model with no price here, or one the station uses only as a plugin’s default, is counted in tokens only.',
    },
    {
        group: 'llm',
        key: USAGE_PRICE_KEYS.currency,
        label: 'Currency of these prices',
        type: 'string',
        default: DEFAULT_USAGE_CURRENCY,
        placeholder: DEFAULT_USAGE_CURRENCY,
        help: 'The three-letter code the prices above and the speech prices are in, such as USD, EUR or GBP. Only how Trends writes the figures changes: nothing is converted.',
    },

    // ── analysis ───────────────────────────────────────────────────────────────
    // How wide the walk runs. Which plugin does the measuring moved to Providers; the analyzer's
    // own address is that plugin's config, the same call the speech engine's knobs got.
    {
        group: 'analysis',
        key: 'analysis.providersNote',
        label: 'Which plugin measures records',
        type: 'note',
        help: 'Under Providers now, beside every other job more than one plugin can do. With none measuring, every track still plays, unmeasured.',
    },
    {
        group: 'analysis',
        key: ANALYSIS_CONCURRENCY_KEY,
        label: 'Tracks measured at once',
        type: 'number',
        default: DEFAULT_ANALYSIS_CONCURRENCY,
        // The same bounds `resolveAnalysisConcurrency` clamps a stored row to, shared for the reason
        // every default in this file is shared: two numbers that can disagree eventually do, and
        // here the disagreement would be a console that accepts a figure the walk then ignores.
        min: 1,
        max: MAX_ANALYSIS_CONCURRENCY,
        control: 'slider',
        help: "How many measurements the walk keeps in flight. The analyzer's own ceiling is the other half: above it the extra requests wait there and spend their timeout waiting, so raise this towards what the connection test on the analyzer plugin says it will measure at once, and no further.",
    },
    {
        group: 'analysis',
        key: ANALYSIS_PROVIDER_PACE_KEY,
        label: 'Pause after a downloaded track (ms)',
        type: 'number',
        default: DEFAULT_ANALYSIS_PROVIDER_PACE_MS,
        min: 0,
        max: MAX_ANALYSIS_PACE_MS,
        help: "Measuring a track the station does not already hold is a full download through the same account it plays on, and a burst of them can trip a provider's own rate limit. This is the gap the walk leaves after one of those before starting the next.",
    },
    {
        group: 'analysis',
        key: ANALYSIS_LOCAL_PACE_KEY,
        label: 'Pause after an already-local track (ms)',
        type: 'number',
        default: DEFAULT_ANALYSIS_LOCAL_PACE_MS,
        min: 0,
        max: MAX_ANALYSIS_PACE_MS,
        help: 'A record the station has already kept costs no provider request to measure, so this can be far shorter than the download pause above — but it is not free: it is still disk and decode time on whatever machine is running the analyzer. Set to 0 to measure the local half of the library flat out.',
    },
    {
        group: 'analysis',
        key: LYRICS_KEYS.fetch,
        label: 'Look up the words of each record',
        type: 'boolean',
        default: LYRICS_FETCH_DEFAULT,
        help: 'Asks your lyrics plugins for the words of each record and the timing of each line, a few records at a time in the background. The station never says them: what it uses is when the singing starts and stops, and what a record is about. A signed-in app can show them, for the record on air or any record in the library. Lyrics are somebody else’s copyrighted text and the sources are run by volunteers, so this stays off until you decide to keep them.',
    },

    // ── schedule ───────────────────────────────────────────────────────────────
    // What plays in the hours no block claims — what a broadcaster calls a
    // sustaining service. Declared here because they are station settings and
    // `PUT /settings` refuses a key nobody declared, and drawn NOWHERE on the
    // settings page: `SustainingPanel` owns them, beside the timetable that makes
    // sense of them. The labels are the panel's, and are short because the page
    // around them says what they are about.
    {
        group: 'schedule',
        key: SUSTAINING_KEYS.pluginId,
        label: 'Playing from: which plugin',
        type: 'string',
        help: 'The plugin behind the playlist a gap plays. Both halves are needed for a playlist to be read; a brief alone is also a coherent answer, and so is nothing at all.',
    },
    {
        group: 'schedule',
        key: SUSTAINING_KEYS.playlistId,
        label: 'Playing from: which playlist',
        type: 'string',
        help: 'The playlist id, as the plugin knows it.',
    },
    {
        group: 'schedule',
        key: SUSTAINING_KEYS.chartId,
        label: 'Playing from: which chart',
        type: 'string',
        help:
            'A published chart to play between blocks instead, as `plugin:chart`. An alternative to the playlist above rather than a companion, ' +
            'and it wins if both are set. A chart is a few dozen records, so a longer gap plays it and then carries on with the station’s own ' +
            'rotation.',
    },
    {
        group: 'schedule',
        key: SUSTAINING_KEYS.chartOrder,
        label: 'Playing from: which way round',
        type: 'string',
        help: 'countdown, ranked or unordered. A countdown ends on number one, which is the shape a chart show has, and is what an empty box means.',
    },
    {
        group: 'schedule',
        key: SUSTAINING_KEYS.brief,
        label: 'Asked to play',
        type: 'text',
        help:
            "In your own words, for the model that chooses records, exactly as a block's own brief works. Set on its own it makes the station " +
            'programme itself towards something between blocks rather than from a playlist. It never falls silent: a gap plays something or the ' +
            'station keeps what it has, so the schedule can never take a running station off air.',
    },
    {
        group: 'schedule',
        key: SUSTAINING_KEYS.eraFrom,
        label: 'From year',
        type: 'number',
        help:
            'The period played between blocks, as a four-digit year. Unlike the words above, this reaches the record draw as well as the model, ' +
            'so it holds even on a station with no model configured. A record whose release year the catalogue does not know is played whatever ' +
            'the period: leaving it out is not evidence of the wrong decade.',
    },
    {
        group: 'schedule',
        key: SUSTAINING_KEYS.eraTo,
        label: 'To year',
        type: 'number',
        help: 'The other end, on the same terms. Set both for a decade; either stands alone, so a lower bound on its own means "this year onwards".',
    },
    {
        group: 'schedule',
        key: SUSTAINING_KEYS.callins,
        label: 'Take calls',
        type: 'boolean',
        default: false,
        help: 'Whether somebody phones in between blocks, exactly as a block that takes calls does. Off unless you say so.',
    },
    // Drawn by `OverrunPanel` on the schedule page, beside the timetable whose boundaries they are
    // about, on the terms the rest of this group is drawn there.
    {
        group: 'schedule',
        key: CAP_OVERRUN_KEY,
        label: 'Start shows on time',
        type: 'boolean',
        default: DEFAULT_CAP_OVERRUN,
        help:
            'When a block starts, the record already playing is left to finish, however long it is. Turn this on and a record still going the ' +
            'number of minutes below into the new block is faded out, so the show starts close to when the ' +
            'timetable says. Only the schedule’s own changeovers are affected; a programme you put on by hand always lets the record finish.',
    },
    {
        group: 'schedule',
        key: OVERRUN_MINUTES_KEY,
        label: 'Let a record run into the next show for (minutes)',
        type: 'number',
        default: DEFAULT_OVERRUN_MINUTES,
        min: OVERRUN_MINUTES_RANGE.min,
        max: OVERRUN_MINUTES_RANGE.max,
        help: 'Most records end well inside five minutes, so only the long ones are ever cut. Zero cuts whatever is playing the moment the block starts.',
    },
    {
        group: 'schedule',
        key: OVERRUN_FADE_MS_KEY,
        label: 'Fade it out over (milliseconds)',
        type: 'number',
        default: DEFAULT_OVERRUN_FADE_MS,
        min: OVERRUN_FADE_MS_RANGE.min,
        max: OVERRUN_FADE_MS_RANGE.max,
        help: 'How long a record that has run past its limit takes to fade away before the show starts. Zero cuts it at once, the way the Skip button does.',
    },

    // ── personas ───────────────────────────────────────────────────────────────
    // Drawn nowhere on the settings page, on the schedule group's terms:
    // `PresenterNamePanel` owns it, under "Settings for presenters" on the
    // characters page's Presenting now strip. It
    // sat beside the station's name for as long as it existed, where it read as
    // THE presenter's name, and any host with a name of its own overrides it,
    // which nothing on that page could say.
    {
        group: 'personas',
        key: THREAD_GAP_KEY,
        label: 'Wait before returning to a story',
        type: 'number',
        default: DEFAULT_THREAD_GAP_MINUTES,
        min: MIN_THREAD_GAP_MINUTES,
        max: MAX_THREAD_GAP_MINUTES,
        step: 5,
        control: 'slider',
        help:
            'How long a presenter leaves a story in parts, or a running joke, before coming back to it. Long enough that a listener hears ' +
            'the character return to something rather than dwell on it. The lowest setting is a floor rather than a suggestion: breaks are ' +
            'written several records ahead, and below it two of them can be handed the same part.',
    },
    {
        group: 'personas',
        key: PERSONA_NOTE_DECAY_KEY,
        label: 'Let characters stop using notes that are not landing',
        type: 'boolean',
        default: PERSONA_NOTE_DECAY_DEFAULT,
        help:
            "Once a night, any note the station wrote in a character's notebook stops being used in breaks when you have disliked at least two breaks it was in, " +
            'and more than you liked. It is not deleted: it stays in the notebook marked as resting, and accepting or editing it puts it back in use. ' +
            'Notes you wrote yourself are never rested, and nothing happens until you rate breaks.',
    },
    {
        group: 'personas',
        key: TEMPLATE_KEYS.djName,
        label: 'Presenter name',
        type: 'string',
        default: '',
        help:
            'What a host without a name of its own is called on air, and what the station is called while nobody is on air. It fills the ' +
            'phrasings that ask for a name and tells the model what it is called. Leave it empty and neither happens.',
    },

    // ── the stream's own secrets are NOT here ─────────────────────────────────
    // `STREAM_SECRET_KEYS` (the Icecast source and admin passwords, the harbor password, the shim
    // secret and the playout bridge secret) were declared here and editable from the console for as
    // long as the console existed, on the premise that an operator might need to match one to
    // something else. Nothing else ever holds one: `ensureStreamSecrets` seeds all five on first
    // boot, both ends of each are rendered from the same row, and the image publishes nothing but
    // port 80. What the field did offer was a way off the air: a changed value is adopted by Icecast
    // and Liquidsoap only on their next restart, the bridge secret is read once at `ready`, and a
    // cleared source or admin password stops the materializer rendering at all. Undeclared, `PUT
    // /settings` refuses a write to one like any other key nobody declared. The rows are untouched,
    // and one set by hand with psql is honoured: `resolveStreamSettings` accepts plaintext for it.

    // ── mail ───────────────────────────────────────────────────────────────────
    // The only thing the station sends email for is signing in, so this page is worth visiting
    // exactly once. The password is the only `secret` the station declares: typed by the operator,
    // because nothing can mint it, and drawn beside the server it authenticates to, since it is
    // useless three fields away from the host it goes with.
    //
    // Everything below hangs off the host through `dependsOn`, which is what makes the page a
    // single question — "where does this station send mail" — rather than six unrelated ones. The
    // host is also the switch: there is no `mail.enabled` (see `mail.settings.ts` for why).
    {
        group: 'mail',
        key: MAIL_KEYS.host,
        neverFromFile: 'signIn',
        label: 'SMTP server',
        type: 'string',
        default: '',
        help: 'The mail server the station signs people in through. Leave it empty and the station sends nothing, and says so plainly rather than failing quietly.',
    },
    {
        group: 'mail',
        key: MAIL_KEYS.port,
        neverFromFile: 'signIn',
        label: 'Port',
        type: 'number',
        default: MAIL_DEFAULTS.port,
        min: MIN_MAIL_PORT,
        max: MAX_MAIL_PORT,
        dependsOn: MAIL_KEYS.host,
        help: '587 for STARTTLS, which is the common one. 465 wants the setting below turned on too.',
    },
    {
        group: 'mail',
        key: MAIL_KEYS.secure,
        neverFromFile: 'signIn',
        label: 'TLS from the first byte',
        type: 'boolean',
        default: MAIL_DEFAULTS.secure,
        dependsOn: MAIL_KEYS.host,
        help: 'On for port 465, off for 587. Turning it on against a server expecting STARTTLS does not fail, it hangs: both ends wait for the other to speak first.',
    },
    {
        group: 'mail',
        key: MAIL_KEYS.verifyCertificate,
        neverFromFile: 'signIn',
        label: "Check the server's certificate",
        type: 'boolean',
        default: MAIL_DEFAULTS.verifyCertificate,
        dependsOn: MAIL_KEYS.host,
        help:
            'Turn this off for a mail server with a self-signed certificate, or one from your own certificate authority, which otherwise ' +
            'fails with "unable to verify the first certificate". Off, the station accepts any certificate at all, so it cannot tell your ' +
            'server from something pretending to be it: leave it on for anything reached across the internet.',
    },
    {
        group: 'mail',
        key: MAIL_KEYS.user,
        neverFromFile: 'signIn',
        label: 'Username',
        type: 'string',
        default: '',
        dependsOn: MAIL_KEYS.host,
        help: 'Leave empty for a relay that takes no credentials, which a mail server on the same machine usually does.',
    },
    {
        group: 'mail',
        key: MAIL_KEYS.password,
        neverFromFile: 'signIn',
        label: 'Password',
        type: 'secret',
        dependsOn: MAIL_KEYS.host,
        // Sent to that server, so a save moving the server elsewhere has to type it again rather
        // than hand the stored one to whatever the new address answers with.
        sentTo: MAIL_KEYS.host,
    },
    {
        group: 'mail',
        key: MAIL_KEYS.from,
        neverFromFile: 'signIn',
        label: 'Sends from',
        type: 'string',
        default: '',
        dependsOn: MAIL_KEYS.host,
        help: 'The address sign-in emails come from. Needed as much as the server is: most providers refuse an envelope whose sender is not one of theirs.',
    },
    // The invitation's own words, the only message offered: `mail.invitation.ts` says why the
    // sign-in messages are not. What a body may say is checked when it is saved, in
    // `setting.checks.ts`, because the person who would otherwise find the mistake has no account.
    {
        group: 'mail',
        key: INVITATION_KEYS.subject,
        label: 'Invitation subject',
        type: 'string',
        default: '',
        dependsOn: MAIL_KEYS.host,
        placeholder: 'You are invited to {{station}}',
        help: "The subject line of an emailed invitation. {{station}} is the station's name and {{role}} is listener or admin. Empty uses the station's own.",
    },
    {
        group: 'mail',
        key: INVITATION_KEYS.body,
        label: 'Invitation message',
        type: 'text',
        default: '',
        dependsOn: MAIL_KEYS.host,
        placeholder: 'Welcome to {{station}}!\n\n[Make your account]({{link}})\n\nThe link works once, until {{until}}.',
        help:
            'What an emailed invitation says, in markdown: **bold**, *italic*, lists, headings and [links](https://example.com). ' +
            'It has to include {{link}}, the link that makes the account. It can also use {{station}}, {{role}} (listener or admin), ' +
            '{{inviter}} (who sent it), {{until}} (when the link stops working), {{androidApp}} and {{iosApp}} (the phone apps) and ' +
            '{{guide}} (the deadair guide for their role). A paragraph or list item whose placeholder has nothing to fill it is left out, ' +
            'so a line with {{iosApp}} appears once the iPhone app is in the App Store. HTML and images are shown as typed rather than drawn. ' +
            "Empty uses the station's own.",
    },

    // ── sign-in ────────────────────────────────────────────────────────────────
    // Signing in through an identity provider the operator already runs or uses: Authelia,
    // Authentik, Keycloak, Google, Microsoft, anything that speaks OpenID Connect. A provider is a
    // row rather than a fixed field, because a station may offer more than one, and its client
    // secret is held per row (see `shared/config.rows.ts`). The allowlist beside it is what keeps
    // "anyone with an account there" from meaning "anyone with an account here": an account that
    // already exists signs in through a provider it is linked to, or whose verified address it
    // shares, and nobody else gets one unless this list names them.
    // Above the list because it is the first thing a provider asks for: registering the station
    // there comes before there is an id or a secret to copy back. A note, so it is never stored; the
    // address itself arrives as a derived setting, worked out from `APP_BASE_URL` exactly as the
    // sign-in flow works it out, so what the operator copies cannot disagree with what is sent.
    {
        group: 'signin',
        key: SIGNIN_KEYS.redirectAddress,
        label: 'Redirect address',
        type: 'note',
        help:
            'Register the station with each provider as a web application, and give it this as the redirect address: your ' +
            "station's public address followed by /api/auth/login/oidc/callback.",
    },
    {
        group: 'signin',
        key: SIGNIN_KEYS.providers,
        neverFromFile: 'signIn',
        label: 'Identity providers',
        type: 'list',
        placeholder: 'No providers, so the sign-in page offers a password and an emailed link only.',
        columns: SIGNIN_PROVIDER_COLUMNS,
        presets: SIGNIN_PROVIDER_PRESETS,
        help:
            'Each row becomes a "Continue with" button on the sign-in page. Add one for your provider to start from its name, button ' +
            'and issuer, change auth.example.com to your own server where it appears, then copy the client id and client secret the ' +
            'provider gave you into the row. The name goes into links and is recorded against every account signed in through it, so ' +
            'changing it later unlinks those accounts. Leave the secret empty only for a provider set up as a public client. Scopes ' +
            'default to openid email profile.',
    },
    {
        group: 'signin',
        key: SIGNIN_KEYS.allowlist,
        neverFromFile: 'signIn',
        label: 'Who may join through a provider',
        type: 'text',
        default: '',
        placeholder: 'alice@example.com\nexample.org',
        help:
            'Addresses or whole domains, one per line. Somebody signing in through a provider for the first time gets an account, as a ' +
            'listener, only if their address is here or ends in a domain that is; a domain does not cover its subdomains. Anyone who ' +
            'already has an account signs in whatever this says, through a provider they have linked under Your account on this page, or one that ' +
            'vouches for the same address. Leave it empty and nobody new can join this way.',
    },
    {
        group: 'signin',
        key: SIGNIN_KEYS.androidCertificates,
        neverFromFile: 'signIn',
        label: 'Android builds that may use passkeys',
        type: 'text',
        default: '',
        placeholder: 'BE:E5:E6:63:…:CC:B9',
        help:
            'The app from Google Play can answer a passkey without anything here. A build of your own, a debug build among them, cannot ' +
            'until its signing certificate is named: its SHA-256 fingerprint as keytool prints it, one per line. Each one is published ' +
            'at /.well-known/assetlinks.json, which is how Android decides the app may use passkeys made for this address.',
    },

    // ── connections ────────────────────────────────────────────────────────────
    // The other half of the sign-in group: not how people sign in to the station, but how an app
    // signs in AS one of them, through OAuth. Claude's connectors are the case it was built for. Off
    // until an operator turns it on, because a station reachable from the internet should not start
    // answering an authorization flow on an upgrade. `oauth.settings.ts` reads all three.
    {
        group: 'signin',
        key: OAUTH_KEYS.enabled,
        neverFromFile: 'signIn',
        label: 'Let apps connect as you',
        type: 'boolean',
        default: OAUTH_DEFAULTS.enabled,
        help:
            'Turns the station into an OAuth authorization server, so an app such as a Claude connector can act as whoever signs in and ' +
            "approves it. The app is pointed at your station's public address followed by /api/mcp. Whoever approves decides; what the " +
            'app can do is exactly what they can. Approved apps are listed, and can be disconnected, under Your account on this page.',
    },
    {
        group: 'signin',
        key: OAUTH_KEYS.dynamicRegistration,
        neverFromFile: 'signIn',
        label: 'Apps may register themselves',
        type: 'boolean',
        default: OAUTH_DEFAULTS.dynamicRegistration,
        dependsOn: OAUTH_KEYS.enabled,
        help:
            'How Claude connects without anybody creating an app for it first. Registering gives an app nothing: it still needs somebody ' +
            'signed in to approve it. Off, only apps you register below, and apps that publish their own description, can connect.',
    },
    {
        group: 'signin',
        key: OAUTH_KEYS.clientMetadataHosts,
        neverFromFile: 'signIn',
        label: 'Hosts an app may describe itself from',
        type: 'string',
        default: '',
        dependsOn: OAUTH_KEYS.enabled,
        placeholder: 'claude.ai',
        help:
            'Some apps, Claude Code among them, identify themselves with a document on their own website. Leave this empty to accept any ' +
            'https site, or list the ones you trust, separated by commas; *.example.com means the subdomains of example.com.',
    },

    // ── providers ──────────────────────────────────────────────────────────────
    // Which plugin does a job, and in what order, for the capabilities where more than one can.
    // Drawn by the Providers section rather than as a form of text fields, because the question is
    // always about the plugins in front of the operator: who can do this, who is doing it, who is
    // asked second. `plugins/plugin.providers.ts` pairs each of these keys with its capability, and
    // both the station and that page read the pairing from there.
    //
    // The five below moved here from `render`, `llm`, `analysis` and `rotation`, where each sat in
    // the section that owned the FEATURE rather than the one that owned the question — so an
    // operator who had just installed a second plugin had to already know which page decided
    // between them. The KEYS did not change, so nothing stored moves. Each old section keeps a
    // `note` pointing here.
    //
    // None of them declares `optionsFrom` any more: the generic form no longer draws them, and
    // `/plugins/providers` answers with the candidates AND what the station currently does with
    // them, which is what those option sources could never say.
    {
        group: 'providers',
        key: SPEECH_PLUGIN_KEY,
        label: 'Speak with',
        type: 'string',
        default: '',
        help: 'The plugin that gives the station its voice. Leave it empty and it uses the first by id, and the log says which.',
    },
    {
        group: 'providers',
        key: LLM_PLUGIN_KEY,
        label: 'Think with',
        type: 'string',
        default: '',
        help: 'The plugin the station asks for words. With none available it still writes its own breaks, deterministically.',
    },
    {
        group: 'providers',
        key: MIXER_PLUGIN_KEY,
        label: 'Join audio with',
        type: 'string',
        default: '',
        help: 'The plugin that makes one piece of audio out of several, which is what lets a programme written turn by turn air as a single item. Its own key rather than the measurement one, so a station can measure with one engine and join with another. With none available a programme airs as its separate parts.',
    },
    {
        group: 'providers',
        key: TRANSCODE_PLUGIN_KEY,
        label: 'Make copies to share with',
        type: 'string',
        default: '',
        help: 'The plugin that makes the small copy of a talk break a listener sends on by text message. Its own key, so a station can join with one engine and make copies with another. With none available, asking for a copy says the station cannot make one, and nothing else changes.',
    },
    {
        group: 'providers',
        key: ANALYSIS_PLUGIN_KEY,
        label: 'Measure with',
        type: 'string',
        default: '',
        help: 'The plugin that measures records, so the station can trim dead air and time what it says over an intro. With none available every track still plays, unmeasured.',
    },
    {
        group: 'providers',
        key: SIMILARITY_ORDER_KEY,
        label: 'Which similarity source to ask first',
        type: 'list',
        placeholder: 'No order set, so sources are asked alphabetically.',
        columns: [{ key: 'source', label: 'Source', type: 'select', required: true }],
        help: 'Only matters with more than one similarity plugin enabled, and only for two of the three questions the station asks them. Who resembles an artist is asked of every source and the answers are pooled, because two sources disagreeing about that are not in conflict. What to PLAY by an artist, and what sounds like a particular record, take the first usable answer — so this decides whose judgement airs. Listing a source does not enable it, and leaving one out does not disable it: anything not listed is asked after the ones that are.',
    },
    {
        group: 'providers',
        key: WEATHER_KEYS.providerOrder,
        label: 'Which weather service to ask first',
        type: 'list',
        placeholder: 'No order set, so services are asked alphabetically.',
        // One column, because a row here IS a service. The same shape every provider order uses;
        // `ORDER_SOURCE_COLUMN` is the name the reader looks for.
        columns: [{ key: 'source', label: 'Service', type: 'select', required: true }],
        help: 'Only matters with more than one weather plugin enabled. The station asks them in this order and takes the first reading it gets, because two services asked about one sky are two readings of the same thing rather than two facts. Leave it empty and they are asked in alphabetical order of their plugin id. Listing a service does not enable it, and leaving one out does not disable it: anything not listed is asked after the ones that are.',
    },
    {
        group: 'providers',
        key: CHARTS_KEYS.providerOrder,
        label: 'Which chart service to ask first',
        type: 'list',
        placeholder: 'No order set, so services are asked alphabetically.',
        columns: [{ key: 'source', label: 'Service', type: 'select', required: true }],
        help: 'Only matters with more than one chart plugin enabled. Every service’s charts stay on the menu whatever this says, because two top forties are two published documents rather than two opinions about one — this sets the order they appear in. Where it decides something outright is a chart asked for by STYLE, which takes the first service publishing one for that genre. Leave it empty and services are asked in alphabetical order of their plugin id.',
    },
    {
        group: 'providers',
        key: ENRICHMENT_KEYS.providerOrder,
        label: 'Which source to believe about a record',
        type: 'list',
        placeholder: 'No order set, so each plugin’s own declared priority decides.',
        columns: [{ key: 'source', label: 'Source', type: 'select', required: true }],
        help: 'Every source is asked about a record and the answers are merged field by field, so this only decides who wins where two of them disagree — about a release year, a label, a running time. Each plugin already declares how much to trust it, which is the author’s view of their own source and the order used when this is empty. Set it when you can see that on your library one source is right and another is not. It changes what is looked up next rather than what is already stored: a record keeps the details it was filled in with until something enriches it again.',
    },
    {
        group: 'providers',
        key: LYRICS_KEYS.providerOrder,
        label: 'Which lyrics source to ask first',
        type: 'list',
        placeholder: 'No order set, so each plugin’s own declared priority decides.',
        columns: [{ key: 'source', label: 'Source', type: 'select', required: true }],
        help: 'Every lyrics source is asked about a record and each answer is kept, since one may have the timing of each line where another has only the words. This decides who is asked first. A record whose words were found is not asked about again.',
    },
];

/** The descriptor for one key, or `undefined` for a key nobody declared. */
export function findDescriptor(key: string): SettingDescriptor | undefined {
    return SETTING_DESCRIPTORS.find(descriptor => descriptor.key === key);
}

/** `note` fields are static help text, so they hold no value and are never submitted. */
export const isValueField = (descriptor: SettingDescriptor): boolean => descriptor.type !== 'note';

export const isSecretField = (descriptor: SettingDescriptor): boolean => descriptor.type === 'secret';

/**
 * The one place that knows the air-mode options are also the air-mode type.
 *
 * Exported so a test can assert it rather than a reader having to trust it:
 * `AIR_MODES` is what `parseAirMode` accepts, and a `select` offering anything
 * else would let the console write a value the station silently ignores.
 */
export const AIR_MODE_OPTION_VALUES: readonly string[] = AIR_MODES;
