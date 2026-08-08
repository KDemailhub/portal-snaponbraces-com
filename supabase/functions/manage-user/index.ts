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
  action: z.enum(["update_user", "change_password", "delete_user", "change_role", "restore_user", "purge_user"]),
  user_id: z.string().uuid().optional(),
  archive_id: z.string().uuid().optional(),
  display_name: z.string().optional(),
  password_hint: z.string().nullable().optional(),
  new_password: z.string().min(6).optional(),
  new_role: z.string().optional(),
  country: z.string().nullable().optional(),
  timezone: z.string().nullable().optional(),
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

    const { action, user_id, archive_id, display_name, password_hint, new_password, new_role, country, timezone } = parsed.data;
    if (action !== 'restore_user' && !user_id) {
      return new Response(JSON.stringify({ error: "user_id required" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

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
        if (country !== undefined) {
          await adminClient.from("profiles").update({ country }).eq("user_id", user_id);
        }
        if (timezone !== undefined && timezone) {
          await adminClient.from("profiles").update({ timezone }).eq("user_id", user_id);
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
        // Soft-delete: snapshot profile, role, assignments, then ban auth user so they cannot log in.
        const [{ data: profile }, { data: role }, { data: assignments }, { data: authUser }, { data: caller }] = await Promise.all([
          adminClient.from("profiles").select("*").eq("user_id", user_id!).maybeSingle(),
          adminClient.from("user_roles").select("*").eq("user_id", user_id!).maybeSingle(),
          adminClient.from("user_assignments").select("*").eq("user_id", user_id!),
          adminClient.auth.admin.getUserById(user_id!),
          adminClient.from("profiles").select("display_name").eq("user_id", callerId).maybeSingle(),
        ]);
        await adminClient.from("user_archives").insert({
          user_id,
          email: authUser?.user?.email ?? null,
          display_name: profile?.display_name ?? null,
          role: role?.role ?? null,
          password_hint: profile?.password_hint ?? null,
          snapshot: { profile, role, assignments, user_metadata: authUser?.user?.user_metadata ?? {} },
          archived_by: callerId,
          archived_by_name: caller?.display_name ?? null,
        });
        // Remove live records (they are preserved in the snapshot)
        await adminClient.from("user_assignments").delete().eq("user_id", user_id!);
        await adminClient.from("user_roles").delete().eq("user_id", user_id!);
        await adminClient.from("profiles").delete().eq("user_id", user_id!);
        // Ban the auth user (100 years) so they cannot sign in but the auth row is preserved.
        const { error: banErr } = await adminClient.auth.admin.updateUserById(user_id!, {
          ban_duration: `${100 * 365 * 24}h`,
        } as any);
        if (banErr) {
          return new Response(JSON.stringify({ error: banErr.message }), {
            status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ success: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      case "restore_user": {
        if (!archive_id) {
          return new Response(JSON.stringify({ error: "archive_id required" }), {
            status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        const { data: arch, error: archErr } = await adminClient
          .from("user_archives").select("*").eq("id", archive_id).is("restored_at", null).maybeSingle();
        if (archErr || !arch) {
          return new Response(JSON.stringify({ error: "Archive not found" }), {
            status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        const snap = arch.snapshot || {};
        const uid = arch.user_id;
        // Unban auth user
        await adminClient.auth.admin.updateUserById(uid, { ban_duration: "none" } as any);
        // Restore profile
        if (snap.profile) {
          await adminClient.from("profiles").upsert({ ...snap.profile });
        } else {
          await adminClient.from("profiles").upsert({ user_id: uid, display_name: arch.display_name, password_hint: arch.password_hint });
        }
        // Restore role
        if (snap.role) {
          await adminClient.from("user_roles").upsert({ ...snap.role });
        } else if (arch.role) {
          await adminClient.from("user_roles").insert({ user_id: uid, role: arch.role });
        }
        // Restore assignments
        if (Array.isArray(snap.assignments) && snap.assignments.length) {
          await adminClient.from("user_assignments").upsert(snap.assignments);
        }
        await adminClient.from("user_archives").update({
          restored_at: new Date().toISOString(),
          restored_by: callerId,
        }).eq("id", archive_id);
        return new Response(JSON.stringify({ success: true, user_id: uid }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      case "purge_user": {
        if (!archive_id) {
          return new Response(JSON.stringify({ error: "archive_id required" }), {
            status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        const { data: arch } = await adminClient
          .from("user_archives").select("user_id").eq("id", archive_id).maybeSingle();
        if (arch?.user_id) {
          await adminClient.auth.admin.deleteUser(arch.user_id);
        }
        await adminClient.from("user_archives").delete().eq("id", archive_id);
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
