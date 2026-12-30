import { z } from 'zod';
import { ConfigFieldDescriptor } from '../../plugins/types/plugins.types.js';

/**
 * Which part of the console owns a setting. Every one of these but `schedule`, `personas`, `phrasings` and `providers` is a section of the settings page; `schedule` is edited on the schedule page, beside the timetable it describes, `personas` on the characters page, beside the names it stands behind, `phrasings` on the Voice page's Phrasings tab, beside everything else about what the station says, and `providers` on the Providers section, which draws each capability beside the plugins that answer it rather than as a form of text fields.
 * generated from [SettingGroup](../../../../data/contracts/settings/settings.types.ck)
 */
export const SettingGroup = z.enum([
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
]);
export type SettingGroup = z.infer<typeof SettingGroup>;

/**
 * A submitted settings form. Partial: a key that is present is written, a key that is absent is left
 * alone, so a console may send one field. A secret submitted blank clears it
 * generated from [StationSettingsInput](../../../../data/contracts/settings/settings.types.ck)
 */
export const StationSettingsInput = z.strictObject({
    values: z.record(z.string(), z.unknown()),
});
export type StationSettingsInput = z.infer<typeof StationSettingsInput>;

/**
 * One identity provider row, and whether its issuer answered as one
 * generated from [SigninProviderCheck](../../../../data/contracts/settings/settings.types.ck)
 */
export const SigninProviderCheck = z.strictObject({
    name: z.string().min(1).max(200).describe("The row's name"),
    label: z.string().max(200).describe('What its button says'),
    issuer: z.string().max(2000).describe('The issuer that was asked'),
    ok: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .describe('Whether the issuer answered with a discovery document naming itself'),
    problem: z.string().max(2000).optional().describe('Why not, in a sentence. Absent when it answered'),
});
export type SigninProviderCheck = z.infer<typeof SigninProviderCheck>;

/**
 * Which invitation to preview
 * generated from [InvitationPreviewQuery](../../../../data/contracts/settings/settings.types.ck)
 */
export const InvitationPreviewQuery = z.strictObject({
    role: z
        .enum(['listener', 'admin'])
        .describe("The role the invitation would be for. Its subject, its guide link and the station's own wording differ between the two"),
});
export type InvitationPreviewQuery = z.infer<typeof InvitationPreviewQuery>;

/**
 * An invitation as it would be emailed now, with a sample link, inviter and date in place of a real one
 * generated from [InvitationPreview](../../../../data/contracts/settings/settings.types.ck)
 */
export const InvitationPreview = z.strictObject({
    subject: z.string().max(2000).describe('The subject line'),
    html: z.string().max(500000).describe('The whole HTML part, as a document'),
    text: z.string().max(500000).describe('The plain-text part'),
    ownWording: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .describe(
            "Whether the station's saved subject or message was used. False when neither is set, or when what is saved cannot be used and the station's own wording is shown instead",
        ),
    problem: z
        .string()
        .max(2000)
        .optional()
        .describe('Why the saved wording cannot be used, in a sentence. Absent when it can, or when nothing is saved'),
});
export type InvitationPreview = z.infer<typeof InvitationPreview>;

/**
 * The station's settings as a file, to keep or to take to another station. Holds what an operator set
 * and nothing the station worked out. A credential never travels in one: the file names which were
 * set where it came from, so an import can say which to enter again. Nor do the settings that decide
 * who can sign in, the mail server and the public URL among them, nor the telemetry collector with its
 * headers: an import leaves those as they are
 * generated from [SettingsFile](../../../../data/contracts/settings/settings.types.ck)
 */
export const SettingsFile = z.strictObject({
    format: z.literal('deadair.settings').describe('Says the file is a settings file'),
    version: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1))
        .describe("The version of the document's shape. This station reads version 1"),
    values: z
        .record(z.string(), z.unknown())
        .describe(
            "Every setting that was set, as the settings page reads it, keyed by the setting's key. A setting left at its default is absent, and so are the sign-in and mail server settings, the public URL and the telemetry collector",
        ),
    secrets: z.array(z.string().min(1).max(300)).max(500).describe('The keys of the credentials that were set, never their values'),
});
export type SettingsFile = z.infer<typeof SettingsFile>;

/**
 * A station setting as the console needs to render it. `ConfigFieldDescriptor` is the plugins area's,
 * and shared deliberately: a plugin's settings form and the station's are the same problem, and the
 * console renders both with one component
 * generated from [StationSettingDescriptor](../../../../data/contracts/settings/settings.types.ck)
 */
export const StationSettingDescriptor = ConfigFieldDescriptor.extend({
    group: SettingGroup,
});
export type StationSettingDescriptor = z.infer<typeof StationSettingDescriptor>;

/**
 * Every identity provider row the station could read, and the ones it could not use at all
 * generated from [SigninProvidersCheck](../../../../data/contracts/settings/settings.types.ck)
 */
export const SigninProvidersCheck = z.strictObject({
    providers: z.array(SigninProviderCheck).describe('In the order the rows are listed'),
    unusable: z
        .array(z.string().max(2000))
        .describe(
            'One sentence per row the station drops before asking anybody: a missing cell, a name that is not a slug, an issuer that is not an address',
        ),
});
export type SigninProvidersCheck = z.infer<typeof SigninProvidersCheck>;

/**
 * Every station setting, with what it is currently worth
 * generated from [StationSettings](../../../../data/contracts/settings/settings.types.ck)
 */
export const StationSettings = z.strictObject({
    descriptors: z.array(StationSettingDescriptor),
    values: z.record(z.string(), z.unknown()).describe('Every NON-secret setting, with defaults filled in for whatever is not stored'),
    configured: z
        .record(
            z.string(),
            z.preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean()),
        )
        .describe('One entry per `secret` setting: whether a value is currently stored. Never the value itself'),
    derived: z
        .record(z.string(), z.string())
        .describe(
            "One entry per setting whose EMPTY value is worked out rather than simply absent: the public URL from the address the station was deployed with, the advertised hostname from the public URL, the station's zone from this machine's, each model setting from the model plugin's own default. Also the sign-in redirect address, for the `note` that shows it, since a note holds no value of its own. What the station WOULD use with the box left empty, which is not the same as what is in force — the stored value is deliberately skipped, so a filled-in field still reports what clearing it would fall back to. A key is absent where its derivation lands on nothing. Values only: where each one comes from is in the field's own help text, which has said so since before this map existed",
        ),
});
export type StationSettings = z.infer<typeof StationSettings>;
