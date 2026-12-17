-- Entfernt ALLES von Bahnfrei aus dem Supabase-Projekt, damit supabase/schema.sql neu laufen kann.
-- Nötig, wenn schema.sql meldet: … already exists.
--
-- Betroffen ist nur Bahnfrei: Tabellen und Funktionen public.bahnfrei_*, das frühere Schema „bahnfrei“,
-- der Trigger bahnfrei_on_auth_user_created und die Speicher-Regeln bahnfrei_*.
-- zela-2027 (public.zela_*), popstop und alles andere bleiben unberührt.
-- Achtung: Bahnfrei-Daten (Bäder, Check-ins, Freundschaften) sind danach weg.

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

-- Optional, nur wenn sich schon jemand bei Bahnfrei registriert hat und neu anfangen soll
-- (löscht ausschließlich Konten, die über Bahnfrei angelegt wurden):
-- delete from auth.users where raw_user_meta_data ->> 'app' = 'bahnfrei';
