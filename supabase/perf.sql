-- Bahnfrei – weniger Anfragen, weniger Daten (Dezember 2026)
-- Einmal im SQL-Editor ausführen. Kann gefahrlos mehrfach ausgeführt werden. Nur bahnfrei_*-Objekte.
-- Ohne diese Datei läuft die App weiter wie bisher (sie fällt auf die alten Abfragen zurück).
--
-- bahnfrei_pins:        alle Bäder im Kartenausschnitt in EINER Antwort, als kompakte Liste ohne Fläche und OSM-Rohdaten
-- bahnfrei_bath_detail: Bad, Fläche, Bewertungen, Freunde und Titelbild in EINER Antwort (statt 5 Anfragen)

set search_path = public, extensions;

-- BEGIN perf
-- [id, name, type, lat, lng, city, region, country_code, continent, features, seasonal, access, status]
create or replace function public.bahnfrei_pins(w double precision, s double precision, e double precision, n double precision)
returns jsonb language sql stable set search_path = public, extensions as $$
  select coalesce(jsonb_agg(jsonb_build_array(id, name, type, round(lat::numeric, 6), round(lng::numeric, 6), city, region,
    country_code, continent, features, seasonal, access, status)), '[]'::jsonb)
  from (select * from public.bahnfrei_baths
        where center && ST_MakeEnvelope(w, s, e, n, 4326) and status <> 'closed' limit 5000) b;
$$;

-- Ohne "security definer": Check-ins und Bewertungen nur von dir und deinen Freunden (Zugriffsregeln gelten)
create or replace function public.bahnfrei_bath_detail(p_id text) returns jsonb
language sql stable set search_path = public, extensions as $$
  select jsonb_build_object(
    'b', jsonb_build_object('id', b.id, 'name', b.name, 'type', b.type, 'lat', b.lat, 'lng', b.lng, 'city', b.city, 'region', b.region,
      'country_code', b.country_code, 'continent', b.continent, 'features', b.features, 'seasonal', b.seasonal, 'access', b.access, 'status', b.status),
    'shape', ST_AsGeoJSON(b.geom, 6)::jsonb,
    'stats', public.bahnfrei_bath_stats(p_id),
    'friends', (select coalesce(jsonb_agg(distinct jsonb_build_object('id', p.id, 'username', p.username)), '[]'::jsonb)
                from public.bahnfrei_checkins c join public.bahnfrei_profiles p on p.id = c.user_id
                where c.bath_id = p_id and c.user_id <> auth.uid()),
    'cover', (select jsonb_build_object('path', cv.path, 'user_id', cv.user_id, 'username', p.username, 'updated_at', cv.updated_at)
              from public.bahnfrei_bath_covers cv left join public.bahnfrei_profiles p on p.id = cv.user_id where cv.bath_id = p_id)
  ) from public.bahnfrei_baths b where b.id = p_id;
$$;

revoke execute on function public.bahnfrei_pins, public.bahnfrei_bath_detail from public, anon, authenticated;
grant execute on function public.bahnfrei_pins, public.bahnfrei_bath_detail to authenticated;
-- END perf

select to_regproc('public.bahnfrei_pins') is not null and to_regproc('public.bahnfrei_bath_detail') is not null as eingerichtet;
