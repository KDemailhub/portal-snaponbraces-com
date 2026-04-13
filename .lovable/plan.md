

# Comprehensive Suite Enhancement Plan

## Current State Assessment

The application has strong foundations across 12 RBAC roles, 44 database tables, clinical workflow with interactive dental chart, billing, production, dispatch, CRM, and communication modules. However, several integration gaps and missing features prevent it from being a truly complete, polished suite.

## Critical Issues Found

1. **Patient Portal broken query**: `PatientPortal.tsx` line 33 uses `consent_templates(name)` relation syntax which fails — same pattern that was removed from `PatientConsentsTab`
2. **No patient user seeded**: 7 users exist but no `patient` role user — portal is untestable
3. **No `handle_new_user` trigger installed**: The function exists but there are no triggers in the database, so new signups don't auto-create profiles
4. **Consent `__none__` in Select**: Line 174 of `ConsentFormEditor.tsx` still renders `<SelectItem value="__none__">` — when selected, this gets written as the `selectedPlanOption` and line 75 only normalizes it to `null` at insert time, but the UX is confusing

## Enhancement Plan — 8 Workstreams

### 1. Patient Portal Overhaul
Transform the thin read-only portal into a self-service experience:
- **Fix broken relation query** on `patient_consents`
- **Add tabs**: My Appointments, Treatment Plans, Procedures, Consents, Documents, Messages
- **Plan approval/rejection** — patients can approve or decline published plans from their portal
- **Digital consent signing** — view generated consent, tap "I Agree + Sign", records timestamp and IP
- **Document uploads** — patients can upload requested documents (X-rays, insurance cards)
- **Appointment check-in** — self-service check-in button when within 30 min of appointment
- **Invoice viewing** — see outstanding balances and payment history
- **Real-time notifications** — appointment reminders, plan published alerts, new message alerts

### 2. Seed Patient User + Link to Existing Data
- Create a `patient` role test user (e.g., "Rahul Patient") via `create-user` edge function
- Add `user_assignments` linking them to an existing patient record
- Verify the portal renders correctly with real data

### 3. Install Missing Database Trigger
- Install `handle_new_user` trigger on `auth.users` so profiles auto-create on signup
- This is critical — without it, new signups get no profile and break Team Management visibility

### 4. Global Command Palette (Cmd+K / Ctrl+K)
Add a universal search and action launcher:
- Quick-jump to any patient/project by name or ID
- Jump to any module (Billing, Production, Kanban, etc.)
- Quick actions: "New Case", "New Invoice", "New Appointment"
- Recent items memory
- Role-aware — only shows destinations the user can access
- Works on mobile via search icon in header

### 5. Notification System for Patients
Currently notifications only target internal staff. Extend to patients:
- **Appointment reminders** — 24h and 1h before appointment
- **Plan published** — "Your treatment plan is ready for review"
- **Consent ready** — "A consent form requires your signature"
- **Procedure completed** — "Your procedure has been completed"
- **Invoice generated** — "A new invoice is available"
- **Message received** — "You have a new message from Dr. [Name]"
- Add `patient` to the `sendNotification` recipient resolution logic
- Ensure notification RLS allows patients to read their own notifications (already does via `user_id = auth.uid()`)

### 6. Clinical → Billing → Production Seamless Flow
Tighten the end-to-end workflow:
- **Procedure → Invoice**: When generating invoice from execution panel, pass `procedureIds` array (not just URL text) and auto-populate line items from procedure fees
- **Invoice → Receipt**: One-click "Record Payment" from invoice view
- **Plan Approval → Production Job**: When a plan is approved and involves lab work, auto-create a production job draft linked to the patient
- **Production Complete → Dispatch**: Auto-trigger dispatch entry when production job reaches final stage
- **Dispatch Complete → Notification**: Notify patient and doctor when shipment is delivered

### 7. Dashboard Enhancements
- **Admin dashboard**: Add quick stats cards (today's appointments, pending approvals, overdue invoices, production queue depth)
- **Client dashboard**: Add "Action Required" section showing unsigned consents, unapproved plans, unpaid invoices
- **Patient dashboard**: Show next appointment countdown, treatment progress bar, outstanding balance

### 8. Mobile Polish + PWA Readiness
- Ensure all key flows work on 375px width
- Add `manifest.json` for "Add to Home Screen" capability
- Optimize touch targets (minimum 44px)
- Bottom nav role filtering already exists — verify it covers all role combinations
- Swipe gestures on card lists for quick actions (archive, mark read)

## Files to Create/Modify

| File | Action |
|---|---|
| `src/pages/PatientPortal.tsx` | Rewrite: full self-service portal with tabs |
| `src/components/CommandPalette.tsx` | New: Cmd+K global search overlay |
| `src/App.tsx` | Add CommandPalette to app shell |
| `src/components/Layout.tsx` | Add CommandPalette keyboard listener |
| `src/lib/notifications.ts` | Extend patient notification resolution |
| `src/pages/Dashboard.tsx` | Add quick stats cards |
| `src/pages/ClientDashboard.tsx` | Add "Action Required" section |
| `src/components/ConsentFormEditor.tsx` | Fix `__none__` Select UX |
| `src/components/ProcedureExecutionInline.tsx` | Pass procedure IDs to billing navigation |
| `public/manifest.json` | New: PWA manifest |
| `index.html` | Add manifest link |
| SQL migration | Install `handle_new_user` trigger, seed patient user |

## Implementation Order

1. Install `handle_new_user` trigger + seed patient test user
2. Fix PatientPortal broken query + expand to full self-service
3. Fix ConsentFormEditor `__none__` UX
4. Patient notification flow
5. Command Palette (Cmd+K)
6. Clinical → Billing → Production flow tightening
7. Dashboard enhancements
8. PWA manifest + mobile polish

