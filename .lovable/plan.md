

## Generative Navigation + Holistic Reports Pass

Make Quick Find a self-suggesting navigator and add unified exports + analytics across every module. All additive — nothing existing breaks.

**Defaults locked in** (you can override): SheetJS lazy-loaded for Excel · RLS-scoped analytics for non-admins · print-stylesheet PDF for list exports.

---

### Part 1 — Generative Navigation ("self-help" Quick Find)

1. **Module catalogue** `src/lib/nav-catalogue.ts` — single source of truth registering every navigable surface as `{ id, label, keywords[], route, group, requiresPatient, suggests[] }`. Covers patient workbench tabs (Workbench, Medical, Dental, Clinical, Assets, Plans, Aligner Tracking, Execution, Billing-for-patient), top-level modules (Billing, Expenses, Receipts, Inventory, CRM, Production, Dispatch, Reports, Messages, Notifications, Appointments, Kanban, Graph, Analytics), and report shortcuts (Financial, Patient, Aligner Adherence, Production Throughput).
2. **Local fuzzy matcher** `matchCatalogue(query)` — tiny scorer over keywords + label, no dependency, <1ms. Runs **before** any RPC.
3. **Grouped HubLiveSearch** — three sections in one dropdown:
   - **Suggestions** (catalogue, instant, zero network)
   - **Records** (existing `hub_search` RPC results)
   - **Next steps** — context-aware actions for the highlighted row. Patient highlighted → "Open workbench · Aligner tracking · Billing · Messages · Generate report". Module highlighted → relevant sub-options.
4. **Two-step picker for ambiguous intents.** Picking a module that needs a patient (e.g. "Aligner Tracking") morphs the dropdown into "Which patient?" — same RPC, scoped to patients only. Same drop-down chrome, no new screens. Esc steps back; breadcrumb shown at top.
5. **Catalogue-driven routing.** Replace hand-coded `moduleRoutes` in `CommandHub.tsx` and `intent-parser.ts`'s `moduleMap` with `nav-catalogue.ts` lookups. Less drift, more keywords.
6. **Patient sub-route deep-links.** Catalogue entries for workbench tabs route to `/patient/{id}#aligner`, `#clinical`, `#assets`, etc. (PatientDetail already supports tab hashes).
7. **Recents persistence.** Last 50 picks stored in `sessionStorage`; surfaced as a "Recents" group when query is empty.

### Part 2 — Holistic Export Engine

8. **Universal exporter** `src/lib/exporters.ts` with three pure functions:
   - `toCsv(rows, columns)` — pure JS, no dependency
   - `toJson(rows)` — `JSON.stringify` with a download trigger
   - `toXlsx(rows, columns, sheetName)` — **lazy-loads SheetJS** from CDN on first use (zero impact on initial bundle)
   - PDF reuses existing print engine (`exportCasePdf` pattern → generic `exportListPdf(title, columns, rows)`)
9. **`<ExportMenu>` component** — single dropdown button (CSV / Excel / JSON / PDF) wired into Billing, Expenses, Receipts, Inventory, Patients, Production, Dispatch, Appointments, Audit Logs, ReportBuilderWidget, and Analytics cards. Replaces ad-hoc CSV buttons.
10. **ReportBuilderWidget upgrade** — gains Excel + JSON + PDF alongside existing CSV.

### Part 3 — Analytics Dashboard

11. **`/analytics` page** (visible to admin / accounts / coordinator) with tabs:
    - **Financial** — revenue trend, balance-due aging, expenses by category, top clinics
    - **Clinical** — active patients, findings by severity, plan approvals, consents pending
    - **Production** — pipeline by stage, overdue jobs, throughput, designer workload
    - **Aligners** — adherence (on-time confirms %), overdue stages, treatments by status
    - **Operations** — appointments today/week, no-show rate, dispatch status
12. **Single backend RPC** `analytics_summary(_range_days int)` — all tabs in one round-trip, `SECURITY INVOKER` so RLS scopes counts to what the caller can see. Mirrors the `dashboard_counts` pattern.
13. **Drill-through.** Every chart segment clickable → routes to underlying list with filter (`/billing?status=overdue`, `/production?status=overdue`, etc.). List pages parse query string and pre-filter.
14. **Export-anything** — every analytics card has `<ExportMenu>` for its dataset.

### Part 4 — Speed, polish, security

15. **Zero-network suggestions** — Suggestions group never hits the wire, instant typing feel.
16. **Section windowing** — long groups slice to first 30, "Show more" reveals rest (no library).
17. **AI rate-limit** — `classify-intent` checks `agent_runs` count for current user in last 60 s; rejects above 30/min with a friendly toast.
18. **RLS audit** — confirm `analytics_summary` returns only counts for entities the caller can access; document expected behaviour for each role.

---

### Execution order (single pass, no breakage)

```text
1. nav-catalogue.ts + matchCatalogue()        [foundation]
2. HubLiveSearch grouped + sub-picker         [biggest UX win]
3. CommandHub + intent-parser routing via catalogue
4. exporters.ts + <ExportMenu>                [reusable]
5. Wire ExportMenu into all list pages
6. analytics_summary RPC + /analytics page
7. Drill-through filters on list pages
8. Rate-limit + RLS audit
```

### Acceptance checks

- Typing "aligner" returns Aligner Tracking module, Start Aligners action, Aligner Progress action, plus matching records — all in one dropdown.
- Picking "Messages" with no patient context offers "Global Messages" or "Messages for a patient → pick one" inline.
- Picking "Aligner Tracking" → "Sarah Mitchell" lands on `/patient/{id}#aligner` directly.
- Every list page (Billing, Inventory, Patients, Audit, Production, Dispatch, Appointments, Reports) has one Export menu with CSV / Excel / JSON / PDF.
- `/analytics` renders 5 tabs in <1 s warm; every chart drill-clicks to a filtered list.
- `classify-intent` rejects 31st call/min/user with a friendly toast.
- Supabase linter clean; no new RLS warnings.

### Out of scope (deferred)

- Replacing Recharts.
- Realtime analytics streaming (refresh on visit + manual refresh).
- Custom report-builder UI beyond existing AI schema-locked flow.

