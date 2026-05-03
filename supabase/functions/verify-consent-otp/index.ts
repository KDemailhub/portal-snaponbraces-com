/**
 * verify-consent-otp — validates a 6-digit OTP for Tier-1 e-signature.
 * Body: { otpId, code }
 * Returns { ok: true } or { error }.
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
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const { data: { user } } = await supabase.auth.getUser(auth.replace('Bearer ', ''))
    if (!user) return json({ error: 'unauthorized' }, 401)

    const { otpId, code } = await req.json()
    if (!otpId || !code) return json({ error: 'missing_fields' }, 400)

    const { data: row, error } = await supabase
      .from('consent_otps')
      .select('id, code_hash, expires_at, used_at')
      .eq('id', otpId)
      .single()
    if (error || !row) return json({ error: 'not_found' }, 404)
    if (row.used_at) return json({ error: 'used' }, 400)
    if (new Date(row.expires_at).getTime() < Date.now()) return json({ error: 'expired' }, 400)

    const hash = await sha256(code)
    if (hash !== row.code_hash) return json({ error: 'invalid_code' }, 400)

    await supabase.from('consent_otps').update({ used_at: new Date().toISOString() }).eq('id', otpId)
    return json({ ok: true })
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
