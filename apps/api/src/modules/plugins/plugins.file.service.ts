import { Injectable } from 'injectkit';
import { httpError, IsHttpError } from '@maroonedsoftware/errors';
import { isRowSecretKey, type ConfigField } from '@deadair/plugin-sdk';
import { movedSecretFields, secretColumnsOf } from '#modules/shared/config.rows.js';
import { declaresSecret, sentToInWords, unnamedAddresses } from '#modules/shared/credential.address.js';
import { PluginConfigRepository } from './plugin.config.repository.js';
import { PLUGIN_OAUTH_SECRET_KEY } from './plugin.oauth.secret.js';
import { PluginRegistry } from './plugin.registry.js';
import { PluginsService } from './plugins.service.js';
import type { PluginsFile } from './types/plugins.types.js';

/** What says, in the file itself, what this is. The contract refuses anything else before this is reached. */
export const PLUGINS_FILE_FORMAT = 'deadair.plugins';

/** The version of the document's shape. It moves only when the shape does, never with the station. */
export const PLUGINS_FILE_VERSION = 1;

/** What a plugins file did to this station, by each plugin's name. */
export interface PluginsFileReading {
    adding: string[];
    changing: string[];
    skipped: string[];
    dropped: string[];
    notices: string[];
    /** Credentials to enter again, each with the address it would be sent to and whether the file chose it. */
    credentials: string[];
}

/** A field whose value is stored in the plain half of a plugin's config. */
const isPlainField = (field: ConfigField): boolean => field.type !== 'secret' && field.type !== 'note';

/**
 * How the station's plugins are set up, as a file, and that file back in.
 *
 * The plain half of each plugin's settings travels, read through the plugin's manifest as it stands:
 * only the fields it declares as plain, and in a list only the columns it does not mark secret. A row
 * can hold more than that (a field a plugin upgrade has since made a secret keeps its old plaintext
 * until the plugin's form is next saved), and none of it leaves. No credential travels, and that
 * includes the tokens an account connection keeps: the file names which were set, and the import
 * answers with those this station does not hold, the design's redacted default.
 *
 * The import writes through {@link PluginsService.importPluginConfig}, the same checks and write as the
 * Plugins page, so the plugin's own schema judges what it is given and the plugin is reinitialized only
 * once the import commits. Nothing else writes `plugin_configs` here, because nothing watches that
 * table. A plugin this station does not have installed, one it cannot load, and a form the plugin's
 * schema refuses (a credential it requires, which the file cannot carry) are reported and skipped, never
 * a reason to refuse the backup. An import never turns a plugin on or off.
 */
@Injectable()
export class PluginsFileService {
    constructor(
        private readonly registry: PluginRegistry,
        private readonly configs: PluginConfigRepository,
        private readonly plugins: PluginsService,
    ) {}

    /** Every installed plugin's saved settings, in id order. */
    async exportFile(): Promise<PluginsFile> {
        const installed = new Set(this.registry.list().map(record => record.id));
        const rows = (await this.configs.list()).filter(row => installed.has(row.pluginId)).sort((a, b) => a.pluginId.localeCompare(b.pluginId));

        return {
            format: PLUGINS_FILE_FORMAT,
            version: PLUGINS_FILE_VERSION,
            plugins: rows.map(row => ({
                id: row.pluginId,
                enabled: row.enabled,
                config: plainHalf(this.registry.get(row.pluginId)?.manifest?.configFields ?? [], row.config),
                secrets: Object.keys(row.secrets).filter(key => row.secrets[key] !== ''),
            })),
        };
    }

