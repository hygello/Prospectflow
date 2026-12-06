create table if not exists private.user_api_rate_limits (
  user_id uuid not null,
  action text not null,
  window_started_at timestamptz not null default clock_timestamp(),
  request_count integer not null default 1,
  primary key (user_id, action),
  constraint user_api_rate_limits_action_check check (action ~ '^[a-z0-9_]{1,40}$'),
  constraint user_api_rate_limits_count_check check (request_count >= 0)
);

alter table private.user_api_rate_limits enable row level security;
revoke all on table private.user_api_rate_limits from public, anon, authenticated;

create or replace function public.pf_take_user_rate_slot(
  p_user_id uuid,
  p_action text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, private
as $function$
declare
  v_count integer;
  v_limit integer := greatest(1, least(coalesce(p_limit, 1), 1000));
  v_window integer := greatest(1, least(coalesce(p_window_seconds, 1), 86400));
begin
  if p_user_id is null or p_action is null or p_action !~ '^[a-z0-9_]{1,40}$' then
    return false;
  end if;

  insert into private.user_api_rate_limits as r
    (user_id, action, window_started_at, request_count)
  values
    (p_user_id, p_action, clock_timestamp(), 1)
  on conflict (user_id, action) do update
    set window_started_at = case
          when r.window_started_at + make_interval(secs => v_window) <= clock_timestamp()
          then clock_timestamp() else r.window_started_at end,
        request_count = case
          when r.window_started_at + make_interval(secs => v_window) <= clock_timestamp()
          then 1 else r.request_count + 1 end
  returning request_count into v_count;

  return v_count <= v_limit;
end;
$function$;

revoke all on function public.pf_take_user_rate_slot(uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.pf_take_user_rate_slot(uuid, text, integer, integer) to service_role;
