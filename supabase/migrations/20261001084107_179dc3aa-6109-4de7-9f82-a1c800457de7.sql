select public.access_parity_take('before: clinic staff can edit clinic invoices');
create policy "Clinic front desk and owners can update clinic invoices"
on public.invoices for update to authenticated
using (
  patient_id is not null
  and public.can_access_patient(auth.uid(), patient_id)
  and (
    public.has_role(auth.uid(),'receptionist') or public.has_role(auth.uid(),'accounts')
    or exists (select 1 from public.patients pt join public.settings_entities se on se.id = pt.clinic_id
               where pt.id = invoices.patient_id and se.org_id is not null and public.org_lead_of(auth.uid(), se.org_id))
  )
)
with check (
  patient_id is not null
  and public.can_access_patient(auth.uid(), patient_id)
);
select public.access_parity_take('after: clinic staff can edit clinic invoices');