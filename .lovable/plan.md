

# Comprehensive Dental Clinic Management Application — Transformation Plan

## Summary

Transform the existing dental **lab** management system into a complete **dental clinic** management application. The current app excels at lab workflows (case requests, production pipeline, dispatch, design). This plan adds clinic-side modules: patient medical/dental history, appointment scheduling, clinical charting, procedure execution, consent forms, ICD-10 coding, AI consultation transcription, and a complete financial ledger — while preserving all existing lab vendor management, production, and billing capabilities.

---

## What Already Exists & Works Well

- **Patient/Project Management** — CRUD, phases, treatment plans, plan editor with clinical sections
- **Tooth Chart** — Interactive permanent + deciduous charting with work types
- **Audio Recorder** — Browser-based recording with Web Speech API transcription
- **Production Pipeline** — 10-stage pipeline with designer/technician assignment
- **Billing/Invoices/Receipts/Expenses** — Full billing with GST, print engine, multi-currency
- **Financial Dashboard** — Receivables, aging, client ledger
- **RBAC** — 12 roles with per-module access control
- **Communication Hub** — Project-scoped + direct messaging
- **Assets** — Tagged file management with clinical categories
- **CRM Hub** — Entity management
- **Audit Logs** — Comprehensive action tracking
- **Notifications/Email** — Template-based with transactional email

---

## New Modules & Enhancements

### 1. Patient Medical & Dental History

**New database tables:**
- `medical_history` — allergies, medications, systemic conditions, blood pressure, diabetes status, pregnancy, smoking/alcohol, previous surgeries, emergency contact
- `dental_history` — last dental visit, chief complaint, oral hygiene habits, previous treatments, radiograph findings, periodontal status, TMJ assessment, occlusion classification

**UI:** New tabs in `PatientDetail.tsx` for "Medical History" and "Dental History" with structured forms. Auto-populated in consent forms and treatment plans.

### 2. Appointment Scheduling

**New database table:** `appointments` — patient_id, provider_id (dentist), appointment_date, start_time, end_time, duration_minutes, type (consultation/procedure/followup/emergency), status (scheduled/confirmed/in_progress/completed/cancelled/no_show), room, notes, treatment_plan_id

**New pages:**
- `AppointmentCalendar.tsx` — Day/week/month calendar view with drag-to-reschedule
- `AppointmentList.tsx` — List view with search/filter/sort

**Roles:** Admin/coordinator full access; dentist sees own appointments; receptionist (new role) can schedule/reschedule; patient sees own via client portal

### 3. Clinical Charting & Procedure Execution

**New database tables:**
- `clinical_notes` — patient_id, provider_id, appointment_id, note_type (soap/progress/consultation), subjective, objective, assessment, plan_text, icd10_codes (jsonb), cpt_codes (jsonb), vitals (jsonb: BP, pulse, temp, SpO2), created_at
- `procedure_records` — patient_id, appointment_id, tooth_numbers (array), procedure_code, procedure_name, surface, quadrant, status (planned/in_progress/completed), provider_id, assistant_id, anesthesia_type, materials_used, notes, start_time, end_time, fee

**UI:** 
- SOAP note editor integrated into appointment view
- Procedure execution panel with tooth chart marking (reuse existing `ToothChartSelector`)
- Procedure site marking on tooth diagram with color-coded status
- Completion checklist per procedure

### 4. ICD-10 & Procedure Codes

**New database table:** `clinical_codes` — code, description, category (icd10/cdt/cpt), is_favorite (per-provider bookmarking)

**Seed data:** Common dental ICD-10 codes (K02.x caries, K05.x gingivitis/periodontitis, K08.x tooth loss, K13.x oral mucosa, etc.) and CDT procedure codes

**UI:** Searchable code picker with favorites, auto-suggest based on tooth chart selections

### 5. Consent Form Templates

**New database table:** `consent_templates` — name, category (general/surgical/anesthesia/orthodontic/implant/pediatric), body_html (template with placeholders), fields (jsonb), is_active

**New functionality:**
- Admin creates/edits consent form templates with placeholders: `{{patient_name}}`, `{{date}}`, `{{procedure}}`, `{{tooth_numbers}}`, `{{doctor_name}}`
- When generating for a patient: auto-fills from patient data + selected procedure
- Print-ready layout using existing print engine pattern
- Save as draft, mark as signed (with date/time stamp)
- Store signed consents in `patient_consents` table (patient_id, template_id, generated_html, status: draft/signed, signed_at, witness_name)

