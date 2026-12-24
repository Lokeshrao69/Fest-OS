import type { UseQueryResult } from '@tanstack/react-query';
import clsx from 'clsx';
import { Dialog as D, Tabs as T } from 'radix-ui';
import { AlertTriangle, LoaderCircle, WifiOff, X } from 'lucide-react';
import { useId, useRef, useState, type ButtonHTMLAttributes, type ComponentProps, type ReactElement, type ReactNode, cloneElement } from 'react';
import { toast } from 'sonner';
import { messageOf, NetworkError } from '@/lib/api';
import { title } from '@/lib/format';

export { clsx };
type Tone = 'primary' | 'plain' | 'quiet' | 'danger' | 'good';
const TONES: Record<Tone, string> = {
  primary: 'bg-accent-fill text-on-accent hover:bg-accent-hover', plain: 'bg-surface text-ink border border-line-strong hover:border-ink', quiet: 'text-ink-2 hover:bg-sunken hover:text-ink', danger: 'bg-bad-fill text-white hover:brightness-110', good: 'bg-good-fill text-white hover:brightness-110',
};
export const buttonClass = (tone: Tone = 'primary', size: 'sm' | 'md' | 'lg' = 'md') => clsx('inline-flex items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap transition-colors disabled:opacity-50', TONES[tone], { sm: 'h-9 px-3 text-sm', md: 'h-11 px-4', lg: 'h-14 px-6 text-lg' }[size]);
export function Button({ tone, size, busy, className, children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone; size?: 'sm' | 'md' | 'lg'; busy?: boolean }) {
  return <button type="button" {...p} disabled={p.disabled || busy} aria-busy={busy || undefined} className={clsx(buttonClass(tone, size), className)}>{busy && <LoaderCircle className="size-4 animate-spin" aria-hidden />}{children}</button>;
}
export const IconButton = ({ label, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) => <button type="button" aria-label={label} title={label} {...p} className={clsx('inline-grid size-11 shrink-0 place-items-center rounded-lg text-ink-2 hover:bg-sunken hover:text-ink', className)} />;

const control = 'w-full rounded-lg border border-line-strong bg-surface px-3 text-ink placeholder:text-ink-3 focus:border-accent focus:outline-2 focus:outline-accent/40 aria-invalid:border-bad-fill';
export const Input = (p: ComponentProps<'input'>) => <input {...p} className={clsx(control, 'h-11', p.className)} />;
export const Textarea = (p: ComponentProps<'textarea'>) => <textarea rows={3} {...p} className={clsx(control, 'py-2.5', p.className)} />;
export const Select = (p: ComponentProps<'select'>) => <select {...p} className={clsx(control, 'h-11', p.className)} />;
export const Check = ({ label, ...p }: ComponentProps<'input'> & { label: ReactNode }) => <label className="flex min-h-9 items-center gap-2.5 text-[15px]"><input type="checkbox" {...p} className="size-[18px] accent-[var(--accent-fill)]" />{label}</label>;
/** Label, hint and error wired to the control by id, so screen readers announce them together. */
export function Field({ label, hint, error, children, className }: { label: string; hint?: ReactNode; error?: string; children: ReactElement<{ id?: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }>; className?: string }) {
  const id = useId();
  return <div className={className}><label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label>{cloneElement(children, { id, 'aria-invalid': !!error || undefined, 'aria-describedby': error || hint ? `${id}-d` : undefined })}{(error || hint) && <p id={`${id}-d`} className={clsx('mt-1.5 text-sm', error ? 'text-bad' : 'text-ink-3')}>{error ?? hint}</p>}</div>;
}
export function Modal({ open, onClose, title: t, description, children, wide }: { open: boolean; onClose: () => void; title: string; description?: string; children: ReactNode; wide?: boolean }) {
  // These dialogs are opened by state rather than a Radix trigger, so remember what had focus and give it back.
  const opener = useRef<HTMLElement | null>(null);
  return <D.Root open={open} onOpenChange={(o) => { if (!o) onClose(); }}><D.Portal><D.Overlay className="fixed inset-0 z-40 bg-[#0a0c1b]/60" />
    <D.Content onOpenAutoFocus={() => { opener.current = document.activeElement as HTMLElement; }} onCloseAutoFocus={(e) => { e.preventDefault(); if (opener.current?.isConnected) opener.current.focus(); }} {...(description ? {} : { 'aria-describedby': undefined })} className={clsx('animate-sheet fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto rounded-t-2xl bg-surface p-5 sm:inset-auto sm:top-1/2 sm:left-1/2 sm:w-[calc(100vw-3rem)] sm:-translate-1/2 sm:rounded-2xl sm:p-6', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}>
      <div className="mb-4 flex items-start justify-between gap-4"><div><D.Title className="text-lg font-semibold">{t}</D.Title>{description && <D.Description className="mt-1 text-ink-2">{description}</D.Description>}</div><D.Close asChild><IconButton label="Close" className="-mt-2 -mr-2"><X className="size-5" /></IconButton></D.Close></div>{children}
    </D.Content></D.Portal></D.Root>;
}
/** Destructive actions ask first and name what will happen. */
export function Confirm({ trigger, title: t, body, action, tone = 'danger', onConfirm }: { trigger: (open: () => void) => ReactNode; title: string; body: string; action: string; tone?: Tone; onConfirm: () => Promise<unknown> }) {
  const [open, setOpen] = useState(false); const [busy, setBusy] = useState(false);
  return <>{trigger(() => setOpen(true))}<Modal open={open} onClose={() => setOpen(false)} title={t} description={body}><div className="flex justify-end gap-2"><Button tone="plain" onClick={() => setOpen(false)}>Keep as is</Button><Button tone={tone} busy={busy} onClick={async () => { setBusy(true); if (await attempt(onConfirm)) setOpen(false); setBusy(false); }}>{action}</Button></div></Modal></>;
}
/** Runs an action, reports the outcome, and says whether it worked. */
export async function attempt(fn: () => Promise<unknown>, done?: string) { try { await fn(); if (done) toast.success(done); return true; } catch (e) { toast.error(messageOf(e)); return false; } }

const TAGS: Record<string, string> = { good: 'bg-good-soft text-good', warn: 'bg-warn-soft text-warn', bad: 'bg-bad-soft text-bad', info: 'bg-accent-soft text-accent', mute: 'bg-sunken text-ink-2' };
const STATUS: Record<string, keyof typeof TAGS> = { approved: 'good', completed: 'mute', pending: 'warn', rejected: 'bad', cancelled: 'mute', draft: 'mute', accepted: 'good', invited: 'info', declined: 'bad', active: 'good', revoked: 'bad', expired: 'bad', upcoming: 'info', open: 'warn', in_progress: 'info', resolved: 'good', low: 'mute', medium: 'warn', high: 'bad', critical: 'bad', paid: 'good', requested: 'warn', suspended: 'bad', closed: 'mute', awaiting: 'warn', authorised: 'info', running: 'good', paused: 'warn', failed: 'bad', stopped: 'mute', interrupted: 'warn', available: 'good', unavailable: 'bad' };
export const Tag = ({ tone = 'mute', children }: { tone?: string; children: ReactNode }) => <span className={clsx('inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[13px] font-medium whitespace-nowrap', TAGS[tone])}>{children}</span>;
export const Status = ({ value }: { value: string }) => <Tag tone={STATUS[value] ?? 'mute'}>{title(value)}</Tag>;

export const Panel = ({ title: t, action, children, className, flush }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) => <section className={clsx('min-w-0 rounded-xl border border-line bg-surface', className)}>{t && <header className="flex min-h-12 items-center justify-between gap-3 px-4 pt-3 pb-1"><h2>{t}</h2>{action}</header>}<div className={flush ? '' : 'p-4 pt-2 first:pt-4'}>{children}</div></section>;
export const PageHead = ({ title: t, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) => <header className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3"><div><h1 className="text-[1.75rem]">{t}</h1>{sub && <p className="mt-1 max-w-[65ch] text-ink-2">{sub}</p>}</div>{children && <div className="flex flex-wrap items-center gap-2">{children}</div>}</header>;
export const Empty = ({ title: t, children }: { title: string; children?: ReactNode }) => <div className="px-4 py-10 text-center"><p className="font-medium">{t}</p>{children && <div className="mx-auto mt-1 max-w-sm text-ink-2">{children}</div>}</div>;
export const Skeleton = ({ rows = 4, className = 'h-14' }: { rows?: number; className?: string }) => <div role="status" aria-label="Loading" className="space-y-2">{Array.from({ length: rows }, (_, i) => <div key={i} className={clsx('animate-live rounded-lg bg-sunken', className)} />)}</div>;
export function Problem({ error, retry }: { error: unknown; retry?: () => void }) { const net = error instanceof NetworkError; return <div role="alert" className="flex flex-col items-center gap-3 rounded-xl border border-line bg-surface px-4 py-10 text-center">{net ? <WifiOff className="size-6 text-ink-3" /> : <AlertTriangle className="size-6 text-bad" />}<p className="max-w-sm">{messageOf(error)}</p>{retry && <Button tone="plain" size="sm" onClick={retry}>Try again</Button>}</div>; }
/** One place for loading, failure and stale-while-offline behaviour. */
export function Load<D>({ q, children, rows, skeleton }: { q: UseQueryResult<D>; children: (d: NonNullable<D>) => ReactNode; rows?: number; skeleton?: ReactNode }) {
  if (q.data !== undefined && q.data !== null) return <>{children(q.data as NonNullable<D>)}</>;
  if (q.isError) return <Problem error={q.error} retry={() => void q.refetch()} />;
  if (q.isPending) return <>{skeleton ?? <Skeleton rows={rows} />}</>;
  return null;
}
export function Tabs({ tabs, value, onChange }: { tabs: { id: string; label: string; count?: number }[]; value: string; onChange: (v: string) => void }) {
  return <T.Root value={value} onValueChange={onChange}><T.List className="mb-4 flex gap-1 overflow-x-auto border-b border-line">{tabs.map((t) => <T.Trigger key={t.id} value={t.id} aria-controls={undefined} className="-mb-px h-11 border-b-2 border-transparent px-3 font-medium whitespace-nowrap text-ink-2 hover:text-ink data-[state=active]:border-accent data-[state=active]:text-ink">{t.label}{!!t.count && <span className="num ml-1.5 rounded bg-sunken px-1.5 text-[13px]">{t.count}</span>}</T.Trigger>)}</T.List></T.Root>;
}
/** Scrolls inside its own container on small screens, so the page never does. */
export function Table({ head, children, label }: { head: (string | [string, 'right'])[]; children: ReactNode; label: string }) {
  return <div className="relative overflow-x-auto" tabIndex={0} role="region" aria-label={label}><table className="w-full min-w-[36rem] border-collapse text-left text-[15px] [&_td]:border-t [&_td]:border-line [&_td]:px-4 [&_td]:py-3 [&_td]:align-top"><thead><tr>{head.map((h, i) => { const [l, a] = Array.isArray(h) ? h : [h, '']; return <th key={i} scope="col" className={clsx('px-4 py-2 text-sm font-medium whitespace-nowrap text-ink-3', a && 'text-right')}>{l || <span className="sr-only">Actions</span>}</th>; })}</tr></thead><tbody>{children}</tbody></table></div>;
}
export const Pager = ({ page, size, total, onPage }: { page: number; size: number; total: number; onPage: (p: number) => void }) => total <= size ? null : <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm text-ink-2"><span className="num">{page * size + 1} to {Math.min(total, (page + 1) * size)} of {total.toLocaleString('en-IN')}</span><span className="flex gap-2"><Button tone="plain" size="sm" disabled={!page} onClick={() => onPage(page - 1)}>Previous</Button><Button tone="plain" size="sm" disabled={(page + 1) * size >= total} onClick={() => onPage(page + 1)}>Next</Button></span></div>;
/** Occupancy bar: colour, number and words all say the same thing. */
export function Meter({ value, max, amber = 75, red = 90, label }: { value: number; max: number; amber?: number; red?: number; label: string }) {
  const pct = Math.min(100, (value / max) * 100);
  return <div role="meter" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={max} className="h-2 overflow-hidden rounded-full bg-sunken"><div className={clsx('h-full rounded-full transition-[width] duration-500', pct >= red ? 'bg-bad-fill' : pct >= amber ? 'bg-warn-fill' : 'bg-good-fill')} style={{ width: `${pct}%` }} /></div>;
}
