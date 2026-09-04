/**
 * useActionCenter — aggregates "things waiting on me" across the platform.
 *
 * One client-side fan-out (cheaper than a single mega-RPC for now, and avoids
 * touching DB schema in Batch 3). Each source returns ActionItem[] with a
 * uniform shape, then merged + filtered by tab + permission.
 *
 * Sources (all permission-gated):
 *   - approvals  → treatment_plans where status = 'published' (awaiting approve)
 *   - mentions   → plan_remarks / communications referencing me
 *   - assigned   → production_jobs assigned to me, not done
 *   - escalations→ agent_alerts open + overdue invoices/jobs
 *   - quick      → quick_captures pending (current user)
 */
import { useEffect, useMemo, useState, useCallback } from 'react';
import { EXCLUDE_ESTIMATES } from '@/lib/invoice-scope';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from './useAuth';
import { useImpersonation } from './useImpersonation';
import { usePermissions } from './usePermissions';

export type ActionKind =
  | 'plan_approval'
  | 'mention_remark'
  | 'mention_message'
  | 'assigned_job'
  | 'overdue_invoice'
  | 'overdue_job'
  | 'agent_alert'
  | 'quick_capture';

export type ActionTab =
  | 'all' | 'approvals' | 'comments' | 'mentions' | 'assigned' | 'escalations' | 'captures';

export interface ActionItem {
  id: string;                // unique key = `${kind}:${entityId}`
  kind: ActionKind;
  title: string;
  subtitle?: string;
  createdAt: string;         // iso
  link?: string;             // internal route to open
  entityId: string;
  entityType: string;
  patientId?: string | null;
  /** Module + action that gates inline operate buttons. */
  permission?: { module: import('./usePermissions').PermModule; action: import('./usePermissions').PermAction };
  /** Inline actions surfaced on the row (only render if permitted). */
  inline?: Array<'approve' | 'reject' | 'comment' | 'open'>;
  meta?: Record<string, unknown>;
}

const tabFor = (k: ActionKind): ActionTab[] => {
  switch (k) {
    case 'plan_approval': return ['approvals'];
    case 'mention_remark': return ['comments', 'mentions'];
    case 'mention_message': return ['comments', 'mentions'];
    case 'assigned_job': return ['assigned'];
    case 'overdue_invoice': return ['escalations'];
    case 'overdue_job': return ['escalations'];
    case 'agent_alert': return ['escalations'];
    case 'quick_capture': return ['captures'];
  }
};

