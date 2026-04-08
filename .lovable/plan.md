

# Plan: Pipeline Rollback, Comprehensive Audit Logging, Re-Auth for Critical Actions, and Critical Event Notifications

## Summary

Four interconnected systems: (1) Pipeline stage rollback with mandatory comments, (2) comprehensive audit logging across all modules with RBAC-scoped visibility, (3) password re-authentication dialog for critical/destructive actions, (4) critical event notifications to admins.

---

## 1. Pipeline Stage Rollback with Comments

**Current state**: `ProductionPipeline.tsx` only has "Next →" button, no backward movement, no comments on any transition.

**Changes to `ProductionPipeline.tsx`**:
- Add "← Back" button on each job card (hidden on first stage)
- Both "Next →" and "← Back" open a **StageTransitionDialog** requiring:
  - Mandatory comment/reason field (textarea, min 10 chars)
  - Display of current stage → target stage
  - For backward moves: highlight as "critical action" with warning styling
- On submit: update `production_jobs.current_stage`, insert `production_stages` record with comment in `notes`, log to `audit_logs` with user name, and send critical notification to admins for backward/skip moves
- The logged-in user's name is auto-captured from auth context

**New component `src/components/StageTransitionDialog.tsx`**:
- Reusable dialog with comment field, direction indicator, confirm button
- For backward moves, require re-authentication (see section 3)

---

## 2. Comprehensive Audit Logging Across All Modules

**Current state**: `logAction()` exists but is barely used. `AuditLogs.tsx` is admin-only, no RBAC filtering.

### 2a. Add `logAction()` calls to all critical operations

Insert audit logging into these files at their save/delete/update handlers:

| File | Actions to Log |
|---|---|
| `Billing.tsx` | Create/update/delete invoice, status change (draft→published→paid), delete line items |
| `ReceiptsList.tsx` + receipt creation in `Billing.tsx` | Create/delete receipt, payment recorded |
| `ExpensesList.tsx` | Create/update/delete expense |
| `PatientDetail.tsx` | Update patient details, archive/restore, phase create/delete, plan status changes, task CRUD |
| `PlanEditor.tsx` | Plan save, section add/remove, status change, publish |
| `CaseSubmission.tsx` / `WorkOrderDetail.tsx` | Submit case, update status, convert case |
| `ProductionJobEntry.tsx` | Create/update job, assign designer/technician |
| `ProductionPipeline.tsx` | Stage transitions (forward/backward) with comments |
| `DispatchDashboard.tsx` | Create shipment, update delivery status |
| `Inventory.tsx` | Add/edit items, stock transactions |
| `TeamManagement.tsx` | Role changes, user creation, assignment changes |
| `Settings.tsx` | Entity CRUD |

### 2b. RBAC-Scoped Audit Log Visibility

**Changes to `AuditLogs.tsx`**:
- Admin: sees all logs (current behavior)
- Staff roles (production, coordinator, dispatch, designer): see logs where `target_type` matches their domain (e.g., production role sees `target_type IN ('production_job', 'production_stage', 'shipment')`)
- Accounts: sees financial logs (`target_type IN ('invoice', 'receipt', 'expense')`)
- Add `target_type` filter dropdown and date range picker
- Add severity badge: normal vs critical (backward pipeline moves, deletions, financial changes)

### 2c. Contextual Audit Tab

Add an "Activity Log" section/tab to:
- `Billing.tsx` (invoice detail) — shows logs for that invoice
- `ProductionJobEntry.tsx` — shows logs for that job
- `PatientDetail.tsx` — already has activity but enhance with formal audit log entries

---

## 3. Re-Authentication for Critical Actions

**New component `src/components/ReAuthDialog.tsx`**:
- Modal dialog asking user to enter their password to confirm critical action
- Calls `supabase.auth.signInWithPassword()` with current user's email + entered password
- On success: executes the callback action
- On failure: shows error, blocks action
- Auto-triggered when session is older than 30 minutes (check `session.expires_at` or use a timestamp comparison)

**Critical actions requiring re-auth** (when session age > 30 min):
- Pipeline backward/skip stage moves
- Delete invoice, receipt, expense
- Change invoice status from published → draft
- Permanent delete from archives
- Role changes in TeamManagement
- Bulk financial operations

**Integration pattern**: Wrap each critical action handler with a `requireReAuth()` utility that checks session freshness and shows the dialog if needed.

---

## 4. Critical Event Notifications to Admin

**Enhance `src/lib/audit.ts`**:
- Add `severity` parameter: `'normal' | 'critical'`
- When `severity === 'critical'`, auto-send notification to all admin users using existing `sendNotification()` with `eventType: 'critical_event'`

**Events classified as critical**:
- Pipeline stage moved backward
- Pipeline stage skipped
- Invoice/receipt/expense deleted
- Invoice status reverted (published → draft)
- Permanent record deletion
- Role change
- User deactivation

**Database migration**: Add `severity` column to `audit_logs` table (default `'normal'`), seed a `critical_event` notification template.

---

## 5. Additional Recommendations (included in this plan)

- **Audit log export**: Add CSV export button on AuditLogs page for compliance
- **Session freshness indicator**: Show a subtle badge in header when session is "stale" (>30 min)
- **Audit log retention**: Add auto-archive trigger — logs older than 90 days get `is_archived = true`

---

## Database Migration

```sql
-- Add severity to audit_logs
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS severity text DEFAULT 'normal';

-- Seed critical event notification template
INSERT INTO notification_templates (event_type, title_template, body_template, is_email_enabled)
VALUES ('critical_event', '⚠️ Critical: {{action}}', '{{user_name}} performed {{action}} on {{target_type}} "{{target_name}}". Reason: {{details}}', true)
ON CONFLICT DO NOTHING;
```

## File Change Summary

| File | Change |
|---|---|
| **Migration SQL** | Add `severity` column, seed notification template |
| `src/lib/audit.ts` | Add `severity` param, auto-notify admins on critical events |
| `src/components/ReAuthDialog.tsx` | **New** — Password re-auth modal |
| `src/components/StageTransitionDialog.tsx` | **New** — Comment + direction dialog for pipeline moves |
| `src/pages/ProductionPipeline.tsx` | Add "← Back" button, use StageTransitionDialog for all moves, audit log + critical notification |
| `src/pages/AuditLogs.tsx` | RBAC filtering, severity badges, target_type filter, date picker, CSV export |
| `src/pages/Billing.tsx` | Add `logAction()` on all CRUD, re-auth on delete/revert, activity log tab |
| `src/pages/ProductionJobEntry.tsx` | Add `logAction()`, activity log section |
| `src/pages/PatientDetail.tsx` | Add `logAction()` on critical operations |
| `src/pages/ExpensesList.tsx` | Add `logAction()` + re-auth on delete |
| `src/pages/Inventory.tsx` | Add `logAction()` on stock changes |
| `src/pages/TeamManagement.tsx` | Add `logAction()` + re-auth on role changes |
| `src/pages/DispatchDashboard.tsx` | Add `logAction()` on shipment events |
| `src/pages/Settings.tsx` | Add `logAction()` on entity CRUD |

