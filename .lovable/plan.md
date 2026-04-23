

# Visual polish, signup gating, charts, badges, audit wiring & admin handbook

A focused, multi-part pass. Each item is small and surgical so the app stays stable, fast, and secure.

---

## 1. Module-aware colour scheme (subtle, classier)

**Today:** one teal-cyan brand drives every module. Status colours exist but no module gets a "home" hue.

**Change (additive only — does NOT touch existing tokens):** add per-module accent CSS variables in `src/index.css` (light + dark):

```text
--mod-clinical:    teal     (current brand)
--mod-billing:     forest green
--mod-production:  warm amber
--mod-dispatch:    violet
--mod-crm:         blue
--mod-admin:       slate
--mod-resources:   rose
```

Wired through:
- `Sidebar.tsx`: section header label + low-opacity divider in module hue.
- `Layout.tsx`: a 2px coloured strip at the top of the page driven by a tiny `useModuleAccent()` hook reading `location.pathname`.
- `Header.tsx` quick-nav: route-group icon picks matching tint.

**Status colour standardisation (one legend everywhere):**
- draft / pending → muted
- in_progress / scheduled → `--info` blue
- done / paid / approved / completed → `--success` green
- overdue / blocked / rejected → `--destructive` red
- warning / sla_at_risk / partially_paid → `--warning` amber

Sweep + replace any rogue raw colour classes (`bg-yellow-500`, etc.) with semantic tokens.

---

## 2. Clinical execution dashboard (charting upgrade)

New tab on `PatientDetail.tsx`, lazy-loaded:
- **Stage timeline:** plan → finalised → consent → procedure → invoice → ship; status-coloured per legend; click a node jumps to source.
- **Aligner adherence chart** (recharts): planned vs confirmed dates per stage; overdue stages glow red.
- **IPR / movement summary** — reuses existing `LinearIPRDiagram` + `ToothMovementChart` in a 2-up layout.
- **SLA gauge** for the active production job.
- **Findings severity heatmap** by tooth (colour-coded `PalmerToothGrid`).

Read-only, reuses existing hooks (`useClinicalData`, `useRealtimePatient`). No new tables.

---

## 3. Signup gate — admin-controlled

**Today:** `Auth.tsx` exposes the Sign Up tab to anyone. **Yes — signup is currently active.**

**Fix (re-uses `app_feature_flags`, no new schema):**
- Seed flag `signups_enabled` (default chosen below).
- `Auth.tsx`: hide Sign Up tab when flag is false. Show: *"Account creation is by invitation only. Contact your administrator."*
- `useAuth.signUp` re-checks the flag server-side and throws if disabled.
- Admin toggle in `Settings → Admin` via existing `FeatureFlagsCard`.
- Belt-and-braces Postgres trigger on `auth.users` insert: when flag is off, only allow inserts where the email already exists in `profiles` (the `create-user` edge function uses service role and bypasses).

---

## 4. Auth emails on your verified domain

**Today:** transactional notifications already send via `notify.portal.snaponbraces.in`. But Supabase **auth** emails (signup confirm, password reset, magic link, invite, email change, reauth) still use default unbranded templates.

**When you link the domain in Cloud → Emails I will:**
- Scaffold the six branded auth email templates: brand teal on white, DM Sans / Space Grotesk, Snap-on logo from `public/`.
- Deploy `auth-email-hook` so Supabase Auth routes through your domain.
- Result: every auth email — including the `create-user` admin invitation — arrives branded from your domain.

This step is gated on you completing the domain link in Cloud → Emails. The moment that's done I'll run scaffold + deploy in the same pass.

---

## 5. Activity / Notification / Message badges across navigation

**Today's gaps:** Sidebar badges only on Quick Capture + Cases. Notifications, Messages, Inbox-All, Submitted Cases have no nav badge. Bottom nav shows only a generic dot for messages.

**Fix — single shared badge contract:**
New `useNavCounts()` hook (one combined Supabase channel, 60s `staleTime`) returning:
```
{ messagesUnread, notificationsUnread, capturesPending, casesPending, inboxAllUnread }
```

Wired into:
- **Sidebar:** badges on Notifications (red), Messages (red), Inbox All admin (amber), Submitted Cases (amber). Colour matches the status legend.
- **BottomNav:** numeric counts on Messages, Alerts, Cases.
- **Header bell:** sources from same hook so totals never disagree.

