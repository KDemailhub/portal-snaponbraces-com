import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { hashToken, statusAfterVerify, type SenderTrust } from '@/lib/inbound-contact'

const Body = z.object({ token: z.string().min(20).max(200) })

export const Route = createFileRoute('/api/public/contact-verify')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let parsed
        try { parsed = Body.safeParse(await request.json()) } catch { return Response.json({ result: 'invalid' }, { status: 400 }) }
        if (!parsed.success) return Response.json({ result: 'invalid' }, { status: 400 })
        const { supabaseAdmin } = await import('@/integrations/supabase/client.server')
        const hash = await hashToken(parsed.data.token)
        const { data: msg } = await supabaseAdmin.from('inbound_messages').select('id, sender_email, verify_expires_at, status').eq('verify_token_hash', hash).maybeSingle()
        if (!msg) return Response.json({ result: 'invalid' })
        const expired = !msg.verify_expires_at || new Date(msg.verify_expires_at).getTime() < Date.now()
        const { data: sender } = await supabaseAdmin.from('inbound_senders').select('trust').eq('email', msg.sender_email).maybeSingle()
        const status = statusAfterVerify((sender?.trust ?? null) as SenderTrust, expired)
        // Single use: the token is cleared whatever the outcome.
        await supabaseAdmin.from('inbound_messages').update({ status, verify_token_hash: null, verified_at: expired ? null : new Date().toISOString() }).eq('id', msg.id)
        // A blocked sender is told the same as anyone else, so blocking is not revealed.
        return Response.json({ result: expired ? 'expired' : 'confirmed' })
      },
    },
  },
})
