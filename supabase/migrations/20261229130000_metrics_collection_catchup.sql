begin;

alter table public.channel_connections add column last_metrics_error text
  check (last_metrics_error is null or char_length(last_metrics_error) <= 300);

create or replace function public.channel_connection_json(c public.channel_connections)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'channel_id', c.channel_id,
    'brand_id', c.brand_id,
    'provider', c.provider,
    'username', c.username,
    'display_name', c.display_name,
    'account_type', c.account_type,
    'followers_count', c.followers_count,
    'status', c.status,
    'scopes', to_jsonb(c.scopes),
    'token_expires_at', c.token_expires_at,
    'auto_publish_default', c.auto_publish_default,
    'collect_metrics', c.collect_metrics,
    'connected_at', c.connected_at,
    'last_refreshed_at', c.last_refreshed_at,
    'last_error_code', c.last_error_code,
    'last_metrics_at', c.last_metrics_at,
    'last_metrics_error', c.last_metrics_error,
    'version', c.version
  )
$$;

create or replace function public.metrics_top_posts(
  p_brand uuid,
  p_channel uuid,
  p_from date,
  p_to date,
  p_by text,
  p_limit int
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
  return coalesce(
    (
      select jsonb_agg(x.obj order by x.score desc nulls last, x.posted_at desc)
      from (
        select
          coalesce((l.metrics ->> p_by)::numeric, 0) as score,
          m.posted_at,
          jsonb_build_object(
            'external_media_id', m.external_media_id,
            'permalink', m.permalink,
            'media_type', m.media_type,
            'product_type', m.product_type,
            'posted_at', m.posted_at,
            'caption_excerpt', m.caption_excerpt,
            'metrics', coalesce(l.metrics, '{}'::jsonb),
            'age_bucket', l.age_bucket,
            'content_channel_id', m.content_channel_id,
            'item_id', r.content_item_id,
            'item_title', i.title
          ) as obj
        from public.channel_media_index m
        left join lateral (
          select c.metrics, c.age_bucket
          from public.content_channel_metrics c
          where c.media_index_id = m.id and c.metrics <> '{}'::jsonb
          order by c.captured_at desc
          limit 1
        ) l on true
        left join public.content_channels r on r.id = m.content_channel_id
        left join public.content_items i on i.id = r.content_item_id
        where m.channel_id = p_channel
          and (m.posted_at at time zone v_tz)::date between p_from and p_to
        order by coalesce((l.metrics ->> p_by)::numeric, 0) desc, m.posted_at desc
        limit p_limit
      ) x
    ),
    '[]'::jsonb
  );
end;
$$;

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
      and m.posted_at > now() - interval '90 days'
      and not exists (
        select 1 from public.content_channel_metrics c
        where c.media_index_id = m.id and c.age_bucket = b.bucket
      )
    order by m.posted_at desc
    limit greatest(p_limit, 1)
  ) d
$$;

drop function public.metrics_collection_attempted(uuid);

create function public.metrics_collection_attempted(p_channel uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.channel_connections
  set last_metrics_attempt_at = now()
  where channel_id = p_channel
    and (last_metrics_attempt_at is null or last_metrics_attempt_at <= now() - interval '10 minutes');
  return found;
end;
$$;

create function public.metrics_collection_note(p_channel uuid, p_error text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.channel_connections
  set last_metrics_error = left(p_error, 300)
  where channel_id = p_channel
$$;

revoke execute on function
  public.metrics_collection_attempted(uuid),
  public.metrics_collection_note(uuid, text)
from public, anon, authenticated;

commit;
