import { createLeanClient, type LeanClient } from './client';
import type { LatLon } from '../lib/geo';
import { COUNTRY_BELOW_ZOOM, GROUP_PX } from '../map/zoom';
import {
  ApiError,
  type Api, type Bath, type BathCover, type BathPatch, type Suggestion, type BathDetail, type BathType, type Bounds, type CheckIn, type CheckInRefusal, type FeedItem,
  type Friends, type GridCell, type NearbyBath, type NotifyPrefs, type Photo, type PublicProfile, type Rating, type Reaction,
  type ReportReason, type SignUpData, type SuggestionKind, type User,
} from './types';

// Echtes Backend (supabase/schema.sql). Alle Regeln prüft der Server; die App zeigt nur an.
// Das Supabase-Projekt wird mit zela-2027 geteilt: Tabellen und Funktionen von Bahnfrei beginnen
// mit „bahnfrei_“, Fotos liegen im Bucket „bahnfrei-photos“. Eingebettete Tabellen bekommen
// kurze Namen (baths:bahnfrei_baths), damit die Antworten gleich aufgebaut sind.
const BUCKET = 'bahnfrei-photos';
const TIMEOUT_MS = 15_000;
const UPLOAD_TIMEOUT_MS = 60_000;

type Row = Record<string, any>;

const NOTIFY_DEFAULTS: NotifyPrefs = { req: true, friend: false, badge: true, incomplete: true, season: true, mail: true };
const REFUSALS: CheckInRefusal[] = ['accuracy', 'too_far', 'cooldown', 'same_bath', 'missing_required', 'not_signed_in'];

/** fetch mit Zeitlimit: im Bad ist das Netz oft schlecht, ein hängender Kreisel hilft niemandem */
function timedFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const upload = /\/storage\/v1\/object\//.test(url) && (init.method ?? 'GET').toUpperCase() !== 'GET';
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, upload ? UPLOAD_TIMEOUT_MS : TIMEOUT_MS);
  init.signal?.addEventListener('abort', () => ctrl.abort(), { once: true });
  return fetch(input, { ...init, signal: ctrl.signal })
    .catch((e) => {
      throw timedOut ? new Error('Zeitüberschreitung') : e;
    })
    .finally(() => clearTimeout(timer));
}

function translate(msg: string): string {
  if (/Invalid login credentials/i.test(msg)) return 'E-Mail oder Passwort stimmen nicht.';
  if (/Email not confirmed/i.test(msg)) return 'Bitte bestätige zuerst deine E-Mail-Adresse. Der Link ist in deinem Postfach.';
  if (/already registered/i.test(msg)) return 'Mit dieser E-Mail-Adresse gibt es schon ein Konto. Melde dich an.';
  if (/profiles_username_lower|duplicate key.*username/i.test(msg)) return 'Diesen Benutzernamen gibt es schon.';
  if (/Database error saving new user/i.test(msg)) return 'Das Konto konnte nicht angelegt werden. Prüf den Benutzernamen.';
  if (/Password should be at least/i.test(msg)) return 'Das Passwort ist zu kurz.';
  if (/should be different|same.*password/i.test(msg)) return 'Das neue Passwort muss sich vom alten unterscheiden.';
  if (/rate limit|only request this after|security purposes/i.test(msg)) return 'Gerade wurden zu viele E-Mails verschickt. Versuch es in ein paar Minuten noch einmal.';
  if (/Could not find the (table|function)|relation .* does not exist|PGRST20[25]/i.test(msg)) return 'Die Datenbank ist noch nicht eingerichtet (supabase/schema.sql fehlt). Siehe README.';
  if (/mime type|payload too large|exceeded the maximum/i.test(msg)) return 'Dieses Bild können wir nicht speichern. Versuch ein anderes Foto.';
  if (/not_admin/.test(msg)) return 'Das dürfen nur Admins.';
  if (/last_admin/.test(msg)) return 'Es muss mindestens einen Admin geben.';
  if (/already_reviewed/.test(msg)) return 'Diesen Vorschlag hat schon jemand geprüft.';
  if (/friendship_locked/.test(msg)) return 'Diese Freundschaft lässt sich so nicht ändern.';
  if (/too_many_suggestions/.test(msg)) return 'Du hast schon 20 offene Vorschläge. Warte, bis ein Admin sie geprüft hat.';
  if (/suggestion_too_long/.test(msg)) return 'Der Vorschlag ist zu lang.';
  if (/bahnfrei_checkins_valid/.test(msg)) return 'Diese Bewertung enthält ungültige Angaben. Lade die App neu und versuch es noch einmal.';
  if (/bahnfrei_push_endpoint/.test(msg)) return 'Mitteilungen werden von diesem Browser nicht unterstützt.';
  if (/no_position/.test(msg)) return 'Zu diesem Bad gibt es keinen Standort. Annehmen geht nicht – lehn den Vorschlag ab.';
  if (/Zeitüberschreitung|timeout|AbortError/i.test(msg)) return 'Der Server antwortet gerade nicht. Prüf deine Verbindung und versuch es noch einmal.';
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return 'Keine Verbindung. Prüf dein Internet und versuch es noch einmal.';
  return msg;
}

