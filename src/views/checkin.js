// Check-in: Standort, die eine Frage, Bewertung, Erfolg, Rückgängig.
import { $, $$, esc, nf, fmtDist, fmtTime, fmtMMSS, now, reducedMotion, countryName } from "../lib/util.js";
import { ic } from "../lib/icons.js";
import { RULES, TEMPS, CROWDS, OPT_RATINGS, ACTS, FEATS } from "../lib/constants.js";
import { precheck, isDeclined, ERROR_TEXT } from "../lib/rules.js";
import { badgeLevels, newBadges } from "../lib/stats.js";
import { api, isDemo, ApiError } from "../data/index.js";
import { S, saveUi, myStats, cacheBaths } from "../store.js";
import { openSheet, closeSheet, toast } from "../ui/sheet.js";
import { bathMeta, starsHTML, chipsHTML, typeIcon, typeName, bindStars } from "../ui/parts.js";
import { medalHTML } from "./badges.js";
import { nav } from "../nav.js";

/* ---------- Standort ---------- */

/** Fragt den Standort einmal ab (nur bei geöffneter App). Er wird nicht gespeichert. */
export function locate() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      S.locError = "unsupported";
      return resolve(null);
    }
    navigator.geolocation.getCurrentPosition(
      (p) => {
        S.loc = { lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy), label: "Dein Standort" };
        S.locError = null;
        resolve(S.loc);
      },
      (e) => {
        S.locError = e.code === 1 ? "denied" : "unavailable";
        resolve(null);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    );
  });
}

const DEMO_SPOTS = [
  ["agrippabad", "Im Agrippabad, Köln"],
  ["claudius", "In der Claudius Therme, Köln"],
  ["szechenyi", "Im Széchenyi-Heilbad, Budapest"],
  ["bondi", "Bei Bondi Icebergs, Sydney"],
  ["gaensehaeufel", "Am Gänsehäufel, Wien"],
];

export function openLocationSheet() {
  const denied = S.locError === "denied";
  const demo = isDemo
    ? `<span class="cap">Demo-Standorte</span><div class="list">${DEMO_SPOTS.map(([id, l]) => `<button class="li" data-sim="${id}"><span class="type-ic">${ic("checkin")}</span><span class="grow t">${esc(l)}</span></button>`).join("")}
      <button class="li" data-sim="home"><span class="type-ic">${ic("city")}</span><span class="grow t">Zu Hause, Köln-Ehrenfeld (kein Bad)</span></button>
      <button class="li" data-sim="hall"><span class="type-ic">${ic("alert")}</span><span class="grow t">In einer Halle mit schlechtem GPS (± 220 m)</span></button></div>`
    : "";
  const s = openSheet(
    `<h2 class="title-2">Standort</h2>
    <p class="sub" style="margin:0">Bahnfrei fragt deinen Standort nur ab, wenn die App geöffnet ist. Gespeichert wird nur das Bad deines Check-ins, nie wo du warst. Niemand sonst sieht deinen Standort.</p>
    ${denied ? `<div class="banner">${ic("alert")}<span class="grow">Der Standort ist für Bahnfrei gesperrt. Erlaube ihn in den Einstellungen deines iPhones unter Datenschutz › Ortungsdienste › Safari-Websites.</span></div>` : ""}
    <button class="btn btn-secondary pr" id="real">${ic("locate")}Standort bestimmen</button><p class="foot" id="realmsg" style="margin:0" role="status"></p>${demo}`,
    { label: "Standort" },
  );
  $("#real", s).onclick = async () => {
    $("#realmsg", s).textContent = "Standort wird bestimmt …";
    const loc = await locate();
    if (!loc) {
      $("#realmsg", s).textContent = S.locError === "denied" ? "Der Standort ist gesperrt." : "Der Standort konnte nicht bestimmt werden. Versuch es draußen oder am Fenster noch einmal.";
      return;
    }
    closeSheet(true);
    nav.render();
    startCheckin(false);
  };
  $$("[data-sim]", s).forEach(
    (x) =>
      (x.onclick = async () => {
        const id = x.dataset.sim;
        if (id === "home") S.loc = { lat: 50.95, lng: 6.918, acc: 12, label: "Köln-Ehrenfeld" };
        else if (id === "hall") S.loc = { lat: 50.9329, lng: 6.9492, acc: 220, label: "Halle, ungenau" };
        else {
          const [b] = await api.bathsByIds([id]);
          S.loc = { lat: b.lat + 0.0002, lng: b.lng - 0.0002, acc: 25, label: b.name };
        }
        closeSheet(true);
        nav.render();
        startCheckin(false);
      }),
  );
}

