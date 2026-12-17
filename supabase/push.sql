-- Bahnfrei – Mitteilungen (Push auf dem Handy)
-- Einmal im SQL-Editor ausführen, nach schema.sql. Kann gefahrlos mehrfach ausgeführt werden.
--
-- Ereignisse legen eine Zeile in bahnfrei_notifications an (Trigger unten), passend zu den Einstellungen
-- der Person (bahnfrei_profile_settings.notif). Die Edge Function „bahnfrei-push“ verschickt fällige Zeilen
-- als Web Push an alle Geräte der Person (bahnfrei_push_subscriptions).
-- Wie das Grundschema: alles mit Präfix bahnfrei_, Rechte nur einzeln für diese Objekte (geteiltes Projekt).

set search_path = public, extensions;

create table if not exists public.bahnfrei_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.bahnfrei_profiles (id) on delete cascade,
  kind text not null check (kind in (
    'friend_request', 'friend_accepted', 'friend_checkin', 'incomplete',
    'suggestion_accepted', 'suggestion_rejected', 'review'
  )),
  data jsonb not null default '{}',
  created_at timestamptz not null default now(),
  send_after timestamptz not null default now(),   -- „Bewertung unvollständig“ erst nach 2 Stunden
  read_at timestamptz,
  pushed_at timestamptz
);
create index if not exists bahnfrei_notifications_user on public.bahnfrei_notifications (user_id, created_at desc);
create index if not exists bahnfrei_notifications_due on public.bahnfrei_notifications (send_after) where pushed_at is null;

