import "./styles/tokens.css";
import "./styles/app.css";
import { $, fmtMMSS, now } from "./lib/util.js";
import { ic } from "./lib/icons.js";
import { RULES } from "./lib/constants.js";
import { api, isDemo } from "./data/index.js";
import { S, saveUi, loadAll } from "./store.js";
import { nav } from "./nav.js";
import { closeSheet, toast, spinner } from "./ui/sheet.js";
import { viewMap, onLocationChanged } from "./views/map.js";
import { viewSammlung } from "./views/sammlung.js";
import { viewFreunde } from "./views/freunde.js";
import { viewBadges } from "./views/badges.js";
import { viewBad, toggleBookmark } from "./views/bad.js";
import { openProfile } from "./views/profil.js";
import { onboarding, authScreen } from "./views/onboarding.js";
import { startCheckin, openRating, undoCheckin, openLocationSheet, locate } from "./views/checkin.js";

const app = $("#app"), main = $("#main"), tabbar = $("#tabbar");
const TABS = [["karte", "Karte", "map"], ["baeder", "Bäder", "pool"], ["checkin", "Einchecken", "checkin"], ["freunde", "Freunde", "friends"], ["badges", "Badges", "badge"]];
const ROUTE = /^(karte|baeder|freunde|badges|bad-[\w/.:-]+)$/;

const lockLeft = () => Math.max(0, S.checkins.reduce((m, c) => Math.max(m, c.ts), 0) + RULES.lock - now());

function renderTabbar() {
  const cur = S.ui.tab.startsWith("bad-") ? S.ui.prev : S.ui.tab, l = lockLeft();
  tabbar.innerHTML = TABS.map(([id, n, i]) =>
    id === "checkin"
      ? `<button class="tab pr" id="tab-checkin" aria-label="${l ? "Einchecken gesperrt, noch " + fmtMMSS(l) : "Einchecken"}"><span class="tab-checkin ${l ? "locked" : ""}">${ic(l ? "lock" : "checkin")}</span></button>`
      : `<button class="tab" data-tab="${id}" ${cur === id ? 'aria-current="page"' : ""}>${ic(i)}${n}</button>`,
  ).join("");
}

function render() {
  renderTabbar();
  const t = S.ui.tab;
  main.className = "";
  main.scrollTop = 0;
  if (t === "baeder") viewSammlung(main);
  else if (t === "freunde") viewFreunde(main);
  else if (t === "badges") viewBadges(main);
  else if (t.startsWith("bad-")) viewBad(main, t.slice(4));
  else viewMap(main);
}

function go(tab) {
  if (tab.startsWith("bad-") && !S.ui.tab.startsWith("bad-")) S.ui.prev = S.ui.tab;
  S.ui.tab = tab;
  saveUi();
  if (location.hash.slice(1) !== tab) history.pushState(null, "", "#" + tab);
  render();
}

Object.assign(nav, { render, go, renderTabbar });

tabbar.addEventListener("click", (e) => {
  const t = e.target.closest("[data-tab]");
  if (t) go(t.dataset.tab);
  else if (e.target.closest("#tab-checkin")) startCheckin(false);
});

app.addEventListener("click", (e) => {
  const a = e.target.closest("[data-act]");
  if (!a) return;
  const { act, id } = a.dataset;
  if (act === "profile") openProfile();
  else if (act === "bad") (closeSheet(true), go("bad-" + id));
  else if (act === "back") history.length > 1 && location.hash.startsWith("#bad-") ? history.back() : go(S.ui.prev || "karte");
  else if (act === "bookmark") toggleBookmark(id);
  else if (act === "edit") {
    const c = S.checkins.find((x) => x.id === id);
    if (c) openRating(c.bath, c);
  } else if (act === "undo") undoCheckin(id);
  else if (act === "loc") openLocationSheet();
});

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  const s = $(".success");
  if (s) s.remove();
  else closeSheet();
});

addEventListener("popstate", () => {
  const h = location.hash.slice(1);
  if (ROUTE.test(h) && h !== S.ui.tab) {
    S.ui.tab = h;
    render();
  }
});

// Gesperrtes Einchecken als Countdown in der Tab-Bar
setInterval(() => {
  if (lockLeft() > 0 || $("#tab-checkin .locked")) renderTabbar();
}, 1000);

// „Bist du gerade im …?“ – bei jedem Öffnen der App (auch aus dem Hintergrund) einmal fragen.
async function askOnOpen() {
  if (!S.user || $(".sheet") || $(".success")) return;
  if (!isDemo || !S.loc) await locate();
  onLocationChanged();
  startCheckin(true);
}
let hiddenAt = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) hiddenAt = now();
  else if (now() - hiddenAt > 60e3) askOnOpen();
});

async function enter(user) {
  S.user = user;
  main.innerHTML = spinner();
  try {
    await loadAll();
  } catch {
    toast("Deine Daten konnten nicht geladen werden.");
  }
  const h = location.hash.slice(1);
  if (ROUTE.test(h)) S.ui.tab = h;
  render();
  if (isDemo && !S.loc) S.loc = { lat: 50.9329, lng: 6.9492, acc: 18, label: "Agrippabad (Demo)" };
  setTimeout(askOnOpen, 500);
}

async function boot() {
  if (isDemo) {
    const f = document.createElement("div");
    f.className = "demo-flag";
    f.textContent = "Demo";
    app.append(f);
  }
  main.innerHTML = spinner();
  let user = null;
  try {
    user = await api.init();
  } catch {
    toast("Keine Verbindung zum Server.");
  }
  if (user) return enter(user);
  // Link aus der Bestätigungs- oder Passwort-Mail: Supabase meldet die Sitzung kurz danach.
  if (/access_token|type=recovery/.test(location.hash)) {
    setTimeout(async () => {
      const u = await api.init();
      u ? enter(u) : authScreen(app, enter, "login");
    }, 800);
    return;
  }
  onboarding(app, enter);
}

boot();

// Service Worker (Offline-Shell, Installierbarkeit). Wird von vite-plugin-pwa erzeugt.
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  import("virtual:pwa-register").then(({ registerSW }) => registerSW({ immediate: true })).catch(() => {});
}
