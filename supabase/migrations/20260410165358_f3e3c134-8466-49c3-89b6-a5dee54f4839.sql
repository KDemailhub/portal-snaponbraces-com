-- Medical history
CREATE TABLE public.medical_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL,
  allergies text[] DEFAULT '{}',
  medications text[] DEFAULT '{}',
  conditions text[] DEFAULT '{}',
  blood_group text,
  bp_systolic integer,
  bp_diastolic integer,
  diabetes_status text DEFAULT 'none',
  pregnancy_status text DEFAULT 'not_applicable',
  smoking text DEFAULT 'no',
  alcohol text DEFAULT 'no',
  previous_surgeries text,
  emergency_contact_name text,
  emergency_contact_phone text,
  notes text,
  updated_at timestamptz DEFAULT now(),
  created_at timestamptz DEFAULT now(),
  UNIQUE(patient_id)
);

-- Dental history
CREATE TABLE public.dental_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL,
  chief_complaint text,
  last_dental_visit date,
  oral_hygiene text DEFAULT 'fair',
  brushing_frequency text,
  previous_treatments jsonb DEFAULT '[]',
  periodontal_status text,
  tmj_assessment text,
  occlusion_class text,
  radiograph_findings text,
  habits text[] DEFAULT '{}',
  notes text,
  updated_at timestamptz DEFAULT now(),
  created_at timestamptz DEFAULT now(),
  UNIQUE(patient_id)
);

-- Appointments
CREATE TABLE public.appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL,
  provider_id uuid NOT NULL,
  appointment_date date NOT NULL,
  start_time time NOT NULL,
  end_time time,
  duration_minutes integer DEFAULT 30,
  type text DEFAULT 'consultation',
  status text DEFAULT 'scheduled',
  room text,
  notes text,
  treatment_plan_id uuid,
  created_by uuid,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Clinical notes (SOAP)
CREATE TABLE public.clinical_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL,
  provider_id uuid NOT NULL,
  appointment_id uuid,
  note_type text DEFAULT 'soap',
  subjective text,
  objective text,
  assessment text,
  plan_text text,
  icd10_codes jsonb DEFAULT '[]',
  vitals jsonb DEFAULT '{}',
  voice_recording_url text,
  ai_generated boolean DEFAULT false,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- Procedure records
CREATE TABLE public.procedure_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL,
  appointment_id uuid,
  tooth_numbers text[] DEFAULT '{}',
  procedure_code text,
  procedure_name text NOT NULL,
  surface text,
  quadrant text,
  status text DEFAULT 'planned',
  provider_id uuid,
  assistant_id uuid,
  anesthesia_type text,
  materials_used jsonb DEFAULT '[]',
  notes text,
  start_time timestamptz,
  end_time timestamptz,
  fee numeric DEFAULT 0,
  invoice_id uuid,
  created_at timestamptz DEFAULT now()
);

-- Clinical codes reference
CREATE TABLE public.clinical_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL,
  description text NOT NULL,
  category text NOT NULL DEFAULT 'icd10',
  subcategory text,
  is_common boolean DEFAULT false
);

-- Consent templates
CREATE TABLE public.consent_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category text DEFAULT 'general',
  body_html text NOT NULL,
  fields jsonb DEFAULT '[]',
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now()
);

-- Patient consents
CREATE TABLE public.patient_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL,
  template_id uuid NOT NULL,
  generated_html text,
  procedure_id uuid,
  status text DEFAULT 'draft',
  signed_at timestamptz,
  witness_name text,
  created_at timestamptz DEFAULT now()
);

-- Enable RLS on all new tables
ALTER TABLE public.medical_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dental_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinical_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procedure_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinical_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consent_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_consents ENABLE ROW LEVEL SECURITY;

-- RLS: medical_history
CREATE POLICY "Admin full medical_history" ON public.medical_history FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));
CREATE POLICY "Provider access medical_history" ON public.medical_history FOR ALL TO authenticated
  USING (can_access_patient(auth.uid(), patient_id)) WITH CHECK (can_access_patient(auth.uid(), patient_id));

