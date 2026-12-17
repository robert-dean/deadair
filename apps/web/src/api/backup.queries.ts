import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { BackupSection, StationBackup } from '@deadair/sdk';

import { downloadFilename, saveJsonDownload } from '../components/shared/download';
import { sdk } from './client';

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

/** Saves the chosen parts of the station as one file. A download is not state this console holds, so this is no query. */
export async function exportBackup(include: readonly BackupSection[]): Promise<void> {
    const { data, headers } = await sdk.backup.exportStationBackup({ include: [...include] });
    saveJsonDownload(data, downloadFilename(headers.contentDisposition, 'deadair-backup.json'));
}

/** What an import of the file would do, worked out by doing it and taking it back. Writes nothing. */
export function usePreviewBackupImport() {
    return useMutation({
        mutationFn: ({ file, include }: BackupImportRequest) => sdk.backup.previewStationBackupImport(file, { include: [...include] }),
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
        mutationFn: ({ file, include }: BackupImportRequest) => sdk.backup.importStationBackup(file, { include: [...include] }),
        retry: false,
        onSuccess: () => queryClient.invalidateQueries(),
    });
}
