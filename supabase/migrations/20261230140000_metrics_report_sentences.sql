begin;

alter table public.metric_reports
  add column sentences jsonb check (
    sentences is null or (jsonb_typeof(sentences) = 'object' and char_length(sentences::text) <= 4000)
  );

create function public.metrics_sentences_valid(p_sentences jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_key text;
begin
  if p_sentences is null then
    return true;
  end if;
  if jsonb_typeof(p_sentences) <> 'object'
    or coalesce(jsonb_typeof(p_sentences -> 'summary'), '') <> 'string'
    or char_length(p_sentences ->> 'summary') > 600 then
    return false;
  end if;
  foreach v_key in array array['improved', 'dropped'] loop
    if coalesce(jsonb_typeof(p_sentences -> v_key), '') <> 'array' then
      return false;
    end if;
    if jsonb_array_length(p_sentences -> v_key) > 3 or exists (
      select 1 from jsonb_array_elements(p_sentences -> v_key) e
      where jsonb_typeof(e) <> 'string' or char_length(e #>> '{}') not between 1 and 300
    ) then
      return false;
    end if;
  end loop;
  return true;
end;
$$;

create or replace function public.metric_reports_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'draft' then
    return new;
  end if;
  if old.status = 'published' and new.status = 'withdrawn'
    and new.snapshot = old.snapshot and new.period_start = old.period_start
    and new.period_end = old.period_end and new.title = old.title
    and new.message is not distinct from old.message
    and new.sentences is not distinct from old.sentences
    and new.blocks = old.blocks and new.next_steps = old.next_steps then
    return new;
  end if;
  raise exception 'report_already_published';
end;
$$;

create or replace function public.metrics_report_json(r public.metric_reports, p_with_snapshot boolean)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', r.id,
    'brand_id', r.brand_id,
    'channel_id', r.channel_id,
    'period_start', r.period_start,
    'period_end', r.period_end,
    'compare_mode', r.compare_mode,
    'title', r.title,
    'message', r.message,
    'next_steps', r.next_steps,
    'sentences', r.sentences,
    'blocks', r.blocks,
    'status', r.status,
    'version', r.version,
    'previous_report_id', r.previous_report_id,
    'published_at', r.published_at,
    'updated_at', r.updated_at
  ) || case when p_with_snapshot then jsonb_build_object('snapshot', r.snapshot) else '{}'::jsonb end
$$;

create or replace function public.metrics_report_save(p_report jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := nullif(p_report ->> 'id', '')::uuid;
  v_brand uuid := nullif(p_report ->> 'brand_id', '')::uuid;
  v_channel uuid := nullif(p_report ->> 'channel_id', '')::uuid;
  v_start date := nullif(p_report ->> 'period_start', '')::date;
  v_end date := nullif(p_report ->> 'period_end', '')::date;
  v_compare text := coalesce(p_report ->> 'compare_mode', 'previous');
  v_title text := btrim(coalesce(p_report ->> 'title', ''));
  v_message text := nullif(btrim(coalesce(p_report ->> 'message', '')), '');
  v_steps jsonb := coalesce(p_report -> 'next_steps', '[]'::jsonb);
  v_sentences jsonb := nullif(p_report -> 'sentences', 'null'::jsonb);
  v_blocks jsonb := coalesce(p_report -> 'blocks', '[]'::jsonb);
  v_expected int := nullif(p_report ->> 'expected_version', '')::int;
  v_old public.metric_reports;
  v_version int;
begin
  perform public.assert_action('metrics.report');
  if v_id is not null then
    select * into v_old from public.metric_reports r where r.id = v_id for update;
    if not found then
      raise exception 'not_found';
    end if;
    v_brand := v_old.brand_id;
    if v_old.status <> 'draft' then
      raise exception 'report_already_published';
    end if;
    if v_expected is null or v_expected <> v_old.version then
      raise exception 'conflict';
    end if;
  end if;
  perform public.assert_brand_access(v_brand);
  if v_start is null or v_end is null or v_end < v_start or v_end - v_start > 366 then
    raise exception 'report_period_invalid';
  end if;
  if char_length(v_title) not between 2 and 140 or char_length(coalesce(v_message, '')) > 2000
    or v_compare not in ('previous', 'year', 'none')
    or jsonb_typeof(v_steps) <> 'array' or jsonb_array_length(v_steps) > 3
    or not public.metrics_sentences_valid(v_sentences)
    or jsonb_typeof(v_blocks) <> 'array' or jsonb_array_length(v_blocks) > 20
    or not exists (select 1 from public.channels c where c.id = v_channel and c.brand_id = v_brand) then
    raise exception 'invalid_input';
  end if;

  if v_id is null then
    insert into public.metric_reports (
      brand_id, channel_id, period_start, period_end, compare_mode, title, message, next_steps,
      sentences, blocks, created_by
    )
    values (
      v_brand, v_channel, v_start, v_end, v_compare, v_title, v_message, v_steps, v_sentences,
      v_blocks, auth.uid()
    )
    returning id, version into v_id, v_version;
  else
    update public.metric_reports
    set channel_id = v_channel, period_start = v_start, period_end = v_end, compare_mode = v_compare,
        title = v_title, message = v_message, next_steps = v_steps, sentences = v_sentences,
        blocks = v_blocks, version = version + 1
    where id = v_id
    returning version into v_version;
  end if;
  return jsonb_build_object('id', v_id, 'version', v_version);
end;
$$;

create or replace function public.metrics_report_new_version(p_report uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.metric_reports;
  v_id uuid;
begin
  perform public.assert_action('metrics.report');
  select * into v_old from public.metric_reports r where r.id = p_report;
  if not found then
    raise exception 'not_found';
  end if;
  perform public.assert_brand_access(v_old.brand_id);
  if v_old.status <> 'published' then
    raise exception 'transition_not_allowed';
  end if;
  insert into public.metric_reports (
    brand_id, channel_id, period_start, period_end, compare_mode, title, message, next_steps,
    sentences, blocks, previous_report_id, created_by
  )
  values (
    v_old.brand_id, v_old.channel_id, v_old.period_start, v_old.period_end, v_old.compare_mode,
    v_old.title, v_old.message, v_old.next_steps, v_old.sentences, v_old.blocks, v_old.id, auth.uid()
  )
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'version', 1);
end;
$$;

create or replace function public.metrics_report_publish(p_report uuid, p_expected_version int, p_snapshot jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.metric_reports;
  v_snapshot jsonb := p_snapshot;
  v_version int;
begin
  perform public.assert_action('metrics.report');
  select * into v_row from public.metric_reports r where r.id = p_report for update;
  if not found then
    raise exception 'not_found';
  end if;
  perform public.assert_brand_access(v_row.brand_id);
  if v_row.status <> 'draft' then
    raise exception 'report_already_published';
  end if;
  if p_expected_version is null or p_expected_version <> v_row.version then
    raise exception 'conflict';
  end if;
  if jsonb_array_length(v_row.blocks) = 0 then
    raise exception 'report_empty';
  end if;
  if v_snapshot is null or jsonb_typeof(v_snapshot) <> 'object' then
    raise exception 'invalid_input';
  end if;
  if v_row.sentences is not null then
    v_snapshot := jsonb_set(v_snapshot, '{sentences}', v_row.sentences);
  end if;

  if v_row.previous_report_id is not null then
    update public.metric_reports
    set status = 'withdrawn', withdrawn_at = now()
    where id = v_row.previous_report_id and status = 'published';
  end if;
  update public.metric_reports
  set status = 'published', snapshot = v_snapshot, published_by = auth.uid(), published_at = now(),
      version = version + 1
  where id = p_report
  returning version into v_version;

  perform public.audit_write(
    public.current_organization_id(), v_row.brand_id, 'metrics_report.published', 'metrics_report',
    p_report, jsonb_build_object('period_start', v_row.period_start, 'period_end', v_row.period_end)
  );
  perform public.notify_users(
    'metrics.report_published', v_row.brand_id, 'Novo relatório de resultados',
    format('O relatório «%s» já está disponível.', v_row.title),
    '/portal/brands/' || v_row.brand_id::text || '/metrics/' || p_report::text, 'metrics_report',
    p_report, 'metrics.report_published:' || p_report::text, null
  );
  return jsonb_build_object('id', p_report, 'version', v_version);
end;
$$;

create function public.metrics_pick_keys(p_object jsonb, p_keys text[])
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case
    when p_object is null or jsonb_typeof(p_object) <> 'object' then p_object
    else (
      select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
      from jsonb_each(p_object) e
      where e.key = any (p_keys)
    )
  end
$$;

create or replace function public.metrics_snapshot_for_portal(p_snapshot jsonb, p_blocks jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  with kinds as (
    select coalesce(array_agg(b ->> 'kind'), '{}'::text[]) as list
    from jsonb_array_elements(coalesce(p_blocks, '[]'::jsonb)) b
  ),
  parts as (
    select
      p_snapshot -> 'analysis' as analysis,
      p_snapshot #> '{analysis,overview}' as overview,
      coalesce((p_snapshot ->> 'version')::int, 1) >= 2 as curated
  ),
  keys as (
    select
      case when 'summary' = any (kinds.list)
        then array['followers_total', 'reach', 'views', 'interactions']
          || case when parts.curated then '{}'::text[] else array['profile_views'] end
        else '{}'::text[] end
      || case when 'followers' = any (kinds.list) then array['followers_total'] else '{}'::text[] end
      || case when 'reach' = any (kinds.list) then array['reach', 'views'] else '{}'::text[] end
      || case when 'interactions' = any (kinds.list)
        then array['likes', 'comments', 'saves', 'shares'] else '{}'::text[] end as totals,
      case when 'followers' = any (kinds.list) then array['followers_total'] else '{}'::text[] end
      || case when 'reach' = any (kinds.list) then array['reach', 'views'] else '{}'::text[] end
      || case when 'interactions' = any (kinds.list)
        then array['likes', 'comments', 'saves', 'shares'] else '{}'::text[] end as series
    from kinds, parts
  )
  select jsonb_build_object(
    'version', p_snapshot -> 'version',
    'generatedAt', p_snapshot -> 'generatedAt',
    'account', jsonb_build_object(
      'username', p_snapshot #> '{account,username}',
      'followers', case when kinds.list && array['summary', 'followers']
        then p_snapshot #> '{account,followers}' else 'null'::jsonb end
    ),
    'periodLabel', p_snapshot -> 'periodLabel',
    'compare', p_snapshot -> 'compare',
    'summary', case when parts.curated then 'null'::jsonb else p_snapshot -> 'summary' end,
    'highlights', case when parts.curated
      then '[]'::jsonb else coalesce(p_snapshot -> 'highlights', '[]'::jsonb) end,
    'analysis', jsonb_build_object(
      'overview', case when jsonb_typeof(parts.overview) = 'object' then
        parts.overview || jsonb_strip_nulls(jsonb_build_object(
          'totals', public.metrics_pick_keys(parts.overview -> 'totals', keys.totals),
          'previous_totals', public.metrics_pick_keys(
            nullif(parts.overview -> 'previous_totals', 'null'::jsonb), keys.totals
          ),
          'series', public.metrics_pick_keys(parts.overview -> 'series', keys.series),
          'previous_series', public.metrics_pick_keys(
            nullif(parts.overview -> 'previous_series', 'null'::jsonb), keys.series
          )
        ))
        || case when 'summary' = any (kinds.list) then '{}'::jsonb
          else '{"posts_published":0,"previous_posts_published":null}'::jsonb end
        else parts.overview end,
      'topPosts', case
        when not ('top_posts' = any (kinds.list)) then '[]'::jsonb
        else coalesce(
          (
            select jsonb_agg(x.post order by x.n)
            from (
              select t.n,
                (t.post - 'item_id' - 'content_channel_id')
                  || jsonb_build_object('from_app', o.from_app)
                  || case when parts.curated then '{"age_bucket":null}'::jsonb else '{}'::jsonb end
                  as post
              from jsonb_array_elements(parts.analysis -> 'topPosts') with ordinality as t (post, n)
              cross join lateral (
                select coalesce(
                  (t.post ->> 'from_app')::boolean,
                  t.post ->> 'content_channel_id' is not null or t.post ->> 'item_title' is not null
                ) as from_app
              ) o
              where not parts.curated
                or (o.from_app and not coalesce((t.post ->> 'measuring')::boolean, false))
              order by t.n
              limit case when parts.curated then 3 else 20 end
            ) x
          ),
          '[]'::jsonb
        )
      end,
      'formats', case when 'formats' = any (kinds.list)
        then coalesce(parts.analysis -> 'formats', '[]'::jsonb) else '[]'::jsonb end,
      'weekdays', case when 'schedule' = any (kinds.list)
        then coalesce(parts.analysis -> 'weekdays', '[]'::jsonb) else '[]'::jsonb end,
      'hours', case when 'schedule' = any (kinds.list)
        then coalesce(parts.analysis -> 'hours', '[]'::jsonb) else '[]'::jsonb end,
      'audience', case when 'audience' = any (kinds.list)
        then coalesce(parts.analysis -> 'audience', '[]'::jsonb) else '[]'::jsonb end,
      'plan', case
        when not ('plan' = any (kinds.list))
          then '{"planned":0,"published":0,"automatic":0,"published_automatically":0,"failed":0}'::jsonb
        when parts.curated
          then (parts.analysis -> 'plan')
            || '{"automatic":0,"published_automatically":0,"failed":0}'::jsonb
        else parts.analysis -> 'plan'
      end,
      'marks', case
        when not ('marks' = any (kinds.list)) then '[]'::jsonb
        when parts.curated then coalesce(
          (
            select jsonb_agg(
              jsonb_build_object(
                'kind', k.mark -> 'kind', 'label', k.mark -> 'label',
                'starts_on', k.mark -> 'starts_on', 'ends_on', k.mark -> 'ends_on'
              )
              order by k.n
            )
            from jsonb_array_elements(parts.analysis -> 'marks') with ordinality as k (mark, n)
          ),
          '[]'::jsonb
        )
        else coalesce(parts.analysis -> 'marks', '[]'::jsonb)
      end
    )
  )
  || case when p_snapshot ? 'sentences'
    then jsonb_build_object('sentences', p_snapshot -> 'sentences') else '{}'::jsonb end
  || case when p_snapshot ? 'health'
    then jsonb_build_object('health', p_snapshot -> 'health') else '{}'::jsonb end
  from kinds, parts, keys
$$;

revoke execute on function
  public.metrics_sentences_valid(jsonb),
  public.metrics_pick_keys(jsonb, text[]),
  public.metrics_snapshot_for_portal(jsonb, jsonb),
  public.metrics_report_json(public.metric_reports, boolean)
from public, anon, authenticated;

commit;
