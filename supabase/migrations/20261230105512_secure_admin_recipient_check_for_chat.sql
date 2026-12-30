create or replace function private.is_admin_account(p_user_id uuid)
returns boolean language sql stable security definer set search_path=''
as $$
  select exists(
    select 1 from auth.users u
    where u.id=p_user_id and u.raw_app_meta_data->>'role'='admin'
  );
$$;
revoke all on function private.is_admin_account(uuid) from public,anon;
grant execute on function private.is_admin_account(uuid) to authenticated;
drop policy if exists chat_send on public.chat_messages;
create policy chat_send on public.chat_messages for insert to authenticated
with check (
  sender_id=(select auth.uid()) and sender_id<>recipient_id and
  ((select public.is_admin()) or private.is_admin_account(recipient_id))
);
