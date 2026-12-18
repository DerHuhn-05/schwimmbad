import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, type Bath, type CheckIn, type NearbyBath, type User } from '../api';
import { stats, type Badge, type Stats } from '../lib/badges';
import type { LatLon } from '../lib/geo';
import { lockedUntil as calcLock, REFUSAL_TEXT, type Decline } from '../lib/rules';
import type { Period } from '../lib/recap';
import { load, save } from '../lib/storage';

export type Tab = 'map' | 'collection' | 'friends' | 'badges';

export type Route =
  | { kind: 'bath'; id: string }
  | { kind: 'search' }
  | { kind: 'addBath'; name?: string }
  | { kind: 'profile' }
  | { kind: 'legal'; doc: 'impressum' | 'datenschutz' | 'agb' }
  | { kind: 'admin' };

export type LocStatus = 'off' | 'asking' | 'ok' | 'denied' | 'unavailable';

export interface LocationState {
  status: LocStatus;
  pos?: LatLon;
  accuracy?: number;
  /** Steigt bei jedem neuen Standort, damit die Check-in-Prüfung neu laufen kann. */
  fix: number;
}

/** Was der Check-in-Ablauf gerade zeigt */
export type Flow =
  | { k: 'locating' }
  | { k: 'none'; nearest: NearbyBath | null }
  | { k: 'accuracy' }
  | { k: 'denied' }
  | { k: 'lock' }
  | { k: 'ask'; bath: NearbyBath }
  | { k: 'pick'; baths: NearbyBath[] }
  | { k: 'same'; bath: NearbyBath; until: number }
  | { k: 'rate'; bath: Bath; existing?: CheckIn }
  | { k: 'success'; checkin: CheckIn; before: Stats; newBath: boolean; newCountry: boolean };

interface Toast {
  text: string;
  kind: 'info' | 'success' | 'error';
  id: number;
}

interface AppCtx {
  user: User | null;
  setUser: (u: User | null) => void;
  tab: Tab;
  setTab: (t: Tab) => void;
  stack: Route[];
  push: (r: Route) => void;
  pop: () => void;
  toast: Toast | null;
  notify: (text: string, kind?: Toast['kind']) => void;
  clearToast: () => void;
  location: LocationState;
  requestLocation: () => void;
  checkins: CheckIn[];
  setCheckins: (f: (c: CheckIn[]) => CheckIn[]) => void;
  bookmarks: string[];
  setBookmarks: (b: string[]) => void;
  /** Bäder, die irgendwo in der App schon geladen wurden (für Karte und Merkliste) */
  baths: Map<string, Bath>;
  remember: (b: Bath[]) => void;
  stats: Stats;
  /** Ende der 5-Minuten-Sperre nach dem letzten Check-in (kann vorbei sein) */
  lockedUntil: number | null;
  flow: Flow | null;
  setFlow: (f: Flow | null) => void;
  declined: Record<string, Decline>;
  decline: (bathIds: string[]) => void;
  clearDecline: (bathId: string) => void;
  /** Neu erreichte Badges, die als Glückwunsch nacheinander angezeigt werden */
  celebrations: { badge: Badge; level: number }[];
  celebrate: (items: { badge: Badge; level: number }[]) => void;
  nextCelebration: (all?: boolean) => void;
  /** Zähler: Daten haben sich geändert, Listen neu laden. */
  version: number;
  bump: () => void;
  /** Geöffneter Wochen- oder Jahresrückblick */
  recap: Period | null;
  showRecap: (p: Period | null) => void;
}

const Ctx = createContext<AppCtx | null>(null);
export const useApp = () => useContext(Ctx)!;

/** Gesetzt, sobald die App einmal nach dem Standort gefragt hat (Onboarding erledigt). */
export const LOCATION_ASKED = 'bahnfrei-location-asked';
const DECLINED = 'bahnfrei-declined';

