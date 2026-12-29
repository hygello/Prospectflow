create schema if not exists private;
create table if not exists private.business_catalog (
  id uuid primary key default gen_random_uuid(),
  normalized_domain text not null unique,
  business_name text not null,
  website text not null,
  industry text,
  location text,
  source_url text not null,
  source_provider text,
  first_discovered_at timestamptz not null default now(),
  last_verified_at timestamptz not null default now(),
  verification_status text not null default 'verified'
    check (verification_status in ('verified','needs_review')),
  verification_evidence jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists business_catalog_industry_idx on private.business_catalog (industry);
create index if not exists business_catalog_location_idx on private.business_catalog (location);
alter table private.business_catalog enable row level security;
revoke all on private.business_catalog from public, anon, authenticated;
grant usage on schema private to service_role;
grant select, insert, update on private.business_catalog to service_role;
comment on table private.business_catalog is 'Owner-operated catalogue of verified public business identities. Excludes personal contact names, email addresses, phone numbers, user notes, and private search data.';