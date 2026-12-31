create or replace function private.account_control_for(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(value -> p_user_id::text, '{}'::jsonb)
  from public.app_settings
  where key = 'account_controls'
  limit 1;
$$;

create or replace function private.is_user_blocked(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((private.account_control_for(p_user_id)->>'blocked')::boolean, false);
$$;

revoke all on function private.account_control_for(uuid) from public, anon, authenticated;
revoke all on function private.is_user_blocked(uuid) from public, anon;
grant execute on function private.is_user_blocked(uuid) to authenticated;

create or replace function public.get_my_account_status()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'blocked', private.is_user_blocked((select auth.uid())),
    'reason', coalesce(private.account_control_for((select auth.uid()))->>'reason', '')
  );
$$;

revoke all on function public.get_my_account_status() from public, anon;
grant execute on function public.get_my_account_status() to authenticated;

create or replace function private.has_active_subscription(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists(
    select 1
    from public.subscriptions s
    where s.user_id = p_user_id
      and s.status in ('trial', 'active')
      and (s.ends_at is null or s.ends_at > now())
  );
$$;

revoke all on function private.has_active_subscription(uuid) from public, anon;
grant execute on function private.has_active_subscription(uuid) to authenticated;

drop policy if exists user_ledgers_insert_own on public.user_ledgers;
create policy user_ledgers_insert_own
on public.user_ledgers for insert to authenticated
with check (
  (user_id = (select auth.uid())
    and private.has_active_subscription((select auth.uid()))
    and not private.is_user_blocked((select auth.uid())))
  or (select public.is_admin())
);

drop policy if exists user_ledgers_update_own on public.user_ledgers;
create policy user_ledgers_update_own
on public.user_ledgers for update to authenticated
using (user_id = (select auth.uid()) or (select public.is_admin()))
with check (
  (user_id = (select auth.uid())
    and private.has_active_subscription((select auth.uid()))
    and not private.is_user_blocked((select auth.uid())))
  or (select public.is_admin())
);
