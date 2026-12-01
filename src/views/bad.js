// Bad-Seite: Bewertungen (anonym gemittelt), Ausstattung, Freunde, eigene Besuche, Daten verbessern.
import { $, $$, esc, nf, fmtDate, fmtTime, countryName } from "../lib/util.js";
import { ic, IC, miniStars } from "../lib/icons.js";
import { MAIN_TYPES, TYPES } from "../lib/constants.js";
import { edgeDist } from "../lib/geo.js";
import { api } from "../data/index.js";
import { S, cacheBaths } from "../store.js";
import { openSheet, closeSheet, toast, spinner } from "../ui/sheet.js";
import { bathMeta, chipsHTML, poolArt, avatar } from "../ui/parts.js";

export async function viewBad(main, id) {
  main.innerHTML = `<div class="wrap">${backBar(id)}${spinner()}</div>`;
  const b = await api.bath(id).catch(() => null);
  if (S.ui.tab !== "bad-" + id) return; // inzwischen weiter navigiert
  if (!b) {
    main.innerHTML = `<div class="wrap">${backBar(id)}<div class="empty">${ic("alert")}<p style="margin:0">Dieses Bad gibt es nicht mehr.</p></div></div>`;
    return;
  }
  cacheBaths([b]);
  const mine = S.checkins.filter((c) => c.bath_id === id);
  const st = b.stats || { n: 0, opt: {} };
  main.innerHTML = `<div class="wrap">${backBar(id)}
  <div class="col" style="gap:var(--space-2);margin-top:var(--space-3)"><div class="row sub">${bathMeta(b, S.loc ? edgeDist(b, S.loc) : null)}</div><h1 class="title-1">${esc(b.name)}</h1>
   <span class="sub">${[...new Set([b.city, b.region, countryName(b.country_code)].filter(Boolean))].map(esc).join(", ")}</span>
   <div class="row" style="flex-wrap:wrap">${b.seasonal ? `<span class="pill">${ic("sun", "sm")}Saisonal geöffnet</span>` : ""}${b.access ? `<span class="pill">${ic("lock", "sm")}${esc(b.access)}</span>` : ""}${b.status === "seasonal_closed" ? `<span class="pill">${ic("calendar", "sm")}Gerade saisonal geschlossen</span>` : ""}${mine.length ? `<span class="pill" style="color:var(--success)">${ic("check", "sm")}${mine.length}× besucht</span>` : ""}</div></div>
  ${poolArt(b)}
  <div class="section"><div class="section-h"><span class="cap">Bewertungen</span><span class="foot">${st.n ? nf(st.n) + " Check-ins, anonym" : ""}</span></div>
   ${st.n ? `<div class="card col"><div class="row" style="gap:var(--space-3)"><b class="disp tabnum" style="font-size:34px;line-height:38px;font-weight:800">${nf(st.overall, 1)}</b><div class="col" style="gap:2px">${miniStars(st.overall)}<span class="foot">Gesamteindruck</span></div></div>
    <div class="kv">${[["Sauberkeit", st.clean], ...Object.entries(st.opt || {})].map(([k, v]) => `<span>${esc(k)}</span><span class="row" style="gap:var(--space-2)"><span class="bar" style="width:96px"><span style="width:${(v / 5) * 100}%"></span></span><span class="tabnum foot" style="width:24px">${nf(v, 1)}</span></span>`).join("")}</div>
    <div class="row" style="flex-wrap:wrap;gap:var(--space-2)">${st.temp ? `<span class="pill">${ic("temp", "sm")}meist ${esc(st.temp)}</span>` : ""}${st.crowd ? `<span class="pill">${ic("friends", "sm")}meist ${esc(st.crowd)}</span>` : ""}</div></div>`
     : `<p class="sub" style="margin:0">Noch keine Bewertungen. Sei die erste Person, die hier eincheckt – dafür gibt es das Pionier-Badge.</p>`}</div>
  ${b.features?.length ? `<div class="section"><span class="cap">Ausstattung</span><div class="chips">${b.features.map((x) => `<span class="chip" style="cursor:default">${esc(x)}</span>`).join("")}</div></div>` : ""}
  <div class="section"><span class="cap">Freunde, die hier waren</span>${
    b.friends?.length ? `<div class="list">${b.friends.map((f) => `<div class="li" style="cursor:default">${avatar(f.username)}<span class="grow t">${esc(f.username)}</span></div>`).join("")}</div>` : `<p class="sub" style="margin:0">Noch niemand aus deinem Freundeskreis.</p>`
  }</div>
  ${mine.length ? `<div class="section"><span class="cap">Deine Besuche</span><div class="list">${mine.map((c) => `<div class="li" style="cursor:default"><span class="grow"><span class="t" style="display:block">${fmtDate(c.ts)}, ${fmtTime(c.ts)}</span><span class="sub">${esc(c.req.temp)} · ${esc(c.req.crowd)}${c.meters ? " · " + nf(c.meters) + " m" : ""}</span></span>${miniStars(c.req.overall)}</div>`).join("")}</div></div>` : ""}
  <div class="section"><span class="cap">Daten stimmen nicht?</span><div class="list">
   <button class="li" data-sug="change">${ic("pen")}<span class="grow">Änderung vorschlagen</span>${ic("chev", "chev")}</button>
   <button class="li" data-sug="seasonal_closed">${ic("calendar")}<span class="grow">Als saisonal geschlossen melden</span>${ic("chev", "chev")}</button>
   <button class="li" data-sug="closed" style="color:var(--lane-ink)">${ic("alert")}<span class="grow">Als dauerhaft geschlossen melden</span></button></div>
   <p class="foot" style="margin:0">Bad-Daten © OpenStreetMap-Mitwirkende (ODbL)</p></div></div>`;
  $$("[data-sug]", main).forEach((x) => (x.onclick = () => openSuggest(b, x.dataset.sug)));
}

