## Scope (from your answers)

1. **Chips**: keep drawer, add explicit "Open" button inside the drawer.
2. **Share links** for Journey/Phase/Plan: Revoke, Regenerate, Expiry presets, Access log — reusing existing DB columns.
3. **Members**: add `is_internal` flag on `profiles`; Team page filters to internal only; CRM stays external-only.
4. **Emails/notifications**: audit + fix critical gaps for appointments, billing, plans, cases.

---

## 1. Chip navigation — add "Open" action in preview drawer

- `RelationalPreviewDrawer.tsx`: add a primary "Open" button in the drawer header that navigates via `react-router` to `ENTITY_ROUTES[type](id)` (already exported from `RelationalChip.tsx`), then calls `closePreview()`.
- Keep current behaviors: hover preview, shift/ctrl-click new tab, back-stack.
- Extend `useRelationalNav` with an `openFull(type, id)` helper that uses `useNavigate` inside the drawer (drawer is inside Router).
- No change to `RelationalChip` click semantics.

## 2. Share-link management (Journey / Phase / Plan)

Existing columns on `patients`, `phases`, `treatment_plans`: `share_token`, `share_token_expires_at`, `share_token_revoked_at`. Existing `share_link_views` table already captures access.

- Extend `src/lib/share-tokens.ts`:
  - `regenerateShareToken(target, id)` — sets a fresh `gen_random_uuid()` token, clears `revoked_at`, keeps or resets expiry.
  - Keep `revokeShareToken` and `setShareTokenExpiry`.
- Generalize `ShareSettingsDialog.tsx` to accept `target: 'patient' | 'phase' | 'plan'` (currently hardcoded to patient). Preserve patient-only fields (PIN, companion sections, self-booking) behind a target check so phase/plan don't render them.
- Add "Access log" tab: list latest N rows from `share_link_views` filtered by the current `share_token`, showing viewed_at, user_agent, referrer, ip_hash (masked). Cap at 100 rows.
- Wire dialog into:
  - `PlanEditor.tsx` — "Share settings" button next to existing share/copy link.
  - `PatientDetail` phase card — "Share settings" on each phase's share link menu.
  - `JourneyView.tsx` — "Share settings" on journey (patient share).
- Server-side validation already lives in `get-shared-report`, `PatientPortalPublic`, `JourneyView` public path — verify each checks `share_token_revoked_at` and `share_token_expires_at`; patch any that don't.

## 3. Internal vs external members

- **Migration**: add `is_internal boolean not null default true` to `public.profiles`. Backfill:
  - `true` for anyone in `user_roles` (existing staff already have roles).
  - `false` for profiles created via patient portal signup (has patient link via `user_assignments.assignment_type='patient'` on themselves, and no role).
- **TeamManagement page**: filter list to `is_internal = true`. Invite flow already creates internal staff — set `is_internal=true` on create.
- **CRM Hub**: no change — it already scopes to `patients/clinics/doctors/labs/vendors` entities (not `profiles`). Add a small "Linked user" badge on CRM records where the entity has a profile with `is_internal=false`, so admins can see the app account behind an external contact.
- **Signup requests flow** (`signup-request-decide`): sets `is_internal=false` by default for patient-portal signups; `true` when admin grants a staff role.
- No architectural change; single boolean gate + one migration.

## 4. Email + notification wiring — critical gaps

Focus on appointments, billing, plans, cases (per your choice).

Audit method (in-code, no runtime queries required):
- Cross-reference `EMAIL_TEMPLATE_MAP` in `src/lib/notifications.ts` against `notification_templates` rows in DB.
- Cross-reference `TEMPLATES` registry in `supabase/functions/_shared/transactional-email-templates/registry.ts` against `EMAIL_TEMPLATE_MAP` values.
- Grep `sendNotification({...eventType:...})` call sites to confirm every critical event actually fires.

Known-gap fixes to include in this pass:
- **Appointments**: verify `appointment.rescheduled`, `appointment.cancelled`, `appointment.checked_in` all trigger `sendNotification` from the mutation sites (`useAppointmentChangeRequests`, `AppointmentCalendar`, `KioskCheckIn`, `appointment-change-decide` edge fn). Add missing calls.
- **Billing**: `invoice.created`, `invoice.paid`/`payment_recorded`, credit-note issued — confirm `Billing.tsx`, `PatientLedger.tsx`, and `useBillingMutations` fire these. Add template rows if missing.
- **Plans**: `plan.published`, `treatment_plan.approved`, `treatment_plan.completed`, `treatment_plan_option.executed` — confirm PlanEditor publish + approval mutation paths call `sendNotification`.
- **Cases**: `case_request.submitted`, `case_request.converted`, `case_accepted`, `case_rejected` — confirm `CaseSubmission`, `SubmittedCases`, `case-conversion.ts` fire notifications.
- Ensure every event's template exists in `notification_templates` and its mapped transactional template exists in `registry.ts`; add missing rows via `insert` and any missing `.tsx` files.
- Do NOT touch email infrastructure/queue — already working per prior sessions.

Deliverable: a short in-chat table of "audited → OK / added → template + call site" so you can see coverage.

## Technical details

- Migration adds one column and a backfill UPDATE; RLS unchanged (profiles policies already scope by user_id).
- `share_link_views` insert already happens server-side in `get-shared-report`; verified reused by phase/plan share targets via the same edge function or `PatientPortalPublic`. If phase/plan share doesn't currently log views, add a small insert in the respective public loaders.
- Regeneration uses `crypto.randomUUID()` client-side then `.update({ share_token, share_token_revoked_at: null })`.
- No changes to `RelationalChip` API, so all chip refactors from previous pass remain valid.

## Out of scope this pass

- Full email/notification coverage for non-critical modules (inventory, aligners, KB, etc.) — can follow up.
- Migrating CRM entities into `profiles`. External contacts remain in CRM tables; only the internal/external flag is added.
- Redesign of drawer or navigation UX beyond adding the Open button.
