create table if not exists public.prospect_email_drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  prospect_id uuid not null references public.prospects(id) on delete cascade,
  campaign_context text not null,
  subject text not null default '',
  body text not null default '',
  business_name text,
  site_insight text,
  evidence_url text,
  format text,
  ai_used boolean not null default false,
  model_version text,
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint prospect_email_drafts_user_prospect_unique unique(user_id,prospect_id)
);
create index if not exists prospect_email_drafts_prospect_id_idx on public.prospect_email_drafts(prospect_id);
alter table public.prospect_email_drafts enable row level security;
revoke all on public.prospect_email_drafts from public, anon;
grant select,insert,update,delete on public.prospect_email_drafts to authenticated;
drop policy if exists "Users can manage their personalized email drafts" on public.prospect_email_drafts;
create policy "Users can manage their personalized email drafts"
on public.prospect_email_drafts for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);
create trigger enforce_subscription_prospect_email_drafts
before insert or update or delete on public.prospect_email_drafts
for each row execute function private.pf_enforce_subscription_read_only();
comment on table public.prospect_email_drafts is
  'User-owned personalized outreach drafts persisted across sessions; access is owner-scoped and subscription-guarded.';