/** Fehler aus Supabase in eine verständliche Meldung (und bei Check-ins in einen Grund) übersetzen */
function fail(error: { message: string; details?: string | null } | null): void {
  if (!error) return;
  const code = REFUSALS.find((r) => error.message === r || error.message.includes(r));
  if (code) {
    const until = error.details && !isNaN(Date.parse(error.details)) ? Date.parse(error.details) : undefined;
    throw new ApiError(code, undefined, until);
  }
  throw new Error(translate(error.message));
}

function must<T>(res: { data: T; error: { message: string; details?: string | null } | null }): NonNullable<T> {
  fail(res.error);
  return res.data as NonNullable<T>;
}

function toStats(s: Row): BathDetail['stats'] {
  return {
    n: s.n ?? 0, overall: Number(s.overall ?? 0), clean: Number(s.clean ?? 0), temp: s.temp ?? null, crowd: s.crowd ?? null,
    opt: Object.fromEntries(Object.entries((s.opt ?? {}) as Record<string, unknown>).map(([k, v]) => [k, Number(v)])),
  };
}

function toBath(r: Row): Bath {
  return {
    id: r.id, name: r.name, type: r.type, lat: r.lat, lon: r.lng, city: r.city ?? '', region: r.region ?? '',
    countryCode: r.country_code ?? '', continent: r.continent ?? '', features: r.features ?? [], seasonal: !!r.seasonal,
    access: r.access ?? null, status: r.status ?? 'open',
  };
}

/** Nur was die App zeigt – ohne Fläche (geom), Mittelpunkt und OSM-Rohdaten */
const BATH_COLS = 'id,name,type,city,region,country_code,continent,lat,lng,features,seasonal,access,status';
const CHECKIN_COLS = `id, created_at, req, opt, act, meters, dur, note, feats, first_in_bath, baths:bahnfrei_baths(${BATH_COLS}), photos:bahnfrei_photos(id, path)`;

/** Signierte Bild-Adressen eine Weile wiederverwenden: spart Anfragen, und der Browser nimmt das Bild aus dem Cache */
const SIGN_TTL = 3600, SIGN_KEY = 'bahnfrei-signed';
const signed: Map<string, [string, number]> = (() => {
  try { return new Map(JSON.parse(localStorage.getItem(SIGN_KEY) ?? '[]')); } catch { return new Map(); }
})();
function signedGet(path: string) {
  const hit = signed.get(path);
  return hit && hit[1] > Date.now() + 5 * 60_000 ? hit[0] : undefined;
}
function signedPut(path: string, url: string) {
  signed.set(path, [url, Date.now() + SIGN_TTL * 1000]);
  const now = Date.now();
  for (const [k, v] of signed) if (v[1] < now || signed.size > 400) signed.delete(k); else break;
  try { localStorage.setItem(SIGN_KEY, JSON.stringify([...signed])); } catch { /* voll oder gesperrt: nur im Speicher */ }
}

function toCheckIn(r: Row): CheckIn {
  return {
    id: r.id, bath: toBath(r.baths), at: r.created_at, req: r.req, opt: r.opt ?? {}, act: r.act ?? [], meters: r.meters ?? 0,
    dur: r.dur ?? 0, note: r.note ?? '', feats: r.feats ?? [], firstInBath: !!r.first_in_bath,
    photos: (r.photos ?? []).map((p: Row) => ({ id: p.id, path: p.path })),
  };
}

export class SupabaseApi implements Api {
  private sb: LeanClient;
  private me: User | null = null;

  constructor(url: string, key: string) {
    this.sb = createLeanClient(url, key, { storageKey: 'bahnfrei-auth', fetch: timedFetch });
  }

