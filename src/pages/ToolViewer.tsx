/**
 * ToolViewer — opens a single tool by slug.
 * - document/image -> render in-page
 * - app -> sandboxed iframe with srcDoc + strict CSP, no allow-same-origin
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { ArrowLeft, ExternalLink, Loader2, Maximize2, Minimize2, X } from 'lucide-react';
import { logAction } from '@/lib/audit';
import { toast } from 'sonner';

interface ToolMeta {
  id: string; slug: string; title: string; kind: 'document'|'image'|'app'; entry_file: string | null;
}

// Remote styles/fonts/images are allowed so self-contained apps look like the
// original; network calls back out (connect-src) stay blocked, and external
// scripts/embeds are stripped below.
const SANDBOX_CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'self' data: blob:; img-src data: blob: https:; media-src data: blob: https:; style-src 'unsafe-inline' 'self' https:; font-src data: blob: https:; script-src 'unsafe-inline' 'self'; connect-src 'none'; frame-ancestors 'self'">`;

// Server-side strip would be ideal; this is the read-time defence-in-depth pass.
function sanitizeAppHtml(html: string): string {
  let out = html;
  // Strip external scripts (allow inline only)
  out = out.replace(/<script\b[^>]*\bsrc\s*=\s*["'][^"']*["'][^>]*>\s*<\/script>/gi, '');
  // Strip dangerous embeds
  out = out.replace(/<\s*(iframe|object|embed|frame|frameset)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  out = out.replace(/<\s*(iframe|object|embed|frame|frameset)\b[^>]*\/?>/gi, '');
  // Strip event handlers that load URLs (very loose; keep typical onclick handlers)
  out = out.replace(/\s+(formaction|ping)\s*=\s*"[^"]*"/gi, '');
  // Inject CSP at top of <head>
  if (/<head[^>]*>/i.test(out)) {
    out = out.replace(/<head([^>]*)>/i, `<head$1>${SANDBOX_CSP}`);
  } else {
    out = `<head>${SANDBOX_CSP}</head>` + out;
  }
  return out;
}

export default function ToolViewer() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const [meta, setMeta] = useState<ToolMeta | null>(null);
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [appHtml, setAppHtml] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!slug) return;
      setLoading(true); setErr(null);
      try {
        const { data, error } = await supabase
          .from('tools')
          .select('id, slug, title, kind, entry_file')
          .eq('slug', slug).maybeSingle();
        if (error) throw error;
        if (!data) throw new Error('Tool not found or not assigned to you.');
        if (cancelled) return;
        setMeta(data as ToolMeta);

        const { data: sign, error: sErr } = await supabase.functions.invoke('get-tool-asset', {
          body: { toolId: data.id, ttl: 600 },
        });
        if (sErr) throw sErr;
        if (cancelled) return;

        if (data.kind === 'app') {
          const res = await fetch((sign as any).url);
          const text = await res.text();
          setAppHtml(sanitizeAppHtml(text));
        } else {
          setSignedUrl((sign as any).url);
        }

        // record view + audit
        const uid = (await supabase.auth.getUser()).data.user?.id;
        if (uid) {
          await supabase.from('tool_views').upsert(
            { tool_id: data.id, user_id: uid, last_viewed_at: new Date().toISOString() },
            { onConflict: 'tool_id,user_id' }
          );
          await logAction({
            action: 'tool.open', target_type: 'tool', target_id: data.id, target_name: data.title,
            user_id: uid, user_name: 'user', details: `kind=${data.kind}`, severity: 'normal',
          });
        }
      } catch (e: any) {
        if (!cancelled) setErr(e?.message || 'Failed to load tool');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [slug]);

  return (
    <div className="container mx-auto p-3 md:p-4 max-w-7xl space-y-3">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon" onClick={() => navigate('/tools')}><ArrowLeft className="w-4 h-4" /></Button>
        <h1 className="text-xl font-bold flex-1 truncate">{meta?.title || 'Tool'}</h1>
        {signedUrl && (
          <Button variant="outline" size="sm" onClick={() => window.open(signedUrl, '_blank')}>
            <ExternalLink className="w-3.5 h-3.5 mr-1" /> Open in new tab
          </Button>
        )}
      </div>

      {loading && (
        <div className="flex items-center justify-center py-20 text-muted-foreground">
          <Loader2 className="w-5 h-5 animate-spin mr-2" /> Loading tool…
        </div>
      )}
      {err && <div className="p-6 text-center text-sm text-destructive border rounded-md">{err}</div>}

      {!loading && !err && meta?.kind === 'image' && signedUrl && (
        <img src={signedUrl} alt={meta.title} className="max-w-full mx-auto rounded-md border" />
      )}

      {!loading && !err && meta?.kind === 'document' && signedUrl && (
        <iframe src={signedUrl} title={meta.title} className="w-full h-[80vh] rounded-md border bg-background" />
      )}

      {!loading && !err && meta?.kind === 'app' && appHtml && (
        <iframe
          title={meta.title}
          srcDoc={appHtml}
          sandbox="allow-scripts allow-pointer-lock allow-downloads"
          referrerPolicy="no-referrer"
          className="w-full h-[80vh] rounded-md border bg-white"
        />
      )}

      <p className="text-xs text-muted-foreground text-center">
        Embedded tools run in an isolated sandbox — they cannot access your account, patient data, or any other module.
      </p>
    </div>
  );
}