export function AppProvider({ children, initialUser }: { children: ReactNode; initialUser: User | null }) {
  const [user, setUser] = useState<User | null>(initialUser);
  const [tab, setTabState] = useState<Tab>('map');
  const [stack, setStack] = useState<Route[]>([]);
  const [toast, setToast] = useState<Toast | null>(null);
  const [version, setVersion] = useState(0);
  const [location, setLocation] = useState<LocationState>({ status: 'off', fix: 0 });
  const [checkins, setCheckinsState] = useState<CheckIn[]>([]);
  const [bookmarks, setBookmarks] = useState<string[]>([]);
  const [accepted, setAccepted] = useState(0);
  const [baths, setBaths] = useState<Map<string, Bath>>(new Map());
  const [flow, setFlow] = useState<Flow | null>(null);
  const [declined, setDeclined] = useState<Record<string, Decline>>(() => load(DECLINED, {}));
  const watchId = useRef<number | null>(null);
  const [recap, showRecap] = useState<Period | null>(null);

  const notify = useCallback((text: string, kind: Toast['kind'] = 'info') => setToast({ text, kind, id: Date.now() }), []);
  const clearToast = useCallback(() => setToast(null), []);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const push = useCallback((r: Route) => setStack((s) => [...s, r]), []);
  const pop = useCallback(() => setStack((s) => s.slice(0, -1)), []);
  const setTab = useCallback((t: Tab) => {
    setStack([]);
    setTabState(t);
  }, []);
  const setCheckins = useCallback((f: (c: CheckIn[]) => CheckIn[]) => setCheckinsState(f), []);
  const remember = useCallback((list: Bath[]) => {
    setBaths((m) => {
      if (list.every((b) => m.get(b.id) === b)) return m;
      const next = new Map(m);
      for (const b of list) next.set(b.id, b);
      return next;
    });
  }, []);
  const decline = useCallback((ids: string[]) => {
    setDeclined((d) => {
      const next = { ...d };
      for (const id of ids) if (location.pos) next[id] = { ...location.pos, at: Date.now() };
      save(DECLINED, next);
      return next;
    });
  }, [location.pos]);
  const clearDecline = useCallback((id: string) => {
    setDeclined((d) => {
      const { [id]: _gone, ...rest } = d;
      save(DECLINED, rest);
      return rest;
    });
  }, []);

  // Eigene Check-ins, Merkliste und angenommene Vorschläge laden
  useEffect(() => {
    if (!user) {
      setCheckinsState([]);
      setBookmarks([]);
      return;
    }
    api.myCheckIns().then((c) => {
      setCheckinsState(c);
      remember(c.map((x) => x.bath));
    }).catch((e) => notify(e.message, 'error'));
    api.bookmarks().then(async (b) => {
      setBookmarks(b);
      remember(await api.bathsByIds(b));
    }).catch(() => {});
    api.acceptedSuggestions().then(setAccepted).catch(() => {});
  }, [user?.id, version, notify, remember]);

  // Offline gespeicherte Check-ins nachreichen: beim Start, wenn Netz zurückkommt, beim Zurückkehren, jede Minute
  useEffect(() => {
    if (!user) return;
    const run = () => api.sync().then(({ done, rejected }) => {
      if (done || rejected.length) bump();
      if (rejected.length) {
        const why = rejected.map((r) => `${r.bath}: ${REFUSAL_TEXT[r.code as keyof typeof REFUSAL_TEXT] ?? r.code}`).join(' ');
        notify(`${rejected.length === 1 ? 'Ein Offline-Check-in zählt nicht' : `${rejected.length} Offline-Check-ins zählen nicht`}. ${why}`, 'error');
      } else if (done) notify(done === 1 ? 'Dein Offline-Check-in ist nachgereicht.' : `${done} Offline-Check-ins sind nachgereicht.`, 'success');
    }).catch(() => {});
    run();
    const onVis = () => !document.hidden && run();
    const t = setInterval(() => api.pending() && run(), 60_000);
    window.addEventListener('online', run);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      window.removeEventListener('online', run);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [user?.id, bump, notify]);

  // Standort nur, solange die App offen ist. Beim Wechsel in den Hintergrund endet die Abfrage.
  const stopWatch = useCallback(() => {
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null;
  }, []);
  const startWatch = useCallback(() => {
    if (!('geolocation' in navigator)) return setLocation((l) => ({ ...l, status: 'unavailable' }));
    stopWatch();
    save(LOCATION_ASKED, true);
    setLocation((l) => (l.status === 'ok' ? l : { ...l, status: 'asking' }));
    const ok = (p: GeolocationPosition) =>
      setLocation((l) => ({ status: 'ok', pos: { lat: p.coords.latitude, lon: p.coords.longitude }, accuracy: Math.round(p.coords.accuracy), fix: l.fix + 1 }));
    const fail = (e: GeolocationPositionError) =>
      setLocation((l) => (e.code === e.PERMISSION_DENIED ? { ...l, status: 'denied' } : l.status === 'ok' ? l : { ...l, status: 'unavailable' }));
    // Erst schnell ein grober Standort, dann genau per GPS
    navigator.geolocation.getCurrentPosition(ok, fail, { enableHighAccuracy: false, maximumAge: 120_000, timeout: 15_000 });
    watchId.current = navigator.geolocation.watchPosition(ok, fail, { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 });
  }, [stopWatch]);

  useEffect(() => {
    if (!user) return;
    if (load(LOCATION_ASKED, false)) startWatch();
    const onVis = () => (document.hidden ? stopWatch() : load(LOCATION_ASKED, false) && startWatch());
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      stopWatch();
    };
  }, [user?.id, startWatch, stopWatch]);

  // Ende der Sperre nach dem letzten Check-in; kann in der Vergangenheit liegen (Anzeige vergleicht mit useNow)
  const lockedUntil = useMemo(() => calcLock(checkins, 0), [checkins]);
  const st = useMemo(() => stats(checkins, accepted), [checkins, accepted]);
  const [celebrations, setCelebrations] = useState<{ badge: Badge; level: number }[]>([]);
  const celebrate = useCallback((items: { badge: Badge; level: number }[]) => {
    if (items.length) setCelebrations((q) => [...q, ...items.filter((x) => !q.some((y) => y.badge.id === x.badge.id && y.level === x.level))]);
  }, []);
  const nextCelebration = useCallback((all = false) => setCelebrations((q) => (all ? [] : q.slice(1))), []);

  const value: AppCtx = useMemo(() => ({
    user, setUser, tab, setTab, stack, push, pop, toast, notify, clearToast, location, requestLocation: startWatch,
    checkins, setCheckins, bookmarks, setBookmarks, baths, remember, stats: st, lockedUntil, flow, setFlow,
    declined, decline, clearDecline, version, bump, celebrations, celebrate, nextCelebration, recap, showRecap,
  }), [recap, celebrations, celebrate, nextCelebration, user, tab, setTab, stack, push, pop, toast, notify, clearToast, location, startWatch, checkins, setCheckins, bookmarks,
    baths, remember, st, lockedUntil, flow, declined, decline, clearDecline, version, bump]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Sekundentakt für Countdowns. */
export function useNow(active = true, ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [active, ms]);
  return now;
}
