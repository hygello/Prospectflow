create or replace function private.pf_limit_user_prospect_inserts()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, private, public, auth
as $function$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    return new;
  end if;

  if new.user_id is distinct from v_user_id then
    raise exception 'Not authorized to create this prospect'
      using errcode = '42501';
  end if;

  if not public.pf_take_user_rate_slot(v_user_id, 'prospect_insert', 200, 60) then
    raise exception 'Too many prospect records were added. Please wait a minute and try again.'
      using errcode = 'P0001';
  end if;

  return new;
end;
$function$;

revoke all on function private.pf_limit_user_prospect_inserts() from public, anon, authenticated;

drop trigger if exists prospects_insert_rate_limit on public.prospects;
create trigger prospects_insert_rate_limit
before insert on public.prospects
for each row
execute function private.pf_limit_user_prospect_inserts();
