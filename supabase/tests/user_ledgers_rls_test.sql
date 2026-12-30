begin;
select plan(9);

insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('11111111-1111-4111-8111-111111111111', 'authenticated', 'authenticated', 'ledger-owner@example.invalid', '', now(), now(), now()),
  ('22222222-2222-4222-8222-222222222222', 'authenticated', 'authenticated', 'ledger-other@example.invalid', '', now(), now(), now());

insert into public.subscriptions(user_id,plan_code,status,starts_at,ends_at,amount)
values('11111111-1111-4111-8111-111111111111','test_active','active',now(),now()+interval '30 days',0);

set local role authenticated;
set local request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';

select lives_ok(
  $$insert into public.user_ledgers (user_id, data)
    values ('11111111-1111-4111-8111-111111111111', '{"drivers":[]}'::jsonb)$$,
  'owner can create their own ledger'
);
select results_eq(
  $$select data from public.user_ledgers
    where user_id = '11111111-1111-4111-8111-111111111111'$$,
  array['{"drivers": []}'::jsonb],
  'owner can read their own ledger'
);
select throws_ok(
  $$insert into public.user_ledgers (user_id, data)
    values ('22222222-2222-4222-8222-222222222222', '{}'::jsonb)$$,
  '42501',
  null,
  'owner cannot create a ledger for another user'
);

set local request.jwt.claim.sub = '22222222-2222-4222-8222-222222222222';
select is_empty(
  'select * from public.user_ledgers',
  'another user cannot read the owner ledger'
);
select is_empty(
  $$update public.user_ledgers set data = '{"stolen":true}'::jsonb returning user_id$$,
  'another user cannot update the owner ledger'
);
select is_empty(
  $$delete from public.user_ledgers returning user_id$$,
  'another user cannot delete the owner ledger'
);

set local request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
select results_eq(
  $$update public.user_ledgers set data = '{"drivers":[{"id":"owner"}]}'::jsonb
    where user_id = '11111111-1111-4111-8111-111111111111'
    returning data$$,
  array['{"drivers": [{"id": "owner"}]}'::jsonb],
  'owner can update their own ledger'
);
select results_eq(
  $$delete from public.user_ledgers
    where user_id = '11111111-1111-4111-8111-111111111111'
    returning user_id$$,
  array['11111111-1111-4111-8111-111111111111'::uuid],
  'owner can delete their own ledger'
);

reset role;
set local role anon;
select throws_ok(
  'select * from public.user_ledgers',
  '42501',
  null,
  'anonymous users cannot read cloud ledgers'
);

select * from finish();
rollback;
