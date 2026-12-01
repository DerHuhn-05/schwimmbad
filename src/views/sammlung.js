// Sammlung: Zahlen, Stammbad, Badtypen, Schwimm-Statistik, Liste/Zeitleiste/Länder, Jahresrückblick.
import { $, $$, esc, nf, ago, fmtDate, fmtTime, countryName, now, DAY } from "../lib/util.js";
import { ic, miniStars } from "../lib/icons.js";
import { MAIN_TYPES, TYPES } from "../lib/constants.js";
import { canEdit, canUndo } from "../lib/rules.js";
import { stats } from "../lib/stats.js";
import { api, isDemo } from "../data/index.js";
import { S, saveUi, myStats } from "../store.js";
import { openSheet } from "../ui/sheet.js";
import { typeIcon } from "../ui/parts.js";
import { header } from "./shell.js";
import { nav } from "../nav.js";

let COUNTRIES = null;
async function countries() {
  if (!COUNTRIES) COUNTRIES = await fetch(import.meta.env.BASE_URL + "data/countries.json").then((r) => r.json());
  return COUNTRIES;
}

export function viewSammlung(main) {
  const s = myStats(), cis = S.checkins, mode = S.ui.sammlung;
  const recent = stats(cis.filter((c) => c.ts > now() - 30 * DAY));
  const monthM = cis.filter((c) => c.ts > now() - 30 * DAY).reduce((a, c) => a + (+c.meters || 0), 0);
  const stamm = s.stamm && S.bathCache.get(s.stamm.id);
  const home = S.user?.home_city;
  const away = home ? new Set(cis.filter((c) => c.bath?.city && c.bath.city !== home).map((c) => c.bath_id)).size : null;
  const isSample = isDemo && cis.some((c) => String(c.id).startsWith("s-"));
  const maxType = Math.max(1, ...MAIN_TYPES.map((t) => s.types[t] || 0));

  main.innerHTML = `<div class="wrap">${header("Deine Bäder")}
  ${isSample ? `<div class="banner">${ic("alert")}<span class="grow">Das sind Beispieldaten, damit du die App ausprobieren kannst.</span><button class="btn btn-plain pr" id="clr" style="padding:0 8px">Leeren</button></div>` : ""}
  <div class="section" style="margin-top:var(--space-4)"><div class="stats">
   ${[["Bäder", s.baths, recent.baths ? `+${recent.baths} in 30 Tagen` : ""], ["Städte", s.cities], ["Länder", s.countries], ["Kontinente", s.conts], ["Check-ins", s.count], ["Geschwommen", nf(s.meters / 1000, 1), "km"]]
     .map(([l, v, x]) => `<div class="card stat"><span class="cap">${l}</span><b>${v}</b>${x ? `<small ${x === "km" ? 'style="color:var(--ink-muted);font-weight:400"' : ""}>${x}</small>` : ""}</div>`).join("")}
  </div>${away != null && s.baths ? `<p class="foot" style="margin:0">${away} ${away === 1 ? "Bad" : "Bäder"} außerhalb von ${esc(home)} · ${s.regions} ${s.regions === 1 ? "Region" : "Regionen"}</p>` : ""}</div>
  ${stamm ? `<div class="section"><span class="cap">Stammbad</span><button class="card li pr" data-act="bad" data-id="${esc(stamm.id)}"><span class="type-ic">${ic("flag")}</span><span class="grow"><span class="t" style="display:block">${esc(stamm.name)}</span><span class="sub">${s.stamm.n} Besuche${stamm.city ? " · " + esc(stamm.city) : ""}</span></span>${ic("chev", "chev")}</button></div>` : ""}
  ${s.count ? `<div class="section"><span class="cap">Nach Badtyp</span><div class="card col" style="gap:var(--space-3)">${MAIN_TYPES.map((t) => {
    const n = s.types[t] || 0;
    return `<div class="kv" style="grid-template-columns:24px 1fr auto 96px"><span style="color:var(--pool-ink)">${ic(TYPES[t].ic, "sm")}</span><span>${TYPES[t].n}</span><span class="tabnum sub">${n}</span><span class="bar"><span style="width:${(n / maxType) * 100}%"></span></span></div>`;
  }).join("")}</div></div>` : ""}
  ${s.meters ? `<div class="section"><span class="cap">Schwimmen</span><div class="card kv"><span>Strecke gesamt</span><b class="tabnum">${nf(s.meters)} m</b><span>Längste Einheit</span><b class="tabnum">${nf(s.longest)} m</b><span>Letzte 30 Tage</span><b class="tabnum">${nf(monthM)} m</b></div></div>` : ""}
  <div class="section"><div class="seg" role="tablist" id="sg">${[["liste", "Liste"], ["zeit", "Zeitleiste"], ["welt", "Länder"]].map(([k, l]) => `<button role="tab" data-m="${k}" aria-selected="${mode === k}">${l}</button>`).join("")}</div><div id="sv"></div></div>
  ${new Date().getMonth() === 11 && s.count ? `<div class="section"><button class="card li pr" id="yr" style="background:var(--pool);color:var(--on-pool)"><span class="grow"><span class="cap" style="color:var(--on-pool);opacity:.85">Dezember</span><span class="title-2" style="display:block;color:var(--on-pool)">Dein Jahr im Wasser</span></span>${ic("chev")}</button></div>` : ""}
  </div>`;

  $("#sg", main).onclick = (e) => {
    const b = e.target.closest("[data-m]");
    if (!b) return;
    S.ui.sammlung = b.dataset.m;
    saveUi();
    $$("#sg button", main).forEach((x) => x.setAttribute("aria-selected", x === b));
    sub();
  };
  $("#clr", main) && ($("#clr", main).onclick = async () => {
    await api.clearDemo();
    S.checkins = [];
    nav.render();
  });
  $("#yr", main) && ($("#yr", main).onclick = openYear);

  const sub = () => {
    const m = S.ui.sammlung, sv = $("#sv", main);
    if (!cis.length) {
      sv.innerHTML = `<div class="empty">${ic("wave")}<p class="headline" style="color:var(--ink);margin:0">Noch keine Bahn gezogen</p><p style="margin:0">Geh in ein Bad und tipp unten auf den roten Knopf. Dein erster Check-in bringt das Badge „Erster Sprung“.</p></div>`;
      return;
    }
    if (m === "liste") {
      const by = new Map();
      for (const c of cis) (by.get(c.bath_id) || by.set(c.bath_id, []).get(c.bath_id)).push(c);
      sv.innerHTML = `<div class="list">${[...by.values()].map((cs) => {
        const b = cs[0].bath, avg = cs.reduce((a, c) => a + c.req.overall, 0) / cs.length;
        return `<button class="li" data-act="bad" data-id="${esc(b.id)}"><span class="type-ic">${ic(typeIcon(b.type))}</span><span class="grow"><span class="t" style="display:block">${esc(b.name)}</span><span class="sub">${[b.city, countryName(b.country_code)].filter(Boolean).map(esc).join(", ")} · ${cs.length}×</span></span><span class="col" style="gap:2px;align-items:flex-end">${miniStars(avg)}<span class="foot">${ago(cs[0].ts)}</span></span></button>`;
      }).join("")}</div>`;
    } else if (m === "zeit") {
      let last = "";
      sv.innerHTML = `<div class="col" style="gap:var(--space-2)">${cis.map((c) => {
        const b = c.bath, mo = new Date(c.ts).toLocaleDateString("de-DE", { month: "long", year: "numeric" });
        const head = mo !== last ? `<span class="cap" style="margin-top:var(--space-3)">${mo}</span>` : "";
        last = mo;
        return head + `<div class="card col" style="gap:var(--space-2);padding:var(--space-3) var(--space-4)"><div class="row" style="justify-content:space-between;gap:var(--space-2)"><button class="headline link" data-act="bad" data-id="${esc(b.id)}" style="color:var(--ink);text-align:left">${esc(b.name)}</button>${miniStars(c.req.overall)}</div>
        <span class="sub">${fmtDate(c.ts)}, ${fmtTime(c.ts)} · ${esc(c.req.temp)} · ${esc(c.req.crowd)}${c.meters ? " · " + nf(c.meters) + " m" : ""}</span>${c.note ? `<span style="font-size:15px;line-height:20px">${esc(c.note)}</span>` : ""}
        ${c.photos?.length ? `<div class="photos">${c.photos.filter((p) => p.url).map((p) => `<img src="${esc(p.url)}" alt="Foto vom Bad" loading="lazy">`).join("")}</div>` : ""}
        ${canEdit(c) || canUndo(c) ? `<div class="row">${canEdit(c) ? `<button class="btn btn-plain pr" data-act="edit" data-id="${esc(c.id)}" style="padding:0;min-height:36px">Bewertung ergänzen</button>` : ""}${canUndo(c) ? `<button class="btn btn-destructive pr" data-act="undo" data-id="${esc(c.id)}" style="min-height:36px">${ic("undo", "sm")}Rückgängig</button>` : ""}</div>` : ""}</div>`;
      }).join("")}</div>`;
    } else {
      const codes = [...s.countrySet];
      sv.innerHTML = `<div class="card flat" style="padding:0;overflow:hidden;background:var(--map-sea)"><svg id="world" viewBox="0 0 360 200" role="img" aria-label="Weltkarte mit ${s.countries} besuchten Ländern" style="display:block;width:100%"></svg></div>
      <div class="chips">${codes.map((c) => `<span class="pill">${esc(countryName(c))}</span>`).join("")}</div>`;
      drawWorld($("#world", main), codes);
    }
  };
  sub();
}

