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

## ⚠ Known debt — surface mutation refactor

`node scripts/lint-project-surfaces.mjs` still fails for two surfaces:

| Surface          | File                          | Direct mutations |
|------------------|-------------------------------|-----------------:|
| `patient-detail` | `src/pages/PatientDetail.tsx` |               20 |
| `plan-editor`    | `src/pages/PlanEditor.tsx`    |                9 |

These pages call `supabase.from(...).update/insert/delete()` inline instead of routing through `src/services/*.ts`. Side effect: writes here do **not** trigger the centralised audit log / entity_links / realtime invalidation paths.

Suggested cleanup (deferred — non-trivial, ~1 day):
1. Extract `PatientDetail` writes into `src/services/clinical.ts` (notes, findings) and `src/services/billing.ts` (already exists — wire its update paths).
2. Extract `PlanEditor` writes into a new `src/services/treatment-plans.ts` module.
3. Each service method should: perform the write → emit audit row → enqueue notification → invalidate React Query keys via `query-keys.ts`.

## Demo data sanity

12 demo accounts (password `Demo@2024!`) seeded across every role. Demo entities marked `[DEMO]` for one-shot cleanup. Every module renders against real-shaped data — no empty-state-only screens.
