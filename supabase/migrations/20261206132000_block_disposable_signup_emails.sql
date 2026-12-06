create table if not exists private.disposable_email_domains (
  domain text primary key,
  added_at timestamptz not null default now(),
  constraint disposable_email_domain_normalized check (
    domain = lower(domain) and position('@' in domain) = 0 and length(domain) between 3 and 253
  )
);
alter table private.disposable_email_domains enable row level security;
revoke all on table private.disposable_email_domains from public, anon, authenticated;
insert into private.disposable_email_domains(domain) values
('10minutemail.com'),('10minutemail.net'),('20minutemail.com'),('burnermail.io'),
('dispostable.com'),('emailondeck.com'),('fakeinbox.com'),('getairmail.com'),
('getnada.com'),('guerrillamail.com'),('guerrillamailblock.com'),('maildrop.cc'),
('mailinator.com'),('mailnesia.com'),('mohmal.com'),('sharklasers.com'),
('temp-mail.org'),('tempmail.com'),('tempmail.net'),('throwawaymail.com'),
('trashmail.com'),('yopmail.com')
on conflict (domain) do nothing;
create or replace function private.reject_disposable_email_signup()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare email_domain text;
begin
  email_domain := pg_catalog.lower(pg_catalog.split_part(coalesce(new.email, ''), '@', 2));
  if email_domain <> '' and exists (
    select 1 from private.disposable_email_domains d where d.domain = email_domain
  ) then
    raise exception using errcode = '23514',
      message = 'Please use a permanent email address to create your account.';
  end if;
  return new;
end;
$$;
revoke all on function private.reject_disposable_email_signup() from public, anon, authenticated;
drop trigger if exists pf_reject_disposable_email_signup on auth.users;
create trigger pf_reject_disposable_email_signup
before insert or update of email on auth.users
for each row execute function private.reject_disposable_email_signup();