/* ---------- Die eine Frage ---------- */

export async function startCheckin(auto) {
  if (!S.user) return;
  if (!S.loc) {
    if (auto) return;
    const loc = await locate();
    if (!loc) return openLocationSheet();
  }
  if (S.loc.acc > RULES.accuracyMax) {
    if (!auto)
      openSheet(`<h2 class="title-2">Standort zu ungenau</h2><p class="sub" style="margin:0">Dein Standort ist auf ${nf(S.loc.acc)} m genau. Für einen Check-in brauchen wir höchstens ${RULES.accuracyMax} m. In Hallen ist GPS oft schwach: Geh kurz in die Nähe eines Fensters oder nach draußen.</p>`, {
        foot: `<button class="btn btn-secondary btn-block pr" id="again">${ic("locate")}Standort neu bestimmen</button>`,
        label: "Standort ungenau",
      }).querySelector("#again").onclick = async () => {
        closeSheet(true);
        if (isDemo) openLocationSheet();
        else {
          await locate();
          startCheckin(false);
        }
      };
    return;
  }
  let hits;
  try {
    hits = await api.nearby(S.loc);
  } catch (e) {
    if (!auto) toast(ERROR_TEXT.unknown);
    return;
  }
  cacheBaths(hits.map((h) => h.bath));
  hits = hits.filter((h) => (h.bath.type !== "hotel" || S.ui.showHotel) && !(auto && isDeclined(S.ui.declined, h.bath.id, S.loc)));
  if (!hits.length) {
    if (auto) return;
    const near = await api.nearest(S.loc).catch(() => null);
    openSheet(
      `<div class="lane" aria-hidden="true">${"<i></i>".repeat(10)}</div><h2 class="title-2">Kein Bad in der Nähe</h2>
      <p class="sub" style="margin:0">Einchecken geht, wenn du im Bad bist oder höchstens ${RULES.radius} m davon entfernt.${near ? ` Das nächste Bad ist <b>${esc(near.bath.name)}</b>${near.bath.city ? " in " + esc(near.bath.city) : ""} (${fmtDist(near.dist)}).` : ""}</p>
      <p class="foot" style="margin:0">Nachträgliche Check-ins ohne Standort gibt es nicht, damit Sammlung und Badges ihren Wert behalten. Fehlt ein Bad? Schlag es auf der Karte vor.</p>`,
      { foot: `<button class="btn btn-tinted btn-block pr" id="loc2">${ic("locate")}Standort neu bestimmen</button>`, label: "Kein Bad in der Nähe" },
    ).querySelector("#loc2").onclick = () => (isDemo ? openLocationSheet() : (closeSheet(true), locate().then(() => startCheckin(false))));
    return;
  }
  const pre = precheck({ checkins: S.checkins, loc: S.loc });
  if (pre?.code === "cooldown") {
    if (!auto) openLockSheet();
    return;
  }
  if (hits.length === 1) openAsk(hits[0]);
  else openMulti(hits);
}

export function openLockSheet() {
  const until = S.checkins.reduce((m, c) => Math.max(m, c.ts), 0) + RULES.lock;
  const s = openSheet(
    `<h2 class="title-2">Kurze Pause</h2><p class="sub" style="margin:0">Zwischen zwei Check-ins liegen mindestens 5 Minuten.</p>
    <div class="col" style="align-items:center;gap:var(--space-3);padding:var(--space-4) 0"><span class="pill tabnum" style="font-size:17px;padding:8px 16px">${ic("clock", "sm")}<span id="cd">${fmtMMSS(until - now())}</span></span><div class="lane" id="cdl" style="width:100%">${"<i class='on'></i>".repeat(10)}</div></div>`,
    { label: "Countdown" },
  );
  const tick = () => {
    if (!document.contains(s)) return;
    const l = until - now();
    $("#cd", s).textContent = fmtMMSS(l);
    const on = Math.ceil((l / RULES.lock) * 10);
    $$("#cdl i", s).forEach((x, i) => x.classList.toggle("on", i < on));
    if (l <= 0) {
      closeSheet();
      nav.renderTabbar();
      startCheckin(false);
    } else setTimeout(tick, 1000);
  };
  tick();
}

