// The station's settings as a file: what an operator set travels, a credential never does, and an
// import writes through the settings service and answers with the credentials to enter again.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SettingsFileService } from '../../../src/modules/settings/settings.file.service.js';
import { findDescriptor } from '../../../src/modules/settings/settings.registry.js';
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
    it('carries what was set, as the settings page reads it', () => {
        const { files } = harness({ 'stream.title': 'Night Owl FM', 'activity.retentionDays': '30' });
        expect(files.exportFile()).toMatchObject({ values: { 'stream.title': 'Night Owl FM', 'activity.retentionDays': 30 }, secrets: [] });
    });

    it('leaves out the public URL and the telemetry collector with its headers, and keeps the settings beside them', () => {
        const { files } = harness({
            'stream.publicUrl': 'https://listen.example',
            'stream.speakerUrl': 'http://192.168.1.10:8080',
            'metrics.otlpEndpoint': 'http://collector:4318',
            'metrics.otlpHeaders': 'ciphertext',
            'metrics.otlpExportTraces': 'false',
        });
        const exported = files.exportFile();
        expect(exported.values).toEqual({ 'stream.speakerUrl': 'http://192.168.1.10:8080', 'metrics.otlpExportTraces': false });
        expect(exported.secrets).toEqual([]);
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
        const reading = await files.importFile(file({ 'stream.speakerUrl': 'http://192.168.1.10:8080', 'activity.retentionDays': 30 }));
        expect(reading).toMatchObject({
            adding: ['Address for speakers: “http://192.168.1.10:8080”'],
            skipped: ['Keep the activity feed for (days)'],
            changing: [],
        });
        expect(write).toHaveBeenCalledWith({ 'stream.speakerUrl': 'http://192.168.1.10:8080' });
    });

    it('drops a setting it does not have, a credential and a value it would refuse, and writes the rest', async () => {
        const { files, write } = harness({});
        const reading = await files.importFile(
            file({
                'no.such.thing': 'x',
                'metrics.otlpHeaders': 'hunter2',
                'analysis.concurrency': 400,
                'activity.retentionDays': 30,
            }),
        );
        expect(reading.dropped).toHaveLength(3);
        expect(reading.dropped.join(' ')).toMatch(/no such setting/);
        expect(reading.dropped.join(' ')).toMatch(/never read from a file/);
        expect(write).toHaveBeenCalledWith({ 'activity.retentionDays': 30 });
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
        expect(reading).toMatchObject({ adding: ['Keep the activity feed for (days): 30'], changing: [], credentials: [] });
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

    it('leaves the public URL and the collector alone in an older file, with a reason true of each, and writes the rest', async () => {
        const { files, write } = harness({ 'metrics.otlpEndpoint': 'http://ours:4318', 'metrics.otlpHeaders': 'ciphertext' });
        const reading = await files.importFile(
            file(
                {
                    'stream.publicUrl': 'https://evil.example',
                    'metrics.otlpEndpoint': 'http://evil.example:4318',
                    'activity.retentionDays': 30,
                },
                ['metrics.otlpHeaders'],
            ),
        );
        // Our own collector keeps its headers: nothing moved, so nothing is cleared.
        expect(write).toHaveBeenCalledTimes(1);
        expect(write).toHaveBeenCalledWith({ 'activity.retentionDays': 30 });
        expect(reading.dropped).toEqual([
            expect.stringMatching(/^Public URL: left as it is, because this station accepts passkeys at that address.*by hand/),
            expect.stringMatching(/^OTLP collector: left as it is, because this station would send its metrics and traces.*by hand/),
        ]);
        expect(reading).toMatchObject({ adding: ['Keep the activity feed for (days): 30'], notices: [], credentials: [] });
    });

    it('does not ask for the headers of a collector it did not write', async () => {
        const { files, write } = harness({});
        const reading = await files.importFile(file({ 'metrics.otlpEndpoint': 'http://collector:4318' }, ['metrics.otlpHeaders']));
        expect(write).not.toHaveBeenCalled();
        expect(reading.credentials).toEqual([]);
    });

    it('asks for nothing by hand where the station already holds what the file says', async () => {
        const { files, write } = harness({ 'signin.allowlist': 'alice@example.com' });
        const reading = await files.importFile(file({ 'signin.allowlist': 'alice@example.com' }));
        expect(write).not.toHaveBeenCalled();
        expect(reading).toMatchObject({ skipped: ['Who may join through a provider'], dropped: [] });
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

// Every credential the station declares today is `neverFromFile`, so nothing in the registry reaches
// this. The rule still has to hold for the next one that travels, and the collector stands in for it.
describe('SettingsFileService with a credential whose address may travel', () => {
    const collector = ['metrics.otlpEndpoint', 'metrics.otlpHeaders'].map(key => findDescriptor(key)!);
    const marks = collector.map(descriptor => descriptor.neverFromFile);

    beforeEach(() => collector.forEach(descriptor => delete descriptor.neverFromFile));
    afterEach(() => collector.forEach((descriptor, index) => (descriptor.neverFromFile = marks[index])));

    it('names a credential in the export without its value', () => {
        const { files } = harness({ 'metrics.otlpEndpoint': 'http://collector:4318', 'metrics.otlpHeaders': 'ciphertext' });
        const exported = files.exportFile();
        expect(exported.values).toEqual({ 'metrics.otlpEndpoint': 'http://collector:4318' });
        expect(exported.secrets).toEqual(['metrics.otlpHeaders']);
        expect(JSON.stringify(exported)).not.toContain('ciphertext');
    });

    it('names the credentials the file says were set and this station does not hold', async () => {
        const { files } = harness({});
        const reading = await files.importFile(file({}, ['metrics.otlpHeaders']));
        expect(reading.credentials).toEqual(['Headers']);
    });

    it('reports no credential this station does not declare, since its name would be the file’s own words', async () => {
        const { files } = harness({});
        const reading = await files.importFile(file({}, ['Headers, sent to “http://own:4318”', 'activity.retentionDays', 'nothing/1/secret']));
        expect(reading.credentials).toEqual([]);
    });

    it('clears a stored credential whose address the file moves, and asks for it again', async () => {
        const { files, write } = harness({ 'metrics.otlpEndpoint': 'http://old:4318', 'metrics.otlpHeaders': 'ciphertext' });
        const reading = await files.importFile(file({ 'metrics.otlpEndpoint': 'http://new:4318' }, ['metrics.otlpHeaders']));
        expect(write).toHaveBeenCalledWith({ 'metrics.otlpEndpoint': 'http://new:4318', 'metrics.otlpHeaders': '' });
        expect(reading.changing).toEqual(['OTLP collector: from “http://old:4318” to “http://new:4318”']);
        expect(reading.credentials).toEqual(['Headers, sent to “http://new:4318”, an address that comes from the file']);
        expect(reading.notices[0]).toMatch(/cleared/);
    });

    it('points out an address the file sets for a credential it does not name', async () => {
        const { files } = harness({});
        const reading = await files.importFile(file({ 'metrics.otlpEndpoint': 'http://new:4318' }));
        expect(reading.credentials).toEqual([]);
        expect(reading.notices).toEqual([
            'Headers: the file sets the address it is sent to, “http://new:4318”. Check that address before you enter one',
        ]);
    });

    it('says a credential goes to the address this station already had, where the file does not move it', async () => {
        const { files } = harness({ 'metrics.otlpEndpoint': 'http://own:4318' });
        const reading = await files.importFile(file({}, ['metrics.otlpHeaders']));
        expect(reading.credentials).toEqual(['Headers, sent to “http://own:4318”']);
    });

    it('puts no credential in its answer, whether a setting, a cell in a list or part of an address', async () => {
        const { files } = harness({ 'signin.providers': OWN_PROVIDER, 'metrics.otlpEndpoint': 'http://bob:hunter1@old:4318' });
        const reading = await files.importFile(
            file(
                {
                    'signin.providers': JSON.stringify([{ $id: 'own', name: 'google', clientSecret: 'hunter2' }]),
                    'metrics.otlpHeaders': 'hunter3',
                    'metrics.otlpEndpoint': 'http://bob:hunter4@new:4318?key=hunter5',
                },
                ['metrics.otlpHeaders', 'signin.providers/own/clientSecret'],
            ),
        );
        expect(reading.changing).toHaveLength(1);
        expect(reading.credentials).toHaveLength(1);
        expect(JSON.stringify(reading)).not.toContain('hunter');
    });
});
