drop policy if exists "Users can read their mailbox identities" on public.mailbox_identities;
create policy "Users can read their mailbox identities"
on public.mailbox_identities
for select to authenticated
using (user_id = (select auth.uid()));

alter function n8n_backup_20261210.increment_workflow_version()
  set search_path = pg_catalog, n8n_backup_20261210;
alter function n8n_backup_20261210.prevent_deployment_key_delete()
  set search_path = pg_catalog, n8n_backup_20261210;

create table if not exists private.pg_net_http_response_archive as
  select * from net._http_response;
alter table private.pg_net_http_response_archive enable row level security;
revoke all on private.pg_net_http_response_archive from public, anon, authenticated;
grant select on private.pg_net_http_response_archive to service_role;

create schema if not exists extensions;
drop extension pg_net;
create extension pg_net with schema extensions;