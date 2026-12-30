
create or replace function private.create_referral_code_for_profile()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  if not exists(select 1 from public.referral_codes rc where rc.user_id=new.id) then
    insert into public.referral_codes(user_id,code,active)
    values(new.id,upper(substr(replace(gen_random_uuid()::text,'-',''),1,8)),true)
    on conflict do nothing;
  end if;
  return new;
end;
$$;
revoke all on function private.create_referral_code_for_profile() from public,anon,authenticated;
drop trigger if exists profile_create_referral_code on public.profiles;
create trigger profile_create_referral_code after insert on public.profiles
for each row execute function private.create_referral_code_for_profile();
