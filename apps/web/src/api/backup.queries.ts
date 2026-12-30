import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { BackupSection, StationBackup } from '@deadair/sdk';

import { downloadFilename, saveJsonDownload } from '../components/shared/download';
import { sdk } from './client';
import { sdkError } from './sdk.error';

/**
 * The most a backup sent to the station may weigh.
 *
 * The API's `BACKUP_BODY_LIMIT_MB` and nginx's `client_max_body_size`, held here as well so a file
 * over it is refused in words before it is sent: past nginx's limit the answer is nginx's own page.
 */
export const MAX_BACKUP_BYTES = 64 * 1024 * 1024;

/** A backup the station would refuse for its size, found before sending it. */
export class BackupTooLargeError extends Error {
    /** @param alone the parts asked for that are over the limit each on its own, which no choice of parts gets through. */
    constructor(readonly alone: readonly BackupSection[] = []) {
        super('backup too large');
        this.name = 'BackupTooLargeError';
    }
}

/**
 * Whether an import failed for the file's size: caught here, or refused with a 413 by the station or
 * by whatever proxy stands in front of it, whose own limit may be lower and which answers in HTML.
 */
export const isBackupTooLarge = (error: unknown): boolean => error instanceof BackupTooLargeError || sdkError(error)?.status === 413;

/** Whether the file is more than the station takes at once. Weighed as it is sent, which is without the indentation it is saved with. */
export const outweighsImport = (file: StationBackup, limit = MAX_BACKUP_BYTES): boolean => new Blob([JSON.stringify(file)]).size > limit;

/**
 * The file with only the parts asked for, which is what is sent and what is weighed.
 *
 * The station would ignore the rest, but they would still count towards what it takes at once, so a file
 * over the limit could never be taken in a few parts at a time. The parts are copied by name rather than
 * the others deleted, so nothing leaves the browser that the operator did not tick.
 */
export function onlyParts(file: StationBackup, include: readonly BackupSection[]): StationBackup {
    const { format, version, takenAt, station } = file;
    const parts = Object.fromEntries(include.filter(section => file[section] !== undefined).map(section => [section, file[section]]));
    return { format, version, takenAt, ...(station === undefined ? {} : { station }), ...parts };
}

/** Refuses parts that are too large together, naming any that are too large alone. */
function refuseTooLarge(file: StationBackup, include: readonly BackupSection[]): void {
    if (!outweighsImport(onlyParts(file, include))) return;
    throw new BackupTooLargeError(include.filter(section => outweighsImport(onlyParts(file, [section]))));
}

/**
 * The station as one file: its export, and the merge that takes one back in.
 *
 * Both mutations are `retry: false`. The preview is cheap to ask again, but the import writes into
 * most of the station at once, and a retry behind the operator's back after a timeout would merge the
 * same file a second time.
 */

/** What one import is asked to bring in: the file as it was previewed, and which of its parts. */
export interface BackupImportRequest {
    file: StationBackup;
    include: readonly BackupSection[];
}

/**
 * Saves the chosen parts of the station as one file. A download is not state this console holds, so this is no query.
 *
 * @returns whether the file is too large to be imported whole, so the operator hears it before they need it.
 */
export async function exportBackup(include: readonly BackupSection[]): Promise<{ tooLarge: boolean }> {
    const { data, headers } = await sdk.backup.exportStationBackup({ include: [...include] });
    saveJsonDownload(data, downloadFilename(headers.contentDisposition, 'deadair-backup.json'));
    return { tooLarge: outweighsImport(data) };
}

/** What an import of the file would do, worked out by doing it and taking it back. Writes nothing. */
export function usePreviewBackupImport() {
    return useMutation({
        mutationFn: async ({ file, include }: BackupImportRequest) => {
            refuseTooLarge(file, include);
            return await sdk.backup.previewStationBackupImport(onlyParts(file, include), { include: [...include] });
        },
        retry: false,
    });
}

/**
 * Merges the file in. Every cached answer is dropped afterwards rather than a list of them, because a
 * backup reaches settings, plugins, characters, playlists, the clock, the timetable and the library's
 * opinions at once, and a key missed here is a page showing the station as it was before.
 */
export function useImportBackup() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ file, include }: BackupImportRequest) => sdk.backup.importStationBackup(onlyParts(file, include), { include: [...include] }),
        retry: false,
        onSuccess: () => queryClient.invalidateQueries(),
    });
}
