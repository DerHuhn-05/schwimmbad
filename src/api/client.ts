// Schlanker Supabase-Client: Anmeldung (auth-js) und Datenbank (postgrest-js); Speicher und Edge Function direkt per fetch.
// Ohne Realtime, Storage-, Functions- und Iceberg-Pakete.
// Verhält sich wie createClient aus @supabase/supabase-js: apikey immer, Authorization = Sitzung oder Schlüssel.
import { AuthClient } from '@supabase/auth-js';
import { PostgrestClient } from '@supabase/postgrest-js';

type Fetch = typeof fetch;

export function createLeanClient(url: string, key: string, opts: { storageKey: string; fetch: Fetch }) {
  const base = url.replace(/\/+$/, '');
  const auth = new AuthClient({
    url: `${base}/auth/v1`, headers: { Authorization: `Bearer ${key}`, apikey: key }, storageKey: opts.storageKey,
    autoRefreshToken: true, persistSession: true, detectSessionInUrl: true, flowType: 'implicit', fetch: opts.fetch,
  });
  // Neue Schlüssel (sb_publishable_…) sind kein JWT: Edge Functions bekommen sie nicht als Bearer
  const authed = (keyAsBearer: boolean): Fetch => async (input, init) => {
    // Ohne Netz gar nicht erst versuchen (sonst wartet getSession auf die Token-Erneuerung)
    if (navigator.onLine === false) throw offlineError();
    const token = (await auth.getSession()).data.session?.access_token;
    const h = new Headers(init?.headers);
    if (!h.has('apikey')) h.set('apikey', key);
    const bearer = token ?? (keyAsBearer ? key : null);
    if (!h.has('Authorization') && bearer) h.set('Authorization', `Bearer ${bearer}`);
    return opts.fetch(input, { ...init, headers: h });
  };
  const f = authed(true), fnFetch = authed(!key.startsWith('sb_'));
  const rest = new PostgrestClient(`${base}/rest/v1`, { fetch: f });
  return {
    auth,
    from: rest.from.bind(rest),
    rpc: rest.rpc.bind(rest),
    storage: { from: (bucket: string) => bucketApi(`${base}/storage/v1`, bucket, f) },
    functions: {
      async invoke(name: string, { body }: { body: unknown }): Promise<{ data: any; error: Error | null }> {
        try {
          const r = await fnFetch(`${base}/functions/v1/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
          const data = await r.json().catch(() => null);
          return r.ok ? { data, error: null } : { data: null, error: new Error(data?.error ?? `HTTP ${r.status}`) };
        } catch (e) {
          return { data: null, error: e as Error };
        }
      },
    },
  };
}
/** Als AbortError, damit postgrest-js nicht mehrfach wiederholt */
export function offlineError(msg = 'Keine Verbindung (offline)') {
  const e = new Error(msg);
  e.name = 'AbortError';
  return e;
}

type Res<T> = Promise<{ data: T | null; error: Error | null }>;

/** Die fünf Speicher-Aufrufe der App, wie in @supabase/storage-js */
function bucketApi(url: string, bucket: string, f: Fetch) {
  const call = async <T>(path: string, init: RequestInit): Res<T> => {
    try {
      const r = await f(`${url}${path}`, init);
      const data = await r.json().catch(() => null);
      if (!r.ok) return { data: null, error: new Error(data?.message ?? data?.error ?? `HTTP ${r.status}`) };
      return { data, error: null };
    } catch (e) {
      return { data: null, error: e as Error };
    }
  };
  const json = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const abs = (u: string) => encodeURI(`${url}${u}`);
  return {
    upload: (path: string, body: Blob, o: { contentType: string }) =>
      call(`/object/${bucket}/${path}`, { method: 'POST', body, headers: { 'content-type': o.contentType, 'cache-control': 'max-age=3600', 'x-upsert': 'false' } }),
    remove: (paths: string[]) => call(`/object/${bucket}`, json('DELETE', { prefixes: paths })),
    list: (prefix: string, o: { limit: number }) =>
      call<{ name: string }[]>(`/object/list/${bucket}`, json('POST', { prefix, limit: o.limit, offset: 0, sortBy: { column: 'name', order: 'asc' } })),
    async createSignedUrl(path: string, expiresIn: number): Res<{ signedUrl: string }> {
      const r = await call<{ signedURL: string }>(`/object/sign/${bucket}/${path}`, json('POST', { expiresIn }));
      return r.data?.signedURL ? { data: { signedUrl: abs(r.data.signedURL) }, error: null } : { data: null, error: r.error };
    },
    async createSignedUrls(paths: string[], expiresIn: number): Res<{ path: string; signedUrl: string | null }[]> {
      const r = await call<{ path: string; signedURL: string | null }[]>(`/object/sign/${bucket}`, json('POST', { expiresIn, paths }));
      return { data: r.data?.map((d) => ({ path: d.path, signedUrl: d.signedURL ? abs(d.signedURL) : null })) ?? null, error: r.error };
    },
  };
}

export type LeanClient = ReturnType<typeof createLeanClient>;
