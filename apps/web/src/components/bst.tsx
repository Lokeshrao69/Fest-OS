import { can } from '@festos/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { ago, time } from '@/lib/format';
import { useSession } from '@/lib/session';
import type { FestEvent } from '@/lib/types';
import { attempt, Button, clsx, Field, Input, Modal } from './ui';

interface Bst { minutes: number | null; setAt: string | null; setBy: string | null; next: { id: string; title: string; startTime: string; expectedAt: string } | null }
const useBst = () => { const { user } = useSession(); return useQuery({ queryKey: ['bst'], queryFn: () => api.get<Bst>('/bst'), enabled: !!user, refetchInterval: 60_000 }).data; };
const late = (m: number) => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;

/** Sits above every signed-in screen. The festival office and Club Presidents can change it. */
export function BstBar() {
  const { user } = useSession(); const b = useBst(); const [open, setOpen] = useState(false); if (!user || !b) return null;
  const m = b.minutes; const edit = can(user.role, 'bst');
  return <section aria-label="BST" className={clsx('no-print flex min-h-10 items-center gap-x-3 px-4 py-1.5 text-sm', m ? 'bg-warn-fill text-[#14162e]' : 'bg-sunken text-ink')}>
    <Clock className="size-4 shrink-0" aria-hidden /><p className="num shrink-0 text-base font-bold" data-testid="bst">BST {m ? `+${late(m)}` : m === 0 ? 'on time' : 'not set'}</p>
    <p className="min-w-0 flex-1 truncate">{b.next && m ? <>Next about <b className="num font-semibold">{time(b.next.expectedAt)}</b>: {b.next.title}<span className="hidden sm:inline"> (listed for {time(b.next.startTime)})</span></> : m !== null && b.setAt && `Updated ${ago(b.setAt)}`}</p>
    {b.setBy && b.next && <span className="hidden shrink-0 lg:inline">{b.setBy}, {ago(b.setAt!)}</span>}
    {edit && <button type="button" onClick={() => setOpen(true)} className="shrink-0 rounded-md border border-current px-2.5 py-1 font-medium">Set BST</button>}
    {open && <BstForm now={m ?? 0} onClose={() => setOpen(false)} />}</section>;
}
function BstForm({ now, onClose }: { now: number; onClose: () => void }) {
  const qc = useQueryClient(); const [v, setV] = useState(String(now)); const [busy, setBusy] = useState(false);
  return <Modal open onClose={onClose} title="Set BST" description="How late are the concerts running? Everyone sees this at the top of their screen."><form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); setBusy(true); const ok = await attempt(async () => { await api.put('/bst', { minutes: Number(v) }); await qc.invalidateQueries({ queryKey: ['bst'] }); }, 'BST updated'); setBusy(false); if (ok) onClose(); }}>
    <div role="group" aria-label="Common delays" className="flex flex-wrap gap-2">{[0, 15, 30, 45, 60, 90, 120].map((x) => <Button key={x} size="sm" tone="plain" aria-pressed={v === String(x)} className={clsx(v === String(x) && '!border-accent !text-accent')} onClick={() => setV(String(x))}>{x ? `+${late(x)}` : 'On time'}</Button>)}</div>
    <Field label="Minutes late"><Input type="number" inputMode="numeric" min={0} max={600} step={1} required value={v} onChange={(e) => setV(e.target.value)} /></Field><Button type="submit" className="w-full" busy={busy}>Save BST</Button></form></Modal>;
}
/** Expected start for a concert that has not begun yet and is within the next 12 hours. */
export function BstTime({ e }: { e: FestEvent }) {
  const b = useBst(); const start = +new Date(e.startTime); if (!b?.minutes || e.category !== 'Music' || e.status !== 'scheduled' || start + b.minutes * 60_000 <= Date.now() || start > Date.now() + 12 * 3_600_000) return null;
  return <span className="font-semibold text-warn">BST {time(start + b.minutes * 60_000)}</span>;
}
