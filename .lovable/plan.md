## What I'm hearing

The app **works**, but it doesn't *feel* like one product. Too many entry points doing similar things, too much chrome on every screen, too many tabs inside each record. That's what reads as "cluttered" and "not quite wired together" — even when every individual feature is fine.

This plan is a **cohesion & calm pass**, not a feature cut. Nothing is deleted; overlapping surfaces are merged behind one canonical entry, secondary actions move into menus, and the home/inbox/patient screens get a single consistent rhythm.

I've grouped the work into 4 waves. Each wave is independently shippable — you can stop after Wave 1 if it already feels right.

---

## Wave 1 — Calm the shell (highest impact, lowest risk)

Goal: open any page and feel like you're in the same app, doing one thing at a time.

**1.1 One home, not five.** Today `/`, `/home`, `/dashboard`, `/command`, `RoleHome`, `CommandHub`, `Index`, `DoctorDashboard`, `ClientDashboard`, `UserDashboard`, `FinancialDashboard`, `ProductionDashboard`, `DispatchDashboard` all exist. Collapse to:
- `/` → role-aware **Home** (today + my inbox + my pinned shortcuts + one "what's next" card). RoleHome stays as the engine.
- `/dashboard` → **Projects** (patient list/grid). Renamed in nav from "Dashboard" to "Projects" to match the in-product term.
- All role-specific dashboards (Doctor / Client / User / Finance / Production / Dispatch) become **views inside their module** instead of separate top-level routes.

**1.2 One inbox, not three.** `Inbox`, `InboxAll`, `InboxNext` become a single `/inbox` with three tabs: *Next* (default), *All*, *Done*. Old URLs redirect.

**1.3 One billing surface.** `/billing` keeps the list. *Expenses* and *Receipts* become tabs inside `/billing` (alongside *Invoices*) instead of separate nav entries. `FinancialDashboard` becomes the *Overview* tab on `/analytics`.

**1.4 Thin the floating chrome.** Today every page renders ImpersonationBanner + ConnectionPill + RelationalPreviewDrawer trigger + RecentlyViewedStrip + FloatingDock + ShortcutsOverlay. Rule:
- ImpersonationBanner: only when impersonating (already true — verify).
- ConnectionPill: only when offline/degraded.
- RecentlyViewedStrip: collapsed into the FloatingDock's "Recents" tray; remove the always-on strip.
- FloatingDock: keep, but reduce to 3 primary actions (Capture, Search, Inbox) with overflow in a "+" menu.

**1.5 Sidebar: 7-item rule.** Group the 25+ modules into 7 collapsible sections matching how the team actually works:
```text
• Home
• Projects        (patients, kanban, cases, submitted)
• Schedule        (appointments, kiosk)
• Clinical        (consents, clinical notes, procedures)
• Operations      (production, dispatch, inventory)
• Finance         (billing, expenses, receipts, finance, analytics)
• People          (crm, team, messages, notifications)
———
• Admin           (settings, presets, audit, archives, automation, …)
```
Role visibility filters apply per-item exactly like today — only the *grouping* changes. The 25+ list stays accessible; it's just nested.

---

## Wave 2 — Make every screen behave the same way

Goal: muscle memory. Once you learn one page, you know them all.

**2.1 Standard page header.** Every module page gets the same 3-row header: breadcrumb → title + primary action → filter bar. Today some pages have title-only, some have inline filters, some have action buttons scattered.

**2.2 Patient page: 11 tabs → 5 + "More".** Workbench / Clinical / Assets / Billing / Timeline as primary tabs. Medical, Dental, Tasks, Production, Appointments, Aligners, Communication move under a **"More"** dropdown that remembers which one you opened last. Heavy users still reach everything in one click; new users see a clean strip.

**2.3 Empty states.** Every list view gets the same 3-part empty state: icon, one-line explanation, primary CTA. Today some are blank, some say "no data," some show a spinner forever.

**2.4 Consistent destructive confirms.** One shared `<ConfirmDialog>` for every delete/archive/cancel. Audit and replace bespoke `window.confirm` calls.

---

## Wave 3 — Wiring & gap audit (the "is it actually connected?" feeling)

This is the part that addresses your hunch about missing wiring. I'll run a structured pass and produce a report before fixing, so you decide what to ship.

**3.1 Surface-by-surface audit.** For each of the ~25 modules, verify:
- Every "Save / Create / Update / Delete" mutates the DB **and** invalidates the query cache **and** writes the audit log **and** emits the `domain_events` row.
- Every realtime channel actually fires on the table it claims to subscribe to.
- Every cross-module badge (e.g. "3 open jobs" on a patient card) resolves through the live RPC, not a stale local count.

**3.2 Dead-end routes.** Catalogue any page that lacks a back/parent path, any tab that opens but can't be exited cleanly, any "Coming soon" or commented-out CTA.

**3.3 Permission consistency.** Cross-check `role-modules.ts` against actual `<ProtectedRoute>` declarations in `App.tsx` — flag any module a role can see in the sidebar but is denied at the route, or vice versa.

**3.4 Notification coverage.** Re-run the existing notification-coverage linter and add templates for any event missing one.

**3.5 Output.** A single `docs/wiring-report.md` with a checklist of every gap found, severity, and proposed fix. Then we ship the fixes.

---

## Wave 4 — Polish & confidence

**4.1 Visual rhythm.** Pick one spacing scale, one shadow scale, one border-radius. Audit components and align. (No new design system — just enforcement.)

**4.2 Loading states.** Replace any remaining full-page spinners with skeletons that match the final layout — that one change alone makes the app feel ~30% snappier.

**4.3 First-run hint layer.** On a fresh login, the home page shows a 3-step "Here's how to find anything" overlay (Search • Inbox • Capture). Dismissible, never returns.

**4.4 Production checklist.** Tighten the two real items from the last linter pass (public bucket listing, extension-in-public), set up a backend-ready toast, finalise `docs/handoff.md`, re-run all scans.

---

## What this is NOT

- Not a redesign. Same palette, same fonts, same components.
- Not a feature cut. Every existing capability stays reachable.
- Not a rewrite. Pure consolidation + standardisation + audit.

---

## How I'd like to proceed

I'll ship **Wave 1** first, you live with it for a session, then we decide whether to continue. Wave 1 alone is what fixes the "cluttered, not quite connected" feeling. Waves 2-4 turn it into something you'd be proud to demo.

Approve and I'll start with Wave 1.
