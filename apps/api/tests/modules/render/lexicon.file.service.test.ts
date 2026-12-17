// The lexicon as a file: what somebody decided travels, the record an article was about travels by
// name, and an import adds what would be said as a proposal and never touches a written form held here.

import { describe, expect, it, vi } from 'vitest';

import type { KeyedRow, NamedRecordsRepository } from '../../../src/modules/catalog/named.records.repository.js';
import { normalizeKey as k } from '../../../src/modules/catalog/catalog.keys.js';
import { LexiconFileService } from '../../../src/modules/render/lexicon.file.service.js';
import type { PronunciationEntry, PronunciationRepository } from '../../../src/modules/render/pronunciation.repository.js';
import type { LexiconFile } from '../../../src/modules/render/types/render.types.js';

function harness(held: PronunciationEntry[] = [], tracks: KeyedRow[] = []) {
    const add = vi.fn(async (_draft: unknown) => ({}));
    const pronunciations = {
        list: async () => held,
        holds: async (written: string) => held.some(entry => entry.written.toLowerCase() === written.trim().toLowerCase()),
        add,
    };
    const records = {
        namesOf: async (kind: string, ids: string[]) =>
            new Map(ids.filter(() => kind === 'track').map(id => [id, { artist: 'Sigur Rós', name: 'Hoppípolla' }])),
        artists: async () => [],
        albums: async () => [],
        tracks: async () => tracks,
    };
    const service = new LexiconFileService(pronunciations as unknown as PronunciationRepository, records as unknown as NamedRecordsRepository);
    return { service, add };
}

const entry = (written: string, state: PronunciationEntry['state'], extra: Partial<PronunciationEntry> = {}): PronunciationEntry => ({
    id: written,
    written,
    spoken: `${written} said`,
    state,
    origin: 'operator',
    createdAt: '2026-12-17T00:00:00.000Z',
    ...extra,
});

describe('LexiconFileService export', () => {
    it('carries what was decided, leaves an undecided proposal out, and names its record instead of numbering it', async () => {
        const { service } = harness([
            entry('Hoppípolla', 'active', { origin: 'gloss', subjectKind: 'track', subjectId: 't1', sourceUrl: 'https://example.org' }),
            entry('Ágætis', 'suggested', { origin: 'gloss' }),
            entry('Jónsi', 'rejected'),
        ]);
        const file = await service.exportFile();
        expect(file.entries.map(row => row.written)).toEqual(['Hoppípolla', 'Jónsi']);
        expect(file.entries[0]?.subject).toEqual({ kind: 'track', artist: 'Sigur Rós', name: 'Hoppípolla' });
        expect(JSON.stringify(file)).not.toContain('t1');
    });
});

describe('LexiconFileService import', () => {
    const file = (entries: LexiconFile['entries']): LexiconFile => ({ format: 'deadair.lexicon', version: 1, entries });

    it('adds what would be said as a proposal, keeps a turned-down one turned down, and finds its record here by name', async () => {
        const { service, add } = harness([], [{ id: 'here', artistKey: k('Sigur Ros'), key: k('Hoppipolla'), name: 'Hoppipolla', rating: 0 }]);
        const reading = await service.importFile(
            file([
                {
                    written: 'Hoppípolla',
                    spoken: 'HOP-pee-pol-la',
                    state: 'active',
                    origin: 'gloss',
                    subject: { kind: 'track', artist: 'Sigur Rós', name: 'Hoppípolla' },
                },
                { written: 'Jónsi', spoken: 'YON-see', state: 'rejected', origin: 'operator' },
            ]),
        );
        expect(add).toHaveBeenNthCalledWith(1, expect.objectContaining({ state: 'suggested', subjectKind: 'track', subjectId: 'here' }));
        expect(add).toHaveBeenNthCalledWith(2, expect.objectContaining({ state: 'rejected' }));
        expect(reading.adding).toEqual(['Hoppípolla', 'Jónsi']);
        expect(reading.notices[0]).toMatch(/1 entry arrives as proposals/);
    });

    it('never touches a written form this station holds, and drops a record this library does not have', async () => {
        const { service, add } = harness([entry('jónsi', 'active')]);
        const reading = await service.importFile(
            file([
                { written: 'Jónsi', spoken: 'x', state: 'active', origin: 'operator' },
                { written: 'Amiina', spoken: 'AH-mee-na', state: 'active', origin: 'operator', subject: { kind: 'artist', artist: 'Amiina' } },
            ]),
        );
        expect(reading.skipped).toEqual(['Jónsi']);
        expect(add).toHaveBeenCalledTimes(1);
        expect(add.mock.calls[0]?.[0]).not.toHaveProperty('subjectId');
    });
});
