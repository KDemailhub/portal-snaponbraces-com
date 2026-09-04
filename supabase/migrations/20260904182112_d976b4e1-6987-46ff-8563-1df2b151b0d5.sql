alter table public.notification_templates
  add column if not exists retired_at timestamptz,
  add column if not exists retired_reason text,
  add column if not exists superseded_by text;

-- Retire the legacy keys that are renames of events now emitted under a new
-- name. Wording is preserved; only the retirement stamp is added.
update public.notification_templates set retired_at = now(), retired_reason = 'Renamed event — superseded', superseded_by = v.new_key
from (values
  ('new_case','case_request.submitted'),
  ('invoice_created','invoice.created'),
  ('invoice_paid','invoice.paid'),
  ('payment_recorded','receipt.recorded'),
  ('plan_approved','treatment_plan.approved'),
  ('appointment_cancelled','appointment.cancelled'),
  ('patient_checked_in','appointment.checked_in')
) as v(old_key, new_key)
where notification_templates.event_type = v.old_key and retired_at is null;

-- Per-template activity stats for the admin screen: how many times the event
-- was actually recorded, when last, and whether a delivery rule listens.
create or replace function public.notification_template_stats()
returns table (
  event_type text,
  bus_events bigint,
  last_bus_event timestamptz,
  active_rules bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select t.event_type,
         (select count(*) from domain_events d where d.event_type = t.event_type),
         (select max(d.occurred_at) from domain_events d where d.event_type = t.event_type),
         (select count(*) from event_reactions r where r.event_type = t.event_type and r.is_active)
  from public.notification_templates t
$$;

revoke all on function public.notification_template_stats() from anon;
grant execute on function public.notification_template_stats() to authenticated;