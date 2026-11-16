# Draft invoice issuing correction

## Live diagnosis

The live `invoices_enforce_draft_leave` trigger required
`place_of_supply_country` even though Billing shows **Tax location (optional)**
and saves the optional legacy text field. Every missing-field branch used
`text[] || text`, which interpreted the label as an array literal and raised
22P02 instead of a useful validation message.

## Correction

Migration 0074 removes only the mandatory tax-location check, retains issuer
name/address and nonempty invoice-item array requirements, uses `array_append`,
and checks the JSON type before calling `jsonb_array_length`.
Draft status and existing sent/approved documents are unaffected.
No FX, tax calculation, permissions, event triggers, or existing rows changed.

## Proof

- Migration 0073 creates a service-only, invoker regression probe mirrored in
  `src/services/invoice-issue.test.sql`.
- It executes INSERT/UPDATE against a temporary table shaped like invoices,
  with the real production draft-leave trigger function attached. A forced
  subtransaction rollback removes every fixture and the table.
- Migration 0074 asserts **eight failures before** replacing the function and
  **zero failures after**, otherwise the entire migration aborts.
- Nine cases: issue/approve with no tax location; missing issuer name; missing
  address; empty/non-array/null items; multiple missing essentials; incomplete
  draft save. Rejected transitions assert SQLSTATE 23514 and unchanged draft
  status, while successful transitions read the changed status back.
- Related application regressions: 14/14 pass (billing, invoice lines, friendly errors).
- Preview build OK. No temporary table remains. Existing status counts remain
  seven drafts and four sent invoices.

The read-query tool cannot execute the service-only probe; migration assertions
execute it through the privileged migration connection without granting app users
new access. This proves the corrected trigger's real writes, not the complete
authenticated UI or all sibling invoice triggers. The Issue Invoice button was
not rechecked signed in during this pass, and no real invoice was issued for testing.