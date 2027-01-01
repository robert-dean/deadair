import { z } from 'zod';
import { ArtistListPack } from '../../schedule/types/artist.lists.types.js';
import { BreakKindFile } from '../../director/types/break.kinds.types.js';
import { ClockPack } from '../../director/types/clock.types.js';
import { LexiconFile } from '../../render/types/render.types.js';
import { OccasionPack } from '../../schedule/types/occasions.types.js';
import { PersonaFile } from '../../personas/types/personas.types.js';
import { PlaylistFile } from '../../playlists/types/station.playlists.types.js';
import { PluginsFile } from '../../plugins/types/plugins.types.js';
import { RatingsFile } from '../../catalog/types/catalog.types.js';
import { SchedulePack } from '../../schedule/types/schedule.types.js';
import { SettingsFile } from '../../settings/types/settings.types.js';
import { SoundboardFile } from '../../render/types/render.types.js';
import { TopicPack } from '../../topics/types/topics.types.js';

/**
 * A part of the station a backup can carry. Each one is a file that part of the console already exports on its own
 * generated from [BackupSection](../../../../data/contracts/backup/backup.types.ck)
 */
export const BackupSection = z.enum([
    'settings',
    'plugins',
    'ratings',
    'lexicon',
    'soundboards',
    'personas',
    'playlists',
    'breakKinds',
    'topics',
    'clock',
    'artistLists',
    'schedule',
    'occasions',
]);
export type BackupSection = z.infer<typeof BackupSection>;

/**
 * What an operator has written on this station, as one file to keep or to take to another station. Each part is the file that part exports on its own, so a part copied out of a backup imports there too. Records, history, sign-ins, the running order and the value of any credential are never in it
 * generated from [StationBackup](../../../../data/contracts/backup/backup.types.ck)
 */
export const StationBackup = z.strictObject({
    format: z.literal('deadair.backup').describe('Says the file is a station backup'),
    version: z
        .preprocess(v => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(1))
        .describe("The version of the document's shape. This station reads version 1"),
    takenAt: z.string().min(1).max(40).describe('When it was exported, ISO-8601'),
    station: z
        .string()
        .max(100)
        .optional()
        .describe('The station it was taken from. Provenance only: an import writes into whichever station it runs on'),
    settings: SettingsFile.optional().describe("The station's settings, with its credentials named and never carried"),
    plugins: PluginsFile.optional().describe('How each plugin is set up, with its credentials named and never carried'),
    ratings: RatingsFile.optional().describe('What the operator has said about artists, albums and songs, by name'),
    lexicon: LexiconFile.optional().describe('The names the station says differently from how they are written'),
    soundboards: SoundboardFile.optional().describe("The soundboards' racks and which sounds are on each. The sounds themselves are not in it"),
    personas: PersonaFile.optional().describe('The characters, with their stories'),
    playlists: z.array(PlaylistFile).max(1000).optional().describe("The station's own playlists, one file each"),
    breakKinds: BreakKindFile.optional().describe('The kinds of break the operator wrote'),
    topics: TopicPack.optional().describe('What breaks can be about: news categories, places, shows and series'),
    clock: ClockPack.optional().describe('The format clock'),
    artistLists: ArtistListPack.optional().describe('The lists of artists shows play from'),
    schedule: SchedulePack.optional().describe('The shows on the schedule, each naming its artist lists by name'),
    occasions: OccasionPack.optional().describe('The days the station marks'),
});
export type StationBackup = z.infer<typeof StationBackup>;

/**
 * What importing one part of a backup does here, in the words the console shows
 * generated from [BackupSectionReport](../../../../data/contracts/backup/backup.types.ck)
 */
export const BackupSectionReport = z.strictObject({
    section: BackupSection,
    adding: z
        .array(z.string())
        .describe(
            "What it adds, by name, and for one of the station's own settings the value it takes. Everything an import adds that has an off switch arrives switched off",
        ),
    changing: z
        .array(z.string())
        .describe(
            "What it changes that this station already has, by name, and for one of the station's own settings the value it replaces and the one it takes",
        ),
    skipped: z.array(z.string()).describe('What this station already has, which it leaves alone'),
    dropped: z.array(z.string()).describe('What it cannot use, each with the reason'),
    notices: z.array(z.string()).describe("Anything else to know before importing, in the station's own sentences"),
    credentials: z
        .array(z.string())
        .describe(
            'Credentials that were set where the file came from and are not set here, by name, each with the address it would be sent to where there is one and whether the file set that address: enter them again before relying on what needs them',
        ),
});
export type BackupSectionReport = z.infer<typeof BackupSectionReport>;

export const BackupSectionReportInput = z.strictObject({});
export type BackupSectionReportInput = z.infer<typeof BackupSectionReportInput>;

/**
 * What a backup does to this station. The preview runs the import itself and then undoes it, so what the preview says is what the import does
 * generated from [BackupImportReport](../../../../data/contracts/backup/backup.types.ck)
 */
export const BackupImportReport = z.strictObject({
    written: z
        .preprocess(v => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())
        .describe('Whether anything was kept. False on a preview'),
    station: z.string().optional().describe('The station the file says it was taken from'),
    takenAt: z.string().describe('When the file says it was taken'),
    sections: z.array(BackupSectionReport).describe('One per part the file carries and the import was asked to take, in the order they are written'),
});
export type BackupImportReport = z.infer<typeof BackupImportReport>;

export const BackupImportReportInput = z.strictObject({});
export type BackupImportReportInput = z.infer<typeof BackupImportReportInput>;