-- RLS: dental_history
CREATE POLICY "Admin full dental_history" ON public.dental_history FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));
CREATE POLICY "Provider access dental_history" ON public.dental_history FOR ALL TO authenticated
  USING (can_access_patient(auth.uid(), patient_id)) WITH CHECK (can_access_patient(auth.uid(), patient_id));

-- RLS: appointments
CREATE POLICY "Admin full appointments" ON public.appointments FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));
CREATE POLICY "Provider read own appointments" ON public.appointments FOR SELECT TO authenticated
  USING (provider_id = auth.uid() OR has_role(auth.uid(), 'coordinator') OR has_role(auth.uid(), 'receptionist'));
CREATE POLICY "Schedule appointments" ON public.appointments FOR INSERT TO authenticated
  WITH CHECK (has_role(auth.uid(), 'coordinator') OR has_role(auth.uid(), 'receptionist') OR provider_id = auth.uid());
CREATE POLICY "Update appointments" ON public.appointments FOR UPDATE TO authenticated
  USING (has_role(auth.uid(), 'coordinator') OR has_role(auth.uid(), 'receptionist') OR provider_id = auth.uid());

-- RLS: clinical_notes
CREATE POLICY "Admin full clinical_notes" ON public.clinical_notes FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));
CREATE POLICY "Provider manage clinical_notes" ON public.clinical_notes FOR ALL TO authenticated
  USING (provider_id = auth.uid()) WITH CHECK (provider_id = auth.uid());
CREATE POLICY "Staff read clinical_notes" ON public.clinical_notes FOR SELECT TO authenticated
  USING (has_role(auth.uid(), 'coordinator') AND can_access_patient(auth.uid(), patient_id));

-- RLS: procedure_records
CREATE POLICY "Admin full procedures" ON public.procedure_records FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));
CREATE POLICY "Provider manage procedures" ON public.procedure_records FOR ALL TO authenticated
  USING (provider_id = auth.uid()) WITH CHECK (provider_id = auth.uid());
CREATE POLICY "Staff read procedures" ON public.procedure_records FOR SELECT TO authenticated
  USING (can_access_patient(auth.uid(), patient_id));

-- RLS: clinical_codes
CREATE POLICY "Anyone reads codes" ON public.clinical_codes FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admin manages codes" ON public.clinical_codes FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));

-- RLS: consent_templates
CREATE POLICY "Anyone reads consent_templates" ON public.consent_templates FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admin manages consent_templates" ON public.consent_templates FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));

-- RLS: patient_consents
CREATE POLICY "Admin full consents" ON public.patient_consents FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));
CREATE POLICY "Provider manage consents" ON public.patient_consents FOR ALL TO authenticated
  USING (can_access_patient(auth.uid(), patient_id)) WITH CHECK (can_access_patient(auth.uid(), patient_id));

-- Seed ICD-10 dental codes
INSERT INTO public.clinical_codes (code, description, category, subcategory, is_common) VALUES
  ('K02.0', 'Dental caries limited to enamel', 'icd10', 'Caries', true),
  ('K02.1', 'Dental caries of dentin', 'icd10', 'Caries', true),
  ('K02.5', 'Dental caries on pit and fissure surface', 'icd10', 'Caries', true),
  ('K02.9', 'Dental caries, unspecified', 'icd10', 'Caries', true),
  ('K04.0', 'Pulpitis', 'icd10', 'Pulp/Periapical', true),
  ('K04.1', 'Necrosis of pulp', 'icd10', 'Pulp/Periapical', true),
  ('K04.7', 'Periapical abscess without sinus', 'icd10', 'Pulp/Periapical', true),
  ('K05.0', 'Acute gingivitis', 'icd10', 'Periodontal', true),
  ('K05.1', 'Chronic gingivitis', 'icd10', 'Periodontal', true),
  ('K05.2', 'Acute periodontitis', 'icd10', 'Periodontal', true),
  ('K05.3', 'Chronic periodontitis', 'icd10', 'Periodontal', true),
  ('K08.1', 'Complete loss of teeth', 'icd10', 'Tooth Loss', true),
  ('K08.4', 'Partial loss of teeth', 'icd10', 'Tooth Loss', true),
  ('K03.0', 'Excessive attrition of teeth', 'icd10', 'Wear', true),
  ('K03.1', 'Abrasion of teeth', 'icd10', 'Wear', true),
  ('K07.0', 'Major anomalies of jaw size', 'icd10', 'Orthodontic', true),
  ('K07.1', 'Anomalies of jaw-cranial base relationship', 'icd10', 'Orthodontic', true),
  ('K07.3', 'Anomalies of tooth position', 'icd10', 'Orthodontic', true),
  ('K07.4', 'Malocclusion, unspecified', 'icd10', 'Orthodontic', true),
  ('K13.0', 'Diseases of lips', 'icd10', 'Oral Mucosa', true),
  ('K13.1', 'Cheek and lip biting', 'icd10', 'Oral Mucosa', true),
  ('K12.0', 'Recurrent oral aphthae', 'icd10', 'Oral Mucosa', true),
  ('M26.6', 'Temporomandibular joint disorders', 'icd10', 'TMJ', true),
  ('S02.5', 'Fracture of tooth', 'icd10', 'Trauma', true),
  ('K00.6', 'Disturbances in tooth eruption', 'icd10', 'Development', true),
  ('K01.1', 'Impacted teeth', 'icd10', 'Development', true);

