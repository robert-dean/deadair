// The backup composes each part's own export and import, so what these pin is the composition: which
// parts are carried, the order they land in, the playlists a second import must not clone again, and
// that the preview is the import run inside the dry run rather than a second reading of the file.

import { describe, expect, it, vi } from 'vitest';

import { BackupService } from '../../../src/modules/backup/backup.service.js';
import type { RatingsFileService } from '../../../src/modules/catalog/ratings.file.service.js';
import type { LexiconFileService } from '../../../src/modules/render/lexicon.file.service.js';
import type { SoundboardFileService } from '../../../src/modules/render/soundboard.file.service.js';
import type { PluginsFileService } from '../../../src/modules/plugins/plugins.file.service.js';
import type { SettingsFileService } from '../../../src/modules/settings/settings.file.service.js';
import type { BackupDryRun } from '../../../src/modules/backup/backup.dry.run.js';
import type { StationBackup } from '../../../src/modules/backup/types/backup.types.js';
import type { BreakKindFileService } from '../../../src/modules/director/break.kind.file.service.js';
import type { ClockService } from '../../../src/modules/director/clock.service.js';
import type { PersonaExportService } from '../../../src/modules/personas/persona.export.service.js';
import type { PersonaImportService } from '../../../src/modules/personas/persona.import.service.js';
import type { PlaylistImportService } from '../../../src/modules/playlists/playlist.import.service.js';
import type { StationPlaylistsService } from '../../../src/modules/playlists/station.playlists.service.js';
import type { ArtistListService } from '../../../src/modules/schedule/artist.list.service.js';
import type { OccasionService } from '../../../src/modules/schedule/occasion.service.js';
import type { ScheduleFileService } from '../../../src/modules/schedule/schedule.file.service.js';
import type { StationIdentity } from '../../../src/modules/shared/station.identity.js';
import type { TopicsService } from '../../../src/modules/topics/topics.service.js';

const packPlan = (name: string, adding: string[] = []) => ({ name, adding, skipped: [], dropped: [], notices: [] });

const playlistFile = (name: string) => ({ format: 'deadair.playlist', takenAt: '2026-12-17T00:00:00.000Z', name, tracks: [] });

