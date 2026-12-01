// Wiederverwendbare HTML-Bausteine. Alle Werte von außen laufen durch esc().
import { esc, fmtDist, countryName } from "../lib/util.js";
import { ic, STAR } from "../lib/icons.js";
import { TYPES } from "../lib/constants.js";

export const typeName = (t) => TYPES[t]?.n || "Bad";
export const typeIcon = (t) => TYPES[t]?.ic || "pool";
export const place = (b) => [b.city, countryName(b.country_code)].filter(Boolean).map(esc).join(", ");

export function bathMeta(b, d) {
  const where = d == null ? "" : " · " + (d === 0 ? "du bist drin" : fmtDist(d) + " entfernt");
  return `${ic(typeIcon(b.type), "sm")}<span>${typeName(b.type)}${b.city ? " · " + esc(b.city) : ""}${where}</span>`;
}

export function starsHTML(name, val, small = false) {
  return `<div class="stars ${small ? "small" : ""}" role="radiogroup" aria-label="${esc(name)}" data-stars="${esc(name)}">${[1, 2, 3, 4, 5]
    .map((i) => `<button type="button" class="star ${val >= i ? "on" : ""}" role="radio" aria-checked="${val === i}" aria-label="${i} ${i === 1 ? "Stern" : "Sterne"}" data-v="${i}">${STAR}</button>`)
    .join("")}</div>`;
}

export function chipsHTML(name, opts, val, multi = false) {
  return `<div class="chips" data-chips="${esc(name)}" ${multi ? 'data-multi="1"' : ""}>${opts
    .map((o) => `<button type="button" class="chip" aria-pressed="${multi ? (val || []).includes(o) : val === o}" data-v="${esc(o)}">${esc(o)}</button>`)
    .join("")}</div>`;
}

export const avatar = (name, size) =>
  `<span class="avatar" ${size ? `style="width:${size}px;height:${size}px;font-size:${Math.round(size / 2.5)}px"` : ""}>${esc((name || "?").slice(0, 1).toUpperCase())}</span>`;

export function poolTile(i = 0) {
  return `<svg viewBox="0 0 84 84" width="84" height="84" aria-hidden="true"><rect width="84" height="84" fill="var(--surface-sunken)"/><rect x="${8 + i * 4}" y="10" width="${68 - i * 8}" height="64" rx="8" fill="var(--pool)"/>${[30, 54]
    .map((y, r) => Array.from({ length: 5 }, (_, k) => `<rect x="${14 + k * 12}" y="${y}" width="9" height="4" rx="2" fill="${(r + k) % 2 ? "var(--lane)" : "#ffffff"}"/>`).join(""))
    .join("")}</svg>`;
}

/** Becken von oben – Illustration für die Bad-Seite (keine Personen, keine Verläufe). */
export function poolArt(b) {
  return `<div class="card flat" style="margin-top:var(--space-4);padding:0;overflow:hidden;background:var(--surface-sunken)" aria-hidden="true"><svg viewBox="0 0 360 140" style="display:block;width:100%">
 <defs><pattern id="tile" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M24 0H0V24" fill="none" stroke="var(--line)" stroke-width="1"/></pattern></defs><rect width="360" height="140" fill="url(#tile)"/>
 <rect x="40" y="22" width="280" height="96" rx="20" fill="${b.type === "natur" ? "var(--pool-bright)" : "var(--pool)"}"/>
 ${[46, 70, 94].map((y, r) => Array.from({ length: 10 }, (_, i) => `<rect x="${58 + i * 26}" y="${y - 3}" width="20" height="6" rx="3" fill="${r === 1 && i % 2 ? "var(--lane)" : "#ffffff"}"/>`).join("")).join("")}
 <path d="M300 24v18M310 24v18M300 30h10M300 36h10" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/></svg></div>`;
}

/** Sterne per Tippen, Wischen und Pfeiltasten. onSet(name, value). */
export function bindStars(root, get, onSet) {
  root.querySelectorAll("[data-stars]").forEach((g) => {
    const name = g.dataset.stars;
    const set = (v) => {
      onSet(name, v);
      g.querySelectorAll(".star").forEach((x, j) => {
        x.classList.toggle("on", j < v);
        x.setAttribute("aria-checked", j === v - 1);
      });
      const t = g.querySelectorAll(".star")[v - 1];
      t.classList.remove("pop");
      void t.offsetWidth;
      t.classList.add("pop");
    };
    g.addEventListener("click", (e) => {
      const x = e.target.closest(".star");
      if (x) set(+x.dataset.v);
    });
    g.addEventListener("pointermove", (e) => {
      if (e.buttons !== 1) return;
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest(".star");
      if (el && g.contains(el) && +el.dataset.v !== get(name)) set(+el.dataset.v);
    });
    g.addEventListener("keydown", (e) => {
      const cur = get(name) || 0;
      let v = null;
      if (e.key === "ArrowRight" || e.key === "ArrowUp") v = Math.min(5, cur + 1);
      if (e.key === "ArrowLeft" || e.key === "ArrowDown") v = Math.max(1, cur - 1);
      if (v) {
        e.preventDefault();
        set(v);
        g.querySelectorAll(".star")[v - 1].focus();
      }
    });
  });
}

export function shake(el) {
  el.classList.remove("shake");
  void el.offsetWidth;
  el.classList.add("shake");
}
