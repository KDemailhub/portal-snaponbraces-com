/**
 * get-tool-asset — auth required.
 * Returns a short-lived signed URL for a tool asset, after re-checking the same
 * access rule encoded in the public.tools RLS policy (via the caller's RLS-scoped client).
 */
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/integrations/supabase/client.server';

const BodySchema = z.object({
  toolId: z.string().uuid(),
  subPath: z.string().optional().nullable(),
  ttl: z.number().optional().nullable(),
});

export function validateGetToolAsset(data: unknown) {
  return BodySchema.parse(data ?? {});
}

export async function handleGetToolAsset(
  body: z.infer<typeof BodySchema>,
  userClient: SupabaseClient,
) {
  const toolId = body.toolId;
  const subPath: string = typeof body.subPath === 'string' ? body.subPath : '';
  const ttl: number = Math.min(Math.max(Number(body.ttl) || 300, 60), 3600);

  const { data: tool, error: tErr } = await userClient
    .from('tools')
    .select('id, storage_path, entry_file, kind')
    .eq('id', toolId)
    .maybeSingle();
  if (tErr || !tool) throw new Error('Forbidden');

  const safeSub = subPath.replace(/^\/+/, '').replace(/\.\./g, '');
  const fullPath = safeSub
    ? `${tool.storage_path.replace(/\/+$/, '')}/${safeSub}`
    : tool.kind === 'app'
      ? `${tool.storage_path.replace(/\/+$/, '')}/${tool.entry_file || 'index.html'}`
      : tool.storage_path;

  const { data, error } = await supabaseAdmin.storage.from('tools').createSignedUrl(fullPath, ttl);
  if (error || !data?.signedUrl) throw new Error(error?.message || 'Not found');

  return { url: data.signedUrl, expiresIn: ttl, kind: tool.kind, entry_file: tool.entry_file };
}