  private uid(): string {
    if (!this.me) throw new ApiError('not_signed_in');
    return this.me.id;
  }

  private async loadMe(id: string, email: string): Promise<User | null> {
    // Profil und Einstellungen in einer Anfrage (1:1 über user_id)
    const p = await this.sb.from('bahnfrei_profiles')
      .select('id, username, s:bahnfrei_profile_settings(home_city, fav_type, notif, is_admin)').eq('id', id).maybeSingle();
    fail(p.error);
    if (!p.data) return (this.me = null); // Konto einer anderen App im selben Projekt
    const raw = (p.data as Row).s;
    const st: Row = (Array.isArray(raw) ? raw[0] : raw) ?? {};
    this.me = {
      id, email, username: p.data.username, homeCity: st.home_city ?? '', favType: (st.fav_type as BathType) ?? null,
      notif: { ...NOTIFY_DEFAULTS, ...(st.notif ?? {}) }, isAdmin: !!st.is_admin,
    };
    return this.me;
  }

  /** Signierte Adressen für private Fotos (eine Stunde gültig) */
  private async withUrls<T extends { photos: Photo[] }>(items: T[]): Promise<T[]> {
    const paths = [...new Set(items.flatMap((i) => i.photos.map((p) => p.path)))].filter((p) => !signedGet(p));
    if (paths.length) {
      const { data } = await this.sb.storage.from(BUCKET).createSignedUrls(paths, SIGN_TTL);
      for (const d of data ?? []) if (d.signedUrl) signedPut(d.path, d.signedUrl);
    }
    for (const i of items) for (const p of i.photos) p.url = signedGet(p.path);
    return items;
  }

  // ---------- Konto ----------

  async currentUser() {
    const { data } = await this.sb.auth.getSession();
    const u = data.session?.user;
    return u ? this.loadMe(u.id, u.email ?? '') : null;
  }

  async usernameAvailable(name: string) {
    return must(await this.sb.rpc('bahnfrei_username_available', { p_name: name })) as boolean;
  }

  async signUp(d: SignUpData) {
    if (!(await this.usernameAvailable(d.username))) throw new Error('Diesen Benutzernamen gibt es schon. Groß- und Kleinschreibung zählen nicht.');
    const { data, error } = await this.sb.auth.signUp({
      email: d.email,
      password: d.password,
      options: {
        // "app" sorgt dafür, dass nur Bahnfrei-Registrierungen ein Bahnfrei-Profil bekommen (geteiltes Projekt)
        data: { app: 'bahnfrei', username: d.username, tos_accepted: true },
        emailRedirectTo: location.origin + location.pathname,
      },
    });
    if (error) throw new Error(translate(error.message));
    if (!data.session || !data.user) return { user: null, needsConfirmation: true };
    return { user: await this.loadMe(data.user.id, data.user.email ?? ''), needsConfirmation: false };
  }

  async signIn(email: string, password: string) {
    const { data, error } = await this.sb.auth.signInWithPassword({ email, password });
    if (error) throw new Error(translate(error.message));
    const me = await this.loadMe(data.user.id, data.user.email ?? '');
    if (!me) {
      await this.sb.auth.signOut();
      throw new Error('Zu diesem Konto gibt es kein Bahnfrei-Profil. Leg bitte ein neues Konto an.');
    }
    return me;
  }

  async signOut() {
    await this.sb.auth.signOut();
    this.me = null;
  }

  async resetPassword(email: string) {
    const { error } = await this.sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    if (error) throw new Error(translate(error.message));
  }

  async setPassword(password: string) {
    const { data, error } = await this.sb.auth.updateUser({ password });
    if (error) throw new Error(translate(error.message));
    return (await this.loadMe(data.user.id, data.user.email ?? ''))!;
  }

  async updateUser(patch: Partial<Pick<User, 'homeCity' | 'favType' | 'notif'>>) {
    const id = this.uid();
    const next = { ...this.me!, ...patch };
    must(await this.sb.from('bahnfrei_profile_settings').update({ home_city: next.homeCity || null, fav_type: next.favType, notif: next.notif }).eq('user_id', id));
    return (this.me = next);
  }

