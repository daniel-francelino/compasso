begin;

create or replace function public.content_publish_day(p_item uuid, p_fallback date)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    min((r.planned_at at time zone coalesce(r.planned_timezone, b.timezone))::date),
    p_fallback
  )
  from public.content_channels r
  join public.brands b on b.id = r.brand_id
  where r.content_item_id = p_item and r.publication_status <> 'cancelled'
$$;

commit;
