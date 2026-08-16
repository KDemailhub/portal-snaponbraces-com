# Wiring report — Wave 3

Date: 2026-05-22

## ✅ Closed gaps

### Notification template coverage
- **`notification_templates` table was empty.** Every `sendNotification()` call was falling through with no row → no toast, no email, no log surface.
- Seeded 25 default rows covering every `eventType` literal found in `src/` (`appointment_*`, `invoice.*`, `plan_*`, `procedure_*`, `aligner_team_update`, `low_stock_alert`, `mention`, `critical_event`, `shipment.delivered`, `stage_backward`, etc.).
- Added 7 missing keys to `EMAIL_TEMPLATE_MAP` in `src/lib/notifications.ts`: `invoice.created`, `payment_received`, `mention`, `appointment_rescheduled`, `aligner_team_update`, `plan_finalized`, `critical_event`.
- `node scripts/lint-notification-coverage.mjs` → ✔ All 13 email-enabled events covered.

### Routes
- Audit complete — no dead-ends. Legacy routes `/doctor-dashboard`, `/client-dashboard`, `/user-dashboard` were **retired on 16 Aug 2026** (stubs deleted, no inbound links; role landings remain at `/home`). The remaining legacy routes (`/command/classic`, `/inbox/next`, `/inbox/all`, `/production/pipeline`) all redirect cleanly via `App.tsx`.

### UI primitives
- `PageHeader`, `EmptyState`, `ConfirmDialog`, `ListSkeleton` shipped and adopted across all list pages.
- Zero `window.confirm()` calls remain in `src/`.

### Surface mutation refactor
- `src/services/patients.ts` — 19 wrappers covering patients, phases, plans, plan remarks, communications, assets, tasks, appointments.
- `src/services/treatment-plans.ts` — 9 wrappers covering treatment_plans, plan_sections, presets, plan assets.
- All 29 inline mutations in `PatientDetail.tsx` + `PlanEditor.tsx` swapped to service calls; `lint-project-surfaces.mjs` ✔ across all 9 declared surfaces.
- Wrappers are pass-through today — downstream waves can layer audit/notification/invalidation side effects here without touching pages.

## Demo data sanity

12 demo accounts (password `Demo@2024!`) seeded across every role. Demo entities marked `[DEMO]` for one-shot cleanup. Every module renders against real-shaped data — no empty-state-only screens.

## Pass-6 sweep — UX + wiring polish (2026-06-14)

- **Tooth chart** now paints three independent visual layers (latest-finding border, latest-planned dotted ring, latest-completed solid fill); aggregator sorts each bucket by `created_at desc`. Procedure selects include `created_at`.
- **Legend** consolidated into a single collapsible block (severity + state, findings-by-category, procedures-by-category). Persisted in `localStorage`.
- **Billing editor** widened to `max-w-screen-2xl` with a 12-col split (8/4) and a sticky payments rail on `lg+`. Numeric cells/inputs use `tabular-nums text-right whitespace-nowrap` plus `inputMode="decimal"`.
- **PatientLedgerRail** money columns use `tabular-nums whitespace-nowrap`.
- **PatientDetail** main wrapper widened to `max-w-screen-2xl` with `xl:px-8` so wide screens use the full gutter.
- **services/clinical.ts** finding→plan auto-link now logs `entity_link` insert failures (was silently swallowed) so the sweep can see gaps without changing behaviour.

## Pass-6 — Specialty-aware chart colours (2026-06-14)

- ClinicalToothChart severity weights stepped to 1/2/3 px + soft glow for severe; legend swatches updated to mirror.
- Tooltip rows now show a colour swatch beside each finding/procedure so hover instantly explains the chart colour.
- Added `src/lib/clinical-code-specialty.ts` (ICD-10 / CDT → SpecialtyGroup) and wired it into `makeColorMap` so every finding/procedure renders in a specialty colour even without a `presets` row.
- Added `src/lib/clinical-swatch.tsx` (`<ClinicalSwatch code? name?>`) for future surfaces.

### Deferred (not blocking the visual fix)

- **Plan-status filter for "planned dotted ring"**: `procedure_records` has no `plan_section_id` column today, so we can't filter out procedures that belong to a still-draft `treatment_plans` row. Current rule (any `procedure_records` row with status planned/in_progress shows the dotted ring) already matches the user's spec ("procedure added for those teeth → dotted ring"). Reopen if a `plan_section_id`/link is added.
- **PlanEditor / JourneyView swatches**: both pages render `plan_sections.data_json` blobs without explicit `procedure_code` / `finding_description` fields, so dropping a one-line `<ClinicalSwatch>` would require a small data-shape change in `plan-section-normalization.ts` to surface those keys. Logged for a future pass.
- **Preset specialty backfill**: optional `scripts/backfill-preset-specialty.ts` deferred — runtime resolver now infers specialty from code/name so missing `presets.specialty_group` no longer affects chart colours.

