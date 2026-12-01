# Bahnfrei

Schwimmbäder sammeln: Bad betreten, per GPS einchecken, kurz bewerten und so Bäder, Städte, Länder und Badges sammeln – weltweit. Eine Web-App (PWA) fürs iPhone, ohne App Store. „Bahnfrei“ ist ein Arbeitstitel.

**Stack:** Vite · MapLibre GL (Kacheln: OpenFreeMap) · Supabase (Postgres + PostGIS, Auth, Storage) · vite-plugin-pwa

## Schnellstart

```bash
npm install
npm run dev
```

Ohne Supabase-Zugangsdaten läuft die App im **Demo-Modus**: Beispielbäder und eine Beispiel-Historie, alles nur im Browser. Oben erscheint dann ein „Demo“-Hinweis, und über den Standort-Knopf lassen sich Demo-Standorte wählen.

```bash
npm test        # Unit-Tests: Check-in-Regeln, Statistik, Badges, OSM-Zuordnung
npm run build   # Produktions-Build nach dist/
```

## Mit Supabase verbinden

1. Projekt auf [supabase.com](https://supabase.com) anlegen, Region **EU (Frankfurt)**.
2. Im SQL-Editor `supabase/migrations/0001_init.sql` ausführen (oder `supabase db push`). Das legt Tabellen, Zugriffsregeln (RLS), den privaten Foto-Bucket und die Check-in-Funktionen an.
3. `.env.example` nach `.env` kopieren und `VITE_SUPABASE_URL` sowie `VITE_SUPABASE_ANON_KEY` eintragen (Projekt-Einstellungen › API).
4. Unter Authentication › URL Configuration die Adresse der App als Site URL und Redirect URL eintragen (lokal `http://localhost:5173`, live `https://<user>.github.io/schwimmbad/`).
5. Bäder importieren (siehe unten).
6. Sich selbst zum Admin machen (für die Prüf-Warteschlange): `update profile_settings set is_admin = true where user_id = '<deine-id>';`

## Bäder aus OpenStreetMap importieren

```bash
SUPABASE_URL=https://….supabase.co SUPABASE_SERVICE_ROLE_KEY=… npm run import:osm -- DE AT CH
npm run import:osm -- DE --dry-run   # nur zählen
```

Das Skript fragt die Overpass-API pro Land ab, ordnet die Tags den Badtypen zu (Hallenbad, Freibad, Spaßbad, Therme, Naturbad, Hotel-/Mitgliederbad), speichert die **Fläche** des Bades (nötig für den Check-in) und schließt private Pools, namenlose Becken und Planschbecken unter 150 m² aus. Einzelne Becken innerhalb eines Sportbad-Geländes werden nicht doppelt gezählt. Start mit Europa, dann weitere Kontinente; monatlich wiederholen. Den Service-Role-Key nie ins Frontend oder ins Repo.

## Veröffentlichen (GitHub Pages)

Der Workflow `.github/workflows/deploy.yml` testet, baut und veröffentlicht bei jedem Push auf `main`.

1. Repo-Einstellungen › Pages › Source: **GitHub Actions**.
2. Optional unter Settings › Secrets › Actions: `VITE_SUPABASE_URL` und `VITE_SUPABASE_ANON_KEY`. Ohne sie wird die Demo-Version veröffentlicht.

Auf dem iPhone in Safari öffnen › Teilen › **Zum Home-Bildschirm**. Erst dann funktionieren Push-Mitteilungen.

## Wie die Check-in-Regeln umgesetzt sind

Die App prüft vorab (für gute Meldungen), verbindlich prüft die Datenbankfunktion `check_in()`:

| Regel | Wert |
| --- | --- |
| Abstand zur Fläche des Bades | höchstens 75 m |
| GPS-Genauigkeit | höchstens 150 m |
| Sperre zwischen zwei Check-ins | 5 Minuten |
| Dasselbe Bad erneut | nach 12 Stunden |
| Rückgängig | in den ersten 5 Minuten |
| Bewertung ergänzen | bis 7 Tage danach |
| Unplausible Sprünge (> 900 km/h) | werden markiert (`suspicious`), nicht blockiert |

Der Standort wird **nie gespeichert** – nur das Bad des Check-ins. Check-ins, Fotos und Sammlungen sehen nur gegenseitige Freunde; Durchschnittsbewertungen eines Bades sind anonym für alle sichtbar. Ein Foto mit der Meldung „Person erkennbar“ oder „Kind im Bild“ wird sofort ausgeblendet. Ausstattung, die mindestens 3 Personen bestätigen, fließt in die Bad-Daten.

Die Regeln sind gegen ein echtes Postgres + PostGIS getestet:

```bash
psql -d test -f supabase/tests/supabase_stub.sql -f supabase/migrations/0001_init.sql
psql -d test -f supabase/tests/rules_test.sql   # jede Zeile muss "t" oder "ok …" sein
```

## Aufbau

```
src/
  main.js            Start, Tabs, Navigation
  store.js           App-Zustand
  data/              Datenschicht: demo.js (Browser) und supabase.js – gleiche Schnittstelle
  lib/               Regeln, Statistik & Badges, Geometrie, Icons, Konstanten
  views/             Karte, Sammlung, Bad-Seite, Freunde, Badges, Profil, Check-in, Onboarding
  styles/            Design-Tokens (Bahnfrei-Branding) und Komponenten
supabase/migrations  Datenbankschema, Regeln, Zugriffsrechte
scripts/import-osm.mjs
```

## Offen

- Entscheidungen aus dem Konzept: Mindestalter 16 oder 18 (`MIN_AGE` in `src/lib/constants.js`, aktuell 18), Badeseen und Strände, Hotelbäder sammelbar oder nur sichtbar, Durchschnittswerte für alle oder nur Freunde.
- Push-Mitteilungen (Web Push mit VAPID über eine Supabase Edge Function) und die E-Mail nach 6 Tagen sind in den Einstellungen vorbereitet, aber noch nicht verschickt.
- Admin-Oberfläche für die Prüf-Warteschlange (Vorschläge, gemeldete Fotos) – bis dahin über das Supabase-Dashboard.
- Badges „Badegruppe“ und „Saisonstarter“ brauchen noch eine Server-Auswertung.
- Impressum, Datenschutzerklärung und Nutzungsbedingungen sind Entwürfe und müssen rechtlich geprüft werden.

Kartendaten © OpenStreetMap-Mitwirkende (ODbL) · Kacheln: OpenFreeMap · Ländergrenzen: Natural Earth
