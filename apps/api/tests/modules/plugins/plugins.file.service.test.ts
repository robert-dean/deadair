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

function harness(stored: Partial<PluginConfigRecord> | undefined, refuse?: string) {
    const importPluginConfig = vi.fn(async () => {
        if (refuse !== undefined) throw httpError(422).withDetails({ message: refuse });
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
        expect(reading.credentials).toEqual(['Weather: API key']);
    });

    it('reports a plugin that is not installed, and one whose own schema refuses the form, without refusing the file', async () => {
        const { service } = harness(undefined, 'configuration is invalid: apiKey: Required');
        const reading = await service.importFile(
            file([
                { id: 'gone', enabled: false, config: {}, secrets: [] },
                { id: 'weather', enabled: false, config: { units: 'metric' }, secrets: [] },
            ]),
        );
        expect(reading.dropped).toEqual(['gone: not installed on this station', 'Weather: configuration is invalid: apiKey: Required']);
        expect(reading.adding).toEqual([]);
    });
});
