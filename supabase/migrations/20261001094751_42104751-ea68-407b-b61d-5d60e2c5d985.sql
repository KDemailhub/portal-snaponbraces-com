do $$ declare d text; begin
  select pg_get_functiondef('public.approve_device_lot_production'::regproc) into d;
  d := replace(d, 'patient_id, work_order_type, status', 'patient_id, job_type, status');
  execute d;
end $$;