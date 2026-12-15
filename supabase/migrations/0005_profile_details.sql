-- Applied to the project via Supabase MCP as migration "profile_details".
-- Adds about/location (user-entered), public 'avatars' bucket (5 MB, jpeg/png/webp, own folder only),
-- and restricts profile updates to display_name, avatar_url, about, location (blocks self-promotion to admin).
alter table profiles add column about text check (char_length(about) <= 160), add column location text check (char_length(location) <= 60);
revoke update on profiles from authenticated, anon;
grant update (display_name, avatar_url, about, location) on profiles to authenticated;
alter publication supabase_realtime add table profiles;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 5242880, array['image/jpeg','image/png','image/webp']) on conflict (id) do nothing;
create policy "avatars upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatars delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
