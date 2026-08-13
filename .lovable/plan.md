# Close email delivery in this workspace

## Verified findings

### What people experience today

When the app says a notification was sent, the **in-app notification can still appear**, but that does not prove an email reached anyone. A patient or clinic may see nothing in their inbox even though staff believe the notice was sent. Historical records confirm 21 accepted sends, but the workspace currently has no configured email sender domain, so new app emails are not in a dependable, finished state.

### What the live system actually contains

- The 31 `pending` records are **not 31 emails currently waiting to send**. They are the first log entry for 31 historical attempts: 19 were later sent, 10 expired into dead letter, and 2 bounced. The active queues and dead-letter queues are now empty.
- The displayed 21 `sent` records are historical accepted sends. Two of those message histories later recorded bounces, which is why the latest final-state view shows 19 sent and 2 bounced.
- Three scheduled jobs are live: two maintenance jobs and the event dispatcher. No permanent email job is listed while the queues are empty.
- The database does contain on-demand email wake-up triggers. A new queued email is intended to start `process-email-queue` automatically, and the job removes itself after both queues empty. Therefore, an absent idle email job is not by itself a defect.
- The original email job was **explicitly removed on 1 June**, before the TanStack migration, by a migration saying sends had moved directly to Resend. The TanStack migration did not cause that removal. Later work restored Lovable's on-demand queue functions and triggers.
- The May sender mismatch was real historical configuration drift. Current auth and app-email code consistently use `info.inkd.snaponbraces.com`; the obsolete `notify.portal.snaponbraces.in` sender is no longer present in active email code.
- The blocking configuration gap is this workspace: **no email domain is configured here**. Having `inkd.snaponbraces.com` attached as the website domain does not automatically verify `info.inkd.snaponbraces.com` as an email-sending domain.

## Decision on old messages

**Selected: start clean.**

- No patient or clinic will receive a delayed notice reconstructed from May–August history.
- This avoids obsolete approvals, reminders, billing notices, or links arriving months late and contradicting the current project state.
- Keep the historical log as an audit record; do not present its old `pending` rows as a current backlog.
- Future emails begin only after the sender domain and queue are verified end to end.

## Minimal completion steps

1. **Configure `info.inkd.snaponbraces.com` in this workspace.** Use the managed email-domain setup and add the exact DNS delegation values it provides. Do not reuse remembered DNS values or configure Resend on the same subdomain.
2. **Provision the managed queue for this workspace.** Refresh the queue processor, its protected credential, wake-up triggers, and on-demand scheduler against the TanStack route already present at `/lovable/email/queue/process`.
3. **Reconcile the existing branded templates.** Preserve the current auth and transactional template designs, but re-scaffold their delivery wiring where necessary so both paths use the configured `info.inkd.snaponbraces.com` sender and the same managed queue. Remove no templates merely because older edge copies remain as rollback/history unless they are proven active duplicates.
4. **Publish once after setup.** Publishing is required to provision the live environment's queue credential and scheduler; repairing only the test workspace does not prove the public app can send.
5. **Run two fresh, harmless tests.** Send one authentication test to an internal address and trigger one ordinary app notification to an internal address. Confirm: the app action succeeds, the inbox receives the email, and the latest delivery log moves from pending to sent for the same message ID.
6. **Verify idle and failure behaviour.** After the queue drains, confirm that no permanent email job is expected; enqueue one more controlled test and confirm the wake-up trigger recreates processing. Also confirm a deliberate invalid-recipient test records a clear final failure without blocking later messages.
7. **Close with a concise operational record.** Record the verified sender domain, test timestamps, final states, and that historical messages were intentionally not replayed. Treat future `pending` counts by latest status per message, not raw log rows.

## Acceptance criteria

- `info.inkd.snaponbraces.com` is active in this workspace.
- Both auth and app notifications use that sender domain; no active Resend path or old portal sender remains.
- A fresh auth email and a fresh app email reach controlled inboxes from the published app.
- Each test has one deduplicated final delivery state correlated by message ID.
- A newly queued message wakes processing even when no email cron job was visible beforehand.
- The 31 historical attempts are retained for audit but none are resent.
- Staff wording does not imply email delivery merely because an in-app notification was created; delivery status comes from the final email log state.

## Practical advice

Do not use the raw count of `pending` log rows as the queue size: each email keeps its earlier pending row and gains a later final row. Monitoring must always show only the newest row for each message. The fastest safe closure is to configure the domain now, provision the queue, publish, and prove two fresh deliveries—without replaying old clinical or billing communications.