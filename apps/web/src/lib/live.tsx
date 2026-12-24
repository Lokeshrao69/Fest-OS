import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { io } from 'socket.io-client';
import { festivalOverride, lastSync, servedFromCache } from './api';
import { time } from './format';
import { useSession } from './session';

/** Which cached queries each server hint makes out of date. The socket never carries the data itself. */
const TOPICS: Record<string, string[]> = {
  bookings: ['bookings', 'booking', 'schedule', 'overview', 'analytics'], venues: ['tracker', 'venues', 'overview', 'map', 'events', 'checkpoints'], events: ['events', 'itinerary', 'overview'], wallet: ['wallet'],
  payments: ['wallet', 'payreq', 'orders', 'order', 'stall', 'sales'], orders: ['orders', 'order', 'payreq'], overview: ['overview', 'analytics', 'ledger', 'reconciliation', 'vendors'], security: ['security', 'overview'],
  refunds: ['refunds', 'orders', 'overview', 'stall'], guests: ['guests', 'overview', 'passes'], passes: ['pass', 'passes', 'guest', 'tracker'], scans: ['tracker', 'passes', 'guests', 'scans', 'checkpoints', 'overview', 'security', 'analytics'], occupancy: ['map', 'venues', 'events', 'checkpoints'],
  stalls: ['map', 'stalls', 'stall', 'vendors', 'overview'], notifications: ['notifications', 'announcements'], incidents: ['incidents', 'overview'], checkpoints: ['checkpoints'], festival: ['map'], bst: ['bst'], simulation: ['simulation'],
};
export type Link = 'connected' | 'reconnecting' | 'offline';
const Ctx = createContext<Link>('reconnecting');
export const useLink = () => useContext(Ctx);

export function LiveProvider({ children }: { children: ReactNode }) {
  const { user } = useSession(); const qc = useQueryClient();
  const [socketUp, setUp] = useState(false); const [online, setOnline] = useState(navigator.onLine); const [scope, setScope] = useState(0); const uid = user?.id;
  useEffect(() => { const on = () => setOnline(true); const off = () => setOnline(false); const sw = () => setScope((n) => n + 1); window.addEventListener('online', on); window.addEventListener('offline', off); window.addEventListener('festos:festival', sw); return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); window.removeEventListener('festos:festival', sw); }; }, []);
  useEffect(() => {
    if (!uid) return;
    const s = io(import.meta.env.VITE_API_ORIGIN ?? '/', { withCredentials: true, transports: ['websocket', 'polling'], auth: { festivalId: festivalOverride() } });
    const dirty = new Set<string>(); let timer: ReturnType<typeof setTimeout> | undefined; let first = true;
    // Bursts are merged: at most two refetch rounds a second however busy the festival is.
    const flush = () => { timer = undefined; const keys = [...dirty]; dirty.clear(); for (const k of keys) void qc.invalidateQueries({ queryKey: [k] }); };
    s.on('change', (m: { topic: string }) => { (TOPICS[m.topic] ?? []).forEach((k) => dirty.add(k)); timer ??= setTimeout(flush, 500); });
    // Hints sent while disconnected are gone, so a reconnect refetches everything on screen.
    s.on('connect', () => { setUp(true); if (!first) void qc.invalidateQueries(); first = false; }); s.on('disconnect', () => setUp(false));
    return () => { clearTimeout(timer); s.close(); setUp(false); };
  }, [uid, qc, scope]);
  return <Ctx value={!online ? 'offline' : socketUp ? 'connected' : 'reconnecting'}>{children}</Ctx>;
}
const LOOK = { connected: ['bg-good-fill', 'Connected'], reconnecting: ['bg-warn-fill animate-live', 'Reconnecting'], offline: ['bg-bad-fill', 'Offline'] } as const;
export function ConnectionStatus({ compact }: { compact?: boolean }) {
  const link = useLink(); const busy = useIsFetching() > 0; const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 5000); return () => clearInterval(t); }, []);
  const stale = link !== 'connected' && (servedFromCache || Date.now() - lastSync > 15_000);
  const text = link === 'connected' ? (busy ? 'Synchronising' : 'Connected') : stale ? `${LOOK[link][1]}, data from ${time(lastSync)}` : LOOK[link][1];
  return <span role="status" title={text} className="inline-flex items-center gap-2 text-[13px] whitespace-nowrap"><span className={`size-2 rounded-full ${LOOK[link][0]}`} /><span className={compact && link === 'connected' ? 'sr-only' : ''}>{text}</span></span>;
}
