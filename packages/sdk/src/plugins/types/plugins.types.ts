import { DateTime } from 'luxon';
const __dt = (v: unknown, path: string): DateTime => {
    if (typeof v !== 'string') {
        throw new TypeError(`ContractKit: expected an ISO 8601 string at '${path}', received ${typeof v}.`);
    }
    const d = DateTime.fromISO(v);
    if (!d.isValid) throw new TypeError(`ContractKit: '${v}' at '${path}' is not a valid ISO 8601 datetime.`);
    return d;
};

/**
 * Lifecycle state of a plugin the host knows about
 * generated from [PluginStatus](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export type PluginStatus = 'discovered' | 'disabled' | 'misconfigured' | 'active' | 'failed';

/**
 * Where the station found a plugin: shipped inside the image, or installed by the operator into the plugins
 * directory on the data volume. Says nothing about trust; both kinds run inside the station with its privileges
 * generated from [PluginOrigin](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export type PluginOrigin = 'bundled' | 'installed';

/**
 * generated from [ConfigFieldType](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export type ConfigFieldType = 'string' | 'text' | 'url' | 'secret' | 'number' | 'boolean' | 'select' | 'multiselect' | 'list' | 'note';

/**
 * What a `number` field's value is measured in. The stored value is always in this unit; only the
 * control the operator touches changes, so a byte count stays a byte count everywhere it is read and
 * a `fraction` stays the share between 0 and 1 that the code multiplying by it wants
 * generated from [ConfigFieldUnit](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export type ConfigFieldUnit = 'bytes' | 'fraction';

/**
 * The control a field asks to be drawn with, where the ordinary one for its type reads badly. Opt-in
 * per field rather than inferred, because a slider is right for a value you feel for and wrong for
 * one you have to hit exactly, and `tags` is right for a comma-separated line that is really a SET
 * and wrong for one that is prose. Nothing about the stored value changes either way
 * generated from [ConfigFieldControl](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export type ConfigFieldControl = 'slider' | 'tags';

/**
 * One choice of a `select` config field
 * generated from [ConfigFieldOption](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export interface ConfigFieldOption {
    value: string;
    label: string;
}

/**
 * Where a field's or a column's choices come from when only the console can enumerate them: the
 * station's own tables, the platform's zone list, the enabled plugins that can do one of five jobs,
 * or the models the selected model plugin currently offers. Resolved by the console either way
 * generated from [ConfigFieldOptionSource](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export type ConfigFieldOptionSource =
    | 'station.newsCategories'
    | 'station.newsFeeds'
    | 'station.podcastShows'
    | 'station.narrationSeries'
    | 'station.ownShows'
    | 'intl.timeZones'
    | 'plugins.speech'
    | 'plugins.llm'
    | 'plugins.mixer'
    | 'plugins.analysis'
    | 'plugins.similarity'
    | 'llm.models';

/**
 * A row a `list` field offers to start from instead of an empty one. Adding a row from it fills the cells it names, by column key, and nothing records which preset a row came from
 * generated from [ConfigFieldPreset](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export interface ConfigFieldPreset {
    /** What the operator picks it by */
    label: string;
    /** Cell values by column key. A key with no column, or a `secret` column's, is ignored */
    cells: Record<string, string>;
}

/**
 * Whether a capability has ONE answer or is asked of everything in turn. `one` stores a plugin id
 * and `ordered` stores a list of them; see `plugins/plugin.providers.ts`, which both this and the
 * station read the pairing from
 * generated from [ProviderMode](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export type ProviderMode = 'one' | 'ordered';

/**
 * A plugin handed over from the browser. The generated client types the body as `FormData`, so
 * nothing checks this shape. It says what to send
 * generated from [PluginImport](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export interface PluginImport {
    /** The gzip tarball npm pack writes: every entry under package/, holding package.json and the built code, at most 64 MB */
    file: Blob;
}

/**
 * generated from [PluginLogLevel](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export type PluginLogLevel = 'debug' | 'info' | 'warn' | 'error';

/**
 * A submitted settings form. Secret values arrive in here and are never echoed back
 * generated from [PluginConfigInput](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export interface PluginConfigInput {
    config: Record<string, unknown>;
}

/**
 * What a plugin may do with a capability it asked for. Denied is the default and needs no row: a
 * capability is refused until somebody allows it, so "never answered" and "refused" are one state
 * generated from [GrantDecision](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export type GrantDecision = 'allowed' | 'denied';

/**
 * Outcome of the plugin's own `testConnection()`
 * generated from [PluginTestResult](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export interface PluginTestResult {
    ok: boolean;
    message?: string;
}

/**
 * Where the console should send the browser to obtain the operator's consent. Reported rather than
 * redirected to: the route is behind the Bearer floor, so a browser cannot follow a redirect from it
 * generated from [PluginOAuthStart](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export interface PluginOAuthStart {
    url: string;
}

/**
 * Outcome of an OAuth callback
 * generated from [PluginOAuthResult](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export interface PluginOAuthResult {
    pluginId: string;
    ok: boolean;
    message?: string;
}

/**
 * generated from [PluginOAuthCallbackQuery](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export interface PluginOAuthCallbackQuery {
    code?: string;
    state?: string;
    error?: string;
    ubi?: string;
    /**
     * What a desktop-style flow returns instead of `code`: the provider mints a token before the
     * consent screen and hands the same one back, which the plugin exchanges for a session. Last.fm's
     * auth works this way. Listed here because the route parses this query strictly, so an
     * undeclared parameter is a 400 before any plugin code runs
     */
    token?: string;
}

