-- Bahnfrei – Grundschema
--
-- Die Datenbank teilt sich das Supabase-Projekt mit zela-2027 (und popstop). Damit sich nichts überschneidet,
-- beginnt alles von Bahnfrei mit „bahnfrei_“ – wie zela-2027 mit „zela_“:
--   * Tabellen und Funktionen: public.bahnfrei_* (keine Schema-Freigabe im Dashboard nötig)
--   * Trigger auf auth.users: bahnfrei_on_auth_user_created, reagiert nur auf Registrierungen mit app = 'bahnfrei'
--   * Foto-Bucket „bahnfrei-photos“, Speicher-Regeln bahnfrei_*
--   * Rechte werden nur einzeln für Bahnfrei-Objekte vergeben, nie für „alles in public“
--   * Keine Edge Functions (zela-2027 hat „api“)
-- Ausführen im Supabase-SQL-Editor – NICHT mit `supabase db push` (die Migrationshistorie gehört
-- der GitHub-Verbindung von zela-2027). Meldet der Editor „already exists“: erst
-- supabase/reset-bahnfrei.sql ausführen, dann diese Datei noch einmal.
--
-- Grundsätze: private Profile, Standort wird nie gespeichert (nur das Bad des Check-ins),
-- Fotos nur für Freunde, Check-in-Regeln werden hier verbindlich geprüft.

create extension if not exists postgis with schema extensions;
set search_path = public, extensions;

-- ---------------------------------------------------------------------------
-- Profile
-- ---------------------------------------------------------------------------
create table public.bahnfrei_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null check (username ~ '^[A-Za-z0-9_.-]{3,24}$'),
  avatar_url text,
  created_at timestamptz not null default now()
);
create unique index bahnfrei_profiles_username_lower on public.bahnfrei_profiles (lower(username));

-- Private Einstellungen: sieht nur die Person selbst.
create table public.bahnfrei_profile_settings (
  user_id uuid primary key references public.bahnfrei_profiles (id) on delete cascade,
  home_city text,
  fav_type text,
  notif jsonb not null default '{"req":true,"friend":false,"badge":true,"incomplete":true,"season":true,"mail":true}',
  tos_accepted_at timestamptz,
  is_admin boolean not null default false
);

create or replace function public.bahnfrei_handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Nur Bahnfrei-Registrierungen; andere Apps im selben Projekt bleiben unberührt.
  if coalesce(new.raw_user_meta_data ->> 'app', '') <> 'bahnfrei' then
    return new;
  end if;
  insert into public.bahnfrei_profiles (id, username) values (new.id, new.raw_user_meta_data ->> 'username');
  insert into public.bahnfrei_profile_settings (user_id, tos_accepted_at)
  values (new.id, case when (new.raw_user_meta_data ->> 'tos_accepted')::boolean then now() end);
  return new;
end $$;
create trigger bahnfrei_on_auth_user_created after insert on auth.users
  for each row execute function public.bahnfrei_handle_new_user();

create or replace function public.bahnfrei_username_available(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.bahnfrei_profiles where lower(username) = lower(p_name));
$$;

create or replace function public.bahnfrei_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.bahnfrei_profile_settings where user_id = auth.uid()), false);
$$;

-- ---------------------------------------------------------------------------
-- Freundschaften (nur gegenseitig)
-- ---------------------------------------------------------------------------
create table public.bahnfrei_friendships (
  requester uuid not null references public.bahnfrei_profiles (id) on delete cascade,
  addressee uuid not null references public.bahnfrei_profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (requester, addressee),
  check (requester <> addressee)
);

create or replace function public.bahnfrei_are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.bahnfrei_friendships
    where status = 'accepted'
      and ((requester = a and addressee = b) or (requester = b and addressee = a))
  );
$$;

-- ---------------------------------------------------------------------------
-- Bäder (aus OpenStreetMap importiert, siehe scripts/import-osm.mjs)
-- ---------------------------------------------------------------------------
create table public.bahnfrei_baths (
  id text primary key,                       -- z. B. "way/123456"
  name text not null,
  type text not null check (type in ('hallen', 'frei', 'spass', 'therme', 'natur')),
  city text,
  region text,
  country_code char(2),
  continent text,
  geom geometry (Geometry, 4326) not null,   -- Fläche des Bades (Polygon) oder Punkt
  center geometry (Point, 4326),
  lat double precision,
  lng double precision,
  features text[] not null default '{}',
  seasonal boolean not null default false,
  access text,                               -- z. B. "Nur für Vereinsmitglieder"
  status text not null default 'open' check (status in ('open', 'seasonal_closed', 'closed')),
  osm_tags jsonb,
  updated_at timestamptz not null default now()
);
create index bahnfrei_baths_geom_idx on public.bahnfrei_baths using gist (geom);
create index bahnfrei_baths_center_idx on public.bahnfrei_baths using gist (center);

create or replace function public.bahnfrei_baths_set_center() returns trigger
language plpgsql set search_path = public, extensions as $$
begin
  new.center := ST_PointOnSurface(new.geom);
  new.lat := ST_Y(new.center);
  new.lng := ST_X(new.center);
  new.updated_at := now();
  return new;
end $$;
create trigger bahnfrei_baths_center before insert or update of geom on public.bahnfrei_baths
  for each row execute function public.bahnfrei_baths_set_center();

