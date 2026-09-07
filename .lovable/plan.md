# Plan: make Workspace Management structured and reliable

## Confirmed current problem

From the live backend:

- `Illusion Aligners` exists as an organisation.
- It currently has **0 organisation members**.
- It has 2 Circles, both with **0 members** and **0 resources**.
- It has an active Lab record named `Illusion Aligners`; an earlier Clinic record with the same name is deleted.
- `Shivani - Illusion Aligners` exists as a user with global role `user`.
- Shivani has a Lab assignment to `Illusion Aligners`, but no organisation membership row.
- A parked/pending invite still exists for Shivani, marked “created with no access yet” because the lab record has 0 projects.
- There is also an older Vendor record named `Illusion Aligners` in another organisation, which can make the UI feel like there are multiple “Illusion Aligners” concepts.

From the message screen code:

- The recipient dropdown stays open because focusing the recipient search always opens it, choosing a recipient immediately focuses the search again, and there is no click-away/blur close behavior.
- The open dropdown is positioned over the message editor, so it can block typing the message.

## Goal

Turn Workspace Setup into one understandable flow:

```text
Organisation
  -> owner
  -> people
  -> records they belong to
  -> project access
  -> optional Circle sharing
  -> ready / parked with reason
```

The user should always know:

- what they just created,
- whether it created a login,
- whether the person can sign in,
- what projects they can see,
- whether Circle membership gives project access or only shared resources,
- what remains pending and how to finish it.

No email-domain work will be included in this plan.

## Changes to build

### 1. Fix the direct-message dialog

- Replace the custom recipient dropdown behavior with a controlled picker that closes when:
  - a recipient is selected,
  - the user clicks into Subject or Message,
  - the dialog loses focus,
  - the search text is empty.
- Stop auto-refocusing the recipient field after selection.
- Keep recipient chips removable.
- Keep the Send button disabled until subject, recipient, and message/attachment are valid.

### 2. Make Workspace Setup the main guided place

- Keep the setup stepper visible while working inside an organisation.
- Add a clear “current organisation” context panel for the selected organisation.
- Make the primary path visible in order:
  1. Organisation profile
  2. Owner
  3. People
  4. Records
  5. Access
  6. Circles
  7. Ready / needs attention

### 3. Separate “person”, “record”, “assignment”, and “Circle” clearly

On Add Person:

- Rename confusing labels so each object is explicit:
  - Login/person: the human account.
  - Organisation membership: belongs to this organisation.
  - Record assignment: clinic/lab/doctor/vendor/company record that grants project visibility.
  - Circle: shared tools/docs only, not project access.
- Show a before-save summary:

```text
This will create:
- Login: yes/no
- Organisation member: yes/no, role: member/viewer/admin/owner
- Assigned record: Lab: Illusion Aligners
- Projects visible now: 0
- Circle membership: optional, does not grant projects
```

### 4. Fix the parked/finalise experience

- Move “Needs attention” out of the Activity-only area and show it directly on People/Setup when a person is parked.
- For a 0-project person, replace the ambiguous “finalise” loop with explicit choices:
  - Add project/case under this record
  - Change assignment to a record with projects
  - Keep parked with no login
  - Cancel parked setup
- If the person already exists as a login and has an assignment but no org membership, show a repair action:
  - “Link this login to this organisation”
  - then recompute “projects visible”.

### 5. Handle the Illusion Aligners/Shivani case safely

- Add a reconciliation panel for duplicate/similar records such as:
  - Organisation: Illusion Aligners
  - Lab record: Illusion Aligners
  - Vendor record: Illusion Aligners in another organisation
- Do not merge or delete automatically.
- Show what each one is and where it belongs.
- Provide guided actions only where safe:
  - attach Shivani to the Illusion Aligners organisation,
  - keep her lab assignment,
  - leave Circle sharing optional,
  - keep the pending parked invite visible until resolved or cancelled.

### 6. Clarify access outcomes everywhere

- Every person row shows:
  - global role,
  - organisation role,
  - linked record,
  - Circle membership count,
  - projects visible,
  - whether they can currently use the app meaningfully.
- Add a zero-access message:

```text
This person is linked, but the linked record has no projects yet. They can sign in, but cases will appear only when projects are created under that record.
```

### 7. Backend access and safety checks

- Verify the database rules for:
  - organisation creation,
  - organisation membership,
  - record creation,
  - assignment creation,
  - Circle membership,
  - message recipients.
- If a user can create one part but cannot read or finish the matching part, fix that parity gap.
- Keep the rule that Circle membership alone does not grant clinical/project access.
- Keep admin-on-admin and owner-removal protections intact.

### 8. Verification

Before marking complete:

- Reproduce the direct-message bug and verify typing works after selecting a recipient.
- Walk the full Illusion Aligners-style flow:
  1. create organisation,
  2. create or select owner,
  3. add person,
  4. create/select Lab/Clinic/Vendor/Company record,
  5. assign access,
  6. optionally add to Circle,
  7. confirm the projects-visible count,
  8. confirm no stuck pending state remains without a clear action.
- Verify as platform admin and as an organisation owner/admin where applicable.
- Take before/after access-parity snapshots and confirm no unintended access widening.
- Run the app checks used for this project, including build and the route/query/searchable-select guards.

## What this deliberately does not do

- No email-domain setup in this workspace.
- No automatic merging of duplicate Illusion Aligners records.
- No change that makes Circle membership grant project access.
- No broad role expansion without proof of matching read/write rules.
