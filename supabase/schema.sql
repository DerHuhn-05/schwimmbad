-- Bahnfrei – Grundschema
--
-- Die Datenbank teilt sich das Supabase-Projekt mit zela-2027. Damit sich nichts überschneidet:
--   * Alles liegt im eigenen Schema "bahnfrei" (zela-2027 nutzt bahnfrei.zela_*).
--   * Der Trigger auf auth.users heißt bahnfrei_on_auth_user_created und reagiert nur auf
--     Registrierungen mit raw_user_meta_data.app = 'bahnfrei'.
--   * Der Foto-Bucket heißt "bahnfrei-photos", alle Storage-Policies beginnen mit "bahnfrei_".
--   * Keine Edge Functions (zela-2027 hat "api").
-- Meldet der SQL-Editor „relation "profiles" already exists“, ist Bahnfrei schon (teilweise) angelegt:
-- erst supabase/reset-bahnfrei.sql ausführen, dann diese Datei noch einmal.
-- Ausführen im Supabase-SQL-Editor – NICHT mit `supabase db push` (die Migrationshistorie
-- gehört der GitHub-Verbindung von zela-2027). Danach in den API-Einstellungen
-- "bahnfrei" zu den Exposed schemas hinzufügen.
--
-- Grundsätze: private Profile, Standort wird nie gespeichert (nur das Bad des Check-ins),
-- Fotos nur für Freunde, Check-in-Regeln werden hier verbindlich geprüft.

create extension if not exists postgis with schema extensions;
create schema if not exists bahnfrei;
set search_path = bahnfrei, extensions;

-- ---------------------------------------------------------------------------
-- Profile
-- ---------------------------------------------------------------------------
create table bahnfrei.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null check (username ~ '^[A-Za-z0-9_.-]{3,24}$'),
  avatar_url text,
  created_at timestamptz not null default now()
);
create unique index profiles_username_lower on bahnfrei.profiles (lower(username));

-- Private Einstellungen: sieht nur die Person selbst.
create table bahnfrei.profile_settings (
  user_id uuid primary key references bahnfrei.profiles (id) on delete cascade,
  home_city text,
  fav_type text,
  notif jsonb not null default '{"req":true,"friend":false,"badge":true,"incomplete":true,"season":true,"mail":true}',
  tos_accepted_at timestamptz,
  is_admin boolean not null default false
);

create or replace function bahnfrei.handle_new_user() returns trigger
language plpgsql security definer set search_path = bahnfrei as $$
begin
  -- Nur Bahnfrei-Registrierungen; andere Apps im selben Projekt bleiben unberührt.
  if coalesce(new.raw_user_meta_data ->> 'app', '') <> 'bahnfrei' then
    return new;
  end if;
  insert into bahnfrei.profiles (id, username) values (new.id, new.raw_user_meta_data ->> 'username');
  insert into bahnfrei.profile_settings (user_id, tos_accepted_at)
  values (new.id, case when (new.raw_user_meta_data ->> 'tos_accepted')::boolean then now() end);
  return new;
end $$;
create trigger bahnfrei_on_auth_user_created after insert on auth.users
  for each row execute function bahnfrei.handle_new_user();

create or replace function bahnfrei.username_available(p_name text) returns boolean
language sql stable security definer set search_path = bahnfrei as $$
  select not exists (select 1 from bahnfrei.profiles where lower(username) = lower(p_name));
$$;

create or replace function bahnfrei.is_admin() returns boolean
language sql stable security definer set search_path = bahnfrei as $$
  select coalesce((select is_admin from bahnfrei.profile_settings where user_id = auth.uid()), false);
$$;

-- ---------------------------------------------------------------------------
-- Freundschaften (nur gegenseitig)
-- ---------------------------------------------------------------------------
create table bahnfrei.friendships (
  requester uuid not null references bahnfrei.profiles (id) on delete cascade,
  addressee uuid not null references bahnfrei.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (requester, addressee),
  check (requester <> addressee)
);

create or replace function bahnfrei.are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = bahnfrei as $$
  select exists (
    select 1 from bahnfrei.friendships
    where status = 'accepted'
      and ((requester = a and addressee = b) or (requester = b and addressee = a))
  );
$$;

