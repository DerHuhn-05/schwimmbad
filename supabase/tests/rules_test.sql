-- Prüft die Check-in-Regeln und Zugriffsregeln. Ausführen nach supabase_stub.sql und der Migration.
\set ON_ERROR_STOP 1
set search_path = public, extensions;
\set R '{"overall":4,"clean":4,"temp":"angenehm","crowd":"leer"}'
grant select, insert, delete on storage.objects to authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a', 'a@x', '{"app":"bahnfrei","username":"anna","tos_accepted":true}'),
 ('00000000-0000-0000-0000-00000000000b', 'b@x', '{"app":"bahnfrei","username":"ben"}'),
 ('00000000-0000-0000-0000-00000000000c', 'c@x', '{"app":"bahnfrei","username":"cem"}'),
 -- Registrierung einer anderen App im selben Projekt: darf nichts anlegen und nicht scheitern
 ('00000000-0000-0000-0000-0000000000ff', 'z@x', '{}');

-- Agrippabad als kleines Rechteck, Stadionbad etwas weiter weg, Bondi weit weg
insert into bahnfrei_baths (id, name, type, city, country_code, continent, geom) values
 ('way/1', 'Agrippabad', 'hallen', 'Köln', 'DE', 'Europa', ST_GeomFromText('POLYGON((6.9490 50.9323, 6.9504 50.9323, 6.9504 50.9331, 6.9490 50.9331, 6.9490 50.9323))', 4326)),
 ('way/2', 'Stadionbad', 'frei', 'Köln', 'DE', 'Europa', ST_Buffer(ST_SetSRID(ST_MakePoint(6.8740, 50.9353), 4326)::geography, 150)::geometry),
 ('node/3', 'Bondi Icebergs', 'frei', 'Sydney', 'AU', 'Ozeanien', ST_SetSRID(ST_MakePoint(151.274, -33.895), 4326));

select (select count(*) from bahnfrei_profiles) = 3 as profiles_created, (select tos_accepted_at is not null from bahnfrei_profile_settings where user_id = '00000000-0000-0000-0000-00000000000a') as tos_saved;

-- Als Anna (authenticated)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';

create function pg_temp.expect_error(sql text, code text) returns text language plpgsql as $$
begin execute sql; return 'FAIL: no error, expected ' || code;
exception when others then
  if sqlerrm like '%' || code || '%' then return 'ok ' || code; else return 'FAIL: got ' || sqlerrm || ', expected ' || code; end if;
end $$;

select pg_temp.expect_error($$select bahnfrei_check_in('way/1', 50.9327, 6.9497, 200, '{"overall":4,"clean":4,"temp":"angenehm","crowd":"leer"}')$$, 'accuracy');
select pg_temp.expect_error($$select bahnfrei_check_in('way/1', 50.9327, 6.9497, 20, '{"overall":4,"clean":4,"temp":"angenehm"}')$$, 'missing_required');
select pg_temp.expect_error($$select bahnfrei_check_in('way/1', 50.9400, 6.9497, 20, '{"overall":4,"clean":4,"temp":"angenehm","crowd":"leer"}')$$, 'too_far');
-- 60 m nördlich der Fläche: noch erlaubt (75 m)
select (bahnfrei_check_in('way/1', 50.93364, 6.9497, 20, '{"overall":4,"clean":4,"temp":"angenehm","crowd":"leer"}', '{"Gastronomie / Kiosk":5}')).first_in_bath as first_ok;
select pg_temp.expect_error($$select bahnfrei_check_in('way/2', 50.9353, 6.8740, 20, '{"overall":4,"clean":4,"temp":"angenehm","crowd":"leer"}')$$, 'cooldown');

-- 6 Minuten zurückdatieren (als Superuser), dann: dasselbe Bad gesperrt, anderes Bad erlaubt
reset role;
alter table bahnfrei_checkins disable trigger bahnfrei_checkins_guard;
update bahnfrei_checkins set created_at = now() - interval '6 minutes';
alter table bahnfrei_checkins enable trigger bahnfrei_checkins_guard;
set role authenticated;
select pg_temp.expect_error($$select bahnfrei_check_in('way/1', 50.9327, 6.9497, 20, '{"overall":4,"clean":4,"temp":"angenehm","crowd":"leer"}')$$, 'same_bath');
select (bahnfrei_check_in('way/2', 50.9353, 6.8740, 20, '{"overall":5,"clean":4,"temp":"frisch","crowd":"leer"}')).suspicious = false as stadionbad_ok;

