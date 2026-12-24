import { useQueryClient } from '@tanstack/react-query';
import { can, type Power, type Role } from '@festos/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, festivalOverride, NetworkError, setCsrf, setFestivalOverride } from './api';
import { setTimezone } from './format';
import { clearPersonal, recall, remember } from './offline';
import type { User } from './types';

interface Auth { user: User | null; csrfToken: string }
interface Session { user: User | null; ready: boolean; offline: boolean; accept: (a: Auth) => void; signOut: () => Promise<void>; refresh: () => Promise<void>; switchFestival: (id: string | null) => Promise<void> }
const Ctx = createContext<Session>(null!);
export const useSession = () => useContext(Ctx);
export const useUser = () => useContext(Ctx).user!;
export const HOME: Record<Role, string> = { attendee: '/app', club: '/club', vendor: '/vendor', admin: '/admin', su_president: '/admin', su_gensec: '/admin', su_cultsec: '/admin', security: '/security', guest: '/guest' };
/** What each festival office page needs. The menu, the links and the page guard all read this; the server checks again. */
const PAGE: Record<string, Power> = { fest: 'fest', scanner: 'fest', guests: 'programme', bookings: 'bookings', calendar: 'bookings', venues: 'venues', finance: 'money', vendors: 'money', incidents: 'incidents', announcements: 'announce', users: 'system', security: 'system', audit: 'system', settings: 'system', festpulse: 'system', demo: 'system' };
export const canOpen = (role: Role, path: string) => { const p = PAGE[path.replace(/^\/admin\/?/, '').split(/[/?]/)[0]]; return !p || can(role, p); };

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null); const [ready, setReady] = useState(false); const [offline, setOffline] = useState(false);
  const qc = useQueryClient();
  const accept = useCallback((a: Auth) => { setCsrf(a.csrfToken); if (a.user) { setTimezone(a.user.festival.timezone); void remember('user', a.user); } setUser(a.user); setOffline(false); }, []);
  const refresh = useCallback(async () => {
    try {
      let me = await api.get<Auth | null>('/auth/me');
      if (!me && festivalOverride()) { setFestivalOverride(null); me = await api.get<Auth | null>('/auth/me'); } // the simulation was reset
      if (me) accept(me); else { setUser(null); void clearPersonal(); }
    } catch (e) {
      if (!(e instanceof NetworkError)) throw e;
      const saved = await recall<User>('user'); if (saved) { setTimezone(saved.festival.timezone); setUser((u) => u ?? saved); setOffline(true); }
    } finally { setReady(true); }
  }, [accept]);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    const out = () => { if (festivalOverride()) { setFestivalOverride(null); void refresh(); } else { setUser(null); qc.clear(); void clearPersonal(); } }; const back = () => void refresh();
    window.addEventListener('festos:signed-out', out); window.addEventListener('online', back);
    return () => { window.removeEventListener('festos:signed-out', out); window.removeEventListener('online', back); };
  }, [qc, refresh]);
  const signOut = useCallback(async () => { try { await api.post('/auth/logout'); } finally { setFestivalOverride(null); setUser(null); qc.clear(); await clearPersonal(); } }, [qc]);
  const switchFestival = useCallback(async (id: string | null) => { setFestivalOverride(id); await refresh(); qc.clear(); window.dispatchEvent(new Event('festos:festival')); }, [qc, refresh]);
  const value = useMemo(() => ({ user, ready, offline, accept, signOut, refresh, switchFestival }), [user, ready, offline, accept, signOut, refresh, switchFestival]);
  return <Ctx value={value}>{children}</Ctx>;
}
