-- 0007: delivery + read receipts (WhatsApp-style ticks). Run once in the Supabase SQL editor.
-- A message is "sent" when it exists, "delivered" when the other person's app has received it,
-- and "read" when they have opened the chat with it on screen.
create table message_receipts (
  message_id uuid not null references messages on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  delivered_at timestamptz not null default now(),
  read_at timestamptz,
  primary key (message_id, user_id)
);
create index on message_receipts (user_id);
alter table message_receipts enable row level security;
-- You see your own receipts, and the receipts for messages you sent. Nobody writes directly; only the functions below.
create policy "sender or owner sees receipts" on message_receipts for select to authenticated
  using (user_id = auth.uid() or exists (select 1 from messages m where m.id = message_id and m.sender_id = auth.uid()));
alter publication supabase_realtime add table message_receipts;

-- Mark everything addressed to me (last 30 days) as delivered.
create function mark_delivered() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  insert into message_receipts (message_id, user_id)
  select m.id, auth.uid() from messages m join conversations c on c.id = m.conversation_id
  where m.sender_id <> auth.uid() and m.deleted_at is null and m.created_at > now() - interval '30 days'
    and (c.kind = 'shared' or is_member(c.id))
  on conflict (message_id, user_id) do nothing;
end $$;
revoke all on function mark_delivered() from public, anon;
grant execute on function mark_delivered() to authenticated;

-- Mark a conversation as read (also counts as delivered).
create function mark_read(conv uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  if not exists (select 1 from conversations c where c.id = conv and (c.kind = 'shared' or is_member(c.id))) then return; end if;
  insert into message_receipts (message_id, user_id, delivered_at, read_at)
  select m.id, auth.uid(), now(), now() from messages m
  where m.conversation_id = conv and m.sender_id <> auth.uid() and m.deleted_at is null
  on conflict (message_id, user_id) do update set read_at = now() where message_receipts.read_at is null;
end $$;
revoke all on function mark_read(uuid) from public, anon;
grant execute on function mark_read(uuid) to authenticated;
