import type { BackupSection } from './types/backup.types.js';

/** What says, in the file itself, what this is. The contract refuses anything else before this is reached. */
export const BACKUP_FORMAT = 'deadair.backup';

/** The version of the document's shape. It moves only when the shape does, never with the station. */
export const BACKUP_VERSION = 1;

/**
 * Every part, in the order an import writes them.
 *
 * The order is the references between them. Settings and the plugins first, since nothing in them names a
 * row and a part's own import may read them (a character's voice is checked against the speech
 * plugin), then the opinions and the lexicon, which name only records, then the racks, before the characters
 * that are pointed at one. Subjects before the clock, whose bands name one. The
 * characters, the playlists and the artist lists before the schedule, whose shows name a host by key and
 * the other two by name. Nothing names a schedule slot, so it is last. An export writes them in the same order, so a
 * file reads top to bottom the way it lands.
 */
export const BACKUP_SECTIONS: readonly BackupSection[] = [
    'settings',
    'plugins',
    'ratings',
    'lexicon',
    'soundboards',
    'topics',
    'personas',
    'playlists',
    'breakKinds',
    'clock',
    'occasions',
    'artistLists',
    'schedule',
];

/** The parts asked for, in {@link BACKUP_SECTIONS}' order whatever order they were asked in. Absent or empty is all of them. */
export function sectionsAskedFor(include: readonly BackupSection[] | undefined): BackupSection[] {
    if (include === undefined || include.length === 0) return [...BACKUP_SECTIONS];
    const asked = new Set(include);
    return BACKUP_SECTIONS.filter(section => asked.has(section));
}

/** The name a browser saves an export under: dated, because the point of keeping one is having more than one. */
export const backupFileName = (takenAt: Date): string => `deadair-backup-${takenAt.toISOString().slice(0, 10)}.json`;
