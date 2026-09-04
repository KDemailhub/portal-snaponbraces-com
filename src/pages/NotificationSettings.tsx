import { useState, useEffect } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { supabase } from '@/integrations/supabase/client';
import { sendTransactionalEmail } from '@/lib/send-transactional-email.functions';
import Header from '@/components/Header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { Plus, Trash2, Save, Send, Info } from 'lucide-react';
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

const EVENT_TYPES = [
  { value: 'new_case', label: 'New Case Submitted' },
  { value: 'case_accepted', label: 'Case Accepted' },
  { value: 'case_rejected', label: 'Case Rejected' },
  { value: 'case_converted', label: 'Case Converted to Project' },
  { value: 'plan_published', label: 'Plan Published' },
  { value: 'plan_approved', label: 'Plan Approved' },
  { value: 'plan_rejected', label: 'Plan Rejected' },
  { value: 'plan_finalized', label: 'Plan Finalized' },
  { value: 'plan_unfinalized', label: 'Plan Un-finalized' },
  { value: 'invoice_created', label: 'Invoice Created' },
  { value: 'invoice_paid', label: 'Invoice Paid' },
  { value: 'payment_recorded', label: 'Payment Recorded' },
  { value: 'new_remark', label: 'New Remark / Comment' },
  { value: 'new_message', label: 'New Message' },
  { value: 'asset_uploaded', label: 'Asset Uploaded' },
  { value: 'user_registered', label: 'User Registered' },
  { value: 'phase_created', label: 'Phase Created' },
  { value: 'appointment_created', label: 'Appointment Created' },
  { value: 'appointment_rescheduled', label: 'Appointment Rescheduled' },
  { value: 'appointment_cancelled', label: 'Appointment Cancelled' },
  { value: 'patient_checked_in', label: 'Patient Checked In' },
  { value: 'finding_created', label: 'Clinical Finding Created' },
  { value: 'procedure_started', label: 'Procedure Started' },
  { value: 'procedure_completed', label: 'Procedure Completed' },
  { value: 'consent_signed', label: 'Consent Signed' },
  { value: 'entry_deleted', label: 'Entry Deleted' },
  { value: 'entry_restored', label: 'Entry Restored' },
  { value: 'critical_event', label: 'Critical Event (Security)' },
  // Production lot lifecycle
  { value: 'device_lot.created', label: 'Lot Created' },
  { value: 'device_lot.approved', label: 'Lot Approved for Production' },
  { value: 'device_lot.shipped', label: 'Lot Shipped' },
  { value: 'device_lot.delivered', label: 'Lot Delivered' },
  { value: 'device_lot.handed_over', label: 'Lot Handed Over' },
  { value: 'device_lot.cancelled', label: 'Lot Cancelled' },
  // Vendor / outsourced order lifecycle
  { value: 'vendor_order.created', label: 'Vendor Order Sent' },
  { value: 'vendor_order.acknowledged', label: 'Vendor Acknowledged' },
  { value: 'vendor_order.shipped', label: 'Vendor Shipped' },
  { value: 'vendor_order.received', label: 'Vendor Order Received' },
  { value: 'vendor_order.ack_overdue', label: 'Vendor Acknowledgement Overdue' },
  { value: 'vendor_order.eta_overdue', label: 'Vendor ETA Overdue' },
  { value: 'vendor_order.cancelled', label: 'Vendor Order Cancelled' },
];

// Estimate lifecycle (billing share links) — editable here so wording/routing
// for client-facing estimate outcomes is manageable without code changes.
EVENT_TYPES.push(
  { value: 'estimate.created', label: 'Estimate Created' },
  { value: 'estimate.sent', label: 'Estimate Shared with Client' },
  { value: 'estimate.approved', label: 'Estimate Approved by Client' },
  { value: 'estimate.rejected', label: 'Estimate Declined by Client' },
  { value: 'mention', label: 'Mentioned in a Comment' },
);

/** `recipient_roles` is jsonb — tolerate legacy rows that stored `{}` or null. */
const asRoles = (value: unknown): string[] => (Array.isArray(value) ? (value as string[]) : []);

