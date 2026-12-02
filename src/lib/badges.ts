import { MAIN_TYPES, type BathType, type CheckIn } from '../api/types';
import type { IconName } from './icons';

export interface Stats {
  count: number;
  baths: number;
  cities: number;
  regions: number;
  countries: number;
  continents: number;
  countrySet: Set<string>;
  types: Partial<Record<BathType, number>>;
  perBath: Record<string, number>;
  stamm: { id: string; n: number } | null;
  maxSame: number;
  meters: number;
  longest: number;
  early: number;
  cold: number;
  tower: number;
  gastro: number;
  pioneer: number;
  fullYear: boolean;
  allTypes: number;
  acceptedSuggestions: number;
}

/** Alle Sammel-Zahlen aus den eigenen Check-ins. */
export function stats(checkins: CheckIn[], acceptedSuggestions = 0): Stats {
  const baths = new Set<string>(), cities = new Set<string>(), regions = new Set<string>(), countries = new Set<string>(), continents = new Set<string>();
  const types: Stats['types'] = {}, perBath: Record<string, number> = {}, months = new Map<number, Set<number>>(), gastro = new Set<string>();
  let meters = 0, longest = 0, early = 0, cold = 0, tower = 0, pioneer = 0;
  for (const c of checkins) {
    const b = c.bath;
    baths.add(b.id);
    if (b.city) cities.add(`${b.city}|${b.countryCode}`);
    if (b.region) regions.add(`${b.region}|${b.countryCode}`);
    if (b.countryCode) countries.add(b.countryCode);
    if (b.continent) continents.add(b.continent);
    types[b.type] = (types[b.type] ?? 0) + 1;
    perBath[b.id] = (perBath[b.id] ?? 0) + 1;
    const d = new Date(c.at);
    (months.get(d.getFullYear()) ?? months.set(d.getFullYear(), new Set()).get(d.getFullYear())!).add(d.getMonth());
    meters += c.meters || 0;
    longest = Math.max(longest, c.meters || 0);
    if (d.getHours() < 7) early++;
    if (c.req.temp === 'zu kalt' || (b.type === 'frei' && (d.getMonth() === 3 || d.getMonth() === 9))) cold++;
    if (c.act.includes('10-m-Turm')) tower++;
    if (c.opt['Gastronomie / Kiosk']) gastro.add(b.id);
    if (c.firstInBath) pioneer++;
  }
  const top = Object.entries(perBath).sort((a, b) => b[1] - a[1])[0];
  return {
    count: checkins.length, baths: baths.size, cities: cities.size, regions: regions.size, countries: countries.size,
    continents: continents.size, countrySet: countries, types, perBath, stamm: top ? { id: top[0], n: top[1] } : null,
    maxSame: top ? top[1] : 0, meters, longest, early, cold, tower, gastro: gastro.size, pioneer,
    fullYear: [...months.values()].some((s) => s.size === 12), allTypes: MAIN_TYPES.filter((t) => types[t]).length,
    acceptedSuggestions,
  };
}

export interface Badge {
  id: string;
  name: string;
  icon: IconName;
  text: string;
  value: (s: Stats) => number;
  /** Schwellen für Bronze, Silber, Gold (oder eine einzige) */
  tiers: number[];
  unit?: string;
  /** Bedingung erst nach dem Freischalten zeigen */
  secret?: boolean;
}

// Vielfalt zählt mehr als Wiederholung. Sammel-Badges hängen nur an echten GPS-Check-ins.
// Noch ohne Auswertung: „Badegruppe“ und „Saisonstarter“ (brauchen Daten anderer Personen).
export const BADGES: Badge[] = [
  { id: 'erster', name: 'Erster Sprung', icon: 'wave', text: 'Erster Check-in', value: (s) => s.count, tiers: [1] },
  { id: 'sammler', name: 'Bädersammler', icon: 'pool', text: 'Verschiedene Bäder', value: (s) => s.baths, tiers: [5, 25, 100] },
  { id: 'staedte', name: 'Städtehopper', icon: 'city', text: 'Bäder in verschiedenen Städten', value: (s) => s.cities, tiers: [5, 20, 50] },
  { id: 'welt', name: 'Weltenschwimmer', icon: 'map', text: 'Bäder in verschiedenen Ländern', value: (s) => s.countries, tiers: [3, 10, 25] },
  { id: 'kontinent', name: 'Kontinentalbecken', icon: 'globe', text: 'Bäder auf verschiedenen Kontinenten', value: (s) => s.continents, tiers: [2, 4, 6] },
  { id: 'allrounder', name: 'Allrounder', icon: 'badge', text: 'Jeden Badtyp mindestens einmal', value: (s) => s.allTypes, tiers: [5], unit: 'Badtypen' },
  { id: 'stammgast', name: 'Stammgast', icon: 'flag', text: 'Check-ins im selben Bad', value: (s) => s.maxSame, tiers: [10, 50, 100] },
  { id: 'frueh', name: 'Frühschwimmer', icon: 'clock', text: 'Check-ins vor 7 Uhr', value: (s) => s.early, tiers: [1, 10, 30] },
  { id: 'eis', name: 'Eisbader', icon: 'temp', text: '„Zu kalt“ oder Freibad im April/Oktober', value: (s) => s.cold, tiers: [1, 5, 15] },
  { id: 'ganzjahr', name: 'Ganzjährig', icon: 'calendar', text: 'In jedem Monat eines Jahres eingecheckt', value: (s) => (s.fullYear ? 1 : 0), tiers: [1], secret: true },
  { id: 'km', name: 'Kilometerfresser', icon: 'watch', text: 'Geschwommene Strecke gesamt', value: (s) => Math.floor(s.meters / 1000), tiers: [10, 100, 500], unit: 'km' },
  { id: 'turm', name: 'Turmspringer', icon: 'tower', text: '10-m-Turm als gemacht angegeben', value: (s) => s.tower, tiers: [1] },
  { id: 'pommes', name: 'Pommes-Kritiker', icon: 'fries', text: 'Gastronomie in 10 Bädern bewertet', value: (s) => s.gastro, tiers: [10], unit: 'Bäder' },
  { id: 'pionier', name: 'Pionier', icon: 'flag', text: 'Als erste Person in einem Bad eingecheckt', value: (s) => s.pioneer, tiers: [1], secret: true },
  { id: 'kartograf', name: 'Kartograf', icon: 'pen', text: 'Angenommene Vorschläge für Bäder', value: (s) => s.acceptedSuggestions, tiers: [1, 10, 50], unit: 'Vorschläge' },
];

export const TIER_NAMES = ['Bronze', 'Silber', 'Gold'];

export interface BadgeState {
  value: number;
  level: number;
  next?: number;
  max: boolean;
}

export function badgeState(b: Badge, s: Stats): BadgeState {
  const value = b.value(s);
  const level = b.tiers.filter((t) => value >= t).length;
  return { value, level, next: b.tiers[level], max: level === b.tiers.length };
}

/** Badges, die mit dem neuen Stand eine Stufe höher sind. */
export function newBadges(before: Stats, after: Stats): { badge: Badge; level: number }[] {
  return BADGES.map((badge) => ({ badge, level: badgeState(badge, after).level, was: badgeState(badge, before).level }))
    .filter((x) => x.level > x.was)
    .map(({ badge, level }) => ({ badge, level }));
}
