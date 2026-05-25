## Goal

Three coordinated cleanups + one bulk import:

1. Delete demo "projects" (patients) except **Anisa Omary**, **Liam Hayes**, **MUGULUSI CEASER NTENDE**.
2. Wipe existing service/case presets and seed the 25 services from `Services.xlsx`.
3. Bulk-import 69 paid invoices from `export_invoice_payments…csv`, auto-creating any missing target (clinic / doctor / lab / individual) as both a `settings_entities` row **and** a dummy auth user so the invoice can be owned.

---

## 1 · Purge dummy projects

Delete these 4 patients (cascades phases, plans, jobs, invoices, receipts, tasks, etc. — verified by FK):

- `[DEMO] Aarav Sharma`
- `[DEMO] Priya Iyer`
- `[DEMO] Rohan Kapoor`
- `[DEMO] Neha Reddy`

Keep the 3 real ones untouched.

## 2 · Reset service presets

Current `presets` table has **56 rows, all type `case`** (mix of services, discounts, taxes, shipping). User asked to "remove all services and add these in presets". I will:

- **Delete all 56 existing preset rows** (full wipe — they're demo seed data, no live FKs from real invoices since real invoices haven't been imported yet).
- **Insert 24 new presets** from `Services.xlsx` (skipping the 1 NaN row, deduping DMLS entries):

| name | fee_usd |
|---|---|
| Single arch Aligner Plan | 100 |
| Refinement | 25 |
| Reboot | 50 |
| Both Arches Aligner Plan | 150 |
| Orthodontic Cephalometric and Photographic Analysis | 15 |
| Orthodontic Model Analysis | 15 |
| Orthodontic Diagnosis Package (Ceph + Photo + Model) | 30 |
| Orthodontic Appliance Design B (Twin Block) | 75 |
| Orthodontic Appliance Design C (per arch) | 30 |
| Orthodontic Appliance Design A (IDB / VTO) | 90 |
| Make Aligner 0.6 + 0.75 mm (2 trays) | 17 |
| Make 0.75 mm tray PET | 14 |
| Make Aligner 0.5 + 0.6 + 0.75 mm (3 trays) | 20 |
| Make Aligner copolymer/layered | 17.5 |
| edukD | 0 |
| Self Ligating Brackets (6-6) | 30 |
| Orthodontic Diagnosis Package + 3D simulation | 45 |
| Zr design | 25.5 |
| DMLS | 17 |
| PFT Titanium bridge design | 29 |
| Zr design Premium Plus | 37 |
| Case Discussion | 0 |
| Veneers | 28 |

All seeded with `type='service'`, `applicable_modules=['clinical','financial','production']`, `active=true`, `unit_price = fee_usd`.

## 3 · Create missing entities + dummy users

Unique invoice targets in the CSV → 13 distinct payers. Classification:

| Target | Type | Dummy email |
|---|---|---|
| Pan Dental Surgery | clinic | pandental@dummy.local |
| Elite Dental Clinic | clinic | elite@dummy.local |
| Empire Dental Clinic | clinic | empire@dummy.local |
| Whitestone Dental | clinic | whitestone@dummy.local |
| The Esthetic Zone | clinic | estheticzone@dummy.local |
| Mr. Emmanuel Sezarius | doctor | emmanuel.sezarius@dummy.local |
| Mr. Pan Dental Admin Pan Dental | doctor | pandental.admin@dummy.local |
| Mr. Kartik D | doctor | kartik.d@dummy.local |
| Anand rana | doctor | anand.rana@dummy.local |
| Dharmendrasinh Rana | doctor | dharmendrasinh.rana@dummy.local |
| Hasnein Rashid | doctor | hasnein.rashid@dummy.local |
| 1V5223617B163852X (PayPal ref) | skip — collapse onto Pan Dental Surgery (inv_1) | — |

For each:
- Insert/upsert into `settings_entities` (entity_type = clinic|doctor).
- Create auth user via service-role admin API with the dummy email + random password + `email_confirm=true`, role = `clinic` or `doctor`, plus a `user_assignments` row linking the user to that entity. User is told to update the email later.

Existing `Pan Dental Surgey` lab row will be renamed to `Pan Dental Surgery` (typo fix) and a clinic-type entity added separately.

## 4 · Import invoices + receipts

69 payment rows (1 collapsed) → 50 unique invoice numbers. Logic:

- For each unique `inv_xxx`, insert one `invoices` row with `invoice_number = inv_xxx`, `display_id = #inv_xxx`, `patient_name = target`, `patient_id = NULL` (these are direct billings, not tied to a patient project), `user_id = primary_user_id = <dummy user for that target>`, `amount_usd = sum of payments`, `currency_local = 'USD'`, `status = 'paid'` (or `partial` if multi-row totals), `balance_due = 0`, `items = [{ description: 'Imported from legacy export', qty: 1, unit_price: amount }]`, `created_at = earliest payment date`.
- For each payment row, insert a `receipts` row with `amount`, `payment_date`, `payment_method` (normalized: Bank Transfer → bank_transfer, Cash → cash, UPI → upi, Check → check, Credit Card → card), `reference_number = receipt URL tail`, `notes = 'Imported · ' + Gateway`.
- Multi-payment invoices (e.g. inv_202463, inv_202464, inv_22) aggregate.

## 5 · Verification

After execution, report counts: deleted patients, deleted/added presets, created entities, created users, imported invoices, imported receipts, and total paid amount per target. Surface any failed rows.

## Technical details

- DB writes are split correctly: schema unchanged → use `supabase--insert`; auth user creation needs service role → run via `supabase--migration` for SQL pieces and inline psql for the rest.
- Dummy users are flagged with `password_hint = 'Imported — please reset'` in `profiles`.
- All `case`-type preset deletions and reinserts happen in one transaction.
- Invoice `user_id` cannot be null and references `auth.users`; that's why each target gets a real auth user (not just an entity row).
- No code changes required — purely a data operation.

## Open question

The CSV only contains payment totals, not the line-item breakdown per invoice. **I will record each invoice as a single line `"Imported from legacy export"` totaling the paid amount.** If you want me to instead leave `items` blank or stub each as `"Service"`, say so before approval — otherwise I'll proceed with the single-line approach.
