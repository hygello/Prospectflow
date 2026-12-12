-- Enforce the selected plan's connected-mailbox cap atomically.
-- Resend/Brevo API integrations are sending providers, not inbox mailboxes.
create or replace function private.pf_enforce_plan_mailbox_cap()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private, auth
as $$
declare
  v_limit integer := 0;
  v_connected_count integer := 0;
  v_price_id text;
  v_app_meta jsonb;
  v_uid uuid;
begin
  if new.status is distinct from 'connected'
     or new.provider not in ('gmail', 'outlook', 'custom_imap_smtp') then
    return new;
  end if;

  v_uid := auth.uid();
  if v_uid is not null and v_uid is distinct from new.user_id then
    raise exception using errcode = '42501', message = 'Mailbox ownership check failed.';
  end if;

  -- Serialize connection attempts per user so simultaneous requests cannot
  -- exceed the selected plan's mailbox allowance.
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 0));

  select raw_app_meta_data into v_app_meta
  from auth.users
  where id = new.user_id;

  if coalesce(v_app_meta->>'lifetime_access', 'false') = 'true'
     and v_app_meta->>'access_grant' = 'complimentary_lifetime' then
    v_limit := 5;
  else
    select s.price_id into v_price_id
    from public.subscriptions s
    where s.user_id = new.user_id
      and s.status = 'active'
      and (s.ends_at is null or s.ends_at > now())
    order by s.created_at desc
    limit 1;

    if v_price_id = 'starter-monthly' then
      v_limit := 1;
    elsif v_price_id = 'professional-monthly' then
      v_limit := 3;
    elsif v_price_id = 'business-monthly' then
      v_limit := 5;
    elsif v_price_id in ('access-1-month', 'access-2-months', 'access-3-months', 'access-6-months', 'access-12-months') then
      -- Preserve the former allowance for customers whose legacy subscription
      -- is still active.
      v_limit := 5;
    else
      raise exception using
        errcode = '42501',
        message = 'An active Pliko Flow subscription is required to connect a mailbox.';
    end if;
  end if;

  select count(*)::integer into v_connected_count
  from public.email_connections c
  where c.user_id = new.user_id
    and c.provider in ('gmail', 'outlook', 'custom_imap_smtp')
    and c.status = 'connected'
    and c.id is distinct from new.id;

  if v_connected_count >= v_limit then
    raise exception using
      errcode = '23514',
      message = format('Your plan allows up to %s connected mailbox(es). Disconnect one or upgrade your plan.', v_limit);
  end if;

  return new;
end;
$$;

revoke all on function private.pf_enforce_plan_mailbox_cap() from public, anon, authenticated;

drop trigger if exists pf_limit_connected_mailboxes on public.email_connections;
create trigger pf_limit_connected_mailboxes
before insert or update of status, provider, user_id
on public.email_connections
for each row execute function private.pf_enforce_plan_mailbox_cap();
