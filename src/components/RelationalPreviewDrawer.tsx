import { useEffect, useState } from 'react';
import { useNavigate } from '@/lib/router-compat';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { ArrowLeft, User, Receipt, FileText, ClipboardList, ExternalLink, Factory } from 'lucide-react';
import { useRelationalNav, EntityType } from '@/hooks/useRelationalNav';
import { ENTITY_ROUTES } from '@/components/RelationalChip';
import { resolveEntityHref } from '@/lib/relational-resolve';
import { supabase } from '@/integrations/supabase/client';
import { formatDistanceToNow } from 'date-fns';

const entityLabels: Record<EntityType, string> = {
  patient: 'Patient', invoice: 'Invoice', estimate: 'Estimate', case: 'Case',
  plan: 'Plan', workorder: 'Work Order', remark: 'Remark',
  production_job: 'Production Job', finding: 'Clinical Finding',
  treatment_option: 'Treatment Option',
};

const entityIcons: Record<EntityType, typeof User> = {
  patient: User, invoice: Receipt, estimate: FileText, case: ClipboardList,
  plan: FileText, workorder: ClipboardList, remark: FileText,
  production_job: Factory, finding: ClipboardList,
  treatment_option: FileText,
};

export default function RelationalPreviewDrawer() {
  const { previewState, closePreview, goBack, historyStack, openPreview } = useRelationalNav();
  const navigate = useNavigate();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!previewState.isOpen || !previewState.entityId || !previewState.entityType) return;
    setLoading(true);
    setData(null);

    const fetch = async () => {
      const { entityType, entityId } = previewState;
      if (!entityId) { setLoading(false); return; }
      let result: any = null;

      if (entityType === 'patient') {
        const { data: p } = await supabase.from('patients').select('*').eq('id', entityId).single();
        if (p) {
          const [{ count: phaseCount }, { count: planCount }, { count: caseCount }, { count: invCount }] = await Promise.all([
            supabase.from('phases').select('*', { count: 'exact', head: true }).eq('patient_id', entityId),
            supabase.from('treatment_plans').select('*, phases!inner(patient_id)', { count: 'exact', head: true }).eq('phases.patient_id', entityId),
            supabase.from('case_requests').select('*', { count: 'exact', head: true }).eq('patient_id', entityId).eq('is_deleted', false),
            supabase.from('invoices').select('*', { count: 'exact', head: true }).eq('patient_id', entityId),
          ]);
          result = { ...p, _counts: { phases: phaseCount || 0, plans: planCount || 0, cases: caseCount || 0, invoices: invCount || 0 } };
        }
      } else if (entityType === 'invoice' || entityType === 'estimate') {
        const { data: inv } = await supabase.from('invoices').select('*').eq('id', entityId).single();
        result = inv;
      } else if (entityType === 'case' || entityType === 'workorder') {
        const { data: cr } = await supabase.from('case_requests').select('*').eq('id', entityId).single();
        result = cr;
      } else if (entityType === 'plan') {
        const { data: pl } = await supabase.from('treatment_plans').select('*, phases(phase_name, patient_id, patients(patient_name))').eq('id', entityId).single();
        result = pl;
      } else if (entityType === 'remark') {
        const { data: rm } = await supabase.from('plan_remarks').select('*, treatment_plans(plan_name, phase_id, phases(phase_name, patient_id, patients(patient_name)))').eq('id', entityId).single();
        result = rm;
      } else if (entityType === 'production_job') {
        const { data: job } = await supabase.from('production_jobs').select('*, case_requests(patient_name, display_id), patients(patient_name)').eq('id', entityId).single();
        result = job;
      } else if (entityType === 'finding') {
        const { data: f } = await supabase
          .from('clinical_findings')
          .select('*, patients(patient_name)')
          .eq('id', entityId)
          .maybeSingle();
        result = f;
      } else if (entityType === 'treatment_option') {
        const { data: o } = await supabase
          .from('treatment_plan_options')
          .select('*, patients(patient_name)')
          .eq('id', entityId)
          .maybeSingle();
        result = o;
      }

      setData(result);
      setLoading(false);
    };

    fetch();
  }, [previewState.isOpen, previewState.entityId, previewState.entityType]);

  const Icon = previewState.entityType ? entityIcons[previewState.entityType] : User;

  const handleOpenFull = async () => {
    if (!previewState.entityType || !previewState.entityId) return;
    const route =
      (await resolveEntityHref(previewState.entityType, previewState.entityId)) ??
      ENTITY_ROUTES[previewState.entityType]?.(previewState.entityId);
    if (route) {
      closePreview();
      navigate(route);
    }
  };

  const handleOpenNewTab = async () => {
    if (!previewState.entityType || !previewState.entityId) return;
    const win = window.open('about:blank', '_blank', 'noopener,noreferrer');
    const route =
      (await resolveEntityHref(previewState.entityType, previewState.entityId)) ??
      ENTITY_ROUTES[previewState.entityType]?.(previewState.entityId);
    if (!route) { win?.close(); return; }
    if (win) win.location.replace(route);
    else window.open(route, '_blank', 'noopener,noreferrer');
  };

  return (
    <Sheet open={previewState.isOpen} onOpenChange={(open) => { if (!open) closePreview(); }}>
      <SheetContent side="right" className="w-[380px] sm:w-[420px] p-0">
        <SheetHeader className="p-4 border-b">
          <div className="flex items-center gap-2">
            {historyStack.length > 0 && (
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={goBack}>
                <ArrowLeft className="h-4 w-4" />
              </Button>
            )}
            <Icon className="h-4 w-4 text-muted-foreground" />
            <SheetTitle className="text-sm flex-1">
              {previewState.entityType ? entityLabels[previewState.entityType] : ''} Preview
            </SheetTitle>
            {previewState.entityType && previewState.entityId && (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  title="Open in new tab"
                  onClick={handleOpenNewTab}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="sm"
                  className="h-7 px-3 text-xs"
                  onClick={handleOpenFull}
                >
                  Open
                </Button>
              </>
            )}
          </div>
        </SheetHeader>

        <div className="p-4 space-y-4 overflow-y-auto max-h-[calc(100vh-80px)]">
          {loading && (
            <div className="space-y-3">
              <Skeleton className="h-6 w-3/4" />
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-20 w-full" />
            </div>
          )}

          {!loading && !data && (
            <p className="text-sm text-muted-foreground text-center py-8">Not found</p>
          )}

          {/* PATIENT */}
          {!loading && data && previewState.entityType === 'patient' && (
            <>
              <div>
                <h2 className="text-lg font-semibold">{data.patient_name}</h2>
                <div className="flex gap-2 mt-1 flex-wrap">
                  {data.patient_id_label && <Badge variant="outline" className="text-xs">{data.patient_id_label}</Badge>}
                  {data.patient_age && <Badge variant="secondary" className="text-xs">{data.patient_age}y</Badge>}
                  {data.patient_sex && <Badge variant="secondary" className="text-xs">{data.patient_sex}</Badge>}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {data.doctor_name && <Badge variant="outline" className="text-xs">👨‍⚕️ {data.doctor_name}</Badge>}
                {data.clinic_name && <Badge variant="outline" className="text-xs">🏥 {data.clinic_name}</Badge>}
                {data.lab_name && <Badge variant="outline" className="text-xs">🔬 {data.lab_name}</Badge>}
              </div>

              <div className="grid grid-cols-2 gap-2">
                {['phases', 'plans', 'cases', 'invoices'].map(key => (
                  <div key={key} className="bg-muted/50 rounded-lg p-3 text-center">
                    <p className="text-lg font-semibold">{data._counts[key]}</p>
                    <p className="text-xs text-muted-foreground capitalize">{key}</p>
                  </div>
                ))}
              </div>

              <p className="text-xs text-muted-foreground">
                Updated {formatDistanceToNow(new Date(data.updated_at), { addSuffix: true })}
              </p>

              <Button className="w-full" onClick={() => { closePreview(); navigate(`/patient/${data.id}`); }}>
                Open Full Profile <ExternalLink className="h-3 w-3 ml-2" />
              </Button>
            </>
          )}

          {/* INVOICE */}
          {!loading && data && (previewState.entityType === 'invoice' || previewState.entityType === 'estimate') && (
            <>
              <div>
                <h2 className="text-lg font-semibold">{data.invoice_number || data.display_id || 'Invoice'}</h2>
                {data.patient_name && (
                  <Badge variant="outline" className="cursor-pointer mt-1" onClick={() => data.patient_id && openPreview('patient', data.patient_id as string)}>
                    👤 {data.patient_name}
                  </Badge>
                )}
              </div>

              <div className="flex gap-2 flex-wrap">
                <Badge className={data.status === 'paid' ? 'bg-success/15 text-success' : data.status === 'overdue' ? 'bg-destructive/10 text-destructive' : 'bg-info/15 text-info'}>
                  {data.status}
                </Badge>
              </div>

              <div className="grid grid-cols-2 gap-3 text-sm">
                <div><span className="text-muted-foreground">Amount</span><p className="font-medium">${data.amount_usd}</p></div>
                <div><span className="text-muted-foreground">Due</span><p className="font-medium">{data.due_date || '—'}</p></div>
                <div><span className="text-muted-foreground">Balance</span><p className="font-medium">${data.balance_due || 0}</p></div>
              </div>

              <Button
                className="w-full"
                onClick={() => {
                  closePreview();
                  navigate(previewState.entityType === 'estimate' ? `/billing/estimate/${data.id}` : `/billing/${data.id}`);
                }}
              >
                {previewState.entityType === 'estimate' ? 'Open Estimate' : 'Open Invoice'} <ExternalLink className="h-3 w-3 ml-2" />
              </Button>
              {previewState.entityType === 'estimate' && data.parent_invoice_id && (
                <Button variant="outline" className="w-full" onClick={() => openPreview('invoice', data.parent_invoice_id as string)}>
                  View converted invoice
                </Button>
              )}
            </>
          )}

          {/* CASE / WORK ORDER */}
          {!loading && data && (previewState.entityType === 'case' || previewState.entityType === 'workorder') && (
            <>
              <div>
                <h2 className="text-lg font-semibold">{data.display_id || 'Case Request'}</h2>
                <p className="text-sm text-muted-foreground">{data.request_type}</p>
                {data.patient_name && (
                  <Badge variant="outline" className="cursor-pointer mt-1" onClick={() => data.patient_id && openPreview('patient', data.patient_id as string)}>
                    👤 {data.patient_name}
                  </Badge>
                )}
              </div>

              <Badge variant="secondary">{data.status}</Badge>

              <p className="text-xs text-muted-foreground">
                Submitted {formatDistanceToNow(new Date(data.created_at), { addSuffix: true })}
              </p>

              {data.notes && <p className="text-sm text-muted-foreground line-clamp-3">{data.notes}</p>}

              <Button className="w-full" onClick={() => { closePreview(); navigate(`/case-submission/${data.id}`); }}>
                Open Work Order <ExternalLink className="h-3 w-3 ml-2" />
              </Button>
            </>
          )}

          {/* PLAN */}
          {!loading && data && previewState.entityType === 'plan' && (
            <>
              <div>
                <h2 className="text-lg font-semibold">{data.plan_name}</h2>
                {data.phases && (
                  <div className="flex flex-wrap gap-1 mt-1">
                    <Badge variant="outline" className="text-xs">{data.phases.phase_name}</Badge>
                    {data.phases.patients && (
                      <Badge variant="outline" className="cursor-pointer text-xs" onClick={() => openPreview('patient', data.phases.patient_id as string)}>
                        👤 {data.phases.patients.patient_name}
                      </Badge>
                    )}
                  </div>
                )}
              </div>

              <Badge variant="secondary">{data.status}</Badge>

              {data.notes && <p className="text-sm text-muted-foreground line-clamp-3">{data.notes}</p>}

              <Button className="w-full" onClick={() => { closePreview(); navigate(`/plan/${data.id}`); }}>
                Open Plan Editor <ExternalLink className="h-3 w-3 ml-2" />
              </Button>
            </>
          )}

          {/* REMARK */}
          {!loading && data && previewState.entityType === 'remark' && (
            <>
              <div>
                <h2 className="text-lg font-semibold">Remark</h2>
                <p className="text-sm mt-1 line-clamp-4">{data.remark_text}</p>
                {data.treatment_plans && (
                  <div className="flex flex-wrap gap-1 mt-2">
                    <Badge variant="outline" className="cursor-pointer text-xs" onClick={() => openPreview('plan', data.plan_id as string)}>
                      📄 {data.treatment_plans.plan_name}
                    </Badge>
                    {data.treatment_plans.phases?.patients && (
                      <Badge variant="outline" className="cursor-pointer text-xs" onClick={() => openPreview('patient', data.treatment_plans.phases.patient_id as string)}>
                        👤 {data.treatment_plans.phases.patients.patient_name}
                      </Badge>
                    )}
                  </div>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                Created {formatDistanceToNow(new Date(data.created_at), { addSuffix: true })}
              </p>
            </>
          )}

          {/* PRODUCTION JOB */}
          {!loading && data && previewState.entityType === 'production_job' && (
            <>
              <div>
                <h2 className="text-lg font-semibold">{data.display_id || 'Production Job'}</h2>
                <div className="flex gap-2 mt-1 flex-wrap">
                  <Badge variant="outline" className="text-xs capitalize">{data.job_type}</Badge>
                  <Badge variant="secondary" className="text-xs capitalize">{data.status}</Badge>
                  <Badge variant="outline" className="text-xs capitalize">{data.priority}</Badge>
                </div>
              </div>

              {data.patients?.patient_name && (
                <Badge variant="outline" className="cursor-pointer" onClick={() => data.patient_id && openPreview('patient', data.patient_id as string)}>
                  👤 {data.patients.patient_name}
                </Badge>
              )}
              {data.case_requests?.display_id && (
                <Badge variant="outline" className="cursor-pointer" onClick={() => data.case_request_id && openPreview('case', data.case_request_id as string)}>
                  📋 {data.case_requests.display_id}
                </Badge>
              )}

              <div className="grid grid-cols-2 gap-3 text-sm">
                <div><span className="text-muted-foreground">Arch</span><p className="font-medium capitalize">{data.arch}</p></div>
                <div><span className="text-muted-foreground">Stages</span><p className="font-medium">{data.stage_count}</p></div>
                <div><span className="text-muted-foreground">Current</span><p className="font-medium capitalize">{data.current_stage?.replace(/_/g, ' ')}</p></div>
                {data.material && <div><span className="text-muted-foreground">Material</span><p className="font-medium">{data.material}</p></div>}
              </div>

              <Button className="w-full" onClick={() => { closePreview(); navigate(`/production/job/${data.id}`); }}>
                Open Job <ExternalLink className="h-3 w-3 ml-2" />
              </Button>
            </>
          )}

          {/* CLINICAL FINDING */}
          {!loading && data && previewState.entityType === 'finding' && (
            <>
              <div>
                <h2 className="text-lg font-semibold">Clinical Finding</h2>
                <p className="text-sm mt-1">{data.finding_description}</p>
                <div className="flex gap-2 mt-2 flex-wrap">
                  {data.severity && <Badge variant="secondary" className="text-xs capitalize">{data.severity}</Badge>}
                  {data.status && <Badge variant="outline" className="text-xs capitalize">{data.status}</Badge>}
                  {Array.isArray(data.tooth_numbers) && data.tooth_numbers.length > 0 && (
                    <Badge variant="outline" className="text-xs">🦷 {data.tooth_numbers.join(', ')}</Badge>
                  )}
                </div>
              </div>
              {data.patients?.patient_name && (
                <Badge variant="outline" className="cursor-pointer" onClick={() => data.patient_id && openPreview('patient', data.patient_id as string)}>
                  👤 {data.patients.patient_name}
                </Badge>
              )}
              <p className="text-xs text-muted-foreground">
                Recorded {formatDistanceToNow(new Date(data.created_at), { addSuffix: true })}
              </p>
            </>
          )}

          {/* TREATMENT PLAN OPTION */}
          {!loading && data && previewState.entityType === 'treatment_option' && (
            <>
              <div>
                <h2 className="text-lg font-semibold">{data.option_name || 'Plan Option'}</h2>
                {data.description && <p className="text-sm mt-1 line-clamp-4">{data.description}</p>}
                <div className="flex gap-2 mt-2 flex-wrap">
                  {data.status && <Badge variant="outline" className="text-xs capitalize">{data.status}</Badge>}
                  {data.total_estimate != null && (
                    <Badge variant="secondary" className="text-xs">₹{Number(data.total_estimate).toLocaleString('en-IN')}</Badge>
                  )}
                  {Array.isArray(data.procedures) && (
                    <Badge variant="outline" className="text-xs">{data.procedures.length} procedures</Badge>
                  )}
                </div>
              </div>
              {data.patients?.patient_name && (
                <Badge variant="outline" className="cursor-pointer" onClick={() => data.patient_id && openPreview('patient', data.patient_id as string)}>
                  👤 {data.patients.patient_name}
                </Badge>
              )}
              <p className="text-xs text-muted-foreground">
                Created {formatDistanceToNow(new Date(data.created_at), { addSuffix: true })}
              </p>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
