import { esc } from "../lib/util.js";
import { S } from "../store.js";

/** Großer Titel wie iOS, rechts das Profil. */
export function header(title, right = "") {
  return `<div class="h-top"><h1 class="title-1">${esc(title)}</h1><div class="row">${right}<button class="avatar pr" data-act="profile" aria-label="Profil und Einstellungen">${esc((S.user?.username || "?").slice(0, 1).toUpperCase())}</button></div></div>`;
}
