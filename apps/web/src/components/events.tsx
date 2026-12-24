import { useQuery, useQueryClient } from '@tanstack/react-query';
import { INTERESTS, LEVEL_LABEL, occupancyLevel, type Interest } from '@festos/shared';
import { Heart, MapPin } from 'lucide-react';
import { Link } from 'react-router';
import { api, NetworkError } from '@/lib/api';
import { dayKey, range, time } from '@/lib/format';
import { useSession } from '@/lib/session';
import type { FestEvent, MapVenue, Stall } from '@/lib/types';
import { BstTime } from './bst';
import { Poster } from './brand';
import { attempt, clsx, IconButton, Tag } from './ui';

/** Falls back to the public schedule, which the service worker keeps, when the signed-in endpoint is unreachable. */
export const useEvents = () => useQuery({ queryKey: ['events'], queryFn: async () => { try { return await api.get<FestEvent[]>('/events'); } catch (e) { if (e instanceof NetworkError) return api.get<FestEvent[]>('/public/events'); throw e; } }, refetchInterval: 60_000 });
export const useMap = () => { const { user } = useSession(); const simulated = user?.festival.kind === 'simulation'; return useQuery({ queryKey: ['map', simulated], queryFn: async () => simulated ? { venues: (await api.get<MapVenue[]>('/venues')).filter((v) => v.mapNode), stalls: await api.get<Stall[]>('/vendors/stalls') } : api.get<{ venues: MapVenue[]; stalls: Stall[] }>('/public/map'), refetchInterval: 30_000 }); };
export const isLive = (e: FestEvent) => e.status === 'scheduled' && +new Date(e.startTime) <= Date.now() && +new Date(e.endTime) > Date.now();
export const isOver = (e: FestEvent) => +new Date(e.endTime) <= Date.now();
export function Crowd({ e }: { e: Pick<FestEvent, 'zone' | 'occupancy' | 'venueCapacity' | 'admissionsPaused'> }) {
  const { user } = useSession(); const l = occupancyLevel(e.occupancy, e.venueCapacity, user?.festival.amberPct ?? 75, user?.festival.redPct ?? 90);
  if (!e.zone) return null; // Nobody is scanned there, so there is no count to show.
  return e.admissionsPaused ? <Tag tone="bad">Entry paused</Tag> : <Tag tone={{ normal: 'good', amber: 'warn', red: 'bad' }[l]}>{LEVEL_LABEL[l]}, {Math.round((e.occupancy / e.venueCapacity) * 100)}%</Tag>;
}
export function useToggle() {
  const qc = useQueryClient();
  return (e: FestEvent, what: 'favourite' | 'plan' | 'register', on: boolean) => attempt(async () => {
    const path = `/events/${e.id}/${what}`; if (!on) await api.del(path); else if (what === 'register') await api.post(path); else await api.put(path);
    await Promise.all([qc.invalidateQueries({ queryKey: ['events'] }), qc.invalidateQueries({ queryKey: ['itinerary'] })]);
  });
}
/** A ticket stub: time on the torn-off edge, event on the body. */
export function EventRow({ e, to, trailing, note }: { e: FestEvent; to?: string; trailing?: React.ReactNode; note?: React.ReactNode }) {
  const live = isLive(e); const off = e.status === 'cancelled';
  return <article className={clsx('relative flex overflow-hidden rounded-xl border border-line bg-surface')}>
    <div className="relative w-[5.5rem] shrink-0 sm:w-28"><Poster id={e.id} category={e.category} className={clsx('absolute inset-0 size-full', (off || isOver(e)) && 'opacity-45 grayscale')} /><div className="absolute inset-y-0 -right-[7px] w-3.5 bg-[radial-gradient(circle_4px_at_center,var(--surface)_98%,transparent)] bg-[length:14px_14px]" /></div>
    <div className="min-w-0 flex-1 py-3 pr-2 pl-4"><p className="num flex flex-wrap items-center gap-x-2 text-sm text-ink-2">{live ? <span className="font-semibold text-good">On now, until {time(e.endTime)}</span> : off ? <span className="font-semibold text-bad">Cancelled</span> : <>{range(e.startTime, e.endTime)}{isOver(e) && ', finished'}</>}<BstTime e={e} /></p>
      <h3 className="mt-0.5 leading-snug font-semibold">{to ? <Link to={to} className="after:absolute after:inset-0 hover:underline">{e.title}</Link> : e.title}</h3>
      <p className="mt-1 flex items-center gap-1 text-sm text-ink-2"><MapPin className="size-3.5 shrink-0" />{e.venue}</p>{note && <div className="mt-1.5 text-sm text-ink-2">{note}</div>}</div>
    {trailing && <div className="relative z-10 flex items-center pr-1">{trailing}</div>}
  </article>;
}
export function FavButton({ e }: { e: FestEvent }) { const toggle = useToggle(); return <IconButton label={e.favourite ? `Remove ${e.title} from favourites` : `Add ${e.title} to favourites`} aria-pressed={!!e.favourite} onClick={() => void toggle(e, 'favourite', !e.favourite)}><Heart className={clsx('size-5', e.favourite && 'fill-bad-fill text-bad-fill')} /></IconButton>; }
export function groupDays(events: FestEvent[]) { const m = new Map<string, FestEvent[]>(); for (const e of events) { const k = dayKey(e.startTime); m.set(k, [...(m.get(k) ?? []), e]); } return [...m]; }
export const CategoryFilter = ({ value, onChange }: { value: Interest | ''; onChange: (v: Interest | '') => void }) => <div role="group" aria-label="Filter by category" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">{(['', ...INTERESTS] as const).map((c) => <button key={c} type="button" aria-pressed={value === c} onClick={() => onChange(c)} className={clsx('h-10 shrink-0 rounded-lg border px-3.5 text-[15px] font-medium', value === c ? 'border-ink bg-ink text-paper' : 'border-line-strong bg-surface text-ink-2 hover:text-ink')}>{c || 'All'}</button>)}</div>;
