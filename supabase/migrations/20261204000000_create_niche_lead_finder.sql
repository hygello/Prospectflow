create table if not exists public.lead_searches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  niche text not null,
  location text,
  target_type text not null default 'businesses' check (target_type in ('businesses','creators','both')),
  keywords text[] not null default '{}',
  sources text[] not null default '{websites,directories,instagram,facebook,tiktok}',
  results_count integer not null default 0 check (results_count >= 0),
  status text not null default 'completed' check (status in ('running','completed','failed')),
  error_message text,
  created_at timestamptz not null default now()
);
create table if not exists public.discovered_leads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  search_id uuid references public.lead_searches(id) on delete set null,
  source text not null default 'web',
  source_url text,
  business_name text not null,
  contact_name text,
  email text,
  website text,
  industry text,
  location text,
  description text,
  email_status text not null default 'unverified' check (email_status in ('published','unverified','verified','invalid','unavailable')),
  confidence numeric(4,3) not null default 0.500 check (confidence >= 0 and confidence <= 1),
  imported_to_prospects boolean not null default false,
  prospect_id uuid references public.prospects(id) on delete set null,
  raw_result jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists lead_searches_user_created_idx on public.lead_searches(user_id, created_at desc);
create index if not exists discovered_leads_user_created_idx on public.discovered_leads(user_id, created_at desc);
create index if not exists discovered_leads_user_email_idx on public.discovered_leads(user_id, lower(email)) where email is not null;
alter table public.lead_searches enable row level security;
alter table public.discovered_leads enable row level security;
drop policy if exists "Users can read own lead searches" on public.lead_searches;
create policy "Users can read own lead searches" on public.lead_searches for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Users can read own discovered leads" on public.discovered_leads;
create policy "Users can read own discovered leads" on public.discovered_leads for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Users can update own discovered leads" on public.discovered_leads;
create policy "Users can update own discovered leads" on public.discovered_leads for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Users can delete own discovered leads" on public.discovered_leads;
create policy "Users can delete own discovered leads" on public.discovered_leads for delete to authenticated using (auth.uid() = user_id);
grant select on public.lead_searches to authenticated;
grant select, update, delete on public.discovered_leads to authenticated;
