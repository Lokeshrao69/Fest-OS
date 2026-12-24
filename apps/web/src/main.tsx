import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { Toaster } from 'sonner';
import { ApiError } from './lib/api';
import { LiveProvider } from './lib/live';
import { SessionProvider } from './lib/session';
import { App } from './routes';
import './styles.css';

const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 5000, networkMode: 'always', refetchOnWindowFocus: true, retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status < 500) }, mutations: { retry: false, networkMode: 'always' } } });
createRoot(document.getElementById('root')!).render(<StrictMode><QueryClientProvider client={qc}><BrowserRouter><SessionProvider><LiveProvider><App /><Toaster position="top-center" toastOptions={{ classNames: { toast: '!bg-surface !text-ink !border-line-strong !font-sans' } }} /></LiveProvider></SessionProvider></BrowserRouter></QueryClientProvider></StrictMode>);
if (import.meta.env.PROD && 'serviceWorker' in navigator) window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js'); });
