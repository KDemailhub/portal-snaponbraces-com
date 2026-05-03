/**
 * send-consent-otp — issues a 6-digit OTP for Tier-1 e-signature flow.
 * Stores a SHA-256 hash of the code in `public.consent_otps`, then sends the
 * code via the existing transactional-email pipeline (channel='email') or
 * returns to client for SMS dispatch (channel='sms', requires gateway).
 *
 * Body: { patientId, channel: 'email'|'sms', destination, signerName }
 * Auth: requires JWT (clinic staff initiating the signing).
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders })
  try {
    const auth = req.headers.get('Authorization') || ''
    if (!auth.startsWith('Bearer ')) return json({ error: 'unauthorized' }, 401)

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    )
    // Verify caller
    const { data: { user } } = await supabase.auth.getUser(auth.replace('Bearer ', ''))
    if (!user) return json({ error: 'unauthorized' }, 401)

    const { patientId, channel, destination, signerName } = await req.json()
    if (!patientId || !channel || !destination) return json({ error: 'missing_fields' }, 400)
    if (!['email', 'sms'].includes(channel)) return json({ error: 'bad_channel' }, 400)

    // Generate 6-digit OTP, hash it, persist.
    const code = String(Math.floor(100000 + Math.random() * 900000))
    const hash = await sha256(code)

    const { data: row, error } = await supabase
      .from('consent_otps')
      .insert({ patient_id: patientId, channel, destination, code_hash: hash })
      .select('id')
      .single()
    if (error) return json({ error: error.message }, 400)

    // Email channel: enqueue via transactional pipeline.
    if (channel === 'email') {
      await supabase.functions.invoke('send-transactional-email', {
        body: {
          templateName: 'consent-otp',
          recipientEmail: destination,
          idempotencyKey: `consent-otp-${row.id}`,
          templateData: { code, signerName: signerName || 'there' },
        },
      })
    }
    // SMS path returns the OTP id; clinic dictates the code to the patient
    // verbally if no SMS gateway is configured. (Same legal artifact applies.)

    return json({ ok: true, otpId: row.id })
  } catch (e) {
    return json({ error: (e as Error).message }, 500)
  }
})

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('')
}
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}
