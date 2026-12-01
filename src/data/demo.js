// Demo-Backend: dieselbe Schnittstelle wie supabase.js, Daten nur im Browser (localStorage).
import { storage, now, HOUR } from "../lib/util.js";
import { RULES } from "../lib/constants.js";
import { edgeDist, dist } from "../lib/geo.js";
import { precheck } from "../lib/rules.js";
import { ApiError } from "./errors.js";
import { DEMO_BATHS, DEMO_FRIENDS, seedCheckins, seedFeed } from "./seed.js";

const KEY = "bahnfrei.demo.v1";
const BY = Object.fromEntries(DEMO_BATHS.map((b) => [b.id, b]));

function hash(s) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0) / 4294967296;
}

function fresh() {
  return {
    user: null,
    checkins: seedCheckins(),
    bookmarks: ["bondi", "gaensehaeufel", "montjuic"],
    friends: DEMO_FRIENDS.map((f) => f.id),
    incoming: [{ id: "tom", username: "tom" }],
    outgoing: [],
    reactions: {},
    suggestions: 0,
    hiddenPhotos: [],
  };
}
let D = storage.get(KEY) || fresh();
const save = () => {
  if (!storage.set(KEY, D)) throw new ApiError("storage_full", "Der Speicher im Browser ist voll. Entferne Fotos oder leere die Beispieldaten.");
};
const withBath = (c) => ({ ...c, bath: BY[c.bath_id] });

function community(b) {
  const h = hash(b.id), h2 = hash(b.id + "x");
  return {
    n: 12 + Math.round(h * 240),
    overall: 3.4 + h * 1.5,
    clean: 3.1 + h2 * 1.7,
    temp: ["frisch", "angenehm", "angenehm", "warm"][Math.floor(h2 * 4)],
    crowd: ["entspannt", "voll", "entspannt", "leer"][Math.floor(h * 4)],
    opt: {
      "Bahnen zum Schwimmen": 3 + h2 * 2,
      "Umkleiden & Duschen": 2.9 + h * 1.8,
      "Preis-Leistung": 3 + h2 * 1.6,
      "Gastronomie / Kiosk": 2.8 + hash(b.id + "p") * 2.1,
    },
  };
}

