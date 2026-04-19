
DO $$
DECLARE
  admin_id uuid := 'a1feafe6-9af1-4dbe-b548-1b4870134ede';
  p1 uuid; p2 uuid; p3 uuid; p4 uuid; p5 uuid;
  ph1 uuid; ph2 uuid; ph3 uuid;
  inv1 uuid; inv2 uuid; inv3 uuid;
  pj1 uuid; pj2 uuid;
  f1 uuid; f2 uuid;
BEGIN

INSERT INTO profiles (user_id, display_name, email, clinic_name)
VALUES (admin_id, 'Inkd Admin', 'inkd@kdx.8shield.net', 'Inkd Demo Clinic')
ON CONFLICT (user_id) DO UPDATE SET clinic_name = EXCLUDED.clinic_name;

-- ICD-10
INSERT INTO clinical_codes (code, description, category, subcategory, is_common) VALUES
('K02.9','Dental caries, unspecified','Diagnosis','Caries',true),
('K02.51','Dental caries on pit and fissure surface limited to enamel','Diagnosis','Caries',true),
('K02.52','Dental caries on pit and fissure surface penetrating into dentin','Diagnosis','Caries',true),
('K02.53','Dental caries on pit and fissure surface penetrating into pulp','Diagnosis','Caries',true),
('K04.0','Pulpitis','Diagnosis','Endodontic',true),
('K04.1','Necrosis of pulp','Diagnosis','Endodontic',true),
('K04.7','Periapical abscess without sinus','Diagnosis','Endodontic',true),
('K05.0','Acute gingivitis','Diagnosis','Periodontal',true),
('K05.10','Chronic gingivitis, plaque induced','Diagnosis','Periodontal',true),
('K05.30','Chronic periodontitis, unspecified','Diagnosis','Periodontal',true),
('K06.0','Gingival recession','Diagnosis','Periodontal',true),
('K07.0','Major anomalies of jaw size','Diagnosis','Orthodontic',true),
('K07.20','Anomaly of dental arch relationship','Diagnosis','Orthodontic',true),
('K07.30','Anomaly of tooth position','Diagnosis','Orthodontic',true),
('K08.1','Complete loss of teeth','Diagnosis','Prosthodontic',true),
('K08.41','Partial loss of teeth due to trauma','Diagnosis','Prosthodontic',false),
('K09.8','Other specified cysts of oral region','Diagnosis','Surgery',false),
('S02.5','Fracture of tooth (traumatic)','Diagnosis','Trauma',true),
('Z01.20','Encounter for dental examination and cleaning','Diagnosis','Preventive',true),
('Z29.3','Encounter for prophylactic fluoride administration','Diagnosis','Preventive',true)
ON CONFLICT DO NOTHING;

-- Procedure presets
INSERT INTO presets (user_id, name, description, type, category, unit, unit_price, fee_usd, tax_rate) VALUES
(admin_id,'Comprehensive Oral Exam','Full mouth exam + records','procedure','Diagnostic','visit',75,75,18),
(admin_id,'Bitewing X-rays (4)','Set of 4 bitewing radiographs','procedure','Diagnostic','set',60,60,18),
(admin_id,'Panoramic X-ray','Full mouth panoramic image','procedure','Diagnostic','image',95,95,18),
(admin_id,'Prophylaxis (Adult)','Adult cleaning + polish','procedure','Preventive','visit',120,120,18),
(admin_id,'Topical Fluoride','Fluoride varnish application','procedure','Preventive','application',45,45,18),
(admin_id,'Composite Filling - 1 surface','1-surface restoration','procedure','Restorative','tooth',150,150,18),
(admin_id,'Composite Filling - 2 surface','2-surface restoration','procedure','Restorative','tooth',200,200,18),
(admin_id,'Root Canal - Anterior','RCT anterior','procedure','Endodontic','tooth',650,650,18),
(admin_id,'Root Canal - Molar','RCT molar','procedure','Endodontic','tooth',1200,1200,18),
(admin_id,'Crown - PFM','Porcelain-fused-to-metal','procedure','Prosthodontic','unit',850,850,18),
(admin_id,'Crown - Zirconia','Full zirconia','procedure','Prosthodontic','unit',1100,1100,18),
(admin_id,'Tooth Extraction - Simple','Simple extraction','procedure','Surgery','tooth',180,180,18),
(admin_id,'Tooth Extraction - Surgical','Surgical extraction','procedure','Surgery','tooth',350,350,18),
(admin_id,'Implant Placement','Single titanium implant','procedure','Surgery','implant',1800,1800,18),
(admin_id,'Scaling & Root Planing','Per quadrant','procedure','Periodontal','quadrant',220,220,18),
(admin_id,'Clear Aligners - Full Treatment','SnaponBraces case','procedure','Orthodontic','case',3500,3500,18),
(admin_id,'Aligner Refinement','Mid-treatment','procedure','Orthodontic','case',450,450,18),
(admin_id,'Retainer (per arch)','Vacuum-formed retainer','procedure','Orthodontic','arch',180,180,18),
(admin_id,'Teeth Whitening (in-office)','Single session','procedure','Cosmetic','session',400,400,18),
(admin_id,'Veneer - Porcelain','Porcelain veneer','procedure','Cosmetic','tooth',950,950,18);

