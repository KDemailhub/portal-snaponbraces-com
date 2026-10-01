select public.access_parity_take('before: doctors and reception handle lab orders');
create policy "Clinic doctors and reception can create lab orders"
on public.vendor_orders for insert to authenticated
with check (
  patient_id is not null
  and public.can_access_patient(auth.uid(), patient_id)
  and (public.has_role(auth.uid(),'doctor') or public.has_role(auth.uid(),'receptionist'))
);
create policy "Clinic doctors and reception can update lab orders"
on public.vendor_orders for update to authenticated
using (
  patient_id is not null
  and public.can_access_patient(auth.uid(), patient_id)
  and (public.has_role(auth.uid(),'doctor') or public.has_role(auth.uid(),'receptionist'))
)
with check (
  patient_id is not null
  and public.can_access_patient(auth.uid(), patient_id)
);
select public.access_parity_take('after: doctors and reception handle lab orders');