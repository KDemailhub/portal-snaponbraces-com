# One link settings panel, and the PIN refusal fixed

## What I found (checked live, not assumed)

There are three public link families, and they do not all use the same token:

| Link | Address | Token lives on | Where its PIN/expiry is set today |
|---|---|---|---|
| Companion mini-app | `/p/<token>` | the project | "Companion link settings" |
| Journey timeline | `/journey/<token>` | **the same project token** | "Companion link settings" (same place) |
| Phase link | `/phase/<token>` | the phase | "Phase share link settings" |
| Plan report | `/report/<token>` | the plan | "Plan share link settings" |

So your reading was right: Journey and Companion are one link with two views, governed by one panel — and nothing on screen said so.

### Why the PIN said "forbidden"

The companion PIN action is the only project action that does not recognise a platform administrator. Every other path — opening the project, editing it, setting a phase or plan PIN — allows an administrator explicitly; this one checks only "is this person attached to the project". Your real projects are attached to Apeksha, not to you, so the phase PIN saved and the companion PIN was refused. A rule gap, not something you did.

Three other actions share the same gap: issuing a capture token, and the two "unbilled / unquoted" registers, which quietly show an administrator fewer rows than exist.

### Two more defects found while checking

- In the phase panel, **Copy current link** builds a Journey address around a phase token, so the copied link cannot open. The "Phase Link" button builds the correct one — two buttons, two different links.
- In the relationship rail, **Open journey** passes an internal record number instead of a share token, so it always lands on "link not found".

## What I will build

### Turn 1 — one panel for all sharing on a project (plus the PIN fix)

A single **Sharing & links** panel, opened from the project or from a plan, listing every link that exists for that project in its natural order:

```text
Sharing & links — Rahul Ramesh
  Companion + Journey   /p/… and /journey/…      Active · PIN set · never expires
  Phase — Orthodontic Diagnosis Package          Active · no PIN · 30d
  Plan — Orthodontic Diagnosis Package + 3D      Active · no PIN · never expires
```

- Pick one row (or tick several) and apply in one place: revoke, re-enable, regenerate, expiry, PIN, and remarks from link holders. Multi-select applies the same PIN or expiry to every ticked link in one action, with a plain summary of what changed.
- Each row still keeps its own token, PIN and expiry — nothing is merged behind the scenes, so revoking a phase link never touches the plan or companion link. Companion and Journey stay one row because they genuinely share one token, and the row says so.
- Remarks from link holders stay available on plan and phase rows (as today) and stay unavailable on the companion row, because the patient replies through Messaging there — the row explains that instead of hiding the control silently.
- Who may change what is unchanged: the existing rules per link decide, and a row a person may not change is shown read-only with the reason.
- The old separate dialogs are replaced by this one panel, reached from the same buttons, so there is one place to look.

Fixes landing in the same turn:
- Allow a platform administrator to set or clear a companion PIN, matching every other project action. Access snapshot before and after; I stop if any other cell moves.
- Same alignment for capture-token issuing and the two registers.
- The phase copy button produces `/phase/<token>`; the rail's "Open journey" uses the project's share token.

Then in the browser: set a PIN on the companion row and confirm both `/p/` and `/journey/` ask for it; set a phase PIN and open the copied phase link; apply one expiry to two ticked rows and confirm each row shows it; confirm the plan report behaves as before.

### Turn 2 — the bulk loader

The pending step from the approved export plan: one screen next to the export that takes the ZIP or a single CSV, shows per sheet how many rows would be created, updated and skipped with the reason, and only writes after you approve — through the app's existing guarded paths, for the 24 loadable sheets.

### Turn 3 — the selective cleanup counts

I re-print exactly what goes and what stays from live data, and delete nothing until you confirm.

## Technical notes

`ShareSettingsDialog` becomes a multi-target panel: it lists rows built from the project's `share_token`, its phases' and plans' tokens, and reuses the existing writers unchanged (`set_patient_portal_pin`, `set_share_token_pin`, `revokeShareToken`, `setShareTokenExpiry`, `regenerateShareToken`). Multi-select loops those same calls per row and reports per-row success or failure. `set_patient_portal_pin`, `issue_capture_token`, `unbilled_procedures_register` and `unquoted_plan_options_register` gain the `has_role(auth.uid(),'admin')` branch the other patient paths already have. No new tables, no new permissions, all existing routes preserved.
