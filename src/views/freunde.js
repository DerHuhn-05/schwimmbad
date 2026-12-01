// Freunde: Anfragen, Feed mit Reaktionen, Rangliste unter Freunden, Freund finden.
import { $, $$, esc, ago, countryName } from "../lib/util.js";
import { ic, miniStars } from "../lib/icons.js";
import { REACTIONS, REPORT_REASONS } from "../lib/constants.js";
import { api } from "../data/index.js";
import { S, myStats, cacheBaths } from "../store.js";
import { openSheet, closeSheet, toast, spinner } from "../ui/sheet.js";
import { avatar, poolTile, shake } from "../ui/parts.js";
import { header } from "./shell.js";

export async function viewFreunde(main) {
  main.innerHTML = `<div class="wrap">${header("Freunde")}${spinner()}</div>`;
  let fr, feed;
  try {
    [fr, feed] = await Promise.all([api.friends(), api.feed()]);
  } catch {
    main.innerHTML = `<div class="wrap">${header("Freunde")}<div class="empty">${ic("alert")}<p style="margin:0">Freunde konnten nicht geladen werden. Prüf deine Verbindung.</p></div></div>`;
    return;
  }
  if (S.ui.tab !== "freunde") return;
  cacheBaths(feed.map((f) => f.bath));
  const me = myStats();
  const board = [...fr.friends.map((f) => ({ n: f.username, v: f.bathCount || 0 })), { n: (S.user?.username || "Du") + " (du)", v: me.baths, me: true }].sort((a, b) => b.v - a.v);

  main.innerHTML = `<div class="wrap">${header("Freunde")}
  ${fr.incoming.length ? `<div class="section" style="margin-top:0"><span class="cap">Anfragen</span><div class="list">${fr.incoming.map((r) => `<div class="col" style="padding:var(--space-3) var(--space-4)"><div class="row" style="gap:var(--space-3)">${avatar(r.username)}<span class="grow"><span class="t" style="display:block;font-weight:600">${esc(r.username)}</span><span class="sub">möchte mit dir befreundet sein</span></span></div><div class="row"><button class="btn btn-secondary pr" data-acc="${esc(r.id)}" style="min-height:40px;flex:1;font-size:15px">Annehmen</button><button class="btn btn-plain pr" data-dec="${esc(r.id)}" style="min-height:40px;flex:1;font-size:15px">Ablehnen</button></div></div>`).join("")}</div></div>` : ""}
  <div class="section"><span class="cap">Neuigkeiten</span>${
    feed.length
      ? `<div class="col">${feed.map((f) => feedItem(f)).join("")}</div>`
      : `<div class="empty" style="padding:var(--space-6) var(--space-4)">${ic("friends")}<p style="margin:0">${fr.friends.length ? "Deine Freunde waren noch nicht schwimmen." : "Noch keine Freunde. Such unten nach einem Benutzernamen."}</p></div>`
  }</div>
  ${fr.friends.length ? `<div class="section"><span class="cap">Rangliste unter Freunden · Bäder</span><div class="list">${board.map((x, i) => `<div class="li" style="cursor:default;${x.me ? "background:var(--surface-water)" : ""}"><span class="tabnum headline" style="width:20px">${i + 1}</span><span class="grow t">${esc(x.n)}</span><b class="tabnum">${x.v}</b></div>`).join("")}</div><p class="foot" style="margin:0">Keine öffentliche Bestenliste – Profile sind privat.</p></div>` : ""}
  ${fr.outgoing.length ? `<div class="section"><span class="cap">Gesendete Anfragen</span><div class="list">${fr.outgoing.map((r) => `<div class="li" style="cursor:default">${avatar(r.username)}<span class="grow t">${esc(r.username)}</span><span class="foot">wartet</span></div>`).join("")}</div></div>` : ""}
  <div class="section"><span class="cap">Freund finden</span><form class="row" id="ff"><input class="input" id="fs" placeholder="Benutzername" autocomplete="off" autocapitalize="off" aria-label="Benutzername"><button class="btn btn-tinted pr">Anfragen</button></form>
   <p class="foot" style="margin:0">Freundschaften sind immer gegenseitig. Nicht-Freunde sehen nur Profilbild und Namen.</p></div></div>`;

  viewFreundeRebind(main, feed);
  $$("[data-acc],[data-dec]", main).forEach(
    (b) =>
      (b.onclick = async () => {
        await api.respondFriend(b.dataset.acc || b.dataset.dec, !!b.dataset.acc).catch(() => toast("Das hat nicht geklappt."));
        if (b.dataset.acc) toast("Ihr seid jetzt befreundet");
        viewFreunde(main);
      }),
  );
  $("#ff", main).onsubmit = async (e) => {
    e.preventDefault();
    const inp = $("#fs", main), v = inp.value.trim();
    if (!v) return shake(inp);
    try {
      await api.requestFriend(v);
      toast(`Anfrage an „${v}“ gesendet`);
      viewFreunde(main);
    } catch {
      shake(inp);
      toast(`Niemand heißt „${v}“.`);
    }
  };
}

