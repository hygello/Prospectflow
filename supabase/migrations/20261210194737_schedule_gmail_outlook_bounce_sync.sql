select cron.schedule(
  'pliko-gmail-outlook-bounce-sync',
  '*/5 * * * *',
  $job$
    with due as (
      select id, user_id
      from public.email_connections
      where provider in ('gmail','outlook')
        and status = 'connected'
        and (last_synced_at is null or last_synced_at < now() - interval '9 minutes')
      order by last_synced_at nulls first, created_at asc
      limit 25
    ),
    requests as (
      select net.http_post(
        url := 'https://skwpjtbqanhfngvoniqh.supabase.co/functions/v1/sync-external-inbox',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-pf-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'clickorflow_followup_scheduler_secret')
        ),
        body := jsonb_build_object(
          'action', 'sync',
          'mode', 'incremental',
          'internal_scheduler', true,
          'internal_user_id', due.user_id,
          'connection_id', due.id
        ),
        timeout_milliseconds := 55000
      ) as request_id
      from due
    )
    select count(*) from requests;
  $job$
);