/**
 * One plugin's settings, with its credentials named and never carried
 * generated from [PluginsFilePlugin](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export interface PluginsFilePlugin {
    /** Which plugin, as it is installed */
    id: string;
    /** Whether it was on where the file came from. An import never turns one on */
    enabled: boolean;
    /** Its settings form without the credentials, as it was saved */
    config: Record<string, unknown>;
    /** The keys of the credentials that were set, never their values */
    secrets: string[];
}

/**
 * One plugin's standing for one capability, as the Providers section draws it
 * generated from [ProviderCandidate](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export interface ProviderCandidate {
    pluginId: string;
    /** The plugin's own name, which is what an operator knows it by. The id is what is stored */
    name: string;
    enabled: boolean;
    status: PluginStatus;
    /** Where in the asking order this plugin sits, counting from 1. Absent when it cannot currently answer, which is every status but `active` */
    position?: number;
    /** Whether the operator named this plugin, as opposed to it being here because it is installed. False everywhere when nothing is set */
    listed: boolean;
    /** Whether the station reaches this plugin for this capability. Every active candidate for an `ordered` capability, and only the chosen one for a `one` */
    inUse: boolean;
    /** `enrichment` only: the number the plugin's AUTHOR gave it, which orders whatever the operator did not. Lower wins a conflicting fact */
    declaredPriority?: number;
}

/**
 * Live choices for a plugin's config fields, keyed by field key, out of the plugin's own
 * `suggestConfigOptions()`. What `ConfigFieldDescriptor.options` cannot be: fixed when the manifest
 * was written, where these are whatever the operator's own server currently says
 * generated from [PluginFieldSuggestions](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export interface PluginFieldSuggestions {
    /** Keys the plugin had nothing to say about are simply absent, rather than present and empty */
    fields: Record<string, ConfigFieldOption[]>;
    /**
     * False when the plugin does not implement suggestions at all, so a console can tell "nothing to
     * suggest" from "asked and got nothing", and draw a refresh control only where one would do something
     */
    supported: boolean;
}

/**
 * One column of a `list` field. Every ordinary cell is stored as a string in the row, so this describes the
 * control rather than the value; a `secret` cell is encrypted on its own and is never in the row at all
 * generated from [ConfigFieldColumn](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export interface ConfigFieldColumn {
    key: string;
    label: string;
    type: 'string' | 'url' | 'select' | 'secret';
    required?: boolean;
    placeholder?: string;
    options?: ConfigFieldOption[];
    optionsFrom?: ConfigFieldOptionSource;
    /** Key of another column in the same list. This cell applies only to a row whose cell there holds one of `dependsOnValues`. Stronger than a field's `dependsOn`, which only hides a control: a cell that does not apply is neither sent by the console nor read by the host, so a `url` column that does not apply to a row contributes no hostname to the plugin's allowlist. A target this list does not declare, or a target cell still empty, shows the cell */
    dependsOn?: string;
    /** The values of the `dependsOn` cell this one applies to. Omitted means any non-empty value; ignored without a target */
    dependsOnValues?: string[];
    /** `secret` only: key of the address column in the same list this credential is sent to. A save that keeps the stored credential while that row's address moves to another origin is refused */
    sentTo?: string;
    /** `secret` only: line breaks are part of this credential, so a save keeps them while it strips every other control character */
    multiline?: boolean;
}

/**
 * generated from [PluginLogEntry](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export interface PluginLogEntry {
    ts: string;
    level: PluginLogLevel;
    /** Must match MAX_LINE_BYTES_CEILING in apps/api/src/logging/rotating.log.store.ts. Change both together */
    text: string;
}

