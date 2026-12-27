begin;

select plan(79);

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000b1', 'manager1@example.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'manager2@example.test'),
  ('00000000-0000-0000-0000-0000000000c1', 'collab@example.test'),
  ('00000000-0000-0000-0000-0000000000d1', 'client@example.test'),
  ('00000000-0000-0000-0000-0000000000e1', 'clientb@example.test');

insert into public.profiles (id, full_name, email, status, kind, role_id)
select u.id, u.name, u.email, 'approved', u.kind, r.id
from (values
  ('00000000-0000-0000-0000-0000000000b1'::uuid, 'Manager One', 'manager1@example.test', 'internal', 'manager'),
  ('00000000-0000-0000-0000-0000000000b2'::uuid, 'Manager Two', 'manager2@example.test', 'internal', 'manager'),
  ('00000000-0000-0000-0000-0000000000c1'::uuid, 'Collaborator', 'collab@example.test', 'internal', 'collaborator'),
  ('00000000-0000-0000-0000-0000000000d1'::uuid, 'Client', 'client@example.test', 'external', 'external_approver'),
  ('00000000-0000-0000-0000-0000000000e1'::uuid, 'Client B', 'clientb@example.test', 'external', 'external_approver')
) as u (id, name, email, kind, role_key)
join public.roles r on r.key = u.role_key;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select public.client_save('{"name":"Cafe Aurora"}'::jsonb, true);
select set_config('t.brand', (select id::text from public.brands where name = 'Cafe Aurora'), true);
select set_config('t.channel', public.channel_save(format('{"brand_id":"%s","platform":"instagram","profile_name":"aurora.cafe"}', current_setting('t.brand'))::jsonb) ->> 'id', true);
select public.brand_member_set(current_setting('t.brand')::uuid, '00000000-0000-0000-0000-0000000000c1', 'internal', false, 'active');
select public.brand_member_set(current_setting('t.brand')::uuid, '00000000-0000-0000-0000-0000000000d1', 'external', false, 'active');
reset role;
select public.channel_connection_store(
  current_setting('t.channel')::uuid, '00000000-0000-0000-0000-0000000000b1'::uuid,
  '{"external_account_id":"17841400000","username":"aurora.cafe","account_type":"BUSINESS"}'::jsonb,
  'ciphertext-ciphertext-ciphertext-1', now() + interval '60 days', array['instagram_business_manage_insights']
);

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b2');
select public.client_save('{"name":"Outra Marca"}'::jsonb, true);
select set_config('t.brandB', (select id::text from public.brands where name = 'Outra Marca'), true);
select public.brand_member_set(current_setting('t.brandB')::uuid, '00000000-0000-0000-0000-0000000000e1', 'external', false, 'active');
reset role;

