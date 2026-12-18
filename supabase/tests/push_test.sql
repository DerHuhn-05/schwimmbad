-- Prüft die Mitteilungs-Trigger (supabase/push.sql). Ausführen nach supabase_stub.sql, schema.sql und push.sql.
\set ON_ERROR_STOP 1
set search_path = public, extensions;

insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000000a1', 'a@x', '{"app":"bahnfrei","username":"anna"}'),
 ('00000000-0000-0000-0000-0000000000b1', 'b@x', '{"app":"bahnfrei","username":"ben"}');
insert into bahnfrei_baths (id, name, type, city, country_code, continent, geom) values
 ('way/1', 'Agrippabad', 'hallen', 'Köln', 'DE', 'Europa', ST_GeomFromText('POLYGON((6.9490 50.9323, 6.9504 50.9323, 6.9504 50.9331, 6.9490 50.9331, 6.9490 50.9323))', 4326));

-- Ben aktiviert „Freund hat eingecheckt“ (Standard: aus)
update bahnfrei_profile_settings set notif = notif || '{"friend": true}' where user_id = '00000000-0000-0000-0000-0000000000b1';

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into bahnfrei_friendships (requester, addressee) values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1');
select count(*) = 0 as anna_sees_no_foreign_notifications from bahnfrei_notifications;

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select kind = 'friend_request' and data ->> 'username' = 'anna' as ben_got_request from bahnfrei_notifications;
update bahnfrei_friendships set status = 'accepted' where requester = '00000000-0000-0000-0000-0000000000a1';

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select kind = 'friend_accepted' and data ->> 'username' = 'ben' as anna_got_accepted from bahnfrei_notifications;
select (bahnfrei_check_in('way/1', 50.9327, 6.9497, 20, '{"overall":4,"clean":4,"temp":"angenehm","crowd":"leer"}')).id is not null as checked_in;
-- Erinnerung an Anna nach 2 Stunden
select send_after > now() + interval '119 minutes' as reminder_later from bahnfrei_notifications where kind = 'incomplete';

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select data ->> 'bath_name' = 'Agrippabad' as ben_got_checkin from bahnfrei_notifications where kind = 'friend_checkin';

-- Ben schaltet Freundes-Check-ins ab: nichts mehr
reset role;
update bahnfrei_profile_settings set notif = notif || '{"friend": false}' where user_id = '00000000-0000-0000-0000-0000000000b1';
update bahnfrei_checkins set created_at = created_at - interval '1 day';  -- Sperren umgehen (als Superuser)
alter table bahnfrei_checkins disable trigger bahnfrei_checkins_guard;
update bahnfrei_checkins set created_at = now() - interval '13 hours';
alter table bahnfrei_checkins enable trigger bahnfrei_checkins_guard;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select (bahnfrei_check_in('way/1', 50.9327, 6.9497, 20, '{"overall":5,"clean":4,"temp":"angenehm","crowd":"leer"}')).id is not null as checked_in_again;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select count(*) = 1 as ben_respects_setting from bahnfrei_notifications where kind = 'friend_checkin';

-- „Unvollständig“: ohne Ergänzung ja, mit Notiz nein
reset role;
select bahnfrei_checkin_incomplete((select id from bahnfrei_checkins order by created_at desc limit 1)) as incomplete_yes;
update bahnfrei_checkins set note = 'Schön' where id = (select id from bahnfrei_checkins order by created_at desc limit 1);
select not bahnfrei_checkin_incomplete((select id from bahnfrei_checkins order by created_at desc limit 1)) as incomplete_no;

-- Vorschlag: Admin bekommt „review“, nach Prüfung bekommt die Person Bescheid
set request.jwt.claim.sub = '';  -- wie im SQL-Editor: keine angemeldete Person
update bahnfrei_profile_settings set is_admin = true where user_id = '00000000-0000-0000-0000-0000000000b1';
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into bahnfrei_suggestions (kind, bath_id, payload) values ('change', 'way/1', '{"note":"Sauna fehlt"}');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select count(*) = 1 as admin_got_review from bahnfrei_notifications where kind = 'review';
update bahnfrei_suggestions set status = 'accepted';
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select data ->> 'bath_name' = 'Agrippabad' as anna_got_accepted_suggestion from bahnfrei_notifications where kind = 'suggestion_accepted';

