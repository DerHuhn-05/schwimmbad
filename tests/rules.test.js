import { test } from "node:test";
import assert from "node:assert/strict";
import { precheck, isDeclined, canUndo, canEdit } from "../src/lib/rules.js";
import { edgeDist, dist } from "../src/lib/geo.js";
import { stats, BADGES, badgeState, badgeLevels, newBadges } from "../src/lib/stats.js";

const MIN = 60e3, HOUR = 3600e3, DAY = 86400e3;
const T = Date.UTC(2026, 5, 15, 12);
const bath = (id, type = "hallen", extra = {}) => ({ id, type, city: "Köln", region: "NRW", country_code: "DE", continent: "Europa", lat: 50.93, lng: 6.95, r: 50, ...extra });
const ci = (bath_id, ts, b = bath(bath_id), extra = {}) => ({ bath_id, ts, bath: b, req: { overall: 4, clean: 4, temp: "angenehm", crowd: "leer" }, opt: {}, act: [], meters: 0, ...extra });
const loc = { lat: 50.93, lng: 6.95, acc: 20 };

test("Genauigkeit über 150 m wird abgelehnt", () => {
  assert.equal(precheck({ checkins: [], loc: { ...loc, acc: 151 }, at: T }).code, "accuracy");
  assert.equal(precheck({ checkins: [], loc: { ...loc, acc: 150 }, at: T }), null);
});

test("5-Minuten-Sperre zwischen zwei Check-ins", () => {
  const r = precheck({ checkins: [ci("a", T - 4 * MIN)], loc, at: T });
  assert.equal(r.code, "cooldown");
  assert.equal(r.until, T + MIN);
  assert.equal(precheck({ checkins: [ci("a", T - 5 * MIN)], loc, bathId: "b", at: T }), null);
});

test("Dasselbe Bad frühestens nach 12 Stunden", () => {
  assert.equal(precheck({ checkins: [ci("a", T - 11 * HOUR)], loc, bathId: "a", at: T }).code, "same_bath");
  assert.equal(precheck({ checkins: [ci("a", T - 12 * HOUR)], loc, bathId: "a", at: T }), null);
});

test("„Nein“ gilt 30 Minuten oder bis 150 m weg", () => {
  const d = { a: { ts: T - 10 * MIN, lat: loc.lat, lng: loc.lng } };
  assert.equal(isDeclined(d, "a", loc, T), true);
  assert.equal(isDeclined(d, "a", loc, T + 21 * MIN), false);
  assert.equal(isDeclined(d, "a", { lat: loc.lat + 0.002, lng: loc.lng }, T), false); // ~220 m
});

test("Rückgängig 5 Minuten, Ergänzen 7 Tage", () => {
  assert.equal(canUndo({ ts: T - 4 * MIN }, T), true);
  assert.equal(canUndo({ ts: T - 6 * MIN }, T), false);
  assert.equal(canEdit({ ts: T - 6 * DAY }, T), true);
  assert.equal(canEdit({ ts: T - 8 * DAY }, T), false);
});

test("Abstand zur Fläche: drin = 0, sonst bis zum Rand", () => {
  const poly = bath("p", "frei", { lat: 50.9327, lng: 6.9497, polygon: [[6.949, 50.9323], [6.9504, 50.9323], [6.9504, 50.9331], [6.949, 50.9331], [6.949, 50.9323]] });
  assert.equal(edgeDist(poly, { lat: 50.9327, lng: 6.9497 }), 0);
  const d = edgeDist(poly, { lat: 50.93364, lng: 6.9497 }); // ~60 m nördlich
  assert.ok(d > 50 && d < 70, String(d));
  const circle = bath("c", "frei", { r: 100 });
  assert.equal(edgeDist(circle, { lat: 50.93, lng: 6.95 }), 0);
  assert.ok(Math.abs(edgeDist(circle, { lat: 50.93 + 0.0018, lng: 6.95 }) - 100) < 2);
  assert.ok(Math.abs(dist({ lat: 0, lng: 0 }, { lat: 1, lng: 0 }) - 111195) < 10);
});

test("Statistik zählt Bäder, Städte, Länder, Kontinente und Stammbad", () => {
  const s = stats([
    ci("a", T), ci("a", T - DAY), ci("b", T - 2 * DAY, bath("b", "frei", { city: "Wien", country_code: "AT" })),
    ci("c", T - 3 * DAY, bath("c", "therme", { city: "Sydney", country_code: "AU", continent: "Ozeanien" }), { meters: 1500 }),
  ]);
  assert.deepEqual([s.count, s.baths, s.cities, s.countries, s.conts, s.meters], [4, 3, 3, 3, 2, 1500]);
  assert.deepEqual(s.stamm, { id: "a", n: 2 });
});

test("Badges mit Stufen und neue Badges", () => {
  const welt = BADGES.find((b) => b.id === "welt");
  assert.deepEqual(badgeState(welt, { countries: 10 }), { v: 10, lvl: 2, next: 25, max: false });
  const before = badgeLevels(stats([]));
  const after = badgeLevels(stats([ci("a", T)]));
  assert.deepEqual(newBadges(before, after).map((x) => x.b.id), ["erster"]);
  const early = stats([ci("a", new Date(2026, 3, 10, 6, 30).getTime(), bath("a", "frei"))]);
  assert.equal(early.early, 1);
  assert.equal(early.cold, 1); // Freibad im April
});
