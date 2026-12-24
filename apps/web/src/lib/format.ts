/** All times are shown in the festival's timezone, wherever the viewer is. */
let tz = 'Asia/Kolkata';
export const setTimezone = (z: string) => { tz = z; };
const f = (o: Intl.DateTimeFormatOptions) => (d: string | number | Date) => new Intl.DateTimeFormat('en-IN', { timeZone: tz, ...o }).format(new Date(d));
export const time = (d: string | number | Date) => f({ hour: 'numeric', minute: '2-digit', hour12: true })(d).replace(/\s?([ap])m/i, (_, x: string) => ` ${x.toLowerCase()}m`);
export const dayLong = f({ weekday: 'long', day: 'numeric', month: 'long' });
export const dayShort = f({ weekday: 'short', day: 'numeric', month: 'short' });
export const dateTime = (d: string | number | Date) => `${dayShort(d)}, ${time(d)}`;
export const range = (a: string | number, b: string | number) => `${time(a)} to ${time(b)}`;
export const dayKey = (d: string | number | Date) => new Date(d).toLocaleDateString('en-CA', { timeZone: tz });
export function ago(d: string | number) {
  const s = Math.max(0, Math.round((Date.now() - +new Date(d)) / 1000));
  return s < 45 ? 'just now' : s < 3600 ? `${Math.max(1, Math.round(s / 60))} min ago` : s < 86_400 ? `${Math.round(s / 3600)} h ago` : dayShort(d);
}
export const minutesUntil = (d: string) => Math.round((+new Date(d) - Date.now()) / 60_000);
export const until = (d: string) => { const m = minutesUntil(d); return m < 60 ? `in ${m} min` : m < 1440 ? `in ${Math.round(m / 60)} h` : dayShort(d); };
/** Wall-clock string in the festival timezone, for calendar grids and datetime-local inputs. */
export function toWall(d: string | number | Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(d)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
/** Inverse of toWall. */
export function fromWall(w: string) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(w)) return '';
  const guess = Date.parse(`${w.slice(0, 16)}:00Z`); const off = Date.parse(`${toWall(guess)}:00Z`) - guess;
  return new Date(guess - off).toISOString();
}
export const compact = (n: number) => n >= 10_000 ? new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n) : n.toLocaleString('en-IN');
export const title = (s: string) => { const t = s.replaceAll('_', ' '); return t[0].toUpperCase() + t.slice(1); };
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;
