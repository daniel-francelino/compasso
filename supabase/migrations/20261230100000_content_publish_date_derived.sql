begin;

create function public.content_publish_day(p_item uuid, p_fallback date)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when count(r.id) = 0 then p_fallback
    else min((r.planned_at at time zone coalesce(r.planned_timezone, b.timezone))::date)
  end
  from public.content_channels r
  join public.brands b on b.id = r.brand_id
  where r.content_item_id = p_item and r.publication_status <> 'cancelled'
$$;

create function public.content_items_publish_day()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.publish_date := public.content_publish_day(new.id, new.publish_date);
  return new;
end;
$$;

create function public.content_channels_publish_day()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item uuid := case when tg_op = 'DELETE' then old.content_item_id else new.content_item_id end;
begin
  update public.content_items i
  set publish_date = public.content_publish_day(i.id, i.publish_date)
  where i.id = v_item
    and i.publish_date is distinct from public.content_publish_day(i.id, i.publish_date);
  return null;
end;
$$;

create trigger content_items_publish_day before insert or update on public.content_items
for each row execute function public.content_items_publish_day();

create trigger content_channels_publish_day
after insert or delete or update of planned_at, planned_timezone, publication_status
on public.content_channels
for each row execute function public.content_channels_publish_day();

alter table public.content_items disable trigger content_items_set_updated_at;

update public.content_items i
set publish_date = public.content_publish_day(i.id, i.publish_date)
where i.publish_date is distinct from public.content_publish_day(i.id, i.publish_date);

alter table public.content_items enable trigger content_items_set_updated_at;

revoke execute on function
  public.content_publish_day(uuid, date),
  public.content_items_publish_day(),
  public.content_channels_publish_day()
from public, anon, authenticated;

commit;
