

# Help icon, Resources rebrand, navigation consistency & app sweep

A focused, multi-part pass. Grouped by area; each item is small and surgical so the app stays stable and fast.

## 1. Help icon — always reachable

**Problem:** The header `?` is hidden when a page doesn't render `<Header />` (e.g. `CommandHub`, `CaseGraph`, full-screen pages), so users can't find it.

**Fix:** Move the help trigger into the always-on `FloatingDock` (already shown on every authenticated page).

- Add a small `?` button to `FloatingDock`, stacked **below** the Command Center sparkle button (bottom-right column). Same circular style.
- Clicking it opens `<VisualGuidePane>` with `currentRoute = location.pathname` for module-aware filtering.
- Keep the existing header `?` in `Header.tsx` (works on pages that use it) — no duplicate when both visible because dock is the canonical entry.
- Hidden on the same auth/kiosk/share routes the dock already excludes.

## 2. Rename "Ask the Brain" → "Resources" + smarter answers

**Files:** `BrainQueryWidget.tsx`, `intent-chips.ts`, `CommandCenter.tsx`, `CommandHub.tsx` greeting copy, `Dashboard.tsx` blurb, `intent-registry.ts` (keep intent key `brain_query` internally — only labels change).

- Strip the user-facing line *"grounded — no hallucinations"*. Replace with a clean header: **"Resources"** + small subtitle *"Search your uploaded knowledge & navigate."*
- All chip labels currently saying "Ask the Brain" → **"Resources"**.
- Widget upgrades:
  1. **Dual-mode answer.** On submit, run two lookups in parallel:
     - `kb-query` edge fn (existing RAG over `kb_chunks`).
     - Local `matchCatalogue(query)` from `nav-catalogue.ts` to suggest *navigation hits* (modules, patient tabs, actions, reports).
  2. **Result panel** shows two sections when present:
     - **Answer from your knowledge** (RAG result + citations as chips that open the source doc via signed URL).
     - **Jump to** — clickable nav suggestions (e.g. "Open Billing", "View Inventory") routing through `resolveRoute`.
  3. When the KB is empty AND no nav hits → friendly message: *"No matching content yet. Try a different word, or ask an admin to add resources."* (Admin still sees the `/agent/ingest` link.)
  4. Tokenisation already done in `kb-query` — no schema change. Word indexing on ingest already happens via `kb_chunks`.

- **No new AI calls** beyond the existing `kb-query` (which itself calls Lovable AI Gateway only when chunks match). Speed unaffected.

## 3. Consistent "Back" navigation everywhere

**Problem:** Some pages (notably the relational graph from the main page) only offer Home, not Back; others use `navigate(-1)`; others use `navigate('/')`. Inconsistent on mobile especially.

**Fix:** Standardise via a tiny shared component.

- New `src/components/BackButton.tsx`: renders an `ArrowLeft` icon-button that uses `navigate(-1)` when history exists (`window.history.length > 1`), else falls back to a configurable `fallback` route (default `/`). Includes `aria-label="Back"`.
- Audit & swap in these pages currently missing a Back affordance or using inconsistent patterns:
  - `CaseGraph.tsx` — already uses `navigate(-1)`; replace with `<BackButton />` for consistency.
  - `CommandHub.tsx` — add `<BackButton fallback="/" />` in top-left when `history.length > 1` (so users opened from a deep link still get Home).
  - `PatientDetail.tsx`, `TeamManagement.tsx`, `PlanEditor.tsx`, `ProcedureExecution.tsx`, `Settings.tsx`, `AdminVisualGuides.tsx`, `AgentIngest.tsx`, `Inventory.tsx`, `Billing.tsx`, `BillingList.tsx`, `Inbox.tsx`, `Notifications.tsx`, `Analytics.tsx`, `AuditLogs.tsx`, `AdminExports.tsx`, `AdminArchives.tsx`, `Profile.tsx` — replace ad-hoc back arrows with `<BackButton />`.
- Mobile-specific: ensure the Back button is visible (not collapsed under "More") on every page header.

## 4. "Build Report" — keep, clarify, link

**What it does today:** `ReportBuilderWidget` runs a schema-locked, allowlisted query against any whitelisted table (invoices, expenses, receipts, patients, cases, production_jobs, etc.), supports filters/date range/aggregates, renders a table, and exports CSV. Optionally accepts a natural-language question that calls `classify-intent` in `report_mode` to produce a safe spec.