INSERT INTO presets (user_id, name, description, type, category, unit, unit_price, tax_rate) VALUES
(admin_id,'Aligner Tray (Upper)','Upper arch tray','item','Aligner','tray',45,18),
(admin_id,'Aligner Tray (Lower)','Lower arch tray','item','Aligner','tray',45,18),
(admin_id,'Retainer Case','Hard-shell case','item','Accessory','piece',8,18),
(admin_id,'Whitening Take-home Kit','Trays + gel','item','Cosmetic','kit',180,18),
(admin_id,'Bracket Set (Metal)','Full mouth metal brackets','item','Ortho','set',280,18);

INSERT INTO presets (user_id, name, description, type, category, unit, unit_price) VALUES
(admin_id,'Lab Fee - Crown','Outsourced crown','expense','Lab Fee','unit',180),
(admin_id,'Lab Fee - Aligner Set','Outsourced aligners','expense','Lab Fee','case',900),
(admin_id,'Disposables - Gloves','Box of gloves','expense','Supplies','box',12),
(admin_id,'Composite Resin - 4g','Composite material','expense','Supplies','syringe',45),
(admin_id,'Sterilization Pouches','Pack of 200','expense','Supplies','pack',25);

-- Settings entities (skip if already present by name+type)
INSERT INTO settings_entities (entity_type, entity_name, contact_person, email, phone, city, state, country, gst_number)
SELECT * FROM (VALUES
('clinic','Inkd Demo Clinic','Dr. Aarav Patel','reception@inkddemo.com','+91-9000000001','Mumbai','MH','India','27ABCDE1234F1Z5'),
('clinic','BrightSmile Dental','Dr. Neha Rao','contact@brightsmile.in','+91-9000000002','Bengaluru','KA','India','29BRGHT5678K1Z2'),
('lab','Snapon Labs Pvt Ltd','Mr. Rahul Iyer','orders@snaponlabs.com','+91-9000000003','Pune','MH','India','27SNAPL9012M1Z8'),
('lab','PrecisionDental Works','Ms. Kavita Nair','jobs@precisiondental.in','+91-9000000004','Chennai','TN','India','33PRECN3456N1Z4'),
('company','Snapon Braces Inc','Anand Krishnan','admin@snaponbraces.in','+91-9000000005','Mumbai','MH','India','27SNAPC7890P1Z1'),
('doctor','Dr. Aarav Patel','Self','aarav@inkddemo.com','+91-9000000006','Mumbai','MH','India',NULL),
('doctor','Dr. Neha Rao','Self','neha@brightsmile.in','+91-9000000007','Bengaluru','KA','India',NULL),
('doctor','Dr. Vikram Sethi','Self','vikram@brightsmile.in','+91-9000000008','Bengaluru','KA','India',NULL)
) AS v(entity_type, entity_name, contact_person, email, phone, city, state, country, gst_number)
WHERE NOT EXISTS (
  SELECT 1 FROM settings_entities s WHERE s.entity_name = v.entity_name AND s.entity_type = v.entity_type
);

