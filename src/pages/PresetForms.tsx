import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import Header from '@/components/Header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { toast } from 'sonner';
import { Plus, Trash2, GripVertical, ChevronDown, HelpCircle, Mail, Eye, Send, Save, Search, FileSpreadsheet } from 'lucide-react';
import { Link } from 'react-router-dom';
import ToothChartSelector, { ToothSelection } from '@/components/ToothChartSelector';
import ItemSpecEditor from '@/components/preset/ItemSpecEditor';
import ProcedureBOMDialog from '@/components/inventory/ProcedureBOMDialog';
import { useQueryClient } from '@tanstack/react-query';
import { colorForKey } from '@/lib/clinical-color-map';

// Maps PresetForms tabs → AdminCatalogIO `?tab=` slugs so the Bulk-edit
// link deep-jumps to the matching sheet reference.
const TAB_TO_CATALOG: Record<string, string> = {
  procedure: 'procedure',
  icd10: 'icd10',
  request_type: 'service',
  fee: 'fee',
  item: 'item',
  expense_item: 'expense_item',
  tag: 'tag',
};

interface PresetField {
  id: string;
  label: string;
  type:
    | 'text' | 'textarea' | 'radio' | 'checkbox' | 'dropdown'
    | 'tooth_chart' | 'ipr_data' | 'tooth_movement' | 'feasibility'
    | 'images' | 'video' | 'audio' | 'model_analysis' | 'cephalometric'
    | 'notes' | 'table' | 'html_doc' | 'pdf_doc'
    // Extended form-builder element types (see src/lib/form-builder.ts).
    | 'single_line' | 'multi_line' | 'wysiwyg' | 'number' | 'date' | 'yes_no'
    | 'image' | 'gallery' | 'file' | 'key_value_table'
    | 'ipr_only' | 'movement_only' | 'ipr_combined' | 'signature';
  options?: string[];
  required: boolean;
  /** Allow multi-select (checkbox). */
  allow_multiple?: boolean;
  /** Canonical name — links a plan-preset field to a Service/Item preset. */
  linked_service_preset_id?: string;
  /** @deprecated back-compat alias for linked_service_preset_id. */
  linked_work_order_id?: string;
  linked_plan_preset_id?: string;
  fee?: number;
}

interface PresetRecord {
  id: string;
  name: string;
  fee_usd: number;
  type: string;
  category: string;
  description?: string;
  unit_price?: number;
  unit?: string;
  discount_type?: string;
  discount_value?: number;
  tax_rate?: number;
  fields?: PresetField[];
  applies_to?: any;
  subcategory?: string;
  mappings?: any;
}

interface EmailTemplate {
  id: string;
  name: string;
  trigger_event: string;
  subject: string;
  body: string;
  is_active: boolean;
}

// Dental field templates
const DENTAL_FIELD_TEMPLATES: { label: string; field: Omit<PresetField, 'id'> }[] = [
  { label: 'Arch Selection', field: { label: 'Arch Selection', type: 'radio', options: ['Upper Only', 'Lower Only', 'Both Arches', 'As per plan'], required: true } },
  { label: 'IPR Required', field: { label: 'IPR Required', type: 'radio', options: ['Yes - as per plan', 'No', 'Custom - specify in notes'], required: false } },
  { label: 'Attachment Type', field: { label: 'Attachment Type', type: 'checkbox', options: ['Conventional', 'Optimized', 'Precision Cut', 'Power Ridge', 'None'], required: false } },
  { label: 'Aligner Steps', field: { label: 'Aligner Steps', type: 'text', required: true } },
  { label: 'Pontic Required', field: { label: 'Pontic Required', type: 'radio', options: ['Yes', 'No'], required: false } },
  { label: 'Refinement Stage', field: { label: 'Refinement Stage', type: 'dropdown', options: ['Initial', 'Mid-course Correction', 'Refinement 1', 'Refinement 2', 'Final'], required: false } },
  { label: 'Overcorrection %', field: { label: 'Overcorrection %', type: 'text', required: false } },
  { label: 'Trimming Style', field: { label: 'Trimming Style', type: 'dropdown', options: ['Scalloped', 'Straight Cut', 'Festooned', 'As per protocol'], required: false } },
  { label: 'Material / Thickness', field: { label: 'Material / Thickness', type: 'dropdown', options: ['0.5mm Standard', '0.75mm Medium', '1.0mm Heavy', 'Smart Track equivalent', 'As specified'], required: true } },
  { label: 'Special Instructions', field: { label: 'Special Instructions', type: 'textarea', required: false } },
  { label: 'Bite Ramp Required', field: { label: 'Bite Ramp Required', type: 'radio', options: ['Yes', 'No', 'As per plan'], required: false } },
  { label: 'Extraction Guidance', field: { label: 'Extraction Guidance', type: 'textarea', required: false } },
  { label: 'Composite Attachment Count', field: { label: 'Composite Attachment Count', type: 'text', required: false } },
  { label: 'Engager Count', field: { label: 'Engager Count', type: 'text', required: false } },
  { label: 'Power Arms', field: { label: 'Power Arms', type: 'radio', options: ['Yes', 'No'], required: false } },
  { label: 'Elastics Required', field: { label: 'Elastics Required', type: 'radio', options: ['Yes - Class II', 'Yes - Class III', 'Yes - Cross', 'No'], required: false } },
  { label: 'Auxiliaries', field: { label: 'Auxiliaries', type: 'checkbox', options: ['Buttons', 'Hooks', 'Lingual Attachments', 'Precision Cuts', 'None'], required: false } },
  { label: 'Attachments on Canines', field: { label: 'Attachments on Canines', type: 'radio', options: ['Yes', 'No', 'As needed'], required: false } },
];

const MERGE_VARIABLES = {
  'Patient': [
    { key: '{{patient_name}}', example: 'Rahul Sharma' },
    { key: '{{patient_age}}', example: '28' },
    { key: '{{patient_sex}}', example: 'Male' },
    { key: '{{patient_phone}}', example: '+91 98765 43210' },
  ],
  'Clinic': [
    { key: '{{clinic_name}}', example: 'Smile Dental Clinic' },
    { key: '{{doctor_name}}', example: 'Dr. Priya Iyer' },
    { key: '{{lab_name}}', example: 'Illusion Aligners' },
    { key: '{{support_email}}', example: 'support@clinic.com' },
  ],
  'Case': [
    { key: '{{case_number}}', example: 'WO-2025-0042' },
    { key: '{{case_type}}', example: 'Standard Aligner' },
    { key: '{{case_status}}', example: 'In Progress' },
    { key: '{{case_link}}', example: 'https://app.example.com/case/123' },
    { key: '{{technician_name}}', example: 'Vikram Patel' },
  ],
  'Billing': [
    { key: '{{invoice_number}}', example: 'INV-2025-0018' },
    { key: '{{invoice_amount}}', example: '$45,000' },
    { key: '{{due_date}}', example: '15 Apr 2025' },
    { key: '{{balance_due}}', example: '$15,000' },
    { key: '{{payment_amount}}', example: '$30,000' },
    { key: '{{payment_date}}', example: '10 Apr 2025' },
    { key: '{{payment_method}}', example: 'UPI' },
  ],
  'System': [
    { key: '{{app_name}}', example: 'Snap-on Braces' },
    { key: '{{app_link}}', example: 'https://portal.snaponbraces.in' },
    { key: '{{current_date}}', example: '24 Mar 2025' },
  ],
};

const TRIGGER_EVENTS = [
  { value: 'case_submitted', label: '📋 Case Submitted', group: 'Case Lifecycle' },
  { value: 'case_accepted', label: '📋 Case Accepted', group: 'Case Lifecycle' },
  { value: 'case_completed', label: '📋 Case Completed', group: 'Case Lifecycle' },
  { value: 'case_on_hold', label: '📋 Case On Hold', group: 'Case Lifecycle' },
  { value: 'invoice_sent', label: '💰 Invoice Sent', group: 'Billing' },
  { value: 'invoice_overdue', label: '💰 Invoice Overdue', group: 'Billing' },
  { value: 'payment_received', label: '💰 Payment Received', group: 'Billing' },
  { value: 'remark_added', label: '💬 Remark Added', group: 'Communication' },
  { value: 'mention', label: '💬 @Mention', group: 'Communication' },
  { value: 'quick_reply', label: '💬 Quick Reply Template', group: 'Communication' },
];

// Tabs that map to `presets.type` (cross-cutting catalogs) vs `category` (legacy form types).
const TYPE_TABS = new Set(['procedure', 'icd10']);

/** Tabs where a colour is meaningful (drives the Clinical Tooth Chart legend). */
const COLOR_TABS = new Set(['procedure', 'icd10', 'fee', 'item', 'request_type']);

/** Curated swatch palette — mirrors clinical-color-map.PALETTE so legend stays consistent. */
const COLOR_SWATCHES = [
  'hsl(210, 80%, 55%)','hsl(150, 55%, 45%)','hsl(280, 60%, 60%)','hsl(30, 85%, 55%)',
  'hsl(345, 75%, 58%)','hsl(190, 70%, 45%)','hsl(50, 85%, 50%)','hsl(260, 55%, 60%)',
  'hsl(120, 45%, 45%)','hsl(15, 80%, 55%)','hsl(330, 55%, 55%)','hsl(170, 60%, 40%)',
];

/** Convert an HSL string to a #rrggbb hex value for the native <input type="color">. */
function hslToHex(hsl: string): string {
  const m = /hsla?\(\s*([-\d.]+)[,\s]+([-\d.]+)%[,\s]+([-\d.]+)%/i.exec(hsl);
  if (!m) return '#888888';
  const h = parseFloat(m[1]) / 360, s = parseFloat(m[2]) / 100, l = parseFloat(m[3]) / 100;
  const k = (n: number) => (n + h * 12) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
  return '#' + [f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, '0')).join('');
}

function hexToHsl(hex: string): string {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  if (!m) return 'hsl(0, 0%, 50%)';
  const r = parseInt(m[1], 16) / 255, g = parseInt(m[2], 16) / 255, b = parseInt(m[3], 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      case b: h = (r - g) / d + 4; break;
    }
    h *= 60;
  }
  return `hsl(${Math.round(h)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`;
}

export interface PresetFormsProps {
  /** When true, hide the page Header + outer chrome so this can render inside a Sheet/Dialog. */
  embed?: boolean;
  /** Force-select a tab on mount (ignores localStorage). */
  initialTab?: string;
  /** After presets load, auto-open this row in the edit form. */
  initialEditId?: string | null;
  /** Called after a successful save (insert/update) when embedded. */
  onSaved?: () => void;
}

