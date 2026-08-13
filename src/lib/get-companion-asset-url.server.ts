/**
 * get-companion-asset-url — mints a short-lived signed URL for a
 * patient_companion_records row. Anon-callable: caller must supply the
 * patient share token (proves they hold a valid companion link).
 */
import { z } from 'zod';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { guardPublicToken } from '@/lib/rate-limit.server';

const BodySchema = z.object({
  token: z.string().min(1),
  record_id: z.string().uuid(),
});

export function validateGetCompanionAssetUrl(data: unknown) {
  return BodySchema.parse(data ?? {});
}

const PUBLIC_PATH_RE = /\/object\/(?:public|sign)\/case-files\/([^?]+)/i;
function pathFromUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  if (!/^https?:\/\//i.test(u)) return u.replace(/^\/+/, '');
  const m = u.match(PUBLIC_PATH_RE);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

export async function handleGetCompanionAssetUrl(body: z.infer<typeof BodySchema>) {
  const { token, record_id } = body;
  const admin = supabaseAdmin;
  await guardPublicToken(admin, 'companion-asset', token, { ipLimit: 120, tokenLimit: 600 });

  const { data: patient } = await admin
    .from('patients')
    .select('id, share_token_revoked_at, share_token_expires_at')
    .eq('share_token', token)
    .maybeSingle();
  if (!patient) throw new Error('not_found');
  if (patient.share_token_revoked_at) throw new Error('revoked');
  if (patient.share_token_expires_at && new Date(patient.share_token_expires_at) <= new Date()) {
    throw new Error('expired');
  }

  const { data: rec } = await admin
    .from('patient_companion_records')
    .select('id, patient_id, file_url, storage_path, kind, mime_type, revoked_at')
    .eq('id', record_id)
    .maybeSingle();
  if (!rec || rec.patient_id !== patient.id || rec.revoked_at) throw new Error('not_found');

  const path = rec.storage_path || pathFromUrl(rec.file_url);
  if (!path) {
    if (rec.file_url && /[?&]token=/.test(rec.file_url)) {
      return { url: rec.file_url, kind: rec.kind, mime_type: rec.mime_type };
    }
    throw new Error('no_path');
  }
  const { data: signed, error: sErr } = await admin.storage.from('case-files').createSignedUrl(path, 3600);
  if (sErr || !signed?.signedUrl) throw new Error(sErr?.message || 'sign_failed');

  return { url: signed.signedUrl, kind: rec.kind, mime_type: rec.mime_type };
}