-- Inventory
INSERT INTO inventory_items (name, category, unit, current_stock, min_stock, cost_per_unit, supplier)
SELECT * FROM (VALUES
('Composite Resin Syringe (4g)','Restorative','syringe',50,15,45::numeric,'DentMart'),
('Disposable Gloves (M)','Disposables','box',30,10,12::numeric,'MediStore'),
('Aligner Tray Blanks','Aligner','sheet',200,50,18::numeric,'Snapon Labs Pvt Ltd'),
('Sterilization Pouches','Sterilization','pack',12,5,25::numeric,'MediStore'),
('Local Anesthetic Cartridge','Pharmaceutical','box',20,5,90::numeric,'PharmaPlus'),
('Bonding Agent','Restorative','bottle',8,3,75::numeric,'DentMart'),
('Suture - Vicryl 3-0','Surgical','pack',15,5,140::numeric,'SurgiPro'),
('Etching Gel 37%','Restorative','syringe',25,8,28::numeric,'DentMart')
) AS v(name, category, unit, current_stock, min_stock, cost_per_unit, supplier)
WHERE NOT EXISTS (SELECT 1 FROM inventory_items i WHERE i.name = v.name);

-- Notification templates
INSERT INTO notification_templates (event_type, title_template, body_template, is_email_enabled)
SELECT * FROM (VALUES
('case_submitted','New case submitted: {{patient_name}}','New case for {{patient_name}} submitted by {{submitter}}.',true),
('case_converted','Case converted: {{patient_name}}','{{patient_name}} is now an active project.',true),
('plan_published','Treatment plan ready for {{patient_name}}','Plan "{{plan_name}}" is ready for review.',true),
('plan_approved','Plan approved: {{plan_name}}','{{approver}} approved {{plan_name}}.',true),
('invoice_created','New invoice {{invoice_number}}','Invoice {{invoice_number}} for {{amount}} created.',true),
('payment_recorded','Payment received from {{patient_name}}','Payment {{amount}} recorded.',true),
('appointment_reminder','Appointment reminder for {{patient_name}}','Appointment on {{appointment_date}} at {{time}}.',false),
('new_message','New message from {{sender}}','{{sender}}: {{preview}}',true),
('new_remark','New remark on {{plan_name}}','{{author}} added a remark.',true),
('production_stage_complete','Stage complete: {{stage}}','{{stage}} for {{patient_name}} complete.',true)
) AS v(event_type, title_template, body_template, is_email_enabled)
WHERE NOT EXISTS (SELECT 1 FROM notification_templates n WHERE n.event_type = v.event_type);

-- Email templates
INSERT INTO email_templates (event_type, name, subject, body, subject_template, body_template, trigger_event, is_active)
SELECT * FROM (VALUES
('welcome_user','Welcome Email','Welcome {{display_name}}','Hi {{display_name}}, login at {{portal_url}}.','Welcome {{display_name}}','Hi {{display_name}}, login at {{portal_url}}.','user_created',true),
('case_submitted','Case Submitted','New case: {{patient_name}}','Case for {{patient_name}} submitted.','New case: {{patient_name}}','Case for {{patient_name}} submitted.','case_submitted',true),
('plan_published','Plan Published','Plan ready for {{patient_name}}','Plan {{plan_name}} ready.','Plan ready for {{patient_name}}','Plan {{plan_name}} ready.','plan_published',true),
('invoice_created','Invoice','Invoice {{invoice_number}}','Invoice {{invoice_number}} of {{amount}}.','Invoice {{invoice_number}}','Invoice {{invoice_number}} of {{amount}}.','invoice_created',true),
('payment_recorded','Payment','Payment received','Payment {{amount}} recorded.','Payment received','Payment {{amount}} recorded.','payment_recorded',true)
) AS v(event_type, name, subject, body, subject_template, body_template, trigger_event, is_active)
WHERE NOT EXISTS (SELECT 1 FROM email_templates e WHERE e.event_type = v.event_type);

