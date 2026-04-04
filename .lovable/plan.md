

# Comprehensive UX, Layout, Navigation & Consistency Fixes

## Issues Identified from User Feedback + Code Audit

### 1. Feasibility Layout in Report Link (ReportView.tsx)
The current report link shows feasibility as a flat grid of fields. The user's screenshot (image-6) shows a much nicer layout with **two-panel Upper/Lower Arch cards** and a **Complexity + Extraction header row**. Need to restructure the feasibility rendering in `ReportView.tsx` to match this card-based layout.

### 2. Journey Link — Poor Plan Layout, No Tab Navigation, No Collapse All
`JourneyView.tsx` renders plans as a flat list of sections (no tabs). Each plan should have:
- Tab-based section navigation (Feasibility | IPR | Movement | Images | Video | Audio) like the report link
- Publish/generation date visible in the plan header list
- Plans sorted descending by date
- A **"Collapse All"** button at the top to avoid long scrolls
- Better card layout matching the report view quality

### 3. Sidebar Case Request Pane — Not Navigable on Desktop
Clicking "Case Requests" in the sidebar opens a slide-out pane, but the items only link to `/case-submission/:id`. The user wants clicking **"Case Requests" text itself** to navigate to the full list (`/submitted-cases`) in the main window. The pane can still work for quick access, but the label should also be a navigable link.
Similarly, clicking **"Projects"** should navigate to Dashboard.

### 4. Dashboard Activity — Limit to 10, Link to Full Logs
Dashboard currently shows up to 15 activity items with endless scroll. Change to:
- Show only **10 most recent** items relevant to the current user
- For non-admin: filter logs by user_id
- Add a "View All Logs" link/button that navigates to `/audit-logs`

### 5. Date Format Standardisation — DD/MM/YYYY + Time
Currently using `'MMM d, yyyy'`, `'MMM d'`, `'MMM d, yyyy HH:mm'` inconsistently across ~35+ locations. User wants **`dd/MM/yyyy`** format everywhere, with time appended where applicable (`dd/MM/yyyy HH:mm`). Affects: remarks, invoices, billing, audit logs, case requests, dashboards, journey, reports, archives.

### 6. Permanent Delete from Archives — Actually Remove Data
Archives already has permanent delete logic. Verified it calls `.delete()` on the correct tables. This works. However, need to ensure that when assets are permanently deleted, the **storage file is also removed** from Supabase storage to truly avoid data cluttering.

### 7. Cross-Layout Feature Parity (Mobile vs Desktop)
BottomNav has Cases icon → `/submitted-cases`, but desktop sidebar only opens a pane. Need to ensure desktop sidebar "Case Requests" label navigates to the full list too (covered in #3).

---

## Implementation Plan

### Step 1: Feasibility Card Layout (ReportView.tsx + JourneyView.tsx)
Restructure `renderFeasibilityField` and the feasibility section to show:
- Top row: Complexity badge + Extraction type badge
- Two-column card: Upper Arch (Feasibility, Stages, IPR, Attachments) | Lower Arch (same)
- Notes below in a highlighted text block
Apply same layout in both ReportView and JourneyView.

### Step 2: Journey View — Tab Navigation per Plan + Collapse All
- Add `ReportNav`-style tab navigation within each plan in JourneyView
- Add per-plan active tab state (`useState<Record<string, string>>`)
- Show sections conditionally based on active tab
- Add "Collapse All / Expand All" toggle button in header
- Sort plans descending by `plan_date`
- Show `dd/MM/yyyy` date prominently in plan header

### Step 3: Sidebar Navigation — Direct Links
- Make "Case Requests" label a `<Link to="/submitted-cases">` that navigates in main window
- Keep the expand arrow to open the slide-out pane
- Make "Projects" label a `<Link to="/">` that navigates to Dashboard
- Same pattern: label = navigation, arrow = pane

### Step 4: Dashboard Activity — Cap at 10 + User Scope
- Change `.limit(20)` to `.limit(10)` for both audit_logs and notifications
- For non-admin users, filter audit_logs by `user_id` matching current user
- Change `.slice(0, 25)` to `.slice(0, 10)`
- Add "View All Activity" button linking to `/audit-logs`

### Step 5: Date Format — Global DD/MM/YYYY
Create a date formatting helper in `src/lib/utils.ts`:
```typescript
export const formatDate = (d: string | Date) => format(new Date(d), 'dd/MM/yyyy');
export const formatDateTime = (d: string | Date) => format(new Date(d), 'dd/MM/yyyy HH:mm');
```
Replace all ~35 occurrences across these files:
- `Dashboard.tsx`, `ClientDashboard.tsx`, `UserDashboard.tsx`
- `PatientDetail.tsx`, `PlanEditor.tsx`
- `BillingList.tsx`, `Billing.tsx`, `ReceiptsList.tsx`, `ExpensesList.tsx`
- `SubmittedCases.tsx`, `AdminArchives.tsx`
- `AuditLogs.tsx`, `GlobalKanban.tsx`
- `ReportView.tsx`, `JourneyView.tsx`
- `Messages.tsx`, `Notifications.tsx`

### Step 6: Archive Permanent Delete — Clean Storage
In `AdminArchives.tsx` permanent delete for assets:
- Before deleting the DB row, extract the storage path from `file_url`
- Call `supabase.storage.from('case-files').remove([path])` to delete the actual file
- Then delete the DB row

---

## Files to Modify

| File | Changes |
|------|---------|
| `src/lib/utils.ts` | Add `formatDate` / `formatDateTime` helpers |
| `src/pages/ReportView.tsx` | Feasibility card layout + date format |
| `src/pages/JourneyView.tsx` | Tab navigation per plan, collapse all, sort desc, feasibility layout, date format |
| `src/components/Sidebar.tsx` | Case Requests / Projects labels as navigable links |
| `src/pages/Dashboard.tsx` | Activity capped at 10, user-scoped, "View All" link, date format |
| `src/pages/AdminArchives.tsx` | Storage cleanup on permanent delete, date format |
| `src/pages/ClientDashboard.tsx` | Date format |
| `src/pages/UserDashboard.tsx` | Date format |
| `src/pages/PatientDetail.tsx` | Date format |
| `src/pages/BillingList.tsx` | Date format |
| `src/pages/SubmittedCases.tsx` | Date format |
| `src/pages/AuditLogs.tsx` | Date format |
| `src/pages/GlobalKanban.tsx` | Date format |
| `src/pages/Notifications.tsx` | Date format |
| `src/pages/Messages.tsx` | Date format |

## What Is NOT Changing
- RLS policies remain unchanged
- Route structure stays the same
- RBAC hooks unchanged
- Media persistence logic (just fixed in prior iteration)
- Share URL domain (already using portal.snaponbraces.in)

