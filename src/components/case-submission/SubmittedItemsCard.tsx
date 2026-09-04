/**
 * SubmittedItemsCard — view-mode renderer for case_request_items rows.
 *
 * Each row is a service the user added to the case request. We render:
 *   • header (index, name, code, qty/unit/line total, arch chip)
 *   • compact Palmer chart highlighting the teeth tagged for that item
 *   • parameter table (key/value pairs)
 *   • notes
 *   • optional "View phase" deep-link if conversion already produced one
 *
 * Pure presentational; Admin actions live in the parent page.
 */
import React from 'react';
import { safeNum } from '@/lib/money';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ArrowRight } from 'lucide-react';
import PalmerToothGrid from '@/components/clinical/PalmerToothGrid';
import ServiceFilesStrip from '@/components/case-submission/ServiceFilesStrip';
import { useNavigate } from '@/lib/router-compat';


export interface SubmittedItem {
  id: string;
  preset_id: string | null;
  item_code: string | null;
  item_name: string;
  qty: number;
  unit: string | null;
  rate: number;
  arch_scope: 'upper' | 'lower' | 'both' | null;
  tooth_selection: string[];
  parameters: Record<string, any>;
  notes: string | null;
  sort_order: number;
  linked_phase_id?: string | null;
  linked_invoice_id?: string | null;
}

interface Props {
  items: SubmittedItem[];
  patientId?: string | null;
  currency?: string;
  /** Needed to surface per-service files (case_service_attachments) */
  caseRequestId?: string | null;
}

const SubmittedItemsCard: React.FC<Props> = ({ items, patientId, currency = 'USD', caseRequestId }) => {

  const navigate = useNavigate();
  if (!items || items.length === 0) {
    return (
      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-sm">Services & Parameters</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground italic">
            No structured services on this case (legacy entry — open in editor for details).
          </p>
          <ServiceFilesStrip caseRequestId={caseRequestId} serviceIndex={0} />
        </CardContent>

      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm flex items-center justify-between">
          <span>Services & Parameters ({items.length})</span>
          <span className="text-[10px] text-muted-foreground font-normal">
            Total: {currency} {items.reduce((s, i) => s + (i.qty || 0) * (i.rate || 0), 0).toFixed(2)}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {items.map((it, idx) => {
          const lineTotal = (it.qty || 0) * (it.rate || 0);
          const teeth = new Set(it.tooth_selection || []);
          const paramEntries = Object.entries(it.parameters || {}).filter(
            ([, v]) => v !== null && v !== '' && !(Array.isArray(v) && v.length === 0),
          );
          return (
            <Card key={it.id} className="border-border/60">
              <div className="flex items-center gap-2 px-3 py-2 border-b border-border/40 bg-muted/20 flex-wrap">
                <Badge variant="secondary" className="text-[10px] h-5 shrink-0">#{idx + 1}</Badge>
                <span className="font-medium text-sm truncate flex-1" title={it.item_name}>{it.item_name}</span>
                {it.item_code && (
                  <span className="text-[10px] text-muted-foreground hidden sm:inline shrink-0">{it.item_code}</span>
                )}
                {it.arch_scope && (
                  <Badge variant="outline" className="text-[10px] h-5 capitalize">{it.arch_scope}</Badge>
                )}
                <Badge variant="outline" className="text-[10px] h-5 shrink-0">
                  {it.qty} {it.unit || 'unit'}
                </Badge>
                <Badge variant="outline" className="text-[10px] h-5 shrink-0">
                  {currency} {safeNum(lineTotal).toFixed(2)}
                </Badge>
                {it.linked_phase_id && patientId && (
                  <Button
                    size="sm" variant="ghost"
                    className="h-6 text-[10px] px-2 gap-1 text-primary"
                    onClick={() => navigate(`/patient/${patientId}#phase-${it.linked_phase_id}`)}
                  >
                    View phase <ArrowRight className="w-3 h-3" />
                  </Button>
                )}
              </div>

              <CardContent className="p-3 space-y-3">
                {teeth.size > 0 && (
                  <div className="space-y-1">
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                      Tagged Teeth ({teeth.size})
                    </span>
                    <PalmerToothGrid
                      selected={teeth}
                      onChange={() => { /* read-only */ }}
                      readOnly
                      legend={false}
                      compact
                    />
                  </div>
                )}

                {paramEntries.length > 0 && (
                  <div className="space-y-1">
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">
                      Parameters
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1 text-xs">
                      {paramEntries.map(([k, v]) => (
                        <div key={k} className="flex justify-between gap-2 border-b border-border/30 py-0.5">
                          <span className="text-muted-foreground capitalize truncate">{k.replace(/_/g, ' ')}</span>
                          <span className="font-medium text-right truncate">
                            {Array.isArray(v) ? v.join(', ') : String(v)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {it.notes && (
                  <div className="space-y-1">
                    <span className="text-[10px] uppercase tracking-wider text-muted-foreground block">Notes</span>
                    <p className="text-xs whitespace-pre-wrap text-foreground/90">{it.notes}</p>
                  </div>
                )}

                <ServiceFilesStrip caseRequestId={caseRequestId} serviceIndex={idx} />

                {teeth.size === 0 && paramEntries.length === 0 && !it.notes && (
                  <p className="text-[11px] text-muted-foreground italic">
                    No additional parameters captured for this service.
                  </p>
                )}

              </CardContent>
            </Card>
          );
        })}
      </CardContent>
    </Card>
  );
};

export default SubmittedItemsCard;