function openAsk({ bath: b, dist }) {
  const pre = precheck({ checkins: S.checkins, bathId: b.id, loc: S.loc });
  if (pre?.code === "same_bath") {
    openSheet(`<div class="row sub">${bathMeta(b, dist)}</div><h2 class="title-2">${esc(b.name)}</h2><p style="margin:0">Hier warst du heute schon. Dasselbe Bad zählt frühestens nach 12 Stunden wieder – ab ${fmtTime(pre.until)} Uhr.</p>`, {
      foot: `<button class="btn btn-plain btn-block pr" id="ok">Alles klar</button>`,
      label: b.name,
    }).querySelector("#ok").onclick = () => closeSheet();
    return;
  }
  const saved = S.bookmarks.includes(b.id);
  const s = openSheet(
    `<div class="lane rope ${reducedMotion() ? "" : "grow"}" aria-hidden="true">${Array.from({ length: 10 }, (_, i) => `<i style="animation-delay:${i * 30}ms"></i>`).join("")}</div>
    <div class="col" style="gap:var(--space-2)"><div class="row sub">${bathMeta(b, dist)}</div><h2 class="title-2">${esc(b.name)}</h2>
    <p style="margin:0">Bist du gerade hier?</p>${saved ? `<span class="pill" style="align-self:flex-start">${ic("bookmark", "sm")}Auf deiner Merkliste</span>` : ""}</div>`,
    { label: "Check-in-Abfrage", foot: `<button class="btn btn-primary btn-block pr" id="yes">Ja, einchecken</button><button class="btn btn-plain btn-block pr" id="no">Nein</button>` },
  );
  $("#yes", s).onclick = () => openRating(b);
  $("#no", s).onclick = () => {
    S.ui.declined[b.id] = { ts: now(), lat: S.loc.lat, lng: S.loc.lng };
    saveUi();
    closeSheet();
    toast("Okay. Hier fragen wir die nächsten 30 Minuten nicht mehr.");
  };
}

function openMulti(hits) {
  const s = openSheet(
    `<h2 class="title-2">In welchem Bad bist du?</h2><p class="sub" style="margin:0">Hier liegen mehrere Bäder nebeneinander.</p>
    <div class="list">${hits.map((h) => `<button class="li" data-pick="${esc(h.bath.id)}"><span class="type-ic">${ic(typeIcon(h.bath.type))}</span><span class="grow"><span class="t" style="display:block">${esc(h.bath.name)}</span><span class="sub">${typeName(h.bath.type)} · ${h.dist === 0 ? "du bist drin" : fmtDist(h.dist)}</span></span>${ic("chev", "chev")}</button>`).join("")}</div>`,
    { foot: `<button class="btn btn-plain btn-block pr" id="none">Keins davon</button>`, label: "Bad auswählen" },
  );
  $$("[data-pick]", s).forEach((x) => (x.onclick = () => openAsk(hits.find((h) => h.bath.id === x.dataset.pick))));
  $("#none", s).onclick = () => {
    for (const h of hits) S.ui.declined[h.bath.id] = { ts: now(), lat: S.loc.lat, lng: S.loc.lng };
    saveUi();
    closeSheet();
  };
}

/* ---------- Bewertung ---------- */

/** Verkleinert auf max. 1.600 px als JPEG (~300 KB). Neu zeichnen entfernt EXIF- und GPS-Daten. */
export function shrinkPhoto(file, max = 1600) {
  return new Promise((res, rej) => {
    const img = new Image(), u = URL.createObjectURL(file);
    img.onload = () => {
      const sc = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * sc);
      c.height = Math.round(img.height * sc);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(u);
      const tryQ = (q) => c.toBlob((b) => (b && b.size > 320_000 && q > 0.5 ? tryQ(q - 0.1) : b ? res(b) : rej(new Error("toBlob"))), "image/jpeg", q);
      tryQ(0.82);
    };
    img.onerror = rej;
    img.src = u;
  });
}

