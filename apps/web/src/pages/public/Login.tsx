import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema, type Role } from '@festos/shared';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Wordmark } from '@/components/brand';
import { Button, Field, Input, Modal } from '@/components/ui';
import { api, messageOf } from '@/lib/api';
import { HOME, useSession } from '@/lib/session';
import type { User } from '@/lib/types';

interface Demo { enabled: boolean; password: string; accounts: { email: string; fullName: string; role: Role; affiliation: string | null }[] }
const ROLE: Record<Role, string> = { admin: 'Administrator', club: 'Club organiser', vendor: 'Stall vendor', attendee: 'Attendee', security: 'Security', guest: 'Performer' };
export const Shell = ({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) => <div className="mx-auto min-h-dvh max-w-5xl px-4 pb-12"><header className="flex h-16 items-center"><Link to="/"><Wordmark /></Link></header><main className={aside ? 'grid grid-cols-[minmax(0,1fr)] items-start gap-10 pt-6 lg:grid-cols-[22rem_minmax(0,1fr)] lg:gap-16 lg:pt-14' : 'mx-auto max-w-md pt-6 lg:pt-14'}>{children}{aside}</main></div>;
export function Login() {
  const { accept, user } = useSession(); const go = useNavigate(); const from = (useLocation().state as { from?: string } | null)?.from; const [busy, setBusy] = useState(''); const [forgot, setForgot] = useState(false);
  const demo = useQuery({ queryKey: ['demo-accounts'], queryFn: () => api.get<Demo>('/auth/demo-accounts') }).data;
  const form = useForm({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } });
  if (user && !busy) return <Navigate to={from?.startsWith(HOME[user.role]) ? from : HOME[user.role]} replace />;
  // Demo buttons use the ordinary login endpoint with a seeded account. Nothing is bypassed.
  const login = async (v: { email: string; password: string }) => { setBusy(v.email); try { const r = await api.post<{ user: User; csrfToken: string }>('/auth/login', v); accept(r); go(from?.startsWith(HOME[r.user.role]) ? from : HOME[r.user.role], { replace: true }); } catch (e) { form.setError('root', { message: messageOf(e) }); setBusy(''); } };
  return <Shell aside={demo?.enabled && <section aria-labelledby="demo"><h2 id="demo" className="font-display text-xl font-bold">Explore as someone else</h2><p className="mt-1 mb-4 text-ink-2">These accounts are part of the demonstration festival. Each one signs in normally with its own permissions.</p><ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">{demo.accounts.map((a) => <li key={a.email}><button type="button" disabled={!!busy} onClick={() => void login({ email: a.email, password: demo.password })} className="flex w-full items-center gap-4 px-4 py-3 text-left hover:bg-sunken disabled:opacity-60"><span className="w-28 shrink-0 font-medium sm:w-32">{ROLE[a.role]}</span><span className="min-w-0 flex-1"><span className="block truncate">{a.fullName}</span><span className="block truncate text-sm text-ink-3">{a.affiliation ?? a.email}</span></span><ChevronRight className="size-5 text-ink-3" /></button></li>)}</ul></section>}>
    <div><h1 className="text-3xl">Sign in</h1><form noValidate className="mt-6 space-y-4" onSubmit={form.handleSubmit(login)}>
      <Field label="Email" error={form.formState.errors.email?.message}><Input type="email" autoComplete="username" {...form.register('email')} /></Field><Field label="Password" error={form.formState.errors.password?.message}><Input type="password" autoComplete="current-password" {...form.register('password')} /></Field>
      {form.formState.errors.root && <p role="alert" className="rounded-lg bg-bad-soft px-3 py-2 text-bad">{form.formState.errors.root.message}</p>}<Button type="submit" className="w-full" busy={!!busy}>Sign in</Button></form>
      <p className="mt-4 flex justify-between text-[15px]"><Link to="/register" className="font-medium text-accent underline-offset-4 hover:underline">Create an account</Link><button type="button" className="text-ink-2 underline-offset-4 hover:underline" onClick={() => setForgot(true)}>Forgot password</button></p></div>
    <Modal open={forgot} onClose={() => setForgot(false)} title="Reset your password" description="FestOS does not send email. The festival office checks your ID and gives you a one-time link."><form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); try { const r = await api.post<{ message: string }>('/auth/password-reset/request', { email: new FormData(e.currentTarget).get('email') }); toast.success(r.message); setForgot(false); } catch (x) { toast.error(messageOf(x)); } }}><Field label="Account email"><Input name="email" type="email" required /></Field><Button type="submit" className="w-full">Tell the festival office</Button></form></Modal>
  </Shell>;
}