export default function PresetForms(props: PresetFormsProps = {}) {
  const { embed = false, initialTab, initialEditId, onSaved } = props;
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [presets, setPresets] = useState<PresetRecord[]>([]);
  const [activeTab, setActiveTab] = useState(() => initialTab || localStorage.getItem('presetForms.activeTab') || 'request_type');
  const [tabSearch, setTabSearch] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem('presetForms.search') || '{}'); } catch { return {}; }
  });
  useEffect(() => { localStorage.setItem('presetForms.activeTab', activeTab); }, [activeTab]);
  useEffect(() => { localStorage.setItem('presetForms.search', JSON.stringify(tabSearch)); }, [tabSearch]);
  const currentSearch = (tabSearch[activeTab] || '').toLowerCase().trim();
  const [dentalPanelOpen, setDentalPanelOpen] = useState(false);
  const [showFormPreview, setShowFormPreview] = useState(false);
  const [previewToothData, setPreviewToothData] = useState<ToothSelection[]>([]);
  const [seeding, setSeeding] = useState(false);
  const [editingLinkId, setEditingLinkId] = useState<string | null>(null);
  const [editLinkWo, setEditLinkWo] = useState('');
  const [editLinkPlan, setEditLinkPlan] = useState('');
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [specEditorPreset, setSpecEditorPreset] = useState<PresetRecord | null>(null);
  const [bomPreset, setBomPreset] = useState<PresetRecord | null>(null);

  // New preset form state
  const [newName, setNewName] = useState('');
  const [newFee, setNewFee] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newUnitPrice, setNewUnitPrice] = useState('');
  const [newUnit, setNewUnit] = useState('');
  const [newDiscountType, setNewDiscountType] = useState('percentage');
  const [newDiscountValue, setNewDiscountValue] = useState('');
  const [newTaxRate, setNewTaxRate] = useState('');
  const [newFields, setNewFields] = useState<PresetField[]>([]);
  // Catalog-level (procedure / icd10) extras
  const [newCode, setNewCode] = useState('');
  const [newSubcategory, setNewSubcategory] = useState('');
  const [newCatCategory, setNewCatCategory] = useState(''); // dental specialty / chapter
  const [newColor, setNewColor] = useState<string>(''); // hex; empty = auto-hash

  // Email templates state
  const [emailTemplates, setEmailTemplates] = useState<EmailTemplate[]>([]);
  const [selectedTemplate, setSelectedTemplate] = useState<EmailTemplate | null>(null);
  const [editTemplate, setEditTemplate] = useState<Partial<EmailTemplate>>({});
  const [showPreview, setShowPreview] = useState(false);
  const subjectRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [lastFocused, setLastFocused] = useState<'subject' | 'body'>('body');
  const [emailTestTarget, setEmailTestTarget] = useState('');
  const [sendingEmailTest, setSendingEmailTest] = useState(false);

  useEffect(() => {
    supabase.from('presets').select('*').order('name').limit(2000).then(({ data }) => {
      setPresets((data || []).map((d: any) => ({
        ...d, fields: (d.fields as any as PresetField[]) || [],
      })));
    });
    // Skip email-template fetch when rendered inside a Sheet — only the
    // dedicated /preset-forms page surfaces the Email Templates tab, and the
    // extra query was the main cause of the "few-seconds delay" users saw
    // after clicking Edit in Catalogue.
    if (embed) return;
    supabase.from('email_templates').select('*').order('trigger_event').then(({ data }) => {
      // Map canonical *_template columns onto the local EmailTemplate shape (subject/body)
      setEmailTemplates((data || []).map((d: any) => ({
        id: d.id, name: d.name, trigger_event: d.trigger_event,
        subject: d.subject_template || '', body: d.body_template || '',
        is_active: d.is_active,
      })));
    });
  }, [embed]);

  // Embed mode: when an initialEditId is passed, auto-load that preset into
  // the edit form once the preset list is hydrated.
  useEffect(() => {
    if (!initialEditId || presets.length === 0) return;
    const hit = presets.find((p) => p.id === initialEditId);
    if (hit && editingPresetId !== hit.id) loadPresetForEdit(hit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialEditId, presets.length]);

  const seedDefaults = async () => {
    if (!user) return;
    setSeeding(true);
    try {
      const uid = user.id;
      const base = { type: 'case', user_id: uid, fee_usd: 0 };

      // 1. Work Order Presets
      const woPresets = [
        { name: 'Standard Aligner', category: 'work_order', ...base, fields: [
          { id: crypto.randomUUID(), label: 'Arch Selection', type: 'radio', options: ['Upper Only','Lower Only','Both Arches','As per plan'], required: true },
          { id: crypto.randomUUID(), label: 'Aligner Steps', type: 'text', required: true },
          { id: crypto.randomUUID(), label: 'Material / Thickness', type: 'dropdown', options: ['0.5mm Standard','0.75mm Medium','1.0mm Heavy','Smart Track equivalent'], required: true },
          { id: crypto.randomUUID(), label: 'Tooth Chart', type: 'tooth_chart', required: false },
          { id: crypto.randomUUID(), label: 'IPR Required', type: 'radio', options: ['Yes - as per plan','No','Custom'], required: false },
          { id: crypto.randomUUID(), label: 'Attachments', type: 'checkbox', options: ['Conventional','Optimized','Precision Cut','Power Ridge','None'], required: false },
          { id: crypto.randomUUID(), label: 'Special Instructions', type: 'textarea', required: false },
        ] },
        { name: 'Retainer', category: 'work_order', ...base, fields: [
          { id: crypto.randomUUID(), label: 'Arch Selection', type: 'radio', options: ['Upper Only','Lower Only','Both Arches'], required: true },
          { id: crypto.randomUUID(), label: 'Retainer Type', type: 'dropdown', options: ['Essix Clear','Hawley','Bonded Lingual','Vivera-type'], required: true },
          { id: crypto.randomUUID(), label: 'Material', type: 'dropdown', options: ['1.0mm PET','0.75mm PET','Duran','Custom'], required: true },
          { id: crypto.randomUUID(), label: 'Special Instructions', type: 'textarea', required: false },
        ] },
        { name: 'Crown / Bridge', category: 'work_order', ...base, fields: [
          { id: crypto.randomUUID(), label: 'Tooth Chart', type: 'tooth_chart', required: true },
          { id: crypto.randomUUID(), label: 'Restoration Type', type: 'dropdown', options: ['Single Crown','Bridge','Inlay','Onlay','Veneer'], required: true },
          { id: crypto.randomUUID(), label: 'Material', type: 'dropdown', options: ['Zirconia','PFM','E-max','Full Gold','Composite'], required: true },
          { id: crypto.randomUUID(), label: 'Shade', type: 'text', required: true },
          { id: crypto.randomUUID(), label: 'Pontic Design', type: 'dropdown', options: ['Modified Ridge Lap','Ovate','Hygienic','Conical'], required: false },
          { id: crypto.randomUUID(), label: 'Occlusion Notes', type: 'textarea', required: false },
        ] },
        { name: 'Implant Guide', category: 'work_order', ...base, fields: [
          { id: crypto.randomUUID(), label: 'Tooth Chart', type: 'tooth_chart', required: true },
          { id: crypto.randomUUID(), label: 'Implant System', type: 'text', required: true },
          { id: crypto.randomUUID(), label: 'Guide Type', type: 'dropdown', options: ['Pilot Only','Full Guided','Stackable'], required: true },
          { id: crypto.randomUUID(), label: 'Bone Graft Required', type: 'radio', options: ['Yes','No'], required: false },
          { id: crypto.randomUUID(), label: 'Special Instructions', type: 'textarea', required: false },
        ] },
        { name: 'Splint', category: 'work_order', ...base, fields: [
          { id: crypto.randomUUID(), label: 'Arch Selection', type: 'radio', options: ['Upper Only','Lower Only','Both Arches'], required: true },
          { id: crypto.randomUUID(), label: 'Splint Type', type: 'dropdown', options: ['Night Guard','Occlusal Splint','TMJ Stabilization','Sports Guard'], required: true },
          { id: crypto.randomUUID(), label: 'Material Thickness', type: 'dropdown', options: ['1.5mm','2.0mm','3.0mm','Custom'], required: true },
          { id: crypto.randomUUID(), label: 'Special Instructions', type: 'textarea', required: false },
        ] },
        { name: 'Surgical Guide', category: 'work_order', ...base, fields: [
          { id: crypto.randomUUID(), label: 'Tooth Chart', type: 'tooth_chart', required: true },
          { id: crypto.randomUUID(), label: 'Surgery Type', type: 'dropdown', options: ['Extraction','Impaction','Bone Graft','Sinus Lift','Osteotomy'], required: true },
          { id: crypto.randomUUID(), label: 'Guide Material', type: 'dropdown', options: ['Resin Printed','Metal Reinforced','Autoclavable'], required: true },
          { id: crypto.randomUUID(), label: 'Special Instructions', type: 'textarea', required: false },
        ] },
        { name: 'Denture', category: 'work_order', ...base, fields: [
          { id: crypto.randomUUID(), label: 'Arch Selection', type: 'radio', options: ['Upper Only','Lower Only','Both Arches'], required: true },
          { id: crypto.randomUUID(), label: 'Denture Type', type: 'dropdown', options: ['Complete Denture','Partial Denture','Immediate Denture','Overdenture'], required: true },
          { id: crypto.randomUUID(), label: 'Material', type: 'dropdown', options: ['Acrylic','Flexible Nylon','Chrome Cobalt','BPS'], required: true },
          { id: crypto.randomUUID(), label: 'Shade', type: 'text', required: true },
          { id: crypto.randomUUID(), label: 'Special Instructions', type: 'textarea', required: false },
        ] },
        { name: 'Veneer', category: 'work_order', ...base, fields: [
          { id: crypto.randomUUID(), label: 'Tooth Chart', type: 'tooth_chart', required: true },
          { id: crypto.randomUUID(), label: 'Material', type: 'dropdown', options: ['Porcelain','E-max','Composite','Zirconia'], required: true },
          { id: crypto.randomUUID(), label: 'Shade', type: 'text', required: true },
          { id: crypto.randomUUID(), label: 'Preparation Type', type: 'dropdown', options: ['No-prep','Minimal Prep','Traditional'], required: true },
          { id: crypto.randomUUID(), label: 'Special Instructions', type: 'textarea', required: false },
        ] },
        { name: 'Nightguard / TMJ', category: 'work_order', ...base, fields: [
          { id: crypto.randomUUID(), label: 'Arch Selection', type: 'radio', options: ['Upper Only','Lower Only','Both Arches'], required: true },
          { id: crypto.randomUUID(), label: 'Guard Type', type: 'dropdown', options: ['Hard Night Guard','Soft Night Guard','Dual Laminate','Michigan Splint','NTI'], required: true },
          { id: crypto.randomUUID(), label: 'Material Thickness', type: 'dropdown', options: ['1.5mm','2.0mm','3.0mm','Custom'], required: true },
          { id: crypto.randomUUID(), label: 'Special Instructions', type: 'textarea', required: false },
        ] },
        { name: 'Model Trimming', category: 'work_order', ...base, fields: [
          { id: crypto.randomUUID(), label: 'Model Type', type: 'dropdown', options: ['Study Model','Working Model','Articulated Model','Digital Model'], required: true },
          { id: crypto.randomUUID(), label: 'Trimming Style', type: 'dropdown', options: ['ABO Standard','Orthodontic','Prosthodontic','Custom'], required: true },
          { id: crypto.randomUUID(), label: 'Special Instructions', type: 'textarea', required: false },
        ] },
        { name: 'Wax-up / Mock-up', category: 'work_order', ...base, fields: [
          { id: crypto.randomUUID(), label: 'Tooth Chart', type: 'tooth_chart', required: true },
          { id: crypto.randomUUID(), label: 'Type', type: 'dropdown', options: ['Diagnostic Wax-up','Direct Mock-up','Indirect Mock-up','Digital Wax-up'], required: true },
          { id: crypto.randomUUID(), label: 'Material', type: 'dropdown', options: ['Wax','Composite','Bis-acryl','PMMA'], required: false },
          { id: crypto.randomUUID(), label: 'Special Instructions', type: 'textarea', required: false },
        ] },
      ];

      const { data: woData } = await supabase.from('presets').insert(woPresets as any).select();
      const woMap: Record<string, string> = {};
      (woData || []).forEach((w: any) => { woMap[w.name] = w.id; });

      // 2. Plan Presets
      const planPresets = [
        { name: 'Orthodontic Plan', category: 'plan_preset', ...base, unit: woMap['Standard Aligner'] || null, fields: [
          { id: crypto.randomUUID(), label: 'IPR Data', type: 'ipr_data', required: false },
          { id: crypto.randomUUID(), label: 'Tooth Movement', type: 'tooth_movement', required: false },
          { id: crypto.randomUUID(), label: 'Feasibility', type: 'feasibility', required: false },
          { id: crypto.randomUUID(), label: 'Images', type: 'images', required: false },
          { id: crypto.randomUUID(), label: 'Model Analysis', type: 'model_analysis', required: false },
          { id: crypto.randomUUID(), label: 'Cephalometric', type: 'cephalometric', required: false },
          { id: crypto.randomUUID(), label: 'Audio', type: 'audio', required: false },
          { id: crypto.randomUUID(), label: 'Video', type: 'video', required: false },
          { id: crypto.randomUUID(), label: 'Notes', type: 'notes', required: false },
        ] },
        { name: 'Crown & Bridge Plan', category: 'plan_preset', ...base, unit: woMap['Crown / Bridge'] || null, fields: [
          { id: crypto.randomUUID(), label: 'Images', type: 'images', required: false },
          { id: crypto.randomUUID(), label: 'Feasibility', type: 'feasibility', required: false },
          { id: crypto.randomUUID(), label: 'Notes', type: 'notes', required: false },
        ] },
        { name: 'Implant Plan', category: 'plan_preset', ...base, unit: woMap['Implant Guide'] || null, fields: [
          { id: crypto.randomUUID(), label: 'Images', type: 'images', required: false },
          { id: crypto.randomUUID(), label: 'Model Analysis', type: 'model_analysis', required: false },
          { id: crypto.randomUUID(), label: 'Cephalometric', type: 'cephalometric', required: false },
          { id: crypto.randomUUID(), label: 'Feasibility', type: 'feasibility', required: false },
          { id: crypto.randomUUID(), label: 'Notes', type: 'notes', required: false },
        ] },
        { name: 'Surgical Plan', category: 'plan_preset', ...base, unit: woMap['Surgical Guide'] || null, fields: [
          { id: crypto.randomUUID(), label: 'Images', type: 'images', required: false },
          { id: crypto.randomUUID(), label: 'Video', type: 'video', required: false },
          { id: crypto.randomUUID(), label: 'Feasibility', type: 'feasibility', required: false },
          { id: crypto.randomUUID(), label: 'Notes', type: 'notes', required: false },
        ] },
        { name: 'Dental Lab Work Plan', category: 'plan_preset', ...base, fields: [
          { id: crypto.randomUUID(), label: 'Images', type: 'images', required: false },
          { id: crypto.randomUUID(), label: 'Model Analysis', type: 'model_analysis', required: false },
          { id: crypto.randomUUID(), label: 'Feasibility', type: 'feasibility', required: false },
          { id: crypto.randomUUID(), label: 'Notes', type: 'notes', required: false },
        ] },
        { name: 'General Restorative Plan', category: 'plan_preset', ...base, fields: [
          { id: crypto.randomUUID(), label: 'Images', type: 'images', required: false },
          { id: crypto.randomUUID(), label: 'Feasibility', type: 'feasibility', required: false },
          { id: crypto.randomUUID(), label: 'Notes', type: 'notes', required: false },
        ] },
      ];

      const { data: ppData } = await supabase.from('presets').insert(planPresets as any).select();
      const ppMap: Record<string, string> = {};
      (ppData || []).forEach((p: any) => { ppMap[p.name] = p.id; });

      // 3. Request Types (linked to WO + Plan Preset)
      const requestTypes = [
        { name: 'Standard Aligner', category: 'request_type', ...base, fee_usd: 15000, unit: woMap['Standard Aligner'] || null, description: ppMap['Orthodontic Plan'] || null },
        { name: 'Crown & Bridge', category: 'request_type', ...base, fee_usd: 8000, unit: woMap['Crown / Bridge'] || null, description: ppMap['Crown & Bridge Plan'] || null },
        { name: 'Implant', category: 'request_type', ...base, fee_usd: 25000, unit: woMap['Implant Guide'] || null, description: ppMap['Implant Plan'] || null },
        { name: 'Surgical', category: 'request_type', ...base, fee_usd: 20000, unit: woMap['Surgical Guide'] || null, description: ppMap['Surgical Plan'] || null },
        { name: 'Retainer', category: 'request_type', ...base, fee_usd: 5000, unit: woMap['Retainer'] || null, description: ppMap['Orthodontic Plan'] || null },
        { name: 'Splint / Night Guard', category: 'request_type', ...base, fee_usd: 6000, unit: woMap['Splint'] || null, description: ppMap['Dental Lab Work Plan'] || null },
      ];

      await supabase.from('presets').insert(requestTypes as any);

      // 4. Fee/Item Presets
      const feePresets = [
        { name: 'Full Upper Aligner Package', category: 'fee', ...base, fee_usd: 12000, unit_price: 12000, unit: 'per arch' },
        { name: 'Full Lower Aligner Package', category: 'fee', ...base, fee_usd: 12000, unit_price: 12000, unit: 'per arch' },
        { name: 'Retainer Set', category: 'fee', ...base, fee_usd: 5000, unit_price: 5000, unit: 'per set' },
        { name: 'Crown PFM', category: 'item', ...base, fee_usd: 3000, unit_price: 3000, unit: 'per tooth' },
        { name: 'Crown Zirconia', category: 'item', ...base, fee_usd: 6000, unit_price: 6000, unit: 'per tooth' },
        { name: 'Implant Guide', category: 'item', ...base, fee_usd: 8000, unit_price: 8000, unit: 'per guide' },
        { name: 'Splint / Night Guard', category: 'item', ...base, fee_usd: 4000, unit_price: 4000, unit: 'per unit' },
        { name: 'Refinement Fee', category: 'fee', ...base, fee_usd: 5000, unit_price: 5000, unit: 'per refinement' },
        { name: 'Rush / Priority Fee', category: 'fee', ...base, fee_usd: 3000, unit_price: 3000, unit: 'per case' },
        { name: 'Shipping (Domestic)', category: 'fee', ...base, fee_usd: 500, unit_price: 500, unit: 'per shipment' },
        { name: 'Shipping (International)', category: 'fee', ...base, fee_usd: 2500, unit_price: 2500, unit: 'per shipment' },
        { name: 'Design Fee', category: 'fee', ...base, fee_usd: 2000, unit_price: 2000, unit: 'per case' },
        { name: 'Remake Fee', category: 'fee', ...base, fee_usd: 3000, unit_price: 3000, unit: 'per unit' },
        { name: 'Denture (Full)', category: 'item', ...base, fee_usd: 15000, unit_price: 15000, unit: 'per arch' },
        { name: 'Denture (Partial)', category: 'item', ...base, fee_usd: 8000, unit_price: 8000, unit: 'per arch' },
        { name: 'Veneer (Porcelain)', category: 'item', ...base, fee_usd: 7000, unit_price: 7000, unit: 'per tooth' },
        { name: 'Nightguard / TMJ Splint', category: 'item', ...base, fee_usd: 5000, unit_price: 5000, unit: 'per unit' },
        { name: 'Model Trimming', category: 'item', ...base, fee_usd: 1000, unit_price: 1000, unit: 'per model' },
        { name: 'Wax-up / Mock-up', category: 'item', ...base, fee_usd: 3000, unit_price: 3000, unit: 'per case' },
      ];

      await supabase.from('presets').insert(feePresets as any);

      // 5. Tax & Discount Presets
      const taxPresets = [
        { name: 'GST 18% (Cosmetic)', category: 'tax', ...base, tax_rate: 18 },
        { name: 'GST 12% (Medical Devices)', category: 'tax', ...base, tax_rate: 12 },
        { name: 'GST 5% (Prosthetics)', category: 'tax', ...base, tax_rate: 5 },
        { name: 'GST 0% (Basic Dental)', category: 'tax', ...base, tax_rate: 0 },
        { name: 'IGST 18%', category: 'tax', ...base, tax_rate: 18, description: 'Inter-state GST' },
        { name: 'IGST 12%', category: 'tax', ...base, tax_rate: 12, description: 'Inter-state GST' },
        { name: 'IGST 5%', category: 'tax', ...base, tax_rate: 5, description: 'Inter-state GST' },
      ];
      const discountPresets = [
        { name: 'Loyalty Discount 10%', category: 'discount', ...base, discount_type: 'percentage', discount_value: 10 },
        { name: 'Referral Discount 5%', category: 'discount', ...base, discount_type: 'percentage', discount_value: 5 },
        { name: 'Flat $500 Off', category: 'discount', ...base, discount_type: 'fixed', discount_value: 500 },
        { name: 'Bulk Order 15%', category: 'discount', ...base, discount_type: 'percentage', discount_value: 15 },
        { name: 'New Client 10%', category: 'discount', ...base, discount_type: 'percentage', discount_value: 10 },
        { name: 'Annual Contract 20%', category: 'discount', ...base, discount_type: 'percentage', discount_value: 20 },
      ];

      await Promise.all([
        supabase.from('presets').insert(taxPresets as any),
        supabase.from('presets').insert(discountPresets as any),
      ]);

      // Reload all presets
      const { data: allData } = await supabase.from('presets').select('*').order('name').limit(2000);
      setPresets((allData || []).map((d: any) => ({ ...d, fields: (d.fields as any as PresetField[]) || [] })));
      toast.success('All default presets seeded successfully!');
    } catch (err: any) {
      toast.error('Failed to seed: ' + (err.message || 'Unknown error'));
    }
    setSeeding(false);
  };

  const updatePresetLink = async (presetId: string, woId: string, planId: string) => {
    await supabase.from('presets').update({
      unit: woId && woId !== '__none__' ? woId : null,
      description: planId && planId !== '__none__' ? planId : null,
    }).eq('id', presetId);
    setPresets(prev => prev.map(p => p.id === presetId ? { ...p, unit: woId && woId !== '__none__' ? woId : undefined, description: planId && planId !== '__none__' ? planId : undefined } : p));
    setEditingLinkId(null);
    toast.success('Links updated');
  };

  const resetForm = () => {
    setNewName(''); setNewFee(''); setNewDescription(''); setNewUnitPrice('');
    setNewUnit(''); setNewDiscountValue(''); setNewTaxRate(''); setNewFields([]);
    setNewCode(''); setNewSubcategory(''); setNewCatCategory(''); setNewColor('');
    setEditingPresetId(null);
  };

  const loadPresetForEdit = (p: PresetRecord) => {
    setEditingPresetId(p.id);
    setNewName(p.name);
    setNewFee(String(p.fee_usd || ''));
    setNewDescription(p.description || '');
    setNewUnitPrice(String(p.unit_price || ''));
    setNewUnit(p.unit || '');
    setNewDiscountValue(String(p.discount_value || ''));
    setNewTaxRate(String(p.tax_rate || ''));
    setNewFields(Array.isArray(p.fields) ? (p.fields as PresetField[]) : []);
    setNewCode((p as any).code || '');
    setNewSubcategory(p.subcategory || '');
    setNewCatCategory(p.category || '');
    setNewColor(p.mappings && typeof p.mappings.color === 'string' ? p.mappings.color : '');
    if (p.discount_type) setNewDiscountType(p.discount_type);
    // For catalog rows, the active tab is type-driven (procedure / icd10)
    setActiveTab(TYPE_TABS.has(p.type) ? p.type : p.category);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const addPreset = async () => {
    if (!newName || !user) return;
    const isCatalog = TYPE_TABS.has(activeTab);
    const payload: any = {
      name: newName,
      fee_usd: parseFloat(newFee) || 0,
      type: isCatalog ? activeTab : 'case',
      category: isCatalog ? (newCatCategory || 'general') : activeTab,
      user_id: user.id,
      description: newDescription || null,
    };
    if (isCatalog) {
      payload.code = newCode || null;
      payload.subcategory = newSubcategory || null;
      payload.unit_price = parseFloat(newUnitPrice) || 0;
      payload.applicable_modules = activeTab === 'procedure' ? ['clinical'] : ['clinical'];
    }
    if (activeTab === 'fee' || activeTab === 'item') {
      payload.unit_price = parseFloat(newUnitPrice) || 0;
      payload.unit = newUnit || null;
    }
    if (activeTab === 'expense_item') {
      payload.unit_price = parseFloat(newUnitPrice) || 0;
      payload.unit = newUnit || null; // vendor name stored in unit
      payload.discount_type = newDiscountType || 'general'; // category stored in discount_type
    }
    if (activeTab === 'tag') {
      // Tag presets: name is the tag, description is the group
    }
    if (activeTab === 'discount') {
      payload.discount_type = newDiscountType;
      payload.discount_value = parseFloat(newDiscountValue) || 0;
    }
    if (activeTab === 'tax') {
      payload.tax_rate = parseFloat(newTaxRate) || 0;
    }
    if (activeTab === 'work_order') {
      payload.fields = newFields as any;
    }
    if (activeTab === 'plan_preset') {
      payload.fields = newFields as any;
      payload.unit = newUnit && newUnit !== '__none__' ? newUnit : null;
    }
    if (activeTab === 'request_type') {
      payload.unit = newUnit || null;
      payload.description = newDescription && newDescription !== '__none__' ? newDescription : null;
    }

    // Colour: persist into `mappings.color` for clinically-relevant preset tabs.
    if (COLOR_TABS.has(activeTab) && newColor) {
      const existing = editingPresetId
        ? (presets.find((p) => p.id === editingPresetId)?.mappings) || {}
        : {};
      payload.mappings = { ...(typeof existing === 'object' ? existing : {}), color: newColor };
    }

    if (editingPresetId) {
      const { error } = await supabase.from('presets').update(payload).eq('id', editingPresetId);
      if (!error) {
        setPresets(prev => prev.map(p => p.id === editingPresetId ? { ...p, ...payload, fields: payload.fields || p.fields } : p));
        resetForm();
        queryClient.invalidateQueries({ queryKey: ['clinical', 'presets', 'service-and-procedure'] });
        toast.success('Preset updated');
        onSaved?.();
      } else {
        toast.error('Failed to update');
      }
    } else {
      const { data, error } = await supabase.from('presets').insert(payload).select().single();
      if (!error && data) {
        setPresets(prev => [...prev, { ...data, fields: (data.fields as any) || [] } as PresetRecord]);
        resetForm();
        queryClient.invalidateQueries({ queryKey: ['clinical', 'presets', 'service-and-procedure'] });
        toast.success('Preset added');
        onSaved?.();
      }
    }
  };

  const deletePreset = async (id: string) => {
    await supabase.from('presets').delete().eq('id', id);
    setPresets(prev => prev.filter(p => p.id !== id));
    if (editingPresetId === id) resetForm();
    toast.success('Preset deleted');
  };

  const addField = (template?: Omit<PresetField, 'id'>) => {
    const field: PresetField = template
      ? { ...template, id: crypto.randomUUID() }
      : { id: crypto.randomUUID(), label: '', type: 'text', required: false };
    setNewFields(prev => [...prev, field]);
  };

  const updateField = (idx: number, updates: Partial<PresetField>) => {
    setNewFields(prev => prev.map((f, i) => i === idx ? { ...f, ...updates } : f));
  };

  const removeField = (idx: number) => {
    setNewFields(prev => prev.filter((_, i) => i !== idx));
  };

  /** Detect another preset (any clinically-coloured type) that already uses
   *  `color`. Used to warn on collisions when authoring a new colour. */
  const colorCollisionName = (color: string): string | null => {
    if (!color) return null;
    const target = color.toLowerCase();
    const hit = presets.find((p) => {
      if (p.id === editingPresetId) return false;
      const c = p.mappings && typeof p.mappings.color === 'string' ? p.mappings.color : null;
      return c && c.toLowerCase() === target;
    });
    return hit?.name || null;
  };

  /** Inline Colour picker — rendered into each clinically-coloured preset form. */
  const ColourField = () => {
    if (!COLOR_TABS.has(activeTab)) return null;
    const effective = newColor || colorForKey(editingPresetId || newName || 'preview');
    const hex = hslToHex(effective);
    const collidesWith = colorCollisionName(newColor);
    return (
      <div className="space-y-1.5 p-2 rounded-md border border-dashed border-border/60 bg-muted/20">
        <div className="flex items-center justify-between">
          <Label className="text-xs">Chart Colour</Label>
          {newColor && (
            <button
              type="button"
              onClick={() => setNewColor('')}
              className="text-[10px] text-muted-foreground hover:text-foreground underline"
            >
              Use auto colour
            </button>
          )}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className="inline-block w-6 h-6 rounded border border-border"
            style={{ backgroundColor: effective }}
            aria-hidden
          />
          <input
            type="color"
            value={hex}
            onChange={(e) => setNewColor(hexToHsl(e.target.value))}
            className="h-7 w-10 rounded cursor-pointer border border-border"
            aria-label="Pick colour"
          />
          <div className="flex gap-1 flex-wrap">
            {COLOR_SWATCHES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setNewColor(c)}
                aria-label={`Pick ${c}`}
                className={`w-5 h-5 rounded border ${newColor === c ? 'ring-2 ring-primary border-primary' : 'border-border/60'}`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
          <span className="text-[9px] text-muted-foreground font-mono ml-auto">
            {newColor ? 'custom' : 'auto-hash'}
          </span>
        </div>
        {collidesWith && (
          <p className="text-[10px] text-amber-600 dark:text-amber-400">
            ⚠ Same colour as <strong>{collidesWith}</strong>
          </p>
        )}
      </div>
    );
  };

  // Email template handlers
  const selectEmailTemplate = (t: EmailTemplate) => {
    setSelectedTemplate(t);
    setEditTemplate({ ...t });
  };

  const newEmailTemplate = () => {
    setSelectedTemplate(null);
    setEditTemplate({ name: '', trigger_event: 'case_submitted', subject: '', body: '', is_active: true });
  };

  const saveEmailTemplate = async () => {
    if (!editTemplate.name || !editTemplate.trigger_event) { toast.error('Name and trigger required'); return; }
    const payload = {
      name: editTemplate.name!, trigger_event: editTemplate.trigger_event!,
      event_type: editTemplate.trigger_event!,
      subject_template: editTemplate.subject || '',
      body_template: editTemplate.body || '',
      is_active: editTemplate.is_active ?? true,
    };
    if (selectedTemplate) {
      const { error } = await supabase.from('email_templates').update(payload).eq('id', selectedTemplate.id);
      if (!error) {
        setEmailTemplates(prev => prev.map(t => t.id === selectedTemplate.id ? { ...t, subject: payload.subject_template, body: payload.body_template, name: payload.name, trigger_event: payload.trigger_event, is_active: payload.is_active } : t));
        toast.success('Template saved');
      }
    } else {
      const { data, error } = await supabase.from('email_templates').insert(payload as any).select().single();
      if (!error && data) {
        const mapped: EmailTemplate = {
          id: (data as any).id, name: (data as any).name, trigger_event: (data as any).trigger_event,
          subject: (data as any).subject_template || '', body: (data as any).body_template || '',
          is_active: (data as any).is_active,
        };
        setEmailTemplates(prev => [...prev, mapped]);
        setSelectedTemplate(mapped);
        toast.success('Template created');
      }
    }
  };

  const deleteEmailTemplate = async (id: string) => {
    await supabase.from('email_templates').delete().eq('id', id);
    setEmailTemplates(prev => prev.filter(t => t.id !== id));
    if (selectedTemplate?.id === id) { setSelectedTemplate(null); setEditTemplate({}); }
    toast.success('Template deleted');
  };

  const insertVariable = (variable: string) => {
    if (lastFocused === 'subject') {
      setEditTemplate(prev => ({ ...prev, subject: (prev.subject || '') + variable }));
    } else {
      setEditTemplate(prev => ({ ...prev, body: (prev.body || '') + variable }));
    }
  };

  const getPreviewText = (text: string) => {
    let result = text;
    Object.values(MERGE_VARIABLES).flat().forEach(v => {
      result = result.split(v.key).join(v.example);
    });
    return result;
  };

  const baseTabPresets = TYPE_TABS.has(activeTab)
    ? presets.filter(p => p.type === activeTab)
    : presets.filter(p => p.category === activeTab);
  const tabPresets = currentSearch
    ? baseTabPresets.filter(p => {
        const hay = [p.name, (p as any).code, p.description, p.subcategory].filter(Boolean).join(' ').toLowerCase();
        return hay.includes(currentSearch);
      })
    : baseTabPresets;

  return (
    <div className={embed ? '' : 'min-h-screen bg-background'}>
      {!embed && <Header title="Preset Forms" />}
      <main className={embed ? 'px-1 py-2' : 'container mx-auto px-4 py-6 max-w-5xl'}>
        {!embed && <div className="flex justify-end mb-3">
          <Button asChild size="sm" variant="outline" className="gap-1">
            <Link to={`/admin/catalog?tab=${TAB_TO_CATALOG[activeTab] || 'overview'}`}>
              <FileSpreadsheet className="w-3 h-3" /> Bulk edit (Excel)
            </Link>
          </Button>
        </div>}
        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="flex flex-wrap h-auto gap-1 mb-6">
            <TabsTrigger value="request_type" className="text-xs">Services</TabsTrigger>
            <TabsTrigger value="plan_preset" className="text-xs">Plan Presets</TabsTrigger>
            <TabsTrigger value="procedure" className="text-xs">Procedures (CDT)</TabsTrigger>
            <TabsTrigger value="icd10" className="text-xs">Diagnoses (ICD-10)</TabsTrigger>
            <TabsTrigger value="fee" className="text-xs">Fees</TabsTrigger>
            <TabsTrigger value="item" className="text-xs">Items</TabsTrigger>
            <TabsTrigger value="expense_item" className="text-xs">Expense Presets</TabsTrigger>
            <TabsTrigger value="tag" className="text-xs">Tags</TabsTrigger>
            <TabsTrigger value="discount" className="text-xs">Discounts</TabsTrigger>
            <TabsTrigger value="tax" className="text-xs">Taxes</TabsTrigger>
            <TabsTrigger value="email_templates" className="text-xs"><Mail className="w-3 h-3 mr-1" />Email</TabsTrigger>
          </TabsList>

          {/* Procedures (CDT) — editable catalog. Drives clinical fees, plan rows, and auto-invoice on completion. */}
          <TabsContent value="procedure">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{editingPresetId ? 'Edit Procedure (CDT)' : 'Add Procedure (CDT)'}</CardTitle>
                <p className="text-xs text-muted-foreground">
                  Canonical clinical procedures. Used by Findings → Plan → Execution and as the billing source for clinical invoices.
                </p>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1"><Label className="text-xs">CDT Code</Label><Input value={newCode} onChange={e => setNewCode(e.target.value)} placeholder="e.g. D2740" className="h-8 text-xs font-mono" /></div>
                  <div className="space-y-1 col-span-2"><Label className="text-xs">Procedure Name *</Label><Input value={newName} onChange={e => setNewName(e.target.value)} placeholder="e.g. Crown - porcelain/ceramic" className="h-8 text-xs" /></div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1"><Label className="text-xs">Specialty / Category</Label><Input value={newCatCategory} onChange={e => setNewCatCategory(e.target.value)} placeholder="restorative, endo, perio…" className="h-8 text-xs" /></div>
                  <div className="space-y-1"><Label className="text-xs">Subcategory</Label><Input value={newSubcategory} onChange={e => setNewSubcategory(e.target.value)} placeholder="optional" className="h-8 text-xs" /></div>
                  <div className="space-y-1"><Label className="text-xs">Default Fee ($)</Label><Input type="number" value={newUnitPrice} onChange={e => setNewUnitPrice(e.target.value)} placeholder="0" className="h-8 text-xs" /></div>
                </div>
                <div className="space-y-1"><Label className="text-xs">Description</Label><Textarea value={newDescription} onChange={e => setNewDescription(e.target.value)} rows={2} className="text-xs" /></div>
                <div className="flex gap-2">
                  <Button onClick={addPreset} size="sm" className="gap-1"><Plus className="w-3 h-3" /> {editingPresetId ? 'Update Procedure' : 'Add Procedure'}</Button>
                  {editingPresetId && <Button variant="ghost" size="sm" onClick={resetForm} className="text-xs">Cancel Edit</Button>}
                </div>
                <ColourField />
              </CardContent>
            </Card>
          </TabsContent>

          {/* Diagnoses (ICD-10) — editable catalog. Used by ICD10Picker. */}
          <TabsContent value="icd10">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{editingPresetId ? 'Edit Diagnosis (ICD-10)' : 'Add Diagnosis (ICD-10)'}</CardTitle>
                <p className="text-xs text-muted-foreground">
                  Dental ICD-10 codes used for findings, clinical notes, and insurance claims.
                </p>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1"><Label className="text-xs">ICD-10 Code *</Label><Input value={newCode} onChange={e => setNewCode(e.target.value)} placeholder="e.g. K02.1" className="h-8 text-xs font-mono" /></div>
                  <div className="space-y-1 col-span-2"><Label className="text-xs">Diagnosis Name *</Label><Input value={newName} onChange={e => setNewName(e.target.value)} placeholder="e.g. Caries of dentine" className="h-8 text-xs" /></div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1"><Label className="text-xs">Chapter / Category</Label><Input value={newCatCategory} onChange={e => setNewCatCategory(e.target.value)} placeholder="caries, periodontal…" className="h-8 text-xs" /></div>
                  <div className="space-y-1"><Label className="text-xs">Subcategory</Label><Input value={newSubcategory} onChange={e => setNewSubcategory(e.target.value)} placeholder="optional" className="h-8 text-xs" /></div>
                </div>
                <div className="space-y-1"><Label className="text-xs">Description</Label><Textarea value={newDescription} onChange={e => setNewDescription(e.target.value)} rows={2} className="text-xs" /></div>
                <div className="flex gap-2">
                  <Button onClick={addPreset} size="sm" className="gap-1"><Plus className="w-3 h-3" /> {editingPresetId ? 'Update Diagnosis' : 'Add Diagnosis'}</Button>
                  {editingPresetId && <Button variant="ghost" size="sm" onClick={resetForm} className="text-xs">Cancel Edit</Button>}
                </div>
                <ColourField />
              </CardContent>
            </Card>
          </TabsContent>

          {/* Work Order Presets */}
          <TabsContent value="work_order">
            <Card>
              <CardHeader><CardTitle className="text-base">Work Order Presets</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1"><Label className="text-xs">Name *</Label><Input value={newName} onChange={e => setNewName(e.target.value)} placeholder="Standard Aligner" /></div>
                  <div className="space-y-1"><Label className="text-xs">Fee ($)</Label><Input type="number" value={newFee} onChange={e => setNewFee(e.target.value)} placeholder="0" /></div>
                </div>
                <div className="space-y-1"><Label className="text-xs">Description</Label><Input value={newDescription} onChange={e => setNewDescription(e.target.value)} placeholder="Description..." /></div>

                {/* Dental Field Templates */}
                <Collapsible open={dentalPanelOpen} onOpenChange={setDentalPanelOpen}>
                  <CollapsibleTrigger asChild>
                    <Button variant="outline" size="sm" className="w-full justify-between text-xs">
                      📋 Dental Field Templates — click to add
                      <ChevronDown className={`w-3 h-3 transition-transform ${dentalPanelOpen ? 'rotate-180' : ''}`} />
                    </Button>
                  </CollapsibleTrigger>
                  <CollapsibleContent className="mt-2">
                    <div className="flex flex-wrap gap-1.5 p-3 bg-muted/30 rounded-lg border border-border/50">
                      {DENTAL_FIELD_TEMPLATES.map(t => (
                        <Badge key={t.label} variant="outline" className="cursor-pointer hover:bg-accent text-xs py-1 gap-1"
                          onClick={() => addField(t.field)}>
                          <Plus className="w-2.5 h-2.5" /> {t.label}
                        </Badge>
                      ))}
                    </div>
                  </CollapsibleContent>
                </Collapsible>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1">
                      <Label className="text-xs font-semibold">Form Fields</Label>
                      <Tooltip>
                        <TooltipTrigger><HelpCircle className="w-3 h-3 text-muted-foreground" /></TooltipTrigger>
                        <TooltipContent className="text-xs max-w-[200px]">These labels become field names on submitted forms. Use clear dental terms.</TooltipContent>
                      </Tooltip>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => addField()}><Plus className="w-3 h-3 mr-1" /> Field</Button>
                  </div>
                  {newFields.map((field, idx) => (
                    <div key={field.id} className="flex items-start gap-2 p-2 rounded border border-border/50 bg-muted/20">
                      <GripVertical className="w-4 h-4 text-muted-foreground mt-2 shrink-0" />
                      <div className="flex-1 grid grid-cols-2 gap-2">
                        <Input value={field.label} onChange={e => updateField(idx, { label: e.target.value })} placeholder="Field label" className="h-8 text-xs" />
                        <Select value={field.type} onValueChange={v => updateField(idx, { type: v as any })}>
                          <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value="text">Text</SelectItem>
                            <SelectItem value="textarea">Textarea</SelectItem>
                            <SelectItem value="radio">Radio</SelectItem>
                            <SelectItem value="checkbox">Checkbox</SelectItem>
                            <SelectItem value="dropdown">Dropdown</SelectItem>
                            <SelectItem value="tooth_chart">🦷 Tooth Chart</SelectItem>
                          </SelectContent>
                        </Select>
                        {['radio', 'checkbox', 'dropdown'].includes(field.type) && (
                          <Input className="col-span-2 h-8 text-xs" placeholder="Options (comma separated)" value={field.options?.join(', ') || ''}
                            onChange={e => updateField(idx, { options: e.target.value.split(',').map(s => s.trim()).filter(Boolean) })} />
                        )}
                      </div>
                      <div className="flex items-center gap-1 mt-1">
                        <Switch checked={field.required} onCheckedChange={v => updateField(idx, { required: v })} className="h-4 w-7" />
                        <span className="text-[10px] text-muted-foreground">Req</span>
                        <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive" onClick={() => removeField(idx)}><Trash2 className="w-3 h-3" /></Button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Form Preview Button */}
                {newFields.length > 0 && (
                  <Button variant="outline" size="sm" className="gap-1" onClick={() => setShowFormPreview(true)}>
                    <Eye className="w-3 h-3" /> Preview Form
                  </Button>
                )}
                <Button onClick={addPreset} size="sm" className="gap-1"><Plus className="w-3 h-3" /> {editingPresetId ? 'Update Preset' : 'Add Preset'}</Button>
                {editingPresetId && <Button variant="ghost" size="sm" onClick={resetForm} className="text-xs">Cancel Edit</Button>}
              </CardContent>
            </Card>

            {/* Form Preview Dialog */}
            <Dialog open={showFormPreview} onOpenChange={setShowFormPreview}>
              <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
                <DialogHeader><DialogTitle className="text-sm">📋 Form Preview — {newName || 'Untitled'}</DialogTitle></DialogHeader>
                <div className="space-y-4">
                  {newFields.map(field => {
                    if (field.type === 'tooth_chart') {
                      return (
                        <div key={field.id} className="space-y-1">
                          <Label className="text-xs font-medium">{field.label || 'Tooth Selection'}</Label>
                          <ToothChartSelector value={previewToothData} onChange={setPreviewToothData} />
                        </div>
                      );
                    }
                    if (field.type === 'textarea') {
                      return (
                        <div key={field.id} className="space-y-1">
                          <Label className="text-xs">{field.label}{field.required && ' *'}</Label>
                          <Textarea className="text-xs" rows={3} placeholder={field.label} readOnly />
                        </div>
                      );
                    }
                    if (['radio', 'dropdown'].includes(field.type) && field.options) {
                      return (
                        <div key={field.id} className="space-y-1">
                          <Label className="text-xs">{field.label}{field.required && ' *'}</Label>
                          <Select><SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select..." /></SelectTrigger>
                            <SelectContent>{field.options.map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
                          </Select>
                        </div>
                      );
                    }
                    if (field.type === 'checkbox' && field.options) {
                      return (
                        <div key={field.id} className="space-y-1">
                          <Label className="text-xs">{field.label}</Label>
                          <div className="flex flex-wrap gap-2">
                            {field.options.map(o => <label key={o} className="flex items-center gap-1 text-xs"><input type="checkbox" disabled /> {o}</label>)}
                          </div>
                        </div>
                      );
                    }
                    return (
                      <div key={field.id} className="space-y-1">
                        <Label className="text-xs">{field.label}{field.required && ' *'}</Label>
                        <Input className="h-8 text-xs" placeholder={field.label} readOnly />
                      </div>
                    );
                  })}
                  {newFields.length === 0 && <p className="text-sm text-muted-foreground text-center py-4">No fields to preview</p>}
                </div>
              </DialogContent>
            </Dialog>
          </TabsContent>

          {/* Plan Presets */}
          <TabsContent value="plan_preset">
            <Card>
              <CardHeader><CardTitle className="text-base">Plan Presets</CardTitle>
                <p className="text-xs text-muted-foreground">Create plan templates with dental-specific sections. These auto-apply when linked work order types are selected.</p>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1"><Label className="text-xs">Plan Preset Name *</Label><Input value={newName} onChange={e => setNewName(e.target.value)} placeholder="e.g. Orthodontic Plan" /></div>
                  <div className="space-y-1">
                    <Label className="text-xs">Linked Service / Work Item</Label>
                    <Select value={newUnit || ''} onValueChange={setNewUnit}>
                      <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select service / work item..." /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">None</SelectItem>
                        {presets.filter(p => p.category === 'work_order' || p.type === 'work_order' || p.type === 'service' || p.type === 'item' || p.type === 'treatment').map(p => (
                          <SelectItem key={p.id} value={p.id}>{p.name}{p.category && p.category !== 'work_order' ? ` · ${p.category}` : ''}</SelectItem>
                        ))}
                        {presets.filter(p => p.category === 'work_order' || p.type === 'work_order' || p.type === 'service' || p.type === 'item' || p.type === 'treatment').length === 0 && (
                          <div className="px-2 py-2 text-xs text-muted-foreground">
                            No services found. Use <strong>Seed Defaults</strong> at the top to add starter work-order types, or create services under the Services tab.
                          </div>
                        )}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Quick-add section types */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold">Quick Add Sections</Label>
                    <span className="text-[10px] text-muted-foreground">Tip: section names are just suggestions — rename freely after adding.</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 p-3 bg-muted/30 rounded-lg border border-border/50">
                    {[
                      { label: '🦷 Dental Chart', type: 'tooth_chart' as const },
                      { label: '📊 IPR (chart only)', type: 'ipr_only' as const },
                      { label: '🦷 Movement (parser only)', type: 'movement_only' as const },
                      { label: '🔀 Combined IPR + Movement', type: 'ipr_combined' as const },
                      { label: '🔬 Feasibility', type: 'feasibility' as const },
                      { label: '📝 Single line text', type: 'single_line' as const },
                      { label: '📄 Multi line text', type: 'multi_line' as const },
                      { label: '🅰️ Rich text (WYSIWYG)', type: 'wysiwyg' as const },
                      { label: '🔢 Number', type: 'number' as const },
                      { label: '📅 Date', type: 'date' as const },
                      { label: '⬇️ Dropdown', type: 'dropdown' as const },
                      { label: '🔘 Radio (single choice)', type: 'radio' as const },
                      { label: '☑️ Checkbox (one or many)', type: 'checkbox' as const },
                      { label: '✅ Yes / No', type: 'yes_no' as const },
                      { label: '📷 Images', type: 'images' as const },
                      { label: '🖼️ Gallery', type: 'gallery' as const },
                      { label: '🎥 Video', type: 'video' as const },
                      { label: '🎙️ Audio', type: 'audio' as const },
                      { label: '📐 Model Analysis', type: 'model_analysis' as const },
                      { label: '📏 Cephalometric', type: 'cephalometric' as const },
                      { label: '📝 Notes', type: 'notes' as const },
                      { label: '🧮 Table', type: 'table' as const },
                      { label: '🗂️ Key/Value table', type: 'key_value_table' as const },
                      { label: '📄 PDF Document', type: 'pdf_doc' as const },
                      { label: '🌐 HTML Document', type: 'html_doc' as const },
                      { label: '📎 File attachment', type: 'file' as const },
                    ].map(s => (
                      <Badge key={s.type} variant="outline" className="cursor-pointer hover:bg-accent text-xs py-1 gap-1"
                        onClick={() => addField({ label: s.label.replace(/^[^\s]+ /, ''), type: s.type, required: false })}>
                        <Plus className="w-2.5 h-2.5" /> {s.label}
                      </Badge>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold">Plan Sections ({newFields.length})</Label>
                    <Button size="sm" variant="outline" onClick={() => addField({ label: '', type: 'notes', required: false })}><Plus className="w-3 h-3 mr-1" /> Custom Section</Button>
                  </div>
                  {newFields.map((field, idx) => (
                    <div key={field.id} className="flex items-start gap-2 p-2 rounded border border-border/50 bg-muted/20">
                      <GripVertical className="w-4 h-4 text-muted-foreground mt-2 shrink-0" />
                      <div className="flex-1 grid grid-cols-2 gap-2">
                        <Input value={field.label} onChange={e => updateField(idx, { label: e.target.value })} placeholder="Section name (rename freely)" className="h-8 text-xs" title="Section name — fully renamable" />
                        <Select value={field.type} onValueChange={v => updateField(idx, { type: v as any })}>
                          <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="ipr_only">📊 IPR (chart only)</SelectItem>
                            <SelectItem value="movement_only">🦷 Movement (parser only)</SelectItem>
                            <SelectItem value="ipr_combined">🔀 Combined IPR + Movement</SelectItem>
                            <SelectItem value="tooth_chart">🦷 Dental / Palmer chart</SelectItem>
                            <SelectItem value="feasibility">🔬 Feasibility</SelectItem>
                            <SelectItem value="single_line">📝 Single line text</SelectItem>
                            <SelectItem value="multi_line">📄 Multi line text</SelectItem>
                            <SelectItem value="wysiwyg">🅰️ Rich text (WYSIWYG)</SelectItem>
                            <SelectItem value="number">🔢 Number</SelectItem>
                            <SelectItem value="date">📅 Date</SelectItem>
                            <SelectItem value="dropdown">⬇️ Dropdown</SelectItem>
                            <SelectItem value="radio">🔘 Radio (single)</SelectItem>
                            <SelectItem value="checkbox">☑️ Checkbox (one/many)</SelectItem>
                            <SelectItem value="yes_no">✅ Yes / No</SelectItem>
                            <SelectItem value="images">📷 Images</SelectItem>
                            <SelectItem value="gallery">🖼️ Gallery</SelectItem>
                            <SelectItem value="video">🎥 Video</SelectItem>
                            <SelectItem value="audio">🎙️ Audio</SelectItem>
                            <SelectItem value="model_analysis">📐 Model Analysis</SelectItem>
                            <SelectItem value="cephalometric">📏 Cephalometric</SelectItem>
                            <SelectItem value="notes">📝 Notes</SelectItem>
                            <SelectItem value="table">🧮 Table</SelectItem>
                            <SelectItem value="key_value_table">🗂️ Key/Value table</SelectItem>
                            <SelectItem value="pdf_doc">📄 PDF Document</SelectItem>
                            <SelectItem value="html_doc">🌐 HTML Document</SelectItem>
                            <SelectItem value="file">📎 File attachment</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive" onClick={() => removeField(idx)}><Trash2 className="w-3 h-3" /></Button>
                    </div>
                  ))}
                </div>
                <Button onClick={addPreset} size="sm" className="gap-1"><Plus className="w-3 h-3" /> {editingPresetId ? 'Update Plan Preset' : 'Save Plan Preset'}</Button>
                {editingPresetId && <Button variant="ghost" size="sm" onClick={resetForm} className="text-xs">Cancel Edit</Button>}
              </CardContent>
            </Card>
          </TabsContent>

          {/* Request Types */}
          <TabsContent value="request_type">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Request Types</CardTitle>
                <p className="text-xs text-muted-foreground">Define request types that users select when submitting cases. Each links to work order form(s) and a plan preset.</p>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1"><Label className="text-xs">Request Type Name *</Label><Input value={newName} onChange={e => setNewName(e.target.value)} placeholder="e.g. Standard Aligner" /></div>
                  <div className="space-y-1"><Label className="text-xs">Fee ($)</Label><Input type="number" value={newFee} onChange={e => setNewFee(e.target.value)} placeholder="0" /></div>
                </div>
                <div className="space-y-1"><Label className="text-xs">Description</Label><Input value={newDescription} onChange={e => setNewDescription(e.target.value)} placeholder="Description of this request type" /></div>
                
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Linked Work Order Form</Label>
                    <Select value={newUnit || ''} onValueChange={setNewUnit}>
                      <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select work order..." /></SelectTrigger>
                      <SelectContent>
                        {presets.filter(p => p.category === 'work_order' || p.type === 'work_order' || p.type === 'service' || p.type === 'item' || p.type === 'treatment').map(p => (
                          <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Linked Plan Preset</Label>
                    <Select value={newDescription || ''} onValueChange={setNewDescription}>
                      <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select plan preset..." /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">None</SelectItem>
                        {presets.filter(p => p.category === 'plan_preset').map(p => (
                          <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <Button onClick={addPreset} size="sm" className="gap-1"><Plus className="w-3 h-3" /> {editingPresetId ? 'Update Request Type' : 'Add Request Type'}</Button>
                {editingPresetId && <Button variant="ghost" size="sm" onClick={resetForm} className="text-xs">Cancel Edit</Button>}
                <ColourField />
              </CardContent>
            </Card>
          </TabsContent>

          {/* Fee / Item Presets */}
          {['fee', 'item'].map(tab => (
            <TabsContent key={tab} value={tab}>
              <Card>
                <CardHeader><CardTitle className="text-base">{tab === 'fee' ? 'Fee' : 'Item'} Presets</CardTitle></CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1"><Label className="text-xs">Name *</Label><Input value={newName} onChange={e => setNewName(e.target.value)} placeholder="e.g. Full Upper Aligner Package" /></div>
                    <div className="space-y-1"><Label className="text-xs">Unit Price ($)</Label><Input type="number" value={newUnitPrice} onChange={e => setNewUnitPrice(e.target.value)} /></div>
                    <div className="space-y-1">
                      <Label className="text-xs">Unit</Label>
                      <Input value={newUnit} onChange={e => setNewUnit(e.target.value)} placeholder="per case | per arch | per step | per set" />
                    </div>
                    <div className="space-y-1"><Label className="text-xs">Description</Label><Input value={newDescription} onChange={e => setNewDescription(e.target.value)} /></div>
                  </div>
                  <Button onClick={addPreset} size="sm"><Plus className="w-3 h-3 mr-1" /> Add</Button>
                  <ColourField />
                </CardContent>
              </Card>
            </TabsContent>
          ))}

          {/* Discount Presets */}
          <TabsContent value="discount">
            <Card>
              <CardHeader><CardTitle className="text-base">Discount Presets</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1"><Label className="text-xs">Name *</Label><Input value={newName} onChange={e => setNewName(e.target.value)} /></div>
                  <div className="space-y-1"><Label className="text-xs">Type</Label>
                    <Select value={newDiscountType} onValueChange={setNewDiscountType}><SelectTrigger className="h-9"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="percentage">%</SelectItem><SelectItem value="fixed">Fixed</SelectItem></SelectContent></Select>
                  </div>
                  <div className="space-y-1"><Label className="text-xs">Value</Label><Input type="number" value={newDiscountValue} onChange={e => setNewDiscountValue(e.target.value)} /></div>
                </div>
                <Button onClick={addPreset} size="sm"><Plus className="w-3 h-3 mr-1" /> Add</Button>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Tax Presets */}
          <TabsContent value="tax">
            <Card>
              <CardHeader><CardTitle className="text-base">Tax Presets</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <Card className="bg-blue-50/50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-800">
                  <CardContent className="p-3 text-xs space-y-1">
                    <p className="font-semibold text-blue-700 dark:text-blue-300">GST Guide for Dental Services</p>
                    <p>• <strong>0%:</strong> Basic dental treatment (most clinical services)</p>
                    <p>• <strong>5%:</strong> Dental prosthetics & appliances (some categories)</p>
                    <p>• <strong>18%:</strong> Cosmetic dental procedures, luxury appliances</p>
                    <p>• <strong>Standard:</strong> CGST 9% + SGST 9% (intra-state) or IGST 18% (inter-state)</p>
                    <p>• <strong>HSN Code:</strong> 9993 (dental services)</p>
                  </CardContent>
                </Card>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1"><Label className="text-xs">Name *</Label><Input value={newName} onChange={e => setNewName(e.target.value)} /></div>
                  <div className="space-y-1"><Label className="text-xs">Rate (%)</Label><Input type="number" value={newTaxRate} onChange={e => setNewTaxRate(e.target.value)} /></div>
                </div>
                <Button onClick={addPreset} size="sm"><Plus className="w-3 h-3 mr-1" /> Add</Button>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Expense Item Presets */}
          <TabsContent value="expense_item">
            <Card>
              <CardHeader><CardTitle className="text-base">Expense Presets</CardTitle>
                <p className="text-xs text-muted-foreground">Create reusable expense templates with vendor, category, and default amounts.</p>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1"><Label className="text-xs">Name *</Label><Input value={newName} onChange={e => setNewName(e.target.value)} placeholder="e.g. Courier Shipping" /></div>
                  <div className="space-y-1"><Label className="text-xs">Default Amount</Label><Input type="number" value={newUnitPrice} onChange={e => setNewUnitPrice(e.target.value)} placeholder="0" /></div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1"><Label className="text-xs">Vendor</Label><Input value={newUnit} onChange={e => setNewUnit(e.target.value)} placeholder="Vendor name" /></div>
                  <div className="space-y-1">
                    <Label className="text-xs">Category</Label>
                    <Select value={newDiscountType} onValueChange={setNewDiscountType}>
                      <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="general">General</SelectItem>
                        <SelectItem value="material">Material</SelectItem>
                        <SelectItem value="shipping">Shipping</SelectItem>
                        <SelectItem value="outsource">Outsource</SelectItem>
                        <SelectItem value="equipment">Equipment</SelectItem>
                        <SelectItem value="overhead">Overhead</SelectItem>
                        <SelectItem value="other">Other</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="space-y-1"><Label className="text-xs">Description</Label><Input value={newDescription} onChange={e => setNewDescription(e.target.value)} placeholder="Description..." /></div>
                <Button onClick={addPreset} size="sm"><Plus className="w-3 h-3 mr-1" /> {editingPresetId ? 'Update' : 'Add Expense Preset'}</Button>
                {editingPresetId && <Button variant="ghost" size="sm" onClick={resetForm} className="text-xs">Cancel Edit</Button>}
              </CardContent>
            </Card>
          </TabsContent>

          {/* Tag Presets */}
          <TabsContent value="tag">
            <Card>
              <CardHeader><CardTitle className="text-base">Tag Presets</CardTitle>
                <p className="text-xs text-muted-foreground">Add custom tags that appear alongside clinical tag presets in file tagging workflows.</p>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1"><Label className="text-xs">Tag Name *</Label><Input value={newName} onChange={e => setNewName(e.target.value)} placeholder="e.g. Pre-Treatment" /></div>
                  <div className="space-y-1"><Label className="text-xs">Group / Category</Label><Input value={newDescription} onChange={e => setNewDescription(e.target.value)} placeholder="e.g. Custom, Clinical" /></div>
                </div>
                <Button onClick={addPreset} size="sm"><Plus className="w-3 h-3 mr-1" /> {editingPresetId ? 'Update Tag' : 'Add Tag'}</Button>
                {editingPresetId && <Button variant="ghost" size="sm" onClick={resetForm} className="text-xs">Cancel Edit</Button>}
              </CardContent>
            </Card>
          </TabsContent>

          {/* Email Templates Tab */}
          <TabsContent value="email_templates">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Left: Template list */}
              <Card className="lg:col-span-1">
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-sm">Email Templates</CardTitle>
                    <Button size="sm" variant="outline" className="text-xs h-7" onClick={newEmailTemplate}>
                      <Plus className="w-3 h-3 mr-1" /> New
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-1 max-h-[500px] overflow-y-auto">
                  {emailTemplates.length === 0 ? (
                    <p className="text-xs text-muted-foreground text-center py-4">No templates yet</p>
                  ) : (
                    emailTemplates.map(t => (
                      <div key={t.id}
                        className={`flex items-center justify-between p-2 rounded text-xs cursor-pointer hover:bg-accent/50 ${selectedTemplate?.id === t.id ? 'bg-accent' : ''}`}
                        onClick={() => selectEmailTemplate(t)}>
                        <div className="flex-1 min-w-0">
                          <p className="font-medium truncate">{t.name}</p>
                          <p className="text-[10px] text-muted-foreground">{t.trigger_event.replace('_', ' ')}</p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <div className={`w-2 h-2 rounded-full ${t.is_active ? 'bg-green-500' : 'bg-muted-foreground'}`} />
                          <Button variant="ghost" size="icon" className="h-5 w-5 text-destructive"
                            onClick={e => { e.stopPropagation(); deleteEmailTemplate(t.id); }}>
                            <Trash2 className="w-2.5 h-2.5" />
                          </Button>
                        </div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              {/* Right: Editor */}
              <Card className="lg:col-span-2">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm">
                    {selectedTemplate ? 'Edit Template' : editTemplate.name !== undefined ? 'New Template' : 'Select a template'}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {editTemplate.name !== undefined ? (
                    <>
                      <div className="grid grid-cols-2 gap-3">
                        <div><Label className="text-xs">Template Name</Label><Input value={editTemplate.name || ''} onChange={e => setEditTemplate(p => ({ ...p, name: e.target.value }))} className="h-8 text-xs" /></div>
                        <div><Label className="text-xs">Trigger Event</Label>
                          <Select value={editTemplate.trigger_event || ''} onValueChange={v => setEditTemplate(p => ({ ...p, trigger_event: v }))}>
                            <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>{TRIGGER_EVENTS.map(t => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
                          </Select>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Switch checked={editTemplate.is_active ?? true} onCheckedChange={v => setEditTemplate(p => ({ ...p, is_active: v }))} className="h-4 w-7" />
                        <Label className="text-xs">Trigger this email automatically</Label>
                      </div>
                      <div>
                        <Label className="text-xs">Email Subject</Label>
                        <Input ref={subjectRef} value={editTemplate.subject || ''} onChange={e => setEditTemplate(p => ({ ...p, subject: e.target.value }))}
                          onFocus={() => setLastFocused('subject')} className="h-8 text-xs font-mono" />
                      </div>
                      <div>
                        <Label className="text-xs">Email Body</Label>
                        <Textarea ref={bodyRef} value={editTemplate.body || ''} onChange={e => setEditTemplate(p => ({ ...p, body: e.target.value }))}
                          onFocus={() => setLastFocused('body')} className="min-h-[150px] text-xs font-mono" />
                      </div>

                      {/* Merge Variables */}
                      <Collapsible defaultOpen>
                        <CollapsibleTrigger asChild>
                          <Button variant="outline" size="sm" className="w-full justify-between text-xs">
                            📌 Available Variables — click to insert
                            <ChevronDown className="w-3 h-3" />
                          </Button>
                        </CollapsibleTrigger>
                        <CollapsibleContent className="mt-2 space-y-2">
                          {Object.entries(MERGE_VARIABLES).map(([group, vars]) => (
                            <div key={group}>
                              <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1">{group}</p>
                              <div className="flex flex-wrap gap-1">
                                {vars.map(v => (
                                  <Tooltip key={v.key}>
                                    <TooltipTrigger asChild>
                                      <Badge variant="secondary" className="cursor-pointer hover:bg-primary hover:text-primary-foreground text-[10px] font-mono"
                                        onClick={() => insertVariable(v.key)}>
                                        {v.key}
                                      </Badge>
                                    </TooltipTrigger>
                                    <TooltipContent className="text-xs">e.g. {v.example}</TooltipContent>
                                  </Tooltip>
                                ))}
                              </div>
                            </div>
                          ))}
                        </CollapsibleContent>
                      </Collapsible>

                      <div className="flex gap-2 flex-wrap items-end">
                        <Button size="sm" onClick={saveEmailTemplate}><Save className="w-3 h-3 mr-1" /> Save Template</Button>
                        <Button size="sm" variant="outline" onClick={() => setShowPreview(true)}><Eye className="w-3 h-3 mr-1" /> Preview</Button>
                        <div className="flex items-center gap-1">
                          <Input
                            value={emailTestTarget}
                            onChange={e => setEmailTestTarget(e.target.value)}
                            placeholder="test@email.com"
                            className="h-8 text-xs w-40"
                            type="email"
                          />
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={!emailTestTarget || sendingEmailTest || !editTemplate.subject}
                            onClick={async () => {
                              setSendingEmailTest(true);
                              try {
                                const { error } = await supabase.functions.invoke('send-transactional-email', {
                                  body: {
                                    templateName: 'notification-test',
                                    recipientEmail: emailTestTarget,
                                    idempotencyKey: `email-tpl-test-${Date.now()}`,
                                    templateData: {
                                      title: getPreviewText(editTemplate.subject || ''),
                                      body: getPreviewText(editTemplate.body || ''),
                                      event_type: editTemplate.trigger_event || 'test',
                                    },
                                  },
                                });
                                if (error) toast.error('Send failed');
                                else toast.success(`Test sent to ${emailTestTarget}`);
                              } catch { toast.error('Send failed'); }
                              setSendingEmailTest(false);
                            }}
                          >
                            <Send className="w-3 h-3 mr-1" /> {sendingEmailTest ? 'Sending...' : 'Send Test'}
                          </Button>
                        </div>
                      </div>
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground text-center py-10">Select a template from the list or create a new one</p>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* Preview Dialog */}
            <Dialog open={showPreview} onOpenChange={setShowPreview}>
              <DialogContent className="max-w-lg">
                <DialogHeader><DialogTitle className="text-sm">Email Preview</DialogTitle></DialogHeader>
                <div className="space-y-3">
                  <div>
                    <Label className="text-xs text-muted-foreground">Subject</Label>
                    <p className="text-sm font-medium">{getPreviewText(editTemplate.subject || '')}</p>
                  </div>
                  <Separator />
                  <div>
                    <Label className="text-xs text-muted-foreground">Body</Label>
                    <p className="text-sm whitespace-pre-wrap">{getPreviewText(editTemplate.body || '')}</p>
                  </div>
                </div>
              </DialogContent>
            </Dialog>
          </TabsContent>
        </Tabs>

        {/* Existing Presets for active tab (not email_templates) */}
        {activeTab !== 'email_templates' && (
          <div className="mt-6 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-sm font-semibold text-muted-foreground">Existing {activeTab.replace('_', ' ')} presets ({tabPresets.length}{currentSearch ? ` of ${baseTabPresets.length}` : ''})</h3>
              {baseTabPresets.length === 0 && (
                <Button size="sm" variant="outline" onClick={seedDefaults} disabled={seeding} className="gap-1">
                  {seeding ? '⏳ Seeding...' : '🌱 Seed Industry Defaults'}
                </Button>
              )}
            </div>
            {baseTabPresets.length > 0 && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder={`Search ${activeTab.replace('_', ' ')} by name, code, description…`}
                  value={tabSearch[activeTab] || ''}
                  onChange={e => setTabSearch(prev => ({ ...prev, [activeTab]: e.target.value }))}
                  className="h-8 text-xs pl-8"
                />
              </div>
            )}
            {tabPresets.length === 0 && !seeding && (
              <Card className="p-6 text-center border-dashed">
                <p className="text-sm text-muted-foreground mb-3">No {activeTab.replace('_', ' ')} presets yet.</p>
                <Button onClick={seedDefaults} disabled={seeding} className="gap-1">
                  🌱 Seed All Default Presets
                </Button>
                <p className="text-xs text-muted-foreground mt-2">Creates work orders, plan presets, request types, fees, taxes & discounts</p>
              </Card>
            )}
            {tabPresets.map(p => {
              const linkedWo = (activeTab === 'request_type' || activeTab === 'plan_preset') && p.unit ? presets.find(x => x.id === p.unit) : null;
              const linkedPlan = activeTab === 'request_type' && p.description ? presets.find(x => x.id === p.description) : null;
              const isEditingThis = editingLinkId === p.id;
              return (
                <Card key={p.id}>
                  <CardContent className="p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="min-w-0">
                        {(p as any).code && (
                          <Badge variant="secondary" className="mr-2 font-mono text-[10px]">{(p as any).code}</Badge>
                        )}
                        <span className="font-medium text-sm">{p.name}</span>
                        {p.fee_usd > 0 && <span className="text-xs text-muted-foreground ml-2">${p.fee_usd.toLocaleString()}</span>}
                        {p.unit_price && activeTab !== 'request_type' && activeTab !== 'plan_preset' && <span className="text-xs text-muted-foreground ml-2">${p.unit_price}{p.unit ? `/${p.unit}` : ''}</span>}
                        {p.discount_value && activeTab === 'discount' && <span className="text-xs text-muted-foreground ml-2">{p.discount_type === 'percentage' ? `${p.discount_value}%` : `$${p.discount_value}`}</span>}
                        {p.tax_rate !== undefined && activeTab === 'tax' && <span className="text-xs text-muted-foreground ml-2">{p.tax_rate}%</span>}
                        {p.fields && p.fields.length > 0 && <span className="text-[10px] text-muted-foreground ml-2">({p.fields.length} {activeTab === 'plan_preset' ? 'sections' : 'fields'})</span>}
                        {(activeTab === 'procedure' || activeTab === 'icd10') && p.category && (
                          <span className="text-[10px] text-muted-foreground ml-2 capitalize">· {p.category}{p.subcategory ? ` / ${p.subcategory}` : ''}</span>
                        )}
                        {activeTab === 'procedure' && p.description && (
                          <p className="text-[11px] text-muted-foreground mt-0.5 truncate">{p.description}</p>
                        )}
                        {activeTab === 'icd10' && p.description && (
                          <p className="text-[11px] text-muted-foreground mt-0.5 truncate">{p.description}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        {(activeTab === 'request_type' || activeTab === 'plan_preset') && (
                          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => {
                            setEditingLinkId(isEditingThis ? null : p.id);
                            setEditLinkWo(p.unit || '');
                            setEditLinkPlan(p.description || '');
                          }}>
                            {isEditingThis ? 'Cancel' : '🔗 Links'}
                          </Button>
                        )}
                        {activeTab === 'request_type' && (
                          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setSpecEditorPreset(p)}>
                            ⚙ Spec
                          </Button>
                        )}
                        {activeTab === 'procedure' && (
                          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setBomPreset(p)} title="Materials (Bill of Materials)">
                            📦 BOM{Array.isArray(p.mappings?.bom) && p.mappings.bom.length > 0 ? ` (${p.mappings.bom.length})` : ''}
                          </Button>
                        )}
                        <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => loadPresetForEdit(p)}>
                          ✏️ Edit
                        </Button>
                        <Button variant="ghost" size="icon" className="text-destructive h-7 w-7" onClick={() => deletePreset(p.id)}>
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      </div>
                    </div>
                    {/* Link badges */}
                    {!isEditingThis && (linkedWo || linkedPlan) && (
                      <div className="flex flex-wrap gap-1.5">
                        {linkedWo && <Badge variant="outline" className="text-[10px]">WO: {linkedWo.name}</Badge>}
                        {linkedPlan && <Badge variant="outline" className="text-[10px]">Plan: {linkedPlan.name}</Badge>}
                      </div>
                    )}
                    {!isEditingThis && !linkedWo && !linkedPlan && p.description && activeTab !== 'request_type' && activeTab !== 'plan_preset' && (
                      <p className="text-xs text-muted-foreground">{p.description}</p>
                    )}
                    {/* Inline link editor */}
                    {isEditingThis && (
                      <div className="grid grid-cols-2 gap-2 pt-1 border-t border-border/30">
                        <div className="space-y-1">
                          <Label className="text-[10px]">Linked Work Order</Label>
                          <Select value={editLinkWo || '__none__'} onValueChange={setEditLinkWo}>
                            <SelectTrigger className="h-7 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__none__">None</SelectItem>
                              {presets.filter(x => x.category === 'work_order').map(x => (
                                <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        {activeTab === 'request_type' && (
                          <div className="space-y-1">
                            <Label className="text-[10px]">Linked Plan Preset</Label>
                            <Select value={editLinkPlan || '__none__'} onValueChange={setEditLinkPlan}>
                              <SelectTrigger className="h-7 text-xs"><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="__none__">None</SelectItem>
                                {presets.filter(x => x.category === 'plan_preset').map(x => (
                                  <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        )}
                        <Button size="sm" className="h-7 text-xs col-span-2" onClick={() => updatePresetLink(p.id, editLinkWo, editLinkPlan)}>
                          <Save className="w-3 h-3 mr-1" /> Save Links
                        </Button>
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </main>

      {specEditorPreset && (
        <ItemSpecEditor
          open={!!specEditorPreset}
          onOpenChange={(o) => { if (!o) setSpecEditorPreset(null); }}
          presetId={specEditorPreset.id}
          presetName={specEditorPreset.name}
          initialAppliesTo={specEditorPreset.applies_to}
          initialUnit={specEditorPreset.unit || null}
          initialTaxRate={specEditorPreset.tax_rate ?? null}
          planPresets={presets.filter(p => p.category === 'plan_preset').map(p => ({ id: p.id, name: p.name }))}
          onSaved={() => {
            supabase.from('presets').select('*').order('name').limit(2000).then(({ data }) => {
              setPresets((data || []).map((d: any) => ({ ...d, fields: (d.fields as any as PresetField[]) || [] })));
            });
          }}
        />
      )}

      <ProcedureBOMDialog
        presetId={bomPreset?.id || null}
        presetName={bomPreset?.name}
        open={!!bomPreset}
        onOpenChange={(o) => { if (!o) setBomPreset(null); }}
        onSaved={() => {
          supabase.from('presets').select('*').order('name').limit(2000).then(({ data }) => {
            setPresets((data || []).map((d: any) => ({ ...d, fields: (d.fields as any as PresetField[]) || [] })));
          });
        }}
      />
    </div>
  );
}
