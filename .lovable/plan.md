# Final Close-Out: Per-Role Proof, Chip Audit, Route Retirement

## 1. Per-role access proof (the real one)

Run the identity-switching harness (headless browser signing in as each real test login, so every read goes through RLS exactly as that user experiences it) for all 14 `inkd-test.local` logins and record what each one actually gets back:

| column | source |
|---|---|
| projects | project list read |
| invoices | billing read |
| production jobs | jobs read |
| tools | tool access (Circle + direct grants) |
| clinical records | notes / findings / procedures |

Output: a matrix table written to `docs/role-access-matrix.md`, plus a short verdict per role.

Failure conditions checked explicitly and reported pass/fail:
- any login seeing rows belonging to the other test organisation
- viewer or sales seeing clinical detail
- any login seeing zero of everything when its role should see something

If a failure appears, it is reported as a finding with the exact counts — no silent fixes to access logic in this session beyond obviously wrong client-side filters, and nothing that would loosen access.

## 2. Retire the three dead dashboard routes

Confirmed nothing in the app links to them: the only references are the three redirect stubs themselves, one route list in `src/lib/module-tags.ts`, a comment, and docs.

- delete `src/routes/_shell/client-dashboard.tsx`, `doctor-dashboard.tsx`, `user-dashboard.tsx`
- drop the three paths from the dashboard entry in `src/lib/module-tags.ts`
- update `docs/navigation-map.md` and `docs/wiring-report.md` to say they are retired (role landing stays at `/home`)

The underlying dashboard pages stay — `RoleHome` still renders them at `/home`.

## 3. Chip audit

In `src/components/RelationalChip.tsx`:
- remove the 250/320ms hover-open behaviour and its timer entirely (click, shift/cmd-click and long-press stay)
- give interactive chips a distinct look: subtle interactive treatment (border + hover surface + focus ring, pointer cursor) versus informational badges which stay flat with default cursor and no ring

No behaviour change for `inert` chips other than being visibly non-interactive.

## 4. Deferred items recorded

Append a "Deferred — not in this release" section to `docs/PRODUCTION-STATUS.md`: storage backup export, slide-over consolidation, floating layer, progressive help, Circle turns 6–14, DPDP. Each with one line on why it is safe to defer.

## 5. Close-out statement

An honest final state summary in chat: what is proven, what is deferred, and confirmation of how the test world removes cleanly (the Remove button in Admin → Data Quality calls the same server function that created it and deletes only the labelled `ZZ TEST` / `inkd-test.local` records — verified by re-running the integrity report after removal is available on request).
