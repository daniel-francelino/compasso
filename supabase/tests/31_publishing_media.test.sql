begin;

select plan(27);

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
  v_up := public.media_request_upload('brand', current_setting('t.brand')::uuid, p_name, 1000, 'image/png', p_key);
  perform public.media_confirm_upload((v_up ->> 'version_id')::uuid, repeat('a', 64), 1080, 1080, null, 100);
  return (v_up ->> 'version_id')::uuid;
end;
$$;

create function pg_temp.final_key(p_version uuid) returns text language sql security definer as $$
  select storage_key || '-publish-locked' from public.media_versions where id = p_version
$$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000b1', 'manager1@example.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'manager2@example.test'),
  ('00000000-0000-0000-0000-0000000000d1', 'client@example.test'),
  ('00000000-0000-0000-0000-0000000000a1', 'owner@example.test');

insert into public.profiles (id, full_name, email, status, kind, role_id)
select u.id, u.name, u.email, 'approved', u.kind, r.id
from (values
  ('00000000-0000-0000-0000-0000000000b1'::uuid, 'Manager One', 'manager1@example.test', 'internal', 'manager'),
  ('00000000-0000-0000-0000-0000000000b2'::uuid, 'Manager Two', 'manager2@example.test', 'internal', 'manager'),
  ('00000000-0000-0000-0000-0000000000d1'::uuid, 'Client', 'client@example.test', 'external', 'external_approver'),
  ('00000000-0000-0000-0000-0000000000a1'::uuid, 'Owner', 'owner@example.test', 'internal', 'owner')
) as u (id, name, email, kind, role_key)
join public.roles r on r.key = u.role_key;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select public.client_save('{"name":"Cafe Aurora"}'::jsonb, true);
select set_config('t.brand', (select id::text from public.brands where name = 'Cafe Aurora'), true);
select public.brand_member_set(current_setting('t.brand')::uuid, '00000000-0000-0000-0000-0000000000d1', 'external', true, 'active');
select set_config('t.media', pg_temp.upload('arte.png', 'idem-copy-0001')::text, true);
select set_config('t.before', public.media_storage_used()::text, true);

reset role;
select throws_ok(
  format($$select public.media_publish_copy_confirm('%s', '%s', 500)$$, current_setting('t.media'), pg_temp.final_key(current_setting('t.media')::uuid)),
  'media_not_available',
  'a copy cannot be confirmed before it is requested'
);
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select set_config('t.request', public.media_publish_copy_request(current_setting('t.media')::uuid)::text, true);
select is(current_setting('t.request')::jsonb ->> 'ready', 'false', 'a new request is not ready');
select is(
  current_setting('t.request')::jsonb ->> 'publish_key',
  (current_setting('t.request')::jsonb ->> 'storage_key') || '-publish',
  'the key is derived from the opaque original key'
);
select is(public.media_storage_used(), current_setting('t.before')::bigint, 'a requested copy does not count yet');
reset role;
select throws_ok(
  format($$select public.media_publish_copy_confirm('%s', '%s', 8388609)$$, current_setting('t.media'), pg_temp.final_key(current_setting('t.media')::uuid)),
  'upload_content_mismatch',
  'a copy above 8 MB is refused'
);
select throws_ok(
  format($$select public.media_publish_copy_confirm('%s', '%s', 500)$$, current_setting('t.media'), current_setting('t.request')::jsonb ->> 'publish_key'),
  'upload_content_mismatch',
  'the key that had an upload URL cannot be confirmed'
);
select is(
  public.media_publish_copy_confirm(current_setting('t.media')::uuid, pg_temp.final_key(current_setting('t.media')::uuid), 500),
  true,
  'the copy is confirmed'
);
select is(
  public.media_publish_copy_confirm(current_setting('t.media')::uuid, pg_temp.final_key(current_setting('t.media')::uuid), 900),
  false,
  'confirming again changes nothing'
);
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select is(public.media_storage_used(), current_setting('t.before')::bigint + 500, 'the copy counts once in the quota');
select is(
  public.media_publish_copy_request(current_setting('t.media')::uuid) ->> 'ready',
  'true',
  'a ready copy is not offered for overwriting'
);
reset role;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select ok(
  public.media_storage_keys() @> jsonb_build_array(jsonb_build_object(
    'key', pg_temp.final_key(current_setting('t.media')::uuid), 'status', 'available'
  )),
  'the copy is a known storage object'
);
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1');
select throws_ok(
  format($$select public.media_publish_copy_request('%s')$$, current_setting('t.media')),
  'denied',
  'an external user cannot request a copy'
);
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b2');
select throws_ok(
  format($$select public.media_publish_copy_request('%s')$$, current_setting('t.media')),
  'not_found',
  'a manager of another brand cannot request a copy'
);
reset role;

select ok(
  not has_function_privilege('anon', 'public.media_publish_copy_request(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.media_publish_copy_confirm(uuid, text, int)', 'execute')
    and not has_function_privilege('authenticated', 'public.media_publish_copy_confirm(uuid, text, int)', 'execute'),
  'anon cannot prepare copies and no user can confirm one'
);
select ok(
  not has_function_privilege('authenticated', 'public.publish_attempt_children(uuid, text[])', 'execute'),
  'a signed-in user cannot write carousel items'
);

select set_config('t.final', pg_temp.final_key(current_setting('t.media')::uuid), true);
update public.media_versions set purge_requested_at = now(), purge_keep_preview = true
where id = current_setting('t.media')::uuid;

