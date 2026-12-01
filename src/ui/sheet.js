// Sheets von unten (folgen dem Finger beim Ziehen) und kurze Hinweise (Toast).
import { $ } from "../lib/util.js";

let sheetEl = null, scrimEl = null, onCloseCb = null, lastFocus = null;
const app = () => $("#app");

export function openSheet(html, { full = false, foot = "", label = "Dialog", onClose = null } = {}) {
  closeSheet(true);
  lastFocus = document.activeElement;
  scrimEl = document.createElement("div");
  scrimEl.className = "scrim";
  sheetEl = document.createElement("div");
  sheetEl.className = "sheet" + (full ? " full" : "");
  sheetEl.setAttribute("role", "dialog");
  sheetEl.setAttribute("aria-modal", "true");
  sheetEl.setAttribute("aria-label", label);
  sheetEl.tabIndex = -1;
  sheetEl.innerHTML = `<div class="grab-zone"><div class="grabber"></div></div><div class="sheet-body">${html}</div>${foot ? `<div class="sheet-foot">${foot}</div>` : ""}`;
  app().append(scrimEl, sheetEl);
  onCloseCb = onClose;
  requestAnimationFrame(() => {
    scrimEl?.classList.add("show");
    sheetEl?.classList.add("show");
    sheetEl?.focus({ preventScroll: true });
  });
  scrimEl.onclick = () => closeSheet();

  // Ziehen zum Schließen: 1:1 dem Finger folgen, nach oben mit Gummiband-Widerstand.
  const gz = sheetEl.querySelector(".grab-zone"), el = sheetEl;
  let y0 = null, dy = 0;
  gz.onpointerdown = (e) => {
    y0 = e.clientY;
    dy = 0;
    gz.setPointerCapture(e.pointerId);
    el.style.transition = "none";
  };
  gz.onpointermove = (e) => {
    if (y0 == null) return;
    dy = e.clientY - y0;
    el.style.transform = `translateY(${dy < 0 ? dy / 4 : dy}px)`;
  };
  gz.onpointerup = gz.onpointercancel = () => {
    if (y0 == null) return;
    y0 = null;
    el.style.transition = "";
    el.style.transform = "";
    if (dy > 110) closeSheet();
  };
  return sheetEl;
}

export function closeSheet(instant = false) {
  if (!sheetEl) return;
  const s = sheetEl, sc = scrimEl, cb = onCloseCb;
  sheetEl = scrimEl = onCloseCb = null;
  if (instant) {
    s.remove();
    sc.remove();
  } else {
    s.classList.add("closing");
    s.classList.remove("show");
    sc.classList.remove("show");
    setTimeout(() => {
      s.remove();
      sc.remove();
    }, 200);
    cb && cb();
  }
  if (lastFocus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
}

export const currentSheet = () => sheetEl;

let toastT;
export function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove("show"), 2800);
}

export const spinner = () => `<div class="spinner-wrap" role="status" aria-label="Lädt"><div class="lane loading">${Array.from({ length: 6 }, (_, i) => `<i style="animation-delay:${i * 120}ms"></i>`).join("")}</div></div>`;
