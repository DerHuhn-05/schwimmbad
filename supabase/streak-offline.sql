-- Bahnfrei – Wochenserie, Rückblicke und Offline-Check-ins (Dezember 2026)
-- Einmal im SQL-Editor ausführen, nach push.sql. Kann gefahrlos mehrfach ausgeführt werden. Nur bahnfrei_*-Objekte.
--
-- 1. Check-in mit Zeitpunkt (p_at): Ohne Netz gemachte Check-ins werden später mit der echten Uhrzeit nachgereicht.
--    Erlaubt bis 72 Stunden zurück; alle Regeln (Abstand, 5 Minuten, 12 Stunden gleiches Bad) gelten für diesen Zeitpunkt.
-- 2. Mitteilungen „Serie in Gefahr“ (Sonntag ab 16 Uhr), Wochenrückblick (Montag ab 9 Uhr, ab 2027)
--    und Jahresrückblick (ab 28.12., ab 2027). Angelegt von bahnfrei_reminders(), die die Edge Function bei jedem Versand aufruft.

set search_path = public, extensions;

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

-- BEGIN reminders
alter table public.bahnfrei_notifications drop constraint if exists bahnfrei_notifications_kind_check;
alter table public.bahnfrei_notifications add constraint bahnfrei_notifications_kind_check check (kind in (
  'friend_request', 'friend_accepted', 'friend_checkin', 'incomplete',
  'suggestion_accepted', 'suggestion_rejected', 'review', 'streak', 'weekly', 'year'
));