select ok(
  (public.media_purge_pending() -> 0 -> 'keys') ? current_setting('t.final'),
  'purging the original also removes the copy'
);
select is(public.media_purge_confirm(array[current_setting('t.media')::uuid]), 1, 'the purge is confirmed');
select is(
  (select row(publish_key, publish_bytes, derivative_bytes)::text from public.media_versions where id = current_setting('t.media')::uuid),
  row(null::text, 0, 100::bigint)::text,
  'the copy and its bytes are gone while the preview stays'
);
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select throws_ok(
  format($$select public.media_publish_copy_request('%s')$$, current_setting('t.media')),
  'media_not_available',
  'a purged original cannot get a new copy'
);

reset role;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select set_config('t.other', pg_temp.upload('outra.png', 'idem-copy-0002')::text, true);
select public.media_publish_copy_request(current_setting('t.other')::uuid);
select set_config('t.asset', (select asset_id::text from public.media_versions where id = current_setting('t.other')::uuid), true);
select public.media_set_trashed(current_setting('t.asset')::uuid, true);
select ok(
  (public.media_delete_permanently(current_setting('t.asset')::uuid) -> 'keys')
    @> jsonb_build_array((select current_setting('t.request')::jsonb ->> 'storage_key')) is false,
  'deleting one file leaves the others alone'
);

select set_config('t.third', pg_temp.upload('terceira.png', 'idem-copy-0003')::text, true);
select set_config('t.thirdkey', public.media_publish_copy_request(current_setting('t.third')::uuid) ->> 'publish_key', true);
select set_config('t.asset3', (select asset_id::text from public.media_versions where id = current_setting('t.third')::uuid), true);
select public.media_set_trashed(current_setting('t.asset3')::uuid, true);
select ok(
  (public.media_delete_permanently(current_setting('t.asset3')::uuid) -> 'keys') ? current_setting('t.thirdkey'),
  'deleting a file removes its copy, even one never confirmed'
);

select set_config('t.channel', public.channel_save(format('{"brand_id":"%s","platform":"instagram","profile_name":"aurora.cafe"}', current_setting('t.brand'))::jsonb) ->> 'id', true);
reset role;
select public.channel_connection_store(
  current_setting('t.channel')::uuid, '00000000-0000-0000-0000-0000000000b1'::uuid,
  '{"external_account_id":"17841400000","username":"aurora.cafe","account_type":"BUSINESS"}'::jsonb,
  'ciphertext-ciphertext-ciphertext-1', now() + interval '60 days', array['instagram_content_publish']
);
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select set_config('t.art', pg_temp.upload('carrossel.png', 'idem-copy-0004')::text, true);
select public.media_publish_copy_request(current_setting('t.art')::uuid);
reset role;
select public.media_publish_copy_confirm(current_setting('t.art')::uuid, pg_temp.final_key(current_setting('t.art')::uuid), 700);
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select set_config('t.item', public.content_item_save(format(
  '{"brand_id":"%s","title":"Arte","caption":{"text":"Legenda"},"working_media":[{"media_version_id":"%s"}],"channels":[{"channel_id":"%s","format":"image","planned_at":"%s","planned_timezone":"America/Sao_Paulo"}]}',
  current_setting('t.brand'), current_setting('t.art'), current_setting('t.channel'), (now() - interval '1 hour')::text
)::jsonb) ->> 'id', true);
select public.approve_on_behalf(current_setting('t.item')::uuid, null, (select version from public.content_items where id = current_setting('t.item')::uuid));
select public.channel_row_set_publish_mode(r.id, 'automatic', r.version) from public.content_channels r where r.content_item_id = current_setting('t.item')::uuid;
reset role;

select set_config('t.work', public.publish_work(10, 6)::text, true);
select set_config('t.attempt', current_setting('t.work')::jsonb -> 'claimed' -> 0 -> 'attempt' ->> 'id', true);
select is(
  current_setting('t.work')::jsonb -> 'claimed' -> 0 -> 'media' -> 0 ->> 'publish_bytes',
  '700',
  'the job receives the copy'
);
select throws_ok(
  format($$select public.publish_attempt_children('%s', array['1'])$$, current_setting('t.attempt')),
  'invalid_input',
  'a carousel has at least two items'
);
select public.publish_attempt_children(current_setting('t.attempt')::uuid, array['11', '12']);
update public.publish_attempts set updated_at = now() where id = current_setting('t.attempt')::uuid;
select is(
  (select child_container_ids from public.publish_attempts where id = current_setting('t.attempt')::uuid),
  array['11', '12'],
  'the items are kept on the attempt'
);
select is(
  public.publish_payload(
    (current_setting('t.work')::jsonb -> 'claimed' -> 0 ->> 'row_id')::uuid, current_setting('t.attempt')::uuid
  ) -> 'attempt' -> 'child_container_ids',
  '["11","12"]'::jsonb,
  'and the job reads them back'
);

select set_config('t.revision', (select approved_revision_id::text from public.content_items where id = current_setting('t.item')::uuid), true);
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1');
select is(
  public.portal_media_urls(current_setting('t.revision')::uuid, array[current_setting('t.art')::uuid]) -> 0 ->> 'display_key',
  pg_temp.final_key(current_setting('t.art')::uuid),
  'the approver previews the copy that will be published'
);
reset role;
update public.media_versions set publish_confirmed_at = now() + interval '1 minute'
where id = current_setting('t.art')::uuid;
select is(
  public.publish_payload(
    (current_setting('t.work')::jsonb -> 'claimed' -> 0 ->> 'row_id')::uuid, current_setting('t.attempt')::uuid
  ) -> 'media' -> 0 ->> 'publish_bytes',
  '0',
  'a copy confirmed after the approval is not published'
);

select * from finish();
rollback;
