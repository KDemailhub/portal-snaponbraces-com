# Workspace handoff checklist

Run through this before / after transferring the project to a new workspace
or rebranding for a new clinic.

## 1. Branding & domain

- [ ] In **Settings → Branding & watermark**, update:
  - Logo
  - Watermark text (the new brand name)
  - "Allow companion download" toggle
- [ ] Update `VITE_PUBLIC_SHARE_BASE_URL` in the new workspace's `.env` to
      the new custom domain (e.g. `https://portal.newclinic.com`). All share
      URLs (companion `/p/<token>`, journey, phase, plan, report) read from
      this single env var.
- [ ] Re-issue QR stickers / printed cards if the domain changed.

## 2. Cloud (database / storage) keys

- [ ] After transfer, the new workspace owns a fresh Lovable Cloud project.
      `src/integrations/supabase/client.ts` and `.env` are regenerated
      automatically — do not edit them.
- [ ] Rotate any secrets stored in the previous workspace's Secrets store
      and re-add them to the new one (Lovable AI gateway key, Resend API
      key, etc.). See `Settings → Cloud → Secrets`.

## 3. Email infrastructure

- [ ] Confirm the new transactional sending domain (was
      `notify.portal.snaponbraces.in`) is verified in Resend with SPF +
      DKIM + DMARC records pointing at the new domain.
- [ ] Update `RESEND_FROM_EMAIL` (or equivalent) secret if used.
- [ ] In **Cloud → Auth → Email templates**, re-verify magic link / invite
      / password reset templates render with the new brand.
- [ ] Trigger `process-email-queue` once manually after the swap to flush
      any in-flight messages.

## 4. Smoke test

- [ ] Sign in as admin, mint a companion link, open it on a phone — verify
      watermark + download policy apply.
- [ ] Open a `/journey/<token>` and `/report/<token>` link — same.
- [ ] Send a test notification — confirm email arrives from the new
      sending domain and links land on the new custom domain.
- [ ] Run `e2e-lifecycle-harness` edge function and check it returns
      `{ ok: true }`.

## 5. Cleanup

- [ ] Revoke any active share tokens that should not carry over.
- [ ] Archive demo / test patients seeded under the previous brand.
