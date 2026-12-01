// Profil & Einstellungen, Datenexport, Konto löschen, Rechtliches.
import { $, $$, esc } from "../lib/util.js";
import { ic } from "../lib/icons.js";
import { MAIN_TYPES, TYPES } from "../lib/constants.js";
import { api, isDemo } from "../data/index.js";
import { S, saveUi } from "../store.js";
import { openSheet, toast } from "../ui/sheet.js";
import { chipsHTML, avatar } from "../ui/parts.js";
import { mapRefresh } from "./map.js";

const NOTIF = [
  ["req", "Freundschaftsanfragen", "In-App und Push, sofort"],
  ["friend", "Freund hat eingecheckt", "Push, sofort"],
  ["badge", "Neues Badge", "In-App"],
  ["incomplete", "Bewertung unvollständig", "Push, einmal nach 2 Stunden"],
  ["season", "Freibad-Saisonstart in der Nähe", "Push, einmal pro Saison"],
  ["mail", "Erinnerung nach 6 Tagen ohne Check-in", "E-Mail"],
];

export function openProfile() {
  const u = S.user, N = u.notif || {};
  const s = openSheet(
    `<div class="row" style="gap:var(--space-3)">${avatar(u.username, 56)}<div><h2 class="title-2">${esc(u.username)}</h2><span class="sub">Privates Profil · nur Freunde sehen deine Sammlung</span></div></div>
    <div class="field"><label class="label" for="p-home">Heimatstadt</label><input class="input" id="p-home" value="${esc(u.home_city || "")}" placeholder="z. B. Köln"><span class="foot">Für die Statistik „Bäder außerhalb der Heimat“.</span></div>
    <div class="field"><div class="label">Lieblings-Badtyp</div>${chipsHTML("fav", MAIN_TYPES.map((t) => TYPES[t].n), TYPES[u.fav_type]?.n)}</div>
    <span class="cap">Mitteilungen</span><div class="list">${NOTIF.map(([k, t, d]) => `<label class="li"><span class="grow"><span class="t" style="display:block">${t}</span><span class="foot">${d}</span></span><input type="checkbox" class="toggle" data-n="${k}" ${N[k] ? "checked" : ""}></label>`).join("")}</div>
    <p class="foot" style="margin:0">Push klappt auf dem iPhone nur, wenn Bahnfrei zum Home-Bildschirm hinzugefügt ist. Hinweise, nur weil du in der Nähe eines Bades bist, gibt es bewusst nicht.</p>
    <span class="cap">Karte</span><div class="list"><label class="li"><span class="grow"><span class="t" style="display:block">Hotel- und Mitgliederbäder zeigen</span><span class="foot">Standardmäßig ausgeblendet</span></span><input type="checkbox" class="toggle" id="p-hotel" ${S.ui.showHotel ? "checked" : ""}></label></div>
    <span class="cap">Konto</span><div class="list">
     <button class="li" id="p-exp">${ic("share")}<span class="grow">Daten exportieren (JSON)</span>${ic("chev", "chev")}</button>
     <button class="li" data-legal="impressum">${ic("flag")}<span class="grow">Impressum</span>${ic("chev", "chev")}</button>
     <button class="li" data-legal="datenschutz">${ic("lock")}<span class="grow">Datenschutzerklärung</span>${ic("chev", "chev")}</button>
     <button class="li" data-legal="agb">${ic("pen")}<span class="grow">Nutzungsbedingungen</span>${ic("chev", "chev")}</button>
     <button class="li" id="p-out">${ic("back")}<span class="grow">Abmelden</span></button>
     <button class="li" id="p-del" style="color:var(--lane-ink)">${ic("trash")}<span class="grow">Konto löschen</span></button></div>
    <div id="p-delc"></div>
    <p class="foot" style="margin:0">${isDemo ? "Demo-Modus: Daten nur in diesem Browser." : ""} Kartendaten © OpenStreetMap-Mitwirkende · Ländergrenzen: Natural Earth</p>`,
    { full: true, label: "Profil" },
  );
  const saveProfile = (patch) => api.updateProfile({ home_city: u.home_city, fav_type: u.fav_type, notif: u.notif, ...patch }).catch(() => toast("Nicht gespeichert."));
  $("#p-home", s).onchange = (e) => saveProfile({ home_city: e.target.value.trim() || null });
  $$("[data-chips] .chip", s).forEach(
    (c) =>
      (c.onclick = () => {
        $$("[data-chips] .chip", s).forEach((x) => x.setAttribute("aria-pressed", x === c));
        saveProfile({ fav_type: MAIN_TYPES.find((t) => TYPES[t].n === c.dataset.v) });
      }),
  );
  $$("[data-n]", s).forEach((x) => (x.onchange = () => saveProfile({ notif: { ...(u.notif || {}), [x.dataset.n]: x.checked } })));
  $("#p-hotel", s).onchange = (e) => {
    S.ui.showHotel = e.target.checked;
    saveUi();
    mapRefresh();
  };
  $$("[data-legal]", s).forEach((b) => (b.onclick = () => openLegal(b.dataset.legal)));
  $("#p-exp", s).onclick = openExport;
  $("#p-out", s).onclick = async () => {
    await api.signOut();
    location.reload();
  };
  $("#p-del", s).onclick = () => {
    $("#p-delc", s).innerHTML = `<div class="card flat col" style="background:var(--surface-sunken)"><p style="margin:0">Dein Konto wird mit allen Check-ins, Bewertungen und Fotos gelöscht. Das lässt sich nicht rückgängig machen.</p><button class="btn btn-primary btn-block pr" id="p-del2">${ic("trash")}Endgültig löschen</button></div>`;
    $("#p-del2", s).onclick = async () => {
      try {
        await api.deleteAccount();
        location.reload();
      } catch {
        toast("Das Konto konnte nicht gelöscht werden.");
      }
    };
    $("#p-delc", s).scrollIntoView({ behavior: "smooth" });
  };
}

