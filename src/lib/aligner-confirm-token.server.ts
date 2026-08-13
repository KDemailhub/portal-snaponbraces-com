/**
 * aligner-confirm-token — public. Two actions:
 *   inspect: validate token + return display info
 *   confirm: consume token + call reschedule_aligner_series
 *
 * No login required — token is the auth boundary, expires in 30 days.
 */
import { z } from 'zod';
import { assertUpload } from '@/lib/upload-limits';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { guardPublicToken } from '@/lib/rate-limit.server';

const BodySchema = z.object({
  action: z.enum(['inspect', 'confirm']).optional(),
  token: z.string().min(1),
  date: z.string().optional().nullable(),
  photo_base64: z.string().optional().nullable(),
  photo_mime: z.string().optional().nullable(),
});

export function validateAlignerConfirmToken(data: unknown) {
  return BodySchema.parse(data ?? {});
}

export async function handleAlignerConfirmToken(body: z.infer<typeof BodySchema>) {
  const { action, token, date, photo_base64, photo_mime } = body;
  const admin = supabaseAdmin;
  await guardPublicToken(admin, 'aligner-confirm', token, { ipLimit: 30, tokenLimit: 60 });

  const { data: tok } = await admin
    .from('aligner_confirm_tokens')
    .select('treatment_id, aligner_number, expires_at, used_at')
    .eq('token', token)
    .maybeSingle();
  if (!tok) throw new Error('Invalid or expired link');
  if (tok.used_at) throw new Error('This link has already been used');
  if (new Date(tok.expires_at).getTime() < Date.now()) throw new Error('Link expired');

  const { data: t } = await admin
    .from('aligner_treatments')
    .select('id, total_aligners, current_aligner_number, patient_id')
    .eq('id', tok.treatment_id)
    .maybeSingle();
  if (!t) throw new Error('Treatment not found');

  const { data: change } = await admin
    .from('aligner_changes')
    .select('due_date, confirmed_at')
    .eq('treatment_id', t.id)
    .eq('aligner_number', tok.aligner_number)
    .maybeSingle();
  const { data: patient } = await admin.from('patients').select('patient_name').eq('id', t.patient_id).maybeSingle();

  if (action === 'inspect') {
    return {
      aligner_number: tok.aligner_number,
      due_date: change?.due_date ?? null,
      total_aligners: t.total_aligners,
      current_aligner_number: t.current_aligner_number,
      patient_name: patient?.patient_name ?? 'Patient',
      already_confirmed: !!change?.confirmed_at,
    };
  }

  if (action === 'confirm') {
    const allowedMin = Math.max(1, t.current_aligner_number - 1);
    const allowedMax = t.current_aligner_number + 1;
    if (tok.aligner_number < allowedMin || tok.aligner_number > allowedMax) {
      throw new Error('Out of range — please contact your doctor.');
    }
    const onDate = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : new Date().toISOString().slice(0, 10);

    let photoUrl: string | null = null;
    if (typeof photo_base64 === 'string' && photo_base64.length > 100) {
      try {
        const mime = typeof photo_mime === 'string' && photo_mime.startsWith('image/') ? photo_mime : 'image/jpeg';
        const ext = mime === 'image/png' ? 'png' : 'jpg';
        const cleaned = photo_base64.replace(/^data:[^;]+;base64,/, '');
        const bytes = Uint8Array.from(atob(cleaned), (c) => c.charCodeAt(0));
        assertUpload('patient-portal-photos', { size: bytes.byteLength, type: mime });
        const path = `${t.patient_id}/aligner-${t.id}-${tok.aligner_number}-${Date.now()}.${ext}`;
        const { error: upErr } = await admin.storage.from('patient-portal-photos').upload(path, bytes, { contentType: mime, upsert: false });
        if (!upErr) {
          // Bucket is private — persist a bucket-qualified storage path; staff
          // readers resolve it into a short-lived signed URL.
          photoUrl = `patient-portal-photos/${path}`;
        }
      } catch (e) {
        console.warn('photo upload failed', e);
      }
    }

    const { error: rpcErr } = await admin.rpc('reschedule_aligner_series', {
      _treatment_id: t.id,
      _confirmed_aligner: tok.aligner_number,
      _confirmed_on: onDate,
    });
    if (rpcErr) throw new Error(rpcErr.message);

    if (photoUrl) {
      try {
        await admin
          .from('aligner_changes')
          .update({ notes: `Confirmed by patient with photo: ${photoUrl}` })
          .eq('treatment_id', t.id)
          .eq('aligner_number', tok.aligner_number);
      } catch (e) {
        console.warn('photo annotate failed', e);
      }
    }

    await admin.from('aligner_confirm_tokens').update({ used_at: new Date().toISOString() }).eq('token', token);
    return { ok: true, photo_url: photoUrl };
  }

  throw new Error('Unknown action');
}
