import { MIN, HOUR, DAY } from "./util.js";

/** Badtypen: Name, Icon, und ob sie standardmäßig auf der Karte erscheinen. */
export const TYPES = {
  hallen: { n: "Hallenbad", ic: "pool" },
  frei: { n: "Freibad", ic: "sun" },
  spass: { n: "Spaßbad", ic: "slide" },
  therme: { n: "Therme", ic: "steam" },
  natur: { n: "Naturbad", ic: "tree" },
  hotel: { n: "Hotel- oder Mitgliederbad", ic: "lock" },
};
export const MAIN_TYPES = ["hallen", "frei", "spass", "therme", "natur"];

/**
 * Check-in-Regeln. Der Server prüft dieselben Werte (supabase/migrations/20261202000000_bahnfrei_init.sql,
 * Funktion check_in) – die App prüft sie vorab nur, um gute Meldungen zu zeigen.
 */
export const RULES = {
  radius: 75, // m um die Fläche des Bades
  accuracyMax: 150, // m GPS-Genauigkeit
  lock: 5 * MIN, // Sperre zwischen zwei Check-ins
  sameBath: 12 * HOUR, // dasselbe Bad frühestens wieder nach
  undo: 5 * MIN, // Rückgängig möglich innerhalb
  decline: 30 * MIN, // „Nein“ gilt so lange …
  declineDistance: 150, // … oder bis man so weit weg ist
  edit: 7 * DAY, // Bewertung ergänzen bis
  maxPhotos: 3,
  noteMax: 500,
};

/** Mindestalter – offene Entscheidung im Konzept (16 oder 18). */
export const MIN_AGE = 18;

export const TEMPS = ["zu kalt", "frisch", "angenehm", "warm", "zu warm"];
export const CROWDS = ["leer", "entspannt", "voll", "überfüllt"];
export const OPT_RATINGS = [
  "Bahnen zum Schwimmen",
  "Umkleiden & Duschen",
  "Personal & Aufsicht",
  "Preis-Leistung",
  "Gastronomie / Kiosk",
  "Liegewiese / Ruhebereich",
  "Barrierefreiheit",
];
export const ACTS = ["Bahnen geschwommen", "geplanscht", "Rutsche", "Sprungturm", "10-m-Turm", "Sauna", "Wellness", "mit Kindern"];
export const FEATS = [
  "Sportbecken 25 m",
  "Sportbecken 50 m",
  "Sprungturm 1/3/5 m",
  "Sprungturm 1/3/5/10 m",
  "Rutsche",
  "Wellenbecken",
  "Außenbecken",
  "Sauna",
  "Kinderbecken",
  "Spind mit Münze/Chip",
];
export const REACTIONS = ["🌊", "🥶", "👏"];
export const REPORT_REASONS = [
  ["person", "Person erkennbar"],
  ["kind", "Kind im Bild"],
  ["unangemessen", "Unangemessen"],
  ["falsches_bad", "Falsches Bad"],
];
export const TIER = ["Bronze", "Silber", "Gold"];
