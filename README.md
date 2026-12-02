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

Bahnfrei teilt sich das Supabase-Projekt mit **zela-2027**. Damit sich die beiden Apps nicht gegenseitig beeinflussen, ist alles von Bahnfrei getrennt:

| Bereich | zela-2027 | Bahnfrei |
| --- | --- | --- |
| Tabellen & Funktionen | `public.zela_*` | eigenes Schema `bahnfrei` |
| Anmeldung | eigene (`zela_users`) | Supabase Auth; der Trigger `bahnfrei_on_auth_user_created` reagiert nur auf Registrierungen mit `app = 'bahnfrei'` |
| Dateien | – | Bucket `bahnfrei-photos`, Policies `bahnfrei_*` |
| Edge Functions | `api` | keine |
| Migrationen | GitHub-Verbindung des zela-Repos | per Hand im SQL-Editor |

Einrichten:

1. Im SQL-Editor `supabase/migrations/20261202000000_bahnfrei_init.sql` ausführen. **Nicht** `supabase db push` benutzen – die Migrationshistorie gehört der GitHub-Verbindung von zela-2027.
2. Das Schema `bahnfrei` für die API freigeben. Im Dashboard heißt die Einstellung **Exposed schemas** und liegt je nach Version unter *Integrations › Data API › Settings* oder *Project Settings › Data API*; dort `bahnfrei` hinzufügen und die vorhandenen Einträge stehen lassen. Findest du sie nicht, führe stattdessen `supabase/expose_bahnfrei_schema.sql` im SQL-Editor aus. Das Skript hängt `bahnfrei` an die bestehende Liste an (mehrfaches Ausführen ist harmlos). Danach verwaltet das Dashboard die Liste nicht mehr, weitere Schemas trägst du dann ebenfalls per SQL ein.
3. `.env.example` nach `.env` kopieren und `VITE_SUPABASE_URL` sowie `VITE_SUPABASE_ANON_KEY` eintragen.
4. Authentication › URL Configuration: die Adresse der App als **Redirect URL** ergänzen (lokal `http://localhost:5173`, live `https://<user>.github.io/schwimmbad/`). Diese Einstellungen gelten fürs ganze Projekt – vorhandene Einträge nicht löschen.
5. Bäder importieren (siehe unten).
6. Sich selbst zum Admin machen (für die Prüf-Warteschlange): `update bahnfrei.profile_settings set is_admin = true where user_id = '<deine-id>';`

Dass zela-2027 unberührt bleibt, prüft `supabase/tests/run.sh`: Es spielt die Migrationen beider Apps in beiden Reihenfolgen ein und vergleicht einen Fingerabdruck aller Objekte außerhalb von `bahnfrei` (Tabellen, Spalten, Policies, Trigger, Funktionen, Rechte, Buckets). Einzige gemeinsame Änderung: Die Erweiterung PostGIS wird im Schema `extensions` aktiviert, falls sie es noch nicht ist.

## Bäder aus OpenStreetMap importieren

```bash
SUPABASE_URL=https://….supabase.co SUPABASE_SERVICE_ROLE_KEY=… npm run import:osm -- DE AT CH   # schreibt nur in bahnfrei.baths
npm run import:osm -- DE --dry-run   # nur zählen
```

Das Skript fragt die Overpass-API pro Land ab, ordnet die Tags den Badtypen zu (Hallenbad, Freibad, Spaßbad, Therme, Naturbad, Hotel-/Mitgliederbad), speichert die **Fläche** des Bades (nötig für den Check-in) und schließt private Pools, namenlose Becken und Planschbecken unter 150 m² aus. Einzelne Becken innerhalb eines Sportbad-Geländes werden nicht doppelt gezählt. Start mit Europa, dann weitere Kontinente; monatlich wiederholen. Den Service-Role-Key nie ins Frontend oder ins Repo – er gilt für das ganze Projekt, also auch für die Daten von zela-2027.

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

Die Regeln sind gegen ein echtes Postgres + PostGIS getestet, zusammen mit den Migrationen von zela-2027:

```bash
PGHOST=… PGPORT=… ZELA=../zela-2027 supabase/tests/run.sh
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
