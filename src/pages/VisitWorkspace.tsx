/**
 * VisitWorkspace — `/visit/:appointmentId`.
 *
 * One screen for a single appointment (a "visit"). It composes existing
 * clinical, billing and asset surfaces rather than re-implementing them:
 *   • Overview  — appointment facts + context rail (plan, consents, notes)
 *   • Chart     — ClinicalWorkflowPanel (tooth chart + findings + execution)
 *   • Treat     — procedures recorded against THIS appointment + quick add
 *   • Files     — assets on the project
 *
 * Header carries the patient context chip (age/sex + owner chips), the visit
 * status, a `Create invoice (n)` badge counting completed-but-unbilled
 * procedures for the visit, and `Finish` (the close-out ritual).
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from '@/lib/router-compat';
import { format, parseISO } from 'date-fns';
import {
  CalendarClock, MapPin, Stethoscope, Receipt, CheckCircle, Plus, FileText,
  ShieldCheck, NotebookPen, ArrowLeft, Loader2, Paperclip,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Skeleton } from '@/components/ui/skeleton';
import { Separator } from '@/components/ui/separator';
import { supabase } from '@/integrations/supabase/client';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { usePermissions } from '@/hooks/usePermissions';
import { useRole } from '@/hooks/useRole';
import { canForwardToInvoicing } from '@/lib/billing-permissions';
import { formatMoney } from '@/lib/money';
import OwnerChips from '@/components/OwnerChips';
import EntityRail from '@/components/EntityRail';
import RelationalChip from '@/components/RelationalChip';
import QuickProcedureDialog from '@/components/clinical/QuickProcedureDialog';
import VisitCloseoutDialog from '@/components/visit/VisitCloseoutDialog';
import { toast } from 'sonner';

const ClinicalWorkflowPanel = lazy(() => import('@/components/clinical/ClinicalWorkflowPanel'));

const STATUS_TONE: Record<string, string> = {
  pending_confirmation: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400',
  scheduled: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400',
  confirmed: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400',
  checked_in: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400',
  in_progress: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400',
  completed: 'bg-primary/10 text-primary',
  cancelled: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400',
  no_show: 'bg-muted text-muted-foreground',
};

interface AppointmentRow {
  id: string;
  patient_id: string;
  provider_id: string | null;
  provider_name: string | null;
  appointment_date: string;
  start_time: string;
  duration_minutes: number | null;
  type: string | null;
  status: string;
  room: string | null;
  notes: string | null;
  checked_in_at: string | null;
}

interface PatientRow {
  id: string;
  patient_name: string;
  patient_age: number | string | null;
  patient_sex: string | null;
  clinic_name: string | null;
  doctor_name: string | null;
  contact_email: string | null;
  primary_user_id: string | null;
}

interface ProcedureRow {
  id: string;
  procedure_name: string;
  procedure_code: string | null;
  tooth_numbers: string[] | null;
  status: string;
  billing_status: string | null;
  fee: number | null;
  notes: string | null;
  invoice_id: string | null;
  preset_id: string | null;
  completed_at: string | null;
  created_at: string;
}

interface AssetRow {
  id: string;
  original_name: string | null;
  category: string | null;
  file_type: string | null;
  created_at: string;
}

interface InvoiceRow {
  id: string;
  invoice_number: string | null;
  status: string;
  amount_usd: number | null;
  currency_local: string | null;
}

export default function VisitWorkspace() {
  const { appointmentId } = useParams<{ appointmentId: string }>();
  const navigate = useNavigate();
  const { can } = usePermissions();
  const { role } = useRole();
  const canForward = canForwardToInvoicing(role);
  const canClinical = can('clinical', 'edit', 'procedures') || can('clinical', 'edit') || can('clinical', 'create');

  const [loading, setLoading] = useState(true);
  const [appt, setAppt] = useState<AppointmentRow | null>(null);
  const [patient, setPatient] = useState<PatientRow | null>(null);
  const [procedures, setProcedures] = useState<ProcedureRow[]>([]);
  const [assets, setAssets] = useState<AssetRow[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [quickOpen, setQuickOpen] = useState(false);
  const [closeoutOpen, setCloseoutOpen] = useState(false);

  useDocumentTitle(patient ? `Visit · ${patient.patient_name}` : 'Visit');

  const load = useCallback(async () => {
    if (!appointmentId) return;
    setLoading(true);
    try {
      const { data: apptRow, error } = await supabase
        .from('appointments')
        .select('id, patient_id, provider_id, provider_name, appointment_date, start_time, duration_minutes, type, status, room, notes, checked_in_at')
        .eq('id', appointmentId)
        .maybeSingle();
      if (error) throw error;
      if (!apptRow) { setAppt(null); return; }
      setAppt(apptRow as AppointmentRow);

      const [{ data: pat }, { data: procs }, { data: assetRows }, { data: invRows }] = await Promise.all([
        supabase.from('patients')
          .select('id, patient_name, patient_age, patient_sex, clinic_name, doctor_name, contact_email, primary_user_id')
          .eq('id', apptRow.patient_id).maybeSingle(),
        supabase.from('procedure_records')
          .select('id, procedure_name, procedure_code, tooth_numbers, status, billing_status, fee, notes, invoice_id, preset_id, completed_at, created_at')
          .eq('appointment_id', appointmentId)
          .order('created_at', { ascending: false })
          .limit(200),
        supabase.from('assets')
          .select('id, original_name, category, file_type, created_at')
          .eq('case_id', apptRow.patient_id)
          .eq('is_deleted', false)
          .order('created_at', { ascending: false })
          .limit(50),
        supabase.from('invoices')
          .select('id, invoice_number, status, amount_usd, currency_local')
          .eq('appointment_id', appointmentId)
          .order('created_at', { ascending: false })
          .limit(20),
      ]);
      setPatient((pat as PatientRow) ?? null);
      setProcedures((procs as ProcedureRow[]) ?? []);
      setAssets((assetRows as AssetRow[]) ?? []);
      setInvoices((invRows as InvoiceRow[]) ?? []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not load this visit');
    } finally {
      setLoading(false);
    }
  }, [appointmentId]);

  useEffect(() => { void load(); }, [load]);

  const unbilled = useMemo(
    () => procedures.filter(p => p.status === 'completed' && !p.invoice_id && p.billing_status !== 'billed'),
    [procedures],
  );

  const createInvoice = () => {
    if (!appt || !patient) return;
    if (!unbilled.length) { toast.info('No completed, unbilled procedures on this visit'); return; }
    const prefill = unbilled
      .map(p => `${p.procedure_name}:${Number(p.fee ?? 0)}:${(p.tooth_numbers ?? []).join('|')}:${p.preset_id ?? ''}`)
      .join(',');
    const params = new URLSearchParams({
      patientId: patient.id,
      patientName: patient.patient_name,
      appointmentId: appt.id,
      prefill,
      procedureIds: unbilled.map(p => p.id).join(','),
    });
    navigate(`/billing/new?${params.toString()}`);
  };

  const endTime = useMemo(() => {
    if (!appt?.start_time) return '';
    try {
      const [h, m] = appt.start_time.split(':').map(Number);
      const total = h * 60 + m + (appt.duration_minutes || 30);
      return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
    } catch { return ''; }
  }, [appt]);

  if (loading) {
    return <div className="p-4 space-y-3"><Skeleton className="h-16 w-full" /><Skeleton className="h-64 w-full" /></div>;
  }

  if (!appt || !patient) {
    return (
      <div className="p-6 space-y-3">
        <h1 className="text-lg font-semibold">Visit not found</h1>
        <p className="text-sm text-muted-foreground">This appointment no longer exists or you do not have access to it.</p>
        <Button size="sm" variant="outline" onClick={() => navigate('/appointments')}>Back to appointments</Button>
      </div>
    );
  }

  const dateLabel = (() => {
    try { return format(parseISO(appt.appointment_date), 'dd/MM/yyyy'); } catch { return appt.appointment_date; }
  })();

  return (
    <div className="p-3 sm:p-4 space-y-3 max-w-[1400px] mx-auto">
      {/* Header */}
      <div className="rounded-lg border bg-card p-3 space-y-2">
        <div className="flex items-start justify-between gap-2 flex-wrap">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Button variant="ghost" size="sm" className="h-7 px-1.5 gap-1" onClick={() => navigate('/appointments')}>
                <ArrowLeft className="w-3.5 h-3.5" /> Appointments
              </Button>
              <h1 className="text-base sm:text-lg font-semibold truncate">{patient.patient_name}</h1>
              <Badge className={STATUS_TONE[appt.status] ?? 'bg-muted text-muted-foreground'}>
                {appt.status.replace(/_/g, ' ')}
              </Badge>
            </div>
            <div className="flex items-center gap-2 flex-wrap text-[11px] text-muted-foreground">
              {patient.patient_age && <span>{patient.patient_age} yrs</span>}
              {patient.patient_sex && <span>· {patient.patient_sex}</span>}
              <RelationalChip type="patient" id={patient.id} label="Open project" />
              <OwnerChips clinicName={patient.clinic_name} doctorName={patient.doctor_name} />
              <EntityRail patientId={patient.id} />
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {canForward && (
              <Button size="sm" variant="outline" className="gap-1" onClick={createInvoice}>
                <Receipt className="w-3.5 h-3.5" />
                Create invoice
                {unbilled.length > 0 && (
                  <Badge variant="secondary" className="ml-1 h-4 px-1 text-[10px]">{unbilled.length}</Badge>
                )}
              </Button>
            )}
            {appt.status !== 'completed' && appt.status !== 'cancelled' && (
              <Button size="sm" className="gap-1" onClick={() => setCloseoutOpen(true)}>
                <CheckCircle className="w-3.5 h-3.5" /> Finish
              </Button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3 flex-wrap text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1"><CalendarClock className="w-3 h-3" />{dateLabel} · {appt.start_time?.slice(0, 5)}{endTime ? `–${endTime}` : ''}</span>
          {appt.provider_name && <span className="inline-flex items-center gap-1"><Stethoscope className="w-3 h-3" />{appt.provider_name}</span>}
          {appt.room && <span className="inline-flex items-center gap-1"><MapPin className="w-3 h-3" />{appt.room}</span>}
          {appt.type && <Badge variant="outline" className="h-5 text-[10px]">{appt.type}</Badge>}
          {invoices.map(inv => (
            <RelationalChip key={inv.id} type="invoice" id={inv.id}
              label={`${inv.invoice_number || 'Invoice'} · ${inv.status}`} />
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_260px] gap-3">
        <Tabs defaultValue="treat" className="min-w-0">
          <TabsList className="flex-wrap h-auto">
            <TabsTrigger value="treat" className="text-xs">Treat</TabsTrigger>
            <TabsTrigger value="chart" className="text-xs">Chart &amp; findings</TabsTrigger>
            <TabsTrigger value="overview" className="text-xs">Overview</TabsTrigger>
            <TabsTrigger value="files" className="text-xs">Files</TabsTrigger>
          </TabsList>

          {/* Treat — procedures scoped to THIS visit */}
          <TabsContent value="treat" className="mt-2">
            <Card>
              <CardHeader className="pb-2 flex-row items-center justify-between space-y-0">
                <CardTitle className="text-sm">This visit</CardTitle>
                {canClinical && (
                  <Button size="sm" variant="outline" className="h-7 gap-1" onClick={() => setQuickOpen(true)}>
                    <Plus className="w-3 h-3" /> Add procedure
                  </Button>
                )}
              </CardHeader>
              <CardContent className="space-y-2">
                {procedures.length === 0 && (
                  <p className="text-xs text-muted-foreground">
                    No procedures recorded against this visit yet. Use “Add procedure”, or record from the Chart tab.
                  </p>
                )}
                {procedures.map(p => (
                  <div key={p.id} className="flex items-start justify-between gap-2 rounded-md border p-2">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-medium truncate">
                        {p.procedure_name}
                        {p.procedure_code ? <span className="text-muted-foreground font-normal"> · {p.procedure_code}</span> : null}
                      </p>
                      <div className="flex items-center gap-1.5 flex-wrap text-[10px] text-muted-foreground">
                        <Badge variant="outline" className="h-4 px-1 text-[10px]">{p.status.replace(/_/g, ' ')}</Badge>
                        {(p.tooth_numbers ?? []).length > 0 && <span>Teeth {(p.tooth_numbers ?? []).join(', ')}</span>}
                        {p.completed_at && <span>{format(new Date(p.completed_at), 'dd/MM/yyyy HH:mm')}</span>}
                        {p.notes && <span className="truncate max-w-[220px]">{p.notes}</span>}
                      </div>
                    </div>
                    <div className="text-right shrink-0 space-y-1">
                      <p className="text-xs font-medium">{formatMoney(p.fee ?? 0)}</p>
                      {p.invoice_id
                        ? <RelationalChip type="invoice" id={p.invoice_id} label="Invoiced" />
                        : <Badge variant="outline" className="h-4 px-1 text-[10px]">{p.billing_status || 'unbilled'}</Badge>}
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </TabsContent>

          {/* Chart + findings + execution — the full clinical panel */}
          <TabsContent value="chart" className="mt-2">
            <Suspense fallback={<Skeleton className="h-64 w-full" />}>
              <ClinicalWorkflowPanel
                patientId={patient.id}
                patientName={patient.patient_name}
                doctorName={appt.provider_name || patient.doctor_name || ''}
                patientAge={patient.patient_age != null ? String(patient.patient_age) : ''}
              />
            </Suspense>
          </TabsContent>

          <TabsContent value="overview" className="mt-2">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">Appointment</CardTitle></CardHeader>
              <CardContent className="space-y-2 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <div><p className="text-[10px] text-muted-foreground">Date</p><p>{dateLabel}</p></div>
                  <div><p className="text-[10px] text-muted-foreground">Time</p><p>{appt.start_time?.slice(0, 5)}{endTime ? `–${endTime}` : ''}</p></div>
                  <div><p className="text-[10px] text-muted-foreground">Type</p><p>{appt.type || '—'}</p></div>
                  <div><p className="text-[10px] text-muted-foreground">Room</p><p>{appt.room || '—'}</p></div>
                  <div><p className="text-[10px] text-muted-foreground">Provider</p><p>{appt.provider_name || '—'}</p></div>
                  <div><p className="text-[10px] text-muted-foreground">Checked in</p><p>{appt.checked_in_at ? format(new Date(appt.checked_in_at), 'dd/MM/yyyy HH:mm') : '—'}</p></div>
                </div>
                <Separator />
                <div>
                  <p className="text-[10px] text-muted-foreground">Reason / notes</p>
                  <p className="whitespace-pre-wrap">{appt.notes || '—'}</p>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="files" className="mt-2">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">Project files</CardTitle></CardHeader>
              <CardContent className="space-y-1.5">
                {assets.length === 0 && <p className="text-xs text-muted-foreground">No files on this project yet.</p>}
                {assets.map(a => (
                  <div key={a.id} className="flex items-center justify-between gap-2 rounded-md border p-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <Paperclip className="w-3 h-3 shrink-0" />
                      <span className="truncate">{a.original_name || a.category || 'File'}</span>
                    </span>
                    <span className="text-[10px] text-muted-foreground shrink-0">
                      {format(new Date(a.created_at), 'dd/MM/yyyy')}
                    </span>
                  </div>
                ))}
                <Button variant="outline" size="sm" className="w-full mt-1 gap-1"
                  onClick={() => navigate(`/patient/${patient.id}`)}>
                  <FileText className="w-3.5 h-3.5" /> Manage files in project
                </Button>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        {/* Context rail */}
        <aside className="space-y-2">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-xs">Context</CardTitle></CardHeader>
            <CardContent className="space-y-1.5">
              <Button variant="outline" size="sm" className="w-full justify-start gap-2"
                onClick={() => navigate(`/patient/${patient.id}`)}>
                <FileText className="w-3.5 h-3.5" /> Treatment plans
              </Button>
              <Button variant="outline" size="sm" className="w-full justify-start gap-2"
                onClick={() => navigate(`/consent-forms?patientId=${patient.id}`)}>
                <ShieldCheck className="w-3.5 h-3.5" /> Consent forms
              </Button>
              <Button variant="outline" size="sm" className="w-full justify-start gap-2"
                onClick={() => navigate(`/clinical-notes/${patient.id}`)}>
                <NotebookPen className="w-3.5 h-3.5" /> Clinical notes
              </Button>
              <Button variant="outline" size="sm" className="w-full justify-start gap-2"
                onClick={() => setCloseoutOpen(true)}>
                <CheckCircle className="w-3.5 h-3.5" /> Send to patient / finish
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-xs">Visit total</CardTitle></CardHeader>
            <CardContent className="space-y-1 text-xs">
              <div className="flex justify-between"><span className="text-muted-foreground">Procedures</span><span>{procedures.length}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Unbilled</span><span>{unbilled.length}</span></div>
              <div className="flex justify-between font-medium">
                <span>Fees</span>
                <span>{formatMoney(procedures.reduce((s, p) => s + Number(p.fee ?? 0), 0))}</span>
              </div>
            </CardContent>
          </Card>
        </aside>
      </div>

      <QuickProcedureDialog
        open={quickOpen}
        onOpenChange={setQuickOpen}
        patientId={patient.id}
        patientName={patient.patient_name}
        appointmentId={appt.id}
        onSaved={() => { void load(); }}
      />

      <VisitCloseoutDialog
        open={closeoutOpen}
        onOpenChange={setCloseoutOpen}
        appointmentId={appt.id}
        patientId={patient.id}
        patientName={patient.patient_name}
        patientEmail={patient.contact_email}
        primaryUserId={patient.primary_user_id}
        procedureSummary={procedures.map(p => p.procedure_name)}
        onCompleted={() => { void load(); }}
      />
    </div>
  );
}