**Improvements:**
- Rename label everywhere from "Build Report" → **"Reports"** (chip + widget header). Subtitle: *"Pick an entity or ask a question (e.g. 'revenue by clinic last quarter'). Read-only, exportable."*
- Add a **"Save as preset"** button → stores the current `ReportSpec` in a new `report_presets` table (admin/own scoping), surfaced in a `Select` for one-click reuse.
- Add **chart toggle** (table / bar / line) using existing `recharts` already in bundle.
- Add **"Open full page"** link → routes to `/finance` (already in `INTENT_ROUTES`) preserving the current spec via URL param.

> *Migration:* `report_presets(id, name, owner_id, spec jsonb, is_shared, created_at)` with RLS: owner read/write own; admins read/write all; `is_shared=true` readable by authenticated.

## 5. Application-wide sweep (focused, low-risk)

Performed as a single scripted audit pass. Each finding fixed only if low-risk and within scope; risky ones logged in a follow-up note for your approval.

**Wiring & relational integrity**
- Verify every list page (`Billing`, `BillingList`, `ExpensesList`, `ReceiptsList`, `SubmittedCases`, `Inventory`, `Inbox`, `Notifications`, `AuditLogs`, `GlobalAssets`) has an `<ExportMenu />` and a `<BackButton />`.
- Confirm relational badges (`RelationalChip`) open `RelationalPreviewDrawer` on Billing/Receipts/Expenses/Production lists; add where missing on Inventory and Notifications.
- Ensure `ProtectedRoute` wraps every `/admin/*` route; admin-only pages currently relying on in-page redirects (`AdminVisualGuides`, `AgentIngest`) get hardened.

**Redundancy / cleanup**
- Delete `src/pages/CommandCenter.tsx` once `command_hub` flag is on by default (kept as fallback today). Or keep but remove the duplicate "Ask the Brain" code now superseded by the Resources widget.
- Consolidate three near-identical "back arrow" snippets into the new `<BackButton />`.
- Remove the dead `INTENT_ROUTES.brain_query: '/agent/ingest'` redirect for non-admins (gated route already; just hide from chip when not admin).

**Performance**
- Verify all heavy widgets use `lazy()` (spot-check `BrainQueryWidget`, `ReportBuilderWidget` — already lazy). No change needed.
- `Header.tsx` quick-nav fetches 50 patients + 30 requests on every open — switch to `useQuery` with `staleTime: 60_000` to avoid re-fetch.
- `useAssetUrl` cache TTL is fine; no change.

**Security**
- Run the security linter post-migration.
- Confirm `visual_guides` RLS denies anonymous; `report_presets` RLS scoped to owner/admin/shared.
- Confirm no client-side admin checks bypass: `isAdmin` always paired with server-side RLS.
- Storage prefix `visual-guides/` under `case-files` bucket — ensure signed URLs only (already using `getAssetUrl`).

**Bugs spotted to fix in this pass**
- `BrainQueryWidget` doesn't show citation links — the widget receives them but discards. Wire citations into the new Resources panel.
- Mobile Header "More" popover hides Sign-out on small screens but the dedicated mobile sign-out exists in `MoreDrawer` only when navigating via BottomNav — duplicate UX. Keep the Header popover; remove duplicate from `MoreDrawer`.

## What I'm NOT doing in this pass (out of scope, listed for transparency)
- Deep refactors of state management, routing topology, or module re-orgs.
- New AI providers, embeddings/pgvector swap (already noted as M2.5).
- Redesign of dashboards or the Command Hub layout.
- Changing the public-share / kiosk surfaces (security-sensitive).

## One question before I implement

I have one ambiguity to resolve so I don't over- or under-deliver on item **5 (app-wide sweep)**:

**How aggressive should the sweep be?**
- **(A) Conservative — apply only the named fixes above.** Fastest, zero behavioural surprises.
- **(B) Conservative + audit report.** Apply named fixes, plus generate a written audit (no code changes) of every other inconsistency / risk found, for you to approve next round.
- **(C) Aggressive — apply named fixes AND auto-fix anything safe found during the sweep** (extra `<BackButton />` insertions, missing RLS policies, dead code, slow re-renders). Riskier but most thorough.

If you don't reply, I'll default to **(B)** — apply the explicit fixes and hand you a clear audit list.

