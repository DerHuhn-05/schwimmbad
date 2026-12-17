-- Repariert die Datenbank-API (PostgREST), wenn sie mit 503 „PGRST002 – Could not query the database
-- for the schema cache“ antwortet und im Dashboard „PostgREST: Unhealthy“ steht.
-- Ursache: In der Rolle authenticator steht per SQL eine Liste freigegebener Schemas (pgrst.db_schemas),
-- die ein Schema enthält, das es nicht mehr gibt (z. B. „bahnfrei“ oder ein umgezogenes „popstop“).
-- Diese Liste hat Vorrang vor „Exposed schemas“ im Dashboard. Das Skript behält nur Schemas, die es gibt.
-- Kann gefahrlos mehrfach ausgeführt werden.

-- Vorher anzeigen
select c as einstellung_vorher from pg_roles r, unnest(r.rolconfig) c
where r.rolname = 'authenticator' and c like 'pgrst.%';

do $$
declare cur text; keep text;
begin
  select substring(c from '^pgrst\.db_schemas=(.*)$') into cur
  from pg_roles r, unnest(r.rolconfig) c
  where r.rolname = 'authenticator' and c like 'pgrst.db_schemas=%';
  if cur is null then raise notice 'Keine Liste per SQL gesetzt.'; return; end if;
  select string_agg(trim(x), ', ') into keep
  from unnest(string_to_array(cur, ',')) x
  where trim(x) in (select nspname from pg_namespace);
  execute format('alter role authenticator set pgrst.db_schemas = %L', coalesce(keep, 'public, graphql_public'));
  raise notice 'vorher: %  |  jetzt: %', cur, keep;
end $$;
notify pgrst, 'reload config';
notify pgrst, 'reload schema';
