
drop policy if exists chat_send on public.chat_messages;
create policy chat_send on public.chat_messages for insert to authenticated
with check (
  sender_id=(select auth.uid()) and sender_id<>recipient_id and
  (
    (select public.is_admin()) or
    exists(select 1 from auth.users u where u.id=recipient_id and u.raw_app_meta_data->>'role'='admin')
  )
);
create or replace function private.prevent_notification_edits()
returns trigger language plpgsql set search_path=''
as $$
begin
  if new.id is distinct from old.id
     or new.user_id is distinct from old.user_id
     or new.title is distinct from old.title
     or new.body is distinct from old.body
     or new.kind is distinct from old.kind
     or new.created_at is distinct from old.created_at then
    raise exception 'Notification content is immutable';
  end if;
  return new;
end;
$$;
drop trigger if exists user_notifications_immutable_content on public.user_notifications;
create trigger user_notifications_immutable_content before update on public.user_notifications
for each row execute function private.prevent_notification_edits();
