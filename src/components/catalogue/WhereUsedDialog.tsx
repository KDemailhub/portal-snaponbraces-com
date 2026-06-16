/**
 * WhereUsedDialog — confirms a Catalogue row delete by first listing every
 * place that still references it. If references exist we steer the admin to
 * Archive (soft-delete) instead of a hard delete that would orphan historical
 * invoices, plans, or production jobs.
 */
import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Loader2, AlertTriangle, Archive, Trash2 } from 'lucide-react';
import { whereUsed, type DependencyReport } from '@/lib/catalogue-dependencies';
import type { CatalogKind } from '@/lib/catalog-xlsx';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: CatalogKind;
  rowId: string;
  rowName: string;
  /** Soft-delete handler — always available; sets is_deleted=true. */
  onArchive: () => Promise<void> | void;
}

export default function WhereUsedDialog({ open, onOpenChange, kind, rowId, rowName, onArchive }: Props) {
  const [loading, setLoading] = useState(true);
  const [report, setReport] = useState<DependencyReport>({ hits: [], total: 0 });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    whereUsed(kind, rowId).then((r) => { setReport(r); setLoading(false); });
  }, [open, kind, rowId]);

  const archive = async () => {
    setBusy(true);
    try { await onArchive(); onOpenChange(false); }
    finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            {report.total > 0 ? <AlertTriangle className="h-4 w-4 text-amber-600" /> : <Trash2 className="h-4 w-4" />}
            Delete "{rowName}"?
          </DialogTitle>
          <DialogDescription className="text-xs">
            Catalogue rows are referenced by historical records. We always soft-delete (Archive) so audit trails stay intact.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2 py-2 text-sm">
          {loading ? (
            <div className="flex items-center gap-2 text-muted-foreground text-xs"><Loader2 className="h-3 w-3 animate-spin" /> Checking references…</div>
          ) : report.total === 0 ? (
            <p className="text-muted-foreground text-xs">No references found in invoices, plans, jobs, or stock history.</p>
          ) : (
            <div className="space-y-1.5">
              <p className="text-xs text-amber-700">Used by {report.total} historical record{report.total === 1 ? '' : 's'}:</p>
              <div className="flex flex-wrap gap-1.5">
                {report.hits.map((h) => <Badge key={h.label} variant="outline" className="text-[10px]">{h.label}</Badge>)}
              </div>
            </div>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
          <Button variant="destructive" size="sm" onClick={archive} disabled={busy || loading} className="gap-1">
            {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Archive className="h-3 w-3" />}
            Archive
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}