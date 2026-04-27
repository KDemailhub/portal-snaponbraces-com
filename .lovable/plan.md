# Production Readiness Audit — portal.snaponbraces.in

Verdict: **Ready for production for the current pilot user base**, with a short, well-scoped hardening list below before opening to wider tenants. No blockers found.

## What was checked

- Codebase scope: 62 pages, 87 components, 29 edge functions
- TypeScript: `tsc --noEmit` passes clean
- Database: RLS enabled on **every** public table (linter found 0 tables without RLS)
- Event bus: 77 domain events in last 7 days, **0 failed**, **0 stuck pending**, **0 failed reactions**
- Notifications: 128 rows, **0 missing link routes** (recent fix is holding)
- Operational data: 11 projects, 9 staff profiles, 10 role assignments, 5 active production jobs, 4 draft invoices
- Security scan: 112 findings, **all WARN level** (no ERROR), majority are SECURITY DEFINER function exposure notes
- Vision alignment: relational ecosystem, "Project" terminology, patient_id as universal key, Lovable Cloud abstraction — all consistent

## Vision & scope alignment — green

| Vision pillar | Status |
|---|---|
| Relational ecosystem (no siloed modules) | ✅ Plan → Production → Dispatch → Billing all linked via `patient_id`; CRM Hub unifies entities |
| Conversational front door (Command Hub) | ✅ Default landing for all non-patient roles |
| Patient self-service portal | ✅ Journey timeline, Next Steps card, reschedule dialog, notifications flyout in place |
| Company-first / circle RBAC | ✅ `can_access_patient` helper + `useUserScope` enforce everywhere |
| Event-driven side effects | ✅ Single bus, no double-notify, all reactions succeed |
| Lovable Cloud abstraction | ✅ Codebase consistent; never surfaces "Supabase" to users |
| DD/MM/YYYY HH:mm globally | ✅ Enforced by style memory |

## Production readiness — items to address

### Medium (recommend before wider rollout)

1. **SECURITY DEFINER function exposure (108 warnings)**
   The linter flags many `SECURITY DEFINER` functions in `public` callable by `anon` and `authenticated`. Most are intentional helpers (`can_access_patient`, `has_role`, share-token resolvers used by edge functions). Action: audit the list and `REVOKE EXECUTE ... FROM anon, authenticated` on every helper that isn't deliberately public-callable, keeping only the share-link/edge-callable ones exposed. Net effect is defense-in-depth, no behavior change.

2. **`pg_net` and `pg_cron` extensions in public schema (2 warnings)**
   Already documented as accepted constraints (managed Supabase scheduled jobs). No action needed beyond keeping the note in our memory.

3. **`dangerouslySetInnerHTML` usage in 8 components**
   Found in PlanEditor, PatientPortal, PatientDetail, ConsentFormPrint/Editor, ConsentForms, ReportView, chart.tsx. Most are static or chart-internal, but consent + plan + report render user/staff-authored HTML and can be embedded in public share links. Action: confirm each call site sanitizes via DOMPurify (or convert the rich text to a sanitized markdown renderer). chart.tsx is shadcn-default, safe to ignore.

### Minor / polish

4. **Bundle size** — last build was 788 KB. Acceptable for a staff app on broadband, but route-level code splitting for heavy modules (Plan Editor, Production Pipeline, Analytics) would cut initial paint for clinic users on weaker connections.

5. **Draft invoices visible to admins only** — confirmed correct (4 drafts in DB, hidden from non-admins by design). No action, just noting.

6. **No automated regression suite running in CI** — the E2E lifecycle harness exists (`supabase/functions/e2e-lifecycle-harness`) and audit rounds 1–5 verified the system manually. Recommend wiring the harness into a scheduled nightly run so future migrations can't silently break the bus.

7. **Bell icon flyout coverage** — patient portal flyout is in place; staff `NotificationBell` already exists. Confirm both deep-link to `/notifications` for full history.

## Operational health snapshot

```text
Event bus           : 77 events / 7d, 0 failed, 0 stuck         ✅
Reactions           : 0 failed                                   ✅
Notifications       : 128 rows, 0 missing routes                 ✅
Active production   : 5 jobs in flight                           ✅
Active projects     : 11                                         ✅
Staff profiles      : 9 (10 role assignments)                    ✅
TypeScript          : passes                                     ✅
RLS coverage        : 100% of public tables                      ✅
```

## Recommended execution order if you approve

1. Lock down SECURITY DEFINER function execute grants (single migration, reversible)
2. Sanitize the 6 user-content `dangerouslySetInnerHTML` call sites with DOMPurify
3. Schedule the E2E harness nightly (cron in `pg_cron` calling the edge function)
4. Optional: add route-level lazy splitting for Plan Editor, Production Pipeline, Analytics

Reply **continue** to execute all four, or pick the subset (e.g. "1 and 2 only").
