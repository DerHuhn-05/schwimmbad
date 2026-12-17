-- Bahnfrei – Absicherung (Dezember 2026)
-- Einmal im SQL-Editor ausführen, nach schema.sql, push.sql und den anderen Nachrüst-Dateien.
-- Kann gefahrlos mehrfach ausgeführt werden. Berührt nur bahnfrei_*-Objekte (geteiltes Projekt).
--
-- 1. Freundschaften: Angenommene Anfrage kann nicht mehr auf eine andere Person umgeschrieben werden
-- 2. „Sind A und B befreundet?“ beantwortet die Datenbank nur noch für die eigenen Freundschaften
-- 3. Check-ins: nur gültige Werte (Sterne 1–5, bekannte Ausstattung/Aktivitäten)
-- 4. Vorschläge: höchstens 20 offene je Person, Inhalt begrenzt
-- 5. Bäder: Admins dürfen bearbeiten, aber nicht löschen
-- 6. Speicher: nur JPEG-Bilder bis 5 MB
-- 7. Mitteilungen: Freundschaftsanfrage höchstens einmal am Tag melden, Geräte nur bei echten Push-Diensten

set search_path = public, extensions;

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

-- 7. Mitteilungen (identisch mit push.sql)
do $$ begin
  if to_regclass('public.bahnfrei_push_subscriptions') is not null then
    alter table public.bahnfrei_push_subscriptions drop constraint if exists bahnfrei_push_endpoint;
    alter table public.bahnfrei_push_subscriptions add constraint bahnfrei_push_endpoint check (
      endpoint ~ '^https://([a-z0-9-]+\.)*(push\.apple\.com|googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)/'
    ) not valid;
  end if;
end $$;

create or replace function public.bahnfrei_trg_notify_friendship() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text;
begin
  if tg_op = 'INSERT' and new.status = 'pending' then
    -- Anfrage zurückziehen und neu stellen: nicht jedes Mal erneut melden
    if exists (select 1 from bahnfrei_notifications where user_id = new.addressee and kind = 'friend_request'
               and data ->> 'user_id' = new.requester::text and created_at > now() - interval '1 day') then
      return new;
    end if;
    select username into who from bahnfrei_profiles where id = new.requester;
    perform bahnfrei_notify_add(new.addressee, 'friend_request', jsonb_build_object('user_id', new.requester, 'username', who));
  elsif tg_op = 'UPDATE' and old.status = 'pending' and new.status = 'accepted' then
    select username into who from bahnfrei_profiles where id = new.addressee;
    perform bahnfrei_notify_add(new.requester, 'friend_accepted', jsonb_build_object('user_id', new.addressee, 'username', who));
  end if;
  return new;
end $$;
revoke execute on function public.bahnfrei_trg_notify_friendship from public, anon, authenticated;

-- Kontrolle: alles sollte "true" sein
select
  exists (select 1 from pg_trigger where tgname = 'bahnfrei_friendships_guard') as freundschaften_gesichert,
  exists (select 1 from pg_constraint where conname = 'bahnfrei_checkins_valid') as checkins_geprueft,
  (select cmd from pg_policies where tablename = 'bahnfrei_baths' and policyname = 'baths_admin') = 'UPDATE' as baeder_nicht_loeschbar,
  coalesce((select file_size_limit = 5242880 from storage.buckets where id = 'bahnfrei-photos'), false) as speicher_begrenzt;
