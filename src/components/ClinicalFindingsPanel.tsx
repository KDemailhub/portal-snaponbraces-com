import { useState, useEffect, useRef, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Plus, Search, X, Trash2, Eye } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useEffectiveUser } from '@/hooks/useEffectiveUser';
import { useRole } from '@/hooks/useRole';
import { toast } from 'sonner';
import { format } from 'date-fns';
import EditHistoryPopover from './EditHistoryPopover';
import { sendNotification } from '@/lib/notifications';

// Permanent teeth
const UPPER_TEETH = ['18','17','16','15','14','13','12','11','21','22','23','24','25','26','27','28'];
const LOWER_TEETH = ['48','47','46','45','44','43','42','41','31','32','33','34','35','36','37','38'];
// Deciduous teeth
const UPPER_DECIDUOUS = ['55','54','53','52','51','61','62','63','64','65'];
const LOWER_DECIDUOUS = ['85','84','83','82','81','71','72','73','74','75'];
const ALL_ARCHES = [UPPER_TEETH, LOWER_TEETH, UPPER_DECIDUOUS, LOWER_DECIDUOUS];

export interface Finding {
  id: string;
  patient_id: string;
  provider_id: string;
  tooth_numbers: string[];
  finding_description: string | null;
  icd10_codes: any;
  severity: string;
  status: string;
  clinical_note_id: string | null;
  created_at: string;
  created_by: string | null;
  updated_at: string;
  provider_name?: string;
}

interface ClinicalCode {
  id: string;
  code: string;
  description: string;
  is_common: boolean;
}

interface ClinicalFindingsPanelProps {
  patientId: string;
  onFindingsChange?: (findings: Finding[]) => void;
  onCreatePlanFromFindings?: (findingIds: string[]) => void;
  embedded?: boolean;
  externalSelectedTeeth?: string[];
  onExternalTeethChange?: (teeth: string[]) => void;
  reloadSignal?: number;
}

