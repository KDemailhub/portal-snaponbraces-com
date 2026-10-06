# Multi-role administrator repair — 6 October 2026

## Scope

User creation, asset deduplication, legacy dummy-login cleanup and clinical catalogue seeding previously selected a single row from all caller roles. Administrators with an additional role were rejected. All four now select the admin role explicitly and deny access on lookup failure.

No role grants, memberships, module switches, financial records or production data were changed. Maintenance operations were not executed against live records.

## Verification

- Regression tests reproduced all four multi-role failures before the fix.
- After repair: 16 handler authorization tests pass, covering single-role admin, multi-role admin, non-admin and lookup failure.
- Together with route-access and role-vocabulary suites: 29 tests pass.
- Navigation lint passes for 43 gated pages.
- Latest preview build reports build OK.
- Live access-setting fingerprint before and after: `2e8dae56688bbd5c9e418142d447aeb9`, 1,164 rows across roles, role permissions, overrides, module switches and memberships.

The fingerprint verifies unchanged configuration, not resolved-access parity. The query caller cannot execute access_parity_probe. A signed-in write/read walkthrough remains outstanding: self-session minting failed because the requesting user's email has no matching app account. Tests stop at the first privileged operation, deliberately avoiding account creation, deletion or catalogue mutation.

## Remaining scope

Email authorization, global catalogue reviewer isolation, invoice write guards, private pending photos, atomic approval, shared access precedence, setup readiness and complete mobile/desktop workflow checks remain open in roadmap.md. Live email delivery also requires the user's sender-domain restoration.