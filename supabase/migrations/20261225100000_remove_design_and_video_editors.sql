begin;

do $$
declare
  v_fn regprocedure;
begin
  for v_fn in
    select p.oid::regprocedure
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and (p.proname like 'design\_%' or p.proname like 'video\_%')
  loop
    execute format('drop function if exists %s cascade', v_fn);
  end loop;
end;
$$;

drop table public.design_import_metadata;
drop table public.design_exports;
drop table public.design_versions;
drop table public.designs;
drop table public.video_exports;
drop table public.video_project_versions;
drop table public.video_projects;

delete from public.media_usages where usage_type in ('design_version', 'video_project_version');

alter table public.media_usages drop constraint media_usages_usage_type_check;
alter table public.media_usages add constraint media_usages_usage_type_check check (usage_type in (
  'content_revision', 'site_page_revision', 'case_study', 'brand_identity', 'publication_evidence',
  'profile_avatar'
));

update public.media_assets set trashed_at = coalesce(trashed_at, now()) where hidden;

drop function public.media_request_upload(text, uuid, text, bigint, text, text, uuid, boolean);

create or replace function public.media_request_upload(
  p_scope text,
  p_brand uuid,
  p_filename text,
  p_size bigint,
  p_mime text,
  p_idempotency_key text,
  p_asset uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := public.current_organization_id();
  v_actor uuid := auth.uid();
  v_asset public.media_assets;
  v_scope text := p_scope;
  v_brand uuid := p_brand;
  v_owner uuid;
  v_kind text;
  v_limit_mb int;
  v_quota_mb int;
  v_name text;
  v_base text;
  v_ext text;
  v_n int := 0;
  v_version_no int := 1;
  v_key text := gen_random_uuid()::text;
  v_thumb text;
  v_display text;
  v_version uuid;
  v_session uuid;
  v_existing public.media_upload_sessions;
  v_existing_version public.media_versions;
begin
  if p_scope is distinct from 'profile' or p_asset is not null then
    perform public.assert_action('media.upload');
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) < 8 then
    raise exception 'invalid_input';
  end if;

  select * into v_existing from public.media_upload_sessions s
  where s.author_id = v_actor and s.idempotency_key = p_idempotency_key;
  if found then
    select * into v_existing_version from public.media_versions v where v.id = v_existing.version_id;
    if v_existing.status <> 'open' then
      raise exception 'invalid_input';
    end if;
    return jsonb_build_object(
      'session_id', v_existing.id, 'asset_id', v_existing_version.asset_id,
      'version_id', v_existing_version.id, 'storage_key', v_existing_version.storage_key,
      'thumb_key', v_existing_version.thumb_key, 'display_key', v_existing_version.display_key,
      'kind', case when p_mime like 'image/%' then 'image' when p_mime like 'video/%' then 'video' else 'document' end
    );
  end if;

  if p_asset is not null then
    perform public.assert_action('media.update');
    v_asset := public.media_assert_asset_access(p_asset);
    v_scope := v_asset.scope;
    v_brand := v_asset.brand_id;
  elsif v_scope = 'brand' then
    perform public.assert_brand_access(v_brand);
    if exists (select 1 from public.brands b where b.id = v_brand and b.archived_at is not null) then
      raise exception 'invalid_input';
    end if;
  elsif v_scope = 'site' then
    perform public.assert_action('site.view');
    v_brand := null;
  elsif v_scope = 'profile' then
    if not exists (select 1 from public.profiles p where p.id = v_actor and p.status = 'approved') then
      raise exception 'denied';
    end if;
    v_brand := null;
    v_owner := v_actor;
  else
    raise exception 'invalid_input';
  end if;

  v_kind := case p_mime
    when 'image/jpeg' then 'image'
    when 'image/png' then 'image'
    when 'image/webp' then 'image'
    when 'video/mp4' then 'video'
    when 'video/x-m4v' then 'video'
    when 'video/quicktime' then 'video'
    when 'video/3gpp' then 'video'
    when 'video/3gpp2' then 'video'
    when 'video/webm' then 'video'
    when 'video/x-matroska' then 'video'
    when 'video/x-msvideo' then 'video'
    when 'application/pdf' then 'document'
    else null
  end;
  if v_kind is null then
    raise exception 'upload_type_not_allowed';
  end if;
  if p_size is null or p_size <= 0 then
    raise exception 'invalid_input';
  end if;
  if v_scope = 'profile' and v_kind <> 'image' then
    raise exception 'upload_type_not_allowed';
  end if;
  if v_scope = 'profile' and p_size > 5242880 then
    raise exception 'upload_too_large';
  end if;

  v_limit_mb := case v_kind
    when 'image' then public.media_policy_mb('maxImageMb', 25)
    when 'video' then public.media_policy_mb('maxVideoMb', 100)
    else public.media_policy_mb('maxDocumentMb', 50)
  end;
  if p_size > v_limit_mb::bigint * 1048576 then
    raise exception 'upload_too_large';
  end if;

  v_quota_mb := public.media_policy_mb('quotaMb', 10240);
  if v_scope <> 'profile' then
    if public.media_storage_used() + p_size + 4194304 > v_quota_mb::bigint * 1048576 then
      raise exception 'quota_exceeded';
    end if;
  end if;

  if p_asset is null then
    v_base := regexp_replace(left(btrim(regexp_replace(coalesce(p_filename, ''), '[\\/\r\n]', '_', 'g')), 190), '^\.+', '');
    if v_base = '' then
      v_base := 'arquivo';
    end if;
    v_ext := coalesce(substring(v_base from '\.[A-Za-z0-9]{1,8}$'), '');
    v_base := left(v_base, char_length(v_base) - char_length(v_ext));
    v_name := v_base || v_ext;
    while exists (
      select 1 from public.media_assets a
      where a.organization_id = v_org and a.scope = v_scope
        and a.brand_id is not distinct from v_brand
        and a.owner_id is not distinct from v_owner
        and a.trashed_at is null and lower(a.display_name) = lower(v_name)
    ) loop
      v_n := v_n + 1;
      v_name := v_base || ' (' || v_n || ')' || v_ext;
    end loop;

    insert into public.media_assets (organization_id, scope, brand_id, owner_id, display_name, created_by)
    values (v_org, v_scope, v_brand, v_owner, v_name, v_actor)
    returning * into v_asset;
  else
    select coalesce(max(v.version_no), 0) + 1 into v_version_no
    from public.media_versions v where v.asset_id = v_asset.id;
  end if;

  v_thumb := case when v_kind in ('image', 'video') then v_key || '-thumb' end;
  v_display := case when v_kind = 'image' then v_key || '-display' end;

  insert into public.media_versions (
    asset_id, version_no, storage_key, thumb_key, display_key, original_filename, mime_type,
    size_bytes, uploaded_by
  )
  values (
    v_asset.id, v_version_no, v_key, v_thumb, v_display, left(coalesce(p_filename, 'arquivo'), 200),
    p_mime, p_size, v_actor
  )
  returning id into v_version;

  insert into public.media_upload_sessions (
    version_id, author_id, purpose, reserved_bytes, idempotency_key, expires_at
  )
  values (
    v_version, v_actor, case when p_asset is null then 'new_asset' else 'new_version' end,
    p_size + 4194304, p_idempotency_key, now() + interval '24 hours'
  )
  returning id into v_session;

  return jsonb_build_object(
    'session_id', v_session, 'asset_id', v_asset.id, 'version_id', v_version,
    'storage_key', v_key, 'thumb_key', v_thumb, 'display_key', v_display, 'kind', v_kind
  );
