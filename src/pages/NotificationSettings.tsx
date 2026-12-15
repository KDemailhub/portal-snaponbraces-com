import { getRouteApi, Link } from '@tanstack/react-router';
import { useState, useEffect } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { supabase } from '@/integrations/supabase/client';
import { sendTransactionalEmail } from '@/lib/send-transactional-email.functions';
import EmailRecoveryPanel from '@/components/EmailRecoveryPanel';
import Header from '@/components/Header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { Plus, Trash2, Save, Send, Info, Search, Archive, RotateCcw } from 'lucide-react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';

interface Template {
  id: string;
  event_type: string;
  title_template: string;
  body_template: string;
  is_email_enabled: boolean;
  is_inapp_enabled?: boolean;
  notify_related_parties?: boolean;
  notify_actor?: boolean;
  notify_admins?: boolean;
  recipient_roles?: string[];
  retired_at?: string | null;
  retired_reason?: string | null;
  superseded_by?: string | null;
}

/** Per-event activity, from public.notification_template_stats(). */
interface EventStat {
  event_type: string;
  bus_events: number;
  last_bus_event: string | null;
  active_rules: number;
}


const ROLE_OPTIONS: { value: string; label: string }[] = [
  { value: 'admin', label: 'Admins' },
  { value: 'coordinator', label: 'Coordinators' },
  { value: 'customer_agent', label: 'Customer agents' },
  { value: 'accounts', label: 'Accounts' },
  { value: 'doctor', label: 'Doctors' },
  { value: 'clinic', label: 'Clinic users' },
  { value: 'lab', label: 'Lab users' },
  { value: 'production', label: 'Production' },
  { value: 'designer', label: 'Designers' },
  { value: 'dispatch', label: 'Dispatch' },
  { value: 'sales', label: 'Sales' },
];

/**
 * Event catalogue. Only events the system can actually produce appear here —
 * a dropdown offering events that can never fire is a trap, not an option.
 *
 *  source 'bus'     — recorded in domain_events by a trigger or service, then
 *                     fanned out by the event dispatcher.
 *  source 'direct'  — sent straight to a user by app code (no event row).
 *  source 'missing' — the user-facing action exists but nothing emits an event
 *                     yet, so a template here cannot fire until it is wired.
 */
