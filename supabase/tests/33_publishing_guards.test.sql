begin;

select plan(26);

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;

create function pg_temp.upload(p_name text, p_key text) returns uuid language plpgsql as $$
declare
  v_up jsonb;
begin
  v_up := public.media_request_upload('brand', current_setting('t.brand')::uuid, p_name, 1000, 'image/jpeg', p_key);
  perform public.media_confirm_upload((v_up ->> 'version_id')::uuid, repeat('a', 64), 1080, 1080, null, 100);
  return (v_up ->> 'version_id')::uuid;
end;
$$;

create function pg_temp.at_day(p_days int, p_time text, p_zone text default 'America/Sao_Paulo')
returns timestamptz language sql as $$
  select ((((now() at time zone 'America/Sao_Paulo')::date + p_days)::text || ' ' || p_time)::timestamp
    at time zone p_zone)
$$;
create function pg_temp.row_of(p_item text) returns uuid language sql security definer as $$
  select id from public.content_channels where content_item_id = p_item::uuid
$$;
create function pg_temp.ver_of(p_item text) returns int language sql security definer as $$
  select version from public.content_channels where content_item_id = p_item::uuid
$$;
create function pg_temp.entry(p_work jsonb, p_list text, p_row uuid) returns jsonb language sql as $$
  select e.value from jsonb_array_elements(p_work -> p_list) e where e.value ->> 'row_id' = p_row::text
$$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000b1', 'manager1@example.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'manager2@example.test'),
  ('00000000-0000-0000-0000-0000000000d1', 'client@example.test');

insert into public.profiles (id, full_name, email, status, kind, role_id)
select u.id, u.name, u.email, 'approved', u.kind, r.id
from (values
  ('00000000-0000-0000-0000-0000000000b1'::uuid, 'Manager One', 'manager1@example.test', 'internal', 'manager'),
  ('00000000-0000-0000-0000-0000000000b2'::uuid, 'Manager Two', 'manager2@example.test', 'internal', 'manager'),
  ('00000000-0000-0000-0000-0000000000d1'::uuid, 'Client', 'client@example.test', 'external', 'external_approver')
) as u (id, name, email, kind, role_key)
join public.roles r on r.key = u.role_key;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select public.client_save('{"name":"Cafe Aurora"}'::jsonb, true);
select set_config('t.brand', (select id::text from public.brands where name = 'Cafe Aurora'), true);
select public.brand_member_set(current_setting('t.brand')::uuid, '00000000-0000-0000-0000-0000000000d1', 'external', true, 'active');
select set_config('t.channel', public.channel_save(format('{"brand_id":"%s","platform":"instagram","profile_name":"aurora.cafe"}', current_setting('t.brand'))::jsonb) ->> 'id', true);
reset role;
select public.channel_connection_store(
  current_setting('t.channel')::uuid, '00000000-0000-0000-0000-0000000000b1'::uuid,
  '{"external_account_id":"17841400000","username":"aurora.cafe","account_type":"BUSINESS"}'::jsonb,
  'ciphertext-ciphertext-ciphertext-1', now() + interval '60 days', array['instagram_content_publish']
);

create function pg_temp.make_item(p_title text, p_planned timestamptz, p_zone text default 'America/Sao_Paulo', p_media uuid default null)
returns text language plpgsql as $$
declare
  v_id uuid;
begin
  v_id := (public.content_item_save(format(
    '{"brand_id":"%s","title":"%s","caption":{"text":"Legenda aprovada"},"working_media":%s,"channels":[{"channel_id":"%s","format":"image","planned_at":"%s","planned_timezone":"%s"}]}',
    current_setting('t.brand'), p_title,
    case when p_media is null then '[]' else format('[{"media_version_id":"%s"}]', p_media) end,
    current_setting('t.channel'), p_planned, p_zone
  )::jsonb) ->> 'id')::uuid;
  perform public.approve_on_behalf(v_id, null, (select version from public.content_items where id = v_id));
  return v_id::text;
end;
$$;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select set_config('t.art', pg_temp.upload('aprovada.jpg', 'idem-guard-0001')::text, true);
select set_config('t.other', pg_temp.upload('rascunho.jpg', 'idem-guard-0002')::text, true);
select set_config('t.item', pg_temp.make_item('Item', now() - interval '1 minute', 'America/Sao_Paulo', current_setting('t.art')::uuid), true);
select throws_ok(
  format($$select public.channel_row_publish_now('%s'::uuid, %s)$$, pg_temp.row_of(current_setting('t.item')), pg_temp.ver_of(current_setting('t.item'))),
  'transition_not_allowed',
  'a manual row is never published now'
);
select public.channel_row_set_publish_mode(pg_temp.row_of(current_setting('t.item')), 'automatic', pg_temp.ver_of(current_setting('t.item')));
reset role;

