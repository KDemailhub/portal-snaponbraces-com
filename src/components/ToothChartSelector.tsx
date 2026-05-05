/**
 * ToothChartSelector — workflow wrapper around PalmerToothPicker.
 * Keeps the existing API (value/onChange of ToothSelection[]) so all
 * call-sites continue to work; the SVG body is now the canonical
 * Palmer-style picker shared with the clinical IPR diagram.
 *
 * Optional `onAttachTo` exposes a small "Add to…" dropdown that lets
 * a caller route the current selection (or all saved selections) into
 * a Finding, Plan section, Procedure, or Case Request — wired by the
 * caller via AttachToDialog with an ad-hoc payload.
 */
import React, { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Trash2, Plus, ChevronDown, Stethoscope, FileText, ClipboardList, FilePlus } from 'lucide-react';
import PalmerToothPicker from '@/components/clinical/PalmerToothPicker';

export interface ToothSelection {
  id: string;
  teeth: string[];
  workType: string;
  notes: string;
}

export type AttachTarget = 'finding' | 'plan_section' | 'procedure' | 'case_request_new';

interface ToothChartSelectorProps {
  value: ToothSelection[];
  onChange: (selections: ToothSelection[]) => void;
  readOnly?: boolean;
  highlightedTeeth?: Set<string>;
  /** When provided, shows an "Add to…" dropdown on the selections row. */
  onAttachTo?: (target: AttachTarget, teeth: string[], notes?: string) => void;
}

const WORK_TYPES = [
  'Crown', 'Bridge', 'Veneer', 'Inlay', 'Onlay', 'Implant', 'Extraction',
  'Root Canal', 'Splint', 'Denture', 'Retainer', 'Night Guard', 'Other',
];

const WORK_TYPE_COLORS: Record<string, string> = {
  Crown: 'hsl(var(--primary))',
  Bridge: 'hsl(210, 80%, 55%)',
  Veneer: 'hsl(280, 60%, 60%)',
  Inlay: 'hsl(160, 60%, 45%)',
  Onlay: 'hsl(120, 50%, 50%)',
  Implant: 'hsl(30, 80%, 50%)',
  Extraction: 'hsl(0, 70%, 55%)',
  'Root Canal': 'hsl(45, 80%, 50%)',
  Splint: 'hsl(200, 60%, 55%)',
  Denture: 'hsl(330, 50%, 55%)',
  Retainer: 'hsl(180, 50%, 50%)',
  'Night Guard': 'hsl(240, 40%, 60%)',
  Other: 'hsl(var(--muted-foreground))',
};

const ATTACH_OPTIONS: { key: AttachTarget; label: string; icon: typeof Stethoscope }[] = [
  { key: 'finding', label: 'Clinical Finding', icon: Stethoscope },
  { key: 'plan_section', label: 'Treatment Plan', icon: FileText },
  { key: 'procedure', label: 'Procedure Execution', icon: ClipboardList },
  { key: 'case_request_new', label: 'New Case Request', icon: FilePlus },
];

