import { useId, useState, type ReactNode } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button } from './ui';

export interface Series { key: string; label: string; color: 'var(--series-1)' | 'var(--series-2)' }
type Datum = Record<string, string | number>;
const axis = { tick: { fill: 'var(--ink-3)', fontSize: 12 }, tickLine: false, axisLine: false } as const;
/** Chart frame: names the question, carries the legend, and offers the same numbers as a table. */
function Frame({ question, series, data, x, fmt, children, height = 200 }: { question: string; series: Series[]; data: Datum[]; x: string; fmt: (n: number) => string; children: ReactNode; height?: number }) {
  const [table, setTable] = useState(false); const id = useId();
  return <figure aria-labelledby={id} className="min-w-0"><figcaption className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1"><span id={id} className="font-medium">{question}</span>{series.length > 1 && series.map((s) => <span key={s.key} className="inline-flex items-center gap-1.5 text-sm text-ink-2"><span className="h-0.5 w-3.5 rounded" style={{ background: s.color }} />{s.label}</span>)}<Button tone="quiet" size="sm" className="-my-1 ml-auto" onClick={() => setTable(!table)}>{table ? 'Show chart' : 'Show table'}</Button></figcaption>
    {table ? <div className="overflow-auto" style={{ height }}><table className="w-full text-left text-sm"><thead><tr><th className="py-1 font-medium text-ink-3">Period</th>{series.map((s) => <th key={s.key} className="py-1 text-right font-medium text-ink-3">{s.label}</th>)}</tr></thead><tbody>{data.map((d, i) => <tr key={i} className="border-t border-line"><td className="py-1">{d[x]}</td>{series.map((s) => <td key={s.key} className="num py-1 text-right">{fmt(Number(d[s.key]))}</td>)}</tr>)}</tbody></table></div> : <div style={{ height }}>{children}</div>}</figure>;
}
const Tip = ({ active, payload, label, series, fmt }: { active?: boolean; payload?: { dataKey: string; value: number }[]; label?: string; series: Series[]; fmt: (n: number) => string }) => !active || !payload?.length ? null : <div className="rounded-lg border border-line bg-surface px-3 py-2 text-sm shadow-lg"><p className="mb-1 font-medium">{label}</p>{series.map((s) => <p key={s.key} className="flex items-center gap-2"><span className="size-2 rounded-full" style={{ background: s.color }} />{s.label}<span className="num ml-auto pl-4 font-medium">{fmt(payload.find((p) => p.dataKey === s.key)?.value ?? 0)}</span></p>)}</div>;
export function TimeChart({ question, data, x, series, fmt = String, height = 200 }: { question: string; data: Datum[]; x: string; series: Series[]; fmt?: (n: number) => string; height?: number }) {
  return <Frame {...{ question, series, data, x, fmt, height }}><ResponsiveContainer><AreaChart data={data} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--line)" /><XAxis dataKey={x} {...axis} minTickGap={36} /><YAxis {...axis} width={54} allowDecimals={false} tickFormatter={fmt} tickCount={4} /><Tooltip content={<Tip series={series} fmt={fmt} />} cursor={{ stroke: 'var(--line-strong)' }} />
    {series.map((s) => <Area key={s.key} dataKey={s.key} name={s.label} type="linear" stroke={s.color} fill={s.color} fillOpacity={0.1} strokeWidth={2} strokeLinejoin="round" activeDot={{ r: 4, stroke: 'var(--surface)', strokeWidth: 2 }} isAnimationActive={false} />)}</AreaChart></ResponsiveContainer></Frame>;
}
export function ColumnChart({ question, data, x, series, fmt = String, height = 200 }: { question: string; data: Datum[]; x: string; series: Series; fmt?: (n: number) => string; height?: number }) {
  return <Frame {...{ question, series: [series], data, x, fmt, height }}><ResponsiveContainer><BarChart data={data} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--line)" /><XAxis dataKey={x} {...axis} minTickGap={8} /><YAxis {...axis} width={54} allowDecimals={false} tickFormatter={fmt} tickCount={4} /><Tooltip content={<Tip series={[series]} fmt={fmt} />} cursor={{ fill: 'var(--sunken)' }} /><Bar dataKey={series.key} name={series.label} fill={series.color} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} /></BarChart></ResponsiveContainer></Frame>;
}
/** Ranked horizontal bars in plain HTML: label, bar, one number. */
export function RankBars({ rows, fmt = String, empty }: { rows: { id: string; label: string; value: number; note?: string }[]; fmt?: (n: number) => string; empty: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.some((r) => r.value)) return <p className="py-6 text-center text-ink-2">{empty}</p>;
  return <ul className="space-y-2.5">{rows.map((r) => <li key={r.id} title={r.note}><div className="mb-1 flex justify-between gap-3 text-sm"><span className="truncate">{r.label}</span><span className="num font-medium">{fmt(r.value)}</span></div><div className="h-2"><div className="h-full rounded-r bg-[var(--series-1)]" style={{ width: `${Math.max(0.5, (r.value / max) * 100)}%` }} /></div></li>)}</ul>;
}
