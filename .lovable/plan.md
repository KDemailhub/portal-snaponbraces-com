

# Comprehensive Enhancement Plan: Restore, Email, Tagging UX, General Messages

## 1. Restored Items Show Full Content (Not Just Thumbnails)

**Problem**: When restoring deleted plans/assets from archives, the plan sections (`plan_sections`) rows still exist but the media may show as empty thumbnails because `is_deleted` was toggled on the asset row only — the plan sections' `file_url` is intact but the asset gallery doesn't re-link. Additionally, restored case requests don't re-surface their attachments in the UI properly.

**Fix**:
- In `AdminArchives.tsx` restore function: when restoring a **plan**, also restore all associated assets (`assets` table) that share the plan's `related_id` or whose `file_url` matches any `plan_sections.file_url` for that plan
- When restoring a **case_request**, also restore any assets linked via `case_id = patient_id` that match attachments in the case request's `attachments` JSON
- When restoring a **phase**, also restore all plans under that phase (`treatment_plans.phase_id`) and their linked assets
- Add a helper function `restoreLinkedAssets(type, id)` that cascades the restore

## 2. Email Notifications — Full Implementation

**Email domain**: No email domain is currently configured. The previous setup did not persist. We need to re-establish it.

**Cost**: Lovable Cloud email is included in the plan — no additional per-email cost to you.

**Notification Templates Fix** (`NotificationSettings.tsx`):
- Templates currently don't save properly because `updateTemplate` fires on every keystroke. Add debounced save with a "Save" button per template instead of auto-save on change
- Add predefined event types dropdown: `new_case`, `case_converted`, `plan_published`, `plan_approved`, `plan_rejected`, `invoice_created`, `invoice_paid`, `payment_recorded`, `new_remark`, `new_message`, `asset_uploaded`, `user_registered`
- For each event type, show available placeholders contextually:
  - `new_case`: `{{patient_name}}`, `{{request_type}}`, `{{user_name}}`, `{{clinic_name}}`
  - `plan_published`: `{{patient_name}}`, `{{plan_name}}`, `{{phase_name}}`, `{{project_name}}`
  - `invoice_created`: `{{patient_name}}`, `{{invoice_number}}`, `{{amount}}`, `{{user_name}}`
  - etc.
- Add "Send Test Email" button per template — admin enters a recipient email, system calls `send-transactional-email` edge function with sample data

**Multi-recipient notifications**: Update `sendNotification` in `src/lib/notifications.ts` to:
- Accept optional `patientId` parameter
- Look up all primary + secondary users linked to that patient/project
- Send notification to each linked user (not just one `userId`)
- When email is enabled on the template, also invoke `send-transactional-email` edge function

**Email infrastructure**: Re-setup email domain, then scaffold transactional email templates for each event type.

## 3. Tag UX for Individual/Batch Attachments

**Problem**: Currently `TagSelector` appears once below all attachments in CaseSubmission — no way to tag individual files.

**Fix** in `CaseSubmission.tsx`, `CommunicationHub.tsx`, `PlanEditor.tsx`:
- Show a small TagSelector (compact mode) beneath **each** file thumbnail/preview
- Each file gets its own `tags[]` state tracked in a map: `Record<fileIndex, string[]>`
- When uploading, each file's tags are passed to the asset insert
- On mobile: tap a file thumbnail to expand its tag selector (collapsible)
- Support "Apply tags to all" button that copies one file's tags to all pending files

## 4. General/Direct Messages (Not Linked to Any Project)

**Current state**: CommunicationHub requires a `caseId` (patient_id). Messages page only shows project-linked conversations.

**Changes**:
- Add a "New Message" button in Messages page header
- Dialog: user selects recipient(s) — non-admin can only select admin; admin can select any user(s)
- User enters a subject line
- Creates a communication with `case_id = NULL` (requires schema consideration) or a sentinel value
- Since `communications.case_id` is NOT NULL, we need a migration to make it nullable OR use a reserved "general" patient ID

**Database migration**: `ALTER TABLE communications ALTER COLUMN case_id DROP NOT NULL;`
- Update RLS policy to allow reading general messages where `case_id IS NULL` and user is sender or recipient
- Add `recipient_ids jsonb` column to track who should see general messages
- Add `subject text` column for general message threads

**Messages.tsx updates**:
- Show general conversations in a separate "Direct" tab
- General conversations grouped by subject + participants
- CommunicationHub: if `caseId` is null/empty, operate in "direct message" mode

## 5. Email Domain Re-Setup

The email domain needs to be configured again since no domain exists. After setup:
1. Call `setup_email_infra` 
2. Scaffold transactional email templates
3. Create branded templates for each notification event type
4. Wire up `sendNotification` to also trigger email sends

---

## Files to Create/Modify

| File | Action |
|------|--------|
| `src/pages/AdminArchives.tsx` | Add cascading restore for linked assets/plans |
| `src/pages/NotificationSettings.tsx` | Debounced save, event type presets, placeholder hints, test email button |
| `src/lib/notifications.ts` | Multi-recipient support, email integration |
| `src/pages/CaseSubmission.tsx` | Per-file tag selectors |
| `src/components/CommunicationHub.tsx` | Support null caseId for direct messages, per-file tags |
| `src/pages/Messages.tsx` | "New Message" button, Direct tab, general conversations |
| `src/pages/PlanEditor.tsx` | Per-file tag selectors for media sections |
| Migration | Make `communications.case_id` nullable, add `subject` and `recipient_ids` columns |
| Transactional email templates | Branded templates for each event type |

## What Is NOT Changing
- RLS on assets, plans, phases (existing policies sufficient)
- Route structure (no new routes needed except potentially unsubscribe page)
- Storage bucket configuration
- Existing media persistence logic
- Archive permanent delete behavior

## Question: Email Domain

Your email domain is not configured yet. Before I can implement email notifications with test sending, we need to set up the email domain first. I'll include the setup action below.

