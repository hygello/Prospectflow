create or replace function public.pf_reserve_monthly_lead_search_with_credits(
  p_user_id uuid,
  p_limit integer default 30
)
returns table(allowed boolean,used integer,month_start date,credit_balance integer,credit_used boolean,credit_transaction_id uuid)
language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare v_month date:=date_trunc('month',timezone('utc',now()))::date; v_used integer; v_balance integer; v_ledger_id uuid;
begin
 if p_user_id is null or p_limit<0 then raise exception 'Invalid monthly search reservation'; end if;
 if p_limit>0 then
  insert into public.lead_search_user_monthly_usage as usage(user_id,month_start,search_count,updated_at)
  values(p_user_id,v_month,1,now())
  on conflict on constraint lead_search_user_monthly_usage_pkey
  do update set search_count=usage.search_count+1,updated_at=now()
  where usage.search_count<p_limit
  returning usage.search_count into v_used;
  if found then
   select coalesce(w.balance,0) into v_balance from public.lead_search_credit_wallets w where w.user_id=p_user_id;
   return query select true,v_used,v_month,coalesce(v_balance,0),false,null::uuid; return;
  end if;
 end if;
 select usage.search_count into v_used from public.lead_search_user_monthly_usage usage where usage.user_id=p_user_id and usage.month_start=v_month;
 insert into public.lead_search_credit_wallets(user_id,balance) values(p_user_id,0) on conflict(user_id) do nothing;
 select w.balance into v_balance from public.lead_search_credit_wallets w where w.user_id=p_user_id for update;
 if coalesce(v_balance,0)<=0 then return query select false,coalesce(v_used,0),v_month,0,false,null::uuid; return; end if;
 update public.lead_search_credit_wallets set balance=balance-1,updated_at=now() where user_id=p_user_id returning balance into v_balance;
 insert into public.lead_search_credit_ledger(user_id,entry_type,credits_delta,balance_after,description)
 values(p_user_id,'search_spend',-1,v_balance,'Additional Lead Finder search') returning id into v_ledger_id;
 return query select true,coalesce(v_used,0),v_month,v_balance,true,v_ledger_id;
end
$function$;
grant execute on function public.pf_reserve_monthly_lead_search_with_credits(uuid,integer) to service_role;
grant execute on function public.pf_refund_lead_search_credit(uuid,text) to service_role;