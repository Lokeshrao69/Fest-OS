import type { VenueCategory } from './constants.ts';
/** Original fictional campus. Coordinates are map units; one unit is about 0.8 m. */
export interface CampusNode { id: string; x: number; y: number }
export const NODES: Record<string, CampusNode> = Object.fromEntries(([
  ['gate-north', 500, 52], ['gate-east', 948, 470], ['j-n', 500, 118], ['j-nw', 330, 218], ['j-c', 500, 240], ['j-ne', 690, 218], ['j-w', 330, 398], ['j-s', 500, 420], ['j-e', 690, 398], ['j-se', 800, 470], ['j-sw', 330, 520],
  ['main-auditorium', 205, 150], ['exhibition-hall', 420, 172], ['lecture-hall-101', 745, 120], ['seminar-hall-a', 880, 200], ['seminar-hall-b', 880, 310], ['workshop-lab', 735, 310],
  ['gaming-arena', 170, 345], ['food-court', 500, 330], ['open-air-theatre', 180, 530], ['sports-ground', 590, 545],
  ['stall-1', 412, 292], ['stall-2', 412, 366], ['stall-3', 588, 292], ['stall-4', 588, 366], ['stall-5', 330, 458], ['stall-6', 800, 420],
] as [string, number, number][]).map(([id, x, y]) => [id, { id, x, y }]));

/** Footpaths. `steps` marks stretches that are not step-free. */
export const PATHS: { a: string; b: string; steps?: boolean }[] = [
  { a: 'gate-north', b: 'j-n' }, { a: 'j-n', b: 'j-c' }, { a: 'j-n', b: 'j-nw' }, { a: 'j-n', b: 'j-ne' }, { a: 'j-nw', b: 'j-c' }, { a: 'j-ne', b: 'j-c' },
  { a: 'j-nw', b: 'main-auditorium' }, { a: 'j-nw', b: 'exhibition-hall' }, { a: 'j-n', b: 'exhibition-hall' }, { a: 'j-ne', b: 'lecture-hall-101' }, { a: 'j-ne', b: 'seminar-hall-a' }, { a: 'seminar-hall-a', b: 'seminar-hall-b', steps: true },
  { a: 'j-ne', b: 'workshop-lab' }, { a: 'workshop-lab', b: 'j-e' }, { a: 'workshop-lab', b: 'seminar-hall-b' }, { a: 'j-c', b: 'food-court' }, { a: 'food-court', b: 'j-s' }, { a: 'j-nw', b: 'j-w' }, { a: 'j-w', b: 'gaming-arena' },
  { a: 'j-w', b: 'j-s' }, { a: 'j-s', b: 'j-e' }, { a: 'j-ne', b: 'j-e' }, { a: 'j-e', b: 'j-se' }, { a: 'j-se', b: 'gate-east' }, { a: 'j-w', b: 'j-sw' }, { a: 'j-sw', b: 'open-air-theatre' }, { a: 'j-s', b: 'sports-ground' }, { a: 'j-sw', b: 'sports-ground', steps: true }, { a: 'j-se', b: 'sports-ground' },
  { a: 'stall-1', b: 'food-court' }, { a: 'stall-2', b: 'food-court' }, { a: 'stall-3', b: 'food-court' }, { a: 'stall-4', b: 'food-court' }, { a: 'stall-5', b: 'j-w' }, { a: 'stall-6', b: 'j-se' },
];
export const FOOTPRINTS: Record<string, { w: number; h: number; round?: boolean }> = {
  'main-auditorium': { w: 170, h: 104 }, 'exhibition-hall': { w: 108, h: 72 }, 'lecture-hall-101': { w: 122, h: 72 }, 'seminar-hall-a': { w: 110, h: 72 }, 'seminar-hall-b': { w: 110, h: 72 }, 'workshop-lab': { w: 108, h: 74 },
  'gaming-arena': { w: 122, h: 84 }, 'food-court': { w: 116, h: 78 }, 'open-air-theatre': { w: 176, h: 108, round: true }, 'sports-ground': { w: 236, h: 100, round: true }, 'gate-north': { w: 78, h: 30 }, 'gate-east': { w: 60, h: 36 },
};
export const SERVICES: { kind: 'first_aid' | 'help' | 'exit'; label: string; x: number; y: number }[] = [
  { kind: 'first_aid', label: 'First aid, central', x: 600, y: 172 }, { kind: 'first_aid', label: 'First aid, south', x: 415, y: 480 },
  { kind: 'help', label: 'Help desk, north gate', x: 585, y: 62 }, { kind: 'help', label: 'Help desk, food court', x: 500, y: 392 },
  { kind: 'exit', label: 'Emergency exit, west', x: 48, y: 420 }, { kind: 'exit', label: 'Emergency exit, east', x: 958, y: 255 }, { kind: 'exit', label: 'Emergency exit, south', x: 380, y: 606 },
];
const UNIT_METRES = 0.8;
const WALK_M_PER_MIN = 75;

/** Dijkstra over the footpath graph. Returns null when no route exists. */
export function route(from: string, to: string, stepFree = false): { path: string[]; metres: number; minutes: number } | null {
  if (!NODES[from] || !NODES[to]) return null;
  const dist = new Map<string, number>([[from, 0]]);
  const prev = new Map<string, string>();
  const open = new Set([from]);
  const done = new Set<string>();
  while (open.size) {
    let cur = ''; let best = Infinity;
    for (const n of open) if (dist.get(n)! < best) { best = dist.get(n)!; cur = n; }
    if (cur === to) break;
    open.delete(cur); done.add(cur);
    for (const p of PATHS) {
      if (stepFree && p.steps) continue;
      const next = p.a === cur ? p.b : p.b === cur ? p.a : null;
      if (!next || done.has(next)) continue;
      const d = best + Math.hypot(NODES[cur].x - NODES[next].x, NODES[cur].y - NODES[next].y);
      if (d < (dist.get(next) ?? Infinity)) { dist.set(next, d); prev.set(next, cur); open.add(next); }
    }
  }
  if (!dist.has(to)) return null;
  const path = [to];
  while (path[0] !== from) path.unshift(prev.get(path[0])!);
  const metres = Math.round(dist.get(to)! * UNIT_METRES);
  return { path, metres, minutes: from === to ? 0 : Math.max(1, Math.round(metres / WALK_M_PER_MIN)) };
}
export const CATEGORY_LABEL: Record<VenueCategory, string> = {
  auditorium: 'Auditorium', lecture: 'Lecture hall', seminar: 'Seminar hall', lab: 'Workshop lab', arena: 'Arena', open_air: 'Open air', sports: 'Sports ground', food: 'Food court', exhibition: 'Exhibition hall', gate: 'Entry gate',
};
