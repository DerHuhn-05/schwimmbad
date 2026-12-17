/**
 * Doppelte Bäder (unter 10 m, gleicher Name und Typ) anzeigen und zusammenlegen.
 * Die Regeln stehen in supabase/dedupe-baths.sql; dieses Skript ruft nur die Funktionen auf.
 *   node scripts/dedupe-baths.mjs            # anzeigen und zusammenlegen
 *   node scripts/dedupe-baths.mjs --dry-run  # nur anzeigen
 */
const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('SUPABASE_URL und SUPABASE_SERVICE_ROLE_KEY fehlen.');
  process.exit(1);
}
const headers = { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}), 'Content-Type': 'application/json' };

async function rpc(name) {
  const res = await fetch(`${url}/rest/v1/rpc/${name}`, { method: 'POST', headers, body: '{}' });
  const text = await res.text();
  if (res.status === 404 || /PGRST202|Could not find the function/.test(text)) {
    console.log(`::warning title=Doppelte Bäder::Funktion ${name} fehlt – supabase/dedupe-baths.sql einmal im SQL-Editor ausführen.`);
    process.exit(0);
  }
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status} ${text.slice(0, 400)}`);
  return JSON.parse(text);
}

const dups = await rpc('bahnfrei_duplicate_baths');
const byCountry = dups.reduce((m, d) => ((m[d.country_code ?? '?'] = (m[d.country_code ?? '?'] ?? 0) + 1), m), {});
console.log(`${dups.length} doppelte Bäder gefunden`, byCountry);
for (const d of dups.slice(0, 60)) console.log(`  ${d.country_code ?? '??'}  ${d.name} (${d.type})  ${d.dup_id} → ${d.keep_id}  ${d.dist_m.toFixed(1)} m`);
if (dups.length > 60) console.log(`  … und ${dups.length - 60} weitere`);
if (process.argv.includes('--dry-run') || !dups.length) process.exit(0);
const n = await rpc('bahnfrei_merge_duplicate_baths');
console.log(`${n} Bäder zusammengelegt (Check-ins, Merkliste, Vorschläge und Titelbilder übernommen).`);