select is(
  public.metrics_store_daily(current_setting('t.channel')::uuid, (
    select jsonb_agg(jsonb_build_object('day', (current_date - n)::text, 'metric', m.metric, 'value', m.base + (30 - n)))
    from generate_series(1, 20) n
    cross join (values ('reach', 100), ('views', 300), ('followers_total', 1000), ('follows', 5), ('unfollows', 1)) as m (metric, base)
  )),
  100,
  'the collector stores 20 days of five metrics'
);
select is(
  public.metrics_store_daily(current_setting('t.channel')::uuid, jsonb_build_array(jsonb_build_object('day', (current_date - 1)::text, 'metric', 'reach', 'value', 999))),
  1,
  'storing a day again updates it'
);
select throws_ok(
  format($$select public.metrics_store_daily('%s'::uuid, '[{"day":"2026-01-01","metric":"nonsense","value":1}]'::jsonb)$$, current_setting('t.channel')),
  '23514',
  'an unknown metric is refused by the table'
);
select is(
  public.metrics_store_media(current_setting('t.channel')::uuid, jsonb_build_array(
    jsonb_build_object('external_media_id', 'm1', 'permalink', 'https://www.instagram.com/p/a/', 'media_type', 'IMAGE', 'product_type', 'FEED', 'posted_at', (now() - interval '3 days')::text, 'caption_excerpt', 'Primeiro'),
    jsonb_build_object('external_media_id', 'm2', 'permalink', 'https://www.instagram.com/p/b/', 'media_type', 'VIDEO', 'product_type', 'REELS', 'posted_at', (now() - interval '8 days')::text, 'caption_excerpt', 'Segundo'),
    jsonb_build_object('external_media_id', 'm3', 'permalink', 'https://www.instagram.com/p/c/', 'media_type', 'CAROUSEL_ALBUM', 'product_type', 'FEED', 'posted_at', (now() - interval '9 days')::text, 'caption_excerpt', 'Terceiro'),
    jsonb_build_object('external_media_id', 'm4', 'permalink', 'https://www.instagram.com/p/d/', 'media_type', 'IMAGE', 'product_type', 'FEED', 'posted_at', (now() - interval '100 days')::text, 'caption_excerpt', 'Antigo')
  )),
  4,
  'the collector indexes the posts'
);
select public.metrics_store_post(current_setting('t.channel')::uuid, 'm1', 'h24', '{"reach":500,"saves":40,"interactions":90}'::jsonb);
select public.metrics_store_post(current_setting('t.channel')::uuid, 'm2', 'h24', '{"reach":900,"saves":10,"interactions":60}'::jsonb);
select public.metrics_store_post(current_setting('t.channel')::uuid, 'm3', 'h24', '{"reach":100,"saves":1,"interactions":5}'::jsonb);
select is(
  jsonb_array_length(public.metrics_media_due(current_setting('t.channel')::uuid, 10)),
  2,
  'only the posts of the last 90 days that miss their current age bucket are due'
);
select public.metrics_store_post(current_setting('t.channel')::uuid, 'm3', 'd7', '{}'::jsonb);
select is(
  public.metrics_media_due(current_setting('t.channel')::uuid, 10) -> 0 ->> 'external_media_id',
  'm2',
  'a refused measurement is recorded and not asked again'
);
select public.metrics_collection_note(current_setting('t.channel')::uuid, 'refused:views');
select is(
  public.channel_connection_secret(current_setting('t.channel')::uuid) is not null
    and (select last_metrics_error from public.channel_connections where channel_id = current_setting('t.channel')::uuid) = 'refused:views',
  true,
  'the reason of an incomplete collection is kept on the connection'
);
select public.metrics_store_audience(current_setting('t.channel')::uuid, current_date, '[{"dimension":"country","breakdown":{"BR":90,"PT":10}}]'::jsonb);
select ok(
  public.metrics_collect_targets() @> jsonb_build_array(jsonb_build_object('channel_id', current_setting('t.channel'))),
  'the channel is a collection target'
);
select public.metrics_collection_done(current_setting('t.channel')::uuid, 1500);

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select is(
  public.metrics_overview(current_setting('t.brand')::uuid, current_setting('t.channel')::uuid, current_date - 20, current_date - 1, 'previous', 'day') -> 'totals' -> 'follows' ->> 'sum',
  '490',
  'the overview sums an additive metric over the period'
);
select is(
  public.metrics_overview(current_setting('t.brand')::uuid, current_setting('t.channel')::uuid, current_date - 20, current_date - 1, 'previous', 'week') -> 'series' -> 'reach' -> 0 ->> 'start' is not null,
  true,
  'the series are bucketed by week'
);
select is(
  (public.metrics_overview(current_setting('t.brand')::uuid, current_setting('t.channel')::uuid, current_date - 20, current_date - 1, 'none', 'day') -> 'previous_totals')::text,
  'null',
  'no comparison means no previous period'
);
select is(
  (public.metrics_overview(current_setting('t.brand')::uuid, current_setting('t.channel')::uuid, current_date - 9, current_date - 1, 'previous', 'day') ->> 'previous_to'),
  (current_date - 10)::text,
  'the previous period ends the day before the current one'
);
select is(
  public.metrics_overview(current_setting('t.brand')::uuid, current_setting('t.channel')::uuid, current_date - 9, current_date - 1, 'previous', 'day') -> 'totals' -> 'followers_total' ->> 'last',
  '1029',
  'the followers total keeps the last value of the period'
);
select is(
  public.metrics_top_posts(current_setting('t.brand')::uuid, current_setting('t.channel')::uuid, current_date - 30, current_date, 'reach', 5) -> 0 ->> 'external_media_id',
  'm2',
  'the best post by reach comes first'
);
select is(
  public.metrics_top_posts(current_setting('t.brand')::uuid, current_setting('t.channel')::uuid, current_date - 30, current_date, 'saves', 5) -> 0 ->> 'external_media_id',
  'm2',
  'a post younger than 7 days is not ranked, even with the best number'
);
select is(
  public.metrics_top_posts(current_setting('t.brand')::uuid, current_setting('t.channel')::uuid, current_date - 30, current_date, 'saves', 5) -> 2 ->> 'external_media_id',
  'm1',
  'it comes after the ranked ones'
);
select is(
  public.metrics_top_posts(current_setting('t.brand')::uuid, current_setting('t.channel')::uuid, current_date - 30, current_date, 'saves', 5) -> 2 ->> 'measuring',
  'true',
  'flagged as still measuring'
);
select is(
  public.metrics_top_posts(current_setting('t.brand')::uuid, current_setting('t.channel')::uuid, current_date - 30, current_date, 'saves', 5) -> 0 ->> 'typical',
  null,
  'with fewer than 8 measured posts there is no typical result'
);
select is(
  public.metrics_top_posts(current_setting('t.brand')::uuid, current_setting('t.channel')::uuid, current_date - 30, current_date, 'saves', 5, true),
  '[]'::jsonb,
  'the client list leaves out posts made outside the tool'
);
select is(
  jsonb_array_length(public.metrics_breakdown(current_setting('t.brand')::uuid, current_setting('t.channel')::uuid, current_date - 30, current_date, 'format', 'reach')),
  2,
  'the breakdown by format splits carousels from images and ignores posts younger than 7 days'
);
select is(
  public.metrics_breakdown(current_setting('t.brand')::uuid, current_setting('t.channel')::uuid, current_date - 30, current_date, 'format', 'views'),
  '[]'::jsonb,
  'posts without the metric never count as zero'
);
select is(
  public.metrics_breakdown(current_setting('t.brand')::uuid, current_setting('t.channel')::uuid, current_date - 30, current_date, 'format', 'reach') -> 0 ->> 'median',
  '100.00',
  'and each group has its median, ignoring the empty measurement'
);
select ok(
  (select bool_and((p.value ->> 'value')::numeric <= 999)
   from jsonb_array_elements(public.metrics_overview(current_setting('t.brand')::uuid, current_setting('t.channel')::uuid, current_date - 20, current_date - 1, 'none', 'month') -> 'series' -> 'reach') p),
  'the reach of a month is the daily average, never a sum'
);
select is(
  jsonb_array_length(public.metrics_audience(current_setting('t.brand')::uuid, current_setting('t.channel')::uuid)),
  1,
  'the audience returns the latest snapshot'
);
select throws_ok(
  format($$select public.metrics_overview('%s'::uuid, '%s'::uuid, current_date, current_date - 1, 'previous', 'day')$$, current_setting('t.brand'), current_setting('t.channel')),
  'invalid_input',
  'a period that ends before it starts is refused'
);
select is(
  public.metric_mark_save(format('{"brand_id":"%s","kind":"campaign","label":"Campanha de Dia das Maes","starts_on":"%s"}', current_setting('t.brand'), current_date - 5)::jsonb) ->> 'version',
  '1',
  'a manager records a mark'
);
select is(
  jsonb_array_length(public.metric_marks_list(current_setting('t.brand')::uuid, current_date - 30, current_date)),
  1,
  'the mark is listed inside its period'
);
select set_config('t.report', public.metrics_report_save(format('{"brand_id":"%s","channel_id":"%s","period_start":"%s","period_end":"%s","title":"Resultados de outubro","message":"Mes de crescimento","next_steps":["Mais reels"],"blocks":[{"kind":"summary"}]}', current_setting('t.brand'), current_setting('t.channel'), current_date - 20, current_date - 1)::jsonb) ->> 'id', true);
select throws_ok(
  format($$select public.metrics_report_publish('%s'::uuid, 99, '{"x":1}'::jsonb)$$, current_setting('t.report')),
  'conflict',
  'publishing needs the current version'
);
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1');
select is(
  jsonb_array_length(public.portal_metrics_report_list(current_setting('t.brand')::uuid)),
  0,
  'a draft is not visible'
);
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
select is(
  jsonb_array_length(public.metrics_report_list(current_setting('t.brand')::uuid)),
  1,
  'a collaborator with metrics.view reads the reports'
);
select throws_ok(
  format($$select public.metric_mark_save('{"brand_id":"%s","kind":"event","label":"Evento","starts_on":"2026-10-01"}'::jsonb)$$, current_setting('t.brand')),
  'denied',
  'a collaborator without metrics.report cannot write marks'
);
select throws_ok(
  format($$select public.metrics_report_publish('%s'::uuid, 1, '{"x":1}'::jsonb)$$, current_setting('t.report')),
  'denied',
  'or publish a report'
);
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b2');
select throws_ok(
  format($$select public.metrics_overview('%s'::uuid, '%s'::uuid, current_date - 5, current_date - 1, 'none', 'day')$$, current_setting('t.brand'), current_setting('t.channel')),
  'not_found',
  'a manager of another brand reads nothing'
);
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select public.metrics_report_publish(current_setting('t.report')::uuid, 1, '{"summary":{"reach":100}}'::jsonb);
reset role;
select is(
  (select status from public.metric_reports where id = current_setting('t.report')::uuid),
  'published',
  'the report is published with a frozen snapshot'
);
select throws_ok(
  format($$update public.metric_reports set title = 'Outro titulo' where id = '%s'$$, current_setting('t.report')),
  'report_already_published',
  'a published report cannot be edited'
);
select throws_ok(
  format($$delete from public.metric_reports where id = '%s'$$, current_setting('t.report')),
  'report_already_published',
  'or deleted'
);
select ok(
  (select count(*) from public.notifications where kind = 'metrics.report_published') >= 1,
  'the client is notified'
);