function viewFreundeRebind(main, feed) {
  $$("[data-feed]", main).forEach((g) => {
    if (g.onclick) return;
    g.onclick = (e) => {
      const b = e.target.closest("[data-e]");
      if (!b) return;
      const f = feed.find((x) => x.id === g.dataset.feed);
      const next = f.mine === b.dataset.e ? null : b.dataset.e;
      if (f.mine) f.reactions[f.mine]--;
      if (next) f.reactions[next] = (f.reactions[next] || 0) + 1;
      f.mine = next;
      g.outerHTML = reactBar(f);
      api.react(f.id, next).catch(() => toast("Reaktion nicht gespeichert."));
      viewFreundeRebind(main, feed);
    };
  });
  $$("[data-report]", main).forEach((x) => (x.onclick = () => openReport(x.dataset.report)));
}

const reactBar = (f) =>
  `<div class="react" data-feed="${esc(f.id)}">${REACTIONS.map((e) => `<button aria-pressed="${f.mine === e}" data-e="${e}" aria-label="Reaktion ${e}">${e}<span class="tabnum foot">${f.reactions[e] || ""}</span></button>`).join("")}</div>`;

function feedItem(f) {
  const b = f.bath;
  return `<article class="card feed-item"><div class="row" style="gap:var(--space-3)">${avatar(f.user?.username)}<span class="foot">${ago(f.ts)}</span></div>
  <div><span class="headline">${esc(f.user?.username)}</span> hat eingecheckt im <button data-act="bad" data-id="${esc(b.id)}" class="headline link">${esc(b.name)}</button></div>
  <div class="row sub">${[b.city, countryName(b.country_code)].filter(Boolean).map(esc).join(", ")} · ${miniStars(f.overall || 0)}</div>
  ${f.note ? `<p style="margin:0;font-size:15px;line-height:20px">${esc(f.note)}</p>` : ""}
  ${f.photos?.length ? `<div class="photos">${f.photos.map((p) => `<div class="thumb-x">${p.url ? `<img src="${esc(p.url)}" alt="Foto vom Bad" loading="lazy">` : `<div class="photo-ph">${poolTile(0)}</div>`}<button type="button" data-report="${esc(p.id)}" aria-label="Foto melden">${ic("alert", "sm")}</button></div>`).join("")}</div>` : ""}
  ${reactBar(f)}</article>`;
}

function openReport(photoId) {
  const s = openSheet(
    `<h2 class="title-2">Foto melden</h2><p class="sub" style="margin:0">Bei „Person erkennbar“ oder „Kind im Bild“ blenden wir das Foto sofort aus, bis wir es geprüft haben.</p>
    <div class="list">${REPORT_REASONS.map(([k, l]) => `<button class="li" data-r="${k}"><span class="grow">${l}</span>${ic("chev", "chev")}</button>`).join("")}</div>`,
    { label: "Foto melden" },
  );
  $$("[data-r]", s).forEach(
    (b) =>
      (b.onclick = async () => {
        await api.reportPhoto(photoId, b.dataset.r).catch(() => {});
        closeSheet();
        toast("Danke. Wir sehen uns das an.");
      }),
  );
}
