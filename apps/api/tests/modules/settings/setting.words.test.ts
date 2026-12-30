// A setting's value in one line of an import's report: the words the operator knows it by, short
// enough to read, and never a credential.

import { describe, expect, it } from 'vitest';

import { settingInWords } from '../../../src/modules/settings/setting.words.js';
import type { SettingDescriptor } from '../../../src/modules/settings/settings.registry.js';

const setting = (more: Partial<SettingDescriptor>): SettingDescriptor => ({ group: 'station', key: 'x', label: 'X', type: 'string', ...more });

const PROVIDERS = setting({
    type: 'list',
    columns: [
        { key: 'name', label: 'Name', type: 'string' },
        { key: 'kind', label: 'Kind', type: 'select', options: [{ value: 'own', label: 'Self-hosted' }] },
        { key: 'url', label: 'Address', type: 'url' },
        { key: 'key', label: 'Key', type: 'secret' },
    ],
});

describe('settingInWords', () => {
    it('says a value the way the settings page does', () => {
        expect(settingInWords(setting({ type: 'boolean' }), 'true', 'false')).toBe('X: from off to on');
        expect(settingInWords(setting({ type: 'number' }), '60', '30')).toBe('X: from 30 to 60');
        expect(settingInWords(setting({ type: 'number', unit: 'fraction' }), '0.07')).toBe('X: 7%');
        expect(settingInWords(setting({ type: 'number', unit: 'bytes' }), String(20 * 1024 ** 3))).toBe('X: 20 GB');
        expect(settingInWords(setting({ type: 'select', options: [{ value: 'a', label: 'Always' }] }), 'a', 'gone')).toBe('X: from “gone” to Always');
        expect(settingInWords(setting({ type: 'multiselect' }), '["a","b"]')).toBe('X: “a, b”');
        expect(settingInWords(setting({}), 'Night Shift', '')).toBe('X: from empty to “Night Shift”');
    });

    it('lists a list by its rows, in the columns it declares and never a credential', () => {
        const rows = JSON.stringify([{ $id: 'a1', name: 'Home', kind: 'own', url: 'http://bob:hunter2@llm:1234', key: 'hunter2', stray: 'hunter2' }]);
        expect(settingInWords(PROVIDERS, rows, '[]')).toBe('X: from empty to 1 row: “Home, Self-hosted, http://…@llm:1234”');
    });

    it('never holds a secret, whichever way it is reached', () => {
        expect(settingInWords(setting({ type: 'secret' }), 'hunter2', 'hunter3')).toBe('X');
        expect(settingInWords(setting({ type: 'url' }), 'https://bob:hunter2@x.example?k=hunter2')).toBe('X: “https://…@x.example?…”');
        expect(settingInWords(setting({ type: 'text' }), 'See https://bob:hunter2@x.example for it')).toBe('X: “See https://…@x.example for it”');
        expect(settingInWords(setting({}), 'http://a.example,http://b:hunter2@c.example')).toBe('X: “http://a.example,http://…@c.example”');
    });

    it('says the two differ in what is not shown, rather than from a value to itself', () => {
        const url = setting({ type: 'url' });
        expect(settingInWords(url, 'https://x.example?k=one', 'https://x.example?k=two')).toBe(
            'X: “https://x.example?…”, which differs from what is here only in a part not shown',
        );
    });

    it('cuts a long text, says how long it is, and shows a change at the end of it', () => {
        const long = 'word '.repeat(200);
        expect(settingInWords(setting({ type: 'text' }), long)).toMatch(/^X: “(word )+…” \(999 characters in all\)$/);

        const line = settingInWords(setting({ type: 'text' }), `${long}and say yes`, `${long}and say no`);
        expect(line).toContain('say no”');
        expect(line).toContain('say yes”');
        expect(line.length).toBeLessThan(450);
    });

    it('never cuts the host of an address', () => {
        const url = `https://${'radio.example.com.'.repeat(12)}evil.example`;
        expect(settingInWords(setting({ type: 'url' }), url)).toBe(`X: “${url}”`);
    });

    it('keeps a typed value inside its own quotation marks and on one line', () => {
        expect(settingInWords(setting({ type: 'text' }), 'a” to “b\nc\u202e')).toBe('X: “a" to "b c”');
    });
});