-- ---------------------------------------------------------------------------
-- Check-ins mit Bewertung
-- ---------------------------------------------------------------------------
create table public.bahnfrei_checkins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.bahnfrei_profiles (id) on delete cascade,
  bath_id text not null references public.bahnfrei_baths (id) on delete cascade,
  created_at timestamptz not null default now(),
  req jsonb not null,                        -- {overall 1–5, clean 1–5, temp, crowd}
  opt jsonb not null default '{}',           -- optionale Sterne
  act text[] not null default '{}',
  meters integer check (meters between 0 and 100000),
  dur integer check (dur between 0 and 1440),
  note text check (char_length(note) <= 500),
  feats text[] not null default '{}',
  first_in_bath boolean not null default false,
  suspicious boolean not null default false
);
create index bahnfrei_checkins_user_idx on public.bahnfrei_checkins (user_id, created_at desc);
create index bahnfrei_checkins_bath_idx on public.bahnfrei_checkins (bath_id);

-- Nach 7 Tagen nichts mehr ändern; Bad, Zeit und Person nie.
create or replace function public.bahnfrei_checkins_guard() returns trigger language plpgsql as $$
begin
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
create trigger bahnfrei_checkins_guard before update on public.bahnfrei_checkins
  for each row execute function public.bahnfrei_checkins_guard();

-- Ausstattung: ab 3 Personen mit derselben Angabe in die Bad-Daten übernehmen.
create or replace function public.bahnfrei_checkins_confirm_features() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.bahnfrei_baths b set features = (
    select coalesce(array_agg(distinct f), '{}')
    from (
      select unnest(b.features) f
      union
      select f from (
        select unnest(c.feats) f, c.user_id from public.bahnfrei_checkins c where c.bath_id = new.bath_id
      ) x group by f having count(distinct user_id) >= 3
    ) y
  ) where b.id = new.bath_id;
  return null;
end $$;
create trigger bahnfrei_checkins_features after insert or update of feats on public.bahnfrei_checkins
  for each row execute function public.bahnfrei_checkins_confirm_features();

-- ---------------------------------------------------------------------------
-- Check-in-Regeln (verbindlich). Fehlercodes = Text der Exception:
-- accuracy, too_far, cooldown, same_bath, missing_required, not_signed_in
-- ---------------------------------------------------------------------------
create or replace function public.bahnfrei_check_in(
  p_bath_id text, p_lat double precision, p_lng double precision, p_accuracy double precision,
  p_req jsonb, p_opt jsonb default '{}', p_act text[] default '{}', p_meters integer default null,
  p_dur integer default null, p_note text default null, p_feats text[] default '{}'
) returns public.bahnfrei_checkins
language plpgsql security definer set search_path = public, extensions as $$
declare
  me uuid := auth.uid();
  here geometry := ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326);
  b public.bahnfrei_baths;
  last_c public.bahnfrei_checkins;
  hours double precision;
  v_row public.bahnfrei_checkins;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  if p_accuracy is null or p_accuracy > 150 then raise exception 'accuracy'; end if;
  if (p_req ->> 'overall')::int not between 1 and 5 or (p_req ->> 'clean')::int not between 1 and 5
     or coalesce(p_req ->> 'temp', '') not in ('zu kalt', 'frisch', 'angenehm', 'warm', 'zu warm')
     or coalesce(p_req ->> 'crowd', '') not in ('leer', 'entspannt', 'voll', 'überfüllt') then
    raise exception 'missing_required';
  end if;

  select * into b from public.bahnfrei_baths where id = p_bath_id;
  if not found or not ST_DWithin(b.geom::geography, here::geography, 75) then
    raise exception 'too_far';
  end if;

  select * into last_c from public.bahnfrei_checkins where user_id = me order by created_at desc limit 1;
  if found and last_c.created_at > now() - interval '5 minutes' then
    raise exception 'cooldown' using detail = (last_c.created_at + interval '5 minutes')::text;
  end if;
  if exists (select 1 from public.bahnfrei_checkins where user_id = me and bath_id = p_bath_id
             and created_at > now() - interval '12 hours') then
    raise exception 'same_bath' using detail = (
      select (max(created_at) + interval '12 hours')::text from public.bahnfrei_checkins
      where user_id = me and bath_id = p_bath_id);
  end if;

  insert into public.bahnfrei_checkins (user_id, bath_id, req, opt, act, meters, dur, note, feats, first_in_bath, suspicious)
  values (
    me, p_bath_id, p_req, coalesce(p_opt, '{}'), coalesce(p_act, '{}'), p_meters, p_dur, p_note, coalesce(p_feats, '{}'),
    not exists (select 1 from public.bahnfrei_checkins where bath_id = p_bath_id),
    -- Unplausibler Sprung: schneller als 900 km/h seit dem letzten Check-in → markieren und prüfen.
    case when last_c.id is null then false else (
      ST_Distance((select center from public.bahnfrei_baths where id = last_c.bath_id)::geography, b.center::geography) / 1000
        / greatest(extract(epoch from now() - last_c.created_at) / 3600, 0.01) > 900
    ) end
  ) returning * into v_row;
  return v_row;
end $$;

