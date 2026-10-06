import { z } from 'zod';
import { supabaseAdmin } from '@/integrations/supabase/client.server';

function extractPath(url: string | null): string | null {
  if (!url) return null;
  const m = url.match(/\/object\/(?:public|sign)\/case-files\/([^?]+)/i);
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer as ArrayBuffer);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

const BodySchema = z.object({
  dry_run: z.boolean().optional().default(false),
  limit: z.number().optional(),
});

export type AssetDedupBackfillInput = z.infer<typeof BodySchema>;

export function validateAssetDedupBackfill(data: unknown): AssetDedupBackfillInput {
  const parsed = BodySchema.safeParse(data ?? {});
  if (!parsed.success) throw new Error(JSON.stringify(parsed.error.flatten().fieldErrors));
  return parsed.data;
}

export async function handleAssetDedupBackfill(data: AssetDedupBackfillInput, context: { userId: string }) {
  const admin = supabaseAdmin;

  const { data: roleRow, error: roleLookupError } = await admin.from('user_roles')
    .select('role').eq('user_id', context.userId).eq('role', 'admin').limit(1).maybeSingle();
  if (roleLookupError || roleRow?.role !== 'admin') throw new Error('Admin only');

  const dryRun = Boolean(data?.dry_run);
  const limit = Math.min(Math.max(Number(data?.limit) || 200, 1), 500);

  const { data: rows, error: rowsErr } = await admin
    .from('assets')
    .select('id, file_url, file_type, tags, case_id, is_deleted, created_at')
    .eq('is_deleted', false)
    .order('created_at', { ascending: true })
    .limit(limit);
  if (rowsErr) throw new Error(rowsErr.message);

  let hashed = 0, deduped = 0, skipped = 0, failed = 0;
  const sample: Array<Record<string, unknown>> = [];

  for (const row of rows || []) {
    const tags: string[] = Array.isArray(row.tags) ? row.tags as string[] : [];
    let sha = tags.find(t => t.startsWith('sha:'))?.slice(4) || null;

    if (!sha) {
      const path = extractPath(row.file_url);
      if (!path) { skipped++; continue; }
      try {
        const dl = await admin.storage.from('case-files').download(path);
        if (dl.error || !dl.data) { failed++; continue; }
        const buf = new Uint8Array(await dl.data.arrayBuffer());
        sha = await sha256Hex(buf);
        hashed++;
        if (!dryRun) {
          const newTags = Array.from(new Set([...tags, `sha:${sha}`]));
          await admin.from('assets').update({ tags: newTags }).eq('id', row.id);
        }
      } catch {
        failed++;
        continue;
      }
    }

    const { data: dupes } = await admin
      .from('assets')
      .select('id, created_at')
      .contains('tags', [`sha:${sha}`])
      .eq('is_deleted', false)
      .order('created_at', { ascending: true })
      .limit(2);

    if (dupes && dupes.length > 1 && dupes[0].id !== row.id) {
      const canonicalId = dupes[0].id;
      if (!dryRun) {
        await admin.from('asset_links').update({ asset_id: canonicalId }).eq('asset_id', row.id);
        await admin.from('assets').update({ is_deleted: true }).eq('id', row.id);
      }
      deduped++;
      if (sample.length < 20) sample.push({ asset_id: row.id, canonical_id: canonicalId, sha });
    }
  }

  return {
    ok: true,
    dry_run: dryRun,
    processed: rows?.length ?? 0,
    hashed,
    deduped,
    skipped,
    failed,
    sample,
    done: (rows?.length ?? 0) < limit,
  };
}