-- ---------------------------------------------------------------------------
-- Bäder (aus OpenStreetMap importiert, siehe scripts/import-osm.mjs)
-- ---------------------------------------------------------------------------
create table bahnfrei.baths (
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
create index baths_geom_idx on bahnfrei.baths using gist (geom);
create index baths_center_idx on bahnfrei.baths using gist (center);

create or replace function bahnfrei.baths_set_center() returns trigger
language plpgsql set search_path = bahnfrei, extensions as $$
begin
  new.center := ST_PointOnSurface(new.geom);
  new.lat := ST_Y(new.center);
  new.lng := ST_X(new.center);
  new.updated_at := now();
  return new;
end $$;
create trigger baths_center before insert or update of geom on bahnfrei.baths
  for each row execute function bahnfrei.baths_set_center();

-- ---------------------------------------------------------------------------
-- Check-ins mit Bewertung
-- ---------------------------------------------------------------------------
create table bahnfrei.checkins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references bahnfrei.profiles (id) on delete cascade,
  bath_id text not null references bahnfrei.baths (id) on delete cascade,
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
create index checkins_user_idx on bahnfrei.checkins (user_id, created_at desc);
create index checkins_bath_idx on bahnfrei.checkins (bath_id);

-- Nach 7 Tagen nichts mehr ändern; Bad, Zeit und Person nie.
create or replace function bahnfrei.checkins_guard() returns trigger language plpgsql as $$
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
create trigger checkins_guard before update on bahnfrei.checkins
  for each row execute function bahnfrei.checkins_guard();

-- Ausstattung: ab 3 Personen mit derselben Angabe in die Bad-Daten übernehmen.
create or replace function bahnfrei.checkins_confirm_features() returns trigger
language plpgsql security definer set search_path = bahnfrei as $$
begin
  update bahnfrei.baths b set features = (
    select coalesce(array_agg(distinct f), '{}')
    from (
      select unnest(b.features) f
      union
      select f from (
        select unnest(c.feats) f, c.user_id from bahnfrei.checkins c where c.bath_id = new.bath_id
      ) x group by f having count(distinct user_id) >= 3
    ) y
  ) where b.id = new.bath_id;
  return null;
end $$;
create trigger checkins_features after insert or update of feats on bahnfrei.checkins
  for each row execute function bahnfrei.checkins_confirm_features();

-- ---------------------------------------------------------------------------
-- Check-in-Regeln (verbindlich). Fehlercodes = Text der Exception:
-- accuracy, too_far, cooldown, same_bath, missing_required, not_signed_in
-- ---------------------------------------------------------------------------
create or replace function bahnfrei.check_in(
  p_bath_id text, p_lat double precision, p_lng double precision, p_accuracy double precision,
  p_req jsonb, p_opt jsonb default '{}', p_act text[] default '{}', p_meters integer default null,
  p_dur integer default null, p_note text default null, p_feats text[] default '{}'
) returns bahnfrei.checkins
language plpgsql security definer set search_path = bahnfrei, extensions as $$
declare
  me uuid := auth.uid();
  here geometry := ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326);
  b bahnfrei.baths;
  last_c bahnfrei.checkins;
  hours double precision;
  v_row bahnfrei.checkins;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  if p_accuracy is null or p_accuracy > 150 then raise exception 'accuracy'; end if;
  if (p_req ->> 'overall')::int not between 1 and 5 or (p_req ->> 'clean')::int not between 1 and 5
     or coalesce(p_req ->> 'temp', '') not in ('zu kalt', 'frisch', 'angenehm', 'warm', 'zu warm')
     or coalesce(p_req ->> 'crowd', '') not in ('leer', 'entspannt', 'voll', 'überfüllt') then
    raise exception 'missing_required';
  end if;

  select * into b from bahnfrei.baths where id = p_bath_id;
  if not found or not ST_DWithin(b.geom::geography, here::geography, 75) then
    raise exception 'too_far';
  end if;

  select * into last_c from bahnfrei.checkins where user_id = me order by created_at desc limit 1;
  if found and last_c.created_at > now() - interval '5 minutes' then
    raise exception 'cooldown' using detail = (last_c.created_at + interval '5 minutes')::text;
  end if;
  if exists (select 1 from bahnfrei.checkins where user_id = me and bath_id = p_bath_id
             and created_at > now() - interval '12 hours') then
    raise exception 'same_bath' using detail = (
      select (max(created_at) + interval '12 hours')::text from bahnfrei.checkins
      where user_id = me and bath_id = p_bath_id);
  end if;

  insert into bahnfrei.checkins (user_id, bath_id, req, opt, act, meters, dur, note, feats, first_in_bath, suspicious)
  values (
    me, p_bath_id, p_req, coalesce(p_opt, '{}'), coalesce(p_act, '{}'), p_meters, p_dur, p_note, coalesce(p_feats, '{}'),
    not exists (select 1 from bahnfrei.checkins where bath_id = p_bath_id),
    -- Unplausibler Sprung: schneller als 900 km/h seit dem letzten Check-in → markieren und prüfen.
    case when last_c.id is null then false else (
      ST_Distance((select center from bahnfrei.baths where id = last_c.bath_id)::geography, b.center::geography) / 1000
        / greatest(extract(epoch from now() - last_c.created_at) / 3600, 0.01) > 900
    ) end
  ) returning * into v_row;
  return v_row;