create or replace function public.bahnfrei_undo_checkin(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from public.bahnfrei_checkins
  where id = p_id and user_id = auth.uid() and created_at > now() - interval '5 minutes';
  if not found then raise exception 'undo_window'; end if;
end $$;

-- ---------------------------------------------------------------------------
-- Bäder suchen
-- ---------------------------------------------------------------------------
create or replace function public.bahnfrei_baths_in_bbox(w double precision, s double precision, e double precision, n double precision, lim integer default 3000)
returns setof public.bahnfrei_baths language sql stable set search_path = public, extensions as $$
  select * from public.bahnfrei_baths
  where center && ST_MakeEnvelope(w, s, e, n, 4326) and status <> 'closed'
  limit lim;
$$;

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

create or replace function public.bahnfrei_nearby_baths(p_lat double precision, p_lng double precision, p_radius double precision default 75)
returns table (bath public.bahnfrei_baths, dist double precision)
language sql stable set search_path = public, extensions as $$
  select b, ST_Distance(b.geom::geography, ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography)
  from public.bahnfrei_baths b
  where ST_DWithin(b.geom::geography, ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography, p_radius)
    and b.status <> 'closed'
  order by 2;
$$;

create or replace function public.bahnfrei_nearest_bath(p_lat double precision, p_lng double precision)
returns table (bath public.bahnfrei_baths, dist double precision)
language sql stable set search_path = public, extensions as $$
  select b, ST_Distance(b.geom::geography, ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography)
  from public.bahnfrei_baths b where b.status <> 'closed'
  order by b.center <-> ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326) limit 1;
$$;

create or replace function public.bahnfrei_bath_shape(p_id text) returns jsonb
language sql stable set search_path = public, extensions as $$
  select ST_AsGeoJSON(geom)::jsonb from public.bahnfrei_baths where id = p_id;
$$;

-- Durchschnittswerte eines Bades aus deinen eigenen Bewertungen und denen deiner Freunde.
-- Ohne "security definer": Die Zugriffsregel auf checkins (eigene + Freunde) gilt auch hier.
create or replace function public.bahnfrei_bath_stats(p_id text) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object(
    'n', count(*),
    'overall', avg((req ->> 'overall')::numeric),
    'clean', avg((req ->> 'clean')::numeric),
    'temp', mode() within group (order by req ->> 'temp'),
    'crowd', mode() within group (order by req ->> 'crowd'),
    'opt', (
      select coalesce(jsonb_object_agg(k, a), '{}') from (
        select key k, avg(value::numeric) a
        from public.bahnfrei_checkins c2, jsonb_each_text(c2.opt)
        where c2.bath_id = p_id group by key
      ) o
    )
  ) from public.bahnfrei_checkins where bath_id = p_id;
$$;

