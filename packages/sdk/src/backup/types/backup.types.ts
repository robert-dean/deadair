import type { ArtistListPack } from '../../schedule/types/artist.lists.types.js';
import type { BreakKindFile } from '../../director/types/break.kinds.types.js';
import type { ClockPack } from '../../director/types/clock.types.js';
import type { LexiconFile } from '../../render/types/render.types.js';
import type { OccasionPack } from '../../schedule/types/occasions.types.js';
import type { PersonaFile } from '../../personas/types/personas.types.js';
import type { PlaylistFile } from '../../playlists/types/station.playlists.types.js';
import type { PluginsFile } from '../../plugins/types/plugins.types.js';
import type { RatingsFile } from '../../catalog/types/catalog.types.js';
import type { SchedulePack } from '../../schedule/types/schedule.types.js';
import type { SettingsFile } from '../../settings/types/settings.types.js';
import type { SoundboardFile } from '../../render/types/render.types.js';
import type { TopicPack } from '../../topics/types/topics.types.js';

/**
 * A part of the station a backup can carry. Each one is a file that part of the console already exports on its own
 * generated from [BackupSection](../../../../../apps/api/data/contracts/backup/backup.types.ck)
 */
export type BackupSection =
    | 'settings'
    | 'plugins'
    | 'ratings'
    | 'lexicon'
    | 'soundboards'
    | 'personas'
    | 'playlists'
    | 'breakKinds'
    | 'topics'
    | 'clock'
    | 'artistLists'
    | 'schedule'
    | 'occasions';

/**
 * What an operator has written on this station, as one file to keep or to take to another station. Each part is the file that part exports on its own, so a part copied out of a backup imports there too. Records, history, sign-ins, the running order and the value of any credential are never in it
 * generated from [StationBackup](../../../../../apps/api/data/contracts/backup/backup.types.ck)
 */
export interface StationBackup {
    /** Says the file is a station backup */
    format: 'deadair.backup';
    /** The version of the document's shape. This station reads version 1 */
    version: number;
    /** When it was exported, ISO-8601 */
    takenAt: string;
    /** The station it was taken from. Provenance only: an import writes into whichever station it runs on */
    station?: string;
    /** The station's settings, with its credentials named and never carried */
    settings?: SettingsFile;
    /** How each plugin is set up, with its credentials named and never carried */
    plugins?: PluginsFile;
    /** What the operator has said about artists, albums and songs, by name */
    ratings?: RatingsFile;
    /** The names the station says differently from how they are written */
    lexicon?: LexiconFile;
    /** The soundboards' racks and which sounds are on each. The sounds themselves are not in it */
    soundboards?: SoundboardFile;
    /** The characters, with their stories */
    personas?: PersonaFile;
    /** The station's own playlists, one file each */
    playlists?: PlaylistFile[];
    /** The kinds of break the operator wrote */
    breakKinds?: BreakKindFile;
    /** What breaks can be about: news categories, places, shows and series */
    topics?: TopicPack;
    /** The format clock */
    clock?: ClockPack;
    /** The lists of artists shows play from */
    artistLists?: ArtistListPack;
    /** The shows on the schedule, each naming its artist lists by name */
    schedule?: SchedulePack;
    /** The days the station marks */
    occasions?: OccasionPack;
}

/**
 * What importing one part of a backup does here, in the words the console shows
 * generated from [BackupSectionReport](../../../../../apps/api/data/contracts/backup/backup.types.ck)
 */
export interface BackupSectionReport {
    section: BackupSection;
    /** What it adds, by name, and for one of the station's own settings the value it takes. Everything an import adds that has an off switch arrives switched off */
    adding: string[];
    /** What it changes that this station already has, by name, and for one of the station's own settings the value it replaces and the one it takes */
    changing: string[];
    /** What this station already has, which it leaves alone */
    skipped: string[];
    /** What it cannot use, each with the reason */
    dropped: string[];
    /** Anything else to know before importing, in the station's own sentences */
    notices: string[];
    /** Credentials that were set where the file came from and are not set here, by name, each with the address it would be sent to where there is one and whether the file set that address: enter them again before relying on what needs them */
    credentials: string[];
}

export interface BackupSectionReportInput {}

/**
 * What a backup does to this station. The preview runs the import itself and then undoes it, so what the preview says is what the import does
 * generated from [BackupImportReport](../../../../../apps/api/data/contracts/backup/backup.types.ck)
 */
export interface BackupImportReport {
    /** Whether anything was kept. False on a preview */
    written: boolean;
    /** The station the file says it was taken from */
    station?: string;
    /** When the file says it was taken */
    takenAt: string;
    /** One per part the file carries and the import was asked to take, in the order they are written */
    sections: BackupSectionReport[];
}

export interface BackupImportReportInput {}
