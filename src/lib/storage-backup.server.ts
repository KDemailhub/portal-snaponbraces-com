/**
 * storage-backup.server — builds a manifest of EVERY object in EVERY storage
 * bucket, with a signed URL per object so the browser can fetch the binaries
 * directly from storage. File bytes never pass through this server function:
 * it returns metadata + URLs only, so response size is O(objects), not O(bytes).
 *
 * SHA-256 is deliberately NOT computed here — hashing requires reading the
 * bytes, and the whole point is that the bytes go straight to the operator's
 * disk. The browser hashes each file as it downloads it and writes the digests
 * into the manifest it saves alongside the files.
 */
import { supabaseAdmin } from '@/integrations/supabase/client.server';

export interface StorageManifestEntry {
  bucket: string;
  path: string;
  size: number;
  mime: string | null;
  updated_at: string | null;
  /** Table + row id that references this object, when we can resolve one. */
  ref_table: string | null;
  ref_id: string | null;
  ref_name: string | null;
  url: string | null;
  error?: string;
}

export interface StorageManifest {
  generated_at: string;
  ttl_seconds: number;
  expires_at: string;
  buckets: Array<{ bucket: string; public: boolean; objects: number; bytes: number }>;
  entries: StorageManifestEntry[];
  total_objects: number;
  total_bytes: number;
  unreferenced: number;
  server_ms: number;
}

const TTL_SECONDS = 6 * 60 * 60; // 6h — long enough to fetch a multi-GB set.

async function listBucket(bucket: string): Promise<Array<{ path: string; size: number; mime: string | null; updated_at: string | null }>> {
  const out: Array<{ path: string; size: number; mime: string | null; updated_at: string | null }> = [];
  const queue: string[] = [''];
  while (queue.length) {
    const prefix = queue.shift()!;
    let offset = 0;
    // Storage list() is paged; walk until a short page comes back.
    for (;;) {
      const { data, error } = await supabaseAdmin.storage.from(bucket).list(prefix, {
        limit: 1000,
        offset,
        sortBy: { column: 'name', order: 'asc' },
      });
      if (error) throw new Error(`${bucket}: ${error.message}`);
      const page = data ?? [];
      for (const item of page) {
        const full = prefix ? `${prefix}/${item.name}` : item.name;
        // Folders come back with a null id and no metadata.
        if (!item.id) queue.push(full);
        else {
          out.push({
            path: full,
            size: Number((item.metadata as any)?.size ?? 0),
            mime: ((item.metadata as any)?.mimetype ?? null) as string | null,
            updated_at: item.updated_at ?? null,
          });
        }
      }
      if (page.length < 1000) break;
      offset += page.length;
    }
  }
  return out;
}

function normalisePath(u: string | null | undefined, bucket: string): string | null {
  if (!u) return null;
  if (!/^https?:\/\//i.test(u)) return u.replace(/^\/+/, '');
  const m = u.match(new RegExp(`/object/(?:public|sign)/${bucket}/([^?]+)`, 'i'));
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}

/** path -> {table,id,name} for the rows we know point into storage. */
async function buildReferenceIndex(): Promise<Map<string, { table: string; id: string; name: string | null }>> {
  const index = new Map<string, { table: string; id: string; name: string | null }>();
  const add = (raw: string | null | undefined, bucket: string, table: string, id: string, name: string | null) => {
    const p = normalisePath(raw, bucket);
    if (p && !index.has(p)) index.set(p, { table, id, name });
  };

  const { data: assets } = await supabaseAdmin
    .from('assets')
    .select('id, file_url, original_name')
    .limit(20000);
  for (const a of assets ?? []) add((a as any).file_url, 'case-files', 'assets', (a as any).id, (a as any).original_name ?? null);

  const { data: companion } = await supabaseAdmin
    .from('patient_companion_records')
    .select('id, file_url, storage_path, title')
    .limit(20000);
  for (const r of companion ?? []) {
    add((r as any).storage_path ?? (r as any).file_url, 'case-files', 'patient_companion_records', (r as any).id, (r as any).title ?? null);
  }

  const { data: sections } = await supabaseAdmin
    .from('plan_sections')
    .select('id, file_url, caption')
    .limit(20000);
  for (const s of sections ?? []) add((s as any).file_url, 'case-files', 'plan_sections', (s as any).id, (s as any).caption ?? null);

  return index;
}

export async function handleStorageManifest(_data: unknown, context: { userId: string; claims: any }) {
  const started = Date.now();
  const admin = supabaseAdmin;
  const { data: isAdmin } = await admin.rpc('has_role', { _user_id: context.userId, _role: 'admin' });
  if (!isAdmin) throw new Error('Forbidden — admin only');

  const { data: buckets, error: bErr } = await admin.storage.listBuckets();
  if (bErr) throw new Error(bErr.message);

  const refs = await buildReferenceIndex();
  const entries: StorageManifestEntry[] = [];
  const summary: StorageManifest['buckets'] = [];

  for (const b of buckets ?? []) {
    const objects = await listBucket(b.id);
    // Sign in chunks so one bad path cannot fail the whole bucket.
    const signed = new Map<string, string>();
    for (let i = 0; i < objects.length; i += 100) {
      const chunk = objects.slice(i, i + 100).map(o => o.path);
      const { data, error } = await admin.storage.from(b.id).createSignedUrls(chunk, TTL_SECONDS);
      if (error) continue;
      for (const s of data ?? []) if (s.path && s.signedUrl) signed.set(s.path, s.signedUrl);
    }
    for (const o of objects) {
      const ref = refs.get(o.path) ?? null;
      entries.push({
        bucket: b.id,
        path: o.path,
        size: o.size,
        mime: o.mime,
        updated_at: o.updated_at,
        ref_table: ref?.table ?? null,
        ref_id: ref?.id ?? null,
        ref_name: ref?.name ?? null,
        url: signed.get(o.path) ?? null,
        ...(signed.has(o.path) ? {} : { error: 'could not be signed' }),
      });
    }
    summary.push({
      bucket: b.id,
      public: !!b.public,
      objects: objects.length,
      bytes: objects.reduce((s, o) => s + o.size, 0),
    });
  }

  const total_bytes = entries.reduce((s, e) => s + e.size, 0);
  const manifest: StorageManifest = {
    generated_at: new Date().toISOString(),
    ttl_seconds: TTL_SECONDS,
    expires_at: new Date(Date.now() + TTL_SECONDS * 1000).toISOString(),
    buckets: summary,
    entries,
    total_objects: entries.length,
    total_bytes,
    unreferenced: entries.filter(e => !e.ref_table).length,
    server_ms: Date.now() - started,
  };

  await admin.from('audit_logs').insert({
    action: 'storage_backup_manifest',
    target_type: 'storage',
    target_id: 'all_buckets',
    target_name: `${entries.length} objects`,
    user_id: context.userId,
    user_name: (context.claims as any)?.email ?? 'admin',
    details: `objects=${entries.length} bytes=${total_bytes} ttl=${TTL_SECONDS}s`,
    severity: 'critical',
  } as never);

  return manifest;
}