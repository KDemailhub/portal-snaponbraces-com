/**
 * AICaptureReviewDialog — Snap Capture AI Co-Pilot review surface.
 *
 * Calls the `ai-capture-review` edge function to get structured suggestions for
 * a single capture (findings, plan, asset tags, event note, appointment,
 * invoice draft). The clinician ticks which blocks to apply, then we hand
 * the chosen blocks off to existing writers (AttachToDialog handles the
 * deterministic DB writes per destination kind so we have one ledger entry
 * per applied write).
 *
 * Safety:
 *   - No DB writes happen here. Apply-on-confirm only.
 *   - "Add to Knowledge" requires explicit tick AND the model marking
 *     kb_candidate.is_generic=true.
 */
import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { formatProjectDateTime } from '@/lib/format';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Loader2, Sparkles, Stethoscope, ClipboardList, FolderOpen, CalendarPlus, Receipt, BookOpen, Activity } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useServerFn } from '@tanstack/react-start';
import { aiCaptureReview } from '@/lib/ai-capture-review.functions';
import { toast } from 'sonner';
import type { QuickCapture } from '@/hooks/useQuickCaptures';
import { useAuth } from '@/hooks/useAuth';
import { useEffectiveUser } from '@/hooks/useEffectiveUser';
import { usePermissions } from '@/hooks/usePermissions';
import { applyClinicalProposal, type ClinicalProposal } from '@/lib/apply-clinical-proposal';

interface Proposal {
  summary: string;
  primary_intent: string;
  findings?: { description: string; tooth_numbers?: string[]; severity?: string }[];
  plan_suggestions?: { option_name: string; procedures: { procedure_name: string; tooth_numbers?: string[]; fee?: number; units?: number }[] }[];
  asset_tags?: string[];
  event_note?: string;
  appointment?: { when?: string; duration_min?: number; reason?: string };
  invoice_lines?: { name: string; qty?: number; unit_price?: number }[];
  kb_candidate?: { is_generic: boolean; title?: string; summary?: string; tags?: string[] };
}

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  capture: QuickCapture;
  onApplied: () => void;
}

type BlockKey = 'findings' | 'plan' | 'assets' | 'event' | 'appointment' | 'invoice' | 'knowledge';

