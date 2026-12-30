
create table if not exists public.referral_rewards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  milestone integer not null check(milestone>0),
  discount_type text not null check(discount_type in ('percent','fixed')),
  discount_value numeric(14,2) not null check(discount_value>=0),
  uses_remaining integer not null default 1 check(uses_remaining>=0),
  created_at timestamptz not null default now(),
  used_at timestamptz,
  unique(user_id,milestone)
);
create index if not exists referral_rewards_user_idx on public.referral_rewards(user_id,created_at desc);
alter table public.referral_rewards enable row level security;
revoke all on public.referral_rewards from anon,authenticated;
grant select on public.referral_rewards to authenticated;
create policy referral_rewards_read_own_admin on public.referral_rewards for select to authenticated
using(user_id=(select auth.uid()) or (select public.is_admin()));
alter table public.payment_requests
  add column if not exists referral_reward_id uuid references public.referral_rewards(id),
  add column if not exists discount_amount numeric(14,0) not null default 0;

create or replace function private.validate_payment_request_amount()
returns trigger language plpgsql security definer set search_path=''
as $$
declare cfg jsonb; plan_price numeric(14,0); discount numeric(14,0):=0;
  reward public.referral_rewards%rowtype; ref_owner uuid;
begin
  select value into cfg from public.app_settings where key='subscription_config' limit 1;
  plan_price := case new.plan_months
    when 1 then coalesce((cfg->>'price1Month')::numeric,30000)
    when 2 then coalesce((cfg->>'price2Month')::numeric,60000)
    when 3 then coalesce((cfg->>'price3Month')::numeric,90000)
    when 12 then coalesce((cfg->>'price12Month')::numeric,360000)
    else null end;
  if plan_price is null then raise exception 'Payment plan is invalid'; end if;
  if new.referral_reward_id is not null then
    select * into reward from public.referral_rewards
     where id=new.referral_reward_id and user_id=new.user_id and uses_remaining>0 for update;
    if not found then raise exception 'Referral discount is not available'; end if;
    discount := case reward.discount_type
      when 'percent' then round(plan_price*least(reward.discount_value,100)/100)
      else least(plan_price,round(reward.discount_value)) end;
    update public.referral_rewards set uses_remaining=uses_remaining-1,
      used_at=case when uses_remaining-1=0 then now() else used_at end
     where id=reward.id;
  end if;
  new.discount_amount:=discount;
  if new.amount<>greatest(0,plan_price-discount) then
    raise exception 'Payment amount does not match the configured plan price and available discount';
  end if;
  if nullif(trim(coalesce(new.referral_code,'')),'') is not null then
    select user_id into ref_owner from public.referral_codes
     where upper(code)=upper(trim(new.referral_code)) and active=true limit 1;
    if ref_owner is null or ref_owner=new.user_id then raise exception 'Referral code is invalid'; end if;
  end if;
  return new;
end;
$$;
revoke all on function private.validate_payment_request_amount() from public,anon,authenticated;

create or replace function private.activate_subscription_after_payment()
returns trigger language plpgsql security definer set search_path=''
as $$
declare current_end timestamptz; ref_owner uuid; cfg jsonb;
  paid_count integer; reward_threshold integer; reward_type text; reward_value numeric;
begin
  if old.status<>'approved' and new.status='approved' then
    select max(s.ends_at) into current_end from public.subscriptions s
      where s.user_id=new.user_id and s.status in ('active','trial') and s.ends_at>now();
    insert into public.subscriptions(user_id,plan_code,status,starts_at,ends_at,amount,paid_at)
    values(new.user_id,new.plan_months||'_month','active',
      greatest(coalesce(current_end,now()),now()),
      greatest(coalesce(current_end,now()),now())+make_interval(months=>new.plan_months),
      new.amount,now());
    if nullif(trim(coalesce(new.referral_code,'')),'') is not null then
      select rc.user_id into ref_owner from public.referral_codes rc
       where upper(rc.code)=upper(trim(new.referral_code)) and rc.active=true limit 1;
      if ref_owner is not null and ref_owner<>new.user_id then
        insert into public.referral_conversions(referral_code_id,referrer_id,referred_id,status,paid_at)
        select rc.id,rc.user_id,new.user_id,'paid',now() from public.referral_codes rc
         where upper(rc.code)=upper(trim(new.referral_code)) and rc.active=true
        on conflict(referred_id) do update set status='paid',paid_at=excluded.paid_at;
        select value into cfg from public.app_settings where key='subscription_config' limit 1;
        reward_threshold:=greatest(1,coalesce((cfg->>'referralCount')::integer,10));
        reward_type:=case when cfg->>'referralType'='fixed' then 'fixed' else 'percent' end;
        reward_value:=greatest(0,coalesce((cfg->>'referralValue')::numeric,10));
        select count(*) into paid_count from public.referral_conversions
          where referrer_id=ref_owner and status='paid';
        if paid_count>=reward_threshold and mod(paid_count,reward_threshold)=0 then
          insert into public.referral_rewards(user_id,milestone,discount_type,discount_value,uses_remaining)
          values(ref_owner,paid_count,reward_type,reward_value,1)
          on conflict(user_id,milestone) do nothing;
        end if;
      end if;
    end if;
    update public.payment_requests set reviewed_at=coalesce(reviewed_at,now()) where id=new.id;
  elsif old.status<>'rejected' and new.status='rejected' then
    update public.payment_requests set reviewed_at=coalesce(reviewed_at,now()) where id=new.id;
  end if;
  return new;
end;
$$;
revoke all on function private.activate_subscription_after_payment() from public,anon,authenticated;
