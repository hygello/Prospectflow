-- Durable CRM webhook queue, automatic retries, and database event triggers.
-- Existing integration secrets and delivery history are preserved.

alter table public.crm_webhook_deliveries
  add column if not exists event_payload jsonb not null default '{}'::jsonb,
  add column if not exists event_id uuid,
  add column if not exists next_attempt_at timestamptz not null default now(),
  add column if not exists last_attempt_at timestamptz,
  add column if not exists locked_at timestamptz,
  add column if not exists last_error text;

alter table public.crm_webhook_deliveries
  drop constraint if exists crm_webhook_deliveries_status_check;
alter table public.crm_webhook_deliveries
  add constraint crm_webhook_deliveries_status_check
  check (status = any(array['pending','processing','delivered','failed']::text[]));

create index if not exists crm_webhook_deliveries_due_idx
  on public.crm_webhook_deliveries(status,next_attempt_at,created_at)
  where status in ('pending','processing');
create unique index if not exists crm_webhook_deliveries_event_unique
  on public.crm_webhook_deliveries(integration_id,event_type,entity_id)
  where entity_id is not null;

create schema if not exists private;

create or replace function private.pf_queue_crm_webhook_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event text;
  v_payload jsonb;
  v_id uuid := gen_random_uuid();
begin
  v_event := case when TG_TABLE_NAME='prospects' then 'prospect.created' else 'lead.captured' end;
  v_payload := jsonb_build_object(
    'id',v_id,
    'object','event',
    'type',v_event,
    'created_at',now(),
    'data',to_jsonb(NEW)
  );
  insert into public.crm_webhook_deliveries(
    integration_id,user_id,event_type,entity_id,status,attempt_count,event_id,event_payload,next_attempt_at
  )
  select i.id,NEW.user_id,v_event,NEW.id,'pending',0,v_id,v_payload,now()
  from public.crm_webhook_integrations i
  where i.user_id=NEW.user_id
    and i.enabled=true
    and v_event=any(i.events)
  on conflict (integration_id,event_type,entity_id) where entity_id is not null do nothing;
  return NEW;
end;
$$;

revoke all on function private.pf_queue_crm_webhook_event() from public,anon,authenticated;

drop trigger if exists pf_queue_prospect_created_webhook on public.prospects;
create trigger pf_queue_prospect_created_webhook
after insert on public.prospects
for each row execute function private.pf_queue_crm_webhook_event();

drop trigger if exists pf_queue_lead_captured_webhook on public.lead_capture_submissions;
create trigger pf_queue_lead_captured_webhook
after insert on public.lead_capture_submissions
for each row execute function private.pf_queue_crm_webhook_event();

create or replace function public.pf_claim_crm_webhook_deliveries(p_limit integer default 10)
returns setof public.crm_webhook_deliveries
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with candidates as (
    select d.id
    from public.crm_webhook_deliveries d
    where (
      (d.status='pending' and d.next_attempt_at<=now())
      or (d.status='processing' and d.locked_at<now()-interval '5 minutes')
    )
    order by d.next_attempt_at,d.created_at
    for update skip locked
    limit greatest(1,least(coalesce(p_limit,10),50))
  )
  update public.crm_webhook_deliveries d
  set status='processing',
      attempt_count=d.attempt_count+1,
      last_attempt_at=now(),
      locked_at=now()
  from candidates c
  where d.id=c.id
  returning d.*;
end;
$$;

revoke all on function public.pf_claim_crm_webhook_deliveries(integer) from public,anon,authenticated;
grant execute on function public.pf_claim_crm_webhook_deliveries(integer) to service_role;

alter table public.crm_webhook_deliveries enable row level security;

do $$
begin
  if not exists(select 1 from cron.job where jobname='pliko-crm-webhook-delivery') then
    perform cron.schedule(
      'pliko-crm-webhook-delivery',
      '* * * * *',
      $job$
      select net.http_post(
        url:='https://skwpjtbqanhfngvoniqh.supabase.co/functions/v1/crm-webhooks',
        headers:=jsonb_build_object(
          'Content-Type','application/json',
          'x-pf-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='clickorflow_followup_scheduler_secret')
        ),
        body:=jsonb_build_object('action','worker','limit',10),
        timeout_milliseconds:=45000
      );
      $job$
    );
  end if;
end;
$$;
