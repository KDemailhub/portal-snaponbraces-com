/**
 * ToolViewer — opens a single tool by slug.
 * - document/image -> render in-page
 * - app -> sandboxed iframe with srcDoc + strict CSP, no allow-same-origin
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { ArrowLeft, ExternalLink, Loader2, Maximize2, Minimize2, X } from 'lucide-react';
import { logAction } from '@/lib/audit';
import { getToolAsset } from '@/lib/get-tool-asset.functions';
import { toast } from 'sonner';
import { usePermissions } from '@/hooks/usePermissions';
import { useRole } from '@/hooks/useRole';
import NoAccessScreen from '@/components/NoAccessScreen';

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
  const [immersive, setImmersive] = useState(false);
  const [nativeFs, setNativeFs] = useState(false);
  const [barHidden, setBarHidden] = useState(false);
  const shellRef = useRef<HTMLDivElement | null>(null);
  // Layer 3: same "Tools access" switch as the Tools list page.
  const { can, loading: permsLoading } = usePermissions();
  const { isAdmin } = useRole();
  const mayUseTools = isAdmin || can('tools', 'view');

  const enterImmersive = useCallback(async () => {
    setImmersive(true);
    setBarHidden(false);
    // Real browser full screen where the API is available; the fixed overlay
    // below is the fallback and also the exit frame.
    try {
      const el = shellRef.current;
      if (el?.requestFullscreen && !document.fullscreenElement) {
        await el.requestFullscreen();
      }
    } catch { /* overlay-only full screen is fine */ }
  }, []);

  const exitImmersive = useCallback(() => {
    setImmersive(false);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }, []);

  useEffect(() => {
    const onFsChange = () => setNativeFs(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    if (!immersive) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') exitImmersive(); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // Auto-slim the frame so it never steals space from the app.
    const t = window.setTimeout(() => setBarHidden(true), 2500);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
      window.clearTimeout(t);
    };
  }, [immersive, exitImmersive]);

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

        const sign = await getToolAsset({ data: { toolId: data.id, ttl: 600 } });
        if (cancelled) return;

        if (data.kind === 'app') {
          const res = await fetch(sign.url);
          const text = await res.text();
          setAppHtml(sanitizeAppHtml(text));
        } else {
          setSignedUrl(sign.url);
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

  const openFreshAsset = async () => {
    if (!meta) return;
    const opened = window.open('', '_blank');
    try {
      const sign = await getToolAsset({ data: { toolId: meta.id, ttl: 600 } });
      if (opened) opened.location.href = sign.url;
      else window.open(sign.url, '_blank', 'noopener,noreferrer');
    } catch (e: any) {
      opened?.close();
      toast.error(e?.message || 'This tool file could not be opened.');
    }
  };

  useEffect(() => {
    if (!meta || meta.kind === 'app') return;
    let active = true;
    const renew = async () => {
      try {
        const sign = await getToolAsset({ data: { toolId: meta.id, ttl: 600 } });
        if (active) setSignedUrl(sign.url);
      } catch { /* Keep the current frame; explicit Open retries on demand. */ }
    };
    const timer = window.setInterval(() => { void renew(); }, 8 * 60 * 1000);
    const onFocus = () => { void renew(); };
    window.addEventListener('focus', onFocus);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', onFocus); };
  }, [meta?.id, meta?.kind]);

  // Apps are meant to be used at full size — open immersive as soon as ready.
  useEffect(() => {
    if (!loading && !err && meta?.kind === 'app' && appHtml) setImmersive(true);
  }, [loading, err, meta?.kind, appHtml]);

  const appFrame = appHtml ? (
    <iframe
      title={meta?.title || 'Tool'}
      srcDoc={appHtml}
      sandbox="allow-scripts allow-forms allow-modals allow-pointer-lock allow-downloads"
      referrerPolicy="no-referrer"
      className={immersive ? 'w-full h-full border-0 bg-white' : 'w-full h-[80vh] rounded-md border bg-white'}
    />
  ) : null;

  const docFrame = signedUrl ? (
    meta?.kind === 'image' ? (
      <img
        src={signedUrl}
        alt={meta.title}
        className={immersive ? 'max-w-full max-h-full m-auto' : 'max-w-full mx-auto rounded-md border'}
      />
    ) : (
      <iframe
        src={signedUrl}
        title={meta?.title || 'Tool'}
        className={immersive ? 'w-full h-full border-0 bg-background' : 'w-full h-[80vh] rounded-md border bg-background'}
      />
    )
  ) : null;

  const content = meta?.kind === 'app' ? appFrame : docFrame;

  if (!permsLoading && !mayUseTools) {
    return <NoAccessScreen area="Tools" requirement="needs the Tools access switch turned on for your role" />;
  }

  if (immersive && content) {
    return (
      <div ref={shellRef} className="fixed inset-0 z-[100] bg-black/95 flex flex-col">
        {/* Thin overlay frame — hover/focus to reveal, X or Escape to exit. */}
        <div
          onMouseEnter={() => setBarHidden(false)}
          className={`absolute top-0 left-0 right-0 z-10 flex items-center gap-2 px-3 backdrop-blur bg-background/80 border-b transition-all duration-200 ${
            barHidden ? 'h-2 overflow-hidden opacity-60' : 'h-10 opacity-100'
          }`}
        >
          <span className="text-xs font-medium truncate flex-1">{meta?.title}</span>
          {signedUrl && (
            <Button variant="ghost" size="sm" className="h-7 px-2" onClick={() => { void openFreshAsset(); }}>
              <ExternalLink className="w-3.5 h-3.5" />
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2"
            onClick={() => (nativeFs ? document.exitFullscreen().catch(() => {}) : enterImmersive())}
            aria-label={nativeFs ? 'Exit browser full screen' : 'Browser full screen'}
          >
            {nativeFs ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </Button>
          <Button variant="ghost" size="sm" className="h-7 px-2" onClick={exitImmersive} aria-label="Exit full screen">
            <X className="w-4 h-4" />
          </Button>
        </div>
        <div className="flex-1 min-h-0 pt-2 overflow-auto flex">{content}</div>
      </div>
    );
  }

  return (
    <div className="container mx-auto p-3 md:p-4 max-w-7xl space-y-3">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon" onClick={() => navigate('/tools')}><ArrowLeft className="w-4 h-4" /></Button>
        <h1 className="text-xl font-bold flex-1 truncate">{meta?.title || 'Tool'}</h1>
        {content && (
          <Button variant="outline" size="sm" onClick={enterImmersive}>
            <Maximize2 className="w-3.5 h-3.5 mr-1" /> Full screen
          </Button>
        )}
        {signedUrl && (
          <Button variant="outline" size="sm" onClick={() => { void openFreshAsset(); }}>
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

      {!loading && !err && content}

      <p className="text-xs text-muted-foreground text-center">
        Embedded tools run in an isolated sandbox — they cannot access your account, patient data, or any other module.
      </p>
    </div>
  );
}
