import { BstBar } from '@/components/bst';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BedDouble, CarFront, LogOut, MapPin, Mic, Phone, PlaneLanding, PlaneTakeoff } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Wordmark } from '@/components/brand';
import { PassCard } from '@/components/pass';
import { attempt, Button, Field, IconButton, Load, Status, Textarea } from '@/components/ui';
import { ThemeToggle } from '@/layouts';
import { api } from '@/lib/api';
import { dateTime, dayLong, range, title } from '@/lib/format';
import { ConnectionStatus } from '@/lib/live';
import { useSession } from '@/lib/session';
import type { GuestView } from '@/lib/types';

export function GuestHome() {
  const { signOut } = useSession(); const go = useNavigate(); const qc = useQueryClient(); const q = useQuery({ queryKey: ['guest'], queryFn: () => api.get<GuestView>('/guests/me') });
  return <><div className="sticky top-0 z-30"><BstBar /></div><div className="mx-auto max-w-3xl px-4 pb-12"><header className="no-print flex h-16 items-center"><Wordmark /><div className="ml-auto flex items-center"><ConnectionStatus compact /><ThemeToggle /><IconButton label="Sign out" onClick={() => void signOut().then(() => go('/login'))}><LogOut className="size-5" /></IconButton></div></header><main className="pt-4"><Load q={q}>{(g) => <GuestPortal g={g} respond={(a, note) => attempt(async () => { await api.post(`/guests/me/${a ? 'accept' : 'decline'}`, { note }); await qc.invalidateQueries({ queryKey: ['guest'] }); })} />}</Load></main></div></>;
}
export function GuestPortal({ g, respond }: { g: GuestView; respond: (accept: boolean, note: string) => Promise<unknown> }) {
  const [note, setNote] = useState(''); const [busy, setBusy] = useState(false); const act = async (a: boolean) => { setBusy(true); await respond(a, note); setBusy(false); }; const first = g.name.replace(/^(Dr|Hon)\.\s/, '').split(' ')[0];
  const steps = ([[g.arrivalAt, PlaneLanding, 'Arrive', g.arrivalDetails], [null, CarFront, 'Transport', g.transport], [null, BedDouble, 'Stay', g.accommodation], [g.reportingAt, MapPin, 'Report', g.reportingPlace], [g.eventStart, Mic, g.event ?? 'Appearance', [g.venue, g.venueLocation].filter(Boolean).join(', ')], [g.departureAt, PlaneTakeoff, 'Depart', g.departureDetails]] as [string | null, typeof Mic, string, string][]).filter(([t, , , d]) => t || d);
  return <><h1 className="text-4xl">{g.invitationStatus === 'invited' ? `${first}, you are invited` : g.invitationStatus === 'accepted' ? `Welcome, ${first}` : `Hello, ${first}`}</h1><p className="mt-2 max-w-[60ch] text-lg text-ink-2">{g.festivalName}, {g.tagline}. {dayLong(g.startsOn)} to {dayLong(g.endsOn)}.</p>
    {g.event && <section className="mt-6 rounded-2xl bg-night p-5 text-[#f7f3ea]"><p className="text-white/75">{title(g.category)}{g.club && `, hosted by ${g.club}`}</p><p className="mt-1 font-display text-2xl font-bold">{g.event}</p>{g.eventStart && <p className="mt-1 text-white/85">{dayLong(g.eventStart)}, {range(g.eventStart, g.eventEnd!)}, {g.venue}</p>}</section>}
    {g.invitationStatus === 'invited' && <section className="mt-6 rounded-2xl border border-line bg-surface p-5"><h2 className="text-lg">Will you join us?</h2><Field label="Message for your coordinator (optional)" className="mt-3"><Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></Field><div className="mt-4 flex flex-wrap gap-3"><Button size="lg" busy={busy} onClick={() => void act(true)}>Accept invitation</Button><Button size="lg" tone="plain" disabled={busy} onClick={() => void act(false)}>Decline</Button></div></section>}
    {['declined', 'cancelled'].includes(g.invitationStatus) && <p className="mt-6 flex items-center gap-3 rounded-xl border border-line bg-surface p-4"><Status value={g.invitationStatus} />{g.invitationStatus === 'declined' ? 'Thank you for letting us know. Contact your coordinator if plans change.' : 'This invitation was withdrawn.'}</p>}
    <div className="mt-8 grid items-start gap-8 md:grid-cols-[1fr_20rem]"><section><h2 className="mb-4 font-display text-xl font-bold">Your itinerary</h2><ol className="relative ml-4 space-y-6 border-l-2 border-line pl-7">{steps.map(([t, I, l, d]) => <li key={l} className="relative"><span className="absolute -left-[45px] grid size-8 place-items-center rounded-full border-2 border-line bg-surface text-accent"><I className="size-4" /></span><p className="font-medium">{l}</p>{t && <p className="num text-ink-2">{dateTime(t)}</p>}{d && <p className="text-ink-2">{d}</p>}</li>)}</ol>
      {(g.coordinatorName || g.coordinatorPhone) && <Card><p className="text-sm text-ink-3">Your coordinator</p><p className="font-medium">{g.coordinatorName}</p><a href={`tel:${g.coordinatorPhone.replaceAll(' ', '')}`} className="mt-1 inline-flex items-center gap-2 text-accent"><Phone className="size-4" />{g.coordinatorPhone}</a></Card>}{g.specialRequirements && <Card><p className="text-sm text-ink-3">We have noted</p><p>{g.specialRequirements}</p></Card>}</section>{g.pass && <PassCard pass={g.pass} />}</div></>;
}
const Card = ({ children }: { children: ReactNode }) => <div className="mt-6 rounded-xl border border-line bg-surface p-4">{children}</div>;
