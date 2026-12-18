// Offline: Gerätespeicher (IndexedDB) für Konto, Sammlung, gesehene Bäder und wartende Check-ins.
// Fällt IndexedDB aus (privater Modus), arbeitet die App einfach ohne Offline-Gedächtnis.
const DB = 'bahnfrei-offline', ST = 'kv';
let dbp: Promise<IDBDatabase> | null = null;

function db() {
  return (dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(ST);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
}

function req<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T | undefined> {
  return db().then((d) => new Promise<T | undefined>((res, rej) => {
    const q = f(d.transaction(ST, mode).objectStore(ST));
    q.onsuccess = () => res(q.result as T);
    q.onerror = () => rej(q.error);
  })).catch(() => undefined);
}

export const idbGet = <T>(k: string) => req<T>('readonly', (s) => s.get(k));
export const idbPut = (k: string, v: unknown) => req('readwrite', (s) => s.put(v, k)).then(() => {});
export const idbClear = () => req('readwrite', (s) => s.clear()).then(() => {});

// ---------- Netzstatus ----------
// Ohne Netz meldet der Browser offline; im Freibad mit schwachem Netz merken wir uns Ausfälle 30 Sekunden lang,
// damit nicht jede Anfrage erst in die Zeitüberschreitung läuft.
let downUntil = 0;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export const isOffline = () => (typeof navigator !== 'undefined' && navigator.onLine === false) || Date.now() < downUntil;
export function markDown() {
  const was = isOffline();
  downUntil = Date.now() + 30_000;
  if (!was) emit();
}
export function markUp() {
  if (downUntil) {
    downUntil = 0;
    emit();
  }
}
/** Bei Netzwechsel und wenn sich die Zahl wartender Check-ins ändert */
export function onNet(f: () => void) {
  subs.add(f);
  return () => void subs.delete(f);
}
export const netChanged = emit;
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => ((downUntil = 0), emit()));
  window.addEventListener('offline', emit);
}

export const NET_RE = /Failed to fetch|NetworkError|Load failed|Keine Verbindung|Zeitüberschreitung|antwortet gerade nicht|AuthRetryableFetchError/i;
export const isNetError = (e: unknown) => NET_RE.test(String((e as Error)?.message ?? e)) || (e as Error)?.name === 'AuthRetryableFetchError';
