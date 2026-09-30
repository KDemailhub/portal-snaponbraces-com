/**
 * AICaptureReviewDialog — Snap Capture AI Co-Pilot review surface.
 *
 * Calls `ai-capture-review` to get structured suggestions for a single capture
 * (findings, plan, asset tags, timeline note, prescriptions, billing,
 * follow-up, knowledge candidate). The clinician ticks which blocks to apply,
 * then the chosen blocks go to the shared writers in apply-clinical-proposal
 * so there is exactly one ledger entry per applied write.
 *
 * Safety:
 *   - No DB writes happen here. Apply-on-confirm only.
 *   - A spoken project name never auto-links: the clinician confirms the
 *     matched project or explicitly chooses to create a new one.
 *   - "Add to Knowledge" requires an explicit tick AND the model marking
 *     kb_candidate.is_generic=true.
 *   - Follow-up mints a booking link; it never invents a calendar slot.
 */
import { useCallback, useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Loader2, Sparkles, Stethoscope, ClipboardList, FolderOpen, Receipt, BookOpen, Activity, Pill, CalendarClock, UserCheck, Copy, CheckCircle2 } from 'lucide-react';

/** Plain-language names for the blocks a capture can write. */
const BLOCK_LABELS: Record<string, string> = {
  findings: 'Findings', plan: 'Treatment plan', prescriptions: 'Prescription',
  billing: 'Billing', followup: 'Follow-up link', assets: 'Attachments',
  event: 'Timeline note', knowledge: 'Knowledge note',
};

import { supabase } from '@/integrations/supabase/client';
import { useServerFn } from '@tanstack/react-start';
import { aiCaptureReview } from '@/lib/ai-capture-review.functions';
import { createPatient } from '@/services/patients';
import { toast } from 'sonner';
import type { QuickCapture } from '@/hooks/useQuickCaptures';
import { useAuth } from '@/hooks/useAuth';
import { useEffectiveUser } from '@/hooks/useEffectiveUser';
import { usePermissions } from '@/hooks/usePermissions';
import { applyClinicalProposal, type ClinicalProposal } from '@/lib/apply-clinical-proposal';
import { ruleReviewCapture } from '@/lib/lexicon-rule-parse';
import { matchProjectsInText } from '@/lib/project-name-match';
import { Input } from '@/components/ui/input';


interface Proposal {
  summary: string;
  primary_intent: string;
  findings?: { description: string; tooth_numbers?: string[]; severity?: string }[];
  plan_suggestions?: { option_name: string; procedures: { procedure_name: string; tooth_numbers?: string[]; fee?: number; units?: number }[] }[];
  asset_tags?: string[];
  event_note?: string;
  appointment?: { when?: string; duration_min?: number; reason?: string };
  invoice_lines?: { name: string; qty?: number; unit_price?: number }[];
  prescriptions?: { medication: string; dosage?: string; frequency?: string; duration?: string; instructions?: string }[];
  billing?: { currency?: string; total_amount?: number; paid_amount?: number; payment_method?: string; note?: string };
  followup?: { days?: number; purpose?: string };
  patient_detection?: { spoken_name?: string; confidence?: string };
  kb_candidate?: { is_generic: boolean; title?: string; summary?: string; tags?: string[] };
}

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  capture: QuickCapture;
  onApplied: () => void;
  /** 'rule' = free on-device lexicon parser (default). 'ai' = model call, uses credits. */
  engine?: 'rule' | 'ai';
}

type BlockKey =
  | 'findings' | 'plan' | 'assets' | 'event' | 'knowledge'
  | 'prescriptions' | 'billing' | 'followup';

interface MatchRow {
  id: string;
  patient_name: string;
  activeLabel?: string;
}

