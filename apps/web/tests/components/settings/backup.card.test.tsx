// The backup card's two promises: the preview is asked for the parts the file carries and nothing
// else, and Import sends exactly what was previewed; and every credential the station asks for again
// is gathered where it will be seen, whichever part it came from.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { SdkError, type BackupImportReport, type BackupSectionReport, type StationBackup } from '@deadair/sdk';

import { isBackupBusy, isBackupTooLarge, MAX_BACKUP_BYTES, outweighsImport } from '../../../src/api/backup.queries';
import { BackupCard, parseBackup, REPORT_LINES, sectionsIn } from '../../../src/components/settings/backup.card';
import { render, screen, setupUser, waitFor } from '../../utils/render';

const exportStationBackup = vi.fn();
const previewStationBackupImport = vi.fn();
const importStationBackup = vi.fn();

/** The signal each preview was sent with, in order. */
const previewSignals: AbortSignal[] = [];

vi.mock('../../../src/api/client', () => ({
    abortableSdk: (signal: AbortSignal) => ({
        backup: {
            previewStationBackupImport: (...args: unknown[]) => {
                previewSignals.push(signal);
                return previewStationBackupImport(...args);
            },
        },
    }),
    sdk: {
        backup: {
            exportStationBackup: (...args: unknown[]) => exportStationBackup(...args),
            importStationBackup: (...args: unknown[]) => importStationBackup(...args),
        },
    },
}));

afterEach(() => {
    for (const mock of [exportStationBackup, previewStationBackupImport, importStationBackup]) mock.mockReset();
    previewSignals.length = 0;
});

const FILE = {
    format: 'deadair.backup',
    version: 1,
    takenAt: '2026-12-17T12:00:00.000Z',
    station: 'Night Shift',
    settings: { format: 'deadair.settings', version: 1, values: { 'mail.host': 'smtp.example.com' }, secrets: ['mail.password'] },
    playlists: [],
    topics: { format: 'deadair.topics', version: 1, topics: [] },
} as unknown as StationBackup;

const part = (section: BackupSectionReport['section'], more: Partial<BackupSectionReport> = {}): BackupSectionReport => ({
    section,
    adding: [],
    changing: [],
    skipped: [],
    dropped: [],
    notices: [],
    credentials: [],
    ...more,
});

const REPORT: BackupImportReport = {
    written: false,
    station: 'Night Shift',
    takenAt: '2026-12-17T12:00:00.000Z',
    sections: [part('settings', { changing: ['Mail server'], credentials: ['Mail password'] }), part('topics')],
} as unknown as BackupImportReport;

/** The station's refusal while it works through another import or preview. */
const BUSY = new SdkError(
    409,
    'Conflict',
    { statusCode: 409, message: 'Conflict', details: { kind: 'backup_busy', message: 'this station is already working through a backup' } },
    new Headers(),
);

const choose = async (user: ReturnType<typeof setupUser>) => {
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, new File([JSON.stringify(FILE)], 'deadair-backup-2026-12-17.json', { type: 'application/json' }));
};

describe('reading a file', () => {
    it('takes only a backup, and counts an empty list of playlists as not carried', () => {
        expect(sectionsIn(parseBackup(JSON.stringify(FILE)))).toEqual(['settings', 'topics']);
        expect(() => parseBackup(JSON.stringify({ format: 'deadair.personas' }))).toThrow();
        expect(() => parseBackup('not json')).toThrow();
    });
});