end $$;

create or replace function bahnfrei.undo_checkin(p_id uuid) returns void
language plpgsql security definer set search_path = bahnfrei as $$
begin
  delete from bahnfrei.checkins
  where id = p_id and user_id = auth.uid() and created_at > now() - interval '5 minutes';
  if not found then raise exception 'undo_window'; end if;
end $$;

-- ---------------------------------------------------------------------------
-- Bäder suchen
-- ---------------------------------------------------------------------------
create or replace function bahnfrei.baths_in_bbox(w double precision, s double precision, e double precision, n double precision, lim integer default 3000)
returns setof bahnfrei.baths language sql stable set search_path = bahnfrei, extensions as $$
  select * from bahnfrei.baths
  where center && ST_MakeEnvelope(w, s, e, n, 4326) and status <> 'closed'
  limit lim;
$$;

create or replace function bahnfrei.nearby_baths(p_lat double precision, p_lng double precision, p_radius double precision default 75)
returns table (bath bahnfrei.baths, dist double precision)
language sql stable set search_path = bahnfrei, extensions as $$
  select b, ST_Distance(b.geom::geography, ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography)
  from bahnfrei.baths b
  where ST_DWithin(b.geom::geography, ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography, p_radius)
    and b.status <> 'closed'
  order by 2;
$$;

create or replace function bahnfrei.nearest_bath(p_lat double precision, p_lng double precision)
returns table (bath bahnfrei.baths, dist double precision)
language sql stable set search_path = bahnfrei, extensions as $$
  select b, ST_Distance(b.geom::geography, ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography)
  from bahnfrei.baths b where b.status <> 'closed'
  order by b.center <-> ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326) limit 1;
$$;

create or replace function bahnfrei.bath_shape(p_id text) returns jsonb
language sql stable set search_path = bahnfrei, extensions as $$
  select ST_AsGeoJSON(geom)::jsonb from bahnfrei.baths where id = p_id;
$$;

-- Durchschnittswerte eines Bades aus deinen eigenen Bewertungen und denen deiner Freunde.
-- Ohne "security definer": Die Zugriffsregel auf checkins (eigene + Freunde) gilt auch hier.
create or replace function bahnfrei.bath_stats(p_id text) returns jsonb
language sql stable set search_path = bahnfrei as $$
  select jsonb_build_object(
    'n', count(*),
    'overall', avg((req ->> 'overall')::numeric),
    'clean', avg((req ->> 'clean')::numeric),
    'temp', mode() within group (order by req ->> 'temp'),
    'crowd', mode() within group (order by req ->> 'crowd'),
    'opt', (
      select coalesce(jsonb_object_agg(k, a), '{}') from (
        select key k, avg(value::numeric) a
        from bahnfrei.checkins c2, jsonb_each_text(c2.opt)
        where c2.bath_id = p_id group by key
      ) o
    )
  ) from bahnfrei.checkins where bath_id = p_id;
$$;

-- ---------------------------------------------------------------------------
-- Fotos (privater Speicher, nur Freunde) und Meldungen
-- ---------------------------------------------------------------------------
create table bahnfrei.photos (
  id uuid primary key default gen_random_uuid(),
  checkin_id uuid not null references bahnfrei.checkins (id) on delete cascade,
  user_id uuid not null default auth.uid() references bahnfrei.profiles (id) on delete cascade,
  path text not null unique,                 -- <user_id>/<checkin_id>/<uuid>.jpg im Bucket "bahnfrei-photos"
  no_people_confirmed boolean not null check (no_people_confirmed),
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);