  async deleteAccount() {
    const id = this.uid();
    // Erst die Bilddateien über die Speicher-Schnittstelle löschen, dann das Konto (löscht den Rest)
    const photos = (await this.sb.from('bahnfrei_photos').select('path').eq('user_id', id)).data ?? [];
    const paths = (photos as Row[]).map((p) => p.path as string);
    const covers = (await this.sb.storage.from(BUCKET).list(`${id}/covers`, { limit: 1000 })).data ?? [];
    paths.push(...covers.map((f) => `${id}/covers/${f.name}`));
    for (let i = 0; i < paths.length; i += 100) await this.sb.storage.from(BUCKET).remove(paths.slice(i, i + 100));
    must(await this.sb.rpc('bahnfrei_delete_account'));
    await this.sb.auth.signOut();
    this.me = null;
  }

  // ---------- Bäder ----------

  async bathsInBounds(b: Bounds) {
    // Neu (perf.sql): alle Bäder als kompakte Liste in einer Antwort
    const pins = this.noPins ? null : await this.sb.rpc('bahnfrei_pins', { w: b.west, s: b.south, e: b.east, n: b.north });
    if (pins?.error?.code === 'PGRST202') this.noPins = true;
    if (pins && !pins.error && Array.isArray(pins.data)) {
      return (pins.data as unknown[][]).map(([id, name, type, lat, lng, city, region, country_code, continent, features, seasonal, access, status]) =>
        toBath({ id, name, type, lat, lng, city, region, country_code, continent, features, seasonal, access, status }));
    }
    // Ältere Datenbank: höchstens 1000 Zeilen je Abfrage, seitenweise bis zu 3000 Bäder
    const rows: Row[] = [];
    for (let from = 0; from < 3000; from += 1000) {
      const page = must(await this.sb.rpc('bahnfrei_baths_in_bbox', { w: b.west, s: b.south, e: b.east, n: b.north }).select(BATH_COLS).range(from, from + 999)) as Row[];
      rows.push(...page);
      if (page.length < 1000) break;
    }
    return rows.map(toBath);
  }

  async bathOverview(b: Bounds, zoom: number, types: BathType[] = []): Promise<GridCell[]> {
    const c = (v: number, m: number) => Math.max(-m, Math.min(m, v));
    const args = { w: c(b.west, 180), s: c(b.south, 85), e: c(b.east, 180), n: c(b.north, 85), z: zoom, types: types.length ? types : null };
    let res = await this.sb.rpc('bahnfrei_bath_overview', { ...args, country_below: COUNTRY_BELOW_ZOOM, group_px: GROUP_PX });
    // Ältere Fassung der Funktion (ohne die beiden Stellschrauben) noch in der Datenbank: ohne sie fragen
    if (res.error?.code === 'PGRST202') res = await this.sb.rpc('bahnfrei_bath_overview', args);
    const rows = must(res) as Row[];
    return rows.map((r) => ({ lat: r.lat, lon: r.lng, n: r.cnt, country: r.country, bounds: [r.min_lng, r.min_lat, r.max_lng, r.max_lat] }));
  }

  async bathsByIds(ids: string[]) {
    if (!ids.length) return [];
    const rows = must(await this.sb.from('bahnfrei_baths').select(BATH_COLS).in('id', ids.slice(0, 500))) as Row[];
    return rows.map(toBath);
  }

  async bath(id: string): Promise<BathDetail | null> {
    const one = this.noDetail ? null : await this.sb.rpc('bahnfrei_bath_detail', { p_id: id });
    if (one?.error?.code === 'PGRST202') this.noDetail = true;
    if (one && !one.error) {
      const d = one.data as Row | null;
      if (!d?.b) return null;
      this.coverRows.set(id, d.cover ?? null);
      return { ...toBath(d.b), stats: toStats(d.stats ?? {}), friends: (d.friends ?? []) as PublicProfile[], shape: d.shape ?? null };
    }
    // Ältere Datenbank (perf.sql fehlt): einzeln fragen
    const [b, stats, shape, visits] = await Promise.all([
      this.sb.from('bahnfrei_baths').select(BATH_COLS).eq('id', id).maybeSingle(),
      this.sb.rpc('bahnfrei_bath_stats', { p_id: id }),
      this.sb.rpc('bahnfrei_bath_shape', { p_id: id }),
      // Zugriffsregeln: nur Check-ins von Freunden (und eigene) sind sichtbar
      this.me ? this.sb.from('bahnfrei_checkins').select('user_id, profiles:bahnfrei_profiles!bahnfrei_checkins_user_id_fkey(id, username)').eq('bath_id', id).neq('user_id', this.me.id).limit(200) : Promise.resolve({ data: [] as Row[] }),
    ]);
    fail(b.error);
    if (!b.data) return null;
    const s: Row = stats.data ?? {};
    const friends = new Map<string, PublicProfile>();
    for (const v of (visits.data ?? []) as Row[]) if (v.profiles) friends.set(v.user_id, { id: v.user_id, username: v.profiles.username });
    return {
      ...toBath(b.data),
      stats: toStats(s),
      friends: [...friends.values()],
      shape: (shape.data as GeoJSON.Geometry) ?? null,
    };
  }