describe('merging a backup in', () => {
    it('previews the parts the file carries, gathers the credentials, and imports exactly what was previewed', async () => {
        previewStationBackupImport.mockResolvedValue(REPORT);
        importStationBackup.mockResolvedValue({ ...REPORT, written: true });
        const user = setupUser();
        render(<BackupCard />);

        await choose(user);

        await waitFor(() => expect(previewStationBackupImport).toHaveBeenCalledWith(FILE, { include: ['settings', 'topics'] }));
        expect(await screen.findByText('What this would do')).toBeInTheDocument();
        expect(screen.getByText('1 credential to enter again')).toBeInTheDocument();
        expect(screen.getByText('Settings: Mail password')).toBeInTheDocument();
        expect(screen.getByText('1 changed')).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Import 2 parts' }));

        await waitFor(() => expect(importStationBackup).toHaveBeenCalledWith(FILE, { include: ['settings', 'topics'] }));
        expect(await screen.findByText('Imported')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /^Import \d/ })).not.toBeInTheDocument();
    });

    it('shows a value and an address as the station says them, two alike included', async () => {
        const credential = 'Weather: API key, sent to “https://new.example”, an address that comes from the file';
        const change = 'OTLP collector: from “http://old:4318” to “http://new:4318”';
        previewStationBackupImport.mockResolvedValue({
            ...REPORT,
            sections: [part('settings', { changing: [change] }), part('plugins', { credentials: [credential, credential] })],
        });
        const user = setupUser();
        render(<BackupCard />);

        await choose(user);

        expect(await screen.findAllByText(`Plugin settings: ${credential}`)).toHaveLength(2);
        expect(screen.getByText(/check that address before you enter the credential/)).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: /1 changed/ }));
        expect(await screen.findByText(change)).toBeInTheDocument();
    });

    it('asks again without a part the operator leaves out', async () => {
        previewStationBackupImport.mockResolvedValue(REPORT);
        const user = setupUser();
        render(<BackupCard />);

        await choose(user);
        await screen.findByText('What this would do');
        // The import card's own checkbox, after the export card's.
        const topics = screen.getAllByRole('checkbox', { name: 'Subjects' }).at(-1)!;
        await user.click(topics);

        await waitFor(() => expect(previewStationBackupImport).toHaveBeenLastCalledWith(FILE, { include: ['settings'] }));
        expect(screen.getByRole('button', { name: 'Import 1 part' })).toBeInTheDocument();
    });

    it('sends one preview for a run of ticks, cancelling the one in flight, and never offers the import it no longer matches', async () => {
        const answers: ((report: BackupImportReport) => void)[] = [];
        previewStationBackupImport.mockImplementation(() => new Promise(resolve => answers.push(resolve)));
        const user = setupUser();
        render(<BackupCard />);

        await choose(user);
        await waitFor(() => expect(previewStationBackupImport).toHaveBeenCalledTimes(1));
        const topics = screen.getAllByRole('checkbox', { name: 'Subjects' }).at(-1)!;
        const settings = screen.getAllByRole('checkbox', { name: 'Settings' }).at(-1)!;
        await user.click(topics);
        expect(previewSignals[0]!.aborted).toBe(true);
        await user.click(topics);
        await user.click(settings);

        // The cancelled one answering all the same is not what is on screen.
        answers[0]!(REPORT);
        await waitFor(() => expect(previewStationBackupImport).toHaveBeenCalledTimes(2));
        expect(previewStationBackupImport).toHaveBeenLastCalledWith(FILE, { include: ['topics'] });
        expect(screen.queryByText('What this would do')).not.toBeInTheDocument();
        expect(screen.getByText('Working out what this would do')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Import 1 part' })).toBeDisabled();

        answers[1]!({ ...REPORT, sections: [part('topics')] });
        expect(await screen.findByText('What this would do')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Import 1 part' })).toBeEnabled();

        // And a tick takes the answer away at once, before the station is asked again.
        await user.click(settings);
        expect(screen.queryByText('What this would do')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Import 2 parts' })).toBeDisabled();
        expect(previewStationBackupImport).toHaveBeenCalledTimes(2);
    });

    it('waits out a preview it cancelled itself, which the station is still running', async () => {
        previewStationBackupImport.mockImplementationOnce(() => new Promise(() => undefined));
        previewStationBackupImport.mockRejectedValueOnce(BUSY);
        previewStationBackupImport.mockResolvedValue(REPORT);
        const user = setupUser();
        render(<BackupCard />);

        await choose(user);
        await waitFor(() => expect(previewStationBackupImport).toHaveBeenCalledTimes(1));
        await user.click(screen.getAllByRole('checkbox', { name: 'Subjects' }).at(-1)!);

        expect(await screen.findByText('What this would do', undefined, { timeout: 5_000 })).toBeInTheDocument();
        expect(previewStationBackupImport).toHaveBeenCalledTimes(3);
        expect(screen.queryByText('The station is busy with another backup')).not.toBeInTheDocument();
    });

    it('says the station is busy with another backup, for a preview and for an import', async () => {
        previewStationBackupImport.mockRejectedValueOnce(BUSY);
        previewStationBackupImport.mockResolvedValue(REPORT);
        importStationBackup.mockRejectedValue(BUSY);
        const user = setupUser();
        render(<BackupCard />);

        await choose(user);
        expect(await screen.findByText('The station is busy with another backup')).toBeInTheDocument();
        expect(previewStationBackupImport).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole('button', { name: /^Import \d/ })).not.toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Try again' }));
        expect(await screen.findByText('What this would do')).toBeInTheDocument();
        expect(screen.queryByText('The station is busy with another backup')).not.toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Import 2 parts' }));
        expect(await screen.findByText('The station is busy with another backup')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Import 2 parts' })).toBeEnabled();
    });

    it('cancels the preview when the page is left', async () => {
        previewStationBackupImport.mockImplementation(() => new Promise(() => undefined));
        const user = setupUser();
        const { unmount } = render(<BackupCard />);
        await choose(user);
        await waitFor(() => expect(previewSignals).toHaveLength(1));
        unmount();
        expect(previewSignals[0]!.aborted).toBe(true);
    });

    // nginx answers with a page of its own rather than the station's envelope, so the words are the console's.
    it('says plainly that a file is too large, whoever refused it', async () => {
        previewStationBackupImport.mockRejectedValue(new SdkError(413, 'Payload Too Large', '<html>413</html>', new Headers()));
        const user = setupUser();
        render(<BackupCard />);

        await choose(user);

        expect(await screen.findByText('This backup is too large to import')).toBeInTheDocument();
        expect(screen.getByText(/at most 64 MB at once/)).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /^Import \d/ })).not.toBeInTheDocument();
    });

    it('weighs a file as it is sent, against the limit the station holds', () => {
        const bytes = new Blob([JSON.stringify(FILE)]).size;
        expect(outweighsImport(FILE, bytes)).toBe(false);
        expect(outweighsImport(FILE, bytes - 1)).toBe(true);
        expect(MAX_BACKUP_BYTES).toBe(64 * 1024 * 1024);
        expect(isBackupTooLarge(new Error('offline'))).toBe(false);
        // Some other conflict, which has words of its own.
        expect(isBackupBusy(new SdkError(409, 'Conflict', { details: { message: 'taken' } }, new Headers()))).toBe(false);
    });

    it('shows the first of a long list and counts the rest', async () => {
        const adding = Array.from({ length: REPORT_LINES + 50 }, (_, i) => `Song ${i} by Low`);
        previewStationBackupImport.mockResolvedValue({ ...REPORT, sections: [part('ratings', { adding })] });
        const user = setupUser();
        render(<BackupCard />);

        await choose(user);

        await user.click(await screen.findByRole('button', { name: /250 new/ }));
        expect(await screen.findByText(`Song ${REPORT_LINES - 1} by Low`)).toBeInTheDocument();
        expect(screen.getByText('and 50 more')).toBeInTheDocument();
        expect(screen.queryByText(`Song ${REPORT_LINES} by Low`)).not.toBeInTheDocument();
    });

    it('says a file that is not a backup is not one, and sends nothing', async () => {
        const user = setupUser();
        render(<BackupCard />);

        const input = document.querySelector('input[type="file"]') as HTMLInputElement;
        await user.upload(input, new File(['{"format":"deadair.personas"}'], 'hosts.json', { type: 'application/json' }));

        expect(await screen.findByText('hosts.json is not a deadair backup file.')).toBeInTheDocument();
        expect(previewStationBackupImport).not.toHaveBeenCalled();
    });
});

describe('taking a backup', () => {
    it('asks for the parts left ticked', async () => {
        exportStationBackup.mockResolvedValue({
            data: FILE,
            headers: { contentDisposition: 'attachment; filename="deadair-backup-2026-12-17.json"' },
        });
        URL.createObjectURL = vi.fn(() => 'blob:backup');
        URL.revokeObjectURL = vi.fn();
        const user = setupUser();
        render(<BackupCard />);

        await user.click(screen.getByRole('checkbox', { name: 'Ratings of artists, albums and songs' }));
        await user.click(screen.getByRole('button', { name: 'Download backup' }));

        await waitFor(() => expect(exportStationBackup).toHaveBeenCalledTimes(1));
        const asked = exportStationBackup.mock.calls[0]![0] as { include: string[] };
        expect(asked.include).not.toContain('ratings');
        expect(asked.include).toContain('settings');
    });
});
