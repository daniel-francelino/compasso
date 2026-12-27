begin;

create function public.content_channels_keep_attempted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.publish_attempts a where a.channel_row_id = old.id) then
    return old;
  end if;
  if old.auto_publish_state = 'publishing' then
    raise exception 'publish_in_progress';
  end if;
  update public.content_channels
  set publication_status = 'cancelled', publish_mode = 'manual', auto_publish_state = null,
      publish_retry_at = null, version = version + 1
  where id = old.id;
  perform public.resolve_notifications('content_channel', old.id);
  return null;
end;
$$;

create trigger content_channels_keep_attempted before delete on public.content_channels
for each row execute function public.content_channels_keep_attempted();

create or replace function public.publish_row_release(p_attempt uuid, p_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt public.publish_attempts;
begin
  perform set_config('compasso.publish_job', 'on', true);
  select * into v_attempt from public.publish_attempts a where a.id = p_attempt for update;
  if not found then
    raise exception 'not_found';
  end if;
  update public.publish_attempts set status = 'released', error_code = nullif(left(p_code, 80), '')
  where id = p_attempt;
  update public.content_channels
  set auto_publish_state = null, last_error_code = nullif(left(p_code, 80), ''), version = version + 1
  where id = v_attempt.channel_row_id;
end;
$$;

revoke execute on function public.content_channels_keep_attempted() from public, anon, authenticated;

commit;
