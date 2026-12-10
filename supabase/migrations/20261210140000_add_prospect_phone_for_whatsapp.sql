-- Add an optional public business phone to existing prospects.
-- This extends the existing Supabase database; it does not replace any data or keys.
alter table public.prospects
  add column if not exists phone text;

create index if not exists prospects_user_phone_idx
  on public.prospects (user_id, phone)
  where phone is not null and phone <> '';
