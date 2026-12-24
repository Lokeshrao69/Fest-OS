export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) { super(message); }
}
/** The request may or may not have reached the server. Callers must treat the outcome as unknown, not as failed. */
export class NetworkError extends Error { constructor() { super('No connection to FestOS. Check your network and try again.'); } }

let csrf = '';
export const setCsrf = (t: string) => { csrf = t; };
/** Administrators can switch their whole workspace to a simulation festival. The server re-checks membership. */
const KEY = 'festos-festival';
export const festivalOverride = () => sessionStorage.getItem(KEY);
export const setFestivalOverride = (id: string | null) => { if (id) sessionStorage.setItem(KEY, id); else sessionStorage.removeItem(KEY); };

/** Age of the last response the service worker served from cache, for the "stale data" indicator. */
export let lastSync = Date.now();
export let servedFromCache = false;
const ORIGIN = import.meta.env.VITE_API_ORIGIN ?? '';

async function send<T>(method: string, path: string, body?: unknown, opts: { key?: string; dropResponse?: boolean } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${ORIGIN}/api/v1${path}`, {
      method, credentials: 'include', signal: AbortSignal.timeout(20_000),
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(csrf && method !== 'GET' ? { 'x-csrf-token': csrf } : {}), ...(festivalOverride() ? { 'x-festival-id': festivalOverride()! } : {}), ...(opts.key ? { 'idempotency-key': opts.key } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch { throw new NetworkError(); }
  // Demo aid: the server really processed this request; we discard its answer exactly as a dropped connection would.
  if (opts.dropResponse) { await res.arrayBuffer().catch(() => {}); throw new NetworkError(); }
  const cachedAt = Number(res.headers.get('x-cached-at'));
  servedFromCache = cachedAt > 0; lastSync = cachedAt || Date.now();
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    // A proxy answering for a dead API is a connectivity problem, not an application error.
    if (!json?.error && res.status >= 500) throw new NetworkError();
    if (res.status === 401 && path !== '/auth/login') window.dispatchEvent(new Event('festos:signed-out'));
    throw new ApiError(res.status, json?.error?.code ?? 'UNKNOWN', json?.error?.message ?? 'Something went wrong', json?.error?.details);
  }
  return json?.data as T;
}
export const api = {
  get: <T>(p: string) => send<T>('GET', p),
  post: <T>(p: string, b: unknown = {}, o?: { key?: string; dropResponse?: boolean }) => send<T>('POST', p, b, o),
  put: <T>(p: string, b: unknown = {}) => send<T>('PUT', p, b),
  patch: <T>(p: string, b: unknown = {}) => send<T>('PATCH', p, b),
  del: <T>(p: string) => send<T>('DELETE', p),
};
export const newKey = () => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
export const messageOf = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
export async function download(path: string, name: string) {
  const r = await fetch(`${ORIGIN}/api/v1${path}`, { credentials: 'include', headers: festivalOverride() ? { 'x-festival-id': festivalOverride()! } : {} });
  if (!r.ok) throw new Error('The export could not be created');
  const url = URL.createObjectURL(await r.blob()); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url);
}
