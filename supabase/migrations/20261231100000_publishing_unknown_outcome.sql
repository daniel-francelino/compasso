begin;

create or replace function public.content_channels_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.brand_id <> old.brand_id or new.content_item_id <> old.content_item_id then
    raise exception 'invalid_input';
  end if;
  if old.auto_publish_state = 'publishing'
    and coalesce(current_setting('compasso.publish_job', true), '') <> 'on'
    and (
      new.planned_at is distinct from old.planned_at
      or new.publication_status is distinct from old.publication_status
      or new.publish_mode is distinct from old.publish_mode
    ) then
    raise exception 'publish_in_progress';
  end if;
  if new.publication_status = 'published_manually' and old.publication_status <> 'published_manually'
    and new.published_via is null then
    new.auto_publish_state := null;
  end if;
  if new.planned_at is distinct from old.planned_at then
    new.publish_retry_at := null;
  end if;
  if new.planned_at is distinct from old.planned_at and old.auto_publish_state = 'failed' then
    new.auto_publish_state := null;
    new.last_error_code := null;
  end if;
  if old.auto_publish_state = 'failed'
    and old.last_error_code in ('publish_uncertain', 'publish_stuck')
    and new.publication_status in ('unplanned', 'planned')
    and coalesce(current_setting('compasso.publish_resend', true), '') <> 'on' then
    new.auto_publish_state := old.auto_publish_state;
    new.last_error_code := old.last_error_code;
  end if;
  return new;
end;
$$;

create or replace function public.channel_row_publish_now(p_row uuid, p_expected_version int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.content_channels;
  v_version int;
begin
  perform public.assert_action('content.publish_manual');
  select * into v_row from public.content_channels r where r.id = p_row for update;
  if not found then
    raise exception 'not_found';
  end if;
  perform public.assert_brand_access(v_row.brand_id);
  if p_expected_version is null or p_expected_version <> v_row.version then
    raise exception 'conflict';
  end if;
  if v_row.publish_mode <> 'automatic' or v_row.publication_status <> 'planned'
    or v_row.auto_publish_state = 'publishing' then
    raise exception 'transition_not_allowed';
  end if;
  if not exists (
    select 1 from public.content_items i
    where i.id = v_row.content_item_id and i.editorial_status = 'approved'
      and i.cancelled_at is null and i.approved_revision_id is not null
  ) then
    raise exception 'not_approved';
  end if;
  if not public.publish_row_matches_approval(p_row) then
    raise exception 'publish_version_mismatch';
  end if;
  if not exists (
    select 1 from public.channel_connections k
    where k.channel_id = v_row.channel_id and k.status in ('active', 'expiring')
  ) then
    raise exception 'connection_missing';
  end if;

  perform set_config('compasso.publish_resend', 'on', true);
  update public.content_channels
  set auto_publish_state = null, last_error_code = null, publish_retry_at = now(), version = version + 1
  where id = p_row
  returning version into v_version;
  perform set_config('compasso.publish_resend', 'off', true);
  perform public.audit_write(
    public.current_organization_id(), v_row.brand_id, 'content_channel.publish_requested',
    'content_channel', p_row, '{}'::jsonb
  );
  return jsonb_build_object('id', p_row, 'version', v_version);
end;
$$;

commit;
