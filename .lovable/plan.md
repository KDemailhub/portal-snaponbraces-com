# Four items: health report, searchable selects, magic link, visual hierarchy

No email work in this workspace. Nothing in items 1 or 4 touches access, money or data logic — if any proposed change would, I stop and report instead.

## What I already verified (before this plan)

Live database, read-only:

- Paid invoices not locked: **0** of 107 invoices — clean.
- Invoice status spread: paid 67, sent 21, draft 12, issued 3, rejected 2, overdue 1, approved 1.
- Credit lots: 2 lots, issued 93.34, remaining 93.34, **0 negative**, 0 over-remaining.
- Contribution claims: 5 `void`, 1 `shadow` — **0 live claims**, as expected.
- Vendor orders: **0 rows** — nothing stuck, but also nothing exercised.
- Inventory items with negative stock: **0**.
- Production jobs: 22 rows, all with a stage set (queued 17, delivered 2, design 1, design approval 1, dispatched 1) — 0 with no stage.
- The self-check routines do exist (`invoice_reconciliation_report`, `invoice_transition_selftest`, `credit_note_selftest`, `identity_writes_selftest`, plus `bill_procedures_selftest`, `credit_lot_selftest`, `receipt_duplicate_selftest`, `plan_estimate_selftest`, `lock_backfill_selftest`, `notification_key_reconciliation`), but **both read-only database tools are denied permission to execute them**. So I have not run them yet and will not claim their result.
- Dropdowns: 74 files import the select control; the control itself has **no search at all**. Biggest lists: rate cards 29 options, billing 26, preset forms 25, billing list 21, plus ~39 more files whose options are generated from live data (entities, presets, catalogue, recipients, assignment targets) and can be far longer than their code suggests.
- Sign-in: only password and Google today. No passwordless code path anywhere in the app.

## Order of work

### Step 1 — Module health report (report only, no fixes)

Cover billing, operations, production, dispatch, inventory, vendor, rate cards, contribution ledger, financial ledger. For each: does the page load, does its main action complete, does its data add up.

Method:
- Run every self-check routine through a signed-in privileged session (the browser-driven route), since the read-only tools cannot execute them. If a routine still cannot be run, I will say so plainly and reproduce its logic as a plain read-only query rather than report a number I did not get.
- Walk each module's page in a signed-in browser session and record: renders / renders empty / errors, plus one primary action attempted per module.
- Paste every figure you listed, including reconciliation drift per row and the pass/fail counts.

Findings get listed and ranked. Nothing is fixed in this step — you pick the order.

Note in advance: vendor orders and expenses have almost no rows (0 and 4), so those modules can only be reported as "renders, untested by real data" unless you want me to exercise them with a test record.

### Step 2 — One searchable select, used everywhere

1. Publish the full audit table first: control, file, option count, source (fixed list vs live data), has search today. Every one of the 74 files, not a sample.
2. Add a single searchable select built from the components already in the project (the existing command/popover pieces, same as the two pickers that already work well). One component, one behaviour, keyboard navigable.
3. Convert only the controls above roughly 8 options, and every control whose options come from live data. Short fixed lists stay plain.
4. Convert in batches by module, checking the app after each batch. Selected value, saved value and validation behaviour stay identical — this is presentation only.
5. Add a lint rule so a new long dropdown without search fails the check, to stop the pattern re-growing.

The event-type dropdown on notification templates is included, but as one of the converted list, not a one-off patch.

### Step 3 — Magic link: answer, then your decision

Written answer covering what the platform supports, what the app does today, what it would cost to add, and my recommendation with reasoning about mailbox-as-key risk. No code this step. My recommendation is previewed below.

### Step 4 — Visual hierarchy: proposal, then approval

Written proposal with the four state rules, the depth rules, collapsed-state rules, message-tone rules and clickable-vs-static rule, all expressed with the colours and components already in the project. Two or three example screens rendered for your review before anything is applied broadly.

## Magic link — my answer up front

The platform does support passwordless email links and one-time codes for existing accounts; the app has never used them. Sign-in today is password or Google, with a hard gate that signs out anyone without a registered profile or role. Templates for a login-link email already exist from earlier email work, unused.

Cost to add: a second tab on the sign-in screen, a per-user or per-role switch, and the same registered-user gate applied to the link path. Small.

My recommendation: **offer it, but gated by role.** Allow the login link for patients and external doctors, who are occasional users with no password worth remembering, and require a password for every internal staff role and every administrator. Reasoning: a login link makes the mailbox the key, and for staff that key opens many patients' records at once, so the blast radius of a shared or compromised inbox is unacceptable; for a patient the link opens only their own record, which the same inbox already receives notifications about, so the link adds little new exposure. Second best is not offering it at all. I would not offer it to staff under any configuration.

## Visual hierarchy — direction I would propose

Refinement, not restyle. Existing colours and components only.

- **Four states, one rule each.** Editable: normal surface, visible border, cursor changes on hover. Read-only: no border, quieter text, no hover response — it reads as printed, not broken. Not permitted: same quiet treatment plus a lock cue and a short reason on hover, so it never looks like a bug. Busy: the control keeps its shape and colour, gains a spinner and holds its label, so a slow save never looks like a dead button.
- **Depth by weight, not by borders.** Page title largest and boldest, section headings smaller with a hairline rule, cards raised slightly off the page, rows flat inside the card with hover only on rows that do something. Four levels, each visibly different without counting lines.
- **Collapsed sections announce themselves**: a chevron that rotates, a count or summary of what is inside, and a tinted left edge while open.
- **Message tone as four fixed shapes**: informational quiet grey, instruction with an accent left edge, warning amber, error red — never grey text carrying a warning.
- **Clickable vs static**: anything you can click gets a hover response and a pointer cursor; anything static gets neither, everywhere, extending what already happens on chips.

## Technical notes

- Self-check routines are `SECURITY DEFINER` with execute revoked from the read roles; the health report therefore runs them from an authenticated privileged session in the browser rather than the SQL tools.
- Invoice reconciliation drift comes from `invoice_reconciliation_report()`; invoice amounts live in `amount_base` / `amount_usd`, so any hand-rolled fallback check uses those columns.
- The searchable select wraps the existing command primitive and keeps the current select's props, so call sites change import and markup only, never handlers.
- Visual hierarchy changes land in the shared UI primitives and token file, so 112 pages inherit them without per-page edits.
