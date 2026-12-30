alter policy chat_read on public.chat_messages
  using ((sender_id = (select auth.uid())) or (recipient_id = (select auth.uid())) or (select public.is_admin()));
alter policy chat_send on public.chat_messages
  with check ((sender_id = (select auth.uid())) and (sender_id <> recipient_id));
alter policy chat_update on public.chat_messages
  using ((recipient_id = (select auth.uid())) or (select public.is_admin()))
  with check ((recipient_id = (select auth.uid())) or (select public.is_admin()));

alter policy ledger_access on public.ledger_entries
  using ((owner_id = (select auth.uid())) or (select public.is_admin()))
  with check ((owner_id = (select auth.uid())) or (select public.is_admin()));

alter policy gps_access on public.location_points
  using ((owner_id = (select auth.uid())) or (select public.is_admin()))
  with check (
    ((owner_id = (select auth.uid())) or (select public.is_admin()))
    and exists (
      select 1 from public.shifts s
      where s.id = location_points.shift_id
        and ((s.owner_id = (select auth.uid())) or (select public.is_admin()))
    )
  );

alter policy profile_insert on public.profiles
  with check (id = (select auth.uid()));
alter policy profile_select on public.profiles
  using ((id = (select auth.uid())) or (select public.is_admin()));
alter policy profile_update on public.profiles
  using ((id = (select auth.uid())) or (select public.is_admin()))
  with check ((id = (select auth.uid())) or (select public.is_admin()));

alter policy referral_insert on public.referral_codes
  with check (user_id = (select auth.uid()));
alter policy referral_read on public.referral_codes
  using ((user_id = (select auth.uid())) or (select public.is_admin()));

alter policy conversion_read on public.referral_conversions
  using ((referrer_id = (select auth.uid())) or (referred_id = (select auth.uid())) or (select public.is_admin()));

alter policy shift_access on public.shifts
  using ((owner_id = (select auth.uid())) or (select public.is_admin()))
  with check ((owner_id = (select auth.uid())) or (select public.is_admin()));

alter policy subscription_read on public.subscriptions
  using ((user_id = (select auth.uid())) or (select public.is_admin()));

alter policy vehicle_access on public.vehicles
  using ((owner_id = (select auth.uid())) or (select public.is_admin()))
  with check ((owner_id = (select auth.uid())) or (select public.is_admin()));
