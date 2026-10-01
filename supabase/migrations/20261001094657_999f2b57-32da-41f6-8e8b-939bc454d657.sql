select public.access_parity_take('before: reception can start lab orders');
drop policy "device_lots staff insert" on public.device_lots;
create policy "device_lots staff insert" on public.device_lots for insert to authenticated
with check (has_role(auth.uid(),'admin') OR ((has_role(auth.uid(),'doctor') OR has_role(auth.uid(),'receptionist') OR has_role(auth.uid(),'coordinator') OR has_role(auth.uid(),'production') OR has_role(auth.uid(),'lab') OR has_role(auth.uid(),'designer') OR has_role(auth.uid(),'dispatch') OR has_role(auth.uid(),'clinic')) AND can_access_patient(auth.uid(), patient_id)));
do $$ declare d text; begin
  select pg_get_functiondef('public.approve_device_lot_production'::regproc) into d;
  d := replace(d, 'OR has_role(_uid,''production'') OR has_role(_uid,''doctor'')', 'OR has_role(_uid,''production'') OR has_role(_uid,''doctor'') OR has_role(_uid,''receptionist'')');
  execute d;
end $$;
select public.access_parity_take('after: reception can start lab orders');