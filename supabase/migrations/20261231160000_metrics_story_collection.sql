begin;

alter table public.channel_metric_daily drop constraint channel_metric_daily_metric_check;
alter table public.channel_metric_daily add constraint channel_metric_daily_metric_check
  check (metric in (
    'followers_total', 'follows', 'unfollows', 'reach', 'views', 'profile_views',
    'accounts_engaged', 'interactions', 'likes', 'comments', 'saves', 'shares', 'profile_link_taps',
    'replies', 'navigation'
  ));

create or replace function public.metrics_media_due(p_channel uuid, p_limit int)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'external_media_id', d.external_media_id, 'bucket', d.bucket,
        'media_type', d.media_type, 'product_type', d.product_type
      )
      order by d.posted_at desc
    ),
    '[]'::jsonb
  )
  from (
    select m.external_media_id, m.media_type, m.product_type, m.posted_at, b.bucket
    from public.channel_media_index m
    cross join lateral (
      select a.bucket
      from (
        values ('h1', interval '1 hour'), ('h24', interval '24 hours'), ('d7', interval '7 days'),
          ('d30', interval '30 days')
      ) as a (bucket, age)
      where m.posted_at <= now() - a.age
      order by a.age desc
      limit 1
    ) b
    where m.channel_id = p_channel
      and m.product_type is distinct from 'STORY'
      and m.posted_at > now() - interval '90 days'
      and not exists (
        select 1 from public.content_channel_metrics c
        where c.media_index_id = m.id and c.age_bucket = b.bucket
      )
    order by m.posted_at desc
    limit greatest(p_limit, 1)
  ) d
$$;

create or replace function public.metrics_store_post(
  p_channel uuid,
  p_external text,
  p_bucket text,
  p_metrics jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_media public.channel_media_index;
begin
  select * into v_media from public.channel_media_index m
  where m.channel_id = p_channel and m.external_media_id = p_external;
  if not found or jsonb_typeof(p_metrics) <> 'object' then
    raise exception 'not_found';
  end if;
  insert into public.content_channel_metrics as k (media_index_id, brand_id, age_bucket, metrics)
  values (v_media.id, v_media.brand_id, p_bucket, p_metrics)
  on conflict (media_index_id, age_bucket) do update
  set metrics = k.metrics || excluded.metrics, captured_at = now()
  where k.age_bucket = 'story_final' and excluded.metrics <> '{}'::jsonb;
end;
$$;

create or replace function public.metrics_top_posts(
  p_brand uuid,
  p_channel uuid,
  p_from date,
  p_to date,
  p_by text,
  p_limit int,
  p_app_only boolean default false
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz text;
begin
  perform public.metrics_assert_read(p_brand, p_channel);
  if p_by not in ('reach', 'interactions', 'saves', 'shares', 'views', 'likes', 'comments')
    or p_limit is null or p_limit not between 1 and 20 or p_from is null or p_to is null then
    raise exception 'invalid_input';
  end if;
  select b.timezone into v_tz from public.brands b where b.id = p_brand;
  return (
    with posts as (
      select
        m.external_media_id, m.permalink, m.media_type, m.product_type, m.posted_at,
        m.caption_excerpt, m.content_channel_id, r.content_item_id, i.title,
        l.metrics, l.age_bucket,
        (l.metrics ->> p_by)::numeric as score,
        coalesce(m.product_type, '') = 'STORY' as story,
        m.posted_at > now() - case
          when m.product_type = 'STORY' then interval '24 hours' else interval '7 days'
        end as measuring
      from public.channel_media_index m
      left join lateral (
        select c.metrics, c.age_bucket
        from public.content_channel_metrics c
        where c.media_index_id = m.id and c.metrics ? p_by
        order by c.captured_at desc
        limit 1
      ) l on true
      left join public.content_channels r on r.id = m.content_channel_id
      left join public.content_items i on i.id = r.content_item_id
      where m.channel_id = p_channel
        and (m.posted_at at time zone v_tz)::date between p_from and p_to
    ),
    typical as (
      select p.story,
        case
          when count(*) >= 8
            then round((percentile_cont(0.5) within group (order by p.score))::numeric, 2)
        end as value
      from posts p
      where not p.measuring and p.score is not null
      group by p.story
    ),
    ranked as (
      select p.*, row_number() over (
        partition by p.story, p.measuring
        order by case when p.measuring then null else p.score end desc nulls last, p.posted_at desc
      ) as position
      from posts p
      where (p.measuring or p.score is not null)
        and (not p_app_only or p.content_channel_id is not null)
    )
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'external_media_id', k.external_media_id,
          'permalink', k.permalink,
          'media_type', k.media_type,
          'product_type', k.product_type,
          'posted_at', k.posted_at,
          'caption_excerpt', k.caption_excerpt,
          'metrics', coalesce(k.metrics, '{}'::jsonb),
          'age_bucket', k.age_bucket,
          'content_channel_id', k.content_channel_id,
          'item_id', k.content_item_id,
          'item_title', k.title,
          'from_app', k.content_channel_id is not null,
          'measuring', k.measuring,
          'typical', (select t.value from typical t where t.story = k.story)
        )
        order by k.measuring, k.story, k.position
      ),
      '[]'::jsonb
    )
    from ranked k
    where k.position <= p_limit
  );
