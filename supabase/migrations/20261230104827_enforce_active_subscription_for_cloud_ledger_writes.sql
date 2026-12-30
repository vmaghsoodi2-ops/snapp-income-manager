
create or replace function private.has_active_subscription(p_user_id uuid)
returns boolean language sql stable security definer set search_path=''
as $$
  select exists(select 1 from public.subscriptions s
    where s.user_id=p_user_id and s.status in ('trial','active') and s.ends_at>now());
$$;
revoke all on function private.has_active_subscription(uuid) from public,anon;
grant execute on function private.has_active_subscription(uuid) to authenticated;
drop policy if exists user_ledgers_insert_own on public.user_ledgers;
create policy user_ledgers_insert_own on public.user_ledgers for insert to authenticated
with check (
  (user_id=(select auth.uid()) and private.has_active_subscription((select auth.uid())))
  or (select public.is_admin())
);
drop policy if exists user_ledgers_update_own on public.user_ledgers;
create policy user_ledgers_update_own on public.user_ledgers for update to authenticated
using (user_id=(select auth.uid()) or (select public.is_admin()))
with check (
  (user_id=(select auth.uid()) and private.has_active_subscription((select auth.uid())))
  or (select public.is_admin())
);