### 6. AI Consultation Analysis & Transcription

**Enhance existing AudioRecorder:**
- Add Lovable AI edge function `ai-clinical-notes` that takes voice transcription and generates structured SOAP notes
- Extract ICD-10 codes from transcription
- Suggest treatment plan based on findings
- Generate clinical summary from voice notes

**New edge function:** `ai-clinical-notes/index.ts` using `google/gemini-3-flash-preview` with dental-specific system prompt

### 7. Enhanced Treatment Plan Options

**Extend existing plan editor:**
- Add "Treatment Options" section type — present multiple treatment alternatives with pros/cons/cost
- Patient can approve/reject individual options
- Approved options auto-create procedure records
- Link treatment plan to appointment scheduling

### 8. Lab Vendor Management (Enhance Existing)

**Extend `settings_entities`:**
- Add `entity_type = 'lab_vendor'` with fields: specialties, turnaround_days, pricing_tier, rating
- Lab work order tracking: existing case request system serves this; add "Lab Order" tab in PatientDetail showing all case requests for that patient
- Lab receipt tracking: link receipts to case requests

### 9. Complete Financial Ledger Enhancement

**Enhance `FinancialDashboard.tsx`:**
- **Patient Account Ledger** — per-patient statement showing all charges, payments, adjustments, balance
- **Insurance tracking** (optional field on invoices) — estimated coverage, copay, claim status
- **Day Sheet** — daily summary of procedures performed, collections, adjustments
- **Monthly P&L** — revenue by procedure type, expenses by category, net income
- **Outstanding balances report** with patient contact details for follow-up

### 10. New Role: Receptionist

Add `receptionist` to `AppRole`:
- Can schedule/manage appointments
- Can view patient list (read-only clinical data)
- Can create/edit patient demographics
- Can view billing (read-only)
- Cannot access clinical notes, procedure details, or admin functions

---

## Database Migration

