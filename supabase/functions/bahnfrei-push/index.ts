// Bahnfrei – Push-Mitteilungen verschicken (Web Push, auf dem iPhone in der Home-Bildschirm-App).
//
// { action: 'key' }   → öffentlicher Schlüssel, mit dem sich ein Gerät anmeldet
// { action: 'flush' } → fällige Mitteilungen (pushed_at leer, send_after erreicht) an alle Geräte der Empfänger.
//                       Die App ruft das nach Aktionen auf, ein GitHub-Zeitplan alle 20 Minuten (für die
//                       Erinnerung 2 Stunden nach dem Check-in). Ohne Parameter, daher harmlos.
//
// Das Supabase-Projekt wird mit zela-2027 geteilt: Diese Funktion heißt „bahnfrei-push“, liest und schreibt
// nur bahnfrei_*-Tabellen und braucht keine Funktions-Secrets (die gälten fürs ganze Projekt).
// Die VAPID-Schlüssel werden aus dem Service-Schlüssel abgeleitet und bleiben gleich, solange dieser gleich bleibt.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import webpush from 'npm:web-push@3.6.7';
import { createECDH, createHmac } from 'node:crypto';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const APP_URL = (Deno.env.get('BAHNFREI_APP_URL') || 'https://derhuhn-05.github.io/schwimmbad/').replace(/\/?$/, '/');
const CONTACT = 'mailto:bahnfrei@users.noreply.github.com';

const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function vapidKeys() {
  const priv = createHmac('sha256', SERVICE_KEY).update('bahnfrei-vapid-v1').digest();
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(priv);
  return { publicKey: b64url(new Uint8Array(ecdh.getPublicKey())), privateKey: b64url(new Uint8Array(priv)) };
}
const VAPID = vapidKeys();
webpush.setVapidDetails(CONTACT, VAPID.publicKey, VAPID.privateKey);

type Note = { id: string; user_id: string; kind: string; data: Record<string, any> };

/** Titel und Text je Art. Ein Wortspiel nur im Erfolgsmoment, sonst sachlich (Markenregeln). */
const TEXT: Record<string, (d: Note['data']) => [string, string]> = {
  friend_request: (d) => ['Neue Freundschaftsanfrage', `${d.username} möchte mit dir befreundet sein.`],
  friend_accepted: (d) => ['Anfrage angenommen', `${d.username} und du seid jetzt befreundet.`],
  friend_checkin: (d) => [`${d.username} ist im Wasser`, `Eingecheckt im ${d.bath_name}.`],
  incomplete: (d) => ['Bewertung ergänzen?', `Wie waren Bahnen, Umkleiden und Pommes im ${d.bath_name}? Ein paar Tipps genügen.`],
  suggestion_accepted: (d) => ['Vorschlag übernommen', `Danke! Dein Vorschlag zu „${d.bath_name}“ ist jetzt für alle sichtbar.`],
  suggestion_rejected: (d) => ['Vorschlag nicht übernommen', `Deinen Vorschlag zu „${d.bath_name}“ haben wir nicht übernommen.`],
  review: (d) => ['Neuer Vorschlag zum Prüfen', `${d.bath_name || 'Ein Bad'} (von ${d.username})`],
  streak: (d) => ['Serie in Gefahr', `Deine Serie: ${d.weeks} ${d.weeks == 1 ? 'Woche' : 'Wochen'} – heute noch schwimmen, sonst reißt sie.`],
  weekly: (d) => ['Dein Wochenrückblick', `${d.count}× im Wasser, ${d.baths} ${d.baths == 1 ? 'Bad' : 'Bäder'}${d.meters ? `, ${(d.meters / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} km` : ''}.`],
  year: (d) => [`Dein Bahnfrei-Jahr ${d.year}`, `${d.count} Check-ins – schau dir dein Jahr an und teil es.`],
};

/** Wohin ein Tipp auf die Mitteilung führt (die App liest ?open=…) */
function target(n: Note) {
  if (n.kind.startsWith('friend_')) return `${APP_URL}?open=friends`;
  if (n.kind === 'review') return `${APP_URL}?open=admin`;
  if (n.kind === 'weekly') return `${APP_URL}?open=recap:week`;
  if (n.kind === 'year') return `${APP_URL}?open=recap:year`;
  if (n.kind === 'streak') return `${APP_URL}?open=map`;
  if (n.kind === 'incomplete') return `${APP_URL}?open=checkin:${n.data.checkin_id}`;
  if (n.data.bath_id) return `${APP_URL}?open=bath:${n.data.bath_id}`;
  return APP_URL;
}

async function flush() {
  // Serie/Rückblicke anlegen (fehlt die Funktion noch, einfach weiter)
  await db.rpc('bahnfrei_reminders').then(() => {}, () => {});
  const now = new Date().toISOString();
  // nur frische Mitteilungen; Erinnerungen werden erst nach send_after fällig
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { data: notes, error } = await db.from('bahnfrei_notifications').select('id, user_id, kind, data')
    .is('pushed_at', null).lte('send_after', now).gte('created_at', since).order('created_at').limit(200);
  if (error) throw error;
  if (!notes?.length) return { sent: 0 };
  // sofort als verschickt markieren, damit parallele Aufrufe nichts doppelt senden
  const ids = notes.map((n) => n.id);
  const { data: claimed } = await db.from('bahnfrei_notifications').update({ pushed_at: now }).in('id', ids).is('pushed_at', null).select('id');
  const mine = new Set((claimed ?? []).map((c) => c.id));
  let due = (notes as Note[]).filter((n) => mine.has(n.id));
  // Erinnerung nur, wenn die Bewertung immer noch nicht ergänzt ist
  const checks = await Promise.all(due.map(async (n) =>
    n.kind !== 'incomplete' || (await db.rpc('bahnfrei_checkin_incomplete', { p_id: n.data.checkin_id })).data === true));
  due = due.filter((_, i) => checks[i]);
  if (!due.length) return { sent: 0 };

  const users = [...new Set(due.map((n) => n.user_id))];
  const { data: subs } = await db.from('bahnfrei_push_subscriptions').select('id, user_id, endpoint, p256dh, auth').in('user_id', users);
  let sent = 0;
  const gone: string[] = [];
  await Promise.all(due.flatMap((n) =>
    (subs ?? []).filter((s) => s.user_id === n.user_id).map(async (s) => {
      const [title, body] = TEXT[n.kind]?.(n.data) ?? ['Bahnfrei', ''];
      const payload = JSON.stringify({ title, body, url: target(n), tag: `${n.kind}-${n.data.user_id ?? n.data.checkin_id ?? n.id}` });
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 24 * 3600 });
        sent++;
      } catch (err) {
        const code = (err as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) gone.push(s.id); // Gerät abgemeldet: Eintrag löschen
        else console.error('push', code, (err as Error).message);
      }
    })));
  if (gone.length) await db.from('bahnfrei_push_subscriptions').delete().in('id', gone);
  return { sent, removed: gone.length };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Nur POST' }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    if (body.action === 'key') return json({ publicKey: VAPID.publicKey });
    if (body.action === 'flush') return json(await flush());
    return json({ error: 'Unbekannte Aktion' }, 400);
  } catch (err) {
    console.error(err);
    return json({ error: (err as Error).message ?? 'Fehler' }, 500);
  }
});
