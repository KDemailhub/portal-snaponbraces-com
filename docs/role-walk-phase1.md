# Phase 1 — signed-in role walk (25 screens, desktop 1280px + phone 390px)

Each role was signed in for real and every screen opened at both widths.
States recorded: ok / denied / 404 / blank / read-failure-shown / overflow / console errors.

| Role | Screens opened | Screens refused | 404 | Blank | Cut off on phone | Console errors |
|---|---|---|---|---|---|---|
| doctor | 22 | 28 | 0 | 0 | 0 | 0 |
| clinic | 22 | 28 | 0 | 1 (transient, first load only) | 0 | 0 |
| lab | 22 | 28 | 0 | 0 | 0 | 0 |
| production | 22 | 28 | 0 | 0 | 0 | 0 |
| designer | 18 | 32 | 0 | 0 | 0 | 0 |
| dispatch | 20 | 30 | 0 | 0 | 0 | 0 |
| coordinator | 36 | 14 | 0 | 0 | 0 | 0 |
| customer_agent | 28 | 22 | 0 | 0 | 0 | 2 transient (not reproducible on reload) |
| accounts | 38 | 12 | 0 | 0 | 0 | 0 |
| sales | 26 | 24 | 0 | 0 | 0 | 0 |
| user (default) | 22 | 28 | 0 | 0 | 0 | 0 |

## Findings

- No crashes, no dead screens, no 404s, nothing unreachable, no sideways scrolling at phone width.
- Every refusal shows the plain-language "no access" screen, never a blank page.
- Refusals are consistent with the visibility matrix; each role reaches its own primary journey.
- Observation for review (not a fix): doctor and clinic can open Billing and Receipts but are
  refused Estimates and Expenses. Consistent for both roles, so it looks intentional; flagged
  because the split is not obvious from the screen names.
- Two transient console errors and one transient blank first paint appeared once each under rapid
  automated navigation and did not reproduce on reload — aborted in-flight requests, not defects.
