// App-Zustand: was vom Server geladen ist, plus lokale Merker (Standort, „Nein“-Antworten, Ansicht).
import { api } from "./data/index.js";
import { storage } from "./lib/util.js";
import { stats } from "./lib/stats.js";

const UI_KEY = "bahnfrei.ui.v1";

export const S = {
  user: null,
  checkins: [],
  bookmarks: [],
  acceptedSuggestions: 0,
  /** Standort nur im Arbeitsspeicher – er wird nie gespeichert. */
  loc: null,
  locError: null,
  bathCache: new Map(),
  ui: Object.assign(
    { tab: "karte", prev: "karte", sammlung: "liste", filters: { types: [], unvisited: false, saved: false }, showHotel: false, declined: {}, mapView: null },
    storage.get(UI_KEY, {}),
  ),
};

export const saveUi = () => storage.set(UI_KEY, S.ui);

export function cacheBaths(list) {
  for (const b of list) if (b) S.bathCache.set(b.id, b);
}

export async function loadAll() {
  const [checkins, bookmarks, acc] = await Promise.all([api.myCheckins(), api.bookmarks(), api.acceptedSuggestions()]);
  S.checkins = checkins;
  S.bookmarks = bookmarks;
  S.acceptedSuggestions = acc;
  cacheBaths(checkins.map((c) => c.bath));
  const missing = bookmarks.filter((id) => !S.bathCache.has(id));
  if (missing.length) cacheBaths(await api.bathsByIds(missing));
}

export function myStats(list = S.checkins) {
  const s = stats(list);
  s.acceptedSuggestions = S.acceptedSuggestions;
  return s;
}

export const visitedIds = () => new Set(S.checkins.map((c) => c.bath_id));
