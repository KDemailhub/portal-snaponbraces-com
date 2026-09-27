/**
 * EstimateBuilder — creates a new Estimate (invoices.type = 'estimate').
 *
 * Kept as a dedicated page (rather than folded into Billing.tsx) because the
 * flow needs product/variant picking, static-vs-dynamic mode, and a share-
 * link handoff that don't apply to standard invoices. Once approved, the
 * server (estimate-decide edge function) spawns the proforma; once paid, the
 * existing invoice flow finalises it. The Billing list surfaces every stage.
 */
import { SubmitButton } from '@/components/ui/submit-button';
import { useSubmitGuard } from '@/lib/submit-guard';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from '@/lib/router-compat';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Plus, Trash2, Search, Loader2, Copy, ExternalLink } from 'lucide-react';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { listProducts, listVariants, effectivePrice, type Product, type ProductVariant } from '@/services/storefront';
import {
  createEstimate, updateEstimate, getEstimate, computeTotals, sendEstimate,
  isEstimateLocked, shareUrlFor, type EstimateLine,
} from '@/services/estimates';
import { supabase } from '@/integrations/supabase/client';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { BASE_CURRENCY, CURRENCY_LIST, formatMoney, getPreferredCurrency } from '@/lib/money';
import { useFxProposal } from '@/hooks/useFxProposal';
import { useRouteAccess } from '@/hooks/useRouteAccess';
import { usePermissions } from '@/hooks/usePermissions';
import { useOrgRole } from '@/hooks/useOrgRole';
import { useRole } from '@/hooks/useRole';
import CancelExitButton from '@/components/CancelExitButton';
import RecordHistoryPanel from '@/components/RecordHistoryPanel';

