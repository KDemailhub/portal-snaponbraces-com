# Clinical workflow repair for real chair-side use

## Outcome
Clinical staff can reliably add procedures directly or through a draft plan, edit proposed plans, start and complete work once, and hand completed work into billing or the existing task/hand-over flow. Mobile voice notes remain fully usable, while notes and audit events are grouped instead of flooding one long ledger.

## What will change

### 1. Reliable procedure creation and status changes
- Make every direct-add path return and verify the saved procedure before showing success.
- Fix the tooth-chart quick-add path so it includes the clinician identity required by the existing access rules.
- Preserve entered values after a refusal and show the real, actionable reason.
- Use one guarded procedure transition path for Start and Complete. A stale, inaccessible, or already-completed record will not create false success messages, history, or notifications.
- Refresh the chart, summary, execution list, and unbilled list after confirmed changes.

### 2. Editable proposed plans without duplicate procedures
- Add Edit to proposed/un-finalized plan options, prefilled with their name, linked findings, procedures, quantities, teeth, and fees.
- Save edits back to the same plan rather than creating a second option.
- Finalization will create only missing planned procedure records and verify every write.
- Un-finalizing will be blocked when linked procedures have started, completed, or been billed. When all linked rows are still untouched planned work, they can be safely reconciled with the edited proposal before re-finalization.
- No clinical or financial history will be deleted.

### 3. Clear billing and task handoff
- Keep billing deliberate: completed procedures enter the existing “Performed but unbilled” register.
- Show “Add to draft invoice” to roles allowed by the Grid and a clear “billing is done by accounts” state to other roles.
- Add a procedure-level “Create task” action using the existing project task rules.
- Reuse the existing task hand-over control, so the receiver is notified and must already have project access; handing over never grants access.

### 4. Mobile-safe voice notes
- Constrain the review window to the phone viewport, make its content independently scrollable, and keep the save actions reachable above the device safe area and keyboard.
- Stack and wrap audio, retention, AI, discard, and save controls on narrow screens without horizontal overflow.
- Keep transcript-first behavior, optional AI analysis, optional audio storage, and retention choices unchanged.

### 5. Less-cluttered clinical record
- Replace the single long Clinical “Procedures & Ledger” stream with collapsible sections:
  - Procedures requiring action
  - Completed and billing
  - Clinical notes and voice transcripts
  - Procedure activity and audit history
- Group procedure created/started/completed events by procedure inside the activity section.
- Preserve every underlying note and audit event; this is presentation cleanup, not deletion.

## Technical details
- Add database functions for atomic, access-checked procedure transitions and safe plan finalization/reconciliation. They will verify expected prior state and return whether a row actually changed.
- Keep the current project-access and provider-attribution rules. No permission broadening and no automatic billing.
- Extend the existing procedure transition helper rather than duplicating transition logic in the chart and execution list.
- Reuse the existing task, hand-over, notification, billing, accordion, money-format, and design-system components.

## Verification
- Prove direct add, chart add, draft-plan edit, finalize, safe un-finalize/re-finalize, Start, Complete, and duplicate-click refusal.
- Prove completed procedures appear in billing and that task hand-over notifies only an already-authorized recipient.
- Walk an allowed clinical role and a low-access role to confirm success and refusal paths.
- Check the voice-note review and all clinical accordions at phone and desktop sizes, including long transcripts and the on-screen keyboard area.
- Run targeted tests, existing safeguards, and the live build/error checks before completion.
