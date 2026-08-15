# Close-Out: Delete Legacy Logins, Build a Full Test World, Then Prove Readiness

Three parts, run in order. Part A is destructive-but-reversible, Part B is additive only, Part C is verification.

## Part A — Delete the 11 legacy `@dummy.local` logins

1. Archive first: every one of the 11 auth users (3 login-only, 8 with profiles) is snapshotted into `user_archives` with its profile row, roles, and org memberships, so the deletion is reversible from the snapshot.
2. Delete the 11 logins.
3. Financial history stays: the 63 invoices owned by these accounts are not touched (no cascade). Their "created by" attribution will render blank — the archive keeps the mapping so a name can be restored later if wanted.
4. Log a single audit entry listing all 11 emails, with the archive reference.

## Part B — The Test World (all names self-evidently fake)

Everything created here is labelled so nobody can mistake it for real data:
- Organisations: `ZZ TEST — Northgate Dental (TEST)` and `ZZ TEST — Apex Dental Lab (TEST)`
- People: `test.owner@inkd-test.local`, `test.admin@…`, `test.manager@…`, `test.doctor@…`, `test.coordinator@…`, `test.production@…`, `test.dispatch@…`, `test.designer@…`, `test.accounts@…`, `test.sales@…`, `test.agent@…`, `test.viewer@…` — one login per role so every permission path can be walked.
- Projects: `TEST-001 … TEST-008`, patient names `Test Patient One (TEST)` etc.
- All other records carry a `TEST` / `ZZ TEST` prefix in whatever their display field is.

Records created, one meaningful example per module so each screen has something to show:

| Area | What gets created |
| --- | --- |
| Organisations & People | 2 orgs, 12 logins, memberships with varied org roles (owner / admin / manager / member / viewer), one pending invite |
| Access control | role assignments across all 12 roles, one custom role, one permission override, one user assignment with real scope |
| Circles | 1 manual Circle + auto-Circles from the 2 test entities, members and resource assignments (a tool + a KB doc) |
| Projects (patients) | 8 test projects across both orgs, varied stages, linked clinic/doctor/lab identity FKs |
| Clinical | dental + medical history, findings, clinical notes, one signed consent, one visit |
| Treatment planning | 2 plans with sections, options and remarks; 1 journey with steps |
| Aligners / devices | 1 aligner treatment with lots + changes; 1 device lot |
| Production | case request → converted job, stages, batch, work order |
| Inventory | 3 test items with transactions |
| Billing | 2 estimates, 3 invoices (one draft, one paid+locked, one with a credit note), receipts, one credit lot, one expense |
| Appointments | past, confirmed-future, and one change request |
| Comms & tasks | notifications, one communication thread, 2 tasks, quick capture |
| Assets | 2 small placeholder files in storage with asset rows and links |

Rules for this part:
- Additive only. No existing row is edited except where a test record must attach to an existing catalogue entry (fee schedules, presets) — and those are read, not modified.
- Every insert is idempotent and keyed on the `TEST` labels, so re-running the seeder does not duplicate.
- A matching one-click **Remove Test World** action deletes everything by the same keys, in dependency order, so the sandbox can be wiped before go-live.
- Surfaced from Admin as a single "Test World" panel: Seed / Re-seed / Remove, with a printed count of every table touched.

## Part C — Prove it

1. Parity snapshot `pre_testworld` / `post_testworld` on real (non-test) project access — must be byte-identical: creating a test world must not change any real user's access.
2. Per-role read proof: for each of the 12 test logins, run the real signed-in read path and record how many projects, invoices, jobs and tools each one sees. Output a matrix. Anything that shows a role seeing another org's data is a failure and gets fixed before finishing.
3. Zero-access guard: the viewer and sales logins must see zero clinical detail.
4. Integrity sweeps: circle integrity report, identity review queue, soft-delete lint, notification key reconciliation — all expected clean.
5. Production-readiness statement: a written table of every module, what was exercised, what passed, and the honest list of what remains deferred (email templates not exercised end-to-end, DPDP, anything found in step 2), appended to `docs/PRODUCTION-STATUS.md`.

## Technical notes

- Deletion and seeding both run as elevated server functions (`supabaseAdmin`) behind a platform-admin check, in `src/lib/test-world.server.ts` with a thin `.functions.ts` wrapper.
- Test logins share one password so they can actually be signed into for manual walk-throughs; it is printed once in the panel.
- Seeding uses existing DB entry points wherever they exist (`create_organisation`, `provision_invite`/`provision_commit`, `ensure_entity_circle`, `bill_procedures`, `estimate_from_plan_option`, `issue_credit_note`) rather than raw inserts — that way seeding also tests those paths.
- Per-role proof uses the identity-switching SQL harness already in use for the Circle turns.
