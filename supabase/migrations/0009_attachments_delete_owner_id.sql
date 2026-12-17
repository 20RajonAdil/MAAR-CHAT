-- Applied via Supabase MCP: delete policy on attachments also accepts owner_id.
drop policy "attachments delete own" on storage.objects;
create policy "attachments delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'attachments' and (owner = auth.uid() or owner_id = auth.uid()::text));
