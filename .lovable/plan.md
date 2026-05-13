# Cross-cutting fixes + audit pass

## 1. Quick Capture Inbox crash (root cause confirmed)

`/inbox` crashes with `Cannot read properties of undefined (reading 'icon')`. The `get_my_inbox` RPC returns sources `appointment_change_request`, `booking_request` (added in the latest migration) but `NextActionsView.tsx` only knows the original 5 (`journey_step`, `task`, `agent_alert`, `overdue_invoice`, `overdue_aligner`). When `SOURCE_META[item.source]` is `undefined`, `.icon` throws and the route boundary swallows the page.

**Fix**
- Extend `InboxSource` union in `src/hooks/useInbox.tsx` to include `appointment_change_request`, `booking_request` (and any other sources the RPC currently emits — verified via `pg_get_functiondef`).
- Add matching entries to `SOURCE_META` in `NextActionsView.tsx` (icons: `CalendarClock`, `CalendarPlus`).
- Defensive fallback: if `meta` is undefined, use a generic `{ label: source, icon: InboxIcon, tint: 'text-muted-foreground' }` so future RPC additions can't blank the page again.

## 2. Anisa Omary aligner-plan attachments not visible

Investigate why assets attached during plan creation don't render on the project. Likely candidates:
- Assets stored under the wrong `patient_id` / scope (plan vs patient)
- RLS read filter on `assets` requiring a row that the viewer's role can't see
- `plan_attachments` join missing or filtering by deleted/archived

**Fix path**
- Read DB rows for that patient (assets, plan_attachments, treatment_plans) to confirm where the upload landed.
- Patch the surface (`PlanEditor` / `PatientDetail` Assets tab) or the RLS, whichever is wrong. No schema redesign.

## 3. Sidebar "Messages" should only contain conversations

Today the Messages view mixes event-trigger notifications into the conversation list. Notifications already have their own bell + `/notifications` page.

**Fix**
- In `src/pages/Messages.tsx`, restrict the feed to: Communication Hub threads, plan/case remarks, and direct messages (the existing `comms` source already supports this — drop any rows synthesised from `notifications` / `domain_events`).
- Sidebar: keep `/messages` and `/notifications` as the two distinct entries (already split). Verify badge counts: `messagesUnread` must exclude notification rows; `notificationsUnread` is bell-only.
- Add an empty-state hint linking to Notifications when the user has zero conversations but unread alerts.

## 4. Companion link ↔ confirmed appointment sync

Today: patient self-books from companion → request lands in queue → user confirms inside app → appointment row created, **but** the companion view still shows "request pending" or stale data.

**Fix**
- `appointment-companion-request` decide flow: on confirm, ensure the new `appointments` row carries `patient_id` + `source='companion_request'` and the originating `booking_request` is marked `decided`.
- `PatientPortalPublic.tsx` "Next appointment" tile should query `appointments` (not just open requests) for the patient's upcoming confirmed slot, ordered by date asc. Realtime: subscribe to `appointments` filtered by `patient_id` so the portal updates instantly when staff confirm.
- Same realtime hook for the companion's "My requests" list so a confirmed/declined request flips state without refresh.

## 5. Quick Capture mobile UX

`QuickCaptureSheet` on a phone clips intent chips and the patient picker because of fixed widths and the bottom-sheet height.

**Fix**
- Make the intent grid wrap (`grid grid-cols-2 sm:grid-cols-4 gap-2`) and let the sheet body scroll (`max-h-[85vh] overflow-y-auto`).
- Patient picker, label chips, attachments row: `flex-wrap`, `min-w-0`, truncation classes.
- Save bar pinned to the bottom of the sheet on mobile so it stays reachable.

## 6. Full-app wiring QA pass

Lightweight, read-only sweep across modules — fix only what's clearly broken, do not refactor.

Targets:
- **Routes & lazy bundles**: smoke-load every top-level route, watch console + RouteErrorBoundary.
- **RelationalChip / PreviewDrawer**: verify each entity kind resolves (patient, plan, job, invoice, receipt, expense, appointment, asset, journey).
- **`useNavCounts` / `useInbox` / `dashboard_counts`**: confirm none reference renamed columns; reconcile with the new RPC sources.
- **Realtime channels**: ensure no double-subscribe warnings after dashboards mount (saw recent fix in `useQuickCaptures`).
- **`safeNum` adoption**: re-grep `\.toFixed\(` outside `lib/money.ts` and patch any survivors.
- **Edge functions** touched recently (`appointment-companion-*`, `booking-link-*`, `booking-request-*`): curl-test happy path + auth/PIN failure path.

Deliverable: a short post-fix note listing each surface checked + result (pass / patched / deferred). No schema changes beyond extending `get_my_inbox`'s consumers.

## Out of scope
- New modules, new RBAC roles, dashboard re-design.
- Migrating Messages onto a different backend table.
- Reworking the booking-request data model.

## Technical sequencing
1. Hotfix Inbox (NextActionsView + useInbox) — unblocks the route the user is staring at.
2. Companion realtime + appointment query swap.
3. Messages filter cleanup.
4. Mobile QuickCaptureSheet polish.
5. Anisa Omary asset investigation → targeted fix.
6. QA sweep + report.
