begin;

create or replace function public.content_publish_info(p_item uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_brand uuid;
begin
  perform public.assert_action('content.view');
  select i.brand_id into v_brand from public.content_items i where i.id = p_item;
  if not found then
    raise exception 'not_found';
  end if;
  perform public.assert_brand_access(v_brand);
  return coalesce(
    (
      select jsonb_agg(
        jsonb_build_object(
          'row_id', r.id,
          'channel_id', r.channel_id,
          'version', r.version,
          'publication_status', r.publication_status,
          'planned_at', r.planned_at,
          'planned_timezone', r.planned_timezone,
          'published_url', r.published_url,
          'publish_mode', r.publish_mode,
          'auto_publish_state', r.auto_publish_state,
          'published_via', r.published_via,
          'external_media_id', r.external_media_id,
          'attempt_count', r.attempt_count,
          'last_error_code', r.last_error_code,
          'connected', exists (
            select 1 from public.channel_connections k
            where k.channel_id = r.channel_id and k.status in ('active', 'expiring')
          ),
          'has_connection', exists (
            select 1 from public.channel_connections k where k.channel_id = r.channel_id
          ),
          'last_attempt_at', (
            select max(a.updated_at) from public.publish_attempts a where a.channel_row_id = r.id
          )
        )
        order by r.position, r.created_at
      )
      from public.content_channels r
      where r.content_item_id = p_item and r.publication_status <> 'cancelled'
    ),
    '[]'::jsonb
  );
end;
$$;

commit;
