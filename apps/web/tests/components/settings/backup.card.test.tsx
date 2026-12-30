// The backup card's two promises: the preview is sent the parts that are ticked and nothing else, and Import sends exactly what was previewed; and every credential the station asks for again
// is gathered where it will be seen, whichever part it came from.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { SdkError, type BackupImportReport, type BackupSectionReport, type StationBackup } from '@deadair/sdk';

import { isBackupTooLarge, MAX_BACKUP_BYTES, onlyParts, outweighsImport } from '../../../src/api/backup.queries';
import { BackupCard, parseBackup, REPORT_LINES, sectionsIn } from '../../../src/components/settings/backup.card';
import { render, screen, setupUser, waitFor } from '../../utils/render';

const exportStationBackup = vi.fn();
const previewStationBackupImport = vi.fn();
const importStationBackup = vi.fn();

vi.mock('../../../src/api/client', () => ({
    sdk: {
        backup: {
            exportStationBackup: (...args: unknown[]) => exportStationBackup(...args),
            previewStationBackupImport: (...args: unknown[]) => previewStationBackupImport(...args),
            importStationBackup: (...args: unknown[]) => importStationBackup(...args),
        },
    },
}));

afterEach(() => {
    for (const mock of [exportStationBackup, previewStationBackupImport, importStationBackup]) mock.mockReset();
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

/** What the station is sent of {@link FILE}: its envelope and the parts named, so an empty list of playlists stays home. */
const { playlists: _empty, ...BOTH } = FILE;
const { topics: _unticked, ...SETTINGS_ONLY } = BOTH;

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

const choose = async (user: ReturnType<typeof setupUser>, file: StationBackup = FILE) => {
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, new File([JSON.stringify(file)], 'deadair-backup-2026-12-17.json', { type: 'application/json' }));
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

        await waitFor(() => expect(previewStationBackupImport).toHaveBeenCalledWith(BOTH, { include: ['settings', 'topics'] }));
        expect(await screen.findByText('What this would do')).toBeInTheDocument();
        expect(screen.getByText('1 credential to enter again')).toBeInTheDocument();
        expect(screen.getByText('Settings: Mail password')).toBeInTheDocument();
        expect(screen.getByText('1 changed')).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Import 2 parts' }));

        await waitFor(() => expect(importStationBackup).toHaveBeenCalledWith(BOTH, { include: ['settings', 'topics'] }));
        expect(await screen.findByText('Imported')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /^Import \d/ })).not.toBeInTheDocument();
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

        await waitFor(() => expect(previewStationBackupImport).toHaveBeenLastCalledWith(SETTINGS_ONLY, { include: ['settings'] }));
        expect(screen.getByRole('button', { name: 'Import 1 part' })).toBeInTheDocument();
    });

    // nginx answers with a page of its own rather than the station's envelope, so the words are the console's.
    it('says plainly that a file is too large, whoever refused it', async () => {
        previewStationBackupImport.mockRejectedValue(new SdkError(413, 'Payload Too Large', '<html>413</html>', new Headers()));
        const user = setupUser();
        render(<BackupCard />);

        await choose(user);

        expect(await screen.findByText('These parts are too large to import together')).toBeInTheDocument();
        expect(screen.getByText(/at most 64 MB at once/)).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /^Import \d/ })).not.toBeInTheDocument();
    });

    it('sends the envelope and the parts asked for, and leaves the file it was given alone', () => {
        const before = JSON.stringify(FILE);
        expect(onlyParts(FILE, ['topics'])).toEqual({
            format: 'deadair.backup',
            version: 1,
            takenAt: '2026-12-17T12:00:00.000Z',
            station: 'Night Shift',
            topics: FILE.topics,
        });
        // A part the file does not carry is not invented, and neither is a station it does not name.
        const { station: _station, ...unnamed } = FILE;
        expect(Object.keys(onlyParts(unnamed, ['schedule']))).toEqual(['format', 'version', 'takenAt']);
        expect(JSON.stringify(FILE)).toBe(before);
    });

    it('takes a file over the limit in pieces, from the one file', async () => {
        previewStationBackupImport.mockResolvedValue(REPORT);
        importStationBackup.mockResolvedValue({ ...REPORT, written: true });
        const user = setupUser();
        render(<BackupCard />);

        const heavy = { ...BOTH, topics: { ...FILE.topics, name: 'x'.repeat(MAX_BACKUP_BYTES - 100) } } as unknown as StationBackup;
        await choose(user, heavy);

        // Weighed before it is sent, and the part no choice of parts gets through is named.
        expect(await screen.findByText(/Ticked now: Settings and Subjects\./)).toBeInTheDocument();
        expect(screen.getByText(/^Subjects is more than 64 MB on its own/)).toBeInTheDocument();
        expect(previewStationBackupImport).not.toHaveBeenCalled();

        const box = (name: string) => screen.getAllByRole('checkbox', { name }).at(-1)!;
        await user.click(box('Subjects'));
        await waitFor(() => expect(previewStationBackupImport).toHaveBeenCalledWith(SETTINGS_ONLY, { include: ['settings'] }));
        expect(screen.getByText(/characters and playlists before the timetable/)).toBeInTheDocument();

        await user.click(await screen.findByRole('button', { name: 'Import 1 part' }));
        await waitFor(() => expect(importStationBackup).toHaveBeenCalledWith(SETTINGS_ONLY, { include: ['settings'] }));
        await screen.findByText('Imported');

        // The rest follows from the same file. Here it is the part that is too large alone.
        await user.click(box('Subjects'));
        await user.click(box('Settings'));
        expect(await screen.findByText('This part is too large to import')).toBeInTheDocument();
        expect(screen.getByText(/^Subjects is too large on its own/)).toBeInTheDocument();
        expect(previewStationBackupImport).toHaveBeenCalledTimes(1);
    }, 30_000);

    it('weighs a file as it is sent, against the limit the station holds', () => {
        const bytes = new Blob([JSON.stringify(FILE)]).size;
        expect(outweighsImport(FILE, bytes)).toBe(false);
        expect(outweighsImport(FILE, bytes - 1)).toBe(true);
        expect(MAX_BACKUP_BYTES).toBe(64 * 1024 * 1024);
        expect(isBackupTooLarge(new Error('offline'))).toBe(false);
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
