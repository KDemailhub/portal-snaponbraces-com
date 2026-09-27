/**
 * SuggestReferencesButton — Plan Editor / Case Submission reference help.
 *
 * Asks ONLY for content approved as a clinical reference, so general guides
 * and policies can never masquerade as clinical guidance. Inserted references
 * are structured and traceable (title, version, section, effective date).
 *
 * RBAC: gated by the `knowledge_engine` feature flag. Patients are excluded
 * by their parent route guards. Admins bypass the flag.
 */
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Sparkles, Loader2, BookOpen, X, AlertTriangle } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useServerFn } from '@tanstack/react-start';
import { kbQuery } from '@/lib/kb-query.functions';
import { useFeatureFlag } from '@/lib/feature-flags';
import { useRole } from '@/hooks/useRole';
import { toast } from 'sonner';
import type { KbCitation } from '@/lib/kb-governance';

type Citation = KbCitation;

interface Props {
  /** Topic/question to send to kb-query (e.g. section title + teeth). */
  context: string;
  /** Compact button (icon-only) when true. */
  compact?: boolean;
  /** Called when user accepts a citation snippet to drop into their content. */
  onInsertCitation?: (text: string) => void;
}

export default function SuggestReferencesButton({ context, compact, onInsertCitation }: Props) {
  const { isAdmin, role } = useRole();
  const callKbQuery = useServerFn(kbQuery);
  const enabled = useFeatureFlag('knowledge_engine') || isAdmin;
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [citations, setCitations] = useState<Citation[]>([]);
  const [empty, setEmpty] = useState(false);

  // Only clinical/admin roles see this — patients excluded.
  if (!enabled || role === 'patient') return null;

  const run = async () => {
    if (!context || context.trim().length < 3) {
      toast.error('Add a section title or context first.');
      return;
    }
    setLoading(true);
    setAnswer(null);
    setCitations([]);
    setEmpty(false);
    try {
      const data = await callKbQuery({
        data: { question: context, limit: 3, use: 'clinical_reference' },
      });
      if (data?.empty) {
        setEmpty(true);
      } else {
        setAnswer(data?.answer ?? null);
        setCitations(data?.citations ?? []);
      }
    } catch (e) {
      console.error('[SuggestReferences]', e);
      toast.error('Could not query the knowledge base.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={(v) => { setOpen(v); if (v && !answer && !empty) run(); }}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size={compact ? 'icon' : 'sm'}
          className="text-primary hover:text-primary"
          title="Suggest references from Knowledge Base"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {!compact && <span className="ml-1 text-xs">Suggest references</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-96 p-0" align="end">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <div className="flex items-center gap-2 text-sm font-medium">
            <BookOpen className="h-4 w-4 text-primary" />
            Knowledge Base
          </div>
          <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setOpen(false)}>
            <X className="h-3 w-3" />
          </Button>
        </div>
        <ScrollArea className="max-h-72 p-3">
          {loading && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" /> Querying knowledge base…
            </div>
          )}
          {!loading && empty && (
            <p className="text-xs text-muted-foreground">
              No approved clinical reference covers this yet. Ask your workspace administrator to publish one.
            </p>
          )}
          {!loading && answer && (
            <div className="space-y-3">
              <p className="text-xs leading-relaxed whitespace-pre-wrap">{answer}</p>
              <p className="text-[10px] text-muted-foreground">Suggestion only — verify before saving.</p>
              {citations.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Sources</div>
                  {citations.map((c) => (
                    <div key={c.chunk_id} className="flex items-center justify-between gap-2 rounded border bg-muted/30 px-2 py-1">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Badge variant="outline" className="text-[10px] h-4">[{c.n}]</Badge>
                          <span className="truncate text-xs">{c.title}</span>
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          v{c.version} · section {c.section ?? '—'}
                          {c.effective_from ? ` · effective ${c.effective_from}` : ''}
                        </div>
                        {c.review_warning && (
                          <div className="text-[10px] text-amber-600 flex items-center gap-1">
                            <AlertTriangle className="h-2.5 w-2.5" /> {c.review_warning}
                          </div>
                        )}
                      </div>
                      {onInsertCitation && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 text-[10px]"
                          onClick={() => {
                            // Durable, traceable reference — not a bare label.
                            onInsertCitation(
                              `[Ref ${c.n}: ${c.title} v${c.version}${c.section ? `, section ${c.section}` : ''}${c.effective_from ? `, effective ${c.effective_from}` : ''}]`,
                            );
                            toast.success('Reference inserted');
                          }}
                        >
                          Insert
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </ScrollArea>
        <div className="border-t px-3 py-1.5 text-[10px] text-muted-foreground">
          AI-grounded answers from your KB only • <button className="underline" onClick={run}>refresh</button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
