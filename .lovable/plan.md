# External Signup Requests — Admin Approval Workflow

## Goal
Let external users request access (not auto-create accounts). Admin/super admin reviews each request in a dedicated section, can ask for more info via email, approve (which creates the user + sends first-time password-setup link), or reject. Keep this activity out of the main notification stream so admins don't get flooded.

## 1. Data model (one migration)

New table `public.signup_requests`:
- `id uuid pk`, `created_at`, `updated_at`
- Applicant-submitted (all required): `full_name`, `email` (unique citext), `phone_country_code` (e.g. `+91`), `phone_number`, `address`, `city`, `title` (e.g. Dr., Mr., Ms., Custom)
- Optional applicant: `organization`, `notes`
- Workflow: `status` enum `signup_request_status` = `pending | info_requested | approved | rejected | cancelled`
- Admin fields (filled on approve): `assigned_role app_role`, `assigned_company_id`, `admin_notes`
- Audit: `reviewed_by uuid`, `reviewed_at`, `info_request_message text`, `info_request_count int default 0`, `created_user_id uuid` (set after user creation)
- Anti-spam: `ip_hash text`, `user_agent text`

RLS + GRANTs:
- `anon` + `authenticated` INSERT only (rate-limited via edge function, not direct)
- `authenticated` SELECT/UPDATE only if `has_role(uid,'admin')`
- `service_role` ALL

New feature flag rows in `app_feature_flags`:
- `external_signup_requests_enabled` (default true) — gates the public request form
- `notify_admins_on_signup_request` (default false) — toggle for whether admins get in-app + email pings on new requests (default OFF per user's "should not get cluttered" note)

## 2. Public request form

Replace current "Sign Up" tab on `/auth` (which currently calls `signUp` directly) with a "Request Access" form when `external_signup_requests_enabled` is on. Submits via new edge function `signup-request-submit` (no auth, validates with zod, dedupes by email, writes row with status `pending`, hashes IP). Shows success screen: "Request received. You'll get an email when it's reviewed." Sign-In tab unchanged.

If both `signups_enabled` and `external_signup_requests_enabled` are off → existing invitation-only message.

## 3. Admin section — `/admin/signup-requests`

New page (admin only, role-gated via `usePermissions`). Reachable from Admin nav + a small badge in Settings → Users. Sections:
- **Pending** (default tab) — list with applicant card (name, email, phone with country code chip, city, title, address tooltip), submitted timestamp, action buttons: **Approve**, **Request more info**, **Reject**.
- **Info requested**, **Approved**, **Rejected**, **All** — filter tabs.
- Search by name/email/city.

Actions invoke edge functions (all admin-only via JWT + `has_role`):
- **`signup-request-decide`** — body `{ id, action: 'approve'|'reject'|'request_info', role?, company_id?, message?, admin_notes? }`.
  - `approve`: calls existing `create-user` (or inlined logic) to create auth user (no password), insert `profiles` row with applicant fields + admin-filled role/company, mark request `approved`, then mint password-setup link via `supabase.auth.admin.generateLink({ type: 'invite' })` and enqueue `signup-approved` email containing that link. Sets `created_user_id`.
  - `reject`: marks rejected, enqueues `signup-rejected` email with optional reason.
  - `request_info`: marks `info_requested`, increments counter, enqueues `signup-info-requested` email with admin's message. Reply-to is the admin's email so applicant can respond directly.

Approve dialog: shows a form pre-filled from request (applicant fields locked, read-only) + admin fields **Role** (required), **Company** (required if role scope demands), **Internal notes** (optional). Submit triggers the edge function.

## 4. Emails (uses existing transactional infra)

Add 4 React Email templates in `supabase/functions/_shared/transactional-email-templates/` (register in `registry.ts`):
- `signup-request-received` — to admins. Sent only if `notify_admins_on_signup_request` flag is on. Recipients: all users with `admin` role (loop server-side, one queued email per admin = standard transactional pattern).
- `signup-info-requested` — to applicant. Includes admin's message + a reply note.
- `signup-approved` — to applicant. Contains password-setup link (expires in 7 days), plus assigned role label.
- `signup-rejected` — to applicant. Optional reason.

All sent via `send-transactional-email` with idempotency keys derived from `signup_request_id + template + info_request_count`. Deploy templates.

## 5. Notification wiring (anti-clutter)

- **In-app notifications**: new `notifications.kind` values `signup_request_new`, `signup_request_decided`. The `signup-request-submit` edge function inserts a `signup_request_new` notification for each admin ONLY when the `notify_admins_on_signup_request` flag is on. The Admin nav shows the pending count as a badge regardless of the flag (cheap count query in `useNavCounts`), so admins still see it without toast/notification spam.
- **Email gating**: same flag also gates the `signup-request-received` admin email.
- Toggle UI lives in **Settings → Notifications** (admin tab): single switch "Notify admins of new signup requests" — writes both `app_feature_flags` row updates + admin-level mute is unnecessary because the flag already gates send/insert at source.
- Applicant emails (info_requested / approved / rejected) are always sent — they are the user-facing core of the flow.
- The post-approval password-setup link goes through the existing Supabase auth invite mail flow, not the regular notification system, so it stays out of in-app notification noise.

## 6. Files to add/touch

Add:
- `supabase/migrations/<ts>_signup_requests.sql` — table, enum, RLS, grants, flag seeds, notification kinds.
- `supabase/functions/signup-request-submit/index.ts` — public, zod-validated, rate-limited.
- `supabase/functions/signup-request-decide/index.ts` — admin JWT, branches on action, mints invite link, enqueues emails.
- `supabase/functions/_shared/transactional-email-templates/signup-request-received.tsx`
- `supabase/functions/_shared/transactional-email-templates/signup-info-requested.tsx`
- `supabase/functions/_shared/transactional-email-templates/signup-approved.tsx`
- `supabase/functions/_shared/transactional-email-templates/signup-rejected.tsx`
- `src/pages/AdminSignupRequests.tsx` — list + approve/reject/request-info modals.
- `src/components/auth/RequestAccessForm.tsx` — public form, phone with country code from `src/lib/countries.ts`.

Edit:
- `src/pages/Auth.tsx` — swap signup tab to RequestAccessForm when flag on.
- `supabase/functions/_shared/transactional-email-templates/registry.ts` — register 4 new templates.
- `src/App.tsx` — register `/admin/signup-requests` route.
- Admin nav (`src/components/...` sidebar) — add link + pending badge from `useNavCounts`.
- `src/hooks/useNavCounts.tsx` — add `pendingSignupRequests` count.
- `src/pages/NotificationSettings.tsx` (or admin settings page) — add the flag toggle.

## 7. Reset-password / first-login link

The approved email's CTA points to the existing `/reset-password` page (which already handles `type=recovery`/`invite`) so the applicant lands there, sets a password, and is signed in. No new auth route needed.

## Technical notes

- Phone is split into `phone_country_code` + `phone_number` so dial codes stay searchable and display consistently. UI uses a country-code combobox seeded from `src/lib/countries.ts`.
- `signup-request-submit` includes a soft per-IP/email rate limit using `edge_rate_limit_hits` (already exists) to prevent abuse.
- Approve flow is idempotent: if a user with that email already exists, the function returns a clear error and the request is moved to `rejected` with `admin_notes='duplicate'`.
- All status changes write to `audit_logs` so super-admins can trace decisions.
