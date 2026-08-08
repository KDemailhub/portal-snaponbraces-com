// Returns a short-lived signed URL for a tool asset, after re-checking the same
// access rule encoded in the public.tools RLS policy.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
    const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
    const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const admin = createClient(SUPABASE_URL, SERVICE_KEY);

    const body = await req.json().catch(() => ({}));
    const toolId: string | undefined = body?.toolId;
    const subPath: string = typeof body?.subPath === 'string' ? body.subPath : '';
    const ttl: number = Math.min(Math.max(Number(body?.ttl) || 300, 60), 3600);
    if (!toolId) {
      return new Response(JSON.stringify({ error: 'toolId required' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // RLS-checked read — if user isn't allowed, returns nothing.
    const { data: tool, error: tErr } = await userClient
      .from('tools')
      .select('id, storage_path, entry_file, kind')
      .eq('id', toolId)
      .maybeSingle();
    if (tErr || !tool) {
      return new Response(JSON.stringify({ error: 'Forbidden' }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Resolve target path inside the tools bucket
    const safeSub = subPath.replace(/^\/+/, '').replace(/\.\./g, '');
    const fullPath = safeSub
      ? `${tool.storage_path.replace(/\/+$/, '')}/${safeSub}`
      : (tool.kind === 'app'
          ? `${tool.storage_path.replace(/\/+$/, '')}/${tool.entry_file || 'index.html'}`
          : tool.storage_path);

    const { data, error } = await admin.storage.from('tools').createSignedUrl(fullPath, ttl);
    if (error || !data?.signedUrl) {
      return new Response(JSON.stringify({ error: error?.message || 'Not found' }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(
      JSON.stringify({ url: data.signedUrl, expiresIn: ttl, kind: tool.kind, entry_file: tool.entry_file }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  } catch (e: any) {
    return new Response(JSON.stringify({ error: String(e?.message || e) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
