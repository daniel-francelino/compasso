begin;

drop function public.metrics_top_posts(uuid, uuid, date, date, text, int);

create function public.metrics_top_posts(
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
        m.posted_at > now() - interval '7 days' as measuring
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
      select case
        when count(*) >= 8
          then round((percentile_cont(0.5) within group (order by p.score))::numeric, 2)
      end as value
      from posts p
      where not p.measuring and p.score is not null
    ),
    ranked as (
      select p.*, row_number() over (
        partition by p.measuring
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
          'typical', (select t.value from typical t)
        )
        order by k.measuring, k.position
      ),
      '[]'::jsonb
    )
    from ranked k
    where k.position <= p_limit
  );
end;
$$;

revoke execute on function public.metrics_top_posts(uuid, uuid, date, date, text, int, boolean)
from public, anon;
grant execute on function public.metrics_top_posts(uuid, uuid, date, date, text, int, boolean)
to authenticated;

commit;
