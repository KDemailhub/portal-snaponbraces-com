/**
 * aligner-confirm-token — public edge function (verify_jwt=false in config.toml).
 * Two actions:
 *   inspect: validate token + return display info
 *   confirm: consume token + call reschedule_aligner_series
 *
 * No login required — token is the auth boundary, expires in 30 days.
 */
// deno-lint-ignore-file no-explicit-any
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const { action, token, date, photo_base64, photo_mime } = await req.json();
    if (!token || typeof token !== 'string') {
      return json({ error: 'Missing token' }, 400);
    }
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const { data: tok } = await admin.from('aligner_confirm_tokens')
      .select('treatment_id, aligner_number, expires_at, used_at')
      .eq('token', token).maybeSingle();
    if (!tok) return json({ error: 'Invalid or expired link' }, 404);
    if (tok.used_at) return json({ error: 'This link has already been used' }, 410);
    if (new Date(tok.expires_at).getTime() < Date.now()) return json({ error: 'Link expired' }, 410);

    const { data: t } = await admin.from('aligner_treatments')
      .select('id, total_aligners, current_aligner_number, patient_id')
      .eq('id', tok.treatment_id).maybeSingle();
    if (!t) return json({ error: 'Treatment not found' }, 404);

    const { data: change } = await admin.from('aligner_changes')
      .select('due_date, confirmed_at').eq('treatment_id', t.id).eq('aligner_number', tok.aligner_number).maybeSingle();
    const { data: patient } = await admin.from('patients').select('patient_name').eq('id', t.patient_id).maybeSingle();

    if (action === 'inspect') {
      return json({
        aligner_number: tok.aligner_number,
        due_date: change?.due_date ?? null,
        total_aligners: t.total_aligners,
        current_aligner_number: t.current_aligner_number,
        patient_name: patient?.patient_name ?? 'Patient',
        already_confirmed: !!change?.confirmed_at,
      });
    }

    if (action === 'confirm') {
      // Allow only current ± 1 to prevent accidental skip
      const allowedMin = Math.max(1, t.current_aligner_number - 1);
      const allowedMax = t.current_aligner_number + 1;
      if (tok.aligner_number < allowedMin || tok.aligner_number > allowedMax) {
        return json({ error: 'Out of range — please contact your doctor.' }, 409);
      }
      const onDate = (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) ? date : new Date().toISOString().slice(0, 10);

      // Optional selfie/proof photo upload
      let photoUrl: string | null = null;
      if (typeof photo_base64 === 'string' && photo_base64.length > 100) {
        try {
          const mime = (typeof photo_mime === 'string' && photo_mime.startsWith('image/')) ? photo_mime : 'image/jpeg';
          const ext = mime === 'image/png' ? 'png' : 'jpg';
          const cleaned = photo_base64.replace(/^data:[^;]+;base64,/, '');
          const bytes = Uint8Array.from(atob(cleaned), c => c.charCodeAt(0));
          const path = `${t.patient_id}/aligner-${t.id}-${tok.aligner_number}-${Date.now()}.${ext}`;
          const { error: upErr } = await admin.storage.from('patient-portal-photos').upload(path, bytes, { contentType: mime, upsert: false });
          if (!upErr) {
            const { data: pub } = admin.storage.from('patient-portal-photos').getPublicUrl(path);
            photoUrl = pub.publicUrl;
          }
        } catch (e) { console.warn('photo upload failed', e); }
      }

      const { error: rpcErr } = await admin.rpc('reschedule_aligner_series', {
        _treatment_id: t.id, _confirmed_aligner: tok.aligner_number, _confirmed_on: onDate,
      });
      if (rpcErr) return json({ error: rpcErr.message }, 500);

      if (photoUrl) {
        try {
          await admin.from('aligner_changes')
            .update({ notes: `Confirmed by patient with photo: ${photoUrl}` })
            .eq('treatment_id', t.id).eq('aligner_number', tok.aligner_number);
        } catch (e) { console.warn('photo annotate failed', e); }
      }

      await admin.from('aligner_confirm_tokens').update({ used_at: new Date().toISOString() }).eq('token', token);
      return json({ ok: true, photo_url: photoUrl });
    }

    return json({ error: 'Unknown action' }, 400);
  } catch (e) {
    return json({ error: String((e as any)?.message ?? e) }, 500);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}
