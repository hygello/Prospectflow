update public.subscription_prices
set plan_name = 'Pliko Flow Access',
    updated_at = now()
where plan_name = 'ProspectFlow Access';