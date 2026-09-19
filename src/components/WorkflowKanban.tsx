/**
 * WorkflowKanban — generic Kanban for clinical / design / production / dispatch
 * lanes (Round 6 Batch 4).
 *
 * Reads from a WorkflowLane config + applies permission gating for both
 * visibility (view) and drag-drop (edit). Every transition writes audit_logs
 * via logAction, then notifyRecipients fans out to subscribers.
 *
 * Scope: this is intentionally simpler than GlobalKanban's plan/case views —
 * we render a flat board for one lane at a time and let GlobalKanban host the
 * lane switcher.
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { DragDropContext, Droppable, Draggable, DropResult } from '@hello-pangea/dnd';
import { toast } from 'sonner';
import { Calendar, User, Stethoscope } from 'lucide-react';
import { formatDate } from '@/lib/utils';
import { usePermissions } from '@/hooks/usePermissions';
import { useAuth } from '@/hooks/useAuth';
import { logAction } from '@/lib/audit';
import { WorkflowLane } from '@/lib/workflow-lanes';
import KanbanTransferPopover from '@/components/kanban/KanbanTransferPopover';
import CardHistoryDrawer from '@/components/kanban/CardHistoryDrawer';
import { EntityKind } from '@/lib/kanban-transfer';
import RelationalChip from '@/components/RelationalChip';
import { evaluateMove, CRITICAL_DESTS } from '@/lib/critical-transitions';
import { logStateChange, StateChangeEntity } from '@/lib/state-change';
import ReasonDialog from '@/components/ReasonDialog';

interface Card {
  id: string;
  status: string;
  patient_id?: string | null;
  patient_name?: string;
  display_id?: string | null;
  doctor_name?: string | null;
  arch?: string | null;
  job_type?: string | null;
  expected_ship_date?: string | null;
  due_date?: string | null;
  plan_name?: string | null;
  plan_id?: string | null;
  phase_name?: string | null;
  finding_description?: string | null;
  severity?: string | null;
  raw: any;
}

interface Props {
  lane: WorkflowLane;
  search?: string;
}

export default function WorkflowKanban({ lane, search }: Props) {
  const { user } = useAuth();
  const { can } = usePermissions();
  const navigate = useNavigate();
  const [cards, setCards] = useState<Card[]>([]);
  const [loading, setLoading] = useState(true);
  const [historyCard, setHistoryCard] = useState<{ kind: EntityKind; id: string; title?: string } | null>(null);
  const canView = can(lane.view.module, lane.view.action);
  const canEdit = can(lane.edit.module, lane.edit.action);
  const cardKind: EntityKind = lane.table === 'production_jobs'
    ? 'production_job'
    : lane.table === 'clinical_findings'
    ? 'clinical_finding'
    : lane.table === 'invoices'
    ? 'invoice'
    : 'appointment';
  const [pendingMove, setPendingMove] = useState<{ card: Card; from: string; to: string; backward: boolean } | null>(null);

  useEffect(() => {
    if (!canView) { setCards([]); setLoading(false); return; }
    let cancelled = false;
    (async () => {
      setLoading(true);
      if (lane.table === 'production_jobs') {
        const { data: jobs } = await supabase
          .from('production_jobs')
          .select('id, display_id, current_stage, status, patient_id, job_type, arch, expected_ship_date, due_date, treatment_plan_id, phase_id, created_at')
          .eq('is_deleted', false)
          .neq('status', 'cancelled')
          .order('created_at', { ascending: false })
          .limit(200);
        const ids = Array.from(new Set((jobs || []).map((j: any) => j.patient_id).filter(Boolean)));
        const planIds = Array.from(new Set((jobs || []).map((j: any) => j.treatment_plan_id).filter(Boolean)));
        const phaseIds = Array.from(new Set((jobs || []).map((j: any) => j.phase_id).filter(Boolean)));
        const [{ data: pats }, { data: plans }, { data: phases }] = await Promise.all([
          ids.length
            ? supabase.from('patients').select('id, patient_name, doctor_name').in('id', ids).is('archived_at', null).limit(500)
            : Promise.resolve({ data: [] as any[] }),
          planIds.length
            ? supabase.from('treatment_plans').select('id, plan_name').in('id', planIds).eq('is_deleted', false).limit(500)
            : Promise.resolve({ data: [] as any[] }),
          phaseIds.length
            ? supabase.from('phases').select('id, phase_name').in('id', phaseIds)
            : Promise.resolve({ data: [] as any[] }),
        ]);
        const pmap = new Map((pats || []).map((p: any) => [p.id, p]));
        const planMap = new Map((plans || []).map((p: any) => [p.id, p.plan_name]));
        const phaseMap = new Map((phases || []).map((p: any) => [p.id, p.phase_name]));
        if (cancelled) return;
        setCards((jobs || []).map((j: any) => ({
          id: j.id,
          status: j.current_stage || 'queued',
          patient_id: j.patient_id,
          patient_name: pmap.get(j.patient_id)?.patient_name || '—',
          doctor_name: pmap.get(j.patient_id)?.doctor_name,
          display_id: j.display_id,
          arch: j.arch,
          job_type: j.job_type,
          expected_ship_date: j.expected_ship_date,
          due_date: j.due_date,
          plan_name: planMap.get(j.treatment_plan_id) || null,
          plan_id: j.treatment_plan_id || null,
          phase_name: phaseMap.get(j.phase_id) || null,
          raw: j,
        })));
      } else if (lane.table === 'clinical_findings') {
        // clinical_findings lane
        const { data: findings } = await supabase
          .from('clinical_findings')
          .select('id, status, patient_id, finding_description, severity, created_at')
          .eq('is_deleted', false)
          .order('created_at', { ascending: false })
          .limit(200);
        const ids = Array.from(new Set((findings || []).map((f: any) => f.patient_id).filter(Boolean)));
        const { data: pats } = ids.length
          ? await supabase.from('patients').select('id, patient_name, doctor_name').in('id', ids).is('archived_at', null).limit(500)
          : { data: [] as any[] };
        const pmap = new Map((pats || []).map((p: any) => [p.id, p]));
        if (cancelled) return;
        setCards((findings || []).map((f: any) => ({
          id: f.id,
          status: f.status || 'new',
          patient_id: f.patient_id,
          patient_name: pmap.get(f.patient_id)?.patient_name || '—',
          doctor_name: pmap.get(f.patient_id)?.doctor_name,
          finding_description: f.finding_description,
          severity: f.severity,
          raw: f,
        })));
      } else if (lane.table === 'invoices') {
        const { data: invs } = await supabase
          .from('invoices')
          .select('id, status, patient_id, patient_name, invoice_number, amount_usd, balance_due, due_date, created_at')
          .eq('is_deleted', false)
          .order('created_at', { ascending: false })
          .limit(200);
        if (cancelled) return;
        setCards((invs || []).map((i: any) => ({
          id: i.id,
          status: i.status || 'draft',
          patient_id: i.patient_id,
          patient_name: i.patient_name || '—',
          display_id: i.invoice_number || null,
          finding_description: `Total $${Number(i.amount_usd || 0).toFixed(0)} · Balance $${Number(i.balance_due || 0).toFixed(0)}`,
          due_date: i.due_date,
          raw: i,
        })));
      } else if (lane.table === 'appointments') {
        const { data: appts } = await supabase
          .from('appointments')
          .select('id, status, patient_id, type, appointment_date, duration_minutes, notes')
          .eq('is_deleted', false)
          .order('appointment_date', { ascending: false })
          .limit(200);
        const ids = Array.from(new Set((appts || []).map((a: any) => a.patient_id).filter(Boolean)));
        const { data: pats } = ids.length
          ? await supabase.from('patients').select('id, patient_name, doctor_name').in('id', ids).is('archived_at', null).limit(500)
          : { data: [] as any[] };
        const pmap = new Map((pats || []).map((p: any) => [p.id, p]));
        if (cancelled) return;
        setCards((appts || []).map((a: any) => ({
          id: a.id,
          status: a.status || 'scheduled',
          patient_id: a.patient_id,
          patient_name: pmap.get(a.patient_id)?.patient_name || '—',
          doctor_name: pmap.get(a.patient_id)?.doctor_name,
          job_type: a.type || null,
          due_date: a.appointment_date,
          finding_description: a.notes || null,
          raw: a,
        })));
      }
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [lane.id, canView]);

  const filtered = useMemo(() => {
    if (!search) return cards;
    const q = search.toLowerCase();
    return cards.filter((c) =>
      (c.patient_name || '').toLowerCase().includes(q) ||
      (c.display_id || '').toLowerCase().includes(q) ||
      (c.finding_description || '').toLowerCase().includes(q),
    );
  }, [cards, search]);

  const columnsData = useMemo(() => {
    const map: Record<string, Card[]> = {};
    lane.columns.forEach((col) => { map[col.id] = []; });
    for (const c of filtered) (map[c.status] ??= []).push(c);
    return map;
  }, [filtered, lane.columns]);

  const performMove = async (
    card: Card, oldStatus: string, newStatus: string, reason?: string,
  ) => {
    // Optimistic update
    setCards((prev) => prev.map((c) => c.id === card.id ? { ...c, status: newStatus } : c));

    const update: any = { [lane.statusField]: newStatus };
    const { error } = await (supabase.from(lane.table) as any).update(update).eq('id', card.id);
    if (error) {
      setCards((prev) => prev.map((c) => c.id === card.id ? { ...c, status: oldStatus } : c));
      toast.error('Failed to move card');
      throw error;
    }

    // Always log to audit
    await logAction({
      action: 'kanban_move',
      target_type: lane.table,
      target_id: card.id,
      target_name: card.patient_name || card.id,
      user_id: user?.id || '',
      user_name: user?.email || user?.user_metadata?.display_name || '',
      old_value: oldStatus,
      new_value: newStatus,
      details: `${lane.label} kanban moved ${oldStatus} → ${newStatus}${reason ? ` · ${reason}` : ''}`,
      severity: reason ? 'critical' : 'normal',
    });

    // Reason-bearing critical moves also write to patient timeline + notifications
    if (reason) {
      try {
        await logStateChange({
          entity_type: cardKind as StateChangeEntity,
          entity_id: card.id,
          patient_id: card.patient_id ?? null,
          action: 'kanban_move',
          reason,
          old_value: oldStatus,
          new_value: newStatus,
          link: lane.table === 'invoices'
            ? `/billing?invoice=${card.id}`
            : lane.table === 'appointments' && card.patient_id
            ? `/appointments?patient=${card.patient_id}`
            : lane.table === 'production_jobs'
            ? `/production/job/${card.id}`
            : card.patient_id ? `/patient/${card.patient_id}` : null,
        });
      } catch (e) { console.warn('logStateChange failed', e); }
    }

    toast.success(`Moved to ${lane.columns.find((c) => c.id === newStatus)?.title || newStatus}`);
  };

  const onDragEnd = async (result: DropResult) => {
    if (!canEdit) { toast.error('You do not have permission to move cards on this lane'); return; }
    const { destination, draggableId } = result;
    if (!destination) return;
    const card = cards.find((c) => c.id === draggableId);
    if (!card || card.status === destination.droppableId) return;
    const newStatus = destination.droppableId;
    const oldStatus = card.status;

    const decision = evaluateMove(lane, oldStatus, newStatus);
    if (decision.critical) {
      setPendingMove({ card, from: oldStatus, to: newStatus, backward: decision.backward });
      return;
    }

    try { await performMove(card, oldStatus, newStatus); } catch { /* handled */ }
  };

  if (!canView) {
    return <p className="text-center py-10 text-sm text-muted-foreground">You do not have access to the {lane.label} lane.</p>;
  }
  if (loading) return <p className="text-center py-10 text-muted-foreground">Loading…</p>;

  return (
    <DragDropContext onDragEnd={onDragEnd}>
      <div className="flex gap-4 overflow-x-auto pb-4 min-h-[400px] md:min-h-[600px] snap-x snap-mandatory md:snap-none">
        {lane.columns.map((column) => (
          <div key={column.id} className="flex-shrink-0 w-72 sm:w-80 snap-start flex flex-col gap-3">
            <div className="flex items-center gap-2 px-2">
              <div className={`w-2 h-2 rounded-full ${column.color}`} />
              <h3 className="font-semibold text-sm">{column.title}</h3>
              <Badge variant="secondary" className="text-[10px] px-1.5 h-4">{columnsData[column.id]?.length || 0}</Badge>
            </div>
            <Droppable droppableId={column.id}>
              {(provided, snapshot) => (
                <div
                  {...provided.droppableProps}
                  ref={provided.innerRef}
                  className={`flex-1 rounded-lg border border-dashed p-2 transition-colors ${
                    snapshot.isDraggingOver ? 'bg-accent/50 border-accent' : 'bg-muted/30 border-border/50'
                  }`}
                >
                  <div className="space-y-2">
                    {columnsData[column.id]?.map((c, index) => (
                      <Draggable key={c.id} draggableId={c.id} index={index} isDragDisabled={!canEdit}>
                        {(provided, snapshot) => (
                          <Card
                            ref={provided.innerRef}
                            {...provided.draggableProps}
                            {...provided.dragHandleProps}
                            className={`shadow-xs hover:shadow-md transition-shadow cursor-pointer ${
                              snapshot.isDragging ? 'ring-2 ring-primary' : ''
                            }`}
                            onClick={() => {
                              if (lane.table === 'production_jobs') navigate(`/production/job/${c.id}`);
                              else if (lane.table === 'invoices') navigate(`/billing?invoice=${c.id}`);
                              else if (lane.table === 'appointments' && c.patient_id) navigate(`/appointments?patient=${c.patient_id}`);
                              else if (c.patient_id) navigate(`/patient/${c.patient_id}`);
                            }}
                          >
                            <CardContent className="p-3 space-y-2">
                              <div className="flex items-center justify-between gap-1">
                                <div className="flex items-center gap-1 min-w-0 flex-1">
                                  {c.patient_id ? (
                                    <RelationalChip
                                      type="patient"
                                      id={c.patient_id}
                                      label={c.patient_name || '—'}
                                      variant="secondary"
                                      className="font-bold text-xs max-w-full"
                                    />
                                  ) : (
                                    <h4 className="font-bold text-sm truncate">{c.patient_name}</h4>
                                  )}
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  {c.display_id && (
                                  <RelationalChip
                                    type={cardKind === 'production_job' ? 'production_job' : 'case'}
                                    id={c.id}
                                    label={c.display_id}
                                    className="text-[9px] uppercase"
                                  />
                                  )}
                                  <KanbanTransferPopover
                                    kind={cardKind}
                                    id={c.id}
                                    patientId={c.patient_id}
                                    currentStatus={c.status}
                                    columns={lane.columns.map(col => ({ id: col.id, title: col.title }))}
                                    criticalStatuses={(CRITICAL_DESTS[lane.id] || [])}
                                    disabled={!canEdit}
                                    onMoved={(next) => setCards(prev => prev.map(x => x.id === c.id ? { ...x, status: next } : x))}
                                    onOpenHistory={() => setHistoryCard({ kind: cardKind, id: c.id, title: c.patient_name })}
                                  />
                                </div>
                              </div>
                              {c.finding_description && (
                                <p className="text-[11px] text-muted-foreground line-clamp-2">{c.finding_description}</p>
                              )}
                              <div className="flex flex-wrap gap-1">
                                {(CRITICAL_DESTS[lane.id] || []).includes(c.status) && (
                                  <Badge variant="outline" className="text-[9px] uppercase border-destructive text-destructive">⚠ {c.status.replace('_',' ')}</Badge>
                                )}
                                {c.job_type && <Badge variant="outline" className="text-[9px]">{c.job_type}</Badge>}
                                {c.arch && <Badge variant="outline" className="text-[9px] uppercase">{c.arch}</Badge>}
                                {c.phase_name && (
                                  <Badge variant="outline" className="text-[9px] border-primary/40 text-primary">Phase: {c.phase_name}</Badge>
                                )}
                                {c.plan_name && (
                                  c.plan_id ? (
                                    <RelationalChip
                                      type="plan"
                                      id={c.plan_id}
                                      label={`Plan: ${c.plan_name}`}
                                      className="text-[9px] border-info/30 text-info"
                                    />
                                  ) : (
                                    <Badge variant="outline" className="text-[9px] border-info/30 text-info">Plan: {c.plan_name}</Badge>
                                  )
                                )}
                                {c.severity && (
                                  <Badge
                                    variant="outline"
                                    className={`text-[9px] uppercase ${
                                      c.severity === 'high' ? 'border-destructive text-destructive' :
                                      c.severity === 'medium' ? 'border-warning/30 text-warning' : ''
                                    }`}
                                  >
                                    {c.severity}
                                  </Badge>
                                )}
                              </div>
                              <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                                {c.doctor_name && (
                                  <span className="flex items-center gap-1 truncate">
                                    <Stethoscope className="w-3 h-3" />{c.doctor_name}
                                  </span>
                                )}
                                {(c.due_date || c.expected_ship_date) && (
                                  <span className="flex items-center gap-1">
                                    <Calendar className="w-3 h-3" />{formatDate((c.due_date || c.expected_ship_date)!)}
                                  </span>
                                )}
                              </div>
                            </CardContent>
                          </Card>
                        )}
                      </Draggable>
                    ))}
                    {provided.placeholder}
                  </div>
                </div>
              )}
            </Droppable>
          </div>
        ))}
      </div>
      {historyCard && (
        <CardHistoryDrawer
          open={!!historyCard}
          onOpenChange={(o) => !o && setHistoryCard(null)}
          kind={historyCard.kind}
          id={historyCard.id}
          title={historyCard.title}
        />
      )}
      {pendingMove && (
        <ReasonDialog
          open={!!pendingMove}
          onOpenChange={(o) => { if (!o) setPendingMove(null); }}
          title={pendingMove.backward ? 'Reason for moving card backward' : 'Reason for critical move'}
          description={`${pendingMove.card.patient_name || 'Card'} · ${lane.columns.find(c=>c.id===pendingMove.from)?.title} → ${lane.columns.find(c=>c.id===pendingMove.to)?.title}`}
          presetReasons={pendingMove.backward
            ? ['Information was incorrect', 'Patient request', 'QC failed', 'Rework needed']
            : ['Cancelled by patient', 'Voided by admin', 'No-show', 'Returned for rework']}
          confirmLabel="Confirm move"
          destructive
          onConfirm={async (reason) => {
            await performMove(pendingMove.card, pendingMove.from, pendingMove.to, reason);
            setPendingMove(null);
          }}
        />
      )}
    </DragDropContext>
  );
}