-- ---------------------------------------------------------------------------
-- Fotos (privater Speicher, nur Freunde) und Meldungen
-- ---------------------------------------------------------------------------
create table public.bahnfrei_photos (
  id uuid primary key default gen_random_uuid(),
  checkin_id uuid not null references public.bahnfrei_checkins (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.bahnfrei_profiles (id) on delete cascade,
  path text not null unique,                 -- <user_id>/<checkin_id>/<uuid>.jpg im Bucket "bahnfrei-photos"
  no_people_confirmed boolean not null check (no_people_confirmed),
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.bahnfrei_photo_reports (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid not null references public.bahnfrei_photos (id) on delete cascade,
  reporter uuid not null default auth.uid() references public.bahnfrei_profiles (id) on delete cascade,
  reason text not null check (reason in ('person', 'kind', 'unangemessen', 'falsches_bad')),
  created_at timestamptz not null default now(),
  unique (photo_id, reporter)
);

-- „Person erkennbar“ oder „Kind“ blendet das Foto sofort aus, bis ein Admin prüft.
create or replace function public.bahnfrei_photo_reports_hide() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.reason in ('person', 'kind') then
    update public.bahnfrei_photos set hidden = true where id = new.photo_id;
  end if;
  return new;
end $$;
create trigger bahnfrei_photo_reports_hide after insert on public.bahnfrei_photo_reports
  for each row execute function public.bahnfrei_photo_reports_hide();

insert into storage.buckets (id, name, public) values ('bahnfrei-photos', 'bahnfrei-photos', false)
  on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Reaktionen, Merkliste, Vorschläge
-- ---------------------------------------------------------------------------
create table public.bahnfrei_reactions (
  checkin_id uuid not null references public.bahnfrei_checkins (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.bahnfrei_profiles (id) on delete cascade,
  emoji text not null check (emoji in ('🌊', '🥶', '👏')),
  primary key (checkin_id, user_id)
);

create table public.bahnfrei_bookmarks (
  user_id uuid not null default auth.uid() references public.bahnfrei_profiles (id) on delete cascade,
  bath_id text not null references public.bahnfrei_baths (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, bath_id)
);

create table public.bahnfrei_suggestions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.bahnfrei_profiles (id) on delete cascade,
  bath_id text references public.bahnfrei_baths (id) on delete cascade,
  kind text not null check (kind in ('new_bath', 'change', 'seasonal_closed', 'closed')),
  payload jsonb not null default '{}',
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  created_at timestamptz not null default now()
);

-- Konto löschen: Check-ins, Fotos-Einträge, Freundschaften usw. folgen per "on delete cascade".
-- Die Bilddateien löscht die App vorher über die Speicher-Schnittstelle (Supabase erlaubt kein
-- direktes Löschen in storage.objects per SQL).
create or replace function public.bahnfrei_delete_account() returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  delete from auth.users where id = auth.uid();
end $$;

-- ---------------------------------------------------------------------------
-- Zugriffsregeln (Row Level Security)
-- ---------------------------------------------------------------------------
alter table public.bahnfrei_profiles enable row level security;
alter table public.bahnfrei_profile_settings enable row level security;
alter table public.bahnfrei_friendships enable row level security;
alter table public.bahnfrei_baths enable row level security;
alter table public.bahnfrei_checkins enable row level security;
alter table public.bahnfrei_photos enable row level security;
alter table public.bahnfrei_photo_reports enable row level security;
alter table public.bahnfrei_reactions enable row level security;
alter table public.bahnfrei_bookmarks enable row level security;
alter table public.bahnfrei_suggestions enable row level security;

-- Name und Bild sehen alle Angemeldeten (für Freundessuche), mehr nicht.
create policy profiles_read on public.bahnfrei_profiles for select to authenticated using (true);
create policy profiles_update on public.bahnfrei_profiles for update to authenticated using (id = auth.uid());

create policy settings_read on public.bahnfrei_profile_settings for select to authenticated using (user_id = auth.uid());
create policy settings_update on public.bahnfrei_profile_settings for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Admin-Rechte kann man sich nicht selbst geben.
create or replace function public.bahnfrei_settings_guard() returns trigger language plpgsql as $$
begin
  -- Aus der App nur durch einen Admin; im SQL-Editor und mit dem Service-Schlüssel (keine Person) immer
  if auth.uid() is not null and not public.bahnfrei_is_admin() then new.is_admin := old.is_admin; end if;
  new.user_id := old.user_id;
  return new;
end $$;
create trigger bahnfrei_settings_guard before update on public.bahnfrei_profile_settings
  for each row execute function public.bahnfrei_settings_guard();

create policy friendships_read on public.bahnfrei_friendships for select to authenticated
  using (auth.uid() in (requester, addressee));
create policy friendships_request on public.bahnfrei_friendships for insert to authenticated
  with check (requester = auth.uid() and status = 'pending');
create policy friendships_accept on public.bahnfrei_friendships for update to authenticated
  using (addressee = auth.uid()) with check (addressee = auth.uid());
create policy friendships_delete on public.bahnfrei_friendships for delete to authenticated
  using (auth.uid() in (requester, addressee));

-- Bäder darf jede Person lesen (auch ohne Konto für die Karte); schreiben nur Admins und der Import.
create policy baths_read on public.bahnfrei_baths for select to anon, authenticated using (true);
create policy baths_admin on public.bahnfrei_baths for all to authenticated using (public.bahnfrei_is_admin()) with check (public.bahnfrei_is_admin());

-- Check-ins: eigene und die von Freunden. Neu nur über check_in(), löschen nur über undo_checkin().
create policy checkins_read on public.bahnfrei_checkins for select to authenticated
  using (user_id = auth.uid() or public.bahnfrei_are_friends(user_id, auth.uid()));
create policy checkins_update on public.bahnfrei_checkins for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy photos_read on public.bahnfrei_photos for select to authenticated
  using (user_id = auth.uid() or (not hidden and public.bahnfrei_are_friends(user_id, auth.uid())) or public.bahnfrei_is_admin());
create policy photos_insert on public.bahnfrei_photos for insert to authenticated
  with check (user_id = auth.uid() and exists (
    select 1 from public.bahnfrei_checkins c where c.id = checkin_id and c.user_id = auth.uid())
    and (select count(*) from public.bahnfrei_photos p where p.checkin_id = bahnfrei_photos.checkin_id) < 3);
create policy photos_delete on public.bahnfrei_photos for delete to authenticated using (user_id = auth.uid());
create policy photos_admin on public.bahnfrei_photos for update to authenticated using (public.bahnfrei_is_admin());

create policy reports_insert on public.bahnfrei_photo_reports for insert to authenticated
  with check (reporter = auth.uid() and exists (select 1 from public.bahnfrei_photos p where p.id = photo_id));
create policy reports_admin on public.bahnfrei_photo_reports for select to authenticated using (public.bahnfrei_is_admin());

create policy reactions_read on public.bahnfrei_reactions for select to authenticated
  using (exists (select 1 from public.bahnfrei_checkins c where c.id = checkin_id));
create policy reactions_write on public.bahnfrei_reactions for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and exists (select 1 from public.bahnfrei_checkins c where c.id = checkin_id));

create policy bookmarks_own on public.bahnfrei_bookmarks for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy suggestions_insert on public.bahnfrei_suggestions for insert to authenticated
  with check (user_id = auth.uid() and status = 'pending');
create policy suggestions_read on public.bahnfrei_suggestions for select to authenticated
  using (user_id = auth.uid() or public.bahnfrei_is_admin());
create policy suggestions_review on public.bahnfrei_suggestions for update to authenticated using (public.bahnfrei_is_admin());

-- Speicher: eigener Ordner <user_id>/…; lesen dürfen Besitzer und Freunde (ausgeblendete nur Besitzer).
create policy bahnfrei_photos_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'bahnfrei-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy bahnfrei_photos_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'bahnfrei-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy bahnfrei_photos_view on storage.objects for select to authenticated
  using (bucket_id = 'bahnfrei-photos' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or exists (select 1 from public.bahnfrei_photos p where p.path = name and not p.hidden
               and public.bahnfrei_are_friends(p.user_id, auth.uid()))
    or public.bahnfrei_is_admin()
  ));

