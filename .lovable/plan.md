## Quick answers to your direct questions

**FAB** = the round "+" Floating Action Button at bottom-right (`src/components/FloatingDock.tsx`). It opens **Quick Capture** (voice / photo / doc / note) and is the same surface that hosts Scan QR, Quick Find, Command Center and Help. On mobile it collapses to one capture button + a tools toggle; on desktop the full vertical stack is always visible.

**Global AI intake** = Quick Capture → `ai-capture-review` edge function → Gemini classifies the blob → returns structured suggestions (patient match, intent, draft fields). Today the FAB writes the capture row, but the **Inbox row's "Review with AI" action is not wired**, so users can't actually accept/apply the AI proposal. The dialog `AICaptureReviewDialog.tsx` exists; only the inbox card action and the "apply" path back to the target module are missing.

**Vendor Performance** — page (`/admin/vendor-performance`) and service exist and are functional (reads `vendor_orders` + `device_lots`); it just has **no entry point**. It belongs under **CRM Hub → Vendors tab** for accounts/admin (and a sidebar item under "Production" for accounts/admin).

**Knowledge Base ingest** = admin-only RAG store (`kb-ingest` / `kb-query` edge functions). Purpose: feed manuals, SOPs, and old case PDFs so the in-app "Brain" widget and `SuggestReferencesButton` can answer staff questions and recommend references inside Plans/Findings. It needs a **Settings → Knowledge Base** page (upload, list, re-index, delete) — currently there is no admin UI.

**Aligner backtrack/fast-track** — UI lives inside `AlignerManageWidget` (the widget rendered in `PatientAlignersTab`). The Patient **Timeline** tab does not currently link aligner-state events back to the manage widget. Fix = render `RelationalChip` for aligner events with a "Manage aligners" CTA jumping to `?tab=aligners`.

**Critical Transitions Ledger** — table + writer exist (`critical_transitions`, `src/lib/critical-transitions.ts`); no viewer. Add a read-only admin page `/admin/critical-transitions` (filter by patient/type/date).

**Visual Guides admin** — page exists and IS linked from sidebar (`/admin/visual-guides` line 197). Confirmed wired. No action needed there.

**Proactive Nudges** — `useProactiveNudge` reads top open `agent_alert` and the chip glows in `ContextChips`. Today it has no **dismiss** path and the alert producer (`agent-pulse-monitor`) only inserts; nudges never auto-resolve. Fix = add a dismiss button on the chip glow + mark the alert resolved.

**Plan↔Invoice↔Production wiring** — `CreateInvoiceFromPlanButton` is in place and used in `PatientDetail`. Need to re-verify: (a) Billing page reads `?planId=` and shows the Plan chip (already done in last loop), (b) production-job auto-invoice trigger fires once and links back to the plan, (c) PatientDetail "Bill this case" still passes phase/plan IDs.

---

## The bigger ask: role-based wiring sweep

The app already has two layers of access control:

```text
Role gate (useRole flags)  →  Permission gate (usePermissions.can(module, action))
```

But sidebar / page / FAB visibility is hand-wired per file, so drift exists:
- Dispatch user sees Quick Capture inbox showing clinical captures (no role-scoped filter)
- Receptionist role has no path to Appointments/Patient Detail (sidebar gate excludes)
- Admin-only items (KB ingest, Critical Transitions, Vendor Performance) have no entry
- FAB Quick Capture target hint isn't role-aware (clinical hint shown to dispatch)

The plan below fixes the missing surfaces AND rationalises the role × module matrix in one pass.

---

## Plan

### Step 1 — Canonical role × module matrix (single source of truth)
Create `src/lib/role-modules.ts` that returns, for a given role, the set of modules it can see in nav and the **default capture target** for that role. Sidebar, MoreDrawer, FloatingDock, RoleHome and ProtectedRoute all consume this file (today each has its own `isAdmin || isFoo` literal).

Matrix (V = view, E = edit, A = approve, — = hidden):

