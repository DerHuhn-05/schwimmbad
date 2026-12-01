import { MAIN_TYPES } from "./constants.js";

/**
 * Rechnet alle Sammel-Zahlen aus der Liste der eigenen Check-ins aus.
 * Ein Check-in: { bath_id, bath: {type, city, region, country_code, continent}, ts, req, opt, act, meters, first_in_bath }
 */
export function stats(checkins) {
  const baths = new Set(), cities = new Set(), regions = new Set(), countries = new Set(), conts = new Set();
  const types = {}, perBath = {}, months = {}, gastro = new Set();
  let meters = 0, longest = 0, early = 0, cold = 0, tower = 0, pioneer = 0;
  for (const c of checkins) {
    const b = c.bath;
    if (!b) continue;
    baths.add(c.bath_id);
    if (b.city) cities.add(b.city + "|" + b.country_code);
    if (b.region) regions.add(b.region + "|" + b.country_code);
    if (b.country_code) countries.add(b.country_code);
    if (b.continent) conts.add(b.continent);
    types[b.type] = (types[b.type] || 0) + 1;
    perBath[c.bath_id] = (perBath[c.bath_id] || 0) + 1;
    const d = new Date(c.ts);
    (months[d.getFullYear()] ||= new Set()).add(d.getMonth());
    const m = +c.meters || 0;
    meters += m;
    longest = Math.max(longest, m);
    if (d.getHours() < 7) early++;
    if (c.req?.temp === "zu kalt" || (b.type === "frei" && (d.getMonth() === 3 || d.getMonth() === 9))) cold++;
    if ((c.act || []).includes("10-m-Turm")) tower++;
    if (c.opt?.["Gastronomie / Kiosk"]) gastro.add(c.bath_id);
    if (c.first_in_bath) pioneer++;
  }
  const top = Object.entries(perBath).sort((a, b) => b[1] - a[1])[0];
  return {
    count: checkins.length,
    baths: baths.size,
    cities: cities.size,
    regions: regions.size,
    countries: countries.size,
    conts: conts.size,
    countrySet: countries,
    types,
    perBath,
    stamm: top ? { id: top[0], n: top[1] } : null,
    maxSame: top ? top[1] : 0,
    meters,
    longest,
    early,
    cold,
    tower,
    gastro: gastro.size,
    pioneer,
    fullYear: Object.values(months).some((s) => s.size === 12),
    allTypes: MAIN_TYPES.filter((t) => types[t]).length,
  };
}

/** Badges: Vielfalt zählt mehr als Wiederholung. t = Schwellen für Bronze/Silber/Gold. */
export const BADGES = [
  { id: "erster", n: "Erster Sprung", ic: "wave", d: "Erster Check-in", v: (s) => s.count, t: [1] },
  { id: "sammler", n: "Bädersammler", ic: "pool", d: "Verschiedene Bäder", v: (s) => s.baths, t: [5, 25, 100] },
  { id: "staedte", n: "Städtehopper", ic: "city", d: "Bäder in verschiedenen Städten", v: (s) => s.cities, t: [5, 20, 50] },
  { id: "welt", n: "Weltenschwimmer", ic: "map", d: "Bäder in verschiedenen Ländern", v: (s) => s.countries, t: [3, 10, 25] },
  { id: "kontinent", n: "Kontinentalbecken", ic: "globe", d: "Bäder auf verschiedenen Kontinenten", v: (s) => s.conts, t: [2, 4, 6] },
  { id: "allrounder", n: "Allrounder", ic: "badge", d: "Jeden Badtyp mindestens einmal", v: (s) => s.allTypes, t: [5], unit: "Badtypen" },
  { id: "stammgast", n: "Stammgast", ic: "flag", d: "Check-ins im selben Bad", v: (s) => s.maxSame, t: [10, 50, 100] },
  { id: "frueh", n: "Frühschwimmer", ic: "clock", d: "Check-ins vor 7 Uhr", v: (s) => s.early, t: [1, 10, 30] },
  { id: "eis", n: "Eisbader", ic: "temp", d: "„Zu kalt“ oder Freibad im April/Oktober", v: (s) => s.cold, t: [1, 5, 15] },
  { id: "ganzjahr", n: "Ganzjährig", ic: "calendar", d: "In jedem Monat eines Jahres eingecheckt", v: (s) => (s.fullYear ? 1 : 0), t: [1], hide: true },
  { id: "km", n: "Kilometerfresser", ic: "watch", d: "Geschwommene Strecke gesamt", v: (s) => Math.floor(s.meters / 1000), t: [10, 100, 500], unit: "km" },
  { id: "turm", n: "Turmspringer", ic: "tower", d: "10-m-Turm als gemacht angegeben", v: (s) => s.tower, t: [1] },
  { id: "pommes", n: "Pommes-Kritiker", ic: "fries", d: "Gastronomie in 10 Bädern bewertet", v: (s) => s.gastro, t: [10], unit: "Bäder" },
  { id: "pionier", n: "Pionier", ic: "flag", d: "Als erste Person in einem Bad eingecheckt", v: (s) => s.pioneer, t: [1], hide: true },
  { id: "kartograf", n: "Kartograf", ic: "pen", d: "Angenommene Vorschläge für Bäder", v: (s) => s.acceptedSuggestions || 0, t: [1, 10, 50], unit: "Vorschläge" },
  { id: "gruppe", n: "Badegruppe", ic: "group", d: "Mit mindestens 3 Freunden am selben Tag im selben Bad", v: (s) => s.groupDays || 0, t: [1], hide: true },
];

export function badgeState(b, s) {
  const v = b.v(s);
  let lvl = 0;
  b.t.forEach((x, i) => {
    if (v >= x) lvl = i + 1;
  });
  return { v, lvl, next: b.t[lvl], max: lvl === b.t.length };
}

export const badgeLevels = (s) => Object.fromEntries(BADGES.map((b) => [b.id, badgeState(b, s).lvl]));

/** Welche Badges sind durch den neuen Stand gestiegen? */
export function newBadges(before, after) {
  return BADGES.filter((b) => after[b.id] > before[b.id]).map((b) => ({ b, l: after[b.id] }));
}
