# Production-readiness pass: close gaps, audit links, unify layout and colour

The six approved enhancements (Today strip, relational rail, saved views, record history, offline capture, companion self-service with per-link section toggles) are all present in the codebase and the project type-checks clean. What is left is **coverage** (several landed on only one or two screens), a **link/permission audit**, and a **visual consistency** pass.

## Part A — Close the coverage gaps in the six enhancements

Confirmed current state:

| Enhancement | Live today | Gap to close |
|---|---|---|
| Today strip | Role home only | Add to the dashboard / doctor / production / client / user home screens; extend the role groups so `lab`, `designer`, `coordinator`, `customer_agent` and plain `user` get rows (some roles currently see nothing) |
| Relational rail | Project detail, production job | Add to plan, phase, invoice, estimate, receipt, expense, appointment/visit, shipment/lot and case-request detail screens, resolving the project key where the record links indirectly |
| Saved views | Invoices register only | Add to estimates, receipts, expenses, submitted cases, production list, appointments, assets, inbox |
| Record history | Production job, estimate | Add to project, plan, invoice, receipt, appointment, case request |
| Offline capture | Queue badge in the app shell | Add per-item retry/discard in the badge and surface a failed item instead of silently waiting for the next online event |
| Companion self-service | Consents + balance cards, toggles off by default | Extend the same toggle list to the remaining companion sections (photos, appointments, aligner tracking, documents) so staff choose exactly what each link exposes |

## Part B — Shareable / time-bound / PIN link audit

Walk every public surface end to end and fix whatever fails: companion portal, plan, phase, journey, report, estimate, public booking (`/book`, `/b`), snap capture, aligner confirm, consent verify, unsubscribe.

For each link: token resolves, revoked token refused, expired token refused, wrong PIN refused server-side with no data in the payload before the PIN check, section toggles honoured, no Lovable-branded fallback URL, QR/copy-link uses the canonical domain, and no extra personal data riding along in a public read.

Also re-verify the cross-module chains: case request → project → plan → production job → lot → shipment → tracking → notification; plan/procedure → invoice → receipt → balance/ledger; estimate → approval → invoice; appointment → visit → clinical note → billing. Every relational chip on those screens must navigate rather than dead-end.

## Part C — Layout and colour consistency

The design system already defines semantic tokens (primary/success/warning/info/destructive, sidebar set, radius scale), but **98 component files still hardcode Tailwind palette colours** (`text-green-600`, `bg-blue-100`, `bg-amber-500`, …). That is why the same status reads differently between modules and why dark mode is uneven.

1. **One status vocabulary.** Add a shared status badge plus a status→token map covering the states the app actually uses: draft, pending/awaiting, in progress, on hold, done/approved/paid, overdue/rejected/cancelled, info. Registers, kanban cards, detail headers and chips all use it.
2. **Replace hardcoded palette classes with tokens**, module by module, starting with the highest-traffic screens (billing, estimates, production, appointments, project detail, dashboards, inbox) and then the rest. Add the few genuinely missing tokens (e.g. a neutral "draft" surface) instead of inventing per-screen colours.
3. **Element hierarchy conventions** applied consistently: page title / section label / card title / meta text sizes; card vs. inset panel vs. rail surfaces; one destructive-action treatment; one empty state and one loading state pattern.
4. **Mobile pass** on the same screens so header rows truncate instead of clipping at phone widths.
5. **Font loading fix:** the stylesheet currently pulls Google Fonts by URL through a CSS import, which this build resolves from disk — move it to a link tag in the root route so fonts load reliably in production.

Colour identity stays as it is (teal primary, light and dark themes). This is a consistency pass, not a re-theme.

## Technical notes

- No schema rewrites. Companion toggles keep using the existing `companion_sections` column and the section-gated portal RPC; new toggles are additive and default to off.
- Rail additions resolve the project key from each record's own link (invoice/receipt/expense via their project, lot/shipment via job or lot), the pattern the rail already uses.
- Saved views stay per-user local persistence through the existing hook; no new tables.
- The status token map lives in one module so a colour change is a one-line edit.
- Verification: typecheck, test suite, dependency/security scan, and a browser walk of the public-link matrix at mobile and desktop widths.

## Sequence

1. Part B audit first, so real breakage is found before visuals are touched, fixing as found.
2. Part A coverage rollout.
3. Part C status vocabulary, token replacement, hierarchy and mobile polish.
4. Full verification sweep, then a short report of what was checked and what changed.