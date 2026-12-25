begin;
select plan(8);

select is(to_regclass('public.designs')::text, null, 'the designs table is gone');
select is(to_regclass('public.video_projects')::text, null, 'the video projects table is gone');
select is(
  (select count(*)::int from information_schema.columns
    where table_schema = 'public' and table_name = 'media_assets' and column_name = 'hidden'),
  0,
  'media assets have no hidden flag'
);
select is(
  (select count(*)::int from public.actions where key like 'design.%' or key like 'video.%'),
  0,
  'no editor action is left'
);
select is(
  (select count(*)::int from public.role_actions where action_key like 'design.%' or action_key like 'video.%'),
  0,
  'no role keeps an editor action'
);
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and (p.proname like 'design\_%' or p.proname like 'video\_%')),
  0,
  'no editor function is left'
);
select isnt(
  to_regprocedure('public.media_request_upload(text,uuid,text,bigint,text,text,uuid)')::text,
  null,
  'uploads keep the signature without the hidden flag'
);
select throws_ok(
  $$ select public.audit_write(gen_random_uuid(), null, 'design.created', 'design', gen_random_uuid(), '{}'::jsonb) $$,
  'P0001',
  'invalid_input',
  'the audit catalog refuses the removed actions'
);

select * from finish();
rollback;
