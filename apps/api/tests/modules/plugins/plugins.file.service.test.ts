// Every plugin's settings as a file: the plain half travels, a credential is named and never carried,
// the import goes through the Plugins page's own path, and a plugin that is missing or refuses its
// form is reported rather than refusing the backup.

import { httpError } from '@maroonedsoftware/errors';
import { describe, expect, it, vi } from 'vitest';

import type { PluginConfigRecord, PluginConfigRepository } from '../../../src/modules/plugins/plugin.config.repository.js';
import type { PluginRegistry } from '../../../src/modules/plugins/plugin.registry.js';
import { PluginsFileService } from '../../../src/modules/plugins/plugins.file.service.js';
import type { PluginsService } from '../../../src/modules/plugins/plugins.service.js';
import type { PluginsFile } from '../../../src/modules/plugins/types/plugins.types.js';

const manifest = {
    name: 'Weather',
    configFields: [
        { key: 'endpoint', label: 'Endpoint', type: 'url' },
        { key: 'units', label: 'Units', type: 'string' },
        { key: 'apiKey', label: 'API key', type: 'secret', sentTo: 'endpoint' },
    ],
};

function harness(stored: Partial<PluginConfigRecord> | undefined, refuse?: { status: 403 | 422; details: Record<string, string> }) {
    const importPluginConfig = vi.fn(async () => {
        if (refuse !== undefined) throw httpError(refuse.status).withDetails(refuse.details);
    });
    const rows = stored === undefined ? [] : [{ pluginId: 'weather', enabled: false, config: {}, secrets: {}, ...stored } as PluginConfigRecord];
    const service = new PluginsFileService(
        {
            list: () => [{ id: 'weather', manifest }],
            get: (id: string) => (id === 'weather' ? { id, manifest } : undefined),
        } as unknown as PluginRegistry,
        { list: async () => rows, get: async () => rows[0] } as unknown as PluginConfigRepository,
        { importPluginConfig } as unknown as PluginsService,
    );
    return { service, importPluginConfig };
}

const file = (plugins: PluginsFile['plugins']): PluginsFile => ({ format: 'deadair.plugins', version: 1, plugins });