select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1');
select is(
  jsonb_array_length(public.portal_metrics_report_list(current_setting('t.brand')::uuid)),
  1,
  'the client sees the published report'
);
select is(
  public.portal_metrics_report_get(current_setting('t.report')::uuid) -> 'snapshot' -> 'summary' ->> 'reach',
  '100',
  'with the frozen snapshot'
);
select is(
  (select count(*)::int from public.metric_reports),
  0,
  'but reads no row of the table directly'
);
select throws_ok(
  format($$select public.metrics_overview('%s'::uuid, '%s'::uuid, current_date - 5, current_date - 1, 'none', 'day')$$, current_setting('t.brand'), current_setting('t.channel')),
  'denied',
  'or the internal analysis'
);
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000e1');
select throws_ok(
  format($$select public.portal_metrics_report_get('%s'::uuid)$$, current_setting('t.report')),
  'not_found',
  'a client of another brand cannot read the report'
);
reset role;

set local role anon;
select throws_ok(
  format($$select public.portal_metrics_report_list('%s'::uuid)$$, current_setting('t.brand')),
  '42501',
  'anon cannot call the portal function'
);
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select set_config('t.report2', public.metrics_report_save(format('{"brand_id":"%s","channel_id":"%s","period_start":"%s","period_end":"%s","title":"Com posts","blocks":[{"kind":"summary"},{"kind":"top_posts"}]}', current_setting('t.brand'), current_setting('t.channel'), current_date - 20, current_date - 1)::jsonb) ->> 'id', true);
select public.metrics_report_publish(
  current_setting('t.report2')::uuid, 1,
  '{"version":1,"summary":"ok","highlights":[],"analysis":{"overview":{"x":1},"topPosts":[{"external_media_id":"m1","item_id":"11111111-1111-1111-1111-111111111111","item_title":"Interno","content_channel_id":"22222222-2222-2222-2222-222222222222"}],"formats":[{"key":"REELS"}],"weekdays":[{"key":"1"}],"hours":[],"audience":[{"dimension":"country"}],"plan":{"planned":5,"published":4,"automatic":3,"published_automatically":2,"failed":1},"marks":[{"label":"Interna"}]}}'::jsonb
);
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1');
select is(
  public.portal_metrics_report_get(current_setting('t.report2')::uuid) -> 'snapshot' -> 'analysis' -> 'marks',
  '[]'::jsonb,
  'the portal gets no mark when the block was not chosen'
);
select ok(
  not (public.portal_metrics_report_get(current_setting('t.report2')::uuid) -> 'snapshot' -> 'analysis' -> 'topPosts' -> 0 ? 'item_id'),
  'and the posts never carry the internal content id'
);
select is(
  (public.portal_metrics_report_get(current_setting('t.report2')::uuid) -> 'snapshot' -> 'analysis' -> 'plan' ->> 'failed')::int,
  0,
  'nor the internal publication counts'
);
select is(
  public.portal_metrics_report_get(current_setting('t.report2')::uuid) -> 'snapshot' -> 'analysis' -> 'formats',
  '[]'::jsonb,
  'nor data of blocks that were left out'
);
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select set_config('t.item', (public.content_item_save(format(
  '{"brand_id":"%s","title":"Post a mao","caption":{"text":"Legenda"},"channels":[{"channel_id":"%s","format":"image","planned_at":"%s","planned_timezone":"America/Sao_Paulo"}]}',
  current_setting('t.brand'), current_setting('t.channel'), (now() - interval '10 days')::text
)::jsonb) ->> 'id'), true);
reset role;
update public.content_channels
set publication_status = 'published_manually', published_at = now() - interval '10 days',
  published_url = 'https://instagram.com/reel/Zz9_-/?igsh=abc'
