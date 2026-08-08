/**
 * asset-dedup-backfill — admin-only one-shot tool.
 *
 * Walks the `assets` table in chunks, ensuring every row carries a `sha:<hash>`
 * tag. When a duplicate hash is found, repoints all `asset_links` to the
 * canonical row (earliest created_at) and soft-deletes the duplicate.
 *
 * The frontend uploader (services/assets.ts) already writes `sha:<hash>` for
 * new uploads, so this function exists only to clean up legacy rows.
 *
 * Body:
 *   { dry_run?: boolean, limit?: number }
 *
 * Limit defaults to 500 rows per call; the UI can repeatedly invoke until
 * `processed < limit`.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

function extractPath(url: string | null): string | null {
  if (!url) return null;
  const m = url.match(/\/object\/(?:public|sign)\/case-files\/([^?]+)/i);
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);

    const anon = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: userData } = await anon.auth.getUser(authHeader.replace("Bearer ", ""));
    if (!userData?.user) return json({ error: "Unauthorized" }, 401);

    const { data: roleRow } = await anon.from("user_roles").select("role").eq("user_id", userData.user.id).single();
    if (roleRow?.role !== "admin") return json({ error: "Admin only" }, 403);

    const body = await req.json().catch(() => ({}));
    const dryRun = Boolean(body?.dry_run);
    const limit = Math.min(Math.max(Number(body?.limit) || 200, 1), 500);

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // 1) Pull rows missing a sha tag, oldest first
    const { data: rows, error: rowsErr } = await admin
      .from("assets")
      .select("id, file_url, file_type, tags, case_id, is_deleted, created_at")
      .eq("is_deleted", false)
      .order("created_at", { ascending: true })
      .limit(limit);
    if (rowsErr) return json({ error: rowsErr.message }, 500);

    let hashed = 0, deduped = 0, skipped = 0, failed = 0;
    const sample: Array<Record<string, unknown>> = [];

    for (const row of rows || []) {
      const tags: string[] = Array.isArray(row.tags) ? row.tags as string[] : [];
      let sha = tags.find(t => t.startsWith("sha:"))?.slice(4) || null;

      if (!sha) {
        const path = extractPath(row.file_url);
        if (!path) { skipped++; continue; }
        try {
          const dl = await admin.storage.from("case-files").download(path);
          if (dl.error || !dl.data) { failed++; continue; }
          const buf = new Uint8Array(await dl.data.arrayBuffer());
          sha = await sha256Hex(buf);
          hashed++;
          if (!dryRun) {
            const newTags = Array.from(new Set([...tags, `sha:${sha}`]));
            await admin.from("assets").update({ tags: newTags }).eq("id", row.id);
          }
        } catch {
          failed++;
          continue;
        }
      }

      // 2) Look for an earlier canonical row with same hash
      const { data: dupes } = await admin
        .from("assets")
        .select("id, created_at")
        .contains("tags", [`sha:${sha}`])
        .eq("is_deleted", false)
        .order("created_at", { ascending: true })
        .limit(2);

      if (dupes && dupes.length > 1 && dupes[0].id !== row.id) {
        // This row is a dupe → repoint links and soft-delete
        const canonicalId = dupes[0].id;
        if (!dryRun) {
          await admin.from("asset_links").update({ asset_id: canonicalId }).eq("asset_id", row.id);
          await admin.from("assets").update({ is_deleted: true }).eq("id", row.id);
        }
        deduped++;
        if (sample.length < 20) sample.push({ asset_id: row.id, canonical_id: canonicalId, sha });
      }
    }

    return json({
      ok: true,
      dry_run: dryRun,
      processed: rows?.length ?? 0,
      hashed,
      deduped,
      skipped,
      failed,
      sample,
      done: (rows?.length ?? 0) < limit,
    });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}