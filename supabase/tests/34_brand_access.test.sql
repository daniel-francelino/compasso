begin;

select plan(12);

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000b1', 'manager1@example.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'manager2@example.test'),
  ('00000000-0000-0000-0000-0000000000c1', 'collab@example.test');

insert into public.profiles (id, full_name, email, status, kind, role_id)
select u.id, u.name, u.email, 'approved', 'internal', r.id
from (values
  ('00000000-0000-0000-0000-0000000000b1'::uuid, 'Manager One', 'manager1@example.test', 'manager'),
  ('00000000-0000-0000-0000-0000000000b2'::uuid, 'Manager Two', 'manager2@example.test', 'manager'),
  ('00000000-0000-0000-0000-0000000000c1'::uuid, 'Collaborator', 'collab@example.test', 'collaborator')
) as u (id, name, email, role_key)
join public.roles r on r.key = u.role_key;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select public.client_save('{"name":"Cafe Aurora"}'::jsonb, true);
select set_config('t.brand', (select id::text from public.brands where name = 'Cafe Aurora'), true);
select public.brand_member_set(current_setting('t.brand')::uuid, '00000000-0000-0000-0000-0000000000c1', 'internal', false, 'active');
select set_config('t.access', public.brand_access_save(jsonb_build_object(
  'brand_id', current_setting('t.brand'), 'service', 'Gmail', 'login', 'cafe@example.test',
  'secret_cipher', 'v1:cipher:text'))->>'id', true);

select is(
  (select has_secret from public.brand_accesses where id = current_setting('t.access')::uuid),
  true, 'the manager sees that a password is stored');
select throws_ok(
  $$select secret_cipher from public.brand_accesses$$,
  '42501', null, 'the encrypted column cannot be selected');
select is(
  public.brand_access_reveal(current_setting('t.access')::uuid),
  'v1:cipher:text', 'the manager reveals the encrypted value');
reset role;

select is(
  (select count(*)::int from public.audit_events
   where action = 'brand_access.revealed' and entity_id = current_setting('t.access')::uuid),
  1, 'revealing is audited');

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select public.brand_access_save(jsonb_build_object(
  'id', current_setting('t.access'), 'service', 'Gmail novo', 'expected_version', 1));
select is(
  public.brand_access_reveal(current_setting('t.access')::uuid),
  'v1:cipher:text', 'editing without a password keeps it');
select throws_ok(
  format($$select public.brand_access_save('{"id":"%s","service":"X","expected_version":1}'::jsonb)$$,
    current_setting('t.access')),
  'P0001', 'conflict', 'a stale version is refused');
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
select is((select count(*)::int from public.brand_accesses), 0, 'a collaborator sees nothing');
select throws_ok(
  format($$select public.brand_access_reveal('%s')$$, current_setting('t.access')),
  'P0001', 'denied', 'a collaborator cannot reveal');
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b2');
select is((select count(*)::int from public.brand_accesses), 0, 'a manager of another brand sees nothing');
select throws_ok(
  format($$select public.brand_access_reveal('%s')$$, current_setting('t.access')),
  'P0001', null, 'a manager of another brand cannot reveal');
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select public.brand_access_save(jsonb_build_object(
  'id', current_setting('t.access'), 'service', 'Gmail', 'secret_cipher', null, 'expected_version', 2));
select is(
  (select has_secret from public.brand_accesses where id = current_setting('t.access')::uuid),
  false, 'the password can be removed');
select public.brand_access_delete(current_setting('t.access')::uuid);
select is((select count(*)::int from public.brand_accesses), 0, 'the access can be deleted');
reset role;

select * from finish();
rollback;
