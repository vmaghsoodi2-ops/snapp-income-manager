
create table if not exists public.payment_settings (
  id boolean primary key default true check (id),
  bank_name text,
  card_number text,
  card_holder text,
  support_admin_user_id uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.payment_settings enable row level security;
revoke all on public.payment_settings from anon,authenticated;
grant select,insert,update on public.payment_settings to authenticated;
create policy payment_settings_read_authenticated on public.payment_settings for select to authenticated using (true);
create policy payment_settings_admin_write on public.payment_settings for all to authenticated
using ((select public.is_admin())) with check ((select public.is_admin()));
insert into public.payment_settings(id) values(true) on conflict(id) do nothing;
