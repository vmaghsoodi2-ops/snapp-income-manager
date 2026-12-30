
create or replace function private.validate_payment_request_amount()
returns trigger language plpgsql security definer set search_path=''
as $$
declare cfg jsonb; expected numeric(14,0); ref_owner uuid;
begin
  select value into cfg from public.app_settings where key='subscription_config' limit 1;
  expected := case new.plan_months
    when 1 then coalesce((cfg->>'price1Month')::numeric,30000)
    when 2 then coalesce((cfg->>'price2Month')::numeric,60000)
    when 3 then coalesce((cfg->>'price3Month')::numeric,90000)
    when 12 then coalesce((cfg->>'price12Month')::numeric,360000)
    else null end;
  if expected is null or new.amount<>expected then raise exception 'Payment amount does not match the configured plan price'; end if;
  if nullif(trim(coalesce(new.referral_code,'')),'') is not null then
    select user_id into ref_owner from public.referral_codes
     where upper(code)=upper(trim(new.referral_code)) and active=true limit 1;
    if ref_owner is null or ref_owner=new.user_id then raise exception 'Referral code is invalid'; end if;
  end if;
  return new;
end;
$$;
revoke all on function private.validate_payment_request_amount() from public,anon,authenticated;
drop trigger if exists payment_request_validate_before_insert on public.payment_requests;
create trigger payment_request_validate_before_insert before insert on public.payment_requests
for each row execute function private.validate_payment_request_amount();