update public.content_items
set caption = '{"text":"Legenda nao aprovada"}'::jsonb,
  working_media = format('[{"media_version_id":"%s"}]', current_setting('t.other'))::jsonb
where id = current_setting('t.item')::uuid;

select set_config('t.row', pg_temp.row_of(current_setting('t.item'))::text, true);
select set_config('t.work', public.publish_work(50, 6)::text, true);
select set_config('t.claim', pg_temp.entry(current_setting('t.work')::jsonb, 'claimed', current_setting('t.row')::uuid)::text, true);
select is(current_setting('t.claim')::jsonb ->> 'caption', 'Legenda aprovada', 'the job sends the approved caption, not the working copy');
select is(
  (select string_agg(m ->> 'media_version_id', ',') from jsonb_array_elements(current_setting('t.claim')::jsonb -> 'media') m),
  current_setting('t.art'),
  'and only the approved file'
);
select set_config('t.attempt', current_setting('t.claim')::jsonb -> 'attempt' ->> 'id', true);

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select throws_ok(
  format($$select public.channel_row_publish_now('%s'::uuid, %s)$$, current_setting('t.row'), pg_temp.ver_of(current_setting('t.item'))),
  'transition_not_allowed',
  'a row being published cannot be asked again'
);
reset role;

select public.publish_row_failed(current_setting('t.attempt')::uuid, 'publish_uncertain', 'published', true);
select is(
  (select status from public.publish_attempts where id = current_setting('t.attempt')::uuid),
  'uncertain',
  'an unknown result is recorded as uncertain'
);
update public.publish_attempts set leased_until = now() - interval '1 hour' where id = current_setting('t.attempt')::uuid;
select set_config('t.again', public.publish_work(50, 6)::text, true);
select ok(
  pg_temp.entry(current_setting('t.again')::jsonb, 'claimed', current_setting('t.row')::uuid) is null
    and pg_temp.entry(current_setting('t.again')::jsonb, 'inflight', current_setting('t.row')::uuid) is null,
  'an uncertain row is never sent again by a later tick'
);

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select public.channel_row_publish_now(current_setting('t.row')::uuid, pg_temp.ver_of(current_setting('t.item')));
reset role;
select set_config('t.retry', public.publish_work(50, 6)::text, true);
select set_config('t.attempt2', pg_temp.entry(current_setting('t.retry')::jsonb, 'claimed', current_setting('t.row')::uuid) -> 'attempt' ->> 'id', true);
select isnt(current_setting('t.attempt2'), current_setting('t.attempt'), 'a retry asked by a person is a new attempt');
select public.publish_row_complete(current_setting('t.attempt2')::uuid, '17900000999', 'https://www.instagram.com/p/abc/');
update public.publish_attempts set leased_until = now() - interval '1 hour' where id = current_setting('t.attempt2')::uuid;
select set_config('t.after', public.publish_work(50, 6)::text, true);
select ok(
  pg_temp.entry(current_setting('t.after')::jsonb, 'claimed', current_setting('t.row')::uuid) is null
    and pg_temp.entry(current_setting('t.after')::jsonb, 'inflight', current_setting('t.row')::uuid) is null,
  'a published row is never sent again'
);
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select throws_ok(
  format($$select public.channel_row_publish_now('%s'::uuid, %s)$$, current_setting('t.row'), pg_temp.ver_of(current_setting('t.item'))),
  'transition_not_allowed',
  'and cannot be published now'
);

select set_config('t.tokyo', pg_temp.make_item('Toquio', pg_temp.at_day(10, '08:00', 'Asia/Tokyo'), 'Asia/Tokyo'), true);
select is(
  public.reschedule_channel(pg_temp.row_of(current_setting('t.tokyo')), pg_temp.at_day(10, '10:00', 'Asia/Tokyo'), 'Asia/Tokyo', pg_temp.ver_of(current_setting('t.tokyo'))) ->> 'resubmitted',
  'false',
  'the same local day keeps the approval even when the UTC day changes'
);
select set_config('t.night', pg_temp.make_item('Noite', pg_temp.at_day(10, '22:00')), true);
select is(
  public.reschedule_channel(pg_temp.row_of(current_setting('t.night')), pg_temp.at_day(11, '00:30'), 'America/Sao_Paulo', pg_temp.ver_of(current_setting('t.night'))) ->> 'resubmitted',
  'true',
  'another local day needs a new approval even within the same UTC day'
);

