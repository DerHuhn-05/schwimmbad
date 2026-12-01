#!/usr/bin/env node
/**
 * Importiert öffentliche Bäder aus OpenStreetMap (Overpass API) in die Supabase-Tabelle `bahnfrei.baths`.
 *
 *   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/import-osm.mjs DE AT CH
 *   node scripts/import-osm.mjs DE --dry-run          # nur zählen, nichts schreiben
 *
 * Länder als ISO-3166-Codes. Start mit Europa, dann weitere Kontinente in Etappen; monatlich wiederholen.
 * Kartendaten © OpenStreetMap-Mitwirkende, ODbL.
 */
import { pathToFileURL } from "node:url";

const OVERPASS = process.env.OVERPASS_URL || "https://overpass-api.de/api/interpreter";
const MIN_POOL_AREA = 150; // m² – kleinere Becken sind meist Planschbecken oder Gartenpools

export const CONTINENT = (() => {
  const m = {
    Europa: "AD AL AT BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SK SM UA VA XK",
    Asien: "AE AF AM AZ BD BH BN BT CN GE HK ID IL IN IQ IR JO JP KG KH KP KR KW KZ LA LB LK MM MN MO MV MY NP OM PH PK PS QA SA SG SY TH TJ TL TM TR TW UZ VN YE",
    Afrika: "AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SL SN SO SS ST SZ TD TG TN TZ UG YT ZA ZM ZW",
    Nordamerika: "AG AI AW BB BL BM BQ BS BZ CA CR CU CW DM DO GD GL GP GT HN HT JM KN KY LC MF MQ MS MX NI PA PM PR SV SX TC TT US VC VG VI",
    Südamerika: "AR BO BR CL CO EC FK GF GY PE PY SR UY VE",
    Ozeanien: "AS AU CK FJ FM GU KI MH MP NC NF NR NU NZ PF PG PN PW SB TK TO TV VU WF WS",
    Antarktis: "AQ",
  };
  const out = {};
  for (const [c, codes] of Object.entries(m)) for (const k of codes.split(" ")) out[k] = c;
  return out;
})();

/** Ordnet OSM-Tags einem Badtyp zu; null = nicht importieren. */
export function classify(t) {
  const access = t.access || "";
  if (access === "private" || access === "no") return null;
  if (t.leisure === "water_park") return "spass";
  if (t.amenity === "public_bath") return "therme";
  if (t.leisure === "bathing_place" || t.leisure === "swimming_area") return "natur";
  const members = access === "customers" || access === "members";
  if (t.leisure === "sports_centre" && /(^|;)swimming(;|$)/.test(t.sport || "")) return members ? "hotel" : t.indoor === "no" ? "frei" : "hallen";
  if (t.leisure === "swimming_pool") {
    if (!t.name) return null; // namenlose Becken auf Grundstücken ausschließen
    if (members) return "hotel";
    if (t.indoor === "yes" || t.location === "indoor") return "hallen";
    return access === "yes" || access === "public" || access === "permissive" ? "frei" : null;
  }
  return null;
}

function features(t) {
  const f = [];
  if (t["diving"] === "yes" || t["diving:platform"]) f.push("Sprungturm 1/3/5 m");
  if (t.sauna === "yes") f.push("Sauna");
  if (t.slide === "yes" || t["water_slide"] === "yes") f.push("Rutsche");
  if (t.length === "50" || t["swimming_pool:length"] === "50") f.push("Sportbecken 50 m");
  if (t.length === "25" || t["swimming_pool:length"] === "25") f.push("Sportbecken 25 m");
  return f;
}

// Fläche in m² (lokale Projektion)
function area(ring) {
  const lat0 = (ring[0][1] * Math.PI) / 180, k = 111320;
  let a = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1, y1] = ring[i], [x2, y2] = ring[i + 1];
    a += x1 * k * Math.cos(lat0) * (y2 * k) - x2 * k * Math.cos(lat0) * (y1 * k);
  }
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
const closed = (r) => r.length > 3 && r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1];
const wktRing = (r) => "(" + r.map(([x, y]) => `${x.toFixed(7)} ${y.toFixed(7)}`).join(",") + ")";

