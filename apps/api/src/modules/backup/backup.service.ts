import { Injectable } from 'injectkit';
import { httpError } from '@maroonedsoftware/errors';
import { RatingsFileService } from '#modules/catalog/ratings.file.service.js';
import { BreakKindFileService } from '#modules/director/break.kind.file.service.js';
import { ClockService } from '#modules/director/clock.service.js';
import { PersonaExportService } from '#modules/personas/persona.export.service.js';
import { PersonaImportService } from '#modules/personas/persona.import.service.js';
import { PlaylistImportService } from '#modules/playlists/playlist.import.service.js';
import { StationPlaylistsService } from '#modules/playlists/station.playlists.service.js';
import { ArtistListService } from '#modules/schedule/artist.list.service.js';
import { OccasionService } from '#modules/schedule/occasion.service.js';
import { ScheduleFileService } from '#modules/schedule/schedule.file.service.js';
import { LexiconFileService } from '#modules/render/lexicon.file.service.js';
import { SoundboardFileService } from '#modules/render/soundboard.file.service.js';
import { PluginsFileService } from '#modules/plugins/plugins.file.service.js';
import { SettingsFileService } from '#modules/settings/settings.file.service.js';
import { StationIdentity } from '#modules/shared/station.identity.js';
import { TopicsService } from '#modules/topics/topics.service.js';
import { BackupDryRun } from './backup.dry.run.js';
import { BACKUP_FORMAT, BACKUP_VERSION, backupFileName, sectionsAskedFor } from './backup.file.js';
import {
    addPlaylist,
    artistListsReport,
    breakKindsReport,
    emptyReport,
    lexiconReport,
    occasionsReport,
    packReport,
    personasReport,
    pluginsReport,
    ratingsReport,
    settingsReport,
    soundboardsReport,
} from './backup.reports.js';
import type { BackupImportReport, BackupSection, BackupSectionReport, StationBackup } from './types/backup.types.js';

/** Which parts of a file to take, as the route hands it over. */
export interface BackupQuery {
    include?: BackupSection[];
}

/** The file one part travels as: what {@link StationBackup} holds under that part's name. */
type PartFile<S extends BackupSection> = NonNullable<StationBackup[S]>;

/** One part's own export and import. */
interface BackupPart<S extends BackupSection> {
    export(): PartFile<S> | Promise<PartFile<S>>;
    import(file: PartFile<S>): Promise<BackupSectionReport>;
}

/**
 * Every part there is, keyed by the contract's own list. A part added there and not here does not
 * compile, where a `switch` over the same list exported and imported it as nothing and said nothing.
 */
type BackupParts = { readonly [S in BackupSection]: BackupPart<S> };

/**
 * The station as one file, and that file back in.
 *
 * It owns no table and no rule. Every part is the file that part of the station already exports on its
 * own, written and read by that part's own service, so a backup is those files side by side and an
 * import is those imports one after another. What that buys is that a part's rules (a key match is not
 * consent, what an import adds lands switched off, an unresolvable subject refuses its band) hold here
 * because they are the same code, not because somebody copied them.
 *
 * An import MERGES and never replaces: it adds what is new and leaves what is here alone. Replacing a
 * station from a file is a different verb with an off-air guard, and is not built.
 */
@Injectable()
export class BackupService {
    constructor(
        private readonly settingsFile: SettingsFileService,
        private readonly pluginsFile: PluginsFileService,
        private readonly ratingsFile: RatingsFileService,
        private readonly lexiconFile: LexiconFileService,
        private readonly soundboardFile: SoundboardFileService,
        private readonly personaExport: PersonaExportService,
        private readonly personaImport: PersonaImportService,
        private readonly playlists: StationPlaylistsService,
        private readonly playlistImport: PlaylistImportService,
        private readonly breakKinds: BreakKindFileService,
        private readonly topics: TopicsService,
        private readonly clock: ClockService,
        private readonly schedule: ScheduleFileService,
        private readonly occasions: OccasionService,
        private readonly artistLists: ArtistListService,
        private readonly dryRun: BackupDryRun,
        private readonly station: StationIdentity,
    ) {}

    /** What each part's own service does for a backup. A part's rules are that service's, never this table's. */
    private readonly parts: BackupParts = {
        settings: {
            export: () => this.settingsFile.exportFile(),
            import: async file => settingsReport(await this.settingsFile.importFile(file)),
        },
        plugins: {
            export: () => this.pluginsFile.exportFile(),
            import: async file => pluginsReport(await this.pluginsFile.importFile(file)),
        },
        ratings: {
            export: () => this.ratingsFile.exportFile(),
            import: async file => ratingsReport(await this.ratingsFile.importFile(file)),
        },
        lexicon: {
            export: () => this.lexiconFile.exportFile(),
            import: async file => lexiconReport(await this.lexiconFile.importFile(file)),
        },
        soundboards: {
            export: () => this.soundboardFile.exportFile(),
            import: async file => soundboardsReport(await this.soundboardFile.importFile(file)),
        },
        topics: {
            export: () => this.topics.exportPack(),
            import: async file => packReport('topics', (await this.topics.importPack(file)).plan),
        },
        personas: {
            export: async () => (await this.personaExport.exportPersonas()).body,
            // Nothing named to replace: a character this station already holds is left exactly
            // as it is, because a key match is not consent.
            import: async file => personasReport((await this.personaImport.import(file)).plan),
        },
        playlists: {
            export: () => this.exportPlaylists(),
            import: files => this.importPlaylists(files),
        },
        breakKinds: {
            export: async () => (await this.breakKinds.exportAll()).body,
            import: async file => breakKindsReport((await this.breakKinds.import(file, {})).plan),
        },
        clock: {
            export: () => this.clock.exportPack(),
            import: async file => packReport('clock', (await this.clock.importPack(file)).plan),
        },
        occasions: {
            export: () => this.occasions.exportPack(),
            import: async file => occasionsReport((await this.occasions.importPack(file)).plan),
        },
        artistLists: {
            export: () => this.artistLists.exportPack(),
            import: async file => artistListsReport(await this.artistLists.importPack(file)),
        },
        schedule: {
            export: () => this.schedule.exportPack(),
            import: async file => packReport('schedule', (await this.schedule.importPack(file)).plan),
        },
    };

