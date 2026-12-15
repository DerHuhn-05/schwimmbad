#!/usr/bin/env bash
# Testet das Bahnfrei-Schema gegen Postgres + PostGIS, zusammen mit den Migrationen von zela-2027.
#   PGHOST=… PGPORT=… ZELA=../zela-2027 supabase/tests/run.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=bahnfrei_test
P="psql -X -q -v ON_ERROR_STOP=1 -U ${PGUSER:-postgres}"
MIG=supabase/schema.sql
ZELA_MIG=$(ls "${ZELA:-../zela-2027}"/supabase/migrations/*.sql 2>/dev/null || true)

fresh() { $P -d postgres -c "drop database if exists $DB" -c "create database $DB"; $P -d $DB -f supabase/tests/supabase_stub.sql; }
snap() { $P -d $DB -At -f supabase/tests/coexist_snapshot.sql; }

echo "1) zela-2027 zuerst, dann Bahnfrei"
fresh
for f in $ZELA_MIG; do $P -d $DB -f "$f"; done
before=$(snap)
$P -d $DB -f $MIG
after=$(snap)
[ "$before" = "$after" ] && echo "   ok: zela-Objekte unverändert" || { echo "   FEHLER: Objekte außerhalb von bahnfrei verändert"; exit 1; }

echo "2) zela-2027-Migrationen danach erneut (GitHub-Verbindung) – dürfen nicht scheitern"
for f in $ZELA_MIG; do $P -d $DB -f "$f"; done
echo "   ok"

echo "3) Bahnfrei zuerst, dann zela-2027"
fresh
$P -d $DB -f $MIG
for f in $ZELA_MIG; do $P -d $DB -f "$f"; done
echo "   ok"

echo "4) Aufräumen und neu anlegen (reset-bahnfrei.sql) – zela-Objekte bleiben unverändert"
fresh
for f in $ZELA_MIG; do $P -d $DB -f "$f"; done
before=$(snap)
$P -d $DB -f $MIG
$P -d $DB -f supabase/reset-bahnfrei.sql
[ "$($P -d $DB -At -c "select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname like 'bahnfrei\_%'")" = "0" ] || { echo "   FEHLER: Bahnfrei-Tabellen noch da"; exit 1; }
[ "$($P -d $DB -At -c "select count(*) from pg_proc where proname like 'bahnfrei\_%'")" = "0" ] || { echo "   FEHLER: Bahnfrei-Funktionen noch da"; exit 1; }
[ "$($P -d $DB -At -c "select count(*) from pg_policies where policyname like 'bahnfrei%'")" = "0" ] || { echo "   FEHLER: Speicher-Regeln noch da"; exit 1; }
$P -d $DB -f $MIG
after=$(snap)
[ "$before" = "$after" ] && echo "   ok" || { echo "   FEHLER: Objekte außerhalb von bahnfrei verändert"; exit 1; }

echo "5) Früherer Stand (Schema bahnfrei) → Aufräumen → neu"
fresh
for f in $ZELA_MIG; do $P -d $DB -f "$f"; done
before=$(snap)
git show 22056ab:supabase/schema.sql | $P -d $DB >/dev/null
$P -d $DB -f supabase/reset-bahnfrei.sql
$P -d $DB -f $MIG
[ "$($P -d $DB -At -c "select count(*) from pg_namespace where nspname = 'bahnfrei'")" = "0" ] || { echo "   FEHLER: altes Schema noch da"; exit 1; }
after=$(snap)
[ "$before" = "$after" ] && echo "   ok" || { echo "   FEHLER: Objekte außerhalb von Bahnfrei verändert"; exit 1; }

echo "6) Regeln und Zugriffsrechte"
out=$($P -d $DB -At -f supabase/tests/rules_test.sql 2>&1 | grep -vE '^(SET|GRANT|INSERT|CREATE|UPDATE|DELETE|RESET|ALTER|)$' || true)
echo "$out" | sed 's/^/   /'
if echo "$out" | grep -qE 'FAIL|ERROR|^f$|\|f$|^f\|'; then echo "   FEHLER"; exit 1; fi
echo "7) Mitteilungen (push.sql), auch mehrfach ausgeführt"
fresh
for f in $ZELA_MIG; do $P -d $DB -f "$f"; done
before=$(snap)
$P -d $DB -f $MIG
$P -d $DB -f supabase/push.sql
$P -d $DB -f supabase/push.sql
after=$(snap)
[ "$before" = "$after" ] && echo "   ok: zela-Objekte unverändert" || { echo "   FEHLER: Objekte außerhalb von Bahnfrei verändert"; exit 1; }
out=$($P -d $DB -At -f supabase/tests/push_test.sql 2>&1 | grep -vE '^(SET|GRANT|INSERT|CREATE|UPDATE|DELETE|RESET|ALTER|)$' || true)
echo "$out" | sed 's/^/   /'
if echo "$out" | grep -qE 'ERROR|^f$|\|f$|^f\|'; then echo "   FEHLER"; exit 1; fi
$P -d $DB -f supabase/reset-bahnfrei.sql
[ "$($P -d $DB -At -c "select count(*) from pg_class where relname like 'bahnfrei\_%'")" = "0" ] && echo "   ok: Aufräumen entfernt auch die Mitteilungen" || { echo "   FEHLER: Reste nach dem Aufräumen"; exit 1; }
echo "Alles ok."
