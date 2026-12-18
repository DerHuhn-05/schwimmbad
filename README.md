# Bahnfrei

Web-App (PWA) fürs iPhone: Schwimmbäder sammeln per GPS-Check-in, kurz bewerten, Bäder, Städte, Länder und Badges sammeln, Freunde mit privaten Profilen. Ohne App Store – Safari → Teilen → „Zum Home-Bildschirm“.
Gebaut nach dem „Schwimmbad-Check-in-App – Inhalts- & Funktionskonzept“ und dem Design System „Bahnfrei“. Aufbau wie Tresenschicht.

**Stack:** React 18 + TypeScript · Vite · MapLibre GL (Kacheln: OpenFreeMap) · Supabase (Postgres + PostGIS, Auth, Storage)

## Einrichten

Die Datenbank liegt im **selben Supabase-Projekt wie zela-2027**, aber getrennt – **nicht** im Projekt von Tresenschicht/popstop (dort entfernt `supabase/remove-bahnfrei.sql` alles von Bahnfrei, siehe „Aus einem falschen Projekt entfernen“). Getrennt heißt: Alles von Bahnfrei beginnt mit `bahnfrei_`, siehe unten. Eine Schema-Freigabe im Dashboard ist nicht nötig. Reihenfolge:

1. **Aufräumen:** Supabase → SQL Editor → Inhalt von `supabase/reset-bahnfrei.sql` → Run. Entfernt nur frühere Bahnfrei-Stände (auch das alte Schema `bahnfrei`), nicht zela-2027 oder popstop. Bei einem ganz neuen Projekt schadet es nicht.
2. **Datenbank anlegen:** neue Query → Inhalt von `supabase/schema.sql` → Run. Nicht `supabase db push` benutzen – die Migrationshistorie gehört der GitHub-Verbindung von zela-2027.
3. **Anmeldung einstellen:** *Authentication › Sign In / Providers*: E-Mail aktiv. *Authentication › URL Configuration*: `https://derhuhn-05.github.io/schwimmbad/` als Redirect URL ergänzen (vorhandene Einträge stehen lassen, gilt fürs ganze Projekt).
4. **GitHub-Secrets** (Repo → Settings → Secrets and variables → Actions):
   - `VITE_SUPABASE_URL` – Project URL
   - `VITE_SUPABASE_ANON_KEY` – öffentlicher Schlüssel (anon bzw. publishable)
   - `SUPABASE_SERVICE_ROLE_KEY` – nur für den Bäder-Import; gilt fürs ganze Projekt, nie in die App
5. **GitHub Pages:** Repo → Settings → Pages → Source: **GitHub Actions**.
6. **Veröffentlichen:** Actions → „Web-App veröffentlichen“ → Run workflow. Ohne die Secrets bricht der Workflow mit einer klaren Meldung ab.
7. **Bäder importieren:** Actions → „Bäder importieren“ → Run workflow. Zum Testen nur `europe/germany=DE` eintragen. Danach läuft der Import am 2. jedes Monats von selbst.

**Nachrüsten** (bestehende Installation): Diese Dateien je einmal im SQL Editor ausführen, in dieser Reihenfolge. In einer frischen `schema.sql` ist alles schon enthalten, und jede Datei kann gefahrlos mehrfach laufen.

1. `supabase/map-overview.sql`: Kartenübersicht beim Herauszoomen
2. `supabase/admin.sql`: Admin-Bereich (Admins ernennen, Vorschläge annehmen und übernehmen)
3. `supabase/bath-covers.sql`: Titelbilder der Bäder (für alle sichtbar, jeder kann sie ändern)
4. `supabase/dedupe-baths.sql`: doppelte Bäder unter 10 m mit gleichem Namen und Typ zusammenlegen. Danach räumt jeder Import automatisch auf; von Hand über die Aktion „Doppelte Bäder zusammenlegen“.
5. `supabase/hardening.sql`: Absicherung (Freundschaften nicht umschreibbar, nur gültige Bewertungen, Vorschläge begrenzt, Admins können Bäder nicht löschen, nur JPEG bis 5 MB, Push nur an echte Push-Dienste). Am Ende zeigt sie eine Kontrollzeile, in der alles `true` sein sollte.
6. `supabase/perf.sql`: weniger Anfragen und Daten (Kartenausschnitt und Bad-Seite in je einer kompakten Antwort). Ohne die Datei fällt die App auf die alten Abfragen zurück.
7. `supabase/streak-offline.sql`: Offline-Check-ins werden mit ihrer echten Uhrzeit nachgereicht (bis 3 Tage), dazu „Serie in Gefahr“ am Sonntag sowie Wochen- und Jahresrückblick als Mitteilung (ab 2027). Ohne die Datei zählen nachgereichte Check-ins ab dem Zeitpunkt des Nachreichens. Danach die Edge Function `bahnfrei-push` neu bereitstellen.

8. **Ersten Admin festlegen** (danach ernennt ein Admin weitere direkt in der App unter Profil › Admin-Bereich): `update bahnfrei_profile_settings set is_admin = true where user_id = (select id from bahnfrei_profiles where username = 'deinname');`

