-- Removes exactly the rows created by scripts/demo-walkthrough-seed.sql.
-- Safe to run more than once.
BEGIN;

DO $$
DECLARE
  v_patient uuid;
  v_job uuid;
  v_invoice uuid;
BEGIN
  SELECT id INTO v_patient FROM patients WHERE patient_id_label = 'DEMO-E2E-001';
  SELECT id INTO v_job FROM production_jobs WHERE display_id = 'DEMO-JOB-001';
  SELECT id INTO v_invoice FROM invoices WHERE invoice_number = 'DEMO-INV-001';

  DELETE FROM shipments WHERE tracking_number = 'DEMOTRACK001';
  IF v_invoice IS NOT NULL THEN
    DELETE FROM receipts WHERE invoice_id = v_invoice;
    DELETE FROM invoices WHERE id = v_invoice;
  END IF;
  IF v_job IS NOT NULL THEN
    DELETE FROM inventory_transactions WHERE job_id = v_job;
    DELETE FROM production_jobs WHERE id = v_job;
  END IF;
  DELETE FROM inventory_transactions WHERE notes IN ('Demo opening stock');

  IF v_patient IS NOT NULL THEN
    DELETE FROM domain_events WHERE patient_id = v_patient;
    DELETE FROM notifications WHERE id IN (SELECT id FROM notifications WHERE link LIKE '%'||v_patient::text||'%');
    DELETE FROM tasks WHERE patient_id = v_patient;
    DELETE FROM procedure_records WHERE patient_id = v_patient;
    DELETE FROM treatment_plan_options WHERE patient_id = v_patient;
    DELETE FROM plan_sections WHERE plan_id IN (
      SELECT tp.id FROM treatment_plans tp JOIN phases p ON p.id = tp.phase_id WHERE p.patient_id = v_patient);
    DELETE FROM treatment_plans WHERE phase_id IN (SELECT id FROM phases WHERE patient_id = v_patient);
    DELETE FROM phases WHERE patient_id = v_patient;
    DELETE FROM clinical_findings WHERE patient_id = v_patient;
    DELETE FROM clinical_notes WHERE patient_id = v_patient;
    DELETE FROM appointments WHERE patient_id = v_patient;
    DELETE FROM patients WHERE id = v_patient;
  END IF;

  DELETE FROM settings_entities WHERE entity_code IN ('DEMO-CLINIC','DEMO-DOCTOR','DEMO-LAB');
  RAISE NOTICE 'Demo data removed';
END $$;

COMMIT;