async function openExport() {
  const data = JSON.stringify(await api.exportData(), null, 2);
  const s = openSheet(
    `<h2 class="title-2">Deine Daten</h2><p class="sub" style="margin:0">Alles, was Bahnfrei über dich speichert, als JSON.</p><textarea class="input tabnum" id="exp" readonly style="min-height:300px;font:13px/18px ui-monospace,Menlo,monospace">${esc(data)}</textarea>`,
    { full: true, foot: `<div class="row"><button class="btn btn-secondary pr" style="flex:1" id="dl">Herunterladen</button><button class="btn btn-tinted pr" style="flex:1" id="cp">Kopieren</button></div>`, label: "Export" },
  );
  $("#cp", s).onclick = () => {
    const t = $("#exp", s);
    (navigator.clipboard?.writeText(t.value) || Promise.reject()).then(() => toast("Kopiert"), () => (t.select(), toast("Text markiert – jetzt kopieren")));
  };
  $("#dl", s).onclick = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([data], { type: "application/json" }));
    a.download = `bahnfrei-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
}

// Entwürfe – müssen vor dem Start rechtlich geprüft werden. Platzhalter in <i>…</i> ausfüllen.
const LEGAL = {
  impressum: ["Impressum", `<h3>Angaben nach § 5 DDG</h3><ul><li>Name und ladungsfähige Anschrift des Betreibers – <i>folgt</i></li><li>E-Mail-Kontakt – <i>folgt</i></li></ul><h3>Verantwortlich für Inhalte</h3><ul><li><i>folgt</i></li></ul><h3>Nutzerinhalte</h3><ul><li>Bewertungen und Fotos stammen von Nutzerinnen und Nutzern. Unangemessene Inhalte kannst du direkt am Inhalt melden.</li></ul><h3>Quellen</h3><ul><li>Kartendaten © OpenStreetMap-Mitwirkende (ODbL)</li><li>Kartenkacheln: OpenFreeMap</li><li>Ländergrenzen: Natural Earth</li></ul>`],
  datenschutz: ["Datenschutzerklärung", `<h3>Verantwortlich</h3><ul><li><i>Name, Anschrift, E-Mail – folgt</i></li></ul><h3>Welche Daten</h3><ul><li>Konto: E-Mail, Benutzername, Passwort-Hash</li><li>Check-ins: Bad und Zeitpunkt</li><li>Standort: nur zum Abgleich bei geöffneter App, nicht gespeichert, keine Bewegungsspur, nie für andere sichtbar</li><li>Bewertungen, Notizen, Fotos (ohne EXIF), Freundesliste</li><li>Technische Daten: IP-Adresse in Server-Logs, kurze Frist</li></ul><h3>Zweck und Rechtsgrundlage</h3><ul><li>Nutzung der App (Vertrag, Art. 6 Abs. 1 lit. b DSGVO)</li><li>Standortfreigabe und Push-Mitteilungen: Einwilligung, jederzeit widerrufbar</li></ul><h3>Fotos</h3><ul><li>Privat, nur für Freunde. Keine erkennbaren Personen. Löschen entfernt die Datei.</li></ul><h3>Dienstleister</h3><ul><li>Supabase (Datenbank und Speicher, Region EU/Frankfurt, Auftragsverarbeitungsvertrag)</li><li>GitHub Pages (Hosting, Server in den USA – Drittlandübermittlung)</li><li>OpenFreeMap (Kartenkacheln)</li><li>E-Mail-Versand – <i>folgt</i></li></ul><h3>Speicherdauer</h3><ul><li>Bis du dein Konto löschst; das entfernt alles. Server-Logs nach kurzer Frist.</li></ul><h3>Deine Rechte</h3><ul><li>Auskunft, Berichtigung, Löschung, Datenübertragbarkeit (Export im Profil), Widerspruch</li><li>Beschwerde bei der Aufsichtsbehörde (Rheinland-Pfalz: LfDI RLP)</li></ul><h3>Grundsätze</h3><ul><li>Keine Werbung, kein Tracking, keine Weitergabe an Dritte.</li></ul>`],
  agb: ["Nutzungsbedingungen", `<ul><li>Mindestalter beachten, ein Konto pro Person.</li><li>Keine erkennbaren Personen auf Fotos. Badeordnung beachten. Nie in Umkleiden oder Duschen fotografieren.</li><li>Ehrlich bewerten, keine Beleidigungen, keine Werbung.</li><li>Kein Standort-Spoofing. Bei Missbrauch können Check-ins und Badges entfernt werden.</li><li>Gemeldete Inhalte können entfernt und Konten gesperrt werden.</li><li>Bewertungen sind Meinungen der Nutzer, keine Angaben des Bades.</li></ul>`],
};

export function openLegal(k) {
  const [t, h] = LEGAL[k];
  openSheet(`<span class="pill" style="align-self:flex-start">Entwurf – muss rechtlich geprüft werden</span><h2 class="title-2">${t}</h2><div class="legal">${h}</div>`, { full: true, label: t });
}

