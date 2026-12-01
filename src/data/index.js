/**
 * Datenschicht. Mit VITE_SUPABASE_URL und VITE_SUPABASE_ANON_KEY spricht die App mit Supabase,
 * sonst läuft sie im Demo-Modus mit Beispieldaten im Browser. Beide Backends haben dieselbe Schnittstelle:
 *
 *   init, signUp, signIn, signOut, resetPassword, updateProfile, deleteAccount, clearDemo
 *   bathsInBBox, bathsByIds, bath, searchBaths, nearby, nearest
 *   myCheckins, checkIn, updateCheckin, undoCheckin
 *   uploadPhoto, deletePhoto, reportPhoto
 *   friends, requestFriend, respondFriend, feed, react
 *   bookmarks, toggleBookmark, suggest, acceptedSuggestions, exportData
 */
import { demoApi } from "./demo.js";
import { createSupabaseApi } from "./supabase.js";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const api = url && key ? createSupabaseApi(url, key) : demoApi;
export const isDemo = api.mode === "demo";
export { ApiError } from "./errors.js";
