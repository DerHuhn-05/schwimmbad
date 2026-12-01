// Supabase-Backend. Schema und Regeln: supabase/schema.sql
// Das Projekt teilt sich Bahnfrei mit Zela-2027: Tabellen und Funktionen liegen im Schema `bahnfrei`,
// Fotos im Bucket `bahnfrei-photos`.
import { createClient } from "@supabase/supabase-js";
import { ApiError } from "./errors.js";

export const DB_SCHEMA = "bahnfrei";
export const PHOTO_BUCKET = "bahnfrei-photos";

const KNOWN = ["accuracy", "too_far", "cooldown", "same_bath", "missing_required", "not_signed_in", "undo_window", "edit_window"];

export function createSupabaseApi(url, key) {
  const sb = createClient(url, key, {
    db: { schema: DB_SCHEMA },
    auth: { persistSession: true, autoRefreshToken: true, storageKey: "bahnfrei-auth" },
  });
  let me = null; // { id, username, ...settings }

  const fail = (error) => {
    if (!error) return;
    const code = KNOWN.find((k) => error.message?.includes(k)) || (error.code === "23505" ? "username_taken" : "unknown");
    const until = error.details && !isNaN(Date.parse(error.details)) ? Date.parse(error.details) : undefined;
    throw new ApiError(code, error.message, { until });
  };
  const need = () => {
    if (!me) throw new ApiError("not_signed_in");
    return me.id;
  };

  const bath = (r) =>
    r && {
      id: r.id, name: r.name, type: r.type, city: r.city, region: r.region, country_code: r.country_code,
      continent: r.continent, lat: r.lat, lng: r.lng, features: r.features || [], seasonal: r.seasonal,
      access: r.access, status: r.status,
    };
  const CHECKIN_SELECT = "*, baths(*), photos(id, path, hidden)";
  async function withPhotoUrls(list) {
    const paths = list.flatMap((c) => c.photos.map((p) => p.path));
    if (!paths.length) return list;
    const { data } = await sb.storage.from(PHOTO_BUCKET).createSignedUrls(paths, 3600);
    const urls = Object.fromEntries((data || []).map((d) => [d.path, d.signedUrl]));
    for (const c of list) for (const p of c.photos) p.url = urls[p.path];
    return list;
  }
  const checkin = (r) => ({
    id: r.id, bath_id: r.bath_id, bath: bath(r.baths), ts: Date.parse(r.created_at), req: r.req, opt: r.opt || {},
    act: r.act || [], meters: r.meters || 0, dur: r.dur || 0, note: r.note || "", feats: r.feats || [],
    photos: (r.photos || []).map((p) => ({ id: p.id, path: p.path, hidden: p.hidden })),
    first_in_bath: r.first_in_bath, suspicious: r.suspicious,
  });

  async function loadMe(user) {
    if (!user) return (me = null);
    const [{ data: p }, { data: s }] = await Promise.all([
      sb.from("profiles").select("id, username, avatar_url").eq("id", user.id).single(),
      sb.from("profile_settings").select("*").eq("user_id", user.id).single(),
    ]);
    me = { ...(s || {}), ...(p || {}), id: user.id, email: user.email };
    return me;
  }

  return {
    mode: "supabase",

    async init() {
      const { data } = await sb.auth.getSession();
      return loadMe(data.session?.user);
    },
    async signUp({ username, email, password, ageConfirmed, tosAccepted }) {
      const { data: ok, error: e1 } = await sb.rpc("username_available", { p_name: username });
      fail(e1);
      if (!ok) throw new ApiError("username_taken");
      const { data, error } = await sb.auth.signUp({
        email, password,
        options: { data: { app: "bahnfrei", username, age_confirmed: !!ageConfirmed, tos_accepted: !!tosAccepted }, emailRedirectTo: location.origin + location.pathname },
      });
      if (error) throw new ApiError(error.message.includes("registered") ? "email_taken" : "signup_failed", error.message);
      if (!data.session) return { user: null, needsConfirmation: true };
      return { user: await loadMe(data.user), needsConfirmation: false };
    },
    async signIn({ email, password }) {
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw new ApiError("invalid_login", error.message);
      return loadMe(data.user);
    },
    async signOut() {
      await sb.auth.signOut();
      me = null;
    },
    async resetPassword(email) {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
      fail(error);
    },
    async updateProfile(patch) {
      const id = need();
      const { home_city, fav_type, notif } = patch;
      const { error } = await sb.from("profile_settings").update({ home_city, fav_type, notif }).eq("user_id", id);
      fail(error);
      Object.assign(me, patch);
      return me;
    },
    async deleteAccount() {
      need();
      const { error } = await sb.rpc("delete_account");
      fail(error);
      await sb.auth.signOut();
      me = null;
    },
    async clearDemo() {},

    async bathsInBBox([w, s, e, n]) {
      const { data, error } = await sb.rpc("baths_in_bbox", { w, s, e, n });
      fail(error);
      return data.map(bath);
    },
    async bathsByIds(ids) {
      if (!ids.length) return [];
      const { data, error } = await sb.from("baths").select("*").in("id", ids.slice(0, 500));
      fail(error);
      return data.map(bath);
    },
    async bath(id) {
      const [{ data: b, error }, { data: stats }, { data: shape }, friendsRes] = await Promise.all([
        sb.from("baths").select("*").eq("id", id).single(),
        sb.rpc("bath_stats", { p_id: id }),
        sb.rpc("bath_shape", { p_id: id }),
        me ? sb.from("checkins").select("user_id, profiles(username)").eq("bath_id", id).neq("user_id", me.id).limit(200) : { data: [] },
      ]);
      fail(error);
      const friends = [...new Map((friendsRes.data || []).map((r) => [r.user_id, { id: r.user_id, username: r.profiles?.username }])).values()];
      const st = stats && stats.n ? { n: stats.n, overall: +stats.overall, clean: +stats.clean, temp: stats.temp, crowd: stats.crowd, opt: Object.fromEntries(Object.entries(stats.opt || {}).map(([k, v]) => [k, +v])) } : { n: 0, opt: {} };
      return { ...bath(b), stats: st, friends, shape };
    },
    async searchBaths(q) {
      const s = q.trim().replace(/[%_,()]/g, "");
      if (s.length < 2) return [];
      const { data, error } = await sb.from("baths").select("*").or(`name.ilike.%${s}%,city.ilike.%${s}%`).limit(20);
      fail(error);
      return data.map(bath);
    },
    async nearby(loc) {
      const { data, error } = await sb.rpc("nearby_baths", { p_lat: loc.lat, p_lng: loc.lng });
      fail(error);
      return data.map((r) => ({ bath: bath(r.bath), dist: r.dist }));
    },
    async nearest(loc) {
      const { data, error } = await sb.rpc("nearest_bath", { p_lat: loc.lat, p_lng: loc.lng });
      fail(error);
      return data[0] && { bath: bath(data[0].bath), dist: data[0].dist };
    },

    async myCheckins() {
      const id = need();
      const { data, error } = await sb.from("checkins").select(CHECKIN_SELECT).eq("user_id", id).order("created_at", { ascending: false }).limit(5000);
      fail(error);
      return withPhotoUrls(data.map(checkin));
    },
    async checkIn({ bathId, loc, req, opt, act, meters, dur, note, feats }) {
      need();
      const { data, error } = await sb.rpc("check_in", {
        p_bath_id: bathId, p_lat: loc.lat, p_lng: loc.lng, p_accuracy: loc.acc, p_req: req,
        p_opt: opt || {}, p_act: act || [], p_meters: meters || null, p_dur: dur || null, p_note: note || null, p_feats: feats || [],
      });
      fail(error);
      const { data: row } = await sb.from("checkins").select(CHECKIN_SELECT).eq("id", data.id).single();
      return checkin(row);
    },
    async updateCheckin(id, patch) {
      const { opt, act, meters, dur, note, feats, req } = patch;
      const { data, error } = await sb.from("checkins").update({ opt, act, meters: meters || null, dur: dur || null, note, feats, req }).eq("id", id).select(CHECKIN_SELECT).single();
      fail(error);
      return (await withPhotoUrls([checkin(data)]))[0];
    },
    async undoCheckin(id) {
      const { error } = await sb.rpc("undo_checkin", { p_id: id });
      fail(error);
    },

    async uploadPhoto(checkinId, blob) {
      const uid = need();
      const path = `${uid}/${checkinId}/${crypto.randomUUID()}.jpg`;
      const up = await sb.storage.from(PHOTO_BUCKET).upload(path, blob, { contentType: "image/jpeg" });
      fail(up.error);
      const { data, error } = await sb.from("photos").insert({ checkin_id: checkinId, path, no_people_confirmed: true }).select().single();
      if (error) {
        await sb.storage.from(PHOTO_BUCKET).remove([path]);
        fail(error);
      }
      const { data: s } = await sb.storage.from(PHOTO_BUCKET).createSignedUrl(path, 3600);
      return { id: data.id, path, url: s?.signedUrl };
    },
    async deletePhoto(_checkinId, photoId) {
      const { data } = await sb.from("photos").select("path").eq("id", photoId).single();
      if (data) await sb.storage.from(PHOTO_BUCKET).remove([data.path]);
      const { error } = await sb.from("photos").delete().eq("id", photoId);
      fail(error);
    },
    async reportPhoto(photoId, reason) {
      const { error } = await sb.from("photo_reports").insert({ photo_id: photoId, reason });
      if (error && error.code !== "23505") fail(error);
    },

    async friends() {
      const id = need();
      const { data, error } = await sb.from("friendships").select("requester, addressee, status, a:profiles!friendships_requester_fkey(id, username), b:profiles!friendships_addressee_fkey(id, username)");
      fail(error);
      const friends = [], incoming = [], outgoing = [];
      for (const f of data) {
        const other = f.requester === id ? f.b : f.a;
        if (f.status === "accepted") friends.push(other);
        else if (f.addressee === id) incoming.push(other);
        else outgoing.push(other);
      }
      // Anzahl Bäder je Freund (für die Rangliste unter Freunden)
      if (friends.length) {
        const { data: cs } = await sb.from("checkins").select("user_id, bath_id").in("user_id", friends.map((f) => f.id)).limit(20000);
        const per = {};
        for (const c of cs || []) (per[c.user_id] ||= new Set()).add(c.bath_id);
        for (const f of friends) f.bathCount = per[f.id]?.size || 0;
      }
      return { friends, incoming, outgoing };
    },
    async requestFriend(username) {
      const id = need();
      const { data } = await sb.from("profiles").select("id").ilike("username", username.replace(/[%_]/g, "")).maybeSingle();
      if (!data || data.id === id) throw new ApiError("user_not_found");
      const { error } = await sb.from("friendships").insert({ requester: id, addressee: data.id });
      if (error && error.code !== "23505") fail(error);
    },
    async respondFriend(otherId, accept) {
      const id = need();
      const q = sb.from("friendships");
      const { error } = accept
        ? await q.update({ status: "accepted" }).eq("requester", otherId).eq("addressee", id)
        : await q.delete().eq("requester", otherId).eq("addressee", id);
      fail(error);
    },
    async feed() {
      const id = need();
      const { data, error } = await sb.from("checkins")
        .select("id, created_at, user_id, bath_id, req, note, profiles(id, username), baths(*), photos(id, path, hidden), reactions(emoji, user_id)")
        .neq("user_id", id).order("created_at", { ascending: false }).limit(50);
      fail(error);
      const items = data.map((r) => {
        const reactions = {};
        for (const x of r.reactions || []) reactions[x.emoji] = (reactions[x.emoji] || 0) + 1;
        return {
          id: r.id, user: r.profiles, ts: Date.parse(r.created_at), bath_id: r.bath_id, bath: bath(r.baths),
          overall: r.req?.overall, note: r.note, photos: (r.photos || []).map((p) => ({ id: p.id, path: p.path })),
          reactions, mine: (r.reactions || []).find((x) => x.user_id === id)?.emoji || null,
        };
      });
      return withPhotoUrls(items);
    },
    async react(checkinId, emoji) {
      need();
      const { error } = emoji
        ? await sb.from("reactions").upsert({ checkin_id: checkinId, user_id: me.id, emoji })
        : await sb.from("reactions").delete().eq("checkin_id", checkinId).eq("user_id", me.id);
      fail(error);
    },

    async bookmarks() {
      if (!me) return [];
      const { data, error } = await sb.from("bookmarks").select("bath_id");
      fail(error);
      return data.map((r) => r.bath_id);
    },
    async toggleBookmark(bathId) {
      need();
      const { data } = await sb.from("bookmarks").select("bath_id").eq("bath_id", bathId).maybeSingle();
      const { error } = data
        ? await sb.from("bookmarks").delete().eq("bath_id", bathId)
        : await sb.from("bookmarks").insert({ bath_id: bathId });
      fail(error);
      return !data;
    },
    async suggest({ bathId, kind, payload }) {
      need();
      const { error } = await sb.from("suggestions").insert({ bath_id: bathId || null, kind, payload: payload || {} });
      fail(error);
    },
    async acceptedSuggestions() {
      if (!me) return 0;
      const { count } = await sb.from("suggestions").select("id", { count: "exact", head: true }).eq("status", "accepted").eq("user_id", me.id);
      return count || 0;
    },

    async exportData() {
      need();
      const [{ data: checkins }, { data: bookmarks }, { data: friendships }, { data: photos }] = await Promise.all([
        sb.from("checkins").select("*, baths(name, city, country_code)").eq("user_id", me.id),
        sb.from("bookmarks").select("*"),
        sb.from("friendships").select("*"),
        sb.from("photos").select("*").eq("user_id", me.id),
      ]);
      return { benutzer: me, checkins, merkliste: bookmarks, freundschaften: friendships, fotos: photos };
    },
  };
}
