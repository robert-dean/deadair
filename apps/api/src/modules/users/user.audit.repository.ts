import { Injectable } from 'injectkit';
import type { DateTime } from 'luxon';
import { DataRepository } from '#modules/data/data.repository.js';
import { toJsonb } from '#modules/data/jsonb.js';
import type { PlatformRoleName } from '#modules/permissions/platform.roles.js';

/** What an admin can do to somebody's account that is worth a line in their history. */
export type UserAuditAction = 'role_changed' | 'deactivated' | 'reactivated' | 'signed_out' | 'mfa_reset';

/** The structured half of an entry. JSON-safe, since it is stored. */
export interface UserAuditDetail {
    fromRole?: PlatformRoleName;
    toRole?: PlatformRoleName;
}

/** One thing an admin did, as it is written. */
export interface UserAuditEntry {
    actorId: string;
    subjectId: string;
    action: UserAuditAction;
    detail?: UserAuditDetail;
    ip?: string;
}

/** One entry as it is read back, with the admin's address beside their id. */
export interface UserAuditRow {
    occurredAt: DateTime;
    action: UserAuditAction;
    actorId?: string;
    actorEmail?: string;
    detail?: UserAuditDetail;
    ip?: string;
}

/**
 * `deadair.user_audit_events`: what admins have done to people's accounts, and who did it.
 *
 * Written inside the request's own transaction, unlike the activity feed's best-effort writes, so a
 * reset or a role change and the line that says who made it commit together or not at all. An admin
 * action that cannot be recorded is not made.
 */
@Injectable()
export class UserAuditRepository extends DataRepository {
    async append(entry: UserAuditEntry): Promise<void> {
        await this.db
            .insertInto('deadair.userAuditEvents')
            .values({
                actorId: entry.actorId,
                subjectId: entry.subjectId,
                action: entry.action,
                detail: toJsonb(entry.detail),
                ip: entry.ip ?? null,
            })
            .execute();
    }

    /** What was done to one person, newest first. */
    async listForSubject(subjectId: string, limit: number): Promise<UserAuditRow[]> {
        const rows = await this.db
            .selectFrom('deadair.userAuditEvents as u')
            .select(eb => [
                'u.createdAt',
                'u.action',
                'u.actorId',
                'u.detail',
                'u.ip',
                eb
                    .selectFrom('deadair.actorsEmailFactors as e')
                    .select('e.value')
                    .whereRef('e.actorId', '=', 'u.actorId')
                    .where('e.active', '=', true)
                    .orderBy('e.createdAt')
                    .limit(1)
                    .as('actorEmail'),
            ])
            .where('u.subjectId', '=', subjectId)
            .orderBy('u.createdAt', 'desc')
            .orderBy('u.id', 'desc')
            .limit(limit)
            .execute();

        return rows.map(row => ({
            occurredAt: row.createdAt,
            action: row.action,
            ...(row.actorId == null ? {} : { actorId: row.actorId }),
            ...(row.actorEmail == null ? {} : { actorEmail: row.actorEmail }),
            ...(row.detail == null ? {} : { detail: row.detail as UserAuditDetail }),
            ...(row.ip == null ? {} : { ip: row.ip }),
        }));
    }
}
