create or replace function public.pf_upsert_business_catalog(p_rows jsonb)
returns integer language plpgsql security definer set search_path = pg_catalog, private
as $function$
declare v_count integer := 0;
begin
 if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'Business catalogue input must be a JSON array'; end if;
 insert into private.business_catalog(normalized_domain,business_name,website,industry,location,source_url,source_provider,verification_status,verification_evidence,last_verified_at,updated_at)
 select lower(trim(x.normalized_domain)),trim(x.business_name),trim(x.website),nullif(trim(x.industry),''),nullif(trim(x.location),''),trim(x.source_url),nullif(trim(x.source_provider),''),'verified',coalesce(x.verification_evidence,'{}'::jsonb),now(),now()
 from jsonb_to_recordset(p_rows) as x(normalized_domain text,business_name text,website text,industry text,location text,source_url text,source_provider text,verification_evidence jsonb)
 where coalesce(trim(x.normalized_domain),'')<>'' and coalesce(trim(x.business_name),'')<>'' and coalesce(trim(x.website),'')<>'' and coalesce(trim(x.source_url),'')<>''
 on conflict(normalized_domain) do update set business_name=excluded.business_name,website=excluded.website,industry=excluded.industry,location=excluded.location,source_url=excluded.source_url,source_provider=excluded.source_provider,verification_status='verified',verification_evidence=excluded.verification_evidence,last_verified_at=now(),updated_at=now();
 get diagnostics v_count = row_count;
 return v_count;
end;
$function$;
revoke all on function public.pf_upsert_business_catalog(jsonb) from public, anon, authenticated;
grant execute on function public.pf_upsert_business_catalog(jsonb) to service_role;