create table bahnfrei.photo_reports (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid not null references bahnfrei.photos (id) on delete cascade,
  reporter uuid not null default auth.uid() references bahnfrei.profiles (id) on delete cascade,
  reason text not null check (reason in ('person', 'kind', 'unangemessen', 'falsches_bad')),
  created_at timestamptz not null default now(),
  unique (photo_id, reporter)
);

-- „Person erkennbar“ oder „Kind“ blendet das Foto sofort aus, bis ein Admin prüft.
create or replace function bahnfrei.photo_reports_hide() returns trigger
language plpgsql security definer set search_path = bahnfrei as $$
begin
  if new.reason in ('person', 'kind') then
    update bahnfrei.photos set hidden = true where id = new.photo_id;
  end if;
  return new;
end $$;
create trigger photo_reports_hide after insert on bahnfrei.photo_reports
  for each row execute function bahnfrei.photo_reports_hide();

insert into storage.buckets (id, name, public) values ('bahnfrei-photos', 'bahnfrei-photos', false)
  on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Reaktionen, Merkliste, Vorschläge
-- ---------------------------------------------------------------------------
create table bahnfrei.reactions (
  checkin_id uuid not null references bahnfrei.checkins (id) on delete cascade,
  user_id uuid not null default auth.uid() references bahnfrei.profiles (id) on delete cascade,
  emoji text not null check (emoji in ('🌊', '🥶', '👏')),
  primary key (checkin_id, user_id)
);

create table bahnfrei.bookmarks (
  user_id uuid not null default auth.uid() references bahnfrei.profiles (id) on delete cascade,
  bath_id text not null references bahnfrei.baths (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, bath_id)
);

create table bahnfrei.suggestions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references bahnfrei.profiles (id) on delete cascade,
  bath_id text references bahnfrei.baths (id) on delete cascade,
  kind text not null check (kind in ('new_bath', 'change', 'seasonal_closed', 'closed')),
  payload jsonb not null default '{}',
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  created_at timestamptz not null default now()
);

-- Konto löschen: Check-ins, Fotos-Einträge, Freundschaften usw. folgen per "on delete cascade".
-- Die Bilddateien löscht die App vorher über die Speicher-Schnittstelle (Supabase erlaubt kein
-- direktes Löschen in storage.objects per SQL).
create or replace function bahnfrei.delete_account() returns void
language plpgsql security definer set search_path = bahnfrei, auth as $$
begin
  delete from auth.users where id = auth.uid();
end $$;

-- ---------------------------------------------------------------------------
-- Zugriffsregeln (Row Level Security)
-- ---------------------------------------------------------------------------
alter table bahnfrei.profiles enable row level security;
alter table bahnfrei.profile_settings enable row level security;
alter table bahnfrei.friendships enable row level security;
alter table bahnfrei.baths enable row level security;
alter table bahnfrei.checkins enable row level security;
alter table bahnfrei.photos enable row level security;
alter table bahnfrei.photo_reports enable row level security;
alter table bahnfrei.reactions enable row level security;
alter table bahnfrei.bookmarks enable row level security;
alter table bahnfrei.suggestions enable row level security;

-- Name und Bild sehen alle Angemeldeten (für Freundessuche), mehr nicht.
create policy profiles_read on bahnfrei.profiles for select to authenticated using (true);
create policy profiles_update on bahnfrei.profiles for update to authenticated using (id = auth.uid());

create policy settings_read on bahnfrei.profile_settings for select to authenticated using (user_id = auth.uid());
create policy settings_update on bahnfrei.profile_settings for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Admin-Rechte kann man sich nicht selbst geben.
create or replace function bahnfrei.settings_guard() returns trigger language plpgsql as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then new.is_admin := old.is_admin; end if;
  new.user_id := old.user_id;
  return new;
end $$;
create trigger settings_guard before update on bahnfrei.profile_settings
  for each row execute function bahnfrei.settings_guard();

create policy friendships_read on bahnfrei.friendships for select to authenticated
  using (auth.uid() in (requester, addressee));
create policy friendships_request on bahnfrei.friendships for insert to authenticated
  with check (requester = auth.uid() and status = 'pending');