/**
 * generated from [PluginLogQuery](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export interface PluginLogQuery {
    limit?: number;
    level?: PluginLogLevel;
}

/**
 * generated from [PluginLogLevelInput](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export interface PluginLogLevelInput {
    level: PluginLogLevel;
}

/**
 * One capability a plugin asked for, with the station's answer. The ask is the plugin's manifest and
 * the answer is a row, so a plugin that stops asking stops appearing here whatever was stored
 * generated from [PluginGrant](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export interface PluginGrant {
    pluginId: string;
    pluginName: string;
    /** The host's own id for it, e.g. `network.open` */
    capability: string;
    /** What the host calls the capability */
    label: string;
    /** What allowing it opens up, in the station's words */
    describes: string;
    /** Why this plugin says it needs it, in the plugin's words */
    reason: string;
    decision: GrantDecision;
}

/**
 * generated from [PluginGrantInput](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export interface PluginGrantInput {
    capability: string;
    decision: GrantDecision;
}

/**
 * How the station's plugins are set up, as a file to keep or to take to another station. Never a
 * credential: the file names the ones that were set, so an import can say which to enter again
 * generated from [PluginsFile](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export interface PluginsFile {
    /** Says the file is a plugins file */
    format: 'deadair.plugins';
    /** The version of the document's shape. This station reads version 1 */
    version: number;
    plugins: PluginsFilePlugin[];
}

/**
 * One capability, who can answer it, and what the operator has said about the order
 * generated from [ProviderCapabilityState](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export interface ProviderCapabilityState {
    /** The manifest capability, which is also the console's anchor for this block */
    capability: string;
    mode: ProviderMode;
    /** The `deadair.settings` key the console writes. Its descriptor carries the wording */
    settingKey: string;
    /** The raw stored value, so the console can tell a default order from one somebody set. Empty when nothing is stored */
    configured: string;
    /** Active plugins first, in the order the station asks them, then the ones that cannot answer */
    candidates: ProviderCandidate[];
    /** Ids named in the setting that no active plugin answers to. Ordering never gates, so these cost nothing but say nothing either until they are shown */
    stale: string[];
    /** `one` only: a plugin is named and is not an active candidate, so the station has NO provider for this. The dangerous state, because naming one is an instruction and never falls back */
    unanswered: boolean;
}

/**
 * Mirrors the plugin SDK's `ConfigField`: enough for a console to render the settings form with no per-plugin code
 * generated from [ConfigFieldDescriptor](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export interface ConfigFieldDescriptor {
    key: string;
    label: string;
    type: ConfigFieldType;
    required?: boolean;
    default?: string | number | boolean;
    /** `number` only, and ignored elsewhere */
    unit?: ConfigFieldUnit;
    /** `slider` for a `number` with both `min` and `max`, `tags` for a `string` holding a comma-separated set */
    control?: ConfigFieldControl;
    /** How coarsely a `control` moves, in the field's own unit. Ignored without one, and defaults to 1 */
    step?: number;
    /** `number` only: the smallest value that will be accepted, inclusive */
    min?: number;
    /** `number` only: the largest value that will be accepted, inclusive */
    max?: number;
    placeholder?: string;
    help?: string;
    options?: ConfigFieldOption[];
    /** Choices only the console can enumerate. Merged where a plugin's own suggestions are, and outranked by them */
    optionsFrom?: ConfigFieldOptionSource;
    /** `list` only, and ignored elsewhere */
    columns?: ConfigFieldColumn[];
    /** `list` only: rows the Add button offers to start from, beside an empty one */
    presets?: ConfigFieldPreset[];
    /** Key of the field this one is only relevant to */
    dependsOn?: string;
    /** Key of the `number` field that is the upper end of the range this one opens, declared on the lower end only. Still two settings, each validated by name; the console draws them as one control whose handles cannot cross */
    rangeWith?: string;
    /** `secret` only: key of the address field this credential is sent to. A save that keeps the stored credential while that address moves to another origin is refused */
    sentTo?: string;
    /** `secret` only: line breaks are part of this credential, so a save keeps them while it strips every other control character */
    multiline?: boolean;
}

/**
 * generated from [PluginLogPage](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export interface PluginLogPage {
    pluginId: string;
    level: PluginLogLevel;
    /** Newest first, as the activity feed and the script history send. The download is the file as written, oldest first */
    entries: PluginLogEntry[];
}

/**
 * generated from [PluginGrantList](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export interface PluginGrantList {
    /** Every capability every installed plugin is asking for, refused ones included */
    grants: PluginGrant[];
}

