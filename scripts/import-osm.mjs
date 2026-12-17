#!/usr/bin/env node
/**
 * Schreibt öffentliche Bäder aus einem OpenStreetMap-Auszug in die Supabase-Tabelle bahnfrei_baths.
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
 * Badtyp aus dem Namen. In OpenStreetMap sind viele deutsche Freibäder als water_park oder als
 * Sportzentrum ohne Hallen-Angabe eingetragen – der Name ist dort oft das verlässlichste Merkmal.
 */
export function typeFromName(name = '') {
  const n = name.toLowerCase();
  if (/hallenfreibad|kombibad|kombi-bad/.test(n)) return 'hallen';
  if (/naturbad|naturfreibad|naturerlebnisbad|naturschwimmbad|strandbad|seebad|badesee|flussbad|moorbad|badestelle|badeplatz|badestrand|badeweiher/.test(n)) return 'natur';
  if (/erlebnisbad|spaßbad|spassbad|freizeitbad|aqua ?park|aqualand|wasserwelt|wasserpark|water ?park|badeparadies|badeland|tropical|aquadrom|rutschen/.test(n)) return 'spass';
  if (/freibad|waldbad|waldschwimmbad|sommerbad|parkbad|freiluftbad|open[- ]?air|schwimmbad im freien|piscine (en )?plein air|openluchtbad/.test(n)) return 'frei';
  if (/therme|thermal|thermen|heilbad|kurbad|mineralbad|solebad|(^|[\s-])sole([\s-]|$)|(^|\s)spa(\s|$)/.test(n)) return 'therme';
  if (/hallenbad|hallenbäd|lehrschwimm|schwimmschule|schwimmhalle|hallenschwimmbad|schwimmzentrum|sportbad|stadtbad|piscine couverte|binnenbad|krytý bazén|kryty basen/.test(n)) return 'hallen';
  return null;
}

/** Kein Schwimmbad, auch wenn so getaggt: Wakeboard-Anlagen, Kneipp-Becken, Löschteiche … */
const NOT_A_BATH = /wakepark|wake ?park|wasserski|wakeboard|kneipp|wassertret|löschteich|feuerlösch|planschbecken|spielplatz|minigolf|hamam|hammam|fußbad|fussbad|taucheinstieg|tauchbasis|luftbad|inhalatorium|gradierwerk/i;

/**
 * Ordnet OSM-Tags einem Badtyp zu; null = nicht importieren. `why` sagt, woher der Typ kommt
 * („name“ ist sicher, „tag“ kann noch über die Becken im Gelände verbessert werden).
 * Nicht dabei: private Becken, Hotelbäder (nur für Gäste) und freie Badestellen an Meer, See oder Fluss.
 * Vereinsbäder (nur für Mitglieder) sind normale Bäder mit Hinweis.
 */
export function classifyWhy(t) {
  const access = t.access || '';
  if (access === 'private' || access === 'no' || access === 'customers' || t.tourism === 'hotel') return null;
  if (NOT_A_BATH.test(t.name || '')) return null;
  const byName = typeFromName(t.name);
  if (byName === 'natur' && /badestelle|badeplatz|badestrand|badeweiher/i.test(t.name || '') && !isOfficialBathingPlace(t) && t.leisure !== 'sports_centre') return null;
  if (t.leisure === 'beach_resort' || t.leisure === 'bathing_place' || t.leisure === 'swimming_area') {
    return isOfficialBathingPlace(t) ? { type: 'natur', why: 'tag' } : null;
  }
  if (t.leisure === 'water_park') {
    if (byName) return { type: byName, why: 'name' };
    // „Schwimmbad Musterstadt“ als water_park ist in Deutschland fast immer ein Freibad
    return { type: /bad/i.test(t.name || '') ? 'frei' : 'spass', why: 'tag' };
  }
  if (t.amenity === 'public_bath') {
    // bath:type: thermal/hot_spring = Therme; lake/river/sea = Badestelle (nur offizielle); onsen/hammam/foot_bath = keine Schwimmbäder
    const bt = t['bath:type'] || '';
    if (/hammam|onsen|foot_bath|sento/.test(bt)) return null;
    if (/lake|river|sea/.test(bt)) return isOfficialBathingPlace(t) ? { type: 'natur', why: 'tag' } : null;
    if (byName) return { type: byName, why: 'name' };
    return { type: /schwimmbad/i.test(t.name || '') ? 'hallen' : 'therme', why: 'tag' };
  }
  if (t.leisure === 'sports_centre' && /(^|;)swimming(;|$)/.test(t.sport || '')) {
    if (byName) return { type: byName, why: 'name' };
    if (t.indoor === 'no' || t.location === 'outdoor') return { type: 'frei', why: 'tag' };
    if (t.indoor === 'yes' || t.building) return { type: 'hallen', why: 'tag' };
    return { type: 'hallen', why: 'unsicher' }; // wird über die Becken im Gelände entschieden
  }
  if (t.leisure === 'swimming_pool') {
    if (!t.name) return null; // namenlose Becken auf Grundstücken ausschließen
    if (byName) return { type: byName, why: 'name' };
    if (t.indoor === 'yes' || t.location === 'indoor') return { type: 'hallen', why: 'tag' };
    // Außenbecken nur mit ausdrücklich öffentlichem Zugang (sonst oft Garten- oder Anlagenpools)
    return access === 'yes' || access === 'public' || access === 'permissive' || access === 'members' ? { type: 'frei', why: 'tag' } : null;
  }
  return null;
}