-- Rückgängig: frischer Check-in geht, alter nicht
select pg_temp.expect_error($$select bahnfrei_undo_checkin((select id from bahnfrei_checkins where bath_id = 'way/1'))$$, 'undo_window');
select bahnfrei_undo_checkin((select id from bahnfrei_checkins where bath_id = 'way/2'));
select count(*) = 1 as one_left from bahnfrei_checkins;

-- Ergänzen erlaubt, Bad ändern nicht
update bahnfrei_checkins set note = 'Gut', bath_id = 'way/2' where bath_id = 'way/1';
select note = 'Gut' and bath_id = 'way/1' as edit_guarded from bahnfrei_checkins;

-- Admin kann man sich nicht selbst geben
update bahnfrei_profile_settings set is_admin = true where user_id = auth.uid();
select is_admin = false as no_self_admin from bahnfrei_profile_settings;
reset role;
set request.jwt.claim.sub = '';
update bahnfrei_profile_settings set is_admin = true where user_id = '00000000-0000-0000-0000-00000000000a';
select is_admin as sql_editor_can_make_admin from bahnfrei_profile_settings where user_id = '00000000-0000-0000-0000-00000000000a';
update bahnfrei_profile_settings set is_admin = false where user_id = '00000000-0000-0000-0000-00000000000a';
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';

-- Ben sieht Annas Check-in nicht (keine Freunde)
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select count(*) = 0 as stranger_sees_nothing from bahnfrei_checkins;
insert into bahnfrei_friendships (requester, addressee) values ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000a');
select count(*) = 0 as pending_sees_nothing from bahnfrei_checkins;

-- Anna nimmt an → Ben sieht den Check-in, Cem nicht
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update bahnfrei_friendships set status = 'accepted' where requester = '00000000-0000-0000-0000-00000000000b';
-- Foto: ohne Bestätigung abgelehnt, mit Bestätigung erlaubt
select pg_temp.expect_error($$insert into bahnfrei_photos (checkin_id, path, no_people_confirmed) values ((select id from bahnfrei_checkins limit 1), 'x', false)$$, 'no_people_confirmed');
insert into bahnfrei_photos (checkin_id, path, no_people_confirmed) values ((select id from bahnfrei_checkins limit 1), '00000000-0000-0000-0000-00000000000a/c/1.jpg', true);
insert into storage.objects (bucket_id, name) values ('bahnfrei-photos', '00000000-0000-0000-0000-00000000000a/c/1.jpg');
select pg_temp.expect_error($$insert into storage.objects (bucket_id, name) values ('bahnfrei-photos', '00000000-0000-0000-0000-00000000000b/c/1.jpg')$$, 'row-level security');

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select count(*) = 1 as friend_sees_checkin from bahnfrei_checkins;
select count(*) = 1 as friend_sees_photo from bahnfrei_photos;
select count(*) = 1 as friend_sees_file from storage.objects;
insert into bahnfrei_reactions (checkin_id, emoji) values ((select id from bahnfrei_checkins limit 1), '🌊');
-- Ben meldet „Person erkennbar“ → Foto sofort ausgeblendet
insert into bahnfrei_photo_reports (photo_id, reason) values ((select id from bahnfrei_photos limit 1), 'person');
select count(*) = 0 as reported_photo_hidden from bahnfrei_photos;
select count(*) = 0 as reported_file_hidden from storage.objects;

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select count(*) = 0 as cem_sees_nothing from bahnfrei_checkins;