export default function ClinicalFindingsPanel({ patientId, onFindingsChange, onCreatePlanFromFindings, embedded, externalSelectedTeeth, onExternalTeethChange, reloadSignal }: ClinicalFindingsPanelProps) {
  const { user } = useAuth();
  const { effectiveUserId } = useEffectiveUser();
  const { isAdmin } = useRole();
  const [findings, setFindings] = useState<Finding[]>([]);
  const [loading, setLoading] = useState(false);
  const initialLoadDone = useRef(false);
  const [showForm, setShowForm] = useState(false);
  const [selectedFindingIds, setSelectedFindingIds] = useState<string[]>([]);

  // Form state
  const [internalSelectedTeeth, setInternalSelectedTeeth] = useState<string[]>([]);
  const hasExternalTeeth = externalSelectedTeeth !== undefined;
  const selectedTeeth = hasExternalTeeth ? externalSelectedTeeth : internalSelectedTeeth;
  const setSelectedTeeth = hasExternalTeeth ? (onExternalTeethChange || (() => {})) : setInternalSelectedTeeth;
  const [description, setDescription] = useState('');
  const [severity, setSeverity] = useState('moderate');
  const [selectedCodes, setSelectedCodes] = useState<string[]>([]);
  const [codeSearch, setCodeSearch] = useState('');
  const [allCodes, setAllCodes] = useState<ClinicalCode[]>([]);
  const [saving, setSaving] = useState(false);
  const [showDeciduous, setShowDeciduous] = useState(false);
  const [lastClicked, setLastClicked] = useState<string | null>(null);

  const loadFindings = useCallback(async () => {
    if (!patientId) return;
    if (!initialLoadDone.current) setLoading(true);
    try {
      const { data, error } = await supabase.from('clinical_findings')
        .select('*')
        .eq('patient_id', patientId)
        .eq('is_deleted', false)
        .order('created_at', { ascending: false });
      if (error) throw error;
      const rows = data ?? [];
      // Render immediately with placeholder names — UX wins
      const initial = rows.map(f => ({ ...f, provider_name: 'Loading...' }));
      setFindings(initial);
      onFindingsChange?.(initial);
      setLoading(false);
      initialLoadDone.current = true;
      // Enrich provider names in background (non-blocking)
      const userIds = [...new Set(rows.map(f => f.provider_id).filter(Boolean))];
      if (userIds.length > 0) {
        const { data: profiles } = await supabase.from('profiles_public').select('user_id, display_name').in('user_id', userIds);
        const nameMap: Record<string, string> = {};
        profiles?.forEach(p => { nameMap[p.user_id] = p.display_name || 'Unknown'; });
        const enriched = rows.map(f => ({ ...f, provider_name: nameMap[f.provider_id] || 'Unknown' }));
        setFindings(enriched);
        onFindingsChange?.(enriched);
      } else {
        const enriched = rows.map(f => ({ ...f, provider_name: 'Unknown' }));
        setFindings(enriched);
        onFindingsChange?.(enriched);
      }
    } catch (err) {
      console.error('loadFindings failed', err);
      setFindings([]);
      onFindingsChange?.([]);
      setLoading(false);
      initialLoadDone.current = true;
    }
  }, [patientId]);

  useEffect(() => { loadFindings(); loadCodes(); }, [loadFindings]);
  // External refresh trigger — does not remount component, no flicker
  useEffect(() => {
    if (reloadSignal !== undefined && reloadSignal > 0) loadFindings();
  }, [reloadSignal, loadFindings]);

  // Teeth from all saved findings — for amber highlighting
  const existingFindingTeeth = new Set(findings.flatMap(f => f.tooth_numbers || []));

  const loadCodes = async () => {
    const { data } = await supabase.from('clinical_codes').select('id, code, description, is_common').eq('category', 'icd10').order('code');
    setAllCodes(data || []);
  };

  const filteredCodes = codeSearch.length >= 2
    ? allCodes.filter(c => c.code.toLowerCase().includes(codeSearch.toLowerCase()) || c.description.toLowerCase().includes(codeSearch.toLowerCase())).slice(0, 10)
    : allCodes.filter(c => c.is_common).slice(0, 8);

  const findArch = (tooth: string): string[] | null => {
    for (const arch of ALL_ARCHES) { if (arch.includes(tooth)) return arch; }
    return null;
  };

  const toggleTooth = (tooth: string, e?: React.MouseEvent) => {
    if (e?.shiftKey && lastClicked) {
      const anchorArch = findArch(lastClicked);
      const toothArch = findArch(tooth);
      if (anchorArch && toothArch && anchorArch === toothArch) {
        const si = anchorArch.indexOf(lastClicked);
        const ei = anchorArch.indexOf(tooth);
        const [from, to] = si < ei ? [si, ei] : [ei, si];
        const range = anchorArch.slice(from, to + 1);
        setSelectedTeeth(prev => [...new Set([...prev, ...range])]);
        return;
      }
    }
    setSelectedTeeth(prev => prev.includes(tooth) ? prev.filter(t => t !== tooth) : [...prev, tooth]);
    setLastClicked(tooth);
  };

  const selectFullArch = (arch: string[]) => {
    setSelectedTeeth(prev => [...new Set([...prev, ...arch])]);
  };

  const addCode = (code: string) => {
    if (!selectedCodes.includes(code)) setSelectedCodes(prev => [...prev, code]);
    setCodeSearch('');
  };

  const saveFinding = async () => {
    if (!user) return;
    if (!description.trim() && selectedCodes.length === 0) { toast.error('Add a description or ICD-10 code'); return; }
    setSaving(true);
    const providerId = effectiveUserId || user.id;
    const payload = {
      patient_id: patientId,
      provider_id: providerId,
      tooth_numbers: selectedTeeth,
      finding_description: description.trim() || null,
      icd10_codes: selectedCodes,
      severity,
      status: 'active',
      created_by: providerId,
    };
    const { error } = await supabase.from('clinical_findings').insert(payload).select().single();
    if (error) toast.error('Failed to save finding');
    else {
      toast.success('Finding recorded');
      sendNotification({
        eventType: 'finding_created',
        placeholders: { patient_name: '', description: description.trim() || 'New finding', teeth: selectedTeeth.join(', ') },
        link: `/patient/${patientId}`,
        patientId,
      });
      setShowForm(false);
      setSelectedTeeth([]); setDescription(''); setSeverity('moderate'); setSelectedCodes([]);
      loadFindings();
    }
    setSaving(false);
  };

  const deleteFinding = async (id: string) => {
    if (!confirm('Delete this finding?')) return;
    const { error } = await supabase.from('clinical_findings').update({ is_deleted: true }).eq('id', id);
    if (error) { toast.error('Failed to delete'); return; }
    setFindings(prev => prev.filter(f => f.id !== id));
    setSelectedFindingIds(prev => prev.filter(fid => fid !== id));
    toast.success('Finding deleted (restorable from Archives)');
  };

  const toggleFindingSelection = (id: string) => {
    setSelectedFindingIds(prev => prev.includes(id) ? prev.filter(fid => fid !== id) : [...prev, id]);
  };

  const selectAllFindings = () => {
    const activeIds = findings.filter(f => f.status === 'active').map(f => f.id);
    setSelectedFindingIds(prev => prev.length === activeIds.length ? [] : activeIds);
  };

  const severityColor = (s: string) => s === 'severe' ? 'bg-destructive/10 text-destructive' : s === 'mild' ? 'bg-green-500/10 text-green-700' : 'bg-yellow-500/10 text-yellow-700';

  const getToothClass = (tooth: string) => {
    if (selectedTeeth.includes(tooth)) return 'bg-primary text-primary-foreground border-primary';
    if (existingFindingTeeth.has(tooth)) return 'bg-amber-500/20 text-amber-800 border-amber-400 dark:text-amber-300';
    return 'bg-background hover:bg-muted border-border';
  };

  const Wrapper = embedded ? 'div' : Card;
  const ContentWrapper = embedded ? 'div' : CardContent;

  return (
    <Wrapper className={embedded ? 'p-3 space-y-3' : ''}>
      {!embedded && (
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm flex items-center gap-2">
              <Eye className="w-4 h-4" /> Clinical Findings
            </CardTitle>
            <Button size="sm" variant="outline" onClick={() => setShowForm(!showForm)} className="gap-1 text-xs">
              <Plus className="w-3 h-3" /> Add Finding
            </Button>
          </div>
        </CardHeader>
      )}
      <ContentWrapper className={embedded ? 'space-y-3' : 'space-y-3'}>
        {embedded && (
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold flex items-center gap-1"><Eye className="w-3 h-3" /> Findings</p>
            <Button size="sm" variant="outline" onClick={() => setShowForm(!showForm)} className="gap-1 text-[10px] h-6">
              <Plus className="w-3 h-3" /> Add
            </Button>
          </div>
        )}
        {showForm && (
          <Card className="border-primary/20 bg-primary/5 p-4 space-y-3">
            {/* Tooth Selection — hidden when parent chart drives it */}
            {!hasExternalTeeth && (
            <div>
              <div className="flex items-center justify-between mb-2 flex-wrap gap-1">
                <p className="text-xs font-medium">Select Teeth</p>
                <div className="flex items-center gap-1 flex-wrap">
                  <label className="flex items-center gap-1 text-[10px] text-muted-foreground cursor-pointer">
                    <input type="checkbox" checked={showDeciduous} onChange={e => setShowDeciduous(e.target.checked)} className="h-3 w-3" /> Deciduous
                  </label>
                  <Button size="sm" variant="outline" className="h-5 text-[8px] px-1.5" onClick={() => selectFullArch(UPPER_TEETH)}>Full Upper</Button>
                  <Button size="sm" variant="outline" className="h-5 text-[8px] px-1.5" onClick={() => selectFullArch(LOWER_TEETH)}>Full Lower</Button>
                  {selectedTeeth.length > 0 && <Button size="sm" variant="ghost" className="h-5 text-[8px] px-1.5" onClick={() => setSelectedTeeth([])}>Clear</Button>}
                </div>
              </div>
              <p className="text-[9px] text-muted-foreground mb-1">Shift+Click for range selection • Amber = existing finding</p>
              <div className="space-y-1">
                <div className="flex gap-0.5 justify-center flex-wrap">
                  {UPPER_TEETH.map(t => (
                    <button key={t} onClick={(e) => toggleTooth(t, e)}
                      className={`w-7 h-7 text-[9px] rounded border transition-colors ${getToothClass(t)}`}>
                      {t}
                    </button>
                  ))}
                </div>
                <div className="flex gap-0.5 justify-center flex-wrap">
                  {LOWER_TEETH.map(t => (
                    <button key={t} onClick={(e) => toggleTooth(t, e)}
                      className={`w-7 h-7 text-[9px] rounded border transition-colors ${getToothClass(t)}`}>
                      {t}
                    </button>
                  ))}
                </div>
                {showDeciduous && (<>
                  <div className="border-t border-border/30 pt-1 mt-1" />
                  <p className="text-[9px] text-muted-foreground text-center">Deciduous</p>
                  <div className="flex gap-0.5 justify-center flex-wrap">
                    {UPPER_DECIDUOUS.map(t => (
                      <button key={t} onClick={(e) => toggleTooth(t, e)}
                        className={`w-6 h-6 text-[8px] rounded border transition-colors ${getToothClass(t)}`}>
                        {t}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-0.5 justify-center flex-wrap">
                    {LOWER_DECIDUOUS.map(t => (
                      <button key={t} onClick={(e) => toggleTooth(t, e)}
                        className={`w-6 h-6 text-[8px] rounded border transition-colors ${getToothClass(t)}`}>
                        {t}
                      </button>
                    ))}
                  </div>
                </>)}
              </div>
              {selectedTeeth.length > 0 && (
                <div className="flex gap-1 mt-1 flex-wrap">
                  {selectedTeeth.map(t => <Badge key={t} variant="secondary" className="text-[9px]">{t}</Badge>)}
                </div>
              )}
            </div>
            )}
            {/* Show selected teeth summary when using external chart */}
            {hasExternalTeeth && selectedTeeth.length > 0 && (
              <div className="flex gap-1 flex-wrap">
                <span className="text-[10px] text-muted-foreground">Selected teeth:</span>
                {selectedTeeth.map(t => <Badge key={t} variant="secondary" className="text-[9px]">🦷 {t}</Badge>)}
              </div>
            )}

            {/* ICD-10 Search */}
            <div>
              <p className="text-xs font-medium mb-1">ICD-10 Codes</p>
              <div className="relative">
                <Search className="absolute left-2 top-2 h-3 w-3 text-muted-foreground" />
                <Input className="pl-7 h-7 text-xs" placeholder="Search ICD-10..." value={codeSearch} onChange={e => setCodeSearch(e.target.value)} />
              </div>
              {filteredCodes.length > 0 && (
                <div className="mt-1 max-h-32 overflow-y-auto border rounded p-1 space-y-0.5">
                  {filteredCodes.map(c => (
                    <button key={c.code} onClick={() => addCode(c.code)}
                      className="w-full text-left text-[10px] p-1 rounded hover:bg-muted flex items-center gap-2">
                      <span className="font-mono font-medium">{c.code}</span>
                      <span className="text-muted-foreground truncate">{c.description}</span>
                    </button>
                  ))}
                </div>
              )}
              {selectedCodes.length > 0 && (
                <div className="flex gap-1 mt-1 flex-wrap">
                  {selectedCodes.map(code => (
                    <Badge key={code} variant="outline" className="text-[9px] gap-0.5">
                      {code} <X className="w-2 h-2 cursor-pointer" onClick={() => setSelectedCodes(prev => prev.filter(c => c !== code))} />
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            {/* Description & Severity */}
            <Textarea className="text-xs" rows={2} value={description} onChange={e => setDescription(e.target.value)} placeholder="Finding description..." />
            <div className="flex items-center gap-3 flex-wrap">
              <Select value={severity} onValueChange={setSeverity}>
                <SelectTrigger className="w-32 h-7 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="mild">Mild</SelectItem>
                  <SelectItem value="moderate">Moderate</SelectItem>
                  <SelectItem value="severe">Severe</SelectItem>
                </SelectContent>
              </Select>
              <div className="flex gap-2 ml-auto">
                <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setShowForm(false)}>Close</Button>
                <Button size="sm" className="h-7 text-xs" onClick={saveFinding} disabled={saving}>{saving ? 'Saving...' : 'Save Finding'}</Button>
              </div>
            </div>
          </Card>
        )}

        {/* Findings Ledger */}
        {loading && !initialLoadDone.current ? (
          <p className="text-xs text-muted-foreground animate-pulse">Loading findings...</p>
        ) : findings.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-4">No clinical findings recorded. Add findings from examination.</p>
        ) : (
          <div className="space-y-2">
            {/* Ledger header with select all and create plan action */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Checkbox
                  checked={selectedFindingIds.length > 0 && selectedFindingIds.length === findings.filter(f => f.status === 'active').length}
                  onCheckedChange={selectAllFindings}
                />
                <span className="text-[10px] text-muted-foreground">
                  {selectedFindingIds.length > 0 ? `${selectedFindingIds.length} selected` : 'Select findings'}
                </span>
              </div>
              {selectedFindingIds.length > 0 && onCreatePlanFromFindings && (
                <Button size="sm" className="h-7 text-xs gap-1" onClick={() => onCreatePlanFromFindings(selectedFindingIds)}>
                  <Plus className="w-3 h-3" /> Create Treatment Plan
                </Button>
              )}
            </div>

            {findings.map(f => (
              <div key={f.id} className="p-3 border rounded-lg space-y-1.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Checkbox
                      checked={selectedFindingIds.includes(f.id)}
                      onCheckedChange={() => toggleFindingSelection(f.id)}
                    />
                    <Badge className={`text-[9px] ${severityColor(f.severity)}`}>{f.severity}</Badge>
                    <Badge variant={f.status === 'active' ? 'default' : 'secondary'} className="text-[9px]">{f.status}</Badge>
                    {(Array.isArray(f.icd10_codes) ? f.icd10_codes : []).map((code: any, idx: number) => {
                      const label = typeof code === 'object' && code !== null ? code.code || JSON.stringify(code) : String(code);
                      return <Badge key={`${label}-${idx}`} variant="outline" className="text-[9px] font-mono">{label}</Badge>;
                    })}
                    <EditHistoryPopover entityType="finding" entityId={f.id} />
                  </div>
                  {(isAdmin || f.provider_id === user?.id) && (
                    <Button variant="ghost" size="icon" className="h-5 w-5 text-destructive" onClick={() => deleteFinding(f.id)}>
                      <Trash2 className="w-3 h-3" />
                    </Button>
                  )}
                </div>
                {f.tooth_numbers?.length > 0 && (
                  <div className="flex gap-1 flex-wrap">
                    {f.tooth_numbers.map(t => <Badge key={t} variant="secondary" className="text-[9px]">🦷 {t}</Badge>)}
                  </div>
                )}
                {f.finding_description && <p className="text-xs">{f.finding_description}</p>}
                <p className="text-[10px] text-muted-foreground">
                  {f.provider_name} · {format(new Date(f.created_at), 'dd/MM/yyyy HH:mm')}
                </p>
              </div>
            ))}
          </div>
        )}
      </ContentWrapper>
    </Wrapper>
  );
}
