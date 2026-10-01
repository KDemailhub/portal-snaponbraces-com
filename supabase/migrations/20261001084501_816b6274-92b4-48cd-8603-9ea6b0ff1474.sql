select public.access_parity_take('before: clinic staff can record receipts');
create policy "Clinic front desk and owners can record receipts"
on public.receipts for insert to authenticated
with check (
  exists (
    select 1 from public.invoices i
    where i.id = receipts.invoice_id
      and i.patient_id is not null
      and public.can_access_patient(auth.uid(), i.patient_id)
      and (
        public.has_role(auth.uid(),'receptionist') or public.has_role(auth.uid(),'accounts')
        or exists (select 1 from public.patients pt join public.settings_entities se on se.id = pt.clinic_id
                   where pt.id = i.patient_id and se.org_id is not null and public.org_lead_of(auth.uid(), se.org_id))
      )
  )
);
select public.access_parity_take('after: clinic staff can record receipts');