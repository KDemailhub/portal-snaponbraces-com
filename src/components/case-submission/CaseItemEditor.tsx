/**
 * CaseItemEditor — per-item collapsible card driven entirely by an Item Spec.
 *
 * Renders dynamic tabs (Clinical / Technical / Chart / Attachments / …) based
 * on `preset.applies_to.param_tabs` and per-field `tab` assignments. The Chart
 * tab uses the canonical `<PalmerToothPicker>` so the dental-numbering
 * language matches Clinical Workflow.
 *
 * State is fully controlled by the parent (CaseSubmission) so multiple items
 * can coexist; this component is pure presentation + qty derivation.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { uploadAsset, linkAssetTo } from '@/services/assets';
import { friendlyUploadError, snapshotPickedFile } from '@/lib/upload-errors';
import { safeNum } from '@/lib/money';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { ChevronDown, Trash2, Copy, RotateCcw, Paperclip, X, Upload } from 'lucide-react';
import type { Preset } from '@/types';
import { deriveQty, getFieldsForTab, getItemSpec, tabLabel } from '@/lib/item-spec';
import { cn } from '@/lib/utils';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { SignedImage, SignedLink } from '@/components/SignedImage';
import PendingFilePreview from '@/components/PendingFilePreview';

export interface CaseItemDraft {
  id: string;            // local row id
  /** DB row id when this draft was hydrated from `case_request_items` (lets
   *  the save path UPDATE instead of DELETE+INSERT, preserving
   *  `linked_invoice_id` / `linked_phase_id`). */
  dbId?: string;
  presetId: string;
  itemCode: string;
  name: string;
  qty: number;
  rate: number;
  unit?: string;
  archScope: 'upper' | 'lower' | 'both' | null;
  toothSelection: string[];     // FDI codes
  parameters: Record<string, any>;
  notes: string;
  sortOrder: number;
  /** When true, the user typed qty manually so chart-driven autosync skips
   * this item until they click "Sync to chart". */
  qtyLocked?: boolean;
}

interface Props {
  index: number;
  preset: Preset | null;
  item: CaseItemDraft;
  currency?: string;
  readOnly?: boolean;
  /** When provided, per-service attachments are enabled and stored on case_service_attachments. */
  caseRequestId?: string | null;
  onChange: (id: string, patch: Partial<CaseItemDraft>) => void;
  onRemove: (id: string) => void;
  onDuplicate: (id: string) => void;
}

type ServiceAtt = { id: string; file_url: string | null; file_name: string | null; file_type: string | null; storage_path: string };

const ARCH_OPTIONS: { value: 'upper' | 'lower' | 'both'; label: string }[] = [
  { value: 'upper', label: 'Upper' },
  { value: 'lower', label: 'Lower' },
  { value: 'both', label: 'Both' },
];

