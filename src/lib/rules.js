import { RULES } from "./constants.js";
import { dist } from "./geo.js";

/**
 * Vorab-Prüfung der Check-in-Regeln auf dem Gerät. Gibt null zurück, wenn alles passt,
 * sonst { code, until? }. Der Server prüft dasselbe noch einmal verbindlich.
 */
export function precheck({ checkins, bathId, loc, at = Date.now() }) {
  if (!loc) return { code: "no_location" };
  if (loc.acc > RULES.accuracyMax) return { code: "accuracy" };
  const last = checkins.reduce((m, c) => Math.max(m, c.ts), 0);
  if (last && at - last < RULES.lock) return { code: "cooldown", until: last + RULES.lock };
  if (bathId) {
    const lastHere = checkins.filter((c) => c.bath_id === bathId).reduce((m, c) => Math.max(m, c.ts), 0);
    if (lastHere && at - lastHere < RULES.sameBath) return { code: "same_bath", until: lastHere + RULES.sameBath };
  }
  return null;
}

/** „Nein“ gilt 30 Minuten oder bis man mehr als 150 m entfernt ist. */
export function isDeclined(declined, bathId, loc, at = Date.now()) {
  const d = declined?.[bathId];
  if (!d) return false;
  if (at - d.ts > RULES.decline) return false;
  if (loc && dist(loc, d) > RULES.declineDistance) return false;
  return true;
}

export const canUndo = (c, at = Date.now()) => at - c.ts < RULES.undo;
export const canEdit = (c, at = Date.now()) => at - c.ts < RULES.edit;

export const ERROR_TEXT = {
  no_location: "Wir kennen deinen Standort noch nicht.",
  accuracy: `Dein Standort ist zu ungenau. Für einen Check-in brauchen wir höchstens ${RULES.accuracyMax} m.`,
  too_far: `Du bist nicht im Bad oder mehr als ${RULES.radius} m davon entfernt.`,
  cooldown: "Zwischen zwei Check-ins liegen mindestens 5 Minuten.",
  same_bath: "Dasselbe Bad zählt frühestens nach 12 Stunden wieder.",
  missing_required: "Es fehlen noch Pflichtangaben.",
  not_signed_in: "Bitte melde dich an.",
  unknown: "Das hat nicht geklappt. Versuch es gleich noch einmal.",
};
