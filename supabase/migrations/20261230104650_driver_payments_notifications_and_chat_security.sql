
create table if not exists public.payment_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount numeric(14,0) not null check (amount > 0),
  plan_months integer not null check (plan_months in (1,2,3,12)),
  transferred_at date not null,
  transaction_ref text,
  receipt_path text not null,
  referral_code text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index if not exists payment_requests_user_created_idx on public.payment_requests(user_id,created_at desc);
create index if not exists payment_requests_status_created_idx on public.payment_requests(status,created_at desc);
alter table public.payment_requests enable row level security;
revoke all on public.payment_requests from anon, authenticated;
grant select,insert,update on public.payment_requests to authenticated;
create policy payment_request_owner_read on public.payment_requests for select to authenticated
using (user_id=(select auth.uid()) or (select public.is_admin()));
create policy payment_request_owner_insert on public.payment_requests for insert to authenticated
with check (user_id=(select auth.uid()) and status='pending' and reviewed_at is null and admin_note is null);
create policy payment_request_admin_update on public.payment_requests for update to authenticated
using ((select public.is_admin())) with check ((select public.is_admin()));

create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  body text not null,
  kind text not null default 'info',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists user_notifications_user_created_idx on public.user_notifications(user_id,created_at desc);
alter table public.user_notifications enable row level security;
revoke all on public.user_notifications from anon, authenticated;
grant select,insert,update on public.user_notifications to authenticated;
create policy notifications_read_own on public.user_notifications for select to authenticated
using (user_id=(select auth.uid()) or (select public.is_admin()));
create policy notifications_admin_insert on public.user_notifications for insert to authenticated
with check ((select public.is_admin()));
create policy notifications_read_mark on public.user_notifications for update to authenticated
using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));

create or replace function private.prevent_chat_message_edits()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.id is distinct from old.id
     or new.sender_id is distinct from old.sender_id
     or new.recipient_id is distinct from old.recipient_id
     or new.body is distinct from old.body
     or new.created_at is distinct from old.created_at then
    raise exception 'Message content and participants are immutable';
  end if;
  return new;
end;
$$;
drop trigger if exists chat_messages_immutable_content on public.chat_messages;
create trigger chat_messages_immutable_content before update on public.chat_messages
for each row execute function private.prevent_chat_message_edits();

create or replace function private.activate_subscription_after_payment()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare current_end timestamptz; ref_owner uuid;
begin
  if old.status <> 'approved' and new.status='approved' then
    select max(s.ends_at) into current_end from public.subscriptions s
      where s.user_id=new.user_id and s.status in ('active','trial') and s.ends_at>now();
    insert into public.subscriptions(user_id,plan_code,status,starts_at,ends_at,amount,paid_at)
    values(new.user_id,new.plan_months||'_month','active',
      greatest(coalesce(current_end,now()),now()),
      greatest(coalesce(current_end,now()),now())+make_interval(months=>new.plan_months),
      new.amount,now());
    if nullif(trim(coalesce(new.referral_code,'')),'') is not null then
      select rc.user_id into ref_owner from public.referral_codes rc
       where upper(rc.code)=upper(trim(new.referral_code)) and rc.active=true limit 1;
      if ref_owner is not null and ref_owner<>new.user_id then
        insert into public.referral_conversions(referral_code_id,referrer_id,referred_id,status,paid_at)
        select rc.id,rc.user_id,new.user_id,'paid',now() from public.referral_codes rc
         where upper(rc.code)=upper(trim(new.referral_code)) and rc.active=true
        on conflict(referred_id) do update set status='paid',paid_at=excluded.paid_at;
      end if;
    end if;
    update public.payment_requests set reviewed_at=coalesce(reviewed_at,now()) where id=new.id;
  elsif old.status <> 'rejected' and new.status='rejected' then
    update public.payment_requests set reviewed_at=coalesce(reviewed_at,now()) where id=new.id;
  end if;
  return new;
end;
$$;
revoke all on function private.activate_subscription_after_payment() from public,anon,authenticated;
create trigger payment_request_status_activation after update of status on public.payment_requests
for each row execute function private.activate_subscription_after_payment();

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('payment-receipts','payment-receipts',false,5242880,array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public=false,file_size_limit=5242880,allowed_mime_types=array['image/jpeg','image/png','image/webp','application/pdf'];
create policy payment_receipt_upload_own on storage.objects for insert to authenticated
with check (bucket_id='payment-receipts' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy payment_receipt_read_own_admin on storage.objects for select to authenticated
using (bucket_id='payment-receipts' and ((storage.foldername(name))[1]=(select auth.uid())::text or (select public.is_admin())));
create policy payment_receipt_delete_admin on storage.objects for delete to authenticated
using (bucket_id='payment-receipts' and (select public.is_admin()));

do $$
begin
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='chat_messages') then
    alter publication supabase_realtime add table public.chat_messages;
  end if;
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='user_notifications') then
    alter publication supabase_realtime add table public.user_notifications;
  end if;
end $$;
