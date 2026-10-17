# Readiness corrections — 17 October 2026

The uploaded correction list governs the active tasks in `roadmap.md`. It is not a production sign-off.

## V1 — policy sweep

The original 184-policy sweep could not be located in project documents. Do not reconstruct its result from migration history. The supplied corrected candidates are production_jobs, receipts, production_stages, shipments, vendor_orders, audit_logs, provider_booking_settings, preset_sections/preset_versions and agent_alerts. The two preset tables are one review family, not evidence that the count is exactly nine tables.

Live `pg_policies` was re-read on 17 October. Receipts still has:

```sql
-- Accounts can delete receipts / DELETE / USING
has_role(auth.uid(), 'accounts'::text)
-- Accounts can update receipts / UPDATE / USING; WITH CHECK is absent
has_role(auth.uid(), 'accounts'::text)
```

These predicates contain no clinic scope. SELECT remains invoice/project-scoped, so it is too strong to claim every inaccessible receipt UPDATE was already demonstrated. The bare write policies are a pre-clinic blocker needing adversarial UPDATE/DELETE proof, trigger inspection, an explicit tenant predicate and audit-safe deletion decision. No receipt policies or rows changed in this turn. Correctly scoped inventory_items must not be substituted into this finding list.

## V2 — R1 sequence

1. Add nullable/defaulted lineage columns without changing the six existing published plans.
2. Implement permission-checked `create_plan_refinement()` and `approve_treatment_plan()`, including atomic cloning and concurrency protection.
3. Migrate all authoring callers/UI, not only the main workspace. Prove draft edit, publication and refinement as an authorised actor.
4. Install treatment-plan/section lock triggers LAST, with the previously agreed operational-field allowlist; prove direct write refusal and working refinement before sign-off.
5. Only after separate explicit approval, assign legacy revision-1 lineage. No inferred backfill.

There is no reason to install locks before a working revision path. R1 has not been implemented by the navigation change.

## V3 — public-link coverage

Start with actual leaf routes, not a repeated count. Required token/action families include `/p`, `/phase`, `/journey`, `/report`, `/shop`, `/estimate`, `/b`, `/book`, `/snap`, `/pv`, `/mr`, `/v/:id` and `/aligner-confirm`. Additionally inventory kiosk, unsubscribe and public API entry points. For each, verify active access, PIN, inclusive expiry, rotation/revocation, archived parent, all media and all side effects where applicable. Listing a route is not evidence it passes.

## V4 — retention and sensitive reads

Before first clinic: controller-approved written policy covering clinical records, finance, media, consents, communications, audit/security records, legal holds, deletion requests, backup expiry and India/Uganda obligations. Do not invent statutory periods. Automated purge jobs are separately deferrable, but manual operations must obey the approved policy.

Sensitive-read database auditing is separate from edge Logpush: direct browser-to-database REST does not cross the app edge. SELECT is not automatically mutation-audited; design controlled read entry points and prove direct reads cannot bypass the chosen coverage. Audit events must not store PINs, access tokens or unnecessary clinical payloads. No retrospective breach/no-breach conclusion follows from missing telemetry.

## Backup constraint

Daily snapshots, no PITR: nominal up-to-24-hour RPO, not a guaranteed observed recovery point. Snapshot inventory must be checked by the user in Cloud → Database → Backups. Storage is excluded from snapshots and database exports. A recovery exercise, separate file backup and tested external monitoring/alerts remain readiness gates.

## Identity visibility shipped

The existing administrator-only `/admin/identity` screen now has a navigation badge from open queue rows, exact RLS count, user-keyed caching, realtime invalidation and 60-second polling. This does not grant access, auto-resolve rows, send new notifications or change conversion behaviour. Admin-browser readback still requires an approved administrator session.