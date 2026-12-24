import type { VenueCategory } from './constants.ts';
/**
 * Schematic of the BITS Pilani Hyderabad campus, drawn from the team's reference map. Positions are relative, not surveyed:
 * the academic side is enlarged so rooms stay readable, so walking times are approximate. One unit is taken as 0.8 m.
 */
export const MAP_SIZE = { w: 1000, h: 720 };
export interface CampusNode { id: string; x: number; y: number }
export const NODES: Record<string, CampusNode> = Object.fromEntries(([
  ['gate-north', 560, 42], ['gate-east', 948, 350],
  // Roads: Viper Lane along the north, the west loop, the academic corridor, the Rock Garden ring, and the hostel side.
  ['j-n', 560, 95], ['j-vn', 268, 70], ['j-nw', 55, 80], ['j-am', 268, 328], ['j-w', 55, 400], ['j-sw', 120, 560], ['j-aw', 268, 245], ['j-ac', 490, 245], ['j-wk', 268, 378], ['j-cs', 455, 378], ['j-ce', 620, 378],
  ['r-n', 755, 170], ['r-ne', 808, 192], ['r-e', 828, 250], ['r-se', 808, 308], ['r-s', 755, 330], ['r-sw', 702, 308], ['r-w', 682, 250], ['r-nw', 702, 192],
  ['j-m', 700, 430], ['j-e', 870, 350], ['j-er', 948, 420], ['j-se', 948, 575], ['j-s', 410, 595], ['j-ms', 690, 595], ['j-sa', 790, 585],
  ['main-auditorium', 175, 225], ['lecture-hall-101', 362, 190], ['seminar-hall-a', 175, 143], ['exhibition-hall', 362, 300], ['seminar-hall-b', 490, 300], ['workshop-lab', 170, 430],
  ['library-lawns', 622, 232], ['open-air-theatre', 172, 332], ['food-court', 690, 520], ['gaming-arena', 490, 190], ['sports-ground', 912, 645],
  // Stalls: three outside Mess 1, three in the academic block on the auditorium side.
  ['stall-1', 600, 495], ['stall-2', 600, 545], ['stall-3', 781, 520], ['stall-4', 320, 245], ['stall-5', 362, 245], ['stall-6', 404, 245],
] as [string, number, number][]).map(([id, x, y]) => [id, { id, x, y }]));

/** Walkable roads and paths. `steps` marks stretches that are not step-free. */
export const PATHS: { a: string; b: string; steps?: boolean }[] = [
  ...([['gate-north', 'j-n'], ['j-n', 'j-vn'], ['j-n', 'r-n'], ['j-vn', 'j-nw'], ['j-nw', 'j-w'], ['j-w', 'j-sw'], ['j-sw', 'j-s'], ['j-vn', 'j-aw'], ['j-aw', 'j-am'], ['j-am', 'j-wk'], ['j-wk', 'j-cs'], ['j-cs', 'j-ce'], ['j-ce', 'r-sw'], ['j-cs', 'j-s'],
    ['r-n', 'r-ne'], ['r-ne', 'r-e'], ['r-e', 'r-se'], ['r-se', 'r-s'], ['r-s', 'r-sw'], ['r-sw', 'r-w'], ['r-w', 'r-nw'], ['r-nw', 'r-n'], ['j-am', 'open-air-theatre'],
    ['j-aw', 'main-auditorium'], ['j-aw', 'stall-4'], ['stall-4', 'stall-5'], ['stall-5', 'stall-6'], ['stall-6', 'j-ac'], ['j-ac', 'library-lawns'], ['library-lawns', 'r-w'], ['j-n', 'library-lawns'], ['stall-5', 'lecture-hall-101'], ['stall-5', 'exhibition-hall'], ['seminar-hall-b', 'j-ce'],
    ['j-wk', 'workshop-lab'], ['workshop-lab', 'j-sw'], ['r-s', 'j-m'], ['j-m', 'food-court'], ['food-court', 'j-ms'], ['food-court', 'stall-1'], ['food-court', 'stall-2'], ['food-court', 'stall-3'], ['j-s', 'j-ms'], ['j-ms', 'j-sa'], ['j-ac', 'gaming-arena'], ['j-sa', 'j-se'], ['j-se', 'sports-ground'],
    ['r-se', 'j-e'], ['j-e', 'gate-east'], ['gate-east', 'j-er'], ['j-er', 'j-se']] as [string, string][]).map(([a, b]) => ({ a, b })),
  { a: 'j-ac', b: 'seminar-hall-b', steps: true },
  // The seminar hall is upstairs in the auditorium building. Lift access is unconfirmed, so it counts as steps.
  { a: 'main-auditorium', b: 'seminar-hall-a', steps: true },
];
export const FOOTPRINTS: Record<string, { w: number; h: number; round?: boolean }> = {
  'main-auditorium': { w: 150, h: 98 }, 'lecture-hall-101': { w: 120, h: 70 }, 'seminar-hall-a': { w: 150, h: 66 }, 'exhibition-hall': { w: 120, h: 70 }, 'seminar-hall-b': { w: 118, h: 70 }, 'workshop-lab': { w: 130, h: 80 },
  'library-lawns': { w: 92, h: 164, round: true }, 'open-air-theatre': { w: 144, h: 84, round: true }, 'food-court': { w: 130, h: 80 }, 'gaming-arena': { w: 118, h: 70 }, 'sports-ground': { w: 112, h: 96, round: true }, 'gate-north': { w: 84, h: 30 }, 'gate-east': { w: 60, h: 36 },
};
/** Places people steer by. They hold no events and have no occupancy. */
export const LANDMARKS: { label: string; x: number; y: number; w: number; h: number; labelY?: number; open?: boolean }[] = [
  { label: 'Academic block', x: 425, y: 236, w: 272, h: 216, labelY: 146 }, { label: 'Student Activity Centre', x: 758, y: 652, w: 162, h: 50 }, { label: 'Rock Garden', x: 755, y: 250, w: 0, h: 0, open: true }, { label: 'Hindu Temple', x: 662, y: 42, w: 100, h: 34 }, { label: 'Cafe Coffee Day', x: 365, y: 422, w: 120, h: 46 }, { label: "Domino's", x: 897, y: 215, w: 104, h: 46 },
  { label: 'Shankar Bhavan', x: 510, y: 510, w: 124, h: 92 }, { label: 'Gandhi Bhavan', x: 850, y: 440, w: 120, h: 58 }, { label: 'Connaught Place', x: 868, y: 530, w: 118, h: 42 }, { label: 'Meera Bhavan', x: 608, y: 652, w: 112, h: 50 },
];
export const SERVICES: { kind: 'first_aid' | 'help' | 'exit'; label: string; x: number; y: number }[] = [
  { kind: 'first_aid', label: 'First aid, library lawns, north end', x: 622, y: 169 }, { kind: 'first_aid', label: 'First aid, library lawns, south end', x: 622, y: 295 },
  { kind: 'help', label: 'Help desk, north gate', x: 494, y: 42 }, { kind: 'help', label: 'Help desk, Mess 1', x: 650, y: 440 },
  { kind: 'exit', label: 'Emergency exit, west', x: 28, y: 280 }, { kind: 'exit', label: 'Emergency exit, east', x: 972, y: 480 }, { kind: 'exit', label: 'Emergency exit, south', x: 300, y: 694 },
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