function harness(heldPlaylists: string[] = []) {
    const order: string[] = [];
    const record = <T>(name: string, answer: T) =>
        vi.fn(async () => {
            order.push(name);
            return answer;
        });

    const topics = {
        exportPack: async () => ({ format: 'deadair.topics', version: 1, name: 'Subjects', topics: [] }),
        importPack: record('topics', { plan: packPlan('Subjects', ['Local news']) }),
    };
    const personaImport = {
        import: record('personas', {
            plan: {
                format: 'deadair.personas',
                notices: [],
                personas: [
                    { key: 'nova', label: 'Nova', outcome: 'create', storiesNew: 0, storiesHeld: 0, detailsNew: 0, detailsHeld: 0, notices: [] },
                    { key: 'wayne', label: 'Wayne', outcome: 'skip', storiesNew: 0, storiesHeld: 0, detailsNew: 0, detailsHeld: 0, notices: [] },
                ],
            },
        }),
    };
    const playlistImport = {
        import: vi.fn(async ({ file }: { file: { name: string } }) => {
            order.push(`playlist:${file.name}`);
            return { plan: { name: file.name, matched: 1, toAdd: 0, toLookUp: 2, skipped: 0, entries: [], notices: [] } };
        }),
    };
    const playlists = {
        list: async () => ({ playlists: heldPlaylists.map((name, index) => ({ id: `p${index}`, name })) }),
        export: async (id: string) => ({ body: playlistFile(heldPlaylists[Number(id.slice(1))]!) }),
    };
    const breakKinds = {
        exportAll: async () => ({ body: { format: 'deadair.break-kinds', takenAt: 'x', kinds: [] } }),
        import: record('breakKinds', { plan: { format: 'x', notices: [], kinds: [] } }),
    };
    const clock = {
        exportPack: async () => ({ format: 'deadair.clock', version: 1, name: 'Clock', bands: [] }),
        importPack: record('clock', { plan: packPlan('Clock') }),
    };
    const occasions = {
        exportPack: async () => ({ format: 'deadair.occasions', version: 1, name: 'Occasions', occasions: [] }),
        importPack: record('occasions', { plan: { name: 'Occasions', adding: [], skipped: [], dropped: [] } }),
    };
    const artistLists = {
        exportPack: async () => ({ format: 'deadair.artist-lists', version: 1, name: 'Artist lists', lists: [] }),
        importPack: record('artistLists', { adding: [{ name: 'Thrash', artists: ['Kreator'] }], skipped: ['Doom'], dropped: [] }),
    };
    const schedule = {
        exportPack: async () => ({ format: 'deadair.schedule', version: 1, name: 'Schedule', slots: [] }),
        importPack: record('schedule', { plan: packPlan('Schedule', ['Mornings']) }),
    };
    const personaExport = { exportPersonas: async () => ({ body: { format: 'deadair.personas', takenAt: 'x', personas: [] } }) };
    const dryRun = { run: vi.fn(async <T>(work: () => Promise<T>) => await work()) };

    const settingsFile = {
        exportFile: () => ({ format: 'deadair.settings', version: 1, values: {}, secrets: [] }),
        importFile: record('settings', { adding: [], changing: [], skipped: [], dropped: [], notices: [], credentials: ['SMTP password'] }),
    };
    const ratingsFile = {
        exportFile: async () => ({ format: 'deadair.ratings', version: 1, artists: [], albums: [], tracks: [] }),
        importFile: record('ratings', { adding: [], changing: [], skipped: [], dropped: [], notices: [] }),
    };
    const lexiconFile = {
        exportFile: async () => ({ format: 'deadair.lexicon', version: 1, entries: [] }),
        importFile: record('lexicon', { adding: [], skipped: [], notices: [] }),
    };
    const soundboardFile = {
        exportFile: async () => ({ format: 'deadair.soundboards', version: 1, sets: [] }),
        importFile: record('soundboards', { adding: [], skipped: [], notices: [] }),
    };
    const pluginsFile = {
        exportFile: async () => ({ format: 'deadair.plugins', version: 1, plugins: [] }),
        importFile: record('plugins', { adding: [], changing: [], skipped: [], dropped: [], notices: [], credentials: [] }),
    };
    const service = new BackupService(
        settingsFile as unknown as SettingsFileService,
        pluginsFile as unknown as PluginsFileService,
        ratingsFile as unknown as RatingsFileService,
        lexiconFile as unknown as LexiconFileService,
        soundboardFile as unknown as SoundboardFileService,
        personaExport as unknown as PersonaExportService,
        personaImport as unknown as PersonaImportService,
        playlists as unknown as StationPlaylistsService,
        playlistImport as unknown as PlaylistImportService,
        breakKinds as unknown as BreakKindFileService,
        topics as unknown as TopicsService,
        clock as unknown as ClockService,
        schedule as unknown as ScheduleFileService,
        occasions as unknown as OccasionService,
        artistLists as unknown as ArtistListService,
        dryRun as unknown as BackupDryRun,
        { stationKey: 'main' } as unknown as StationIdentity,
    );
    return { service, order, dryRun, playlistImport };
}

const file = (): StationBackup => ({
    format: 'deadair.backup',
    version: 1,
    takenAt: '2026-12-17T00:00:00.000Z',
    station: 'main',
    settings: { format: 'deadair.settings', version: 1, values: {}, secrets: ['mail.password'] },
    schedule: { format: 'deadair.schedule', version: 1, name: 'Schedule', slots: [] },
    clock: { format: 'deadair.clock', version: 1, name: 'Clock', bands: [] },
    personas: { format: 'deadair.personas', takenAt: 'x', personas: [] },
    topics: { format: 'deadair.topics', version: 1, name: 'Subjects', topics: [] },
    playlists: [playlistFile('Sunday'), playlistFile('Late')],
});