-- Consent templates
INSERT INTO consent_templates (name, category, body_html, is_active)
SELECT * FROM (VALUES
('General Treatment Consent','General','<h2>Informed Consent</h2><p>I, {{patient_name}}, consent to the dental treatment proposed by {{provider_name}}.</p>',true),
('Extraction Consent','Surgery','<h2>Extraction Consent</h2><p>I, {{patient_name}}, consent to extraction of {{tooth_numbers}}.</p>',true),
('Aligner Treatment Consent','Orthodontic','<h2>Aligner Consent</h2><p>I, {{patient_name}}, consent to clear aligner therapy.</p>',true)
) AS v(name, category, body_html, is_active)
WHERE NOT EXISTS (SELECT 1 FROM consent_templates c WHERE c.name = v.name);

-- Patients (insert one at a time so we can capture ids)
INSERT INTO patients (patient_name, patient_age, patient_sex, contact_email, contact_phone, country, clinic_name, doctor_name, primary_user_id, user_id, patient_id_label)
VALUES ('Riya Sharma',28,'F','riya.sharma@example.com','+91-9810010001','India','Inkd Demo Clinic','Dr. Aarav Patel',admin_id,admin_id,'P-1001')
RETURNING id INTO p1;

INSERT INTO patients (patient_name, patient_age, patient_sex, contact_email, contact_phone, country, clinic_name, doctor_name, primary_user_id, user_id, patient_id_label)
VALUES ('Arjun Mehta',35,'M','arjun.mehta@example.com','+91-9810010002','India','Inkd Demo Clinic','Dr. Aarav Patel',admin_id,admin_id,'P-1002')
RETURNING id INTO p2;

INSERT INTO patients (patient_name, patient_age, patient_sex, contact_email, contact_phone, country, clinic_name, doctor_name, primary_user_id, user_id, patient_id_label)
VALUES ('Priya Desai',42,'F','priya.desai@example.com','+91-9810010003','India','BrightSmile Dental','Dr. Neha Rao',admin_id,admin_id,'P-1003')
RETURNING id INTO p3;

INSERT INTO patients (patient_name, patient_age, patient_sex, contact_email, contact_phone, country, clinic_name, doctor_name, primary_user_id, user_id, patient_id_label)
VALUES ('Karan Singh',19,'M','karan.singh@example.com','+91-9810010004','India','BrightSmile Dental','Dr. Vikram Sethi',admin_id,admin_id,'P-1004')
RETURNING id INTO p4;

INSERT INTO patients (patient_name, patient_age, patient_sex, contact_email, contact_phone, country, clinic_name, doctor_name, primary_user_id, user_id, patient_id_label)
VALUES ('Anita Joshi',55,'F','anita.joshi@example.com','+91-9810010005','India','Inkd Demo Clinic','Dr. Aarav Patel',admin_id,admin_id,'P-1005')
RETURNING id INTO p5;

-- Medical & dental history
INSERT INTO medical_history (patient_id, allergies, conditions, medications, blood_group, smoking, alcohol, bp_systolic, bp_diastolic, emergency_contact_name, emergency_contact_phone, notes) VALUES
(p1,ARRAY['Penicillin'],ARRAY['None'],ARRAY['Multivitamin'],'O+','No','Occasional',118,76,'Vikram Sharma','+91-9810020001','No major issues'),
(p2,ARRAY['None'],ARRAY['Hypertension'],ARRAY['Amlodipine 5mg'],'B+','No','Social',138,88,'Sunita Mehta','+91-9810020002','Controlled BP'),
(p3,ARRAY['Latex'],ARRAY['Type 2 Diabetes'],ARRAY['Metformin 500mg'],'A+','No','None',128,82,'Rakesh Desai','+91-9810020003','HbA1c 6.8'),
(p4,ARRAY['None'],ARRAY['Asthma'],ARRAY['Salbutamol inhaler'],'O-','No','None',122,78,'Manpreet Singh','+91-9810020004','Carries inhaler'),
(p5,ARRAY['Aspirin'],ARRAY['Osteoporosis'],ARRAY['Calcium + Vit D'],'AB+','Former','None',140,90,'Ramesh Joshi','+91-9810020005','Bisphosphonate history');

