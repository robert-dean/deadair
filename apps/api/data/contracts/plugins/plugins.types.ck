options {
    keys: {
        area: plugins
    }
}

contract PluginStatus: enum(discovered, disabled, misconfigured, active, failed) # Lifecycle state of a plugin the host knows about

# Where the station found a plugin: shipped inside the image, or installed by the operator into the plugins
# directory on the data volume. Says nothing about trust; both kinds run inside the station with its privileges
contract PluginOrigin: enum(bundled, installed)

contract ConfigFieldType: enum(string, text, url, secret, number, boolean, select, multiselect, list, note)

# What a `number` field's value is measured in. The stored value is always in this unit; only the
# control the operator touches changes, so a byte count stays a byte count everywhere it is read and
# a `fraction` stays the share between 0 and 1 that the code multiplying by it wants
contract ConfigFieldUnit: enum(bytes, fraction)

# The control a field asks to be drawn with, where the ordinary one for its type reads badly. Opt-in
# per field rather than inferred, because a slider is right for a value you feel for and wrong for
# one you have to hit exactly, and `tags` is right for a comma-separated line that is really a SET
# and wrong for one that is prose. Nothing about the stored value changes either way
contract ConfigFieldControl: enum(slider, tags)

# One choice of a `select` config field
contract ConfigFieldOption: {
    value: string(min=1, max=200)
    label: string(min=1, max=200)
}

# Where a field's or a column's choices come from when only the console can enumerate them: the
# station's own tables, the platform's zone list, the enabled plugins that can do one of five jobs,
# or the models the selected model plugin currently offers. Resolved by the console either way
contract ConfigFieldOptionSource: enum(station.newsCategories, station.newsFeeds, station.podcastShows, station.narrationSeries, station.ownShows, intl.timeZones, plugins.speech, plugins.llm, plugins.mixer, plugins.analysis, plugins.similarity, llm.models)

# One column of a `list` field. Every ordinary cell is stored as a string in the row, so this describes the
# control rather than the value; a `secret` cell is encrypted on its own and is never in the row at all
contract ConfigFieldColumn: {
    key: string(min=1, max=200)
    label: string(min=1, max=200)
    type: enum(string, url, select, secret)
    required?: boolean
    placeholder?: string(max=400)
    options?: array(ConfigFieldOption)
    optionsFrom?: ConfigFieldOptionSource
    dependsOn?: string(min=1, max=200) # Key of another column in the same list. This cell applies only to a row whose cell there holds one of `dependsOnValues`. Stronger than a field's `dependsOn`, which only hides a control: a cell that does not apply is neither sent by the console nor read by the host, so a `url` column that does not apply to a row contributes no hostname to the plugin's allowlist. A target this list does not declare, or a target cell still empty, shows the cell
    dependsOnValues?: array(string(min=1, max=200)) # The values of the `dependsOn` cell this one applies to. Omitted means any non-empty value; ignored without a target
    sentTo?: string(min=1, max=200) # `secret` only: key of the address column in the same list this credential is sent to. A save that keeps the stored credential while that row's address moves to another origin is refused
    multiline?: boolean # `secret` only: line breaks are part of this credential, so a save keeps them while it strips every other control character
}

# A row a `list` field offers to start from instead of an empty one. Adding a row from it fills the cells it names, by column key, and nothing records which preset a row came from
contract ConfigFieldPreset: {
    label: string(min=1, max=200) # What the operator picks it by
    cells: record(string, string(max=2000)) # Cell values by column key. A key with no column, or a `secret` column's, is ignored
}

# Mirrors the plugin SDK's `ConfigField`: enough for a console to render the settings form with no per-plugin code
contract ConfigFieldDescriptor: {
    key: string(min=1, max=200)
    label: string(min=1, max=200)
    type: ConfigFieldType
    required?: boolean
    default?: string | number | boolean
    unit?: ConfigFieldUnit # `number` only, and ignored elsewhere
    control?: ConfigFieldControl # `slider` for a `number` with both `min` and `max`, `tags` for a `string` holding a comma-separated set
    step?: number # How coarsely a `control` moves, in the field's own unit. Ignored without one, and defaults to 1
    min?: number # `number` only: the smallest value that will be accepted, inclusive
    max?: number # `number` only: the largest value that will be accepted, inclusive
    placeholder?: string(max=400)
    help?: string(max=2000)
    options?: array(ConfigFieldOption)
    optionsFrom?: ConfigFieldOptionSource # Choices only the console can enumerate. Merged where a plugin's own suggestions are, and outranked by them
    columns?: array(ConfigFieldColumn) # `list` only, and ignored elsewhere
    presets?: array(ConfigFieldPreset) # `list` only: rows the Add button offers to start from, beside an empty one
    dependsOn?: string(min=1, max=200) # Key of the field this one is only relevant to
    rangeWith?: string(min=1, max=200) # Key of the `number` field that is the upper end of the range this one opens, declared on the lower end only. Still two settings, each validated by name; the console draws them as one control whose handles cannot cross
    sentTo?: string(min=1, max=200) # `secret` only: key of the address field this credential is sent to. A save that keeps the stored credential while that address moves to another origin is refused
    multiline?: boolean # `secret` only: line breaks are part of this credential, so a save keeps them while it strips every other control character
}

