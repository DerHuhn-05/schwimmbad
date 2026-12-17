import { useEffect, useRef } from 'react';
import maplibregl, { type GeoJSONSource, type Map as MLMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { BATH_TYPES, type Bath, type BathType, type Bounds, type GridCell } from '../api';
import { ICONS } from '../lib/icons';
import type { LatLon } from '../lib/geo';
import { brandStyle, currentTheme, fallbackStyle, onThemeChange } from './style';
import { CLUSTER_MAX_ZOOM, CLUSTER_PX, SERVER_BELOW_ZOOM } from './zoom';

export interface MapView {
  center: [number, number];
  zoom: number;
}

interface Props {
  baths: Bath[];
  /** Übersicht beim Herauszoomen: gezählte Bäder je Rasterzelle */
  grid?: GridCell[];
  visited: Set<string>;
  selected: string | null;
  shape: GeoJSON.Geometry | null;
  me?: LatLon;
  view: MapView;
  /** Befehl von außen: dorthin fliegen (Zähler, damit derselbe Ort erneut geht) */
  flyTo?: { center: LatLon; zoom: number; n: number } | null;
  onSelect: (id: string | null) => void;
  onMove: (bounds: Bounds, view: MapView) => void;
  zoomRef?: React.MutableRefObject<{ zoomIn: () => void; zoomOut: () => void } | null>;
}

const short = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1).replace('.', ',')}k` : String(n));
let regionNames: Intl.DisplayNames | null = null;
const countryName = (cc: string) => {
  try {
    regionNames ??= new Intl.DisplayNames(['de'], { type: 'region' });
    return (cc && cc !== '?' && regionNames.of(cc)) || '';
  } catch {
    return cc;
  }
};
function gridGeoJSON(cells: GridCell[]): GeoJSON.FeatureCollection {
  // Ein Kreis je Land: Ländername darunter. Mehrere Gruppen je Land: nur die Zahl.
  const perCountry = new Map<string, number>();
  for (const c of cells) perCountry.set(c.country, (perCountry.get(c.country) ?? 0) + 1);
  return {
    type: 'FeatureCollection',
    features: cells.map((c) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [c.lon, c.lat] },
      properties: { n: c.n, label: short(c.n), name: perCountry.get(c.country) === 1 ? countryName(c.country) : '', b: JSON.stringify(c.bounds) },
    })),
  };
}

/** So nah fliegt die Karte an ein angetipptes Bad heran (Fläche des Bades gut sichtbar) */
const SELECT_ZOOM = 16;
/** Weiter hinaus geht es nicht: Europa von Spanien bis zur Türkei */
const MIN_ZOOM = 3.4;

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
const css = (v: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim() || fallback;

function bathsGeoJSON(baths: Bath[], visited: Set<string>, selected: string | null): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: baths.map((b) => ({
      type: 'Feature',
      properties: { id: b.id, t: b.type, v: visited.has(b.id) ? 1 : 0, sel: b.id === selected ? 1 : 0 },
      geometry: { type: 'Point', coordinates: [b.lon, b.lat] },
    })),
  };
}

/** Größe der Badtyp-Abzeichen auf der Karte (Punkt) und Schärfe (Retina) */
const BADGE = 44;
const RATIO = 2;

/**
 * Abzeichen mit dem Symbol des Badtyps, direkt aus den Pfaden des Icon-Sets gezeichnet (kein Bild nötig).
 * Besucht: beckenblau gefüllt mit weißem Symbol. Noch nicht besucht: nicht gefüllt, Kreis und Symbol grau;
 * ein schmaler heller Rand unter den Linien hält sie auf jedem Kartenhintergrund lesbar.
 */
function badgeImage(type: BathType, visited: boolean, c: { halo: string; grey: string; pool: string }) {
  const S = BADGE * RATIO;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d')!;
  const icon = 26 * RATIO, k = icon / 24;
  const svg = ICONS[BATH_TYPES[type]?.icon ?? 'pool'];
  const shapes = [...svg.matchAll(/<(path|circle|rect)\s([^>]*)\/>/g)].map(([, tag, attrs]) => ({
    tag,
    a: Object.fromEntries([...attrs.matchAll(/([a-z]+)="([^"]*)"/g)].map((m) => [m[1], m[2]])),
  }));

  const ring = (width: number, color: string) => {
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S / 2 - 3 * RATIO, 0, Math.PI * 2);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
  };
  const symbol = (width: number, color: string) => {
    ctx.save();
    ctx.translate((S - icon) / 2, (S - icon) / 2);
    ctx.scale(k, k);
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = color;
    for (const { tag, a } of shapes) {
      if (tag === 'path') ctx.stroke(new Path2D(a.d));
      else {
        ctx.beginPath();
        if (tag === 'circle') ctx.arc(+a.cx, +a.cy, +a.r, 0, Math.PI * 2);
        else ctx.roundRect(+a.x, +a.y, +a.width, +a.height, +(a.rx ?? 0));
        ctx.stroke();
      }
    }
    ctx.restore();
  };

  if (visited) {
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S / 2 - 3 * RATIO, 0, Math.PI * 2);
    ctx.fillStyle = c.pool;
    ctx.fill();
    ring(2.5 * RATIO, c.halo); // Rand in Flächenfarbe: hell weiß, dunkel Nachtblau
    symbol(2, '#ffffff');
  } else {
    ring(5 * RATIO, c.halo);
    ring(2 * RATIO, c.grey);
    symbol(4.5, c.halo);
    symbol(2, c.grey);
  }
  return ctx.getImageData(0, 0, S, S);
}

/** Karte mit Bädern als Badtyp-Abzeichen (besucht = gefüllt), Sammel-Markern mit Zahl und der Fläche des gewählten Bades. */
export default function BathMap({ baths, grid = [], visited, selected, shape, me, view, flyTo, onSelect, onMove, zoomRef }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const ready = useRef(false);
  const meMarker = useRef<maplibregl.Marker | null>(null);
  const latest = useRef({ baths, grid, visited, selected, shape, onSelect, onMove });
  latest.current = { baths, grid, visited, selected, shape, onSelect, onMove };

  useEffect(() => {
    let theme = currentTheme();
    const m = new maplibregl.Map({
      container: el.current!,
      style: brandStyle(theme),
      center: view.center,
      zoom: Math.max(view.zoom, MIN_ZOOM),
      minZoom: MIN_ZOOM,
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
    });
    m.touchZoomRotate.disableRotation();
    // Langsamer zoomen: Mausrad/Trackpad brauchen etwa doppelt so viel Bewegung je Stufe
    m.scrollZoom.setWheelZoomRate(1 / 900);
    m.scrollZoom.setZoomRate(1 / 200);
    // Quellenhinweis links unten, eingeklappt – rechts liegen die Kartenknöpfe
    m.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: '© OpenStreetMap-Mitwirkende' }), 'bottom-left');
    m.once('load', () => el.current?.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'));
    map.current = m;
    if (zoomRef) zoomRef.current = { zoomIn: () => m.zoomTo(m.getZoom() + 0.5), zoomOut: () => m.zoomTo(m.getZoom() - 0.5) };
    let fellBack = false;
    m.on('error', () => {
      // Kacheln nicht erreichbar: einfarbige Karte, Pins bleiben nutzbar
      if (!ready.current && !fellBack) {
        fellBack = true;
        m.setStyle(fallbackStyle(theme));
      }
    });
    // Hell/Dunkel wechselt: Skin neu laden, Pins und Ebenen baut 'style.load' wieder auf
    const offTheme = onThemeChange((t) => {
      theme = t;
      ready.current = false;
      m.setStyle(fellBack ? fallbackStyle(t) : brandStyle(t), { diff: false });
    });
    const report = () => {
      const b = m.getBounds();
      const c = m.getCenter();
      latest.current.onMove({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() }, { center: [c.lng, c.lat], zoom: m.getZoom() });
    };
    m.on('style.load', () => {
      const pool = css('--pool', '#0a6ebd'), surface = css('--surface-raised', '#ffffff'), bright = css('--pool-bright', '#2fa4e7');
      const { baths: bs, visited: vs, selected: sel, shape: sh } = latest.current;
      m.addSource('shape', { type: 'geojson', data: sh ? { type: 'Feature', geometry: sh, properties: {} } : EMPTY });
      m.addLayer({ id: 'shape-fill', type: 'fill', source: 'shape', paint: { 'fill-color': bright, 'fill-opacity': 0.2 } });
      m.addLayer({ id: 'shape-line', type: 'line', source: 'shape', paint: { 'line-color': bright, 'line-width': 2 } });
      // Übersicht: weich leuchtende Zahlenkreise, unter den eigenen Pins
      m.addSource('grid', { type: 'geojson', data: gridGeoJSON(latest.current.grid) });
      // Größe wächst mit der Zahl, aber begrenzt; ganz draußen kleiner, damit sich Nachbarländer nicht überdecken
      const size = (lo: number, hi: number, add = 0): maplibregl.ExpressionSpecification =>
        ['interpolate', ['linear'], ['sqrt', ['get', 'n']], 1, lo + add, 10, lo + (hi - lo) * 0.3 + add, 30, lo + (hi - lo) * 0.65 + add, 70, hi + add];
      const r: maplibregl.ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], MIN_ZOOM, size(9, 21), 5.5, size(14, 30)];
      const halo: maplibregl.ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], MIN_ZOOM, size(9, 21, 4), 5.5, size(14, 30, 7)];
      // große Kreise unten, kleine obenauf – so bleiben Luxemburg & Co. sichtbar
      const sortKey: maplibregl.ExpressionSpecification = ['-', ['get', 'n']];
      m.addLayer({ id: 'grid-halo', type: 'circle', source: 'grid', layout: { 'circle-sort-key': sortKey }, paint: { 'circle-color': bright, 'circle-opacity': 0.22, 'circle-radius': halo, 'circle-blur': 0.4 } });
      m.addLayer({ id: 'grid', type: 'circle', source: 'grid', layout: { 'circle-sort-key': sortKey }, paint: { 'circle-color': pool, 'circle-stroke-color': surface, 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], MIN_ZOOM, 1.5, 5.5, 2.5], 'circle-radius': r } });
      m.addLayer({
        id: 'grid-count', type: 'symbol', source: 'grid',
        layout: {
          'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'symbol-sort-key': sortKey,
          'text-size': ['interpolate', ['linear'], ['zoom'], MIN_ZOOM, ['interpolate', ['linear'], ['get', 'n'], 1, 9, 1000, 11], 5.5, ['interpolate', ['linear'], ['get', 'n'], 1, 12, 1000, 14]],
          'text-allow-overlap': true,
        },
        paint: { 'text-color': '#ffffff' },
      });
      m.addLayer({
        id: 'grid-name', type: 'symbol', source: 'grid', filter: ['!=', ['get', 'name'], ''],
        layout: {
          'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-max-width': 7,
          'text-size': ['interpolate', ['linear'], ['zoom'], MIN_ZOOM, 10, 5.5, 12],
          // Name unter dem Kreis; ist dort kein Platz, darüber oder seitlich, sonst weglassen
          'text-variable-anchor': ['top', 'bottom', 'left', 'right'],
          'text-radial-offset': ['interpolate', ['linear'], ['zoom'], MIN_ZOOM, ['interpolate', ['linear'], ['sqrt', ['get', 'n']], 1, 1.1, 70, 2.2], 5.5, ['interpolate', ['linear'], ['sqrt', ['get', 'n']], 1, 1.3, 70, 2.6]],
          'text-allow-overlap': false, 'symbol-sort-key': sortKey,
        },
        paint: { 'text-color': css('--ink', '#0b1b33'), 'text-halo-color': surface, 'text-halo-width': 1.6 },
      });
      m.addSource('baths', { type: 'geojson', data: bathsGeoJSON(bs, vs, sel), cluster: true, clusterRadius: CLUSTER_PX, clusterMaxZoom: CLUSTER_MAX_ZOOM });
      m.addLayer({
        id: 'clusters', type: 'circle', source: 'baths', filter: ['has', 'point_count'],
        paint: { 'circle-color': pool, 'circle-stroke-color': surface, 'circle-stroke-width': 3, 'circle-radius': ['step', ['get', 'point_count'], 16, 10, 20, 100, 26] },
      });
      m.addLayer({
        id: 'cluster-count', type: 'symbol', source: 'baths', filter: ['has', 'point_count'],
        layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-allow-overlap': true },
        paint: { 'text-color': '#ffffff' },
      });
      // Abzeichen je Badtyp, besucht und unbesucht
      const colors = { halo: surface, grey: css('--line-strong', '#6f8299'), pool };
      for (const t of Object.keys(BATH_TYPES) as BathType[]) {
        for (const v of [0, 1]) {
          const id = `bath-${t}-${v}`;
          // nach einem Hell/Dunkel-Wechsel neu zeichnen, sonst bleibt der alte Rand
          if (m.hasImage(id)) m.removeImage(id);
          m.addImage(id, badgeImage(t, !!v, colors), { pixelRatio: RATIO });
        }
      }
      m.addLayer({
        id: 'pins', type: 'symbol', source: 'baths', filter: ['!', ['has', 'point_count']],
        layout: {
          'icon-image': ['concat', 'bath-', ['get', 't'], '-', ['to-string', ['get', 'v']]],
          // weiter draußen etwas kleiner, damit die einzelnen Bäder nicht ineinanderlaufen
          'icon-size': ['interpolate', ['linear'], ['zoom'], SERVER_BELOW_ZOOM, ['case', ['==', ['get', 'sel'], 1], 1.05, 0.72], 13, ['case', ['==', ['get', 'sel'], 1], 1.3, 1]],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          // ausgewähltes Bad obenauf
          'symbol-sort-key': ['get', 'sel'],
        },
      });
      ready.current = true;
      report();
    });
    m.on('click', 'clusters', async (e) => {
      const f = e.features![0];
      const z = await (m.getSource('baths') as GeoJSONSource).getClusterExpansionZoom(f.properties!.cluster_id);
      m.easeTo({ center: (f.geometry as GeoJSON.Point).coordinates as [number, number], zoom: z + 0.5 });
    });
    m.on('click', 'grid', (e) => {
      // Auf das Gebiet der Gruppe zoomen, mindestens aber eine Stufe tiefer
      const f = e.features![0];
      const [w, s, e2, n] = JSON.parse(f.properties!.b) as [number, number, number, number];
      const cam = m.cameraForBounds([[w, s], [e2, n]], { padding: 60 });
      const zoom = Math.max((cam?.zoom ?? 0), m.getZoom() + 1);
      m.easeTo({ center: cam?.center ?? (f.geometry as GeoJSON.Point).coordinates as [number, number], zoom, duration: 700 });
    });
    m.on('click', 'pins', (e) => {
      const f = e.features![0];
      latest.current.onSelect(f.properties!.id);
      // Nah heranfliegen wie beim Auswählen; etwas über der Mitte, die Bad-Karte unten verdeckt sonst
      m.flyTo({ center: (f.geometry as GeoJSON.Point).coordinates as [number, number], zoom: Math.max(m.getZoom(), SELECT_ZOOM), offset: [0, -70], speed: 1.6, curve: 1.3 });
    });
    m.on('click', (e) => {
      if (!m.getLayer('pins')) return;
      if (!m.queryRenderedFeatures(e.point, { layers: ['pins', 'clusters', 'grid'] }).length) latest.current.onSelect(null);
    });
    for (const l of ['pins', 'clusters', 'grid']) {
      m.on('mouseenter', l, () => (m.getCanvas().style.cursor = 'pointer'));
      m.on('mouseleave', l, () => (m.getCanvas().style.cursor = ''));
    }
    m.on('moveend', report);
    // Herauszoomen hebt die Auswahl auf (Hineinfliegen beim Antippen zoomt nur hinein)
    let zoomStart = m.getZoom();
    m.on('zoomstart', () => (zoomStart = m.getZoom()));
    m.on('zoomend', () => {
      if (latest.current.selected && m.getZoom() < zoomStart - 0.25) latest.current.onSelect(null);
    });
    return () => {
      offTheme();
      m.remove();
      map.current = null;
      ready.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (ready.current) (map.current?.getSource('baths') as GeoJSONSource | undefined)?.setData(bathsGeoJSON(baths, visited, selected));
  }, [baths, visited, selected]);

  useEffect(() => {
    if (ready.current) (map.current?.getSource('grid') as GeoJSONSource | undefined)?.setData(gridGeoJSON(grid));
  }, [grid]);

  useEffect(() => {
    if (ready.current) (map.current?.getSource('shape') as GeoJSONSource | undefined)?.setData(shape ? { type: 'Feature', geometry: shape, properties: {} } : EMPTY);
  }, [shape]);

  useEffect(() => {
    if (!map.current || !me) return;
    if (!meMarker.current) {
      const dot = document.createElement('div');
      dot.className = 'me-dot';
      dot.setAttribute('aria-label', 'Dein Standort');
      meMarker.current = new maplibregl.Marker({ element: dot });
    }
    meMarker.current.setLngLat([me.lon, me.lat]).addTo(map.current);
  }, [me?.lat, me?.lon]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (flyTo) map.current?.flyTo({ center: [flyTo.center.lon, flyTo.center.lat], zoom: flyTo.zoom });
  }, [flyTo]);

  return <div className="map" ref={el} role="region" aria-label="Karte der Bäder" />;
}