  async searchBaths(q: string) {
    const s = q.trim().replace(/[%_,()*]/g, '');
    if (s.length < 2) return [];
    const rows = must(await this.sb.from('bahnfrei_baths').select(BATH_COLS).or(`name.ilike.%${s}%,city.ilike.%${s}%`).neq('status', 'closed').limit(30)) as Row[];
    return rows.map(toBath);
  }

  async nearby(pos: LatLon): Promise<NearbyBath[]> {
    const rows = must(await this.sb.rpc('bahnfrei_nearby_baths', { p_lat: pos.lat, p_lng: pos.lon })) as Row[];
    return rows.map((r) => ({ ...toBath(r.bath), distance: r.dist }));
  }

  async nearest(pos: LatLon): Promise<NearbyBath | null> {
    const rows = must(await this.sb.rpc('bahnfrei_nearest_bath', { p_lat: pos.lat, p_lng: pos.lon })) as Row[];
    return rows[0] ? { ...toBath(rows[0].bath), distance: rows[0].dist } : null;
  }

  // ---------- Check-ins ----------

  async myCheckIns() {
    const rows = must(await this.sb.from('bahnfrei_checkins').select(CHECKIN_COLS).eq('user_id', this.uid()).order('created_at', { ascending: false }).limit(5000)) as Row[];
    return this.withUrls(rows.map(toCheckIn));
  }

  async checkIn(bathId: string, pos: LatLon, accuracy: number, r: Rating) {
    this.uid();
    const row = must(await this.sb.rpc('bahnfrei_check_in', {
      p_bath_id: bathId, p_lat: pos.lat, p_lng: pos.lon, p_accuracy: accuracy, p_req: r.req, p_opt: r.opt, p_act: r.act,
      p_meters: r.meters || null, p_dur: r.dur || null, p_note: r.note || null, p_feats: r.feats,
    })) as Row;
    this.flushPush(); // Freunde, die das eingeschaltet haben
    return toCheckIn(must(await this.sb.from('bahnfrei_checkins').select(CHECKIN_COLS).eq('id', row.id).single()) as Row);
  }

  async updateCheckIn(id: string, r: Rating) {
    const row = must(await this.sb.from('bahnfrei_checkins')
      .update({ req: r.req, opt: r.opt, act: r.act, meters: r.meters || null, dur: r.dur || null, note: r.note || null, feats: r.feats })
      .eq('id', id).select(CHECKIN_COLS).single()) as Row;
    return (await this.withUrls([toCheckIn(row)]))[0];
  }

  async undoCheckIn(id: string) {
    const { error } = await this.sb.rpc('bahnfrei_undo_checkin', { p_id: id });
    if (error) throw new Error(/undo_window/.test(error.message) ? 'Zurücknehmen geht nur in den ersten 5 Minuten.' : translate(error.message));
  }

  async uploadPhoto(checkinId: string, photo: Blob) {
    const path = `${this.uid()}/${checkinId}/${crypto.randomUUID()}.jpg`;
    fail((await this.sb.storage.from(BUCKET).upload(path, photo, { contentType: 'image/jpeg' })).error);
    const { data, error } = await this.sb.from('bahnfrei_photos').insert({ checkin_id: checkinId, path, no_people_confirmed: true }).select('id').single();
    if (error) {
      await this.sb.storage.from(BUCKET).remove([path]);
      fail(error);
    }
    return { id: data!.id, path, url: await this.signedUrl(path) };
  }

  // ---------- Titelbild je Bad (alle sehen es, jeder kann es ändern) ----------

  private async signedUrl(path: string) {
    const hit = signedGet(path);
    if (hit) return hit;
    const { data } = await this.sb.storage.from(BUCKET).createSignedUrl(path, SIGN_TTL);
    if (data?.signedUrl) signedPut(path, data.signedUrl);
    return data?.signedUrl;
  }