export const demoApi = {
  mode: "demo",

  async init() {
    return D.user;
  },
  async signUp({ username }) {
    if (["lena", "jonas", "mira", "tom"].includes(username.toLowerCase())) throw new ApiError("username_taken");
    D.user = { id: "me", username, home_city: "Köln", fav_type: "hallen", notif: { req: true, friend: false, badge: true, incomplete: true, season: true, mail: true } };
    save();
    return { user: D.user, needsConfirmation: false };
  },
  async signIn() {
    if (!D.user) throw new ApiError("invalid_login", "Im Demo-Modus legst du einfach ein neues Konto an.");
    return D.user;
  },
  async signOut() {
    D.user = null;
    save();
  },
  async resetPassword() {},
  async updateProfile(patch) {
    Object.assign(D.user, patch);
    save();
    return D.user;
  },
  async deleteAccount() {
    storage.remove(KEY);
    D = fresh();
    D.checkins = [];
    D.bookmarks = [];
    save();
  },
  async clearDemo() {
    D.checkins = [];
    save();
  },

  async bathsInBBox() {
    return DEMO_BATHS;
  },
  async bathsByIds(ids) {
    return ids.map((id) => BY[id]).filter(Boolean);
  },
  async bath(id) {
    const b = BY[id];
    if (!b) return null;
    const friends = DEMO_FRIENDS.filter((f) => D.friends.includes(f.id) && f.visited.includes(id)).map((f) => ({ id: f.id, username: f.username }));
    return { ...b, stats: community(b), friends };
  },
  async searchBaths(q) {
    const s = q.trim().toLowerCase();
    return DEMO_BATHS.filter((b) => (b.name + " " + b.city).toLowerCase().includes(s)).slice(0, 20);
  },
  async nearby(loc) {
    return DEMO_BATHS.map((b) => ({ bath: b, dist: edgeDist(b, loc) }))
      .filter((x) => x.dist <= RULES.radius)
      .sort((a, b) => a.dist - b.dist);
  },
  async nearest(loc) {
    return DEMO_BATHS.filter((b) => b.type !== "hotel").map((b) => ({ bath: b, dist: edgeDist(b, loc) })).sort((a, b) => a.dist - b.dist)[0];
  },

  async myCheckins() {
    return D.checkins.map(withBath).sort((a, b) => b.ts - a.ts);
  },
  async checkIn({ bathId, loc, req, ...rest }) {
    const b = BY[bathId];
    if (!b) throw new ApiError("unknown");
    if (!req || !req.overall || !req.clean || !req.temp || !req.crowd) throw new ApiError("missing_required");
    const pre = precheck({ checkins: D.checkins, bathId, loc });
    if (pre) throw new ApiError(pre.code, null, { until: pre.until });
    if (edgeDist(b, loc) > RULES.radius) throw new ApiError("too_far");
    // Unplausible Sprünge (schneller als ein Flugzeug) nur markieren, nicht blockieren.
    const prev = D.checkins.reduce((m, c) => (!m || c.ts > m.ts ? c : m), null);
    const suspicious = prev ? dist(BY[prev.bath_id], b) / Math.max(1, (now() - prev.ts) / HOUR) > 900_000 : false;
    const c = {
      id: "c-" + now(),
      bath_id: bathId,
      ts: now(),
      req,
      opt: rest.opt || {},
      act: rest.act || [],
      meters: rest.meters || 0,
      dur: rest.dur || 0,
      note: rest.note || "",
      feats: rest.feats || [],
      photos: [],
      first_in_bath: bathId === "bondi" && !D.checkins.some((x) => x.bath_id === "bondi"),
      suspicious,
    };
    D.checkins.push(c);
    save();
    return withBath(c);
  },
  async updateCheckin(id, patch) {
    const c = D.checkins.find((x) => x.id === id);
    if (!c) throw new ApiError("unknown");
    if (now() - c.ts > RULES.edit) throw new ApiError("edit_window");
    const { bath_id, ts, ...rest } = patch;
    Object.assign(c, rest);
    save();
    return withBath(c);
  },
  async undoCheckin(id) {
    const c = D.checkins.find((x) => x.id === id);
    if (!c || now() - c.ts > RULES.undo) throw new ApiError("undo_window");
    D.checkins = D.checkins.filter((x) => x.id !== id);
    save();
  },

  /** Demo: Fotos als Data-URL im Check-in (in Supabase: privater Storage-Bucket). */
  async uploadPhoto(checkinId, blob) {
    const url = await new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = rej;
      r.readAsDataURL(blob);
    });
    const c = D.checkins.find((x) => x.id === checkinId);
    const p = { id: "p-" + now(), path: url, url };
    c.photos.push(p);
    save();
    return p;
  },
  async deletePhoto(checkinId, photoId) {
    const c = D.checkins.find((x) => x.id === checkinId);
    c.photos = c.photos.filter((p) => p.id !== photoId);
    save();
  },
  async reportPhoto(photoId, reason) {
    if (reason === "person" || reason === "kind") D.hiddenPhotos.push(photoId);
    save();
  },

  async friends() {
    const all = DEMO_FRIENDS.filter((f) => D.friends.includes(f.id));
    return { friends: all, incoming: D.incoming, outgoing: D.outgoing };
  },
  async requestFriend(username) {
    if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(username)) throw new ApiError("user_not_found");
    D.outgoing.push({ id: username.toLowerCase(), username });
    save();
  },
  async respondFriend(id, accept) {
    const r = D.incoming.find((x) => x.id === id);
    D.incoming = D.incoming.filter((x) => x.id !== id);
    if (accept && r) {
      DEMO_FRIENDS.push({ id: r.id, username: r.username, bathCount: 4, visited: [] });
      D.friends.push(r.id);
    }
    save();
  },
  async feed() {
    return seedFeed()
      .filter((f) => D.friends.includes(f.user.id))
      .map((f) => {
        const mine = D.reactions[f.id] || null;
        const reactions = {};
        for (const e of ["🌊", "🥶", "👏"]) reactions[e] = Math.floor(hash(f.id + e) * 6) + (mine === e ? 1 : 0);
        return { ...f, bath: BY[f.bath_id], reactions, mine };
      });
  },
  async react(checkinId, emoji) {
    D.reactions[checkinId] = emoji;
    save();
  },

  async bookmarks() {
    return [...D.bookmarks];
  },
  async toggleBookmark(bathId) {
    const i = D.bookmarks.indexOf(bathId);
    i < 0 ? D.bookmarks.push(bathId) : D.bookmarks.splice(i, 1);
    save();
    return i < 0;
  },
  async suggest() {
    D.suggestions++;
    save();
  },
  async acceptedSuggestions() {
    return 0;
  },

  async exportData() {
    return { benutzer: D.user, checkins: D.checkins.map((c) => ({ ...c, bad: BY[c.bath_id]?.name, photos: c.photos.length })), merkliste: D.bookmarks };
  },
};
