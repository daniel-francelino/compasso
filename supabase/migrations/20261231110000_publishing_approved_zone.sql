begin;

create or replace function public.publish_row_matches_approval(p_row uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.content_channels r
    join public.brands b on b.id = r.brand_id
    join public.content_items i on i.id = r.content_item_id
    join public.content_revisions rev on rev.id = i.approved_revision_id
    cross join lateral jsonb_array_elements(rev.snapshot -> 'channels') e
    where r.id = p_row
      and e.value ->> 'row_id' = r.id::text
      and e.value ->> 'id' = r.channel_id::text
      and e.value ->> 'format' = r.format
      and (r.planned_at at time zone coalesce(e.value ->> 'planned_timezone', b.timezone))::date = (
        (e.value ->> 'planned_at')::timestamptz
          at time zone coalesce(e.value ->> 'planned_timezone', b.timezone)
      )::date
  )
$$;

create or replace function public.reschedule_channel(
  p_channel_row uuid,
  p_planned_at timestamptz,
  p_timezone text,
  p_expected_version int
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := public.current_organization_id();
  v_tz text := nullif(btrim(coalesce(p_timezone, '')), '');
  v_row public.content_channels;
  v_item public.content_items;
  v_brand public.brands;
  v_channel public.channels;
  v_current public.content_revisions;
  v_prev public.approval_requests;
  v_snapshot jsonb;
  v_names text;
  v_revision uuid;
  v_request uuid;
  v_due date;
  v_no int;
  v_version int;
  v_recipients uuid[];
  v_sent_at timestamptz;
  v_sent_zone text;
begin
  perform public.assert_action('calendar.manage');
  perform public.assert_action('content.update');
  if p_planned_at is null or v_tz is null or not exists (
    select 1 from pg_catalog.pg_timezone_names z where z.name = v_tz
  ) then
    raise exception 'invalid_input';
  end if;

  select * into v_row from public.content_channels r where r.id = p_channel_row;
  if not found then
    raise exception 'not_found';
  end if;
  select * into v_item from public.content_items i where i.id = v_row.content_item_id for update;
  select * into v_row from public.content_channels r where r.id = p_channel_row for update;
  perform public.assert_brand_access(v_row.brand_id);
  if p_expected_version is null or p_expected_version <> v_row.version then
    raise exception 'conflict';
  end if;
  if v_row.publication_status in ('cancelled', 'published_manually') or v_item.cancelled_at is not null then
    raise exception 'transition_not_allowed';
  end if;
  select * into v_channel from public.channels c where c.id = v_row.channel_id;
  select * into v_brand from public.brands b where b.id = v_row.brand_id;
  if v_channel.archived_at is not null then
    raise exception 'channel_archived';
  end if;

  if v_item.editorial_status not in ('awaiting_approval', 'approved') then
    update public.content_channels
    set planned_at = p_planned_at, planned_timezone = v_tz, publication_status = 'planned',
        version = version + 1
    where id = p_channel_row
    returning version into v_version;
    perform public.audit_write(
      v_org, v_row.brand_id, 'content_channel.rescheduled', 'content_channel', p_channel_row,
      jsonb_build_object('from', v_row.planned_at, 'to', p_planned_at, 'resubmitted', false)
    );
    return jsonb_build_object('id', p_channel_row, 'version', v_version, 'resubmitted', false);
  end if;

  select (e.value ->> 'planned_at')::timestamptz,
    coalesce(e.value ->> 'planned_timezone', v_brand.timezone)
  into v_sent_at, v_sent_zone
  from public.content_revisions rev
  cross join lateral jsonb_array_elements(rev.snapshot -> 'channels') e
  where rev.id = coalesce(v_item.approved_revision_id, v_item.current_revision_id)
    and e.value ->> 'row_id' = v_row.id::text
    and e.value ->> 'id' = v_row.channel_id::text
    and e.value ->> 'format' = v_row.format
  limit 1;

  if (p_planned_at at time zone v_sent_zone)::date = (v_sent_at at time zone v_sent_zone)::date then
    update public.content_channels
    set planned_at = p_planned_at, planned_timezone = v_sent_zone, publication_status = 'planned',
        version = version + 1
    where id = p_channel_row
    returning version into v_version;
    update public.content_items set version = version + 1 where id = v_item.id;
    perform public.audit_write(
      v_org, v_row.brand_id, 'content_channel.rescheduled', 'content_channel', p_channel_row,
      jsonb_build_object('from', v_row.planned_at, 'to', p_planned_at, 'resubmitted', false)
    );
    return jsonb_build_object('id', p_channel_row, 'version', v_version, 'resubmitted', false);
  end if;

  select * into v_current from public.content_revisions r where r.id = v_item.current_revision_id;
  select * into v_prev from public.approval_requests q
  where q.item_id = v_item.id and q.revision_id = v_item.current_revision_id
  order by q.requested_at desc limit 1 for update;
  if v_current.id is null or v_prev.id is null then
    raise exception 'transition_not_allowed';
  end if;
  v_recipients := public.brand_approver_ids(v_row.brand_id);
  if cardinality(v_recipients) = 0 then
    raise exception 'approver_required';
  end if;

  select jsonb_agg(
    case
      when e.value ->> 'row_id' = p_channel_row::text
        then e.value || jsonb_build_object('planned_at', p_planned_at, 'planned_timezone', v_tz)
      else e.value
    end
    order by e.ordinality
  )
  into v_snapshot
  from jsonb_array_elements(v_current.snapshot -> 'channels') with ordinality as e (value, ordinality);
  select string_agg(c ->> 'profile_name', ', ') into v_names
  from jsonb_array_elements(v_snapshot) c;

  select coalesce(max(r.revision_no), 0) + 1 into v_no
  from public.content_revisions r where r.item_id = v_item.id;

  insert into public.content_revisions (item_id, brand_id, revision_no, snapshot, created_by)
  values (
    v_item.id, v_row.brand_id, v_no,
    jsonb_set(v_current.snapshot, '{channels}', v_snapshot), auth.uid()
  )
  returning id into v_revision;

  insert into public.content_revision_media (revision_id, media_version_id, position, alt_text)
  select v_revision, m.media_version_id, m.position, m.alt_text
  from public.content_revision_media m where m.revision_id = v_current.id;

  insert into public.media_usages (media_version_id, usage_type, usage_ref_id, alt_text)
  select m.media_version_id, 'content_revision', v_revision, m.alt_text
  from public.content_revision_media m where m.revision_id = v_revision
  on conflict do nothing;

  if v_prev.status = 'pending' then
    update public.approval_requests set status = 'superseded', decided_at = now() where id = v_prev.id;
    perform public.resolve_notifications('approval_request', v_prev.id);
  end if;

  v_due := case
    when v_prev.due_date >= (now() at time zone v_brand.timezone)::date then v_prev.due_date
    else null
  end;

  insert into public.approval_requests (
    brand_id, item_id, revision_id, stage, requested_by, due_date
  )
  values (v_row.brand_id, v_item.id, v_revision, 'art', auth.uid(), v_due)
  returning id into v_request;

  if v_item.editorial_status = 'approved' then
    update public.content_items
    set editorial_status = 'in_production', approved_revision_id = null
    where id = v_item.id;
  end if;

  update public.content_items
  set editorial_status = 'awaiting_approval', current_revision_id = v_revision,
      approved_revision_id = null, approval_due_date = v_due, version = version + 1
  where id = v_item.id;

  update public.content_channels
  set planned_at = p_planned_at, planned_timezone = v_tz, publication_status = 'planned',
      version = version + 1
  where id = p_channel_row
  returning version into v_version;

  perform public.audit_write(
    v_org, v_row.brand_id, 'content_channel.rescheduled', 'content_channel', p_channel_row,
    jsonb_build_object(
      'from', v_row.planned_at, 'to', p_planned_at, 'resubmitted', true,
      'revision_no', v_no, 'request_id', v_request
    )
  );
  perform public.audit_write(
    v_org, v_row.brand_id, 'approval.requested', 'approval_request', v_request,
    jsonb_build_object('revision_id', v_revision, 'stage', 'art')
  );

  if v_prev.status = 'pending' then
    perform public.audit_write(
      v_org, v_row.brand_id, 'approval.superseded', 'approval_request', v_prev.id,
      jsonb_build_object('replaced_by', v_request)
    );
    perform public.notify_users(
      'approval.superseded', v_row.brand_id, 'Uma nova versão foi enviada',
      'A versão que você ia avaliar foi substituída. Veja a versão atual.',
      '/portal/brands/' || v_row.brand_id || '/approvals/' || v_request,
      'approval_request', v_prev.id, 'approval.superseded:' || v_prev.id,
      v_recipients
    );
  end if;

  perform public.notify_users(
    'approval.requested', v_row.brand_id, 'Nova aprovação pendente',
    format('O conteúdo «%s» (%s) aguarda sua decisão.', v_item.title, v_names),
    '/portal/brands/' || v_row.brand_id || '/approvals/' || v_request,
    'approval_request', v_request, 'approval.requested:' || v_request,
    v_recipients
  );

  return jsonb_build_object(
    'id', p_channel_row, 'version', v_version, 'resubmitted', true, 'request_id', v_request,
    'revision_no', v_no
  );
end;
$$;

commit;
