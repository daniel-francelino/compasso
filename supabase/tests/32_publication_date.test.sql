begin;

select plan(29);

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;

create function pg_temp.at_day(p_days int, p_time text, p_zone text default 'America/Sao_Paulo')
returns timestamptz language sql as $$
  select ((((now() at time zone 'America/Sao_Paulo')::date + p_days)::text || ' ' || p_time)::timestamp
    at time zone p_zone)
$$;
create function pg_temp.day(p_days int) returns date language sql as $$
  select (now() at time zone 'America/Sao_Paulo')::date + p_days
$$;
create function pg_temp.publish_day(p_item text) returns date language sql security definer as $$
  select publish_date from public.content_items where id = p_item::uuid
$$;
create function pg_temp.row_id(p_item text, p_format text) returns uuid language sql security definer as $$
  select id from public.content_channels where content_item_id = p_item::uuid and format = p_format
$$;
create function pg_temp.row_ver(p_row uuid) returns int language sql security definer as $$
  select version from public.content_channels where id = p_row
$$;
create function pg_temp.status(p_item text) returns text language sql security definer as $$
  select editorial_status from public.content_items where id = p_item::uuid
$$;
create function pg_temp.revisions(p_item text) returns int language sql security definer as $$
  select count(*)::int from public.content_revisions where item_id = p_item::uuid
$$;
create function pg_temp.request_of(p_item text) returns uuid language sql security definer as $$
  select q.id from public.approval_requests q
  join public.content_revisions r on r.id = q.revision_id
  where q.item_id = p_item::uuid order by r.revision_no desc limit 1
$$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000b1', 'manager1@example.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'manager2@example.test'),
  ('00000000-0000-0000-0000-0000000000d1', 'client1@example.test'),
  ('00000000-0000-0000-0000-0000000000d2', 'client2@example.test');

insert into public.profiles (id, full_name, email, status, kind, role_id)
select u.id, u.name, u.email, 'approved', u.kind, r.id
from (values
  ('00000000-0000-0000-0000-0000000000b1'::uuid, 'Manager One', 'manager1@example.test', 'internal', 'manager'),
  ('00000000-0000-0000-0000-0000000000b2'::uuid, 'Manager Two', 'manager2@example.test', 'internal', 'manager'),
  ('00000000-0000-0000-0000-0000000000d1'::uuid, 'Client One', 'client1@example.test', 'external', 'external_approver'),
  ('00000000-0000-0000-0000-0000000000d2'::uuid, 'Client Two', 'client2@example.test', 'external', 'external_approver')
) as u (id, name, email, kind, role_key)
join public.roles r on r.key = u.role_key;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select public.client_save('{"name":"Cafe Aurora"}'::jsonb, true);
select set_config('t.brand', (select id::text from public.brands where name = 'Cafe Aurora'), true);
select set_config('t.channel', public.channel_save(format('{"brand_id":"%s","platform":"instagram","profile_name":"aurora.cafe"}', current_setting('t.brand'))::jsonb) ->> 'id', true);
select public.brand_member_set(current_setting('t.brand')::uuid, '00000000-0000-0000-0000-0000000000d1', 'external', true, 'active');
reset role;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b2');
select public.client_save('{"name":"Padaria Sol"}'::jsonb, true);
select set_config('t.brandB', (select id::text from public.brands where name = 'Padaria Sol'), true);
select public.brand_member_set(current_setting('t.brandB')::uuid, '00000000-0000-0000-0000-0000000000d2', 'external', true, 'active');
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');

select set_config('t.idea', public.content_item_save(format('{"brand_id":"%s","title":"Ideia sem canal","publish_date":"%s"}', current_setting('t.brand'), pg_temp.day(12))::jsonb) ->> 'id', true);
select is(pg_temp.publish_day(current_setting('t.idea')), pg_temp.day(12), 'without channel rows the day sent is kept');

select set_config('t.item', public.content_item_save(format(
  '{"brand_id":"%s","title":"Campanha","publish_date":"%s","caption":{"text":"Texto"},"channels":[{"channel_id":"%s","format":"image","planned_at":"%s","planned_timezone":"America/Sao_Paulo"},{"channel_id":"%s","format":"story","planned_at":"%s","planned_timezone":"Asia/Tokyo"}]}',
  current_setting('t.brand'), pg_temp.day(30), current_setting('t.channel'), pg_temp.at_day(10, '10:00'),
  current_setting('t.channel'), pg_temp.at_day(9, '01:00', 'Asia/Tokyo'))::jsonb) ->> 'id', true);
select is(pg_temp.publish_day(current_setting('t.item')), pg_temp.day(9), 'the day is the earliest local day of the rows, each in its zone, not the value sent');

select set_config('t.image', pg_temp.row_id(current_setting('t.item'), 'image')::text, true);
select set_config('t.story', pg_temp.row_id(current_setting('t.item'), 'story')::text, true);