-- Durchschnittswerte nur aus eigenen Bewertungen und denen von Freunden: Cem (kein Freund) sieht nichts
select (bahnfrei_bath_stats('way/1') ->> 'n')::int = 0 as stats_stranger_sees_none;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select (bahnfrei_bath_stats('way/1') ->> 'n')::int = 1 as stats_friend_ok, bahnfrei_bath_stats('way/1') -> 'opt' ? 'Gastronomie / Kiosk' as stats_opt;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select (bahnfrei_bath_stats('way/1') ->> 'n')::int = 1 as stats_own_ok;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select count(*) = 1 as nearby_ok from bahnfrei_nearby_baths(50.9327, 6.9497);
select (bahnfrei_nearest_bath(50.95, 6.92)).dist > 0 as nearest_ok;
select count(*) = 2 as bbox_ok from bahnfrei_baths_in_bbox(6, 50, 7.5, 51.5);
select sum(cnt) = 2 and count(*) = 1 as overview_country_ok from bahnfrei_bath_overview(6, 50, 7.5, 51.5, 4);
select sum(cnt) = 2 as overview_mid_ok from bahnfrei_bath_overview(6, 50, 7.5, 51.5, 8);
select coalesce(sum(cnt), 0) = 0 as overview_type_filter_ok from bahnfrei_bath_overview(6, 50, 7.5, 51.5, 4, array['therme']);
select not has_function_privilege('anon', 'public.bahnfrei_bath_overview(double precision,double precision,double precision,double precision,double precision,text[],double precision,double precision)', 'execute') as overview_not_anon;
select bahnfrei_username_available('ANNA') = false as username_case_insensitive;

-- Titelbild je Bad: Anna setzt es, Cem (kein Freund) sieht es und ersetzt es; Annas alte Datei darf danach weg
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into storage.objects (bucket_id, name) values ('bahnfrei-photos', '00000000-0000-0000-0000-00000000000a/covers/way_1-1.jpg');
select bahnfrei_set_bath_cover('way/1', '00000000-0000-0000-0000-00000000000a/covers/way_1-1.jpg') is null as cover_first_set;
select pg_temp.expect_error($$select bahnfrei_set_bath_cover('way/1', '00000000-0000-0000-0000-00000000000b/covers/x.jpg')$$, 'bad_path');
select pg_temp.expect_error($$insert into bahnfrei_bath_covers (bath_id, path, user_id, no_people_confirmed) values ('way/2', 'x', '00000000-0000-0000-0000-00000000000a', true)$$, 'permission denied');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select count(*) = 1 as cover_stranger_sees_row from bahnfrei_bath_covers;
select count(*) = 1 as cover_stranger_sees_file from storage.objects where name like '%/covers/%';
reset role; alter table storage.objects disable trigger protect_objects_delete; set role authenticated; -- wie die Speicher-Schnittstelle: Löschen mit den Rechten der Person
with d as (delete from storage.objects where name = '00000000-0000-0000-0000-00000000000a/covers/way_1-1.jpg' returning 1) select count(*) = 0 as cover_active_not_deletable from d;
reset role; alter table storage.objects enable trigger protect_objects_delete; set role authenticated;
insert into storage.objects (bucket_id, name) values ('bahnfrei-photos', '00000000-0000-0000-0000-00000000000c/covers/way_1-2.jpg');
select bahnfrei_set_bath_cover('way/1', '00000000-0000-0000-0000-00000000000c/covers/way_1-2.jpg') = '00000000-0000-0000-0000-00000000000a/covers/way_1-1.jpg' as cover_replace_returns_old;
reset role; alter table storage.objects disable trigger protect_objects_delete; set role authenticated; -- wie die Speicher-Schnittstelle: Löschen mit den Rechten der Person
with d as (delete from storage.objects where name = '00000000-0000-0000-0000-00000000000a/covers/way_1-1.jpg' returning 1) select count(*) = 1 as cover_old_file_deletable from d;
reset role; alter table storage.objects enable trigger protect_objects_delete; set role authenticated;
select bahnfrei_remove_bath_cover('way/1') = '00000000-0000-0000-0000-00000000000c/covers/way_1-2.jpg' as cover_removed;
select not has_function_privilege('anon', 'public.bahnfrei_set_bath_cover(text,text)', 'execute') as cover_not_anon;