end;
$$;

create or replace function public.metrics_breakdown(
  p_brand uuid,
  p_channel uuid,
  p_from date,
  p_to date,
  p_dimension text,
  p_by text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz text;
begin
  perform public.metrics_assert_read(p_brand, p_channel);
  if p_dimension not in ('format', 'weekday', 'hour')
    or p_by not in ('reach', 'interactions', 'saves', 'shares', 'views', 'likes', 'comments')
    or p_from is null or p_to is null then
    raise exception 'invalid_input';
  end if;
  select b.timezone into v_tz from public.brands b where b.id = p_brand;
  return coalesce(
    (
      select jsonb_agg(
        jsonb_build_object(
          'key', g.key, 'posts', g.posts, 'average', round(g.average, 2), 'total', g.total,
          'median', round(g.median::numeric, 2)
        )
        order by g.key
      )
      from (
        select
          case p_dimension
            when 'format' then
              case when m.product_type in ('REELS', 'STORY') then m.product_type else m.media_type end
            when 'weekday' then extract(isodow from (m.posted_at at time zone v_tz))::int::text
            else extract(hour from (m.posted_at at time zone v_tz))::int::text
          end as key,
          count(*)::int as posts,
          avg((l.metrics ->> p_by)::numeric) as average,
          sum((l.metrics ->> p_by)::numeric) as total,
          percentile_cont(0.5) within group (order by (l.metrics ->> p_by)::numeric) as median
        from public.channel_media_index m
        join lateral (
          select c.metrics from public.content_channel_metrics c
          where c.media_index_id = m.id and c.metrics ? p_by
          order by c.captured_at desc limit 1
        ) l on true
        where m.channel_id = p_channel
          and m.posted_at <= now() - case
            when m.product_type = 'STORY' then interval '24 hours' else interval '7 days'
          end
          and (p_dimension = 'format' or m.product_type is distinct from 'STORY')
          and (m.posted_at at time zone v_tz)::date between p_from and p_to
        group by 1
      ) g
    ),
    '[]'::jsonb
  );
end;
$$;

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
      where m.channel_id = p_channel and m.product_type is distinct from 'STORY'
        and (m.posted_at at time zone v_tz)::date between p_from and p_to
    ),
    'previous_posts_published', case
      when v_prev_from is null then null
      else (
        select count(*)::int from public.channel_media_index m
        where m.channel_id = p_channel and m.product_type is distinct from 'STORY'
          and (m.posted_at at time zone v_tz)::date between v_prev_from and v_prev_to
      )
    end
  );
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
                row_number() over (
                  partition by coalesce(t.post ->> 'product_type', '') = 'STORY' order by t.n
                ) as position,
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
            ) x
            where x.position <= case when parts.curated then 3 else 20 end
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

commit;
