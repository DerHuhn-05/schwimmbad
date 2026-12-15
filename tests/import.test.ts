import { describe, expect, it } from 'vitest';
// @ts-expect-error – reines JavaScript-Skript ohne Typen
import { CONTINENT, classify, dedupe, toBath } from '../scripts/import-osm.mjs';

const square = (x: number, y: number, d: number) => [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]];
const feature = (id: string, tags: Record<string, string>, geometry: object) => ({ type: 'Feature', id, properties: tags, geometry });

describe('OSM-Import', () => {
  it('ordnet Tags den Badtypen zu', () => {
    expect(classify({ leisure: 'sports_centre', sport: 'swimming' })).toBe('hallen');
    // Vereinsbad: normales Bad; Hotelbad: nicht importieren
    expect(classify({ leisure: 'sports_centre', sport: 'swimming;fitness', access: 'members' })).toBe('hallen');
    expect(classify({ leisure: 'swimming_pool', name: 'Vereinsbad', access: 'members' })).toBe('frei');
    expect(classify({ leisure: 'swimming_pool', name: 'Hotelpool', indoor: 'yes', access: 'customers' })).toBeNull();
    expect(classify({ leisure: 'swimming_pool', name: 'Spa', indoor: 'yes', tourism: 'hotel' })).toBeNull();
    expect(classify({ leisure: 'swimming_pool', name: 'Freibad Süd', access: 'yes' })).toBe('frei');
    expect(classify({ leisure: 'swimming_pool', name: 'Becken', indoor: 'yes' })).toBe('hallen');
    expect(classify({ leisure: 'swimming_pool', access: 'yes' })).toBeNull(); // ohne Namen
    expect(classify({ leisure: 'swimming_pool', name: 'Pool', access: 'private' })).toBeNull();
    expect(classify({ leisure: 'water_park' })).toBe('spass');
    expect(classify({ amenity: 'public_bath', 'bath:type': 'thermal' })).toBe('therme');
    // Nur offizielle Strand- und Seebäder, keine freien Badestellen
    expect(classify({ leisure: 'bathing_place', name: 'Badestelle am Fluss' })).toBeNull();
    expect(classify({ leisure: 'bathing_place', name: 'Strandbad Wannsee', operator: 'Berliner Bäder' })).toBe('natur');
    expect(classify({ leisure: 'swimming_area', name: 'Seebad', fee: 'yes' })).toBe('natur');
    expect(classify({ leisure: 'beach_resort', name: 'Strandbad' })).toBe('natur');
    expect(CONTINENT.DE).toBe('Europa');
    expect(CONTINENT.AU).toBe('Ozeanien');
  });

  it('erkennt den Typ am Namen, auch bei water_park und Sportzentrum', () => {
    expect(classify({ leisure: 'water_park', name: 'Freibad Süd' })).toBe('frei');
    expect(classify({ leisure: 'water_park', name: 'Schwimmbad Lohr' })).toBe('frei');
    expect(classify({ leisure: 'water_park', name: 'Aqualand' })).toBe('spass');
    expect(classify({ leisure: 'sports_centre', sport: 'swimming', name: 'Waldbad Ost' })).toBe('frei');
    expect(classify({ leisure: 'sports_centre', sport: 'swimming', name: 'Hallenfreibad Nord' })).toBe('hallen');
    expect(classify({ leisure: 'sports_centre', sport: 'swimming', name: 'Therme Erding' })).toBe('therme');
    expect(classify({ amenity: 'public_bath', name: 'Stadtbad Mitte' })).toBe('hallen');
    expect(classify({ leisure: 'water_park', name: 'Hofwiesenbad Gera' })).toBe('frei');
    expect(classify({ leisure: 'water_park', name: 'Aqua Fun Spaßbad' })).toBe('spass');
    expect(classify({ amenity: 'public_bath', name: 'Naturfreibad Großer Woog' })).toBe('natur');
    expect(classify({ leisure: 'water_park', name: 'Wakepark Brombachsee' })).toBeNull();
    expect(classify({ amenity: 'public_bath', name: 'Kneipp-Wassertretbecken' })).toBeNull();
    expect(classify({ amenity: 'public_bath', 'bath:type': 'lake', name: 'Badestelle Nymphensee' })).toBeNull();
    expect(classify({ amenity: 'public_bath', 'bath:type': 'hammam', name: 'Pascha' })).toBeNull();
    expect(classify({ leisure: 'swimming_pool', name: 'Löschteich Kleinmünster', access: 'yes' })).toBeNull();
    expect(classify({ leisure: 'water_park', name: 'Grafenauer Hallenbädle' })).toBe('hallen');
    expect(classify({ leisure: 'water_park', name: 'Lehrschwimmbecken Bittenfeld' })).toBe('hallen');
    expect(classify({ leisure: 'water_park', name: 'Taucheinstieg 1' })).toBeNull();
    expect(classify({ amenity: 'public_bath', name: 'Luftbad Göggingen' })).toBeNull();
    expect(classify({ amenity: 'public_bath', name: 'Schwimmbad Winterberg' })).toBe('hallen');
  });

  it('ordnet Sportzentren ohne klare Angabe über ihre Becken ein', () => {
    const site = toBath(feature('w7', { leisure: 'sports_centre', sport: 'swimming', name: 'Sportpark' }, { type: 'Polygon', coordinates: square(8, 50, 0.003) }), 'DE');
    expect(site.row.type).toBe('hallen');
    dedupe([site], [{ center: [8.001, 50.001], indoor: false }, { center: [8.002, 50.002], indoor: false }]);
    expect(site.row.type).toBe('frei');
    const hall = toBath(feature('w8', { leisure: 'sports_centre', sport: 'swimming', name: 'Sportpark 2' }, { type: 'Polygon', coordinates: square(9, 50, 0.003) }), 'DE');
    dedupe([hall], [{ center: [9.001, 50.001], indoor: true }, { center: [9.002, 50.002], indoor: false }]);
    expect(hall.row.type).toBe('hallen');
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

  it('übernimmt den Hinweis für Vereinsbäder', () => {
    const club = toBath(feature('w9', { leisure: 'swimming_pool', name: 'SV Delphin', access: 'members' }, { type: 'Polygon', coordinates: square(7, 51, 0.002) }), 'DE');
    expect(club.row.type).toBe('frei');
    expect(club.row.access).toBe('Nur für Vereinsmitglieder');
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