export default function EstimateBuilder() {
  const navigate = useNavigate();
  const { estimateId } = useParams<{ estimateId: string }>();
  const isEdit = !!estimateId;
  const [loading, setLoading] = useState(isEdit);
  const [status, setStatus] = useState<string>('draft');
  const [shareToken, setShareToken] = useState<string | null>(null);
  const [internalNotes, setInternalNotes] = useState<any[]>([]);
  // "New estimate" in the Roles grid is the switch for creating/changing
  // estimates. Roles that can open estimates without it (coordinators by
  // default) get a read-only view.
  const { canOpen } = useRouteAccess();
  const canEditEstimates = canOpen('/billing/estimate/new');
  const statusLocked = isEstimateLocked(status);
  const locked = statusLocked || !canEditEstimates;
  const { can: canPerm } = usePermissions();
  const { role: myRole } = useRole();
  const canOverrideFx = myRole === 'admin' || canPerm('finance', 'edit') || canPerm('invoicing', 'approve');
  const { memberships } = useOrgRole();
  const fx = useFxProposal(1);
  const [patientId, setPatientId] = useState<string | null>(null);
  const [patientName, setPatientName] = useState('');
  const [patientQuery, setPatientQuery] = useState('');
  const [patientResults, setPatientResults] = useState<Array<PatientHit>>([]);
  const [clientQuery, setClientQuery] = useState('');
  const [clientResults, setClientResults] = useState<EntityHit[]>([]);
  const [isDynamic, setIsDynamic] = useState(false);
  const [lines, setLines] = useState<EstimateLine[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const draftGuard = useSubmitGuard();
  const shareGuard = useSubmitGuard();
  const [clientDetails, setClientDetails] = useState<ClientDetails>({ name: '', email: '', phone: '', address: '', doctor_name: '', clinic_name: '', company_name: '', gst_number: '', contact_person: '', entity_type: '', entity_id: '' });
  const [merchantDetails, setMerchantDetails] = useState<MerchantDetails>({ name: '', email: '', phone: '', address: '', gst_number: '', bank_details: '', terms_conditions: '' });
  const [currency, setCurrency] = useState(BASE_CURRENCY);
  const [defaultCurrency, setDefaultCurrency] = useState(BASE_CURRENCY);
  const [dueDate, setDueDate] = useState<string>('');

  // New estimate — default to the organisation's / workspace's billing currency.
  const orgKey = memberships.map(m => m.org_id).join(',');
  useEffect(() => {
    if (estimateId) return;
    let alive = true;
    getPreferredCurrency(memberships.map(m => m.org_id))
      .then((c) => { if (alive) { setDefaultCurrency(c); setCurrency(c); void fx.propose(c); } })
      .catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estimateId, orgKey]);

  // Edit mode — hydrate from the existing estimate row.
  useEffect(() => {
    if (!estimateId) return;
    (async () => {
      try {
        const row = await getEstimate(estimateId);
        setStatus(row.status);
        setShareToken(row.share_token);
        setPatientId(row.patient_id);
        setPatientName(row.patient_name || '');
        setIsDynamic(!!row.is_dynamic);
        // Stored line shapes vary: lines written by the estimate builder carry
        // id/name/unit_price, while lines written by invoice-side routines carry
        // description/rate and no id. Without a stable unique id, React keys
        // collide AND editing one row edits every row (updateLine matches on id),
        // so normalise on load instead of trusting the stored shape.
        setLines(((row.items || []) as any[]).map((l, i) => ({
          ...l,
          id: l?.id && String(l.id).length > 0 ? String(l.id) : `line-${i}-${crypto.randomUUID()}`,
          name: l?.name ?? l?.description ?? '',
          qty: Number(l?.qty ?? 1) || 1,
          unit_price: Number(l?.unit_price ?? l?.rate ?? 0) || 0,
          freight_per_unit: Number(l?.freight_per_unit ?? 0) || 0,
          tax_rate: Number(l?.tax_rate ?? 0) || 0,
          optional: !!l?.optional,
          selected: l?.selected !== false,
        })) as EstimateLine[]);
        setCurrency(row.currency_local || 'USD');
        fx.setRate(Number((row as any).exchange_rate) || 1);
        fx.setSource((row as any).fx_source || '');
        setDueDate(row.due_date ? String(row.due_date).slice(0, 10) : '');
        const cd: any = row.client_details || {};
        setInternalNotes(Array.isArray(cd.internal_notes) ? cd.internal_notes : []);
        setClientDetails({
          name: cd.name || '', email: cd.email || '', phone: cd.phone || '', address: cd.address || '',
          doctor_name: cd.doctor_name || '', clinic_name: cd.clinic_name || '', company_name: cd.company_name || '',
          gst_number: cd.gst_number || '', contact_person: cd.contact_person || '',
          entity_type: cd.entity_type || '', entity_id: cd.entity_id || '',
        });
        const md: any = row.merchant_details || {};
        setMerchantDetails({
          name: md.name || '', email: md.email || '', phone: md.phone || '', address: md.address || '',
          gst_number: md.gst_number || '', bank_details: md.bank_details || '', terms_conditions: md.terms_conditions || '',
        });
      } catch (e: any) { toast.error(e.message); }
      finally { setLoading(false); }
    })();
  }, [estimateId]);

  // Load merchant defaults from app_settings.org_profile once.
  useEffect(() => {
    if (isEdit) return; // edit mode keeps the snapshot taken at creation time
    (async () => {
      const { data } = await supabase.from('app_settings').select('value').eq('key', 'org_profile').maybeSingle();
      const v: any = data?.value || {};
      setMerchantDetails(m => ({
        name: m.name || v.brand_name || v.clinic_name || v.company_name || '',
        email: m.email || v.email || '',
        phone: m.phone || v.phone || '',
        address: m.address || v.address || '',
        gst_number: m.gst_number || v.gst_number || '',
        bank_details: m.bank_details || v.bank_details || '',
        terms_conditions: m.terms_conditions || v.terms_conditions || v.invoice_terms || '',
      }));
    })();
  }, [isEdit]);

  // Live client search over CRM entities (company / clinic / doctor / lab).
  useEffect(() => {
    if (!clientQuery.trim()) { setClientResults([]); return; }
    const t = setTimeout(async () => {
      const like = `%${clientQuery.trim()}%`;
      const { data } = await supabase
        .from('settings_entities')
        .select('id, entity_name, entity_type, contact_person, email, phone, address, city, state, country, gst_number')
        .eq('is_deleted', false)
        .or([
          `entity_name.ilike.${like}`,
          `contact_person.ilike.${like}`,
          `email.ilike.${like}`,
          `phone.ilike.${like}`,
        ].join(','))
        .limit(8);
      setClientResults((data as any) || []);
    }, 250);
    return () => clearTimeout(t);
  }, [clientQuery]);

  const pickClient = (e: EntityHit) => {
    const addr = [e.address, e.city, e.state, e.country].filter(Boolean).join(', ');
    setClientDetails(cd => ({
      ...cd,
      name: e.entity_name || cd.name,
      email: e.email || cd.email,
      phone: e.phone || cd.phone,
      address: addr || cd.address,
      gst_number: e.gst_number || cd.gst_number,
      contact_person: e.contact_person || cd.contact_person,
      entity_type: e.entity_type,
      entity_id: e.id,
      doctor_name: e.entity_type === 'doctor' ? e.entity_name : cd.doctor_name,
      clinic_name: e.entity_type === 'clinic' ? e.entity_name : cd.clinic_name,
      company_name: e.entity_type === 'company' ? e.entity_name : cd.company_name,
    }));
    if (!patientName.trim()) setPatientName(e.entity_name);
    setClientQuery('');
    setClientResults([]);
  };

  // Live patient search across name / display id / doctor / clinic / lab / company / email.
  useEffect(() => {
    if (!patientQuery.trim()) { setPatientResults([]); return; }
    const t = setTimeout(async () => {
      const q = patientQuery.replace(/[,()]/g, ' ').trim();
      const like = `%${q}%`;
      const { data } = await supabase
        .from('patients')
        .select('id, patient_id_label, patient_name, doctor_name, clinic_name, lab_name, company_name, contact_email, contact_phone')
        .or([
          `patient_name.ilike.${like}`,
          `patient_id_label.ilike.${like}`,
          `doctor_name.ilike.${like}`,
          `clinic_name.ilike.${like}`,
          `lab_name.ilike.${like}`,
          `company_name.ilike.${like}`,
          `contact_email.ilike.${like}`,
        ].join(','))
        .limit(8);
      setPatientResults((data as any) || []);
    }, 250);
    return () => clearTimeout(t);
  }, [patientQuery]);

  const totals = useMemo(() => computeTotals(lines), [lines]);

  const addLines = (newLines: EstimateLine[]) => setLines(ls => [...ls, ...newLines]);
  const updateLine = (id: string, patch: Partial<EstimateLine>) =>
    setLines(ls => ls.map(l => l.id === id ? { ...l, ...patch } : l));
  const removeLine = (id: string) => setLines(ls => ls.filter(l => l.id !== id));

  const pickPatient = (r: PatientHit) => {
    setPatientId(r.id);
    setPatientName(r.patient_name);
    setClientDetails(cd => ({
      ...cd,
      name: r.patient_name || cd.name,
      email: r.contact_email || cd.email,
      phone: r.contact_phone || cd.phone,
      doctor_name: r.doctor_name || cd.doctor_name,
      clinic_name: r.clinic_name || cd.clinic_name,
      company_name: r.company_name || cd.company_name,
    }));
    setPatientResults([]);
    setPatientQuery('');
  };

  const save = async (andSend: boolean) => {
    if (!patientName.trim()) { toast.error('Pick a client / project'); return; }
    if (lines.length === 0) { toast.error('Add at least one line'); return; }
    if (!canEditEstimates) { toast.error('You can view estimates but not change them'); return; }
    if (statusLocked) { toast.error('This estimate is locked — duplicate it to make changes'); return; }
    setBusy(true);
    try {
      const resolvedFx = isEdit
        ? { rate: currency === BASE_CURRENCY ? 1 : Number(fx.rate), source: fx.source || 'historical stored rate' }
        : await fx.resolveForSave(currency);
      const payload = {
        patient_id: patientId,
        patient_name: patientName,
        is_dynamic: isDynamic,
        lines,
        currency_local: currency,
        exchange_rate: resolvedFx.rate,
        fx_source: currency === 'USD' ? null : resolvedFx.source,
        due_date: dueDate || null,
        client_details: { ...clientDetails, name: clientDetails.name || patientName, internal_notes: internalNotes } as Record<string, unknown>,
        merchant_details: { ...merchantDetails } as Record<string, unknown>,
      };
      const inv = estimateId
        ? await updateEstimate(estimateId, payload)
        : await createEstimate(payload);
      if (andSend) {
        const sent = await sendEstimate(inv.id, { expiresInDays: 30 });
        toast.success('Estimate sent');
        const url = shareUrlFor(sent.share_token);
        navigator.clipboard?.writeText(url).catch(() => {});
        toast.message('Share link copied', { description: url });
        navigate('/billing/estimates');
        return;
      } else {
        toast.success(estimateId ? 'Estimate updated' : 'Estimate saved as draft');
      }
      navigate('/billing/estimates');
    } catch (e: any) { toast.error(e.message); }
    finally { setBusy(false); }
  };

  if (loading) return <div className="p-10 flex justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;

  return (
    <div className="p-4 space-y-4 max-w-5xl mx-auto">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-semibold flex items-center gap-2">
            {isEdit ? 'Edit Estimate' : 'New Estimate'}
            {isEdit && <Badge variant="outline" className="capitalize">{status}</Badge>}
          </h1>
          <p className="text-xs text-muted-foreground">Draft a quote from the product catalog, share it with your client. On approval it becomes a final invoice — record payments and expenses on it like any other invoice.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => navigate('/billing/estimates')}>All estimates</Button>
          {shareToken && (
            <>
              <Button variant="outline" size="sm" onClick={() => { navigator.clipboard?.writeText(shareUrlFor(shareToken)); toast.success('Share link copied'); }}>
                <Copy className="h-3.5 w-3.5 mr-1" /> Copy link
              </Button>
              <Button variant="outline" size="sm" onClick={() => window.open(shareUrlFor(shareToken), '_blank')}>
                <ExternalLink className="h-3.5 w-3.5 mr-1" /> Open
              </Button>
            </>
          )}
        </div>
      </div>

      {statusLocked && (
        <Card className="p-3 text-sm bg-muted/40">
          This estimate has been {status} by the client and is read-only. Use <strong>Duplicate</strong> from the estimates list to build a revised version.
        </Card>
      )}
      {!statusLocked && !canEditEstimates && (
        <Card className="p-3 text-sm bg-muted/40">
          View only — your role can read estimates but not create or change them. An administrator can switch this on in Roles &amp; Permissions.
        </Card>
      )}
      <fieldset disabled={!canEditEstimates} className="contents">

      {internalNotes.length > 0 && (
        <Card className="p-3 space-y-1.5">
          <div className="text-sm font-medium">Client notes (internal)</div>
          <p className="text-[11px] text-muted-foreground">Captured from the share link. Never printed on the estimate or invoice.</p>
          {internalNotes.map((n, i) => (
            <div key={i} className="text-xs border rounded p-2">
              <div className="text-[11px] text-muted-foreground">{new Date(n.at).toLocaleString()} · {n.decision}</div>
              <div>{n.text}</div>
            </div>
          ))}
        </Card>
      )}

      {/* Client picker */}
      <Card className="p-3 space-y-2">
        <Label>Client</Label>
        <div className="relative">
          <Search className="absolute left-2 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
          <Input className="pl-8" placeholder="Search clients — company, clinic, doctor, lab, contact, email…" value={clientQuery} onChange={e => setClientQuery(e.target.value)} />
        </div>
        {clientResults.length > 0 && (
          <div className="border rounded-md divide-y max-h-64 overflow-y-auto">
            {clientResults.map(r => (
              <button key={r.id} type="button" className="w-full text-left px-2 py-1.5 hover:bg-accent text-sm" onClick={() => pickClient(r)}>
                <div className="font-medium">{r.entity_name} <Badge variant="secondary" className="ml-1 text-[10px] capitalize">{r.entity_type}</Badge></div>
                <div className="text-[11px] text-muted-foreground">{[r.contact_person, r.email, r.phone, r.city].filter(Boolean).join(' · ')}</div>
              </button>
            ))}
          </div>
        )}

        <Label className="pt-2 block">Project (optional)</Label>
        {patientId ? (
          <div className="flex items-center gap-2">
            <div className="flex-1 text-sm">
              <div className="font-medium">{patientName}</div>
              <div className="text-[11px] text-muted-foreground">
                {[clientDetails.doctor_name && `Dr. ${clientDetails.doctor_name}`, clientDetails.clinic_name, clientDetails.company_name].filter(Boolean).join(' · ')}
              </div>
            </div>
            <Button size="sm" variant="ghost" onClick={() => { setPatientId(null); setPatientName(''); }}>Change</Button>
          </div>
        ) : (
          <>
            <div className="relative">
              <Search className="absolute left-2 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input className="pl-8" placeholder="Search projects, doctor, clinic, company, email…" value={patientQuery} onChange={e => setPatientQuery(e.target.value)} />
            </div>
            {patientResults.length > 0 && (
              <div className="border rounded-md divide-y max-h-64 overflow-y-auto">
                {patientResults.map(r => (
                  <button key={r.id} type="button" className="w-full text-left px-2 py-1.5 hover:bg-accent text-sm"
                    onClick={() => pickPatient(r)}>
                    <div className="font-medium">{r.patient_name} <span className="text-xs text-muted-foreground">{r.patient_id_label}</span></div>
                    <div className="text-[11px] text-muted-foreground">
                      {[r.doctor_name && `Dr. ${r.doctor_name}`, r.clinic_name, r.lab_name, r.company_name].filter(Boolean).join(' · ')}
                    </div>
                  </button>
                ))}
              </div>
            )}
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              or use a free-form name: <Input className="h-7" value={patientName} onChange={e => setPatientName(e.target.value)} placeholder="Client name" />
            </div>
          </>
        )}
      </Card>

      {/* Client details */}
      <Card className="p-3 space-y-2">
        <div className="text-sm font-medium">Client details <span className="text-[11px] text-muted-foreground">(auto-filled from project — edit as needed)</span></div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          <Input placeholder="Client name" value={clientDetails.name} onChange={e => setClientDetails(c => ({ ...c, name: e.target.value }))} />
          <Input placeholder="Email" value={clientDetails.email} onChange={e => setClientDetails(c => ({ ...c, email: e.target.value }))} />
          <Input placeholder="Phone" value={clientDetails.phone} onChange={e => setClientDetails(c => ({ ...c, phone: e.target.value }))} />
          <Input placeholder="Doctor" value={clientDetails.doctor_name} onChange={e => setClientDetails(c => ({ ...c, doctor_name: e.target.value }))} />
          <Input placeholder="Clinic" value={clientDetails.clinic_name} onChange={e => setClientDetails(c => ({ ...c, clinic_name: e.target.value }))} />
          <Input placeholder="Company" value={clientDetails.company_name} onChange={e => setClientDetails(c => ({ ...c, company_name: e.target.value }))} />
          <Input placeholder="Contact person" value={clientDetails.contact_person} onChange={e => setClientDetails(c => ({ ...c, contact_person: e.target.value }))} />
          <Input placeholder="GST / Tax ID" value={clientDetails.gst_number} onChange={e => setClientDetails(c => ({ ...c, gst_number: e.target.value }))} />
        </div>
        <Textarea placeholder="Address" value={clientDetails.address} onChange={e => setClientDetails(c => ({ ...c, address: e.target.value }))} rows={2} />
      </Card>

      {/* Merchant details */}
      <Card className="p-3 space-y-2">
        <div className="text-sm font-medium">Your company details <span className="text-[11px] text-muted-foreground">(defaults from org profile — carry to final invoice)</span></div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          <Input placeholder="Company name" value={merchantDetails.name} onChange={e => setMerchantDetails(m => ({ ...m, name: e.target.value }))} />
          <Input placeholder="Email" value={merchantDetails.email} onChange={e => setMerchantDetails(m => ({ ...m, email: e.target.value }))} />
          <Input placeholder="Phone" value={merchantDetails.phone} onChange={e => setMerchantDetails(m => ({ ...m, phone: e.target.value }))} />
          <Input placeholder="GST / Tax ID" value={merchantDetails.gst_number} onChange={e => setMerchantDetails(m => ({ ...m, gst_number: e.target.value }))} />
        </div>
        <Textarea placeholder="Company address" value={merchantDetails.address} onChange={e => setMerchantDetails(m => ({ ...m, address: e.target.value }))} rows={2} />
        <Textarea placeholder="Bank / UPI details (shown on printed invoice)" value={merchantDetails.bank_details} onChange={e => setMerchantDetails(m => ({ ...m, bank_details: e.target.value }))} rows={2} />
        <div>
          <Label className="text-xs">Terms &amp; conditions</Label>
          <Textarea placeholder="Payment terms, warranties, etc. — carried to the final invoice." value={merchantDetails.terms_conditions} onChange={e => setMerchantDetails(m => ({ ...m, terms_conditions: e.target.value }))} rows={3} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label className="text-xs">Currency</Label>
            <SearchableSelect
              value={currency}
              onValueChange={(v) => { setCurrency(v); fx.setRate(v === BASE_CURRENCY ? 1 : 0); fx.setSource(''); }}
              options={CURRENCY_LIST.map(c => ({ value: c.code, label: `${c.symbol} ${c.code} — ${c.name}`, keywords: c.name }))}
              placeholder="Currency"
              searchPlaceholder="Search currencies…"
            />
          </div>
          <div>
            <Label className="text-xs">Valid until</Label>
            <Input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} />
          </div>
          {currency !== 'USD' && (
            <div className="col-span-2">
              <Label className="text-xs">Exchange rate (1 USD = ? {currency})</Label>
              <Input type="number" step="0.0001" min="0" value={fx.rate}
                onChange={e => { fx.setRate(parseFloat(e.target.value) || 0); fx.setSource('entered manually'); }}
                disabled={!canOverrideFx} />
              <p className="text-[10px] text-muted-foreground mt-0.5">
                {fx.source ? `Source: ${fx.source}. ` : ''}Frozen when saved; carried to the invoice.{!canOverrideFx ? ' Only accounts / finance roles can change it.' : ''}
              </p>
              {!isEdit && currency !== defaultCurrency && (
                <p className="text-[10px] text-muted-foreground mt-0.5">Enter custom FX rate or click Save with live rate fetch</p>
              )}
            </div>
          )}
        </div>
      </Card>

      {/* Mode + Lines */}
      <Card className="p-3 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Switch checked={isDynamic} onCheckedChange={setIsDynamic} />
            <div>
              <div className="text-sm font-medium">Dynamic estimate</div>
              <div className="text-[11px] text-muted-foreground">Client can toggle optional lines and adjust quantities on the share page.</div>
            </div>
          </div>
          <Button size="sm" variant="outline" className="gap-1" onClick={() => setPickerOpen(true)}><Plus className="h-3.5 w-3.5" /> Add from catalog</Button>
        </div>

        <div className="space-y-2">
          {lines.map(l => (
            <div key={l.id} className="grid grid-cols-2 sm:grid-cols-[1fr,70px,90px,90px,80px,40px,40px] gap-1 items-center border-b sm:border-0 pb-2 sm:pb-0">
              <Input className="col-span-2 sm:col-span-1" value={l.name} onChange={e => updateLine(l.id, { name: e.target.value })} />
              <Input type="number" value={l.qty} onChange={e => updateLine(l.id, { qty: Number(e.target.value) })} placeholder="Qty" />
              <Input type="number" value={l.unit_price} onChange={e => updateLine(l.id, { unit_price: Number(e.target.value) })} placeholder="Unit" />
              <Input type="number" value={l.freight_per_unit} onChange={e => updateLine(l.id, { freight_per_unit: Number(e.target.value) })} placeholder="Freight" />
              <Input type="number" value={l.tax_rate} onChange={e => updateLine(l.id, { tax_rate: Number(e.target.value) })} placeholder="Tax %" />
              {isDynamic ? (
                <label className="text-[10px] flex items-center gap-1 justify-center" title="Client can toggle off">
                  <input type="checkbox" checked={!!l.optional} onChange={e => updateLine(l.id, { optional: e.target.checked })} /> opt
                </label>
              ) : <div />}
              <Button size="icon" variant="ghost" onClick={() => removeLine(l.id)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
            </div>
          ))}
          {lines.length === 0 && <p className="text-xs text-muted-foreground py-4 text-center">Add lines from the catalog to get started.</p>}
        </div>

        <div className="border-t pt-2 grid grid-cols-4 gap-2 text-sm">
          <div><div className="text-[11px] text-muted-foreground">Subtotal</div>{formatMoney(totals.subtotal, currency)}</div>
          <div><div className="text-[11px] text-muted-foreground">Freight</div>{formatMoney(totals.freight, currency)}</div>
          <div><div className="text-[11px] text-muted-foreground">Tax</div>{formatMoney(totals.tax, currency)}</div>
          <div className="font-semibold"><div className="text-[11px] text-muted-foreground">Grand total</div>{formatMoney(totals.grand_total, currency)}</div>
        </div>
      </Card>

      </fieldset>

      {isEdit && estimateId && (
        <RecordHistoryPanel entityType="invoice" entityId={estimateId} />
      )}

      <div className="sticky bottom-0 z-20 -mx-4 px-4 py-3 bg-background/95 backdrop-blur border-t flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
        <CancelExitButton to="/billing/estimates" size="default" className="w-full sm:w-auto" disabled={busy} />
        <SubmitButton variant="outline" className="w-full sm:w-auto" busy={draftGuard.busy || busy} stage={draftGuard.stage} disabled={locked}
          onClick={() => draftGuard.run(async (setStage) => { setStage('Saving estimate…'); await save(false); })}>{isEdit ? 'Save changes' : 'Save draft'}</SubmitButton>
        <SubmitButton className="w-full sm:w-auto" busy={shareGuard.busy || busy} stage={shareGuard.stage} disabled={locked}
          onClick={() => shareGuard.run(async (setStage) => { setStage('Saving estimate…'); await save(true); })}>{shareToken ? 'Save & re-share' : 'Save & share'}</SubmitButton>
      </div>

      <ProductPicker open={pickerOpen} onClose={() => setPickerOpen(false)} onPick={addLines} allowOptional={isDynamic} />
    </div>
  );
}

