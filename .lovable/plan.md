

## Restore patients grid + floating dock + full-app audit (with KB management & AI surface map)

This work is split into **(A) immediate UX restoration** and **(B) a structured 13-pass audit**. Each pass is concrete, files are named, and nothing is hand-waved. After all passes are green, we connect the email domain.

---

## Part A — Immediate UX restoration

### A1. Bring back the patients grid as a first-class destination
Today the Sidebar "Cases" entry only opens a slide-out pane; the rich grid in `Dashboard.tsx` (filters, group-by, doctor/clinic/lab chips, archive toggle) is reachable only at `/dashboard`.

- Add **"Patients"** entry in Sidebar core links → routes to `/dashboard`.
- Same entry in `MoreDrawer` (mobile) and `BottomNav` (mobile primary tab).
- Keep the slide-out pane as a *secondary* "Quick browse" chevron next to "Patients" — no behaviour removal.
- Hidden for `isPatient` role.

Files: `Sidebar.tsx`, `BottomNav.tsx`, `MoreDrawer.tsx`.

### A2. Consolidate floating tools into one bottom-right dock
Today `QuickCaptureFAB` is bottom-left and `MiniHubPill` is bottom-right — two islands fighting for space on mobile.

New `FloatingDock.tsx` (bottom-right, vertical stack):
1. Quick Find pill (existing `MiniHubPill`)
2. Quick Capture "+"
3. Inbox badge (only when `count > 0`)
4. Command Center shortcut (small icon button → `/command`)

- Mobile: sits at `bottom-20` so it never overlaps `BottomNav`.
- Desktop: `bottom-4 right-4`.
- Remove standalone mounts of `QuickCaptureFAB` and `MiniHubPill` from `App.tsx`/`Layout.tsx`; mount them inside the dock only.

Files: new `src/components/FloatingDock.tsx`; edits to `App.tsx`, `Layout.tsx`, delete bottom-left placement of `QuickCaptureFAB`.

### A3. Sidebar consistency
Every Sidebar entry navigates to a real page (no entries that only open panels). Slide-out panes become opt-in chevrons.

---

## Part B — 13-pass full-app audit

Each pass is a focused review-and-fix cycle. I will execute them in order so we can verify between passes.

### Pass 1 — RBAC & route guards
- Walk every `<Route>` in `App.tsx`; cross-check `allowedRoles` against `useRole.tsx` (admin, user, lab, clinic, doctor, production, coordinator, dispatch, designer, customer_agent, accounts, sales, patient).
- Verify Sidebar `show` flags match route guards (no "visible but blocked" entries).
- Confirm `useUserScope` filtering is applied on every list page (Patients, Billing, Production, Assets, CRM, Appointments).
- Audit `ProtectedRoute moduleAccess` map vs actual write actions on each page.

### Pass 2 — Team Management & Roles mapping
- Confirm `TeamManagement.tsx` lists all 14 roles with descriptions.
- Verify `user_assignments` persistence for clinic/lab/company/doctor/patient.
- Verify "Primary user" toggle persists `is_primary` and shows on case ownership badges.
- Add missing role chips (designer, customer_agent, accounts, sales) wherever the role list appears.

### Pass 3 — Presets coverage + admin management everywhere
- Inventory `PresetForms.tsx` against `tag-presets.ts`: 14 tag presets, plan presets, work-order presets, request types, expense items, vendors, notification templates.
- Add **"Reseed defaults"** button (admin) that idempotently inserts any missing standard preset.
- Audit every settings-like surface for **edit/delete affordances for admin** (you flagged this): presets, templates, feature flags, feature catalogue, user assignments, KB documents (see Pass 12).

### Pass 4 — Quick Capture → attach mapping
- Verify `AttachToDialog` destinations cover: Patient asset, Plan section, Phase note, Procedure finding, Clinical Finding, Communication thread, Invoice attachment, New Case Request.
- Add "Attach from inbox" buttons in `PlanEditor`, `CaseSubmission`, `PatientDetail` upload zones.
- After attach: set `attached_to` JSON, flip status to `attached`, write `audit_logs` row.
- Surface archived/deleted captures in `AdminArchives` "Captures" tab with restore.

