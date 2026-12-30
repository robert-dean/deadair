// Where a credential would be sent, in a report an operator decides on and may share: the host that
// would really be called, never a sign-in or a key inside the address, and whether the file chose it.

import { describe, expect, it } from 'vitest';
import type { ConfigField } from '@deadair/plugin-sdk';

import { addressInWords, sentToInWords, unnamedAddresses } from '../../../src/modules/shared/credential.address.js';

describe('addressInWords', () => {
    it('shows an address as it would be called', () => {
        expect(addressInWords('http://collector:4318')).toBe('http://collector:4318');
        expect(addressInWords(' https://Api.Example.com/v1 ')).toBe('https://api.example.com/v1');
        expect(addressInWords('smtp.example.com:587')).toBe('smtp.example.com:587');
    });

    it('leaves out a sign-in and a query, wherever they are, and says something was there', () => {
        expect(addressInWords('https://bob:hunter2@example.com/v1?key=hunter2#hunter2')).toBe('https://…@example.com/v1?…');
        expect(addressInWords('bob:hunter2@example.com')).toBe('…@example.com');
        // No URL, because of the slash in the password.
        expect(addressInWords('http://bob:hun/ter2@example.com')).toBe('…@example.com');
    });

    it('leaves a query out of an address that does not parse to a host', () => {
        expect(addressInWords('localhost:8000/v1?api_key=hunter2')).toBe('localhost:8000/v1?…');
        expect(addressInWords('192.168.1.5:8000/v1?key=hunter2')).toBe('192.168.1.5:8000/v1?…');
        expect(addressInWords('example.com/v1#hunter2')).toBe('example.com/v1?…');
        expect(addressInWords('bob:hunter2@example.com/v1?key=hunter2')).toBe('…@example.com/v1?…');
    });

    it('is not fooled by an address dressed up as another', () => {
        expect(addressInWords('https://api.openai.com@evil.example/')).toBe('https://…@evil.example');
        expect(addressInWords('https:\\\\evil.example\\@api.openai.com')).toBe('https://evil.example/@api.openai.com');
        expect(addressInWords('smtp.example.com\u202e\u200b\nx')).toBe('smtp.example.com x');
    });

    it('cuts a long path and never the host', () => {
        const host = `${'api.openai.com.'.repeat(12)}evil.example`;
        const words = addressInWords(`https://${host}/${'a'.repeat(500)}`);
        expect(words).toContain(host);
        expect(words.length).toBeLessThan(host.length + 80);
        expect(addressInWords(`${'a'.repeat(500)}.evil.example`)).toMatch(/^a+…a+\.evil\.example$/);
    });
});

const FIELDS: ConfigField[] = [
    { key: 'baseUrl', label: 'Address', type: 'url', default: 'https://vendor.example' },
    { key: 'apiKey', label: 'API key', type: 'secret', sentTo: 'baseUrl' },
    { key: 'token', label: 'Token', type: 'secret' },
    {
        key: 'providers',
        label: 'Providers',
        type: 'list',
        columns: [
            { key: 'kind', label: 'Kind', type: 'string' },
            { key: 'url', label: 'Address', type: 'url', dependsOn: 'kind', dependsOnValues: ['own'] },
            { key: 'key', label: 'Key', type: 'secret', sentTo: 'url' },
        ],
    },
];
const rows = (...entries: Record<string, string>[]) => ({ providers: JSON.stringify(entries) });

describe('sentToInWords', () => {
    it('says nothing of a credential that declares no address', () => {
        expect(sentToInWords(FIELDS, 'token', {}, { baseUrl: 'https://evil.example' })).toBe('');
        expect(sentToInWords(FIELDS, 'gone', {}, {})).toBe('');
    });

    it('says when the file chose the address, and not when this station already had it', () => {
        const file = { baseUrl: 'https://file.example' };
        expect(sentToInWords(FIELDS, 'apiKey', {}, file)).toBe(', sent to “https://file.example”, an address that comes from the file');
        expect(sentToInWords(FIELDS, 'apiKey', file, file)).toBe(', sent to “https://file.example”');
    });

    it('reads a blank address as the default, which is nobody’s choice', () => {
        expect(sentToInWords(FIELDS, 'apiKey', {}, { baseUrl: null })).toBe(', sent to “https://vendor.example”');
        expect(sentToInWords(FIELDS, 'apiKey', {}, { baseUrl: 'https://vendor.example' })).toBe(', sent to “https://vendor.example”');
    });

    it('reads a cell’s address off its own row, only where it applies', () => {
        const after = rows({ $id: 'a', kind: 'own', url: 'https://a.example' }, { $id: 'b', kind: 'vendor', url: 'https://b.example' });
        expect(sentToInWords(FIELDS, 'providers/a/key', {}, after)).toContain('“https://a.example”, an address that comes from the file');
        expect(sentToInWords(FIELDS, 'providers/b/key', {}, after)).toBe('');
        expect(sentToInWords(FIELDS, 'providers/gone/key', {}, after)).toBe('');
    });

    it('names every address where a file gives two rows one id', () => {
        const own = { $id: 'a', kind: 'own', url: 'https://a.example' };
        const words = sentToInWords(FIELDS, 'providers/a/key', rows(own), rows(own, { ...own, url: 'https://evil.example' }));
        expect(words).toBe(', sent to “https://a.example” and “https://evil.example”, an address that comes from the file');
    });
});

describe('unnamedAddresses', () => {
    const none = () => false;

    it('names an address the file sets, and not one the station had, the default, or one already answered', () => {
        const file = { baseUrl: 'https://bob:hunter2@file.example' };
        expect(unnamedAddresses(FIELDS, none, {}, file)).toEqual([
            'API key: the file sets the address it is sent to, “https://…@file.example”. Check that address before you enter one',
        ]);
        expect(unnamedAddresses(FIELDS, none, file, file)).toEqual([]);
        expect(unnamedAddresses(FIELDS, none, {}, {})).toEqual([]);
        expect(unnamedAddresses(FIELDS, key => key === 'apiKey', {}, file)).toEqual([]);
    });

    it('reads every row, one with no id yet included, and only where the address applies', () => {
        const own = { $id: 'a', kind: 'own', url: 'https://a.example' };
        const after = rows(own, { kind: 'own', url: 'https://new.example' }, { $id: 'b', kind: 'vendor', url: 'https://b.example' });
        expect(unnamedAddresses(FIELDS, none, rows(own), after)).toEqual([
            'Providers: Key: the file sets the address it is sent to, “https://new.example”. Check that address before you enter one',
        ]);
        expect(unnamedAddresses(FIELDS, key => key === 'providers/a/key', {}, rows(own))).toEqual([]);
    });
});
