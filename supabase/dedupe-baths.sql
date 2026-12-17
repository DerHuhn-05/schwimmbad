-- Bahnfrei: doppelte Bäder zusammenlegen.
-- Doppelt heißt: weniger als 10 m auseinander, gleicher Name (ohne Groß-/Kleinschreibung) und gleicher Badtyp.
-- Gleicher Ort, aber anderer Name oder Typ (z. B. Hallen- und Freibad nebeneinander) bleibt beides stehen.
-- Behalten wird die Fläche vor dem Punkt, dann die größere Fläche. Check-ins, Merkliste, Vorschläge und
-- Titelbild wandern zum behaltenen Bad, dann wird das doppelte gelöscht.
-- Einmal im SQL-Editor des Projekts zela-2027 ausführen; danach räumt jeder Import automatisch auf.
-- Darf mehrfach laufen, ändert beim Anlegen keine Daten.
-- BEGIN dedupe
-- Check-ins dürfen ihr Bad sonst nie wechseln; nur beim Zusammenlegen (Schalter gilt nur in dieser Transaktion)
create or replace function public.bahnfrei_checkins_guard() returns trigger language plpgsql as $$
begin
  if current_setting('bahnfrei.merge', true) = 'on' then return new; end if;
  if old.created_at < now() - interval '7 days' then
    raise exception 'edit_window';
  end if;
  new.user_id := old.user_id;
  new.bath_id := old.bath_id;
  new.created_at := old.created_at;
  new.first_in_bath := old.first_in_bath;
  new.suspicious := old.suspicious;
  return new;
end $$;

-- Liste der Doppelten mit dem Bad, das bleibt (über den räumlichen Index, auch bei Hunderttausenden Bädern schnell)
create or replace function public.bahnfrei_duplicate_baths()
returns table (dup_id text, keep_id text, name text, type text, country_code text, dist_m double precision)
language sql stable set search_path = public, extensions as $$
  select distinct on (d.id) d.id, k.id, d.name, d.type, d.country_code, ST_Distance(d.center::geography, k.center::geography)
  from bahnfrei_baths d
  join bahnfrei_baths k on k.center && ST_Expand(d.center, 0.0003)
    and k.id <> d.id and k.type = d.type
    and lower(regexp_replace(trim(k.name), '\s+', ' ', 'g')) = lower(regexp_replace(trim(d.name), '\s+', ' ', 'g'))
    and ST_DWithin(d.center::geography, k.center::geography, 10)
    -- k ist „besser“: Fläche vor Punkt, dann größere Fläche, dann kleinere ID
    and row(case when ST_Dimension(k.geom) = 2 then 0 else 1 end, -ST_Area(k.geom), k.id)
      < row(case when ST_Dimension(d.geom) = 2 then 0 else 1 end, -ST_Area(d.geom), d.id)
  where d.center is not null
  order by d.id, case when ST_Dimension(k.geom) = 2 then 0 else 1 end, -ST_Area(k.geom), k.id;
$$;

-- Zusammenlegen; gibt die Zahl der entfernten Bäder zurück
create or replace function public.bahnfrei_merge_duplicate_baths() returns integer
language plpgsql security definer set search_path = public, extensions as $$
declare n integer;
begin
  perform set_config('bahnfrei.merge', 'on', true);
  drop table if exists pg_temp.bahnfrei_dup;
  create temp table bahnfrei_dup on commit drop as select dup_id, keep_id from bahnfrei_duplicate_baths();
  -- Ketten (A ← B ← C): jedes Doppelte zeigt auf das Bad, das wirklich bleibt
  for i in 1..10 loop
    update bahnfrei_dup a set keep_id = b.keep_id from bahnfrei_dup b where a.keep_id = b.dup_id;
    exit when not found;
  end loop;
  select count(*) into n from bahnfrei_dup;
  if n = 0 then return 0; end if;

  update bahnfrei_checkins c set bath_id = d.keep_id from bahnfrei_dup d where c.bath_id = d.dup_id;
  insert into bahnfrei_bookmarks (user_id, bath_id, created_at)
    select b.user_id, d.keep_id, min(b.created_at) from bahnfrei_bookmarks b join bahnfrei_dup d on b.bath_id = d.dup_id
    group by b.user_id, d.keep_id on conflict do nothing;
  update bahnfrei_suggestions s set bath_id = d.keep_id from bahnfrei_dup d where s.bath_id = d.dup_id;
  if to_regclass('public.bahnfrei_bath_covers') is not null then
    -- Titelbild übernehmen, wenn das bleibende Bad noch keins hat (das neueste); übrige Dateien zum Aufräumen freigeben
    update bahnfrei_bath_covers c set bath_id = x.keep_id from (
      select distinct on (d.keep_id) d.keep_id, c2.bath_id from bahnfrei_bath_covers c2 join bahnfrei_dup d on c2.bath_id = d.dup_id
      where not exists (select 1 from bahnfrei_bath_covers k where k.bath_id = d.keep_id)
      order by d.keep_id, c2.updated_at desc
    ) x where c.bath_id = x.bath_id;
    insert into bahnfrei_cover_trash (path) select c.path from bahnfrei_bath_covers c join bahnfrei_dup d on c.bath_id = d.dup_id on conflict do nothing;
  end if;
  update bahnfrei_baths k set
    features = (select coalesce(array_agg(distinct f), '{}') from (select unnest(k.features) f union select unnest(x.features)) y),
    seasonal = k.seasonal or x.seasonal, city = coalesce(k.city, x.city), access = coalesce(k.access, x.access)
  from (
    select d.keep_id, array_agg(distinct f) filter (where f is not null) as features, bool_or(b.seasonal) as seasonal,
      max(b.city) as city, max(b.access) as access
    from bahnfrei_dup d join bahnfrei_baths b on b.id = d.dup_id left join lateral unnest(b.features) f on true
    group by d.keep_id
  ) x where k.id = x.keep_id;
  delete from bahnfrei_baths b using bahnfrei_dup d where b.id = d.dup_id;
  return n;
end $$;

-- Nur für den Import (Service-Schlüssel) und den SQL-Editor
revoke execute on function public.bahnfrei_duplicate_baths, public.bahnfrei_merge_duplicate_baths from public, anon, authenticated;
grant execute on function public.bahnfrei_duplicate_baths, public.bahnfrei_merge_duplicate_baths to service_role;
-- END dedupe
notify pgrst, 'reload schema';

-- Vorschau: welche Bäder doppelt sind (nichts wird geändert)
select dup_id, keep_id, name, type, country_code, round(dist_m::numeric, 1) as meter from public.bahnfrei_duplicate_baths() order by country_code, name;
