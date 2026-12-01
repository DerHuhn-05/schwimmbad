import { DAY, HOUR } from "../lib/util.js";

// Beispielbäder für den Demo-Modus. In der echten App kommen die Bäder per OSM-Import
// (scripts/import-osm.mjs) in die Tabelle `baths`.
const B = (id, name, type, city, region, country_code, continent, lat, lng, r, features, extra = {}) => ({
  id, name, type, city, region, country_code, continent, lat, lng, r, features, seasonal: false, access: null, ...extra,
});

export const DEMO_BATHS = [
  B("agrippabad", "Agrippabad", "hallen", "Köln", "Nordrhein-Westfalen", "DE", "Europa", 50.9327, 6.9497, 60, ["Sportbecken 25 m", "Sprungturm 1/3/5 m", "Sauna", "Kinderbecken"]),
  B("stadionbad", "Stadionbad", "frei", "Köln", "Nordrhein-Westfalen", "DE", "Europa", 50.9353, 6.874, 150, ["Sportbecken 50 m", "Sprungturm 1/3/5/10 m", "Rutsche", "Kinderbecken"], { seasonal: true }),
  B("zollstockbad", "Zollstockbad", "frei", "Köln", "Nordrhein-Westfalen", "DE", "Europa", 50.9038, 6.9467, 100, ["Sportbecken 50 m", "Kinderbecken"], { seasonal: true }),
  B("lentpark", "Lentpark", "hallen", "Köln", "Nordrhein-Westfalen", "DE", "Europa", 50.958, 6.955, 70, ["Sportbecken 50 m", "Außenbecken", "Sauna"]),
  B("claudius", "Claudius Therme", "therme", "Köln", "Nordrhein-Westfalen", "DE", "Europa", 50.9417, 6.9935, 120, ["Außenbecken", "Sauna"]),
  B("fuehlinger", "Fühlinger See", "natur", "Köln", "Nordrhein-Westfalen", "DE", "Europa", 51.03, 6.93, 400, []),
  B("aqualand", "Aqualand", "spass", "Köln", "Nordrhein-Westfalen", "DE", "Europa", 51.013, 6.892, 120, ["Rutsche", "Wellenbecken", "Außenbecken", "Sauna"]),
  B("hotelrhein", "Hotelbad Rheinblick (Beispiel)", "hotel", "Köln", "Nordrhein-Westfalen", "DE", "Europa", 50.941, 6.962, 30, ["Sauna"], { access: "Nur für Hotelgäste" }),
  B("westbad", "Westbad", "hallen", "München", "Bayern", "DE", "Europa", 48.1386, 11.5149, 90, ["Sportbecken 25 m", "Wellenbecken", "Außenbecken", "Sauna"]),
  B("olympia", "Olympia-Schwimmhalle", "hallen", "München", "Bayern", "DE", "Europa", 48.1749, 11.5507, 90, ["Sportbecken 50 m", "Sprungturm 1/3/5/10 m", "Sauna"]),
  B("volksbad", "Müller’sches Volksbad", "hallen", "München", "Bayern", "DE", "Europa", 48.1317, 11.5852, 50, ["Sauna"]),
  B("tropical", "Tropical Islands", "spass", "Krausnick", "Brandenburg", "DE", "Europa", 52.036, 13.747, 300, ["Rutsche", "Wellenbecken", "Sauna"]),
  B("amalienbad", "Amalienbad", "hallen", "Wien", "Wien", "AT", "Europa", 48.1749, 16.3791, 50, ["Sportbecken 25 m", "Sprungturm 1/3/5/10 m", "Sauna"]),
  B("gaensehaeufel", "Gänsehäufel", "natur", "Wien", "Wien", "AT", "Europa", 48.216, 16.444, 300, ["Kinderbecken", "Rutsche"], { seasonal: true }),
  B("szechenyi", "Széchenyi-Heilbad", "therme", "Budapest", "Budapest", "HU", "Europa", 47.5186, 19.0823, 120, ["Außenbecken", "Sauna"]),
  B("letzigraben", "Freibad Letzigraben", "frei", "Zürich", "Zürich", "CH", "Europa", 47.378, 8.499, 120, ["Sportbecken 50 m", "Sprungturm 1/3/5/10 m"], { seasonal: true }),
  B("zuiderbad", "Zuiderbad", "hallen", "Amsterdam", "Noord-Holland", "NL", "Europa", 52.355, 4.886, 40, ["Sportbecken 25 m"]),
  B("josephine", "Piscine Joséphine Baker", "hallen", "Paris", "Île-de-France", "FR", "Europa", 48.836, 2.377, 50, ["Sportbecken 25 m", "Außenbecken"]),
  B("montjuic", "Piscina Municipal de Montjuïc", "frei", "Barcelona", "Katalonien", "ES", "Europa", 41.366, 2.158, 70, ["Sprungturm 1/3/5/10 m"], { seasonal: true }),
  B("laugardal", "Laugardalslaug", "frei", "Reykjavík", "Höfuðborgarsvæðið", "IS", "Europa", 64.146, -21.877, 120, ["Sportbecken 50 m", "Rutsche", "Außenbecken"]),
  B("bluelagoon", "Blue Lagoon", "therme", "Grindavík", "Suðurnes", "IS", "Europa", 63.8804, -22.4495, 200, ["Außenbecken", "Sauna"]),
  B("hampstead", "Hampstead Mixed Pond", "natur", "London", "England", "GB", "Europa", 51.56, -0.164, 60, [], { seasonal: true }),
  B("bondi", "Bondi Icebergs", "frei", "Sydney", "New South Wales", "AU", "Ozeanien", -33.895, 151.274, 50, ["Sportbecken 50 m", "Außenbecken", "Sauna"]),
];