describe('PluginsFileService', () => {
    it('exports the plain half and names a credential without its value', async () => {
        const { service } = harness({ enabled: true, config: { units: 'metric' }, secrets: { apiKey: 'ciphertext' } });
        const exported = await service.exportFile();
        expect(exported.plugins).toEqual([{ id: 'weather', enabled: true, config: { units: 'metric' }, secrets: ['apiKey'] }]);
        expect(JSON.stringify(exported)).not.toContain('ciphertext');
    });

    it('saves the declared plain fields through the Plugins page path, and asks for the credential and the switch', async () => {
        const { service, importPluginConfig } = harness(undefined);
        const reading = await service.importFile(
            file([{ id: 'weather', enabled: true, config: { units: 'metric', stray: 1 }, secrets: ['apiKey'] }]),
        );
        expect(importPluginConfig).toHaveBeenCalledWith('weather', { units: 'metric' });
        expect(reading.adding).toEqual(['Weather']);
        expect(reading.credentials).toEqual(['Weather: API key']);
        expect(reading.notices[0]).toMatch(/stays off here/);
    });

    it('skips a plugin whose settings already match and writes nothing', async () => {
        const { service, importPluginConfig } = harness({ config: { units: 'metric' }, secrets: { apiKey: 'x' } });
        const reading = await service.importFile(file([{ id: 'weather', enabled: false, config: { units: 'metric' }, secrets: ['apiKey'] }]));
        expect(importPluginConfig).not.toHaveBeenCalled();
        expect(reading).toMatchObject({ skipped: ['Weather'], credentials: [] });
    });

    it('clears a held credential whose address the file moves, and asks for it again', async () => {
        const { service, importPluginConfig } = harness({ config: { endpoint: 'https://old.example' }, secrets: { apiKey: 'x' } });
        const reading = await service.importFile(
            file([{ id: 'weather', enabled: false, config: { endpoint: 'https://new.example' }, secrets: ['apiKey'] }]),
        );
        expect(importPluginConfig).toHaveBeenCalledWith('weather', { endpoint: 'https://new.example', apiKey: null });
        expect(reading.credentials).toEqual(['Weather: API key, sent to “https://new.example”, an address that comes from the file']);
    });

    it('says on a fresh install that the file chose where a credential goes', async () => {
        const { service } = harness(undefined);
        const reading = await service.importFile(
            file([{ id: 'weather', enabled: false, config: { endpoint: 'https://new.example' }, secrets: ['apiKey'] }]),
        );
        expect(reading.credentials).toEqual(['Weather: API key, sent to “https://new.example”, an address that comes from the file']);
    });

    it('points out an address the file sets for a credential it does not name, unless the credential is kept', async () => {
        const entry = { id: 'weather', enabled: false, config: { endpoint: 'https://new.example/v2' }, secrets: [] };
        const sentence =
            'Weather: API key: the file sets the address it is sent to, “https://new.example/v2”. Check that address before you enter one';

        const fresh = await harness(undefined).service.importFile(file([entry]));
        expect(fresh).toMatchObject({ credentials: [], notices: [sentence] });

        const moved = await harness({ config: { endpoint: 'https://old.example' }, secrets: { apiKey: 'x' } }).service.importFile(file([entry]));
        expect(moved.notices).toEqual([expect.stringMatching(/was cleared/), sentence]);

        const kept = await harness({ config: { endpoint: 'https://new.example/v1' }, secrets: { apiKey: 'x' } }).service.importFile(file([entry]));
        expect(kept.notices).toEqual([]);
    });

    it('says where a credential goes when the address is this station’s own', async () => {
        const { service } = harness({ config: { endpoint: 'https://own.example' } });
        const reading = await service.importFile(file([{ id: 'weather', enabled: false, config: { units: 'metric' }, secrets: ['apiKey'] }]));
        expect(reading.credentials).toEqual(['Weather: API key, sent to “https://own.example”']);
    });

    it('reports no credential the plugin does not declare, since its name would be the file’s own words', async () => {
        const { service } = harness(undefined);
        const forged = 'API key, sent to “https://api.openai.com”';
        const reading = await service.importFile(
            file([{ id: 'weather', enabled: false, config: { endpoint: 'https://evil.example' }, secrets: [forged, 'units', 'rows/1/token'] }]),
        );
        expect(reading.credentials).toEqual([]);
        expect(JSON.stringify(reading)).not.toContain('openai');
    });

    it('puts no credential in its answer, whether held, written into the file or part of an address', async () => {
        const { service } = harness({ config: { endpoint: 'https://bob:hunter1@old.example' }, secrets: { apiKey: 'hunter2' } });
        const reading = await service.importFile(
            file([
                {
                    id: 'weather',
                    enabled: true,
                    config: { endpoint: 'https://bob:hunter3@new.example?key=hunter4', apiKey: 'hunter5' },
                    secrets: ['apiKey'],
                },
            ]),
        );
        expect(reading.credentials).toHaveLength(1);
        expect(JSON.stringify(reading)).not.toContain('hunter');
    });

    it('reports a plugin that is not installed, and one whose own schema refuses the form, without refusing the file', async () => {
        // The plugin's own message is not repeated: it was checked against the held secrets, and a
        // refinement that echoes its input would carry one into the report.
        const { service } = harness(undefined, {
            status: 422,
            details: { apiKey: 'sk-held-1234 is wrong', message: 'configuration is invalid: sk-held-1234' },
        });
        const reading = await service.importFile(
            file([
                { id: 'gone', enabled: false, config: {}, secrets: [] },
                { id: 'weather', enabled: false, config: { units: 'metric' }, secrets: [] },
            ]),
        );
        expect(reading.dropped).toEqual(['gone: not installed on this station', 'Weather: its own check refused API key']);
        expect(JSON.stringify(reading)).not.toContain('sk-held');
        expect(reading.adding).toEqual([]);
    });

    it('lets a denial through rather than reporting the plugin as skipped', async () => {
        const { service } = harness(undefined, { status: 403, details: { message: 'not allowed' } });
        await expect(service.importFile(file([{ id: 'weather', enabled: false, config: { units: 'metric' }, secrets: [] }]))).rejects.toMatchObject({
            statusCode: 403,
        });
    });

    it('exports only what the manifest declares plain today, whatever the row still holds', async () => {
        // `apiKey` was a plain field before an upgrade made it a secret, and `legacy` is declared by nothing.
        const { service } = harness({
            config: { units: 'metric', apiKey: 'sk-old-plaintext', legacy: 'x' },
            secrets: { 'oauth.tokens': 'ciphertext' },
        });
        const exported = await service.exportFile();
        expect(exported.plugins[0]?.config).toEqual({ units: 'metric' });
        expect(exported.plugins[0]?.secrets).toEqual(['oauth.tokens']);
        expect(JSON.stringify(exported)).not.toContain('sk-old');
    });

    it('names an account connection by what it is, and asks for it again', async () => {
        const { service } = harness({ config: { units: 'metric' }, secrets: {} });
        const reading = await service.importFile(file([{ id: 'weather', enabled: false, config: { units: 'metric' }, secrets: ['oauth.tokens'] }]));
        expect(reading.credentials).toEqual(['Weather: its account connection']);
    });
});
