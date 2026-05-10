# Restore Inbox + verify integrations

## What's actually broken right now

From the live network trace + DB inspection:

1. **`get_my_inbox` RPC returns 400** — `column reference "due_at" is ambiguous`. The ORDER BY at the end of the function references `due_at` / `created_at` unqualified; Postgres can't tell whether it's the OUT column or an inner table column. This breaks the **Next Actions** tab of `/inbox` for everyone.

2. **Quick Capture inbox** — your latest pending capture (`tested 1234 tested 1234`, created today 06:27 UTC) **is in the database** and owned by your user. The list query `useQuickCaptures({status:'pending'})` is correct and RLS allows it. So the row should appear when you open `/inbox` → "Quick Capture Inbox" tab. The most likely reason you saw "nothing" is that the Inbox page defaulted to the **Next Actions** view, which is currently 400-ing because of bug #1 — that error visually swallows the tab content.

In other words: fixing #1 almost certainly resolves the symptom you reported.

## Plan

### Step 1 — Fix `get_my_inbox` ORDER BY

Wrap the UNION in a subquery so the outer ORDER BY only sees the OUT columns (no ambiguity), and keep the same ordering semantics:

```text
RETURN QUERY
SELECT * FROM (
  <existing 5 UNION ALL branches, unchanged>
) inbox
ORDER BY
  CASE inbox.severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END,
  COALESCE(inbox.due_at, inbox.created_at) ASC
LIMIT GREATEST(_limit, 1);
```

Single migration, function-only change, no schema/RLS impact.

### Step 2 — Verify Quick Capture flow without code changes

After step 1 deploys, walk `/inbox`:
- **Next Actions** tab → loads (no more 400).
- **Quick Capture Inbox** tab → shows the pending row. AI Review / Attach / Archive / Delete still work (CaptureCard unchanged).
- **All Users** tab (admin) → admin sees every user's pending captures.

No code edits expected here; this is verification only.

### Step 3 — Light smoke pass on the other recently-touched surfaces

Read-only check that earlier refactors didn't regress neighbours. Pages to open and confirm render + primary action:

- `/` Dashboard, `/cases`, `/billing`, `/inventory`, `/production`, `/crm`, `/analytics`, `/global-kanban`, `/journey/:id`, `/work-order/:id`.
- Skeleton loaders show on slow loads (no plain "Loading…" text).
- Module accent strip visible per route.
- `<Can>` gates still hide vendor-only / admin-only buttons for non-matching roles.

Any regression found becomes a tiny follow-up edit, not part of this plan.

### Step 4 — Document the fix

Append a one-line entry to `.lovable/plan.md` under "Done" so the next AI loop knows the inbox RPC was repaired and doesn't reintroduce the bug.

## Out of scope

- No changes to `quick_captures` table, RLS, or the Quick Capture UI.
- No new features. This is strictly: fix the regression, then verify the rest of the system still works.

## Why this is safe

The only mutation is a `CREATE OR REPLACE FUNCTION` on `get_my_inbox`. Signature, return shape, security model, and result set are identical — only the ORDER BY's column resolution changes. No client code needs to be edited.
