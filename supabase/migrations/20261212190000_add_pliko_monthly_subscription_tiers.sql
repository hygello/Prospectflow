-- Replace duration bundles with three monthly subscription tiers.
-- Existing price rows are retained so active subscriptions and in-flight payments
-- can still be verified against their original duration and price.

-- Multiple plans now share a one-month duration, so duration itself cannot remain unique.
alter table public.subscription_prices
  drop constraint if exists subscription_prices_duration_months_key;
update public.subscription_prices
set active = false, updated_at = now()
where id in ('access-1-month','access-2-months','access-3-months','access-6-months','access-12-months');

insert into public.subscription_prices (
  id, plan_name, duration_months, usd_amount_minor, ngn_amount_minor,
  currency_note, active, discount_percent, ngn_per_usd
)
values
  ('starter-monthly', 'Starter', 1, 1900, 2625876,
   'NGN equivalent calculated at the existing configured rate of ₦1,382.04/USD.',
   true, 0, 1382.0400),
  ('professional-monthly', 'Professional', 1, 4900, 6771996,
   'NGN equivalent calculated at the existing configured rate of ₦1,382.04/USD.',
   true, 0, 1382.0400),
  ('business-monthly', 'Business', 1, 9900, 13682196,
   'NGN equivalent calculated at the existing configured rate of ₦1,382.04/USD.',
   true, 0, 1382.0400)
on conflict (id) do update
set plan_name = excluded.plan_name,
    duration_months = excluded.duration_months,
    usd_amount_minor = excluded.usd_amount_minor,
    ngn_amount_minor = excluded.ngn_amount_minor,
    currency_note = excluded.currency_note,
    active = excluded.active,
    discount_percent = excluded.discount_percent,
    ngn_per_usd = excluded.ngn_per_usd,
    updated_at = now();
