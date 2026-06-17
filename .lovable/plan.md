## Production Readiness — Verification Plan

I just verified the backend against the previous fixes. **All prior blockers resolved.** Here's the proposed verification pass before declaring production-ready.

### Confirmed ✅ (already wired)
- **Realtime publication**: `presets`, `consent_templates`, `inventory_items`, `patients`, `production_jobs` are all in `supabase_realtime` — `usePresetsLive` will actually receive events.
- **RLS scoping**: `patients` and `case_requests` SELECT policies now scope via `has_role('admin')` + ownership + `can_access_patient()` + assignment-based access. No `USING (true)` leak.
- **Presets writes**: locked to `has_role('admin')`; read open to authenticated (intended for shared catalogue).
- **Race protection**: `convert_case_advisory_lock`, `can_access_patient`, `has_role`, `log_state_change`, `emit_event` all present.

### Verification pass (read-only, no code changes unless gap found)
1. **Edge functions** — list deployed functions; spot-check `process-email-queue`, `appointment-change-decide`, `backup-restore`, `event-dispatcher`, `auth-email-hook` for admin/JWT guards and CORS.
2. **Email infra** — confirm `info.inkd.snaponbraces.com` domain status, pg_cron job for `process-email-queue`, `email_send_state` config.
3. **Share links** — verify `share-tokens` RLS + `share_link_views` logging; check public routes (`/portal/:token`, `/journey/:token`, `/aligner-confirm/:token`, `/public/book/*`) don't require auth.
4. **Roles & permissions** — verify `role_permissions` seeded for all 13 non-admin roles; spot-check `usePermissions` gates on Billing, Production, Inventory, CRM.
5. **Appointment / calendar sharing** — confirm `appointment_change_requests`, `booking_links`, `booking_requests`, `provider_booking_tokens` policies + change-request loop edge function.
6. **Asset management** — confirm `assets` RLS uses `asset_access_policies`, signed URLs via `get-signed-asset`, viewable/downloadable flags propagated.
7. **Aligner tracking** — `aligner_treatments`, `aligner_lots`, `aligner_progress_photos`, `aligner_confirm_tokens` policies + notifications on stage changes.
8. **Communications** — `communications` + `notifications` RLS; realtime channel for plan chat + global hub; suppression/unsubscribe tables wired.
9. **Backups** — re-confirm `AdminExports.tsx` covers every table in the `supabase-tables` list (added in last pass: receipts, production_stages/batches, entity_links, journeys/steps, patient_notes, signed_consents, lots).
10. **Unique IDs** — re-verify `patients.id`, `case_requests.id`, `production_jobs.id`, `invoices.id`, `phases.id` all default `gen_random_uuid()`.
11. **AI cost guardrails** — `ai_usage`, `ai_usage_caps`, `ai_cache` in use by all AI edge functions via `callAi/callAiCached`.
12. **Security scan** — run `security--run_security_scan` and report any critical findings before publish.

### Outputs
- A short red/amber/green status table per area above.
- For each gap (if any), a one-line fix proposal grouped by:
  - Behaviour-changing (will surface here for your approval first)
  - Non-behaviour fixes (RLS tightening within current model, missing notification fan-out, missing export rows, missing realtime subscription, edge-function guard)

### Behaviour-change candidates to flag (none planned yet — only if found)
If any area requires a policy tightening that could temporarily hide rows from a role, I'll list the exact role + table + before/after and wait for your call before applying.

### What I will NOT touch without explicit approval
- `auth`, `storage`, `realtime`, `supabase_functions`, `vault` schemas
- `src/integrations/supabase/client.ts`, `types.ts`, `.env`
- Project-level `supabase/config.toml`
- Any RLS that changes who can see what (will surface first)

Approve to run the verification pass and report the status table.