end;
$$;

revoke execute on function
  public.media_request_upload(text, uuid, text, bigint, text, text, uuid)
from public, anon;
grant execute on function
  public.media_request_upload(text, uuid, text, bigint, text, text, uuid)
to authenticated;

create or replace function public.media_set_trashed(p_asset uuid, p_trashed boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version int;
begin
  perform public.assert_action('media.delete');
  perform public.media_assert_asset_access(p_asset);
  update public.media_assets
  set trashed_at = case when p_trashed then now() else null end, version = version + 1
  where id = p_asset
  returning version into v_version;
  return jsonb_build_object('id', p_asset, 'version', v_version);
end;
$$;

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
  cross join lateral unnest(array[v.storage_key, v.thumb_key, v.display_key]) as k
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

drop function public.media_hidden_in_draft(uuid);

alter table public.media_assets drop column hidden;

delete from public.role_actions where action_key like 'design.%' or action_key like 'video.%';
delete from public.actions where key like 'design.%' or key like 'video.%';

create or replace function public.audit_write(
  p_org uuid,
  p_brand uuid,
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_metadata jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_catalog constant text[] := array[
    'invitation.created',
    'invitation.revoked',
    'invitation.accepted',
    'client.created',
    'client.updated',
    'client.owner_changed',
    'client.archived',
    'client.reactivated',
    'client.deleted',
    'contact.created',
    'contact.updated',
    'contact.deleted',
    'brand.created',
    'brand.updated',
    'brand.timezone_changed',
    'brand.archived',
    'brand.reactivated',
    'brand.deleted',
    'brand.member_added',
    'brand.member_revoked',
    'brand.member_can_decide_changed',
    'channel.created',
    'channel.updated',
    'channel.archived',
    'channel.reactivated',
    'channel.deleted',
    'content.created',
    'content.updated',
    'content.submitted',
    'content.reopened',
    'content.cancelled',
    'content.published',
    'content.deleted',
    'content_channel.added',
    'content_channel.removed',
    'content_channel.rescheduled',
    'content_channel.published_manually',
    'content_channel.cancelled',
    'calendar_note.created',
    'calendar_note.updated',
    'calendar_note.archived',
    'calendar_note.converted',
    'variant.created',
    'variant.updated',
    'variant.submitted',
    'variant.reopened',
    'variant.rescheduled',
    'variant.cancelled',
    'variant.published_manually',
    'comment.created',
    'comment.deleted',
    'comment.edited',
    'approval.requested',
    'approval.decided',
    'approval.superseded',
    'approval.approved_by_team',
    'approval.cancelled',
    'approval.approver_reassigned',
    'approval.reminder_sent',
    'media.published',
    'media.unpublished',
    'media.deleted_permanently',
    'media.version_replaced',
    'media.share_created',
    'media.share_revoked',
    'site.page_published',
    'site.page_unpublished',
    'site.rolled_back',
    'site.case_study_authorized',
    'site.case_study_withdrawn',
    'site.settings_changed',
    'settings.policy_changed',
    'content_type.saved',
    'content_type.archived',
    'organization.updated',
    'channel.connected',
    'channel.disconnected',
    'channel.connection_lost',
    'content_channel.published_auto',
    'content_channel.publish_failed',
    'content_channel.publish_mode_changed',
    'content_channel.publish_requested',
    'metric_mark.created',
    'metric_mark.updated',
    'metric_mark.deleted',
    'metrics_report.published',
    'metrics_report.withdrawn',
    'feedback.answered',
    'feedback.declined',
    'audit.exported'
  ];
  v_actor uuid := auth.uid();
  v_kind text;
  v_request text;
begin
  if not (p_action = any (v_catalog)) then
    raise exception 'invalid_input';
  end if;

  if v_actor is null then
    v_kind := 'system';
  else
    select p.kind into v_kind from public.profiles p where p.id = v_actor;
    v_kind := coalesce(v_kind, 'internal');
  end if;

  begin
    v_request := (current_setting('request.headers', true)::jsonb) ->> 'x-request-id';
  exception when others then
    v_request := null;
  end;

  insert into public.audit_events (
    organization_id, brand_id, actor_id, actor_kind, action, entity_type, entity_id, metadata,
    request_id
  )
  values (
    p_org, p_brand, v_actor, v_kind, p_action, p_entity_type, p_entity_id,
    coalesce(p_metadata, '{}'::jsonb), v_request
  );
end;
$$;

commit;