export function useActionCenter(tab: ActionTab) {
  const { user } = useAuth();
  const { isImpersonating, impersonatedUserId } = useImpersonation();
  const { can } = usePermissions();
  const uid = isImpersonating ? impersonatedUserId : user?.id;

  const [items, setItems] = useState<ActionItem[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!uid) { setItems([]); setLoading(false); return; }
    setLoading(true);

    const collected: ActionItem[] = [];

    // 1. Plan approvals (published, not yet approved/rejected)
    if (can('clinical', 'view') || can('design', 'view')) {
      const { data } = await supabase
        .from('treatment_plans')
        .select('id, plan_name, status, updated_at, phase_id, phases!inner(patient_id, patients!inner(patient_name))')
        .in('status', ['published', 'awaiting_approval'])
        .eq('is_deleted', false)
        .order('updated_at', { ascending: false })
        .limit(50);
      for (const p of (data || []) as any[]) {
        const patientId = p.phases?.patient_id;
        const patientName = p.phases?.patients?.patient_name || 'Patient';
        collected.push({
          id: `plan_approval:${p.id}`,
          kind: 'plan_approval',
          title: `Plan "${p.plan_name || 'Untitled'}" awaiting approval`,
          subtitle: `${patientName} · ${new Date(p.updated_at).toLocaleString('en-GB')}`,
          createdAt: p.updated_at,
          link: patientId ? `/patient/${patientId}#phase-${p.phase_id}` : undefined,
          entityId: p.id,
          entityType: 'treatment_plan',
          patientId,
          permission: { module: 'clinical', action: 'approve' },
          inline: ['open', 'approve', 'reject', 'comment'],
        });
      }
    }

    // 2. Mentions in plan_remarks (last 30d) — naive: any remark on plans I co-own
    if (can('clinical', 'view')) {
      const { data } = await supabase
        .from('plan_remarks')
        .select('id, plan_id, remark_text, user_id, created_at')
        .neq('user_id', uid)
        .gte('created_at', new Date(Date.now() - 30 * 86400000).toISOString())
        .order('created_at', { ascending: false })
        .limit(30);
      for (const r of (data || []) as any[]) {
        collected.push({
          id: `mention_remark:${r.id}`,
          kind: 'mention_remark',
          title: 'New remark on a plan',
          subtitle: (r.remark_text || '').slice(0, 100),
          createdAt: r.created_at,
          link: `/plan/${r.plan_id}`,
          entityId: r.id,
          entityType: 'plan_remark',
          permission: { module: 'clinical', action: 'view' },
          inline: ['open', 'comment'],
        });
      }
    }

    // 3. Direct messages mentioning me as recipient
    if (can('communications', 'view')) {
      const { data } = await supabase
        .from('communications')
        .select('id, subject, message, sender_name, created_at, case_id, recipient_ids, type')
        .neq('type', 'state_change')
        .order('created_at', { ascending: false })
        .limit(30);
      for (const m of (data || []) as any[]) {
        const recipients = Array.isArray(m.recipient_ids) ? m.recipient_ids : [];
        if (!recipients.includes(uid)) continue;
        collected.push({
          id: `mention_message:${m.id}`,
          kind: 'mention_message',
          title: m.subject || 'New message',
          subtitle: `${m.sender_name || 'User'} · ${(m.message || '').slice(0, 80)}`,
          createdAt: m.created_at,
          link: m.case_id ? `/patient/${m.case_id}` : '/messages',
          entityId: m.id,
          entityType: 'communication',
          patientId: m.case_id,
          permission: { module: 'communications', action: 'view' },
          inline: ['open', 'comment'],
        });
      }
    }

    // 4. Production jobs assigned to me
    if (can('production', 'view')) {
      const { data } = await supabase
        .from('production_jobs')
        .select('id, display_id, current_stage, expected_ship_date, status, patient_id, assigned_designer, assigned_technician')
        .eq('is_deleted', false)
        .neq('status', 'completed')
        .or(`assigned_designer.eq.${uid},assigned_technician.eq.${uid}`)
        .limit(50);
      for (const j of (data || []) as any[]) {
        collected.push({
          id: `assigned_job:${j.id}`,
          kind: 'assigned_job',
          title: `Job ${j.display_id || j.id.slice(0, 8)} · ${j.current_stage || 'queued'}`,
          subtitle: `Expected ship: ${j.expected_ship_date || '—'}`,
          createdAt: j.expected_ship_date || new Date().toISOString(),
          link: `/production/job/${j.id}`,
          entityId: j.id,
          entityType: 'production_job',
          patientId: j.patient_id,
          permission: { module: 'production', action: 'edit' },
          inline: ['open'],
        });
      }
    }

    // 5. Overdue invoices
    if (can('invoicing', 'view')) {
      const today = new Date().toISOString().slice(0, 10);
      const { data } = await supabase
        .from('invoices')
        .select('id, invoice_number, display_id, patient_name, balance_due, due_date, status')
        .lt('due_date', today)
        .gt('balance_due', 0)
        .neq('status', 'paid')
        .eq('is_deleted', false)
        .or(EXCLUDE_ESTIMATES)
        .limit(20);
      for (const i of (data || []) as any[]) {
        collected.push({
          id: `overdue_invoice:${i.id}`,
          kind: 'overdue_invoice',
          title: `Overdue invoice ${i.display_id || i.invoice_number || ''}`.trim(),
          subtitle: `${i.patient_name} · Balance ${i.balance_due}`,
          createdAt: i.due_date,
          link: `/billing/${i.id}`,
          entityId: i.id,
          entityType: 'invoice',
          permission: { module: 'invoicing', action: 'edit' },
          inline: ['open'],
        });
      }
    }

    // 6. Agent alerts assigned to me or my role
    {
      const { data } = await supabase
        .from('agent_alerts')
        .select('id, alert_type, summary, severity, created_at, ref_id, ref_table, assignee_user_id')
        .eq('status', 'open')
        .order('created_at', { ascending: false })
        .limit(30);
      for (const a of (data || []) as any[]) {
        if (a.assignee_user_id && a.assignee_user_id !== uid) continue;
        collected.push({
          id: `agent_alert:${a.id}`,
          kind: 'agent_alert',
          title: a.summary || a.alert_type,
          subtitle: `${a.severity} · ${a.alert_type}`,
          createdAt: a.created_at,
          link: a.ref_table === 'patients' && a.ref_id ? `/patient/${a.ref_id}` : undefined,
          entityId: a.id,
          entityType: 'agent_alert',
          permission: { module: 'audit', action: 'view' },
          inline: ['open'],
        });
      }
    }

    // 7. Quick captures (pending) — own
    {
      const { data } = await supabase
        .from('quick_captures' as any)
        .select('id, body_text, created_at, labels')
        .eq('user_id', uid)
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .limit(30);
      for (const c of (data || []) as any[]) {
        collected.push({
          id: `quick_capture:${c.id}`,
          kind: 'quick_capture',
          title: 'Quick capture pending',
          subtitle: (c.body_text || (c.labels || []).join(', ') || 'Untitled').slice(0, 80),
          createdAt: c.created_at,
          link: '/inbox?view=captures',
          entityId: c.id,
          entityType: 'quick_capture',
          permission: { module: 'clinical', action: 'create' },
          inline: ['open'],
        });
      }
    }

    setItems(collected.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    setLoading(false);
  }, [uid, can]);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => {
    if (tab === 'all') return items;
    return items.filter((i) => tabFor(i.kind).includes(tab));
  }, [items, tab]);

  const counts = useMemo(() => {
    const c: Record<ActionTab, number> = {
      all: items.length, approvals: 0, comments: 0, mentions: 0,
      assigned: 0, escalations: 0, captures: 0,
    };
    for (const i of items) for (const t of tabFor(i.kind)) c[t] += 1;
    return c;
  }, [items]);

  return { items: filtered, counts, loading, refresh: load };
}