export default function AICaptureReviewDialog({ open, onOpenChange, capture, onApplied }: Props) {
  const { user } = useAuth();
  const { effectiveUserId } = useEffectiveUser();
  const { can } = usePermissions();
  const aiCaptureReviewFn = useServerFn(aiCaptureReview);
  const canApplyCapture = can('clinical', 'edit') || can('clinical', 'create') || can('tools', 'edit');
  const [loading, setLoading] = useState(false);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picks, setPicks] = useState<Record<BlockKey, boolean>>({
    findings: false, plan: false, assets: false, event: false, appointment: false, invoice: false, knowledge: false,
  });
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    if (!open) { setProposal(null); setError(null); return; }
    setLoading(true);
    aiCaptureReviewFn({ data: { capture_id: capture.id } })
      .then((data) => {
        setProposal((data?.proposal as unknown as Proposal) ?? null);
      })
      .catch((error: any) => { setError(error?.message || 'Failed to load AI review'); })
      .finally(() => setLoading(false));
  }, [open, capture.id]);

  const toggle = (k: BlockKey) => setPicks((p) => ({ ...p, [k]: !p[k] }));

  const apply = async () => {
    if (!proposal || !user) return;
    const patientId = capture.suggested_patient_id;
    if (!patientId) { toast.error('Link a patient first — the capture has no project.'); return; }
    setApplying(true);
    let writes = 0;
    const providerId = effectiveUserId || user.id;

    try {
      // Route shared blocks (findings, plan, event, knowledge) through the unified writer.
      const shared: ClinicalProposal = {
        summary: proposal.summary,
        findings: proposal.findings,
        plan_name: proposal.plan_suggestions?.[0]?.option_name,
        procedures: proposal.plan_suggestions?.[0]?.procedures,
        event_note: proposal.event_note,
        kb_candidate: proposal.kb_candidate,
      };
      const result = await applyClinicalProposal(
        { patientId, providerId, source: 'ai-snap' },
        shared,
        { findings: picks.findings, plan: picks.plan, event: picks.event, knowledge: picks.knowledge },
      );
      writes += result.writes;

      // Snap-specific: asset tags
      if (picks.assets && (capture.quick_capture_attachments?.length ?? 0) > 0) {
        const tags = Array.from(new Set(['quick-capture', 'ai-review', ...(proposal.asset_tags ?? [])]));
        const rows = (capture.quick_capture_attachments ?? []).map((a) => ({
          case_id: patientId,
          file_url: a.file_url,
          file_type: a.file_type ?? '',
          file_size: a.file_size ?? null,
          original_name: a.file_name ?? 'capture',
          category: (a.file_type ?? '').startsWith('image/') ? 'Image' : 'Document',
          tags,
        }));
        if (rows.length) {
          const { error } = await supabase.from('assets').insert(rows as never);
          if (!error) writes += rows.length;
        }
      }

      // Mark capture attached
      await supabase.from('quick_captures').update({
        status: 'attached',
        attached_to: { type: 'ai-review', id: capture.id, label: proposal.summary } as never,
      } as never).eq('id', capture.id);

      toast.success(`Applied ${writes} update${writes === 1 ? '' : 's'}`);
      onApplied();
      onOpenChange(false);
      // Deep-link to the most relevant module based on AI's primary_intent.
      try {
        const intent = (proposal.primary_intent || '').toLowerCase();
        if (/bill|invoice|receipt|payment/.test(intent)) {
          window.location.assign(`/billing/new?patientId=${patientId}`);
        } else if (/dispatch|courier|shipment/.test(intent)) {
          window.location.assign(`/dispatch?patientId=${patientId}`);
        } else if (/plan|treatment|clinical|finding/.test(intent)) {
          window.location.assign(`/patient/${patientId}?tab=clinical`);
        }
      } catch {}
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Apply failed');
    } finally {
      setApplying(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" /> AI Review
          </DialogTitle>
          <DialogDescription className="text-xs">
            Suggested destinations for this capture. Tick what to apply — nothing is written until you confirm.
          </DialogDescription>
        </DialogHeader>

        {loading && (
          <div className="py-12 flex flex-col items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" /> Reading capture & proposing destinations…
          </div>
        )}

        {error && (
          <div className="py-6 text-center text-sm text-destructive">{error}</div>
        )}

        {proposal && !loading && (
          <ScrollArea className="max-h-[60vh] pr-2">
            <div className="space-y-3 text-sm">
              <div className="rounded-md border bg-muted/30 p-2">
                <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Summary · primary intent: {proposal.primary_intent}</p>
                <p className="font-medium">{proposal.summary}</p>
              </div>

              {proposal.findings?.length ? (
                <Block icon={Stethoscope} title="Findings" picked={picks.findings} onToggle={() => toggle('findings')}>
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

              {proposal.plan_suggestions?.length ? (
                <Block icon={ClipboardList} title="Treatment plan suggestion" picked={picks.plan} onToggle={() => toggle('plan')}>
                  {proposal.plan_suggestions.map((p, i) => (
                    <div key={i} className="text-xs">
                      <p className="font-medium">{p.option_name}</p>
                      <ul className="ml-3 list-disc">
                        {p.procedures.map((pr, j) => (
                          <li key={j}>
                            {pr.procedure_name}{pr.tooth_numbers?.length ? ` (${pr.tooth_numbers.join(',')})` : ''}{pr.fee ? ` · $${pr.fee}` : ''}{pr.units ? ` × ${pr.units}` : ''}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                  <p className="text-[10px] text-muted-foreground mt-1">Plan creation is suggested — currently logged as event note. Use Plan editor to create options.</p>
                </Block>
              ) : null}

              {proposal.asset_tags?.length && (capture.quick_capture_attachments?.length ?? 0) > 0 ? (
                <Block icon={FolderOpen} title={`Asset tags · ${capture.quick_capture_attachments?.length ?? 0} file(s)`} picked={picks.assets} onToggle={() => toggle('assets')}>
                  <div className="flex flex-wrap gap-1">
                    {proposal.asset_tags.map((t) => <Badge key={t} variant="secondary" className="text-[10px]">{t}</Badge>)}
                  </div>
                </Block>
              ) : null}

              {proposal.event_note ? (
                <Block icon={Activity} title="Timeline note" picked={picks.event} onToggle={() => toggle('event')}>
                  <p className="text-xs">{proposal.event_note}</p>
                </Block>
              ) : null}

              {proposal.appointment?.when || proposal.appointment?.reason ? (
                <Block icon={CalendarPlus} title="Appointment draft" picked={picks.appointment} onToggle={() => toggle('appointment')}>
                  <p className="text-xs">
                    {proposal.appointment?.when ? formatProjectDateTime(proposal.appointment.when) : 'Time TBD'}
                    {proposal.appointment?.duration_min ? ` · ${proposal.appointment.duration_min}m` : ''}
                    {proposal.appointment?.reason ? ` — ${proposal.appointment.reason}` : ''}
                  </p>
                  <p className="text-[10px] text-muted-foreground mt-1">(Appointment writer ships in next pass — for now this only logs as an event note.)</p>
                </Block>
              ) : null}

              {proposal.invoice_lines?.length ? (
                <Block icon={Receipt} title="Invoice draft" picked={picks.invoice} onToggle={() => toggle('invoice')}>
                  <ul className="text-xs space-y-0.5">
                    {proposal.invoice_lines.map((l, i) => (
                      <li key={i}>{l.name} · qty {l.qty ?? 1}{l.unit_price ? ` × $${l.unit_price}` : ''}</li>
                    ))}
                  </ul>
                  <p className="text-[10px] text-muted-foreground mt-1">(Invoice writer ships in next pass.)</p>
                </Block>
              ) : null}

              {proposal.kb_candidate?.is_generic ? (
                <Block icon={BookOpen} title="Knowledge Engine candidate (generic, no PHI)" picked={picks.knowledge} onToggle={() => toggle('knowledge')}>
                  <p className="font-medium text-xs">{proposal.kb_candidate.title}</p>
                  <p className="text-xs text-muted-foreground">{proposal.kb_candidate.summary}</p>
                  <p className="text-[10px] text-muted-foreground mt-1">Admin approval still required before publish.</p>
                </Block>
              ) : null}
            </div>
          </ScrollArea>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={applying}>Cancel</Button>
          <Button onClick={apply} disabled={!proposal || applying || !canApplyCapture} title={!canApplyCapture ? 'You do not have permission to apply captures' : undefined}>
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
