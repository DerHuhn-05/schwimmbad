import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { api, BATH_TYPES, MAIN_TYPES, type Bath, type BathDetail, type BathType, type Bounds, type GridCell } from '../api';
import { Icon, Mark } from '../components/Icon';
import { BathMeta, MiniStars, Sheet, Spinner, TypeIcon } from '../components/ui';
import { fmtDist } from '../lib/format';
import { distanceM } from '../lib/geo';
import { load, save } from '../lib/storage';
import type { MapView } from '../map/BathMap';
import { SERVER_BELOW_ZOOM } from '../map/zoom';
import { useApp } from '../state/app';

// Die Kartenbibliothek ist groß: erst laden, wenn die Karte gebraucht wird
const BathMap = lazy(() => import('../map/BathMap'));

const VIEW = 'bahnfrei-map-view';
const FILTERS = 'bahnfrei-map-filters';
/** Unterhalb dieser Zoomstufe statt einzelner Pins die Übersicht vom Server: je Land bzw. Gruppen */
const MIN_ZOOM_ALL = SERVER_BELOW_ZOOM;
/** Zoom in halben Stufen an den Server, damit die Gruppen beim Zoomen nicht ständig springen */
const overviewZoom = (zoom: number) => Math.floor(zoom * 2) / 2;

interface Filters {
  types: BathType[];
  unvisited: boolean;
  saved: boolean;
}

