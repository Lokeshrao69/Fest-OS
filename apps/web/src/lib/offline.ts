import { openDB, type DBSchema } from 'idb';
/**
 * IndexedDB holds only what is safe on a shared phone: the user's name and role, their saved plan, booking drafts, and
 * references to payments whose outcome is still unknown. Never balances, passes or payment tokens.
 */
interface Pending { orderId: string; key: string; amountPaise: number; at: number }
interface Schema extends DBSchema { kv: { key: string; value: unknown }; drafts: { key: string; value: { id: string; userId: string; savedAt: number; data: Record<string, unknown> } }; pending: { key: string; value: Pending } }
const open = () => openDB<Schema>('festos', 1, { upgrade(d) { d.createObjectStore('kv'); d.createObjectStore('drafts', { keyPath: 'id' }); d.createObjectStore('pending', { keyPath: 'orderId' }); } });
let handle: ReturnType<typeof open> | undefined;
const idb = () => (handle ??= open());
const quiet = async <T>(p: Promise<T>, fallback: T) => { try { return await p; } catch { return fallback; } }; // private browsing may block IndexedDB
export const remember = (k: string, v: unknown) => quiet(idb().then((d) => d.put('kv', v, k)).then(() => undefined), undefined);
export const recall = <T>(k: string) => quiet(idb().then((d) => d.get('kv', k)) as Promise<T | undefined>, undefined);
export const saveDraft = async (userId: string, id: string, data: Record<string, unknown>) => (await idb()).put('drafts', { id, userId, data, savedAt: Date.now() });
export const drafts = async (userId: string) => (await quiet(idb().then((d) => d.getAll('drafts')), [])).filter((x) => x.userId === userId).sort((a, b) => b.savedAt - a.savedAt);
export const dropDraft = async (id: string) => (await idb()).delete('drafts', id);
export const trackPending = (p: Pending) => quiet(idb().then((d) => d.put('pending', p)).then(() => undefined), undefined);
export const settlePending = (orderId: string) => quiet(idb().then((d) => d.delete('pending', orderId)), undefined);
export const pendingPayments = () => quiet(idb().then((d) => d.getAll('pending')), [] as Pending[]);
/** Called on sign-out: removes everything tied to the person. */
export const clearPersonal = () => quiet(idb().then(async (d) => { await Promise.all([d.clear('kv'), d.clear('drafts'), d.clear('pending')]); }), undefined);
