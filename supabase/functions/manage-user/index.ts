import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { z } from "https://esm.sh/zod@3.23.8";
import { checkRateLimit, rateLimitResponse } from "../_shared/rate-limit.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const VALID_ROLES = ['admin', 'user', 'lab', 'clinic', 'doctor', 'customer_agent', 'coordinator', 'accounts', 'sales', 'production', 'dispatch', 'designer'];

const BodySchema = z.object({
  action: z.enum(["update_user", "change_password", "delete_user", "change_role"]),
  user_id: z.string().uuid(),
  display_name: z.string().optional(),
  password_hint: z.string().nullable().optional(),
  new_password: z.string().min(6).optional(),
  new_role: z.string().optional(),
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const token = authHeader.replace("Bearer ", "");

    const anonClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } }
    );

    const { data: userData, error: authError } = await anonClient.auth.getUser(token);
    if (authError || !userData?.user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const callerId = userData.user.id;

    const { data: callerRole } = await anonClient
      .from("user_roles")
      .select("role")
      .eq("user_id", callerId)
      .single();

    if (!callerRole || callerRole.role !== "admin") {
      return new Response(JSON.stringify({ error: "Only admins can manage users" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Rate limit: max 30 user-management actions per admin per minute.
    const limiterClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const rl = await checkRateLimit(limiterClient, callerId, 'manage-user', 30, 60);
    if (!rl.ok) return rateLimitResponse(rl, corsHeaders);

    const parsed = BodySchema.safeParse(await req.json());
    if (!parsed.success) {
      return new Response(
        JSON.stringify({ error: parsed.error.flatten().fieldErrors }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { action, user_id, display_name, password_hint, new_password, new_role } = parsed.data;

    const adminClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    switch (action) {
      case "update_user": {
        if (display_name !== undefined) {
          await adminClient.from("profiles").update({ display_name }).eq("user_id", user_id);
          await adminClient.auth.admin.updateUserById(user_id, {
            user_metadata: { display_name },
          });
        }
        if (password_hint !== undefined) {
          await adminClient.from("profiles").update({ password_hint }).eq("user_id", user_id);
        }
        return new Response(JSON.stringify({ success: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      case "change_password": {
        if (!new_password) {
          return new Response(JSON.stringify({ error: "new_password required" }), {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        const { error: pwErr } = await adminClient.auth.admin.updateUserById(user_id, {
          password: new_password,
        });
        if (pwErr) {
          return new Response(JSON.stringify({ error: pwErr.message }), {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        if (password_hint !== undefined) {
          await adminClient.from("profiles").update({ password_hint }).eq("user_id", user_id);
        }
        return new Response(JSON.stringify({ success: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      case "change_role": {
        if (!new_role || !VALID_ROLES.includes(new_role)) {
          return new Response(JSON.stringify({ error: "Invalid role" }), {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        // Update existing role record
        const { error: roleErr } = await adminClient
          .from("user_roles")
          .update({ role: new_role })
          .eq("user_id", user_id);
        if (roleErr) {
          return new Response(JSON.stringify({ error: roleErr.message }), {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        // Notify user + admins of the role change (best-effort)
        try {
          const { data: target } = await adminClient.from('profiles').select('display_name, email').eq('user_id', user_id).maybeSingle();
          await adminClient.from('notifications').insert({
            user_id,
            title: 'Your role was updated',
            body: `Your role has been changed to ${new_role}.`,
            link: '/',
            is_read: false,
          });
          if (target?.email) {
            await adminClient.functions.invoke('send-transactional-email', {
              body: {
                templateName: 'welcome-user',
                recipientEmail: target.email,
                idempotencyKey: `role-${user_id}-${new_role}-${Date.now()}`,
                templateData: { display_name: target.display_name || target.email, email: target.email },
              },
            });
          }
          const { data: admins } = await adminClient.from('user_roles').select('user_id').eq('role', 'admin');
          for (const a of (admins || [])) {
            if (a.user_id === user_id) continue;
            await adminClient.from('notifications').insert({
              user_id: a.user_id,
              title: 'User role changed',
              body: `${target?.display_name || target?.email || user_id} is now ${new_role}.`,
              link: '/admin/team',
              is_read: false,
            });
          }
        } catch (_e) { /* best-effort */ }

        return new Response(JSON.stringify({ success: true, role: new_role }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      case "delete_user": {
        if (user_id === callerId) {
          return new Response(JSON.stringify({ error: "Cannot delete yourself" }), {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        // Reassign records that have NOT NULL FKs to auth.users so the delete
        // doesn't fail with FK violations (e.g. imported invoices/receipts).
        // Ownership is transferred to the admin performing the delete.
        const reassignTables: Array<{ table: string; col: string }> = [
          { table: "invoices", col: "user_id" },
          { table: "receipts", col: "user_id" },
          { table: "expenses", col: "user_id" },
        ];
        for (const { table, col } of reassignTables) {
          await adminClient.from(table).update({ [col]: callerId }).eq(col, user_id);
        }
        // Delete assignments, role, profile, then auth user
        await adminClient.from("user_assignments").delete().eq("user_id", user_id);
        await adminClient.from("user_roles").delete().eq("user_id", user_id);
        await adminClient.from("profiles").delete().eq("user_id", user_id);
        const { error: delErr } = await adminClient.auth.admin.deleteUser(user_id);
        if (delErr) {
          return new Response(JSON.stringify({ error: delErr.message }), {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ success: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      default:
        return new Response(JSON.stringify({ error: "Unknown action" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
    }
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err.message || "Internal error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
