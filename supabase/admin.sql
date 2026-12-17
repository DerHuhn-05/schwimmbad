-- Bahnfrei: Admin-Bereich. Admins vergeben Admin-Rechte, prüfen Vorschläge und bearbeiten Bäder.
-- Einmal im SQL-Editor des Projekts zela-2027 ausführen. Darf mehrfach laufen, ändert keine Daten.
-- Den ersten Admin legst du einmal selbst fest (siehe README, Punkt 8).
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
notify pgrst, 'reload schema';
