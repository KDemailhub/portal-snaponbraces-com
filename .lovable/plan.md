# Item 0 findings, then the work queue

## ITEM 0 — the one drifting document (investigated, live SQL)

All 93 documents were re-checked. Exactly one is non-zero:

```text
 invoice_number | status | amount | credits | receipts | bal  | drift
 INV-2026-0027  | paid   |  37.76 |   15.00 |    66.10 | 0.00 | -43.34
```

Every receipt on that invoice, in order:

```text
09:04:30.670  +20.00 cash  ref NULL      "dummmy entry"      legitimate
09:04:56.031  +20.00 cash  ref 46546161  "dummmy entry"      legitimate
09:04:56.031  +20.00 cash  ref 46546161  "dummmy entry"      DUPLICATE (154us) - already reversed
10:35:48.723   +2.00 cash  ref NULL      "kjhkojb"           your test
10:40:01.054  -20.00 cash  ref ...-REV   reversal of the 154us duplicate
10:59:39.461   +4.50 cash  ref NULL      "kjhhkuh"           your test
11:00:21.264   +5.30 cash  ref NULL      "sejfhoewjfhn"      your test
11:00:21.348   +5.30 cash  ref NULL      "sejfhoewjfhn"      DUPLICATE (85us) - already reversed
11:00:58.180   +2.40 cash  ref NULL      (no note)           your test
11:01:20.456   +1.90 cash  ref 12324645  "lihjoiho"          your test
11:01:39.900   +6.40 cash  ref NULL      "5+64"              your test
11:13:40.113   -5.30 cash  ref ...-REV   reversal of the 85us duplicate
11:16:16.010   +3.60 cash  ref chekc     "checklj"           your test
```

Conclusion: **both duplicates are already reversed. No duplicate remains.** The
-43.34 is not a duplicate and not a bug in the money: the invoice is worth 37.76,
carries a 15.00 credit note, so 22.76 was owed - and 66.10 net has been paid in.
The document is overpaid by exactly 43.34 by your own test payments entered after
the reversal.

So the drift number is measuring the wrong thing. The report computes
`amount - credits - receipts - balance_due` and `balance_due` floors at 0.00, so
any overpayment shows up as drift. Overpayment-as-credit is on your preserve list,
which means overpayment is a legitimate state and must not be reported as
imbalance. Separately, live SQL shows `credit_lots` is **empty (0 rows)** - the
overpayment on this invoice has not produced a credit lot, so the money is paid in
but not represented as usable credit anywhere.

WHAT IT IS: a health report that flags any invoice whose money does not add up.
WHY IT MATTERS: it is the standing alarm for lost or double-counted cash.
WHAT BREAKS IF WRONG: it cries wolf on normal overpayments, so a real one gets
ignored. REVERSIBLE: yes, it is a read-only report.

Options:

1. **Teach the report about overpayment (recommended).** Add an `overpaid` column;
   drift counts only money that is genuinely unaccounted for. Result: 93/93 read
   zero, and INV-2026-0027 shows overpaid 43.34.
2. Reverse 43.34 of your test receipts. Result: zero, but it destroys test data you
   may still want and leaves the report still mis-flagging future overpayments.
3. Leave as is and treat -43.34 as expected. No work, but the alarm stays noisy.

Option 1 also exposes the second half: **overpayment should create a credit lot**.
I will report on that as a separate finding and not change money behaviour in the
same turn as the report change (one money change per turn).

## ORDER OF WORK

Your order, with item 0 resolved first. Each item is a stop point; after each you
get: what completed, what was skipped, what to click, what signals failure.

1. Item 0 fix (report only, plus the credit-lot finding written up).
2. Item 1 - SubmitButton everywhere.
3. Item 2 - remaining double-submit backlog, worst-first.
4. Item 3 - soft-delete convention + lint check.
5. Item 4 - procedure -> invoice bridge + unbilled register.
6. Item 5 - plan -> estimate bridge.
7. Item 6 - backup/restore safety.
8. Item 7 - dead wiring.

## ITEM 1 - button feedback everywhere

Roll the existing shared `SubmitButton` + `useSubmitGuard` onto every mutating
action: disabled on press, spinner inside, present-tense label, pressed styling
held, `pointer-events: none`, re-enabled on success AND failure with the error
shown, and a stage label for anything over ~1s.