# A plugin as the settings list sees it. Carries no configured VALUES, only which secrets are set
contract PluginSummary: {
    id: string(min=1, max=200)
    name: string(min=1, max=200)
    version: string(min=1, max=100)
    capabilities: array(string(min=1, max=100))
    usesTrackFetcher?: boolean # Whether the manifest declares the `trackFetcher` permission, so its records reach air through the station's own track fetcher and that fetcher needs its own authorization. Not the same as the `stream` capability, which a plugin that mints its own stream URLs declares too. Absent means it does not
    status: PluginStatus
    origin: PluginOrigin
    enabled: boolean
    description?: string(max=2000)
    icon?: string(max=2000)
    configFields: array(ConfigFieldDescriptor)
    secretsConfigured: record(string, boolean) # Whether a value is currently stored, per `secret` field under its own key and per `secret` cell under `field/rowId/column`. Never the value itself
    firstEnabledAt?: readonly datetime # When this plugin was first ever enabled. Absent means it never has been, so the console asks before it is
    lastError?: string(max=4000) # The last recorded failure. Absent means it is not currently unhappy
    nextProbeAt?: readonly datetime # When the breaker will probe this plugin again on its own. Absent means no probe is pending
}

# Whether a capability has ONE answer or is asked of everything in turn. `one` stores a plugin id
# and `ordered` stores a list of them; see `plugins/plugin.providers.ts`, which both this and the
# station read the pairing from
contract ProviderMode: enum(one, ordered)

# One plugin's standing for one capability, as the Providers section draws it
contract ProviderCandidate: {
    pluginId: string(min=1, max=200)
    name: string(min=1, max=200) # The plugin's own name, which is what an operator knows it by. The id is what is stored
    enabled: boolean
    status: PluginStatus
    position?: int(min=1) # Where in the asking order this plugin sits, counting from 1. Absent when it cannot currently answer, which is every status but `active`
    listed: boolean # Whether the operator named this plugin, as opposed to it being here because it is installed. False everywhere when nothing is set
    inUse: boolean # Whether the station reaches this plugin for this capability. Every active candidate for an `ordered` capability, and only the chosen one for a `one`
    declaredPriority?: int # `enrichment` only: the number the plugin's AUTHOR gave it, which orders whatever the operator did not. Lower wins a conflicting fact
}

# One capability, who can answer it, and what the operator has said about the order
contract ProviderCapabilityState: {
    capability: string(min=1, max=100) # The manifest capability, which is also the console's anchor for this block
    mode: ProviderMode
    settingKey: string(min=1, max=200) # The `deadair.settings` key the console writes. Its descriptor carries the wording
    configured: string(max=8000) # The raw stored value, so the console can tell a default order from one somebody set. Empty when nothing is stored
    candidates: array(ProviderCandidate) # Active plugins first, in the order the station asks them, then the ones that cannot answer
    stale: array(string(min=1, max=200)) # Ids named in the setting that no active plugin answers to. Ordering never gates, so these cost nothing but say nothing either until they are shown
    unanswered: boolean # `one` only: a plugin is named and is not an active candidate, so the station has NO provider for this. The dangerous state, because naming one is an instruction and never falls back
}

# Every capability an operator chooses between. Capabilities that fan out and merge without
# ranking are deliberately absent: order changes nothing about a union
contract ProviderCatalogue: {
    capabilities: array(ProviderCapabilityState)
}

# A plugin handed over from the browser. The generated client types the body as `FormData`, so
# nothing checks this shape. It says what to send
contract PluginImport: {
    file: binary # The gzip tarball npm pack writes: every entry under package/, holding package.json and the built code, at most 64 MB
}

# What an import did
contract PluginImportResult: {
    pluginId: string(min=1, max=200) # The id the imported plugin claimed
    restartRequired: boolean # The same version was already loaded, so the station runs the build it had until it restarts. False for a new plugin and for a new version
    plugins: array(PluginSummary) # Every plugin, as the catalogue now stands. An import can take an older version away as well as add one
}

