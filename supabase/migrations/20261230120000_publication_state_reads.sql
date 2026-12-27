begin;

create function public.portal_publication_channels(p_item uuid, p_revision uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(
      e.value
      || case
        when live.id is not null and (live.planned_at at time zone live.planned_timezone)::date = (
          (e.value ->> 'planned_at')::timestamptz
            at time zone coalesce(e.value ->> 'planned_timezone', live.planned_timezone)
        )::date
          then jsonb_build_object('planned_at', live.planned_at, 'planned_timezone', live.planned_timezone)
        else '{}'::jsonb
      end
      || case
        when live.publication_status = 'published_manually'
          then jsonb_build_object('published_at', live.published_at, 'published_url', live.published_url)
        else '{}'::jsonb
      end
      order by e.ordinality
    ),
    '[]'::jsonb
  )
  from public.content_revisions rev
  cross join lateral jsonb_array_elements(coalesce(rev.snapshot -> 'channels', '[]'::jsonb))
    with ordinality as e (value, ordinality)
  left join lateral (
    select r.id, r.planned_at, r.planned_timezone, r.publication_status, r.published_at, r.published_url
    from public.content_channels r
    join public.content_items i on i.id = r.content_item_id
    where i.id = p_item
      and i.current_revision_id = p_revision
      and i.editorial_status in ('awaiting_approval', 'approved', 'published')
      and r.id::text = e.value ->> 'row_id'
      and r.channel_id::text = e.value ->> 'id'
      and r.publication_status <> 'cancelled'
  ) live on true
  where rev.id = p_revision and rev.item_id = p_item
$$;

create or replace function public.portal_request_row(p_request public.approval_requests)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', q.id,
    'item_id', q.item_id,
    'revision_id', r.id,
    'stage', q.stage,
    'status', q.status,
    'title', r.snapshot ->> 'title',
    'objective_kind', r.snapshot ->> 'objective_kind',
    'plan_summary', r.snapshot -> 'plan_summary',
    'caption', r.snapshot -> 'caption',
    'channels', public.portal_publication_channels(q.item_id, r.id),
    'brand_timezone', r.snapshot ->> 'brand_timezone',
    'revision_no', r.revision_no,
    'due_date', q.due_date,
    'requested_at', q.requested_at,
    'decided_at', q.decided_at,
    'can_decide', q.status = 'pending'
      and i.current_revision_id = r.id
      and public.has_action('approvals.decide')
      and public.approver_is_valid(q.brand_id, auth.uid()),
    'decided_by_name', (
      select p.full_name
      from public.approval_decisions d
      join public.profiles p on p.id = d.decided_by
      where d.request_id = q.id and not d.on_behalf
    ),
    'decided_on_behalf', coalesce(
      (select d.on_behalf from public.approval_decisions d where d.request_id = q.id),
      false
    ),
    'media', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'version_id', m.media_version_id,
            'position', m.position,
            'alt_text', m.alt_text,
            'mime_type', mv.mime_type,
            'width', mv.width,
            'height', mv.height,
            'name', mv.original_filename,
            'has_thumb', mv.thumb_key is not null,
            'has_display', mv.display_key is not null
          )
          order by m.position
        )
        from public.content_revision_media m
        join public.media_versions mv on mv.id = m.media_version_id
        where m.revision_id = r.id
      ),
      '[]'::jsonb
    )
  )
  from public.approval_requests q
  join public.content_revisions r on r.id = q.revision_id and r.item_id = q.item_id and r.brand_id = q.brand_id
  join public.content_items i on i.id = q.item_id and i.brand_id = q.brand_id
  where q.id = p_request.id
    and q.revision_id = p_request.revision_id
    and q.brand_id = p_request.brand_id
    and public.has_action('portal.view')
    and public.is_external_brand_member(q.brand_id)
$$;