Coverage: case submission, approve/reject/hold, dispatch, messages, consent
generate, appointment create/confirm/reschedule, plan finalize, provisioning,
estimates, all imports, inventory item create. I will enumerate the files changed
and any I could not convert, with the reason.

Reversible: yes, presentation only. No money or access logic touched.

## ITEM 2 - double-submit backlog

In your order: `CaseSubmission.tsx:604`, `AppointmentRescheduleDialog.tsx:53/61`,
`ConsentGenerateDialog`, `CommunicationHub.tsx:174` + `Messages.tsx:204`,
`AttachToDialog.tsx:309-530`, `TreatmentPlanOptionsPanel.tsx:222`,
`ProvisionMemberDialog.tsx:173`, `EstimateBuilder.tsx:438`,
`BulkImportDialog.tsx:221`, `InventoryImportDialog` batch, inventory item create.

Rules applied to every one: route through `useSubmitGuard` (synchronous ref, so a
same-tick second click is dropped); any DB-level duplicate key `COALESCE`s every
nullable column; and each guard gets a test that is shown FAILING before the fix
and passing after. Case submission and plan finalize additionally get a DB-side
guard, because those create rows money later depends on.

## ITEM 3 - soft-delete convention

25 tables `is_deleted`, 5 `deleted_at`, 2 `archived_at` - and `patients` is one of
the odd two. No renames. Instead: write the convention down, publish one helper
that answers "is this row deleted" per table, audit every query site that reads a
soft-deletable table, and add a lint check (same shape as the existing
`lint-uncapped-queries` script) that fails when a query touches a soft-deletable
table without the right filter. This lands BEFORE the bridges, because a bridge
built on the wrong column produces a silently wrong revenue report.

## ITEM 4 - procedure -> invoice bridge

An idempotent action that turns completed, unbilled procedures into invoice lines
(append to an open draft, or create one), plus a "performed but unbilled" register
per project and global, with age. Idempotency is enforced in the database, not the
UI, so a retry cannot bill twice. Existing 95 invoices are not touched. The bridge
respects the item 3 delete filters.

Note against your hard rule: the bridge records what was billed, it does not
activate any consultant rate card. All 6 `procedure_records` still point at one
admin login; no payout logic is switched on here.

## ITEM 5 - plan -> estimate bridge

Carry a plan's selected option, pricing and line items into an estimate in one
action, idempotent, preserving the approved/rejected estimate statuses you asked
to keep.

## ITEM 6 - backup and restore safety

Restore moves onto the single-transaction path: FK-ordered, all-or-nothing, with an
export manifest (timestamp, schema version, row counts, checksum), a refusal on
version mismatch, and a dry-run preview that writes nothing. Stated plainly in the
UI and in docs: **179 storage objects (clinical PDFs, radiographs) are NOT backed
up.** Named as a gap, not attempted this pass.

## ITEM 7 - dead wiring

Make the five chip types navigate (findings, remarks, work orders, plan options,
jobs). Reconcile notification keys: 31 templates that can never fire, 8 reaction
rules listening for events never emitted, 4 emitted events with no rule, 6
dot-vs-underscore duplicates. Key reconciliation only - **no email sending, no
domain work, no queue provisioning** in this workspace.

## Out of scope, deliberately

- All email delivery work. Noted for the return: the four queue functions lose
  their `search_path` on every reprovisioning and must be re-applied after
  provisioning, not by migration alone.
- DPDP compliance. Separately noted: the app still carries HIPAA framing, which is
  wrong for an India-based practice.
- Consultant rate card activation, until `performed_by_entity_id` is resolved on all
  6 procedure records.
- Preserved untouched: overpayment-as-credit, estimate approved/rejected statuses,
  public branding bucket.

## Technical notes

- Every access-touching change gets a `access_parity_snapshots` pre/post pair with a
  row-by-row diff. Items 1-7 as scoped are expected to be zero-change on parity.
- Money-touching turns are one change per turn.
- `invoice_reconciliation_report()` is not callable from the read tooling
  (permission denied for the restricted role); I verify it by running its body
  inline, which is what produced the table above.
- `docs/PRODUCTION-STATUS.md` is updated at the end of each item.
