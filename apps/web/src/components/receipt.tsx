import { formatPaise } from '@festos/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { dateTime } from '@/lib/format';
import type { Receipt } from '@/lib/types';
import { Load, Modal } from './ui';
export function ReceiptModal({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = useQuery({ queryKey: ['receipt', id], queryFn: () => api.get<Receipt>(`/payments/${id}`), enabled: !!id });
  return <Modal open={!!id} onClose={onClose} title="Receipt"><Load q={q}>{(r) => <div data-testid="receipt"><p className="font-display text-2xl font-bold">{r.vendor}</p><p className="text-ink-2">Stall {r.stallCode}, {dateTime(r.createdAt)}</p><ul className="my-4 divide-y divide-line border-y border-dashed border-line-strong">{r.items.map((i) => <li key={i.name} className="num flex justify-between py-2"><span>{i.quantity} x {i.name}</span><span>{formatPaise(i.quantity * i.unitPricePaise)}</span></li>)}</ul><p className="num flex justify-between text-lg font-semibold"><span>Total paid</span><span>{formatPaise(r.amountPaise)}</span></p>{r.refundedPaise > 0 && <p className="num flex justify-between text-good"><span>Refunded</span><span>{formatPaise(r.refundedPaise)}</span></p>}<p className="mt-4 text-sm text-ink-3">Reference <span className="font-mono text-xs break-all">{r.id}</span></p><p className="mt-1 text-sm text-ink-3">Simulated transaction. No real money moved.</p></div>}</Load></Modal>;
}
