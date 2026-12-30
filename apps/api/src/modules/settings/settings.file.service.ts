import { Injectable } from 'injectkit';
import { AppConfig } from '@maroonedsoftware/appconfig';
import { httpError } from '@maroonedsoftware/errors';
import { isRowSecretKey } from '@deadair/plugin-sdk';
import { holdsRowSecrets, movedSecretFields, secretColumnsOf } from '#modules/shared/config.rows.js';
import { declaresSecret, sentToInWords, unnamedAddresses } from '#modules/shared/credential.address.js';
import { parseSetting, serializeSetting, type SettingValue } from './setting.values.js';
import { settingInWords } from './setting.words.js';
import { findDescriptor, isSecretField, isValueField, SETTING_DESCRIPTORS, type NeverFromFile, type SettingDescriptor } from './settings.registry.js';
import { SettingsService } from './settings.service.js';
import type { SettingsFile } from './types/settings.types.js';

/** What says, in the file itself, what this is. The contract refuses anything else before this is reached. */
export const SETTINGS_FILE_FORMAT = 'deadair.settings';

/** The version of the document's shape. It moves only when the shape does, never with the station. */
export const SETTINGS_FILE_VERSION = 1;

/** Why an import leaves a `neverFromFile` setting as it is, for the operator reading the report. */
const LEFT_ALONE: Readonly<Record<NeverFromFile, string>> = {
    signIn: 'left as it is, because it decides who can sign in to this station. Enter it by hand under Settings if you want it',
    passkeyAddress: 'left as it is, because this station accepts passkeys at that address. Enter it by hand under Settings if you want it',
    collector:
        'left as it is, because this station would send its metrics and traces to that address. Enter it by hand under Settings if you want it',
};

/**
 * What a settings file did to this station, by each setting's label.
 *
 * `adding` and `changing` say the values too ({@link settingInWords}), since a setting has no switch
 * to land behind: agreeing to the import is agreeing to them.
 */
export interface SettingsFileReading {
    adding: string[];
    changing: string[];
    skipped: string[];
    dropped: string[];
    notices: string[];
    /** Credentials the file says were set and this station does not hold, to be entered again, each with where it is sent. */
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
 * Nor does a setting marked `neverFromFile`: the identity providers, the allowlist, the mail server
 * and the public URL, which decide who can get in, and the telemetry collector, which is sent the
 * station's numbers. A file can come from somebody else, and one of the first written from it can
 * sign its author in as the operator. The export leaves them out and the import refuses them.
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

    /** What this station has set and a file may hold, as the settings page reads it, and the keys of the credentials that go with it. */
    exportFile(): SettingsFile {
        const values: Record<string, SettingValue> = {};
        const secrets: string[] = [];

        for (const descriptor of SETTING_DESCRIPTORS) {
            if (!isValueField(descriptor) || descriptor.neverFromFile) continue;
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
     * instead, as the settings page does, would refuse the whole backup over one address.
     *
     * A setting marked `neverFromFile` is left as it is whatever the file holds, and named with the
     * reason, since an older file still carries them. Its credentials are not asked for either: they
     * belong to a row or a server this import did not write.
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
            const stored = this.stored(key);
            if (descriptor.neverFromFile) {
                if ('value' in serialized && stored === serialized.value) reading.skipped.push(descriptor.label);
                else reading.dropped.push(`${descriptor.label}: ${LEFT_ALONE[descriptor.neverFromFile]}`);
                continue;
            }
            if ('rejected' in serialized) {
                reading.dropped.push(serialized.rejected.message);
                continue;
            }

            if (stored === serialized.value) {
                reading.skipped.push(descriptor.label);
                continue;
            }
            (stored === undefined ? reading.adding : reading.changing).push(settingInWords(descriptor, serialized.value, stored));
            submitted[key] = value;
        }

        const cleared = new Set(Object.keys(this.movedSecrets(submitted)));
        for (const key of cleared) {
            submitted[key] = '';
            reading.notices.push(`${labelOf(key)} was cleared, because the file moves the address it is sent to`);
        }

        const before = this.storedAddresses();
        const after = { ...before, ...submitted };
        // Only what this station declares: the name is the file's text and becomes a line of the report.
        const named = new Set(file.secrets.filter(key => declaresSecret(SETTING_DESCRIPTORS, key)));
        for (const key of named) {
            if (ownerOf(key)?.neverFromFile) continue;
            if (cleared.has(key) || !this.holdsSecret(key)) {
                reading.credentials.push(`${labelOf(key)}${sentToInWords(SETTING_DESCRIPTORS, key, before, after)}`);
            }
        }

        const answered = (key: string): boolean => named.has(key) || (this.holdsSecret(key) && !cleared.has(key));
        reading.notices.push(...unnamedAddresses(SETTING_DESCRIPTORS, answered, before, after));

        if (Object.keys(submitted).length > 0) await this.settings.write(submitted);
        return reading;
    }

    /** The stored credentials this submission would keep while moving the address each is sent to. */
    private movedSecrets(submitted: Record<string, unknown>): Record<string, string> {
        return movedSecretFields(SETTING_DESCRIPTORS, this.storedAddresses(), key => this.holdsSecret(key), submitted);
    }

    /** The stored value of every setting a credential is sent to. */
    private storedAddresses(): Record<string, unknown> {
        const stored: Record<string, unknown> = {};
        for (const descriptor of SETTING_DESCRIPTORS) {
            const sentTo = descriptor.sentTo;
            if (sentTo !== undefined && this.config.has(sentTo)) stored[sentTo] = this.config.get(sentTo, '');
        }
        return stored;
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

/** The setting a credential belongs to: itself, or for a cell in a list, the list. */
function ownerOf(key: string): SettingDescriptor | undefined {
    return findDescriptor(isRowSecretKey(key) ? (key.split('/')[0] ?? key) : key);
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
