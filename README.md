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

Bahnfrei teilt sich das Supabase-Projekt mit **Zela-2027** (der kostenlose Plan erlaubt nur zwei Projekte). Damit sich die beiden Apps nicht in die Quere kommen, liegt Bahnfrei komplett getrennt:

| Bereich | Zela-2027 | Bahnfrei |
| --- | --- | --- |
| Tabellen und Funktionen | Schema `public`, Tabellen `zela_*` | eigenes Schema `bahnfrei` |
| Anmeldung | eigene Konten in `zela_users` | Supabase Auth; Profil nur für Konten mit `app = 'bahnfrei'` |
| Dateien | `zela_files` in der Datenbank | Storage-Bucket `bahnfrei-photos`, Regeln `bahnfrei_*` |
| Server | Edge Function `api` | keine |
| Schema-Änderungen | Migrationen über die GitHub-Verbindung von `zela-2027` | nur per SQL-Editor, nie `supabase db push` |

1. Im bestehenden Projekt (Region EU/Frankfurt) im SQL-Editor `supabase/schema.sql` ausführen. Das legt das Schema `bahnfrei` mit Tabellen, Zugriffsregeln (RLS), dem privaten Foto-Bucket und den Check-in-Funktionen an. An den `zela_*`-Tabellen ändert es nichts.
2. In den Data-API-Einstellungen (je nach Dashboard-Version Integrations › Data API › Settings oder Project Settings › API) unter **Exposed schemas** `bahnfrei` hinzufügen – `public` bleibt drin, sonst ist Zela betroffen, falls es die Schnittstelle nutzt. Ohne diesen Schritt antwortet die Schnittstelle mit „Invalid schema: bahnfrei“ (PGRST106).
3. `.env.example` nach `.env` kopieren und `VITE_SUPABASE_URL` sowie `VITE_SUPABASE_ANON_KEY` eintragen (Projekt-Einstellungen › API). Es sind dieselben Werte wie für das Projekt von Zela – der Schlüssel ist öffentlich, die `zela_*`-Tabellen sind über RLS ohne Regeln gesperrt.
4. Unter Authentication › URL Configuration die Adresse der App als Site URL und Redirect URL eintragen (lokal `http://localhost:5173`, live `https://<user>.github.io/schwimmbad/`). Zela nutzt Supabase Auth nicht und ist davon nicht betroffen.
5. Bäder importieren (siehe unten).
6. Sich selbst zum Admin machen (für die Prüf-Warteschlange): `update bahnfrei.profile_settings set is_admin = true where user_id = '<deine-id>';`

**Warum nicht `supabase db push`?** Die Migrations-Historie des Projekts gehört der GitHub-Verbindung von `zela-2027`. Ein Push aus diesem Repo würde dort eine Version eintragen, die es in `zela-2027/supabase/migrations` nicht gibt – danach bricht das Einspielen der Zela-Migrationen ab. Deshalb liegt das Schema bewusst nicht unter `supabase/migrations`.

**Speicherplatz im Blick behalten:** Beide Apps teilen sich 500 MB Datenbank. Zela speichert Fotos und PDFs direkt in der Datenbank, Bahnfrei die Flächen aller Bäder. Wird das Kontingent überschritten, drohen Einschränkungen (Fehler 402, im schlimmsten Fall nur-lesen) – und zwar für beide Apps. Deshalb zuerst nur Europa importieren und unter Reports › Database die Größe prüfen (Bahnfrei allein: `select pg_size_pretty(sum(pg_total_relation_size(c.oid))) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'bahnfrei';`). Fotos liegen im Storage und zählen extra (1 GB).

**Service-Role-Key:** Der Schlüssel für den Import hat Vollzugriff auf das ganze Projekt, also auch auf die Daten von Zela. Nur lokal oder als GitHub-Secret verwenden, nie ins Frontend.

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
psql -d test -f supabase/tests/supabase_stub.sql -f supabase/schema.sql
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
supabase/schema.sql  Datenbankschema (Schema bahnfrei), Regeln, Zugriffsrechte
scripts/import-osm.mjs
```

## Offen

- Entscheidungen aus dem Konzept: Mindestalter 16 oder 18 (`MIN_AGE` in `src/lib/constants.js`, aktuell 18), Badeseen und Strände, Hotelbäder sammelbar oder nur sichtbar, Durchschnittswerte für alle oder nur Freunde.
- Push-Mitteilungen (Web Push mit VAPID über eine Supabase Edge Function) und die E-Mail nach 6 Tagen sind in den Einstellungen vorbereitet, aber noch nicht verschickt.
- Admin-Oberfläche für die Prüf-Warteschlange (Vorschläge, gemeldete Fotos) – bis dahin über das Supabase-Dashboard.
- Badges „Badegruppe“ und „Saisonstarter“ brauchen noch eine Server-Auswertung.
- Impressum, Datenschutzerklärung und Nutzungsbedingungen sind Entwürfe und müssen rechtlich geprüft werden.

Kartendaten © OpenStreetMap-Mitwirkende (ODbL) · Kacheln: OpenFreeMap · Ländergrenzen: Natural Earth
