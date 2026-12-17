// The station's settings as a file: what an operator set travels, a credential never does, and an
// import writes through the settings service and answers with the credentials to enter again.

import { describe, expect, it, vi } from 'vitest';

import { SettingsFileService } from '../../../src/modules/settings/settings.file.service.js';
import type { SettingsService } from '../../../src/modules/settings/settings.service.js';
import type { SettingsFile } from '../../../src/modules/settings/types/settings.types.js';
import { settingsConfig } from '../../utils/settings.config.js';

function harness(stored: Record<string, string>) {
    const write = vi.fn(async () => ({}));
    const files = new SettingsFileService({ write } as unknown as SettingsService, settingsConfig(stored).config);
    return { files, write };
}

const file = (values: Record<string, unknown>, secrets: string[] = []): SettingsFile => ({ format: 'deadair.settings', version: 1, values, secrets });

describe('SettingsFileService export', () => {
    it('carries what was set, as the settings page reads it, and names a credential without its value', () => {
        const { files } = harness({ 'mail.host': 'smtp.example.com', 'mail.port': '465', 'mail.password': 'ciphertext' });
        const exported = files.exportFile();
        expect(exported.values).toEqual({ 'mail.host': 'smtp.example.com', 'mail.port': 465 });
        expect(exported.secrets).toEqual(['mail.password']);
        expect(JSON.stringify(exported)).not.toContain('ciphertext');
    });
});

describe('SettingsFileService import', () => {
    it('writes what is new or different through the settings service and skips what is the same', async () => {
        const { files, write } = harness({ 'mail.port': '465' });
        const reading = await files.importFile(file({ 'mail.host': 'smtp.example.com', 'mail.port': 465 }));
        expect(reading).toMatchObject({ adding: ['SMTP server'], skipped: ['Port'], changing: [] });
        expect(write).toHaveBeenCalledWith({ 'mail.host': 'smtp.example.com' });
    });

    it('drops a setting it does not have, a credential and a value it would refuse, and writes the rest', async () => {
        const { files, write } = harness({});
        const reading = await files.importFile(
            file({ 'no.such.thing': 'x', 'mail.password': 'hunter2', 'mail.port': 99999999, 'mail.host': 'smtp.example.com' }),
        );
        expect(reading.dropped).toHaveLength(3);
        expect(reading.dropped.join(' ')).toMatch(/no such setting/);
        expect(reading.dropped.join(' ')).toMatch(/never read from a file/);
        expect(write).toHaveBeenCalledWith({ 'mail.host': 'smtp.example.com' });
    });

    it('names the credentials the file says were set and this station does not hold', async () => {
        const { files } = harness({});
        const reading = await files.importFile(file({}, ['mail.password']));
        expect(reading.credentials).toEqual([expect.any(String)]);
    });

    it('clears a stored credential whose address the file moves, and asks for it again', async () => {
        const { files, write } = harness({ 'mail.host': 'smtp.old.example', 'mail.password': 'ciphertext' });
        const reading = await files.importFile(file({ 'mail.host': 'smtp.new.example' }, ['mail.password']));
        expect(write).toHaveBeenCalledWith({ 'mail.host': 'smtp.new.example', 'mail.password': '' });
        expect(reading.credentials).toHaveLength(1);
        expect(reading.notices[0]).toMatch(/cleared/);
    });

    it('writes nothing when the file changes nothing', async () => {
        const { files, write } = harness({ 'mail.port': '465' });
        await files.importFile(file({ 'mail.port': 465 }));
        expect(write).not.toHaveBeenCalled();
    });

    it('refuses a version it cannot read', async () => {
        const { files } = harness({});
        await expect(files.importFile({ ...file({}), version: 2 })).rejects.toMatchObject({ statusCode: 400 });
    });
});