-- Rechte nur für Bahnfrei-Objekte (nie „alles in public“ – dort liegen auch andere Apps).
-- Was erlaubt ist, entscheiden die RLS-Policies oben. Gäste (anon) dürfen nur Bäder lesen.
revoke all on public.bahnfrei_profiles, public.bahnfrei_profile_settings, public.bahnfrei_friendships, public.bahnfrei_baths, public.bahnfrei_checkins, public.bahnfrei_photos, public.bahnfrei_photo_reports, public.bahnfrei_reactions, public.bahnfrei_bookmarks, public.bahnfrei_suggestions from anon;
grant select on public.bahnfrei_baths to anon;
grant select, insert, update, delete on public.bahnfrei_profiles, public.bahnfrei_profile_settings, public.bahnfrei_friendships, public.bahnfrei_baths, public.bahnfrei_checkins, public.bahnfrei_photos, public.bahnfrei_photo_reports, public.bahnfrei_reactions, public.bahnfrei_bookmarks, public.bahnfrei_suggestions to authenticated;
grant all on public.bahnfrei_profiles, public.bahnfrei_profile_settings, public.bahnfrei_friendships, public.bahnfrei_baths, public.bahnfrei_checkins, public.bahnfrei_photos, public.bahnfrei_photo_reports, public.bahnfrei_reactions, public.bahnfrei_bookmarks, public.bahnfrei_suggestions to service_role;
-- Supabase gibt neue Funktionen in public automatisch frei: für Bahnfrei erst sperren, dann gezielt freigeben
revoke execute on function public.bahnfrei_are_friends, public.bahnfrei_bath_shape, public.bahnfrei_bath_stats, public.bahnfrei_bath_overview, public.bahnfrei_baths_in_bbox, public.bahnfrei_baths_set_center, public.bahnfrei_check_in, public.bahnfrei_checkins_confirm_features, public.bahnfrei_checkins_guard, public.bahnfrei_delete_account, public.bahnfrei_handle_new_user, public.bahnfrei_is_admin, public.bahnfrei_nearby_baths, public.bahnfrei_nearest_bath, public.bahnfrei_photo_reports_hide, public.bahnfrei_settings_guard, public.bahnfrei_undo_checkin, public.bahnfrei_username_available from public, anon, authenticated;

-- Funktionen freigeben
grant execute on function public.bahnfrei_check_in, public.bahnfrei_undo_checkin, public.bahnfrei_baths_in_bbox, public.bahnfrei_bath_overview, public.bahnfrei_nearby_baths,
  public.bahnfrei_nearest_bath, public.bahnfrei_bath_shape, public.bahnfrei_bath_stats, public.bahnfrei_username_available, public.bahnfrei_delete_account,
  public.bahnfrei_are_friends, public.bahnfrei_is_admin to authenticated;
grant execute on function public.bahnfrei_baths_in_bbox, public.bahnfrei_bath_shape, public.bahnfrei_username_available to anon;

-- ---------------------------------------------------------------------------
-- Titelbild je Bad (für alle sichtbar, jeder kann es ändern) – identisch mit bath-covers.sql
-- ---------------------------------------------------------------------------
-- BEGIN covers
create table if not exists public.bahnfrei_bath_covers (
  bath_id text primary key references public.bahnfrei_baths (id) on delete cascade,
  path text not null unique,
  user_id uuid not null references public.bahnfrei_profiles (id) on delete cascade,
  no_people_confirmed boolean not null check (no_people_confirmed),
  updated_at timestamptz not null default now()
);
alter table public.bahnfrei_bath_covers enable row level security;
drop policy if exists covers_read on public.bahnfrei_bath_covers;
create policy covers_read on public.bahnfrei_bath_covers for select to authenticated using (true);
revoke all on public.bahnfrei_bath_covers from anon, authenticated;
grant select on public.bahnfrei_bath_covers to authenticated;
grant all on public.bahnfrei_bath_covers to service_role;

-- Ersetzte Bilder: dürfen danach von jedem Angemeldeten gelöscht werden (Aufräumen der Datei)
create table if not exists public.bahnfrei_cover_trash (
  path text primary key,
  replaced_at timestamptz not null default now()
);
alter table public.bahnfrei_cover_trash enable row level security;
revoke all on public.bahnfrei_cover_trash from anon, authenticated;
grant all on public.bahnfrei_cover_trash to service_role;

