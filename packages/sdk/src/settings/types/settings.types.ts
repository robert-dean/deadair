import type { ConfigFieldDescriptor } from '../../plugins/types/plugins.types.js';

/**
 * Which part of the console owns a setting. Every one of these but `schedule`, `personas`, `phrasings` and `providers` is a section of the settings page; `schedule` is edited on the schedule page, beside the timetable it describes, `personas` on the characters page, beside the names it stands behind, `phrasings` on the Voice page's Phrasings tab, beside everything else about what the station says, and `providers` on the Providers section, which draws each capability beside the plugins that answer it rather than as a form of text fields.
 * generated from [SettingGroup](../../../../../apps/api/data/contracts/settings/settings.types.ck)
 */
export type SettingGroup =
    | 'station'
    | 'stream'
    | 'housekeeping'
    | 'mail'
    | 'signin'
    | 'telemetry'
    | 'rotation'
    | 'breaks'
    | 'bulletins'
    | 'playout'
    | 'render'
    | 'llm'
    | 'analysis'
    | 'schedule'
    | 'personas'
    | 'phrasings'
    | 'providers';

/**
 * A submitted settings form. Partial: a key that is present is written, a key that is absent is left
 * alone, so a console may send one field. A secret submitted blank clears it
 * generated from [StationSettingsInput](../../../../../apps/api/data/contracts/settings/settings.types.ck)
 */
export interface StationSettingsInput {
    values: Record<string, unknown>;
}

/**
 * One identity provider row, and whether its issuer answered as one
 * generated from [SigninProviderCheck](../../../../../apps/api/data/contracts/settings/settings.types.ck)
 */
export interface SigninProviderCheck {
    /** The row's name */
    name: string;
    /** What its button says */
    label: string;
    /** The issuer that was asked */
    issuer: string;
    /** Whether the issuer answered with a discovery document naming itself */
    ok: boolean;
    /** Why not, in a sentence. Absent when it answered */
    problem?: string;
}

/**
 * Which invitation to preview
 * generated from [InvitationPreviewQuery](../../../../../apps/api/data/contracts/settings/settings.types.ck)
 */
export interface InvitationPreviewQuery {
    /** The role the invitation would be for. Its subject, its guide link and the station's own wording differ between the two */
    role: 'listener' | 'admin';
}

/**
 * An invitation as it would be emailed now, with a sample link, inviter and date in place of a real one
 * generated from [InvitationPreview](../../../../../apps/api/data/contracts/settings/settings.types.ck)
 */
export interface InvitationPreview {
    /** The subject line */
    subject: string;
    /** The whole HTML part, as a document */
    html: string;
    /** The plain-text part */
    text: string;
    /** Whether the station's saved subject or message was used. False when neither is set, or when what is saved cannot be used and the station's own wording is shown instead */
    ownWording: boolean;
    /** Why the saved wording cannot be used, in a sentence. Absent when it can, or when nothing is saved */
    problem?: string;
}

/**
 * The station's settings as a file, to keep or to take to another station. Holds what an operator set
 * and nothing the station worked out. A credential never travels in one: the file names which were
 * set where it came from, so an import can say which to enter again. Nor do the settings that decide
 * who can sign in, the mail server and the public URL among them, nor the telemetry collector with its
 * headers: an import leaves those as they are
 * generated from [SettingsFile](../../../../../apps/api/data/contracts/settings/settings.types.ck)
 */
export interface SettingsFile {
    /** Says the file is a settings file */
    format: 'deadair.settings';
    /** The version of the document's shape. This station reads version 1 */
    version: number;
    /** Every setting that was set, as the settings page reads it, keyed by the setting's key. A setting left at its default is absent, and so are the sign-in and mail server settings, the public URL and the telemetry collector */
    values: Record<string, unknown>;
    /** The keys of the credentials that were set, never their values */
    secrets: string[];
}

/**
 * A station setting as the console needs to render it. `ConfigFieldDescriptor` is the plugins area's,
 * and shared deliberately: a plugin's settings form and the station's are the same problem, and the
 * console renders both with one component
 * generated from [StationSettingDescriptor](../../../../../apps/api/data/contracts/settings/settings.types.ck)
 */
export interface StationSettingDescriptor extends ConfigFieldDescriptor {
    group: SettingGroup;
}

/**
 * Every identity provider row the station could read, and the ones it could not use at all
 * generated from [SigninProvidersCheck](../../../../../apps/api/data/contracts/settings/settings.types.ck)
 */
export interface SigninProvidersCheck {
    /** In the order the rows are listed */
    providers: SigninProviderCheck[];
    /** One sentence per row the station drops before asking anybody: a missing cell, a name that is not a slug, an issuer that is not an address */
    unusable: string[];
}

/**
 * Every station setting, with what it is currently worth
 * generated from [StationSettings](../../../../../apps/api/data/contracts/settings/settings.types.ck)
 */
export interface StationSettings {
    descriptors: StationSettingDescriptor[];
    /** Every NON-secret setting, with defaults filled in for whatever is not stored */
    values: Record<string, unknown>;
    /** One entry per `secret` setting: whether a value is currently stored. Never the value itself */
    configured: Record<string, boolean>;
    /** One entry per setting whose EMPTY value is worked out rather than simply absent: the public URL from the address the station was deployed with, the advertised hostname from the public URL, the station's zone from this machine's, each model setting from the model plugin's own default. Also the sign-in redirect address, for the `note` that shows it, since a note holds no value of its own. What the station WOULD use with the box left empty, which is not the same as what is in force — the stored value is deliberately skipped, so a filled-in field still reports what clearing it would fall back to. A key is absent where its derivation lands on nothing. Values only: where each one comes from is in the field's own help text, which has said so since before this map existed */
    derived: Record<string, string>;
}
