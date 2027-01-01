// What a judging pass reads. A genre or tag rule reads the tags, a version rule reads the title and
// album, and a holiday rule reads all of those and the subject, each only when a rule holding needs it,
// so a station with one kind of rule pays for one read.

import { describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '@maroonedsoftware/appconfig';
import type { Logger } from '@maroonedsoftware/logger';

import { compileRules, type BlockRule } from '../../../src/modules/director/block.rules.js';
import type { BlockRulesRepository } from '../../../src/modules/director/block.rules.repository.js';
import type { CandidatesRepository } from '../../../src/modules/director/candidates.repository.js';
import type { LyricLabelsRepository } from '../../../src/modules/lyrics/lyric.labels.repository.js';
import { NeverPlay } from '../../../src/modules/director/never.play.js';

function build() {
    const candidates = {
        tagsFor: vi.fn(async () => new Map([['jolene', ['Country']]])),
        namesFor: vi.fn(
            async () =>
                new Map([
                    ['war-pigs', { title: 'War Pigs - Live', album: 'The End (Live)' }],
                    ['live-wire', { title: 'Live Wire', album: 'High Voltage' }],
                ]),
        ),
    } as unknown as CandidatesRepository;
    const labels = { subjectsForTracks: vi.fn(async () => new Map<string, string>()) } as unknown as LyricLabelsRepository;
    const logger = { warn: vi.fn() } as unknown as Logger;
    const neverPlay = new NeverPlay({ list: vi.fn(async () => []) } as unknown as BlockRulesRepository, candidates, {} as AppConfig, labels, logger);
    return { neverPlay, candidates, labels, logger };
}

const rules = (...list: BlockRule[]) => compileRules(list);
const ids = ['jolene', 'war-pigs', 'live-wire'];

describe('NeverPlay.holding', () => {
    it('drops a rule that leaves charts alone for a chart, and holds it for everything else', async () => {
        const list = vi.fn(async (): Promise<BlockRule[]> => [
            { id: 'no-christmas', field: 'genre', value: 'christmas', exceptCharts: true },
            { id: 'no-live', field: 'version', value: 'live' },
        ]);
        const config = { get: (_key: string, fallback: unknown) => fallback } as unknown as AppConfig;
        const neverPlay = new NeverPlay(
            { list } as unknown as BlockRulesRepository,
            {} as CandidatesRepository,
            config,
            {} as LyricLabelsRepository,
            {} as Logger,
        );
        const held = async (chart?: boolean) =>
            (await neverPlay.holding({ mode: 'setlist', ...(chart === undefined ? {} : { chart }) })).map(rule => rule.id);

        expect(await held(true)).toEqual(['no-live']);
        expect(await held()).toEqual(['no-christmas', 'no-live']);
    });
});

describe('NeverPlay.blockedUnder', () => {
    it('reads titles and albums for a version rule, and no tags', async () => {
        const { neverPlay, candidates } = build();

        const blocked = await neverPlay.blockedUnder(rules({ id: 'no-live', field: 'version', value: 'live' }), ids);

        expect([...blocked.keys()]).toEqual(['war-pigs']);
        expect(candidates.tagsFor).not.toHaveBeenCalled();
    });

    it('reads tags for a genre rule, and no titles', async () => {
        const { neverPlay, candidates } = build();

        const blocked = await neverPlay.blockedUnder(rules({ id: 'no-country', field: 'genre', value: 'Country' }), ids);

        expect([...blocked.keys()]).toEqual(['jolene']);
        expect(candidates.namesFor).not.toHaveBeenCalled();
    });

    it('reads tags, names and subjects for a holiday rule, and any one of them is enough', async () => {
        const { neverPlay, candidates, labels } = build();
        vi.mocked(candidates.tagsFor).mockResolvedValue(new Map([['jolene', ['Christmas']]]));
        vi.mocked(candidates.namesFor).mockResolvedValue(new Map([['war-pigs', { title: 'War Pigs', album: 'A Metal Xmas' }]]));
        vi.mocked(labels.subjectsForTracks).mockResolvedValue(new Map([['live-wire', 'Santa Claus takes requests.']]));

        const blocked = await neverPlay.blockedUnder(rules({ id: 'no-christmas', field: 'holiday', value: 'christmas' }), [...ids, 'roads']);

        expect([...blocked.keys()]).toEqual(ids);
        // Unfiltered: an explicit record's subject is withheld from a writer, never from a rule.
        expect(labels.subjectsForTracks).toHaveBeenCalledWith([...ids, 'roads']);
    });

    it('still judges by tags and names when what records are about cannot be read', async () => {
        const { neverPlay, candidates, labels, logger } = build();
        vi.mocked(candidates.tagsFor).mockResolvedValue(new Map([['jolene', ['Christmas']]]));
        vi.mocked(labels.subjectsForTracks).mockRejectedValue(new Error('the labels table is gone'));

        const blocked = await neverPlay.blockedUnder(rules({ id: 'no-christmas', field: 'holiday', value: 'christmas' }), ids);

        expect([...blocked.keys()]).toEqual(['jolene']);
        expect(logger.warn).toHaveBeenCalledOnce();
    });

    it('reads both when both kinds hold, and names the rule each record fell under', async () => {
        const { neverPlay, labels } = build();

        const blocked = await neverPlay.blockedUnder(
            rules({ id: 'no-country', field: 'genre', value: 'Country' }, { id: 'no-live', field: 'version', value: 'live' }),
            ids,
        );

        expect(Object.fromEntries([...blocked].map(([id, rule]) => [id, rule.id]))).toEqual({ jolene: 'no-country', 'war-pigs': 'no-live' });
        // Neither kind reads what a record is about.
        expect(labels.subjectsForTracks).not.toHaveBeenCalled();
    });
});
