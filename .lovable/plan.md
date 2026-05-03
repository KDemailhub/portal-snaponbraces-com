# Snap-on: Email Live + PWA + Patient Mini-App + Handover Doc

## ✅ Already done in this turn (read-mostly side effects)

- **Lovable Emails enabled** at the project level (this was the blocker — every queued email was being rejected with "Emails disabled for this project" and DLQ'd after 5 retries).
- **Live test email sent** to dholakia.kartik@gmail.com via `notify.portal.snaponbraces.in`. Edge function returned 200 + queued. Should arrive in ~10 seconds. After approval I will re-check `email_send_log` to confirm `status='sent'`.

Nothing else has been changed yet — everything below is the plan for your approval.

---

## 1. PWA + mobile foundation (non-invasive, no service worker)

I am deliberately **not** installing `vite-plugin-pwa` or registering a service worker. For a clinical app, stale cached patient data is a real safety risk, and Lovable's preview iframe breaks when SWs are active. Instead:

**Files I'll change**
- `public/manifest.json` — proper PWA manifest (name, theme #3B82F6, bg #ffffff, display standalone, icons 192/512/maskable, scope `/`, start_url `/`, shortcuts to Inbox, New Case, Kanban)
- `public/icons/` — generate `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png` from existing brand colour
- `index.html` — viewport `viewport-fit=cover`, `apple-mobile-web-app-capable=yes`, status-bar-style, apple-touch-icon links, theme-color meta
- `src/index.css` — global mobile polish: `env(safe-area-inset-*)` padding for notched iPhones, `-webkit-tap-highlight-color: transparent`, force `font-size: 16px` on inputs (prevents iOS zoom-on-focus), 44px min touch targets, smooth-scroll, overscroll containment
- `src/pages/Install.tsx` (new) — captures `beforeinstallprompt` for Android, gives clear "Share → Add to Home Screen" steps for iPhone with screenshots
- Route `/install` added to App.tsx (public, no auth)
- Mobile audit fixes on Header, BottomNav (already good), PatientDetail tabs (horizontal scroll), Inbox (card density), Kanban (swipeable lanes)

**Result:** clinic staff installs from any browser, app opens fullscreen with branded splash, keyboard doesn't zoom, notch is respected, taps feel native.

---

## 2. Patient companion mini-app at `/p/:token`

### How it works (with login co-existing — your question answered)

The patient portal can run in **two parallel modes** that don't conflict:

**Mode A — Tokenized public link (`/p/:token`)**
- A unique opaque token is generated per patient (`patients.share_token`, already exists in your schema for plan/phase sharing — I'll extend the same pattern to the patient root).
- Sent once via SMS/email when the case is converted: *"Track your treatment: portal.snaponbraces.in/p/abc123"*
- No login, no app install required. Works on any phone, any browser, even grandma's.
- Read-mostly: shows journey timeline, next aligner change date countdown, recent photos uploaded by clinic, next appointment, plan status badge, "Request appointment" + "Upload progress photo" actions (these write through a public RPC that scopes everything by token).
- Token can be revoked from the patient detail page (you already have `share_token_revoked_at`).

**Mode B — Full login (`/auth` → existing PatientPortal page)**
- Same patient, same data, but logged in. Gets in-app notifications, message history, can see invoices/receipts, full appointment management, secure document download, multi-device sync.

**They co-exist cleanly:**
- The `/p/:token` page checks: *"Does this patient have a linked auth user (`primary_user_id`) AND is that user currently logged in on this device?"* If yes → soft-redirect to `/portal` (the full logged-in portal) with a banner *"You're signed in — viewing your full portal."* If no → stay in lite mode.
- Both modes read from the same `patients` + `journeys` + `aligner_lots` + `appointments` tables. Same RLS helper (`can_access_patient`) gates the logged-in view; the public RPC uses token-scoped service-role queries for the unauth view.
- Patient can choose: never sign up = lite link works forever. Sign up = unlocks full features. No data migration needed — the rows are already theirs.

**Why ship both:** lite link maximises adoption (patients hate creating accounts); full login maximises ARPU (repeat patients, reminders, billing visibility, retention).

**Files I'll create (Phase 1 — lite mode only)**
- Migration: add `share_token UUID UNIQUE`, `share_token_expires_at`, `share_token_revoked_at` to `patients` (matching plan/phase pattern); RPC `get_patient_public_view(token)` returning only safe fields; RPC `submit_patient_action(token, action_type, payload)` for photo upload + appointment request
- `supabase/functions/get-patient-portal/index.ts` (token-validated read endpoint)
- `src/pages/PatientPortalPublic.tsx` — clean mobile-first journey + countdown + actions
- Route `/p/:token` (public, in App.tsx)
- "Copy patient link" button on `PatientDetail` header
- SMS/email send on case conversion (uses existing `send-transactional-email` with new `patient-portal-link` template)

**Phase 2 (separate task, after you've used Phase 1):** push notifications via the installed PWA, multi-language (Hindi/Gujarati), photo AI auto-tagging.

---

## 3. Doctor mobile snap-flow (your cost question answered)

**Flow:** Doctor opens phone camera → scans QR sticker on patient's physical folder → opens `patient/<id>` in 1 tap → taps mic FAB → dictates clinical note → AI structures it → reviews → saves. **Total: ~30 seconds.**

**Build:** mostly already exists. I'd add:
- A QR generator on `PatientDetail` print view → printable sticker per patient (free, runs locally with `qrcode` lib)
- A "Scan QR" floating action button on `Index` mobile that opens the back camera and reads QR → navigates → instant case open
- Reuse `extract-clinical-from-voice` (already deployed) + `transcribe-audio`

**Cost for 100 patients/day, ~1 voice note each (~30 sec audio, ~150 words):**

| Component | Per call | × 100/day | × 30 days |
|---|---|---|---|
| Whisper transcription (Lovable AI gateway, ~30s audio) | ~$0.003 | $0.30 | **~$9/mo** |
| Gemini 2.5 Flash structuring (~500 input tokens, ~300 output) | ~$0.0004 | $0.04 | **~$1.20/mo** |
| **Total** | | | **~$10/month** |

If doctors record longer (60–90s notes with multiple findings) or use Gemini 2.5 Pro for better accuracy, ceiling is **~$25/month** for 100 patients/day. Very affordable. Lovable AI credits cover it — no separate API key needed. Ships included with Cloud.

Optional: client-side Web Speech API (free, browser-built-in) for live preview while recording — falls back to Whisper for the final accurate pass.

---

## 4. Aadhaar e-sign — your question answered

**Short answer: requires external integration. Not free. Not avoidable if you want true legal weight.**

**The legal landscape:**
- A simple PNG of a finger-drawn signature (what most apps do) is **not** an Aadhaar e-sign — it's a "typed signature" and holds limited weight in court (admissible under IT Act §65B but easily challenged).
- True **Aadhaar e-sign** = OTP-based digital signature backed by a Class-3 certificate issued by a CA, signed via UIDAI's eSign API. Court-admissible without challenge under IT Act §3A.

**Options ordered by cost/complexity:**

| Tier | What you get | Cost | Effort |
|---|---|---|---|
| **0. Current (typed/drawn signature)** | Patient signs on screen, you store PNG + IP + timestamp + device fingerprint + Lovable audit-log | ₹0 extra | Already built |
| **1. SMS/Email OTP + audit trail** | Patient receives OTP on registered phone, enters it, you bind OTP + signed PDF hash + timestamp | ~₹0.20/SMS via your gateway | 1 day work, no third party for the signing — only your existing SMS provider |
| **2. Aadhaar e-sign via ASP** | Real Class-3 signed PDF, CA-issued, UIDAI-validated. Court-admissible | **₹15–₹35 per signature** via eMudhra / NSDL / Digio / Signzy | 3–5 days work + KYC onboarding with the ASP |
| **3. DSC (Digital Signature Certificate)** | Doctor's own DSC token signs every consent | One-time ₹1,500/doctor/yr + USB token | High friction |

**My recommendation for Snap-on:**
- **Tier 1 immediately** (free, ships in a day): drawn signature + SMS OTP confirmation + tamper-evident PDF (hash-stamp + timestamp + IP/device). Holds up well for non-litigated routine consents (>95% of cases).
- **Tier 2 as a per-clinic upgrade** (Digio is cleanest API, ~₹20/sig flat). Charge clinic ₹50/consent and you net ₹30. Turn it on for high-value treatments only.

Tier 1 alone is a meaningful upgrade over what most Indian dental clinics do today and requires **no recurring vendor cost**.

---

## 5. Handover document

I'll write **`/mnt/documents/snapon-handover-prompt.md`** containing four sections:

**A. The "perfect first prompt"** — copy-paste prompt for rebuilding this app from scratch, including: what it is in plain English, who the 12 roles are and what each cares about, the 7 non-negotiable architectural rules (`patient_id` IS project_id, DD/MM/YYYY, "Project" terminology, separate `user_roles` table, company-first scoping, `can_access_patient` RLS helper, `notify.<domain>` pattern), the data model in one ASCII diagram, full feature list grouped by module with one-line plain-English explanations, day-1 integration checklist (Cloud, AI, email, Google sign-in restricted to pre-registered users), and the day-1 ordered checklist.

**B. Plain-English glossary** — every term defined for a non-technical reader: Project, Plan, Phase, Aligner Lot, Vendor Order, Journey, Inbox, Kanban Lane, SLA, Shipment, Credit, Suppression, Idempotency Key, RLS, Realtime, Edge Function, etc. — each with "why it exists" and "what breaks if it's wrong".

**C. What I (Lovable) would do better next time** — honest list:
1. Set up email infrastructure in week 1, not later (every notification depends on it working)
2. Define the 12-role × 40-resource permission matrix as a spreadsheet *before* coding
3. Build journeys + entity_links from day 1 as the spine, not retrofitted
4. Mobile-first layout for clinical pages, then enhance for desktop
5. Single shared print/PDF engine (not reinvented per module)
6. Realtime subscriptions added as a discipline per table, not reactively
7. Demo-mode seed data from day 1 so workflows can be tested
8. PWA + safe-area + tap targets baked in, not added later

**D. v2 differentiators** — concrete ideas to make Snap-on uniquely valuable:
1. Patient companion lite + full portal (covered in §2 above)
2. Doctor 30-second snap-flow (covered in §3)
3. WhatsApp Business API as a parallel transport to email (Indian clinics live on WhatsApp)
4. Lab capacity & SLA forecasting from `aligner_lots` history
5. Razorpay/easebuzz EMI module for treatment financing
6. Inter-clinic referral graph with full case-history transfer
7. AI second-opinion plan reviewer (reads PDF + photos, flags risks)
8. Public vendor scorecards (becomes the "TripAdvisor of dental labs")
9. Per-aligner materials traceability (resin lot + printer + tech) — recall-ready
10. Tiered consent + e-sign (Tier 1 free, Tier 2 Aadhaar e-sign — covered in §4)

---

## Execution order after approval

1. Verify email arrived (check `email_send_log` + ask you)
2. PWA: manifest, icons, meta tags, safe-area CSS, Install page (1 batch)
3. Mobile polish on Header/PatientDetail/Inbox/Kanban
4. Patient mini-app `/p/:token` Phase 1: migration + RPC + edge function + PatientPortalPublic page + share-link button + send-link-on-conversion
5. Doctor snap-flow: QR sticker generator on PatientDetail, scan-QR FAB on mobile home (reuses existing voice pipeline — no new AI cost beyond what you already have)
6. Generate `/mnt/documents/snapon-handover-prompt.md` and link with `<lov-artifact>`

**Out of scope for this plan** (raise as separate requests when ready): WhatsApp transport, EMI module, Aadhaar e-sign Tier 2 integration, vendor public scorecards, AI plan reviewer.

I will not touch RLS, business logic, billing, production, or existing data. Only additive features + frontend polish + one markdown deliverable.
