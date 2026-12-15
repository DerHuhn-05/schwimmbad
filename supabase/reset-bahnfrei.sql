-- Entfernt ALLES von Bahnfrei aus dem Supabase-Projekt, damit supabase/schema.sql neu laufen kann.
-- Nötig, wenn schema.sql meldet: relation "profiles" already exists.
--
-- Betroffen ist nur Bahnfrei: das Schema "bahnfrei" (Tabellen, Funktionen, Daten), der Trigger
-- bahnfrei_on_auth_user_created und die Speicher-Regeln bahnfrei_*. zela-2027 (public.zela_*) bleibt unberührt.
-- Achtung: Bahnfrei-Daten (Bäder, Check-ins, Freundschaften) sind danach weg.

drop trigger if exists bahnfrei_on_auth_user_created on auth.users;
drop policy if exists bahnfrei_photos_upload on storage.objects;
drop policy if exists bahnfrei_photos_delete_own on storage.objects;
drop policy if exists bahnfrei_photos_view on storage.objects;
drop schema if exists bahnfrei cascade;

-- Optional, nur wenn sich schon jemand bei Bahnfrei registriert hat und neu anfangen soll
-- (löscht ausschließlich Konten, die über Bahnfrei angelegt wurden):
-- delete from auth.users where raw_user_meta_data ->> 'app' = 'bahnfrei';
