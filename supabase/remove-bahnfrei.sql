-- Entfernt Bahnfrei VOLLSTÄNDIG aus einem Supabase-Projekt, in dem es nicht bleiben soll
-- (z. B. aus dem Tresenschicht-Projekt, nachdem Bahnfrei versehentlich dort eingerichtet wurde).
-- Zum Neu-Anlegen im richtigen Projekt ist dagegen reset-bahnfrei.sql gedacht.
--
-- Entfernt:
--   1. alle Konten, die über Bahnfrei registriert wurden (raw_user_meta_data.app = 'bahnfrei'),
--      samt allem, was andere Apps per Trigger dafür angelegt haben (z. B. Tresenschicht-Profile
--      aus handle_new_user – die hängen mit "on delete cascade" an auth.users);
--   2. Tabellen und Funktionen public.bahnfrei_*, das frühere Schema „bahnfrei“,
--      den Trigger bahnfrei_on_auth_user_created und die Speicher-Regeln bahnfrei_*;
--   3. den Bucket „bahnfrei-photos“, falls er leer ist – sonst im Dashboard löschen (Hinweis unten).
-- Alles ohne bahnfrei im Namen (Tresenschicht, popstop, zela-2027 …) bleibt unberührt.
-- Kann gefahrlos mehrfach ausgeführt werden.

-- 1. Bahnfrei-Konten
delete from auth.users where raw_user_meta_data ->> 'app' = 'bahnfrei';

-- 2. Datenbank-Objekte
drop trigger if exists bahnfrei_on_auth_user_created on auth.users;
drop policy if exists bahnfrei_photos_upload on storage.objects;
drop policy if exists bahnfrei_photos_delete_own on storage.objects;
drop policy if exists bahnfrei_photos_view on storage.objects;
drop policy if exists bahnfrei_covers_view on storage.objects;
drop policy if exists bahnfrei_covers_delete_replaced on storage.objects;

-- Früherer Stand: eigenes Schema „bahnfrei“
drop schema if exists bahnfrei cascade;

-- Aktueller Stand: public.bahnfrei_* (Tabellen zuerst, dann übrige Funktionen)
drop table if exists
  public.bahnfrei_notifications, public.bahnfrei_push_subscriptions,
  public.bahnfrei_cover_trash, public.bahnfrei_bath_covers, public.bahnfrei_photo_reports, public.bahnfrei_photos, public.bahnfrei_reactions, public.bahnfrei_bookmarks,
  public.bahnfrei_suggestions, public.bahnfrei_checkins, public.bahnfrei_friendships, public.bahnfrei_baths,
  public.bahnfrei_profile_settings, public.bahnfrei_profiles
  cascade;

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'bahnfrei\_%'
  loop
    execute format('drop function if exists %s cascade', f.sig);
  end loop;
end $$;

-- 3. Foto-Bucket (Supabase erlaubt das Löschen per SQL nur bei leerem Bucket und je nach Version gar nicht)
do $$
begin
  if exists (select 1 from storage.buckets where id = 'bahnfrei-photos') then
    begin
      delete from storage.buckets where id = 'bahnfrei-photos';
      raise notice 'Bucket bahnfrei-photos gelöscht.';
    exception when others then
      raise notice 'Bucket bahnfrei-photos bitte im Dashboard löschen: Storage → bahnfrei-photos → … → Empty bucket, dann Delete bucket.';
    end;
  end if;
end $$;

-- Ergebnis: alles 0 bzw. false = sauber
select
  (select count(*) from auth.users where raw_user_meta_data ->> 'app' = 'bahnfrei') as bahnfrei_konten,
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname like 'bahnfrei\_%') as bahnfrei_tabellen,
  (select count(*) from pg_proc where proname like 'bahnfrei\_%') as bahnfrei_funktionen,
  (select count(*) from pg_policies where policyname like 'bahnfrei%') as bahnfrei_regeln,
  exists (select 1 from storage.buckets where id = 'bahnfrei-photos') as bucket_noch_da;
