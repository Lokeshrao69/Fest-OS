import { cartTotal, formatPaise } from '@festos/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, Minus, Plus, TriangleAlert } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ReceiptModal } from '@/components/receipt';
import { Button, buttonClass, Empty, Load, Skeleton } from '@/components/ui';
import { api, ApiError, messageOf, NetworkError, newKey } from '@/lib/api';
import { useLink } from '@/lib/live';
import type { Item, Stall } from '@/lib/types';
import { useWallet } from './wallet';

export const useStalls = () => useQuery({ queryKey: ['stalls'], queryFn: () => api.get<Stall[]>('/vendors/stalls') });
interface Paid { paymentId: string; amountPaise: number; code: string }
/** Opened by a stall's own QR code: pick items, pay once, and the order appears on the stall's screen. */
export function StallMenu() {
  const { stall: ref = '' } = useParams(); const q = useStalls();
  return <div className="mx-auto max-w-2xl"><Load q={q} skeleton={<Skeleton rows={4} className="h-20" />}>{(all) => { const s = all.find((x) => x.id === ref || x.stallCode.toLowerCase() === ref.toLowerCase()); return s ? <Order key={s.id} s={s} /> : <Empty title="That stall was not found">Scan the QR at the counter again, or <Link to="/app/pay" className="text-accent underline underline-offset-2">choose a stall</Link>.</Empty>; }}</Load></div>;
}
function Order({ s }: { s: Stall }) {
  const qc = useQueryClient(); const w = useWallet(); const link = useLink(); const [cart, setCart] = useState<Record<string, number>>({}); const [busy, setBusy] = useState(false); const [error, setError] = useState<Error | null>(null); const [unknown, setUnknown] = useState(false); const [paid, setPaid] = useState<Paid | null>(null); const [receipt, setReceipt] = useState<string | null>(null);
  // One key per basket. Paying again with the same basket after a lost reply returns the first payment instead of a second one.
  const key = useRef(newKey()); const sent = useRef<object | null>(null);
  const lines = s.items.filter((i) => cart[i.id] && i.available); const total = lines.length ? cartTotal(lines.map((i) => ({ pricePaise: i.pricePaise, quantity: cart[i.id] }))) : 0; const short = w.data ? total - w.data.balancePaise : 0;
  const add = (i: Item, n: number) => { key.current = newKey(); setError(null); setCart((c) => ({ ...c, [i.id]: Math.max(0, Math.min(50, (c[i.id] ?? 0) + n)) })); };
  const pay = async (body: object) => {
    sent.current = body; setBusy(true); setError(null);
    try { setPaid(await api.post<Paid>('/payments/stall', body, { key: key.current })); setUnknown(false); void qc.invalidateQueries({ queryKey: ['wallet'] }); }
    catch (e) { if (e instanceof NetworkError) setUnknown(true); else { setUnknown(false); key.current = newKey(); setError(e as Error); if (e instanceof ApiError && e.status === 409) void qc.invalidateQueries({ queryKey: ['stalls'] }); } }
    setBusy(false);
  };
  if (paid) return <div className="animate-pop mx-auto max-w-md rounded-2xl bg-good-soft p-6 text-center" role="status"><CircleCheck className="mx-auto size-16 text-good" /><h1 className="mt-3 text-2xl">Paid {formatPaise(paid.amountPaise)}</h1><p className="text-ink-2">{s.name} has your order</p>
    <p className="mt-5 text-sm text-ink-2">Order number</p><p data-testid="order-number" className="font-mono text-3xl font-semibold tracking-[0.1em]">{paid.code}</p><ul className="num mt-4 text-left">{lines.map((i) => <li key={i.id} className="flex justify-between border-t border-line py-2"><span>{cart[i.id]} x {i.name}</span><span>{formatPaise(i.pricePaise * cart[i.id])}</span></li>)}</ul>
    <p className="num mt-3 text-ink-2">Balance {w.data ? formatPaise(w.data.balancePaise) : '–'}</p><div className="mt-5 grid gap-2"><Button onClick={() => setReceipt(paid.paymentId)}>View receipt</Button><Button tone="plain" onClick={() => { key.current = newKey(); setCart({}); setPaid(null); }}>Order something else</Button></div><ReceiptModal id={receipt} onClose={() => setReceipt(null)} /></div>;
  if (unknown) return <div role="alert" className="mx-auto max-w-md rounded-2xl bg-warn-soft p-6 text-center text-warn"><TriangleAlert className="mx-auto size-16" /><h1 className="mt-3 text-2xl">Payment not confirmed</h1><p className="mt-2 text-ink">The connection dropped before we got an answer. Checking is safe: you cannot be charged twice for this order.</p><Button size="lg" className="mt-5 w-full" busy={busy} onClick={() => void pay(sent.current!)}>Check payment</Button></div>;
  return <><p className="text-ink-2">Stall {s.stallCode}{s.cuisine && `, ${s.cuisine}`}</p><h1 className="mb-4 text-2xl">{s.name}</h1>{s.status !== 'open' && <p className="mb-4 rounded-lg bg-warn-soft px-4 py-3 font-medium text-warn">This stall is not taking orders right now.</p>}
    <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">{s.items.map((i) => <li key={i.id} className="flex min-h-18 items-center gap-3 px-4 py-3"><span className="min-w-0 flex-1"><span className="font-medium">{i.name}</span><span className="num block text-sm text-ink-2">{formatPaise(i.pricePaise)}, {i.isVeg ? 'veg' : 'non-veg'}</span></span>
      {!i.available ? <span className="text-sm text-ink-2">Sold out</span> : s.status === 'open' && <span className="flex items-center gap-1">{!!cart[i.id] && <><button aria-label={`One less ${i.name}`} className="grid size-11 place-items-center rounded-lg border border-line-strong" onClick={() => add(i, -1)}><Minus className="size-5" /></button><span className="num w-7 text-center text-lg font-medium">{cart[i.id]}</span></>}<button aria-label={`Add ${i.name}`} className="grid size-11 place-items-center rounded-lg border border-line-strong text-accent" onClick={() => add(i, 1)}><Plus className="size-5" /></button></span>}</li>)}</ul>
    <section aria-label="Your order" className="sticky bottom-20 mt-4 rounded-xl border border-line bg-surface p-4 shadow-lg md:bottom-4"><p className="num flex items-baseline justify-between"><span>Total</span><span className="text-2xl font-semibold">{formatPaise(total)}</span></p><p className="num text-right text-sm text-ink-2">Wallet {w.data ? formatPaise(w.data.balancePaise) : '–'}</p>
      {short > 0 ? <p className="num mt-2 rounded-lg bg-warn-soft px-3 py-2 text-warn">You need {formatPaise(short)} more. <Link to="/app/wallet" className="font-medium underline">Top up</Link></p> : error && <p role="alert" className="mt-2 rounded-lg bg-bad-soft px-3 py-2 text-bad">{messageOf(error)}</p>}
      <Button size="lg" className="mt-3 w-full" busy={busy} disabled={!lines.length || short > 0 || s.status !== 'open' || link === 'offline'} onClick={() => void pay({ vendorId: s.id, items: lines.map((i) => ({ itemId: i.id, quantity: cart[i.id] })), totalPaise: total })}>{total ? `Pay ${formatPaise(total)}` : 'Choose items'}</Button><p className="mt-2 text-center text-sm text-ink-3">Demo payment. No real money is transferred.</p></section></>;
}
export const StallList = () => { const q = useStalls(); return <section className="mt-8"><h2 className="mb-2">Or choose a stall</h2><Load q={q}>{(all) => <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">{all.filter((s) => s.status === 'open').map((s) => <li key={s.id}><Link to={`/app/stall/${s.stallCode}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-sunken"><span><span className="block font-medium">{s.name}</span><span className="text-sm text-ink-2">{s.cuisine}</span></span><span className={buttonClass('plain', 'sm')}>{s.stallCode}</span></Link></li>)}</ul>}</Load></section>; };