interface PatientHit {
  id: string;
  patient_id_label: string | null;
  patient_name: string;
  doctor_name?: string | null;
  clinic_name?: string | null;
  lab_name?: string | null;
  company_name?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
}

interface ClientDetails {
  name: string; email: string; phone: string; address: string;
  doctor_name: string; clinic_name: string; company_name: string;
  gst_number: string; contact_person: string;
  entity_type: string; entity_id: string;
}

interface EntityHit {
  id: string;
  entity_name: string;
  entity_type: string;
  contact_person?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  gst_number?: string | null;
}
interface MerchantDetails {
  name: string; email: string; phone: string; address: string;
  gst_number: string; bank_details: string; terms_conditions: string;
}

/* ------------------------- Product picker dialog ------------------------- */

function ProductPicker({ open, onClose, onPick, allowOptional }: {
  open: boolean; onClose: () => void;
  onPick: (lines: EstimateLine[]) => void;
  allowOptional: boolean;
}) {
  const [products, setProducts] = useState<Product[]>([]);
  const [variants, setVariants] = useState<Record<string, ProductVariant[]>>({});
  const [q, setQ] = useState('');

  useEffect(() => {
    if (!open) return;
    listProducts({ activeOnly: true }).then(async ps => {
      setProducts(ps);
      const vmap: Record<string, ProductVariant[]> = {};
      await Promise.all(ps.map(async p => { vmap[p.id] = await listVariants(p.id); }));
      setVariants(vmap);
    });
  }, [open]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return products;
    return products.filter(p => p.name.toLowerCase().includes(s) || (p.description ?? '').toLowerCase().includes(s));
  }, [products, q]);

  const pick = (p: Product, v?: ProductVariant) => {
    const eff = effectivePrice(p, v);
    onPick([{
      id: crypto.randomUUID(),
      product_id: p.id,
      variant_id: v?.id ?? null,
      name: v ? `${p.name} — ${v.name}` : p.name,
      description: p.description ?? null,
      qty: 1,
      unit_price: eff.unit_price,
      freight_per_unit: eff.freight_per_unit,
      tax_rate: 0,
      images: p.images ?? [],
      optional: allowOptional ? false : undefined,
      selected: true,
    }]);
  };

  return (
    <Dialog open={open} onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
        <DialogHeader><DialogTitle>Add from catalog</DialogTitle></DialogHeader>
        <Input placeholder="Search…" value={q} onChange={e => setQ(e.target.value)} />
        <div className="flex-1 min-h-0 overflow-y-auto space-y-1 pr-1">
          {filtered.map(p => (
            <div key={p.id} className="border rounded p-2">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-medium">{p.name}</div>
                  <div className="text-[11px] text-muted-foreground">{p.kind} · base {p.base_price}</div>
                </div>
                {(!variants[p.id] || variants[p.id].length === 0) && (
                  <Button size="sm" variant="outline" onClick={() => { pick(p); }}>Add</Button>
                )}
              </div>
              {variants[p.id]?.length ? (
                <div className="mt-1 space-y-1">
                  {variants[p.id].map(v => (
                    <div key={v.id} className="flex items-center justify-between text-xs pl-3">
                      <span>{v.name} · {v.price_override ?? p.base_price}</span>
                      <Button size="sm" variant="ghost" onClick={() => pick(p, v)}>Add</Button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
          {filtered.length === 0 && <p className="text-xs text-muted-foreground py-6 text-center">No products.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}