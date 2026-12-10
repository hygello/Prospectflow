-- Add covering indexes for foreign keys identified by the Supabase database linter.
-- Existing leading-column indexes are intentionally left unchanged.
create index if not exists discovered_leads_prospect_id_idx
  on public.discovered_leads (prospect_id);

create index if not exists discovered_leads_search_id_idx
  on public.discovered_leads (search_id);

create index if not exists email_campaign_jobs_campaign_id_idx
  on public.email_campaign_jobs (campaign_id);

create index if not exists email_campaign_jobs_connection_id_idx
  on public.email_campaign_jobs (connection_id);

create index if not exists inbox_messages_connection_id_idx
  on public.inbox_messages (connection_id);

create index if not exists campaign_sequence_steps_user_id_idx
  on public.campaign_sequence_steps (user_id);

create index if not exists campaign_sequence_enrollments_prospect_id_idx
  on public.campaign_sequence_enrollments (prospect_id);

create index if not exists campaign_sequence_enrollments_user_id_idx
  on public.campaign_sequence_enrollments (user_id);