  /** Titelbild-Zeilen, die bath() schon mitgeliefert hat (null = keins) */
  private coverRows = new Map<string, Row | null>();
  /** perf.sql noch nicht ausgeführt: gleich die alten Abfragen nehmen */
  private noPins = false;
  private noDetail = false;

  async bathCover(bathId: string): Promise<BathCover | null> {
    let data: Row | null | undefined = this.coverRows.get(bathId);
    this.coverRows.delete(bathId);
    if (data === undefined) {
      const r = await this.sb.from('bahnfrei_bath_covers')
        .select('path, user_id, updated_at, profiles:bahnfrei_profiles(username)').eq('bath_id', bathId).maybeSingle();
      data = r.data && { ...r.data, username: (r.data as Row).profiles?.username };
    }
    if (!data) return null;
    const url = await this.signedUrl(data.path);
    if (!url) return null;
    const mine = data.user_id === this.me?.id;
    return { url, by: mine ? null : data.username ?? null, mine, at: data.updated_at };
  }

  async setBathCover(bathId: string, image: Blob) {
    // Datei im eigenen Ordner, neuer Name bei jedem Wechsel (kein zwischengespeichertes altes Bild)
    const path = `${this.uid()}/covers/${bathId.replace(/[^a-zA-Z0-9]/g, '_')}-${Date.now()}.jpg`;
    fail((await this.sb.storage.from(BUCKET).upload(path, image, { contentType: 'image/jpeg' })).error);
    const { data: old, error } = await this.sb.rpc('bahnfrei_set_bath_cover', { p_bath: bathId, p_path: path });
    if (error) {
      await this.sb.storage.from(BUCKET).remove([path]);
      fail(error);
    }
    if (old) await this.sb.storage.from(BUCKET).remove([old as string]);
    const cover = await this.bathCover(bathId);
    if (!cover) throw new Error('Das Bild ist gespeichert, kann aber gerade nicht angezeigt werden.');
    return cover;
  }

  async removeBathCover(bathId: string) {
    const { data: old, error } = await this.sb.rpc('bahnfrei_remove_bath_cover', { p_bath: bathId });
    fail(error);
    if (old) await this.sb.storage.from(BUCKET).remove([old as string]);
  }

  async deletePhoto(photo: Photo) {
    await this.sb.storage.from(BUCKET).remove([photo.path]);
    must(await this.sb.from('bahnfrei_photos').delete().eq('id', photo.id));
  }

  async reportPhoto(photoId: string, reason: ReportReason) {
    const { error } = await this.sb.from('bahnfrei_photo_reports').insert({ photo_id: photoId, reason });
    if (error && !/duplicate key/i.test(error.message)) fail(error);
  }

  // ---------- Freunde ----------

  async friends(): Promise<Friends> {
    const id = this.uid();
    const rows = must(await this.sb.from('bahnfrei_friendships').select(
      'requester, addressee, status, a:bahnfrei_profiles!bahnfrei_friendships_requester_fkey(id, username), b:bahnfrei_profiles!bahnfrei_friendships_addressee_fkey(id, username)',
    )) as Row[];
    const out: Friends = { friends: [], incoming: [], outgoing: [] };
    for (const f of rows) {
      const other: PublicProfile = f.requester === id ? f.b : f.a;
      if (f.status === 'accepted') out.friends.push({ ...other, bathCount: 0 });
      else if (f.addressee === id) out.incoming.push(other);
      else out.outgoing.push(other);
    }
    if (out.friends.length) {
      // Bäder je Freund für die Rangliste (nur unter Freunden sichtbar)
      const cs = (await this.sb.from('bahnfrei_checkins').select('user_id, bath_id').in('user_id', out.friends.map((f) => f.id)).limit(20_000)).data ?? [];
      const per = new Map<string, Set<string>>();
      for (const c of cs as Row[]) (per.get(c.user_id) ?? per.set(c.user_id, new Set()).get(c.user_id)!).add(c.bath_id);
      for (const f of out.friends) f.bathCount = per.get(f.id)?.size ?? 0;
    }
    return out;
  }

  // ---------- Admin ----------

  async admins(): Promise<PublicProfile[]> {
    const rows = must(await this.sb.rpc('bahnfrei_admins')) as Row[];
    return rows.map((r) => ({ id: r.id, username: r.username }));
  }

  async setAdmin(userId: string, on: boolean) {
    must(await this.sb.rpc('bahnfrei_set_admin', { p_user: userId, p_on: on }));
    if (userId === this.me?.id && this.me) this.me = { ...this.me, isAdmin: on };
  }