select public.reschedule_channel(current_setting('t.story')::uuid, pg_temp.at_day(15, '09:00'), 'America/Sao_Paulo', pg_temp.row_ver(current_setting('t.story')::uuid));
select is(pg_temp.publish_day(current_setting('t.item')), pg_temp.day(10), 'moving a row in the calendar moves the derived day');

select public.content_channel_cancel(current_setting('t.image')::uuid, 'Não vai sair');
select is(pg_temp.publish_day(current_setting('t.item')), pg_temp.day(15), 'a cancelled row no longer counts');

select set_config('t.plain', public.content_item_save(format(
  '{"brand_id":"%s","title":"Sem horario","publish_date":"%s","channels":[{"channel_id":"%s","format":"image"}]}',
  current_setting('t.brand'), pg_temp.day(8), current_setting('t.channel'))::jsonb) ->> 'id', true);
select is(pg_temp.publish_day(current_setting('t.plain')), pg_temp.day(8), 'rows without a time keep the day sent');

select set_config('t.untimed', public.content_item_save(format(
  '{"brand_id":"%s","title":"Tirar horario","channels":[{"channel_id":"%s","format":"image","planned_at":"%s"}]}',
  current_setting('t.brand'), current_setting('t.channel'), pg_temp.at_day(5, '10:00'))::jsonb) ->> 'id', true);
select public.content_item_save(format(
  '{"id":"%s","expected_version":1,"title":"Tirar horario","publish_date":"%s","channels":[{"id":"%s","channel_id":"%s","format":"image"}]}',
  current_setting('t.untimed'), pg_temp.day(5), pg_temp.row_id(current_setting('t.untimed'), 'image'), current_setting('t.channel'))::jsonb);
select is(pg_temp.publish_day(current_setting('t.untimed')), pg_temp.day(5), 'removing the times never erases the day');

select set_config('t.removed', public.content_item_save(format(
  '{"brand_id":"%s","title":"Remover","channels":[{"channel_id":"%s","format":"image","planned_at":"%s"},{"channel_id":"%s","format":"story","planned_at":"%s"}]}',
  current_setting('t.brand'), current_setting('t.channel'), pg_temp.at_day(4, '10:00'), current_setting('t.channel'), pg_temp.at_day(6, '10:00'))::jsonb) ->> 'id', true);
select public.content_item_save(format(
  '{"id":"%s","expected_version":1,"title":"Remover","channels":[{"id":"%s","channel_id":"%s","format":"story","planned_at":"%s"}]}',
  current_setting('t.removed'), pg_temp.row_id(current_setting('t.removed'), 'story'), current_setting('t.channel'), pg_temp.at_day(6, '10:00'))::jsonb);
select is(pg_temp.publish_day(current_setting('t.removed')), pg_temp.day(6), 'removing a row recomputes the day');

select set_config('t.ok', public.content_item_save(format(
  '{"brand_id":"%s","title":"Aprovado","caption":{"text":"Texto"},"channels":[{"channel_id":"%s","format":"image","planned_at":"%s","planned_timezone":"America/Sao_Paulo"}]}',
  current_setting('t.brand'), current_setting('t.channel'), pg_temp.at_day(10, '10:00'))::jsonb) ->> 'id', true);
select public.approve_on_behalf(current_setting('t.ok')::uuid, null, 1);
select set_config('t.okrow', pg_temp.row_id(current_setting('t.ok'), 'image')::text, true);

select is(
  public.reschedule_channel(current_setting('t.okrow')::uuid, pg_temp.at_day(10, '18:30'), 'America/Sao_Paulo', pg_temp.row_ver(current_setting('t.okrow')::uuid)) ->> 'resubmitted',
  'false', 'a time-only change of an approved content asks for no new approval');
select is(pg_temp.status(current_setting('t.ok')), 'approved', 'and it stays approved');
select is(pg_temp.revisions(current_setting('t.ok')), 1, 'with no new version');
reset role;
select ok(public.publish_row_matches_approval(current_setting('t.okrow')::uuid), 'the publishing job still accepts the row');

select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1');
select is(
  ((public.portal_get_approval(pg_temp.request_of(current_setting('t.ok'))) -> 'request' -> 'channels' -> 0 ->> 'planned_at')::timestamptz),
  pg_temp.at_day(10, '18:30'), 'the portal approval shows the current time');
select is(
  (select (e ->> 'planned_at')::timestamptz from jsonb_array_elements(public.portal_list_calendar(current_setting('t.brand')::uuid, now(), now() + interval '60 days') -> 'entries') e where e ->> 'title' = 'Aprovado'),
  pg_temp.at_day(10, '18:30'), 'the portal calendar shows the same time');
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select set_config('t.moved', public.reschedule_channel(current_setting('t.okrow')::uuid, pg_temp.at_day(11, '18:30'), 'America/Sao_Paulo', pg_temp.row_ver(current_setting('t.okrow')::uuid))::text, true);
select is(current_setting('t.moved')::jsonb ->> 'resubmitted', 'true', 'a day change needs a new approval');
select is(pg_temp.status(current_setting('t.ok')), 'awaiting_approval', 'the content waits for the client again');
select is(pg_temp.publish_day(current_setting('t.ok')), pg_temp.day(11), 'and the derived day follows');

