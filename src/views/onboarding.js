// Einführung (Was, Standort, Fotos, Mitteilungen) und Konto: registrieren, anmelden, Passwort vergessen.
import { $, esc } from "../lib/util.js";
import { ic, mark } from "../lib/icons.js";
import { MIN_AGE } from "../lib/constants.js";
import { api, isDemo, ApiError } from "../data/index.js";
import { shake } from "../ui/parts.js";
import { openLegal } from "./profil.js";

const big = (name) => `<span style="color:var(--pool-ink)">${ic(name).replace('class="i ', 'class="i " style="width:96px;height:96px;stroke-width:1.2" ')}</span>`;

const STEPS = [
  {
    art: `<div style="display:flex;flex-direction:column;align-items:center;gap:16px">${mark(88)}<span class="title-1" style="font-size:34px;line-height:38px">bahnfrei</span></div>`,
    h: "Bäder sammeln",
    t: `<ul><li>Im Bad einchecken – eine Frage beim Öffnen der App.</li><li>Kurz bewerten: vier Tipps, unter 15 Sekunden.</li><li>Bäder, Städte, Länder und Badges sammeln, weltweit.</li></ul>`,
  },
  {
    art: big("locate"),
    h: "Dein Standort",
    t: `<ul><li>Wir fragen den Standort nur ab, wenn die App geöffnet ist.</li><li>Gespeichert wird nur das Bad deines Check-ins, keine Bewegungsspur.</li><li>Niemand sonst sieht, wo du bist.</li></ul><p class="foot" style="margin:0">Danach fragt dein iPhone um Erlaubnis.</p>`,
    cta: "Standort erlauben",
    action: () => new Promise((r) => (navigator.geolocation ? navigator.geolocation.getCurrentPosition(() => r(), () => r(), { timeout: 10000 }) : r())),
  },
  {
    art: big("camera"),
    h: "Fotos: das Bad, nicht die Leute",
    t: `<ul><li>Keine erkennbaren Personen auf deinen Fotos.</li><li>Halte dich an die Badeordnung. Nie in Umkleiden oder Duschen.</li><li>Fotos sehen nur deine Freunde.</li></ul>`,
  },
  {
    art: big("bell"),
    h: "Mitteilungen",
    t: `<ul><li>Freundschaftsanfragen und neue Badges, sofort.</li><li>Einmal eine Erinnerung, wenn eine Bewertung noch unvollständig ist.</li><li>Alles einzeln abschaltbar. Keine Hinweise, nur weil du in der Nähe eines Bades bist.</li></ul><p class="foot" style="margin:0">Auf dem iPhone klappt das, wenn du Bahnfrei zum Home-Bildschirm hinzufügst.</p>`,
    cta: "Weiter",
  },
];

export function onboarding(app, onDone, step = 0) {
  app.querySelector(".onb")?.remove();
  const el = document.createElement("div");
  el.className = "onb";
  const total = STEPS.length + 1;
  const dots = `<div class="row" style="justify-content:space-between"><div class="dots" aria-hidden="true">${Array.from({ length: total }, (_, i) => `<i class="${i <= step ? "on" : ""}"></i>`).join("")}</div><span class="foot tabnum">Schritt ${step + 1} von ${total}</span></div>`;
  if (step < STEPS.length) {
    const st = STEPS[step];
    el.innerHTML = `<div class="onb-art" style="min-height:220px">${st.art}</div><div class="onb-body">${dots}<h1 class="title-1">${st.h}</h1>${st.t}
    <div class="col" style="margin-top:auto;gap:var(--space-2)"><button class="btn btn-secondary btn-block pr" id="o-next">${st.cta || "Weiter"}</button>
    ${step > 0 ? `<button class="btn btn-plain btn-block pr" id="o-back">Zurück</button>` : isDemo ? "" : `<button class="btn btn-plain btn-block pr" id="o-login">Ich habe schon ein Konto</button>`}</div></div>`;
    app.append(el);
    $("#o-next", el).onclick = async () => {
      if (st.action) await st.action();
      onboarding(app, onDone, step + 1);
    };
    $("#o-back", el) && ($("#o-back", el).onclick = () => onboarding(app, onDone, step - 1));
    $("#o-login", el) && ($("#o-login", el).onclick = () => authScreen(app, onDone, "login"));
    $("#o-next", el).focus();
    return;
  }
  authScreen(app, onDone, "signup", dots);
}

const MSG = {
  username_taken: "Diesen Benutzernamen gibt es schon. Groß- und Kleinschreibung zählen nicht.",
  email_taken: "Mit dieser E-Mail-Adresse gibt es schon ein Konto. Melde dich an.",
  invalid_login: "E-Mail oder Passwort stimmen nicht.",
  signup_failed: "Das Konto konnte nicht angelegt werden. Versuch es gleich noch einmal.",
};