export const DEMO_FRIENDS = [
  { id: "lena", username: "lena", bathCount: 31, visited: ["szechenyi", "agrippabad", "stadionbad", "westbad", "amalienbad"] },
  { id: "jonas", username: "jonas", bathCount: 12, visited: ["stadionbad", "zollstockbad", "fuehlinger"] },
  { id: "mira", username: "mira", bathCount: 48, visited: ["bondi", "bluelagoon", "laugardal", "montjuic", "claudius"] },
];

/** Beispiel-Historie, relativ zu „jetzt“, damit Statistik und Badges etwas zeigen. */
export function seedCheckins(n = Date.now()) {
  const c = (bath_id, d, h, overall, clean, temp, crowd, extra = {}) => {
    const t = new Date(n - d * DAY);
    t.setHours(h, 10, 0, 0);
    return { id: "s-" + bath_id + "-" + d, bath_id, ts: t.getTime(), req: { overall, clean, temp, crowd }, opt: {}, act: [], meters: 0, dur: 0, note: "", feats: [], photos: [], ...extra };
  };
  return [
    c("zuiderbad", 301, 8, 4, 4, "angenehm", "entspannt", { meters: 1500, act: ["Bahnen geschwommen"] }),
    c("laugardal", 250, 9, 5, 4, "warm", "voll", { meters: 800, act: ["Bahnen geschwommen", "Rutsche"] }),
    c("bluelagoon", 249, 15, 4, 5, "warm", "überfüllt", { act: ["Wellness"], opt: { "Preis-Leistung": 2 } }),
    c("hampstead", 200, 6, 5, 3, "zu kalt", "leer", { act: ["Bahnen geschwommen"], meters: 300 }),
    c("stadionbad", 160, 10, 4, 3, "frisch", "entspannt", { meters: 2000, act: ["Bahnen geschwommen"], opt: { "Gastronomie / Kiosk": 4 } }),
    c("stadionbad", 140, 17, 5, 4, "angenehm", "voll", { act: ["Sprungturm", "10-m-Turm"], opt: { "Gastronomie / Kiosk": 5 } }),
    c("zollstockbad", 120, 7, 3, 3, "frisch", "leer", { meters: 2500, act: ["Bahnen geschwommen"] }),
    c("fuehlinger", 110, 18, 4, 4, "angenehm", "entspannt", { meters: 1000 }),
    c("stadionbad", 95, 6, 4, 4, "frisch", "leer", { meters: 3000, act: ["Bahnen geschwommen"], note: "Morgens um 6:30 fast allein auf der 50-m-Bahn." }),
    c("amalienbad", 72, 11, 5, 5, "angenehm", "entspannt", { meters: 1200, act: ["Bahnen geschwommen", "Sauna"] }),
    c("szechenyi", 71, 14, 5, 3, "warm", "voll", { act: ["Wellness"] }),
    c("agrippabad", 60, 7, 4, 4, "angenehm", "entspannt", { meters: 2000, act: ["Bahnen geschwommen"] }),
    c("westbad", 46, 12, 4, 4, "angenehm", "voll", { act: ["geplanscht", "Sauna"] }),
    c("olympia", 45, 9, 5, 5, "angenehm", "entspannt", { meters: 2500, act: ["Bahnen geschwommen"] }),
    c("agrippabad", 40, 7, 4, 3, "frisch", "entspannt", { meters: 2000, act: ["Bahnen geschwommen"] }),
    c("claudius", 30, 16, 4, 5, "warm", "voll", { act: ["Sauna", "Wellness"] }),
    c("agrippabad", 20, 6, 4, 4, "angenehm", "leer", { meters: 2400, act: ["Bahnen geschwommen"] }),
    c("lentpark", 14, 19, 3, 4, "angenehm", "voll", { meters: 1500, act: ["Bahnen geschwommen"] }),
    c("agrippabad", 3, 7, 5, 4, "angenehm", "entspannt", { meters: 2000, act: ["Bahnen geschwommen"] }),
  ];
}

export function seedFeed(n = Date.now()) {
  return [
    { id: "f1", user: { id: "lena", username: "lena" }, ts: n - 2 * HOUR, bath_id: "szechenyi", overall: 5, note: "Draußen 2 Grad, im Becken 38. Perfekt.", photos: [] },
    { id: "f3", user: { id: "mira", username: "mira" }, ts: n - 26 * HOUR, bath_id: "bondi", overall: 5, note: "Pionier-Badge geholt!", photos: [] },
    { id: "f4", user: { id: "lena", username: "lena" }, ts: n - 3 * DAY, bath_id: "agrippabad", overall: 4, note: "", photos: [] },
    { id: "f5", user: { id: "jonas", username: "jonas" }, ts: n - 5 * DAY, bath_id: "zollstockbad", overall: 3, note: "Wasser 19 Grad. Eisbader-Badge in Silber.", photos: [] },
  ];
}
