-- Applied via Supabase MCP as 'call_cancel': callers can mark their call as ended; this triggers a push that stops the ringing on other phones.
alter table call_events add column ended_at timestamptz;
create policy "caller ends call" on call_events for update to authenticated using (caller_id = auth.uid()) with check (caller_id = auth.uid());
revoke update on call_events from authenticated, anon;
grant update (ended_at) on call_events to authenticated;
create trigger call_cancel_push after update of ended_at on call_events for each row when (old.ended_at is null and new.ended_at is not null) execute function push_notify('call_cancel');
