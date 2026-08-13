/**
 * portal-photo-upload — anonymous patients can no longer write to the
 * `patient-portal-photos` bucket directly (it is private, and the anon INSERT
 * policy was removed). They post the image here instead: the share token is
 * verified server-side, the payload is size/type checked and rate limited,
 * then the bytes are stored with the service role.
 *
 * Returns a bucket-qualified storage path (never a public URL) so every reader
 * goes through a signed URL.
 */
import { z } from 'zod';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { checkRateLimit } from '@/lib/rate-limit.server';
import { bucketPolicy, assertUpload } from '@/lib/upload-limits';

const BUCKET = 'patient-portal-photos';
// Single source of truth for size/type — same table the staff UI enforces.
const MAX_BYTES = bucketPolicy(BUCKET).maxBytes;

const BodySchema = z.object({
  token: z.string().min(1),
  file_base64: z.string().min(100),
  mime: z.string().min(3),
  original_name: z.string().max(200).optional(),
});

export function validatePortalPhotoUpload(data: unknown) {
  return BodySchema.parse(data ?? {});
}

export async function handlePortalPhotoUpload(body: z.infer<typeof BodySchema>) {
  const admin = supabaseAdmin;
  const { token, file_base64, mime } = body;
  const patient = await resolvePatientByToken(token);

  // 20 uploads per patient link per 10 minutes.
  const rl = await checkRateLimit(admin, patient.id, 'portal-photo-upload', 20, 600);
  if (!rl.ok) throw new Error('rate_limited');

  const type = mime.toLowerCase().split(';')[0].trim();
  assertUpload(BUCKET, { size: 0, type });

  const cleaned = file_base64.replace(/^data:[^;]+;base64,/, '');
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(cleaned), (c) => c.charCodeAt(0));
  } catch {
    throw new Error('bad_payload');
  }
  if (bytes.byteLength > MAX_BYTES) throw new Error('too_large');

  const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : type === 'image/heic' ? 'heic' : 'jpg';
  const path = `${patient.id}/${Date.now()}-${crypto.randomUUID()}.${ext}`;
  const { error: upErr } = await admin.storage.from(BUCKET).upload(path, bytes, {
    contentType: type,
    upsert: false,
  });
  if (upErr) throw new Error(upErr.message);

  return { path: `${BUCKET}/${path}` };
}

async function resolvePatientByToken(token: string) {
  const { data: patient } = await supabaseAdmin
    .from('patients')
    .select('id, share_token_revoked_at, share_token_expires_at')
    .eq('share_token', token)
    .maybeSingle();
  if (!patient) throw new Error('not_found');
  if (patient.share_token_revoked_at) throw new Error('revoked');
  if (patient.share_token_expires_at && new Date(patient.share_token_expires_at) <= new Date()) {
    throw new Error('expired');
  }
  return patient;
}

const SignSchema = z.object({
  token: z.string().min(1),
  paths: z.array(z.string().min(1)).max(24),
});

export function validatePortalSignPaths(data: unknown) {
  return SignSchema.parse(data ?? {});
}

const OBJECT_URL_RE = /\/object\/(?:public|sign)\/([^/]+)\/([^?]+)/i;

/**
 * Signs patient-owned media for the anonymous companion view. A path is only
 * signed when it lives under the token holder's own patient folder, so one
 * link can never read another patient's files.
 */
export async function handlePortalSignPaths(body: z.infer<typeof SignSchema>) {
  const patient = await resolvePatientByToken(body.token);
  const out: Record<string, string> = {};

  for (const raw of body.paths) {
    let bucket = BUCKET;
    let path = raw;
    if (/^https?:\/\//i.test(raw)) {
      const m = raw.match(OBJECT_URL_RE);
      if (!m) continue;
      bucket = m[1];
      try { path = decodeURIComponent(m[2]); } catch { path = m[2]; }
    } else {
      path = raw.replace(/^\/+/, '');
      const known = ['patient-portal-photos', 'case-files'].find((b) => path.startsWith(`${b}/`));
      if (known) { bucket = known; path = path.slice(known.length + 1); }
    }
    if (!path.startsWith(`${patient.id}/`)) continue;
    const { data: signed } = await supabaseAdmin.storage.from(bucket).createSignedUrl(path, 900);
    if (signed?.signedUrl) out[raw] = signed.signedUrl;
  }

  return { urls: out };
}