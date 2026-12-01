// Karte mit MapLibre: Bäder als Pins mit Clustern, Filter nach Badtyp, eigene Sammlung, Badfläche.
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { $, $$, esc, fmtDist, debounce } from "../lib/util.js";
import { ic, mark, miniStars } from "../lib/icons.js";
import { MAIN_TYPES, TYPES } from "../lib/constants.js";
import { edgeDist } from "../lib/geo.js";
import { api, isDemo } from "../data/index.js";
import { S, saveUi, cacheBaths, visitedIds } from "../store.js";
import { openSheet, closeSheet, toast } from "../ui/sheet.js";
import { typeIcon, typeName } from "../ui/parts.js";
import { openLocationSheet } from "./checkin.js";
import { openSuggestNew } from "./bad.js";

const STYLE_LIGHT = import.meta.env.VITE_MAP_STYLE_LIGHT || "https://tiles.openfreemap.org/styles/positron";
const STYLE_DARK = import.meta.env.VITE_MAP_STYLE_DARK || "https://tiles.openfreemap.org/styles/dark";
const dark = () =>
  document.documentElement.dataset.theme === "dark" || (document.documentElement.dataset.theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

let map = null, mapEl = null, loaded = [], selected = null, meMarker = null;

function filtered() {
  const f = S.ui.filters, vis = visitedIds();
  const all = new Map(loaded.map((b) => [b.id, b]));
  // Eigene Sammlung und Merkliste sind immer da, auch weit herausgezoomt.
  for (const b of S.bathCache.values()) if (vis.has(b.id) || S.bookmarks.includes(b.id)) all.set(b.id, b);
  return [...all.values()].filter(
    (b) => (b.type !== "hotel" || S.ui.showHotel) && (!f.types.length || f.types.includes(b.type)) && (!f.unvisited || !vis.has(b.id)) && (!f.saved || S.bookmarks.includes(b.id)),
  );
}

function geojson() {
  const vis = visitedIds();
  return {
    type: "FeatureCollection",
    features: filtered().map((b) => ({
      type: "Feature",
      id: undefined,
      properties: { id: b.id, v: vis.has(b.id) ? 1 : 0, sel: b.id === selected ? 1 : 0 },
      geometry: { type: "Point", coordinates: [b.lng, b.lat] },
    })),
  };
}

const refresh = () => map?.getSource("baths")?.setData(geojson());

const loadBBox = debounce(async () => {
  if (!map) return;
  if (!isDemo && map.getZoom() < 7) {
    loaded = [];
    refresh();
    return;
  }
  const b = map.getBounds();
  try {
    loaded = await api.bathsInBBox([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]);
    cacheBaths(loaded);
    refresh();
  } catch {
    toast("Bäder konnten nicht geladen werden.");
  }
}, 250);

function addLayers() {
  const pool = css("--pool") || "#0a6ebd", white = "#ffffff", surface = css("--surface-raised") || "#ffffff";
  // Wasserflächen im Markenblau tönen
  for (const l of map.getStyle().layers) if (l.type === "fill" && /water/.test(l.id)) map.setPaintProperty(l.id, "fill-color", css("--map-sea") || "#e3f2fb");
  map.addSource("baths", { type: "geojson", data: geojson(), cluster: true, clusterRadius: 44, clusterMaxZoom: 12 });
  map.addSource("shape", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({ id: "shape-fill", type: "fill", source: "shape", paint: { "fill-color": css("--pool-bright") || "#2fa4e7", "fill-opacity": 0.2 } });
  map.addLayer({ id: "shape-line", type: "line", source: "shape", paint: { "line-color": css("--pool-bright") || "#2fa4e7", "line-width": 2 } });
  map.addLayer({
    id: "clusters", type: "circle", source: "baths", filter: ["has", "point_count"],
    paint: { "circle-color": pool, "circle-stroke-color": white, "circle-stroke-width": 3, "circle-radius": ["step", ["get", "point_count"], 16, 10, 20, 100, 26] },
  });
  // Zahlen im Cluster brauchen Glyphen aus dem Kartenstil
  if (map.getStyle().glyphs) map.addLayer({
    id: "cluster-count", type: "symbol", source: "baths", filter: ["has", "point_count"],
    layout: { "text-field": ["get", "point_count_abbreviated"], "text-font": ["Noto Sans Bold"], "text-size": 13, "text-allow-overlap": true },
    paint: { "text-color": white },
  });
  map.addLayer({
    id: "pins", type: "circle", source: "baths", filter: ["!", ["has", "point_count"]],
    paint: {
      "circle-radius": ["case", ["==", ["get", "sel"], 1], 11, 8],
      "circle-color": ["case", ["==", ["get", "v"], 1], pool, surface],
      "circle-stroke-color": ["case", ["==", ["get", "v"], 1], white, pool],
      "circle-stroke-width": 3,
    },
  });
  map.on("click", "clusters", async (e) => {
    const f = e.features[0];
    const z = await map.getSource("baths").getClusterExpansionZoom(f.properties.cluster_id);
    map.easeTo({ center: f.geometry.coordinates, zoom: z + 0.5 });
  });
  map.on("click", "pins", (e) => select(e.features[0].properties.id));
  map.on("click", (e) => {
    if (!map.queryRenderedFeatures(e.point, { layers: ["pins", "clusters"] }).length) select(null);
  });
  for (const l of ["pins", "clusters"]) {
    map.on("mouseenter", l, () => (map.getCanvas().style.cursor = "pointer"));
    map.on("mouseleave", l, () => (map.getCanvas().style.cursor = ""));
  }
}

async function select(id) {
  selected = id;
  refresh();
  const card = $("#mcard");
  if (!card) return;
  map.getSource("shape")?.setData({ type: "FeatureCollection", features: [] });
  if (!id) return (card.innerHTML = "");
  const b = S.bathCache.get(id);
  const n = S.checkins.filter((c) => c.bath_id === id).length;
  card.innerHTML = `<button class="card li pr" data-act="bad" data-id="${esc(id)}" style="padding:var(--space-3) var(--space-4);border-radius:var(--radius-lg)"><span class="type-ic">${ic(typeIcon(b.type))}</span><span class="grow"><span class="t" style="display:block">${esc(b.name)}</span><span class="sub">${typeName(b.type)}${b.city ? " · " + esc(b.city) : ""}${S.loc ? " · " + fmtDist(edgeDist(b, S.loc)) : ""}</span><span class="foot" style="display:block" id="mcard-x">${n ? n + "× besucht" : "noch nicht besucht"}</span></span>${ic("chev", "chev")}</button>`;
  const full = await api.bath(id).catch(() => null);
  if (!full || selected !== id) return;
  if (full.stats?.n) $("#mcard-x").innerHTML = `${miniStars(full.stats.overall)} · ${n ? n + "× besucht" : "noch nicht besucht"}`;
  const shape = full.shape || (isDemo ? circle(full) : null);
  if (shape) map.getSource("shape")?.setData({ type: "Feature", geometry: shape, properties: {} });
}

function circle(b) {
  const pts = [], k = 111320;
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * 2 * Math.PI;
    pts.push([b.lng + (Math.cos(a) * b.r) / (k * Math.cos((b.lat * Math.PI) / 180)), b.lat + (Math.sin(a) * b.r) / k]);
  }
  return { type: "Polygon", coordinates: [pts] };
}

function updateMe() {
  if (!map || !S.loc) return;
  if (!meMarker) {
    const el = document.createElement("div");
    el.className = "me-dot";
    el.setAttribute("aria-label", "Dein Standort");
    meMarker = new maplibregl.Marker({ element: el });
  }
  meMarker.setLngLat([S.loc.lng, S.loc.lat]).addTo(map);
}

export function viewMap(main) {
  main.className = "fill";
  const f = S.ui.filters;
  main.innerHTML = `<div class="map" id="map" role="region" aria-label="Karte der Bäder"></div>
  <div class="map-top">
   <div class="row" style="justify-content:space-between"><div class="row" style="gap:var(--space-3)"><span style="display:block;box-shadow:var(--shadow-card);border-radius:12px">${mark(40)}</span><span class="title-2" style="font-weight:800">bahnfrei</span></div>
   <div class="row"><button class="icon-btn pr" id="msearch" aria-label="Bad suchen">${ic("search")}</button><button class="avatar pr" data-act="profile" aria-label="Profil und Einstellungen" style="box-shadow:var(--shadow-card)">${esc((S.user?.username || "?").slice(0, 1).toUpperCase())}</button></div></div>
   <div class="chips scroll" id="mf">${MAIN_TYPES.map((t) => `<button class="chip" data-ft="${t}" aria-pressed="${f.types.includes(t)}">${ic(TYPES[t].ic, "sm")}${TYPES[t].n}</button>`).join("")}
    <button class="chip" data-fx="unvisited" aria-pressed="${f.unvisited}">Noch nicht besucht</button><button class="chip" data-fx="saved" aria-pressed="${f.saved}">${ic("bookmark", "sm")}Merkliste</button></div>
  </div>
  <div class="map-ctrl"><button class="icon-btn pr" id="zi" aria-label="Hineinzoomen">${ic("plus")}</button><button class="icon-btn pr" id="zo" aria-label="Herauszoomen">${ic("minus")}</button><button class="icon-btn pr" id="me" aria-label="Zu meinem Standort">${ic("locate")}</button><button class="icon-btn pr" id="ml" aria-label="Als Liste anzeigen">${ic("list")}</button></div>
  <div class="map-card" id="mcard"></div>`;

  $("#mf").onclick = (e) => {
    const c = e.target.closest(".chip");
    if (!c) return;
    if (c.dataset.ft) {
      const a = S.ui.filters.types, i = a.indexOf(c.dataset.ft);
      i < 0 ? a.push(c.dataset.ft) : a.splice(i, 1);
    } else S.ui.filters[c.dataset.fx] = !S.ui.filters[c.dataset.fx];
    saveUi();
    $$("#mf .chip").forEach((x) => x.setAttribute("aria-pressed", x.dataset.ft ? S.ui.filters.types.includes(x.dataset.ft) : !!S.ui.filters[x.dataset.fx]));
    select(null);
  };
  $("#me").onclick = () => {
    if (!S.loc) return openLocationSheet();
    map.flyTo({ center: [S.loc.lng, S.loc.lat], zoom: Math.max(map.getZoom(), 14) });
  };
  $("#ml").onclick = openList;
  $("#zi").onclick = () => map?.zoomIn();
  $("#zo").onclick = () => map?.zoomOut();
  $("#msearch").onclick = openSearch;

  // Karte einmal erzeugen und beim Tab-Wechsel wiederverwenden (spart Kacheln und Zeit).
  const holder = $("#map");
  if (map && mapEl) {
    holder.replaceWith(mapEl);
    mapEl.id = "map";
    map.resize();
    refresh();
    updateMe();
    return;
  }
  const v = S.ui.mapView;
  const start = S.loc ? { center: [S.loc.lng, S.loc.lat], zoom: 13 } : v || { center: [10.4, 51.1], zoom: 5 };
  map = new maplibregl.Map({ container: holder, style: dark() ? STYLE_DARK : STYLE_LIGHT, ...start, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false });
  map.touchZoomRotate.disableRotation();
  mapEl = holder;
  map.on("load", () => {
    addLayers();
    loadBBox();
    updateMe();
  });
  map.on("moveend", () => {
    const c = map.getCenter();
    S.ui.mapView = { center: [c.lng, c.lat], zoom: map.getZoom() };
    saveUi();
    loadBBox();
  });
  map.on("error", (e) => console.warn("Karte:", e.error?.message || e));
}

export function onLocationChanged() {
  updateMe();
  if (map && S.loc && S.ui.tab === "karte") map.flyTo({ center: [S.loc.lng, S.loc.lat], zoom: Math.max(map.getZoom(), 13) });
}
export const mapRefresh = refresh;

function openList() {
  const vis = visitedIds();
  const list = filtered().map((b) => ({ b, d: S.loc ? edgeDist(b, S.loc) : null })).sort((a, b) => (a.d ?? 0) - (b.d ?? 0) || a.b.name.localeCompare(b.b.name)).slice(0, 200);
  const s = openSheet(
    `<h2 class="title-2">${S.loc ? "Bäder in der Nähe" : "Bäder im Kartenausschnitt"}</h2><div class="list">${
      list.map(({ b, d }) => `<button class="li" data-act="bad" data-id="${esc(b.id)}"><span class="type-ic">${ic(typeIcon(b.type))}</span><span class="grow"><span class="t" style="display:block">${esc(b.name)}</span><span class="sub">${typeName(b.type)}${b.city ? " · " + esc(b.city) : ""}${d != null ? " · " + fmtDist(d) : ""}${b.seasonal ? " · saisonal" : ""}</span></span>${vis.has(b.id) ? `<span style="color:var(--success)" aria-label="besucht">${ic("check")}</span>` : ""}</button>`).join("") ||
      `<p class="sub" style="padding:16px;margin:0">Kein Bad passt zu den Filtern. Zoom hinein oder ändere die Filter.</p>`
    }</div>`,
    { full: true, label: "Liste" },
  );
  s.addEventListener("click", (e) => e.target.closest("[data-act=bad]") && closeSheet(true), true);
}

function openSearch() {
  const s = openSheet(
    `<h2 class="title-2">Bad suchen</h2><input class="input" id="q" type="search" placeholder="Name, Stadt oder Land" autocomplete="off" aria-label="Bad suchen"><div class="list" id="qr" hidden></div>
    <p class="foot" style="margin:0">Dein Bad fehlt? <button class="link" id="newbath">Bad vorschlagen</button></p>`,
    { full: true, label: "Suche" },
  );
  const run = debounce(async (q) => {
    const r = $("#qr", s);
    const res = await api.searchBaths(q).catch(() => []);
    cacheBaths(res);
    r.hidden = !q;
    r.innerHTML = res.length
      ? res.map((b) => `<button class="li" data-go="${esc(b.id)}"><span class="type-ic">${ic(typeIcon(b.type))}</span><span class="grow"><span class="t" style="display:block">${esc(b.name)}</span><span class="sub">${typeName(b.type)}${b.city ? " · " + esc(b.city) : ""}</span></span>${ic("chev", "chev")}</button>`).join("")
      : `<p class="sub" style="padding:16px;margin:0">Nichts gefunden. Meintest du ein anderes Bad? Du kannst es vorschlagen.</p>`;
  }, 250);
  $("#q", s).oninput = (e) => run(e.target.value);
  $("#q", s).focus();
  $("#newbath", s).onclick = () => openSuggestNew($("#q", s).value);
  s.addEventListener("click", (e) => {
    const g = e.target.closest("[data-go]");
    if (!g) return;
    const b = S.bathCache.get(g.dataset.go);
    closeSheet(true);
    map?.flyTo({ center: [b.lng, b.lat], zoom: 15 });
    setTimeout(() => select(b.id), 600);
  });
}