-- Admin: Cem kann sich nicht selbst befördern; Anna (Admin) befördert Ben, prüft Vorschläge
update bahnfrei_profile_settings set is_admin = true where user_id = auth.uid();
select not bahnfrei_is_admin() as self_promote_blocked;
select pg_temp.expect_error($$select bahnfrei_set_admin('00000000-0000-0000-0000-00000000000c', true)$$, 'not_admin');
insert into bahnfrei_suggestions (kind, bath_id, payload) values ('change', 'way/2', '{"name":"Stadionbad Müngersdorf","type":"frei","note":"Name"}');
insert into bahnfrei_suggestions (kind, payload) values ('new_bath', '{"name":"Neues Bad","city":"Köln","type":"natur","point":{"lat":50.95,"lng":6.95}}');
insert into bahnfrei_suggestions (kind, bath_id, payload) values ('closed', 'way/2', '{}');
select pg_temp.expect_error($$select bahnfrei_review_suggestion((select id from bahnfrei_suggestions where kind = 'closed'), true)$$, 'not_admin');
reset role; reset request.jwt.claim.sub; update bahnfrei_profile_settings set is_admin = true where user_id = '00000000-0000-0000-0000-00000000000a'; set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select bahnfrei_set_admin('00000000-0000-0000-0000-00000000000b', true);
select count(*) = 2 as admins_listed from bahnfrei_admins();
select count(*) = 3 as admin_sees_suggestions from bahnfrei_suggestions where status = 'pending';
select bahnfrei_review_suggestion((select id from bahnfrei_suggestions where kind = 'change'), true) = 'way/2' as change_accepted;
select name = 'Stadionbad Müngersdorf' as change_applied from bahnfrei_baths where id = 'way/2';
select bahnfrei_review_suggestion((select id from bahnfrei_suggestions where kind = 'new_bath'), true, '{"name":"Neues Naturbad"}') like 'user/%' as new_bath_accepted;
select name = 'Neues Naturbad' and country_code = 'DE' and type = 'natur' as new_bath_created from bahnfrei_baths where id like 'user/%';
select bahnfrei_review_suggestion((select id from bahnfrei_suggestions where kind = 'closed'), false) is null as closed_rejected;
select status = 'open' as reject_keeps_bath from bahnfrei_baths where id = 'way/2';
select pg_temp.expect_error($$select bahnfrei_review_suggestion((select id from bahnfrei_suggestions where kind = 'closed'), true)$$, 'already_reviewed');
update bahnfrei_baths set access = 'Nur Vereinsmitglieder' where id = 'way/1';
select access = 'Nur Vereinsmitglieder' as admin_edits_bath from bahnfrei_baths where id = 'way/1';
select bahnfrei_set_admin('00000000-0000-0000-0000-00000000000a', false);
select not bahnfrei_is_admin() as admin_revoked_self;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.expect_error($$select bahnfrei_set_admin('00000000-0000-0000-0000-00000000000b', false)$$, 'last_admin');
select not has_function_privilege('anon', 'public.bahnfrei_set_admin(uuid,boolean)', 'execute') as set_admin_not_anon;

-- Doppelte Bäder: gleicher Name + Typ unter 10 m → zusammenlegen; anderer Typ oder 50 m weg → bleibt
reset role; reset request.jwt.claim.sub;
insert into bahnfrei_baths (id, name, type, city, country_code, continent, geom) values
 ('node/91', 'agrippabad ', 'hallen', 'Köln', 'DE', 'Europa', ST_SetSRID(ST_MakePoint(6.94972, 50.93270), 4326)),
 ('node/92', 'Agrippabad', 'frei', 'Köln', 'DE', 'Europa', ST_SetSRID(ST_MakePoint(6.94973, 50.93271), 4326)),
 ('node/93', 'Agrippabad', 'hallen', 'Köln', 'DE', 'Europa', ST_SetSRID(ST_MakePoint(6.95040, 50.93500), 4326)),
 ('node/94', 'Agrippa-Treff', 'hallen', 'Köln', 'DE', 'Europa', ST_SetSRID(ST_MakePoint(6.94971, 50.93269), 4326));
insert into bahnfrei_checkins (user_id, bath_id, req, created_at) values ('00000000-0000-0000-0000-00000000000a', 'node/91', :'R', now() - interval '30 days');
insert into bahnfrei_bookmarks (user_id, bath_id) values ('00000000-0000-0000-0000-00000000000b', 'node/91');
select array_agg(dup_id || '>' || keep_id) = '{node/91>way/1}' as dup_found from bahnfrei_duplicate_baths() where dup_id like 'node/9%';
select bahnfrei_merge_duplicate_baths() = 1 as dup_merged;
select not exists (select 1 from bahnfrei_baths where id = 'node/91') and (select count(*) from bahnfrei_baths where id in ('node/92', 'node/93', 'node/94')) = 3 as dup_only_same_kept;
select count(*) = 1 as dup_checkin_moved from bahnfrei_checkins where bath_id = 'way/1' and created_at < now() - interval '29 days';
select exists (select 1 from bahnfrei_bookmarks where bath_id = 'way/1' and user_id = '00000000-0000-0000-0000-00000000000b') as dup_bookmark_moved;
select bahnfrei_merge_duplicate_baths() = 0 as dup_idempotent;
select not has_function_privilege('authenticated', 'public.bahnfrei_merge_duplicate_baths()', 'execute') as dup_not_for_users;
set role authenticated;

