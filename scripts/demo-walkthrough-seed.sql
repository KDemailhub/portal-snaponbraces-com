-- Demo walkthrough data: one complete project spine used to walk every module
-- with realistic data. Every row is tagged so scripts/demo-walkthrough-teardown.sql
-- can remove exactly this set and nothing else.
--   patients.patient_id_label = 'DEMO-E2E-001'
--   settings_entities.entity_code like 'DEMO-%'
BEGIN;

-- Guards on these tables read auth.uid(); run as the admin user so the same
-- rules a real signed-in admin faces also apply to this demo data.
SET LOCAL request.jwt.claims = '{"sub":"b72d3e24-d263-49bf-b13a-786305362c6a","role":"authenticated"}';

DO $$
DECLARE
  v_admin uuid;
  v_clinic uuid;
  v_doctor uuid;
  v_lab uuid;
  v_patient uuid;
  v_appt uuid;
  v_finding uuid;
  v_note uuid;
  v_phase uuid;
  v_plan uuid;
  v_option uuid;
  v_proc_a uuid;
  v_proc_b uuid;
  v_job uuid;
  v_invoice uuid;
  v_petg uuid;
BEGIN
  SELECT user_id INTO v_admin FROM user_roles WHERE role = 'admin' ORDER BY user_id LIMIT 1;
  IF v_admin IS NULL THEN RAISE EXCEPTION 'No admin user found'; END IF;
  SELECT id INTO v_petg FROM inventory_items WHERE name = 'PETG Sheet 0.75mm' LIMIT 1;

  -- Entities so the identity links are real FKs, not name strings.
  INSERT INTO settings_entities (entity_name, entity_type, entity_code, contact_person, email, phone, city, country)
  VALUES ('Demo Dental Clinic', 'clinic', 'DEMO-CLINIC', 'Front Desk', 'clinic@example.test', '+91 90000 00001', 'Mumbai', 'India')
  RETURNING id INTO v_clinic;
  INSERT INTO settings_entities (entity_name, entity_type, entity_code, email, phone, country)
  VALUES ('Dr Meera Rao', 'doctor', 'DEMO-DOCTOR', 'meera@example.test', '+91 90000 00002', 'India')
  RETURNING id INTO v_doctor;
  INSERT INTO settings_entities (entity_name, entity_type, entity_code, email, country)
  VALUES ('Demo Aligner Lab', 'lab', 'DEMO-LAB', 'lab@example.test', 'India')
  RETURNING id INTO v_lab;

  -- Project (patient)
  INSERT INTO patients (patient_name, patient_id_label, patient_age, patient_sex, contact_email, contact_phone,
                        country, doctor_name, clinic_name, lab_name, user_id, primary_user_id,
                        clinic_id, doctor_id, lab_id)
  VALUES ('Arjun Sharma', 'DEMO-E2E-001', 29, 'Male', 'arjun.demo@example.test', '+91 90000 00003',
          'India', 'Dr Meera Rao', 'Demo Dental Clinic', 'Demo Aligner Lab', v_admin, v_admin,
          v_clinic, v_doctor, v_lab)
  RETURNING id INTO v_patient;

  -- Appointment, already checked in and completed
  INSERT INTO appointments (patient_id, provider_id, provider_name, appointment_date, start_time, duration_minutes,
                            type, status, room, notes, created_by, checked_in_at, checked_in_by, doctor_entity_id)
  VALUES (v_patient, v_admin, 'Dr Meera Rao', CURRENT_DATE - 2, '10:00', 45,
          'consultation', 'completed', 'Chair 1', 'Initial records and scan', v_admin,
          (CURRENT_DATE - 2)::timestamptz + interval '9 hours 55 minutes', v_admin, v_doctor)
  RETURNING id INTO v_appt;

  -- Clinical note + finding
  INSERT INTO clinical_notes (patient_id, provider_id, appointment_id, note_type, subjective, objective, assessment, plan_text)
  VALUES (v_patient, v_admin, v_appt, 'soap',
          'Patient reports crowding in the lower front teeth and occasional food lodgement.',
          'Class I molar relation. Lower anterior crowding ~4mm. Caries 36 occlusal.',
          'Lower anterior crowding with occlusal caries on 36.',
          'Restore 36, then clear aligner therapy for crowding.')
  RETURNING id INTO v_note;

  INSERT INTO clinical_findings (patient_id, provider_id, tooth_numbers, finding_description, severity, status,
                                 clinical_note_id, created_by, scope_kind, scope_tokens)
  VALUES (v_patient, v_admin, ARRAY['36'], 'Occlusal caries on 36', 'moderate', 'active',
          v_note, v_admin, 'tooth', '["36"]'::jsonb)
  RETURNING id INTO v_finding;

  -- Plan phase + finalised plan with sections
  INSERT INTO phases (patient_id, phase_name, phase_order, status, description)
  VALUES (v_patient, 'Phase 1 - Restorative & Aligners', 1, 'active', 'Restore 36, then 14-step aligner therapy')
  RETURNING id INTO v_phase;

  INSERT INTO treatment_plans (phase_id, plan_name, status, plan_date, notes, is_finalized)
  VALUES (v_phase, 'Aligner Plan A', 'active', CURRENT_DATE - 1, 'Upper and lower, 14 steps', true)
  RETURNING id INTO v_plan;

  INSERT INTO plan_sections (plan_id, section_type, data_json, caption, sort_order) VALUES
    (v_plan, 'text', '{"body":"Composite restoration on 36 before aligner start."}'::jsonb, 'Sequence', 0),
    (v_plan, 'text', '{"body":"14 aligner steps, 7 days per step, review every 4 steps."}'::jsonb, 'Aligner protocol', 1);

  INSERT INTO treatment_plan_options (patient_id, finding_ids, option_name, description, procedures,
                                      total_estimate, status, finalized_at, finalized_by, created_by)
  VALUES (v_patient, to_jsonb(ARRAY[v_finding::text]), 'Restore then align',
          'Composite restoration on 36, followed by clear aligner therapy',
          '[{"name":"Composite restoration","fee":3500},{"name":"Clear aligner therapy - 14 steps","fee":48000}]'::jsonb,
          51500, 'finalized', now() - interval '1 day', v_admin, v_admin)
  RETURNING id INTO v_option;

  -- Procedures: one completed and unbilled, one in progress
  INSERT INTO procedure_records (patient_id, appointment_id, tooth_numbers, procedure_code, procedure_name,
                                 status, provider_id, fee, notes, start_time, end_time, completed_by, completed_at,
                                 billing_status, finding_id, treatment_option_id, performed_by_entity_id,
                                 scope_kind, scope_tokens)
  VALUES (v_patient, v_appt, ARRAY['36'], 'D2391', 'Composite restoration - 1 surface',
          'completed', v_admin, 3500, 'Occlusal composite, shade A2',
          (CURRENT_DATE - 2)::timestamptz + interval '10 hours',
          (CURRENT_DATE - 2)::timestamptz + interval '10 hours 40 minutes',
          v_admin, (CURRENT_DATE - 2)::timestamptz + interval '10 hours 40 minutes',
          'unbilled', v_finding, v_option, v_doctor, 'tooth', '["36"]'::jsonb)
  RETURNING id INTO v_proc_a;

  INSERT INTO procedure_records (patient_id, tooth_numbers, procedure_code, procedure_name, status, provider_id,
                                 fee, notes, start_time, billing_status, treatment_option_id,
                                 performed_by_entity_id, scope_kind, scope_tokens)
  VALUES (v_patient, ARRAY['UA','LA'], 'D8090', 'Clear aligner therapy - 14 steps',
          'in_progress', v_admin, 48000, 'Steps 1-14, 7 days each',
          now() - interval '1 day', 'unbilled', v_option, v_doctor, 'arch', '["UA","LA"]'::jsonb)
  RETURNING id INTO v_proc_b;

  -- A task handed to the same admin (hand-over never grants access, so keep it in-scope)
  INSERT INTO tasks (patient_id, title, description, assigned_to, due_date, status, created_by)
  VALUES (v_patient, 'Send aligner case to lab', 'Upload scans and confirm 14-step plan with the lab.',
          v_admin, CURRENT_DATE + 2, 'pending', v_admin);

  -- Production job in the pipeline
  INSERT INTO production_jobs (patient_id, job_type, arch, stage_count, material, current_stage,
                               assigned_designer, assigned_technician, priority, due_date, notes,
                               status, display_id, created_by, phase_id, treatment_plan_id,
                               upper_aligner_count, lower_aligner_count)
  VALUES (v_patient, 'aligner', 'both', 14, 'PETG 0.75mm', 'ready_dispatch',
          v_admin, v_admin, 'normal', CURRENT_DATE + 5, 'Demo walkthrough job',
          'in_progress', 'DEMO-JOB-001', v_admin, v_phase, v_plan, 14, 14)
  RETURNING id INTO v_job;

  -- Stock movements: receipt then consumption against the job
  IF v_petg IS NOT NULL THEN
    INSERT INTO inventory_transactions (item_id, qty, transaction_type, notes, created_by)
    VALUES (v_petg, 50, 'in', 'Demo opening stock', v_admin);
    INSERT INTO inventory_transactions (item_id, job_id, qty, transaction_type, notes, created_by)
    VALUES (v_petg, v_job, 28, 'out', 'Consumed by DEMO-JOB-001', v_admin);
  END IF;

  -- Draft invoice for the completed procedure, plus a part payment
  INSERT INTO invoices (phase_id, user_id, patient_id, patient_name, status, type, invoice_number,
                        due_date, items, currency_local, exchange_rate, amount_usd, amount_base,
                        balance_due, primary_user_id, appointment_id, client_entity_id, plan_id)
  VALUES (v_phase, v_admin, v_patient, 'Arjun Sharma', 'draft', 'invoice', 'DEMO-INV-001',
          CURRENT_DATE + 7,
          jsonb_build_array(jsonb_build_object('description','Composite restoration - 1 surface','qty',1,'rate',3500,'amount',3500,'procedure_id',v_proc_a)),
          'INR', 0.012048, 42.17, 42.17, 18.07, v_admin, v_appt, v_clinic, v_plan)
  RETURNING id INTO v_invoice;

  -- Link the completed procedure to the draft invoice through the same routine
  -- the billing screen uses, so the demo data follows the real billing path.
  PERFORM bill_procedures(v_patient, ARRAY[v_proc_a]);

  INSERT INTO receipts (invoice_id, amount, payment_date, payment_method, reference_number, notes,
                        currency_local, fx_rate, amount_base)
  VALUES (v_invoice, 2000, CURRENT_DATE - 1, 'upi', 'DEMO-UPI-1', 'Part payment', 'INR', 0.012048, 24.10);

  -- Shipment for the job
  INSERT INTO shipments (job_ids, courier_name, tracking_number, ship_date, destination_address,
                         recipient_name, recipient_phone, status, notes, created_by, patient_id,
                         shipping_cost, cost_currency, cost_base_currency, cost_fx_rate)
  VALUES (ARRAY[v_job], 'Demo Express', 'DEMOTRACK001', CURRENT_DATE,
          'Demo Dental Clinic, Mumbai', 'Front Desk', '+91 90000 00001', 'shipped',
          'Demo walkthrough shipment', v_admin, v_patient, 250, 'INR', 'INR', 1);

  RAISE NOTICE 'Demo project seeded: %', v_patient;
END $$;

COMMIT;
