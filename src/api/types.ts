import type { LatLon } from '../lib/geo';

export type BathType = 'hallen' | 'frei' | 'spass' | 'therme' | 'natur';
export type BathStatus = 'open' | 'seasonal_closed' | 'closed';

export const BATH_TYPES: Record<BathType, { name: string; icon: 'pool' | 'sun' | 'slide' | 'steam' | 'tree' }> = {
  hallen: { name: 'Hallenbad', icon: 'pool' },
  frei: { name: 'Freibad', icon: 'sun' },
  spass: { name: 'Spaßbad', icon: 'slide' },
  therme: { name: 'Therme', icon: 'steam' },
  natur: { name: 'Naturbad', icon: 'tree' },
};
export const MAIN_TYPES: BathType[] = ['hallen', 'frei', 'spass', 'therme', 'natur'];

/** Ein Kreis der Kartenübersicht: ganzes Land oder eine Gruppe darin */
export interface GridCell {
  lat: number;
  lon: number;
  n: number;
  country: string;
  /** Ausdehnung der Gruppe [west, süd, ost, nord] – zum Hineinzoomen */
  bounds: [number, number, number, number];
}

export interface Bath extends LatLon {
  id: string;
  name: string;
  type: BathType;
  city: string;
  region: string;
  countryCode: string;
  continent: string;
  features: string[];
  seasonal: boolean;
  /** z. B. „Nur für Vereinsmitglieder“ */
  access: string | null;
  status: BathStatus;
}

export interface NearbyBath extends Bath {
  /** Abstand zur Fläche des Bades in Metern; 0 = drin */
  distance: number;
}

export interface BathStats {
  n: number;
  overall: number;
  clean: number;
  temp: string | null;
  crowd: string | null;
  opt: Record<string, number>;
}

export interface BathDetail extends Bath {
  stats: BathStats;
  friends: PublicProfile[];
  /** Fläche als GeoJSON (Polygon/Punkt) */
  shape: GeoJSON.Geometry | null;
}

export const TEMPS = ['zu kalt', 'frisch', 'angenehm', 'warm', 'zu warm'] as const;
export const CROWDS = ['leer', 'entspannt', 'voll', 'überfüllt'] as const;
export type Temp = (typeof TEMPS)[number];
export type Crowd = (typeof CROWDS)[number];

export const OPT_RATINGS = [
  'Bahnen zum Schwimmen',
  'Umkleiden & Duschen',
  'Personal & Aufsicht',
  'Preis-Leistung',
  'Gastronomie / Kiosk',
  'Liegewiese / Ruhebereich',
  'Barrierefreiheit',
] as const;
export const ACTIVITIES = ['Bahnen geschwommen', 'geplanscht', 'Rutsche', 'Sprungturm', '10-m-Turm', 'Sauna', 'Wellness', 'mit Kindern'] as const;
export const FEATURES = [
  'Sportbecken 25 m', 'Sportbecken 50 m', 'Sprungturm 1/3/5 m', 'Sprungturm 1/3/5/10 m', 'Rutsche',
  'Wellenbecken', 'Außenbecken', 'Sauna', 'Kinderbecken', 'Spind mit Münze/Chip',
] as const;
export const REACTIONS = ['🌊', '🥶', '👏'] as const;
export type Reaction = (typeof REACTIONS)[number];
export const REPORT_REASONS = [
  ['person', 'Person erkennbar'],
  ['kind', 'Kind im Bild'],
  ['unangemessen', 'Unangemessen'],
  ['falsches_bad', 'Falsches Bad'],
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number][0];

/** Pflicht: vier schnelle Angaben */
export interface RequiredRating {
  overall: number;
  clean: number;
  temp: Temp;
  crowd: Crowd;
}

export interface Rating {
  req: RequiredRating;
  opt: Record<string, number>;
  act: string[];
  meters: number;
  dur: number;
  note: string;
  feats: string[];
}

export interface BathCover {
  /** kurzlebige Adresse (1 Stunde) */
  url: string;
  /** wer es hochgeladen hat (null = du selbst oder unbekannt) */
  by: string | null;
  mine: boolean;
  at: string;
}

export interface Photo {
  id: string;
  path: string;
  url?: string;
}

export interface CheckIn extends Rating {
  id: string;
  bath: Bath;
  at: string;
  firstInBath: boolean;
  photos: Photo[];
  /** Offline gespeichert, wird nachgereicht */
  pending?: boolean;
}

/** Ergebnis beim Nachreichen von Offline-Check-ins; code ist ein CheckInRefusal oder ein Meldungstext */
export interface SyncResult {
  done: number;
  rejected: { bath: string; code: string }[];
}

export interface NotifyPrefs {
  req: boolean;
  friend: boolean;
  badge: boolean;
  incomplete: boolean;
  season: boolean;
  /** „Serie in Gefahr“ am Sonntag */
  streak: boolean;
  /** Wochen- und Jahresrückblick */
  recap: boolean;
  mail: boolean;
}

export interface User {
  id: string;
  username: string;
  email: string;
  homeCity: string;
  favType: BathType | null;
  notif: NotifyPrefs;
  isAdmin: boolean;
}

export interface PublicProfile {
  id: string;
  username: string;
  avatarUrl?: string;
}

