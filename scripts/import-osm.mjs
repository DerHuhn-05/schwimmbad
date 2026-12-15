#!/usr/bin/env node
/**
 * Schreibt öffentliche Bäder aus einem OpenStreetMap-Auszug in die Supabase-Tabelle bahnfrei.baths.
 * Eingabe: GeoJSON-Sequenz von `osmium export` (siehe .github/workflows/import-osm.yml).
 *
 *   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/import-osm.mjs baeder.geojsonseq DE
 *   node scripts/import-osm.mjs baeder.geojsonseq DE --dry-run     # nur zählen, nichts schreiben
 *
 * Kartendaten © OpenStreetMap-Mitwirkende, ODbL.
 */
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

const MIN_POOL_AREA = 150; // m² – kleinere Becken sind meist Planschbecken oder Gartenpools
const BATCH = 500;

export const CONTINENT = (() => {
  const m = {
    Europa: 'AD AL AT BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SK SM UA VA XK',
    Asien: 'AE AF AM AZ BD BH BN BT CN GE HK ID IL IN IQ IR JO JP KG KH KP KR KW KZ LA LB LK MM MN MO MV MY NP OM PH PK PS QA SA SG SY TH TJ TL TM TR TW UZ VN YE',
    Afrika: 'AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SL SN SO SS ST SZ TD TG TN TZ UG YT ZA ZM ZW',
    Nordamerika: 'AG AI AW BB BL BM BQ BS BZ CA CR CU CW DM DO GD GL GP GT HN HT JM KN KY LC MF MQ MS MX NI PA PM PR SV SX TC TT US VC VG VI',
    Südamerika: 'AR BO BR CL CO EC FK GF GY PE PY SR UY VE',
    Ozeanien: 'AS AU CK FJ FM GU KI MH MP NC NF NR NU NZ PF PG PN PW SB TK TO TV VU WF WS',
    Antarktis: 'AQ',
  };
  const out = {};
  for (const [c, codes] of Object.entries(m)) for (const k of codes.split(' ')) out[k] = c;
  return out;
})();

/**
 * Offizielles Strand- oder Seebad statt freier Badestelle: ein bewirtschafteter Strand (beach_resort)
 * oder eine Badestelle mit Betreiber, Öffnungszeiten, Eintritt, Badeaufsicht oder Website.
 */
export function isOfficialBathingPlace(t) {
  if (t.leisure === 'beach_resort') return true;
  return !!(t.operator || t.opening_hours || t.fee === 'yes' || t.supervised === 'yes' || t.lifeguard === 'yes' || t.website || t['contact:website'] || t.url);
}

/**
 * Ordnet OSM-Tags einem Badtyp zu; null = nicht importieren.
 * Nicht dabei: private Becken, Hotelbäder (nur für Gäste) und freie Badestellen an Meer, See oder Fluss.
 * Vereinsbäder (nur für Mitglieder) sind normale Bäder mit Hinweis.
 */
export function classify(t) {
  const access = t.access || '';
  if (access === 'private' || access === 'no' || access === 'customers' || t.tourism === 'hotel') return null;
  if (t.leisure === 'water_park') return 'spass';
  if (t.amenity === 'public_bath') return 'therme';
  if (t.leisure === 'beach_resort' || t.leisure === 'bathing_place' || t.leisure === 'swimming_area') return isOfficialBathingPlace(t) ? 'natur' : null;
  if (t.leisure === 'sports_centre' && /(^|;)swimming(;|$)/.test(t.sport || '')) return t.indoor === 'no' ? 'frei' : 'hallen';
  if (t.leisure === 'swimming_pool') {
    if (!t.name) return null; // namenlose Becken auf Grundstücken ausschließen
    if (t.indoor === 'yes' || t.location === 'indoor') return 'hallen';
    return access === 'yes' || access === 'public' || access === 'permissive' || access === 'members' ? 'frei' : null;
  }
  return null;
}

function features(t) {
  const f = [];
  if (t.diving === 'yes' || t['diving:platform']) f.push('Sprungturm 1/3/5 m');
  if (t.sauna === 'yes') f.push('Sauna');
  if (t.slide === 'yes' || t.water_slide === 'yes') f.push('Rutsche');
  if (t.length === '50' || t['swimming_pool:length'] === '50') f.push('Sportbecken 50 m');
  if (t.length === '25' || t['swimming_pool:length'] === '25') f.push('Sportbecken 25 m');
  return f;
}

/** Fläche eines Rings in m² (lokale Projektion) */
export function area(ring) {
  const k = 111_320, c = Math.cos((ring[0][1] * Math.PI) / 180);
  let a = 0;
  for (let i = 0; i < ring.length - 1; i++) a += ring[i][0] * c * k * (ring[i + 1][1] * k) - ring[i + 1][0] * c * k * (ring[i][1] * k);
  return Math.abs(a / 2);
}

function inRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const wktRing = (r) => '(' + r.map(([x, y]) => `${x.toFixed(7)} ${y.toFixed(7)}`).join(',') + ')';
const TYPE_IDS = { n: 'node', w: 'way', r: 'relation', a: 'area' };

/** GeoJSON-Feature von osmium → Zeile für bahnfrei.baths (oder null) */
export function toBath(feature, cc) {
  const t = feature.properties || {};
  const type = classify(t);
  const name = t.name || t['name:de'] || t['name:en'];
  if (!type || !name) return null;
  const g = feature.geometry;
  // Äußere Ringe aller Polygone
  const outers = g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map((p) => p[0]) : [];
  let geom, center;
  if (outers.length) {
    if (t.leisure === 'swimming_pool' && outers.reduce((s, r) => s + area(r), 0) < MIN_POOL_AREA) return null;
    geom = g.type === 'Polygon'
      ? `SRID=4326;POLYGON(${g.coordinates.map(wktRing).join(',')})`
      : `SRID=4326;MULTIPOLYGON(${g.coordinates.map((p) => '(' + p.map(wktRing).join(',') + ')').join(',')})`;
    const r = outers[0];
    center = [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
  } else if (g.type === 'Point') {
    geom = `SRID=4326;POINT(${g.coordinates[0]} ${g.coordinates[1]})`;
    center = g.coordinates;
  } else return null;
  const m = /^([nwra])(\d+)$/.exec(String(feature.id ?? ''));
  return {
    row: {
      id: m ? `${TYPE_IDS[m[1]]}/${m[2]}` : `osm/${name}/${center.join(',')}`,
      name,
      type,
      city: t['addr:city'] || t['is_in:city'] || null,
      region: t['addr:state'] || null,
      country_code: cc,
      continent: CONTINENT[cc] || null,
      geom,
      features: features(t),
      seasonal: type === 'frei' || /(Apr|May|Jun|Jul|Aug|Sep|Mai|seasonal)/i.test(t.opening_hours || '') || t.seasonal === 'yes',
      access: t.access === 'members' ? 'Nur für Vereinsmitglieder' : null,
      osm_tags: t,
    },
    rings: outers,
    center,
    pool: t.leisure === 'swimming_pool',
  };
}

/** Einzelne Becken innerhalb eines Sport- oder Spaßbad-Geländes nicht doppelt zählen. */
export function dedupe(items) {
  const sites = items.filter((x) => x.rings.length && !x.pool);
  return items.filter((x) => !x.pool || !sites.some((s) => s.rings.some((r) => inRing(x.center, r))));
}

async function upsert(rows) {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  for (let i = 0; i < rows.length; i += BATCH) {
    const res = await fetch(`${url}/rest/v1/baths?on_conflict=id`, {
      method: 'POST',
      headers: {
        apikey: key,
        // Alter service_role-Key (JWT, beginnt mit „eyJ“) zusätzlich als Bearer; neuer Secret-Key (sb_secret_…) nur als apikey
        ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}),
        'Content-Type': 'application/json',
        'Content-Profile': 'bahnfrei', // nur ins Schema von Bahnfrei schreiben (Projekt wird geteilt)
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify(rows.slice(i, i + BATCH)),
    });
    if (!res.ok) throw new Error(`Schreiben fehlgeschlagen (${res.status}): ${await res.text()}`);
    process.stdout.write(`\r${Math.min(i + BATCH, rows.length)} / ${rows.length} geschrieben`);
  }
  process.stdout.write('\n');
}

async function main() {
  const [file, cc] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const dry = process.argv.includes('--dry-run');
  if (!file || !/^[A-Z]{2}$/.test(cc || '')) {
    console.error('Aufruf: node scripts/import-osm.mjs <datei.geojsonseq> <ISO-Ländercode, z. B. DE> [--dry-run]');
    process.exit(1);
  }
  if (!dry && (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY)) {
    console.error('SUPABASE_URL und SUPABASE_SERVICE_ROLE_KEY fehlen (oder --dry-run verwenden).');
    process.exit(1);
  }
  const items = [];
  for await (const line of createInterface({ input: createReadStream(file) })) {
    const s = line.replace(/^\x1e/, '').trim(); // osmium setzt vor jede Zeile ein Trennzeichen
    if (!s) continue;
    const b = toBath(JSON.parse(s), cc);
    if (b) items.push(b);
  }
  const rows = dedupe(items).map((x) => x.row);
  const byType = rows.reduce((m, r) => ((m[r.type] = (m[r.type] || 0) + 1), m), {});
  console.log(`${cc}: ${rows.length} Bäder`, byType);
  if (!dry) await upsert(rows);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
