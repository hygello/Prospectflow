alter table public.lead_searches drop constraint if exists lead_searches_target_type_check;

alter table public.lead_searches
  add constraint lead_searches_target_type_check
  check (target_type = any (array['businesses'::text, 'creators'::text, 'professionals'::text, 'both'::text]));
