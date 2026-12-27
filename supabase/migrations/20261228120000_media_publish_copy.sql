begin;

alter table public.media_versions
  add column publish_key text,
  add column publish_bytes int not null default 0 check (publish_bytes >= 0);

create function public.media_publish_copy_request(p_version uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version public.media_versions;
begin
  perform public.assert_action('media.upload');
  select * into v_version from public.media_versions v where v.id = p_version for update;
  if not found then
    raise exception 'not_found';
  end if;
  perform public.media_assert_asset_access(v_version.asset_id);
  if v_version.status <> 'available' or v_version.original_purged_at is not null
    or v_version.purge_requested_at is not null
    or v_version.mime_type not in ('image/jpeg', 'image/png', 'image/webp') then
    raise exception 'media_not_available';
  end if;
  if v_version.publish_bytes = 0 then
    update public.media_versions set publish_key = storage_key || '-publish' where id = p_version
    returning * into v_version;
  end if;
  return jsonb_build_object(
    'ready', v_version.publish_bytes > 0,
    'storage_key', v_version.storage_key,
    'publish_key', v_version.publish_key
  );
end;
$$;

create function public.media_publish_copy_confirm(p_version uuid, p_bytes int)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version public.media_versions;
begin
  perform public.assert_action('media.upload');
  select * into v_version from public.media_versions v where v.id = p_version for update;
  if not found then
    raise exception 'not_found';
  end if;
  perform public.media_assert_asset_access(v_version.asset_id);
  if v_version.publish_bytes > 0 then
    return;
  end if;
  if v_version.publish_key is null or v_version.original_purged_at is not null
    or v_version.purge_requested_at is not null then
    raise exception 'media_not_available';
  end if;
  if p_bytes is null or p_bytes <= 0 or p_bytes > 8388608 then
    raise exception 'upload_content_mismatch';
  end if;
  update public.media_versions
  set publish_bytes = p_bytes, derivative_bytes = derivative_bytes + p_bytes
  where id = p_version;
end;
$$;

revoke execute on function
  public.media_publish_copy_request(uuid),
  public.media_publish_copy_confirm(uuid, int)
from public, anon;
grant execute on function
  public.media_publish_copy_request(uuid),
  public.media_publish_copy_confirm(uuid, int)
to authenticated;

create or replace function public.media_delete_permanently(p_asset uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_asset public.media_assets;
  v_keys jsonb;
  v_versions int;
begin
  perform public.assert_action('media.delete');
  v_asset := public.media_assert_asset_access(p_asset);
  if v_asset.trashed_at is null then
    raise exception 'invalid_input';
  end if;
  if exists (
    select 1 from public.media_versions v
    where v.asset_id = p_asset and (public.media_version_in_use(v.id) or v.public_published_at is not null)
  ) then
    raise exception 'media_in_use';
  end if;

  select to_jsonb(coalesce(array_agg(k), '{}')), count(distinct v.id)
  into v_keys, v_versions
  from public.media_versions v
  cross join lateral unnest(array[v.storage_key, v.thumb_key, v.display_key, v.publish_key]) as k
  where v.asset_id = p_asset and k is not null;

  begin
    update public.media_assets set current_version_id = null where id = p_asset;
    delete from public.media_upload_sessions s where s.version_id in (
      select v.id from public.media_versions v where v.asset_id = p_asset
    );
    delete from public.media_versions where asset_id = p_asset;
    delete from public.media_assets where id = p_asset;
  exception when foreign_key_violation then
    raise exception 'media_in_use';
  end;

  perform public.audit_write(v_asset.organization_id, v_asset.brand_id, 'media.deleted_permanently',
    'media_asset', p_asset, jsonb_build_object('versions', v_versions));
  return jsonb_build_object('keys', v_keys);
end;
$$;

create or replace function public.media_storage_keys()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_action('media.delete');
  return coalesce(
    (select jsonb_agg(jsonb_build_object('key', k.key, 'status', v.status))
     from public.media_versions v
     cross join lateral unnest(array[
       case when v.original_purged_at is null then v.storage_key end, v.thumb_key, v.display_key, v.publish_key
     ]) as k(key)
     where k.key is not null),
    '[]'::jsonb
  );
end;
$$;

create or replace function public.media_purge_pending()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'keys', p.keys)), '[]'::jsonb)
  from (
    select v.id,
      array_remove(array[
        v.storage_key,
        case when v.purge_keep_preview then null else v.thumb_key end,
        case when v.purge_keep_preview then null else v.display_key end,
        v.publish_key
      ], null) as keys
    from public.media_versions v
    where v.purge_requested_at is not null and v.original_purged_at is null
    order by v.purge_requested_at
    limit 200
  ) p
$$;

create or replace function public.media_purge_confirm(p_ids uuid[])
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  update public.media_versions v
  set original_purged_at = now(),
      purge_requested_at = null,
      thumb_key = case when v.purge_keep_preview then v.thumb_key else null end,
      display_key = case when v.purge_keep_preview then v.display_key else null end,
      derivative_bytes = case
        when v.purge_keep_preview then greatest(v.derivative_bytes - v.publish_bytes, 0)
        else 0
      end,
      publish_key = null,
      publish_bytes = 0
  where v.id = any (p_ids) and v.purge_requested_at is not null and v.original_purged_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

commit;
