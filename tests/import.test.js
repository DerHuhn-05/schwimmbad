import { test } from "node:test";
import assert from "node:assert/strict";
import { classify, toBath, dedupe, CONTINENT } from "../scripts/import-osm.mjs";

test("OSM-Tags → Badtyp", () => {
  assert.equal(classify({ leisure: "sports_centre", sport: "swimming" }), "hallen");
  assert.equal(classify({ leisure: "sports_centre", sport: "swimming;fitness", access: "members" }), "hotel");
  assert.equal(classify({ leisure: "swimming_pool", name: "Freibad Süd", access: "yes" }), "frei");
  assert.equal(classify({ leisure: "swimming_pool", name: "Becken", indoor: "yes" }), "hallen");
  assert.equal(classify({ leisure: "swimming_pool", access: "yes" }), null); // ohne Namen
  assert.equal(classify({ leisure: "swimming_pool", name: "Pool", access: "private" }), null);
  assert.equal(classify({ leisure: "water_park" }), "spass");
  assert.equal(classify({ amenity: "public_bath", "bath:type": "thermal" }), "therme");
  assert.equal(classify({ leisure: "bathing_place", name: "Badesee" }), "natur");
  assert.equal(CONTINENT.DE, "Europa");
  assert.equal(CONTINENT.AU, "Ozeanien");
});

const sq = (x, y, d) => [[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]].map(([lon, lat]) => ({ lon, lat }));

test("Fläche, Mindestgröße und Doppelte", () => {
  const site = toBath({ type: "way", id: 1, tags: { leisure: "sports_centre", sport: "swimming", name: "Sportbad" }, geometry: sq(6.9, 50.9, 0.002) }, "DE");
  assert.match(site.row.geom, /^SRID=4326;POLYGON/);
  assert.equal(site.row.continent, "Europa");
  const pool = toBath({ type: "way", id: 2, tags: { leisure: "swimming_pool", name: "Sportbecken", access: "yes" }, geometry: sq(6.9005, 50.9005, 0.0005) }, "DE");
  assert.ok(pool);
  assert.equal(dedupe([site, pool]).length, 1);
  const tiny = toBath({ type: "way", id: 3, tags: { leisure: "swimming_pool", name: "Planschbecken", access: "yes" }, geometry: sq(7, 51, 0.00005) }, "DE");
  assert.equal(tiny, null);
  const node = toBath({ type: "node", id: 4, lat: 51, lon: 7, tags: { leisure: "water_park", name: "Spaßbad" } }, "DE");
  assert.equal(node.row.geom, "SRID=4326;POINT(7 51)");
});
