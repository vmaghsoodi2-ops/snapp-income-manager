drop policy if exists announcement_admin on public.announcements;
create policy announcement_admin_insert on public.announcements
  for insert to authenticated with check ((select public.is_admin()));
create policy announcement_admin_update on public.announcements
  for update to authenticated using ((select public.is_admin()))
  with check ((select public.is_admin()));
create policy announcement_admin_delete on public.announcements
  for delete to authenticated using ((select public.is_admin()));

drop policy if exists referral_admin on public.referral_codes;
alter policy referral_insert on public.referral_codes
  with check ((user_id = (select auth.uid())) or (select public.is_admin()));
create policy referral_admin_update on public.referral_codes
  for update to authenticated using ((select public.is_admin()))
  with check ((select public.is_admin()));
create policy referral_admin_delete on public.referral_codes
  for delete to authenticated using ((select public.is_admin()));

drop policy if exists conversion_admin on public.referral_conversions;
create policy conversion_admin_insert on public.referral_conversions
  for insert to authenticated with check ((select public.is_admin()));
create policy conversion_admin_update on public.referral_conversions
  for update to authenticated using ((select public.is_admin()))
  with check ((select public.is_admin()));
create policy conversion_admin_delete on public.referral_conversions
  for delete to authenticated using ((select public.is_admin()));

drop policy if exists subscription_admin on public.subscriptions;
create policy subscription_admin_insert on public.subscriptions
  for insert to authenticated with check ((select public.is_admin()));
create policy subscription_admin_update on public.subscriptions
  for update to authenticated using ((select public.is_admin()))
  with check ((select public.is_admin()));
create policy subscription_admin_delete on public.subscriptions
  for delete to authenticated using ((select public.is_admin()));
