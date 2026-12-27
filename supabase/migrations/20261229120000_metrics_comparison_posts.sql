begin;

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
          and m.posted_at <= now() - interval '7 days'
          and (m.posted_at at time zone v_tz)::date between p_from and p_to
        group by 1
      ) g
    ),
    '[]'::jsonb
  );
end;
$$;

commit;
