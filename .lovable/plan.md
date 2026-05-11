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
7. **Media not visible in published plan inside the app** ✅ Shipped. PlanEditor + PatientDetail now render plan/asset images via `<SignedImage>` and videos via the new `<SignedVideo>` (both go through `useAssetUrl` → `getAssetUrl` → signed URL from the private `case-files` bucket). Share view continues to use the server-signed resolver.
8. **Share link "sensitive medical content" banner** — confirmed intentional: `HipaaShareAdvisory` shows a one-time PHI confirmation + persistent footer strip on every shared link. Not a per-asset block. If you want this softened (e.g., dismissible footer, suppress for low-sensitivity plans), call it out as a separate UX change.

## C. RBAC / impersonation correctness

9. ✅ **Impersonation scoping sweep shipped.** All data-list surfaces now read the scope user from `useEffectiveUser().effectiveUserId` (falling back to the real user id only as a guard), and filter rows through `useUserScope().canAccessPatient` + `user_assignments`. Surfaces updated: BillingList, ExpensesList, Dashboard, Notifications, GlobalKanban, Messages, ReceiptsList, FinancialDashboard. Editors/audit calls (Billing.tsx, Inventory) still use the real `useAuth().user.id` for `created_by`/audit attribution — that is intentional and not a leak.
10. **Primary/secondary user permission wiring** — `checkAccess` and the new sweep both honor `primary_user_id` + `secondary_user_id` + `user_assignments` (clinic/doctor/lab/company/patient). A dedicated admin "what can this user see" diagnostic page is deferred to a follow-up batch (low priority — the same answer can be derived live by impersonating the user).

## D. Notifications

11. ✅ **Role-assignment notifications shipped.** Added a SECURITY DEFINER trigger on `user_roles` (INSERT + role-change UPDATE) that emits `user.role_assigned`, plus two seeded reactions: `notify_user_from_payload` (welcomes the assigned user) and `notify_role` (alerts every admin). Fires regardless of whether the role change came through `manage-user`, `create-user`, or a direct DB write.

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
