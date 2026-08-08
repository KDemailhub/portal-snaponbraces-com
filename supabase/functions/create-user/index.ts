import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { z } from "https://esm.sh/zod@3.23.8";
import { checkRateLimit, rateLimitResponse } from "../_shared/rate-limit.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const VALID_ROLES = ['admin', 'user', 'lab', 'clinic', 'doctor', 'customer_agent', 'coordinator', 'accounts', 'sales', 'production', 'dispatch', 'designer', 'receptionist', 'patient'];

const BodySchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  display_name: z.string().optional(),
  password_hint: z.string().nullable().optional(),
  role: z.string().optional().default('user'),
  assignments: z.array(
    z.object({
      type: z.string(),
      value: z.string(),
      expires_at: z.string().nullable().optional(),
      is_primary: z.boolean().optional(),
    })
  ).optional(),
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Verify caller is admin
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

    // Check caller is admin
    const { data: callerRole } = await anonClient
      .from("user_roles")
      .select("role")
      .eq("user_id", callerId)
      .single();

    if (!callerRole || callerRole.role !== "admin") {
      return new Response(JSON.stringify({ error: "Only admins can create users" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Rate limit: max 10 user creations per admin per minute.
    const adminLimiter = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const rl = await checkRateLimit(adminLimiter, callerId, 'create-user', 10, 60);
    if (!rl.ok) return rateLimitResponse(rl, corsHeaders);

    const parsed = BodySchema.safeParse(await req.json());
    if (!parsed.success) {
      return new Response(
        JSON.stringify({ error: parsed.error.flatten().fieldErrors }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { email, password, display_name, password_hint, role, assignments } = parsed.data;

    // Validate role
    const effectiveRole = VALID_ROLES.includes(role!) ? role! : 'user';

    // Use service role to create the user
    const adminClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const { data: newUser, error: createErr } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: display_name || email },
    });

    if (createErr || !newUser.user) {
      return new Response(
        JSON.stringify({ error: createErr?.message || "Failed to create user" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const userId = newUser.user.id;

    // Insert role with the selected role
    await adminClient.from("user_roles").insert({ user_id: userId, role: effectiveRole });

    // Upsert profile to ensure it exists (trigger may also create it, but this is a safety net)
    await adminClient.from("profiles").upsert({
      user_id: userId,
      display_name: display_name || email,
      email: email,
      password_hint: password_hint || null,
    }, { onConflict: 'user_id' });

    // Insert assignments
    if (assignments && assignments.length > 0) {
      const rows = assignments.map((a) => ({
        user_id: userId,
        assignment_type: a.type,
        assignment_value: a.value,
        assigned_by: callerId,
        expires_at: a.expires_at || null,
        is_primary: a.is_primary || false,
      }));
      await adminClient.from("user_assignments").insert(rows);
    }

    // Notify the new user (welcome) + admins (role assigned)
    try {
      await adminClient.functions.invoke('send-transactional-email', {
        body: {
          templateName: 'welcome-user',
          recipientEmail: email,
          idempotencyKey: `welcome-${userId}`,
          templateData: { display_name: display_name || email, email },
        },
      });
      // In-app notification to new user
      await adminClient.from('notifications').insert({
        user_id: userId,
        title: 'Welcome to Snapon Braces Portal',
        body: `Your account was created with role: ${effectiveRole}. Sign in to get started.`,
        link: '/',
        is_read: false,
      });
      // In-app notification to all admins
      const { data: admins } = await adminClient.from('user_roles').select('user_id').eq('role', 'admin');
      for (const a of (admins || [])) {
        if (a.user_id === userId) continue;
        await adminClient.from('notifications').insert({
          user_id: a.user_id,
          title: 'New user created',
          body: `${display_name || email} was added as ${effectiveRole}.`,
          link: '/admin/team',
          is_read: false,
        });
      }
    } catch (_e) { /* notifications are best-effort */ }

    return new Response(
      JSON.stringify({ success: true, user_id: userId, role: effectiveRole }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err.message || "Internal error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
