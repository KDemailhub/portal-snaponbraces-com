# Completion Plan — Make the Dental OS truly COMPLETE

## Vision recap
A relational dental ecosystem where **patient_id is the universal project id** spanning Clinical → Plan → Production → Dispatch → Billing → CRM → Inventory → Communications, served to 12 roles (admin, doctor, clinic, lab, production, designer, dispatch, coordinator, customer_agent, accounts, sales, user) on both desktop and mobile, with one realtime channel per project, one auth bootstrap, RBAC + RLS aligned, and a hub-first command UX.

The codebase is broad (75 pages, 33 edge functions, ~15 module folders). The previous plan closed Parts 1-3.12 except FAB consolidation. Below is what's left to make the product genuinely complete.

---

## Part A — Gaps & incomplete wiring (functional)

### A1. FAB & floating-action consolidation ✅
- `src/hooks/useFabRegistry.tsx` — provider + `useRegisterFab(id, priority)` hook + `useFabRegistryState()` reader.
- `ClinicalWorkflowPanel` opener and `OrderSummaryRail` mobile cart now register; both sit at `bottom=tabbar+136px`, stacking above QuickCapture FAB at `tabbar+72px`.
- Mobile rule: only the highest-priority contextual FAB renders; others auto-hide via the `visible` flag.
- Provider mounted in `App.tsx` between `RelationalNavProvider` and `TooltipProvider`.

### A2. Cross-module project surface audit ✅
- `src/lib/project-surface-registry.ts` declares the 15 canonical project surfaces (id, module, route, queryKeyPrefix, realtime requirement, owning service file). Helpers `surfaceForRoute()` and `surfacesForModule()` exposed.
- `scripts/lint-project-surfaces.mjs` greps any `supabase.from(...).insert|update|delete|upsert(` inside surface page files; exits non-zero with a per-file count. Surfaces the existing refactor debt (PatientDetail 20, PlanEditor 9, Billing 7, etc.) without blocking the build — run on demand: `node scripts/lint-project-surfaces.mjs`.
- Migration of those direct mutations into `services/*` is tracked under Part B.

### A3. Role-by-role coverage matrix
### A3. Role-by-role coverage matrix ✅
- `docs/role-journeys.md` written: 12-row table (admin · doctor · clinic · lab · production · designer · dispatch · coordinator · customer_agent · accounts · sales · user) with landing page, primary journey, inbox tab, comms surface, and notes per role.
- Includes a 7-step universal smoke flow (sign in → /home → FAB invariant → inbox counts → realtime attach → unified read store → audit log) and an explicit "known follow-ups" section linking back to Part B work and the surface lint.

### Part B kickoff ✅ (legacy redirects)
- `/dashboard`, `/doctor-dashboard`, `/client-dashboard`, `/user-dashboard` now `<Navigate to="/home" />` — RoleHome is the single switchboard. Files kept; RoleHome lazy-loads them per role.
- `/command/classic` → `<Navigate to="/command" />`. `CommandHub` is the only surfaced command page.
- `BillingList` already canonical at `/billing`; `Billing` retained for `/billing/new` and `/billing/:invoiceId` (form/detail), so no redirect needed.
- Removed unused lazy imports from `App.tsx`.

### A4. Inbox / Next / All convergence ✅
- Canonical `/inbox` shell with 4 tabs picked by `?view=`: Next (default) · Actions · Captures · All (admin).
- Bodies extracted to `src/components/inbox/NextActionsView.tsx` and `AllUsersCapturesView.tsx`.
- `/inbox/next` and `/inbox/all` are now thin redirects to `/inbox?view=…`.
- `useNavCounts` exposes `nextActionsCount` (refreshes on `tasks` + `journey_steps` changes).
- Tab pills are icon-only on mobile, icon+label from `sm` upward.

### A5. Communications duplication ✅
- `src/lib/comm-read-state.ts` is the single read-marker store (per-conversation key, ISO timestamps, cross-tab sync via `storage` + `comm-read-state-change` events).
- `commKey({ isDirect, caseId, relatedType, relatedId })` produces stable keys: `direct:<id>`, `<related_type>:<id>` for plan/phase/thread, `project:<case_id>` for case-level.
- `useNavCounts.messagesUnread` now counts BOTH direct messages addressed to me AND project/plan/phase comms I haven't read yet (one per conversation), and refreshes on read-state changes.
- `Messages.tsx` and `CommunicationHub.tsx` consume the same store — opening a thread or page marks-read once and propagates to NotificationBell, Sidebar, and BottomNav.

