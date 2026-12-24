import type { Role } from '@festos/shared';
import { lazy, Suspense, useEffect, type ComponentType, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { Skeleton } from './components/ui';
import { canOpen, HOME, useSession } from './lib/session';
import { Landing } from './pages/public/Landing';
import { Login } from './pages/public/Login';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const page = <K extends string>(load: () => Promise<Record<K, ComponentType<any>>>, name: K) => lazy(() => load().then((m) => ({ default: m[name] })));
const pub = () => import('./pages/public/Misc'); const att = () => import('./pages/attendee'); const club = () => import('./pages/club'); const ven = () => import('./pages/vendor'); const sec = () => import('./pages/security'); const common = () => import('./pages/common'); const lay = () => import('./layouts');
const [Register, Schedule, Invite, Reset, Missing] = [page(pub, 'Register'), page(pub, 'Schedule'), page(pub, 'Invite'), page(pub, 'Reset'), page(pub, 'Missing')];
const [AttendeeLayout, WorkLayout] = [page(lay, 'AttendeeLayout'), page(lay, 'WorkLayout')];
const [Notifications, Incidents, MapPage] = [page(common, 'Notifications'), page(common, 'Incidents'), page(common, 'MapPage')];
const A = { Home: page(att, 'Home'), Explore: page(att, 'Explore'), EventPage: page(att, 'EventPage'), Plan: page(att, 'Plan'), Profile: page(att, 'Profile') };
const wal = () => import('./pages/attendee/wallet'); const W = { Wallet: page(wal, 'Wallet'), Pay: page(wal, 'Pay'), PassPage: page(wal, 'PassPage'), StallMenu: page(() => import('./pages/attendee/stall'), 'StallMenu') };
const C = { Overview: page(club, 'Overview'), Calendar: page(club, 'Calendar'), Bookings: page(club, 'Bookings'), BookingForm: page(club, 'BookingForm'), BookingView: page(club, 'BookingView'), Events: page(club, 'Events') };
const Guests = page(() => import('./pages/club/Guests'), 'Guests');
const V = { Pos: page(ven, 'Pos'), Payments: page(ven, 'Payments'), Sales: page(ven, 'Sales'), Menu: page(ven, 'Menu'), Stall: page(ven, 'Stall') };
const S = { Scan: page(sec, 'Scan'), Recent: page(sec, 'Recent'), Occupancy: page(sec, 'Occupancy') };
const cmd = () => import('./pages/admin/Command'); const adm = () => import('./pages/admin/manage'); const fin = () => import('./pages/admin/finance'); const secu = () => import('./pages/admin/security'); const sim = () => import('./pages/admin/FestPulse');
const D = { Command: page(cmd, 'Command'), Venues: page(adm, 'Venues'), Users: page(adm, 'Users'), Vendors: page(adm, 'Vendors'), Announcements: page(adm, 'Announcements'), Settings: page(adm, 'Settings'), Fest: page(() => import('./pages/admin/Fest'), 'Fest'), Finance: page(fin, 'Finance'), Security: page(secu, 'Security'), Audit: page(secu, 'Audit'), FestPulse: page(sim, 'FestPulse'), DemoGuide: page(sim, 'DemoGuide') };
const GuestHome = page(() => import('./pages/guest'), 'GuestHome');

function Guard({ role, children }: { role: Role; children: ReactNode }) {
  const { user, ready } = useSession(); const at = useLocation();
  if (!ready) return <div className="mx-auto max-w-3xl p-6"><Skeleton /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: at.pathname }} />;
  if (HOME[user.role] !== HOME[role] || (role === 'admin' && !canOpen(user.role, at.pathname))) return <Navigate to={HOME[user.role]} replace />;
  return children;
}
export function App() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return <Suspense fallback={<div className="mx-auto max-w-3xl p-6"><Skeleton /></div>}><Routes>
    <Route path="/" element={<Landing />} /><Route path="/login" element={<Login />} /><Route path="/register" element={<Register />} /><Route path="/schedule" element={<Schedule />} /><Route path="/invite/:token" element={<Invite />} /><Route path="/reset/:token" element={<Reset />} />
    <Route path="/app" element={<Guard role="attendee"><AttendeeLayout /></Guard>}><Route index element={<A.Home />} /><Route path="events" element={<A.Explore />} /><Route path="events/:id" element={<A.EventPage />} /><Route path="plan" element={<A.Plan />} /><Route path="wallet" element={<W.Wallet />} /><Route path="pay/:code?" element={<W.Pay />} /><Route path="stall/:stall" element={<W.StallMenu />} /><Route path="pass" element={<W.PassPage />} /><Route path="map" element={<MapPage />} /><Route path="notifications" element={<Notifications />} /><Route path="report" element={<Incidents />} /><Route path="profile" element={<A.Profile />} /></Route>
    <Route path="/club" element={<Guard role="club"><WorkLayout /></Guard>}><Route path="pass" element={<W.PassPage />} /><Route index element={<C.Overview />} /><Route path="calendar" element={<C.Calendar />} /><Route path="bookings" element={<C.Bookings />} /><Route path="bookings/new" element={<C.BookingForm />} /><Route path="bookings/:id" element={<C.BookingView />} /><Route path="bookings/:id/edit" element={<C.BookingForm />} /><Route path="events" element={<C.Events />} /><Route path="guests" element={<Guests />} /><Route path="map" element={<MapPage />} /><Route path="report" element={<Incidents />} /><Route path="notifications" element={<Notifications />} /></Route>
    <Route path="/vendor" element={<Guard role="vendor"><WorkLayout /></Guard>}><Route path="pass" element={<W.PassPage />} /><Route index element={<V.Pos />} /><Route path="payments" element={<V.Payments />} /><Route path="sales" element={<V.Sales />} /><Route path="menu" element={<V.Menu />} /><Route path="stall" element={<V.Stall />} /><Route path="report" element={<Incidents />} /><Route path="notifications" element={<Notifications />} /></Route>
    <Route path="/security" element={<Guard role="security"><WorkLayout /></Guard>}><Route path="pass" element={<W.PassPage />} /><Route index element={<S.Scan />} /><Route path="recent" element={<S.Recent />} /><Route path="occupancy" element={<S.Occupancy />} /><Route path="incidents" element={<Incidents />} /><Route path="notifications" element={<Notifications />} /></Route>
    <Route path="/guest" element={<Guard role="guest"><GuestHome /></Guard>} />
    <Route path="/admin" element={<Guard role="admin"><WorkLayout /></Guard>}><Route path="pass" element={<W.PassPage />} /><Route index element={<D.Command />} /><Route path="bookings" element={<C.Bookings />} /><Route path="bookings/:id" element={<C.BookingView />} /><Route path="calendar" element={<C.Calendar />} /><Route path="venues" element={<D.Venues />} /><Route path="map" element={<MapPage />} /><Route path="guests" element={<Guests />} /><Route path="fest" element={<D.Fest />} /><Route path="scanner" element={<S.Scan />} /><Route path="finance" element={<D.Finance />} /><Route path="vendors" element={<D.Vendors />} /><Route path="users" element={<D.Users />} /><Route path="incidents" element={<Incidents />} /><Route path="announcements" element={<D.Announcements />} /><Route path="security" element={<D.Security />} /><Route path="audit" element={<D.Audit />} /><Route path="festpulse" element={<D.FestPulse />} /><Route path="demo" element={<D.DemoGuide />} /><Route path="settings" element={<D.Settings />} /><Route path="notifications" element={<Notifications />} /></Route>
    <Route path="*" element={<Missing />} />
  </Routes></Suspense>;
}
