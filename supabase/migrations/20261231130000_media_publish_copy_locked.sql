begin;

alter table public.media_versions add column publish_confirmed_at timestamptz;

update public.media_versions
set derivative_bytes = greatest(derivative_bytes - publish_bytes, 0), publish_bytes = 0,
    publish_key = null
where publish_bytes > 0;

drop function public.media_publish_copy_confirm(uuid, int);

create function public.media_publish_copy_confirm(p_version uuid, p_key text, p_bytes int)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version public.media_versions;
begin
  select * into v_version from public.media_versions v where v.id = p_version for update;
  if not found then
    raise exception 'not_found';
  end if;
  if v_version.publish_bytes > 0 then
    return false;
  end if;
  if v_version.publish_key is null or v_version.original_purged_at is not null
    or v_version.purge_requested_at is not null then
    raise exception 'media_not_available';
  end if;
  if p_key is null or not starts_with(p_key, v_version.storage_key || '-publish-')
    or p_bytes is null or p_bytes <= 0 or p_bytes > 8388608 then
    raise exception 'upload_content_mismatch';
  end if;
  update public.media_versions
  set publish_key = p_key, publish_bytes = p_bytes, publish_confirmed_at = now(),
      derivative_bytes = derivative_bytes + p_bytes
  where id = p_version;
  return true;
end;
$$;

revoke execute on function public.media_publish_copy_confirm(uuid, text, int)
from public, anon, authenticated;
grant execute on function public.media_publish_copy_confirm(uuid, text, int) to service_role;

create or replace function public.publish_payload(p_row uuid, p_attempt uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'row_id', r.id,
    'brand_id', r.brand_id,
    'channel_id', r.channel_id,
    'item_id', r.content_item_id,
    'format', r.format,
    'planned_at', r.planned_at,
    'caption', coalesce(
      s.entry -> 'caption' ->> 'text', rev.snapshot -> 'caption' ->> 'text', ''
    ),
    'external_account_id', k.external_account_id,
    'attempt', jsonb_build_object(
      'id', a.id, 'no', a.attempt_no, 'status', a.status, 'container_id', a.container_id,
      'created_at', a.created_at, 'child_container_ids', a.child_container_ids
    ),
    'media', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'media_version_id', m.media_version_id,
            'position', m.position,
            'mime_type', v.mime_type,
            'storage_key', v.storage_key,
            'size_bytes', v.size_bytes,
            'width', v.width,
            'height', v.height,
            'duration_ms', v.duration_ms,
            'publish_key', case when v.publish_confirmed_at <= rev.created_at then v.publish_key end,
            'publish_bytes',
              case when v.publish_confirmed_at <= rev.created_at then v.publish_bytes else 0 end,
            'available', v.status = 'available' and v.original_purged_at is null
          )
          order by m.position
        )
        from public.content_revision_media m
        join public.media_versions v on v.id = m.media_version_id
        where m.revision_id = i.approved_revision_id
      ),
      '[]'::jsonb
    )
  )
  from public.content_channels r
  join public.content_items i on i.id = r.content_item_id
  join public.content_revisions rev on rev.id = i.approved_revision_id
  join public.channel_connections k on k.channel_id = r.channel_id
  join public.publish_attempts a on a.id = p_attempt
  left join lateral (
    select e as entry
    from jsonb_array_elements(rev.snapshot -> 'channels') e
    where e ->> 'row_id' = r.id::text
    limit 1
  ) s on true
  where r.id = p_row
$$;

create or replace function public.portal_media_urls(p_revision uuid, p_version_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_brand uuid;
begin
  if not public.has_action('portal.view') then
    raise exception 'denied';
  end if;
  select r.brand_id into v_brand from public.content_revisions r
  where r.id = p_revision and exists (select 1 from public.approval_requests q where q.revision_id = r.id);
  if v_brand is null or not public.is_external_brand_member(v_brand) then
    raise exception 'not_found';
  end if;
  if p_version_ids is null or cardinality(p_version_ids) = 0 or cardinality(p_version_ids) > 20 then
    raise exception 'invalid_input';
  end if;
  if exists (
    select 1 from unnest(p_version_ids) id
    where not exists (
      select 1 from public.content_revision_media m
      where m.revision_id = p_revision and m.media_version_id = id
    )
  ) then
    raise exception 'denied';
  end if;
  return coalesce(
    (
      select jsonb_agg(
        jsonb_build_object(
          'version_id', mv.id,
          'storage_key', case when mv.original_purged_at is null then mv.storage_key end,
          'thumb_key', mv.thumb_key,
          'display_key',
            coalesce(case when mv.publish_bytes > 0 then mv.publish_key end, mv.display_key),
          'mime_type', mv.mime_type, 'name', mv.original_filename
        )
      )
      from public.media_versions mv
      where mv.id = any (p_version_ids)
    ),
    '[]'::jsonb
  );
end;
$$;

commit;
