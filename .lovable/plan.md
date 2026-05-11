# Production Bug Sweep & Hardening — Batch P-Now

Triaging every issue you reported into one cohesive batch. Each item has root-cause hypothesis + fix scope. After your approval I'll implement in build mode and verify per-item.

## A. Navigation & shell

1. **Sidebar "Projects" no longer lists projects on the right** — Recents/pin pane only opens via the number badge.
   Restore single-click on the nav entry to open the side list (same pane the badge opens). Treat badge + label as one hit target.
2. **Recents tab overlays Command Center shortcuts** (your screenshot) — fixed-position recents strip blocks Knowledge / Kanban / CaseGraph / Messages tiles.
   Make the recents row inline (not `fixed`), or add bottom-padding so the shortcut grid clears it. Same fix for PlanEditor save/publish bar hidden behind the bottom dock.
3. **Quick-find popup "fluctuates" as cursor moves** — items re-rank/re-render on every mousemove, killing selection.
   Stop re-ordering while a hover/focus index is active; freeze list on `mouseenter`, only re-rank on input change.
4. **Some nav items disappear intermittently** — likely `useModuleAccess` racing with `useAuthBootstrap` and returning empty before assignments resolve.
   Gate nav render on `bootstrap.loading === false`; show skeleton until ready.

## B. Plan editor lifecycle

5. **Saving/editing opens a duplicate tab; previous edit session stays open** — `useOpenTabs` doesn't dedupe by `patient_id + plan_id`; new save navigates to a new path.
   Dedupe tabs by stable key; reuse existing tab if already open for the same plan.
6. **Edit button is meaningless** — users can attach media/save/publish even when not in edit mode.
   Enforce an explicit `editing` state on PlanEditor: view mode disables attachments toolbar, autosave, and Save/Publish actions; Edit toggles it on; Cancel discards drafts.
7. **Media not visible in published plan inside the app** (works on public share link) — published view reads attachments via a path that hits RLS denial; share view uses a signed/public resolver.
   Route in-app published plan media through the same signed-asset resolver (`get-signed-asset`) used by the share view, or grant a read policy keyed to plan visibility.
8. **Share link sometimes says "sensitive medical content, may be removed, contact administrator"** — share-token policy/`media_visibility` flag is rejecting some assets despite the plan being shared.
   Audit `share-tokens` + `assets.is_sensitive` interplay; either propagate plan-level share grant to its attachments, or surface a per-asset toggle the owner controls.

## C. RBAC / impersonation correctness

9. **Impersonation leaks data** — invoices and other module lists show rows not belonging to the impersonated user.
   Several surfaces still query with `useAuth().user.id` instead of `useEffectiveUser().effectiveUserId`. Sweep: BillingList, FinancialDashboard, PatientLedger, ExpensesList, Dashboard widgets, Notifications, Kanban filters, Messages.
   Also ensure server-side RLS uses `auth.uid()` consistently — impersonation today is client-only, so any list that bypasses scope helpers will leak. Move sensitive lists to RPCs that accept an `_effective_user` only when caller is admin.
10. **Primary/secondary user permission wiring** — verify `checkAccess` + `can_access_patient` honor both primary_user_id and secondary_user_id, plus the user_roles override grants from `user_permission_overrides`. Add a self-test page (admin only) that shows "what can this user see" for any selected user.

## D. Notifications

11. **New user-role assignment fires no notification** to user or admin.
    Add a trigger on `user_roles` insert/update → `emit_event('user.role_assigned', …)` → reaction enqueues two transactional emails (`welcome-user` to user; admin digest) + in-app notifications.

## E. Hygiene & verification

12. Re-run `supabase--linter` after RLS additions.
13. Add a Playwright smoke covering: impersonate non-admin → open BillingList → assert only owned invoices visible.
14. Update `mem://features/auth/security-hardening` and `mem://features/access-control/company-first-scoping` with the impersonation rule: "Every list query must use useEffectiveUser, not useAuth.user.id."

## Out of scope (called out but deferred)

- Continue P0 Step 1 high-risk migrations (PlanEditor, PatientDetail service-layer) — separate batch after this stabilization pass.
- pg_net/pg_trgm schema move — still deferred (index rebuild plan needed).

## Verification per item

A1–A4: visual + click test in preview at 1458×853 and mobile 390×844.
B5–B8: open same plan twice; attach media; publish; reopen in fresh tab; load share link in incognito.
C9–C10: impersonate a `clinic` demo user, walk Billing/Finance/Patients/Kanban/Messages, confirm scope.
D11: assign role to a test user, confirm both inboxes + emails.

Reply "go" to implement, or call out anything to drop/add.