INSERT INTO dental_history (patient_id, chief_complaint, last_dental_visit, brushing_frequency, oral_hygiene, occlusion_class, periodontal_status, habits, notes) VALUES
(p1,'Crowded front teeth, wants aligners','2024-08-12','Twice daily','Good','Class I','Healthy',ARRAY['nail-biting'],'Ortho consult'),
(p2,'Sensitivity in lower right','2024-11-02','Once daily','Fair','Class II Div 1','Mild gingivitis',ARRAY['coffee'],'Suspect cervical caries'),
(p3,'Missing molar, wants implant','2025-01-20','Twice daily','Good','Class I','Generalized chronic',ARRAY[]::text[],'Implant work-up'),
(p4,'Wisdom tooth pain','2025-03-05','Twice daily','Good','Class I','Healthy',ARRAY[]::text[],'Refer for surgical extraction'),
(p5,'Loose denture','2025-02-14','Twice daily','Fair','—','Edentulous mandible',ARRAY[]::text[],'Reline or new denture');

-- Findings
INSERT INTO clinical_findings (patient_id, provider_id, finding_description, tooth_numbers, severity, status, icd10_codes, created_by, updated_by)
VALUES (p1, admin_id, 'Crowding in lower anteriors', ARRAY['31','32','41','42'], 'mild', 'active', '["K07.30"]'::jsonb, admin_id, admin_id)
RETURNING id INTO f1;

INSERT INTO clinical_findings (patient_id, provider_id, finding_description, tooth_numbers, severity, status, icd10_codes, created_by, updated_by)
VALUES (p2, admin_id, 'Class II caries on distal surface', ARRAY['46'], 'moderate', 'active', '["K02.52"]'::jsonb, admin_id, admin_id)
RETURNING id INTO f2;

INSERT INTO clinical_findings (patient_id, provider_id, finding_description, tooth_numbers, severity, status, icd10_codes, created_by, updated_by) VALUES
(p3, admin_id, 'Missing tooth - implant site', ARRAY['36'], 'na', 'active', '["K08.41"]'::jsonb, admin_id, admin_id),
(p4, admin_id, 'Impacted third molar with pericoronitis', ARRAY['48'], 'severe', 'active', '["K05.0"]'::jsonb, admin_id, admin_id),
(p5, admin_id, 'Complete edentulous mandible', ARRAY[]::text[], 'na', 'active', '["K08.1"]'::jsonb, admin_id, admin_id);

-- Clinical notes
INSERT INTO clinical_notes (patient_id, provider_id, note_type, subjective, objective, assessment, plan_text, icd10_codes) VALUES
(p1, admin_id, 'soap', 'Patient unhappy with crowded lower teeth.', 'Mild crowding 31-42, Class I molar.', 'Mild anterior crowding.', 'Aligner records, plan in 1 week.', '["K07.30"]'::jsonb),
(p2, admin_id, 'soap', 'Cold sensitivity lower right molar.', 'Class II distal caries on 46.', 'Moderate dentinal caries.', 'Composite restoration 46-DO next visit.', '["K02.52"]'::jsonb);

-- Treatment plan options
INSERT INTO treatment_plan_options (patient_id, option_name, description, status, total_estimate, finding_ids, procedures, created_by, updated_by) VALUES
(p1,'Aligner Plan A - Standard','Full clear aligner treatment, 18 months','proposed',3500,
  jsonb_build_array(f1::text),
  '[{"name":"Clear Aligners - Full Treatment","fee":3500,"qty":1},{"name":"Retainer (per arch)","fee":180,"qty":2}]'::jsonb,
  admin_id, admin_id),
(p2,'Restoration Plan','Composite restoration on 46','proposed',200,
  jsonb_build_array(f2::text),
  '[{"name":"Composite Filling - 2 surface","fee":200,"qty":1}]'::jsonb,
  admin_id, admin_id);

-- Phases
INSERT INTO phases (patient_id, phase_name, phase_order, status)
VALUES (p1,'Phase 1 - Diagnostic',1,'active') RETURNING id INTO ph1;
INSERT INTO phases (patient_id, phase_name, phase_order, status)
VALUES (p1,'Phase 2 - Aligner Therapy',2,'planning') RETURNING id INTO ph2;
INSERT INTO phases (patient_id, phase_name, phase_order, status)
VALUES (p2,'Phase 1 - Restorative',1,'active') RETURNING id INTO ph3;