/** Wandelt ein Overpass-Element in eine Zeile für `baths` um (oder null). */
export function toBath(el, cc) {
  const t = el.tags || {};
  const type = classify(t);
  if (!type) return null;
  let rings = [];
  if (el.type === "way" && el.geometry) rings = [el.geometry.map((p) => [p.lon, p.lat])];
  if (el.type === "relation") rings = (el.members || []).filter((m) => m.role === "outer" && m.geometry).map((m) => m.geometry.map((p) => [p.lon, p.lat]));
  rings = rings.filter(closed);
  let geom, center;
  if (rings.length) {
    if (t.leisure === "swimming_pool" && rings.reduce((s, r) => s + area(r), 0) < MIN_POOL_AREA) return null;
    geom = rings.length === 1 ? `SRID=4326;POLYGON(${wktRing(rings[0])})` : `SRID=4326;MULTIPOLYGON(${rings.map((r) => "(" + wktRing(r) + ")").join(",")})`;
    const r = rings[0];
    center = [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
  } else {
    const lon = el.lon ?? el.center?.lon, lat = el.lat ?? el.center?.lat;
    if (lon == null) return null;
    geom = `SRID=4326;POINT(${lon} ${lat})`;
    center = [lon, lat];
  }
  const name = t.name || t["name:de"] || t["name:en"];
  if (!name) return null;
  return {
    row: {
      id: `${el.type}/${el.id}`,
      name,
      type,
      city: t["addr:city"] || t["is_in:city"] || null,
      region: t["addr:state"] || null,
      country_code: cc,
      continent: CONTINENT[cc] || null,
      geom,
      features: features(t),
      seasonal: type === "frei" || /(Apr|May|Jun|Jul|Aug|Sep|Mai|seasonal)/i.test(t.opening_hours || "") || t.seasonal === "yes",
      access: type === "hotel" ? (t.access === "members" ? "Nur für Mitglieder" : "Nur für Gäste") : null,
      osm_tags: t,
    },
    rings,
    center,
  };
}

/** Einzelne Becken innerhalb eines Sport- oder Spaßbad-Geländes nicht doppelt zählen. */
export function dedupe(items) {
  const sites = items.filter((x) => x.rings.length && x.row.osm_tags.leisure !== "swimming_pool");
  return items.filter((x) => x.row.osm_tags.leisure !== "swimming_pool" || !sites.some((s) => s.rings.some((r) => inRing(x.center, r))));
}

function query(cc) {
  return `[out:json][timeout:600];
area["ISO3166-1"="${cc}"][admin_level=2]->.a;
(
  nwr["leisure"="sports_centre"]["sport"~"(^|;)swimming(;|$)"](area.a);
  nwr["leisure"="swimming_pool"]["name"](area.a);
  nwr["leisure"="water_park"](area.a);
  nwr["amenity"="public_bath"](area.a);
  nwr["leisure"~"^(bathing_place|swimming_area)$"]["name"](area.a);
);
out geom tags;`;
}

async function upsert(rows) {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("SUPABASE_URL und SUPABASE_SERVICE_ROLE_KEY fehlen (oder --dry-run verwenden).");
  for (let i = 0; i < rows.length; i += 500) {
    const res = await fetch(`${url}/rest/v1/baths?on_conflict=id`, {
      method: "POST",
      // Content-Profile: Bahnfrei liegt im Schema `bahnfrei` (das Projekt teilt sich Bahnfrei mit Zela-2027).
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Profile": "bahnfrei", "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(rows.slice(i, i + 500)),
    });
    if (!res.ok) throw new Error(`Upsert fehlgeschlagen (${res.status}): ${await res.text()}`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const dry = args.includes("--dry-run");
  const countries = args.filter((a) => /^[A-Za-z]{2}$/.test(a)).map((a) => a.toUpperCase());
  if (!countries.length) {
    console.log("Aufruf: node scripts/import-osm.mjs DE AT CH [--dry-run]");
    process.exit(1);
  }
  for (const cc of countries) {
    process.stdout.write(`${cc}: frage Overpass ab … `);
    const res = await fetch(OVERPASS, { method: "POST", body: "data=" + encodeURIComponent(query(cc)), headers: { "Content-Type": "application/x-www-form-urlencoded" } });
    if (!res.ok) throw new Error(`Overpass ${res.status}`);
    const { elements } = await res.json();
    const items = dedupe(elements.map((e) => toBath(e, cc)).filter(Boolean));
    const byType = items.reduce((m, x) => ((m[x.row.type] = (m[x.row.type] || 0) + 1), m), {});
    console.log(`${items.length} Bäder`, byType);
    if (!dry) await upsert(items.map((x) => x.row));
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