export function openRating(b, existing) {
  const editing = !!existing;
  const st = existing
    ? JSON.parse(JSON.stringify({ req: existing.req, opt: existing.opt, act: existing.act, meters: existing.meters || "", dur: existing.dur || "", note: existing.note, feats: existing.feats }))
    : { req: {}, opt: {}, act: [], meters: "", dur: "", note: "", feats: [] };
  const photos = editing ? existing.photos.map((p) => ({ ...p })) : []; // {id,url} vorhanden oder {blob,url} neu
  const REQ = [["overall", "Gesamteindruck"], ["clean", "Sauberkeit"], ["temp", "Wassertemperatur"], ["crowd", "Andrang"]];
  const reqDone = () => REQ.filter(([k]) => st.req[k]).length;

  const s = openSheet(
    `<div class="col" style="gap:var(--space-2)"><div class="row sub">${bathMeta(b)}</div><h2 class="title-2">${esc(b.name)}</h2>
    <p class="sub" style="margin:0">${editing ? "Du kannst bis 7 Tage nach dem Check-in ergänzen." : "Dein Check-in zählt, sobald die vier Pflichtangaben drin sind."}</p></div>
    <div class="lane" id="prog" role="progressbar" aria-valuemin="0" aria-valuemax="4" aria-label="Pflichtangaben">${"<i></i>".repeat(4)}</div>
    <div class="field"><div class="label">Gesamteindruck <span class="tag req">Pflicht</span></div>${starsHTML("overall", st.req.overall)}</div>
    <div class="field"><div class="label">Sauberkeit <span class="tag req">Pflicht</span></div><span class="foot" style="margin-top:-6px">Becken, Umkleiden, Duschen</span>${starsHTML("clean", st.req.clean)}</div>
    <div class="field"><div class="label">Wassertemperatur gefühlt <span class="tag req">Pflicht</span></div>${chipsHTML("temp", TEMPS, st.req.temp)}</div>
    <div class="field"><div class="label">Andrang <span class="tag req">Pflicht</span></div>${chipsHTML("crowd", CROWDS, st.req.crowd)}</div>
    <details class="opt" ${editing ? "open" : ""}><summary>Mehr angeben <span class="row"><span class="tag">Optional</span>${ic("down", "chev-d sm")}</span></summary>
     <div class="col" style="gap:var(--space-5);padding-top:var(--space-3)">
      ${OPT_RATINGS.map((o) => `<div class="field"><div class="label">${esc(o)}${o.startsWith("Gastro") ? ' <span class="foot">inkl. Pommes</span>' : ""}</div>${starsHTML("opt:" + o, st.opt[o], true)}</div>`).join("")}
      <div class="field"><div class="label">Was hast du gemacht?</div>${chipsHTML("act", ACTS, st.act, true)}</div>
      <div class="row" style="gap:var(--space-3);align-items:flex-start">
       <div class="field" style="flex:1;min-width:0"><label class="label" for="f-m">Strecke (m)</label><input class="input tabnum" id="f-m" inputmode="numeric" placeholder="z. B. 2000" value="${esc(st.meters || "")}"></div>
       <div class="field" style="flex:1;min-width:0"><label class="label" for="f-d">Dauer (Min.)</label><input class="input tabnum" id="f-d" inputmode="numeric" placeholder="z. B. 45" value="${esc(st.dur || "")}"></div></div>
      <div class="field"><div class="label">Ausstattung bestätigen</div>${chipsHTML("feats", FEATS, st.feats, true)}<span class="foot">Ab 3 gleichen Angaben fließt das in die Bad-Daten und Filter ein.</span></div>
      <div class="field"><label class="label" for="f-n">Notiz <span class="foot tabnum" id="nc">${(st.note || "").length}/${RULES.noteMax}</span></label><textarea class="input" id="f-n" maxlength="${RULES.noteMax}" placeholder="Was sollten deine Freunde wissen?">${esc(st.note || "")}</textarea></div>
      <div class="field"><div class="label">Fotos <span class="foot">bis zu ${RULES.maxPhotos}, nur für Freunde</span></div>
       <div class="photos" id="ph"></div>
       <label class="check"><input type="checkbox" id="f-ok"><span>Auf dem Foto sind keine Personen erkennbar.</span></label>
       <p class="foot" style="margin:0">Bitte beachte die Badeordnung. Am besten fotografierst du vom Eingang, von außen oder vor bzw. nach den Öffnungszeiten. Nie in Umkleiden oder Duschen. Ortsdaten werden vor dem Hochladen entfernt.</p>
       <input type="file" id="f-file" accept="image/*" hidden>
       <button type="button" class="btn btn-tinted pr" id="addph" disabled>${ic("camera")}Foto hinzufügen</button></div>
     </div></details>`,
    {
      full: true,
      label: "Bewertung",
      foot: `<button class="btn btn-primary btn-block pr" id="saveR" disabled>${editing ? "Änderungen speichern" : "Bewertung speichern"}</button><p class="foot" id="missing" style="margin:0;text-align:center" role="status"></p>`,
    },
  );

  const upd = () => {
    const n = reqDone();
    $$("#prog i", s).forEach((x, i) => x.classList.toggle("on", i < n));
    $("#prog", s).setAttribute("aria-valuenow", n);
    $("#saveR", s).disabled = n < 4;
    const miss = REQ.filter(([k]) => !st.req[k]).map((x) => x[1]);
    $("#missing", s).textContent = miss.length ? "Noch offen: " + miss.join(", ") : "Alles drin. Bahn frei!";
    $("#addph", s).disabled = !$("#f-ok", s).checked || photos.length >= RULES.maxPhotos;
    $("#ph", s).innerHTML = photos
      .map((p, i) => `<div class="thumb-x"><img src="${esc(p.url || "")}" alt="Foto ${i + 1}"><button type="button" data-rm="${i}" aria-label="Foto ${i + 1} entfernen">${ic("close", "sm")}</button></div>`)
      .join("");
  };
  const get = (name) => (name.startsWith("opt:") ? st.opt[name.slice(4)] : st.req[name]);
  bindStars(s, get, (name, v) => {
    if (name.startsWith("opt:")) st.opt[name.slice(4)] = v;
    else st.req[name] = v;
    upd();
  });
  $$("[data-chips]", s).forEach((g) =>
    g.addEventListener("click", (e) => {
      const x = e.target.closest(".chip");
      if (!x) return;
      const name = g.dataset.chips, v = x.dataset.v;
      if (g.dataset.multi) {
        const arr = st[name], i = arr.indexOf(v);
        i < 0 ? arr.push(v) : arr.splice(i, 1);
        x.setAttribute("aria-pressed", i < 0);
      } else {
        st.req[name] = v;
        $$(".chip", g).forEach((c) => c.setAttribute("aria-pressed", c === x));
      }
      upd();
    }),
  );
  $("#f-n", s).oninput = (e) => {
    st.note = e.target.value;
    $("#nc", s).textContent = st.note.length + "/" + RULES.noteMax;
  };
  $("#f-m", s).oninput = (e) => (st.meters = e.target.value.replace(/\D/g, ""));
  $("#f-d", s).oninput = (e) => (st.dur = e.target.value.replace(/\D/g, ""));
  $("#f-ok", s).onchange = upd;
  $("#addph", s).onclick = () => $("#f-file", s).click();
  $("#ph", s).onclick = async (e) => {
    const r = e.target.closest("[data-rm]");
    if (!r) return;
    const [p] = photos.splice(+r.dataset.rm, 1);
    if (p.id && editing) await api.deletePhoto(existing.id, p.id).catch(() => toast("Das Foto konnte nicht gelöscht werden."));
    upd();
  };
  $("#f-file", s).onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    try {
      const blob = await shrinkPhoto(f);
      if (editing) photos.push(await api.uploadPhoto(existing.id, blob));
      else photos.push({ blob, url: URL.createObjectURL(blob) });
      upd();
    } catch (err) {
      toast(err instanceof ApiError && err.code === "storage_full" ? err.message : "Das Foto konnte nicht verarbeitet werden.");
    }
  };

  $("#saveR", s).onclick = async () => {
    const btn = $("#saveR", s);
    btn.disabled = true;
    const payload = { ...st, meters: +st.meters || 0, dur: +st.dur || 0 };
    try {
      if (editing) {
        const c = await api.updateCheckin(existing.id, payload);
        Object.assign(existing, c);
        closeSheet();
        toast("Bewertung gespeichert");
        nav.render();
        return;
      }
      const before = badgeLevels(myStats());
      const wasNewBath = !S.checkins.some((c) => c.bath_id === b.id);
      const wasNewCountry = b.country_code && !myStats().countrySet.has(b.country_code);
      const c = await api.checkIn({ bathId: b.id, loc: S.loc, ...payload });
      for (const p of photos) {
        try {
          c.photos.push(await api.uploadPhoto(c.id, p.blob));
        } catch {
          toast("Ein Foto konnte nicht hochgeladen werden. Du kannst es später ergänzen.");
        }
      }
      S.checkins.unshift(c);
      delete S.ui.declined[b.id];
      saveUi();
      closeSheet(true);
      showSuccess(c, { newB: newBadges(before, badgeLevels(myStats())), wasNewBath, wasNewCountry });
      nav.renderTabbar();
    } catch (e) {
      btn.disabled = false;
      const code = e instanceof ApiError ? e.code : "unknown";
      $("#missing", s).textContent = ERROR_TEXT[code] || ERROR_TEXT.unknown;
      if (code === "cooldown") (closeSheet(true), openLockSheet());
    }
  };
  upd();
}

