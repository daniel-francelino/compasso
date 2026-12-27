begin;

create or replace function public.metrics_overview(
  p_brand uuid,
  p_channel uuid,
  p_from date,
  p_to date,
  p_compare text,
  p_granularity text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz text;
  v_days int;
  v_prev_from date;
  v_prev_to date;
  v_series jsonb;
begin
  perform public.metrics_assert_read(p_brand, p_channel);
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366
    or p_compare not in ('previous', 'year', 'none') or p_granularity not in ('day', 'week', 'month') then
    raise exception 'invalid_input';
  end if;
  select b.timezone into v_tz from public.brands b where b.id = p_brand;
  v_days := p_to - p_from + 1;
  if p_compare = 'previous' then
    v_prev_to := p_from - 1;
    v_prev_from := v_prev_to - (v_days - 1);
  elsif p_compare = 'year' then
    v_prev_from := (p_from - interval '1 year')::date;
    v_prev_to := (p_to - interval '1 year')::date;
  end if;

  select coalesce(jsonb_object_agg(s.metric, s.points), '{}'::jsonb) into v_series
  from (
    select q.metric,
      jsonb_agg(jsonb_build_object('start', q.bucket, 'value', q.v) order by q.bucket) as points
    from (
      select d.metric,
        date_trunc(p_granularity, d.day)::date as bucket,
        case
          when d.metric = 'followers_total' then (array_agg(d.value order by d.day desc))[1]
          when d.metric in ('reach', 'accounts_engaged') then round(avg(d.value))
          else sum(d.value)
        end as v
      from public.channel_metric_daily d
      where d.channel_id = p_channel and d.day between p_from and p_to
      group by d.metric, date_trunc(p_granularity, d.day)::date
    ) q
    group by q.metric
  ) s;

  return jsonb_build_object(
    'timezone', v_tz,
    'from', p_from,
    'to', p_to,
    'previous_from', v_prev_from,
    'previous_to', v_prev_to,
    'granularity', p_granularity,
    'reach_basis', 'daily_average',
    'first_day', (select min(d.day) from public.channel_metric_daily d where d.channel_id = p_channel),
    'last_day', (select max(d.day) from public.channel_metric_daily d where d.channel_id = p_channel),
    'totals', public.metrics_totals(p_channel, p_from, p_to),
    'previous_totals', case
      when v_prev_from is null then null
      else public.metrics_totals(p_channel, v_prev_from, v_prev_to)
    end,
    'series', v_series,
    'previous_series', case
      when v_prev_from is null then null
      else (
        select coalesce(jsonb_object_agg(s.metric, s.points), '{}'::jsonb)
        from (
          select q.metric,
            jsonb_agg(jsonb_build_object('start', q.bucket, 'value', q.v) order by q.bucket) as points
          from (
            select d.metric,
              date_trunc(p_granularity, d.day)::date as bucket,
              case
                when d.metric = 'followers_total' then (array_agg(d.value order by d.day desc))[1]
                when d.metric in ('reach', 'accounts_engaged') then round(avg(d.value))
                else sum(d.value)
              end as v
            from public.channel_metric_daily d
            where d.channel_id = p_channel and d.day between v_prev_from and v_prev_to
            group by d.metric, date_trunc(p_granularity, d.day)::date
          ) q
          group by q.metric
        ) s
      )
    end,
    'posts_published', (
      select count(*)::int from public.channel_media_index m
      where m.channel_id = p_channel and (m.posted_at at time zone v_tz)::date between p_from and p_to
    ),
    'previous_posts_published', case
      when v_prev_from is null then null
      else (
        select count(*)::int from public.channel_media_index m
        where m.channel_id = p_channel
          and (m.posted_at at time zone v_tz)::date between v_prev_from and v_prev_to
      )
    end
  );
end;
$$;

create or replace function public.metrics_store_media(p_channel uuid, p_rows jsonb)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_brand uuid;
  v_count int;
begin
  select c.brand_id into v_brand from public.channels c where c.id = p_channel;
  if not found or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'invalid_input';
  end if;
  insert into public.channel_media_index (
    channel_id, brand_id, external_media_id, permalink, media_type, product_type, posted_at,
    caption_excerpt, content_channel_id
  )
  select p_channel, v_brand, e ->> 'external_media_id', nullif(e ->> 'permalink', ''),
    e ->> 'media_type', nullif(e ->> 'product_type', ''), (e ->> 'posted_at')::timestamptz,
    left(e ->> 'caption_excerpt', 200),
    (
      select r.id from public.content_channels r
      where r.channel_id = p_channel
        and (
          r.external_media_id = e ->> 'external_media_id'
          or (
            r.publication_status = 'published_manually'
            and substring(r.published_url from 'instagram\.com/(?:[^/?#]+/)?(?:p|reel|tv)/([A-Za-z0-9_-]+)')
              = substring(e ->> 'permalink' from 'instagram\.com/(?:[^/?#]+/)?(?:p|reel|tv)/([A-Za-z0-9_-]+)')
          )
        )
      order by (r.external_media_id = e ->> 'external_media_id') desc nulls last
      limit 1
    )
  from jsonb_array_elements(p_rows) e
  on conflict (channel_id, external_media_id) do update
  set permalink = excluded.permalink, caption_excerpt = excluded.caption_excerpt,
      content_channel_id = coalesce(public.channel_media_index.content_channel_id, excluded.content_channel_id);
  get diagnostics v_count = row_count;
  return v_count;
end;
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
    select p_snapshot -> 'analysis' as analysis
  )
  select jsonb_build_object(
    'version', p_snapshot -> 'version',
    'generatedAt', p_snapshot -> 'generatedAt',
    'account', jsonb_build_object(
      'username', p_snapshot #> '{account,username}',
      'followers', p_snapshot #> '{account,followers}'
    ),
    'periodLabel', p_snapshot -> 'periodLabel',
    'compare', p_snapshot -> 'compare',
    'summary', p_snapshot -> 'summary',
    'highlights', coalesce(p_snapshot -> 'highlights', '[]'::jsonb),
    'analysis', jsonb_build_object(
      'overview', parts.analysis -> 'overview',
      'topPosts', case
        when 'top_posts' = any (kinds.list) then coalesce(
          (
            select jsonb_agg(
              (post - 'item_id' - 'content_channel_id') || jsonb_build_object(
                'from_app',
                coalesce(
                  (post ->> 'from_app')::boolean,
                  post ->> 'content_channel_id' is not null or post ->> 'item_title' is not null
                )
              )
              order by n
            )
            from jsonb_array_elements(parts.analysis -> 'topPosts') with ordinality as t (post, n)
          ),
          '[]'::jsonb
        )
        else '[]'::jsonb
      end,
      'formats', case when 'formats' = any (kinds.list)
        then coalesce(parts.analysis -> 'formats', '[]'::jsonb) else '[]'::jsonb end,
      'weekdays', case when 'schedule' = any (kinds.list)
        then coalesce(parts.analysis -> 'weekdays', '[]'::jsonb) else '[]'::jsonb end,
      'hours', case when 'schedule' = any (kinds.list)
        then coalesce(parts.analysis -> 'hours', '[]'::jsonb) else '[]'::jsonb end,
      'audience', case when 'audience' = any (kinds.list)
        then coalesce(parts.analysis -> 'audience', '[]'::jsonb) else '[]'::jsonb end,
      'plan', case when 'plan' = any (kinds.list)
        then parts.analysis -> 'plan'
        else '{"planned":0,"published":0,"automatic":0,"published_automatically":0,"failed":0}'::jsonb
      end,
      'marks', case when 'marks' = any (kinds.list)
        then coalesce(parts.analysis -> 'marks', '[]'::jsonb) else '[]'::jsonb end
    )
  )
  from kinds, parts
$$;

commit;
