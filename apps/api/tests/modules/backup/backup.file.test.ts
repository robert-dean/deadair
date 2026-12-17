// The order a backup's parts are written in is the references between them, whatever order they were asked for in.

import { describe, expect, it } from 'vitest';
import { BACKUP_SECTIONS, backupFileName, sectionsAskedFor } from '../../../src/modules/backup/backup.file.js';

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
    });
});

describe('backupFileName', () => {
    it('is dated', () => {
        expect(backupFileName(new Date('2026-12-17T20:00:00Z'))).toBe('deadair-backup-2026-12-17.json');
    });
});
