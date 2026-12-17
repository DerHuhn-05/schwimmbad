-- Bahnfrei: Kartenübersicht beim Herauszoomen.
-- Weit draußen ein Kreis je Land, dazwischen natürliche Gruppen je Land (k-Means, kein Raster).
-- Einmal im SQL-Editor des Projekts zela-2027 ausführen. Legt nur Funktionen an, ändert keine Daten.
drop function if exists public.bahnfrei_bath_grid(double precision, double precision, double precision, double precision, double precision);
drop function if exists public.bahnfrei_bath_grid(double precision, double precision, double precision, double precision, double precision, text[]);
drop function if exists public.bahnfrei_bath_overview(double precision, double precision, double precision, double precision, double precision, text[]);
-- BEGIN overview
create or replace function public.bahnfrei_bath_overview(w double precision, s double precision, e double precision, n double precision, z double precision, types text[] default null, country_below double precision default 6.5, group_px double precision default 160)
returns table (lat double precision, lng double precision, cnt integer, country text, min_lng double precision, min_lat double precision, max_lng double precision, max_lat double precision)
language sql stable set search_path = public, extensions as $$
  -- Weit draußen (z < country_below): ein Kreis je Land über alle seine Bäder, damit er beim Verschieben nicht wandert.
  -- Näher dran: Gruppen aus den Bädern im Ausschnitt (k-Means je Land), etwa eine je group_px × group_px Pixel.
  with vis as (
    select distinct coalesce(b.country_code, '?') as cc from public.bahnfrei_baths b
    where b.center && ST_MakeEnvelope(w, s, e, n, 4326) and b.status <> 'closed'
  ), pts as (
    select b.lat, b.lng, b.center, coalesce(b.country_code, '?') as cc from public.bahnfrei_baths b
    where b.status <> 'closed' and b.lat is not null and b.lng is not null
      and (types is null or cardinality(types) = 0 or b.type = any(types))
      and case when z < country_below then coalesce(b.country_code, '?') in (select cc from vis)
               else b.center && ST_MakeEnvelope(w - (e - w) * 0.15, s - (n - s) * 0.15, e + (e - w) * 0.15, n + (n - s) * 0.15, 4326) end
  ), k as (
    select cc, case when z < country_below or count(*) < 2 then 1 else greatest(1, least(count(*), 80, round(
      greatest((max(lng) - min(lng)) * 256 * 2 ^ z / 360, 1) *
      greatest((max(lat) - min(lat)) * 256 * 2 ^ z / 360 / cos(radians(avg(lat))), 1) / (greatest(group_px, 60) ^ 2))))::integer end as kk
    from pts group by cc
  ), cl as (
    select p.*, case when k.kk = 1 then 0 else ST_ClusterKMeans(p.center, k.kk) over (partition by p.cc) end as cid
    from pts p join k using (cc)
  )
  select avg(cl.lat), avg(cl.lng), count(*)::integer, cl.cc, min(cl.lng), min(cl.lat), max(cl.lng), max(cl.lat)
  from cl group by cl.cc, cl.cid
  limit 2000;
$$;
-- END overview
revoke execute on function public.bahnfrei_bath_overview from public, anon, authenticated;
grant execute on function public.bahnfrei_bath_overview to authenticated;
notify pgrst, 'reload schema';
