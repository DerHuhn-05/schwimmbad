-- Macht das Schema "bahnfrei" für die Supabase-API (PostgREST) sichtbar.
-- Nur nötig, wenn sich "Exposed schemas" im Dashboard nicht finden oder ändern lässt.
--
-- Wird die Liste im Dashboard verwaltet (Normalfall), bricht das Skript mit einem Hinweis ab, statt
-- Einträge anderer Apps zu überschreiben. Dann bitte das Dashboard nutzen.
--
-- Vorher prüfen, was aktuell eingestellt ist (keine Zeile = im Dashboard verwaltet):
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
    -- Die Liste wird im Dashboard verwaltet und ist per SQL nicht sichtbar. Raten würde Schemas
    -- anderer Apps im selben Projekt (z. B. popstop) aus der Freigabe werfen – deshalb abbrechen.
    raise exception 'Die freigegebenen Schemas werden im Dashboard verwaltet. Bitte dort unter Data API › Exposed schemas „bahnfrei“ ergänzen und die vorhandenen Einträge stehen lassen.';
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
