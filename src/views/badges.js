import { $$, esc, nf, reducedMotion } from "../lib/util.js";
import { ic } from "../lib/icons.js";
import { TIER } from "../lib/constants.js";
import { BADGES, badgeState } from "../lib/stats.js";
import { myStats } from "../store.js";
import { openSheet } from "../ui/sheet.js";
import { header } from "./shell.js";

export function medalHTML(b, lvl, spin = false, small = false) {
  return `<div class="disc ${lvl ? "" : "locked"} ${lvl === 3 ? "t3" : ""} ${spin && !reducedMotion() ? "spin" : ""}" ${small ? 'style="width:52px;height:52px"' : ""}>${ic(lvl ? b.ic : "lock")}</div>${small ? "" : `<b>${esc(b.n)}</b>`}`;
}

export function viewBadges(main) {
  const s = myStats();
  const got = BADGES.filter((b) => badgeState(b, s).lvl > 0).length;
  main.innerHTML = `<div class="wrap">${header("Badges")}
  <div class="card row" style="gap:var(--space-4)"><div class="stat" style="padding:0"><span class="cap">Freigeschaltet</span><b>${got}<span class="sub" style="font:400 17px var(--font-text)"> von ${BADGES.length}</span></b></div>
   <div class="lane" style="flex:1" aria-hidden="true">${BADGES.map((_, i) => `<i class="${i < got ? "on" : ""}"></i>`).join("")}</div></div>
  <div class="section"><div class="medals">${BADGES.map((b) => {
    const st = badgeState(b, s);
    const sub = st.lvl
      ? b.t.length > 1 ? TIER[st.lvl - 1] + (st.max ? "" : ` · noch ${nf(st.next - st.v)}`) : "Geschafft"
      : b.hide ? "Geheim" : `noch ${nf(b.t[0] - st.v)}${b.unit ? " " + b.unit : ""}`;
    return `<button class="medal pr" data-b="${b.id}">${medalHTML(b, st.lvl)}<span>${sub}</span></button>`;
  }).join("")}</div></div>
  <p class="foot" style="margin-top:var(--space-6)">Sammel-Badges (Bäder, Städte, Länder) hängen nur an echten GPS-Check-ins. Badges aus Selbstangaben wie Strecke oder Turm sind Spaß-Badges.</p></div>`;
  $$("[data-b]", main).forEach(
    (x) =>
      (x.onclick = () => {
        const b = BADGES.find((y) => y.id === x.dataset.b), st = badgeState(b, s);
        openSheet(
          `<div class="col" style="align-items:center;text-align:center;gap:var(--space-3)"><div class="medal" style="cursor:default">${medalHTML(b, st.lvl, true)}</div><p class="sub" style="margin:0">${esc(b.d)}</p>
          ${b.t.length > 1 ? `<div class="row" style="gap:var(--space-2);width:100%">${b.t.map((t, i) => `<div class="card flat col" style="flex:1;gap:2px;padding:var(--space-3);background:${st.lvl > i ? "var(--surface-water)" : "var(--surface-sunken)"}"><span class="cap">${TIER[i]}</span><b class="tabnum">${nf(t)}</b></div>`).join("")}</div>` : ""}
          <p class="headline tabnum" style="margin:0">${b.hide && !st.lvl ? "Wird verraten, sobald du es hast." : `Stand: ${nf(st.v)}${b.unit ? " " + b.unit : ""}`}</p></div>`,
          { label: b.n },
        );
      }),
  );
}
