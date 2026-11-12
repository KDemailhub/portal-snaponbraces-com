/**
 * LotAuditDrawer — read-only timeline of audit_logs entries for a single
 * device_lot or aligner_lot. Includes vendor-order events linked by lot_id.
 */
import { useEffect, useState } from 'react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { History, User } from 'lucide-react';
import { format } from 'date-fns';
import { supabase } from '@/integrations/supabase/client';

interface AuditEntry {
  id: string;
  action: string;
  target_type: string;
  target_id: string;
  user_name: string | null;
  details: any;
  old_value: string | null;
  new_value: string | null;
  created_at: string;
  severity: string | null;
}

interface Props {
  lotId: string;
  lotKind: 'device_lot' | 'aligner_lot';
}

export default function LotAuditDrawer({ lotId, lotKind }: Props) {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    (async () => {
      // Audit rows directly on the lot
      const lotRes = await supabase
        .from('audit_logs')
        .select('id, action, target_type, target_id, user_name, details, old_value, new_value, created_at, severity')
        .eq('target_type', lotKind)
        .eq('target_id', lotId)
        .order('created_at', { ascending: false })
        .limit(200);

      // Vendor-order rows referencing this lot (via details)
      const voRes = await supabase
        .from('audit_logs')
        .select('id, action, target_type, target_id, user_name, details, old_value, new_value, created_at, severity')
        .eq('target_type', 'vendor_order')
        .contains('details', { lot_id: lotId })
        .order('created_at', { ascending: false })
        .limit(200);

      const merged = [
        ...((lotRes.data as AuditEntry[]) ?? []),
        ...((voRes.data as AuditEntry[]) ?? []),
      ].sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
      setEntries(merged);
      setLoading(false);
    })();
  }, [open, lotId, lotKind]);

  return (
    <>
      <Button
        size="sm" variant="ghost" className="h-7 px-2 text-[10px]"
        onClick={() => setOpen(true)} title="View activity history"
      >
        <History className="h-3 w-3 mr-1" /> Audit
      </Button>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-full sm:max-w-md overflow-y-auto">
          <SheetHeader>
            <SheetTitle className="text-sm flex items-center gap-2">
              <History className="h-4 w-4" /> Batch activity history
            </SheetTitle>
          </SheetHeader>

          <div className="mt-4 space-y-2">
            {loading && <div className="text-xs text-muted-foreground">Loading…</div>}
            {!loading && entries.length === 0 && (
              <div className="text-xs text-muted-foreground p-3 text-center">
                No activity yet.
              </div>
            )}
            {entries.map((e) => (
              <div key={e.id} className="rounded border p-2 space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <Badge variant="outline" className="text-[10px]">{e.action.replace(/_/g, ' ')}</Badge>
                  <span className="text-[10px] text-muted-foreground">
                    {format(new Date(e.created_at), 'dd/MM/yyyy HH:mm')}
                  </span>
                </div>
                {(e.old_value || e.new_value) && (
                  <div className="text-[11px]">
                    {e.old_value && <span className="text-muted-foreground line-through mr-1">{e.old_value}</span>}
                    {e.new_value && <span className="font-medium">{e.new_value}</span>}
                  </div>
                )}
                {e.user_name && (
                  <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                    <User className="h-3 w-3" /> {e.user_name}
                  </div>
                )}
                {e.details && typeof e.details === 'object' && Object.keys(e.details).length > 0 && (
                  <details className="text-[10px]">
                    <summary className="cursor-pointer text-muted-foreground">Details</summary>
                    <pre className="mt-1 p-1.5 bg-muted/50 rounded overflow-x-auto text-[9px]">
                      {JSON.stringify(e.details, null, 2)}
                    </pre>
                  </details>
                )}
              </div>
            ))}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
