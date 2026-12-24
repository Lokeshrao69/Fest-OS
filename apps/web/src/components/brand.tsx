import type { Interest } from '@festos/shared';
import { useId } from 'react';
/** An F drawn as a route joining three points: people, venues, operations. */
export function Mark({ size = 28 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="12 9 41 47" aria-hidden="true"><path d="M20 48V18h24M20 33h16" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" /><circle cx="44" cy="18" r="6.5" fill="#7d70ff" /><circle cx="36" cy="33" r="6.5" fill="#2fc4ae" /><circle cx="20" cy="48" r="6.5" fill="#f0b429" /></svg>;
}
export const Wordmark = ({ size = 26 }: { size?: number }) => <span className="inline-flex items-center gap-2 font-display text-xl font-bold tracking-tight"><Mark size={size} />FestOS</span>;

const PAIRS: Record<Interest, [string, string, string]> = {
  Music: ['#2a1fa8', '#ff8a5c', '#f7f3ea'], Dance: ['#8c1d5b', '#ffc75a', '#f7f3ea'], Technology: ['#0b3d5c', '#2fc4ae', '#f7f3ea'], Gaming: ['#1b1d3f', '#7d70ff', '#ffd166'], Entrepreneurship: ['#0d5a50', '#f0b429', '#f7f3ea'],
  Workshops: ['#7a3b10', '#ffb27a', '#fff3dd'], Sports: ['#155c2f', '#d8f05a', '#f7f3ea'], Art: ['#b5341f', '#ffd9a8', '#14162e'], Food: ['#a85a00', '#ffe08a', '#6d1f12'], Comedy: ['#e0a100', '#14162e', '#fff8e6'],
};
/** Generated poster art. Shapes come from the event id, so each event keeps one recognisable image without stock photos. */
export function Poster({ id, category, className = '' }: { id: string; category: Interest; className?: string }) {
  const clip = useId(); let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const r = (n: number) => { h = (h * 1664525 + 1013904223) >>> 0; return h % n; }; const [bg, a, b] = PAIRS[category] ?? PAIRS.Music; const kind = ['Music', 'Comedy'].includes(category) ? 0 : ['Dance', 'Sports', 'Food'].includes(category) ? 1 : ['Technology', 'Gaming', 'Workshops'].includes(category) ? 2 : 3;
  const cx = 60 + r(80); const cy = 40 + r(50);
  return <svg viewBox="0 0 200 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true" className={className}><clipPath id={clip}><rect width="200" height="120" /></clipPath><g clipPath={`url(#${clip})`}><rect width="200" height="120" fill={bg} />
    {kind === 0 && [86, 70, 54, 38, 22].map((q, i) => <circle key={q} cx={cx} cy={cy} r={q} fill={i % 2 ? bg : i === 4 ? b : a} opacity={i === 0 ? 0.35 : 1} />)}
    {kind === 1 && Array.from({ length: 7 }, (_, i) => <path key={i} d={`M${-20 + i * 34} 130 C ${i * 34} ${70 - r(40)}, ${30 + i * 30} ${90 - r(60)}, ${50 + i * 34} -10`} fill="none" stroke={i % 3 ? a : b} strokeWidth={6 + r(12)} strokeLinecap="round" />)}
    {kind === 2 && Array.from({ length: 24 }, (_, i) => { const s = r(4); return s ? <rect key={i} x={(i % 8) * 25 + 3} y={Math.floor(i / 8) * 40 + 3 + (s === 1 ? 14 : 0)} width={19} height={s === 1 ? 20 : 34} rx={s === 3 ? 10 : 2} fill={s === 2 ? b : a} opacity={s === 1 ? 0.55 : 1} /> : null; })}
    {kind === 3 && <><rect x={r(60)} y={20 + r(20)} width={90} height={70} fill={a} transform={`rotate(${r(30) - 15} 90 60)`} /><circle cx={120 + r(40)} cy={50 + r(30)} r={30} fill={b} /><path d={`M${r(40)} 120 L ${60 + r(30)} ${30 + r(30)} L ${130 + r(30)} 120 Z`} fill={bg} opacity=".75" /></>}
  </g></svg>;
}
