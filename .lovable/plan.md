# Turn 3 — Resource assignment through Circles

## Step 0 — Re-run Turn 1's proof under the new harness (before anything else)

`circle_turn1_selftest` is already rewritten to run as a normal signed-in user with
identity switching, and every Turn 1 check still lives inside it. I re-ran it at the end
of Turn 2 and it returned 17/17 PASS — that run included all eight original Turn 1
checks under the new harness, not the old elevated one.

So Step 0 is a confirmation run and a written statement of which of those 17 lines are
the original 8, so the record is unambiguous. If any of them flips, I stop and report
before touching anything else.

## What I found before planning (two things change the shape of this turn)

**1. `circle_resources` already accepts `tool` and `kb_document`.** The validation trigger
written in Turn 1 covers both, plus product, inventory item, consent template and preset.
Nothing to add there — only to prove it works end to end.

**2. `kb_documents` already has a column called `org_scope` (text).** The table has zero
rows, so nothing depends on it. Adding a second column named `org_id` would be exactly the
duplicate-mechanism trap this project has already cleaned up twice. See the decision below.

**Good news on the constraint you set:** tool access never passes through
`can_access_patient`. Every route to a tool — the Tools page, the Tools Library, the tool
viewer, and the signed-URL server function — reads the `tools` table through the caller's
own permissions, and that table's read rule already ends in `can_use_tool(...)`. Extending
that one function reaches every existing caller with no parallel path and no contact with
patient access. Knowledge documents are the same story: search reads them through the
caller's permissions, so one rule change covers it.

## Two decisions I need from you

### Decision 1 — What makes a person a member for tool purposes?

A Circle can hold people and entities (clinics, labs, companies). If a Circle grants a
tool, who gets it?

- **Option A (recommended): people listed directly, and people who belong to a listed
  entity.** Add the clinic once and everyone at that clinic gets the tool. This is why
  you can add entities at all, and it matches how project access already works.
- **Option B: only people listed by name.** Simpler to reason about, but adding a clinic
  to a Circle would then grant nothing, which will read as a bug.

Either way this only decides who gets a *tool or a document*. It cannot widen patient or
clinical access.

### Decision 2 — The knowledge-document column name

- **Option A (recommended): add `org_id` to `kb_documents` and retire `org_scope`.**
  `org_scope` is a loose text field with no rows behind it; `org_id` is a real reference to
  an organisation, which is the convention every other table uses. I would document
  `org_scope` as retired and leave it in place unused, rather than dropping a column in the
  same turn as new work.
- **Option B: keep `org_scope` and put the organisation reference in it.** No new column,
  but it stays an unenforced text field — the exact shape that has bitten this project
  before.

## What gets built

- `org_id` added to `tools` (1 row) and `kb_documents` (0 rows), as a real reference to an
  organisation, nullable. **NULL means platform default — visible to every World**, the
  standing rule. The single existing tool becomes NULL, so nobody's view changes today.
- `can_use_tool` gains one extra branch: a tool assigned to a Circle the caller belongs to.
  Existing branches (direct user, category, role) are untouched and keep their current
  order, so anyone holding a direct assignment today is unaffected.
- Organisation gating: a tool or document belonging to one organisation is not visible from
  another. NULL rows stay visible to all.
- Knowledge documents reachable through a Circle become visible to that Circle's members,
  added to the existing read rule rather than replacing it.
- Resource pane in the Circles tab: `TwoPaneMemberPicker` reused with a resource fetcher
  (tools and knowledge documents), same search and type filter, SubmitButton for every
  mutating action, `notPermitted` shown where it applies.
- Authority: owner, admin and manager may assign and unassign resources. Creating,
  renaming and deleting a Circle stays owner and admin. Enforced by the database, not the
  screen — the existing `circle_resources_write` rule already covers this and will be
  proven, not assumed.

## Verification, live SQL, under the new harness

Extending the self-test rather than writing a second one:

- parity `pre_turn3` / `post_turn3` — expected byte-identical on both permission and
  project access
- a Circle member resolves the tool through `can_use_tool` and can read the row; a
  non-member gets false and reads zero — as real signed-in users, not elevated
- a direct `tool_assignment` still resolves after the change (regression guard)
- a manager may assign and unassign a resource but still cannot create, rename or delete
  the Circle
- a tool belonging to one organisation is invisible from the other; a NULL-org tool is
  visible from both
- the Data Quality orphan check reads zero and the test leaves no rows behind

## Technical notes

- `can_use_tool` stays `SECURITY DEFINER STABLE` with a fixed search path; the new branch
  joins `circle_resources` to `circles` to `circle_members`, filtered on `is_deleted = false`
  and matching on `tools.id`, and is wrapped so a NULL never reads as true.
- No change to `can_access_patient`, `can_access_plan`, or any clinical helper. If the
  implementation turns out to need one, I stop and hand it to Turn 5.
- `tools` and `kb_documents` gain `org_id uuid REFERENCES public.organisations(id)`, indexed.
- Soft-delete registry and lint stay authoritative: the new query sites filter
  `is_deleted`/`archived_at` per the documented convention.
