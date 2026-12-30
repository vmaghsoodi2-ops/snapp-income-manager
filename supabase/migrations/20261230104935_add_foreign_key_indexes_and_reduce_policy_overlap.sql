
drop policy if exists payment_settings_admin_write on public.payment_settings;
drop policy if exists payment_settings_admin_insert on public.payment_settings;
drop policy if exists payment_settings_admin_update on public.payment_settings;
create policy payment_settings_admin_insert on public.payment_settings for insert to authenticated
with check ((select public.is_admin()));
create policy payment_settings_admin_update on public.payment_settings for update to authenticated
using ((select public.is_admin())) with check ((select public.is_admin()));
create index if not exists announcements_created_by_idx on public.announcements(created_by);
create index if not exists chat_messages_sender_id_idx on public.chat_messages(sender_id);
create index if not exists ledger_entries_shift_id_idx on public.ledger_entries(shift_id);
create index if not exists location_points_owner_id_idx on public.location_points(owner_id);
create index if not exists payment_settings_support_admin_idx on public.payment_settings(support_admin_user_id);
create index if not exists referral_codes_user_id_idx on public.referral_codes(user_id);
create index if not exists referral_conversions_referral_code_id_idx on public.referral_conversions(referral_code_id);
create index if not exists referral_conversions_referrer_id_idx on public.referral_conversions(referrer_id);
create index if not exists shifts_vehicle_id_idx on public.shifts(vehicle_id);
create index if not exists subscriptions_user_id_idx on public.subscriptions(user_id);
create index if not exists vehicles_owner_id_idx on public.vehicles(owner_id);
