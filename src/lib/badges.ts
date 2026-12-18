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
  /** Check-ins je Badtyp */
  types: Partial<Record<BathType, number>>;
  /** Verschiedene Bäder je Badtyp */
  typeBaths: Partial<Record<BathType, number>>;
  perBath: Record<string, number>;
  stamm: { id: string; n: number } | null;
  maxSame: number;
  meters: number;
  longest: number;
  minutes: number;
  early: number;
  late: number;
  cold: number;
  winter: number;
  newYear: number;
  tower: number;
  slides: number;
  sauna: number;
  gastro: number;
  notes: number;
  photos: number;
  pioneer: number;
  fullYear: boolean;
  allTypes: number;
  /** Längste Serie aufeinanderfolgender Kalenderwochen mit Check-in */
  weekStreak: number;
  /** Meiste verschiedene Bäder an einem Tag */
  bestDay: number;
  acceptedSuggestions: number;
}

/** Montag der Woche als Tageszahl – für Wochen-Serien */
export const weekNo = (d: Date) => Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000 + 3) / 7);

/** Alle Sammel-Zahlen aus den eigenen Check-ins. */
export function stats(checkins: CheckIn[], acceptedSuggestions = 0): Stats {
  const baths = new Set<string>(), cities = new Set<string>(), regions = new Set<string>(), countries = new Set<string>(), continents = new Set<string>();
  const types: Stats['types'] = {}, typeSets = new Map<BathType, Set<string>>(), perBath: Record<string, number> = {};
  const months = new Map<number, Set<number>>(), gastro = new Set<string>(), weeks = new Set<number>(), days = new Map<string, Set<string>>();
  let meters = 0, longest = 0, minutes = 0, early = 0, late = 0, cold = 0, winter = 0, newYear = 0, tower = 0, slides = 0, sauna = 0, notes = 0, photos = 0, pioneer = 0;
  for (const c of checkins) {
    const b = c.bath;
    baths.add(b.id);
    if (b.city) cities.add(`${b.city}|${b.countryCode}`);
    if (b.region) regions.add(`${b.region}|${b.countryCode}`);
    if (b.countryCode) countries.add(b.countryCode);
    if (b.continent) continents.add(b.continent);
    types[b.type] = (types[b.type] ?? 0) + 1;
    (typeSets.get(b.type) ?? typeSets.set(b.type, new Set()).get(b.type)!).add(b.id);
    perBath[b.id] = (perBath[b.id] ?? 0) + 1;
    const d = new Date(c.at), m = d.getMonth(), h = d.getHours();
    (months.get(d.getFullYear()) ?? months.set(d.getFullYear(), new Set()).get(d.getFullYear())!).add(m);
    weeks.add(weekNo(d));
    const day = d.toDateString();
    (days.get(day) ?? days.set(day, new Set()).get(day)!).add(b.id);
    meters += c.meters || 0;
    longest = Math.max(longest, c.meters || 0);
    minutes += c.dur || 0;
    if (h < 7) early++;
    if (h >= 20) late++;
    const outdoor = b.type === 'frei' || b.type === 'natur';
    if (c.req.temp === 'zu kalt' || (b.type === 'frei' && (m === 3 || m === 9))) cold++;
    if (outdoor && (m === 11 || m <= 1)) winter++;
    if (m === 0 && d.getDate() === 1) newYear++;
    if (c.act.includes('10-m-Turm')) tower++;
    if (c.act.includes('Rutsche')) slides++;
    if (c.act.includes('Sauna')) sauna++;
    if (c.opt['Gastronomie / Kiosk']) gastro.add(b.id);
    if (c.note?.trim()) notes++;
    photos += c.photos?.length ?? 0;
    if (c.firstInBath) pioneer++;
  }
  let weekStreak = 0, run = 0, prev = NaN;
  for (const w of [...weeks].sort((a, b) => a - b)) {
    run = w === prev + 1 ? run + 1 : 1;
    weekStreak = Math.max(weekStreak, run);
    prev = w;
  }
  const typeBaths: Stats['typeBaths'] = {};
  for (const [t, set] of typeSets) typeBaths[t] = set.size;
  const top = Object.entries(perBath).sort((a, b) => b[1] - a[1])[0];
  return {
    count: checkins.length, baths: baths.size, cities: cities.size, regions: regions.size, countries: countries.size,
    continents: continents.size, countrySet: countries, types, typeBaths, perBath, stamm: top ? { id: top[0], n: top[1] } : null,
    maxSame: top ? top[1] : 0, meters, longest, minutes, early, late, cold, winter, newYear, tower, slides, sauna,
    gastro: gastro.size, notes, photos, pioneer,
    fullYear: [...months.values()].some((x) => x.size === 12), allTypes: MAIN_TYPES.filter((t) => types[t]).length,
    weekStreak, bestDay: Math.max(0, ...[...days.values()].map((x) => x.size)), acceptedSuggestions,
  };
}

