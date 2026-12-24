import { PASS_TYPES, SCAN_RESULTS, ZONE_LABEL, ZONES, type ScanResult, type Zone } from '@festos/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ScanLine } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { attempt, Button, buttonClass, Check, clsx, Confirm, Empty, Input, Load, Meter, Modal, PageHead, Pager, Panel, Select, Status, Table, Tag } from '@/components/ui';
import { api } from '@/lib/api';
import { ago, dateTime, title } from '@/lib/format';
import { useUser } from '@/lib/session';
import type { Pass } from '@/lib/types';

interface Point { id: string; zone: Zone; venue: string; occupancy: number; capacity: number; admissionsPaused: boolean; entries: number; people: number; refused: number }
interface Tracker { points: Point[]; totals: { passes: number; arrived: number; inside: number } }
interface Person extends Pass { lastScanAt: string | null; lastScanPlace: string | null; lastScanDirection: 'in' | 'out' | null; total: number }
interface Move { id: number; direction: 'in' | 'out'; result: ScanResult; createdAt: string; checkpoint: string }
const n = (x: number) => x.toLocaleString('en-IN');

function PointCard({ p, on, onPick }: { p: Point; on: boolean; onPick: () => void }) {
  const f = useUser().festival; const qc = useQueryClient();
  const pause = () => attempt(async () => { await api.post(`/venues/${p.id}/admissions`, { paused: !p.admissionsPaused }); await Promise.all(['tracker', 'map', 'checkpoints'].map((k) => qc.invalidateQueries({ queryKey: [k] }))); }, p.admissionsPaused ? 'Entry resumed' : 'Entry paused');
  return <section aria-label={ZONE_LABEL[p.zone]} className={clsx('flex flex-col rounded-xl border bg-surface p-4', on ? 'border-accent' : 'border-line')}><h2 className="text-base">{ZONE_LABEL[p.zone]}</h2>
    <p className="num mt-1 text-[1.65rem] leading-tight font-semibold">{n(p.occupancy)}<span className="text-sm font-normal text-ink-2"> of {n(p.capacity)} inside</span></p><div className="mt-2"><Meter value={p.occupancy} max={p.capacity} amber={f.amberPct} red={f.redPct} label={`${ZONE_LABEL[p.zone]} occupancy`} /></div>
    <p className="num mt-2 flex-1 text-sm text-ink-2">{n(p.people)} entered so far, {n(p.refused)} refused{p.admissionsPaused && <span className="block font-medium text-bad">Entry is paused</span>}</p>
    <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" tone="plain" aria-pressed={on} onClick={onPick}>{on ? 'Show everyone' : 'Who is here'}</Button><Button size="sm" tone="quiet" onClick={() => void pause()}>{p.admissionsPaused ? 'Resume entry' : 'Pause entry'}</Button></div></section>;
}
function PersonDialog({ p, onClose }: { p: Person; onClose: () => void }) {
  const qc = useQueryClient(); const [zones, setZones] = useState<Zone[]>(p.zones); const [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: ['passes', p.id, 'scans'], queryFn: () => api.get<Move[]>(`/passes/${p.id}/scans`) });
  const save = async () => { setBusy(true); const ok = await attempt(async () => { await api.put(`/passes/${p.id}/access`, { zones }); await qc.invalidateQueries({ queryKey: ['passes'] }); }, 'Access updated'); setBusy(false); if (ok) onClose(); };
  const act = async (what: string, done: string, body?: object) => { if (await attempt(async () => { await api.post(`/passes/${p.id}/${what}`, body); await Promise.all(['passes', 'tracker'].map((k) => qc.invalidateQueries({ queryKey: [k] }))); }, done)) onClose(); };
  return <Modal open onClose={onClose} title={p.holderName} description={`${title(p.passType)} pass ${p.serial}`}>
    <fieldset><legend className="font-medium">Can enter</legend><div className="mt-1 grid sm:grid-cols-2">{ZONES.map((z) => <Check key={z} label={ZONE_LABEL[z]} disabled={z === 'campus'} checked={zones.includes(z)} onChange={(e) => setZones(e.target.checked ? [...zones, z] : zones.filter((x) => x !== z))} />)}</div></fieldset>
    <p className="mt-1 text-sm text-ink-2">Changes apply at the next scan. The QR code stays the same.</p><Button className="mt-3 w-full" busy={busy} onClick={() => void save()}>Save access</Button>
    {p.usedToday.length > 0 && <div className="mt-5 border-t border-line pt-4"><h3 className="font-medium">Used today</h3><p className="text-sm text-ink-2">Each stage lets this pass in once a day. You can allow one more entry.</p><ul className="mt-2 space-y-2">{p.usedToday.map((z) => <li key={z} className="flex items-center justify-between gap-3">{ZONE_LABEL[z]}<Button size="sm" tone="plain" aria-label={`Allow one more entry to ${ZONE_LABEL[z]}`} onClick={() => void act('readmit', 'One more entry allowed', { zone: z })}>Allow one more entry</Button></li>)}</ul></div>}
    <h3 className="mt-5 border-t border-line pt-4 font-medium">Movements</h3><Load q={q}>{(ms) => ms.length ? <ul className="mt-2 max-h-64 space-y-2 overflow-y-auto" tabIndex={0} aria-label="Movements">{ms.map((m) => <li key={m.id} className="flex items-baseline justify-between gap-3"><span>{m.result === 'approved' ? `Entered ${m.checkpoint}` : m.result === 'exit_recorded' ? `Left ${m.checkpoint}` : <span className="text-bad">{SCAN_RESULTS[m.result]}, {m.checkpoint}</span>}</span><span className="num shrink-0 text-sm text-ink-2">{dateTime(m.createdAt)}</span></li>)}</ul> : <p className="mt-2 text-ink-2">Not scanned yet.</p>}</Load>
    <details className="mt-5 border-t border-line pt-3"><summary className="py-1 text-sm text-ink-2">Someone else has this QR?</summary><p className="mt-1 text-sm text-ink-2">Replace it only if it was stolen or shared. The old QR stops working and the new one appears on this person's screen.</p><Button className="mt-2" size="sm" tone="plain" onClick={() => void act('regenerate', 'QR replaced')}>Replace QR</Button></details></Modal>;
}
/** Who is at the festival and where they were last scanned. Built only from scans at the five entry points. */
export function Fest() {
  const user = useUser(); const qc = useQueryClient(); const [search, setSearch] = useState(''); const [type, setType] = useState(''); const [where, setWhere] = useState(''); const [page, setPage] = useState(0); const [open, setOpen] = useState<Person | null>(null);
  const t = useQuery({ queryKey: ['tracker'], queryFn: () => api.get<Tracker>('/passes/tracker'), refetchInterval: 20_000 });
  const q = useQuery({ queryKey: ['passes', search, type, where, page], queryFn: () => api.get<Person[]>(`/passes?search=${encodeURIComponent(search)}&type=${type}&where=${where}&limit=25&offset=${page * 25}`), placeholderData: (p) => p, refetchInterval: 20_000 });
  const pick = (w: string) => { setWhere(w); setPage(0); }; const act = async (id: string, what: string) => { await api.post(`/passes/${id}/${what}`); await qc.invalidateQueries({ queryKey: ['passes'] }); };
  return <div><PageHead title="Fest" sub={`Who is at ${user.festival.name} and where they were last scanned`}><Link to="/admin/scanner" className={buttonClass()}><ScanLine className="size-4" />Scan passes</Link></PageHead>
    <Load q={t}>{({ points, totals }) => <><p className="num mb-4 text-ink-2"><b className="font-semibold text-ink">{n(totals.inside)}</b> at the fest now, <b className="font-semibold text-ink">{n(totals.arrived)}</b> have come so far, <b className="font-semibold text-ink">{n(totals.passes)}</b> active passes</p>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{points.map((p) => <PointCard key={p.id} p={p} on={where === p.zone} onPick={() => pick(where === p.zone ? '' : p.zone)} />)}</div></>}</Load>
    <h2 className="mt-7 mb-3">People</h2><div className="mb-4 flex flex-wrap gap-3"><Input type="search" aria-label="Search people" placeholder="Search name or serial" className="!w-72" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} />
      <Select aria-label="Where" className="!w-52" value={where} onChange={(e) => pick(e.target.value)}><option value="">Everyone</option><option value="inside">At the fest now</option><option value="left">Left</option><option value="never">Not arrived</option><optgroup label="Inside now">{ZONES.filter((z) => z !== 'campus').map((z) => <option key={z} value={z}>{ZONE_LABEL[z]}</option>)}</optgroup>{where === 'campus' && <option value="campus">Through the Main Gate</option>}</Select>
      <Select aria-label="Pass type" className="!w-44" value={type} onChange={(e) => { setType(e.target.value); setPage(0); }}><option value="">All types</option>{PASS_TYPES.map((x) => <option key={x} value={x}>{title(x)}</option>)}</Select></div>
    <Panel flush><Load q={q}>{(ps) => ps.length ? <><Table label="People" head={['Person', 'Where', 'Last scan', 'Can enter', 'Pass', '']}>{ps.map((p) => <tr key={p.id}><td className="font-medium">{p.holderName}<span className="block text-sm font-normal text-ink-2">{title(p.passType)} <span className="font-mono whitespace-nowrap">{p.serial}</span></span></td>
      <td>{p.inside ? <Tag tone="good">{p.inside === 'Campus' ? 'On campus' : p.inside}</Tag> : <span className="text-ink-2">{p.lastScanAt ? 'Left' : 'Not arrived'}</span>}</td><td className="text-ink-2">{p.lastScanAt ? <>{p.lastScanDirection === 'in' ? 'Entered' : 'Left'} {p.lastScanPlace}<span className="block text-sm whitespace-nowrap">{ago(p.lastScanAt)}</span></> : 'None'}</td><td className="text-ink-2">{p.zones.map((z) => ZONE_LABEL[z]).join(', ')}</td><td><Status value={p.status} /></td>
      <td><span className="flex justify-end gap-1"><Button size="sm" tone="plain" aria-label={`Open ${p.holderName}`} onClick={() => setOpen(p)}>Open</Button>{p.status !== 'revoked' ? <Confirm title={`Revoke ${p.holderName}'s pass?`} body="Every entry point will refuse it until you restore it." action="Revoke pass" onConfirm={() => act(p.id, 'revoke')} trigger={(o) => <Button size="sm" tone="quiet" onClick={o}>Revoke</Button>} /> : <Button size="sm" tone="good" aria-label={`Restore ${p.holderName}`} onClick={() => void attempt(() => act(p.id, 'restore'), 'Restored. The same QR works again.')}>Restore</Button>}</span></td></tr>)}</Table><Pager page={page} size={25} total={ps[0].total} onPage={setPage} /></> : <Empty title="Nobody matches" />}</Load></Panel>
    <p className="mt-3 text-sm text-ink-2">Places come from scans at the entry points, not phone location. Someone who leaves without scanning out still shows as inside.</p>
    {open && <PersonDialog key={open.id} p={open} onClose={() => setOpen(null)} />}</div>;
}
