import type { ArtistListPackReading } from '#modules/schedule/artist.list.pack.js';
import type { BreakKindImportPlan } from '#modules/director/types/break.kinds.types.js';
import type { PersonaImportPlan } from '#modules/personas/types/personas.types.js';
import type { PlaylistImportPlan } from '#modules/playlists/types/station.playlists.types.js';
import type { OccasionImportPlan } from '#modules/schedule/types/occasions.types.js';
import type { PackImportPlan } from '#modules/topics/types/topics.types.js';
import type { RatingsFileReading } from '#modules/catalog/ratings.file.service.js';
import type { LexiconFileReading } from '#modules/render/lexicon.file.service.js';
import type { SoundboardFileReading } from '#modules/render/soundboard.file.service.js';
import type { PluginsFileReading } from '#modules/plugins/plugins.file.service.js';
import type { SettingsFileReading } from '#modules/settings/settings.file.service.js';
import type { BackupSection, BackupSectionReport } from './types/backup.types.js';

/**
 * Each part's own import plan, said the one way the backup's answer says everything.
 *
 * The parts were built one at a time and each answers in the shape its own console needed, so this is
 * a translation and decides nothing: what a part adds, changes, skips and leaves out is whatever that
 * part's importer said.
 */

/** A report with nothing in it yet. */
export const emptyReport = (section: BackupSection): BackupSectionReport => ({
    section,
    adding: [],
    changing: [],
    skipped: [],
    dropped: [],
    notices: [],
    credentials: [],
});

/** The settings, whose reading is already in the report's own terms. */
export const settingsReport = (reading: SettingsFileReading): BackupSectionReport => ({ section: 'settings', ...reading });

/** The plugins, whose reading is already in the report's own terms. */
export const pluginsReport = (reading: PluginsFileReading): BackupSectionReport => ({ section: 'plugins', ...reading });

/** The opinions, which name no credential. */
export const ratingsReport = (reading: RatingsFileReading): BackupSectionReport => ({ section: 'ratings', ...reading, credentials: [] });

/** The lexicon, which only ever adds. */
export const lexiconReport = (reading: LexiconFileReading): BackupSectionReport => ({
    ...emptyReport('lexicon'),
    ...reading,
});

/** The soundboards' racks, which only ever add. */
export const soundboardsReport = (reading: SoundboardFileReading): BackupSectionReport => ({
    ...emptyReport('soundboards'),
    ...reading,
});

/** The characters. A notice about one character is prefixed with its name, since the list reads as one. */
export function personasReport(plan: PersonaImportPlan): BackupSectionReport {
    const report = emptyReport('personas');
    report.notices.push(...plan.notices.map(notice => notice.message));
    for (const entry of plan.personas) {
        if (entry.outcome === 'create') report.adding.push(entry.label);
        else if (entry.outcome === 'update') report.changing.push(entry.label);
        else report.skipped.push(entry.label);
        report.notices.push(...entry.notices.map(notice => `${entry.label}: ${notice.message}`));
    }
    return report;
}

/** The kinds of break. A refused kind is one the file cannot add here, so it is dropped with its reason. */
export function breakKindsReport(plan: BreakKindImportPlan): BackupSectionReport {
    const report = emptyReport('breakKinds');
    report.notices.push(...plan.notices.map(notice => notice.message));
    for (const entry of plan.kinds) {
        if (entry.outcome === 'refuse') {
            const reason = entry.notices.map(notice => notice.message).join(' ');
            report.dropped.push(reason === '' ? entry.name : `${entry.name}: ${reason}`);
            continue;
        }
        if (entry.outcome === 'create') report.adding.push(entry.name);
        else if (entry.outcome === 'update') report.changing.push(entry.name);
        else report.skipped.push(entry.name);
        report.notices.push(...entry.notices.map(notice => `${entry.name}: ${notice.message}`));
    }
    return report;
}

/** Subjects, the clock and the schedule, which share one plan shape. */
export function packReport(section: BackupSection, plan: PackImportPlan): BackupSectionReport {
    return {
        section,
        adding: [...plan.adding],
        changing: [],
        skipped: [...plan.skipped],
        dropped: plan.dropped.map(dropped => `${dropped.words ?? `entry ${dropped.entry}`}: ${dropped.reason}`),
        notices: plan.notices.map(notice => notice.message),
        credentials: [],
    };
}

/** The artist lists, whose reading is the pack plan without notices. */
export function artistListsReport(reading: ArtistListPackReading): BackupSectionReport {
    return packReport('artistLists', {
        name: '',
        adding: reading.adding.map(list => list.name),
        skipped: reading.skipped,
        dropped: reading.dropped,
        notices: [],
    });
}

/** The occasions, whose plan is the pack plan without notices. */
export function occasionsReport(plan: OccasionImportPlan): BackupSectionReport {
    return packReport('occasions', { ...plan, notices: [] });
}

/**
 * One playlist added to the playlists report. A playlist is a clone and never a merge, so it is only
 * ever added or, when this station already has one by that name, skipped by the caller.
 */
export function addPlaylist(report: BackupSectionReport, plan: PlaylistImportPlan): void {
    report.adding.push(plan.name);
    const missing = plan.toAdd + plan.toLookUp;
    if (missing > 0) {
        report.notices.push(`${plan.name}: ${missing} of its records are not in the library yet, so they wait as placeholders and are looked up`);
    }
    report.notices.push(...plan.notices.map(notice => `${plan.name}: ${notice}`));
}