  async pendingSuggestions(): Promise<Suggestion[]> {
    const rows = must(await this.sb.from('bahnfrei_suggestions')
      .select(`id, kind, bath_id, payload, created_at, profiles:bahnfrei_profiles(username), baths:bahnfrei_baths(${BATH_COLS})`)
      .eq('status', 'pending').order('created_at').limit(200)) as Row[];
    return rows.map((r) => ({
      id: r.id, kind: r.kind, payload: r.payload ?? {}, at: r.created_at, by: r.profiles?.username ?? '?',
      bath: r.baths ? toBath(r.baths) : null,
    }));
  }

  async reviewSuggestion(id: string, accept: boolean, changes: Record<string, unknown> = {}) {
    const { data, error } = await this.sb.rpc('bahnfrei_review_suggestion', { p_id: id, p_accept: accept, p_changes: changes });
    fail(error);
    return (data as string | null) ?? null;
  }

  async updateBath(id: string, patch: BathPatch) {
    const row: Row = { updated_at: new Date().toISOString() };
    if (patch.name !== undefined) row.name = patch.name.trim();
    if (patch.type !== undefined) row.type = patch.type;
    if (patch.city !== undefined) row.city = patch.city.trim() || null;
    if (patch.access !== undefined) row.access = patch.access.trim() || null;
    if (patch.seasonal !== undefined) row.seasonal = patch.seasonal;
    if (patch.status !== undefined) row.status = patch.status;
    const { data, error } = await this.sb.from('bahnfrei_baths').update(row).eq('id', id).select('id');
    fail(error);
    if (!data?.length) throw new Error('Das dürfen nur Admins.');
  }

  async searchUsers(q: string): Promise<PublicProfile[]> {
    const v = q.trim().replace(/[%_\\]/g, '');
    if (v.length < 2) return [];
    const rows = must(await this.sb.from('bahnfrei_profiles').select('id, username')
      .ilike('username', `${v}%`).neq('id', this.uid()).order('username').limit(15)) as Row[];
    return rows.map((r) => ({ id: r.id, username: r.username }));
  }

  async requestFriend(username: string): Promise<'sent' | 'accepted'> {
    const id = this.uid();
    const { data } = await this.sb.from('bahnfrei_profiles').select('id').ilike('username', username.trim().replace(/[%_\\]/g, '')).maybeSingle();
    if (!data || data.id === id) throw new Error(`Niemand heißt „${username}“.`);
    // Hat die Person schon gefragt? Dann einfach annehmen statt eine zweite Anfrage anzulegen.
    const { data: back } = await this.sb.from('bahnfrei_friendships').select('status').eq('requester', data.id).eq('addressee', id).maybeSingle();
    if (back) {
      if (back.status !== 'accepted') await this.respondFriend(data.id, true);
      return 'accepted';
    }
    const { error } = await this.sb.from('bahnfrei_friendships').insert({ requester: id, addressee: data.id });
    if (error && !/duplicate key/i.test(error.message)) fail(error);
    this.flushPush();
    return 'sent';
  }

  async respondFriend(userId: string, accept: boolean) {
    const id = this.uid();
    const q = this.sb.from('bahnfrei_friendships');
    must(accept
      ? await q.update({ status: 'accepted' }).eq('requester', userId).eq('addressee', id)
      : await q.delete().eq('requester', userId).eq('addressee', id));
    if (accept) this.flushPush();
  }

  async feed(): Promise<FeedItem[]> {
    const id = this.uid();
    const rows = must(await this.sb.from('bahnfrei_checkins')
      .select(`id, created_at, req, note, profiles:bahnfrei_profiles!bahnfrei_checkins_user_id_fkey(id, username), baths:bahnfrei_baths(${BATH_COLS}), photos:bahnfrei_photos(id, path), reactions:bahnfrei_reactions(emoji, user_id)`)
      .neq('user_id', id).order('created_at', { ascending: false }).limit(50)) as Row[];
    const items = rows.map((r): FeedItem => {
      const reactions: FeedItem['reactions'] = {};
      for (const x of (r.reactions ?? []) as Row[]) reactions[x.emoji as Reaction] = (reactions[x.emoji as Reaction] ?? 0) + 1;
      return {
        id: r.id, user: r.profiles, at: r.created_at, bath: toBath(r.baths), overall: r.req?.overall ?? 0, note: r.note ?? '',
        photos: (r.photos ?? []).map((p: Row) => ({ id: p.id, path: p.path })), reactions,
        mine: ((r.reactions ?? []) as Row[]).find((x) => x.user_id === id)?.emoji ?? null,
      };
    });
    return this.withUrls(items);
  }