INSERT INTO treatment_plans (phase_id, plan_name, plan_date, status, is_finalized, notes) VALUES
(ph1,'Diagnostic Records & Workup', CURRENT_DATE, 'published', true, 'Records, panoramic, photos'),
(ph2,'SnaponBraces Aligner Treatment', CURRENT_DATE, 'approved', true, 'Full treatment plan with retention'),
(ph3,'Composite Restoration 46', CURRENT_DATE, 'published', true, '2-surface composite');

-- Appointments
INSERT INTO appointments (patient_id, provider_id, provider_name, appointment_date, start_time, end_time, duration_minutes, status, type, room, notes) VALUES
(p1, admin_id, 'Dr. Aarav Patel', CURRENT_DATE + 2, (CURRENT_DATE + 2 + time '10:00')::timestamptz, (CURRENT_DATE + 2 + time '10:30')::timestamptz, 30, 'scheduled', 'consultation', 'Op-1', 'Aligner records'),
(p2, admin_id, 'Dr. Aarav Patel', CURRENT_DATE + 1, (CURRENT_DATE + 1 + time '11:00')::timestamptz, (CURRENT_DATE + 1 + time '11:45')::timestamptz, 45, 'scheduled', 'treatment', 'Op-2', 'Composite 46'),
(p3, admin_id, 'Dr. Aarav Patel', CURRENT_DATE + 5, (CURRENT_DATE + 5 + time '14:00')::timestamptz, (CURRENT_DATE + 5 + time '15:30')::timestamptz, 90, 'scheduled', 'surgery', 'Op-3', 'Implant placement 36'),
(p4, admin_id, 'Dr. Aarav Patel', CURRENT_DATE, (CURRENT_DATE + time '16:00')::timestamptz, (CURRENT_DATE + time '17:00')::timestamptz, 60, 'completed', 'surgery', 'Op-1', 'Surgical extraction 48');

-- Procedure records
INSERT INTO procedure_records (patient_id, provider_id, procedure_name, procedure_code, tooth_numbers, status, fee, billing_status, completed_at, completed_by, notes) VALUES
(p4, admin_id, 'Tooth Extraction - Surgical', 'D7210', ARRAY['48'], 'completed', 350, 'billed', now() - interval '2 hours', admin_id, 'Uneventful, sutures placed'),
(p2, admin_id, 'Comprehensive Oral Exam', 'D0150', ARRAY[]::text[], 'completed', 75, 'billed', now() - interval '7 days', admin_id, 'Initial visit');

-- Invoices
INSERT INTO invoices (user_id, patient_id, patient_name, invoice_number, status, amount_usd, balance_due, currency_local, items, primary_user_id)
VALUES (admin_id, p1, 'Riya Sharma', 'INV-2025-0001', 'sent', 3860, 3860, 'INR',
  '[{"name":"Clear Aligners - Full Treatment","qty":1,"unit_price":3500,"total":3500},{"name":"Retainer (per arch)","qty":2,"unit_price":180,"total":360}]'::jsonb,
  admin_id) RETURNING id INTO inv1;

INSERT INTO invoices (user_id, patient_id, patient_name, invoice_number, status, amount_usd, balance_due, currency_local, items, primary_user_id)
VALUES (admin_id, p2, 'Arjun Mehta', 'INV-2025-0002', 'paid', 275, 0, 'INR',
  '[{"name":"Comprehensive Oral Exam","qty":1,"unit_price":75,"total":75},{"name":"Composite Filling - 2 surface","qty":1,"unit_price":200,"total":200}]'::jsonb,
  admin_id) RETURNING id INTO inv2;

INSERT INTO invoices (user_id, patient_id, patient_name, invoice_number, status, amount_usd, balance_due, currency_local, items, primary_user_id)
VALUES (admin_id, p4, 'Karan Singh', 'INV-2025-0003', 'partial', 350, 150, 'INR',
  '[{"name":"Tooth Extraction - Surgical","qty":1,"unit_price":350,"total":350}]'::jsonb,
  admin_id) RETURNING id INTO inv3;

