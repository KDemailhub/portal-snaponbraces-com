// Mints a short-lived signed URL for a patient_companion_records row.
// Anon-callable: caller must supply the patient share token (proves they
// hold a valid companion link). We validate token-active + record belongs
// to that patient before signing.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const PUBLIC_PATH_RE = /\/object\/(?:public|sign)\/case-files\/([^?]+)/i;
function pathFromUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  if (!/^https?:\/\//i.test(u)) return u.replace(/^\/+/, "");
  const m = u.match(PUBLIC_PATH_RE);
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { token, record_id } = await req.json().catch(() => ({}));
    if (!token || !record_id) {
      return new Response(JSON.stringify({ error: "token and record_id required" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const { data: patient } = await supabase
      .from("patients")
      .select("id, share_token_revoked_at, share_token_expires_at")
      .eq("share_token", token).maybeSingle();
    if (!patient) return new Response(JSON.stringify({ error: "not_found" }), { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    if (patient.share_token_revoked_at) return new Response(JSON.stringify({ error: "revoked" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    if (patient.share_token_expires_at && new Date(patient.share_token_expires_at) <= new Date())
      return new Response(JSON.stringify({ error: "expired" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const { data: rec } = await supabase
      .from("patient_companion_records")
      .select("id, patient_id, file_url, storage_path, kind, mime_type, revoked_at")
      .eq("id", record_id).maybeSingle();
    if (!rec || rec.patient_id !== patient.id || rec.revoked_at) {
      return new Response(JSON.stringify({ error: "not_found" }), { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const path = rec.storage_path || pathFromUrl(rec.file_url);
    if (!path) {
      // Already-signed URL? pass through.
      if (rec.file_url && /[?&]token=/.test(rec.file_url)) {
        return new Response(JSON.stringify({ url: rec.file_url, kind: rec.kind, mime_type: rec.mime_type }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ error: "no_path" }), { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const { data: signed, error: sErr } = await supabase.storage.from("case-files").createSignedUrl(path, 3600);
    if (sErr || !signed?.signedUrl) {
      return new Response(JSON.stringify({ error: sErr?.message || "sign_failed" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify({ url: signed.signedUrl, kind: rec.kind, mime_type: rec.mime_type }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: String(e?.message || e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});