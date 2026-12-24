import type { Db } from '../../database/pool.ts';
import type { Actor } from '../../security/session.ts';

type By = Pick<Actor, 'userId' | 'festivalId' | 'ip' | 'requestId'> | { userId: null; festivalId: string | null; ip?: string; requestId?: string };
/** Never put passwords, tokens or credentials in meta. */
export const audit = (d: Db, by: By, action: string, entity: string, entityId: string | null, meta: Record<string, unknown> = {}) =>
  d.q('INSERT INTO audit_logs (festival_id, actor_id, action, entity, entity_id, meta, request_id, ip) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
    [by.festivalId, by.userId, action, entity, entityId, meta, by.requestId ?? null, by.ip ?? null]);
/** One line in the command centre's live feed. */
export const activity = (d: Db, festivalId: string, kind: string, message: string, severity: 'info' | 'good' | 'warn' | 'bad' = 'info', amountPaise: number | null = null) =>
  d.q('INSERT INTO activity (festival_id, kind, message, severity, amount_paise) VALUES ($1,$2,$3,$4,$5)', [festivalId, kind, message, severity, amountPaise]);
