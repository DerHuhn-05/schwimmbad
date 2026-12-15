# Bahnfrei

Web-App (PWA) fürs iPhone: Schwimmbäder sammeln per GPS-Check-in, kurz bewerten, Bäder, Städte, Länder und Badges sammeln, Freunde mit privaten Profilen. Ohne App Store – Safari → Teilen → „Zum Home-Bildschirm“.
Gebaut nach dem „Schwimmbad-Check-in-App – Inhalts- & Funktionskonzept“ und dem Design System „Bahnfrei“. Aufbau wie Tresenschicht.

**Stack:** React 18 + TypeScript · Vite · MapLibre GL (Kacheln: OpenFreeMap) · Supabase (Postgres + PostGIS, Auth, Storage)

## Einrichten

Die Datenbank liegt im **selben Supabase-Projekt wie zela-2027**, aber vollständig getrennt (eigenes Schema `bahnfrei`, siehe unten). Reihenfolge:

1. **Schema anlegen:** Supabase → SQL Editor → Inhalt von `supabase/schema.sql` einfügen → Run. Nicht `supabase db push` benutzen – die Migrationshistorie gehört der GitHub-Verbindung von zela-2027. Kommt „relation "profiles" already exists“, ist Bahnfrei schon (teilweise) angelegt: erst `supabase/reset-bahnfrei.sql` ausführen (entfernt nur Bahnfrei, nicht zela-2027), dann `schema.sql` noch einmal.
2. **Schema freigeben:** Im Dashboard unter *Integrations › Data API › Settings* (je nach Version *Project Settings › Data API*) bei **Exposed schemas** `bahnfrei` hinzufügen. Vorhandene Einträge (z. B. `public`, `graphql_public`, `popstop`) stehen lassen. `supabase/expose_bahnfrei_schema.sql` hilft nur, wenn die Liste schon per SQL verwaltet wird; sonst bricht es bewusst ab.
3. **Anmeldung einstellen:** *Authentication › Sign In / Providers*: E-Mail aktiv. *Authentication › URL Configuration*: `https://derhuhn-05.github.io/schwimmbad/` als Redirect URL ergänzen (vorhandene Einträge stehen lassen, gilt fürs ganze Projekt).
4. **GitHub-Secrets** (Repo → Settings → Secrets and variables → Actions):
   - `VITE_SUPABASE_URL` – Project URL
   - `VITE_SUPABASE_ANON_KEY` – öffentlicher Schlüssel (anon bzw. publishable)
   - `SUPABASE_SERVICE_ROLE_KEY` – nur für den Bäder-Import; gilt fürs ganze Projekt, nie in die App
5. **GitHub Pages:** Repo → Settings → Pages → Source: **GitHub Actions**.
6. **Veröffentlichen:** Actions → „Web-App veröffentlichen“ → Run workflow. Ohne die Secrets bricht der Workflow mit einer klaren Meldung ab.
7. **Bäder importieren:** Actions → „Bäder importieren“ → Run workflow. Zum Testen nur `europe/germany=DE` eintragen. Danach läuft der Import am 2. jedes Monats von selbst.
8. **Admin werden** (für Vorschläge und gemeldete Fotos): `update bahnfrei.profile_settings set is_admin = true where user_id = (select id from bahnfrei.profiles where username = 'deinname');`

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
| Tabellen & Funktionen | `public.zela_*` | Schema `bahnfrei` |
| Anmeldung | eigene (`zela_users`) | Supabase Auth; Trigger `bahnfrei_on_auth_user_created` reagiert nur auf Registrierungen mit `app = 'bahnfrei'` |
| Dateien | – | Bucket `bahnfrei-photos`, Policies `bahnfrei_*` |
| Edge Functions | `api` | keine |
| Migrationen | GitHub-Verbindung | per Hand im SQL Editor |

`supabase/tests/run.sh` spielt beide Apps in beiden Reihenfolgen in ein Postgres + PostGIS ein und prüft, dass sich außerhalb von `bahnfrei` nichts ändert; danach alle Check-in- und Zugriffsregeln.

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
supabase/           schema.sql, Aufräumen (reset-bahnfrei.sql), Schema-Freigabe, SQL-Tests
scripts/            OSM-Import
```

## Entscheidungen

| Frage aus dem Konzept | Entscheidung |
| --- | --- |
| Mindestalter | keins |
| Badeseen und Strände | nur offizielle Strand- und Seebäder (Betreiber, Öffnungszeiten, Eintritt, Aufsicht oder Website in OSM) |
| Hotel- und Mitgliederbäder | Hotelbäder gar nicht; Vereinsbäder normal sammelbar, mit Hinweis „Nur für Vereinsmitglieder“ |
| Durchschnittsbewertungen | nur aus den eigenen Bewertungen und denen von Freunden |
| Startregion Import | Deutschland, die 9 Nachbarländer, Italien und Spanien |

## Als Nächstes

1. Push-Mitteilungen (Web Push über eine Supabase Edge Function; Name nicht `api`, den nutzt zela-2027) und die E-Mail nach 6 Tagen
2. Admin-Bereich für Vorschläge und gemeldete Fotos
3. Badges „Badegruppe“ und „Saisonstarter/-finisher“
4. Profil teilen per Link

Außerdem: Ohne Mindestalter können Kinder unter 16 die App nutzen. Für Standort und Mitteilungen braucht es dann laut DSGVO (Art. 8) die Zustimmung der Eltern; das ist noch nicht umgesetzt. Impressum, Datenschutzerklärung und Nutzungsbedingungen sind Entwürfe (`src/lib/legal.ts`) und müssen rechtlich geprüft werden.

Kartendaten © OpenStreetMap-Mitwirkende (ODbL) · Kacheln: OpenFreeMap · Ländergrenzen: Natural Earth