where content_item_id = current_setting('t.item')::uuid;
select public.metrics_store_media(current_setting('t.channel')::uuid, jsonb_build_array(
  jsonb_build_object('external_media_id', 'm5', 'permalink', 'https://www.instagram.com/p/Zz9_-/', 'media_type', 'IMAGE', 'product_type', 'FEED', 'posted_at', (now() - interval '10 days')::text, 'caption_excerpt', 'A mao')
));
select is(
  (select content_channel_id from public.channel_media_index where external_media_id = 'm5'),
  (select id from public.content_channels where content_item_id = current_setting('t.item')::uuid),
  'a publication recorded by hand is linked to its content by the permalink'
);
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1');
select is(
  public.portal_metrics_report_get(current_setting('t.report2')::uuid) -> 'snapshot' -> 'analysis' -> 'topPosts' -> 0 ->> 'item_title',
  'Interno',
  'the client reads the title of a post made in the tool'
);
select is(
  public.portal_metrics_report_get(current_setting('t.report2')::uuid) -> 'snapshot' -> 'analysis' -> 'topPosts' -> 0 ->> 'from_app',
  'true',
  'and the post is flagged as made in the tool'
);
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select set_config('t.draft', format('{"brand_id":"%s","channel_id":"%s","period_start":"%s","period_end":"%s","title":"Com frases","next_steps":["Um"],"blocks":[{"kind":"top_posts"},{"kind":"reach"},{"kind":"marks"},{"kind":"plan"}]}', current_setting('t.brand'), current_setting('t.channel'), current_date - 20, current_date - 1), true);
select throws_ok(
  format($$select public.metrics_report_save('%s'::jsonb || '{"next_steps":["1","2","3","4"]}'::jsonb)$$, current_setting('t.draft')),
  'invalid_input',
  'a report takes at most three next steps'
);
select throws_ok(
  format($$select public.metrics_report_save('%s'::jsonb || '{"sentences":{"summary":"","improved":["1","2","3","4"],"dropped":[]}}'::jsonb)$$, current_setting('t.draft')),
  'invalid_input',
  'and at most three sentences in each group'
);
select set_config('t.report3', public.metrics_report_save(current_setting('t.draft')::jsonb || '{"sentences":{"summary":"Resumo editado","improved":["Subiu"],"dropped":[]}}'::jsonb) ->> 'id', true);
select is(
  public.metrics_report_get(current_setting('t.report3')::uuid) -> 'sentences' ->> 'summary',
  'Resumo editado',
  'the edited text is saved with the draft'
);
select throws_ok(
  format($$select public.metrics_report_save('%s'::jsonb || '{"id":"%s","expected_version":7}'::jsonb)$$, current_setting('t.draft'), current_setting('t.report3')),
  'conflict',
  'saving an old version of the draft is refused'
);
select public.metrics_report_publish(
  current_setting('t.report3')::uuid, 1,
  '{"version":2,"summary":"gerado","highlights":[{"id":"a","text":"gerado","tone":"good"}],"sentences":{"summary":"outro","improved":[],"dropped":[]},"health":{"daysWithData":18},"analysis":{"overview":{"timezone":"America/Sao_Paulo","totals":{"reach":{"sum":1},"views":{"sum":2},"profile_views":{"sum":3},"likes":{"sum":4}},"previous_totals":null,"series":{"reach":[],"followers_total":[]},"previous_series":null,"posts_published":7,"previous_posts_published":2},"topPosts":[{"external_media_id":"o1","content_channel_id":null,"item_id":null,"item_title":null,"from_app":false,"measuring":false},{"external_media_id":"a1","content_channel_id":"22222222-2222-2222-2222-222222222222","item_id":"11111111-1111-1111-1111-111111111111","item_title":"Da casa","from_app":true,"measuring":false},{"external_media_id":"a2","content_channel_id":"22222222-2222-2222-2222-222222222222","from_app":true,"measuring":true}],"formats":[],"weekdays":[],"hours":[],"audience":[],"plan":{"planned":5,"published":4,"automatic":3,"published_automatically":2,"failed":1},"marks":[{"id":"33333333-3333-3333-3333-333333333333","channel_id":null,"content_item_id":"11111111-1111-1111-1111-111111111111","version":1,"kind":"event","label":"Feira","starts_on":"2026-10-01","ends_on":null}]}}'::jsonb
);
select throws_ok(
  format($$update public.metric_reports set sentences = null where id = '%s'$$, current_setting('t.report3')),
  '42501',
  'the manager cannot write the table directly'
);
reset role;
select throws_ok(
  format($$update public.metric_reports set sentences = null where id = '%s'$$, current_setting('t.report3')),
  'report_already_published',
  'and the published text is immutable'
);
select set_config('t.portal', '', true);
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1');
select set_config('t.portal', (public.portal_metrics_report_get(current_setting('t.report3')::uuid) -> 'snapshot')::text, true);
reset role;
select is(
  current_setting('t.portal')::jsonb -> 'sentences' ->> 'summary',
  'Resumo editado',
  'the client reads the text the manager saved'
);
select is(
  (current_setting('t.portal')::jsonb -> 'highlights')::text || (current_setting('t.portal')::jsonb ->> 'summary' is null)::text,
  '[]true',
  'and never the generated text behind it'
);
select is(
  current_setting('t.portal')::jsonb -> 'health' ->> 'daysWithData',
  '18',
  'with the data health'
);
select is(
  (select string_agg(k, ',' order by k) from jsonb_object_keys(current_setting('t.portal')::jsonb -> 'analysis' -> 'overview' -> 'totals') k),
  'reach,views',
  'the overview carries only the metrics of the chosen blocks'
);
select is(
  current_setting('t.portal')::jsonb -> 'analysis' -> 'overview' ->> 'posts_published',
  '0',
  'and no post count without the summary block'
);
select is(
  (select string_agg(p ->> 'external_media_id', ',') from jsonb_array_elements(current_setting('t.portal')::jsonb -> 'analysis' -> 'topPosts') p),
  'a1',
  'only measured posts made in the tool are ranked for the client'
);
select ok(
  current_setting('t.portal') !~ '11111111-|22222222-|33333333-',
  'no internal id leaves the database'
);
select is(
  current_setting('t.portal')::jsonb -> 'analysis' -> 'plan' ->> 'failed',
  '0',
  'and no publication failure'
);

