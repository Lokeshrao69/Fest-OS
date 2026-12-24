import { zodResolver } from '@hookform/resolvers/zod';
import { INTERESTS, passwordSchema, registerSchema, type Interest } from '@festos/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { Wordmark } from '@/components/brand';
import { CategoryFilter, EventRow, groupDays } from '@/components/events';
import { attempt, Button, buttonClass, clsx, Empty, Field, Input, Load, PageHead } from '@/components/ui';
import { api, messageOf } from '@/lib/api';
import { dayLong } from '@/lib/format';
import { useSession } from '@/lib/session';
import type { FestEvent, GuestView, User } from '@/lib/types';
import { GuestPortal } from '../guest';
import { Shell } from './Login';

export const Interests = ({ value, onChange }: { value: Interest[]; onChange: (v: Interest[]) => void }) => <fieldset><legend className="mb-2 text-sm font-medium">What are you into?</legend><div className="flex flex-wrap gap-2">{INTERESTS.map((i) => { const on = value.includes(i); return <button key={i} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== i) : [...value, i])} className={clsx('h-10 rounded-lg border px-3', on ? 'border-accent bg-accent-soft font-medium text-accent' : 'border-line-strong bg-surface text-ink-2')}>{i}</button>; })}</div></fieldset>;
export function Register() {
  const { accept } = useSession(); const go = useNavigate(); const form = useForm({ resolver: zodResolver(registerSchema), defaultValues: { fullName: '', email: '', password: '', interests: [] as Interest[] } }); const e = form.formState.errors;
  return <Shell><h1 className="text-3xl">Get your festival pass</h1><p className="mt-2 text-ink-2">Your account comes with a digital pass and an empty demo wallet.</p>
    <form noValidate className="mt-6 space-y-4" onSubmit={form.handleSubmit(async (v) => { try { accept(await api.post<{ user: User; csrfToken: string }>('/auth/register', v)); go('/app'); } catch (x) { form.setError('root', { message: messageOf(x) }); } })}>
      <Field label="Full name" error={e.fullName?.message}><Input autoComplete="name" {...form.register('fullName')} /></Field><Field label="Email" error={e.email?.message}><Input type="email" autoComplete="email" {...form.register('email')} /></Field><Field label="Password" hint="At least 10 characters, with a letter and a number" error={e.password?.message}><Input type="password" autoComplete="new-password" {...form.register('password')} /></Field>
      <Interests value={(form.watch('interests') ?? []) as Interest[]} onChange={(v) => form.setValue('interests', v)} />{e.root && <p role="alert" className="rounded-lg bg-bad-soft px-3 py-2 text-bad">{e.root.message}</p>}<Button type="submit" className="w-full" busy={form.formState.isSubmitting}>Create account</Button></form><p className="mt-4">Already registered? <Link to="/login" className="font-medium text-accent hover:underline">Sign in</Link></p></Shell>;
}
export function Schedule() {
  const q = useQuery({ queryKey: ['events', 'public'], queryFn: () => api.get<FestEvent[]>('/public/events') }); const [cat, setCat] = useState<Interest | ''>('');
  return <div className="mx-auto max-w-3xl px-4 pb-12"><header className="flex h-16 items-center justify-between"><Link to="/"><Wordmark /></Link><span className="flex items-center gap-3"><Link to="/login" className={buttonClass('plain', 'sm')}>Sign in</Link></span></header><main className="pt-4"><PageHead title="Schedule" /><CategoryFilter value={cat} onChange={setCat} /><Load q={q}>{(all) => { const days = groupDays(all.filter((e) => !cat || e.category === cat)); return days.length ? days.map(([d, es]) => <section key={d} className="mt-6"><h2 className="mb-3 font-display text-xl font-bold">{dayLong(es[0].startTime)}</h2><div className="space-y-3">{es.map((e) => <EventRow key={e.id} e={e} />)}</div></section>) : <Empty title="Nothing in this category" />; }}</Load></main></div>;
}
export function Invite() {
  const { token } = useParams(); const qc = useQueryClient(); const key = ['guest', 'invite', token]; const q = useQuery({ queryKey: key, queryFn: () => api.get<GuestView>(`/invitations/${token}`), refetchInterval: 30_000 });
  return <div className="mx-auto max-w-3xl px-4 pb-12"><header className="no-print flex h-16 items-center justify-between"><Wordmark /></header><main className="pt-4"><Load q={q}>{(g) => <GuestPortal g={g} respond={(accept, note) => attempt(async () => qc.setQueryData(key, await api.post(`/invitations/${token}/${accept ? 'accept' : 'decline'}`, { note })))} />}</Load></main></div>;
}
export function Reset() {
  const { token } = useParams(); const go = useNavigate(); const form = useForm({ resolver: zodResolver(z.object({ password: passwordSchema })), defaultValues: { password: '' } });
  return <Shell><h1 className="text-3xl">Choose a new password</h1><form className="mt-6 space-y-4" onSubmit={form.handleSubmit(async (v) => { if (await attempt(() => api.post('/auth/password-reset/complete', { token, ...v }), 'Password changed. Sign in with the new one.')) go('/login'); })}><Field label="New password" hint="At least 10 characters, with a letter and a number" error={form.formState.errors.password?.message}><Input type="password" autoComplete="new-password" {...form.register('password')} /></Field><Button type="submit" className="w-full">Change password</Button></form></Shell>;
}
export const Missing = () => <Shell><h1 className="text-3xl">This page does not exist</h1><p className="mt-2 text-ink-2">The link may be old, or the address mistyped.</p><Link to="/" className={buttonClass() + ' mt-6'}>Go to the start</Link></Shell>;