create policy friendships_accept on bahnfrei.friendships for update to authenticated
  using (addressee = auth.uid()) with check (addressee = auth.uid());
create policy friendships_delete on bahnfrei.friendships for delete to authenticated
  using (auth.uid() in (requester, addressee));

-- Bäder darf jede Person lesen (auch ohne Konto für die Karte); schreiben nur Admins und der Import.
create policy baths_read on bahnfrei.baths for select to anon, authenticated using (true);
create policy baths_admin on bahnfrei.baths for all to authenticated using (bahnfrei.is_admin()) with check (bahnfrei.is_admin());

-- Check-ins: eigene und die von Freunden. Neu nur über check_in(), löschen nur über undo_checkin().
create policy checkins_read on bahnfrei.checkins for select to authenticated
  using (user_id = auth.uid() or bahnfrei.are_friends(user_id, auth.uid()));
create policy checkins_update on bahnfrei.checkins for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy photos_read on bahnfrei.photos for select to authenticated
  using (user_id = auth.uid() or (not hidden and bahnfrei.are_friends(user_id, auth.uid())) or bahnfrei.is_admin());
create policy photos_insert on bahnfrei.photos for insert to authenticated
  with check (user_id = auth.uid() and exists (
    select 1 from bahnfrei.checkins c where c.id = checkin_id and c.user_id = auth.uid())
    and (select count(*) from bahnfrei.photos p where p.checkin_id = photos.checkin_id) < 3);
create policy photos_delete on bahnfrei.photos for delete to authenticated using (user_id = auth.uid());
create policy photos_admin on bahnfrei.photos for update to authenticated using (bahnfrei.is_admin());

create policy reports_insert on bahnfrei.photo_reports for insert to authenticated
  with check (reporter = auth.uid() and exists (select 1 from bahnfrei.photos p where p.id = photo_id));
create policy reports_admin on bahnfrei.photo_reports for select to authenticated using (bahnfrei.is_admin());

create policy reactions_read on bahnfrei.reactions for select to authenticated
  using (exists (select 1 from bahnfrei.checkins c where c.id = checkin_id));
create policy reactions_write on bahnfrei.reactions for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and exists (select 1 from bahnfrei.checkins c where c.id = checkin_id));

create policy bookmarks_own on bahnfrei.bookmarks for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy suggestions_insert on bahnfrei.suggestions for insert to authenticated
  with check (user_id = auth.uid() and status = 'pending');
create policy suggestions_read on bahnfrei.suggestions for select to authenticated
  using (user_id = auth.uid() or bahnfrei.is_admin());
create policy suggestions_review on bahnfrei.suggestions for update to authenticated using (bahnfrei.is_admin());

-- Speicher: eigener Ordner <user_id>/…; lesen dürfen Besitzer und Freunde (ausgeblendete nur Besitzer).
create policy bahnfrei_photos_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'bahnfrei-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy bahnfrei_photos_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'bahnfrei-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy bahnfrei_photos_view on storage.objects for select to authenticated
  using (bucket_id = 'bahnfrei-photos' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or exists (select 1 from bahnfrei.photos p where p.path = name and not p.hidden
               and bahnfrei.are_friends(p.user_id, auth.uid()))
    or bahnfrei.is_admin()
  ));

-- Zugriff auf das Schema (Supabase vergibt in eigenen Schemas keine Rechte automatisch).
-- Was erlaubt ist, entscheiden die RLS-Policies oben.
grant usage on schema bahnfrei to anon, authenticated, service_role;
grant select on all tables in schema bahnfrei to anon, authenticated;
grant insert, update, delete on all tables in schema bahnfrei to authenticated;
grant all on all tables in schema bahnfrei to service_role;
revoke execute on all functions in schema bahnfrei from public, anon;

-- Funktionen freigeben
grant execute on function bahnfrei.check_in, bahnfrei.undo_checkin, bahnfrei.baths_in_bbox, bahnfrei.nearby_baths,
  bahnfrei.nearest_bath, bahnfrei.bath_shape, bahnfrei.bath_stats, bahnfrei.username_available, bahnfrei.delete_account,
  bahnfrei.are_friends, bahnfrei.is_admin to authenticated;
grant execute on function bahnfrei.baths_in_bbox, bahnfrei.bath_shape, bahnfrei.username_available to anon;