type EventSource = 'bus' | 'direct' | 'missing';
const EVENT_TYPES: { value: string; label: string; source: EventSource }[] = [
  // ---- case requests / projects ----
  { value: 'case_request.submitted', label: 'Case request submitted', source: 'bus' },
  { value: 'case_request.converted', label: 'Case request converted to project', source: 'bus' },
  { value: 'case_accepted', label: 'Case accepted', source: 'missing' },
  { value: 'case_rejected', label: 'Case rejected', source: 'missing' },
  { value: 'case_converted', label: 'Case converted (sent by app)', source: 'direct' },
  // ---- treatment plans ----
  { value: 'treatment_plan.approved', label: 'Treatment plan approved', source: 'bus' },
  { value: 'treatment_plan.completed', label: 'Treatment plan completed', source: 'bus' },
  { value: 'treatment_plan_option.executed', label: 'Plan option executed', source: 'bus' },
  { value: 'plan.published', label: 'Plan published', source: 'missing' },
  { value: 'plan_rejected', label: 'Plan rejected', source: 'missing' },
  { value: 'plan_finalized', label: 'Plan finalised', source: 'direct' },
  { value: 'plan_unfinalized', label: 'Plan un-finalised', source: 'direct' },
  { value: 'new_remark', label: 'New remark / comment', source: 'direct' },
  { value: 'mention', label: 'Mentioned in a comment', source: 'direct' },
  // ---- billing ----
  { value: 'invoice.created', label: 'Invoice created', source: 'bus' },
  { value: 'invoice.sent', label: 'Invoice sent', source: 'bus' },
  { value: 'invoice.updated', label: 'Invoice updated', source: 'bus' },
  { value: 'invoice.paid', label: 'Invoice paid', source: 'bus' },
  { value: 'invoice.credited', label: 'Credit note issued', source: 'bus' },
  { value: 'invoice.cancelled', label: 'Invoice cancelled', source: 'bus' },
  { value: 'invoice.overdue', label: 'Invoice overdue', source: 'bus' },
  { value: 'receipt.recorded', label: 'Payment received', source: 'bus' },
  { value: 'expense.recorded', label: 'Expense recorded', source: 'bus' },
  { value: 'estimate.created', label: 'Estimate created', source: 'bus' },
  { value: 'estimate.sent', label: 'Estimate shared with client', source: 'bus' },
  { value: 'estimate.updated', label: 'Estimate updated', source: 'bus' },
  { value: 'estimate.approved', label: 'Estimate approved by client', source: 'bus' },
  { value: 'estimate.rejected', label: 'Estimate declined by client', source: 'bus' },
  // ---- clinical ----
  { value: 'clinical_finding.created', label: 'Clinical finding recorded', source: 'bus' },
  { value: 'consent.signed', label: 'Consent signed', source: 'bus' },
  { value: 'consent_signed', label: 'Consent signed (sent by app)', source: 'direct' },
  { value: 'finding_created', label: 'Finding created (sent by app)', source: 'direct' },
  { value: 'procedure_started', label: 'Procedure started', source: 'direct' },
  { value: 'procedure_completed', label: 'Procedure completed', source: 'direct' },
  { value: 'progress_photo_uploaded', label: 'Progress photo uploaded', source: 'direct' },
  // ---- appointments & booking ----
  { value: 'appointment.confirmed', label: 'Appointment confirmed', source: 'bus' },
  { value: 'appointment.rescheduled', label: 'Appointment rescheduled', source: 'bus' },
  { value: 'appointment.cancelled', label: 'Appointment cancelled', source: 'bus' },
  { value: 'appointment.checked_in', label: 'Patient checked in', source: 'bus' },
  { value: 'appointment.completed', label: 'Appointment completed', source: 'bus' },
  { value: 'appointment.no_show', label: 'No-show', source: 'bus' },
  { value: 'appointment.change_requested', label: 'Appointment change requested', source: 'bus' },
  { value: 'booking_request.received', label: 'Booking request received', source: 'bus' },
  { value: 'booking.approved', label: 'Booking approved', source: 'bus' },
  { value: 'booking_link.minted', label: 'Booking link issued', source: 'bus' },
  { value: 'booking_link.revoked', label: 'Booking link revoked', source: 'bus' },
  { value: 'appointment_created', label: 'Appointment booked (sent by app)', source: 'direct' },
  { value: 'appointment_rescheduled', label: 'Appointment moved (sent by app)', source: 'direct' },
  { value: 'appointment_requested', label: 'Appointment requested (sent by app)', source: 'direct' },
  // ---- production, dispatch, stock ----
  { value: 'job.stage_changed', label: 'Production stage changed', source: 'bus' },
  { value: 'production.stage_changed', label: 'Production stage changed (legacy key)', source: 'bus' },
  { value: 'production.capacity_overload', label: 'Production capacity overload', source: 'bus' },
  { value: 'shipment.created', label: 'Shipment created', source: 'bus' },
  { value: 'shipment.delivered', label: 'Shipment delivered', source: 'bus' },
  { value: 'inventory.low_stock', label: 'Low stock', source: 'bus' },
  { value: 'aligner_lot.production_due', label: 'Aligner lot due for production', source: 'bus' },
  { value: 'aligner_lot.production_started', label: 'Aligner lot in production', source: 'bus' },
  { value: 'aligner_lot.acknowledged', label: 'Aligner lot receipt acknowledged', source: 'bus' },
  { value: 'aligner_lot.handed_over', label: 'Aligner lot handed over', source: 'bus' },
  { value: 'stage_backward', label: 'Stage moved backward (sent by app)', source: 'direct' },
  { value: 'low_stock_alert', label: 'Low stock alert (sent by app)', source: 'direct' },
  { value: 'aligner_team_update', label: 'Aligner team update (sent by app)', source: 'direct' },
  // ---- organisation & people ----
  { value: 'user.role_assigned', label: 'Role assigned', source: 'bus' },
  { value: 'organisation.created', label: 'Organisation created', source: 'bus' },
  { value: 'organisation.updated', label: 'Organisation updated', source: 'bus' },
  { value: 'organisation.module_changed', label: 'Organisation module changed', source: 'bus' },
  { value: 'module.enabled', label: 'Module enabled', source: 'bus' },
  { value: 'module.disabled', label: 'Module disabled', source: 'bus' },
  { value: 'critical_event', label: 'Critical security event', source: 'direct' },
  { value: 'user_registered', label: 'User registered', source: 'missing' },
  // ---- still to be wired ----
  { value: 'new_message', label: 'New message', source: 'missing' },
  { value: 'asset_uploaded', label: 'File uploaded', source: 'missing' },
  { value: 'phase_created', label: 'Phase created', source: 'missing' },
  { value: 'entry_deleted', label: 'Entry deleted', source: 'missing' },
  { value: 'entry_restored', label: 'Entry restored', source: 'missing' },
];