// Natural-Earth-Namen, die von den englischen Intl-Namen abweichen
const NE_ALIAS = { US: "United States of America", CZ: "Czechia", BA: "Bosnia and Herz.", CD: "Dem. Rep. Congo", DO: "Dominican Rep.", KR: "South Korea", KP: "North Korea", CF: "Central African Rep.", SS: "S. Sudan", MK: "Macedonia", CI: "Côte d'Ivoire" };

async function drawWorld(svg, codes) {
  const C = await countries().catch(() => null);
  if (!C || !document.contains(svg)) return;
  const en = new Intl.DisplayNames(["en"], { type: "region" });
  const names = new Set(codes.flatMap((c) => [NE_ALIAS[c], en.of(c)].filter(Boolean)));
  const mx = (lng) => (lng + 180) / 360, my = (lat) => { const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
  const W = 360 / 0.86, P = (lng, lat) => [(mx(lng) - 0.07) * W, (my(lat) - 0.2) * W];
  svg.innerHTML = C.map((c) => `<path fill="${names.has(c.n) ? "var(--pool)" : "var(--map-land)"}" stroke="var(--map-border)" stroke-width=".3" d="${c.r.map((r) => { let s = ""; for (let i = 0; i < r.length; i += 2) { const [x, y] = P(r[i], r[i + 1]); s += (i ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1); } return s + "Z"; }).join("")}"/>`).join("");
}

function openYear() {
  const y = new Date().getFullYear(), cis = S.checkins.filter((c) => new Date(c.ts).getFullYear() === y), s = stats(cis);
  const cold = cis.filter((c) => c.req.temp === "zu kalt").sort((a, b) => a.ts - b.ts)[0] || cis.filter((c) => c.req.temp === "frisch")[0];
  const stamm = s.stamm && S.bathCache.get(s.stamm.id);
  openSheet(
    `<div class="lane rope" aria-hidden="true">${"<i></i>".repeat(12)}</div><span class="cap">Jahresrückblick ${y}</span><p class="display" style="font-size:34px;line-height:38px">${s.baths} ${s.baths === 1 ? "Bad" : "Bäder"}.<br>${s.countries} ${s.countries === 1 ? "Land" : "Länder"}.<br>${nf(s.meters / 1000, 1)} km.</p>
    <div class="card kv"><span>Check-ins</span><b class="tabnum">${s.count}</b><span>Städte</span><b class="tabnum">${s.cities}</b><span>Stammbad</span><b>${stamm ? esc(stamm.name) : "–"}</b>${cold ? `<span>Härtester Kaltwasser-Tag</span><b>${fmtDate(cold.ts)}</b>` : ""}</div>`,
    { label: "Jahresrückblick" },
  );
}
