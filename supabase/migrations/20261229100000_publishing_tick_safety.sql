begin;

alter table public.publish_attempts add column leased_until timestamptz;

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
      and not exists (
        select 1 from public.publish_attempts a
        where a.channel_row_id = r.id and a.status = 'released'
          and a.error_code = 'publish_limit_reached'
          and a.updated_at > now() - interval '15 minutes'
          and a.updated_at >= coalesce(r.publish_retry_at, a.updated_at)
      )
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
    insert into public.publish_attempts (channel_row_id, brand_id, attempt_no, leased_until)
    values (v_row.id, v_row.brand_id, v_no, now() + interval '6 minutes')
    returning id into v_attempt;
    v_claimed := v_claimed || jsonb_build_array(public.publish_payload(v_row.id, v_attempt));
  end loop;

  for v_row in
    select a.id as attempt_id, a.channel_row_id, a.container_id, r.channel_id
    from public.publish_attempts a
    join public.content_channels r on r.id = a.channel_row_id
    where a.status in ('claimed', 'container_created') and r.auto_publish_state = 'publishing'
      and coalesce(a.leased_until, a.updated_at + interval '6 minutes') <= now()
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
    update public.publish_attempts set leased_until = now() + interval '6 minutes'
    where id = v_row.attempt_id;
    v_inflight := v_inflight || jsonb_build_array(v_payload);
  end loop;

  return jsonb_build_object('claimed', v_claimed, 'inflight', v_inflight);
end;
$$;

create function public.publish_attempt_yield(p_attempt uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.publish_attempts
  set leased_until = now()
  where id = p_attempt and status in ('claimed', 'container_created')
$$;

create or replace function public.channel_connection_failed(p_channel uuid, p_status text, p_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.channel_connections;
  v_kind text;
  v_title text;
begin
  if p_status not in ('expiring', 'expired', 'revoked') then
    raise exception 'invalid_input';
  end if;
  if exists (
    select 1 from public.channel_connections k
    where k.channel_id = p_channel and k.status = p_status
    for update
  ) then
    return;
  end if;
  update public.channel_connections
  set status = p_status, last_error_code = left(p_code, 80), version = version + 1
  where channel_id = p_channel
  returning * into v_row;
  if not found then
    raise exception 'not_found';
  end if;
  v_kind := case when p_status = 'expiring' then 'channel.connection_expiring' else 'channel.connection_expired' end;
  v_title := case
    when p_status = 'expiring' then 'A conexão do Instagram está perto de expirar'
    else 'A conexão do Instagram precisa ser refeita'
  end;
  perform public.notify_users(
    v_kind, v_row.brand_id, v_title,
    'Reconecte o canal para continuar publicando e coletando métricas.',
    '/admin/marketing/brands/' || v_row.brand_id::text || '/channels', 'channel', p_channel,
    v_kind || ':' || p_channel::text || ':' || to_char(now(), 'YYYY-MM-DD'), null
  );
  if p_status <> 'expiring' then
    perform public.audit_write(
      public.current_organization_id(), v_row.brand_id, 'channel.connection_lost', 'channel', p_channel,
      jsonb_build_object('status', p_status)
    );
  end if;
end;
$$;

revoke execute on function public.publish_attempt_yield(uuid) from public, anon, authenticated;

commit;
