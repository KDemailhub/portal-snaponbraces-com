## Your flow vs. this app — honest comparison

**Your other app (simple, linear):**
Appointment → Patient card → Clinical → type note → "+ Procedure" popover (live search) → pick tooth → Done → invoice auto-lands in Reception → Reception bills.

**This app (rich, relational):**
Appointment → Patient → Clinical Workflow Panel with: tooth chart + Findings + Treatment Plans (with options, phases, consent) + Procedure Execution + Ledger + Voice-to-Clinical. Procedures can come from a plan, from the chart, ad-hoc, or by voice. "Generate Invoice" hands the unbilled batch to Billing. Reception finalises.

### Which is "better"?
Neither is universally better — they serve different goals:

| Need | Wins |
|---|---|
| Walk-in / single-tooth visit, "just bill it" | Your simple app |
| Ortho / multi-phase / aligners / consents / lab handoff / analytics | This app |
| Junior staff, fast training | Simple |
| Audit, RBAC, plan-vs-actual, category P&L | This app |

The current app **already supports** the simple flow — it's just buried:
- `ProcedureExecutionInline` has an **"Add procedure to ledger (no plan needed)"** collapsible row.
- Once completed → "Generate Invoice" forwards a prefilled invoice to Reception (`/billing/new?...&awaitingReception=1`).
- Tooth chart already has a quick-add procedure path.

So you don't need an overhaul — you need the **simple path to be the front door**, with the rich path one click away.

### Recommendation: keep the architecture, add a "Quick Procedure" express lane

A small, additive layer that mirrors your other app's UX without removing anything. **No schema changes. No wiring changes. No RLS changes.** It reuses the exact same insert/forward paths already in production.

---

## Plan

### 1. Add a "Quick Procedure" button on the appointment card
- On the appointment list/calendar card, add a primary button: **"Open Visit"** (already navigates to patient) + a secondary **"Quick procedure"** button.
- "Quick procedure" opens a small popover (reusing `ProcedurePickerCombobox`) directly — no need to enter the Clinical tab.
- Popover fields: live-search procedure, tooth picker (chips), qty, fee (auto from preset), one-line note.
- On submit → inserts `procedure_records` row with `status='completed'`, `billing_status='unbilled'` (same code path as today's ad-hoc form).

### 2. Make the Clinical tab's ad-hoc row open by default for follow-ups
- Today `adHocOpen` defaults to `false`. Change default to **open** when the patient has no active plan AND no in-progress procedures (otherwise stay collapsed — preserves the rich flow for plan-driven cases).
- Pure UI toggle, no logic change.

### 3. One-click "Send to Reception" after completing a procedure
- Today: complete → toast → user must scroll up → click "Generate Invoice".
- Add an inline **"Send to Reception"** button on the just-completed row (same handler as `generateInvoice`, scoped to that one procedure).
- Reception side already shows `awaitingReception=1` invoices — no change there.

### 4. Reception inbox surface (lightweight)
- Add a small **"Awaiting reception"** count badge in the top nav for users with the Receptionist/Accounts role, linking to `/billing?filter=awaiting_reception`.
- Filter already implicit via `awaitingReception=1` query string — formalise it in `BillingList`.

### 5. Document the two flows
- Add a short section to `docs/handoff.md`: "Express flow (walk-in)" vs "Plan-driven flow (ortho/multi-visit)" so staff know which path to use.

### What we are NOT changing
- No removal of Findings, Plans, Phases, Consents, Voice, Tooth Chart, Ledger.
- No DB schema changes.
- No changes to RLS, `entity_links`, events, or notifications.
- No changes to Reception/Billing internals — same prefill URL contract.

### Same-pattern improvements for other modules (optional, later)
Same principle — keep the rich flow, add an express lane:
- **Lab / Production:** "Quick job from case" button on the Case card → 1-field form (job type) → creates `production_jobs` row with sensible defaults. Today this needs 3 clicks via Case Conversion.
- **Inventory:** "Quick consume" on a production job's row → decrement BOM in one click (depends on Track C BOM table we discussed).
- **Dispatch:** "Mark shipped + notify clinic" single button on a ready job.

These are all **additive buttons over existing handlers** — zero wiring risk.

### Wiring verification checklist (before shipping each item)
- Reuse existing service functions (`createProcedureRecord`, `generateInvoice` URL contract) — do not duplicate insert logic.
- Verify realtime subscription on `procedure_records` still fires (already in place).
- Verify `edit_history`, `domain_events`, and notifications fire (they're in the existing handlers we reuse).
- Verify RBAC: `canExecuteProc` and `canForwardToInvoicing` gates already enforce roles — quick popover uses the same gates.
- Add a Playwright smoke: appointment → quick procedure → send to reception → invoice appears in `awaitingReception` list.

### Effort
Small — roughly 4–6 files touched, no migrations, no edge function changes. Can ship in one pass.
