import type { CheckIn } from '../api/types';
import { newBadges, stats, weekNo, type Badge } from './badges';

// Wochenserie und Rückblicke. Gerechnet wird in der Zeit des Geräts, wie bei den Badges.

/** Erste Woche mit Wochenrückblick: Montag, 4. Januar 2027 */
export const RECAP_FROM = new Date(2027, 0, 4);
export const RECAP_YEAR_FROM = 2027;
const DAY = 86_400_000;

/** Montag 0 Uhr der Woche */
export function monday(d: Date) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

export interface Streak {
  /** Wochen in Folge mit Check-in, bis zu dieser oder (falls diese noch offen ist) bis zur letzten Woche */
  weeks: number;
  thisWeek: boolean;
  /** Sonntag, diese Woche noch nicht geschwommen, sonst reißt die Serie */
  atRisk: boolean;
}

export function streak(checkins: Pick<CheckIn, 'at'>[], now = new Date()): Streak {
  const weeks = new Set(checkins.map((c) => weekNo(new Date(c.at))));
  const cur = weekNo(now), thisWeek = weeks.has(cur);
  let w = thisWeek ? cur : cur - 1, n = 0;
  while (weeks.has(w)) n++, w--;
  return { weeks: n, thisWeek, atRisk: !thisWeek && n > 0 && now.getDay() === 0 };
}

export interface Period {
  kind: 'week' | 'year';
  /** eindeutig je Woche/Jahr, z. B. week-2027-01-04 */
  key: string;
  title: string;
  from: Date;
  to: Date;
}

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dm = (d: Date) => d.toLocaleDateString('de-DE', { day: 'numeric', month: 'long' });

/** Letzte abgeschlossene Woche (ab der ersten Woche 2027) */
export function lastWeek(now = new Date()): Period | null {
  const to = monday(now), from = new Date(to.getFullYear(), to.getMonth(), to.getDate() - 7);
  if (from < RECAP_FROM) return null;
  const end = new Date(to.getTime() - DAY);
  return { kind: 'week', key: `week-${ymd(from)}`, title: `Deine Woche · ${dm(from)} – ${dm(end)}`, from, to };
}

/** Jahresrückblick: vom 28. Dezember bis Ende Januar, ab 2027 */
export function lastYear(now = new Date()): Period | null {
  const y = now.getMonth() === 11 && now.getDate() >= 28 ? now.getFullYear() : now.getMonth() === 0 ? now.getFullYear() - 1 : 0;
  if (y < RECAP_YEAR_FROM) return null;
  return { kind: 'year', key: `year-${y}`, title: `Dein Bahnfrei-Jahr ${y}`, from: new Date(y, 0, 1), to: new Date(y + 1, 0, 1) };
}

export interface Recap extends Period {
  count: number;
  baths: number;
  newBaths: number;
  cities: number;
  countries: number;
  meters: number;
  minutes: number;
  top: { name: string; n: number } | null;
  badges: { badge: Badge; level: number }[];
  /** Wochenserie am Ende des Zeitraums */
  streak: number;
  /** Wochen mit Check-in (nur Jahr) */
  activeWeeks: number;
  bestMonth: string | null;
}

export function recap(all: CheckIn[], p: Period): Recap {
  const from = p.from.getTime(), to = p.to.getTime();
  const t = (c: CheckIn) => Date.parse(c.at);
  const inside = all.filter((c) => t(c) >= from && t(c) < to), before = all.filter((c) => t(c) < from), upto = all.filter((c) => t(c) < to);
  const known = new Set(before.map((c) => c.bath.id));
  const per = new Map<string, { name: string; n: number }>(), months = new Map<number, number>();
  for (const c of inside) {
    const x = per.get(c.bath.id) ?? per.set(c.bath.id, { name: c.bath.name, n: 0 }).get(c.bath.id)!;
    x.n++;
    const m = new Date(c.at).getMonth();
    months.set(m, (months.get(m) ?? 0) + 1);
  }
  const top = [...per.values()].sort((a, b) => b.n - a.n)[0] ?? null;
  const best = [...months.entries()].sort((a, b) => b[1] - a[1])[0];
  const s = stats(inside);
  return {
    ...p, count: inside.length, baths: s.baths, newBaths: new Set(inside.filter((c) => !known.has(c.bath.id)).map((c) => c.bath.id)).size,
    cities: s.cities, countries: s.countries, meters: s.meters, minutes: s.minutes, top: top && (p.kind === 'year' || top.n > 1) ? top : null,
    badges: newBadges(stats(before), stats(upto)), streak: streak(upto, new Date(to - 1)).weeks,
    activeWeeks: new Set(inside.map((c) => weekNo(new Date(c.at)))).size,
    bestMonth: best && p.kind === 'year' ? new Date(2000, best[0], 1).toLocaleDateString('de-DE', { month: 'long' }) : null,
  };
}