  async react(checkinId: string, emoji: Reaction | null) {
    const id = this.uid();
    must(emoji
      ? await this.sb.from('bahnfrei_reactions').upsert({ checkin_id: checkinId, user_id: id, emoji })
      : await this.sb.from('bahnfrei_reactions').delete().eq('checkin_id', checkinId).eq('user_id', id));
  }

  // ---------- Merkliste, Vorschläge, Export ----------

  async bookmarks() {
    const rows = must(await this.sb.from('bahnfrei_bookmarks').select('bath_id').eq('user_id', this.uid())) as Row[];
    return rows.map((r) => r.bath_id as string);
  }

  async toggleBookmark(bathId: string) {
    const id = this.uid();
    const { data } = await this.sb.from('bahnfrei_bookmarks').select('bath_id').eq('user_id', id).eq('bath_id', bathId).maybeSingle();
    must(data
      ? await this.sb.from('bahnfrei_bookmarks').delete().eq('user_id', id).eq('bath_id', bathId)
      : await this.sb.from('bahnfrei_bookmarks').insert({ bath_id: bathId }));
    return !data;
  }

  async suggest(kind: SuggestionKind, bathId: string | null, payload: Record<string, unknown>) {
    this.uid();
    must(await this.sb.from('bahnfrei_suggestions').insert({ kind, bath_id: bathId, payload }));
    this.flushPush(); // Admins
  }

  async acceptedSuggestions() {
    const { count } = await this.sb.from('bahnfrei_suggestions').select('id', { count: 'exact', head: true }).eq('user_id', this.uid()).eq('status', 'accepted');
    return count ?? 0;
  }

  // ---------- Push-Mitteilungen (Edge Function „bahnfrei-push“, supabase/push.sql) ----------

  /** Öffentlicher Schlüssel ändert sich praktisch nie: einmal holen, dann vom Gerät (spart den Funktionsaufruf beim Start) */
  async pushKey(fresh = false) {
    const KEY = 'bahnfrei-vapid';
    const cached = fresh ? null : localStorage.getItem(KEY);
    if (cached) return cached;
    const { data, error } = await this.sb.functions.invoke('bahnfrei-push', { body: { action: 'key' } });
    if (error || !data?.publicKey) throw new Error('Mitteilungen sind noch nicht eingerichtet (Edge Function „bahnfrei-push“ fehlt).');
    try { localStorage.setItem(KEY, data.publicKey); } catch { /* egal */ }
    return data.publicKey as string;
  }

  async savePushSubscription(sub: PushSubscriptionJSON) {
    this.uid();
    must(await this.sb.from('bahnfrei_push_subscriptions').upsert(
      { endpoint: sub.endpoint, p256dh: sub.keys?.p256dh, auth: sub.keys?.auth },
      { onConflict: 'endpoint' },
    ));
  }

  async removePushSubscription(endpoint: string) {
    must(await this.sb.from('bahnfrei_push_subscriptions').delete().eq('endpoint', endpoint));
  }

  /** Fällige Mitteilungen verschicken lassen; bewusst ohne Warten und ohne Fehlermeldung */
  flushPush() {
    this.sb.functions.invoke('bahnfrei-push', { body: { action: 'flush' } }).catch(() => {});
  }

  async exportData() {
    const id = this.uid();
    const [checkins, bookmarks, friendships, photos, suggestions] = await Promise.all([
      this.sb.from('bahnfrei_checkins').select('*, baths:bahnfrei_baths(name, city, country_code)').eq('user_id', id),
      this.sb.from('bahnfrei_bookmarks').select('*').eq('user_id', id),
      this.sb.from('bahnfrei_friendships').select('*'),
      this.sb.from('bahnfrei_photos').select('*').eq('user_id', id),
      this.sb.from('bahnfrei_suggestions').select('*').eq('user_id', id),
    ]);
    return {
      benutzer: this.me, checkins: checkins.data, merkliste: bookmarks.data, freundschaften: friendships.data,
      fotos: photos.data, vorschlaege: suggestions.data, exportiert: new Date().toISOString(),
    };
  }
}
