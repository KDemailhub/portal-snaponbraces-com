/**
 * BrainQueryWidget — grounded RAG query against the kb-query edge function.
 * Falls back gracefully when no documents are in the knowledge base.
 */
import { useState } from 'react';
import { Brain, Send, FileText } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Link } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useRole } from '@/hooks/useRole';
import type { WidgetProps } from '@/lib/intent-registry';

export default function BrainQueryWidget({ entities }: WidgetProps) {
  const initial = (entities?.query as string) || (entities?.utterance as string) || '';
  const [q, setQ] = useState(initial);
  const [answer, setAnswer] = useState<string | null>(null);
  const [empty, setEmpty] = useState(false);
  const [busy, setBusy] = useState(false);
  const { isAdmin } = useRole();

  const ask = async () => {
    if (!q.trim()) return;
    setBusy(true); setAnswer(null); setEmpty(false);
    try {
      const { data, error } = await supabase.functions.invoke('kb-query', { body: { question: q } });
      if (error) throw error;
      if (data?.empty) { setEmpty(true); return; }
      setAnswer(data?.answer ?? 'No information found.');
    } catch (e: any) {
      setAnswer(`Error: ${e?.message || 'unknown'}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm font-medium">
        <Brain className="h-4 w-4 text-primary" />
        Ask the Brain (grounded — no hallucinations)
      </div>
      <div className="flex gap-2">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Your question…" onKeyDown={(e) => e.key === 'Enter' && ask()} />
        <Button onClick={ask} disabled={busy || !q.trim()} size="icon"><Send className="h-4 w-4" /></Button>
      </div>
      {busy && <div className="h-20 rounded bg-muted animate-pulse" />}
      {empty && (
        <div className="rounded-md border border-dashed bg-muted/30 p-4 text-sm space-y-2">
          <div className="flex items-center gap-2 font-medium">
            <FileText className="h-4 w-4 text-muted-foreground" />
            Knowledge base is empty
          </div>
          <p className="text-xs text-muted-foreground">
            {isAdmin
              ? 'Upload SOPs, protocols or notes so the Brain can answer grounded questions.'
              : 'Ask an admin to upload knowledge documents so the Brain can answer questions.'}
          </p>
          {isAdmin && (
            <Button asChild size="sm" variant="outline">
              <Link to="/agent/ingest">Open Knowledge Engine →</Link>
            </Button>
          )}
        </div>
      )}
      {answer && <div className="rounded-md border bg-muted/30 p-3 text-sm whitespace-pre-wrap">{answer}</div>}
    </div>
  );
}
