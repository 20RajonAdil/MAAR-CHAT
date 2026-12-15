-- Applied to the project via Supabase MCP as migration "private_chats".
create function is_member(conv uuid) returns boolean language sql security definer stable set search_path = public as
$$ select exists (select 1 from conversation_members where conversation_id = conv and user_id = auth.uid()) $$;
revoke all on function is_member(uuid) from public, anon;
grant execute on function is_member(uuid) to authenticated;
create policy "read co-members" on conversation_members for select to authenticated using (is_member(conversation_id));

create function open_private_chat(other_numeric_id bigint) returns uuid
language plpgsql security definer set search_path = public as $$
declare other uuid; conv uuid;
begin
  if auth.uid() is null or not exists (select 1 from profiles where id = auth.uid() and status = 'active') then raise exception 'not allowed'; end if;
  select id into other from profiles where numeric_id = other_numeric_id;
  if other is null then raise exception 'user not found'; end if;
  if other = auth.uid() then raise exception 'cannot chat with yourself'; end if;
  perform pg_advisory_xact_lock(hashtextextended(least(auth.uid()::text, other::text) || greatest(auth.uid()::text, other::text), 0));
  select c.id into conv from conversations c where c.kind = 'private'
    and exists (select 1 from conversation_members m where m.conversation_id = c.id and m.user_id = auth.uid())
    and exists (select 1 from conversation_members m where m.conversation_id = c.id and m.user_id = other) limit 1;
  if conv is null then
    insert into conversations (kind) values ('private') returning id into conv;
    insert into conversation_members (conversation_id, user_id) values (conv, auth.uid()), (conv, other);
  end if;
  return conv;
end $$;
revoke all on function open_private_chat(bigint) from public, anon;
grant execute on function open_private_chat(bigint) to authenticated;
alter publication supabase_realtime add table conversation_members;
