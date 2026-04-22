

## Adopting the lab work-order HTML — analysis & integration plan

### What's good in your uploaded HTML (worth taking)
1. **Service catalog as data** — a single `serviceCatalog` object (orthodontic + dental groups → items with `name, category, subcategory, unit, price, qtyDefault, description`). Selecting a service automatically drives qty fields, billing lines, and conditional spec sections.
2. **Single shared Palmer chart with per-tooth flag set** — `state.teeth[id] = { flags: ['missing'|'extraction'|'restrict'|'no-attach'|'ipr'|'prostho'], contexts: [serviceKey] }`. One chart, six clinically meaningful colour-coded states, tied to the active service.
3. **5-step wizard** (Intake → Services → Charting → Specifications → Billing) with persistent right-side **Order Summary** (KPIs + live billing lines + totals).
4. **Templates / quick-presets** ("Comprehensive Aligner", "Mixed Dentition Expansion", "Retainer Only", "Fixed Prostho Case") that hydrate selected services + qty + spec defaults in one click.
5. **Conditional spec cards** that only render for selected services — no irrelevant fields.
6. **Editable billing matrix** (`name | qty | unit rate | line total`) where each row is overrideable, plus order-level discount and tax-%.

### What's not good / does not fit our app
- Single-file vanilla JS, global mutable `state`, `document.getElementById`, `innerHTML` rendering, no auth, no DB, no RBAC, no audit, no realtime, no relational links.
- Hard-coded INR fees on the catalog itself — our prices live in `presets` (admin-editable) with multi-currency.
- Tooth chart geometry is a flat 16-button row per arch, not Palmer arch geometry — clashes with the unified `PalmerToothPicker` we just standardised.
- Chart "flags" are clinical findings (missing, extraction…) but stored only on the order — they should flow into `clinical_findings` so the workbench, plans, procedures, and reports stay in sync.
- No notion of patient/CRM/assignment/primary user, no tags, no attachments, no notifications, no quick capture, no kanban, no production handoff.

---

### Integration approach — adapt, don't replace

We keep our existing `CaseSubmission.tsx` as the form host (it already has CRM resolution, assignments, attachments, autosave, voice, drafts, RBAC). We **adopt the HTML's strongest patterns** as additive features behind data, not new pages.

#### 1. Service catalog → presets (no new schema)
- Already modelled: `presets.category = 'request_type' | 'fee' | 'item' | 'work_order' | 'plan_preset' | 'tax' | 'discount'`. We currently have 18 request types, 27 fees, 30 items, 33 work orders.
- **Add**: optional `presets.subcategory` (text) + `presets.applies_to` (jsonb: which dentition / arch / service group) so admins can group services in the picker exactly like the HTML's `orthodontic` / `dental` panes.
- **Seed defaults** (idempotent in `PresetForms` "Reseed defaults"): the 13 services from the HTML (`aligners, refinement, retainers, fixed_ortho, removable_ortho, indirect_bonding, crowns_bridge, implants, removable_prostho, splints_guards, waxup_mockup, models_prints, trays_jigs`) as `request_type` rows with sensible default `unit`, `unit_price`, and a `subcategory` ("Orthodontic services" / "Dental lab services").

#### 2. Multi-service selection in CaseSubmission
- We **already** have `selectedRequestTypes[]` driving line items + dynamic forms per item. What we add:
  - A **service picker grid** at the top (chip cards grouped by subcategory, qty stepper inline, base-rate badge) — visually inspired by the HTML's service-card layout.
  - Selecting a service auto-adds a `request_items` row with preset name + qty + fee, and lazy-loads the linked work-order form into the existing tab strip.
- Right-side **Order Summary panel** (sticky on desktop, collapsible drawer on mobile): selected count, qty total, arch scope, **live currency total**. Pulls from `selectedRequestTypes` × preset price, respects user currency.