    /** Saves each plugin's settings from the file, through the Plugins page's own path, and says what it did. */
    async importFile(file: PluginsFile): Promise<PluginsFileReading> {
        if (file.version > PLUGINS_FILE_VERSION) {
            throw httpError(400).withDetails({
                message: `this station reads version ${PLUGINS_FILE_VERSION} of a plugins file, and this file is version ${file.version}`,
            });
        }

        const reading: PluginsFileReading = { adding: [], changing: [], skipped: [], dropped: [], notices: [], credentials: [] };

        for (const entry of file.plugins) {
            const record = this.registry.get(entry.id);
            if (record === undefined) {
                reading.dropped.push(`${entry.id}: not installed on this station`);
                continue;
            }
            const manifest = record.manifest;
            const name = manifest?.name ?? entry.id;
            if (manifest === undefined) {
                reading.dropped.push(`${name}: this station could not load it`);
                continue;
            }

            const fields = manifest.configFields;
            const existing = await this.configs.get(entry.id);
            const held = existing?.secrets ?? {};
            const submitted: Record<string, unknown> = {};
            for (const field of fields.filter(isPlainField)) {
                if (Object.hasOwn(entry.config, field.key)) submitted[field.key] = entry.config[field.key];
            }

            const cleared = new Set(Object.keys(movedSecretFields(fields, existing?.config ?? {}, key => Boolean(held[key]), submitted)));
            for (const key of cleared) submitted[key] = null;

            const unchanged = cleared.size === 0 && Object.entries(submitted).every(([key, value]) => same(existing?.config[key], value));
            if (unchanged) {
                reading.skipped.push(name);
            } else {
                try {
                    await this.plugins.importPluginConfig(entry.id, submitted);
                } catch (error) {
                    // Only a refusal of THIS plugin's form is a line in the report. A denial (the actor
                    // may not configure it) or a fault (its stored secrets would not decrypt) is the
                    // import's failure and says so, rather than reading as a backup partly applied.
                    if (!IsHttpError(error) || !REPORTED_REFUSALS.has(error.statusCode)) throw error;
                    reading.dropped.push(refusalOf(name, fields, error));
                    continue;
                }
                (existing === undefined ? reading.adding : reading.changing).push(name);
                for (const key of cleared)
                    reading.notices.push(`${name}: ${labelOf(fields, key)} was cleared, because the file moves the address it is sent to`);
            }

            if (entry.enabled && existing?.enabled !== true) {
                reading.notices.push(`${name} was on where the file came from, and stays off here until it is turned on under Plugins`);
            }
            const before = existing?.config ?? {};
            const after = { ...before, ...submitted };
            // Only what this plugin declares: the name is the file's text and becomes a line of the report.
            const named = new Set(entry.secrets.filter(key => key === PLUGIN_OAUTH_SECRET_KEY || declaresSecret(fields, key)));
            for (const key of named) {
                if (cleared.has(key) || !held[key]) {
                    reading.credentials.push(`${name}: ${labelOf(fields, key)}${sentToInWords(fields, key, before, after)}`);
                }
            }
            const answered = (key: string): boolean => named.has(key) || (Boolean(held[key]) && !cleared.has(key));
            reading.notices.push(...unnamedAddresses(fields, answered, before, after).map(sentence => `${name}: ${sentence}`));
        }

        return reading;
    }
}

/** Two stored values compared as JSON, which is how they are stored. */
const same = (left: unknown, right: unknown): boolean => JSON.stringify(left ?? null) === JSON.stringify(right ?? null);

/** A credential's name for a person: its field's label, a list's and its column's for a cell, or the account connection. */
function labelOf(fields: readonly ConfigField[], key: string): string {
    if (key === PLUGIN_OAUTH_SECRET_KEY) return 'its account connection';
    if (!isRowSecretKey(key)) return fields.find(field => field.key === key)?.label ?? key;

    const [fieldKey, , columnKey] = key.split('/');
    const field = fields.find(candidate => candidate.key === fieldKey);
    if (field === undefined) return key;
    return `${field.label}: ${secretColumnsOf(field).find(column => column.key === columnKey)?.label ?? columnKey}`;
}

/** The statuses that mean this one plugin's form was refused, and nothing worse. */
const REPORTED_REFUSALS: ReadonlySet<number> = new Set([404, 409, 422]);

/**
 * Why a plugin's form was refused, naming the fields and never repeating the refusal's own words.
 *
 * Those words are the plugin's: its schema's messages, checked against the form merged with the
 * secrets this station holds, so a refinement that echoes its input would put a held credential into a
 * report the operator downloads and shares. The field names are the manifest's, and safe.
 */
function refusalOf(name: string, fields: readonly ConfigField[], error: { statusCode: number; details?: unknown }): string {
    if (error.statusCode !== 422) return `${name}: this station would not save its settings`;
    const details = typeof error.details === 'object' && error.details !== null ? (error.details as Record<string, unknown>) : {};
    const named = fields.filter(field => Object.hasOwn(details, field.key)).map(field => field.label);
    return named.length === 0 ? `${name}: its own check refused these settings` : `${name}: its own check refused ${named.join(', ')}`;
}

/**
 * A plugin's stored plain settings, cut to what its manifest declares plain today.
 *
 * A list keeps its rows, each without the columns the manifest marks secret. A plugin whose manifest
 * cannot be read declares nothing, so nothing of it travels but its name and its switch.
 */
function plainHalf(fields: readonly ConfigField[], stored: Readonly<Record<string, unknown>>): Record<string, unknown> {
    const plain: Record<string, unknown> = {};
    for (const field of fields.filter(isPlainField)) {
        if (!Object.hasOwn(stored, field.key)) continue;
        const value = stored[field.key];
        const secret = secretColumnsOf(field).map(column => column.key);
        plain[field.key] =
            secret.length > 0 && Array.isArray(value)
                ? value.map(row =>
                      typeof row === 'object' && row !== null
                          ? Object.fromEntries(Object.entries(row as Record<string, unknown>).filter(([key]) => !secret.includes(key)))
                          : row,
                  )
                : value;
    }
    return plain;
}
