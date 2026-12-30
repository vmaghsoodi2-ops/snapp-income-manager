
alter table public.payment_settings
  add column if not exists subscription_config jsonb not null default
  '{"price1Month":30000,"price2Month":60000,"price3Month":90000,"price12Month":360000}'::jsonb;