select pg_temp.act_as('00000000-0000-0000-0000-0000000000e1');
select throws_ok(
  format($$select public.portal_metrics_report_list('%s'::uuid)$$, current_setting('t.brand')),
  'not_found',
  'a client of another brand cannot list its reports'
);
select is(
  jsonb_array_length(public.portal_metrics_report_list(current_setting('t.brandB')::uuid)),
  0,
  'and its own list carries no report of another brand'
);
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select is(
  public.metrics_overview(current_setting('t.brand')::uuid, current_setting('t.channel')::uuid, current_date - 60, current_date - 41, 'previous', 'day') -> 'totals',
  '{}'::jsonb,
  'a period without data has no total, not a total of zero'
);
select ok(
  not (public.metrics_overview(current_setting('t.brand')::uuid, current_setting('t.channel')::uuid, current_date - 20, current_date - 1, 'previous', 'day') -> 'totals') ? 'saves',
  'a metric never collected is absent from the totals'
);
select is(
  jsonb_array_length(public.metrics_overview(current_setting('t.brand')::uuid, current_setting('t.channel')::uuid, current_date - 30, current_date - 1, 'none', 'day') -> 'series' -> 'reach'),
  20,
  'days without data are not filled in the series'
);
select is(
  public.metrics_overview(current_setting('t.brand')::uuid, current_setting('t.channel')::uuid, current_date - 30, current_date - 1, 'none', 'day') -> 'totals' -> 'reach' ->> 'days',
  '20',
  'and the coverage counts only the days with data'
);
reset role;