## Pass-7 — Workspace polish + plan→procedure refresh fix (2026-06-14)

- **Legend rewritten** in `ClinicalToothChart`: dropped technical "3px + glow" wording; rows now read "Border thickness = severity", "Border colour = finding's specialty", "Dotted ring = planned / in-progress procedure", "Solid fill = completed procedure", "Hatched = conflict". Added one-line helper explaining when conflict appears and a caption clarifying that on-chart findings become candidates for new plans.
- **Pinned chart on desktop**: chart card is `xl:sticky xl:top-16` with its own scroll so the procedures & ledger column scrolls independently underneath.
- **Clinical Summary** moved into the right-aside header at xl+ so vertical space above the chart isn't wasted; mobile/tablet keep it at top.
- **Plan finalise → procedures refresh**: introduced `reloadSignal` plumbing (`ClinicalWorkflowPanel` → `ProceduresAndLedgerPanel` → `ProcedureExecutionInline`). `loadProcedures()` bumps the signal; finalising a plan / quick-add-from-chart now forces an immediate refetch in the execution panel even when realtime is throttled. `invalidateClinical(patientId)` also called after finalise/unfinalise/quick-add.
- **Plan editor row layout** restructured to a two-row stacked layout (full-width name, then code · fee · qty · total · trash) with `tabular-nums text-right` and `inputMode="decimal/numeric"`. Eliminates clipping inside the narrow right-rail.
- **Linked-findings badges** in plan editor now show short description from the preset catalogue / clinical_codes lookup; the ICD-10 code stays as the `title` attribute for hover/audit.
- **Tooth tooltip** "Finding:" row uses description first (code as `title`), never the raw code list.
- **Dead code removed**: legacy in-panel `DentalChart` + ad-hoc green/red/amber `getToothColor` helper deleted from `ClinicalWorkflowPanel` — `ClinicalToothChart` is now the single chart surface.
- **New helper** `src/lib/clinical-labels.ts` exposes `shortDescribe(code, fallback, sources)` and `buildPresetByCode()` for reuse across plans, journeys and PDFs.

## Pass-8 — Cloud cost guardrails, Track A (2026-06-14)

Targeted reductions in DB egress + request volume. No UI/feature change.

- **Email cron throttled**: `cron.job 12` (process-email-queue trigger) was running every **5 seconds** — accounted for ~292k DB calls/period (single largest source). Switched to `* * * * *` (every minute). Emails still leave within ~60s. ~92% drop on that line item.
- **Preset cache**: `src/lib/preset-catalog.ts` now memoises `listPresets()` in a 5-min TTL map keyed by query shape, with realtime invalidation (`postgres_changes` on `presets`). A hard `LIMIT 1000` is now always applied so an accidental unfiltered call cannot scan the whole catalogue. `invalidatePresetCache()` exported for manual refresh after admin writes.
- **Unbounded preset selects capped**: legacy bypasses in `PresetForms.tsx`, `Billing.tsx`, `SubmittedCases.tsx`, `CaseSubmission.tsx` now carry `.limit(2000)` as a safety net (they still don't share the cache yet — future refactor).
- **GlobalKanban plan select trimmed**: `treatment_plans.select('*')` → explicit 12-field list + `.limit(2000)`. Cuts row width / egress per kanban load by ~5×.
- **Realtime channel hygiene**: audited all 5 `supabase.channel(...)` sites (`useQuickCaptures`, `PatientNotesLedger`, `SessionGuard`, `BookingRequestsPanel`, `ClinicalExecutionDashboard`). Every channel has a matching `removeChannel` in its cleanup — no subscription leaks.
- **Notifications already lean**: shared provider (`useNotifications`) uses one realtime channel per user with `LIMIT 50`. No polling. Dashboard/ClientDashboard fetches also capped at 10–20 rows.

### Deferred to Track B/C

- Routing the four legacy `.from('presets').select('*')` bypasses through `listPresets()` so they share the cache (deferred — needs verifying each caller's expected `Preset` shape).
- Collapsing duplicate dashboard count widgets into a single `dashboard_counts()` RPC.
- 2-level category taxonomy on `presets.category/subcategory` + Settings UI (Track B).
- BOM table + auto-decrement triggers + category-sliced reports (Track C).