```text
                    admin doctor clinic lab production dispatch designer coord  c.agent accounts sales recept patient
Patients/Plans       E    E      V      —    V          —        V        E      E       V        V     V      own
Clinical/Procedures  E    E      —      —    —          —        —        E      —       —        —     —      —
Appointments         E    E      V      —    —          —        —        E      —       —        —     E      own
Cases/Submission     E    V      E      V    V          V        V        E      E       —        E     E      —
Kanban               E    V      —      —    V          V        V        E      E       —        E     —      —
Production           E    —      V      V    E          V        E        E      —       V        —     —      —
Dispatch             E    —      V      V    V          E        —        E      —       V        —     —      —
Inventory            E    —      —      V    E          V        V        E      —       E        —     —      —
Billing              E    V*     V      V    —          —        —        E      V       E        V     V      own
Finance Ledger       E    —      —      —    —          —        —        V      V       E        —     —      —
CRM Hub              E    V      V      V    —          —        —        E      E       V        E     V      —
Vendor Performance   E    —      —      —    —          —        —        —      —       E        —     —      —
Comms/Messages       E    E      E      E    E          E        E        E      E       E        E     E      own
Quick Capture        E    E      E      E    E          E        E        E      E       E        E     E      —
Knowledge Base       E    V      —      —    —          —        —        V      V       —        —     —      —
Audit Logs           E    —      —      —    V          —        —        V      —       V        —     —      —
Critical Transitions E    —      —      —    —          —        —        —      —       —        —     —      —
Settings/Presets/Team E   —      —      —    —          —        —        —      —       —        —     —      —
Visual Guides admin  E    —      —      —    —          —        —        —      —       —        —     —      —
```
* doctors: own clinic invoices only.

A migration aligns `role_permissions` rows to this matrix so server-side `has_permission` mirrors the UI; the sidebar then uses `can(module,'view')` exclusively (no role literals).

### Step 2 — Wire the missing entry points
- **Sidebar**: add for accounts/admin → `/admin/vendor-performance` (Production group), `/settings#knowledge-base` (admin), `/admin/critical-transitions` (admin), and a **Receptionist** group (Appointments, Kiosk Check-in, Patient Directory).
- **CRM Hub**: add **Vendors** tab listing vendor orders + a "Performance" link.
- **Settings**: add **Knowledge Base** section (upload PDF/MD, list, re-ingest, delete; calls `kb-ingest`). Admin only.
- **AdminCriticalTransitions** new page: filter by patient/type/date, paginated, read-only.
- **Patient Timeline tab**: when a row is `aligner.*` add a "Manage aligners" button → `?tab=aligners`.
- **Quick Capture Inbox row**: add **"Review with AI"** action that opens `AICaptureReviewDialog` (already exists) and on apply, navigates to the resolved target.
- **FloatingDock**: derive the Quick Capture `targetHint` from the user's role when the current route is generic (clinical default for doctor/coord, production for production/dispatch, etc.).
- **Proactive Nudges**: add dismiss × on the glow chip; on click insert `resolved_at` on the `agent_alert`.

### Step 3 — Re-verify Plan↔Invoice↔Production
- Confirm `CreateInvoiceFromPlanButton` is the single entry from PatientDetail and Plan Editor (remove any stale handlers).
- Confirm `/billing/new?planId=…` populates phase/patient/plan and renders the Plan chip on save.
- Confirm the `auto_create_invoice_on_job_completion` trigger sets `plan_id`/`phase_id` on the draft invoice.
- Add a regression test (vitest) that resolves the chain `plan → production_job → invoice` for one fixture patient.

### Step 4 — Per-role smoke checks (manual + automated)
For each of the 13 roles, RoleHome should land on its dashboard and the sidebar should match the matrix. Add a small `src/test/role-nav.test.ts` that renders Sidebar with each role mocked and asserts the visible link set.

### Technical notes
- Permissions data model is unchanged; we only **align** `role_permissions` rows and stop using role literals at the UI layer.
- All new admin pages reuse `ProtectedRoute requireAdmin`.
- Knowledge Base UI calls `kb-ingest` / `kb-query` (already deployed); no new edge functions.
- New page count: 2 (`AdminCriticalTransitions`, KB section inside Settings).
- New components: `RoleAwareCaptureHint`, `AICaptureReviewAction` (inbox row).
- DB migrations: 1 to align role_permissions; no schema changes.

### Out of scope (call out, not building now)
- Visual Guides admin link (already wired).
- Replacing role flags inside business-logic services (only nav/UI layer in this pass).
- Patient-portal redesign.

---

Approve this and I'll execute Steps 1→4 in order, with the role-permissions migration and `role-modules.ts` first so the rest of the wiring becomes mechanical.