/* ---------- Erfolg ---------- */

function showSuccess(c, { newB, wasNewBath, wasNewCountry }) {
  const b = c.bath, s = myStats();
  const land = countryName(b.country_code);
  const el = document.createElement("div");
  el.className = "success";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "Check-in gespeichert");
  const lines = [];
  if (wasNewBath) lines.push(`Neues Bad Nr. ${s.baths}`);
  if (wasNewCountry) lines.push(`Land Nr. ${s.countries}: ${esc(land)}`);
  if (!wasNewBath) lines.push(`${s.perBath[b.id]}. Besuch hier`);
  if (c.first_in_bath) lines.push("Du bist die erste Person hier");
  el.innerHTML = `<div class="ring"></div>
  <div class="lane rope ${reducedMotion() ? "" : "grow"}" aria-hidden="true">${Array.from({ length: 12 }, (_, i) => `<i style="height:8px;animation-delay:${i * 30}ms"></i>`).join("")}</div>
  <div class="col rise" style="gap:var(--space-2);animation-delay:360ms"><p class="display">${wasNewCountry ? "Abgetaucht in " + esc(land) + "!" : "Bahn frei!"}</p>
  <p class="title-2">${esc(b.name)}</p><p class="sub" style="margin:0">${lines.join(" · ")} · ${fmtTime(c.ts)} Uhr</p></div>
  ${newB.length ? `<div class="col rise" style="animation-delay:520ms"><span class="cap">Neues Badge</span><div class="row" style="gap:var(--space-4);flex-wrap:wrap">${newB.map((x) => `<div class="medal" style="cursor:default">${medalHTML(x.b, x.l, true)}</div>`).join("")}</div></div>` : ""}
  <div class="col" style="margin-top:auto;gap:var(--space-2)"><button class="btn btn-secondary btn-block pr" id="done">Fertig</button>
  <button class="btn btn-plain btn-block pr" id="undoS">${ic("undo")}Rückgängig · <span class="tabnum" id="ut">${fmtMMSS(RULES.undo)}</span></button>
  <p class="foot" style="text-align:center;margin:0">Fotos, Strecke und mehr kannst du bis 7 Tage später ergänzen.</p></div>`;
  $("#app").append(el);
  $("#done", el).focus();
  $("#done", el).onclick = () => {
    el.remove();
    nav.go("baeder");
  };
  $("#undoS", el).onclick = async () => {
    await undoCheckin(c.id);
    el.remove();
  };
  const t = () => {
    if (!document.contains(el)) return;
    const l = c.ts + RULES.undo - now();
    if (l <= 0) return $("#undoS", el)?.remove();
    $("#ut", el).textContent = fmtMMSS(l);
    setTimeout(t, 1000);
  };
  t();
}

export async function undoCheckin(id) {
  try {
    await api.undoCheckin(id);
    S.checkins = S.checkins.filter((x) => x.id !== id);
    toast("Check-in entfernt");
    nav.render();
  } catch {
    toast("Rückgängig geht nur in den ersten 5 Minuten.");
  }
}

