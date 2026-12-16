-- 0006: usernames (@adil), password accounts, new-device notices, admin user deletion.
-- Run this once in the Supabase SQL editor.
-- Also in Supabase: Authentication -> Providers -> Email: turn OFF "Confirm email".

-- ---------- usernames ----------
alter table profiles add column if not exists username text;

-- Give existing members a username based on their display name.
do $$
declare r record; base text; cand text;
begin
  for r in select id, display_name from profiles where username is null order by created_at loop
    base := left(lower(regexp_replace(r.display_name, '[^a-zA-Z0-9]', '', 'g')), 14);
    if char_length(base) < 3 then base := 'user'; end if;
    cand := base;
    while exists (select 1 from profiles where username = cand) loop
      cand := base || floor(random() * 10000)::int;
    end loop;
    update profiles set username = cand where id = r.id;
  end loop;
end $$;

alter table profiles alter column username set not null;
alter table profiles add constraint username_format check (username ~ '^[a-z0-9_.]{3,20}$');
create unique index profiles_username_key on profiles (username);
-- Usernames are not in the grant list for updates, so members cannot change them directly.

create function username_available(u text) returns boolean
language sql security definer stable set search_path = public as
$$ select not exists (select 1 from profiles where username = lower(btrim(u))) $$;
grant execute on function username_available(text) to anon, authenticated;

-- Registration now takes a username as well.
drop function register_profile(text, text);
create function register_profile(code text, name text, uname text) returns profiles
language plpgsql security definer set search_path = public, extensions as $$
declare p profiles; nid bigint; clean text := btrim(name); u text := lower(btrim(uname));
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into p from profiles where id = auth.uid();
  if found then return p; end if;
  if not check_access_code(code) then raise exception 'bad access code'; end if;
  if char_length(clean) not between 1 and 40 then raise exception 'invalid name'; end if;
  if u !~ '^[a-z0-9_.]{3,20}$' then raise exception 'invalid username'; end if;
  if exists (select 1 from profiles where username = u) then raise exception 'username taken'; end if;
  loop
    nid := 10000000 + floor(random() * 90000000)::bigint;
    begin
      insert into profiles (id, numeric_id, display_name, username) values (auth.uid(), nid, clean, u) returning * into p;
      return p;
    exception when unique_violation then
      if exists (select 1 from profiles where username = u) then raise exception 'username taken'; end if;
      if exists (select 1 from profiles where id = auth.uid()) then raise; end if;
    end;
  end loop;
end $$;
revoke all on function register_profile(text, text, text) from public, anon;
grant execute on function register_profile(text, text, text) to authenticated;

-- Old guest accounts (no password yet) may pick their username once, while securing the account.
create function set_username(u text) returns void
language plpgsql security definer set search_path = public as $$
declare v text := lower(btrim(u));
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) is not true then raise exception 'username is locked'; end if;
  if v !~ '^[a-z0-9_.]{3,20}$' then raise exception 'invalid username'; end if;
  update profiles set username = v where id = auth.uid();
exception when unique_violation then raise exception 'username taken';
end $$;
revoke all on function set_username(text) from public, anon;
grant execute on function set_username(text) to authenticated;

-- ---------- new-device notices ----------
create table login_devices (
  user_id uuid not null references profiles on delete cascade,
  device_id text not null check (char_length(device_id) <= 100),
  label text not null check (char_length(label) <= 100),
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  primary key (user_id, device_id)
);
alter table login_devices enable row level security;
create policy "see own devices" on login_devices for select to authenticated using (user_id = auth.uid());

-- Returns true only when this is a NEW device for an account that already had another one.
create function note_device(did text, lbl text) returns boolean
language plpgsql security definer set search_path = public as $$
declare had int; ins boolean;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select count(*) into had from login_devices where user_id = auth.uid();
  insert into login_devices (user_id, device_id, label) values (auth.uid(), left(did, 100), left(lbl, 100))
    on conflict (user_id, device_id) do update set last_seen = now(), label = excluded.label
    returning (xmax = 0) into ins;
  return ins and had > 0;
end $$;
revoke all on function note_device(text, text) from public, anon;
grant execute on function note_device(text, text) to authenticated;
alter publication supabase_realtime add table login_devices;

-- ---------- admin: delete a user completely ----------
-- Called only by the admin-delete-user edge function (service role).
create function admin_purge_user(uid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  -- private chats the user was in go away with them
  delete from attachments where conversation_id in (
    select c.id from conversations c join conversation_members m on m.conversation_id = c.id
    where c.kind = 'private' and m.user_id = uid);
  delete from conversations where id in (
    select c.id from conversations c join conversation_members m on m.conversation_id = c.id
    where c.kind = 'private' and m.user_id = uid);
  -- their messages in the shared room
  delete from attachments where message_id in (select id from messages where sender_id = uid);
  alter table messages disable trigger messages_guard_t;
  update messages set reply_to = null where reply_to in (select id from messages where sender_id = uid);
  alter table messages enable trigger messages_guard_t;
  delete from messages where sender_id = uid;
  -- anything else in public that points at the user without ON DELETE CASCADE (e.g. push tokens)
  for r in
    select c.conrelid::regclass as tbl, a.attname as col
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and array_length(c.conkey, 1) = 1
      and c.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)
      and c.confdeltype in ('a', 'r')
      and (select relnamespace from pg_class where oid = c.conrelid) = 'public'::regnamespace
  loop
    execute format('delete from %s where %I = $1', r.tbl, r.col) using uid;
  end loop;
end $$;
revoke all on function admin_purge_user(uuid) from public, anon, authenticated;
grant execute on function admin_purge_user(uuid) to service_role;

-- ---------- make yourself admin ----------
-- 1) select username, display_name, numeric_id from profiles;
-- 2) update profiles set is_admin = true where username = 'YOUR_USERNAME';
