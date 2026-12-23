// The lexicon as a file: what somebody decided travels, the record an article was about travels by
// name, and an import adds what would be said as a proposal and never touches a written form held here.

import { describe, expect, it, vi } from 'vitest';

import type { KeyedRow, NamedRecordsRepository } from '../../../src/modules/catalog/named.records.repository.js';
import { normalizeKey as k } from '../../../src/modules/catalog/catalog.keys.js';
import { LexiconFileService } from '../../../src/modules/render/lexicon.file.service.js';
import { PronunciationRepository, type PronunciationDraft, type PronunciationEntry } from '../../../src/modules/render/pronunciation.repository.js';
import type { LexiconFile } from '../../../src/modules/render/types/render.types.js';
import type { StationIdentity } from '../../../src/modules/shared/station.identity.js';
import { recordingDb } from '../../utils/recording.db.js';

function harness(held: PronunciationEntry[] = [], tracks: KeyedRow[] = []) {
    const added: PronunciationDraft[] = [];
    const heldAmong = vi.fn(async (written: readonly string[]) =>
        written.map(form => ({ identity: form.toLowerCase(), held: held.some(entry => entry.written.toLowerCase() === form.toLowerCase()) })),
    );
    const pronunciations = {
        list: async () => held,
        heldAmong,
        addEach: async (drafts: readonly PronunciationDraft[]) => void added.push(...drafts),
    };
    const readTracks = vi.fn(async (_artistKeys: readonly string[]) => tracks);
    const records = {
        namesOf: async (kind: string, ids: string[]) =>
            new Map(ids.filter(() => kind === 'track').map(id => [id, { artist: 'Sigur Rós', name: 'Hoppípolla' }])),
        artists: async () => [],
        albums: async () => [],
        tracks: readTracks,
    };
    const service = new LexiconFileService(pronunciations as unknown as PronunciationRepository, records as unknown as NamedRecordsRepository);
    return { service, added, heldAmong, readTracks };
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
        const { service, added } = harness([], [{ id: 'here', artistKey: k('Sigur Ros'), key: k('Hoppipolla'), name: 'Hoppipolla', rating: 0 }]);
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
        expect(added[0]).toEqual(expect.objectContaining({ state: 'suggested', subjectKind: 'track', subjectId: 'here' }));
        expect(added[1]).toEqual(expect.objectContaining({ state: 'rejected' }));
        expect(reading.adding).toEqual(['Hoppípolla', 'Jónsi']);
        expect(reading.notices[0]).toMatch(/1 entry arrives as proposals/);
    });

    it('never touches a written form this station holds, and drops a record this library does not have', async () => {
        const { service, added } = harness([entry('jónsi', 'active')]);
        const reading = await service.importFile(
            file([
                { written: 'Jónsi', spoken: 'x', state: 'active', origin: 'operator' },
                { written: 'Amiina', spoken: 'AH-mee-na', state: 'active', origin: 'operator', subject: { kind: 'artist', artist: 'Amiina' } },
            ]),
        );
        expect(reading.skipped).toEqual(['Jónsi']);
        expect(added).toHaveLength(1);
        expect(added[0]).not.toHaveProperty('subjectId');
    });

    it('takes a form named twice once, whichever lower-casing sees it, and finds each record in one lookup', async () => {
        const { service, added, heldAmong, readTracks } = harness(
            [entry('held', 'rejected')],
            [
                { id: 'first', artistKey: k('Low'), key: k('Words'), name: 'Words', rating: 0 },
                { id: 'copy', artistKey: k('Low'), key: k('Words'), name: 'Words', rating: 0 },
            ],
        );
        // Postgres and JavaScript lower-case a dotted capital I differently; the index holds Postgres's.
        heldAmong.mockImplementationOnce(async written =>
            written.map(form => ({ identity: form === '\u0130z' ? 'iz' : form.toLowerCase(), held: form === 'HELD' })),
        );
        const subject = { kind: 'track' as const, artist: 'Low', name: 'Words' };
        const of = (written: string) => ({ written, spoken: 'x', state: 'active' as const, origin: 'operator' as const, subject });
        const reading = await service.importFile(file([of(' Low '), of('LOW'), of('HELD'), of('iz'), of('\u0130z'), of('Mimi')]));

        expect(reading.adding).toEqual(['Low', 'iz', 'Mimi']);
        expect(reading.skipped).toEqual(['LOW', 'HELD', '\u0130z']);
        expect(reading.notices).toEqual([expect.stringMatching(/^3 entries arrive as proposals/)]);
        expect(added.map(draft => draft.subjectId)).toEqual(['first', 'first', 'first']);
        expect(heldAmong).toHaveBeenCalledTimes(1);
        expect(readTracks).toHaveBeenCalledTimes(1);
    });
});

describe('PronunciationRepository, for a whole file', () => {
    const drafts = Array.from({ length: 2500 }, (_, i) => ({
        written: `Name ${i}`,
        spoken: 'x',
        state: 'suggested' as const,
        origin: 'operator' as const,
    }));

    it('splits the entries over inserts Postgres can bind, each entry once', async () => {
        const { db, statements } = recordingDb();
        await new PronunciationRepository(db, { stationKey: 'main' } as StationIdentity).addEach(drafts);

        expect(statements).toHaveLength(3);
        expect(Math.max(...statements.map(({ parameters }) => parameters.length))).toBeLessThan(65_535);
        const written = statements.flatMap(({ parameters }) => parameters.filter(value => String(value).startsWith('Name ')));
        expect(written).toEqual(drafts.map(draft => draft.written));
        expect(statements.every(({ sql }) => !sql.includes('on conflict'))).toBe(true);
    });

    it('asks which forms are held in one statement, however many there are', async () => {
        const { db, statements } = recordingDb();
        await new PronunciationRepository(db, { stationKey: 'main' } as StationIdentity).heldAmong(drafts.map(draft => draft.written));
        expect(statements).toHaveLength(1);
        expect(statements[0]!.parameters).toHaveLength(2);
    });
});
