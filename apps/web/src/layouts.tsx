import { useQuery } from '@tanstack/react-query';
import { ROLE_LABEL, type Role } from '@festos/shared';
import { Activity, BadgeCheck, Bell, BookOpenCheck, CalendarDays, CalendarRange, ChartColumn, ClipboardList, Compass, FlaskConical, Gauge, History, House, Landmark, LogOut, Map, Megaphone, Menu as MenuIcon, Moon, ScanLine, Settings, ShieldCheck, Siren, Store, Sun, Ticket, UserRound, Users, UtensilsCrossed, WalletCards, X, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { BstBar } from './components/bst';
import { Mark, Wordmark } from './components/brand';
import { clsx, IconButton } from './components/ui';
import { api } from './lib/api';
import { ConnectionStatus, useLink } from './lib/live';
import { canOpen, HOME, useSession, useUser } from './lib/session';

export function ThemeToggle() {
  const [dark, setDark] = useState(document.documentElement.dataset.theme === 'dark');
  return <IconButton label={dark ? 'Use light theme' : 'Use dark theme'} onClick={() => { const t = dark ? 'light' : 'dark'; document.documentElement.dataset.theme = t; localStorage.setItem('festos-theme', t); setDark(!dark); }}>{dark ? <Sun className="size-5" /> : <Moon className="size-5" />}</IconButton>;
}
export const useUnread = () => useQuery({ queryKey: ['notifications', 'count'], queryFn: () => api.get<{ unread: number }>('/notifications?limit=1'), refetchInterval: 60_000 }).data?.unread ?? 0;
function BellLink({ to }: { to: string }) { const n = useUnread(); return <Link to={to} aria-label={n ? `Notifications, ${n} unread` : 'Notifications'} className="relative inline-grid size-11 place-items-center rounded-lg text-ink-2 hover:bg-sunken hover:text-ink"><Bell className="size-5" />{n > 0 && <span className="num absolute top-1 right-1 min-w-5 rounded-full bg-bad-fill px-1 text-center text-xs font-semibold text-white">{n > 99 ? '99+' : n}</span>}</Link>; }
const Skip = () => <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-accent-fill focus:px-4 focus:py-2 focus:text-white">Skip to content</a>;

const TABS: [string, string, LucideIcon][] = [['/app', 'Home', House], ['/app/events', 'Explore', Compass], ['/app/wallet', 'Wallet', WalletCards], ['/app/pass', 'Pass', Ticket], ['/app/profile', 'Profile', UserRound]];
export function AttendeeLayout() {
  const link = useLink();
  return <div className="mx-auto min-h-dvh max-w-5xl pb-24 md:pb-10"><Skip />
    <div className="sticky top-0 z-30"><BstBar /><header className="no-print flex h-16 items-center gap-2 border-b border-line bg-paper px-4"><Link to="/app" aria-label="FestOS home"><Wordmark /></Link>
      <nav aria-label="Main" className="ml-6 hidden gap-1 md:flex">{TABS.map(([to, l]) => <NavLink key={to} to={to} end={to === '/app'} className={({ isActive }) => clsx('rounded-lg px-3 py-2 font-medium', isActive ? 'bg-accent-soft text-accent' : 'text-ink-2 hover:text-ink')}>{l}</NavLink>)}</nav>
      <div className="ml-auto flex items-center"><ConnectionStatus compact /><ThemeToggle /><BellLink to="/app/notifications" /></div></header></div>
    {link === 'offline' && <p role="status" className="bg-warn-soft px-4 py-2 text-sm text-warn">You are offline. The schedule, map and your saved plan still work. Payments need a connection.</p>}
    <main id="main" className="px-4 pt-5"><Outlet /></main>
    <nav aria-label="Main" className="no-print fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden">{TABS.map(([to, l, I]) => <NavLink key={to} to={to} end={to === '/app'} className={({ isActive }) => clsx('flex h-16 flex-col items-center justify-center gap-1 text-[13px] font-medium', isActive ? 'text-accent' : 'text-ink-3')}><I className="size-[22px]" />{l}</NavLink>)}</nav>
  </div>;
}

type Nav = [string, string, LucideIcon][];
const NAV: Partial<Record<Role, { label?: string; items: Nav }[]>> = {
  club: [{ items: [['', 'Overview', House], ['calendar', 'Venue calendar', CalendarRange], ['bookings', 'Bookings', ClipboardList], ['events', 'Events', CalendarDays], ['guests', 'Guests', Users], ['map', 'Campus map', Map], ['pass', 'My pass', Ticket], ['report', 'Report an issue', Siren]] }],
  vendor: [{ items: [['', 'Sell', Store], ['payments', 'Payments', WalletCards], ['sales', 'Sales', ChartColumn], ['menu', 'Menu', UtensilsCrossed], ['stall', 'Stall', Settings], ['pass', 'My pass', Ticket], ['report', 'Report an issue', Siren]] }],
  security: [{ items: [['', 'Scan', ScanLine], ['recent', 'Recent scans', History], ['occupancy', 'Occupancy', Gauge], ['incidents', 'Incidents', Siren], ['pass', 'My pass', Ticket]] }],
  admin: [
    { label: 'Live', items: [['', 'Command centre', Gauge], ['map', 'Campus map', Map], ['incidents', 'Incidents', Siren], ['announcements', 'Announcements', Megaphone]] },
    { label: 'Fest', items: [['fest', 'Fest', BadgeCheck], ['scanner', 'Scanner', ScanLine], ['guests', 'Guests', Users], ['pass', 'My pass', Ticket]] },
    { label: 'Programme', items: [['bookings', 'Booking requests', ClipboardList], ['calendar', 'Calendar', CalendarRange], ['venues', 'Venues', Landmark]] },
    { label: 'Money', items: [['finance', 'Finance', WalletCards], ['vendors', 'Stalls', Store]] },
    { label: 'Control', items: [['users', 'People and roles', UserRound], ['security', 'Security', ShieldCheck], ['audit', 'Audit log', BookOpenCheck], ['settings', 'Settings', Settings]] },
    { label: 'Demonstration', items: [['festpulse', 'FestPulse', Activity], ['demo', 'Demo guide', FlaskConical]] },
  ],
};
/** The festival office shares one menu. Each role sees only the pages it can open. */
const navFor = (role: Role) => (NAV[role] ?? NAV.admin!).map((g) => ({ ...g, items: g.items.filter(([to]) => HOME[role] !== '/admin' || canOpen(role, to)) })).filter((g) => g.items.length);
export function WorkLayout() {
  const user = useUser(); const { signOut, switchFestival } = useSession(); const go = useNavigate(); const at = useLocation(); const [open, setOpen] = useState(false); const base = HOME[user.role];
  useEffect(() => setOpen(false), [at.pathname]);
  const who = user.clubs?.[0]?.name ?? user.vendors?.[0]?.name ?? user.fullName; const simulated = user.festival.kind === 'simulation';
  const side = <><div className="flex h-16 items-center justify-between px-4"><Link to={base}><Wordmark /></Link><IconButton label="Close menu" className="text-white/80 hover:bg-white/10 hover:text-white lg:hidden" onClick={() => setOpen(false)}><X className="size-5" /></IconButton></div>
    <div className="px-4 pb-3"><p className="truncate font-medium">{who}</p><p className="text-sm text-white/65">{ROLE_LABEL[user.role]}, {user.festival.name}</p></div>
    <nav aria-label="Main" className="flex-1 overflow-y-auto px-2 pb-4">{navFor(user.role).map((g, i) => <div key={i} className="mb-3">{g.label && <p className="px-3 pt-2 pb-1 text-[13px] text-white/60">{g.label}</p>}{g.items.map(([to, l, I]) => <NavLink key={to} to={to ? `${base}/${to}` : base} end={!to} className={({ isActive }) => clsx('flex h-10 items-center gap-3 rounded-lg px-3 text-[15px]', isActive ? 'bg-white font-medium text-[#14162e]' : 'text-white/85 hover:bg-white/10')}><I className="size-[18px]" />{l}</NavLink>)}</div>)}</nav>
    <button className="m-2 flex h-11 items-center gap-3 rounded-lg px-3 text-white/85 hover:bg-white/10" onClick={() => void signOut().then(() => go('/login'))}><LogOut className="size-[18px]" />Sign out</button></>;
  return <div className="min-h-dvh lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)]"><Skip />
    <aside className="no-print sticky top-0 hidden h-dvh flex-col bg-night text-[#f7f3ea] lg:flex">{side}</aside>
    {open && <div className="fixed inset-0 z-40 lg:hidden"><button aria-label="Close menu" className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} /><aside className="relative flex h-full w-72 flex-col bg-night text-[#f7f3ea]">{side}</aside></div>}
    <div className="min-w-0">
      <div className="sticky top-0 z-30"><BstBar />{simulated && <div role="status" className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 bg-warn-fill px-4 py-2 font-medium text-[#14162e]"><span className="animate-live size-2.5 rounded-full bg-[#14162e]" />SIMULATION MODE. Everything here is generated data.<button className="underline underline-offset-4" onClick={() => void switchFestival(null).then(() => go('/admin/festpulse'))}>Return to {user.festival.kind === 'simulation' ? 'the festival' : user.festival.name}</button></div>}</div>
      <header className="no-print flex h-14 items-center gap-1 border-b border-line px-3 lg:px-6"><IconButton label="Open menu" className="lg:hidden" onClick={() => setOpen(true)}><MenuIcon className="size-5" /></IconButton><span className="lg:hidden"><Mark size={24} /></span><div className="ml-auto flex items-center gap-1"><ConnectionStatus /><ThemeToggle /><BellLink to={`${base}/notifications`} /></div></header>
      <main id="main" className="mx-auto max-w-[96rem] px-4 py-5 lg:px-6"><Outlet /></main>
    </div></div>;
}
