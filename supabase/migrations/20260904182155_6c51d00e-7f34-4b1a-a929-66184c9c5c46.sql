create or replace function public.notification_template_stats()
returns table (
  event_type text,
  bus_events bigint,
  last_bus_event timestamptz,
  active_rules bigint
)
language sql
stable
security invoker
set search_path = public
as $$
  select t.event_type,
         (select count(*) from domain_events d where d.event_type = t.event_type),
         (select max(d.occurred_at) from domain_events d where d.event_type = t.event_type),
         (select count(*) from event_reactions r where r.event_type = t.event_type and r.is_active)
  from public.notification_templates t
$$;