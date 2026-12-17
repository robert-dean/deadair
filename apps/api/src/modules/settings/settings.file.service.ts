import { Injectable } from 'injectkit';
import { AppConfig } from '@maroonedsoftware/appconfig';
import { httpError } from '@maroonedsoftware/errors';
import { isRowSecretKey } from '@deadair/plugin-sdk';
import { holdsRowSecrets, movedSecretFields, secretColumnsOf } from '#modules/shared/config.rows.js';
import { parseSetting, serializeSetting, type SettingValue } from './setting.values.js';
import { findDescriptor, isSecretField, isValueField, SETTING_DESCRIPTORS, type SettingDescriptor } from './settings.registry.js';
import { SettingsService } from './settings.service.js';
import type { SettingsFile } from './types/settings.types.js';

/** What says, in the file itself, what this is. The contract refuses anything else before this is reached. */
export const SETTINGS_FILE_FORMAT = 'deadair.settings';

/** The version of the document's shape. It moves only when the shape does, never with the station. */
export const SETTINGS_FILE_VERSION = 1;

/** What a settings file did to this station, by each setting's label. */
export interface SettingsFileReading {
    adding: string[];
    changing: string[];
    skipped: string[];
    dropped: string[];
    notices: string[];
    /** Credentials the file says were set and this station does not hold, to be entered again. */
    credentials: string[];
}

/**
 * The station's settings as a file, and that file back in.
 *
 * What travels is what an operator SET: a setting left at its default is absent, so a file taken on
 * one build does not pin another build's newer default. A credential never travels. The file names
 * the ones that were set, and the import answers with those this station does not hold, which is the
 * design's redacted default ([backup-and-restore](https://github.com/robert-dean/deadair/discussions/6)):
 * a checklist of credentials beats a file that is itself a credential.
 *
 * The import writes through {@link SettingsService.write} and nothing else, because that is where the
 * reload is deferred until the commit and the stream's files are rendered. Writing the rows directly
 * would leave the running station on its old settings with the console showing the new ones.
 */
@Injectable()
export class SettingsFileService {
    constructor(
        private readonly settings: SettingsService,
        private readonly config: AppConfig,
    ) {}

    /** Every setting this station has set, as the settings page reads it, and the keys of the credentials it holds. */
    exportFile(): SettingsFile {
        const values: Record<string, SettingValue> = {};
        const secrets: string[] = [];

        for (const descriptor of SETTING_DESCRIPTORS) {
            if (!isValueField(descriptor)) continue;
            if (isSecretField(descriptor)) {
                if (this.holdsSecret(descriptor.key)) secrets.push(descriptor.key);
                continue;
            }
            // A list whose rows hold credentials is stored with every credential taken out, so its
            // value travels as it is; the cells are named beside it.
            if (holdsRowSecrets(descriptor)) secrets.push(...this.storedCellsOf(descriptor.key));

            const stored = this.stored(descriptor.key);
            if (stored !== undefined) values[descriptor.key] = parseSetting(descriptor, stored);
        }

        return { format: SETTINGS_FILE_FORMAT, version: SETTINGS_FILE_VERSION, values, secrets };
    }

    /**
     * Writes what a file sets, and answers with what it did.
     *
     * A setting the file sets is written whether or not this station had set it, which is what a merge
     * means for a key and a value: the file is the operator saying what it should be. One whose value
     * is already the same is skipped. One this station does not have, one that is a credential, and one
     * whose value this station would refuse are dropped with the reason, never a reason to refuse the
     * file, so one setting a later build added cannot cost an operator the rest.
     *
     * A stored credential whose address the file moves is CLEARED rather than kept, since a credential
     * is never sent to a new address, and is named among those to enter again. Refusing the save
     * instead, as the settings page does, would refuse the whole backup over one mail server.
     */
    async importFile(file: SettingsFile): Promise<SettingsFileReading> {
        if (file.version > SETTINGS_FILE_VERSION) {
            throw httpError(400).withDetails({
                message: `this station reads version ${SETTINGS_FILE_VERSION} of a settings file, and this file is version ${file.version}`,
            });
        }

        const reading: SettingsFileReading = { adding: [], changing: [], skipped: [], dropped: [], notices: [], credentials: [] };
        const submitted: Record<string, unknown> = {};

        for (const [key, value] of Object.entries(file.values)) {
            const descriptor = findDescriptor(key);
            if (descriptor === undefined || !isValueField(descriptor)) {
                reading.dropped.push(`${key}: this station has no such setting`);
                continue;
            }
            if (isSecretField(descriptor)) {
                reading.dropped.push(`${descriptor.label}: a credential is never read from a file`);
                continue;
            }

            const serialized = serializeSetting(descriptor, value);
            if ('rejected' in serialized) {
                reading.dropped.push(serialized.rejected.message);
                continue;
            }

            const stored = this.stored(key);
            if (stored === serialized.value) {
                reading.skipped.push(descriptor.label);
                continue;
            }
            (stored === undefined ? reading.adding : reading.changing).push(descriptor.label);
            submitted[key] = value;
        }

        const cleared = new Set(Object.keys(this.movedSecrets(submitted)));
        for (const key of cleared) {
            submitted[key] = '';
            reading.notices.push(`${labelOf(key)} was cleared, because the file moves the address it is sent to`);
        }

        for (const key of new Set(file.secrets)) {
            if (cleared.has(key) || !this.holdsSecret(key)) reading.credentials.push(labelOf(key));
        }

        if (Object.keys(submitted).length > 0) await this.settings.write(submitted);
        return reading;
    }

    /** The stored credentials this submission would keep while moving the address each is sent to. */
    private movedSecrets(submitted: Record<string, unknown>): Record<string, string> {
        const stored: Record<string, unknown> = {};
        for (const descriptor of SETTING_DESCRIPTORS) {
            const sentTo = descriptor.sentTo;
            if (sentTo !== undefined && this.config.has(sentTo)) stored[sentTo] = this.config.get(sentTo, '');
        }
        return movedSecretFields(SETTING_DESCRIPTORS, stored, key => this.holdsSecret(key), submitted);
    }

    /** What is stored under a key, as text, or nothing when it is not set. */
    private stored(key: string): string | undefined {
        return this.config.has(key) ? this.config.get(key, '') : undefined;
    }

    private holdsSecret(key: string): boolean {
        return this.config.has(key) && this.config.get(key, '') !== '';
    }

    /** The keys of the credential cells a list setting holds, as the config sees them. */
    private storedCellsOf(fieldKey: string): string[] {
        const prefix = `${fieldKey}/`;
        return Object.entries(this.config.toObject() as Record<string, unknown>)
            .filter(([key, value]) => key.startsWith(prefix) && isRowSecretKey(key) && typeof value === 'string' && value !== '')
            .map(([key]) => key);
    }
}

/** A credential's name for a person: its setting's label, or for a cell in a list the list's and the column's. */
function labelOf(key: string): string {
    if (!isRowSecretKey(key)) return findDescriptor(key)?.label ?? key;

    const [fieldKey, , columnKey] = key.split('/');
    const descriptor: SettingDescriptor | undefined = fieldKey === undefined ? undefined : findDescriptor(fieldKey);
    if (descriptor === undefined) return key;
    const column = secretColumnsOf(descriptor).find(candidate => candidate.key === columnKey);
    return `${descriptor.label}: ${column?.label ?? columnKey}`;
}