select set_config('t.posts', (
  select count(*)::text from public.channel_media_index
  where channel_id = current_setting('t.channel')::uuid and posted_at > now() - interval '31 days'
), true);
select public.metrics_store_media(current_setting('t.channel')::uuid, jsonb_build_array(
  jsonb_build_object('external_media_id', 's1', 'media_type', 'IMAGE', 'product_type', 'STORY', 'posted_at', (now() - interval '2 hours')::text),
  jsonb_build_object('external_media_id', 's2', 'media_type', 'VIDEO', 'product_type', 'STORY', 'posted_at', (now() - interval '2 days')::text)
));
select ok(
  not public.metrics_media_due(current_setting('t.channel')::uuid, 50) @> '[{"external_media_id":"s1"}]'::jsonb
    and not public.metrics_media_due(current_setting('t.channel')::uuid, 50) @> '[{"external_media_id":"s2"}]'::jsonb,
  'a story is never due for the post measurements'
);
select public.metrics_store_post(current_setting('t.channel')::uuid, 's2', 'story_final', '{"reach":10,"replies":1}'::jsonb);
select public.metrics_store_post(current_setting('t.channel')::uuid, 's2', 'story_final', '{"reach":25,"navigation":4}'::jsonb);
select public.metrics_store_post(current_setting('t.channel')::uuid, 's2', 'story_final', '{}'::jsonb);
select is(
  (select c.metrics from public.content_channel_metrics c
   join public.channel_media_index m on m.id = c.media_index_id where m.external_media_id = 's2'),
  '{"reach":25,"replies":1,"navigation":4}'::jsonb,
  'the last reading of a story is kept and an empty one erases nothing'
);
select public.metrics_store_post(current_setting('t.channel')::uuid, 's1', 'story_final', '{"reach":5}'::jsonb);
select public.metrics_store_post(current_setting('t.channel')::uuid, 'm1', 'h24', '{"reach":1}'::jsonb);
select is(
  (select c.metrics ->> 'reach' from public.content_channel_metrics c
   join public.channel_media_index m on m.id = c.media_index_id
   where m.external_media_id = 'm1' and c.age_bucket = 'h24'),
  '500',
  'a post measurement is still never overwritten'
);

