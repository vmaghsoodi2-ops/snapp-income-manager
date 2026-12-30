create table if not exists public.user_ledgers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_ledgers enable row level security;

revoke all on table public.user_ledgers from anon, authenticated;
grant select, insert, update, delete on table public.user_ledgers to authenticated;

create policy user_ledgers_select_own
on public.user_ledgers for select
to authenticated
using ((select auth.uid()) = user_id);

create policy user_ledgers_insert_own
on public.user_ledgers for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy user_ledgers_update_own
on public.user_ledgers for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy user_ledgers_delete_own
on public.user_ledgers for delete
to authenticated
using ((select auth.uid()) = user_id);