create or replace function public.bahnfrei_notify_wants(p_user uuid, p_kind text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when p_kind in ('friend_request', 'friend_accepted') then coalesce((s.notif ->> 'req')::boolean, true)
    when p_kind = 'friend_checkin' then coalesce((s.notif ->> 'friend')::boolean, false)
    when p_kind = 'incomplete' then coalesce((s.notif ->> 'incomplete')::boolean, true)
    when p_kind = 'streak' then coalesce((s.notif ->> 'streak')::boolean, true)
    when p_kind in ('weekly', 'year') then coalesce((s.notif ->> 'recap')::boolean, true)
    else true
  end
  from bahnfrei_profile_settings s where s.user_id = p_user;
$$;

-- Wochen in Folge mit mindestens einem Check-in, rückwärts ab der Woche, die am Montag p_week beginnt (Ortszeit Berlin)
create or replace function public.bahnfrei_streak_weeks(p_user uuid, p_week date) returns integer
language plpgsql stable security definer set search_path = public as $$
declare n integer := 0;
begin
  while n < 520 and exists (
    select 1 from bahnfrei_checkins where user_id = p_user
      and created_at >= ((p_week - 7 * n)::timestamp at time zone 'Europe/Berlin')
      and created_at < ((p_week - 7 * n + 7)::timestamp at time zone 'Europe/Berlin')) loop
    n := n + 1;
  end loop;
  return n;
end $$;

drop function if exists public.bahnfrei_reminders();
-- Legt fällige Erinnerungen an (höchstens eine je Art und Woche bzw. Jahr). Gibt die Anzahl zurück.
-- p_now nur für Tests; die Edge Function ruft ohne Parameter auf.
create or replace function public.bahnfrei_reminders(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public as $$
declare
  t timestamp := p_now at time zone 'Europe/Berlin';
  wk date := date_trunc('week', t)::date;                       -- Montag dieser Woche
  wk_start timestamptz := wk::timestamp at time zone 'Europe/Berlin';
  yr integer := extract(year from t)::int;
  u record;
  n integer := 0;
begin
  -- Serie in Gefahr: Sonntag ab 16 Uhr; letzte Woche geschwommen, diese Woche noch nicht
  if extract(isodow from t) = 7 and extract(hour from t) >= 16 then
    for u in
      select c.user_id from bahnfrei_checkins c
      where c.created_at >= wk_start - interval '7 days' and c.created_at < wk_start
      group by c.user_id
      having not exists (select 1 from bahnfrei_checkins x where x.user_id = c.user_id and x.created_at >= wk_start)
         and not exists (select 1 from bahnfrei_notifications m where m.user_id = c.user_id and m.kind = 'streak' and m.data ->> 'week' = wk::text)
    loop
      perform bahnfrei_notify_add(u.user_id, 'streak', jsonb_build_object('week', wk, 'weeks', bahnfrei_streak_weeks(u.user_id, wk - 7)));
      n := n + 1;
    end loop;
  end if;
  -- Wochenrückblick: Montag ab 9 Uhr, für Wochen ab 2027 (erste: 4.–10. Januar 2027)
  if extract(isodow from t) = 1 and extract(hour from t) >= 9 and wk - 7 >= date '2027-01-04' then
    for u in
      select c.user_id, count(*) as cnt, count(distinct c.bath_id) as baths, coalesce(sum(c.meters), 0) as meters
      from bahnfrei_checkins c
      where c.created_at >= wk_start - interval '7 days' and c.created_at < wk_start
        and not exists (select 1 from bahnfrei_notifications m where m.user_id = c.user_id and m.kind = 'weekly' and m.data ->> 'week' = (wk - 7)::text)
      group by c.user_id
    loop
      perform bahnfrei_notify_add(u.user_id, 'weekly', jsonb_build_object('week', wk - 7, 'count', u.cnt, 'baths', u.baths, 'meters', u.meters));
      n := n + 1;
    end loop;
  end if;
  -- Jahresrückblick: ab 28. Dezember 10 Uhr, ab 2027
  if yr >= 2027 and extract(month from t) = 12 and extract(day from t) >= 28 and extract(hour from t) >= 10 then
    for u in
      select c.user_id, count(*) as cnt from bahnfrei_checkins c
      where c.created_at >= (make_date(yr, 1, 1)::timestamp at time zone 'Europe/Berlin')
        and c.created_at < (make_date(yr + 1, 1, 1)::timestamp at time zone 'Europe/Berlin')
        and not exists (select 1 from bahnfrei_notifications m where m.user_id = c.user_id and m.kind = 'year' and m.data ->> 'year' = yr::text)
      group by c.user_id
    loop
      perform bahnfrei_notify_add(u.user_id, 'year', jsonb_build_object('year', yr, 'count', u.cnt));
      n := n + 1;
    end loop;
  end if;
  return n;
end $$;

-- Check-in an Freunde nur melden, wenn er frisch ist (nachgereichte Offline-Check-ins können Tage alt sein)
create or replace function public.bahnfrei_trg_notify_checkin() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  who text;
  bath_name text;
  f uuid;
begin
  select username into who from bahnfrei_profiles where id = new.user_id;
  select name into bath_name from bahnfrei_baths where id = new.bath_id;
  if new.created_at > now() - interval '3 hours' then
    for f in
      select case when requester = new.user_id then addressee else requester end
      from bahnfrei_friendships where status = 'accepted' and new.user_id in (requester, addressee)
    loop
      perform bahnfrei_notify_add(f, 'friend_checkin', jsonb_build_object('user_id', new.user_id, 'username', who, 'bath_id', new.bath_id, 'bath_name', bath_name));
    end loop;
  end if;
  -- ob sie dann noch unvollständig ist, prüft der Versand (bahnfrei_checkin_incomplete)
  perform bahnfrei_notify_add(new.user_id, 'incomplete', jsonb_build_object('checkin_id', new.id, 'bath_id', new.bath_id, 'bath_name', bath_name), interval '2 hours');
  return new;
end $$;

revoke execute on function public.bahnfrei_streak_weeks, public.bahnfrei_reminders, public.bahnfrei_notify_wants, public.bahnfrei_trg_notify_checkin from public, anon, authenticated;
grant execute on function public.bahnfrei_reminders to service_role;
-- END reminders

select to_regprocedure('public.bahnfrei_check_in(text,double precision,double precision,double precision,jsonb,jsonb,text[],integer,integer,text,text[],timestamptz)') is not null as checkin_mit_zeit,
       to_regproc('public.bahnfrei_reminders') is not null as erinnerungen;