const CaseItemEditor: React.FC<Props> = ({ index, preset, item, currency = 'USD', readOnly, caseRequestId, onChange, onDuplicate, onRemove }) => {
  const spec = useMemo(() => getItemSpec(preset), [preset]);
  const visibleTabs = useMemo(() => {
    const wanted = spec.param_tabs.filter((t) => t.toLowerCase() !== 'chart');
    if (!wanted.some((t) => t.toLowerCase() === 'attachments')) wanted.push('attachments');
    return wanted.filter((t) => {
      const tk = t.toLowerCase();
      if (tk === 'attachments') return true;
      return getFieldsForTab(preset, t, wanted).length > 0;
    });
  }, [preset, spec]);

  const [openTab, setOpenTab] = useState<string>(visibleTabs[0] || 'clinical');
  const [open, setOpen] = useState(true);
  const [atts, setAtts] = useState<ServiceAtt[]>([]);
  const [pendingServiceFiles, setPendingServiceFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!visibleTabs.includes(openTab)) setOpenTab(visibleTabs[0] || 'clinical');
  }, [visibleTabs, openTab]);

  useEffect(() => {
    if (!caseRequestId) { setAtts([]); return; }
    let cancelled = false;
    const fetchAtts = async () => {
      const { data } = await supabase
        .from('case_service_attachments')
        .select('id, file_url, file_name, file_type, storage_path')
        .eq('case_request_id', caseRequestId)
        .eq('service_index', index)
        .order('created_at', { ascending: true });
      if (!cancelled) setAtts((data || []) as ServiceAtt[]);
    };
    fetchAtts();
    const ch = supabase
      .channel(`csa:${caseRequestId}:${index}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'case_service_attachments', filter: `case_request_id=eq.${caseRequestId}` }, (payload: any) => {
        const row = payload.new || payload.old;
        if (row && row.service_index !== index) return;
        fetchAtts();
      })
      .subscribe();
    return () => { cancelled = true; supabase.removeChannel(ch); };
  }, [caseRequestId, index]);

  const stageServiceFiles = async (files: FileList | null) => {
    if (!files) return;
    if (!caseRequestId) {
      toast.error('Save the draft first — service files need a saved case to attach to.');
      return;
    }
    const staged: File[] = [];
    for (const file of Array.from(files)) {
      try { staged.push(await snapshotPickedFile(file)); }
      catch (e) { toast.error(friendlyUploadError(e, file.name)); }
    }
    if (staged.length) setPendingServiceFiles(prev => [...prev, ...staged]);
  };

  const uploadServiceFiles = async () => {
    if (!caseRequestId || pendingServiceFiles.length === 0) return;
    setUploading(true);
    let ok = 0;
    const remaining: File[] = [];
    try {
      const { data: u } = await supabase.auth.getUser();
      const uid = u.user?.id;
      for (const file of pendingServiceFiles) {
        try {
          const up = await uploadAsset(file, {
            context: 'case_request',
            caseId: null,
            folder: `case-requests/${caseRequestId}/svc-${index}`,
            tags: [`case-request:${caseRequestId}`, `svc:${index}`],
          });
          await linkAssetTo(up.asset_id, 'case_request', caseRequestId);
          const { error: insErr } = await supabase.from('case_service_attachments').insert({
            case_request_id: caseRequestId,
            service_index: index,
            storage_path: up.storage_path,
            file_url: up.file_url,
            file_name: up.name,
            file_type: up.mime,
            uploaded_by: uid,
          });
          if (insErr) throw insErr;
          ok++;
        } catch (e: any) {
          remaining.push(file);
          console.error('[service attachment upload failed]', file.name, e);
          toast.error(friendlyUploadError(e, file.name));
        }
      }
      setPendingServiceFiles(remaining);
      if (ok > 0) toast.success(`${ok} file${ok === 1 ? '' : 's'} attached to service${remaining.length ? ` · ${remaining.length} not saved` : ''}`);
    } finally {
      setUploading(false);
    }
  };


  const removeAttachment = async (a: ServiceAtt) => {
    await supabase.storage.from('case-files').remove([a.storage_path]).catch(() => {});
    await supabase.from('case_service_attachments').delete().eq('id', a.id);
    setAtts(prev => prev.filter(x => x.id !== a.id));
  };

  // Auto-derive qty when arch / tooth selection / spec changes.
  // When `units_follow_teeth=true`, qty mirrors the per-item tooth tag count
  // (driven by the unified ParameterChart). Otherwise honour the spec's
  // qty_rule (arch_count / fixed) and stay manual when nothing else applies.
  useEffect(() => {
    if (readOnly) return;
    if (item.qtyLocked) return;
    if (spec.units_follow_teeth) {
      const tagCount = item.toothSelection.length;
      if (tagCount > 0 && tagCount !== item.qty) {
        onChange(item.id, { qty: tagCount });
      }
      return;
    }
    const derived = deriveQty(spec, item.archScope, item.toothSelection.length);
    if (derived !== null && derived !== item.qty) {
      onChange(item.id, { qty: derived });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec.qty_rule.kind, spec.units_follow_teeth, item.archScope, item.toothSelection.length, item.qtyLocked]);

  const lineTotal = (item.qty || 0) * (item.rate || 0);
  const taxPct = spec.billing.tax_pct ?? 0;
  const taxAmt = lineTotal * (taxPct / 100);

  const setParam = (label: string, value: any) => {
    onChange(item.id, { parameters: { ...(item.parameters || {}), [label]: value } });
  };

  const renderField = (field: any) => {
    if (!field || typeof field !== 'object' || !field.label) return null;
    const v = item.parameters?.[field.label];
    const options = Array.isArray(field.options) ? field.options.map(String) : [];
    if (field.type === 'radio' || field.type === 'dropdown') {
      return (
        <div key={field.id || field.label} className="space-y-1">
          <Label className="text-xs">{field.label}{field.required && ' *'}</Label>
          <Select value={v ?? ''} onValueChange={(val) => setParam(field.label, val)} disabled={readOnly}>
            <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select..." /></SelectTrigger>
            <SelectContent>
              {options.map((o: string) => <SelectItem key={o} value={o}>{o}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      );
    }
    if (field.type === 'checkbox' && options.length > 0) {
      const sel = Array.isArray(v) ? v : [];
      return (
        <div key={field.id || field.label} className="space-y-1">
          <Label className="text-xs">{field.label}</Label>
          <div className="flex flex-wrap gap-2">
            {options.map((o: string) => (
              <label key={o} className="flex items-center gap-1 text-xs">
                <input
                  type="checkbox"
                  checked={sel.includes(o)}
                  disabled={readOnly}
                  onChange={(e) => setParam(field.label, e.target.checked ? [...sel, o] : sel.filter((x: string) => x !== o))}
                />
                {o}
              </label>
            ))}
          </div>
        </div>
      );
    }
    if (field.type === 'textarea') {
      return (
        <div key={field.id || field.label} className="space-y-1">
          <Label className="text-xs">{field.label}{field.required && ' *'}</Label>
          <Textarea className="text-xs" rows={3} value={v ?? ''} disabled={readOnly} onChange={(e) => setParam(field.label, e.target.value)} />
        </div>
      );
    }
    return (
      <div key={field.id || field.label} className="space-y-1">
        <Label className="text-xs">{field.label}{field.required && ' *'}</Label>
        <Input className="h-8 text-xs" value={v ?? ''} disabled={readOnly} onChange={(e) => setParam(field.label, e.target.value)} />
      </div>
    );
  };

  return (
    <Card className="border-border/60 bg-card">
      <Collapsible open={open} onOpenChange={setOpen}>
        <div className="flex items-center gap-2 px-3 py-2 border-b border-border/40 bg-muted/20">
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0">
              <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', !open && '-rotate-90')} />
            </Button>
          </CollapsibleTrigger>
          <Badge variant="secondary" className="text-[10px] h-5 shrink-0">#{index + 1}</Badge>
          <span className="font-medium text-sm truncate flex-1" title={item.name}>{item.name}</span>
          {spec.is_template && <Badge variant="outline" className="text-[9px] h-5">tpl</Badge>}
          <span className="text-[10px] text-muted-foreground hidden sm:inline shrink-0">{spec.code}</span>
          <Badge variant="outline" className="text-[10px] h-5 shrink-0 gap-1">
            qty {item.qty}
            {item.qtyLocked && spec.units_follow_teeth && !readOnly && (
              <button
                type="button"
                className="text-primary hover:text-primary/80"
                title="Match quantity to selected teeth"
                onClick={(e) => { e.stopPropagation(); onChange(item.id, { qtyLocked: false }); }}
              >
                <RotateCcw className="h-2.5 w-2.5" />
              </button>
            )}
          </Badge>
          <Badge variant="outline" className="text-[10px] h-5 shrink-0">{currency} {safeNum(lineTotal).toFixed(2)}</Badge>
          {!readOnly && (
            <>
              <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => onDuplicate(item.id)} title="Duplicate">
                <Copy className="h-3 w-3" />
              </Button>
              <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive" onClick={() => onRemove(item.id)} title="Remove">
                <Trash2 className="h-3 w-3" />
              </Button>
            </>
          )}
        </div>

        <CollapsibleContent>
          <CardContent className="p-3 space-y-3">
            {/* Arch selector only — billing matrix lives in the OrderSummaryRail.
                Qty/rate/line-total were duplicated here previously and have been
                removed to keep the per-item editor focused on parameters. */}
            {spec.requires_arch && (
              <div className="space-y-1">
                <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Arch</Label>
                <div className="flex flex-wrap gap-1">
                  {ARCH_OPTIONS.map((a) => (
                    <Button
                      key={a.value}
                      type="button" size="sm" variant={item.archScope === a.value ? 'default' : 'outline'}
                      className="h-7 text-[11px] px-2"
                      disabled={readOnly}
                      onClick={() => onChange(item.id, { archScope: item.archScope === a.value ? null : a.value })}
                    >
                      {a.label}
                    </Button>
                  ))}
                </div>
              </div>
            )}
            {spec.units_follow_teeth && (
              <p className="text-[10px] text-muted-foreground italic">
                Qty auto-tracks the tooth tags on the chart above. Tag teeth with this service to update.
              </p>
            )}

            {visibleTabs.length > 0 && (
              <Tabs value={openTab} onValueChange={setOpenTab}>
                <TabsList className="h-8 w-full justify-start flex-wrap">
                  {visibleTabs.map((t) => (
                    <TabsTrigger key={t} value={t} className="text-[11px] h-6 px-2">{tabLabel(t)}</TabsTrigger>
                  ))}
                </TabsList>

                {visibleTabs.map((t) => {
                  const tk = t.toLowerCase();
                  if (tk === 'attachments') {
                    return (
                      <TabsContent key={t} value={t} className="pt-2 space-y-3">
                        <div className="space-y-1">
                          <Label className="text-xs">Item notes</Label>
                          <Textarea
                            rows={3} className="text-xs"
                            placeholder="Optional notes specific to this item…"
                            disabled={readOnly}
                            value={item.notes}
                            onChange={(e) => onChange(item.id, { notes: e.target.value })}
                          />
                        </div>
                        {caseRequestId ? (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <Label className="text-xs flex items-center gap-1"><Paperclip className="h-3 w-3" /> Service files {atts.length > 0 && <Badge variant="secondary" className="text-[9px] h-4 px-1">{atts.length}</Badge>}</Label>
                              {!readOnly && (
                                <label className="inline-flex items-center gap-1 text-[11px] cursor-pointer px-2 py-1 border rounded hover:bg-accent">
                                  <Upload className="h-3 w-3" />
                                  {uploading ? 'Saving…' : 'Choose files'}
                                  <input type="file" multiple className="hidden" disabled={uploading} onChange={(e) => { void stageServiceFiles(e.target.files); e.target.value = ''; }} />
                                </label>
                              )}
                            </div>
                            {pendingServiceFiles.length > 0 && (
                              <div className="space-y-1 rounded-md border border-dashed p-2">
                                {pendingServiceFiles.map((file, i) => (
                                  <div key={`${file.name}-${i}`} className="flex items-center gap-2 text-[11px]">
                                    <PendingFilePreview file={file} className="max-w-[12rem]" />
                                    <button type="button" className="ml-auto text-muted-foreground hover:text-destructive" onClick={() => setPendingServiceFiles(prev => prev.filter((_, j) => j !== i))} aria-label={`Remove ${file.name}`}><X className="h-3 w-3" /></button>
                                  </div>
                                ))}
                                <Button type="button" size="sm" className="h-7 text-xs" onClick={uploadServiceFiles} disabled={uploading}>Save files to this service</Button>
                              </div>
                            )}
                            {atts.length === 0 ? (
                              <p className="text-[10px] text-muted-foreground italic">No files attached to this service yet.</p>
                            ) : (
                              <div className="flex flex-wrap gap-2">
                                {atts.map((a) => {
                                  const isImg = (a.file_type || '').startsWith('image/');
                                  return (
                                    <div key={a.id} className="relative group border rounded overflow-hidden" style={{ width: 64, height: 64 }}>
                                      {isImg && (a.storage_path || a.file_url) ? (
                                        <SignedLink href={a.storage_path || a.file_url} className="block w-full h-full">
                                          <SignedImage src={a.storage_path || a.file_url} alt={a.file_name || ''} className="w-full h-full object-cover" />
                                        </SignedLink>
                                      ) : (
                                        <SignedLink href={a.storage_path || a.file_url} className="w-full h-full flex items-center justify-center text-[9px] text-center p-1 break-words bg-muted">
                                          {a.file_name?.slice(0, 20) || 'file'}
                                        </SignedLink>
                                      )}
                                      {!readOnly && (
                                        <button type="button" onClick={() => removeAttachment(a)} className="absolute top-0 right-0 bg-destructive text-destructive-foreground rounded-bl px-1 opacity-80 hover:opacity-100 transition-opacity" title="Remove">
                                          <X className="h-3 w-3" />
                                        </button>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        ) : (
                          <p className="text-[10px] text-muted-foreground italic">
                            Per-service uploads available after the case is saved. For now, use the page-level Attachments section.
                          </p>
                        )}
                      </TabsContent>
                    );
                  }
                  const fields = getFieldsForTab(preset, t, visibleTabs);
                  return (
                    <TabsContent key={t} value={t} className="pt-2 space-y-2">
                      {fields.length === 0 ? (
                        <p className="text-[10px] text-muted-foreground italic">No fields added here yet.</p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">{fields.map(renderField)}</div>
                      )}
                    </TabsContent>
                  );
                })}
              </Tabs>
            )}
          </CardContent>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
};

export default CaseItemEditor;