One channel, one cache → fewer subscriptions than today.

---

## 6. Event-wiring sweep — every action goes to logs + notifications

I'll grep every mutation site (`supabase.from(...).insert/update/delete`) and confirm each meaningful state change calls **`logAction()`** (audit), **`sendNotification()`** (fan-out), or **`logStateChange()`** RPC (pause/cancel/void/reassign).

**Known gaps to close:**
- Inventory adjust/restock — no audit row.
- Asset delete/restore in `GlobalAssets.tsx` — sometimes silent.
- Aligner schedule adjust/backtrack/fast-track — RPC writes edit_history but skips notifications.
- Permission overrides change in `PermissionMatrixDialog` — no audit.
- Consent generation/signing — has notification, missing audit row for HIPAA.
- Tag-preset CRUD in Settings — no audit.

Each: 1-2 lines added, no schema changes.

---

## 7. Admin/Superadmin Handbook PDF

Generated server-side via the `/mnt/documents/` artifact pipeline so it's always current.

**Contents (~25-35 pages):** cover & version → module map with role matrix → functionality catalogue per module (clinical, cases, production, billing, communication, CRM, admin) → state-machine diagrams → live RBAC matrix sourced from `role_permissions` → notification catalogue → security model (RLS helpers, signup gate, impersonation, share-token TTL) → relational data-flow diagrams → appendix (shortcuts, signed-URL TTL, file limits).

Delivered as `/mnt/documents/snaponbraces-admin-handbook.pdf` plus a one-click "Download admin handbook" button on `/settings` (admin only) that triggers a build edge function.

---

## 8. Other ideas (small, high-leverage; pick any)

- **Saved views** on every list page (Billing, Cases, Production) — admin-shareable filter presets. Generalise `report_presets` → `view_presets`.
- **Pinned items** — pin up to 5 patients/cases/invoices to top sidebar strip (extends `useRecentlyViewed`).
- **Read-receipts** on internal messages — column exists, surface a tiny double-tick.
- **Idle session lock** — auto re-auth after N minutes (configurable via flag).
- **Bulk re-assign** in Team admin — move all patients/cases owned by user A → user B in one transaction.
- **Module-coloured Command Palette result rows** matching §1.

---

## 9. Safety, performance, no-regression contract

- All new colour tokens additive; old classNames keep working.
- Signup-gate trigger uses `SECURITY DEFINER`; service-role bypass for `create-user` ensures admins can never lock themselves out.
- `useNavCounts` is a single channel + memoised — net reduction in subscriptions.
- New chart tab is `React.lazy`-loaded.
- Handbook PDF generated on demand — zero client-bundle impact.
- Run security linter after the migration; verify RLS for new flag rows.

---

## What I'm NOT doing
Not changing the brand teal primary or any existing semantic token. Not rebuilding dashboards or routing. Not touching public-share / kiosk surfaces. Not adding third-party email providers. Not changing AI provider for resources / kb-query.

---

## Two questions before I implement

**Q1. Signup gate default state?**
- (A) **OFF — invite-only immediately** (recommended). Sign Up tab hidden; only admins create users.
- (B) **OFF + grace whitelist.** OFF, but emails already in CRM (existing doctors/clinics/labs) can self-register once.
- (C) **ON — keep open for now**, just add the toggle to flip later.

**Q2. Module colour intensity?**
- (A) **Subtle** — section labels + 2px top strip only (recommended; classier).
- (B) **Medium** — labels, top strip, sidebar icon tint, page-heading underline.
- (C) **Bold** — full module-coloured headers and active-nav backgrounds.

**Q3. Admin handbook delivery?**
- (A) **In-app one-click download** in Settings (recommended).
- (B) **Pre-built PDF v1** I generate and hand you now.
- (C) **Both** — v1 now AND wire the in-app button.

**Q4. Clinical chart scope** (multi-select OK)?
- Stage timeline + SLA gauge
- Aligner adherence chart
- Findings severity tooth heatmap
- All of the above (recommended)

If you reply with letters/numbers (e.g. "A, A, C, all") I'll proceed in the next pass. Default if you don't pick: **A / A / A / All**, and the auth-email scaffold runs the moment you finish linking the domain in Cloud → Emails.

