/**
 * Resources widget — dual-mode lookup:
 * 1. RAG over uploaded knowledge via kb-query edge function (with citations)
 * 2. Local navigation matcher via matchCatalogue (Jump-to suggestions)
 */
import { useState } from 'react';
import { BookOpen, Send, FileText, ArrowRight } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Link, useLocation, useNavigate } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { useServerFn } from '@tanstack/react-start';
import { kbQuery } from '@/lib/kb-query.functions';
import { useRole } from '@/hooks/useRole';
import { matchCatalogue, resolveRoute, type CatalogueHit } from '@/lib/nav-catalogue';
import { moduleTagForRoute } from '@/lib/module-tags';
import type { WidgetProps } from '@/lib/intent-registry';

interface Citation {
  doc_id?: string;
  title?: string;
  page?: number;
  file_url?: string;
}

export default function BrainQueryWidget({ entities }: WidgetProps) {
  const callKbQuery = useServerFn(kbQuery);
  const initial = (entities?.query as string) || (entities?.utterance as string) || '';
  const [q, setQ] = useState(initial);
  const [answer, setAnswer] = useState<string | null>(null);
  const [citations, setCitations] = useState<Citation[]>([]);
  const [navHits, setNavHits] = useState<CatalogueHit[]>([]);
  const [empty, setEmpty] = useState(false);
  const [busy, setBusy] = useState(false);
  const { isAdmin } = useRole();
  const navigate = useNavigate();
  const location = useLocation();

  const ask = async () => {
    if (!q.trim()) return;
    setBusy(true);
    setAnswer(null);
    setCitations([]);
    setNavHits([]);
    setEmpty(false);
    try {
      // Run RAG + local nav matcher in parallel
      const navPromise = Promise.resolve(matchCatalogue(q, 5));
      const ragPromise = callKbQuery({
        // General questions may only search content approved for answering.
        data: { question: q, module_tag: moduleTagForRoute(location.pathname), use: 'reference_answer' },
      });
      const [data, hits] = await Promise.all([ragPromise, navPromise]);
      setNavHits(hits);

      if (data?.empty) {
        if (hits.length === 0) setEmpty(true);
      } else {
        setAnswer(data?.answer ?? null);
        setCitations(Array.isArray(data?.citations) ? data.citations : []);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'unknown';
      setAnswer(`Error: ${msg}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <div className="flex items-center gap-2 text-sm font-medium">
          <BookOpen className="h-4 w-4 text-primary" />
          Resources
        </div>
        <p className="text-xs text-muted-foreground mt-0.5">
          Search your saved documents or jump to a page.
        </p>
      </div>

      <div className="flex gap-2">
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search or ask…"
          onKeyDown={(e) => e.key === 'Enter' && ask()}
        />
        <Button onClick={ask} disabled={busy || !q.trim()} size="icon" aria-label="Search">
          <Send className="h-4 w-4" />
        </Button>
      </div>

      {busy && <div className="h-20 rounded bg-muted animate-pulse" />}

      {answer && (
        <div className="space-y-2">
          <div className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium">
            Answer from your knowledge
          </div>
          <div className="rounded-md border bg-muted/30 p-3 text-sm whitespace-pre-wrap">
            {answer}
          </div>
          {citations.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {citations.map((c, i) => (
                <Badge
                  key={i}
                  variant="outline"
                  className={c.file_url ? 'cursor-pointer hover:bg-accent' : ''}
                  onClick={() => c.file_url && window.open(c.file_url, '_blank', 'noopener')}
                >
                  <FileText className="h-3 w-3 mr-1" />
                  {c.title || 'Source'}{c.page ? ` · p.${c.page}` : ''}
                </Badge>
              ))}
            </div>
          )}
        </div>
      )}

      {navHits.length > 0 && (
        <div className="space-y-2">
          <div className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium">
            Jump to
          </div>
          <div className="flex flex-col gap-1">
            {navHits.map((h) => (
              <button
                key={h.entry.id}
                onClick={() => {
                  const r = resolveRoute(h.entry);
                  if (!h.entry.requiresPatient) navigate(r);
                }}
                disabled={h.entry.requiresPatient}
                className="flex items-center justify-between rounded-md border px-2.5 py-1.5 text-sm hover:bg-accent transition-colors text-left disabled:opacity-60"
              >
                <span className="flex items-center gap-2">
                  <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
                  {h.entry.label}
                </span>
                <span className="text-[10px] text-muted-foreground capitalize">{h.entry.group}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {empty && (
        <div className="rounded-md border border-dashed bg-muted/30 p-4 text-sm space-y-2">
          <div className="flex items-center gap-2 font-medium">
            <FileText className="h-4 w-4 text-muted-foreground" />
            No matching content yet
          </div>
          <p className="text-xs text-muted-foreground">
            Try a different word, or ask an admin to add resources.
          </p>
          {isAdmin && (
            <Button asChild size="sm" variant="outline">
              <Link to="/admin/knowledge-base">Open Knowledge Base →</Link>
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
