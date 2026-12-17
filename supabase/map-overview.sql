-- Bahnfrei: Kartenübersicht beim Herauszoomen (Bäder je Rasterzelle gezählt).
-- Einmal im SQL-Editor des Projekts zela-2027 ausführen. Legt nur eine Funktion an, ändert keine Daten.
drop function if exists public.bahnfrei_bath_grid(double precision, double precision, double precision, double precision, double precision);
create or replace function public.bahnfrei_bath_grid(w double precision, s double precision, e double precision, n double precision, cell double precision, types text[] default null)
returns table (lat double precision, lng double precision, cnt integer)
language sql stable set search_path = public, extensions as $$
  select avg(b.lat), avg(b.lng), count(*)::integer
  from public.bahnfrei_baths b
  where b.center && ST_MakeEnvelope(w, s, e, n, 4326) and b.status <> 'closed' and b.lat is not null and b.lng is not null
    and (types is null or cardinality(types) = 0 or b.type = any(types))
  group by floor(b.lng / greatest(cell, 0.02)), floor(b.lat / greatest(cell, 0.02))
  limit 5000;
$$;
revoke execute on function public.bahnfrei_bath_grid from public, anon, authenticated;
grant execute on function public.bahnfrei_bath_grid to authenticated;
notify pgrst, 'reload schema';
