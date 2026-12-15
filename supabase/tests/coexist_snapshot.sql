-- Fingerabdruck aller Objekte außerhalb von "bahnfrei" (Tabellen, Spalten, Policies, Trigger,
-- Funktionen, Buckets). Muss vor und nach der Bahnfrei-Migration gleich sein.
select md5(string_agg(x, '|' order by x)) from (
  select 'col:' || table_schema || '.' || table_name || '.' || column_name || ':' || data_type x
    from information_schema.columns where table_schema not in ('bahnfrei', 'extensions', 'pg_catalog', 'information_schema') and table_name not like 'bahnfrei\_%' -- extensions: PostGIS selbst
  union all select 'pol:' || schemaname || '.' || tablename || '.' || policyname || ':' || coalesce(qual, '') || coalesce(with_check, '')
    from pg_policies where schemaname <> 'bahnfrei' and policyname not like 'bahnfrei\_%' and tablename not like 'bahnfrei\_%'
  union all select 'trg:' || event_object_schema || '.' || event_object_table || '.' || trigger_name
    from information_schema.triggers where trigger_schema <> 'bahnfrei' and trigger_name not like 'bahnfrei\_%' and event_object_table not like 'bahnfrei\_%'
  union all select 'fn:' || n.nspname || '.' || p.proname || ':' || md5(p.prosrc)
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'auth', 'storage') and p.proname not like 'bahnfrei\_%'
  union all select 'rls:' || relname || ':' || relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relname not like 'bahnfrei\_%'
  union all select 'acl:' || relname || ':' || coalesce(relacl::text, '') from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relname not like 'bahnfrei\_%'
  union all select 'bucket:' || id from storage.buckets where id not like 'bahnfrei-%'
) t;
