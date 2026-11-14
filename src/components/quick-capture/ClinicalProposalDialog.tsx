/**
 * ClinicalProposalDialog — single confirm-diff surface used by Voice and Snap.
 *
 * Pass a `proposal` object directly (no DB row required). Blocks with confident
 * AI output are pre-ticked; user can untick. SOAP block removed (history +
 * findings + plan + execution cover the same ground in this app).
 */
import { useState, useMemo, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Textarea } from '@/components/ui/textarea';
import { Loader2, Sparkles, Stethoscope, ClipboardList, Activity, BookOpen, Grid3x3, Pencil, Check, Syringe } from 'lucide-react';
import { toast } from 'sonner';
import { applyClinicalProposal, type ClinicalProposal, type PickFlags } from '@/lib/apply-clinical-proposal';
import { useAuth } from '@/hooks/useAuth';
import { useEffectiveUser } from '@/hooks/useEffectiveUser';

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  patientId: string;
  proposal: ClinicalProposal;
  source: 'ai-voice' | 'ai-snap';
  transcript?: string;
  onTranscriptEdit?: (next: string) => void;
  onApplied?: (result: { writes: number; planOptionId?: string }) => void;
}

export default function ClinicalProposalDialog({
  open, onOpenChange, patientId, proposal, source, transcript, onTranscriptEdit, onApplied,
}: Props) {
  const { user } = useAuth();
  const { effectiveUserId } = useEffectiveUser();

  // Pre-tick high-confidence blocks: AI returned ≥1 entry.
  const initialPicks = useMemo<PickFlags>(() => ({
    findings: !!proposal.findings?.some((f) => (f.description || '').trim()),
    chart: !!proposal.tooth_chart?.some((c) => c.tooth && c.condition),
    plan: !!proposal.procedures?.some((p) => (p.procedure_name || '').trim()),
    execution: !!proposal.execution_updates?.length,
    event: false,
    knowledge: false,
  }), [proposal]);

  const [picks, setPicks] = useState<PickFlags>(initialPicks);
  // Reset whenever a fresh proposal opens
  useEffect(() => { if (open) setPicks(initialPicks); }, [open, initialPicks]);

  const [applying, setApplying] = useState(false);
  const [editingTranscript, setEditingTranscript] = useState(false);
  const [transcriptDraft, setTranscriptDraft] = useState(transcript ?? '');
  useEffect(() => { setTranscriptDraft(transcript ?? ''); }, [transcript]);

  const providerId = effectiveUserId || user?.id || '';
  const toggle = (k: keyof PickFlags) => setPicks((p) => ({ ...p, [k]: !p[k] }));

  const hasAny = useMemo(() => Object.values(picks).some(Boolean), [picks]);

  const apply = async () => {
    if (!providerId) { toast.error('Sign-in required'); return; }
    if (!hasAny) { toast.message('Tick at least one block to apply'); return; }
    setApplying(true);
    try {
      const result = await applyClinicalProposal({ patientId, providerId, source }, proposal, picks);
      toast.success(`Applied ${result.writes} update${result.writes === 1 ? '' : 's'}`);
      onApplied?.(result);
      onOpenChange(false);
    } catch (e) {
      console.error('[clinical-proposal] apply failed', e);
      toast.error(e instanceof Error ? e.message : 'Apply failed');
    } finally { setApplying(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" /> AI proposal — review &amp; apply
          </DialogTitle>
          <DialogDescription className="text-xs">
            High-confidence blocks are pre-ticked. Plan goes in as <b>proposed</b> — finalise it in the Plan tab.
          </DialogDescription>
        </DialogHeader>

        <ScrollArea className="max-h-[60vh] pr-2">
          <div className="space-y-3 text-sm">
            {proposal.summary && (
              <div className="rounded-md border bg-muted/30 p-2">
                <p className="text-[11px] uppercase tracking-wide text-muted-foreground">AI heard</p>
                <p className="font-medium text-xs">{proposal.summary}</p>
              </div>
            )}

            {transcript !== undefined && (
              <div className="rounded-md border p-2 space-y-1.5">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Transcript</p>
                  {!editingTranscript ? (
                    <button type="button" onClick={() => setEditingTranscript(true)} className="text-[10px] inline-flex items-center gap-1 text-primary hover:underline">
                      <Pencil className="h-3 w-3" /> Edit
                    </button>
                  ) : (
                    <button type="button" onClick={() => { onTranscriptEdit?.(transcriptDraft); setEditingTranscript(false); toast.message('Re-record to apply edited transcript'); }} className="text-[10px] inline-flex items-center gap-1 text-primary hover:underline">
                      <Check className="h-3 w-3" /> Save
                    </button>
                  )}
                </div>
                {editingTranscript ? (
                  <Textarea value={transcriptDraft} onChange={(e) => setTranscriptDraft(e.target.value)} className="text-xs min-h-[80px]" />
                ) : (
                  <p className="text-[11px] text-muted-foreground whitespace-pre-wrap">{transcript || '(empty)'}</p>
                )}
              </div>
            )}

            {proposal.findings?.length ? (
              <Block icon={Stethoscope} title={`Findings · ${proposal.findings.length}`} picked={!!picks.findings} onToggle={() => toggle('findings')}>
                <ul className="space-y-1">
                  {proposal.findings.map((f, i) => (
                    <li key={i} className="text-xs">
                      <span className="font-medium">{f.description}</span>
                      {f.tooth_numbers?.length ? <span className="text-muted-foreground"> · teeth {f.tooth_numbers.join(', ')}</span> : null}
                      {f.severity && f.severity !== 'unspecified' ? <Badge variant="outline" className="ml-1 text-[9px]">{f.severity}</Badge> : null}
                    </li>
                  ))}
                </ul>
              </Block>
            ) : null}

            {proposal.tooth_chart?.length ? (
              <Block icon={Grid3x3} title={`Dental chart · ${proposal.tooth_chart.length} tooth ${proposal.tooth_chart.length === 1 ? 'entry' : 'entries'}`} picked={!!picks.chart} onToggle={() => toggle('chart')}>
                <div className="flex flex-wrap gap-1">
                  {proposal.tooth_chart.map((c, i) => (
                    <Badge key={i} variant="secondary" className="text-[10px]">{c.tooth} · {c.condition}</Badge>
                  ))}
                </div>
              </Block>
            ) : null}

            {proposal.procedures?.length ? (
              <Block icon={ClipboardList} title={`Plan (proposed) · ${proposal.procedures.length} procedure${proposal.procedures.length === 1 ? '' : 's'}`} picked={!!picks.plan} onToggle={() => toggle('plan')}>
                <ul className="ml-3 list-disc text-xs">
                  {proposal.procedures.map((p, i) => (
                    <li key={i}>
                      {p.procedure_name}{p.tooth_numbers?.length ? ` (${p.tooth_numbers.join(',')})` : ''}{p.fee ? ` · $${p.fee}` : ''}{p.units && p.units > 1 ? ` × ${p.units}` : ''}
                    </li>
                  ))}
                </ul>
                <p className="text-[10px] text-muted-foreground mt-1">Saved as <b>proposed</b> in the Plan tab. Approve there to finalise.</p>
              </Block>
            ) : null}

            {proposal.execution_updates?.length ? (
              <Block icon={Syringe} title={`Execution updates · ${proposal.execution_updates.length}`} picked={!!picks.execution} onToggle={() => toggle('execution')}>
                <ul className="space-y-1">
                  {proposal.execution_updates.map((u, i) => (
                    <li key={i} className="text-xs">
                      <span className="font-medium">{u.procedure_name}</span>
                      <span className="text-muted-foreground"> · {u.current_status}</span>
                      <span className="mx-1">→</span>
                      <Badge variant="outline" className="text-[9px]">{u.proposed_status}</Badge>
                      {u.completed_teeth?.length ? <span className="text-muted-foreground"> · teeth {u.completed_teeth.join(', ')}</span> : null}
                      {u.materials_used?.length ? <span className="text-muted-foreground"> · {u.materials_used.join(', ')}</span> : null}
                    </li>
                  ))}
                </ul>
              </Block>
            ) : null}

            {proposal.event_note ? (
              <Block icon={Activity} title="Timeline note" picked={!!picks.event} onToggle={() => toggle('event')}>
                <p className="text-xs">{proposal.event_note}</p>
              </Block>
            ) : null}

            {proposal.kb_candidate?.is_generic ? (
              <Block icon={BookOpen} title="Suggested for the Knowledge Base (general, no patient details)" picked={!!picks.knowledge} onToggle={() => toggle('knowledge')}>
                <p className="font-medium text-xs">{proposal.kb_candidate.title}</p>
                <p className="text-xs text-muted-foreground">{proposal.kb_candidate.summary}</p>
                <p className="text-[10px] text-muted-foreground mt-1">Admin still has to publish it in the KB.</p>
              </Block>
            ) : null}
          </div>
        </ScrollArea>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={applying}>Cancel</Button>
          <Button onClick={apply} disabled={applying || !hasAny}>
            {applying && <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />} Apply selected
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Block({
  icon: Icon, title, picked, onToggle, children,
}: { icon: typeof Stethoscope; title: string; picked: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <div className={`rounded-md border p-2 space-y-1.5 ${picked ? 'bg-primary/5 border-primary/40' : 'bg-card'}`}>
      <label className="flex items-center gap-2 cursor-pointer">
        <Checkbox checked={picked} onCheckedChange={onToggle} />
        <Icon className="h-3.5 w-3.5 text-primary" />
        <span className="text-xs font-medium">{title}</span>
      </label>
      <div className="pl-6">{children}</div>
    </div>
  );
}
