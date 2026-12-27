begin;

insert into public.actions (key, module, description, admin_only, portal, requires)
values
  ('accesses.view', 'accesses', 'See the accesses of linked brands, without passwords', false, false, '{brands.view}'),
  ('accesses.manage', 'accesses', 'Create, edit and delete brand accesses', false, false, '{accesses.view}'),
  ('accesses.reveal', 'accesses', 'See the stored password of a brand access', false, false, '{accesses.view}')
on conflict (key) do nothing;

insert into public.role_actions (role_id, action_key)
select r.id, a.key
from public.roles r
join (values
  ('manager', 'accesses.view'),
  ('manager', 'accesses.manage'),
  ('manager', 'accesses.reveal')
) as a (role_key, key) on a.role_key = r.key
on conflict do nothing;

create table public.brand_accesses (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands (id) on delete cascade,
  service text not null check (char_length(service) between 1 and 80),
  login text check (login is null or char_length(login) between 1 and 200),
  url text check (url is null or (char_length(url) <= 500 and url ~ '^https://')),
  notes text check (notes is null or char_length(notes) between 1 and 2000),
  secret_cipher text check (secret_cipher is null or char_length(secret_cipher) <= 4000),
  has_secret boolean generated always as (secret_cipher is not null) stored,
  version int not null default 1,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index brand_accesses_brand_idx on public.brand_accesses (brand_id, service);

alter table public.brand_accesses enable row level security;

create policy brand_accesses_read on public.brand_accesses for select
  using (public.has_action('accesses.view') and public.can_access_brand(brand_id));

revoke all on public.brand_accesses from public, anon, authenticated;
grant select (id, brand_id, service, login, url, notes, has_secret, version, created_at, updated_at)
  on public.brand_accesses to authenticated;

create trigger brand_accesses_set_updated_at before update on public.brand_accesses
for each row execute function public.set_updated_at();

create function public.brand_access_save(p_access jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := nullif(p_access ->> 'id', '')::uuid;
  v_brand uuid := nullif(p_access ->> 'brand_id', '')::uuid;
  v_service text := btrim(coalesce(p_access ->> 'service', ''));
  v_login text := nullif(btrim(coalesce(p_access ->> 'login', '')), '');
  v_url text := nullif(btrim(coalesce(p_access ->> 'url', '')), '');
  v_notes text := nullif(btrim(coalesce(p_access ->> 'notes', '')), '');
  v_secret text := nullif(p_access ->> 'secret_cipher', '');
  v_replace boolean := p_access ? 'secret_cipher';
  v_expected int := nullif(p_access ->> 'expected_version', '')::int;
  v_old public.brand_accesses;
  v_version int;
begin
  perform public.assert_action('accesses.manage');
  if char_length(v_service) not between 1 and 80
     or char_length(coalesce(v_login, '')) > 200
     or char_length(coalesce(v_notes, '')) > 2000
     or char_length(coalesce(v_secret, '')) > 4000
     or (v_url is not null and (v_url !~ '^https://' or char_length(v_url) > 500)) then
    raise exception 'invalid_input';
  end if;

  if v_id is null then
    perform public.assert_brand_access(v_brand);
    insert into public.brand_accesses (brand_id, service, login, url, notes, secret_cipher, created_by)
    values (v_brand, v_service, v_login, v_url, v_notes, v_secret, auth.uid())
    returning id, version into v_id, v_version;
    perform public.audit_write(
      public.current_organization_id(), v_brand, 'brand_access.created', 'brand_access', v_id,
      jsonb_build_object('has_secret', v_secret is not null)
    );
    return jsonb_build_object('id', v_id, 'version', v_version);
  end if;

  select * into v_old from public.brand_accesses a where a.id = v_id for update;
  if not found then
    raise exception 'not_found';
  end if;
  perform public.assert_brand_access(v_old.brand_id);
  if v_expected is null or v_expected <> v_old.version then
    raise exception 'conflict';
  end if;
  update public.brand_accesses
  set service = v_service, login = v_login, url = v_url, notes = v_notes,
      secret_cipher = case when v_replace then v_secret else secret_cipher end,
      version = version + 1
  where id = v_id
  returning version into v_version;
  perform public.audit_write(
    public.current_organization_id(), v_old.brand_id, 'brand_access.updated', 'brand_access', v_id,
    jsonb_build_object('secret_changed', v_replace)
  );
  return jsonb_build_object('id', v_id, 'version', v_version);
end;
$$;

create function public.brand_access_delete(p_access uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_brand uuid;
begin
  perform public.assert_action('accesses.manage');
  select a.brand_id into v_brand from public.brand_accesses a where a.id = p_access;
  if v_brand is null then
    raise exception 'not_found';
  end if;
  perform public.assert_brand_access(v_brand);
  delete from public.brand_accesses where id = p_access;
  perform public.audit_write(
    public.current_organization_id(), v_brand, 'brand_access.deleted', 'brand_access', p_access,
    '{}'::jsonb
  );
end;
$$;

create function public.brand_access_reveal(p_access uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.brand_accesses;
begin
  perform public.assert_action('accesses.reveal');
  select * into v_row from public.brand_accesses a where a.id = p_access;
  if not found then
    raise exception 'not_found';
  end if;
  perform public.assert_brand_access(v_row.brand_id);
  if v_row.secret_cipher is null then
    raise exception 'not_found';
  end if;
  perform public.audit_write(
    public.current_organization_id(), v_row.brand_id, 'brand_access.revealed', 'brand_access',
    p_access, '{}'::jsonb
  );
  return v_row.secret_cipher;
end;
$$;

revoke execute on function
  public.brand_access_save(jsonb), public.brand_access_delete(uuid), public.brand_access_reveal(uuid)
from public, anon;
grant execute on function
  public.brand_access_save(jsonb), public.brand_access_delete(uuid), public.brand_access_reveal(uuid)
to authenticated;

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
    'brand_access.created',
    'brand_access.updated',
    'brand_access.deleted',
    'brand_access.revealed',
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
