alter table public.payment_requests
  drop constraint if exists payment_requests_plan_months_check;

alter table public.payment_requests
  add constraint payment_requests_plan_months_check
  check (plan_months between 1 and 60);

create or replace function private.validate_payment_request_amount()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  cfg jsonb;
  monthly_price numeric(14,0);
  expected_amount numeric(14,0);
  discount numeric(14,0) := 0;
  reward public.referral_rewards%rowtype;
  ref_owner uuid;
begin
  if new.plan_months is null or new.plan_months < 1 or new.plan_months > 60 then
    raise exception 'Subscription duration must be between 1 and 60 months';
  end if;

  select value into cfg
    from public.app_settings
   where key = 'subscription_config'
   limit 1;

  monthly_price := coalesce((cfg->>'price1Month')::numeric, 30000);
  if monthly_price < 1 then
    raise exception 'Monthly subscription price is not configured';
  end if;

  expected_amount := monthly_price * new.plan_months;

  if new.referral_reward_id is not null then
    select * into reward
      from public.referral_rewards
     where id = new.referral_reward_id
       and user_id = new.user_id
       and uses_remaining > 0;
    if not found then
      raise exception 'Referral discount is not available';
    end if;
    discount := case reward.discount_type
      when 'percent' then round(expected_amount * least(reward.discount_value, 100) / 100)
      else least(expected_amount, round(reward.discount_value))
    end;
  end if;

  new.discount_amount := discount;
  if new.amount <> greatest(0, expected_amount - discount) then
    raise exception 'Payment amount does not match the configured monthly price and duration';
  end if;

  if nullif(trim(coalesce(new.referral_code, '')), '') is not null then
    select user_id into ref_owner
      from public.referral_codes
     where upper(code) = upper(trim(new.referral_code))
       and active = true
     limit 1;
    if ref_owner is null or ref_owner = new.user_id then
      raise exception 'Referral code is invalid';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function private.validate_payment_request_amount() from public, anon, authenticated;
