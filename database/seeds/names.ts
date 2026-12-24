// Synthetic names, combined at random. Any resemblance to a real person is coincidental.
export const FIRST = ['Aarav', 'Aditi', 'Ananya', 'Arjun', 'Bhavya', 'Chirag', 'Devika', 'Dhruv', 'Esha', 'Farhan', 'Gauri', 'Harsh', 'Ishita', 'Jatin', 'Kavya', 'Kunal', 'Lavanya', 'Manav', 'Meera', 'Naina', 'Nikhil', 'Ojas', 'Pooja', 'Pranav', 'Rhea', 'Rohan', 'Saanvi', 'Sahil', 'Tara', 'Uday', 'Varun', 'Vidya', 'Yash', 'Zoya'];
export const LAST = ['Acharya', 'Bhat', 'Chandran', 'Desai', 'Fernandes', 'Ghosh', 'Hegde', 'Iyer', 'Joshi', 'Kapoor', 'Kulkarni', 'Lal', 'Menon', 'Nair', 'Oberoi', 'Pillai', 'Qureshi', 'Rana', 'Sengupta', 'Thomas', 'Varma', 'Wagh'];
/** mulberry32: small, fast, reproducible. Not for security. */
export function rng(seed: number) {
  let s = seed >>> 0;
  const next = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { next, int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)), pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)], chance: (p: number) => next() < p };
}
export type Rng = ReturnType<typeof rng>;
