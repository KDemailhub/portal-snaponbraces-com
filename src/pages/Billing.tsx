import BackButton from '@/components/BackButton';
import EntityRail from '@/components/EntityRail';
import RecordHistoryPanel from '@/components/RecordHistoryPanel';
import { useState, useEffect, useMemo, useRef } from 'react';
import { usePresetsLive } from '@/hooks/usePresetsLive';
import { ReadFailure } from '@/components/ui/read-failure';
import { firstReadError } from '@/lib/read-error';
import { safeNum, round2, CURRENCY_LIST, formatMoney, getCurrencySettings, getDefaultFx, getPreferredCurrency, PAYMENT_METHODS, paymentMethodLabel, resolveFxAtSave, round6 } from '@/lib/money';
import { getLiveFxRates } from '@/lib/fx-rates.functions';
import { useServerFn } from '@tanstack/react-start';
import { usePermissions } from '@/hooks/usePermissions';
import { useOrgRole } from '@/hooks/useOrgRole';
import { formatDate } from '@/lib/utils';
import { useParams, useNavigate, useSearchParams } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useUserScope } from '@/hooks/useUserScope';
import { resolveCrmContacts } from '@/lib/crm-resolve';
import { mergeUserIds, parseAssignmentSelection } from '@/lib/case-assignment';
import { AssigneeOption, formatAssigneeLabel, loadAssignableProfiles } from '@/lib/assignee-options';

import Header from '@/components/Header';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from 'sonner';
import { ArrowLeft, Printer, Save, Plus, Trash2, Receipt as ReceiptIcon, Loader2, Lock, DollarSign, AlertTriangle } from 'lucide-react';
import CancelExitButton from '@/components/CancelExitButton';
import { sendNotification } from '@/lib/notifications';
import { logAction } from '@/lib/audit';
import {
  createInvoice as svcCreateInvoice,
  updateInvoice as svcUpdateInvoice,
  softDeleteInvoice as svcSoftDeleteInvoice,
  recordReceipt as svcRecordReceipt,
  addExpense as svcAddExpense,
  linkProceduresToInvoice as svcLinkProcedures,
} from '@/services/billing';
import { Invoice, Receipt, Preset } from '@/types';
import ReAuthDialog, { requiresReAuth } from '@/components/ReAuthDialog';
import { format } from 'date-fns';
import { useRelationalNav } from '@/hooks/useRelationalNav';
import RelationalChip from '@/components/RelationalChip';
import ConfirmDialog from '@/components/ui/confirm-dialog';
import { normalizeInvoiceLines } from '@/lib/invoice-lines';
import CreditNotePanel from '@/components/billing/CreditNotePanel';
import { useRole } from '@/hooks/useRole';
import { canRecordPayment } from '@/lib/billing-permissions';
import { SubmitButton } from '@/components/ui/submit-button';
import { useSubmitGuard, useIdempotencyKey } from '@/lib/submit-guard';
import { applyProjectPrices } from '@/lib/org-prices';

const CURRENCIES = CURRENCY_LIST;

interface LineItem {
  description: string;
  hsn: string;
  qty: number;
  rate: number;
  disc_pct: number;
  gst_pct: number;
}

interface Expense {
  id: string;
  vendor_name: string;
  description: string;
  amount: number;
  currency: string;
  category: string;
  is_billable: boolean;
  notes: string;
  created_at: string;
  fx_rate?: number | null;
  fx_source?: string | null;
}

const emptyItem = (): LineItem => ({ description: '', hsn: '9993', qty: 1, rate: 0, disc_pct: 0, gst_pct: 18 });

const numberToWords = (n: number): string => {
  if (n === 0) return 'Zero';
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
    'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const convert = (num: number): string => {
    if (num < 20) return ones[num];
    if (num < 100) return tens[Math.floor(num / 10)] + (num % 10 ? ' ' + ones[num % 10] : '');
    if (num < 1000) return ones[Math.floor(num / 100)] + ' Hundred' + (num % 100 ? ' and ' + convert(num % 100) : '');
    if (num < 100000) return convert(Math.floor(num / 1000)) + ' Thousand' + (num % 1000 ? ' ' + convert(num % 1000) : '');
    if (num < 10000000) return convert(Math.floor(num / 100000)) + ' Lakh' + (num % 100000 ? ' ' + convert(num % 100000) : '');
    return convert(Math.floor(num / 10000000)) + ' Crore' + (num % 10000000 ? ' ' + convert(num % 10000000) : '');
  };
  const whole = Math.floor(Math.abs(n));
  const paise = Math.round((Math.abs(n) - whole) * 100);
  let result = convert(whole);
  if (paise > 0) result += ' and ' + convert(paise) + ' Paise';
  return result + ' Only';
};