describe('BackupService export', () => {
    it('carries every part, each as its own file, and only the parts asked for', async () => {
        const { service } = harness(['Sunday']);
        const all = await service.exportBackup();
        expect(all.body).toMatchObject({ format: 'deadair.backup', version: 1, station: 'main' });
        expect(Object.keys(all.body)).toEqual(
            expect.arrayContaining([
                'settings',
                'ratings',
                'lexicon',
                'topics',
                'personas',
                'playlists',
                'breakKinds',
                'clock',
                'occasions',
                'artistLists',
                'schedule',
            ]),
        );
        expect(all.body.playlists?.map(playlist => playlist.name)).toEqual(['Sunday']);
        expect(all.headers.contentDisposition).toMatch(/^attachment; filename="deadair-backup-\d{4}-\d{2}-\d{2}\.json"$/);

        const some = await service.exportBackup({ include: ['clock'] });
        expect(some.body.clock).toBeDefined();
        expect(some.body.personas).toBeUndefined();
    });
});

describe('BackupService import', () => {
    it('writes the parts in the order their references need, whatever order the file has them in', async () => {
        const { service, order } = harness();
        const report = await service.importBackup(file());
        expect(order).toEqual(['settings', 'topics', 'personas', 'playlist:Sunday', 'playlist:Late', 'clock', 'schedule']);
        expect(report.written).toBe(true);
        expect(report.sections.map(section => section.section)).toEqual(['settings', 'topics', 'personas', 'playlists', 'clock', 'schedule']);
        expect(report.sections[0]?.credentials).toEqual(['SMTP password']);
        expect(report.sections[2]).toMatchObject({ adding: ['Nova'], skipped: ['Wayne'] });
    });

    it('skips a playlist this station already has by name, so a second import clones nothing twice', async () => {
        const { service, playlistImport } = harness([' sunday ']);
        const report = await service.importBackup(file());
        expect(playlistImport.import).toHaveBeenCalledTimes(1);
        // Whole, or a playlist past the limit of an import made by hand would lose its end.
        expect(playlistImport.import).toHaveBeenCalledWith({ file: expect.objectContaining({ name: 'Late' }) }, { whole: true });
        const playlists = report.sections.find(section => section.section === 'playlists');
        expect(playlists).toMatchObject({ adding: ['Late'], skipped: ['Sunday'] });
        expect(playlists?.notices[0]).toMatch(/2 of its records are not in the library yet/);
    });

    it('writes the artist lists before the shows that name them, and reports both kinds', async () => {
        const { service, order } = harness();
        const lists = { format: 'deadair.artist-lists' as const, version: 1, name: 'Artist lists', lists: [] };
        const report = await service.importBackup({ ...file(), artistLists: lists }, { include: ['schedule', 'artistLists'] });
        expect(order).toEqual(['artistLists', 'schedule']);
        expect(report.sections[0]).toMatchObject({ section: 'artistLists', adding: ['Thrash'], skipped: ['Doom'] });
    });

    it('takes only the parts asked for', async () => {
        const { service, order } = harness();
        await service.importBackup(file(), { include: ['schedule', 'personas'] });
        expect(order).toEqual(['personas', 'schedule']);
    });

    it('previews by running the import inside the dry run, and says nothing was kept', async () => {
        const { service, dryRun, order } = harness();
        const report = await service.previewImport(file());
        expect(dryRun.run).toHaveBeenCalledTimes(1);
        expect(order).toContain('schedule');
        expect(report.written).toBe(false);
    });

    it('refuses a version it cannot read before anything is imported', async () => {
        const { service, order, dryRun } = harness();
        await expect(service.previewImport({ ...file(), version: 2 })).rejects.toMatchObject({ statusCode: 400 });
        await expect(service.importBackup({ ...file(), version: 2 })).rejects.toMatchObject({ statusCode: 400 });
        expect(order).toEqual([]);
        expect(dryRun.run).not.toHaveBeenCalled();
    });
});
