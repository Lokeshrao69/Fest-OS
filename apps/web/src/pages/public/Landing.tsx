import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router';
import { Poster, Wordmark } from '@/components/brand';
import { CampusMap } from '@/components/CampusMap';
import { EventRow, isLive, isOver, useMap } from '@/components/events';
import { buttonClass } from '@/components/ui';
import { api } from '@/lib/api';
import { dayLong, range } from '@/lib/format';
import { HOME, useSession } from '@/lib/session';
import type { FestEvent, Festival } from '@/lib/types';

const DOES = [
  ['Book venues without clashes', 'Clubs request a slot, the festival office approves it, and the database refuses any second booking that overlaps. If a slot is gone, FestOS suggests the next best room.'],
  ['Pay by QR, once', 'Attendees approve the exact amount for one stall. The code works a single time and expires within a minute. Demo money only.'],
  ['Know who is inside', 'Every pass is checked at the gate and the door. Occupancy comes from real entry and exit scans, so a full hall stops admitting people.'],
];
export function Landing() {
  const { user } = useSession(); const fest = useQuery({ queryKey: ['public', 'festival'], queryFn: () => api.get<Festival>('/public/festival') }).data;
  const events = useQuery({ queryKey: ['events', 'public'], queryFn: () => api.get<FestEvent[]>('/public/events') }).data ?? []; const map = useMap().data;
  const next = events.filter((e) => !isOver(e) && e.status === 'scheduled'); const hero = next.find((e) => e.featured && !isLive(e)) ?? next[0];
  return <div className="min-h-dvh">
    <header className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6"><Wordmark /><nav className="flex items-center gap-1 sm:gap-2"><Link to="/schedule" className={buttonClass('quiet', 'sm')}>Schedule</Link><Link to={user ? HOME[user.role] : '/login'} className={buttonClass('plain', 'sm')}>{user ? 'Open FestOS' : 'Sign in'}</Link></nav></header>
    <main>
      <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 pt-8 pb-14 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:pt-14">
        <div><h1 className="text-[clamp(2.5rem,6.5vw,4.5rem)] leading-[0.98]">One campus.<br />One fest.<br />One operating system.</h1><p className="mt-5 max-w-[48ch] text-lg text-ink-2">FestOS runs {fest?.name ?? 'your festival'} from the first venue request to the final reconciliation: bookings, payments, guests, gates and crowds, all working from the same live record.</p>
          <div className="mt-7 flex flex-wrap gap-3">{user ? <Link to={HOME[user.role]} className={buttonClass('primary', 'lg')}>Open FestOS<ArrowRight className="size-5" /></Link> : <><Link to="/register" className={buttonClass('primary', 'lg')}>Get your pass</Link><Link to="/login" className={buttonClass('plain', 'lg')}>Try a demo role</Link></>}</div></div>
        {hero && <Link to={user?.role === 'attendee' ? `/app/events/${hero.id}` : '/schedule'} className="group relative block overflow-hidden rounded-2xl bg-night text-[#f7f3ea]"><Poster id={hero.id} category={hero.category} className="aspect-[5/4] w-full sm:aspect-[4/3]" /><div className="border-t-2 border-dashed border-white/30 p-5"><p className="text-white/75">{dayLong(hero.startTime)}, {range(hero.startTime, hero.endTime)}</p><p className="mt-1 font-display text-2xl font-bold group-hover:underline">{hero.title}</p><p className="mt-1 text-white/75">{hero.venue}</p></div></Link>}
      </section>
      <section className="border-y border-line bg-surface"><div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 sm:px-6 md:grid-cols-3">{DOES.map(([t, b]) => <div key={t}><h2 className="font-display text-xl font-bold">{t}</h2><p className="mt-2 text-ink-2">{b}</p></div>)}</div></section>
      <section className="mx-auto grid max-w-6xl gap-8 px-4 py-14 sm:px-6 lg:grid-cols-[1.35fr_1fr]"><div><h2 className="mb-3 font-display text-2xl font-bold">The campus right now</h2>{map && <CampusMap venues={map.venues} stalls={map.stalls} amber={fest?.amberPct ?? 75} red={fest?.redPct ?? 90} />}</div><div><h2 className="mb-3 font-display text-2xl font-bold">On now and next</h2><div className="space-y-3">{next.slice(0, 4).map((e) => <EventRow key={e.id} e={e} />)}</div><Link to="/schedule" className={buttonClass('quiet') + ' mt-3'}>Full schedule<ArrowRight className="size-4" /></Link></div></section>
    </main>
    <footer className="border-t border-line px-4 py-8 text-center text-sm text-ink-2">Prototype for a campus hackathon. All people, places and payments shown are fictional.</footer>
  </div>;
}