-- Seed consent templates
INSERT INTO public.consent_templates (name, category, body_html, fields) VALUES
  ('General Dental Treatment Consent', 'general', '<h2>Consent for Dental Treatment</h2><p>I, <strong>{{patient_name}}</strong>, hereby authorize Dr. <strong>{{doctor_name}}</strong> and staff to perform dental treatment as discussed.</p><p>Date: {{date}}</p><p>I understand the proposed treatment, alternatives, and risks involved.</p><br/><p>Patient Signature: ___________________</p><p>Date: {{date}}</p>', '[]'),
  ('Surgical Extraction Consent', 'surgical', '<h2>Consent for Surgical Extraction</h2><p>Patient: <strong>{{patient_name}}</strong></p><p>Tooth/Teeth: <strong>{{tooth_numbers}}</strong></p><p>Procedure: <strong>{{procedure}}</strong></p><p>I understand risks including pain, swelling, bleeding, infection, nerve damage, sinus communication, and jaw fracture.</p><br/><p>Patient Signature: ___________________</p><p>Date: {{date}}</p>', '[]'),
  ('Root Canal Treatment Consent', 'surgical', '<h2>Consent for Endodontic Treatment</h2><p>Patient: <strong>{{patient_name}}</strong></p><p>Tooth: <strong>{{tooth_numbers}}</strong></p><p>I authorize root canal treatment. I understand risks including instrument separation, perforation, incomplete treatment, and need for retreatment or extraction.</p><br/><p>Patient Signature: ___________________</p><p>Date: {{date}}</p>', '[]'),
  ('Orthodontic Treatment Consent', 'orthodontic', '<h2>Consent for Orthodontic Treatment</h2><p>Patient: <strong>{{patient_name}}</strong></p><p>I consent to orthodontic treatment including aligners/braces. I understand treatment duration is estimated and compliance is essential. Risks include root resorption, decalcification, and relapse.</p><br/><p>Patient Signature: ___________________</p><p>Date: {{date}}</p>', '[]'),
  ('Implant Consent', 'implant', '<h2>Consent for Dental Implant</h2><p>Patient: <strong>{{patient_name}}</strong></p><p>Site: <strong>{{tooth_numbers}}</strong></p><p>I authorize dental implant placement. Risks include nerve damage, sinus perforation, implant failure, infection, and need for bone grafting.</p><br/><p>Patient Signature: ___________________</p><p>Date: {{date}}</p>', '[]'),
  ('Pediatric Treatment Consent', 'pediatric', '<h2>Parental Consent for Pediatric Dental Treatment</h2><p>Child: <strong>{{patient_name}}</strong>, Age: <strong>{{patient_age}}</strong></p><p>I, the parent/guardian, authorize dental treatment for the above minor.</p><br/><p>Parent/Guardian Signature: ___________________</p><p>Date: {{date}}</p>', '[]');