create or replace function public.portal_list_calendar(p_brand uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.portal_assert_member(p_brand);
  if not public.calendar_range_ok(p_from, p_to) then
    raise exception 'invalid_input';
  end if;
  return jsonb_build_object(
    'events', coalesce(
      (
        select jsonb_agg(o.obj order by o.sort_at, o.note_id)
        from (
          select
            n.id as note_id,
            case
              when n.kind = 'event' and not n.all_day
                then (d.day::timestamp + (n.starts_at at time zone n.timezone)::time) at time zone n.timezone
              else (d.day::timestamp at time zone b.timezone)
            end as sort_at,
            jsonb_build_object(
              'note_id', n.id, 'kind', n.kind, 'event_type', n.event_type, 'title', n.title,
              'description', n.description, 'date', d.day, 'end_date', n.end_date,
              'all_day', n.all_day,
              'starts_at', case
                when n.starts_at is null then null
                when n.repeat = 'none' then n.starts_at
                else (d.day::timestamp + (n.starts_at at time zone n.timezone)::time) at time zone n.timezone
              end,
              'ends_at', case
                when n.ends_at is null then null
                when n.repeat = 'none' then n.ends_at
                else ((d.day::timestamp + (n.starts_at at time zone n.timezone)::time) at time zone n.timezone)
                  + (n.ends_at - n.starts_at)
              end,
              'timezone', coalesce(n.timezone, b.timezone), 'location', n.location
            ) as obj
          from public.calendar_notes n
          join public.brands b on b.id = n.brand_id
          cross join lateral (
            select cd as day
            from public.calendar_note_days(
              n.note_date, n.end_date, n.repeat, p_from, p_to, coalesce(n.timezone, b.timezone)
            ) cd
          ) d
          where n.brand_id = p_brand and n.client_visible and n.archived_at is null
            and n.kind in ('event', 'date')
          limit 500
        ) o
      ),
      '[]'::jsonb
    ),
    'brand_timezone', (select b.timezone from public.brands b where b.id = p_brand),
    'entries', coalesce(
      (
        select jsonb_agg(l.obj order by l.at, l.request_id, l.channel_row)
        from (
          select
            coalesce(ch.value ->> 'published_at', ch.value ->> 'planned_at')::timestamptz as at,
            q.id as request_id,
            ch.value ->> 'row_id' as channel_row,
            jsonb_build_object(
              'request_id', q.id, 'status', q.status, 'title', r.snapshot ->> 'title',
              'platform', ch.value ->> 'platform',
              'profile_name', ch.value ->> 'profile_name',
              'planned_at', ch.value ->> 'planned_at',
              'planned_timezone', ch.value ->> 'planned_timezone',
              'published_at', ch.value ->> 'published_at',
              'published_url', ch.value ->> 'published_url',
              'brand_timezone', r.snapshot ->> 'brand_timezone',
              'stage', q.stage
            ) as obj
          from (
            select distinct on (q2.item_id) q2.*
            from public.approval_requests q2
            join public.content_items i on i.id = q2.item_id
            where q2.brand_id = p_brand and q2.status <> 'cancelled'
              and i.cancelled_at is null
            order by q2.item_id, q2.requested_at desc
          ) q
          join public.content_revisions r on r.id = q.revision_id
          cross join lateral jsonb_array_elements(public.portal_publication_channels(q.item_id, r.id)) ch
          where ch.value ->> 'planned_at' is not null
            and coalesce(ch.value ->> 'published_at', ch.value ->> 'planned_at')::timestamptz >= p_from
            and coalesce(ch.value ->> 'published_at', ch.value ->> 'planned_at')::timestamptz < p_to
        ) l
      ),
      '[]'::jsonb
    )
  );
end;
$$;

create or replace function public.list_calendar_entries(
  p_from timestamptz,
  p_to timestamptz,
  p_brands uuid[] default null,
  p_channels uuid[] default null,
  p_assignee uuid default null,
  p_editorial text[] default null,
  p_publication text[] default null,
  p_notes text[] default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.assert_action('calendar.view');
  if not public.calendar_range_ok(p_from, p_to) then
    raise exception 'invalid_input';
  end if;

  return (
    with base as (
      select
        r.id as row_id, i.id as item_id, r.planned_at, r.published_at, r.publication_status,
        i.production_due_date, b.timezone as brand_timezone,
        jsonb_build_object(
          'channel_row_id', r.id, 'item_id', i.id, 'title', i.title, 'brand_id', b.id,
          'brand_name', b.name, 'brand_timezone', b.timezone, 'channel_id', c.id,
          'platform', c.platform, 'profile_name', c.profile_name, 'format', r.format,
          'editorial_status', i.editorial_status, 'publication_status', r.publication_status,
          'planned_timezone', r.planned_timezone, 'version', r.version, 'item_version', i.version,
          'assignee_id', i.assignee_id,
          'assignee_name', (select p.full_name from public.profiles p where p.id = i.assignee_id),
          'channel_archived', c.archived_at is not null,
          'publish_mode', r.publish_mode, 'auto_publish_state', r.auto_publish_state,
          'published_via', r.published_via, 'published_url', r.published_url,
          'last_error_code', r.last_error_code,
          'connected', exists (
            select 1 from public.channel_connections k
            where k.channel_id = r.channel_id and k.status in ('active', 'expiring')
          ),
          'approved', i.editorial_status = 'approved' and i.approved_revision_id is not null
        ) as common
      from public.content_channels r
      join public.content_items i on i.id = r.content_item_id
      join public.brands b on b.id = r.brand_id
      join public.channels c on c.id = r.channel_id
      where r.publication_status <> 'cancelled' and i.cancelled_at is null
        and public.can_access_brand(r.brand_id)
        and (p_brands is null or r.brand_id = any (p_brands))
        and (p_channels is null or r.channel_id = any (p_channels))
        and (p_assignee is null or i.assignee_id = p_assignee)
        and (p_editorial is null or i.editorial_status = any (p_editorial))
        and (p_publication is null or r.publication_status = any (p_publication))
    ),
    noted as (
      select
        jsonb_build_object(
          'kind', n.kind, 'note_id', n.id, 'title', n.title, 'description', n.description,
          'date', d.day, 'brand_id', b.id, 'brand_name', b.name, 'brand_timezone', b.timezone,
          'repeat', n.repeat, 'converted_item_id', n.converted_item_id, 'version', n.version,
          'event_type', n.event_type, 'all_day', n.all_day, 'end_date', n.end_date,
          'starts_at', n.starts_at, 'ends_at', n.ends_at, 'timezone', n.timezone,
          'location', n.location, 'client_visible', n.client_visible,
          'internal_notes', n.internal_notes
        ) as obj,
        case
          when n.kind = 'event' and not n.all_day
            then (d.day::timestamp + (n.starts_at at time zone n.timezone)::time) at time zone n.timezone
          else (d.day::timestamp at time zone b.timezone)
        end as sort_at,
        n.kind as kind, n.id::text as ref
      from public.calendar_notes n
      join public.brands b on b.id = n.brand_id
      cross join lateral (
        select cd as day
        from public.calendar_note_days(
          n.note_date, n.end_date, n.repeat, p_from, p_to, coalesce(n.timezone, b.timezone)
        ) cd
      ) d
      where n.archived_at is null and public.can_access_brand(n.brand_id)
        and p_notes is not null and n.kind = any (p_notes)
        and (p_brands is null or n.brand_id = any (p_brands))
        and p_channels is null and p_assignee is null and p_editorial is null and p_publication is null
    ),
    entries as (
      select x.*, row_number() over (order by x.sort_at, x.kind, x.ref) as rn
      from (
        select
          s.common || jsonb_build_object('kind', 'publication', 'at', s.planned_at) as obj,
          s.planned_at as sort_at, 'publication' as kind, s.row_id::text as ref
        from base s
        where s.publication_status = 'planned' and s.planned_at >= p_from and s.planned_at < p_to
        union all
        select
          s.common || jsonb_build_object('kind', 'published', 'at', s.published_at),
          s.published_at, 'published', s.row_id::text
        from base s
        where s.publication_status = 'published_manually'
          and s.published_at >= p_from and s.published_at < p_to
        union all
        select
          a.common || jsonb_build_object('kind', 'approval_deadline', 'date', q.due_date, 'request_id', q.id,
            'channel_row_id', null, 'channel_id', null, 'platform', null, 'profile_name', null,
            'format', null, 'publication_status', null, 'planned_timezone', null, 'version', null,
            'channel_archived', false),
          (q.due_date::timestamp at time zone a.brand_timezone), 'approval_deadline', a.item_id::text
        from (
          select distinct on (s.item_id) s.*
          from base s
          order by s.item_id, s.row_id
        ) a
        join public.approval_requests q on q.item_id = a.item_id and q.status = 'pending'
        where q.due_date is not null
          and q.due_date >= (p_from at time zone a.brand_timezone)::date
          and q.due_date <= ((p_to - interval '1 second') at time zone a.brand_timezone)::date
        union all
        select
          d.common || jsonb_build_object('kind', 'production_deadline', 'date', d.production_due_date,
            'channel_row_id', null, 'channel_id', null, 'platform', null, 'profile_name', null,
            'format', null, 'publication_status', null, 'planned_timezone', null, 'version', null,
            'channel_archived', false),
          (d.production_due_date::timestamp at time zone d.brand_timezone), 'production_deadline',
          d.item_id::text
        from (
          select distinct on (s.item_id) s.*
          from base s
          where s.production_due_date >= (p_from at time zone s.brand_timezone)::date
            and s.production_due_date <= ((p_to - interval '1 second') at time zone s.brand_timezone)::date
          order by s.item_id, s.row_id
        ) d
        union all
        select nt.obj, nt.sort_at, nt.kind, nt.ref from noted nt
      ) x
      order by x.sort_at, x.kind, x.ref
      limit 501
    )
    select jsonb_build_object(
      'entries', coalesce((select jsonb_agg(e.obj order by e.rn) from entries e where e.rn <= 500), '[]'::jsonb),
      'truncated', (select count(*) > 500 from entries),
      'undated', coalesce(
        (
          select jsonb_agg(u.common order by u.title)
          from (
            select s.common, s.common ->> 'title' as title
            from base s
            where s.planned_at is null and s.publication_status = 'unplanned'
            order by s.common ->> 'title'
            limit 100
          ) u
        ),
        '[]'::jsonb
      )
    )
  );
end;
$$;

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

revoke execute on function public.portal_publication_channels(uuid, uuid)
  from public, anon, authenticated;

commit;