export function authScreen(app, onDone, mode = "signup", dots = "") {
  app.querySelector(".onb")?.remove();
  const el = document.createElement("div");
  el.className = "onb";
  const signup = mode === "signup";
  el.innerHTML = `<div class="onb-art" style="min-height:160px">${mark(72)}</div><div class="onb-body">${dots}
  <h1 class="title-1">${signup ? "Konto anlegen" : "Anmelden"}</h1>
  ${isDemo ? `<div class="banner">${ic("alert")}<span class="grow"><b>Demo-Version.</b> Diese Seite ist nicht mit einer Datenbank verbunden. Es gibt keine echten Konten, keine Anmeldung und keine Registrierung mit E-Mail. Alles bleibt nur in diesem Browser.</span></div>` : ""}
  <form id="auth" class="col" novalidate>
   ${signup ? `<div class="field"><label class="label" for="r-u">Benutzername</label><input class="input" id="r-u" autocomplete="username" autocapitalize="off" maxlength="24" placeholder="z. B. bahnenzieher"></div>` : ""}
   ${isDemo && signup ? "" : `<div class="field"><label class="label" for="r-m">E-Mail</label><input class="input" id="r-m" type="email" autocomplete="email" placeholder="du@beispiel.de"></div>
   <div class="field"><label class="label" for="r-p">Passwort</label><input class="input" id="r-p" type="password" autocomplete="${signup ? "new-password" : "current-password"}" minlength="8"></div>`}
   ${signup ? `<label class="check"><input type="checkbox" id="r-age"><span>Ich bin mindestens ${MIN_AGE} Jahre alt.</span></label>
   <label class="check"><input type="checkbox" id="r-tos"><span>Ich stimme den <button type="button" class="link" data-legal="agb">Nutzungsbedingungen</button> zu und habe die <button type="button" class="link" data-legal="datenschutz">Datenschutzerklärung</button> gelesen.</span></label>` : ""}
   <p class="err" id="r-e" role="alert" hidden>${ic("alert", "sm")}<span></span></p>
   <button class="btn btn-secondary btn-block pr" id="r-go">${signup ? "Konto anlegen" : "Anmelden"}</button>
  </form>
  <div class="col" style="gap:0;margin-top:auto">
   ${signup ? (isDemo ? "" : `<button class="btn btn-plain btn-block pr" id="sw">Ich habe schon ein Konto</button>`) : `<button class="btn btn-plain btn-block pr" id="sw">Neues Konto anlegen</button>${isDemo ? "" : `<button class="btn btn-plain btn-block pr" id="fp">Passwort vergessen</button>`}`}
  </div></div>`;
  app.append(el);
  el.querySelectorAll("[data-legal]").forEach((b) => (b.onclick = (e) => (e.preventDefault(), openLegal(b.dataset.legal))));
  $("#sw", el) && ($("#sw", el).onclick = () => authScreen(app, onDone, signup ? "login" : "signup"));
  $("#fp", el) && ($("#fp", el).onclick = () => forgot(el));
  const err = (m) => {
    const e = $("#r-e", el);
    e.hidden = false;
    $("span", e).textContent = m;
    shake($("#auth", el));
  };
  $("#auth", el).onsubmit = async (ev) => {
    ev.preventDefault();
    const u = $("#r-u", el)?.value.trim(), email = $("#r-m", el)?.value.trim(), pw = $("#r-p", el)?.value;
    if (signup && !/^[A-Za-z0-9_.-]{3,24}$/.test(u || "")) return err("Benutzername: 3 bis 24 Zeichen, nur Buchstaben, Ziffern, Punkt, Strich und Unterstrich.");
    if ($("#r-m", el) && !/^\S+@\S+\.\S+$/.test(email)) return err("Bitte gib eine gültige E-Mail-Adresse ein.");
    if ($("#r-p", el) && (pw || "").length < 8) return err("Das Passwort braucht mindestens 8 Zeichen.");
    if (signup && !$("#r-age", el).checked) return err(`Bitte bestätige, dass du mindestens ${MIN_AGE} bist.`);
    if (signup && !$("#r-tos", el).checked) return err("Bitte stimme den Nutzungsbedingungen zu.");
    const btn = $("#r-go", el);
    btn.disabled = true;
    try {
      if (signup) {
        const r = await api.signUp({ username: u, email, password: pw, ageConfirmed: true, tosAccepted: true });
        if (r.needsConfirmation) return confirmMail(el, email);
        el.remove();
        onDone(r.user);
      } else {
        const user = await api.signIn({ email, password: pw });
        el.remove();
        onDone(user);
      }
    } catch (e) {
      btn.disabled = false;
      err(MSG[e instanceof ApiError ? e.code : ""] || e.message || MSG.signup_failed);
    }
  };
}

function confirmMail(el, email) {
  $(".onb-body", el).innerHTML = `<h1 class="title-1">Fast geschafft</h1><p style="margin:0">Wir haben dir eine E-Mail an <b>${esc(email)}</b> geschickt. Tipp auf den Link darin, dann bist du angemeldet.</p><p class="foot" style="margin:0">Nichts angekommen? Schau im Spam-Ordner nach.</p>`;
}

function forgot(el) {
  const email = $("#r-m", el).value.trim();
  if (!/^\S+@\S+\.\S+$/.test(email)) {
    const e = $("#r-e", el);
    e.hidden = false;
    $("span", e).textContent = "Gib oben deine E-Mail-Adresse ein, dann schicken wir dir einen Link.";
    return;
  }
  api.resetPassword(email).finally(() => {
    $(".onb-body", el).innerHTML = `<h1 class="title-1">E-Mail ist unterwegs</h1><p style="margin:0">Wenn es ein Konto mit <b>${esc(email)}</b> gibt, bekommst du gleich einen Link zum Zurücksetzen.</p>`;
  });
}