select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1');
select is(
  (select p.value ->> 'measuring'
   from jsonb_array_elements(public.metrics_top_posts(current_setting('t.brand')::uuid, current_setting('t.channel')::uuid, current_date - 30, current_date, 'reach', 1)) p
   where p.value ->> 'external_media_id' = 's2'),
  'false',
  'a story is ranked after 24 hours, apart from the posts'
);
select is(
  (select p.value ->> 'measuring'
   from jsonb_array_elements(public.metrics_top_posts(current_setting('t.brand')::uuid, current_setting('t.channel')::uuid, current_date - 30, current_date, 'reach', 5)) p
   where p.value ->> 'external_media_id' = 's1'),
  'true',
  'and is still measuring while it is live'
);
select ok(
  public.metrics_breakdown(current_setting('t.brand')::uuid, current_setting('t.channel')::uuid, current_date - 30, current_date, 'format', 'reach') @> '[{"key":"STORY","posts":1}]'::jsonb,
  'an ended story counts in the formats'
);
select is(
  public.metrics_overview(current_setting('t.brand')::uuid, current_setting('t.channel')::uuid, current_date - 30, current_date, 'none', 'day') ->> 'posts_published',
  current_setting('t.posts'),
  'stories are not counted as posts'
);
reset role;

select is(
  (public.metrics_snapshot_for_portal(
    '{"version":2,"analysis":{"topPosts":[
      {"external_media_id":"p1","from_app":true},{"external_media_id":"p2","from_app":true},
      {"external_media_id":"p3","from_app":true},{"external_media_id":"p4","from_app":true},
      {"external_media_id":"t1","from_app":true,"product_type":"STORY"}]}}'::jsonb,
    '[{"kind":"top_posts"}]'::jsonb
  ) -> 'analysis' -> 'topPosts' -> 3) ->> 'external_media_id',
  't1',
  'the client gets three posts and, apart from them, the stories'
);

select * from finish();
rollback;
