# Permission exception consistency — 6 October 2026

## Corrected

Client action and navigation checks previously rejected an explicit resource-level allow when a module-level deny also existed. Live has_permission returns the explicit resource override first. The client now retains user overrides separately from role grants and follows that exact precedence after existing module and administrator checks.

No database policies, role grants, money, memberships or module settings were changed. This is presentation alignment with existing enforcement, not a new database grant.

## Evidence

- Inspected the live five-argument has_permission function rather than assuming migration definitions.
- Reproduced the old predicate's conflicting answer for a resource allow plus module deny.
- Seven resolver tests cover conflicting overrides, general overrides, role grants, scope and unknown permissions.
- 32 tests passed across resolver, administrator and route checks; a further 27-test run covered resolver, money, role vocabulary and notification recipients (overlapping suites).
- Navigation lint: 43 gated pages match. Preview build: OK.
- Access configuration remained 1,164 rows with fingerprint 2e8dae56688bbd5c9e418142d447aeb9 before and after.

Resolved-access parity and a signed-in action/read walkthrough are not proven by that fingerprint. Preview sign-in remains required for that check. Organisation context, permission read failures, email authorization, catalogue isolation, invoice write checks, request-photo privacy, atomic approval and full mobile workflow checks remain open in roadmap.md. Email sending also remains unverified during the user's workspace/domain move.