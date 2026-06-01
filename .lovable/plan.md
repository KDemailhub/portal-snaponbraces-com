# Switch from Lovable Emails → Resend (full replacement)

## ⚠️ You must do these THREE things yourself first

I cannot proceed with the code switch until these are done — they require actions only you can take.

### 1. Rotate the exposed Resend API key
You pasted `re_JXm7yyBB_K5xFKGk5BcrTHrAMFEHY7jGr` in chat. It must be considered leaked.
- Go to Resend → API Keys → **delete** that key
- Create a new key (Full Access, or Sending Access only)
- Do **NOT** paste it in chat. I'll open a secure secret form to capture it as `RESEND_API_KEY` (backend-only, NOT `VITE_RESEND_API_KEY` — that would leak it to every browser).

### 2. Remove the NS delegation at your domain registrar
Right now `info.inkd.snaponbraces.com` is delegated to Lovable's nameservers (`ns3.lovable.cloud`, `ns4.lovable.cloud`). **Resend cannot verify the domain until those NS records are removed.**
- Log in to your DNS provider for `inkd.snaponbraces.com`
- Delete the two `NS` records on `info` pointing to `ns3.lovable.cloud` / `ns4.lovable.cloud`
- Wait for propagation (can be a few hours, up to 72h)
- Then in Resend → Domains → add `info.inkd.snaponbraces.com` and add the SPF, DKIM, and (optional) DMARC TXT/CNAME records they show you, at your DNS provider

### 3. Fix Vercel environment variables
Vars you pasted point to a different Supabase project (`fjakzrbtkyccbcnaylmy`) — that is **not** this app's backend. Set these on Vercel instead (from this project's `.env`):

```text
VITE_SUPABASE_URL=https://fsxwknptnclujqbqtuyy.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZzeHdrbnB0bmNsdWpxYnF0dXl5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk0NjA3MDcsImV4cCI6MjA5NTAzNjcwN30.F38bRJwx4ibU4OQmPPFI1QPL3aIyK7-AJ-M8i9c5VIo
VITE_SUPABASE_PROJECT_ID=fsxwknptnclujqbqtuyy
```
Remove `VITE_RESEND_API_KEY` from Vercel entirely — the Resend key never goes in the frontend.

---

## What I'll implement once #1–#3 are done

### A. Backend rewire (replace Lovable Emails sender)
- Rewrite `supabase/functions/send-transactional-email/index.ts` to call Resend's API (`https://api.resend.com/emails`) using `RESEND_API_KEY` from edge env, From: `Snap-on Braces Portal <notify@info.inkd.snaponbraces.com>`.
- Keep the existing **template registry** (`_shared/transactional-email-templates/registry.ts`) and React Email rendering — so all 25+ event templates keep working with zero call-site changes.
- Keep the existing **suppression** + **unsubscribe token** logic (writes to `suppressed_emails`, `email_unsubscribe_tokens`) and append the unsubscribe footer manually (Resend has no built-in equivalent).
- Drop the pgmq enqueue path; send directly with retry-on-429/5xx (3 tries, exp backoff). This removes the need for `process-email-queue` cron.
- Rewrite `supabase/functions/auth-email-hook/index.ts` to also send via Resend (so password reset / magic link / signup emails all flow through your domain).
- Redeploy both edge functions.

### B. Trigger coverage = same as today
"Replace all" means every existing notification trigger continues to fire. Your app already routes 25+ events through `sendNotification()` in `src/lib/notifications.ts` (case submitted, plan published, invoice created, payment recorded, appointment requested/confirmed/rescheduled/cancelled, aligner change, dispatch shipped, low stock, vendor order updates, etc.). All of these will start flowing through Resend automatically — no client code changes.

### C. Cleanup
- Remove Lovable Emails–specific bits no longer needed: `process-email-queue` function, the pgmq cron job, and the `email_queue_service_role_key` vault secret.
- Keep `email_send_log`, `suppressed_emails`, `email_unsubscribe_tokens` tables (still used for audit/suppression/unsubscribe).
- Keep `handle-email-unsubscribe` and `handle-email-suppression` functions (now fed by Resend webhooks — see D).

### D. Resend webhooks (optional but recommended)
In Resend → Webhooks, add an endpoint pointing to `https://fsxwknptnclujqbqtuyy.supabase.co/functions/v1/handle-email-suppression` for `email.bounced` and `email.complained` events, so bounced/complained addresses are auto-suppressed.

---

## Technical details

- **Domain header difference:** Resend rejects sends if the From domain isn't verified. The verified domain must be exactly `info.inkd.snaponbraces.com`; From will be `notify@info.inkd.snaponbraces.com`.
- **Secret name:** `RESEND_API_KEY` (no `VITE_` prefix) — stored once via Lovable Cloud secrets, automatically available to all edge functions.
- **Why not `npm:resend`?** Edge functions use Deno; the official SDK works via `npm:` but a direct `fetch` to `https://api.resend.com/emails` is simpler, smaller, and avoids version pinning. I'll use `fetch`.
- **Idempotency:** Resend supports `Idempotency-Key` header — I'll forward the existing `idempotencyKey` from each invoke call so retries don't double-send.

---

## Open question for you

Auth emails (signup confirmation, password reset, magic link) currently use the Supabase Auth Email Hook → Lovable Emails. After the switch, do you want them to:

- **(a) Also go through Resend** via the rewritten `auth-email-hook` (recommended — branded, on your domain), or
- **(b) Fall back to default Supabase auth emails** (works immediately, but generic look, sender will be `noreply@mail.app.supabase.io`)?

Default is (a) unless you say otherwise.