function backBar(id) {
  const saved = S.bookmarks.includes(id);
  return `<div class="row" style="padding-top:var(--space-3);justify-content:space-between"><button class="btn btn-plain pr" data-act="back" style="padding:0 4px 0 0">${ic("back")}Zurück</button>
  <button class="icon-btn pr" data-act="bookmark" data-id="${esc(id)}" aria-pressed="${saved}" aria-label="${saved ? "Von der Merkliste entfernen" : "Merken"}" style="color:${saved ? "var(--pool-ink)" : "var(--ink)"}"><svg class="i" viewBox="0 0 24 24" aria-hidden="true" style="${saved ? "fill:currentColor" : ""}">${IC.bookmark}</svg></button></div>`;
}

export async function toggleBookmark(id) {
  try {
    const added = await api.toggleBookmark(id);
    if (added) S.bookmarks.push(id);
    else S.bookmarks = S.bookmarks.filter((x) => x !== id);
    toast(added ? "Auf die Merkliste gesetzt" : "Von der Merkliste entfernt");
    const btn = document.querySelector(`[data-act=bookmark][data-id="${CSS.escape(id)}"]`);
    if (btn) btn.outerHTML = backBar(id).match(/<button class="icon-btn[\s\S]*<\/button>/)[0];
  } catch {
    toast("Das hat nicht geklappt.");
  }
}

const KIND = { change: "Änderung vorschlagen", seasonal_closed: "Als saisonal geschlossen melden", closed: "Als dauerhaft geschlossen melden" };

function openSuggest(b, kind) {
  const types = MAIN_TYPES.map((t) => TYPES[t].n);
  const st = { name: b.name, type: TYPES[b.type]?.n };
  const s = openSheet(
    `<h2 class="title-2">${KIND[kind]}</h2><p class="sub" style="margin:0">${esc(b.name)}${b.city ? ", " + esc(b.city) : ""}</p>
    ${kind === "change" ? `<div class="field"><label class="label" for="sg-n">Name</label><input class="input" id="sg-n" value="${esc(b.name)}"></div><div class="field"><div class="label">Badtyp</div>${chipsHTML("t", types, st.type)}</div>` : ""}
    <div class="field"><label class="label" for="sg-x">Anmerkung</label><textarea class="input" id="sg-x" maxlength="500" placeholder="Was ist dir aufgefallen?"></textarea></div>
    <p class="foot" style="margin:0">Ein Admin prüft jeden Vorschlag. Angenommene Vorschläge zählen für das Badge „Kartograf“.</p>`,
    { foot: `<button class="btn btn-secondary btn-block pr" id="sg-ok">Vorschlag senden</button>`, label: KIND[kind] },
  );
  $$("[data-chips] .chip", s).forEach((c) => (c.onclick = () => ($$("[data-chips] .chip", s).forEach((x) => x.setAttribute("aria-pressed", x === c)), (st.type = c.dataset.v))));
  $("#sg-ok", s).onclick = async () => {
    const payload = { note: $("#sg-x", s).value.trim() };
    if (kind === "change") Object.assign(payload, { name: $("#sg-n", s).value.trim(), type: MAIN_TYPES.find((t) => TYPES[t].n === st.type) });
    try {
      await api.suggest({ bathId: b.id, kind, payload });
      closeSheet();
      toast("Danke! Dein Vorschlag liegt jetzt in der Prüf-Warteschlange.");
    } catch {
      toast("Der Vorschlag konnte nicht gesendet werden.");
    }
  };
}

/** Neues Bad vorschlagen – mit „Meintest du …?“, damit keine Doppelten entstehen. */
export function openSuggestNew(prefill = "") {
  const st = { type: null };
  const s = openSheet(
    `<h2 class="title-2">Bad vorschlagen</h2>
    <div class="field"><label class="label" for="nb-n">Name</label><input class="input" id="nb-n" value="${esc(prefill)}" placeholder="z. B. Stadtbad Mitte"></div>
    <div class="list" id="nb-dup" hidden></div>
    <div class="field"><label class="label" for="nb-c">Stadt</label><input class="input" id="nb-c"></div>
    <div class="field"><div class="label">Badtyp</div>${chipsHTML("t", MAIN_TYPES.map((t) => TYPES[t].n), null)}</div>
    <p class="foot" style="margin:0">${S.loc ? `Wir speichern dazu den Punkt, an dem du gerade bist (± ${nf(S.loc.acc)} m) – nur für diesen Vorschlag.` : "Tipp: Bestimme vorher deinen Standort, dann können wir das Bad genau einzeichnen."}</p>`,
    { full: true, foot: `<button class="btn btn-secondary btn-block pr" id="nb-ok">Vorschlag senden</button>`, label: "Bad vorschlagen" },
  );
  $$("[data-chips] .chip", s).forEach((c) => (c.onclick = () => ($$("[data-chips] .chip", s).forEach((x) => x.setAttribute("aria-pressed", x === c)), (st.type = c.dataset.v))));
  let t;
  $("#nb-n", s).oninput = (e) => {
    clearTimeout(t);
    t = setTimeout(async () => {
      const res = await api.searchBaths(e.target.value).catch(() => []);
      const d = $("#nb-dup", s);
      d.hidden = !res.length;
      d.innerHTML = res.length ? `<p class="cap" style="padding:var(--space-3) var(--space-4) 0;margin:0">Meintest du …?</p>` + res.slice(0, 4).map((b) => `<button class="li" data-act="bad" data-id="${esc(b.id)}"><span class="grow"><span class="t" style="display:block">${esc(b.name)}</span><span class="sub">${esc(b.city || "")}</span></span>${ic("chev", "chev")}</button>`).join("") : "";
      cacheBaths(res);
    }, 300);
  };
  s.addEventListener("click", (e) => e.target.closest("[data-act=bad]") && closeSheet(true), true);
  $("#nb-ok", s).onclick = async () => {
    const name = $("#nb-n", s).value.trim();
    if (!name) return $("#nb-n", s).focus();
    try {
      await api.suggest({ kind: "new_bath", payload: { name, city: $("#nb-c", s).value.trim(), type: MAIN_TYPES.find((x) => TYPES[x].n === st.type) || null, point: S.loc ? { lat: S.loc.lat, lng: S.loc.lng } : null } });
      closeSheet();
      toast("Danke! Wir prüfen deinen Vorschlag.");
    } catch {
      toast("Der Vorschlag konnte nicht gesendet werden.");
    }
  };
}

