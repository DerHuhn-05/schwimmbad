import { useEffect, useRef } from 'react';
import maplibregl, { type GeoJSONSource, type Map as MLMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Bath, Bounds } from '../api';
import type { LatLon } from '../lib/geo';
import { brandStyle, currentTheme, fallbackStyle } from './style';

export interface MapView {
  center: [number, number];
  zoom: number;
}

interface Props {
  baths: Bath[];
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

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
const css = (v: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim() || fallback;

function bathsGeoJSON(baths: Bath[], visited: Set<string>, selected: string | null): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: baths.map((b) => ({
      type: 'Feature',
      properties: { id: b.id, v: visited.has(b.id) ? 1 : 0, sel: b.id === selected ? 1 : 0 },
      geometry: { type: 'Point', coordinates: [b.lon, b.lat] },
    })),
  };
}

/** Karte mit Bädern als Pins (besucht = gefüllt), Sammel-Markern mit Zahl und der Fläche des gewählten Bades. */
export default function BathMap({ baths, visited, selected, shape, me, view, flyTo, onSelect, onMove, zoomRef }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const ready = useRef(false);
  const meMarker = useRef<maplibregl.Marker | null>(null);
  const latest = useRef({ baths, visited, selected, shape, onSelect, onMove });
  latest.current = { baths, visited, selected, shape, onSelect, onMove };

  useEffect(() => {
    const theme = currentTheme();
    const m = new maplibregl.Map({
      container: el.current!,
      style: brandStyle(theme),
      center: view.center,
      zoom: view.zoom,
      attributionControl: { compact: true, customAttribution: '© OpenStreetMap-Mitwirkende' },
      dragRotate: false,
      pitchWithRotate: false,
    });
    m.touchZoomRotate.disableRotation();
    map.current = m;
    if (zoomRef) zoomRef.current = { zoomIn: () => m.zoomIn(), zoomOut: () => m.zoomOut() };
    let fellBack = false;
    m.on('error', () => {
      // Kacheln nicht erreichbar: einfarbige Karte, Pins bleiben nutzbar
      if (!ready.current && !fellBack) {
        fellBack = true;
        m.setStyle(fallbackStyle(theme));
      }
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
      m.addSource('baths', { type: 'geojson', data: bathsGeoJSON(bs, vs, sel), cluster: true, clusterRadius: 44, clusterMaxZoom: 12 });
      m.addLayer({
        id: 'clusters', type: 'circle', source: 'baths', filter: ['has', 'point_count'],
        paint: { 'circle-color': pool, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 3, 'circle-radius': ['step', ['get', 'point_count'], 16, 10, 20, 100, 26] },
      });
      m.addLayer({
        id: 'cluster-count', type: 'symbol', source: 'baths', filter: ['has', 'point_count'],
        layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-allow-overlap': true },
        paint: { 'text-color': '#ffffff' },
      });
      m.addLayer({
        id: 'pins', type: 'circle', source: 'baths', filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-radius': ['case', ['==', ['get', 'sel'], 1], 11, 8],
          'circle-color': ['case', ['==', ['get', 'v'], 1], pool, surface],
          'circle-stroke-color': ['case', ['==', ['get', 'v'], 1], '#ffffff', pool],
          'circle-stroke-width': 3,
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
    m.on('click', 'pins', (e) => latest.current.onSelect(e.features![0].properties!.id));
    m.on('click', (e) => {
      if (!m.getLayer('pins')) return;
      if (!m.queryRenderedFeatures(e.point, { layers: ['pins', 'clusters'] }).length) latest.current.onSelect(null);
    });
    for (const l of ['pins', 'clusters']) {
      m.on('mouseenter', l, () => (m.getCanvas().style.cursor = 'pointer'));
      m.on('mouseleave', l, () => (m.getCanvas().style.cursor = ''));
    }
    m.on('moveend', report);
    return () => {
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
