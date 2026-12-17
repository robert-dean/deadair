import { Injectable } from 'injectkit';
import { httpError } from '@maroonedsoftware/errors';
import { RatingsFileService } from '#modules/catalog/ratings.file.service.js';
import { BreakKindFileService } from '#modules/director/break.kind.file.service.js';
import { ClockService } from '#modules/director/clock.service.js';
import { PersonaExportService } from '#modules/personas/persona.export.service.js';
import { PersonaImportService } from '#modules/personas/persona.import.service.js';
import { PlaylistImportService } from '#modules/playlists/playlist.import.service.js';
import { StationPlaylistsService } from '#modules/playlists/station.playlists.service.js';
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
        private readonly dryRun: BackupDryRun,
        private readonly station: StationIdentity,
    ) {}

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
            switch (section) {
                case 'settings':
                    body.settings = this.settingsFile.exportFile();
                    break;
                case 'plugins':
                    body.plugins = await this.pluginsFile.exportFile();
                    break;
                case 'ratings':
                    body.ratings = await this.ratingsFile.exportFile();
                    break;
                case 'lexicon':
                    body.lexicon = await this.lexiconFile.exportFile();
                    break;
                case 'soundboards':
                    body.soundboards = await this.soundboardFile.exportFile();
                    break;
                case 'topics':
                    body.topics = await this.topics.exportPack();
                    break;
                case 'personas':
                    body.personas = (await this.personaExport.exportPersonas()).body;
                    break;
                case 'playlists': {
                    const { playlists } = await this.playlists.list();
                    body.playlists = [];
                    for (const playlist of playlists) body.playlists.push((await this.playlists.export(playlist.id)).body);
                    break;
                }
                case 'breakKinds':
                    body.breakKinds = (await this.breakKinds.exportAll()).body;
                    break;
                case 'clock':
                    body.clock = await this.clock.exportPack();
                    break;
                case 'occasions':
                    body.occasions = await this.occasions.exportPack();
                    break;
                case 'schedule':
                    body.schedule = await this.schedule.exportPack();
                    break;
            }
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
            switch (section) {
                case 'settings':
                    if (file.settings !== undefined) reports.push(settingsReport(await this.settingsFile.importFile(file.settings)));
                    break;
                case 'plugins':
                    if (file.plugins !== undefined) reports.push(pluginsReport(await this.pluginsFile.importFile(file.plugins)));
                    break;
                case 'ratings':
                    if (file.ratings !== undefined) reports.push(ratingsReport(await this.ratingsFile.importFile(file.ratings)));
                    break;
                case 'lexicon':
                    if (file.lexicon !== undefined) reports.push(lexiconReport(await this.lexiconFile.importFile(file.lexicon)));
                    break;
                case 'soundboards':
                    if (file.soundboards !== undefined) reports.push(soundboardsReport(await this.soundboardFile.importFile(file.soundboards)));
                    break;
                case 'topics':
                    if (file.topics !== undefined) reports.push(packReport('topics', (await this.topics.importPack(file.topics)).plan));
                    break;
                case 'personas':
                    // Nothing named to replace: a character this station already holds is left exactly
                    // as it is, because a key match is not consent.
                    if (file.personas !== undefined) reports.push(personasReport((await this.personaImport.import(file.personas)).plan));
                    break;
                case 'playlists':
                    if (file.playlists !== undefined) reports.push(await this.importPlaylists(file.playlists));
                    break;
                case 'breakKinds':
                    if (file.breakKinds !== undefined) reports.push(breakKindsReport((await this.breakKinds.import(file.breakKinds, {})).plan));
                    break;
                case 'clock':
                    if (file.clock !== undefined) reports.push(packReport('clock', (await this.clock.importPack(file.clock)).plan));
                    break;
                case 'occasions':
                    if (file.occasions !== undefined) reports.push(occasionsReport((await this.occasions.importPack(file.occasions)).plan));
                    break;
                case 'schedule':
                    if (file.schedule !== undefined) reports.push(packReport('schedule', (await this.schedule.importPack(file.schedule)).plan));
                    break;
            }
        }

        return reports;
    }

    /**
     * The playlists, each a clone as a playlist import always is.
     *
     * One that shares its name with a playlist this station already held is skipped, which is the one
     * thing the backup adds to a playlist import: without it, importing the same backup twice would
     * make a second copy of every playlist, and a show naming one would then match neither, since a
     * show's playlist is found by a name exactly one playlist here has. Compared against what the
     * station held BEFORE this import, so two playlists of one name in the file both land, as they were.
     */
    private async importPlaylists(files: NonNullable<StationBackup['playlists']>): Promise<BackupSectionReport> {
        const report = emptyReport('playlists');
        const held = new Set((await this.playlists.list()).playlists.map(playlist => nameKey(playlist.name)));

        for (const playlist of files) {
            if (held.has(nameKey(playlist.name))) {
                report.skipped.push(playlist.name);
                continue;
            }
            addPlaylist(report, (await this.playlistImport.import({ file: playlist })).plan);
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
