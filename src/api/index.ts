import { SupabaseApi } from './supabase';
import type { Api } from './types';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** Ohne Zugangsdaten gibt es kein Backend; die App zeigt dann einen Hinweis statt sich anzumelden (siehe main.tsx). */
export const configured = !!(url && key);
export const api: Api = new SupabaseApi(url || 'https://nicht-eingerichtet.invalid', key || 'none');
export * from './types';