/**
 * Every capability an operator chooses between. Capabilities that fan out and merge without
 * ranking are deliberately absent: order changes nothing about a union
 * generated from [ProviderCatalogue](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export interface ProviderCatalogue {
    capabilities: ProviderCapabilityState[];
}

/**
 * A plugin as the settings list sees it. Carries no configured VALUES, only which secrets are set
 * generated from [PluginSummary](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export interface PluginSummary {
    id: string;
    name: string;
    version: string;
    capabilities: string[];
    /** Whether the manifest declares the `trackFetcher` permission, so its records reach air through the station's own track fetcher and that fetcher needs its own authorization. Not the same as the `stream` capability, which a plugin that mints its own stream URLs declares too. Absent means it does not */
    usesTrackFetcher?: boolean;
    status: PluginStatus;
    origin: PluginOrigin;
    enabled: boolean;
    description?: string;
    icon?: string;
    configFields: ConfigFieldDescriptor[];
    /** Whether a value is currently stored, per `secret` field under its own key and per `secret` cell under `field/rowId/column`. Never the value itself */
    secretsConfigured: Record<string, boolean>;
    /** When this plugin was first ever enabled. Absent means it never has been, so the console asks before it is */
    firstEnabledAt?: DateTime;
    /** The last recorded failure. Absent means it is not currently unhappy */
    lastError?: string;
    /** When the breaker will probe this plugin again on its own. Absent means no probe is pending */
    nextProbeAt?: DateTime;
}

export interface PluginSummaryInput {
    id: string;
    name: string;
    version: string;
    capabilities: string[];
    /** Whether the manifest declares the `trackFetcher` permission, so its records reach air through the station's own track fetcher and that fetcher needs its own authorization. Not the same as the `stream` capability, which a plugin that mints its own stream URLs declares too. Absent means it does not */
    usesTrackFetcher?: boolean;
    status: PluginStatus;
    origin: PluginOrigin;
    enabled: boolean;
    description?: string;
    icon?: string;
    configFields: ConfigFieldDescriptor[];
    /** Whether a value is currently stored, per `secret` field under its own key and per `secret` cell under `field/rowId/column`. Never the value itself */
    secretsConfigured: Record<string, boolean>;
    /** The last recorded failure. Absent means it is not currently unhappy */
    lastError?: string;
}

/** Rehydrates every wire-encoded scalar in a PluginSummary into its runtime type. Mutates and returns `raw`. */
export function revivePluginSummary(raw: PluginSummary): PluginSummary {
    const __o0 = raw as unknown as Record<string, unknown>;
    if (__o0['firstEnabledAt'] != null) {
        __o0['firstEnabledAt'] = __dt(__o0['firstEnabledAt'], 'PluginSummary.firstEnabledAt');
    }
    if (__o0['nextProbeAt'] != null) {
        __o0['nextProbeAt'] = __dt(__o0['nextProbeAt'], 'PluginSummary.nextProbeAt');
    }
    return raw;
}

/**
 * What an import did
 * generated from [PluginImportResult](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export interface PluginImportResult {
    /** The id the imported plugin claimed */
    pluginId: string;
    /** The same version was already loaded, so the station runs the build it had until it restarts. False for a new plugin and for a new version */
    restartRequired: boolean;
    /** Every plugin, as the catalogue now stands. An import can take an older version away as well as add one */
    plugins: PluginSummary[];
}

export interface PluginImportResultInput {
    /** The id the imported plugin claimed */
    pluginId: string;
    /** The same version was already loaded, so the station runs the build it had until it restarts. False for a new plugin and for a new version */
    restartRequired: boolean;
    /** Every plugin, as the catalogue now stands. An import can take an older version away as well as add one */
    plugins: PluginSummaryInput[];
}

/** Rehydrates every wire-encoded scalar in a PluginImportResult into its runtime type. Mutates and returns `raw`. */
export function revivePluginImportResult(raw: PluginImportResult): PluginImportResult {
    const __o0 = raw as unknown as Record<string, unknown>;
    {
        const __a1 = __o0['plugins'] as unknown[];
        for (let __i2 = 0; __i2 < __a1.length; __i2++) {
            revivePluginSummary(__a1[__i2] as never);
        }
    }
    return raw;
}

/**
 * A summary plus the stored NON-SECRET configuration
 * generated from [PluginDetail](../../../../../apps/api/data/contracts/plugins/plugins.types.ck)
 */
export interface PluginDetail extends PluginSummary {
    /** Absolute path of the plugin's directory on the station */
    dir: string;
    config: Record<string, unknown>;
    oauthConnected?: boolean;
    logLevel: PluginLogLevel;
}

export interface PluginDetailInput extends PluginSummaryInput {
    /** Absolute path of the plugin's directory on the station */
    dir: string;
    config: Record<string, unknown>;
    oauthConnected?: boolean;
    logLevel: PluginLogLevel;
}

/** Rehydrates every wire-encoded scalar in a PluginDetail into its runtime type. Mutates and returns `raw`. */
export function revivePluginDetail(raw: PluginDetail): PluginDetail {
    revivePluginSummary(raw as never);
    return raw;
}
