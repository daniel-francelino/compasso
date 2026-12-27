begin;

create function public.publish_row_matches_approval(p_row uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.content_channels r
    join public.content_items i on i.id = r.content_item_id
    join public.content_revisions rev on rev.id = i.approved_revision_id
    cross join lateral jsonb_array_elements(rev.snapshot -> 'channels') e
    where r.id = p_row
      and e.value ->> 'row_id' = r.id::text
      and e.value ->> 'id' = r.channel_id::text
      and e.value ->> 'format' = r.format
      and (r.planned_at at time zone r.planned_timezone)::date = (
        (e.value ->> 'planned_at')::timestamptz
          at time zone coalesce(e.value ->> 'planned_timezone', r.planned_timezone)
      )::date
  )
$$;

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
  return new;
end;
$$;

create function public.content_items_publish_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.approved_revision_id is null
    or new.approved_revision_id is not distinct from old.approved_revision_id then
    return new;
  end if;
  perform 1 from public.content_channels r where r.content_item_id = new.id for update;
  if exists (
    select 1 from public.content_channels r
    where r.content_item_id = new.id and r.auto_publish_state = 'publishing'
  ) then
    raise exception 'publish_in_progress';
  end if;
  update public.content_channels
  set auto_publish_state = null, last_error_code = null, publish_retry_at = null,
      version = version + 1
  where content_item_id = new.id and publication_status in ('unplanned', 'planned')
    and (auto_publish_state = 'failed' or publish_retry_at is not null);
  return new;
end;
$$;

create trigger content_items_publish_guard before update on public.content_items
for each row execute function public.content_items_publish_guard();

create or replace function public.publish_work(p_limit int, p_late_hours int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
  v_reason text;
  v_payload jsonb;
  v_attempt uuid;
  v_no int;
  v_claimed jsonb := '[]'::jsonb;
  v_inflight jsonb := '[]'::jsonb;
begin
  perform set_config('compasso.publish_job', 'on', true);

  for v_row in
    select r.id, r.brand_id, r.channel_id, r.content_item_id
    from public.content_channels r
    join public.content_items i on i.id = r.content_item_id
    where r.publish_mode = 'automatic' and r.publication_status = 'planned'
      and r.auto_publish_state is null and coalesce(r.publish_retry_at, r.planned_at) <= now()
      and i.editorial_status = 'approved' and i.cancelled_at is null
      and i.approved_revision_id is not null
    order by coalesce(r.publish_retry_at, r.planned_at), r.id
    for update of r skip locked
  loop
    if not exists (
      select 1 from public.content_items i
      where i.id = v_row.content_item_id and i.editorial_status = 'approved'
        and i.cancelled_at is null and i.approved_revision_id is not null
    ) then
      continue;
    end if;

    select case
      when k.channel_id is null then 'connection_missing'
      when k.status not in ('active', 'expiring') or k.token_expires_at <= now() then 'connection_expired'
      when not public.publish_row_matches_approval(r.id) then 'publish_version_mismatch'
      when coalesce(r.publish_retry_at, r.planned_at) < now() - make_interval(hours => p_late_hours)
        then 'publish_too_late'
      else null
    end
    into v_reason
    from public.content_channels r
    left join public.channel_connections k on k.channel_id = r.channel_id
    where r.id = v_row.id;

    if v_reason is not null then
      update public.content_channels
      set auto_publish_state = 'failed', last_error_code = v_reason, attempt_count = attempt_count + 1,
          version = version + 1
      where id = v_row.id;
      perform public.publish_notify_failed(v_row.id);
      perform public.audit_write(
        public.current_organization_id(), v_row.brand_id, 'content_channel.publish_failed',
        'content_channel', v_row.id, jsonb_build_object('code', v_reason)
      );
      continue;
    end if;
    if jsonb_array_length(v_claimed) >= p_limit then
      continue;
    end if;
    update public.content_channels
    set auto_publish_state = 'publishing', attempt_count = attempt_count + 1, last_error_code = null,
        version = version + 1
    where id = v_row.id
    returning attempt_count into v_no;
    insert into public.publish_attempts (channel_row_id, brand_id, attempt_no)
    values (v_row.id, v_row.brand_id, v_no)
    returning id into v_attempt;
    v_claimed := v_claimed || jsonb_build_array(public.publish_payload(v_row.id, v_attempt));
  end loop;

  for v_row in
    select a.id as attempt_id, a.channel_row_id, a.container_id, r.channel_id
    from public.publish_attempts a
    join public.content_channels r on r.id = a.channel_row_id
    where a.status in ('claimed', 'container_created') and r.auto_publish_state = 'publishing'
      and a.updated_at < now() - interval '45 seconds'
    order by a.updated_at
    limit p_limit
    for update of a skip locked
  loop
    v_payload := public.publish_payload(v_row.channel_row_id, v_row.attempt_id);
    if v_payload is null then
      v_reason := case
        when v_row.container_id is not null then 'publish_uncertain'
        when not exists (
          select 1 from public.channel_connections k where k.channel_id = v_row.channel_id
        ) then 'connection_missing'
        else 'publish_version_mismatch'
      end;
      perform public.publish_row_failed(
        v_row.attempt_id, v_reason, 'no_payload', v_row.container_id is not null
      );
      continue;
    end if;
    update public.publish_attempts set updated_at = now() where id = v_row.attempt_id;
    v_inflight := v_inflight || jsonb_build_array(v_payload);
  end loop;

  return jsonb_build_object('claimed', v_claimed, 'inflight', v_inflight);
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

  update public.content_channels
  set auto_publish_state = null, last_error_code = null, publish_retry_at = now(), version = version + 1
  where id = p_row
  returning version into v_version;
  perform public.audit_write(
    public.current_organization_id(), v_row.brand_id, 'content_channel.publish_requested',
    'content_channel', p_row, '{}'::jsonb
  );
  return jsonb_build_object('id', p_row, 'version', v_version);
end;
$$;

revoke execute on function
  public.publish_row_matches_approval(uuid),
  public.content_items_publish_guard()
from public, anon, authenticated;

commit;
