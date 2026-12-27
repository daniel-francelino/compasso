begin;

alter table public.publish_attempts add column child_container_ids text[];

create function public.publish_attempt_children(p_attempt uuid, p_children text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(cardinality(p_children), 0) not between 2 and 20 then
    raise exception 'invalid_input';
  end if;
  update public.publish_attempts
  set child_container_ids = p_children
  where id = p_attempt and status = 'claimed' and container_id is null;
  if not found then
    raise exception 'not_found';
  end if;
end;
$$;

revoke execute on function public.publish_attempt_children(uuid, text[])
from public, anon, authenticated;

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
            'publish_key', v.publish_key,
            'publish_bytes', v.publish_bytes,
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

commit;
