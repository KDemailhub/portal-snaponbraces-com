> **Superseded (Oct 2026):** the live site is https://portal.snaponbraces.com and all email sends from the verified domain info.portal.snaponbraces.com. Older domain names below are historical only.

# Email-domain handover — secure.snaponbraces.com

This project is currently running with **Lovable Emails** disabled (auth +
app emails use the default Lovable templates). When the project is
transferred to the production workspace and you want to send branded mail
from `secure.snaponbraces.com`, follow the steps below — no code change
is required, only DNS + a one-shot scaffold.

## 1. DNS prerequisites

At the registrar that owns `snaponbraces.com`, add these records for the
subdomain Lovable will delegate. The exact NS hosts come from the Cloud
→ Emails dialog when you run the setup; until then the typical values are:

| Type | Host                          | Value                          |
|------|-------------------------------|--------------------------------|
| NS   | info                          | ns3.lovable.cloud              |
| NS   | info                          | ns4.lovable.cloud              |

Lovable will then auto-provision **SPF / DKIM / DMARC / MX / Return-Path**
inside the delegated zone. Do not create those records manually — the
delegation handles them. Do not point the same subdomain at Resend or
SendGrid in parallel; it will break verification.

## 2. One-shot scaffold (in the new workspace)

1. Open the project in the destination workspace.
2. In chat, ask Lovable to "set up email domain for secure.snaponbraces.com".
3. Lovable will:
   - call `email_domain--setup_email_infra` (creates pgmq queues,
     `email_send_log`, `suppressed_emails`, `email_unsubscribe_tokens`,
     `process-email-queue` cron job),
   - call `email_domain--scaffold_auth_email_templates` (creates the six
     auth templates + `auth-email-hook`),
   - call `email_domain--scaffold_transactional_email` (creates
     `send-transactional-email`, `handle-email-unsubscribe`,
     `handle-email-suppression`),
   - deploy all of the above.
4. Wait for the domain status to flip from `awaiting_dns` → `active`.
   DNS propagation can take up to 72 h but is usually <30 min.

## 3. Sender addresses

Default `from:` after scaffolding:
- auth — `info@secure.snaponbraces.com`
- app  — `info@secure.snaponbraces.com`
- replies — `info@secure.snaponbraces.com`

To change them, edit the scaffolded constant blocks at the top of
`supabase/functions/auth-email-hook/index.ts` and
`supabase/functions/send-transactional-email/index.ts` (they are
intentionally co-located there, not buried under env vars, so a workspace
transfer can audit them in one place).

## 4. Required secrets

These are set automatically by `setup_email_infra` — do not add them by hand:
- `email_queue_service_role_key` (Vault)
- `LOVABLE_API_KEY` (managed, used by `send-transactional-email`)

If queue processing later returns 401/403 because the service-role key was
rotated, just re-run `email_domain--setup_email_infra` — it is idempotent.

## 5. Verifying

- Cloud → Emails → "Send test" against the new domain.
- `supabase/functions/preview-transactional-email` renders any template
  in-browser without sending — useful for QA after a template tweak.
- Inspect `public.email_send_log` for per-message status; failed deliveries
  show up in `public.suppressed_emails`.

## 6. Disabling / switching providers later

If you ever want to move off Lovable Emails:
1. Disable via `email_domain--toggle_project_emails enabled=false`.
2. Remove the `info` NS records at the registrar (Lovable will not remove
   them for you).
3. Configure the new provider's DNS records on the now-undelegated zone.

No code changes are required to disable — sends just fail closed with a
clear `403 emails_disabled` and auth emails revert to the default Lovable
template.