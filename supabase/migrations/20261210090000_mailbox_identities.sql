-- Per-mailbox sender identity and signature customization.
create table if not exists public.mailbox_identities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  connection_id uuid not null references public.email_connections(id) on delete cascade,
  sender_name text not null default '',
  job_title text not null default '',
  company_name text not null default '',
  phone text not null default '',
  website text not null default '',
  signature_text text not null default '',
  images jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique(user_id, connection_id),
  constraint mailbox_identities_images_array check (jsonb_typeof(images) = 'array'),
  constraint mailbox_identities_images_max_three check (jsonb_array_length(images) <= 3)
);
create index if not exists mailbox_identities_user_idx on public.mailbox_identities(user_id);
alter table public.mailbox_identities enable row level security;
drop policy if exists "Users can read their mailbox identities" on public.mailbox_identities;
create policy "Users can read their mailbox identities" on public.mailbox_identities for select to authenticated using (user_id = auth.uid());
-- Writes are performed only by the authenticated mailbox-identity Edge Function
-- using the service role after validating ownership, image count and image bytes.

-- Serialize image-count checks per account so parallel saves cannot exceed the
-- three-image account-wide limit. This is a trigger-only, invoker function.
create schema if not exists private;
create or replace function private.enforce_mailbox_identity_image_cap()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  existing_count integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 0));
  select coalesce(sum(jsonb_array_length(images)), 0)::integer
    into existing_count
    from public.mailbox_identities
   where user_id = new.user_id
     and id is distinct from new.id;
  if existing_count + jsonb_array_length(new.images) > 3 then
    raise exception 'A user may store at most three mailbox signature images in total.';
  end if;
  return new;
end;
$$;
revoke all on function private.enforce_mailbox_identity_image_cap() from public, anon, authenticated;
grant execute on function private.enforce_mailbox_identity_image_cap() to service_role;
drop trigger if exists mailbox_identity_image_cap on public.mailbox_identities;
create trigger mailbox_identity_image_cap
before insert or update of images, user_id
on public.mailbox_identities
for each row execute function private.enforce_mailbox_identity_image_cap();

-- Server-only sliding-window throttle for image processing requests.
create table if not exists public.mailbox_identity_rate_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_started_at timestamptz not null default now(),
  request_count integer not null default 0 check (request_count >= 0)
);
alter table public.mailbox_identity_rate_limits enable row level security;
revoke all on public.mailbox_identity_rate_limits from anon, authenticated;
grant all on public.mailbox_identity_rate_limits to service_role;

create or replace function public.consume_mailbox_identity_rate_limit(
  p_user_id uuid,
  p_max integer default 8,
  p_window_seconds integer default 60
)
returns boolean
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  current_count integer;
begin
  insert into public.mailbox_identity_rate_limits(user_id, window_started_at, request_count)
  values (p_user_id, now(), 1)
  on conflict (user_id) do update
    set request_count = case
      when public.mailbox_identity_rate_limits.window_started_at
           <= now() - make_interval(secs => greatest(1, p_window_seconds))
      then 1
      else public.mailbox_identity_rate_limits.request_count + 1
    end,
    window_started_at = case
      when public.mailbox_identity_rate_limits.window_started_at
           <= now() - make_interval(secs => greatest(1, p_window_seconds))
      then now()
      else public.mailbox_identity_rate_limits.window_started_at
    end
  returning request_count into current_count;
  return current_count <= greatest(1, p_max);
end;
$$;
revoke all on function public.consume_mailbox_identity_rate_limit(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_mailbox_identity_rate_limit(uuid, integer, integer) to service_role;