### Aus einem falschen Projekt entfernen

Wurde Bahnfrei versehentlich in einem anderen Supabase-Projekt eingerichtet (z. B. bei Tresenschicht), dort:

1. **Storage** → Bucket `bahnfrei-photos` → „…“ → *Empty bucket*, dann *Delete bucket* (falls vorhanden).
2. **SQL Editor** → Inhalt von `supabase/remove-bahnfrei.sql` → Run. Entfernt die über Bahnfrei registrierten Konten (samt dem, was andere Apps per Trigger dafür angelegt haben), alle `bahnfrei_*`-Tabellen und -Funktionen, den Anmelde-Trigger und die Speicher-Regeln. Die letzte Zeile muss überall `0` bzw. `false` zeigen.
3. **Edge Functions** → `bahnfrei-push` löschen, falls vorhanden – **nicht** `push` oder `pub-review`, die gehören Tresenschicht.
4. **Authentication › URL Configuration** → die Redirect URL `https://derhuhn-05.github.io/schwimmbad/` entfernen.

`supabase/tests/run.sh` prüft das gegen das Schema von Tresenschicht: nur Bahnfrei verschwindet, Tresenschicht bleibt unverändert.

### Push-Mitteilungen einrichten

1. SQL Editor → Inhalt von `supabase/push.sql` → Run (einmal; kann gefahrlos wiederholt werden).
2. Funktion veröffentlichen – **im Dashboard:** Edge Functions → Deploy a new function → Via Editor, Name `bahnfrei-push`, Inhalt von `supabase/functions/bahnfrei-push/index.ts` einfügen → Deploy; danach in den Einstellungen der Funktion „Verify JWT“ ausschalten. Bei Änderungen am Code dort neu einfügen.
   **Oder per GitHub:** Secret `SUPABASE_ACCESS_TOKEN` (supabase.com/dashboard/account/tokens) anlegen, dann Actions → „Supabase-Funktion veröffentlichen“ → Run workflow.
3. Nicht `api` nennen – den Namen nutzt zela-2027. Funktions-Secrets sind nicht nötig.
4. In der App: Profil → „Mitteilungen auf diesem Gerät“ einschalten. Auf dem iPhone geht das nur in der Home-Bildschirm-App (Safari → Teilen → „Zum Home-Bildschirm“, ab iOS 16.4).

Mitteilungen: Freundschaftsanfrage und -annahme, Freund hat eingecheckt (Standard aus), Erinnerung „Bewertung ergänzen“ 2 Stunden nach dem Check-in (nur wenn noch nichts ergänzt ist), Rückmeldung zu eigenen Vorschlägen, neue Vorschläge an Admins. Die App stößt den Versand nach jeder Aktion an; `.github/workflows/push-flush.yml` verschickt alle 20 Minuten, was fällig ist.

`.github/workflows/keepalive.yml` ruft die Datenbank täglich auf, damit Supabase Free nicht nach 7 Tagen pausiert.

## Entwickeln

```bash
npm install
cp .env.example .env   # VITE_SUPABASE_URL und VITE_SUPABASE_ANON_KEY eintragen
npm run dev            # http://localhost:5173
npm test               # Regeln, Statistik, Badges, OSM-Zuordnung
npm run build          # Typprüfung + Build nach dist/
```

Ohne Zugangsdaten zeigt die App „Bahnfrei ist noch nicht eingerichtet“ – es gibt keinen Demo-Modus.

## Neben zela-2027 im selben Projekt

| Bereich | zela-2027 | Bahnfrei |
| --- | --- | --- |
| Tabellen & Funktionen | `public.zela_*` | `public.bahnfrei_*`; Rechte nur einzeln für diese Objekte |
| Anmeldung | eigene (`zela_users`) | Supabase Auth; Trigger `bahnfrei_on_auth_user_created` reagiert nur auf Registrierungen mit `app = 'bahnfrei'` |
| Dateien | – | Bucket `bahnfrei-photos`, Policies `bahnfrei_*` |
| Edge Functions | `api` | keine |
| Migrationen | GitHub-Verbindung | per Hand im SQL Editor |

`supabase/tests/run.sh` spielt beide Apps in beiden Reihenfolgen in ein Postgres + PostGIS ein und prüft, dass sich an allem ohne `bahnfrei_`-Präfix nichts ändert – auch beim Aufräumen und beim Umstieg vom früheren Schema `bahnfrei`; danach alle Check-in- und Zugriffsregeln.

## Was umgesetzt ist