contract PluginLogLevel: enum(debug, info, warn, error)

contract PluginLogEntry: {
    ts: string(max=40)
    level: PluginLogLevel
    text: string(max=65536) # Must match MAX_LINE_BYTES_CEILING in apps/api/src/logging/rotating.log.store.ts. Change both together
}

contract PluginLogPage: {
    pluginId: string(min=1, max=200)
    level: PluginLogLevel
    entries: array(PluginLogEntry) # Newest first, as the activity feed and the script history send. The download is the file as written, oldest first
}

contract PluginLogQuery: {
    limit?: int(min=1, max=2000)
    level?: PluginLogLevel
}

contract PluginLogLevelInput: {
    level: PluginLogLevel
}

# A summary plus the stored NON-SECRET configuration
contract PluginDetail: PluginSummary & {
    dir: string(min=1, max=4096) # Absolute path of the plugin's directory on the station
    config: record(string, unknown)
    oauthConnected?: boolean
    logLevel: PluginLogLevel
}

# A submitted settings form. Secret values arrive in here and are never echoed back
contract PluginConfigInput: {
    config: record(string, unknown)
}

# What a plugin may do with a capability it asked for. Denied is the default and needs no row: a
# capability is refused until somebody allows it, so "never answered" and "refused" are one state
contract GrantDecision: enum(allowed, denied)

# One capability a plugin asked for, with the station's answer. The ask is the plugin's manifest and
# the answer is a row, so a plugin that stops asking stops appearing here whatever was stored
contract PluginGrant: {
    pluginId: string(min=1, max=200)
    pluginName: string(min=1, max=200)
    capability: string(min=1, max=100) # The host's own id for it, e.g. `network.open`
    label: string(min=1, max=200) # What the host calls the capability
    describes: string(min=1, max=2000) # What allowing it opens up, in the station's words
    reason: string(min=1, max=2000) # Why this plugin says it needs it, in the plugin's words
    decision: GrantDecision
}

contract PluginGrantList: {
    grants: array(PluginGrant) # Every capability every installed plugin is asking for, refused ones included
}

contract PluginGrantInput: {
    capability: string(min=1, max=100)
    decision: GrantDecision
}

# Outcome of the plugin's own `testConnection()`
contract PluginTestResult: {
    ok: boolean
    message?: string(max=4000)
}

# Live choices for a plugin's config fields, keyed by field key, out of the plugin's own
# `suggestConfigOptions()`. What `ConfigFieldDescriptor.options` cannot be: fixed when the manifest
# was written, where these are whatever the operator's own server currently says
contract PluginFieldSuggestions: {
    # Keys the plugin had nothing to say about are simply absent, rather than present and empty
    fields: record(string, array(ConfigFieldOption))
    # False when the plugin does not implement suggestions at all, so a console can tell "nothing to
    # suggest" from "asked and got nothing", and draw a refresh control only where one would do something
    supported: boolean
}

# Where the console should send the browser to obtain the operator's consent. Reported rather than
# redirected to: the route is behind the Bearer floor, so a browser cannot follow a redirect from it
contract PluginOAuthStart: {
    url: url
}

# Outcome of an OAuth callback
contract PluginOAuthResult: {
    pluginId: string(min=1, max=200)
    ok: boolean
    message?: string(max=4000)
}

contract mode(strip) PluginOAuthCallbackQuery: {
    code?: string(max=2048)
    state?: string(max=400)
    error?: string(max=400)
    ubi?: string(max=400)
    # What a desktop-style flow returns instead of `code`: the provider mints a token before the
    # consent screen and hands the same one back, which the plugin exchanges for a session. Last.fm's
    # auth works this way. Listed here because the route parses this query strictly, so an
    # undeclared parameter is a 400 before any plugin code runs
    token?: string(max=2048)
}

# How the station's plugins are set up, as a file to keep or to take to another station. Never a
# credential: the file names the ones that were set, so an import can say which to enter again
contract PluginsFile: {
    format: literal("deadair.plugins") # Says the file is a plugins file
    version: int(min=1) # The version of the document's shape. This station reads version 1
    plugins: array(PluginsFilePlugin, max=500)
}

# One plugin's settings, with its credentials named and never carried
contract PluginsFilePlugin: {
    id: string(min=1, max=200) # Which plugin, as it is installed
    enabled: boolean # Whether it was on where the file came from. An import never turns one on
    config: record(string, unknown) # Its settings form without the credentials, as it was saved
    secrets: array(string(min=1, max=300), max=500) # The keys of the credentials that were set, never their values
}