export type BadgeGroup = 'Sammeln' | 'Badtypen' | 'Treue' | 'Schwimmen' | 'Abenteuer' | 'Gemeinschaft';
export const BADGE_GROUPS: BadgeGroup[] = ['Sammeln', 'Badtypen', 'Treue', 'Schwimmen', 'Abenteuer', 'Gemeinschaft'];

export interface Badge {
  id: string;
  name: string;
  icon: IconName;
  group: BadgeGroup;
  text: string;
  value: (s: Stats) => number;
  /** Schwellen je Bahn (Stufe), höchstens 8 – wie die Bahnen eines Beckens */
  tiers: number[];
  unit?: string;
  /** Bedingung erst nach dem Freischalten zeigen */
  secret?: boolean;
}

export const MAX_LANES = 8;

// Vielfalt zählt mehr als Wiederholung. Sammel-Badges hängen nur an echten GPS-Check-ins.
// Die Stufen heißen Bahnen: Bahn 1 ist der Einstieg, Bahn 8 schaffen nur die Ausdauerndsten.
export const BADGES: Badge[] = [
  // Sammeln
  { id: 'erster', group: 'Sammeln', name: 'Erster Sprung', icon: 'wave', text: 'Erster Check-in', value: (s) => s.count, tiers: [1] },
  { id: 'sammler', group: 'Sammeln', name: 'Bädersammler', icon: 'pool', text: 'Verschiedene Bäder', value: (s) => s.baths, tiers: [3, 10, 25, 50, 100, 200, 350, 500], unit: 'Bäder' },
  { id: 'staedte', group: 'Sammeln', name: 'Städtehopper', icon: 'city', text: 'Bäder in verschiedenen Städten', value: (s) => s.cities, tiers: [3, 10, 20, 40, 75, 125, 200, 300], unit: 'Städte' },
  { id: 'regionen', group: 'Sammeln', name: 'Regionenrunde', icon: 'flag', text: 'Bäder in verschiedenen Bundesländern bzw. Regionen', value: (s) => s.regions, tiers: [2, 4, 8, 12, 16, 25, 40, 60], unit: 'Regionen' },
  { id: 'welt', group: 'Sammeln', name: 'Weltenschwimmer', icon: 'map', text: 'Bäder in verschiedenen Ländern', value: (s) => s.countries, tiers: [2, 3, 5, 8, 12, 16, 20, 25], unit: 'Länder' },
  { id: 'kontinent', group: 'Sammeln', name: 'Kontinentalbecken', icon: 'globe', text: 'Bäder auf verschiedenen Kontinenten', value: (s) => s.continents, tiers: [2, 3, 4, 5, 6], unit: 'Kontinente' },
  { id: 'tagestour', group: 'Sammeln', name: 'Bädertour', icon: 'locate', text: 'Verschiedene Bäder an einem einzigen Tag', value: (s) => s.bestDay, tiers: [2, 3, 4, 5], unit: 'Bäder' },
  // Badtypen
  { id: 'allrounder', group: 'Badtypen', name: 'Allrounder', icon: 'badge', text: 'Jeden Badtyp mindestens einmal', value: (s) => s.allTypes, tiers: [5], unit: 'Badtypen' },
  { id: 'hallen', group: 'Badtypen', name: 'Hallenheld', icon: 'pool', text: 'Verschiedene Hallenbäder', value: (s) => s.typeBaths.hallen ?? 0, tiers: [3, 10, 25, 50, 100, 200], unit: 'Hallenbäder' },
  { id: 'frei', group: 'Badtypen', name: 'Freibadfan', icon: 'sun', text: 'Verschiedene Freibäder', value: (s) => s.typeBaths.frei ?? 0, tiers: [3, 10, 25, 50, 100, 200], unit: 'Freibäder' },
  { id: 'natur', group: 'Badtypen', name: 'Seebad-Seele', icon: 'tree', text: 'Verschiedene Natur-, See- und Strandbäder', value: (s) => s.typeBaths.natur ?? 0, tiers: [2, 5, 10, 25, 50, 100], unit: 'Naturbäder' },
  { id: 'therme', group: 'Badtypen', name: 'Thermenkenner', icon: 'steam', text: 'Verschiedene Thermen', value: (s) => s.typeBaths.therme ?? 0, tiers: [2, 5, 10, 25, 50], unit: 'Thermen' },
  { id: 'spass', group: 'Badtypen', name: 'Spaßbadprofi', icon: 'slide', text: 'Verschiedene Spaßbäder', value: (s) => s.typeBaths.spass ?? 0, tiers: [2, 5, 10, 20, 40], unit: 'Spaßbäder' },
  // Treue
  { id: 'dauergast', group: 'Treue', name: 'Dauergast', icon: 'checkin', text: 'Check-ins insgesamt', value: (s) => s.count, tiers: [10, 25, 50, 100, 200, 365, 500, 1000], unit: 'Check-ins' },
  { id: 'stammgast', group: 'Treue', name: 'Stammgast', icon: 'bookmark', text: 'Check-ins im selben Bad', value: (s) => s.maxSame, tiers: [5, 10, 25, 50, 100, 200, 365], unit: 'Check-ins' },
  { id: 'serie', group: 'Treue', name: 'Wochenserie', icon: 'calendar', text: 'Aufeinanderfolgende Wochen mit mindestens einem Check-in', value: (s) => s.weekStreak, tiers: [2, 4, 8, 12, 26, 52], unit: 'Wochen' },
  { id: 'ganzjahr', group: 'Treue', name: 'Ganzjährig', icon: 'calendar', text: 'In jedem Monat eines Jahres eingecheckt', value: (s) => (s.fullYear ? 1 : 0), tiers: [1], secret: true },
  { id: 'frueh', group: 'Treue', name: 'Frühschwimmer', icon: 'clock', text: 'Check-ins vor 7 Uhr', value: (s) => s.early, tiers: [1, 5, 10, 25, 50, 100], unit: 'Check-ins' },
  { id: 'nacht', group: 'Treue', name: 'Nachtschwimmer', icon: 'moon', text: 'Check-ins ab 20 Uhr', value: (s) => s.late, tiers: [1, 5, 10, 25, 50], unit: 'Check-ins' },
  // Schwimmen (Selbstangaben)
  { id: 'km', group: 'Schwimmen', name: 'Kilometerfresser', icon: 'watch', text: 'Geschwommene Strecke gesamt', value: (s) => Math.floor(s.meters / 1000), tiers: [5, 10, 25, 50, 100, 250, 500, 1000], unit: 'km' },
  { id: 'strecke', group: 'Schwimmen', name: 'Langstrecke', icon: 'wave', text: 'Längste Strecke an einem Tag', value: (s) => s.longest, tiers: [1000, 2000, 3000, 5000, 7500, 10000], unit: 'm' },
  { id: 'ausdauer', group: 'Schwimmen', name: 'Ausdauer', icon: 'clock', text: 'Stunden im Wasser', value: (s) => Math.floor(s.minutes / 60), tiers: [5, 10, 25, 50, 100, 250, 500], unit: 'Stunden' },
  { id: 'turm', group: 'Schwimmen', name: 'Turmspringer', icon: 'tower', text: '10-m-Turm gesprungen', value: (s) => s.tower, tiers: [1, 5, 10, 25], unit: 'Sprünge' },
  { id: 'rutsche', group: 'Schwimmen', name: 'Rutschenkönig', icon: 'slide', text: 'Besuche mit Rutsche', value: (s) => s.slides, tiers: [1, 5, 10, 25, 50, 100], unit: 'Besuche' },
  { id: 'sauna', group: 'Schwimmen', name: 'Saunagänger', icon: 'steam', text: 'Besuche mit Sauna', value: (s) => s.sauna, tiers: [1, 5, 10, 25, 50, 100], unit: 'Besuche' },
  // Abenteuer
  { id: 'eis', group: 'Abenteuer', name: 'Eisbader', icon: 'temp', text: '„Zu kalt“ oder Freibad im April/Oktober', value: (s) => s.cold, tiers: [1, 3, 5, 10, 20, 40], unit: 'Check-ins' },
  { id: 'winter', group: 'Abenteuer', name: 'Winterschwimmer', icon: 'temp', text: 'Frei- oder Naturbad zwischen Dezember und Februar', value: (s) => s.winter, tiers: [1, 3, 10], secret: true },
  { id: 'neujahr', group: 'Abenteuer', name: 'Neujahrsschwimmer', icon: 'sun', text: 'Am 1. Januar schwimmen gewesen', value: (s) => s.newYear, tiers: [1], secret: true },
  { id: 'pionier', group: 'Abenteuer', name: 'Pionier', icon: 'flag', text: 'Als erste Person in einem Bad eingecheckt', value: (s) => s.pioneer, tiers: [1, 3, 5, 10, 25, 50], unit: 'Bäder', secret: true },
  // Gemeinschaft
  { id: 'kritiker', group: 'Gemeinschaft', name: 'Bäderkritiker', icon: 'pen', text: 'Check-ins mit Notiz', value: (s) => s.notes, tiers: [5, 10, 25, 50, 100, 250], unit: 'Notizen' },
  { id: 'fotograf', group: 'Gemeinschaft', name: 'Bildchronist', icon: 'camera', text: 'Hochgeladene Fotos', value: (s) => s.photos, tiers: [1, 10, 25, 50, 100], unit: 'Fotos' },
  { id: 'pommes', group: 'Gemeinschaft', name: 'Pommes-Kritiker', icon: 'fries', text: 'Gastronomie in verschiedenen Bädern bewertet', value: (s) => s.gastro, tiers: [3, 10, 25, 50, 100], unit: 'Bäder' },
  { id: 'kartograf', group: 'Gemeinschaft', name: 'Kartograf', icon: 'map', text: 'Angenommene Vorschläge für Bäder', value: (s) => s.acceptedSuggestions, tiers: [1, 5, 10, 25, 50], unit: 'Vorschläge' },
];

/** Bezeichnung einer Stufe: „Bahn 3“; bei Einzel-Badges einfach „Geschafft“ */
export const laneName = (b: Badge, level: number) => (b.tiers.length === 1 ? 'Geschafft' : `Bahn ${level}`);

export interface BadgeState {
  value: number;
  level: number;
  levels: number;
  next?: number;
  /** Fortschritt zur nächsten Bahn, 0–1 */
  progress: number;
  max: boolean;
}

export function badgeState(b: Badge, s: Stats): BadgeState {
  const value = b.value(s);
  const level = b.tiers.filter((t) => value >= t).length;
  const max = level === b.tiers.length;
  const from = level ? b.tiers[level - 1] : 0, to = b.tiers[level];
  return { value, level, levels: b.tiers.length, next: to, max, progress: max ? 1 : Math.max(0, Math.min(1, (value - from) / (to - from))) };
}

/** Badges, die mit dem neuen Stand eine Bahn höher sind. */
export function newBadges(before: Stats, after: Stats): { badge: Badge; level: number }[] {
  return BADGES.map((badge) => ({ badge, level: badgeState(badge, after).level, was: badgeState(badge, before).level }))
    .filter((x) => x.level > x.was)
    .map(({ badge, level }) => ({ badge, level }));
}