| Bereich | Umsetzung |
| --- | --- |
| Konto | Registrierung mit Benutzername (einmalig, ohne Groß/Klein), E-Mail, Passwort, Nutzungsbedingungen (kein Mindestalter); E-Mail-Bestätigung, Passwort zurücksetzen, Konto löschen (inkl. Fotos), Datenexport (JSON) |
| Einführung | Was die App macht, Foto-Regeln, Mitteilungen; Standort-Erklärung vor der iPhone-Abfrage |
| Karte | MapLibre mit eigenem Skin in Markenfarben (hell/dunkel), Pins (besucht gefüllt), Sammel-Marker, Fläche des Bades, Filter nach Badtyp, „noch nicht besucht“, Merkliste, Liste, Suche |
| Check-in | Beim Öffnen „Bist du gerade hier?“, Auswahl bei mehreren Bädern, 75 m um die **Fläche** des Bades, Genauigkeit ≤ 150 m, 5-Minuten-Sperre (Countdown), 12-Stunden-Regel, Rückgängig in 5 Minuten, „Nein“ gilt 30 Min. oder bis 150 m entfernt – alles **serverseitig** in `check_in()` |
| Bewertung | 4 Pflichtangaben (füllen die Leine), 7 optionale Sterne, Aktivitäten, Strecke/Dauer, Ausstattung (ab 3 gleichen Angaben übernommen), Notiz, bis 3 Fotos; ergänzbar bis 7 Tage |
| Sammlung | Bäder, Städte, Länder, Kontinente, Check-ins, km, Stammbad, Badtypen, Schwimm-Statistik, Liste, Zeitleiste, Länder-Weltkarte, Jahresrückblick im Dezember |
| Badges | 15 Badges mit Bronze/Silber/Gold, u. a. Pionier (erste Person im Bad, vom Server bestimmt) und Kartograf |
| Freunde | Anfrage/Annahme, nur gegenseitig, Feed mit 🌊 🥶 👏, Rangliste nur unter Freunden |
| Fotos | Privater Bucket, nur Freunde, auf 1.600 px / ~300 KB verkleinert, EXIF/GPS entfernt, Pflicht-Häkchen „keine Personen“, Melden („Person erkennbar“/„Kind“ blendet sofort aus) |
| Daten | OSM-Import (Geofabrik + osmium): Hallen-, Frei-, Spaßbäder, Thermen, Vereinsbäder (mit Hinweis) und nur offizielle Strand- und Seebäder; keine Hotelbäder, keine freien Badestellen; Bad vorschlagen mit „Meintest du …?“, Änderung vorschlagen, saisonal/dauerhaft geschlossen melden |
| Datenschutz | Standort nur bei geöffneter App, nie gespeichert, nie für andere sichtbar; Fake-GPS-Sprünge (> 900 km/h) werden markiert |

## Aufbau

```
src/api/            Schnittstelle (types.ts) und Supabase (supabase.ts)
src/state/app.tsx   App-Zustand: Konto, Tabs, Seiten, Standort, Check-ins
src/screens/        Bildschirme (Karte, Check-in, Sammlung, Bad, Freunde, Badges, Profil, Anmeldung)
src/components/     Bausteine (Sheet, Seite, Sterne, Chips, Leine, Icons, Medaille)
src/map/            Kartenskin und Kartenkomponente
src/lib/            Regeln, Statistik & Badges, Formatierung, Bild, Rechtstexte
src/styles/         Design-Tokens (Bahnfrei) und Komponenten-CSS
public/             Manifest, Service Worker, Icons, Ländergrenzen (Natural Earth)
supabase/           schema.sql, push.sql (Mitteilungen), Aufräumen (reset-bahnfrei.sql), SQL-Tests
supabase/functions/ bahnfrei-push (Edge Function für Web Push)
scripts/            OSM-Import
```

## Entscheidungen

| Frage aus dem Konzept | Entscheidung |
| --- | --- |
| Mindestalter | keins |
| Badeseen und Strände | nur offizielle Strand- und Seebäder (Betreiber, Öffnungszeiten, Eintritt, Aufsicht oder Website in OSM) |
| Hotel- und Mitgliederbäder | Hotelbäder gar nicht; Vereinsbäder normal sammelbar, mit Hinweis „Nur für Vereinsmitglieder“ |
| Durchschnittsbewertungen | nur aus den eigenen Bewertungen und denen von Freunden |
| Startregion Import | Deutschland, die 9 Nachbarländer, Italien, Spanien, Großbritannien (mit Nordirland), der Balkan (SI, HR, BA, RS, ME, XK, MK, AL, GR, BG, RO) , die Türkei, Portugal, Ungarn und die Slowakei |

## Als Nächstes

1. E-Mail-Erinnerung nach 6 Tagen ohne Check-in und Push zum Freibad-Saisonstart
2. Admin-Bereich für Vorschläge und gemeldete Fotos
3. Badges „Badegruppe“ und „Saisonstarter/-finisher“
4. Profil teilen per Link

Außerdem: Ohne Mindestalter können Kinder unter 16 die App nutzen. Für Standort und Mitteilungen braucht es dann laut DSGVO (Art. 8) die Zustimmung der Eltern; das ist noch nicht umgesetzt. Impressum, Datenschutzerklärung und Nutzungsbedingungen sind Entwürfe (`src/lib/legal.ts`) und müssen rechtlich geprüft werden.

Kartendaten © OpenStreetMap-Mitwirkende (ODbL) · Kacheln: OpenFreeMap · Ländergrenzen: Natural Earth
