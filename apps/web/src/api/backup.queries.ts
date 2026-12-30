import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { BackupSection, StationBackup } from '@deadair/sdk';

import { downloadFilename, saveJsonDownload } from '../components/shared/download';
import { abortableSdk, sdk } from './client';
import { apiErrorDetails, sdkError } from './sdk.error';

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

/**
 * Whether the station refused because it is working through another backup.
 *
 * It takes one import or preview at a time, whoever asks. Read off `details.kind` (the API's
 * `BACKUP_BUSY`) and not the 409 alone, which a part of the file can answer for a reason of its own.
 */
export const isBackupBusy = (error: unknown): boolean => sdkError(error)?.status === 409 && apiErrorDetails(error)?.kind === 'backup_busy';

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
 * Both mutations are `retry: false`. The preview decides for itself when to ask again, and the import writes into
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

/** How long ticking has to pause before the station is asked, so a run of ticks is one question. */
export const PREVIEW_SETTLE_MS = 400;

/** The waits between asking again while a cancelled preview runs out, the last repeated. Each sends the file again. */
const BUSY_WAITS_MS = [1_000, 2_000, 4_000, 8_000];

/** How long to go on asking before saying the station is busy. */
const BUSY_PATIENCE_MS = 120_000;

/** Waits, or rejects as soon as the signal aborts. */
const pause = (ms: number, signal: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
        const stop = () => {
            clearTimeout(timer);
            reject(signal.reason as Error);
        };
        const timer = setTimeout(() => {
            signal.removeEventListener('abort', stop);
            resolve();
        }, ms);
        if (signal.aborted) stop();
        else signal.addEventListener('abort', stop, { once: true });
    });

/**
 * What an import of the file would do, worked out by doing it and taking it back. Writes nothing.
 *
 * One at a time, and only ever the latest: asking again cancels what is in flight and forgets its
 * answer at once, so what `data` holds is always the answer to the last thing asked.
 *
 * Cancelling stops the sending, but a preview the station has started runs to its end, and it refuses
 * another until then. So once this has cancelled one, a busy refusal is most likely its own doing and is
 * waited out. One met without that is somebody else's import, and is said straight away.
 */
export function usePreviewBackupImport() {
    const inFlight = useRef<AbortController>(undefined);
    const settling = useRef<ReturnType<typeof setTimeout>>(undefined);
    const cancelledOne = useRef(false);
    const [isSettling, setIsSettling] = useState(false);

    const { mutate, reset, data, error, isPending } = useMutation({
        mutationFn: async ({ file, include, controller }: BackupImportRequest & { controller: AbortController }) => {
            const { signal } = controller;
            try {
                refuseTooLarge(file, include);
                const giveUpAt = Date.now() + BUSY_PATIENCE_MS;
                for (let attempt = 0; ; attempt++) {
                    try {
                        const report = await abortableSdk(signal).backup.previewStationBackupImport(onlyParts(file, include), {
                            include: [...include],
                        });
                        cancelledOne.current = false;
                        return report;
                    } catch (error) {
                        if (!cancelledOne.current || !isBackupBusy(error) || Date.now() >= giveUpAt) throw error;
                    }
                    await pause(BUSY_WAITS_MS[Math.min(attempt, BUSY_WAITS_MS.length - 1)]!, signal);
                }
            } finally {
                if (inFlight.current === controller) inFlight.current = undefined;
            }
        },
        retry: false,
    });

    const abandon = useCallback(() => {
        clearTimeout(settling.current);
        if (inFlight.current === undefined) return;
        cancelledOne.current = true;
        inFlight.current.abort();
        inFlight.current = undefined;
    }, []);

    // Leaving the page leaves nobody to read the answer.
    useEffect(() => abandon, [abandon]);

    return useMemo(() => {
        const forget = () => {
            abandon();
            setIsSettling(false);
            reset();
        };
        const ask = (request: BackupImportRequest) => {
            forget();
            const controller = new AbortController();
            inFlight.current = controller;
            mutate({ ...request, controller });
        };
        return {
            data,
            error,
            /** Being asked, or about to be. */
            isPending: isPending || isSettling,
            /** Asks now. */
            ask,
            /** Asks once {@link PREVIEW_SETTLE_MS} passes without being asked again. */
            askSoon: (request: BackupImportRequest) => {
                forget();
                setIsSettling(true);
                settling.current = setTimeout(() => ask(request), PREVIEW_SETTLE_MS);
            },
            /** Cancels whatever is being asked and forgets the last answer. */
            reset: forget,
        };
    }, [abandon, mutate, reset, data, error, isPending, isSettling]);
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