### Pass 5 — Context chips & relational navigation
- Confirm `ContextChips` renders for each role from `getRoleChips`.
- Confirm `useRelationalNav` opens drawer for: patient ↔ invoice ↔ plan ↔ phase ↔ production job ↔ asset ↔ case-request ↔ aligner treatment ↔ appointment ↔ consent.
- Verify badge clicks on Billing / Production / Assets / Appointments / CRM all open the drawer.
- Add missing badges on Receipts list and Expenses list (per relational-links memory).

### Pass 6 — Activity logs & audit completeness
- Walk every mutation site (create/update/delete/archive/restore/sign/approve/publish/dispatch/pay) and confirm it calls `log_state_change` or `audit.log()`.
- Add missing log calls for: consent sign, plan approve/reject, dispatch handoff, inventory adjustments, preset edits, feature-flag toggles, capture attach, KB ingest/delete.
- Confirm `auto_archive_audit_logs` trigger is **attached** to `audit_logs` (function exists; trigger is missing).

### Pass 7 — Notifications & emails coverage (full event matrix)
Cross-check `transactional-email-templates/registry.ts` against events that should email:
- Already wired: case submitted, case converted, plan published, invoice created, payment recorded, new message, new remark, appointment confirmed/rejected, aligner change confirmed/fast/back, progress photo uploaded, welcome.
- **Missing — add templates + wiring:** plan approved, plan rejected, consent signed, dispatch shipped (with tracking), production stage change, inventory low-stock, capture attached, KB document published, role granted, password reset.
- Verify multi-recipient logic (primary + secondary + clinic admins) per `recipient-logic` memo.
- Pre-flight before any send: `email_domain--check_email_domain_status` — surface a banner if `awaiting_dns`.

### Pass 8 — CRM Hub completeness
- Confirm `CRMHub` shows: users, clinics, labs, companies, doctors with linked projects/billing/assignments/assets/activity/comms/expenses/receipts.
- **Add:** "Quick Captures by user" tab (admin) tying into the new inbox.
- **Add:** "KB ownership" column showing how many KB docs each admin uploaded.
- Verify edit/delete soft-delete via `settings_entities` re-syncs assignments.

### Pass 9 — Appointments / Clinical / Consent
- `AppointmentCalendar` slot picker uses `get_available_slots`; conflicts respected.
- `ConsentForms` placeholder substitution covers `{{patient_name}}, {{doctor}}, {{clinic}}, {{date}}, {{procedure}}, {{teeth}}, {{plan_name}}, {{invoice_total}}` — add any missing; show preview.
- `ClinicalNotes` SOAP save → audit log + "attach to plan" action.
- Procedure execution → confirm `tg_finding_auto_task` trigger is attached.

### Pass 10 — Production / Dispatch / Inventory / Kanban
- Walk pipeline stages; confirm each transition writes audit + state-change row.
- Kanban filters by doctor; SLA badges colored per `style/semantic-colors`.
- Inventory: low-stock threshold notification + reorder action; **admin edit/delete on every row**.
- Dispatch: tracking number captured; `dispatch_ready` → `shipped` transition emails recipients.

### Pass 11 — Billing / Expenses / Receipts / Case Requests
- Verify `case_requests → invoice` populates line items from `request_items` when fee preset exists.
- Confirm GST/HSN per-line, currency conversion, "view-only" mode default.
- Receipts list filters by clinic/doctor; expenses list shows admin-only delete.
- Add **negative-balance / credit indicator** badge wherever invoices appear.
- Confirm draft-invoice visibility scoping per `access-control/billing-drafts` memo.

### Pass 12 — Knowledge Engine: management + AI surface map
**Management (you flagged):**
- `/agent/ingest`: add per-row **Edit title/summary**, **Re-ingest** (re-chunk), **Delete** (admin) — currently list is read-only.
- New `KbDocumentDetail` drawer: shows chunks, tags, source file, can edit summary + tags, delete chunk-by-chunk.
- Storage cleanup: deleting a doc removes its `kb-assets` file too.
- **RBAC:** ingest/edit/delete = admin only; query = all staff roles; patient role excluded.

**AI surface map (where AI is used today and where it should be added):**

