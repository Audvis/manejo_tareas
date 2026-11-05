-- AC 3 and AC 4: role matrix and last-owner protection.
-- Demo: owner 0001 (the only owner), admin 0002, member ana 0003, viewer 0004.
begin;
create extension if not exists pgtap with schema extensions;

select plan(17);

-- ---------------------------------------------------------------- viewer
set local role authenticated;
set local "request.jwt.claims" to '{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated","email":"viewer@demo.local"}';

select ok((select count(*) from public.tickets) > 0, 'viewer can read tickets');
select throws_ok($$
  insert into public.tickets (organization_id, project_id, title, rank)
  values ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'viewer ticket', 'z0')
$$, '42501', null, 'viewer cannot insert a ticket');
select throws_ok($$
  select public.create_ticket('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001',
    'task', 'viewer ticket', null, 'medium', null, null, null, null, 'z0', 'manual', null)
$$, '42501', null, 'viewer cannot create a ticket through the RPC');
with u as (
  update public.tickets set title = 'viewer edit' where id = '50000000-0000-4000-8000-000000000001' returning 1
)
select is((select count(*)::int from u), 0, 'viewer cannot update a ticket');
select throws_ok($$
  insert into public.comments (organization_id, ticket_id, body)
  values ('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', 'viewer comment')
$$, '42501', null, 'viewer cannot comment');
with u as (
  update public.comments set body = 'viewer edit' where organization_id = '10000000-0000-4000-8000-000000000001' returning 1
)
select is((select count(*)::int from u), 0, 'viewer cannot edit comments');

-- ---------------------------------------------------------------- member
set local "request.jwt.claims" to '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated","email":"ana@demo.local"}';

with d as (
  delete from public.tickets where id = '50000000-0000-4000-8000-000000000001' returning 1
)
select is((select count(*)::int from d), 0, 'member cannot delete a ticket');

-- ---------------------------------------------------------------- admin
set local "request.jwt.claims" to '{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated","email":"admin@demo.local"}';

select throws_ok($$
  update public.organization_members set role = 'owner'
   where organization_id = '10000000-0000-4000-8000-000000000001'
     and user_id = '00000000-0000-4000-8000-000000000003'
$$, '42501', null, 'admin cannot promote to owner');
with d as (
  delete from public.organization_members
   where organization_id = '10000000-0000-4000-8000-000000000001'
     and user_id = '00000000-0000-4000-8000-000000000001'
  returning 1
)
select is((select count(*)::int from d), 0, 'admin cannot remove the owner');
select throws_ok($$
  select public.transfer_ownership('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002')
$$, 'P0001', 'forbidden', 'admin cannot transfer ownership');

-- ---------------------------------------------------------------- owner
set local "request.jwt.claims" to '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated","email":"owner@demo.local"}';

select throws_ok($$
  update public.organization_members set role = 'admin'
   where organization_id = '10000000-0000-4000-8000-000000000001'
     and user_id = '00000000-0000-4000-8000-000000000001'
$$, 'P0001', 'last_owner', 'the last owner cannot be demoted');
select throws_ok($$
  delete from public.organization_members
   where organization_id = '10000000-0000-4000-8000-000000000001'
     and user_id = '00000000-0000-4000-8000-000000000001'
$$, 'P0001', 'last_owner', 'the last owner cannot leave');

select lives_ok($$
  select public.transfer_ownership('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002')
$$, 'owner can transfer ownership');

reset role;
select is(
  (select role::text from public.organization_members
    where organization_id = '10000000-0000-4000-8000-000000000001' and user_id = '00000000-0000-4000-8000-000000000002'),
  'owner', 'the target is now owner');
select is(
  (select role::text from public.organization_members
    where organization_id = '10000000-0000-4000-8000-000000000001' and user_id = '00000000-0000-4000-8000-000000000001'),
  'admin', 'the previous owner is now admin');

-- Org deletion by its owner cascades past the last-owner trigger.
set local role authenticated;
set local "request.jwt.claims" to '{"sub":"00000000-0000-4000-8000-000000000005","role":"authenticated","email":"owner@acme.local"}';
with d as (
  delete from public.organizations where id = '10000000-0000-4000-8000-000000000002' returning 1
)
select is((select count(*)::int from d), 1, 'owner can delete the organization');
reset role;
select is(
  (select count(*)::int from public.organization_members where organization_id = '10000000-0000-4000-8000-000000000002'),
  0, 'memberships were removed by the cascade');

select * from finish();
rollback;
