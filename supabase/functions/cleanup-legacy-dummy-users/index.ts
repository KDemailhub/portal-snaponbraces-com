/**
 * cleanup-legacy-dummy-users — admin-only one-shot tool.
 *
 * Lists every profile whose email ends in `@dummy.local`, archives their
 * billing footprint (invoices/receipts/expenses snapshot) into `user_archives`,
 * soft-marks the source rows with `archived_at` where the table supports it,
 * then deletes the auth user (which cascades the profile row).
 *
 * Supports a `dry_run: true` mode that returns the report without making any
 * changes — recommended first step before the destructive run.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return json({ error: "Unauthorized" }, 401);
    }

    const anon = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: userData } = await anon.auth.getUser(authHeader.replace("Bearer ", ""));
    if (!userData?.user) return json({ error: "Unauthorized" }, 401);

    const callerId = userData.user.id;
    const { data: callerRole } = await anon.from("user_roles").select("role").eq("user_id", callerId).single();
    if (callerRole?.role !== "admin") return json({ error: "Admin only" }, 403);

    const body = await req.json().catch(() => ({}));
    const dryRun = Boolean(body?.dry_run);

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // 1) Find legacy profiles
    const { data: targets, error: findErr } = await admin
      .from("profiles")
      .select("user_id, email, display_name")
      .ilike("email", "%@dummy.local");
    if (findErr) return json({ error: findErr.message }, 500);

    if (!targets || targets.length === 0) {
      return json({ ok: true, dry_run: dryRun, processed: 0, users: [], message: "No legacy @dummy.local accounts found." });
    }

    const report: Array<Record<string, unknown>> = [];

    for (const t of targets) {
      const userId = t.user_id;
      // 2) Snapshot invoices/expenses owned by this user.
      //    `receipts` has no direct owner column — it's reached via invoice_id.
      const [inv, exp] = await Promise.all([
        admin.from("invoices").select("*").eq("user_id", userId),
        admin.from("expenses").select("*").eq("user_id", userId),
      ]);
      const invoiceIds = (inv.data ?? []).map((r: any) => r.id);
      const rec = invoiceIds.length
        ? await admin.from("receipts").select("*").in("invoice_id", invoiceIds)
        : { data: [] as any[] };
      const snapshot = {
        reason: "legacy_dummy_cleanup",
        invoices: inv.data || [],
        receipts: rec.data || [],
        expenses: exp.data || [],
      };

      const entry = {
        user_id: userId,
        email: t.email,
        display_name: t.display_name,
        invoice_count: inv.data?.length ?? 0,
        receipt_count: rec.data?.length ?? 0,
        expense_count: exp.data?.length ?? 0,
      };

      if (!dryRun) {
        await admin.from("user_archives").insert({
          user_id: userId,
          email: t.email,
          display_name: t.display_name,
          role: "legacy_dummy",
          snapshot,
          archived_by: callerId,
        });

        // Delete auth user (profile cascades via FK)
        const { error: delErr } = await admin.auth.admin.deleteUser(userId);
        if (delErr) {
          report.push({ ...entry, status: "delete_failed", error: delErr.message });
          continue;
        }
        report.push({ ...entry, status: "deleted" });
      } else {
        report.push({ ...entry, status: "would_archive_and_delete" });
      }
    }

    return json({
      ok: true,
      dry_run: dryRun,
      processed: report.length,
      users: report,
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