-- Ausstattung: ab 3 Personen übernehmen
reset role;
insert into bahnfrei_checkins (user_id, bath_id, req, feats, created_at) values
 ('00000000-0000-0000-0000-00000000000a', 'way/2', :'R', '{Rutsche}', now() - interval '2 days'),
 ('00000000-0000-0000-0000-00000000000b', 'way/2', :'R', '{Rutsche}', now() - interval '2 days');
select not ('Rutsche' = any(features)) as two_not_enough from bahnfrei_baths where id = 'way/2';
insert into bahnfrei_checkins (user_id, bath_id, req, feats, created_at) values ('00000000-0000-0000-0000-00000000000c', 'way/2', :'R', '{Rutsche}', now() - interval '2 days');
select 'Rutsche' = any(features) as three_confirm from bahnfrei_baths where id = 'way/2';

-- Unplausibler Sprung: Köln → Sydney in einer Stunde wird markiert
delete from bahnfrei_checkins where user_id = '00000000-0000-0000-0000-00000000000c';
insert into bahnfrei_checkins (user_id, bath_id, req, created_at) values ('00000000-0000-0000-0000-00000000000c', 'way/1', :'R', now() - interval '1 hour');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select (bahnfrei_check_in('node/3', -33.895, 151.274, 20, '{"overall":5,"clean":5,"temp":"frisch","crowd":"leer"}')).suspicious as jump_flagged;

-- Konto löschen entfernt alles (danach wieder als Superuser weiter)
select bahnfrei_delete_account();
reset role;
select count(*) = 0 as account_gone from bahnfrei_checkins where user_id = '00000000-0000-0000-0000-00000000000c';

-- Nebeneinander mit anderen Apps im selben Projekt
select not exists (select 1 from public.bahnfrei_profiles where id = '00000000-0000-0000-0000-0000000000ff') as other_app_signup_ignored;
select count(*) = 0 as nothing_in_public from information_schema.tables
  where table_schema = 'public' and table_name in ('profiles', 'baths', 'checkins', 'photos', 'friendships', 'reactions', 'bookmarks', 'suggestions');

-- Absicherung: neue Personen d, e, m (Angreifer)
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000000d1', 'd@x', '{"app":"bahnfrei","username":"dora"}'),
 ('00000000-0000-0000-0000-0000000000e1', 'e@x', '{"app":"bahnfrei","username":"emil"}'),
 ('00000000-0000-0000-0000-0000000000f1', 'm@x', '{"app":"bahnfrei","username":"mallory"}');
insert into bahnfrei_friendships (requester, addressee, status) values
 ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000e1', 'accepted'),
 ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000f1', 'pending');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