const PLACEHOLDER_MAP: Record<string, string[]> = {
  new_case: ['patient_name', 'request_type', 'user_name', 'clinic_name', 'doctor_name', 'lab_name'],
  case_accepted: ['patient_name', 'case_status', 'user_name', 'clinic_name'],
  case_rejected: ['patient_name', 'case_status', 'user_name', 'clinic_name'],
  case_converted: ['patient_name', 'project_name', 'user_name', 'clinic_name'],
  plan_published: ['patient_name', 'plan_name', 'phase_name', 'project_name', 'user_name'],
  plan_approved: ['patient_name', 'plan_name', 'phase_name', 'user_name'],
  plan_rejected: ['patient_name', 'plan_name', 'phase_name', 'user_name'],
  plan_finalized: ['patient_name', 'plan_name'],
  plan_unfinalized: ['patient_name', 'plan_name'],
  invoice_created: ['patient_name', 'invoice_number', 'amount', 'user_name', 'clinic_name'],
  invoice_paid: ['patient_name', 'invoice_number', 'amount', 'user_name'],
  payment_recorded: ['patient_name', 'invoice_number', 'amount', 'payment_method', 'user_name'],
  new_remark: ['patient_name', 'plan_name', 'remark_text', 'user_name'],
  new_message: ['patient_name', 'message_text', 'sender_name'],
  asset_uploaded: ['patient_name', 'file_name', 'category', 'user_name'],
  user_registered: ['display_name', 'email', 'user_id'],
  phase_created: ['patient_name', 'phase_name', 'user_name'],
  appointment_created: ['patient_name', 'date', 'time', 'type'],
  appointment_rescheduled: ['patient_name', 'date', 'time', 'old_date', 'old_time'],
  appointment_cancelled: ['patient_name', 'date', 'time'],
  patient_checked_in: ['patient_name', 'time', 'room'],
  finding_created: ['patient_name', 'description', 'teeth'],
  procedure_started: ['patient_name', 'procedure_name'],
  procedure_completed: ['patient_name', 'procedure_name'],
  consent_signed: ['patient_name', 'consent_name'],
  entry_deleted: ['entity_type', 'entity_name', 'user_name'],
  entry_restored: ['entity_type', 'entity_name', 'user_name'],
  critical_event: ['action', 'user_name', 'target_type', 'target_name', 'details'],
  'device_lot.created': ['patient_name', 'device_type', 'quantity', 'user_name'],
  'device_lot.approved': ['patient_name', 'device_type', 'user_name'],
  'device_lot.shipped': ['patient_name', 'device_type', 'tracking_number', 'carrier'],
  'device_lot.delivered': ['patient_name', 'device_type'],
  'device_lot.handed_over': ['patient_name', 'device_type', 'user_name'],
  'device_lot.cancelled': ['patient_name', 'device_type', 'reason', 'user_name'],
  'vendor_order.created': ['patient_name', 'vendor_name', 'device_type', 'expected_arrival_date'],
  'vendor_order.acknowledged': ['patient_name', 'vendor_name', 'device_type'],
  'vendor_order.shipped': ['patient_name', 'vendor_name', 'tracking_number', 'carrier'],
  'vendor_order.received': ['patient_name', 'vendor_name', 'device_type'],
  'vendor_order.ack_overdue': ['patient_name', 'vendor_name', 'hours_overdue'],
  'vendor_order.eta_overdue': ['patient_name', 'vendor_name', 'days_overdue'],
  'vendor_order.cancelled': ['patient_name', 'vendor_name', 'reason'],
};

PLACEHOLDER_MAP['estimate.created'] = ['patient_name', 'invoice_number', 'user_name'];
PLACEHOLDER_MAP['estimate.sent'] = ['patient_name', 'invoice_number', 'user_name'];
PLACEHOLDER_MAP['estimate.approved'] = ['patient_name', 'invoice_number', 'note'];
PLACEHOLDER_MAP['estimate.rejected'] = ['patient_name', 'invoice_number', 'note'];
PLACEHOLDER_MAP['mention'] = ['patient_name', 'user_name', 'message_text'];

