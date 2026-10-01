select public.access_parity_take('before: clinic owners see clinic appointments');
create policy "Clinic owners read clinic appointments"
on public.appointments for select to authenticated
using (
  exists (
    select 1 from public.patients pt
    join public.settings_entities se on se.id = pt.clinic_id
    where pt.id = appointments.patient_id
      and se.org_id is not null
      and public.org_lead_of(auth.uid(), se.org_id)
  )
);
select public.access_parity_take('after: clinic owners see clinic appointments');