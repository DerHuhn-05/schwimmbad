// Zahlen und Zeiten im deutschen Format: „1,2 km“, „2.450 m“.
export const nf = (n: number, d = 0) => n.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });

export const fmtDist = (m: number) =>
  m < 1000 ? `${nf(Math.round(m / 10) * 10)} m` : m < 100_000 ? `${nf(m / 1000, 1)} km` : `${nf(m / 1000)} km`;

export const fmtDate = (iso: string | number) =>
  new Date(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' });

export const fmtTime = (iso: string | number) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

export function fmtCountdown(msLeft: number) {
  const s = Math.max(0, Math.ceil(msLeft / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function ago(iso: string, now = Date.now()) {
  const d = now - Date.parse(iso);
  if (d < 3_600_000) return `vor ${Math.max(1, Math.round(d / 60_000))} Min.`;
  if (d < 86_400_000) return `vor ${Math.round(d / 3_600_000)} Std.`;
  if (d < 7 * 86_400_000) {
    const n = Math.round(d / 86_400_000);
    return `vor ${n} ${n === 1 ? 'Tag' : 'Tagen'}`;
  }
  return fmtDate(iso);
}

/** Ländername aus dem ISO-Code, z. B. "DE" → "Deutschland". */
export function countryName(code: string | null | undefined, lang = 'de') {
  if (!code) return '';
  try {
    return new Intl.DisplayNames([lang], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

export const plural = (n: number, one: string, many: string) => `${nf(n)} ${n === 1 ? one : many}`;