export default function NotificationSettings() {
  const sendTransactionalEmailFn = useServerFn(sendTransactionalEmail);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [newTemplate, setNewTemplate] = useState({ event_type: '', title_template: '', body_template: '', is_email_enabled: true });
  const [editDrafts, setEditDrafts] = useState<Record<string, Partial<Template>>>({});
  const [testEmailTarget, setTestEmailTarget] = useState('');
  const [sendingTest, setSendingTest] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  useEffect(() => {
    supabase.from('notification_templates').select('*').order('event_type').then(({ data }) => {
      setTemplates(((data || []) as Template[]).map((t) => ({ ...t, recipient_roles: asRoles(t.recipient_roles) })));
    });
  }, []);

  const seedDefaultTemplates = async () => {
    setSeeding(true);
    try {
      const defaults: Omit<Template, 'id'>[] = [
        { event_type: 'new_case', title_template: 'New Case: {{patient_name}}', body_template: 'A new {{request_type}} case has been submitted by {{user_name}} for {{patient_name}} from {{clinic_name}}.', is_email_enabled: true },
        { event_type: 'case_accepted', title_template: 'Case Accepted: {{patient_name}}', body_template: 'The case for {{patient_name}} has been accepted. Status: {{case_status}}.', is_email_enabled: true },
        { event_type: 'case_rejected', title_template: 'Case Rejected: {{patient_name}}', body_template: 'The case for {{patient_name}} has been rejected. Status: {{case_status}}. Please contact {{clinic_name}} for details.', is_email_enabled: true },
        { event_type: 'case_converted', title_template: 'Case Converted: {{patient_name}}', body_template: '{{patient_name}} case has been converted to project {{project_name}} by {{user_name}}.', is_email_enabled: true },
        { event_type: 'plan_published', title_template: 'Plan Published: {{plan_name}}', body_template: 'A treatment plan "{{plan_name}}" for {{patient_name}} (Phase: {{phase_name}}) has been published by {{user_name}}.', is_email_enabled: true },
        { event_type: 'plan_approved', title_template: 'Plan Approved: {{plan_name}}', body_template: 'The treatment plan "{{plan_name}}" for {{patient_name}} (Phase: {{phase_name}}) has been approved by {{user_name}}.', is_email_enabled: true },
        { event_type: 'plan_rejected', title_template: 'Plan Rejected: {{plan_name}}', body_template: 'The treatment plan "{{plan_name}}" for {{patient_name}} (Phase: {{phase_name}}) has been rejected by {{user_name}}.', is_email_enabled: true },
        { event_type: 'invoice_created', title_template: 'Invoice Created: {{invoice_number}}', body_template: 'Invoice {{invoice_number}} for {{patient_name}} has been created. Amount: {{amount}}. Clinic: {{clinic_name}}.', is_email_enabled: true },
        { event_type: 'invoice_paid', title_template: 'Invoice Paid: {{invoice_number}}', body_template: 'Invoice {{invoice_number}} for {{patient_name}} has been fully paid. Amount: {{amount}}.', is_email_enabled: true },
        { event_type: 'payment_recorded', title_template: 'Payment Recorded: {{invoice_number}}', body_template: 'A payment of {{amount}} via {{payment_method}} has been recorded for invoice {{invoice_number}} ({{patient_name}}).', is_email_enabled: true },
        { event_type: 'new_remark', title_template: 'New Remark on {{plan_name}}', body_template: '{{user_name}} commented on plan "{{plan_name}}" for {{patient_name}}: "{{remark_text}}"', is_email_enabled: true },
        { event_type: 'new_message', title_template: 'New Message from {{sender_name}}', body_template: '{{sender_name}} sent you a message regarding {{patient_name}}: "{{message_text}}"', is_email_enabled: true },
        { event_type: 'asset_uploaded', title_template: 'Asset Uploaded: {{file_name}}', body_template: '{{user_name}} uploaded "{{file_name}}" ({{category}}) for {{patient_name}}.', is_email_enabled: false },
        { event_type: 'user_registered', title_template: 'New User: {{display_name}}', body_template: 'A new user has registered: {{display_name}} ({{email}}).', is_email_enabled: true },
        { event_type: 'phase_created', title_template: 'Phase Created: {{phase_name}}', body_template: '{{user_name}} created a new phase "{{phase_name}}" for {{patient_name}}.', is_email_enabled: false },
      ];

      // Filter out events that already have templates
      const existingTypes = templates.map(t => t.event_type);
      const toInsert = defaults.filter(d => !existingTypes.includes(d.event_type));

      if (toInsert.length === 0) {
        toast.info('All default templates already exist');
        setSeeding(false);
        return;
      }

      const { data, error } = await supabase.from('notification_templates').insert(toInsert).select();
      if (!error && data) {
        setTemplates(prev => [...prev, ...(data as Template[])]);
        toast.success(`${data.length} default templates seeded!`);
      } else {
        toast.error('Failed to seed templates');
      }
    } catch {
      toast.error('Failed to seed templates');
    }
    setSeeding(false);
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
        await sendTransactionalEmailFn({
          data: {
            templateName: 'notification-test',
            recipientEmail: testEmailTarget,
            idempotencyKey: `test-${template.id}-${Date.now()}`,
            templateData: { title, body, event_type: template.event_type },
          },
        });
        toast.success(`Test email sent to ${testEmailTarget}`);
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

  return (
    <div className="min-h-screen bg-background">
      <Header title="Notification Templates" />
      <main className="container mx-auto px-4 py-6 max-w-2xl space-y-6">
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
                <Select value={newTemplate.event_type} onValueChange={v => setNewTemplate(p => ({ ...p, event_type: v }))}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select event..." /></SelectTrigger>
                  <SelectContent>
                    {EVENT_TYPES.map(et => (
                      <SelectItem key={et.value} value={et.value}>{et.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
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
            <Button onClick={seedDefaultTemplates} size="sm" variant="outline" disabled={seeding} className="gap-1 ml-2">
              {seeding ? 'Seeding...' : '🌱 Seed All Defaults'}
            </Button>
          </CardContent>
        </Card>

        {/* Existing Templates */}
        {templates.map(t => {
          const draft = editDrafts[t.id] || {};
          const currentTitle = draft.title_template ?? t.title_template;
          const currentBody = draft.body_template ?? t.body_template;
          const hasDraft = Object.keys(draft).length > 0;
          const eventLabel = EVENT_TYPES.find(et => et.value === t.event_type)?.label || t.event_type;

          return (
            <Card key={t.id}>
              <CardContent className="p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-medium">{eventLabel}</span>
                    <Badge variant="secondary" className="text-[9px]">{t.event_type}</Badge>
                  </div>
                  <div className="flex items-center gap-2">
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
      </main>
    </div>
  );
}
