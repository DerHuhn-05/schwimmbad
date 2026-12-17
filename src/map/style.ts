import type { ExpressionSpecification, StyleSpecification } from 'maplibre-gl';

const TILES = (import.meta.env.VITE_TILES_URL as string) || 'https://tiles.openfreemap.org/planet';
const GLYPHS = (import.meta.env.VITE_GLYPHS_URL as string) || 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';

export type Theme = 'light' | 'dark';
export const currentTheme = (): Theme => (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

/**
 * Kartenskin in den Markenfarben: Fliesenweiß und Wasserblau, nachts ein Nachtbecken.
 * Leinen-Rot bleibt dem Check-in vorbehalten, Beckenblau den Pins. Schema: OpenMapTiles.
 */
const LIGHT = { land: '#f2f6f9', water: '#cfe7f7', green: '#e3efe9', building: '#e6ecf1', minor: '#ffffff', major: '#ffffff', motorway: '#d5dee7', label: '#51627a', halo: '#f2f6f9', border: '#6f8299' };
const DARK = { land: '#0e1c2e', water: '#07111f', green: '#10263d', building: '#12233a', minor: '#1a2c44', major: '#22344a', motorway: '#2c4361', label: '#9aabc0', halo: '#0e1c2e', border: '#6a84a3' };

export const mapColors = (t: Theme) => (t === 'dark' ? DARK : LIGHT);

export function brandStyle(theme: Theme): StyleSpecification {
  const m = mapColors(theme);
  const font = ['Noto Sans Regular'];
  const width = (base: number): ExpressionSpecification => ['interpolate', ['exponential', 1.5], ['zoom'], 10, base * 0.4, 14, base * 1.6, 18, base * 9];
  const cls = (...v: string[]): ExpressionSpecification => ['in', ['get', 'class'], ['literal', v]];
  return {
    version: 8,
    glyphs: GLYPHS,
    sources: { omt: { type: 'vector', url: TILES } },
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': m.land } },
      { id: 'green', type: 'fill', source: 'omt', 'source-layer': 'park', paint: { 'fill-color': m.green } },
      { id: 'landcover', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: cls('grass', 'wood'), paint: { 'fill-color': m.green } },
      { id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', paint: { 'fill-color': m.water } },
      { id: 'waterway', type: 'line', source: 'omt', 'source-layer': 'waterway', minzoom: 12, paint: { 'line-color': m.water, 'line-width': 1.5 } },
      { id: 'building', type: 'fill', source: 'omt', 'source-layer': 'building', minzoom: 15, paint: { 'fill-color': m.building } },
      { id: 'road-minor', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 13, filter: cls('minor', 'service', 'tertiary'), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': m.minor, 'line-width': width(0.9) } },
      { id: 'road-major', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: cls('trunk', 'primary', 'secondary'), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': m.major, 'line-width': width(1.1) } },
      { id: 'road-motorway', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: cls('motorway'), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': m.motorway, 'line-width': width(1.2) } },
      // Nur Landesgrenzen an Land: Seegrenzen (maritime) und umstrittene Linien weglassen
      {
        id: 'border', type: 'line', source: 'omt', 'source-layer': 'boundary',
        filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1], ['!=', ['get', 'disputed'], 1]],
        layout: { 'line-join': 'round' },
        paint: { 'line-color': m.border, 'line-opacity': 0.55, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.6, 8, 1.2, 12, 1.6] },
      },
      { id: 'road-label', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 16, layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': font, 'text-size': 12 }, paint: { 'text-color': m.label, 'text-halo-color': m.halo, 'text-halo-width': 1.5 } },
      {
        id: 'place-label', type: 'symbol', source: 'omt', 'source-layer': 'place', filter: cls('city', 'town', 'suburb', 'quarter'),
        layout: { 'text-field': ['coalesce', ['get', 'name:de'], ['get', 'name']], 'text-font': font, 'text-size': ['match', ['get', 'class'], 'city', 15, 'town', 14, 12], 'text-max-width': 8 },
        paint: { 'text-color': m.label, 'text-halo-color': m.halo, 'text-halo-width': 1.5 },
      },
    ],
  };
}

/** Ersatz, wenn keine Kacheln geladen werden können: einfarbiges Land, Pins bleiben nutzbar. */
export function fallbackStyle(theme: Theme): StyleSpecification {
  return { version: 8, glyphs: GLYPHS, sources: {}, layers: [{ id: 'land', type: 'background', paint: { 'background-color': mapColors(theme).land } }] };
}
