import type { Db, Tx } from '../../database/pool.ts';
import { emit, rooms } from '../../realtime/io.ts';

export async function notify(tx: Tx, festivalId: string, userIds: string[], n: { kind: string; title: string; body?: string; link?: string }) {
  const ids = [...new Set(userIds)];
  if (!ids.length) return 0;
  await tx.q('INSERT INTO notifications (festival_id, user_id, kind, title, body, link) SELECT $1, u, $3, $4, $5, $6 FROM unnest($2::uuid[]) u', [festivalId, ids, n.kind, n.title, n.body ?? '', n.link ?? null]);
  tx.afterCommit(() => emit(ids.map(rooms.user), 'notifications'));
  return ids.length;
}
export const clubUsers = async (d: Db, clubId: string) => (await d.q('SELECT user_id FROM club_members WHERE club_id = $1', [clubId])).map((r) => r.userId as string);
export const vendorUsers = async (d: Db, vendorId: string) => (await d.q('SELECT user_id FROM vendor_members WHERE vendor_id = $1', [vendorId])).map((r) => r.userId as string);
export const roleUsers = async (d: Db, festivalId: string, role: string) => (await d.q('SELECT user_id FROM festival_memberships WHERE festival_id = $1 AND role = $2', [festivalId, role])).map((r) => r.userId as string);
