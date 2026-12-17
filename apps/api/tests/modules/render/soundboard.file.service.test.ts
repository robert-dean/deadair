// The racks travel and the sounds do not: a sound is named by its directory and name, and one the
// receiving library does not hold is a reported miss rather than a refusal.

import { describe, expect, it, vi } from 'vitest';

import type { Pad, PadRepository } from '../../../src/modules/render/pad.repository.js';
import type { PadSet, PadSetRepository } from '../../../src/modules/render/pad.set.repository.js';
import { SoundboardFileService } from '../../../src/modules/render/soundboard.file.service.js';

const pad = (id: string, board: string, name: string): Pad => ({ id, board, name, label: name, audioChecksum: 'x', audioExt: 'mp3' }) as Pad;

function harness(sets: PadSet[], library: Pad[], members: Map<string, string[]> = new Map()) {
    const add = vi.fn(async (_set: string, padId: string) => (padId === 'dupe' ? ('name-taken' as const) : ('added' as const)));
    const ensure = vi.fn(async (draft: { key: string; label: string }) => ({ id: `set-${draft.key}`, position: 0, pads: 0, ...draft }));
    const service = new SoundboardFileService(
        {
            list: async () => sets,
            setsFor: async () => members,
            byKey: async (key: string) => sets.find(set => set.key === key),
            ensure,
            add,
        } as unknown as PadSetRepository,
        { list: async () => library } as unknown as PadRepository,
    );
    return { service, add, ensure };
}

describe('SoundboardFileService', () => {
    it('exports each rack with its sounds named by directory and name', async () => {
        const { service } = harness(
            [{ id: 's1', key: 'drive', label: 'Drive time', position: 0, pads: 2 }],
            [pad('p1', 'stings', 'airhorn'), pad('p2', 'beds', 'news'), pad('p3', 'stings', 'laugh')],
            new Map([
                ['p1', ['drive']],
                ['p2', ['drive']],
            ]),
        );
        expect((await service.exportFile()).sets).toEqual([
            {
                key: 'drive',
                label: 'Drive time',
                pads: [
                    { board: 'stings', name: 'airhorn' },
                    { board: 'beds', name: 'news' },
                ],
            },
        ]);
    });

    it('adds a new rack with the sounds this library holds, names the rest, and leaves a rack it has alone', async () => {
        const { service, add, ensure } = harness(
            [{ id: 's1', key: 'drive', label: 'Drive', position: 0, pads: 0 }],
            [pad('p1', 'stings', 'Airhorn')],
        );
        const reading = await service.importFile({
            format: 'deadair.soundboards',
            version: 1,
            sets: [
                { key: 'drive', label: 'Drive', pads: [] },
                {
                    key: 'late',
                    label: 'Late',
                    pads: [
                        { board: 'stings', name: 'airhorn' },
                        { board: 'stings', name: 'gong' },
                    ],
                },
            ],
        });
        expect(ensure).toHaveBeenCalledTimes(1);
        expect(add).toHaveBeenCalledWith('set-late', 'p1');
        expect(reading).toMatchObject({ adding: ['Late'], skipped: ['Drive'] });
        expect(reading.notices[0]).toMatch(/1 of its sounds are not in this pad library \(stings\/gong\)/);
    });

    it('refuses a version it cannot read', async () => {
        const { service } = harness([], []);
        await expect(service.importFile({ format: 'deadair.soundboards', version: 2, sets: [] })).rejects.toMatchObject({ statusCode: 400 });
    });
});