create table if not exists public.bahnfrei_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.bahnfrei_profiles (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

alter table public.bahnfrei_notifications enable row level security;
alter table public.bahnfrei_push_subscriptions enable row level security;
-- Geräte nur bei echten Push-Diensten (Apple, Google, Mozilla, Microsoft) – die Funktion schickt dorthin
alter table public.bahnfrei_push_subscriptions drop constraint if exists bahnfrei_push_endpoint;
alter table public.bahnfrei_push_subscriptions add constraint bahnfrei_push_endpoint check (
  endpoint ~ '^https://([a-z0-9-]+\.)*(push\.apple\.com|googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)/'
) not valid;

drop policy if exists notifications_own_read on public.bahnfrei_notifications;
drop policy if exists notifications_own_update on public.bahnfrei_notifications;
drop policy if exists notifications_own_delete on public.bahnfrei_notifications;
create policy notifications_own_read on public.bahnfrei_notifications for select to authenticated using (user_id = auth.uid());
create policy notifications_own_update on public.bahnfrei_notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy notifications_own_delete on public.bahnfrei_notifications for delete to authenticated using (user_id = auth.uid());

drop policy if exists push_own on public.bahnfrei_push_subscriptions;
create policy push_own on public.bahnfrei_push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Möchte die Person diese Art Mitteilung? Schlüssel aus den Einstellungen im Profil.
-- Fehlender Schlüssel: Standard (alles an außer „Freund hat eingecheckt“). Vorschläge und Prüfungen: immer.
create or replace function public.bahnfrei_notify_wants(p_user uuid, p_kind text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when p_kind in ('friend_request', 'friend_accepted') then coalesce((s.notif ->> 'req')::boolean, true)
    when p_kind = 'friend_checkin' then coalesce((s.notif ->> 'friend')::boolean, false)
    when p_kind = 'incomplete' then coalesce((s.notif ->> 'incomplete')::boolean, true)
    else true
  end
  from bahnfrei_profile_settings s where s.user_id = p_user;
$$;

create or replace function public.bahnfrei_notify_add(p_user uuid, p_kind text, p_data jsonb, p_after interval default '0') returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_user is null or not coalesce(bahnfrei_notify_wants(p_user, p_kind), false) then return; end if;
  insert into bahnfrei_notifications (user_id, kind, data, send_after) values (p_user, p_kind, p_data, now() + p_after);
end $$;

-- Freundschaften: neue Anfrage → an die angefragte Person; angenommen → an die, die gefragt hat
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
drop trigger if exists bahnfrei_notify_friendship on public.bahnfrei_friendships;
create trigger bahnfrei_notify_friendship after insert or update on public.bahnfrei_friendships
  for each row execute function public.bahnfrei_trg_notify_friendship();

-- Check-in: an alle Freunde (die das eingeschaltet haben) und eine Erinnerung an sich selbst nach 2 Stunden
create or replace function public.bahnfrei_trg_notify_checkin() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  who text;
  bath_name text;
  f uuid;
begin
  select username into who from bahnfrei_profiles where id = new.user_id;
  select name into bath_name from bahnfrei_baths where id = new.bath_id;
  for f in
    select case when requester = new.user_id then addressee else requester end
    from bahnfrei_friendships where status = 'accepted' and new.user_id in (requester, addressee)
  loop
    perform bahnfrei_notify_add(f, 'friend_checkin', jsonb_build_object('user_id', new.user_id, 'username', who, 'bath_id', new.bath_id, 'bath_name', bath_name));
  end loop;
  -- ob sie dann noch unvollständig ist, prüft der Versand (bahnfrei_checkin_incomplete)
  perform bahnfrei_notify_add(new.user_id, 'incomplete', jsonb_build_object('checkin_id', new.id, 'bath_id', new.bath_id, 'bath_name', bath_name), interval '2 hours');
  return new;
end $$;
drop trigger if exists bahnfrei_notify_checkin on public.bahnfrei_checkins;
create trigger bahnfrei_notify_checkin after insert on public.bahnfrei_checkins
  for each row execute function public.bahnfrei_trg_notify_checkin();

-- Noch nichts Optionales ergänzt? (keine Sterne, Aktivitäten, Strecke, Notiz, Fotos)
create or replace function public.bahnfrei_checkin_incomplete(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(c.opt, '{}') = '{}' and coalesce(array_length(c.act, 1), 0) = 0 and c.meters is null
     and coalesce(c.note, '') = '' and not exists (select 1 from bahnfrei_photos p where p.checkin_id = c.id)
  from bahnfrei_checkins c where c.id = p_id and c.created_at > now() - interval '7 days';
$$;

-- Vorschläge: neu → an alle Admins; geprüft → an die Person, die vorgeschlagen hat
create or replace function public.bahnfrei_trg_notify_suggestion() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  who text;
  bath_name text;
  a uuid;
begin
  bath_name := coalesce(new.payload ->> 'name', (select name from bahnfrei_baths where id = new.bath_id), '');
  if tg_op = 'INSERT' then
    select username into who from bahnfrei_profiles where id = new.user_id;
    for a in select user_id from bahnfrei_profile_settings where is_admin and user_id <> new.user_id loop
      perform bahnfrei_notify_add(a, 'review', jsonb_build_object('suggestion_id', new.id, 'suggestion_kind', new.kind, 'bath_name', bath_name, 'username', who));
    end loop;
  elsif old.status = 'pending' and new.status in ('accepted', 'rejected') then
    perform bahnfrei_notify_add(new.user_id, 'suggestion_' || new.status,
      jsonb_build_object('suggestion_id', new.id, 'suggestion_kind', new.kind, 'bath_id', new.bath_id, 'bath_name', bath_name));
  end if;
  return new;
end $$;
drop trigger if exists bahnfrei_notify_suggestion on public.bahnfrei_suggestions;
create trigger bahnfrei_notify_suggestion after insert or update on public.bahnfrei_suggestions
  for each row execute function public.bahnfrei_trg_notify_suggestion();

-- Admin-Rechte: im SQL-Editor immer; aus der App nur durch einen Admin (gleich wie admin.sql)
create or replace function public.bahnfrei_settings_guard() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and not public.bahnfrei_is_admin() then new.is_admin := old.is_admin; end if;
  new.user_id := old.user_id;
  return new;
end $$;

-- Rechte nur für diese Objekte (geteiltes Projekt). Die Edge Function arbeitet mit dem Service-Schlüssel.
revoke all on public.bahnfrei_notifications, public.bahnfrei_push_subscriptions from anon;
grant select, insert, update, delete on public.bahnfrei_notifications, public.bahnfrei_push_subscriptions to authenticated;
grant all on public.bahnfrei_notifications, public.bahnfrei_push_subscriptions to service_role;
revoke execute on function public.bahnfrei_notify_wants, public.bahnfrei_notify_add, public.bahnfrei_trg_notify_friendship,
  public.bahnfrei_trg_notify_checkin, public.bahnfrei_checkin_incomplete, public.bahnfrei_trg_notify_suggestion
  from public, anon, authenticated;
grant execute on function public.bahnfrei_checkin_incomplete to service_role;