```sql
-- Medical history
CREATE TABLE public.medical_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL,
  allergies text[] DEFAULT '{}',
  medications text[] DEFAULT '{}',
  conditions text[] DEFAULT '{}',
  blood_group text,
  bp_systolic integer, bp_diastolic integer,
  diabetes_status text DEFAULT 'none',
  pregnancy_status text DEFAULT 'not_applicable',
  smoking text DEFAULT 'no', alcohol text DEFAULT 'no',
  previous_surgeries text,
  emergency_contact_name text, emergency_contact_phone text,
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
  subjective text, objective text, assessment text, plan_text text,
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
  surface text, quadrant text,
  status text DEFAULT 'planned',
  provider_id uuid, assistant_id uuid,
  anesthesia_type text,
  materials_used jsonb DEFAULT '[]',
  notes text,
  start_time timestamptz, end_time timestamptz,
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

-- RLS policies (admin full, providers own patients, receptionist read)
-- Medical/Dental history
CREATE POLICY "Admin full medical_history" ON public.medical_history FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));
CREATE POLICY "Provider access medical_history" ON public.medical_history FOR ALL TO authenticated
  USING (can_access_patient(auth.uid(), patient_id)) WITH CHECK (can_access_patient(auth.uid(), patient_id));

CREATE POLICY "Admin full dental_history" ON public.dental_history FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));
CREATE POLICY "Provider access dental_history" ON public.dental_history FOR ALL TO authenticated
  USING (can_access_patient(auth.uid(), patient_id)) WITH CHECK (can_access_patient(auth.uid(), patient_id));

-- Appointments
CREATE POLICY "Admin full appointments" ON public.appointments FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));
CREATE POLICY "Provider read own appointments" ON public.appointments FOR SELECT TO authenticated
  USING (provider_id = auth.uid() OR has_role(auth.uid(), 'coordinator') OR has_role(auth.uid(), 'receptionist'));
CREATE POLICY "Schedule appointments" ON public.appointments FOR INSERT TO authenticated
  WITH CHECK (has_role(auth.uid(), 'coordinator') OR has_role(auth.uid(), 'receptionist') OR provider_id = auth.uid());
CREATE POLICY "Update appointments" ON public.appointments FOR UPDATE TO authenticated
  USING (has_role(auth.uid(), 'coordinator') OR has_role(auth.uid(), 'receptionist') OR provider_id = auth.uid());

-- Clinical notes
CREATE POLICY "Admin full clinical_notes" ON public.clinical_notes FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));
CREATE POLICY "Provider manage clinical_notes" ON public.clinical_notes FOR ALL TO authenticated
  USING (provider_id = auth.uid()) WITH CHECK (provider_id = auth.uid());
CREATE POLICY "Staff read clinical_notes" ON public.clinical_notes FOR SELECT TO authenticated
  USING (has_role(auth.uid(), 'coordinator') AND can_access_patient(auth.uid(), patient_id));

-- Procedure records
CREATE POLICY "Admin full procedures" ON public.procedure_records FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));
CREATE POLICY "Provider manage procedures" ON public.procedure_records FOR ALL TO authenticated
  USING (provider_id = auth.uid()) WITH CHECK (provider_id = auth.uid());
CREATE POLICY "Staff read procedures" ON public.procedure_records FOR SELECT TO authenticated
  USING (can_access_patient(auth.uid(), patient_id));

-- Clinical codes (everyone reads)
CREATE POLICY "Anyone reads codes" ON public.clinical_codes FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admin manages codes" ON public.clinical_codes FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));

-- Consent templates
CREATE POLICY "Anyone reads consent_templates" ON public.consent_templates FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admin manages consent_templates" ON public.consent_templates FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));

-- Patient consents
CREATE POLICY "Admin full consents" ON public.patient_consents FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin')) WITH CHECK (has_role(auth.uid(), 'admin'));
CREATE POLICY "Provider manage consents" ON public.patient_consents FOR ALL TO authenticated
  USING (can_access_patient(auth.uid(), patient_id)) WITH CHECK (can_access_patient(auth.uid(), patient_id));

-- Seed common ICD-10 dental codes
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
  ('K01.1', 'Impacted teeth', 'icd10', 'Development', true)
ON CONFLICT DO NOTHING;

-- Seed consent templates
INSERT INTO public.consent_templates (name, category, body_html, fields) VALUES
  ('General Dental Treatment Consent', 'general', '<h2>Consent for Dental Treatment</h2><p>I, <strong>{{patient_name}}</strong>, hereby authorize Dr. <strong>{{doctor_name}}</strong> and staff to perform dental treatment as discussed.</p><p>Date: {{date}}</p><p>I understand the proposed treatment, alternatives, and risks involved.</p><br/><p>Patient Signature: ___________________</p><p>Date: {{date}}</p>', '[]'),
  ('Surgical Extraction Consent', 'surgical', '<h2>Consent for Surgical Extraction</h2><p>Patient: <strong>{{patient_name}}</strong></p><p>Tooth/Teeth: <strong>{{tooth_numbers}}</strong></p><p>Procedure: <strong>{{procedure}}</strong></p><p>I understand risks including pain, swelling, bleeding, infection, nerve damage, sinus communication, and jaw fracture.</p><br/><p>Patient Signature: ___________________</p><p>Date: {{date}}</p>', '[]'),
  ('Root Canal Treatment Consent', 'surgical', '<h2>Consent for Endodontic Treatment</h2><p>Patient: <strong>{{patient_name}}</strong></p><p>Tooth: <strong>{{tooth_numbers}}</strong></p><p>I authorize root canal treatment. I understand risks including instrument separation, perforation, incomplete treatment, and need for retreatment or extraction.</p><br/><p>Patient Signature: ___________________</p><p>Date: {{date}}</p>', '[]'),
  ('Orthodontic Treatment Consent', 'orthodontic', '<h2>Consent for Orthodontic Treatment</h2><p>Patient: <strong>{{patient_name}}</strong></p><p>I consent to orthodontic treatment including aligners/braces. I understand treatment duration is estimated and compliance is essential. Risks include root resorption, decalcification, and relapse.</p><br/><p>Patient Signature: ___________________</p><p>Date: {{date}}</p>', '[]'),
  ('Implant Consent', 'implant', '<h2>Consent for Dental Implant</h2><p>Patient: <strong>{{patient_name}}</strong></p><p>Site: <strong>{{tooth_numbers}}</strong></p><p>I authorize dental implant placement. Risks include nerve damage, sinus perforation, implant failure, infection, and need for bone grafting.</p><br/><p>Patient Signature: ___________________</p><p>Date: {{date}}</p>', '[]'),
  ('Pediatric Treatment Consent', 'pediatric', '<h2>Parental Consent for Pediatric Dental Treatment</h2><p>Child: <strong>{{patient_name}}</strong>, Age: <strong>{{patient_age}}</strong></p><p>I, the parent/guardian, authorize dental treatment for the above minor.</p><br/><p>Parent/Guardian Signature: ___________________</p><p>Date: {{date}}</p>', '[]')
ON CONFLICT DO NOTHING;

-- Add receptionist to recognized roles
-- (No schema change needed — user_roles.role is text, just add via create-user)
```

