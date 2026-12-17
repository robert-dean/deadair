import type { SdkFetch } from '../sdk-options.js';
import { bigIntReplacer, parseJson, buildQueryString } from '../sdk-options.js';
import type { BackupImportReport, BackupSection, StationBackup } from './types/backup.types.js';

export class BackupClient {
    constructor(private fetch: SdkFetch) {}

    /**
     * @name Export station backup
     * @description Everything an operator wrote on this station, as one file
     */
    async exportStationBackup(query?: { include?: BackupSection[] }): Promise<{ data: StationBackup; headers: { contentDisposition?: string } }> {
        const qs = buildQueryString(query);
        const result = await this.fetch(`/backup/export${qs}`, {
            method: 'GET',
        });
        const data = await parseJson<StationBackup>(result);
        return { data, headers: { contentDisposition: result.headers.get('Content-Disposition') ?? undefined } };
    }

    /**
     * @name Preview station backup import
     * @description Reads a backup and reports what importing it would add, change, skip and leave out. Keeps nothing
     */
    async previewStationBackupImport(body: StationBackup, query?: { include?: BackupSection[] }): Promise<BackupImportReport> {
        const qs = buildQueryString(query);
        const result = await this.fetch(`/backup/import/preview${qs}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body, bigIntReplacer),
        });
        return await parseJson<BackupImportReport>(result);
    }

    /**
     * @name Import station backup
     * @description Merges a backup into this station: adds what is new, leaves what is here alone, and answers with what it did. All or nothing
     */
    async importStationBackup(body: StationBackup, query?: { include?: BackupSection[] }): Promise<BackupImportReport> {
        const qs = buildQueryString(query);
        const result = await this.fetch(`/backup/import${qs}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body, bigIntReplacer),
        });
        return await parseJson<BackupImportReport>(result);
    }
}