    /** `GET /backup/export`. Every part asked for, whether or not it holds anything, so an empty part says so. */
    async exportBackup(query: BackupQuery = {}): Promise<{ body: StationBackup; headers: { contentDisposition: string } }> {
        const takenAt = new Date();
        const body: StationBackup = {
            format: BACKUP_FORMAT,
            version: BACKUP_VERSION,
            takenAt: takenAt.toISOString(),
            station: this.station.stationKey,
        };

        for (const section of sectionsAskedFor(query.include)) {
            await this.exportPart(section, body);
        }

        return { body, headers: { contentDisposition: `attachment; filename="${backupFileName(takenAt)}"` } };
    }

    /**
     * `POST /backup/import/preview`. The import, run and then rolled back, so the answer is what the
     * import would do and not an estimate of it. See {@link BackupDryRun}.
     */
    async previewImport(file: StationBackup, query: BackupQuery = {}): Promise<BackupImportReport> {
        refuseUnreadable(file);
        const sections = await this.dryRun.run(() => this.apply(file, query));
        return { written: false, ...provenance(file), sections };
    }

    /**
     * `POST /backup/import`. All or nothing, by the request's own transaction: the preview is what an
     * operator agreed to, and a station that took half a file is the one outcome nothing described.
     */
    async importBackup(file: StationBackup, query: BackupQuery = {}): Promise<BackupImportReport> {
        refuseUnreadable(file);
        const sections = await this.apply(file, query);
        return { written: true, ...provenance(file), sections };
    }

    /** Every part the file carries and was asked for, imported in order through that part's own service. */
    private async apply(file: StationBackup, query: BackupQuery): Promise<BackupSectionReport[]> {
        const reports: BackupSectionReport[] = [];

        for (const section of sectionsAskedFor(query.include)) {
            const report = await this.importPart(section, file);
            if (report !== undefined) reports.push(report);
        }

        return reports;
    }

    /** Generic in the part, so what a part exports can only land in that part's own field. */
    private async exportPart<S extends BackupSection>(section: S, body: StationBackup): Promise<void> {
        body[section] = await this.parts[section].export();
    }

    /** Undefined when the file does not carry the part, which is then not in the report either. */
    private async importPart<S extends BackupSection>(section: S, file: StationBackup): Promise<BackupSectionReport | undefined> {
        const part = file[section];
        return part === undefined ? undefined : await this.parts[section].import(part);
    }

    /** The playlists, one file each. */
    private async exportPlaylists(): Promise<PartFile<'playlists'>> {
        const { playlists } = await this.playlists.list();
        const files: PartFile<'playlists'> = [];
        for (const playlist of playlists) files.push((await this.playlists.export(playlist.id)).body);
        return files;
    }

    /**
     * The playlists, each a clone as a playlist import always is.
     *
     * One that shares its name with a playlist this station already held is skipped, which is the one
     * thing the backup adds to a playlist import: without it, importing the same backup twice would
     * make a second copy of every playlist, and a show naming one would then match neither, since a
     * show's playlist is found by a name exactly one playlist here has. Compared against what the
     * station held BEFORE this import, so two playlists of one name in the file both land, as they were.
     * Each is taken whole, past the limit a playlist imported on its own stops at.
     */
    private async importPlaylists(files: NonNullable<StationBackup['playlists']>): Promise<BackupSectionReport> {
        const report = emptyReport('playlists');
        const held = new Set((await this.playlists.list()).playlists.map(playlist => nameKey(playlist.name)));

        for (const playlist of files) {
            if (held.has(nameKey(playlist.name))) {
                report.skipped.push(playlist.name);
                continue;
            }
            addPlaylist(report, (await this.playlistImport.import({ file: playlist }, { whole: true })).plan);
        }
        return report;
    }
}

const nameKey = (name: string): string => name.trim().toLowerCase();

const provenance = (file: StationBackup) => ({ takenAt: file.takenAt, ...(file.station === undefined ? {} : { station: file.station }) });

/** A file from a later build is refused before anything is read into the station, rather than read wrongly. */
function refuseUnreadable(file: StationBackup): void {
    if (file.version > BACKUP_VERSION) {
        throw httpError(400).withDetails({
            message: `this station reads version ${BACKUP_VERSION} of a backup, and this file is version ${file.version}`,
        });
    }
}
