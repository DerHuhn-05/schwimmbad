import type { CheckIn, CheckInRefusal } from '../api/types';
import { distanceM, type LatLon } from './geo';

// Regeln aus dem Konzept. Der Server erzwingt sie ebenfalls (supabase/schema.sql, Funktion check_in).
export const RADIUS_M = 75; // Abstand zur Fläche des Bades
export const MAX_ACCURACY_M = 150; // schlechtere GPS-Genauigkeit: kein Check-in (in Hallen ist GPS oft ungenau)
export const LOCK_MINUTES = 5; // Sperre zwischen zwei Check-ins
export const SAME_BATH_HOURS = 12; // dasselbe Bad frühestens wieder nach
export const UNDO_MINUTES = 5; // versehentlichen Check-in zurücknehmen
export const EDIT_DAYS = 7; // Bewertung ergänzen
export const DECLINE_MINUTES = 30; // „Nein“ gilt so lange …
export const LEAVE_DISTANCE_M = 150; // … oder bis man so weit weg ist
export const MAX_PHOTOS = 3;
export const NOTE_MAX = 500;
export const MIN_AGE = 18; // offene Entscheidung im Konzept (16 oder 18)
export const PHOTO_MAX_SIDE = 1600;
export const PHOTO_TARGET_BYTES = 300_000;

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const ms = (iso: string) => Date.parse(iso);

export const canUndo = (c: Pick<CheckIn, 'at'>, now = Date.now()) => now - ms(c.at) < UNDO_MINUTES * MIN;
export const canEdit = (c: Pick<CheckIn, 'at'>, now = Date.now()) => now - ms(c.at) < EDIT_DAYS * DAY;

/** Bis wann die 5-Minuten-Sperre läuft (null = frei). */
export function lockedUntil(checkins: Pick<CheckIn, 'at'>[], now = Date.now()): number | null {
  const last = checkins.reduce((m, c) => Math.max(m, ms(c.at)), 0);
  const until = last + LOCK_MINUTES * MIN;
  return last && until > now ? until : null;
}

/** Bis wann dasselbe Bad gesperrt ist (null = frei). */
export function sameBathUntil(checkins: Pick<CheckIn, 'at' | 'bath'>[], bathId: string, now = Date.now()): number | null {
  const last = checkins.filter((c) => c.bath.id === bathId).reduce((m, c) => Math.max(m, ms(c.at)), 0);
  const until = last + SAME_BATH_HOURS * HOUR;
  return last && until > now ? until : null;
}

export interface Decline extends LatLon {
  at: number;
}

/** „Nein“ gilt 30 Minuten oder bis man mehr als 150 m entfernt ist. */
export function isDeclined(declined: Record<string, Decline>, bathId: string, pos: LatLon | undefined, now = Date.now()): boolean {
  const d = declined[bathId];
  if (!d || now - d.at > DECLINE_MINUTES * MIN) return false;
  return !pos || distanceM(pos, d) <= LEAVE_DISTANCE_M;
}

export const REFUSAL_TEXT: Record<CheckInRefusal, string> = {
  accuracy: `Dein Standort ist zu ungenau. Für einen Check-in brauchen wir höchstens ${MAX_ACCURACY_M} m. In Hallen ist GPS oft schwach: Geh kurz ans Fenster oder nach draußen.`,
  too_far: `Du bist nicht im Bad oder mehr als ${RADIUS_M} m davon entfernt.`,
  cooldown: `Zwischen zwei Check-ins liegen mindestens ${LOCK_MINUTES} Minuten.`,
  same_bath: `Dasselbe Bad zählt frühestens nach ${SAME_BATH_HOURS} Stunden wieder.`,
  missing_required: 'Es fehlen noch Pflichtangaben.',
  not_signed_in: 'Bitte melde dich an.',
};