const EVENT_SOURCE: Record<string, EventSource> = Object.fromEntries(
  EVENT_TYPES.map((e) => [e.value, e.source]),
);

/** `recipient_roles` is jsonb — tolerate legacy rows that stored `{}` or null. */
type FilterKey = 'all' | 'has_rule' | 'cannot_fire' | 'never_fired' | 'fired_recently' | 'retired';

const asRoles = (value: unknown): string[] => (Array.isArray(value) ? (value as string[]) : []);

/**
 * Placeholders per event, checked against the fields the payload really carries.
 * `patient_name` is always safe on project-scoped events — it is resolved from
 * the project record at send time even when the payload omits it.
 */
const PLACEHOLDER_MAP: Record<string, string[]> = {
  'case_request.submitted': ['patient_name', 'request_type', 'display_id'],
  'case_request.converted': ['patient_name', 'display_id'],
  case_accepted: ['patient_name'],
  case_rejected: ['patient_name'],
  case_converted: ['patient_name', 'project_name', 'user_name'],
  'treatment_plan.approved': ['patient_name', 'status', 'previous_status'],
  'treatment_plan.completed': ['patient_name', 'status', 'previous_status'],
  'treatment_plan_option.executed': ['triggered_by_procedure'],
  'plan.published': ['patient_name', 'plan_name'],
  plan_rejected: ['patient_name', 'plan_name'],
  plan_finalized: ['patient_name', 'plan_name'],
  plan_unfinalized: ['patient_name', 'plan_name'],
  new_remark: ['patient_name', 'plan_name', 'remark_text', 'user_name'],
  mention: ['patient_name', 'user_name', 'message_text'],
  'invoice.created': ['patient_name', 'invoice_number', 'total', 'balance_due', 'status'],
  'invoice.sent': ['patient_name', 'invoice_number', 'total', 'balance_due', 'status'],
  'invoice.updated': ['patient_name', 'invoice_number', 'total', 'balance_due', 'new_status', 'previous_status'],
  'invoice.paid': ['patient_name', 'invoice_number', 'total', 'balance_due'],
  'invoice.credited': ['invoice_number', 'amount', 'credit_note_number', 'new_balance_due', 'reason'],
  'invoice.cancelled': ['patient_name', 'invoice_number', 'total', 'previous_status'],
  'invoice.overdue': ['patient_name', 'invoice_number', 'balance_due'],
  'receipt.recorded': ['patient_name', 'invoice_number', 'amount', 'payment_method'],
  'expense.recorded': ['amount', 'category'],
  'estimate.created': ['patient_name', 'invoice_number'],
  'estimate.sent': ['patient_name', 'invoice_number'],
  'estimate.updated': ['patient_name', 'total'],
  'estimate.approved': ['patient_name', 'note'],
  'estimate.rejected': ['patient_name', 'note'],
  'clinical_finding.created': ['patient_name', 'severity', 'tooth_numbers', 'icd10_codes'],
  'consent.signed': ['patient_name', 'consent_name'],
  consent_signed: ['patient_name', 'consent_name'],
  finding_created: ['patient_name', 'description', 'teeth'],
  procedure_started: ['patient_name', 'procedure_name'],
  procedure_completed: ['patient_name', 'procedure_name'],
  progress_photo_uploaded: ['patient_name', 'user_name'],
  'appointment.confirmed': ['patient_name', 'date', 'time'],
  'appointment.rescheduled': ['patient_name', 'new_date', 'new_time', 'old_date', 'old_time'],
  'appointment.cancelled': ['patient_name'],
  'appointment.checked_in': ['patient_name'],
  'appointment.completed': ['patient_name'],
  'appointment.no_show': ['patient_name'],
  'appointment.change_requested': ['patient_name', 'reason'],
  'booking_request.received': ['requester_name', 'requester_phone', 'requester_email'],
  'booking.approved': ['requester_name', 'requester_phone', 'decision_note'],
  'booking_link.minted': ['user_name'],
  'booking_link.revoked': ['user_name'],
  appointment_created: ['patient_name', 'date', 'time', 'type'],
  appointment_rescheduled: ['patient_name', 'date', 'time', 'old_date', 'old_time'],
  appointment_requested: ['patient_name', 'date', 'time'],
  'job.stage_changed': ['display_id', 'new_stage', 'previous_stage'],
  'production.stage_changed': ['display_id', 'new_stage'],
  'production.capacity_overload': ['stage', 'job_count'],
  'shipment.created': ['patient_name', 'tracking_number', 'courier_name'],
  'shipment.delivered': ['patient_name', 'tracking_number', 'courier_name'],
  'inventory.low_stock': ['item_name', 'current_stock', 'min_stock'],
  'aligner_lot.production_due': ['patient_name', 'lot_number'],
  'aligner_lot.production_started': ['patient_name', 'lot_number'],
  'aligner_lot.acknowledged': ['patient_name', 'lot_number'],
  'aligner_lot.handed_over': ['patient_name', 'lot_number'],
  stage_backward: ['display_id', 'new_stage', 'user_name'],
  low_stock_alert: ['item_name', 'current_stock', 'min_stock'],
  aligner_team_update: ['patient_name', 'user_name'],
  'user.role_assigned': ['role', 'previous_role'],
  'organisation.created': ['name'],
  'organisation.updated': ['name'],
  'organisation.module_changed': ['name', 'module'],
  'module.enabled': ['module'],
  'module.disabled': ['module'],
  critical_event: ['action', 'user_name', 'target_type', 'target_name', 'details'],
  user_registered: ['display_name', 'email'],
  new_message: ['patient_name', 'message_text', 'sender_name'],
  asset_uploaded: ['patient_name', 'file_name', 'category', 'user_name'],
  phase_created: ['patient_name', 'phase_name', 'user_name'],
  entry_deleted: ['entity_type', 'entity_name', 'user_name'],
  entry_restored: ['entity_type', 'entity_name', 'user_name'],
};