export interface Friends {
  friends: (PublicProfile & { bathCount: number })[];
  incoming: PublicProfile[];
  outgoing: PublicProfile[];
}

export interface FeedItem {
  id: string;
  user: PublicProfile;
  at: string;
  bath: Bath;
  overall: number;
  note: string;
  photos: Photo[];
  reactions: Partial<Record<Reaction, number>>;
  mine: Reaction | null;
}

export type CheckInRefusal = 'accuracy' | 'too_far' | 'cooldown' | 'same_bath' | 'missing_required' | 'not_signed_in';

export interface SignUpData {
  username: string;
  email: string;
  password: string;
}

export type SuggestionKind = 'new_bath' | 'change' | 'seasonal_closed' | 'closed';

export interface Suggestion {
  id: string;
  kind: SuggestionKind;
  /** name, type, city, note, point {lat, lng} – je nach Art */
  payload: Record<string, unknown>;
  at: string;
  by: string;
  bath: Bath | null;
}

export interface BathPatch {
  name?: string;
  type?: BathType;
  city?: string;
  access?: string;
  seasonal?: boolean;
  status?: Bath['status'];
}

export interface Bounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

/** Fehler mit maschinenlesbarem Grund; `until` = ab wann es wieder geht. */
export class ApiError extends Error {
  constructor(public code: CheckInRefusal | 'unknown', message?: string, public until?: number) {
    super(message ?? code);
  }
}

export interface Api {
  currentUser(): Promise<User | null>;
  usernameAvailable(name: string): Promise<boolean>;
  signUp(d: SignUpData): Promise<{ user: User | null; needsConfirmation: boolean }>;
  signIn(email: string, password: string): Promise<User>;
  signOut(): Promise<void>;
  resetPassword(email: string): Promise<void>;
  setPassword(password: string): Promise<User>;
  updateUser(patch: Partial<Pick<User, 'homeCity' | 'favType' | 'notif'>>): Promise<User>;
  deleteAccount(): Promise<void>;

  bathsInBounds(b: Bounds): Promise<Bath[]>;
  /** Übersicht beim Herauszoomen: weit draußen je Land, dazwischen Gruppen je Land */
  bathOverview(b: Bounds, zoom: number, types?: BathType[]): Promise<GridCell[]>;
  bathsByIds(ids: string[]): Promise<Bath[]>;
  bath(id: string): Promise<BathDetail | null>;
  searchBaths(q: string): Promise<Bath[]>;
  nearby(pos: LatLon): Promise<NearbyBath[]>;
  nearest(pos: LatLon): Promise<NearbyBath | null>;

  myCheckIns(): Promise<CheckIn[]>;
  checkIn(bathId: string, pos: LatLon, accuracy: number, rating: Rating): Promise<CheckIn>;
  updateCheckIn(id: string, rating: Rating): Promise<CheckIn>;
  undoCheckIn(id: string): Promise<void>;
  uploadPhoto(checkinId: string, photo: Blob): Promise<Photo>;
  deletePhoto(photo: Photo): Promise<void>;
  /** Titelbild eines Bads: alle sehen es, jeder kann es ersetzen oder entfernen */
  bathCover(bathId: string): Promise<BathCover | null>;
  setBathCover(bathId: string, image: Blob): Promise<BathCover>;
  removeBathCover(bathId: string): Promise<void>;
  reportPhoto(photoId: string, reason: ReportReason): Promise<void>;

  friends(): Promise<Friends>;

  // Admin
  admins(): Promise<PublicProfile[]>;
  setAdmin(userId: string, on: boolean): Promise<void>;
  pendingSuggestions(): Promise<Suggestion[]>;
  /** annehmen (übernimmt die Änderung, changes überschreibt Felder) oder ablehnen; gibt die Bad-ID zurück */
  reviewSuggestion(id: string, accept: boolean, changes?: Record<string, unknown>): Promise<string | null>;
  updateBath(id: string, patch: BathPatch): Promise<void>;
  /** Benutzer, deren Name mit q beginnt (ohne dich), höchstens 15 */
  searchUsers(q: string): Promise<PublicProfile[]>;
  /** Anfrage senden; hat die Person dir schon eine geschickt, wird sie angenommen. Ergebnis: 'sent' | 'accepted' */
  requestFriend(username: string): Promise<'sent' | 'accepted'>;
  respondFriend(userId: string, accept: boolean): Promise<void>;
  feed(): Promise<FeedItem[]>;
  react(checkinId: string, emoji: Reaction | null): Promise<void>;

  bookmarks(): Promise<string[]>;
  toggleBookmark(bathId: string): Promise<boolean>;
  suggest(kind: SuggestionKind, bathId: string | null, payload: Record<string, unknown>): Promise<void>;
  acceptedSuggestions(): Promise<number>;
  exportData(): Promise<unknown>;

  /** Push: öffentlicher Schlüssel, Gerät an- und abmelden, fällige Mitteilungen verschicken lassen */
  pushKey(fresh?: boolean): Promise<string>;
  savePushSubscription(sub: PushSubscriptionJSON): Promise<void>;
  removePushSubscription(endpoint: string): Promise<void>;
  flushPush(): void;

  /** Offline gespeicherte Check-ins: Anzahl und nachreichen */
  pending(): number;
  sync(): Promise<SyncResult>;
}