### A6. Billing ↔ Production ↔ Inventory loop ✅
- DB trigger `auto_create_invoice_on_job_completion` rewritten to fire on `status='completed'` OR `current_stage IN ('completed','dispatched','delivered')`, builds line items from `case_request_items` (description, qty, unit_price, amount), and rolls up `amount_usd` + `balance_due`. Idempotent per job.
- New trigger `auto_consume_inventory_on_job_completion` posts `inventory_transactions(type='use')` and decrements `inventory_items.current_stock` for any case-request line that has `inventory_item_id` set. Skips if a transaction already exists for the job.
- Added optional FK `case_request_items.inventory_item_id → inventory_items(id)` so item presets can link to physical stock.
- New e2e harness scenario 17 seeds an inventory item + case request items + production job, drives the job to `completed`, and asserts the draft invoice (amount=qty×rate, line count) and inventory consumption (transaction posted, stock decremented) both land.

### A7. Share-link surfaces ✅
- Audited every public route: `/p`, `/book`, `/snap`, `/aligner-confirm`, `/v` already go through token-validating RPCs / edge fns; no anon SELECT exposure.
- Removed dead direct-table fallback paths in `ReportView.tsx` and `JourneyView.tsx` (RLS would have blocked them anyway, but they read as a security loophole). Both pages now exclusively use `get-shared-report`, which validates `share_token_revoked_at`/`share_token_expires_at`, signs media URLs, and logs every view to `share_link_views`.
- New admin page `/admin/share-audit` (admin-only, ProtectedRoute) lists the last 500 public views from `share_link_views` with type/project/IP-hash/UA/referrer + searchable filters. Linked from this plan; future task to add a sidebar entry.

---

## Part B — Redundancy & dead code

1. ✅ **Dashboards** — legacy URLs (`/dashboard`, `/doctor-dashboard`, `/client-dashboard`, `/user-dashboard`) redirect to `/home`; `RoleHome` is the single switchboard, lazy-loading the role-specific body.
2. ✅ **Billing pages** — `BillingList` canonical at `/billing`; `Billing` retained for `/billing/new` and `/billing/:invoiceId` (form/detail).
3. ✅ **Command pages** — `/command/classic` redirects to `/command`; `CommandHub` is the only surfaced command page.
4. ✅ **Voice capture pipeline** — extracted to `src/services/voice.ts`. Exposes `transcribeAudio(b64)`, `extractFromTranscript(intent, transcript, ctx)`, and one-shot `captureVoice(blob, intent, ctx)`. Components (`VoiceClinicalCapture`, `ProcedureExecutionVoice`, `VoiceCaseCapture`) can adopt incrementally — old inline calls keep working.
5. ✅ **Tooth chart barrel** — `src/components/clinical/tooth/index.ts` re-exports all six components with a use-case map (when to pick which). Docs live in the barrel header.
6. ✅ **Orphan sweep** — deleted 7 zero-import components: `ConfirmDiffDialog`, `InkdLogo`, `InviteUserDialog`, `NavLink`, `SOAPNoteEditor`, `ShareLinkRevokedNotice`, `case-submission/SectionMiniMap`.

---

## Part C — Mobile experience completion (extends prior plan)

1. **Apply icon-only chip pattern to remaining hot pages**: PatientDetail toolbar, ProductionDashboard, CRMHub, GlobalKanban (audit), Analytics, Settings, FinancialDashboard, DispatchDashboard, Inbox.
2. **Unify side rails**: every "secondary info" pane (filters, audit, related, history, vendor data) opens through `SideRailDrawer` (right on desktop, bottom-sheet on mobile via shared `BottomDockPanel`).
3. **Bottom nav refresh**: `BottomNav` should show 4 role-aware destinations + center "+" that opens the FAB stack from A1.
4. **Sticky context bars** on long pages still missing them: `PatientDetail`, `JourneyView`, `ProductionJobEntry`.
5. **Touch-target sweep**: grep `h-6|h-7|text-[8|9|10]px` inside `<button|role="button"|onClick`; promote to `h-10` mobile-only.
6. **Keyboard avoidance** on bottom-sheet inputs (clinical notes, comms): add `visualViewport` listener so the sheet rises with keyboard.

---

## Part D — Desktop experience completion

1. **12-col workbenches** beyond clinical: `WorkOrderDetail` (job + checklist + comms), `JourneyView` (timeline + detail + actions), `CRMHub` (list + detail + relations).
2. **Keyboard shortcuts overlay** (`ShortcutsOverlay` exists) — register module-specific shortcuts; show via `?`.
3. **Density toggle**: persist `compact|cozy` in profile; apply via `data-density` on `<html>`.
4. **Multi-tab session**: `useOpenTabs` already exists — surface as a top tab strip on desktop, ⌘K-jumpable.

