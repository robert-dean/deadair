import { z } from 'zod';
import { ServerKitRouter, bodyParserMiddleware, requirePolicy } from '@maroonedsoftware/koa';
import { BackupService } from '#src/modules/backup/backup.service.js';
import { BackupImportReport, BackupSection, StationBackup } from '../modules/backup/types/backup.types.js';
import { parseAndValidate } from '@maroonedsoftware/zod';

/**
 * generated from [backup.ck](../../data/contracts/backup/backup.ck)
 */
export const BackupRouter = ServerKitRouter();

/**
 * Everything an operator wrote on this station, as one file
 * from [backup.ck](../../data/contracts/backup/backup.ck) `GET /backup/export`
 */
BackupRouter.get('/backup/export', requirePolicy({ policy: 'platform.manage' }), async ctx => {
    const query = await parseAndValidate(
        ctx.query,
        z.strictObject({
            include: z
                .preprocess(v => (typeof v === 'string' ? v.split(',') : v), z.array(BackupSection))
                .optional()
                .describe('The parts to carry. Absent carries every part'),
        }),
    );

    const service = ctx.container.get(BackupService);
    const result: { body: StationBackup; headers: { contentDisposition?: string } } = await service.exportBackup(query);

    ctx.status = 200;
    if (result.headers['contentDisposition'] !== undefined) ctx.set('Content-Disposition', String(result.headers['contentDisposition']));
    ctx.type = 'application/json';
    ctx.body = result.body;
});

/**
 * Reads a backup and reports what importing it would add, change, skip and leave out. Keeps nothing
 * from [backup.ck](../../data/contracts/backup/backup.ck) `POST /backup/import/preview`
 */
BackupRouter.post('/backup/import/preview', requirePolicy({ policy: 'platform.manage' }), bodyParserMiddleware(['json']), async ctx => {
    const query = await parseAndValidate(
        ctx.query,
        z.strictObject({
            include: z
                .preprocess(v => (typeof v === 'string' ? v.split(',') : v), z.array(BackupSection))
                .optional()
                .describe('The parts of the file to take. Absent takes every part it carries'),
        }),
    );

    const body = await parseAndValidate(ctx.parsedBody, StationBackup);

    const service = ctx.container.get(BackupService);
    const result: BackupImportReport = await service.previewImport(body, query);

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});

/**
 * Merges a backup into this station: adds what is new, leaves what is here alone, and answers with what it did. All or nothing
 * from [backup.ck](../../data/contracts/backup/backup.ck) `POST /backup/import`
 */
BackupRouter.post('/backup/import', requirePolicy({ policy: 'platform.manage' }), bodyParserMiddleware(['json']), async ctx => {
    const query = await parseAndValidate(
        ctx.query,
        z.strictObject({
            include: z
                .preprocess(v => (typeof v === 'string' ? v.split(',') : v), z.array(BackupSection))
                .optional()
                .describe('The parts of the file to take. Absent takes every part it carries'),
        }),
    );

    const body = await parseAndValidate(ctx.parsedBody, StationBackup);

    const service = ctx.container.get(BackupService);
    const result: BackupImportReport = await service.importBackup(body, query);

    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = result;
});
