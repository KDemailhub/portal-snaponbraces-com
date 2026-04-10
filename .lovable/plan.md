

# Comprehensive Dummy Data Seeding & Feature Enhancement Plan

## Current State
- **Database is nearly empty**: Only 1 admin user, 26 ICD-10 codes, 6 consent templates
- **13 security findings** identified (2 errors, 11 warnings)
- All tables, routes, and RBAC structure exist but have zero operational data

## What This Plan Does

### Part 1: Seed Complete Test Data (via service-role insert operations)

Since we only have 1 real auth user (admin), we'll create dummy data using that admin's `user_id` as the owner for all records. This ensures RLS compliance.

**Admin user**: `2dec0b1a-ea32-49c7-b5ac-6e123f0b8852`

#### A. CRM & Settings Entities (6 records)
- 2 Clinics: "SmileCare Dental Clinic", "BrightSmile Orthodontics"
- 2 Labs: "ProDental Lab", "AlignTech Manufacturing"
- 2 Companies: "SnapOn Braces Pvt Ltd", "OrthoStar Solutions"
- Each with contact person, email, phone, address, GST number

#### B. Patients (6 patients)
- Varied ages (8–65), genders, linked to different clinics/doctors/labs
- Mix of orthodontic and general dental cases
- Admin as `user_id`, `primary_user_id`

#### C. Medical & Dental History (6 each, one per patient)
- Varied conditions: allergies, diabetes, hypertension, pregnancy
- Dental: caries, periodontitis, malocclusion, TMJ, missing teeth

#### D. Phases & Treatment Plans (12 phases, 18 plans)
- 2 phases per patient, 1–2 plans per phase
- Statuses: draft, published, approved, ongoing, completed
- Plan dates spanning last 3 months

#### E. Plan Sections (36 sections)
- 2 sections per plan: text notes, tooth charts, photos, IPR data

#### F. Case Requests (8 requests)
- Mix of statuses: draft, pending, accepted, in_progress, completed
- Various work order types: Aligner, Crown, Retainer, Veneer

#### G. Production Jobs & Stages (6 jobs, 60 stages)
- Linked to patients and case requests
- 10 stages per job at various completion states
- Different job types: aligner, retainer, crown, bridge

#### H. Inventory Items & Transactions (10 items, 20 transactions)
- Materials: PLA filament, resin, thermoforming sheets, wires, brackets
- Stock levels, min thresholds, usage transactions linked to jobs

#### I. Invoices, Receipts & Expenses (8 invoices, 5 receipts, 6 expenses)
- Invoices linked to patients with line items, GST, merchant/client details
- Mix of statuses: draft, sent, partially_paid, paid
- Receipts linked to invoices
- Expenses: lab materials, courier, equipment

#### J. Appointments (10 appointments)
- Past and future dates, various types and statuses
- Linked to patients, admin as provider

#### K. Clinical Notes (6 SOAP notes)
- Linked to patients and appointments
- With vitals, ICD-10 codes, subjective/objective/assessment/plan

#### L. Procedure Records (8 procedures)
- Linked to patients, with tooth numbers, procedure codes
- Statuses: planned, in_progress, completed
- Fees set for billing linkage

#### M. Patient Consents (4 consents)
- Generated from templates with patient data populated
- Mix of draft and signed statuses

#### N. Tasks (6 tasks)
- Per-patient tasks: "Take impressions", "Schedule follow-up"
- Various statuses

#### O. Communications (4 messages)
- Project-scoped and direct messages

#### P. Presets (14+ presets)
- Fee presets: Consultation, Extraction, RCT, Crown, Aligner Set, Retainer
- Expense presets: Lab Materials, Courier, Equipment Maintenance
- Work order presets: Aligner Fabrication, Crown, Bridge, Veneer
- Request type presets with linked fields

#### Q. Notification & Email Templates (8 notification templates, 8 email templates)
- Events: case_submitted, plan_published, invoice_created, payment_recorded, appointment_reminder, low_stock, shipment_created, case_converted

#### R. Shipments (3 shipments)
- Linked to production jobs, various courier/tracking details

#### S. Assets (6 asset records)
- Linked to patients, tagged with clinical categories

#### T. Audit Logs (10 sample entries)
- Various actions: patient_created, plan_published, invoice_sent, etc.

### Part 2: Security Fixes (Database Migration)

1. **Fix `search_path` on 4 functions**: `enqueue_email`, `delete_email`, `read_email_batch`, `move_to_dlq` — add `SET search_path = public`
2. **Tighten notifications INSERT policy**: Change from `WITH CHECK (true)` to `WITH CHECK (auth.uid() = user_id OR has_role(auth.uid(), 'admin'))`
3. **Remove duplicate storage policies**: Drop the overly-permissive INSERT and DELETE policies on `case-files` bucket, keeping only the restrictive ones

### Part 3: Missing Features & Enhancements

1. **Finance Dashboard in Sidebar** — Currently missing nav link; add it for admin/accounts/coordinator roles
2. **PlanEditor access for doctor role** — Currently only admin/coordinator can access; doctors should edit their own plans
3. **Appointment delete policy** — No DELETE policy exists; add for admin
4. **Clinical notes delete policy** — Missing; add for admin and provider (own)
5. **Procedure records delete** — Missing; add for admin and provider
6. **Patient consents delete** — Missing; add for admin

## Files Modified

| File | Changes |
|---|---|
| Database (insert operations) | ~200 INSERT statements across all tables |
| Database (migration) | Security fixes: function search_path, RLS tightening, missing DELETE policies |
| `src/components/Sidebar.tsx` | Add Finance Dashboard link for admin/accounts/coordinator |
| `src/App.tsx` | Add `doctor` to PlanEditor allowedRoles |

## Implementation Order

1. Insert CRM entities and presets
2. Insert patients with medical/dental history
3. Insert phases, plans, plan sections
4. Insert case requests, production jobs, stages, shipments
5. Insert inventory items and transactions
6. Insert invoices, receipts, expenses
7. Insert appointments, clinical notes, procedures, consents
8. Insert tasks, communications, assets, audit logs
9. Insert notification/email templates
10. Run security migration (function fixes, RLS tightening, missing DELETE policies)
11. Fix Sidebar nav and PlanEditor RBAC