| Surface | Today | After this pass |
|---|---|---|
| Quick Find pill | deterministic search (no AI) | unchanged — fast, no AI |
| `classify-intent` edge fn | falls back when local parser confidence <0.6 | unchanged |
| `extract-clinical-from-voice`, `extract-case-from-voice` | Gemini Flash transcript → structured fields | unchanged |
| `auto-tag-image` | Gemini vision → tags on upload | unchanged |
| `ai-clinical-notes` | Gemini summarises SOAP | unchanged |
| Plan Editor PDF parser | Gemini 2.5 Flash | unchanged |
| `kb-ingest` / `kb-query` | Gemini Flash for summary + answer | unchanged |
| **NEW — Plan Editor "Suggest references"** | — | button calls `kb-query` with current section title + teeth context → returns top 3 KB chunks (text + any image/pdf citations) the clinician can drop into the section. Admin-gated by `knowledge_engine` flag; visible to clinical roles. |
| **NEW — Case Submission "Suggest similar past cases"** | — | calls `kb-query` scoped to KB tag `case-precedent`; surfaces matching reference images from `kb-assets`. |
| **NEW — Consent draft assist** | — | given template + patient context, suggests placeholder values pulled from the patient row + last finding. Admin-gated. |
| **NEW — Notification body assist** | — | when admin edits a notification template, "Polish wording" button uses Lovable AI to rewrite while preserving placeholders. |
| **NEW — Quick Capture "Smart suggestions"** | deterministic chips today | optional AI re-rank using KB context when `knowledge_engine` flag is on; falls back to deterministic if disabled or empty. |

All AI calls go through Lovable AI Gateway (`google/gemini-2.5-flash` for low-latency, `gemini-2.5-pro` only for plan parsing). No new API keys.

### Pass 13 — Performance, security, final verification
- `npm run build` clean.
- `supabase--linter` clean.
- `security--run_security_scan` clean (or with documented accepted findings — e.g. `case-files` public bucket per storage memory).
- Confirm no duplicate realtime channels per page (one channel per logical entity).
- Mobile sweep at 375×812: Sidebar drawer, BottomNav, FloatingDock, Patient grid, Plan editor, Inbox, KB management.
- Generate **`/mnt/documents/audit-report.md`** — acceptance checklist for you to tick before connecting email domain.

---

## Files touched (summary)

**New**
- `src/components/FloatingDock.tsx`
- `src/components/knowledge/KbDocumentDetail.tsx`
- `src/components/knowledge/SuggestReferencesButton.tsx`
- `audit-report.md` (in `/mnt/documents/`)

**Edited (UX restoration + audit)**
- `src/App.tsx`, `src/components/Layout.tsx`
- `src/components/Sidebar.tsx`, `src/components/BottomNav.tsx`, `src/components/MoreDrawer.tsx`
- `src/pages/AgentIngest.tsx` (edit/delete/re-ingest)
- `src/pages/PlanEditor.tsx`, `src/pages/CaseSubmission.tsx`, `src/pages/PatientDetail.tsx` (Attach-from-inbox + Suggest references)
- `src/pages/ConsentForms.tsx` (placeholder coverage + draft assist)
- `src/pages/CRMHub.tsx` (Captures-by-user + KB ownership)
- `src/pages/AdminArchives.tsx` (Captures tab)
- `src/pages/PresetForms.tsx` (Reseed defaults)
- `src/components/quick-capture/AttachToDialog.tsx` (full destination coverage)
- `src/lib/notifications.ts` + new email templates in `_shared/transactional-email-templates/`
- New edge functions: none required (re-uses `kb-query`, `kb-ingest`, `send-transactional-email`)

**DB migrations**
- Attach `auto_archive_audit_logs` trigger on `audit_logs`
- Add `kb_documents.summary` editable + `kb_documents.is_deleted` if missing
- Add missing `notification_templates` rows for the new events

---

## Out of scope (deferred, not silently dropped)
- Vector embeddings for `kb_chunks` (separate epic; current keyword retrieval works for M1).
- AI auto-routing of captures (deterministic-first; AI re-rank optional and behind flag).
- Migrating `case-files` bucket to private + signed URLs (high regression risk; memory says keep public).
- Push notifications (web-push/FCM) — email + in-app bell remain the channels.

---

## Honest sequencing
This is **one Part A pass + 13 audit passes**. I'll bundle them into 4 implementation messages so you can verify between batches:
- **Batch 1:** Part A + Passes 1-3 (UX, RBAC, Team, Presets)
- **Batch 2:** Passes 4-6 (Capture mapping, Relational nav, Activity logs)
- **Batch 3:** Passes 7-9 (Notifications/emails, CRM, Clinical/Consent)
- **Batch 4:** Passes 10-13 (Production/Inventory, Billing, KB management + AI surfaces, final verification + audit-report.md)

After Batch 4 is verified clean, we connect the email domain.

