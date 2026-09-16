# Move the app to secure.snaponbraces.com, brand it "Snapon Braces", clean up the leftover keys

## Answers first

**Resend** — nothing in the app uses it. It is only a leftover saved key. I will delete it; no replacement needed. Email goes out through Lovable's own email service, which is already what the app uses.

**The cron task key** — it is not something you fetch from anywhere. It is a private password the app invents for itself, so that only the app's own scheduled jobs (overdue-invoice checks, reminder sweeps, the event dispatcher) can trigger those two background addresses. Nobody types it and it is never shown. I will have the system generate a fresh random one — no action from you.

**Direct messages to outside addresses** — already works exactly as you describe, verified in the code: an administrator may type any email address, it is checked against existing people and records first, and if it is new it is saved as a lightweight Contact so it is reusable, appears in reports, and later links to a login or a fuller record without losing message history. Non-admins can still only pick from existing people.

**Your superadmin sign-in** — `inkd@kdx.8shield.net` is already the root admin account the app re-asserts on boot. You will get a secure form to set its password. Two-step verification is set up from inside the app once you are signed in.

## What changes

### 1. Website address
Everywhere the app currently hardcodes `inkd.snaponbraces.com` becomes `secure.snaponbraces.com`:
- share links (companion, journey, phase, plan, report, booking, shop price lists, reply links)
- page previews when a link is pasted into WhatsApp/social
- the printed admin handbook and the setup documents

### 2. Email brand and sender
- Brand name in every email subject, heading and footer becomes **Snapon Braces**
- Sender becomes `info@secure.snaponbraces.com`, reply-to `info@secure.snaponbraces.com`
- Links inside emails point at `secure.snaponbraces.com`
- This covers all sign-in emails (confirm, invite, magic link, reset, email change, verification code) and all app emails (invoices, payments, plans, appointments, consents, messages, dispatch, stock, signups, roles)
- Every value stays overridable later without code edits, so when you move to the other workspace and set up the real sending domain, nothing here needs re-editing

### 3. Keys
- Delete the unused Resend key
- Generate a fresh background-jobs key automatically
- Open a secure form for the root admin password and the imaging admin password

### 4. Verification before I call it done
- Render the sign-in email previews and a sample app email, confirming brand and sender read correctly
- Open a share link and confirm the address it produces
- Confirm the two background addresses still refuse callers without the new key
- Build clean, no page errors

## Notes on the later workspace move
The real sending domain is set up in the workspace that owns the domain. Until then emails are prepared with the correct brand and sender but delivery stays refused rather than sending from the wrong name — no silent wrong-brand mail. Setting up the domain there is a single guided step with no code change.

## Technical detail
- `src/lib/share-utils.ts`: default `SHARE_BASE_URL` → `https://secure.snaponbraces.com` (still `VITE_PUBLIC_SHARE_BASE_URL`-overridable).
- `src/lib/email-templates/brand.ts`: `SITE_NAME=Snapon Braces`, `SENDER_DOMAIN`/`FROM_DOMAIN=secure.snaponbraces.com`, `SITE_URL=https://secure.snaponbraces.com`, from/reply `info@`. All env-overridable.
- `supabase/functions/auth-email-hook/index.ts` + `_shared/transactional-email-templates/*` and `src/lib/email-templates/*`: same constants, plus hardcoded old-domain strings replaced.
- `src/routes/__root.tsx`: `og:url` + canonical.
- Secrets: `delete_secret RESEND_API_KEY`; `generate_secret CRON_TASK_KEY` (64 chars); `update_secret` form for `ROOT_ADMIN_PASSWORD` and `CEPH_ADMIN_PASSWORD`.
- No database, access-rule or permission change in this plan.