-- Mallory hat eine Anfrage von Emil und versucht, sie auf Dora umzuschreiben
select pg_temp.expect_error($$update bahnfrei_friendships set requester = '00000000-0000-0000-0000-0000000000d1', status = 'accepted' where addressee = '00000000-0000-0000-0000-0000000000f1'$$, 'friendship_locked');
select not bahnfrei_are_friends('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000e1') as foreign_friendship_hidden;
update bahnfrei_friendships set status = 'accepted' where addressee = '00000000-0000-0000-0000-0000000000f1';
select bahnfrei_are_friends('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000f1') as own_friendship_visible;
-- Ungültige Bewertungen
select pg_temp.expect_error($$select bahnfrei_check_in('way/1', 50.9327, 6.9497, 20, '{"overall":4,"clean":4,"temp":"angenehm","crowd":"leer"}', '{"Preis-Leistung":"abc"}')$$, 'bahnfrei_checkins_valid');
select pg_temp.expect_error($$select bahnfrei_check_in('way/1', 50.9327, 6.9497, 20, '{"overall":4,"clean":4,"temp":"angenehm","crowd":"leer"}', '{}', '{}', null, null, null, '{"<script>"}')$$, 'bahnfrei_checkins_valid');
select (bahnfrei_check_in('way/1', 50.9327, 6.9497, 20, '{"overall":4,"clean":4,"temp":"angenehm","crowd":"leer"}', '{"Preis-Leistung":3}', '{Sauna}', null, null, null, '{Rutsche}')).id is not null as valid_checkin_ok;
select pg_temp.expect_error($$update bahnfrei_checkins set req = req || '{"overall":99}' where user_id = auth.uid()$$, 'bahnfrei_checkins_valid');
-- Vorschläge: höchstens 20 offene
insert into bahnfrei_suggestions (kind, bath_id, payload) select 'change', 'way/1', '{}' from generate_series(1, 20);
select pg_temp.expect_error($$insert into bahnfrei_suggestions (kind, bath_id) values ('change', 'way/1')$$, 'too_many_suggestions');
reset role;
reset request.jwt.claim.sub;
-- Admin darf Bäder ändern, nicht löschen
update bahnfrei_profile_settings set is_admin = true where user_id = '00000000-0000-0000-0000-0000000000d1';
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
with u as (update bahnfrei_baths set city = 'Köln-Innenstadt' where id = 'way/1' returning 1) select count(*) = 1 as admin_can_edit from u;
with d as (delete from bahnfrei_baths where id = 'way/1' returning 1) select count(*) = 0 as admin_cannot_delete from d;
reset role;
select file_size_limit = 5242880 and allowed_mime_types = '{image/jpeg}' as bucket_limited from storage.buckets where id = 'bahnfrei-photos';

-- Weniger Anfragen (perf.sql): Kartenliste und Bad-Seite in je einer Antwort, nur für Angemeldete
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
select jsonb_typeof(bahnfrei_pins(6.8, 50.9, 7.0, 51.0)) = 'array' and jsonb_array_length(bahnfrei_pins(6.8, 50.9, 7.0, 51.0)) >= 2 and jsonb_array_length(bahnfrei_pins(150, -34, 152, -33)) = 1 as pins_ok;
select (bahnfrei_pins(6.8, 50.9, 7.0, 51.0) -> 0 -> 1) #>> '{}' in ('Agrippabad', 'Stadionbad') as pins_compact;
select bahnfrei_bath_detail('way/1') -> 'b' ->> 'name' = 'Agrippabad' and jsonb_typeof(bahnfrei_bath_detail('way/1') -> 'shape') = 'object' as detail_ok;
select bahnfrei_bath_detail('gibt/es-nicht') is null as detail_unknown_null;
reset role;
select not has_function_privilege('anon', 'public.bahnfrei_pins(double precision,double precision,double precision,double precision)', 'execute') as pins_not_anon;

-- Offline-Check-ins nachreichen (p_at): echte Uhrzeit, höchstens 72 Stunden zurück, Regeln relativ zu diesem Zeitpunkt
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
select abs(extract(epoch from (bahnfrei_check_in('way/2', 50.9353, 6.8740, 20, :'R', '{}', '{}', null, null, null, '{}', now() - interval '2 days')).created_at - (now() - interval '2 days'))) < 1 as offline_time_kept;
select pg_temp.expect_error($$select bahnfrei_check_in('way/1', 50.9327, 6.9497, 20, '{"overall":4,"clean":4,"temp":"angenehm","crowd":"leer"}', '{}', '{}', null, null, null, '{}', now() - interval '4 days')$$, 'offline_too_old');
select pg_temp.expect_error($$select bahnfrei_check_in('way/1', 50.9327, 6.9497, 20, '{"overall":4,"clean":4,"temp":"angenehm","crowd":"leer"}', '{}', '{}', null, null, null, '{}', now() - interval '2 days' + interval '2 minutes')$$, 'cooldown');
select pg_temp.expect_error($$select bahnfrei_check_in('way/2', 50.9353, 6.8740, 20, '{"overall":4,"clean":4,"temp":"angenehm","crowd":"leer"}', '{}', '{}', null, null, null, '{}', now() - interval '2 days' + interval '3 hours')$$, 'same_bath');
-- dazwischen in einem anderen Bad: erlaubt
select (bahnfrei_check_in('way/1', 50.9327, 6.9497, 20, :'R', '{}', '{}', null, null, null, '{}', now() - interval '2 days' + interval '1 hour')).id is not null as offline_between_ok;
reset role;
