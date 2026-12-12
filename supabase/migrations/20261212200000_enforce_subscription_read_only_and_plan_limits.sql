-- Preserve expired customers' workspace data while preventing direct client writes.
-- Service-role webhook and sync jobs continue to operate; user-facing Edge Functions
-- separately enforce the same entitlement before privileged writes.
create or replace function private.pf_enforce_subscription_read_only()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private, auth
as $$
declare
  v_user_id uuid;
  v_app_meta jsonb;
  v_has_valid_subscription boolean;
  v_has_expired_subscription boolean;
begin
  -- Only enforce this for a signed-in user's own row. Privileged service-role
  -- processes (payment verification, inbound mail sync) have no auth.uid().
  v_user_id := auth.uid();
  if v_user_id is null then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  if tg_op = 'DELETE' then
    if (to_jsonb(old)->>'user_id')::uuid is distinct from v_user_id then
      return old;
    end if;
  else
    if (to_jsonb(new)->>'user_id')::uuid is distinct from v_user_id then
      return new;
    end if;
  end if;

  select raw_app_meta_data into v_app_meta
  from auth.users
  where id = v_user_id;

  if coalesce(v_app_meta->>'lifetime_access', 'false') = 'true'
     and v_app_meta->>'access_grant' = 'complimentary_lifetime' then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  select exists (
    select 1
    from public.subscriptions s
    where s.user_id = v_user_id
      and s.status = 'active'
      and (s.ends_at is null or s.ends_at > now())
  ) into v_has_valid_subscription;

  if v_has_valid_subscription then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  select exists (
    select 1
    from public.subscriptions s
    where s.user_id = v_user_id
      and (
        s.status = 'expired'
        or (s.status in ('active', 'cancelled') and s.ends_at is not null and s.ends_at <= now())
      )
  ) into v_has_expired_subscription;

  if v_has_expired_subscription then
    raise exception using
      errcode = '42501',
      message = 'SUBSCRIPTION_READ_ONLY: Your subscription has expired. Renew to make workspace changes.';
  end if;

  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$$;

revoke all on function private.pf_enforce_subscription_read_only() from public, anon, authenticated;

do $$
declare
  r record;
begin
  for r in
    select c.table_schema, c.table_name
    from information_schema.columns c
    join information_schema.tables t
      on t.table_schema = c.table_schema
     and t.table_name = c.table_name
    where c.table_schema = 'public'
      and c.column_name = 'user_id'
      and c.udt_name = 'uuid'
      and t.table_type = 'BASE TABLE'
      and c.table_name not in (
        'subscriptions',
        'payment_transactions',
        'lead_search_credit_purchases',
        'lead_search_credit_wallets',
        'lead_search_credit_transactions'
      )
  loop
    execute format(
      'drop trigger if exists pf_subscription_read_only_guard on %I.%I',
      r.table_schema, r.table_name
    );
    execute format(
      'create trigger pf_subscription_read_only_guard
       before insert or update or delete on %I.%I
       for each row execute function private.pf_enforce_subscription_read_only()',
      r.table_schema, r.table_name
    );
  end loop;
end;
$$;
