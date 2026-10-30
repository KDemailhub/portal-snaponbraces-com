import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { hashToken, initialStatus, MAX_SUBMISSIONS_PER_HOUR, VERIFY_WINDOW_MINUTES, type SenderTrust } from '@/lib/inbound-contact'

const Body = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().toLowerCase().email().max(254),
  phone: z.string().trim().max(40).optional().default(''),
  subject: z.string().trim().min(1).max(200),
  message: z.string().trim().min(1).max(5000),
  website: z.string().max(0).optional().default(''), // honeypot: must stay empty
})

const ok = () => Response.json({ ok: true })

export const Route = createFileRoute('/api/public/contact')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let parsed
        try { parsed = Body.safeParse(await request.json()) } catch { return Response.json({ error: 'Invalid request' }, { status: 400 }) }
        if (!parsed.success) {
          // Bots filling the hidden field get a normal-looking reply.
          if (parsed.error.issues.some(i => i.path[0] === 'website')) return ok()
          return Response.json({ error: 'Please fill in your name, a valid email, a subject and a message.' }, { status: 400 })
        }
        const d = parsed.data
        const { supabaseAdmin } = await import('@/integrations/supabase/client.server')

        const since = new Date(Date.now() - 3600_000).toISOString()
        const { count } = await supabaseAdmin.from('inbound_messages').select('id', { count: 'exact', head: true }).eq('sender_email', d.email).gte('created_at', since)
        if ((count ?? 0) >= MAX_SUBMISSIONS_PER_HOUR) return ok()

        const { data: sender } = await supabaseAdmin.from('inbound_senders').select('trust').eq('email', d.email).maybeSingle()
        const trust = (sender?.trust ?? null) as SenderTrust
        const status = initialStatus(trust)
        const token = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, '')
        const needsVerify = status === 'pending_verification'

        const { data: row, error } = await supabaseAdmin.from('inbound_messages').insert({
          sender_email: d.email, sender_name: d.name, phone: d.phone || null, subject: d.subject, body: d.message, status,
          verify_token_hash: needsVerify ? await hashToken(token) : null,
          verify_expires_at: needsVerify ? new Date(Date.now() + VERIFY_WINDOW_MINUTES * 60_000).toISOString() : null,
          verified_at: status === 'inbox' ? new Date().toISOString() : null,
        }).select('id').single()
        if (error || !row) return Response.json({ error: 'Could not save your message. Please try again.' }, { status: 500 })

        if (needsVerify) {
          try {
            const { sendTemplateEmail } = await import('@/lib/email-templates/send-email')
            const origin = new URL(request.url).origin
            await sendTemplateEmail('contact-verify', d.email, {
              templateData: { sender_name: d.name, subject: d.subject, message_preview: d.message.slice(0, 600), verify_link: `${origin}/contact/verify/${token}` },
              idempotencyKey: `contact-verify-${row.id}`,
            })
          } catch (e) { console.error('contact verify email failed', e) }
        }
        return ok()
      },
    },
  },
})
