-- Demo walkthrough data, part 2: the remaining modules.
-- Run AFTER scripts/demo-walkthrough-seed.sql. Every row is tagged 'DEMO-' or
-- linked to the DEMO-E2E-001 project so the teardown removes exactly this set.
BEGIN;

SET LOCAL request.jwt.claims = '{"sub":"b72d3e24-d263-49bf-b13a-786305362c6a","role":"authenticated"}';

DO $$
DECLARE
  v_admin uuid;
  v_patient uuid;
  v_phase uuid;
  v_plan uuid;
  v_job uuid;
  v_invoice uuid;
  v_clinic uuid;
  v_doctor uuid;
  v_lab uuid;
  v_petg uuid;
  v_zirc uuid;
  v_org uuid;
  v_circle uuid;
  v_case uuid;
  v_cat uuid;
  v_product uuid;
  v_asset uuid;
  v_template uuid;
  v_take uuid;
  v_journey uuid;
  v_lot uuid;
  v_treatment uuid;
BEGIN
  SELECT user_id INTO v_admin FROM user_roles WHERE role = 'admin' ORDER BY user_id LIMIT 1;
  SELECT id INTO v_patient FROM patients WHERE patient_id_label = 'DEMO-E2E-001';
  IF v_patient IS NULL THEN RAISE EXCEPTION 'Run demo-walkthrough-seed.sql first'; END IF;
  SELECT id INTO v_phase FROM phases WHERE patient_id = v_patient ORDER BY phase_order LIMIT 1;
  SELECT id INTO v_plan FROM treatment_plans WHERE phase_id = v_phase LIMIT 1;
  SELECT id INTO v_job FROM production_jobs WHERE display_id = 'DEMO-JOB-001';
  SELECT id INTO v_invoice FROM invoices WHERE invoice_number = 'DEMO-INV-001';
  SELECT id INTO v_clinic FROM settings_entities WHERE entity_code = 'DEMO-CLINIC';
  SELECT id INTO v_doctor FROM settings_entities WHERE entity_code = 'DEMO-DOCTOR';
  SELECT id INTO v_lab FROM settings_entities WHERE entity_code = 'DEMO-LAB';
  SELECT id INTO v_petg FROM inventory_items WHERE name = 'PETG Sheet 0.75mm' LIMIT 1;
  SELECT id INTO v_zirc FROM inventory_items WHERE name = 'Zirconia Block' LIMIT 1;

  -- Organisation + circle so scoping screens have something real to show
  INSERT INTO organisations (name, slug, kind)
  VALUES ('Demo Dental Group', 'demo-dental-group', 'clinic')
  RETURNING id INTO v_org;

  INSERT INTO circles (org_id, name, description, kind, created_by)
  VALUES (v_org, 'Demo Clinic Circle', 'Demo circle for the walkthrough project', 'custom', v_admin)
  RETURNING id INTO v_circle;

  IF v_petg IS NOT NULL THEN
    INSERT INTO circle_resources (circle_id, resource_type, resource_id, added_by)
    VALUES (v_circle, 'inventory_item', v_petg, v_admin);
  END IF;

  INSERT INTO circle_members (circle_id, member_type, member_id, added_by)
  VALUES (v_circle, 'user', v_admin, v_admin);

  -- Submitted case request, already converted into the project above
  INSERT INTO case_requests (patient_name, patient_age, patient_sex, request_type, work_order_type,
                             notes, status, user_id, patient_id, clinic_name, doctor_name, lab_name,
                             is_submitted, display_id, request_name, converted_at,
                             clinic_id, doctor_id, lab_id)
  VALUES ('Arjun Sharma', 29, 'Male', 'Aligner Case', 'New Case',
          'Demo walkthrough case request', 'converted', v_admin, v_patient,
          'Demo Dental Clinic', 'Dr Meera Rao', 'Demo Aligner Lab',
          true, 'DEMO-CASE-001', 'Aligner therapy - Arjun Sharma', now() - interval '1 day',
          v_clinic, v_doctor, v_lab)
  RETURNING id INTO v_case;

  INSERT INTO case_request_items (case_request_id, item_name, item_code, qty, unit, rate, arch_scope, notes, sort_order)
  VALUES (v_case, 'Clear aligner therapy - 14 steps', 'D8090', 1, 'case', 48000, 'both', 'Demo item', 0),
         (v_case, 'Composite restoration - 1 surface', 'D2391', 1, 'tooth', 3500, 'lower', 'Tooth 36', 1);

  -- Aligner treatment with a live step counter
  INSERT INTO aligner_treatments (patient_id, plan_id, arch, total_aligners, current_aligner_number,
                                  start_date, days_per_aligner, status, source, notes, created_by,
                                  primary_doctor_id, assigned_designer_id)
  VALUES (v_patient, v_plan, 'both', 14, 3, CURRENT_DATE - 14, 7, 'active', 'manual',
          'Demo walkthrough aligner treatment', v_admin, v_admin, v_admin)
  RETURNING id INTO v_treatment;

  -- Device lot + vendor order so the lots and vendor screens have data
  INSERT INTO device_lots (patient_id, case_request_id, production_job_id, device_type, device_subtype,
                           quantity, arch, status, eta_ship_date, notes, created_by)
  VALUES (v_patient, v_case, v_job, 'aligner', 'PETG thermoformed', 14, 'both', 'shipped',
          CURRENT_DATE, 'Demo walkthrough lot', v_admin)
  RETURNING id INTO v_lot;

  INSERT INTO vendor_orders (lot_kind, lot_id, patient_id, production_job_id, vendor_entity_id,
                             vendor_name, vendor_email, status, tracking_number, carrier,
                             expected_arrival_date, created_by, cost_amount, cost_currency,
                             cost_base_currency, cost_fx_rate, is_billable)
  VALUES ('device_lot', v_lot, v_patient, v_job, v_lab, 'Demo Aligner Lab', 'lab@example.test',
          'shipped_by_vendor', 'DEMOVENDOR001', 'Demo Express', CURRENT_DATE + 3, v_admin,
          1200, 'INR', 'USD', 83, true);

  -- Knowledge base: one document and two lexicon terms
  INSERT INTO kb_documents (source_type, title, status, summary, uploaded_by, module_tag, scope, processed_at)
  VALUES ('note', 'DEMO - Aligner handling protocol', 'ready',
          'How to handle, trim and pack thermoformed aligners before dispatch.',
          v_admin, 'production', 'org', now());

  INSERT INTO kb_lexicon (term, spoken_variants, category, note, scope, active, created_by)
  VALUES ('DEMO interproximal reduction', ARRAY['IPR','inter proximal reduction'], 'clinical',
          'Demo lexicon term for voice dictation', 'org', true, v_admin),
         ('DEMO thermoforming', ARRAY['thermo forming','pressure forming'], 'production',
          'Demo lexicon term for voice dictation', 'org', true, v_admin);

  -- Asset linked to the project
  INSERT INTO assets (case_id, file_url, file_type, file_size, category, original_name,
                      is_viewable, is_downloadable, display_id, related_id, uploaded_by, tags)
  VALUES (v_patient, 'demo/DEMO-E2E-001/intraoral-scan.stl', 'model/stl', 2048000, 'scan',
          'DEMO-intraoral-scan.stl', true, true, 'DEMO-ASSET-001', v_patient::text, v_admin,
          ARRAY['demo','scan'])
  RETURNING id INTO v_asset;

  INSERT INTO asset_links (asset_id, related_id, created_by)
  VALUES (v_asset, v_job::text, v_admin);

  -- Consent generated from an existing template, with placeholder values filled in
  SELECT id INTO v_template FROM consent_templates WHERE is_active IS NOT FALSE ORDER BY created_at LIMIT 1;
  IF v_template IS NOT NULL THEN
    INSERT INTO patient_consents (patient_id, template_id, generated_html, status, author_id,
                                  fields_response, treatment_option_id)
    VALUES (v_patient, v_template,
            '<h2>Consent for clear aligner therapy</h2><p>Patient: Arjun Sharma</p><p>Clinic: Demo Dental Clinic</p><p>Doctor: Dr Meera Rao</p>',
            'draft', v_admin,
            '{"patient_name":"Arjun Sharma","clinic_name":"Demo Dental Clinic","doctor_name":"Dr Meera Rao","treatment":"Clear aligner therapy - 14 steps"}'::jsonb,
            (SELECT id FROM treatment_plan_options WHERE patient_id = v_patient LIMIT 1));
  END IF;

  -- Shop catalogue: category, product, variant
  INSERT INTO product_categories (name, slug, sort_order, is_active)
  VALUES ('DEMO Aligner Accessories', 'demo-aligner-accessories', 0, true)
  RETURNING id INTO v_cat;

  INSERT INTO products (category_id, name, description, kind, base_price, freight_per_unit, is_active, sort_order)
  VALUES (v_cat, 'DEMO Aligner Chewies', 'Pack of 10 seating chewies', 'product', 350, 40, true, 0)
  RETURNING id INTO v_product;

  INSERT INTO product_variants (product_id, name, sku, price_override, stock_qty, is_active, sort_order)
  VALUES (v_product, 'Mint', 'DEMO-CHEW-MINT', 350, 25, true, 0),
         (v_product, 'Unflavoured', 'DEMO-CHEW-PLAIN', 320, 40, true, 1);

  -- Estimate (an invoice of type estimate) so the estimates screen has a row
  INSERT INTO invoices (phase_id, user_id, patient_id, patient_name, status, type, invoice_number,
                        due_date, items, currency_local, exchange_rate, amount_usd, amount_base,
                        balance_due, primary_user_id, client_entity_id, plan_id)
  VALUES (v_phase, v_admin, v_patient, 'Arjun Sharma', 'draft', 'estimate', 'DEMO-EST-001',
          CURRENT_DATE + 14,
          jsonb_build_array(jsonb_build_object('description','Clear aligner therapy - 14 steps','qty',1,'rate',48000,'amount',48000)),
          'INR', 83, 48000.50, 578.32, 48000.50, v_admin, v_clinic, v_plan);

  -- Expense against the project (lab charge)
  INSERT INTO expenses (invoice_id, vendor_name, description, amount, currency, category,
                        is_billable, user_id, patient_id, base_currency, fx_rate, amount_base,
                        production_job_id, visible_to_client)
  VALUES (v_invoice, 'Demo Aligner Lab', 'DEMO - aligner fabrication charge', 1200, 'INR', 'lab',
          true, v_admin, v_patient, 'USD', 83, 14.46, v_job, false);

  -- Stock take with a counted variance, left in draft for review
  INSERT INTO stock_takes (label, notes, status, created_by)
  VALUES ('DEMO stock take - Sep', 'Demo walkthrough count', 'draft', v_admin)
  RETURNING id INTO v_take;

  IF v_petg IS NOT NULL THEN
    INSERT INTO stock_take_lines (stock_take_id, item_id, expected_qty, counted_qty, reason)
    VALUES (v_take, v_petg, 22, 20, 'Two sheets damaged during trimming');
  END IF;
  IF v_zirc IS NOT NULL THEN
    INSERT INTO stock_take_lines (stock_take_id, item_id, expected_qty, counted_qty, reason)
    VALUES (v_take, v_zirc, 0, 0, 'Matches');
  END IF;

  -- Journey with steps (inbox / next-action engine)
  INSERT INTO journeys (kind, subject_kind, subject_id, patient_id, goal, current_stage, status,
                        owner_user_id, sla_due_at, started_at, created_by)
  VALUES ('aligner_case', 'patient', v_patient, v_patient,
          'Deliver 14-step aligner therapy', 'in_production', 'active',
          v_admin, now() + interval '3 days', now() - interval '1 day', v_admin)
  RETURNING id INTO v_journey;

  INSERT INTO journey_steps (journey_id, seq, title, description, status, assigned_to, due_at, completed_at)
  VALUES (v_journey, 1, 'Records and scan', 'Intraoral scan and photographs', 'done', v_admin,
          now() - interval '2 days', now() - interval '2 days'),
         (v_journey, 2, 'Plan approval', 'Doctor approves the 14-step plan', 'done', v_admin,
          now() - interval '1 day', now() - interval '1 day'),
         (v_journey, 3, 'Dispatch to clinic', 'Courier the finished aligners', 'pending', v_admin,
          now() + interval '2 days', NULL);

  -- Entity links so the relationship map has edges
  INSERT INTO entity_links (from_kind, from_id, to_kind, to_id, rel_type, created_by)
  VALUES ('patient', v_patient, 'entity', v_clinic, 'treated_at', v_admin),
         ('patient', v_patient, 'entity', v_doctor, 'treated_by', v_admin),
         ('job', v_job, 'entity', v_lab, 'fabricated_by', v_admin);

  -- One internal message and one notification so the hub has content
  INSERT INTO communications (case_id, sender_id, sender_name, subject, content, message, type,
                             related_type, related_id, recipient_ids)
  VALUES (v_patient, v_admin, 'Demo Admin', 'DEMO - aligners ready for dispatch',
          'The 14-step set is trimmed and packed. Courier booked for today.',
          'The 14-step set is trimmed and packed. Courier booked for today.',
          'message', 'patient', v_patient::text, jsonb_build_array(v_admin));

  INSERT INTO notifications (user_id, title, body, link, is_read)
  VALUES (v_admin, 'DEMO - aligners ready for dispatch',
          'DEMO-JOB-001 reached Ready for dispatch.', '/production?job=DEMO-JOB-001', false);

  RAISE NOTICE 'Demo part 2 seeded for project %', v_patient;
END $$;

COMMIT;
