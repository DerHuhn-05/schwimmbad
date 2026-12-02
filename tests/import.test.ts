import { describe, expect, it } from 'vitest';
// @ts-expect-error – reines JavaScript-Skript ohne Typen
import { CONTINENT, classify, dedupe, toBath } from '../scripts/import-osm.mjs';

const square = (x: number, y: number, d: number) => [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]];
const feature = (id: string, tags: Record<string, string>, geometry: object) => ({ type: 'Feature', id, properties: tags, geometry });

describe('OSM-Import', () => {
  it('ordnet Tags den Badtypen zu', () => {
    expect(classify({ leisure: 'sports_centre', sport: 'swimming' })).toBe('hallen');
    expect(classify({ leisure: 'sports_centre', sport: 'swimming;fitness', access: 'members' })).toBe('hotel');
    expect(classify({ leisure: 'swimming_pool', name: 'Freibad Süd', access: 'yes' })).toBe('frei');
    expect(classify({ leisure: 'swimming_pool', name: 'Becken', indoor: 'yes' })).toBe('hallen');
    expect(classify({ leisure: 'swimming_pool', access: 'yes' })).toBeNull(); // ohne Namen
    expect(classify({ leisure: 'swimming_pool', name: 'Pool', access: 'private' })).toBeNull();
    expect(classify({ leisure: 'water_park' })).toBe('spass');
    expect(classify({ amenity: 'public_bath', 'bath:type': 'thermal' })).toBe('therme');
    expect(classify({ leisure: 'bathing_place', name: 'Badesee' })).toBe('natur');
    expect(CONTINENT.DE).toBe('Europa');
    expect(CONTINENT.AU).toBe('Ozeanien');
  });

  it('übernimmt Flächen, ID und Kontinent aus dem osmium-Export', () => {
    const site = toBath(feature('w1', { leisure: 'sports_centre', sport: 'swimming', name: 'Sportbad' }, { type: 'Polygon', coordinates: square(6.9, 50.9, 0.002) }), 'DE');
    expect(site.row.id).toBe('way/1');
    expect(site.row.geom).toMatch(/^SRID=4326;POLYGON/);
    expect(site.row.continent).toBe('Europa');
    const multi = toBath(feature('r5', { leisure: 'water_park', name: 'Spaßbad' }, { type: 'MultiPolygon', coordinates: [square(7, 51, 0.002)] }), 'DE');
    expect(multi.row.id).toBe('relation/5');
    expect(multi.row.geom).toMatch(/^SRID=4326;MULTIPOLYGON/);
  });

  it('lässt Planschbecken weg und zählt Becken im Sportbad nicht doppelt', () => {
    const site = toBath(feature('w1', { leisure: 'sports_centre', sport: 'swimming', name: 'Sportbad' }, { type: 'Polygon', coordinates: square(6.9, 50.9, 0.002) }), 'DE');
    const pool = toBath(feature('w2', { leisure: 'swimming_pool', name: 'Sportbecken', access: 'yes' }, { type: 'Polygon', coordinates: square(6.9005, 50.9005, 0.0005) }), 'DE');
    expect(pool).not.toBeNull();
    expect(dedupe([site, pool])).toHaveLength(1);
    expect(toBath(feature('w3', { leisure: 'swimming_pool', name: 'Planschbecken', access: 'yes' }, { type: 'Polygon', coordinates: square(7, 51, 0.00005) }), 'DE')).toBeNull();
    const node = toBath(feature('n4', { leisure: 'water_park', name: 'Spaßbad' }, { type: 'Point', coordinates: [7, 51] }), 'DE');
    expect(node.row.geom).toBe('SRID=4326;POINT(7 51)');
  });
});
