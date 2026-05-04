/**
 * CardHistoryDrawer — opens a side sheet showing every entity_links hop
 * for the given card so users can see how it relates to plans, jobs,
 * invoices, etc. across modules. Read-only.
 */
import { useEffect, useState } from 'react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { ArrowDownRight, ArrowUpLeft } from 'lucide-react';
import { formatDate } from '@/lib/utils';
import { getCardHistory, CardHistoryHop, EntityKind } from '@/lib/kanban-transfer';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: EntityKind | string;
  id: string;
  title?: string;
}

export default function CardHistoryDrawer({ open, onOpenChange, kind, id, title }: Props) {
  const [hops, setHops] = useState<CardHistoryHop[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    getCardHistory(kind, id).then((h) => {
      if (!cancelled) { setHops(h); setLoading(false); }
    });
    return () => { cancelled = true; };
  }, [open, kind, id]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-[400px] sm:w-[500px]">
        <SheetHeader>
          <SheetTitle>Card history</SheetTitle>
          <p className="text-xs text-muted-foreground">{title || `${kind} · ${id.slice(0, 8)}`}</p>
        </SheetHeader>
        <div className="mt-4 space-y-2">
          {loading && <p className="text-sm text-muted-foreground">Loading…</p>}
          {!loading && hops.length === 0 && (
            <p className="text-sm text-muted-foreground">No links to other cards yet.</p>
          )}
          {hops.map((h, i) => (
            <div key={i} className="flex items-start gap-2 rounded border p-2 text-xs">
              {h.direction === 'out'
                ? <ArrowDownRight className="w-3.5 h-3.5 mt-0.5 text-primary" />
                : <ArrowUpLeft className="w-3.5 h-3.5 mt-0.5 text-muted-foreground" />}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1 flex-wrap">
                  <Badge variant="outline" className="text-[9px] uppercase">{h.rel}</Badge>
                  <Badge variant="secondary" className="text-[9px] uppercase">{h.kind}</Badge>
                  <span className="text-[10px] text-muted-foreground truncate">{h.id.slice(0, 8)}</span>
                </div>
                <p className="text-[10px] text-muted-foreground mt-0.5">{formatDate(h.at)}</p>
              </div>
            </div>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}
