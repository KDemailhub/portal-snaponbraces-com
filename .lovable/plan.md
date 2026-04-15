

# Patient Self-Check-in Kiosk + Slot Booking + UX Polish

## What This Delivers

1. **Kiosk Mode** — A dedicated `/kiosk` route with a tablet-friendly, full-screen check-in screen. Patient enters name or ID, sees today's appointment, taps "Check In", appointment status auto-updates. No sidebar/nav — clean single-purpose UI.

2. **Patient Slot Booking** — In `PatientPortal`, patients can request a new appointment by browsing available slots. They see provider availability as time blocks (busy slots shown as "Unavailable" with zero details — full RBAC). Patient selects a slot → creates a `pending_confirmation` appointment → notification sent to provider/receptionist → they confirm/reject → patient notified of outcome.

3. **Provider Availability Calendar (RBAC-safe)** — New query that returns available time slots for a given date/provider without exposing any patient or appointment details to the requesting patient. Only returns "available" or "busy" per slot.

4. **Confirmation Workflow** — Receptionist/doctor/admin sees pending appointment requests in `AppointmentCalendar` with Confirm/Reject actions. Confirmation triggers notification to patient. Rejection triggers notification with option to rebook.

5. **Notification Events** — New event types: `appointment_requested`, `appointment_confirmed`, `appointment_rejected`, `kiosk_check_in`.

6. **UX Improvements** — Larger touch targets on patient-facing pages, better empty states, consistent card patterns, mobile-optimized layouts across all modules.

## Technical Details

### New Files
| File | Purpose |
|---|---|
| `src/pages/KioskCheckIn.tsx` | Full-screen tablet check-in: search by name/phone → show appointment → tap check-in → success animation |

### Modified Files
| File | Changes |
|---|---|
| `src/pages/PatientPortal.tsx` | Add "Request Appointment" tab with provider picker, date picker, available slot grid, and booking flow |
| `src/pages/AppointmentCalendar.tsx` | Show `pending_confirmation` appointments with Confirm/Reject buttons; add new RLS-safe INSERT policy for patient role |
| `src/pages/Index.tsx` | No changes (patient already routes to PatientPortal) |
| `src/App.tsx` | Add `/kiosk` route (public, outside Layout) |
| `src/lib/notifications.ts` | Add `appointment_requested`, `appointment_confirmed`, `appointment_rejected` to email template map |

### Database Changes
- Add `pending_confirmation` as a valid appointment status (already text column, no migration needed — just use it)
- Add RLS policy on `appointments` for patient role INSERT with `status = 'pending_confirmation'`
- Add RLS policy on `appointments` for patient role: can only see own appointment times, not other patients' details (already handled by existing patient read policy)

### Kiosk Mode Design
- Route: `/kiosk` — no auth required (uses service-level lookup)
- Actually, better approach: Kiosk uses a logged-in receptionist/admin session but with a simplified full-screen UI
- Big search bar → type patient name → shows matching today's appointments → tap to check in
- Auto-refreshes every 30 seconds
- Success: green checkmark animation, auto-resets after 5 seconds
- No navigation chrome — exit via keyboard shortcut or admin button

### Slot Availability (RBAC-safe)
- Patient selects a date and provider
- Query: fetch all appointments for that provider on that date (RLS allows patient to see only their own, but we need provider's schedule)
- Solution: Create a database function `get_available_slots(provider_id, date)` that returns only time slots as available/busy — no patient data exposed
- Returns: `[{start: "09:00", end: "09:30", available: true}, {start: "09:30", end: "10:00", available: false}, ...]`

### Appointment Request Flow
```
Patient picks slot → INSERT appointment (status: pending_confirmation)
  → Notification to provider + receptionist
  → Provider/receptionist confirms → UPDATE status to 'scheduled'
    → Notification to patient
  → Or rejects → UPDATE status to 'cancelled'
    → Notification to patient with reason
```

## Implementation Order
1. Database: Create `get_available_slots` function + patient INSERT RLS policy
2. `KioskCheckIn.tsx` — full-screen tablet check-in page
3. `PatientPortal.tsx` — add slot booking tab
4. `AppointmentCalendar.tsx` — add pending confirmation handling
5. `App.tsx` — add kiosk route
6. Notification events for appointment request workflow