export default function NotificationSettings() {
  const { tab } = getRouteApi('/_shell/notification-settings').useSearch();
  const sendTransactionalEmailFn = useServerFn(sendTransactionalEmail);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [newTemplate, setNewTemplate] = useState({ event_type: '', title_template: '', body_template: '', is_email_enabled: true });
  const [editDrafts, setEditDrafts] = useState<Record<string, Partial<Template>>>({});
  const [testEmailTarget, setTestEmailTarget] = useState('');
  const [sendingTest, setSendingTest] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterKey>('all');
  const [stats, setStats] = useState<Record<string, EventStat>>({});

  useEffect(() => {
    supabase.from('notification_templates').select('*').order('event_type').then(({ data }) => {
      setTemplates(((data || []) as Template[]).map((t) => ({ ...t, recipient_roles: asRoles(t.recipient_roles) })));
    });
    supabase.rpc('notification_template_stats').then(({ data }) => {
      const rows = (data || []) as EventStat[];
      setStats(Object.fromEntries(rows.map((r) => [r.event_type, r])));
    });
  }, []);

  /** Retire, never delete — wording is kept for when the event is wired. */
  const retireTemplate = async (id: string, reason: string) => {
    const patch = { retired_at: new Date().toISOString(), retired_reason: reason };
    const { error } = await supabase.from('notification_templates').update(patch).eq('id', id);
    if (error) { toast.error('Could not retire this template'); return; }
    setTemplates(prev => prev.map(t => t.id === id ? { ...t, ...patch } : t));
    toast.success('Template retired — wording kept');
  };

  const restoreTemplate = async (id: string) => {
    const patch = { retired_at: null, retired_reason: null };
    const { error } = await supabase.from('notification_templates').update(patch).eq('id', id);
    if (error) { toast.error('Could not restore this template'); return; }
    setTemplates(prev => prev.map(t => t.id === id ? { ...t, ...patch } : t));
    toast.success('Template back in use');
  };


  const addTemplate = async () => {
    if (!newTemplate.event_type || !newTemplate.title_template) { toast.error('Fill required fields'); return; }
    const { data, error } = await supabase.from('notification_templates').insert(newTemplate).select().single();
    if (!error && data) {
      setTemplates(prev => [...prev, data as Template]);
      setNewTemplate({ event_type: '', title_template: '', body_template: '', is_email_enabled: true });
      toast.success('Template added');
    } else {
      toast.error('Failed to add template');
    }
  };

  const updateDraft = (id: string, field: string, value: any) => {
    setEditDrafts(prev => ({
      ...prev,
      [id]: { ...(prev[id] || {}), [field]: value },
    }));
  };

  const saveTemplate = async (id: string) => {
    const draft = editDrafts[id];
    if (!draft) return;
    const { error } = await supabase.from('notification_templates').update(draft).eq('id', id);
    if (!error) {
      setTemplates(prev => prev.map(t => t.id === id ? { ...t, ...draft } : t));
      setEditDrafts(prev => { const n = { ...prev }; delete n[id]; return n; });
      toast.success('Template saved');
    } else {
      toast.error('Failed to save');
    }
  };

  const deleteTemplate = async (id: string) => {
    const { error } = await supabase.from('notification_templates').delete().eq('id', id);
    if (!error) {
      setTemplates(prev => prev.filter(t => t.id !== id));
      toast.success('Template deleted');
    }
  };

  const toggleEmailEnabled = async (id: string, value: boolean) => {
    await supabase.from('notification_templates').update({ is_email_enabled: value }).eq('id', id);
    setTemplates(prev => prev.map(t => t.id === id ? { ...t, is_email_enabled: value } : t));
  };

  /** Patch routing/channel columns on a template. Optimistic, then persists. */
  const updateRouting = async (id: string, patch: Partial<Template>) => {
    setTemplates(prev => prev.map(t => t.id === id ? { ...t, ...patch } : t));
    await supabase.from('notification_templates').update(patch as any).eq('id', id);
  };

  const sendTestEmail = async (template: Template) => {
    if (!testEmailTarget) { toast.error('Enter a test email address'); return; }
    setSendingTest(template.id);
    try {
      // Build sample placeholders
      const placeholders = PLACEHOLDER_MAP[template.event_type] || [];
      const sampleData: Record<string, string> = {};
      placeholders.forEach(p => { sampleData[p] = `[Sample ${p.replace(/_/g, ' ')}]`; });

      // Replace placeholders in title and body
      let title = template.title_template;
      let body = template.body_template;
      Object.entries(sampleData).forEach(([key, value]) => {
        const regex = new RegExp(`\\{\\{${key}\\}\\}`, 'g');
        title = title.replace(regex, value);
        body = body.replace(regex, value);
      });

      // Send via transactional email server function
      try {
        const outcome = await sendTransactionalEmailFn({
          data: {
            templateName: 'notification-test',
            recipientEmail: testEmailTarget,
            idempotencyKey: `test-${template.id}-${Date.now()}`,
            templateData: { title, body, event_type: template.event_type },
          },
        });
        if (outcome.success) toast.success(`Test email accepted for sending to ${testEmailTarget}`);
        else toast.error('The test email was not sent. Review Undelivered emails for details.');
      } catch {
        toast.error('Failed to send test email (email service may not be configured yet)');
      }
    } catch {
      toast.error('Failed to send test email');
    } finally {
      setSendingTest(null);
    }
  };

  const getPlaceholdersForType = (eventType: string) => PLACEHOLDER_MAP[eventType] || [];

  const statFor = (eventType: string) => stats[eventType];
  const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;

  /** A template "cannot fire" when nothing listens for its event and the app
   *  has no direct send path for it. */
  const cannotFire = (t: Template) => {
    const st = statFor(t.event_type);
    const source = EVENT_SOURCE[t.event_type];
    if (source === 'direct') return false;
    return (st?.active_rules ?? 0) === 0;
  };

  const visibleTemplates = templates.filter((t) => {
    const q = search.trim().toLowerCase();
    if (q && !`${t.event_type} ${t.title_template} ${t.body_template}`.toLowerCase().includes(q)) return false;
    const st = statFor(t.event_type);
    const retired = Boolean(t.retired_at);
    if (filter === 'retired') return retired;
    if (retired) return false;
    if (filter === 'has_rule') return (st?.active_rules ?? 0) > 0;
    if (filter === 'cannot_fire') return cannotFire(t);
    if (filter === 'never_fired') return (st?.bus_events ?? 0) === 0;
    if (filter === 'fired_recently') {
      return Boolean(st?.last_bus_event) && Date.now() - new Date(st!.last_bus_event!).getTime() < THIRTY_DAYS;
    }
    return true;
  });

  const fmtDate = (iso: string | null | undefined) =>
    iso ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'never';

  const FILTERS: { key: FilterKey; label: string }[] = [
    { key: 'all', label: 'All in use' },
    { key: 'has_rule', label: 'Has an active rule' },
    { key: 'cannot_fire', label: 'Cannot fire' },
    { key: 'never_fired', label: 'Never fired' },
    { key: 'fired_recently', label: 'Fired in last 30 days' },
    { key: 'retired', label: 'Retired' },
  ];

  return (
    <div className="min-h-screen bg-background">
      <Header title="Email & Alert Templates" />
      <main className="container mx-auto px-4 py-6 max-w-2xl space-y-6">
        <nav aria-label="Email settings sections" className="flex flex-wrap gap-2">
          <Link to="/notification-settings" className={`rounded-md border px-3 py-2 text-sm ${tab !== 'undelivered' ? 'bg-primary text-primary-foreground' : ''}`}>Email & Alert Templates</Link>
          <Link to="/notification-settings" search={{ tab: 'undelivered' }} className={`rounded-md border px-3 py-2 text-sm ${tab === 'undelivered' ? 'bg-primary text-primary-foreground' : ''}`}>Undelivered emails</Link>
        </nav>
        {tab === 'undelivered' ? <EmailRecoveryPanel /> : <>
        {/* Test email target - prominent */}
        <Card className="border-primary/30 bg-primary/5">
          <CardContent className="p-3 flex items-center gap-3">
            <Send className="w-4 h-4 text-primary shrink-0" />
            <div className="flex-1">
              <Label className="text-xs font-semibold">Test Email Recipient</Label>
              <p className="text-[10px] text-muted-foreground">Enter your email below to enable "Send Test" buttons on each template</p>
            </div>
            <Input
              value={testEmailTarget}
              onChange={e => setTestEmailTarget(e.target.value)}
              placeholder="your-email@example.com"
              className="h-8 text-xs max-w-xs"
              type="email"
            />
          </CardContent>
        </Card>

        {/* Add Template */}
        <Card>
          <CardHeader><CardTitle className="text-sm">Add New Template</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Event Type</Label>
                <SearchableSelect
                  value={newTemplate.event_type}
                  onValueChange={v => setNewTemplate(p => ({ ...p, event_type: v }))}
                  options={EVENT_TYPES.map(et => ({
                    value: et.value,
                    label: et.label,
                    hint: et.source === 'missing' ? 'not wired yet' : undefined,
                    keywords: et.value,
                  }))}
                  placeholder="Select event..."
                  searchPlaceholder="Search events…"
                  emptyText="No matching event."
                  className="h-8 text-xs"
                />

              </div>
              <div className="space-y-1">
                <Label className="text-xs">Title Template</Label>
                <Input value={newTemplate.title_template} onChange={e => setNewTemplate(p => ({ ...p, title_template: e.target.value }))} placeholder="New case: {{patient_name}}" className="h-8 text-xs" />
              </div>
            </div>
            {newTemplate.event_type && (
              <div className="flex flex-wrap gap-1">
                <span className="text-[10px] text-muted-foreground">Placeholders:</span>
                {getPlaceholdersForType(newTemplate.event_type).map(p => (
                  <Badge key={p} variant="outline" className="text-[9px] h-4 cursor-pointer hover:bg-accent"
                    onClick={() => setNewTemplate(prev => ({ ...prev, body_template: prev.body_template + `{{${p}}}` }))}>
                    {`{{${p}}}`}
                  </Badge>
                ))}
              </div>
            )}
            <div className="space-y-1">
              <Label className="text-xs">Body Template</Label>
              <Textarea value={newTemplate.body_template} onChange={e => setNewTemplate(p => ({ ...p, body_template: e.target.value }))} rows={2} className="text-xs" />
            </div>
            <Button onClick={addTemplate} size="sm" className="gap-1"><Plus className="w-3 h-3" /> Add</Button>
          </CardContent>
        </Card>

        {/* Search + filters — the list is long, so it has to be findable. */}
        <Card>
          <CardContent className="p-3 space-y-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2 top-2.5 text-muted-foreground" />
              <Input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search by event name, title or message text..."
                className="h-8 text-xs pl-7"
              />
            </div>
            <div className="flex flex-wrap gap-1">
              {FILTERS.map(f => (
                <Button
                  key={f.key}
                  size="sm"
                  variant={filter === f.key ? 'default' : 'outline'}
                  className="h-6 text-[10px] px-2"
                  onClick={() => setFilter(f.key)}
                >
                  {f.label}
                </Button>
              ))}
            </div>
            <p className="text-[10px] text-muted-foreground">
              Showing {visibleTemplates.length} of {templates.length} templates
            </p>
          </CardContent>
        </Card>

        {/* Existing Templates */}
        {visibleTemplates.map(t => {
          const draft = editDrafts[t.id] || {};
          const currentTitle = draft.title_template ?? t.title_template;
          const currentBody = draft.body_template ?? t.body_template;
          const hasDraft = Object.keys(draft).length > 0;
          const eventLabel = EVENT_TYPES.find(et => et.value === t.event_type)?.label || t.event_type;

          return (
            <Card key={t.id}>
              <CardContent className="p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-medium">{eventLabel}</span>
                    <Badge variant="secondary" className="text-[9px]">{t.event_type}</Badge>
                    {t.retired_at && (
                      <Badge variant="outline" className="text-[9px] text-muted-foreground">
                        Retired{t.superseded_by ? ` → ${t.superseded_by}` : ''}
                      </Badge>
                    )}
                    {!t.retired_at && cannotFire(t) && (
                      <Badge variant="destructive" className="text-[9px]">No rule — cannot fire</Badge>
                    )}
                    <span className="text-[10px] text-muted-foreground">
                      fired {statFor(t.event_type)?.bus_events ?? 0}× · last {fmtDate(statFor(t.event_type)?.last_bus_event)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    {t.retired_at ? (
                      <Button variant="ghost" size="sm" className="h-7 text-[10px]" onClick={() => restoreTemplate(t.id)}>
                        <RotateCcw className="w-3 h-3 mr-1" /> Restore
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 text-[10px]"
                        onClick={() => retireTemplate(t.id, 'Retired from Notification Templates screen')}
                      >
                        <Archive className="w-3 h-3 mr-1" /> Retire
                      </Button>
                    )}
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => deleteTemplate(t.id)}><Trash2 className="w-3 h-3" /></Button>
                  </div>
                </div>

                {/* Channel + recipient routing — admins control who hears about this event.
                    Defaults are tuned so events go to related parties only, NOT all admins. */}
                <div className="rounded-md border border-border/50 bg-muted/20 p-2 space-y-2">
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <label className="flex items-center gap-1.5">
                      <Switch checked={t.is_inapp_enabled !== false} onCheckedChange={(v) => updateRouting(t.id, { is_inapp_enabled: v })} />
                      <span>In-app notification</span>
                    </label>
                    <label className="flex items-center gap-1.5">
                      <Switch checked={t.is_email_enabled} onCheckedChange={(v) => updateRouting(t.id, { is_email_enabled: v })} />
                      <span>Email</span>
                    </label>
                    <label className="flex items-center gap-1.5">
                      <Switch checked={t.notify_related_parties !== false} onCheckedChange={(v) => updateRouting(t.id, { notify_related_parties: v })} />
                      <span>Related parties (patient, providers, assigned)</span>
                    </label>
                    <label className="flex items-center gap-1.5">
                      <Switch checked={!!t.notify_actor} onCheckedChange={(v) => updateRouting(t.id, { notify_actor: v })} />
                      <span>Also notify the triggering user</span>
                    </label>
                    <label className="flex items-center gap-1.5">
                      <Switch checked={!!t.notify_admins} onCheckedChange={(v) => updateRouting(t.id, { notify_admins: v })} />
                      <span>Admins</span>
                    </label>
                  </div>
                  <div>
                    <p className="text-[10px] text-muted-foreground mb-1">Also notify these roles:</p>
                    <div className="flex flex-wrap gap-1">
                      {ROLE_OPTIONS.filter(r => r.value !== 'admin').map((r) => {
                        const selected = asRoles(t.recipient_roles).includes(r.value);
                        return (
                          <Badge
                            key={r.value}
                            variant={selected ? 'default' : 'outline'}
                            className="cursor-pointer text-[9px]"
                            onClick={() => {
                              const next = new Set(asRoles(t.recipient_roles));
                              if (selected) next.delete(r.value); else next.add(r.value);
                              updateRouting(t.id, { recipient_roles: Array.from(next) });
                            }}
                          >
                            {r.label}
                          </Badge>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Placeholder hints */}
                <Collapsible>
                  <CollapsibleTrigger className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground">
                    <Info className="w-3 h-3" /> Available placeholders
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {getPlaceholdersForType(t.event_type).map(p => (
                        <Badge key={p} variant="outline" className="text-[9px] h-4 cursor-pointer hover:bg-accent"
                          onClick={() => updateDraft(t.id, 'body_template', (currentBody || '') + `{{${p}}}`)}>
                          {`{{${p}}}`}
                        </Badge>
                      ))}
                    </div>
                  </CollapsibleContent>
                </Collapsible>

                <Input
                  value={currentTitle}
                  onChange={e => updateDraft(t.id, 'title_template', e.target.value)}
                  className="text-xs h-8"
                  placeholder="Title template"
                />
                <Textarea
                  value={currentBody}
                  onChange={e => updateDraft(t.id, 'body_template', e.target.value)}
                  className="text-xs"
                  rows={2}
                  placeholder="Body template"
                />

                <div className="flex items-center gap-2">
                  {hasDraft && (
                    <Button size="sm" className="gap-1 h-7 text-xs" onClick={() => saveTemplate(t.id)}>
                      <Save className="w-3 h-3" /> Save
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1 h-7 text-xs"
                    onClick={() => sendTestEmail(t)}
                    disabled={sendingTest === t.id || !testEmailTarget}
                  >
                    <Send className="w-3 h-3" /> {sendingTest === t.id ? 'Sending...' : 'Send Test'}
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
        </>}
      </main>
    </div>
  );
}
