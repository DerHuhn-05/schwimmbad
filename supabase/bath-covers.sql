-- Bahnfrei: Titelbild je Bad. Alle angemeldeten Nutzer sehen es, jeder kann es ersetzen oder entfernen.
-- Die Datei liegt im Ordner der Person, die sie hochgeladen hat: <user_id>/covers/<bad>-<zeit>.jpg
-- Einmal im SQL-Editor des Projekts zela-2027 ausführen. Darf mehrfach laufen, ändert keine anderen Daten.
-- BEGIN covers
create table if not exists public.bahnfrei_bath_covers (
  bath_id text primary key references public.bahnfrei_baths (id) on delete cascade,
  path text not null unique,
  user_id uuid not null references public.bahnfrei_profiles (id) on delete cascade,
  no_people_confirmed boolean not null check (no_people_confirmed),
  updated_at timestamptz not null default now()
);
alter table public.bahnfrei_bath_covers enable row level security;
drop policy if exists covers_read on public.bahnfrei_bath_covers;
create policy covers_read on public.bahnfrei_bath_covers for select to authenticated using (true);
revoke all on public.bahnfrei_bath_covers from anon, authenticated;
grant select on public.bahnfrei_bath_covers to authenticated;
grant all on public.bahnfrei_bath_covers to service_role;

-- Ersetzte Bilder: dürfen danach von jedem Angemeldeten gelöscht werden (Aufräumen der Datei)
create table if not exists public.bahnfrei_cover_trash (
  path text primary key,
  replaced_at timestamptz not null default now()
);
alter table public.bahnfrei_cover_trash enable row level security;
revoke all on public.bahnfrei_cover_trash from anon, authenticated;
grant all on public.bahnfrei_cover_trash to service_role;

-- Für die Speicher-Regeln: ist die Datei ein aktuelles oder ein ersetztes Titelbild?
create or replace function public.bahnfrei_cover_file(p_name text, p_replaced boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select case when p_replaced then exists (select 1 from bahnfrei_cover_trash t where t.path = p_name)
              else exists (select 1 from bahnfrei_bath_covers c where c.path = p_name) end;
$$;

-- Setzen/ersetzen nur über diese Funktion; gibt den Pfad des alten Bildes zurück (zum Löschen der Datei)
create or replace function public.bahnfrei_set_bath_cover(p_bath text, p_path text) returns text
language plpgsql security definer set search_path = public as $$
declare old text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_path is null or p_path not like auth.uid()::text || '/covers/%' or p_path like '%..%' then raise exception 'bad_path'; end if;
  if not exists (select 1 from bahnfrei_baths where id = p_bath) then raise exception 'unknown_bath'; end if;
  select path into old from bahnfrei_bath_covers where bath_id = p_bath for update;
  insert into bahnfrei_bath_covers (bath_id, path, user_id, no_people_confirmed, updated_at)
  values (p_bath, p_path, auth.uid(), true, now())
  on conflict (bath_id) do update set path = excluded.path, user_id = excluded.user_id, no_people_confirmed = true, updated_at = now();
  if old is not null and old <> p_path then
    insert into bahnfrei_cover_trash (path) values (old) on conflict do nothing;
    return old;
  end if;
  return null;
end $$;

create or replace function public.bahnfrei_remove_bath_cover(p_bath text) returns text
language plpgsql security definer set search_path = public as $$
declare old text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  delete from bahnfrei_bath_covers where bath_id = p_bath returning path into old;
  if old is not null then insert into bahnfrei_cover_trash (path) values (old) on conflict do nothing; end if;
  return old;
end $$;

revoke execute on function public.bahnfrei_set_bath_cover, public.bahnfrei_remove_bath_cover, public.bahnfrei_cover_file from public, anon, authenticated;
grant execute on function public.bahnfrei_set_bath_cover, public.bahnfrei_remove_bath_cover, public.bahnfrei_cover_file to authenticated;

-- Speicher: aktuelle Titelbilder darf jeder Angemeldete sehen; ersetzte darf jeder löschen
drop policy if exists bahnfrei_covers_view on storage.objects;
create policy bahnfrei_covers_view on storage.objects for select to authenticated
  using (bucket_id = 'bahnfrei-photos' and (storage.foldername(name))[2] = 'covers'
         and (public.bahnfrei_cover_file(name, false) or public.bahnfrei_cover_file(name, true)));
drop policy if exists bahnfrei_covers_delete_replaced on storage.objects;
create policy bahnfrei_covers_delete_replaced on storage.objects for delete to authenticated
  using (bucket_id = 'bahnfrei-photos' and (storage.foldername(name))[2] = 'covers' and public.bahnfrei_cover_file(name, true));
-- END covers
notify pgrst, 'reload schema';