export default function Billing() {
  const { invoiceId } = useParams();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const { isAdmin, canAccessPatient, loading: scopeLoading } = useUserScope();
  const { role } = useRole();
  const navigate = useNavigate();
  const { openPreview } = useRelationalNav();
  const isNew = !invoiceId;

  const [loading, setLoading] = useState(!isNew);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [allPresets, setAllPresets] = useState<Preset[]>([]);
  const [expensePresets, setExpensePresets] = useState<Preset[]>([]);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [showReceiptForm, setShowReceiptForm] = useState(false);
  const [showExpenseForm, setShowExpenseForm] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [rightTab, setRightTab] = useState('payments');
  const viewOnly = !isNew && searchParams.get('edit') !== 'true';
  // Staff-only reason for changing an existing invoice's amount. Saved to the
  // audit trail only — never printed or shown on patient-facing outputs.
  const originalTotalRef = useRef<number | null>(null);
  const [editReason, setEditReason] = useState('');
  const [forceView, setForceView] = useState(viewOnly);
  // Recording a payment is NOT editing the invoice: it is allowed on a
  // read-only / locked / non-draft document, and is gated by role only.
  const mayRecordPayment = !isNew && (isAdmin || canRecordPayment(role));
  const { busy: savingReceipt, stage: receiptStage, run: runReceipt } = useSubmitGuard();
  const { key: receiptIdemKey, rotate: rotateReceiptKey } = useIdempotencyKey(invoiceId);
  // Bumped when realtime detects another user updated this invoice / its
  // receipts / its expenses. Forces the main loader to re-run so two
  // accountants on the same invoice see each other's changes within ~1s.
  const [reloadKey, setReloadKey] = useState(0);

  // Invoice state
  const [status, setStatus] = useState<string>('draft');
  const [patientName, setPatientName] = useState('');
  const [patientId, setPatientId] = useState<string | null>(null);
  const [phaseId, setPhaseId] = useState<string | null>(null);
  const [invoiceNumber, setInvoiceNumber] = useState('');
  // Issuing organisation's legal identity, printed on the bill when set.
  const [issuer, setIssuer] = useState<{ legal_name: string | null; tax_identifier: string | null; billing_address: string | null; invoice_footer: string | null } | null>(null);
  useEffect(() => {
    if (!invoiceId || invoiceId === 'new') { setIssuer(null); return; }
    let cancelled = false;
    (async () => {
      const { data: inv } = await supabase.from('invoices').select('issuer_org_id').eq('id', invoiceId).maybeSingle();
      if (!inv?.issuer_org_id) { if (!cancelled) setIssuer(null); return; }
      const { data: org } = await supabase.from('organisations').select('legal_name, tax_identifier, billing_address, invoice_footer').eq('id', inv.issuer_org_id).maybeSingle();
      if (!cancelled) setIssuer(org ?? null);
    })();
    return () => { cancelled = true; };
  }, [invoiceId, invoiceNumber]);
  const [invoiceDate, setInvoiceDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [dueDate, setDueDate] = useState('');
  const [placeOfSupply, setPlaceOfSupply] = useState('');
  const [gstNumber, setGstNumber] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [defaultCurrency, setDefaultCurrency] = useState('USD');
  const [exchangeRate, setExchangeRate] = useState<number>(1);
  // Where the frozen rate came from — stored on the invoice for audit.
  const [fxSource, setFxSource] = useState<string>('');
  const fetchLiveFx = useServerFn(getLiveFxRates);
  const { can: canPerm } = usePermissions();
  const { memberships } = useOrgRole();
  const canOverrideFx = isAdmin || canPerm('finance', 'edit') || canPerm('invoicing', 'approve');
  // New invoice: start in the organisation's / workspace's billing currency.
  const orgKey = memberships.map(m => m.org_id).join(',');
  useEffect(() => {
    if (!isNew) return;
    let alive = true;
    getPreferredCurrency(memberships.map(m => m.org_id)).then((cur) => {
      if (!alive) return;
      setDefaultCurrency(cur);
      setCurrency(cur);
      void proposeRate(cur);
    }).catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNew, orgKey]);
  const proposeRate = async (cur: string) => {
    if (cur === 'USD') { setExchangeRate(1); setFxSource(''); return; }
    try {
      const live = await fetchLiveFx();
      const r = live?.rates?.[cur];
      if (r && r > 0) { setExchangeRate(round6(r)); setFxSource(`live market rate ${live!.rate_date} (${live!.source})`); return; }
    } catch { /* fall back to workspace default */ }
    const s = await getCurrencySettings();
    setExchangeRate(round6(getDefaultFx(cur, s)));
    setFxSource(`workspace default rate${s.default_fx_updated_at ? ` (updated ${s.default_fx_updated_at.slice(0, 10)})` : ''}`);
  };
  const [merchantDetails, setMerchantDetails] = useState({ name: '', email: '', address: '', bank_details: '' });
  const [clientDetails, setClientDetails] = useState({ name: '', email: '', address: '' });
  const [items, setItems] = useState<LineItem[]>([emptyItem()]);
  const [caseRequestId, setCaseRequestId] = useState<string | null>(null);
  // Visit (appointment) this invoice was raised from, if any.
  const [appointmentId, setAppointmentId] = useState<string | null>(null);
  const [primaryUserId, setPrimaryUserId] = useState<string | null>(null);
  const [secondaryUserIds, setSecondaryUserIds] = useState<string[]>([]);

  // Receipt form
  const [receiptAmount, setReceiptAmount] = useState('');
  const [receiptDate, setReceiptDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [receiptMethod, setReceiptMethod] = useState('cash');
  const [receiptRef, setReceiptRef] = useState('');
  const [receiptNotes, setReceiptNotes] = useState('');

  // Expense form
  const [expVendor, setExpVendor] = useState('');
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expCategory, setExpCategory] = useState('general');
  const [expBillable, setExpBillable] = useState(false);
  const [expNotes, setExpNotes] = useState('');

  // Patient search
  const [patientSearch, setPatientSearch] = useState('');
  const [patientResults, setPatientResults] = useState<{ id: string; patient_name: string; patient_id_label?: string | null; doctor_name: string | null; clinic_name: string | null; lab_name?: string | null; company_name?: string | null }[]>([]);
  const [patientSearchFocused, setPatientSearchFocused] = useState(false);

  // Phase/Plan data for selected patient
  const [patientPhases, setPatientPhases] = useState<{ id: string; phase_name: string }[]>([]);
  const [patientPlans, setPatientPlans] = useState<{ id: string; plan_name: string; phase_id: string }[]>([]);
  const [showPresetPicker, setShowPresetPicker] = useState(false);

  // User assignment
  const [allProfiles, setAllProfiles] = useState<AssigneeOption[]>([]);
  const profileLabel = formatAssigneeLabel;

  useEffect(() => {
    if (scopeLoading) return;

    let isActive = true;
    loadAssignableProfiles(user?.id, isAdmin).then((profiles) => {
      if (isActive) setAllProfiles(profiles);
    });

    return () => {
      isActive = false;
    };
  }, [user?.id, isAdmin, scopeLoading]);

  const presetsTick = usePresetsLive('presets');
  const [rawPresets, setRawPresets] = useState<Preset[]>([]);
  // Clinic price list: the project's organisation overrides the standard price
  // for the procedures it chose; everything else stays standard.
  useEffect(() => {
    let alive = true;
    (async () => {
      const all = await applyProjectPrices(patientId, rawPresets as unknown as (Preset & { id: string; unit_price: number | null })[]);
      if (!alive) return;
      setAllPresets(all as unknown as Preset[]);
      setPresets((all as unknown as Preset[]).filter(p => p.category === 'fee' || p.category === 'item' || p.category === 'fee_item'));
      setExpensePresets((all as unknown as Preset[]).filter(p => p.category === 'expense_item'));
    })();
    return () => { alive = false; };
  }, [rawPresets, patientId]);
  useEffect(() => {
    supabase.from('presets').select('*').eq('is_deleted', false).order('name').limit(2000).then(({ data }) => {
      setRawPresets((data || []) as unknown as Preset[]);
    });

    // Pre-fill from query params (bill from phase/plan)
    const prefillPatientId = searchParams.get('patientId');
    const prefillPatientName = searchParams.get('patientName');
    const prefillPhaseId = searchParams.get('phaseId');
    const procedurePrefill = searchParams.get('prefill');
    const prefillAppointmentId = searchParams.get('appointmentId');
    if (isNew && prefillAppointmentId) setAppointmentId(prefillAppointmentId);
    if (isNew && procedurePrefill) {
      // Two accepted shapes:
      //   1. compact  → "name:rate:tooth|tooth:presetId,name:rate::"
      //   2. JSON     → {"lines":[{"name","qty","unit_price"}]}  (production-job handoff)
      const decoded = (() => { try { return decodeURIComponent(procedurePrefill); } catch { return procedurePrefill; } })();
      if (decoded.trim().startsWith('{')) {
        try {
          const parsed = JSON.parse(decoded) as { lines?: { name?: string; qty?: number; unit_price?: number }[] };
          const jsonItems: LineItem[] = (parsed.lines || [])
            .filter(l => (l.name || '').trim())
            .map(l => ({
              description: l.name!.trim(),
              hsn: '9993',
              qty: Math.max(1, Number(l.qty) || 1),
              rate: Number(l.unit_price ?? 0),
              disc_pct: 0,
              gst_pct: 18,
            }));
          if (jsonItems.length) setItems(jsonItems);
        } catch { /* fall through to compact parsing below */ }
      }
    }
    if (isNew && procedurePrefill && !procedurePrefill.trim().startsWith('%7B') && !procedurePrefill.trim().startsWith('{')) {
      const rawItems = procedurePrefill.split(',').map((raw) => {
        const parts = raw.split(':');
        const description = (parts[0] || '').trim();
        if (!description) return null;
        const rate = Number(parts[1] || 0);
        const teeth = (parts[2] || '').split('|').filter(Boolean);
        const presetId = (parts[3] || '').trim() || null;
        return { description, rate, teeth, presetId };
      }).filter(Boolean) as { description: string; rate: number; teeth: string[]; presetId: string | null }[];

      // Resolve missing rates from the catalog by preset id (last-line safety net).
      const missingPresetIds = rawItems.filter(i => !i.rate && i.presetId).map(i => i.presetId!) as string[];
      const fillFromCatalog = async () => {
        let priceMap: Record<string, { unit_price: number | null; tax_rate: number | null }> = {};
        if (missingPresetIds.length) {
          const { data: rows } = await supabase.from('presets')
            .select('id, unit_price, tax_rate')
            .in('id', missingPresetIds);
          const priced = await applyProjectPrices(prefillPatientId, (rows || []) as { id: string; unit_price: number | null; tax_rate: number | null }[]);
          priced.forEach(r => { priceMap[r.id] = { unit_price: r.unit_price, tax_rate: r.tax_rate }; });
        }
        const parsedItems: LineItem[] = rawItems.map(i => {
          const fallback = i.presetId ? priceMap[i.presetId] : null;
          const rate = i.rate || Number(fallback?.unit_price || 0);
          const gst = fallback?.tax_rate != null ? Number(fallback.tax_rate) : 18;
          return {
            description: `${i.description}${i.teeth.length ? ` (${i.teeth.join(', ')})` : ''}`,
            hsn: '9993',
            qty: 1,
            rate,
            disc_pct: 0,
            gst_pct: gst,
          };
        });
        if (parsedItems.length) setItems(parsedItems);
      };
      fillFromCatalog();
    }
    if (prefillPatientId) {
      setPatientId(prefillPatientId);
      // Fetch full patient + resolve CRM for pre-filled patient
      (async () => {
        const { data: patientFull } = await supabase.from('patients').select('*').eq('id', prefillPatientId).single();
        if (patientFull) {
          const { data: linkedCaseRequest } = await supabase.from('case_requests').select('user_id, dynamic_data').eq('patient_id', prefillPatientId).eq('is_deleted', false).order('created_at', { ascending: false }).limit(1).maybeSingle();
          const explicitAssignments = parseAssignmentSelection((linkedCaseRequest?.dynamic_data as Record<string, any> | undefined) || null);
          setPatientName(patientFull.patient_name);
          setClientDetails(prev => ({ ...prev, name: patientFull.patient_name }));

          // CRM resolution for auto-populating client/merchant details
          const crm = await resolveCrmContacts({
            clinic_name: patientFull.clinic_name,
            doctor_name: patientFull.doctor_name,
            lab_name: patientFull.lab_name,
            company_name: patientFull.company_name,
          });
          let resolvedEmail = crm.primaryUserEmail || crm.client?.email || patientFull.contact_email || '';
          if (!resolvedEmail && crm.primaryUserId) {
            const { data: puProfile } = await supabase.from('profiles').select('email').eq('user_id', crm.primaryUserId).single();
            if (puProfile?.email) resolvedEmail = puProfile.email;
          }
          setClientDetails({
            name: crm.client?.entityName || patientFull.patient_name,
            email: resolvedEmail,
            address: crm.client?.address || '',
          });
          if (crm.client?.gstNumber) setGstNumber(crm.client.gstNumber);
          if (crm.client?.state) setPlaceOfSupply(crm.client.state);
          const resolvedPrimary = explicitAssignments.primaryUserId || patientFull.primary_user_id || crm.primaryUserId || null;
          const resolvedSecondary = mergeUserIds(explicitAssignments.secondaryUserIds, patientFull.secondary_user_id, crm.entityCircleUserIds, linkedCaseRequest?.user_id).filter(uid => uid !== resolvedPrimary);
          setPrimaryUserId(resolvedPrimary);
          setSecondaryUserIds(resolvedSecondary);
          if (crm.merchant) {
            setMerchantDetails(prev => ({
              ...prev,
              name: crm.merchant!.name || prev.name,
              email: crm.merchant!.email || prev.email,
              address: crm.merchant!.address || prev.address,
            }));
          }
        }
        const { data: phasesData } = await supabase.from('phases').select('id, phase_name').eq('patient_id', prefillPatientId).eq('is_deleted', false).order('phase_order');
        setPatientPhases(phasesData || []);
        // Pull plans early so the Plan chip can resolve from ?planId=
        const phaseIds = (phasesData || []).map(d => d.id);
        if (phaseIds.length > 0) {
          const { data: plansData } = await supabase.from('treatment_plans').select('id, plan_name, phase_id, case_request_id').in('phase_id', phaseIds);
          setPatientPlans((plansData || []) as any);
          // If a planId was passed but no phaseId, infer the phase from the plan.
          const planIdParam = searchParams.get('planId');
          if (!prefillPhaseId && planIdParam) {
            const planRow = (plansData || []).find(p => p.id === planIdParam);
            if (planRow?.phase_id) setPhaseId(planRow.phase_id);
          }
        }
        const planOptionId = searchParams.get('planOptionId');
        if (!prefillPhaseId && planOptionId) {
          const { data: option } = await supabase.from('treatment_plan_options').select('id').eq('id', planOptionId).maybeSingle();
          if (option && phasesData?.length) setPhaseId(phasesData[phasesData.length - 1].id);
        }
      })();
    } else if (prefillPatientName) {
      setPatientName(prefillPatientName);
      setClientDetails(prev => ({ ...prev, name: prefillPatientName }));
    }
    if (prefillPhaseId) setPhaseId(prefillPhaseId);

    if (!isNew && invoiceId) {
      Promise.all([
        supabase.from('invoices').select('*').eq('id', invoiceId).single(),
        supabase.from('receipts').select('*').eq('invoice_id', invoiceId).order('payment_date'),
        supabase.from('expenses').select('*').eq('invoice_id', invoiceId).eq('is_deleted', false).order('created_at'),
      ]).then(async ([invRes, recRes, expRes]) => {
        const { data: inv } = invRes;
        const { data: recs } = recRes;
        const { data: exps } = expRes;
        // Money screen: a failed read must never present a blank editable
        // invoice that could be saved over the real one.
        const readErr = firstReadError(invRes, recRes, expRes);
        if (readErr) {
          setLoadError(readErr);
          setLoading(false);
          return;
        }
        setLoadError(null);
        if (inv) {
          setStatus(inv.status);
          setPatientName(inv.patient_name);
          setPatientId(inv.patient_id);
          setPhaseId(inv.phase_id);
          setInvoiceNumber(inv.invoice_number || '');
          setInvoiceDate(inv.created_at ? format(new Date(inv.created_at), 'yyyy-MM-dd') : '');
          setDueDate(inv.due_date || '');
          setPlaceOfSupply(inv.place_of_supply || '');
          setAppointmentId((inv as any).appointment_id || null);
          setGstNumber(inv.gst_number || '');
          setCurrency((inv as any).currency || inv.currency_local || 'USD');
          setExchangeRate(Number((inv as any).exchange_rate ?? 1) || 1);
          setFxSource((inv as any).fx_source || '');
          setMerchantDetails((inv.merchant_details as any) || { name: '', email: '', address: '', bank_details: '' });
          setClientDetails((inv.client_details as any) || { name: '', email: '', address: '' });
          {
            const normalized = normalizeInvoiceLines(inv.items);
            setItems(normalized.length ? normalized : [emptyItem()]);
            originalTotalRef.current = Number((inv as any).amount_usd ?? 0) || 0;
          }
          setCaseRequestId(inv.case_request_id);
          setPrimaryUserId(inv.primary_user_id);
          setSecondaryUserIds((inv.secondary_user_ids as string[]) || []);
          setIsLocked((inv as any).is_locked || false);
        }
        setReceipts((recs || []) as unknown as Receipt[]);
        setExpenses((exps || []) as unknown as Expense[]);
        // Fetch phases for existing invoice's patient
        if (inv?.patient_id) {
          const { data: phasesData } = await supabase.from('phases').select('id, phase_name').eq('patient_id', inv.patient_id).eq('is_deleted', false).order('phase_order');
          setPatientPhases(phasesData || []);
          const phaseIds = (phasesData || []).map(d => d.id);
          if (phaseIds.length > 0) {
            const { data: plansData } = await supabase.from('treatment_plans').select('id, plan_name, phase_id').in('phase_id', phaseIds);
            setPatientPlans((plansData || []) as any);
          }
        }
        setLoading(false);
      });
    } else {
      // Bill numbers are assigned by the server on save (per issuing organisation's series),
      // so two clinics or two tabs can never take the same number.
      setInvoiceNumber('');
      const due = new Date();
      due.setDate(due.getDate() + 30);
      setDueDate(format(due, 'yyyy-MM-dd'));
    }
  }, [invoiceId, isAdmin, isNew, searchParams, user, reloadKey, presetsTick]);

  // P1 (Audit 2.1): subscribe to realtime changes on this specific invoice
  // plus its receipts and expenses, so multi-user edits stay in sync.
  useEffect(() => {
    if (isNew || !invoiceId) return;
    let pending: ReturnType<typeof setTimeout> | null = null;
    const bump = () => {
      if (pending) clearTimeout(pending);
      pending = setTimeout(() => setReloadKey((k) => k + 1), 400);
    };
    const ch = supabase
      .channel(`billing-detail-${invoiceId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'invoices', filter: `id=eq.${invoiceId}` }, bump)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'receipts', filter: `invoice_id=eq.${invoiceId}` }, bump)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'expenses', filter: `invoice_id=eq.${invoiceId}` }, bump)
      .subscribe();
    return () => {
      if (pending) clearTimeout(pending);
      supabase.removeChannel(ch);
    };
  }, [invoiceId, isNew]);

  // Patient search (RBAC-scoped) — show dropdown on focus
  useEffect(() => {
    if (!patientSearchFocused) { setPatientResults([]); return; }
    const t = setTimeout(async () => {
      let query = supabase.from('patients').select('id, patient_name, patient_id_label, doctor_name, clinic_name, lab_name, company_name, user_id, primary_user_id, secondary_user_id');
      if (patientSearch.length >= 1) {
        query = query.or(`patient_name.ilike.%${patientSearch}%,patient_id_label.ilike.%${patientSearch}%`);
      }
      const { data } = await query.limit(20);
      const results = (data || []).filter(p => canAccessPatient(p));
      setPatientResults(results.slice(0, 10));
    }, 200);
    return () => clearTimeout(t);
  }, [patientSearch, patientSearchFocused, canAccessPatient]);

  const selectPatient = async (p: typeof patientResults[0]) => {
    setPatientId(p.id);
    setPatientName(p.patient_name);
    setPatientSearch('');
    setPatientResults([]);
    setPatientSearchFocused(false);

    // Fetch full patient record
    const { data: patientFull } = await supabase.from('patients').select('*').eq('id', p.id).single();
    const { data: linkedCaseRequest } = await supabase.from('case_requests').select('user_id, dynamic_data').eq('patient_id', p.id).eq('is_deleted', false).order('created_at', { ascending: false }).limit(1).maybeSingle();
    const explicitAssignments = parseAssignmentSelection((linkedCaseRequest?.dynamic_data as Record<string, any> | undefined) || null);

    // Use CRM resolve for auto-population
    const crm = await resolveCrmContacts({
      clinic_name: patientFull?.clinic_name || p.clinic_name,
      doctor_name: patientFull?.doctor_name || p.doctor_name,
      lab_name: patientFull?.lab_name || (p as any).lab_name,
      company_name: patientFull?.company_name || (p as any).company_name,
    });

    // Client details from CRM
    const clientAddr = crm.client
      ? crm.client.address
      : [p.clinic_name, p.doctor_name].filter(Boolean).join(' • ');
    // Resolve primary user email: CRM primaryUserEmail > entity email > patient contact email
    let resolvedEmail = crm.primaryUserEmail || crm.client?.email || patientFull?.contact_email || '';
    if (!resolvedEmail) {
      const puId = patientFull?.primary_user_id || crm.primaryUserId;
      if (puId) {
        const { data: puProfile } = await supabase.from('profiles').select('email').eq('user_id', puId).single();
        if (puProfile?.email) resolvedEmail = puProfile.email;
      }
    }
    setClientDetails({
      name: crm.client?.entityName || p.patient_name,
      email: resolvedEmail,
      address: clientAddr,
    });

    if (crm.client?.gstNumber) setGstNumber(crm.client.gstNumber);
    if (crm.client?.state) setPlaceOfSupply(crm.client.state);

    // Resolve primary user from CRM if not set on patient
    const resolvedPrimary = explicitAssignments.primaryUserId || patientFull?.primary_user_id || crm.primaryUserId || null;
    const resolvedSecondary = mergeUserIds(explicitAssignments.secondaryUserIds, patientFull?.secondary_user_id, crm.entityCircleUserIds, linkedCaseRequest?.user_id).filter(uid => uid !== resolvedPrimary);
    setPrimaryUserId(resolvedPrimary);
    setSecondaryUserIds(resolvedSecondary);

    // Merchant details from lab
    if (crm.merchant) {
      setMerchantDetails(prev => ({
        ...prev,
        name: crm.merchant!.name || prev.name,
        email: crm.merchant!.email || prev.email,
        address: crm.merchant!.address || prev.address,
      }));
    }

    // Fetch phases and plans for the patient
    const { data: phasesData } = await supabase.from('phases').select('id, phase_name, created_at').eq('patient_id', p.id).eq('is_deleted', false).order('phase_order');
    setPatientPhases(phasesData || []);
    if (phasesData && phasesData.length > 0) {
      const preferredPhaseId = phaseId && phasesData.some(phase => phase.id === phaseId)
        ? phaseId
        : phasesData[phasesData.length - 1].id;
      setPhaseId(preferredPhaseId);
      const { data: plansData } = await supabase.from('treatment_plans').select('id, plan_name, phase_id, case_request_id').in('phase_id', phasesData.map(d => d.id));
      setPatientPlans((plansData || []) as any);

      // Auto-populate line items from linked case request's request_items
      if (isNew) {
        let caseReqId: string | null = null;
        let requestItems: any[] = [];

        // Try from plan's case_request_id first
        if (plansData && plansData.length > 0) {
          const planWithRequest = plansData.find((pl: any) => pl.case_request_id);
          if (planWithRequest) {
            caseReqId = (planWithRequest as any).case_request_id;
            const { data: caseReq } = await supabase.from('case_requests').select('request_type, request_items').eq('id', caseReqId!).single();
            if (caseReq) requestItems = (caseReq as any).request_items || [];
          }
        }
        // Fallback: look up case_requests by patient_id
        if (requestItems.length === 0) {
          const { data: patientCases } = await supabase.from('case_requests').select('id, request_type, request_items').eq('patient_id', p.id).eq('is_deleted', false).order('created_at', { ascending: false }).limit(1);
          if (patientCases && patientCases.length > 0) {
            caseReqId = patientCases[0].id;
            requestItems = (patientCases[0] as any).request_items || [];
          }
        }

        if (caseReqId) setCaseRequestId(caseReqId);

        // Build line items from request_items (with qty/rate from snapshot) or fallback to preset match
        if (requestItems.length > 0) {
          const lineItems: LineItem[] = requestItems.map((item: any) => {
            const preset = allPresets.find(pr => pr.category === 'request_type' && pr.name === item.request_type);
            return {
              description: item.request_type || 'Service',
              hsn: '9993',
              qty: item.qty || 1,
              rate: item.rate || preset?.unit_price || preset?.fee_usd || 0,
              disc_pct: 0,
              gst_pct: preset?.tax_rate || 18,
            };
          });
          setItems(lineItems);
        } else if (caseReqId) {
          // Single request_type fallback
          const { data: cr } = await supabase.from('case_requests').select('request_type').eq('id', caseReqId).single();
          if (cr?.request_type) {
            const preset = allPresets.find(pr => pr.category === 'request_type' && pr.name === cr.request_type);
            if (preset) {
              setItems([{
                description: preset.name,
                hsn: '9993', qty: 1,
                rate: preset.unit_price || preset.fee_usd || 0,
                disc_pct: 0, gst_pct: preset.tax_rate || 18,
              }]);
            }
          }
        }
      }
    }
  };

  const currencySymbol = CURRENCIES.find(c => c.code === currency)?.symbol || currency;

  // Calculations
  const totals = useMemo(() => {
    let subtotal = 0, totalDiscount = 0, totalTax = 0;
    items.forEach(item => {
      const lineTotal = item.qty * item.rate;
      const disc = lineTotal * (item.disc_pct / 100);
      const taxable = lineTotal - disc;
      const tax = taxable * (item.gst_pct / 100);
      subtotal += lineTotal;
      totalDiscount += disc;
      totalTax += tax;
    });
    // Money columns are numeric(14,2): round each component before summing so
    // the displayed grand total matches what the database stores exactly.
    const s = round2(subtotal), d = round2(totalDiscount), t = round2(totalTax);
    const taxableAmount = round2(s - d);
    const grandTotal = round2(taxableAmount + t);
    return { subtotal: s, totalDiscount: d, taxableAmount, totalTax: t, grandTotal };
  }, [items]);

  const totalPaid = round2(receipts.reduce((s, r) => s + safeNum(r.amount), 0));
  const balanceDue = round2(totals.grandTotal - totalPaid);
  const totalExpenses = round2(expenses.reduce((s, e) => s + safeNum(e.amount), 0));

  const addItem = () => setItems(prev => [...prev, emptyItem()]);
  const removeItem = (i: number) => setItems(prev => prev.filter((_, j) => j !== i));
  const updateItem = (i: number, field: keyof LineItem, value: any) => {
    setItems(prev => prev.map((item, j) => j === i ? { ...item, [field]: value } : item));
  };

  const applyPreset = (preset: Preset) => {
    setItems(prev => [...prev, {
      description: preset.name, hsn: '9993', qty: 1,
      rate: preset.unit_price || preset.fee_usd || 0, disc_pct: 0,
      gst_pct: preset.tax_rate || 18,
    }]);
  };

  const saveInvoice = async (newStatus?: string) => {
    if (!user || !patientName) { toast.error('Project name required'); return; }
    if (!isAdmin && isNew) { toast.error('Only admin can create invoices'); return; }
    if (!isAdmin && !isNew && status !== 'draft') { toast.error('Only admin can edit non-draft invoices'); return; }
    // Place of Supply is optional — some clients (export invoices, DTC receipts)
    // do not need it. Persist when provided, skip validation otherwise.
    if (isLocked) { toast.error('This invoice is locked (paid). Cannot edit.'); return; }
    const amountChanged = !isNew && originalTotalRef.current !== null
      && Math.abs(round2(totals.grandTotal) - round2(originalTotalRef.current)) >= 0.01;
    if (amountChanged && !editReason.trim()) {
      toast.error('Enter an internal reason for changing the invoice amount');
      return;
    }
    setSaving(true);
    try {
      const resolvedFx = isNew
        ? await resolveFxAtSave(currency, exchangeRate, fxSource, fetchLiveFx)
        : { rate: currency === 'USD' ? 1 : Number(exchangeRate), source: fxSource || 'historical stored rate', capturedAt: new Date().toISOString() };
      setExchangeRate(resolvedFx.rate);
      setFxSource(resolvedFx.source);
      const finalStatus = newStatus || status;
      const payload = {
      patient_name: patientName,
      patient_id: patientId,
      phase_id: phaseId,
      user_id: user.id,
      status: finalStatus,
      amount_usd: totals.grandTotal,
      items: items as any,
      merchant_details: merchantDetails as any,
      client_details: clientDetails as any,
      // New bills: the server assigns the number from the issuing organisation's series.
      invoice_number: isNew ? null : invoiceNumber,
      display_id: isNew ? null : invoiceNumber,
      due_date: dueDate || null,
      place_of_supply: placeOfSupply,
      gst_number: gstNumber || null,
      hsn_code: '9993',
      case_request_id: caseRequestId,
      balance_due: balanceDue,
      currency_local: currency,
      exchange_rate: resolvedFx.rate,
      fx_source: currency === 'USD' ? null : resolvedFx.source,
      fx_captured_at: resolvedFx.capturedAt,
      primary_user_id: primaryUserId,
      secondary_user_ids: secondaryUserIds.length > 0 ? secondaryUserIds : null,
      appointment_id: appointmentId,
      awaiting_reception: searchParams.get('awaitingReception') === '1' && finalStatus === 'draft',
      };
      // Get linked procedure IDs from URL params
      const linkedProcIds = searchParams.get('procedureIds')?.split(',').filter(Boolean) || [];

      if (isNew) {
        const res = await svcCreateInvoice(payload as Record<string, unknown>, { force: true });
        if (!res.saved) throw new Error(res.error || 'Failed to save');
        const newId = (res.data as { id: string }).id;
        // Read back the number the server assigned (issuer's own series).
        const { data: numRow } = await supabase.from('invoices').select('invoice_number').eq('id', newId).maybeSingle();
        const invoiceNumber = (numRow?.invoice_number as string | null) || '';
        setInvoiceNumber(invoiceNumber);

        // Link procedures to the new invoice
        if (linkedProcIds.length > 0) {
          await svcLinkProcedures(newId, linkedProcIds);
        }

        toast.success(finalStatus === 'sent' ? 'Invoice saved & published' : 'Invoice created');
        await logAction({ action: 'Invoice Created', target_type: 'invoice', target_id: newId, target_name: invoiceNumber, user_id: user.id, user_name: user.email || '', details: `Created invoice for ${patientName}, amount ${currencySymbol}${safeNum(totals.grandTotal).toFixed(2)}${linkedProcIds.length > 0 ? `, linked ${linkedProcIds.length} procedures` : ''}`, new_value: finalStatus });
        // Notify patient owner when invoice is sent
        if (finalStatus === 'sent' && primaryUserId && user && primaryUserId !== user.id) {
          sendNotification({
            userId: primaryUserId,
            eventType: 'invoice_sent',
            placeholders: { patient_name: patientName, invoice_number: invoiceNumber, invoice_amount: `${currencySymbol}${safeNum(totals.grandTotal).toFixed(2)}` },
            link: `/billing/${newId}`,
          });
        }
        navigate(`/billing/${newId}`);
      } else {
        const res = await svcUpdateInvoice(invoiceId!, payload as Record<string, unknown>, {
          previousStatus: status,
          patientId,
        });
        if (!res.saved) throw new Error(res.error || 'Failed to update');
        setStatus(finalStatus);
        await logAction({ action: 'Invoice Updated', target_type: 'invoice', target_id: invoiceId!, target_name: invoiceNumber, user_id: user.id, user_name: user.email || '', details: amountChanged
          ? `Amount changed ${currencySymbol}${safeNum(originalTotalRef.current).toFixed(2)} → ${currencySymbol}${safeNum(totals.grandTotal).toFixed(2)} · status ${finalStatus} · Internal reason: ${editReason.trim()}`
          : `Updated invoice status to ${finalStatus}${editReason.trim() ? ` · Internal reason: ${editReason.trim()}` : ''}`,
          old_value: amountChanged ? String(round2(originalTotalRef.current ?? 0)) : status,
          new_value: amountChanged ? String(round2(totals.grandTotal)) : finalStatus, severity: (finalStatus === 'draft' && status !== 'draft') ? 'critical' : 'normal' });
        // Notify on status change to 'sent'
        if (finalStatus === 'sent' && status !== 'sent' && primaryUserId && user && primaryUserId !== user.id) {
          sendNotification({
            userId: primaryUserId,
            eventType: 'invoice_sent',
            placeholders: { patient_name: patientName, invoice_number: invoiceNumber, invoice_amount: `${currencySymbol}${safeNum(totals.grandTotal).toFixed(2)}` },
            link: `/billing/${invoiceId}`,
          });
        }
        toast.success(finalStatus === 'sent' ? 'Invoice updated & published' : 'Invoice saved');
        originalTotalRef.current = round2(totals.grandTotal);
        setEditReason('');
        // Exit edit mode after a successful save so the screen returns to the
        // read-only view (consistent with PatientDetail's Edit Case Info).
        if (searchParams.get('edit') === 'true') {
          navigate(`/billing/${invoiceId}`, { replace: true });
        }
      }
    } catch (e: any) {
      toast.error(e.message || 'Failed to save');
    } finally { setSaving(false); }
  };

  const recordReceipt = async () => {
    if (!invoiceId || !receiptAmount) return;
    if (!mayRecordPayment) { toast.error('You do not have permission to record payments'); return; }
    const amount = round2(receiptAmount);
    if (amount <= 0) { toast.error('Amount must be greater than 0'); return; }
    if (PAYMENT_METHODS.find(m => m.value === receiptMethod)?.refRequired && !receiptRef.trim()) { toast.error('Enter the transaction code for this payment'); return; }
    await runReceipt(async () => {
    const newTotalPaid = totalPaid + amount;
    const newBalance = totals.grandTotal - newTotalPaid;
    let newStatus = status;
    if (newBalance <= 0) newStatus = 'paid';
    else if (newTotalPaid > 0) newStatus = 'partially_paid';
    const shouldLock = newBalance <= 0;

    const res = await svcRecordReceipt({
      invoiceId,
      patientId,
      amount,
      paymentDate: receiptDate,
      paymentMethod: receiptMethod,
      referenceNumber: receiptRef || null,
      notes: receiptNotes || null,
      idempotencyKey: receiptIdemKey,
      invoiceUpdate: {
        status: newStatus,
        balance_due: Math.max(newBalance, 0),
        is_locked: shouldLock,
      },
      previousStatus: status,
      invoiceNumber,
    });

    if (!res.saved) { toast.error(res.error || 'Failed to record payment'); return; }
    rotateReceiptKey();

    setReceipts(prev => [...prev, res.data as unknown as Receipt]);
    setStatus(newStatus);
    setIsLocked(shouldLock);

    // Notify patient owner about payment
    if (primaryUserId && user && primaryUserId !== user.id) {
      sendNotification({
        userId: primaryUserId,
        eventType: 'payment_received',
        placeholders: { patient_name: patientName, invoice_number: invoiceNumber, payment_amount: `${currencySymbol}${safeNum(amount).toFixed(2)}`, balance_due: `${currencySymbol}${Math.max(newBalance, 0).toFixed(2)}` },
        link: `/billing/${invoiceId}`,
      });
    }

    setShowReceiptForm(false);
    setReceiptAmount(''); setReceiptRef(''); setReceiptNotes('');

    if (newBalance < 0) {
      toast.success(`Payment recorded. Credit of ${currencySymbol}${Math.abs(newBalance).toFixed(2)}.`);
    } else if (newBalance === 0) {
      toast.success('Payment recorded. Invoice fully paid & locked!');
    } else {
      toast.success(`Payment recorded. Balance: ${currencySymbol}${safeNum(newBalance).toFixed(2)}`);
    }
    });
  };

  const addExpense = async () => {
    if (!invoiceId || !expDesc) return;
    const res = await svcAddExpense({
      invoiceId,
      patientId,
      vendorName: expVendor,
      description: expDesc,
      amount: parseFloat(expAmount) || 0,
      currency,
      baseCurrency: 'USD',
      fxRate: currency === 'USD' ? 1 : exchangeRate,
      fxSource: currency === 'USD' ? 'base currency' : fxSource,
      fxCapturedAt: new Date().toISOString(),
      category: expCategory,
      isBillable: expBillable,
      notes: expNotes || null,
      userId: primaryUserId || user!.id,
    });
    if (!res.saved) { toast.error(res.error || 'Failed to record expense'); return; }
    setExpenses(prev => [...prev, res.data as unknown as Expense]);
    setShowExpenseForm(false);
    setExpVendor(''); setExpDesc(''); setExpAmount(''); setExpNotes('');
    toast.success('Expense recorded');
  };

  if (loading) return <div className="min-h-screen flex items-center justify-center"><p className="text-muted-foreground">Loading...</p></div>;
  if (loadError) return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <ReadFailure
        what="this invoice"
        detail={loadError}
        onRetry={() => { setLoading(true); setLoadError(null); setReloadKey(k => k + 1); }}
        className="max-w-md"
      />
    </div>
  );

  const isEditable = !forceView && !isLocked && (isAdmin || (status === 'draft'));

  return (
    <div className="min-h-screen bg-background">
      <Header title={isNew ? 'New Invoice' : `Invoice ${invoiceNumber}`} leftActions={
        <BackButton fallback="/billing" />
      } />
      <main className="container mx-auto px-4 xl:px-8 py-6 print:hidden max-w-screen-2xl">
        {/* Lock banner */}
        {isLocked && (
          <div className="flex items-center gap-2 p-3 mb-4 rounded-lg bg-warning/10 border border-warning/30 text-sm">
            <Lock className="w-4 h-4 text-warning" />
            <span className="text-warning font-medium">This invoice is locked (paid with receipts). It cannot be edited.</span>
          </div>
        )}
        {!isAdmin && !isNew && status !== 'draft' && (
          <div className="flex items-center gap-2 p-3 mb-4 rounded-lg bg-info/10 border border-info/30 text-sm">
            <AlertTriangle className="w-4 h-4 text-info" />
            <span className="text-info font-medium">View Only — This invoice is not in draft status. Contact an admin to make changes.</span>
          </div>
        )}

        {forceView && isAdmin && !isLocked && (
          <div className="flex items-center gap-2 p-3 mb-4 rounded-lg bg-muted border text-sm">
            <span className="text-muted-foreground">Viewing in read-only mode.</span>
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => { setForceView(false); if (invoiceId) navigate(`/billing/${invoiceId}?edit=true`, { replace: true }); }}>Switch to Edit</Button>
          </div>
        )}

        {/* Top action bar */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono text-lg font-bold">{invoiceNumber || 'New'}</span>
            {patientId && <EntityRail patientId={patientId} />}
            {isEditable ? (
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger className="w-32 h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="draft">Draft</SelectItem>
                  <SelectItem value="sent">Sent</SelectItem>
                  <SelectItem value="partially_paid">Partially Paid</SelectItem>
                  <SelectItem value="paid">Paid</SelectItem>
                  <SelectItem value="overdue">Overdue</SelectItem>
                  <SelectItem value="cancelled">Cancelled</SelectItem>
                </SelectContent>
              </Select>
            ) : (
              <Badge variant="outline">{status.replace('_', ' ')}</Badge>
            )}
            {patientId && (
              <RelationalChip type="patient" id={patientId} label={patientName || 'Project'} />
            )}
            {caseRequestId && (
              <RelationalChip type="case" id={caseRequestId} label="Case" className="text-[10px]" />
            )}
            {appointmentId && (
              <Badge
                variant="outline"
                className="text-[10px] cursor-pointer hover:bg-muted"
                onClick={() => navigate(`/visit/${appointmentId}`)}
                title="Open the visit this invoice came from"
              >
                🩺 Visit
              </Badge>
            )}
            {phaseId && (
              <Badge variant="outline" className="text-[10px]">
                📁 {patientPhases.find(p => p.id === phaseId)?.phase_name || 'Phase'}
              </Badge>
            )}
            {(() => {
              const planIdParam = searchParams.get('planId');
              const planForChip = patientPlans.find(p => p.id === planIdParam);
              return planForChip ? (
                <RelationalChip type="plan" id={planForChip.id} label={planForChip.plan_name} className="text-[10px]" />
              ) : null;
            })()}
            {primaryUserId && (
              <Badge variant="secondary" className="text-[10px]">
                👤 {allProfiles.find(p => p.user_id === primaryUserId)?.display_name || 'User'}
              </Badge>
            )}
            {isLocked && <Lock className="w-4 h-4 text-warning" />}
          </div>
          <div className="flex flex-wrap gap-2">
            {isEditable && (
              <>
                {!isNew && (
                  <Input
                    aria-label="Internal reason for change"
                    placeholder="Internal reason (staff only)"
                    className="h-8 w-56 text-xs print:hidden"
                    value={editReason}
                    onChange={e => setEditReason(e.target.value)}
                  />
                )}
                <CancelExitButton to="/billing" />
                <Button variant="outline" size="sm" onClick={() => saveInvoice()} disabled={saving}>
                  {saving ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Save className="w-3 h-3 mr-1" />} Save Draft
                </Button>
                <Button size="sm" onClick={() => saveInvoice('sent')} disabled={saving}>
                  {saving ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Save className="w-3 h-3 mr-1" />} Save & Publish
                </Button>
              </>
            )}
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="w-3 h-3 mr-1" /> Print
            </Button>
            {isAdmin && !isNew && (
              <Button variant="destructive" size="sm" onClick={() => setConfirmDeleteOpen(true)}>
                <Trash2 className="w-3 h-3 mr-1" /> Delete
              </Button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* LEFT: Invoice editor (8/12) */}
          <div className="lg:col-span-8 space-y-4">
            {/* Credit notes — corrections are separate linked documents, never edits. */}
            {!isNew && invoiceId && (
              <CreditNotePanel
                invoiceId={invoiceId}
                invoiceNumber={invoiceNumber}
                invoiceTotal={safeNum(totals.grandTotal)}
                status={status}
                currencySymbol={currencySymbol}
                canIssue={isAdmin}
                onIssued={() => setReloadKey(k => k + 1)}
              />
            )}
            {/* Internal notes carried in from an estimate approval / rejection.
                Never printed; visible only to staff. */}
            {Array.isArray((clientDetails as any).internal_notes) && (clientDetails as any).internal_notes.length > 0 && (
              <Card className="border-warning/30 bg-warning/10">
                <CardHeader className="pb-2"><CardTitle className="text-sm">Client notes (internal)</CardTitle></CardHeader>
                <CardContent className="space-y-1.5">
                  {(clientDetails as any).internal_notes.map((n: any, i: number) => (
                    <div key={i} className="text-xs">
                      <span className="font-medium capitalize">{n.decision || 'note'}</span>
                      {n.at && <span className="text-muted-foreground"> · {format(new Date(n.at), 'dd MMM yyyy HH:mm')}</span>}
                      <div className="whitespace-pre-wrap">{n.text}</div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}
            {/* Patient / Client */}
            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-sm">Client Details</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                 <div className="relative">
                   <Label className="text-xs">Project Name *</Label>
                  <Input
                    value={patientName}
                    onChange={e => { if (!isEditable) return; setPatientName(e.target.value); setPatientSearch(e.target.value); }}
                     placeholder="Search or type project name..."
                    disabled={!isEditable}
                    onFocus={() => setPatientSearchFocused(true)}
                    onBlur={() => setTimeout(() => setPatientSearchFocused(false), 200)}
                  />
                  {patientSearchFocused && (
                    <div className="absolute z-10 w-full mt-1 bg-popover border rounded-md shadow-md max-h-48 overflow-y-auto">
                      {patientResults.length > 0 ? patientResults.map(p => (
                        <div key={p.id} className="px-3 py-2 text-sm hover:bg-accent cursor-pointer" onClick={() => selectPatient(p)}>
                          <span className="font-medium">{p.patient_name}</span>
                           {p.patient_id_label && <span className="text-muted-foreground text-xs"> • {p.patient_id_label}</span>}
                          {p.doctor_name && <span className="text-muted-foreground"> • {p.doctor_name}</span>}
                          {p.clinic_name && <span className="text-muted-foreground text-xs"> • {p.clinic_name}</span>}
                        </div>
                      )) : (
                         <div className="px-3 py-2 text-sm text-muted-foreground">No projects found</div>
                      )}
                    </div>
                  )}
                </div>
                {/* Phase/Plan selector */}
                {patientId && patientPhases.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-border/50">
                    <div>
                      <Label className="text-xs">Phase</Label>
                      <Select value={phaseId || '__none__'} onValueChange={v => setPhaseId(v === '__none__' ? null : v)} disabled={!isEditable}>
                        <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select phase..." /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">None</SelectItem>
                          {patientPhases.map(ph => <SelectItem key={ph.id} value={ph.id}>{ph.phase_name}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    {phaseId && patientPlans.filter(p => p.phase_id === phaseId).length > 0 && (
                      <div>
                        <Label className="text-xs">Plan (for reference)</Label>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {patientPlans.filter(p => p.phase_id === phaseId).map(pl => (
                            <RelationalChip key={pl.id} type="plan" id={pl.id} label={pl.plan_name} className="text-[10px]" />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div><Label className="text-xs">Email</Label><Input value={clientDetails.email} onChange={e => setClientDetails(p => ({ ...p, email: e.target.value }))} disabled={!isEditable} /></div>
                  <div><Label className="text-xs">Address</Label><Input value={clientDetails.address || ''} onChange={e => setClientDetails(p => ({ ...p, address: e.target.value }))} disabled={!isEditable} /></div>
                </div>
                {/* Assign to users */}
                {allProfiles.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-border/50">
                    <div>
                      <Label className="text-xs">Assign Primary User</Label>
                      <SearchableSelect
                        value={primaryUserId || '__none__'}
                        onValueChange={v => setPrimaryUserId(v === '__none__' ? null : v)}
                        disabled={!isEditable}
                        className="h-8 text-xs"
                        placeholder="Select..."
                        searchPlaceholder="Search people…"
                        options={[{ value: '__none__', label: 'None' }, ...allProfiles.map(p => ({ value: p.user_id, label: profileLabel(p) }))]}
                      />
                    </div>
                    <div>
                      <Label className="text-xs">Secondary Users</Label>
                      <SearchableSelect
                        value="__add__"
                        onValueChange={v => { if (v !== '__add__' && !secondaryUserIds.includes(v)) setSecondaryUserIds(prev => [...prev, v]); }}
                        disabled={!isEditable}
                        className="h-8 text-xs"
                        placeholder="Add user..."
                        searchPlaceholder="Search people…"
                        options={[
                          { value: '__add__', label: 'Add user...' },
                          ...allProfiles
                            .filter(p => p.user_id !== primaryUserId && !secondaryUserIds.includes(p.user_id))
                            .map(p => ({ value: p.user_id, label: profileLabel(p) })),
                        ]}
                      />
                      {secondaryUserIds.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {secondaryUserIds.map(uid => (
                            <Badge key={uid} variant="secondary" className="text-[10px] gap-1">
                              {profileLabel(allProfiles.find(p => p.user_id === uid) || { user_id: uid, display_name: uid.slice(0, 8), email: '', assignmentSummary: '' })}
                              {isEditable && <button onClick={() => setSecondaryUserIds(prev => prev.filter(x => x !== uid))} className="ml-0.5 hover:text-destructive">×</button>}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Invoice meta */}
            <Card>
              <CardContent className="p-4 grid grid-cols-2 md:grid-cols-3 gap-4">
                <div><Label className="text-xs">Invoice Date</Label><Input type="date" value={invoiceDate} onChange={e => setInvoiceDate(e.target.value)} disabled={!isEditable} /></div>
                <div><Label className="text-xs">Due Date</Label><Input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} disabled={!isEditable} /></div>
                <div>
                  <Label className="text-xs">Currency</Label>
                  <SearchableSelect
                    value={currency}
                    onValueChange={(v) => { setCurrency(v); setExchangeRate(v === 'USD' ? 1 : 0); setFxSource(''); }}
                    disabled={!isEditable}
                    className="h-10 text-sm"
                    options={CURRENCIES.map(c => ({ value: c.code, label: `${c.code} (${c.symbol})` }))}
                    searchPlaceholder="Search currencies…"
                  />
                </div>
                {currency !== 'USD' && (
                  <div>
                    <Label className="text-xs">Exchange Rate (1 USD = ? {currency})</Label>
                    <Input type="number" step="0.0001" min="0" value={exchangeRate} onChange={e => { setExchangeRate(parseFloat(e.target.value) || 0); setFxSource('entered manually'); }} disabled={!isEditable || !canOverrideFx} title={canOverrideFx ? undefined : 'Only accounts / finance roles can change the rate'} />
                    {fxSource && <p className="text-[10px] text-muted-foreground mt-0.5">Source: {fxSource}</p>}
                    {isNew && currency !== defaultCurrency && (
                      <p className="text-[10px] text-muted-foreground mt-0.5">Enter custom FX rate or click Save with live rate fetch</p>
                    )}
                    <p className="text-[10px] text-muted-foreground mt-0.5">
                      {totals.grandTotal > 0 && exchangeRate > 0
                        ? `${currencySymbol}${safeNum(totals.grandTotal).toFixed(2)} ≈ $${(totals.grandTotal / exchangeRate).toFixed(2)} USD`
                        : 'Frozen at save. Past totals never change if rate is updated later.'}
                    </p>
                  </div>
                )}
                <div className="md:col-span-2">
                  <Label className="text-xs">Place of Supply</Label>
                  <Input value={placeOfSupply} onChange={e => setPlaceOfSupply(e.target.value)} placeholder="e.g. Maharashtra, Dubai" disabled={!isEditable} />
                </div>
                <div><Label className="text-xs">GST Number</Label><Input value={gstNumber} onChange={e => setGstNumber(e.target.value)} placeholder="GSTIN" disabled={!isEditable} /></div>
              </CardContent>
            </Card>

            {/* Line items */}
            <Card>
              <CardHeader className="pb-3 flex flex-row items-center justify-between">
                <CardTitle className="text-sm">Line Items</CardTitle>
                {isEditable && presets.length > 0 && (
                  <SearchableSelect
                    value={null}
                    onValueChange={v => { const p = presets.find(x => x.id === v); if (p) applyPreset(p); }}
                    className="h-7 text-[10px] w-28"
                    placeholder="Apply Preset"
                    searchPlaceholder="Search presets…"
                    options={presets.map(p => ({ value: p.id, label: p.name }))}
                  />
                )}
              </CardHeader>
              <CardContent className="space-y-2">
                <div className="hidden sm:grid grid-cols-12 gap-2 text-[10px] font-medium text-muted-foreground uppercase tracking-wider px-1">
                  <div className="col-span-3">Description</div>
                  <div className="col-span-1">HSN</div>
                  <div className="col-span-1">Qty</div>
                  <div className="col-span-2">Rate</div>
                  <div className="col-span-1">Disc%</div>
                  <div className="col-span-1">GST%</div>
                  <div className="col-span-2 text-right">Amount</div>
                  <div className="col-span-1"></div>
                </div>
                {items.map((item, i) => {
                  const lineAmt = item.qty * item.rate;
                  const disc = lineAmt * (item.disc_pct / 100);
                  const amt = lineAmt - disc;
                  return (
                    <div key={i}>
                      {/* Desktop layout */}
                      <div className="hidden sm:grid grid-cols-12 gap-2 items-center">
                        <div className="col-span-3">
                          <Input className="h-9 text-sm" placeholder="Description" value={item.description} onChange={e => updateItem(i, 'description', e.target.value)} disabled={!isEditable} />
                        </div>
                        <Input className="h-9 text-sm col-span-1" value={item.hsn} onChange={e => updateItem(i, 'hsn', e.target.value)} disabled={!isEditable} />
                        <Input className="h-9 text-sm col-span-1 text-right tabular-nums" inputMode="decimal" type="number" value={item.qty} onChange={e => updateItem(i, 'qty', parseFloat(e.target.value) || 0)} disabled={!isEditable} />
                        <Input className="h-9 text-sm col-span-2 text-right tabular-nums" inputMode="decimal" type="number" value={item.rate} onChange={e => updateItem(i, 'rate', parseFloat(e.target.value) || 0)} disabled={!isEditable} />
                        <Input className="h-9 text-sm col-span-1 text-right tabular-nums" inputMode="decimal" type="number" value={item.disc_pct} onChange={e => updateItem(i, 'disc_pct', parseFloat(e.target.value) || 0)} disabled={!isEditable} />
                        <Input className="h-9 text-sm col-span-1 text-right tabular-nums" inputMode="decimal" type="number" value={item.gst_pct} onChange={e => updateItem(i, 'gst_pct', parseFloat(e.target.value) || 0)} disabled={!isEditable} />
                        <div className="col-span-2 text-right text-sm font-medium tabular-nums whitespace-nowrap">{currencySymbol}{safeNum(amt).toFixed(2)}</div>
                        <div className="col-span-1 flex justify-end">{isEditable && <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => removeItem(i)}><Trash2 className="w-3 h-3 text-destructive" /></Button>}</div>
                      </div>
                      {/* Mobile card layout */}
                      <div className="sm:hidden border rounded-lg p-3 space-y-2">
                        <Input className="h-8 text-xs" placeholder="Description" value={item.description} onChange={e => updateItem(i, 'description', e.target.value)} disabled={!isEditable} />
                        <div className="grid grid-cols-3 gap-2">
                          <div><Label className="text-[10px] text-muted-foreground">Qty</Label><Input className="h-8 text-xs text-right tabular-nums" inputMode="decimal" type="number" value={item.qty} onChange={e => updateItem(i, 'qty', parseFloat(e.target.value) || 0)} disabled={!isEditable} /></div>
                          <div><Label className="text-[10px] text-muted-foreground">Rate</Label><Input className="h-8 text-xs text-right tabular-nums" inputMode="decimal" type="number" value={item.rate} onChange={e => updateItem(i, 'rate', parseFloat(e.target.value) || 0)} disabled={!isEditable} /></div>
                          <div><Label className="text-[10px] text-muted-foreground">Amount</Label><div className="h-8 flex items-center justify-end text-sm font-medium tabular-nums whitespace-nowrap">{currencySymbol}{safeNum(amt).toFixed(2)}</div></div>
                        </div>
                        <details className="text-xs">
                          <summary className="cursor-pointer text-muted-foreground">HSN, Disc%, GST%</summary>
                          <div className="grid grid-cols-3 gap-2 mt-1">
                            <div><Label className="text-[10px] text-muted-foreground">HSN</Label><Input className="h-8 text-xs" value={item.hsn} onChange={e => updateItem(i, 'hsn', e.target.value)} disabled={!isEditable} /></div>
                            <div><Label className="text-[10px] text-muted-foreground">Disc%</Label><Input className="h-8 text-xs text-right tabular-nums" inputMode="decimal" type="number" value={item.disc_pct} onChange={e => updateItem(i, 'disc_pct', parseFloat(e.target.value) || 0)} disabled={!isEditable} /></div>
                            <div><Label className="text-[10px] text-muted-foreground">GST%</Label><Input className="h-8 text-xs text-right tabular-nums" inputMode="decimal" type="number" value={item.gst_pct} onChange={e => updateItem(i, 'gst_pct', parseFloat(e.target.value) || 0)} disabled={!isEditable} /></div>
                          </div>
                        </details>
                        {isEditable && <Button variant="ghost" size="sm" className="text-xs text-destructive" onClick={() => removeItem(i)}><Trash2 className="w-3 h-3 mr-1" /> Remove</Button>}
                      </div>
                    </div>
                  );
                })}
                {isEditable && (
                  <div className="flex gap-2 flex-wrap">
                    <Button variant="outline" size="sm" className="text-xs" onClick={addItem}><Plus className="w-3 h-3 mr-1" /> Add Item</Button>
                    <Button variant="outline" size="sm" className="text-xs" onClick={() => setShowPresetPicker(!showPresetPicker)}>
                      <DollarSign className="w-3 h-3 mr-1" /> Add from Presets
                    </Button>
                  </div>
                )}
                {showPresetPicker && (
                  <div className="border rounded-lg p-3 bg-muted/20 space-y-2">
                    <p className="text-xs font-medium text-muted-foreground">Select preset items to add:</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto">
                      {allPresets.filter(p => ['fee', 'item', 'fee_item', 'request_type'].includes(p.category)).map(p => (
                        <div key={p.id} className="flex items-center justify-between p-2 rounded border border-border/50 hover:bg-accent/50 cursor-pointer text-xs"
                          onClick={() => {
                            applyPreset(p);
                            toast.success(`Added: ${p.name}`);
                          }}>
                          <span className="font-medium truncate">{p.name}</span>
                          <span className="text-muted-foreground shrink-0">{currencySymbol}{p.unit_price || p.fee_usd || 0}</span>
                        </div>
                      ))}
                    </div>
                    <Button variant="ghost" size="sm" className="text-xs" onClick={() => setShowPresetPicker(false)}>Close</Button>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Totals */}
            <Card>
              <CardContent className="p-4 space-y-2">
                <div className="flex justify-between text-sm"><span className="text-muted-foreground">Subtotal</span><span className="tabular-nums whitespace-nowrap">{currencySymbol}{safeNum(totals.subtotal).toFixed(2)}</span></div>
                {totals.totalDiscount > 0 && (
                  <div className="flex justify-between text-sm"><span className="text-muted-foreground">Discount</span><span className="text-destructive tabular-nums whitespace-nowrap">-{currencySymbol}{safeNum(totals.totalDiscount).toFixed(2)}</span></div>
                )}
                <div className="flex justify-between text-sm"><span className="text-muted-foreground">Taxable Amount</span><span className="tabular-nums whitespace-nowrap">{currencySymbol}{safeNum(totals.taxableAmount).toFixed(2)}</span></div>
                <div className="flex justify-between text-sm"><span className="text-muted-foreground">GST</span><span className="tabular-nums whitespace-nowrap">{currencySymbol}{safeNum(totals.totalTax).toFixed(2)}</span></div>
                <Separator />
                <div className="flex justify-between text-lg font-bold"><span>Grand Total</span><span className="tabular-nums whitespace-nowrap">{currencySymbol}{safeNum(totals.grandTotal).toFixed(2)}</span></div>
                {currency === 'INR' && <p className="text-[10px] text-muted-foreground italic">{numberToWords(totals.grandTotal)}</p>}
              </CardContent>
            </Card>
          </div>

          {/* RIGHT: Payments + Expenses sidebar (4/12, sticky on lg+) */}
          <div className="space-y-4 lg:col-span-4 lg:sticky lg:top-20 lg:self-start">
            <Tabs value={rightTab} onValueChange={setRightTab}>
              <TabsList className="w-full">
                <TabsTrigger value="payments" className="text-xs flex-1">Payments</TabsTrigger>
                {isAdmin && <TabsTrigger value="expenses" className="text-xs flex-1">Expenses</TabsTrigger>}
              </TabsList>

              <TabsContent value="payments" className="mt-3">
                <Card>
                  <CardContent className="p-4 space-y-3">
                    <div className={`text-center p-3 rounded-lg ${balanceDue > 0 ? 'bg-destructive/10' : balanceDue < 0 ? 'bg-info/10' : 'bg-success/10'}`}>
                      <p className="text-xs text-muted-foreground">{balanceDue < 0 ? 'Credit Balance' : 'Balance Due'}</p>
                      <p className={`text-xl font-bold ${balanceDue > 0 ? 'text-destructive' : balanceDue < 0 ? 'text-info' : 'text-success'}`}>
                        {balanceDue < 0 ? `${currencySymbol}${Math.abs(balanceDue).toFixed(2)} credit` : `${currencySymbol}${safeNum(balanceDue).toFixed(2)}`}
                      </p>
                    </div>

                    {receipts.map(r => (
                      <div key={r.id} className="flex items-center justify-between text-sm border rounded-md p-2">
                        <div>
                          <p className="font-medium">{currencySymbol}{safeNum(r.amount).toFixed(2)}</p>
                          <p className="text-[10px] text-muted-foreground">{formatDate(r.payment_date)} • {paymentMethodLabel(r.payment_method)}</p>
                        </div>
                        {r.reference_number && <span className="text-[10px] text-muted-foreground font-mono">{r.reference_number}</span>}
                      </div>
                    ))}

                    {mayRecordPayment && !showReceiptForm && (
                      <Button variant="outline" size="sm" className="w-full text-xs" onClick={() => { setShowReceiptForm(true); setReceiptAmount(String(balanceDue > 0 ? safeNum(balanceDue).toFixed(2) : '')); }}>
                        <Plus className="w-3 h-3 mr-1" /> Record Payment
                      </Button>
                    )}

                    {showReceiptForm && mayRecordPayment && (
                      <div className="space-y-2 border rounded-lg p-3">
                        {forceView && (
                          <p className="text-[10px] text-muted-foreground">
                            Payments can be recorded without switching the invoice to edit mode.
                          </p>
                        )}
                        <div><Label className="text-xs">Amount</Label><Input type="number" value={receiptAmount} onChange={e => setReceiptAmount(e.target.value)} /></div>
                        <div><Label className="text-xs">Date</Label><Input type="date" value={receiptDate} onChange={e => setReceiptDate(e.target.value)} /></div>
                        <div>
                          <Label className="text-xs">Method</Label>
                          <Select value={receiptMethod} onValueChange={setReceiptMethod}>
                            <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {PAYMENT_METHODS.map(m => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        </div>
                        <div><Label className="text-xs">Reference #</Label><Input value={receiptRef} onChange={e => setReceiptRef(e.target.value)} placeholder={PAYMENT_METHODS.find(m => m.value === receiptMethod)?.refHint || 'Txn ID / Cheque #'} /></div>
                        <div><Label className="text-xs">Notes</Label><Textarea rows={2} value={receiptNotes} onChange={e => setReceiptNotes(e.target.value)} /></div>
                        <div className="flex gap-2">
                          <SubmitButton size="sm" className="text-xs" busy={savingReceipt} stage={receiptStage} onClick={recordReceipt} disabled={!receiptAmount}>Save Receipt</SubmitButton>
                          <Button size="sm" variant="ghost" className="text-xs" disabled={savingReceipt} onClick={() => setShowReceiptForm(false)}>Cancel</Button>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              {isAdmin && (
                <TabsContent value="expenses" className="mt-3">
                  <Card>
                    <CardContent className="p-4 space-y-3">
                      <div className="text-center p-3 rounded-lg bg-muted/50">
                        <p className="text-xs text-muted-foreground">Total Expenses</p>
                        <p className="text-xl font-bold">{currencySymbol}{safeNum(totalExpenses).toFixed(2)}</p>
                      </div>

                      {expenses.map(e => (
                        <div key={e.id} className="border rounded-md p-2 text-sm space-y-0.5">
                          <div className="flex items-center justify-between">
                            <span className="font-medium">{e.description}</span>
                            <span className="font-bold">{formatMoney(e.amount, e.currency || currency)}</span>
                          </div>
                          <div className="text-[10px] text-muted-foreground flex items-center gap-2">
                            {e.vendor_name && <span>{e.vendor_name}</span>}
                            <Badge variant={e.is_billable ? 'default' : 'secondary'} className="text-[9px] h-4">{e.is_billable ? 'Billable' : 'Non-billable'}</Badge>
                            <span>{e.category}</span>
                            {e.currency && e.currency !== 'USD' && e.fx_rate && (
                              <span>1 USD = {safeNum(e.fx_rate).toFixed(6)} {e.currency}{e.fx_source ? ` · ${e.fx_source}` : ''}</span>
                            )}
                          </div>
                        </div>
                      ))}

                      {!showExpenseForm && (
                        <Button variant="outline" size="sm" className="w-full text-xs" onClick={() => setShowExpenseForm(true)}>
                          <Plus className="w-3 h-3 mr-1" /> Add Expense
                        </Button>
                      )}

                      {showExpenseForm && (
                        <div className="space-y-2 border rounded-lg p-3">
                          {expensePresets.length > 0 && (
                            <div>
                              <Label className="text-xs">Apply Preset</Label>
                              <SearchableSelect
                                value={null}
                                onValueChange={v => {
                                  const p = expensePresets.find(x => x.id === v);
                                  if (p) {
                                    setExpVendor((p as any).description?.includes('vendor:') ? '' : (p.description || ''));
                                    setExpDesc(p.name);
                                    setExpAmount(String(p.unit_price || p.fee_usd || 0));
                                    setExpCategory((p as any).fields?.[0]?.value || p.category || 'general');
                                  }
                                }}
                                className="h-8 text-xs"
                                placeholder="Select preset..."
                                searchPlaceholder="Search presets…"
                                options={expensePresets.map(p => ({ value: p.id, label: p.name, hint: `${currencySymbol}${p.unit_price || p.fee_usd || 0}` }))}
                              />
                            </div>
                          )}
                          <div><Label className="text-xs">Vendor</Label><Input value={expVendor} onChange={e => setExpVendor(e.target.value)} placeholder="Vendor name" /></div>
                          <div><Label className="text-xs">Description *</Label><Input value={expDesc} onChange={e => setExpDesc(e.target.value)} /></div>
                          <div><Label className="text-xs">Amount</Label><Input type="number" value={expAmount} onChange={e => setExpAmount(e.target.value)} /></div>
                          <div>
                            <Label className="text-xs">Category</Label>
                            <Select value={expCategory} onValueChange={setExpCategory}>
                              <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="general">General</SelectItem>
                                <SelectItem value="material">Material</SelectItem>
                                <SelectItem value="outsourcing">Outsourcing</SelectItem>
                                <SelectItem value="shipping">Shipping</SelectItem>
                                <SelectItem value="lab_fee">Lab Fee</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                          <label className="flex items-center gap-2 text-xs cursor-pointer">
                            <input type="checkbox" checked={expBillable} onChange={e => setExpBillable(e.target.checked)} className="w-3.5 h-3.5" />
                            Billable to client
                          </label>
                          <div><Label className="text-xs">Notes</Label><Textarea rows={2} value={expNotes} onChange={e => setExpNotes(e.target.value)} /></div>
                          <div className="flex gap-2">
                            <Button size="sm" className="text-xs" onClick={addExpense}>Save</Button>
                            <Button size="sm" variant="ghost" className="text-xs" onClick={() => setShowExpenseForm(false)}>Cancel</Button>
                          </div>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </TabsContent>
              )}
            </Tabs>

            {/* Seller / Lab / Company Details (the business issuing this invoice) */}
            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-sm">Seller / Lab / Company Details</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                <div><Label className="text-xs">Seller / Lab / Company Name</Label><Input value={merchantDetails.name} onChange={e => setMerchantDetails(p => ({ ...p, name: e.target.value }))} disabled={!isEditable} /></div>
                <div><Label className="text-xs">Address</Label><Input value={merchantDetails.address || ''} onChange={e => setMerchantDetails(p => ({ ...p, address: e.target.value }))} disabled={!isEditable} /></div>
                <div><Label className="text-xs">Bank / UPI</Label><Textarea rows={2} value={merchantDetails.bank_details || ''} onChange={e => setMerchantDetails(p => ({ ...p, bank_details: e.target.value }))} placeholder="A/C: XXXX IFSC: XXXX / UPI: xxx@upi" disabled={!isEditable} /></div>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Who changed what on this invoice */}
        {!isNew && invoiceId && (
          <div className="mt-6">
            <RecordHistoryPanel entityType="invoice" entityId={invoiceId} />
          </div>
        )}
      </main>

      {/* Print-friendly invoice layout */}
      <div className="hidden print:block p-0 m-0">
        {/* Merchant header */}
        <div className="text-center mb-6 border-b-2 border-foreground pb-4">
          <h1 className="text-xl font-bold">{issuer?.legal_name || merchantDetails.name || 'Company Name'}</h1>
          {(issuer?.billing_address || merchantDetails.address) && <p className="text-sm whitespace-pre-line">{issuer?.billing_address || merchantDetails.address}</p>}
          {(gstNumber || issuer?.tax_identifier) && <p className="text-sm">Tax ID: {gstNumber || issuer?.tax_identifier}</p>}
        </div>

        {/* Invoice title + number */}
        <div className="flex justify-between items-start mb-4">
          <div>
            <h2 className="text-lg font-bold">TAX INVOICE</h2>
            <p className="text-sm"><strong>Invoice #:</strong> {invoiceNumber || '—'}</p>
            <p className="text-sm"><strong>Date:</strong> {invoiceDate ? format(new Date(invoiceDate), 'dd MMM yyyy') : '—'}</p>
            {dueDate && <p className="text-sm"><strong>Due Date:</strong> {format(new Date(dueDate), 'dd MMM yyyy')}</p>}
            {placeOfSupply && <p className="text-sm"><strong>Place of Supply:</strong> {placeOfSupply}</p>}
          </div>
          <div className="text-right">
            <p className="text-sm font-semibold">Bill To:</p>
            <p className="text-sm font-bold">{clientDetails.name || patientName}</p>
            {clientDetails.email && <p className="text-sm">{clientDetails.email}</p>}
            {clientDetails.address && <p className="text-sm">{clientDetails.address}</p>}
          </div>
        </div>

        {/* Line items table */}
        <table className="w-full border-collapse mb-4" style={{ fontSize: '10pt' }}>
          <thead>
            <tr className="border-b-2 border-foreground">
              <th className="text-left py-2 px-1">#</th>
              <th className="text-left py-2 px-1">Description</th>
              <th className="text-center py-2 px-1">HSN</th>
              <th className="text-center py-2 px-1">Qty</th>
              <th className="text-right py-2 px-1">Rate</th>
              <th className="text-center py-2 px-1">Disc%</th>
              <th className="text-center py-2 px-1">GST%</th>
              <th className="text-right py-2 px-1">Amount</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, i) => {
              const lineAmt = item.qty * item.rate;
              const disc = lineAmt * (item.disc_pct / 100);
              const taxableAmt = lineAmt - disc;
              return (
                <tr key={i} className="border-b border-muted">
                  <td className="py-1.5 px-1">{i + 1}</td>
                  <td className="py-1.5 px-1">{item.description}</td>
                  <td className="py-1.5 px-1 text-center">{item.hsn}</td>
                  <td className="py-1.5 px-1 text-center">{item.qty}</td>
                  <td className="py-1.5 px-1 text-right">{currencySymbol}{safeNum(item.rate).toFixed(2)}</td>
                  <td className="py-1.5 px-1 text-center">{item.disc_pct > 0 ? `${item.disc_pct}%` : '—'}</td>
                  <td className="py-1.5 px-1 text-center">{item.gst_pct}%</td>
                  <td className="py-1.5 px-1 text-right">{currencySymbol}{safeNum(taxableAmt).toFixed(2)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {/* Totals */}
        <div className="flex justify-end mb-4">
          <div className="w-64 space-y-1" style={{ fontSize: '10pt' }}>
            <div className="flex justify-between"><span>Subtotal</span><span>{currencySymbol}{safeNum(totals.subtotal).toFixed(2)}</span></div>
            {totals.totalDiscount > 0 && <div className="flex justify-between"><span>Discount</span><span>-{currencySymbol}{safeNum(totals.totalDiscount).toFixed(2)}</span></div>}
            <div className="flex justify-between"><span>Taxable Amount</span><span>{currencySymbol}{safeNum(totals.taxableAmount).toFixed(2)}</span></div>
            <div className="flex justify-between"><span>GST</span><span>{currencySymbol}{safeNum(totals.totalTax).toFixed(2)}</span></div>
            <div className="flex justify-between border-t-2 border-foreground pt-1 font-bold text-base"><span>Grand Total</span><span>{currencySymbol}{safeNum(totals.grandTotal).toFixed(2)}</span></div>
          </div>
        </div>

        {/* Amount in words */}
        {currency === 'INR' && (
          <p className="text-sm italic mb-4"><strong>Amount in words:</strong> {numberToWords(totals.grandTotal)}</p>
        )}

        {/* Payment history */}
        {receipts.length > 0 && (
          <div className="mb-4">
            <h3 className="text-sm font-bold mb-2 border-b border-foreground pb-1">Payment History</h3>
            <table className="w-full" style={{ fontSize: '9pt' }}>
              <thead>
                <tr className="border-b">
                  <th className="text-left py-1">Date</th>
                  <th className="text-left py-1">Method</th>
                  <th className="text-left py-1">Reference</th>
                  <th className="text-right py-1">Amount</th>
                </tr>
              </thead>
              <tbody>
                {receipts.map(r => (
                  <tr key={r.id} className="border-b border-muted">
                    <td className="py-1">{formatDate(r.payment_date)}</td>
                    <td className="py-1">{paymentMethodLabel(r.payment_method)}</td>
                    <td className="py-1">{r.reference_number || '—'}</td>
                    <td className="py-1 text-right">{currencySymbol}{safeNum(r.amount).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Balance */}
        <div className="border-t-2 border-foreground pt-2 flex justify-end">
          <div className="text-right">
            <p className="text-sm"><strong>{balanceDue < 0 ? 'Credit Balance' : 'Balance Due'}:</strong></p>
            <p className="text-lg font-bold">{balanceDue < 0 ? `${currencySymbol}${Math.abs(balanceDue).toFixed(2)} (Credit)` : `${currencySymbol}${safeNum(balanceDue).toFixed(2)}`}</p>
          </div>
        </div>

        {/* Bank details */}
        {merchantDetails.bank_details && (
          <div className="mt-6 pt-4 border-t">
            <p className="text-sm font-bold">Bank Details / Payment Instructions:</p>
            <p className="text-sm whitespace-pre-wrap">{merchantDetails.bank_details}</p>
          </div>
        )}
        {/* Terms & conditions (carried from estimate) */}
        {(merchantDetails as any).terms_conditions && (
          <div className="mt-4 pt-3 border-t">
            <p className="text-sm font-bold">Terms &amp; Conditions:</p>
            <p className="text-xs whitespace-pre-wrap">{(merchantDetails as any).terms_conditions}</p>
          </div>
        )}

        <div className="mt-8 text-center text-xs text-muted-foreground">
          <p>This is a computer-generated invoice.</p>
        </div>
      </div>
      <ConfirmDialog
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        title="Delete this invoice?"
        description="The invoice will be moved to Archives and removed from active billing views."
        confirmLabel="Delete invoice"
        destructive
        onConfirm={async () => {
          await svcSoftDeleteInvoice(invoiceId!, { patientId, invoiceNumber });
          await logAction({ action: 'Invoice Deleted', target_type: 'invoice', target_id: invoiceId!, target_name: invoiceNumber, user_id: user!.id, user_name: user!.email || '', details: `Deleted invoice for ${patientName}`, severity: 'critical' });
          toast.success('Invoice deleted (moved to archives)');
          navigate('/billing');
        }}
      />
    </div>
  );
}