---

## New Pages & Components

| New File | Purpose |
|---|---|
| `src/pages/AppointmentCalendar.tsx` | Day/week view scheduler with appointment cards |
| `src/pages/ClinicalNotes.tsx` | SOAP note editor with ICD-10 picker and AI transcription |
| `src/pages/ConsentForms.tsx` | Template manager + patient consent generation/print |
| `src/pages/ProcedureExecution.tsx` | Procedure tracking with tooth chart marking |
| `src/components/MedicalHistoryForm.tsx` | Structured medical history form |
| `src/components/DentalHistoryForm.tsx` | Structured dental history form |
| `src/components/ICD10Picker.tsx` | Searchable ICD-10 code selector with favorites |
| `src/components/SOAPNoteEditor.tsx` | SOAP note structured editor |
| `src/components/ConsentFormPrint.tsx` | Print-ready consent with patient data |
| `supabase/functions/ai-clinical-notes/index.ts` | AI analysis of voice transcription → SOAP notes + ICD-10 codes |

## Modified Existing Files

| File | Changes |
|---|---|
| `src/hooks/useRole.tsx` | Add `receptionist` to `AppRole`, add `isReceptionist`, `isDentist` (alias for doctor) |
| `src/App.tsx` | Add routes: `/appointments`, `/clinical-notes/:id`, `/consent-forms`, `/procedures` |
| `src/components/Sidebar.tsx` | Add "Clinical" section with Appointments, Consent Forms links |
| `src/components/BottomNav.tsx` | Add Appointments tab for clinical roles |
| `src/pages/PatientDetail.tsx` | Add tabs: Medical History, Dental History, Procedures, Consents, Appointments |
| `src/pages/FinancialDashboard.tsx` | Add Day Sheet, procedure-based revenue breakdown |
| `src/components/AudioRecorder.tsx` | Add "AI Analyze" button that sends transcription to `ai-clinical-notes` function |
| `src/components/CreateUserDialog.tsx` | Add `receptionist` and `dentist` role options |
| `src/pages/Index.tsx` | Route `receptionist` to appointments view |
| `src/pages/ClientDashboard.tsx` | Add upcoming appointments section |

---

## RBAC Matrix Update

```text
Module              | admin | dentist | coordinator | receptionist | accounts | client
--------------------|-------|---------|-------------|--------------|----------|-------
Appointments        | full  | own     | full        | full         | —        | own
Clinical Notes      | full  | own     | read        | —            | —        | —
Procedures          | full  | own     | read        | —            | —        | summary
Medical History     | full  | own-pts | read        | read         | —        | own
Consent Forms       | full  | own-pts | read        | print        | —        | own
ICD-10 Codes        | manage| read    | read        | —            | —        | —
Day Sheet           | full  | own     | full        | —            | full     | —
```

---

## Implementation Order

1. **Database migration** — Create all new tables, RLS, seed ICD-10 codes + consent templates
2. **Role updates** — Add `receptionist` to role system, update CreateUserDialog
3. **Medical/Dental History** — Components + PatientDetail integration
4. **Appointment Scheduling** — Calendar page + routes
5. **Clinical Notes & SOAP Editor** — With ICD-10 picker
6. **AI Clinical Notes** — Edge function + AudioRecorder integration
7. **Procedure Execution** — Tooth chart-linked procedure tracking
8. **Consent Forms** — Template management + patient consent generation + print
9. **Financial enhancements** — Day sheet, procedure revenue
10. **Navigation & RBAC wiring** — Sidebar, routes, role-based access

