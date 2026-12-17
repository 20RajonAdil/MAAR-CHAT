-- Applied via Supabase MCP as 'voice_duration': voice messages are attachments with an audio mime type and a duration.
alter table attachments add column duration_ms integer check (duration_ms is null or duration_ms between 0 and 900000);