---

## Part E — Security, RLS, RBAC

1. Run `supabase--linter`; fix all critical warnings.
2. Confirm `can_access_patient` is referenced by every patient-scoped table policy; list any table policy that hard-codes user_id instead.
3. `usePermissions` + `Can` component coverage: for every action button (create/edit/delete/approve/export) wrap in `<Can>` or guard with `can()`.
4. Vendor/clinic report-only RBAC: confirm `device_lots`, `vendor_orders`, financial views are read-only for non-internal roles.
5. Share-token expiry sweep + revoke audit log.

---

## Part F — Reliability & quality

1. ✅ **Realtime audit** — 8 channel call sites enumerated in `mem://tech/supabase/realtime-subscriptions`. Project surfaces consolidated under `useRealtimePatient`; bootstrap/perms/session per-user; PatientNotesLedger / careflow / quick captures / agent nudge are intentional standalones with documented reasons.
2. ✅ **Query-key conventions** codified in `src/lib/query-keys.ts` — `qk` factory exposes `patient.*` (project-scoped), module list/detail (`billing`, `production`, `inventory`, `crm`, `cases`, `appointments`, `expenses`, `notifications`), `me.*`, and `admin.*`. Existing string-array keys keep working; adopt incrementally on edits.
3. ✅ **RouteErrorBoundary** added at `src/components/RouteErrorBoundary.tsx` — inline (not full-screen) fallback with Try-again + "Report" link to `/inbox?view=actions`. Adoption is opt-in; wrap heavy routes in App.tsx as needed.
4. **Console-error sweep** on critical pages: PatientDetail, Production, Billing, CRMHub, JourneyView. Fix any react warnings (key props, controlled/uncontrolled, missing deps).
5. **Test smoke**: extend `e2e-lifecycle-harness` to cover: create patient → plan → approve → produce → ship → invoice → pay → close. One green run = release gate.

---

## Part E — Security pass (this loop)

1. ✅ Supabase linter run — 114 WARN, **0 ERROR**. All entries are: extension-in-public (pgcrypto/pg_trgm — by design) and SECURITY DEFINER helpers (`has_role`, `can_access_patient`, `get_my_inbox`, share-token RPCs) that MUST stay callable for RLS to work. Accepted baseline; no remediation.
2. Pending: `<Can>` coverage sweep on action buttons.
3. Pending: vendor/clinic report-only RBAC re-verification.

---

## Part G — UX delight & finish

1. ✅ **Empty states** — `EmptyState` adopted on Inventory (grid + list views), ProductionDashboard, CRMHub entity list, Inbox captures tab. BillingList/ReceiptsList/ExpensesList/SubmittedCases already converted in prior loop.
2. ✅ **Loading skeletons** — PatientDetail (existing), WorkOrderDetail, JourneyView now render header + body skeletons instead of "Loading..." text.
3. **Undo toasts** (`undo-toast.ts` exists) standardised on every destructive action.
4. ✅ **DD/MM/YYYY HH:mm** sweep — `formatProjectDateTime` adopted in NextActionsView, Inbox capture-name fallback, Analytics refresh stamp, ActionCenterPanel, AICaptureReviewDialog appointment, QuickCaptureSheet event-name fallback.
5. ✅ **Module accent strip** — rendered globally via `Layout.tsx` (`<ModuleAccentStrip />`), reading the active module from `useModuleAccent`. Every authenticated page that mounts inside `Layout` inherits the 2px tinted strip; no per-page wiring required.

> RouteErrorBoundary now wraps every authenticated route automatically via `ProtectedRoute` (label = pathname). Per-screen failures stay inline; sidebar/header/bottom-nav remain mounted.

---

## Execution order (suggested)

```text
1. Part A (functional gaps, biggest user impact)
   1.1 A1 FAB registry
   1.2 A2 surface registry + lint
   1.3 A4 Inbox convergence
   1.4 A5 Comms unification ✅
   1.5 A6 billing/production/inventory loop + e2e harness ✅
   1.6 A7 share-token audit ✅
   1.7 A3 role-by-role smoke (uses fixes above)
2. Part B redundancy cleanup (safe deletes + redirects)
3. Part C mobile sweep across remaining pages
4. Part D desktop workbenches
5. Part E security pass (linter + Can coverage)
6. Part F reliability (query keys, realtime doc, error boundaries, e2e)
7. Part G polish (empty states, skeletons, date format)
```

Each part is self-contained and shippable. After your approval I'll execute Part A first and check back before moving on. Email/domain config you said you'll do separately — excluded from this plan.