-- Geräte: nur eigene
insert into bahnfrei_push_subscriptions (endpoint, p256dh, auth) values ('https://web.push.apple.com/a', 'k', 'a');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select count(*) = 0 as ben_sees_no_foreign_devices from bahnfrei_push_subscriptions;
set role anon;
select pg_temp_check.ok from (select not has_table_privilege('anon', 'public.bahnfrei_push_subscriptions', 'select') as ok) pg_temp_check;
reset role;

-- Absicherung: Geräte nur bei echten Push-Diensten; zurückgezogene Anfrage nicht erneut melden
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
do $$ begin
  insert into bahnfrei_push_subscriptions (endpoint, p256dh, auth) values ('https://evil.example/x', 'k', 'a');
  raise exception 'FAIL: fremder Server angenommen';
exception when check_violation then null; end $$;
select 'ok push_endpoint_checked';
reset role;
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000c1', 'c1@x', '{"app":"bahnfrei","username":"cora"}');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into bahnfrei_friendships (requester, addressee) values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c1');
delete from bahnfrei_friendships where addressee = '00000000-0000-0000-0000-0000000000c1';
insert into bahnfrei_friendships (requester, addressee) values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c1');
reset role;
select count(*) = 1 as repeated_request_notified_once from bahnfrei_notifications where user_id = '00000000-0000-0000-0000-0000000000c1' and kind = 'friend_request';

-- Serie in Gefahr, Wochen- und Jahresrückblick (Zeitpunkt vorgegeben; nur Service-Rolle)
reset role;
reset request.jwt.claim.sub;
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000d7', 'd7@x', '{"app":"bahnfrei","username":"dana"}');
alter table bahnfrei_checkins disable trigger bahnfrei_notify_checkin;
insert into bahnfrei_checkins (user_id, bath_id, req, meters, created_at) values
 ('00000000-0000-0000-0000-0000000000d7', 'way/1', '{"overall":4,"clean":4,"temp":"angenehm","crowd":"leer"}', 1000, '2027-01-05 18:00+01'),
 ('00000000-0000-0000-0000-0000000000d7', 'way/1', '{"overall":4,"clean":4,"temp":"angenehm","crowd":"leer"}', 1500, '2027-01-12 18:00+01');
alter table bahnfrei_checkins enable trigger bahnfrei_notify_checkin;
select bahnfrei_reminders('2027-01-24 12:00+01') = 0 as streak_not_before_16h;
select bahnfrei_reminders('2027-01-24 17:00+01') >= 1 as streak_sunday;
select (data ->> 'weeks')::int = 2 as streak_counts_weeks from bahnfrei_notifications where user_id = '00000000-0000-0000-0000-0000000000d7' and kind = 'streak';
select bahnfrei_reminders('2027-01-24 18:00+01') = 0 as streak_once_per_week;
select bahnfrei_reminders('2027-01-11 10:00+01') >= 1 and bahnfrei_reminders('2027-01-11 11:00+01') = 0 as weekly_once;
select (data ->> 'meters')::int = 1000 as weekly_data from bahnfrei_notifications where user_id = '00000000-0000-0000-0000-0000000000d7' and kind = 'weekly';
select bahnfrei_reminders('2026-12-28 10:00+01') = 0 as no_weekly_or_year_in_2026;
select bahnfrei_reminders('2027-12-28 11:00+01') >= 1 as year_2027;
select exists (select 1 from bahnfrei_notifications where kind = 'year' and data ->> 'year' = '2027') as year_2027_stored;
select not has_function_privilege('authenticated', 'public.bahnfrei_reminders(timestamptz)', 'execute') as reminders_not_for_users;