export const classify = (t) => classifyWhy(t)?.type ?? null;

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
  const c = classifyWhy(t);
  const name = t.name || t['name:de'] || t['name:en'];
  if (!c || !name) return null;
  const type = c.type;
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
    // Becken und Badebereiche innerhalb eines Bades zählen nicht extra
    pool: t.leisure === 'swimming_pool' || t.leisure === 'swimming_area',
    why: c.why,
    site: t.leisure === 'sports_centre' || t.leisure === 'water_park',
  };
}

/** Mittelpunkt und Hallen-Angabe eines Beckens (auch namenlos), um Anlagen ohne klare Angabe einzuordnen. */
export function poolInfo(feature) {
  const t = feature.properties || {};
  if (t.leisure !== 'swimming_pool') return null;
  const g = feature.geometry;
  const ring = g.type === 'Polygon' ? g.coordinates[0] : g.type === 'MultiPolygon' ? g.coordinates[0][0] : null;
  const center = ring ? [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length] : g.type === 'Point' ? g.coordinates : null;
  if (!center) return null;
  return { center, indoor: t.indoor === 'yes' || t.location === 'indoor' || t.covered === 'yes' };
}

/**
 * Einzelne Becken innerhalb eines Sport- oder Spaßbad-Geländes nicht doppelt zählen, und Sportzentren
 * ohne klare Angabe über ihre Becken einordnen: nur Außenbecken = Freibad, sonst Hallenbad.
 */
export function dedupe(items, pools = []) {
  const sites = items.filter((x) => x.rings.length && !x.pool);
  // Räumliches Raster: In Ländern wie Frankreich oder Spanien gibt es Hunderttausende private Becken.
  // Statt jedes Gelände mit jedem Becken zu vergleichen, nur Becken in den Rasterzellen des Geländes prüfen.
  const grid = new Map();
  const cell = ([x, y]) => `${Math.floor(x / CELL)}:${Math.floor(y / CELL)}`;
  const add = (pt, v) => {
    const k = cell(pt);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(v);
  };
  const near = (s) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const r of s.rings) for (const [x, y] of r) {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    const out = [];
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
      for (let j = Math.floor(y0 / CELL); j <= Math.floor(y1 / CELL); j++) out.push(...(grid.get(`${i}:${j}`) ?? []));
    return out;
  };
  for (const p of pools) add(p.center, { kind: 'pool', p });
  for (const x of items) if (x.pool) add(x.center, { kind: 'item', x });
  const swallowed = new Set();
  for (const s of sites) {
    const cand = near(s).filter((c) => s.rings.some((r) => inRing(c.kind === 'pool' ? c.p.center : c.x.center, r)));
    for (const c of cand) if (c.kind === 'item') swallowed.add(c.x);
    if (s.why !== 'unsicher') continue;
    const inside = cand.filter((c) => c.kind === 'pool').map((c) => c.p);
    if (inside.length && inside.every((p) => !p.indoor)) {
      s.row.type = 'frei';
      s.why = 'becken';
    }
  }
  return items.filter((x) => !swallowed.has(x));
}
const CELL = 0.01; // Grad, rund 1 km

async function upsert(rows) {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  for (let i = 0; i < rows.length; i += BATCH) {
    const res = await fetch(`${url}/rest/v1/bahnfrei_baths?on_conflict=id`, {
      method: 'POST',
      headers: {
        apikey: key,
        // Alter service_role-Key (JWT, beginnt mit „eyJ“) zusätzlich als Bearer; neuer Secret-Key (sb_secret_…) nur als apikey
        ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}),
        'Content-Type': 'application/json',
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
  const items = [], pools = [];
  for await (const line of createInterface({ input: createReadStream(file) })) {
    const s = line.replace(/^\x1e/, '').trim(); // osmium setzt vor jede Zeile ein Trennzeichen
    if (!s) continue;
    const f = JSON.parse(s);
    const p = poolInfo(f);
    if (p) pools.push(p);
    const b = toBath(f, cc);
    if (b) items.push(b);
  }
  const kept = dedupe(items, pools);
  const rows = kept.map((x) => x.row);
  const byType = rows.reduce((m, r) => ((m[r.type] = (m[r.type] || 0) + 1), m), {});
  console.log(`${cc}: ${rows.length} Bäder`, byType);
  if (process.argv.includes('--samples')) {
    // Prüfmodus: woher kommt der Typ, und Beispielnamen je Typ und Herkunft
    const groups = {};
    for (const x of kept) (groups[`${x.row.type} ← ${x.row.osm_tags.leisure || x.row.osm_tags.amenity} (${x.why})`] ||= []).push(x.row.name);
    for (const [k, names] of Object.entries(groups).sort((a, b) => b[1].length - a[1].length)) {
      const step = Math.max(1, Math.floor(names.length / 12));
      console.log(`\n${k}: ${names.length}\n  ` + names.filter((_, i) => i % step === 0).slice(0, 12).join(' | '));
    }
  }
  if (!dry) await upsert(rows);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