-- Für die Speicher-Regeln: ist die Datei ein aktuelles oder ein ersetztes Titelbild?
create or replace function public.bahnfrei_cover_file(p_name text, p_replaced boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select case when p_replaced then exists (select 1 from bahnfrei_cover_trash t where t.path = p_name)
              else exists (select 1 from bahnfrei_bath_covers c where c.path = p_name) end;
$$;

-- Setzen/ersetzen nur über diese Funktion; gibt den Pfad des alten Bildes zurück (zum Löschen der Datei)
create or replace function public.bahnfrei_set_bath_cover(p_bath text, p_path text) returns text
language plpgsql security definer set search_path = public as $$
declare old text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_path is null or p_path not like auth.uid()::text || '/covers/%' or p_path like '%..%' then raise exception 'bad_path'; end if;
  if not exists (select 1 from bahnfrei_baths where id = p_bath) then raise exception 'unknown_bath'; end if;
  select path into old from bahnfrei_bath_covers where bath_id = p_bath for update;
  insert into bahnfrei_bath_covers (bath_id, path, user_id, no_people_confirmed, updated_at)
  values (p_bath, p_path, auth.uid(), true, now())
  on conflict (bath_id) do update set path = excluded.path, user_id = excluded.user_id, no_people_confirmed = true, updated_at = now();
  if old is not null and old <> p_path then
    insert into bahnfrei_cover_trash (path) values (old) on conflict do nothing;
    return old;
  end if;
  return null;
end $$;

create or replace function public.bahnfrei_remove_bath_cover(p_bath text) returns text
language plpgsql security definer set search_path = public as $$
declare old text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  delete from bahnfrei_bath_covers where bath_id = p_bath returning path into old;
  if old is not null then insert into bahnfrei_cover_trash (path) values (old) on conflict do nothing; end if;
  return old;
end $$;

revoke execute on function public.bahnfrei_set_bath_cover, public.bahnfrei_remove_bath_cover, public.bahnfrei_cover_file from public, anon, authenticated;
grant execute on function public.bahnfrei_set_bath_cover, public.bahnfrei_remove_bath_cover, public.bahnfrei_cover_file to authenticated;

-- Speicher: aktuelle Titelbilder darf jeder Angemeldete sehen; ersetzte darf jeder löschen
drop policy if exists bahnfrei_covers_view on storage.objects;
create policy bahnfrei_covers_view on storage.objects for select to authenticated
  using (bucket_id = 'bahnfrei-photos' and (storage.foldername(name))[2] = 'covers'
         and (public.bahnfrei_cover_file(name, false) or public.bahnfrei_cover_file(name, true)));
drop policy if exists bahnfrei_covers_delete_replaced on storage.objects;
create policy bahnfrei_covers_delete_replaced on storage.objects for delete to authenticated
  using (bucket_id = 'bahnfrei-photos' and (storage.foldername(name))[2] = 'covers' and public.bahnfrei_cover_file(name, true));
-- END covers

-- ---------------------------------------------------------------------------
-- Admin-Bereich – identisch mit admin.sql
-- ---------------------------------------------------------------------------
-- BEGIN admin
-- Admin-Rechte: im SQL-Editor immer; aus der App nur durch einen Admin (über bahnfrei_set_admin)
create or replace function public.bahnfrei_settings_guard() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and not public.bahnfrei_is_admin() then new.is_admin := old.is_admin; end if;
  new.user_id := old.user_id;
  return new;
end $$;

-- Alle Admins (nur für Admins)
create or replace function public.bahnfrei_admins() returns table (id uuid, username text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not bahnfrei_is_admin() then raise exception 'not_admin'; end if;
  return query select p.id, p.username from bahnfrei_profiles p join bahnfrei_profile_settings s on s.user_id = p.id
    where s.is_admin order by lower(p.username);
end $$;

-- Admin-Rechte geben oder nehmen; der letzte Admin bleibt
create or replace function public.bahnfrei_set_admin(p_user uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not bahnfrei_is_admin() then raise exception 'not_admin'; end if;
  if not p_on and (select count(*) from bahnfrei_profile_settings where is_admin and user_id <> p_user) = 0 then
    raise exception 'last_admin';
  end if;
  update bahnfrei_profile_settings set is_admin = p_on where user_id = p_user;
  if not found then raise exception 'unknown_user'; end if;
end $$;

-- Vorschlag annehmen (und gleich übernehmen) oder ablehnen. p_changes überschreibt Felder aus dem Vorschlag.
create or replace function public.bahnfrei_review_suggestion(p_id uuid, p_accept boolean, p_changes jsonb default '{}') returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  s bahnfrei_suggestions;
  d jsonb;
  new_id text;
  pt geometry;
  near record;
begin
  if not bahnfrei_is_admin() then raise exception 'not_admin'; end if;
  select * into s from bahnfrei_suggestions where id = p_id for update;
  if not found then raise exception 'unknown_suggestion'; end if;
  if s.status <> 'pending' then raise exception 'already_reviewed'; end if;
  if not p_accept then
    update bahnfrei_suggestions set status = 'rejected' where id = p_id;
    return null;
  end if;
  d := s.payload || coalesce(p_changes, '{}');
  if s.kind = 'change' then
    update bahnfrei_baths set
      name = coalesce(nullif(trim(d ->> 'name'), ''), name),
      type = coalesce(nullif(d ->> 'type', ''), type),
      city = case when d ? 'city' then nullif(trim(d ->> 'city'), '') else city end,
      updated_at = now()
    where id = s.bath_id;
    new_id := s.bath_id;
  elsif s.kind = 'seasonal_closed' then
    update bahnfrei_baths set status = 'seasonal_closed', seasonal = true, updated_at = now() where id = s.bath_id;
    new_id := s.bath_id;
  elsif s.kind = 'closed' then
    update bahnfrei_baths set status = 'closed', updated_at = now() where id = s.bath_id;
    new_id := s.bath_id;
  elsif s.kind = 'new_bath' then
    if d -> 'point' is null or jsonb_typeof(d -> 'point') <> 'object' then raise exception 'no_position'; end if;
    pt := ST_SetSRID(ST_MakePoint((d -> 'point' ->> 'lng')::double precision, (d -> 'point' ->> 'lat')::double precision), 4326);
    -- Land und Kontinent vom nächsten bekannten Bad übernehmen
    select b.country_code, b.continent, b.region into near from bahnfrei_baths b where b.center is not null order by b.center <-> pt limit 1;
    new_id := 'user/' || replace(s.id::text, '-', '');
    insert into bahnfrei_baths (id, name, type, city, region, country_code, continent, geom)
    values (new_id, trim(d ->> 'name'), coalesce(nullif(d ->> 'type', ''), 'frei'), nullif(trim(d ->> 'city'), ''), near.region, near.country_code, near.continent, pt);
    update bahnfrei_suggestions set bath_id = new_id where id = p_id;
  end if;
  update bahnfrei_suggestions set status = 'accepted' where id = p_id;
  return new_id;
end $$;

revoke execute on function public.bahnfrei_admins, public.bahnfrei_set_admin, public.bahnfrei_review_suggestion from public, anon, authenticated;
grant execute on function public.bahnfrei_admins, public.bahnfrei_set_admin, public.bahnfrei_review_suggestion to authenticated;
-- END admin

-- ---------------------------------------------------------------------------
-- Doppelte Bäder zusammenlegen – identisch mit dedupe-baths.sql
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- Absicherung – identisch mit hardening.sql
-- ---------------------------------------------------------------------------
-- BEGIN hardening
-- 1. Freundschaften: Personen und Zeitpunkt bleiben, „angenommen“ bleibt angenommen
create or replace function public.bahnfrei_friendships_guard() returns trigger language plpgsql as $$
begin
  if new.requester <> old.requester or new.addressee <> old.addressee or new.created_at <> old.created_at
     or (old.status = 'accepted' and new.status <> 'accepted') then
    raise exception 'friendship_locked';
  end if;
  return new;
end $$;
drop trigger if exists bahnfrei_friendships_guard on public.bahnfrei_friendships;
create trigger bahnfrei_friendships_guard before update on public.bahnfrei_friendships
  for each row execute function public.bahnfrei_friendships_guard();

-- 2. Nur für die eigenen Freundschaften (die Zugriffsregeln fragen immer mit der eigenen ID);
--    ohne angemeldete Person (SQL-Editor, Service-Schlüssel) wie bisher
create or replace function public.bahnfrei_are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select (auth.uid() is null or auth.uid() in (a, b)) and exists (
    select 1 from public.bahnfrei_friendships
    where status = 'accepted'
      and ((requester = a and addressee = b) or (requester = b and addressee = a))
  );
$$;

-- 3. Gültige Bewertung. Die Listen entsprechen src/api/types.ts (ein Test prüft das).
create or replace function public.bahnfrei_checkin_ok(p_req jsonb, p_opt jsonb, p_act text[], p_feats text[]) returns boolean
language sql immutable set search_path = public as $$
  select coalesce(
    jsonb_typeof(p_req) = 'object'
    and coalesce(p_req ->> 'overall', '') in ('1', '2', '3', '4', '5')
    and coalesce(p_req ->> 'clean', '') in ('1', '2', '3', '4', '5')
    and coalesce(p_req ->> 'temp', '') in ('zu kalt', 'frisch', 'angenehm', 'warm', 'zu warm')
    and coalesce(p_req ->> 'crowd', '') in ('leer', 'entspannt', 'voll', 'überfüllt')
    and jsonb_typeof(p_opt) = 'object'
    and not exists (
      select 1 from jsonb_each(p_opt) e
      where e.key not in ('Bahnen zum Schwimmen', 'Umkleiden & Duschen', 'Personal & Aufsicht', 'Preis-Leistung',
                          'Gastronomie / Kiosk', 'Liegewiese / Ruhebereich', 'Barrierefreiheit')
         or not (case when jsonb_typeof(e.value) = 'number' then (e.value)::numeric in (1, 2, 3, 4, 5) else false end))
    and p_act <@ array['Bahnen geschwommen', 'geplanscht', 'Rutsche', 'Sprungturm', '10-m-Turm', 'Sauna', 'Wellness', 'mit Kindern']::text[]
    and p_feats <@ array['Sportbecken 25 m', 'Sportbecken 50 m', 'Sprungturm 1/3/5 m', 'Sprungturm 1/3/5/10 m', 'Rutsche',
                         'Wellenbecken', 'Außenbecken', 'Sauna', 'Kinderbecken', 'Spind mit Münze/Chip']::text[]
    and cardinality(p_act) <= 20 and cardinality(p_feats) <= 20,
  false);
$$;
alter table public.bahnfrei_checkins drop constraint if exists bahnfrei_checkins_valid;
-- „not valid“: bestehende Zeilen bleiben, ab jetzt wird jede neue und jede geänderte Zeile geprüft
alter table public.bahnfrei_checkins add constraint bahnfrei_checkins_valid
  check (public.bahnfrei_checkin_ok(req, opt, act, feats)) not valid;

-- 4. Vorschläge begrenzen (jeder neue Vorschlag benachrichtigt alle Admins)
create or replace function public.bahnfrei_suggestions_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if pg_column_size(new.payload) > 4000 then raise exception 'suggestion_too_long'; end if;
  if (select count(*) from bahnfrei_suggestions where user_id = new.user_id and status = 'pending') >= 20 then
    raise exception 'too_many_suggestions';
  end if;
  return new;
end $$;
drop trigger if exists bahnfrei_suggestions_limit on public.bahnfrei_suggestions;
create trigger bahnfrei_suggestions_limit before insert on public.bahnfrei_suggestions
  for each row execute function public.bahnfrei_suggestions_limit();

-- 5. Admins: Bäder bearbeiten ja, löschen nein (Löschen nähme alle Check-ins dort mit).
--    Neue Bäder legt bahnfrei_review_suggestion an, die Import-Skripte arbeiten mit dem Service-Schlüssel.
drop policy if exists baths_admin on public.bahnfrei_baths;
create policy baths_admin on public.bahnfrei_baths for update to authenticated
  using (public.bahnfrei_is_admin()) with check (public.bahnfrei_is_admin());

-- 6. Speicher: nur die verkleinerten JPEG-Fotos der App
update storage.buckets set file_size_limit = 5242880, allowed_mime_types = array['image/jpeg']
  where id = 'bahnfrei-photos';

revoke execute on function public.bahnfrei_friendships_guard, public.bahnfrei_suggestions_limit from public, anon, authenticated;
-- in der Prüfregel der Tabelle; braucht jede Person, die eincheckt
revoke execute on function public.bahnfrei_checkin_ok from public, anon;
grant execute on function public.bahnfrei_checkin_ok to authenticated, service_role;
-- END hardening

-- ---------------------------------------------------------------------------
-- Weniger Anfragen – identisch mit perf.sql
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- Check-ins nachreichen (offline) – identisch mit streak-offline.sql
-- ---------------------------------------------------------------------------
-- BEGIN checkin-offline
drop function if exists public.bahnfrei_check_in(text, double precision, double precision, double precision, jsonb, jsonb, text[], integer, integer, text, text[]);
create or replace function public.bahnfrei_check_in(
  p_bath_id text, p_lat double precision, p_lng double precision, p_accuracy double precision,
  p_req jsonb, p_opt jsonb default '{}', p_act text[] default '{}', p_meters integer default null,
  p_dur integer default null, p_note text default null, p_feats text[] default '{}', p_at timestamptz default null
) returns public.bahnfrei_checkins
language plpgsql security definer set search_path = public, extensions as $$
declare
  me uuid := auth.uid();
  at_ timestamptz := coalesce(p_at, now());
  here geometry := ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326);
  b public.bahnfrei_baths;
  last_c public.bahnfrei_checkins;
  v_row public.bahnfrei_checkins;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  if at_ < now() - interval '72 hours' or at_ > now() + interval '5 minutes' then raise exception 'offline_too_old'; end if;
  if p_accuracy is null or p_accuracy > 150 then raise exception 'accuracy'; end if;
  if (p_req ->> 'overall')::int not between 1 and 5 or (p_req ->> 'clean')::int not between 1 and 5
     or coalesce(p_req ->> 'temp', '') not in ('zu kalt', 'frisch', 'angenehm', 'warm', 'zu warm')
     or coalesce(p_req ->> 'crowd', '') not in ('leer', 'entspannt', 'voll', 'überfüllt') then
    raise exception 'missing_required';
  end if;

  select * into b from public.bahnfrei_baths where id = p_bath_id;
  if not found or not ST_DWithin(b.geom::geography, here::geography, 75) then
    raise exception 'too_far';
  end if;

  -- 5 Minuten Abstand zum zeitlich nächsten eigenen Check-in (davor oder danach – nachgereichte liegen dazwischen)
  select * into last_c from public.bahnfrei_checkins where user_id = me
    order by abs(extract(epoch from created_at - at_)) limit 1;
  if found and abs(extract(epoch from last_c.created_at - at_)) < 300 then
    raise exception 'cooldown' using detail = (last_c.created_at + interval '5 minutes')::text;
  end if;
  if exists (select 1 from public.bahnfrei_checkins where user_id = me and bath_id = p_bath_id
             and created_at > at_ - interval '12 hours' and created_at < at_ + interval '12 hours') then
    raise exception 'same_bath' using detail = (
      select (max(created_at) + interval '12 hours')::text from public.bahnfrei_checkins
      where user_id = me and bath_id = p_bath_id);
  end if;
  -- für die Sprung-Prüfung: der letzte Check-in vor diesem Zeitpunkt
  select * into last_c from public.bahnfrei_checkins where user_id = me and created_at < at_ order by created_at desc limit 1;

  insert into public.bahnfrei_checkins (user_id, bath_id, created_at, req, opt, act, meters, dur, note, feats, first_in_bath, suspicious)
  values (
    me, p_bath_id, at_, p_req, coalesce(p_opt, '{}'), coalesce(p_act, '{}'), p_meters, p_dur, p_note, coalesce(p_feats, '{}'),
    not exists (select 1 from public.bahnfrei_checkins where bath_id = p_bath_id),
    -- Unplausibler Sprung: schneller als 900 km/h seit dem letzten Check-in → markieren und prüfen.
    case when last_c.id is null then false else (
      ST_Distance((select center from public.bahnfrei_baths where id = last_c.bath_id)::geography, b.center::geography) / 1000
        / greatest(extract(epoch from at_ - last_c.created_at) / 3600, 0.01) > 900
    ) end
  ) returning * into v_row;
  return v_row;
end $$;
revoke execute on function public.bahnfrei_check_in from public, anon, authenticated;
grant execute on function public.bahnfrei_check_in to authenticated;
-- END checkin-offline