export function MapScreen() {
  const app = useApp();
  const [loaded, setLoaded] = useState<Bath[]>([]);
  const [grid, setGrid] = useState<GridCell[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<BathDetail | null>(null);
  const [filters, setFilters] = useState<Filters>(() => load(FILTERS, { types: [], unvisited: false, saved: false }));
  const [fly, setFly] = useState<{ center: { lat: number; lon: number }; zoom: number; n: number } | null>(null);
  const [list, setList] = useState(false);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const lastMove = useRef<{ b: Bounds; v: MapView } | null>(null);
  const zoomRef = useRef<{ zoomIn: () => void; zoomOut: () => void } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const visited = useMemo(() => new Set(app.checkins.map((c) => c.bath.id)), [app.checkins]);
  const view = useMemo<MapView>(() => {
    const p = app.location.pos;
    return p ? { center: [p.lon, p.lat], zoom: 13 } : load(VIEW, { center: [10.4, 51.1], zoom: 5 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Erster Standort: einmal dorthin
  const centered = useRef(!!app.location.pos);
  useEffect(() => {
    const p = app.location.pos;
    if (p && !centered.current) {
      centered.current = true;
      setFly({ center: p, zoom: 13, n: Date.now() });
    }
  }, [app.location.pos]);

  const onMove = (b: Bounds, v: MapView) => {
    lastMove.current = { b, v };
    save(VIEW, v);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (v.zoom < MIN_ZOOM_ALL) loadOverview(b, v.zoom, filtersRef.current.types);
      else loadPins(b);
    }, 250);
  };

  // Bäder mit großzügigem Rand laden; solange der Ausschnitt darin bleibt (und < 10 min alt), keine neue Anfrage.
  // seq: nur die Antwort auf die letzte Anfrage zählt (schnelles Schieben/Zoomen).
  const pinCache = useRef<{ b: Bounds; at: number; list: Bath[] } | null>(null);
  const seq = useRef(0);
  const loadPins = (b: Bounds) => {
    const c = pinCache.current;
    if (c && Date.now() - c.at < 600_000 && b.west >= c.b.west && b.east <= c.b.east && b.south >= c.b.south && b.north <= c.b.north) {
      seq.current++;
      setGrid([]);
      setLoaded(c.list);
      return;
    }
    const w = (b.east - b.west) / 2, h = (b.north - b.south) / 2;
    const pad = { west: Math.max(-180, b.west - w), east: Math.min(180, b.east + w), south: Math.max(-85, b.south - h), north: Math.min(85, b.north + h) };
    const n = ++seq.current;
    return api.bathsInBounds(pad).then((list) => {
      if (n !== seq.current) return;
      pinCache.current = { b: pad, at: Date.now(), list };
      setGrid([]);
      setLoaded(list);
      app.remember(list);
    }).catch((e) => n === seq.current && app.notify(e.message, 'error'));
  };

  // Übersicht vom Server; klappt sie nicht (z. B. map-overview.sql noch nicht ausgeführt),
  // einfach die Bäder im Ausschnitt laden – die Karte fasst sie dann selbst zusammen.
  const loadOverview = (b: Bounds, zoom: number, types: BathType[]) => {
    const n = ++seq.current;
    return api.bathOverview(b, overviewZoom(zoom), types).then((cells) => {
      if (n !== seq.current) return;
      setLoaded([]);
      setGrid(cells);
    }).catch((e) => {
      if (n !== seq.current) return;
      console.warn('Kartenübersicht nicht verfügbar, lade Bäder direkt', e);
      loadPins(b);
    });
  };

  const shown = useMemo(() => {
    const all = new Map(loaded.map((b) => [b.id, b]));
    // eigene Sammlung und Merkliste sind immer da, auch weit herausgezoomt
    for (const id of [...visited, ...app.bookmarks]) {
      const b = app.baths.get(id);
      if (b) all.set(id, b);
    }
    return [...all.values()].filter((b) =>
      (!filters.types.length || filters.types.includes(b.type)) &&
      (!filters.unvisited || !visited.has(b.id)) &&
      (!filters.saved || app.bookmarks.includes(b.id)));
  }, [loaded, visited, app.bookmarks, app.baths, filters]);

  const setF = (f: Filters) => {
    setFilters(f);
    save(FILTERS, f);
    setSelected(null);
    // Übersicht mit dem neuen Badtyp-Filter neu zählen
    const m = lastMove.current;
    if (m && m.v.zoom < MIN_ZOOM_ALL) loadOverview(m.b, m.v.zoom, f.types);
  };

  useEffect(() => {
    setDetail(null);
    if (selected) api.bath(selected).then((d) => d && d.id === selected && setDetail(d)).catch(() => {});
  }, [selected]);

  const sel = selected ? app.baths.get(selected) : null;
  const visits = sel ? app.checkins.filter((c) => c.bath.id === sel.id).length : 0;

  return (
    <main className="fill">
      <Suspense fallback={<div className="map"><Spinner label="Karte lädt" /></div>}>
        <BathMap
          baths={shown}
          grid={filters.saved ? [] : grid}
          visited={visited}
          selected={selected}
          shape={detail?.shape ?? null}
          me={app.location.pos}
          view={view}
          flyTo={fly}
          onSelect={setSelected}
          onMove={onMove}
          zoomRef={zoomRef}
        />
      </Suspense>
      <div className="map-skin" aria-hidden="true" />
      <div className="map-top">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="row" style={{ gap: 'var(--space-3)' }}>
            <span style={{ display: 'block', boxShadow: 'var(--shadow-card)', borderRadius: 12 }}><Mark size={40} /></span>
            <span className="title-2" style={{ fontWeight: 800 }}>bahnfrei</span>
          </div>
          <div className="row">
            <button className="icon-btn pr" onClick={() => app.push({ kind: 'search' })} aria-label="Bad suchen"><Icon name="search" /></button>
            <button className="avatar pr" onClick={() => app.push({ kind: 'profile' })} aria-label="Profil und Einstellungen" style={{ boxShadow: 'var(--shadow-card)' }}>
              {(app.user?.username ?? '?').slice(0, 1).toUpperCase()}
            </button>
          </div>
        </div>
        <div className="chips scroll" role="group" aria-label="Filter">
          {MAIN_TYPES.map((t) => (
            <button key={t} className="chip" aria-pressed={filters.types.includes(t)}
              onClick={() => setF({ ...filters, types: filters.types.includes(t) ? filters.types.filter((x) => x !== t) : [...filters.types, t] })}>
              <Icon name={BATH_TYPES[t].icon} className="sm" />
              {BATH_TYPES[t].name}
            </button>
          ))}
          <button className="chip" aria-pressed={filters.unvisited} onClick={() => setF({ ...filters, unvisited: !filters.unvisited })}>Noch nicht besucht</button>
          <button className="chip" aria-pressed={filters.saved} onClick={() => setF({ ...filters, saved: !filters.saved })}>
            <Icon name="bookmark" className="sm" />
            Merkliste
          </button>
        </div>
      </div>
      <div className="map-ctrl">
        <button className="icon-btn pr" onClick={() => zoomRef.current?.zoomIn()} aria-label="Hineinzoomen"><Icon name="plus" /></button>
        <button className="icon-btn pr" onClick={() => zoomRef.current?.zoomOut()} aria-label="Herauszoomen"><Icon name="minus" /></button>
        <button className="icon-btn pr" aria-label="Zu meinem Standort"
          onClick={() => (app.location.pos ? setFly({ center: app.location.pos, zoom: 14, n: Date.now() }) : app.requestLocation())}>
          <Icon name="locate" />
        </button>
        <button className="icon-btn pr" onClick={() => setList(true)} aria-label={app.location.pos ? 'Bäder in der Nähe' : 'Bäder im Kartenausschnitt'}><Icon name="nearby" /></button>
      </div>
      {sel && (
        <div className="map-card">
          <button className="card li pr" style={{ padding: 'var(--space-3) var(--space-4)', borderRadius: 'var(--radius-lg)' }} onClick={() => app.push({ kind: 'bath', id: sel.id })}>
            <TypeIcon bath={sel} />
            <span className="grow">
              <span className="t" style={{ display: 'block' }}>{sel.name}</span>
              <BathMeta bath={sel} distance={app.location.pos ? distanceM(app.location.pos, sel) : null} />
              <span className="row foot">
                {detail?.stats.n ? <MiniStars value={detail.stats.overall} /> : null}
                <span>{visits ? `${visits}× besucht` : 'noch nicht besucht'}</span>
              </span>
            </span>
            <Icon name="chev" className="chev" />
          </button>
        </div>
      )}
      {list && (
        <Sheet label={app.location.pos ? 'Bäder in der Nähe' : 'Bäder im Kartenausschnitt'} onClose={() => setList(false)}>
          <div className="row sheet-title">
            <span className="type-ic"><Icon name="nearby" /></span>
            <div className="grow">
              <h2 className="title-2" style={{ margin: 0 }}>{app.location.pos ? 'Bäder in der Nähe' : 'Bäder im Kartenausschnitt'}</h2>
              <span className="foot">{shown.length ? `${shown.length > 200 ? 'Die nächsten 200' : shown.length === 1 ? '1 Bad' : `${shown.length} Bäder`}${app.location.pos ? ', nach Entfernung' : ''}` : 'Keine Treffer'}</span>
            </div>
          </div>
          <div className="list">
            {shown.length === 0 && <p className="sub" style={{ padding: 16, margin: 0 }}>Kein Bad passt zu den Filtern. Zoom hinein oder ändere die Filter.</p>}
            {shown
              .map((b) => ({ b, d: app.location.pos ? distanceM(app.location.pos, b) : null }))
              .sort((x, y) => (x.d ?? 0) - (y.d ?? 0) || x.b.name.localeCompare(y.b.name))
              .slice(0, 200)
              .map(({ b, d }) => (
                <button key={b.id} className="li" onClick={() => (setList(false), app.push({ kind: 'bath', id: b.id }))}>
                  <TypeIcon bath={b} />
                  <span className="grow">
                    <span className="t" style={{ display: 'block' }}>{b.name}</span>
                    <span className="sub">{BATH_TYPES[b.type].name}{b.city && ` · ${b.city}`}{d != null && ` · ${fmtDist(d)}`}{b.seasonal && ' · saisonal'}</span>
                  </span>
                  {visited.has(b.id) && <span style={{ color: 'var(--success)' }} aria-label="besucht"><Icon name="check" /></span>}
                </button>
              ))}
          </div>
        </Sheet>
      )}
    </main>
  );
}
