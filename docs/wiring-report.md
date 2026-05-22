# Wiring report — Wave 3

Date: 2026-05-22

## ✅ Closed gaps

### Notification template coverage
- **`notification_templates` table was empty.** Every `sendNotification()` call was falling through with no row → no toast, no email, no log surface.
- Seeded 25 default rows covering every `eventType` literal found in `src/` (`appointment_*`, `invoice.*`, `plan_*`, `procedure_*`, `aligner_team_update`, `low_stock_alert`, `mention`, `critical_event`, `shipment.delivered`, `stage_backward`, etc.).
- Added 7 missing keys to `EMAIL_TEMPLATE_MAP` in `src/lib/notifications.ts`: `invoice.created`, `payment_received`, `mention`, `appointment_rescheduled`, `aligner_team_update`, `plan_finalized`, `critical_event`.
- `node scripts/lint-notification-coverage.mjs` → ✔ All 13 email-enabled events covered.

### Routes
- Audit complete — no dead-ends. Legacy routes (`/doctor-dashboard`, `/client-dashboard`, `/user-dashboard`, `/command/classic`, `/inbox/next`, `/inbox/all`, `/production/pipeline`) all redirect cleanly via `App.tsx`.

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