#### 3. Single shared Palmer chart with clinical flags
- One `<PalmerToothPicker>` instance per case-request (replaces today's per-work-order tooth field). State stored in `case_requests.dynamic_data.tooth_chart`:
  ```jsonc
  { "11": { "flags": ["extraction"], "services": ["aligners"] }, "23": { "flags": ["ipr"] }, ... }
  ```
- Add a **flag toolbar** above the chart — Missing / Extraction / Restricted / No-attach / IPR / Restoration — same six the HTML uses, mapped to colour tokens.
- Reuse the chart in the workbench's clinical tab (today it already renders Palmer for findings); the same flag taxonomy works for both.

#### 4. Findings sync — keep modules linked (you flagged this)
When a clinician marks teeth on the chart with a flag, write a **draft `clinical_findings` row** linked to the patient (only after case conversion / when patient_id exists). Severity defaults: `extraction → severe`, `restrict → moderate`, `missing → severe`, `ipr/no-attach/restoration → mild`. The "Add to…" dropdown we shipped already supports this — extend with auto-flagging.

Result: the same charting drives **case request + finding + plan procedure + production job + invoice line**, exactly the relational ecosystem your memory document describes.

#### 5. Billing matrix
- Today our line items live in `request_items` / `case_requests.request_items` and become invoice lines on conversion. Add the editable `name | qty | rate | line total` matrix from the HTML directly to the case-request right rail. On submit, the same array hydrates the draft invoice (already done by `case-conversion.ts`).
- Currency stays per-user (USD/INR/AED…); discount + tax % override fields already exist on `invoices` (`discount_data`, `tax_data`).

#### 6. Templates / quick-presets
- Reuse `presets` rows of `category='plan_preset'` (we have 18). Add an optional **template manifest** (`presets.fields[].defaults`) so loading a plan preset hydrates: arch scope, dentition, selected services, default qty, attachment preset, IPR defaults, retainer material, etc. Surfaces as the HTML's "Load preset" button.

#### 7. ICD-10 + procedure code coverage (you flagged this)
- **`clinical_codes` table is empty in production right now.** That's why the ICD-10 picker shows nothing.
- Seed it with: 
  - **ICD-10-CM dental K00–K14** (~120 codes — caries, pulp, periodontal, gingival, malocclusion, jaw, salivary, oral mucosa).
  - **CDT 2024 procedure codes** (~700 — D0xxx diagnostic, D1xxx preventive, D2xxx restorative, D3xxx endo, D4xxx perio, D5xxx prostho, D6xxx implants, D7xxx oral surgery, D8xxx ortho, D9xxx adjunct).
  - Mark ~50 as `is_common = true` for the quick-pick row.
- Admin **add/edit/delete** UI in `PresetForms` (new "Clinical Codes" tab) — same grid pattern as other presets, with bulk CSV import for future code-set updates.

---

### Anticipated issues / limitations / advantages

| Area | Notes |
|---|---|
| **Limitations** | The HTML mutates one giant `state` object — we cannot port that. We map each concern to its right table (presets, request_items, dynamic_data, clinical_findings, invoices). |
| **Migration risk** | Existing case requests have `dynamic_data.tooth_chart` in legacy shape (an array). The migration in `CaseSubmission` already handles legacy → new; we extend the same shim. |
| **Schema additions** | Only optional/nullable: `presets.subcategory`, `presets.applies_to`. No destructive changes. Backfill via the same "Reseed defaults" button. |
| **Mobile UX** | Right-rail summary becomes a swipe-up sheet < 900px (matches the HTML's responsive break). |
| **AI** | No new AI surfaces required. Existing `extract-case-from-voice` already populates services + qty; we just pass it the new catalog. |
| **RBAC** | All additions inherit existing RLS. Editing presets/clinical codes is admin-only (already enforced). |
| **Critical issue** | `clinical_codes` is empty in prod — must seed before any ICD-10 UI is meaningful. |
| **Advantages** | One charting language across modules; same service taxonomy in case-request, plan, procedure, invoice, kanban; admin-editable everywhere; no separate "lab order" silo. |

---

### Implementation plan (4 batches, sequenced for safe verification)

**Batch 1 — Catalog & seed**
- Migration: `presets.subcategory text`, `presets.applies_to jsonb`.
- Seed: 13 service `request_type` presets from the HTML (idempotent).
- Seed: ~120 ICD-10 dental codes + ~700 CDT 2024 procedure codes into `clinical_codes`, with `is_common` flags.
- `PresetForms` gains a **Clinical Codes** tab (CRUD + CSV import) and a **Service Catalog** view grouped by subcategory.

**Batch 2 — CaseSubmission UX upgrade**
- Service picker grid at top (chip cards, qty stepper, base-rate badge, grouped by subcategory).
- Right-side sticky Order Summary panel (KPIs + editable billing matrix + totals); collapsible drawer on mobile.
- Conditional spec cards driven by linked work-order presets — only render for selected services.
- Wizard step pills (Intake → Services → Charting → Specs → Billing) optional toggle for users who prefer guided flow; existing single-page form remains the default.

**Batch 3 — Unified charting + findings sync**
- Replace per-work-order tooth fields with one `PalmerToothPicker` instance + flag toolbar (Missing / Extraction / Restricted / No-attach / IPR / Restoration).
- Persist into `case_requests.dynamic_data.tooth_chart` as the new shape; legacy shim keeps old cases readable.
- On case conversion, materialise flagged teeth into `clinical_findings` (severity mapping above), `procedure_records` for restorative flags, and propagate to plan sections — closing the loop.

**Batch 4 — Templates, billing, polish**
- Plan-preset templates load services + defaults via `presets.fields[].defaults` manifest.
- Editable billing matrix syncs with `request_items`; on conversion, lines flow into the auto-draft invoice (already wired).
- Smoke tests + `audit-report.md` update.

---

### What I need from you before starting (one decision)

The HTML defaults all prices in INR. Do you want:
1. **Per-currency presets** (one preset row per currency, admin picks at runtime), or
2. **One preset row with a base price + currency conversion** (today's pattern — multiplied by `exchange_rate`)?

If you don't reply, I'll go with **option 2** (matches the existing `invoices.exchange_rate` pattern and keeps preset CRUD simple).

