-- Per-mailbox sender identity and signature customization.
create table if not exists public.mailbox_identities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  connection_id uuid not null references public.email_connections(id) on delete cascade,
  sender_name text not null default '',
  job_title text not null default '',
  company_name text not null default '',
  phone text not null default '',
  website text not null default '',
  signature_text text not null default '',
  signature_html text not null default '',
  images jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique(user_id, connection_id),
  constraint mailbox_identities_images_array check (jsonb_typeof(images) = 'array'),
  constraint mailbox_identities_images_max_three check (jsonb_array_length(images) <= 3)
);
create index if not exists mailbox_identities_user_idx on public.mailbox_identities(user_id);
alter table public.mailbox_identities enable row level security;
drop policy if exists "Users can read their mailbox identities" on public.mailbox_identities;
create policy "Users can read their mailbox identities" on public.mailbox_identities for select to authenticated using (user_id = auth.uid());
drop policy if exists "Users can insert their mailbox identities" on public.mailbox_identities;
create policy "Users can insert their mailbox identities" on public.mailbox_identities for insert to authenticated with check (user_id = auth.uid() and exists (select 1 from public.email_connections c where c.id = connection_id and c.user_id = auth.uid()));
drop policy if exists "Users can update their mailbox identities" on public.mailbox_identities;
create policy "Users can update their mailbox identities" on public.mailbox_identities for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid() and exists (select 1 from public.email_connections c where c.id = connection_id and c.user_id = auth.uid()));
drop policy if exists "Users can delete their mailbox identities" on public.mailbox_identities;
create policy "Users can delete their mailbox identities" on public.mailbox_identities for delete to authenticated using (user_id = auth.uid());