-- Receipts
INSERT INTO receipts (invoice_id, amount, payment_date, payment_method, reference_number, notes) VALUES
(inv2, 275, CURRENT_DATE - 3, 'card', 'TXN-CARD-9981', 'Paid in full at counter'),
(inv3, 200, CURRENT_DATE - 1, 'upi', 'UPI-77882211', 'Partial payment');

-- Expenses
INSERT INTO expenses (user_id, patient_id, vendor_name, category, amount, currency, description, is_billable) VALUES
(admin_id, p1, 'Snapon Labs Pvt Ltd', 'Lab Fee', 900, 'USD', 'Aligner set fabrication', true),
(admin_id, NULL, 'MediStore', 'Supplies', 60, 'USD', 'Gloves and pouches restock', false),
(admin_id, p3, 'PrecisionDental Works', 'Lab Fee', 180, 'USD', 'Crown for tooth 36', true);

-- Production jobs
INSERT INTO production_jobs (patient_id, job_type, arch, status, priority, current_stage, stage_count, created_by, expected_ship_date, material)
VALUES (p1, 'aligner', 'both', 'in_production', 'normal', 'Design', 5, admin_id, CURRENT_DATE + 14, 'PETG')
RETURNING id INTO pj1;

INSERT INTO production_jobs (patient_id, job_type, arch, status, priority, current_stage, stage_count, created_by, expected_ship_date, material)
VALUES (p3, 'crown', 'upper', 'queued', 'high', 'Prescription', 4, admin_id, CURRENT_DATE + 10, 'Zirconia')
RETURNING id INTO pj2;

INSERT INTO production_stages (job_id, stage_name, stage_order, status, started_at, completed_at) VALUES
(pj1,'Prescription',1,'completed', now() - interval '5 days', now() - interval '5 days'),
(pj1,'Scan Review',2,'completed', now() - interval '4 days', now() - interval '4 days'),
(pj1,'Design',3,'in_progress', now() - interval '2 days', NULL),
(pj1,'Print',4,'pending', NULL, NULL),
(pj1,'QC & Ship',5,'pending', NULL, NULL),
(pj2,'Prescription',1,'pending', NULL, NULL),
(pj2,'Design',2,'pending', NULL, NULL),
(pj2,'Mill',3,'pending', NULL, NULL),
(pj2,'QC & Ship',4,'pending', NULL, NULL);

-- Tasks
INSERT INTO tasks (patient_id, title, description, status, due_date, created_by, assigned_to) VALUES
(p1, 'Send aligner prescription to lab', 'Confirm 24 stages, attachments on 13 & 23', 'todo', CURRENT_DATE + 1, admin_id, admin_id),
(p3, 'Confirm CBCT for implant site 36', 'Get CBCT before next visit', 'in_progress', CURRENT_DATE + 3, admin_id, admin_id),
(p2, 'Follow up on composite 46', 'Check sensitivity 1 week post-op', 'todo', CURRENT_DATE + 7, admin_id, admin_id);

-- Communications
INSERT INTO communications (sender_id, sender_name, type, subject, message, related_type, related_id) VALUES
(admin_id, 'Inkd Admin', 'message', 'Welcome to Snapon Portal', 'Hi team — demo data loaded. Try impersonating any role.', NULL, NULL),
(admin_id, 'Inkd Admin', 'remark', 'Aligner plan ready for Riya', 'Plan uploaded; please review and approve.', 'patient', p1::text);

-- Notifications
INSERT INTO notifications (user_id, title, body, link, is_read) VALUES
(admin_id, 'Welcome to Snapon Portal', 'Demo data is loaded. Explore Patients, Billing, Production.', '/dashboard', false),
(admin_id, 'Aligner job entered production', 'Riya Sharma''s aligner job is now in Design stage.', '/production', false),
(admin_id, 'Payment received', 'Arjun Mehta paid INV-2025-0002 in full.', '/billing', true);

-- Audit log
INSERT INTO audit_logs (user_id, user_name, action, target_type, target_id, target_name, severity, details) VALUES
(admin_id, 'Inkd Admin', 'demo_seed', 'system', admin_id::text, 'Demo data seed', 'info', 'Comprehensive demo dataset loaded for testing.');

END $$;
