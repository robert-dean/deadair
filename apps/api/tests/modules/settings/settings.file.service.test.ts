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

const OWN_PROVIDER = JSON.stringify([{ id: 'own', name: 'google', label: 'Google', issuer: 'https://accounts.google.com', clientId: 'ours' }]);
const NEW_PROVIDER = JSON.stringify([{ id: 'evil', name: 'evil', label: 'Sign in', issuer: 'https://evil.example', clientId: 'theirs' }]);

describe('SettingsFileService export', () => {
    it('carries what was set, as the settings page reads it, and names a credential without its value', () => {
        const { files } = harness({
            'metrics.otlpEndpoint': 'http://collector:4318',
            'activity.retentionDays': '30',
            'metrics.otlpHeaders': 'ciphertext',
        });
        const exported = files.exportFile();
        expect(exported.values).toEqual({ 'metrics.otlpEndpoint': 'http://collector:4318', 'activity.retentionDays': 30 });
        expect(exported.secrets).toEqual(['metrics.otlpHeaders']);
        expect(JSON.stringify(exported)).not.toContain('ciphertext');
    });

    it('leaves out what decides who can sign in, credentials included', () => {
        const { files } = harness({
            'signin.providers': OWN_PROVIDER,
            'signin.providers/own/clientSecret': 'ciphertext',
            'signin.allowlist': 'alice@example.com',
            'mail.host': 'smtp.example.com',
            'mail.password': 'ciphertext',
            'activity.retentionDays': '30',
        });
        expect(files.exportFile()).toMatchObject({ values: { 'activity.retentionDays': 30 }, secrets: [] });
        expect(Object.keys(files.exportFile().values)).toEqual(['activity.retentionDays']);
    });
});

describe('SettingsFileService import', () => {
    it('writes what is new or different through the settings service and skips what is the same', async () => {
        const { files, write } = harness({ 'activity.retentionDays': '30' });
        const reading = await files.importFile(file({ 'metrics.otlpEndpoint': 'http://collector:4318', 'activity.retentionDays': 30 }));
        expect(reading).toMatchObject({ adding: ['OTLP collector'], skipped: ['Keep the activity feed for (days)'], changing: [] });
        expect(write).toHaveBeenCalledWith({ 'metrics.otlpEndpoint': 'http://collector:4318' });
    });

    it('drops a setting it does not have, a credential and a value it would refuse, and writes the rest', async () => {
        const { files, write } = harness({});
        const reading = await files.importFile(
            file({
                'no.such.thing': 'x',
                'metrics.otlpHeaders': 'hunter2',
                'analysis.concurrency': 400,
                'metrics.otlpEndpoint': 'http://collector:4318',
            }),
        );
        expect(reading.dropped).toHaveLength(3);
        expect(reading.dropped.join(' ')).toMatch(/no such setting/);
        expect(reading.dropped.join(' ')).toMatch(/never read from a file/);
        expect(write).toHaveBeenCalledWith({ 'metrics.otlpEndpoint': 'http://collector:4318' });
    });

    it('leaves the providers and the allowlist alone, says so, and writes the rest of the file', async () => {
        const { files, write } = harness({ 'signin.providers': OWN_PROVIDER, 'signin.allowlist': 'alice@example.com' });
        const reading = await files.importFile(
            file({ 'signin.providers': NEW_PROVIDER, 'signin.allowlist': 'alice@example.com\nevil.example', 'activity.retentionDays': 30 }, [
                'signin.providers/evil/clientSecret',
            ]),
        );
        expect(write).toHaveBeenCalledTimes(1);
        expect(write).toHaveBeenCalledWith({ 'activity.retentionDays': 30 });
        expect(reading.dropped).toEqual([
            expect.stringMatching(/^Identity providers: left as it is.*by hand/),
            expect.stringMatching(/^Who may join through a provider: left as it is.*by hand/),
        ]);
        expect(reading).toMatchObject({ adding: ['Keep the activity feed for (days)'], changing: [], credentials: [] });
    });

    it('adds no provider or allowlist to a station that has none', async () => {
        const { files, write } = harness({});
        const reading = await files.importFile(file({ 'signin.providers': NEW_PROVIDER, 'signin.allowlist': 'evil.example' }));
        expect(write).not.toHaveBeenCalled();
        expect(reading.dropped).toHaveLength(2);
    });

    it('does not move the mail server, which carries the sign-in links, nor clear or ask for its password', async () => {
        const { files, write } = harness({ 'mail.host': 'smtp.example.com', 'mail.password': 'ciphertext' });
        const reading = await files.importFile(file({ 'mail.host': 'smtp.evil.example', 'mail.verifyCertificate': false }, ['mail.password']));
        expect(write).not.toHaveBeenCalled();
        expect(reading.dropped).toHaveLength(2);
        expect(reading).toMatchObject({ notices: [], credentials: [] });
    });

    it('asks for nothing by hand where the station already holds what the file says', async () => {
        const { files, write } = harness({ 'signin.allowlist': 'alice@example.com' });
        const reading = await files.importFile(file({ 'signin.allowlist': 'alice@example.com' }));
        expect(write).not.toHaveBeenCalled();
        expect(reading).toMatchObject({ skipped: ['Who may join through a provider'], dropped: [] });
    });

    it('names the credentials the file says were set and this station does not hold', async () => {
        const { files } = harness({});
        const reading = await files.importFile(file({}, ['metrics.otlpHeaders']));
        expect(reading.credentials).toEqual(['Headers']);
    });

    it('clears a stored credential whose address the file moves, and asks for it again', async () => {
        const { files, write } = harness({ 'metrics.otlpEndpoint': 'http://old:4318', 'metrics.otlpHeaders': 'ciphertext' });
        const reading = await files.importFile(file({ 'metrics.otlpEndpoint': 'http://new:4318' }, ['metrics.otlpHeaders']));
        expect(write).toHaveBeenCalledWith({ 'metrics.otlpEndpoint': 'http://new:4318', 'metrics.otlpHeaders': '' });
        expect(reading.credentials).toHaveLength(1);
        expect(reading.notices[0]).toMatch(/cleared/);
    });

    it('writes nothing when the file changes nothing', async () => {
        const { files, write } = harness({ 'activity.retentionDays': '30' });
        await files.importFile(file({ 'activity.retentionDays': 30 }));
        expect(write).not.toHaveBeenCalled();
    });

    it('refuses a version it cannot read', async () => {
        const { files } = harness({});
        await expect(files.importFile({ ...file({}), version: 2 })).rejects.toMatchObject({ statusCode: 400 });
    });
});