export default function AICaptureReviewDialog({ open, onOpenChange, capture, onApplied, engine = 'rule' }: Props) {
  const { user } = useAuth();
  const { effectiveUserId, isImpersonating } = useEffectiveUser();
  const { can } = usePermissions();
  const aiCaptureReviewFn = useServerFn(aiCaptureReview);
  const canApplyCapture = can('clinical', 'edit') || can('clinical', 'create') || can('tools', 'edit');
  const [mode, setMode] = useState<'rule' | 'ai'>(engine);
  const [loading, setLoading] = useState(false);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [matchedTrace, setMatchedTrace] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [picks, setPicks] = useState<Record<BlockKey, boolean>>({
    findings: false, plan: false, assets: false, event: false, knowledge: false,
    prescriptions: false, billing: false, followup: false,
  });
  const [applying, setApplying] = useState(false);
  const [bookingUrl, setBookingUrl] = useState<string | null>(null);
  // What this capture has ALREADY written. A block listed here is never
  // written a second time, however many times the capture is re-opened.
  const [appliedBlocks, setAppliedBlocks] = useState<Record<string, { at?: string; engine?: string }>>({});
  const [appliedAt, setAppliedAt] = useState<string | null>(null);
  const appliedCount = Object.keys(appliedBlocks).length;
  const isApplied = (k: BlockKey) => !!appliedBlocks[k];


  // Project identity: starts from the capture's own link; a spoken name only
  // ever *suggests* — the clinician confirms or overrides.
  const [confirmedPatient, setConfirmedPatient] = useState<MatchRow | null>(null);
  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [matching, setMatching] = useState(false);
  const [creating, setCreating] = useState(false);


  const loadActiveLabels = useCallback(async (rows: { id: string; patient_name: string }[]): Promise<MatchRow[]> => {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const [plans, cases] = await Promise.all([
      supabase.from('treatment_plan_options').select('patient_id, option_name, status').in('patient_id', ids).eq('is_deleted', false),
      supabase.from('case_requests').select('patient_id, request_type, status').in('patient_id', ids).eq('is_deleted', false),
    ]);
    return rows.map((r) => {
      const plan = (plans.data ?? []).find((p) => p.patient_id === r.id && (p.status ?? '') !== 'rejected');
      const kase = (cases.data ?? []).find((c) => c.patient_id === r.id);
      const label = plan ? `Plan · ${plan.option_name}` : kase ? `Case · ${kase.request_type}` : undefined;
      return { ...r, activeLabel: label };
    });
  }, []);

  // Seed with the capture's linked project and with whatever this capture has
  // already written. Read fresh from the row so a second reviewer (or a second
  // tab) cannot re-apply blocks that were applied a moment ago.
  useEffect(() => {
    if (!open) return;
    let alive = true;
    void (async () => {
      const { data: row } = await supabase
        .from('quick_captures')
        .select('suggested_patient_id, applied_at, applied_blocks, applied_outputs')
        .eq('id', capture.id)
        .maybeSingle();
      if (!alive) return;
      const blocks = (row?.applied_blocks ?? {}) as Record<string, { at?: string; engine?: string }>;
      const outputs = (row?.applied_outputs ?? {}) as { booking_url?: string };
      setAppliedBlocks(blocks && typeof blocks === 'object' ? blocks : {});
      setAppliedAt((row?.applied_at as string | null) ?? null);
      setBookingUrl(outputs?.booking_url ?? null);
      setPicks({
        findings: false, plan: false, assets: false, event: false, knowledge: false,
        prescriptions: false, billing: false, followup: false,
      });
      const linked = (row?.suggested_patient_id as string | null) ?? capture.suggested_patient_id;
      if (!linked) { setConfirmedPatient(null); return; }
      const { data } = await supabase.from('patients').select('id, patient_name').eq('id', linked).maybeSingle();
      if (!alive || !data) return;
      const [withLabel] = await loadActiveLabels([data]);
      if (alive) setConfirmedPatient(withLabel ?? null);
    })();
    return () => { alive = false; };
  }, [open, capture.id, capture.suggested_patient_id, loadActiveLabels]);


  useEffect(() => { if (open) setMode(engine); }, [open, engine]);

  useEffect(() => {
    if (!open) { setProposal(null); setError(null); setMatches([]); setMatchedTrace([]); return; }
    setLoading(true);
    setError(null);
    const teethArr = Array.isArray(capture.teeth) ? (capture.teeth as { teeth?: string[] }[]) : [];
    const run = mode === 'rule'
      ? ruleReviewCapture({
          text: capture.body_text ?? '',
          teeth: teethArr.flatMap((t) => t?.teeth ?? []),
          labels: capture.labels ?? [],
          attachmentCount: capture.quick_capture_attachments?.length ?? 0,
        }).then((p) => {
          setMatchedTrace(p.matched);
          return { proposal: p as unknown as Proposal };
        })
      : aiCaptureReviewFn({ data: { capture_id: capture.id } }).then((d) => {
          setMatchedTrace([]);
          return { proposal: (d?.proposal as unknown as Proposal) ?? null };
        });
    run
      .then((data) => { setProposal(data.proposal ?? null); })
      .catch((err: unknown) => { setError(err instanceof Error ? err.message : 'Could not read this capture'); })
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, capture.id, mode]);


  // Look up projects mentioned in the transcript — always a suggestion needing
  // confirmation. Candidates are read through the signed-in client, so row
  // security limits them to projects this person may already open. During
  // view-as, each hit is re-checked against the viewed person's access.
  const spokenName = (proposal?.patient_detection?.spoken_name || '').trim();
  const [search, setSearch] = useState('');
  const canCreateProject = can('clinical', 'create');

  const scopeToEffectiveUser = useCallback(async (rows: { id: string; patient_name: string }[]) => {
    if (!isImpersonating || !effectiveUserId) return rows;
    const checks = await Promise.all(rows.map((r) =>
      supabase.rpc('can_access_patient', { _user_id: effectiveUserId, _patient_id: r.id })
        .then(({ data }) => data === true)));
    return rows.filter((_, i) => checks[i]);
  }, [isImpersonating, effectiveUserId]);

  useEffect(() => {
    if (!open || !proposal) { setMatches([]); return; }
    const text = [capture.body_text ?? '', spokenName].join(' ');
    let alive = true;
    setMatching(true);
    void (async () => {
      try {
        const { data, error: qErr } = await supabase.from('patients')
          .select('id, patient_name')
          .is('archived_at', null)
          .order('updated_at', { ascending: false })
          .limit(2000);
        if (qErr) throw qErr;
        const hits = matchProjectsInText(text, data ?? [], 8);
        // Prefer full-name matches; fall back to partials only when none.
        const full = hits.filter((h) => h.score === 1);
        const picked = (full.length ? full : hits).slice(0, 5);
        const scoped = await scopeToEffectiveUser(picked);
        const rows = await loadActiveLabels(scoped);
        if (alive) setMatches(rows);
      } catch {
        if (alive) setMatches([]);
      } finally {
        if (alive) setMatching(false);
      }
    })();
    return () => { alive = false; };
  }, [open, proposal, capture.body_text, spokenName, loadActiveLabels, scopeToEffectiveUser]);

  // Manual live search — same scoping as above.
  const [searchRows, setSearchRows] = useState<MatchRow[]>([]);
  useEffect(() => {
    const q = search.trim();
    if (!open || q.length < 2) { setSearchRows([]); return; }
    let alive = true;
    const t = setTimeout(async () => {
      const { data } = await supabase.from('patients')
        .select('id, patient_name')
        .ilike('patient_name', `%${q.replace(/[%_]/g, '')}%`)
        .is('archived_at', null)
        .limit(8);
      const scoped = await scopeToEffectiveUser(data ?? []);
      const rows = await loadActiveLabels(scoped);
      if (alive) setSearchRows(rows);
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [open, search, loadActiveLabels, scopeToEffectiveUser]);

  const createNewProject = async (rawName: string) => {
    const name = rawName.trim().replace(/\s+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    if (!name || !user || !canCreateProject) return;
    setCreating(true);
    try {
      const { data, error: cErr } = await createPatient({ patient_name: name, user_id: effectiveUserId || user.id });
      if (cErr || !data) throw new Error(cErr?.message || 'Could not create the project');
      setConfirmedPatient({ id: data.id, patient_name: data.patient_name });
      toast.success(`New project created · ${data.patient_name}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not create the project');
    } finally {
      setCreating(false);
    }
  };

  const toggle = (k: BlockKey) => {
    if (isApplied(k)) return; // already written once — never again
    setPicks((p) => ({ ...p, [k]: !p[k] }));
  };

  const apply = async () => {
    if (!proposal || !user) return;
    if (!confirmedPatient) { toast.error('Confirm which project this belongs to first.'); return; }
    const patientId = confirmedPatient.id;

    // Only blocks that were never applied from THIS capture can be written.
    const keys: BlockKey[] = ['findings', 'plan', 'assets', 'event', 'knowledge', 'prescriptions', 'billing', 'followup'];
    const eff = {} as Record<BlockKey, boolean>;
    keys.forEach((k) => { eff[k] = !!picks[k] && !isApplied(k); });
    if (!keys.some((k) => eff[k])) {
      toast.error(appliedCount
        ? 'Everything ticked was already saved from this capture. Tick something new to add.'
        : 'Tick at least one item to apply.');
      return;
    }

    setApplying(true);
    let writes = 0;
    const providerId = effectiveUserId || user.id;

    try {
      const shared: ClinicalProposal = {
        summary: proposal.summary,
        findings: proposal.findings,
        plan_name: proposal.plan_suggestions?.[0]?.option_name,
        procedures: proposal.plan_suggestions?.[0]?.procedures,
        event_note: proposal.event_note,
        kb_candidate: proposal.kb_candidate,
        prescriptions: proposal.prescriptions,
        billing: proposal.billing,
        followup: proposal.followup,
      };
      const result = await applyClinicalProposal(
        { patientId, providerId, source: 'ai-snap', patientName: confirmedPatient.patient_name },
        shared,
        {
          findings: eff.findings, plan: eff.plan, event: eff.event, knowledge: eff.knowledge,
          prescriptions: eff.prescriptions, billing: eff.billing, followup: eff.followup,
        },
      );
      writes += result.writes;
      const newBookingUrl = result.bookingUrl ?? null;
      if (newBookingUrl) setBookingUrl(newBookingUrl);

      // Snap-specific: asset tags
      if (eff.assets && (capture.quick_capture_attachments?.length ?? 0) > 0) {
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
          const { error: aErr } = await supabase.from('assets').insert(rows as never);
          if (!aErr) writes += rows.length;
        }
      }

      // Durable receipt: which blocks are now spent, and what they produced.
      const stamp = new Date().toISOString();
      const nextBlocks = { ...appliedBlocks };
      keys.forEach((k) => { if (eff[k]) nextBlocks[k] = { at: stamp, engine: mode }; });
      const nextOutputs: Record<string, unknown> = {
        ...((capture.applied_outputs ?? {}) as Record<string, unknown>),
        ...(bookingUrl || newBookingUrl ? { booking_url: newBookingUrl ?? bookingUrl } : {}),
        ...(result.planOptionId ? { plan_option_id: result.planOptionId } : {}),
        ...(result.findingIds?.length ? { finding_ids: result.findingIds } : {}),
        last_applied_by: providerId,
        last_applied_at: stamp,
        last_engine: mode,
      };

      await supabase.from('quick_captures').update({
        status: 'attached',
        suggested_patient_id: patientId,
        attached_to: { type: 'ai-review', id: capture.id, label: proposal.summary } as never,
        applied_at: appliedAt ?? stamp,
        applied_by: providerId,
        applied_blocks: nextBlocks as never,
        applied_outputs: nextOutputs as never,
      } as never).eq('id', capture.id);

      setAppliedBlocks(nextBlocks);
      setAppliedAt(appliedAt ?? stamp);
      setPicks({
        findings: false, plan: false, assets: false, event: false, knowledge: false,
        prescriptions: false, billing: false, followup: false,
      });

      toast.success(`Applied ${writes} update${writes === 1 ? '' : 's'}`);
      onApplied();
      if (!newBookingUrl && !bookingUrl) onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Apply failed');
    } finally {
      setApplying(false);
    }
  };


  const money = (amount?: number, currency?: string) =>
    `${(currency || '').trim().toUpperCase() || 'USD'} ${Number(amount ?? 0).toFixed(2)}`;

  const hasAnyBlock = !!(
    proposal?.findings?.length || proposal?.plan_suggestions?.length ||
    proposal?.prescriptions?.length || Number(proposal?.billing?.total_amount ?? 0) > 0 ||
    Number(proposal?.followup?.days ?? 0) > 0 || proposal?.event_note
  );


  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" />
            Review capture
            <Badge variant={mode === 'rule' ? 'secondary' : 'default'} className="text-[9px]">
              {mode === 'rule' ? 'No AI credits used' : 'AI assisted'}
            </Badge>
          </DialogTitle>
          <DialogDescription className="text-xs">
            {mode === 'rule'
              ? 'Read with your practice vocabulary on this device — free. Tick what to apply; nothing is written until you confirm.'
              : 'Read by the AI model (uses credits). Tick what to apply; nothing is written until you confirm.'}
          </DialogDescription>
        </DialogHeader>

        {loading && (
          <div className="py-12 flex flex-col items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
            {mode === 'rule' ? 'Matching your vocabulary…' : 'Asking the AI model…'}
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
                {matchedTrace.length > 0 && (
                  <ul className="mt-1.5 space-y-0.5 text-[10px] text-muted-foreground">
                    {matchedTrace.slice(0, 8).map((m, i) => <li key={i}>· {m}</li>)}
                  </ul>
                )}
              </div>

              {appliedCount > 0 && (
                <div className="rounded-md border border-primary/40 bg-primary/5 p-2 text-xs space-y-1">
                  <p className="font-medium flex items-center gap-1"><CheckCircle2 className="h-3.5 w-3.5 text-primary" /> Already saved from this capture</p>
                  <p className="text-[11px] text-muted-foreground">
                    {Object.keys(appliedBlocks).map((k) => BLOCK_LABELS[k] ?? k).join(' · ')}
                    {appliedAt ? ` — ${new Date(appliedAt).toLocaleString('en-GB')}` : ''}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Saved items are locked, so reviewing again cannot create a second invoice, payment, plan or booking link. Tick only what is still unsaved to add it.
                  </p>
                </div>
              )}

              {mode === 'rule' && !hasAnyBlock && (
                <div className="rounded-md border border-dashed p-2 text-xs text-muted-foreground space-y-2">
                  <p>Nothing matched your vocabulary in this capture. You can still attach it to a project, or try the AI read.</p>
                  <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => setMode('ai')}>
                    <Sparkles className="h-3 w-3 mr-1" /> Try AI read (uses credits)
                  </Button>
                </div>
              )}


              {/* Project identity — always shown, never auto-applied. */}
              <div className="rounded-md border p-2 space-y-2">
                <p className="text-[11px] uppercase tracking-wide text-muted-foreground flex items-center gap-1">
                  <UserCheck className="h-3.5 w-3.5" /> Project
                </p>
                {confirmedPatient ? (
                  <div className="flex items-center gap-2 flex-wrap text-xs">
                    <span className="font-medium">{confirmedPatient.patient_name}</span>
                    {confirmedPatient.activeLabel && <Badge variant="outline" className="text-[9px]">{confirmedPatient.activeLabel}</Badge>}
                    <Badge className="text-[9px]">Confirmed</Badge>
                    {appliedCount === 0 && (
                      <Button size="sm" variant="ghost" className="h-6 text-[11px]" onClick={() => setConfirmedPatient(null)}>Change</Button>
                    )}
                    {appliedCount > 0 && <span className="text-[10px] text-muted-foreground">Locked — records were already saved here</span>}

                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className="text-xs text-muted-foreground">
                      {matches.length
                        ? 'Projects mentioned in this capture — confirm the right one, search, or create a new one.'
                        : spokenName ? <>Heard “{spokenName}” but no project you can open matches. Search or create a new one.</> : 'No project mentioned. Search for one below.'}
                    </p>
                    {matching && <p className="text-[11px] text-muted-foreground flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" /> Searching…</p>}
                    {[...matches, ...searchRows.filter((s) => !matches.some((m) => m.id === s.id))].map((m) => (
                      <div key={m.id} className="flex items-center justify-between gap-2 rounded border p-1.5">
                        <span className="text-xs flex items-center gap-1.5 flex-wrap min-w-0">
                          <span className="font-medium break-words">{m.patient_name}</span>
                          {m.activeLabel && <Badge variant="outline" className="text-[9px]">{m.activeLabel}</Badge>}
                        </span>
                        <Button size="sm" variant="outline" className="h-6 text-[11px] shrink-0" onClick={() => setConfirmedPatient(m)}>This one</Button>
                      </div>
                    ))}
                    <Input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search your projects…"
                      className="h-8 text-xs"
                    />
                    {canCreateProject && (search.trim().length >= 2 || spokenName) && (
                      <Button size="sm" variant="secondary" className="h-7 text-[11px]" onClick={() => createNewProject(search.trim().length >= 2 ? search.trim() : spokenName)} disabled={creating}>
                        {creating && <Loader2 className="h-3 w-3 mr-1 animate-spin" />} Create new project “{search.trim().length >= 2 ? search.trim() : spokenName}”
                      </Button>
                    )}
                  </div>
                )}
              </div>

              {proposal.findings?.length ? (
                <Block icon={Stethoscope} title="Findings" picked={picks.findings} applied={isApplied('findings')} onToggle={() => toggle('findings')}>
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
                <Block icon={ClipboardList} title="Treatment plan suggestion" picked={picks.plan} applied={isApplied('plan')} onToggle={() => toggle('plan')}>
                  {proposal.plan_suggestions.map((p, i) => (
                    <div key={i} className="text-xs">
                      <p className="font-medium">{p.option_name}</p>
                      <ul className="ml-3 list-disc">
                        {p.procedures.map((pr, j) => (
                          <li key={j}>
                            {pr.procedure_name}{pr.tooth_numbers?.length ? ` (${pr.tooth_numbers.join(',')})` : ''}{pr.fee ? ` · ${pr.fee}` : ''}{pr.units ? ` × ${pr.units}` : ''}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </Block>
              ) : null}

              {proposal.prescriptions?.length ? (
                <Block icon={Pill} title="Prescription" picked={picks.prescriptions} applied={isApplied('prescriptions')} onToggle={() => toggle('prescriptions')}>
                  <ul className="text-xs space-y-0.5">
                    {proposal.prescriptions.map((p, i) => (
                      <li key={i}>
                        <span className="font-medium">{p.medication}</span>
                        {[p.dosage, p.frequency, p.duration, p.instructions].filter(Boolean).length
                          ? <span className="text-muted-foreground"> · {[p.dosage, p.frequency, p.duration, p.instructions].filter(Boolean).join(' · ')}</span>
                          : null}
                      </li>
                    ))}
                  </ul>
                </Block>
              ) : null}

              {Number(proposal.billing?.total_amount ?? 0) > 0 ? (
                <Block icon={Receipt} title="Billing" picked={picks.billing} applied={isApplied('billing')} onToggle={() => toggle('billing')}>
                  <p className="text-xs">
                    Invoice {money(proposal.billing?.total_amount, proposal.billing?.currency)}
                    {Number(proposal.billing?.paid_amount ?? 0) > 0
                      ? ` · paid ${money(proposal.billing?.paid_amount, proposal.billing?.currency)} by ${proposal.billing?.payment_method || 'cash'}`
                      : ''}
                  </p>
                  <p className="text-[10px] text-muted-foreground mt-1">
                    Saved as a draft invoice. The exchange rate in force at save time is stored on the invoice.
                  </p>
                </Block>
              ) : null}

              {Number(proposal.followup?.days ?? 0) > 0 ? (
                <Block icon={CalendarClock} title="Follow-up" picked={picks.followup} applied={isApplied('followup')} onToggle={() => toggle('followup')}>
                  <p className="text-xs">
                    In {proposal.followup?.days} day{proposal.followup?.days === 1 ? '' : 's'}
                    {proposal.followup?.purpose ? ` — ${proposal.followup.purpose}` : ''}
                  </p>
                  <p className="text-[10px] text-muted-foreground mt-1">
                    Creates a booking link to share, so the patient picks a free slot. No time is booked automatically.
                  </p>
                </Block>
              ) : null}

              {proposal.asset_tags?.length && (capture.quick_capture_attachments?.length ?? 0) > 0 ? (
                <Block icon={FolderOpen} title={`Asset tags · ${capture.quick_capture_attachments?.length ?? 0} file(s)`} picked={picks.assets} applied={isApplied('assets')} onToggle={() => toggle('assets')}>
                  <div className="flex flex-wrap gap-1">
                    {proposal.asset_tags.map((t) => <Badge key={t} variant="secondary" className="text-[10px]">{t}</Badge>)}
                  </div>
                </Block>
              ) : null}

              {proposal.event_note ? (
                <Block icon={Activity} title="Timeline note" picked={picks.event} applied={isApplied('event')} onToggle={() => toggle('event')}>
                  <p className="text-xs">{proposal.event_note}</p>
                </Block>
              ) : null}

              {proposal.kb_candidate?.is_generic ? (
                <Block icon={BookOpen} title="Knowledge candidate (generic, no patient data)" picked={picks.knowledge} applied={isApplied('knowledge')} onToggle={() => toggle('knowledge')}>
                  <p className="font-medium text-xs">{proposal.kb_candidate.title}</p>
                  <p className="text-xs text-muted-foreground">{proposal.kb_candidate.summary}</p>
                  <p className="text-[10px] text-muted-foreground mt-1">Admin approval still required before publish.</p>
                </Block>
              ) : null}

              {bookingUrl ? (
                <div className="rounded-md border border-primary/40 bg-primary/5 p-2 space-y-1.5">
                  <p className="text-xs font-medium">Follow-up booking link</p>
                  <p className="text-[11px] break-all text-muted-foreground">{bookingUrl}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" className="h-7 text-[11px]"
                      onClick={() => { navigator.clipboard?.writeText(bookingUrl); toast.success('Link copied'); }}>
                      <Copy className="h-3 w-3 mr-1" /> Copy link
                    </Button>
                    <Button size="sm" variant="outline" className="h-7 text-[11px]"
                      onClick={() => {
                        const days = Number(proposal?.followup?.days ?? 0);
                        const who = confirmedPatient?.patient_name ?? 'there';
                        const when = days > 0 ? ` in ${days} day${days === 1 ? '' : 's'}` : '';
                        navigator.clipboard?.writeText(
                          `Hello ${who}, a follow-up visit is recommended${when}. Please pick a time that suits you here: ${bookingUrl}`,
                        );
                        toast.success('Message copied');
                      }}>
                      <Copy className="h-3 w-3 mr-1" /> Copy message for patient
                    </Button>
                  </div>
                  <p className="text-[10px] text-muted-foreground">Nothing is sent automatically — paste it wherever you message the patient. The link stays on this capture in your inbox.</p>
                </div>
              ) : null}

            </div>
          </ScrollArea>
        )}

        <DialogFooter className="gap-2 sm:justify-between">
          <div className="flex items-center gap-2">
            {mode === 'rule' && hasAnyBlock && !loading && (
              <Button variant="outline" size="sm" className="h-8 text-[11px]" onClick={() => setMode('ai')} disabled={applying}>
                <Sparkles className="h-3 w-3 mr-1" /> Deep AI read
              </Button>
            )}
            {mode === 'ai' && !loading && (
              <Button variant="outline" size="sm" className="h-8 text-[11px]" onClick={() => setMode('rule')} disabled={applying}>
                Free read
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={applying}>
            {bookingUrl ? 'Close' : 'Cancel'}
          </Button>

          <Button
            onClick={apply}
            disabled={!proposal || applying || !canApplyCapture || !confirmedPatient}
            title={!canApplyCapture ? 'You do not have permission to apply captures' : !confirmedPatient ? 'Confirm the project first' : undefined}
          >
            {applying && <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />} Apply selected
          </Button>
          </div>
        </DialogFooter>

      </DialogContent>
    </Dialog>
  );
}

function Block({
  icon: Icon, title, picked, onToggle, applied, children,
}: { icon: typeof Stethoscope; title: string; picked: boolean; onToggle: () => void; applied?: boolean; children: React.ReactNode }) {
  return (
    <div className={`rounded-md border p-2 space-y-1.5 ${applied ? 'bg-muted/40 border-primary/30' : picked ? 'bg-primary/5 border-primary/40' : 'bg-card'}`}>
      <label className={`flex items-center gap-2 ${applied ? 'cursor-default' : 'cursor-pointer'}`}>
        <Checkbox checked={applied ? true : picked} disabled={applied} onCheckedChange={onToggle} />
        <Icon className="h-3.5 w-3.5 text-primary" />
        <span className="text-xs font-medium">{title}</span>
        {applied && (
          <Badge variant="outline" className="text-[9px] gap-0.5">
            <CheckCircle2 className="h-2.5 w-2.5" /> Saved
          </Badge>
        )}
      </label>
      <div className="pl-6">{children}</div>
    </div>
  );
}