const ToothChartSelector: React.FC<ToothChartSelectorProps> = ({
  value, onChange, readOnly, highlightedTeeth, onAttachTo,
}) => {
  const [selectedTeeth, setSelectedTeeth] = useState<Set<string>>(new Set());
  const [currentWorkType, setCurrentWorkType] = useState('Crown');
  const [currentNotes, setCurrentNotes] = useState('');
  const [showDeciduous, setShowDeciduous] = useState(false);

  const assignedMap = useMemo(() => {
    const map = new Map<string, { color: string; label?: string }>();
    value.forEach((sel) => {
      const color = WORK_TYPE_COLORS[sel.workType] || 'hsl(var(--primary))';
      sel.teeth.forEach((t) => map.set(t, { color, label: sel.workType }));
    });
    return map;
  }, [value]);

  const addSelection = () => {
    if (selectedTeeth.size === 0) return;
    onChange([
      ...value,
      {
        id: crypto.randomUUID(),
        teeth: Array.from(selectedTeeth).sort(),
        workType: currentWorkType,
        notes: currentNotes,
      },
    ]);
    setSelectedTeeth(new Set());
    setCurrentNotes('');
  };

  const removeSelection = (id: string) => onChange(value.filter((s) => s.id !== id));

  const allSelectedTeeth = useMemo(() => {
    const set = new Set<string>();
    selectedTeeth.forEach((t) => set.add(t));
    value.forEach((s) => s.teeth.forEach((t) => set.add(t)));
    return Array.from(set).sort();
  }, [selectedTeeth, value]);

  const handleAttach = (target: AttachTarget) => {
    if (!onAttachTo) return;
    const teeth = allSelectedTeeth;
    if (!teeth.length) return;
    const notes = value.map((s) => `${s.workType}: ${s.teeth.join(',')}${s.notes ? ` — ${s.notes}` : ''}`).join('\n');
    onAttachTo(target, teeth, notes || currentNotes || undefined);
  };

  return (
    <div className="space-y-4">
      <PalmerToothPicker
        selected={selectedTeeth}
        onChange={setSelectedTeeth}
        assignedTeeth={assignedMap}
        highlightedTeeth={highlightedTeeth}
        readOnly={readOnly}
        showDeciduous={showDeciduous}
        onShowDeciduousChange={readOnly ? undefined : setShowDeciduous}
      />

      {!readOnly && (
        <div className="flex flex-wrap items-end gap-2 p-3 rounded-lg border border-border/50 bg-muted/20">
          <div className="space-y-1 flex-1 min-w-[140px]">
            <span className="text-xs text-muted-foreground">Selected: {selectedTeeth.size} teeth</span>
            <div className="flex flex-wrap gap-1 max-h-16 overflow-y-auto">
              {Array.from(selectedTeeth).sort().map((t) => (
                <Badge key={t} variant="secondary" className="text-[10px] h-5">{t}</Badge>
              ))}
            </div>
          </div>
          <Select value={currentWorkType} onValueChange={setCurrentWorkType}>
            <SelectTrigger className="w-32 h-8 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              {WORK_TYPES.map((wt) => <SelectItem key={wt} value={wt}>{wt}</SelectItem>)}
            </SelectContent>
          </Select>
          <Input
            value={currentNotes}
            onChange={(e) => setCurrentNotes(e.target.value)}
            placeholder="Notes..."
            className="h-8 text-xs w-32"
          />
          <Button size="sm" className="h-8" onClick={addSelection} disabled={selectedTeeth.size === 0}>
            <Plus className="w-3 h-3 mr-1" /> Add
          </Button>
        </div>
      )}

      {value.length > 0 && (
        <div className="rounded-lg border overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-muted/50">
                <th className="text-left p-2 font-medium">Teeth</th>
                <th className="text-left p-2 font-medium">Work Type</th>
                <th className="text-left p-2 font-medium hidden sm:table-cell">Notes</th>
                {!readOnly && <th className="w-8" />}
              </tr>
            </thead>
            <tbody>
              {value.map((sel) => (
                <tr key={sel.id} className="border-t border-border/50">
                  <td className="p-2">
                    <div className="flex flex-wrap gap-0.5">
                      {sel.teeth.map((t) => (<Badge key={t} variant="outline" className="text-[9px] h-4 px-1">{t}</Badge>))}
                    </div>
                  </td>
                  <td className="p-2">
                    <Badge className="text-[10px]" style={{ backgroundColor: WORK_TYPE_COLORS[sel.workType], color: 'white' }}>
                      {sel.workType}
                    </Badge>
                  </td>
                  <td className="p-2 text-muted-foreground hidden sm:table-cell">{sel.notes || '—'}</td>
                  {!readOnly && (
                    <td className="p-2">
                      <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive" onClick={() => removeSelection(sel.id)}>
                        <Trash2 className="w-3 h-3" />
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {value.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {[...new Set(value.map((v) => v.workType))].map((wt) => (
            <div key={wt} className="flex items-center gap-1">
              <div className="w-3 h-3 rounded" style={{ backgroundColor: WORK_TYPE_COLORS[wt] }} />
              <span className="text-[10px] text-muted-foreground">{wt}</span>
            </div>
          ))}

          {onAttachTo && allSelectedTeeth.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="outline" className="ml-auto h-7 text-xs gap-1">
                  Add to… <ChevronDown className="w-3 h-3" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                {ATTACH_OPTIONS.map((opt) => (
                  <DropdownMenuItem key={opt.key} onClick={() => handleAttach(opt.key)} className="text-xs gap-2">
                    <opt.icon className="h-3.5 w-3.5 text-primary" />
                    {opt.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      )}
    </div>
  );
};

export default ToothChartSelector;
