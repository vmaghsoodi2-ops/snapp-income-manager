create or replace function private.create_trial_subscription_for_new_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  trial_days integer := 3;
  configured_value jsonb;
begin
  select value into configured_value
  from public.app_settings
  where key = 'subscription_config'
  limit 1;

  if configured_value ? 'trialDays' then
    trial_days := greatest(0, least(3650, (configured_value->>'trialDays')::integer));
  end if;

  insert into public.subscriptions (
    user_id, plan_code, status, starts_at, ends_at, amount, paid_at
  )
  values (
    new.id,
    'trial',
    case when trial_days > 0 then 'trial' else 'expired' end,
    now(),
    case when trial_days > 0 then now() + make_interval(days => trial_days) else now() end,
    0,
    null
  );

  return new;
end;
$$;

revoke all on function private.create_trial_subscription_for_new_profile() from public, anon, authenticated;

drop trigger if exists create_trial_subscription_after_profile_insert on public.profiles;
create trigger create_trial_subscription_after_profile_insert
after insert on public.profiles
for each row
execute function private.create_trial_subscription_for_new_profile();
