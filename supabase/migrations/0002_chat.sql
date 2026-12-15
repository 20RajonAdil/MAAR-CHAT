-- Registration: creates the profile with a unique random numeric ID. Requires the access code.
create function register_profile(code text, name text) returns profiles
language plpgsql security definer set search_path = public, extensions as $$
declare p profiles; nid bigint; clean text := btrim(name);
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into p from profiles where id = auth.uid();
  if found then return p; end if;
  if not check_access_code(code) then raise exception 'bad access code'; end if;
  if char_length(clean) not between 1 and 40 then raise exception 'invalid name'; end if;
  loop
    nid := 10000000 + floor(random() * 90000000)::bigint;
    begin
      insert into profiles (id, numeric_id, display_name) values (auth.uid(), nid, clean) returning * into p;
      return p;
    exception when unique_violation then
      if exists (select 1 from profiles where id = auth.uid()) then raise; end if;
    end;
  end loop;
end $$;
revoke all on function register_profile(text, text) from public, anon;
grant execute on function register_profile(text, text) to authenticated;

-- Only body / deleted_at can change; deleting for everyone blanks the body permanently.
create function messages_guard() returns trigger language plpgsql as $$
begin
  if new.id <> old.id or new.conversation_id <> old.conversation_id or new.sender_id <> old.sender_id
     or new.created_at <> old.created_at or new.reply_to is distinct from old.reply_to then
    raise exception 'immutable column';
  end if;
  if old.deleted_at is not null then raise exception 'message deleted'; end if;
  if new.deleted_at is not null then new.body := null;
  elsif new.body is distinct from old.body then new.edited_at := now(); end if;
  return new;
end $$;
create trigger messages_guard_t before update on messages for each row execute function messages_guard();

alter table messages add constraint body_len check (body is null or char_length(body) <= 4000);
