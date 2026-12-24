import { FOOTPRINTS, LANDMARKS, LEVEL_LABEL, MAP_SIZE, NODES, occupancyLevel, PATHS, SERVICES, type Level } from '@festos/shared';
import { Fragment, type KeyboardEvent } from 'react';
import type { MapVenue, Stall } from '@/lib/types';
import { clsx } from './ui';

const FILL: Record<Level, string> = { normal: 'var(--good-soft)', amber: 'var(--warn-soft)', red: 'var(--bad-soft)' };
const EDGE: Record<Level, string> = { normal: 'var(--good-fill)', amber: 'var(--warn-fill)', red: 'var(--bad-fill)' };
/** Splits long names over two lines so labels stay inside their buildings. */
const lines = (s: string) => { const w = s.split(' '); if (s.length < 12 || w.length < 2) return [s]; const mid = Math.ceil(w.length / 2); return [w.slice(0, mid).join(' '), w.slice(mid).join(' ')]; };
export interface MapProps { venues: MapVenue[]; stalls?: Stall[]; amber: number; red: number; selected?: string | null; onSelect?: (node: string) => void; path?: string[]; stepFree?: boolean; className?: string }

/** Original schematic of the campus. Colour is always backed by a percentage and, in the legend, by words. */
export function CampusMap({ venues, stalls = [], amber, red, selected, onSelect, path, stepFree, className }: MapProps) {
  const pick = (n: string) => onSelect ? { role: 'button', tabIndex: 0, onClick: () => onSelect(n), onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(n); } }, className: 'cursor-pointer [&:hover_.shape]:stroke-[3.5]' } : { role: 'img' };
  return <svg viewBox={`0 0 ${MAP_SIZE.w} ${MAP_SIZE.h}`} className={clsx('h-auto w-full select-none', className)} role="group" aria-label="Campus map">
    <rect width={MAP_SIZE.w} height={MAP_SIZE.h} rx="18" fill="var(--sunken)" />
    <path d="M28 92 Q30 24 120 26 H880 Q972 26 972 110 V612 Q970 696 880 694 H120 Q28 696 28 612Z" fill="var(--surface)" stroke="var(--line-strong)" strokeWidth="2" />
    <g fill="var(--good-fill)" opacity=".16">{[[130, 44, 12], [400, 56, 18], [770, 80, 24], [815, 112, 16], [880, 130, 30], [230, 520, 24], [320, 515, 32], [270, 560, 16], [200, 640, 26], [450, 645, 24], [520, 660, 16], [905, 290, 18], [850, 390, 14]].map(([x, y, r]) => <circle key={`${x}-${y}`} cx={x} cy={y} r={r} />)}</g>
    <rect x="565" y="120" width="30" height="114" rx="12" fill="var(--good-fill)" opacity=".16" />
    <circle cx="700" cy="250" r="98" fill="var(--good-fill)" opacity=".16" />
    <g fill="var(--paper)" stroke="var(--line-strong)" strokeWidth="1.5">{LANDMARKS.filter((l) => !l.open).map((l) => <rect key={l.label} x={l.x - l.w / 2} y={l.y - l.h / 2} width={l.w} height={l.h} rx="6" />)}</g>
    <g strokeLinecap="round" fill="none">{PATHS.map((p) => <line key={p.a + p.b} x1={NODES[p.a].x} y1={NODES[p.a].y} x2={NODES[p.b].x} y2={NODES[p.b].y} stroke={stepFree && !p.steps ? 'var(--accent-soft)' : 'var(--sunken)'} strokeWidth="15" />)}
      {PATHS.filter((p) => p.steps).map((p) => <line key={`s${p.a}${p.b}`} x1={NODES[p.a].x} y1={NODES[p.a].y} x2={NODES[p.b].x} y2={NODES[p.b].y} stroke="var(--line-strong)" strokeWidth="13" strokeDasharray="2 7" strokeLinecap="butt" />)}
      {path && path.length > 1 && <polyline points={path.map((n) => `${NODES[n].x},${NODES[n].y}`).join(' ')} stroke="var(--accent-fill)" strokeWidth="6" strokeLinejoin="round" />}</g>
    <circle cx={NODES['j-n'].x} cy={NODES['j-n'].y} r="15" fill="var(--sunken)" stroke="var(--line-strong)" />
    <g fill="var(--ink-2)" fontSize="13.5" textAnchor="middle">{LANDMARKS.map((l) => <text key={l.label} x={l.labelX ?? l.x} y={l.labelY ?? l.y + 5}>{l.label}</text>)}</g>
    {venues.map((v) => { const n = NODES[v.mapNode]; const f = FOOTPRINTS[v.mapNode]; if (!n || !f) return null; const level = occupancyLevel(v.occupancy, v.capacity, amber, red); const pct = Math.round((v.occupancy / v.capacity) * 100); const shut = v.status !== 'available' || v.admissionsPaused; const on = selected === v.mapNode; const gate = v.category === 'gate'; const text = gate ? ['North Gate'] : lines(v.name);
      return <g key={v.id} {...pick(v.mapNode)} aria-label={`${gate ? 'North Gate and campus' : `${v.name} ${shut ? 'Paused' : `${pct}%`}`}, ${v.occupancy} of ${v.capacity} people, ${shut ? 'admissions paused' : LEVEL_LABEL[level]}`} aria-pressed={onSelect ? on : undefined}>
        <rect className="shape" x={n.x - f.w / 2} y={n.y - f.h / 2} width={f.w} height={f.h} rx={f.round ? f.h / 2 : 7} fill={gate ? 'var(--ink)' : FILL[level]} stroke={on ? 'var(--accent-fill)' : gate ? 'var(--ink)' : EDGE[level]} strokeWidth={on ? 5 : 2} />
        {!gate && f.w > 60 && <rect x={n.x - f.w / 2 + 8} y={n.y + f.h / 2 - 9} width={Math.max(0, (f.w - 16) * Math.min(1, v.occupancy / v.capacity))} height={4} rx={2} fill={EDGE[level]} style={{ display: f.round ? 'none' : undefined }} />}
        <text aria-hidden="true" textAnchor="middle" fill={gate ? 'var(--paper)' : 'var(--ink)'} fontSize={gate ? 13 : 16} fontWeight="600">{text.map((t, i) => <tspan key={t} x={n.x} y={n.y + (gate ? 4 : (text.length === 2 ? -13 : -4) + i * 16)}>{`${t} `}</tspan>)}</text>
        {!gate && <text aria-hidden="true" x={n.x} y={n.y + (text.length === 2 ? 20 : 16)} textAnchor="middle" fill="var(--ink-2)" fontSize="15" className="num">{shut ? 'Paused' : `${pct}%`}</text>}
      </g>; })}
    <g><rect x={NODES['gate-east'].x - 30} y={NODES['gate-east'].y - 15} width="52" height="30" rx="6" fill="var(--ink)" /><text aria-hidden="true" x={NODES['gate-east'].x - 4} y={NODES['gate-east'].y + 4} textAnchor="middle" fontSize="12" fontWeight="600" fill="var(--paper)">E Gate</text></g>
    {stalls.map((s) => { const n = s.mapNode && NODES[s.mapNode]; if (!n) return null; const on = selected === s.mapNode; return <g key={s.id} {...pick(s.mapNode!)} aria-label={`${s.stallCode} ${s.name}, stall, ${s.status}`}><rect className="shape" x={n.x - 17} y={n.y - 14} width="34" height="28" rx="5" fill={s.status === 'open' ? 'var(--accent-soft)' : 'var(--sunken)'} stroke={on ? 'var(--accent-fill)' : 'var(--accent)'} strokeWidth={on ? 5 : 1.5} strokeDasharray={s.status === 'open' ? undefined : '3 3'} /><text aria-hidden="true" x={n.x} y={n.y + 4.5} textAnchor="middle" fontSize="13" fontWeight="600" fill="var(--ink)">{s.stallCode}</text></g>; })}
    {SERVICES.map((s) => <Fragment key={s.label}><g aria-label={s.label} role="img"><title>{s.label}</title><circle cx={s.x} cy={s.y} r="13" fill={s.kind === 'first_aid' ? 'var(--bad-fill)' : s.kind === 'help' ? 'var(--ink)' : 'var(--good-fill)'} />{s.kind === 'first_aid' ? <path d={`M${s.x} ${s.y - 7}v14M${s.x - 7} ${s.y}h14`} stroke="#fff" strokeWidth="4" /> : s.kind === 'help' ? <text aria-hidden="true" x={s.x} y={s.y + 5} textAnchor="middle" fontSize="15" fontWeight="700" fill="var(--paper)">?</text> : <path d={`M${s.x - 6} ${s.y}h11M${s.x + 1} ${s.y - 5}l5 5-5 5`} stroke="#fff" strokeWidth="2.5" fill="none" />}</g></Fragment>)}
  </svg>;
}
export function MapLegend() {
  return <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-ink-2">{([['normal', 'Comfortable'], ['amber', 'Filling up'], ['red', 'Nearly full']] as [Level, string][]).map(([l, t]) => <li key={l} className="flex items-center gap-2"><span className="size-3.5 rounded border-2" style={{ background: FILL[l], borderColor: EDGE[l] }} />{t}</li>)}<li className="flex items-center gap-2"><span className="size-3.5 rounded-full bg-bad-fill" />First aid</li><li className="flex items-center gap-2"><span className="size-3.5 rounded-full bg-ink" />Help desk</li><li className="flex items-center gap-2"><span className="size-3.5 rounded-full bg-good-fill" />Emergency exit</li><li className="flex items-center gap-2"><span className="h-3 w-5 bg-[repeating-linear-gradient(90deg,var(--line-strong)_0_2px,transparent_2px_6px)]" />Steps</li></ul>;
}