select is(
  public.reschedule_channel(current_setting('t.okrow')::uuid, pg_temp.at_day(11, '07:00'), 'America/Sao_Paulo', pg_temp.row_ver(current_setting('t.okrow')::uuid)) ->> 'resubmitted',
  'false', 'a time-only change while waiting keeps the pending request');
select is(pg_temp.revisions(current_setting('t.ok')), 2, 'with no third version');

select is(
  (select e ->> 'publish_mode' from jsonb_array_elements(public.list_calendar_entries(now(), now() + interval '60 days') -> 'entries') e where e ->> 'title' = 'Aprovado' and e ->> 'kind' = 'publication'),
  'manual', 'the team calendar carries the publication state fields');
select ok(
  (public.content_publish_info(current_setting('t.ok')::uuid) -> 0) ? 'planned_at',
  'the publishing information carries the current time');

select set_config('t.pub', public.content_item_save(format(
  '{"brand_id":"%s","title":"Publicado","caption":{"text":"Texto"},"channels":[{"channel_id":"%s","format":"image","planned_at":"%s","planned_timezone":"America/Sao_Paulo"}]}',
  current_setting('t.brand'), current_setting('t.channel'), pg_temp.at_day(11, '12:00'))::jsonb) ->> 'id', true);
select public.approve_on_behalf(current_setting('t.pub')::uuid, null, 1);
select public.mark_published(pg_temp.row_id(current_setting('t.pub'), 'image'), now(), 'https://www.instagram.com/p/abc/', null, 'nota interna');
select is(pg_temp.publish_day(current_setting('t.pub')), pg_temp.day(11), 'publishing keeps the planned day');
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1');
select set_config('t.portal', public.portal_get_approval(pg_temp.request_of(current_setting('t.pub')))::text, true);
select is(current_setting('t.portal')::jsonb -> 'request' -> 'channels' -> 0 ->> 'published_url', 'https://www.instagram.com/p/abc/', 'the portal shows the link of the published post');
select ok((current_setting('t.portal')::jsonb -> 'request' -> 'channels' -> 0) ? 'published_at', 'and when it was published');
select ok(
  not (current_setting('t.portal')::jsonb -> 'request' -> 'channels' -> 0) ?| array['last_error_code', 'auto_publish_state', 'attempt_count', 'publish_mode', 'published_note', 'published_via'],
  'no internal publishing field reaches the client');
select is(
  (select e ->> 'published_url' from jsonb_array_elements(public.portal_list_calendar(current_setting('t.brand')::uuid, now() - interval '1 day', now() + interval '60 days') -> 'entries') e where e ->> 'title' = 'Publicado'),
  'https://www.instagram.com/p/abc/', 'the portal calendar carries the published link');
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000d2');
select throws_ok(
  format($$select public.portal_get_approval('%s')$$, pg_temp.request_of(current_setting('t.ok'))),
  'not_found', 'a client of another brand cannot read the approval');
select throws_ok(
  format($$select public.portal_list_calendar('%s', now(), now() + interval '5 days')$$, current_setting('t.brand')),
  'not_found', 'nor the calendar of that brand');
select throws_ok(
  format($$select public.portal_publication_channels('%s', gen_random_uuid())$$, current_setting('t.ok')),
  'permission denied for function portal_publication_channels', 'the helper is not callable by a client');
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select set_config('t.draft', public.content_item_save(format(
  '{"brand_id":"%s","title":"Rascunho","caption":{"text":"Texto"},"channels":[{"channel_id":"%s","format":"image","planned_at":"%s","planned_timezone":"America/Sao_Paulo"}]}',
  current_setting('t.brand'), current_setting('t.channel'), pg_temp.at_day(20, '10:00'))::jsonb) ->> 'id', true);
select public.submit_for_approval(current_setting('t.draft')::uuid, null, null, 1);
select public.content_item_save(format(
  '{"id":"%s","expected_version":2,"title":"Rascunho","caption":{"text":"Texto"},"channels":[{"id":"%s","channel_id":"%s","format":"image","planned_at":"%s","planned_timezone":"America/Sao_Paulo"}]}',
  current_setting('t.draft'), pg_temp.row_id(current_setting('t.draft'), 'image'), current_setting('t.channel'), pg_temp.at_day(25, '10:00'))::jsonb);
reset role;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1');
select is(
  ((public.portal_get_approval(pg_temp.request_of(current_setting('t.draft'))) -> 'request' -> 'channels' -> 0 ->> 'planned_at')::timestamptz),
  pg_temp.at_day(20, '10:00'), 'an unsent change of day never reaches the portal');
reset role;

select * from finish();
rollback;