select set_config('t.keep', pg_temp.make_item('Manter', pg_temp.at_day(12, '10:00')), true);
select set_config('t.keeprow', pg_temp.row_of(current_setting('t.keep'))::text, true);
select set_config('t.keepver', pg_temp.ver_of(current_setting('t.keep'))::text, true);
select throws_ok(
  format($$select public.reschedule_channel('%s'::uuid, now() + interval '2 days', 'Mars/Olympus', %s)$$, current_setting('t.keeprow'), current_setting('t.keepver')),
  'invalid_input',
  'an unknown zone is refused'
);
select throws_ok(
  format($$select public.reschedule_channel('%s'::uuid, now() + interval '2 days', 'America/Sao_Paulo', %s)$$, current_setting('t.keeprow'), current_setting('t.keepver')::int + 1),
  'conflict',
  'a stale version is refused'
);
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b2');
select throws_ok(
  format($$select public.reschedule_channel('%s'::uuid, now() + interval '2 days', 'America/Sao_Paulo', %s)$$, current_setting('t.keeprow'), current_setting('t.keepver')),
  'not_found',
  'a manager of another brand cannot reschedule'
);
select throws_ok(
  format($$select public.channel_row_set_publish_mode('%s'::uuid, 'automatic', %s)$$, current_setting('t.keeprow'), current_setting('t.keepver')),
  'not_found',
  'nor turn on automatic publishing'
);
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1');
select throws_ok(
  format($$select public.reschedule_channel('%s'::uuid, now() + interval '2 days', 'America/Sao_Paulo', %s)$$, current_setting('t.keeprow'), current_setting('t.keepver')),
  'denied',
  'an external user cannot reschedule'
);
reset role;

select ok(
  not has_function_privilege('authenticated', 'public.publish_row_failed(uuid, text, text, boolean)', 'execute')
    and not has_function_privilege('anon', 'public.publish_row_failed(uuid, text, text, boolean)', 'execute'),
  'only the job records a failure'
);
select ok(
  not has_function_privilege('authenticated', 'public.publish_row_release(uuid, text)', 'execute'),
  'only the job releases a claim'
);
select ok(
  not has_function_privilege('authenticated', 'public.publish_attempt_set(uuid, text, text, text, text)', 'execute'),
  'only the job writes a container id'
);
select ok(
  not has_function_privilege('authenticated', 'public.content_publish_day(uuid, date)', 'execute'),
  'the derived day helper is not callable by a user'
);
select is(
  (select publication_status || ':' || published_url from public.content_channels where id = current_setting('t.row')::uuid),
  'published_manually:https://www.instagram.com/p/abc/',
  'the published result stays recorded'
);

create function pg_temp.failure_of(p_row text) returns text language sql security definer as $$
  select coalesce(auto_publish_state, '-') || ':' || coalesce(last_error_code, '-')
  from public.content_channels where id = p_row::uuid
$$;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select set_config('t.unknown', pg_temp.make_item('Incerto', pg_temp.at_day(13, '10:00')), true);
select set_config('t.unknownrow', pg_temp.row_of(current_setting('t.unknown'))::text, true);
select public.channel_row_set_publish_mode(current_setting('t.unknownrow')::uuid, 'automatic', pg_temp.ver_of(current_setting('t.unknown')));
reset role;
update public.content_channels set auto_publish_state = 'failed', last_error_code = 'publish_uncertain'
where id = current_setting('t.unknownrow')::uuid;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select public.reschedule_channel(current_setting('t.unknownrow')::uuid, pg_temp.at_day(13, '15:00'), 'America/Sao_Paulo', pg_temp.ver_of(current_setting('t.unknown')));
select is(pg_temp.failure_of(current_setting('t.unknownrow')), 'failed:publish_uncertain', 'a time change keeps an unknown result');
select public.channel_row_set_publish_mode(current_setting('t.unknownrow')::uuid, 'manual', pg_temp.ver_of(current_setting('t.unknown')));
select is(pg_temp.failure_of(current_setting('t.unknownrow')), 'failed:publish_uncertain', 'turning automatic publishing off keeps it');
select public.channel_row_set_publish_mode(current_setting('t.unknownrow')::uuid, 'automatic', pg_temp.ver_of(current_setting('t.unknown')));
select is(pg_temp.failure_of(current_setting('t.unknownrow')), 'failed:publish_uncertain', 'and turning it on again keeps it');
select public.reschedule_channel(current_setting('t.unknownrow')::uuid, pg_temp.at_day(14, '15:00'), 'America/Sao_Paulo', pg_temp.ver_of(current_setting('t.unknown')));
select public.approve_on_behalf(current_setting('t.unknown')::uuid, null, (select version from public.content_items where id = current_setting('t.unknown')::uuid));
select is(pg_temp.failure_of(current_setting('t.unknownrow')), 'failed:publish_uncertain', 'a new approval keeps it');
select public.channel_row_publish_now(current_setting('t.unknownrow')::uuid, pg_temp.ver_of(current_setting('t.unknown')));
select is(pg_temp.failure_of(current_setting('t.unknownrow')), '-:-', 'only publish now clears it');
reset role;

select * from finish();
rollback;
