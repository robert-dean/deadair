// The order a backup's parts are written in is the references between them, whatever order they were asked for in.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BACKUP_SECTIONS, backupFileName, sectionsAskedFor } from '../../../src/modules/backup/backup.file.js';
import { BackupSection } from '../../../src/modules/backup/types/backup.types.js';

describe('BACKUP_SECTIONS', () => {
    it('holds every part the contract names, each once', () => {
        // Sorted, because the contract lists the parts in no particular order and this list is an order.
        expect([...BACKUP_SECTIONS].sort()).toEqual([...BackupSection.options].sort());
    });

    // Read as text, because neither app can import from the other.
    it('is the order the console draws its checkboxes in', () => {
        const text = readFileSync(new URL('../../../../web/src/components/settings/backup.card.tsx', import.meta.url), 'utf8');
        const list = /export const BACKUP_SECTIONS\b[^=]*= \[([^\]]*)\]/.exec(text)?.[1] ?? '';
        expect([...list.matchAll(/'(\w+)'/g)].map(match => match[1])).toEqual(BACKUP_SECTIONS);
    });
});

describe('sectionsAskedFor', () => {
    it('takes every part when none is named', () => {
        expect(sectionsAskedFor(undefined)).toEqual(BACKUP_SECTIONS);
        expect(sectionsAskedFor([])).toEqual(BACKUP_SECTIONS);
    });

    it('writes what a part names before the part that names it', () => {
        expect(sectionsAskedFor(['schedule', 'personas', 'clock', 'topics'])).toEqual(['topics', 'personas', 'clock', 'schedule']);
        const order = [...BACKUP_SECTIONS];
        expect(order.indexOf('topics')).toBeLessThan(order.indexOf('clock'));
        expect(order.indexOf('personas')).toBeLessThan(order.indexOf('schedule'));
        expect(order.indexOf('playlists')).toBeLessThan(order.indexOf('schedule'));
        expect(order.indexOf('artistLists')).toBeLessThan(order.indexOf('schedule'));
    });
});

describe('backupFileName', () => {
    it('is dated', () => {
        expect(backupFileName(new Date('2026-12-17T20:00:00Z'))).toBe('deadair-backup-2026-12-17.json');
    });
});
