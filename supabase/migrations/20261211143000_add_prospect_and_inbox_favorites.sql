-- Add per-user favorite flags to prospects and inbox messages.
-- Existing owner-scoped RLS policies continue to control access.
alter table public.prospects
  add column if not exists is_favorite boolean not null default false;

alter table public.inbox_messages
  add column if not exists is_favorite boolean not null default false;
