-- Macht das Schema "bahnfrei" für die Supabase-API (PostgREST) sichtbar.
-- Nur nötig, wenn sich "Exposed schemas" im Dashboard nicht finden oder ändern lässt.
--
-- Vorher prüfen, was aktuell eingestellt ist (Ergebnis NULL = Standardwert des Projekts):
--   select c from pg_roles r, unnest(r.rolconfig) c where r.rolname = 'authenticator' and c like 'pgrst.db_schemas=%';
--
-- Das Skript hängt "bahnfrei" an die bestehende Liste an und lässt alle anderen Einträge stehen.
-- Mehrfaches Ausführen schadet nicht. Hinweis: Danach verwaltet das Dashboard die Liste nicht mehr;
-- weitere Schemas trägst du dann hier per SQL ein.
do $$
declare
  cur text;
  schemas text[];
begin
  select substring(c from '^pgrst\.db_schemas=(.*)$') into cur
  from pg_roles r, unnest(r.rolconfig) c
  where r.rolname = 'authenticator' and c like 'pgrst.db_schemas=%';

  if cur is null then
    raise notice 'Keine eigene Liste gefunden, starte mit dem Standard: public, graphql_public';
    cur := 'public, graphql_public';
  end if;

  select array_agg(trim(x)) into schemas from unnest(string_to_array(cur, ',')) x where trim(x) <> '';

  if not ('bahnfrei' = any(schemas)) then
    execute format('alter role authenticator set pgrst.db_schemas = %L', array_to_string(array_append(schemas, 'bahnfrei'::text), ', '));
  end if;
end $$;

notify pgrst, 'reload config';
notify pgrst, 'reload schema';

-- Kontrolle: muss "bahnfrei" enthalten
select c as aktuelle_einstellung from pg_roles r, unnest(r.rolconfig) c
where r.rolname = 'authenticator' and c like 'pgrst.db_schemas=%';
