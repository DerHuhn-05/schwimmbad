// Kleine Helfer für DOM, Formatierung und Escaping.
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/** Escaped Werte, bevor sie in HTML-Strings landen (Nutzereingaben, Daten vom Server). */
export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export const nf = (n, d = 0) =>
  Number(n).toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });

export const MIN = 60e3, HOUR = 3600e3, DAY = 86400e3;
export const now = () => Date.now();

export const fmtDist = (m) =>
  m < 1000 ? nf(Math.round(m / 10) * 10) + " m" : m < 100000 ? nf(m / 1000, 1) + " km" : nf(m / 1000) + " km";
export const fmtDate = (ts) => new Date(ts).toLocaleDateString("de-DE", { day: "numeric", month: "short", year: "numeric" });
export const fmtTime = (ts) => new Date(ts).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
export const fmtMMSS = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
};
export function ago(ts) {
  const d = now() - ts;
  if (d < HOUR) return "vor " + Math.max(1, Math.round(d / MIN)) + " Min.";
  if (d < DAY) return "vor " + Math.round(d / HOUR) + " Std.";
  if (d < 7 * DAY) {
    const n = Math.round(d / DAY);
    return "vor " + n + (n === 1 ? " Tag" : " Tagen");
  }
  return fmtDate(ts);
}

export const reducedMotion = () =>
  typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Ländername aus ISO-3166-Code, z. B. "DE" → "Deutschland". */
export function countryName(code, lang = "de") {
  if (!code) return "";
  try {
    return new Intl.DisplayNames([lang], { type: "region" }).of(code) || code;
  } catch {
    return code;
  }
}

export function debounce(fn, ms) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

export const storage = {
  get(k, fallback = null) {
    try {
      const v = localStorage.getItem(k);
      return v == null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
      return true;
    } catch {
      return false;
    }
  },
  remove(k) {
    try {
      localStorage.removeItem(k);
    } catch {}
  },
};
