create extension if not exists pgcrypto;

create table app_settings (
  id int primary key default 1 check (id = 1),
  access_code_hash text not null
);
-- initial code 6676, hashed (change via admin later)
insert into app_settings (access_code_hash) values (crypt('6676', gen_salt('bf')));
alter table app_settings enable row level security; -- no policies: server-only

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  numeric_id bigint not null unique,
  display_name text not null check (char_length(display_name) between 1 and 40),
  avatar_url text,
  is_admin boolean not null default false,
  status text not null default 'active' check (status in ('active','restricted','suspended')),
  created_at timestamptz not null default now()
);
alter table profiles enable row level security;
create policy "members read profiles" on profiles for select to authenticated using (true);
create policy "update own name/avatar" on profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create table conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('shared','private')),
  created_at timestamptz not null default now()
);
create table conversation_members (
  conversation_id uuid references conversations on delete cascade,
  user_id uuid references profiles on delete cascade,
  primary key (conversation_id, user_id)
);
create table messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations on delete cascade,
  sender_id uuid not null references profiles,
  body text,
  reply_to uuid references messages,
  edited_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);
create index on messages (conversation_id, created_at desc);

alter table conversations enable row level security;
alter table conversation_members enable row level security;
alter table messages enable row level security;

create policy "read shared or own private conversations" on conversations for select to authenticated
  using (kind = 'shared' or exists (select 1 from conversation_members m where m.conversation_id = id and m.user_id = auth.uid()));
create policy "read own memberships" on conversation_members for select to authenticated using (user_id = auth.uid());
create policy "read messages" on messages for select to authenticated using (
  exists (select 1 from conversations c where c.id = conversation_id and
    (c.kind = 'shared' or exists (select 1 from conversation_members m where m.conversation_id = c.id and m.user_id = auth.uid()))));
create policy "send messages" on messages for insert to authenticated with check (
  sender_id = auth.uid() and exists (select 1 from profiles p where p.id = auth.uid() and p.status = 'active') and
  exists (select 1 from conversations c where c.id = conversation_id and
    (c.kind = 'shared' or exists (select 1 from conversation_members m where m.conversation_id = c.id and m.user_id = auth.uid()))));
create policy "edit own messages" on messages for update to authenticated using (sender_id = auth.uid()) with check (sender_id = auth.uid());

insert into conversations (kind) values ('shared');
alter publication supabase_realtime add table messages;

create function check_access_code(candidate text) returns boolean
language sql security definer set search_path = public, extensions as
$$ select access_code_hash = crypt(candidate, access_code_hash) from app_settings where id = 1 $$;
revoke all on function check_access_code(text) from public, anon, authenticated;
grant execute on function check_access_code(text) to service_role;
